import React, { useMemo, useState } from 'react';
import { X } from 'lucide-react';
import { SuperFibLevel } from '../types/superfib';
import { fmtPrice, fmtSigned, TF_COLORS, TF_NAMES } from '../utils/format';

interface SourceInspectorModalProps {
  level: SuperFibLevel | null;
  decimals: number;
  symbol: string;
  onClose: () => void;
}

export const SourceInspectorModal: React.FC<SourceInspectorModalProps> = ({
  level,
  decimals,
  symbol,
  onClose,
}) => {
  const [tfFilter, setTfFilter] = useState<'ALL' | 'M' | 'W' | 'D'>('ALL');

  const filteredSources = useMemo(() => {
    if (!level) return [];
    if (tfFilter === 'ALL') return level.sources;
    return level.sources.filter((s) => s.timeframe === tfFilter);
  }, [level, tfFilter]);

  if (!level) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <h2 className="mono" style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>
                {fmtPrice(level.price, decimals)} SuperFib{' '}
                {level.mode === 'weighted' ? 'Bölgesi' : 'Seviyesi'}
              </h2>
              <span className="badge">{symbol}</span>
              {level.mode === 'classic' && level.repeatTier && (
                <span className={`repeat-badge repeat-${level.repeatTier.replace('+', '')}`}>
                  {level.repeatCount}× Tekrar ({level.repeatTier})
                </span>
              )}
              {level.mode === 'weighted' && (
                <span className="badge" style={{ fontWeight: 700, color: 'var(--ink)' }}>
                  Güç Skoru: {level.score.toFixed(2)} (#{level.rank})
                </span>
              )}
              {level.confluenceType && level.confluenceType !== 'NONE' && (
                <span className={`conf-tag ${level.confluenceType === 'D+W+M' ? 'triple' : ''}`}>
                  Çakışma: {level.confluenceType}
                </span>
              )}
            </div>

            <div style={{ marginTop: 6, fontSize: 12.5, color: 'var(--muted)', display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              <span>
                Bölge Aralığı:{' '}
                <strong className="mono" style={{ color: 'var(--ink)' }}>
                  {fmtPrice(level.zoneLow, decimals)} – {fmtPrice(level.zoneHigh, decimals)}
                </strong>{' '}
                ({fmtPrice(level.widthPoints, 2)} puan / %{level.widthPct.toFixed(2)})
              </span>
              <span>
                Güncel Fiyata Uzaklık:{' '}
                <strong className={`mono ${level.distPoints >= 0 ? 'pos' : 'neg'}`}>
                  {fmtSigned(level.distPoints, 2)} puan ({fmtSigned(level.distPct, 2, '%')})
                </strong>
              </span>
              <span>
                Baskın Zaman Dilimi:{' '}
                <strong style={{ color: TF_COLORS[level.dominantTf] }}>
                  {TF_NAMES[level.dominantTf]}
                </strong>
              </span>
            </div>
          </div>

          <button className="btn" onClick={onClose} aria-label="Kapat">
            <X size={16} /> Kapat
          </button>
        </div>

        <div className="modal-body">
          {/* Transparent Provenance Summary Cards (Section 9) */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
              gap: 10,
              marginBottom: 14,
            }}
          >
            <div className="weekly-box" style={{ borderLeft: `4px solid ${TF_COLORS.M}` }}>
              <div className="tile-label">Aylık (Ağırlık 3)</div>
              <div className="mono" style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>
                {level.nM} farklı mum
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                Toplam projeksiyon: {level.totalM}
                {level.mode === 'weighted' && level.parts && (
                  <>
                    {' '}
                    · Z: {fmtSigned(level.zM, 2)} · Katkı: <strong>+{level.parts.M.toFixed(2)}</strong>
                  </>
                )}
              </div>
            </div>

            <div className="weekly-box" style={{ borderLeft: `4px solid ${TF_COLORS.W}` }}>
              <div className="tile-label">Haftalık (Ağırlık 2)</div>
              <div className="mono" style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>
                {level.nW} farklı mum
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                Toplam projeksiyon: {level.totalW}
                {level.mode === 'weighted' && level.parts && (
                  <>
                    {' '}
                    · Z: {fmtSigned(level.zW, 2)} · Katkı: <strong>+{level.parts.W.toFixed(2)}</strong>
                  </>
                )}
              </div>
            </div>

            <div className="weekly-box" style={{ borderLeft: `4px solid ${TF_COLORS.D}` }}>
              <div className="tile-label">Günlük (Ağırlık 1)</div>
              <div className="mono" style={{ fontSize: 17, fontWeight: 700, marginTop: 2 }}>
                {level.nD} farklı mum
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                Toplam projeksiyon: {level.totalD}
                {level.mode === 'weighted' && level.parts && (
                  <>
                    {' '}
                    · Z: {fmtSigned(level.zD, 2)} · Katkı: <strong>+{level.parts.D.toFixed(2)}</strong>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Filter pills inside inspector */}
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 10 }}>
            <div className="pill-strip">
              {(['ALL', 'M', 'W', 'D'] as const).map((tf) => {
                const cnt =
                  tf === 'ALL'
                    ? level.sources.length
                    : level.sources.filter((s) => s.timeframe === tf).length;
                return (
                  <button
                    key={tf}
                    className={`filter-pill ${tfFilter === tf ? 'active' : ''}`}
                    onClick={() => setTfFilter(tf)}
                  >
                    {tf === 'ALL' ? 'Tüm Kaynaklar' : TF_NAMES[tf]} ({cnt})
                  </button>
                );
              })}
            </div>
            <span style={{ fontSize: 11.5, color: 'var(--muted)' }}>
              Aynı mumdan birden fazla projeksiyon varsa bağımsız mum sayısında yalnızca 1 kez sayılır.
            </span>
          </div>

          {/* Full 10-column Source Candle Table (Section 9) */}
          <div className="table-wrap" style={{ border: '1px solid var(--border)', borderRadius: 10 }}>
            <table>
              <thead>
                <tr>
                  <th>Tarih</th>
                  <th>Zaman Dilimi</th>
                  <th className="r">High</th>
                  <th className="r">Low</th>
                  <th className="r">Range (R)</th>
                  <th>Katsayı</th>
                  <th>Yön</th>
                  <th className="r">Ham Fiyat</th>
                  <th className="r">Yuvarlanmış</th>
                  <th className="r">Merkeze Uzaklık</th>
                </tr>
              </thead>
              <tbody>
                {filteredSources.map((s, idx) => (
                  <tr key={`${s.timeframe}-${s.barId}-${s.k}-${s.direction}-${idx}`}>
                    <td className="mono" style={{ fontWeight: 600, whiteSpace: 'nowrap' }}>
                      {s.barLabel || s.barDate}
                    </td>
                    <td>
                      <span className={`tf-chip on-${s.timeframe}`}>{TF_NAMES[s.timeframe]}</span>
                    </td>
                    <td className="r mono">{fmtPrice(s.high, decimals)}</td>
                    <td className="r mono">{fmtPrice(s.low, decimals)}</td>
                    <td className="r mono">{fmtPrice(s.range, decimals)}</td>
                    <td className="mono" style={{ fontWeight: 600 }}>
                      {s.direction === 'internal'
                        ? s.ratioLabel
                        : `${s.k > 0 ? '+' : ''}${s.k.toFixed(2)}×`}
                    </td>
                    <td>
                      {s.direction === 'upper' ? (
                        <span className="badge" style={{ color: '#15803d', background: '#ecfdf5', borderColor: '#bbf7d0' }}>
                          Pozitif (+Üst)
                        </span>
                      ) : s.direction === 'lower' ? (
                        <span className="badge" style={{ color: '#dc2626', background: '#fef2f2', borderColor: '#fecaca' }}>
                          Negatif (-Alt)
                        </span>
                      ) : (
                        <span className="badge">Mum İçi</span>
                      )}
                    </td>
                    <td className="r mono" style={{ color: 'var(--muted)' }}>
                      {fmtPrice(s.rawPrice, Math.max(decimals, 3))}
                    </td>
                    <td className="r mono" style={{ fontWeight: 700 }}>
                      {fmtPrice(s.roundedPrice, decimals)}
                    </td>
                    <td className="r mono">
                      {fmtSigned(s.distFromCenter, 2)}{' '}
                      <span style={{ color: 'var(--muted)', fontSize: 11 }}>
                        ({fmtSigned(s.distFromCenterPct, 3, '%')})
                      </span>
                    </td>
                  </tr>
                ))}
                {filteredSources.length === 0 && (
                  <tr>
                    <td colSpan={10} style={{ textAlign: 'center', color: 'var(--muted)', padding: 24 }}>
                      Bu zaman diliminde kaynak mum bulunmuyor.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
