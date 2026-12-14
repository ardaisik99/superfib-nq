export interface InstrumentInfo {
  symbol: string;
  name: string;
  shortName: string;
  type: 'FUTURE' | 'EQUITY' | 'INDEX' | 'ETF';
  exchange: string;
  timezone: string;
  tickSize: number;
  decimals: number;
  defaultFixedZoneWidth: number;
  defaultCostPoints: number;
  volSymbol: string | null;
  volLabel: string;
  sessionNote: string;
  hasQuarterlyRoll: boolean;
}

export interface OhlcBar {
  id: string;
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
  timestamp?: number | null;
  timeframe: 'D' | 'W' | 'M';
}

export interface SourceCandle {
  barId: string;
  barDate: string;
  barLabel: string;
  timeframe: 'D' | 'W' | 'M';
  high: number;
  low: number;
  range: number;
  k: number;
  direction: 'upper' | 'lower' | 'internal';
  ratioLabel: string;
  rawPrice: number;
  roundedPrice: number;
  distFromCenter: number;
  distFromCenterPct: number;
  recencyWeight?: number;
}

export interface SuperFibLevel {
  id: string;
  mode: 'classic' | 'weighted';
  ttPool?: 'D' | 'W' | 'M' | 'D+W' | 'W+M' | 'D+M' | 'D+W+M';
  dailyRepeat?: number;
  weeklyRepeat?: number;
  monthlyRepeat?: number;
  rank: number;
  price: number;
  zoneLow: number;
  zoneHigh: number;
  widthPoints: number;
  widthPct: number;
  score: number;
  // TT Mode-specific
  isMajor?: boolean;
  majorReason?: string | null;
  // Classic-specific
  repeatCount?: number;
  repeatTier?: '2x' | '3x' | '4x' | '5x' | '6x+';
  // Weighted-specific
  zM?: number;
  zW?: number;
  zD?: number;
  parts?: { M: number; W: number; D: number };
  activeChips?: { M: boolean; W: boolean; D: boolean };
  presenceConfluence?: string;
  // Shared
  nM: number;
  nW: number;
  nD: number;
  totalM: number;
  totalW: number;
  totalD: number;
  totalProjections: number;
  dominantTf: 'M' | 'W' | 'D';
  confluenceType: string;
  side: 'resistance' | 'support';
  distPoints: number;
  distPct: number;
  weeklyHits?: string[];
  sources: SourceCandle[];
}

export interface KeySummaries {
  nearestUpper: SuperFibLevel | null;
  nearestLower: SuperFibLevel | null;
  strongestOverall: SuperFibLevel | null;
  strongestMonthly: SuperFibLevel | null;
  strongestWeekly: SuperFibLevel | null;
  strongestDaily: SuperFibLevel | null;
}

export interface TTDailyBias {
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  biasLabel: string;
  tone: 'bullish' | 'bearish' | 'neutral';
  streakDirection: 'up' | 'down' | 'none';
  streakCount: number;
  explanation: string;
  caveat?: string;
  recentDays: Array<{
    date: string;
    high: number;
    low: number;
    close: number;
    prevHigh: number;
    prevLow: number;
    type: 'high_only' | 'low_only' | 'inside' | 'outside';
    label: string;
    biasAfter: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
  }>;
}

export interface TTModeResult {
  mode: 'tt';
  ttWindow: 'tt_video' | 'date_range';
  precisionUsed?: {
    mode: 'scale' | 'exact';
    matchStep: number;
    isAdapted: boolean;
    label: string;
  };
  effectiveRange: { startDate: string; endDate: string };
  spanDays: number;
  autoDailyMin: number;
  effectiveDailyMin: number;
  effectiveWeeklyMin: number;
  effectiveMonthlyMin?: number;
  autoEscalatedDaily: boolean;
  autoRelaxedDaily: boolean;
  barsUsed: { D: number; W: number; M?: number };
  counts: {
    total: number;
    major?: number;
    confluenceDW: number;
    monthly?: number;
    daily: number;
    daily4xPlus: number;
    weekly: number;
  };
  dailyBias: TTDailyBias;
  levels: SuperFibLevel[];
  summaries: KeySummaries;
}

export interface DensityProfile {
  px: number[];
  M: number[];
  W: number[];
  D: number[];
  total: number[];
}

export interface WeekOption {
  weekKey: string;
  startDate: string;
  endDate: string;
  mondayDate: string;
  fridayDate: string;
  tradingDays: number;
  isUpcoming?: boolean;
  label: string;
}

export interface EmLevel {
  k: number;
  id: string;
  label: string;
  shortLabel: string;
  kind: 'primary' | 'mid' | 'ext' | 'pwc';
  rawPrice: number;
  price: number;
  offsetPoints: number;
  offsetPct: number;
}

export interface WeeklyFramework {
  availableWeeks: WeekOption[];
  selectedWeek: WeekOption | null;
  weekBarsCount: number;
  isUpcoming?: boolean;
  upcomingNote?: string | null;
  pwc: {
    price: number;
    date: string;
    label: string;
    source?: string;
    instrumentPrevClose?: number | null;
    instrumentPrevCloseDate?: string | null;
  } | null;
  em: {
    pwcPrice: number;
    pwcDate: string;
    emPoints: number;
    emPointsRounded: number;
    emPct: number;
    ivPct: number | null;
    ivDate: string | null;
    optionExpDate?: string | null;
    sourceType?: 'manual' | 'em_week' | 'options_chain' | 'volatility';
    formula: string;
    sourceLabel: string;
    isManual: boolean;
    levels: EmLevel[];
  } | null;
  nwog: {
    weekKey: string;
    startDate: string;
    endDate: string;
    prevCloseDate: string;
    prevClose: number;
    openPrice: number;
    high: number;
    low: number;
    ce: number;
    ceRaw: number;
    gapPoints: number;
    gapAbsPoints: number;
    gapPct: number;
    direction: 'up' | 'down' | 'flat';
    touchedCE: boolean;
    filledFull: boolean;
    resolution: 'hourly_session' | 'daily_ohlc';
    resolutionLabel: string;
  } | null;
  ndogs: Array<{
    id: string;
    date: string;
    prevDate: string;
    dayOfWeek: number;
    dayName: string;
    dayShort: string;
    prevClose: number;
    openPrice: number;
    high: number;
    low: number;
    ce: number;
    ceRaw: number;
    gapPoints: number;
    gapAbsPoints: number;
    gapPct: number;
    direction: 'up' | 'down' | 'flat';
    touchedCE: boolean;
    filledFull: boolean;
    resolution: 'hourly_session' | 'daily_ohlc';
    resolutionLabel: string;
  }>;
}

export interface AnalyzeResponse {
  instrument: InstrumentInfo;
  dataStatus: {
    source: string;
    isStale: boolean;
    staleReason: string | null;
    fetchedAt: string;
    marketState: { code: string; label: string; isOpen: boolean };
    marketTimeISO: string | null;
    timezone: string;
    startDate: string;
    endDate: string;
    excludedUnclosed: { daily: string[]; weekly: string[]; monthly: string[] };
    contractRolls: Array<{
      date: string;
      prevClose: number;
      open: number;
      gapPoints: number;
      gapPct: number;
      note: string;
    }>;
  };
  quote: {
    currentPrice: number;
    dayChange?: number;
    dayChangePct?: number;
    lastCompletedBar: OhlcBar | null;
    prevCompletedBar?: OhlcBar | null;
    hasLiveUnclosedBar: boolean;
    unclosedBar: OhlcBar | null;
  };
  projectionConfig: {
    preset: 'symmetric' | 'tt_vercel';
    minK: number;
    maxK: number;
    step: number;
    includeMidpoint: boolean;
    includeInternal25: boolean;
    includeInternal75: boolean;
    roundingMode: 'tick' | 'point' | 'none';
    tickSize: number;
  };
  chartBars: OhlcBar[];
  classic: {
    mode: 'classic';
    spanDays: number;
    autoMinRepeat: number;
    effectiveMinRepeat: number;
    minRepeatMode: 'auto' | 'manual';
    matchTolerancePoints: number;
    roundingMode: string;
    tickSize: number;
    totalProjectionsEvaluated: number;
    barsUsed: { D: number; W: number; M: number };
    tierCounts: Record<string, number>;
    levels: SuperFibLevel[];
    summaries: KeySummaries;
  };
  weighted: {
    mode: 'weighted';
    windowMode: 'date_range' | 'tt_multi_window';
    widthMode: 'percent' | 'fixed';
    tolPct: number;
    fixedWidthPoints: number;
    effectiveWidthAtRef: number;
    bandPct: number;
    weights: { D: number; W: number; M: number };
    barsUsed: { D: number; W: number; M: number };
    projectionsInBand: { D: number; W: number; M: number };
    normalizationStats: Record<'D' | 'W' | 'M', { mean: number; std: number }>;
    profile: DensityProfile;
    zones: SuperFibLevel[];
    summaries: KeySummaries;
  };
  ttMode: TTModeResult;
  weeklyFramework: WeeklyFramework;
}

export interface AnalyzeParams {
  symbol: string;
  startDate: string;
  endDate: string;
  preset: 'symmetric' | 'tt_vercel';
  minK: number;
  maxK: number;
  step: 0.25 | 0.5;
  includeMidpoint: boolean;
  includeInternal25: boolean;
  includeInternal75: boolean;
  roundingMode: 'tick' | 'point' | 'none';
  classicD: boolean;
  classicW: boolean;
  classicM: boolean;
  minRepeatMode: 'auto' | 'manual';
  manualMinRepeat: number;
  matchTolerancePoints: number;
  maxDistancePct: number;
  windowMode: 'date_range' | 'tt_multi_window';
  widthMode: 'percent' | 'fixed';
  tolPct: number;
  fixedWidthPoints: number;
  bandPct: number;
  ttWindow: 'tt_video' | 'date_range';
  selectedWeekKey: string;
  emFormula: 'straddle_calibrated' | 'trading_days' | 'calendar_days';
  manualEmPoints: string;
}

export interface CorrelationInstrument {
  symbol: string;
  name: string;
  shortName: string;
  exchange: string;
  timezone: string;
  sessionNote: string;
  marketState: { code: string; label: string; isOpen: boolean };
  marketTimeISO: string | null;
  isStale: boolean;
  staleReason: string | null;
  currentPrice: number;
  lastCompletedBar: { date: string; open: number; high: number; low: number; close: number } | null;
  nearestUpper: {
    price: number;
    score: number;
    repeatTier: string | null;
    dominantTf: 'M' | 'W' | 'D';
    distPoints: number;
    distPct: number;
  } | null;
  nearestLower: {
    price: number;
    score: number;
    repeatTier: string | null;
    dominantTf: 'M' | 'W' | 'D';
    distPoints: number;
    distPct: number;
  } | null;
  referenceLevel: {
    price: number;
    zoneLow: number;
    zoneHigh: number;
    score: number;
    repeatTier: string | null;
    dominantTf: 'M' | 'W' | 'D';
    rank: number;
  } | null;
  selectableLevels: Array<{
    price: number;
    score: number;
    repeatTier: string | null;
    dominantTf: 'M' | 'W' | 'D';
    rank: number;
    distPct: number;
  }>;
  positionVsRef: 'above' | 'below' | 'inside' | 'neutral';
  distToRefPoints: number | null;
  distToRefPct: number | null;
  lastBarBrokeZone: boolean;
  lastBarBreakStatus: string;
}

export interface CorrelationResponse {
  mode: 'weighted' | 'classic';
  startDate: string;
  endDate: string | null;
  fetchedAt: string;
  alignment: {
    label: string;
    tone: 'above' | 'below' | 'neutral';
    aboveCount: number;
    belowCount: number;
    insideCount: number;
    total: number;
    sessionMismatch: boolean;
    sessionWarning: string;
    disclaimer: string;
  };
  commentary?: {
    bias: 'BULLISH' | 'MILD_BULLISH' | 'BEARISH' | 'MILD_BEARISH' | 'NEUTRAL';
    biasLabel: string;
    tone: 'bullish' | 'bearish' | 'neutral';
    headline: string;
    summary: string;
    bullets: string[];
  };
  instruments: CorrelationInstrument[];
}

export interface BacktestBucket {
  n: number;
  bounces: number;
  breaks: number;
  ambiguous: number;
  resolved: number;
  reactionRatePct: number | null;
  breakRatePct: number | null;
  sePct: number | null;
  avgReactionPts: number | null;
  avgReactionPct: number | null;
  meanGrossR: number | null;
  meanNetR: number | null;
  tStat: number | null;
}

export interface BacktestResolutionReport {
  available?: boolean;
  resolution: string;
  span: string[];
  daysTested: number;
  weightedZones: BacktestBucket;
  controlTroughs: BacktestBucket;
  supportZones: BacktestBucket;
  resistanceZones: BacktestBucket;
  byTimeframe: Record<'M' | 'W' | 'D', BacktestBucket>;
  byScoreTercile: Array<{ name: string } & BacktestBucket>;
  classicByTier: Record<'2x' | '3x' | '4x' | '5x' | '6x+', BacktestBucket>;
}

export interface BacktestResponse {
  symbol: string;
  params: {
    startDate: string;
    endDate: string;
    reactionPct: number;
    breakPct: number;
    costPoints: number;
    windowMode: string;
    widthMode: string;
    tolPct: number;
  };
  lookAheadGuarantee: string;
  daily: BacktestResolutionReport;
  intraday5m: BacktestResolutionReport;
  verdict: {
    basis: string;
    hasMeasuredEdge: boolean;
    diffVsControlPct: number | null;
    title: string;
    body: string;
  };
  dataStatus?: {
    source: string;
    isStale: boolean;
    staleReason: string | null;
    intraday5mBarsCount: number;
  };
}
