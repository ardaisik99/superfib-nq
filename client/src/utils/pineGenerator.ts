import { SuperFibLevel } from '../types/superfib';
import { TF_SHORT } from './format';

export interface PineExportOptions {
  symbol: string;
  mode: 'tt' | 'classic' | 'weighted';
  levels: SuperFibLevel[];
  currentPrice: number;
  pwcPrice: number | null;
  emPoints?: number | null;
  decimals: number;
  asOfDate: string;
}

/**
 * Generates a fast, zero-lag TradingView Pine Script v5 indicator (`barstate.islast` only)
 * using the EXACT SuperFib levels & PWC from our site — PLUS two smart TradingView-side
 * chart-filtering features requested for cleaner execution (without altering TT Modu calculations):
 *
 * 1. Yakın Çizgileri Bölge (Alan/Kutu) Yap (`i_mergeZones`):
 *    Automatically merges adjacent SuperFib lines within `i_zoneGapPct` (default 0.20% ≈ 50 NQ pts)
 *    into a single clean left-extended shaded zone box (`box.new`) with one right-aligned label.
 * 2. POI (Önemli Nokta) Çakışma Analizi & Filtresi (`i_poiOnly`):
 *    Tracks live chart POIs directly from chart bars (zero `request.security`, zero lag):
 *    - PWC, PDH / PDL, PWH / PWL, Swing High / Swing Low pivots, and Unmitigated FVGs.
 *    Tags matching levels/zones with `[PDH]`, `[PDL]`, `[PWH]`, `[PWL]`, `[PWC]`, `[FVG]`, `[SWING]`,
 *    and when `i_poiOnly` is toggled ON, hides standalone lines so ONLY POI-backed zones remain!
 */
export function generateTradingViewPineScript({
  symbol,
  mode,
  levels,
  currentPrice,
  pwcPrice,
  emPoints = null,
  decimals,
  asOfDate,
}: PineExportOptions): string {
  const safeDecimals = Math.max(2, decimals);
  const sorted = levels
    .slice()
    .sort((a, b) => Math.abs(a.price - currentPrice) - Math.abs(b.price - currentPrice))
    .slice(0, 180);

  // Pool codes:
  // TT Modu:   3 = Çakışma ★ / Monthly 2x+, 2 = Weekly 2x+, 1 = Daily 3x+
  // Ağırlıklı: 3 = Aylık,                   2 = Haftalık,   1 = Günlük
  // Klasik:    3 = 4x+,                     2 = 3x,         1 = 2x
  const items = sorted.map((lv) => {
    const px = lv.price.toFixed(safeDecimals);
    let pool = 1;
    let tag = '';

    if (mode === 'tt') {
      const p = lv.ttPool || 'D';
      if (p.includes('+') || p === 'M') {
        pool = 3;
        tag = p.includes('+') ? `${p} ★  ${px}` : `M ${lv.repeatCount || 2}x  ${px}`;
      } else if (p === 'W') {
        pool = 2;
        tag = `W ${lv.repeatCount || 2}x  ${px}`;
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
    const pxs = slice.map((x) => x.px).join(', ');
    const pls = slice.map((x) => x.pool).join(', ');
    const tgs = slice.map((x) => `"${x.tag.replace(/"/g, '')}"`).join(', ');
    batchBlocks.push(
      `    f_collect_batch(allPx, allPl, allTg, array.from(${pxs}), array.from(${pls}), array.from(${tgs}), i_bandPct, i_showDW, i_showW, i_showD)`
    );
  }

  const pwcDefault =
    pwcPrice !== null && Number.isFinite(pwcPrice) ? pwcPrice.toFixed(safeDecimals) : '0.0';
  const emDefault =
    emPoints !== null && Number.isFinite(emPoints) && emPoints > 0 ? emPoints.toFixed(2) : '0.0';
  const modeLabel = mode === 'tt' ? 'TT Modu' : mode === 'weighted' ? 'Ağırlıklı' : 'Klasik';
  const lblGroup3 =
    mode === 'tt'
      ? 'Çakışma ★ & Monthly 2x+ Göster (Altın)'
      : mode === 'weighted'
      ? 'Aylık Bölgeler Göster (Altın)'
      : '4x+ Seviyeleri Göster (Altın)';
  const lblGroup2 =
    mode === 'tt'
      ? 'Weekly 2x+ SuperFib Göster (Kırmızı)'
      : mode === 'weighted'
      ? 'Haftalık Bölgeler Göster (Kırmızı)'
      : '3x Seviyeleri Göster (Kırmızı)';
  const lblGroup1 =
    mode === 'tt'
      ? 'Daily 3x+ SuperFib Göster (Mavi)'
      : mode === 'weighted'
      ? 'Günlük Bölgeler Göster (Mavi)'
      : '2x Seviyeleri Göster (Mavi)';

  return `//@version=5
indicator("SuperFib POI — ${symbol} ${modeLabel} (${asOfDate})", shorttitle="TT SuperFib POI", overlay=true, max_lines_count=500, max_labels_count=500, max_boxes_count=500)

// ============================================================================
// AKILLI ÇİZİCİ: Sitedeki Birebir ${modeLabel} Değerleri + Bölge Birleştirme + POI Filtresi
// Kaynak: superfib-nq.vercel.app | ${symbol} · ${modeLabel} · ${items.length} Seviye (${asOfDate})
// EM YOK · request.security YOK · Sadece barstate.islast'ta çizim (0 Kasma)
// ============================================================================
string GRP_FILT = "1. Akıllı Bölge & POI Filtresi"
bool   i_mergeZones = input.bool(true,  "Yakın Çizgileri Tek Alan (Bölge) Yap", group=GRP_FILT)
float  i_zoneGapPct = input.float(0.15, "Bölge Birleştirme Eşiği (%)", minval=0.02, maxval=1.00, step=0.01, group=GRP_FILT, tooltip="Birbirine bu yüzde içindeki yakın çizgileri tek yarı-şeffaf kutu (alan) yapar. NQ'da %0.15 ≈ 39 puan.")
float  i_maxZonePct = input.float(0.25, "Maksimum Kutu Genişliği (%)", minval=0.05, maxval=1.50, step=0.05, group=GRP_FILT, tooltip="Zincirleme dev kutu oluşmaması için tek bir bölgenin üst sınır genişliği (NQ'da %0.25 ≈ 65 puan).")
bool   i_poiOnly    = input.bool(false, "Sadece POI Çakışanları Göster (Sade Mod)", group=GRP_FILT, tooltip="Açıksa yalnızca PDH/PDL, PWH/PWL, PWC, alınmamış Swing H/L veya açık FVG ile çakışan SuperFib çizgi/bölgelerini gösterir.")
float  i_poiTolPct  = input.float(0.10, "POI Çakışma Toleransı (%)", minval=0.02, maxval=0.50, step=0.02, group=GRP_FILT, tooltip="Bir SuperFib çizgisi/bölgesi POI'ye bu mesafe içindeyse çakışma etiketi alır. NQ'da %0.10 ≈ 26 puan.")
bool   i_poiPDHL    = input.bool(true,  "POI: PDH / PDL & PWH / PWL", group=GRP_FILT)
bool   i_poiEM      = input.bool(true,  "POI: Haftalık EM Çakışması (±0.5 / ±1 / ±1.5 / ±2)", group=GRP_FILT, tooltip="Grafiğe EM çizgisi çizmez; sadece EM seviyelerine denk gelen SuperFib'leri [EM TOP / +0.5 EM / EM BOT] diye işaretler.")
bool   i_poiSwing   = input.bool(true,  "POI: Alınmamış (Unswept) Swing H/L", group=GRP_FILT)
bool   i_fvg15m     = input.bool(true,  "POI: 15dk FVG (min %0.06)", group=GRP_FILT, tooltip="1dk/5dk küçük FVG gürültüleri alınmaz; en düşük 15dk ve üzeri anlamlı FVG'ler izlenir.")
bool   i_fvg1h      = input.bool(true,  "POI: 1S FVG (min %0.08)", group=GRP_FILT)
bool   i_fvg4h      = input.bool(true,  "POI: 4S FVG (min %0.10)", group=GRP_FILT)
bool   i_fvg1d      = input.bool(true,  "POI: 1G FVG (min %0.12)", group=GRP_FILT)
int    i_pivLen     = input.int(5,      "Swing Pivot Hassasiyeti (Sağ/Sol Mum)", minval=2, maxval=20, group=GRP_FILT)

string GRP_POOL = "2. SuperFib Havuzları & PWC"
bool   i_showDW    = input.bool(true,  "${lblGroup3}", group=GRP_POOL)
bool   i_showW     = input.bool(true,  "${lblGroup2}", group=GRP_POOL)
bool   i_showD     = input.bool(${mode === 'tt' ? 'false' : 'true'}, "${lblGroup1}", group=GRP_POOL)
bool   i_showPWC   = input.bool(true,  "PWC Göster (Site / em-week.vercel.app)", group=GRP_POOL)
float  i_pwcVal    = input.float(${pwcDefault}, "PWC Değeri (0 = Kapalı)", minval=0.0, step=0.01, group=GRP_POOL)
float  i_emPts     = input.float(${emDefault}, "Haftalık EM Puanı (Sadece POI · Çizgi Çizmez)", minval=0.0, step=0.01, group=GRP_POOL)
float  i_bandPct   = input.float(5.0,  "Görünür Mesafe Bandı (±%)", minval=1.0, maxval=50.0, step=0.5, group=GRP_POOL)

string GRP_STYLE = "3. Görünüm"
int    i_rightBars = input.int(8,      "Fiyattan Sağa Uzama (Mum Sayısı)", minval=1, maxval=60, group=GRP_STYLE)
string i_lblStyle  = input.string("Sade Kapsül", "Yazı Stili", options=["Sade Kapsül", "Şeffaf Metin"], group=GRP_STYLE)
string i_lblSize   = input.string("Çok Küçük",   "Yazı Boyutu", options=["Çok Küçük", "Küçük", "Normal"], group=GRP_STYLE)
color  i_colDW     = input.color(color.rgb(217, 119, 6), "Altın (Çakışma / Monthly)", group=GRP_STYLE)
color  i_colW      = input.color(color.rgb(220, 38, 38), "Kırmızı (Weekly)", group=GRP_STYLE)
color  i_colD      = input.color(color.rgb(37, 99, 235), "Mavi (Daily)", group=GRP_STYLE)
color  i_colPWC    = input.color(color.rgb(217, 119, 6), "Amber (PWC)", group=GRP_STYLE)

// ============================================================================
// HAFİF GERÇEK ZAMANLI POI İZLEYİCİ (0 request.security · O(1) bellek)
// ============================================================================
var float curDayH = na
var float curDayL = na
var float pdh     = na
var float pdl     = na
if timeframe.change("D")
    pdh := curDayH
    pdl := curDayL
    curDayH := high
    curDayL := low
else
    curDayH := na(curDayH) ? high : math.max(curDayH, high)
    curDayL := na(curDayL) ? low  : math.min(curDayL, low)

var float curWkH = na
var float curWkL = na
var float pwh    = na
var float pwl    = na
if timeframe.change("W")
    pwh := curWkH
    pwl := curWkL
    curWkH := high
    curWkL := low
else
    curWkH := na(curWkH) ? high : math.max(curWkH, high)
    curWkL := na(curWkL) ? low  : math.min(curWkL, low)

// Alınmamış (Unswept) Swing High / Low POI havuzu (kırılan/alınan eski tepeler otomatik silinir!)
var array<float> swingHs = array.new<float>()
var array<float> swingLs = array.new<float>()
int shi = array.size(swingHs) - 1
while shi >= 0
    if high > array.get(swingHs, shi)
        array.remove(swingHs, shi)
    shi -= 1
int sli = array.size(swingLs) - 1
while sli >= 0
    if low < array.get(swingLs, sli)
        array.remove(swingLs, sli)
    sli -= 1

float ph = ta.pivothigh(high, i_pivLen, i_pivLen)
float pl = ta.pivotlow(low, i_pivLen, i_pivLen)
if not na(ph)
    // Pivotun oluştuğu bar ile şimdiki bar arasında kırılmadıysa ekle
    bool phBroken = false
    for k = 0 to i_pivLen - 1
        if high[k] > ph
            phBroken := true
            break
    if not phBroken
        array.push(swingHs, ph)
        if array.size(swingHs) > 20
            array.shift(swingHs)
if not na(pl)
    bool plBroken = false
    for k = 0 to i_pivLen - 1
        if low[k] < pl
            plBroken := true
            break
    if not plBroken
        array.push(swingLs, pl)
        if array.size(swingLs) > 20
            array.shift(swingLs)

// Açık (Kapanmamış) HTF FVG havuzları: SADECE 15dk / 1S / 4S / 1G (1dk/5dk gürültüsü YOK, 0 request.security!)
int chartSec = timeframe.in_seconds()

f_track_htf_fvg(simple string tfStr, simple float minGapPct, array<float> loArr, array<float> hiArr) =>
    var float cH = na
    var float cL = na
    var float p1H = na
    var float p1L = na
    var float p2H = na
    var float p2L = na
    bool tfChg   = timeframe.change(tfStr)
    bool tfValid = timeframe.in_seconds(tfStr) >= chartSec
    if tfValid
        // Kapanmış (orta noktası dolmuş) FVG'leri sil
        int fi = array.size(loArr) - 1
        while fi >= 0
            float fmid = (array.get(loArr, fi) + array.get(hiArr, fi)) * 0.5
            if low <= fmid and high >= fmid
                array.remove(loArr, fi)
                array.remove(hiArr, fi)
            fi -= 1
        if tfChg
            if not na(cH) and not na(p2H)
                if cL > p2H and (cL - p2H) / math.max(cL, 1.0) * 100.0 >= minGapPct
                    array.push(loArr, p2H)
                    array.push(hiArr, cL)
                else if cH < p2L and (p2L - cH) / math.max(p2L, 1.0) * 100.0 >= minGapPct
                    array.push(loArr, cH)
                    array.push(hiArr, p2L)
                if array.size(loArr) > 12
                    array.shift(loArr)
                    array.shift(hiArr)
            p2H := p1H
            p2L := p1L
            p1H := cH
            p1L := cL
            cH := high
            cL := low
        else
            cH := na(cH) ? high : math.max(cH, high)
            cL := na(cL) ? low  : math.min(cL, low)
    true

var array<float> f15Lo = array.new<float>()
var array<float> f15Hi = array.new<float>()
var array<float> f60Lo = array.new<float>()
var array<float> f60Hi = array.new<float>()
var array<float> f240Lo = array.new<float>()
var array<float> f240Hi = array.new<float>()
var array<float> fDLo = array.new<float>()
var array<float> fDHi = array.new<float>()

f_track_htf_fvg("15",  0.06, f15Lo,  f15Hi)
f_track_htf_fvg("60",  0.08, f60Lo,  f60Hi)
f_track_htf_fvg("240", 0.10, f240Lo, f240Hi)
f_track_htf_fvg("D",   0.12, fDLo,   fDHi)

// ============================================================================
// ÇİZİM & POI EŞLEŞTİRME YARDIMCILARI
// ============================================================================
var array<line>  drawnLines  = array.new<line>()
var array<box>   drawnBoxes  = array.new<box>()
var array<label> drawnLabels = array.new<label>()
var int lastBar = -1

string lblSize = i_lblSize == "Çok Küçük" ? size.tiny : i_lblSize == "Normal" ? size.normal : size.small
bool   isPill  = i_lblStyle == "Sade Kapsül"

f_collect_batch(array<float> outPx, array<int> outPl, array<string> outTg, array<float> pxs, array<int> pls, array<string> tgs, float bandPct, bool sDW, bool sW, bool sD) =>
    for i = 0 to array.size(pxs) - 1
        float px = array.get(pxs, i)
        int   pl = array.get(pls, i)
        bool  ok = (pl == 3 and sDW) or (pl == 2 and sW) or (pl == 1 and sD)
        if ok and math.abs(px - close) / math.max(close, 1.0) * 100.0 <= bandPct
            array.push(outPx, px)
            array.push(outPl, pl)
            array.push(outTg, array.get(tgs, i))

f_fvg_overlaps(array<float> fLo, array<float> fHi, float loT, float hiT) =>
    bool res = false
    if array.size(fLo) > 0
        for i = 0 to array.size(fLo) - 1
            if array.get(fHi, i) >= loT and array.get(fLo, i) <= hiT
                res := true
                break
    res

f_match_poi(float zLo, float zHi, float tolPct, bool usePDHL, bool useEM, bool useSwing, bool u15, bool u1h, bool u4h, bool u1d, float pwcVal, float emPts, float vPdh, float vPdl, float vPwh, float vPwl, array<float> sHs, array<float> sLs, array<float> lo15, array<float> hi15, array<float> lo60, array<float> hi60, array<float> lo240, array<float> hi240, array<float> loD, array<float> hiD) =>
    float mid = (zLo + zHi) * 0.5
    float tol = mid * tolPct / 100.0
    float loT = zLo - tol
    float hiT = zHi + tol
    string hit = ""
    if pwcVal > 0.0 and pwcVal >= loT and pwcVal <= hiT
        hit := "PWC"
    if useEM and pwcVal > 0.0 and emPts > 0.0
        string emTag = ""
        if pwcVal + emPts * 1.0 >= loT and pwcVal + emPts * 1.0 <= hiT
            emTag := "EM TOP"
        else if pwcVal - emPts * 1.0 >= loT and pwcVal - emPts * 1.0 <= hiT
            emTag := "EM BOT"
        else if pwcVal + emPts * 0.5 >= loT and pwcVal + emPts * 0.5 <= hiT
            emTag := "+0.5 EM"
        else if pwcVal - emPts * 0.5 >= loT and pwcVal - emPts * 0.5 <= hiT
            emTag := "-0.5 EM"
        else if pwcVal + emPts * 1.5 >= loT and pwcVal + emPts * 1.5 <= hiT
            emTag := "+1.5 EM"
        else if pwcVal - emPts * 1.5 >= loT and pwcVal - emPts * 1.5 <= hiT
            emTag := "-1.5 EM"
        else if pwcVal + emPts * 2.0 >= loT and pwcVal + emPts * 2.0 <= hiT
            emTag := "+2.0 EM"
        else if pwcVal - emPts * 2.0 >= loT and pwcVal - emPts * 2.0 <= hiT
            emTag := "-2.0 EM"
        if emTag != ""
            hit := hit == "" ? emTag : hit + "+" + emTag
    if usePDHL
        if not na(vPdh) and vPdh >= loT and vPdh <= hiT
            hit := hit == "" ? "PDH" : hit + "+PDH"
        if not na(vPdl) and vPdl >= loT and vPdl <= hiT
            hit := hit == "" ? "PDL" : hit + "+PDL"
        if not na(vPwh) and vPwh >= loT and vPwh <= hiT
            hit := hit == "" ? "PWH" : hit + "+PWH"
        if not na(vPwl) and vPwl >= loT and vPwl <= hiT
            hit := hit == "" ? "PWL" : hit + "+PWL"
    string fvgTag = ""
    if u1d and f_fvg_overlaps(loD, hiD, loT, hiT)
        fvgTag := "1G FVG"
    else if u4h and f_fvg_overlaps(lo240, hi240, loT, hiT)
        fvgTag := "4S FVG"
    else if u1h and f_fvg_overlaps(lo60, hi60, loT, hiT)
        fvgTag := "1S FVG"
    else if u15 and f_fvg_overlaps(lo15, hi15, loT, hiT)
        fvgTag := "15dk FVG"
    if fvgTag != ""
        hit := hit == "" ? fvgTag : hit + "+" + fvgTag
    if useSwing and hit == ""
        bool swH = false
        if array.size(sHs) > 0
            for i = 0 to array.size(sHs) - 1
                float sh = array.get(sHs, i)
                if sh >= loT and sh <= hiT
                    swH := true
                    break
        bool swL = false
        if not swH and array.size(sLs) > 0
            for i = 0 to array.size(sLs) - 1
                float sl = array.get(sLs, i)
                if sl >= loT and sl <= hiT
                    swL := true
                    break
        if swH
            hit := "SWING H"
        else if swL
            hit := "SWING L"
    hit

f_draw_line(array<line> lns, array<label> lbs, float px, string txt, color col, int lw, string lstyle, int xEnd, bool usePill, string lsz) =>
    line ln = line.new(x1=math.max(0, bar_index - 1), y1=px, x2=xEnd, y2=px, xloc=xloc.bar_index, extend=extend.left, color=col, style=lstyle, width=lw)
    color bg = usePill ? color.new(col, 12) : color.new(color.white, 100)
    color fg = usePill ? color.white : col
    label lb = label.new(x=xEnd, y=px, text=txt, xloc=xloc.bar_index, yloc=yloc.price, color=bg, textcolor=fg, style=label.style_label_left, size=lsz)
    array.push(lns, ln)
    array.push(lbs, lb)

f_draw_zone(array<box> bxs, array<label> lbs, float zLo, float zHi, string txt, color col, int lw, int xEnd, bool usePill, string lsz) =>
    box bx = box.new(left=math.max(0, bar_index - 1), top=zHi, right=xEnd, bottom=zLo, xloc=xloc.bar_index, extend=extend.left, border_color=color.new(col, 25), border_width=lw, bgcolor=color.new(col, 84))
    float mid = (zLo + zHi) * 0.5
    color bg = usePill ? color.new(col, 10) : color.new(color.white, 100)
    color fg = usePill ? color.white : col
    label lb = label.new(x=xEnd, y=mid, text=txt, xloc=xloc.bar_index, yloc=yloc.price, color=bg, textcolor=fg, style=label.style_label_left, size=lsz)
    array.push(bxs, bx)
    array.push(lbs, lb)

if barstate.islast and bar_index != lastBar
    lastBar := bar_index
    if array.size(drawnLines) > 0
        for i = 0 to array.size(drawnLines) - 1
            line.delete(array.get(drawnLines, i))
        array.clear(drawnLines)
    if array.size(drawnBoxes) > 0
        for i = 0 to array.size(drawnBoxes) - 1
            box.delete(array.get(drawnBoxes, i))
        array.clear(drawnBoxes)
    if array.size(drawnLabels) > 0
        for i = 0 to array.size(drawnLabels) - 1
            label.delete(array.get(drawnLabels, i))
        array.clear(drawnLabels)

    int xEnd = bar_index + i_rightBars
    array<float>  allPx = array.new<float>()
    array<int>    allPl = array.new<int>()
    array<string> allTg = array.new<string>()

${batchBlocks.join('\n')}

    int n = array.size(allPx)
    if n > 0
        // Artan fiyata göre sırala (yakın çizgileri temiz bölge yapmak için)
        if n >= 2
            for i = 0 to n - 2
                int minIdx = i
                for j = i + 1 to n - 1
                    if array.get(allPx, j) < array.get(allPx, minIdx)
                        minIdx := j
                if minIdx != i
                    float tmpP = array.get(allPx, i)
                    int   tmpG = array.get(allPl, i)
                    string tmpT = array.get(allTg, i)
                    array.set(allPx, i, array.get(allPx, minIdx))
                    array.set(allPl, i, array.get(allPl, minIdx))
                    array.set(allTg, i, array.get(allTg, minIdx))
                    array.set(allPx, minIdx, tmpP)
                    array.set(allPl, minIdx, tmpG)
                    array.set(allTg, minIdx, tmpT)

        int idx = 0
        while idx < n
            float zLo = array.get(allPx, idx)
            float zHi = zLo
            int   zPl = array.get(allPl, idx)
            string zTg = array.get(allTg, idx)
            int   zCnt = 1

            if i_mergeZones
                bool merging = true
                while merging
                    if idx + 1 < n
                        float nxt = array.get(allPx, idx + 1)
                        bool gapOk = (nxt - zHi) / math.max(zLo, 1.0) * 100.0 <= i_zoneGapPct
                        bool maxOk = (nxt - zLo) / math.max(zLo, 1.0) * 100.0 <= i_maxZonePct
                        if gapOk and maxOk
                            idx += 1
                            zHi := nxt
                            zPl := math.max(zPl, array.get(allPl, idx))
                            zCnt += 1
                        else
                            merging := false
                    else
                        merging := false

            string poiHit = f_match_poi(zLo, zHi, i_poiTolPct, i_poiPDHL, i_poiEM, i_poiSwing, i_fvg15m, i_fvg1h, i_fvg4h, i_fvg1d, i_pwcVal, i_emPts, pdh, pdl, pwh, pwl, swingHs, swingLs, f15Lo, f15Hi, f60Lo, f60Hi, f240Lo, f240Hi, fDLo, fDHi)
            bool shouldDraw = not i_poiOnly or poiHit != "" or zPl == 3

            if shouldDraw
                color col = zPl == 3 ? i_colDW : zPl == 2 ? i_colW : i_colD
                int   lw  = (zPl == 3 or poiHit != "") ? 2 : 1
                string suffix = poiHit != "" ? "  [" + poiHit + "]" : ""
                if zCnt >= 2 and zHi > zLo
                    string zTxt = "BÖLGE (" + str.tostring(zCnt) + ")  " + str.tostring(zLo, "#.00") + "–" + str.tostring(zHi, "#.00") + suffix
                    f_draw_zone(drawnBoxes, drawnLabels, zLo, zHi, zTxt, col, lw, xEnd, isPill, lblSize)
                else
                    f_draw_line(drawnLines, drawnLabels, zLo, zTg + suffix, col, lw, line.style_solid, xEnd, isPill, lblSize)

            idx += 1

    if i_showPWC and i_pwcVal > 0.0
        f_draw_line(drawnLines, drawnLabels, i_pwcVal, "PWC  " + str.tostring(i_pwcVal, "#.00"), i_colPWC, 1, line.style_dashed, xEnd, isPill, lblSize)
`;
}
