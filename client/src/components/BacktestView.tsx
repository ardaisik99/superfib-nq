import React, { useEffect, useState } from 'react';
import { Play, RefreshCw, ShieldCheck, AlertTriangle, Info } from 'lucide-react';
import { BacktestBucket, BacktestResolutionReport, BacktestResponse } from '../types/superfib';
import { fmtSigned, TF_COLORS } from '../utils/format';
import { apiBacktest } from '../api/clientApi';

interface BacktestViewProps {
  symbol: string;
  startDate: string;
  endDate: string;
  defaultCostPoints: number;
  windowMode: 'date_range' | 'tt_multi_window';
  widthMode: 'percent' | 'fixed';
  tolPct: number;
}

const DotWhiskerRow: React.FC<{
  label: string;
  bucket: BacktestBucket;
  color?: string;
}> = ({ label, bucket, color = '#0f172a' }) => {
  const minAxis = 25;
  const maxAxis = 75;
  const rate = bucket.reactionRatePct;
  const se = bucket.sePct || 0;
  const toPos = (v: number) => Math.min(100, Math.max(0, ((v - minAxis) / (maxAxis - minAxis)) * 100));

  return (
    <div className="dot-row">
      <div style={{ fontWeight: 600, color: 'var(--ink-secondary)' }}>{label}</div>
      <div className="dot-track">
        <span className="mid" title="%50 çizgisi" />
        {rate !== null && (
          <>
            <span
              className="whisker"
              style={{
                left: `${toPos(rate - se)}%`,
                width: `${Math.max(0, toPos(rate + se) - toPos(rate - se))}%`,
              }}
            />
            <span className="dot" style={{ left: `${toPos(rate)}%`, background: color }} />
          </>
        )}
      </div>
      <div className="mono" style={{ textAlign: 'right', fontSize: 12 }}>
        {rate !== null ? (
          <>
            <strong>%{rate.toFixed(1)}</strong>{' '}
            <span style={{ color: 'var(--muted)', fontSize: 11 }}>n={bucket.resolved}</span>
          </>
        ) : (
          <span style={{ color: 'var(--muted)' }}>Veri yok</span>
        )}
      </div>
    </div>
  );
};

const ResolutionSection: React.FC<{
  title: string;
  report: BacktestResolutionReport;
}> = ({ title, report }) => {
  const tiers: Array<'2x' | '3x' | '4x' | '5x' | '6x+'> = ['2x', '3x', '4x', '5x', '6x+'];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">{title}</h3>
            <p className="card-sub">
              {report.resolution} · Test Aralığı:{' '}
              <strong className="mono">
                {report.span[0] || '—'} → {report.span[1] || '—'}
              </strong>{' '}
              ({report.daysTested} işlem günü)
            </p>
          </div>
        </div>

        {/* Summary KPI Cards */}
        <div className="summary-grid" style={{ marginBottom: 16 }}>
          <div className="summary-tile top">
            <div className="tile-label">SuperFib Reaksiyon Oranı</div>
            <div className="tile-value">
              {report.weightedZones.reactionRatePct !== null
                ? `%${report.weightedZones.reactionRatePct.toFixed(1)}`
                : '—'}
            </div>
            <div className="tile-meta">
              Kırılım: %{report.weightedZones.breakRatePct ?? '—'} · Çözümlenen n={report.weightedZones.resolved}
              {report.weightedZones.ambiguous > 0 && ` · Belirsiz: ${report.weightedZones.ambiguous}`}
            </div>
          </div>

          <div className="summary-tile">
            <div className="tile-label">Kontrol Bölgesi (SuperFib Yok)</div>
            <div className="tile-value">
              {report.controlTroughs.reactionRatePct !== null
                ? `%${report.controlTroughs.reactionRatePct.toFixed(1)}`
                : '—'}
            </div>
            <div className="tile-meta">
              Kırılım: %{report.controlTroughs.breakRatePct ?? '—'} · n={report.controlTroughs.resolved}
            </div>
          </div>

          <div className="summary-tile sup">
            <div className="tile-label">Ortalama Reaksiyon Mesafesi</div>
            <div className="tile-value">
              {report.weightedZones.avgReactionPts !== null
                ? `${report.weightedZones.avgReactionPts} p`
                : '—'}
            </div>
            <div className="tile-meta">
              Yüzde: %{report.weightedZones.avgReactionPct ?? '—'} · Kontrol: {report.controlTroughs.avgReactionPts ?? '—'} p
            </div>
          </div>

          <div className="summary-tile price">
            <div className="tile-label">Maliyet Sonrası Beklenen R</div>
            <div
              className="tile-value"
              style={{
                color:
                  (report.weightedZones.meanNetR ?? 0) > 0
                    ? 'var(--up)'
                    : (report.weightedZones.meanNetR ?? 0) < 0
                    ? 'var(--down)'
                    : 'var(--ink)',
              }}
            >
              {report.weightedZones.meanNetR !== null
                ? `${fmtSigned(report.weightedZones.meanNetR, 3)}R`
                : '—'}
            </div>
            <div className="tile-meta">
              Kontrol Net R: {report.controlTroughs.meanNetR !== null ? `${fmtSigned(report.controlTroughs.meanNetR, 3)}R` : '—'} · t={report.weightedZones.tStat ?? '—'}
            </div>
          </div>
        </div>

        {/* Dot & Whisker Comparisons */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 22 }}>
          <div>
            <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>
              SuperFib Bölgeleri vs Kontrol &amp; Güç Puanı Dilimleri
            </h4>
            <DotWhiskerRow label="SuperFib Bölgeleri (Tümü)" bucket={report.weightedZones} color="#0f172a" />
            <DotWhiskerRow label="Kontrol (Boşluk / Trough)" bucket={report.controlTroughs} color="#94a3b8" />
            <DotWhiskerRow label="Destek Bölgeleri (Alttan)" bucket={report.supportZones} color="#15803d" />
            <DotWhiskerRow label="Direnç Bölgeleri (Üstten)" bucket={report.resistanceZones} color="#dc2626" />
            {report.byScoreTercile.map((t) => (
              <DotWhiskerRow key={t.name} label={t.name} bucket={t} color="#2563eb" />
            ))}
            <div className="dot-axis">
              <div />
              <div className="axis-labels">
                <span>%25</span>
                <span>%50</span>
                <span>%75</span>
              </div>
              <div />
            </div>
          </div>

          <div>
            <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>
              Zaman Dilimine Göre Ayrı Performans (Z ≥ 1.0 Kümeler)
            </h4>
            <DotWhiskerRow label="Aylık (M) Kümeler" bucket={report.byTimeframe.M} color={TF_COLORS.M} />
            <DotWhiskerRow label="Haftalık (W) Kümeler" bucket={report.byTimeframe.W} color={TF_COLORS.W} />
            <DotWhiskerRow label="Günlük (D) Kümeler" bucket={report.byTimeframe.D} color={TF_COLORS.D} />
            <div className="dot-axis">
              <div />
              <div className="axis-labels">
                <span>%25</span>
                <span>%50</span>
                <span>%75</span>
              </div>
              <div />
            </div>

            <div className="alert alert-info" style={{ marginTop: 12, fontSize: 12 }}>
              <Info size={15} />
              <span>
                Aylık seviyelerin 3× ağırlık alması, bunların otomatik olarak 3× daha yüksek reaksiyon oranına sahip olduğu anlamına gelmez. Gerçek ölçümü yukarıdaki veriden okuyun.
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Classic 2x, 3x, 4x, 5x, 6x+ Performance Table */}
      <div className="card">
        <div className="card-header">
          <div>
            <h3 className="card-title">Klasik SuperFib Tekrar Seviyeleri Performansı (2x · 3x · 4x · 5x · 6x+)</h3>
            <p className="card-sub">
              Her test gününde yalnızca geçmiş kapanmış mumlardan üretilen Klasik tekrar seviyelerinin gerçek performansı.
            </p>
          </div>
        </div>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Tekrar Grubu</th>
                <th className="r">Toplam Temas</th>
                <th className="r">Çözümlenen</th>
                <th className="r">Belirsiz (Aynı Bar)</th>
                <th className="r">Reaksiyon Oranı</th>
                <th className="r">Kırılım Oranı</th>
                <th className="r">Ort. Reaksiyon</th>
                <th className="r">Net Beklenen R</th>
              </tr>
            </thead>
            <tbody>
              {tiers.map((tier) => {
                const b = report.classicByTier[tier];
                return (
                  <tr key={tier}>
                    <td>
                      <span className={`repeat-badge repeat-${tier.replace('+', '')}`}>{tier}</span>
                    </td>
                    <td className="r mono">{b.n}</td>
                    <td className="r mono">{b.resolved}</td>
                    <td className="r mono" style={{ color: 'var(--muted)' }}>{b.ambiguous}</td>
                    <td className="r mono" style={{ fontWeight: 700 }}>
                      {b.reactionRatePct !== null ? `%${b.reactionRatePct.toFixed(1)}` : '—'}
                    </td>
                    <td className="r mono">
                      {b.breakRatePct !== null ? `%${b.breakRatePct.toFixed(1)}` : '—'}
                    </td>
                    <td className="r mono">
                      {b.avgReactionPts !== null ? `${b.avgReactionPts} p` : '—'}
                    </td>
                    <td
                      className="r mono"
                      style={{
                        fontWeight: 700,
                        color:
                          (b.meanNetR ?? 0) > 0
                            ? 'var(--up)'
                            : (b.meanNetR ?? 0) < 0
                            ? 'var(--down)'
                            : 'var(--muted)',
                      }}
                    >
                      {b.meanNetR !== null ? `${fmtSigned(b.meanNetR, 3)}R` : '—'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export const BacktestView: React.FC<BacktestViewProps> = ({
  symbol,
  startDate,
  endDate,
  defaultCostPoints,
  windowMode,
  widthMode,
  tolPct,
}) => {
  const [reactionPct, setReactionPct] = useState<number>(0.15);
  const [breakPct, setBreakPct] = useState<number>(0.15);
  const [costPoints, setCostPoints] = useState<number>(defaultCostPoints);
  const [maxTestDays, setMaxTestDays] = useState<number>(120);
  const [activeResTab, setActiveResTab] = useState<'intraday5m' | 'daily'>('intraday5m');
  const [report, setReport] = useState<BacktestResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setCostPoints(defaultCostPoints);
  }, [defaultCostPoints]);

  const runTest = async () => {
    setLoading(true);
    setError(null);
    try {
      const json = await apiBacktest({
        symbol,
        startDate,
        endDate,
        reactionPct,
        breakPct,
        costPoints,
        windowMode,
        widthMode,
        tolPct,
        maxTestDays,
      });
      setReport(json);
      if (!json.intraday5m?.available) {
        setActiveResTab('daily');
      }
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Backtest hatası');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runTest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Walk-Forward Backtest &amp; İstatistiksel Doğrulama ({symbol})</h2>
            <p className="card-sub">
              Her geçmiş işlem gününde yalnızca o günden önce kapanmış mumlarla SuperFib haritası sıfırdan kurulur. Sabit veya kopyalanmış oran yoktur; tüm istatistikler gerçek verilerden canlı hesaplanır.
            </p>
          </div>
          <button className="btn btn-primary" onClick={runTest} disabled={loading}>
            {loading ? <RefreshCw size={14} className="spin" /> : <Play size={14} />}
            {loading ? 'Hesaplanıyor…' : 'Backtesti Çalıştır'}
          </button>
        </div>

        {/* Adjustable Backtest Parameters (Section 10) */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 14, alignItems: 'center', marginBottom: 12 }}>
          <label className="field-inline">
            Reaksiyon Eşiği (%):
            <input
              type="number"
              step="0.05"
              min="0.05"
              max="2"
              value={reactionPct}
              onChange={(e) => setReactionPct(Number(e.target.value) || 0.15)}
              style={{ width: 72 }}
            />
          </label>
          <label className="field-inline">
            Kırılım Eşiği (%):
            <input
              type="number"
              step="0.05"
              min="0.05"
              max="2"
              value={breakPct}
              onChange={(e) => setBreakPct(Number(e.target.value) || 0.15)}
              style={{ width: 72 }}
            />
          </label>
          <label className="field-inline">
            İşlem Maliyeti (Puan):
            <input
              type="number"
              step="0.25"
              min="0"
              value={costPoints}
              onChange={(e) => setCostPoints(Number(e.target.value) || 0)}
              style={{ width: 76 }}
            />
          </label>
          <label className="field-inline">
            Test Günü Sayısı:
            <select
              value={maxTestDays}
              onChange={(e) => setMaxTestDays(Number(e.target.value))}
            >
              <option value={60}>Son 60 Gün (Hızlı)</option>
              <option value={120}>Son 120 Gün (~6 Ay)</option>
              <option value={220}>Son 220 Gün (~1 Yıl)</option>
            </select>
          </label>
        </div>

        <div className="alert alert-info" style={{ alignItems: 'center' }}>
          <ShieldCheck size={16} />
          <div>
            <strong>Look-Ahead Bias Koruması &amp; Çözünürlük Şeffaflığı:</strong> Ücretsiz Yahoo Finance 1 dakikalık veri yalnızca son 7 gün, 5 dakikalık veri ise son ~60 gün ile sınırlıdır. Bu nedenle 1 dakikalık çok yıllık backtest yapılmış gibi davranılmaz; günlük mumlardan dakika içi sıra asla uydurulmaz.
          </div>
        </div>
      </div>

      {error && (
        <div className="alert alert-error">
          <AlertTriangle size={16} />
          <div>{error}</div>
        </div>
      )}

      {loading && !report && (
        <div className="card">
          <div className="loading-box">
            <RefreshCw size={18} className="spin" /> Walk-forward simülasyonu çalıştırılıyor (her gün için sıfırdan SuperFib haritası oluşturuluyor)…
          </div>
        </div>
      )}

      {report && (
        <>
          {/* Honest Verdict Banner */}
          <div
            className="card"
            style={{
              borderLeft: `5px solid ${report.verdict.hasMeasuredEdge ? 'var(--up)' : 'var(--tf-m)'}`,
            }}
          >
            <div style={{ fontSize: 11.5, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)' }}>
              Dürüst İstatistiksel Değerlendirme ({report.verdict.basis})
            </div>
            <h3 style={{ margin: '4px 0 6px', fontSize: 16 }}>{report.verdict.title}</h3>
            <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 13.5, lineHeight: 1.6 }}>
              {report.verdict.body}
            </p>
          </div>

          {/* Resolution Switcher */}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              className={`btn ${activeResTab === 'intraday5m' ? 'btn-primary' : ''}`}
              onClick={() => setActiveResTab('intraday5m')}
              disabled={!report.intraday5m.available}
            >
              5-Dakikalık Gerçek Gün İçi Test ({report.intraday5m.daysTested} gün)
            </button>
            <button
              className={`btn ${activeResTab === 'daily' ? 'btn-primary' : ''}`}
              onClick={() => setActiveResTab('daily')}
            >
              Günlük OHLC Walk-Forward Test ({report.daily.daysTested} gün)
            </button>
          </div>

          {activeResTab === 'intraday5m' && report.intraday5m.available ? (
            <ResolutionSection
              title="Gerçek 5-Dakikalık İlk Temas Reaksiyon Testi"
              report={report.intraday5m}
            />
          ) : (
            <ResolutionSection
              title="Günlük Çözünürlük Walk-Forward Testi (Çift Taraflı Günler Ayrı Raporlanır)"
              report={report.daily}
            />
          )}
        </>
      )}
    </div>
  );
};
