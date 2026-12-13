# Turkish Trader SuperFib Analiz Platformu

Turkish Trader (TT) SuperFib metodolojisi için ücretsiz, açık kaynaklı ve %100 gerçek piyasa verisiyle (Yahoo Finance OHLC + OptionCharts.io gerçek haftalık opsiyon Expected Move) çalışan web platformu.

## Özellikler
- **TT Modu (6 YouTube Videosundan Doğrulanan Kurallar):**
  - TT 3-Gün High/Low Günlük Bias (Inside/Outside mumlar bias değiştirmez; 2 ters gün Nötr, 3 ters gün dönüş).
  - Ayrı Günlük (mavi) ve Haftalık (kırmızı) milimetrik eşleşme havuzları + **D+W ★** (altın) çakışma tespiti.
  - `TT Video (5A G · 2Y H)` ve `Tüm Aralık` pencere geçişi.
- **Klasik SuperFib (Mod A):** 2x–6x+ tekrar seviyeleri, TT AI 3 ay kuralı, tekil kaynak mum sayımı.
- **Ağırlıklı SuperFib Bölgeleri (Mod B):** Z-skoru normalizasyonu, 1/2/3 ağırlıklı puanlama, %0,15 bölge genişliği ve Top 12 odak filtresi.
- **Haftalık Çerçeve:** Gerçek opsiyon zinciri **EM** (`±0.5, ±1.0, ±1.5, ±2.0`), **PWC**, **NWOG** ve **NDOG**.
- **Korelasyon & Walk-Forward Backtest:** `NQ=F · NVDA · TSLA · SPX` karşılaştırması, canlı Bullish/Bearish/SMT yorumu ve sıfır look-ahead bias günlük + 5 dakikalık backtest.
- **Otomatik GitHub Pages Güncellemesi:** GitHub Actions, ABD işlem günlerinde ve Pazar CME açılışında gerçek piyasa verilerini otomatik çekip sayfayı yeniden yayınlar (manuel güncelleme için *Actions → Deploy SuperFib to GitHub Pages → Run workflow*).

## Yerel Çalıştırma
```bash
npm install
npm run build
npm start
```
Tarayıcıda `http://localhost:3456` adresini açın.
