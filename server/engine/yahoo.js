/**
 * Live Yahoo Finance v8 Market Data Fetcher with persistent disk cache fallback.
 *
 * Guarantees:
 * - Zero paid APIs, zero manual CSV downloads.
 * - NEVER synthesizes fake/placeholder price data when network or Yahoo fails.
 * - Falls back to last successful persisted snapshot on disk and sets `isStale: true`
 *   with exact `cachedAt` timestamp and error message so the user is clearly informed.
 * - Keeps single-source integrity: daily OHLC comes from one endpoint; Weekly/Monthly
 *   bars are deterministically aggregated from those same completed daily bars.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { toNewYorkParts, normalizeTradingDate } from './bars.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'superfib_cache')
  : path.resolve(__dirname, '../data_cache');

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

// In-memory short TTL cache to avoid hammering Yahoo on rapid UI parameter changes
const MEM_CACHE = new Map();
const MEM_TTL_MS = 3 * 60 * 1000; // 3 minutes

function ensureCacheDir() {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }
}

function safeCacheFilename(key) {
  return key.replace(/[^a-zA-Z0-9_-]/g, '_') + '.json';
}

function writeDiskCache(key, payload) {
  try {
    ensureCacheDir();
    const fp = path.join(CACHE_DIR, safeCacheFilename(key));
    fs.writeFileSync(fp, JSON.stringify(payload), 'utf-8');
  } catch {
    // Non-fatal disk cache write failure
  }
}

function readDiskCache(key) {
  try {
    const fp = path.join(CACHE_DIR, safeCacheFilename(key));
    if (!fs.existsSync(fp)) return null;
    return JSON.parse(fs.readFileSync(fp, 'utf-8'));
  } catch {
    return null;
  }
}

/**
 * Infer live market state transparently from Yahoo `currentTradingPeriod` and current UTC clock.
 */
export function determineMarketState(meta, instrumentType = 'FUTURE', nowMs = Date.now()) {
  const nowSec = Math.floor(nowMs / 1000);
  const ny = toNewYorkParts(new Date(nowMs));

  // Explicit CME Globex futures schedule guard (Yahoo's currentTradingPeriod often marks Sunday morning as open)
  if (instrumentType === 'FUTURE') {
    if (ny.weekday === 'Sat') {
      return { code: 'CLOSED', label: 'Kapalı (Hafta Sonu)', isOpen: false };
    }
    if (ny.weekday === 'Fri' && ny.hour >= 17) {
      return { code: 'CLOSED', label: 'Kapalı (Hafta Sonu)', isOpen: false };
    }
    if (ny.weekday === 'Sun') {
      if (ny.hour >= 18) {
        return { code: 'REGULAR', label: 'CME Globex Açık', isOpen: true };
      }
      return { code: 'CLOSED', label: 'Kapalı (CME 18:00 ET)', isOpen: false };
    }
    if (ny.hour === 17) {
      return { code: 'BREAK', label: 'CME Günlük Ara (17:00–18:00 ET)', isOpen: false };
    }
    return { code: 'REGULAR', label: 'CME Globex Açık', isOpen: true };
  }

  // Equities / ETFs / Cash Indices: weekend check first, then Yahoo trading period
  if (ny.weekday === 'Sat' || ny.weekday === 'Sun') {
    return { code: 'CLOSED', label: 'Kapalı (Hafta Sonu)', isOpen: false };
  }
  const ctp = meta?.currentTradingPeriod;
  if (ctp) {
    const reg = ctp.regular;
    const pre = ctp.pre;
    const post = ctp.post;
    if (reg && nowSec >= reg.start && nowSec < reg.end) {
      return { code: 'REGULAR', label: 'Piyasa Açık (Ana Seans)', isOpen: true };
    }
    if (instrumentType !== 'INDEX' && pre && pre.end > pre.start && nowSec >= pre.start && nowSec < pre.end) {
      return { code: 'PRE', label: 'Pre-Market (Açılış Öncesi)', isOpen: true };
    }
    if (instrumentType !== 'INDEX' && post && post.end > post.start && nowSec >= post.start && nowSec < post.end) {
      return { code: 'POST', label: 'After-Hours (Kapanış Sonrası)', isOpen: true };
    }
  }
  return { code: 'CLOSED', label: 'Piyasa Kapalı', isOpen: false };
}

/**
 * Low-level Yahoo Finance v8 chart fetcher with dual-host failover (query1 -> query2).
 */
async function fetchYahooRaw(symbol, queryParams) {
  const encoded = encodeURIComponent(symbol);
  const qs = new URLSearchParams(queryParams).toString();
  const hosts = ['query1.finance.yahoo.com', 'query2.finance.yahoo.com'];
  let lastErr = null;

  for (const host of hosts) {
    const url = `https://${host}/v8/finance/chart/${encoded}?${qs}`;
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 14000);
      const res = await fetch(url, {
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} (${host})`);
      }
      const json = await res.json();
      if (json?.chart?.error) {
        throw new Error(json.chart.error.description || 'Yahoo API hatası');
      }
      const result = json?.chart?.result?.[0];
      if (!result || !result.timestamp || result.timestamp.length === 0) {
        throw new Error('Yahoo Finance boş veri döndürdü');
      }
      return result;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('Yahoo Finance bağlantısı başarısız');
}

/**
 * Parse Yahoo daily chart response into clean normalized daily OHLC bars.
 */
export function parseDailyResult(result, instrumentType) {
  const meta = result.meta || {};
  const ts = result.timestamp || [];
  const q = result.indicators?.quote?.[0] || {};
  const adj = result.indicators?.adjclose?.[0]?.adjclose || [];
  const metaPrice =
    typeof meta.regularMarketPrice === 'number' && Number.isFinite(meta.regularMarketPrice) && meta.regularMarketPrice > 0
      ? meta.regularMarketPrice
      : null;
  const metaDateNY =
    meta.regularMarketTime && Number.isFinite(Number(meta.regularMarketTime))
      ? normalizeTradingDate(
          toNewYorkParts(Number(meta.regularMarketTime)).dateStr,
          Number(meta.regularMarketTime),
          instrumentType
        )
      : null;

  const bars = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open?.[i];
    let h = q.high?.[i];
    let l = q.low?.[i];
    let c = q.close?.[i];
    const ny = toNewYorkParts(ts[i]);
    const tradeDate = normalizeTradingDate(ny.dateStr, ts[i], instrumentType);

    // Yahoo v8 bug guard: between US cash close and next session open, Yahoo populates O/H/L on the
    // final daily bar while leaving quote.close[last] = null and placing the official close in meta.regularMarketPrice.
    if (
      i === ts.length - 1 &&
      (c === null || c === undefined || !Number.isFinite(c) || c <= 0) &&
      metaPrice !== null &&
      metaDateNY === tradeDate &&
      [o, h, l].every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0) &&
      metaPrice >= l * 0.99 &&
      metaPrice <= h * 1.01
    ) {
      c = metaPrice;
      h = Math.max(h, c);
      l = Math.min(l, c);
    }

    if (![o, h, l, c].every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0)) {
      continue;
    }
    bars.push({
      date: tradeDate,
      timestamp: ts[i],
      open: Number(o.toFixed(4)),
      high: Number(h.toFixed(4)),
      low: Number(l.toFixed(4)),
      close: Number(c.toFixed(4)),
      adjClose: typeof adj[i] === 'number' && Number.isFinite(adj[i]) ? Number(adj[i].toFixed(4)) : null,
      volume: typeof q.volume?.[i] === 'number' ? q.volume[i] : 0,
    });
  }

  const lastPrice =
    typeof meta.regularMarketPrice === 'number' && Number.isFinite(meta.regularMarketPrice)
      ? meta.regularMarketPrice
      : bars.length > 0
      ? bars[bars.length - 1].close
      : null;

  const marketTime = meta.regularMarketTime || (bars.length > 0 ? bars[bars.length - 1].timestamp : null);
  const marketState = determineMarketState(meta, instrumentType);

  return {
    symbol: meta.symbol,
    exchange: meta.exchangeName || '',
    timezone: meta.exchangeTimezoneName || 'America/New_York',
    currency: meta.currency || 'USD',
    instrumentType: meta.instrumentType || instrumentType,
    regularMarketPrice: lastPrice,
    regularMarketTime: marketTime,
    regularMarketTimeISO: marketTime ? new Date(marketTime * 1000).toISOString() : null,
    marketState,
    fetchedAt: new Date().toISOString(),
    bars,
  };
}

/**
 * Parse Yahoo intraday chart response (1h or 5m).
 */
export function parseIntradayResult(result) {
  const ts = result.timestamp || [];
  const q = result.indicators?.quote?.[0] || {};
  const bars = [];
  for (let i = 0; i < ts.length; i++) {
    const o = q.open?.[i];
    const h = q.high?.[i];
    const l = q.low?.[i];
    const c = q.close?.[i];
    if (![o, h, l, c].every((v) => typeof v === 'number' && Number.isFinite(v) && v > 0)) {
      continue;
    }
    const ny = toNewYorkParts(ts[i]);
    const timeET = `${String(ny.hour).padStart(2, '0')}:${String(ny.minute).padStart(2, '0')}`;
    const vol = typeof q.volume?.[i] === 'number' ? q.volume[i] : 0;
    // Skip Yahoo's phantom zero-range 16:00 ET settlement tick on cash indices (creates ugly flat bar on 15m/1h/4h)
    if (timeET === '16:00' && o === h && h === l && l === c && vol === 0 && bars.length > 0 && bars[bars.length - 1].date === ny.dateStr) {
      bars[bars.length - 1].close = Number(c.toFixed(4));
      bars[bars.length - 1].high = Math.max(bars[bars.length - 1].high, Number(c.toFixed(4)));
      bars[bars.length - 1].low = Math.min(bars[bars.length - 1].low, Number(c.toFixed(4)));
      continue;
    }
    bars.push({
      timestamp: ts[i],
      date: ny.dateStr,
      timeET,
      open: Number(o.toFixed(4)),
      high: Number(h.toFixed(4)),
      low: Number(l.toFixed(4)),
      close: Number(c.toFixed(4)),
      volume: vol,
    });
  }
  return {
    fetchedAt: new Date().toISOString(),
    bars,
  };
}

/**
 * Fetch full daily history (from 2019-01-01 to now so 6-year monthly TT Vercel window works too!)
 * with in-memory TTL + persistent disk fallback on failure.
 */
export async function fetchDailySeries(symbol, instrumentType = 'FUTURE', { forceRefresh = false } = {}) {
  const key = `daily_${symbol}`;
  const mem = MEM_CACHE.get(key);
  if (!forceRefresh && mem && Date.now() - mem.ts < MEM_TTL_MS) {
    return { ...mem.data, fromMemoryCache: true };
  }

  // Period1 = 2019-01-01 UTC (1546300800), Period2 = now + 2 days
  const period1 = '1546300800';
  const period2 = String(Math.floor(Date.now() / 1000) + 172800);

  try {
    const result = await fetchYahooRaw(symbol, {
      interval: '1d',
      period1,
      period2,
      includePrePost: 'false',
    });
    const parsed = parseDailyResult(result, instrumentType);
    const payload = {
      ...parsed,
      isStale: false,
      staleReason: null,
      source: 'Yahoo Finance (Canlı)',
    };
    MEM_CACHE.set(key, { ts: Date.now(), data: payload });
    writeDiskCache(key, payload);
    return payload;
  } catch (err) {
    const cached = readDiskCache(key);
    if (cached && cached.bars && cached.bars.length > 0) {
      return {
        ...cached,
        isStale: true,
        staleReason: `Yahoo Finance erişim hatası (${err.message}). Son başarılı kayıtlı veri gösteriliyor.`,
        source: 'Önbellek (Son Başarılı Veri)',
      };
    }
    throw new Error(
      `${symbol} için canlı Yahoo Finance verisi çekilemedi ve kayıtlı yedek veri bulunamadı: ${err.message}`
    );
  }
}

/**
 * Fetch intraday series (1h or 5m, last 60 days — Yahoo's free window).
 * Gracefully falls back to disk cache or empty array (NEVER fake bars).
 */
export async function fetchIntradaySeries(
  symbol,
  interval = '1h',
  range = '60d',
  { forceRefresh = false, includePrePost = false } = {}
) {
  const key = `intraday_${symbol}_${interval}_${range}${includePrePost ? '_ext' : ''}`;
  const mem = MEM_CACHE.get(key);
  if (!forceRefresh && mem && Date.now() - mem.ts < MEM_TTL_MS) {
    return mem.data;
  }

  try {
    const result = await fetchYahooRaw(symbol, {
      interval,
      range,
      includePrePost: includePrePost ? 'true' : 'false',
    });
    const parsed = parseIntradayResult(result);
    const payload = {
      ...parsed,
      interval,
      range,
      isStale: false,
      staleReason: null,
    };
    MEM_CACHE.set(key, { ts: Date.now(), data: payload });
    writeDiskCache(key, payload);
    return payload;
  } catch (err) {
    const cached = readDiskCache(key);
    if (cached && cached.bars) {
      return {
        ...cached,
        isStale: true,
        staleReason: `Gün içi (${interval}) canlı veri alınamadı (${err.message}); önbellek kullanıldı.`,
      };
    }
    return {
      fetchedAt: null,
      interval,
      range,
      bars: [],
      isStale: true,
      staleReason: `Gün içi (${interval}) verisi şu an erişilemiyor: ${err.message}`,
    };
  }
}
