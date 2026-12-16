/**
 * Section 11 — Comprehensive Automated Accuracy Verification Suite
 * Run with: npm test
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import { projectBarLevels, roundPrice, buildMultiplierList } from '../server/engine/projections.js';
import {
  normalizeDailyBars,
  buildWeeklyBars,
  buildMonthlyBars,
  isDailyBarCompleted,
} from '../server/engine/bars.js';
import { computeClassicSuperFib, getAutoMinRepeat } from '../server/engine/classic.js';
import { computeWeightedSuperFib, meanAndStd, applyMultiWindowWeights } from '../server/engine/weighted.js';
import {
  computeTTDailyBias,
  computeTTVideoMode,
  ADIO_AESA_RATIOS,
  projectAdioAesaBar,
} from '../server/engine/ttMode.js';
import { computeWeeklyFramework } from '../server/engine/weeklyLevels.js';
import { parseOptionChartsHtml, matchOptionExpForFriday } from '../server/engine/optionsEm.js';
import { parseEmWeekHtml, matchEmWeekForFriday } from '../server/engine/emWeekPure.js';
import { buildCausalPriorSnapshot, runWalkForwardBacktest } from '../server/engine/backtest.js';
import { getInstrument } from '../server/engine/instruments.js';
import { parseDailyResult, parseIntradayResult } from '../server/engine/yahoo.js';

test('1. Reference test candle exact SuperFib projections (High=20200, Low=20000, Range=200)', () => {
  const bar = {
    id: '2025-01-10',
    date: '2025-01-10',
    open: 20050,
    high: 20200,
    low: 20000,
    close: 20150,
    timeframe: 'D',
  };

  const projs = projectBarLevels(bar, {
    preset: 'symmetric',
    minK: 0.25,
    maxK: 6.0,
    step: 0.25,
    includeMidpoint: true,
    includeInternal25: true,
    includeInternal75: true,
    roundingMode: 'tick',
    tickSize: 0.25,
  });

  const findBy = (dir, k) => projs.find((p) => p.direction === dir && p.k === k);

  assert.equal(findBy('upper', 0.25)?.rawPrice, 20250);
  assert.equal(findBy('upper', 0.5)?.rawPrice, 20300);
  assert.equal(findBy('upper', 1.0)?.rawPrice, 20400);
  assert.equal(findBy('upper', 2.0)?.rawPrice, 20600);
  assert.equal(findBy('upper', 6.0)?.rawPrice, 21400);

  assert.equal(findBy('lower', -0.25)?.rawPrice, 19950);
  assert.equal(findBy('lower', -0.5)?.rawPrice, 19900);
  assert.equal(findBy('lower', -1.0)?.rawPrice, 19800);
  assert.equal(findBy('lower', -2.0)?.rawPrice, 19600);
  assert.equal(findBy('lower', -6.0)?.rawPrice, 18800);

  assert.equal(findBy('internal', 0.5)?.rawPrice, 20100);
  assert.equal(findBy('internal', 0.25)?.rawPrice, 20050);
  assert.equal(findBy('internal', 0.75)?.rawPrice, 20150);

  // Quadrant multiplier step check (0.25 vs 0.50)
  assert.equal(buildMultiplierList(0.25, 6.0, 0.25).length, 24);
  assert.equal(buildMultiplierList(0.5, 6.0, 0.5).length, 12);
});

test('2. Price rounding accuracy (0.25 tick, 0.01 tick, point, none) and raw price preservation', () => {
  assert.equal(roundPrice(20250.13, 0.25, 'tick'), 20250.25);
  assert.equal(roundPrice(20250.12, 0.25, 'tick'), 20250.0);
  assert.equal(roundPrice(20250.625, 0.25, 'tick'), 20250.75);
  assert.equal(roundPrice(127.536, 0.01, 'tick'), 127.54);
  assert.equal(roundPrice(20250.6, 0.25, 'point'), 20251);
  assert.equal(roundPrice(20250.1375, 0.25, 'none'), 20250.1375);

  const bar = { id: 'b1', date: '2025-01-02', high: 20100.5, low: 20000.0, timeframe: 'D' };
  // Range = 100.5 -> +0.25 = 20100.5 + 25.125 = 20125.625 -> tick rounded 20125.75
  const projs = projectBarLevels(bar, { minK: 0.25, maxK: 0.25, includeMidpoint: false, tickSize: 0.25 });
  const up = projs.find((p) => p.direction === 'upper' && p.k === 0.25);
  assert.equal(up.rawPrice, 20125.625);
  assert.equal(up.roundedPrice, 20125.75);
});

test('3. Unclosed bar exclusion & accurate Weekly / Monthly bar aggregation', () => {
  // Simulated clock: Wednesday 2026-03-11 11:00 AM New York (market OPEN!)
  const nowMidWeek = new Date('2026-03-11T15:00:00Z'); // 11:00 EDT
  assert.equal(isDailyBarCompleted('2026-03-10', 'FUTURE', nowMidWeek), true);
  assert.equal(isDailyBarCompleted('2026-03-11', 'FUTURE', nowMidWeek), false);

  const rawDaily = [
    // Completed Feb 2026 week (Mon Feb 23 – Fri Feb 27)
    { date: '2026-02-23', open: 20000, high: 20200, low: 19900, close: 20100 },
    { date: '2026-02-27', open: 20100, high: 20400, low: 20050, close: 20350 },
    // Completed March Week 1 (Mon Mar 2 – Fri Mar 6)
    { date: '2026-03-02', open: 20360, high: 20500, low: 20200, close: 20450 },
    { date: '2026-03-06', open: 20450, high: 20600, low: 20300, close: 20550 },
    // Current OPEN week (Mon Mar 9 – Wed Mar 11)
    { date: '2026-03-09', open: 20560, high: 20700, low: 20500, close: 20650 },
    { date: '2026-03-10', open: 20650, high: 20800, low: 20600, close: 20750 },
    { date: '2026-03-11', open: 20750, high: 20999, low: 20700, close: 20900 }, // OPEN TODAY -> MUST BE EXCLUDED!
  ];

  const { completed: dailyDone, excludedOpen: dailyOpen } = normalizeDailyBars(rawDaily, 'FUTURE', nowMidWeek);
  assert.equal(dailyDone.length, 6);
  assert.equal(dailyOpen.length, 1);
  assert.equal(dailyOpen[0].date, '2026-03-11');

  const { completed: weeklyDone, excludedOpen: weeklyOpen } = buildWeeklyBars(dailyDone, 'FUTURE', nowMidWeek);
  assert.equal(weeklyDone.length, 2); // Feb W9 and Mar W10 completed
  assert.equal(weeklyOpen.length, 1); // Current week Mar 9–10 NOT closed yet!
  assert.equal(weeklyDone[0].high, 20400);
  assert.equal(weeklyDone[0].low, 19900);
  assert.equal(weeklyDone[0].open, 20000);
  assert.equal(weeklyDone[0].close, 20350);

  const { completed: monthlyDone, excludedOpen: monthlyOpen } = buildMonthlyBars(dailyDone, nowMidWeek);
  assert.equal(monthlyDone.length, 1); // Only 2026-02 is closed!
  assert.equal(monthlyDone[0].ym, '2026-02');
  assert.equal(monthlyOpen.length, 1); // 2026-03 is still open!
  assert.equal(monthlyOpen[0].ym, '2026-03');
});

test('4. Classic SuperFib repeat accuracy, 3-month auto filter & independent candle deduplication', () => {
  // 3-month rule check
  assert.equal(getAutoMinRepeat('2026-01-01', '2026-03-15'), 2); // 73 days <= 90 -> 2x
  assert.equal(getAutoMinRepeat('2024-01-01', '2026-12-11'), 3); // > 90 days -> 3x

  // Three distinct daily bars that all project to EXACTLY 20400.00:
  // Bar 1: H=20200, L=20000, R=200 -> +1.00 = 20400
  // Bar 2: H=20300, L=20200, R=100 -> +1.00 = 20400
  // Bar 3: H=20350, L=20150, R=200 -> +0.25 = 20400
  const bars = [
    { id: '2025-01-02', date: '2025-01-02', high: 20200, low: 20000, open: 20050, close: 20150, timeframe: 'D' },
    { id: '2025-01-03', date: '2025-01-03', high: 20300, low: 20200, open: 20210, close: 20290, timeframe: 'D' },
    { id: '2025-01-06', date: '2025-01-06', high: 20350, low: 20150, open: 20200, close: 20300, timeframe: 'D' },
  ];

  const res = computeClassicSuperFib({
    dailyBars: bars,
    weeklyBars: [],
    monthlyBars: [],
    refPrice: 20300,
    startDate: '2024-01-01',
    endDate: '2025-06-01', // > 90 days -> auto 3x!
    minRepeatMode: 'auto',
    matchTolerancePoints: 0,
    maxDistancePct: 10,
    tickSize: 0.25,
  });

  assert.equal(res.effectiveMinRepeat, 3);
  const lv20400 = res.levels.find((l) => l.price === 20400);
  assert.ok(lv20400, 'Expected 20400 level to be found as 3x');
  assert.equal(lv20400.repeatCount, 3);
  assert.equal(lv20400.repeatTier, '3x');
  assert.equal(lv20400.nD, 3);

  // Independent source bar deduplication test:
  // Single tiny bar (H=20001, L=20000, R=1) projects +0.25=20001.25 and +0.50=20001.50
  // Even with matchTolerancePoints=0.50 (both projections fall inside one cluster),
  // uniqueBarCount MUST be 1 (NOT 2!), so it must NOT falsely pass a 2x threshold!
  const tinyBar = [{ id: 'tiny', date: '2025-01-02', high: 20001, low: 20000, open: 20000, close: 20001, timeframe: 'D' }];
  const dedupRes = computeClassicSuperFib({
    dailyBars: tinyBar,
    refPrice: 20000,
    startDate: '2025-01-01',
    endDate: '2025-01-20',
    minRepeatMode: 'manual',
    manualMinRepeat: 2,
    matchTolerancePoints: 0.5,
    maxDistancePct: 5,
    tickSize: 0.25,
  });
  assert.equal(dedupRes.levels.length, 0, 'Same bar multiple projections must NEVER count as 2x independent bars');
});

test('5. Weighted SuperFib normalization, 1/2/3 scoring, zone width (0.15% ~ 39 pts at 25933.75) & clustering', () => {
  // Check exact TT Vercel width equivalence: 25933.75 * 0.15% = 38.90 ≈ 39 pts
  const syntheticDaily = [];
  let px = 25000;
  for (let i = 0; i < 90; i++) {
    const dt = new Date(Date.UTC(2026, 0, 2 + i));
    const date = dt.toISOString().slice(0, 10);
    const low = px - 120;
    const high = px + 130;
    syntheticDaily.push({ id: date, date, open: px, high, low, close: px + 10, timeframe: 'D' });
    px += 10;
  }
  const { completed: weekly } = buildWeeklyBars(syntheticDaily, 'FUTURE', new Date('2026-12-01T00:00:00Z'));
  const { completed: monthly } = buildMonthlyBars(syntheticDaily, new Date('2026-12-01T00:00:00Z'));

  const wPct = computeWeightedSuperFib({
    dailyBars: syntheticDaily,
    weeklyBars: weekly,
    monthlyBars: monthly,
    refPrice: 25933.75,
    widthMode: 'percent',
    tolPct: 0.15,
    bandPct: 10,
    tickSize: 0.25,
  });

  assert.equal(Math.round(wPct.effectiveWidthAtRef), 39);
  assert.equal(wPct.profile.px.length, 501);
  assert.ok(wPct.zones.length > 0);

  // Verify Score == 3*max(zM,0) + 2*max(zW,0) + 1*max(zD,0) within rounding tolerance
  for (const z of wPct.zones) {
    const expected =
      3 * Math.max(z.zM, 0) + 2 * Math.max(z.zW, 0) + 1 * Math.max(z.zD, 0);
    assert.ok(Math.abs(z.score - expected) <= 0.08, `Zone score mismatch: ${z.score} vs ${expected}`);
    assert.ok(z.zoneHigh > z.price && z.zoneLow < z.price);
    // Unique bar counts must never exceed total projection counts
    assert.ok(z.nD <= z.totalD && z.nW <= z.totalW && z.nM <= z.totalM);
  }

  // Fixed width mode check
  const wFixed = computeWeightedSuperFib({
    dailyBars: syntheticDaily,
    weeklyBars: weekly,
    monthlyBars: monthly,
    refPrice: 25933.75,
    widthMode: 'fixed',
    fixedWidthPoints: 50,
    bandPct: 10,
    tickSize: 0.25,
  });
  assert.equal(wFixed.effectiveWidthAtRef, 50);

  // meanAndStd sanity
  const ms = meanAndStd([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.equal(ms.mean, 5);
  assert.equal(ms.std, 2);
});

test('6. Zero Look-Ahead Bias guarantee in Walk-Forward Backtest', () => {
  // Generate 75 realistic consecutive weekday bars
  const baseBars = [];
  let cur = new Date('2025-01-02T00:00:00Z');
  let p = 20000;
  for (let i = 0; i < 80; i++) {
    while (cur.getUTCDay() === 0 || cur.getUTCDay() === 6) {
      cur.setUTCDate(cur.getUTCDate() + 1);
    }
    const date = cur.toISOString().slice(0, 10);
    const delta = ((i % 5) - 2) * 40;
    const o = p;
    const h = p + 120 + (i % 7) * 15;
    const l = p - 110 - (i % 5) * 10;
    const c = p + delta;
    baseBars.push({ id: date, date, open: o, high: h, low: l, close: c, timeframe: 'D' });
    p = Math.max(15000, c);
    cur.setUTCDate(cur.getUTCDate() + 1);
  }

  const testDate = baseBars[55].date;
  const snapOriginal = buildCausalPriorSnapshot(baseBars, testDate, 'FUTURE');

  // Corrupt ALL bars on or after `testDate` with wild future prices!
  const mutatedBars = baseBars.map((b) =>
    b.date >= testDate
      ? { ...b, open: 99999, high: 120000, low: 5000, close: 88888 }
      : { ...b }
  );
  const snapMutated = buildCausalPriorSnapshot(mutatedBars, testDate, 'FUTURE');

  // Causal snapshot MUST be bit-for-bit identical!
  assert.deepEqual(snapOriginal, snapMutated, 'Future prices leaked into causal snapshot!');
  // Every single bar in daily/weekly/monthly snapshot MUST have close date strictly < testDate
  assert.ok(snapOriginal.daily.every((b) => b.date < testDate));
  assert.ok(snapOriginal.weekly.every((b) => b.endDate < testDate));
  assert.ok(snapOriginal.monthly.every((b) => b.endDate < testDate));

  // Verify full walk-forward backtest runs cleanly without errors
  const bt = runWalkForwardBacktest({
    allCompletedDailyBars: baseBars,
    intraday5mBars: [],
    instrument: getInstrument('NQ=F'),
    startDate: baseBars[0].date,
    endDate: baseBars[baseBars.length - 1].date,
    reactionPct: 0.15,
    breakPct: 0.15,
    maxTestDays: 15,
  });
  assert.equal(bt.daily.daysTested, 15);
  assert.equal(bt.intraday5m.available, false);
});

test('7. Weekly Framework (EM +0.5/+1/+1.5/+2 & negative mirrors, PWC, NWOG, NDOG)', () => {
  const daily = [
    // Week 1 (2026-03-02 Mon to 2026-03-06 Fri) -> PWC = 20000
    { id: '2026-03-02', date: '2026-03-02', open: 19900, high: 20100, low: 19850, close: 19950, timeframe: 'D' },
    { id: '2026-03-06', date: '2026-03-06', open: 19950, high: 20050, low: 19900, close: 20000, timeframe: 'D' },
    // Week 2 (2026-03-09 Mon to 2026-03-11 Wed) -> NWOG = 20000 -> 20080 (CE = 20040)
    { id: '2026-03-09', date: '2026-03-09', open: 20080, high: 20200, low: 20020, close: 20150, timeframe: 'D' },
    { id: '2026-03-10', date: '2026-03-10', open: 20120, high: 20250, low: 20100, close: 20220, timeframe: 'D' },
    { id: '2026-03-11', date: '2026-03-11', open: 20260, high: 20300, low: 20180, close: 20280, timeframe: 'D' },
  ];

  const wf = computeWeeklyFramework({
    allDailyBars: daily,
    hourlyBars: [],
    volBars: [],
    instrument: getInstrument('NQ=F'),
    selectedWeekKey: '2026-W11',
    startDate: '2026-03-01',
    manualEmPoints: 400, // exact testable EM = 400 pts
  });

  assert.equal(wf.pwc.price, 20000);
  const byId = Object.fromEntries(wf.em.levels.map((l) => [l.id, l.price]));
  assert.equal(byId['+2.0'], 20800);
  assert.equal(byId['+1.5'], 20600);
  assert.equal(byId['+1.0'], 20400); // EM Top
  assert.equal(byId['+0.5'], 20200);
  assert.equal(byId['0.0'], 20000);  // PWC
  assert.equal(byId['-0.5'], 19800);
  assert.equal(byId['-1.0'], 19600); // EM Bottom
  assert.equal(byId['-1.5'], 19400);
  assert.equal(byId['-2.0'], 19200);

  // NWOG check
  assert.equal(wf.nwog.prevClose, 20000);
  assert.equal(wf.nwog.openPrice, 20080);
  assert.equal(wf.nwog.ce, 20040);
  assert.equal(wf.nwog.gapPoints, 80);

  // NDOG check (Mon, Tue, Wed)
  assert.equal(wf.ndogs.length, 3);
  assert.equal(wf.ndogs[1].date, '2026-03-10');
  assert.equal(wf.ndogs[1].prevClose, 20150);
  assert.equal(wf.ndogs[1].openPrice, 20120);
  assert.equal(wf.ndogs[1].ce, 20135);
  assert.equal(wf.ndogs[2].date, '2026-03-11');
  assert.equal(wf.ndogs[2].prevClose, 20220);
  assert.equal(wf.ndogs[2].openPrice, 20260);
  assert.equal(wf.ndogs[2].ce, 20240);
});

test('8. Upcoming Week automatic PWC & EM calculation on weekend (without fake NWOG/NDOG)', () => {
  const daily = [
    { id: '2026-12-07', date: '2026-12-07', open: 27011, high: 27120, low: 26373.5, close: 26503.5, timeframe: 'D' },
    { id: '2026-12-11', date: '2026-12-11', open: 25942, high: 26520.75, low: 25638.25, close: 26322.5, timeframe: 'D' },
  ];
  const vxn = [{ id: '2026-12-11', date: '2026-12-11', open: 30, high: 32, low: 29, close: 31.02, timeframe: 'D' }];
  // Simulated Sunday Dec 13, 2026 14:55 ET (after Friday Dec 11 close, before Sunday 18:00 ET open)
  const sundayClock = new Date('2026-12-13T19:55:00Z');

  const wf = computeWeeklyFramework({
    allDailyBars: daily,
    hourlyBars: [],
    volBars: vxn,
    instrument: getInstrument('NQ=F'),
    selectedWeekKey: null, // should auto-select Upcoming Week 2026-W51!
    startDate: '2026-12-01',
    nowDate: sundayClock,
  });

  assert.equal(wf.isUpcoming, true);
  assert.equal(wf.selectedWeek.weekKey, '2026-W51');
  assert.equal(wf.selectedWeek.startDate, '2026-12-14');
  assert.equal(wf.selectedWeek.endDate, '2026-12-18');
  assert.equal(wf.pwc.price, 26322.5);
  assert.equal(wf.pwc.date, '2026-12-11');
  assert.equal(wf.em.levels.length, 9);
  assert.ok(wf.em.emPoints > 850 && wf.em.emPoints < 1000); // straddle-calibrated ~918
  assert.equal(wf.nwog, null); // NEVER fabricate NWOG before Sunday open!
  assert.equal(wf.ndogs.length, 0);
});

test('9. Real OptionCharts.io options-chain HTML parsing & weekly PM-settled EM preference', () => {
  const sampleHtml = `
    <table>
      <tr><td>Dec 14, 2026</td><td>1 DTE</td><td>weekly</td><td>±$415.66</td><td>±1.58%</td><td>$25,927.59</td><td>$26,758.91</td><td>22.26%</td></tr>
      <tr><td>Dec 18, 2026</td><td>5 DTE</td><td>monthly</td><td>±$828.86</td><td>±3.15%</td><td>$25,514.40</td><td>$27,172.11</td><td>29.62%</td></tr>
      <tr><td>Dec 18, 2026</td><td>5 DTE</td><td>weekly</td><td>±$884.58</td><td>±3.36%</td><td>$25,458.67</td><td>$27,227.83</td><td>30.95%</td></tr>
    </table>
  `;
  const parsed = parseOptionChartsHtml(sampleHtml);
  assert.equal(parsed.length, 3);
  // Must prefer PM-settled weekly (±$884.58 / 3.36%) over AM-settled monthly on OPEX Friday Dec 18
  const matched = matchOptionExpForFriday(parsed, '2026-12-18');
  assert.equal(matched.expType, 'weekly');
  assert.equal(matched.emDollars, 884.58);
  assert.equal(matched.emPct, 3.36);

  // Verify computeWeeklyFramework uses real options chain EM when available
  const daily = [
    { id: '2026-12-11', date: '2026-12-11', open: 25942, high: 26520.75, low: 25638.25, close: 26322.5, timeframe: 'D' },
  ];
  const wf = computeWeeklyFramework({
    allDailyBars: daily,
    optionsEmData: { ocSymbol: '^NDX', usePctScaling: true, expirations: parsed },
    instrument: getInstrument('NQ=F'),
    selectedWeekKey: '2026-W51',
    startDate: '2026-12-01',
    nowDate: new Date('2026-12-13T19:55:00Z'),
  });
  assert.equal(wf.em.sourceType, 'options_chain');
  assert.ok(Math.abs(wf.em.emPoints - 884.44) < 0.2);
});

test('10. TT Video Mode: 3-day High/Low Daily Bias state machine & separate Daily/Weekly pools + D+W confluence', () => {
  // Construct exact sequence testing Ahmet's rules:
  // Day 1..4: 3 consecutive low-only sweeps -> BEARISH
  // Day 5: Inside candle -> MUST stay BEARISH
  // Day 6..7: 2 consecutive high-only sweeps -> NEUTRAL
  // Day 8: 3rd consecutive high-only sweep -> BULLISH
  const biasBars = [
    { date: '2026-01-02', open: 20500, high: 20600, low: 20400, close: 20450 },
    { date: '2026-01-05', open: 20450, high: 20550, low: 20300, close: 20350 }, // low_only #1
    { date: '2026-01-06', open: 20350, high: 20500, low: 20200, close: 20250 }, // low_only #2
    { date: '2026-01-07', open: 20250, high: 20400, low: 20100, close: 20150 }, // low_only #3 -> BEARISH
  ];
  const resBear = computeTTDailyBias(biasBars);
  assert.equal(resBear.bias, 'BEARISH');

  // Inside candle must NOT flip or neutralize bias
  biasBars.push({ date: '2026-01-08', open: 20200, high: 20350, low: 20150, close: 20300 });
  const resAfterInside = computeTTDailyBias(biasBars);
  assert.equal(resAfterInside.bias, 'BEARISH');
  assert.equal(resAfterInside.recentDays[resAfterInside.recentDays.length - 1].type, 'inside');

  // 2 consecutive high-only sweeps -> NEUTRAL
  biasBars.push({ date: '2026-01-09', open: 20300, high: 20420, low: 20160, close: 20400 }); // high_only #1
  biasBars.push({ date: '2026-01-12', open: 20400, high: 20520, low: 20200, close: 20500 }); // high_only #2 -> NEUTRAL
  const resNeutral = computeTTDailyBias(biasBars);
  assert.equal(resNeutral.bias, 'NEUTRAL');

  // 3rd consecutive high-only sweep -> BULLISH
  biasBars.push({ date: '2026-01-13', open: 20500, high: 20620, low: 20300, close: 20600 }); // high_only #3 -> BULLISH
  const resBull = computeTTDailyBias(biasBars);
  assert.equal(resBull.bias, 'BULLISH');

  // Separate Daily and Weekly pools + pinpoint D+W confluence at 20400.00
  // Note: AdioAesa/superfib uses High, Low, 0.50, -6..-0.25, +1..+6 (excludes +0.25 & +0.75)
  const dailyPoolBars = [
    { id: '2025-01-02', date: '2025-01-02', open: 20050, high: 20200, low: 20000, close: 20150, timeframe: 'D' }, // +1.00 = 20400
    { id: '2025-01-03', date: '2025-01-03', open: 20210, high: 20300, low: 20200, close: 20290, timeframe: 'D' }, // +1.00 = 20400
    { id: '2025-01-06', date: '2025-01-06', open: 20250, high: 20400, low: 20200, close: 20350, timeframe: 'D' }, // High  = 20400
  ];
  const weeklyPoolBars = [
    { id: '2025-W01', date: '2025-01-03', open: 19900, high: 20200, low: 20000, close: 20150, timeframe: 'W' }, // +1.00 = 20400
    { id: '2025-W02', date: '2025-01-10', open: 20100, high: 20300, low: 20200, close: 20280, timeframe: 'W' }, // +1.00 = 20400
  ];

  const ttRes = computeTTVideoMode({
    dailyBars: dailyPoolBars,
    weeklyBars: weeklyPoolBars,
    allCompletedDailyBars: dailyPoolBars,
    allCompletedWeeklyBars: weeklyPoolBars,
    refPrice: 20300,
    startDate: '2025-01-01',
    endDate: '2025-06-01',
    ttWindow: 'date_range',
    minRepeatMode: 'manual',
    manualMinRepeat: 3,
    maxDistancePct: 10,
  });

  const dw20400 = ttRes.levels.find((l) => l.ttPool === 'D+W' && Math.abs(l.price - 20400) < 0.01);
  assert.ok(dw20400, 'Expected pinpoint D+W confluence at 20400.00');
  assert.equal(dw20400.dailyRepeat, 3);
  assert.equal(dw20400.weeklyRepeat, 2);
  assert.equal(ttRes.counts.confluenceDW >= 1, true);
});

test('11. Live em-week.vercel.app HTML parsing & exact PWC + EM level matching (current & prior week)', () => {
  const sampleEmWeekHtml = `
    <html><body><script>
    const D = {"expiry": "2026-12-18", "anchor": "2026-12-11", "rows": [
      {"symbol": "SPX", "pwc": 7066.17, "em": 188.236, "iv_pct": 24.55, "prev": {"pwc": 7297.07, "em": 173.726}},
      {"symbol": "NDX", "pwc": 26312.8462, "em": 936.488, "iv_pct": 32.79, "prev": {"pwc": 26895.39, "em": 974.063}}
    ]};
    </script></body></html>
  `;
  const parsed = parseEmWeekHtml(sampleEmWeekHtml);
  assert.equal(parsed.expiry, '2026-12-18');
  assert.equal(parsed.anchor, '2026-12-11');
  assert.equal(parsed.rows.length, 2);

  // Current week match for NQ=F -> NDX
  const mCurr = matchEmWeekForFriday(parsed, 'NQ=F', '2026-12-18');
  assert.equal(mCurr.boardSymbol, 'NDX');
  assert.equal(mCurr.isPrevWeek, false);
  assert.equal(mCurr.pwcRaw, 26312.8462);
  assert.equal(mCurr.emRaw, 936.488);

  // Prior week match for NQ=F -> NDX prev
  const mPrev = matchEmWeekForFriday(parsed, 'NQ=F', '2026-12-11');
  assert.equal(mPrev.isPrevWeek, true);
  assert.equal(mPrev.pwcRaw, 26895.39);
  assert.equal(mPrev.emRaw, 974.063);

  // Verify computeWeeklyFramework outputs exact em-week.vercel.app penny-accurate levels for NQ=F
  const daily = [
    { id: '2026-12-11', date: '2026-12-11', open: 25942, high: 26520.75, low: 25638.25, close: 26322.5, timeframe: 'D' },
  ];
  const wf = computeWeeklyFramework({
    allDailyBars: daily,
    emWeekData: parsed,
    instrument: getInstrument('NQ=F'),
    selectedWeekKey: '2026-W51',
    startDate: '2026-12-01',
    nowDate: new Date('2026-12-13T19:55:00Z'),
  });
  assert.equal(wf.em.sourceType, 'em_week');
  assert.equal(wf.pwc.price, 26312.85);
  assert.equal(wf.em.emPoints, 936.49);
  const byId = Object.fromEntries(wf.em.levels.map((l) => [l.id, l.price]));
  assert.equal(byId['+1.0'], 27249.33);
  assert.equal(byId['+0.5'], 26781.09);
  assert.equal(byId['0.0'], 26312.85);
  assert.equal(byId['-0.5'], 25844.6);
  assert.equal(byId['-1.0'], 25376.36);
});

test('12. CME Sunday 18:00 ET futures bar maps to Monday (new week), stays unclosed, and PWC strictly stays Friday close', () => {
  // Simulate Sunday 2026-12-13 19:15 ET (= 2026-12-14T00:15:00Z): CME Globex just opened for Monday 2026-12-14 (2026-W51)
  const sundayOpenClock = new Date('2026-12-14T00:15:00Z');
  const rawBars = [
    { date: '2026-12-07', open: 26923.75, high: 27120, low: 26373.5, close: 26490.75, timestamp: 1796619600 },
    { date: '2026-12-11', open: 25942, high: 26520.75, low: 25638.25, close: 26322.5, timestamp: 1796965200 },
    // Yahoo returns live Sunday 19:08 ET bar stamped 2026-12-13!
    { date: '2026-12-13', open: 26472, high: 26476.5, low: 26329.25, close: 26403.25, timestamp: 1797206880 },
  ];

  const norm = normalizeDailyBars(rawBars, 'FUTURE', sundayOpenClock);
  // 1) Sunday bar MUST shift to Monday 2026-12-14 and be excluded from completed bars!
  assert.equal(norm.completed.length, 2);
  assert.equal(norm.completed[norm.completed.length - 1].date, '2026-12-11');
  assert.equal(norm.excludedOpen.length, 1);
  assert.equal(norm.excludedOpen[0].date, '2026-12-14');

  // 2) Weekly bar for 2026-W50 MUST end on Friday 2026-12-11 (close 26322.50), NEVER corrupted by Sunday open!
  const wk = buildWeeklyBars(norm.completed, 'FUTURE', sundayOpenClock);
  assert.equal(wk.completed.length, 1);
  assert.equal(wk.completed[0].id, '2026-W50');
  assert.equal(wk.completed[0].endDate, '2026-12-11');
  assert.equal(wk.completed[0].close, 26322.5);

  // 3) Weekly framework MUST select 2026-W51 with PWC strictly = Friday 2026-12-11 (26322.50), NEVER Sunday's 26403.25!
  const wf = computeWeeklyFramework({
    allDailyBars: norm.all,
    hourlyBars: [],
    volBars: [],
    instrument: getInstrument('NQ=F'),
    selectedWeekKey: null,
    startDate: '2026-12-01',
    nowDate: sundayOpenClock,
  });
  assert.equal(wf.selectedWeek.weekKey, '2026-W51');
  assert.equal(wf.pwc.date, '2026-12-11');
  assert.equal(wf.pwc.price, 26322.5);
  assert.ok(wf.nwog, 'Live NWOG should be calculated immediately after Sunday CME open');
  assert.equal(wf.nwog.prevClose, 26322.5);
  assert.equal(wf.nwog.openPrice, 26472);

  // 4) Exact AdioAesa/superfib ratio set verification (46 fib ratios: -6..-0.25, 0.50, +1..+6, excluding +0.25/+0.75 + High/Low)
  assert.equal(ADIO_AESA_RATIOS.length, 46);
  assert.equal(ADIO_AESA_RATIOS.includes(0.25), false);
  assert.equal(ADIO_AESA_RATIOS.includes(0.75), false);
  assert.equal(ADIO_AESA_RATIOS.includes(0.5), true);
  assert.equal(ADIO_AESA_RATIOS.includes(-0.25), true);
  assert.equal(ADIO_AESA_RATIOS.includes(1.0), true);
  const sampleAdio = projectAdioAesaBar({ id: 't1', date: '2026-01-02', high: 20200, low: 20000 });
  assert.equal(sampleAdio.length, 48); // High + Low + 46 ratios
  assert.ok(sampleAdio.some((p) => p.direction === 'high' && p.rawPrice === 20200));
  assert.ok(sampleAdio.some((p) => p.direction === 'low' && p.rawPrice === 20000));
  assert.ok(sampleAdio.some((p) => p.direction === 'midpoint' && p.rawPrice === 20100));
  assert.ok(sampleAdio.some((p) => p.direction === 'upper' && p.k === 1 && p.rawPrice === 20400));
  assert.ok(sampleAdio.some((p) => p.direction === 'lower' && p.k === -0.25 && p.rawPrice === 19950));
});

test('13. TT Vercel exact weighted preset (46 ratios) & calendar multi-window 3x/2x/1x recency stacking', () => {
  const sample = projectBarLevels(
    { id: '2025-01', date: '2025-01-31', high: 22093.5, low: 20694, timeframe: 'M' },
    { preset: 'tt_vercel', minK: 0.25, maxK: 6.0, step: 0.25, includeMidpoint: true, tickSize: 0.25 }
  );
  // Exact 46 ratios verified from nq-superfib-levels.vercel.app: 1 midpoint + 21 upper (1.00..6.00) + 24 lower (0.25..6.00)
  assert.equal(sample.length, 46);
  assert.ok(!sample.some((p) => p.direction === 'upper' && p.k < 1.0));
  // Verified live TT zone #2 source: Jan 2025 +3.50x = 26991.75 exact!
  const p35 = sample.find((p) => p.direction === 'upper' && p.k === 3.5);
  assert.equal(p35.roundedPrice, 26991.75);

  // Calendar-day 30 / 60 / 90 day stacking check
  const bars = [
    { id: 'old', date: '2026-08-01', high: 100, low: 90 }, // >90d -> excluded
    { id: 'd75', date: '2026-09-26', high: 100, low: 90 }, // 75d -> 1x
    { id: 'd45', date: '2026-10-26', high: 100, low: 90 }, // 45d -> 2x
    { id: 'd10', date: '2026-11-30', high: 100, low: 90 }, // 10d -> 3x
  ];
  const stacked = applyMultiWindowWeights(bars, 30, 60, 90, '2026-12-10');
  assert.equal(stacked.length, 3);
  assert.equal(stacked.find((b) => b.id === 'd75').recencyWeight, 1);
  assert.equal(stacked.find((b) => b.id === 'd45').recencyWeight, 2);
  assert.equal(stacked.find((b) => b.id === 'd10').recencyWeight, 3);
});

test('14. ^NDX 0.25-tick OHLC parity in TT Modu matches NQ1! lattice without altering equities', () => {
  // Confirm exact exchange tick sizes across all 8 instruments
  assert.equal(getInstrument('NQ=F').tickSize, 0.25);
  assert.equal(getInstrument('^NDX').tickSize, 0.25);
  assert.equal(getInstrument('ES=F').tickSize, 0.25);
  assert.equal(getInstrument('^GSPC').tickSize, 0.01);
  assert.equal(getInstrument('NVDA').tickSize, 0.01);
  assert.equal(getInstrument('TSLA').tickSize, 0.01);
  assert.equal(getInstrument('QQQ').tickSize, 0.01);
  assert.equal(getInstrument('SMH').tickSize, 0.01);

  // Two cash ^NDX candles whose 0.01-cent floats miss exact 0.01 match by a few cents,
  // yet sit on the exact same 0.25 NQ1! lattice -> must match at 20400.00 when inputTick=0.25
  const ndxWeekly = [
    { id: '2025-W01', date: '2025-01-03', open: 20050, high: 20200.04, low: 19999.96, close: 20150, timeframe: 'W' }, // rounds to H=20200, L=20000 -> +1.00 = 20400
    { id: '2025-W02', date: '2025-01-10', open: 20210, high: 20299.97, low: 20200.03, close: 20280, timeframe: 'W' }, // rounds to H=20300, L=20200 -> +1.00 = 20400
  ];
  const rawOnly = computeTTVideoMode({
    weeklyBars: ndxWeekly,
    allCompletedWeeklyBars: ndxWeekly,
    refPrice: 20300,
    startDate: '2025-01-01',
    endDate: '2025-06-01',
    maxDistancePct: 10,
    inputTick: null,
  });
  assert.equal(rawOnly.levels.some((l) => Math.abs(l.price - 20400) < 0.01), false);

  const parity = computeTTVideoMode({
    weeklyBars: ndxWeekly,
    allCompletedWeeklyBars: ndxWeekly,
    refPrice: 20300,
    startDate: '2025-01-01',
    endDate: '2025-06-01',
    maxDistancePct: 10,
    inputTick: 0.25,
  });
  assert.equal(parity.precisionUsed.inputTick, 0.25);
  assert.equal(parity.levels.some((l) => l.ttPool === 'W' && Math.abs(l.price - 20400) < 0.01), true);
});

test('15. Yahoo v8 last-bar null close recovery (regularMarketPrice) & flat 16:00 ET intraday tick cleanup', () => {
  // Simulate Yahoo v8 ^NDX response on Dec 16 morning where Dec 15 bar has O/H/L valid but close=null
  const mockDaily = {
    meta: {
      symbol: '^NDX',
      exchangeName: 'NIM',
      exchangeTimezoneName: 'America/New_York',
      currency: 'USD',
      instrumentType: 'INDEX',
      regularMarketPrice: 25728.479,
      regularMarketTime: Math.floor(new Date('2026-12-15T22:15:59Z').getTime() / 1000),
    },
    timestamp: [
      Math.floor(new Date('2026-12-14T14:30:00Z').getTime() / 1000),
      Math.floor(new Date('2026-12-15T14:30:00Z').getTime() / 1000),
    ],
    indicators: {
      quote: [
        {
          open: [26348.99, 26196.82],
          high: [26700.72, 26245.02],
          low: [25947.61, 25725.86],
          close: [25951.63, null],
          volume: [8671120000, 1553178000],
        },
      ],
    },
  };
  const parsedD = parseDailyResult(mockDaily, 'INDEX');
  assert.equal(parsedD.bars.length, 2);
  assert.equal(parsedD.bars[1].date, '2026-12-15');
  assert.equal(parsedD.bars[1].close, 25728.479);

  // Simulate Yahoo intraday phantom zero-range 16:00 ET settlement print
  const mockIntra = {
    timestamp: [
      Math.floor(new Date('2026-12-15T20:30:00Z').getTime() / 1000), // 15:30 ET
      Math.floor(new Date('2026-12-15T21:00:00Z').getTime() / 1000), // 16:00 ET flat print
    ],
    indicators: {
      quote: [
        {
          open: [25907.2, 25728.5],
          high: [25945.3, 25728.5],
          low: [25728.2, 25728.5],
          close: [25728.2, 25728.5],
          volume: [0, 0],
        },
      ],
    },
  };
  const parsedI = parseIntradayResult(mockIntra);
  assert.equal(parsedI.bars.length, 1);
  assert.equal(parsedI.bars[0].timeET, '15:30');
  assert.equal(parsedI.bars[0].close, 25728.5);
});
