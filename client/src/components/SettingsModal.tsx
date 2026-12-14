import React from 'react';
import { X } from 'lucide-react';
import { AnalyzeParams, InstrumentInfo } from '../types/superfib';

interface SettingsModalProps {
  open: boolean;
  onClose: () => void;
  params: AnalyzeParams;
  instrument: InstrumentInfo | null;
  onUpdate: <K extends keyof AnalyzeParams>(key: K, value: AnalyzeParams[K]) => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  open,
  onClose,
  params,
  instrument,
  onUpdate,
}) => {
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ width: 'min(780px, 100%)' }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800 }}>
              SuperFib Hesaplama &amp; Filtre Ayarları
            </h2>
            <p style={{ margin: '3px 0 0', fontSize: 12.5, color: 'var(--muted)' }}>
              Değişiklikler gerçek piyasa verisi üzerinden anında yeniden hesaplanır.
            </p>
          </div>
          <button className="btn" onClick={onClose}>
            <X size={15} /> Kapat
          </button>
        </div>

        <div className="modal-body">
          <div className="settings-panel" style={{ marginBottom: 0 }}>
            <div className="settings-group">
              <h4>Projeksiyon Katsayıları</h4>
              <div className="settings-row">
                <span>Katsayı Seti:</span>
                <select
                  value={params.preset}
                  onChange={(e) =>
                    onUpdate('preset', e.target.value as 'symmetric' | 'tt_vercel')
                  }
                >
                  <option value="symmetric">Standart Simetrik (0.25–6.00)</option>
                  <option value="tt_vercel">TT Vercel 45-Seviye Seti</option>
                </select>
              </div>
              <div className="settings-row">
                <span>Min / Max Katsayı:</span>
                <span style={{ display: 'flex', gap: 5 }}>
                  <input
                    type="number"
                    step="0.25"
                    min="0.25"
                    max="3"
                    value={params.minK}
                    onChange={(e) => onUpdate('minK', Number(e.target.value) || 0.25)}
                    style={{ width: 62 }}
                  />
                  <input
                    type="number"
                    step="0.25"
                    min="1"
                    max="10"
                    value={params.maxK}
                    onChange={(e) => onUpdate('maxK', Number(e.target.value) || 6)}
                    style={{ width: 62 }}
                  />
                </span>
              </div>
              <div className="settings-row">
                <span>Quadrant Adımı:</span>
                <select
                  value={params.step}
                  onChange={(e) =>
                    onUpdate('step', Number(e.target.value) === 0.5 ? 0.5 : 0.25)
                  }
                >
                  <option value={0.25}>0.25 (Varsayılan)</option>
                  <option value={0.5}>0.50</option>
                </select>
              </div>
              <div style={{ marginTop: 8 }}>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={params.includeInternal25}
                    onChange={(e) => onUpdate('includeInternal25', e.target.checked)}
                  />
                  İç 0.25
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={params.includeMidpoint}
                    onChange={(e) => onUpdate('includeMidpoint', e.target.checked)}
                  />
                  Midpoint (0.50)
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={params.includeInternal75}
                    onChange={(e) => onUpdate('includeInternal75', e.target.checked)}
                  />
                  İç 0.75
                </label>
              </div>
            </div>

            <div className="settings-group">
              <h4>Mod A — Klasik SuperFib</h4>
              <div className="settings-row">
                <span>Min Tekrar Kuralı:</span>
                <select
                  value={params.minRepeatMode}
                  onChange={(e) =>
                    onUpdate('minRepeatMode', e.target.value as 'auto' | 'manual')
                  }
                >
                  <option value="auto">Oto (TT 3 Ay Kuralı)</option>
                  <option value="manual">Manuel Seçim</option>
                </select>
              </div>
              {params.minRepeatMode === 'manual' && (
                <div className="settings-row">
                  <span>Min Tekrar:</span>
                  <select
                    value={params.manualMinRepeat}
                    onChange={(e) => onUpdate('manualMinRepeat', Number(e.target.value))}
                  >
                    {[2, 3, 4, 5, 6].map((n) => (
                      <option key={n} value={n}>
                        {n}x ve üzeri
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="settings-row">
                <span>Yuvarlama:</span>
                <select
                  value={params.roundingMode}
                  onChange={(e) =>
                    onUpdate('roundingMode', e.target.value as 'tick' | 'point' | 'none')
                  }
                >
                  <option value="tick">Tick ({instrument?.tickSize ?? 0.25})</option>
                  <option value="point">Tam Puan (1.00)</option>
                  <option value="none">Yuvarlama Yok (Ham)</option>
                </select>
              </div>
              <div className="settings-row">
                <span>Eşleştirme Toleransı (p):</span>
                <input
                  type="number"
                  step="0.25"
                  min="0"
                  max="5"
                  value={params.matchTolerancePoints}
                  onChange={(e) =>
                    onUpdate('matchTolerancePoints', Math.max(0, Number(e.target.value) || 0))
                  }
                  style={{ width: 72 }}
                />
              </div>
              <div style={{ marginTop: 6 }}>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={params.classicM}
                    onChange={(e) => onUpdate('classicM', e.target.checked)}
                  />
                  Aylık
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={params.classicW}
                    onChange={(e) => onUpdate('classicW', e.target.checked)}
                  />
                  Haftalık
                </label>
                <label className="check-row">
                  <input
                    type="checkbox"
                    checked={params.classicD}
                    onChange={(e) => onUpdate('classicD', e.target.checked)}
                  />
                  Günlük
                </label>
              </div>
            </div>

            <div className="settings-group">
              <h4>Mod B — Ağırlıklı Bölgeler</h4>
              <div className="settings-row">
                <span>Pencere Modu:</span>
                <select
                  value={params.windowMode}
                  onChange={(e) =>
                    onUpdate('windowMode', e.target.value as 'date_range' | 'tt_multi_window')
                  }
                >
                  <option value="tt_multi_window">TT Vercel Çoklu Pencere (30/60/90g · 1/2/3y · 4/5/6y)</option>
                  <option value="date_range">Seçili Tarih Aralığı (2024+)</option>
                </select>
              </div>
              <div className="settings-row">
                <span>Bölge Genişliği:</span>
                <select
                  value={params.widthMode}
                  onChange={(e) =>
                    onUpdate('widthMode', e.target.value as 'percent' | 'fixed')
                  }
                >
                  <option value="percent">Yüzde Bazlı (%0.15 — Doğrulanan)</option>
                  <option value="fixed">Sabit Puan Bazlı</option>
                </select>
              </div>
              {params.widthMode === 'percent' ? (
                <div className="settings-row">
                  <span>Genişlik (%):</span>
                  <input
                    type="number"
                    step="0.05"
                    min="0.05"
                    max="1"
                    value={params.tolPct}
                    onChange={(e) => onUpdate('tolPct', Number(e.target.value) || 0.15)}
                    style={{ width: 72 }}
                  />
                </div>
              ) : (
                <div className="settings-row">
                  <span>Sabit Puan:</span>
                  <input
                    type="number"
                    step="1"
                    min="0.25"
                    value={params.fixedWidthPoints}
                    onChange={(e) =>
                      onUpdate('fixedWidthPoints', Number(e.target.value) || 39)
                    }
                    style={{ width: 72 }}
                  />
                </div>
              )}
              <div className="settings-row">
                <span>Tarama Bandı (±%):</span>
                <input
                  type="number"
                  step="2"
                  min="5"
                  max="25"
                  value={params.bandPct}
                  onChange={(e) => onUpdate('bandPct', Number(e.target.value) || 12)}
                  style={{ width: 72 }}
                />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
