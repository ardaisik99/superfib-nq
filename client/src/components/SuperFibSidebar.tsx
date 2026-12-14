import React, { useMemo, useState } from 'react';
import { Layers, SlidersHorizontal, ArrowUpDown, Radio, Maximize2 } from 'lucide-react';
import { SuperFibLevel } from '../types/superfib';
import { fmtPrice, fmtSigned, TF_COLORS, TF_SHORT } from '../utils/format';

interface SuperFibSidebarProps {
  mode: 'tt' | 'classic' | 'weighted';
  levels: SuperFibLevel[];
  currentPrice: number;
  decimals: number;
  autoMinRepeat: number;
  minRepeatMode: 'auto' | 'manual';
  manualMinRepeat: number;
  onSelectClassicTier: (tierMode: 'auto' | 'manual', minRep: number) => void;
  onHoverLevel: (id: string | null) => void;
  onSelectLevel: (lv: SuperFibLevel) => void;
  onViewAllLevels: () => void;
  onOpenSettings: () => void;
}

type WeightedQuickFilter = 'ALL' | 'TOP12' | 'M' | 'W' | 'DWM';
type TTQuickFilter = 'ALL' | 'CONF' | 'W' | 'D';

export const SuperFibSidebar: React.FC<SuperFibSidebarProps> = ({
  mode,
  levels,
  currentPrice,
  decimals,
  autoMinRepeat,
  minRepeatMode,
  manualMinRepeat,
  onSelectClassicTier,
  onHoverLevel,
  onSelectLevel,
  onViewAllLevels,
  onOpenSettings,
}) => {
  const [sortAsc, setSortAsc] = useState<boolean>(false);
  const [wFilter, setWFilter] = useState<WeightedQuickFilter>('ALL');
  const [ttFilter, setTtFilter] = useState<TTQuickFilter>('ALL');

  const filteredPool = useMemo(() => {
    if (mode === 'tt') {
      if (ttFilter === 'CONF') {
        return levels.filter((l) => (l.ttPool && l.ttPool.includes('+')) || l.ttPool === 'M' || l.isMajor);
      }
      if (ttFilter === 'W') {
        return levels.filter((l) => l.ttPool === 'W' || l.ttPool === 'M' || (l.ttPool && l.ttPool.includes('W')));
      }
      if (ttFilter === 'D') {
        return levels.filter((l) => l.ttPool === 'D' || (l.ttPool && l.ttPool.includes('D')));
      }
      return levels;
    }
    if (mode === 'classic') return levels;
    if (wFilter === 'TOP12') {
      const near = levels.filter((l) => Math.abs(l.distPct) <= 4.5);
      if (near.length >= 12) return near.slice(0, 12);
      const ids = new Set(near.map((l) => l.id));
      return [...near, ...levels.filter((l) => !ids.has(l.id))].slice(0, 12);
    }
    if (wFilter === 'M') return levels.filter((l) => l.dominantTf === 'M' || (l.zM ?? 0) >= 1.0);
    if (wFilter === 'W') return levels.filter((l) => l.dominantTf === 'W' || (l.zW ?? 0) >= 1.0);
    if (wFilter === 'DWM') return levels.filter((l) => l.confluenceType === 'D+W+M' || l.confluenceType === 'W+M');
    return levels;
  }, [levels, mode, wFilter, ttFilter]);

  // Build a cleanly spaced, balanced ladder centered around currentPrice (~7 above, ~5 below)
  // Deduplicates levels that are within 0.35% of a stronger level so the ladder stays readable & useful!
  const { aboveRows, belowRows, highlightedIds } = useMemo(() => {
    const pickSpaced = (candidates: SuperFibLevel[], maxCount: number) => {
      // Prioritize highest score/repeat first, keeping minimum ~0.35% price separation so ladder isn't clogged by micro-duplicates
      const ranked = candidates.slice().sort((a, b) => b.score - a.score || Math.abs(a.distPct) - Math.abs(b.distPct));
      const picked: SuperFibLevel[] = [];
      for (const lv of ranked) {
        if (picked.every((p) => Math.abs(p.price - lv.price) / Math.max(1, lv.price) >= 0.0035)) {
          picked.push(lv);
          if (picked.length >= maxCount) break;
        }
      }
      // Also always guarantee the single nearest level to current price is included
      const nearest = candidates
        .slice()
        .sort((a, b) => Math.abs(a.price - currentPrice) - Math.abs(b.price - currentPrice))[0];
      if (nearest && !picked.some((p) => p.id === nearest.id)) {
        if (picked.length >= maxCount) picked.pop();
        picked.push(nearest);
      }
      return picked;
    };

    const above = pickSpaced(
      filteredPool.filter((l) => l.price >= currentPrice),
      7
    ).sort((a, b) => (sortAsc ? a.price - b.price : b.price - a.price));

    const below = pickSpaced(
      filteredPool.filter((l) => l.price < currentPrice),
      5
    ).sort((a, b) => (sortAsc ? a.price - b.price : b.price - a.price));

    const topIds = new Set(
      filteredPool
        .slice()
        .sort((a, b) => b.score - a.score)
        .slice(0, 14)
        .map((l) => l.id)
    );

    return { aboveRows: above, belowRows: below, highlightedIds: topIds };
  }, [filteredPool, currentPrice, sortAsc]);

  const renderRow = (lv: SuperFibLevel) => {
    const isStrong = highlightedIds.has(lv.id);
    const dotCol =
      mode === 'tt'
        ? lv.ttPool?.includes('+')
          ? '#d97706'
          : lv.ttPool === 'M'
          ? '#ea580c'
          : lv.ttPool === 'W'
          ? '#dc2626'
          : '#2563eb'
        : mode === 'classic'
        ? '#2563eb'
        : TF_COLORS[lv.dominantTf];
    return (
      <tr
        key={lv.id}
        className="ladder-row"
        onMouseEnter={() => onHoverLevel(lv.id)}
        onMouseLeave={() => onHoverLevel(null)}
        onClick={() => onSelectLevel(lv)}
        title="Kaynak mumları görmek için tıklayın"
      >
        <td className="ladder-px-cell mono">
          <span
            className="ladder-dot"
            style={{ background: isStrong || mode === 'tt' ? dotCol : 'transparent' }}
          />
          <div>
            <div style={{ fontWeight: 700, color: 'var(--ink)' }}>
              {fmtPrice(lv.price, decimals)}
            </div>
            {lv.weeklyHits && lv.weeklyHits.length > 0 && (
              <div className="ladder-hit-tag">{lv.weeklyHits[0]}</div>
            )}
          </div>
        </td>
        <td style={{ textAlign: 'center' }}>
          {mode === 'tt' ? (
            lv.ttPool?.includes('+') ? (
              <span
                className="sf-pill-mini"
                style={{ background: '#fffbeb', color: '#b45309', border: '1px solid #fcd34d' }}
              >
                {lv.ttPool} ★
              </span>
            ) : lv.ttPool === 'M' ? (
              <span
                className="sf-pill-mini"
                style={{ background: '#fff7ed', color: '#c2410c', border: '1px solid #fed7aa' }}
              >
                M {lv.repeatCount}x
              </span>
            ) : lv.ttPool === 'W' ? (
              <span
                className="sf-pill-mini"
                style={{
                  background: (lv.repeatCount || 2) >= 3 ? '#dc2626' : '#fef2f2',
                  color: (lv.repeatCount || 2) >= 3 ? '#ffffff' : '#dc2626',
                }}
              >
                W {lv.repeatCount}x
              </span>
            ) : (
              <span className={`sf-pill-mini ${(lv.repeatCount || 0) >= 4 ? 'strong' : ''}`}>
                D {lv.repeatCount}x
              </span>
            )
          ) : mode === 'classic' ? (
            <span className={`sf-pill-mini ${(lv.repeatCount || 0) >= 4 ? 'strong' : ''}`}>
              {lv.repeatCount}x
            </span>
          ) : (
            <span
              className="sf-pill-mini"
              style={{
                background: `${TF_COLORS[lv.dominantTf]}18`,
                color: TF_COLORS[lv.dominantTf],
              }}
            >
              {lv.score.toFixed(1)} · {TF_SHORT[lv.dominantTf]}
            </span>
          )}
        </td>
        <td
          className="r mono"
          style={{
            fontSize: 12,
            color: 'var(--muted)',
            fontWeight: 500,
          }}
        >
          {fmtSigned(lv.distPct, 2, '%')}
        </td>
      </tr>
    );
  };

  return (
    <aside className="sidebar-card">
      {/* Header */}
      <div className="sidebar-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Layers size={16} color="#2563eb" />
          <h3 className="sidebar-title">SuperFib seviyeleri</h3>
        </div>
        <button className="ghost-icon-btn" onClick={onOpenSettings} title="Ayarlar">
          <SlidersHorizontal size={15} />
        </button>
      </div>

      {/* Mode-specific Quick Filter Strip */}
      {mode === 'tt' ? (
        <div className="sidebar-seg">
          {(
            [
              { id: 'ALL', label: 'Tümü' },
              { id: 'CONF', label: 'Çakışma / 4x+' },
              { id: 'W', label: 'Weekly' },
              { id: 'D', label: 'Daily' },
            ] as Array<{ id: TTQuickFilter; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              className={`sseg-btn ${ttFilter === f.id ? 'active' : ''}`}
              onClick={() => setTtFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      ) : mode === 'classic' ? (
        <div className="sidebar-seg">
          <button
            className={`sseg-btn ${minRepeatMode === 'auto' ? 'active' : ''}`}
            onClick={() => onSelectClassicTier('auto', autoMinRepeat)}
          >
            Oto {autoMinRepeat}x
          </button>
          {[2, 3, 4, 5, 6].map((n) => (
            <button
              key={n}
              className={`sseg-btn ${
                minRepeatMode === 'manual' && manualMinRepeat === n ? 'active' : ''
              }`}
              onClick={() => onSelectClassicTier('manual', n)}
            >
              {n}x+
            </button>
          ))}
        </div>
      ) : (
        <div className="sidebar-seg">
          {(
            [
              { id: 'ALL', label: 'Tümü' },
              { id: 'TOP12', label: 'Top 12' },
              { id: 'M', label: 'Aylık' },
              { id: 'W', label: 'Haftalık' },
              { id: 'DWM', label: 'Çakışan' },
            ] as Array<{ id: WeightedQuickFilter; label: string }>
          ).map((f) => (
            <button
              key={f.id}
              className={`sseg-btn ${wFilter === f.id ? 'active' : ''}`}
              onClick={() => setWFilter(f.id)}
            >
              {f.label}
            </button>
          ))}
        </div>
      )}

      {/* Ladder Table */}
      <div className="ladder-scroll">
        <table className="ladder-table">
          <thead>
            <tr>
              <th>
                <button
                  className="th-sort-btn"
                  onClick={() => setSortAsc((v) => !v)}
                >
                  Fiyat <ArrowUpDown size={11} />
                </button>
              </th>
              <th style={{ textAlign: 'center' }}>
                {mode === 'tt' ? 'Havuz' : mode === 'classic' ? 'Tekrar' : 'Güç'}
              </th>
              <th className="r">Uzaklık</th>
            </tr>
          </thead>
          <tbody>
            {!sortAsc ? (
              <>
                {aboveRows.map(renderRow)}
                <tr className="ladder-live-row">
                  <td colSpan={2} className="mono">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Radio size={13} color="#089981" />
                      <strong>{fmtPrice(currentPrice, decimals)}</strong>
                    </span>
                  </td>
                  <td className="r" style={{ fontSize: 11.5, fontWeight: 600 }}>
                    Son fiyat
                  </td>
                </tr>
                {belowRows.map(renderRow)}
              </>
            ) : (
              <>
                {belowRows.map(renderRow)}
                <tr className="ladder-live-row">
                  <td colSpan={2} className="mono">
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Radio size={13} color="#089981" />
                      <strong>{fmtPrice(currentPrice, decimals)}</strong>
                    </span>
                  </td>
                  <td className="r" style={{ fontSize: 11.5, fontWeight: 600 }}>
                    Son fiyat
                  </td>
                </tr>
                {aboveRows.map(renderRow)}
              </>
            )}

            {aboveRows.length === 0 && belowRows.length === 0 && (
              <tr>
                <td colSpan={3} style={{ textAlign: 'center', color: 'var(--muted)', padding: 24 }}>
                  Bu filtrede seviye bulunamadı.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Bottom "Tüm seviyeler [count]" Action */}
      <button className="sidebar-footer-btn" onClick={onViewAllLevels}>
        <Maximize2 size={13} />
        <span>Tüm seviyeler</span>
        <span className="count-chip mono">{filteredPool.length}</span>
      </button>
    </aside>
  );
};
