/**
 * Real Options-Chain Weekly Expected Move Fetcher (OptionCharts.io).
 *
 * Fetches actual live options-derived Expected Move (ATM Straddle/Strangle) for
 * upcoming & active Friday expirations across all supported instruments:
 *   NQ=F  -> ^NDX (Nasdaq-100 Index weekly options)
 *   ES=F  -> ^SPX (S&P 500 Index weekly options)
 *   ^GSPC -> ^SPX
 *   QQQ   -> QQQ
 *   NVDA  -> NVDA
 *   TSLA  -> TSLA
 *   SMH   -> SMH
 *
 * Includes in-memory TTL + persistent disk fallback (never fabricates fake numbers).
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  OPTIONCHARTS_SYMBOL_MAP,
  parseOptionChartsHtml,
  matchOptionExpForFriday,
} from './optionsEmPure.js';

export { OPTIONCHARTS_SYMBOL_MAP, parseOptionChartsHtml, matchOptionExpForFriday };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'superfib_cache')
  : path.resolve(__dirname, '../data_cache');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

const MEM_CACHE = new Map();
const MEM_TTL_MS = 15 * 60 * 1000; // 15 minutes

function cachePath(ocSymbol) {
  return path.join(CACHE_DIR, `optioncharts_${ocSymbol.replace(/[^a-zA-Z0-9_-]/g, '_')}.json`);
}

/**
 * Fetch real options-chain Expected Move table from OptionCharts.io with memory + disk cache.
 */
export async function fetchOptionChartsExpectedMove(symbol, { forceRefresh = false } = {}) {
  const mapping = OPTIONCHARTS_SYMBOL_MAP[symbol];
  if (!mapping) return null;

  const { ocSymbol, usePctScaling, label } = mapping;
  const mem = MEM_CACHE.get(ocSymbol);
  if (!forceRefresh && mem && Date.now() - mem.ts < MEM_TTL_MS) {
    return mem.data;
  }

  const url = `https://optioncharts.io/options/${encodeURIComponent(ocSymbol)}/expected-move`;
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    const expirations = parseOptionChartsHtml(html);
    if (expirations.length === 0) {
      throw new Error('Opsiyon tablosu ayrıştırılamadı');
    }

    const payload = {
      symbol,
      ocSymbol,
      label,
      usePctScaling,
      fetchedAt: new Date().toISOString(),
      isStale: false,
      expirations,
    };
    MEM_CACHE.set(ocSymbol, { ts: Date.now(), data: payload });
    try {
      if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(cachePath(ocSymbol), JSON.stringify(payload), 'utf-8');
    } catch {
      // Non-fatal cache write error
    }
    return payload;
  } catch (err) {
    try {
      const fp = cachePath(ocSymbol);
      if (fs.existsSync(fp)) {
        const cached = JSON.parse(fs.readFileSync(fp, 'utf-8'));
        return { ...cached, isStale: true, staleReason: err.message };
      }
    } catch {
      // ignore
    }
    return null;
  }
}
