/**
 * Verified Turkish Trader (TT) Video Mode Engine.
 *
 * Every rule in this module is derived directly from Turkish Trader's 6 YouTube videos:
 * - rl8fM2JscuE (SUPERFIB SEVIYELERI)
 * - xXiDOvt5sgs (EXCEL STOCKHISTORY)
 * - w9C22IakCyU (AI YARDIMIYLA SUPERFIB)
 * - 10Z6dsN7T0c (BIAS BEARISH - TRADE BULLISH - BOOMERANG VE SUPERFIB)
 * - -8mXP6vUQ_c (SUPERFIB - BOOMERANG - EXPECTED MOVE)
 * - JAOXyEAnn4M (SUPERFIB RESMEN PARA BASTI)
 *
 * Verified rules implemented:
 * 1. Daily SuperFib and Weekly SuperFib are calculated SEPARATELY (never mixed in one repeat pool).
 * 2. Millimetric 2-decimal exact matching (`toFixed(2)`), matching Excel Highlight Duplicates / COUNTIF
 *    without coarse tick rounding.
 * 3. TT's 3-month filter for Daily: >90 days => minimum 3x; <=90 days => minimum 2x.
 *    Weekly uses minimum 2x (weekly bars are sparse, so 2x/3x millimetric repeats are rare & high-signal).
 * 4. Explicit detection of "Daily + Weekly Confluence" ("hem Weekly hem Daily 3x SuperFib").
 * 5. TT's Daily Bias state machine using consecutive prior-day High/Low sweeps:
 *    - Sweeping prior High without sweeping prior Low -> bullish day
 *    - Sweeping prior Low without sweeping prior High -> bearish day
 *    - Inside candle (neither swept) or Outside candle (both swept) -> does NOT flip bias
 *    - 2 consecutive opposite days -> Neutral
 *    - 3 consecutive opposite days -> Bias flips to Bullish / Bearish.
 */

import { projectBarLevels } from './projections.js';
import { computeDateSpanDays, repeatTierLabel } from './classic.js';

/**
 * Compute exact Turkish Trader Daily Bias from completed daily OHLC bars
 * using his verified 2-day Neutral / 3-day Flip High-Low rule.
 */
export function computeTTDailyBias(completedDailyBars = []) {
  if (!completedDailyBars || completedDailyBars.length < 4) {
    return {
      bias: 'NEUTRAL',
      biasLabel: 'Nötr',
      tone: 'neutral',
      streakDirection: 'none',
      streakCount: 0,
      explanation: 'Günlük bias hesaplamak için en az 4 kapanmış günlük mum gerekir.',
      recentDays: [],
    };
  }

  let bias = 'NEUTRAL'; // 'BULLISH' | 'BEARISH' | 'NEUTRAL'
  let oppStreakDir = 'none'; // 'up' | 'down' | 'none'
  let oppStreakCount = 0;
  const dayEvents = [];

  for (let i = 1; i < completedDailyBars.length; i++) {
    const prev = completedDailyBars[i - 1];
    const curr = completedDailyBars[i];
    const tookHigh = curr.high > prev.high;
    const tookLow = curr.low < prev.low;

    let type = 'inside'; // 'high_only' | 'low_only' | 'inside' | 'outside'
    let label = 'Inside Mum';
    if (tookHigh && !tookLow) {
      type = 'high_only';
      label = 'High Alındı';
    } else if (tookLow && !tookHigh) {
      type = 'low_only';
      label = 'Low Alındı';
    } else if (tookHigh && tookLow) {
      type = 'outside';
      label = 'Outside (İkisi de)';
    }

    if (type === 'high_only') {
      if (oppStreakDir === 'up') oppStreakCount++;
      else {
        oppStreakDir = 'up';
        oppStreakCount = 1;
      }

      if (bias === 'BEARISH') {
        if (oppStreakCount === 2) bias = 'NEUTRAL';
        else if (oppStreakCount >= 3) bias = 'BULLISH';
      } else if (bias === 'NEUTRAL' && oppStreakCount >= 2) {
        if (oppStreakCount >= 3) bias = 'BULLISH';
      }
    } else if (type === 'low_only') {
      if (oppStreakDir === 'down') oppStreakCount++;
      else {
        oppStreakDir = 'down';
        oppStreakCount = 1;
      }

      if (bias === 'BULLISH') {
        if (oppStreakCount === 2) bias = 'NEUTRAL';
        else if (oppStreakCount >= 3) bias = 'BEARISH';
      } else if (bias === 'NEUTRAL' && oppStreakCount >= 3) {
        bias = 'BEARISH';
      }
    }
    // Inside candle or outside candle does NOT change bias per Ahmet's explicit rule!

    dayEvents.push({
      date: curr.date,
      high: curr.high,
      low: curr.low,
      close: curr.close,
      prevHigh: prev.high,
      prevLow: prev.low,
      type,
      label,
      biasAfter: bias,
    });
  }

  const recentDays = dayEvents.slice(-6);
  const biasLabel =
    bias === 'BULLISH' ? 'Bullish Bias' : bias === 'BEARISH' ? 'Bearish Bias' : 'Nötr Bias';
  const tone = bias === 'BULLISH' ? 'bullish' : bias === 'BEARISH' ? 'bearish' : 'neutral';

  let explanation = '';
  if (bias === 'BULLISH') {
    explanation =
      'Günlük mumlarda önceki günün High seviyeleri üst üste alınarak Bullish Bias korundu. (Ters yönde 2 gün Low alımı Nötr, 3 gün Bearish yapar.)';
  } else if (bias === 'BEARISH') {
    explanation =
      'Günlük mumlarda önceki günün Low seviyeleri üst üste alınarak Bearish Bias korundu. (Ters yönde 2 gün High alımı Nötr, 3 gün Bullish yapar.)';
  } else {
    explanation =
      'Son günlük mumlarda High/Low serisi geçiş aşamasında olduğu için Bias şu an Nötr durumda (3. teyit günü bekleniyor).';
  }

  return {
    bias,
    biasLabel,
    tone,
    streakDirection: oppStreakDir,
    streakCount: oppStreakCount,
    explanation,
    caveat:
      'TT Kuralı: Bias bir ön yargıdır; ters yönde işlem alınabilir ancak hedefler kısa tutulur.',
    recentDays,
  };
}

/**
 * Resolve scale-consistent matching step for TT Modu:
 * - Stocks / ETFs (< 2,000, e.g. NVDA $127, TSLA $349, QQQ $640): exact 0.01 (Ahmet's Video 2 Excel rule).
 * - Medium indices (2,000..14,999, e.g. ES=F / SPX ~7,066): 0.25 pt (exact CME tick, ~0.0035% precision).
 * - High-priced indices (>= 15,000, e.g. NQ=F ~26,322): 1.00 pt (integer dollar scale, ~0.0038% precision —
 *   prevents 220x over-strict 0.01 precision from dropping real 3x/4x Weekly clusters to 0!).
 * In `'exact'` mode, strictly uses 0.01 everywhere.
 */
export function resolveTTMatchStep(refPrice, ttPrecision = 'scale') {
  if (ttPrecision === 'exact' || !Number.isFinite(refPrice) || refPrice < 2000) {
    return {
      mode: ttPrecision === 'exact' ? 'exact' : 'scale',
      matchStep: 0.01,
      isAdapted: false,
      label: 'Milimetrik (0,01 · Orijinal Excel)',
    };
  }
  if (refPrice >= 15000) {
    return {
      mode: 'scale',
      matchStep: 1.0,
      isAdapted: true,
      label: 'Tam Puan (1p · NQ Ölçek Uyarlamalı)',
    };
  }
  return {
    mode: 'scale',
    matchStep: 0.25,
    isAdapted: true,
    label: 'Tick (0,25p · Endeks Ölçek Uyarlamalı)',
  };
}

/**
 * Exact/scale-binned repeat finder for a SINGLE timeframe pool (Daily OR Weekly).
 */
function findPoolLevels({
  bars,
  timeframe,
  refPrice,
  minRepeat,
  projectionConfig,
  maxDistancePct,
  matchStep = 0.01,
}) {
  const bandMin = refPrice > 0 ? refPrice * (1 - (maxDistancePct + 2) / 100) : -Infinity;
  const bandMax = refPrice > 0 ? refPrice * (1 + (maxDistancePct + 2) / 100) : Infinity;

  // Always compute raw unrounded projections first, then bin transparently to `matchStep`
  const exactCfg = {
    ...projectionConfig,
    roundingMode: 'none',
  };

  const decimalsForKey = matchStep >= 1 ? 0 : 2;
  const map = new Map(); // binnedKey -> projection items[]
  for (const bar of bars) {
    const projs = projectBarLevels(bar, exactCfg);
    for (const p of projs) {
      const binned =
        matchStep <= 0.01
          ? Number(p.rawPrice.toFixed(2))
          : Number((Math.round(p.rawPrice / matchStep) * matchStep).toFixed(2));
      if (binned < bandMin || binned > bandMax) continue;
      const key = binned.toFixed(decimalsForKey);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push({ ...p, roundedPrice: binned });
    }
  }

  const out = [];
  for (const [key, items] of map.entries()) {
    const center = Number(key);
    const distPts = refPrice > 0 ? center - refPrice : 0;
    const distPct = refPrice > 0 ? (distPts / refPrice) * 100 : 0;
    if (Math.abs(distPct) > maxDistancePct) continue;

    // Strict independent candle deduplication
    const uniqueBars = new Set();
    const sources = items
      .map((item) => {
        uniqueBars.add(item.barId);
        const delta = item.rawPrice - center;
        return {
          barId: item.barId,
          barDate: item.barDate,
          barLabel: item.barLabel,
          timeframe,
          high: item.high,
          low: item.low,
          range: item.range,
          k: item.k,
          direction: item.direction,
          ratioLabel: item.ratioLabel,
          rawPrice: item.rawPrice,
          roundedPrice: center,
          distFromCenter: Number(delta.toFixed(4)),
          distFromCenterPct: center > 0 ? Number(((delta / center) * 100).toFixed(4)) : 0,
        };
      })
      .sort((a, b) => b.barDate.localeCompare(a.barDate));

    const repeatCount = uniqueBars.size;
    if (repeatCount < minRepeat) continue;

    out.push({
      id: `tt-${timeframe}-${key}`,
      mode: 'classic',
      ttPool: timeframe, // 'D' | 'W' | 'D+W'
      isMajor: false,
      majorReason: null,
      price: center,
      zoneLow: matchStep >= 1 ? Number((center - matchStep / 2).toFixed(2)) : center,
      zoneHigh: matchStep >= 1 ? Number((center + matchStep / 2).toFixed(2)) : center,
      widthPoints: matchStep >= 1 ? matchStep : 0,
      widthPct: matchStep >= 1 && center > 0 ? Number(((matchStep / center) * 100).toFixed(4)) : 0,
      repeatCount,
      repeatTier: repeatTierLabel(repeatCount),
      totalProjections: sources.length,
      nD: timeframe === 'D' ? repeatCount : 0,
      nW: timeframe === 'W' ? repeatCount : 0,
      nM: 0,
      totalD: timeframe === 'D' ? sources.length : 0,
      totalW: timeframe === 'W' ? sources.length : 0,
      totalM: 0,
      dominantTf: timeframe,
      confluenceType: timeframe,
      side: center >= refPrice ? 'resistance' : 'support',
      distPoints: Number(distPts.toFixed(2)),
      distPct: Number(distPct.toFixed(2)),
      // Priority score: Weekly weighted higher than Daily, plus repeat count
      score: timeframe === 'W' ? repeatCount * 2.5 : repeatCount,
      sources,
    });
  }

  // When scale-adapted binning is active (matchStep >= 0.25), merge micro-adjacent duplicate bins
  // within <= 0.05% (e.g. 26733 & 26735 on NQ -> ONE clean 26734 peak!) while keeping independent candle deduplication!
  if (matchStep >= 0.25 && out.length > 1) {
    out.sort((a, b) => b.repeatCount - a.repeatCount || Math.abs(a.distPct) - Math.abs(b.distPct));
    const merged = [];
    const mergeGap = Math.max(matchStep * 2, refPrice * 0.0005); // ~13 NQ pts / ~3.5 ES pts
    for (const lv of out) {
      const host = merged.find((m) => Math.abs(m.price - lv.price) <= mergeGap);
      if (!host) {
        merged.push(lv);
      } else {
        // Merge unique source candles cleanly into the stronger host level
        const existingBars = new Set(host.sources.map((s) => s.barId));
        for (const s of lv.sources) {
          if (!existingBars.has(s.barId)) {
            existingBars.add(s.barId);
            host.sources.push({
              ...s,
              distFromCenter: Number((s.rawPrice - host.price).toFixed(4)),
              distFromCenterPct:
                host.price > 0 ? Number((((s.rawPrice - host.price) / host.price) * 100).toFixed(4)) : 0,
            });
          }
        }
        host.sources.sort((a, b) => b.barDate.localeCompare(a.barDate));
        host.repeatCount = existingBars.size;
        host.repeatTier = repeatTierLabel(host.repeatCount);
        host.totalProjections = host.sources.length;
        host.zoneLow = Math.min(host.zoneLow, lv.zoneLow);
        host.zoneHigh = Math.max(host.zoneHigh, lv.zoneHigh);
        host.widthPoints = Number((host.zoneHigh - host.zoneLow).toFixed(2));
        host.widthPct =
          host.price > 0 ? Number(((host.widthPoints / host.price) * 100).toFixed(4)) : 0;
        if (timeframe === 'D') {
          host.nD = host.repeatCount;
          host.totalD = host.sources.length;
        } else {
          host.nW = host.repeatCount;
          host.totalW = host.sources.length;
        }
        host.score = timeframe === 'W' ? host.repeatCount * 2.5 : host.repeatCount;
      }
    }
    return merged;
  }

  return out;
}

/**
 * Compute full Turkish Trader Video Mode (`TT Modu`):
 * - Supports two verified windows:
 *     'tt_video' (default): ~5 months Daily (~105 completed daily bars, matching Ahmet's Oct–Mar live trade videos)
 *                           + up to 2 years Weekly (matching Ahmet's separate Weekly sheet).
 *     'date_range': uses the user's full selected [startDate, endDate] range.
 * - Daily pool and Weekly pool are calculated STRICTLY SEPARATELY with millimetric 2-decimal matching.
 * - Automatic adaptive floor prevents 1,000-line noise on lower-priced stocks (NVDA/TSLA/ES):
 *   automatically bumps threshold to 4x+ when 3x+ exceeds clutter limits while always reporting the threshold used.
 * - Pinpoint Daily + Weekly Confluence detection (`<= 0.03%`, e.g. ±8 NQ pts / ±2 SPX pts / ±$0.04 NVDA).
 * - TT Daily Bias (verified 3-day High/Low state machine).
 */
export function computeTTVideoMode({
  dailyBars = [],
  weeklyBars = [],
  allCompletedDailyBars = [],
  allCompletedWeeklyBars = [],
  refPrice,
  startDate,
  endDate,
  ttWindow = 'tt_video', // 'tt_video' (5m Daily + 2y Weekly) | 'date_range' (full selected range)
  ttPrecision = 'scale', // 'scale' (NQ 1p / ES 0.25p / Stocks 0.01) | 'exact' (0.01 everywhere)
  projectionConfig = {},
  minRepeatMode = 'auto',
  manualMinRepeat = 3,
  maxDistancePct = 18,
}) {
  const precisionInfo = resolveTTMatchStep(refPrice, ttPrecision);
  const matchStep = precisionInfo.matchStep;

  const effectiveDailyBars =
    ttWindow === 'tt_video'
      ? (allCompletedDailyBars.length > 0 ? allCompletedDailyBars : dailyBars).slice(-110)
      : dailyBars;

  const effectiveWeeklyBars =
    ttWindow === 'tt_video'
      ? (allCompletedWeeklyBars.length > 0 ? allCompletedWeeklyBars : weeklyBars).slice(-104)
      : weeklyBars;

  const effStart = effectiveDailyBars[0]?.date || startDate;
  const effEnd = effectiveDailyBars[effectiveDailyBars.length - 1]?.date || endDate;
  const spanDays = computeDateSpanDays(effStart, effEnd);
  const autoDailyMin = spanDays > 90 ? 3 : 2;
  let effectiveDailyMin =
    minRepeatMode === 'manual' ? Math.max(2, Number(manualMinRepeat) || 3) : autoDailyMin;

  let dailyLevels = findPoolLevels({
    bars: effectiveDailyBars,
    timeframe: 'D',
    refPrice,
    minRepeat: effectiveDailyMin,
    projectionConfig,
    maxDistancePct,
    matchStep,
  });

  // In auto mode, cleanly escalate threshold when density exceeds clutter limits
  // (just as Ahmet did in Excel Video 2: "2'den değil 3-4'ten büyükleri alalım!")
  let autoEscalatedDaily = false;
  if (minRepeatMode === 'auto') {
    while (dailyLevels.length > 85 && effectiveDailyMin < 6) {
      const nextFloor = effectiveDailyMin + 1;
      const filtered = dailyLevels.filter((l) => l.repeatCount >= nextFloor);
      if (filtered.length >= 6) {
        dailyLevels = filtered;
        effectiveDailyMin = nextFloor;
        autoEscalatedDaily = true;
      } else {
        break;
      }
    }
  }
  // Conversely, if 3x produced <3 levels (e.g., exact 0.01 mode on NQ or quiet stocks),
  // gracefully include 2x levels with a transparent flag so the screen is never blank!
  let autoRelaxedDaily = false;
  if (minRepeatMode === 'auto' && dailyLevels.length < 3 && effectiveDailyMin > 2) {
    const twoPlus = findPoolLevels({
      bars: effectiveDailyBars,
      timeframe: 'D',
      refPrice,
      minRepeat: 2,
      projectionConfig,
      maxDistancePct,
      matchStep,
    });
    if (twoPlus.length > 0) {
      dailyLevels = twoPlus;
      effectiveDailyMin = 2;
      autoRelaxedDaily = true;
    }
  }

  let effectiveWeeklyMin = 2;
  let weeklyLevels = findPoolLevels({
    bars: effectiveWeeklyBars,
    timeframe: 'W',
    refPrice,
    minRepeat: effectiveWeeklyMin,
    projectionConfig,
    maxDistancePct,
    matchStep,
  });
  while (weeklyLevels.length > 55 && effectiveWeeklyMin < 5) {
    const nextW = effectiveWeeklyMin + 1;
    const filteredW = weeklyLevels.filter((l) => l.repeatCount >= nextW);
    if (filteredW.length >= 8) {
      weeklyLevels = filteredW;
      effectiveWeeklyMin = nextW;
    } else {
      break;
    }
  }

  // Pinpoint Daily + Weekly Confluence: within 0.04% (≈ ±10 NQ pts, ±2.8 SPX pts, ±$0.05 NVDA)
  const matchedWeeklyIds = new Set();
  const confluenceLevels = [];
  const standaloneDaily = [];

  for (const dl of dailyLevels) {
    const nearW = weeklyLevels.find(
      (wl) =>
        !matchedWeeklyIds.has(wl.id) &&
        Math.abs(wl.price - dl.price) / Math.max(1, dl.price) <= 0.0004
    );
    if (nearW) {
      matchedWeeklyIds.add(nearW.id);
      const combinedSources = [...nearW.sources, ...dl.sources];
      confluenceLevels.push({
        ...dl,
        id: `tt-DW-${nearW.price.toFixed(2)}`,
        ttPool: 'D+W',
        isMajor: true,
        majorReason: `D+W Çakışma (${nearW.repeatCount}x Haftalık + ${dl.repeatCount}x Günlük)`,
        price: nearW.price, // Anchor confluence cleanly to Weekly price
        zoneLow: Math.min(dl.price, nearW.price),
        zoneHigh: Math.max(dl.price, nearW.price),
        widthPoints: Number(Math.abs(dl.price - nearW.price).toFixed(2)),
        widthPct: Number(((Math.abs(dl.price - nearW.price) / nearW.price) * 100).toFixed(3)),
        nD: dl.nD,
        nW: nearW.nW,
        totalD: dl.totalD,
        totalW: nearW.totalW,
        totalProjections: combinedSources.length,
        repeatCount: dl.repeatCount + nearW.repeatCount,
        repeatTier: repeatTierLabel(dl.repeatCount + nearW.repeatCount),
        dailyRepeat: dl.repeatCount,
        weeklyRepeat: nearW.repeatCount,
        dominantTf: 'W',
        confluenceType: 'D+W',
        score: dl.repeatCount + nearW.repeatCount * 3 + 14,
        sources: combinedSources,
      });
    } else {
      const isStrongDaily = dl.repeatCount >= Math.max(5, effectiveDailyMin + 2);
      standaloneDaily.push({
        ...dl,
        isMajor: isStrongDaily,
        majorReason: isStrongDaily ? `Ekstrem Günlük Yığılma (${dl.repeatCount}x)` : null,
        score: isStrongDaily ? dl.score + 4 : dl.score,
      });
    }
  }

  const standaloneWeekly = weeklyLevels
    .filter((wl) => !matchedWeeklyIds.has(wl.id))
    .map((wl) => ({ ...wl }));

  // Dynamic selective MAJOR threshold so MAJOR truly highlights ONLY the top ~8-14 fortresses
  // (D+W Confluences + top-tier Weekly repeat outliers, never 50+ lines!).
  const wCountsDesc = standaloneWeekly.map((w) => w.repeatCount).sort((a, b) => b - a);
  const topWFloor =
    wCountsDesc.length > 0
      ? Math.max(
          effectiveWeeklyMin + 1,
          wCountsDesc[Math.min(7, wCountsDesc.length - 1)] // top ~8 Weekly fortresses
        )
      : 4;

  const dCountsDesc = standaloneDaily.map((d) => d.repeatCount).sort((a, b) => b - a);
  const topDFloor =
    dCountsDesc.length > 0
      ? Math.max(
          effectiveDailyMin + 2,
          dCountsDesc[Math.min(2, dCountsDesc.length - 1)] // only top 2-3 extreme Daily outliers
        )
      : 6;

  for (const dl of standaloneDaily) {
    if (dl.repeatCount >= topDFloor && dl.repeatCount >= effectiveDailyMin + 2) {
      dl.isMajor = true;
      dl.majorReason = `Ekstrem Günlük Yığılma (${dl.repeatCount}x)`;
      dl.score += 4;
    } else {
      dl.isMajor = false;
      dl.majorReason = null;
    }
  }

  for (const wl of standaloneWeekly) {
    if (wl.repeatCount >= topWFloor) {
      wl.isMajor = true;
      wl.majorReason = `Güçlü Haftalık Kale (${wl.repeatCount}x)`;
      wl.score += 6;
    } else {
      wl.isMajor = false;
      wl.majorReason = null;
    }
  }

  const levels = [...confluenceLevels, ...standaloneWeekly, ...standaloneDaily].sort(
    (a, b) => Number(b.isMajor) - Number(a.isMajor) || b.score - a.score || Math.abs(a.distPct) - Math.abs(b.distPct)
  );
  levels.forEach((lv, i) => {
    lv.rank = i + 1;
  });

  const dailyBias = computeTTDailyBias(
    allCompletedDailyBars.length > 0 ? allCompletedDailyBars : dailyBars
  );

  return {
    mode: 'tt',
    ttWindow,
    precisionUsed: precisionInfo,
    effectiveRange: { startDate: effStart, endDate: effEnd },
    spanDays,
    autoDailyMin,
    effectiveDailyMin,
    effectiveWeeklyMin,
    autoEscalatedDaily,
    autoRelaxedDaily,
    barsUsed: { D: effectiveDailyBars.length, W: effectiveWeeklyBars.length },
    counts: {
      total: levels.length,
      major: levels.filter((l) => l.isMajor).length,
      confluenceDW: confluenceLevels.length,
      daily: standaloneDaily.length,
      daily4xPlus: dailyLevels.filter((l) => l.repeatCount >= 4).length,
      weekly: standaloneWeekly.length,
    },
    dailyBias,
    levels,
  };
}
