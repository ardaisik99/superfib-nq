import { fetchDailySeries, fetchIntradaySeries } from './yahoo.js';
import { normalizeDailyBars, buildWeeklyBars, buildMonthlyBars, getWeekInfo } from './bars.js';
import { computeWeightedSuperFib } from './weighted.js';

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

/**
 * Exact JS mirror of Pine `f_fuse_em_fib_zones`:
 * Fuses weekly CBOE:VXN EM ladder (±0.5, ±1.0, ±1.25, ±1.5 EM) into SuperFib zones
 * with +1.5 confluence weight and `emFused` flag.
 */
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
 * Runs the EXACT SuperFib NQ 1m Pro+ v16 5-Motor strategy on live ^NDX + NQ=F 1m candles
 * with strict zero look-ahead (only closed 1m bars):
 *   1) EM-Fused SuperFib Yellow Box CISD (effCisdBars = 10, ADX >= 20)
 *   2) Session TWAP + EMA50/125 Dynamic Trend Pullback (ADX >= 15)
 *   3) 1m ICT FVG + TWAP Trend Continuation (effFvgAge = 60, ADX >= 15)
 *   4) Initial Balance (09:30-09:58 ET) Sweep Fakeout + Falling-Knife Shield
 *   5) Chop Day TWAP ±1.7σ + RSI(3) Mean-Reversion + Falling-Knife Shield
 * Plus Weekly CBOE:VXN EM Risk Scaling (0.60x Battle / 1.25x Squeeze), Squeeze 2.80R Runner,
 * VXN >= 18 Dead-Week Shield, and Loss-Streak Brake (3+ losses -> 0.55x risk until 1 win).
 */
export async function scanNqV16_1mLive({
  capital = 100000,
  riskPct = 0.75,
  recentWindowMin = 2.5,
  sinceMs = 0,
  now = new Date(),
} = {}) {
  const nowMs = now.getTime();
  const [ndxDS, vxnS, ndx1S, nq1S] = await Promise.all([
    fetchDailySeries('^NDX', 'INDEX', { forceRefresh: false }),
    fetchDailySeries('^VXN', 'INDEX', { forceRefresh: false }).catch(() => null),
    fetchIntradaySeries('^NDX', '1m', '5d', { forceRefresh: true }),
    fetchIntradaySeries('NQ=F', '1m', '5d', { forceRefresh: true }).catch(() => null),
  ]);

  const allD = normalizeDailyBars(ndxDS.bars, 'INDEX', now).completed;
  const vxnD = vxnS ? normalizeDailyBars(vxnS.bars, 'INDEX', now).completed : null;

  const rawNdxBars = ndx1S.bars || [];
  const rawNqBars = nq1S?.bars || [];
  const liveNdxLast = rawNdxBars[rawNdxBars.length - 1] || null;
  const liveNqLast = rawNqBars[rawNqBars.length - 1] || null;

  const ndxByKey = new Map();
  for (const b of rawNdxBars) {
    ndxByKey.set(`${b.date}_${b.timeET}`, b);
  }
  const nqByKey = new Map();
  for (const b of rawNqBars) {
    nqByKey.set(`${b.date}_${b.timeET}`, b);
  }

  // Causal median basis (NQ=F - ^NDX) from recent overlapping 1m bars
  const basisSamples = [];
  for (const nb of rawNdxBars.slice(-240)) {
    const match = nqByKey.get(`${nb.date}_${nb.timeET}`);
    if (match) basisSamples.push(match.close - nb.close);
  }
  basisSamples.sort((a, b) => a - b);
  const currentBasis = basisSamples.length >= 5 ? basisSamples[Math.floor(basisSamples.length / 2)] : 0;

  // Merge strictly CLOSED 1m bars (bar close = (timestamp + 60) * 1000 <= nowMs - 2000)
  const mergedMap = new Map();
  for (const qb of rawNqBars) {
    if ((qb.timestamp + 60) * 1000 > nowMs - 2000) continue;
    const key = `${qb.date}_${qb.timeET}`;
    const ex = ndxByKey.get(key);
    if (ex) {
      mergedMap.set(key, { ...ex });
    } else if (basisSamples.length >= 5) {
      mergedMap.set(key, {
        ...qb,
        open: Number((qb.open - currentBasis).toFixed(2)),
        high: Number((qb.high - currentBasis).toFixed(2)),
        low: Number((qb.low - currentBasis).toFixed(2)),
        close: Number((qb.close - currentBasis).toFixed(2)),
      });
    }
  }
  for (const nb of rawNdxBars) {
    if ((nb.timestamp + 60) * 1000 > nowMs - 2000) continue;
    mergedMap.set(`${nb.date}_${nb.timeET}`, { ...nb });
  }

  const closedBars = Array.from(mergedMap.values()).sort((a, b) => a.timestamp - b.timestamp);
  if (closedBars.length < 200) {
    throw new Error('Yeterli kapalı 1 dakikalık NDX mumu bulunamadı.');
  }

  // Group closed 1m bars by NY date
  const barsByDay = new Map();
  for (const b of closedBars) {
    if (!barsByDay.has(b.date)) barsByDay.set(b.date, []);
    barsByDay.get(b.date).push(b);
  }
  const dates = Array.from(barsByDay.keys()).sort();
  const latestDate = dates[dates.length - 1];
  const latestBar = closedBars[closedBars.length - 1];
  const latestBarCloseMs = (latestBar.timestamp + 60) * 1000;

  // Exact Pine v16 1m indicator states (EMA 50/125/150/450, slopeRef[8], ATR 14, RSI 3)
  let ema50 = null;
  let ema125 = null;
  let ema150 = null;
  let ema450 = null;
  let atr14 = null;
  let prevC = null;
  let rsiAvgGain = 0;
  let rsiAvgLoss = 0;
  let rsiCnt = 0;
  let rsi3Now = 50.0;
  let rsi3Prev = 50.0;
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
  let latestDailyMacro = { ema20: null, adx: null };
  let latestTwap = null;
  let latestTwapCnt = 0;

  // Persistent loss streak across loaded days for Loss-Streak Brake (exact Pine v16)
  let curLossStreak = 0;
  let maxLossStreak = 0;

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

    const wk = getWeekInfo(date).weekKey;
    if (wk !== lastWk || cachedZones.length === 0) {
      const clock = new Date(`${date}T00:00:00Z`);
      const priorW = buildWeeklyBars(priorD, 'INDEX', clock).completed;
      const priorM = buildMonthlyBars(priorD, clock).completed;
      const prevW = priorW[priorW.length - 1];
      cachedPwc = prevW?.close || prevD.close;
      const emRes = calcWeeklyVxnEM(priorD, cachedPwc, vxnD, prevW?.endDate || prevD.date);
      cachedEm = emRes.emPts;
      cachedIv = emRes.iv;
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
    let twapSqSum = 0;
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
      globalBarIdx++;
      const b = dayBars[i];
      const m = minsET(b.timeET);
      const barCloseMs = (b.timestamp + 60) * 1000;

      // Update indicators on every closed 1m bar
      const tr = prevC === null ? b.high - b.low : Math.max(b.high - b.low, Math.abs(b.high - prevC), Math.abs(b.low - prevC));
      atr14 = atr14 === null ? tr : (atr14 * 13 + tr) / 14;
      ema50 = ema50 === null ? b.close : b.close * k50 + ema50 * (1 - k50);
      ema125 = ema125 === null ? b.close : b.close * k125 + ema125 * (1 - k125);
      ema150 = ema150 === null ? b.close : b.close * k150 + ema150 * (1 - k150);
      ema450 = ema450 === null ? b.close : b.close * k450 + ema450 * (1 - k450);

      ema50Hist.push(ema50);
      if (ema50Hist.length > 9) ema50Hist.shift();

      rsi3Prev = rsi3Now;
      if (prevC !== null) {
        const diff = b.close - prevC;
        const g = diff > 0 ? diff : 0;
        const l = diff < 0 ? -diff : 0;
        rsiCnt++;
        if (rsiCnt <= 3) {
          rsiAvgGain += g;
          rsiAvgLoss += l;
          if (rsiCnt === 3) {
            rsiAvgGain /= 3;
            rsiAvgLoss /= 3;
            rsi3Now = rsiAvgLoss === 0 ? 100.0 : 100.0 - 100.0 / (1.0 + rsiAvgGain / rsiAvgLoss);
          }
        } else {
          rsiAvgGain = (rsiAvgGain * 2 + g) / 3;
          rsiAvgLoss = (rsiAvgLoss * 2 + l) / 3;
          rsi3Now = rsiAvgLoss === 0 ? 100.0 : 100.0 - 100.0 / (1.0 + rsiAvgGain / rsiAvgLoss);
        }
      }

      // Session TWAP + StdDev (09:30 ET reset)
      if (m >= 570 && !resetNyDone) {
        twapSum = 0;
        twapSqSum = 0;
        twapCnt = 0;
        resetNyDone = true;
      }
      let twapVal = b.close;
      let twapStd = 0;
      if (m >= 570 && m <= 920) {
        const typ = (b.high + b.low + b.close) / 3;
        twapSum += typ;
        twapSqSum += typ * typ;
        twapCnt += 1;
        twapVal = twapSum / twapCnt;
        twapStd = Math.sqrt(Math.max(0, twapSqSum / twapCnt - twapVal * twapVal));
        if (isToday) {
          latestTwap = twapVal;
          latestTwapCnt = twapCnt;
        }
      }

      // Initial Balance (09:30 - 09:58 ET)
      if (m >= 570 && m <= 598) {
        ibHi = ibHi === null ? b.high : Math.max(ibHi, b.high);
        ibLo = ibLo === null ? b.low : Math.min(ibLo, b.low);
      }

      // 1m ICT FVG tracker (08:30 - 15:20 ET, max age 60 bars)
      if (i >= 2 && m >= 510 && m <= 920) {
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

      const prevBar = i > 0 ? dayBars[i - 1] : null;
      prevC = b.close;
      if (!prevBar) continue;

      // 1) Manage active position (across all loaded days so curLossStreak is exact for today!)
      if (pos) {
        const pushEv = (type, exitPx, rNet, note) => {
          if (!isToday) return;
          todayEvents.push({
            id: `v16_1m_${date}_${b.timestamp}_${type}`,
            strategyId: 'v16_1m',
            strategyLabel: 'SuperFib NQ 1m Pro+ v16',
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
          if (isToday) {
            todayTrades.push({
              timeET: pos.timeET,
              dir: pos.dir === 1 ? 'LONG' : 'SHORT',
              motor: pos.motor,
              entry: pos.entry,
              exitPx: Number(exitPx.toFixed(2)),
              status: type,
              rNet: Number(rNet.toFixed(2)),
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
            finishPos(pos.tp1Hit ? 'LOCK_EXIT' : 'SL', pos.activeSL, totalR, pos.tp1Hit ? 'Kâr Kilidi (+0.10R)' : 'Stop Loss');
            continue;
          }
          if (!pos.tp1Hit && b.high >= pos.tp1) {
            pos.realR += pos.tp1R * pFrac;
            pos.rem = rFrac;
            pos.tp1Hit = true;
            pos.activeSL = pos.lockSL;
            pushEv('TP1', pos.tp1, pos.realR, `%${pos.partPct} Kâr Alındı → Stop +0.10R Kâr Kilidine Çekildi`);
            if (b.high >= pos.tp2) {
              finishPos('TP2', pos.tp2, pos.realR + pos.tp2R * rFrac, `TP2 Ana Hedef (+${pos.tp2R.toFixed(2)}R)`);
              continue;
            }
          } else if (pos.tp1Hit && b.high >= pos.tp2) {
            finishPos('TP2', pos.tp2, pos.realR + pos.tp2R * rFrac, `TP2 Ana Hedef (+${pos.tp2R.toFixed(2)}R)`);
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
            pos.realR += pos.tp1R * pFrac;
            pos.rem = rFrac;
            pos.tp1Hit = true;
            pos.activeSL = pos.lockSL;
            pushEv('TP1', pos.tp1, pos.realR, `%${pos.partPct} Kâr Alındı → Stop +0.10R Kâr Kilidine Çekildi`);
            if (b.low <= pos.tp2) {
              finishPos('TP2', pos.tp2, pos.realR + pos.tp2R * rFrac, `TP2 Ana Hedef (+${pos.tp2R.toFixed(2)}R)`);
              continue;
            }
          } else if (pos.tp1Hit && b.low <= pos.tp2) {
            finishPos('TP2', pos.tp2, pos.realR + pos.tp2R * rFrac, `TP2 Ana Hedef (+${pos.tp2R.toFixed(2)}R)`);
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

      // 2) Evaluate v16 1m Pro+ 5-Motor signals (Power Hour included: 09:35-15:15 ET)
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
      const twapAdxOk = !dInfo.adx || dInfo.adx >= 15.0;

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

      // Falling-Knife Shield (Pro+ v16)
      const fkAllowL = !(macDn && eDn && hDn);
      const fkAllowS = !(macUp && eUp && hUp);

      let sig = null;

      // MOTOR 1: EM-Fused SuperFib Yellow Box CISD (10-bar CISD window)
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

      // MOTOR 2: Session TWAP + EMA50/125 Dynamic Trend Pullback
      if (!sig && twapCnt >= 10 && twapAdxOk) {
        const upperB = Math.max(ema50, twapVal);
        const lowerB = Math.min(ema50, twapVal);
        if (macUp && eUp && b.close > twapVal && b.low <= upperB * 1.0004 && b.low >= Math.min(ema125, twapVal) * 0.9985 && b.close > upperB && bullCl) {
          sig = { dir: 1, slAnchor: b.low, motor: 'TWAP (1dk)', isMr: false, mrTgt: null };
        } else if (macDn && eDn && b.close < twapVal && b.high >= lowerB * 0.9996 && b.high <= Math.max(ema125, twapVal) * 1.0015 && b.close < lowerB && bearCl) {
          sig = { dir: -1, slAnchor: b.high, motor: 'TWAP (1dk)', isMr: false, mrTgt: null };
        }
      }

      // MOTOR 3: 1m ICT FVG + TWAP Trend Continuation
      if (!sig && twapCnt >= 10 && twapAdxOk) {
        if (macUp && eUp && b.close > twapVal && bullCl && bullFvgs.length > 0) {
          const hit = [...bullFvgs].reverse().find((g) => i - g.bar >= 2 && b.low <= g.hi && b.close >= g.lo);
          if (hit) sig = { dir: 1, slAnchor: Math.min(b.low, hit.lo), motor: '1dk ICT FVG', isMr: false, mrTgt: null };
        } else if (macDn && eDn && b.close < twapVal && bearCl && bearFvgs.length > 0) {
          const hit = [...bearFvgs].reverse().find((g) => i - g.bar >= 2 && b.high >= g.lo && b.close <= g.hi);
          if (hit) sig = { dir: -1, slAnchor: Math.max(b.high, hit.hi), motor: '1dk ICT FVG', isMr: false, mrTgt: null };
        }
      }

      // MOTOR 4: Initial Balance (09:30-09:58 ET) Sweep Fakeout
      if (!sig && ibHi !== null && ibLo !== null && m >= 605 && m <= 840) {
        if (!ibSwpLo && b.low < ibLo && b.close > ibLo && bullCl && (macUp || (isChopDay && fkAllowL))) {
          ibSwpLo = true;
          sig = { dir: 1, slAnchor: b.low, motor: 'IB_SWP (1dk)', isMr: isChopDay, mrTgt: (ibHi + ibLo) * 0.5 };
        } else if (!ibSwpHi && b.high > ibHi && b.close < ibHi && bearCl && (macDn || (isChopDay && fkAllowS))) {
          ibSwpHi = true;
          sig = { dir: -1, slAnchor: b.high, motor: 'IB_SWP (1dk)', isMr: isChopDay, mrTgt: (ibHi + ibLo) * 0.5 };
        }
      }

      // MOTOR 5: Chop Day TWAP ±1.7σ + RSI(3) Mean-Reversion (with Falling-Knife Shield)
      if (!sig && isChopDay && twapCnt >= 10 && twapStd > atr14 * 0.40 && m >= 600) {
        const zScTw = (b.close - twapVal) / twapStd;
        if (zScTw <= -1.7 && rsi3Prev <= 25.0 && bullCl && fkAllowL) {
          sig = { dir: 1, slAnchor: Math.min(b.low, prevBar.low), motor: 'CHOP_MR (1dk)', isMr: true, mrTgt: twapVal };
        } else if (zScTw >= 1.7 && rsi3Prev >= 75.0 && bearCl && fkAllowS) {
          sig = { dir: -1, slAnchor: Math.max(b.high, prevBar.high), motor: 'CHOP_MR (1dk)', isMr: true, mrTgt: twapVal };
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
        let tp2R = !sig.isMr && inSqueezeZ ? 2.80 : 2.30;
        let partPct = 40;

        if (sig.isMr && sig.mrTgt !== null) {
          const distR = Math.abs(sig.mrTgt - entryPx) / risk;
          if (distR < 0.75) {
            mrOk = false;
          } else {
            tp2R = Number(Math.min(2.20, Math.max(1.20, distR)).toFixed(2));
            tp1R = Number(Math.min(0.85, tp2R * 0.55).toFixed(2));
            partPct = 50;
          }
        } else if (cachedEm > 0 && cachedPwc) {
          const emWall1 = sig.dir === 1 ? cachedPwc + cachedEm : cachedPwc - cachedEm;
          const d1 = sig.dir === 1 ? emWall1 - entryPx : entryPx - emWall1;
          if (d1 > risk * (tp1R + 0.05) && d1 < risk * tp2R) {
            tp2R = Number(Math.max(tp1R + 0.20, (d1 / risk) * 0.96).toFixed(2));
          }
        }

        if (!mrOk) continue;

        const emMult = !sig.isMr ? (inSqueezeZ ? 1.25 : inBattleZ ? 0.60 : 1.00) : 1.00;
        const brkMult = curLossStreak >= 3 ? 0.55 : 1.00;
        const riskUsd = Math.round(capital * (riskPct / 100) * emMult * brkMult);
        const qty = Math.max(3, Math.round(riskUsd / Math.max(risk, 1)));
        const sl = Number((sig.dir === 1 ? entryPx - risk : entryPx + risk).toFixed(2));
        const tp1 = Number((sig.dir === 1 ? entryPx + risk * tp1R : entryPx - risk * tp1R).toFixed(2));
        const lockSL = Number((sig.dir === 1 ? entryPx + risk * 0.10 : entryPx - risk * 0.10).toFixed(2));
        const tp2 = Number((sig.dir === 1 ? entryPx + risk * tp2R : entryPx - risk * tp2R).toFixed(2));

        pos = {
          dir: sig.dir,
          motor: sig.motor,
          timeET: b.timeET,
          entry: Number(entryPx.toFixed(2)),
          risk,
          tp1R,
          tp2R,
          partPct,
          sl,
          activeSL: sl,
          tp1,
          lockSL,
          tp2,
          qty,
          riskUsd,
          emMult,
          brkMult,
          rem: 1.0,
          realR: 0,
          tp1Hit: false,
        };

        if (isToday) {
          todayEvents.push({
            id: `v16_1m_${date}_${b.timestamp}_ENTRY`,
            strategyId: 'v16_1m',
            strategyLabel: 'SuperFib NQ 1m Pro+ v16',
            tfLabel: '1dk',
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
            tp1R,
            tp2R,
            partPct,
            riskPts: risk,
            qty,
            riskUsd,
            riskPct: Number((riskPct * emMult * brkMult).toFixed(2)),
            emMult,
            brkMult,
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

  return {
    strategyId: 'v16_1m',
    strategyLabel: 'SuperFib NQ 1m Pro+ v16',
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
      emPts: cachedEm ? Number(cachedEm.toFixed(1)) : null,
      emPos: latestEmPos,
      vxn: cachedIv ? Number(cachedIv.toFixed(1)) : null,
      dailyEma20: latestDailyMacro.ema20,
      dailyAdx: latestDailyMacro.adx,
      twap: latestTwap ? Number(latestTwap.toFixed(2)) : null,
      twapCnt: latestTwapCnt,
      ema50: ema50 ? Number(ema50.toFixed(2)) : null,
      ema125: ema125 ? Number(ema125.toFixed(2)) : null,
      emaRising: ema50 != null && slopeRefNow != null ? ema50 > slopeRefNow : null,
      streakBrakeActive: curLossStreak >= 3,
      curLossStreak,
      maxLossStreak,
      activePos: activePosToday,
      todayTrades,
    },
    todayEvents,
    recentEvents,
  };
}
