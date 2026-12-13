-- v1.5.0 upgrade path untuk DB prod yang sudah di-migrasi sampai v1.0.0.
-- Idempotent (create or replace / enable RLS aman di-run ulang).
-- Jalankan SETELAH migrate-rate-limit.sql, sebelum/bersama migrate-reclassify-target.sql.

alter table public.pair_rate_limits enable row level security;

create or replace function public.replace_schedule_device_links(
  p_user_id uuid,
  p_schedule_id bigint,
  p_device_ids bigint[]
)
returns void
language plpgsql
security definer set search_path = public
as $$
declare
  v_ids bigint[];
  v_owned int;
begin
  perform 1 from public.feeding_schedule where id = p_schedule_id and user_id = p_user_id for update;
  if not found then
    raise exception 'schedule_not_found';
  end if;

  select coalesce(array_agg(distinct x), '{}'::bigint[])
    into v_ids
    from unnest(coalesce(p_device_ids, '{}'::bigint[])) as x;

  if cardinality(v_ids) > 0 then
    select count(*) into v_owned
      from public.devices
      where id = any(v_ids) and user_id = p_user_id;
    if v_owned <> cardinality(v_ids) then
      raise exception 'device_not_found';
    end if;
  end if;

  delete from public.schedule_device where schedule_id = p_schedule_id;

  if cardinality(v_ids) > 0 then
    insert into public.schedule_device (schedule_id, device_id)
    select p_schedule_id, d_id from unnest(v_ids) as d_id;
  end if;
end;
$$;

create or replace function public.unpair_device(p_user_id uuid, p_device_id bigint)
returns jsonb
language plpgsql
as $$
declare
  v_dev      public.devices%rowtype;
  v_pet      public.pets%rowtype;
  v_feedings jsonb;
  v_schedules jsonb;
  v_schedule_ids bigint[];
  v_new_key  text;
  v_new_code text;
  v_hash     text;
begin
  -- A. Cari device milik user (kunci baris untuk serialisasi bersamaan)
  select * into v_dev
    from public.devices
    where id = p_device_id and user_id = p_user_id
    for update;
  if not found then
    raise exception 'device_not_found';
  end if;

  -- B. Snapshot riwayat pra-reset
  v_pet := null;
  begin
    select * into v_pet from public.pets where device_id = v_dev.id limit 1;
  exception when no_data_found then
    v_pet := null;
  end;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    into v_feedings
    from (select * from public.feedings where device_id = v_dev.id order by scheduled_at, id) t;

  -- schedule rows yang terpaut ke device (bisa dipakai device lain — hanya arsip snapshot)
  select coalesce(array_agg(s.id), '{}'::bigint[])
    into v_schedule_ids
    from public.schedule_device sd
    join public.feeding_schedule s on s.id = sd.schedule_id
    where sd.device_id = v_dev.id;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
    into v_schedules
    from (
      select s.* from public.feeding_schedule s
      where s.id = any(v_schedule_ids)
      order by s.feed_time, s.id
    ) t;

  v_new_key := 'pf_live_' || encode(gen_random_bytes(20), 'hex');
  v_new_code := upper(substr(encode(gen_random_bytes(8), 'hex'), 1, 10));
  v_hash := encode(digest(v_new_key, 'sha256'), 'hex');

  -- C. Simpan arsip (durable: device_id on delete set null, snapshot tetap utuh)
  insert into public.device_archive (device_id, archived_by, snapshot)
  values (v_dev.id, p_user_id, jsonb_build_object(
    'device_id', v_dev.id,
    'device_name', v_dev.name,
    'pet', to_jsonb(v_pet),
    'feedings', v_feedings,
    'feeding_schedule', v_schedules,
    'telemetry', jsonb_build_object(
      'bowl_weight_g', v_dev.bowl_weight_g,
      'bowl_read_at', v_dev.bowl_read_at,
      'hopper_level_pct', v_dev.hopper_level_pct,
      'hopper_read_at', v_dev.hopper_read_at,
      'last_seen_at', v_dev.last_seen_at,
      'paired_at', v_dev.paired_at
    )
  ));

  -- D. Hapus keterkaitan riwayat (feedings cascade dari pets)
  delete from public.schedule_device where device_id = v_dev.id;
  delete from public.pets where device_id = v_dev.id;
  -- jadwal yang kini tanpa device link (belum ada device) — hapus (aksi destruktif tapi
  -- sebuah jam yang tak terpakai device tidak berarti untuk akun ini)
  delete from public.feeding_schedule s
  where s.user_id = p_user_id
    and not exists (select 1 from public.schedule_device sd where sd.schedule_id = s.id);

  -- E. Reset device + rotate api_key
  update public.devices set
    user_id = null,
    name = case
      when hardware_id is not null then 'PawFeeder ' || replace(right(hardware_id, 5), ':', '')
      else 'PawFeeder'
    end,
    pairing_code = v_new_code,
    api_key_hash = v_hash,
    bowl_weight_g = null,
    bowl_read_at = null,
    hopper_refilled_at = null,
    hopper_level_pct = null,
    hopper_read_at = null,
    last_seen_at = null
  where id = v_dev.id;

  -- F. Return tanpa membocorkan kredensial baru ke eks-owner
  return jsonb_build_object('ok', true, 'photo_url', v_pet.photo_url);
end;
$$;

create or replace function public.pair_device_with_token(
  p_token text,
  p_hardware_id text,
  p_api_key_hash text,
  p_pairing_code text,
  p_device_name text default null
)
returns jsonb
language plpgsql
security definer set search_path = public
as $$
declare
  v_tok public.pairing_tokens%rowtype;
  v_dev public.devices%rowtype;
  v_now timestamptz := now();
  v_name text;
begin
  select * into v_tok
    from public.pairing_tokens
    where token = p_token
    for update;
  if not found or v_tok.used_at is not null or v_tok.expires_at <= v_now then
    raise exception 'token_invalid';
  end if;

  select * into v_dev
    from public.devices
    where hardware_id = p_hardware_id
    for update;

  if found and v_dev.user_id is not null and v_dev.user_id <> v_tok.user_id then
    raise exception 'device_owned_by_other';
  end if;

  v_name := nullif(btrim(coalesce(p_device_name, '')), '');

  if found then
    update public.devices set
      user_id = v_tok.user_id,
      name = coalesce(v_name, name),
      api_key_hash = p_api_key_hash,
      pairing_code = p_pairing_code,
      hopper_refilled_at = v_now,
      paired_at = v_now,
      last_seen_at = v_now
    where id = v_dev.id
    returning * into v_dev;
  else
    insert into public.devices (
      user_id, name, hardware_id, api_key_hash, pairing_code,
      hopper_capacity_g, hopper_refilled_at, paired_at, last_seen_at
    ) values (
      v_tok.user_id,
      coalesce(v_name, 'PawFeeder ' || replace(right(p_hardware_id, 5), ':', '')),
      p_hardware_id, p_api_key_hash, p_pairing_code,
      1000, v_now, v_now, v_now
    )
    returning * into v_dev;
  end if;

  update public.pairing_tokens
    set used_at = v_now, device_id = v_dev.id
    where token = p_token;

  return jsonb_build_object('device_id', v_dev.id, 'device_name', v_dev.name);
end;
$$;

-- SECURITY: fungsi SECURITY DEFINER baru wajib kunci EXECUTE (default Postgres = PUBLIC)
revoke execute on function public.replace_schedule_device_links(uuid, bigint, bigint[]) from public, anon, authenticated;
grant execute on function public.replace_schedule_device_links(uuid, bigint, bigint[]) to service_role;
revoke execute on function public.unpair_device(uuid, bigint) from public, anon, authenticated;
grant execute on function public.unpair_device(uuid, bigint) to service_role;
revoke execute on function public.pair_device_with_token(text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.pair_device_with_token(text, text, text, text, text) to service_role;

-- L14: owner cukup lewat backend; kolom secret tidak selectable langsung
revoke select on public.devices from authenticated;
grant select (id, user_id, name, hardware_id, paired_at, last_seen_at, bowl_weight_g, bowl_read_at, hopper_capacity_g, hopper_refilled_at, hopper_level_pct, hopper_read_at) on public.devices to authenticated;

-- L15: search_path eksplisit untuk fungsi definer lama
alter function public.pair_rate_allow(text, int, int) set search_path = public;
