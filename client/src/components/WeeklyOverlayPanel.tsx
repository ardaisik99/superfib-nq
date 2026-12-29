import React from 'react';
import { WeeklyFramework } from '../types/superfib';
import { fmtPrice, fmtSigned } from '../utils/format';

interface WeeklyOverlayPanelProps {
  weekly: WeeklyFramework;
  decimals: number;
  showEM: boolean;
  showPWC: boolean;
  showNWOG: boolean;
  showNDOG: boolean;
  enabledNdogDates: Record<string, boolean>;
  onToggleNdogDate: (date: string) => void;
  manualEmPoints: string;
  onChangeManualEm: (val: string) => void;
  emFormula: 'straddle_calibrated' | 'trading_days' | 'calendar_days';
  onChangeEmFormula: (val: 'straddle_calibrated' | 'trading_days' | 'calendar_days') => void;
}

export const WeeklyOverlayPanel: React.FC<WeeklyOverlayPanelProps> = ({
  weekly,
  decimals,
  showEM,
  showPWC,
  showNWOG,
  showNDOG,
  enabledNdogDates,
  onToggleNdogDate,
  manualEmPoints,
  onChangeManualEm,
  emFormula,
  onChangeEmFormula,
}) => {
  if (!showEM && !showPWC && !showNWOG && !showNDOG) return null;

  return (
    <div className="weekly-strip">
      {(showEM || showPWC) && (
        <div className="weekly-box" style={{ borderTop: '3px solid #7c3aed' }}>
          <h4>
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span>
                Haftalık Expected Move (EM) &amp; PWC · {weekly.selectedWeek?.weekKey || ''}
              </span>
              {weekly.em?.sourceType === 'em_week' && (
                <span className="badge badge-live" style={{ fontSize: 10.5 }}>
                  em-week.vercel.app (Canlı)
                </span>
              )}
              {weekly.em?.sourceType === 'options_chain' && (
                <span className="badge badge-live" style={{ fontSize: 10.5 }}>
                  OptionCharts.io (Haftalık)
                </span>
              )}
              {weekly.isUpcoming &&
                weekly.em?.sourceType !== 'em_week' &&
                weekly.em?.sourceType !== 'options_chain' && (
                  <span className="badge badge-live" style={{ fontSize: 10.5 }}>
                    Önümüzdeki Hafta Hazır
                  </span>
                )}
            </span>
            {weekly.em && (
              <span className="mono" style={{ fontSize: 11.5, color: '#6d28d9' }}>
                ±{fmtPrice(weekly.em.emPoints, 2)} p (±%{weekly.em.emPct.toFixed(2)})
              </span>
            )}
          </h4>

          {weekly.em ? (
            <>
              <div style={{ fontSize: 11.5, color: 'var(--muted)', marginBottom: 6 }}>
                Kaynak: <strong>{weekly.em.sourceLabel}</strong> ·{' '}
                <span className="mono">{weekly.em.formula}</span>
                {weekly.pwc?.source === 'em_week' &&
                  weekly.pwc.instrumentPrevClose != null &&
                  Math.abs(weekly.pwc.instrumentPrevClose - weekly.pwc.price) > 0.05 && (
                    <span>
                      {' '}
                      · Vadeli Cuma Kapanış ({weekly.pwc.instrumentPrevCloseDate}):{' '}
                      <strong className="mono">
                        {fmtPrice(weekly.pwc.instrumentPrevClose, decimals)}
                      </strong>
                    </span>
                  )}
              </div>

              <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap', marginBottom: 8 }}>
                <label className="field-inline" style={{ fontSize: 11.5 }}>
                  Manuel EM (puan):
                  <input
                    type="number"
                    step="0.25"
                    min="0"
                    placeholder="Otomatik"
                    value={manualEmPoints}
                    onChange={(e) => onChangeManualEm(e.target.value)}
                    style={{ width: 92, padding: '3px 7px', fontSize: 12 }}
                  />
                </label>
                {!manualEmPoints && weekly.em.sourceType === 'volatility' && (
                  <select
                    value={emFormula}
                    onChange={(e) =>
                      onChangeEmFormula(
                        e.target.value as 'straddle_calibrated' | 'trading_days' | 'calendar_days'
                      )
                    }
                    style={{ padding: '3px 7px', fontSize: 11.5 }}
                  >
                    <option value="straddle_calibrated">Straddle Kalibreli (×0,80)</option>
                    <option value="trading_days">√(5/252) Ham 1σ</option>
                    <option value="calendar_days">√(7/365) Takvim</option>
                  </select>
                )}
              </div>

              <div className="em-mini-grid">
                {weekly.em.levels.map((lv) => (
                  <div
                    key={lv.id}
                    className={`em-cell ${
                      lv.kind === 'primary' ? 'primary' : lv.kind === 'pwc' ? 'pwc' : ''
                    }`}
                  >
                    <div
                      style={{
                        fontWeight: 700,
                        color:
                          lv.kind === 'primary'
                            ? '#6d28d9'
                            : lv.kind === 'pwc'
                            ? '#b45309'
                            : 'var(--ink-secondary)',
                      }}
                    >
                      {lv.shortLabel}
                    </div>
                    <div className="mono" style={{ fontWeight: 700, fontSize: 12.5 }}>
                      {fmtPrice(lv.price, decimals)}
                    </div>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              Bu hafta için önceki hafta kapanışı (PWC) bulunamadığından EM hesaplanamadı.
            </div>
          )}
        </div>
      )}

      {showNWOG && (
        <div className="weekly-box" style={{ borderTop: '3px solid #0d9488' }}>
          <h4>
            <span>NWOG (Yeni Hafta Açılış Boşluğu)</span>
            {weekly.nwog && (
              <span className="mono" style={{ fontSize: 11.5, color: '#0f766e' }}>
                Gap: {fmtSigned(weekly.nwog.gapPoints, 2)} p ({fmtSigned(weekly.nwog.gapPct, 2, '%')})
              </span>
            )}
          </h4>
          {weekly.nwog ? (
            <div style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div style={{ color: 'var(--muted)', fontSize: 11.5 }}>
                {weekly.nwog.resolutionLabel}
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                <div className="em-cell">
                  <div style={{ color: 'var(--muted)' }}>Cuma Kapanış</div>
                  <div className="mono" style={{ fontWeight: 700 }}>
                    {fmtPrice(weekly.nwog.prevClose, decimals)}
                  </div>
                </div>
                <div className="em-cell" style={{ background: '#f0fdfa', borderColor: '#99f6e4' }}>
                  <div style={{ color: '#0f766e', fontWeight: 700 }}>CE (%50)</div>
                  <div className="mono" style={{ fontWeight: 800, color: '#0f766e' }}>
                    {fmtPrice(weekly.nwog.ce, decimals)}
                  </div>
                </div>
                <div className="em-cell">
                  <div style={{ color: 'var(--muted)' }}>Hafta Açılış</div>
                  <div className="mono" style={{ fontWeight: 700 }}>
                    {fmtPrice(weekly.nwog.openPrice, decimals)}
                  </div>
                </div>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <span className={`badge ${weekly.nwog.touchedCE ? 'badge-live' : ''}`}>
                  CE Test: {weekly.nwog.touchedCE ? 'Evet' : 'Hayır'}
                </span>
                <span className={`badge ${weekly.nwog.filledFull ? 'badge-live' : ''}`}>
                  Tam Kapanma: {weekly.nwog.filledFull ? 'Evet' : 'Hayır'}
                </span>
              </div>
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              {weekly.upcomingNote || 'NWOG verisi yok.'}
            </div>
          )}
        </div>
      )}

      {showNDOG && (
        <div className="weekly-box" style={{ borderTop: '3px solid #e11d48' }}>
          <h4>
            <span>NDOG (Günlük Açılış Boşlukları)</span>
            <span style={{ fontSize: 11, color: 'var(--muted)' }}>Gün bazlı aç/kapa</span>
          </h4>
          {weekly.ndogs.length > 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
              {weekly.ndogs.map((nd) => {
                const enabled = enabledNdogDates[nd.date] !== false;
                return (
                  <label
                    key={nd.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      background: enabled ? '#ffffff' : 'transparent',
                      border: '1px solid var(--border)',
                      borderRadius: 6,
                      padding: '4px 8px',
                      fontSize: 11.5,
                      cursor: 'pointer',
                      opacity: enabled ? 1 : 0.55,
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <input
                        type="checkbox"
                        checked={enabled}
                        onChange={() => onToggleNdogDate(nd.date)}
                      />
                      <strong>{nd.dayShort}</strong>
                      <span className="mono" style={{ color: 'var(--muted)' }}>
                        {nd.date.slice(5)}
                      </span>
                    </span>
                    <span className="mono" style={{ fontWeight: 700, color: '#be123c' }}>
                      CE {fmtPrice(nd.ce, decimals)}
                    </span>
                    <span
                      className="mono"
                      style={{ color: nd.gapPoints >= 0 ? '#089981' : '#f23645' }}
                    >
                      {fmtSigned(nd.gapPoints, 2)} p
                    </span>
                  </label>
                );
              })}
              <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                {weekly.ndogs[0].resolutionLabel}
              </div>
            </div>
          ) : (
            <div style={{ fontSize: 12, color: 'var(--muted)' }}>
              {weekly.upcomingNote || 'NDOG verisi yok.'}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
