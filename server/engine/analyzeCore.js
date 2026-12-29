/**
 * Pure (browser-safe) core orchestrator for Analyze & Chart-Bars responses.
 * Used identically by Express (`server/index.js`) and static GitHub Pages browser mode
 * (`client/src/api/clientApi.ts`) so there is ZERO logic divergence between environments.
 */

import {
  normalizeDailyBars,
  normalizeTradingDate,
  buildWeeklyBars,
  buildMonthlyBars,
  detectContractRolls,
  toNewYorkParts,
} from './bars.js';
import { computeClassicSuperFib } from './classic.js';
import { computeWeightedSuperFib } from './weighted.js';
import { computeTTVideoMode } from './ttMode.js';
import { computeWeeklyFramework } from './weeklyLevels.js';

export function parseBool(v, def) {
  if (v === undefined || v === null || v === '') return def;
  return v === 'true' || v === '1' || v === true;
}

export function parseNum(v, def) {
  const n = Number(v);
  return Number.isFinite(n) ? n : def;
}

/**
 * Pure browser-safe live market state calculation based on New York exchange hours.
 */
export function computeLiveMarketState(instrumentType = 'FUTURE', nowMs = Date.now()) {
  const ny = toNewYorkParts(new Date(nowMs));
  const mins = ny.hour * 60 + ny.minute;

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

  if (ny.weekday === 'Sat' || ny.weekday === 'Sun') {
    return { code: 'CLOSED', label: 'Kapalı (Hafta Sonu)', isOpen: false };
  }
  if (mins >= 9 * 60 + 30 && mins < 16 * 60) {
    return { code: 'REGULAR', label: 'Piyasa Açık (Ana Seans)', isOpen: true };
  }
  if (mins >= 4 * 60 && mins < 9 * 60 + 30 && instrumentType !== 'INDEX') {
    return { code: 'PRE', label: 'Pre-Market (Açılış Öncesi)', isOpen: true };
  }
  if (mins >= 16 * 60 && mins < 20 * 60 && instrumentType !== 'INDEX') {
    return { code: 'POST', label: 'After-Hours (Kapanış Sonrası)', isOpen: true };
  }
  return { code: 'CLOSED', label: 'Piyasa Kapalı', isOpen: false };
}

/**
 * Helper: Extract key trading summary cards (Section 7) from either weighted or classic/TT levels.
 */
export function buildKeySummaries(levels, refPrice, mode) {
  if (!levels || levels.length === 0) {
    return {
      nearestUpper: null,
      nearestLower: null,
      strongestOverall: null,
      strongestMonthly: null,
      strongestWeekly: null,
      strongestDaily: null,
    };
  }
  const majorPool = mode === 'weighted' ? levels.slice(0, 12) : levels.slice(0, 25);
  const nearestUpper =
    majorPool.filter((l) => l.price > refPrice).sort((a, b) => a.price - b.price)[0] ||
    levels.filter((l) => l.price > refPrice).sort((a, b) => a.price - b.price)[0] ||
    null;
  const nearestLower =
    majorPool.filter((l) => l.price < refPrice).sort((a, b) => b.price - a.price)[0] ||
    levels.filter((l) => l.price < refPrice).sort((a, b) => b.price - a.price)[0] ||
    null;

  const strongestOverall = levels[0] || null;

  const pickStrongestTf = (tf) => {
    if (mode === 'weighted') {
      const zKey = `z${tf}`;
      return (
        levels
          .filter((l) => l.dominantTf === tf || l[zKey] >= 1.0)
          .sort((a, b) => (b.parts?.[tf] ?? 0) - (a.parts?.[tf] ?? 0) || b.score - a.score)[0] ||
        levels.slice().sort((a, b) => (b[zKey] ?? -99) - (a[zKey] ?? -99))[0] ||
        null
      );
    }
    const nKey = `n${tf}`;
    return (
      levels
        .filter((l) => l[nKey] > 0)
        .sort((a, b) => b[nKey] - a[nKey] || b.repeatCount - a.repeatCount)[0] || null
    );
  };

  return {
    nearestUpper,
    nearestLower,
    strongestOverall,
    strongestMonthly: pickStrongestTf('M'),
    strongestWeekly: pickStrongestTf('W'),
    strongestDaily: pickStrongestTf('D'),
  };
}

/**
 * Pure multi-timeframe chart bars formatter (15m, 1h, 4h, 1d, 1wk, 1mo).
 */
export function buildChartBarsPayload({
  inst,
  tf = '1d',
  startDate = '2024-01-01',
  endDate = null,
  dailySeries = null,
  intradaySeries = null,
  now = new Date(),
}) {
  if (tf === '15m' || tf === '1h' || tf === '4h') {
    let bars = intradaySeries?.bars || [];
    if (tf === '4h' && bars.length > 0) {
      const grouped = [];
      let bucket = null;
      let bucketKey = null;
      for (const b of bars) {
        const hr = Number((b.timeET || '00:00').slice(0, 2));
        const slot = Math.floor(hr / 4);
        const key = `${b.date}-${slot}`;
        if (key !== bucketKey) {
          if (bucket) grouped.push(bucket);
          bucketKey = key;
          bucket = {
            time: b.timestamp,
            date: normalizeTradingDate(b.date, b.timestamp, inst.type),
            open: b.open,
            high: b.high,
            low: b.low,
            close: b.close,
            volume: b.volume || 0,
          };
        } else {
          bucket.high = Math.max(bucket.high, b.high);
          bucket.low = Math.min(bucket.low, b.low);
          bucket.close = b.close;
          bucket.volume += b.volume || 0;
        }
      }
      if (bucket) grouped.push(bucket);
      bars = grouped;
    } else {
      bars = bars.map((b) => ({
        time: b.timestamp,
        date: normalizeTradingDate(b.date, b.timestamp, inst.type),
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume || 0,
      }));
    }

    const seen = new Set();
    const clean = [];
    for (const b of bars.sort((a, b) => a.time - b.time)) {
      if (seen.has(b.time)) continue;
      seen.add(b.time);
      clean.push(b);
    }

    return {
      symbol: inst.symbol,
      tf,
      isIntraday: true,
      note: 'Ücretsiz Yahoo Finance gün içi verisi son ~60 gün ile sınırlıdır.',
      bars: clean,
    };
  }

  const { all: allDaily } = normalizeDailyBars(dailySeries?.bars || [], inst.type, now);
  const effectiveEnd = endDate || allDaily[allDaily.length - 1]?.date || '2099-12-31';
  const filteredDaily = allDaily.filter((b) => b.date >= startDate && b.date <= effectiveEnd);

  if (tf === '1wk') {
    const { completed, excludedOpen } = buildWeeklyBars(filteredDaily, inst.type, now);
    const merged = [...completed, ...excludedOpen].map((w) => ({
      time: w.startDate,
      date: w.startDate,
      endDate: w.endDate,
      open: w.open,
      high: w.high,
      low: w.low,
      close: w.close,
      volume: w.volume || 0,
    }));
    return { symbol: inst.symbol, tf, isIntraday: false, bars: merged };
  }

  if (tf === '1mo') {
    const { completed, excludedOpen } = buildMonthlyBars(filteredDaily, now);
    const merged = [...completed, ...excludedOpen].map((m) => ({
      time: m.startDate,
      date: m.startDate,
      endDate: m.endDate,
      open: m.open,
      high: m.high,
      low: m.low,
      close: m.close,
      volume: m.volume || 0,
    }));
    return { symbol: inst.symbol, tf, isIntraday: false, bars: merged };
  }

  const dailyOut = filteredDaily.map((b) => ({
    time: b.date,
    date: b.date,
    open: b.open,
    high: b.high,
    low: b.low,
    close: b.close,
    volume: b.volume || 0,
  }));
  return { symbol: inst.symbol, tf: '1d', isIntraday: false, bars: dailyOut };
}

/**
 * Pure complete `/api/analyze` response builder.
 */
export function buildAnalyzePayload({
  inst,
  dailySeries,
  hourlySeries = null,
  volSeries = null,
  emWeekData = null,
  optionsEmData = null,
  weeklyOptionChartsSnapshots = null,
  query = {},
  now = new Date(),
}) {
  const startDate = String(query.startDate || '2024-01-01');
  const endDate = query.endDate ? String(query.endDate) : null;

  const {
    all: allDailyClean,
    completed: allCompletedDaily,
    excludedOpen: excludedDaily,
  } = normalizeDailyBars(dailySeries.bars, inst.type, now);

  const effectiveEnd =
    endDate ||
    allCompletedDaily[allCompletedDaily.length - 1]?.date ||
    now.toISOString().slice(0, 10);

  const { completed: allCompletedWeekly, excludedOpen: excludedWeekly } = buildWeeklyBars(
    allCompletedDaily,
    inst.type,
    now
  );
  const { completed: allCompletedMonthly, excludedOpen: excludedMonthly } = buildMonthlyBars(
    allCompletedDaily,
    now
  );

  const inRangeDaily = allCompletedDaily.filter((b) => b.date >= startDate && b.date <= effectiveEnd);
  const inRangeWeekly = allCompletedWeekly.filter((b) => b.date >= startDate && b.date <= effectiveEnd);
  const inRangeMonthly = allCompletedMonthly.filter((b) => b.date >= startDate && b.date <= effectiveEnd);

  const lastCompletedBar =
    inRangeDaily[inRangeDaily.length - 1] || allCompletedDaily[allCompletedDaily.length - 1];
  const prevCompletedBar =
    inRangeDaily.length >= 2
      ? inRangeDaily[inRangeDaily.length - 2]
      : allCompletedDaily.length >= 2
      ? allCompletedDaily[allCompletedDaily.length - 2]
      : null;

  const refPrice =
    endDate && lastCompletedBar
      ? lastCompletedBar.close
      : dailySeries.regularMarketPrice || lastCompletedBar?.close || 0;
  const dayChange =
    prevCompletedBar && refPrice > 0
      ? Number((refPrice - prevCompletedBar.close).toFixed(inst.decimals))
      : 0;
  const dayChangePct =
    prevCompletedBar && prevCompletedBar.close > 0
      ? Number(((dayChange / prevCompletedBar.close) * 100).toFixed(2))
      : 0;

  const projectionConfig = {
    preset: query.preset === 'symmetric' ? 'symmetric' : 'tt_vercel',
    minK: parseNum(query.minK, 0.25),
    maxK: parseNum(query.maxK, 6.0),
    step: parseNum(query.step, 0.25) === 0.5 ? 0.5 : 0.25,
    includeMidpoint: parseBool(query.includeMidpoint, true),
    includeInternal25: parseBool(query.includeInternal25, false),
    includeInternal75: parseBool(query.includeInternal75, false),
    roundingMode: ['tick', 'point', 'none'].includes(query.roundingMode)
      ? query.roundingMode
      : 'tick',
    tickSize: inst.tickSize,
  };

  const classic = computeClassicSuperFib({
    dailyBars: inRangeDaily,
    weeklyBars: inRangeWeekly,
    monthlyBars: inRangeMonthly,
    refPrice,
    startDate,
    endDate: effectiveEnd,
    projectionConfig,
    includeTimeframes: {
      D: parseBool(query.classicD, true),
      W: parseBool(query.classicW, true),
      M: parseBool(query.classicM, true),
    },
    minRepeatMode: query.minRepeatMode === 'manual' ? 'manual' : 'auto',
    manualMinRepeat: parseNum(query.manualMinRepeat, 3),
    matchTolerancePoints: parseNum(query.matchTolerancePoints, 0),
    maxDistancePct: parseNum(query.maxDistancePct, 25),
    tickSize: inst.tickSize,
  });

  const completedAnchor = lastCompletedBar?.close || refPrice;
  // Match TT Vercel's stable completed-close grid on normal sessions, but if live price moves >3%
  // intraday (e.g. big rally/selloff), re-anchor to live price so upper/lower ±10% zones never vanish!
  const weightedGridAnchor =
    completedAnchor > 0 && Math.abs(refPrice - completedAnchor) / completedAnchor <= 0.03
      ? completedAnchor
      : refPrice;

  const weighted = computeWeightedSuperFib({
    dailyBars: inRangeDaily,
    weeklyBars: inRangeWeekly,
    monthlyBars: inRangeMonthly,
    allDailyBars: allCompletedDaily.filter((b) => b.date <= effectiveEnd),
    allWeeklyBars: allCompletedWeekly.filter((b) => b.date <= effectiveEnd),
    allMonthlyBars: allCompletedMonthly.filter((b) => b.date <= effectiveEnd),
    refPrice,
    gridAnchorPrice: weightedGridAnchor,
    asOfDate: effectiveEnd,
    windowMode: query.windowMode === 'date_range' ? 'date_range' : 'tt_multi_window',
    widthMode: query.widthMode === 'fixed' ? 'fixed' : 'percent',
    tolPct: parseNum(query.tolPct, 0.15),
    fixedWidthPoints: parseNum(query.fixedWidthPoints, inst.defaultFixedZoneWidth),
    bandPct: parseNum(query.bandPct, 10),
    projectionConfig,
    tickSize: inst.tickSize,
    minScore: parseNum(query.minScore, 0.2),
  });

  const ttMode = computeTTVideoMode({
    dailyBars: inRangeDaily,
    weeklyBars: inRangeWeekly,
    monthlyBars: inRangeMonthly,
    allCompletedDailyBars: allCompletedDaily.filter((b) => b.date <= effectiveEnd),
    allCompletedWeeklyBars: allCompletedWeekly.filter((b) => b.date <= effectiveEnd),
    allCompletedMonthlyBars: allCompletedMonthly.filter((b) => b.date <= effectiveEnd),
    refPrice,
    startDate,
    endDate: effectiveEnd,
    ttWindow: query.ttWindow === 'tt_video' ? 'tt_video' : 'date_range',
    minRepeatMode: query.minRepeatMode === 'manual' ? 'manual' : 'auto',
    manualMinRepeat: parseNum(query.manualMinRepeat, 3),
    maxDistancePct: parseNum(query.maxDistancePct, 18),
    inputTick: inst.symbol === '^NDX' ? 0.25 : null,
  });

  const volBarsClean = volSeries ? normalizeDailyBars(volSeries.bars, 'INDEX', now).all : [];
  const weeklyFramework = computeWeeklyFramework({
    // In live mode (no explicit endDate), include the live opening bar of the newly opened week
    // so Sunday 18:00 ET CME Globex open immediately computes live NWOG while PWC stays strictly Friday's close!
    allDailyBars: endDate ? allDailyClean.filter((b) => b.date <= effectiveEnd) : allDailyClean,
    hourlyBars: hourlySeries?.bars || [],
    volBars: volBarsClean,
    emWeekData,
    optionsEmData,
    weeklyOptionChartsSnapshots,
    instrument: inst,
    selectedWeekKey: query.selectedWeekKey ? String(query.selectedWeekKey) : null,
    startDate,
    emFormula:
      query.emFormula === 'calendar_days'
        ? 'calendar_days'
        : query.emFormula === 'trading_days'
        ? 'trading_days'
        : 'straddle_calibrated',
    manualEmPoints: query.manualEmPoints ? parseNum(query.manualEmPoints, null) : null,
    nowDate: endDate ? new Date(`${effectiveEnd}T12:00:00Z`) : now,
  });

  const weeklyAnchors = [];
  if (weeklyFramework.pwc) {
    weeklyAnchors.push({ label: 'PWC', price: weeklyFramework.pwc.price, kind: 'pwc' });
  }
  if (weeklyFramework.em) {
    for (const lv of weeklyFramework.em.levels) {
      if (Math.abs(lv.k) === 1.0 || Math.abs(lv.k) === 2.0) {
        weeklyAnchors.push({ label: lv.shortLabel, price: lv.price, kind: 'em' });
      }
    }
  }
  if (weeklyFramework.nwog) {
    weeklyAnchors.push({ label: 'NWOG CE', price: weeklyFramework.nwog.ce, kind: 'nwog' });
  }
  const attachWeeklyHits = (list) => {
    for (const lv of list) {
      const hits = [];
      for (const a of weeklyAnchors) {
        if (lv.price > 0 && Math.abs(lv.price - a.price) / lv.price <= 0.0006) {
          hits.push(a.label);
        }
      }
      lv.weeklyHits = hits.slice(0, 2);
    }
  };
  attachWeeklyHits(classic.levels);
  attachWeeklyHits(weighted.zones);
  attachWeeklyHits(ttMode.levels);

  const contractRolls = detectContractRolls(inRangeDaily, inst.hasQuarterlyRoll);

  return {
    instrument: inst,
    dataStatus: {
      source: dailySeries.source,
      isStale: dailySeries.isStale,
      staleReason: dailySeries.staleReason,
      fetchedAt: dailySeries.fetchedAt,
      marketState: dailySeries.marketState || computeLiveMarketState(inst.type, now.getTime()),
      marketTimeISO: dailySeries.regularMarketTimeISO,
      timezone: dailySeries.timezone,
      startDate,
      endDate: effectiveEnd,
      excludedUnclosed: {
        daily: excludedDaily.map((b) => b.date),
        weekly: excludedWeekly.map((b) => b.id),
        monthly: excludedMonthly.map((b) => b.id),
      },
      contractRolls,
    },
    quote: {
      currentPrice: Number(refPrice.toFixed(inst.decimals)),
      dayChange,
      dayChangePct,
      lastCompletedBar,
      prevCompletedBar,
      hasLiveUnclosedBar: excludedDaily.length > 0,
      unclosedBar: excludedDaily[excludedDaily.length - 1] || null,
    },
    projectionConfig,
    chartBars: inRangeDaily,
    classic: {
      ...classic,
      summaries: buildKeySummaries(classic.levels, refPrice, 'classic'),
    },
    weighted: {
      ...weighted,
      summaries: buildKeySummaries(weighted.zones, refPrice, 'weighted'),
    },
    ttMode: {
      ...ttMode,
      summaries: buildKeySummaries(ttMode.levels, refPrice, 'classic'),
    },
    weeklyFramework,
  };
}
