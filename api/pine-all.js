import { INSTRUMENTS } from '../server/engine/instruments.js';
import { buildAnalyzePayload, parseBool } from '../server/engine/analyzeCore.js';
import { fetchDailySeries } from '../server/engine/yahoo.js';
import { fetchEmWeekBoard } from '../server/engine/emWeek.js';
import { fetchOptionChartsExpectedMove } from '../server/engine/optionsEm.js';

/**
 * Serverless endpoint returning compact SuperFib levels + live PWC + live EM
 * for ALL 7 supported instruments in parallel, powering the 1-click All-in-One
 * multi-symbol TradingView Pine Script export (`NQ=F`, `ES=F`, `^GSPC`, `NVDA`, `TSLA`, `QQQ`, `SMH`).
 */
export default async function handler(req, res) {
  try {
    const query = req.query || {};
    const mode = query.mode === 'weighted' ? 'weighted' : query.mode === 'classic' ? 'classic' : 'tt';
    const forceRefresh = parseBool(query.forceRefresh, false);

    res.setHeader(
      'Cache-Control',
      forceRefresh ? 'no-store' : 's-maxage=90, stale-while-revalidate=240'
    );

    const allInsts = Object.values(INSTRUMENTS);
    const [emWeekData, vxnSeries, vixSeries] = await Promise.all([
      fetchEmWeekBoard({ forceRefresh }).catch(() => null),
      fetchDailySeries('^VXN', 'INDEX', { forceRefresh }).catch(() => null),
      fetchDailySeries('^VIX', 'INDEX', { forceRefresh }).catch(() => null),
    ]);

    const volBySym = { '^VXN': vxnSeries, '^VIX': vixSeries };
    const now = new Date();

    const bundles = await Promise.all(
      allInsts.map(async (inst) => {
        const [dailySeries, optionsEmData] = await Promise.all([
          fetchDailySeries(inst.symbol, inst.type, { forceRefresh }),
          fetchOptionChartsExpectedMove(inst.symbol, { forceRefresh }).catch(() => null),
        ]);

        const payload = buildAnalyzePayload({
          inst,
          dailySeries,
          hourlySeries: null,
          volSeries: inst.volSymbol ? volBySym[inst.volSymbol] || null : null,
          emWeekData,
          optionsEmData,
          query,
          now,
        });

        const rawLevels =
          mode === 'tt'
            ? payload.ttMode.levels
            : mode === 'weighted'
            ? payload.weighted.zones
            : payload.classic.levels;

        const ref = payload.quote.currentPrice;
        // Prioritize HTF pools (Confluence ★, Monthly, Weekly) so Daily 3x+ never crowds them out
        let selectedLevels;
        if (mode === 'tt') {
          const htf = rawLevels
            .filter((lv) => lv.ttPool !== 'D')
            .sort((a, b) => Math.abs(a.price - ref) - Math.abs(b.price - ref))
            .slice(0, 60);
          const daily = rawLevels
            .filter((lv) => lv.ttPool === 'D')
            .sort((a, b) => Math.abs(a.price - ref) - Math.abs(b.price - ref))
            .slice(0, 40);
          selectedLevels = [...htf, ...daily];
        } else {
          selectedLevels = rawLevels
            .slice()
            .sort((a, b) => Math.abs(a.price - ref) - Math.abs(b.price - ref))
            .slice(0, 100);
        }

        const compactLevels = selectedLevels.map((lv) => ({
          price: lv.price,
          ttPool: lv.ttPool,
          dominantTf: lv.dominantTf,
          repeatCount: lv.repeatCount,
          rank: lv.rank,
        }));

        return {
          symbol: inst.symbol,
          shortName: inst.shortName,
          decimals: inst.decimals,
          currentPrice: ref,
          pwcPrice: payload.weeklyFramework.pwc?.price ?? null,
          emPoints: payload.weeklyFramework.em?.emPoints ?? null,
          asOfDate: payload.dataStatus.endDate,
          levels: compactLevels,
        };
      })
    );

    return res.status(200).json({
      mode,
      generatedAt: now.toISOString(),
      instruments: bundles,
    });
  } catch (err) {
    return res.status(503).json({
      error: err?.message || 'Çoklu enstrüman Pine verisi hazırlanamadı.',
    });
  }
}
