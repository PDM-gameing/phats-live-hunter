import express from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TikTokLiveConnection, WebcastEvent } from 'tiktok-live-connector';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3000);
const SCAN_INTERVAL_MS = Math.max(120_000, Number(process.env.SCAN_INTERVAL_MS || 300_000));
const ROOM_SAMPLE_MS = Math.max(8_000, Number(process.env.ROOM_SAMPLE_MS || 15_000));
const MAX_CREATORS = Math.min(30, Math.max(1, Number(process.env.MAX_CREATORS || 12)));
const CORS_ORIGIN = process.env.CORS_ORIGIN || '*';

app.disable('x-powered-by');
app.use((req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', CORS_ORIGIN);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '16kb' }));

let results = [];
let scanState = { running: false, startedAt: null, finishedAt: null, checked: 0, candidates: 0, error: null };
const seen = new Map();

function cleanUsername(value) {
  return String(value || '').trim().replace(/^@/, '').replace(/[^a-zA-Z0-9._]/g, '').slice(0, 50);
}

async function loadCreators() {
  const fromEnv = (process.env.CREATORS || '').split(',').map(cleanUsername).filter(Boolean);
  let fromFile = [];
  try {
    const raw = await fs.readFile(path.join(__dirname, 'creators.txt'), 'utf8');
    fromFile = raw.split(/\r?\n/).map(line => cleanUsername(line.split('#')[0])).filter(Boolean);
  } catch {}
  return [...new Set([...fromEnv, ...fromFile])].slice(0, MAX_CREATORS);
}

function makeLiveUrl(username) {
  return `https://www.tiktok.com/@${encodeURIComponent(username)}/live`;
}

async function scanOne(username) {
  return new Promise(async (resolve) => {
    let settled = false;
    let connection;
    let chest = null;
    let timer;
    const finish = async (status, error = null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try { await connection?.disconnect(); } catch {}
      resolve({ username, status, chest, error });
    };
    try {
      connection = new TikTokLiveConnection(username, {
        processInitialData: true,
        fetchRoomInfoOnConnect: true,
        enableExtendedGiftInfo: false
      });
      connection.on(WebcastEvent.ENVELOPE, (event) => {
        const info = event?.envelopeInfo || {};
        const boxId = String(info.envelopeId || `${username}-${Date.now()}`);
        chest = {
          id: boxId,
          coins: Number(info.diamondCount || 0),
          recipients: Number(info.peopleCount || 0),
          sender: String(info.sendUserName || ''),
          detectedAt: new Date().toISOString(),
          source: 'TikTok LIVE envelope event'
        };
        seen.set(username, { username, url: makeLiveUrl(username), live: true, chest, lastSeen: new Date().toISOString() });
      });
      timer = setTimeout(() => finish('live'), ROOM_SAMPLE_MS);
      await connection.connect();
      const room = connection.roomInfo || {};
      seen.set(username, {
        ...(seen.get(username) || {}),
        username,
        url: makeLiveUrl(username),
        live: true,
        title: String(room.title || room.streamer?.nickname || username),
        viewers: Number(room.userCount || room.user_count || 0),
        lastSeen: new Date().toISOString(),
        chest: chest || seen.get(username)?.chest || null
      });
    } catch (err) {
      const message = String(err?.message || err || 'Connection failed').slice(0, 180);
      seen.delete(username);
      await finish(/offline|not live|useroffline/i.test(message) ? 'offline' : 'error', message);
    }
  });
}

async function runScan() {
  if (scanState.running) return;
  scanState = { running: true, startedAt: new Date().toISOString(), finishedAt: null, checked: 0, candidates: 0, error: null };
  try {
    const creators = await loadCreators();
    scanState.candidates = creators.length;
    if (!creators.length) {
      scanState.error = 'Chưa có danh sách tài khoản TikTok để kiểm tra. Thêm username công khai vào creators.txt.';
      return;
    }
    for (const username of creators) {
      const result = await scanOne(username);
      scanState.checked += 1;
      if (result.status === 'offline') seen.delete(username);
      // A transient connection error is not presented as a confirmed LIVE.
    }
    const now = Date.now();
    results = [...seen.values()]
      .filter(item => item.live && now - Date.parse(item.lastSeen) < SCAN_INTERVAL_MS * 2)
      .sort((a, b) => Number(Boolean(b.chest)) - Number(Boolean(a.chest)) || Number(b.chest?.coins || 0) - Number(a.chest?.coins || 0) || b.viewers - a.viewers)
      .slice(0, 100);
  } catch (err) {
    scanState.error = String(err?.message || err).slice(0, 200);
  } finally {
    scanState.running = false;
    scanState.finishedAt = new Date().toISOString();
  }
}

app.get('/health', (_req, res) => res.json({ ok: true, service: 'PHATS LIVE HUNTER', time: new Date().toISOString() }));
app.get('/api/status', (_req, res) => res.json({ ...scanState, intervalMs: SCAN_INTERVAL_MS, mode: 'candidate-list scanner', note: 'Only checks usernames configured in creators.txt or CREATORS. Not a global TikTok LIVE directory.' }));
app.get('/api/lives', (_req, res) => res.json({ updatedAt: scanState.finishedAt, scanning: scanState.running, lives: results }));

app.listen(PORT, () => {
  console.log(`PHATS LIVE HUNTER listening on ${PORT}`);
  runScan();
  setInterval(runScan, SCAN_INTERVAL_MS).unref();
});
