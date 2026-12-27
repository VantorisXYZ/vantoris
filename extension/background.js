/*! Vantoris Suite — background service worker.
 *  Owns every network call: the public Scanner API (cached ~6h, rate-limited locally to the server's
 *  6/min and 40/day per IP) and the Vantoris AI proxy. Runs the watchlist on chrome.alarms.
 *  Never sees or stores keys: wallet requests are always signed by the user's own wallet. */
'use strict';
importScripts('lib/shared.js');

const CACHE_TTL = 6 * 60 * 60 * 1000;      // 6 hours
const CACHE_MAX = 200;
const LIMIT_MIN = 6, LIMIT_DAY = 40;
const WATCH_MAX = 5;
const WATCH_ALARM = 'vantoris-watchlist', WATCH_RETRY = 'vantoris-watchlist-retry';
const WATCH_PERIOD_MIN = 360;               // every 6 hours

// ── storage helpers ────────────────────────────────────────────────────────
const get = (k) => chrome.storage.local.get(k).then((o) => o[k]);
const set = (k, v) => chrome.storage.local.set({ [k]: v });
async function getSettings() { return Object.assign({}, VS.DEFAULT_SETTINGS, (await get('settings')) || {}); }
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };

// one scan at a time, so the quota counters stay exact
let lock = Promise.resolve();
const serial = (fn) => { const p = lock.then(fn, fn); lock = p.catch(() => {}); return p; };
const inflight = new Map();

class VErr extends Error { constructor(code, message, extra) { super(message); this.code = code; Object.assign(this, extra || {}); } }

// ── quota ──────────────────────────────────────────────────────────────────
async function readQuota() {
  const q = (await get('quota')) || {};
  const now = Date.now();
  if (q.day !== today()) { q.day = today(); q.dayCount = 0; q.serverLeft = null; }
  q.minute = (q.minute || []).filter((t) => now - t < 60000);
  q.dayCount = q.dayCount || 0;
  return q;
}
async function quotaInfo() {
  const q = await readQuota();
  const s = await get('scanCache') || {};
  return { day: q.day, dayUsed: q.dayCount, dayLimit: LIMIT_DAY, minuteUsed: q.minute.length, minuteLimit: LIMIT_MIN,
    serverLeft: q.serverLeft == null ? null : q.serverLeft, cached: Object.keys(s).length,
    nextMinuteSlotIn: q.minute.length >= LIMIT_MIN ? Math.max(1, Math.ceil((60000 - (Date.now() - q.minute[0])) / 1000)) : 0 };
}

// ── scanner ────────────────────────────────────────────────────────────────
async function cacheGet(key) {
  const c = (await get('scanCache')) || {};
  const e = c[key];
  return e && Date.now() - e.at < CACHE_TTL ? e : null;
}
async function cachePut(keys, data) {
  const c = (await get('scanCache')) || {};
  const at = Date.now();
  for (const k of keys) if (k) c[k] = { at, data };
  const entries = Object.entries(c).filter(([, v]) => at - v.at < CACHE_TTL * 4).sort((a, b) => b[1].at - a[1].at).slice(0, CACHE_MAX);
  await set('scanCache', Object.fromEntries(entries));
}

async function scan(target, force) {
  const key = VS.normTarget(target);
  if (!VS.isAddress(key) && !VS.isEns(key)) throw new VErr('BAD_ADDRESS', 'Enter a valid EVM address (0x + 40 hex) or an ENS name ending in .eth.');
  if (!force) { const hit = await cacheGet(key); if (hit) return { data: hit.data, at: hit.at, cached: true }; }
  if (inflight.has(key)) return inflight.get(key);
  const p = serial(async () => {
    if (!force) { const hit = await cacheGet(key); if (hit) return { data: hit.data, at: hit.at, cached: true }; }
    const q = await readQuota();
    if (q.dayCount >= LIMIT_DAY || q.serverLeft === 0) throw new VErr('RATE_DAY', 'Daily scan limit reached (40 per day). Cached results still work.');
    if (q.minute.length >= LIMIT_MIN) {
      const wait = Math.ceil((60000 - (Date.now() - q.minute[0])) / 1000);
      throw new VErr('RATE_MINUTE', 'Scan limit is 6 per minute. Try again in ' + wait + ' s.', { wait });
    }
    q.minute.push(Date.now()); q.dayCount++;
    await set('quota', q);
    let res;
    try { res = await fetch(VS.SCAN_API + '?address=' + encodeURIComponent(key), { cache: 'no-store', credentials: 'omit' }); }
    catch (_) { throw new VErr('NETWORK', 'Could not reach the Vantoris Scanner. Check your connection.'); }
    let j = null; try { j = await res.json(); } catch (_) {}
    if (!res.ok) {
      if (res.status === 429) { const q2 = await readQuota(); q2.serverLeft = 0; await set('quota', q2); throw new VErr('RATE_SERVER', (j && j.error) || 'The Scanner rate limit was reached. Try again later.'); }
      if (res.status === 400) throw new VErr('BAD_ADDRESS', (j && j.error) || 'Invalid address.');
      throw new VErr('SCAN_ERROR', (j && j.error) || ('Scan failed (' + res.status + ').'));
    }
    if (!j || !j.risk) throw new VErr('SCAN_ERROR', 'Unexpected response from the Scanner.');
    if (j.limits && typeof j.limits.scansLeftToday === 'number') { const q3 = await readQuota(); q3.serverLeft = j.limits.scansLeftToday; await set('quota', q3); }
    await cachePut([key, VS.normTarget(j.address), j.ens ? VS.normTarget(j.ens) : null], j);
    return { data: j, at: Date.now(), cached: false };
  });
  inflight.set(key, p);
  try { return await p; } finally { inflight.delete(key); }
}

async function cachedMany(list) {
  const c = (await get('scanCache')) || {};
  const out = {}; const now = Date.now();
  for (const a of (list || []).slice(0, 500)) {
    const k = VS.normTarget(a); const e = c[k];
    if (e && now - e.at < CACHE_TTL) out[k] = slim(e.data, e.at);
  }
  return out;
}
function slim(d, at) {
  const f = (d.risk.factors || []).slice().sort((a, b) => (b.points || 0) - (a.points || 0));
  return { address: d.address, ens: d.ens || null, score: d.risk.score, band: d.risk.band || VS.bandOf(d.risk.score),
    top: f.slice(0, 3).map((x) => ({ label: String(x.label || x.key || ''), points: x.points || 0 })), at };
}

// ── AI proxy ───────────────────────────────────────────────────────────────
const AI_MODELS = new Set(['general_assistant', 'smart_contract_generator', 'smart_contract_auditor']);
// AI needs a wallet-verified token (see /ai-auth on the site). Stored as aiAuth = { token, address, expiresAt }.
async function aiToken() {
  const a = await get('aiAuth');
  if (!a || !a.token || !a.expiresAt || Date.parse(a.expiresAt) < Date.now() + 60000) return null;
  return a;
}
function quotaUrl(aiUrl) { try { return new URL('/api/ai/quota', aiUrl).href; } catch (_) { return VS.SITE + '/api/ai/quota'; } }
async function aiStatus(refresh) {
  const a = await aiToken();
  if (!a) return { signedIn: false, quota: null };
  let quota = (await get('aiQuota')) || null;
  if (refresh) {
    const s = await getSettings();
    try {
      const r = await fetch(quotaUrl(validEndpoint(s.aiEndpoint) || VS.DEFAULT_AI), { credentials: 'omit', cache: 'no-store', headers: { Authorization: 'Bearer ' + a.token } });
      if (r.status === 401) { await chrome.storage.local.remove(['aiAuth', 'aiQuota']); return { signedIn: false, quota: null, expired: true }; }
      if (r.ok) { const q = await r.json(); quota = { remaining: q.remaining, limit: q.limit, resetAt: q.resetAt, at: Date.now() }; await set('aiQuota', quota); }
    } catch (_) {}
  }
  return { signedIn: true, address: a.address, expiresAt: a.expiresAt, quota };
}
function resetIn(iso) {
  const ms = Date.parse(iso) - Date.now();
  if (!(ms > 0)) return 'at 00:00 UTC';
  const h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
  return 'at 00:00 UTC (in ' + (h ? h + 'h ' : '') + m + 'm)';
}
async function acceptAiToken(m) {
  const token = String(m && m.token || ''), address = String(m && m.address || '').toLowerCase(), expiresAt = String(m && m.expiresAt || '');
  if (!/^[A-Za-z0-9_-]{10,400}\.[A-Za-z0-9_-]{43}$/.test(token) || !VS.isAddress(address) || !(Date.parse(expiresAt) > Date.now())) throw new VErr('BAD_TOKEN', 'Invalid sign-in data.');
  // confirm with the server before saving
  let r;
  const s = await getSettings();
  try { r = await fetch(quotaUrl(validEndpoint(s.aiEndpoint) || VS.DEFAULT_AI), { credentials: 'omit', cache: 'no-store', headers: { Authorization: 'Bearer ' + token } }); }
  catch (_) { throw new VErr('AI_NETWORK', 'Could not reach the Vantoris AI server.'); }
  if (!r.ok) throw new VErr('BAD_TOKEN', 'The server did not accept this sign-in.');
  const q = await r.json();
  if (String(q.address || '').toLowerCase() !== address) throw new VErr('BAD_TOKEN', 'Sign-in does not match the wallet.');
  await chrome.storage.local.set({ aiAuth: { token, address, expiresAt }, aiQuota: { remaining: q.remaining, limit: q.limit, resetAt: q.resetAt, at: Date.now() } });
  return { address, remaining: q.remaining, limit: q.limit };
}
async function ai(model, question) {
  if (!AI_MODELS.has(model)) throw new VErr('AI_ERROR', 'Unknown model.');
  question = String(question || '');
  if (!question.trim()) throw new VErr('AI_ERROR', 'Empty question.');
  if (question.length > 70000) throw new VErr('AI_ERROR', 'Input is too long.');
  const auth = await aiToken();
  if (!auth) throw new VErr('AI_WALLET', 'Connect a wallet to use Vantoris AI.');
  const s = await getSettings();
  const url = validEndpoint(s.aiEndpoint) || VS.DEFAULT_AI;
  let res;
  try {
    res = await fetch(url, { method: 'POST', credentials: 'omit', cache: 'no-store',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + auth.token }, body: JSON.stringify({ model, question, chatHistory: 'off' }) });
  } catch (_) { throw new VErr('AI_NETWORK', 'Could not reach the Vantoris AI server (' + url + ').'); }
  const rem = res.headers.get('X-AI-Remaining');
  if (rem !== null && /^\d+$/.test(rem)) {
    const q = (await get('aiQuota')) || {};
    await set('aiQuota', Object.assign({}, q, { remaining: Number(rem), at: Date.now() }));
  }
  if (!res.ok) {
    let err = {}; try { err = await res.json(); } catch (_) {}
    const msg = err && err.error ? String(err.error) : '';
    if (res.status === 401) { await chrome.storage.local.remove(['aiAuth', 'aiQuota']); throw new VErr('AI_WALLET', 'Your AI sign-in expired. Connect your wallet again.', { status: 401 }); }
    if (res.status === 503) throw new VErr('AI_OFFLINE', msg || 'The AI engine is not connected on this server yet.', { status: 503 });
    if (res.status === 429 && /^(wallet|ip|global)_quota$/.test(err.code || '')) {
      const q = (await get('aiQuota')) || {};
      await set('aiQuota', Object.assign({}, q, { remaining: 0, resetAt: err.resetAt || q.resetAt, at: Date.now() }));
      const when = resetIn(err.resetAt);
      const text = err.code === 'wallet_quota' ? 'You have used all ' + (err.limit || 20) + ' free AI messages for this wallet today. Your limit resets ' + when + '.'
        : err.code === 'ip_quota' ? 'Your network has reached today\'s AI message limit. It resets ' + when + '.'
        : 'Vantoris AI has reached its overall daily capacity. Please try again after the reset ' + when + '.';
      throw new VErr('AI_QUOTA', text, { status: 429 });
    }
    if (res.status === 429) throw new VErr('AI_LIMIT', msg || 'Too many AI requests. Wait a minute and try again.', { status: 429 });
    if (res.status === 502) throw new VErr('AI_ERROR', 'The AI provider is temporarily unavailable. This message did not count toward your daily limit.', { status: 502 });
    if (res.status === 403) throw new VErr('AI_ORIGIN', msg || 'Origin not allowed.', { status: 403, origin: 'chrome-extension://' + chrome.runtime.id });
    throw new VErr('AI_ERROR', msg || ('AI request failed (' + res.status + ').'), { status: res.status });
  }
  return (await res.text()) || '';
}
function validEndpoint(u) {
  try {
    const x = new URL(String(u || ''));
    if (x.protocol === 'https:' && (x.hostname === 'www.vantoris.xyz' || x.hostname.endsWith('.vantoris.xyz'))) return x.href;
  } catch (_) {}
  return null;
}

// ── watchlist ──────────────────────────────────────────────────────────────
async function watchList() { return (await get('watchlist')) || []; }
async function watchAdd(target, label) {
  const key = VS.normTarget(target);
  if (!VS.isAddress(key) && !VS.isEns(key)) throw new VErr('BAD_ADDRESS', 'Enter a valid address or ENS name.');
  const list = await watchList();
  if (list.some((w) => w.address === key || w.ens === key)) return { list, already: true };
  if (list.length >= WATCH_MAX) throw new VErr('WATCH_FULL', 'The watchlist holds up to 5 wallets.');
  const item = { address: key, ens: VS.isEns(key) ? key : null, label: String(label || '').slice(0, 40), score: null, band: null, factors: [], lastCheck: 0, lastError: null, added: Date.now() };
  // use a cached result as the baseline when we have one (no quota spent)
  const hit = await cacheGet(key);
  if (hit) applyResult(item, hit.data, hit.at);
  list.push(item); await set('watchlist', list);
  return { list, already: false };
}
async function watchRemove(target) {
  const key = VS.normTarget(target);
  const list = (await watchList()).filter((w) => w.address !== key && w.ens !== key);
  await set('watchlist', list); return { list };
}
function applyResult(item, d, at) {
  item.score = d.risk.score; item.band = d.risk.band || VS.bandOf(d.risk.score);
  item.factors = (d.risk.factors || []).map((f) => String(f.key || f.label || ''));
  item.resolved = d.address; if (d.ens) item.ens = item.ens || VS.normTarget(d.ens);
  item.lastCheck = at || Date.now(); item.lastError = null;
}
async function runWatchlist(trigger) {
  const list = await watchList();
  if (!list.length) return { list, checked: 0 };
  let checked = 0, pending = false;
  for (const item of list) {
    if (trigger === 'retry' && Date.now() - (item.lastCheck || 0) < (WATCH_PERIOD_MIN - 30) * 60000) continue;
    try {
      const r = await scan(item.address, true);
      const before = { score: item.score, band: item.band, factors: item.factors || [] };
      applyResult(item, r.data, r.at); checked++;
      if (before.band != null) {
        const newF = item.factors.filter((k) => k && !before.factors.includes(k));
        const changed = before.band !== item.band || Math.abs((item.score || 0) - (before.score || 0)) >= 10 || newF.length;
        if (changed) notifyChange(item, before, newF, r.data);
      }
    } catch (e) {
      item.lastError = e.message;
      if (e.code === 'RATE_MINUTE' || e.code === 'NETWORK') pending = true;
      if (e.code === 'RATE_DAY' || e.code === 'RATE_SERVER') { pending = false; break; }
    }
  }
  await set('watchlist', list);
  if (pending) chrome.alarms.create(WATCH_RETRY, { delayInMinutes: 2 });
  return { list, checked };
}
function notifyChange(item, before, newF, d) {
  const name = item.label || item.ens || VS.short(d.address || item.address);
  const title = 'Vantoris: risk changed for ' + name;
  let msg = 'Risk score went from ' + before.score + ' (' + before.band + ') to ' + item.score + ' (' + item.band + ').';
  if (newF.length) {
    const labels = (d.risk.factors || []).filter((f) => newF.includes(String(f.key || f.label))).map((f) => f.label).slice(0, 2).join('; ');
    if (labels) msg += ' New: ' + labels;
  }
  chrome.notifications.create('watch|' + (d.address || item.address) + '|' + Date.now(), {
    type: 'basic', iconUrl: 'icons/icon128.png', title: title.slice(0, 120), message: msg.slice(0, 300), priority: 1,
  });
}
chrome.notifications.onClicked.addListener((id) => {
  const parts = String(id).split('|');
  if (parts[0] === 'watch' && VS.isAddress(parts[1])) chrome.tabs.create({ url: VS.SITE + '/scanner.html?address=' + parts[1] });
  if (parts[0] === 'tx' && /^https:\/\//.test(parts.slice(1, -1).join('|'))) chrome.tabs.create({ url: parts.slice(1, -1).join('|') });
  chrome.notifications.clear(id);
});

async function ensureAlarm() {
  const a = await chrome.alarms.get(WATCH_ALARM);
  if (!a) chrome.alarms.create(WATCH_ALARM, { periodInMinutes: WATCH_PERIOD_MIN, delayInMinutes: WATCH_PERIOD_MIN });
}
chrome.alarms.onAlarm.addListener((a) => {
  if (a.name === WATCH_ALARM) runWatchlist('alarm');
  if (a.name === WATCH_RETRY) runWatchlist('retry');
});
chrome.runtime.onInstalled.addListener(async () => {
  const s = await get('settings');
  if (!s) await set('settings', Object.assign({}, VS.DEFAULT_SETTINGS));
  ensureAlarm();
});
chrome.runtime.onStartup.addListener(ensureAlarm);

// ── send a reviewed transfer through the wallet injected in a tab ──────────
const EXPLORER_TX = { 1: 'https://etherscan.io/tx/', 11155111: 'https://sepolia.etherscan.io/tx/', 8453: 'https://basescan.org/tx/',
  42161: 'https://arbiscan.io/tx/', 10: 'https://optimistic.etherscan.io/tx/', 137: 'https://polygonscan.com/tx/', 56: 'https://bscscan.com/tx/' };
async function sendTxOnTab(tabId, tx) {
  if (!Number.isInteger(tabId)) throw new VErr('NO_TAB', 'No active tab.');
  if (!tx || !VS.isAddress(tx.to) || !/^0x[0-9a-f]+$/i.test(tx.value) || !/^0x[0-9a-f]+$/i.test(tx.chainId)) throw new VErr('BAD_TX', 'Invalid transfer.');
  const clean = { to: tx.to, value: tx.value, chainId: tx.chainId, intent: String(tx.intent || '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 200) };   // plain native transfer: no data field, ever
  let r;
  try { r = await chrome.tabs.sendMessage(tabId, { type: 'vantoris:sendTx', tx: clean }); }
  catch (_) { throw new VErr('NO_BRIDGE', 'This tab cannot reach a wallet. Open a normal http(s) page (for example vantoris.xyz) and reload it.'); }
  if (r && r.ok) {
    const link = (EXPLORER_TX[parseInt(clean.chainId, 16)] || '') + r.hash;
    await set('lastTx', { hash: r.hash, chainId: clean.chainId, to: clean.to, value: clean.value, at: Date.now(), link: EXPLORER_TX[parseInt(clean.chainId, 16)] ? link : null });
    chrome.notifications.create('tx|' + (EXPLORER_TX[parseInt(clean.chainId, 16)] ? link : '') + '|' + Date.now(), { type: 'basic', iconUrl: 'icons/icon128.png',
      title: 'Vantoris: transaction submitted', message: 'Hash: ' + r.hash });
    return r;
  }
  throw new VErr((r && r.code) || 'TX_FAILED', (r && r.message) || 'The wallet did not send the transaction.');
}

// ── message router ─────────────────────────────────────────────────────────
const PAGE_OK = new Set(['scan', 'cached', 'settings', 'aiAuth:token']);
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string' || sender.id !== chrome.runtime.id) return false;
  // extension pages (popup, side panel, or panel.html opened in a tab) — content scripts report the web page URL
  const fromExtPage = String(sender.url || '').startsWith('chrome-extension://' + chrome.runtime.id + '/');
  if (!fromExtPage && !PAGE_OK.has(msg.type)) { sendResponse({ ok: false, code: 'FORBIDDEN', message: 'Not allowed from a page.' }); return false; }
  if (msg.type === 'aiAuth:token' && !fromExtPage) {
    // content-script fallback: only from the Vantoris AI sign-in page
    let u = null; try { u = new URL(String(sender.url || '')); } catch (_) {}
    if (!u || u.origin !== VS.SITE || !/^\/ai-auth(\.html)?$/.test(u.pathname)) { sendResponse({ ok: false, code: 'FORBIDDEN', message: 'Not allowed from this page.' }); return false; }
  }
  handle(msg, fromExtPage).then((r) => sendResponse(Object.assign({ ok: true }, r)),
    (e) => sendResponse({ ok: false, code: e.code || 'ERROR', message: e.message || String(e), status: e.status, origin: e.origin, wait: e.wait }));
  return true;
});
async function handle(m, ext) {
  switch (m.type) {
    case 'scan': { const r = await scan(m.address, ext && !!m.force); return ext ? r : { slim: slim(r.data, r.at), cached: r.cached }; }
    case 'cached': return { map: await cachedMany(m.addresses) };
    case 'settings': return { settings: await getSettings() };
    case 'quota': return { quota: await quotaInfo() };
    case 'clearCache': await set('scanCache', {}); return {};
    case 'ai': return { text: await ai(m.model, m.question) };
    case 'aiAuth:status': return await aiStatus(!!m.refresh);
    case 'aiAuth:connect': await chrome.tabs.create({ url: VS.SITE + '/ai-auth?ext=1&id=' + encodeURIComponent(chrome.runtime.id) }); return {};
    case 'aiAuth:signOut': await chrome.storage.local.remove(['aiAuth', 'aiQuota']); return {};
    case 'aiAuth:token': return await acceptAiToken(m);
    case 'watch:list': return { list: await watchList() };
    case 'watch:add': return await watchAdd(m.address, m.label);
    case 'watch:remove': return await watchRemove(m.address);
    case 'watch:check': return await runWatchlist('manual');
    case 'sendTxOnTab': return await sendTxOnTab(m.tabId, m.tx);
    case 'extId': return { id: chrome.runtime.id, origin: 'chrome-extension://' + chrome.runtime.id };
    default: throw new VErr('UNKNOWN', 'Unknown message.');
  }
}

// ── AI sign-in hand-off from https://www.vantoris.xyz/ai-auth (externally_connectable) ──
chrome.runtime.onMessageExternal.addListener((msg, sender, sendResponse) => {
  let u = null; try { u = new URL(String(sender.url || '')); } catch (_) {}
  if (!u || u.origin !== VS.SITE || !/^\/ai-auth(\.html)?$/.test(u.pathname) || !msg || msg.type !== 'vantoris_ai_token') {
    sendResponse({ ok: false, code: 'FORBIDDEN' }); return false;
  }
  acceptAiToken(msg).then((r) => sendResponse(Object.assign({ ok: true }, r)), (e) => sendResponse({ ok: false, code: e.code || 'ERROR', message: e.message }));
  return true;
});
