-- Urutan migrasi DB lama: (1) migrate-pairing-code.sql → (2) migrate-multi-device.sql
--   → (3) migrate-device-archive.sql → (4) migrate-reverse-pair.sql
--   → (5) migrate-rate-limit.sql → (6) migrate-reclassify-target.sql.
-- H6/M13/M26: reclassify hanya baris target saat leftover masuk, lock pets, persist baseline_pct/drop_pct.
-- Kontrak produk: threshold/status lama TIDAK dihitung ulang; hanya sesi yang di-PATCH.
-- Jalankan pada DB yang sudah punya reclassify_feedings(p_pet_id, p_window).
alter table public.feedings add column if not exists baseline_pct numeric(5,1);
alter table public.feedings add column if not exists drop_pct numeric(5,1);

drop function if exists public.reclassify_feedings(bigint, int);
create or replace function public.reclassify_feedings(p_pet_id bigint, p_window int default 10, p_feeding_id bigint default null)
returns void
language plpgsql
as $$
declare
  v_pet      public.pets%rowtype;
  v_f        record;
  v_normals  numeric[] := '{}';
  v_n        int;
  v_streak   int := 0;
  v_consumed numeric;
  v_baseline numeric;
  v_drop     numeric;
  v_status   text;
begin
  select * into v_pet from public.pets where id = p_pet_id for update;
  if not found then
    raise exception 'pet % tidak ditemukan', p_pet_id;
  end if;

  for v_f in
    select id, dispensed_g, leftover_g, status, baseline_pct, drop_pct
    from public.feedings
    where pet_id = p_pet_id
    order by scheduled_at, id
  loop
    continue when v_f.leftover_g is null or v_f.dispensed_g <= 0;

    v_consumed := greatest(0, (v_f.dispensed_g - v_f.leftover_g) / v_f.dispensed_g) * 100;
    v_status := 'normal';
    v_baseline := null;
    v_drop := null;
    v_n := coalesce(array_length(v_normals, 1), 0);

    if v_n >= 3 then
      select avg(x) into v_baseline from unnest(v_normals[greatest(1, v_n - p_window + 1):]) as x;
      if v_baseline > 0 then
        v_drop := greatest(0, (v_baseline - v_consumed) / v_baseline * 100);
        v_streak := case when v_drop >= v_pet.moderate_pct then v_streak + 1 else 0 end;

        if v_drop >= v_pet.urgent_pct then v_status := 'urgent';
        elsif v_streak >= v_pet.moderate_session then v_status := 'moderate';
        elsif v_drop >= v_pet.watch_pct then v_status := 'watch';
        end if;
      end if;
      v_baseline := round(v_baseline, 1);
      v_drop := round(v_drop, 1);
    end if;

    if (case when p_feeding_id is not null and v_f.id <> p_feeding_id and v_f.status is not null
             then v_f.status else v_status end) = 'normal' then
      v_normals := v_normals || v_consumed;
    end if;

    if (p_feeding_id is null or v_f.id = p_feeding_id)
       and (v_f.status is distinct from v_status
            or v_f.baseline_pct is distinct from v_baseline
            or v_f.drop_pct is distinct from v_drop) then
      update public.feedings
         set status = v_status,
             baseline_pct = v_baseline,
             drop_pct = v_drop
       where id = v_f.id;
    end if;
  end loop;
end;
$$;

revoke execute on function public.reclassify_feedings(bigint, int, bigint) from public, anon, authenticated;
grant execute on function public.reclassify_feedings(bigint, int, bigint) to service_role;