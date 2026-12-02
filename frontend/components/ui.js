'use client';
// Komponen kecil yang dipakai banyak halaman
import Icon from './Icon';
import { useApp } from './AppShell';

export function Topbar({ title, sub, children }) {
  return (
    <header className="topbar">
      <div>
        <h1>{title}</h1>
        {sub && <div className="sub">{sub}</div>}
      </div>
      <div className="spacer" />
      {children}
    </header>
  );
}

/** Foto pet: interaktif di /pet, atau readOnly (tampil saja) di Ringkasan. */
export function PetPhoto({ pet, className = '', onClick, readOnly = false }) {
  const { pickPhoto, photoBusy, lang = 'id' } = useApp();
  if (readOnly) {
    return (
      <div className={`hero-pet hero-pet-ro ${className}`.trim()} aria-label={lang === 'en' ? `${pet.name}'s photo` : `Foto ${pet.name}`}>
        {pet.photo_url ? (
          // eslint-disable-next-line @next/next/no-img-element -- data URL / URL Supabase Storage
          <img src={pet.photo_url} alt={lang === 'en' ? `${pet.name}'s photo` : `Foto ${pet.name}`} />
        ) : (
          <span className="hero-pet-ph"><Icon name="paw" /></span>
        )}
      </div>
    );
  }
  const action = lang === 'en' ? (pet.photo_url ? 'Change' : 'Upload') : (pet.photo_url ? 'Ganti' : 'Unggah');
  return (
    <button
      type="button"
      className={`hero-pet ${className} ${photoBusy ? 'busy' : ''}`.trim()}
      onClick={onClick || pickPhoto}
      aria-label={lang === 'en' ? `${action} ${pet.name}'s photo` : `${action} foto ${pet.name}`}
      aria-busy={photoBusy || undefined}
      title={lang === 'en' ? `${action} photo` : `${action} foto`}
    >
      {pet.photo_url ? (
        // eslint-disable-next-line @next/next/no-img-element -- data URL / URL Supabase Storage
        <img src={pet.photo_url} alt={lang === 'en' ? `${pet.name}'s photo` : `Foto ${pet.name}`} />
      ) : (
        <span className="hero-pet-ph"><Icon name="paw" /><span>{lang === 'en' ? 'Pet photo' : 'Foto pet'}</span></span>
      )}
      <span className="photo-edit" aria-hidden="true"><Icon name="camera" /></span>
    </button>
  );
}

export function Loading({ title }) {
  const app = useApp();
  const lang = app?.lang || 'id';
  return (
    <>
      <Topbar title={title} />
      <div className="card"><div className="empty">{lang === 'en' ? 'Loading data…' : 'Memuat data…'}</div></div>
    </>
  );
}

/** Tampilan saat data gagal dimuat (mis. Supabase di-pause / koneksi putus). */
export function LoadError({ title, message }) {
  const { refresh, lang = 'id' } = useApp();
  return (
    <>
      <Topbar title={title} />
      <div className="card">
        <div className="callout warn">
          <Icon name="alert" />
          <div>
            <b>{lang === 'en' ? 'Failed to load data.' : 'Data tidak bisa dimuat.'}</b><br />{message}
          </div>
        </div>
        <button type="button" className="btn" style={{ marginTop: 14 }} onClick={refresh}>
          <Icon name="refresh" />{lang === 'en' ? 'Try again' : 'Coba lagi'}
        </button>
      </div>
    </>
  );
}
