import { createServer } from 'node:http';
import { readFile, stat, unlink } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { writeFile, rename, mkdir } from 'node:fs/promises';
import { initWatch, telegramBot, setTelegramToken, publicKey as watchKey, addWatch, removeWatch, listWatch, testWatch, WATCH_MAX_PER_SUB, CHECK_EVERY_MS } from './watch.mjs';
import { createAiAuth, isEvmAddress } from './ai-access.mjs';
import { scanAddress, isAddress, isEnsName, resolveEns, parseChains, initScanner, CHAINS, WEIGHTS, BANDS, DISCLAIMER } from './scanner.mjs';
import { scanTon, isTonAddress } from './ton.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8080);
const HOST = process.env.HOST || '127.0.0.1';
const STAGING_MODE = process.env.VANTORIS_STAGING_MODE || '';
const PRODUCTION = process.env.NODE_ENV === 'production';
const APP_ORIGIN = process.env.APP_ORIGIN || `http://${HOST}:${PORT}`;
function loadApiKey() {
  if (process.env.CHAINGPT_API_KEY) return process.env.CHAINGPT_API_KEY.trim();
  const file = process.env.CHAINGPT_API_KEY_FILE;
  if (!file) return '';
  try { return readFileSync(file, 'utf8').trim(); } catch { return ''; }
}
const API_KEY = loadApiKey();
const PUBLIC_ORIGINS = (process.env.PUBLIC_ORIGINS || 'https://www.vantoris.xyz')
  .split(',').map(v => v.trim()).filter(Boolean);
// AI_PROVIDER_ENDPOINT is only for local testing against a mock; production uses ChainGPT.
const PROVIDER_ENDPOINT = process.env.AI_PROVIDER_ENDPOINT || 'https://api.chaingpt.org/chat/stream';
const envInt = (name, def) => { const n = Number.parseInt(process.env[name] || '', 10); return Number.isFinite(n) && n >= 0 ? n : def; };
const AI_WALLET_DAILY = envInt('AI_WALLET_DAILY', 20);
const AI_IP_DAILY = envInt('AI_IP_DAILY', 30);
const AI_GLOBAL_DAILY = envInt('AI_GLOBAL_DAILY', 500);
const MAX_BODY_BYTES = 96 * 1024;
const MAX_RESPONSE_BYTES = 256 * 1024;
const RATE_WINDOW_MS = 60_000;
// Per-model limits (requests per minute per client). Generator/auditor cost more credits.
const MODELS = new Map([
  ['general_assistant', { maxChars: 4_000, rateMax: 12 }],
  ['smart_contract_generator', { maxChars: 4_000, rateMax: 4 }],
  ['smart_contract_auditor', { maxChars: 60_000, rateMax: 3 }],
]);
const rateBuckets = new Map();
// Wallet scanner + waitlist. Data dir must be writable by the service user (e.g. systemd StateDirectory).
const DATA_DIR = process.env.VANTORIS_DATA_DIR || path.join(ROOT, '.data');
const SCAN_RATE_MAX = 6;            // scans per minute per IP
const SCAN_DAILY_MAX = 40;          // free basic scans per IP per UTC day
const WAITLIST_RATE_MAX = 3;        // signups per minute per IP
const WAITLIST_DAILY_MAX = 10;
const WAITLIST_CAP = 20_000;
const REPORT_RATE_MAX = 3;
const REPORT_DAILY_MAX = 10;
const REPORT_CAP = 50_000;
const REPORT_CATEGORIES = new Set(['phishing', 'drainer', 'rug-pull', 'fake-token', 'impersonation', 'investment-scam', 'other']);
const dailyBuckets = new Map();

if (STAGING_MODE !== 'private-readonly') {
  throw new Error('VANTORIS_STAGING_MODE=private-readonly is required.');
}
if (!PRODUCTION) {
  throw new Error('The private staging server must run with NODE_ENV=production.');
}
if (HOST !== '127.0.0.1') {
  throw new Error('Private staging must bind to 127.0.0.1 only.');
}
if (APP_ORIGIN !== `http://${HOST}:${PORT}`) {
  throw new Error('APP_ORIGIN must exactly match the loopback HTTP origin.');
}

const mimeTypes = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.css', 'text/css; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
  ['.jpg', 'image/jpeg'],
  ['.jpeg', 'image/jpeg'],
  ['.webp', 'image/webp'],
  ['.ico', 'image/x-icon'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.zip', 'application/zip'],
  ['.xml', 'application/xml; charset=utf-8'],
]);
const PRIVATE_FILES = new Set(['ai-access.mjs', 'server.mjs', 'scanner.mjs', 'watch.mjs', 'webpush.mjs', 'package.json', 'package-lock.json']);

function securityHeaders(res, nonce) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy', [
    "default-src 'self'",
    "base-uri 'self'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "form-action 'self'",
    `script-src 'self' 'nonce-${nonce}' https://esm.sh`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "frame-src 'self'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
  ].join('; '));
}

function sendJson(res, status, payload) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(payload));
}

function requestOriginAllowed(req) {
  const origin = req.headers.origin;
  if (!origin || !APP_ORIGIN) return false;
  try {
    const o = new URL(origin).origin;
    return o === new URL(APP_ORIGIN).origin || PUBLIC_ORIGINS.includes(o) || (origin.startsWith('chrome-extension://') && PUBLIC_ORIGINS.includes(origin)) || (process.env.ALLOW_ANY_EXTENSION === '1' && /^chrome-extension:\/\/[a-p]{32}$/.test(origin));
  } catch {
    return false;
  }
}

function allowByRateLimit(ip, rateMax, now = Date.now()) {
  const bucket = rateBuckets.get(ip);
  if (!bucket || now - bucket.startedAt >= RATE_WINDOW_MS) {
    rateBuckets.set(ip, { startedAt: now, count: 1 });
    if (rateBuckets.size > 10_000) {
      for (const [key, entry] of rateBuckets) {
        if (now - entry.startedAt >= RATE_WINDOW_MS) rateBuckets.delete(key);
      }
    }
    return true;
  }
  if (bucket.count >= rateMax) return false;
  bucket.count += 1;
  return true;
}

function allowDaily(key, max) {
  const day = new Date().toISOString().slice(0, 10);
  const b = dailyBuckets.get(key);
  if (!b || b.day !== day) {
    dailyBuckets.set(key, { day, count: 1 });
    if (dailyBuckets.size > 50_000) for (const [k, v] of dailyBuckets) if (v.day !== day) dailyBuckets.delete(k);
    return { ok: true, left: max - 1 };
  }
  if (b.count >= max) return { ok: false, left: 0 };
  b.count += 1;
  return { ok: true, left: max - b.count };
}

async function handleScan(req, res, url, api = false) {
  if (api) res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }
  let address = String(url.searchParams.get('address') || '').trim();
  let ensInput = null;
  if (isEnsName(address)) {
    ensInput = address.toLowerCase();
    try { address = await resolveEns(ensInput); } catch { return sendJson(res, 502, { error: 'Could not resolve that ENS name right now. Try the 0x address.' }); }
    if (!address) return sendJson(res, 404, { error: `${ensInput} does not resolve to an address.` });
  }
  const isTon = !ensInput && isTonAddress(address);
  if (!isTon && !isAddress(address)) {
    return sendJson(res, 400, { error: 'Enter a valid EVM address (0x followed by 40 hex characters), an ENS name ending in .eth, or a TON address.' });
  }
  const chains = parseChains(url.searchParams.get('chains'));
  if (!chains) return sendJson(res, 400, { error: 'Unknown chain list.' });
  const ip = clientIp(req);
  if (!allowByRateLimit(`${ip}|scan`, SCAN_RATE_MAX)) {
    return sendJson(res, 429, { error: 'Scan limit reached (6 per minute). Try again in a minute.' });
  }
  const daily = allowDaily(`${ip}|scan`, SCAN_DAILY_MAX);
  if (!daily.ok) {
    return sendJson(res, 429, { error: `Free plan limit reached (${SCAN_DAILY_MAX} scans per day). Try again tomorrow.` });
  }
  try {
    const result = { ...(await (isTon ? scanTon(address) : scanAddress(address, chains))) };
    if (ensInput) { result.ensInput = ensInput; if (!result.ens) result.ens = ensInput; }
    if (api) return sendJson(res, 200, { apiVersion: 1, address: result.address, ens: result.ens || null, risk: result.risk, chains: (result.chains || []).map(c => ({ chain: c.chain, name: c.name, usd: c.usd, txCount: c.txCount ?? null })), approvals: (result.approvals || []).map(a => ({ chain: a.chain, token: a.token, tokenName: a.tokenName || null, spender: a.spender, unlimited: !!a.unlimited, risk: a.risk })), scannedAt: result.scannedAt, disclaimer: DISCLAIMER, limits: { scansLeftToday: daily.left } });
    return sendJson(res, 200, { ...result, plan: { name: 'free', scansLeftToday: daily.left } });
  } catch {
    return sendJson(res, 502, { error: 'Scan failed. Public data sources may be busy; try again shortly.' });
  }
}

const EMAIL_RE = /^[^\s@<>()"',;:]{1,64}@[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,62}[A-Za-z0-9])?)+$/;
let waitlistWrite = Promise.resolve();
async function handleWaitlist(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }
  if (!requestOriginAllowed(req)) return sendJson(res, 403, { error: 'Origin not allowed.' });
  const ip = clientIp(req);
  if (!allowByRateLimit(`${ip}|waitlist`, WAITLIST_RATE_MAX) || !allowDaily(`${ip}|waitlist`, WAITLIST_DAILY_MAX).ok) {
    return sendJson(res, 429, { error: 'Too many attempts. Try again later.' });
  }
  let body;
  try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.status || 400, { error: 'Invalid request.' }); }
  const email = String(body?.email || '').trim().toLowerCase();
  if (email.length > 254 || !EMAIL_RE.test(email)) return sendJson(res, 400, { error: 'Enter a valid email address.' });
  if (body?.website) return sendJson(res, 200, { ok: true }); // honeypot field
  const plan = 'pro';
  const file = path.join(DATA_DIR, 'waitlist.json');
  let status = 200; let payload = { ok: true };
  waitlistWrite = waitlistWrite.then(async () => {
    let list = [];
    try { list = JSON.parse(await readFile(file, 'utf8')); if (!Array.isArray(list)) list = []; } catch { list = []; }
    if (list.some(e => e.email === email)) { payload = { ok: true, already: true }; return; }
    if (list.length >= WAITLIST_CAP) { status = 503; payload = { error: 'Waitlist is full for now.' }; return; }
    list.push({ email, plan, at: new Date().toISOString() });
    await mkdir(DATA_DIR, { recursive: true });
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(list, null, 1), { mode: 0o600 });
    await rename(tmp, file);
  }).catch(() => { status = 500; payload = { error: 'Could not save right now.' }; });
  await waitlistWrite;
  return sendJson(res, status, payload);
}

let reportWrite = Promise.resolve();
async function handleReport(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }
  if (!requestOriginAllowed(req)) return sendJson(res, 403, { error: 'Origin not allowed.' });
  const ip = clientIp(req);
  if (!allowByRateLimit(`${ip}|report`, REPORT_RATE_MAX) || !allowDaily(`${ip}|report`, REPORT_DAILY_MAX).ok) {
    return sendJson(res, 429, { error: 'Too many reports. Try again later.' });
  }
  let body;
  try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.status || 400, { error: 'Invalid request.' }); }
  if (body?.website) return sendJson(res, 200, { ok: true }); // honeypot
  const address = String(body?.address || '').trim();
  const category = String(body?.category || '').trim();
  const details = String(body?.details || '').trim().slice(0, 2000);
  const evidence = String(body?.evidence || '').trim().slice(0, 500);
  const contact = String(body?.contact || '').trim().slice(0, 200);
  if (!isAddress(address)) return sendJson(res, 400, { error: 'Enter the reported 0x address.' });
  if (!REPORT_CATEGORIES.has(category)) return sendJson(res, 400, { error: 'Choose a category.' });
  if (details.length < 20) return sendJson(res, 400, { error: 'Describe what happened in at least 20 characters.' });
  if (evidence && !/^https:\/\/[^\s]+$/i.test(evidence)) return sendJson(res, 400, { error: 'Evidence must be an https link.' });
  const file = path.join(DATA_DIR, 'reports.json');
  let status = 200; let payload = { ok: true };
  reportWrite = reportWrite.then(async () => {
    let list = [];
    try { list = JSON.parse(await readFile(file, 'utf8')); if (!Array.isArray(list)) list = []; } catch { list = []; }
    if (list.length >= REPORT_CAP) { status = 503; payload = { error: 'Reports are paused for now.' }; return; }
    const id = randomBytes(6).toString('hex');
    list.push({ id, address: address.toLowerCase(), category, details, evidence: evidence || null, contact: contact || null, status: 'pending', at: new Date().toISOString() });
    await mkdir(DATA_DIR, { recursive: true });
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(list, null, 1), { mode: 0o600 });
    await rename(tmp, file);
    payload = { ok: true, id };
  }).catch(() => { status = 500; payload = { error: 'Could not save right now.' }; });
  await reportWrite;
  return sendJson(res, status, payload);
}

// one-time Telegram token setup: needs DATA_DIR/tg-setup-code (single use, 2h)
async function tgSetup(body) {
  const f = path.join(DATA_DIR, 'tg-setup-code');
  let code;
  try { const st = await stat(f); if (Date.now() - st.mtimeMs > 2 * 3600_000) throw 0; code = (await readFile(f, 'utf8')).trim(); } catch { return { status: 404, error: 'Setup is closed.' }; }
  const a = Buffer.from(String(body?.code || '')), b = Buffer.from(code);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return { status: 403, error: 'Wrong setup code.' };
  const r = await setTelegramToken(body?.token);
  if (r.ok) await unlink(f).catch(() => {});
  return r;
}

async function handleWatch(req, res, pathname) {
  if (pathname === '/api/watch/key') {
    const k = watchKey();
    return k ? sendJson(res, 200, { publicKey: k, telegramBot: telegramBot(), maxPerBrowser: WATCH_MAX_PER_SUB, checkEveryHours: CHECK_EVERY_MS / 3600_000 }) : sendJson(res, 503, { error: 'Alerts are starting up. Try again shortly.' });
  }
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return sendJson(res, 405, { error: 'Method not allowed.' }); }
  if (!requestOriginAllowed(req)) return sendJson(res, 403, { error: 'Origin not allowed.' });
  const ip = clientIp(req);
  if (!allowByRateLimit(`${ip}|watch`, 20) || !allowDaily(`${ip}|watch`, 200).ok) return sendJson(res, 429, { error: 'Too many requests. Try again later.' });
  let body;
  try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.status || 400, { error: 'Invalid request.' }); }
  let r;
  try {
    if (pathname === '/api/watch') r = await addWatch(body?.subscription, String(body?.address || '').trim(), body?.label);
    else if (pathname === '/api/watch/remove') r = await removeWatch(body?.endpoint, String(body?.address || '').trim());
    else if (pathname === '/api/watch/list') r = listWatch(body?.endpoint);
    else if (pathname === '/api/watch/tg-setup') r = await tgSetup(body);
    else if (pathname === '/api/watch/test') { if (!allowDaily(`${ip}|watchtest`, 10).ok) return sendJson(res, 429, { error: 'Test limit reached for today.' }); r = await testWatch(body?.endpoint); }
    else return sendJson(res, 404, { error: 'Not found.' });
  } catch { return sendJson(res, 500, { error: 'Could not update the watchlist right now.' }); }
  const { status, ...payload } = r;
  return sendJson(res, status, payload);
}

async function readJsonBody(req) {
  const contentType = String(req.headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (contentType !== 'application/json') {
    const error = new Error('Unsupported content type.');
    error.status = 415;
    throw error;
  }
  const contentLength = Number(req.headers['content-length'] || 0);
  if (contentLength > MAX_BODY_BYTES) {
    const error = new Error('Request too large.');
    error.status = 413;
    throw error;
  }
  let total = 0;
  const chunks = [];
  for await (const chunk of req) {
    total += chunk.length;
    if (total > MAX_BODY_BYTES) {
      const error = new Error('Request too large.');
      error.status = 413;
      throw error;
    }
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    const error = new Error('Invalid JSON.');
    error.status = 400;
    throw error;
  }
}

function validatePayload(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return false;
  const spec = MODELS.get(data.model);
  if (!spec) return false;
  if (typeof data.question !== 'string') return false;
  const question = data.question.trim();
  if (!question || question.length > spec.maxChars + 2_000) return false;
  if (data.chatHistory !== 'off') return false;
  return true;
}

function clientIp(req) {
  const remote = req.socket.remoteAddress || 'unknown';
  const loopback = remote === '127.0.0.1' || remote === '::1' || remote === '::ffff:127.0.0.1';
  const real = String(req.headers['x-real-ip'] || '').trim();
  return loopback && real ? real : remote;
}

async function readLimitedResponse(response) {
  const chunks = [];
  let total = 0;
  if (!response.body) return Buffer.alloc(0);
  for await (const chunk of response.body) {
    total += chunk.length;
    if (total > MAX_RESPONSE_BYTES) {
      await response.body.cancel().catch(() => {});
      return null;
    }
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

async function handleAi(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed.' });
  }
  if (!requestOriginAllowed(req)) {
    return sendJson(res, 403, { error: 'Origin not allowed.' });
  }
  corsFor(req, res);
  if (!API_KEY) {
    return sendJson(res, 503, { error: 'AI service is not configured on the server.' });
  }
  const session = aiAuth.verifyToken(req.headers.authorization);
  if (!session) {
    return sendJson(res, 401, { error: 'Connect and verify your wallet to use Vantoris AI.', code: 'wallet_required' });
  }

  let payload;
  try {
    payload = await readJsonBody(req);
  } catch (error) {
    return sendJson(res, error.status || 400, { error: error.status === 413 ? 'Request is too large.' : 'Invalid request.' });
  }
  if (!validatePayload(payload)) {
    return sendJson(res, 400, { error: 'Request payload is not supported.' });
  }
  const spec = MODELS.get(payload.model);
  const ip = clientIp(req);
  if (!allowByRateLimit(`${ip}|${payload.model}`, spec.rateMax)) {
    return sendJson(res, 429, { error: 'Request limit reached. Try again in a minute.', code: 'rate_limit' });
  }
  const slot = aiAuth.reserve(session.address, ip);
  if (!slot.ok) {
    res.setHeader('X-AI-Remaining', '0');
    return sendJson(res, 429, { error: slot.error, code: slot.code, remaining: 0, limit: slot.limit, resetAt: slot.resetAt });
  }
  // Only messages the provider actually answers count against the quota.
  let answered = false;
  try {

  let upstream;
  try {
    upstream = await fetch(PROVIDER_ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${API_KEY}`,
        'Content-Type': 'application/json',
        Accept: 'text/plain, application/json, text/event-stream',
      },
      body: JSON.stringify({ model: payload.model, question: payload.question, chatHistory: 'off' }),
      signal: AbortSignal.timeout(90_000),
    });
  } catch {
    return sendJson(res, 502, { error: 'AI provider is temporarily unavailable.', code: 'provider_error' });
  }

  if (!upstream.ok) {
    const status = upstream.status === 429 ? 429 : 502;
    await upstream.body?.cancel().catch(() => {});
    return sendJson(res, status, { error: 'AI provider request failed.', code: 'provider_error' });
  }

  let body;
  try { body = await readLimitedResponse(upstream); } catch { body = undefined; }
  if (body === undefined) return sendJson(res, 502, { error: 'AI provider is temporarily unavailable.', code: 'provider_error' });
  if (body === null) {
    return sendJson(res, 502, { error: 'AI provider response was too large.', code: 'provider_error' });
  }
  answered = true;
  slot.commit();
  res.setHeader('X-AI-Remaining', String(aiAuth.status(session.address, ip).remaining));
  const upstreamType = (upstream.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  const safeType = new Set(['text/plain', 'application/json', 'text/event-stream']).has(upstreamType)
    ? upstreamType
    : 'text/plain';
  res.writeHead(200, {
    'Content-Type': `${safeType}; charset=utf-8`,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(body);
  } finally {
    if (!answered) slot.release();
  }
}

// ── Wallet sign-in for AI (nonce -> personal_sign -> HMAC token) ──
function corsFor(req, res) {
  const origin = req.headers.origin;
  if (origin && requestOriginAllowed(req)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Expose-Headers', 'X-AI-Remaining');
  }
}
function aiPreflight(req, res, methods) {
  if (!req.headers.origin || !requestOriginAllowed(req)) { res.writeHead(403); return res.end(); }
  res.writeHead(204, {
    'Access-Control-Allow-Origin': req.headers.origin,
    Vary: 'Origin',
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Expose-Headers': 'X-AI-Remaining',
    'Access-Control-Max-Age': '600',
  });
  return res.end();
}
async function handleAiAuth(req, res, pathname) {
  corsFor(req, res);
  const ip = clientIp(req);
  if (pathname === '/api/ai/quota') {
    if (req.method !== 'GET') { res.setHeader('Allow', 'GET'); return sendJson(res, 405, { error: 'Method not allowed.' }); }
    if (!allowByRateLimit(`${ip}|aiquota`, 60)) return sendJson(res, 429, { error: 'Too many requests.', code: 'rate_limit' });
    const session = aiAuth.verifyToken(req.headers.authorization);
    if (!session) return sendJson(res, 401, { error: 'Connect and verify your wallet to use Vantoris AI.', code: 'wallet_required' });
    const st = aiAuth.status(session.address, ip);
    res.setHeader('X-AI-Remaining', String(st.remaining));
    return sendJson(res, 200, { address: session.address, remaining: st.remaining, limit: st.limit, resetAt: st.resetAt, walletRemaining: st.wallet, networkRemaining: st.ip, siteRemaining: st.global });
  }
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return sendJson(res, 405, { error: 'Method not allowed.' }); }
  if (!requestOriginAllowed(req)) return sendJson(res, 403, { error: 'Origin not allowed.' });
  let body;
  try { body = await readJsonBody(req); } catch (e) { return sendJson(res, e.status || 400, { error: 'Invalid request.' }); }
  const address = String(body?.address || '').trim();
  if (!isEvmAddress(address)) return sendJson(res, 400, { error: 'Enter a valid wallet address.', code: 'bad_request' });
  if (pathname === '/api/ai/nonce') {
    if (!allowByRateLimit(`${ip}|ainonce`, 10) || !allowDaily(`${ip}|ainonce`, 100).ok) return sendJson(res, 429, { error: 'Too many sign-in attempts. Try again later.', code: 'rate_limit' });
    const n = aiAuth.issueNonce(address);
    if (!n) return sendJson(res, 503, { error: 'Sign-in is busy. Try again shortly.' });
    return sendJson(res, 200, n);
  }
  if (pathname === '/api/ai/session') {
    if (!allowByRateLimit(`${ip}|aisession`, 10) || !allowDaily(`${ip}|aisession`, 100).ok) return sendJson(res, 429, { error: 'Too many sign-in attempts. Try again later.', code: 'rate_limit' });
    const r = aiAuth.createSession(address, String(body?.signature || ''), String(body?.message || ''));
    if (!r.ok) return sendJson(res, r.status, { error: r.error, code: r.code });
    const st = aiAuth.status(r.address, ip);
    return sendJson(res, 200, { token: r.token, address: r.address, expiresAt: r.expiresAt, remaining: st.remaining, limit: st.limit, resetAt: st.resetAt });
  }
  return sendJson(res, 404, { error: 'Not found.' });
}

async function serveStatic(req, res, pathname, nonce) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Method not allowed.');
  }
  const aliases = new Map([
    ['/chat', '/chat.html'], ['/login', '/login.html'], ['/wallet', '/wallet.html'], ['/app', '/app.html'], ['/scanner', '/scanner.html'], ['/ai-auth', '/ai-auth.html'], ['/privacy-extension', '/privacy-extension.html'],
  ]);
  const requested = aliases.get(pathname) || (pathname === '/' ? '/index.html' : pathname);
  let decoded;
  try { decoded = decodeURIComponent(requested); } catch { decoded = ''; }
  const relative = decoded.replace(/^\/+/, '');
  if (!relative || relative.split('/').some(part => !part || part.startsWith('.') || part === '..' || part === 'node_modules')) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found.');
  }
  if (PRIVATE_FILES.has(relative)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found.');
  }
  const file = path.resolve(ROOT, relative);
  if (!file.startsWith(`${ROOT}${path.sep}`)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Not found.');
  }
  try {
    const info = await stat(file);
    if (!info.isFile()) throw new Error('Not a file.');
    const type = mimeTypes.get(path.extname(file).toLowerCase());
    if (!type) throw new Error('Unsupported file type.');
    let data = await readFile(file);
    if (path.extname(file).toLowerCase() === '.html') {
      const html = data.toString('utf8').replace(/<script\b(?![^>]*\bnonce=)([^>]*)>/gi, `<script nonce="${nonce}"$1>`);
      data = Buffer.from(html);
    }
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': data.length,
      'Cache-Control': type.startsWith('text/html') ? 'no-store' : 'public, max-age=3600',
      ...(type === 'application/zip' ? { 'Content-Disposition': `attachment; filename="${path.basename(file)}"` } : {}),
    });
    res.end(req.method === 'HEAD' ? undefined : data);
  } catch {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
    res.end('Not found.');
  }
}

const server = createServer(async (req, res) => {
  const nonce = randomBytes(18).toString('base64');
  securityHeaders(res, nonce);
  let url;
  try { url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`); }
  catch { return sendJson(res, 400, { error: 'Invalid request URL.' }); }
  if (url.pathname === '/healthz') {
    return sendJson(res, 200, { status: 'ok' });
  }
  if (url.pathname === '/api/status') {
    return sendJson(res, 200, { ai: Boolean(API_KEY), models: [...MODELS.keys()], walletRequired: true, limits: { perWalletDaily: AI_WALLET_DAILY, perIpDaily: AI_IP_DAILY } });
  }
  if (url.pathname === '/api/ai' || url.pathname.startsWith('/api/ai/')) {
    if (req.method === 'OPTIONS') return aiPreflight(req, res, url.pathname === '/api/ai/quota' ? 'GET, OPTIONS' : 'POST, OPTIONS');
    if (url.pathname === '/api/ai') return handleAi(req, res);
    return handleAiAuth(req, res, url.pathname);
  }
  if (url.pathname === '/api/scan') {
    return handleScan(req, res, url);
  }
  if (url.pathname === '/api/scan/info') {
    return sendJson(res, 200, {
      chains: CHAINS.map(c => ({ key: c.key, id: c.id, name: c.name, symbol: c.symbol, coverage: c.bs ? 'full' : c.routescan ? 'limited' : 'balance-only', note: c.note || null })),
      weights: WEIGHTS, bands: BANDS, disclaimer: DISCLAIMER, limits: { perMinute: SCAN_RATE_MAX, perDay: SCAN_DAILY_MAX },
    });
  }
  if (url.pathname === '/api/waitlist') {
    return handleWaitlist(req, res);
  }
  if (url.pathname === '/api/watch' || url.pathname.startsWith('/api/watch/')) {
    return handleWatch(req, res, url.pathname);
  }
  if (url.pathname === '/api/report') {
    return handleReport(req, res);
  }
  if (url.pathname === '/api/v1/scan') {
    if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET', 'Access-Control-Max-Age': '86400' }); return res.end(); }
    return handleScan(req, res, url, true);
  }
  return serveStatic(req, res, url.pathname, nonce);
});

const aiAuth = createAiAuth({ dataDir: DATA_DIR, walletDaily: AI_WALLET_DAILY, ipDaily: AI_IP_DAILY, globalDaily: AI_GLOBAL_DAILY });
await aiAuth.init();
for (const sig of ['SIGTERM', 'SIGINT']) process.once(sig, () => { aiAuth.flush().finally(() => process.exit(0)); setTimeout(() => process.exit(0), 2000).unref(); });

initScanner(DATA_DIR).catch(() => {});
initWatch(DATA_DIR).catch(() => {});

server.listen(PORT, HOST, () => {
  // Intentionally do not log request bodies, headers, or secrets.
  console.log(`Vantoris private staging listening on ${HOST}:${PORT} (AI ${API_KEY ? 'configured' : 'not configured'})`);
});
