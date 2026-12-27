// TON (Gram) address scanning via TonAPI (keyless tier, ~1 request/second) and Toncenter v3 (keyless).
import { WEIGHTS, BANDS, DISCLAIMER } from './scanner.mjs';

const TONAPI = 'https://tonapi.io/v2';
const TONCENTER = 'https://toncenter.com/api/v3';
const SANCTIONED_EXCHANGES = /\b(nobitex|wallex|bitpin|ramzinex)\b/i; // OFAC entity designation, 2026-06-02

export const TON_WEIGHTS = {
  ton_scam_account: { points: 60, label: 'Address is tagged as scam by TonAPI' },
  cp_sanctioned_exchange: WEIGHTS.cp_sanctioned_exchange || { points: 30, label: 'Direct interaction with an exchange designated by OFAC (entity sanction)' },
  cp_scam: WEIGHTS.cp_scam,
  scam_tokens: WEIGHTS.scam_tokens,
  new_wallet: WEIGHTS.new_wallet,
};

// ---------------------------------------------------------------- address helpers
function crc16(buf) {
  let crc = 0;
  for (const b of buf) { crc ^= b << 8; for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff; }
  return crc;
}
function parseFriendly(s) {
  if (!/^[A-Za-z0-9_+/-]{48}$/.test(s)) return null;
  const b = Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
  if (b.length !== 36) return null;
  if (crc16(b.subarray(0, 34)) !== b.readUInt16BE(34)) return null;
  const tag = b[0] & 0x7f; if (tag !== 0x11 && tag !== 0x51) return null;
  const wc = b[1] === 0xff ? -1 : b[1];
  return { wc, hash: b.subarray(2, 34).toString('hex') };
}
export function isTonAddress(s) {
  s = String(s || '').trim();
  return /^-?[01]:[0-9a-fA-F]{64}$/.test(s) || !!parseFriendly(s);
}
export function toRaw(s) {
  if (/^-?[01]:[0-9a-fA-F]{64}$/.test(s)) return s.toLowerCase();
  const p = parseFriendly(s); return p ? `${p.wc}:${p.hash}` : null;
}
export function toFriendly(raw, bounceable = true) {
  const [wc, hash] = String(raw).split(':');
  if (!hash || hash.length !== 64) return raw;
  const b = Buffer.alloc(36);
  b[0] = bounceable ? 0x11 : 0x51; b[1] = Number(wc) === -1 ? 0xff : Number(wc);
  Buffer.from(hash, 'hex').copy(b, 2); b.writeUInt16BE(crc16(b.subarray(0, 34)), 34);
  return b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_');
}
const disp = a => a?.address ? toFriendly(a.address, !a.is_wallet) : null;

// ---------------------------------------------------------------- fetch with a polite global pace
let nextSlot = 0;
async function paced(url) {
  const now = Date.now(); const wait = Math.max(0, nextSlot - now); nextSlot = Math.max(now, nextSlot) + 1100;
  if (wait) await new Promise(r => setTimeout(r, wait));
  for (let i = 0; i < 2; i++) {
    const res = await fetch(url, { headers: { accept: 'application/json', 'user-agent': 'Vantoris-Scanner/1.0' }, signal: AbortSignal.timeout(15000) });
    if (res.status === 429 && i === 0) { await new Promise(r => setTimeout(r, 1500)); continue; }
    if (!res.ok) throw new Error(`${new URL(url).host} ${res.status}`);
    return res.json();
  }
  throw new Error('rate limited');
}
const cache = new Map();

export async function scanTon(input) {
  const raw = toRaw(input.trim()); if (!raw) throw new Error('bad TON address');
  const hit = cache.get(raw); if (hit && Date.now() - hit.at < 5 * 60_000) return hit.v;
  const started = Date.now(); const partial = []; const notes = [];
  const enc = encodeURIComponent(raw);
  const acc = await paced(`${TONAPI}/accounts/${enc}`);
  const [jet, ev, rate, first, nft] = await Promise.all([
    paced(`${TONAPI}/accounts/${enc}/jettons?currencies=usd`).catch(() => { partial.push('tokens'); return null; }),
    paced(`${TONAPI}/accounts/${enc}/events?limit=50`).catch(() => { partial.push('transactions'); return null; }),
    paced(`${TONAPI}/rates?tokens=ton&currencies=usd`).catch(() => null),
    paced(`${TONCENTER}/transactions?account=${enc}&limit=1&sort=asc`).catch(() => { partial.push('first activity'); return null; }),
    paced(`${TONAPI}/accounts/${enc}/nfts?limit=24&indirect_ownership=false`).catch(() => { partial.push('NFTs'); return null; }),
  ]);
  const tonUsd = rate?.rates?.TON?.prices?.USD ?? null;
  const tonAmt = Number(acc.balance || 0) / 1e9;
  const native = { amount: tonAmt, symbol: 'TON', usd: tonUsd != null ? round(tonAmt * tonUsd) : null };

  let scamTokens = 0;
  const tokens = (jet?.balances || []).map(b => {
    const j = b.jetton || {}; const amount = Number(b.balance || 0) / 10 ** Number(j.decimals ?? 9);
    const px = b.price?.prices?.USD; const usd = px ? round(amount * px) : null;
    let flagged = null;
    if (j.verification === 'blacklist') { flagged = 'scam'; scamTokens++; }
    else if (!usd && j.verification !== 'whitelist') flagged = 'unpriced, likely spam';
    return { address: toFriendly(j.address || ''), symbol: String(j.symbol || '?').slice(0, 24), name: String(j.name || '').slice(0, 60), amount, usd, flagged };
  }).filter(t => t.amount > 0).sort((a, b) => (b.usd || 0) - (a.usd || 0));

  const nfts = (nft?.nft_items || []).map(n => ({ collection: n.collection?.name || 'NFT', tokenId: n.index ?? n.address, flagged: n.trust === 'blacklist' }));

  // events → counterparties and recent transfers
  const cps = new Map(); const txs = [];
  const me = raw;
  const addCp = (a, ts, dir) => {
    if (!a?.address || a.address === me) return;
    const k = a.address; const e = cps.get(k) || { address: disp(a), name: a.name || null, isContract: a.is_wallet === false, isScam: !!a.is_scam, count: 0, last: 0, in: 0, out: 0 };
    e.count++; e[dir]++; e.last = Math.max(e.last, ts); cps.set(k, e);
  };
  for (const e of ev?.events || []) {
    const ts = Number(e.timestamp) * 1000;
    for (const a of e.actions || []) {
      const d = a[a.type]; if (!d || a.status !== 'ok') continue;
      let from = d.sender, to = d.recipient, value = null, symbol = 'TON';
      if (a.type === 'TonTransfer') value = Number(d.amount || 0) / 1e9;
      else if (a.type === 'JettonTransfer') { value = Number(d.amount || 0) / 10 ** Number(d.jetton?.decimals ?? 9); symbol = d.jetton?.symbol || '?'; }
      else if (a.type === 'NftItemTransfer') { symbol = 'NFT'; }
      else continue;
      const out = from?.address === me; const inn = to?.address === me; if (!out && !inn) continue;
      const cp = out ? to : from; if (!e.is_scam || out) addCp(cp, ts, out ? 'out' : 'in');
      txs.push({ hash: e.event_id, ts, direction: out ? 'out' : 'in', from: disp(from), to: disp(to), value, symbol, method: e.is_scam && !out ? 'spam transfer' : a.type.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase(), url: `https://tonviewer.com/transaction/${e.event_id}`, chain: 'TON' });
    }
  }
  const firstTs = first?.transactions?.[0]?.now ? first.transactions[0].now * 1000 : null;
  const lastTs = acc.last_activity ? acc.last_activity * 1000 : null;
  const active = acc.status !== 'nonexist' && (tonAmt > 0 || !!lastTs);

  // risk
  const factors = []; const W = TON_WEIGHTS;
  const add = (key, count, detail) => { const w = W[key]; factors.push({ key, label: w.label, points: Math.min(w.points * count, w.cap ?? w.points * count), detail }); };
  if (acc.is_scam) add('ton_scam_account', 1, acc.name ? `Name on TonAPI: ${acc.name}` : 'TonAPI scam flag');
  const all = [...cps.values()];
  const sx = all.filter(c => c.name && SANCTIONED_EXCHANGES.test(c.name));
  if (sx.length) add('cp_sanctioned_exchange', 1, sx.slice(0, 3).map(c => `${c.name} on TON`).join('; '));
  const scamCp = all.filter(c => c.isScam && c.out > 0);
  if (scamCp.length) add('cp_scam', scamCp.length, `Sent to ${scamCp.length} address(es) tagged scam by TonAPI`);
  if (scamTokens) add('scam_tokens', scamTokens, `${scamTokens} blacklisted jetton(s) held`);
  const ageDays = firstTs ? (Date.now() - firstTs) / 86_400_000 : null;
  if (ageDays != null && ageDays < 7) add('new_wallet', 1, `First seen ${ageDays.toFixed(1)} days ago.`);
  const score = Math.min(100, factors.reduce((s, f) => s + f.points, 0));
  const band = (BANDS.find(b => score <= b.max) || BANDS[BANDS.length - 1]).label;

  // deposit-address guess from named exchange counterparties
  const outTot = all.filter(c => !c.isContract || c.name).reduce((t, c) => t + c.out, 0);
  const named = all.filter(c => c.name && c.out).sort((a, b) => b.out - a.out)[0];
  const tags = [];
  if (acc.name) tags.push(acc.name);
  if (named && outTot && named.out / outTot >= 0.5 && /exchange|nobitex|wallex|bitpin|ramzinex|binance|okx|bybit|kucoin|htx|huobi|gate|mexc|bitget|crypto\.com|coinbase/i.test(named.name)) tags.push(`Likely ${named.name} deposit address`);
  if (Array.isArray(acc.interfaces) && acc.interfaces.length) tags.push(acc.interfaces[0].replace(/_/g, ' '));

  const usdTot = round((native.usd || 0) + tokens.reduce((s, t) => s + (t.usd || 0), 0)) ?? 0;
  const friendly = /^-?[01]:/.test(input) ? toFriendly(raw, !acc.is_wallet) : input.trim();
  const chain = {
    chain: 'ton', chainId: null, name: 'TON (Gram)', status: partial.length ? 'partial' : 'ok', error: null, limitedReason: null, partial,
    active, explorer: `https://tonviewer.com/${friendly}`, native, tokens: tokens.slice(0, 40), tokensMore: tokens.length > 40, tokenCount: tokens.length,
    nfts, nftCount: nfts.length, nftMore: nfts.length >= 24, txCount: null, firstActivity: firstTs, lastActivity: lastTs,
    isContract: acc.is_wallet === false, delegated7702: false, explorerTags: [], explorerScam: !!acc.is_scam, usd: usdTot,
  };
  const topCounterparties = all.sort((a, b) => b.count - a.count).slice(0, 12).map(c => ({
    address: c.address, name: c.name, chain: 'TON', interactions: c.count, in: c.in, out: c.out, last: c.last || null, isContract: c.isContract,
    flags: [c.name && SANCTIONED_EXCHANGES.test(c.name) && 'sanctioned exchange', c.isScam && 'scam-tagged'].filter(Boolean),
  }));
  const v = {
    address: friendly, network: 'ton', watchKey: raw, ens: null, scannedAt: new Date().toISOString(), tookMs: Date.now() - started,
    risk: { score, band, factors, disclaimer: DISCLAIMER },
    summary: { totalUsd: usdTot, activeChains: active ? 1 : 0, firstActivity: firstTs, firstActivityComplete: !!firstTs, lastActivity: lastTs, isContract: acc.is_wallet === false, delegated7702: false, explorerTags: tags.slice(0, 6) },
    goplus: { available: true, flags: [] }, sanctionsList: { entries: 0, fetchedAt: null, source: null },
    chains: [chain], approvals: [], topCounterparties,
    flaggedCounterparties: topCounterparties.filter(c => c.flags.length).map(c => ({ address: c.address, chain: 'TON', interactions: c.interactions, label: c.flags.join(', ') })),
    recentTransactions: txs.sort((a, b) => b.ts - a.ts).slice(0, 30),
    notes: [...notes, 'TON data from TonAPI and Toncenter (public, keyless). Counterparties and flows are based on the most recent 50 events; spam transfers sent to this wallet are not counted as its counterparties. Token approvals do not exist on TON.'],
    weights: TON_WEIGHTS, bands: BANDS,
  };
  cache.set(raw, { at: Date.now(), v }); if (cache.size > 500) cache.delete(cache.keys().next().value);
  return v;
}
function round(n) { return n == null || !isFinite(n) ? null : Math.round(n * 1e4) / 1e4; }

// Recent transfers for watchlist alerts, in the same shape as scanner.mjs recentActivity().
export async function tonActivity(input) {
  const raw = toRaw(String(input).trim()); if (!raw) return [];
  const enc = encodeURIComponent(raw);
  const ev = await paced(`${TONAPI}/accounts/${enc}/events?limit=25`);
  const jettons = new Set(); const out = [];
  for (const e of ev?.events || []) {
    if (e.in_progress) continue;
    let i = 0;
    for (const a of e.actions || []) {
      const d = a[a.type]; i++;
      if (!d || a.status !== 'ok' || (a.type !== 'TonTransfer' && a.type !== 'JettonTransfer')) continue;
      const isOut = d.sender?.address === raw, isIn = d.recipient?.address === raw;
      if (!isOut && !isIn) continue;
      if (e.is_scam && isIn) continue; // spam sent to the wallet
      const cpA = isOut ? d.recipient : d.sender;
      const jet = a.type === 'JettonTransfer' ? d.jetton : null;
      if (jet?.address) jettons.add(jet.address);
      if (jet && jet.verification === 'blacklist' && isIn) continue;
      out.push({
        id: `${e.event_id}:${i}`, ts: Number(e.timestamp), kind: 'transfer', dir: isOut ? 'out' : 'in',
        amount: jet ? Number(d.amount || 0) / 10 ** Number(jet.decimals ?? 9) : Number(d.amount || 0) / 1e9,
        symbol: jet ? (jet.symbol || '?') : 'TON', jetton: jet?.address || null, usd: null,
        chain: 'ton', chainName: 'TON',
        cp: cpA?.address ? { hash: disp(cpA), name: cpA.name || null, label: null, isScam: !!cpA.is_scam } : null,
        url: `https://tonviewer.com/transaction/${e.event_id}`,
      });
    }
  }
  try {
    const toks = ['ton', ...[...jettons].slice(0, 20)].join(',');
    const r = await paced(`${TONAPI}/rates?tokens=${encodeURIComponent(toks)}&currencies=usd`);
    const rates = r?.rates || {};
    const find = k => { const v = rates[k] || Object.entries(rates).find(([x]) => x.toLowerCase() === String(k).toLowerCase())?.[1]; return v?.prices?.USD ?? null; };
    for (const x of out) { const px = x.jetton ? find(x.jetton) : find('TON'); if (px) x.usd = Math.round(x.amount * px * 100) / 100; }
  } catch { /* amounts without USD */ }
  return [{ __status: { chain: 'ton', txOk: true, trOk: true } }, ...out];
}
