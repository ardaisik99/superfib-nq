/**
 * Pure (browser-safe) Multi-Instrument SuperFib Correlation Matrix (NQ=F, NVDA, TSLA, ^GSPC).
 * Shared identically by Express server and static GitHub Pages browser mode.
 */

import { getInstrument } from './instruments.js';
import { normalizeDailyBars, buildWeeklyBars, buildMonthlyBars } from './bars.js';
import { computeWeightedSuperFib } from './weighted.js';
import { computeClassicSuperFib } from './classic.js';

export const CORRELATION_SYMBOLS = ['NQ=F', 'NVDA', 'TSLA', '^GSPC'];

export function buildCorrelationSnapshotFromSeries(
  seriesBySymbol,
  {
    startDate = '2024-01-01',
    endDate = null,
    mode = 'weighted',
    referenceLevelOverrides = {},
    projectionConfig = {},
    weightedConfig = {},
    classicConfig = {},
    now = new Date(),
  } = {}
) {
  const results = CORRELATION_SYMBOLS.map((sym) => {
    const inst = getInstrument(sym);
    const rawSeries = seriesBySymbol[sym];
    if (!rawSeries) {
      throw new Error(`${sym} verisi bulunamadı.`);
    }

    const { completed: allCompleted } = normalizeDailyBars(rawSeries.bars, inst.type, now);
    const effectiveEnd = endDate || allCompleted[allCompleted.length - 1]?.date || '2099-12-31';
    const inRangeDaily = allCompleted.filter((b) => b.date >= startDate && b.date <= effectiveEnd);
    const { completed: allWeekly } = buildWeeklyBars(allCompleted, inst.type, now);
    const { completed: allMonthly } = buildMonthlyBars(allCompleted, now);
    const inRangeWeekly = allWeekly.filter((b) => b.date >= startDate && b.date <= effectiveEnd);
    const inRangeMonthly = allMonthly.filter((b) => b.date >= startDate && b.date <= effectiveEnd);

    const lastCompletedBar =
      inRangeDaily[inRangeDaily.length - 1] || allCompleted[allCompleted.length - 1];
    const currentPrice = rawSeries.regularMarketPrice || lastCompletedBar?.close || 0;

    let levels = [];
    if (mode === 'classic') {
      const c = computeClassicSuperFib({
        dailyBars: inRangeDaily,
        weeklyBars: inRangeWeekly,
        monthlyBars: inRangeMonthly,
        refPrice: currentPrice,
        startDate,
        endDate: effectiveEnd,
        projectionConfig,
        minRepeatMode: classicConfig.minRepeatMode || 'auto',
        manualMinRepeat: classicConfig.manualMinRepeat || 3,
        matchTolerancePoints: classicConfig.matchTolerancePoints || 0,
        maxDistancePct: 12,
        tickSize: inst.tickSize,
      });
      levels = c.levels.slice(0, 25);
    } else {
      const w = computeWeightedSuperFib({
        dailyBars: inRangeDaily,
        weeklyBars: inRangeWeekly,
        monthlyBars: inRangeMonthly,
        allDailyBars: allCompleted,
        allWeeklyBars: allWeekly,
        allMonthlyBars: allMonthly,
        refPrice: currentPrice,
        windowMode: weightedConfig.windowMode || 'date_range',
        widthMode: weightedConfig.widthMode || 'percent',
        tolPct: weightedConfig.tolPct ?? 0.15,
        fixedWidthPoints: inst.defaultFixedZoneWidth,
        bandPct: 10,
        gridSize: 301,
        projectionConfig,
        tickSize: inst.tickSize,
      });
      levels = w.zones.slice(0, 25);
    }

    const majorPool = levels.slice(0, 12);
    const nearestUpper =
      majorPool.filter((l) => l.price > currentPrice).sort((a, b) => a.price - b.price)[0] ||
      levels.filter((l) => l.price > currentPrice).sort((a, b) => a.price - b.price)[0] ||
      null;

    const nearestLower =
      majorPool.filter((l) => l.price < currentPrice).sort((a, b) => b.price - a.price)[0] ||
      levels.filter((l) => l.price < currentPrice).sort((a, b) => b.price - a.price)[0] ||
      null;

    const customPx = Number(referenceLevelOverrides[sym]);
    let refLevel = null;
    if (Number.isFinite(customPx) && customPx > 0) {
      refLevel =
        levels.find((l) => Math.abs(l.price - customPx) <= inst.tickSize * 2) ||
        levels.slice().sort((a, b) => Math.abs(a.price - customPx) - Math.abs(b.price - customPx))[0] ||
        null;
    }
    if (!refLevel) {
      refLevel =
        majorPool
          .slice()
          .sort((a, b) => Math.abs(a.price - currentPrice) - Math.abs(b.price - currentPrice))[0] ||
        levels[0] ||
        null;
    }

    let positionVsRef = 'neutral';
    let distToRefPoints = null;
    let distToRefPct = null;
    let lastBarBreakStatus = 'Veri yok';
    let lastBarBrokeZone = false;

    if (refLevel && lastCompletedBar) {
      const zoneHi = refLevel.zoneHigh ?? refLevel.price;
      const zoneLo = refLevel.zoneLow ?? refLevel.price;
      distToRefPoints = Number((currentPrice - refLevel.price).toFixed(2));
      distToRefPct = Number((((currentPrice - refLevel.price) / refLevel.price) * 100).toFixed(2));
      if (currentPrice > zoneHi) positionVsRef = 'above';
      else if (currentPrice < zoneLo) positionVsRef = 'below';
      else positionVsRef = 'inside';

      const prevBar = inRangeDaily.length >= 2 ? inRangeDaily[inRangeDaily.length - 2] : null;
      if (prevBar) {
        if (prevBar.close <= zoneHi && lastCompletedBar.close > zoneHi) {
          lastBarBrokeZone = true;
          lastBarBreakStatus = 'Yukarı Kırılım (Son kapanış bölge üzerinde)';
        } else if (prevBar.close >= zoneLo && lastCompletedBar.close < zoneLo) {
          lastBarBrokeZone = true;
          lastBarBreakStatus = 'Aşağı Kırılım (Son kapanış bölge altında)';
        } else if (lastCompletedBar.low <= zoneHi && lastCompletedBar.high >= zoneLo) {
          lastBarBreakStatus = 'Bölge Test Edildi (Kırılım Yok / İçinde)';
        } else {
          lastBarBreakStatus = 'Kırılım Yok (Temas Etmedi)';
        }
      }
    }

    return {
      symbol: sym,
      name: inst.name,
      shortName: inst.shortName,
      exchange: inst.exchange,
      timezone: rawSeries.timezone,
      sessionNote: inst.sessionNote,
      marketState: rawSeries.marketState,
      marketTimeISO: rawSeries.regularMarketTimeISO,
      isStale: rawSeries.isStale,
      staleReason: rawSeries.staleReason,
      currentPrice: Number(currentPrice.toFixed(inst.decimals)),
      lastCompletedBar: lastCompletedBar
        ? {
            date: lastCompletedBar.date,
            open: lastCompletedBar.open,
            high: lastCompletedBar.high,
            low: lastCompletedBar.low,
            close: lastCompletedBar.close,
          }
        : null,
      nearestUpper: nearestUpper
        ? {
            price: nearestUpper.price,
            score: nearestUpper.score,
            repeatTier: nearestUpper.repeatTier || null,
            dominantTf: nearestUpper.dominantTf,
            distPoints: Number((nearestUpper.price - currentPrice).toFixed(2)),
            distPct: Number((((nearestUpper.price - currentPrice) / currentPrice) * 100).toFixed(2)),
          }
        : null,
      nearestLower: nearestLower
        ? {
            price: nearestLower.price,
            score: nearestLower.score,
            repeatTier: nearestLower.repeatTier || null,
            dominantTf: nearestLower.dominantTf,
            distPoints: Number((nearestLower.price - currentPrice).toFixed(2)),
            distPct: Number((((nearestLower.price - currentPrice) / currentPrice) * 100).toFixed(2)),
          }
        : null,
      referenceLevel: refLevel
        ? {
            price: refLevel.price,
            zoneLow: refLevel.zoneLow,
            zoneHigh: refLevel.zoneHigh,
            score: refLevel.score,
            repeatTier: refLevel.repeatTier || null,
            dominantTf: refLevel.dominantTf,
            rank: refLevel.rank,
          }
        : null,
      selectableLevels: levels.slice(0, 15).map((l) => ({
        price: l.price,
        score: l.score,
        repeatTier: l.repeatTier || null,
        dominantTf: l.dominantTf,
        rank: l.rank,
        distPct: l.distPct,
      })),
      positionVsRef,
      distToRefPoints,
      distToRefPct,
      lastBarBrokeZone,
      lastBarBreakStatus,
    };
  });

  const aboveCount = results.filter((r) => r.positionVsRef === 'above').length;
  const belowCount = results.filter((r) => r.positionVsRef === 'below').length;
  const insideCount = results.filter((r) => r.positionVsRef === 'inside').length;
  const openStates = new Set(results.map((r) => r.marketState?.code));
  const sessionMismatch = openStates.size > 1;

  let alignmentLabel = 'Karışık / Ayrışma (SMT Kontrolü)';
  let alignmentTone = 'neutral';
  if (aboveCount === results.length) {
    alignmentLabel = 'Tam Yukarı Uyum (4/4 Referans Üzerinde)';
    alignmentTone = 'above';
  } else if (belowCount === results.length) {
    alignmentLabel = 'Tam Aşağı Uyum (4/4 Referans Altında)';
    alignmentTone = 'below';
  } else if (aboveCount >= 3) {
    alignmentLabel = `Çoğunluk Yukarı (${aboveCount}/4 Referans Üzerinde)`;
    alignmentTone = 'above';
  } else if (belowCount >= 3) {
    alignmentLabel = `Çoğunluk Aşağı (${belowCount}/4 Referans Altında)`;
    alignmentTone = 'below';
  }

  const fmtN = (v) =>
    Number.isFinite(v)
      ? v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
      : '—';

  const aboveList = results.filter((r) => r.positionVsRef === 'above');
  const belowList = results.filter((r) => r.positionVsRef === 'below');
  const insideList = results.filter((r) => r.positionVsRef === 'inside');
  const nq = results.find((r) => r.symbol === 'NQ=F');
  const spx = results.find((r) => r.symbol === '^GSPC');
  const nvda = results.find((r) => r.symbol === 'NVDA');

  const brokeUp = results.filter((r) => r.lastBarBreakStatus.startsWith('Yukarı Kırılım'));
  const brokeDown = results.filter((r) => r.lastBarBreakStatus.startsWith('Aşağı Kırılım'));
  const joinNames = (arr) => arr.map((x) => x.shortName).join(', ');

  let bias = 'NEUTRAL';
  let biasLabel = 'Nötr / Ayrışma (SMT)';
  let tone = 'neutral';
  let headline = '';
  let summary = '';

  if (aboveCount === 4) {
    bias = 'BULLISH';
    biasLabel = 'Bullish Eğilim (4/4 Uyumlu)';
    tone = 'bullish';
    headline = 'Tüm enstrümanlar kendi referans SuperFib seviyelerinin üzerinde.';
    summary = `NQ, NVDA, TSLA ve SPX'in tamamı seçili SuperFib eşiklerinin üzerinde fiyatlanıyor${
      brokeUp.length > 0 ? ` (${joinNames(brokeUp)} tarafında son mumda yukarı kırılım teyidi var)` : ''
    }. Genel piyasa ve lokomotif teknoloji hisseleri aynı yönde olduğu için tablo alıcı (bullish) ağırlıklı görünüyor; tersine agresif short denemeleri yüksek risk taşır.`;
  } else if (aboveCount === 3) {
    bias = 'MILD_BULLISH';
    biasLabel = 'Ilımlı Bullish (3/4 Yukarıda)';
    tone = 'bullish';
    const lag = results.find((r) => r.positionVsRef !== 'above');
    headline = `${joinNames(aboveList)} referans üstünde; yalnızca ${lag?.shortName || '1 enstrüman'} geride.`;
    summary = `Çoğunluk (${joinNames(aboveList)}) referans SuperFib seviyelerinin üzerinde pozitif seyrediyor. ${
      lag
        ? `${lag.shortName} (${fmtN(lag.currentPrice)}) ise ${fmtN(lag.referenceLevel?.price)} eşiğinin ${
            lag.positionVsRef === 'inside' ? 'içinde' : 'altında'
          } kalarak hafif ayrışıyor.`
        : ''
    } Eğilim yukarı yönlü (bullish) olsa da geride kalan enstrümanın katılımı takip edilmeli.`;
  } else if (belowCount === 4) {
    bias = 'BEARISH';
    biasLabel = 'Bearish Eğilim (4/4 Uyumlu)';
    tone = 'bearish';
    headline = 'Tüm enstrümanlar kendi referans SuperFib seviyelerinin altında.';
    summary = `NQ, NVDA, TSLA ve SPX'in tamamı seçili SuperFib eşiklerinin altında seyrediyor${
      brokeDown.length > 0 ? ` (${joinNames(brokeDown)} tarafında son mumda aşağı kırılım görüldü)` : ''
    }. Satış baskısı endeks ve lider hisseler genelinde uyumlu olduğu için tablo satıcı (bearish) ağırlıklı; erken dip avı riskli olabilir.`;
  } else if (belowCount === 3) {
    bias = 'MILD_BEARISH';
    biasLabel = 'Ilımlı Bearish (3/4 Aşağıda)';
    tone = 'bearish';
    const strong = results.find((r) => r.positionVsRef !== 'below');
    headline = `${joinNames(belowList)} referans altında; yalnızca ${strong?.shortName || '1 enstrüman'} dirençli.`;
    summary = `Çoğunluk (${joinNames(belowList)}) kendi SuperFib seviyelerinin altında zayıf görünüm sergiliyor. ${
      strong
        ? `${strong.shortName} (${fmtN(strong.currentPrice)}) ise ${fmtN(strong.referenceLevel?.price)} seviyesinin ${
            strong.positionVsRef === 'inside' ? 'içinde' : 'üzerinde'
          } tutunarak ayrışıyor.`
        : ''
    } Eğilim aşağı yönlü (bearish); ancak güçlü kalan enstrümanın diğerlerini yukarı çekme ihtimali izlenmeli.`;
  } else {
    const slightBias =
      aboveCount > belowCount
        ? 'Hafif Bullish Ağırlıklı Karışık'
        : belowCount > aboveCount
        ? 'Hafif Bearish Ağırlıklı Karışık'
        : 'Tam Karışık / Kararsız';
    bias = 'NEUTRAL';
    biasLabel = `Nötr · ${slightBias}`;
    tone = 'neutral';

    const parts = [];
    if (aboveList.length > 0) parts.push(`${joinNames(aboveList)} referans üzerinde`);
    if (belowList.length > 0) parts.push(`${joinNames(belowList)} referans altında`);
    if (insideList.length > 0) parts.push(`${joinNames(insideList)} tam bölge içinde`);

    headline = `Enstrümanlar arasında net ayrışma (SMT) var: ${parts.join(', ')}.`;

    let divergenceDetail = '';
    if (spx && nq && spx.positionVsRef === 'above' && nq.positionVsRef === 'below') {
      divergenceDetail = ` SPX (${fmtN(spx.currentPrice)}) kendi SuperFib seviyesinin (${fmtN(
        spx.referenceLevel?.price
      )}) üzerine çıkmışken NQ (${fmtN(nq.currentPrice)}) ve ${
        nvda && nvda.positionVsRef === 'below' ? `NVDA (${fmtN(nvda.currentPrice)})` : 'teknoloji tarafı'
      } henüz kendi dirençlerinin altında kalmış.`;
    } else if (spx && nq && spx.positionVsRef === 'below' && nq.positionVsRef === 'above') {
      divergenceDetail = ` NQ (${fmtN(nq.currentPrice)}) kendi seviyesinin üstünde tutunurken SPX (${fmtN(
        spx.currentPrice
      )}) aşağıda kalmış.`;
    }

    summary = `Şu an tek yönlü güçlü bir bullish veya bearish teyit yok.${divergenceDetail} Bu tip ayrışmalarda acele yön seçmek yerine, NQ'nun kritik eşiğini kırıp diğerlerine katılması ya da önde gidenin sahte kırılımla geri dönmesi beklenir.`;
  }

  const bullets = [];
  if (nq?.referenceLevel) {
    bullets.push(
      `NQ Referans Durumu: Güncel ${fmtN(nq.currentPrice)}, referans ${fmtN(
        nq.referenceLevel.price
      )} seviyesinin ${
        nq.positionVsRef === 'above'
          ? 'üzerinde'
          : nq.positionVsRef === 'below'
          ? 'altında'
          : 'içinde'
      } (${nq.distToRefPct >= 0 ? '+' : ''}${nq.distToRefPct}%).`
    );
  }
  if (nq?.nearestUpper || nq?.nearestLower) {
    bullets.push(
      `NQ Kritik Takip Bandı: Yukarıda ${fmtN(nq.nearestUpper?.price)} (${
        nq.nearestUpper ? `+${nq.nearestUpper.distPct}%` : '—'
      }) üstü güçlenme, aşağıda ${fmtN(nq.nearestLower?.price)} (${
        nq.nearestLower ? `${nq.nearestLower.distPct}%` : '—'
      }) altı zayıflama alanıdır.`
    );
  }
  if (brokeUp.length > 0 || brokeDown.length > 0) {
    const bParts = [];
    if (brokeUp.length > 0) bParts.push(`Yukarı kırılım: ${joinNames(brokeUp)}`);
    if (brokeDown.length > 0) bParts.push(`Aşağı kırılım: ${joinNames(brokeDown)}`);
    bullets.push(`Son Kapanmış Günlük Mum Teyidi: ${bParts.join(' · ')}.`);
  } else {
    bullets.push(
      'Son Kapanmış Günlük Mum Teyidi: Hiçbir enstrüman son günlük kapanışta seçili referans bölgesini net kırarak terk etmedi.'
    );
  }
  if (sessionMismatch || !results.some((r) => r.marketState?.isOpen)) {
    bullets.push(
      'Zamanlama Notu: Hisseler ve SPX şu an ana seans dışında/kapalı olduğundan bu yorum son kapanış tablosunu yansıtır; canlı teyit için ABD seansını (17:30–00:00 TSİ) takip edin.'
    );
  }

  const latestFetchedAt =
    Object.values(seriesBySymbol)
      .map((s) => s?.fetchedAt)
      .filter(Boolean)
      .sort()
      .pop() || now.toISOString();

  return {
    mode,
    startDate,
    endDate,
    fetchedAt: latestFetchedAt,
    alignment: {
      label: alignmentLabel,
      tone: alignmentTone,
      aboveCount,
      belowCount,
      insideCount,
      total: results.length,
      sessionMismatch,
      sessionWarning: sessionMismatch
        ? 'Dikkat: NQ=F (CME Globex ~23s) ile NVDA, TSLA ve SPX (ABD RTH 09:30–16:00 ET) şu anda farklı seans durumlarında! Zaman damgalarını kontrol edin.'
        : 'Tüm enstrümanların seans durumu uyumlu. Yine de NQ=F (Globex) ile hisse/endeks kapanış saatleri arasındaki farkı dikkate alın.',
      disclaimer:
        'Korelasyon uyumu bir bağlam göstergesidir; tek başına garantili alım veya satım sinyali değildir.',
    },
    commentary: {
      bias,
      biasLabel,
      tone,
      headline,
      summary,
      bullets,
    },
    instruments: results,
  };
}
