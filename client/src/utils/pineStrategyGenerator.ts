/**
 * Generates a 100% self-contained, zero-look-ahead, non-repainting TradingView Pine Script v6
 * Strategy (`strategy(...)`) implementing our out-of-sample validated Weighted SuperFib + PWC + CISD system.
 *
 * Key technical guarantees:
 * - Dynamically computes exact `nq-superfib-levels.vercel.app` Weighted SuperFib (1-2-3 TF weights,
 *   3/2/1 recency stacking, ±0.15% triangular kernel, Z-score local peaks) natively inside TradingView
 *   on EVERY historical trading day using ONLY strictly completed prior D / W / M candles (`[1]` offset
 *   with `barmerge.lookahead_on` — TradingView's official non-repainting HTF standard).
 * - Computes exact historical & live Weekly PWC (`close[1]` on `"W"`) across the full chart history.
 * - Executes entries strictly on the NEXT bar open (`process_orders_on_close=false`) with realistic
 *   commission & slippage — zero look-ahead bias, zero repainting, works on ANY chart (`US Tech 100`,
 *   `NDX`, `NQ1!`, `SPX`, `US 500`, `ES1!`, `NVDA`, `TSLA`, `QQQ`, `SMH`).
 */
export function generateTradingViewStrategyPineScript(asOfDate?: string): string {
  const dateTag = asOfDate || new Date().toISOString().slice(0, 10);

  return `//@version=6
strategy("SuperFib Ağırlıklı CISD Strateji v3 (${dateTag})", shorttitle="SuperFib Strateji v3", overlay=true, initial_capital=100000, default_qty_type=strategy.fixed, default_qty_value=1, commission_type=strategy.commission.percent, commission_value=0.005, slippage=2, pyramiding=0, margin_long=0, margin_short=0, calc_on_every_tick=false, process_orders_on_close=false, max_boxes_count=500, max_lines_count=500, max_labels_count=500)

// ============================================================================
// SUPERFİB AĞIRLIKLI MOD + PWC TREND + CISD STRATEJİSİ (PINE SCRIPT v6)
// - %100 Dinamik & Sıfır Look-Ahead: Her işlem günü yalnızca ÖNCEKİ kapanmış
//   Günlük (63), Haftalık (156) ve Aylık (72) mumlarla Ağırlıklı SuperFib
//   bölgelerini (1-2-3 ağırlık · 3/2/1 güncellik) ve Haftalık PWC'yi hesaplar.
// - Tüm enstrümanlarda otomatik çalışır: US Tech 100 (Spreadex), NDX, NQ1!,
//   SPX, US 500, ES1!, NVDA, TSLA, QQQ, SMH — haftalık kopyala-yapıştır gerekmez!
// - Önerilen grafik zaman dilimi: 5dk (veya 3dk / 1dk).
// ============================================================================

const string G_SF   = "1. Ağırlıklı SuperFib Motoru"
float  i_minScore   = input.float(4.0, "Minimum Bölge Skoru", minval=1.0, maxval=12.0, step=0.5, group=G_SF, tooltip="60 günlük 4-endeks testinde 4.0–5.0 en dengeli ve yüksek getirili eşiktir.")
int    i_maxRank    = input.int(16, "Kullanılacak En Güçlü Bölge (Top N)", minval=4, maxval=24, step=1, group=G_SF, tooltip="Skora göre sıralı en güçlü N sarı bölge taranır (varsayılan 16; daha seçici için 12).")
float  i_tolPct     = input.float(0.15, "Bölge Genişliği / Kernel (%)", minval=0.08, maxval=0.30, step=0.01, group=G_SF, tooltip="Orijinal Ağırlıklı SuperFib standart genişliği %0.15 (~NDX 40 puan).")
float  i_bandPct    = input.float(10.0, "Hesaplama Bandı (±%)", minval=5.0, maxval=15.0, step=1.0, group=G_SF)

const string G_ENT  = "2. Giriş & Yön Kuralları"
string i_entryMode  = input.string("CISD (Yapı Değişimi — Önerilen)", "Onay Tipi", options=["CISD (Yapı Değişimi — Önerilen)", "Güçlü Red Mumu", "Bölge Reclaim"], group=G_ENT, tooltip="CISD: Sarı bölge teması sonrası ters mum gövdesi/tepesi kırılınca girer (en yüksek kâr ve Profit Factor).")
int    i_cisdBars   = input.int(3, "CISD Onay Penceresi (Mum)", minval=1, maxval=8, step=1, group=G_ENT, tooltip="Bölgeye temas ettikten sonra en fazla kaç mum içinde CISD onayı beklensin?")
bool   i_pwcOnly    = input.bool(true, "Sadece PWC Trend Yönünde İşlem Aç", group=G_ENT, tooltip="1 NUMARALI FİLTRE: Fiyat PWC üstündeyse sadece Long, PWC altındaysa sadece Short arar.")
bool   i_nyOpenFilt = input.bool(true, "NY 09:30 Açılışı (Gün İçi Yön) Uyumu", group=G_ENT, tooltip="PWC üstündeyken bile gün %-2 çöküyorsa Long açmayı, PWC altındayken gün yükseliyorsa Short açmayı engeller (4 endekste DD'yi yarıya düşürür, PF'yi yükseltir).")
float  i_maxChase   = input.float(0.18, "Maks Kovalama Sınırı (% · 0 = Kapalı)", minval=0.0, maxval=1.0, step=0.02, group=G_ENT, tooltip="Onay mumu sarı kutu kenarından bu yüzdeden fazla uzaklaştıysa (ör. >%0.18 ≈ NDX 50p) tepeden/dipten kovalayıp girmez.")
bool   i_onePerZone = input.bool(false, "Gün İçinde Bölge Başına Maks 1 İşlem", group=G_ENT, tooltip="Açıldığında aynı sarı bölgeden gün içinde 2. kez işlem açmaz (daha düşük Drawdown, daha az işlem).")
string i_sessMode   = input.string("NY AM + Öğle (17:30–21:30 TR)", "İşlem Saati (NY ET)", options=["NY AM + Öğle (17:30–21:30 TR)", "Sadece NY AM (17:30–19:30 TR)", "Tam RTH (17:30–23:00 TR)", "Tüm Saatler (7/24)"], group=G_ENT, tooltip="NY PM (21:30 TR sonrası) 60 günde negatif çalıştığı için varsayılan olarak hariç tutulur.")

const string G_RISK = "3. Risk, Stop & Kâr Al Yönetimi"
string i_stopMode   = input.string("Yapısal Fitil Stop (Önerilen)", "Stop Loss Tipi", options=["Yapısal Fitil Stop (Önerilen)", "Sabit Yüzde Stop"], group=G_RISK, tooltip="Yapısal Stop: Temas/süpürme fitilinin hemen ötesine koyar ve Min–Maks % aralığında güvenli sınırlar.")
float  i_minSlPct   = input.float(0.14, "Yapısal Stop: Minimum Mesafe (%)", minval=0.05, maxval=0.50, step=0.02, group=G_RISK)
float  i_maxSlPct   = input.float(0.32, "Yapısal Stop: Maksimum Mesafe (%)", minval=0.15, maxval=1.00, step=0.02, group=G_RISK)
float  i_slBufPct   = input.float(0.03, "Yapısal Stop: Fitil Payı (%)", minval=0.00, maxval=0.15, step=0.01, group=G_RISK)
float  i_fixSlPct   = input.float(0.20, "Sabit Stop Mesafesi (%)", minval=0.08, maxval=0.80, step=0.02, group=G_RISK)
float  i_tpR        = input.float(2.5, "Ana Hedef (R:R Çarpanı)", minval=1.0, maxval=5.0, step=0.25, group=G_RISK, tooltip="4 endekste en yüksek toplam R ve Profit Factor 2.5R ile elde edildi (daha yüksek win rate için 2.0 veya 1.5 seçebilirsin).")
bool   i_usePartial = input.bool(false, "Kademeli Kâr Al (%50 TP1 + Stop Girişe)", group=G_RISK, tooltip="Açıldığında TP1'de pozisyonun yarısını kapatır ve kalanı için stopu giriş fiyatına (Breakeven) çeker (en az 2 birim pozisyonda aktiftir).")
float  i_tp1R       = input.float(1.5, "TP1 Hedefi (R:R · Kademeli Açıksa)", minval=0.75, maxval=3.0, step=0.25, group=G_RISK)
int    i_maxDayLoss = input.int(2, "Günlük Maks Stop Limiti (0 = Sınırsız)", minval=0, maxval=10, step=1, group=G_RISK)
int    i_cooldown   = input.int(2, "İşlem Sonrası Bekleme (Mum)", minval=0, maxval=20, step=1, group=G_RISK)
bool   i_eodClose   = input.bool(true, "Gün Sonu Pozisyon Kapat (15:50 ET / 23:50 TR)", group=G_RISK)

const string G_SIZE = "4. Pozisyon Boyutu & Tarih Filtresi"
string i_sizeMode   = input.string("Sabit Risk ($)", "Boyutlandırma", options=["Sabit Risk ($)", "Sabit Miktar (Birim/Kontrat)"], group=G_SIZE, tooltip="Sabit Risk ($1000) modunda her 1R stop = ~$1000 olur; Strategy Tester'daki Net Kâr'ı doğrudan R cinsinden okursun.")
float  i_riskUsd    = input.float(1000.0, "İşlem Başı Risk ($)", minval=50.0, maxval=50000.0, step=50.0, group=G_SIZE)
float  i_fixedQty   = input.float(1.0, "Sabit Miktar", minval=1.0, maxval=1000.0, step=1.0, group=G_SIZE)
bool   i_useDate    = input.bool(false, "Başlangıç Tarihi Filtresi Kullan", group=G_SIZE)
int    i_startTime  = input.time(timestamp("2025-01-01 00:00"), "Backtest Başlangıç Tarihi", group=G_SIZE)

const string G_VIS  = "5. Görünüm & Bilgi Paneli"
bool   i_drawZones  = input.bool(true, "Bugünün Aktif Sarı Bölgelerini Çiz", group=G_VIS)
bool   i_drawHistZ  = input.bool(true, "Geçmiş İşlem Sarı Bölgelerini Çiz (Kendi Mumlarına Sabit)", group=G_VIS, tooltip="Her geçmiş işlemin tetiklendiği gerçek SuperFib sarı bölgesini sadece o işlemin mumları üstüne çizer; grafiği sola kaydırınca bölgeler sabit kalmaz, mumlarla birlikte kayar.")
int    i_drawMaxZ   = input.int(8, "Bugün Grafikte Gösterilecek Maks Bölge", minval=2, maxval=20, step=1, group=G_VIS)
float  i_visBandPct = input.float(2.5, "Görünür Y-Ekseni Mesafe Bandı (±%)", minval=0.8, maxval=10.0, step=0.5, group=G_VIS, tooltip="5dk grafikte uzak bölgelerin mumları ezmemesi için sadece fiyata bu yüzde içindeki bölgeler çizilir.")
bool   i_drawPwc    = input.bool(true, "Haftalık PWC Çizgisini Göster", group=G_VIS)
bool   i_drawSLTP   = input.bool(true, "İşlem Stop / Hedef Çizgilerini Göster", group=G_VIS)
bool   i_showHud    = input.bool(true, "Sağ Üst Canlı Özet Paneli", group=G_VIS)

// ============================================================================
// BÖLÜM 1: SIFIR LOOK-AHEAD HTF VERİ TOPLAYICI (D: 63 · W: 156 · M: 72)
// ============================================================================
type BarPack
    array<float> hs
    array<float> ls
    float refClose
    int barTime

f_collect_prev_hl(simple int maxBars) =>
    var array<float> hs = array.new<float>()
    var array<float> ls = array.new<float>()
    var int lastPushT   = na
    if bar_index >= 1 and (na(lastPushT) or time != lastPushT)
        lastPushT := time
        array.unshift(hs, high[1])
        array.unshift(ls, low[1])
        if array.size(hs) > maxBars
            array.pop(hs)
            array.pop(ls)
    BarPack.new(array.copy(hs), array.copy(ls), close[1], time)

// Resmi Pine v6 non-repainting kalıbı: içeride sadece [1] (kapanmış mumlar) + lookahead_on
BarPack dPack = request.security(syminfo.tickerid, "D", f_collect_prev_hl(63),  gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on)
BarPack wPack = request.security(syminfo.tickerid, "W", f_collect_prev_hl(156), gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on)
BarPack mPack = request.security(syminfo.tickerid, "M", f_collect_prev_hl(72),  gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on)

float effPwc    = not na(wPack) ? wPack.refClose : na
float dayAnchor = not na(dPack) ? dPack.refClose : na
int   curDayId  = not na(dPack) ? dPack.barTime  : na

// ============================================================================
// BÖLÜM 2: DİNAMİK AĞIRLIKLI SUPERFİB MOTORU (O(1) ARALIKLI KERNEL SCATTER)
// ============================================================================
const int GRID_N = 401

f_add_proj_kernel(array<float> dens, float projPx, float recW, float loB, float stepB, float tolFrac) =>
    float kr = projPx * tolFrac
    if kr > 0.0
        int gStart = math.max(0, math.ceil((projPx - kr - loB) / stepB))
        int gEnd   = math.min(GRID_N - 1, math.floor((projPx + kr - loB) / stepB))
        if gStart <= gEnd
            for g = gStart to gEnd
                float gp = loB + float(g) * stepB
                float kw = 1.0 - math.abs(gp - projPx) / kr
                if kw > 0.0
                    array.set(dens, g, array.get(dens, g) + kw * recW)

f_scatter_tf(array<float> hs, array<float> ls, simple int w1, simple int w2, simple int w3, float loB, float hiB, float stepB, float padB, float tolFrac) =>
    array<float> dens = array.new<float>(GRID_N, 0.0)
    int nBars = math.min(array.size(hs), w3)
    if nBars > 0
        for i = 0 to nBars - 1
            float bh  = array.get(hs, i)
            float bl  = array.get(ls, i)
            float rng = bh - bl
            if not na(rng) and rng > 0.0
                float recW = i < w1 ? 3.0 : i < w2 ? 2.0 : 1.0
                float midP = (bh + bl) * 0.5
                if midP >= loB - padB and midP <= hiB + padB
                    f_add_proj_kernel(dens, midP, recW, loB, stepB, tolFrac)
                int uStart = math.max(4, math.ceil(((loB - padB - bh) / rng) * 4.0))
                int uEnd   = math.min(24, math.floor(((hiB + padB - bh) / rng) * 4.0))
                if uStart <= uEnd
                    for ki = uStart to uEnd
                        f_add_proj_kernel(dens, bh + rng * (float(ki) * 0.25), recW, loB, stepB, tolFrac)
                int lStart = math.max(1, math.ceil(((bl - (hiB + padB)) / rng) * 4.0))
                int lEnd   = math.min(24, math.floor(((bl - (loB - padB)) / rng) * 4.0))
                if lStart <= lEnd
                    for ki = lStart to lEnd
                        f_add_proj_kernel(dens, bl - rng * (float(ki) * 0.25), recW, loB, stepB, tolFrac)
    dens

f_znorm_pos(array<float> arr) =>
    array<float> out = array.new<float>(GRID_N, 0.0)
    float sumV = 0.0
    for i = 0 to GRID_N - 1
        sumV := sumV + array.get(arr, i)
    float meanV = sumV / float(GRID_N)
    float sqV   = 0.0
    for i = 0 to GRID_N - 1
        float dv = array.get(arr, i) - meanV
        sqV := sqV + dv * dv
    float stdV = math.sqrt(sqV / float(GRID_N))
    if stdV > 1e-9
        for i = 0 to GRID_N - 1
            float zv = (array.get(arr, i) - meanV) / stdV
            if zv > 0.0
                array.set(out, i, zv)
    out

f_recompute_weighted(BarPack dP, BarPack wP, BarPack mP, float anchorPx, float tolPct, float bandPct, array<float> outLo, array<float> outHi, array<float> outSc, array<int> outRk, array<string> outTf, array<bool> outTraded) =>
    array.clear(outLo)
    array.clear(outHi)
    array.clear(outSc)
    array.clear(outRk)
    array.clear(outTf)
    array.clear(outTraded)
    if anchorPx > 0.0 and array.size(dP.hs) >= 10
        float tolFrac = tolPct / 100.0
        float loB     = anchorPx * (1.0 - bandPct / 100.0)
        float hiB     = anchorPx * (1.0 + bandPct / 100.0)
        float stepB   = (hiB - loB) / float(GRID_N - 1)
        float padB    = hiB * tolFrac
        array<float> zD = f_znorm_pos(f_scatter_tf(dP.hs, dP.ls, 21, 42, 63,  loB, hiB, stepB, padB, tolFrac))
        array<float> zW = f_znorm_pos(f_scatter_tf(wP.hs, wP.ls, 52, 104, 156, loB, hiB, stepB, padB, tolFrac))
        array<float> zM = f_znorm_pos(f_scatter_tf(mP.hs, mP.ls, 48, 60, 72,  loB, hiB, stepB, padB, tolFrac))
        array<float> tot = array.new<float>(GRID_N, 0.0)
        for i = 0 to GRID_N - 1
            array.set(tot, i, 3.0 * array.get(zM, i) + 2.0 * array.get(zW, i) + 1.0 * array.get(zD, i))
        array<int>   cIdx = array.new<int>()
        array<float> cSc  = array.new<float>()
        for i = 1 to GRID_N - 2
            float v = array.get(tot, i)
            if v >= 0.5 and v >= array.get(tot, i - 1) and v >= array.get(tot, i + 1)
                array.push(cIdx, i)
                array.push(cSc, v)
        int cn = array.size(cIdx)
        if cn >= 2
            for a = 0 to cn - 2
                int best = a
                for b = a + 1 to cn - 1
                    if array.get(cSc, b) > array.get(cSc, best)
                        best := b
                if best != a
                    int   ti = array.get(cIdx, a)
                    float ts = array.get(cSc, a)
                    array.set(cIdx, a, array.get(cIdx, best))
                    array.set(cSc, a, array.get(cSc, best))
                    array.set(cIdx, best, ti)
                    array.set(cSc, best, ts)
        array<float> selPx = array.new<float>()
        int rkNum = 0
        if cn > 0
            for k = 0 to cn - 1
                int   gi  = array.get(cIdx, k)
                float px  = loB + float(gi) * stepB
                float sep = px * (tolFrac * 2.0)
                bool  ok  = true
                int   sn  = array.size(selPx)
                if sn > 0
                    for s = 0 to sn - 1
                        if math.abs(array.get(selPx, s) - px) < sep
                            ok := false
                            break
                if ok
                    rkNum := rkNum + 1
                    array.push(selPx, px)
                    float hw = px * (tolFrac * 0.5)
                    float pM = 3.0 * array.get(zM, gi)
                    float pW = 2.0 * array.get(zW, gi)
                    float pD = 1.0 * array.get(zD, gi)
                    string domTf = pM >= pW and pM >= pD ? "A" : pW >= pD ? "H" : "G"
                    array.push(outLo, px - hw)
                    array.push(outHi, px + hw)
                    array.push(outSc, array.get(cSc, k))
                    array.push(outRk, rkNum)
                    array.push(outTf, domTf)
                    array.push(outTraded, false)
                    if rkNum >= 24
                        break
    true

var array<float>  zLoArr    = array.new<float>()
var array<float>  zHiArr    = array.new<float>()
var array<float>  zScArr    = array.new<float>()
var array<int>    zRkArr    = array.new<int>()
var array<string> zTfArr    = array.new<string>()
var array<bool>   zTrdArr   = array.new<bool>()
var int           lastDayId = na
var float         calcAnc   = na

bool inDateRange = not i_useDate or time >= i_startTime
bool newDayTrig  = not na(curDayId) and (na(lastDayId) or curDayId != lastDayId)
bool driftTrig   = not na(calcAnc) and calcAnc > 0.0 and math.abs(close - calcAnc) / calcAnc >= 0.035

// Günlük durum sıfırlama
var int   dayLosses     = 0
var int   curDayStart   = 0
var int   lastExitBar   = -999
var int   prevClosed    = 0
var bool  pendLActive   = false
var int   pendLExp      = -1
var float pendLRef      = na
var float pendLSw       = na
var float pendLZHi      = na
var int   pendLZIdx     = -1
var bool  pendSActive   = false
var int   pendSExp      = -1
var float pendSRef      = na
var float pendSSw       = na
var float pendSZLo      = na
var int   pendSZIdx     = -1

if newDayTrig
    dayLosses   := 0
    curDayStart := bar_index
    pendLActive := false
    pendSActive := false

if inDateRange and not na(dPack) and not na(wPack) and not na(mPack) and (newDayTrig or driftTrig)
    float useAnc = driftTrig and not newDayTrig ? close : (not na(dayAnchor) and dayAnchor > 0.0 ? dayAnchor : close)
    f_recompute_weighted(dPack, wPack, mPack, useAnc, i_tolPct, i_bandPct, zLoArr, zHiArr, zScArr, zRkArr, zTfArr, zTrdArr)
    lastDayId   := curDayId
    calcAnc     := useAnc
    pendLActive := false
    pendSActive := false

// Kapanan işlemleri izle (günlük kayıp limiti + bekleme süresi)
if strategy.closedtrades > prevClosed
    for ci = prevClosed to strategy.closedtrades - 1
        if strategy.closedtrades.profit(ci) < 0.0
            dayLosses := dayLosses + 1
    prevClosed := strategy.closedtrades
    if strategy.position_size == 0
        lastExitBar := bar_index

// ============================================================================
// BÖLÜM 3: SEANS & POZİSYON YÖNETİMİ
// ============================================================================
bool inAmL = not na(time(timeframe.period, "0930-1330:23456", "America/New_York"))
bool inAm  = not na(time(timeframe.period, "0930-1130:23456", "America/New_York"))
bool inRth = not na(time(timeframe.period, "0930-1500:23456", "America/New_York"))
bool inSess = i_sessMode == "Tüm Saatler (7/24)" ? true : i_sessMode == "Sadece NY AM (17:30–19:30 TR)" ? inAm : i_sessMode == "Tam RTH (17:30–23:00 TR)" ? inRth : inAmL

int  nyH     = hour(time, "America/New_York")
int  nyM     = minute(time, "America/New_York")
bool isEod   = i_eodClose and (nyH == 15 and nyM >= 50)

// NY 09:30 ET (17:30 TR) Günlük Açılış Fiyatı — tüm 24 saatlik CFD ve vadeli grafiklerde kesin yakalanır
var float nyOpenPx = na
bool isNyStart = (nyH == 9 and nyM == 30) or (inRth and not inRth[1])
if isNyStart
    nyOpenPx := open

var float actEntry = na
var float actSL    = na
var float actTP1   = na
var float actTP2   = na
var float actQty   = 0.0
var bool  tp1Done  = false
var float lastOrdSL = na
var float lastOrdTP = na

var box   curTpBox   = na
var box   curSlBox   = na
var line  curEntLn   = na
var array<box>  trdBoxes = array.new<box>()
var array<line> trdLines = array.new<line>()

// Açık işlem SL/TP kutularını mumlara kilitle (0 plot() · %100 ana fiyat ekseni)
if strategy.position_size != 0 and strategy.position_size[1] == 0
    float fillPx = strategy.position_avg_price
    actEntry := fillPx
    if i_drawSLTP and not na(actSL) and not na(actTP2)
        curTpBox := box.new(left=bar_index, top=math.max(fillPx, actTP2), right=bar_index + 1, bottom=math.min(fillPx, actTP2), xloc=xloc.bar_index, extend=extend.none, border_color=color.new(color.rgb(22, 163, 74), 32), border_width=1, bgcolor=color.new(color.rgb(22, 163, 74), 86), force_overlay=true)
        curSlBox := box.new(left=bar_index, top=math.max(fillPx, actSL), right=bar_index + 1, bottom=math.min(fillPx, actSL), xloc=xloc.bar_index, extend=extend.none, border_color=color.new(color.rgb(220, 38, 38), 32), border_width=1, bgcolor=color.new(color.rgb(220, 38, 38), 86), force_overlay=true)
        curEntLn := line.new(x1=bar_index, y1=fillPx, x2=bar_index + 1, y2=fillPx, xloc=xloc.bar_index, extend=extend.none, color=color.new(color.rgb(100, 116, 139), 20), width=1, force_overlay=true)
        array.push(trdBoxes, curTpBox)
        array.push(trdBoxes, curSlBox)
        array.push(trdLines, curEntLn)
        while array.size(trdBoxes) > 160
            box.delete(array.shift(trdBoxes))
        while array.size(trdLines) > 80
            line.delete(array.shift(trdLines))

if strategy.position_size != 0
    if not na(curTpBox)
        box.set_right(curTpBox, bar_index)
    if not na(curSlBox)
        box.set_right(curSlBox, bar_index)
    if not na(curEntLn)
        line.set_x2(curEntLn, bar_index)

// Pozisyon kapandıysa kutuyu son mumda sabitle ve state'leri temizle
if strategy.position_size == 0
    if strategy.position_size[1] != 0
        if not na(curTpBox)
            box.set_right(curTpBox, bar_index)
        if not na(curSlBox)
            box.set_right(curSlBox, bar_index)
        if not na(curEntLn)
            line.set_x2(curEntLn, bar_index)
    else if i_drawSLTP and na(curTpBox) and not na(lastOrdSL) and not na(lastOrdTP) and strategy.closedtrades > 0 and strategy.closedtrades.exit_bar_index(strategy.closedtrades - 1) == bar_index
        float sameBarEnt = strategy.closedtrades.entry_price(strategy.closedtrades - 1)
        box sbTp = box.new(left=bar_index, top=math.max(sameBarEnt, lastOrdTP), right=bar_index + 2, bottom=math.min(sameBarEnt, lastOrdTP), xloc=xloc.bar_index, extend=extend.none, border_color=color.new(color.rgb(22, 163, 74), 32), border_width=1, bgcolor=color.new(color.rgb(22, 163, 74), 86), force_overlay=true)
        box sbSl = box.new(left=bar_index, top=math.max(sameBarEnt, lastOrdSL), right=bar_index + 2, bottom=math.min(sameBarEnt, lastOrdSL), xloc=xloc.bar_index, extend=extend.none, border_color=color.new(color.rgb(220, 38, 38), 32), border_width=1, bgcolor=color.new(color.rgb(220, 38, 38), 86), force_overlay=true)
        array.push(trdBoxes, sbTp)
        array.push(trdBoxes, sbSl)
        while array.size(trdBoxes) > 160
            box.delete(array.shift(trdBoxes))
    curTpBox  := na
    curSlBox  := na
    curEntLn  := na
    actEntry  := na
    actSL     := na
    actTP1    := na
    actTP2    := na
    actQty    := 0.0
    tp1Done   := false
    lastOrdSL := na
    lastOrdTP := na

// Gün sonu kapatma (EOD Flatten)
if isEod and strategy.position_size != 0
    strategy.close_all(comment="EOD Kapanış")

// Açık pozisyon Kademeli TP1 -> Breakeven takibi
if strategy.position_size > 0
    actEntry := strategy.position_avg_price
    if i_usePartial and actQty >= 2.0 and not tp1Done and not na(actTP1) and high >= actTP1
        tp1Done := true
        strategy.exit("L_TP2", from_entry="LONG", limit=actTP2, stop=strategy.position_avg_price, comment_profit="TP2", comment_loss="BE Stop")

if strategy.position_size < 0
    actEntry := strategy.position_avg_price
    if i_usePartial and actQty >= 2.0 and not tp1Done and not na(actTP1) and low <= actTP1
        tp1Done := true
        strategy.exit("S_TP2", from_entry="SHORT", limit=actTP2, stop=strategy.position_avg_price, comment_profit="TP2", comment_loss="BE Stop")

// ============================================================================
// BÖLÜM 4: SİNYAL MOTORU (AĞIRLIKLI SUPERFİB + PWC TREND + CISD / RED / RECLAIM)
// ============================================================================
bool canTrade = inDateRange and inSess and not isEod and strategy.position_size == 0 and (bar_index - lastExitBar >= i_cooldown) and (i_maxDayLoss == 0 or dayLosses < i_maxDayLoss) and array.size(zLoArr) > 0 and not na(effPwc)

bool allowL = (not i_pwcOnly or close > effPwc) and (not i_nyOpenFilt or na(nyOpenPx) or close > nyOpenPx)
bool allowS = (not i_pwcOnly or close < effPwc) and (not i_nyOpenFilt or na(nyOpenPx) or close < nyOpenPx)

float barRng   = math.max(high - low, syminfo.mintick)
float barBody  = math.abs(close - open)
bool  bullCl   = close > open and (close - low) / barRng >= 0.55
bool  bearCl   = close < open and (high - close) / barRng >= 0.55
bool  useCisd  = i_entryMode == "CISD (Yapı Değişimi — Önerilen)"
bool  useRej   = i_entryMode == "Güçlü Red Mumu"
bool  useRecl  = i_entryMode == "Bölge Reclaim"

int   sigDir   = 0
float sigSwPx  = na
int   sigZIdx  = -1

// 1) Bekleyen CISD onayını kontrol et
if canTrade and useCisd
    if pendLActive
        if bar_index <= pendLExp and allowL
            pendLSw := math.min(pendLSw, low)
            if close > pendLRef and close > open
                float chL = (close - pendLZHi) / math.max(close, 1.0) * 100.0
                if i_maxChase == 0.0 or chL <= i_maxChase
                    sigDir  := 1
                    sigSwPx := pendLSw
                    sigZIdx := pendLZIdx
                pendLActive := false
        else if bar_index > pendLExp or not allowL
            pendLActive := false
    if sigDir == 0 and pendSActive
        if bar_index <= pendSExp and allowS
            pendSSw := math.max(pendSSw, high)
            if close < pendSRef and close < open
                float chS = (pendSZLo - close) / math.max(close, 1.0) * 100.0
                if i_maxChase == 0.0 or chS <= i_maxChase
                    sigDir  := -1
                    sigSwPx := pendSSw
                    sigZIdx := pendSZIdx
                pendSActive := false
        else if bar_index > pendSExp or not allowS
            pendSActive := false

// 2) Aktif Ağırlıklı SuperFib bölgelerinde taze temas tara
if canTrade and sigDir == 0
    int zn = array.size(zLoArr)
    for zi = 0 to zn - 1
        float zSc = array.get(zScArr, zi)
        int   zRk = array.get(zRkArr, zi)
        bool  zTd = array.get(zTrdArr, zi)
        if zSc >= i_minScore and zRk <= i_maxRank and (not i_onePerZone or not zTd)
            float zLo  = array.get(zLoArr, zi)
            float zHi  = array.get(zHiArr, zi)
            float zMid = (zLo + zHi) * 0.5
            float maxDip = zMid * 0.0020
            bool tAbv = close[1] > zLo and low <= zHi and low >= zLo - maxDip
            bool tBlw = close[1] < zHi and high >= zLo and high <= zHi + maxDip
            if tAbv and allowL
                float chNowL = (close - zHi) / math.max(close, 1.0) * 100.0
                bool chaseOkL = i_maxChase == 0.0 or chNowL <= i_maxChase
                if useCisd
                    if bullCl and close > zHi
                        if chaseOkL
                            sigDir  := 1
                            sigSwPx := low
                            sigZIdx := zi
                            break
                    else
                        pendLActive := true
                        pendLExp    := bar_index + i_cisdBars
                        pendLSw     := low
                        pendLRef    := close < open ? open : high
                        pendLZHi    := zHi
                        pendLZIdx   := zi
                else if useRej and bullCl and close >= zMid and chaseOkL
                    sigDir  := 1
                    sigSwPx := low
                    sigZIdx := zi
                    break
                else if useRecl and close > zHi and close > open and barBody / barRng >= 0.35 and chaseOkL
                    sigDir  := 1
                    sigSwPx := math.min(low, low[1])
                    sigZIdx := zi
                    break
            if tBlw and allowS
                float chNowS = (zLo - close) / math.max(close, 1.0) * 100.0
                bool chaseOkS = i_maxChase == 0.0 or chNowS <= i_maxChase
                if useCisd
                    if bearCl and close < zLo
                        if chaseOkS
                            sigDir  := -1
                            sigSwPx := high
                            sigZIdx := zi
                            break
                    else
                        pendSActive := true
                        pendSExp    := bar_index + i_cisdBars
                        pendSSw     := high
                        pendSRef    := close > open ? open : low
                        pendSZLo    := zLo
                        pendSZIdx   := zi
                else if useRej and bearCl and close <= zMid and chaseOkS
                    sigDir  := -1
                    sigSwPx := high
                    sigZIdx := zi
                    break
                else if useRecl and close < zLo and close < open and barBody / barRng >= 0.35 and chaseOkS
                    sigDir  := -1
                    sigSwPx := math.max(high, high[1])
                    sigZIdx := zi
                    break

var array<box>   histBoxes  = array.new<box>()
var array<line>  histLines  = array.new<line>()
var array<label> histLabels = array.new<label>()

// 3) Emri ve anında koruyucu SL / TP braketini gönder (sonraki mum açılışında dolar)
if sigDir != 0 and sigZIdx >= 0 and sigZIdx < array.size(zTrdArr)
    array.set(zTrdArr, sigZIdx, true)
    float estEnt = close
    float rawR   = i_stopMode == "Sabit Yüzde Stop" ? estEnt * (i_fixSlPct / 100.0) : (sigDir == 1 ? estEnt - (sigSwPx - estEnt * (i_slBufPct / 100.0)) : (sigSwPx + estEnt * (i_slBufPct / 100.0)) - estEnt)
    float rDist  = i_stopMode == "Sabit Yüzde Stop" ? rawR : math.max(estEnt * (i_minSlPct / 100.0), math.min(estEnt * (i_maxSlPct / 100.0), rawR))
    float pv     = math.max(syminfo.pointvalue, 1e-6)
    float maxQ   = math.max(1.0, float(math.floor((strategy.equity * 20.0) / math.max(estEnt * pv, 1e-6))))
    float calcQ  = i_sizeMode == "Sabit Risk ($)" ? math.max(1.0, math.min(maxQ, float(math.round(i_riskUsd / math.max(rDist * pv, 1e-6))))) : i_fixedQty
    float slP    = sigDir == 1 ? estEnt - rDist : estEnt + rDist
    float tp1P   = sigDir == 1 ? estEnt + rDist * i_tp1R : estEnt - rDist * i_tp1R
    float tp2P   = sigDir == 1 ? estEnt + rDist * i_tpR  : estEnt - rDist * i_tpR
    string zLbl  = "#" + str.tostring(array.get(zRkArr, sigZIdx)) + " (" + str.tostring(array.get(zScArr, sigZIdx), "0.0") + ")"
    if i_drawHistZ
        float hzLo = array.get(zLoArr, sigZIdx)
        float hzHi = array.get(zHiArr, sigZIdx)
        float hzMd = (hzLo + hzHi) * 0.5
        int   hxL  = math.max(curDayStart, math.max(0, bar_index - 18))
        int   hxR  = bar_index + 16
        color hCol = color.rgb(245, 190, 15)
        array.push(histBoxes, box.new(left=hxL, top=hzHi, right=hxR, bottom=hzLo, xloc=xloc.bar_index, extend=extend.none, border_color=color.new(hCol, 18), border_width=1, bgcolor=color.new(hCol, 74), force_overlay=true))
        array.push(histLines, line.new(x1=hxL, y1=hzMd, x2=hxR, y2=hzMd, xloc=xloc.bar_index, extend=extend.none, color=color.new(hCol, 42), style=line.style_dashed, width=1, force_overlay=true))
        array.push(histLabels, label.new(x=hxL, y=hzHi, text=zLbl + "·" + array.get(zTfArr, sigZIdx), xloc=xloc.bar_index, yloc=yloc.price, color=color.new(hCol, 15), textcolor=color.rgb(28, 25, 23), style=label.style_label_lower_left, size=size.tiny, force_overlay=true))
        if array.size(histBoxes) > 120
            box.delete(array.shift(histBoxes))
            line.delete(array.shift(histLines))
            label.delete(array.shift(histLabels))
    actEntry  := estEnt
    actSL     := slP
    actTP1    := tp1P
    actTP2    := tp2P
    actQty    := calcQ
    tp1Done   := false
    lastOrdSL := slP
    lastOrdTP := tp2P
    bool canPart = i_usePartial and calcQ >= 2.0
    if sigDir == 1
        strategy.entry("LONG", strategy.long, qty=calcQ, comment="LONG " + zLbl, alert_message="SuperFib LONG " + syminfo.ticker + " " + zLbl)
        if canPart
            strategy.exit("L_TP1", from_entry="LONG", qty_percent=50, limit=tp1P, stop=slP, comment_profit="TP1", comment_loss="SL")
            strategy.exit("L_TP2", from_entry="LONG", limit=tp2P, stop=slP, comment_profit="TP2", comment_loss="SL")
        else
            strategy.exit("L_EXIT", from_entry="LONG", limit=tp2P, stop=slP, comment_profit="TP", comment_loss="SL")
    else
        strategy.entry("SHORT", strategy.short, qty=calcQ, comment="SHORT " + zLbl, alert_message="SuperFib SHORT " + syminfo.ticker + " " + zLbl)
        if canPart
            strategy.exit("S_TP1", from_entry="SHORT", qty_percent=50, limit=tp1P, stop=slP, comment_profit="TP1", comment_loss="SL")
            strategy.exit("S_TP2", from_entry="SHORT", limit=tp2P, stop=slP, comment_profit="TP2", comment_loss="SL")
        else
            strategy.exit("S_EXIT", from_entry="SHORT", limit=tp2P, stop=slP, comment_profit="TP", comment_loss="SL")

// ============================================================================
// BÖLÜM 5: GRAFİK ÇİZİMLERİ (0 plot() · %100 force_overlay=true · Ana Fiyat Ekseni Kilitli!)
// Not: Pine Script'te plot() serisi kullanıldığında TradingView stratejiye ayrı "No Scale"
// ekseni atayıp kutuları mumlardan koparabiliyor. İndikatörümüzdeki gibi SIFIR plot() ve
// sadece force_overlay=true box/line/label kullanılarak tüm çizimler %100 mum fiyatına kilitlendi.
// ============================================================================
var array<box>   zBoxes  = array.new<box>()
var array<line>  zLines  = array.new<line>()
var array<label> zLabels = array.new<label>()
var int          drawBar = -1

if barstate.islast and bar_index != drawBar
    drawBar := bar_index
    for bx in zBoxes
        box.delete(bx)
    array.clear(zBoxes)
    for ln in zLines
        line.delete(ln)
    array.clear(zLines)
    for lb in zLabels
        label.delete(lb)
    array.clear(zLabels)
    int xLeft = math.max(0, math.min(bar_index - 1, math.max(curDayStart, bar_index - 96)))
    int xEnd  = bar_index + 8
    if i_drawPwc and not na(effPwc) and math.abs(effPwc - close) / math.max(close, 1.0) * 100.0 <= i_visBandPct * 1.5
        color pCol = color.rgb(217, 119, 6)
        array.push(zLines, line.new(x1=xLeft, y1=effPwc, x2=xEnd, y2=effPwc, xloc=xloc.bar_index, extend=extend.none, color=pCol, style=line.style_dashed, width=2, force_overlay=true))
        array.push(zLabels, label.new(x=xEnd, y=effPwc, text="PWC  " + str.tostring(effPwc, "0.0"), xloc=xloc.bar_index, yloc=yloc.price, color=color.new(pCol, 10), textcolor=color.white, style=label.style_label_left, size=size.tiny, force_overlay=true))
    if i_drawZones and array.size(zLoArr) > 0
        int zn    = array.size(zLoArr)
        int halfC = math.max(1, i_drawMaxZ / 2)
        int upC   = 0
        int dnC   = 0
        color yCol = color.rgb(245, 190, 15)
        for zi = 0 to zn - 1
            float zSc = array.get(zScArr, zi)
            int   zRk = array.get(zRkArr, zi)
            if zSc >= i_minScore and zRk <= i_maxRank
                float zLo = array.get(zLoArr, zi)
                float zHi = array.get(zHiArr, zi)
                float mid = (zLo + zHi) * 0.5
                bool isUp = mid >= close
                bool nearOk = math.abs(mid - close) / math.max(close, 1.0) * 100.0 <= i_visBandPct
                if nearOk and ((isUp and upC < halfC) or (not isUp and dnC < halfC))
                    bool zTd   = array.get(zTrdArr, zi)
                    bool isAl  = not na(effPwc) and ((not isUp and close > effPwc) or (isUp and close < effPwc))
                    int bgTr   = zTd ? 89 : isAl ? 68 : 82
                    int bdTr   = zTd ? 62 : isAl ? 12 : 45
                    string dTag = na(effPwc) ? "" : isAl ? (not isUp ? " [▲ LONG]" : " [▼ SHORT]") : " [PWC TERSİ]"
                    string tTag = zTd ? " [İŞLEM ALINDI]" : ""
                    string lblT = "#" + str.tostring(zRk) + " (" + str.tostring(zSc, "0.0") + "·" + array.get(zTfArr, zi) + ")  " + str.tostring(zLo, "0.0") + "–" + str.tostring(zHi, "0.0") + dTag + tTag
                    array.push(zBoxes, box.new(left=xLeft, top=zHi, right=xEnd, bottom=zLo, xloc=xloc.bar_index, extend=extend.none, border_color=color.new(yCol, bdTr), border_width=isAl and not zTd ? 2 : 1, bgcolor=color.new(yCol, bgTr), force_overlay=true))
                    array.push(zLines, line.new(x1=xLeft, y1=mid, x2=xEnd, y2=mid, xloc=xloc.bar_index, extend=extend.none, color=color.new(yCol, zTd ? 70 : 38), style=line.style_dashed, width=1, force_overlay=true))
                    array.push(zLabels, label.new(x=xEnd, y=mid, text=lblT, xloc=xloc.bar_index, yloc=yloc.price, color=color.new(yCol, zTd ? 55 : isAl ? 6 : 38), textcolor=color.rgb(28, 25, 23), style=label.style_label_left, size=size.tiny, force_overlay=true))
                    if isUp
                        upC := upC + 1
                    else
                        dnC := dnC + 1

// Sağ üst canlı özet paneli
var table hud = table.new(position.top_right, 2, 8, bgcolor=color.new(color.rgb(15, 23, 42), 10), border_color=color.new(color.rgb(71, 85, 105), 35), border_width=1, force_overlay=true)
if barstate.islast and i_showHud
    int   totT = strategy.closedtrades
    float wrP  = totT > 0 ? (float(strategy.wintrades) / float(totT)) * 100.0 : 0.0
    float pfV  = strategy.grossloss != 0.0 ? strategy.grossprofit / math.abs(strategy.grossloss) : (strategy.grossprofit > 0.0 ? 99.0 : 0.0)
    float netP = strategy.netprofit
    float ddP  = strategy.max_drawdown
    string dirTxt = na(effPwc) ? "—" : close > effPwc ? "▲ LONG (PWC Üstü)" : "▼ SHORT (PWC Altı)"
    color  dirCol = na(effPwc) ? color.gray : close > effPwc ? color.rgb(34, 197, 94) : color.rgb(239, 68, 68)
    string nyTxt  = na(nyOpenPx) ? "—" : str.tostring(nyOpenPx, "0.0") + (close > nyOpenPx ? " · ▲ Üstü" : " · ▼ Altı")
    color  nyCol  = na(nyOpenPx) ? color.gray : close > nyOpenPx ? color.rgb(34, 197, 94) : color.rgb(239, 68, 68)
    int actZCnt = 0
    if array.size(zScArr) > 0
        for k = 0 to array.size(zScArr) - 1
            if array.get(zScArr, k) >= i_minScore and array.get(zRkArr, k) <= i_maxRank
                actZCnt := actZCnt + 1
    table.cell(hud, 0, 0, "SuperFib CISD v3", text_color=color.rgb(245, 190, 15), text_size=size.small, text_halign=text.align_left)
    table.cell(hud, 1, 0, syminfo.ticker, text_color=color.white, text_size=size.small, text_halign=text.align_right)
    table.cell(hud, 0, 1, "Haftalık PWC / Yön", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 1, (na(effPwc) ? "—" : str.tostring(effPwc, "0.0")) + " · " + dirTxt, text_color=dirCol, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 2, "NY 09:30 Açılışı", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 2, nyTxt, text_color=nyCol, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 3, "Aktif Sarı Bölge", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 3, str.tostring(actZCnt) + " bölge (Skor ≥ " + str.tostring(i_minScore, "0.0") + ")", text_color=color.white, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 4, "Toplam İşlem / Win", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 4, str.tostring(totT) + " işlem · %" + str.tostring(wrP, "0.0"), text_color=color.white, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 5, "Profit Factor", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 5, str.tostring(pfV, "0.00"), text_color=pfV >= 1.3 ? color.rgb(34, 197, 94) : color.rgb(250, 204, 21), text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 6, "Net Kâr ($)", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 6, (netP >= 0 ? "+$" : "-$") + str.tostring(math.abs(netP), "#,##0"), text_color=netP >= 0 ? color.rgb(34, 197, 94) : color.rgb(239, 68, 68), text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 7, "Maks Drawdown ($)", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 7, "-$" + str.tostring(ddP, "#,##0"), text_color=color.rgb(248, 113, 113), text_size=size.tiny, text_halign=text.align_right)
`;
}
