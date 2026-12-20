import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  createChart,
  CandlestickSeries,
  HistogramSeries,
  ColorType,
  CrosshairMode,
  PriceScaleMode,
  type IChartApi,
  type ISeriesApi,
  type Time,
  type MouseEventParams,
} from 'lightweight-charts';
import {
  Eye,
  EyeOff,
  Maximize2,
  Minimize2,
  Ruler,
  Minus,
  SlidersHorizontal,
  Magnet,
  RotateCcw,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Calendar,
  AlignRight,
  Plus,
  RefreshCw,
  Crosshair,
  BarChart2,
  Code2,
  Check,
  Play,
  Crown,
} from 'lucide-react';
import {
  DensityProfile,
  OhlcBar,
  SuperFibLevel,
  WeeklyFramework,
} from '../types/superfib';
import {
  fmtDateTRShort,
  fmtInt,
  fmtPrice,
  fmtWeekRangeTR,
  TF_COLORS,
} from '../utils/format';
import {
  SuperFibChartPrimitive,
  type ChartCandlePoint,
  type MeasureState,
  type UserHLine,
} from './SuperFibPrimitive';
import { apiChartBars, apiPineAll } from '../api/clientApi';
import {
  generateMultiSymbolPineScript,
  generateTradingViewPineScript,
} from '../utils/pineGenerator';
import { generateTradingViewStrategyPineScript } from '../utils/pineStrategyGenerator';

type ChartTimeframe = '15m' | '1h' | '4h' | '1d' | '1wk' | '1mo';
type ActiveTool = 'cursor' | 'measure' | 'hline';

interface SuperFibChartProps {
  symbol: string;
  currency: string;
  startDate: string;
  endDate: string;
  bars: OhlcBar[];
  currentPrice: number;
  decimals: number;
  mode: 'tt' | 'classic' | 'weighted';
  levels: SuperFibLevel[];
  profile: DensityProfile | null;
  weeklyFramework: WeeklyFramework;
  selectedWeekKey: string;
  onChangeWeekKey: (weekKey: string) => void;
  showSuperFib: boolean;
  onToggleSuperFib: () => void;
  showTTConfluence: boolean;
  onToggleTTConfluence: () => void;
  showTTDaily: boolean;
  onToggleTTDaily: () => void;
  showTTWeekly: boolean;
  onToggleTTWeekly: () => void;
  showTTMonthly: boolean;
  onToggleTTMonthly: () => void;
  weightedTop12Only: boolean;
  onToggleWeightedTop12: () => void;
  showEM: boolean;
  onToggleEM: () => void;
  showPWC: boolean;
  onTogglePWC: () => void;
  showNWOG: boolean;
  onToggleNWOG: () => void;
  showNDOG: boolean;
  onToggleNDOG: () => void;
  enabledNdogDates: Record<string, boolean>;
  externalHoveredLevelId: string | null;
  selectedLevelId: string | null;
  onSelectLevel: (lv: SuperFibLevel) => void;
  onOpenSettings: () => void;
}

const CHART_TFS: Array<{ id: ChartTimeframe; label: string }> = [
  { id: '15m', label: '15dk' },
  { id: '1h', label: '1S' },
  { id: '4h', label: '4S' },
  { id: '1d', label: '1G' },
  { id: '1wk', label: '1H' },
  { id: '1mo', label: '1A' },
];

const QUICK_RANGES: Array<{ id: string; label: string; bars: number }> = [
  { id: '1M', label: '1A', bars: 22 },
  { id: '3M', label: '3A', bars: 64 },
  { id: '6M', label: '6A', bars: 126 },
  { id: '1Y', label: '1Y', bars: 252 },
  { id: '2Y', label: '2Y', bars: 504 },
  { id: 'ALL', label: 'Tümü', bars: 99999 },
];

export const SuperFibChart: React.FC<SuperFibChartProps> = ({
  symbol,
  currency,
  startDate,
  endDate,
  bars,
  currentPrice,
  decimals,
  mode,
  levels,
  profile,
  weeklyFramework,
  selectedWeekKey,
  onChangeWeekKey,
  showSuperFib,
  onToggleSuperFib,
  showTTConfluence,
  onToggleTTConfluence,
  showTTDaily,
  onToggleTTDaily,
  showTTWeekly,
  onToggleTTWeekly,
  showTTMonthly,
  onToggleTTMonthly,
  weightedTop12Only,
  onToggleWeightedTop12,
  showEM,
  onToggleEM,
  showPWC,
  onTogglePWC,
  showNWOG,
  onToggleNWOG,
  showNDOG,
  onToggleNDOG,
  enabledNdogDates,
  externalHoveredLevelId,
  selectedLevelId,
  onSelectLevel,
  onOpenSettings,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const primitiveRef = useRef<SuperFibChartPrimitive | null>(null);

  const [chartTf, setChartTf] = useState<ChartTimeframe>('1d');
  const [activeRangeId, setActiveRangeId] = useState<string>('3M');
  const [tfCandles, setTfCandles] = useState<ChartCandlePoint[]>([]);
  const [tfLoading, setTfLoading] = useState<boolean>(false);
  const [tfNote, setTfNote] = useState<string | null>(null);

  const [activeTool, setActiveTool] = useState<ActiveTool>('cursor');
  const [toolsPopoverOpen, setToolsPopoverOpen] = useState<boolean>(false);
  const [magnetOn, setMagnetOn] = useState<boolean>(false);
  const [logScale, setLogScale] = useState<boolean>(false);
  const [showProfile, setShowProfile] = useState<boolean>(false);
  const [showVolume, setShowVolume] = useState<boolean>(false);
  const [isFullscreen, setIsFullscreen] = useState<boolean>(false);

  const [hoveredCandle, setHoveredCandle] = useState<ChartCandlePoint | null>(null);
  const [hoveredLevel, setHoveredLevel] = useState<SuperFibLevel | null>(null);
  const [userLines, setUserLines] = useState<UserHLine[]>([]);
  const [measure, setMeasure] = useState<MeasureState | null>(null);
  const [pineCopied, setPineCopied] = useState<string | null>(null);
  const [pineLoading, setPineLoading] = useState<boolean>(false);
  const [stratCopied, setStratCopied] = useState<'standard' | 'premium' | null>(null);

  const handleCopyStrategyScript = async (edition: 'standard' | 'premium') => {
    const asOfDate =
      bars.length > 0 ? bars[bars.length - 1].date : new Date().toISOString().slice(0, 10);
    const code = generateTradingViewStrategyPineScript(edition, asOfDate);
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = code;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setStratCopied(edition);
    setTimeout(() => setStratCopied(null), 3000);
  };

  const handleCopyPineScript = async () => {
    if (pineLoading) return;
    setPineLoading(true);
    let code = '';
    let copiedLabel = 'Kopyalandı';
    try {
      const allData = await apiPineAll(mode);
      if (allData.instruments && allData.instruments.length > 0) {
        code = generateMultiSymbolPineScript(allData.instruments, mode);
        copiedLabel = `Kopyalandı (${allData.instruments.length} Enstrüman)`;
      }
    } catch {
      // Graceful single-symbol fallback if multi-symbol API is temporarily unavailable
    }
    if (!code) {
      const asOfDate =
        bars.length > 0 ? bars[bars.length - 1].date : new Date().toISOString().slice(0, 10);
      code = generateTradingViewPineScript({
        symbol,
        mode,
        levels: chartLevels,
        currentPrice,
        pwcPrice: weeklyFramework.pwc?.price ?? null,
        emPoints: weeklyFramework.em?.emPoints ?? null,
        decimals,
        asOfDate,
      });
    }
    try {
      await navigator.clipboard.writeText(code);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = code;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setPineLoading(false);
    setPineCopied(copiedLabel);
    setTimeout(() => setPineCopied(null), 3000);
  };

  const activeToolRef = useRef<ActiveTool>(activeTool);
  activeToolRef.current = activeTool;
  const measureRef = useRef<MeasureState | null>(measure);
  measureRef.current = measure;
  const candlesRef = useRef<ChartCandlePoint[]>([]);
  const chartTfRef = useRef<ChartTimeframe>(chartTf);
  chartTfRef.current = chartTf;
  const zoomedAfterLayoutRef = useRef<boolean>(false);
  const onSelectLevelRef = useRef(onSelectLevel);
  onSelectLevelRef.current = onSelectLevel;

  // Authentic mode-based level filtering (100% verified TT rules):
  // - TT Modu (`AdioAesa/superfib`): 4 fully independent ON/OFF toggles: Çakışma ★, Monthly, Weekly, Daily.
  // - Ağırlıklı (`nq-superfib-levels.vercel.app`): `Yakın Top 12` selects the 12 strongest zones within ±4.5%.
  // - Klasik: full filtered levels ranked cleanly by repeat count.
  const chartLevels = useMemo(() => {
    if (mode === 'tt') {
      if (!showTTConfluence && !showTTMonthly && !showTTWeekly && !showTTDaily) return [];
      return levels.filter((lv) => {
        const pool = lv.ttPool || 'D';
        if (pool.includes('+')) return showTTConfluence;
        if (pool === 'M') return showTTMonthly;
        if (pool === 'W') return showTTWeekly;
        return showTTDaily;
      });
    }
    if (mode === 'weighted' && weightedTop12Only) {
      const near = levels.filter((lv) => Math.abs(lv.distPct) <= 4.5);
      if (near.length >= 12) return near.slice(0, 12);
      const nearIds = new Set(near.map((l) => l.id));
      const rest = levels.filter((l) => !nearIds.has(l.id));
      return [...near, ...rest].slice(0, 12);
    }
    return levels;
  }, [levels, mode, showTTConfluence, showTTDaily, showTTWeekly, showTTMonthly, weightedTop12Only]);

  const effectiveShowSuperFib =
    mode === 'tt' ? showTTConfluence || showTTDaily || showTTWeekly || showTTMonthly : showSuperFib;

  // Fetch candles for selected chart timeframe
  useEffect(() => {
    if (chartTf === '1d') {
      const mapped: ChartCandlePoint[] = bars.map((b) => ({
        time: b.date as Time,
        date: b.date,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume || 0,
      }));
      setTfCandles(mapped);
      setTfNote(null);
      setTfLoading(false);
      return;
    }

    let cancelled = false;
    setTfLoading(true);

    apiChartBars({ symbol, tf: chartTf, startDate, endDate })
      .then((json) => {
        if (cancelled) return;
        if (Array.isArray(json.bars)) {
          setTfCandles(
            (json.bars as ChartCandlePoint[]).map((b) => ({
              time: b.time as Time,
              date: b.date,
              open: b.open,
              high: b.high,
              low: b.low,
              close: b.close,
              volume: b.volume || 0,
            }))
          );
          setTfNote(json.note || null);
        }
      })
      .catch(() => {
        if (!cancelled) setTfNote('Bu zaman dilimi yüklenemedi.');
      })
      .finally(() => {
        if (!cancelled) setTfLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [symbol, chartTf, startDate, endDate, bars]);

  candlesRef.current = tfCandles;

  useEffect(() => {
    setUserLines([]);
    setMeasure(null);
  }, [symbol]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (activeToolRef.current !== 'cursor' || measureRef.current) {
          setActiveTool('cursor');
          setMeasure(null);
        } else if (isFullscreen) {
          setIsFullscreen(false);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFullscreen]);

  // 1. Initialize TradingView Lightweight Charts v5 Canvas ONCE
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const chart = createChart(el, {
      width: el.clientWidth,
      height: el.clientHeight || 540,
      layout: {
        background: { type: ColorType.Solid, color: '#ffffff' },
        textColor: '#64748b',
        fontFamily: "'IBM Plex Mono', 'Plus Jakarta Sans', sans-serif",
        fontSize: 11,
      },
      grid: {
        vertLines: { color: '#f3f6fa' },
        horzLines: { color: '#f3f6fa' },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: '#94a3b8',
          width: 1,
          style: 2,
          labelBackgroundColor: '#0f172a',
        },
        horzLine: {
          color: '#94a3b8',
          width: 1,
          style: 2,
          labelBackgroundColor: '#0f172a',
        },
      },
      rightPriceScale: {
        borderColor: '#edf1f7',
        scaleMargins: { top: 0.08, bottom: 0.16 },
        autoScale: true,
        entireTextOnly: true,
      },
      timeScale: {
        borderColor: '#edf1f7',
        rightOffset: 24,
        barSpacing: 11,
        minBarSpacing: 1.5,
        timeVisible: false,
        secondsVisible: false,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: true,
      },
      handleScale: {
        axisPressedMouseMove: { time: true, price: true },
        mouseWheel: true,
        pinch: true,
      },
      localization: {
        locale: 'tr-TR',
      },
    });

    // Exact authentic TradingView candle palette (#089981 emerald / #F23645 coral red)
    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#089981',
      downColor: '#f23645',
      borderVisible: false,
      wickUpColor: '#089981',
      wickDownColor: '#f23645',
      priceLineVisible: true,
      priceLineColor: '#089981',
      priceLineWidth: 1,
      priceLineStyle: 3, // Dotted like TradingView
      lastValueVisible: true,
    });

    const volSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: 'volume',
      lastValueVisible: false,
      priceLineVisible: false,
    });
    chart.priceScale('volume').applyOptions({
      scaleMargins: { top: 0.82, bottom: 0.0 },
    });

    const primitive = new SuperFibChartPrimitive();
    candleSeries.attachPrimitive(primitive);

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volSeriesRef.current = volSeries;
    primitiveRef.current = primitive;

    const onCrosshairMove = (param: MouseEventParams<Time>) => {
      const candles = candlesRef.current;
      if (param.time) {
        const match = candles.find((c) => c.time === param.time);
        setHoveredCandle(match || null);
      } else {
        setHoveredCandle(null);
      }

      if (param.point) {
        const hit = primitive.hitTestLevel(param.point.y, 8);
        setHoveredLevel(hit);

        if (
          activeToolRef.current === 'measure' &&
          measureRef.current &&
          !measureRef.current.locked &&
          param.time
        ) {
          const price = candleSeries.coordinateToPrice(param.point.y);
          const idx = candles.findIndex((c) => c.time === param.time);
          if (price !== null && idx >= 0) {
            setMeasure((prev) =>
              prev && !prev.locked
                ? { ...prev, endTime: param.time!, endPrice: price, endIdx: idx }
                : prev
            );
          }
        }
      } else {
        setHoveredLevel(null);
      }
    };

    const onChartClick = (param: MouseEventParams<Time>) => {
      if (!param.point) return;
      const clickedPrice = candleSeries.coordinateToPrice(param.point.y);
      const candles = candlesRef.current;

      if (activeToolRef.current === 'hline' && clickedPrice !== null) {
        setUserLines((prev) => [
          ...prev,
          { id: `ul-${Date.now()}`, price: Number(clickedPrice.toFixed(4)) },
        ]);
        setActiveTool('cursor');
        return;
      }

      if (activeToolRef.current === 'measure' && clickedPrice !== null && param.time) {
        const idx = candles.findIndex((c) => c.time === param.time);
        if (idx < 0) return;
        const cur = measureRef.current;
        if (!cur || cur.locked) {
          setMeasure({
            startTime: param.time,
            startPrice: clickedPrice,
            startIdx: idx,
            endTime: param.time,
            endPrice: clickedPrice,
            endIdx: idx,
            locked: false,
          });
        } else {
          setMeasure({
            ...cur,
            endTime: param.time,
            endPrice: clickedPrice,
            endIdx: idx,
            locked: true,
          });
        }
        return;
      }

      const hit = primitive.hitTestLevel(param.point.y, 9);
      if (hit) {
        onSelectLevelRef.current(hit);
      }
    };

    chart.subscribeCrosshairMove(onCrosshairMove);
    chart.subscribeClick(onChartClick);

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        if (width > 120 && height > 120) {
          chart.applyOptions({ width: Math.floor(width), height: Math.floor(height) });
          // If the chart mounted when container width was 0 (narrow/initial paint), barSpacing got clamped to 1.5
          // showing 700+ squished candles. Re-apply crisp ~60-candle default zoom once real width arrives!
          if (!zoomedAfterLayoutRef.current && candlesRef.current.length > 0) {
            zoomedAfterLayoutRef.current = true;
            const total = candlesRef.current.length;
            const tf = chartTfRef.current;
            const showN =
              tf === '1mo' ? total : tf === '1wk' ? Math.min(total, 60) : Math.min(total, 60);
            requestAnimationFrame(() => {
              chart.timeScale().setVisibleLogicalRange({
                from: Math.max(0, total - showN),
                to: total + 14,
              });
              chart.priceScale('right').applyOptions({ autoScale: true });
            });
          }
        }
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.unsubscribeCrosshairMove(onCrosshairMove);
      chart.unsubscribeClick(onChartClick);
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volSeriesRef.current = null;
      primitiveRef.current = null;
    };
  }, []);

  // 2. Apply dynamic options (Magnet, Log Scale, Time axis, Precision)
  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    if (!chart || !candleSeries) return;

    chart.applyOptions({
      crosshair: {
        mode: magnetOn ? CrosshairMode.Magnet : CrosshairMode.Normal,
      },
      rightPriceScale: {
        mode: logScale ? PriceScaleMode.Logarithmic : PriceScaleMode.Normal,
        scaleMargins: { top: 0.08, bottom: showVolume ? 0.18 : 0.08 },
      },
      timeScale: {
        timeVisible: chartTf === '15m' || chartTf === '1h' || chartTf === '4h',
        secondsVisible: false,
      },
    });

    candleSeries.applyOptions({
      priceFormat: {
        type: 'price',
        precision: decimals,
        minMove: decimals === 2 ? 0.01 : 0.25,
      },
    });
  }, [magnetOn, logScale, chartTf, decimals, showVolume]);

  // 3. Push Candles & Pastel TradingView Volume
  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    const volSeries = volSeriesRef.current;
    if (!chart || !candleSeries || !volSeries) return;

    if (tfCandles.length === 0) {
      candleSeries.setData([]);
      volSeries.setData([]);
      return;
    }

    candleSeries.setData(
      tfCandles.map((c) => ({
        time: c.time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    if (showVolume) {
      volSeries.setData(
        tfCandles.map((c) => ({
          time: c.time,
          value: c.volume || 0,
          color: c.close >= c.open ? 'rgba(8, 153, 129, 0.28)' : 'rgba(242, 54, 69, 0.28)',
        }))
      );
    } else {
      volSeries.setData([]);
    }

    const total = tfCandles.length;
    const showN =
      chartTf === '1mo' ? total : chartTf === '1wk' ? Math.min(total, 60) : Math.min(total, 60);
    setActiveRangeId(chartTf === '1d' ? '3M' : 'ALL');
    const elW = containerRef.current?.clientWidth || 0;
    if (elW > 120) {
      zoomedAfterLayoutRef.current = true;
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, total - showN),
        to: total + 14,
      });
    } else {
      zoomedAfterLayoutRef.current = false;
    }
    chart.priceScale('right').applyOptions({ autoScale: true });
  }, [tfCandles, showVolume, chartTf]);

  // 4. Push ALL overlays into the 60fps TradingView Primitive
  useEffect(() => {
    const primitive = primitiveRef.current;
    if (!primitive) return;
    primitive.updateData({
      mode,
      decimals,
      showSuperFib: effectiveShowSuperFib,
      levels: chartLevels,
      profile,
      showProfile,
      weeklyFramework,
      showEM,
      showPWC,
      showNWOG,
      showNDOG,
      enabledNdogDates,
      candles: tfCandles,
      hoveredLevelId: externalHoveredLevelId || hoveredLevel?.id || null,
      selectedLevelId,
      userLines,
      measure,
    });
  }, [
    mode,
    decimals,
    effectiveShowSuperFib,
    chartLevels,
    profile,
    showProfile,
    weeklyFramework,
    showEM,
    showPWC,
    showNWOG,
    showNDOG,
    enabledNdogDates,
    tfCandles,
    externalHoveredLevelId,
    hoveredLevel,
    selectedLevelId,
    userLines,
    measure,
  ]);

  // Bottom quick range / zoom controls (exact match to reference footer)
  const applyQuickRange = (id: string, count: number) => {
    setActiveRangeId(id);
    const chart = chartRef.current;
    if (!chart || tfCandles.length === 0) return;
    const total = tfCandles.length;
    if (count >= total) {
      chart.timeScale().fitContent();
    } else {
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, total - count),
        to: total + 22,
      });
    }
    chart.priceScale('right').applyOptions({ autoScale: true });
  };

  const stepZoom = (factor: number) => {
    const chart = chartRef.current;
    if (!chart) return;
    const rng = chart.timeScale().getVisibleLogicalRange();
    if (!rng) return;
    const span = rng.to - rng.from;
    const nextSpan = Math.max(12, Math.min(tfCandles.length + 50, span * factor));
    chart.timeScale().setVisibleLogicalRange({
      from: rng.to - nextSpan,
      to: rng.to,
    });
  };

  const resetChartView = () => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.priceScale('right').applyOptions({ autoScale: true });
    applyQuickRange('3M', 64);
  };

  // Week navigation (< [7 – 11 Ara 2026] >)
  const weeks = weeklyFramework.availableWeeks;
  const activeWeekIdx = Math.max(
    0,
    weeks.findIndex((w) => w.weekKey === (selectedWeekKey || weeklyFramework.selectedWeek?.weekKey))
  );
  const canPrevWeek = activeWeekIdx < weeks.length - 1;
  const canNextWeek = activeWeekIdx > 0;

  const activeReadout = hoveredCandle || tfCandles[tfCandles.length - 1] || null;
  const isCandleUp = activeReadout ? activeReadout.close >= activeReadout.open : true;

  return (
    <div className={isFullscreen ? 'tv-fullscreen-wrap' : 'chart-card'}>
      {/* ROW 1: Timeframe Tabs + Göstergeler/Araçlar + Week Stepper (< [7–11 Ara 2026] >) + Fullscreen */}
      <div className="chart-head-row">
        <div className="chart-head-left">
          <div className="tf-tabs" role="group" aria-label="Grafik zaman dilimi">
            {CHART_TFS.map((t) => (
              <button
                key={t.id}
                className={`tf-tab ${chartTf === t.id ? 'active' : ''}`}
                onClick={() => setChartTf(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tfLoading && <RefreshCw size={13} className="spin" style={{ color: 'var(--muted)' }} />}

          <span className="v-sep" />

          {/* Tools Popover + Quick Ruler / HLine */}
          <div style={{ position: 'relative' }}>
            <button
              className={`ghost-btn ${toolsPopoverOpen ? 'active' : ''}`}
              onClick={() => setToolsPopoverOpen((v) => !v)}
            >
              <SlidersHorizontal size={14} /> Göstergeler
            </button>
            {toolsPopoverOpen && (
              <div className="mini-popover" onMouseLeave={() => setToolsPopoverOpen(false)}>
                <div className="popover-title">Grafik Araçları &amp; Ölçek</div>
                <button
                  className={`popover-item ${activeTool === 'measure' ? 'on' : ''}`}
                  onClick={() => {
                    setActiveTool((t) => (t === 'measure' ? 'cursor' : 'measure'));
                    setMeasure(null);
                    setToolsPopoverOpen(false);
                  }}
                >
                  <Ruler size={14} /> Cetvel (Mesafe / % Ölç)
                </button>
                <button
                  className={`popover-item ${activeTool === 'hline' ? 'on' : ''}`}
                  onClick={() => {
                    setActiveTool((t) => (t === 'hline' ? 'cursor' : 'hline'));
                    setToolsPopoverOpen(false);
                  }}
                >
                  <Minus size={14} /> Yatay Çizgi Ekle
                </button>
                <button
                  className={`popover-item ${magnetOn ? 'on' : ''}`}
                  onClick={() => setMagnetOn((v) => !v)}
                >
                  <Magnet size={14} /> Mıknatıs (OHLC Yapış): {magnetOn ? 'Açık' : 'Kapalı'}
                </button>
                <button
                  className={`popover-item ${logScale ? 'on' : ''}`}
                  onClick={() => setLogScale((v) => !v)}
                >
                  <Crosshair size={14} /> Logaritmik Ölçek: {logScale ? 'Açık' : 'Kapalı'}
                </button>
                <button
                  className={`popover-item ${showVolume ? 'on' : ''}`}
                  onClick={() => setShowVolume((v) => !v)}
                >
                  Hacim Çubukları: {showVolume ? 'Açık' : 'Kapalı'}
                </button>
                <div style={{ borderTop: '1px solid var(--border)', margin: '4px 0' }} />
                <button
                  className="popover-item"
                  onClick={() => {
                    setToolsPopoverOpen(false);
                    onOpenSettings();
                  }}
                >
                  SuperFib Katsayı &amp; Filtre Ayarları…
                </button>
              </div>
            )}
          </div>

          <button
            className={`ghost-btn ${activeTool === 'measure' ? 'active' : ''}`}
            onClick={() => {
              setActiveTool((t) => (t === 'measure' ? 'cursor' : 'measure'));
              setMeasure(null);
            }}
            title="Cetvel: Grafikte 2 noktaya tıkla (puan, % ve mum sayısı)"
          >
            <Ruler size={14} />
          </button>
          <button
            className={`ghost-btn ${activeTool === 'hline' ? 'active' : ''}`}
            onClick={() => setActiveTool((t) => (t === 'hline' ? 'cursor' : 'hline'))}
            title="Yatay Çizgi Ekle"
          >
            <Minus size={14} />
          </button>
          {(userLines.length > 0 || measure) && (
            <button
              className="ghost-btn"
              onClick={() => {
                setUserLines([]);
                setMeasure(null);
              }}
              title="Çizimleri temizle"
            >
              <Trash2 size={13} />
            </button>
          )}

          <span className="v-sep" />

          <button
            className={`ghost-btn ${pineCopied ? 'active' : ''}`}
            onClick={handleCopyPineScript}
            disabled={pineLoading}
            title="Sitedeki tüm 8 enstrüman (NDX Spot/US Tech 100, NQ1!, SPX/US 500, ES1!, NVDA, TSLA, QQQ, SMH) için sarı SuperFib Bölgeleri + Akıllı POI TradingView Pine Script v6 indikatör kodunu kopyala"
            style={pineCopied ? { color: '#089981', background: '#ecfdf5' } : undefined}
          >
            {pineLoading ? (
              <RefreshCw size={14} className="spin" />
            ) : pineCopied ? (
              <Check size={14} />
            ) : (
              <Code2 size={14} />
            )}
            <span>{pineLoading ? 'Hazırlanıyor…' : pineCopied || 'Pine Kodu'}</span>
          </button>

          <button
            className={`ghost-btn ${stratCopied === 'standard' ? 'active' : ''}`}
            onClick={() => handleCopyStrategyScript('standard')}
            title="Ücretsiz / Standart TradingView hesapları (5.000 mum) için %100 sıfır look-ahead SuperFib Fon Stratejisi (Pine v6) — Premium ile aynı tarihlerde %100 birebir aynı işlem ve WR"
            style={stratCopied === 'standard' ? { color: '#089981', background: '#ecfdf5' } : undefined}
          >
            {stratCopied === 'standard' ? <Check size={14} /> : <Play size={13} />}
            <span>{stratCopied === 'standard' ? 'Standart Kopyalandı' : 'TV Strateji (Standart)'}</span>
          </button>

          <button
            className={`ghost-btn ${stratCopied === 'premium' ? 'active' : ''}`}
            onClick={() => handleCopyStrategyScript('premium')}
            title="TradingView Premium (20.000+ mum ve 1–3 Yıl Derin Backtest) için hız korumalı SuperFib Fon Stratejisi (Pine v6) — Aynı tarih aralığında Standart ile %100 birebir aynı işlem ve WR"
            style={
              stratCopied === 'premium'
                ? { color: '#089981', background: '#ecfdf5' }
                : { color: '#b45309', background: '#fffbeb', borderColor: '#fde68a' }
            }
          >
            {stratCopied === 'premium' ? <Check size={14} /> : <Crown size={13} />}
            <span>{stratCopied === 'premium' ? 'Premium Kopyalandı' : 'TV Strateji (Premium)'}</span>
          </button>
        </div>

        {/* Right: Clean Week Stepper (< [📅 7 – 11 Ara 2026 ⌄] >) + Fullscreen */}
        <div className="chart-head-right">
          {weeks.length > 0 && (
            <div className="week-stepper">
              <button
                className="step-arrow"
                disabled={!canPrevWeek}
                onClick={() => canPrevWeek && onChangeWeekKey(weeks[activeWeekIdx + 1].weekKey)}
                title="Önceki hafta"
              >
                <ChevronLeft size={15} />
              </button>
              <div className="week-select-wrap">
                <Calendar size={13} style={{ color: 'var(--muted)', flexShrink: 0 }} />
                <select
                  className="week-select"
                  value={selectedWeekKey || weeklyFramework.selectedWeek?.weekKey || ''}
                  onChange={(e) => onChangeWeekKey(e.target.value)}
                  aria-label="Hafta seçimi"
                >
                  {weeks.map((w) => (
                    <option key={w.weekKey} value={w.weekKey}>
                      {fmtWeekRangeTR(w.startDate, w.endDate)}
                      {w.isUpcoming ? ' · Yeni Hafta' : ''}
                    </option>
                  ))}
                </select>
              </div>
              <button
                className="step-arrow"
                disabled={!canNextWeek}
                onClick={() => canNextWeek && onChangeWeekKey(weeks[activeWeekIdx - 1].weekKey)}
                title="Sonraki hafta"
              >
                <ChevronRight size={15} />
              </button>
            </div>
          )}

          <button
            className="icon-square-btn"
            onClick={() => setIsFullscreen((v) => !v)}
            title={isFullscreen ? 'Tam ekrandan çık (ESC)' : 'Tam ekran'}
          >
            {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
          </button>
        </div>
      </div>

      {/* ROW 2: Crisp Eye-Toggle Overlay Pills + Right `Profil` Toggle */}
      <div className="overlay-pill-row">
        <div className="overlay-pills-left">
          {mode === 'tt' ? (
            <>
              <button
                className={`ov-pill ${showTTConfluence ? 'active-amber' : ''}`}
                onClick={onToggleTTConfluence}
                title="Çoklu zaman dilimi çakışmalarını (D+W ★ / W+M ★ / D+W+M ★) aç/kapa"
              >
                <span className="ov-dot" style={{ background: '#d97706' }} />
                <span>Çakışma ★</span>
                {showTTConfluence ? <Eye size={13} /> : <EyeOff size={13} />}
              </button>
              <button
                className={`ov-pill ${showTTMonthly ? 'active-amber' : ''}`}
                onClick={onToggleTTMonthly}
                title="AdioAesa/superfib 5 Yıllık Aylık (Monthly 2x+) SuperFib çizgileri"
              >
                <span className="ov-dot" style={{ background: '#ea580c' }} />
                <span>Monthly</span>
                {showTTMonthly ? <Eye size={13} /> : <EyeOff size={13} />}
              </button>
              <button
                className={`ov-pill ${showTTWeekly ? 'active-red' : ''}`}
                onClick={onToggleTTWeekly}
                title="AdioAesa/superfib Haftalık (Weekly 2x+) SuperFib çizgileri"
              >
                <span className="ov-dot" style={{ background: '#dc2626' }} />
                <span>Weekly</span>
                {showTTWeekly ? <Eye size={13} /> : <EyeOff size={13} />}
              </button>
              <button
                className={`ov-pill ${showTTDaily ? 'active-blue' : ''}`}
                onClick={onToggleTTDaily}
                title="AdioAesa/superfib Günlük (Daily 3x+) SuperFib çizgileri"
              >
                <span className="ov-dot" style={{ background: '#2563eb' }} />
                <span>Daily</span>
                {showTTDaily ? <Eye size={13} /> : <EyeOff size={13} />}
              </button>
            </>
          ) : (
            <button
              className={`ov-pill ${showSuperFib ? 'active-amber' : ''}`}
              onClick={onToggleSuperFib}
            >
              <span className="ov-dot" style={{ background: '#f5be0f', border: '1px solid #b45309' }} />
              <span>SuperFib</span>
              {showSuperFib ? <Eye size={13} /> : <EyeOff size={13} />}
            </button>
          )}

          {mode === 'weighted' && (
            <button
              className={`ov-pill ${weightedTop12Only ? 'active-slate' : ''}`}
              onClick={onToggleWeightedTop12}
              title="Fiyatın ±%4,5 işlem bandındaki en güçlü 12 bölgeyi göster (kapatılırsa tüm bölgeler çizilir)"
            >
              <span>Yakın Top 12</span>
            </button>
          )}

          <button className={`ov-pill ${showEM ? 'active-purple' : ''}`} onClick={onToggleEM}>
            <span className="ov-dot" style={{ background: '#7c3aed' }} />
            <span>EM</span>
            {showEM ? <Eye size={13} /> : <EyeOff size={13} />}
          </button>

          <button className={`ov-pill ${showPWC ? 'active-amber' : ''}`} onClick={onTogglePWC}>
            <span className="ov-dot" style={{ background: '#d97706' }} />
            <span>PWC</span>
            {showPWC ? <Eye size={13} /> : <EyeOff size={13} />}
          </button>

          <button className={`ov-pill ${showNWOG ? 'active-teal' : ''}`} onClick={onToggleNWOG}>
            <span className="ov-dot" style={{ background: '#0d9488' }} />
            <span>NWOG</span>
            {showNWOG ? <Eye size={13} /> : <EyeOff size={13} />}
          </button>

          <button className={`ov-pill ${showNDOG ? 'active-rose' : ''}`} onClick={onToggleNDOG}>
            <span className="ov-dot" style={{ background: '#e11d48' }} />
            <span>NDOG</span>
            {showNDOG ? <Eye size={13} /> : <EyeOff size={13} />}
          </button>
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          <button
            className={`ov-pill ${showVolume ? 'active-slate' : ''}`}
            onClick={() => setShowVolume((v) => !v)}
            title="Hacim çubuklarını aç/kapa"
          >
            <BarChart2 size={13} />
            <span>Hacim</span>
          </button>
          <button
            className={`ov-pill ${showProfile ? 'active-slate' : ''}`}
            onClick={() => setShowProfile((v) => !v)}
            title="Sağ fiyat eksenindeki SuperFib yoğunluk profilini aç/kapa"
          >
            <AlignRight size={13} />
            <span>Profil</span>
          </button>
        </div>
      </div>

      {/* ROW 3: Single Fixed-Height OHLC Readout Line (NEVER wraps or shifts chart on hover!) */}
      <div className="ohlc-inline-bar">
        {activeReadout ? (
          <div className="ohlc-inline-vals mono">
            <span style={{ color: 'var(--muted)', fontFamily: 'var(--font-sans)', fontWeight: 500 }}>
              {fmtDateTRShort(activeReadout.date)}
            </span>
            <span>
              <em className="ohlc-k">A</em>{' '}
              <strong style={{ color: '#089981' }}>{fmtPrice(activeReadout.open, decimals)}</strong>
            </span>
            <span>
              <em className="ohlc-k">Y</em>{' '}
              <strong style={{ color: '#089981' }}>{fmtPrice(activeReadout.high, decimals)}</strong>
            </span>
            <span>
              <em className="ohlc-k">D</em>{' '}
              <strong style={{ color: '#089981' }}>{fmtPrice(activeReadout.low, decimals)}</strong>
            </span>
            <span>
              <em className="ohlc-k">K</em>{' '}
              <strong style={{ color: isCandleUp ? '#089981' : '#f23645' }}>
                {fmtPrice(activeReadout.close, decimals)}
              </strong>
            </span>
            {activeReadout.volume ? (
              <span>
                <em className="ohlc-k">Hacim</em>{' '}
                <strong style={{ color: 'var(--ink)' }}>{fmtInt(activeReadout.volume)}</strong>
              </span>
            ) : null}
          </div>
        ) : (
          <span style={{ color: 'var(--muted)', fontSize: 12 }}>Yükleniyor…</span>
        )}

        {tfNote && activeTool === 'cursor' && (
          <span className="ohlc-note">{tfNote}</span>
        )}
      </div>

      {/* TradingView Lightweight Charts Canvas */}
      <div
        className="tv-canvas-box"
        style={{
          height: isFullscreen ? 'calc(100vh - 185px)' : 545,
          cursor:
            activeTool === 'measure' || activeTool === 'hline'
              ? 'crosshair'
              : hoveredLevel
              ? 'pointer'
              : 'default',
        }}
      >
        {/* Non-layout-shifting floating hint pill (pointer-events: none, zero chart movement) */}
        {activeTool === 'measure' && (
          <div className="canvas-float-hint blue">Cetvel: 2 noktaya tıkla (ESC: çık)</div>
        )}
        {activeTool === 'hline' && (
          <div className="canvas-float-hint blue">Yatay çizgi: Fiyata tıkla (ESC: çık)</div>
        )}
        {activeTool === 'cursor' && hoveredLevel && (
          <div className="canvas-float-hint">
            <span
              className="ov-dot"
              style={{
                background:
                  mode === 'tt'
                    ? hoveredLevel.ttPool === 'D+W'
                      ? '#d97706'
                      : hoveredLevel.ttPool === 'W'
                      ? '#dc2626'
                      : '#2563eb'
                    : mode === 'classic'
                    ? '#2563eb'
                    : TF_COLORS[hoveredLevel.dominantTf],
              }}
            />
            <strong className="mono">{fmtPrice(hoveredLevel.price, decimals)}</strong> ·{' '}
            {mode === 'tt'
              ? hoveredLevel.ttPool === 'D+W'
                ? `D+W ★ (G ${hoveredLevel.dailyRepeat ?? hoveredLevel.nD}× + H ${hoveredLevel.weeklyRepeat ?? hoveredLevel.nW}×)`
                : hoveredLevel.ttPool === 'W'
                ? `Weekly ${hoveredLevel.repeatCount}×`
                : `Daily ${hoveredLevel.repeatCount}×`
              : mode === 'classic'
              ? `${hoveredLevel.repeatCount}× (A ${hoveredLevel.nM} · H ${hoveredLevel.nW} · G ${hoveredLevel.nD})`
              : `Skor ${hoveredLevel.score.toFixed(1)} (A ${hoveredLevel.nM} · H ${hoveredLevel.nW} · G ${hoveredLevel.nD})`}{' '}
            — Kaynaklar için tıkla
          </div>
        )}
        <div ref={containerRef} style={{ width: '100%', height: '100%' }} />
      </div>

      {/* Bottom Chart Footer: 1A 3A 6A 1Y 2Y Tümü  |  -  +  ↻  |  New York · USD */}
      <div className="chart-foot-row">
        <div className="range-tabs">
          {QUICK_RANGES.map((r) => (
            <button
              key={r.id}
              className={`range-tab ${activeRangeId === r.id ? 'active' : ''}`}
              onClick={() => applyQuickRange(r.id, r.bars)}
            >
              {r.label}
            </button>
          ))}
        </div>

        <div className="zoom-controls">
          <button className="zoom-btn" onClick={() => stepZoom(1.3)} title="Uzaklaştır">
            <Minus size={13} />
          </button>
          <button className="zoom-btn" onClick={() => stepZoom(0.75)} title="Yakınlaştır">
            <Plus size={13} />
          </button>
          <button className="zoom-btn" onClick={resetChartView} title="Ölçeği sıfırla">
            <RotateCcw size={13} />
          </button>
        </div>

        <div className="chart-foot-meta">
          New York · {currency}
        </div>
      </div>
    </div>
  );
};
