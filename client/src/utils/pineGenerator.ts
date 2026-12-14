import { SuperFibLevel } from '../types/superfib';
import { TF_SHORT } from './format';

export interface PineExportOptions {
  symbol: string;
  mode: 'tt' | 'classic' | 'weighted';
  levels: SuperFibLevel[];
  currentPrice: number;
  pwcPrice: number | null;
  decimals: number;
  asOfDate: string;
}

/**
 * Generates a pure, zero-calculation, zero-lag TradingView Pine Script v5 indicator
 * that draws the EXACT SuperFib levels & PWC currently shown on our website.
 * - No EM, no request.security, no heavy loops (runs ONCE on barstate.islast).
 * - Lines extend infinitely to the left (`extend.left`) and stop a few bars past price (`bar_index + i_rightBars`).
 * - Labels align cleanly on the right end (`label.style_label_left`).
 */
export function generateTradingViewPineScript({
  symbol,
  mode,
  levels,
  currentPrice,
  pwcPrice,
  decimals,
  asOfDate,
}: PineExportOptions): string {
  const safeDecimals = Math.max(2, decimals);
  const sorted = levels
    .slice()
    .sort((a, b) => Math.abs(a.price - currentPrice) - Math.abs(b.price - currentPrice))
    .slice(0, 180);

  // Classify each level into pool code:
  // In TT mode:       3 = D+W ★ (Altın), 2 = W (Kırmızı), 1 = D (Mavi)
  // In Weighted mode: 3 = Aylık (Turuncu/Altın), 2 = Haftalık (Kırmızı/Turkuaz), 1 = Günlük (Mavi)
  // In Classic mode:  3 = 4x+ (Altın), 2 = 3x (Kırmızı), 1 = 2x (Mavi)
  const items = sorted.map((lv) => {
    const px = lv.price.toFixed(safeDecimals);
    let pool = 1;
    let tag = '';

    if (mode === 'tt') {
      if (lv.ttPool === 'D+W' || lv.isMajor) {
        pool = 3;
        tag =
          lv.ttPool === 'D+W'
            ? `MAJOR ★  ${px}`
            : `MAJOR ${lv.ttPool || 'W'} ${lv.repeatCount || 4}x  ${px}`;
      } else if (lv.ttPool === 'W') {
        pool = 2;
        tag = `W ${lv.repeatCount || 3}x  ${px}`;
      } else {
        pool = 1;
        tag = `D ${lv.repeatCount || 3}x  ${px}`;
      }
    } else if (mode === 'weighted') {
      pool = lv.dominantTf === 'M' ? 3 : lv.dominantTf === 'W' ? 2 : 1;
      tag = `#${lv.rank} ${TF_SHORT[lv.dominantTf]}  ${px}`;
    } else {
      const rep = lv.repeatCount || 2;
      pool = rep >= 4 ? 3 : rep === 3 ? 2 : 1;
      tag = `${rep}x  ${px}`;
    }
    return { px, pool, tag };
  });

  // Chunk into clean 20-item single-line array.from() calls (zero Pine continuation indent issues!)
  const CHUNK = 20;
  const batchBlocks: string[] = [];
  for (let i = 0; i < items.length; i += CHUNK) {
    const slice = items.slice(i, i + CHUNK);
    const idx = Math.floor(i / CHUNK) + 1;
    const pxs = slice.map((x) => x.px).join(', ');
    const pls = slice.map((x) => x.pool).join(', ');
    const tgs = slice.map((x) => `"${x.tag.replace(/"/g, '')}"`).join(', ');
    batchBlocks.push(
      [
        `    array<float>  p${idx} = array.from(${pxs})`,
        `    array<int>    g${idx} = array.from(${pls})`,
        `    array<string> t${idx} = array.from(${tgs})`,
        `    f_draw_batch(drawnLines, drawnLabels, p${idx}, g${idx}, t${idx}, xEnd, i_bandPct, i_showDW, i_showW, i_showD, i_colDW, i_colW, i_colD, isPill, lblSize)`,
      ].join('\n')
    );
  }

  const pwcDefault = pwcPrice !== null && Number.isFinite(pwcPrice) ? pwcPrice.toFixed(safeDecimals) : '0.0';
  const modeLabel = mode === 'tt' ? 'TT Modu' : mode === 'weighted' ? 'Ağırlıklı' : 'Klasik';
  const lblGroup3 =
    mode === 'tt'
      ? 'MAJOR ★ Seviyeler Göster (Altın)'
      : mode === 'weighted'
      ? 'Aylık Bölgeler Göster (Altın)'
      : '4x+ Seviyeleri Göster (Altın)';
  const lblGroup2 =
    mode === 'tt'
      ? 'Weekly SuperFib Göster (Kırmızı)'
      : mode === 'weighted'
      ? 'Haftalık Bölgeler Göster (Kırmızı)'
      : '3x Seviyeleri Göster (Kırmızı)';
  const lblGroup1 =
    mode === 'tt'
      ? 'Daily SuperFib Göster (Mavi)'
      : mode === 'weighted'
      ? 'Günlük Bölgeler Göster (Mavi)'
      : '2x Seviyeleri Göster (Mavi)';

  return `//@version=5
indicator("SuperFib — ${symbol} ${modeLabel} (${asOfDate})", shorttitle="TT SuperFib", overlay=true, max_lines_count=500, max_labels_count=500)

// ============================================================================
// SAF ÇİZİCİ (Hesaplama YOK · EM YOK · Sitedeki Birebir Değerler · 0 Kasma)
// Kaynak: superfib-nq.vercel.app | ${symbol} · ${modeLabel} · ${items.length} Seviye (${asOfDate})
// ============================================================================
bool   i_showDW    = input.bool(true,  "${lblGroup3}")
bool   i_showW     = input.bool(true,  "${lblGroup2}")
bool   i_showD     = input.bool(${mode === 'tt' ? 'false' : 'true'},  "${lblGroup1}")
bool   i_showPWC   = input.bool(true,  "PWC Göster (Site / em-week.vercel.app)")
float  i_pwcVal    = input.float(${pwcDefault}, "PWC Değeri (0 = Kapalı)", minval=0.0, step=0.01)
float  i_bandPct   = input.float(5.0,  "Görünür Mesafe Bandı (±%)", minval=1.0, maxval=50.0, step=0.5)
int    i_rightBars = input.int(8,      "Fiyattan Sağa Uzama (Mum Sayısı)", minval=1, maxval=60)
string i_lblStyle  = input.string("Sade Kapsül", "Yazı Stili", options=["Sade Kapsül", "Şeffaf Metin"])
string i_lblSize   = input.string("Küçük", "Yazı Boyutu", options=["Çok Küçük", "Küçük", "Normal"])

color  i_colDW     = input.color(color.rgb(217, 119, 6), "Altın (D+W ★)")
color  i_colW      = input.color(color.rgb(220, 38, 38), "Kırmızı (Weekly)")
color  i_colD      = input.color(color.rgb(37, 99, 235), "Mavi (Daily)")
color  i_colPWC    = input.color(color.rgb(217, 119, 6), "Amber (PWC)")

var array<line>  drawnLines  = array.new<line>()
var array<label> drawnLabels = array.new<label>()
var int lastBar = -1

string lblSize = i_lblSize == "Çok Küçük" ? size.tiny : i_lblSize == "Normal" ? size.normal : size.small
bool   isPill  = i_lblStyle == "Sade Kapsül"

f_draw_one(array<line> lns, array<label> lbs, float px, string txt, color col, int lw, string lstyle, int xEnd, bool usePill, string lsz) =>
    line ln = line.new(x1=math.max(0, bar_index - 1), y1=px, x2=xEnd, y2=px, xloc=xloc.bar_index, extend=extend.left, color=col, style=lstyle, width=lw)
    color bg = usePill ? color.new(col, 12) : color.new(color.white, 100)
    color fg = usePill ? color.white : col
    label lb = label.new(x=xEnd, y=px, text=txt, xloc=xloc.bar_index, yloc=yloc.price, color=bg, textcolor=fg, style=label.style_label_left, size=lsz)
    array.push(lns, ln)
    array.push(lbs, lb)

f_draw_batch(array<line> lns, array<label> lbs, array<float> pxs, array<int> pls, array<string> tgs, int xEnd, float bandPct, bool sDW, bool sW, bool sD, color cDW, color cW, color cD, bool usePill, string lsz) =>
    for i = 0 to array.size(pxs) - 1
        float px = array.get(pxs, i)
        int   pl = array.get(pls, i)
        bool  ok = (pl == 3 and sDW) or (pl == 2 and sW) or (pl == 1 and sD)
        if ok and math.abs(px - close) / math.max(close, 1.0) * 100.0 <= bandPct
            color c  = pl == 3 ? cDW : pl == 2 ? cW : cD
            int   lw = pl == 3 ? 2 : 1
            f_draw_one(lns, lbs, px, array.get(tgs, i), c, lw, line.style_solid, xEnd, usePill, lsz)

if barstate.islast and bar_index != lastBar
    lastBar := bar_index
    if array.size(drawnLines) > 0
        for i = 0 to array.size(drawnLines) - 1
            line.delete(array.get(drawnLines, i))
        array.clear(drawnLines)
    if array.size(drawnLabels) > 0
        for i = 0 to array.size(drawnLabels) - 1
            label.delete(array.get(drawnLabels, i))
        array.clear(drawnLabels)

    int xEnd = bar_index + i_rightBars

${batchBlocks.join('\n\n')}

    if i_showPWC and i_pwcVal > 0.0
        f_draw_one(drawnLines, drawnLabels, i_pwcVal, "PWC  " + str.tostring(i_pwcVal, "#.00"), i_colPWC, 1, line.style_dashed, xEnd, isPill, lblSize)
`;
}
