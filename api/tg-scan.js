import { scanNqV18_1mRoketLive } from '../server/engine/nqV16_1mSignals.js';
import {
  sendTelegramMessage,
  formatEntrySignal,
  formatManageEvent,
  formatStatusSnapshot,
} from '../server/engine/telegramFormat.js';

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
    const window1m = Math.max(1, Math.min(15, Number(req.query?.window1m || 3)));
    const sinceMs1m = Math.max(0, Number(req.query?.since_ms || 0));
    const skipSet = new Set(
      String(req.query?.skip_ids || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    );
    const forceStatus = req.query?.status === '1';
    const forceTest = String(req.query?.test || '');

    if (forceTest === '1' || forceTest === '1m' || forceTest === 'all') {
      const sampleV18 = formatEntrySignal({
        strategyId: 'v18_1m',
        dir: 'LONG',
        motor: 'SF★EM #2 (TEST)',
        entry: 27745.0,
        sl: 27715.0,
        tp1: 27775.0,
        lockSL: 27749.5,
        tp2: 27823.0,
        partPct: 0,
      });
      await sendTelegramMessage(token, chatId, sampleV18);
      return res.status(200).json({ ok: true, sentTest: '1m' });
    }

    const now = new Date();
    const resV18 = await scanNqV18_1mRoketLive({
      recentWindowMin: window1m,
      sinceMs: sinceMs1m,
      now,
    });

    if (forceStatus) {
      await sendTelegramMessage(token, chatId, formatStatusSnapshot(resV18));
      return res.status(200).json({
        ok: true,
        sentStatus: true,
        latest1mBarET: resV18.latestClosedBarET,
      });
    }

    const sent = [];
    for (const ev of resV18.recentEvents || []) {
      if (ev.type === 'EOD' || SENT_EVENT_IDS.has(ev.id) || skipSet.has(ev.id)) continue;
      const html = ev.type === 'ENTRY' ? formatEntrySignal(ev) : formatManageEvent(ev);
      if (!html) continue;
      await sendTelegramMessage(token, chatId, html);
      rememberEvent(ev.id);
      sent.push({ strategy: 'SuperFib_1m', id: ev.id, type: ev.type, dir: ev.dir, motor: ev.motor });
    }

    return res.status(200).json({
      ok: true,
      strategy: '1m',
      scannedAtISO: now.toISOString(),
      v18_1m: {
        latestDate: resV18.latestDate,
        latestClosedBarET: resV18.latestClosedBarET,
        latestClosedBarCloseMs: resV18.latestClosedBarCloseMs,
        latestClosedBarAgeSec: resV18.latestClosedBarAgeSec,
        todayEventsCount: resV18.todayEvents.length,
        activePos: resV18.snapshot.activePos
          ? {
              dir: resV18.snapshot.activePos.dirLabel,
              motor: resV18.snapshot.activePos.motor,
              entry: resV18.snapshot.activePos.entry,
              liveR: resV18.snapshot.activePos.liveR,
            }
          : null,
      },
      latest1mCloseMs: resV18.latestClosedBarCloseMs,
      sentCount: sent.length,
      sent,
    });
  } catch (err) {
    console.error('[tg-scan] error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Tarama hatası' });
  }
}
