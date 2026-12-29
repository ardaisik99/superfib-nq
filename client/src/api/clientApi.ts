/**
 * Dual-Mode Client API Adapter:
 * - Local / Server Mode (`VITE_STATIC_MODE !== 'true'`): Calls Express `/api/*` directly.
 * - GitHub Pages Static Mode (`VITE_STATIC_MODE === 'true'`): Loads real market snapshots
 *   from `./data/*.json` (auto-updated by GitHub Actions from Yahoo Finance + OptionCharts.io)
 *   and executes the EXACT same pure SuperFib engines in the browser!
 */

import { getInstrument } from '@engine/instruments.js';
import { normalizeDailyBars } from '@engine/bars.js';
import {
  buildAnalyzePayload,
  buildChartBarsPayload,
  computeLiveMarketState,
} from '@engine/analyzeCore.js';
import {
  CORRELATION_SYMBOLS,
  buildCorrelationSnapshotFromSeries,
} from '@engine/correlationPure.js';
import { runWalkForwardBacktest } from '@engine/backtest.js';

import type {
  AnalyzeParams,
  AnalyzeResponse,
  BacktestResponse,
  CorrelationResponse,
} from '../types/superfib';

export const IS_STATIC_MODE = import.meta.env.VITE_STATIC_MODE === 'true';

interface StaticBundle {
  symbol: string;
  exportedAt: string;
  daily: {
    bars: unknown[];
    source: string;
    isStale: boolean;
    staleReason?: string | null;
    fetchedAt: string;
    marketState?: { code: string; label: string; isOpen: boolean };
    regularMarketPrice?: number;
    regularMarketTimeISO?: string;
    timezone?: string;
  };
  intraday1h?: { bars: unknown[] };
  optionsEm?: unknown;
}

const bundleCache = new Map<string, StaticBundle>();
const lazyIntradayCache = new Map<string, { bars: unknown[] }>();
let volProxyCache: Record<string, { bars: unknown[] }> | null = null;
let emWeekCache: unknown = null;
let weeklyOcCache: unknown = null;

function symbolToSafeKey(symbol: string): string {
  return String(symbol).replace(/[^a-zA-Z0-9]/g, '_');
}

async function loadLazyIntraday(
  symbol: string,
  suffix: '15m' | '5m'
): Promise<{ bars: unknown[] }> {
  const key = `${symbolToSafeKey(symbol)}_${suffix}`;
  if (lazyIntradayCache.has(key)) return lazyIntradayCache.get(key)!;
  try {
    const res = await fetch(`./data/${key}.json`);
    if (!res.ok) return { bars: [] };
    const json = (await res.json()) as { bars: unknown[] };
    lazyIntradayCache.set(key, json);
    return json;
  } catch {
    return { bars: [] };
  }
}

async function loadStaticBundle(symbol: string, forceRefresh = false): Promise<StaticBundle> {
  const safeKey = symbolToSafeKey(symbol);
  if (!forceRefresh && bundleCache.has(safeKey)) {
    return bundleCache.get(safeKey)!;
  }
  const cacheBust = forceRefresh ? `?t=${Date.now()}` : '';
  const res = await fetch(`./data/${safeKey}.json${cacheBust}`);
  if (!res.ok) {
    throw new Error(`${symbol} veri paketi yüklenemedi (HTTP ${res.status}).`);
  }
  const json = (await res.json()) as StaticBundle;
  bundleCache.set(safeKey, json);
  return json;
}

async function loadVolProxies(forceRefresh = false): Promise<Record<string, { bars: unknown[] }>> {
  if (!forceRefresh && volProxyCache) return volProxyCache;
  try {
    const cacheBust = forceRefresh ? `?t=${Date.now()}` : '';
    const res = await fetch(`./data/vol_proxies.json${cacheBust}`);
    if (!res.ok) return {};
    volProxyCache = (await res.json()) as Record<string, { bars: unknown[] }>;
    return volProxyCache;
  } catch {
    return {};
  }
}

async function loadEmWeekData(forceRefresh = false): Promise<unknown> {
  if (!forceRefresh && emWeekCache) return emWeekCache;
  try {
    const cacheBust = forceRefresh ? `?t=${Date.now()}` : '';
    const res = await fetch(`./data/em_week.json${cacheBust}`);
    if (!res.ok) return null;
    emWeekCache = await res.json();
    return emWeekCache;
  } catch {
    return null;
  }
}

async function loadWeeklyOcSnapshots(forceRefresh = false): Promise<unknown> {
  if (!forceRefresh && weeklyOcCache) return weeklyOcCache;
  try {
    const cacheBust = forceRefresh ? `?t=${Date.now()}` : '';
    const res = await fetch(`./data/optioncharts_weekly_em.json${cacheBust}`);
    if (!res.ok) return null;
    weeklyOcCache = await res.json();
    return weeklyOcCache;
  } catch {
    return null;
  }
}

export async function apiAnalyze(
  p: AnalyzeParams,
  forceRefresh = false
): Promise<AnalyzeResponse> {
  if (!IS_STATIC_MODE) {
    const qs = new URLSearchParams({
      symbol: p.symbol,
      startDate: p.startDate,
      preset: p.preset,
      minK: String(p.minK),
      maxK: String(p.maxK),
      step: String(p.step),
      includeMidpoint: String(p.includeMidpoint),
      includeInternal25: String(p.includeInternal25),
      includeInternal75: String(p.includeInternal75),
      roundingMode: p.roundingMode,
      classicD: String(p.classicD),
      classicW: String(p.classicW),
      classicM: String(p.classicM),
      minRepeatMode: p.minRepeatMode,
      manualMinRepeat: String(p.manualMinRepeat),
      matchTolerancePoints: String(p.matchTolerancePoints),
      maxDistancePct: String(p.maxDistancePct),
      windowMode: p.windowMode,
      widthMode: p.widthMode,
      tolPct: String(p.tolPct),
      fixedWidthPoints: String(p.fixedWidthPoints),
      bandPct: String(p.bandPct),
      emFormula: p.emFormula,
      ttWindow: p.ttWindow,
    });
    if (p.endDate) qs.set('endDate', p.endDate);
    if (p.selectedWeekKey) qs.set('selectedWeekKey', p.selectedWeekKey);
    if (p.manualEmPoints && Number(p.manualEmPoints) > 0) {
      qs.set('manualEmPoints', p.manualEmPoints);
    }
    if (forceRefresh) qs.set('forceRefresh', 'true');

    const res = await fetch(`/api/analyze?${qs.toString()}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Piyasa verisi yüklenemedi');
    return json as AnalyzeResponse;
  }

  const inst = getInstrument(p.symbol);
  const [bundle, volProxies, emWeekData, weeklyOptionChartsSnapshots] = await Promise.all([
    loadStaticBundle(inst.symbol, forceRefresh),
    loadVolProxies(forceRefresh),
    loadEmWeekData(forceRefresh),
    loadWeeklyOcSnapshots(forceRefresh),
  ]);

  const now = new Date();
  const dailySeries = {
    ...bundle.daily,
    marketState: computeLiveMarketState(inst.type, now.getTime()),
  };
  const volSeries = inst.volSymbol ? volProxies[inst.volSymbol] || null : null;

  return buildAnalyzePayload({
    inst,
    dailySeries,
    hourlySeries: bundle.intraday1h || null,
    volSeries,
    emWeekData,
    optionsEmData: bundle.optionsEm || null,
    weeklyOptionChartsSnapshots,
    query: p as unknown as Record<string, unknown>,
    now,
  }) as AnalyzeResponse;
}

export async function apiChartBars(args: {
  symbol: string;
  tf: string;
  startDate: string;
  endDate?: string;
}): Promise<{ bars: unknown[]; note?: string }> {
  if (!IS_STATIC_MODE) {
    const qs = new URLSearchParams({
      symbol: args.symbol,
      tf: args.tf,
      startDate: args.startDate,
    });
    if (args.endDate) qs.set('endDate', args.endDate);
    const res = await fetch(`/api/chart-bars?${qs.toString()}`);
    return await res.json();
  }

  const inst = getInstrument(args.symbol);
  const bundle = await loadStaticBundle(inst.symbol, false);
  const intradaySeries =
    args.tf === '15m'
      ? await loadLazyIntraday(inst.symbol, '15m')
      : bundle.intraday1h || null;

  return buildChartBarsPayload({
    inst,
    tf: args.tf,
    startDate: args.startDate,
    endDate: args.endDate || null,
    dailySeries: bundle.daily,
    intradaySeries,
    now: new Date(),
  }) as { bars: unknown[]; note?: string };
}

export async function apiCorrelation(args: {
  startDate: string;
  endDate?: string;
  mode: 'classic' | 'weighted';
  windowMode: 'date_range' | 'tt_multi_window';
  tolPct: number;
  refs?: Record<string, number>;
  forceRefresh?: boolean;
}): Promise<CorrelationResponse> {
  if (!IS_STATIC_MODE) {
    const qs = new URLSearchParams({
      startDate: args.startDate,
      mode: args.mode,
      windowMode: args.windowMode,
      tolPct: String(args.tolPct),
    });
    if (args.endDate) qs.set('endDate', args.endDate);
    if (args.forceRefresh) qs.set('forceRefresh', 'true');
    if (args.refs && Object.keys(args.refs).length > 0) {
      qs.set('refs', JSON.stringify(args.refs));
    }
    const res = await fetch(`/api/correlation?${qs.toString()}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Korelasyon verisi alınamadı');
    return json as CorrelationResponse;
  }

  const now = new Date();
  const entries = await Promise.all(
    CORRELATION_SYMBOLS.map(async (sym) => {
      const inst = getInstrument(sym);
      const b = await loadStaticBundle(sym, Boolean(args.forceRefresh));
      return [
        sym,
        {
          ...b.daily,
          marketState: computeLiveMarketState(inst.type, now.getTime()),
        },
      ];
    })
  );

  return buildCorrelationSnapshotFromSeries(Object.fromEntries(entries), {
    startDate: args.startDate,
    endDate: args.endDate || null,
    mode: args.mode,
    referenceLevelOverrides: args.refs || {},
    weightedConfig: {
      windowMode: args.windowMode,
      tolPct: args.tolPct,
    },
    now,
  }) as CorrelationResponse;
}

export async function apiBacktest(args: {
  symbol: string;
  startDate: string;
  endDate?: string;
  reactionPct: number;
  breakPct: number;
  costPoints: number;
  windowMode: 'date_range' | 'tt_multi_window';
  widthMode: 'percent' | 'fixed';
  tolPct: number;
  maxTestDays: number;
}): Promise<BacktestResponse> {
  if (!IS_STATIC_MODE) {
    const qs = new URLSearchParams({
      symbol: args.symbol,
      startDate: args.startDate,
      reactionPct: String(args.reactionPct),
      breakPct: String(args.breakPct),
      costPoints: String(args.costPoints),
      windowMode: args.windowMode,
      widthMode: args.widthMode,
      tolPct: String(args.tolPct),
      maxTestDays: String(args.maxTestDays),
    });
    if (args.endDate) qs.set('endDate', args.endDate);
    const res = await fetch(`/api/backtest?${qs.toString()}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Backtest çalıştırılamadı');
    return json as BacktestResponse;
  }

  const inst = getInstrument(args.symbol);
  const [bundle, intraday5m] = await Promise.all([
    loadStaticBundle(inst.symbol, false),
    loadLazyIntraday(inst.symbol, '5m'),
  ]);
  const { completed: allCompletedDaily } = normalizeDailyBars(bundle.daily.bars, inst.type);

  // Yield briefly so React renders the loading spinner cleanly before synchronous walk-forward math
  await new Promise((r) => setTimeout(r, 20));

  const report = runWalkForwardBacktest({
    allCompletedDailyBars: allCompletedDaily,
    intraday5mBars: intraday5m.bars || [],
    instrument: inst,
    startDate: args.startDate,
    endDate: args.endDate || null,
    reactionPct: args.reactionPct,
    breakPct: args.breakPct,
    costPoints: args.costPoints,
    weightedConfig: {
      windowMode: args.windowMode,
      widthMode: args.widthMode,
      tolPct: args.tolPct,
      fixedWidthPoints: inst.defaultFixedZoneWidth,
    },
    maxTestDays: args.maxTestDays,
  });

  return {
    ...report,
    dataStatus: {
      source: bundle.daily.source,
      isStale: bundle.daily.isStale,
      staleReason: bundle.daily.staleReason,
      intraday5mBarsCount: intraday5m.bars?.length || 0,
    },
  } as unknown as BacktestResponse;
}

export interface PineWeightedZoneInput {
  price: number;
  zoneLow: number;
  zoneHigh: number;
  score: number;
  rank: number;
  dominantTf: 'M' | 'W' | 'D';
}

export interface PineAllInstrumentBundle {
  symbol: string;
  shortName: string;
  decimals: number;
  currentPrice: number;
  pwcPrice: number | null;
  emPoints: number | null;
  asOfDate: string;
  levels: Array<{
    price: number;
    ttPool?: 'D' | 'W' | 'M' | 'D+W' | 'W+M' | 'D+M' | 'D+W+M';
    dominantTf: 'M' | 'W' | 'D';
    repeatCount?: number;
    rank: number;
  }>;
  weightedZones?: PineWeightedZoneInput[];
}

export interface PineAllResponse {
  mode: 'tt' | 'classic' | 'weighted';
  generatedAt: string;
  instruments: PineAllInstrumentBundle[];
}

export async function apiPineAll(mode: 'tt' | 'classic' | 'weighted'): Promise<PineAllResponse> {
  if (!IS_STATIC_MODE) {
    const res = await fetch(`/api/pine-all?mode=${encodeURIComponent(mode)}`);
    const json = await res.json();
    if (!res.ok) throw new Error(json.error || 'Çoklu enstrüman Pine verisi alınamadı');
    return json as PineAllResponse;
  }
  throw new Error('Static modda çoklu enstrüman uç noktası desteklenmiyor');
}
