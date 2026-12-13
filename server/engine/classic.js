/**
 * Mode A — Classic SuperFib (Turkish Trader's original Excel / AI video method).
 *
 * Rules:
 * - Projects every completed bar's SuperFib levels across selected timeframes.
 * - Matches levels at identical tick-rounded price (or explicit narrow precision tolerance).
 *   NEVER merges wide arbitrary bands and labels them classic 2x/3x.
 * - Deduplicates source candles by (timeframe, barId) when counting independent repeats.
 * - Implements TT's AI SuperFib 3-month duration rule:
 *     analysis span > 90 calendar days  -> minimum 3x
 *     analysis span <= 90 calendar days -> minimum 2x
 *   User can override minimum repeat count manually.
 */

import { projectBarLevels, roundPrice } from './projections.js';

export function computeDateSpanDays(startDate, endDate) {
  if (!startDate || !endDate) return 365;
  const a = new Date(`${startDate}T00:00:00Z`);
  const b = new Date(`${endDate}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86400000));
}

export function getAutoMinRepeat(startDate, endDate) {
  const days = computeDateSpanDays(startDate, endDate);
  return days > 90 ? 3 : 2;
}

export function classifyConfluence(nD, nW, nM) {
  const hasD = nD > 0;
  const hasW = nW > 0;
  const hasM = nM > 0;
  if (hasD && hasW && hasM) return 'D+W+M';
  if (hasW && hasM) return 'W+M';
  if (hasD && hasM) return 'D+M';
  if (hasD && hasW) return 'D+W';
  if (hasM) return 'M';
  if (hasW) return 'W';
  if (hasD) return 'D';
  return 'NONE';
}

export function repeatTierLabel(count) {
  if (count >= 6) return '6x+';
  return `${count}x`;
}

/**
 * Compute Mode A (Classic SuperFib) repeated price levels.
 */
export function computeClassicSuperFib({
  dailyBars = [],
  weeklyBars = [],
  monthlyBars = [],
  refPrice,
  startDate,
  endDate,
  projectionConfig = {},
  includeTimeframes = { D: true, W: true, M: true },
  minRepeatMode = 'auto', // 'auto' | 'manual'
  manualMinRepeat = 2,
  matchTolerancePoints = 0, // 0 = exact rounded price match; narrow override e.g. 0.25 or 0.50
  maxDistancePct = 15, // filter out levels absurdly far from refPrice
  tickSize = 0.25,
}) {
  const spanDays = computeDateSpanDays(startDate, endDate);
  const autoMinRepeat = spanDays > 90 ? 3 : 2;
  const effectiveMinRepeat =
    minRepeatMode === 'manual' ? Math.max(2, Number(manualMinRepeat) || 2) : autoMinRepeat;

  const projCfg = { ...projectionConfig, tickSize };

  // Keep price range slightly wider than display band during collection
  const bandMin = refPrice > 0 ? refPrice * (1 - (maxDistancePct + 2) / 100) : -Infinity;
  const bandMax = refPrice > 0 ? refPrice * (1 + (maxDistancePct + 2) / 100) : Infinity;

  const allProjs = [];
  const collect = (bars) => {
    for (const bar of bars) {
      const levels = projectBarLevels(bar, projCfg);
      for (const lv of levels) {
        if (lv.roundedPrice >= bandMin && lv.roundedPrice <= bandMax) {
          allProjs.push(lv);
        }
      }
    }
  };

  if (includeTimeframes.D) collect(dailyBars);
  if (includeTimeframes.W) collect(weeklyBars);
  if (includeTimeframes.M) collect(monthlyBars);

  const tol = Math.max(0, Number(matchTolerancePoints) || 0);
  const clusters = [];

  if (tol === 0) {
    // Exact price match on roundedPrice
    const map = new Map();
    for (const p of allProjs) {
      const key = p.roundedPrice.toFixed(4);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(p);
    }
    for (const items of map.values()) {
      clusters.push({ centerPrice: items[0].roundedPrice, items });
    }
  } else {
    // Strict narrow clustering (only merges points within `tol` of the cluster anchor, never chaining wide bands!)
    allProjs.sort((a, b) => a.roundedPrice - b.roundedPrice);
    let i = 0;
    while (i < allProjs.length) {
      const anchor = allProjs[i].roundedPrice;
      const items = [allProjs[i]];
      let j = i + 1;
      while (j < allProjs.length && allProjs[j].roundedPrice - anchor <= tol + 1e-9) {
        items.push(allProjs[j]);
        j++;
      }
      const meanPx = items.reduce((s, x) => s + x.rawPrice, 0) / items.length;
      const centerPrice = roundPrice(meanPx, tickSize, projCfg.roundingMode || 'tick');
      clusters.push({ centerPrice, items });
      i = j;
    }
  }

  const levels = [];
  for (const cl of clusters) {
    const center = cl.centerPrice;
    const distPts = refPrice > 0 ? center - refPrice : 0;
    const distPct = refPrice > 0 ? (distPts / refPrice) * 100 : 0;
    if (Math.abs(distPct) > maxDistancePct) continue;

    // Count independent source candles per timeframe (strict deduplication by tf + barId)
    const uniqueAll = new Set();
    const uniqueD = new Set();
    const uniqueW = new Set();
    const uniqueM = new Set();
    let totalD = 0;
    let totalW = 0;
    let totalM = 0;

    const sources = cl.items
      .map((item) => {
        const uid = `${item.timeframe}:${item.barId}`;
        uniqueAll.add(uid);
        if (item.timeframe === 'D') {
          uniqueD.add(item.barId);
          totalD++;
        } else if (item.timeframe === 'W') {
          uniqueW.add(item.barId);
          totalW++;
        } else if (item.timeframe === 'M') {
          uniqueM.add(item.barId);
          totalM++;
        }
        const delta = item.rawPrice - center;
        return {
          barId: item.barId,
          barDate: item.barDate,
          barLabel: item.barLabel,
          timeframe: item.timeframe,
          high: item.high,
          low: item.low,
          range: item.range,
          k: item.k,
          direction: item.direction,
          ratioLabel: item.ratioLabel,
          rawPrice: item.rawPrice,
          roundedPrice: item.roundedPrice,
          distFromCenter: Number(delta.toFixed(4)),
          distFromCenterPct: center > 0 ? Number(((delta / center) * 100).toFixed(4)) : 0,
        };
      })
      .sort((a, b) => {
        const tfOrder = { M: 0, W: 1, D: 2 };
        if (tfOrder[a.timeframe] !== tfOrder[b.timeframe]) {
          return tfOrder[a.timeframe] - tfOrder[b.timeframe];
        }
        return b.barDate.localeCompare(a.barDate);
      });

    const repeatCount = uniqueAll.size;
    if (repeatCount < effectiveMinRepeat) continue;

    const nD = uniqueD.size;
    const nW = uniqueW.size;
    const nM = uniqueM.size;

    // Dominant TF in classic mode: highest weight contribution (M*3 vs W*2 vs D*1), tie-break by count
    const tfRank = [
      { tf: 'M', count: nM, w: nM * 3 },
      { tf: 'W', count: nW, w: nW * 2 },
      { tf: 'D', count: nD, w: nD * 1 },
    ].sort((a, b) => b.w - a.w || b.count - a.count);
    const dominantTf = tfRank[0].count > 0 ? tfRank[0].tf : 'D';

    levels.push({
      id: `classic-${center.toFixed(4)}`,
      mode: 'classic',
      price: center,
      zoneLow: Number((center - tol / 2).toFixed(4)),
      zoneHigh: Number((center + tol / 2).toFixed(4)),
      widthPoints: Number(tol.toFixed(4)),
      widthPct: center > 0 ? Number(((tol / center) * 100).toFixed(4)) : 0,
      repeatCount,
      repeatTier: repeatTierLabel(repeatCount),
      totalProjections: sources.length,
      nD,
      nW,
      nM,
      totalD,
      totalW,
      totalM,
      dominantTf,
      confluenceType: classifyConfluence(nD, nW, nM),
      side: center >= refPrice ? 'resistance' : 'support',
      distPoints: Number(distPts.toFixed(2)),
      distPct: Number(distPct.toFixed(2)),
      // Display score in classic mode is clearly separated: raw repeatCount (not weighted Z-score!)
      score: repeatCount,
      sources,
    });
  }

  // Sort primarily by repeatCount desc, then higher-TF presence (M > W > D), then proximity
  levels.sort(
    (a, b) =>
      b.repeatCount - a.repeatCount ||
      b.nM * 3 + b.nW * 2 + b.nD - (a.nM * 3 + a.nW * 2 + a.nD) ||
      Math.abs(a.distPct) - Math.abs(b.distPct)
  );

  levels.forEach((lv, idx) => {
    lv.rank = idx + 1;
  });

  // Distribution summary by tier
  const tierCounts = { '2x': 0, '3x': 0, '4x': 0, '5x': 0, '6x+': 0 };
  for (const lv of levels) {
    tierCounts[lv.repeatTier] = (tierCounts[lv.repeatTier] || 0) + 1;
  }

  return {
    mode: 'classic',
    spanDays,
    autoMinRepeat,
    effectiveMinRepeat,
    minRepeatMode,
    matchTolerancePoints: tol,
    roundingMode: projCfg.roundingMode || 'tick',
    tickSize,
    totalProjectionsEvaluated: allProjs.length,
    barsUsed: {
      D: includeTimeframes.D ? dailyBars.length : 0,
      W: includeTimeframes.W ? weeklyBars.length : 0,
      M: includeTimeframes.M ? monthlyBars.length : 0,
    },
    tierCounts,
    levels,
  };
}
