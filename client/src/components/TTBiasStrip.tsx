import React from 'react';
import {
  TrendingUp,
  TrendingDown,
  Scale,
  Star,
  ArrowRight,
  CheckCircle2,
} from 'lucide-react';
import { SuperFibLevel, TTModeResult } from '../types/superfib';
import { fmtDateTRShort, fmtPrice } from '../utils/format';

interface TTBiasStripProps {
  ttMode: TTModeResult;
  decimals: number;
  ttWindow: 'tt_video' | 'date_range';
  onChangeTTWindow: (w: 'tt_video' | 'date_range') => void;
  ttPrecision: 'scale' | 'exact';
  onChangeTTPrecision: (p: 'scale' | 'exact') => void;
  onSelectLevel: (lv: SuperFibLevel) => void;
  onOpenCorrelation: () => void;
}

export const TTBiasStrip: React.FC<TTBiasStripProps> = ({
  ttMode,
  decimals,
  ttWindow,
  onChangeTTWindow,
  ttPrecision,
  onChangeTTPrecision,
  onSelectLevel,
  onOpenCorrelation,
}) => {
  const { dailyBias, counts } = ttMode;
  const topDW = ttMode.levels.find((l) => l.isMajor) || ttMode.levels.find((l) => l.ttPool === 'D+W') || null;

  const biasColor =
    dailyBias.tone === 'bullish'
      ? '#089981'
      : dailyBias.tone === 'bearish'
      ? '#f23645'
      : '#d97706';

  const biasBg =
    dailyBias.tone === 'bullish'
      ? '#f0fdf9'
      : dailyBias.tone === 'bearish'
      ? '#fff5f6'
      : '#fffbeb';

  return (
    <section className="tt-strip-grid">
      {/* 1. Verified TT Daily Bias (3-Day High/Low State Machine) */}
      <div className="tt-strip-card" style={{ borderLeft: `4px solid ${biasColor}` }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 12,
              fontWeight: 800,
              padding: '3px 10px',
              borderRadius: 999,
              background: biasColor,
              color: '#ffffff',
            }}
          >
            {dailyBias.tone === 'bullish' ? (
              <TrendingUp size={13} />
            ) : dailyBias.tone === 'bearish' ? (
              <TrendingDown size={13} />
            ) : (
              <Scale size={13} />
            )}
            {dailyBias.biasLabel}
          </span>
          <span style={{ fontSize: 11, color: 'var(--muted)', fontWeight: 600 }}>
            TT 3-Gün High/Low Kuralı
          </span>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 8 }}>
          {dailyBias.recentDays.slice(-5).map((d) => {
            const bg =
              d.type === 'high_only'
                ? '#ecfdf5'
                : d.type === 'low_only'
                ? '#fef2f2'
                : '#f1f5f9';
            const fg =
              d.type === 'high_only'
                ? '#089981'
                : d.type === 'low_only'
                ? '#f23645'
                : '#475569';
            const shortLbl =
              d.type === 'high_only'
                ? 'H✓'
                : d.type === 'low_only'
                ? 'L✓'
                : d.type === 'inside'
                ? 'Ins'
                : 'Out';
            return (
              <span
                key={d.date}
                className="mono"
                title={`${d.date}: ${d.label} (H:${fmtPrice(d.high, decimals)} L:${fmtPrice(d.low, decimals)})`}
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  padding: '2px 6px',
                  borderRadius: 5,
                  background: bg,
                  color: fg,
                }}
              >
                {d.date.slice(5)} {shortLbl}
              </span>
            );
          })}
        </div>

        <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6, lineHeight: 1.4 }}>
          {dailyBias.caveat}
        </div>
      </div>

      {/* 2. Verified TT Separate Pools (Daily + Weekly + Major) & Window / Precision Switch */}
      <div className="tt-strip-card">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, flexWrap: 'wrap' }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--ink)' }}>
            TT Ayrı Havuzlar
          </span>
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            <div className="tt-win-seg">
              <button
                className={`tt-win-btn ${ttPrecision === 'scale' ? 'active' : ''}`}
                onClick={() => onChangeTTPrecision('scale')}
                title="NQ için tam puan (1p), ES/SPX için 0,25p, hisseler için orijinal 0,01 Excel eşleşmesi"
              >
                Ölçekli
              </button>
              <button
                className={`tt-win-btn ${ttPrecision === 'exact' ? 'active' : ''}`}
                onClick={() => onChangeTTPrecision('exact')}
                title="Tüm enstrümanlarda katı 0,01 milimetrik Excel eşleşmesi"
              >
                0,01 Ham
              </button>
            </div>
            <div className="tt-win-seg">
              <button
                className={`tt-win-btn ${ttWindow === 'tt_video' ? 'active' : ''}`}
                onClick={() => onChangeTTWindow('tt_video')}
                title="TT canlı trade videolarındaki pencere: ~5 Ay Günlük + 2 Yıl Haftalık"
              >
                5A G · 2Y H
              </button>
              <button
                className={`tt-win-btn ${ttWindow === 'date_range' ? 'active' : ''}`}
                onClick={() => onChangeTTWindow('date_range')}
                title="Seçili başlangıç tarihinden itibaren tüm aralık"
              >
                Tüm Aralık
              </button>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 8 }}>
          <span
            className="badge"
            style={{
              background: '#fffbeb',
              borderColor: '#fcd34d',
              color: '#b45309',
              cursor: topDW ? 'pointer' : 'default',
            }}
            onClick={() => topDW && onSelectLevel(topDW)}
            title="D+W Çakışması ve 4x+ Haftalık MAJOR kaleleri"
          >
            <Star size={11} /> MAJOR: <strong>{counts.major ?? counts.confluenceDW}</strong>
            {topDW && <span className="mono"> · {fmtPrice(topDW.price, decimals)}</span>}
          </span>
          <span className="badge" style={{ background: '#fef2f2', borderColor: '#fecaca', color: '#dc2626' }}>
            Weekly {ttMode.effectiveWeeklyMin}x+: <strong>{counts.weekly}</strong>
          </span>
          <span className="badge" style={{ background: '#eff6ff', borderColor: '#bfdbfe', color: '#1d4ed8' }}>
            Daily {ttMode.effectiveDailyMin}x+: <strong>{counts.daily}</strong>
          </span>
        </div>

        <div style={{ fontSize: 11.5, color: 'var(--muted)', marginTop: 6 }}>
          {ttMode.precisionUsed?.label || 'Milimetrik (0,01)'} ·{' '}
          <strong className="mono">{fmtDateTRShort(ttMode.effectiveRange.startDate)} – {fmtDateTRShort(ttMode.effectiveRange.endDate)}</strong> ({ttMode.barsUsed.D}g / {ttMode.barsUsed.W}h)
          {ttMode.autoRelaxedDaily && ' · 2x+ dahil'}
          {ttMode.autoEscalatedDaily && ` · Gürültü koruması: ${ttMode.effectiveDailyMin}x+`}
        </div>
      </div>

      {/* 3. Verified TT 3-Step Execution Checklist (from his live trade videos) */}
      <div className="tt-strip-card" style={{ background: biasBg }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 800, color: 'var(--ink)' }}>
            TT Üçlü Teyit Kontrolü (Videolardan)
          </span>
          <button
            className="ghost-btn active"
            style={{ padding: '2px 8px', fontSize: 11.5 }}
            onClick={onOpenCorrelation}
          >
            Korelasyon <ArrowRight size={12} />
          </button>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginTop: 6, fontSize: 11.5, color: 'var(--ink-secondary)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <CheckCircle2 size={13} color="#2563eb" />
            <span><strong>1.</strong> Daily (mavi) / Weekly (kırmızı) SuperFib — <strong>gövde (body)</strong> kırılımı</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <CheckCircle2 size={13} color="#7c3aed" />
            <span><strong>2.</strong> Haftalık <strong>Opsiyon EM / PWC / NWOG</strong> + Bumerang orta noktası</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <CheckCircle2 size={13} color="#089981" />
            <span><strong>3.</strong> <strong>NVDA · TSLA · SPX</strong> kendi SuperFib seviyelerinde uyum / SMT</span>
          </div>
        </div>
      </div>
    </section>
  );
};
