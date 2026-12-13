/**
 * Deterministic OHLC session boundary, completed-bar filtering,
 * Weekly/Monthly aggregation from a single daily source, and contract roll detection.
 */

const NY_FORMATTER = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/New_York',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  weekday: 'short',
});

/**
 * Convert a Unix timestamp (seconds) or Date into America/New_York calendar components.
 */
export function toNewYorkParts(input) {
  const date = input instanceof Date ? input : new Date(input * 1000);
  const parts = NY_FORMATTER.formatToParts(date);
  const map = {};
  for (const p of parts) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? 0 : Number(map.hour);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour,
    minute: Number(map.minute),
    weekday: map.weekday, // Mon, Tue, Wed, Thu, Fri, Sat, Sun
    dateStr: `${map.year}-${map.month}-${map.day}`,
    ym: `${map.year}-${map.month}`,
  };
}

/**
 * Compute ISO week key (YYYY-Www) and Monday date (YYYY-MM-DD) for a YYYY-MM-DD string.
 * Uses pure UTC calendar arithmetic so timezone shifts never distort week boundaries.
 */
export function getWeekInfo(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dayOfWeek = dt.getUTCDay() || 7; // 1=Mon .. 7=Sun
  const monday = new Date(dt);
  monday.setUTCDate(dt.getUTCDate() - (dayOfWeek - 1));
  const friday = new Date(monday);
  friday.setUTCDate(monday.getUTCDate() + 4);

  // ISO week number: Thursday of the same week determines ISO week year
  const thursday = new Date(monday);
  thursday.setUTCDate(monday.getUTCDate() + 3);
  const isoYear = thursday.getUTCFullYear();
  const jan4 = new Date(Date.UTC(isoYear, 0, 4));
  const jan4Dow = jan4.getUTCDay() || 7;
  const week1Mon = new Date(jan4);
  week1Mon.setUTCDate(jan4.getUTCDate() - (jan4Dow - 1));
  const weekNum = Math.floor((monday - week1Mon) / (7 * 86400000)) + 1;

  const fmt = (u) =>
    `${u.getUTCFullYear()}-${String(u.getUTCMonth() + 1).padStart(2, '0')}-${String(u.getUTCDate()).padStart(2, '0')}`;

  return {
    weekKey: `${isoYear}-W${String(weekNum).padStart(2, '0')}`,
    mondayDate: fmt(monday),
    fridayDate: fmt(friday),
    dayOfWeek,
  };
}

/**
 * Determine if a daily bar has definitively closed as of `nowDate` (in America/New_York).
 * - Futures (CME): Daily bar closes at 17:00 ET on its trading date.
 * - Equities / ETFs / Indices: Regular session closes at 16:00 ET on its trading date.
 */
export function isDailyBarCompleted(barDateStr, instrumentType, nowDate = new Date()) {
  const nyNow = toNewYorkParts(nowDate);
  if (barDateStr < nyNow.dateStr) return true;
  if (barDateStr > nyNow.dateStr) return false;
  // Same calendar day in New York
  if (nyNow.weekday === 'Sat' || nyNow.weekday === 'Sun') return true;
  const closeHour = instrumentType === 'FUTURE' ? 17 : 16;
  const closeMinute = instrumentType === 'FUTURE' ? 5 : 5; // 5 min settlement buffer
  return nyNow.hour > closeHour || (nyNow.hour === closeHour && nyNow.minute >= closeMinute);
}

/**
 * Determine if a trading week (identified by its Friday date) has definitively closed.
 */
export function isWeekCompleted(fridayDateStr, instrumentType, nowDate = new Date()) {
  const nyNow = toNewYorkParts(nowDate);
  if (fridayDateStr < nyNow.dateStr) return true;
  if (fridayDateStr > nyNow.dateStr) return false;
  const closeHour = instrumentType === 'FUTURE' ? 17 : 16;
  return nyNow.hour > closeHour || (nyNow.hour === closeHour && nyNow.minute >= 5);
}

/**
 * Determine if a calendar month (YYYY-MM) has definitively closed.
 */
export function isMonthCompleted(ym, nowDate = new Date()) {
  const nyNow = toNewYorkParts(nowDate);
  return ym < nyNow.ym;
}

/**
 * Clean raw daily bars (remove null/NaN/zero/duplicate dates, sort ascending,
 * mark completed status, and separate completed bars from any currently forming bar).
 */
export function normalizeDailyBars(rawBars, instrumentType = 'FUTURE', nowDate = new Date()) {
  const byDate = new Map();
  for (const b of rawBars) {
    if (!b || !b.date) continue;
    const o = Number(b.open);
    const h = Number(b.high);
    const l = Number(b.low);
    const c = Number(b.close);
    if (![o, h, l, c].every((v) => Number.isFinite(v) && v > 0)) continue;
    const high = Math.max(o, h, l, c);
    const low = Math.min(o, h, l, c);
    byDate.set(b.date, {
      id: b.date,
      date: b.date,
      open: o,
      high,
      low,
      close: c,
      volume: Number.isFinite(Number(b.volume)) ? Number(b.volume) : 0,
      timestamp: b.timestamp || null,
      timeframe: 'D',
    });
  }

  const allSorted = Array.from(byDate.values()).sort((a, b) => a.date.localeCompare(b.date));
  const completed = [];
  const excludedOpen = [];

  for (const bar of allSorted) {
    if (isDailyBarCompleted(bar.date, instrumentType, nowDate)) {
      completed.push(bar);
    } else {
      excludedOpen.push(bar);
    }
  }

  return { all: allSorted, completed, excludedOpen };
}

/**
 * Build completed Weekly bars strictly from completed Daily bars (single-source integrity).
 * Each weekly bar spans Mon–Fri (ISO week), with:
 *   open = first trading day's open
 *   high = max(high)
 *   low = min(low)
 *   close = last trading day's close
 */
export function buildWeeklyBars(completedDailyBars, instrumentType = 'FUTURE', nowDate = new Date()) {
  const groups = new Map();
  for (const bar of completedDailyBars) {
    const wi = getWeekInfo(bar.date);
    if (!groups.has(wi.weekKey)) {
      groups.set(wi.weekKey, {
        weekKey: wi.weekKey,
        mondayDate: wi.mondayDate,
        fridayDate: wi.fridayDate,
        bars: [],
      });
    }
    groups.get(wi.weekKey).bars.push(bar);
  }

  const orderedGroups = Array.from(groups.values()).sort((a, b) =>
    a.mondayDate.localeCompare(b.mondayDate)
  );

  const completed = [];
  const excludedOpen = [];

  for (let i = 0; i < orderedGroups.length; i++) {
    const g = orderedGroups[i];
    const first = g.bars[0];
    const last = g.bars[g.bars.length - 1];
    const hasLaterWeek = i < orderedGroups.length - 1;
    const weekBar = {
      id: g.weekKey,
      date: last.date, // canonical close date of the week
      startDate: first.date,
      endDate: last.date,
      mondayDate: g.mondayDate,
      fridayDate: g.fridayDate,
      label: `Hafta ${first.date} – ${last.date}`,
      open: first.open,
      high: Math.max(...g.bars.map((x) => x.high)),
      low: Math.min(...g.bars.map((x) => x.low)),
      close: last.close,
      volume: g.bars.reduce((acc, x) => acc + (x.volume || 0), 0),
      tradingDays: g.bars.length,
      timeframe: 'W',
    };

    if (hasLaterWeek || isWeekCompleted(g.fridayDate, instrumentType, nowDate)) {
      completed.push(weekBar);
    } else {
      excludedOpen.push(weekBar);
    }
  }

  return { completed, excludedOpen };
}

/**
 * Build completed Monthly bars strictly from completed Daily bars (single-source integrity).
 */
export function buildMonthlyBars(completedDailyBars, nowDate = new Date()) {
  const groups = new Map();
  for (const bar of completedDailyBars) {
    const ym = bar.date.slice(0, 7);
    if (!groups.has(ym)) {
      groups.set(ym, { ym, bars: [] });
    }
    groups.get(ym).bars.push(bar);
  }

  const orderedGroups = Array.from(groups.values()).sort((a, b) => a.ym.localeCompare(b.ym));
  const completed = [];
  const excludedOpen = [];

  for (let i = 0; i < orderedGroups.length; i++) {
    const g = orderedGroups[i];
    const first = g.bars[0];
    const last = g.bars[g.bars.length - 1];
    const hasLaterMonth = i < orderedGroups.length - 1;
    const monthBar = {
      id: g.ym,
      date: last.date, // canonical last trading day of the month
      startDate: first.date,
      endDate: last.date,
      ym: g.ym,
      label: g.ym,
      open: first.open,
      high: Math.max(...g.bars.map((x) => x.high)),
      low: Math.min(...g.bars.map((x) => x.low)),
      close: last.close,
      volume: g.bars.reduce((acc, x) => acc + (x.volume || 0), 0),
      tradingDays: g.bars.length,
      timeframe: 'M',
    };

    if (hasLaterMonth || isMonthCompleted(g.ym, nowDate)) {
      completed.push(monthBar);
    } else {
      excludedOpen.push(monthBar);
    }
  }

  return { completed, excludedOpen };
}

/**
 * Detect quarterly CME futures contract roll windows (Mar/Jun/Sep/Dec, 2nd–3rd week)
 * where Yahoo Finance continuous front-month contracts (NQ=F, ES=F) show unadjusted
 * price jumps due to contango/interest-rate carry between expiring and next quarterly contracts.
 */
export function detectContractRolls(completedDailyBars, hasQuarterlyRoll) {
  if (!hasQuarterlyRoll || completedDailyBars.length < 10) return [];

  const rollMonths = new Set(['03', '06', '09', '12']);
  const gaps = [];
  for (let i = 1; i < completedDailyBars.length; i++) {
    const prev = completedDailyBars[i - 1];
    const curr = completedDailyBars[i];
    const gap = Math.abs(curr.open - prev.close);
    gaps.push(gap);
  }
  const sortedGaps = gaps.slice().sort((a, b) => a - b);
  const medianGap = sortedGaps[Math.floor(sortedGaps.length / 2)] || 1;

  const detected = [];
  for (let i = 1; i < completedDailyBars.length; i++) {
    const prev = completedDailyBars[i - 1];
    const curr = completedDailyBars[i];
    const month = curr.date.slice(5, 7);
    const day = Number(curr.date.slice(8, 10));
    if (!rollMonths.has(month) || day < 8 || day > 22) continue;
    const gap = curr.open - prev.close;
    const gapPct = (gap / prev.close) * 100;
    if (Math.abs(gap) >= Math.max(medianGap * 4, prev.close * 0.005)) {
      detected.push({
        date: curr.date,
        prevClose: prev.close,
        open: curr.open,
        gapPoints: Number(gap.toFixed(2)),
        gapPct: Number(gapPct.toFixed(2)),
        note: 'Çeyreklik vadeli kontrat geçişi (roll) kaynaklı olası fiyat sıçraması',
      });
    }
  }
  return detected;
}
