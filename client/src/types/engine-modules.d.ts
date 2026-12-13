/// <reference types="vite/client" />

declare module '@engine/instruments.js' {
  export const INSTRUMENT_LIST: Array<Record<string, unknown>>;
  export function getInstrument(symbol: string): {
    symbol: string;
    name: string;
    shortName: string;
    type: string;
    tickSize: number;
    decimals: number;
    volSymbol?: string | null;
    defaultFixedZoneWidth: number;
    defaultCostPoints: number;
    hasQuarterlyRoll?: boolean;
    exchange?: string;
    sessionNote?: string;
  };
}

declare module '@engine/bars.js' {
  export function normalizeDailyBars(
    bars: unknown[],
    instrumentType?: string,
    now?: Date
  ): { all: unknown[]; completed: unknown[]; excludedOpen: unknown[] };
}

declare module '@engine/analyzeCore.js' {
  export function computeLiveMarketState(
    instrumentType?: string,
    nowMs?: number
  ): { code: string; label: string; isOpen: boolean };
  export function buildAnalyzePayload(args: Record<string, unknown>): unknown;
  export function buildChartBarsPayload(args: Record<string, unknown>): unknown;
}

declare module '@engine/correlationPure.js' {
  export const CORRELATION_SYMBOLS: string[];
  export function buildCorrelationSnapshotFromSeries(
    seriesBySymbol: Record<string, unknown>,
    options?: Record<string, unknown>
  ): unknown;
}

declare module '@engine/backtest.js' {
  export function runWalkForwardBacktest(args: Record<string, unknown>): Record<string, unknown>;
}
