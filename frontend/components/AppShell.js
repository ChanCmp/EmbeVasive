'use client';
/* Kerangka aplikasi: sidebar, navigasi bawah (HP), tema, toast,
   badge notifikasi, data realtime, dan pemilih foto pet.
   Semua halaman dashboard mengakses ini lewat useApp(). */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Icon from './Icon';
import Modal from './Modal';
import ConnectDeviceView from './views/ConnectDeviceView';
import { getNotifications, getSession, signOut, subscribe, uploadPetPhoto } from '@/frontend/data/api';
import { PHOTO_TYPES, resizeImage } from '@/frontend/utils/photo';
import { getBrowserClient } from '@/frontend/supabase';

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

const NAV = [
  { href: '/', label: 'Menu Utama', short: 'Utama', icon: 'home' },
  { href: '/riwayat', label: 'Riwayat Makan', short: 'Riwayat', icon: 'chart' },
  { href: '/jadwal', label: 'Jadwal', short: 'Jadwal', icon: 'calendar' },
  { href: '/notifikasi', label: 'Notifikasi', short: 'Notif', icon: 'bell' },
  { href: '/pet', label: 'Profil Pet', short: 'Pet', icon: 'paw' },
  { href: '/perangkat', label: 'Perangkat', short: 'Alat', icon: 'cpu' },
];

const THEMES = ['auto', 'light', 'dark'];
const THEME_LABEL = { auto: ['monitor', 'Tema: otomatis'], light: ['sun', 'Tema: terang'], dark: ['moon', 'Tema: gelap'] };
const THEME_KEY = 'petfeeder.theme';
const DEVICE_KEY = 'petfeeder.activeDevice';

export default function AppShell({ children }) {
  const pathname = usePathname();
  const [user, setUser] = useState(undefined); // undefined = masih dimuat, null = gagal dimuat
  const [unread, setUnread] = useState(0);
  const [version, setVersion] = useState(0); // naik setiap ada perubahan data -> halaman memuat ulang
  const [live, setLive] = useState(null);    // { bowl, at } dari realtime (device aktif saja)
  const deviceIdRef = useRef(null);
  const [toasts, setToasts] = useState([]);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [theme, setTheme] = useState('auto');
  const [deviceId, setDeviceId] = useState(null);

  const toast = useCallback((msg, icon = 'check') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((t) => [...t, { id, msg, icon }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3200);
  }, []);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);

  useEffect(() => {
    getSession().then(setUser).catch((err) => {
      if (err.status === 401) window.location.replace('/login'); // belum login / sesi habis
      else setUser(null);
    });
  }, [version]);

  // perangkat aktif: localStorage dipakai saja sebagai jalan keluar; validitas selalu dicek terhadap user.devices
  useEffect(() => {
    if (!user || !user.devices) return;
    if (!user.devices.length) return;
    let stored = null;
    try { stored = Number(localStorage.getItem(DEVICE_KEY)) || null; } catch { /* storage diblokir */ }
    const exists = stored && user.devices.some((d) => d.id === stored);
    const next = exists ? stored : user.devices[0].id;
    setDeviceId(next);
    try { localStorage.setItem(DEVICE_KEY, String(next)); } catch { /* storage diblokir */ }
  }, [user]);

  const changeDevice = useCallback((id) => {
    setDeviceId(id);
    try { localStorage.setItem(DEVICE_KEY, String(id)); } catch { /* storage diblokir */ }
    refresh();
  }, [refresh]);

  const logout = async (e) => {
    e.preventDefault();
    await signOut();
    window.location.replace('/login');
  };

  useEffect(() => {
    if (!deviceId) return;
    let alive = true;
    getNotifications(deviceId)
      .then((list) => { if (alive) setUnread(list.filter((n) => !n.read).length); })
      .catch(() => { if (alive) setUnread(0); });
    return () => { alive = false; };
  }, [deviceId, version, pathname]);

  // realtime: mock mengirim berat bowl; Supabase mengirim "refresh" saat feedings/devices berubah
  useEffect(() => { deviceIdRef.current = deviceId; setLive(null); }, [deviceId]);

  // realtime: mock mengirim berat bowl; Supabase mengirim "refresh" saat feedings/devices berubah
  useEffect(() => subscribe((msg) => {
    if (msg.type === 'bowl_weight' && msg.device_id === deviceIdRef.current) setLive({ bowl: msg.value, at: msg.at });
    else if (msg.type === 'refresh') refresh();
  }), [refresh]);

  // tema: nilai awal sudah dipasang skrip di <head> (app/layout.js) supaya tidak berkedip
  useEffect(() => {
    try { setTheme(localStorage.getItem(THEME_KEY) || 'auto'); } catch { /* storage diblokir */ }
  }, []);
  const cycleTheme = () => {
    const next = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
    setTheme(next);
    if (next === 'auto') {
      document.documentElement.removeAttribute('data-theme');
      document.documentElement.classList.toggle('dark', window.matchMedia('(prefers-color-scheme: dark)').matches);
    } else {
      document.documentElement.setAttribute('data-theme', next);
      document.documentElement.classList.toggle('dark', next === 'dark');
    }
    try { localStorage.setItem(THEME_KEY, next); } catch { /* storage diblokir */ }
  };

  const pickPhoto = useCallback(() => {
    if (!deviceId) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = PHOTO_TYPES.join(',');
    input.addEventListener('change', async () => {
      const file = input.files[0];
      if (!file) return;
      setPhotoBusy(true);
      try {
        const res = await uploadPetPhoto(deviceId, await resizeImage(file));
        toast('Foto pet diperbarui');
        if (res && res.warnings && res.warnings.length) toast(res.warnings[0], 'alert');
        refresh();
      } catch (err) {
        toast(err.message, 'alert');
      } finally {
        setPhotoBusy(false);
      }
    });
    input.click();
  }, [toast, refresh, deviceId]);

  const isActive = (href) => (href === '/' ? pathname === '/' : pathname.startsWith(href));
  const navItem = (r, mobile) => (
    <Link key={r.href} href={r.href} className={isActive(r.href) ? 'active' : ''} aria-current={isActive(r.href) ? 'page' : undefined}>
      <Icon name={r.icon} />
      <span>{mobile ? r.short : r.label}</span>
      {r.href === '/notifikasi' && unread > 0 && <span className="badge">{unread}</span>}
    </Link>
  );

  const [themeIcon, themeLabel] = THEME_LABEL[theme];
  const devices = user && user.devices ? user.devices : [];
  const mainContent = user === undefined ? null
    : user === null ? (
      <div className="card" role="alert" style={{ maxWidth: 480 }}>
        <div className="empty">
          <Icon name="alert" />
          <p><b>Sesi gagal dimuat.</b></p>
          <p className="muted small">Kemungkinan koneksi putus atau sesi habis. Coba lagi.</p>
          <button type="button" className="btn" onClick={() => window.location.reload()}>Coba lagi</button>
        </div>
      </div>
    )
    : devices.length === 0 ? <ConnectDeviceView onConnected={refresh} />
    : deviceId == null ? null
    : children;

  return (
    <AppCtx.Provider value={{ toast, refresh, version, live, deviceId, setDeviceId: changeDevice, devices, pickPhoto, photoBusy }}>
      <div className="app">
        <aside className="sidebar sidebar-oled" aria-label="Navigasi utama">
          <div className="brand">
            <div className="brand-logo"><Icon name="paw" /></div>
            <div className="brand-name">PawFeeder</div>
          </div>
          {devices.length > 1 && (
            <label className="device-switch">
              <span className="tiny">Perangkat</span>
              <select className="input" aria-label="Pilih perangkat" value={deviceId ?? ''} onChange={(e) => changeDevice(Number(e.target.value))}>
                {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
          )}
          <nav className="nav">{NAV.map((r) => navItem(r, false))}</nav>
          <div className="sidebar-foot">
            <UserMenuDropup user={user} logout={logout} toast={toast} prefix="um" />
          </div>
        </aside>

        {pathname === '/' && (
          <button type="button" className="theme-fab" onClick={cycleTheme} aria-label={themeLabel} title={themeLabel}>
            <Icon name={themeIcon} />
          </button>
        )}

        <main className="main main-oled" tabIndex={-1}>{mainContent}</main>
      </div>

      <nav className="mobile-nav" aria-label="Navigasi">
        {devices.length > 1 && (
          <select className="input device-switch-mobile" aria-label="Pilih perangkat" value={deviceId ?? ''} onChange={(e) => changeDevice(Number(e.target.value))}>
            {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
        )}
        {NAV.map((r) => navItem(r, true))}
      </nav>

      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div className="toast" key={t.id}><Icon name={t.icon} /><span>{t.msg}</span></div>
        ))}
      </div>
      <ChangePasswordModalHost toast={toast} userEmail={user?.email} />
    </AppCtx.Provider>
  );
}

const USER_AVATAR_KEY = 'petfeeder.userAvatar';

function UserMenuDropup({ user, logout, toast, prefix = 'um1', showChev = false }) {
  const [open, setOpen] = useState(false);
  const [avatar, setAvatar] = useState(null);
  const wrapRef = useRef(null);

  useEffect(() => {
    try {
      const saved = localStorage.getItem(USER_AVATAR_KEY);
      if (saved && (saved.startsWith('data:image/') || saved.startsWith('http'))) {
        setAvatar(saved);
      } else if (saved) {
        localStorage.removeItem(USER_AVATAR_KEY);
      }
    } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDown = (e) => { if (wrapRef.current && !wrapRef.current.contains(e.target)) setOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  const pickAvatar = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = PHOTO_TYPES.join(',');
    input.addEventListener('change', async () => {
      const file = input.files && input.files[0];
      if (!file) return;
      try {
        const resized = await resizeImage(file, 256);
        const dataUrl = typeof resized === 'string'
          ? resized
          : await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error('Gagal membaca file gambar'));
            reader.readAsDataURL(resized);
          });
        if (!dataUrl.startsWith('data:image/')) throw new Error('Format gambar tidak didukung');
        setAvatar(dataUrl);
        try { localStorage.setItem(USER_AVATAR_KEY, dataUrl); } catch { /* ignore */ }
        toast('Foto profil diperbarui');
        setOpen(false);
      } catch (err) {
        toast(err.message || 'Gagal memproses foto', 'alert');
      }
    });
    input.click();
  };

  const removeAvatar = () => {
    setAvatar(null);
    try { localStorage.removeItem(USER_AVATAR_KEY); } catch { /* ignore */ }
    toast('Foto profil dihapus');
    setOpen(false);
  };

  const email = user ? user.email : '—';
  const initial = user && user.email ? user.email[0].toUpperCase() : '?';

  const openChangePw = () => {
    setOpen(false);
    window.dispatchEvent(new CustomEvent('pawfeeder:open-pw'));
  };

  return (
    <div className={`${prefix}-wrap`} ref={wrapRef}>
      {open && (
        <div className={`${prefix}-menu`} role="menu" aria-label="Menu akun">
          <div className={`${prefix}-head`} aria-disabled="true">{email}</div>
          <button type="button" className={`${prefix}-item`} role="menuitem" onClick={openChangePw}>
            <Icon name="lock" /><span>Ganti password</span>
          </button>
          <button type="button" className={`${prefix}-item`} role="menuitem" onClick={pickAvatar}>
            <Icon name="camera" /><span>Ganti foto profil</span>
          </button>
          <button type="button" className={`${prefix}-item`} role="menuitem" disabled={!avatar} onClick={removeAvatar}>
            <Icon name="trash" /><span>Hapus foto profil</span>
          </button>
          <div className={`${prefix}-sep`} />
          <button type="button" className={`${prefix}-item danger`} role="menuitem" onClick={(e) => { setOpen(false); logout(e); }}>
            <Icon name="logout" /><span>Keluar</span>
          </button>
        </div>
      )}
      <button
        type="button"
        className={`${prefix}-btn`}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <div className={`${prefix}-av`}>
          {avatar ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatar} alt="Foto profil" />
          ) : initial}
        </div>
        <div className={`${prefix}-email`}>{email}</div>
      </button>
    </div>
  );
}

function ChangePasswordModalHost({ toast, userEmail }) {
  const [open, setOpen] = useState(false);
  const [cur, setCur] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const onOpen = () => {
      setCur(''); setNext(''); setConfirm(''); setErr('');
      setOpen(true);
    };
    window.addEventListener('pawfeeder:open-pw', onOpen);
    return () => window.removeEventListener('pawfeeder:open-pw', onOpen);
  }, []);

  if (!open) return null;

  const onSubmit = async (e) => {
    e.preventDefault();
    if (!cur.trim()) return setErr('Masukkan password saat ini.');
    if (next.length < 6) return setErr('Password baru minimal 6 karakter.');
    if (next !== confirm) return setErr('Konfirmasi password tidak cocok.');
    if (next === cur) return setErr('Password baru harus berbeda dari password saat ini.');
    setBusy(true);
    setErr('');
    try {
      if (!userEmail) throw new Error('Akun belum termuat. Coba lagi.');
      const sb = getBrowserClient();
      const { error: signInError } = await sb.auth.signInWithPassword({ email: userEmail, password: cur });
      if (signInError) throw new Error('Password saat ini salah.');
      const { error: updateError } = await sb.auth.updateUser({ password: next });
      if (updateError) throw new Error('Gagal mengganti password: ' + updateError.message);
      toast('Password berhasil diperbarui');
      setOpen(false);
    } catch (ex) {
      setErr(ex.message || 'Gagal mengganti password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={() => !busy && setOpen(false)}>
      <form className="confirm-dialog" onSubmit={onSubmit}>
        <h3>Ganti password</h3>
        <p className="confirm-dialog-lead">Perbarui password akun yang digunakan untuk masuk ke PawFeeder.</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
          <label className="field">
            <span>Password saat ini</span>
            <input className="input" type="password" autoComplete="current-password" value={cur}
              onChange={(e) => { setCur(e.target.value); setErr(''); }} required />
          </label>
          <label className="field">
            <span>Password baru</span>
            <input className="input" type="password" autoComplete="new-password" minLength={6} value={next}
              onChange={(e) => { setNext(e.target.value); setErr(''); }} required />
          </label>
          <label className="field">
            <span>Konfirmasi password baru</span>
            <input className="input" type="password" autoComplete="new-password" minLength={6} value={confirm}
              onChange={(e) => { setConfirm(e.target.value); setErr(''); }} required />
          </label>
          {err && <div className="tiny" style={{ color: 'var(--st-urgent-ink)' }}>{err}</div>}
        </div>
        <div className="modal-actions">
          <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => setOpen(false)}>Batal</button>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            <Icon name="check" />{busy ? 'Menyimpan…' : 'Simpan password'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
