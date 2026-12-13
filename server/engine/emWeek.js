/**
 * Live fetcher for https://em-week.vercel.app/ weekly Expected Move & PWC board.
 * Includes in-memory TTL + persistent disk cache (/tmp on Vercel, server/data_cache locally).
 * Never synthesizes fake values on network failure.
 */

import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  EM_WEEK_SYMBOL_MAP,
  parseEmWeekHtml,
  matchEmWeekForFriday,
} from './emWeekPure.js';

export { EM_WEEK_SYMBOL_MAP, parseEmWeekHtml, matchEmWeekForFriday };

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CACHE_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'superfib_cache')
  : path.resolve(__dirname, '../data_cache');

const EM_WEEK_URL = 'https://em-week.vercel.app/';
const MEM_TTL_MS = 10 * 60 * 1000; // 10 minutes
let memEntry = null;

function cacheFilePath() {
  return path.join(CACHE_DIR, 'em_week_board.json');
}

export async function fetchEmWeekBoard({ forceRefresh = false } = {}) {
  if (!forceRefresh && memEntry && Date.now() - memEntry.ts < MEM_TTL_MS) {
    return memEntry.data;
  }

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(EM_WEEK_URL, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const html = await res.text();
    const parsed = parseEmWeekHtml(html);
    if (!parsed) throw new Error('em-week.vercel.app tablosu ayrıştırılamadı');

    const payload = {
      ...parsed,
      sourceUrl: EM_WEEK_URL,
      fetchedAt: new Date().toISOString(),
      isStale: false,
    };
    memEntry = { ts: Date.now(), data: payload };
    try {
      if (!fs.existsSync(CACHE_DIR)) fs.mkdirSync(CACHE_DIR, { recursive: true });
      fs.writeFileSync(cacheFilePath(), JSON.stringify(payload), 'utf-8');
    } catch {
      // Non-fatal cache write error
    }
    return payload;
  } catch (err) {
    try {
      const fp = cacheFilePath();
      if (fs.existsSync(fp)) {
        const cached = JSON.parse(fs.readFileSync(fp, 'utf-8'));
        return { ...cached, isStale: true, staleReason: err.message };
      }
    } catch {
      // ignore
    }
    return null;
  }
}
