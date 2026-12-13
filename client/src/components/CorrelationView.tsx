import React, { useEffect, useState } from 'react';
import {
  RefreshCw,
  AlertTriangle,
  Clock,
  ShieldAlert,
  TrendingUp,
  TrendingDown,
  Scale,
  Sparkles,
} from 'lucide-react';
import { CorrelationResponse } from '../types/superfib';
import { fmtPrice, fmtSigned, fmtTimeTR, TF_COLORS, TF_NAMES } from '../utils/format';
import { apiCorrelation } from '../api/clientApi';

interface CorrelationViewProps {
  startDate: string;
  endDate: string;
  mode: 'classic' | 'weighted';
  windowMode: 'date_range' | 'tt_multi_window';
  tolPct: number;
}

export const CorrelationView: React.FC<CorrelationViewProps> = ({
  startDate,
  endDate,
  mode,
  windowMode,
  tolPct,
}) => {
  const [data, setData] = useState<CorrelationResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [refs, setRefs] = useState<Record<string, number>>({});

  const loadData = async (forceRefresh = false, customRefs = refs) => {
    setLoading(true);
    setError(null);
    try {
      const json = await apiCorrelation({
        startDate,
        endDate,
        mode,
        windowMode,
        tolPct,
        refs: customRefs,
        forceRefresh,
      });
      setData(json);
    } catch (e: unknown) {
      setError(e instanceof Error ? e.message : 'Bilinmeyen hata');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(false, refs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startDate, endDate, mode, windowMode, tolPct]);

  const handleSelectRef = (symbol: string, price: number) => {
    const next = { ...refs, [symbol]: price };
    setRefs(next);
    loadData(false, next);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Çoklu Enstrüman SuperFib Korelasyon Ekranı (NQ · NVDA · TSLA · SPX)</h2>
            <p className="card-sub">
              Her enstrümanın SuperFib seviyeleri yalnızca kendi geçmiş kapanmış mumlarından bağımsız olarak hesaplanır ({mode === 'weighted' ? 'Mod B: Ağırlıklı Bölgeler' : 'Mod A: Klasik Tekrar Seviyeleri'}).
            </p>
          </div>
          <button className="btn" onClick={() => loadData(true)} disabled={loading}>
            <RefreshCw size={14} className={loading ? 'spin' : ''} /> Yenile
          </button>
        </div>

        {error && (
          <div className="alert alert-error">
            <AlertTriangle size={16} />
            <div>{error}</div>
          </div>
        )}

        {loading && !data && (
          <div className="loading-box">
            <RefreshCw size={18} className="spin" /> NQ, NVDA, TSLA ve SPX için canlı veriler ve SuperFib haritaları hesaplanıyor…
          </div>
        )}

        {data && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            {/* Live Automated Bullish / Bearish / Divergence Commentary Box */}
            {data.commentary && (
              <div
                style={{
                  background:
                    data.commentary.tone === 'bullish'
                      ? '#f0fdf9'
                      : data.commentary.tone === 'bearish'
                      ? '#fff5f6'
                      : '#f8fafd',
                  border: `1px solid ${
                    data.commentary.tone === 'bullish'
                      ? '#99f6e4'
                      : data.commentary.tone === 'bearish'
                      ? '#fecdd3'
                      : '#dbe3ef'
                  }`,
                  borderLeft: `4px solid ${
                    data.commentary.tone === 'bullish'
                      ? '#089981'
                      : data.commentary.tone === 'bearish'
                      ? '#f23645'
                      : '#d97706'
                  }`,
                  borderRadius: 12,
                  padding: '14px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 9,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 5,
                        fontSize: 12,
                        fontWeight: 800,
                        padding: '3px 10px',
                        borderRadius: 999,
                        background:
                          data.commentary.tone === 'bullish'
                            ? '#089981'
                            : data.commentary.tone === 'bearish'
                            ? '#f23645'
                            : '#d97706',
                        color: '#ffffff',
                      }}
                    >
                      {data.commentary.tone === 'bullish' ? (
                        <TrendingUp size={13} />
                      ) : data.commentary.tone === 'bearish' ? (
                        <TrendingDown size={13} />
                      ) : (
                        <Scale size={13} />
                      )}
                      {data.commentary.biasLabel}
                    </span>
                    <span
                      style={{
                        fontSize: 11.5,
                        fontWeight: 700,
                        color: 'var(--muted)',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <Sparkles size={12} /> Canlı Sistem Yorumu (Referanslara Göre Otomatik)
                    </span>
                  </div>

                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                    Üzerinde: <strong style={{ color: '#089981' }}>{data.alignment.aboveCount}</strong> · Altında:{' '}
                    <strong style={{ color: '#f23645' }}>{data.alignment.belowCount}</strong> · İçinde:{' '}
                    <strong>{data.alignment.insideCount}</strong> / {data.alignment.total}
                  </div>
                </div>

                <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--ink)' }}>
                  {data.commentary.headline}
                </div>
                <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)', lineHeight: 1.58 }}>
                  {data.commentary.summary}
                </p>

                <ul
                  style={{
                    margin: '2px 0 0',
                    paddingLeft: 18,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                    fontSize: 12.5,
                    color: 'var(--ink-secondary)',
                  }}
                >
                  {data.commentary.bullets.map((b, i) => (
                    <li key={i}>{b}</li>
                  ))}
                </ul>

                <div
                  style={{
                    marginTop: 2,
                    paddingTop: 8,
                    borderTop: '1px solid rgba(15, 23, 42, 0.08)',
                    fontSize: 11.5,
                    color: 'var(--muted)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <ShieldAlert size={13} />
                  <span>
                    Bu yorum güncel fiyat ve seçtiğiniz referans SuperFib seviyelerine dayalı yön fikri (bias) özetidir; doğrudan al/sat sinyali değildir. Kartlardaki referans seviyeyi değiştirdikçe yorum anında güncellenir.
                  </span>
                </div>
              </div>
            )}

            {/* Session Timing Notice */}
            <div className="alert alert-warn" style={{ alignItems: 'center' }}>
              <Clock size={16} />
              <div>
                <strong>Seans ve Zaman Damgası Uyarısı:</strong> {data.alignment.sessionWarning}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* 4-Instrument Comparison Cards */}
      {data && (
        <div className="corr-grid">
          {data.instruments.map((inst) => {
            const posLabel =
              inst.positionVsRef === 'above'
                ? 'Referans Üzerinde'
                : inst.positionVsRef === 'below'
                ? 'Referans Altında'
                : inst.positionVsRef === 'inside'
                ? 'Bölge İçinde'
                : 'Nötr';

            const posColor =
              inst.positionVsRef === 'above'
                ? 'var(--up)'
                : inst.positionVsRef === 'below'
                ? 'var(--down)'
                : 'var(--tf-m)';

            return (
              <div key={inst.symbol} className={`corr-card ${inst.positionVsRef}`}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span className="mono" style={{ fontSize: 16, fontWeight: 800 }}>
                        {inst.shortName}
                      </span>
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>{inst.symbol}</span>
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{inst.name}</div>
                  </div>
                  <span className={`badge ${inst.marketState.isOpen ? 'badge-live' : 'badge-closed'}`}>
                    {inst.marketState.label}
                  </span>
                </div>

                {/* Live Price + Position Pill */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <div className="mono" style={{ fontSize: 24, fontWeight: 800 }}>
                    {fmtPrice(inst.currentPrice, 2)}
                  </div>
                  <span
                    className="badge"
                    style={{
                      color: posColor,
                      borderColor: posColor,
                      background: '#ffffff',
                      fontWeight: 700,
                    }}
                  >
                    {posLabel}
                  </span>
                </div>

                {/* Timestamp & Exchange */}
                <div style={{ fontSize: 11.5, color: 'var(--muted)', display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span>
                    Veri Zamanı: <strong className="mono">{fmtTimeTR(inst.marketTimeISO)}</strong> ({inst.exchange})
                  </span>
                  <span>
                    Son Kapanmış Mum: <strong className="mono">{inst.lastCompletedBar?.date || '—'}</strong> (K:{' '}
                    <span className="mono">{fmtPrice(inst.lastCompletedBar?.close, 2)}</span>)
                  </span>
                </div>

                {/* User Selectable Reference SuperFib Level */}
                <div style={{ background: 'var(--surface-subtle)', border: '1px solid var(--border)', borderRadius: 8, padding: 10 }}>
                  <div style={{ fontSize: 11, fontWeight: 700, textTransform: 'uppercase', color: 'var(--muted)', marginBottom: 4 }}>
                    Seçili Referans SuperFib Seviyesi
                  </div>
                  <select
                    style={{ width: '100%', fontFamily: 'var(--font-mono)', fontSize: 12 }}
                    value={inst.referenceLevel?.price ?? ''}
                    onChange={(e) => handleSelectRef(inst.symbol, Number(e.target.value))}
                  >
                    {inst.selectableLevels.map((lv) => (
                      <option key={`${lv.rank}-${lv.price}`} value={lv.price}>
                        #{lv.rank} · {fmtPrice(lv.price, 2)} ({TF_NAMES[lv.dominantTf]} ·{' '}
                        {lv.repeatTier ? lv.repeatTier : `Skor ${lv.score.toFixed(1)}`} · {fmtSigned(lv.distPct, 2, '%')})
                      </option>
                    ))}
                  </select>

                  {inst.referenceLevel && (
                    <div style={{ marginTop: 8, fontSize: 12, display: 'flex', flexDirection: 'column', gap: 3 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                        <span style={{ color: 'var(--muted)' }}>Bölgeye Uzaklık:</span>
                        <span className="mono" style={{ fontWeight: 700, color: posColor }}>
                          {fmtSigned(inst.distToRefPoints, 2)} p ({fmtSigned(inst.distToRefPct, 2, '%')})
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ color: 'var(--muted)' }}>Son Mum Kırılımı:</span>
                        <span
                          style={{
                            fontWeight: 700,
                            textAlign: 'right',
                            color: inst.lastBarBrokeZone ? 'var(--tf-m)' : 'var(--ink-secondary)',
                          }}
                        >
                          {inst.lastBarBreakStatus}
                        </span>
                      </div>
                    </div>
                  )}
                </div>

                {/* Nearest Upper & Lower Major SuperFib */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px' }}>
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase' }}>
                      En Yakın Üst
                    </div>
                    {inst.nearestUpper ? (
                      <>
                        <div className="mono" style={{ fontWeight: 700, fontSize: 14, color: 'var(--down)' }}>
                          {fmtPrice(inst.nearestUpper.price, 2)}
                        </div>
                        <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {fmtSigned(inst.nearestUpper.distPct, 2, '%')} ·{' '}
                          <span style={{ color: TF_COLORS[inst.nearestUpper.dominantTf], fontWeight: 700 }}>
                            {TF_NAMES[inst.nearestUpper.dominantTf]}
                          </span>
                        </div>
                      </>
                    ) : (
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>—</div>
                    )}
                  </div>

                  <div style={{ border: '1px solid var(--border)', borderRadius: 8, padding: '8px 10px' }}>
                    <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--muted)', textTransform: 'uppercase' }}>
                      En Yakın Alt
                    </div>
                    {inst.nearestLower ? (
                      <>
                        <div className="mono" style={{ fontWeight: 700, fontSize: 14, color: 'var(--up)' }}>
                          {fmtPrice(inst.nearestLower.price, 2)}
                        </div>
                        <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {fmtSigned(inst.nearestLower.distPct, 2, '%')} ·{' '}
                          <span style={{ color: TF_COLORS[inst.nearestLower.dominantTf], fontWeight: 700 }}>
                            {TF_NAMES[inst.nearestLower.dominantTf]}
                          </span>
                        </div>
                      </>
                    ) : (
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>—</div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
