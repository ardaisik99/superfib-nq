import { scanNqV13Live } from '../server/engine/nqV13Signals.js';
import {
  sendTelegramMessage,
  formatEntrySignal,
  formatManageEvent,
  formatStatusSnapshot,
} from '../server/engine/telegramFormat.js';

// In-memory duplicate guard for warm serverless instances
const SENT_EVENT_IDS = new Set();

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
    const includeLondon = req.query?.london === '1' || req.query?.london === 'true';
    const windowMin = Math.max(4, Math.min(30, Number(req.query?.window || 6)));
    const forceStatus = req.query?.status === '1';
    const forceTest = req.query?.test === '1';

    if (forceTest) {
      const sample = formatEntrySignal(
        {
          dir: 'LONG',
          motor: 'SuperFib NQ v13 (CANLI TEST)',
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
        'Bağlantı Testi'
      );
      await sendTelegramMessage(token, chatId, sample);
      return res.status(200).json({ ok: true, sentTest: true });
    }

    const result = await scanNqV13Live({
      includeLondon,
      recentWindowMin: windowMin,
      now: new Date(),
    });

    if (forceStatus) {
      await sendTelegramMessage(token, chatId, formatStatusSnapshot(result));
      return res.status(200).json({
        ok: true,
        sentStatus: true,
        latestClosedBarET: result.latestClosedBarET,
      });
    }

    const sent = [];
    for (const ev of result.recentEvents) {
      if (SENT_EVENT_IDS.has(ev.id)) continue;
      const html = ev.type === 'ENTRY'
        ? formatEntrySignal(ev, 'SuperFib NQ v13 · 5dk Otonom Motor')
        : formatManageEvent(ev);
      await sendTelegramMessage(token, chatId, html);
      SENT_EVENT_IDS.add(ev.id);
      if (SENT_EVENT_IDS.size > 200) {
        const first = SENT_EVENT_IDS.values().next().value;
        SENT_EVENT_IDS.delete(first);
      }
      sent.push({ id: ev.id, type: ev.type, dir: ev.dir, motor: ev.motor });
    }

    return res.status(200).json({
      ok: true,
      scannedAtISO: result.scannedAtISO,
      latestDate: result.latestDate,
      latestClosedBarET: result.latestClosedBarET,
      latestClosedBarAgeSec: result.latestClosedBarAgeSec,
      todayEventsCount: result.todayEvents.length,
      sentCount: sent.length,
      sent,
      activePos: result.snapshot.activePos
        ? {
            dir: result.snapshot.activePos.dirLabel,
            motor: result.snapshot.activePos.motor,
            entry: result.snapshot.activePos.entry,
            liveR: result.snapshot.activePos.liveR,
          }
        : null,
    });
  } catch (err) {
    console.error('[tg-scan] error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Tarama hatası' });
  }
}
