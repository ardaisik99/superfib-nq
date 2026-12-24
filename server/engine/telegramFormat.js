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
      title: '🚀 SuperFib NQ 1m Roket v18 [1dk]',
      shortTag: '1dk v18',
      defaultSource: 'SuperFib NQ 1m Roket v18 · 1dk Otonom Motor',
      defaultRiskUsd: 1250,
      defaultRiskPct: 1.25,
      defaultLockR: 0.15,
      defaultTp2R: 2.60,
    };
  }
  return {
    is1m: false,
    title: 'SuperFib NQ v13 [5dk]',
    shortTag: '5dk v13',
    defaultSource: 'SuperFib NQ v13 · 5dk Otonom Motor',
    defaultRiskUsd: 1000,
    defaultRiskPct: 1.0,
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

export function formatEntrySignal(ev, sourceTag = null) {
  const meta = resolveStrategyMeta(ev);
  const isLong = ev.dir === 'LONG';
  const badge = isLong ? '🟢 <b>LONG SİNYALİ</b>' : '🔴 <b>SHORT SİNYALİ</b>';
  const nqLine = ev.nqEstEntry ? `\n📊 <b>NQ1! Tahmini:</b> <code>${fmt(ev.nqEstEntry)}</code> (makas ${ev.basis >= 0 ? '+' : ''}${ev.basis})` : '';
  const emLine = ev.pwc ? `\n🧭 <b>PWC / EM:</b> ${fmt(ev.pwc, 1)} (${ev.emPos >= 0 ? '+' : ''}${ev.emPos} EM)` : '';
  const trTime = etToTrTime(ev.timeET);
  const partPct = ev.partPct != null ? Number(ev.partPct) : (meta.is1m ? 0 : 40);
  const remPct = Math.max(0, 100 - partPct);
  const tp1R = Number(ev.tp1R || 1.0);
  const lockR = Number(ev.lockR != null ? ev.lockR : meta.defaultLockR);
  const tp2R = Number(ev.tp2R || meta.defaultTp2R);
  const riskUsd = Number(ev.riskUsd || meta.defaultRiskUsd);
  const riskPctVal = ev.riskPct != null ? Number(ev.riskPct) : Number(((riskUsd / 100000) * 100).toFixed(2));
  const tierTag = ev.tierLabel ? ` [${ev.tierLabel}]` : '';

  const multNotes = [];
  if (ev.emMult && ev.emMult !== 1) multNotes.push(`EM ${ev.emMult}x`);
  if (ev.brkMult && ev.brkMult !== 1) multNotes.push(`Seri Freni ${ev.brkMult}x`);
  if (ev.ddMult && ev.ddMult !== 1) multNotes.push(`DD Kalkanı ${ev.ddMult}x`);
  const multSuffix = multNotes.length > 0 ? ` · ${multNotes.join(' · ')}` : '';

  const tpLines = partPct === 0
    ? [
        `🔒 <b>Kâr Kilidi Tetik (+${fmt(tp1R, 2)}R · BÖLME %100 Devam):</b> <code>${fmt(ev.tp1)}</code> → SL <code>${fmt(ev.lockSL)}</code> (+${fmt(lockR, 2)}R)`,
        `🚀 <b>TP2 Roket (+${fmt(tp2R, 2)}R · %100 Tam Hedef):</b> <code>${fmt(ev.tp2)}</code>`,
      ]
    : [
        `✅ <b>TP1 (+${fmt(tp1R, 2)}R · %${partPct} Kapat):</b> <code>${fmt(ev.tp1)}</code>`,
        `🔒 <b>TP1 Sonrası Kâr Kilidi (+${fmt(lockR, 2)}R):</b> <code>${fmt(ev.lockSL)}</code>`,
        `🚀 <b>TP2 (+${fmt(tp2R, 2)}R · %${remPct} Runner):</b> <code>${fmt(ev.tp2)}</code>`,
      ];

  return [
    `${badge} — <b>${meta.title}</b>`,
    `⚙️ <b>Motor:</b> <code>${ev.motor || meta.shortTag}${tierTag}</code>  ·  🕒 ${ev.timeET || 'Canlı'} ET (${trTime})`,
    ``,
    `🎯 <b>Giriş (NDX):</b> <code>${fmt(ev.entry)}</code>${nqLine}`,
    `🛑 <b>Stop Loss (-1.0R):</b> <code>${fmt(ev.sl)}</code>  <i>(${fmt(ev.riskPts, 1)} puan)</i>`,
    ...tpLines,
    ``,
    `💼 <b>Fon Riski ($100k · %${fmt(riskPctVal, 2)} = $${fmt(riskUsd, 0)}${multSuffix}):</b> <code>${ev.qty || '—'} birim (CFD)</code>${emLine}`,
    `📡 <i>Kaynak: ${sourceTag || meta.defaultSource}</i>`,
  ].join('\n');
}

export function formatManageEvent(ev) {
  const meta = resolveStrategyMeta(ev);
  const partPct = ev.partPct != null ? Number(ev.partPct) : (meta.is1m ? 0 : 40);
  const remPct = Math.max(0, 100 - partPct);
  const tp1R = Number(ev.tp1R || 1.0);
  const lockR = Number(ev.lockR != null ? ev.lockR : meta.defaultLockR);
  const icon =
    ev.type === 'TP1' ? (partPct === 0 ? '🔒' : '✅') :
    ev.type === 'TP2' ? '🚀' :
    ev.type === 'LOCK_EXIT' ? '🔒' :
    ev.type === 'EOD' ? '🕒' : '🛑';
  const title =
    ev.type === 'TP1'
      ? (partPct === 0 ? `KÂR KİLİDİ AKTİF (+${fmt(tp1R, 2)}R GÖRÜLDÜ)` : `TP1 ALINDI (+${fmt(tp1R, 2)}R) — STOP KİLİDİ`)
      : ev.type === 'TP2' ? 'TP2 ROKET HEDEF VURULDU!'
      : ev.type === 'LOCK_EXIT' ? 'KÂR KİLİDİ İLE KAPANDI'
      : ev.type === 'EOD' ? 'GÜN SONU KAPANIŞ (EOD)' : 'STOP LOSS OLDU';
  const rSign = ev.rNet >= 0 ? '+' : '';
  const usd = Math.round((ev.rNet || 0) * (ev.riskUsd || meta.defaultRiskUsd));
  const usdStr = `${usd >= 0 ? '+$' : '-$'}${Math.abs(usd).toLocaleString('en-US')}`;
  const extra = ev.type === 'TP1'
    ? (partPct === 0
        ? `\n👉 <b>Aksiyon:</b> Pozisyonu <b>BÖLME (%100 devam)</b>, stopu <code>${fmt(ev.lockSL)}</code> (+${fmt(lockR, 2)}R) kâr kilidine çek!`
        : `\n👉 <b>Aksiyon:</b> Pozisyonun <b>%${partPct}</b>'ını kapat, kalan <b>%${remPct}</b>'ın stopunu <code>${fmt(ev.lockSL)}</code> (+${fmt(lockR, 2)}R) kâr kilidine çek!`)
    : `\n💰 <b>Net Sonuç:</b> <b>${rSign}${fmt(ev.rNet, 2)}R</b> (${usdStr})`;
  return [
    `${icon} <b>${title}</b> — <b>[${meta.shortTag}] ${ev.dir} (${ev.motor})</b>`,
    `📍 <b>Giriş:</b> <code>${fmt(ev.entry)}</code>  →  <b>Çıkış:</b> <code>${fmt(ev.exitPx)}</code>`,
    `🕒 ${ev.timeET} ET (${etToTrTime(ev.timeET)})${extra}`,
  ].join('\n');
}

function formatPosLine(label, activePos, todayTrades, extraTag = '') {
  const trades = todayTrades || [];
  const daySumR = trades.reduce((acc, t) => acc + t.rNet, 0);
  const sumStr = trades.length
    ? `${trades.length} işlem (${daySumR >= 0 ? '+' : ''}${daySumR.toFixed(2)}R)`
    : 'Henüz kapalı işlem yok';
  const suffix = extraTag ? ` · ${extraTag}` : '';
  if (!activePos) {
    return `⚪ <b>${label}:</b> Açık işlem yok · Bugün: ${sumStr}${suffix}`;
  }
  const rS = activePos.liveR >= 0 ? '+' : '';
  return [
    `${activePos.dirLabel === 'LONG' ? '🟢' : '🔴'} <b>${label} AKTİF: ${activePos.dirLabel} [${activePos.motor}]</b>`,
    `  Giriş: <code>${fmt(activePos.entry)}</code> · Anlık: <b>${rS}${fmt(activePos.liveR, 2)}R</b>${activePos.tp1Hit ? ' (Kâr Kilidi ✅)' : ''}`,
    `  SL: <code>${fmt(activePos.activeSL)}</code> · Kilit Tetik: <code>${fmt(activePos.tp1)}</code> · TP2: <code>${fmt(activePos.tp2)}</code>`,
    `  Bugün: ${sumStr}${suffix}`,
  ].join('\n');
}

export function formatStatusSnapshot(resV13, resV18 = null) {
  const s = resV13.snapshot;
  const biasD = s.dailyEma20 ? (s.ndxPrice > s.dailyEma20 ? '🟢 YUKARI' : '🔴 AŞAĞI') : '—';
  const biasPwc = s.pwc ? (s.ndxPrice > s.pwc ? '🟢 PWC ÜSTÜ' : '🔴 PWC ALTI') : '—';
  const bias5m = s.ema20 && s.ema50
    ? (s.ema20 > s.ema50 ? '🟢 5dk BOĞA' : '🔴 5dk AYI') + (s.emaRising ? ' ↗' : ' ↘')
    : '—';
  const adxTag = s.dailyAdx != null
    ? `${s.dailyAdx}` + (s.dailyAdx >= 20 ? ' (Güçlü Trend)' : s.dailyAdx >= 15 ? ' (FVG Açık)' : ' (Yatay/Chop)')
    : '—';

  const upLines = (s.aboveZones || []).length
    ? s.aboveZones.map((z) => `  • #${z.rank} (${z.score.toFixed(1)}) <code>${fmt(z.zoneLow, 1)}–${fmt(z.zoneHigh, 1)}</code>`).join('\n')
    : '  • —';
  const dnLines = (s.belowZones || []).length
    ? s.belowZones.map((z) => `  • #${z.rank} (${z.score.toFixed(1)}) <code>${fmt(z.zoneLow, 1)}–${fmt(z.zoneHigh, 1)}</code>`).join('\n')
    : '  • —';

  const v13Block = formatPosLine('5dk v13', s.activePos, s.todayTrades);
  let v18Block = '';
  let timeLine = `🕒 Son Kapalı 5dk Mum: <code>${resV13.latestDate} ${resV13.latestClosedBarET} ET</code> (${etToTrTime(resV13.latestClosedBarET)})`;

  if (resV18 && resV18.snapshot) {
    const s1 = resV18.snapshot;
    const shieldTag = s1.ddShieldActive
      ? '🛡️ DD Kalkanı 0.50x'
      : s1.streakBrakeActive
      ? `⚠️ Seri Freni (${s1.curLossStreak} stop)`
      : 'Kalkan Normal 1.0x';
    v18Block = '\n' + formatPosLine('🚀 1dk Roket v18', s1.activePos, s1.todayTrades, shieldTag);
    timeLine = `🕒 Son Mumlar: 5dk <code>${resV13.latestClosedBarET} ET</code> · 1dk <code>${resV18.latestClosedBarET} ET</code> (${etToTrTime(resV18.latestClosedBarET)})`;
  }

  return [
    `📊 <b>SuperFib NQ — Çift Motor Canlı Durum (5dk v13 + 🚀 1dk Roket v18)</b>`,
    timeLine,
    ``,
    `💵 <b>NDX Spot:</b> <code>${fmt(s.ndxPrice)}</code>` + (s.nqPrice ? `  ·  <b>NQ=F:</b> <code>${fmt(s.nqPrice)}</code>` : ''),
    `🧭 <b>Haftalık PWC:</b> <code>${fmt(s.pwc, 1)}</code> (${biasPwc} · ${s.emPos >= 0 ? '+' : ''}${s.emPos} EM` + (s.vxn ? ` · VXN ${s.vxn}` : '') + `)`,
    `📈 <b>Günlük EMA20:</b> <code>${fmt(s.dailyEma20, 1)}</code> (${biasD})  ·  <b>ADX(14):</b> <code>${adxTag}</code>`,
    `⚡ <b>Seans TWAP:</b> <code>${fmt(s.twap, 1)}</code>  ·  <b>5dk Trend:</b> ${bias5m}`,
    ``,
    `🟨 <b>Üstteki Sarı SuperFib Dirençleri:</b>\n${upLines}`,
    `🟨 <b>Alttaki Sarı SuperFib Destekleri:</b>\n${dnLines}`,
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
      return `📡 <b>TradingView SuperFib NQ Alarmı</b>\n\n<code>${rawBody.slice(0, 1500)}</code>`;
    }
  }
  if (!data) return `📡 <b>TradingView SuperFib NQ Alarmı</b>`;

  const mot = String(data.motor || 'SuperFib v13');
  const isV18 = mot.includes('1m v18') || mot.includes('1m v16') || mot.includes('1dk');
  const evType = String(data.event || 'ENTRY').toUpperCase();
  if (evType === 'ENTRY') {
    return formatEntrySignal(
      {
        strategyId: isV18 ? 'v18_1m' : 'v13_5m',
        dir: String(data.dir || 'LONG').toUpperCase(),
        motor: mot,
        timeET: data.time || 'Canlı Mum',
        entry: Number(data.entry),
        sl: Number(data.sl),
        tp1: Number(data.tp1),
        lockSL: Number(data.lock),
        lockR: isV18 ? 0.15 : 0.10,
        tp2: Number(data.tp2),
        tp2R: Number(data.tp2R || (isV18 ? 2.60 : 2.30)),
        partPct: isV18 ? 0 : 40,
        riskPts: Number(data.riskPts || Math.abs(Number(data.entry) - Number(data.sl))),
        qty: data.qty,
        riskUsd: Number(data.riskUsd || (isV18 ? 1250 : 1000)),
        pwc: data.pwc ? Number(data.pwc) : null,
        emPos: data.emPos != null ? Number(data.emPos) : 0,
      },
      `TradingView Anlık Webhook (${data.ticker || 'NDX'})`
    );
  }
  return formatManageEvent({
    strategyId: isV18 ? 'v18_1m' : 'v13_5m',
    type: evType,
    dir: String(data.dir || '').toUpperCase(),
    motor: mot,
    entry: Number(data.entry),
    exitPx: Number(data.exit || data.price),
    lockSL: Number(data.lock),
    lockR: isV18 ? 0.15 : 0.10,
    partPct: isV18 ? 0 : 40,
    rNet: Number(data.rNet || 0),
    riskUsd: Number(data.riskUsd || (isV18 ? 1250 : 1000)),
    timeET: data.time || 'Canlı',
  });
}
