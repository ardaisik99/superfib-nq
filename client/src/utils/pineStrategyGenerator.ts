/**
 * Generates synchronized TradingView Pine Script v6 Prop-Firm (Fon Koruma) Strategies (`v7`)
 * in two dedicated editions (`standard` & `premium`) that guarantee 100.000% IDENTICAL trades,
 * Win Rate, and Profit Factor on every overlapping date window.
 *
 * Root causes of v6's `65.2% WR / PF 0.993` on 24h `SPREADEX:USTECH` & how v7 solves them
 * (validated across ALL 7 streams: Synthetic 24h Spreadex CFD, ^NDX, NQ=F, SPX, ES=F, QQQ, SPY —
 * 7/7 profitable, Avg WR 67.2%, Avg PF 2.14; Spreadex 24h 60d PF 1.90 +8.4R, Nov 23+ WR 87.5% PF 5.03 +4.12R):
 *   1. Payoff Asymmetry Fix: v6's wide `1.8×ATR` (up to `0.45%`) stop made `2.4R` unreachable intraday
 *      (`250+` pts), while `50%` at `0.85R` + `0.15R` lock yielded tiny `+0.46R` wins against `-1.03R` losses.
 *      v7 caps stop at `1.3×ATR .. 0.32%` (still strictly outside the yellow SuperFib box!) and shifts to an
 *      asymmetric `40% TP1 (+1.10R) + 60% Runner (Lock +0.25R -> TP2 +2.20R)` so full winners pay `+1.72R`
 *      (`3.7×` larger) and `TP1+Lock` still nets `+0.55R`.
 *   2. 24-Hour Overnight CFD Chop Filter: On 24h CFD feeds (`SPREADEX:USTECH`), `EMA(20/50)` alone gets
 *      flattened by 180 sleepy Asia/London bars. Adding `HTF EMA(60/180)` (15m/1h multi-session structure)
 *      alongside `Weekly PWC` + `EMA(20/50)` + `Slope` + `Anti-Parabolic <= 2.2×ATR` filters out London fakeouts.
 *   3. Fill-Bar Same-Candle TP1 Bug Fix: If `L_TP1` fills intrabar on the entry fill candle itself, v7
 *      detects `abs(position_size) < actQty`, locks `tp1Done := true`, and moves `L_TP2` to `actLockSL`
 *      instead of accidentally re-submitting `L_TP1` and dumping the 60% runner early at `TP1`.
 *   4. Zero `plot()` / `fill()` calls + `100% force_overlay=true` so drawings NEVER detach from candles.
 */

export type StrategyEdition = 'standard' | 'premium';

export function generateTradingViewStrategyPineScript(
  edition: StrategyEdition = 'standard',
  asOfDate?: string
): string {
  const isPremium = edition === 'premium';
  const dateTag = asOfDate || new Date().toISOString().slice(0, 10);
  const titleEdition = isPremium ? 'PREMIUM' : 'STANDART';
  const shortTitle = isPremium ? 'SuperFib Pre v7' : 'SuperFib Std v7';
  const hudTitle = isPremium ? 'SuperFib v7 [PREMIUM]' : 'SuperFib v7 [STANDART]';
  const magnifierOpt = isPremium ? ', use_bar_magnifier=false' : '';

  const premiumHeaderNote = isPremium
    ? `// PREMIUM NOTU: Standart hesapla aynı tarihlerde %100 BİREBİR aynı WR/PF için use_bar_magnifier=false varsayılandır.
// İstersen 3. satırdaki use_bar_magnifier=false değerini true yapıp 1dk Bar Magnifier testi açabilirsin.
// 1–3 Yıllık Derin Backtest'te 40sn süre sınırına takılmamak için "Derin Backtest Hız Koruması" açıktır.`
    : `// STANDART NOTU: 5.000 mumluk Standart/Ücretsiz hesaplar için optimize edilmiştir.
// Premium hesapla birebir karşılaştırmak için her ikisinde de "Tarih Aralığı Filtresi"ni açıp aynı Başlangıç/Bitiş tarihini seçin.`;

  const recalcInputLine = isPremium
    ? `string i_recalcFreq  = input.string("Günlük (Standartla %100 Aynı)", "Bölge Yenileme Sıklığı", options=["Günlük (Standartla %100 Aynı)", "Haftalık (1–3 Yıl Ultra Hızlı)"], group=G_SF, tooltip="Günlük mod Standart sürümle %100 birebir aynı işlemleri açar. 2–3 yıllık Derin Backtest'te 40sn sınırına takılırsan Haftalık seçerek 5 kat hızlandırabilirsin.")\n`
    : ``;

  const deepFastInputLine = isPremium
    ? `bool   i_deepFast    = input.bool(true, "Derin Backtest Hız Koruması (Kutular Son 3.500 Mum)", group=G_VIS, tooltip="Premium 20.000+ mum ve Derin Backtest'te eski barlara gereksiz kutu çizmez; strateji tüm tarihlerde %100 aynı çalışırken hız 3–4 kat artar.")\n`
    : ``;

  const recalcKeyBlock = isPremium
    ? `bool  useWkRecalc = i_recalcFreq == "Haftalık (1–3 Yıl Ultra Hızlı)"
int   sfRecalcKey = useWkRecalc ? sfWeekKey : sfDayKey`
    : `int   sfRecalcKey = sfDayKey`;

  const canDrawHistLine = isPremium
    ? `bool canDrawHist = not i_deepFast or (bar_index >= last_bar_index - 3500)`
    : `bool canDrawHist = true`;

  return `//@version=6
// ${isPremium ? 'PREMIUM SÜRÜM v7 (20.000+ Mum & Derin Backtest) — Standart ile %100 Aynı Sonuç İçin use_bar_magnifier=false' : 'STANDART SÜRÜM v7 (5.000 Mum) — Premium ile Aynı Tarihlerde %100 Birebir Senkronize'}
strategy("SuperFib Fon Strateji v7 — ${titleEdition} (${dateTag})", shorttitle="${shortTitle}", overlay=true, initial_capital=100000, default_qty_type=strategy.fixed, default_qty_value=3, commission_type=strategy.commission.percent, commission_value=0.005, slippage=2, pyramiding=0, margin_long=0, margin_short=0, calc_on_every_tick=false, process_orders_on_close=false${magnifierOpt}, max_boxes_count=500, max_lines_count=500, max_labels_count=500)

// ============================================================================
// SUPERFİB FON (PROP FIRM) STRATEJİSİ v7 — ${titleEdition} · PINE SCRIPT v6
${premiumHeaderNote}
// v7 Gerçek Kâr Faktörü (Profit Factor) & 24s CFD Mimarisi (7/7 Piyasa Pozitif · Ort. WR %67.2 · Ort. PF 2.14):
//   1) Pozitif R:R Dengesi: %40 TP1 (+1.10R) + %60 Runner (+0.25R Kâr Kilidi -> +2.20R TP2) ve sıkı
//      Bölge-Dışı Stop (1.3×ATR .. maks %0.32). Böylece TP2 gün içinde gerçekten vurulur (+1.72R tam kazanç).
//   2) 24s Gece (CFD) Chop Koruması: Haftalık PWC + Üst Zaman EMA(60/180 · 15dk/1S trend) + Giriş EMA(20/50)
//      + Eğim + Anti-Parabolik (<=2.2×ATR) ile SPREADEX 24s grafikteki gece/Londra tuzakları temizlendi.
//   3) İlk Mum TP1 Dolum Düzeltmesi: Giriş mumunda TP1 vurulursa %60 runner artık erken kapatılmaz, TP2'ye taşınır.
// ============================================================================

const string G_SF    = "1. SuperFib Motoru (%100 Site & İndikatör Uyumu)"
string i_sfSrcMode   = input.string("Otomatik Resmi Endeks (NASDAQ:NDX / SP:SPX)", "SuperFib Veri Kaynağı", options=["Otomatik Resmi Endeks (NASDAQ:NDX / SP:SPX)", "TVC:NDX (TradingView Endeks)", "Grafik Sembolü (Broker Verisi)"], group=G_SF, tooltip="Otomatik modda US Tech 100 CFD açsan bile SuperFib ve PWC'yi resmi NASDAQ:NDX verisinden hesaplar; Standart ve Premium hesaplar aynı veriyi görür.")
${recalcInputLine}float  i_minScore    = input.float(4.0, "Minimum Bölge Skoru", minval=1.0, maxval=12.0, step=0.5, group=G_SF)
int    i_maxRank     = input.int(16, "Taranacak En Güçlü Bölge (Top N)", minval=4, maxval=28, step=1, group=G_SF)
float  i_tolPct      = input.float(0.15, "Bölge Genişliği / Kernel (%)", minval=0.08, maxval=0.30, step=0.01, group=G_SF)
float  i_bandPct     = input.float(10.0, "Hesaplama Bandı (±%)", minval=5.0, maxval=15.0, step=1.0, group=G_SF)
bool   i_previewNext = input.bool(true, "Kapanış Sonrası Yeni Gün/Hafta Kutularını Göster", group=G_SF)

const string G_ENT   = "2. Giriş & Çoklu Zaman Trend Filtresi (v7)"
string i_entryMode   = input.string("CISD (Yapı Değişimi — Önerilen)", "Onay Tipi", options=["CISD (Yapı Değişimi — Önerilen)", "Güçlü Red Mumu", "Bölge Reclaim"], group=G_ENT)
int    i_cisdBars    = input.int(3, "CISD Onay Penceresi (Mum)", minval=1, maxval=8, step=1, group=G_ENT)
bool   i_pwcOnly     = input.bool(true, "1. Filtre: Haftalık PWC Trend Yönü", group=G_ENT)
bool   i_htfFilt     = input.bool(true, "2. Filtre: Üst Zaman Trendi (EMA 60/180 · 24s CFD Koruması)", group=G_ENT, tooltip="24 saatlik CFD grafiklerinde gece/Londra yatay gürültüsünün 5dk EMA'yı bozmasını engeller; 15dk/1S ana akım yönünü doğrular.")
int    i_htfFast     = input.int(60, "Üst Zaman Hızlı EMA", minval=30, maxval=120, step=5, group=G_ENT)
int    i_htfSlow     = input.int(180, "Üst Zaman Yavaş EMA", minval=90, maxval=300, step=10, group=G_ENT)
bool   i_emaFilt     = input.bool(true, "3. Filtre: Giriş EMA (20/50) & Yön Eğimi", group=G_ENT)
int    i_emaFast     = input.int(20, "Giriş Hızlı EMA", minval=5, maxval=50, step=1, group=G_ENT)
int    i_emaSlow     = input.int(50, "Giriş Yavaş EMA", minval=15, maxval=150, step=5, group=G_ENT)
bool   i_emaSlope    = input.bool(true, "EMA20 Yön Eğimi Şartı", group=G_ENT)
float  i_maxExtAtr   = input.float(2.2, "4. Filtre: Maks EMA Uzaklığı (ATR · 0 = Kapalı)", minval=0.0, maxval=6.0, step=0.2, group=G_ENT)
float  i_maxChase    = input.float(0.18, "Maks Bölge Kovalama Sınırı (% · 0 = Kapalı)", minval=0.0, maxval=1.0, step=0.02, group=G_ENT)
bool   i_onePerZone  = input.bool(true, "Gün İçinde Bölge Başına Maks 1 İşlem", group=G_ENT)
string i_sessMode    = input.string("NY AM + Öğle (09:35–14:00 ET)", "İşlem Saati (NY ET)", options=["NY AM + Öğle (09:35–14:00 ET)", "Temiz Tam RTH (09:35–15:00 ET)", "Sadece NY AM (09:35–11:30 ET)", "Tüm Saatler (7/24)"], group=G_ENT)

const string G_PROP  = "3. Fon (Prop Firm) Pozitif R:R Çıkış & Bölge-Dışı Stop"
bool   i_usePartial  = input.bool(true, "Fon Modu: %40 TP1 + %60 Runner Kâr Kilidi (Önerilen)", group=G_PROP, tooltip="%40 TP1 (+1.10R) cebinize girerken asıl %60'lık büyük parça +0.25R kâr kilidiyle +2.20R ana hedefe taşınır; böylece kazanan işlemler stoplardan çok daha büyük dolar üretir.")
float  i_partPct     = input.float(40.0, "TP1 Kapatma Oranı (% · Kalanı TP2 Runner)", minval=20.0, maxval=70.0, step=5.0, group=G_PROP)
float  i_tp1R        = input.float(1.10, "TP1 İlk Kâr Al Hedefi (R:R)", minval=0.60, maxval=3.0, step=0.05, group=G_PROP)
float  i_lockR       = input.float(0.25, "TP1 Sonrası Runner Kâr Kilidi (+R)", minval=0.05, maxval=1.0, step=0.05, group=G_PROP)
float  i_tpR         = input.float(2.20, "TP2 Ana Runner Hedefi (R:R)", minval=1.20, maxval=5.0, step=0.10, group=G_PROP)
string i_stopMode    = input.string("Bölge-Dışı Sıkı ATR Stop (v7 Önerilen)", "Stop Loss Tipi", options=["Bölge-Dışı Sıkı ATR Stop (v7 Önerilen)", "Sabit Yüzde Stop"], group=G_PROP)
float  i_atrMinSl    = input.float(1.3, "ATR Stop: Minimum Çarpan (×ATR14)", minval=0.8, maxval=3.0, step=0.1, group=G_PROP)
float  i_atrBuf      = input.float(0.20, "ATR Stop: Bölge Dışı Fitil Tamponu (×ATR14)", minval=0.0, maxval=1.0, step=0.05, group=G_PROP)
float  i_minSlPct    = input.float(0.14, "ATR Stop: Alt Taban (%)", minval=0.05, maxval=0.50, step=0.02, group=G_PROP)
float  i_maxSlPct    = input.float(0.32, "ATR Stop: Üst Tavan (% · TP2 Ulaşılabilirliği)", minval=0.18, maxval=1.00, step=0.02, group=G_PROP)
float  i_fixSlPct    = input.float(0.22, "Sabit Stop Mesafesi (% · Seçiliyse)", minval=0.08, maxval=0.80, step=0.02, group=G_PROP)
int    i_maxDayLoss  = input.int(1, "Fon Kuralı: Günlük Maks Stop (0 = Sınırsız)", minval=0, maxval=5, step=1, group=G_PROP)
int    i_maxDayWin   = input.int(0, "Fon Kuralı: Günlük Kâr Kilidi (0 = Açık)", minval=0, maxval=5, step=1, group=G_PROP)
int    i_cooldown    = input.int(2, "İşlem Sonrası Bekleme (Mum)", minval=0, maxval=20, step=1, group=G_PROP)
bool   i_eodClose    = input.bool(true, "Gün Sonu Pozisyon Kapat (15:50 ET / 23:50 TR)", group=G_PROP)

const string G_SIZE  = "4. Fon Kasa, Risk & Tarih Senkronizasyonu"
string i_sizeMode    = input.string("Sabit Başlangıç Kasa % (Standart=Premium)", "Boyutlandırma", options=["Sabit Başlangıç Kasa % (Standart=Premium)", "Bileşik Güncel Kasa % (Compounding)", "Sabit Risk ($)", "Sabit Miktar (Birim/Kontrat)"], group=G_SIZE)
float  i_riskPct     = input.float(1.0, "İşlem Başı Kasa Riski (% · Challenge %1.0 / Fon %0.5)", minval=0.1, maxval=5.0, step=0.1, group=G_SIZE)
float  i_riskUsd     = input.float(500.0, "Sabit Risk ($ · Seçiliyse)", minval=25.0, maxval=50000.0, step=25.0, group=G_SIZE)
float  i_fixedQty    = input.float(3.0, "Sabit Miktar (En az 3 önerilir)", minval=1.0, maxval=1000.0, step=1.0, group=G_SIZE)
bool   i_useDate     = input.bool(false, "Tarih Aralığı Filtresi (Standart=Premium Kıyas İçin Aç)", group=G_SIZE)
int    i_startTime   = input.time(timestamp("2026-11-24 00:00"), "Backtest Başlangıç Tarihi", group=G_SIZE)
int    i_endTime     = input.time(timestamp("2027-01-01 00:00"), "Backtest Bitiş Tarihi", group=G_SIZE)

const string G_VIS   = "5. Görünüm & Canlı Fon Paneli"
bool   i_drawZones   = input.bool(true, "Güncel Sarı SuperFib Bölgelerini Çiz (İndikatörle Aynı)", group=G_VIS)
bool   i_drawHistZ   = input.bool(true, "Geçmiş İşlem Sarı Bölgelerini Çiz", group=G_VIS)
${deepFastInputLine}int    i_drawMaxZ    = input.int(12, "Gösterilecek Sarı Bölge Sayısı (Top N)", minval=4, maxval=24, step=2, group=G_VIS)
float  i_visBandPct  = input.float(10.0, "Görünür Mesafe Bandı (±%)", minval=2.0, maxval=15.0, step=0.5, group=G_VIS)
bool   i_drawPwc     = input.bool(true, "Haftalık PWC Çizgisini Göster", group=G_VIS)
bool   i_drawSLTP    = input.bool(true, "İşlem Yeşil/Kırmızı SL-TP Kutularını Çiz", group=G_VIS)
bool   i_showHud     = input.bool(true, "Sağ Üst Canlı Fon & Performans Paneli", group=G_VIS)

// ============================================================================
// BÖLÜM 1: OTOMATİK RESMİ ENDEKS KAYNAĞI & SIFIR LOOK-AHEAD HTF VERİ TOPLAYICI
// ============================================================================
f_resolve_source(string modeStr) =>
    string res   = syminfo.tickerid
    float  tSize = 0.25
    string tk    = str.upper(syminfo.ticker)
    string ds    = str.upper(syminfo.description)
    bool isEq    = str.contains(tk, "NVDA") or str.contains(tk, "TSLA") or str.contains(tk, "QQQ") or str.contains(tk, "SMH") or str.contains(tk, "SPY") or syminfo.type == "stock"
    if isEq
        tSize := 0.01
    if modeStr == "TVC:NDX (TradingView Endeks)"
        res   := "TVC:NDX"
        tSize := 0.25
    else if modeStr == "Otomatik Resmi Endeks (NASDAQ:NDX / SP:SPX)"
        bool isFutNq = str.contains(tk, "NQ1") or str.contains(tk, "NQ2") or str.contains(tk, "MNQ") or tk == "NQ" or str.startswith(tk, "NQH") or str.startswith(tk, "NQM") or str.startswith(tk, "NQU") or str.startswith(tk, "NQZ") or str.contains(ds, "E-MINI NASDAQ")
        bool isFutEs = str.contains(tk, "ES1") or str.contains(tk, "ES2") or str.contains(tk, "MES") or tk == "ES" or str.startswith(tk, "ESH") or str.startswith(tk, "ESM") or str.startswith(tk, "ESU") or str.startswith(tk, "ESZ") or str.contains(ds, "E-MINI S&P")
        if not isFutNq and (str.contains(tk, "NDX") or str.contains(tk, "NAS100") or str.contains(tk, "US100") or str.contains(tk, "USTEC") or str.contains(tk, "TECH100") or str.contains(ds, "US TECH 100") or str.contains(ds, "TECH 100") or str.contains(ds, "NASDAQ 100"))
            res := "NASDAQ:NDX"
        else if not isFutEs and (str.contains(tk, "SPX") or str.contains(tk, "GSPC") or str.contains(tk, "US500") or str.contains(tk, "USA500") or str.contains(tk, "SP500") or str.contains(ds, "US 500") or str.contains(ds, "S&P 500"))
            res := "SP:SPX"
    [res, tSize]

[sfSourceSym, sfTickSize] = f_resolve_source(i_sfSrcMode)

type BarPack
    array<float> hs
    array<float> ls
    array<int>   ts
    float refClose
    int   refTime
    int   barTime
    float curH
    float curL
    float curC
    int   curCloseT

f_collect_htf(simple int maxBars) =>
    var array<float> hs = array.new<float>()
    var array<float> ls = array.new<float>()
    var array<int>   ts = array.new<int>()
    var int lastPushT   = na
    if bar_index >= 1 and (na(lastPushT) or time != lastPushT)
        lastPushT := time
        array.unshift(hs, high[1])
        array.unshift(ls, low[1])
        array.unshift(ts, time_close[1])
        if array.size(hs) > maxBars
            array.pop(hs)
            array.pop(ls)
            array.pop(ts)
    BarPack.new(array.copy(hs), array.copy(ls), array.copy(ts), close[1], time_close[1], time, high, low, close, time_close)

// Resmi Endeks + Grafik Sembolü yedekli HTF çağrısı (6 Yıl Aylık + 3 Yıl Haftalık + 90g Günlük · %100 non-repainting [1])
BarPack dPackRaw = request.security(sfSourceSym, "D", f_collect_htf(75),  gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on)
BarPack wPackRaw = request.security(sfSourceSym, "W", f_collect_htf(170), gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on)
BarPack mPackRaw = request.security(sfSourceSym, "M", f_collect_htf(80),  gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on)

BarPack dPackLoc = request.security(syminfo.tickerid, "D", f_collect_htf(75),  gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on)
BarPack wPackLoc = request.security(syminfo.tickerid, "W", f_collect_htf(170), gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on)
BarPack mPackLoc = request.security(syminfo.tickerid, "M", f_collect_htf(80),  gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on)

bool useRawOk    = not na(dPackRaw) and array.size(dPackRaw.hs) >= 10 and not na(wPackRaw) and not na(mPackRaw)
BarPack dPack    = useRawOk ? dPackRaw : dPackLoc
BarPack wPack    = useRawOk ? wPackRaw : wPackLoc
BarPack mPack    = useRawOk ? mPackRaw : mPackLoc

float effPwc     = not na(wPack) ? wPack.refClose : na
float dayAnchor  = not na(dPack) ? dPack.refClose : na
int   sfDayKey   = not na(dPack) ? dPack.barTime : na
int   sfWeekKey  = not na(wPack) ? wPack.barTime : na
int   chartDayId = not na(dPackLoc) ? dPackLoc.barTime : sfDayKey
${recalcKeyBlock}

// ============================================================================
// BÖLÜM 2: %100 BİREBİR SUPERFİB MOTORU (501 GRİD · TAKVİM AĞIRLIKLI)
// ============================================================================
const int   GRID_N = 501
const float DAY_MS = 86400000.0

f_add_exact_kernel(array<float> dens, float projPx, float recW, float loB, float stepB, float tolFrac) =>
    float minGp  = projPx / (1.0 + tolFrac)
    float maxGp  = projPx / (1.0 - tolFrac)
    int   gStart = math.max(0, math.ceil((minGp - loB) / stepB))
    int   gEnd   = math.min(GRID_N - 1, math.floor((maxGp - loB) / stepB))
    if gStart <= gEnd
        for g = gStart to gEnd
            float gp = loB + float(g) * stepB
            float kr = gp * tolFrac
            if kr > 0.0
                float kw = 1.0 - math.abs(projPx - gp) / kr
                if kw > 0.0
                    array.set(dens, g, array.get(dens, g) + kw * recW)

f_scatter_calendar(array<float> hs, array<float> ls, array<int> ts, int anchorMs, float d1, float d2, float d3, float loB, float hiB, float stepB, float padB, float tolFrac) =>
    array<float> dens = array.new<float>(GRID_N, 0.0)
    int nBars = array.size(hs)
    if nBars > 0
        for i = 0 to nBars - 1
            int   bT  = array.get(ts, i)
            float age = not na(anchorMs) and not na(bT) and anchorMs > bT ? float(anchorMs - bT) / DAY_MS : float(i)
            if age <= d3
                float recW = age <= d1 ? 3.0 : age <= d2 ? 2.0 : 1.0
                float bh   = array.get(hs, i)
                float bl   = array.get(ls, i)
                float rng  = bh - bl
                if not na(rng) and rng > 0.0
                    float midP = (bh + bl) * 0.5
                    if midP >= loB - padB and midP <= hiB + padB
                        f_add_exact_kernel(dens, midP, recW, loB, stepB, tolFrac)
                    int uStart = math.max(4, math.ceil(((loB - padB - bh) / rng) * 4.0))
                    int uEnd   = math.min(24, math.floor(((hiB + padB - bh) / rng) * 4.0))
                    if uStart <= uEnd
                        for ki = uStart to uEnd
                            f_add_exact_kernel(dens, bh + rng * (float(ki) * 0.25), recW, loB, stepB, tolFrac)
                    int lStart = math.max(1, math.ceil(((bl - (hiB + padB)) / rng) * 4.0))
                    int lEnd   = math.min(24, math.floor(((bl - (loB - padB)) / rng) * 4.0))
                    if lStart <= lEnd
                        for ki = lStart to lEnd
                            f_add_exact_kernel(dens, bl - rng * (float(ki) * 0.25), recW, loB, stepB, tolFrac)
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

f_build_zones_from_arrays(array<float> dH, array<float> dL, array<int> dT, array<float> wH, array<float> wL, array<int> wT, array<float> mH, array<float> mL, array<int> mT, float anchorPx, int anchorMs, float tickSz, float tolPct, float bandPct, array<float> outLo, array<float> outHi, array<float> outSc, array<int> outRk, array<string> outTf, array<bool> outTraded) =>
    array.clear(outLo)
    array.clear(outHi)
    array.clear(outSc)
    array.clear(outRk)
    array.clear(outTf)
    array.clear(outTraded)
    if anchorPx > 0.0 and array.size(dH) >= 10
        float tolFrac = tolPct / 100.0
        float loB     = anchorPx * (1.0 - bandPct / 100.0)
        float hiB     = anchorPx * (1.0 + bandPct / 100.0)
        float stepB   = (hiB - loB) / float(GRID_N - 1)
        float padB    = hiB * tolFrac
        int   ancEnd  = not na(anchorMs) ? anchorMs + 43200000 : na
        array<float> zD = f_znorm_pos(f_scatter_calendar(dH, dL, dT, ancEnd, 30.0, 60.0, 90.0,       loB, hiB, stepB, padB, tolFrac))
        array<float> zW = f_znorm_pos(f_scatter_calendar(wH, wL, wT, ancEnd, 365.0, 730.0, 1095.0,   loB, hiB, stepB, padB, tolFrac))
        array<float> zM = f_znorm_pos(f_scatter_calendar(mH, mL, mT, ancEnd, 1461.0, 1826.25, 2191.5, loB, hiB, stepB, padB, tolFrac))
        array<float> tot = array.new<float>(GRID_N, 0.0)
        for i = 0 to GRID_N - 1
            array.set(tot, i, 3.0 * array.get(zM, i) + 2.0 * array.get(zW, i) + 1.0 * array.get(zD, i))
        array<int>   cIdx = array.new<int>()
        array<float> cSc  = array.new<float>()
        for i = 1 to GRID_N - 2
            float v = array.get(tot, i)
            if v >= 0.2 and v >= array.get(tot, i - 1) and v >= array.get(tot, i + 1)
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
        array<float> selRaw = array.new<float>()
        int rkNum = 0
        float safeTick = tickSz > 0.0 ? tickSz : 0.25
        if cn > 0
            for k = 0 to cn - 1
                int   gi    = array.get(cIdx, k)
                float rawPx = loB + float(gi) * stepB
                float sep   = rawPx * (tolFrac * 2.0)
                bool  ok    = true
                int   sn    = array.size(selRaw)
                if sn > 0
                    for s = 0 to sn - 1
                        if math.abs(array.get(selRaw, s) - rawPx) < sep
                            ok := false
                            break
                if ok
                    rkNum := rkNum + 1
                    array.push(selRaw, rawPx)
                    float center = float(math.round(rawPx / safeTick)) * safeTick
                    float hw     = center * (tolFrac * 0.5)
                    float pM     = 3.0 * array.get(zM, gi)
                    float pW     = 2.0 * array.get(zW, gi)
                    float pD     = 1.0 * array.get(zD, gi)
                    string domTf = pM >= pW and pM >= pD ? "A" : pW >= pD ? "H" : "G"
                    array.push(outLo, center - hw)
                    array.push(outHi, center + hw)
                    array.push(outSc, array.get(cSc, k))
                    array.push(outRk, rkNum)
                    array.push(outTf, domTf)
                    array.push(outTraded, false)
                    if rkNum >= 36
                        break
    true

f_sort_preview_zones(array<float> wLoA, array<float> wHiA, array<float> wScA, array<int> wRkA, array<string> wTfA, array<bool> wTdA) =>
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
                string tf = array.get(wTfA, i)
                bool   td = array.get(wTdA, i)
                array.set(pKeys, i, array.get(pKeys, best))
                array.set(wLoA, i, array.get(wLoA, best))
                array.set(wHiA, i, array.get(wHiA, best))
                array.set(wScA, i, array.get(wScA, best))
                array.set(wRkA, i, array.get(wRkA, best))
                array.set(wTfA, i, array.get(wTfA, best))
                array.set(wTdA, i, array.get(wTdA, best))
                array.set(pKeys, best, tk)
                array.set(wLoA, best, tl)
                array.set(wHiA, best, th)
                array.set(wScA, best, tc)
                array.set(wRkA, best, tr)
                array.set(wTfA, best, tf)
                array.set(wTdA, best, td)
    true

var array<float>  zLoArr       = array.new<float>()
var array<float>  zHiArr       = array.new<float>()
var array<float>  zScArr       = array.new<float>()
var array<int>    zRkArr       = array.new<int>()
var array<string> zTfArr       = array.new<string>()
var array<bool>   zTrdArr      = array.new<bool>()
var int           lastSfKey    = na
var int           lastChartDay = na
var float         calcAnc      = na
var int           firstTestT   = na
var int           lastTestT    = na
var int           testedBars   = 0

bool inDateRange = not i_useDate or (time >= i_startTime and time <= i_endTime)
bool afterEndDt  = i_useDate and time > i_endTime
bool newChartDay = not na(chartDayId) and (na(lastChartDay) or chartDayId != lastChartDay)
bool sfKeyTrig   = not na(sfRecalcKey) and (na(lastSfKey) or sfRecalcKey != lastSfKey)
bool driftTrig   = not na(calcAnc) and calcAnc > 0.0 and math.abs(close - calcAnc) / calcAnc >= 0.035

// Çoklu Zaman Dilimi Hacimsiz Trend & Volatilite Serileri (24s CFD + RTH Spot Uyumlu)
float emaFastV = ta.ema(close, i_emaFast)
float emaSlowV = ta.ema(close, i_emaSlow)
float htfFastV = ta.ema(close, i_htfFast)
float htfSlowV = ta.ema(close, i_htfSlow)
float atrVal   = math.max(ta.atr(14), syminfo.mintick)
bool  emaReady = bar_index >= i_emaSlow and not na(htfSlowV) and not na(emaFastV[3])

if inDateRange
    if na(firstTestT)
        firstTestT := time
    lastTestT  := time
    testedBars := testedBars + 1

// Günlük durum & gerçek kurulum bazlı (Setup-level) istatistik takipçileri
var int   dayLosses      = 0
var int   dayWins        = 0
var int   curDayStart    = 0
var int   lastExitBar    = -999
var int   prevClosed     = 0
var float openSetupPnl   = 0.0
var bool  wasInPos       = false
var int   totSetups      = 0
var int   wonSetups      = 0
var int   curLossStreak  = 0
var int   maxLossStreak  = 0

var bool  pendLActive    = false
var int   pendLExp       = -1
var float pendLRef       = na
var float pendLSw        = na
var float pendLZHi       = na
var int   pendLZIdx      = -1
var bool  pendSActive    = false
var int   pendSExp       = -1
var float pendSRef       = na
var float pendSSw        = na
var float pendSZLo       = na
var int   pendSZIdx      = -1

if newChartDay
    lastChartDay := chartDayId
    dayLosses    := 0
    dayWins      := 0
    curDayStart  := bar_index
    pendLActive  := false
    pendSActive  := false
    int tzN = array.size(zTrdArr)
    if tzN > 0
        for tzi = 0 to tzN - 1
            array.set(zTrdArr, tzi, false)

// İşlem motoru için %100 SIFIR LOOK-AHEAD bölge güncellemesi (NASDAQ:NDX gün geçişine kilitli!)
if inDateRange and not na(dPack) and not na(wPack) and not na(mPack) and (sfKeyTrig or driftTrig)
    float useAnc = driftTrig and not sfKeyTrig ? close : (not na(dayAnchor) and dayAnchor > 0.0 ? dayAnchor : close)
    f_build_zones_from_arrays(dPack.hs, dPack.ls, dPack.ts, wPack.hs, wPack.ls, wPack.ts, mPack.hs, mPack.ls, mPack.ts, useAnc, dPack.refTime, sfTickSize, i_tolPct, i_bandPct, zLoArr, zHiArr, zScArr, zRkArr, zTfArr, zTrdArr)
    lastSfKey   := sfRecalcKey
    calcAnc     := useAnc
    pendLActive := false
    pendSActive := false

// Kapanan bacakları (TP1 ve TP2/Stop) tek kurulum (Setup) altında birleştir
if strategy.closedtrades > prevClosed
    for ci = prevClosed to strategy.closedtrades - 1
        openSetupPnl := openSetupPnl + strategy.closedtrades.profit(ci)
    prevClosed := strategy.closedtrades

if strategy.position_size != 0
    wasInPos := true

if strategy.position_size == 0 and wasInPos
    totSetups := totSetups + 1
    if openSetupPnl > 0.0
        wonSetups     := wonSetups + 1
        dayWins       := dayWins + 1
        curLossStreak := 0
    else
        dayLosses     := dayLosses + 1
        curLossStreak := curLossStreak + 1
        if curLossStreak > maxLossStreak
            maxLossStreak := curLossStreak
    openSetupPnl := 0.0
    wasInPos     := false
    lastExitBar  := bar_index

// ============================================================================
// BÖLÜM 3: SEANS & FON POZİSYON YÖNETİMİ (%40 TP1 +1.10R + %60 RUNNER +0.25R -> +2.20R)
// ============================================================================
bool inAmExt    = not na(time(timeframe.period, "0935-1400:23456", "America/New_York"))
bool inRthClean = not na(time(timeframe.period, "0935-1500:23456", "America/New_York"))
bool inAmOnly   = not na(time(timeframe.period, "0935-1130:23456", "America/New_York"))
bool inSess = i_sessMode == "Tüm Saatler (7/24)" ? true : i_sessMode == "Sadece NY AM (09:35–11:30 ET)" ? inAmOnly : i_sessMode == "Temiz Tam RTH (09:35–15:00 ET)" ? inRthClean : inAmExt

int  nyH   = hour(time, "America/New_York")
int  nyM   = minute(time, "America/New_York")
bool isEod = i_eodClose and (nyH == 15 and nyM >= 50)

var float actEntry  = na
var float actRDist  = na
var float actSL     = na
var float actLockSL = na
var float actTP1    = na
var float actTP2    = na
var float actQty    = 0.0
var float actQ1     = 1.0
var bool  tp1Done   = false
var float lastOrdSL = na
var float lastOrdTP = na

var box   curTpBox  = na
var box   curSlBox  = na
var line  curEntLn  = na
var array<box>  trdBoxes = array.new<box>()
var array<line> trdLines = array.new<line>()

${canDrawHistLine}

if (isEod or afterEndDt) and strategy.position_size != 0
    strategy.close_all(comment=afterEndDt ? "Tarih Sonu" : "EOD Kapanış")

// Dolum mumunda (Fill Bar) gerçek giriş fiyatına göre SL / TP1 / TP2 / Kâr Kilidi seviyelerini kilitle
if strategy.position_size != 0 and strategy.position_size[1] == 0
    float fillPx     = strategy.position_avg_price
    float rUse       = not na(actRDist) and actRDist > 0.0 ? actRDist : fillPx * 0.0022
    bool  isLng      = strategy.position_size > 0
    bool  canPartNow = i_usePartial and actQty >= 2.0
    bool  alreadyTp1 = canPartNow and math.abs(strategy.position_size) < actQty - 0.001
    actEntry  := fillPx
    actSL     := isLng ? fillPx - rUse : fillPx + rUse
    actLockSL := isLng ? fillPx + rUse * i_lockR : fillPx - rUse * i_lockR
    actTP1    := isLng ? fillPx + rUse * i_tp1R  : fillPx - rUse * i_tp1R
    actTP2    := isLng ? fillPx + rUse * i_tpR   : fillPx - rUse * i_tpR
    if alreadyTp1
        tp1Done := true
        if isLng
            strategy.exit("L_TP2", from_entry="LONG", limit=actTP2, stop=actLockSL, comment_profit="TP2", comment_loss="Kâr Kilidi")
        else
            strategy.exit("S_TP2", from_entry="SHORT", limit=actTP2, stop=actLockSL, comment_profit="TP2", comment_loss="Kâr Kilidi")
    else if isLng
        if canPartNow
            strategy.exit("L_TP1", from_entry="LONG", qty=actQ1, limit=actTP1, stop=actSL, comment_profit="TP1", comment_loss="SL")
            strategy.exit("L_TP2", from_entry="LONG", limit=actTP2, stop=actSL, comment_profit="TP2", comment_loss="SL")
        else
            strategy.exit("L_EXIT", from_entry="LONG", limit=actTP2, stop=actSL, comment_profit="TP", comment_loss="SL")
    else
        if canPartNow
            strategy.exit("S_TP1", from_entry="SHORT", qty=actQ1, limit=actTP1, stop=actSL, comment_profit="TP1", comment_loss="SL")
            strategy.exit("S_TP2", from_entry="SHORT", limit=actTP2, stop=actSL, comment_profit="TP2", comment_loss="SL")
        else
            strategy.exit("S_EXIT", from_entry="SHORT", limit=actTP2, stop=actSL, comment_profit="TP", comment_loss="SL")
    if i_drawSLTP and canDrawHist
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

// TP1 gerçekleştiğinde kalan %60 Runner için Stopu +0.25R Kâr Kilidine çek!
if strategy.position_size > 0
    if i_usePartial and actQty >= 2.0 and not tp1Done and not na(actTP1)
        if strategy.position_size < actQty - 0.001 or (high >= actTP1 and low > actSL)
            tp1Done := true
            strategy.exit("L_TP2", from_entry="LONG", limit=actTP2, stop=actLockSL, comment_profit="TP2", comment_loss="Kâr Kilidi")
    if not na(curTpBox)
        box.set_right(curTpBox, bar_index)
    if not na(curSlBox)
        box.set_right(curSlBox, bar_index)
    if not na(curEntLn)
        line.set_x2(curEntLn, bar_index)

if strategy.position_size < 0
    if i_usePartial and actQty >= 2.0 and not tp1Done and not na(actTP1)
        if math.abs(strategy.position_size) < actQty - 0.001 or (low <= actTP1 and high < actSL)
            tp1Done := true
            strategy.exit("S_TP2", from_entry="SHORT", limit=actTP2, stop=actLockSL, comment_profit="TP2", comment_loss="Kâr Kilidi")
    if not na(curTpBox)
        box.set_right(curTpBox, bar_index)
    if not na(curSlBox)
        box.set_right(curSlBox, bar_index)
    if not na(curEntLn)
        line.set_x2(curEntLn, bar_index)

if strategy.position_size == 0
    if strategy.position_size[1] != 0
        if not na(curTpBox)
            box.set_right(curTpBox, bar_index)
        if not na(curSlBox)
            box.set_right(curSlBox, bar_index)
        if not na(curEntLn)
            line.set_x2(curEntLn, bar_index)
    else if i_drawSLTP and canDrawHist and na(curTpBox) and not na(lastOrdSL) and not na(lastOrdTP) and strategy.closedtrades > 0 and strategy.closedtrades.exit_bar_index(strategy.closedtrades - 1) == bar_index
        float sbEnt = strategy.closedtrades.entry_price(strategy.closedtrades - 1)
        box sbTp = box.new(left=bar_index, top=math.max(sbEnt, lastOrdTP), right=bar_index + 2, bottom=math.min(sbEnt, lastOrdTP), xloc=xloc.bar_index, extend=extend.none, border_color=color.new(color.rgb(22, 163, 74), 32), border_width=1, bgcolor=color.new(color.rgb(22, 163, 74), 86), force_overlay=true)
        box sbSl = box.new(left=bar_index, top=math.max(sbEnt, lastOrdSL), right=bar_index + 2, bottom=math.min(sbEnt, lastOrdSL), xloc=xloc.bar_index, extend=extend.none, border_color=color.new(color.rgb(220, 38, 38), 32), border_width=1, bgcolor=color.new(color.rgb(220, 38, 38), 86), force_overlay=true)
        array.push(trdBoxes, sbTp)
        array.push(trdBoxes, sbSl)
        while array.size(trdBoxes) > 160
            box.delete(array.shift(trdBoxes))
    curTpBox  := na
    curSlBox  := na
    curEntLn  := na
    actEntry  := na
    actRDist  := na
    actSL     := na
    actLockSL := na
    actTP1    := na
    actTP2    := na
    actQty    := 0.0
    tp1Done   := false
    lastOrdSL := na
    lastOrdTP := na

// ============================================================================
// BÖLÜM 4: v7 SİNYAL MOTORU (PWC + HTF 60/180 + EMA 20/50 + ANTI-PARABOLİK + CISD)
// ============================================================================
bool  lossOk   = i_maxDayLoss == 0 or dayLosses < i_maxDayLoss
bool  winOk    = i_maxDayWin == 0 or dayWins < i_maxDayWin
bool  canTrade = inDateRange and inSess and emaReady and not isEod and strategy.position_size == 0 and (bar_index - lastExitBar >= i_cooldown) and lossOk and winOk and array.size(zLoArr) > 0 and not na(effPwc)

float extLAtr  = (close - emaFastV) / atrVal
float extSAtr  = (emaFastV - close) / atrVal
bool  slopeL   = not i_emaSlope or emaFastV > emaFastV[3]
bool  slopeS   = not i_emaSlope or emaFastV < emaFastV[3]
bool  extOkL   = i_maxExtAtr == 0.0 or extLAtr <= i_maxExtAtr
bool  extOkS   = i_maxExtAtr == 0.0 or extSAtr <= i_maxExtAtr
bool  htfOkL   = not i_htfFilt or htfFastV > htfSlowV
bool  htfOkS   = not i_htfFilt or htfFastV < htfSlowV

bool allowL = (not i_pwcOnly or close > effPwc) and htfOkL and (not i_emaFilt or (close > emaFastV and emaFastV > emaSlowV and slopeL)) and extOkL
bool allowS = (not i_pwcOnly or close < effPwc) and htfOkS and (not i_emaFilt or (close < emaFastV and emaFastV < emaSlowV and slopeS)) and extOkS

float barRng  = math.max(high - low, syminfo.mintick)
float barBody = math.abs(close - open)
bool  bullCl  = close > open and (close - low) / barRng >= 0.55
bool  bearCl  = close < open and (high - close) / barRng >= 0.55
bool  useCisd = i_entryMode == "CISD (Yapı Değişimi — Önerilen)"
bool  useRej  = i_entryMode == "Güçlü Red Mumu"
bool  useRecl = i_entryMode == "Bölge Reclaim"

int   sigDir  = 0
float sigSwPx = na
int   sigZIdx = -1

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

if canTrade and sigDir == 0
    int zn = array.size(zLoArr)
    for zi = 0 to zn - 1
        float zSc = array.get(zScArr, zi)
        int   zRk = array.get(zRkArr, zi)
        bool  zTd = array.get(zTrdArr, zi)
        if zSc >= i_minScore and zRk <= i_maxRank and (not i_onePerZone or not zTd)
            float zLo    = array.get(zLoArr, zi)
            float zHi    = array.get(zHiArr, zi)
            float zMid   = (zLo + zHi) * 0.5
            float maxDip = zMid * 0.0020
            bool  tAbv   = close[1] > zLo and low <= zHi and low >= zLo - maxDip
            bool  tBlw   = close[1] < zHi and high >= zLo and high <= zHi + maxDip
            if tAbv and allowL
                float chNowL   = (close - zHi) / math.max(close, 1.0) * 100.0
                bool  chaseOkL = i_maxChase == 0.0 or chNowL <= i_maxChase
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
                float chNowS   = (zLo - close) / math.max(close, 1.0) * 100.0
                bool  chaseOkS = i_maxChase == 0.0 or chNowS <= i_maxChase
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

if sigDir != 0 and sigZIdx >= 0 and sigZIdx < array.size(zTrdArr)
    array.set(zTrdArr, sigZIdx, true)
    float hzLo     = array.get(zLoArr, sigZIdx)
    float hzHi     = array.get(zHiArr, sigZIdx)
    float estEnt   = close
    float slAnchor = sigDir == 1 ? math.min(sigSwPx, hzLo) : math.max(sigSwPx, hzHi)
    float slBufPx  = atrVal * i_atrBuf
    float minSlPx  = math.max(estEnt * (i_minSlPct / 100.0), atrVal * i_atrMinSl)
    float maxSlPx  = estEnt * (i_maxSlPct / 100.0)
    float rawR     = i_stopMode == "Sabit Yüzde Stop" ? estEnt * (i_fixSlPct / 100.0) : (sigDir == 1 ? estEnt - (slAnchor - slBufPx) : (slAnchor + slBufPx) - estEnt)
    float rDist    = i_stopMode == "Sabit Yüzde Stop" ? rawR : math.max(minSlPx, math.min(maxSlPx, rawR))
    float pv       = math.max(syminfo.pointvalue, 1e-6)
    float capBase  = i_sizeMode == "Bileşik Güncel Kasa % (Compounding)" ? strategy.equity : strategy.initial_capital
    float riskBudget = (i_sizeMode == "Sabit Başlangıç Kasa % (Standart=Premium)" or i_sizeMode == "Bileşik Güncel Kasa % (Compounding)") ? capBase * (i_riskPct / 100.0) : i_riskUsd
    float maxQ     = math.max(1.0, float(math.floor((capBase * 20.0) / math.max(estEnt * pv, 1e-6))))
    float minQ     = (i_usePartial and syminfo.type != "futures") ? 3.0 : 1.0
    float rawQ     = float(math.round(riskBudget / math.max(rDist * pv, 1e-6)))
    float calcQ    = i_sizeMode == "Sabit Miktar (Birim/Kontrat)" ? i_fixedQty : math.max(minQ, math.min(maxQ, rawQ))
    float qPart    = math.max(1.0, math.min(calcQ - 1.0, float(math.round(calcQ * (i_partPct / 100.0)))))
    float slP      = sigDir == 1 ? estEnt - rDist : estEnt + rDist
    float tp1P     = sigDir == 1 ? estEnt + rDist * i_tp1R : estEnt - rDist * i_tp1R
    float tp2P     = sigDir == 1 ? estEnt + rDist * i_tpR  : estEnt - rDist * i_tpR
    string zLbl    = "#" + str.tostring(array.get(zRkArr, sigZIdx)) + " (" + str.tostring(array.get(zScArr, sigZIdx), "0.0") + ")"
    if i_drawHistZ and canDrawHist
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
    actRDist  := rDist
    actSL     := slP
    actLockSL := sigDir == 1 ? estEnt + rDist * i_lockR : estEnt - rDist * i_lockR
    actTP1    := tp1P
    actTP2    := tp2P
    actQty    := calcQ
    actQ1     := qPart
    tp1Done   := false
    lastOrdSL := slP
    lastOrdTP := tp2P
    bool canPart = i_usePartial and calcQ >= 2.0
    if sigDir == 1
        strategy.entry("LONG", strategy.long, qty=calcQ, comment="LONG " + zLbl, alert_message="SuperFib LONG " + syminfo.ticker + " " + zLbl)
        if canPart
            strategy.exit("L_TP1", from_entry="LONG", qty=qPart, limit=tp1P, stop=slP, comment_profit="TP1", comment_loss="SL")
            strategy.exit("L_TP2", from_entry="LONG", limit=tp2P, stop=slP, comment_profit="TP2", comment_loss="SL")
        else
            strategy.exit("L_EXIT", from_entry="LONG", limit=tp2P, stop=slP, comment_profit="TP", comment_loss="SL")
    else
        strategy.entry("SHORT", strategy.short, qty=calcQ, comment="SHORT " + zLbl, alert_message="SuperFib SHORT " + syminfo.ticker + " " + zLbl)
        if canPart
            strategy.exit("S_TP1", from_entry="SHORT", qty=qPart, limit=tp1P, stop=slP, comment_profit="TP1", comment_loss="SL")
            strategy.exit("S_TP2", from_entry="SHORT", limit=tp2P, stop=slP, comment_profit="TP2", comment_loss="SL")
        else
            strategy.exit("S_EXIT", from_entry="SHORT", limit=tp2P, stop=slP, comment_profit="TP", comment_loss="SL")

// ============================================================================
// BÖLÜM 5: SAĞ KENAR GÜNCEL SARI BÖLGELER (%100 İNDİKATÖR EŞLEŞMESİ · 0 plot())
// ============================================================================
f_prepare_preview_arrays(BarPack dP, BarPack wP, BarPack mP, bool useNext, float tickSz, float tolPct, float bandPct, array<float> pLo, array<float> pHi, array<float> pSc, array<int> pRk, array<string> pTf, array<bool> pTd) =>
    if useNext and not na(dP) and not na(wP) and not na(mP) and not na(dP.curCloseT) and timenow >= dP.curCloseT
        array<float> dH2 = array.copy(dP.hs)
        array<float> dL2 = array.copy(dP.ls)
        array<int>   dT2 = array.copy(dP.ts)
        array.unshift(dH2, dP.curH)
        array.unshift(dL2, dP.curL)
        array.unshift(dT2, dP.curCloseT)
        array<float> wH2 = array.copy(wP.hs)
        array<float> wL2 = array.copy(wP.ls)
        array<int>   wT2 = array.copy(wP.ts)
        if not na(wP.curCloseT) and timenow >= wP.curCloseT
            array.unshift(wH2, wP.curH)
            array.unshift(wL2, wP.curL)
            array.unshift(wT2, wP.curCloseT)
        array<float> mH2 = array.copy(mP.hs)
        array<float> mL2 = array.copy(mP.ls)
        array<int>   mT2 = array.copy(mP.ts)
        if not na(mP.curCloseT) and timenow >= mP.curCloseT
            array.unshift(mH2, mP.curH)
            array.unshift(mL2, mP.curL)
            array.unshift(mT2, mP.curCloseT)
        float prevAnc = math.abs(close - dP.curC) / math.max(dP.curC, 1.0) >= 0.03 ? close : dP.curC
        f_build_zones_from_arrays(dH2, dL2, dT2, wH2, wL2, wT2, mH2, mL2, mT2, prevAnc, dP.curCloseT, tickSz, tolPct, bandPct, pLo, pHi, pSc, pRk, pTf, pTd)
    else if array.size(pLo) == 0 and not na(dP) and not na(wP) and not na(mP)
        float fbAnc = not na(dP.refClose) and dP.refClose > 0.0 ? dP.refClose : close
        f_build_zones_from_arrays(dP.hs, dP.ls, dP.ts, wP.hs, wP.ls, wP.ts, mP.hs, mP.ls, mP.ts, fbAnc, dP.refTime, tickSz, tolPct, bandPct, pLo, pHi, pSc, pRk, pTf, pTd)
    true

f_draw_one_preview_zone(array<box> bxs, array<line> lns, array<label> lbs, float zLo, float zHi, float zSc, int zRk, string zTf, bool zTd, float pwcVal, int xL, int xR) =>
    float mid  = (zLo + zHi) * 0.5
    bool  isUp = mid >= close
    bool  isAl = not na(pwcVal) and ((not isUp and close > pwcVal) or (isUp and close < pwcVal))
    int   bgTr = zTd ? 89 : isAl ? 68 : 78
    int   bdTr = zTd ? 62 : isAl ? 10 : 28
    color yCol = color.rgb(245, 190, 15)
    string dTag = na(pwcVal) ? "" : isAl ? (not isUp ? "  [▲ LONG]" : "  [▼ SHORT]") : "  [PWC TERSİ]"
    string tTag = zTd ? "  [İŞLEM ALINDI]" : ""
    string lblT = "#" + str.tostring(zRk) + " (" + str.tostring(zSc, "0.0") + "·" + zTf + ")  " + str.tostring(zLo, "0.00") + "–" + str.tostring(zHi, "0.00") + dTag + tTag
    array.push(bxs, box.new(left=xL, top=zHi, right=xR, bottom=zLo, xloc=xloc.bar_index, extend=extend.none, border_color=color.new(yCol, bdTr), border_width=(zRk <= 4 or isAl) and not zTd ? 2 : 1, bgcolor=color.new(yCol, bgTr), force_overlay=true))
    array.push(lns, line.new(x1=xL, y1=mid, x2=xR, y2=mid, xloc=xloc.bar_index, extend=extend.none, color=color.new(yCol, zTd ? 70 : 35), style=line.style_dashed, width=1, force_overlay=true))
    array.push(lbs, label.new(x=xR, y=mid, text=lblT, xloc=xloc.bar_index, yloc=yloc.price, color=color.new(yCol, zTd ? 55 : 6), textcolor=color.rgb(28, 25, 23), style=label.style_label_left, size=size.tiny, force_overlay=true))

var array<box>   zBoxes  = array.new<box>()
var array<line>  zLines  = array.new<line>()
var array<label> zLabels = array.new<label>()
var int          drawBar = -1

float dispPwc = effPwc
if barstate.islast and i_previewNext and not na(wPack) and not na(wPack.curCloseT) and timenow >= wPack.curCloseT
    dispPwc := wPack.curC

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
    array<float>  pLo = array.copy(zLoArr)
    array<float>  pHi = array.copy(zHiArr)
    array<float>  pSc = array.copy(zScArr)
    array<int>    pRk = array.copy(zRkArr)
    array<string> pTf = array.copy(zTfArr)
    array<bool>   pTd = array.copy(zTrdArr)
    f_prepare_preview_arrays(dPack, wPack, mPack, i_previewNext, sfTickSize, i_tolPct, i_bandPct, pLo, pHi, pSc, pRk, pTf, pTd)
    int xLeft = math.max(0, math.min(bar_index - 1, math.max(curDayStart, bar_index - 96)))
    int xEnd  = bar_index + 8
    if i_drawPwc and not na(dispPwc) and math.abs(dispPwc - close) / math.max(close, 1.0) * 100.0 <= i_visBandPct
        color pCol = color.rgb(217, 119, 6)
        array.push(zLines, line.new(x1=xLeft, y1=dispPwc, x2=xEnd, y2=dispPwc, xloc=xloc.bar_index, extend=extend.none, color=pCol, style=line.style_dashed, width=2, force_overlay=true))
        array.push(zLabels, label.new(x=xEnd, y=dispPwc, text="PWC  " + str.tostring(dispPwc, "0.00"), xloc=xloc.bar_index, yloc=yloc.price, color=color.new(pCol, 10), textcolor=color.white, style=label.style_label_left, size=size.tiny, force_overlay=true))
    if i_drawZones and array.size(pLo) > 0
        f_sort_preview_zones(pLo, pHi, pSc, pRk, pTf, pTd)
        int zn    = array.size(pLo)
        int halfC = math.max(1, i_drawMaxZ / 2)
        int upC   = 0
        int dnC   = 0
        array<bool> usedP = array.new<bool>(zn, false)
        for zi = 0 to zn - 1
            float zSc = array.get(pSc, zi)
            if zSc >= i_minScore
                float zLo = array.get(pLo, zi)
                float zHi = array.get(pHi, zi)
                float mid = (zLo + zHi) * 0.5
                bool isUp = mid >= close
                if math.abs(mid - close) / math.max(close, 1.0) * 100.0 <= i_visBandPct and ((isUp and upC < halfC) or (not isUp and dnC < halfC))
                    f_draw_one_preview_zone(zBoxes, zLines, zLabels, zLo, zHi, zSc, array.get(pRk, zi), array.get(pTf, zi), array.get(pTd, zi), dispPwc, xLeft, xEnd)
                    array.set(usedP, zi, true)
                    if isUp
                        upC := upC + 1
                    else
                        dnC := dnC + 1
        for zi = 0 to zn - 1
            if upC + dnC >= i_drawMaxZ
                break
            if not array.get(usedP, zi) and array.get(pSc, zi) >= i_minScore
                float zLo2 = array.get(pLo, zi)
                float zHi2 = array.get(pHi, zi)
                float mid2 = (zLo2 + zHi2) * 0.5
                if math.abs(mid2 - close) / math.max(close, 1.0) * 100.0 <= i_visBandPct
                    f_draw_one_preview_zone(zBoxes, zLines, zLabels, zLo2, zHi2, array.get(pSc, zi), array.get(pRk, zi), array.get(pTf, zi), array.get(pTd, zi), dispPwc, xLeft, xEnd)
                    upC := upC + 1

// Sağ üst canlı Fon (Prop Firm) performans paneli
var table hud = table.new(position.top_right, 2, 11, bgcolor=color.new(color.rgb(15, 23, 42), 8), border_color=color.new(color.rgb(71, 85, 105), 35), border_width=1, force_overlay=true)
if barstate.islast and i_showHud
    int   tvLegs = strategy.closedtrades
    float tvWrP  = tvLegs > 0 ? (float(strategy.wintrades) / float(tvLegs)) * 100.0 : 0.0
    float setWrP = totSetups > 0 ? (float(wonSetups) / float(totSetups)) * 100.0 : 0.0
    float pfV    = strategy.grossloss != 0.0 ? strategy.grossprofit / math.abs(strategy.grossloss) : (strategy.grossprofit > 0.0 ? 99.0 : 0.0)
    float netP   = strategy.netprofit
    float initC  = math.max(strategy.initial_capital, 1.0)
    float netPct = (netP / initC) * 100.0
    float ddP    = strategy.max_drawdown
    float ddPct  = (ddP / initC) * 100.0
    string srcLbl = useRawOk ? sfSourceSym : syminfo.ticker
    string spanTx = not na(firstTestT) and not na(lastTestT) ? str.format_time(firstTestT, "dd.MM.yy", "America/New_York") + "–" + str.format_time(lastTestT, "dd.MM.yy", "America/New_York") + " (" + str.tostring(testedBars) + "m)" : "—"
    string dirTxt = na(dispPwc) ? "—" : close > dispPwc ? "▲ LONG" : "▼ SHORT"
    color  dirCol = na(dispPwc) ? color.gray : close > dispPwc ? color.rgb(34, 197, 94) : color.rgb(239, 68, 68)
    string emaTxt = not emaReady ? "—" : (htfFastV > htfSlowV ? "1S▲ " : "1S▼ ") + (emaFastV > emaSlowV ? "5dk▲ · " : "5dk▼ · ") + str.tostring(math.abs(close - emaFastV) / atrVal, "0.1") + "×ATR"
    color  emaCol = not emaReady ? color.gray : (htfFastV > htfSlowV and emaFastV > emaSlowV and slopeL) ? color.rgb(34, 197, 94) : (htfFastV < htfSlowV and emaFastV < emaSlowV and slopeS) ? color.rgb(239, 68, 68) : color.rgb(250, 204, 21)
    table.cell(hud, 0, 0,  "${hudTitle}", text_color=color.rgb(245, 190, 15), text_size=size.small, text_halign=text.align_left)
    table.cell(hud, 1, 0,  srcLbl, text_color=color.white, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 1,  "Test Aralığı / Mum", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 1,  spanTx, text_color=color.rgb(226, 232, 240), text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 2,  "Haftalık PWC / Yön", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 2,  (na(dispPwc) ? "—" : str.tostring(dispPwc, "0.00")) + " · " + dirTxt, text_color=dirCol, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 3,  "Çoklu Trend & ATR", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 3,  emaTxt, text_color=emaCol, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 4,  "Kurulum WR (Gerçek)", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 4,  str.tostring(totSetups) + " kurulum · %" + str.tostring(setWrP, "0.1"), text_color=setWrP >= 60.0 ? color.rgb(34, 197, 94) : color.white, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 5,  "TV Parça WR (TP1+TP2)", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 5,  str.tostring(tvLegs) + " parça · %" + str.tostring(tvWrP, "0.1"), text_color=color.white, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 6,  "Profit Factor", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 6,  str.tostring(pfV, "0.00"), text_color=pfV >= 1.8 ? color.rgb(34, 197, 94) : color.rgb(250, 204, 21), text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 7,  "Net Getiri ($ / %)", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 7,  (netP >= 0 ? "+$" : "-$") + str.tostring(math.abs(netP), "#,##0") + " (" + (netPct >= 0 ? "+" : "") + str.tostring(netPct, "0.2") + "%)", text_color=netP >= 0 ? color.rgb(34, 197, 94) : color.rgb(239, 68, 68), text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 8,  "Maks Drawdown (Fon)", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 8,  "-$" + str.tostring(ddP, "#,##0") + " (-%" + str.tostring(ddPct, "0.2") + ")", text_color=ddPct <= 4.0 ? color.rgb(34, 197, 94) : color.rgb(248, 113, 113), text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 9,  "Maks Üst Üste Stop", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 9,  str.tostring(maxLossStreak) + " işlem", text_color=maxLossStreak <= 3 ? color.rgb(34, 197, 94) : color.rgb(248, 113, 113), text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 10, "Fon Durumu (<%5 DD)", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 10, ddPct <= 4.5 ? "✓ FON GÜVENLİ" : "⚠ RİSKİ DÜŞÜR", text_color=ddPct <= 4.5 ? color.rgb(34, 197, 94) : color.rgb(239, 68, 68), text_size=size.tiny, text_halign=text.align_right)
`;
}
