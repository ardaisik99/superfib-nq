/**
 * Mode B — Weighted SuperFib Zones (Verified from https://nq-superfib-levels.vercel.app/).
 *
 * Verified algorithm from TT's live Vercel reference page:
 * 1. Each completed Daily, Weekly, and Monthly bar projects SuperFib levels.
 * 2. Windowing modes:
 *    - 'date_range': uses all completed bars inside [startDate, endDate] (recency weight = 1).
 *    - 'tt_multi_window': exact TT Vercel window stacking:
 *        Daily  : last 30 / 60 / 90 bars (bars in <=30 get 3x, 31..60 get 2x, 61..90 get 1x)
 *        Weekly : last 52 / 104 / 156 bars (1/2/3 years -> weights 3/2/1)
 *        Monthly: last 48 / 60 / 72 bars (4/5/6 years -> weights 3/2/1)
 * 3. Zone width modes:
 *    - 'percent' (Verified TT Vercel default): total width = tolPct% (0.15% -> ±0.075% radius)
 *      At NQ = 25,933.75, 0.15% = 38.90 ≈ 39 points (exact match to TT screenshot!).
 *    - 'fixed': constant point width (e.g., 39 pts -> ±19.5 pts radius).
 * 4. Across a 501-point grid spanning refPrice * (1 ± bandPct/100):
 *    - Separately for D, W, M, compute triangular kernel density within radius:
 *        kernel(d) = max(0, 1 - |p - projPrice| / halfWidth) * recencyWeight
 *    - Normalize each timeframe independently across the grid via Z-score:
 *        z_T(p) = (density_T(p) - mean_T) / std_T
 *    - Combine with verified 1 / 2 / 3 weights:
 *        Score(p) = 3 * max(z_M(p), 0) + 2 * max(z_W(p), 0) + 1 * max(z_D(p), 0)
 * 5. Extract local peaks separated by at least minSeparation (2 * tolPct = 0.30% in percent mode,
 *    or 1.5 * fixedWidth in fixed mode).
 * 6. For each zone, strictly count INDEPENDENT source candles (deduplicated by barId) per TF,
 *    total projections per TF, z-scores, weighted component contributions, dominant TF,
 *    and explicit confluence combinations (D+W, D+M, W+M, D+W+M).
 */

import { projectBarLevels, roundPrice } from './projections.js';

export const TIMEFRAME_WEIGHTS = { D: 1, W: 2, M: 3 };

/**
 * Apply TT Vercel (`nq-superfib-levels.vercel.app`) exact calendar-day multi-window
 * recency stacking (3x / 2x / 1x):
 *   - Daily  : last 30 / 60 / 90 calendar days
 *   - Weekly : last 1 / 2 / 3 years (365 / 730 / 1095 days)
 *   - Monthly: last 4 / 5 / 6 years (1461 / 1826 / 2192 days)
 */
export function applyMultiWindowWeights(bars, days1, days2, days3, asOfDate = null) {
  if (!bars || bars.length === 0) return [];
  const lastBar = bars[bars.length - 1];
  const anchorStr = asOfDate || lastBar.endDate || lastBar.date;
  const anchorMs = anchorStr ? Date.parse(`${anchorStr}T23:59:59Z`) : NaN;
  const DAY_MS = 86400000;

  if (Number.isFinite(anchorMs)) {
    const result = [];
    for (const b of bars) {
      const bStr = b.endDate || b.date;
      const bMs = bStr ? Date.parse(`${bStr}T12:00:00Z`) : NaN;
      if (!Number.isFinite(bMs)) continue;
      const ageDays = Math.max(0, (anchorMs - bMs) / DAY_MS);
      if (ageDays <= days3) {
        let recencyWeight = 1;
        if (ageDays <= days1) recencyWeight = 3;
        else if (ageDays <= days2) recencyWeight = 2;
        result.push({ ...b, recencyWeight });
      }
    }
    return result;
  }

  // Fallback for synthetic bars without ISO dates
  const n = bars.length;
  const start = Math.max(0, n - days3);
  const result = [];
  for (let i = start; i < n; i++) {
    const ageFromEnd = n - 1 - i;
    let recencyWeight = 1;
    if (ageFromEnd < days1) recencyWeight = 3;
    else if (ageFromEnd < days2) recencyWeight = 2;
    result.push({ ...bars[i], recencyWeight });
  }
  return result;
}

/**
 * Compute mean and population standard deviation of a numeric array.
 */
export function meanAndStd(arr) {
  const n = arr.length;
  if (n === 0) return { mean: 0, std: 0 };
  let sum = 0;
  for (let i = 0; i < n; i++) sum += arr[i];
  const mean = sum / n;
  let sq = 0;
  for (let i = 0; i < n; i++) {
    const d = arr[i] - mean;
    sq += d * d;
  }
  return { mean, std: Math.sqrt(sq / n) };
}

/**
 * Classify timeframe overlap (both by strong Z >= 1.0 active chips and by actual presence).
 */
export function classifyWeightedConfluence(hasD, hasW, hasM) {
  if (hasD && hasW && hasM) return 'D+W+M';
  if (hasW && hasM) return 'W+M';
  if (hasD && hasM) return 'D+M';
  if (hasD && hasW) return 'D+W';
  if (hasM) return 'M';
  if (hasW) return 'W';
  if (hasD) return 'D';
  return 'NONE';
}

/**
 * Compute Mode B (Weighted SuperFib Zones) + stacked density profile + trough controls.
 */
export function computeWeightedSuperFib({
  dailyBars = [],
  weeklyBars = [],
  monthlyBars = [],
  allDailyBars = null, // optional full history for tt_multi_window mode
  allWeeklyBars = null,
  allMonthlyBars = null,
  refPrice,
  gridAnchorPrice = null, // completed daily close (stable grid matching TT Vercel, zero intraday jitter)
  asOfDate = null,
  windowMode = 'tt_multi_window', // 'tt_multi_window' (TT Vercel default) | 'date_range'
  widthMode = 'percent', // 'percent' | 'fixed'
  tolPct = 0.15, // TT Vercel verified: ±0.15% triangular kernel radius, 0.15% (~39 pts) zone width
  fixedWidthPoints = 39, // total zone width in points if widthMode === 'fixed'
  bandPct = 10.0, // ±10% band around anchor price (TT Vercel verified)
  gridSize = 501,
  weights = TIMEFRAME_WEIGHTS,
  projectionConfig = {},
  tickSize = 0.25,
  minScore = 0.2,
}) {
  if (!Number.isFinite(refPrice) || refPrice <= 0) {
    return {
      mode: 'weighted',
      zones: [],
      troughs: [],
      profile: { px: [], M: [], W: [], D: [], total: [] },
      barsUsed: { D: 0, W: 0, M: 0 },
      projectionsInBand: { D: 0, W: 0, M: 0 },
    };
  }

  const dSrc =
    windowMode === 'tt_multi_window'
      ? applyMultiWindowWeights(allDailyBars || dailyBars, 30, 60, 90, asOfDate)
      : dailyBars.map((b) => ({ ...b, recencyWeight: 1 }));
  const wSrc =
    windowMode === 'tt_multi_window'
      ? applyMultiWindowWeights(allWeeklyBars || weeklyBars, 365, 730, 1095, asOfDate)
      : weeklyBars.map((b) => ({ ...b, recencyWeight: 1 }));
  const mSrc =
    windowMode === 'tt_multi_window'
      ? applyMultiWindowWeights(allMonthlyBars || monthlyBars, 4 * 365.25, 5 * 365.25, 6 * 365.25, asOfDate)
      : monthlyBars.map((b) => ({ ...b, recencyWeight: 1 }));

  const anchor = Number.isFinite(gridAnchorPrice) && gridAnchorPrice > 0 ? gridAnchorPrice : refPrice;
  const lo = anchor * (1 - bandPct / 100);
  const hi = anchor * (1 + bandPct / 100);
  const step = (hi - lo) / (gridSize - 1);

  const pxGrid = new Float64Array(gridSize);
  for (let i = 0; i < gridSize; i++) {
    pxGrid[i] = lo + i * step;
  }

  // Verified from nq-superfib-levels.vercel.app:
  // - Triangular kernel measures projections within ±tolPct% (±0.15% -> ~±39 pts at NQ 26,000)
  // - Displayed zone band width is tolPct% total (±0.075% -> ~39 pts wide at NQ 26,000)
  const getKernelRadius = (price) =>
    widthMode === 'fixed' ? Math.max(tickSize * 2, fixedWidthPoints) : (price * tolPct) / 100;
  const getHalfWidth = (price) =>
    widthMode === 'fixed' ? Math.max(tickSize, fixedWidthPoints / 2) : (price * tolPct) / 200;

  const pad = getKernelRadius(hi);
  const projCfg = { ...projectionConfig, tickSize };

  // Collect projections inside [lo, hi] separately per TF (exact match to TT Vercel band filtering)
  const projsByTf = { D: [], W: [], M: [] };
  const collect = (bars, tfKey) => {
    const out = projsByTf[tfKey];
    for (const bar of bars) {
      const levels = projectBarLevels(bar, projCfg);
      for (const lv of levels) {
        if (lv.rawPrice >= lo - pad && lv.rawPrice <= hi + pad) {
          out.push(lv);
        }
      }
    }
    out.sort((a, b) => a.rawPrice - b.rawPrice);
  };

  collect(dSrc, 'D');
  collect(wSrc, 'W');
  collect(mSrc, 'M');

  // Compute triangular kernel density on grid per timeframe using binary search bounds
  const density = {
    D: new Float64Array(gridSize),
    W: new Float64Array(gridSize),
    M: new Float64Array(gridSize),
  };

  const lowerBound = (arr, target) => {
    let l = 0;
    let r = arr.length;
    while (l < r) {
      const m = (l + r) >>> 1;
      if (arr[m].rawPrice < target) l = m + 1;
      else r = m;
    }
    return l;
  };

  for (const tf of ['D', 'W', 'M']) {
    const arr = projsByTf[tf];
    const dens = density[tf];
    if (arr.length === 0) continue;
    for (let i = 0; i < gridSize; i++) {
      const p = pxGrid[i];
      const kr = getKernelRadius(p);
      let idx = lowerBound(arr, p - kr);
      let acc = 0;
      while (idx < arr.length) {
        const d = Math.abs(arr[idx].rawPrice - p);
        if (arr[idx].rawPrice > p + kr) break;
        const w = 1 - d / kr;
        if (w > 0) acc += w * (arr[idx].recencyWeight || 1);
        idx++;
      }
      dens[i] = acc;
    }
  }

  // Z-score normalize each timeframe across the band independently
  const stats = {
    D: meanAndStd(density.D),
    W: meanAndStd(density.W),
    M: meanAndStd(density.M),
  };

  const zArr = {
    D: new Float64Array(gridSize),
    W: new Float64Array(gridSize),
    M: new Float64Array(gridSize),
  };
  const partM = new Float64Array(gridSize);
  const partW = new Float64Array(gridSize);
  const partD = new Float64Array(gridSize);
  const totalScore = new Float64Array(gridSize);

  const wM = weights.M ?? 3;
  const wW = weights.W ?? 2;
  const wD = weights.D ?? 1;

  for (let i = 0; i < gridSize; i++) {
    for (const tf of ['D', 'W', 'M']) {
      zArr[tf][i] = stats[tf].std > 1e-9 ? (density[tf][i] - stats[tf].mean) / stats[tf].std : 0;
    }
    partM[i] = wM * Math.max(zArr.M[i], 0);
    partW[i] = wW * Math.max(zArr.W[i], 0);
    partD[i] = wD * Math.max(zArr.D[i], 0);
    totalScore[i] = partM[i] + partW[i] + partD[i];
  }

  // Find local maxima (peaks) with greedy non-maximum suppression by minSeparation
  const candidates = [];
  for (let i = 1; i < gridSize - 1; i++) {
    if (
      totalScore[i] >= minScore &&
      totalScore[i] >= totalScore[i - 1] &&
      totalScore[i] >= totalScore[i + 1]
    ) {
      candidates.push(i);
    }
  }
  candidates.sort((a, b) => totalScore[b] - totalScore[a]);

  const minSepAt = (price) =>
    widthMode === 'fixed'
      ? Math.max(fixedWidthPoints * 1.5, tickSize * 4)
      : (price * (tolPct * 2)) / 100; // 0.30% when tolPct = 0.15%

  const selectedIndices = [];
  for (const idx of candidates) {
    const p = pxGrid[idx];
    const sep = minSepAt(p);
    if (selectedIndices.every((sIdx) => Math.abs(pxGrid[sIdx] - p) >= sep)) {
      selectedIndices.push(idx);
    }
  }

  // Build full zone metadata + source bar provenance for every peak
  const zones = selectedIndices.map((idx, rankIdx) => {
    const rawCenter = pxGrid[idx];
    const center = roundPrice(rawCenter, tickSize, projCfg.roundingMode || 'tick');
    const hw = getHalfWidth(center);
    const zoneLow = Number((center - hw).toFixed(4));
    const zoneHigh = Number((center + hw).toFixed(4));

    const uniqueBars = { D: new Set(), W: new Set(), M: new Set() };
    const totalProjs = { D: 0, W: 0, M: 0 };
    const sources = [];

    for (const tf of ['M', 'W', 'D']) {
      const arr = projsByTf[tf];
      let j = lowerBound(arr, center - hw);
      while (j < arr.length && arr[j].rawPrice <= center + hw) {
        const item = arr[j];
        uniqueBars[tf].add(item.barId);
        totalProjs[tf]++;
        const delta = item.rawPrice - center;
        sources.push({
          barId: item.barId,
          barDate: item.barDate,
          barLabel: item.barLabel,
          timeframe: tf,
          high: item.high,
          low: item.low,
          range: item.range,
          k: item.k,
          direction: item.direction,
          ratioLabel: item.ratioLabel,
          rawPrice: item.rawPrice,
          roundedPrice: item.roundedPrice,
          distFromCenter: Number(delta.toFixed(4)),
          distFromCenterPct: Number(((delta / center) * 100).toFixed(4)),
          recencyWeight: item.recencyWeight || 1,
        });
        j++;
      }
    }

    sources.sort((a, b) => Math.abs(a.distFromCenter) - Math.abs(b.distFromCenter));

    const zM = Number(zArr.M[idx].toFixed(2));
    const zW = Number(zArr.W[idx].toFixed(2));
    const zD = Number(zArr.D[idx].toFixed(2));
    const parts = {
      M: Number(partM[idx].toFixed(2)),
      W: Number(partW[idx].toFixed(2)),
      D: Number(partD[idx].toFixed(2)),
    };
    const score = Number(totalScore[idx].toFixed(2));

    const dominantTf = ['M', 'W', 'D'].sort((a, b) => parts[b] - parts[a])[0];
    // TT Vercel filled chips: z >= 1.0 (well above that timeframe's average)
    const activeD = zD >= 1.0;
    const activeW = zW >= 1.0;
    const activeM = zM >= 1.0;

    // Also track presence-based confluence AND excess-based confluence
    const activeConfluence = classifyWeightedConfluence(activeD, activeW, activeM);
    const presenceConfluence = classifyWeightedConfluence(
      uniqueBars.D.size > 0,
      uniqueBars.W.size > 0,
      uniqueBars.M.size > 0
    );

    const distPts = center - refPrice;
    const distPct = (distPts / refPrice) * 100;

    return {
      id: `weighted-${center.toFixed(4)}`,
      mode: 'weighted',
      rank: rankIdx + 1,
      price: center,
      zoneLow,
      zoneHigh,
      widthPoints: Number((hw * 2).toFixed(2)),
      widthPct: Number((((hw * 2) / center) * 100).toFixed(3)),
      score,
      zM,
      zW,
      zD,
      parts,
      dominantTf,
      activeChips: { M: activeM, W: activeW, D: activeD },
      confluenceType: activeConfluence,
      presenceConfluence,
      nM: uniqueBars.M.size,
      nW: uniqueBars.W.size,
      nD: uniqueBars.D.size,
      totalM: totalProjs.M,
      totalW: totalProjs.W,
      totalD: totalProjs.D,
      totalProjections: totalProjs.M + totalProjs.W + totalProjs.D,
      side: center >= refPrice ? 'resistance' : 'support',
      distPoints: Number(distPts.toFixed(2)),
      distPct: Number(distPct.toFixed(2)),
      sources,
    };
  });

  // Extract non-SuperFib control troughs (lowest score midpoint between consecutive price-sorted peaks)
  const byPrice = zones.slice().sort((a, b) => a.price - b.price);
  const troughs = [];
  for (let k = 0; k < byPrice.length - 1; k++) {
    const pA = byPrice[k].price;
    const pB = byPrice[k + 1].price;
    const iA = Math.max(0, Math.round((pA - lo) / step));
    const iB = Math.min(gridSize - 1, Math.round((pB - lo) / step));
    if (iB - iA < 3) continue;
    let bestIdx = Math.floor((iA + iB) / 2);
    let bestScore = Infinity;
    for (let j = iA + 1; j < iB; j++) {
      if (totalScore[j] < bestScore) {
        bestScore = totalScore[j];
        bestIdx = j;
      }
    }
    const tp = roundPrice(pxGrid[bestIdx], tickSize, projCfg.roundingMode || 'tick');
    troughs.push({
      price: tp,
      score: Number(bestScore.toFixed(2)),
      side: tp >= refPrice ? 'resistance' : 'support',
      distPct: Number((((tp - refPrice) / refPrice) * 100).toFixed(2)),
    });
  }

  return {
    mode: 'weighted',
    windowMode,
    widthMode,
    tolPct,
    fixedWidthPoints,
    effectiveWidthAtRef: Number((getHalfWidth(refPrice) * 2).toFixed(2)),
    bandPct,
    weights: { D: wD, W: wW, M: wM },
    barsUsed: { D: dSrc.length, W: wSrc.length, M: mSrc.length },
    projectionsInBand: {
      D: projsByTf.D.length,
      W: projsByTf.W.length,
      M: projsByTf.M.length,
    },
    normalizationStats: {
      D: { mean: Number(stats.D.mean.toFixed(4)), std: Number(stats.D.std.toFixed(4)) },
      W: { mean: Number(stats.W.mean.toFixed(4)), std: Number(stats.W.std.toFixed(4)) },
      M: { mean: Number(stats.M.mean.toFixed(4)), std: Number(stats.M.std.toFixed(4)) },
    },
    profile: {
      px: Array.from(pxGrid, (v) => Number(v.toFixed(2))),
      M: Array.from(partM, (v) => Number(v.toFixed(3))),
      W: Array.from(partW, (v) => Number(v.toFixed(3))),
      D: Array.from(partD, (v) => Number(v.toFixed(3))),
      total: Array.from(totalScore, (v) => Number(v.toFixed(3))),
    },
    zones,
    troughs,
  };
}
