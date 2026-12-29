/**
 * Static Market Data Exporter for GitHub Pages (100% Free Real Data, Zero Fake Data).
 *
 * Splits each instrument into:
 * - `{KEY}.json` (~200-350 KB): daily OHLC + 1h intraday (NWOG/NDOG + 1S/4S) + OptionCharts EM (instant load!)
 * - `{KEY}_15m.json`: lazy-loaded only when user selects 15dk chart
 * - `{KEY}_5m.json`: lazy-loaded only when user opens Backtest tab
 *
 * Strict rule: Never fabricates fake data; preserves previous snapshot with `isStale: true` on error.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

import { INSTRUMENT_LIST } from '../server/engine/instruments.js';
import { fetchDailySeries, fetchIntradaySeries } from '../server/engine/yahoo.js';
import { fetchEmWeekBoard } from '../server/engine/emWeek.js';
import { fetchOptionChartsExpectedMove } from '../server/engine/optionsEm.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../client/public/data');

export function symbolToSafeKey(symbol) {
  return String(symbol).replace(/[^a-zA-Z0-9]/g, '_');
}

function readExistingJson(fp) {
  try {
    if (fs.existsSync(fp)) {
      return JSON.parse(fs.readFileSync(fp, 'utf-8'));
    }
  } catch {
    // ignore corrupt previous file
  }
  return null;
}

function compactIntradayBars(bars = []) {
  return bars.map((b) => ({
    timestamp: b.timestamp,
    date: b.date,
    timeET: b.timeET,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume: b.volume || 0,
  }));
}

async function exportAll() {
  if (!fs.existsSync(OUT_DIR)) {
    fs.mkdirSync(OUT_DIR, { recursive: true });
  }

  const startedAt = new Date().toISOString();
  console.log(`[export-static-data] Starting real market data export at ${startedAt}...`);

  // 1. Fetch shared volatility indices (^VXN, ^VIX)
  const volProxiesPath = path.join(OUT_DIR, 'vol_proxies.json');
  const existingVol = readExistingJson(volProxiesPath) || {};
  const volProxies = {};
  for (const volSym of ['^VXN', '^VIX']) {
    try {
      const s = await fetchDailySeries(volSym, 'INDEX', { forceRefresh: true });
      volProxies[volSym] = {
        symbol: volSym,
        bars: s.bars,
        fetchedAt: s.fetchedAt,
        isStale: s.isStale,
        staleReason: s.staleReason,
      };
      console.log(`  ✓ ${volSym}: ${s.bars.length} daily bars`);
    } catch (err) {
      console.warn(`  ! ${volSym} fetch failed (${err.message}); keeping previous snapshot if any.`);
      if (existingVol[volSym]) {
        volProxies[volSym] = {
          ...existingVol[volSym],
          isStale: true,
          staleReason: err.message,
        };
      }
    }
  }
  fs.writeFileSync(volProxiesPath, JSON.stringify(volProxies), 'utf-8');

  // 1b. Copy locked weekly OptionCharts.io EM snapshots for static mode
  const ocWeeklySrc = path.resolve(__dirname, '../server/data/optioncharts_weekly_em.json');
  const ocWeeklyDst = path.join(OUT_DIR, 'optioncharts_weekly_em.json');
  if (fs.existsSync(ocWeeklySrc)) {
    fs.copyFileSync(ocWeeklySrc, ocWeeklyDst);
    console.log('  ✓ Copied optioncharts_weekly_em.json (locked weekly OptionCharts.io EM)');
  }

  // 1c. Fetch live em-week.vercel.app board (secondary fallback)
  const emWeekPath = path.join(OUT_DIR, 'em_week.json');
  const existingEmWeek = readExistingJson(emWeekPath);
  try {
    const emBoard = await fetchEmWeekBoard({ forceRefresh: true });
    if (emBoard) {
      fs.writeFileSync(emWeekPath, JSON.stringify(emBoard), 'utf-8');
      console.log(`  ✓ em-week.vercel.app: expiry=${emBoard.expiry} (${emBoard.rows.length} products)`);
    } else if (existingEmWeek) {
      fs.writeFileSync(emWeekPath, JSON.stringify(existingEmWeek), 'utf-8');
    }
  } catch (err) {
    console.warn(`  ! em-week.vercel.app fetch failed (${err.message})`);
  }

  // 2. Fetch all 7 instruments
  const manifestEntries = [];
  let totalCoreBytes = fs.statSync(volProxiesPath).size;

  for (const inst of INSTRUMENT_LIST) {
    const safeKey = symbolToSafeKey(inst.symbol);
    const corePath = path.join(OUT_DIR, `${safeKey}.json`);
    const p15mPath = path.join(OUT_DIR, `${safeKey}_15m.json`);
    const p5mPath = path.join(OUT_DIR, `${safeKey}_5m.json`);

    const prevCore = readExistingJson(corePath);
    const prev15m = readExistingJson(p15mPath);
    const prev5m = readExistingJson(p5mPath);

    try {
      const [daily, intraday1h, intraday15m, intraday5m, optionsEm] = await Promise.all([
        fetchDailySeries(inst.symbol, inst.type, { forceRefresh: true }),
        fetchIntradaySeries(inst.symbol, '1h', '60d', { forceRefresh: true }).catch(() => null),
        fetchIntradaySeries(inst.symbol, '15m', '60d', { forceRefresh: true }).catch(() => null),
        fetchIntradaySeries(inst.symbol, '5m', '60d', { forceRefresh: true }).catch(() => null),
        fetchOptionChartsExpectedMove(inst.symbol, { forceRefresh: true }).catch(() => null),
      ]);

      const coreBundle = {
        symbol: inst.symbol,
        exportedAt: new Date().toISOString(),
        daily: {
          ...daily,
          source: 'Yahoo Finance · GitHub Pages (Otomatik)',
        },
        intraday1h: {
          bars: compactIntradayBars(intraday1h?.bars || prevCore?.intraday1h?.bars || []),
          fetchedAt: intraday1h?.fetchedAt || prevCore?.intraday1h?.fetchedAt || null,
        },
        optionsEm: optionsEm || prevCore?.optionsEm || null,
      };

      const bundle15m = {
        symbol: inst.symbol,
        bars: compactIntradayBars(intraday15m?.bars || prev15m?.bars || []),
        fetchedAt: intraday15m?.fetchedAt || prev15m?.fetchedAt || null,
      };

      const bundle5m = {
        symbol: inst.symbol,
        bars: compactIntradayBars(intraday5m?.bars || prev5m?.bars || []),
        fetchedAt: intraday5m?.fetchedAt || prev5m?.fetchedAt || null,
      };

      const coreStr = JSON.stringify(coreBundle);
      fs.writeFileSync(corePath, coreStr, 'utf-8');
      fs.writeFileSync(p15mPath, JSON.stringify(bundle15m), 'utf-8');
      fs.writeFileSync(p5mPath, JSON.stringify(bundle5m), 'utf-8');
      totalCoreBytes += coreStr.length;

      manifestEntries.push({
        symbol: inst.symbol,
        coreFile: `${safeKey}.json`,
        coreKB: Math.round(coreStr.length / 1024),
        dailyBars: coreBundle.daily.bars.length,
        lastDate: coreBundle.daily.bars[coreBundle.daily.bars.length - 1]?.date || null,
        optionsEmExpirations: coreBundle.optionsEm?.expirations?.length || 0,
        isStale: Boolean(coreBundle.daily.isStale),
      });
      console.log(
        `  ✓ ${inst.symbol} -> ${safeKey}.json (${Math.round(coreStr.length / 1024)} KB core · 1d:${
          coreBundle.daily.bars.length
        } · 1h:${coreBundle.intraday1h.bars.length} · 15m:${bundle15m.bars.length} · 5m:${
          bundle5m.bars.length
        } · EM:${coreBundle.optionsEm?.expirations?.length || 0})`
      );
    } catch (err) {
      console.error(`  ✗ ${inst.symbol} failed: ${err.message}`);
      if (prevCore) {
        const staleBundle = {
          ...prevCore,
          daily: {
            ...prevCore.daily,
            isStale: true,
            staleReason: `Son güncelleme başarısız (${err.message}); önceki başarılı veri gösteriliyor.`,
          },
        };
        const coreStr = JSON.stringify(staleBundle);
        fs.writeFileSync(corePath, coreStr, 'utf-8');
        totalCoreBytes += coreStr.length;
        manifestEntries.push({
          symbol: inst.symbol,
          coreFile: `${safeKey}.json`,
          isStale: true,
          error: err.message,
        });
      } else {
        throw new Error(`${inst.symbol} için ne canlı veri ne de önceki önbellek var: ${err.message}`);
      }
    }
  }

  const manifest = {
    generatedAt: new Date().toISOString(),
    totalCoreKB: Math.round(totalCoreBytes / 1024),
    instruments: manifestEntries,
  };
  fs.writeFileSync(path.join(OUT_DIR, 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf-8');
  console.log(
    `[export-static-data] Done! Total core payload: ${manifest.totalCoreKB} KB across ${manifestEntries.length} instruments (15m & 5m split for lazy loading).`
  );
}

exportAll().catch((err) => {
  console.error('[export-static-data] Fatal error:', err);
  process.exit(1);
});
