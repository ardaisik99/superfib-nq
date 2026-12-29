function fmt(v, d = 2) {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  return Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function getEtToTrOffsetHours() {
  try {
    const now = new Date();
    const nyH = Number(
      new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' }).format(now)
    );
    const trH = Number(
      new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Istanbul', hour: '2-digit', hourCycle: 'h23' }).format(now)
    );
    return (trH - nyH + 24) % 24;
  } catch {
    return 8;
  }
}

function etToTrTime(timeET) {
  if (!timeET || !String(timeET).includes(':')) return timeET || '—';
  const [h, m] = String(timeET).split(':').map(Number);
  const trH = (h + getEtToTrOffsetHours()) % 24;
  return `${String(trH).padStart(2, '0')}:${String(m).padStart(2, '0')} TR`;
}

export async function sendTelegramMessage(token, chatId, htmlText) {
  if (!token || !chatId) {
    throw new Error('TELEGRAM_BOT_TOKEN veya TELEGRAM_CHAT_ID eksik.');
  }
  const url = `https://api.telegram.org/bot${token}/sendMessage`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: String(chatId),
      text: htmlText,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
    }),
  });
  const json = await res.json();
  if (!res.ok || !json.ok) {
    throw new Error(`Telegram API hatası: ${json.description || res.status}`);
  }
  return json.result;
}

export function formatEntrySignal(ev) {
  const isLong = ev.dir === 'LONG';
  const badge = isLong ? '🟢 <b>LONG</b>' : '🔴 <b>SHORT</b>';
  const partPct = ev.partPct != null ? Number(ev.partPct) : 0;
  const tp1Note =
    partPct > 0
      ? `<i>(%${partPct} kapat · Stop → ${fmt(ev.lockSL)})</i>`
      : `<i>(Stop → ${fmt(ev.lockSL)})</i>`;

  return [
    `${badge} — <b>SuperFib 1m</b>`,
    `🎯 Giriş: <code>${fmt(ev.entry)}</code>`,
    `🛑 SL: <code>${fmt(ev.sl)}</code>`,
    `✅ TP1: <code>${fmt(ev.tp1)}</code> ${tp1Note}`,
    `🚀 TP2: <code>${fmt(ev.tp2)}</code>`,
  ].join('\n');
}

export function formatManageEvent(ev) {
  if (!ev || ev.type === 'EOD') return null;
  const partPct = ev.partPct != null ? Number(ev.partPct) : 0;
  const dir = ev.dir === 'LONG' ? 'LONG' : 'SHORT';

  if (ev.type === 'TP1') {
    const act =
      partPct > 0
        ? `%${partPct} kapat, stopu <code>${fmt(ev.lockSL)}</code> yap`
        : `Stopu <code>${fmt(ev.lockSL)}</code> yap`;
    return [
      `✅ <b>TP1 GELDİ — ${dir}</b>`,
      `🔒 ${act} · TP2: <code>${fmt(ev.tp2)}</code>`,
    ].join('\n');
  }
  if (ev.type === 'TP2') {
    return [
      `🚀 <b>TP2 VURULDU — ${dir}</b>`,
      `💰 Çıkış: <code>${fmt(ev.exitPx)}</code>`,
    ].join('\n');
  }
  if (ev.type === 'LOCK_EXIT') {
    return [
      `🔒 <b>KÂR KİLİDİ STOP — ${dir}</b>`,
      `💰 Çıkış: <code>${fmt(ev.exitPx)}</code>`,
    ].join('\n');
  }
  return [
    `🛑 <b>STOP OLDU — ${dir}</b>`,
    `📍 Çıkış: <code>${fmt(ev.exitPx)}</code>`,
  ].join('\n');
}

function formatPosLine(activePos, todayTrades) {
  const trades = todayTrades || [];
  const daySumR = trades.reduce((acc, t) => acc + t.rNet, 0);
  const sumStr = trades.length
    ? `${trades.length} işlem (${daySumR >= 0 ? '+' : ''}${daySumR.toFixed(2)}R)`
    : 'İşlem yok';
  if (!activePos) {
    return `⚪ <b>SuperFib 1m:</b> Açık yok · Bugün: ${sumStr}`;
  }
  return [
    `${activePos.dirLabel === 'LONG' ? '🟢' : '🔴'} <b>SuperFib 1m: ${activePos.dirLabel}</b> @ <code>${fmt(activePos.entry)}</code>`,
    `  SL: <code>${fmt(activePos.activeSL)}</code> · TP1: <code>${fmt(activePos.tp1)}</code> · TP2: <code>${fmt(activePos.tp2)}</code>`,
  ].join('\n');
}

export function formatStatusSnapshot(resMain, resAlt = null) {
  const r = resAlt?.snapshot ? resAlt : resMain;
  const s = r.snapshot;
  const timeTxt = `${r.latestClosedBarET} ET (${etToTrTime(r.latestClosedBarET)})`;
  const emNote = s.emPts
    ? ` · EM: ±<code>${fmt(s.emPts, 1)}</code> (${s.emSource || 'OptionCharts'})`
    : '';

  return [
    `📊 <b>SuperFib 1m Durum</b> · 🕒 ${timeTxt}`,
    `💵 NDX: <code>${fmt(s.ndxPrice)}</code> · PWC: <code>${fmt(s.pwc, 1)}</code> (${s.emPos >= 0 ? '+' : ''}${s.emPos} EM)${emNote}`,
    ``,
    formatPosLine(s.activePos, s.todayTrades),
  ].join('\n');
}

export function formatTvWebhookPayload(rawBody) {
  let data = null;
  if (rawBody && typeof rawBody === 'object') {
    data = rawBody;
  } else if (typeof rawBody === 'string') {
    try {
      data = JSON.parse(rawBody.trim());
    } catch {
      return `📡 <b>SuperFib 1m</b>\n<code>${rawBody.slice(0, 500)}</code>`;
    }
  }
  if (!data) return null;

  const evType = String(data.event || 'ENTRY').toUpperCase();
  if (evType === 'EOD') return null;

  if (evType === 'ENTRY') {
    return formatEntrySignal({
      strategyId: 'v18_1m',
      dir: String(data.dir || 'LONG').toUpperCase(),
      motor: String(data.motor || 'SuperFib 1m'),
      entry: Number(data.entry),
      sl: Number(data.sl),
      tp1: Number(data.tp1),
      lockSL: Number(data.lock),
      tp2: Number(data.tp2),
      partPct: data.partPct != null ? Number(data.partPct) : 0,
    });
  }
  return formatManageEvent({
    strategyId: 'v18_1m',
    type: evType,
    dir: String(data.dir || '').toUpperCase(),
    motor: String(data.motor || 'SuperFib 1m'),
    entry: Number(data.entry),
    exitPx: Number(data.exit || data.price),
    lockSL: Number(data.lock),
    tp2: Number(data.tp2 || data.exit),
    partPct: data.partPct != null ? Number(data.partPct) : 0,
  });
}
