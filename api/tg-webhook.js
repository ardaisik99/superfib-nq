import { scanNqV18_1mRoketLive } from '../server/engine/nqV16_1mSignals.js';
import {
  sendTelegramMessage,
  formatStatusSnapshot,
  formatEntrySignal,
  formatManageEvent,
} from '../server/engine/telegramFormat.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(200).json({ ok: true, service: 'SuperFib 1m Telegram Webhook' });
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

    if (cmd === '/start' || cmd === '/yardim' || cmd === '/help') {
      const configuredChat = process.env.TELEGRAM_CHAT_ID;
      const bindNote =
        configuredChat === chatId
          ? `✅ <b>SuperFib 1m canlı sinyal akışı bu sohbete KİLİTLİ ve AKTİF!</b>`
          : `🔑 <b>Chat ID'n:</b> <code>${chatId}</code>`;

      await sendTelegramMessage(
        token,
        chatId,
        [
          `🚀 <b>SuperFib 1m Canlı Sinyal Botu</b>`,
          ``,
          bindNote,
          ``,
          `📌 <b>Komutlar:</b>`,
          `• /durum — Anlık NDX, PWC, OptionCharts EM ve aktif pozisyon`,
          `• /tara — Bugünün son <b>SuperFib 1m</b> sinyalini göster`,
          `• /test — Örnek sinyal kartı gönder`,
        ].join('\n')
      );
      return res.status(200).json({ ok: true, cmd: 'start', chatId });
    }

    if (cmd === '/test') {
      const sample1m = formatEntrySignal({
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
      await sendTelegramMessage(token, chatId, `${sample1m}\n<i>(Test — Gerçek işlem değildir)</i>`);
      return res.status(200).json({ ok: true, cmd: 'test' });
    }

    if (cmd === '/durum') {
      const resV18 = await scanNqV18_1mRoketLive({ now: new Date() });
      await sendTelegramMessage(token, chatId, formatStatusSnapshot(resV18));
      return res.status(200).json({ ok: true, cmd: 'durum' });
    }

    if (cmd === '/tara') {
      const resV18 = await scanNqV18_1mRoketLive({ now: new Date() });
      const lines = [formatStatusSnapshot(resV18)];
      if (resV18.todayEvents.length > 0) {
        const last1 = resV18.todayEvents[resV18.todayEvents.length - 1];
        const card1 = last1.type === 'ENTRY' ? formatEntrySignal(last1) : formatManageEvent(last1);
        if (card1) lines.push(`\n━━━━━━━━━━━━━━━\n${card1}`);
      }
      await sendTelegramMessage(token, chatId, lines.join('\n'));
      return res.status(200).json({
        ok: true,
        cmd: 'tara',
        eventsV18: resV18.todayEvents.length,
      });
    }

    return res.status(200).json({ ok: true, ignored: true });
  } catch (err) {
    console.error('[tg-webhook] error:', err);
    return res.status(200).json({ ok: false, error: err?.message });
  }
}
