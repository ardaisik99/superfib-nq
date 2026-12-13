/**
 * Server-side Multi-Instrument SuperFib Correlation Matrix fetcher.
 * Fetches live Yahoo Finance daily bars and delegates pure math & commentary to `correlationPure.js`.
 */

import { getInstrument } from './instruments.js';
import { fetchDailySeries } from './yahoo.js';
import {
  CORRELATION_SYMBOLS,
  buildCorrelationSnapshotFromSeries,
} from './correlationPure.js';

export { CORRELATION_SYMBOLS, buildCorrelationSnapshotFromSeries };

export async function computeCorrelationSnapshot({
  startDate = '2024-01-01',
  endDate = null,
  mode = 'weighted',
  referenceLevelOverrides = {},
  projectionConfig = {},
  weightedConfig = {},
  classicConfig = {},
  forceRefresh = false,
}) {
  const entries = await Promise.all(
    CORRELATION_SYMBOLS.map(async (sym) => {
      const inst = getInstrument(sym);
      const rawSeries = await fetchDailySeries(sym, inst.type, { forceRefresh });
      return [sym, rawSeries];
    })
  );
  const seriesBySymbol = Object.fromEntries(entries);

  return buildCorrelationSnapshotFromSeries(seriesBySymbol, {
    startDate,
    endDate,
    mode,
    referenceLevelOverrides,
    projectionConfig,
    weightedConfig,
    classicConfig,
    now: new Date(),
  });
}
