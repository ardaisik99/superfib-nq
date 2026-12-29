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
  return pwc * ((Math.sqrt(varD) * Math.sqrt(252)) / Math.sqrt(52)) * 0.80;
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

function fuseEmFibZones(zones, pwc, emPts, fuseW = 1.5) {
  const out = (zones || []).map((z) => ({ ...z, emFused: false }));
  if (!pwc || !emPts || emPts <= 0) return out;
  const mults = [-1.5, -1.25, -1.0, -0.5, 0.5, 1.0, 1.25, 1.5];
  const proxTol = pwc * 0.0022;
  for (const mult of mults) {
    const lv = pwc + emPts * mult;
    let bestI = -1;
    let bestD = 1e18;
    for (let i = 0; i < out.length; i++) {
      const mid = (out[i].zoneLow + out[i].zoneHigh) * 0.5;
      const d = Math.abs(mid - lv);
      if (d <= proxTol && d < bestD) {
        bestD = d;
        bestI = i;
      }
    }
    if (bestI >= 0) {
      out[bestI].score = Number((out[bestI].score + fuseW).toFixed(2));
      out[bestI].emFused = true;
    }
  }
  out.sort((a, b) => b.score - a.score);
  for (let i = 0; i < out.length; i++) {
    out[i].rank = i + 1;
  }
  return out;
}

/**
 * Runs the EXACT SuperFib NQ 1m Roket v18 3-Motor Institutional strategy on live ^NDX + NQ=F 1m candles
 * with strict zero look-ahead (only closed 1m bars):
 *   1) Motor 1 [A+ %1.75]: EM-Fused SuperFib Yellow Box CISD (effCisdBars = 10, ADX >= 20, 7.5h Trend)
 *   2) Motor 2 [A  %1.25]: 1m ICT FVG + TWAP + 7.5h Trend (EMA150/450 Mandatory!, effFvgAge = 60, ADX >= 15)
 *   3) Motor 3 [A+ %1.75]: Initial Balance (09:30-09:58 ET) Sweep Fakeout + Falling-Knife Shield
 *   * TWAP & CHOP_MR disabled (exact Row 4 Champion: +31.4% / PF 1.90 / 65.3% WR on 30d NQ=F 1m!)
 *   * No-Split Roket Exit: +1.00R -> Move SL to +0.15R Profit Lock -> 100% Runner to +2.60R / +3.60R SQZ
 *   * 2-Stage Streak Brake (2 stops: 0.70x, 3+ stops: 0.50x) + Peak-DD Shield (-4.0% -> 0.50x)
 */
export async function scanNqV18_1mRoketLive({
  capital = 100000,
  baseRiskPct = 1.25,
  aPlusRiskPct = 1.75,
  recentWindowMin = 2.5,
  sinceMs = 0,
  now = new Date(),
} = {}) {
  const nowMs = now.getTime();
  const ocSnapshots = loadWeeklyOptionChartsSnapshots();
  const [ndxDS, vxnS, ndx1S, nq1S, qqq1S, ocLiveNdx] = await Promise.all([
    fetchDailySeries('^NDX', 'INDEX', { forceRefresh: false }),
    fetchDailySeries('^VXN', 'INDEX', { forceRefresh: false }).catch(() => null),
    fetchIntradaySeries('^NDX', '1m', '5d', { forceRefresh: true }),
    fetchIntradaySeries('NQ=F', '1m', '5d', { forceRefresh: true }).catch(() => null),
    fetchIntradaySeries('QQQ', '1m', '5d', { forceRefresh: true, includePrePost: true }).catch(() => null),
    fetchOptionChartsExpectedMove('^NDX', { forceRefresh: false }).catch(() => null),
  ]);

  const allD = normalizeDailyBars(ndxDS.bars, 'INDEX', now).completed;
  const vxnD = vxnS ? normalizeDailyBars(vxnS.bars, 'INDEX', now).completed : null;

  const rawNdxBars = ndx1S.bars || [];
  const rawNqBars = nq1S?.bars || [];
  const rawQqqBars = qqq1S?.bars || [];
  const liveNqLast = rawNqBars[rawNqBars.length - 1] || null;

  const nqByKey = new Map();
  for (const b of rawNqBars) nqByKey.set(`${b.date}_${b.timeET}`, b);

  // 1) Causal median basis B = NQ=F - ^NDX on settled RTH bars (09:40-15:55 ET, immune to 09:30 cash auction lag!)
  const basisSamples = [];
  for (const nb of rawNdxBars.slice(-300)) {
    if (nb.timeET < '09:40' || nb.timeET > '15:55') continue;
    const fb = nqByKey.get(`${nb.date}_${nb.timeET}`);
    if (fb) basisSamples.push(fb.close - nb.close);
  }
  if (basisSamples.length < 5) {
    for (const nb of rawNdxBars.slice(-180)) {
      const fb = nqByKey.get(`${nb.date}_${nb.timeET}`);
      if (fb) basisSamples.push(fb.close - nb.close);
    }
  }
  basisSamples.sort((a, b) => a - b);
  const currentBasis = basisSamples.length >= 3 ? basisSamples[Math.floor(basisSamples.length / 2)] : 0;

  // 2) Causal median ratio R = (NQ=F - B) / QQQ from recent overlapping 1m bars (~0.1-0.3pt accuracy!)
  const ratioSamples = [];
  for (const qb of rawQqqBars.slice(-240)) {
    const fb = nqByKey.get(`${qb.date}_${qb.timeET}`);
    if (fb && qb.close > 0) ratioSamples.push((fb.close - currentBasis) / qb.close);
  }
  ratioSamples.sort((a, b) => a - b);
  const qqqRatio = ratioSamples.length >= 5 ? ratioSamples[Math.floor(ratioSamples.length / 2)] : 0;

  // 3) Hybrid 24h Spreadex-NDX exact 1m stream:
  //    - NQ=F - B provides exact 24h continuous CFD/futures candles (including real 09:30 opening wicks!)
  //    - Real-time QQQ * R (0-second live!) seamlessly fills the most recent ~10m window where Yahoo delays NQ=F!
  //    - Fallback to ^NDX only if neither NQ=F nor QQQ has that minute.
  const mergedMap = new Map();
  let formingBar = null;

  for (const fb of rawNqBars) {
    if (basisSamples.length < 3) break;
    const isClosed = (fb.timestamp + 60) * 1000 <= nowMs - 300;
    const scaled = {
      ...fb,
      open: Number((fb.open - currentBasis).toFixed(2)),
      high: Number((fb.high - currentBasis).toFixed(2)),
      low: Number((fb.low - currentBasis).toFixed(2)),
      close: Number((fb.close - currentBasis).toFixed(2)),
      isForming: !isClosed,
    };
    if (isClosed) {
      mergedMap.set(`${fb.date}_${fb.timeET}`, scaled);
    } else {
      formingBar = scaled;
    }
  }

  if (qqqRatio > 0) {
    for (const qb of rawQqqBars) {
      const key = `${qb.date}_${qb.timeET}`;
      const isClosed = (qb.timestamp + 60) * 1000 <= nowMs - 300;
      const scaled = {
        ...qb,
        open: Number((qb.open * qqqRatio).toFixed(2)),
        high: Number((qb.high * qqqRatio).toFixed(2)),
        low: Number((qb.low * qqqRatio).toFixed(2)),
        close: Number((qb.close * qqqRatio).toFixed(2)),
        isForming: !isClosed,
      };
      if (isClosed) {
        if (!mergedMap.has(key)) mergedMap.set(key, scaled);
      } else {
        formingBar = scaled;
      }
    }
  }

  for (const nb of rawNdxBars) {
    const key = `${nb.date}_${nb.timeET}`;
    const isClosed = (nb.timestamp + 60) * 1000 <= nowMs - 300;
    if (isClosed) {
      if (!mergedMap.has(key)) mergedMap.set(key, { ...nb, isForming: false });
    } else if (!formingBar) {
      formingBar = { ...nb, isForming: true };
    }
  }

  const closedBars = Array.from(mergedMap.values()).sort((a, b) => a.timestamp - b.timestamp);
  if (closedBars.length < 200) {
    throw new Error('Yeterli kapalı 1 dakikalık NDX mumu bulunamadı.');
  }
  const latestBar = closedBars[closedBars.length - 1];
  const latestBarCloseMs = (latestBar.timestamp + 60) * 1000;
  const liveNdxLast = formingBar || latestBar;
  const allEvalBars =
    formingBar && formingBar.timestamp > latestBar.timestamp
      ? [...closedBars, formingBar]
      : closedBars;

  const barsByDay = new Map();
  for (const b of allEvalBars) {
    if (!barsByDay.has(b.date)) barsByDay.set(b.date, []);
    barsByDay.get(b.date).push(b);
  }
  const dates = Array.from(barsByDay.keys()).sort();
  const latestDate = dates[dates.length - 1];

  // Exact Pine v18 1m indicator states (EMA 50/125/150/450, slopeRef[8], ATR 14)
  let ema50 = null;
  let ema125 = null;
  let ema150 = null;
  let ema450 = null;
  let atr14 = null;
  let prevC = null;
  const ema50Hist = [];
  const k50 = 2 / 51;
  const k125 = 2 / 126;
  const k150 = 2 / 151;
  const k450 = 2 / 451;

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

  // Persistent Streak Brake + Peak-DD Shield across loaded days
  let curLossStreak = 0;
  let maxLossStreak = 0;
  let eqPct = 0.0;
  let peakEqPct = 0.0;

  const todayEvents = [];
  const todayTrades = [];
  let activePosToday = null;
  let globalBarIdx = -1;
  let lastExitGlobalBar = -999;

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
      const fused = fuseEmFibZones(wt.zones || [], cachedPwc, cachedEm, 1.5);
      cachedZones = fused.filter((z) => z.score >= 3.0 && z.rank <= 24);
      lastWk = wk;
    }

    const isToday = date === latestDate;
    if (isToday) latestDailyMacro = dInfo;

    let twapSum = 0;
    let twapCnt = 0;
    let resetNyDone = false;
    let ibHi = null;
    let ibLo = null;
    let ibSwpHi = false;
    let ibSwpLo = false;
    let bullFvgs = [];
    let bearFvgs = [];
    let pos = null;
    let dayLosses = 0;
    let pL = null;
    let pS = null;

    for (let i = 0; i < dayBars.length; i++) {
      const b = dayBars[i];
      const m = minsET(b.timeET);
      const barCloseMs = b.isForming ? nowMs : (b.timestamp + 60) * 1000;

      // Live forming 1m bar ONLY checks active position intrabar TP1/TP2/LOCK_EXIT/SL (zero indicator/entry repaint!)
      let twapVal = latestTwap ?? b.close;
      const prevBar = i > 0 ? dayBars[i - 1] : null;
      if (!b.isForming) {
        globalBarIdx++;
        const tr = prevC === null ? b.high - b.low : Math.max(b.high - b.low, Math.abs(b.high - prevC), Math.abs(b.low - prevC));
        atr14 = atr14 === null ? tr : (atr14 * 13 + tr) / 14;
        ema50 = ema50 === null ? b.close : b.close * k50 + ema50 * (1 - k50);
        ema125 = ema125 === null ? b.close : b.close * k125 + ema125 * (1 - k125);
        ema150 = ema150 === null ? b.close : b.close * k150 + ema150 * (1 - k150);
        ema450 = ema450 === null ? b.close : b.close * k450 + ema450 * (1 - k450);

        ema50Hist.push(ema50);
        if (ema50Hist.length > 9) ema50Hist.shift();

        if (m >= 570 && !resetNyDone) {
          twapSum = 0;
          twapCnt = 0;
          resetNyDone = true;
        }
        twapVal = b.close;
        if (m >= 570 && m <= 925) {
          twapSum += (b.high + b.low + b.close) / 3;
          twapCnt += 1;
          twapVal = twapSum / twapCnt;
          if (isToday) {
            latestTwap = twapVal;
            latestTwapCnt = twapCnt;
          }
        }

        if (m >= 570 && m <= 598) {
          ibHi = ibHi === null ? b.high : Math.max(ibHi, b.high);
          ibLo = ibLo === null ? b.low : Math.min(ibLo, b.low);
        }

        if (i >= 2 && m >= 510 && m <= 925) {
          const b2 = dayBars[i - 2];
          if (b.low > b2.high && b.low - b2.high >= atr14 * 0.25) {
            bullFvgs.push({ lo: b2.high, hi: b.low, bar: i });
            if (bullFvgs.length > 5) bullFvgs.shift();
          }
          if (b.high < b2.low && b2.low - b.high >= atr14 * 0.25) {
            bearFvgs.push({ lo: b.high, hi: b2.low, bar: i });
            if (bearFvgs.length > 5) bearFvgs.shift();
          }
          bullFvgs = bullFvgs.filter((g) => i - g.bar <= 60 && b.close >= g.lo - atr14 * 0.30);
          bearFvgs = bearFvgs.filter((g) => i - g.bar <= 60 && b.close <= g.hi + atr14 * 0.30);
        }

        prevC = b.close;
      }
      if (!prevBar) continue;

      // 1) Manage active position (No-Split Roket or Chop-IB Split)
      if (pos) {
        const pushEv = (type, exitPx, rNet, note) => {
          if (!isToday) return;
          todayEvents.push({
            id: `v18_1m_${date}_${b.timestamp}_${type}`,
            strategyId: 'v18_1m',
            strategyLabel: 'SuperFib NQ 1m Roket v18',
            tfLabel: '1dk',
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
            lockR: pos.lockR,
            tp2: pos.tp2,
            tp1R: pos.tp1R,
            tp2R: pos.tp2R,
            partPct: pos.partPct,
            riskPts: pos.risk,
            qty: pos.qty,
            riskUsd: pos.riskUsd,
            rNet: Number(rNet.toFixed(2)),
            note,
          });
        };

        const finishPos = (type, exitPx, rNet, note) => {
          pushEv(type, exitPx, rNet, note);
          const pnlPct = rNet * pos.effRiskPct;
          eqPct += pnlPct;
          if (eqPct > peakEqPct) peakEqPct = eqPct;
          if (isToday) {
            todayTrades.push({
              timeET: pos.timeET,
              dir: pos.dir === 1 ? 'LONG' : 'SHORT',
              motor: pos.motor,
              entry: pos.entry,
              exitPx: Number(exitPx.toFixed(2)),
              status: type,
              rNet: Number(rNet.toFixed(2)),
              pnlPct: Number(pnlPct.toFixed(2)),
            });
          }
          if (rNet > 0.0) {
            curLossStreak = 0;
          } else if (rNet < -0.05) {
            dayLosses++;
            curLossStreak++;
            if (curLossStreak > maxLossStreak) maxLossStreak = curLossStreak;
          }
          pos = null;
          lastExitGlobalBar = globalBarIdx;
        };

        const pFrac = pos.partPct / 100;
        const rFrac = 1.0 - pFrac;

        if (pos.dir === 1) {
          if (b.low <= pos.activeSL) {
            const fR = (Math.min(b.open, pos.activeSL) - pos.entry) / pos.risk;
            const totalR = pos.tp1Hit ? pos.realR + fR * pos.rem : fR;
            finishPos(pos.tp1Hit ? 'LOCK_EXIT' : 'SL', pos.activeSL, totalR, pos.tp1Hit ? `Kâr Kilidi (+${pos.lockR.toFixed(2)}R)` : 'Stop Loss');
            continue;
          }
          if (!pos.tp1Hit && b.high >= pos.tp1) {
            if (pFrac > 0) {
              pos.realR += pos.tp1R * pFrac;
              pos.rem = rFrac;
            }
            pos.tp1Hit = true;
            pos.activeSL = pos.lockSL;
            pushEv(
              'TP1',
              pos.tp1,
              pFrac > 0 ? pos.realR : pos.lockR,
              pFrac > 0
                ? `%${pos.partPct} Kâr Alındı → Stop +${pos.lockR.toFixed(2)}R Kâr Kilidine Çekildi`
                : `No-Split Roket: Pozisyonu BÖLME (%100 Devam) → Stop +${pos.lockR.toFixed(2)}R Kâr Kilidine Çekildi!`
            );
            if (b.high >= pos.tp2) {
              finishPos('TP2', pos.tp2, pos.realR + pos.tp2R * pos.rem, `TP2 Roket Hedef (+${pos.tp2R.toFixed(2)}R)`);
              continue;
            }
          } else if (pos.tp1Hit && b.high >= pos.tp2) {
            finishPos('TP2', pos.tp2, pos.realR + pos.tp2R * pos.rem, `TP2 Roket Hedef (+${pos.tp2R.toFixed(2)}R)`);
            continue;
          }
        } else {
          if (b.high >= pos.activeSL) {
            const fR = (pos.entry - Math.max(b.open, pos.activeSL)) / pos.risk;
            const totalR = pos.tp1Hit ? pos.realR + fR * pos.rem : fR;
            finishPos(pos.tp1Hit ? 'LOCK_EXIT' : 'SL', pos.activeSL, totalR, pos.tp1Hit ? `Kâr Kilidi (+${pos.lockR.toFixed(2)}R)` : 'Stop Loss');
            continue;
          }
          if (!pos.tp1Hit && b.low <= pos.tp1) {
            if (pFrac > 0) {
              pos.realR += pos.tp1R * pFrac;
              pos.rem = rFrac;
            }
            pos.tp1Hit = true;
            pos.activeSL = pos.lockSL;
            pushEv(
              'TP1',
              pos.tp1,
              pFrac > 0 ? pos.realR : pos.lockR,
              pFrac > 0
                ? `%${pos.partPct} Kâr Alındı → Stop +${pos.lockR.toFixed(2)}R Kâr Kilidine Çekildi`
                : `No-Split Roket: Pozisyonu BÖLME (%100 Devam) → Stop +${pos.lockR.toFixed(2)}R Kâr Kilidine Çekildi!`
            );
            if (b.low <= pos.tp2) {
              finishPos('TP2', pos.tp2, pos.realR + pos.tp2R * pos.rem, `TP2 Roket Hedef (+${pos.tp2R.toFixed(2)}R)`);
              continue;
            }
          } else if (pos.tp1Hit && b.low <= pos.tp2) {
            finishPos('TP2', pos.tp2, pos.realR + pos.tp2R * pos.rem, `TP2 Roket Hedef (+${pos.tp2R.toFixed(2)}R)`);
            continue;
          }
        }

        if (m >= 950 && m <= 1015) {
          const leg = ((pos.dir === 1 ? b.close - pos.entry : pos.entry - b.close) / pos.risk) * pos.rem;
          finishPos('EOD', b.close, pos.realR + leg, 'Gün Sonu Kapanış (15:50 ET)');
          continue;
        }
        continue;
      }

      // Do NOT open new entries on an unclosed forming 1m bar (matches TradingView calc_on_every_tick=false!)
      if (b.isForming) continue;

      // 2) Evaluate v18 1m Roket 3-Motor signals (09:35-15:15 ET · Power Hour Dahil)
      const inSess = m >= 575 && m <= 915;
      const isEod = m >= 950 && m <= 1015;
      const vxnOk = cachedIv === null || cachedIv >= 18.0;
      const emaReady = ema450 !== null && ema50Hist.length >= 9;
      if (!inSess || isEod || !emaReady || !vxnOk || globalBarIdx - lastExitGlobalBar < 2 || dayLosses >= 3 || !cachedPwc) {
        continue;
      }

      const emPos = cachedEm > 0 ? (b.close - cachedPwc) / cachedEm : 0;
      const absEm = Math.abs(emPos);
      const inBattleZ = cachedEm > 0 && absEm >= 1.0 && absEm < 1.25;
      const inSqueezeZ = cachedEm > 0 && absEm >= 1.25;
      const effMinScore = inBattleZ ? 5.0 : 3.0;
      const sfAdxOk = !dInfo.adx || dInfo.adx >= 20.0;
      const fvgAdxOk = !dInfo.adx || dInfo.adx >= 15.0;

      const macUp = (!dInfo.ema20 || b.close > dInfo.ema20) && b.close > cachedPwc;
      const macDn = (!dInfo.ema20 || b.close < dInfo.ema20) && b.close < cachedPwc;
      const isChopDay = (!macUp && !macDn) || (dInfo.adx != null && dInfo.adx < 18.0);

      const slopeRef = ema50Hist[0];
      const eUp = ema50 > ema125 && ema50 > slopeRef;
      const eDn = ema50 < ema125 && ema50 < slopeRef;
      const hUp = ema150 > ema450;
      const hDn = ema150 < ema450;
      const extOkL = (b.close - ema50) / Math.max(atr14, 1e-6) <= 2.2;
      const extOkS = (ema50 - b.close) / Math.max(atr14, 1e-6) <= 2.2;
      const rng = Math.max(b.high - b.low, 0.25);
      const bullCl = b.close > b.open && (b.close - b.low) / rng >= 0.55;
      const bearCl = b.close < b.open && (b.high - b.close) / rng >= 0.55;
      const fkAllowL = !(macDn && eDn && hDn);
      const fkAllowS = !(macUp && eUp && hUp);

      let sig = null;

      // MOTOR 1 [A+]: EM-Fused SuperFib Yellow Box CISD (10-bar CISD + 7.5h Trend)
      if (sfAdxOk && (cachedEm <= 0 || absEm >= 0.08) && cachedZones.length > 0) {
        const allowL = macUp && hUp && eUp && extOkL;
        const allowS = macDn && hDn && eDn && extOkS;
        if (pL) {
          if (i <= pL.exp && allowL) {
            pL.sw = Math.min(pL.sw, b.low);
            if (b.close > pL.ref && b.close > b.open && pL.z.score >= effMinScore && ((b.close - pL.z.zoneHigh) / b.close) * 100 <= 0.28) {
              sig = {
                dir: 1,
                slAnchor: pL.sw,
                motor: `${pL.z.emFused ? 'SF★EM #' : 'SF #'}${pL.z.rank} (${pL.z.score.toFixed(1)})`,
                isAPlus: true,
                isMr: false,
                mrTgt: null,
              };
            }
            pL = null;
          } else if (i > pL.exp || !allowL) {
            pL = null;
          }
        }
        if (!sig && pS) {
          if (i <= pS.exp && allowS) {
            pS.sw = Math.max(pS.sw, b.high);
            if (b.close < pS.ref && b.close < b.open && pS.z.score >= effMinScore && ((pS.z.zoneLow - b.close) / b.close) * 100 <= 0.28) {
              sig = {
                dir: -1,
                slAnchor: pS.sw,
                motor: `${pS.z.emFused ? 'SF★EM #' : 'SF #'}${pS.z.rank} (${pS.z.score.toFixed(1)})`,
                isAPlus: true,
                isMr: false,
                mrTgt: null,
              };
            }
            pS = null;
          } else if (i > pS.exp || !allowS) {
            pS = null;
          }
        }
        if (!sig) {
          for (const z of cachedZones) {
            if (z.score < effMinScore || z.rank > 24) continue;
            const zMid = (z.zoneLow + z.zoneHigh) * 0.5;
            const dip = zMid * 0.0020;
            if (allowL && prevBar.close > z.zoneLow && b.low <= z.zoneHigh && b.low >= z.zoneLow - dip) {
              if (bullCl && b.close >= zMid && ((b.close - z.zoneHigh) / b.close) * 100 <= 0.28) {
                sig = {
                  dir: 1,
                  slAnchor: Math.min(b.low, z.zoneLow),
                  motor: `${z.emFused ? 'SF★EM #' : 'SF #'}${z.rank} (${z.score.toFixed(1)})`,
                  isAPlus: true,
                  isMr: false,
                  mrTgt: null,
                };
                break;
              }
              pL = { exp: i + 10, sw: b.low, ref: b.close < b.open ? b.open : b.high, z };
            }
            if (allowS && prevBar.close < z.zoneHigh && b.high >= z.zoneLow && b.high <= z.zoneHigh + dip) {
              if (bearCl && b.close <= zMid && ((z.zoneLow - b.close) / b.close) * 100 <= 0.28) {
                sig = {
                  dir: -1,
                  slAnchor: Math.max(b.high, z.zoneHigh),
                  motor: `${z.emFused ? 'SF★EM #' : 'SF #'}${z.rank} (${z.score.toFixed(1)})`,
                  isAPlus: true,
                  isMr: false,
                  mrTgt: null,
                };
                break;
              }
              pS = { exp: i + 10, sw: b.high, ref: b.close > b.open ? b.open : b.low, z };
            }
          }
        }
      }

      // MOTOR 2 [A]: 1m ICT FVG + TWAP + 7.5h Trend (EMA150/450 Mandatory!)
      if (!sig && twapCnt >= 10 && fvgAdxOk) {
        if (macUp && hUp && eUp && b.close > twapVal && bullCl && bullFvgs.length > 0) {
          const hit = [...bullFvgs].reverse().find((g) => i - g.bar >= 2 && b.low <= g.hi && b.close >= g.lo);
          if (hit) sig = { dir: 1, slAnchor: Math.min(b.low, hit.lo), motor: '1dk FVG (7.5sa)', isAPlus: false, isMr: false, mrTgt: null };
        } else if (macDn && hDn && eDn && b.close < twapVal && bearCl && bearFvgs.length > 0) {
          const hit = [...bearFvgs].reverse().find((g) => i - g.bar >= 2 && b.high >= g.lo && b.close <= g.hi);
          if (hit) sig = { dir: -1, slAnchor: Math.max(b.high, hit.hi), motor: '1dk FVG (7.5sa)', isAPlus: false, isMr: false, mrTgt: null };
        }
      }

      // MOTOR 3 [A+]: Initial Balance (09:30-09:58 ET) Sweep Fakeout
      if (!sig && ibHi !== null && ibLo !== null && m >= 605 && m <= 840) {
        if (!ibSwpLo && b.low < ibLo && b.close > ibLo && bullCl && (macUp || (isChopDay && fkAllowL))) {
          ibSwpLo = true;
          sig = { dir: 1, slAnchor: b.low, motor: 'IB_SWP (1dk)', isAPlus: macUp, isMr: isChopDay && !macUp, mrTgt: (ibHi + ibLo) * 0.5 };
        } else if (!ibSwpHi && b.high > ibHi && b.close < ibHi && bearCl && (macDn || (isChopDay && fkAllowS))) {
          ibSwpHi = true;
          sig = { dir: -1, slAnchor: b.high, motor: 'IB_SWP (1dk)', isAPlus: macDn, isMr: isChopDay && !macDn, mrTgt: (ibHi + ibLo) * 0.5 };
        }
      }

      if (sig) {
        const entryPx = i + 1 < dayBars.length ? dayBars[i + 1].open : b.close;
        const minSl = Math.max(entryPx * 0.0010, atr14 * 1.3);
        const maxSl = entryPx * 0.0025;
        const rawR = sig.dir === 1 ? entryPx - (sig.slAnchor - atr14 * 0.20) : sig.slAnchor + atr14 * 0.20 - entryPx;
        const risk = Number(Math.max(minSl, Math.min(maxSl, rawR)).toFixed(2));

        let mrOk = true;
        let tp1R = 1.00;
        let lockR = 0.15;
        let tp2R = !sig.isMr && inSqueezeZ ? 3.60 : 2.60;
        let partPct = 0; // NO-SPLIT ROKET!

        if (sig.isMr && sig.mrTgt !== null) {
          const distR = Math.abs(sig.mrTgt - entryPx) / risk;
          if (distR < 0.75) {
            mrOk = false;
          } else {
            tp2R = Number(Math.min(2.20, Math.max(1.20, distR)).toFixed(2));
            tp1R = Number(Math.min(0.85, tp2R * 0.55).toFixed(2));
            partPct = 50;
          }
        } else if (cachedEm > 0 && cachedPwc && !inSqueezeZ) {
          const emWall1 = sig.dir === 1 ? cachedPwc + cachedEm : cachedPwc - cachedEm;
          const d1 = sig.dir === 1 ? emWall1 - entryPx : entryPx - emWall1;
          if (d1 > risk * (tp1R + 0.05) && d1 < risk * tp2R) {
            tp2R = Number(Math.max(tp1R + 0.20, (d1 / risk) * 0.96).toFixed(2));
          }
        }

        if (!mrOk) continue;

        const tierPct = sig.isAPlus ? aPlusRiskPct : baseRiskPct;
        const emMult = !sig.isMr ? (inSqueezeZ ? 1.25 : inBattleZ ? 0.60 : 1.00) : 1.00;
        const brkMult = curLossStreak >= 3 ? 0.50 : curLossStreak === 2 ? 0.70 : 1.00;
        const ddMult = (peakEqPct - eqPct) >= 4.0 ? 0.50 : 1.00;
        const effRiskPct = Number((tierPct * emMult * brkMult * ddMult).toFixed(2));
        const riskUsd = Math.round(capital * (effRiskPct / 100));
        const qty = Math.max(3, Math.round(riskUsd / Math.max(risk, 1)));
        const sl = Number((sig.dir === 1 ? entryPx - risk : entryPx + risk).toFixed(2));
        const tp1 = Number((sig.dir === 1 ? entryPx + risk * tp1R : entryPx - risk * tp1R).toFixed(2));
        const lockSL = Number((sig.dir === 1 ? entryPx + risk * lockR : entryPx - risk * lockR).toFixed(2));
        const tp2 = Number((sig.dir === 1 ? entryPx + risk * tp2R : entryPx - risk * tp2R).toFixed(2));

        pos = {
          dir: sig.dir,
          motor: sig.motor,
          tierLabel: sig.isAPlus ? 'A+' : 'A',
          timeET: b.timeET,
          entry: Number(entryPx.toFixed(2)),
          risk,
          tp1R,
          lockR,
          tp2R,
          partPct,
          sl,
          activeSL: sl,
          tp1,
          lockSL,
          tp2,
          qty,
          riskUsd,
          effRiskPct,
          emMult,
          brkMult,
          ddMult,
          rem: 1.0,
          realR: 0,
          tp1Hit: false,
        };

        if (isToday) {
          todayEvents.push({
            id: `v18_1m_${date}_${b.timestamp}_ENTRY`,
            strategyId: 'v18_1m',
            strategyLabel: 'SuperFib NQ 1m Roket v18',
            tfLabel: '1dk',
            type: 'ENTRY',
            date,
            timeET: b.timeET,
            barCloseMs,
            dir: sig.dir === 1 ? 'LONG' : 'SHORT',
            motor: sig.motor,
            tierLabel: pos.tierLabel,
            entry: pos.entry,
            sl,
            tp1,
            lockSL,
            lockR,
            tp2,
            tp1R,
            tp2R,
            partPct,
            riskPts: risk,
            qty,
            riskUsd,
            riskPct: effRiskPct,
            emMult,
            brkMult,
            ddMult,
            pwc: cachedPwc,
            emPos: Number(emPos.toFixed(2)),
            basis: Number(currentBasis.toFixed(1)),
            nqEstEntry: currentBasis ? Number((pos.entry + currentBasis).toFixed(2)) : null,
          });
        }
      }
    }

    if (isToday && pos) {
      const refPx = liveNdxLast?.close || latestBar.close;
      const liveR = Number(((pos.dir === 1 ? refPx - pos.entry : pos.entry - refPx) / pos.risk).toFixed(2));
      activePosToday = { ...pos, dirLabel: pos.dir === 1 ? 'LONG' : 'SHORT', liveR, refPx };
    }
  }

  const refPrice = liveNdxLast?.close || latestBar.close;
  const recentCutoffMs = sinceMs > 0 ? sinceMs : nowMs - recentWindowMin * 60 * 1000;
  const recentEvents = todayEvents.filter((ev) => ev.barCloseMs > recentCutoffMs);

  const latestEmPos = cachedEm > 0 && cachedPwc ? Number(((refPrice - cachedPwc) / cachedEm).toFixed(2)) : 0;
  const slopeRefNow = ema50Hist[0] ?? ema50;
  const ddShieldActive = (peakEqPct - eqPct) >= 4.0;

  return {
    strategyId: 'v18_1m',
    strategyLabel: 'SuperFib NQ 1m Roket v18',
    scannedAtISO: now.toISOString(),
    latestDate,
    latestClosedBarET: latestBar.timeET,
    latestClosedBarCloseMs: latestBarCloseMs,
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
      ema50: ema50 ? Number(ema50.toFixed(2)) : null,
      ema125: ema125 ? Number(ema125.toFixed(2)) : null,
      emaRising: ema50 != null && slopeRefNow != null ? ema50 > slopeRefNow : null,
      streakBrakeActive: curLossStreak >= 2,
      ddShieldActive,
      curLossStreak,
      maxLossStreak,
      activePos: activePosToday,
      todayTrades,
    },
    todayEvents,
    recentEvents,
  };
}

// Backwards-compatible alias
export const scanNqV16_1mLive = scanNqV18_1mRoketLive;
