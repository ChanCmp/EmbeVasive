'use client';
/* Kerangka aplikasi: sidebar, navigasi bawah (HP), tema, bahasa, toast,
   badge notifikasi, data realtime, dan pemilih foto pet.
   Semua halaman dashboard mengakses ini lewat useApp(). */
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import Icon from './Icon';
import Modal from './Modal';
import ConnectDeviceView from './views/ConnectDeviceView';
import { changePassword, getNotifications, getSession, signOut, subscribe, uploadPetPhoto } from '@/frontend/data/api';
import { PHOTO_TYPES, resizeImage } from '@/frontend/utils/photo';
import { clearReadIds } from '@/frontend/utils/read-state';

const AppCtx = createContext(null);
export const useApp = () => useContext(AppCtx);

const NAV = [
  { href: '/', label: { id: 'Menu Utama', en: 'Dashboard' }, short: { id: 'Utama', en: 'Home' }, icon: 'home' },
  { href: '/riwayat', label: { id: 'Riwayat Makan', en: 'Feeding History' }, short: { id: 'Riwayat', en: 'History' }, icon: 'chart' },
  { href: '/jadwal', label: { id: 'Jadwal', en: 'Schedule' }, short: { id: 'Jadwal', en: 'Schedule' }, icon: 'calendar' },
  { href: '/notifikasi', label: { id: 'Notifikasi', en: 'Notifications' }, short: { id: 'Notif', en: 'Alerts' }, icon: 'bell' },
  { href: '/pet', label: { id: 'Profil Pet', en: 'Pet Profile' }, short: { id: 'Pet', en: 'Pet' }, icon: 'paw' },
  { href: '/perangkat', label: { id: 'Perangkat', en: 'Devices' }, short: { id: 'Alat', en: 'Device' }, icon: 'cpu' },
];

const THEMES = ['auto', 'light', 'dark'];
const THEME_LABEL = {
  auto: ['monitor', { id: 'Tema: otomatis', en: 'Theme: auto' }],
  light: ['sun', { id: 'Tema: terang', en: 'Theme: light' }],
  dark: ['moon', { id: 'Tema: gelap', en: 'Theme: dark' }],
};
const THEME_KEY = 'petfeeder.theme';
const LANG_KEY = 'petfeeder.lang';
const DEVICE_KEY = 'petfeeder.activeDevice';
const USER_AVATAR_KEY = 'petfeeder.userAvatar';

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
  const [lang, setLang] = useState('id');
  const [deviceId, setDeviceId] = useState(null);
  const [holdView, setHoldView] = useState(false);

  const toastTimersRef = useRef([]);
  useEffect(() => () => toastTimersRef.current.forEach(clearTimeout), []);

  const toast = useCallback((msg, icon = 'check') => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((t) => [...t, { id, msg, icon }]);
    const timer = setTimeout(() => {
      toastTimersRef.current = toastTimersRef.current.filter((x) => x !== timer);
      setToasts((t) => t.filter((x) => x.id !== id));
    }, 3200);
    toastTimersRef.current.push(timer);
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
  }, []);

  const logout = async (e) => {
    e.preventDefault();
    try {
      await signOut();
    } finally {
      clearReadIds();
      try {
        localStorage.removeItem(DEVICE_KEY);
        localStorage.removeItem(USER_AVATAR_KEY);
      } catch { /* storage diblokir */ }
      window.location.replace('/login');
    }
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
    try {
      const savedLang = localStorage.getItem(LANG_KEY);
      if (savedLang === 'en' || savedLang === 'id') {
        setLang(savedLang);
        document.documentElement.lang = savedLang;
      }
    } catch { /* storage diblokir */ }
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

  const toggleLang = useCallback(() => {
    setLang((prev) => {
      const next = prev === 'id' ? 'en' : 'id';
      document.documentElement.lang = next;
      try { localStorage.setItem(LANG_KEY, next); } catch { /* storage diblokir */ }
      return next;
    });
  }, []);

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
        const res = await uploadPetPhoto(deviceId, await resizeImage(file, 512, lang));
        toast(lang === 'en' ? 'Pet photo updated' : 'Foto pet diperbarui');
        if (res && res.warnings && res.warnings.length) toast(res.warnings[0], 'alert');
        refresh();
      } catch (err) {
        toast(err.message, 'alert');
      } finally {
        setPhotoBusy(false);
      }
    });
    input.click();
  }, [toast, refresh, deviceId, lang]);

  const isActive = (href) => (href === '/' ? pathname === '/' : pathname.startsWith(href));
  const navItem = (r, mobile) => (
    <Link key={r.href} href={r.href} className={isActive(r.href) ? 'active' : ''} aria-current={isActive(r.href) ? 'page' : undefined}>
      <Icon name={r.icon} />
      <span>{mobile ? r.short[lang] : r.label[lang]}</span>
      {r.href === '/notifikasi' && unread > 0 && <span className="badge">{unread}</span>}
    </Link>
  );

  const [themeIcon, themeLabelMap] = THEME_LABEL[theme];
  const themeLabel = themeLabelMap[lang];
  const langCode = lang === 'en' ? 'EN' : 'ID';
  const langLabel = lang === 'en' ? 'Language: English (switch to ID)' : 'Bahasa: Indonesia (ganti ke EN)';
  const devices = user && user.devices ? user.devices : [];
  const mainContent = user === undefined ? null
    : user === null ? (
      <div className="card" role="alert" style={{ maxWidth: 480 }}>
        <div className="empty">
          <Icon name="alert" />
          <p><b>{lang === 'en' ? 'Failed to load session.' : 'Sesi gagal dimuat.'}</b></p>
          <p className="muted small">{lang === 'en' ? 'Connection may have dropped or session expired. Try again.' : 'Kemungkinan koneksi putus atau sesi habis. Coba lagi.'}</p>
          <button type="button" className="btn" onClick={() => window.location.reload()}>{lang === 'en' ? 'Retry' : 'Coba lagi'}</button>
        </div>
      </div>
    )
    : devices.length === 0 && !holdView ? <ConnectDeviceView onConnected={refresh} />
    : deviceId == null && !holdView ? null
    : children;

  return (
    <AppCtx.Provider value={{ toast, refresh, version, live, deviceId, setDeviceId: changeDevice, devices, pickPhoto, photoBusy, setHoldView, lang, setLang, toggleLang }}>
      <div className="app">
        <aside className="sidebar sidebar-oled" aria-label={lang === 'en' ? 'Main navigation' : 'Navigasi utama'}>
          <div className="brand">
            <div className="brand-logo"><Icon name="paw" /></div>
            <div className="brand-name">PawFeeder</div>
          </div>
          {devices.length > 1 && (
            <label className="device-switch">
              <span className="tiny">{lang === 'en' ? 'Device' : 'Perangkat'}</span>
              <select className="input" aria-label={lang === 'en' ? 'Select device' : 'Pilih perangkat'} value={deviceId ?? ''} onChange={(e) => changeDevice(Number(e.target.value))}>
                {devices.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </label>
          )}
          <nav className="nav">{NAV.map((r) => navItem(r, false))}</nav>
          <div className="sidebar-foot">
            <UserMenuDropup user={user} logout={logout} toast={toast} lang={lang} prefix="um" />
          </div>
        </aside>

        <header className="mobile-topbar">
          <Link href="/" className="mobile-brand">
            <span className="brand-logo"><Icon name="paw" /></span>
            <span className="brand-name">PawFeeder</span>
          </Link>
          <div className="mobile-topbar-actions">
            <button type="button" className="mobile-top-btn" onClick={cycleTheme} aria-label={themeLabel} title={themeLabel}>
              <Icon name={themeIcon} />
            </button>
            <button type="button" className="mobile-top-btn mobile-top-lang" data-lang={lang} onClick={toggleLang} aria-label={langLabel} title={langLabel}>
              <span>{langCode}</span>
            </button>
            <UserMenuDropup user={user} logout={logout} toast={toast} lang={lang} prefix="um" compact />
          </div>
        </header>

        {pathname === '/' && (
          <>
            <button type="button" className="theme-fab" onClick={cycleTheme} aria-label={themeLabel} title={themeLabel}>
              <Icon name={themeIcon} />
            </button>
            <button type="button" className="lang-fab" data-lang={lang} onClick={toggleLang} aria-label={langLabel} title={langLabel}>
              <span>{langCode}</span>
            </button>
          </>
        )}

        <main className="main main-oled" tabIndex={-1}>{mainContent}</main>
      </div>

      <nav className="mobile-nav" aria-label={lang === 'en' ? 'Navigation' : 'Navigasi'}>
        {devices.length > 1 && (
          <select className="input device-switch-mobile" aria-label={lang === 'en' ? 'Select device' : 'Pilih perangkat'} value={deviceId ?? ''} onChange={(e) => changeDevice(Number(e.target.value))}>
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
      <ChangePasswordModalHost toast={toast} userEmail={user?.email} lang={lang} />
    </AppCtx.Provider>
  );
}


function UserMenuDropup({ user, logout, toast, lang = 'id', prefix = 'um1', compact = false }) {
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
        const resized = await resizeImage(file, 256, lang);
        const dataUrl = typeof resized === 'string'
          ? resized
          : await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ''));
            reader.onerror = () => reject(new Error(lang === 'en' ? 'Failed to read image file' : 'Gagal membaca file gambar'));
            reader.readAsDataURL(resized);
          });
        if (!dataUrl.startsWith('data:image/')) throw new Error(lang === 'en' ? 'Unsupported image format' : 'Format gambar tidak didukung');
        setAvatar(dataUrl);
        try { localStorage.setItem(USER_AVATAR_KEY, dataUrl); } catch { /* ignore */ }
        toast(lang === 'en' ? 'Profile photo updated' : 'Foto profil diperbarui');
        setOpen(false);
      } catch (err) {
        toast(err.message || (lang === 'en' ? 'Failed to process photo' : 'Gagal memproses foto'), 'alert');
      }
    });
    input.click();
  };

  const removeAvatar = () => {
    setAvatar(null);
    try { localStorage.removeItem(USER_AVATAR_KEY); } catch { /* ignore */ }
    toast(lang === 'en' ? 'Profile photo removed' : 'Foto profil dihapus');
    setOpen(false);
  };

  const email = user ? user.email : '—';
  const initial = user && user.email ? user.email[0].toUpperCase() : '?';

  const openChangePw = () => {
    setOpen(false);
    window.dispatchEvent(new CustomEvent('pawfeeder:open-pw'));
  };

  return (
    <div className={`${prefix}-wrap ${compact ? `${prefix}-compact` : ''}`.trim()} ref={wrapRef}>
      {open && (
        <div className={`${prefix}-menu ${compact ? `${prefix}-menu-down` : ''}`.trim()} role="menu" aria-label={lang === 'en' ? 'Account menu' : 'Menu akun'}>
          <div className={`${prefix}-head`} aria-disabled="true">{email}</div>
          <button type="button" className={`${prefix}-item`} role="menuitem" onClick={openChangePw}>
            <Icon name="lock" /><span>{lang === 'en' ? 'Change password' : 'Ganti password'}</span>
          </button>
          <button type="button" className={`${prefix}-item`} role="menuitem" onClick={pickAvatar}>
            <Icon name="camera" /><span>{lang === 'en' ? 'Change profile photo' : 'Ganti foto profil'}</span>
          </button>
          <button type="button" className={`${prefix}-item`} role="menuitem" disabled={!avatar} onClick={removeAvatar}>
            <Icon name="trash" /><span>{lang === 'en' ? 'Remove profile photo' : 'Hapus foto profil'}</span>
          </button>
          <div className={`${prefix}-sep`} />
          <button type="button" className={`${prefix}-item danger`} role="menuitem" onClick={(e) => { setOpen(false); logout(e); }}>
            <Icon name="logout" /><span>{lang === 'en' ? 'Sign out' : 'Keluar'}</span>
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
            <img src={avatar} alt={lang === 'en' ? 'Profile photo' : 'Foto profil'} />
          ) : initial}
        </div>
        {!compact && <div className={`${prefix}-email`}>{email}</div>}
      </button>
    </div>
  );
}

function ChangePasswordModalHost({ toast, userEmail, lang = 'id' }) {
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
    if (!cur.trim()) return setErr(lang === 'en' ? 'Enter your current password.' : 'Masukkan password saat ini.');
    if (next.length < 6) return setErr(lang === 'en' ? 'New password must be at least 6 characters.' : 'Password baru minimal 6 karakter.');
    if (next !== confirm) return setErr(lang === 'en' ? 'Password confirmation does not match.' : 'Konfirmasi password tidak cocok.');
    if (next === cur) return setErr(lang === 'en' ? 'New password must differ from current password.' : 'Password baru harus berbeda dari password saat ini.');
    setBusy(true);
    setErr('');
    try {
      if (!userEmail) throw new Error(lang === 'en' ? 'Account not loaded yet. Please retry.' : 'Akun belum termuat. Coba lagi.');
      await changePassword(userEmail, cur, next, lang);
      toast(lang === 'en' ? 'Password updated' : 'Password berhasil diperbarui');
      setOpen(false);
    } catch (ex) {
      setErr(ex.message || (lang === 'en' ? 'Failed to change password.' : 'Gagal mengganti password.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal onClose={() => !busy && setOpen(false)}>
      <form className="confirm-dialog" onSubmit={onSubmit}>
        <h3>{lang === 'en' ? 'Change password' : 'Ganti password'}</h3>
        <p className="confirm-dialog-lead">{lang === 'en' ? 'Update the account password used to sign in to PawFeeder.' : 'Perbarui password akun yang digunakan untuk masuk ke PawFeeder.'}</p>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 14 }}>
          <label className="field">
            <span>{lang === 'en' ? 'Current password' : 'Password saat ini'}</span>
            <input className="input" type="password" autoComplete="current-password" value={cur}
              onChange={(e) => { setCur(e.target.value); setErr(''); }} required />
          </label>
          <label className="field">
            <span>{lang === 'en' ? 'New password' : 'Password baru'}</span>
            <input className="input" type="password" autoComplete="new-password" minLength={6} value={next}
              onChange={(e) => { setNext(e.target.value); setErr(''); }} required />
          </label>
          <label className="field">
            <span>{lang === 'en' ? 'Confirm new password' : 'Konfirmasi password baru'}</span>
            <input className="input" type="password" autoComplete="new-password" minLength={6} value={confirm}
              onChange={(e) => { setConfirm(e.target.value); setErr(''); }} required />
          </label>
          {err && <div className="tiny" style={{ color: 'var(--st-urgent-ink)' }}>{err}</div>}
        </div>
        <div className="modal-actions">
          <button className="btn btn-ghost" type="button" disabled={busy} onClick={() => setOpen(false)}>{lang === 'en' ? 'Cancel' : 'Batal'}</button>
          <button className="btn btn-primary" type="submit" disabled={busy}>
            <Icon name="check" />{busy ? (lang === 'en' ? 'Saving…' : 'Menyimpan…') : (lang === 'en' ? 'Save password' : 'Simpan password')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
