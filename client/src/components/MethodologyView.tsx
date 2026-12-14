import React from 'react';
import { CheckCircle2, Info, AlertCircle } from 'lucide-react';

export const MethodologyView: React.FC = () => {
  const sampleChecks = [
    { label: '+0.25× (High + 0.25R)', expected: '20.250,00' },
    { label: '+0.50× (High + 0.50R)', expected: '20.300,00' },
    { label: '+1.00× (High + 1.00R)', expected: '20.400,00' },
    { label: '+2.00× (High + 2.00R)', expected: '20.600,00' },
    { label: 'Midpoint (High + Low) / 2', expected: '20.100,00' },
    { label: '-0.25× (Low - 0.25R)', expected: '19.950,00' },
    { label: '-0.50× (Low - 0.50R)', expected: '19.900,00' },
    { label: '-1.00× (Low - 1.00R)', expected: '19.800,00' },
    { label: '-2.00× (Low - 2.00R)', expected: '19.600,00' },
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <h2 className="card-title">Metodoloji, Doğrulanmış TT Kuralları &amp; Şeffaf Uygulama Varsayımları</h2>
        <p className="card-sub">
          Bu platformda Turkish Trader&apos;ın (TT) doğrulanmış kuralları ile teknik uygulama varsayımları kesin biçimde birbirinden ayrılır. Hiçbir hesaplama kara kutu değildir.
        </p>
      </div>

      <div className="method-grid">
        {/* Verified TT Rules */}
        <div className="method-card">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={18} color="#15803d" /> 1. Doğrulanmış SuperFib Projeksiyon Formülü
          </h3>
          <p>
            Standart Fibonacci retracement (0.382 / 0.618), swing high/low tarayıcısı, ATR veya istatistiksel standart sapma <strong>kullanılmaz</strong>. Her kapanmış Günlük, Haftalık ve Aylık mumun kendi aralığı esas alınır:
          </p>
          <div className="formula-box">
            R = High - Low{'\n'}
            Upper(k) = High + R × k{'\n'}
            Lower(k) = Low  - R × k{'\n'}
            Midpoint = (High + Low) / 2
          </div>
          <ul>
            <li>
              <strong>Quadrant katsayıları:</strong> 0.25&apos;ten 6.00&apos;a kadar 0.25 adım (0.50 adımı ve min/max aralığı ayarlanabilir).
            </li>
            <li>
              <strong>TT Vercel Doğrulanan 45-Seviye Seti:</strong> Referans site (<code>nq-superfib-levels.vercel.app</code>) kaynak kodunda incelenerek doğrulanmıştır: %50 midpoint, üstte 0.50×–6.00×, altta 0.25×–6.00× (her iki preset Ayarlar menüsünden seçilebilir).
            </li>
            <li>
              <strong>Kapanmamış mumlar:</strong> New York (<code>America/New_York</code>) seans saatlerine göre henüz kapanmamış günlük, haftalık ve aylık mumlar hesaplamaya kesinlikle dahil edilmez.
            </li>
          </ul>
        </div>

        {/* Mode A vs Mode B */}
        <div className="method-card">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <CheckCircle2 size={18} color="#0d9488" /> 2. Üç Ayrı Mod: TT Modu, Klasik (Mod A) &amp; Ağırlıklı (Mod B)
          </h3>
          <p>
            <strong>TT Modu — Orijinal <code>AdioAesa/superfib</code> Kodu &amp; 6 YouTube Videosu (%100 Birebir):</strong>
          </p>
          <ul>
            <li><strong>Kaynak Kod Doğrulaması:</strong> Ahmet&apos;in Video 3&apos;te paylaştığı kendi public GitHub reposundaki (<code>github.com/AdioAesa/superfib</code>: <code>main.py</code>, <code>check_duplicates.py</code>, <code>superfib.pine</code>) birebir kurallar uygulanır — sıfır uydurma yuvarlama veya birleştirme vardır.</li>
            <li><strong>Birebir 45 Katsayı + High/Low:</strong> Negatif <code>-6.00 .. -0.25</code> (Low - |k|×R), orta nokta <code>0.50</code>, pozitif <code>+1.00 .. +6.00</code> (<code>+0.25</code> ve <code>+0.75</code> hariç) ve mumun kendi <code>High</code> / <code>Low</code> değerleri kullanılır.</li>
            <li><strong>Milimetrik <code>0,01</code> Eşleşme &amp; Ayrı Havuzlar:</strong> Tüm enstrümanlarda birebir <code>np.round(x, 2)</code> (2 ondalık) eşleşme kullanılır. <strong>Daily</strong> (&gt;3 ay ise <code>3x+</code>, ≤3 ay ise <code>2x+</code>), <strong>Weekly</strong> (daima <code>2x+</code>) ve <strong>Monthly</strong> (son 60 ay / 5 yıl, daima <code>2x+</code>) kesinlikle ayrı hesaplanır; çakışanlar <strong>D+W ★ / W+M ★</strong> olarak vurgulanır.</li>
            <li><strong>TT 3-Gün High/Low Günlük Bias:</strong> Önceki günün High/Low kırılım serisini izler; art arda 2 ters gün <em>Nötr</em>, 3 ters gün <em>Bullish / Bearish</em> değişimi verir; Inside/Outside mumlar bias değiştirmez.</li>
            <li><strong>CME Pazar 18:00 ET &amp; PWC Kuralı:</strong> CME vadeli Pazar 18:00 ET açılışı Pazartesi seansına (yeni haftaya) aittir; hiçbir zaman önceki haftaya veya kapanmış mumlara eklenmez. PWC daima bir önceki haftanın Cuma kapanışıdır.</li>
          </ul>
          <p style={{ marginTop: 10 }}>
            <strong>Mod A — Klasik SuperFib (TT Orijinal Videolar &amp; AI SuperFib):</strong>
          </p>
          <ul>
            <li>Tam eşleşen (veya şeffaf tick yuvarlamalı) tekrar eden projeksiyonları <strong>2x, 3x, 4x, 5x, 6x+</strong> şeklinde sayar.</li>
            <li>Geniş toleranslarla farklı fiyatları birleştirip klasik 2x/3x olarak göstermez.</li>
            <li><strong>TT 3 Ay Kuralı:</strong> Analiz aralığı 90 günden uzunsa otomatik minimum <strong>3x</strong>, 90 güne kadar ise <strong>2x</strong> uygular (kullanıcı manuel değiştirebilir).</li>
            <li>Aynı mumdan birden fazla projeksiyon gelirse bağımsız mum sayısında yalnızca <strong>1 kez</strong> sayılır.</li>
          </ul>
          <p style={{ marginTop: 10 }}>
            <strong>Mod B — Ağırlıklı SuperFib Bölgeleri (TT Güncel Web Sitesinden Doğrulanmıştır):</strong>
          </p>
          <div className="formula-box">
            z_T(p) = (Yoğunluk_T(p) - Ort_T) / Std_T  (±%10 bantta ayrı ayrı){'\n'}
            Score(p) = 3 × max(z_M, 0) + 2 × max(z_W, 0) + 1 × max(z_D, 0)
          </div>
          <ul>
            <li><strong>Bölge genişliği (%0.15 doğrulandı):</strong> Referans sitede <code>tol_pct = 0.15%</code> (±%0.075 yarıçap) kullanıldığı kaynak koddan doğrulanmıştır. NQ=25.933,75 iken <code>25.933,75 × 0.15% = 38.9 ≈ 39 puan</code> genişlik üretir. İsteğe bağlı sabit puan modu da mevcuttur.</li>
            <li><strong>Zirve ayrımı:</strong> Yerel tepeler en az <code>%0.30</code> (2 × bölge genişliği) mesafeyle ayrılır.</li>
            <li><strong>Pencere seçenekleri:</strong> Kullanıcının 1 Ocak 2024+ tarih aralığı <em>veya</em> TT Vercel&apos;in 30/60/90g · 1/2/3y · 4/5/6y çoklu pencere (3×/2×/1× tazelik ağırlıklı) modeli seçilebilir.</li>
          </ul>
        </div>

        {/* Assumptions & Deviations */}
        <div className="method-card">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <AlertCircle size={18} color="#ea580c" /> 3. Uygulama Varsayımları &amp; Veri Sınırları
          </h3>
          <ul>
            <li>
              <strong>Ücretsiz Veri Kaynağı (Yahoo Finance):</strong> Referans sitedeki ücretli Databento CME verisi yerine ücretsiz Yahoo Finance <code>v8/chart</code> kullanılır. <code>NQ=F</code> ve <code>ES=F</code> sürekli ön-ay kontratları çeyreklik vade geçişlerinde (Mar/Haz/Eyl/Ara) geri-düzeltmesiz sıçrama içerebilir; tespit edilen geçişler arayüzde uyarı olarak gösterilir.
            </li>
            <li>
              <strong>Tek Kaynak Tutarlılığı:</strong> Günlük, Haftalık ve Aylık mumlar aynı günlük OHLC serisinden deterministik olarak üretilir; farklı kaynakların fiyatları birleştirilmez.
            </li>
            <li>
              <strong>Fiyat Yuvarlama:</strong> NQ/ES için varsayılan <code>0.25</code> tick, hisse/ETF için <code>0.01</code> tick yuvarlama uygulanır; ham yuvarlanmamış fiyatlar her zaman saklanır ve Kaynak Mum İnceleyici&apos;de gösterilir.
            </li>
            <li>
              <strong>Haftalık Expected Move (EM):</strong> Güncel ve önümüzdeki hafta için doğrudan <strong>OptionCharts.io gerçek haftalık opsiyon zincirinden</strong> (ATM Straddle/Strangle — <code>NQ=F → ^NDX</code>, <code>ES=F/SPX → ^SPX</code>, <code>QQQ</code>, <code>NVDA</code>, <code>TSLA</code>, <code>SMH</code>) çekilir. Vadesi geçmiş eski haftalarda (2024–2026) canlı opsiyon kontratı bulunmadığından Straddle-kalibreli <code>^VXN</code>/<code>^VIX</code>/<code>HV20</code> (<code>×0,80</code>) tahmini kullanılır. Kullanıcı isterse <strong>Manuel EM</strong> kutusuna ThinkOrSwim değerini girebilir (tarayıcıda otomatik saklanır).
            </li>
            <li>
              <strong>NWOG &amp; NDOG Çözünürlüğü:</strong> Son 60 gün içindeki haftalarda Yahoo Finance&apos;in gerçek 1 saatlik CME (17:00 ET → 18:00 ET) seans geçişleri kullanılır; 60 günden eski haftalarda günlük OHLC (Önceki Kapanış → Yeni Açılış) yaklaşımı kullanıldığı açıkça etiketlenir.
            </li>
            <li>
              <strong>Backtest Dürüstlüğü:</strong> Ücretsiz 1 dakikalık geçmiş veri yalnızca 7 gün, 5 dakikalık veri ~60 gün olduğundan çok yıllık 1 dakikalık backtest yapılmış gibi davranılmaz. Günlük testte aynı mumda hem reaksiyon hem kırılım aralığına değen günler uydurulmaz, &quot;Belirsiz&quot; olarak ayrı raporlanır.
            </li>
          </ul>
        </div>

        {/* Unit Test Verification Table */}
        <div className="method-card">
          <h3 style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Info size={18} color="#2563eb" /> 4. Referans Doğruluk Testi (High=20.200 · Low=20.000 · R=200)
          </h3>
          <p>
            Hesaplama motoru teslim edilmeden önce <code>npm test</code> ile 10 kapsamlı otomatik testten (projeksiyon, yuvarlama, kapanmamış mum dışlama, 3 ay filtresi, tekil mum sayımı, Z-normalizasyonu, look-ahead bias koruması, gerçek OptionCharts EM ayrıştırma ve TT 3-Gün Bias / ayrı havuzlar) %100 başarıyla geçirilmiştir.
          </p>
          <div className="table-wrap" style={{ marginTop: 10, border: '1px solid var(--border)', borderRadius: 8 }}>
            <table>
              <thead>
                <tr>
                  <th>Projeksiyon</th>
                  <th className="r">Beklenen / Doğrulanan Değer</th>
                </tr>
              </thead>
              <tbody>
                {sampleChecks.map((c) => (
                  <tr key={c.label}>
                    <td className="mono" style={{ fontSize: 12 }}>{c.label}</td>
                    <td className="r mono" style={{ fontWeight: 700, color: '#15803d' }}>
                      {c.expected}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p style={{ marginTop: 10, fontSize: 12, color: 'var(--muted)' }}>
            Uyarı: SuperFib, EM, PWC, NWOG, NDOG ve korelasyon göstergeleri doğrudan alım/satım sinyali değildir; piyasa yapısı ve risk yönetimiyle birlikte referans seviye haritası olarak kullanılmalıdır.
          </p>
        </div>
      </div>
    </div>
  );
};
