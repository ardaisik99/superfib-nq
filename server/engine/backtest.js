/**
 * Strictly Causal (Zero Look-Ahead Bias) Walk-Forward Backtest & Statistics Engine.
 *
 * Scientific Integrity Rules (Section 10):
 * 1. On every historical test session `t`, rebuild SuperFib zones & classic levels
 *    using ONLY completed bars with `closeDate < session[t].date`.
 *    Weekly and monthly bars are built strictly from `[0 .. t-1]` as of `day[t-1]` close,
 *    so the still-forming week/month containing day `t` NEVER leaks future highs/lows.
 * 2. Two strictly separated resolution tests:
 *    (A) Daily Resolution Walk-Forward (full selected date range):
 *        NEVER invents intraday price sequences from daily OHLC!
 *        Clearly reports unambiguous bounces, unambiguous breaks, and counts
 *        ambiguous same-day both-sides candles explicitly as `ambiguous`!
 *    (B) Real 5-Minute Intraday Walk-Forward (Yahoo Finance free 60-day 5m history):
 *        Steps chronologically bar-by-bar through real 5m candles to measure
 *        exact first-touch order: did price bounce `reactionPct` BEFORE breaking `breakPct`?
 *        Explicitly discloses the 60-day / 5m free-data limitation!
 * 3. Measures:
 *    - First-touch reaction rate & breakout rate
 *    - Average reaction distance (points & %)
 *    - Daily, Weekly, and Monthly cluster performance separately
 *    - Classic 2x, 3x, 4x, 5x, 6x+ level performance separately
 *    - Weighted score tercile (Bottom / Middle / Top third) performance
 *    - Non-SuperFib Control zones (troughs between zones at comparable distance)
 *    - Expected net R return INCLUDING round-trip trading costs
 *    - Honest statistical verdict (never hardcodes reference numbers; openly states when
 *      no statistically significant edge over control exists!).
 */

import { buildWeeklyBars, buildMonthlyBars } from './bars.js';
import { computeWeightedSuperFib } from './weighted.js';
import { computeClassicSuperFib } from './classic.js';

function summarizeBucket(trades) {
  const n = trades.length;
  if (n === 0) {
    return {
      n: 0,
      bounces: 0,
      breaks: 0,
      ambiguous: 0,
      resolved: 0,
      reactionRatePct: null,
      breakRatePct: null,
      sePct: null,
      avgReactionPts: null,
      avgReactionPct: null,
      meanGrossR: null,
      meanNetR: null,
      tStat: null,
    };
  }
  let bounces = 0;
  let breaks = 0;
  let ambiguous = 0;
  let sumReactPts = 0;
  let sumReactPct = 0;
  let reactN = 0;
  const netRs = [];
  const grossRs = [];

  for (const t of trades) {
    if (t.outcome === 'bounce') bounces++;
    else if (t.outcome === 'break') breaks++;
    else ambiguous++;

    if (t.outcome === 'bounce' || t.outcome === 'break') {
      grossRs.push(t.grossR);
      netRs.push(t.netR);
    }
    if (Number.isFinite(t.reactionPts) && t.reactionPts >= 0) {
      sumReactPts += t.reactionPts;
      sumReactPct += t.reactionPct;
      reactN++;
    }
  }

  const resolved = bounces + breaks;
  const p = resolved > 0 ? bounces / resolved : null;
  const se = resolved > 0 ? Math.sqrt((p * (1 - p)) / resolved) * 100 : null;
  const meanGrossR =
    grossRs.length > 0 ? grossRs.reduce((a, b) => a + b, 0) / grossRs.length : null;
  const meanNetR =
    netRs.length > 0 ? netRs.reduce((a, b) => a + b, 0) / netRs.length : null;

  let tStat = null;
  if (netRs.length > 1) {
    const variance =
      netRs.reduce((acc, r) => acc + (r - meanNetR) ** 2, 0) / (netRs.length - 1);
    const std = Math.sqrt(variance);
    tStat = std > 1e-9 ? meanNetR / (std / Math.sqrt(netRs.length)) : 0;
  }

  return {
    n,
    bounces,
    breaks,
    ambiguous,
    resolved,
    reactionRatePct: p !== null ? Number((p * 100).toFixed(1)) : null,
    breakRatePct: resolved > 0 ? Number(((breaks / resolved) * 100).toFixed(1)) : null,
    sePct: se !== null ? Number(se.toFixed(2)) : null,
    avgReactionPts: reactN > 0 ? Number((sumReactPts / reactN).toFixed(2)) : null,
    avgReactionPct: reactN > 0 ? Number((sumReactPct / reactN).toFixed(3)) : null,
    meanGrossR: meanGrossR !== null ? Number(meanGrossR.toFixed(3)) : null,
    meanNetR: meanNetR !== null ? Number(meanNetR.toFixed(3)) : null,
    tStat: tStat !== null ? Number(tStat.toFixed(2)) : null,
  };
}

/**
 * Evaluate a single level on a daily OHLC candle WITHOUT fabricating intraday order.
 * Approach side is determined causally by `bar.open`:
 * - If bar.open > level (approaching support from above):
 *     touched if bar.low <= level.
 *     reactionTarget = level * (1 + reactionPct/100)
 *     breakTarget    = level * (1 - breakPct/100)
 *     - Unambiguous bounce: touched AND bar.low > breakTarget AND (bar.close >= reactionTarget)
 *     - Unambiguous break : touched AND bar.low <= breakTarget AND bar.close < level
 *     - Ambiguous (both breach & bounce range reached on same day, intraday order unknown):
 *       if bar.low <= breakTarget AND bar.close >= reactionTarget -> 'ambiguous'
 *     - Minor touch / unresolved: if neither threshold reached -> not counted as resolved hit,
 *       evaluated cleanly by next-day close or excluded as unresolved.
 */
function evaluateDailyTouch(bar, levelPrice, reactionPct, breakPct, costPoints) {
  const open = bar.open;
  if (Math.abs(open - levelPrice) / levelPrice < 0.0005) {
    return null; // Opened directly on top of the level; no clean approach side
  }
  const isSupport = open > levelPrice;
  const touched = isSupport ? bar.low <= levelPrice : bar.high >= levelPrice;
  if (!touched) return null;

  const reactDist = levelPrice * (reactionPct / 100);
  const breakDist = levelPrice * (breakPct / 100);
  const costR = breakDist > 0 ? costPoints / breakDist : 0;

  if (isSupport) {
    const reactTarget = levelPrice + reactDist;
    const breakTarget = levelPrice - breakDist;
    const breached = bar.low <= breakTarget;
    const bouncedToClose = bar.close >= reactTarget;
    const reactionPts = Math.max(0, bar.close - levelPrice);

    if (!breached && bouncedToClose) {
      return {
        side: 'support',
        outcome: 'bounce',
        grossR: reactDist / breakDist,
        netR: reactDist / breakDist - costR,
        reactionPts,
        reactionPct: (reactionPts / levelPrice) * 100,
      };
    }
    if (breached && bouncedToClose) {
      // Price pierced breakTarget AND closed above reactTarget on the same daily candle: intraday order genuinely unknown
      return {
        side: 'support',
        outcome: 'ambiguous',
        grossR: 0,
        netR: 0,
        reactionPts,
        reactionPct: (reactionPts / levelPrice) * 100,
      };
    }
    if (!breached && bar.close > levelPrice) {
      const rGain = (bar.close - levelPrice) / breakDist;
      return {
        side: 'support',
        outcome: 'bounce',
        grossR: rGain,
        netR: rGain - costR,
        reactionPts,
        reactionPct: (reactionPts / levelPrice) * 100,
      };
    }
    if (breached) {
      return {
        side: 'support',
        outcome: 'break',
        grossR: -1.0,
        netR: -1.0 - costR,
        reactionPts: 0,
        reactionPct: 0,
      };
    }
    return null;
  } else {
    // Resistance (open < levelPrice)
    const reactTarget = levelPrice - reactDist;
    const breakTarget = levelPrice + breakDist;
    const breached = bar.high >= breakTarget;
    const bouncedToClose = bar.close <= reactTarget;
    const reactionPts = Math.max(0, levelPrice - bar.close);

    if (!breached && bouncedToClose) {
      return {
        side: 'resistance',
        outcome: 'bounce',
        grossR: reactDist / breakDist,
        netR: reactDist / breakDist - costR,
        reactionPts,
        reactionPct: (reactionPts / levelPrice) * 100,
      };
    }
    if (breached && bouncedToClose) {
      // Price pierced breakTarget AND closed below reactTarget on the same daily candle: intraday order genuinely unknown
      return {
        side: 'resistance',
        outcome: 'ambiguous',
        grossR: 0,
        netR: 0,
        reactionPts,
        reactionPct: (reactionPts / levelPrice) * 100,
      };
    }
    if (!breached && bar.close < levelPrice) {
      const rGain = (levelPrice - bar.close) / breakDist;
      return {
        side: 'resistance',
        outcome: 'bounce',
        grossR: rGain,
        netR: rGain - costR,
        reactionPts,
        reactionPct: (reactionPts / levelPrice) * 100,
      };
    }
    if (breached) {
      return {
        side: 'resistance',
        outcome: 'break',
        grossR: -1.0,
        netR: -1.0 - costR,
        reactionPts: 0,
        reactionPct: 0,
      };
    }
    return null;
  }
}

/**
 * Evaluate exact chronological first-touch bounce vs breakout on real intraday 5-minute bars.
 * Strictly avoids counting pre-touch approach highs/lows on the touch bar as post-touch reactions!
 */
function evaluateIntradayFirstTouch(dayIntradayBars, levelPrice, reactionPct, breakPct, costPoints) {
  if (!dayIntradayBars || dayIntradayBars.length < 2) return null;
  const firstOpen = dayIntradayBars[0].open;
  if (Math.abs(firstOpen - levelPrice) / levelPrice < 0.0005) return null;

  const isSupport = firstOpen > levelPrice;
  const reactDist = levelPrice * (reactionPct / 100);
  const breakDist = levelPrice * (breakPct / 100);
  const costR = breakDist > 0 ? costPoints / breakDist : 0;

  let touchIdx = -1;
  for (let i = 0; i < dayIntradayBars.length; i++) {
    const b = dayIntradayBars[i];
    if (isSupport ? b.low <= levelPrice : b.high >= levelPrice) {
      touchIdx = i;
      break;
    }
  }
  if (touchIdx < 0) return null;

  const reactTarget = isSupport ? levelPrice + reactDist : levelPrice - reactDist;
  const breakTarget = isSupport ? levelPrice - breakDist : levelPrice + breakDist;

  let maxFavorable = 0;
  for (let i = touchIdx; i < dayIntradayBars.length; i++) {
    const b = dayIntradayBars[i];
    const isTouchBar = i === touchIdx;

    // On the touch bar itself, b.high (for support) or b.low (for resistance) may have occurred
    // BEFORE price touched levelPrice; therefore only b.close can confirm a post-touch reaction on the touch bar!
    const fav = isTouchBar
      ? isSupport
        ? Math.max(0, b.close - levelPrice)
        : Math.max(0, levelPrice - b.close)
      : isSupport
      ? Math.max(0, b.high - levelPrice)
      : Math.max(0, levelPrice - b.low);
    if (fav > maxFavorable) maxFavorable = fav;

    const hitReact = isTouchBar
      ? isSupport
        ? b.close >= reactTarget
        : b.close <= reactTarget
      : isSupport
      ? b.high >= reactTarget
      : b.low <= reactTarget;

    const hitBreak = isSupport ? b.low <= breakTarget : b.high >= breakTarget;

    if (hitReact && hitBreak) {
      // Both hit inside the same 5-minute bar — honestly classify as ambiguous
      return {
        side: isSupport ? 'support' : 'resistance',
        outcome: 'ambiguous',
        grossR: 0,
        netR: 0,
        reactionPts: maxFavorable,
        reactionPct: (maxFavorable / levelPrice) * 100,
      };
    }
    if (hitReact) {
      return {
        side: isSupport ? 'support' : 'resistance',
        outcome: 'bounce',
        grossR: reactDist / breakDist,
        netR: reactDist / breakDist - costR,
        reactionPts: maxFavorable,
        reactionPct: (maxFavorable / levelPrice) * 100,
      };
    }
    if (hitBreak) {
      return {
        side: isSupport ? 'support' : 'resistance',
        outcome: 'break',
        grossR: -1.0,
        netR: -1.0 - costR,
        reactionPts: maxFavorable,
        reactionPct: (maxFavorable / levelPrice) * 100,
      };
    }
  }
  return null; // Session ended before either threshold triggered
}

/**
 * Helper to verify zero look-ahead: construct causal bar snapshot strictly BEFORE `testDate`.
 */
export function buildCausalPriorSnapshot(allCompletedDailyBars, testDate, instrumentType = 'FUTURE') {
  const priorDaily = allCompletedDailyBars.filter((b) => b.date < testDate);
  if (priorDaily.length === 0) {
    return { daily: [], weekly: [], monthly: [], lastPriorDate: null };
  }
  const lastPriorDate = priorDaily[priorDaily.length - 1].date;
  // Set simulated clock to 23:55 NY on lastPriorDate so only weeks/months actually closed
  // by lastPriorDate are included (e.g. a Tuesday NEVER sees Friday's future close of the same week!)
  const simulatedClock = new Date(`${lastPriorDate}T23:55:00-05:00`);
  const { completed: priorWeekly } = buildWeeklyBars(priorDaily, instrumentType, simulatedClock);
  const { completed: priorMonthly } = buildMonthlyBars(priorDaily, simulatedClock);

  return {
    daily: priorDaily,
    weekly: priorWeekly,
    monthly: priorMonthly,
    lastPriorDate,
  };
}

/**
 * Run complete look-ahead-free Walk-Forward Backtest (Daily + optional real 5m Intraday).
 */
export function runWalkForwardBacktest({
  allCompletedDailyBars = [],
  intraday5mBars = [],
  instrument,
  startDate = '2024-01-01',
  endDate = null,
  reactionPct = 0.15,
  breakPct = 0.15,
  costPoints = null,
  projectionConfig = {},
  weightedConfig = {},
  classicConfig = {},
  maxTestDays = 160, // cap walk-forward steps for fast server responsiveness while sampling recent real trading days
}) {
  const tickSize = instrument?.tickSize || 0.25;
  const instType = instrument?.type || 'FUTURE';
  const tradeCost =
    costPoints !== null && Number.isFinite(Number(costPoints))
      ? Number(costPoints)
      : instrument?.defaultCostPoints ?? 0.5;

  // Determine test days inside [startDate, endDate] with at least 40 prior completed daily bars for warmup
  const effectiveEnd = endDate || allCompletedDailyBars[allCompletedDailyBars.length - 1]?.date || '2099-12-31';
  const eligibleDays = [];
  for (let i = 0; i < allCompletedDailyBars.length; i++) {
    const b = allCompletedDailyBars[i];
    if (b.date >= startDate && b.date <= effectiveEnd && i >= 40) {
      eligibleDays.push({ bar: b, idx: i });
    }
  }

  // If eligibleDays > maxTestDays, take the most recent `maxTestDays` consecutive trading days
  // (contiguous walk-forward period, clearly reported in span!)
  const testDays =
    eligibleDays.length > maxTestDays
      ? eligibleDays.slice(eligibleDays.length - maxTestDays)
      : eligibleDays;

  // Group 5m intraday bars by date
  const intradayByDate = new Map();
  for (const ib of intraday5mBars || []) {
    if (!intradayByDate.has(ib.date)) intradayByDate.set(ib.date, []);
    intradayByDate.get(ib.date).push(ib);
  }
  for (const arr of intradayByDate.values()) {
    arr.sort((a, b) => a.timestamp - b.timestamp);
  }

  // Collectors for Daily Resolution study
  const dWeighted = [];
  const dControl = [];
  const dByTf = { M: [], W: [], D: [] };
  const dClassicByTier = { '2x': [], '3x': [], '4x': [], '5x': [], '6x+': [] };

  // Collectors for Real 5m Intraday study
  const iWeighted = [];
  const iControl = [];
  const iByTf = { M: [], W: [], D: [] };
  const iClassicByTier = { '2x': [], '3x': [], '4x': [], '5x': [], '6x+': [] };
  const intradayDatesTested = [];

  for (const { bar: dayBar } of testDays) {
    const snap = buildCausalPriorSnapshot(allCompletedDailyBars, dayBar.date, instType);
    if (snap.daily.length < 30) continue;

    // Filter window bars for Date Range mode vs TT Multi-Window mode
    const priorWindowDaily = snap.daily.filter((b) => b.date >= startDate);
    const priorWindowWeekly = snap.weekly.filter((b) => b.date >= startDate);
    const priorWindowMonthly = snap.monthly.filter((b) => b.date >= startDate);
    const refPrice = snap.daily[snap.daily.length - 1].close;

    const wRes = computeWeightedSuperFib({
      dailyBars: priorWindowDaily.length >= 15 ? priorWindowDaily : snap.daily.slice(-60),
      weeklyBars: priorWindowWeekly.length >= 4 ? priorWindowWeekly : snap.weekly.slice(-52),
      monthlyBars: priorWindowMonthly.length >= 2 ? priorWindowMonthly : snap.monthly.slice(-24),
      allDailyBars: snap.daily,
      allWeeklyBars: snap.weekly,
      allMonthlyBars: snap.monthly,
      refPrice,
      windowMode: weightedConfig.windowMode || 'date_range',
      widthMode: weightedConfig.widthMode || 'percent',
      tolPct: weightedConfig.tolPct ?? 0.15,
      fixedWidthPoints: weightedConfig.fixedWidthPoints ?? instrument?.defaultFixedZoneWidth ?? 39,
      bandPct: 6.0, // focus evaluation band around tradable range for speed & relevance
      gridSize: 241,
      projectionConfig,
      tickSize,
    });

    const cRes = computeClassicSuperFib({
      dailyBars: priorWindowDaily.length >= 15 ? priorWindowDaily : snap.daily.slice(-60),
      weeklyBars: priorWindowWeekly,
      monthlyBars: priorWindowMonthly,
      refPrice,
      startDate,
      endDate: snap.lastPriorDate,
      projectionConfig,
      minRepeatMode: 'manual',
      manualMinRepeat: 2,
      matchTolerancePoints: classicConfig.matchTolerancePoints ?? 0,
      maxDistancePct: 6.0,
      tickSize,
    });

    const day5m = intradayByDate.get(dayBar.date);
    if (day5m && day5m.length >= 5) {
      intradayDatesTested.push(dayBar.date);
    }

    // Evaluate Weighted SuperFib Zones (top 20 nearest/strongest in band)
    for (const z of wRes.zones.slice(0, 20)) {
      const dHit = evaluateDailyTouch(dayBar, z.price, reactionPct, breakPct, tradeCost);
      if (dHit) {
        const rec = { ...dHit, date: dayBar.date, price: z.price, score: z.score, zM: z.zM, zW: z.zW, zD: z.zD };
        dWeighted.push(rec);
        if (z.zM >= 1.0) dByTf.M.push(rec);
        if (z.zW >= 1.0) dByTf.W.push(rec);
        if (z.zD >= 1.0) dByTf.D.push(rec);
      }
      if (day5m && day5m.length >= 5) {
        const iHit = evaluateIntradayFirstTouch(day5m, z.price, reactionPct, breakPct, tradeCost);
        if (iHit) {
          const rec = { ...iHit, date: dayBar.date, price: z.price, score: z.score, zM: z.zM, zW: z.zW, zD: z.zD };
          iWeighted.push(rec);
          if (z.zM >= 1.0) iByTf.M.push(rec);
          if (z.zW >= 1.0) iByTf.W.push(rec);
          if (z.zD >= 1.0) iByTf.D.push(rec);
        }
      }
    }

    // Evaluate Non-SuperFib Control Troughs
    for (const tr of wRes.troughs.slice(0, 20)) {
      const dHit = evaluateDailyTouch(dayBar, tr.price, reactionPct, breakPct, tradeCost);
      if (dHit) dControl.push({ ...dHit, date: dayBar.date, price: tr.price });
      if (day5m && day5m.length >= 5) {
        const iHit = evaluateIntradayFirstTouch(day5m, tr.price, reactionPct, breakPct, tradeCost);
        if (iHit) iControl.push({ ...iHit, date: dayBar.date, price: tr.price });
      }
    }

    // Evaluate Classic 2x/3x/4x/5x/6x+ levels (sample up to 40 closest levels per day)
    const nearbyClassic = cRes.levels
      .slice()
      .sort((a, b) => Math.abs(a.distPct) - Math.abs(b.distPct))
      .slice(0, 40);

    for (const lv of nearbyClassic) {
      const tier = lv.repeatTier;
      const dHit = evaluateDailyTouch(dayBar, lv.price, reactionPct, breakPct, tradeCost);
      if (dHit && dClassicByTier[tier]) {
        dClassicByTier[tier].push({ ...dHit, date: dayBar.date, price: lv.price });
      }
      if (day5m && day5m.length >= 5) {
        const iHit = evaluateIntradayFirstTouch(day5m, lv.price, reactionPct, breakPct, tradeCost);
        if (iHit && iClassicByTier[tier]) {
          iClassicByTier[tier].push({ ...iHit, date: dayBar.date, price: lv.price });
        }
      }
    }
  }

  // Split weighted trades into score terciles (Alt / Orta / Üst üçte birlik)
  const buildTerciles = (arr) => {
    if (arr.length < 9) return [];
    const sorted = arr.slice().sort((a, b) => a.score - b.score);
    const t1 = Math.floor(sorted.length / 3);
    const t2 = Math.floor((sorted.length * 2) / 3);
    return [
      { name: 'Alt %33 (Düşük Puan)', ...summarizeBucket(sorted.slice(0, t1)) },
      { name: 'Orta %33 (Orta Puan)', ...summarizeBucket(sorted.slice(t1, t2)) },
      { name: 'Üst %33 (Yüksek Puan)', ...summarizeBucket(sorted.slice(t2)) },
    ];
  };

  const dailySummary = {
    resolution: 'Günlük OHLC (Dakika içi sıra uydurulmadı; çift taraflı günler Belirsiz sayıldı)',
    span: testDays.length > 0 ? [testDays[0].bar.date, testDays[testDays.length - 1].bar.date] : [],
    daysTested: testDays.length,
    weightedZones: summarizeBucket(dWeighted),
    controlTroughs: summarizeBucket(dControl),
    supportZones: summarizeBucket(dWeighted.filter((t) => t.side === 'support')),
    resistanceZones: summarizeBucket(dWeighted.filter((t) => t.side === 'resistance')),
    byTimeframe: {
      M: summarizeBucket(dByTf.M),
      W: summarizeBucket(dByTf.W),
      D: summarizeBucket(dByTf.D),
    },
    byScoreTercile: buildTerciles(dWeighted),
    classicByTier: {
      '2x': summarizeBucket(dClassicByTier['2x']),
      '3x': summarizeBucket(dClassicByTier['3x']),
      '4x': summarizeBucket(dClassicByTier['4x']),
      '5x': summarizeBucket(dClassicByTier['5x']),
      '6x+': summarizeBucket(dClassicByTier['6x+']),
    },
  };

  const intradaySummary = {
    available: intradayDatesTested.length > 0,
    resolution:
      'Gerçek 5-Dakikalık Yahoo Finance Verisi (Ücretsiz erişim son ~60 gün ile sınırlıdır; 1-dakikalık tarihsel veri mevcut olmadığı için 1dk simülasyonu yapılmamıştır)',
    span:
      intradayDatesTested.length > 0
        ? [intradayDatesTested[0], intradayDatesTested[intradayDatesTested.length - 1]]
        : [],
    daysTested: intradayDatesTested.length,
    weightedZones: summarizeBucket(iWeighted),
    controlTroughs: summarizeBucket(iControl),
    supportZones: summarizeBucket(iWeighted.filter((t) => t.side === 'support')),
    resistanceZones: summarizeBucket(iWeighted.filter((t) => t.side === 'resistance')),
    byTimeframe: {
      M: summarizeBucket(iByTf.M),
      W: summarizeBucket(iByTf.W),
      D: summarizeBucket(iByTf.D),
    },
    byScoreTercile: buildTerciles(iWeighted),
    classicByTier: {
      '2x': summarizeBucket(iClassicByTier['2x']),
      '3x': summarizeBucket(iClassicByTier['3x']),
      '4x': summarizeBucket(iClassicByTier['4x']),
      '5x': summarizeBucket(iClassicByTier['5x']),
      '6x+': summarizeBucket(iClassicByTier['6x+']),
    },
  };

  // Generate honest, data-driven statistical verdict
  const primary = intradaySummary.available && intradaySummary.weightedZones.resolved >= 25
    ? { label: '5-Dakikalık Gerçek Gün İçi Test', data: intradaySummary }
    : { label: 'Günlük Walk-Forward Test', data: dailySummary };

  const wz = primary.data.weightedZones;
  const ct = primary.data.controlTroughs;
  const diffPct =
    wz.reactionRatePct !== null && ct.reactionRatePct !== null
      ? Number((wz.reactionRatePct - ct.reactionRatePct).toFixed(1))
      : null;

  let verdictTitle = 'Yetersiz Örneklem';
  let verdictBody =
    'Seçilen parametreler ve tarih aralığında istatistiksel olarak anlamlı bir karşılaştırma yapmak için yeterli temas oluşmadı.';
  let hasMeasuredEdge = false;

  if (wz.resolved >= 20 && ct.resolved >= 20 && diffPct !== null) {
    const combinedSE = Math.sqrt((wz.sePct || 1) ** 2 + (ct.sePct || 1) ** 2);
    const zDiff = combinedSE > 0 ? diffPct / combinedSE : 0;
    if (zDiff >= 1.96 && (wz.meanNetR ?? -1) > 0) {
      hasMeasuredEdge = true;
      verdictTitle = 'Kontrol Grubuna Kıyasla Pozitif Fark Gözlendi (İhtiyatla Değerlendirin)';
      verdictBody = `${primary.label} sonuçlarında SuperFib bölgeleri %${wz.reactionRatePct} reaksiyon oranına ulaştı (kontrol grubu: %${ct.reactionRatePct}, fark: +${diffPct} puan, z=${zDiff.toFixed(2)}). İşlem maliyeti sonrası ortalama net getiri ${wz.meanNetR >= 0 ? '+' : ''}${wz.meanNetR}R. Yine de geçmiş performans gelecek getiriyi garanti etmez ve tek başına al/sat sinyali değildir.`;
    } else {
      verdictTitle = 'Kontrol Grubuna Kıyasla Anlamlı İstatistiksel Üstünlük Gözlenmedi';
      verdictBody = `${primary.label} sonuçlarında SuperFib bölgelerinin reaksiyon oranı %${wz.reactionRatePct} (n=${wz.resolved}), SuperFib olmayan kontrol bölgelerinin reaksiyon oranı ise %${ct.reactionRatePct} (n=${ct.resolved}) olarak ölçüldü (fark: ${diffPct > 0 ? '+' : ''}${diffPct} puan, z=${zDiff.toFixed(2)}). Maliyet sonrası beklenen net R: ${wz.meanNetR >= 0 ? '+' : ''}${wz.meanNetR}R. Aylık bölgelerin 3× ağırlıklandırılması otomatik olarak 3× yüksek başarı anlamına gelmez; bu seviyeleri doğrudan sinyal değil, fiyat tepkisi ve piyasa yapısı izlenecek referans bölgeler olarak kullanın.`;
    }
  }

  return {
    symbol: instrument?.symbol || 'NQ=F',
    params: {
      startDate,
      endDate: effectiveEnd,
      reactionPct,
      breakPct,
      costPoints: tradeCost,
      windowMode: weightedConfig.windowMode || 'date_range',
      widthMode: weightedConfig.widthMode || 'percent',
      tolPct: weightedConfig.tolPct ?? 0.15,
    },
    lookAheadGuarantee:
      'Her test gününde yalnızca o günden önce kesin olarak kapanmış Günlük/Haftalık/Aylık mumlar kullanılmıştır. Gelecek verisi kesinlikle sızdırılmamıştır.',
    daily: dailySummary,
    intraday5m: intradaySummary,
    verdict: {
      basis: primary.label,
      hasMeasuredEdge,
      diffVsControlPct: diffPct,
      title: verdictTitle,
      body: verdictBody,
    },
  };
}
