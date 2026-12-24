import { scanNqV13Live } from '../server/engine/nqV13Signals.js';
import { scanNqV18_1mRoketLive } from '../server/engine/nqV16_1mSignals.js';
import {
  sendTelegramMessage,
  formatStatusSnapshot,
  formatEntrySignal,
  formatManageEvent,
} from '../server/engine/telegramFormat.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).json({ ok: true, service: 'SuperFib NQ Dual-Engine (5m v13 + 1m Roket v18) Telegram Webhook' });
  }

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const headerSecret = req.headers['x-telegram-bot-api-secret-token'];
  if (secret && headerSecret !== secret) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    return res.status(500).json({ error: 'TELEGRAM_BOT_TOKEN tanımlı değil.' });
  }

  try {
    const update = typeof req.body === 'string' ? JSON.parse(req.body) : req.body || {};
    const msg = update.message || update.channel_post;
    if (!msg || !msg.chat?.id) {
      return res.status(200).json({ ok: true, ignored: true });
    }

    const chatId = String(msg.chat.id);
    const text = String(msg.text || '').trim();
    const parts = text.split(/\s+/);
    const cmd = parts[0].split('@')[0].toLowerCase();
    const arg = (parts[1] || '').toLowerCase();

    if (cmd === '/start' || cmd === '/yardim' || cmd === '/help') {
      const configuredChat = process.env.TELEGRAM_CHAT_ID;
      const bindNote = configuredChat === chatId
        ? `✅ <b>ÇİFT MOTOR canlı sinyal akışı bu sohbete KİLİTLİ ve AKTİF!</b>\n  • <b>SuperFib NQ v13 [5dk]</b> — 3-Motor (SF + TWAP + 5m FVG)\n  • <b>🚀 SuperFib NQ 1m Roket v18 [1dk]</b> — 3-Motor (SF★EM + 7.5sa FVG + IB) · No-Split (+2.6R/+3.6R) · A+ %1.75 / A %1.25 · Seri + DD Kalkanı`
        : `🔑 <b>Chat ID'n:</b> <code>${chatId}</code>\n<i>Otomatik canlı sinyallerin bu sohbete gelmesi için bu numarayı asistana iletmen yeterli.</i>`;

      await sendTelegramMessage(
        token,
        chatId,
        [
          `🤖 <b>SuperFib NQ Çift Motor Canlı Sinyal Botu Hazır!</b>`,
          ``,
          bindNote,
          ``,
          `📌 <b>Komutlar:</b>`,
          `• /durum — Anlık NDX, PWC/EM, VXN, sarı SuperFib bölgeleri + <b>5dk v13 & 🚀 1dk Roket v18</b> aktif pozisyonları`,
          `• /tara — Bugünün <b>5dk v13</b> ve <b>🚀 1dk Roket v18</b> son sinyallerini hemen tara`,
          `• /test — İki stratejinin örnek canlı sinyal kartlarını gönder (<code>/test 1m</code> sadece 1dk Roket)`,
        ].join('\n')
      );
      return res.status(200).json({ ok: true, cmd: 'start', chatId });
    }

    if (cmd === '/test') {
      if (arg !== '1m') {
        const sample5m = formatEntrySignal(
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
          'Test Bildirimi (Gerçek İşlem Değildir)'
        );
        await sendTelegramMessage(token, chatId, sample5m);
      }
      const sample1m = formatEntrySignal(
        {
          strategyId: 'v18_1m',
          dir: 'LONG',
          motor: 'SF★EM #2 (7.5) (TEST)',
          tierLabel: 'A+',
          timeET: '10:16',
          entry: 27745.0,
          sl: 27715.0,
          tp1: 27775.0,
          lockSL: 27749.5,
          lockR: 0.15,
          tp2: 27823.0,
          tp1R: 1.0,
          tp2R: 2.60,
          partPct: 0,
          riskPts: 30.0,
          qty: 58,
          riskUsd: 1750,
          riskPct: 1.75,
          pwc: 27370.7,
          emPos: 0.46,
        },
        'Test Bildirimi (Gerçek İşlem Değildir)'
      );
      await sendTelegramMessage(token, chatId, sample1m);
      return res.status(200).json({ ok: true, cmd: 'test' });
    }

    if (cmd === '/durum') {
      const now = new Date();
      const [resV13, resV18] = await Promise.all([
        scanNqV13Live({ now }),
        scanNqV18_1mRoketLive({ now }).catch(() => null),
      ]);
      await sendTelegramMessage(token, chatId, formatStatusSnapshot(resV13, resV18));
      return res.status(200).json({ ok: true, cmd: 'durum' });
    }

    if (cmd === '/tara') {
      const now = new Date();
      const [resV13, resV18] = await Promise.all([
        scanNqV13Live({ now }),
        scanNqV18_1mRoketLive({ now }).catch(() => null),
      ]);
      const lines = [formatStatusSnapshot(resV13, resV18)];
      if (resV13.todayEvents.length > 0) {
        const last5 = resV13.todayEvents[resV13.todayEvents.length - 1];
        const card5 = last5.type === 'ENTRY' ? formatEntrySignal(last5) : formatManageEvent(last5);
        lines.push(`\n━━━━━━━━━━━━━━━\n📌 <b>Bugünün Son [5dk v13] Sinyali:</b>\n${card5}`);
      }
      if (resV18 && resV18.todayEvents.length > 0) {
        const last1 = resV18.todayEvents[resV18.todayEvents.length - 1];
        const card1 = last1.type === 'ENTRY' ? formatEntrySignal(last1) : formatManageEvent(last1);
        lines.push(`\n━━━━━━━━━━━━━━━\n🚀 <b>Bugünün Son [1dk Roket v18] Sinyali:</b>\n${card1}`);
      }
      await sendTelegramMessage(token, chatId, lines.join('\n'));
      return res.status(200).json({
        ok: true,
        cmd: 'tara',
        eventsV13: resV13.todayEvents.length,
        eventsV18: resV18 ? resV18.todayEvents.length : 0,
      });
    }

    return res.status(200).json({ ok: true, ignored: true });
  } catch (err) {
    console.error('[tg-webhook] error:', err);
    return res.status(200).json({ ok: false, error: err?.message });
  }
}
