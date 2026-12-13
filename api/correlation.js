import { parseBool, parseNum } from '../server/engine/analyzeCore.js';
import { computeCorrelationSnapshot } from '../server/engine/correlation.js';

export default async function handler(req, res) {
  try {
    const query = req.query || {};
    const startDate = String(query.startDate || '2024-01-01');
    const endDate = query.endDate ? String(query.endDate) : null;
    const mode = query.mode === 'classic' ? 'classic' : 'weighted';
    const forceRefresh = parseBool(query.forceRefresh, false);

    res.setHeader(
      'Cache-Control',
      forceRefresh ? 'no-store' : 's-maxage=45, stale-while-revalidate=120'
    );

    let referenceLevelOverrides = {};
    if (query.refs) {
      try {
        referenceLevelOverrides = JSON.parse(String(query.refs));
      } catch {
        referenceLevelOverrides = {};
      }
    }

    const snapshot = await computeCorrelationSnapshot({
      startDate,
      endDate,
      mode,
      referenceLevelOverrides,
      weightedConfig: {
        windowMode: query.windowMode === 'tt_multi_window' ? 'tt_multi_window' : 'date_range',
        tolPct: parseNum(query.tolPct, 0.15),
      },
      classicConfig: {
        minRepeatMode: query.minRepeatMode === 'manual' ? 'manual' : 'auto',
        manualMinRepeat: parseNum(query.manualMinRepeat, 3),
        matchTolerancePoints: parseNum(query.matchTolerancePoints, 0),
      },
      forceRefresh,
    });

    return res.status(200).json(snapshot);
  } catch (err) {
    return res.status(503).json({
      error: err?.message || 'Korelasyon verileri alınamadı.',
    });
  }
}
