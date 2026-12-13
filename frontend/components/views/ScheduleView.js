'use client';
import { useState } from 'react';
import Icon from '@/frontend/components/Icon';
import Modal from '@/frontend/components/Modal';
import { useApp } from '@/frontend/components/AppShell';
import { useAction, useData } from '@/frontend/components/hooks';
import { Loading, LoadError } from '@/frontend/components/ui';
import { addSchedule, deleteSchedule, getDevice, getFeedings, getSchedules, updateSchedule } from '@/frontend/data/api';
import { fmtNum, nextFeeding, untilText } from '@/frontend/utils/format';

export default function ScheduleView() {
  const { deviceId, devices, lang = 'id' } = useApp();
  const en = lang === 'en';
  const title = en ? 'Feeding Schedule' : 'Jadwal Makan';
  const [modal, setModal] = useState(null); // { type: 'edit', existing } | { type: 'delete', schedule }
  const [busy, run] = useAction();
  const state = useData(async () => {
    const [schedules, dev, feedings] = await Promise.all([
      getSchedules(),
      getDevice(deviceId),
      getFeedings(deviceId, { days: 7 }),
    ]);
    return { schedules, dev, feedings };
  }, [deviceId]);

  if (state.error) return <LoadError title={title} message={state.error} />;
  if (!state.data) return <Loading title={title} />;
  const { schedules, dev, feedings } = state.data;

  const linked = schedules.filter((s) => s.device_ids.includes(deviceId));
  const active = linked.filter((s) => s.is_active);
  const next = nextFeeding(linked);
  const avgDispensed = feedings.length ? feedings.reduce((s, f) => s + f.dispensed_g, 0) / feedings.length : null;
  const deviceName = (id) => (devices.find((d) => d.id === id) || {}).name || `#${id}`;

  const toggle = (s, checked) =>
    run(
      () => updateSchedule(s.id, { is_active: checked }),
      en ? (checked ? 'Schedule enabled' : 'Schedule disabled') : (checked ? 'Jadwal diaktifkan' : 'Jadwal dinonaktifkan'),
    );

  return (
    <>
      <div className="sch-page">
        <header className="topbar topbar-display sch-top">
          <h1>{en ? 'Feeding schedule' : 'Jadwal makan'}</h1>
          <div className="spacer" />
          <button className="btn btn-primary btn-pill-cta" type="button" onClick={() => setModal({ type: 'edit', existing: null })}>
            <Icon name="plus" />{en ? 'Add schedule' : 'Tambah jadwal'}
          </button>
        </header>

        <div className="sch-stats">
          <div className="sch-stat">
            <span className="sch-stat-k">{en ? 'Next schedule' : 'Jadwal berikutnya'}</span>
            <span className="sch-stat-v num">{next ? next.feed_time : '—'}</span>
            <span className="sch-stat-s">{next ? untilText(next.at, lang) : (en ? 'No active schedule' : 'Tidak ada jadwal aktif')}</span>
          </div>
          <div className="sch-stat">
            <span className="sch-stat-k">{en ? 'Active sessions' : 'Sesi aktif'}</span>
            <span className="sch-stat-v num">{active.length}/{linked.length}</span>
            <span className="sch-stat-s">{en ? 'sessions per day' : 'sesi per hari'}</span>
          </div>
          <div className="sch-stat">
            <span className="sch-stat-k">{en ? 'Average portion' : 'Rata-rata porsi'}</span>
            <span className="sch-stat-v num">{fmtNum(avgDispensed, 1, lang)} g</span>
            <span className="sch-stat-s">{en ? 'per session (7 days)' : 'per sesi (7 hari)'}</span>
          </div>
          <div className="sch-stat">
            <span className="sch-stat-k">{en ? 'Stock estimate' : 'Estimasi stok'}</span>
            <span className="sch-stat-v num">{en ? `~${fmtNum(dev.days_left, 1, lang)} days` : `±${fmtNum(dev.days_left, 1, lang)} hari`}</span>
            <span className="sch-stat-s">{en ? 'remaining in hopper' : 'sisa wadah'}</span>
          </div>
        </div>

        <section className="sch-list-card">
          <div className="sch-list-head">
            <h2>{en ? 'Schedule list' : 'Daftar jadwal'}</h2>
            <span className="num">{schedules.filter((s) => s.is_active).length} {en ? 'active' : 'aktif'}</span>
          </div>
          {schedules.length ? schedules.map((s) => (
            <div key={s.id} className={`sch-row ${s.is_active ? '' : 'off'}`}>
              <span className="sch-time num">{s.feed_time}</span>
              <span className="sch-dev">
                <Icon name="cpu" />
                {s.device_ids.length ? s.device_ids.map(deviceName).join(', ') : (en ? 'Unassigned' : 'Belum terhubung')}
              </span>
              <div className="sch-act">
                <label className="switch" title={en ? 'Enable/disable' : 'Aktif/nonaktif'}>
                  <input type="checkbox" checked={s.is_active} disabled={busy} onChange={(e) => toggle(s, e.target.checked)}
                    aria-label={en ? `Toggle schedule ${s.feed_time}` : `Aktifkan jadwal ${s.feed_time}`} />
                  <span />
                </label>
                <button className="btn btn-ghost btn-icon sch-ic-btn" type="button" aria-label={en ? `Edit schedule ${s.feed_time}` : `Ubah jadwal ${s.feed_time}`}
                  onClick={() => setModal({ type: 'edit', existing: s })}><Icon name="edit" /></button>
                <button className="btn btn-ghost btn-icon sch-ic-btn" type="button" aria-label={en ? `Delete schedule ${s.feed_time}` : `Hapus jadwal ${s.feed_time}`}
                  onClick={() => setModal({ type: 'delete', schedule: s })}><Icon name="trash" /></button>
              </div>
            </div>
          )) : <div className="empty">{en ? 'No schedules yet. Add your first feeding time.' : 'Belum ada jadwal. Tambahkan jadwal pertama.'}</div>}
        </section>

        <footer className="sch-foot">
          <div className="sch-foot-item"><Icon name="clock" /><span>{en ? 'Schedules are stored on the device so dispensing continues automatically even if WiFi drops.' : 'Jadwal tersimpan di perangkat sehingga tetap berjalan otomatis meski WiFi terputus.'}</span></div>
          <div className="sch-foot-item"><Icon name="bowl" /><span>{en ? 'Portion weight is measured automatically each session to calculate appetite percentage.' : 'Berat porsi tiap sesi ditimbang otomatis untuk menghitung persentase nafsu makan.'}</span></div>
        </footer>
      </div>

      {modal && modal.type === 'edit' && (
        <ScheduleModal existing={modal.existing} schedules={schedules} devices={devices} busy={busy} lang={lang} onClose={() => setModal(null)}
          onSave={async (feed_time, device_ids) => {
            const ok = await run(
              () => (modal.existing ? updateSchedule(modal.existing.id, { feed_time, device_ids }) : addSchedule({ feed_time, device_ids })),
              en ? (modal.existing ? 'Schedule updated' : 'Schedule added') : (modal.existing ? 'Jadwal diperbarui' : 'Jadwal ditambahkan'),
            );
            if (ok) setModal(null);
          }} />
      )}
      {modal && modal.type === 'delete' && (
        <Modal onClose={() => setModal(null)}>
          <h3>{en ? `Delete schedule ${modal.schedule.feed_time}?` : `Hapus jadwal ${modal.schedule.feed_time}?`}</h3>
          <p className="muted small">{en ? 'Past feeding history from this schedule will be preserved.' : 'Riwayat makan dari jadwal ini tetap tersimpan (schedule_id menjadi kosong).'}</p>
          <div className="modal-actions">
            <button className="btn btn-ghost" type="button" onClick={() => setModal(null)}>{en ? 'Cancel' : 'Batal'}</button>
            <button className="btn btn-danger" type="button" disabled={busy} onClick={async () => {
              if (await run(() => deleteSchedule(modal.schedule.id), en ? 'Schedule deleted' : 'Jadwal dihapus')) setModal(null);
            }}><Icon name="trash" />{busy ? (en ? 'Deleting…' : 'Menghapus…') : (en ? 'Delete' : 'Hapus')}</button>
          </div>
        </Modal>
      )}
    </>
  );
}

function ScheduleModal({ existing, schedules, devices, busy, lang = 'id', onClose, onSave }) {
  const en = lang === 'en';
  const [time, setTime] = useState(existing ? existing.feed_time : '08:00');
  const [deviceIds, setDeviceIds] = useState(existing ? existing.device_ids : devices.map((d) => d.id));
  const [err, setErr] = useState('');

  const hasSubset = !!(existing && existing.device_ids.length > 1 && existing.device_ids.length < devices.length);
  const selectedVal = devices.length > 1 && deviceIds.length === devices.length
    ? 'all'
    : deviceIds.length > 1
      ? 'subset'
      : String(deviceIds[0] ?? (devices[0]?.id ?? ''));
  const onSelectDevice = (val) => {
    setErr('');
    if (val === 'all') setDeviceIds(devices.map((d) => d.id));
    else if (val === 'subset' && existing) setDeviceIds(existing.device_ids);
    else if (val) setDeviceIds([Number(val)]);
    else setDeviceIds([]);
  };

  const onSubmit = (e) => {
    e.preventDefault();
    if (!time) return setErr(en ? 'Time is required.' : 'Jam wajib diisi.');
    if (schedules.some((s) => s.feed_time === time && (!existing || s.id !== existing.id))) {
      return setErr(en ? 'A schedule already exists at this time.' : 'Sudah ada jadwal di jam ini.');
    }
    onSave(time, deviceIds);
  };

  return (
    <Modal onClose={onClose}>
      <div className="confirm-dialog sch-dialog">
        <h3>{existing ? (en ? 'Edit schedule' : 'Ubah jadwal') : (en ? 'Add schedule' : 'Tambah jadwal')}</h3>
        <form className="form" onSubmit={onSubmit} noValidate>
          <div className="field">
            <label htmlFor="fTime">{en ? 'Time' : 'Jam'}</label>
            <input className="input" type="time" id="fTime" required value={time} onChange={(e) => { setTime(e.target.value); setErr(''); }} />
          </div>
          <div className="field">
            <label htmlFor="fDev">{en ? 'Device' : 'Perangkat'}</label>
            <select className="input pet-select" id="fDev" value={selectedVal} disabled={!devices.length}
              onChange={(e) => onSelectDevice(e.target.value)}>
              {hasSubset && (
                <option value="subset">
                  {existing.device_ids.map((id) => (devices.find((d) => d.id === id) || {}).name || `#${id}`).join(', ')}
                </option>
              )}
              {devices.length > 1 && <option value="all">{en ? 'All devices' : 'Semua perangkat'}</option>}
              {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select>
          </div>
          {err && <div className="tiny" style={{ color: 'var(--st-urgent-ink)' }}>{err}</div>}
          <div className="modal-actions">
            <button type="button" className="btn btn-ghost" onClick={onClose}>{en ? 'Cancel' : 'Batal'}</button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Icon name="check" />{busy ? (en ? 'Saving…' : 'Menyimpan…') : (en ? 'Save' : 'Simpan')}
            </button>
          </div>
        </form>
      </div>
    </Modal>
  );
}
