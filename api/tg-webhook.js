import { scanNqV13Live } from '../server/engine/nqV13Signals.js';
import { scanNqV16_1mLive } from '../server/engine/nqV16_1mSignals.js';
import {
  sendTelegramMessage,
  formatStatusSnapshot,
  formatEntrySignal,
  formatManageEvent,
} from '../server/engine/telegramFormat.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).json({ ok: true, service: 'SuperFib NQ Dual-Engine (5m v13 + 1m v16) Telegram Webhook' });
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
        ? `✅ <b>ÇİFT MOTOR canlı sinyal akışı bu sohbete KİLİTLİ ve AKTİF!</b>\n  • <b>SuperFib NQ v13 [5dk]</b> — 3-Motor (SF + TWAP + 5m FVG)\n  • <b>⚡ SuperFib NQ 1m Pro+ v16 [1dk]</b> — 5-Motor + EM Füzyon + Yaz Kalkanı + Seri Freni`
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
          `• /durum — Anlık NDX, PWC/EM, VXN, sarı SuperFib bölgeleri + <b>5dk v13 & 1dk v16</b> aktif pozisyonları`,
          `• /tara — Bugünün <b>5dk v13</b> ve <b>1dk Pro+ v16</b> son sinyallerini hemen tara`,
          `• /test — İki stratejinin örnek canlı sinyal kartlarını gönder (<code>/test 1m</code> sadece 1dk)`,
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
        'Test Bildirimi (Gerçek İşlem Değildir)'
      );
      await sendTelegramMessage(token, chatId, sample1m);
      return res.status(200).json({ ok: true, cmd: 'test' });
    }

    if (cmd === '/durum') {
      const now = new Date();
      const [resV13, resV16] = await Promise.all([
        scanNqV13Live({ now }),
        scanNqV16_1mLive({ now }).catch(() => null),
      ]);
      await sendTelegramMessage(token, chatId, formatStatusSnapshot(resV13, resV16));
      return res.status(200).json({ ok: true, cmd: 'durum' });
    }

    if (cmd === '/tara') {
      const now = new Date();
      const [resV13, resV16] = await Promise.all([
        scanNqV13Live({ now }),
        scanNqV16_1mLive({ now }).catch(() => null),
      ]);
      const lines = [formatStatusSnapshot(resV13, resV16)];
      if (resV13.todayEvents.length > 0) {
        const last5 = resV13.todayEvents[resV13.todayEvents.length - 1];
        const card5 = last5.type === 'ENTRY' ? formatEntrySignal(last5) : formatManageEvent(last5);
        lines.push(`\n━━━━━━━━━━━━━━━\n📌 <b>Bugünün Son [5dk v13] Sinyali:</b>\n${card5}`);
      }
      if (resV16 && resV16.todayEvents.length > 0) {
        const last1 = resV16.todayEvents[resV16.todayEvents.length - 1];
        const card1 = last1.type === 'ENTRY' ? formatEntrySignal(last1) : formatManageEvent(last1);
        lines.push(`\n━━━━━━━━━━━━━━━\n⚡ <b>Bugünün Son [1dk Pro+ v16] Sinyali:</b>\n${card1}`);
      }
      await sendTelegramMessage(token, chatId, lines.join('\n'));
      return res.status(200).json({
        ok: true,
        cmd: 'tara',
        eventsV13: resV13.todayEvents.length,
        eventsV16: resV16 ? resV16.todayEvents.length : 0,
      });
    }

    return res.status(200).json({ ok: true, ignored: true });
  } catch (err) {
    console.error('[tg-webhook] error:', err);
    return res.status(200).json({ ok: false, error: err?.message });
  }
}
