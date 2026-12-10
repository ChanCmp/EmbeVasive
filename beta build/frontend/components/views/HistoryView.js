'use client';
import { useState } from 'react';
import Icon from '@/frontend/components/Icon';
import { useData } from '@/frontend/components/hooks';
import { Loading, LoadError } from '@/frontend/components/ui';
import { useApp } from '@/frontend/components/AppShell';
import { getBaseline, getFeedings, getPet } from '@/frontend/data/api';
import { fmtDate, fmtNum, fmtTime } from '@/frontend/utils/format';
import { sevLabel } from '@/frontend/utils/i18n';

export default function HistoryView() {
  const { deviceId, setDeviceId, devices, lang = 'id' } = useApp();
  const en = lang === 'en';
  const title = en ? 'Feeding History' : 'Riwayat Makan';
  const [days, setDays] = useState(7);
  const [statusFilter, setStatusFilter] = useState('all');
  const state = useData(async () => {
    const [feedings, baseline, petList] = await Promise.all([
      getFeedings(deviceId, { days: 21 }),
      getBaseline(deviceId),
      Promise.all(
        devices.map(async (d) => {
          try {
            const p = await getPet(d.id);
            return p && p.name && p.name.trim() ? { deviceId: d.id, name: p.name.trim(), deviceName: d.name } : null;
          } catch {
            return null;
          }
        })
      ),
    ]);
    return { feedings, baseline, pets: petList.filter(Boolean) };
  }, [deviceId, days, devices.length]);

  if (state.error && !state.data) return <LoadError title={title} message={state.error} />;
  if (!state.data) return <Loading title={title} />;
  const { feedings: allFeedings, baseline, pets } = state.data;
  const feedings = allFeedings.slice(0, days);

  const done = feedings.filter((f) => f.status !== 'pending');
  const rows = statusFilter === 'all' ? feedings : feedings.filter((f) => f.status === statusFilter);
  const recentRows = rows.slice(0, 14);
  const avg = done.length ? done.reduce((s, f) => s + f.consumed_pct, 0) / done.length : null;
  const abnormal = done.filter((f) => f.status !== 'normal').length;
  const totalEaten = done.reduce((s, f) => s + (f.dispensed_g - f.leftover_g), 0);
  const avgDispensed = feedings.length ? feedings.reduce((s, f) => s + f.dispensed_g, 0) / feedings.length : null;
  const chronological = done.slice().reverse();

  return (
    <>
      <header className="topbar topbar-display hist-topbar">
        <h1>{en ? 'Feeding history' : 'Riwayat makan'}</h1>
      </header>

      <div className="filters hist-filters">
        <div className="seg" role="group" aria-label={en ? 'Session count' : 'Jumlah sesi'}>
          {[7, 14, 21].map((n) => (
            <button key={n} type="button" className={days === n ? 'on' : ''} onClick={() => setDays(n)}>
              {n} {en ? 'sessions' : 'sesi'}
            </button>
          ))}
        </div>
        <select className="input pet-select hist-pill-stat" aria-label={en ? 'Filter status' : 'Filter status'} value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">{en ? 'All statuses' : 'Semua status'}</option>
          {['normal', 'watch', 'moderate', 'urgent', 'pending'].map((s) => (
            <option key={s} value={s}>{sevLabel(s, lang)}</option>
          ))}
        </select>
        <div className="hist-pill-wrap">
          <Icon name="paw" />
          <select className="input pet-select hist-pill-pet" aria-label={en ? 'Filter pet' : 'Filter pet'} value={deviceId ?? ''}
            onChange={(e) => setDeviceId(Number(e.target.value))}>
            {pets.map((p) => <option key={p.deviceId} value={p.deviceId}>{p.name}</option>)}
          </select>
        </div>
      </div>

      <section className="hist-kpi">
        <div className="hist-kpi-cell">
          <span className="hist-kpi-k">{en ? 'Total sessions' : 'Total sesi'}</span>
          <div className="hist-kpi-v num">{feedings.length}</div>
          <span className="hist-kpi-f num">{en ? `Avg ${fmtNum(avgDispensed, 1, lang)} g/session` : `Rata-rata ${fmtNum(avgDispensed, 1, lang)} g/sesi`}</span>
        </div>
        <div className="hist-kpi-cell">
          <span className="hist-kpi-k">{en ? 'Average eaten' : 'Rata-rata dimakan'}</span>
          <div className="hist-kpi-v num">{fmtNum(avg, 0, lang)}<small>%</small></div>
          <span className="hist-kpi-f num">{en ? `Total ${fmtNum(totalEaten / 1000, 2, lang)} kg eaten` : `Total ${fmtNum(totalEaten / 1000, 2, lang)} kg dimakan`}</span>
        </div>
        <div className="hist-kpi-cell">
          <span className="hist-kpi-k">{en ? 'Abnormal sessions' : 'Sesi tidak normal'}</span>
          <div className={`hist-kpi-v num ${abnormal > 0 ? 'warn' : ''}`}>{abnormal}</div>
          <span className="hist-kpi-f">{en ? 'Mild, moderate, or urgent' : 'Ringan, sedang, atau parah'}</span>
        </div>
      </section>

      <section className="card trend-card">
        <StockTrendChart rows={chronological} baseline={baseline} mode="sharp" />
      </section>

      <section className="card sess-card">
        <div className="sess-head">
          <h2>{en ? 'Session details' : 'Detail sesi'}</h2>
          <span className="num">{en ? `Last ${recentRows.length} sessions` : `${recentRows.length} sesi terakhir`}</span>
        </div>
        {recentRows.length ? recentRows.map((f) => (
          <div className="sess-row" key={f.id}>
            <span className={`sess-dot s-${f.status}`} title={sevLabel(f.status, lang)} aria-label={sevLabel(f.status, lang)} />
            <div className="sess-mid">
              <span className="sess-t num">{fmtTime(f.scheduled_at)}</span>
              <span className="sess-d">{fmtDate(f.scheduled_at, lang)}</span>
              <span className="sess-g num">
                {fmtNum(f.dispensed_g, 1, lang)} g · {en ? 'leftover' : 'sisa'} {f.leftover_g == null ? '—' : `${fmtNum(f.leftover_g, 1, lang)} g`}
              </span>
            </div>
            <div className="sess-right num">
              <span className="sess-pct">{f.consumed_pct == null ? '—' : `${fmtNum(f.consumed_pct, 0, lang)}%`}</span>
              <span className="sess-delta">{f.drop_pct == null ? '—' : f.drop_pct < 1 ? '±0%' : `−${fmtNum(f.drop_pct, 0, lang)}%`}</span>
            </div>
          </div>
        )) : <div className="empty">{en ? 'No data matches this filter.' : 'Tidak ada data untuk filter ini.'}</div>}
      </section>
    </>
  );
}

const SEV_COLOR = {
  normal: 'var(--st-normal)',
  watch: 'var(--st-watch)',
  moderate: 'var(--st-moderate)',
  urgent: 'var(--st-urgent)',
  pending: 'var(--ink-3)',
};

function StockTrendChart({ rows, baseline, mode = 'smooth' }) {
  const { lang = 'id' } = useApp();
  const en = lang === 'en';
  const [hover, setHover] = useState(null);
  if (!rows || !rows.length) {
    return (
      <div>
        <div className="card-head" style={{ marginBottom: 8 }}><h2>{en ? 'Appetite trend' : 'Tren nafsu makan'}</h2></div>
        <div className="empty">{en ? 'No session data yet.' : 'Belum ada data sesi.'}</div>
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
  const lastColor = mode === 'minimal' ? (SEV_COLOR[active.row.status] || 'var(--brand)') : 'var(--brand)';
  const gradId = `trGrad-${mode}`;
  const labelStep = Math.max(1, Math.ceil(pts.length / 6));

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: 12, marginBottom: 10, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 10 }}>
          <h2 style={{ fontSize: 15, fontWeight: 700, color: 'var(--ink)' }}>{en ? 'Appetite trend' : 'Tren nafsu makan'}</h2>
          {baseline != null && (
            <span className="num" style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>Baseline {fmtNum(baseline, 0, lang)}%</span>
          )}
        </div>
        <div className="num" style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8 }}>
          <span style={{ fontSize: 18, fontWeight: 800, color: 'var(--ink)', letterSpacing: '-0.02em' }}>
            {fmtNum(active.pct, 0, lang)}%
          </span>
          <span style={{ fontSize: 12, fontWeight: 700, color: SEV_COLOR[active.row.status] || 'var(--ink-2)' }}>
            {active.row.drop_pct == null ? '—' : active.row.drop_pct < 1 ? '±0%' : `−${fmtNum(active.row.drop_pct, 0, lang)}%`}
          </span>
          <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
            {fmtDate(active.row.scheduled_at, lang)} {fmtTime(active.row.scheduled_at)}
          </span>
        </div>
      </div>

      <div className="tr-svg-wrap" onMouseLeave={() => setHover(null)}>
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
              fill={SEV_COLOR[p.row.status]} stroke="var(--surface)" strokeWidth="1.5" />
          ))}

          {hover != null && pts[hover] && (
            <g>
              <line x1={pts[hover].x} x2={pts[hover].x} y1={padT} y2={padT + plotH}
                stroke="var(--ink-3)" strokeOpacity="0.4" strokeWidth="1" strokeDasharray="2 2" />
              <circle cx={pts[hover].x} cy={pts[hover].y} r="4.5"
                fill={SEV_COLOR[pts[hover].row.status] || lastColor} stroke="var(--bg)" strokeWidth="2" />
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
