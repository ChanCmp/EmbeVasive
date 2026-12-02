'use client';
import { useState } from 'react';
import Icon from '@/frontend/components/Icon';
import Modal from '@/frontend/components/Modal';
import { useApp } from '@/frontend/components/AppShell';
import { useData } from '@/frontend/components/hooks';
import { Loading, LoadError, NotifItem, SevBadge, Topbar } from '@/frontend/components/ui';
import { getNotifications, markAllRead, markNotificationRead } from '@/frontend/data/api';
import { SEVERITY_META } from '@/shared/domain/severity';
import { fmtDate, fmtTime, timeAgo } from '@/frontend/utils/format';

const TITLE = 'Notifikasi';
const KIND_ICON = { appetite: 'activity', stock: 'box', offline: 'wifiOff' };

export default function NotificationsView() {
  const { refresh, toast, deviceId } = useApp();
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState(null);
  const state = useData(() => getNotifications(deviceId), [deviceId]);

  if (state.error && !state.data) return <LoadError title={TITLE} message={state.error} />;
  if (!state.data) return <Loading title={TITLE} />;
  const all = state.data;
  const unread = all.filter((n) => !n.read);
  const list = filter === 'unread' ? unread : all;

  const openNotif = async (n) => {
    setSelected(n);
    if (!n.read) {
      await markNotificationRead(n.id);
      refresh();
    }
  };

  return (
    <>
      <header className="topbar topbar-display notif-topbar">
        <h1>{TITLE}</h1>
        <div className="spacer" />
        <button className="btn notif-mark-ghost" type="button" disabled={!unread.length} onClick={async () => {
          await markAllRead(unread.map((n) => n.id)); toast('Semua notifikasi ditandai dibaca'); refresh();
        }}><Icon name="check" />Tandai semua dibaca</button>
      </header>

      <div className="filters" style={{ marginBottom: 'var(--gap)' }}>
        <div className="seg" role="group" aria-label="Filter">
          <button type="button" className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>Semua ({all.length})</button>
          <button type="button" className={filter === 'unread' ? 'on' : ''} onClick={() => setFilter('unread')}>Belum dibaca ({unread.length})</button>
        </div>
      </div>

      <section className="card notif-list-card">
        {list.length ? list.map((n) => (
          <button key={n.id} type="button" className={`notif-row ${n.read ? 'is-read' : ''}`} onClick={() => openNotif(n)}>
            <span className="notif-ic" style={{ background: `var(--st-${n.severity}-bg)`, color: `var(--st-${n.severity}-ink)` }}>
              <Icon name={KIND_ICON[n.kind]} />
            </span>
            <span className="notif-title">{n.title}</span>
            <span className="notif-right">
              {!n.read && <span className="notif-dot" aria-label="Belum dibaca" />}
              <span className="notif-time num">{timeAgo(n.at)}</span>
              <svg className="ic notif-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
            </span>
          </button>
        )) : <div className="empty">Tidak ada notifikasi.</div>}
      </section>

      {selected && (
        <Modal onClose={() => setSelected(null)}>
          <div className="confirm-dialog">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="list-icon" style={{ background: `var(--st-${selected.severity}-bg)`, color: `var(--st-${selected.severity}-ink)` }}>
                <Icon name={KIND_ICON[selected.kind]} />
              </span>
              <div style={{ minWidth: 0 }}>
                <h3 style={{ fontSize: 18 }}>{selected.title}</h3>
                <div className="tiny" style={{ marginTop: 2 }}>
                  {fmtDate(selected.at)} · {fmtTime(selected.at)} · {SEVERITY_META[selected.severity]?.label || selected.severity}
                </div>
              </div>
            </div>
            <p className="confirm-dialog-lead" style={{ color: 'var(--ink)' }}>{selected.desc}</p>
            <div className="modal-actions">
              <button className="btn btn-primary" type="button" onClick={() => setSelected(null)}>Tutup</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
