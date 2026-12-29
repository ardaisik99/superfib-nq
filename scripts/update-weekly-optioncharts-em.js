/**
 * Automatic Weekly OptionCharts.io Expected Move Updater.
 *
 * Fetches real live options-chain Expected Move from https://optioncharts.io for:
 *   ^NDX, ^SPX, QQQ, NVDA, TSLA, SMH
 *
 * Locking Policy:
 * - Captures the active/upcoming week's Friday (or holiday Thursday, e.g., Dec 31) weekly expiration.
 * - Locks the week's EM on the first capture of the week (or refreshes if a higher-DTE full-week
 *   capture wasn't locked yet and we're still pre-open / Monday morning). Never overwrites a locked
 *   full-week EM with mid-week 0–1 DTE decay unless `--force` is passed.
 * - Also syncs the OptionCharts weekly EM block inside the TradingView Pine v6 strategies and
 *   the web app's Pine generator so Site + Telegram Bot + TradingView stay 100% synchronized!
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getWeekInfo, toNewYorkParts } from '../server/engine/bars.js';
import { fetchOptionChartsExpectedMove, matchOptionExpForFriday } from '../server/engine/optionsEm.js';
import { fetchEmWeekBoard, matchEmWeekForFriday } from '../server/engine/emWeek.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const SNAPSHOT_PATH = path.join(ROOT, 'server/data/optioncharts_weekly_em.json');
const PUBLIC_SNAPSHOT_PATH = path.join(ROOT, 'client/public/data/optioncharts_weekly_em.json');

const TARGET_SYMBOLS = [
  { appSymbol: '^NDX', ocSymbol: '^NDX' },
  { appSymbol: '^GSPC', ocSymbol: '^SPX' },
  { appSymbol: 'QQQ', ocSymbol: 'QQQ' },
  { appSymbol: 'NVDA', ocSymbol: 'NVDA' },
  { appSymbol: 'TSLA', ocSymbol: 'TSLA' },
  { appSymbol: 'SMH', ocSymbol: 'SMH' },
];

function addDaysUTC(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

function resolveTargetWeek(now = new Date()) {
  const ny = toNewYorkParts(now);
  // On Friday after 16:05 ET, Saturday, or Sunday -> target UPCOMING Monday..Friday week!
  const mins = ny.hour * 60 + ny.minute;
  let targetDate = ny.dateStr;
  if (ny.weekday === 'Sat') {
    targetDate = addDaysUTC(ny.dateStr, 2);
  } else if (ny.weekday === 'Sun') {
    targetDate = addDaysUTC(ny.dateStr, 1);
  } else if (ny.weekday === 'Fri' && mins >= 16 * 60 + 5) {
    targetDate = addDaysUTC(ny.dateStr, 3);
  }
  return getWeekInfo(targetDate);
}

function dateToPineInt(dateStr) {
  return Number(String(dateStr).replace(/-/g, ''));
}

function buildPineOcBlock(weeksObj) {
  const entries = Object.values(weeksObj || {})
    .filter((w) => w?.symbols?.['^NDX']?.emDollars > 0)
    .sort((a, b) => b.mondayDate.localeCompare(a.mondayDate))
    .slice(0, 12);

  if (entries.length === 0) {
    return '    // AUTO_OPTIONCHARTS_EM_START\n    float ocRes = na\n    // AUTO_OPTIONCHARTS_EM_END';
  }

  const lines = ['    // AUTO_OPTIONCHARTS_EM_START'];
  lines.push('    float ocRes = na');
  entries.forEach((w, idx) => {
    const ndx = w.symbols['^NDX'];
    const monI = dateToPineInt(w.mondayDate);
    const friI = dateToPineInt(w.fridayDate);
    const kw = idx === 0 ? 'if' : 'else if';
    lines.push(
      `    ${kw} dtId >= ${monI} and dtId <= ${friI} // ${w.weekKey} OptionCharts ^NDX (${ndx.expDate})`
    );
    lines.push(
      `        ocRes := isSpotIdx ? ${Number(ndx.emDollars).toFixed(2)} : pwcPx * (${Number(ndx.emPct).toFixed(4)} / 100.0)`
    );
  });
  lines.push('    // AUTO_OPTIONCHARTS_EM_END');
  return lines.join('\n');
}

function syncPineFiles(weeksObj) {
  const block = buildPineOcBlock(weeksObj);
  const pineFiles = [
    path.join(ROOT, 'tradingview/SuperFib_NQ_1m_Roket_v18.pine'),
    path.join(ROOT, 'tradingview/SuperFib_Strateji_Premium.pine'),
    path.join(ROOT, 'tradingview/SuperFib_Strateji_Standart.pine'),
    path.join(ROOT, 'client/src/utils/pineStrategyGenerator.ts'),
  ];

  const regex = /[ \t]*\/\/ AUTO_OPTIONCHARTS_EM_START[\s\S]*?\/\/ AUTO_OPTIONCHARTS_EM_END/;
  let updatedCount = 0;

  for (const fp of pineFiles) {
    if (!fs.existsSync(fp)) continue;
    const raw = fs.readFileSync(fp, 'utf-8');
    if (!regex.test(raw)) continue;
    const next = raw.replace(regex, block);
    if (next !== raw) {
      fs.writeFileSync(fp, next, 'utf-8');
      updatedCount++;
      console.log(`  ✓ Synced OptionCharts weekly EM into ${path.relative(ROOT, fp)}`);
    }
  }
  return updatedCount;
}

async function main() {
  const force = process.argv.includes('--force');
  const now = new Date();
  const ny = toNewYorkParts(now);
  const weekInfo = resolveTargetWeek(now);
  console.log(
    `[optioncharts-weekly] NY=${ny.dateStr} ${String(ny.hour).padStart(2, '0')}:${String(ny.minute).padStart(2, '0')} (${ny.weekday}) -> Target week: ${weekInfo.weekKey} (${weekInfo.mondayDate}..${weekInfo.fridayDate})`
  );

  let store = {
    updatedAt: now.toISOString(),
    source: 'https://optioncharts.io',
    weeks: {},
  };
  if (fs.existsSync(SNAPSHOT_PATH)) {
    try {
      const prev = JSON.parse(fs.readFileSync(SNAPSHOT_PATH, 'utf-8'));
      if (prev && typeof prev === 'object' && prev.weeks) {
        store = prev;
      }
    } catch {
      // start fresh
    }
  }

  const existingWeek = store.weeks[weekInfo.weekKey];
  const isPreOpenWindow =
    ny.weekday === 'Sat' ||
    ny.weekday === 'Sun' ||
    (ny.weekday === 'Fri' && ny.hour >= 16) ||
    (ny.weekday === 'Mon' && ny.hour * 60 + ny.minute < 9 * 60 + 45);

  if (existingWeek && !force && !isPreOpenWindow) {
    console.log(
      `[optioncharts-weekly] Week ${weekInfo.weekKey} already locked from start of week (NDX=±${existingWeek.symbols?.['^NDX']?.emDollars}). Skipping mid-week DTE decay overwrite.`
    );
    if (fs.existsSync(path.dirname(PUBLIC_SNAPSHOT_PATH))) {
      fs.writeFileSync(PUBLIC_SNAPSHOT_PATH, JSON.stringify(store, null, 2) + '\n', 'utf-8');
    }
    syncPineFiles(store.weeks);
    return;
  }

  // If invoked mid-week (Tue–Fri) without a start-of-week lock, check em-week Friday-close anchor
  // so we NEVER overwrite a full weekly EM with mid-week 0–2 DTE decayed numbers!
  const emWeekBoard = !isPreOpenWindow ? await fetchEmWeekBoard({ forceRefresh: true }).catch(() => null) : null;

  const symbolsOut = existingWeek?.symbols ? { ...existingWeek.symbols } : {};
  let captured = 0;

  for (const item of TARGET_SYMBOLS) {
    const data = await fetchOptionChartsExpectedMove(item.appSymbol, { forceRefresh: true });
    if (!data?.expirations?.length) {
      console.warn(`  ! Failed to fetch OptionCharts for ${item.ocSymbol}`);
      continue;
    }
    const matched = matchOptionExpForFriday(data.expirations, weekInfo.fridayDate);
    if (!matched) {
      console.warn(
        `  ! No weekly expiration found for ${item.ocSymbol} targeting Friday ${weekInfo.fridayDate}`
      );
      continue;
    }

    let finalEmDollars = matched.emDollars;
    let finalEmPct = matched.emPct;
    let finalIv = matched.ivPct;
    let finalLow = matched.low;
    let finalHigh = matched.high;
    let finalDte = matched.dte;

    // Anti-decay guard: if captured mid-week with <=2 DTE left, restore true full-week start EM
    if (!isPreOpenWindow && matched.dte <= 2) {
      const emW = matchEmWeekForFriday(emWeekBoard, item.appSymbol, weekInfo.fridayDate);
      if (emW && emW.emRaw > 0 && emW.pwcRaw > 0) {
        finalEmDollars = Number(emW.emRaw.toFixed(2));
        finalEmPct = Number(((emW.emRaw / emW.pwcRaw) * 100).toFixed(3));
        finalIv = emW.ivPct ?? matched.ivPct;
        finalLow = Number((emW.pwcRaw - emW.emRaw).toFixed(2));
        finalHigh = Number((emW.pwcRaw + emW.emRaw).toFixed(2));
        finalDte = 7;
      } else {
        // Scale remaining trading-day EM back to full week (sqrt(fullDays / remDays))
        const remDays = Math.max(1, matched.dte + 0.5);
        const scale = Math.sqrt(4.5 / remDays);
        finalEmDollars = Number((matched.emDollars * scale).toFixed(2));
        finalEmPct = Number((matched.emPct * scale).toFixed(3));
        finalDte = 7;
      }
    }

    symbolsOut[item.ocSymbol] = {
      expDate: matched.expDate,
      expLabel: matched.expLabel,
      dte: finalDte,
      expType: matched.expType,
      emDollars: finalEmDollars,
      emPct: finalEmPct,
      low: finalLow,
      high: finalHigh,
      ivPct: finalIv,
    };
    captured++;
    console.log(
      `  ✓ ${item.ocSymbol} (${matched.expDate}, full-week): ±$${finalEmDollars} (±${finalEmPct}%, IV ${finalIv}%)`
    );
  }

  if (captured === 0) {
    console.error('[optioncharts-weekly] Zero symbols captured from OptionCharts.io; keeping existing snapshot.');
    process.exitCode = 1;
    return;
  }

  store.updatedAt = now.toISOString();
  store.source = 'https://optioncharts.io';
  store.weeks[weekInfo.weekKey] = {
    weekKey: weekInfo.weekKey,
    mondayDate: weekInfo.mondayDate,
    fridayDate: weekInfo.fridayDate,
    capturedAt: now.toISOString(),
    locked: !isPreOpenWindow || ny.weekday === 'Mon',
    symbols: symbolsOut,
  };

  // Prune to latest 52 weeks to keep file small
  const sortedKeys = Object.keys(store.weeks).sort().slice(-52);
  const pruned = {};
  for (const k of sortedKeys) pruned[k] = store.weeks[k];
  store.weeks = pruned;

  fs.mkdirSync(path.dirname(SNAPSHOT_PATH), { recursive: true });
  fs.writeFileSync(SNAPSHOT_PATH, JSON.stringify(store, null, 2) + '\n', 'utf-8');
  if (fs.existsSync(path.dirname(PUBLIC_SNAPSHOT_PATH))) {
    fs.writeFileSync(PUBLIC_SNAPSHOT_PATH, JSON.stringify(store, null, 2) + '\n', 'utf-8');
  }
  console.log(`[optioncharts-weekly] Saved ${SNAPSHOT_PATH}`);

  syncPineFiles(store.weeks);
}

main().catch((err) => {
  console.error('[optioncharts-weekly] Fatal error:', err);
  process.exit(1);
});
