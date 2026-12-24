import { sendTelegramMessage, formatTvWebhookPayload } from '../server/engine/telegramFormat.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    return res.status(200).json({
      ok: true,
      service: 'SuperFib NQ Dual-Engine (5m v13 + 1m Roket v18) TradingView Instant Webhook (<1s)',
      usage: 'TradingView Alarm -> Webhook URL olarak POST gönderin (?key=...)',
    });
  }

  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  const queryKey = String(req.query?.key || '');
  if (secret && queryKey !== secret) {
    return res.status(401).json({ error: 'Geçersiz webhook anahtarı (key).' });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = String(req.query?.chat_id || process.env.TELEGRAM_CHAT_ID || '').trim();
  if (!token || !chatId) {
    return res.status(500).json({ error: 'TELEGRAM_BOT_TOKEN veya TELEGRAM_CHAT_ID tanımlı değil.' });
  }

  try {
    const html = formatTvWebhookPayload(req.body);
    if (!html) return res.status(200).json({ ok: true, skipped: true });
    await sendTelegramMessage(token, chatId, html);
    return res.status(200).json({ ok: true, delivered: true });
  } catch (err) {
    console.error('[tv-webhook] error:', err);
    return res.status(500).json({ ok: false, error: err?.message || 'Gönderim hatası' });
  }
}
