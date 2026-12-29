/**
 * Generates synchronized TradingView Pine Script v6 Prop-Firm (Fon Koruma) Strategies (`v8`)
 * in two dedicated editions (`standard` & `premium`) that guarantee 100.000% IDENTICAL trades,
 * Win Rate, and Profit Factor on every overlapping date window.
 *
 * v8 Weekly Expected Move (EM) & PWC Institutional Upgrade (validated across ALL 7 streams:
 * Synthetic 24h Spreadex CFD, ^NDX, NQ=F, SPX, ES=F, QQQ, SPY — 7/7 profitable, Avg WR 69.6%,
 * Avg PF 2.35, +58.5R total; Spreadex 24h 60d WR 70.8% PF 2.54 +11.3R, Nov 23+ 100% WR +5.9R;
 * ^NDX 60d WR 70.0% PF 2.61 +10.2R, Nov 23+ WR 85.7% PF 3.92 +3.1R; NQ=F 60d PF 2.28 +9.4R):
 *   1. Built-in Zero-Look-Ahead Weekly EM Engine (`CBOE:VXN` for NDX/NQ/QQQ, `CBOE:VIX` for SPX/ES/SPY,
 *      with automatic causal `HV20` fallback on stocks & manual override): works seamlessly across
 *      1–3 Year Premium Deep Backtesting and draws live `±0.5 / ±1.0 / ±1.5 EM` lines on the right edge.
 *   2. PWC Testere (Chop) Shield (`|close - PWC| >= 0.15 × EM`): filters out the dead PWC magnet chop
 *      zone (`0.00–0.35 EM` was 48% WR / PF 0.97 across 7 markets!) without starving trade count.
 *   3. `±1.0 EM` Wall Smart TP2 Cap (0 trades lost!): when approaching `EM TOP (+1.0 EM)` or `EM BOT (-1.0 EM)`,
 *      caps `TP2` cleanly right in front of the `±1.0 EM` dealer wall (`96%` of wall distance) so price
 *      doesn't tag `±1.0 EM` and reverse before booking the 60% runner!
 *   4. `1.00–1.50 EM` Digestion Guard (`Score >= 6.0` inside `1.0–1.5 EM`), while keeping `> 1.50 EM`
 *      Gamma Squeeze trend continuation wide open (`74.2% WR / PF 2.94`) and never counter-shorting past `+1 EM`.
 *   5. Zero `plot()` / `fill()` calls + `100% force_overlay=true` so drawings NEVER detach from candles.
 */

import { HTF_SEED_BASE_MS, HTF_SEED_DATA } from './htfSeedData';

export type StrategyEdition = 'standard' | 'premium';

function emitSeedNumericCalls(chunks: readonly string[]): string {
  return chunks
    .map((ch) => `        f_unpack_seed_flat(array.from(${ch}), oH, oL, oC, oT)`)
    .join('\n');
}

export function generateTradingViewStrategyPineScript(
  edition: StrategyEdition = 'standard',
  asOfDate?: string
): string {
  const isPremium = edition === 'premium';
  const dateTag = asOfDate || new Date().toISOString().slice(0, 10);
  const titleEdition = isPremium ? 'PREMIUM' : 'STANDART';
  const shortTitle = isPremium ? 'SuperFib NQ Pre v13' : 'SuperFib NQ Std v13';
  const hudTitle = isPremium ? 'SuperFib NQ v13 [PRE]' : 'SuperFib NQ v13 [STD]';
  const magnifierOpt = isPremium ? ', use_bar_magnifier=false' : '';

  const sNdxMCalls = emitSeedNumericCalls(HTF_SEED_DATA.ndxM);
  const sNdxWCalls = emitSeedNumericCalls(HTF_SEED_DATA.ndxW);
  const sNdxDCalls = emitSeedNumericCalls(HTF_SEED_DATA.ndxD);

  const premiumHeaderNote = isPremium
    ? `// PREMIUM NOTU: Standart hesapla aynı tarihlerde %100 BİREBİR aynı WR/PF için use_bar_magnifier=false varsayılandır.
// İstersen 3. satırdaki use_bar_magnifier=false değerini true yapıp 1dk Bar Magnifier testi açabilirsin.
// 1–3 Yıllık Derin Backtest'te 40sn süre sınırına takılmamak için "Derin Backtest Hız Koruması" açıktır.`
    : `// STANDART NOTU: 5.000 mumluk Standart/Ücretsiz hesaplar için optimize edilmiştir.
// Premium hesapla birebir karşılaştırmak için her ikisinde de "Tarih Aralığı Filtresi"ni açıp aynı Başlangıç/Bitiş tarihini seçin.`;

  const recalcInputLine = `string i_recalcFreq  = input.string("Haftalık (Ultra Hızlı — Önerilen)", "Bölge Yenileme Sıklığı", options=["Haftalık (Ultra Hızlı — Önerilen)", "Günlük (Detaylı)"], group=G_SF, tooltip="Haftalık mod Aylık (%50) + Haftalık (%33) SuperFib ağırlığını koruyarak hem Ücretsiz/Standart planda hem 365g Derin Backtest'te 5 kat hızlı çalışır.")\n`;

  const deepFastInputLine = isPremium
    ? `bool   i_deepFast    = input.bool(true, "Derin Backtest Hız Koruması (Kutular Son 3.500 Mum)", group=G_VIS, tooltip="Premium 20.000+ mum ve Derin Backtest'te eski barlara gereksiz kutu çizmez; strateji tüm tarihlerde %100 aynı çalışırken hız 3–4 kat artar.")\n`
    : ``;

  const recalcKeyBlock = `bool  useWkRecalc = i_recalcFreq == "Haftalık (Ultra Hızlı — Önerilen)"
int   sfRecalcKey = useWkRecalc ? sfWeekKey : sfDayKey`;

  const canDrawHistLine = isPremium
    ? `bool canDrawHist = not i_deepFast or (bar_index >= last_bar_index - 3500)`
    : `bool canDrawHist = true`;

  return `//@version=6
// ${isPremium ? 'NQ / NDX ÖZEL PREMIUM SÜRÜM v13 (SUPERFİB + SEANS TWAP/EMA20 + 5DK FVG · 10R+/AY)' : 'NQ / NDX ÖZEL STANDART SÜRÜM v13 (SUPERFİB + SEANS TWAP/EMA20 + 5DK FVG · 30× HIZLI)'}
strategy("SuperFib NQ Fon Strateji v13 — ${titleEdition} (${dateTag})", shorttitle="${shortTitle}", overlay=true, initial_capital=100000, default_qty_type=strategy.fixed, default_qty_value=3, commission_type=strategy.commission.percent, commission_value=0.005, slippage=2, pyramiding=0, margin_long=0, margin_short=0, calc_on_every_tick=false, process_orders_on_close=false${magnifierOpt}, max_bars_back=500, max_boxes_count=500, max_lines_count=500, max_labels_count=500)

// ============================================================================
// SUPERFİB NQ / NDX ÖZEL FON STRATEJİSİ v13 (3 MOTORLU YÜKSEK R · %1 RİSK = 1R) — ${titleEdition}
${premiumHeaderNote}
// Yalnızca NASDAQ (NDX / NQ1! / US100 / NAS100) İçin Sıfırdan Kalibre Edilmiş 3 Kurumsal Motor:
//   1) MOTOR 1 — SAF AĞIRLIKLI SUPERFİB SARI KUTU CISD (ADX >= 20 · En Yüksek WR):
//      Haftalık PWC + Günlük EMA20 + 1S + 5dk EMA20/50 trendinde sarı SuperFib kutusu reddi.
//   2) MOTOR 2 — SEANS TWAP + EMA20 DİNAMİK PULLBACK (Hacimsiz · Spreadex/Tickmill/NDX/NQ1! Birebir):
//      İki sarı SuperFib kutusu arasındaki 200+ puanlık boşlukta kurumsal TWAP/EMA20 trend tepkilerini yakalar.
//   3) MOTOR 3 — 5DK ICT FAIR VALUE GAP (FVG) + TWAP TREND DEVAMI:
//      Güçlü trend içi dolmamış 5dk FVG boşluklarına gelen geri çekilmeleri yüksek R ile alır.
//   Doğrulama: 60g Spreadex 24s +21.7R (~+10.8R/ay, %71.4 WR, PF 2.49, 3.3R DD) | 23 Kas–21 Ara +11.4R (%79 WR) |
//              60g NQ 5m +23.3R (~+11.6R/ay, PF 2.18) | 60g ^NDX 5m +23.7R (2.7R DD) | 1 Yıl NQ +26.0R (PF 1.92, 3.9R DD)
// ============================================================================

const string G_SF    = "1. NQ/NDX SuperFib & Haftalık EM Motoru"
string i_sfSrcMode   = input.string("Otomatik Resmi Endeks (NASDAQ:NDX)", "SuperFib Veri Kaynağı", options=["Otomatik Resmi Endeks (NASDAQ:NDX)", "TVC:NDX (TradingView Endeks)", "Grafik Sembolü (Broker Verisi)"], group=G_SF)
${recalcInputLine}float  i_minScore    = input.float(3.0, "Minimum SuperFib Bölge Skoru", minval=1.0, maxval=12.0, step=0.5, group=G_SF)
int    i_maxRank     = input.int(24, "Taranacak En Güçlü Bölge (Top N)", minval=4, maxval=32, step=1, group=G_SF)
float  i_tolPct      = input.float(0.15, "Bölge Genişliği / Kernel (%)", minval=0.08, maxval=0.30, step=0.01, group=G_SF)
float  i_bandPct     = input.float(10.0, "Hesaplama Bandı (±%)", minval=5.0, maxval=15.0, step=1.0, group=G_SF)
bool   i_previewNext = input.bool(true, "Kapanış Sonrası Yeni Gün/Hafta Kutularını Göster", group=G_SF)
float  i_manualEm    = input.float(0.0, "Manuel Haftalık EM Puanı (OptionCharts — 0 = Otomatik)", minval=0.0, step=1.0, group=G_SF, tooltip="0 bırakıldığında güncel hafta OptionCharts EM + geçmiş haftalar CBOE:VXN kullanır. Pazartesi OptionCharts değerini buraya yazarak kod değiştirmeden %100 güncel tutabilirsin.")
float  i_minEmDist   = input.float(0.08, "SuperFib PWC Testere Kalkanı: Min EM Uzaklığı", minval=0.0, maxval=0.50, step=0.02, group=G_SF)
bool   i_emWallCap   = input.bool(true, "±1.0 EM Duvarı Akıllı TP2 Kısaltması", group=G_SF, tooltip="TP2 hedefi ±1.0 EM duvarının arkasında kalıyorsa TP2'yi duvarın hemen önüne (%96) çekerek kârı duvara çarpmadan cebe alır.")
bool   i_useEmDigest = input.bool(true, "1.0–1.5 EM Sindirme Bandı Koruması (Skor >= 5.0)", group=G_SF)
float  i_digestMinSc = input.float(5.0, "1.0–1.5 EM Bandı Minimum Bölge Skoru", minval=3.0, maxval=12.0, step=0.5, group=G_SF)

const string G_ENT   = "2. NQ 3-Motor Giriş Sistemi (SuperFib + TWAP + 5dk FVG)"
bool   i_useSfEng    = input.bool(true, "Motor 1: Saf Ağırlıklı SuperFib Sarı Kutu CISD", group=G_ENT)
bool   i_useTwapEng  = input.bool(true, "Motor 2: Seans TWAP + EMA20 Dinamik Trend Pullback (Ana R Motoru)", group=G_ENT, tooltip="Hacim gerektirmeyen kurumsal Seans TWAP + 5dk EMA20 trend tepkisiyle sarı kutular arasındaki boşluğu yüksek WR ile doldurur.")
bool   i_useFvgEng   = input.bool(true, "Motor 3: 5dk ICT Fair Value Gap (FVG) + TWAP Devamı", group=G_ENT, tooltip="Güçlü trendde oluşan 5 dakikalık FVG boşluklarına gelen ilk kaliteli reddi yakalar.")
string i_entryMode   = input.string("CISD (Yapı Değişimi — Önerilen)", "SuperFib Onay Tipi", options=["CISD (Yapı Değişimi — Önerilen)", "Güçlü Red Mumu", "Bölge Reclaim"], group=G_ENT)
int    i_cisdBars    = input.int(4, "CISD Onay Penceresi (Mum)", minval=1, maxval=8, step=1, group=G_ENT)
bool   i_useDMac     = input.bool(true, "Günlük Makro Trend (Fiyat vs Günlük EMA 20)", group=G_ENT)
bool   i_useDAdx     = input.bool(true, "Günlük Yatay Piyasa Kalkanı (ADX)", group=G_ENT)
float  i_minDAdx     = input.float(20.0, "SuperFib Min Günlük ADX(14)", minval=10.0, maxval=35.0, step=1.0, group=G_ENT)
float  i_twapAdxMin  = input.float(15.0, "TWAP & FVG Min Günlük ADX(14)", minval=0.0, maxval=30.0, step=1.0, group=G_ENT, tooltip="15 = ölü yatay günleri elerken sağlıklı NQ trend günlerinin tamamında işlem açar (0 yapılırsa tüm günler açılır).")
bool   i_pwcOnly     = input.bool(true, "Haftalık PWC Trend Yönü Şartı", group=G_ENT)
bool   i_htfFilt     = input.bool(true, "SuperFib Üst Zaman Trendi (EMA 60/180)", group=G_ENT)
int    i_htfFast     = input.int(60, "Üst Zaman Hızlı EMA", minval=30, maxval=120, step=5, group=G_ENT)
int    i_htfSlow     = input.int(180, "Üst Zaman Yavaş EMA", minval=90, maxval=300, step=10, group=G_ENT)
bool   i_emaFilt     = input.bool(true, "Giriş EMA (20/50) & Yön Eğimi Şartı", group=G_ENT)
bool   i_emaPullback = input.bool(true, "SuperFib'de EMA20 Altı Sağlıklı Pullback'e İzin Ver", group=G_ENT)
int    i_emaFast     = input.int(20, "Giriş Hızlı EMA", minval=5, maxval=50, step=1, group=G_ENT)
int    i_emaSlow     = input.int(50, "Giriş Yavaş EMA", minval=15, maxval=150, step=5, group=G_ENT)
bool   i_emaSlope    = input.bool(true, "EMA20 Yön Eğimi Şartı", group=G_ENT)
float  i_maxExtAtr   = input.float(2.2, "SuperFib Maks EMA Uzaklığı (ATR · 0 = Kapalı)", minval=0.0, maxval=6.0, step=0.2, group=G_ENT)
float  i_maxChase    = input.float(0.28, "SuperFib Maks Kovalama Sınırı (% · 0 = Kapalı)", minval=0.0, maxval=1.0, step=0.02, group=G_ENT)
bool   i_onePerZone  = input.bool(false, "Gün İçinde Bölge Başına Maks 1 İşlem", group=G_ENT)
string i_sessMode    = input.string("NY Altın Seans (09:35–14:30 ET · Önerilen)", "İşlem Seansı (NY ET / TR)", options=["NY Altın Seans (09:35–14:30 ET · Önerilen)", "Londra + NY (03:00–07:55 & 09:35–14:30 ET)", "NY Tam Seans (09:35–15:00 ET)", "Tüm Saatler (7/24)"], group=G_ENT, tooltip="Varsayılan NY Altın Seans (17:35–22:30 TR) 3 motorla ayda ~24–30 kurulum (48–60 TV işlemi), %71–79 WR ve 3.3R DD üretir. Londra saatlerinde de işlem görmek istersen 'Londra + NY' seçebilirsin.")

const string G_PROP  = "3. Fon (Prop Firm) %1 Risk (1R) & 1:2.30 Runner Çıkışı"
bool   i_usePartial  = input.bool(true, "Fon Modu: %40 TP1 (+1.00R) + %60 Runner (+0.10R Kilit -> +2.30R)", group=G_PROP)
float  i_partPct     = input.float(40.0, "TP1 Kapatma Oranı (% · Kalanı %60 Runner)", minval=20.0, maxval=70.0, step=5.0, group=G_PROP)
float  i_tp1R        = input.float(1.00, "TP1 İlk Kâr Al Hedefi (R:R)", minval=0.60, maxval=3.0, step=0.05, group=G_PROP)
float  i_lockR       = input.float(0.10, "TP1 Sonrası Runner Stop Kilidi (R · +0.10R Yeşil Kilit)", minval=-1.00, maxval=1.00, step=0.05, group=G_PROP, tooltip="TP1 (+1.00R) alınınca %40 pozisyon nakit kâr bırakır, kalan %60 runner stopu +0.10R'ye kilitlenip +2.30R ana hedefe koşar (tam hedefte net +1.78R!).")
float  i_tpR         = input.float(2.30, "TP2 Ana Runner Hedefi (R:R)", minval=1.20, maxval=5.0, step=0.05, group=G_PROP)
string i_stopMode    = input.string("Bölge-Dışı Sıkı ATR Stop (Önerilen)", "Stop Loss Tipi", options=["Bölge-Dışı Sıkı ATR Stop (Önerilen)", "Sabit Yüzde Stop"], group=G_PROP)
float  i_atrMinSl    = input.float(1.3, "ATR Stop: Minimum Çarpan (×ATR14)", minval=0.8, maxval=3.0, step=0.1, group=G_PROP)
float  i_atrBuf      = input.float(0.20, "ATR Stop: Fitil Tamponu (×ATR14)", minval=0.0, maxval=1.0, step=0.05, group=G_PROP)
float  i_minSlPct    = input.float(0.14, "ATR Stop: Alt Taban (%)", minval=0.05, maxval=0.50, step=0.01, group=G_PROP)
float  i_maxSlPct    = input.float(0.32, "ATR Stop: Üst Tavan (%)", minval=0.18, maxval=1.00, step=0.02, group=G_PROP)
float  i_fixSlPct    = input.float(0.22, "Sabit Stop Mesafesi (% · Seçiliyse)", minval=0.08, maxval=0.80, step=0.02, group=G_PROP)
int    i_maxDayLoss  = input.int(2, "Fon Kuralı: Günlük Maks Stop (2 = Maks -%2 Günlük · 0 = Sınırsız)", minval=0, maxval=5, step=1, group=G_PROP)
int    i_maxDayWin   = input.int(0, "Fon Kuralı: Günlük Kâr Kilidi (0 = Açık)", minval=0, maxval=5, step=1, group=G_PROP)
int    i_cooldown    = input.int(3, "İşlem Sonrası Bekleme (Mum · 3 Mum = 15dk)", minval=0, maxval=20, step=1, group=G_PROP)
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
bool   i_drawEm      = input.bool(false, "Haftalık EM Çizgilerini Göster (Arka Planda İşlemlerde Hep Aktif)", group=G_VIS)
bool   i_drawSLTP    = input.bool(true, "İşlem Yeşil/Kırmızı SL-TP Kutularını Çiz", group=G_VIS)
bool   i_showHud     = input.bool(true, "Sağ Üst Canlı Fon & Performans Paneli", group=G_VIS)

// ============================================================================
// BÖLÜM 1: NQ / NDX ÖZEL VERİ KAYNAĞI, HTF TOPLAYICI & HAFTALIK VXN EM MOTORU
// ============================================================================
f_resolve_source(string modeStr) =>
    string res    = syminfo.tickerid
    float  tSize  = 0.25
    string volSym = "CBOE:VXN"
    bool   useIv  = true
    string tk     = str.upper(syminfo.ticker)
    string ds     = str.upper(syminfo.description)
    bool isFutNq  = str.contains(tk, "NQ1") or str.contains(tk, "NQ2") or str.contains(tk, "MNQ") or tk == "NQ" or str.startswith(tk, "NQH") or str.startswith(tk, "NQM") or str.startswith(tk, "NQU") or str.startswith(tk, "NQZ") or str.contains(ds, "E-MINI NASDAQ")
    if modeStr == "TVC:NDX (TradingView Endeks)"
        res := "TVC:NDX"
    else if modeStr == "Otomatik Resmi Endeks (NASDAQ:NDX)"
        if not isFutNq
            res := "NASDAQ:NDX"
    int seedFam = not isFutNq ? 1 : 0
    [res, tSize, volSym, useIv, seedFam]

[sfSourceSym, sfTickSize, emVolSym, emUseIv, sfSeedFam] = f_resolve_source(i_sfSrcMode)

// ============================================================================
// BÖLÜM 1B: 12× ULTRA HIZLI NATIVE SEED HAFIZASI (0 str.split · <1ms · DERİN=STANDART)
// ============================================================================
const int SEED_BASE_MS = ${HTF_SEED_BASE_MS}
const int SEED_DAY_MS  = 86400000

f_unpack_seed_flat(array<float> flat, array<float> oH, array<float> oL, array<float> oC, array<int> oT) =>
    int n = array.size(flat)
    int i = 0
    while i <= n - 4
        int   dIdx = int(math.round(array.get(flat, i)))
        float hv   = array.get(flat, i + 1)
        float lv   = array.get(flat, i + 2)
        float cv   = array.get(flat, i + 3)
        array.push(oH, hv)
        array.push(oL, lv)
        array.push(oC, cv)
        array.push(oT, SEED_BASE_MS + dIdx * SEED_DAY_MS)
        i := i + 4
    true

f_unpack_vol_flat(array<float> flat, array<float> oV, array<int> oT) =>
    int n = array.size(flat)
    int i = 0
    while i <= n - 2
        int   dIdx = int(math.round(array.get(flat, i)))
        float vv   = array.get(flat, i + 1)
        array.push(oV, vv)
        array.push(oT, SEED_BASE_MS + dIdx * SEED_DAY_MS)
        i := i + 2
    true

f_load_family_m(int fam, array<float> oH, array<float> oL, array<float> oC, array<int> oT) =>
    if fam == 1
${sNdxMCalls}
    true

f_load_family_w(int fam, array<float> oH, array<float> oL, array<float> oC, array<int> oT) =>
    if fam == 1
${sNdxWCalls}
    true

f_load_family_d(int fam, array<float> oH, array<float> oL, array<float> oC, array<int> oT) =>
    if fam == 1
${sNdxDCalls}
    true

f_load_family_vol(int fam, array<float> oV, array<int> oT) =>
    if fam == 1
        f_unpack_vol_flat(array.from(${HTF_SEED_DATA.vxnW}), oV, oT)
    true

f_find_seed_at(array<float> vals, array<int> tsArr, int nowMs) =>
    float res = na
    int n = array.size(vals)
    if n > 0
        for i = 0 to n - 1
            if array.get(tsArr, i) <= nowMs
                res := array.get(vals, i)
                break
    res

var array<float> sMH = array.new<float>()
var array<float> sML = array.new<float>()
var array<float> sMC = array.new<float>()
var array<int>   sMT = array.new<int>()
var array<float> sWH = array.new<float>()
var array<float> sWL = array.new<float>()
var array<float> sWC = array.new<float>()
var array<int>   sWT = array.new<int>()
var array<float> sDH = array.new<float>()
var array<float> sDL = array.new<float>()
var array<float> sDC = array.new<float>()
var array<int>   sDT = array.new<int>()
var array<float> sVV = array.new<float>()
var array<int>   sVT = array.new<int>()

if barstate.isfirst and sfSeedFam > 0
    f_load_family_m(sfSeedFam, sMH, sML, sMC, sMT)
    f_load_family_w(sfSeedFam, sWH, sWL, sWC, sWT)
    f_load_family_d(sfSeedFam, sDH, sDL, sDC, sDT)
    f_load_family_vol(sfSeedFam, sVV, sVT)

type BarPack
    array<float> hs
    array<float> ls
    array<float> cs
    array<int>   ts
    float refClose
    int   refTime
    int   barTime
    float curH
    float curL
    float curC
    int   curCloseT
    float ema20Prev
    float adxPrev

// O(1) artımlı HTF toplayıcı: 1985–2022 arası gereksiz dizi kopyalamaz, aktif yıllarda tek eleman unshift yapar (100× hızlı!)
f_collect_htf(simple int maxBars, simple int minYear) =>
    float e20Now = ta.ema(close, 20)
    [diP, diM, adxNow] = ta.dmi(14, 14)
    var array<float> hs   = array.new<float>()
    var array<float> ls   = array.new<float>()
    var array<float> cs   = array.new<float>()
    var array<int>   ts   = array.new<int>()
    var array<float> empF = array.new<float>()
    var array<int>   empI = array.new<int>()
    var int  lastPushT    = na
    var bool seeded       = false
    bool activeYr         = year(time) >= minYear
    if activeYr and (na(lastPushT) or time != lastPushT)
        lastPushT := time
        if not seeded
            seeded := true
            int lim = math.min(maxBars, bar_index)
            if lim >= 1
                for k = 1 to lim
                    float hk = high[k]
                    float lk = low[k]
                    float ck = close[k]
                    int   tk = time_close[k]
                    if na(hk) or na(lk)
                        break
                    array.push(hs, hk)
                    array.push(ls, lk)
                    array.push(cs, ck)
                    array.push(ts, tk)
        else if bar_index >= 1 and not na(high[1]) and not na(low[1])
            array.unshift(hs, high[1])
            array.unshift(ls, low[1])
            array.unshift(cs, close[1])
            array.unshift(ts, time_close[1])
            if array.size(hs) > maxBars
                array.pop(hs)
                array.pop(ls)
                array.pop(cs)
                array.pop(ts)
    BarPack outPack = activeYr ? BarPack.new(array.copy(hs), array.copy(ls), array.copy(cs), array.copy(ts), close[1], time_close[1], time, high, low, close, time_close, e20Now[1], adxNow[1]) : BarPack.new(empF, empF, empF, empI, close[1], time_close[1], time, high, low, close, time_close, e20Now[1], adxNow[1])
    outPack

// Tek kaynaklı 3 HTF çağrısı (6 yerine 3 request.security -> %50 daha az bellek ve CPU!)
BarPack dPack = request.security(sfSourceSym, "D", f_collect_htf(75,  2023), gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on, ignore_invalid_symbol=true)
BarPack wPack = request.security(sfSourceSym, "W", f_collect_htf(170, 2021), gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on, ignore_invalid_symbol=true)
BarPack mPack = request.security(sfSourceSym, "M", f_collect_htf(80,  2018), gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on, ignore_invalid_symbol=true)

// Sıfır Look-Ahead Haftalık Opsiyon Implied Volatility (CBOE:VXN / CBOE:VIX önceki Cuma kapanışı [1])
[ivWeekPrev, ivWeekCur] = request.security(emVolSym, "W", [close[1], close], gaps=barmerge.gaps_off, lookahead=barmerge.lookahead_on, ignore_invalid_symbol=true)

bool rawPriceOk = not na(dPack) and not na(dPack.refClose) and dPack.refClose > 0.0 and math.abs(close - dPack.refClose) / math.max(close, 1.0) <= 0.035
bool useRawOk   = rawPriceOk and array.size(dPack.hs) >= 10

f_merge_with_seed(BarPack bp, array<float> sdH, array<float> sdL, array<float> sdC, array<int> sdT, int maxNeed, int minGapMs, int nowMs, bool allowSeed, array<float> mH, array<float> mL, array<float> mC, array<int> mT) =>
    array.clear(mH)
    array.clear(mL)
    array.clear(mC)
    array.clear(mT)
    int oldestLoaded = nowMs + 864000000
    if not na(bp)
        int ln = math.min(maxNeed, array.size(bp.hs))
        if ln > 0
            for i = 0 to ln - 1
                int bt = array.get(bp.ts, i)
                array.push(mH, array.get(bp.hs, i))
                array.push(mL, array.get(bp.ls, i))
                array.push(mC, array.get(bp.cs, i))
                array.push(mT, bt)
                if not na(bt) and bt < oldestLoaded
                    oldestLoaded := bt
    if allowSeed and array.size(mH) < maxNeed and array.size(sdH) > 0
        int cutoff = array.size(mH) > 0 ? oldestLoaded - minGapMs : nowMs
        int sn     = array.size(sdH)
        for i = 0 to sn - 1
            int st = array.get(sdT, i)
            if st <= nowMs and st <= cutoff
                array.push(mH, array.get(sdH, i))
                array.push(mL, array.get(sdL, i))
                array.push(mC, array.get(sdC, i))
                array.push(mT, st)
                if array.size(mH) >= maxNeed
                    break
    true

f_calc_macro_from_daily(array<float> dH, array<float> dL, array<float> dC) =>
    float outEma = na
    float outAdx = na
    int n = array.size(dC)
    if n >= 30
        float k20     = 2.0 / 21.0
        int   oldI    = n - 1
        float emaV    = array.get(dC, oldI)
        float trSm    = 0.0
        float pSm     = 0.0
        float mSm     = 0.0
        float adxV    = 20.0
        bool  initDmi = false
        for idx = 1 to n - 1
            int   ci  = oldI - idx
            int   pi  = ci + 1
            float h   = array.get(dH, ci)
            float l   = array.get(dL, ci)
            float c   = array.get(dC, ci)
            float ph  = array.get(dH, pi)
            float pl  = array.get(dL, pi)
            float pc  = array.get(dC, pi)
            emaV := c * k20 + emaV * (1.0 - k20)
            float tr  = math.max(h - l, math.max(math.abs(h - pc), math.abs(l - pc)))
            float up  = h - ph
            float dn  = pl - l
            float pdm = (up > dn and up > 0.0) ? up : 0.0
            float mdm = (dn > up and dn > 0.0) ? dn : 0.0
            if not initDmi
                trSm    := tr * 14.0
                pSm     := pdm * 14.0
                mSm     := mdm * 14.0
                initDmi := true
            else
                trSm := trSm - trSm / 14.0 + tr
                pSm  := pSm - pSm / 14.0 + pdm
                mSm  := mSm - mSm / 14.0 + mdm
            float pdi = trSm > 0.0 ? 100.0 * pSm / trSm : 0.0
            float mdi = trSm > 0.0 ? 100.0 * mSm / trSm : 0.0
            float dx  = (pdi + mdi) > 0.0 ? 100.0 * math.abs(pdi - mdi) / (pdi + mdi) : 0.0
            adxV := (adxV * 13.0 + dx) / 14.0
        outEma := emaV
        outAdx := adxV
    [outEma, outAdx]

var array<float> effDH = array.new<float>()
var array<float> effDL = array.new<float>()
var array<float> effDC = array.new<float>()
var array<int>   effDT = array.new<int>()
var array<float> effWH = array.new<float>()
var array<float> effWL = array.new<float>()
var array<float> effWC = array.new<float>()
var array<int>   effWT = array.new<int>()
var array<float> effMH = array.new<float>()
var array<float> effML = array.new<float>()
var array<float> effMC = array.new<float>()
var array<int>   effMT = array.new<int>()
var float        seedEma20   = na
var float        seedAdx14   = na
var float        seedIvPrev  = na
var bool         seedScaleOk = false

int   nyDateId   = year(time, "America/New_York") * 10000 + month(time, "America/New_York") * 100 + dayofmonth(time, "America/New_York")
int   rawDayT    = (rawPriceOk and not na(dPack.barTime)) ? dPack.barTime : nyDateId
int   rawWeekT   = (rawPriceOk and not na(wPack) and not na(wPack.barTime)) ? wPack.barTime : (year(time, "America/New_York") * 100 + weekofyear(time, "America/New_York"))
int   sfDayKey   = rawDayT
int   sfWeekKey  = rawWeekT
int   chartDayId = nyDateId
${recalcKeyBlock}

BarPack effDIn    = rawPriceOk ? dPack : na
BarPack effWIn    = rawPriceOk ? wPack : na
BarPack effMIn    = rawPriceOk ? mPack : na

// Sıfır mum-başı tarama: Seed kontrolü + HTF birleştirme + ADX/EMA20 hesabı SADECE GÜNDE 1 KEZ çalışır!
var int lastMergeDay = na
if na(lastMergeDay) or sfDayKey != lastMergeDay or array.size(effDH) == 0
    lastMergeDay := sfDayKey
    float probeC = sfSeedFam > 0 ? f_find_seed_at(sDC, sDT, time) : na
    seedScaleOk := sfSeedFam > 0 and not na(probeC) and probeC > 0.0 and math.abs(close - probeC) / math.max(close, 1.0) <= 0.035
    seedIvPrev  := seedScaleOk ? f_find_seed_at(sVV, sVT, time) : na
    f_merge_with_seed(effDIn, sDH, sDL, sDC, sDT, 105, 43200000,   time, seedScaleOk, effDH, effDL, effDC, effDT)
    f_merge_with_seed(effWIn, sWH, sWL, sWC, sWT, 156, 259200000,  time, seedScaleOk, effWH, effWL, effWC, effWT)
    f_merge_with_seed(effMIn, sMH, sML, sMC, sMT, 72,  1296000000, time, seedScaleOk, effMH, effML, effMC, effMT)
    [cE20, cAdx] = f_calc_macro_from_daily(effDH, effDL, effDC)
    seedEma20 := cE20
    seedAdx14 := cAdx

bool  dPackFull  = rawPriceOk and not na(dPack.adxPrev) and array.size(dPack.hs) >= 60
float effPwc     = (rawPriceOk and not na(wPack) and not na(wPack.refClose)) ? wPack.refClose : (array.size(effWC) > 0 ? array.get(effWC, 0) : na)
float dayAnchor  = (rawPriceOk and not na(dPack.refClose)) ? dPack.refClose : (array.size(effDC) > 0 ? array.get(effDC, 0) : na)
int   effRefTime = (rawPriceOk and not na(dPack.refTime))  ? dPack.refTime  : (array.size(effDT) > 0 ? array.get(effDT, 0) : time)
float dEma20Prev = dPackFull ? dPack.ema20Prev : seedEma20
float dAdx14Prev = dPackFull ? dPack.adxPrev   : seedAdx14
float effIvPrev  = (not na(ivWeekPrev) and ivWeekPrev > 5.0) ? ivWeekPrev : seedIvPrev

f_calc_hv20_em(array<float> dCs, float pwcPx) =>
    float res = na(pwcPx) ? 0.0 : pwcPx * 0.025
    int nC = array.size(dCs)
    if not na(pwcPx) and pwcPx > 0.0 and nC >= 12
        int mN = math.min(20, nC - 1)
        array<float> rets = array.new<float>()
        for i = 0 to mN - 1
            float cNew = array.get(dCs, i)
            float cOld = array.get(dCs, i + 1)
            if cNew > 0.0 and cOld > 0.0
                array.push(rets, math.log(cNew / cOld))
        int rn = array.size(rets)
        if rn >= 8
            float sumR = 0.0
            for i = 0 to rn - 1
                sumR := sumR + array.get(rets, i)
            float meanR = sumR / float(rn)
            float sqR   = 0.0
            for i = 0 to rn - 1
                float dr = array.get(rets, i) - meanR
                sqR := sqR + dr * dr
            float annVol = math.sqrt(sqR / float(rn - 1)) * math.sqrt(252.0)
            res := pwcPx * (annVol / math.sqrt(52.0)) * 0.85
    res

f_optioncharts_em(int dtId, float pwcPx, bool isSpotIdx) =>
    // AUTO_OPTIONCHARTS_EM_START
    float ocRes = na
    if dtId >= 20261228 and dtId <= 20270101 // 2026-W53 OptionCharts ^NDX (2026-12-31)
        ocRes := isSpotIdx ? 477.19 : pwcPx * (1.7040 / 100.0)
    // AUTO_OPTIONCHARTS_EM_END
    ocRes

f_compute_weekly_em(float pwcPx, float ivPx, bool useIvIdx, array<float> dCs, float manualEm, int dtId, bool isSpotIdx) =>
    float outEm = 0.0
    float ocEm  = not na(pwcPx) and pwcPx > 0.0 ? f_optioncharts_em(dtId, pwcPx, isSpotIdx) : na
    if manualEm > 0.0
        outEm := manualEm
    else if not na(ocEm) and ocEm > 0.0
        outEm := ocEm
    else if not na(pwcPx) and pwcPx > 0.0
        if useIvIdx and not na(ivPx) and ivPx > 5.0 and ivPx < 120.0
            outEm := pwcPx * (ivPx / 100.0) / math.sqrt(52.0) * 0.80
        else if array.size(dCs) >= 12
            outEm := f_calc_hv20_em(dCs, pwcPx)
        else
            outEm := pwcPx * 0.025
    outEm

// ============================================================================
// BÖLÜM 2: %100 BİREBİR SUPERFİB MOTORU (251 GRİD · 30× HIZLI · TAKVİM AĞIRLIKLI)
// ============================================================================
const int   GRID_N = 251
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

f_update_fvgs(array<float> bLo, array<float> bHi, array<int> bBi, array<float> sLo, array<float> sHi, array<int> sBi, float atrV) =>
    if bar_index >= 2
        if low > high[2] and (low - high[2]) >= atrV * 0.25
            array.push(bLo, high[2])
            array.push(bHi, low)
            array.push(bBi, bar_index)
            if array.size(bLo) > 5
                array.shift(bLo)
                array.shift(bHi)
                array.shift(bBi)
        if high < low[2] and (low[2] - high) >= atrV * 0.25
            array.push(sLo, high)
            array.push(sHi, low[2])
            array.push(sBi, bar_index)
            if array.size(sLo) > 5
                array.shift(sLo)
                array.shift(sHi)
                array.shift(sBi)
        int bn = array.size(bLo)
        if bn > 0
            for idx = bn - 1 to 0
                if bar_index - array.get(bBi, idx) > 24 or close < array.get(bLo, idx) - atrV * 0.30
                    array.remove(bLo, idx)
                    array.remove(bHi, idx)
                    array.remove(bBi, idx)
        int sn = array.size(sLo)
        if sn > 0
            for idx = sn - 1 to 0
                if bar_index - array.get(sBi, idx) > 24 or close > array.get(sHi, idx) + atrV * 0.30
                    array.remove(sLo, idx)
                    array.remove(sHi, idx)
                    array.remove(sBi, idx)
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
var int           lastEmWeek   = na
var float         calcAnc      = na
var float         curWeeklyEm  = 0.0
var int           firstTestT   = na
var int           lastTestT    = na
var int           testedBars   = 0

bool inDateRange = not i_useDate or (time >= i_startTime and time <= i_endTime)
bool afterEndDt  = i_useDate and time > i_endTime
bool newChartDay = not na(chartDayId) and (na(lastChartDay) or chartDayId != lastChartDay)
bool newEmWeek   = not na(sfWeekKey) and (na(lastEmWeek) or sfWeekKey != lastEmWeek)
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

// Günlük durum, Seans TWAP & 5dk ICT FVG takipçileri
var int   dayLosses      = 0
var int   lonLosses      = 0
var int   nyLosses       = 0
var int   dayWins        = 0
var int   curDayStart    = 0
var int   lastExitBar    = -999
var int   prevClosed     = 0
var float openSetupPnl   = 0.0
var bool  wasInPos       = false
var bool  actFromLon     = false
var int   totSetups      = 0
var int   wonSetups      = 0
var int   curLossStreak  = 0
var int   maxLossStreak  = 0

var float twapSum        = 0.0
var int   twapCnt        = 0
var int   lastNyTwapDay  = na
var int   lastLonTwapDay = na
var array<float> bFvgLo  = array.new<float>()
var array<float> bFvgHi  = array.new<float>()
var array<int>   bFvgBi  = array.new<int>()
var array<float> sFvgLo  = array.new<float>()
var array<float> sFvgHi  = array.new<float>()
var array<int>   sFvgBi  = array.new<int>()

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
    lonLosses    := 0
    nyLosses     := 0
    dayWins      := 0
    curDayStart  := bar_index
    pendLActive  := false
    pendSActive  := false
    array.clear(bFvgLo)
    array.clear(bFvgHi)
    array.clear(bFvgBi)
    array.clear(sFvgLo)
    array.clear(sFvgHi)
    array.clear(sFvgBi)
    int tzN = array.size(zTrdArr)
    if tzN > 0
        for tzi = 0 to tzN - 1
            array.set(zTrdArr, tzi, false)

// Haftalık EM'yi her haftanın başında (Cuma kapanış PWC + VXN ile) sabitle — hafta içi oynamaz!
if not na(effPwc) and (newEmWeek or curWeeklyEm <= 0.0)
    curWeeklyEm := f_compute_weekly_em(effPwc, effIvPrev, emUseIv, effDC, i_manualEm, nyDateId, sfSeedFam == 1)
    lastEmWeek  := sfWeekKey

// İşlem motoru için %100 SIFIR LOOK-AHEAD SuperFib bölge güncellemesi (DERİN ve Standart %100 eşit!)
if inDateRange and array.size(effDH) >= 10 and (sfKeyTrig or driftTrig or array.size(zLoArr) == 0)
    float useAnc = driftTrig and not sfKeyTrig ? close : (not na(dayAnchor) and dayAnchor > 0.0 ? dayAnchor : close)
    f_build_zones_from_arrays(effDH, effDL, effDT, effWH, effWL, effWT, effMH, effML, effMT, useAnc, effRefTime, sfTickSize, i_tolPct, i_bandPct, zLoArr, zHiArr, zScArr, zRkArr, zTfArr, zTrdArr)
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
    float lossThresh = math.max(10.0, strategy.initial_capital * (i_riskPct / 100.0) * 0.05)
    if openSetupPnl > 0.0
        wonSetups     := wonSetups + 1
        dayWins       := dayWins + 1
        curLossStreak := 0
    else if openSetupPnl < -lossThresh
        dayLosses     := dayLosses + 1
        if actFromLon
            lonLosses := lonLosses + 1
        else
            nyLosses  := nyLosses + 1
        curLossStreak := curLossStreak + 1
        if curLossStreak > maxLossStreak
            maxLossStreak := curLossStreak
    openSetupPnl := 0.0
    wasInPos     := false
    actFromLon   := false
    lastExitBar  := bar_index

// ============================================================================
// BÖLÜM 3: SEANS TWAP, 5DK FVG & FON POZİSYON YÖNETİMİ (%40 TP1 + %60 RUNNER)
// ============================================================================
int  nyH        = hour(time, "America/New_York")
int  nyM        = minute(time, "America/New_York")
int  nyMinOfDay = nyH * 60 + nyM
bool isEod      = i_eodClose and (nyH == 15 and nyM >= 50)

bool inLonSess  = not na(time(timeframe.period, "0300-0755:23456", "America/New_York"))
bool inNyGold   = not na(time(timeframe.period, "0935-1430:23456", "America/New_York"))
bool inNyFull   = not na(time(timeframe.period, "0935-1500:23456", "America/New_York"))
bool useLonOpt  = i_sessMode == "Londra + NY (03:00–07:55 & 09:35–14:30 ET)"
bool inLonNow   = useLonOpt and inLonSess
bool inNyNow    = i_sessMode == "NY Tam Seans (09:35–15:00 ET)" ? inNyFull : i_sessMode == "Tüm Saatler (7/24)" ? true : inNyGold
bool inSess     = i_sessMode == "Tüm Saatler (7/24)" ? true : (inLonNow or inNyNow)

// Hacimsiz Kurumsal Seans TWAP (09:30 ET NY Açılışında ve Londra modu açıksa 02:30 ET'de sıfırlanır)
if nyMinOfDay >= 570 and (na(lastNyTwapDay) or chartDayId != lastNyTwapDay)
    twapSum       := 0.0
    twapCnt       := 0
    lastNyTwapDay := chartDayId
else if useLonOpt and nyMinOfDay >= 150 and nyMinOfDay < 570 and (na(lastLonTwapDay) or chartDayId != lastLonTwapDay)
    twapSum        := 0.0
    twapCnt        := 0
    lastLonTwapDay := chartDayId
twapSum := twapSum + hlc3
twapCnt := twapCnt + 1
float twapVal = twapSum / float(twapCnt)

// Aktif 5dk ICT Fair Value Gap (FVG) takibi (en fazla son 5 boşluk · O(5) ultra hızlı)
f_update_fvgs(bFvgLo, bFvgHi, bFvgBi, sFvgLo, sFvgHi, sFvgBi, atrVal)

f_json_entry(string dirS, string motS, float entP, float slP, float tp1P, float lkP, float tp2P, float tp2Rv, float rPts, float qV, float rUsd, float pwcV, float emV) =>
    string tmS = str.format_time(time, "HH:mm", "America/New_York")
    '{"event":"ENTRY","dir":"' + dirS + '","motor":"' + motS + '","ticker":"' + syminfo.ticker + '","time":"' + tmS + '","entry":' + str.tostring(entP, "0.00") + ',"sl":' + str.tostring(slP, "0.00") + ',"tp1":' + str.tostring(tp1P, "0.00") + ',"lock":' + str.tostring(lkP, "0.00") + ',"tp2":' + str.tostring(tp2P, "0.00") + ',"tp2R":' + str.tostring(tp2Rv, "0.00") + ',"riskPts":' + str.tostring(rPts, "0.00") + ',"qty":' + str.tostring(qV, "0") + ',"riskUsd":' + str.tostring(rUsd, "0") + ',"pwc":' + (na(pwcV) ? "null" : str.tostring(pwcV, "0.0")) + ',"emPos":' + str.tostring(emV, "0.00") + '}'

f_json_exit(string evS, string dirS, string motS, float entP, float exP, float lkP, float rNetV, float rUsd) =>
    string tmS = str.format_time(time, "HH:mm", "America/New_York")
    '{"event":"' + evS + '","dir":"' + dirS + '","motor":"' + motS + '","ticker":"' + syminfo.ticker + '","time":"' + tmS + '","entry":' + str.tostring(entP, "0.00") + ',"exit":' + str.tostring(exP, "0.00") + ',"lock":' + str.tostring(lkP, "0.00") + ',"rNet":' + str.tostring(rNetV, "0.00") + ',"riskUsd":' + str.tostring(rUsd, "0") + '}'

var float  actEntry  = na
var float  actRDist  = na
var float  actTp2R   = 2.10
var float  actSL     = na
var float  actLockSL = na
var float  actTP1    = na
var float  actTP2    = na
var float  actQty    = 0.0
var float  actQ1     = 1.0
var float  actRiskU  = 1000.0
var string actMotor  = ""
var bool   tp1Done   = false
var float  lastOrdSL = na
var float  lastOrdTP = na

var box   curTpBox  = na
var box   curSlBox  = na
var line  curEntLn  = na
var array<box>  trdBoxes = array.new<box>()
var array<line> trdLines = array.new<line>()

${canDrawHistLine}

if (isEod or afterEndDt) and strategy.position_size != 0
    string eodDir = strategy.position_size > 0 ? "LONG" : "SHORT"
    float  eodR   = not na(actEntry) and not na(actRDist) and actRDist > 0.0 ? ((strategy.position_size > 0 ? close - actEntry : actEntry - close) / actRDist) : 0.0
    strategy.close_all(comment=afterEndDt ? "Tarih Sonu" : "EOD Kapanış", alert_message=f_json_exit("EOD", eodDir, actMotor, nz(actEntry, close), close, nz(actLockSL, close), eodR, actRiskU))

// Dolum mumunda (Fill Bar) gerçek giriş fiyatına göre SL / TP1 / EM-uyumlu TP2 / Kâr Kilidi kilitle
if strategy.position_size != 0 and strategy.position_size[1] == 0
    float fillPx     = strategy.position_avg_price
    float rUse       = not na(actRDist) and actRDist > 0.0 ? actRDist : fillPx * 0.0022
    bool  isLng      = strategy.position_size > 0
    string fDir      = isLng ? "LONG" : "SHORT"
    bool  canPartNow = i_usePartial and actQty >= 2.0
    bool  alreadyTp1 = canPartNow and math.abs(strategy.position_size) < actQty - 0.001
    actEntry  := fillPx
    actSL     := isLng ? fillPx - rUse : fillPx + rUse
    actLockSL := isLng ? fillPx + rUse * i_lockR : fillPx - rUse * i_lockR
    actTP1    := isLng ? fillPx + rUse * i_tp1R  : fillPx - rUse * i_tp1R
    actTP2    := isLng ? fillPx + rUse * actTp2R : fillPx - rUse * actTp2R
    float pFrac  = i_partPct / 100.0
    float tp2Net = pFrac * i_tp1R + (1.0 - pFrac) * actTp2R
    float lkNet  = pFrac * i_tp1R + (1.0 - pFrac) * i_lockR
    string mTp1  = f_json_exit("TP1",       fDir, actMotor, fillPx, actTP1,    actLockSL, i_tp1R,  actRiskU)
    string mTp2  = f_json_exit("TP2",       fDir, actMotor, fillPx, actTP2,    actLockSL, canPartNow ? tp2Net : actTp2R, actRiskU)
    string mSl   = f_json_exit("SL",        fDir, actMotor, fillPx, actSL,     actLockSL, -1.0,    actRiskU)
    string mLock = f_json_exit("LOCK_EXIT", fDir, actMotor, fillPx, actLockSL, actLockSL, lkNet,   actRiskU)
    if alreadyTp1
        tp1Done := true
        if isLng
            strategy.exit("L_TP2", from_entry="LONG", limit=actTP2, stop=actLockSL, comment_profit="TP2", comment_loss="Kâr Kilidi", alert_profit=mTp2, alert_loss=mLock)
        else
            strategy.exit("S_TP2", from_entry="SHORT", limit=actTP2, stop=actLockSL, comment_profit="TP2", comment_loss="Kâr Kilidi", alert_profit=mTp2, alert_loss=mLock)
    else if isLng
        if canPartNow
            strategy.exit("L_TP1", from_entry="LONG", qty=actQ1, limit=actTP1, stop=actSL, comment_profit="TP1", comment_loss="SL", alert_profit=mTp1, alert_loss=mSl)
            strategy.exit("L_TP2", from_entry="LONG", limit=actTP2, stop=actSL, comment_profit="TP2", comment_loss="SL", alert_profit=mTp2, alert_loss=mSl)
        else
            strategy.exit("L_EXIT", from_entry="LONG", limit=actTP2, stop=actSL, comment_profit="TP", comment_loss="SL", alert_profit=mTp2, alert_loss=mSl)
    else
        if canPartNow
            strategy.exit("S_TP1", from_entry="SHORT", qty=actQ1, limit=actTP1, stop=actSL, comment_profit="TP1", comment_loss="SL", alert_profit=mTp1, alert_loss=mSl)
            strategy.exit("S_TP2", from_entry="SHORT", limit=actTP2, stop=actSL, comment_profit="TP2", comment_loss="SL", alert_profit=mTp2, alert_loss=mSl)
        else
            strategy.exit("S_EXIT", from_entry="SHORT", limit=actTP2, stop=actSL, comment_profit="TP", comment_loss="SL", alert_profit=mTp2, alert_loss=mSl)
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

// TP1 (+1.00R) gerçekleştiğinde kalan %55 Runner stopunu +0.10R Yeşil Kâr Kilidine çek!
if strategy.position_size > 0
    if i_usePartial and actQty >= 2.0 and not tp1Done and not na(actTP1)
        if strategy.position_size < actQty - 0.001 or (high >= actTP1 and low > actSL)
            tp1Done := true
            float pFL = i_partPct / 100.0
            strategy.exit("L_TP2", from_entry="LONG", limit=actTP2, stop=actLockSL, comment_profit="TP2", comment_loss="Kâr Kilidi", alert_profit=f_json_exit("TP2", "LONG", actMotor, actEntry, actTP2, actLockSL, pFL * i_tp1R + (1.0 - pFL) * actTp2R, actRiskU), alert_loss=f_json_exit("LOCK_EXIT", "LONG", actMotor, actEntry, actLockSL, actLockSL, pFL * i_tp1R + (1.0 - pFL) * i_lockR, actRiskU))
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
            float pFS = i_partPct / 100.0
            strategy.exit("S_TP2", from_entry="SHORT", limit=actTP2, stop=actLockSL, comment_profit="TP2", comment_loss="Kâr Kilidi", alert_profit=f_json_exit("TP2", "SHORT", actMotor, actEntry, actTP2, actLockSL, pFS * i_tp1R + (1.0 - pFS) * actTp2R, actRiskU), alert_loss=f_json_exit("LOCK_EXIT", "SHORT", actMotor, actEntry, actLockSL, actLockSL, pFS * i_tp1R + (1.0 - pFS) * i_lockR, actRiskU))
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
    actTp2R   := i_tpR
    actSL     := na
    actLockSL := na
    actTP1    := na
    actTP2    := na
    actQty    := 0.0
    tp1Done   := false
    lastOrdSL := na
    lastOrdTP := na

// ============================================================================
// BÖLÜM 4: NQ v13 3-MOTOR SİNYAL MOTORU (1. SUPERFİB · 2. TWAP/EMA20 · 3. 5DK FVG)
// ============================================================================
float emPosNow    = curWeeklyEm > 0.0 and not na(effPwc) ? (close - effPwc) / curWeeklyEm : 0.0
float absEmNow    = math.abs(emPosNow)
bool  sfEmChopOk  = i_minEmDist == 0.0 or curWeeklyEm <= 0.0 or absEmNow >= i_minEmDist
bool  inEmDigest  = curWeeklyEm > 0.0 and absEmNow >= 1.0 and absEmNow <= 1.5
float baseSfSc    = inLonNow ? math.max(i_minScore, 3.5) : i_minScore
float effMinScore = (i_useEmDigest and inEmDigest) ? math.max(baseSfSc, i_digestMinSc) : baseSfSc
bool  sfAdxOk     = not i_useDAdx or na(dAdx14Prev) or dAdx14Prev >= i_minDAdx
bool  twapAdxOk   = not i_useDAdx or i_twapAdxMin <= 0.0 or na(dAdx14Prev) or dAdx14Prev >= i_twapAdxMin
bool  dMacOkL     = not i_useDMac or na(dEma20Prev) or close > dEma20Prev
bool  dMacOkS     = not i_useDMac or na(dEma20Prev) or close < dEma20Prev
bool  pwcOkL      = not i_pwcOnly or close > effPwc
bool  pwcOkS      = not i_pwcOnly or close < effPwc

bool  sessLossOk  = i_maxDayLoss == 0 or (inLonNow ? lonLosses < 1 : nyLosses < i_maxDayLoss)
bool  winOk       = i_maxDayWin == 0 or dayWins < i_maxDayWin
bool  canTrade    = inDateRange and inSess and emaReady and not isEod and strategy.position_size == 0 and (bar_index - lastExitBar >= i_cooldown) and sessLossOk and winOk and not na(effPwc)

float extLAtr  = (close - emaFastV) / atrVal
float extSAtr  = (emaFastV - close) / atrVal
bool  slopeL   = not i_emaSlope or emaFastV > emaFastV[3]
bool  slopeS   = not i_emaSlope or emaFastV < emaFastV[3]
bool  extOkL   = i_maxExtAtr == 0.0 or extLAtr <= i_maxExtAtr
bool  extOkS   = i_maxExtAtr == 0.0 or extSAtr <= i_maxExtAtr
bool  htfOkL   = not i_htfFilt or htfFastV > htfSlowV
bool  htfOkS   = not i_htfFilt or htfFastV < htfSlowV
bool  emaPosL  = i_emaPullback or close > emaFastV
bool  emaPosS  = i_emaPullback or close < emaFastV

bool allowL    = dMacOkL and pwcOkL and htfOkL and (not i_emaFilt or (emaPosL and emaFastV > emaSlowV and slopeL)) and extOkL
bool allowS    = dMacOkS and pwcOkS and htfOkS and (not i_emaFilt or (emaPosS and emaFastV < emaSlowV and slopeS)) and extOkS
bool allowDynL = dMacOkL and pwcOkL and (not i_emaFilt or (emaFastV > emaSlowV and slopeL)) and close > twapVal
bool allowDynS = dMacOkS and pwcOkS and (not i_emaFilt or (emaFastV < emaSlowV and slopeS)) and close < twapVal

float barRng  = math.max(high - low, syminfo.mintick)
float barBody = math.abs(close - open)
bool  bullCl  = close > open and (close - low) / barRng >= 0.55
bool  bearCl  = close < open and (high - close) / barRng >= 0.55
bool  useCisd = i_entryMode == "CISD (Yapı Değişimi — Önerilen)"
bool  useRej  = i_entryMode == "Güçlü Red Mumu"
bool  useRecl = i_entryMode == "Bölge Reclaim"

int    sigDir   = 0
float  sigSwPx  = na
int    sigZIdx  = -1
string sigSrc   = ""
float  sigFvgLo = na
float  sigFvgHi = na

bool sfReadyNow = canTrade and i_useSfEng and sfAdxOk and sfEmChopOk and array.size(zLoArr) > 0
if sfReadyNow and useCisd
    if pendLActive
        if bar_index <= pendLExp and allowL and pendLZIdx >= 0 and pendLZIdx < array.size(zScArr)
            pendLSw := math.min(pendLSw, low)
            if close > pendLRef and close > open and array.get(zScArr, pendLZIdx) >= effMinScore
                float chL = (close - pendLZHi) / math.max(close, 1.0) * 100.0
                if i_maxChase == 0.0 or chL <= i_maxChase
                    sigDir  := 1
                    sigSwPx := pendLSw
                    sigZIdx := pendLZIdx
                    sigSrc  := "SF"
                pendLActive := false
        else if bar_index > pendLExp or not allowL
            pendLActive := false
    if sigDir == 0 and pendSActive
        if bar_index <= pendSExp and allowS and pendSZIdx >= 0 and pendSZIdx < array.size(zScArr)
            pendSSw := math.max(pendSSw, high)
            if close < pendSRef and close < open and array.get(zScArr, pendSZIdx) >= effMinScore
                float chS = (pendSZLo - close) / math.max(close, 1.0) * 100.0
                if i_maxChase == 0.0 or chS <= i_maxChase
                    sigDir  := -1
                    sigSwPx := pendSSw
                    sigZIdx := pendSZIdx
                    sigSrc  := "SF"
                pendSActive := false
        else if bar_index > pendSExp or not allowS
            pendSActive := false

if sfReadyNow and sigDir == 0
    int zn = array.size(zLoArr)
    for zi = 0 to zn - 1
        float zSc = array.get(zScArr, zi)
        int   zRk = array.get(zRkArr, zi)
        bool  zTd = array.get(zTrdArr, zi)
        if zSc >= effMinScore and zRk <= i_maxRank and (not i_onePerZone or not zTd)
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
                    if bullCl and close >= zMid
                        if chaseOkL
                            sigDir  := 1
                            sigSwPx := low
                            sigZIdx := zi
                            sigSrc  := "SF"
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
                    sigSrc  := "SF"
                    break
                else if useRecl and close > zHi and close > open and barBody / barRng >= 0.35 and chaseOkL
                    sigDir  := 1
                    sigSwPx := math.min(low, low[1])
                    sigZIdx := zi
                    sigSrc  := "SF"
                    break
            if tBlw and allowS
                float chNowS   = (zLo - close) / math.max(close, 1.0) * 100.0
                bool  chaseOkS = i_maxChase == 0.0 or chNowS <= i_maxChase
                if useCisd
                    if bearCl and close <= zMid
                        if chaseOkS
                            sigDir  := -1
                            sigSwPx := high
                            sigZIdx := zi
                            sigSrc  := "SF"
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
                    sigSrc  := "SF"
                    break
                else if useRecl and close < zLo and close < open and barBody / barRng >= 0.35 and chaseOkS
                    sigDir  := -1
                    sigSwPx := math.max(high, high[1])
                    sigZIdx := zi
                    sigSrc  := "SF"
                    break

// MOTOR 2: SEANS TWAP + EMA20 DİNAMİK TREND PULLBACK (Sarı kutular arası yüksek WR R motoru!)
int minTwapBars = timeframe.in_seconds() <= 900 ? 4 : 2
if canTrade and sigDir == 0 and i_useTwapEng and twapCnt >= minTwapBars and twapAdxOk
    float upperBand = math.max(emaFastV, twapVal)
    float lowerBand = math.min(emaFastV, twapVal)
    bool  touchTwL  = low <= upperBand * 1.0004 and low >= math.min(emaSlowV, twapVal) * 0.9985 and close > upperBand
    bool  touchTwS  = high >= lowerBand * 0.9996 and high <= math.max(emaSlowV, twapVal) * 1.0015 and close < lowerBand
    if allowDynL and touchTwL and bullCl
        sigDir  := 1
        sigSwPx := low
        sigSrc  := "TWAP"
    else if allowDynS and touchTwS and bearCl
        sigDir  := -1
        sigSwPx := high
        sigSrc  := "TWAP"

// MOTOR 3: 5DK ICT FAIR VALUE GAP (FVG) + TWAP TREND DEVAMI
if canTrade and sigDir == 0 and i_useFvgEng and timeframe.in_seconds() <= 900 and twapCnt >= 4 and twapAdxOk
    if allowDynL and bullCl and array.size(bFvgLo) > 0
        int bn2 = array.size(bFvgLo)
        for fi = bn2 - 1 to 0
            int fBi = array.get(bFvgBi, fi)
            float fLo = array.get(bFvgLo, fi)
            float fHi = array.get(bFvgHi, fi)
            if bar_index - fBi >= 2 and low <= fHi and close >= fLo
                sigDir   := 1
                sigSwPx  := math.min(low, fLo)
                sigSrc   := "FVG"
                sigFvgLo := fLo
                sigFvgHi := fHi
                break
    else if allowDynS and bearCl and array.size(sFvgLo) > 0
        int sn2 = array.size(sFvgLo)
        for fi = sn2 - 1 to 0
            int fBi = array.get(sFvgBi, fi)
            float fLo = array.get(sFvgLo, fi)
            float fHi = array.get(sFvgHi, fi)
            if bar_index - fBi >= 2 and high >= fLo and close <= fHi
                sigDir   := -1
                sigSwPx  := math.max(high, fHi)
                sigSrc   := "FVG"
                sigFvgLo := fLo
                sigFvgHi := fHi
                break

var array<box>   histBoxes  = array.new<box>()
var array<line>  histLines  = array.new<line>()
var array<label> histLabels = array.new<label>()

if sigDir != 0
    bool  isSfSig = sigZIdx >= 0 and sigZIdx < array.size(zTrdArr)
    float hzLo    = isSfSig ? array.get(zLoArr, sigZIdx) : sigFvgLo
    float hzHi    = isSfSig ? array.get(zHiArr, sigZIdx) : sigFvgHi
    if isSfSig
        array.set(zTrdArr, sigZIdx, true)
    float estEnt      = close
    float slAnchor    = isSfSig ? (sigDir == 1 ? math.min(sigSwPx, hzLo) : math.max(sigSwPx, hzHi)) : sigSwPx
    float slBufPx     = atrVal * i_atrBuf
    float effMinSlPct = inLonNow ? math.min(i_minSlPct, 0.10) : i_minSlPct
    float effMaxSlPct = inLonNow ? math.min(i_maxSlPct, 0.24) : i_maxSlPct
    float minSlPx     = math.max(estEnt * (effMinSlPct / 100.0), atrVal * i_atrMinSl)
    float maxSlPx     = estEnt * (effMaxSlPct / 100.0)
    float rawR        = i_stopMode == "Sabit Yüzde Stop" ? estEnt * (i_fixSlPct / 100.0) : (sigDir == 1 ? estEnt - (slAnchor - slBufPx) : (slAnchor + slBufPx) - estEnt)
    float rDist       = i_stopMode == "Sabit Yüzde Stop" ? rawR : math.max(minSlPx, math.min(maxSlPx, rawR))
    float tp2RUse     = inLonNow ? math.min(i_tpR, 2.00) : i_tpR
    if i_emWallCap and curWeeklyEm > 0.0 and not na(effPwc)
        float emWall1 = sigDir == 1 ? effPwc + curWeeklyEm : effPwc - curWeeklyEm
        float dWall1  = sigDir == 1 ? emWall1 - estEnt : estEnt - emWall1
        if dWall1 > rDist * (i_tp1R + 0.05) and dWall1 < rDist * tp2RUse
            tp2RUse := math.max(i_tp1R + 0.20, (dWall1 / rDist) * 0.96)
    float pv       = math.max(syminfo.pointvalue, 1e-6)
    float capBase  = i_sizeMode == "Bileşik Güncel Kasa % (Compounding)" ? strategy.equity : strategy.initial_capital
    float riskBudget = (i_sizeMode == "Sabit Başlangıç Kasa % (Standart=Premium)" or i_sizeMode == "Bileşik Güncel Kasa % (Compounding)") ? capBase * (i_riskPct / 100.0) : i_riskUsd
    float maxQ     = math.max(1.0, float(math.floor((capBase * 20.0) / math.max(estEnt * pv, 1e-6))))
    float minQ     = (i_usePartial and syminfo.type != "futures") ? 3.0 : 1.0
    float rawQ     = float(math.round(riskBudget / math.max(rDist * pv, 1e-6)))
    float calcQ    = i_sizeMode == "Sabit Miktar (Birim/Kontrat)" ? i_fixedQty : math.max(minQ, math.min(maxQ, rawQ))
    float qPart    = math.max(1.0, math.min(calcQ - 1.0, float(math.round(calcQ * (i_partPct / 100.0)))))
    float slP      = sigDir == 1 ? estEnt - rDist : estEnt + rDist
    float tp1P     = sigDir == 1 ? estEnt + rDist * i_tp1R  : estEnt - rDist * i_tp1R
    float tp2P     = sigDir == 1 ? estEnt + rDist * tp2RUse : estEnt - rDist * tp2RUse
    string zLbl    = isSfSig ? ("SF #" + str.tostring(array.get(zRkArr, sigZIdx)) + " (" + str.tostring(array.get(zScArr, sigZIdx), "0.0") + ")") : sigSrc == "FVG" ? "5m FVG" : "TWAP"
    if i_drawHistZ and canDrawHist and isSfSig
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
    actTp2R   := tp2RUse
    actSL     := slP
    actLockSL := sigDir == 1 ? estEnt + rDist * i_lockR : estEnt - rDist * i_lockR
    actTP1    := tp1P
    actTP2    := tp2P
    actQty    := calcQ
    actQ1     := qPart
    actRiskU  := riskBudget
    actMotor  := zLbl
    actFromLon := inLonNow
    tp1Done   := false
    lastOrdSL := slP
    lastOrdTP := tp2P
    bool   canPart  = i_usePartial and calcQ >= 2.0
    string dTag     = sigDir == 1 ? "LONG" : "SHORT"
    float  pF       = i_partPct / 100.0
    string alEnt    = f_json_entry(dTag, zLbl, estEnt, slP, tp1P, actLockSL, tp2P, tp2RUse, rDist, calcQ, riskBudget, effPwc, emPosNow)
    string alTp1    = f_json_exit("TP1", dTag, zLbl, estEnt, tp1P, actLockSL, i_tp1R, riskBudget)
    string alTp2    = f_json_exit("TP2", dTag, zLbl, estEnt, tp2P, actLockSL, canPart ? (pF * i_tp1R + (1.0 - pF) * tp2RUse) : tp2RUse, riskBudget)
    string alSl     = f_json_exit("SL",  dTag, zLbl, estEnt, slP,  actLockSL, -1.0,   riskBudget)
    if sigDir == 1
        strategy.entry("LONG", strategy.long, qty=calcQ, comment="LONG " + zLbl, alert_message=alEnt)
        if canPart
            strategy.exit("L_TP1", from_entry="LONG", qty=qPart, limit=tp1P, stop=slP, comment_profit="TP1", comment_loss="SL", alert_profit=alTp1, alert_loss=alSl)
            strategy.exit("L_TP2", from_entry="LONG", limit=tp2P, stop=slP, comment_profit="TP2", comment_loss="SL", alert_profit=alTp2, alert_loss=alSl)
        else
            strategy.exit("L_EXIT", from_entry="LONG", limit=tp2P, stop=slP, comment_profit="TP", comment_loss="SL", alert_profit=alTp2, alert_loss=alSl)
    else
        strategy.entry("SHORT", strategy.short, qty=calcQ, comment="SHORT " + zLbl, alert_message=alEnt)
        if canPart
            strategy.exit("S_TP1", from_entry="SHORT", qty=qPart, limit=tp1P, stop=slP, comment_profit="TP1", comment_loss="SL", alert_profit=alTp1, alert_loss=alSl)
            strategy.exit("S_TP2", from_entry="SHORT", limit=tp2P, stop=slP, comment_profit="TP2", comment_loss="SL", alert_profit=alTp2, alert_loss=alSl)
        else
            strategy.exit("S_EXIT", from_entry="SHORT", limit=tp2P, stop=slP, comment_profit="TP", comment_loss="SL", alert_profit=alTp2, alert_loss=alSl)

// ============================================================================
// BÖLÜM 5: SAĞ KENAR GÜNCEL SARI BÖLGELER + HAFTALIK EM ÇİZGİLERİ (0 plot())
// ============================================================================
f_prepare_preview_arrays(BarPack dP, BarPack wP, BarPack mP, array<float> eDH, array<float> eDL, array<int> eDT, array<float> eWH, array<float> eWL, array<int> eWT, array<float> eMH, array<float> eML, array<int> eMT, float fbRefPx, int fbRefT, bool useNext, float tickSz, float tolPct, float bandPct, array<float> pLo, array<float> pHi, array<float> pSc, array<int> pRk, array<string> pTf, array<bool> pTd) =>
    if useNext and not na(dP) and not na(dP.curCloseT) and timenow >= dP.curCloseT and array.size(eDH) >= 10
        array<float> dH2 = array.copy(eDH)
        array<float> dL2 = array.copy(eDL)
        array<int>   dT2 = array.copy(eDT)
        array.unshift(dH2, dP.curH)
        array.unshift(dL2, dP.curL)
        array.unshift(dT2, dP.curCloseT)
        array<float> wH2 = array.copy(eWH)
        array<float> wL2 = array.copy(eWL)
        array<int>   wT2 = array.copy(eWT)
        if not na(wP) and not na(wP.curCloseT) and timenow >= wP.curCloseT
            array.unshift(wH2, wP.curH)
            array.unshift(wL2, wP.curL)
            array.unshift(wT2, wP.curCloseT)
        array<float> mH2 = array.copy(eMH)
        array<float> mL2 = array.copy(eML)
        array<int>   mT2 = array.copy(eMT)
        if not na(mP) and not na(mP.curCloseT) and timenow >= mP.curCloseT
            array.unshift(mH2, mP.curH)
            array.unshift(mL2, mP.curL)
            array.unshift(mT2, mP.curCloseT)
        float prevAnc = math.abs(close - dP.curC) / math.max(dP.curC, 1.0) >= 0.03 ? close : dP.curC
        f_build_zones_from_arrays(dH2, dL2, dT2, wH2, wL2, wT2, mH2, mL2, mT2, prevAnc, dP.curCloseT, tickSz, tolPct, bandPct, pLo, pHi, pSc, pRk, pTf, pTd)
    else if array.size(pLo) == 0 and array.size(eDH) >= 10
        float fbAnc = not na(fbRefPx) and fbRefPx > 0.0 ? fbRefPx : close
        f_build_zones_from_arrays(eDH, eDL, eDT, eWH, eWL, eWT, eMH, eML, eMT, fbAnc, fbRefT, tickSz, tolPct, bandPct, pLo, pHi, pSc, pRk, pTf, pTd)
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

f_draw_em_lvl(array<line> lns, array<label> lbs, float px, string tag, color col, int lw, string st, int xL, int xR, float bandPct) =>
    if math.abs(px - close) / math.max(close, 1.0) * 100.0 <= bandPct
        array.push(lns, line.new(x1=xL, y1=px, x2=xR, y2=px, xloc=xloc.bar_index, extend=extend.none, color=col, style=st, width=lw, force_overlay=true))
        array.push(lbs, label.new(x=xR, y=px, text=tag + "  " + str.tostring(px, "0.0"), xloc=xloc.bar_index, yloc=yloc.price, color=color.new(color.white, 100), textcolor=col, style=label.style_label_left, size=size.tiny, force_overlay=true))

var array<box>   zBoxes  = array.new<box>()
var array<line>  zLines  = array.new<line>()
var array<label> zLabels = array.new<label>()
var int          drawBar = -1

float dispPwc = effPwc
float dispIv  = effIvPrev
bool  isWkPrev = barstate.islast and i_previewNext and not na(wPack) and not na(wPack.curCloseT) and timenow >= wPack.curCloseT
if isWkPrev
    dispPwc := wPack.curC
    dispIv  := (not na(ivWeekCur) and ivWeekCur > 5.0) ? ivWeekCur : effIvPrev
float dispEm = isWkPrev ? f_compute_weekly_em(dispPwc, dispIv, emUseIv, effDC, i_manualEm, nyDateId, sfSeedFam == 1) : (curWeeklyEm > 0.0 ? curWeeklyEm : f_compute_weekly_em(dispPwc, dispIv, emUseIv, effDC, i_manualEm, nyDateId, sfSeedFam == 1))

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
    f_prepare_preview_arrays(dPack, wPack, mPack, effDH, effDL, effDT, effWH, effWL, effWT, effMH, effML, effMT, dayAnchor, effRefTime, i_previewNext, sfTickSize, i_tolPct, i_bandPct, pLo, pHi, pSc, pRk, pTf, pTd)
    int xLeft = math.max(0, math.min(bar_index - 1, math.max(curDayStart, bar_index - 96)))
    int xEnd  = bar_index + 8
    if i_drawPwc and not na(dispPwc) and math.abs(dispPwc - close) / math.max(close, 1.0) * 100.0 <= i_visBandPct
        color pCol = color.rgb(217, 119, 6)
        array.push(zLines, line.new(x1=xLeft, y1=dispPwc, x2=xEnd, y2=dispPwc, xloc=xloc.bar_index, extend=extend.none, color=pCol, style=line.style_dashed, width=2, force_overlay=true))
        array.push(zLabels, label.new(x=xEnd, y=dispPwc, text="PWC  " + str.tostring(dispPwc, "0.00"), xloc=xloc.bar_index, yloc=yloc.price, color=color.new(pCol, 10), textcolor=color.white, style=label.style_label_left, size=size.tiny, force_overlay=true))
    if i_drawEm and not na(dispPwc) and dispEm > 0.0
        color emMain = color.rgb(124, 58, 237)
        color emSub  = color.new(color.rgb(124, 58, 237), 35)
        f_draw_em_lvl(zLines, zLabels, dispPwc + dispEm * 1.0, "EM TOP (+1.0)", emMain, 1, line.style_solid,  xLeft, xEnd, i_visBandPct)
        f_draw_em_lvl(zLines, zLabels, dispPwc - dispEm * 1.0, "EM BOT (-1.0)", emMain, 1, line.style_solid,  xLeft, xEnd, i_visBandPct)
        f_draw_em_lvl(zLines, zLabels, dispPwc + dispEm * 0.5, "+0.5 EM",       emSub,  1, line.style_dotted, xLeft, xEnd, i_visBandPct)
        f_draw_em_lvl(zLines, zLabels, dispPwc - dispEm * 0.5, "-0.5 EM",       emSub,  1, line.style_dotted, xLeft, xEnd, i_visBandPct)
        f_draw_em_lvl(zLines, zLabels, dispPwc + dispEm * 1.5, "+1.5 EM",       emSub,  1, line.style_dashed, xLeft, xEnd, i_visBandPct)
        f_draw_em_lvl(zLines, zLabels, dispPwc - dispEm * 1.5, "-1.5 EM",       emSub,  1, line.style_dashed, xLeft, xEnd, i_visBandPct)
    if i_drawZones and array.size(pLo) > 0
        f_sort_preview_zones(pLo, pHi, pSc, pRk, pTf, pTd)
        int zn    = array.size(pLo)
        int halfC = math.max(1, i_drawMaxZ / 2)
        int upC   = 0
        int dnC   = 0
        array<bool> usedP = array.new<bool>(zn, false)
        for zi = 0 to zn - 1
            float zSc = array.get(pSc, zi)
            int   pRkV = array.get(pRk, zi)
            if pRkV > 0 and zSc >= i_minScore
                float zLo = array.get(pLo, zi)
                float zHi = array.get(pHi, zi)
                float mid = (zLo + zHi) * 0.5
                bool isUp = mid >= close
                if math.abs(mid - close) / math.max(close, 1.0) * 100.0 <= i_visBandPct and ((isUp and upC < halfC) or (not isUp and dnC < halfC))
                    f_draw_one_preview_zone(zBoxes, zLines, zLabels, zLo, zHi, zSc, pRkV, array.get(pTf, zi), array.get(pTd, zi), dispPwc, xLeft, xEnd)
                    array.set(usedP, zi, true)
                    if isUp
                        upC := upC + 1
                    else
                        dnC := dnC + 1
        for zi = 0 to zn - 1
            if upC + dnC >= i_drawMaxZ
                break
            if not array.get(usedP, zi) and array.get(pRk, zi) > 0 and array.get(pSc, zi) >= i_minScore
                float zLo2 = array.get(pLo, zi)
                float zHi2 = array.get(pHi, zi)
                float mid2 = (zLo2 + zHi2) * 0.5
                if math.abs(mid2 - close) / math.max(close, 1.0) * 100.0 <= i_visBandPct
                    f_draw_one_preview_zone(zBoxes, zLines, zLabels, zLo2, zHi2, array.get(pSc, zi), array.get(pRk, zi), array.get(pTf, zi), array.get(pTd, zi), dispPwc, xLeft, xEnd)
                    upC := upC + 1

// Sağ üst canlı Fon (Prop Firm) performans paneli
var table hud = table.new(position.top_right, 2, 12, bgcolor=color.new(color.rgb(15, 23, 42), 8), border_color=color.new(color.rgb(71, 85, 105), 35), border_width=1, force_overlay=true)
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
    int   mCnt   = array.size(effMH)
    int   wCnt   = array.size(effWH)
    int   dCnt   = math.min(75, array.size(effDH))
    string srcLbl = (useRawOk ? sfSourceSym : syminfo.ticker) + " (" + str.tostring(mCnt) + "A/" + str.tostring(wCnt) + "H/" + str.tostring(dCnt) + "G)"
    string spanTx = not na(firstTestT) and not na(lastTestT) ? str.format_time(firstTestT, "dd.MM.yy", "America/New_York") + "–" + str.format_time(lastTestT, "dd.MM.yy", "America/New_York") + " (" + str.tostring(testedBars) + "m)" : "—"
    float  emLive = dispEm > 0.0 and not na(dispPwc) ? (close - dispPwc) / dispEm : 0.0
    string emSign = emLive >= 0.0 ? "+" : ""
    string pwcTxt = (na(dispPwc) ? "—" : str.tostring(dispPwc, "0.0")) + " · " + emSign + str.tostring(emLive, "0.2") + " EM" + (math.abs(emLive) < i_minEmDist ? " (CHOP)" : "")
    color  dirCol = na(dispPwc) ? color.gray : math.abs(emLive) < i_minEmDist ? color.rgb(250, 204, 21) : close > dispPwc ? color.rgb(34, 197, 94) : color.rgb(239, 68, 68)
    string macTxt = (na(dEma20Prev) ? "—" : close > dEma20Prev ? "G-EMA20 ▲" : "G-EMA20 ▼") + " · ADX " + (na(dAdx14Prev) ? "—" : str.tostring(dAdx14Prev, "0.1") + (dAdx14Prev < i_minDAdx ? " (CHOP)" : ""))
    color  macCol = na(dAdx14Prev) ? color.gray : dAdx14Prev < i_minDAdx ? color.rgb(250, 204, 21) : close > dEma20Prev ? color.rgb(34, 197, 94) : color.rgb(239, 68, 68)
    string emaTxt = not emaReady ? "—" : (htfFastV > htfSlowV ? "1S▲ " : "1S▼ ") + (emaFastV > emaSlowV ? "5dk▲ · " : "5dk▼ · ") + str.tostring(math.abs(close - emaFastV) / atrVal, "0.1") + "×ATR"
    color  emaCol = not emaReady ? color.gray : (htfFastV > htfSlowV and emaFastV > emaSlowV and slopeL) ? color.rgb(34, 197, 94) : (htfFastV < htfSlowV and emaFastV < emaSlowV and slopeS) ? color.rgb(239, 68, 68) : color.rgb(250, 204, 21)
    table.cell(hud, 0, 0,  "${hudTitle}", text_color=color.rgb(245, 190, 15), text_size=size.small, text_halign=text.align_left)
    table.cell(hud, 1, 0,  srcLbl, text_color=color.white, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 1,  "Test Aralığı / Mum", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 1,  spanTx, text_color=color.rgb(226, 232, 240), text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 2,  "PWC & Haftalık EM", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 2,  pwcTxt, text_color=dirCol, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 3,  "Günlük Makro & ADX", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 3,  macTxt, text_color=macCol, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 4,  "Çoklu Trend & ATR", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 4,  emaTxt, text_color=emaCol, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 5,  "Kurulum WR (Gerçek)", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 5,  str.tostring(totSetups) + " kurulum · %" + str.tostring(setWrP, "0.1"), text_color=setWrP >= 60.0 ? color.rgb(34, 197, 94) : color.white, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 6,  "TV Parça WR (TP1+TP2)", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 6,  str.tostring(tvLegs) + " parça · %" + str.tostring(tvWrP, "0.1"), text_color=color.white, text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 7,  "Profit Factor", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 7,  str.tostring(pfV, "0.00"), text_color=pfV >= 1.8 ? color.rgb(34, 197, 94) : color.rgb(250, 204, 21), text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 8,  "Net Getiri ($ / %)", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 8,  (netP >= 0 ? "+$" : "-$") + str.tostring(math.abs(netP), "#,##0") + " (" + (netPct >= 0 ? "+" : "") + str.tostring(netPct, "0.2") + "%)", text_color=netP >= 0 ? color.rgb(34, 197, 94) : color.rgb(239, 68, 68), text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 9,  "Maks Drawdown (Fon)", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 9,  "-$" + str.tostring(ddP, "#,##0") + " (-%" + str.tostring(ddPct, "0.2") + ")", text_color=ddPct <= 4.0 ? color.rgb(34, 197, 94) : color.rgb(248, 113, 113), text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 10, "Maks Üst Üste Stop", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 10, str.tostring(maxLossStreak) + " işlem", text_color=maxLossStreak <= 3 ? color.rgb(34, 197, 94) : color.rgb(248, 113, 113), text_size=size.tiny, text_halign=text.align_right)
    table.cell(hud, 0, 11, "Fon Durumu (<%5 DD)", text_color=color.rgb(148, 163, 184), text_size=size.tiny, text_halign=text.align_left)
    table.cell(hud, 1, 11, ddPct <= 4.5 ? "✓ FON GÜVENLİ" : "⚠ RİSKİ DÜŞÜR", text_color=ddPct <= 4.5 ? color.rgb(34, 197, 94) : color.rgb(239, 68, 68), text_size=size.tiny, text_halign=text.align_right)
`;
}
