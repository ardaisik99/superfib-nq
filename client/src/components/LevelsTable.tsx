import React, { useMemo, useState } from 'react';
import { Eye } from 'lucide-react';
import { SuperFibLevel } from '../types/superfib';
import { fmtPrice, fmtSigned, TF_COLORS, TF_NAMES } from '../utils/format';

interface LevelsTableProps {
  levels: SuperFibLevel[];
  mode: 'classic' | 'weighted';
  currentPrice: number;
  decimals: number;
  onSelectLevel: (lv: SuperFibLevel) => void;
}

type TfViewFilter =
  | 'ALL'
  | 'TOP12'
  | 'M_ONLY'
  | 'W_ONLY'
  | 'D_ONLY'
  | 'D+W'
  | 'D+M'
  | 'W+M'
  | 'D+W+M';

type SortKey = 'strength' | 'price' | 'proximity' | 'timeframe';

export const LevelsTable: React.FC<LevelsTableProps> = ({
  levels,
  mode,
  currentPrice,
  decimals,
  onSelectLevel,
}) => {
  const [tfFilter, setTfFilter] = useState<TfViewFilter>('ALL');
  const [sortBy, setSortBy] = useState<SortKey>('strength');
  const [minScoreInput, setMinScoreInput] = useState<string>('');
  const [maxDistPctInput, setMaxDistPctInput] = useState<string>('');
  const [showAllRows, setShowAllRows] = useState<boolean>(false);

  const maxScore = useMemo(() => {
    if (levels.length === 0) return 1;
    return Math.max(...levels.map((l) => l.score), 0.1);
  }, [levels]);

  // Count confluence buckets for clean badge numbers
  const confCounts = useMemo(() => {
    const counts = { 'D+W': 0, 'D+M': 0, 'W+M': 0, 'D+W+M': 0 };
    for (const l of levels) {
      const c = l.confluenceType;
      if (c === 'D+W' || c === 'D+M' || c === 'W+M' || c === 'D+W+M') {
        counts[c]++;
      }
    }
    return counts;
  }, [levels]);

  const filtered = useMemo(() => {
    let arr = levels.slice();

    if (tfFilter === 'TOP12') {
      arr = arr.slice(0, 12);
    } else if (tfFilter === 'M_ONLY') {
      arr = arr.filter((l) =>
        mode === 'weighted' ? l.dominantTf === 'M' || (l.zM ?? 0) >= 1.0 : l.nM > 0
      );
    } else if (tfFilter === 'W_ONLY') {
      arr = arr.filter((l) =>
        mode === 'weighted' ? l.dominantTf === 'W' || (l.zW ?? 0) >= 1.0 : l.nW > 0
      );
    } else if (tfFilter === 'D_ONLY') {
      arr = arr.filter((l) =>
        mode === 'weighted' ? l.dominantTf === 'D' || (l.zD ?? 0) >= 1.0 : l.nD > 0
      );
    } else if (['D+W', 'D+M', 'W+M', 'D+W+M'].includes(tfFilter)) {
      arr = arr.filter((l) => l.confluenceType === tfFilter);
    }

    const minS = Number(minScoreInput);
    if (minScoreInput !== '' && Number.isFinite(minS)) {
      arr = arr.filter((l) => (mode === 'classic' ? (l.repeatCount ?? 0) >= minS : l.score >= minS));
    }

    const maxD = Number(maxDistPctInput);
    if (maxDistPctInput !== '' && Number.isFinite(maxD) && maxD > 0) {
      arr = arr.filter((l) => Math.abs(l.distPct) <= maxD);
    }

    if (sortBy === 'price') {
      arr.sort((a, b) => b.price - a.price);
    } else if (sortBy === 'proximity') {
      arr.sort((a, b) => Math.abs(a.distPct) - Math.abs(b.distPct));
    } else if (sortBy === 'timeframe') {
      const order = { M: 0, W: 1, D: 2 };
      arr.sort((a, b) => order[a.dominantTf] - order[b.dominantTf] || b.score - a.score);
    } else {
      arr.sort((a, b) => b.score - a.score || Math.abs(a.distPct) - Math.abs(b.distPct));
    }

    return arr;
  }, [levels, tfFilter, sortBy, minScoreInput, maxDistPctInput, mode]);

  const visibleRows = showAllRows ? filtered : filtered.slice(0, 40);

  // Determine where current price sits when sorted by price descending
  const dividerIndex =
    sortBy === 'price' ? visibleRows.findIndex((l) => l.price < currentPrice) : -1;

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title">
            {mode === 'weighted'
              ? 'Ağırlıklı SuperFib Bölgeleri Tablosu'
              : 'Klasik Tekrar Eden SuperFib Seviyeleri (2x – 6x+)'}
          </h2>
          <p className="card-sub">
            {mode === 'weighted'
              ? 'Dolgulu rozetler o zaman diliminin kendi ortalamasının belirgin şekilde (Z ≥ 1.0) üzerinde kümelendiğini gösterir. Her satıra tıklayarak tüm kaynak mumları inceleyin.'
              : 'Yalnızca kapanmış mumlardan üretilen ve tam fiyat eşleşmesi gösteren tekrar seviyeleri. Kaynak mumları görmek için herhangi bir satıra tıklayın.'}
          </p>
        </div>

        {/* Inline Numeric Filters */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <label className="field-inline">
            {mode === 'weighted' ? 'Min Güç:' : 'Min Tekrar:'}
            <input
              type="number"
              step={mode === 'weighted' ? '0.5' : '1'}
              min="0"
              placeholder={mode === 'weighted' ? '0.5' : '2'}
              value={minScoreInput}
              onChange={(e) => setMinScoreInput(e.target.value)}
              style={{ width: 66 }}
            />
          </label>
          <label className="field-inline">
            Maks Uzaklık (%):
            <input
              type="number"
              step="0.5"
              min="0.5"
              placeholder="10"
              value={maxDistPctInput}
              onChange={(e) => setMaxDistPctInput(e.target.value)}
              style={{ width: 66 }}
            />
          </label>
        </div>
      </div>

      {/* Filter & Confluence Strip (Section 6 & 7) */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 12,
          paddingBottom: 10,
          borderBottom: '1px solid var(--border)',
        }}
      >
        <div className="pill-strip">
          {(
            [
              { id: 'ALL', label: `Tümü (${levels.length})` },
              { id: 'TOP12', label: 'En Güçlü 12' },
              { id: 'M_ONLY', label: 'Aylık (M)' },
              { id: 'W_ONLY', label: 'Haftalık (W)' },
              { id: 'D_ONLY', label: 'Günlük (D)' },
              { id: 'D+W', label: `D+W (${confCounts['D+W']})` },
              { id: 'D+M', label: `D+M (${confCounts['D+M']})` },
              { id: 'W+M', label: `W+M (${confCounts['W+M']})` },
              { id: 'D+W+M', label: `D+W+M (${confCounts['D+W+M']})` },
            ] as Array<{ id: TfViewFilter; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              className={`filter-pill ${tfFilter === f.id ? 'active' : ''}`}
              onClick={() => setTfFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <div className="pill-strip">
          <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>Sırala:</span>
          {(
            [
              { id: 'strength', label: mode === 'weighted' ? 'Güce Göre' : 'Tekrara Göre' },
              { id: 'price', label: 'Fiyata Göre' },
              { id: 'proximity', label: 'Yakınlığa Göre' },
              { id: 'timeframe', label: 'Zaman Dilimi' },
            ] as Array<{ id: SortKey; label: string }>
          ).map((s) => (
            <button
              key={s.id}
              className={`filter-pill ${sortBy === s.id ? 'active' : ''}`}
              onClick={() => setSortBy(s.id)}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      {/* Levels Table */}
      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th className="r">#</th>
              <th>{mode === 'weighted' ? 'Bölge Merkezi & Aralık' : 'SuperFib Fiyatı'}</th>
              <th>Uzaklık</th>
              <th>{mode === 'weighted' ? 'Güç Puanı (M / W / D Katkı)' : 'Tekrar'}</th>
              <th>Bağımsız Mumlar (A · H · G)</th>
              <th>Çakışma &amp; Baskın TF</th>
              <th>En Yakın Kaynak Mum</th>
              <th className="r">İncele</th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map((lv, idx) => {
              const closestSrc = lv.sources[0];
              const isPriceDividerHere = sortBy === 'price' && dividerIndex === idx;
              const tierCls = lv.repeatTier ? `repeat-${lv.repeatTier.replace('+', '')}` : '';
              return (
                <React.Fragment key={lv.id}>
                  {isPriceDividerHere && (
                    <tr className="price-divider">
                      <td colSpan={8} className="mono">
                        ● GÜNCEL FİYAT: {fmtPrice(currentPrice, decimals)} — Yukarıda direnç, aşağıda destek bölgeleri
                      </td>
                    </tr>
                  )}
                  <tr className="clickable-row" onClick={() => onSelectLevel(lv)}>
                    <td className="r mono" style={{ color: 'var(--muted)', fontWeight: 600 }}>
                      {lv.rank}
                    </td>
                    <td>
                      <div className="mono" style={{ fontWeight: 700, fontSize: 14 }}>
                        {fmtPrice(lv.price, decimals)}
                      </div>
                      {mode === 'weighted' ? (
                        <div className="mono" style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {fmtPrice(lv.zoneLow, decimals)} – {fmtPrice(lv.zoneHigh, decimals)}
                        </div>
                      ) : (
                        <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                          {lv.side === 'resistance' ? 'Üst Seviye' : 'Alt Seviye'}
                        </div>
                      )}
                    </td>
                    <td className="mono">
                      <div className={lv.distPoints >= 0 ? 'pos' : 'neg'} style={{ fontWeight: 700 }}>
                        {fmtSigned(lv.distPct, 2, '%')}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--muted)' }}>
                        {fmtSigned(lv.distPoints, 2)} p
                      </div>
                    </td>
                    <td>
                      {mode === 'weighted' && lv.parts ? (
                        <div>
                          <div className="mono" style={{ fontWeight: 700, fontSize: 13 }}>
                            {lv.score.toFixed(2)}{' '}
                            <span style={{ fontSize: 10.5, fontWeight: 500, color: 'var(--muted)' }}>
                              ({lv.parts.M.toFixed(1)}+{lv.parts.W.toFixed(1)}+{lv.parts.D.toFixed(1)})
                            </span>
                          </div>
                          <div className="strength-bar">
                            <span
                              style={{
                                width: `${(lv.parts.M / maxScore) * 100}%`,
                                background: TF_COLORS.M,
                              }}
                              title={`Aylık katkı: ${lv.parts.M.toFixed(2)}`}
                            />
                            <span
                              style={{
                                width: `${(lv.parts.W / maxScore) * 100}%`,
                                background: TF_COLORS.W,
                              }}
                              title={`Haftalık katkı: ${lv.parts.W.toFixed(2)}`}
                            />
                            <span
                              style={{
                                width: `${(lv.parts.D / maxScore) * 100}%`,
                                background: TF_COLORS.D,
                              }}
                              title={`Günlük katkı: ${lv.parts.D.toFixed(2)}`}
                            />
                          </div>
                        </div>
                      ) : (
                        <span className={`repeat-badge ${tierCls}`}>
                          {lv.repeatCount}× ({lv.repeatTier})
                        </span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, flexWrap: 'nowrap' }}>
                        <span
                          className={`tf-chip ${
                            mode === 'weighted'
                              ? lv.activeChips?.M
                                ? 'on-M'
                                : ''
                              : lv.nM > 0
                              ? 'on-M'
                              : ''
                          }`}
                          title={`Aylık: ${lv.nM} farklı mum (${lv.totalM} projeksiyon)`}
                        >
                          A {lv.nM}
                        </span>
                        <span
                          className={`tf-chip ${
                            mode === 'weighted'
                              ? lv.activeChips?.W
                                ? 'on-W'
                                : ''
                              : lv.nW > 0
                              ? 'on-W'
                              : ''
                          }`}
                          title={`Haftalık: ${lv.nW} farklı mum (${lv.totalW} projeksiyon)`}
                        >
                          H {lv.nW}
                        </span>
                        <span
                          className={`tf-chip ${
                            mode === 'weighted'
                              ? lv.activeChips?.D
                                ? 'on-D'
                                : ''
                              : lv.nD > 0
                              ? 'on-D'
                              : ''
                          }`}
                          title={`Günlük: ${lv.nD} farklı mum (${lv.totalD} projeksiyon)`}
                        >
                          G {lv.nD}
                        </span>
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                        <span
                          style={{
                            fontSize: 12,
                            fontWeight: 700,
                            color: TF_COLORS[lv.dominantTf],
                          }}
                        >
                          {TF_NAMES[lv.dominantTf]}
                        </span>
                        {lv.confluenceType &&
                          lv.confluenceType.includes('+') && (
                            <span
                              className={`conf-tag ${
                                lv.confluenceType === 'D+W+M' ? 'triple' : ''
                              }`}
                            >
                              {lv.confluenceType}
                            </span>
                          )}
                      </div>
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--ink-secondary)', maxWidth: 230 }}>
                      {closestSrc ? (
                        <div>
                          <strong className="mono">{closestSrc.barLabel}</strong>{' '}
                          <span style={{ color: 'var(--muted)' }}>· {closestSrc.ratioLabel}</span>
                        </div>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td className="r">
                      <button
                        className="btn"
                        style={{ padding: '4px 8px', fontSize: 11.5 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelectLevel(lv);
                        }}
                      >
                        <Eye size={13} /> {lv.sources.length}
                      </button>
                    </td>
                  </tr>
                </React.Fragment>
              );
            })}

            {visibleRows.length === 0 && (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', color: 'var(--muted)', padding: 28 }}>
                  Seçilen filtrelerle eşleşen SuperFib seviyesi bulunamadı. Filtreleri gevşeterek tekrar deneyin.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {filtered.length > 40 && (
        <div style={{ textAlign: 'center', marginTop: 12 }}>
          <button className="btn" onClick={() => setShowAllRows((v) => !v)}>
            {showAllRows
              ? 'İlk 40 Seviyeyi Göster'
              : `Tüm ${filtered.length} Seviyeyi Göster`}
          </button>
        </div>
      )}
    </div>
  );
};
