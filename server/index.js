import express from 'express';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

import { getInstrument, INSTRUMENT_LIST } from './engine/instruments.js';
import { normalizeDailyBars } from './engine/bars.js';
import {
  buildAnalyzePayload,
  buildChartBarsPayload,
  parseBool,
  parseNum,
} from './engine/analyzeCore.js';
import { fetchEmWeekBoard } from './engine/emWeek.js';
import { fetchOptionChartsExpectedMove, loadWeeklyOptionChartsSnapshots } from './engine/optionsEm.js';
import { computeCorrelationSnapshot } from './engine/correlation.js';
import { runWalkForwardBacktest } from './engine/backtest.js';
import { fetchDailySeries, fetchIntradaySeries } from './engine/yahoo.js';
import pineAllHandler from '../api/pine-all.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.resolve(__dirname, '../dist');
const PORT = Number(process.env.PORT) || 3456;

const app = express();
app.use(express.json());

app.get('/api/instruments', (_req, res) => {
  res.json({ instruments: INSTRUMENT_LIST });
});

app.get('/api/chart-bars', async (req, res) => {
  try {
    const symbol = String(req.query.symbol || 'NQ=F');
    const tf = String(req.query.tf || '1d');
    const startDate = String(req.query.startDate || '2024-01-01');
    const endDate = req.query.endDate ? String(req.query.endDate) : null;
    const forceRefresh = parseBool(req.query.forceRefresh, false);
    const inst = getInstrument(symbol);

    if (tf === '15m' || tf === '1h' || tf === '4h') {
      const fetchIv = tf === '15m' ? '15m' : '1h';
      const intradaySeries = await fetchIntradaySeries(inst.symbol, fetchIv, '60d', { forceRefresh });
      return res.json(
        buildChartBarsPayload({
          inst,
          tf,
          startDate,
          endDate,
          intradaySeries,
          now: new Date(),
        })
      );
    }

    const dailySeries = await fetchDailySeries(inst.symbol, inst.type, { forceRefresh });
    return res.json(
      buildChartBarsPayload({
        inst,
        tf,
        startDate,
        endDate,
        dailySeries,
        now: new Date(),
      })
    );
  } catch (err) {
    res.status(503).json({ error: err.message || 'Grafik mumları alınamadı.' });
  }
});

app.get('/api/pine-all', (req, res) => pineAllHandler(req, res));

app.get('/api/analyze', async (req, res) => {
  try {
    const symbol = String(req.query.symbol || 'NQ=F');
    const inst = getInstrument(symbol);
    const forceRefresh = parseBool(req.query.forceRefresh, false);

    const [dailySeries, hourlySeries, volSeries, emWeekData, optionsEmData] = await Promise.all([
      fetchDailySeries(inst.symbol, inst.type, { forceRefresh }),
      fetchIntradaySeries(inst.symbol, '1h', '60d', { forceRefresh }),
      inst.volSymbol
        ? fetchDailySeries(inst.volSymbol, 'INDEX', { forceRefresh }).catch(() => null)
        : Promise.resolve(null),
      fetchEmWeekBoard({ forceRefresh }).catch(() => null),
      fetchOptionChartsExpectedMove(inst.symbol, { forceRefresh }).catch(() => null),
    ]);

    const payload = buildAnalyzePayload({
      inst,
      dailySeries,
      hourlySeries,
      volSeries,
      emWeekData,
      optionsEmData,
      weeklyOptionChartsSnapshots: loadWeeklyOptionChartsSnapshots(),
      query: req.query,
      now: new Date(),
    });
    res.json(payload);
  } catch (err) {
    res.status(503).json({
      error: err.message || 'Veri alınırken beklenmeyen bir hata oluştu.',
      noFakeDataNotice:
        'Gerçek piyasa verisi çekilemedi ve kayıtlı önbellek bulunamadı. Sistem kesinlikle sahte fiyat verisi üretmez.',
    });
  }
});

app.get('/api/correlation', async (req, res) => {
  try {
    const startDate = String(req.query.startDate || '2024-01-01');
    const endDate = req.query.endDate ? String(req.query.endDate) : null;
    const mode = req.query.mode === 'classic' ? 'classic' : 'weighted';
    const forceRefresh = parseBool(req.query.forceRefresh, false);

    let referenceLevelOverrides = {};
    if (req.query.refs) {
      try {
        referenceLevelOverrides = JSON.parse(String(req.query.refs));
      } catch {
        referenceLevelOverrides = {};
      }
    }

    const snapshot = await computeCorrelationSnapshot({
      startDate,
      endDate,
      mode,
      referenceLevelOverrides,
      weightedConfig: {
        windowMode: req.query.windowMode === 'tt_multi_window' ? 'tt_multi_window' : 'date_range',
        tolPct: parseNum(req.query.tolPct, 0.15),
      },
      classicConfig: {
        minRepeatMode: req.query.minRepeatMode === 'manual' ? 'manual' : 'auto',
        manualMinRepeat: parseNum(req.query.manualMinRepeat, 3),
        matchTolerancePoints: parseNum(req.query.matchTolerancePoints, 0),
      },
      forceRefresh,
    });

    res.json(snapshot);
  } catch (err) {
    res.status(503).json({ error: err.message || 'Korelasyon verileri alınamadı.' });
  }
});

app.get('/api/backtest', async (req, res) => {
  try {
    const symbol = String(req.query.symbol || 'NQ=F');
    const inst = getInstrument(symbol);
    const startDate = String(req.query.startDate || '2024-01-01');
    const endDate = req.query.endDate ? String(req.query.endDate) : null;
    const forceRefresh = parseBool(req.query.forceRefresh, false);

    const [dailySeries, intraday5m] = await Promise.all([
      fetchDailySeries(inst.symbol, inst.type, { forceRefresh }),
      fetchIntradaySeries(inst.symbol, '5m', '60d', { forceRefresh }),
    ]);

    const { completed: allCompletedDaily } = normalizeDailyBars(dailySeries.bars, inst.type);

    const report = runWalkForwardBacktest({
      allCompletedDailyBars: allCompletedDaily,
      intraday5mBars: intraday5m?.bars || [],
      instrument: inst,
      startDate,
      endDate,
      reactionPct: parseNum(req.query.reactionPct, 0.15),
      breakPct: parseNum(req.query.breakPct, 0.15),
      costPoints:
        req.query.costPoints !== undefined
          ? parseNum(req.query.costPoints, inst.defaultCostPoints)
          : inst.defaultCostPoints,
      projectionConfig: {
        preset: req.query.preset === 'tt_vercel' ? 'tt_vercel' : 'symmetric',
        minK: parseNum(req.query.minK, 0.25),
        maxK: parseNum(req.query.maxK, 6.0),
        step: parseNum(req.query.step, 0.25) === 0.5 ? 0.5 : 0.25,
        includeMidpoint: parseBool(req.query.includeMidpoint, true),
      },
      weightedConfig: {
        windowMode: req.query.windowMode === 'tt_multi_window' ? 'tt_multi_window' : 'date_range',
        widthMode: req.query.widthMode === 'fixed' ? 'fixed' : 'percent',
        tolPct: parseNum(req.query.tolPct, 0.15),
        fixedWidthPoints: parseNum(req.query.fixedWidthPoints, inst.defaultFixedZoneWidth),
      },
      classicConfig: {
        matchTolerancePoints: parseNum(req.query.matchTolerancePoints, 0),
      },
      maxTestDays: parseNum(req.query.maxTestDays, 140),
    });

    res.json({
      ...report,
      dataStatus: {
        source: dailySeries.source,
        isStale: dailySeries.isStale,
        staleReason: dailySeries.staleReason,
        intraday5mBarsCount: intraday5m?.bars?.length || 0,
      },
    });
  } catch (err) {
    res.status(503).json({ error: err.message || 'Backtest çalıştırılamadı.' });
  }
});

// Serve built React frontend in production
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('*', (req, res) => {
    if (req.path.startsWith('/api/')) {
      return res.status(404).json({ error: 'API uç noktası bulunamadı' });
    }
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`SuperFib Analiz Sunucusu aktif: http://localhost:${PORT}`);
});
