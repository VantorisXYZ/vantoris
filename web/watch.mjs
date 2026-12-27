// Watchlist: browser-push alerts when a watched wallet's risk changes. State in DATA_DIR/watch.json.
import { readFile, writeFile, rename, mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { loadVapid, sendPush, validSubscription } from './webpush.mjs';
import { scanAddress, isAddress, BANDS, isEnsName, resolveEns, recentActivity } from './scanner.mjs';
import { scanTon, isTonAddress, toRaw, toFriendly, tonActivity } from './ton.mjs';

export const WATCH_MAX_PER_SUB = 5;
const MAX_SUBS = 5000;
const MAX_ADDRESSES = 500;
export const CHECK_EVERY_MS = 6 * 3600_000;
const SITE = 'https://www.vantoris.xyz';

let DIR = null, FILE = null, vapid = null;
let state = { subs: {}, base: {}, act: {} };
let writing = Promise.resolve();
const lc = s => String(s || '').toLowerCase();
// TON addresses are stored in raw form (0:<hex>), which is case-insensitive like EVM hex.
const isTonKey = a => /^-?[01]:[0-9a-f]{64}$/.test(String(a || ''));
const okAddr = a => isAddress(a) || isTonAddress(a);
const norm = a => (isTonAddress(a) ? toRaw(String(a).trim()) : lc(a));
const scanAny = a => (isTonKey(a) || isTonAddress(a) ? scanTon(a) : scanAddress(a));
const linkAddr = a => (isTonKey(a) ? toFriendly(a, false) : a);
const subId = endpoint => createHash('sha256').update(endpoint).digest('hex').slice(0, 20);
const short = a => { a = linkAddr(String(a || '')); return a.slice(0, 6) + '…' + a.slice(-4); };
const bandIdx = label => BANDS.findIndex(b => b.label === label);

async function save() {
  writing = writing.then(async () => {
    await mkdir(DIR, { recursive: true });
    await writeFile(`${FILE}.tmp`, JSON.stringify(state), { mode: 0o600 });
    await rename(`${FILE}.tmp`, FILE);
  }).catch(() => {});
  return writing;
}

export async function initWatch(dir) {
  DIR = dir; FILE = path.join(dir, 'watch.json');
  vapid = await loadVapid(dir);
  try { const s = JSON.parse(await readFile(FILE, 'utf8')); if (s && s.subs) state = { subs: s.subs, base: s.base || {}, act: s.act || {}, gate: s.gate || {} }; } catch { /* fresh */ }
  startTelegram().catch(() => {});
  setTimeout(runChecks, 5 * 60_000).unref();
  setInterval(runChecks, CHECK_EVERY_MS).unref();
  setTimeout(() => { runTx(); setInterval(() => runTx(), TX_EVERY_MS).unref(); }, 60_000).unref();
  setInterval(runDaily, 10 * 60_000).unref();
}
export const publicKey = () => vapid?.publicKey || null;
export const telegramBot = () => tg.username || null;

function snapshot(r) {
  return {
    score: r.risk.score, band: r.risk.band,
    activeChains: (r.chains || []).filter(c => c.active).map(c => c.chain),
    factors: (r.risk.factors || []).filter(f => f.points >= 10).map(f => f.key),
    approvals: (r.approvals || []).filter(a => a.risk === 'high' || a.risk === 'medium').map(a => `${a.chain}|${lc(a.token)}|${lc(a.spender)}`),
    approvalInfo: Object.fromEntries((r.approvals || []).map(a => [`${a.chain}|${lc(a.token)}|${lc(a.spender)}`, { chain: a.chainName, token: a.tokenName || short(a.token), spender: a.spenderName || short(a.spender), unlimited: !!a.unlimited }])),
    factorLabels: Object.fromEntries((r.risk.factors || []).map(f => [f.key, f.label])),
    at: Date.now(),
  };
}

export function diff(prev, cur) {
  const out = [];
  if (!prev) return out;
  const bi = bandIdx(cur.band), pi = bandIdx(prev.band);
  if (bi > pi) out.push(`Risk rose from ${prev.band} to ${cur.band} (score ${prev.score} → ${cur.score}).`);
  else if (cur.score - prev.score >= 15) out.push(`Risk score rose from ${prev.score} to ${cur.score}.`);
  for (const k of cur.factors) if (!prev.factors.includes(k)) out.push(`New flag: ${cur.factorLabels[k] || k}.`);
  for (const k of cur.approvals) if (!prev.approvals.includes(k)) {
    const a = cur.approvalInfo[k] || {};
    out.push(`New risky approval: ${a.unlimited ? 'unlimited ' : ''}${a.token} to ${a.spender} on ${a.chain}.`);
  }
  return out.slice(0, 4);
}

async function baseline(addr) {
  try { const r = await scanAny(addr); state.base[lc(addr)] = snapshot(r); await save(); } catch { /* next run */ }
}

export async function addWatch(sub, address, label) {
  if (!validSubscription(sub)) return { status: 400, error: 'Notifications are not supported in this browser.' };
  if (!okAddr(address)) return { status: 400, error: 'Enter a valid 0x or TON address.' };
  const id = subId(sub.endpoint);
  const addr = norm(address);
  let s = state.subs[id];
  if (!s) {
    if (Object.keys(state.subs).length >= MAX_SUBS) return { status: 503, error: 'The watchlist beta is full for now.' };
    s = state.subs[id] = { endpoint: sub.endpoint, keys: { p256dh: sub.keys.p256dh, auth: sub.keys.auth }, addresses: [], created: Date.now() };
  } else s.keys = { p256dh: sub.keys.p256dh, auth: sub.keys.auth };
  if (s.addresses.some(a => a.address === addr)) return { status: 200, ok: true, already: true, addresses: s.addresses };
  if (s.addresses.length >= WATCH_MAX_PER_SUB) return { status: 400, error: `You can watch up to ${WATCH_MAX_PER_SUB} wallets during the beta.` };
  const all = new Set(Object.values(state.subs).flatMap(x => x.addresses.map(a => a.address)));
  if (!all.has(addr) && all.size >= MAX_ADDRESSES) return { status: 503, error: 'The watchlist beta is full for now.' };
  s.addresses.push({ address: addr, label: String(label || '').slice(0, 40) || null, added: Date.now() });
  await save();
  if (!state.base[addr]) baseline(addr);
  return { status: 200, ok: true, addresses: s.addresses };
}

export async function removeWatch(endpoint, address) {
  const s = state.subs[subId(String(endpoint || ''))];
  if (!s) return { status: 200, ok: true, addresses: [] };
  if (address === '*') delete state.subs[subId(endpoint)];
  else s.addresses = s.addresses.filter(a => a.address !== norm(address));
  if (s.addresses?.length === 0) delete state.subs[subId(endpoint)];
  pruneBase(); await save();
  return { status: 200, ok: true, addresses: state.subs[subId(endpoint)]?.addresses || [] };
}

export function listWatch(endpoint) {
  const s = state.subs[subId(String(endpoint || ''))];
  return { status: 200, ok: true, addresses: (s?.addresses || []).map(a => ({ ...a, lastCheck: state.base[a.address]?.at || null, score: state.base[a.address]?.score ?? null, band: state.base[a.address]?.band || null })) };
}

export async function testWatch(endpoint) {
  const id = subId(String(endpoint || ''));
  const s = state.subs[id];
  if (!s) return { status: 404, error: 'No watchlist for this browser yet.' };
  const r = await sendPush(vapid, s, { title: 'Vantoris watchlist', body: 'Notifications are working. We will alert you when a watched wallet\'s risk changes.', url: `${SITE}/scanner.html#watch`, tag: 'vantoris-test' });
  if (r === 'gone') { delete state.subs[id]; await save(); return { status: 410, error: 'This browser\'s subscription expired. Turn alerts on again.' }; }
  return r === 'ok' ? { status: 200, ok: true } : { status: 502, error: 'Could not reach the browser\'s push service.' };
}

function pruneBase() {
  const all = new Set(Object.values(state.subs).flatMap(x => x.addresses.map(a => a.address)));
  for (const k of Object.keys(state.base)) if (!all.has(k)) delete state.base[k];
  for (const k of Object.keys(state.act)) if (!all.has(k)) delete state.act[k];
}

let running = false;
export async function runChecks() {
  if (running) return; running = true;
  try {
    pruneBase();
    const all = [...new Set(Object.values(state.subs).flatMap(x => x.addresses.map(a => a.address)))];
    for (const addr of all) {
      let r;
      try { r = await scanAny(addr); } catch { continue; }
      const cur = snapshot(r);
      const changes = diff(state.base[addr], cur);
      state.base[addr] = cur;
      if (changes.length) {
        for (const [id, s] of Object.entries(state.subs)) {
          const w = s.addresses.find(a => a.address === addr);
          if (!w) continue;
          const name = w.label || r.ens || short(addr);
          const res = s.type === 'tg'
            ? await tgAlert(s.chatId, name, changes, addr, r.risk)
            : await sendPush(vapid, s, { title: `Watchlist: ${name}`, body: changes.join(' '), url: `${SITE}/scanner.html?address=${addr}`, tag: `vantoris-${addr}` });
          if (res === 'gone') delete state.subs[id];
        }
      }
      await save();
      await new Promise(res => setTimeout(res, 3000));
    }
  } finally { running = false; }
}


// ---------- Telegram alerts bot ----------
const tg = { token: null, username: null, offset: 0, running: false, rl: new Map(), q: new Map(), scans: new Map(), gate: null, member: new Map() };
const TGFILE = () => path.join(DIR, 'telegram.json');
const escH = s => String(s ?? '').replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

async function tgCall(method, body, timeoutMs = 15_000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(`https://api.telegram.org/bot${tg.token}/${method}`, { method: 'POST', signal: ctl.signal, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}) });
    return await r.json();
  } finally { clearTimeout(t); }
}
const tgSend = (chatId, html, extra = {}) => tgCall('sendMessage', { chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true, ...extra }).catch(() => ({ ok: false }));

async function tgAlert(chatId, name, changes, addr, risk) {
  const html = `🔔 <b>Watchlist alert: ${escH(name)}</b>\n\n${changes.map(c => '• ' + escH(c)).join('\n')}\n\nNow: <b>${escH(risk.band)}</b> (${risk.score}/100)`;
  const r = await tgSend(chatId, html, { reply_markup: { inline_keyboard: [[{ text: 'Open in scanner', url: `${SITE}/scanner.html?address=${linkAddr(addr)}` }]] } });
  if (!r.ok && (r.error_code === 403 || r.error_code === 400)) return 'gone';
  return r.ok ? 'ok' : 'error';
}

export async function setTelegramToken(token) {
  if (!/^\d{5,15}:[A-Za-z0-9_-]{30,60}$/.test(String(token || '').trim())) return { status: 400, error: 'That does not look like a bot token.' };
  const prev = tg.token; tg.token = String(token).trim();
  const me = await tgCall('getMe').catch(() => null);
  if (!me?.ok) { tg.token = prev; return { status: 400, error: 'Telegram rejected this token.' }; }
  await writeFile(TGFILE(), JSON.stringify({ token: tg.token }), { mode: 0o600 });
  tg.username = me.result.username;
  startTelegram().catch(() => {});
  return { status: 200, ok: true, bot: tg.username };
}

async function startTelegram() {
  if (!tg.token) { try { tg.token = JSON.parse(await readFile(TGFILE(), 'utf8')).token || null; } catch { return; } }
  if (!tg.token || tg.running) return;
  const me = await tgCall('getMe').catch(() => null);
  if (!me?.ok) return;
  tg.username = me.result.username; tg.running = true;
  await loadGate();
  await tgCall('setMyCommands', { commands: [
    { command: 'watch', description: 'Watch a wallet: /watch 0x… or name.eth' },
    { command: 'scan', description: 'Risk report: /scan 0x… or name.eth' },
    { command: 'list', description: 'Your watched wallets' },
    { command: 'threshold', description: 'Min $ for transfer alerts: /threshold 100' },
    { command: 'txalerts', description: 'Transaction alerts on/off' },
    { command: 'daily', description: 'Daily summary on/off' },
    { command: 'settings', description: 'Your alert settings' },
    { command: 'unwatch', description: 'Stop watching: /unwatch 0x…' },
    { command: 'stop', description: 'Remove all and stop alerts' },
    { command: 'help', description: 'How it works' },
  ] }).catch(() => {});
  await tgCall('deleteWebhook', {}).catch(() => {});
  (async function loop() {
    while (tg.running) {
      try {
        const u = await tgCall('getUpdates', { offset: tg.offset, timeout: 50, allowed_updates: ['message', 'callback_query'] }, 60_000);
        if (u?.error_code === 401) { tg.running = false; break; }
        for (const up of u?.result || []) { tg.offset = up.update_id + 1; if (up.callback_query) { handleCb(up.callback_query).catch(() => {}); continue; } const c = up.message?.chat?.id; const q = (tg.q.get(c) || Promise.resolve()).then(() => handleTg(up.message)).catch(() => {}); tg.q.set(c, q); q.then(() => { if (tg.q.get(c) === q) tg.q.delete(c); }); }
      } catch { await new Promise(r => setTimeout(r, 5000)); }
    }
  })();
}

const HELP = `<b>Vantoris Watchlist Alerts</b>\n\nI watch wallets for you and message you here when something happens:\n• 💸 Transfers in or out (above your threshold)\n• 🔐 New token approvals\n• ⚠️ Risk band rises or a new security flag appears\n\n/watch 0x… or name.eth — watch a wallet (up to ${WATCH_MAX_PER_SUB})\n/scan 0x… — full risk report here in chat\n/list — your watched wallets\n/unwatch 0x… — stop watching one\n/threshold 100 — only alert transfers of $100+ (0 = all)\n/txalerts on|off — transaction alerts\n/daily on|off — daily summary at 09:30 Tehran time\n/settings — your settings\n/stop — remove everything\n\nTransactions are checked every few minutes on networks with a full explorer (Ethereum, OP, ZKsync, Celo, Unichain and more). Risk is re-checked every 6 hours. Estimates use public on-chain data and are not financial advice.\n\nScanner: ${SITE}/scanner`;

async function handleTg(m) {
  if (!m || !m.chat || m.chat.type !== 'private' || typeof m.text !== 'string') return;
  const chatId = m.chat.id, id = `tg:${chatId}`;
  const now = Date.now(), hits = (tg.rl.get(chatId) || []).filter(x => now - x < 60_000);
  if (hits.length >= 15) return; hits.push(now); tg.rl.set(chatId, hits);
  const [cmdRaw, ...rest] = m.text.trim().split(/\s+/);
  const cmd = cmdRaw.toLowerCase().replace(/@.*$/, ''); const arg = (rest[0] || '').trim();
  if (cmd !== '/help' && !(await gatePass(chatId, m.from?.id))) { if (cmd === '/start' && arg) tg.pendingStart = { ...(tg.pendingStart || {}), [chatId]: arg }; return sendGate(chatId); }
  if (cmd === '/start' && !arg || cmd === '/help') return tgSend(chatId, HELP);
  if (cmd === '/list') {
    const s = state.subs[id];
    if (!s?.addresses.length) return tgSend(chatId, 'You are not watching any wallets yet. Send /watch 0x… to start.');
    return tgSend(chatId, '<b>Your watchlist</b>\n\n' + s.addresses.map(a => { const b = state.base[a.address]; return `• <code>${a.address}</code>${a.label ? ' (' + escH(a.label) + ')' : ''}\n   ${b ? `${escH(b.band)} (${b.score}/100)` : 'first check pending'}`; }).join('\n'));
  }
  if (cmd === '/settings') {
    const s = state.subs[id];
    if (!s) return tgSend(chatId, 'No settings yet. Send /watch 0x… to start.');
    return tgSend(chatId, settingsText(s));
  }
  if (cmd === '/txalerts' || cmd === '/daily') {
    const s = state.subs[id];
    if (!s) return tgSend(chatId, 'Watch a wallet first with /watch 0x…');
    const v = arg.toLowerCase();
    if (v !== 'on' && v !== 'off') return tgSend(chatId, `Use ${cmd} on or ${cmd} off.`);
    if (cmd === '/txalerts') s.tx = v === 'on'; else s.daily = v === 'on';
    await save(); return tgSend(chatId, settingsText(s));
  }
  if (cmd === '/threshold') {
    const s = state.subs[id];
    if (!s) return tgSend(chatId, 'Watch a wallet first with /watch 0x…');
    const n = Number(String(arg).replace(/[$,]/g, ''));
    if (!Number.isFinite(n) || n < 0 || n > 10_000_000) return tgSend(chatId, 'Use /threshold 100 to get transfer alerts of $100 or more. /threshold 0 alerts on every transfer.');
    s.minUsd = Math.round(n); await save(); return tgSend(chatId, settingsText(s));
  }
  if (cmd === '/scan') {
    let addr = arg, label = null;
    if (!addr) return tgSend(chatId, 'Send /scan 0x… or /scan name.eth');
    const day = new Date().toISOString().slice(0, 10), k = `${chatId}|${day}`;
    const used = tg.scans.get(k) || 0;
    if (used >= 10) return tgSend(chatId, 'Daily scan limit reached (10). Try again tomorrow or use the website.');
    if (isEnsName(addr)) { label = lc(addr); try { addr = await resolveEns(addr); } catch { addr = null; } if (!addr) return tgSend(chatId, 'That ENS name does not resolve to an address.'); }
    if (!okAddr(addr)) return tgSend(chatId, 'Send a wallet address like:\n/scan 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045\nor a TON address (EQ… / UQ…).');
    addr = norm(addr); const ton = isTonKey(addr);
    tg.scans.set(k, used + 1); if (tg.scans.size > 5000) tg.scans.clear();
    await tgSend(chatId, `⏳ Scanning <code>${linkAddr(addr)}</code> ${ton ? 'on TON' : 'across 16 networks'}…`);
    let r; try { r = await scanAny(addr); } catch { return tgSend(chatId, 'The scan failed. Please try again in a minute.'); }
    return tgSend(chatId, scanText(r, label), { reply_markup: { inline_keyboard: [[{ text: 'Full report', url: `${SITE}/scanner.html?address=${linkAddr(addr)}` }]] } }).then(() => tgSend(chatId, `To get alerts for it: /watch ${linkAddr(addr)}`));
  }
  if (cmd === '/stop') { delete state.subs[id]; pruneBase(); await save(); return tgSend(chatId, 'Done. All wallets removed and alerts stopped. Send /watch 0x… anytime to start again.'); }
  if (cmd === '/unwatch') {
    const s = state.subs[id]; const a = isTonAddress(arg) ? norm(arg) : lc(arg);
    if (!s || !s.addresses.some(x => x.address === a || lc(x.label) === a)) return tgSend(chatId, 'That wallet is not on your list. Send /list to see it.');
    s.addresses = s.addresses.filter(x => x.address !== a && lc(x.label) !== a);
    if (!s.addresses.length) delete state.subs[id];
    pruneBase(); await save(); return tgSend(chatId, 'Removed. You will no longer get alerts for it.');
  }
  if (cmd === '/watch' || cmd === '/start') {
    let addr = arg, label = null;
    if (isEnsName(addr)) { label = lc(addr); try { addr = await resolveEns(addr); } catch { addr = null; } if (!addr) return tgSend(chatId, 'That ENS name does not resolve to an address.'); }
    if (!okAddr(addr)) return tgSend(chatId, 'Send a wallet address like:\n/watch 0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045\nor a TON address (EQ… / UQ…).');
    addr = norm(addr);
    let s = state.subs[id];
    if (!s) {
      if (Object.keys(state.subs).length >= MAX_SUBS) return tgSend(chatId, 'The watchlist beta is full for now.');
      s = state.subs[id] = { type: 'tg', chatId, addresses: [], created: Date.now(), tx: true, minUsd: 100, daily: false };
    }
    if (s.addresses.some(a => a.address === addr)) return tgSend(chatId, 'Already on your watchlist. Send /list to see it.');
    if (s.addresses.length >= WATCH_MAX_PER_SUB) return tgSend(chatId, `You can watch up to ${WATCH_MAX_PER_SUB} wallets during the beta. Remove one with /unwatch first.`);
    const all = new Set(Object.values(state.subs).flatMap(x => x.addresses.map(a => a.address)));
    if (!all.has(addr) && all.size >= MAX_ADDRESSES) return tgSend(chatId, 'The watchlist beta is full for now.');
    s.addresses.push({ address: addr, label, added: Date.now() }); await save();
    await tgSend(chatId, `⏳ Scanning <code>${linkAddr(addr)}</code>…`);
    if (!state.base[addr]) await baseline(addr);
    const b = state.base[addr];
    return tgSend(chatId, `✅ <b>Watching ${escH(label || short(addr))}</b>\n\nCurrent risk: ${b ? `<b>${escH(b.band)}</b> (${b.score}/100)` : 'check pending'}\n${isTonKey(addr) ? `I'll message you about TON and jetton transfers of $${s.minUsd ?? 100}+ and risk changes.` : `I'll message you about transfers of $${s.minUsd ?? 100}+, new approvals and risk changes.`}\nChange it with /threshold or /settings.`, { reply_markup: { inline_keyboard: [[{ text: 'Open full report', url: `${SITE}/scanner.html?address=${linkAddr(addr)}` }]] } });
  }
  return tgSend(chatId, 'Send /watch 0x… to watch a wallet, or /help.');
}


// ---------- transaction alerts + daily summary (Telegram) ----------
export const TX_EVERY_MS = 3 * 60_000;
const TX_MAX_ADDRESSES = 300;
const fmtUsd = n => n == null ? '' : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1000 ? `$${Math.round(n).toLocaleString('en-US')}` : `$${n.toFixed(n < 10 ? 2 : 0)}`;
const fmtAmt = n => n >= 1000 ? Math.round(n).toLocaleString('en-US') : n >= 1 ? (+n.toFixed(4)).toString() : (+n.toPrecision(3)).toString();

function settingsText(s) {
  return `<b>Your alert settings</b>\n\nTransaction alerts: <b>${s.tx === false ? 'off' : 'on'}</b>\nMinimum transfer: <b>${(s.minUsd ?? 100) === 0 ? 'all transfers' : fmtUsd(s.minUsd ?? 100)}</b>\nDaily summary: <b>${s.daily ? 'on (09:30 Tehran)' : 'off'}</b>\nWatched wallets: ${s.addresses.length}/${WATCH_MAX_PER_SUB}\n\n/threshold 100 · /txalerts on|off · /daily on|off`;
}

function scanText(r, label) {
  const f = (r.risk.factors || []).filter(x => x.points > 0).sort((a, b) => b.points - a.points).slice(0, 4);
  const risky = (r.approvals || []).filter(a => a.risk === 'high' || a.risk === 'medium').length;
  const icon = { Low: '🟢', Medium: '🟡', High: '🟠', Critical: '🔴' }[r.risk.band] || '🔎';
  return `${icon} <b>${escH(label || r.ens || short(r.address))}</b>\n<code>${r.network === 'ton' ? r.address : lc(r.address)}</code>\n\nRisk: <b>${escH(r.risk.band)}</b> (${r.risk.score}/100)\nEst. value: ${fmtUsd(r.summary.totalUsd) || '$0'}\nActive networks: ${r.summary.activeChains}\nRisky approvals: ${risky}\n\n${f.length ? '<b>Top factors</b>\n' + f.map(x => `• ${escH(x.label)} (+${x.points})`).join('\n') : 'No risk factors found.'}\n\n<i>Estimate from public on-chain data. Not financial advice.</i>`;
}

function evLine(e) {
  const risky = e.cp && (e.cp.isScam || e.cp.label);
  const who = e.cp ? (e.cp.label || e.cp.name || short(e.cp.hash)) : 'contract creation';
  if (e.kind === 'approval') return `🔐 New approval (${escH(e.method)}) on ${escH(e.chainName)} to ${escH(who)}${risky ? ' ⚠️' : ''} · <a href="${e.url}">tx</a>`;
  const arrow = e.dir === 'out' ? '📤 Sent' : '📥 Received';
  return `${risky ? '⚠️ ' : ''}${arrow} <b>${fmtAmt(e.amount)} ${escH(e.symbol)}</b>${e.usd ? ` (~${fmtUsd(e.usd)})` : ''} on ${escH(e.chainName)} ${e.dir === 'out' ? 'to' : 'from'} ${escH(who)}${risky ? ' (flagged)' : ''} · <a href="${e.url}">tx</a>`;
}

function wants(s, e) {
  if (e.kind === 'approval') return true;
  if (e.cp && (e.cp.isScam || e.cp.label)) return true;
  if (e.kind === 'call') return false;
  const min = s.minUsd ?? 100;
  if (min === 0) return true;
  return e.usd != null && e.usd >= min;
}

let txRunning = false;
export async function runTx(windowMs = 2 * 3600_000) {
  if (txRunning || !tg.token) return; txRunning = true;
  try {
    const watchers = new Map();
    for (const s of Object.values(state.subs)) if (s.type === 'tg' && s.tx !== false) for (const a of s.addresses) {
      if (!watchers.has(a.address)) watchers.set(a.address, []);
      watchers.get(a.address).push([s, a]);
    }
    const addrs = [...watchers.keys()].slice(0, TX_MAX_ADDRESSES);
    for (const addr of addrs) {
      const b = state.base[addr];
      if (!b) continue; // baseline first
      const chains = b.activeChains?.length ? b.activeChains : ['ethereum'];
      let evs; try { evs = isTonKey(addr) ? await tonActivity(addr) : await recentActivity(addr, chains); } catch { continue; }
      const act = state.act[addr] || (state.act[addr] = { seen: {}, ev: [] });
      const now = Date.now(), fresh = [];
      for (const st of evs.filter(e => e.__status).map(e => e.__status)) {
        const seen = new Set(act.seen[st.chain] || []);
        const items = evs.filter(e => !e.__status && e.chain === st.chain);
        if (!st.txOk && !st.trOk) continue;
        const seeded = Array.isArray(act.seen[st.chain]);
        for (const e of items) if (!seen.has(e.id)) {
          seen.add(e.id);
          if (seeded && (!e.ts || now - e.ts * (e.ts < 1e12 ? 1000 : 1) < windowMs)) fresh.push(e);
        }
        act.seen[st.chain] = [...seen].slice(-300);
      }
      for (const e of fresh) if (e.kind !== 'call') act.ev.push([now, e.dir, e.usd || 0]);
      act.ev = act.ev.filter(x => now - x[0] < 24 * 3600_000).slice(-500);
      if (fresh.length) {
        fresh.sort((x, y) => (x.ts || 0) - (y.ts || 0));
        for (const [s, w] of watchers.get(addr)) {
          const list = fresh.filter(e => wants(s, e));
          if (!list.length) continue;
          const name = w.label || short(addr);
          const lines = list.slice(0, 6).map(evLine);
          if (list.length > 6) lines.push(`…and ${list.length - 6} more`);
          const r = await tgSend(s.chatId, `<b>${escH(name)}</b>\n\n${lines.join('\n')}`, { reply_markup: { inline_keyboard: [[{ text: 'Open in scanner', url: `${SITE}/scanner.html?address=${linkAddr(addr)}` }]] } });
          if (!r.ok && r.error_code === 403) delete state.subs[`tg:${s.chatId}`];
        }
      }
      await save();
      await new Promise(res => setTimeout(res, 400));
    }
  } finally { txRunning = false; }
}

export async function runDaily(force = false) {
  if (!tg.token) return;
  const now = new Date();
  if (!force && !(now.getUTCHours() === 6)) return; // 06:00 UTC = 09:30 Tehran
  const day = now.toISOString().slice(0, 10);
  for (const s of Object.values(state.subs)) {
    if (s.type !== 'tg' || !s.daily || s.dailySent === day || !s.addresses.length) continue;
    s.dailySent = day;
    const lines = s.addresses.map(a => {
      const b = state.base[a.address]; const ev = state.act[a.address]?.ev || [];
      const inn = ev.filter(x => x[1] === 'in'), out = ev.filter(x => x[1] === 'out');
      const sum = l => l.reduce((t, x) => t + x[2], 0);
      return `• <b>${escH(a.label || short(a.address))}</b>: ${b ? `${escH(b.band)} (${b.score}/100)` : 'pending'}\n   24h: ${inn.length} in${sum(inn) ? ` (~${fmtUsd(sum(inn))})` : ''}, ${out.length} out${sum(out) ? ` (~${fmtUsd(sum(out))})` : ''}`;
    });
    await tgSend(s.chatId, `☀️ <b>Daily watchlist summary</b>\n\n${lines.join('\n')}\n\n/settings to change alerts`);
  }
  await save();
}

export const _state = () => state;


// ---------- join gate: Telegram channel (verified) + X follow (self-confirmed) ----------
async function loadGate() {
  try { tg.gate = JSON.parse(await readFile(path.join(DIR, 'gate.json'), 'utf8')); } catch { tg.gate = null; }
}
async function isMember(userId) {
  const g = tg.gate; if (!g?.channel) return true;
  const hit = tg.member.get(userId);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.ok;
  const r = await tgCall('getChatMember', { chat_id: g.channel, user_id: userId }).catch(() => null);
  if (!r?.ok) return true; // bot not admin / API issue: fail open so the bot keeps working
  const st = r.result.status;
  const ok = st === 'creator' || st === 'administrator' || st === 'member' || (st === 'restricted' && r.result.is_member);
  tg.member.set(userId, { ok, at: Date.now() }); if (tg.member.size > 20000) tg.member.clear();
  return ok;
}
async function gatePass(chatId, userId) {
  const g = tg.gate; if (!g) return true;
  if (!(await isMember(userId || chatId))) return false;
  if (g.x && !(state.gate?.[chatId]?.x)) return false;
  return true;
}
async function sendGate(chatId, note = '') {
  const g = tg.gate || {};
  const rows = [];
  if (g.channel) rows.push([{ text: '📢 Join our channel', url: `https://t.me/${String(g.channel).replace(/^@/, '')}` }]);
  if (g.x) rows.push([{ text: '𝕏 Follow us on X', url: `https://x.com/${String(g.x).replace(/^@/, '')}` }]);
  rows.push([{ text: '✅ Done, check me', callback_data: 'gate_check' }]);
  const steps = [g.channel && `1. Join ${escH(g.channel)} on Telegram`, g.x && `${g.channel ? 2 : 1}. Follow ${escH(g.x)} on X`].filter(Boolean).join('\n');
  return tgSend(chatId, `${note}🔒 <b>One step before you start</b>\n\nVantoris Alerts is free for our community:\n${steps}\n\nThen tap <b>Done, check me</b>.`, { reply_markup: { inline_keyboard: rows } });
}
async function handleCb(q) {
  const chatId = q.message?.chat?.id; if (!chatId || q.message.chat.type !== 'private') return;
  await tgCall('answerCallbackQuery', { callback_query_id: q.id }).catch(() => {});
  if (q.data !== 'gate_check') return;
  tg.member.delete(q.from.id);
  const member = await isMember(q.from.id);
  if (!member) return sendGate(chatId, `I can't see you in ${escH(tg.gate?.channel || 'the channel')} yet. Join it, then tap again.\n\n`);
  if (tg.gate?.x) { state.gate = state.gate || {}; state.gate[chatId] = { x: true, at: Date.now() }; await save(); }
  const pend = tg.pendingStart?.[chatId];
  if (pend) { delete tg.pendingStart[chatId]; return handleTg({ chat: q.message.chat, from: q.from, text: `/watch ${pend}` }); }
  return tgSend(chatId, `✅ You're in! Thanks for joining.\n\n${HELP}`);
}
