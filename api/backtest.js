import { getInstrument } from '../server/engine/instruments.js';
import { normalizeDailyBars } from '../server/engine/bars.js';
import { parseBool, parseNum } from '../server/engine/analyzeCore.js';
import { fetchDailySeries, fetchIntradaySeries } from '../server/engine/yahoo.js';
import { runWalkForwardBacktest } from '../server/engine/backtest.js';

export default async function handler(req, res) {
  try {
    const query = req.query || {};
    const symbol = String(query.symbol || 'NQ=F');
    const inst = getInstrument(symbol);
    const startDate = String(query.startDate || '2024-01-01');
    const endDate = query.endDate ? String(query.endDate) : null;
    const forceRefresh = parseBool(query.forceRefresh, false);

    res.setHeader(
      'Cache-Control',
      forceRefresh ? 'no-store' : 's-maxage=120, stale-while-revalidate=300'
    );

    const [dailySeries, intraday5m] = await Promise.all([
      fetchDailySeries(inst.symbol, inst.type, { forceRefresh }),
      fetchIntradaySeries(inst.symbol, '5m', '60d', { forceRefresh }).catch(() => null),
    ]);

    const { completed: allCompletedDaily } = normalizeDailyBars(dailySeries.bars, inst.type);

    const report = runWalkForwardBacktest({
      allCompletedDailyBars: allCompletedDaily,
      intraday5mBars: intraday5m?.bars || [],
      instrument: inst,
      startDate,
      endDate,
      reactionPct: parseNum(query.reactionPct, 0.15),
      breakPct: parseNum(query.breakPct, 0.15),
      costPoints:
        query.costPoints !== undefined
          ? parseNum(query.costPoints, inst.defaultCostPoints)
          : inst.defaultCostPoints,
      projectionConfig: {
        preset: query.preset === 'tt_vercel' ? 'tt_vercel' : 'symmetric',
        minK: parseNum(query.minK, 0.25),
        maxK: parseNum(query.maxK, 6.0),
        step: parseNum(query.step, 0.25) === 0.5 ? 0.5 : 0.25,
        includeMidpoint: parseBool(query.includeMidpoint, true),
      },
      weightedConfig: {
        windowMode: query.windowMode === 'tt_multi_window' ? 'tt_multi_window' : 'date_range',
        widthMode: query.widthMode === 'fixed' ? 'fixed' : 'percent',
        tolPct: parseNum(query.tolPct, 0.15),
        fixedWidthPoints: parseNum(query.fixedWidthPoints, inst.defaultFixedZoneWidth),
      },
      classicConfig: {
        matchTolerancePoints: parseNum(query.matchTolerancePoints, 0),
      },
      maxTestDays: parseNum(query.maxTestDays, 140),
    });

    return res.status(200).json({
      ...report,
      dataStatus: {
        source: dailySeries.source,
        isStale: dailySeries.isStale,
        staleReason: dailySeries.staleReason,
        intraday5mBarsCount: intraday5m?.bars?.length || 0,
      },
    });
  } catch (err) {
    return res.status(503).json({
      error: err?.message || 'Backtest çalıştırılamadı.',
    });
  }
}
