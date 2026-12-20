import type {
  ISeriesPrimitive,
  IPrimitivePaneView,
  IPrimitivePaneRenderer,
  PrimitivePaneViewZOrder,
  SeriesAttachedParameter,
  Time,
  IChartApi,
  ISeriesApi,
  SeriesType,
} from 'lightweight-charts';
import { DensityProfile, SuperFibLevel, WeeklyFramework } from '../types/superfib';
import { fmtDateTRShort, fmtPrice, TF_COLORS, TF_SHORT } from '../utils/format';

export interface ChartCandlePoint {
  time: Time;
  date: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface MeasureState {
  startTime: Time;
  startPrice: number;
  startIdx: number;
  endTime: Time;
  endPrice: number;
  endIdx: number;
  locked: boolean;
}

export interface UserHLine {
  id: string;
  price: number;
}

export interface PrimitiveRenderData {
  mode: 'tt' | 'classic' | 'weighted';
  decimals: number;
  showSuperFib: boolean;
  levels: SuperFibLevel[]; // Already pre-filtered cleanly for chart display
  profile: DensityProfile | null;
  showProfile: boolean;
  weeklyFramework: WeeklyFramework;
  showEM: boolean;
  showPWC: boolean;
  showNWOG: boolean;
  showNDOG: boolean;
  enabledNdogDates: Record<string, boolean>;
  candles: ChartCandlePoint[];
  hoveredLevelId: string | null;
  selectedLevelId: string | null;
  userLines: UserHLine[];
  measure: MeasureState | null;
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function findXForDate(
  chart: IChartApi,
  candles: ChartCandlePoint[],
  dateStr: string,
  paneWidth: number
): number | null {
  if (!candles || candles.length === 0) return null;
  if (dateStr > candles[candles.length - 1].date) return null;
  const match = candles.find((c) => c.date >= dateStr);
  if (!match) return null;
  const x = chart.timeScale().timeToCoordinate(match.time);
  if (x === null) {
    const vis = chart.timeScale().getVisibleLogicalRange();
    if (vis) {
      const idx = candles.indexOf(match);
      if (idx < vis.from) return 0;
      if (idx > vis.to) return null;
    }
    return 0;
  }
  if (x > paneWidth + 40) return null;
  return Math.max(0, x);
}

/**
 * Background Renderer (drawn BEHIND candlesticks):
 * - Right-docked VRVP-style Horizontal Stacked SuperFib Density Bars (growing leftward from right axis!)
 * - Soft Weighted Zone Bands (Mode B)
 * - Soft EM Top-Bottom envelope
 * - NWOG & NDOG shaded boxes
 */
class SuperFibBackgroundRenderer implements IPrimitivePaneRenderer {
  private _primitive: SuperFibChartPrimitive;

  constructor(primitive: SuperFibChartPrimitive) {
    this._primitive = primitive;
  }

  draw(target: Parameters<IPrimitivePaneRenderer['draw']>[0]) {
    const chart = this._primitive.chart;
    const series = this._primitive.series;
    const data = this._primitive.data;
    if (!chart || !series || !data) return;

    target.useMediaCoordinateSpace((scope) => {
      const ctx = scope.context;
      const W = scope.mediaSize.width;
      const H = scope.mediaSize.height;

      // 1. Subtle EM Top–Bottom envelope
      if (data.showEM && data.weeklyFramework.em) {
        const emTop = data.weeklyFramework.em.levels.find((l) => l.id === '+1.0');
        const emBot = data.weeklyFramework.em.levels.find((l) => l.id === '-1.0');
        if (emTop && emBot) {
          const yTop = series.priceToCoordinate(emTop.price);
          const yBot = series.priceToCoordinate(emBot.price);
          if (yTop !== null && yBot !== null) {
            ctx.fillStyle = 'rgba(124, 58, 237, 0.035)';
            ctx.fillRect(0, Math.min(yTop, yBot), W, Math.abs(yBot - yTop));
          }
        }
      }

      // 2. SuperFib Golden-Yellow Zone Bands (matching TradingView 1:1)
      if (data.showSuperFib && data.mode === 'weighted') {
        for (const lv of data.levels) {
          const yHi = series.priceToCoordinate(lv.zoneHigh);
          const yLo = series.priceToCoordinate(lv.zoneLow);
          if (yHi === null || yLo === null) continue;
          const top = Math.min(yHi, yLo);
          const bot = Math.max(yHi, yLo);
          if (bot < -20 || top > H + 20) continue;

          const h = Math.max(4, bot - top);
          const isHot =
            data.hoveredLevelId === lv.id || data.selectedLevelId === lv.id;
          const isTop = lv.rank <= 4;
          ctx.fillStyle = isHot
            ? 'rgba(245, 190, 15, 0.30)'
            : isTop
            ? 'rgba(245, 190, 15, 0.22)'
            : 'rgba(245, 190, 15, 0.14)';
          ctx.fillRect(0, top, W, h);

          // Crisp golden top & bottom zone border lines
          ctx.strokeStyle = isHot
            ? 'rgba(180, 115, 0, 0.92)'
            : isTop
            ? 'rgba(217, 152, 6, 0.78)'
            : 'rgba(217, 152, 6, 0.52)';
          ctx.lineWidth = isHot ? 1.5 : isTop ? 1.15 : 0.85;
          ctx.setLineDash([]);
          ctx.beginPath();
          ctx.moveTo(0, top);
          ctx.lineTo(W, top);
          ctx.moveTo(0, top + h);
          ctx.lineTo(W, top + h);
          ctx.stroke();
        }
      }

      // 3. NWOG Shaded Box (Teal, matching pill dot)
      if (data.showNWOG && data.weeklyFramework.nwog) {
        const nw = data.weeklyFramework.nwog;
        const xStart = findXForDate(chart, data.candles, nw.startDate, W);
        const yHi = series.priceToCoordinate(nw.high);
        const yLo = series.priceToCoordinate(nw.low);
        const yCe = series.priceToCoordinate(nw.ce);
        if (xStart !== null && yHi !== null && yLo !== null) {
          const top = Math.min(yHi, yLo);
          const h = Math.max(3, Math.abs(yLo - yHi));
          const w = Math.max(8, W - xStart);

          ctx.fillStyle = 'rgba(13, 148, 136, 0.14)';
          ctx.fillRect(xStart, top, w, h);
          ctx.strokeStyle = 'rgba(13, 148, 136, 0.65)';
          ctx.lineWidth = 1;
          ctx.setLineDash([]);
          ctx.strokeRect(xStart, top, w, h);

          if (yCe !== null) {
            ctx.beginPath();
            ctx.strokeStyle = '#0f766e';
            ctx.lineWidth = 1.1;
            ctx.setLineDash([4, 3]);
            ctx.moveTo(xStart, yCe);
            ctx.lineTo(W, yCe);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }
      }

      // 4. NDOG Shaded Boxes (Rose/Pink, matching pill dot)
      if (data.showNDOG && data.weeklyFramework.ndogs.length > 0) {
        for (const nd of data.weeklyFramework.ndogs) {
          if (data.enabledNdogDates[nd.date] === false) continue;
          const xStart = findXForDate(chart, data.candles, nd.date, W);
          const yHi = series.priceToCoordinate(nd.high);
          const yLo = series.priceToCoordinate(nd.low);
          const yCe = series.priceToCoordinate(nd.ce);
          if (xStart === null || yHi === null || yLo === null) continue;
          const top = Math.min(yHi, yLo);
          const h = Math.max(2.5, Math.abs(yLo - yHi));
          const w = Math.max(8, W - xStart);

          ctx.fillStyle = 'rgba(225, 29, 72, 0.12)';
          ctx.fillRect(xStart, top, w, h);
          ctx.strokeStyle = 'rgba(225, 29, 72, 0.55)';
          ctx.lineWidth = 1;
          ctx.setLineDash([]);
          ctx.strokeRect(xStart, top, w, h);

          if (yCe !== null) {
            ctx.beginPath();
            ctx.strokeStyle = '#be123c';
            ctx.lineWidth = 1;
            ctx.setLineDash([3, 3]);
            ctx.moveTo(xStart, yCe);
            ctx.lineTo(W, yCe);
            ctx.stroke();
            ctx.setLineDash([]);
          }
        }
      }

      // 5. Right-Edge VRVP-Style Horizontal Stacked Density Profile Bars (Available in BOTH modes!)
      if (data.showProfile && data.profile && data.profile.px.length > 1) {
        const P = data.profile;
        const maxBarW = Math.min(108, Math.max(66, W * 0.11));

        // Bin profile into crisp 5px vertical buckets for sleek TradingView Volume-Profile bars
        const bucketH = 4.5;
        const nBuckets = Math.ceil(H / bucketH);
        const bD = new Float64Array(nBuckets);
        const bW = new Float64Array(nBuckets);
        const bM = new Float64Array(nBuckets);
        const bCnt = new Uint16Array(nBuckets);

        for (let i = 0; i < P.px.length; i++) {
          const y = series.priceToCoordinate(P.px[i]);
          if (y === null || y < 0 || y >= H) continue;
          const bi = Math.min(nBuckets - 1, Math.max(0, Math.floor(y / bucketH)));
          bD[bi] += P.D[i] || 0;
          bW[bi] += P.W[i] || 0;
          bM[bi] += P.M[i] || 0;
          bCnt[bi]++;
        }

        let maxTot = 0.05;
        for (let i = 0; i < nBuckets; i++) {
          if (bCnt[i] > 0) {
            bD[i] /= bCnt[i];
            bW[i] /= bCnt[i];
            bM[i] /= bCnt[i];
            const tot = bD[i] + bW[i] + bM[i];
            if (tot > maxTot) maxTot = tot;
          }
        }

        const scale = maxBarW / maxTot;
        for (let i = 0; i < nBuckets; i++) {
          if (bCnt[i] === 0) continue;
          const y = i * bucketH;
          const h = Math.max(1.5, bucketH - 1.2);

          // Stacked right-to-left from right border (W): Daily (purple) -> Weekly (teal) -> Monthly (orange)
          let cursorX = W;
          const wD = bD[i] * scale;
          if (wD > 0.5) {
            cursorX -= wD;
            ctx.fillStyle = 'rgba(167, 139, 250, 0.58)';
            ctx.fillRect(cursorX, y, wD, h);
          }
          const wW = bW[i] * scale;
          if (wW > 0.5) {
            cursorX -= wW;
            ctx.fillStyle = 'rgba(45, 212, 191, 0.70)';
            ctx.fillRect(cursorX, y, wW, h);
          }
          const wM = bM[i] * scale;
          if (wM > 0.5) {
            cursorX -= wM;
            ctx.fillStyle = 'rgba(245, 158, 11, 0.80)';
            ctx.fillRect(cursorX, y, wM, h);
          }
        }
      }
    });
  }
}

/**
 * Foreground Renderer (drawn cleanly ON TOP of candlesticks):
 * - Crisp non-overlapping SuperFib horizontal lines with LEFT pill (`3x`, `4x`, `#1`) & RIGHT price pill (`27.078,75`)
 * - Weekly EM lines, PWC line, NWOG/NDOG CE tags
 * - User horizontal lines & TradingView Measure/Ruler box
 */
class SuperFibForegroundRenderer implements IPrimitivePaneRenderer {
  private _primitive: SuperFibChartPrimitive;

  constructor(primitive: SuperFibChartPrimitive) {
    this._primitive = primitive;
  }

  draw(target: Parameters<IPrimitivePaneRenderer['draw']>[0]) {
    const chart = this._primitive.chart;
    const series = this._primitive.series;
    const data = this._primitive.data;
    if (!chart || !series || !data) return;

    target.useMediaCoordinateSpace((scope) => {
      const ctx = scope.context;
      const W = scope.mediaSize.width;
      const H = scope.mediaSize.height;
      ctx.textBaseline = 'middle';

      // Track left-side weekly badge Y positions so PWC and EM labels NEVER overlap vertically
      const placedWeeklyYs: number[] = [];

      // 1. PWC independent horizontal line (amber)
      if (data.showPWC && data.weeklyFramework.pwc) {
        const y = series.priceToCoordinate(data.weeklyFramework.pwc.price);
        if (y !== null && y >= 8 && y <= H - 8) {
          ctx.beginPath();
          ctx.strokeStyle = '#d97706';
          ctx.lineWidth = 1.4;
          ctx.setLineDash([6, 4]);
          ctx.moveTo(0, y);
          ctx.lineTo(W, y);
          ctx.stroke();
          ctx.setLineDash([]);

          placedWeeklyYs.push(y);
          const pwcDateTxt = data.weeklyFramework.pwc.date
            ? ` (${fmtDateTRShort(data.weeklyFramework.pwc.date)})`
            : '';
          const txt = `PWC${pwcDateTxt} · ${fmtPrice(data.weeklyFramework.pwc.price, data.decimals)}`;
          ctx.font = '700 10.5px "IBM Plex Mono", monospace';
          const bw = ctx.measureText(txt).width + 12;
          drawRoundedRect(ctx, 98, y - 9, bw, 18, 4);
          ctx.fillStyle = '#fffbeb';
          ctx.fill();
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 1;
          ctx.stroke();
          ctx.fillStyle = '#b45309';
          ctx.fillText(txt, 104, y + 0.5);
        }
      }

      // 2. Weekly EM lines (+2, +1.5, EM Top, +0.5, -0.5, EM Bottom, -1.5, -2)
      if (data.showEM && data.weeklyFramework.em) {
        for (const lv of data.weeklyFramework.em.levels) {
          if (lv.k === 0) continue; // PWC handled separately by its own toggle
          const y = series.priceToCoordinate(lv.price);
          if (y === null || y < 8 || y > H - 8) continue;

          const isPrimary = lv.kind === 'primary';
          const col = isPrimary ? '#7c3aed' : '#8b5cf6';

          ctx.beginPath();
          ctx.strokeStyle = col;
          ctx.lineWidth = isPrimary ? 1.45 : 1;
          ctx.setLineDash(isPrimary ? [] : [4, 4]);
          ctx.globalAlpha = isPrimary ? 0.88 : 0.65;
          ctx.moveTo(0, y);
          ctx.lineTo(W, y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;

          if (placedWeeklyYs.every((py) => Math.abs(py - y) >= 22)) {
            placedWeeklyYs.push(y);
            const txt = `${lv.shortLabel} · ${fmtPrice(lv.price, data.decimals)}`;
            ctx.font = `${isPrimary ? 700 : 600} 10px "IBM Plex Mono", monospace`;
            const bw = ctx.measureText(txt).width + 12;
            const bx = 98;
            drawRoundedRect(ctx, bx, y - 8.5, bw, 17, 4);
            ctx.fillStyle = isPrimary ? '#f5f3ff' : 'rgba(255,255,255,0.92)';
            ctx.fill();
            ctx.strokeStyle = col;
            ctx.lineWidth = 0.9;
            ctx.stroke();
            ctx.fillStyle = '#6d28d9';
            ctx.fillText(txt, bx + 6, y + 0.5);
          }
        }
      }

      // 3. SuperFib Horizontal Lines + Signature Left Badge + Right Price Badge
      if (data.showSuperFib && data.levels.length > 0) {
        // Compute deterministic visible set first so hovering a plotted line NEVER shifts/flickers other lines!
        const placedYs: number[] = [];
        const activeToDraw: Array<{ lv: SuperFibLevel; y: number; isHot: boolean }> = [];
        const drawnIds = new Set<string>();

        for (const lv of data.levels) {
          const y = series.priceToCoordinate(lv.price);
          if (y === null || y < 14 || y > H - 14) continue;
          if (placedYs.every((py) => Math.abs(py - y) >= 52)) {
            const isHot = lv.id === data.hoveredLevelId || lv.id === data.selectedLevelId;
            placedYs.push(y);
            drawnIds.add(lv.id);
            activeToDraw.push({ lv, y, isHot });
          }
        }

        // If hovering/selecting a level from the sidebar that wasn't in the base spaced set, overlay it cleanly
        for (const lv of data.levels) {
          const isHot = lv.id === data.hoveredLevelId || lv.id === data.selectedLevelId;
          if (!isHot || drawnIds.has(lv.id)) continue;
          const y = series.priceToCoordinate(lv.price);
          if (y === null || y < 10 || y > H - 10) continue;
          drawnIds.add(lv.id);
          activeToDraw.push({ lv, y, isHot: true });
        }

        // Store plotted IDs on primitive for hit-testing consistency
        this._primitive.plottedLevelIds = drawnIds;

        // Draw non-hot first, hot last
        activeToDraw.sort((a, b) => Number(a.isHot) - Number(b.isHot));

        for (const { lv, y, isHot } of activeToDraw) {
          const isTT = data.mode === 'tt';
          const isClassic = data.mode === 'classic';

          // Authentic TT video colors:
          // - TT Modu: D+W Confluence = Gold/Amber (#d97706), Weekly = Crimson Red (#dc2626), Daily = Royal Blue (#2563eb)
          // - Klasik: Royal Blue (#2563eb)
          // - Ağırlıklı: M=Turuncu, W=Turkuaz, D=Açık Mor
          let lineCol = '#2563eb';
          let pillFill = '#1d4ed8';
          let rightPillBg = '#eff6ff';
          let rightPillText = '#1d4ed8';
          let leftTxt = `${lv.repeatCount}x`;

          if (isTT) {
            const pool = lv.ttPool || 'D';
            if (pool.includes('+')) {
              lineCol = '#d97706';
              pillFill = '#b45309';
              rightPillBg = '#fffbeb';
              rightPillText = '#b45309';
              leftTxt = `${pool} ★`;
            } else if (pool === 'M') {
              lineCol = '#ea580c';
              pillFill = '#c2410c';
              rightPillBg = '#fff7ed';
              rightPillText = '#c2410c';
              leftTxt = `M ${lv.repeatCount}x`;
            } else if (pool === 'W') {
              lineCol = '#dc2626';
              pillFill = (lv.repeatCount || 2) >= 3 ? '#991b1b' : '#dc2626';
              rightPillBg = '#fef2f2';
              rightPillText = '#b91c1c';
              leftTxt = `W ${lv.repeatCount}x`;
            } else {
              lineCol = '#2563eb';
              pillFill = (lv.repeatCount || 3) >= 4 ? '#1e40af' : '#2563eb';
              rightPillBg = '#eff6ff';
              rightPillText = '#1d4ed8';
              leftTxt = `D ${lv.repeatCount}x`;
            }
          } else if (!isClassic) {
            lineCol = '#ca8a04';
            pillFill = '#f5be0f';
            rightPillBg = '#fef3c7';
            rightPillText = '#92400e';
            leftTxt = `#${lv.rank} (${lv.score.toFixed(1)}·${TF_SHORT[lv.dominantTf]})`;
          }

          // Crisp horizontal dashed center line spanning full chart pane
          const isTTConfluence = isTT && Boolean(lv.ttPool?.includes('+'));
          ctx.beginPath();
          ctx.strokeStyle = lineCol;
          ctx.lineWidth = isHot
            ? 2.2
            : isTTConfluence
            ? 2.0
            : isTT && lv.ttPool === 'M'
            ? 1.75
            : isTT && lv.ttPool === 'W'
            ? (lv.repeatCount || 2) >= 3
              ? 1.7
              : 1.35
            : isTT
            ? (lv.repeatCount || 3) >= 4
              ? 1.45
              : 1.05
            : isClassic
            ? 1.15
            : lv.rank <= 4
            ? 1.25
            : 0.95;
          ctx.setLineDash(
            isHot || isClassic || (isTT && (isTTConfluence || lv.ttPool !== 'D' || (lv.repeatCount || 0) >= 4))
              ? []
              : [5, 4]
          );
          ctx.globalAlpha = isHot ? 1 : !isTT && !isClassic ? 0.78 : isTTConfluence || (isTT && lv.ttPool === 'M') ? 1 : isTT && lv.ttPool === 'D' ? 0.72 : 0.85;
          ctx.moveTo(0, y);
          ctx.lineTo(W, y);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.globalAlpha = 1;

          // LEFT solid pill badge, shifting clear of bottom-left TV logo
          ctx.font = '700 10.5px "IBM Plex Mono", monospace';
          const ltw = ctx.measureText(leftTxt).width;
          const lbw = Math.max(28, ltw + 12);
          const lbh = 18;
          const lx = y > H - 44 ? 50 : 10;
          drawRoundedRect(ctx, lx, y - lbh / 2, lbw, lbh, 5);
          ctx.fillStyle = pillFill;
          ctx.fill();
          ctx.fillStyle = !isTT && !isClassic ? '#1c1917' : '#ffffff';
          ctx.textAlign = 'center';
          ctx.fillText(leftTxt, lx + lbw / 2, y + 0.5);
          ctx.textAlign = 'left';

          // RIGHT clean price pill (`27.078,75`), sitting just left of the right edge
          const priceTxt = fmtPrice(lv.price, data.decimals);
          ctx.font = '700 10.5px "IBM Plex Mono", monospace';
          const ptw = ctx.measureText(priceTxt).width;
          const pbw = ptw + 12;
          const pbh = 18;
          const pbx = W - pbw - 6;
          drawRoundedRect(ctx, pbx, y - pbh / 2, pbw, pbh, 5);
          ctx.fillStyle = isHot ? pillFill : rightPillBg;
          ctx.fill();
          if (!isHot) {
            ctx.strokeStyle = hexToRgba(lineCol, 0.35);
            ctx.lineWidth = 0.85;
            ctx.stroke();
          }
          ctx.fillStyle = isHot ? (!isTT && !isClassic ? '#1c1917' : '#ffffff') : rightPillText;
          ctx.fillText(priceTxt, pbx + 6, y + 0.5);
        }
      } else {
        this._primitive.plottedLevelIds = new Set();
      }

      // 4. NWOG & NDOG clean labels
      if (data.showNWOG && data.weeklyFramework.nwog) {
        const nw = data.weeklyFramework.nwog;
        const xStart = findXForDate(chart, data.candles, nw.startDate, W);
        const yHi = series.priceToCoordinate(nw.high);
        if (xStart !== null && yHi !== null && yHi > 18 && yHi < H - 10) {
          const txt = `NWOG CE ${fmtPrice(nw.ce, data.decimals)}`;
          ctx.font = '700 10px "IBM Plex Mono", monospace';
          const bw = ctx.measureText(txt).width + 10;
          const bx = Math.min(W - bw - 80, Math.max(52, xStart + 4));
          drawRoundedRect(ctx, bx, yHi - 19, bw, 16, 4);
          ctx.fillStyle = '#f0fdfa';
          ctx.fill();
          ctx.strokeStyle = '#0d9488';
          ctx.lineWidth = 0.9;
          ctx.stroke();
          ctx.fillStyle = '#0f766e';
          ctx.fillText(txt, bx + 5, yHi - 11);
        }
      }

      if (data.showNDOG && data.weeklyFramework.ndogs.length > 0) {
        for (const nd of data.weeklyFramework.ndogs) {
          if (data.enabledNdogDates[nd.date] === false) continue;
          const xStart = findXForDate(chart, data.candles, nd.date, W);
          const yHi = series.priceToCoordinate(nd.high);
          if (xStart === null || yHi === null || yHi < 16 || yHi > H - 10) continue;
          const txt = `NDOG ${nd.dayShort} · ${fmtPrice(nd.ce, data.decimals)}`;
          ctx.font = '700 10px "IBM Plex Mono", monospace';
          const bw = ctx.measureText(txt).width + 8;
          const bx = Math.min(W - bw - 80, Math.max(52, xStart + 4));
          drawRoundedRect(ctx, bx, yHi - 17, bw, 15, 3);
          ctx.fillStyle = '#fff1f2';
          ctx.fill();
          ctx.strokeStyle = '#e11d48';
          ctx.lineWidth = 0.8;
          ctx.stroke();
          ctx.fillStyle = '#be123c';
          ctx.fillText(txt, bx + 4, yHi - 9.5);
        }
      }

      // 5. User Custom Horizontal Lines
      for (const ul of data.userLines) {
        const y = series.priceToCoordinate(ul.price);
        if (y === null || y < 0 || y > H) continue;
        ctx.beginPath();
        ctx.strokeStyle = '#0f172a';
        ctx.lineWidth = 1.3;
        ctx.setLineDash([7, 4]);
        ctx.moveTo(0, y);
        ctx.lineTo(W, y);
        ctx.stroke();
        ctx.setLineDash([]);

        const txt = `Çizgim · ${fmtPrice(ul.price, data.decimals)}`;
        ctx.font = '700 10.5px "IBM Plex Mono", monospace';
        const bw = ctx.measureText(txt).width + 12;
        drawRoundedRect(ctx, W / 2 - bw / 2, y - 9, bw, 18, 4);
        ctx.fillStyle = '#0f172a';
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillText(txt, W / 2 - bw / 2 + 6, y + 0.5);
      }

      // 6. TradingView Measure / Ruler Box
      if (data.measure) {
        const m = data.measure;
        const x1 = chart.timeScale().timeToCoordinate(m.startTime);
        const x2 = chart.timeScale().timeToCoordinate(m.endTime);
        const y1 = series.priceToCoordinate(m.startPrice);
        const y2 = series.priceToCoordinate(m.endPrice);
        if (x1 !== null && x2 !== null && y1 !== null && y2 !== null) {
          const rx = Math.min(x1, x2);
          const ry = Math.min(y1, y2);
          const rw = Math.max(2, Math.abs(x2 - x1));
          const rh = Math.max(2, Math.abs(y2 - y1));
          const diff = m.endPrice - m.startPrice;
          const pct = m.startPrice > 0 ? (diff / m.startPrice) * 100 : 0;
          const barsDiff = Math.abs(m.endIdx - m.startIdx);
          const isUp = diff >= 0;
          const strokeCol = isUp ? '#2563eb' : '#e11d48';
          const fillCol = isUp ? 'rgba(37, 99, 235, 0.13)' : 'rgba(225, 29, 72, 0.13)';

          ctx.fillStyle = fillCol;
          ctx.fillRect(rx, ry, rw, rh);
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = 1.3;
          ctx.strokeRect(rx, ry, rw, rh);

          ctx.beginPath();
          ctx.strokeStyle = strokeCol;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.moveTo(rx, ry + rh / 2);
          ctx.lineTo(rx + rw, ry + rh / 2);
          ctx.moveTo(rx + rw / 2, ry);
          ctx.lineTo(rx + rw / 2, ry + rh);
          ctx.stroke();
          ctx.setLineDash([]);

          const label = `${diff >= 0 ? '+' : ''}${fmtPrice(diff, data.decimals)} p (${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%) · ${barsDiff} mum`;
          ctx.font = '700 11px "IBM Plex Mono", monospace';
          const bw = ctx.measureText(label).width + 16;
          const bh = 22;
          const bx = Math.min(W - bw - 8, Math.max(8, rx + rw / 2 - bw / 2));
          const by = isUp ? Math.max(8, ry - bh - 6) : Math.min(H - bh - 8, ry + rh + 6);
          drawRoundedRect(ctx, bx, by, bw, bh, 6);
          ctx.fillStyle = strokeCol;
          ctx.fill();
          ctx.fillStyle = '#ffffff';
          ctx.fillText(label, bx + 8, by + bh / 2 + 0.5);
        }
      }
    });
  }
}

class SuperFibPaneView implements IPrimitivePaneView {
  private _renderer: IPrimitivePaneRenderer;
  private _zOrder: PrimitivePaneViewZOrder;

  constructor(renderer: IPrimitivePaneRenderer, zOrder: PrimitivePaneViewZOrder) {
    this._renderer = renderer;
    this._zOrder = zOrder;
  }

  zOrder(): PrimitivePaneViewZOrder {
    return this._zOrder;
  }

  renderer(): IPrimitivePaneRenderer {
    return this._renderer;
  }
}

export class SuperFibChartPrimitive implements ISeriesPrimitive<Time> {
  public chart: IChartApi | null = null;
  public series: ISeriesApi<SeriesType> | null = null;
  public data: PrimitiveRenderData | null = null;
  public plottedLevelIds: Set<string> = new Set();
  private _requestUpdate: (() => void) | null = null;
  private _paneViews: IPrimitivePaneView[];

  constructor() {
    this._paneViews = [
      new SuperFibPaneView(new SuperFibBackgroundRenderer(this), 'bottom'),
      new SuperFibPaneView(new SuperFibForegroundRenderer(this), 'top'),
    ];
  }

  attached(param: SeriesAttachedParameter<Time>) {
    this.chart = param.chart;
    this.series = param.series;
    this._requestUpdate = param.requestUpdate;
  }

  detached() {
    this.chart = null;
    this.series = null;
    this._requestUpdate = null;
  }

  updateData(next: PrimitiveRenderData) {
    this.data = next;
    this._requestUpdate?.();
  }

  paneViews(): readonly IPrimitivePaneView[] {
    return this._paneViews;
  }

  hitTestLevel(yPx: number, thresholdPx = 9): SuperFibLevel | null {
    if (!this.series || !this.data || !this.data.showSuperFib) return null;
    let best: SuperFibLevel | null = null;
    let bestDist = thresholdPx;
    for (const lv of this.data.levels) {
      if (this.plottedLevelIds.size > 0 && !this.plottedLevelIds.has(lv.id)) continue;
      const y = this.series.priceToCoordinate(lv.price);
      if (y === null) continue;
      const d = Math.abs(y - yPx);
      if (d <= bestDist) {
        bestDist = d;
        best = lv;
      }
    }
    return best;
  }
}
