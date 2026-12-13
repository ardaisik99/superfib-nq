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
 * Exact 2-decimal millimetric repeat finder for a SINGLE timeframe pool (Daily OR Weekly).
 */
function findMillimetricPoolLevels({
  bars,
  timeframe,
  refPrice,
  minRepeat,
  projectionConfig,
  maxDistancePct,
}) {
  const bandMin = refPrice > 0 ? refPrice * (1 - (maxDistancePct + 2) / 100) : -Infinity;
  const bandMax = refPrice > 0 ? refPrice * (1 + (maxDistancePct + 2) / 100) : Infinity;

  // Use exact unrounded projection (roundingMode: 'none') and match to 2 decimal places (Excel style!)
  const exactCfg = {
    ...projectionConfig,
    roundingMode: 'none',
  };

  const map = new Map(); // price.toFixed(2) -> projection items[]
  for (const bar of bars) {
    const projs = projectBarLevels(bar, exactCfg);
    for (const p of projs) {
      const price2 = Number(p.rawPrice.toFixed(2));
      if (price2 < bandMin || price2 > bandMax) continue;
      const key = price2.toFixed(2);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push({ ...p, roundedPrice: price2 });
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
      price: center,
      zoneLow: center,
      zoneHigh: center,
      widthPoints: 0,
      widthPct: 0,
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
  projectionConfig = {},
  minRepeatMode = 'auto',
  manualMinRepeat = 3,
  maxDistancePct = 18,
}) {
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

  let dailyLevels = findMillimetricPoolLevels({
    bars: effectiveDailyBars,
    timeframe: 'D',
    refPrice,
    minRepeat: effectiveDailyMin,
    projectionConfig,
    maxDistancePct,
  });

  // In auto mode, if a low-priced ticker (e.g., NVDA $127) produces too many exact 2-decimal 3x hits,
  // raise cleanly to 4x (just as Ahmet did in Excel Video 2: "2'den değil 3-4'ten büyükleri alalım!")
  let autoEscalatedDaily = false;
  if (minRepeatMode === 'auto' && dailyLevels.length > 80) {
    const fourPlus = dailyLevels.filter((l) => l.repeatCount >= 4);
    if (fourPlus.length >= 5) {
      dailyLevels = fourPlus;
      effectiveDailyMin = 4;
      autoEscalatedDaily = true;
    }
  }
  // Conversely, if 3x produced 0 levels in a 5-month window (e.g., high-priced NQ/SPX with exact 2-decimal matching),
  // gracefully include 2x levels with a transparent flag so the screen is never blank!
  let autoRelaxedDaily = false;
  if (minRepeatMode === 'auto' && dailyLevels.length < 3 && effectiveDailyMin > 2) {
    const twoPlus = findMillimetricPoolLevels({
      bars: effectiveDailyBars,
      timeframe: 'D',
      refPrice,
      minRepeat: 2,
      projectionConfig,
      maxDistancePct,
    });
    if (twoPlus.length > 0) {
      dailyLevels = twoPlus;
      effectiveDailyMin = 2;
      autoRelaxedDaily = true;
    }
  }

  let effectiveWeeklyMin = 2;
  let weeklyLevels = findMillimetricPoolLevels({
    bars: effectiveWeeklyBars,
    timeframe: 'W',
    refPrice,
    minRepeat: effectiveWeeklyMin,
    projectionConfig,
    maxDistancePct,
  });
  if (weeklyLevels.length > 60) {
    const w3 = weeklyLevels.filter((l) => l.repeatCount >= 3);
    if (w3.length >= 4) {
      weeklyLevels = w3;
      effectiveWeeklyMin = 3;
    }
  }

  // Pinpoint Daily + Weekly Confluence: within 0.035% (≈ ±9 NQ pts, ±2.4 SPX pts, ±$0.04 NVDA)
  const matchedWeeklyIds = new Set();
  const confluenceLevels = [];
  const standaloneDaily = [];

  for (const dl of dailyLevels) {
    const nearW = weeklyLevels.find(
      (wl) =>
        !matchedWeeklyIds.has(wl.id) &&
        Math.abs(wl.price - dl.price) / Math.max(1, dl.price) <= 0.00035
    );
    if (nearW) {
      matchedWeeklyIds.add(nearW.id);
      const combinedSources = [...nearW.sources, ...dl.sources];
      confluenceLevels.push({
        ...dl,
        id: `tt-DW-${dl.price.toFixed(2)}`,
        ttPool: 'D+W',
        zoneLow: Math.min(dl.price, nearW.price),
        zoneHigh: Math.max(dl.price, nearW.price),
        widthPoints: Number(Math.abs(dl.price - nearW.price).toFixed(2)),
        widthPct: Number(((Math.abs(dl.price - nearW.price) / dl.price) * 100).toFixed(3)),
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
        score: dl.repeatCount + nearW.repeatCount * 3 + 12,
        sources: combinedSources,
      });
    } else {
      standaloneDaily.push(dl);
    }
  }

  const standaloneWeekly = weeklyLevels.filter((wl) => !matchedWeeklyIds.has(wl.id));

  const levels = [...confluenceLevels, ...standaloneWeekly, ...standaloneDaily].sort(
    (a, b) => b.score - a.score || Math.abs(a.distPct) - Math.abs(b.distPct)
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
      confluenceDW: confluenceLevels.length,
      daily: standaloneDaily.length,
      daily4xPlus: dailyLevels.filter((l) => l.repeatCount >= 4).length,
      weekly: standaloneWeekly.length,
    },
    dailyBias,
    levels,
  };
}
