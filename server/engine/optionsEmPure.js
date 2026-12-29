/**
 * Pure (browser-safe) OptionCharts.io Expected Move parser & expiration matcher.
 * Zero Node.js built-ins so both Express server and static GitHub Pages browser mode
 * execute the exact same options-chain matching logic.
 */

const MONTH_MAP = {
  Jan: '01',
  Feb: '02',
  Mar: '03',
  Apr: '04',
  May: '05',
  Jun: '06',
  Jul: '07',
  Aug: '08',
  Sep: '09',
  Oct: '10',
  Nov: '11',
  Dec: '12',
};

export const OPTIONCHARTS_SYMBOL_MAP = {
  'NQ=F': { ocSymbol: '^NDX', usePctScaling: true, label: '^NDX Opsiyon Zinciri' },
  '^NDX': { ocSymbol: '^NDX', usePctScaling: false, label: '^NDX Opsiyon Zinciri' },
  'ES=F': { ocSymbol: '^SPX', usePctScaling: true, label: '^SPX Opsiyon Zinciri' },
  '^GSPC': { ocSymbol: '^SPX', usePctScaling: false, label: '^SPX Opsiyon Zinciri' },
  QQQ: { ocSymbol: 'QQQ', usePctScaling: false, label: 'QQQ Opsiyon Zinciri' },
  NVDA: { ocSymbol: 'NVDA', usePctScaling: false, label: 'NVDA Opsiyon Zinciri' },
  TSLA: { ocSymbol: 'TSLA', usePctScaling: false, label: 'TSLA Opsiyon Zinciri' },
  SMH: { ocSymbol: 'SMH', usePctScaling: false, label: 'SMH Opsiyon Zinciri' },
};

function parseUSDateToISO(str) {
  const m = str.match(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{1,2}),\s+(\d{4})$/);
  if (!m) return null;
  const mon = MONTH_MAP[m[1]];
  const day = String(Number(m[2])).padStart(2, '0');
  return `${m[3]}-${mon}-${day}`;
}

/**
 * Pure parser for OptionCharts.io expected-move HTML tables.
 */
export function parseOptionChartsHtml(html) {
  const rows = [];
  const trRegex = /<tr[^>]*>([\s\S]*?)<\/tr>/gi;
  let m;
  while ((m = trRegex.exec(html)) !== null) {
    const clean = m[1].replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    const match = clean.match(
      /^((?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{1,2},\s+\d{4})\s+(\d+)\s+DTE\s+(weekly|monthly|quarterly|leaps|standard)?\s*±\$([\d,]+(?:\.\d+)?)\s+±([\d.]+)%\s+\$([\d,]+(?:\.\d+)?)\s+\$([\d,]+(?:\.\d+)?)\s+([\d.]+)%/i
    );
    if (!match) continue;
    const expDate = parseUSDateToISO(match[1]);
    if (!expDate) continue;
    const emDollars = Number(match[4].replace(/,/g, ''));
    const emPct = Number(match[5]);
    const low = Number(match[6].replace(/,/g, ''));
    const high = Number(match[7].replace(/,/g, ''));
    const ivPct = Number(match[8]);
    if (!Number.isFinite(emDollars) || emDollars <= 0) continue;

    rows.push({
      expDate,
      expLabel: match[1],
      dte: Number(match[2]),
      expType: (match[3] || 'weekly').toLowerCase(),
      emDollars,
      emPct,
      low,
      high,
      ivPct,
    });
  }
  return rows;
}

/**
 * Pick the best matching Friday expiration row for a given target Friday ISO date (YYYY-MM-DD).
 * Handles Good Friday / holiday Thursdays (friday - 1 day) and prefers PM-settled `weekly`
 * over AM-settled `monthly` when both appear on 3rd-Friday OPEX dates.
 */
export function matchOptionExpForFriday(expirations, fridayDateStr) {
  if (!expirations || expirations.length === 0 || !fridayDateStr) return null;

  const [y, m, d] = fridayDateStr.split('-').map(Number);
  const thuDt = new Date(Date.UTC(y, m - 1, d - 1));
  const thursdayDateStr = `${thuDt.getUTCFullYear()}-${String(thuDt.getUTCMonth() + 1).padStart(
    2,
    '0'
  )}-${String(thuDt.getUTCDate()).padStart(2, '0')}`;

  const exactMatches = expirations.filter((e) => e.expDate === fridayDateStr);
  if (exactMatches.length > 0) {
    return exactMatches.find((e) => e.expType === 'weekly') || exactMatches[0];
  }

  const thuMatches = expirations.filter((e) => e.expDate === thursdayDateStr);
  if (thuMatches.length > 0) {
    return thuMatches.find((e) => e.expType === 'weekly') || thuMatches[0];
  }

  return null;
}

/**
 * Look up a locked weekly OptionCharts.io snapshot for a given symbol & weekKey/fridayDate.
 * Ensures the weekly EM stays anchored to the week's official OptionCharts.io value all week long
 * instead of decaying to 0-DTE on Thursday/Friday.
 */
export function matchLockedOptionChartsWeek(weeklySnapshots, symbol, weekKey, fridayDateStr) {
  if (!weeklySnapshots || !weeklySnapshots.weeks || !symbol) return null;
  const mapping = OPTIONCHARTS_SYMBOL_MAP[symbol];
  if (!mapping) return null;

  let weekEntry = weekKey ? weeklySnapshots.weeks[weekKey] : null;
  if (!weekEntry && fridayDateStr) {
    weekEntry = Object.values(weeklySnapshots.weeks).find((w) => w?.fridayDate === fridayDateStr) || null;
  }
  if (!weekEntry || !weekEntry.symbols) return null;

  const row = weekEntry.symbols[mapping.ocSymbol];
  if (!row || !Number.isFinite(Number(row.emDollars)) || Number(row.emDollars) <= 0) return null;

  return {
    ...row,
    ocSymbol: mapping.ocSymbol,
    usePctScaling: mapping.usePctScaling,
    label: mapping.label,
    capturedAt: weekEntry.capturedAt || null,
    isWeeklyLocked: true,
  };
}
