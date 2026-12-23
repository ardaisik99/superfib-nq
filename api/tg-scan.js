import { scanNqV13Live } from '../server/engine/nqV13Signals.js';
import { scanNqV16_1mLive } from '../server/engine/nqV16_1mSignals.js';
import {
  sendTelegramMessage,
  formatEntrySignal,
  formatManageEvent,
  formatStatusSnapshot,
} from '../server/engine/telegramFormat.js';

// In-memory duplicate guard for warm serverless instances
const SENT_EVENT_IDS = new Set();

function rememberEvent(id) {
  SENT_EVENT_IDS.add(id);
  if (SENT_EVENT_IDS.size > 400) {
    const first = SENT_EVENT_IDS.values().next().value;
    SENT_EVENT_IDS.delete(first);
  }
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const queryKey = String(req.query?.key || '');
  const authHeader = String(req.headers['authorization'] || '').replace(/^Bearer\s+/i, '');
  if (secret && queryKey !== secret && authHeader !== secret) {
    return res.status(401).json({ error: 'Geçersiz erişim anahtarı (key).' });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = String(req.query?.chat_id || process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!token) return res.status(500).json({ error: 'TELEGRAM_BOT_TOKEN eksik.' });
  if (!chatId) {
    return res.status(200).json({
      ok: false,
      waitingForChatId: true,
      message: 'TELEGRAM_CHAT_ID henüz ayarlanmadı. Bota /start yazıp Chat ID tanımlayın.',
    });
  }

  try {
    const strategyParam = String(req.query?.strategy || 'all').toLowerCase();
    const runV13 = strategyParam === 'all' || strategyParam === 'v13' || strategyParam === '5m';
    const runV16 = strategyParam === 'all' || strategyParam === 'v16' || strategyParam === '1m';
    const includeLondon = req.query?.london === '1' || req.query?.london === 'true';
    const window5m = Math.max(4, Math.min(30, Number(req.query?.window || 6)));
    const window1m = Math.max(1, Math.min(15, Number(req.query?.window1m || 2.5)));
    const sinceMs1m = Math.max(0, Number(req.query?.since_ms || 0));
    const forceStatus = req.query?.status === '1';
    const forceTest = String(req.query?.test || '');

    if (forceTest === '1' || forceTest === '1m' || forceTest === 'all') {
      if (forceTest !== '1m') {
        const sampleV13 = formatEntrySignal(
          {
            strategyId: 'v13_5m',
            dir: 'LONG',
            motor: 'TWAP + EMA20 (TEST)',
            timeET: '10:15',
            entry: 27740.0,
            sl: 27690.0,
            tp1: 27790.0,
            lockSL: 27745.0,
            tp2: 27855.0,
            tp2R: 2.30,
            riskPts: 50.0,
            qty: 20,
            riskUsd: 1000,
            pwc: 27370.7,
            emPos: 0.45,
          },
          'Bağlantı Testi (Gerçek İşlem Değildir)'
        );
        await sendTelegramMessage(token, chatId, sampleV13);
      }
      if (forceTest === '1m' || forceTest === 'all') {
        const sampleV16 = formatEntrySignal(
          {
            strategyId: 'v16_1m',
            dir: 'LONG',
            motor: 'SF★EM #2 (7.5) (TEST)',
            timeET: '10:16',
            entry: 27745.0,
            sl: 27715.0,
            tp1: 27775.0,
            lockSL: 27748.0,
            tp2: 27814.0,
            tp1R: 1.0,
            tp2R: 2.30,
            partPct: 40,
            riskPts: 30.0,
            qty: 25,
            riskUsd: 750,
            riskPct: 0.75,
            pwc: 27370.7,
            emPos: 0.46,
          },
          'Bağlantı Testi (Gerçek İşlem Değildir)'
        );
        await sendTelegramMessage(token, chatId, sampleV16);
      }
      return res.status(200).json({ ok: true, sentTest: forceTest });
    }

    const now = new Date();
    const [resV13, resV16] = await Promise.all([
      runV13 ? scanNqV13Live({ includeLondon, recentWindowMin: window5m, now }) : Promise.resolve(null),
      runV16 ? scanNqV16_1mLive({ recentWindowMin: window1m, sinceMs: sinceMs1m, now }).catch((err) => ({ error: err?.message })) : Promise.resolve(null),
    ]);

    if (forceStatus) {
      const base = resV13 || (await scanNqV13Live({ includeLondon, recentWindowMin: window5m, now }));
      const v16Ok = resV16 && !resV16.error ? resV16 : null;
      await sendTelegramMessage(token, chatId, formatStatusSnapshot(base, v16Ok));
      return res.status(200).json({
        ok: true,
        sentStatus: true,
        latest5mBarET: base.latestClosedBarET,
        latest1mBarET: v16Ok?.latestClosedBarET || null,
      });
    }

    const sent = [];

    if (resV13 && !resV13.error) {
      for (const ev of resV13.recentEvents || []) {
        if (SENT_EVENT_IDS.has(ev.id)) continue;
        const html = ev.type === 'ENTRY'
          ? formatEntrySignal(ev, 'SuperFib NQ v13 · 5dk Otonom Motor')
          : formatManageEvent(ev);
        await sendTelegramMessage(token, chatId, html);
        rememberEvent(ev.id);
        sent.push({ strategy: 'v13_5m', id: ev.id, type: ev.type, dir: ev.dir, motor: ev.motor });
      }
    }

    if (resV16 && !resV16.error) {
      for (const ev of resV16.recentEvents || []) {
        if (SENT_EVENT_IDS.has(ev.id)) continue;
        const html = ev.type === 'ENTRY'
          ? formatEntrySignal(ev, 'SuperFib NQ 1m Pro+ v16 · 1dk Otonom Motor')
          : formatManageEvent(ev);
        await sendTelegramMessage(token, chatId, html);
        rememberEvent(ev.id);
        sent.push({ strategy: 'v16_1m', id: ev.id, type: ev.type, dir: ev.dir, motor: ev.motor });
      }
    }

    return res.status(200).json({
      ok: true,
      strategy: strategyParam,
      scannedAtISO: now.toISOString(),
      v13: resV13 && !resV13.error
        ? {
            latestDate: resV13.latestDate,
            latestClosedBarET: resV13.latestClosedBarET,
            latestClosedBarAgeSec: resV13.latestClosedBarAgeSec,
            todayEventsCount: resV13.todayEvents.length,
            activePos: resV13.snapshot.activePos
              ? {
                  dir: resV13.snapshot.activePos.dirLabel,
                  motor: resV13.snapshot.activePos.motor,
                  entry: resV13.snapshot.activePos.entry,
                  liveR: resV13.snapshot.activePos.liveR,
                }
              : null,
          }
        : null,
      v16_1m: resV16 && !resV16.error
        ? {
            latestDate: resV16.latestDate,
            latestClosedBarET: resV16.latestClosedBarET,
            latestClosedBarCloseMs: resV16.latestClosedBarCloseMs,
            latestClosedBarAgeSec: resV16.latestClosedBarAgeSec,
            todayEventsCount: resV16.todayEvents.length,
            streakBrakeActive: resV16.snapshot.streakBrakeActive,
            activePos: resV16.snapshot.activePos
              ? {
                  dir: resV16.snapshot.activePos.dirLabel,
                  motor: resV16.snapshot.activePos.motor,
                  entry: resV16.snapshot.activePos.entry,
                  liveR: resV16.snapshot.activePos.liveR,
                }
              : null,
          }
        : resV16?.error
        ? { error: resV16.error }
        : null,
      latest1mCloseMs: resV16 && !resV16.error ? resV16.latestClosedBarCloseMs : 0,
      sentCount: sent.length,
      sent,
    });
  } catch (err) {
    console.error('[tg-scan] error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Tarama hatası' });
  }
}
