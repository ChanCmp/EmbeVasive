'use client';
import { useEffect, useState } from 'react';
import { signIn, signUp } from '@/frontend/data/api';
import { LANG_KEY, readStoredLang } from '@/frontend/utils/i18n';

export default function LoginView() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [msg, setMsg] = useState(null); // { ok, text }
  const [busy, setBusy] = useState(false);
  const [lang, setLang] = useState('id');

  useEffect(() => {
    const saved = readStoredLang();
    setLang(saved);
    document.documentElement.lang = saved;
  }, []);

  const toggleLang = () => {
    setLang((prev) => {
      const next = prev === 'id' ? 'en' : 'id';
      document.documentElement.lang = next;
      try { localStorage.setItem(LANG_KEY, next); } catch { /* ignore */ }
      return next;
    });
  };

  const en = lang === 'en';

  const submit = async (mode) => {
    const value = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
      setMsg({ ok: false, text: en ? 'Invalid email format.' : 'Format email belum benar.' });
      return;
    }
    if (password.length < 6) {
      setMsg({ ok: false, text: en ? 'Password must be at least 6 characters.' : 'Password minimal 6 karakter.' });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      if (mode === 'up' && !(await signUp(value, password))) {
        setMsg({
          ok: true,
          text: en
            ? `Account created. Check ${value} to confirm, then sign in.`
            : `Akun dibuat. Cek email ${value} untuk konfirmasi, lalu masuk.`,
        });
        return;
      }
      if (mode === 'in') await signIn(value, password);
      window.location.replace('/');
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth">
      <button
        type="button"
        className="lang-fab"
        style={{ top: 24 }}
        data-lang={lang}
        onClick={toggleLang}
        aria-label={en ? 'Language: English (switch to ID)' : 'Bahasa: Indonesia (ganti ke EN)'}
        title={en ? 'Language: English (switch to ID)' : 'Bahasa: Indonesia (ganti ke EN)'}
      >
        <span>{en ? 'EN' : 'ID'}</span>
      </button>
      <div className="auth-card">
        <div className="card">
          <form className="form" onSubmit={(e) => { e.preventDefault(); submit('in'); }} noValidate>
            <div className="field">
              <label htmlFor="email">Email</label>
              <input className="input" type="email" id="email" placeholder={en ? 'name@email.com' : 'nama@email.com'} autoComplete="email" required
                value={email} onChange={(e) => setEmail(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="password">Password</label>
              <input className="input" type="password" id="password" autoComplete="current-password" required minLength={6}
                value={password} onChange={(e) => setPassword(e.target.value)} />
            </div>
            <div className="tiny" role="status" style={msg ? { color: msg.ok ? 'var(--st-normal-ink)' : 'var(--st-urgent-ink)' } : undefined}>
              {msg && msg.text}
            </div>
            <button className="btn btn-primary" type="submit" disabled={busy} style={{ width: '100%', padding: 13 }}>
              {en ? 'Sign in' : 'Masuk'}
            </button>
            <button className="btn btn-ghost" type="button" disabled={busy} style={{ width: '100%', padding: 13 }}
              onClick={() => submit('up')}>
              {en ? 'Create new account' : 'Daftar akun baru'}
            </button>
          </form>
        </div>
      </div>
    </main>
  );
}
