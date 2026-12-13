const TR_MONTHS_SHORT = [
  'Oca',
  'Şub',
  'Mar',
  'Nis',
  'May',
  'Haz',
  'Tem',
  'Ağu',
  'Eyl',
  'Eki',
  'Kas',
  'Ara',
];

export function fmtPrice(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return val.toLocaleString('tr-TR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function fmtInt(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  return Math.round(val).toLocaleString('tr-TR');
}

export function fmtSigned(val: number | null | undefined, decimals = 2, suffix = ''): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  return `${sign}${val.toLocaleString('tr-TR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}${suffix}`;
}

export function fmtDateTRShort(dateStr: string | null | undefined): string {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}/.test(dateStr)) return dateStr || '—';
  const [y, m, d] = dateStr.slice(0, 10).split('-').map(Number);
  return `${d} ${TR_MONTHS_SHORT[m - 1] || m} ${y}`;
}

export function fmtWeekRangeTR(startDate: string, endDate: string): string {
  if (!startDate || !endDate) return '—';
  const [y1, m1, d1] = startDate.split('-').map(Number);
  const [y2, m2, d2] = endDate.split('-').map(Number);
  if (y1 === y2 && m1 === m2) {
    return `${d1} – ${d2} ${TR_MONTHS_SHORT[m2 - 1]} ${y2}`;
  }
  return `${d1} ${TR_MONTHS_SHORT[m1 - 1]} – ${d2} ${TR_MONTHS_SHORT[m2 - 1]} ${y2}`;
}

export function fmtTimeTR(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('tr-TR', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function fmtTimeET(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/New_York',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(d);
    const map: Record<string, string> = {};
    for (const p of parts) {
      if (p.type !== 'literal') map[p.type] = p.value;
    }
    const mName = TR_MONTHS_SHORT[Number(map.month) - 1] || map.month;
    return `${Number(map.day)} ${mName} ${map.year} ${map.hour}:${map.minute} ET`;
  } catch {
    return iso;
  }
}

export const TF_NAMES: Record<'M' | 'W' | 'D', string> = {
  M: 'Aylık',
  W: 'Haftalık',
  D: 'Günlük',
};

export const TF_SHORT: Record<'M' | 'W' | 'D', string> = {
  M: 'A',
  W: 'H',
  D: 'G',
};

export const TF_COLORS: Record<'M' | 'W' | 'D', string> = {
  M: '#f59e0b', // Aylık: Turuncu/Kehribar
  W: '#0d9488', // Haftalık: Turkuaz
  D: '#8b5cf6', // Günlük: Açık Mor
};

export const TF_BG: Record<'M' | 'W' | 'D', string> = {
  M: '#fff7ed',
  W: '#f0fdfa',
  D: '#f5f3ff',
};
