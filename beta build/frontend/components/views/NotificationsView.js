'use client';
import { useState } from 'react';
import Icon from '@/frontend/components/Icon';
import Modal from '@/frontend/components/Modal';
import { useApp } from '@/frontend/components/AppShell';
import { useData } from '@/frontend/components/hooks';
import { Loading, LoadError } from '@/frontend/components/ui';
import { getNotifications, markAllRead, markNotificationRead } from '@/frontend/data/api';
import { fmtDate, fmtTime, timeAgo } from '@/frontend/utils/format';
import { localizeNotif, sevLabel } from '@/frontend/utils/i18n';

const KIND_ICON = { appetite: 'activity', stock: 'box', offline: 'wifiOff' };

export default function NotificationsView() {
  const { refresh, toast, deviceId, lang = 'id' } = useApp();
  const en = lang === 'en';
  const title = en ? 'Notifications' : 'Notifikasi';
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState(null);
  const state = useData(() => getNotifications(deviceId), [deviceId]);

  if (state.error && !state.data) return <LoadError title={title} message={state.error} />;
  if (!state.data) return <Loading title={title} />;
  const all = state.data.map((n) => localizeNotif(n, lang));
  const unread = all.filter((n) => !n.read);
  const list = filter === 'unread' ? unread : all;
  const activeSelected = selected ? localizeNotif(selected, lang) : null;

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
        <h1>{title}</h1>
        <div className="spacer" />
        <button className="btn notif-mark-ghost" type="button" disabled={!unread.length} onClick={async () => {
          await markAllRead(unread.map((n) => n.id));
          toast(en ? 'All notifications marked as read' : 'Semua notifikasi ditandai dibaca');
          refresh();
        }}><Icon name="check" />{en ? 'Mark all read' : 'Tandai semua dibaca'}</button>
      </header>

      <div className="filters" style={{ marginBottom: 'var(--gap)' }}>
        <div className="seg" role="group" aria-label="Filter">
          <button type="button" className={filter === 'all' ? 'on' : ''} onClick={() => setFilter('all')}>
            {en ? `All (${all.length})` : `Semua (${all.length})`}
          </button>
          <button type="button" className={filter === 'unread' ? 'on' : ''} onClick={() => setFilter('unread')}>
            {en ? `Unread (${unread.length})` : `Belum dibaca (${unread.length})`}
          </button>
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
              {!n.read && <span className="notif-dot" aria-label={en ? 'Unread' : 'Belum dibaca'} />}
              <span className="notif-time num">{timeAgo(n.at, lang)}</span>
              <svg className="ic notif-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="m9 6 6 6-6 6" /></svg>
            </span>
          </button>
        )) : <div className="empty">{en ? 'No notifications.' : 'Tidak ada notifikasi.'}</div>}
      </section>

      {activeSelected && (
        <Modal onClose={() => setSelected(null)}>
          <div className="confirm-dialog">
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="list-icon" style={{ background: `var(--st-${activeSelected.severity}-bg)`, color: `var(--st-${activeSelected.severity}-ink)` }}>
                <Icon name={KIND_ICON[activeSelected.kind]} />
              </span>
              <div style={{ minWidth: 0 }}>
                <h3 style={{ fontSize: 18 }}>{activeSelected.title}</h3>
                <div className="tiny" style={{ marginTop: 2 }}>
                  {fmtDate(activeSelected.at, lang)} · {fmtTime(activeSelected.at)} · {sevLabel(activeSelected.severity, lang)}
                </div>
              </div>
            </div>
            <p className="confirm-dialog-lead" style={{ color: 'var(--ink)' }}>{activeSelected.desc}</p>
            <div className="modal-actions">
              <button className="btn btn-primary" type="button" onClick={() => setSelected(null)}>{en ? 'Close' : 'Tutup'}</button>
            </div>
          </div>
        </Modal>
      )}
    </>
  );
}
