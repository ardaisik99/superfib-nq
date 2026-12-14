/**
 * Core Turkish Trader (TT) SuperFib single-candle projection mathematics.
 *
 * Verified formulas:
 *   R        = High - Low
 *   Upper(k) = High + R * k
 *   Lower(k) = Low  - R * k
 *   Midpoint = (High + Low) / 2
 *   Internal 0.25 = Low + R * 0.25 (optional)
 *   Internal 0.75 = Low + R * 0.75 (optional)
 *
 * No standard Fibonacci retracement ratios (0.382/0.618), no swing high/low detectors,
 * no ATR, and no statistical standard deviation are used.
 */

export const DEFAULT_PROJECTION_CONFIG = {
  preset: 'symmetric', // 'symmetric' (0.25..6.00 both sides) | 'tt_vercel' (0.50..6.00 above, 0.25..6.00 below, 50% mid)
  minK: 0.25,
  maxK: 6.0,
  step: 0.25, // 0.25 or 0.50
  includeMidpoint: true,
  includeInternal25: false,
  includeInternal75: false,
  roundingMode: 'tick', // 'tick' | 'point' | 'none'
  tickSize: 0.25,
};

/**
 * Generate clean list of quadrant multipliers without floating-point drift.
 */
export function buildMultiplierList(minK = 0.25, maxK = 6.0, step = 0.25) {
  const safeStep = step === 0.5 ? 0.5 : 0.25;
  const lo = Math.max(0.25, Math.min(6.0, Number(minK) || 0.25));
  const hi = Math.max(lo, Math.min(12.0, Number(maxK) || 6.0));
  const list = [];
  const startIdx = Math.ceil((lo - 1e-9) / safeStep);
  const endIdx = Math.floor((hi + 1e-9) / safeStep);
  for (let i = startIdx; i <= endIdx; i++) {
    list.push(Number((i * safeStep).toFixed(2)));
  }
  return list;
}

/**
 * Round a raw projected price transparently according to mode & tick size.
 */
export function roundPrice(rawPrice, tickSize = 0.25, roundingMode = 'tick') {
  if (roundingMode === 'none') {
    return Number(rawPrice.toFixed(4));
  }
  if (roundingMode === 'point') {
    return Math.round(rawPrice);
  }
  const safeTick = tickSize > 0 ? tickSize : 0.01;
  const rounded = Math.round(rawPrice / safeTick) * safeTick;
  return Number(rounded.toFixed(4));
}

/**
 * Project all configured SuperFib levels for a single completed OHLC bar.
 * Always preserves BOTH rawPrice (unrounded) and roundedPrice.
 */
export function projectBarLevels(bar, userConfig = {}) {
  const cfg = { ...DEFAULT_PROJECTION_CONFIG, ...userConfig };
  const high = Number(bar.high);
  const low = Number(bar.low);
  const range = high - low;
  if (!Number.isFinite(range) || range <= 0) return [];

  const upperMultipliers =
    cfg.preset === 'tt_vercel'
      ? buildMultiplierList(Math.max(cfg.minK, 1.0), cfg.maxK, cfg.step)
      : buildMultiplierList(cfg.minK, cfg.maxK, cfg.step);

  const lowerMultipliers = buildMultiplierList(cfg.minK, cfg.maxK, cfg.step);
  const projections = [];

  const pushProj = (rawPrice, k, direction, label) => {
    const rPrice = roundPrice(rawPrice, cfg.tickSize, cfg.roundingMode);
    projections.push({
      barId: bar.id || bar.date,
      barDate: bar.date,
      barLabel: bar.label || bar.date,
      timeframe: bar.timeframe || 'D',
      high,
      low,
      range: Number(range.toFixed(4)),
      k,
      direction, // 'upper' | 'lower' | 'internal'
      ratioLabel: label,
      rawPrice: Number(rawPrice.toFixed(6)),
      roundedPrice: rPrice,
      recencyWeight: bar.recencyWeight || 1,
    });
  };

  // Internal bar levels (independently configurable)
  if (cfg.includeInternal25) {
    pushProj(low + range * 0.25, 0.25, 'internal', 'Mum İçi 0.25');
  }
  if (cfg.includeMidpoint) {
    pushProj((high + low) / 2, 0.5, 'internal', 'Midpoint (%50)');
  }
  if (cfg.includeInternal75) {
    pushProj(low + range * 0.75, 0.75, 'internal', 'Mum İçi 0.75');
  }

  // Upper projections: High + R * k
  for (const k of upperMultipliers) {
    pushProj(high + range * k, k, 'upper', `+${k.toFixed(2)}× (High + ${k.toFixed(2)}R)`);
  }

  // Lower projections: Low - R * k
  for (const k of lowerMultipliers) {
    pushProj(low - range * k, -k, 'lower', `-${k.toFixed(2)}× (Low - ${k.toFixed(2)}R)`);
  }

  return projections;
}
