// Helper bahasa ID / EN untuk seluruh komponen frontend.

export const LANG_KEY = 'petfeeder.lang';

export function readStoredLang() {
  try {
    return localStorage.getItem(LANG_KEY) === 'en' ? 'en' : 'id';
  } catch {
    return 'id';
  }
}

export const SEV_LABEL = {
  normal: { id: 'Normal', en: 'Normal' },
  watch: { id: 'Ringan', en: 'Mild' },
  moderate: { id: 'Sedang', en: 'Moderate' },
  urgent: { id: 'Parah', en: 'Urgent' },
  pending: { id: 'Berlangsung', en: 'In progress' },
};

export function sevLabel(status, lang = 'id') {
  return (SEV_LABEL[status] && SEV_LABEL[status][lang]) || status || '—';
}

export function localizeNotif(n, lang = 'id') {
  if (!n || lang !== 'en') return n;
  if (n.kind === 'offline') {
    return {
      ...n,
      title: 'Device offline',
      desc: 'The feeder continues dispensing on its last synced schedule. Data will sync once back online.',
    };
  }
  if (n.kind === 'stock') {
    const pctMatch = n.desc && n.desc.match(/±(\d+)%/);
    const daysMatch = n.desc && n.desc.match(/±([\d.,]+)\s*hari/);
    const pct = pctMatch ? pctMatch[1] : null;
    const days = daysMatch ? daysMatch[1].replace(',', '.') : null;
    return {
      ...n,
      title: 'Food stock running low',
      desc: pct
        ? `Hopper is around ${pct}% left${days ? `, enough for ~${days} days` : ''}. Please refill soon.`
        : 'Hopper food stock is running low. Please refill soon.',
    };
  }
  if (n.kind === 'appetite') {
    const nameMatch = n.title && n.title.match(/^Nafsu makan (.+?):/);
    const petName = nameMatch ? nameMatch[1] : 'Pet';
    const consumedMatch = n.desc && n.desc.match(/Hanya makan (\d+)%/);
    const baseMatch = n.desc && n.desc.match(/baseline (\d+)%, turun (\d+)%/);
    const gramsMatch = n.desc && n.desc.match(/Sisa ([\d.,]+) g dari ([\d.,]+) g/);
    const consumed = consumedMatch ? consumedMatch[1] : null;
    const pctText = baseMatch ? ` (baseline ${baseMatch[1]}%, down ${baseMatch[2]}%)` : '';
    const gramsText = gramsMatch
      ? ` Leftover ${gramsMatch[1].replace(',', '.')} g out of ${gramsMatch[2].replace(',', '.')} g.`
      : '';
    return {
      ...n,
      title: `${petName}'s appetite: ${sevLabel(n.severity, 'en')}`,
      desc: consumed
        ? `Ate only ${consumed}% of the dispensed meal${pctText}.${gramsText}`
        : n.desc,
    };
  }
  return n;
}
