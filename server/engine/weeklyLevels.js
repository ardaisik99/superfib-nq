/**
 * Weekly Expected Move (EM), Previous Week Close (PWC),
 * NWOG (New Week Opening Gap), and NDOG (New Day Opening Gap) engine.
 *
 * Designed around Turkish Trader (TT) & ICT institutional weekly framework:
 * - User can pick ANY week from 2024-01-01 to present.
 * - PWC = previous completed week's closing price.
 * - EM levels (toggleable):
 *     +2.0 EM, +1.5 EM, +1.0 EM (EM Top), +0.5 EM,
 *     PWC (0.0),
 *     -0.5 EM, -1.0 EM (EM Bottom), -1.5 EM, -2.0 EM
 *   Computed from real implied volatility (^VXN for NQ/QQQ, ^VIX for ES/SPX)
 *   or causal 20-day realized volatility (HV20) for stocks (NVDA/TSLA/SMH),
 *   with manual ThinkOrSwim EM override option.
 * - NWOG: Previous Friday close -> New week opening price (plus 50% CE midpoint).
 *   Uses exact 1-hour CME 17:00 ET -> 18:00 ET session bars when available (last 60 days),
 *   and transparently labels Daily OHLC fallback for older historical weeks.
 * - NDOG: Each trading day (Mon–Fri) of the chosen week: Prev Close -> Day Open + 50% CE.
 */

import { getWeekInfo, isWeekCompleted, toNewYorkParts } from './bars.js';
import { roundPrice } from './projections.js';
import { matchOptionExpForFriday, matchLockedOptionChartsWeek } from './optionsEmPure.js';
import { matchEmWeekForFriday } from './emWeekPure.js';

const TR_WEEKDAYS = {
  1: 'Pazartesi',
  2: 'Salı',
  3: 'Çarşamba',
  4: 'Perşembe',
  5: 'Cuma',
};

const TR_WEEKDAYS_SHORT = {
  1: 'Pzt',
  2: 'Sal',
  3: 'Çar',
  4: 'Per',
  5: 'Cum',
};

/**
 * Compute causal 20-trading-day annualized historical volatility (in %) up to targetDate.
 */
export function computeCausalHV20(dailyBars, targetDate) {
  const prior = dailyBars.filter((b) => b.date <= targetDate);
  if (prior.length < 10) return null;
  const slice = prior.slice(-21);
  const rets = [];
  for (let i = 1; i < slice.length; i++) {
    const r = Math.log(slice[i].close / slice[i - 1].close);
    if (Number.isFinite(r)) rets.push(r);
  }
  if (rets.length < 5) return null;
  const mean = rets.reduce((a, b) => a + b, 0) / rets.length;
  const variance = rets.reduce((a, r) => a + (r - mean) ** 2, 0) / (rets.length - 1);
  return Math.sqrt(variance * 252) * 100; // annualized %
}

/**
 * Look up the latest volatility index close on or before `targetDate` (strictly causal).
 */
export function lookupVolOnOrBefore(volBars, targetDate) {
  if (!volBars || volBars.length === 0) return null;
  let found = null;
  for (let i = volBars.length - 1; i >= 0; i--) {
    if (volBars[i].date <= targetDate && Number.isFinite(volBars[i].close)) {
      found = volBars[i];
      break;
    }
  }
  return found;
}

/**
 * Build a map of exact hourly CME/exchange session transitions (prev 16:00/17:00 ET close -> new session open)
 * from Yahoo Finance 1h bars when available.
 */
function buildHourlyTransitionMap(hourlyBars, instrumentType) {
  const transitions = new Map(); // tradingDate (YYYY-MM-DD) -> { prevClose, openPrice, prevTimeStr, openTimeStr }
  if (!hourlyBars || hourlyBars.length < 2) return transitions;

  // Group hourly bars into trading sessions
  // For CME futures: a new session opens at 18:00 ET on day D-1 (or Sun 18:00 ET for Mon) and closes at 16:59/17:00 ET on day D.
  // For Equities/Indices: session opens 09:30 ET and closes 16:00 ET on day D.
  const sorted = hourlyBars
    .filter((b) => b && Number.isFinite(b.open) && Number.isFinite(b.close))
    .sort((a, b) => a.timestamp - b.timestamp);

  if (instrumentType === 'FUTURE') {
    let lastSessionClose = null;
    let lastSessionCloseStr = null;
    let prevSessionDate = null;

    for (let i = 0; i < sorted.length; i++) {
      const b = sorted[i];
      const ny = toNewYorkParts(b.timestamp);
      // Determine CME trade date: bars at hour >= 18 belong to NEXT calendar day (or Monday if Sunday)
      let tradeDate = ny.dateStr;
      if (ny.hour >= 18) {
        const dt = new Date(`${ny.dateStr}T12:00:00Z`);
        dt.setUTCDate(dt.getUTCDate() + 1);
        tradeDate = dt.toISOString().slice(0, 10);
      }

      if (prevSessionDate && tradeDate !== prevSessionDate && lastSessionClose !== null) {
        if (!transitions.has(tradeDate)) {
          transitions.set(tradeDate, {
            prevClose: lastSessionClose,
            openPrice: b.open,
            prevTimeStr: lastSessionCloseStr,
            openTimeStr: `${ny.dateStr} ${String(ny.hour).padStart(2, '0')}:${String(ny.minute).padStart(2, '0')} ET`,
          });
        }
      }

      lastSessionClose = b.close;
      lastSessionCloseStr = `${ny.dateStr} ${String(ny.hour).padStart(2, '0')}:${String(ny.minute).padStart(2, '0')} ET`;
      prevSessionDate = tradeDate;
    }
  } else {
    let lastClose = null;
    let lastCloseStr = null;
    let prevDate = null;

    for (const b of sorted) {
      const ny = toNewYorkParts(b.timestamp);
      if (prevDate && ny.dateStr !== prevDate && lastClose !== null) {
        if (!transitions.has(ny.dateStr)) {
          transitions.set(ny.dateStr, {
            prevClose: lastClose,
            openPrice: b.open,
            prevTimeStr: lastCloseStr,
            openTimeStr: `${ny.dateStr} ${String(ny.hour).padStart(2, '0')}:${String(ny.minute).padStart(2, '0')} ET`,
          });
        }
      }
      lastClose = b.close;
      lastCloseStr = `${ny.dateStr} ${String(ny.hour).padStart(2, '0')}:${String(ny.minute).padStart(2, '0')} ET`;
      prevDate = ny.dateStr;
    }
  }

  return transitions;
}

/**
 * Helper: add calendar days to a YYYY-MM-DD string in pure UTC.
 */
function addDaysUTC(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(
    dt.getUTCDate()
  ).padStart(2, '0')}`;
}

/**
 * List all available trading weeks within the daily dataset (from `startDate` onwards).
 * When the latest trading week in the dataset has already closed (e.g. Friday after close / weekend),
 * automatically prepends the UPCOMING week (`isUpcoming: true`) so weekend prep for next week's
 * PWC + Expected Move works seamlessly!
 */
export function listAvailableWeeks(
  dailyBars,
  startDate = '2024-01-01',
  instrumentType = 'FUTURE',
  nowDate = new Date()
) {
  const weekMap = new Map();
  for (const bar of dailyBars) {
    if (bar.date < startDate) continue;
    const wi = getWeekInfo(bar.date);
    if (!weekMap.has(wi.weekKey)) {
      weekMap.set(wi.weekKey, {
        weekKey: wi.weekKey,
        mondayDate: wi.mondayDate,
        fridayDate: wi.fridayDate,
        bars: [],
      });
    }
    weekMap.get(wi.weekKey).bars.push(bar);
  }

  const list = Array.from(weekMap.values())
    .sort((a, b) => b.mondayDate.localeCompare(a.mondayDate)) // newest first
    .map((w) => ({
      weekKey: w.weekKey,
      startDate: w.bars[0].date,
      endDate: w.bars[w.bars.length - 1].date,
      mondayDate: w.mondayDate,
      fridayDate: w.fridayDate,
      tradingDays: w.bars.length,
      isUpcoming: false,
      label: `${w.weekKey} (${w.bars[0].date} → ${w.bars[w.bars.length - 1].date})`,
    }));

  // If the newest week in data has already closed as of `nowDate`, prepend Upcoming Week!
  if (list.length > 0) {
    const newest = list[0];
    if (isWeekCompleted(newest.fridayDate, instrumentType, nowDate)) {
      const nextMon = addDaysUTC(newest.mondayDate, 7);
      const nextInfo = getWeekInfo(nextMon);
      list.unshift({
        weekKey: nextInfo.weekKey,
        startDate: nextInfo.mondayDate,
        endDate: nextInfo.fridayDate,
        mondayDate: nextInfo.mondayDate,
        fridayDate: nextInfo.fridayDate,
        tradingDays: 0,
        isUpcoming: true,
        label: `${nextInfo.weekKey} (${nextInfo.mondayDate} → ${nextInfo.fridayDate}) · Önümüzdeki Hafta`,
      });
    }
  }

  return list;
}

/**
 * Compute Weekly EM (+0.5/+1/+1.5/+2 & -0.5/-1/-1.5/-2), PWC, NWOG, and daily NDOGs
 * for a requested `weekKey` (defaults to upcoming week on weekends, or active week on weekdays).
 */
export function computeWeeklyFramework({
  allDailyBars = [],
  hourlyBars = [],
  volBars = [],
  emWeekData = null, // Secondary fallback board from https://em-week.vercel.app/
  optionsEmData = null, // Primary live OptionCharts.io real options-chain expirations
  weeklyOptionChartsSnapshots = null, // Primary locked weekly OptionCharts.io snapshots
  instrument,
  selectedWeekKey = null,
  startDate = '2024-01-01',
  emFormula = 'straddle_calibrated', // 'straddle_calibrated' | 'trading_days' | 'calendar_days'
  manualEmPoints = null,
  nowDate = new Date(),
}) {
  const instType = instrument?.type || 'FUTURE';
  const availableWeeks = listAvailableWeeks(allDailyBars, startDate, instType, nowDate);
  if (availableWeeks.length === 0) {
    return {
      availableWeeks: [],
      selectedWeek: null,
      weekBarsCount: 0,
      isUpcoming: false,
      upcomingNote: null,
      pwc: null,
      em: null,
      nwog: null,
      ndogs: [],
    };
  }

  const targetWeekMeta =
    availableWeeks.find((w) => w.weekKey === selectedWeekKey) || availableWeeks[0];

  const isUpcoming = Boolean(targetWeekMeta.isUpcoming);

  // Extract all daily bars belonging to the selected week
  const weekBars = isUpcoming
    ? []
    : allDailyBars.filter((b) => getWeekInfo(b.date).weekKey === targetWeekMeta.weekKey);

  let prevWeekLastBar = null;
  let firstWeekBar = null;
  let firstIdx = -1;

  // Strictly select the final trading bar BEFORE the selected week's Monday (guaranteed Friday close of previous week,
  // NEVER Sunday/Monday's new-week opening candle!).
  const priorBars = allDailyBars.filter((b) => b.date < targetWeekMeta.mondayDate);
  prevWeekLastBar = priorBars.length > 0 ? priorBars[priorBars.length - 1] : null;

  if (!isUpcoming && weekBars.length > 0) {
    firstWeekBar = weekBars[0];
    firstIdx = allDailyBars.findIndex((b) => b.date === firstWeekBar.date);
  }

  const tickSize = instrument?.tickSize || 0.25;
  const decimals = instrument?.decimals ?? 2;
  const hourlyTransitions = buildHourlyTransitionMap(hourlyBars, instType);

  // Check primary OptionCharts.io weekly EM:
  // 1) Locked start-of-week OptionCharts snapshot (full-week Mon–Fri anchor, NEVER decays mid-week!)
  // 2) Live OptionCharts.io full-week row (dte >= 3, or when em-week fallback isn't available)
  const matchedLockedOc = matchLockedOptionChartsWeek(
    weeklyOptionChartsSnapshots,
    instrument?.symbol,
    targetWeekMeta.weekKey,
    targetWeekMeta.fridayDate
  );
  const rawLiveOc =
    !matchedLockedOc && optionsEmData && optionsEmData.expirations?.length > 0
      ? matchOptionExpForFriday(optionsEmData.expirations, targetWeekMeta.fridayDate)
      : null;
  const matchedEmWeekCandidate = !matchedLockedOc
    ? matchEmWeekForFriday(emWeekData, instrument?.symbol, targetWeekMeta.fridayDate)
    : null;
  // Never let a mid-week decayed 0–2 DTE live OptionCharts row override a start-of-week full EM anchor!
  const useLiveOcOverEmWeek = Boolean(rawLiveOc && (rawLiveOc.dte >= 3 || !matchedEmWeekCandidate));
  const matchedLiveOc = useLiveOcOverEmWeek ? rawLiveOc : null;
  const matchedEmWeek = !matchedLockedOc && !matchedLiveOc ? matchedEmWeekCandidate : null;

  // --- 1. PWC (Previous Week Close) ---
  // Uses official Friday close (prevWeekLastBar) when OptionCharts.io or Yahoo drives EM;
  // falls back to em-week.vercel.app anchor only when em-week fallback is active.
  const pwcRawBase = matchedEmWeek
    ? matchedEmWeek.pwcRaw
    : prevWeekLastBar
    ? prevWeekLastBar.close
    : null;

  const pwc =
    pwcRawBase !== null
      ? {
          price: Number(pwcRawBase.toFixed(decimals)),
          rawPrice: pwcRawBase,
          date: matchedEmWeek?.anchor || prevWeekLastBar?.date || targetWeekMeta.mondayDate,
          label: matchedEmWeek
            ? `PWC · em-week.vercel.app ${matchedEmWeek.boardSymbol} (${matchedEmWeek.anchor || prevWeekLastBar?.date || ''})`
            : `PWC (${prevWeekLastBar.date})`,
          source: matchedEmWeek ? 'em_week' : 'yahoo_daily',
          instrumentPrevClose:
            prevWeekLastBar && Number.isFinite(prevWeekLastBar.close)
              ? Number(prevWeekLastBar.close.toFixed(decimals))
              : null,
          instrumentPrevCloseDate: prevWeekLastBar?.date || null,
        }
      : null;

  // --- 2. Expected Move (EM) Levels ---
  // Priority order:
  //   1. User Manual EM override (exact custom points)
  //   2. Live https://em-week.vercel.app/ board (exact PWC + EM for NDX/NQ, SPX/ES, QQQ, NVDA, SMH)
  //   3. Real live Options-Chain Expected Move from OptionCharts.io (e.g., TSLA or other active expiries)
  //   4. Fallback for expired historical weeks: Straddle-calibrated ^VXN / ^VIX / HV20
  let em = null;
  if (pwc) {
    let emPoints = null;
    let ivPct = null;
    let ivDate = null;
    let sourceLabel = '';
    let formulaUsed = '';
    let sourceType = 'volatility'; // 'manual' | 'em_week' | 'options_chain' | 'volatility'
    let isManual = false;
    let optionExpDate = null;

    // Black-Scholes ATM straddle factor sqrt(2/pi) ≈ 0.79788456 aligns raw IV to real straddle EM
    const STRADDLE_FACTOR = Math.sqrt(2 / Math.PI);
    const sqrtFactor =
      emFormula === 'calendar_days'
        ? Math.sqrt(7 / 365)
        : emFormula === 'trading_days'
        ? Math.sqrt(5 / 252)
        : Math.sqrt(5 / 252) * STRADDLE_FACTOR;

    if (Number.isFinite(Number(manualEmPoints)) && Number(manualEmPoints) > 0) {
      emPoints = Number(manualEmPoints);
      sourceLabel = 'Manuel EM Girişi (Kullanıcı)';
      formulaUsed = 'Manuel Sabit Puan';
      sourceType = 'manual';
      isManual = true;
    } else if (matchedLockedOc) {
      emPoints = matchedLockedOc.usePctScaling
        ? pwc.price * (matchedLockedOc.emPct / 100)
        : matchedLockedOc.emDollars;
      ivPct = matchedLockedOc.ivPct;
      ivDate = matchedLockedOc.expDate;
      optionExpDate = matchedLockedOc.expDate;
      sourceType = 'options_chain';
      sourceLabel = `OptionCharts.io Haftalık Opsiyon Zinciri (${matchedLockedOc.ocSymbol} · Vade: ${matchedLockedOc.expDate} · ${matchedLockedOc.expType} · IV %${matchedLockedOc.ivPct})`;
      formulaUsed = matchedLockedOc.usePctScaling
        ? `PWC × OptionCharts EM (%${matchedLockedOc.emPct})`
        : `OptionCharts ATM Straddle (±$${matchedLockedOc.emDollars})`;
    } else if (matchedLiveOc) {
      emPoints = optionsEmData.usePctScaling
        ? pwc.price * (matchedLiveOc.emPct / 100)
        : matchedLiveOc.emDollars;
      ivPct = matchedLiveOc.ivPct;
      ivDate = matchedLiveOc.expDate;
      optionExpDate = matchedLiveOc.expDate;
      sourceType = 'options_chain';
      sourceLabel = `OptionCharts.io Canlı Opsiyon Zinciri (${optionsEmData.ocSymbol} · Vade: ${matchedLiveOc.expDate} · ${matchedLiveOc.expType} · IV %${matchedLiveOc.ivPct})`;
      formulaUsed = optionsEmData.usePctScaling
        ? `PWC × OptionCharts EM (%${matchedLiveOc.emPct})`
        : `OptionCharts ATM Straddle (±$${matchedLiveOc.emDollars})`;
    } else if (matchedEmWeek) {
      emPoints = matchedEmWeek.emRaw;
      ivPct = matchedEmWeek.ivPct;
      ivDate = matchedEmWeek.anchor;
      optionExpDate = matchedEmWeek.expiry;
      sourceType = 'em_week';
      sourceLabel = `em-week.vercel.app (${matchedEmWeek.boardSymbol} · Vade: ${matchedEmWeek.expiry}${
        matchedEmWeek.ivPct !== null ? ` · IV %${matchedEmWeek.ivPct}` : ''
      })`;
      formulaUsed = `em-week.vercel.app PWC (${Number(matchedEmWeek.pwcRaw.toFixed(decimals))}) ± ${Number(
        matchedEmWeek.emRaw.toFixed(2)
      )}`;
    }

    if (emPoints === null && instrument?.volSymbol && volBars && volBars.length > 0) {
      const vb = lookupVolOnOrBefore(volBars, pwc.date);
      if (vb) {
        ivPct = Number(vb.close.toFixed(2));
        ivDate = vb.date;
        emPoints = pwc.price * (vb.close / 100) * sqrtFactor;
        sourceLabel = `${instrument.volLabel} (${vb.date}: %${ivPct}) · Geçmiş Hafta Tahmini`;
        formulaUsed =
          emFormula === 'calendar_days'
            ? 'PWC × IV × √(7/365)'
            : emFormula === 'trading_days'
            ? 'PWC × IV × √(5/252)'
            : 'PWC × IV × √(5/252) × 0,80 (Straddle Kalibreli)';
      }
    }

    if (emPoints === null) {
      const hv = computeCausalHV20(allDailyBars, pwc.date);
      if (hv !== null) {
        ivPct = Number(hv.toFixed(2));
        ivDate = pwc.date;
        emPoints = pwc.price * (hv / 100) * sqrtFactor;
        sourceLabel = `20-Günlük Gerçekleşen Volatilite HV20 (%${ivPct}) · Geçmiş Hafta Tahmini`;
        formulaUsed =
          emFormula === 'calendar_days'
            ? 'PWC × HV20 × √(7/365)'
            : emFormula === 'trading_days'
            ? 'PWC × HV20 × √(5/252)'
            : 'PWC × HV20 × √(5/252) × 0,80 (Straddle Kalibreli)';
      }
    }

    if (emPoints !== null && emPoints > 0) {
      const emRounded = roundPrice(emPoints, tickSize, 'tick');
      const multipliers = [
        { k: 2.0, id: '+2.0', label: '+2.0 EM', shortLabel: '+2.0 EM', kind: 'ext' },
        { k: 1.5, id: '+1.5', label: '+1.5 EM', shortLabel: '+1.5 EM', kind: 'ext' },
        { k: 1.0, id: '+1.0', label: 'EM Top (+1.0)', shortLabel: 'EM Top', kind: 'primary' },
        { k: 0.5, id: '+0.5', label: '+0.5 EM', shortLabel: '+0.5 EM', kind: 'mid' },
        { k: 0.0, id: '0.0', label: 'PWC (0.0)', shortLabel: 'PWC', kind: 'pwc' },
        { k: -0.5, id: '-0.5', label: '-0.5 EM', shortLabel: '-0.5 EM', kind: 'mid' },
        { k: -1.0, id: '-1.0', label: 'EM Bottom (-1.0)', shortLabel: 'EM Bottom', kind: 'primary' },
        { k: -1.5, id: '-1.5', label: '-1.5 EM', shortLabel: '-1.5 EM', kind: 'ext' },
        { k: -2.0, id: '-2.0', label: '-2.0 EM', shortLabel: '-2.0 EM', kind: 'ext' },
      ];

      const levels = multipliers.map((m) => {
        const raw = (pwc.rawPrice ?? pwc.price) + emPoints * m.k;
        const displayPrice =
          sourceType === 'em_week'
            ? Number(raw.toFixed(decimals))
            : roundPrice(raw, tickSize, 'tick');
        return {
          ...m,
          rawPrice: Number(raw.toFixed(4)),
          price: displayPrice,
          offsetPoints: Number((emPoints * m.k).toFixed(2)),
          offsetPct: Number((((emPoints * m.k) / (pwc.rawPrice ?? pwc.price)) * 100).toFixed(2)),
        };
      });

      em = {
        pwcPrice: pwc.price,
        pwcDate: pwc.date,
        emPoints: Number(emPoints.toFixed(2)),
        emPointsRounded: emRounded,
        emPct: Number(((emPoints / pwc.price) * 100).toFixed(2)),
        ivPct,
        ivDate,
        optionExpDate,
        sourceType,
        formula: formulaUsed,
        sourceLabel,
        isManual,
        levels,
      };
    }
  }

  // --- 3. NWOG (New Week Opening Gap) for selected week ---
  let nwog = null;
  if (prevWeekLastBar && firstWeekBar) {
    const tr = hourlyTransitions.get(firstWeekBar.date);
    const prevClose = tr ? tr.prevClose : prevWeekLastBar.close;
    const openPrice = tr ? tr.openPrice : firstWeekBar.open;
    const high = Math.max(prevClose, openPrice);
    const low = Math.min(prevClose, openPrice);
    const ce = (high + low) / 2;
    const gapPoints = openPrice - prevClose;
    const gapPct = (gapPoints / prevClose) * 100;

    // Check whether price filled CE or full gap during the selected week
    const weekHigh = Math.max(...weekBars.map((b) => b.high));
    const weekLow = Math.min(...weekBars.map((b) => b.low));
    const touchedCE = weekLow <= ce && weekHigh >= ce;
    const filledFull =
      gapPoints > 0 ? weekLow <= prevClose : gapPoints < 0 ? weekHigh >= prevClose : true;

    nwog = {
      weekKey: targetWeekMeta.weekKey,
      startDate: firstWeekBar.date,
      endDate: weekBars[weekBars.length - 1].date,
      prevCloseDate: prevWeekLastBar.date,
      prevClose: Number(prevClose.toFixed(4)),
      openPrice: Number(openPrice.toFixed(4)),
      high: Number(high.toFixed(4)),
      low: Number(low.toFixed(4)),
      ce: roundPrice(ce, tickSize, 'tick'),
      ceRaw: Number(ce.toFixed(4)),
      gapPoints: Number(gapPoints.toFixed(2)),
      gapAbsPoints: Number(Math.abs(gapPoints).toFixed(2)),
      gapPct: Number(gapPct.toFixed(3)),
      direction: gapPoints > 0 ? 'up' : gapPoints < 0 ? 'down' : 'flat',
      touchedCE,
      filledFull,
      resolution: tr ? 'hourly_session' : 'daily_ohlc',
      resolutionLabel: tr
        ? `1s Seans Geçişi (${tr.prevTimeStr} → ${tr.openTimeStr})`
        : 'Günlük OHLC Yaklaşımı (Önceki Cuma Kapanışı → Yeni Hafta Açılışı)',
    };
  }

  // --- 4. NDOG (New Day Opening Gaps) for every trading day Mon–Fri of the selected week ---
  const ndogs = [];
  for (let i = 0; i < weekBars.length; i++) {
    const bar = weekBars[i];
    const globalIdx = firstIdx + i;
    if (globalIdx <= 0) continue;
    const prevBar = allDailyBars[globalIdx - 1];
    const wi = getWeekInfo(bar.date);
    const tr = hourlyTransitions.get(bar.date);

    const prevClose = tr ? tr.prevClose : prevBar.close;
    const openPrice = tr ? tr.openPrice : bar.open;
    const high = Math.max(prevClose, openPrice);
    const low = Math.min(prevClose, openPrice);
    const ce = (high + low) / 2;
    const gapPoints = openPrice - prevClose;
    const gapPct = (gapPoints / prevClose) * 100;

    // Check whether subsequent bars in the week (including bar itself) filled CE/full
    const remaining = weekBars.slice(i);
    const remHigh = Math.max(...remaining.map((b) => b.high));
    const remLow = Math.min(...remaining.map((b) => b.low));
    const touchedCE = remLow <= ce && remHigh >= ce;
    const filledFull =
      gapPoints > 0 ? remLow <= prevClose : gapPoints < 0 ? remHigh >= prevClose : true;

    ndogs.push({
      id: `ndog-${bar.date}`,
      date: bar.date,
      prevDate: prevBar.date,
      dayOfWeek: wi.dayOfWeek,
      dayName: TR_WEEKDAYS[wi.dayOfWeek] || bar.date,
      dayShort: TR_WEEKDAYS_SHORT[wi.dayOfWeek] || bar.date,
      prevClose: Number(prevClose.toFixed(4)),
      openPrice: Number(openPrice.toFixed(4)),
      high: Number(high.toFixed(4)),
      low: Number(low.toFixed(4)),
      ce: roundPrice(ce, tickSize, 'tick'),
      ceRaw: Number(ce.toFixed(4)),
      gapPoints: Number(gapPoints.toFixed(2)),
      gapAbsPoints: Number(Math.abs(gapPoints).toFixed(2)),
      gapPct: Number(gapPct.toFixed(3)),
      direction: gapPoints > 0 ? 'up' : gapPoints < 0 ? 'down' : 'flat',
      touchedCE,
      filledFull,
      resolution: tr ? 'hourly_session' : 'daily_ohlc',
      resolutionLabel: tr
        ? `1s Seans (${tr.prevTimeStr} → ${tr.openTimeStr})`
        : 'Günlük OHLC Yaklaşımı',
    });
  }

  const upcomingNote = isUpcoming
    ? instType === 'FUTURE'
      ? 'Önümüzdeki hafta PWC ve EM seviyeleri Cuma kapanışına göre hazır. NWOG ve NDOG, Pazar 18:00 ET (02:00 TSİ) CME açılışıyla birlikte gerçek açılış fiyatından otomatik hesaplanır.'
      : 'Önümüzdeki hafta PWC ve EM seviyeleri Cuma kapanışına göre hazır. NWOG ve NDOG, Pazartesi 09:30 ET (17:30 TSİ) seans açılışıyla birlikte otomatik hesaplanır.'
    : null;

  return {
    availableWeeks,
    selectedWeek: targetWeekMeta,
    weekBarsCount: weekBars.length,
    isUpcoming,
    upcomingNote,
    pwc,
    em,
    nwog,
    ndogs,
  };
}
