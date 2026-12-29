import { fetchDailySeries, fetchIntradaySeries } from './yahoo.js';
import { normalizeDailyBars, buildWeeklyBars, buildMonthlyBars, getWeekInfo } from './bars.js';
import { computeWeightedSuperFib } from './weighted.js';
import {
  fetchOptionChartsExpectedMove,
  loadWeeklyOptionChartsSnapshots,
  matchLockedOptionChartsWeek,
  matchOptionExpForFriday,
} from './optionsEm.js';

function minsET(t) {
  const [h, m] = String(t || '00:00').split(':').map(Number);
  return h * 60 + m;
}

function calcHV20EM(priorD, pwc) {
  const n = Math.min(20, priorD.length - 1);
  if (n < 10) return pwc * 0.025;
  const rets = [];
  for (let i = priorD.length - n; i < priorD.length; i++) {
    rets.push(Math.log(priorD[i].close / priorD[i - 1].close));
  }
  const mean = rets.reduce((s, x) => s + x, 0) / rets.length;
  const varD = rets.reduce((s, x) => s + (x - mean) ** 2, 0) / (rets.length - 1);
  return pwc * ((Math.sqrt(varD) * Math.sqrt(252)) / Math.sqrt(52)) * 0.85;
}

function calcWeeklyVxnEM(priorD, pwc, vxnBars, prevWeekEndDate) {
  if (vxnBars && prevWeekEndDate) {
    const priorV = vxnBars.filter((b) => b.date <= prevWeekEndDate);
    if (priorV.length > 0) {
      const iv = priorV[priorV.length - 1].close;
      if (iv > 5 && iv < 120) {
        return { emPts: pwc * (iv / 100) / Math.sqrt(52) * 0.80, iv };
      }
    }
  }
  return { emPts: calcHV20EM(priorD, pwc), iv: null };
}

function computeDailyMacro(priorD) {
  if (!priorD || priorD.length < 30) return { ema20: null, adx: null };
  const slice = priorD.slice(-115);
  const k20 = 2 / 21;
  let emaV = slice[0].close;
  let trSm = 0;
  let pSm = 0;
  let mSm = 0;
  let adxV = 20;
  let initDmi = false;
  for (let i = 1; i < slice.length; i++) {
    const b = slice[i];
    const p = slice[i - 1];
    emaV = b.close * k20 + emaV * (1 - k20);
    const tr = Math.max(b.high - b.low, Math.abs(b.high - p.close), Math.abs(b.low - p.close));
    const up = b.high - p.high;
    const dn = p.low - b.low;
    const pdm = up > dn && up > 0 ? up : 0;
    const mdm = dn > up && dn > 0 ? dn : 0;
    if (!initDmi) {
      trSm = tr * 14;
      pSm = pdm * 14;
      mSm = mdm * 14;
      initDmi = true;
    } else {
      trSm = trSm - trSm / 14 + tr;
      pSm = pSm - pSm / 14 + pdm;
      mSm = mSm - mSm / 14 + mdm;
    }
    const pdi = trSm > 0 ? (100 * pSm) / trSm : 0;
    const mdi = trSm > 0 ? (100 * mSm) / trSm : 0;
    const dx = pdi + mdi > 0 ? (100 * Math.abs(pdi - mdi)) / (pdi + mdi) : 0;
    adxV = (adxV * 13 + dx) / 14;
  }
  return { ema20: Number(emaV.toFixed(2)), adx: Number(adxV.toFixed(1)) };
}

/**
 * Runs the EXACT SuperFib NQ v13 (K4) 3-engine strategy (Pure SuperFib + Session TWAP/EMA20 + 5m ICT FVG)
 * on fresh live ^NDX + NQ=F 5m candles with strict zero look-ahead (only closed 5m bars).
 */
export async function scanNqV13Live({
  includeLondon = false,
  includeFormingBar = true,
  capital = 100000,
  riskPct = 1.0,
  recentWindowMin = 7,
  now = new Date(),
} = {}) {
  const nowMs = now.getTime();
  const ocSnapshots = loadWeeklyOptionChartsSnapshots();
  const [ndxDS, vxnS, ndx5S, nq5S, ocLiveNdx] = await Promise.all([
    fetchDailySeries('^NDX', 'INDEX', { forceRefresh: false }),
    fetchDailySeries('^VXN', 'INDEX', { forceRefresh: false }).catch(() => null),
    fetchIntradaySeries('^NDX', '5m', '10d', { forceRefresh: true }),
    fetchIntradaySeries('NQ=F', '5m', '10d', { forceRefresh: true }).catch(() => null),
    fetchOptionChartsExpectedMove('^NDX', { forceRefresh: false }).catch(() => null),
  ]);

  const allD = normalizeDailyBars(ndxDS.bars, 'INDEX', now).completed;
  const vxnD = vxnS ? normalizeDailyBars(vxnS.bars, 'INDEX', now).completed : null;

  // Build unified 24h NDX cash-equivalent 5m stream (exact ^NDX during RTH, basis-aligned NQ=F outside RTH)
  const ndxByKey = new Map();
  const ndxByDay = new Map();
  for (const b of ndx5S.bars || []) {
    ndxByKey.set(`${b.date}_${b.timeET}`, b);
    if (!ndxByDay.has(b.date)) ndxByDay.set(b.date, []);
    ndxByDay.get(b.date).push(b);
  }
  const nqByDay = new Map();
  for (const b of nq5S?.bars || []) {
    if (!nqByDay.has(b.date)) nqByDay.set(b.date, []);
    nqByDay.get(b.date).push(b);
  }

  // Latest live prices (including currently forming candle) for /durum display
  const rawNdxBars = ndx5S.bars || [];
  const rawNqBars = nq5S?.bars || [];
  const liveNdxLast = rawNdxBars[rawNdxBars.length - 1] || null;
  const liveNqLast = rawNqBars[rawNqBars.length - 1] || null;

  // Compute causal median basis (NQ=F - ^NDX) from overlapping bars
  const basisSamples = [];
  for (const nb of rawNdxBars.slice(-120)) {
    const dayNq = nqByDay.get(nb.date);
    if (!dayNq) continue;
    const match = dayNq.find((q) => q.timeET === nb.timeET);
    if (match) basisSamples.push(match.close - nb.close);
  }
  basisSamples.sort((a, b) => a - b);
  const currentBasis = basisSamples.length >= 5 ? basisSamples[Math.floor(basisSamples.length / 2)] : 0;

  // Merge closed 5m bars + live forming ^NDX 5m bar (when includeFormingBar=true for instant alerts!)
  const mergedMap = new Map();
  for (const qb of rawNqBars) {
    if ((qb.timestamp + 300) * 1000 > nowMs - 500) continue;
    const key = `${qb.date}_${qb.timeET}`;
    const ex = ndxByKey.get(key);
    if (ex) {
      mergedMap.set(key, { ...ex, isForming: false });
    } else if (basisSamples.length >= 5) {
      mergedMap.set(key, {
        ...qb,
        open: Number((qb.open - currentBasis).toFixed(2)),
        high: Number((qb.high - currentBasis).toFixed(2)),
        low: Number((qb.low - currentBasis).toFixed(2)),
        close: Number((qb.close - currentBasis).toFixed(2)),
        isForming: false,
      });
    }
  }
  for (const nb of rawNdxBars) {
    const isClosed = (nb.timestamp + 300) * 1000 <= nowMs - 500;
    if (!isClosed && !includeFormingBar) continue;
    mergedMap.set(`${nb.date}_${nb.timeET}`, { ...nb, isForming: !isClosed });
  }

  const closedBars = Array.from(mergedMap.values()).sort((a, b) => a.timestamp - b.timestamp);
  if (closedBars.length < 60) {
    throw new Error('Yeterli kapalı 5 dakikalık NDX mumu bulunamadı.');
  }

  // Group closed bars by NY date
  const barsByDay = new Map();
  for (const b of closedBars) {
    if (!barsByDay.has(b.date)) barsByDay.set(b.date, []);
    barsByDay.get(b.date).push(b);
  }
  const dates = Array.from(barsByDay.keys()).sort();
  const latestDate = dates[dates.length - 1];
  const latestBar = closedBars[closedBars.length - 1];
  const latestBarCloseMs = (latestBar.timestamp + 300) * 1000;

  // Run exact SuperFib NQ v13 (K4) replay across the loaded days to warm EMAs & capture today's exact state/events
  let ema20 = null;
  let ema50 = null;
  let htfF = null;
  let htfS = null;
  let atr14 = null;
  let prevC = null;
  const ema20Hist = [];
  const k20 = 2 / 21;
  const k50 = 2 / 51;
  const khF = 2 / 61;
  const khS = 2 / 181;

  let lastWk = null;
  let cachedZones = [];
  let cachedPwc = null;
  let cachedEm = 0;
  let cachedIv = null;
  let cachedEmSource = 'VXN';
  let cachedEmExpiry = null;
  let latestDailyMacro = { ema20: null, adx: null };
  let latestTwap = null;
  let latestTwapCnt = 0;

  const todayEvents = [];
  const todayTrades = [];
  let activePosToday = null;

  for (const date of dates) {
    const dayBars = barsByDay.get(date) || [];
    const priorD = allD.filter((b) => b.date < date);
    if (priorD.length < 100) continue;
    const prevD = priorD[priorD.length - 1];
    const dInfo = computeDailyMacro(priorD);

    const wkInfo = getWeekInfo(date);
    const wk = wkInfo.weekKey;
    if (wk !== lastWk || cachedZones.length === 0) {
      const clock = new Date(`${date}T00:00:00Z`);
      const priorW = buildWeeklyBars(priorD, 'INDEX', clock).completed;
      const priorM = buildMonthlyBars(priorD, clock).completed;
      const prevW = priorW[priorW.length - 1];
      cachedPwc = prevW?.close || prevD.close;
      const ocLocked = matchLockedOptionChartsWeek(ocSnapshots, '^NDX', wk, wkInfo.fridayDate);
      const ocMatched =
        ocLocked ||
        (ocLiveNdx?.expirations?.length
          ? matchOptionExpForFriday(ocLiveNdx.expirations, wkInfo.fridayDate)
          : null);
      if (ocMatched && ocMatched.emDollars > 0) {
        cachedEm = ocMatched.emDollars;
        cachedIv = ocMatched.ivPct ?? null;
        cachedEmSource = ocLocked ? 'OptionCharts' : 'OptionCharts Canlı';
        cachedEmExpiry = ocMatched.expDate || null;
      } else {
        const emRes = calcWeeklyVxnEM(priorD, cachedPwc, vxnD, prevW?.endDate || prevD.date);
        cachedEm = emRes.emPts;
        cachedIv = emRes.iv;
        cachedEmSource = 'VXN';
        cachedEmExpiry = null;
      }
      const wt = computeWeightedSuperFib({
        dailyBars: priorD,
        weeklyBars: priorW,
        monthlyBars: priorM,
        allDailyBars: priorD,
        allWeeklyBars: priorW,
        allMonthlyBars: priorM,
        refPrice: prevD.close,
        gridAnchorPrice: prevD.close,
        asOfDate: prevD.date,
        windowMode: 'tt_multi_window',
        widthMode: 'percent',
        tolPct: 0.15,
        bandPct: 10.0,
        projectionConfig: { preset: 'tt_vercel', minK: 0.25, maxK: 6.0, step: 0.25, includeMidpoint: true },
        tickSize: 0.25,
      });
      cachedZones = (wt.zones || []).filter((z) => z.score >= 3.0 && z.rank <= 24);
      lastWk = wk;
    }

    const isToday = date === latestDate;
    if (isToday) latestDailyMacro = dInfo;

    let tpSum = 0;
    let tpCnt = 0;
    let resetNyDone = false;
    let resetLonDone = false;
    let bullFvgs = [];
    let bearFvgs = [];
    let pos = null;
    let lonLosses = 0;
    let nyLosses = 0;
    let lastExit = -999;
    let pL = null;
    let pS = null;

    for (let i = 0; i < dayBars.length; i++) {
      const b = dayBars[i];
      const m = minsET(b.timeET);
      const barCloseMs = b.isForming ? nowMs : (b.timestamp + 300) * 1000;
      const tr = prevC === null ? b.high - b.low : Math.max(b.high - b.low, Math.abs(b.high - prevC), Math.abs(b.low - prevC));
      atr14 = atr14 === null ? tr : (atr14 * 13 + tr) / 14;
      ema20 = ema20 === null ? b.close : b.close * k20 + ema20 * (1 - k20);
      ema50 = ema50 === null ? b.close : b.close * k50 + ema50 * (1 - k50);
      htfF = htfF === null ? b.close : b.close * khF + htfF * (1 - khF);
      htfS = htfS === null ? b.close : b.close * khS + htfS * (1 - khS);
      ema20Hist.push(ema20);
      if (ema20Hist.length > 6) ema20Hist.shift();

      const typ = (b.high + b.low + b.close) / 3;
      if (m >= 570 && !resetNyDone) {
        tpSum = 0;
        tpCnt = 0;
        resetNyDone = true;
      } else if (includeLondon && m >= 150 && m < 570 && !resetLonDone) {
        tpSum = 0;
        tpCnt = 0;
        resetLonDone = true;
      }
      tpSum += typ;
      tpCnt += 1;
      const twap = tpSum / tpCnt;
      if (isToday) {
        latestTwap = twap;
        latestTwapCnt = tpCnt;
      }

      if (i >= 2) {
        const b2 = dayBars[i - 2];
        if (b.low > b2.high && b.low - b2.high >= atr14 * 0.25) {
          bullFvgs.push({ lo: b2.high, hi: b.low, bar: i });
          if (bullFvgs.length > 5) bullFvgs.shift();
        }
        if (b.high < b2.low && b2.low - b.high >= atr14 * 0.25) {
          bearFvgs.push({ lo: b.high, hi: b2.low, bar: i });
          if (bearFvgs.length > 5) bearFvgs.shift();
        }
        bullFvgs = bullFvgs.filter((g) => i - g.bar <= 24 && b.close >= g.lo - atr14 * 0.30);
        bearFvgs = bearFvgs.filter((g) => i - g.bar <= 24 && b.close <= g.hi + atr14 * 0.30);
      }

      prevC = b.close;
      if (!isToday || i === 0) continue;
      const prev = dayBars[i - 1];

      // 1) Manage active position on today's closed bars
      if (pos) {
        const pushEv = (type, exitPx, rNet, note) => {
          todayEvents.push({
            id: `${date}_${b.timestamp}_${type}`,
            type,
            date,
            timeET: b.timeET,
            barCloseMs,
            dir: pos.dir === 1 ? 'LONG' : 'SHORT',
            motor: pos.motor,
            entry: pos.entry,
            exitPx: Number(exitPx.toFixed(2)),
            sl: pos.sl,
            tp1: pos.tp1,
            lockSL: pos.lockSL,
            tp2: pos.tp2,
            riskPts: pos.risk,
            qty: pos.qty,
            riskUsd: pos.riskUsd,
            rNet: Number(rNet.toFixed(2)),
            note,
          });
        };

        const finishPos = (type, exitPx, rNet, note) => {
          pushEv(type, exitPx, rNet, note);
          todayTrades.push({
            timeET: pos.timeET,
            dir: pos.dir === 1 ? 'LONG' : 'SHORT',
            motor: pos.motor,
            entry: pos.entry,
            exitPx: Number(exitPx.toFixed(2)),
            status: type,
            rNet: Number(rNet.toFixed(2)),
          });
          if (rNet < -0.05) {
            if (pos.fromLon) lonLosses++;
            else nyLosses++;
          }
          pos = null;
          lastExit = i;
        };

        if (pos.dir === 1) {
          if (b.low <= pos.activeSL) {
            const fR = (Math.min(b.open, pos.activeSL) - pos.entry) / pos.risk;
            const totalR = pos.tp1Hit ? pos.realR + fR * pos.rem : fR;
            finishPos(pos.tp1Hit ? 'LOCK_EXIT' : 'SL', pos.activeSL, totalR, pos.tp1Hit ? 'Kâr Kilidi (+0.10R)' : 'Stop Loss');
            continue;
          }
          if (!pos.tp1Hit && b.high >= pos.tp1) {
            pos.realR += 1.0 * 0.40;
            pos.rem = 0.60;
            pos.tp1Hit = true;
            pos.activeSL = pos.lockSL;
            pushEv('TP1', pos.tp1, pos.realR, '%40 Kâr Alındı → Stop +0.10R Kâr Kilidine Çekildi');
            if (b.high >= pos.tp2) {
              finishPos('TP2', pos.tp2, pos.realR + pos.tp2R * 0.60, 'TP2 Ana Hedef (+2.30R)');
              continue;
            }
          } else if (pos.tp1Hit && b.high >= pos.tp2) {
            finishPos('TP2', pos.tp2, pos.realR + pos.tp2R * 0.60, 'TP2 Ana Hedef (+2.30R)');
            continue;
          }
        } else {
          if (b.high >= pos.activeSL) {
            const fR = (pos.entry - Math.max(b.open, pos.activeSL)) / pos.risk;
            const totalR = pos.tp1Hit ? pos.realR + fR * pos.rem : fR;
            finishPos(pos.tp1Hit ? 'LOCK_EXIT' : 'SL', pos.activeSL, totalR, pos.tp1Hit ? 'Kâr Kilidi (+0.10R)' : 'Stop Loss');
            continue;
          }
          if (!pos.tp1Hit && b.low <= pos.tp1) {
            pos.realR += 1.0 * 0.40;
            pos.rem = 0.60;
            pos.tp1Hit = true;
            pos.activeSL = pos.lockSL;
            pushEv('TP1', pos.tp1, pos.realR, '%40 Kâr Alındı → Stop +0.10R Kâr Kilidine Çekildi');
            if (b.low <= pos.tp2) {
              finishPos('TP2', pos.tp2, pos.realR + pos.tp2R * 0.60, 'TP2 Ana Hedef (+2.30R)');
              continue;
            }
          } else if (pos.tp1Hit && b.low <= pos.tp2) {
            finishPos('TP2', pos.tp2, pos.realR + pos.tp2R * 0.60, 'TP2 Ana Hedef (+2.30R)');
            continue;
          }
        }
        if (m >= 950 && m <= 1020) {
          const leg = ((pos.dir === 1 ? b.close - pos.entry : pos.entry - b.close) / pos.risk) * pos.rem;
          finishPos('EOD', b.close, pos.realR + leg, 'Gün Sonu Kapanış (15:50 ET)');
          continue;
        }
        continue;
      }

      // 2) Evaluate v13 3-Engine signals on today's closed bars
      const inLon = includeLondon && m >= 180 && m <= 475;
      const inNy = m >= 575 && m <= 870;
      if ((!inLon && !inNy) || i - lastExit < 3) continue;
      if (inLon && lonLosses >= 1) continue;
      if (inNy && nyLosses >= 2) continue;

      const emPos = cachedEm > 0 ? (b.close - cachedPwc) / cachedEm : 0;
      const absEm = Math.abs(emPos);
      const slopeRef = ema20Hist[0] ?? ema20;
      const dUp = !dInfo.ema20 || b.close > dInfo.ema20;
      const dDn = !dInfo.ema20 || b.close < dInfo.ema20;
      const pUp = b.close > cachedPwc;
      const pDn = b.close < cachedPwc;
      const hUp = htfF > htfS;
      const hDn = htfF < htfS;
      const eUp = ema20 > ema50 && ema20 > slopeRef;
      const eDn = ema20 < ema50 && ema20 < slopeRef;
      const extOkL = (b.close - ema20) / Math.max(atr14, 1e-6) <= 2.2;
      const extOkS = (ema20 - b.close) / Math.max(atr14, 1e-6) <= 2.2;
      const rng = Math.max(b.high - b.low, 0.25);
      const bullC = b.close > b.open && (b.close - b.low) / rng >= 0.55;
      const bearC = b.close < b.open && (b.high - b.close) / rng >= 0.55;

      let sig = null;

      // Engine 1: Pure SuperFib Yellow Box CISD
      if ((!dInfo.adx || dInfo.adx >= 20) && absEm >= 0.08) {
        const baseSc = inLon ? 3.5 : 3.0;
        const reqSc = absEm >= 1.0 && absEm <= 1.50 ? Math.max(baseSc, 5.0) : baseSc;
        const allowL = dUp && pUp && hUp && eUp && extOkL;
        const allowS = dDn && pDn && hDn && eDn && extOkS;
        if (pL && i <= pL.exp && allowL) {
          pL.sw = Math.min(pL.sw, b.low);
          if (b.close > pL.ref && b.close > b.open && pL.z.score >= reqSc && ((b.close - pL.z.zoneHigh) / b.close) * 100 <= 0.28) {
            sig = { dir: 1, slAnchor: Math.min(pL.sw, pL.z.zoneLow), motor: `SF #${pL.z.rank} (${pL.z.score.toFixed(1)})` };
          }
          pL = null;
        } else if (pL && (i > pL.exp || !allowL)) {
          pL = null;
        }
        if (!sig && pS && i <= pS.exp && allowS) {
          pS.sw = Math.max(pS.sw, b.high);
          if (b.close < pS.ref && b.close < b.open && pS.z.score >= reqSc && ((pS.z.zoneLow - b.close) / b.close) * 100 <= 0.28) {
            sig = { dir: -1, slAnchor: Math.max(pS.sw, pS.z.zoneHigh), motor: `SF #${pS.z.rank} (${pS.z.score.toFixed(1)})` };
          }
          pS = null;
        } else if (pS && (i > pS.exp || !allowS)) {
          pS = null;
        }
        if (!sig) {
          for (const z of cachedZones) {
            if (z.score < reqSc) continue;
            const dipTol = z.price * 0.0020;
            const zMid = (z.zoneLow + z.zoneHigh) * 0.5;
            if (allowL && prev.close > z.zoneLow && b.low <= z.zoneHigh && b.low >= z.zoneLow - dipTol) {
              if (bullC && b.close >= zMid && ((b.close - z.zoneHigh) / b.close) * 100 <= 0.28) {
                sig = { dir: 1, slAnchor: Math.min(b.low, z.zoneLow), motor: `SF #${z.rank} (${z.score.toFixed(1)})` };
                break;
              }
              pL = { exp: i + 4, sw: b.low, ref: b.close < b.open ? b.open : b.high, z };
            }
            if (allowS && prev.close < z.zoneHigh && b.high >= z.zoneLow && b.high <= z.zoneHigh + dipTol) {
              if (bearC && b.close <= zMid && ((z.zoneLow - b.close) / b.close) * 100 <= 0.28) {
                sig = { dir: -1, slAnchor: Math.max(b.high, z.zoneHigh), motor: `SF #${z.rank} (${z.score.toFixed(1)})` };
                break;
              }
              pS = { exp: i + 4, sw: b.high, ref: b.close > b.open ? b.open : b.low, z };
            }
          }
        }
      }

      // Engine 2: Session TWAP + EMA20 Dynamic Pullback
      if (!sig && tpCnt >= 4 && (!dInfo.adx || dInfo.adx >= 15)) {
        const upper = Math.max(ema20, twap);
        const lower = Math.min(ema20, twap);
        if (dUp && pUp && eUp && b.close > twap && b.low <= upper * 1.0004 && b.low >= Math.min(ema50, twap) * 0.9985 && b.close > upper && bullC) {
          sig = { dir: 1, slAnchor: b.low, motor: 'TWAP + EMA20' };
        } else if (dDn && pDn && eDn && b.close < twap && b.high >= lower * 0.9996 && b.high <= Math.max(ema50, twap) * 1.0015 && b.close < lower && bearC) {
          sig = { dir: -1, slAnchor: b.high, motor: 'TWAP + EMA20' };
        }
      }

      // Engine 3: 5m ICT FVG + TWAP Trend
      if (!sig && tpCnt >= 4 && (!dInfo.adx || dInfo.adx >= 15)) {
        if (dUp && pUp && eUp && b.close > twap && bullC) {
          const hit = [...bullFvgs].reverse().find((g) => i - g.bar >= 2 && b.low <= g.hi && b.close >= g.lo);
          if (hit) sig = { dir: 1, slAnchor: Math.min(b.low, hit.lo), motor: '5dk ICT FVG' };
        } else if (dDn && pDn && eDn && b.close < twap && bearC) {
          const hit = [...bearFvgs].reverse().find((g) => i - g.bar >= 2 && b.high >= g.lo && b.close <= g.hi);
          if (hit) sig = { dir: -1, slAnchor: Math.max(b.high, hit.hi), motor: '5dk ICT FVG' };
        }
      }

      if (sig) {
        const entryPx = i + 1 < dayBars.length ? dayBars[i + 1].open : b.close;
        const minSl = Math.max(entryPx * (inLon ? 0.0010 : 0.0014), atr14 * 1.3);
        const maxSl = entryPx * (inLon ? 0.0024 : 0.0032);
        const rawR = sig.dir === 1 ? entryPx - (sig.slAnchor - atr14 * 0.20) : sig.slAnchor + atr14 * 0.20 - entryPx;
        const risk = Number(Math.max(minSl, Math.min(maxSl, rawR)).toFixed(2));
        let tp2R = inLon ? 2.00 : 2.30;
        if (cachedEm > 0 && cachedPwc) {
          const emWall1 = sig.dir === 1 ? cachedPwc + cachedEm : cachedPwc - cachedEm;
          const d1 = sig.dir === 1 ? emWall1 - entryPx : entryPx - emWall1;
          if (d1 > risk * 1.05 && d1 < risk * tp2R) {
            tp2R = Math.max(1.20, Number(((d1 / risk) * 0.96).toFixed(2)));
          }
        }
        const riskUsd = Math.round(capital * (riskPct / 100));
        const qty = Math.max(3, Math.round(riskUsd / Math.max(risk, 1)));
        const sl = Number((sig.dir === 1 ? entryPx - risk : entryPx + risk).toFixed(2));
        const tp1 = Number((sig.dir === 1 ? entryPx + risk * 1.0 : entryPx - risk * 1.0).toFixed(2));
        const lockSL = Number((sig.dir === 1 ? entryPx + risk * 0.10 : entryPx - risk * 0.10).toFixed(2));
        const tp2 = Number((sig.dir === 1 ? entryPx + risk * tp2R : entryPx - risk * tp2R).toFixed(2));

        pos = {
          dir: sig.dir,
          motor: sig.motor,
          timeET: b.timeET,
          entry: Number(entryPx.toFixed(2)),
          risk,
          tp2R,
          sl,
          activeSL: sl,
          tp1,
          lockSL,
          tp2,
          qty,
          riskUsd,
          rem: 1.0,
          realR: 0,
          tp1Hit: false,
          fromLon: inLon,
        };

        todayEvents.push({
          id: `${date}_${b.timestamp}_ENTRY`,
          type: 'ENTRY',
          date,
          timeET: b.timeET,
          barCloseMs,
          dir: sig.dir === 1 ? 'LONG' : 'SHORT',
          motor: sig.motor,
          entry: pos.entry,
          sl,
          tp1,
          lockSL,
          tp2,
          tp2R,
          riskPts: risk,
          qty,
          riskUsd,
          pwc: cachedPwc,
          emPos: Number(emPos.toFixed(2)),
          basis: Number(currentBasis.toFixed(1)),
          nqEstEntry: currentBasis ? Number((pos.entry + currentBasis).toFixed(2)) : null,
        });
      }
    }

    if (isToday && pos) {
      const refPx = liveNdxLast?.close || latestBar.close;
      const liveR = Number(((pos.dir === 1 ? refPx - pos.entry : pos.entry - refPx) / pos.risk).toFixed(2));
      activePosToday = { ...pos, dirLabel: pos.dir === 1 ? 'LONG' : 'SHORT', liveR, refPx };
    }
  }

  const refPrice = liveNdxLast?.close || latestBar.close;
  const aboveZones = cachedZones
    .filter((z) => z.zoneLow > refPrice)
    .sort((a, b) => a.zoneLow - b.zoneLow)
    .slice(0, 3);
  const belowZones = cachedZones
    .filter((z) => z.zoneHigh < refPrice)
    .sort((a, b) => b.zoneHigh - a.zoneHigh)
    .slice(0, 3);

  const recentCutoffMs = nowMs - recentWindowMin * 60 * 1000;
  const recentEvents = todayEvents.filter((ev) => ev.barCloseMs >= recentCutoffMs);

  const latestEmPos = cachedEm > 0 && cachedPwc ? Number(((refPrice - cachedPwc) / cachedEm).toFixed(2)) : 0;
  const slopeRefNow = ema20Hist[0] ?? ema20;

  return {
    scannedAtISO: now.toISOString(),
    latestDate,
    latestClosedBarET: latestBar.timeET,
    latestClosedBarAgeSec: Math.max(0, Math.round((nowMs - latestBarCloseMs) / 1000)),
    snapshot: {
      ndxPrice: Number(refPrice.toFixed(2)),
      nqPrice: liveNqLast ? Number(liveNqLast.close.toFixed(2)) : null,
      basis: Number(currentBasis.toFixed(1)),
      pwc: cachedPwc ? Number(cachedPwc.toFixed(2)) : null,
      emPts: cachedEm ? Number(cachedEm.toFixed(2)) : null,
      emSource: cachedEmSource,
      emExpiry: cachedEmExpiry,
      emPos: latestEmPos,
      vxn: cachedIv ? Number(cachedIv.toFixed(1)) : null,
      dailyEma20: latestDailyMacro.ema20,
      dailyAdx: latestDailyMacro.adx,
      twap: latestTwap ? Number(latestTwap.toFixed(2)) : null,
      twapCnt: latestTwapCnt,
      ema20: ema20 ? Number(ema20.toFixed(2)) : null,
      ema50: ema50 ? Number(ema50.toFixed(2)) : null,
      emaRising: ema20 != null && slopeRefNow != null ? ema20 > slopeRefNow : null,
      aboveZones,
      belowZones,
      activePos: activePosToday,
      todayTrades,
    },
    todayEvents,
    recentEvents,
  };
}
