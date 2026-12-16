/**
 * Pure (browser-safe) parser & matcher for https://em-week.vercel.app/
 *
 * Parses the structured `const D = {...};` JSON board directly from the page HTML:
 *   { expiry: "2026-12-18", anchor: "2026-12-11", rows: [{ symbol, pwc, em, iv_pct, prev }] }
 *
 * Maps our app symbols cleanly:
 *   NQ=F  -> NDX
 *   ES=F  -> SPX
 *   ^GSPC -> SPX
 *   QQQ   -> QQQ
 *   NVDA  -> NVDA
 *   SMH   -> SMH
 */

export const EM_WEEK_SYMBOL_MAP = {
  'NQ=F': 'NDX',
  '^NDX': 'NDX',
  'ES=F': 'SPX',
  '^GSPC': 'SPX',
  QQQ: 'QQQ',
  NVDA: 'NVDA',
  SMH: 'SMH',
};

function shiftDateDays(dateStr, deltaDays) {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return null;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

/**
 * Pure parser for https://em-week.vercel.app/ HTML.
 */
export function parseEmWeekHtml(html) {
  if (!html || typeof html !== 'string') return null;

  // Locate `const D = { ... };` (uses balanced JSON object extraction from start of `const D = `)
  const marker = html.match(/const\s+D\s*=\s*(\{)/);
  if (!marker || marker.index === undefined) return null;

  const startIdx = marker.index + marker[0].length - 1;
  let depth = 0;
  let inStr = false;
  let escaped = false;
  let endIdx = -1;

  for (let i = startIdx; i < html.length; i++) {
    const ch = html[i];
    if (inStr) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inStr = false;
    } else {
      if (ch === '"') inStr = true;
      else if (ch === '{') depth++;
      else if (ch === '}') {
        depth--;
        if (depth === 0) {
          endIdx = i;
          break;
        }
      }
    }
  }

  if (endIdx <= startIdx) return null;

  const jsonStr = html.slice(startIdx, endIdx + 1);
  const parsed = JSON.parse(jsonStr);
  if (!parsed || !Array.isArray(parsed.rows) || parsed.rows.length === 0) return null;

  return {
    expiry: parsed.expiry || null,
    anchor: parsed.anchor || null,
    rows: parsed.rows
      .filter((r) => r && r.symbol && Number.isFinite(Number(r.pwc)) && Number.isFinite(Number(r.em)))
      .map((r) => ({
        symbol: String(r.symbol).toUpperCase(),
        pwc: Number(r.pwc),
        em: Number(r.em),
        ivPct: Number.isFinite(Number(r.iv_pct)) ? Number(r.iv_pct) : null,
        prev:
          r.prev && Number.isFinite(Number(r.prev.pwc)) && Number.isFinite(Number(r.prev.em))
            ? { pwc: Number(r.prev.pwc), em: Number(r.prev.em) }
            : null,
      })),
  };
}

/**
 * Match a target trading week's Friday ISO date (YYYY-MM-DD) against `em-week.vercel.app` board.
 * Matches BOTH the active/upcoming week (`expiry`) and the immediately prior week (`anchor` -> `row.prev`),
 * handling Thursday holiday expirations (e.g. Good Friday) automatically.
 */
export function matchEmWeekForFriday(emWeekData, appSymbol, fridayDateStr) {
  if (!emWeekData || !Array.isArray(emWeekData.rows) || !fridayDateStr) return null;
  const boardSym = EM_WEEK_SYMBOL_MAP[appSymbol];
  if (!boardSym) return null;

  const row = emWeekData.rows.find((r) => r.symbol === boardSym);
  if (!row) return null;

  const thuDate = shiftDateDays(fridayDateStr, -1);

  // 1. Current / upcoming week on em-week.vercel.app
  if (emWeekData.expiry && (emWeekData.expiry === fridayDateStr || emWeekData.expiry === thuDate)) {
    return {
      boardSymbol: boardSym,
      pwcRaw: row.pwc,
      emRaw: row.em,
      ivPct: row.ivPct,
      expiry: emWeekData.expiry,
      anchor: emWeekData.anchor,
      isPrevWeek: false,
    };
  }

  // 2. Immediately previous week (`row.prev`, anchored 1 week earlier)
  if (
    row.prev &&
    emWeekData.anchor &&
    (emWeekData.anchor === fridayDateStr || emWeekData.anchor === thuDate)
  ) {
    return {
      boardSymbol: boardSym,
      pwcRaw: row.prev.pwc,
      emRaw: row.prev.em,
      ivPct: null,
      expiry: emWeekData.anchor,
      anchor: shiftDateDays(emWeekData.anchor, -7),
      isPrevWeek: true,
    };
  }

  return null;
}
