import { getInstrument } from '../server/engine/instruments.js';
import { buildAnalyzePayload, parseBool } from '../server/engine/analyzeCore.js';
import { fetchDailySeries, fetchIntradaySeries } from '../server/engine/yahoo.js';
import { fetchEmWeekBoard } from '../server/engine/emWeek.js';
import { fetchOptionChartsExpectedMove, loadWeeklyOptionChartsSnapshots } from '../server/engine/optionsEm.js';

export default async function handler(req, res) {
  try {
    const query = req.query || {};
    const symbol = String(query.symbol || 'NQ=F');
    const inst = getInstrument(symbol);
    const forceRefresh = parseBool(query.forceRefresh, false);

    res.setHeader(
      'Cache-Control',
      forceRefresh ? 'no-store' : 's-maxage=45, stale-while-revalidate=120'
    );

    const [dailySeries, hourlySeries, volSeries, emWeekData, optionsEmData] = await Promise.all([
      fetchDailySeries(inst.symbol, inst.type, { forceRefresh }),
      fetchIntradaySeries(inst.symbol, '1h', '60d', { forceRefresh }).catch(() => null),
      inst.volSymbol
        ? fetchDailySeries(inst.volSymbol, 'INDEX', { forceRefresh }).catch(() => null)
        : Promise.resolve(null),
      fetchEmWeekBoard({ forceRefresh }).catch(() => null),
      fetchOptionChartsExpectedMove(inst.symbol, { forceRefresh }).catch(() => null),
    ]);

    const payload = buildAnalyzePayload({
      inst,
      dailySeries,
      hourlySeries,
      volSeries,
      emWeekData,
      optionsEmData,
      weeklyOptionChartsSnapshots: loadWeeklyOptionChartsSnapshots(),
      query,
      now: new Date(),
    });

    return res.status(200).json(payload);
  } catch (err) {
    return res.status(503).json({
      error: err?.message || 'Veri alınırken beklenmeyen bir hata oluştu.',
      noFakeDataNotice:
        'Gerçek piyasa verisi çekilemedi ve kayıtlı önbellek bulunamadı. Sistem kesinlikle sahte fiyat verisi üretmez.',
    });
  }
}
