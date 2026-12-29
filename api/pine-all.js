import { INSTRUMENTS } from '../server/engine/instruments.js';
import { buildAnalyzePayload, parseBool } from '../server/engine/analyzeCore.js';
import { fetchDailySeries } from '../server/engine/yahoo.js';
import { fetchEmWeekBoard } from '../server/engine/emWeek.js';
import { fetchOptionChartsExpectedMove, loadWeeklyOptionChartsSnapshots } from '../server/engine/optionsEm.js';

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
          weeklyOptionChartsSnapshots: loadWeeklyOptionChartsSnapshots(),
          query,
          now,
        });

        // Always ship TT Modu levels as primary pool (unless explicitly Classic) so toggling
        // "Ağırlık Modu" OFF in TradingView always switches cleanly to authentic TT Modu!
        const baseMode = mode === 'classic' ? 'classic' : 'tt';
        const rawLevels =
          baseMode === 'tt' ? payload.ttMode.levels : payload.classic.levels;

        const ref = payload.quote.currentPrice;
        // Balanced upper/lower selection so rallies or selloffs NEVER starve upper resistance or lower support levels!
        const pickBalanced = (arr, limit) => {
          const half = Math.floor(limit / 2);
          const up = arr
            .filter((lv) => lv.price >= ref)
            .sort((a, b) => a.price - b.price);
          const dn = arr
            .filter((lv) => lv.price < ref)
            .sort((a, b) => b.price - a.price);
          const takeUp = up.slice(0, half);
          const takeDn = dn.slice(0, half);
          const rem = limit - takeUp.length - takeDn.length;
          if (rem > 0) {
            const extraUp = up.slice(takeUp.length);
            const extraDn = dn.slice(takeDn.length);
            const rest = [...extraUp, ...extraDn]
              .sort((a, b) => Math.abs(a.price - ref) - Math.abs(b.price - ref))
              .slice(0, rem);
            return [...takeUp, ...takeDn, ...rest];
          }
          return [...takeUp, ...takeDn];
        };

        // Prioritize HTF pools (Confluence ★, Monthly, Weekly) so Daily 3x+ never crowds them out
        let selectedLevels;
        if (baseMode === 'tt') {
          const htf = pickBalanced(
            rawLevels.filter((lv) => lv.ttPool !== 'D'),
            60
          );
          const daily = pickBalanced(
            rawLevels.filter((lv) => lv.ttPool === 'D'),
            40
          );
          selectedLevels = [...htf, ...daily];
        } else {
          selectedLevels = pickBalanced(rawLevels, 100);
        }

        const compactLevels = selectedLevels.map((lv) => ({
          price: lv.price,
          ttPool: lv.ttPool,
          dominantTf: lv.dominantTf,
          repeatCount: lv.repeatCount,
          rank: lv.rank,
        }));

        // Ship ALL weighted zones across the full ±10% band (up to 48, balanced upper + lower)
        // so TradingView dynamically re-centers & always shows upper resistance + lower support as price moves!
        const allWeighted = payload.weighted?.zones || [];
        const upW = allWeighted
          .filter((z) => z.price >= ref)
          .sort((a, b) => a.price - b.price);
        const dnW = allWeighted
          .filter((z) => z.price < ref)
          .sort((a, b) => b.price - a.price);
        const orderedWeighted = [...upW.slice(0, 24), ...dnW.slice(0, 24)]
          .concat(
            upW.length < 24
              ? dnW.slice(24, 24 + (24 - upW.length))
              : dnW.length < 24
              ? upW.slice(24, 24 + (24 - dnW.length))
              : []
          )
          .slice(0, 48)
          .map((z) => ({
            price: z.price,
            zoneLow: z.zoneLow,
            zoneHigh: z.zoneHigh,
            score: z.score,
            rank: z.rank,
            dominantTf: z.dominantTf,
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
          weightedZones: orderedWeighted,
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
