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

export function formatEntrySignal(ev, sourceTag = 'Otonom 5dk Tarayıcı') {
  const isLong = ev.dir === 'LONG';
  const badge = isLong ? '🟢 <b>LONG SİNYALİ</b>' : '🔴 <b>SHORT SİNYALİ</b>';
  const nqLine = ev.nqEstEntry ? `\n📊 <b>NQ1! Tahmini:</b> <code>${fmt(ev.nqEstEntry)}</code> (makas ${ev.basis >= 0 ? '+' : ''}${ev.basis})` : '';
  const emLine = ev.pwc ? `\n🧭 <b>PWC / EM:</b> ${fmt(ev.pwc, 1)} (${ev.emPos >= 0 ? '+' : ''}${ev.emPos} EM)` : '';
  const trTime = etToTrTime(ev.timeET);
  return [
    `${badge} — <b>SuperFib NQ v13</b>`,
    `⚙️ <b>Motor:</b> <code>${ev.motor || 'v13'}</code>  ·  🕒 ${ev.timeET || 'Canlı'} ET (${trTime})`,
    ``,
    `🎯 <b>Giriş (NDX):</b> <code>${fmt(ev.entry)}</code>${nqLine}`,
    `🛑 <b>Stop Loss (-1.0R):</b> <code>${fmt(ev.sl)}</code>  <i>(${fmt(ev.riskPts, 1)} puan)</i>`,
    `✅ <b>TP1 (+1.00R · %40 Kapat):</b> <code>${fmt(ev.tp1)}</code>`,
    `🔒 <b>TP1 Sonrası Kâr Kilidi (+0.10R):</b> <code>${fmt(ev.lockSL)}</code>`,
    `🚀 <b>TP2 (+${fmt(ev.tp2R || 2.30, 2)}R · %60 Runner):</b> <code>${fmt(ev.tp2)}</code>`,
    ``,
    `💼 <b>Fon Riski ($100k · %1 = $${fmt(ev.riskUsd || 1000, 0)}):</b> <code>${ev.qty || '—'} birim (CFD)</code>${emLine}`,
    `📡 <i>Kaynak: ${sourceTag}</i>`,
  ].join('\n');
}

export function formatManageEvent(ev) {
  const icon =
    ev.type === 'TP1' ? '✅' :
    ev.type === 'TP2' ? '🚀' :
    ev.type === 'LOCK_EXIT' ? '🔒' :
    ev.type === 'EOD' ? '🕒' : '🛑';
  const title =
    ev.type === 'TP1' ? 'TP1 ALINDI (+1.00R) — STOP KİLİDİ' :
    ev.type === 'TP2' ? 'TP2 HEDEF VURULDU!' :
    ev.type === 'LOCK_EXIT' ? 'KÂR KİLİDİ İLE KAPANDI' :
    ev.type === 'EOD' ? 'GÜN SONU KAPANIS (EOD)' : 'STOP LOSS OLDU';
  const rSign = ev.rNet >= 0 ? '+' : '';
  const usd = Math.round((ev.rNet || 0) * (ev.riskUsd || 1000));
  const usdStr = `${usd >= 0 ? '+$' : '-$'}${Math.abs(usd).toLocaleString('en-US')}`;
  const extra = ev.type === 'TP1'
    ? `\n👉 <b>Aksiyon:</b> Pozisyonun <b>%40</b>'ını kapat, kalan <b>%60</b>'ın stopunu <code>${fmt(ev.lockSL)}</code> (+0.10R) kâr kilidine çek!`
    : `\n💰 <b>Net Sonuç:</b> <b>${rSign}${fmt(ev.rNet, 2)}R</b> (${usdStr})`;
  return [
    `${icon} <b>${title}</b> — <b>${ev.dir} [${ev.motor}]</b>`,
    `📍 <b>Giriş:</b> <code>${fmt(ev.entry)}</code>  →  <b>Çıkış:</b> <code>${fmt(ev.exitPx)}</code>`,
    `🕒 ${ev.timeET} ET (${etToTrTime(ev.timeET)})${extra}`,
  ].join('\n');
}

export function formatStatusSnapshot(res) {
  const s = res.snapshot;
  const biasD = s.dailyEma20 ? (s.ndxPrice > s.dailyEma20 ? '🟢 YUKARI' : '🔴 AŞAĞI') : '—';
  const biasPwc = s.pwc ? (s.ndxPrice > s.pwc ? '🟢 PWC ÜSTÜ' : '🔴 PWC ALTI') : '—';
  const bias5m = s.ema20 && s.ema50
    ? (s.ema20 > s.ema50 ? '🟢 5dk BOĞA' : '🔴 5dk AYI') + (s.emaRising ? ' ↗' : ' ↘')
    : '—';
  const adxTag = s.dailyAdx != null
    ? `${s.dailyAdx}` + (s.dailyAdx >= 20 ? ' (Güçlü Trend)' : s.dailyAdx >= 15 ? ' (TWAP/FVG Açık)' : ' (Yatay/Chop)')
    : '—';

  const upLines = (s.aboveZones || []).length
    ? s.aboveZones.map((z) => `  • #${z.rank} (${z.score.toFixed(1)}) <code>${fmt(z.zoneLow, 1)}–${fmt(z.zoneHigh, 1)}</code>`).join('\n')
    : '  • —';
  const dnLines = (s.belowZones || []).length
    ? s.belowZones.map((z) => `  • #${z.rank} (${z.score.toFixed(1)}) <code>${fmt(z.zoneLow, 1)}–${fmt(z.zoneHigh, 1)}</code>`).join('\n')
    : '  • —';

  let posBlock = '⚪ <b>Aktif Pozisyon:</b> Yok (Yeni kurulum bekleniyor)';
  if (s.activePos) {
    const p = s.activePos;
    const rS = p.liveR >= 0 ? '+' : '';
    posBlock = [
      `${p.dirLabel === 'LONG' ? '🟢' : '🔴'} <b>AKTİF İŞLEM: ${p.dirLabel} [${p.motor}]</b>`,
      `  Giriş: <code>${fmt(p.entry)}</code> · Anlık: <b>${rS}${fmt(p.liveR, 2)}R</b>${p.tp1Hit ? ' (TP1 Alındı ✅)' : ''}`,
      `  SL: <code>${fmt(p.activeSL)}</code> · TP1: <code>${fmt(p.tp1)}</code> · TP2: <code>${fmt(p.tp2)}</code>`,
    ].join('\n');
  }

  const daySumR = (s.todayTrades || []).reduce((acc, t) => acc + t.rNet, 0);
  const dayStr = (s.todayTrades || []).length
    ? `${s.todayTrades.length} işlem (${daySumR >= 0 ? '+' : ''}${daySumR.toFixed(2)}R)`
    : 'Henüz kapalı işlem yok';

  return [
    `📊 <b>SuperFib NQ v13 — Canlı Piyasa Durumu</b>`,
    `🕒 Son Kapalı 5dk Mum: <code>${res.latestDate} ${res.latestClosedBarET} ET</code> (${etToTrTime(res.latestClosedBarET)})`,
    ``,
    `💵 <b>NDX Spot:</b> <code>${fmt(s.ndxPrice)}</code>` + (s.nqPrice ? `  ·  <b>NQ=F:</b> <code>${fmt(s.nqPrice)}</code>` : ''),
    `🧭 <b>Haftalık PWC:</b> <code>${fmt(s.pwc, 1)}</code> (${biasPwc} · ${s.emPos >= 0 ? '+' : ''}${s.emPos} EM)`,
    `📈 <b>Günlük EMA20:</b> <code>${fmt(s.dailyEma20, 1)}</code> (${biasD})  ·  <b>ADX(14):</b> <code>${adxTag}</code>`,
    `⚡ <b>Seans TWAP:</b> <code>${fmt(s.twap, 1)}</code>  ·  <b>5dk Trend:</b> ${bias5m}`,
    ``,
    `🟨 <b>Üstteki Sarı SuperFib Dirençleri:</b>\n${upLines}`,
    `🟨 <b>Alttaki Sarı SuperFib Destekleri:</b>\n${dnLines}`,
    ``,
    posBlock,
    `📋 <b>Bugünkü Özet:</b> ${dayStr}`,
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
      return `📡 <b>TradingView SuperFib NQ v13 Alarmı</b>\n\n<code>${rawBody.slice(0, 1500)}</code>`;
    }
  }
  if (!data) return `📡 <b>TradingView SuperFib NQ v13 Alarmı</b>`;

  const evType = String(data.event || 'ENTRY').toUpperCase();
  if (evType === 'ENTRY') {
    return formatEntrySignal(
      {
        dir: String(data.dir || 'LONG').toUpperCase(),
        motor: data.motor || 'SuperFib v13',
        timeET: data.time || 'Canlı Mum',
        entry: Number(data.entry),
        sl: Number(data.sl),
        tp1: Number(data.tp1),
        lockSL: Number(data.lock),
        tp2: Number(data.tp2),
        tp2R: Number(data.tp2R || 2.30),
        riskPts: Number(data.riskPts || Math.abs(Number(data.entry) - Number(data.sl))),
        qty: data.qty,
        riskUsd: Number(data.riskUsd || 1000),
        pwc: data.pwc ? Number(data.pwc) : null,
        emPos: data.emPos != null ? Number(data.emPos) : 0,
      },
      `TradingView Anlık Webhook (${data.ticker || 'NDX'})`
    );
  }
  return formatManageEvent({
    type: evType,
    dir: String(data.dir || '').toUpperCase(),
    motor: data.motor || 'v13',
    entry: Number(data.entry),
    exitPx: Number(data.exit || data.price),
    lockSL: Number(data.lock),
    rNet: Number(data.rNet || 0),
    riskUsd: Number(data.riskUsd || 1000),
    timeET: data.time || 'Canlı',
  });
}
