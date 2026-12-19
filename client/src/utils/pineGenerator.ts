import { SuperFibLevel } from '../types/superfib';
import { TF_SHORT } from './format';

export interface PineLevelInput {
  price: number;
  ttPool?: 'D' | 'W' | 'M' | 'D+W' | 'W+M' | 'D+M' | 'D+W+M';
  dominantTf: 'M' | 'W' | 'D';
  repeatCount?: number;
  rank: number;
}

export interface PineWeightedZoneInput {
  price: number;
  zoneLow: number;
  zoneHigh: number;
  score: number;
  rank: number;
  dominantTf: 'M' | 'W' | 'D';
}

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

export interface MultiSymbolPineBundle {
  symbol: string;
  shortName: string;
  decimals: number;
  currentPrice: number;
  pwcPrice: number | null;
  emPoints: number | null;
  asOfDate: string;
  levels: PineLevelInput[];
  weightedZones?: PineWeightedZoneInput[];
}

function classifyPineItems(
  levels: PineLevelInput[],
  mode: 'tt' | 'classic' | 'weighted',
  currentPrice: number,
  decimals: number,
  maxItems: number
) {
  const safeDecimals = Math.max(2, decimals);
  const sorted = levels
    .slice()
    .sort((a, b) => Math.abs(a.price - currentPrice) - Math.abs(b.price - currentPrice))
    .slice(0, maxItems);

  return sorted.map((lv) => {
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
}

function formatBatchCalls(
  items: Array<{ px: string; pool: number; tag: string }>,
  indent = '    '
): string[] {
  const CHUNK = 20;
  const out: string[] = [];
  for (let i = 0; i < items.length; i += CHUNK) {
    const slice = items.slice(i, i + CHUNK);
    const pxs = slice.map((x) => x.px).join(', ');
    const pls = slice.map((x) => x.pool).join(', ');
    const tgs = slice.map((x) => `"${x.tag.replace(/"/g, '')}"`).join(', ');
    out.push(
      `${indent}f_collect_batch(allPx, allPl, allTg, array.from(${pxs}), array.from(${pls}), array.from(${tgs}), i_bandPct, i_showDW, i_showW, i_showD)`
    );
  }
  return out;
}

function formatWeightedBatchCalls(
  zones: PineWeightedZoneInput[],
  decimals: number,
  indent = '        '
): string[] {
  const safeDecimals = Math.max(2, decimals);
  const CHUNK = 20;
  const out: string[] = [];
  for (let i = 0; i < zones.length; i += CHUNK) {
    const slice = zones.slice(i, i + CHUNK);
    const los = slice.map((z) => z.zoneLow.toFixed(safeDecimals)).join(', ');
    const his = slice.map((z) => z.zoneHigh.toFixed(safeDecimals)).join(', ');
    const scs = slice.map((z) => (Number.isFinite(z.score) ? z.score.toFixed(2) : '0.00')).join(', ');
    const rks = slice.map((z) => z.rank).join(', ');
    const tgs = slice
      .map((z) => {
        const tfLbl = TF_SHORT[z.dominantTf] || z.dominantTf;
        const sc = Number.isFinite(z.score) ? z.score.toFixed(1) : '0.0';
        const loS = z.zoneLow.toFixed(safeDecimals);
        const hiS = z.zoneHigh.toFixed(safeDecimals);
        return `"#${z.rank} (${sc}·${tfLbl})  ${loS}–${hiS}"`;
      })
      .join(', ');
    out.push(
      `${indent}f_collect_wt_batch(wLo, wHi, wSc, wRk, wTg, array.from(${los}), array.from(${his}), array.from(${scs}), array.from(${rks}), array.from(${tgs}), i_bandPct, i_wtMinSc)`
    );
  }
  return out;
}

/**
 * Generates ONE All-in-One Multi-Symbol TradingView Pine Script v6 indicator covering ALL 7 instruments
 * from our site (`NQ=F`, `ES=F`, `^GSPC / SPX`, `NVDA`, `TSLA`, `QQQ`, `SMH`)!
 *
 * - Automatically detects whichever chart you open on TradingView (`US Tech 100`, `NQ1!`, `ES1!`,
 *   `SPX`, `US 500`, `NVDA`, `TSLA`, `QQQ`, `SMH`) via `syminfo.ticker` + `syminfo.description`
 *   (plus manual dropdown override).
 * - Includes toggleable "Ağırlık Modu" (wide yellow weighted zones) alongside TT Modu.
 * - Automatically loads that exact instrument's live SuperFib levels, live PWC, and live Weekly EM POI!
 * - Keeps all smart POI features: Zone Merging + Max Width Cap, Unswept Swing H/L, Multi-HTF FVGs
 *   (`15dk / 1S / 4S / 1G`), PDH/PDL, PWH/PWL, PWC, and invisible Weekly EM POI tagging.
 * - Strict Pine Script v6 compliant · Zero `request.security` · `barstate.islast` rendering only.
 */
export function generateMultiSymbolPineScript(
  bundles: MultiSymbolPineBundle[],
  mode: 'tt' | 'classic' | 'weighted'
): string {
  const baseMode: 'tt' | 'classic' = mode === 'classic' ? 'classic' : 'tt';
  const modeLabel = baseMode === 'tt' ? 'TT Modu' : 'Klasik';
  const asOfDate = bundles[0]?.asOfDate || new Date().toISOString().slice(0, 10);
  const lblGroup3 =
    baseMode === 'tt'
      ? 'Çakışma ★ & Monthly 2x+ Göster (Altın)'
      : '4x+ Seviyeleri Göster (Altın)';
  const lblGroup2 =
    baseMode === 'tt'
      ? 'Weekly 2x+ SuperFib Göster (Kırmızı)'
      : '3x Seviyeleri Göster (Kırmızı)';
  const lblGroup1 =
    baseMode === 'tt'
      ? 'Daily 3x+ SuperFib Göster (Mavi)'
      : '2x Seviyeleri Göster (Mavi)';

  const bySym = new Map(bundles.map((b) => [b.symbol, b]));
  const pwcOf = (sym: string) => {
    const v = bySym.get(sym)?.pwcPrice;
    return v !== null && v !== undefined && Number.isFinite(v) ? v.toFixed(2) : '0.0';
  };
  const emOf = (sym: string) => {
    const v = bySym.get(sym)?.emPoints;
    return v !== null && v !== undefined && Number.isFinite(v) && v > 0 ? v.toFixed(2) : '0.0';
  };

  const wtTopIfs: string[] = [];
  bundles.forEach((b) => {
    const wz = (b.weightedZones || []).slice(0, 48);
    const calls = formatWeightedBatchCalls(wz, b.decimals, '    ');
    if (calls.length === 0) return;
    wtTopIfs.push(
      `if doRedraw and i_weightMode and activeSym == "${b.symbol}"\n${calls.join('\n')}`
    );
  });

  const ttTopIfs: string[] = [];
  bundles.forEach((b) => {
    const items = classifyPineItems(b.levels, baseMode, b.currentPrice, b.decimals, 100);
    const calls = formatBatchCalls(items, '    ');
    if (calls.length === 0) return;
    ttTopIfs.push(
      `if doRedraw and not i_weightMode and activeSym == "${b.symbol}"\n${calls.join('\n')}`
    );
  });

  const totalCount = bundles.reduce((s, b) => s + Math.min(100, b.levels.length), 0);
  const totalWtCount = bundles.reduce((s, b) => s + Math.min(48, b.weightedZones?.length || 0), 0);
  const defaultWeightMode = mode === 'weighted' ? 'true' : 'false';

  return `//@version=6
indicator("SuperFib ALL-IN-ONE — ${modeLabel} + Ağırlık (${asOfDate})", shorttitle="TT SuperFib ALL", overlay=true, max_lines_count=500, max_labels_count=500, max_boxes_count=500)

// ============================================================================
// HEPSİ BİR ARADA ÇOKLU ENSTRÜMAN İNDİKATÖRÜ — PINE SCRIPT v6 (8 Enstrüman)
// Spot (Rolloversız): NDX (US Tech 100/NAS100), SPX (US 500) · Vadeli: NQ1!, ES1! · Hisse: NVDA, TSLA, QQQ, SMH
// Mod 1 (Varsayılan): ${modeLabel} (${totalCount} Seviye) · Mod 2 (Ayarlardan Açılır): Ağırlık Modu (${totalWtCount} Sarı Bölge)
// Kaynak: superfib-nq.vercel.app (${asOfDate}) · request.security YOK · 0 Kasma
// ============================================================================
const string GRP_SYM  = "0. Enstrüman & Çalışma Modu"
string i_symMode    = input.string("Otomatik (Grafik Sembolü)", "Enstrüman Seçimi", options=["Otomatik (Grafik Sembolü)", "NDX (^NDX · US Tech 100)", "NQ=F (CME NQ1!)", "SPX (^GSPC · US 500)", "ES=F (CME ES1!)", "NVDA", "TSLA", "QQQ", "SMH"], group=GRP_SYM, tooltip="Otomatik modda US Tech 100/NDX/NAS100 açarsan rolloversız Spot NDX verilerini, CME NQ1! açarsan vadeli NQ=F verilerini anında yükler.")
bool   i_weightMode = input.bool(${defaultWeightMode}, "Ağırlık Modu (Sarı Geniş Bölgeler)", group=GRP_SYM, tooltip="Açıldığında sitemizdeki Ağırlıklı SuperFib (1-2-3 zaman dilimi ağırlıklı) geniş sarı bölgeleri gösterir. Kapalıyken klasik TT Modu çalışır.")
int    i_wtTopN     = input.int(12, "Ağırlık Modu: Gösterilecek Bölge Sayısı", minval=4, maxval=45, step=1, group=GRP_SYM, tooltip="Canlı fiyata göre dinamik güncellenir: fiyat yükseldikçe/düştükçe üstten ve alttan dengeli şekilde en güçlü N sarı bölgeyi otomatik seçer.")
float  i_wtMinSc    = input.float(4.0, "Ağırlık Modu: Minimum Skor Filtresi", minval=0.0, maxval=15.0, step=0.5, group=GRP_SYM, tooltip="60 günlük analizde Skor >= 4.0-5.0 üstü bölgeler net artı, zayıf bölgeler eksi üretti. Tüm bölgeleri görmek için 0.0 yap.")
bool   i_wtFresh    = input.bool(true, "Ağırlık Modu: Gün İçi İlk Temas (Fresh) Takibi", group=GRP_SYM, tooltip="Gün içinde henüz test edilmemiş (İlk Temas) sarı bölgeleri canlı gösterir; fiyatın gün içinde test edip ayrıldığı bölgeleri soluklaştırıp [TEST EDİLDİ] yazar.")
bool   i_wtPwcDir   = input.bool(true, "Ağırlık Modu: PWC Trend Yönü Etiketi (▲/▼)", group=GRP_SYM, tooltip="Fiyat PWC üstündeyken desteklere [▲ LONG YÖNÜ], PWC altındayken dirençlere [▼ SHORT YÖNÜ], trend tersinde kalanlara [PWC TERSİ] etiketi ekler.")
bool   i_wtCenterLn = input.bool(true, "Ağırlık Modu: Bölge Orta Çizgisi", group=GRP_SYM, tooltip="Geniş sarı kutunun tam ortasından ince kesikli merkez çizgisi geçirir.")

const string GRP_FILT = "1. Akıllı Bölge & POI Filtresi"
bool   i_mergeZones = input.bool(true,  "Yakın Çizgileri Tek Alan (Bölge) Yap", group=GRP_FILT)
float  i_zoneGapPct = input.float(0.15, "Bölge Birleştirme Eşiği (%)", minval=0.02, maxval=1.00, step=0.01, group=GRP_FILT, tooltip="Birbirine bu yüzde içindeki yakın çizgileri tek yarı-şeffaf kutu yapar (%0.15 ≈ NQ 39p / SPX 10p / NVDA $0.19).")
float  i_maxZonePct = input.float(0.25, "Maksimum Kutu Genişliği (%)", minval=0.05, maxval=1.50, step=0.05, group=GRP_FILT, tooltip="Zincirleme dev kutu oluşmaması için tek bölgenin üst sınır genişliği.")
bool   i_poiOnly    = input.bool(false, "Sadece POI Çakışanları Göster (Sade Mod)", group=GRP_FILT, tooltip="Açıksa yalnızca alınmamış PDH/PDL, PWH/PWL, PWC, Haftalık EM, alınmamış Swing H/L veya açık HTF FVG ile çakışan SuperFib çizgi/bölgelerini gösterir (Altın Çakışma ★ / Monthly seviyeleri her zaman korunur).")
float  i_poiTolPct  = input.float(0.10, "Nokta POI Toleransı (% · PWC/EM/PDH/Swing)", minval=0.02, maxval=0.50, step=0.02, group=GRP_FILT, tooltip="Tek fiyatlı POI'ler (PWC, EM, PDH/PDL, Swing) için tolerans. HTF FVG'lerde ekstra tolerans eklenmez, doğrudan gerçek kesişim aranır.")
string i_fvgMit     = input.string("Yarı Dolum (%50 CE)", "FVG Alınmış Sayılma Kuralı", options=["İlk Temas (Hiç Dokunulmamış)", "Yarı Dolum (%50 CE)", "Tam Dolum (Bütünüyle Kapanan)"], group=GRP_FILT, tooltip="Fiyat FVG'yi bu seviyeye kadar doldurduğunda FVG alınmış (mitigated) sayılır ve POI havuzundan otomatik silinir.")
bool   i_drawPoiRef = input.bool(false, "Aktif Alınmamış PDH/L & FVG'leri Göster (Doğrulama)", group=GRP_FILT, tooltip="Açıldığında indikatörün çakışma saydığı alınmamış PDH/PDL, PWH/PWL çizgilerini ve açık HTF FVG kutularını soluk şekilde grafikte gösterir.")
bool   i_poiPDHL    = input.bool(true,  "POI: Alınmamış PDH / PDL & PWH / PWL", group=GRP_FILT)
bool   i_poiEM      = input.bool(true,  "POI: Haftalık EM Çakışması (±0.5 / ±1 / ±1.5 / ±2)", group=GRP_FILT, tooltip="Grafiğe EM çizgisi çizmez; sadece EM seviyelerine denk gelen SuperFib'leri işaretler.")
bool   i_poiSwing   = input.bool(true,  "POI: Alınmamış (Unswept) Swing H/L", group=GRP_FILT)
bool   i_fvg15m     = input.bool(true,  "POI: 15dk FVG (min %0.06)", group=GRP_FILT, tooltip="1dk/5dk küçük FVG gürültüleri alınmaz; en düşük 15dk ve üzeri anlamlı FVG'ler izlenir.")
bool   i_fvg1h      = input.bool(true,  "POI: 1S FVG (min %0.08)", group=GRP_FILT)
bool   i_fvg4h      = input.bool(true,  "POI: 4S FVG (min %0.10)", group=GRP_FILT)
bool   i_fvg1d      = input.bool(true,  "POI: 1G FVG (min %0.12)", group=GRP_FILT)
int    i_pivLen     = input.int(5,      "Swing Pivot Hassasiyeti (Sağ/Sol Mum)", minval=2, maxval=20, group=GRP_FILT)

const string GRP_POOL = "2. SuperFib Havuzları & PWC"
bool   i_showDW    = input.bool(true,  "${lblGroup3}", group=GRP_POOL)
bool   i_showW     = input.bool(true,  "${lblGroup2}", group=GRP_POOL)
bool   i_showD     = input.bool(${baseMode === 'tt' ? 'false' : 'true'}, "${lblGroup1}", group=GRP_POOL)
bool   i_showPWC   = input.bool(true,  "PWC Göster (Otomatik Siteden)", group=GRP_POOL)
float  i_pwcVal    = input.float(0.0,  "Manuel PWC (0 = Otomatik Siteden)", minval=0.0, step=0.01, group=GRP_POOL)
float  i_emPts     = input.float(0.0,  "Manuel EM Puanı (0 = Otomatik · Sadece POI)", minval=0.0, step=0.01, group=GRP_POOL)
float  i_bandPct   = input.float(10.0, "Görünür Mesafe Bandı (±%)", minval=1.0, maxval=50.0, step=0.5, group=GRP_POOL)

const string GRP_STYLE = "3. Görünüm"
int    i_rightBars = input.int(8,      "Fiyattan Sağa Uzama (Mum Sayısı)", minval=1, maxval=60, group=GRP_STYLE)
string i_lblStyle  = input.string("Sade Kapsül", "Yazı Stili", options=["Sade Kapsül", "Şeffaf Metin"], group=GRP_STYLE)
string i_lblSize   = input.string("Çok Küçük",   "Yazı Boyutu", options=["Çok Küçük", "Küçük", "Normal"], group=GRP_STYLE)
color  i_colDW     = input.color(color.rgb(217, 119, 6), "Altın (Çakışma / Monthly)", group=GRP_STYLE)
color  i_colW      = input.color(color.rgb(220, 38, 38), "Kırmızı (Weekly)", group=GRP_STYLE)
color  i_colD      = input.color(color.rgb(37, 99, 235), "Mavi (Daily)", group=GRP_STYLE)
color  i_colWt     = input.color(color.rgb(245, 190, 15), "Sarı (Ağırlık Modu Geniş Bölge)", group=GRP_STYLE)
color  i_colPWC    = input.color(color.rgb(217, 119, 6), "Amber (PWC)", group=GRP_STYLE)

// ============================================================================
// OTOMATİK ENSTRÜMAN TANIMA + CANLI PWC / EM EŞLEŞTİRME
// ============================================================================
f_detect_symbol(string userChoice) =>
    string res = ""
    if userChoice != "Otomatik (Grafik Sembolü)"
        res := userChoice == "NDX (^NDX · US Tech 100)" ? "^NDX" : userChoice == "NQ=F (CME NQ1!)" ? "NQ=F" : userChoice == "SPX (^GSPC · US 500)" ? "^GSPC" : userChoice == "ES=F (CME ES1!)" ? "ES=F" : userChoice
    else
        string tk = str.upper(syminfo.ticker)
        string ds = str.upper(syminfo.description)
        if str.contains(tk, "NVDA") or str.contains(ds, "NVIDIA")
            res := "NVDA"
        else if str.contains(tk, "TSLA") or str.contains(ds, "TESLA")
            res := "TSLA"
        else if str.contains(tk, "QQQ")
            res := "QQQ"
        else if str.contains(tk, "SMH")
            res := "SMH"
        else if str.contains(tk, "ES1") or str.contains(tk, "ES2") or str.contains(tk, "MES") or tk == "ES" or str.startswith(tk, "ESH") or str.startswith(tk, "ESM") or str.startswith(tk, "ESU") or str.startswith(tk, "ESZ") or str.contains(ds, "E-MINI S&P") or str.contains(ds, "MICRO E-MINI S&P")
            res := "ES=F"
        else if str.contains(tk, "SPX") or str.contains(tk, "GSPC") or str.contains(tk, "US500") or str.contains(tk, "USA500") or str.contains(tk, "SP500") or str.contains(ds, "US 500") or str.contains(ds, "S&P 500") or str.contains(ds, "WALL STREET 500")
            res := "^GSPC"
        else if str.contains(tk, "NQ1") or str.contains(tk, "NQ2") or str.contains(tk, "MNQ") or tk == "NQ" or str.startswith(tk, "NQH") or str.startswith(tk, "NQM") or str.startswith(tk, "NQU") or str.startswith(tk, "NQZ") or str.contains(ds, "E-MINI NASDAQ") or str.contains(ds, "MICRO E-MINI NASDAQ")
            res := "NQ=F"
        else if str.contains(tk, "NDX") or str.contains(tk, "NAS100") or str.contains(tk, "US100") or str.contains(tk, "USTEC") or str.contains(tk, "NSX") or str.contains(tk, "TECH100") or str.contains(ds, "US TECH 100") or str.contains(ds, "TECH 100") or str.contains(ds, "NASDAQ")
            res := "^NDX"
    res

string activeSym = f_detect_symbol(i_symMode)
string activeShort = activeSym == "^NDX" ? "NDX" : activeSym == "NQ=F" ? "NQ" : activeSym == "ES=F" ? "ES" : activeSym == "^GSPC" ? "SPX" : activeSym

float autoPwc = activeSym == "^NDX" ? ${pwcOf('^NDX')} : activeSym == "NQ=F" ? ${pwcOf('NQ=F')} : activeSym == "ES=F" ? ${pwcOf('ES=F')} : activeSym == "^GSPC" ? ${pwcOf('^GSPC')} : activeSym == "NVDA" ? ${pwcOf('NVDA')} : activeSym == "TSLA" ? ${pwcOf('TSLA')} : activeSym == "QQQ" ? ${pwcOf('QQQ')} : activeSym == "SMH" ? ${pwcOf('SMH')} : 0.0
float autoEm  = activeSym == "^NDX" ? ${emOf('^NDX')}  : activeSym == "NQ=F" ? ${emOf('NQ=F')}  : activeSym == "ES=F" ? ${emOf('ES=F')}  : activeSym == "^GSPC" ? ${emOf('^GSPC')}  : activeSym == "NVDA" ? ${emOf('NVDA')}  : activeSym == "TSLA" ? ${emOf('TSLA')}  : activeSym == "QQQ" ? ${emOf('QQQ')}  : activeSym == "SMH" ? ${emOf('SMH')}  : 0.0

float effPwc = i_pwcVal > 0.0 ? i_pwcVal : autoPwc
float effEm  = i_emPts  > 0.0 ? i_emPts  : autoEm

// ============================================================================
// HAFİF GERÇEK ZAMANLI POI İZLEYİCİ (0 request.security · Sadece ALINMAMIŞ POI'ler)
// ============================================================================
int chartSec = timeframe.in_seconds()
var float curDayH  = na
var float curDayL  = na
var float pdh      = na
var float pdl      = na
var bool  pdhTaken = false
var bool  pdlTaken = false
if chartSec <= 86400
    if timeframe.change("D")
        pdh      := curDayH
        pdl      := curDayL
        pdhTaken := false
        pdlTaken := false
        curDayH  := high
        curDayL  := low
    else
        curDayH  := na(curDayH) ? high : math.max(curDayH, high)
        curDayL  := na(curDayL) ? low  : math.min(curDayL, low)
    if not na(pdh) and high >= pdh
        pdhTaken := true
    if not na(pdl) and low <= pdl
        pdlTaken := true
float livePdh = (chartSec <= 86400 and not pdhTaken) ? pdh : na
float livePdl = (chartSec <= 86400 and not pdlTaken) ? pdl : na

var float curWkH   = na
var float curWkL   = na
var float pwh      = na
var float pwl      = na
var bool  pwhTaken = false
var bool  pwlTaken = false
if chartSec <= 604800
    if timeframe.change("W")
        pwh      := curWkH
        pwl      := curWkL
        pwhTaken := false
        pwlTaken := false
        curWkH   := high
        curWkL   := low
    else
        curWkH   := na(curWkH) ? high : math.max(curWkH, high)
        curWkL   := na(curWkL) ? low  : math.min(curWkL, low)
    if not na(pwh) and high >= pwh
        pwhTaken := true
    if not na(pwl) and low <= pwl
        pwlTaken := true
float livePwh = (chartSec <= 604800 and not pwhTaken) ? pwh : na
float livePwl = (chartSec <= 604800 and not pwlTaken) ? pwl : na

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

float pivHi = ta.pivothigh(high, i_pivLen, i_pivLen)
float pivLo = ta.pivotlow(low, i_pivLen, i_pivLen)
if not na(pivHi)
    bool phBroken = false
    for k = 0 to i_pivLen - 1
        if high[k] > pivHi
            phBroken := true
            break
    if not phBroken
        array.push(swingHs, pivHi)
        if array.size(swingHs) > 20
            array.shift(swingHs)
if not na(pivLo)
    bool plBroken = false
    for k = 0 to i_pivLen - 1
        if low[k] < pivLo
            plBroken := true
            break
    if not plBroken
        array.push(swingLs, pivLo)
        if array.size(swingLs) > 20
            array.shift(swingLs)

// Açık (Alınmamış / Unmitigated) HTF FVG havuzları: SADECE 15dk / 1S / 4S / 1G
// Yönlü (+1 Bullish / -1 Bearish) takip edilir; gap ile üstünden atlansa veya hemen sonraki mumda dolsa bile anında silinir!
int fvgMitMode = i_fvgMit == "İlk Temas (Hiç Dokunulmamış)" ? 0 : i_fvgMit == "Tam Dolum (Bütünüyle Kapanan)" ? 2 : 1

f_track_htf_fvg(simple string tfStr, simple float minGapPct, int mitMode, array<float> loArr, array<float> hiArr, array<int> dirArr) =>
    var float cH = na
    var float cL = na
    var float p1H = na
    var float p1L = na
    var float p2H = na
    var float p2L = na
    bool tfChg   = timeframe.change(tfStr)
    bool tfValid = timeframe.in_seconds(tfStr) >= chartSec
    if tfValid
        if tfChg
            if not na(cH) and not na(p2H)
                if cL > p2H and (cL - p2H) / math.max(cL, 1.0) * 100.0 >= minGapPct
                    array.push(loArr, p2H)
                    array.push(hiArr, cL)
                    array.push(dirArr, 1)
                else if cH < p2L and (p2L - cH) / math.max(p2L, 1.0) * 100.0 >= minGapPct
                    array.push(loArr, cH)
                    array.push(hiArr, p2L)
                    array.push(dirArr, -1)
                if array.size(loArr) > 12
                    array.shift(loArr)
                    array.shift(hiArr)
                    array.shift(dirArr)
            p2H := p1H
            p2L := p1L
            p1H := cH
            p1L := cL
            cH := high
            cL := low
        else
            cH := na(cH) ? high : math.max(cH, high)
            cL := na(cL) ? low  : math.min(cL, low)
        int fi = array.size(loArr) - 1
        while fi >= 0
            float fLoV = array.get(loArr, fi)
            float fHiV = array.get(hiArr, fi)
            int   fDir = array.get(dirArr, fi)
            float fMid = (fLoV + fHiV) * 0.5
            bool  gone = mitMode == 0 ? (fDir == 1 ? low < fHiV : high > fLoV) : mitMode == 2 ? (fDir == 1 ? low <= fLoV : high >= fHiV) : (fDir == 1 ? low <= fMid : high >= fMid)
            if gone
                array.remove(loArr, fi)
                array.remove(hiArr, fi)
                array.remove(dirArr, fi)
            fi -= 1
    true

var array<float> f15Lo  = array.new<float>()
var array<float> f15Hi  = array.new<float>()
var array<int>   f15Dir = array.new<int>()
var array<float> f60Lo  = array.new<float>()
var array<float> f60Hi  = array.new<float>()
var array<int>   f60Dir = array.new<int>()
var array<float> f240Lo  = array.new<float>()
var array<float> f240Hi  = array.new<float>()
var array<int>   f240Dir = array.new<int>()
var array<float> fDLo  = array.new<float>()
var array<float> fDHi  = array.new<float>()
var array<int>   fDDir = array.new<int>()

f_track_htf_fvg("15",  0.06, fvgMitMode, f15Lo,  f15Hi,  f15Dir)
f_track_htf_fvg("60",  0.08, fvgMitMode, f60Lo,  f60Hi,  f60Dir)
f_track_htf_fvg("240", 0.10, fvgMitMode, f240Lo, f240Hi, f240Dir)
f_track_htf_fvg("D",   0.12, fvgMitMode, fDLo,   fDHi,   fDDir)

// ============================================================================
// ÇİZİM & POI EŞLEŞTİRME YARDIMCILARI
// ============================================================================
var array<line>  drawnLines  = array.new<line>()
var array<box>   drawnBoxes  = array.new<box>()
var array<label> drawnLabels = array.new<label>()
var int lastBar = -1
var string lastPoiSig = ""

string lblSize = i_lblSize == "Çok Küçük" ? size.tiny : i_lblSize == "Normal" ? size.normal : size.small
bool   isPill  = i_lblStyle == "Sade Kapsül"

f_collect_batch(array<float> outPx, array<int> outPl, array<string> outTg, array<float> pxs, array<int> pls, array<string> tgs, float bandPct, bool sDW, bool sW, bool sD) =>
    for i = 0 to array.size(pxs) - 1
        float px     = array.get(pxs, i)
        int   poolId = array.get(pls, i)
        bool  ok     = (poolId == 3 and sDW) or (poolId == 2 and sW) or (poolId == 1 and sD)
        if ok and math.abs(px - close) / math.max(close, 1.0) * 100.0 <= bandPct
            array.push(outPx, px)
            array.push(outPl, poolId)
            array.push(outTg, array.get(tgs, i))

f_collect_wt_batch(array<float> oLo, array<float> oHi, array<float> oSc, array<int> oRk, array<string> oTg, array<float> los, array<float> his, array<float> scs, array<int> rks, array<string> tgs, float bandPct, float minSc) =>
    for i = 0 to array.size(los) - 1
        float loV = array.get(los, i)
        float hiV = array.get(his, i)
        float scV = array.get(scs, i)
        float mid = (loV + hiV) * 0.5
        if scV >= minSc and math.abs(mid - close) / math.max(close, 1.0) * 100.0 <= bandPct
            array.push(oLo, loV)
            array.push(oHi, hiV)
            array.push(oSc, scV)
            array.push(oRk, array.get(rks, i))
            array.push(oTg, array.get(tgs, i))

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
    float fvgBuf = mid * 0.01 / 100.0
    float fLoChk = zLo - fvgBuf
    float fHiChk = zHi + fvgBuf
    if u1d and f_fvg_overlaps(loD, hiD, fLoChk, fHiChk)
        fvgTag := "1G FVG"
    else if u4h and f_fvg_overlaps(lo240, hi240, fLoChk, fHiChk)
        fvgTag := "4S FVG"
    else if u1h and f_fvg_overlaps(lo60, hi60, fLoChk, fHiChk)
        fvgTag := "1S FVG"
    else if u15 and f_fvg_overlaps(lo15, hi15, fLoChk, fHiChk)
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

f_draw_wt_zone(array<box> bxs, array<line> lns, array<label> lbs, float zLo, float zHi, string txt, color col, int rankNum, bool isPoi, bool isUsed, bool drawCenter, int xEnd, bool usePill, string lsz) =>
    bool isTop = (rankNum <= 4 or isPoi) and not isUsed
    int  bgTr  = isUsed ? 89 : isTop ? 66 : 75
    int  bdTr  = isUsed ? 62 : isTop ? 8  : 22
    int  lw    = isUsed ? 1  : isTop ? 2  : 1
    box bx = box.new(left=math.max(0, bar_index - 1), top=zHi, right=xEnd, bottom=zLo, xloc=xloc.bar_index, extend=extend.left, border_color=color.new(col, bdTr), border_width=lw, bgcolor=color.new(col, bgTr))
    array.push(bxs, bx)
    float mid = (zLo + zHi) * 0.5
    if drawCenter
        line cln = line.new(x1=math.max(0, bar_index - 1), y1=mid, x2=xEnd, y2=mid, xloc=xloc.bar_index, extend=extend.left, color=color.new(col, isUsed ? 68 : 35), style=line.style_dashed, width=1)
        array.push(lns, cln)
    color bg = usePill ? color.new(col, isUsed ? 58 : 6) : color.new(color.white, 100)
    color fg = usePill ? (isUsed ? color.rgb(90, 82, 72) : color.rgb(28, 25, 23)) : color.rgb(180, 115, 0)
    label lb = label.new(x=xEnd, y=mid, text=txt, xloc=xloc.bar_index, yloc=yloc.price, color=bg, textcolor=fg, style=label.style_label_left, size=lsz)
    array.push(lbs, lb)

f_wt_badges(float zLo, float zHi, string pHit, bool trackFresh, bool showPwcDir, float pwcVal, float dayH, float dayL) =>
    float mid = (zLo + zHi) * 0.5
    bool inZone = close >= zLo and close <= zHi
    bool usedToday = trackFresh and not inZone and not na(dayH) and not na(dayL) and ((mid > close and dayH >= zLo) or (mid < close and dayL <= zHi))
    string sfx = pHit != "" ? "  [" + pHit + "]" : ""
    if showPwcDir and pwcVal > 0.0 and not inZone
        bool isSup = mid < close
        bool aligned = (isSup and close > pwcVal) or (not isSup and close < pwcVal)
        sfx := sfx + (aligned ? (isSup ? "  [▲ LONG]" : "  [▼ SHORT]") : "  [PWC TERSİ]")
    if usedToday
        sfx := sfx + "  [TEST EDİLDİ]"
    [sfx, usedToday]

f_draw_fvg_refs(array<box> bxs, array<label> lbs, array<float> fLo, array<float> fHi, string tfLbl, color col, float bandPct, int xEnd) =>
    int fn = array.size(fLo)
    if fn > 0
        for fi = 0 to fn - 1
            float vLo = array.get(fLo, fi)
            float vHi = array.get(fHi, fi)
            float vMd = (vLo + vHi) * 0.5
            if math.abs(vMd - close) / math.max(close, 1.0) * 100.0 <= bandPct
                box rbx = box.new(left=math.max(0, bar_index - 20), top=vHi, right=xEnd, bottom=vLo, xloc=xloc.bar_index, border_color=color.new(col, 45), border_style=line.style_dotted, border_width=1, bgcolor=color.new(col, 90))
                label rlb = label.new(x=math.max(0, bar_index - 20), y=vHi, text=tfLbl + " (" + str.tostring(vLo, "#.0") + "–" + str.tostring(vHi, "#.0") + ")", xloc=xloc.bar_index, yloc=yloc.price, color=color.new(color.white, 100), textcolor=col, style=label.style_label_lower_left, size=size.tiny)
                array.push(bxs, rbx)
                array.push(lbs, rlb)

f_sort_wt_live(array<float> wLoA, array<float> wHiA, array<float> wScA, array<int> wRkA, array<string> wTgA) =>
    int wn = array.size(wLoA)
    if wn >= 2
        array<float> pKeys = array.new<float>(wn, 0.0)
        for k = 0 to wn - 1
            float wMid = (array.get(wLoA, k) + array.get(wHiA, k)) * 0.5
            float dPct = math.abs(wMid - close) / math.max(close, 1.0) * 100.0
            float wRkf = float(array.get(wRkA, k))
            array.set(pKeys, k, dPct <= 4.5 ? wRkf : 1000.0 + dPct * 10.0 + wRkf * 0.1)
        for i = 0 to wn - 2
            int best = i
            for j = i + 1 to wn - 1
                if array.get(pKeys, j) < array.get(pKeys, best)
                    best := j
            if best != i
                float  tk = array.get(pKeys, i)
                float  tl = array.get(wLoA, i)
                float  th = array.get(wHiA, i)
                float  tc = array.get(wScA, i)
                int    tr = array.get(wRkA, i)
                string ts = array.get(wTgA, i)
                array.set(pKeys, i, array.get(pKeys, best))
                array.set(wLoA, i, array.get(wLoA, best))
                array.set(wHiA, i, array.get(wHiA, best))
                array.set(wScA, i, array.get(wScA, best))
                array.set(wRkA, i, array.get(wRkA, best))
                array.set(wTgA, i, array.get(wTgA, best))
                array.set(pKeys, best, tk)
                array.set(wLoA, best, tl)
                array.set(wHiA, best, th)
                array.set(wScA, best, tc)
                array.set(wRkA, best, tr)
                array.set(wTgA, best, ts)
    true

// ============================================================================
// ÇİZİM TETİKLEYİCİSİ (Bağımsız kısa if blokları · CE10205 yok · 0 Kasma)
// ============================================================================
int pxBucket = int(math.round(close / math.max(close * 0.004, 0.01)))
string curPoiSig = str.tostring(pxBucket) + ":" + str.tostring(pdhTaken) + str.tostring(pdlTaken) + str.tostring(pwhTaken) + str.tostring(pwlTaken) + str.tostring(array.size(f15Lo)) + ":" + str.tostring(array.size(f60Lo)) + ":" + str.tostring(array.size(f240Lo)) + ":" + str.tostring(array.size(fDLo)) + ":" + str.tostring(array.size(swingHs)) + ":" + str.tostring(array.size(swingLs))
bool doRedraw = barstate.islast and (bar_index != lastBar or curPoiSig != lastPoiSig)

if doRedraw
    lastBar    := bar_index
    lastPoiSig := curPoiSig
    for ln in drawnLines
        line.delete(ln)
    array.clear(drawnLines)
    for bx in drawnBoxes
        box.delete(bx)
    array.clear(drawnBoxes)
    for lb in drawnLabels
        label.delete(lb)
    array.clear(drawnLabels)

array<float>  wLo   = array.new<float>()
array<float>  wHi   = array.new<float>()
array<float>  wSc   = array.new<float>()
array<int>    wRk   = array.new<int>()
array<string> wTg   = array.new<string>()
array<float>  allPx = array.new<float>()
array<int>    allPl = array.new<int>()
array<string> allTg = array.new<string>()

${wtTopIfs.join('\n')}

${ttTopIfs.join('\n')}

int rightX = bar_index + i_rightBars

if doRedraw and i_weightMode
    int wn = array.size(wLo)
    if wn > 0
        f_sort_wt_live(wLo, wHi, wSc, wRk, wTg)
        int halfCap = math.max(1, i_wtTopN / 2)
        int upDrawn = 0
        int dnDrawn = 0
        array<bool> usedW = array.new<bool>(wn, false)
        array<string> poiArr = array.new<string>(wn, "")
        for wi = 0 to wn - 1
            float zLo = array.get(wLo, wi)
            float zHi = array.get(wHi, wi)
            string pHit = f_match_poi(zLo, zHi, i_poiTolPct, i_poiPDHL, i_poiEM, i_poiSwing, i_fvg15m, i_fvg1h, i_fvg4h, i_fvg1d, effPwc, effEm, livePdh, livePdl, livePwh, livePwl, swingHs, swingLs, f15Lo, f15Hi, f60Lo, f60Hi, f240Lo, f240Hi, fDLo, fDHi)
            array.set(poiArr, wi, pHit)
            bool okDraw = not i_poiOnly or pHit != ""
            bool isUpW  = (zLo + zHi) * 0.5 >= close
            if okDraw and ((isUpW and upDrawn < halfCap) or (not isUpW and dnDrawn < halfCap))
                [sfx, isUsedZ] = f_wt_badges(zLo, zHi, pHit, i_wtFresh, i_wtPwcDir, effPwc, curDayH, curDayL)
                f_draw_wt_zone(drawnBoxes, drawnLines, drawnLabels, zLo, zHi, array.get(wTg, wi) + sfx, i_colWt, array.get(wRk, wi), pHit != "", isUsedZ, i_wtCenterLn, rightX, isPill, lblSize)
                array.set(usedW, wi, true)
                if isUpW
                    upDrawn += 1
                else
                    dnDrawn += 1
        for wi = 0 to wn - 1
            if upDrawn + dnDrawn >= i_wtTopN
                break
            if not array.get(usedW, wi)
                string pHit = array.get(poiArr, wi)
                if not i_poiOnly or pHit != ""
                    float zLo2 = array.get(wLo, wi)
                    float zHi2 = array.get(wHi, wi)
                    [sfx2, isUsedZ2] = f_wt_badges(zLo2, zHi2, pHit, i_wtFresh, i_wtPwcDir, effPwc, curDayH, curDayL)
                    f_draw_wt_zone(drawnBoxes, drawnLines, drawnLabels, zLo2, zHi2, array.get(wTg, wi) + sfx2, i_colWt, array.get(wRk, wi), pHit != "", isUsedZ2, i_wtCenterLn, rightX, isPill, lblSize)
                    upDrawn += 1

if doRedraw and not i_weightMode
    int n = array.size(allPx)
    if n >= 2
        for i = 0 to n - 2
            int minIdx = i
            for j = i + 1 to n - 1
                if array.get(allPx, j) < array.get(allPx, minIdx)
                    minIdx := j
            if minIdx != i
                float  tmpP = array.get(allPx, i)
                int    tmpG = array.get(allPl, i)
                string tmpT = array.get(allTg, i)
                array.set(allPx, i, array.get(allPx, minIdx))
                array.set(allPl, i, array.get(allPl, minIdx))
                array.set(allTg, i, array.get(allTg, minIdx))
                array.set(allPx, minIdx, tmpP)
                array.set(allPl, minIdx, tmpG)
                array.set(allTg, minIdx, tmpT)
    int idx = 0
    while idx < n
        float  zLo  = array.get(allPx, idx)
        float  zHi  = zLo
        int    zPl  = array.get(allPl, idx)
        string zTg  = array.get(allTg, idx)
        int    zCnt = 1
        if i_mergeZones
            bool merging = true
            while merging
                if idx + 1 < n
                    float nxt  = array.get(allPx, idx + 1)
                    bool gapOk = (nxt - zHi) / math.max(zLo, 1.0) * 100.0 <= i_zoneGapPct
                    bool maxOk = (nxt - zLo) / math.max(zLo, 1.0) * 100.0 <= i_maxZonePct
                    if gapOk and maxOk
                        idx  += 1
                        zHi  := nxt
                        zPl  := math.max(zPl, array.get(allPl, idx))
                        zCnt += 1
                    else
                        merging := false
                else
                    merging := false
        string poiHit = f_match_poi(zLo, zHi, i_poiTolPct, i_poiPDHL, i_poiEM, i_poiSwing, i_fvg15m, i_fvg1h, i_fvg4h, i_fvg1d, effPwc, effEm, livePdh, livePdl, livePwh, livePwl, swingHs, swingLs, f15Lo, f15Hi, f60Lo, f60Hi, f240Lo, f240Hi, fDLo, fDHi)
        bool shouldDraw = not i_poiOnly or poiHit != "" or zPl == 3
        if shouldDraw
            color  col    = zPl == 3 ? i_colDW : zPl == 2 ? i_colW : i_colD
            int    lw     = (zPl == 3 or poiHit != "") ? 2 : 1
            string suffix = poiHit != "" ? "  [" + poiHit + "]" : ""
            if zCnt >= 2 and zHi > zLo
                string zTxt = "BÖLGE (" + str.tostring(zCnt) + ")  " + str.tostring(zLo, "#.00") + "–" + str.tostring(zHi, "#.00") + suffix
                f_draw_zone(drawnBoxes, drawnLabels, zLo, zHi, zTxt, col, lw, rightX, isPill, lblSize)
            else
                f_draw_line(drawnLines, drawnLabels, zLo, zTg + suffix, col, lw, line.style_solid, rightX, isPill, lblSize)
        idx += 1

if doRedraw and i_showPWC and activeSym != "" and effPwc > 0.0 and math.abs(effPwc - close) / math.max(close, 1.0) * 100.0 <= math.max(i_bandPct * 2.0, 20.0)
    f_draw_line(drawnLines, drawnLabels, effPwc, "PWC (" + activeShort + ")  " + str.tostring(effPwc, "#.00"), i_colPWC, 1, line.style_dashed, rightX, isPill, lblSize)

if doRedraw and i_drawPoiRef
    color poiCol = color.rgb(15, 118, 110)
    if i_poiPDHL and not na(livePdh) and math.abs(livePdh - close) / math.max(close, 1.0) * 100.0 <= i_bandPct
        f_draw_line(drawnLines, drawnLabels, livePdh, "PDH " + str.tostring(livePdh, "#.00"), poiCol, 1, line.style_dotted, rightX, false, size.tiny)
    if i_poiPDHL and not na(livePdl) and math.abs(livePdl - close) / math.max(close, 1.0) * 100.0 <= i_bandPct
        f_draw_line(drawnLines, drawnLabels, livePdl, "PDL " + str.tostring(livePdl, "#.00"), poiCol, 1, line.style_dotted, rightX, false, size.tiny)
    if i_poiPDHL and not na(livePwh) and math.abs(livePwh - close) / math.max(close, 1.0) * 100.0 <= i_bandPct
        f_draw_line(drawnLines, drawnLabels, livePwh, "PWH " + str.tostring(livePwh, "#.00"), poiCol, 1, line.style_dotted, rightX, false, size.tiny)
    if i_poiPDHL and not na(livePwl) and math.abs(livePwl - close) / math.max(close, 1.0) * 100.0 <= i_bandPct
        f_draw_line(drawnLines, drawnLabels, livePwl, "PWL " + str.tostring(livePwl, "#.00"), poiCol, 1, line.style_dotted, rightX, false, size.tiny)
    if i_fvg1d
        f_draw_fvg_refs(drawnBoxes, drawnLabels, fDLo, fDHi, "1G FVG", poiCol, i_bandPct, rightX)
    if i_fvg4h
        f_draw_fvg_refs(drawnBoxes, drawnLabels, f240Lo, f240Hi, "4S FVG", poiCol, i_bandPct, rightX)
    if i_fvg1h
        f_draw_fvg_refs(drawnBoxes, drawnLabels, f60Lo, f60Hi, "1S FVG", poiCol, i_bandPct, rightX)
    if i_fvg15m
        f_draw_fvg_refs(drawnBoxes, drawnLabels, f15Lo, f15Hi, "15dk FVG", poiCol, i_bandPct, rightX)
`;
}

/**
 * Single-symbol fallback generator (delegates cleanly to the unified multi-symbol format with 1 bundle).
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
  const weightedZones =
    mode === 'weighted'
      ? levels.slice(0, 48).map((lv) => ({
          price: lv.price,
          zoneLow: lv.zoneLow,
          zoneHigh: lv.zoneHigh,
          score: lv.score,
          rank: lv.rank,
          dominantTf: lv.dominantTf,
        }))
      : [];
  return generateMultiSymbolPineScript(
    [
      {
        symbol,
        shortName: symbol,
        decimals,
        currentPrice,
        pwcPrice,
        emPoints,
        asOfDate,
        levels,
        weightedZones,
      },
    ],
    mode
  );
}
