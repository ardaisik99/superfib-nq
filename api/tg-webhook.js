import { scanNqV13Live } from '../server/engine/nqV13Signals.js';
import {
  sendTelegramMessage,
  formatStatusSnapshot,
  formatEntrySignal,
  formatManageEvent,
} from '../server/engine/telegramFormat.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).json({ ok: true, service: 'SuperFib NQ v13 Telegram Webhook' });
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
    const cmd = text.split(/\s+/)[0].split('@')[0].toLowerCase();

    if (cmd === '/start' || cmd === '/yardim' || cmd === '/help') {
      const configuredChat = process.env.TELEGRAM_CHAT_ID;
      const bindNote = configuredChat === chatId
        ? `✅ <b>Otomatik 5dk canlı sinyal akışı bu sohbete KİLİTLİ ve AKTİF!</b>`
        : `🔑 <b>Chat ID'n:</b> <code>${chatId}</code>\n<i>Otomatik 5dk sinyallerin bu sohbete gelmesi için bu numarayı asistana iletmen yeterli.</i>`;

      await sendTelegramMessage(
        token,
        chatId,
        [
          `🤖 <b>SuperFib NQ v13 Canlı Sinyal Botu Hazır!</b>`,
          ``,
          bindNote,
          ``,
          `📌 <b>Komutlar:</b>`,
          `• /durum — Anlık NDX fiyatı, PWC/EM, TWAP, ADX ve en yakın sarı SuperFib bölgeleri`,
          `• /tara — Bugünün 5dk işlemlerini ve aktif pozisyonu hemen tara`,
          `• /test — Örnek canlı sinyal kartı gönder (bildirim sesi kontrolü)`,
        ].join('\n')
      );
      return res.status(200).json({ ok: true, cmd: 'start', chatId });
    }

    if (cmd === '/test') {
      const sample = formatEntrySignal(
        {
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
      await sendTelegramMessage(token, chatId, sample);
      return res.status(200).json({ ok: true, cmd: 'test' });
    }

    if (cmd === '/durum') {
      const result = await scanNqV13Live({ now: new Date() });
      await sendTelegramMessage(token, chatId, formatStatusSnapshot(result));
      return res.status(200).json({ ok: true, cmd: 'durum' });
    }

    if (cmd === '/tara') {
      const result = await scanNqV13Live({ now: new Date() });
      const lines = [formatStatusSnapshot(result)];
      if (result.todayEvents.length > 0) {
        const lastEv = result.todayEvents[result.todayEvents.length - 1];
        const card = lastEv.type === 'ENTRY' ? formatEntrySignal(lastEv) : formatManageEvent(lastEv);
        lines.push(`\n━━━━━━━━━━━━━━━\n📌 <b>Bugünün Son Sinyali:</b>\n${card}`);
      }
      await sendTelegramMessage(token, chatId, lines.join('\n'));
      return res.status(200).json({ ok: true, cmd: 'tara', events: result.todayEvents.length });
    }

    return res.status(200).json({ ok: true, ignored: true });
  } catch (err) {
    console.error('[tg-webhook] error:', err);
    return res.status(200).json({ ok: false, error: err?.message });
  }
}
