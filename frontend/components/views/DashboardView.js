'use client';
import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import Icon from '@/frontend/components/Icon';
import { useApp } from '@/frontend/components/AppShell';
import { useData } from '@/frontend/components/hooks';
import { Loading, LoadError, PetPhoto } from '@/frontend/components/ui';
import { getBaseline, getDevice, getFeedings, getNotifications, getPet, getSchedules } from '@/frontend/data/api';
import { classifyAll } from '@/shared/domain/severity';
import { fmtDate, fmtDateLong, fmtNum, fmtTime, greeting, nextFeeding, sameDay, timeAgo, untilText } from '@/frontend/utils/format';
import { sevLabel } from '@/frontend/utils/i18n';

const HEADLINE = {
  normal: { id: 'Makan dengan baik', en: 'Eating well' },
  watch: { id: 'Nafsu makan sedikit turun', en: 'Appetite slightly down' },
  moderate: { id: 'Nafsu makan turun beberapa sesi', en: 'Appetite dropped for several sessions' },
  urgent: { id: 'Nafsu makan turun drastis', en: 'Appetite dropped sharply' },
};

export default function DashboardView() {
  const { live, deviceId, devices, setDeviceId, lang = 'id' } = useApp();
  const [chartN, setChartN] = useState(14);
  const state = useData(async () => {
    const [dev, pet, schedules] = await Promise.all([
      getDevice(deviceId).catch(() => null), getPet(deviceId).catch(() => null), getSchedules(),
    ]);
    const hasProfile = !!(pet && pet.name && pet.name.trim());
    const [feedings, baseline, notifs] = hasProfile ? await Promise.all([
      getFeedings(deviceId, { days: 21 }).catch(() => []), getBaseline(deviceId).catch(() => null), getNotifications(deviceId).catch(() => []),
    ]) : [[], null, []];
    // pakai pet_name dari /api/user (satu sumber) — hindari N+1 getPet per device
    const petsByDevice = Object.fromEntries(devices.map((d) => [d.id, d.pet_name && d.pet_name.trim() ? { name: d.pet_name.trim() } : null]));
    return { dev, pet, schedules, feedings, baseline, notifs, petsByDevice };
  }, [deviceId, devices.length]);
  // Profil aktif = perangkat yang punya pet bernama; menu utama selalu tampilkan profil valid
  const petsByDevice = state.data ? state.data.petsByDevice : {};
  const profiles = devices.filter((d) => {
    const p = petsByDevice[d.id];
    return p && p.name && p.name.trim();
  });

  useEffect(() => {
    if (!profiles.length) return;
    if (profiles.some((d) => d.id === deviceId)) return;
    setDeviceId(profiles[0].id);
  }, [profiles.length, deviceId, devices, setDeviceId]);

  const pageTitle = lang === 'en' ? 'Dashboard' : 'Menu Utama';
  // judul statis saat memuat: jam server ≠ jam browser
  if (state.error) return <LoadError title={pageTitle} message={state.error} />;
  if (!state.data) return <Loading title={pageTitle} />;
  const { dev, pet, schedules, feedings, baseline } = state.data;
  if (!dev && profiles.length) return <Loading title={pageTitle} />; // perangkat aktif kosong sementara — switch berlangsung

  const done = feedings.filter((f) => f.status !== 'pending');
  const petStatus = done[0] ? done[0].status : 'normal';
  const next = nextFeeding(schedules.filter((s) => s.device_ids.includes(deviceId)));
  const activeCount = schedules.filter((s) => s.is_active && s.device_ids.includes(deviceId)).length;

  const today = done.filter((f) => sameDay(f.scheduled_at, Date.now()));
  const todayPct = today.length ? today.reduce((s, f) => s + f.consumed_pct, 0) / today.length : null;
  const todayDrop = todayPct != null && baseline ? ((baseline - todayPct) / baseline) * 100 : null;

  // sesi hari ini: jadwal aktif + sesi dari jadwal yang sudah dihapus/nonaktif
  const todayAll = feedings.filter((f) => sameDay(f.scheduled_at, Date.now()));
  const slots = schedules.filter((s) => s.is_active && s.device_ids.includes(deviceId)).map((s) => ({
    key: `s${s.id}`, time: s.feed_time, f: todayAll.find((x) => x.schedule_id === s.id),
  }));
  todayAll.filter((f) => !slots.some((s) => s.f === f))
    .forEach((f) => slots.push({ key: `f${f.id}`, time: fmtTime(f.scheduled_at), f }));
  slots.sort((a, b) => a.time.localeCompare(b.time));

  const chartRows = done.slice(0, chartN).reverse();
  const bowl = live ? live.bowl : (dev ? dev.bowl_weight_g : null);
  const bowlAt = live ? live.at : (dev ? dev.bowl_read_at : null);

  const hasPet = !!(pet && pet.name && pet.name.trim());

  const chrono = feedings.slice().reverse();
  const sim = hasPet ? classifyAll(chrono, pet).filter((f) => f.status !== 'pending').slice(-21) : [];
  const simCounts = {
    normal: sim.filter((f) => f.status === 'normal').length,
    watch: sim.filter((f) => f.status === 'watch').length,
    moderate: sim.filter((f) => f.status === 'moderate').length,
    urgent: sim.filter((f) => f.status === 'urgent').length,
  };

  return (
    <div className="db-page">
      <header className="db-head">
        <h1>{greeting(new Date(), lang)}</h1>
        <div className="db-head-date">{fmtDateLong(new Date(), lang)}</div>
      </header>

      <FullFlipCard
        cardClass="db-flip-card"
        isBlank={profiles.length === 0}
        profiles={profiles}
        pet={pet} dev={dev} activeCount={activeCount} petStatus={petStatus}
        next={next} bowl={bowl} bowlAt={bowlAt} todayPct={todayPct} todayDrop={todayDrop}
        chartRows={chartRows} baseline={baseline} chartN={chartN} setChartN={setChartN}
        slots={slots} sim={sim} simCounts={simCounts}
      />
    </div>
  );
}

const DASH_SEV_COLOR = {
  normal: 'var(--st-normal)',
  watch: 'var(--st-watch)',
  moderate: 'var(--st-moderate)',
  urgent: 'var(--st-urgent)',
  pending: 'var(--ink-3)',
};

function DashStockChart({ rows, baseline, chartN, setChartN, mode = 'sharp', isBlank = false }) {
  const { lang = 'id' } = useApp();
  const en = lang === 'en';
  const [hover, setHover] = useState(null);
  const seg = (
    <div className="seg" role="group" aria-label={en ? 'Session count' : 'Jumlah sesi'}>
      {[7, 14, 21].map((n) => (
        <button key={n} type="button" className={chartN === n ? 'on' : ''} onClick={() => setChartN(n)}>
          {n} {en ? 'sessions' : 'sesi'}
        </button>
      ))}
    </div>
  );

  if (isBlank || !rows || !rows.length) {
    const W = 680;
    const H = 160;
    const padL = 34;
    const padR = 10;
    const padT = 12;
    const padB = 22;
    const plotH = H - padT - padB;
    return (
      <div>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap', marginBottom: 6 }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
            <h2 style={{ fontSize: 15, fontWeight: 700, letterSpacing: '-0.015em', color: 'var(--ink)' }}>{en ? 'Appetite trend' : 'Tren nafsu makan'}</h2>
            <span className="num" style={{ fontSize: 12, color: 'var(--ink-3)' }}>Baseline 0%</span>
          </div>
          {seg}
        </div>
        <div className="num" style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 }}>
          <span style={{ fontSize: 18, fontWeight: 800, color: 'var(--ink-3)', letterSpacing: '-0.025em', lineHeight: 1.1 }}>0%</span>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink-3)' }}>—</span>
        </div>
        <div className="dash-tr-svg">
          <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: '100%', height: '100%', display: 'block', overflow: 'visible' }}
            role="img" aria-label={en ? 'Empty appetite trend chart' : 'Grafik tren kosong'}>
            {[0, 50, 100].map((v) => {
              const y = padT + ((100 - v) / 100) * plotH;
              return (
                <g key={v}>
                  <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="var(--border)" strokeWidth="1" />
                  <text x={padL - 6} y={y + 3.5} textAnchor="end" fontSize="10" fill="var(--ink-3)">{v}%</text>
                </g>
              );
            })}
            <line x1={padL} x2={W - padR} y1={padT + plotH} y2={padT + plotH} stroke="var(--border-2)" strokeWidth="1.5" />
          </svg>
        </div>
      </div>
    );
  }

  const W = 680;
  const H = 180;
  const padL = mode === 'minimal' ? 8 : 34;
  const padR = 10;
  const padT = 12;
  const padB = 22;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const pts = rows.map((r, i) => {
    const x = rows.length === 1 ? padL + plotW / 2 : padL + (i / (rows.length - 1)) * plotW;
    const pct = Math.max(0, Math.min(100, Number(r.consumed_pct ?? 0)));
    const y = padT + ((100 - pct) / 100) * plotH;
    return { x, y, pct, row: r, i };
  });

  const buildPath = () => {
    if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
    if (mode === 'sharp') return pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');
    let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const cx = ((prev.x + curr.x) / 2).toFixed(1);
      d += ` C ${cx} ${prev.y.toFixed(1)}, ${cx} ${curr.y.toFixed(1)}, ${curr.x.toFixed(1)} ${curr.y.toFixed(1)}`;
    }
    return d;
  };

  const linePath = buildPath();
  const areaPath = `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${(padT + plotH).toFixed(1)} L ${pts[0].x.toFixed(1)} ${(padT + plotH).toFixed(1)} Z`;
  const baseY = baseline != null ? padT + ((100 - Math.max(0, Math.min(100, baseline))) / 100) * plotH : null;

  const active = hover != null && pts[hover] ? pts[hover] : pts[pts.length - 1];
  const lastColor = mode === 'minimal' ? (DASH_SEV_COLOR[active.row.status] || 'var(--brand)') : 'var(--brand)';
  const gradId = `dashTrGrad-${mode}`;
  const labelStep = Math.max(1, Math.ceil(pts.length / 5));

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: mode === 'smooth' ? 8 : 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--ink)' }}>{en ? 'Appetite trend' : 'Tren nafsu makan'}</h2>
          {baseline != null && (
            <span className="num" style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>Baseline {fmtNum(baseline, 0, lang)}%</span>
          )}
        </div>
        {seg}
      </div>

      <div className="num" style={{ display: 'flex', alignItems: 'baseline', gap: 8, marginBottom: 10 }}>
        <span style={{ fontSize: mode === 'smooth' ? 24 : 18, fontWeight: 800, color: 'var(--ink)', letterSpacing: '-0.025em', lineHeight: 1.1 }}>
          {fmtNum(active.pct, 0, lang)}%
        </span>
        <span style={{ fontSize: 12, fontWeight: 700, color: DASH_SEV_COLOR[active.row.status] || 'var(--ink-2)' }}>
          {active.row.drop_pct == null ? '—' : active.row.drop_pct < 1 ? '±0%' : `−${fmtNum(active.row.drop_pct, 0, lang)}%`}
        </span>
        <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
          {fmtDate(active.row.scheduled_at, lang)} {fmtTime(active.row.scheduled_at)}
        </span>
      </div>

      <div className="dash-tr-svg" onMouseLeave={() => setHover(null)}>
        <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: '100%', height: '100%', display: 'block', overflow: 'visible' }}
          role="img" aria-label={en ? 'Trend chart of percentage of food eaten' : 'Grafik tren persentase makanan yang dimakan'}>
          <defs>
            <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={lastColor} stopOpacity={mode === 'minimal' ? '0.18' : '0.26'} />
              <stop offset="100%" stopColor={lastColor} stopOpacity="0" />
            </linearGradient>
          </defs>

          {mode !== 'minimal' && [0, 50, 100].map((v) => {
            const y = padT + ((100 - v) / 100) * plotH;
            return (
              <g key={v}>
                <line x1={padL} x2={W - padR} y1={y} y2={y} stroke="var(--border)" strokeWidth="1" />
                <text x={padL - 6} y={y + 3.5} textAnchor="end" fontSize="10" fill="var(--ink-3)">{v}%</text>
              </g>
            );
          })}

          {baseY != null && (
            <line x1={padL} x2={W - padR} y1={baseY} y2={baseY}
              stroke="var(--ink-3)" strokeOpacity="0.45" strokeWidth="1" strokeDasharray="4 4" />
          )}

          <path d={areaPath} fill={`url(#${gradId})`} />
          <path d={linePath} fill="none" stroke={lastColor} strokeWidth={mode === 'sharp' ? '1.8' : '2'}
            strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />

          {mode === 'sharp' && pts.filter((p) => p.row.status !== 'normal').map((p) => (
            <circle key={p.row.id} cx={p.x} cy={p.y} r="3.5"
              fill={DASH_SEV_COLOR[p.row.status]} stroke="var(--surface)" strokeWidth="1.5" />
          ))}

          {hover != null && pts[hover] && (
            <g>
              <line x1={pts[hover].x} x2={pts[hover].x} y1={padT} y2={padT + plotH}
                stroke="var(--ink-3)" strokeOpacity="0.4" strokeWidth="1" strokeDasharray="2 2" />
              <circle cx={pts[hover].x} cy={pts[hover].y} r="4.5"
                fill={DASH_SEV_COLOR[pts[hover].row.status] || lastColor} stroke="var(--bg)" strokeWidth="2" />
            </g>
          )}

          {pts.map((p, i) => (
            <g key={p.row.id}>
              {(i === 0 || i === pts.length - 1 || i % labelStep === 0) && (
                <text x={p.x} y={H - 4} textAnchor={i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}
                  fontSize="10" fill="var(--ink-3)">
                  {fmtDate(p.row.scheduled_at, lang).replace(/^[A-Za-z]+,\s*/, '')}
                </text>
              )}
              <rect
                x={p.x - plotW / Math.max(2, pts.length * 2)}
                y={padT}
                width={plotW / Math.max(1, pts.length)}
                height={plotH}
                fill="transparent"
                style={{ cursor: 'crosshair' }}
                onMouseEnter={() => setHover(i)}
              />
            </g>
          ))}
        </svg>
      </div>
    </div>
  );
}

function FullFlipCard({ cardClass = '', isBlank = false, profiles = [], pet, dev, activeCount, petStatus, next, bowl, bowlAt, todayPct, todayDrop, chartRows, baseline, chartN, setChartN, slots, sim = [], simCounts = { normal: 0, watch: 0, moderate: 0, urgent: 0 } }) {
  const { deviceId, setDeviceId, lang = 'id' } = useApp();
  const en = lang === 'en';
  const [flipping, setFlipping] = useState(false);
  const timersRef = useRef([]);
  useEffect(() => () => timersRef.current.forEach(clearTimeout), []);

  const onRotate = () => {
    if (flipping || !profiles.length) return;
    setFlipping(true);
    timersRef.current = [
      setTimeout(() => {
        const idx = profiles.findIndex((d) => d.id === deviceId);
        const nextProfile = profiles[(idx === -1 ? 0 : idx + 1) % profiles.length];
        if (nextProfile && nextProfile.id !== deviceId) setDeviceId(nextProfile.id);
      }, 210),
      setTimeout(() => setFlipping(false), 470),
    ];
  };

  if (isBlank) {
    return (
      <article className={`db-mono ${cardClass} is-blank`.trim()}>
        <div className="pb-v2">
          <div className="pb-av-wrap">
            <div className="hero-pet hero-pet-ro pb-av db-av-blank" aria-label={en ? 'No pet profile yet' : 'Belum ada profil pet'} />
          </div>
          <div className="pb-name db-blank-val">—</div>
          <div className="pb-meta" style={{ gap: 8 }}>
            <span className="db-conn-pill">
              <span className="db-conn-dot" style={{ background: 'var(--border-2)', color: 'transparent' }} />
              —
            </span>
            <span className="db-conn-pill">
              <span className="db-conn-dot" style={{ background: 'var(--border-2)', color: 'transparent' }} />
              —
            </span>
          </div>
        </div>

        <div className="db-kpis">
          <div className="db-kpi">
            <span className="db-kpi-k">{en ? 'Next meal' : 'Makan berikutnya'}</span>
            <div className="db-kpi-v num">00:00</div>
            <span className="db-kpi-s">—</span>
          </div>
          <div className="db-kpi">
            <span className="db-kpi-k">{en ? 'Bowl level' : 'Isi mangkuk'}</span>
            <div className="db-kpi-v num">0<small>g</small></div>
            <span className="db-kpi-s">—</span>
          </div>
          <div className="db-kpi">
            <span className="db-kpi-k">{en ? "Today's appetite" : 'Nafsu makan hari ini'}</span>
            <div className="db-kpi-v num">0<small>%</small></div>
            <span className="db-kpi-s">—</span>
          </div>
          <div className="db-kpi">
            <span className="db-kpi-k">{en ? 'Hopper stock' : 'Stok wadah'}</span>
            <div className="db-kpi-v num">0<small>%</small></div>
            <span className="db-kpi-s">—</span>
          </div>
        </div>

        <div className="db-tp-sec">
          <div className="db-tp-top">
            <span className="db-tp-k">{en ? 'Threshold preview · 0 sessions' : 'Pratinjau threshold · 0 sesi'}</span>
            <span className="db-tp-meta num">
              <span>0% / 0% / 0%</span>
              <Link href="/pet">{en ? 'Configure' : 'Atur'}</Link>
            </span>
          </div>
          <div className="db-tp-rail" style={{ minHeight: 22 }} />
          <div className="db-tp-foot">
            <div className="db-tp-thr"><span>{en ? 'Oldest → Latest' : 'Terlama → Terbaru'}</span></div>
            <div className="db-tp-cnt num">
              <span><i style={{ background: 'var(--st-normal)' }} />{sevLabel('normal', lang)} <b>0</b></span>
              <span><i style={{ background: 'var(--st-watch)' }} />{sevLabel('watch', lang)} <b>0</b></span>
              <span><i style={{ background: 'var(--st-moderate)' }} />{sevLabel('moderate', lang)} <b>0</b></span>
              <span><i style={{ background: 'var(--st-urgent)' }} />{sevLabel('urgent', lang)} <b>0</b></span>
            </div>
          </div>
        </div>

        <div className="db-chart-sec">
          <DashStockChart rows={[]} baseline={0} chartN={chartN} setChartN={setChartN} mode="sharp" isBlank />
        </div>

        <div className="db-today-sec">
          <div className="db-today-head">
            <span>{en ? "Today's sessions" : 'Sesi hari ini'}</span>
            <Link href="/jadwal">{en ? 'Manage schedule' : 'Atur jadwal'}</Link>
          </div>
          <div className="db-tl-track">
            <div className="db-tl-node up">
              <span className="db-tl-dot" />
              <span className="db-tl-time num">00:00</span>
            </div>
          </div>
        </div>
      </article>
    );
  }

  const connState = flipping ? 'connecting' : dev.online ? 'online' : (dev.connecting ? 'connecting' : 'offline');
  const connColor = connState === 'online' ? 'var(--st-normal)' : connState === 'connecting' ? 'var(--st-watch)' : 'var(--st-urgent)';
  const connLabel = connState === 'online'
    ? (en ? 'Connected' : 'Terhubung')
    : connState === 'connecting'
      ? (en ? 'Connecting' : 'Sedang menghubungkan')
      : (en ? 'Disconnected' : 'Tidak terhubung');

  return (
    <article className={`db-mono ${cardClass} ${flipping ? 'is-flipping' : ''}`.trim()}>
      <div className="pb-v2">
        <div className="pb-av-wrap">
          <button type="button" className={`pb-rot-btn ${flipping ? 'spinning' : ''}`} onClick={onRotate}
            aria-label={en ? 'Switch pet profile' : 'Ganti profil pet'}
            title={profiles.length > 1 ? (en ? 'Switch to next pet profile' : 'Putar ke profil pet berikutnya') : (en ? 'Switch profile' : 'Putar profil')}>
            <Icon name="refresh" />
          </button>
          <PetPhoto pet={pet} className="pb-av" readOnly />
        </div>
        <div className="pb-name">{pet.name}</div>
        <div className="pb-meta" style={{ gap: 8 }}>
          <span className="db-conn-pill" title={connLabel}>
            <span className="db-conn-dot" style={{ background: connColor, color: connColor }} aria-label={connLabel} />
            {dev.name} · {activeCount} {en ? (activeCount === 1 ? 'schedule' : 'schedules') : 'jadwal'}
          </span>
          <span className="db-conn-pill">
            <span className="db-conn-dot" style={{ background: DASH_SEV_COLOR[petStatus] || 'var(--st-normal)', color: DASH_SEV_COLOR[petStatus] || 'var(--st-normal)' }} />
            {(HEADLINE[petStatus] && HEADLINE[petStatus][lang]) || HEADLINE.normal[lang]}
          </span>
        </div>
      </div>

      <div className="db-kpis">
        <div className="db-kpi">
          <span className="db-kpi-k">{en ? 'Next meal' : 'Makan berikutnya'}</span>
          <div className="db-kpi-v num">{next ? next.feed_time : '—'}</div>
          <span className="db-kpi-s">{next ? untilText(next.at, lang) : (en ? 'No schedule' : 'Tidak ada jadwal')}</span>
        </div>
        <div className="db-kpi">
          <span className="db-kpi-k">{en ? 'Bowl level' : 'Isi mangkuk'}</span>
          <div className="db-kpi-v num">{fmtNum(bowl, 1, lang)}<small>g</small></div>
          <span className="db-kpi-s">{en ? `Updated ${timeAgo(bowlAt, lang)}` : `Diperbarui ${timeAgo(bowlAt, lang)}`}</span>
        </div>
        <div className="db-kpi">
          <span className="db-kpi-k">{en ? "Today's appetite" : 'Nafsu makan hari ini'}</span>
          <div className="db-kpi-v num">{todayPct != null ? fmtNum(todayPct, 0, lang) : '—'}<small>%</small></div>
          <span className="db-kpi-s">
            {todayPct == null
              ? (en ? 'No completed sessions yet' : 'Belum ada sesi selesai')
              : todayDrop > 1
                ? (en ? `Down ${fmtNum(todayDrop, 0, lang)}%` : `Turun ${fmtNum(todayDrop, 0, lang)}%`)
                : (en ? 'On baseline' : 'Sesuai baseline')}
          </span>
        </div>
        <div className="db-kpi">
          <span className="db-kpi-k">{en ? 'Hopper stock' : 'Stok wadah'}</span>
          <div className={`db-kpi-v num ${dev.hopper_low ? 'low' : ''}`}>{fmtNum(dev.hopper_pct, 0, lang)}<small>%</small></div>
          <span className="db-kpi-s">{en ? `~${fmtNum(dev.days_left, 1, lang)} days left` : `±${fmtNum(dev.days_left, 1, lang)} hari lagi`}</span>
        </div>
      </div>

      <div className="db-tp-sec">
        <div className="db-tp-top">
          <span className="db-tp-k">{en ? `Threshold preview · ${sim.length} sessions` : `Pratinjau threshold · ${sim.length} sesi`}</span>
          <span className="db-tp-meta num">
            <span>{pet.watch_pct}% / {pet.moderate_pct}% / {pet.urgent_pct}%</span>
            <Link href="/pet">{en ? 'Configure' : 'Atur'}</Link>
          </span>
        </div>
        {sim.length ? (
          <>
            <div className="db-tp-rail">
              {sim.map((f) => (
                <span key={f.id} className="db-tp-dot"
                  style={{ background: DASH_SEV_COLOR[f.status] || 'var(--ink-3)' }}
                  title={`${fmtDate(f.scheduled_at, lang)} ${fmtTime(f.scheduled_at)} · ${sevLabel(f.status, lang)}`} />
              ))}
            </div>
            <div className="db-tp-foot">
              <div className="db-tp-thr"><span>{en ? 'Oldest → Latest' : 'Terlama → Terbaru'}</span></div>
              <div className="db-tp-cnt num">
                {[
                  ['normal', 'var(--st-normal)'],
                  ['watch', 'var(--st-watch)'],
                  ['moderate', 'var(--st-moderate)'],
                  ['urgent', 'var(--st-urgent)'],
                ].map(([k, col]) => (
                  <span key={k}><i style={{ background: col }} />{sevLabel(k, lang)} <b>{simCounts[k]}</b></span>
                ))}
              </div>
            </div>
          </>
        ) : <div className="tiny">{en ? 'No session data for preview yet.' : 'Belum ada data sesi untuk pratinjau.'}</div>}
      </div>

      <div className="db-chart-sec">
        <DashStockChart rows={chartRows} baseline={baseline} chartN={chartN} setChartN={setChartN} mode="sharp" />
      </div>

      <div className="db-today-sec">
        <div className="db-today-head">
          <span>{en ? "Today's sessions" : 'Sesi hari ini'}</span>
          <Link href="/jadwal">{en ? 'Manage schedule' : 'Atur jadwal'}</Link>
        </div>
        {slots.length ? (
          <div className="db-tl-track">
            {slots.map((s) => {
              const dotColor = s.f ? (DASH_SEV_COLOR[s.f.status] || 'var(--ink-3)') : 'var(--border-2, #253940)';
              return (
                <div key={s.key} className={`db-tl-node ${!s.f ? 'up' : ''}`}>
                  <span className="db-tl-dot" style={{ background: dotColor }} />
                  <span className="db-tl-time num">{s.time}</span>
                </div>
              );
            })}
          </div>
        ) : <div className="tiny">{en ? 'No active schedules.' : 'Tidak ada jadwal aktif.'}</div>}
      </div>
    </article>
  );
}
