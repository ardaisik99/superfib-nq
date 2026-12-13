import { getInstrument } from '../server/engine/instruments.js';
import { buildChartBarsPayload, parseBool } from '../server/engine/analyzeCore.js';
import { fetchDailySeries, fetchIntradaySeries } from '../server/engine/yahoo.js';

export default async function handler(req, res) {
  try {
    const query = req.query || {};
    const symbol = String(query.symbol || 'NQ=F');
    const tf = String(query.tf || '1d');
    const startDate = String(query.startDate || '2024-01-01');
    const endDate = query.endDate ? String(query.endDate) : null;
    const forceRefresh = parseBool(query.forceRefresh, false);
    const inst = getInstrument(symbol);

    res.setHeader(
      'Cache-Control',
      forceRefresh ? 'no-store' : 's-maxage=45, stale-while-revalidate=120'
    );

    if (tf === '15m' || tf === '1h' || tf === '4h') {
      const fetchIv = tf === '15m' ? '15m' : '1h';
      const intradaySeries = await fetchIntradaySeries(inst.symbol, fetchIv, '60d', {
        forceRefresh,
      });
      return res.status(200).json(
        buildChartBarsPayload({
          inst,
          tf,
          startDate,
          endDate,
          intradaySeries,
          now: new Date(),
        })
      );
    }

    const dailySeries = await fetchDailySeries(inst.symbol, inst.type, { forceRefresh });
    return res.status(200).json(
      buildChartBarsPayload({
        inst,
        tf,
        startDate,
        endDate,
        dailySeries,
        now: new Date(),
      })
    );
  } catch (err) {
    return res.status(503).json({
      error: err?.message || 'Grafik mumları alınamadı.',
    });
  }
}
