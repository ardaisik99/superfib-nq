function fmt(v, d = 2) {
  if (v == null || !Number.isFinite(Number(v))) return '—';
  return Number(v).toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d });
}

function getEtToTrOffsetHours() {
  try {
    const now = new Date();
    const nyH = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hour: '2-digit', hourCycle: 'h23' }).format(now));
    const trH = Number(new Intl.DateTimeFormat('en-US', { timeZone: 'Europe/Istanbul', hour: '2-digit', hourCycle: 'h23' }).format(now));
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

function resolveStrategyMeta(ev) {
  const motStr = String(ev?.motor || '');
  const isV18 =
    ev?.strategyId === 'v18_1m' ||
    ev?.strategyId === 'v16_1m' ||
    motStr.includes('1m v18') ||
    motStr.includes('1m v16') ||
    motStr.includes('1dk') ||
    motStr.includes('IB_SWP') ||
    motStr.includes('SF★EM');
  if (isV18) {
    return {
      is1m: true,
      title: '1dk Roket v18',
      shortTag: '1dk',
      defaultLockR: 0.15,
      defaultTp2R: 2.60,
    };
  }
  return {
    is1m: false,
    title: '5dk v13',
    shortTag: '5dk',
    defaultLockR: 0.10,
    defaultTp2R: 2.30,
  };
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
  const meta = resolveStrategyMeta(ev);
  const isLong = ev.dir === 'LONG';
  const badge = isLong ? '🟢 <b>LONG</b>' : '🔴 <b>SHORT</b>';
  const partPct = ev.partPct != null ? Number(ev.partPct) : (meta.is1m ? 0 : 40);
  const tp1Note = partPct > 0
    ? `<i>(%${partPct} kapat · Stop → ${fmt(ev.lockSL)})</i>`
    : `<i>(Stop → ${fmt(ev.lockSL)})</i>`;

  return [
    `${badge} — <b>${meta.title}</b>`,
    `🎯 Giriş: <code>${fmt(ev.entry)}</code>`,
    `🛑 SL: <code>${fmt(ev.sl)}</code>`,
    `✅ TP1: <code>${fmt(ev.tp1)}</code> ${tp1Note}`,
    `🚀 TP2: <code>${fmt(ev.tp2)}</code>`,
  ].join('\n');
}

export function formatManageEvent(ev) {
  const meta = resolveStrategyMeta(ev);
  const partPct = ev.partPct != null ? Number(ev.partPct) : (meta.is1m ? 0 : 40);
  const dir = ev.dir === 'LONG' ? 'LONG' : 'SHORT';

  if (ev.type === 'TP1') {
    const act = partPct > 0
      ? `%${partPct} kapat, stopu <code>${fmt(ev.lockSL)}</code> yap`
      : `Stopu <code>${fmt(ev.lockSL)}</code> yap`;
    return [
      `✅ <b>TP1 GELDİ — ${dir} (${meta.shortTag})</b>`,
      `🔒 ${act} · TP2: <code>${fmt(ev.tp2)}</code>`,
    ].join('\n');
  }
  if (ev.type === 'TP2') {
    return [
      `🚀 <b>TP2 VURULDU — ${dir} (${meta.shortTag})</b>`,
      `💰 Çıkış: <code>${fmt(ev.exitPx)}</code>`,
    ].join('\n');
  }
  if (ev.type === 'LOCK_EXIT') {
    return [
      `🔒 <b>KÂR KİLİDİ STOP — ${dir} (${meta.shortTag})</b>`,
      `💰 Çıkış: <code>${fmt(ev.exitPx)}</code>`,
    ].join('\n');
  }
  return [
    `🛑 <b>STOP OLDU — ${dir} (${meta.shortTag})</b>`,
    `📍 Çıkış: <code>${fmt(ev.exitPx)}</code>`,
  ].join('\n');
}

function formatPosLine(label, activePos, todayTrades) {
  const trades = todayTrades || [];
  const daySumR = trades.reduce((acc, t) => acc + t.rNet, 0);
  const sumStr = trades.length
    ? `${trades.length} işlem (${daySumR >= 0 ? '+' : ''}${daySumR.toFixed(2)}R)`
    : 'İşlem yok';
  if (!activePos) {
    return `⚪ <b>${label}:</b> Açık yok · Bugün: ${sumStr}`;
  }
  return [
    `${activePos.dirLabel === 'LONG' ? '🟢' : '🔴'} <b>${label}: ${activePos.dirLabel}</b> @ <code>${fmt(activePos.entry)}</code>`,
    `  SL: <code>${fmt(activePos.activeSL)}</code> · TP1: <code>${fmt(activePos.tp1)}</code> · TP2: <code>${fmt(activePos.tp2)}</code>`,
  ].join('\n');
}

export function formatStatusSnapshot(resV13, resV18 = null) {
  const s = resV13.snapshot;
  const v13Block = formatPosLine('5dk v13', s.activePos, s.todayTrades);
  const v18Block = resV18?.snapshot
    ? '\n' + formatPosLine('1dk Roket v18', resV18.snapshot.activePos, resV18.snapshot.todayTrades)
    : '';
  const timeTxt = resV18?.latestClosedBarET
    ? `${resV18.latestClosedBarET} ET (${etToTrTime(resV18.latestClosedBarET)})`
    : `${resV13.latestClosedBarET} ET (${etToTrTime(resV13.latestClosedBarET)})`;

  const emNote = s.emPts
    ? ` · EM: ±<code>${fmt(s.emPts, 1)}</code> (${s.emSource || 'OptionCharts'})`
    : '';

  return [
    `📊 <b>SuperFib NQ Durum</b> · 🕒 ${timeTxt}`,
    `💵 NDX: <code>${fmt(s.ndxPrice)}</code> · PWC: <code>${fmt(s.pwc, 1)}</code> (${s.emPos >= 0 ? '+' : ''}${s.emPos} EM)${emNote}`,
    ``,
    v13Block + v18Block,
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
      return `📡 <b>SuperFib NQ Alarm</b>\n<code>${rawBody.slice(0, 500)}</code>`;
    }
  }
  if (!data) return null;

  const mot = String(data.motor || 'SuperFib v13');
  const isV18 = mot.includes('1m v18') || mot.includes('1m v16') || mot.includes('1dk');
  const evType = String(data.event || 'ENTRY').toUpperCase();
  if (evType === 'EOD') return null;

  if (evType === 'ENTRY') {
    return formatEntrySignal({
      strategyId: isV18 ? 'v18_1m' : 'v13_5m',
      dir: String(data.dir || 'LONG').toUpperCase(),
      motor: mot,
      entry: Number(data.entry),
      sl: Number(data.sl),
      tp1: Number(data.tp1),
      lockSL: Number(data.lock),
      tp2: Number(data.tp2),
      partPct: isV18 ? 0 : 40,
    });
  }
  return formatManageEvent({
    strategyId: isV18 ? 'v18_1m' : 'v13_5m',
    type: evType,
    dir: String(data.dir || '').toUpperCase(),
    motor: mot,
    entry: Number(data.entry),
    exitPx: Number(data.exit || data.price),
    lockSL: Number(data.lock),
    tp2: Number(data.tp2 || data.exit),
    partPct: isV18 ? 0 : 40,
  });
}
