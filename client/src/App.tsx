import React, { useCallback, useEffect, useState } from 'react';
import {
  RefreshCw,
  Settings,
  BookOpen,
  BarChart3,
  Layers,
  GitCompareArrows,
  History,
  ChevronDown,
  Calendar,
  Clock,
  AlertTriangle,
  TrendingUp,
  TrendingDown,
  Diamond,
  Info,
  Sparkles,
} from 'lucide-react';

import {
  AnalyzeParams,
  AnalyzeResponse,
  SuperFibLevel,
} from './types/superfib';
import { apiAnalyze, IS_STATIC_MODE } from './api/clientApi';
import {
  fmtDateTRShort,
  fmtInt,
  fmtPrice,
  fmtSigned,
  fmtTimeET,
  fmtTimeTR,
  TF_COLORS,
} from './utils/format';
import { SuperFibChart } from './components/SuperFibChart';
import { SuperFibSidebar } from './components/SuperFibSidebar';
import { TTBiasStrip } from './components/TTBiasStrip';
import { LevelsTable } from './components/LevelsTable';
import { SourceInspectorModal } from './components/SourceInspectorModal';
import { SettingsModal } from './components/SettingsModal';
import { WeeklyOverlayPanel } from './components/WeeklyOverlayPanel';
import { CorrelationView } from './components/CorrelationView';
import { BacktestView } from './components/BacktestView';
import { MethodologyView } from './components/MethodologyView';

const SYMBOL_OPTIONS = [
  { symbol: '^NDX', name: 'Nasdaq 100 Spot (NDX · US Tech 100)', mono: 'ND', meta: 'NASDAQ Cash · Rolloversız' },
  { symbol: 'NQ=F', name: 'Nasdaq 100 Futures (NQ1!)', mono: 'NQ', meta: 'CME Globex · Vadeli' },
  { symbol: '^GSPC', name: 'S&P 500 Index (SPX · US 500)', mono: 'SP', meta: 'S&P / NYSE · Rolloversız' },
  { symbol: 'ES=F', name: 'S&P 500 Futures (ES1!)', mono: 'ES', meta: 'CME Globex · Vadeli' },
  { symbol: 'NVDA', name: 'NVIDIA Corporation', mono: 'NV', meta: 'NASDAQ · USD' },
  { symbol: 'TSLA', name: 'Tesla, Inc.', mono: 'TS', meta: 'NASDAQ · USD' },
  { symbol: 'QQQ', name: 'Invesco QQQ Trust', mono: 'Q', meta: 'NASDAQ ETF · USD' },
  { symbol: 'SMH', name: 'VanEck Semiconductor ETF', mono: 'SM', meta: 'NASDAQ ETF · USD' },
];

type MainTab = 'chart' | 'levels' | 'correlation' | 'backtest' | 'methodology';

const DEFAULT_PARAMS: AnalyzeParams = {
  symbol: 'NQ=F',
  startDate: '2024-01-01',
  endDate: '',
  preset: 'tt_vercel',
  minK: 0.25,
  maxK: 6.0,
  step: 0.25,
  includeMidpoint: true,
  includeInternal25: false,
  includeInternal75: false,
  roundingMode: 'tick',
  classicD: true,
  classicW: true,
  classicM: true,
  minRepeatMode: 'auto',
  manualMinRepeat: 3,
  matchTolerancePoints: 0,
  maxDistancePct: 25,
  windowMode: 'tt_multi_window',
  widthMode: 'percent',
  tolPct: 0.15,
  fixedWidthPoints: 39,
  bandPct: 10,
  selectedWeekKey: '',
  emFormula: 'straddle_calibrated',
  manualEmPoints: '',
  ttWindow: 'date_range',
};

export function App() {
  const [activeTab, setActiveTab] = useState<MainTab>('chart');
  const [mode, setMode] = useState<'tt' | 'classic' | 'weighted'>('tt');
  const [params, setParams] = useState<AnalyzeParams>(DEFAULT_PARAMS);
  const [data, setData] = useState<AnalyzeResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  // Clean UI dropdowns & overlay states
  const [symbolMenuOpen, setSymbolMenuOpen] = useState<boolean>(false);
  const [dateMenuOpen, setDateMenuOpen] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);

  const [showSuperFib, setShowSuperFib] = useState<boolean>(true);
  const [showTTConfluence, setShowTTConfluence] = useState<boolean>(true);
  const [showTTMonthly, setShowTTMonthly] = useState<boolean>(true);
  const [showTTWeekly, setShowTTWeekly] = useState<boolean>(true);
  const [showTTDaily, setShowTTDaily] = useState<boolean>(false);
  const [weightedTop12Only, setWeightedTop12Only] = useState<boolean>(true);
  const [showEM, setShowEM] = useState<boolean>(true);
  const [showPWC, setShowPWC] = useState<boolean>(true);
  const [showNWOG, setShowNWOG] = useState<boolean>(false);
  const [showNDOG, setShowNDOG] = useState<boolean>(false);
  const [enabledNdogDates, setEnabledNdogDates] = useState<Record<string, boolean>>({});

  const [sidebarHoveredId, setSidebarHoveredId] = useState<string | null>(null);
  const [inspectedLevel, setInspectedLevel] = useState<SuperFibLevel | null>(null);

  const fetchAnalysis = useCallback(async (p: AnalyzeParams, forceRefresh = false) => {
    setLoading(true);
    setError(null);
    try {
      const json = await apiAnalyze(p, forceRefresh);
      setData(json);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Veri alınamadı');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      fetchAnalysis(params, false);
    }, 150);
    return () => clearTimeout(timer);
  }, [params, fetchAnalysis]);

  const updateParam = <K extends keyof AnalyzeParams>(key: K, value: AnalyzeParams[K]) => {
    setParams((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'manualEmPoints') {
        try {
          const wk = prev.selectedWeekKey || data?.weeklyFramework.selectedWeek?.weekKey || 'latest';
          const storageKey = `sf_manual_em_${prev.symbol}_${wk}`;
          if (value) localStorage.setItem(storageKey, String(value));
          else localStorage.removeItem(storageKey);
        } catch {
          // ignore storage errors
        }
      }
      return next;
    });
  };

  // Restore saved manual EM (if any) when symbol or selected week changes
  const activeWeekId = params.selectedWeekKey || data?.weeklyFramework.selectedWeek?.weekKey || '';
  useEffect(() => {
    if (!activeWeekId) return;
    try {
      const saved = localStorage.getItem(`sf_manual_em_${params.symbol}_${activeWeekId}`) || '';
      setParams((prev) => (prev.manualEmPoints === saved ? prev : { ...prev, manualEmPoints: saved }));
    } catch {
      // ignore
    }
  }, [params.symbol, activeWeekId]);

  const handleSymbolChange = (sym: string) => {
    setSymbolMenuOpen(false);
    setEnabledNdogDates({});
    setInspectedLevel(null);
    setParams((prev) => ({
      ...prev,
      symbol: sym,
      selectedWeekKey: '',
      manualEmPoints: '',
    }));
  };

  const applyDatePreset = (monthsBack: number | null) => {
    if (monthsBack === null) {
      setParams((prev) => ({ ...prev, startDate: '2024-01-01', endDate: '' }));
    } else {
      const d = new Date();
      d.setMonth(d.getMonth() - monthsBack);
      setParams((prev) => ({ ...prev, startDate: d.toISOString().slice(0, 10), endDate: '' }));
    }
    setDateMenuOpen(false);
  };

  const handleToggleNdogDate = (date: string) => {
    setEnabledNdogDates((prev) => ({
      ...prev,
      [date]: prev[date] === false ? true : false,
    }));
  };

  const activeLevels = data
    ? mode === 'tt'
      ? data.ttMode.levels
      : mode === 'weighted'
      ? data.weighted.zones
      : data.classic.levels
    : [];

  const activeSummaries = data
    ? mode === 'tt'
      ? data.ttMode.summaries
      : mode === 'weighted'
      ? data.weighted.summaries
      : data.classic.summaries
    : null;

  const topTTConfluence = data?.ttMode.levels.find((l) => l.ttPool === 'D+W') || null;

  const decimals = data?.instrument.decimals ?? 2;
  const activeSymbolMeta =
    SYMBOL_OPTIONS.find((s) => s.symbol === params.symbol) || SYMBOL_OPTIONS[0];
  const dayChg = data?.quote.dayChange ?? 0;
  const dayChgPct = data?.quote.dayChangePct ?? 0;
  const lastBar = data?.quote.lastCompletedBar;

  const endLabel = params.endDate
    ? fmtDateTRShort(params.endDate)
    : fmtDateTRShort(data?.dataStatus.endDate || new Date().toISOString().slice(0, 10));

  return (
    <div className="app-root">
      {/* 1. CLEAN FINTECH WHITE TOP NAVIGATION BAR */}
      <header className="topbar">
        <div className="topbar-inner">
          <div className="topbar-left">
            <div className="brand" onClick={() => setActiveTab('chart')} style={{ cursor: 'pointer' }}>
              <div className="brand-mark">
                <Layers size={18} strokeWidth={2.4} />
              </div>
              <span className="brand-title">SuperFib</span>
            </div>

            <nav className="nav-links" aria-label="Ana gezinme">
              <button
                className={`nav-link ${activeTab === 'chart' ? 'active' : ''}`}
                onClick={() => setActiveTab('chart')}
              >
                <BarChart3 size={15} /> Grafik
              </button>
              <button
                className={`nav-link ${activeTab === 'levels' ? 'active' : ''}`}
                onClick={() => setActiveTab('levels')}
              >
                <Layers size={15} /> Seviyeler
              </button>
              <button
                className={`nav-link ${activeTab === 'correlation' ? 'active' : ''}`}
                onClick={() => setActiveTab('correlation')}
              >
                <GitCompareArrows size={15} /> Korelasyon
              </button>
              <button
                className={`nav-link ${activeTab === 'backtest' ? 'active' : ''}`}
                onClick={() => setActiveTab('backtest')}
              >
                <History size={15} /> Backtest
              </button>
            </nav>
          </div>

          <div className="topbar-right">
            {data && (
              <span className="market-status-pill">
                <span
                  className="status-dot"
                  style={{
                    background: data.dataStatus.marketState.isOpen ? '#089981' : '#94a3b8',
                  }}
                />
                {data.dataStatus.marketState.isOpen ? 'Piyasa açık' : 'Piyasa kapalı'}
              </span>
            )}
            <button
              className={`top-action-btn ${activeTab === 'methodology' ? 'active' : ''}`}
              onClick={() => setActiveTab('methodology')}
            >
              <BookOpen size={14} /> Yöntem
            </button>
            <button className="top-action-btn" onClick={() => setSettingsOpen(true)}>
              <Settings size={14} /> Ayarlar
            </button>
          </div>
        </div>
      </header>

      <main className="page-wrap">
        {/* 2. INSTRUMENT TICKER HEADER BAR (Clean dropdown picker + big price + High/Low/Vol + ET timestamp + refresh) */}
        <section className="ticker-bar">
          <div className="ticker-left">
            {/* Instrument Selector Dropdown */}
            <div style={{ position: 'relative' }}>
              <button
                className="ticker-picker-btn"
                onClick={() => setSymbolMenuOpen((v) => !v)}
              >
                <span className="ticker-monogram">{activeSymbolMeta.mono}</span>
                <div className="ticker-identity">
                  <div className="ticker-name-row">
                    <span className="ticker-name">{activeSymbolMeta.name}</span>
                    <ChevronDown size={15} style={{ color: 'var(--muted)' }} />
                  </div>
                  <div className="ticker-sub">
                    <strong className="mono">{activeSymbolMeta.symbol}</strong> · {activeSymbolMeta.meta}
                  </div>
                </div>
              </button>

              {symbolMenuOpen && (
                <div className="dropdown-menu" onMouseLeave={() => setSymbolMenuOpen(false)}>
                  {SYMBOL_OPTIONS.map((opt) => (
                    <button
                      key={opt.symbol}
                      className={`dropdown-item ${opt.symbol === params.symbol ? 'active' : ''}`}
                      onClick={() => handleSymbolChange(opt.symbol)}
                    >
                      <span className="ticker-monogram sm">{opt.mono}</span>
                      <div style={{ textAlign: 'left' }}>
                        <div style={{ fontWeight: 700, fontSize: 13 }}>{opt.name}</div>
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                          <span className="mono">{opt.symbol}</span> · {opt.meta}
                        </div>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>

            {/* Live Price + Daily Change */}
            {data && (
              <div className="ticker-price-block">
                <span className="ticker-big-price mono">
                  {fmtPrice(data.quote.currentPrice, decimals)}
                </span>
                <span
                  className="ticker-change mono"
                  style={{ color: dayChg >= 0 ? '#089981' : '#f23645' }}
                >
                  {fmtSigned(dayChg, decimals)} ({fmtSigned(dayChgPct, 2, '%')})
                </span>
              </div>
            )}

            {/* High / Low / Volume Triplet */}
            {lastBar && (
              <>
                <span className="ticker-divider" />
                <div className="ticker-stats">
                  <div>
                    <div className="tstat-lab">Yüksek</div>
                    <div className="tstat-val mono">{fmtPrice(lastBar.high, decimals)}</div>
                  </div>
                  <div>
                    <div className="tstat-lab">Düşük</div>
                    <div className="tstat-val mono">{fmtPrice(lastBar.low, decimals)}</div>
                  </div>
                  {lastBar.volume ? (
                    <div>
                      <div className="tstat-lab">Hacim</div>
                      <div className="tstat-val mono">{fmtInt(lastBar.volume)}</div>
                    </div>
                  ) : null}
                </div>
              </>
            )}
          </div>

          {/* Right: ET Timestamp + Yahoo Finance + Refresh */}
          <div className="ticker-right">
            {data && (
              <div className="ticker-meta-right">
                <div className="mono" style={{ fontSize: 12, fontWeight: 600, color: 'var(--ink)' }}>
                  {fmtTimeET(data.dataStatus.marketTimeISO)}
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 4 }}>
                  <Clock size={11} />
                  {data.dataStatus.isStale
                    ? 'Önbellek (Son Başarılı Veri)'
                    : IS_STATIC_MODE
                    ? 'Yahoo Finance · Otomatik Anlık Paket'
                    : 'Yahoo Finance · Gecikmeli'}
                </div>
              </div>
            )}
            <button
              className="refresh-square-btn"
              onClick={() => fetchAnalysis(params, true)}
              disabled={loading}
              title="Verileri şimdi yenile"
            >
              <RefreshCw size={15} className={loading ? 'spin' : ''} />
            </button>
          </div>
        </section>

        {/* 3. MODE SWITCHER (TT Modu / Klasik / Ağırlıklı) + DATE RANGE PICKER + TF COLOR LEGEND */}
        <section className="subcontrol-bar">
          <div className="subcontrol-left">
            <div className="mode-seg" role="group" aria-label="SuperFib modu">
              <button
                className={`mseg-btn ${mode === 'tt' ? 'active' : ''}`}
                onClick={() => setMode('tt')}
                title="Turkish Trader video kuralları: Günlük Bias + Ayrı Daily/Weekly Havuz + D+W Çakışma"
              >
                <Sparkles size={14} /> TT Modu
              </button>
              <button
                className={`mseg-btn ${mode === 'classic' ? 'active' : ''}`}
                onClick={() => setMode('classic')}
              >
                <BarChart3 size={14} /> Klasik
              </button>
              <button
                className={`mseg-btn ${mode === 'weighted' ? 'active' : ''}`}
                onClick={() => setMode('weighted')}
              >
                <Layers size={14} /> Ağırlıklı
              </button>
            </div>

            {/* Clean Date Range Trigger + Popover */}
            <div style={{ position: 'relative' }}>
              <button
                className="date-trigger-btn"
                onClick={() => setDateMenuOpen((v) => !v)}
              >
                <Calendar size={14} style={{ color: 'var(--muted)' }} />
                <span>
                  {fmtDateTRShort(params.startDate)} – {endLabel}
                </span>
                <ChevronDown size={14} style={{ color: 'var(--muted)' }} />
              </button>

              {dateMenuOpen && (
                <div className="date-popover">
                  <div className="popover-title">Analiz Tarih Aralığı</div>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 10 }}>
                    <label className="date-pop-field">
                      <span>Başlangıç</span>
                      <input
                        type="date"
                        value={params.startDate}
                        onChange={(e) => updateParam('startDate', e.target.value || '2024-01-01')}
                      />
                    </label>
                    <label className="date-pop-field">
                      <span>Bitiş (Boş = Güncel)</span>
                      <input
                        type="date"
                        value={params.endDate}
                        onChange={(e) => updateParam('endDate', e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="pill-strip">
                    <button className="filter-pill" onClick={() => applyDatePreset(null)}>
                      1 Oca 2024+
                    </button>
                    <button className="filter-pill" onClick={() => applyDatePreset(3)}>
                      Son 3 Ay
                    </button>
                    <button className="filter-pill" onClick={() => applyDatePreset(6)}>
                      Son 6 Ay
                    </button>
                    <button className="filter-pill" onClick={() => applyDatePreset(12)}>
                      Son 1 Yıl
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>

          <div className="tf-legend-inline">
            {mode === 'tt' ? (
              <>
                <span className="legend-item">
                  <span className="tf-dot" style={{ background: '#d97706' }} /> Çakışma ★
                </span>
                <span className="legend-item">
                  <span className="tf-dot" style={{ background: '#ea580c' }} /> Monthly 2x+
                </span>
                <span className="legend-item">
                  <span className="tf-dot" style={{ background: '#dc2626' }} /> Weekly 2x+
                </span>
                <span className="legend-item">
                  <span className="tf-dot" style={{ background: '#2563eb' }} /> Daily 3x+
                </span>
              </>
            ) : (
              <>
                <span className="legend-item">
                  <span className="tf-dot" style={{ background: TF_COLORS.D }} /> Günlük
                </span>
                <span className="legend-item">
                  <span className="tf-dot" style={{ background: TF_COLORS.W }} /> Haftalık
                </span>
                <span className="legend-item">
                  <span className="tf-dot" style={{ background: TF_COLORS.M }} /> Aylık
                </span>
              </>
            )}
          </div>
        </section>

        {/* Error / Stale Data Notices */}
        {error && (
          <div className="alert alert-error">
            <AlertTriangle size={16} />
            <div>
              <strong>Veri Hatası:</strong> {error} (Sahte veri oluşturulmaz.)
            </div>
          </div>
        )}
        {data?.dataStatus.isStale && (
          <div className="alert alert-warn">
            <AlertTriangle size={16} />
            <div>
              <strong>Önbellek Verisi:</strong> {data.dataStatus.staleReason}
            </div>
          </div>
        )}

        {/* TAB 1: MAIN TRADINGVIEW CHART + RIGHT SUPERFIB LADDER + BOTTOM 6-KPI BAR */}
        {activeTab === 'chart' && (
          <>
            {loading && !data && (
              <div className="card">
                <div className="loading-box">
                  <RefreshCw size={18} className="spin" /> {params.symbol} canlı verileri çekiliyor ve SuperFib haritası oluşturuluyor…
                </div>
              </div>
            )}

            {data && activeSummaries && (
              <>
                {mode === 'tt' && data.ttMode && (
                  <TTBiasStrip
                    ttMode={data.ttMode}
                    decimals={decimals}
                    ttWindow={params.ttWindow}
                    onChangeTTWindow={(w) => updateParam('ttWindow', w)}
                    onSelectLevel={(lv) => setInspectedLevel(lv)}
                    onOpenCorrelation={() => setActiveTab('correlation')}
                  />
                )}

                <div className="workspace-grid">
                  {/* Left: TradingView Chart Card + optional Weekly EM/PWC/NWOG/NDOG Detail Strip */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12, minWidth: 0 }}>
                    <SuperFibChart
                      symbol={params.symbol}
                      currency={data.instrument.symbol.startsWith('^') ? 'USD' : 'USD'}
                      startDate={params.startDate}
                      endDate={params.endDate}
                      bars={data.chartBars}
                      currentPrice={data.quote.currentPrice}
                      decimals={decimals}
                      mode={mode}
                      levels={activeLevels}
                      profile={data.weighted.profile}
                      weeklyFramework={data.weeklyFramework}
                      selectedWeekKey={params.selectedWeekKey}
                      onChangeWeekKey={(wk) => {
                        setEnabledNdogDates({});
                        updateParam('selectedWeekKey', wk);
                      }}
                      showSuperFib={showSuperFib}
                      onToggleSuperFib={() => setShowSuperFib((v) => !v)}
                      showTTConfluence={showTTConfluence}
                      onToggleTTConfluence={() => setShowTTConfluence((v) => !v)}
                      showTTDaily={showTTDaily}
                      onToggleTTDaily={() => setShowTTDaily((v) => !v)}
                      showTTWeekly={showTTWeekly}
                      onToggleTTWeekly={() => setShowTTWeekly((v) => !v)}
                      showTTMonthly={showTTMonthly}
                      onToggleTTMonthly={() => setShowTTMonthly((v) => !v)}
                      weightedTop12Only={weightedTop12Only}
                      onToggleWeightedTop12={() => setWeightedTop12Only((v) => !v)}
                      showEM={showEM}
                      onToggleEM={() => setShowEM((v) => !v)}
                      showPWC={showPWC}
                      onTogglePWC={() => setShowPWC((v) => !v)}
                      showNWOG={showNWOG}
                      onToggleNWOG={() => setShowNWOG((v) => !v)}
                      showNDOG={showNDOG}
                      onToggleNDOG={() => setShowNDOG((v) => !v)}
                      enabledNdogDates={enabledNdogDates}
                      externalHoveredLevelId={sidebarHoveredId}
                      selectedLevelId={inspectedLevel?.id || null}
                      onSelectLevel={(lv) => setInspectedLevel(lv)}
                      onOpenSettings={() => setSettingsOpen(true)}
                    />

                    {/* Weekly EM / PWC / NWOG / NDOG Numeric Panel (only visible when toggled ON) */}
                    <WeeklyOverlayPanel
                      weekly={data.weeklyFramework}
                      decimals={decimals}
                      showEM={showEM}
                      showPWC={showPWC}
                      showNWOG={showNWOG}
                      showNDOG={showNDOG}
                      enabledNdogDates={enabledNdogDates}
                      onToggleNdogDate={handleToggleNdogDate}
                      manualEmPoints={params.manualEmPoints}
                      onChangeManualEm={(v) => updateParam('manualEmPoints', v)}
                      emFormula={params.emFormula}
                      onChangeEmFormula={(v) => updateParam('emFormula', v)}
                    />
                  </div>

                  {/* Right: Sticky SuperFib Ladder Sidebar */}
                  <SuperFibSidebar
                    mode={mode}
                    levels={activeLevels}
                    currentPrice={data.quote.currentPrice}
                    decimals={decimals}
                    autoMinRepeat={data.classic.autoMinRepeat}
                    minRepeatMode={params.minRepeatMode}
                    manualMinRepeat={params.manualMinRepeat}
                    onSelectClassicTier={(tierMode, minRep) => {
                      setParams((prev) => ({
                        ...prev,
                        minRepeatMode: tierMode,
                        manualMinRepeat: minRep,
                      }));
                    }}
                    onHoverLevel={(id) => setSidebarHoveredId(id)}
                    onSelectLevel={(lv) => setInspectedLevel(lv)}
                    onViewAllLevels={() => setActiveTab('levels')}
                    onOpenSettings={() => setSettingsOpen(true)}
                  />
                </div>

                {/* Bottom 6-KPI Sleek Strip (Exact match to reference!) */}
                <section className="bottom-kpi-strip">
                  <div
                    className={`bkpi-cell ${activeSummaries.nearestUpper ? 'clickable' : ''}`}
                    onClick={() =>
                      activeSummaries.nearestUpper && setInspectedLevel(activeSummaries.nearestUpper)
                    }
                  >
                    <div className="bkpi-lab">
                      <TrendingUp size={13} color="#2563eb" /> En yakın güçlü üst
                    </div>
                    <div className="bkpi-val mono">
                      {activeSummaries.nearestUpper
                        ? fmtPrice(activeSummaries.nearestUpper.price, decimals)
                        : '—'}
                    </div>
                    <div className="bkpi-sub mono">
                      {activeSummaries.nearestUpper
                        ? `${fmtSigned(activeSummaries.nearestUpper.distPoints, 2)} · ${fmtSigned(
                            activeSummaries.nearestUpper.distPct,
                            2,
                            '%'
                          )}`
                        : 'Bant dışı'}
                    </div>
                  </div>

                  <div
                    className={`bkpi-cell ${activeSummaries.nearestLower ? 'clickable' : ''}`}
                    onClick={() =>
                      activeSummaries.nearestLower && setInspectedLevel(activeSummaries.nearestLower)
                    }
                  >
                    <div className="bkpi-lab">
                      <TrendingDown size={13} color="#2563eb" /> En yakın güçlü alt
                    </div>
                    <div className="bkpi-val mono">
                      {activeSummaries.nearestLower
                        ? fmtPrice(activeSummaries.nearestLower.price, decimals)
                        : '—'}
                    </div>
                    <div className="bkpi-sub mono">
                      {activeSummaries.nearestLower
                        ? `${fmtSigned(activeSummaries.nearestLower.distPoints, 2)} · ${fmtSigned(
                            activeSummaries.nearestLower.distPct,
                            2,
                            '%'
                          )}`
                        : 'Bant dışı'}
                    </div>
                  </div>

                  <div
                    className={`bkpi-cell ${activeSummaries.strongestOverall ? 'clickable' : ''}`}
                    onClick={() =>
                      activeSummaries.strongestOverall &&
                      setInspectedLevel(activeSummaries.strongestOverall)
                    }
                  >
                    <div className="bkpi-lab">
                      <Diamond size={12} color="#2563eb" /> En güçlü
                    </div>
                    <div className="bkpi-val mono">
                      {activeSummaries.strongestOverall
                        ? fmtPrice(activeSummaries.strongestOverall.price, decimals)
                        : '—'}
                    </div>
                    <div className="bkpi-sub mono">
                      {activeSummaries.strongestOverall
                        ? `${
                            mode === 'tt'
                              ? activeSummaries.strongestOverall.ttPool === 'D+W'
                                ? 'D+W ★'
                                : `${activeSummaries.strongestOverall.ttPool} ${activeSummaries.strongestOverall.repeatCount}×`
                              : mode === 'classic'
                              ? `${activeSummaries.strongestOverall.repeatCount}×`
                              : `Skor ${activeSummaries.strongestOverall.score.toFixed(1)}`
                          } · ${fmtSigned(activeSummaries.strongestOverall.distPct, 2, '%')}`
                        : '—'}
                    </div>
                  </div>

                  <div
                    className={`bkpi-cell ${activeSummaries.strongestDaily ? 'clickable' : ''}`}
                    onClick={() =>
                      activeSummaries.strongestDaily &&
                      setInspectedLevel(activeSummaries.strongestDaily)
                    }
                  >
                    <div className="bkpi-lab">
                      <span className="tf-dot" style={{ background: TF_COLORS.D }} /> Günlük lideri
                    </div>
                    <div className="bkpi-val mono">
                      {activeSummaries.strongestDaily
                        ? fmtPrice(activeSummaries.strongestDaily.price, decimals)
                        : '—'}
                    </div>
                    <div className="bkpi-sub mono">
                      {activeSummaries.strongestDaily
                        ? `${fmtSigned(activeSummaries.strongestDaily.distPoints, 2)} · ${fmtSigned(
                            activeSummaries.strongestDaily.distPct,
                            2,
                            '%'
                          )}`
                        : '—'}
                    </div>
                  </div>

                  <div
                    className={`bkpi-cell ${activeSummaries.strongestWeekly ? 'clickable' : ''}`}
                    onClick={() =>
                      activeSummaries.strongestWeekly &&
                      setInspectedLevel(activeSummaries.strongestWeekly)
                    }
                  >
                    <div className="bkpi-lab">
                      <span className="tf-dot" style={{ background: TF_COLORS.W }} /> Haftalık lideri
                    </div>
                    <div className="bkpi-val mono">
                      {activeSummaries.strongestWeekly
                        ? fmtPrice(activeSummaries.strongestWeekly.price, decimals)
                        : '—'}
                    </div>
                    <div className="bkpi-sub mono">
                      {activeSummaries.strongestWeekly
                        ? `${fmtSigned(activeSummaries.strongestWeekly.distPoints, 2)} · ${fmtSigned(
                            activeSummaries.strongestWeekly.distPct,
                            2,
                            '%'
                          )}`
                        : '—'}
                    </div>
                  </div>

                  {mode === 'tt' ? (
                    <div
                      className={`bkpi-cell ${topTTConfluence ? 'clickable' : ''}`}
                      onClick={() => topTTConfluence && setInspectedLevel(topTTConfluence)}
                    >
                      <div className="bkpi-lab">
                        <span className="tf-dot" style={{ background: '#d97706' }} /> D+W ★ Lideri
                      </div>
                      <div className="bkpi-val mono">
                        {topTTConfluence ? fmtPrice(topTTConfluence.price, decimals) : '—'}
                      </div>
                      <div className="bkpi-sub mono">
                        {topTTConfluence
                          ? `${fmtSigned(topTTConfluence.distPoints, 2)} · ${fmtSigned(
                              topTTConfluence.distPct,
                              2,
                              '%'
                            )}`
                          : 'Çakışma yok'}
                      </div>
                    </div>
                  ) : (
                    <div
                      className={`bkpi-cell ${activeSummaries.strongestMonthly ? 'clickable' : ''}`}
                      onClick={() =>
                        activeSummaries.strongestMonthly &&
                        setInspectedLevel(activeSummaries.strongestMonthly)
                      }
                    >
                      <div className="bkpi-lab">
                        <span className="tf-dot" style={{ background: TF_COLORS.M }} /> Aylık lideri
                      </div>
                      <div className="bkpi-val mono">
                        {activeSummaries.strongestMonthly
                          ? fmtPrice(activeSummaries.strongestMonthly.price, decimals)
                          : '—'}
                      </div>
                      <div className="bkpi-sub mono">
                        {activeSummaries.strongestMonthly
                          ? `${fmtSigned(activeSummaries.strongestMonthly.distPoints, 2)} · ${fmtSigned(
                              activeSummaries.strongestMonthly.distPct,
                              2,
                              '%'
                            )}`
                          : '—'}
                      </div>
                    </div>
                  )}
                </section>

                {/* Quiet Footer Bar */}
                <footer className="quiet-footer">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Layers size={13} />
                    <span>
                      {mode === 'tt' ? 'TT Modu' : mode === 'classic' ? 'Klasik' : 'Ağırlıklı'} ·{' '}
                      {mode === 'tt'
                        ? `${data.ttMode.barsUsed.D} gün + ${data.ttMode.barsUsed.W} hafta`
                        : `${mode === 'classic' ? data.classic.barsUsed.D : data.weighted.barsUsed.D} seans`}{' '}
                      · {fmtDateTRShort(lastBar?.date)}
                    </span>
                    {data.dataStatus.contractRolls.length > 0 && (
                      <span>· {data.dataStatus.contractRolls.length} vadeli kontrat geçişi tespit edildi</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                    <Info size={13} />
                    <span>
                      {params.symbol} · Son kontrol {fmtTimeTR(data.dataStatus.fetchedAt)} · Yatırım tavsiyesi / al-sat sinyali değildir
                    </span>
                  </div>
                </footer>
              </>
            )}
          </>
        )}

        {/* TAB 2: FULL LEVELS TABLE */}
        {activeTab === 'levels' && data && (
          <LevelsTable
            levels={activeLevels}
            mode={mode === 'weighted' ? 'weighted' : 'classic'}
            currentPrice={data.quote.currentPrice}
            decimals={decimals}
            onSelectLevel={(lv) => setInspectedLevel(lv)}
          />
        )}

        {/* TAB 3: CORRELATION MATRIX */}
        {activeTab === 'correlation' && (
          <CorrelationView
            startDate={params.startDate}
            endDate={params.endDate}
            mode={mode === 'weighted' ? 'weighted' : 'classic'}
            windowMode={params.windowMode}
            tolPct={params.tolPct}
          />
        )}

        {/* TAB 4: WALK-FORWARD BACKTEST */}
        {activeTab === 'backtest' && (
          <BacktestView
            symbol={params.symbol}
            startDate={params.startDate}
            endDate={params.endDate}
            defaultCostPoints={data?.instrument.defaultCostPoints ?? 0.5}
            windowMode={params.windowMode}
            widthMode={params.widthMode}
            tolPct={params.tolPct}
          />
        )}

        {/* TAB 5: METHODOLOGY & TRANSPARENCY */}
        {activeTab === 'methodology' && <MethodologyView />}
      </main>

      {/* Modals */}
      <SourceInspectorModal
        level={inspectedLevel}
        decimals={decimals}
        symbol={params.symbol}
        onClose={() => setInspectedLevel(null)}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        params={params}
        instrument={data?.instrument || null}
        onUpdate={updateParam}
      />
    </div>
  );
}

export default App;
