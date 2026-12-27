// Vantoris Wallet Scanner: keyless, public on-chain data only.
// Sources: Blockscout API v2 (per chain), public JSON-RPC, Routescan (Avalanche),
// GoPlus Security (address / token / approval), OFAC list mirror (0xB10C on GitHub).
// Output is a risk ESTIMATE. It is not an AML certification and never claims owner identity.
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises';
import path from 'node:path';

const UA = 'VantorisScanner/1.0 (+https://www.vantoris.xyz/scanner.html)';
const REQ_TIMEOUT_MS = 8_000;
const SCAN_DEADLINE_MS = 22_000;
const CACHE_TTL_MS = 5 * 60_000;
const CACHE_MAX = 500;
const LONG_TTL_MS = 24 * 3600_000;
const OFAC_REFRESH_MS = 24 * 3600_000;
const MAX_UINT_HALF = 2n ** 255n;

// ---------------------------------------------------------------- chains
// mode: 'full' = Blockscout v2 (balances, tokens, NFTs, txs); 'routescan' = Etherscan-compatible
// keyless API (native balance + recent txs + token transfers); 'rpc' = native balance only.
// Chains whose Blockscout sits behind a Cloudflare challenge for some server IPs keep an RPC fallback.
export const CHAINS = [
  { key: 'ethereum', id: 1, name: 'Ethereum', symbol: 'ETH', bs: 'https://eth.blockscout.com', rpc: 'https://ethereum-rpc.publicnode.com', gp: true },
  { key: 'base', id: 8453, name: 'Base', symbol: 'ETH', bs: 'https://base.blockscout.com', rpc: 'https://mainnet.base.org', gp: true },
  { key: 'arbitrum', id: 42161, name: 'Arbitrum One', symbol: 'ETH', bs: 'https://arbitrum.blockscout.com', rpc: 'https://arb1.arbitrum.io/rpc', gp: true },
  { key: 'optimism', id: 10, name: 'OP Mainnet', symbol: 'ETH', bs: 'https://explorer.optimism.io', rpc: 'https://mainnet.optimism.io', gp: true },
  { key: 'polygon', id: 137, name: 'Polygon PoS', symbol: 'POL', bs: 'https://polygon.blockscout.com', rpc: 'https://polygon-bor-rpc.publicnode.com', gp: true },
  { key: 'gnosis', id: 100, name: 'Gnosis', symbol: 'xDAI', bs: null, rpc: 'https://rpc.gnosischain.com', gp: true, note: 'gnosis.blockscout.com now redirects to gnosisscan.io; native balance via public RPC only.' },
  { key: 'zksync', id: 324, name: 'ZKsync Era', symbol: 'ETH', bs: 'https://zksync.blockscout.com', rpc: 'https://mainnet.era.zksync.io', gp: true },
  { key: 'scroll', id: 534352, name: 'Scroll', symbol: 'ETH', bs: 'https://scrollscan.com', rpc: 'https://rpc.scroll.io', gp: true },
  { key: 'celo', id: 42220, name: 'Celo', symbol: 'CELO', bs: 'https://celo.blockscout.com', rpc: 'https://forno.celo.org', gp: false },
  { key: 'unichain', id: 130, name: 'Unichain', symbol: 'ETH', bs: 'https://unichain.blockscout.com', rpc: null, gp: false },
  { key: 'soneium', id: 1868, name: 'Soneium', symbol: 'ETH', bs: 'https://soneium.blockscout.com', rpc: null, gp: false },
  { key: 'mode', id: 34443, name: 'Mode', symbol: 'ETH', bs: 'https://explorer.mode.network', rpc: null, gp: false },
  { key: 'lisk', id: 1135, name: 'Lisk', symbol: 'ETH', bs: 'https://blockscout.lisk.com', rpc: null, gp: false },
  { key: 'arbitrum-nova', id: 42170, name: 'Arbitrum Nova', symbol: 'ETH', bs: 'https://arbitrum-nova.blockscout.com', rpc: null, gp: false },
  { key: 'bnb', id: 56, name: 'BNB Chain', symbol: 'BNB', bs: null, rpc: 'https://bsc-dataseed.bnbchain.org', gp: true, note: 'No keyless explorer API; native balance via public RPC only.' },
  { key: 'avalanche', id: 43114, name: 'Avalanche C-Chain', symbol: 'AVAX', bs: null, routescan: true, rpc: 'https://api.avax.network/ext/bc/C/rpc', gp: true, note: 'Routescan keyless API: balance, recent transactions and token transfers; no token balances or NFTs.' },
];
const CHAIN_BY_KEY = new Map(CHAINS.map(c => [c.key, c]));
// Blockscout PRO API (free plan) as fallback when a public instance blocks us. Base/Polygon need a paid plan; BSC isn't on Blockscout.
let BS_PRO_KEY = null;
try { BS_PRO_KEY = (await readFile(process.env.BLOCKSCOUT_API_KEY_FILE || '/etc/vantoris/blockscout.key', 'utf8')).trim() || null; } catch {}
let MORALIS_KEY = null;
try { MORALIS_KEY = (await readFile(process.env.MORALIS_API_KEY_FILE || '/etc/vantoris/moralis.key', 'utf8')).trim() || null; } catch {}
const MORALIS_CHAIN = { 56: 'bsc', 8453: 'base', 137: 'polygon' };
let EX_LABELS = new Map(); // exchange hot wallets: address -> { entity, label, source, sanctioned? }
const exLabel = a => EX_LABELS.get(lc(a || '')) || null;
let ANKR_KEY = null;
try { ANKR_KEY = (await readFile(process.env.ANKR_API_KEY_FILE || '/etc/vantoris/ankr.key', 'utf8')).trim() || null; } catch {}
const ANKR_CHAIN = { 56: 'bsc', 8453: 'base', 137: 'polygon' };
const EXPLORER_WEB = { 56: 'https://bscscan.com', 8453: 'https://basescan.org', 137: 'https://polygonscan.com' };
const BS_PRO_FREE = new Set([1, 42161, 10, 100, 324, 534352, 42220, 130, 1868, 34443, 1135, 42170]);
const proChain = chain => (BS_PRO_KEY && BS_PRO_FREE.has(chain.id)) ? { ...chain, apiBase: `https://api.blockscout.com/${chain.id}`, bs: chain.bs || (chain.id === 100 ? 'https://gnosisscan.io' : null) } : null;

// Known mixer contracts: Tornado Cash pools/router/proxy (Ethereum list from the 2022 OFAC designation;
// the 0x8444…/0xd474…/0x330b…/0x1E34… pools are the native-coin pools on BNB, Polygon, Gnosis, Arbitrum, Optimism).
// Note: Treasury removed Tornado Cash from the SDN list in March 2025, so these count as "mixer", not "sanctioned".
const MIXERS = new Map(Object.entries({
  '0x12d66f87a04a9e220743712ce6d9bb1b5616b8fc': 'Tornado Cash 0.1 ETH',
  '0x47ce0c6ed5b0ce3d3a51fdb1c52dc66a7c3c2936': 'Tornado Cash 1 ETH',
  '0x910cbd523d972eb0a6f4cae4618ad62622b39dbf': 'Tornado Cash 10 ETH',
  '0xa160cdab225685da1d56aa342ad8841c3b53f291': 'Tornado Cash 100 ETH',
  '0xd4b88df4d29f5cedd6857912842cff3b20c8cfa3': 'Tornado Cash 100 DAI',
  '0xfd8610d20aa15b7b2e3be39b396a1bc3516c7144': 'Tornado Cash 1,000 DAI',
  '0x07687e702b410fa43f4cb4af7fa097918ffd2730': 'Tornado Cash 10,000 DAI',
  '0x23773e65ed146a459791799d01336db287f25334': 'Tornado Cash 100,000 DAI',
  '0x22aaa7720ddd5388a3c0a3333430953c68f1849b': 'Tornado Cash 5,000 cDAI',
  '0x03893a7c7463ae47d46bc7f091665f1893656003': 'Tornado Cash 50,000 cDAI',
  '0x2717c5e28cf931547b621a5dddb772ab6a35b701': 'Tornado Cash 500,000 cDAI',
  '0xd21be7248e0197ee08e0c20d4a96debdac3d20af': 'Tornado Cash 5,000,000 cDAI',
  '0xd96f2b1c14db8458374d9aca76e26c3d18364307': 'Tornado Cash 100 USDC',
  '0x4736dcf1b7a3d580672cce6e7c65cd5cc9cfba9d': 'Tornado Cash 1,000 USDC',
  '0x169ad27a470d064dede56a2d3ff727986b15d52b': 'Tornado Cash 100 USDT',
  '0x0836222f2b2b24a3f36f98668ed8f0b38d1a872f': 'Tornado Cash 1,000 USDT',
  '0x178169b423a011fff22b9e3f3abea13414ddd0f1': 'Tornado Cash 0.1 WBTC',
  '0x610b717796ad172b316836ac95a2ffad065ceab4': 'Tornado Cash 1 WBTC',
  '0xbb93e510bbcd0b7beb5a853875f9ec60275cf498': 'Tornado Cash 10 WBTC',
  '0xd90e2f925da726b50c4ed8d0fb90ad053324f31b': 'Tornado Cash Router',
  '0x722122df12d4e14e13ac3b6895a86e84145b6967': 'Tornado Cash Proxy',
  '0x905b63fff465b9ffbf41dea908ceb12478ec7601': 'Tornado Cash Proxy (old)',
  '0x84443cfd09a48af6ef360c6976c5392ac5023a1f': 'Tornado Cash native pool (L2/sidechain)',
  '0xd47438c816c9e7f2e2888e060936a499af9582b3': 'Tornado Cash native pool (L2/sidechain)',
  '0x330bdfade01ee9bf63c209ee33102dd334618e0a': 'Tornado Cash native pool (L2/sidechain)',
  '0x1e34a77868e19a6647b1f2f47b51ed72dede95dd': 'Tornado Cash native pool (L2/sidechain)',
}));

// ---------------------------------------------------------------- weights (shown to users)
export const WEIGHTS = {
  sanctioned: { points: 100, label: 'Address is on the OFAC sanctions list', critical: true },
  goplus_severe: { points: 35, cap: 70, label: 'GoPlus flag: theft, phishing, cybercrime, laundering or similar' },
  goplus_mixer: { points: 30, label: 'GoPlus flag: mixer usage' },
  goplus_malicious_contracts: { points: 30, label: 'GoPlus: created malicious contracts' },
  goplus_honeypot: { points: 20, label: 'GoPlus flag: linked to honeypot tokens' },
  goplus_doubt: { points: 15, label: 'GoPlus flag: blacklist doubt' },
  goplus_minor: { points: 10, cap: 20, label: 'GoPlus flag: fake token / fake interface / gas abuse' },
  is_mixer: { points: 60, label: 'Address is a known mixer contract' },
  cp_sanctioned: { points: 40, label: 'Recent direct interaction with a sanctioned address' },
  cp_mixer: { points: 25, label: 'Recent direct interaction with a mixer (Tornado Cash)' },
  cp_sanctioned_exchange: { points: 30, label: 'Direct interaction with an exchange designated by OFAC (entity sanction)' },
  cp_scam: { points: 5, cap: 15, label: 'Recent interaction with addresses tagged as scam by the explorer' },
  approval_risky: { points: 10, cap: 30, label: 'Open token approval to a flagged or unverified spender' },
  approval_unlimited: { points: 3, cap: 9, label: 'Open unlimited token approval' },
  scam_tokens: { points: 2, cap: 8, label: 'Holds tokens flagged as scam / honeypot (often unsolicited airdrops)' },
  pass_through: { points: 15, label: 'New wallet moving most of what it receives straight back out' },
  new_wallet: { points: 5, label: 'Wallet first active less than 7 days ago' },
};
export const BANDS = [
  { max: 24, label: 'Low' }, { max: 49, label: 'Medium' }, { max: 79, label: 'High' }, { max: 100, label: 'Critical' },
];
export const DISCLAIMER = 'Risk estimate from public on-chain data. Not a compliance (AML) certification and not a guarantee of how any exchange will treat this wallet.';

// ---------------------------------------------------------------- small utils
const sleep = ms => new Promise(r => setTimeout(r, ms));
const lc = s => String(s || '').toLowerCase();
export function isAddress(a) { return typeof a === 'string' && /^0x[0-9a-fA-F]{40}$/.test(a); }
function toNum(big, decimals) {
  try {
    const d = Number(decimals ?? 18);
    const b = BigInt(big);
    const s = b.toString().padStart(d + 1, '0');
    return Number(`${s.slice(0, s.length - d)}.${s.slice(s.length - d, s.length - d + 8) || '0'}`);
  } catch { return null; }
}
function parseTs(v) {
  if (v == null) return null;
  if (/^\d+$/.test(String(v))) return Number(v) * 1000;
  const t = Date.parse(v);
  return Number.isFinite(t) ? t : null;
}

// Per-host limiter: max concurrency + min spacing, one retry on 429.
const hostState = new Map();
async function hostSlot(host, conc = 3, gap = 120) {
  let st = hostState.get(host);
  if (!st) { st = { active: 0, last: 0, q: [] }; hostState.set(host, st); }
  while (st.active >= conc) await new Promise(r => st.q.push(r));
  st.active++;
  const wait = st.last + gap - Date.now();
  st.last = Math.max(Date.now(), st.last + gap);
  if (wait > 0) await sleep(wait);
  return () => { st.active--; const n = st.q.shift(); if (n) n(); };
}

async function getJson(url, { deadline, timeout = REQ_TIMEOUT_MS, init } = {}) {
  const host = new URL(url).host;
  for (let attempt = 0; attempt < 2; attempt++) {
    const left = deadline ? deadline - Date.now() : timeout;
    if (left < 500) throw new Error('deadline');
    const release = await hostSlot(host);
    let res;
    try {
      res = await fetch(url, {
        ...init,
        headers: { Accept: 'application/json', 'User-Agent': UA, ...(host === 'api.blockscout.com' && BS_PRO_KEY ? { Authorization: `Bearer ${BS_PRO_KEY}` } : {}), ...(host === 'deep-index.moralis.io' && MORALIS_KEY ? { 'X-API-Key': MORALIS_KEY } : {}), ...(init?.headers || {}) },
        signal: AbortSignal.timeout(Math.min(timeout, left)),
        redirect: 'follow',
      });
    } finally { release(); }
    if (res.status === 429 && attempt === 0) { await res.body?.cancel().catch(() => {}); await sleep(900); continue; }
    if (res.status === 404) { await res.body?.cancel().catch(() => {}); return { __notFound: true }; }
    const type = res.headers.get('content-type') || '';
    if (!res.ok || !type.includes('json')) {
      await res.body?.cancel().catch(() => {});
      const err = new Error(`HTTP ${res.status}`); err.status = res.status; throw err;
    }
    const text = await res.text();
    if (text.length > 4_000_000) throw new Error('too large');
    return JSON.parse(text);
  }
  throw new Error('rate limited');
}

async function rpc(url, method, params, deadline) {
  const r = await getJson(url, {
    deadline, timeout: 6000,
    init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) },
  });
  if (r.error) throw new Error(r.error.message || 'rpc error');
  return r.result;
}

// Small TTL cache
function makeCache(max) {
  const m = new Map();
  return {
    get(k) { const e = m.get(k); if (!e) return undefined; if (Date.now() > e.exp) { m.delete(k); return undefined; } return e.v; },
    set(k, v, ttl) { m.set(k, { v, exp: Date.now() + ttl }); if (m.size > max) m.delete(m.keys().next().value); },
  };
}
const scanCache = makeCache(CACHE_MAX);
const longCache = makeCache(5000);
const inflight = new Map();

// GoPlus free tier is ~30 calls/min: keep a global budget of 25/min, cache 24h.
const gpCalls = [];
function goplusBudget() {
  const now = Date.now();
  while (gpCalls.length && now - gpCalls[0] > 60_000) gpCalls.shift();
  if (gpCalls.length >= 25) return false;
  gpCalls.push(now); return true;
}
async function goplus(pathq, deadline) {
  const key = `gp:${pathq}`;
  const hit = longCache.get(key);
  if (hit !== undefined) return hit;
  if (!goplusBudget()) throw new Error('goplus budget');
  const r = await getJson(`https://api.gopluslabs.io${pathq}`, { deadline });
  if (r.code !== 1 && r.code !== 2) throw new Error(r.message || 'goplus error');
  longCache.set(key, r.result, LONG_TTL_MS);
  return r.result;
}

// ---------------------------------------------------------------- OFAC list
let ofac = { set: new Set(), fetchedAt: 0, source: null, count: 0 };
const OFAC_LISTS = ['ETH', 'USDT', 'USDC', 'ARB', 'BSC'].map(t =>
  `https://raw.githubusercontent.com/0xB10C/ofac-sanctioned-digital-currency-addresses/lists/sanctioned_addresses_${t}.txt`);
let dataDir = null;

export async function initScanner(dir) {
  try { const lj = JSON.parse(await readFile(path.join(path.dirname(new URL(import.meta.url).pathname), 'exchange-labels.json'), 'utf8')); EX_LABELS = new Map(Object.entries(lj.addresses || {})); } catch {}
  dataDir = dir;
  await mkdir(dataDir, { recursive: true }).catch(() => {});
  try {
    const saved = JSON.parse(await readFile(path.join(dataDir, 'ofac-evm.json'), 'utf8'));
    ofac = { set: new Set(saved.addresses), fetchedAt: saved.fetchedAt, source: saved.source, count: saved.addresses.length };
  } catch { /* first run */ }
  if (Date.now() - ofac.fetchedAt > OFAC_REFRESH_MS) refreshOfac().catch(() => {});
  setInterval(() => refreshOfac().catch(() => {}), 6 * 3600_000).unref();
}
export async function refreshOfac() {
  if (Date.now() - ofac.fetchedAt < OFAC_REFRESH_MS && ofac.count) return ofac;
  const all = new Set();
  for (const url of OFAC_LISTS) {
    const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15_000) });
    if (!res.ok) throw new Error(`ofac ${res.status}`);
    for (const line of (await res.text()).split(/\r?\n/)) {
      const a = line.trim();
      if (isAddress(a)) all.add(a.toLowerCase());
    }
  }
  if (all.size < 20) throw new Error('ofac list suspiciously small');
  const payload = { fetchedAt: Date.now(), source: 'github.com/0xB10C/ofac-sanctioned-digital-currency-addresses (mirror of the US Treasury SDN list)', addresses: [...all] };
  if (dataDir) {
    const tmp = path.join(dataDir, 'ofac-evm.json.tmp');
    await writeFile(tmp, JSON.stringify(payload));
    await rename(tmp, path.join(dataDir, 'ofac-evm.json'));
  }
  ofac = { set: all, fetchedAt: payload.fetchedAt, source: payload.source, count: all.size };
  return ofac;
}

// ---------------------------------------------------------------- keyless prices (DefiLlama) + well-known token balances via RPC
const NATIVE_CG = { ETH: 'ethereum', BNB: 'binancecoin', POL: 'polygon-ecosystem-token', xDAI: 'xdai', AVAX: 'avalanche-2', CELO: 'celo' };
const LLAMA_CHAIN = { ethereum: 'ethereum', bnb: 'bsc', base: 'base', arbitrum: 'arbitrum', polygon: 'polygon', optimism: 'optimism', gnosis: 'xdai', avalanche: 'avax' };
// Major tokens checked with balanceOf when the chain has no keyless explorer (RPC fallback).
const KNOWN_TOKENS = {
  bnb: [
    ['0x55d398326f99059fF775485246999027B3197955', 'USDT', 'Tether USD (BSC-USD)', 18],
    ['0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d', 'USDC', 'USD Coin', 18],
    ['0xe9e7CEA3DedcA5984780Bafc599bD69ADd087D56', 'BUSD', 'Binance USD', 18],
    ['0xc5f0f7b66764F6ec8C8Dff7BA683102295E16409', 'FDUSD', 'First Digital USD', 18],
    ['0x2170Ed0880ac9A755fd29B2688956BD959F933F8', 'ETH', 'Binance-Peg Ethereum', 18],
    ['0x7130d2A12B9BCbFAe4f2634d864A1Ee1Ce3Ead9c', 'BTCB', 'Binance-Peg BTC', 18],
    ['0xbb4CdB9CBd36B01bD1cBaEBF2De08d9173bc095c', 'WBNB', 'Wrapped BNB', 18],
    ['0x0E09FaBB73Bd3Ade0a17ECC321fD13a19e81cE82', 'CAKE', 'PancakeSwap', 18],
  ],
  base: [
    ['0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', 'USDC', 'USD Coin', 6],
    ['0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA', 'USDbC', 'Bridged USDC', 6],
    ['0x4200000000000000000000000000000000000006', 'WETH', 'Wrapped Ether', 18],
    ['0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', 'cbBTC', 'Coinbase Wrapped BTC', 8],
  ],
  arbitrum: [
    ['0xaf88d065e77c8cC2239327C5EDb3A432268e5831', 'USDC', 'USD Coin', 6],
    ['0xFF970A61A04b1cA14834A43f5dE4533eBDDB5CC8', 'USDC.e', 'Bridged USDC', 6],
    ['0xFd086bC7CD5C481DCC9C85ebE478A1C0b69FCbb9', 'USDT', 'Tether USD', 6],
    ['0x82aF49447D8a07e3bd95BD0d56f35241523fBab1', 'WETH', 'Wrapped Ether', 18],
    ['0x912CE59144191C1204E64559FE8253a0e49E6548', 'ARB', 'Arbitrum', 18],
  ],
  polygon: [
    ['0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359', 'USDC', 'USD Coin', 6],
    ['0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174', 'USDC.e', 'Bridged USDC', 6],
    ['0xc2132D05D31c914a87C6611C10748AEb04B58e8F', 'USDT', 'Tether USD', 6],
    ['0x7ceB23fD6bC0adD59E62ac25578270cFf1b9f619', 'WETH', 'Wrapped Ether', 18],
    ['0x0d500B1d8E8eF31E21C99d1Db9A6444d3ADf1270', 'WPOL', 'Wrapped POL', 18],
  ],
};
const priceCache = new Map();
async function llamaPrices(keys, deadline) {
  const now = Date.now(); const out = {}; const need = [];
  for (const k of keys) { const h = priceCache.get(k); if (h && now - h.at < 5 * 60_000) out[k] = h.p; else need.push(k); }
  for (let i = 0; i < need.length; i += 60) {
    const part = need.slice(i, i + 60);
    try {
      const j = await getJson(`https://coins.llama.fi/prices/current/${part.map(encodeURIComponent).join(',')}`, { deadline });
      for (const k of part) { const p = Number(j?.coins?.[k]?.price) || null; priceCache.set(k, { at: now, p }); out[k] = p; }
    } catch {}
  }
  return out;
}
function roundUsd(v) { if (v == null || !Number.isFinite(v)) return null; return v >= 1 ? +v.toFixed(2) : +v.toPrecision(3); }
async function knownTokenBalances(chain, addr, deadline) {
  const list = KNOWN_TOKENS[chain.key]; if (!list || !chain.rpc) return null;
  const data = '0x70a08231' + addr.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const res = await Promise.allSettled(list.map(t => rpc(chain.rpc, 'eth_call', [{ to: t[0], data }, 'latest'], deadline)));
  const toks = [];
  res.forEach((r, i) => {
    if (r.status !== 'fulfilled' || !r.value || r.value === '0x') return;
    let v; try { v = BigInt(r.value); } catch { return; }
    if (v === 0n) return;
    const [address, symbol, name, dec] = list[i];
    const amount = toNum(v.toString(), dec);
    if (!amount) return; // dust below display precision
    toks.push({ address, symbol, name, amount, priceUsd: null, usd: null, flagged: null });
  });
  return toks;
}

// ---------------------------------------------------------------- per-chain collectors
function party(p) {
  if (!p) return null;
  if (typeof p === 'string') return { hash: p, name: null, isContract: null, isScam: false };
  return { hash: p.hash, name: p.name || p.ens_domain_name || null, isContract: p.is_contract ?? null, isScam: !!p.is_scam || p.reputation === 'scam', verified: !!p.is_verified };
}

async function scanBlockscout(chain, addr, deadline, out) {
  const api = chain.apiBase || chain.bs;
  const base = `${api}/api/v2/addresses/${addr}`;
  const info = await getJson(base, { deadline });
  if (info.__notFound) { out.status = 'ok'; out.active = false; return; }
  const rate = Number(info.exchange_rate) || null;
  out.native = { symbol: chain.symbol, amount: toNum(info.coin_balance || '0', 18), usd: null };
  if (rate && out.native.amount != null) out.native.usd = roundUsd(out.native.amount * rate);
  out.ens = info.ens_domain_name || null;
  out.isContract = !!info.is_contract && info.proxy_type !== 'eip7702';
  out.delegated7702 = info.proxy_type === 'eip7702';
  out.explorerTags = [...(info.public_tags || []).map(t => t.display_name || t.label), ...((info.metadata?.tags || []).map(t => t.name))].filter(Boolean).slice(0, 6);
  out.explorerScam = !!info.is_scam || info.reputation === 'scam';
  const touched = info.has_tokens || info.has_token_transfers || (info.coin_balance && info.coin_balance !== '0') || info.has_logs;
  out.active = !!touched;
  out.explorer = `${chain.bs}/address/${addr}`;
  if (!touched) {
    // may still have plain txs; counters is cheap
  }
  const tasks = {
    counters: getJson(`${base}/counters`, { deadline }),
    tokens: getJson(`${base}/tokens?type=ERC-20`, { deadline }),
    txs: getJson(`${base}/transactions`, { deadline }),
    transfers: getJson(`${base}/token-transfers?type=ERC-20,ERC-721,ERC-1155`, { deadline }),
    nft: getJson(`${base}/nft?type=ERC-721,ERC-1155`, { deadline }),
    first: getJson(`${api}/api?module=account&action=txlist&address=${addr}&sort=asc&page=1&offset=1`, { deadline }),
  };
  const keys = Object.keys(tasks);
  const settled = await Promise.allSettled(Object.values(tasks));
  const r = {}; keys.forEach((k, i) => { r[k] = settled[i]; });
  const partial = [];

  if (r.counters.status === 'fulfilled' && !r.counters.value.__notFound) {
    out.txCount = Number(r.counters.value.transactions_count) || 0;
    out.transferCount = Number(r.counters.value.token_transfers_count) || 0;
    if (out.txCount > 0) out.active = true;
  } else partial.push('counters');

  if (r.tokens.status === 'fulfilled') {
    const items = r.tokens.value.items || [];
    out.tokens = items.map(it => {
      const t = it.token || {};
      const amount = toNum(it.value, t.decimals ?? 18);
      const price = Number(t.exchange_rate) || null;
      const flagged = t.reputation && t.reputation !== 'ok';
      return {
        address: t.address_hash, symbol: (t.symbol || '?').slice(0, 24), name: (t.name || '').slice(0, 60),
        amount, priceUsd: price, usd: price && amount != null && !flagged ? +(amount * price).toFixed(2) : null,
        flagged: flagged ? 'explorer: scam/unverified reputation' : null,
      };
    }).sort((a, b) => (b.usd || 0) - (a.usd || 0));
    out.tokensMore = !!r.tokens.value.next_page_params;
  } else partial.push('tokens');

  const cps = new Map();
  const addCp = (p, when, dir) => {
    const q = party(p); if (!q?.hash) return;
    if (lc(q.hash) === lc(addr) || /^0x0{40}$/i.test(q.hash)) return;
    const k = lc(q.hash);
    const e = cps.get(k) || { address: q.hash, name: q.name, isContract: q.isContract, isScam: q.isScam, count: 0, last: 0, in: 0, out: 0 };
    e.count++; e.last = Math.max(e.last, when || 0); e[dir]++;
    if (q.isScam) e.isScam = true;
    cps.set(k, e);
  };

  let inUsd = 0, outUsd = 0;
  if (r.txs.status === 'fulfilled') {
    const items = r.txs.value.items || [];
    out.txs = items.slice(0, 25).map(t => {
      const ts = parseTs(t.timestamp);
      const outgoing = lc(t.from?.hash) === lc(addr);
      const val = toNum(t.value || '0', 18);
      return {
        hash: t.hash, ts, method: t.method || (t.transaction_types || [])[0] || null,
        direction: outgoing ? 'out' : 'in', from: t.from?.hash, to: t.to?.hash || t.created_contract?.hash || null,
        value: val, symbol: chain.symbol, status: t.status || t.result,
        url: `${chain.bs}/tx/${t.hash}`,
      };
    });
    for (const t of items) {
      const ts = parseTs(t.timestamp);
      const outgoing = lc(t.from?.hash) === lc(addr);
      addCp(outgoing ? t.to : t.from, ts, outgoing ? 'out' : 'in');
      const usd = (toNum(t.value || '0', 18) || 0) * (Number(t.exchange_rate) || rate || 0);
      if (outgoing) outUsd += usd; else inUsd += usd;
      if (ts) { out.lastActivity = Math.max(out.lastActivity || 0, ts); }
    }
    out.approvalCandidates = items.filter(t => /^(approve|increaseAllowance|setApprovalForAll)$/i.test(t.method || '') && lc(t.from?.hash) === lc(addr) && t.status !== 'error' && !/error|fail|revert/i.test(String(t.result || '')))
      .map(t => ({ token: t.to?.hash, tokenName: t.to?.name || null, method: t.method, params: t.decoded_input?.parameters || [], ts: parseTs(t.timestamp), hash: t.hash, raw: t.raw_input }));
  } else partial.push('transactions');

  if (r.transfers.status === 'fulfilled') {
    const items = r.transfers.value.items || [];
    for (const t of items) {
      const ts = parseTs(t.timestamp);
      const outgoing = lc(t.from?.hash) === lc(addr);
      addCp(outgoing ? t.to : t.from, ts, outgoing ? 'out' : 'in');
      if (ts) out.lastActivity = Math.max(out.lastActivity || 0, ts);
      const tok = t.token || {};
      const price = Number(tok.exchange_rate) || 0;
      if (price && tok.reputation === 'ok' && t.total?.value && tok.type === 'ERC-20') {
        const usd = (toNum(t.total.value, t.total.decimals ?? tok.decimals ?? 18) || 0) * price;
        if (outgoing) outUsd += usd; else inUsd += usd;
      }
    }
  } else partial.push('token transfers');
  out.flowUsd = { in: Math.round(inUsd), out: Math.round(outUsd) };

  if (r.nft.status === 'fulfilled') {
    const items = r.nft.value.items || [];
    out.nfts = items.slice(0, 24).map(n => ({
      collection: (n.token?.name || n.token?.symbol || 'Unknown').slice(0, 60), contract: n.token?.address_hash,
      tokenId: String(n.id ?? '').slice(0, 30), type: n.token_type || n.token?.type, flagged: n.token?.reputation && n.token.reputation !== 'ok',
    }));
    out.nftCount = items.length; out.nftMore = !!r.nft.value.next_page_params;
  } else partial.push('NFTs');

  if (r.first.status === 'fulfilled' && Array.isArray(r.first.value.result) && r.first.value.result[0]) {
    out.firstActivity = parseTs(r.first.value.result[0].timeStamp);
  } else if (out.txCount && out.txCount <= 50 && out.txs?.length) {
    out.firstActivity = Math.min(...out.txs.map(t => t.ts).filter(Boolean));
  }
  if (!out.firstActivity && out.active) partial.push('first activity');
  out.counterparties = [...cps.values()];
  out.partial = partial;
  out.status = partial.length ? 'partial' : 'ok';
}

async function scanRoutescan(chain, addr, deadline, out) {
  const base = `https://api.routescan.io/v2/network/mainnet/evm/${chain.id}/etherscan/api?module=account&address=${addr}`;
  const [bal, txl, tok, first] = await Promise.allSettled([
    getJson(`${base}&action=balance`, { deadline }),
    getJson(`${base}&action=txlist&page=1&offset=50&sort=desc`, { deadline }),
    getJson(`${base}&action=tokentx&page=1&offset=50&sort=desc`, { deadline }),
    getJson(`${base}&action=txlist&page=1&offset=1&sort=asc`, { deadline }),
  ]);
  const partial = [];
  if (bal.status === 'fulfilled' && bal.value.status === '1') out.native = { symbol: chain.symbol, amount: toNum(bal.value.result, 18), usd: null };
  else partial.push('balance');
  const cps = new Map();
  const addCp = (h, ts, dir) => {
    if (!h || lc(h) === lc(addr) || /^0x0{40}$/i.test(h)) return;
    const e = cps.get(lc(h)) || { address: h, name: null, isContract: null, isScam: false, count: 0, last: 0, in: 0, out: 0 };
    e.count++; e.last = Math.max(e.last, ts || 0); e[dir]++; cps.set(lc(h), e);
  };
  if (txl.status === 'fulfilled' && Array.isArray(txl.value.result)) {
    const items = txl.value.result;
    out.txs = items.slice(0, 25).map(t => ({
      hash: t.hash, ts: parseTs(t.timeStamp), method: t.functionName ? t.functionName.split('(')[0] : null,
      direction: lc(t.from) === lc(addr) ? 'out' : 'in', from: t.from, to: t.to || t.contractAddress,
      value: toNum(t.value, 18), symbol: chain.symbol, status: t.isError === '1' ? 'error' : 'ok', url: `https://snowtrace.io/tx/${t.hash}`,
    }));
    for (const t of items) { const o = lc(t.from) === lc(addr); addCp(o ? t.to : t.from, parseTs(t.timeStamp), o ? 'out' : 'in'); out.lastActivity = Math.max(out.lastActivity || 0, parseTs(t.timeStamp) || 0); }
    out.txCount = items.length >= 50 ? null : items.length;
  } else partial.push('transactions');
  if (tok.status === 'fulfilled' && Array.isArray(tok.value.result)) {
    for (const t of tok.value.result) { const o = lc(t.from) === lc(addr); addCp(o ? t.to : t.from, parseTs(t.timeStamp), o ? 'out' : 'in'); out.lastActivity = Math.max(out.lastActivity || 0, parseTs(t.timeStamp) || 0); }
  } else partial.push('token transfers');
  if (first.status === 'fulfilled' && Array.isArray(first.value.result) && first.value.result[0]) out.firstActivity = parseTs(first.value.result[0].timeStamp);
  out.counterparties = [...cps.values()];
  out.active = !!(out.native?.amount || out.txs?.length || out.counterparties.length);
  out.explorer = `https://snowtrace.io/address/${addr}`;
  out.partial = [...partial, 'token balances', 'NFTs'];
  out.status = 'limited';
}

async function scanMoralis(chain, addr, deadline, out) {
  const mc = MORALIS_CHAIN[chain.id];
  const B = 'https://deep-index.moralis.io/api/v2.2';
  const web = EXPLORER_WEB[chain.id];
  const [tok, txl, trf] = await Promise.allSettled([
    getJson(`${B}/wallets/${addr}/tokens?chain=${mc}&exclude_spam=false`, { deadline }),
    getJson(`${B}/${addr}?chain=${mc}&limit=50&order=DESC`, { deadline }),
    getJson(`${B}/${addr}/erc20/transfers?chain=${mc}&limit=50&order=DESC`, { deadline }),
  ]);
  if (tok.status !== 'fulfilled' && txl.status !== 'fulfilled') throw new Error(tok.reason?.message || 'moralis unavailable');
  const partial = [];
  out.tokens = [];
  if (tok.status === 'fulfilled') {
    for (const t of tok.value.result || []) {
      const amount = Number(t.balance_formatted);
      if (t.native_token) { out.native = { symbol: chain.symbol, amount: Number.isFinite(amount) ? amount : 0, usd: t.usd_value != null ? roundUsd(Number(t.usd_value)) : null }; continue; }
      if (!amount) continue;
      const flagged = t.possible_spam ? 'Moralis: possible spam' : null;
      const price = Number(t.usd_price) || null;
      out.tokens.push({ address: t.token_address, symbol: (t.symbol || '?').slice(0, 24), name: (t.name || '').slice(0, 60), amount,
        priceUsd: flagged ? null : price, usd: !flagged && price ? roundUsd(amount * price) : null, flagged });
    }
    out.tokens.sort((a, b) => (b.usd || 0) - (a.usd || 0));
  } else partial.push('tokens');
  if (!out.native) {
    try { const hex = await rpc(chain.rpc, 'eth_getBalance', [addr, 'latest'], deadline); out.native = { symbol: chain.symbol, amount: toNum(BigInt(hex).toString(), 18), usd: null }; } catch { partial.push('balance'); }
  }
  const cps = new Map();
  const addCp = (h, ts, dir, label) => {
    if (!h || lc(h) === lc(addr) || /^0x0{40}$/i.test(h)) return;
    const e = cps.get(lc(h)) || { address: h, name: label || null, isContract: null, isScam: false, count: 0, last: 0, in: 0, out: 0 };
    e.count++; e.last = Math.max(e.last, ts || 0); e[dir]++; if (label && !e.name) e.name = label; cps.set(lc(h), e);
  };
  if (txl.status === 'fulfilled') {
    const items = txl.value.result || [];
    out.txs = items.slice(0, 25).map(t => ({
      hash: t.hash, ts: parseTs(t.block_timestamp), method: null,
      direction: lc(t.from_address) === lc(addr) ? 'out' : 'in', from: t.from_address, to: t.to_address,
      value: toNum(t.value || '0', 18), symbol: chain.symbol, status: t.receipt_status === '0' ? 'error' : 'ok', url: `${web}/tx/${t.hash}`,
    }));
    for (const t of items) {
      const o = lc(t.from_address) === lc(addr); const ts = parseTs(t.block_timestamp);
      addCp(o ? t.to_address : t.from_address, ts, o ? 'out' : 'in', o ? t.to_address_label : t.from_address_label);
      out.lastActivity = Math.max(out.lastActivity || 0, ts || 0);
    }
    out.txCount = items.length >= 50 ? null : items.length;
  } else partial.push('transactions');
  if (trf.status === 'fulfilled') {
    for (const t of trf.value.result || []) {
      if (t.possible_spam) continue;
      const o = lc(t.from_address) === lc(addr); const ts = parseTs(t.block_timestamp);
      addCp(o ? t.to_address : t.from_address, ts, o ? 'out' : 'in', o ? t.to_address_label : t.from_address_label);
      out.lastActivity = Math.max(out.lastActivity || 0, ts || 0);
    }
  } else partial.push('token transfers');
  out.counterparties = [...cps.values()];
  out.active = !!(out.native?.amount || out.tokens.length || out.txs?.length || out.counterparties.length);
  out.explorer = `${web}/address/${addr}`;
  out.partial = [...partial, 'NFTs'];
  out.status = partial.length ? 'partial' : 'ok';
  out.via = 'moralis';
}

// ---------------------------------------------------------------- Ankr Advanced API (Freemium key): BSC/Base/Polygon balances, txs, token transfers
// One batched set of 3 calls per address covers all three chains (Freemium limit is 30 req/min).
const ankrMemo = new Map();
async function ankrCall(method, params, deadline) {
  const r = await getJson(`https://rpc.ankr.com/multichain/${ANKR_KEY}`, {
    deadline, timeout: 12000,
    init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) },
  });
  if (r.error) throw new Error(r.error.message || 'ankr error');
  return r.result;
}
function ankrBatch(addr, deadline) {
  const k = lc(addr); const hit = ankrMemo.get(k);
  if (hit && Date.now() - hit.t < 60_000) return hit.p;
  const bc = Object.values(ANKR_CHAIN);
  const p = Promise.allSettled([
    ankrCall('ankr_getAccountBalance', { blockchain: bc, walletAddress: addr, onlyWhitelisted: false, pageSize: 500 }, deadline),
    ankrCall('ankr_getTransactionsByAddress', { blockchain: bc, address: addr, pageSize: 200, descOrder: true }, deadline),
    ankrCall('ankr_getTokenTransfers', { blockchain: bc, address: addr, pageSize: 200, descOrder: true }, deadline),
  ]);
  ankrMemo.set(k, { t: Date.now(), p });
  if (ankrMemo.size > 200) ankrMemo.delete(ankrMemo.keys().next().value);
  return p;
}
async function scanAnkr(chain, addr, deadline, out) {
  const ac = ANKR_CHAIN[chain.id];
  const web = EXPLORER_WEB[chain.id];
  const [bal, txl, trf] = await ankrBatch(addr, deadline);
  if (bal.status !== 'fulfilled' && txl.status !== 'fulfilled') throw new Error(bal.reason?.message || 'ankr unavailable');
  const partial = [];
  out.tokens = [];
  if (bal.status === 'fulfilled') {
    for (const a of (bal.value.assets || []).filter(a => a.blockchain === ac)) {
      const amount = Number(a.balance);
      const price = Number(a.tokenPrice) || null;
      if (a.tokenType === 'NATIVE') { out.native = { symbol: chain.symbol, amount: Number.isFinite(amount) ? amount : 0, usd: price ? roundUsd(amount * price) : null }; continue; }
      if (!amount) continue;
      // Ankr prices only listed tokens; unpriced ones are almost always unsolicited airdrop spam.
      const spam = !price;
      out.tokens.push({ address: a.contractAddress, symbol: (a.tokenSymbol || '?').slice(0, 24), name: (a.tokenName || '').slice(0, 60), amount,
        priceUsd: price, usd: price ? roundUsd(Number(a.balanceUsd) || amount * price) : null,
        flagged: spam ? 'Unlisted token (likely spam airdrop)' : null, spamUnverified: spam || undefined });
    }
    out.tokens.sort((a, b) => (b.usd || 0) - (a.usd || 0) || (a.flagged ? 1 : 0) - (b.flagged ? 1 : 0));
  } else partial.push('tokens');
  if (!out.native) {
    try { const hex = await rpc(chain.rpc, 'eth_getBalance', [addr, 'latest'], deadline); out.native = { symbol: chain.symbol, amount: toNum(BigInt(hex).toString(), 18), usd: null }; } catch { partial.push('balance'); }
  }
  const cps = new Map();
  const addCp = (h, ts, dir) => {
    if (!h || lc(h) === lc(addr) || /^0x0{40}$/i.test(h)) return;
    const e = cps.get(lc(h)) || { address: h, name: null, isContract: null, isScam: false, count: 0, last: 0, in: 0, out: 0 };
    e.count++; e.last = Math.max(e.last, ts || 0); e[dir]++; cps.set(lc(h), e);
  };
  if (txl.status === 'fulfilled') {
    const items = (txl.value.transactions || []).filter(t => t.blockchain === ac);
    out.txs = items.slice(0, 25).map(t => ({
      hash: t.hash, ts: parseTs(Number(t.timestamp)), method: t.input && t.input.length >= 10 ? (t.input.startsWith('0xa9059cbb') ? 'transfer' : t.input.startsWith('0x095ea7b3') ? 'approve' : t.input.slice(0, 10)) : null,
      direction: lc(t.from) === lc(addr) ? 'out' : 'in', from: t.from, to: t.to,
      value: toNum(BigInt(t.value || '0x0').toString(), 18), symbol: chain.symbol, status: t.status === '0x0' ? 'error' : 'ok', url: `${web}/tx/${t.hash}`,
    }));
    for (const t of items) {
      const o = lc(t.from) === lc(addr); const ts = parseTs(Number(t.timestamp));
      // token transfer() calls: the real counterparty is the recipient, taken from the token-transfer list below
      if (!/^0xa9059cbb/i.test(t.input || '')) addCp(o ? t.to : t.from, ts, o ? 'out' : 'in');
      out.lastActivity = Math.max(out.lastActivity || 0, ts || 0);
    }
    const more = !!txl.value.nextPageToken;
    out.txCount = more ? null : items.length;
    if (!more && items.length) out.firstActivity = Math.min(...items.map(t => parseTs(Number(t.timestamp))).filter(Boolean));
    out.approvalCandidates = items.filter(t => lc(t.from) === lc(addr) && t.status !== '0x0' && /^0x095ea7b3/i.test(t.input || ''))
      .map(t => ({ token: t.to, tokenName: null, method: 'approve', params: [], ts: parseTs(Number(t.timestamp)), hash: t.hash, raw: t.input }));
  } else partial.push('transactions');
  if (trf.status === 'fulfilled') {
    for (const t of (trf.value.transfers || []).filter(t => t.blockchain === ac)) {
      if (!Number(t.tokenPrice)) continue; // skip unlisted/spam token transfers for counterparties
      const o = lc(t.fromAddress) === lc(addr); const ts = parseTs(Number(t.timestamp));
      addCp(o ? t.toAddress : t.fromAddress, ts, o ? 'out' : 'in');
      out.lastActivity = Math.max(out.lastActivity || 0, ts || 0);
    }
  } else partial.push('token transfers');
  out.counterparties = [...cps.values()];
  out.active = !!(out.native?.amount || out.tokens.length || out.txs?.length || out.counterparties.length);
  out.explorer = `${web}/address/${addr}`;
  out.partial = [...partial, 'NFTs'];
  out.status = partial.length ? 'partial' : 'ok';
  out.via = 'ankr';
}

async function scanRpcOnly(chain, addr, deadline, out, reason) {
  const hex = await rpc(chain.rpc, 'eth_getBalance', [addr, 'latest'], deadline);
  out.native = { symbol: chain.symbol, amount: toNum(BigInt(hex).toString(), 18), usd: null };
  const nonce = await rpc(chain.rpc, 'eth_getTransactionCount', [addr, 'latest'], deadline).catch(() => null);
  if (nonce != null) out.sentTxCount = Number(BigInt(nonce));
  const known = await knownTokenBalances(chain, addr, deadline).catch(() => null);
  if (known) out.tokens = known;
  out.active = !!(out.native.amount || out.sentTxCount || known?.length);
  out.partial = known ? ['other tokens', 'NFTs', 'transactions', 'counterparties'] : ['tokens', 'NFTs', 'transactions', 'counterparties'];
  out.status = 'limited';
  out.limitedReason = known ? `${reason} Major tokens checked on-chain.` : reason;
}

async function scanChain(chain, addr, deadline) {
  const out = { chain: chain.key, chainId: chain.id, name: chain.name, symbol: chain.symbol, status: 'error' };
  try {
    if (chain.bs) {
      try { await scanBlockscout(chain, addr, deadline, out); return out; }
      catch (e) {
        const pc = proChain(chain);
        if (pc) { try { await scanBlockscout(pc, addr, deadline, out); out.via = 'blockscout-pro'; return out; } catch {} }
        if (ANKR_KEY && ANKR_CHAIN[chain.id]) { try { await scanAnkr(chain, addr, deadline, out); return out; } catch {} }
        if (MORALIS_KEY && MORALIS_CHAIN[chain.id]) { try { await scanMoralis(chain, addr, deadline, out); return out; } catch {} }
        if (!chain.rpc) throw e;
        await scanRpcOnly(chain, addr, deadline, out, `Explorer API unavailable (${e.message}); native balance from public RPC.`);
        return out;
      }
    }
    { const pc = proChain(chain); if (pc) { try { await scanBlockscout(pc, addr, deadline, out); out.via = 'blockscout-pro'; return out; } catch {} } }
    if (ANKR_KEY && ANKR_CHAIN[chain.id]) { try { await scanAnkr(chain, addr, deadline, out); return out; } catch {} }
        if (MORALIS_KEY && MORALIS_CHAIN[chain.id]) { try { await scanMoralis(chain, addr, deadline, out); return out; } catch {} }
    if (chain.routescan) { await scanRoutescan(chain, addr, deadline, out); return out; }
    await scanRpcOnly(chain, addr, deadline, out, chain.note || 'Native balance only.');
  } catch (e) {
    out.status = 'error'; out.error = e.message === 'deadline' ? 'Timed out' : 'Source unavailable';
  }
  return out;
}


// ---------------------------------------------------------------- ENS (forward lookup via Blockscout search, exact match only)
const ensCache = new Map();
export function isEnsName(s) { return typeof s === 'string' && s.length <= 255 && /^([a-z0-9-]+\.)+eth$/i.test(s) && !/(^|\.)-|-(\.|$)/.test(s); }
export async function resolveEns(name) {
  const n = lc(name);
  const hit = ensCache.get(n);
  if (hit && Date.now() - hit.at < 10 * 60_000) return hit.addr;
  const deadline = Date.now() + 8000;
  const j = await getJson(`https://eth.blockscout.com/api/v2/search?q=${encodeURIComponent(n)}`, { deadline });
  const it = (j?.items || []).find(x => x.type === 'ens_domain' && lc(x.ens_info?.name) === n && isAddress(x.ens_info?.address_hash || x.address_hash));
  const addr = it ? (it.ens_info?.address_hash || it.address_hash) : null;
  ensCache.set(n, { addr, at: Date.now() });
  if (ensCache.size > 5000) ensCache.clear();
  return addr;
}

// ---------------------------------------------------------------- approvals
const SEL_ALLOWANCE = '0xdd62ed3e';
const SEL_IS_APPROVED_ALL = '0xe985e9c5';
const pad = a => a.toLowerCase().replace(/^0x/, '').padStart(64, '0');
function decodeApprove(c) {
  const p = c.params || [];
  let spender = p.find(x => x.type === 'address')?.value;
  let amount = p.find(x => /^uint/.test(x.type))?.value;
  let flag = p.find(x => x.type === 'bool')?.value;
  if (!spender && c.raw && c.raw.length >= 74) {
    spender = '0x' + c.raw.slice(34, 74);
    if (c.raw.length >= 138) { const w = BigInt('0x' + c.raw.slice(74, 138)); amount = w.toString(); flag = w === 1n; }
  }
  return { spender, amount, flag };
}

async function collectApprovals(chainResults, addr, deadline) {
  const list = [];
  for (const cr of chainResults) {
    const chain = CHAIN_BY_KEY.get(cr.chain);
    if (!cr.approvalCandidates?.length) continue;
    const seen = new Set();
    for (const c of cr.approvalCandidates) {
      const d = decodeApprove(c);
      if (!d.spender || !isAddress(d.spender) || !c.token) continue;
      const k = `${lc(c.token)}|${lc(d.spender)}`;
      if (seen.has(k)) continue; seen.add(k);
      list.push({ chain: chain.key, chainName: chain.name, chainId: chain.id, rpcUrl: chain.rpc, token: c.token, tokenName: c.tokenName, spender: d.spender,
        kind: /setApprovalForAll/i.test(c.method) ? 'nft-all' : 'erc20', setAmount: d.amount, setFlag: d.flag, ts: c.ts, tx: c.hash });
    }
  }
  const top = list.slice(0, 20);
  await Promise.allSettled(top.map(async a => {
    // verify the approval is still open
    if (a.rpcUrl) {
      try {
        const data = a.kind === 'nft-all' ? SEL_IS_APPROVED_ALL + pad(addr) + pad(a.spender) : SEL_ALLOWANCE + pad(addr) + pad(a.spender);
        const res = await rpc(a.rpcUrl, 'eth_call', [{ to: a.token, data }, 'latest'], deadline);
        const v = BigInt(res && res !== '0x' ? res : '0x0');
        a.current = a.kind === 'nft-all' ? (v === 1n ? 'all' : '0') : v.toString();
        a.open = v > 0n; a.unlimited = a.kind === 'nft-all' || v >= MAX_UINT_HALF; a.verified = true;
      } catch { a.verified = false; }
    }
    if (!a.verified) {
      const amt = a.kind === 'nft-all' ? (a.setFlag === true || a.setFlag === 'true' ? 1n : 0n) : BigInt(a.setAmount || 0);
      a.open = amt > 0n; a.unlimited = a.kind === 'nft-all' || amt >= MAX_UINT_HALF;
    }
  }));
  const open = top.filter(a => a.open);
  // spender reputation via GoPlus (budgeted) for at most 6 spenders
  await Promise.allSettled(open.slice(0, 6).map(async a => {
    if (!CHAIN_BY_KEY.get(a.chain).gp) return;
    try {
      const r = await goplus(`/api/v1/approval_security/${a.chainId}?contract_addresses=${a.spender}`, deadline);
      if (r && typeof r === 'object') {
        a.spenderName = r.contract_name || r.tag || null;
        a.spenderTrusted = r.trust_list === 1 || r.trust_list === '1';
        a.spenderMalicious = (Array.isArray(r.malicious_behavior) && r.malicious_behavior.length > 0) || r.doubt_list === 1 || r.doubt_list === '1';
        a.spenderIsContract = r.is_contract === 1 || r.is_contract === '1';
        a.spenderOpenSource = r.is_open_source === 1 || r.is_open_source === '1';
        a.malicious = r.malicious_behavior || [];
      }
    } catch { /* budget or source down */ }
  }));
  for (const a of open) {
    if (a.spenderMalicious) a.risk = 'high';
    else if (a.spenderIsContract === false || a.spenderOpenSource === false) a.risk = 'medium';
    else if (a.unlimited && !a.spenderTrusted) a.risk = 'medium';
    else a.risk = 'low';
    a.revoke = `https://revoke.cash/address/${addr}?chainId=${a.chainId}`;
    delete a.rpcUrl;
  }
  return open;
}

// ---------------------------------------------------------------- risk scoring
function band(score) { return BANDS.find(b => score <= b.max).label; }

function computeRisk({ addr, gp, chains, approvals, scamTokens }) {
  const factors = [];
  const add = (key, count, detail) => {
    const w = WEIGHTS[key];
    const pts = Math.min(w.points * count, w.cap ?? w.points * count);
    factors.push({ key, label: w.label, points: pts, detail });
    return pts;
  };
  const a = lc(addr);
  if (ofac.set.has(a)) add('sanctioned', 1, 'Exact match in the OFAC SDN digital-currency address list.');
  if (MIXERS.has(a)) add('is_mixer', 1, MIXERS.get(a));
  if (gp) {
    const on = k => gp[k] === '1' || gp[k] === 1;
    if (on('sanctioned') && !ofac.set.has(a)) add('sanctioned', 1, 'GoPlus reports this address as sanctioned.');
    const severe = ['stealing_attack', 'phishing_activities', 'cybercrime', 'money_laundering', 'financial_crime', 'blackmail_activities', 'darkweb_transactions', 'fake_kyc', 'malicious_mining_activities'].filter(on);
    if (severe.length) add('goplus_severe', severe.length, severe.join(', ').replace(/_/g, ' ') + (gp.data_source ? ` (data: ${gp.data_source})` : ''));
    if (on('mixer')) add('goplus_mixer', 1, gp.data_source || 'GoPlus');
    if (Number(gp.number_of_malicious_contracts_created) > 0) add('goplus_malicious_contracts', 1, `${gp.number_of_malicious_contracts_created} contract(s)`);
    if (on('honeypot_related_address')) add('goplus_honeypot', 1, 'GoPlus');
    if (on('blacklist_doubt')) add('goplus_doubt', 1, gp.data_source || 'GoPlus');
    const minor = ['fake_token', 'fake_standard_interface', 'gas_abuse'].filter(on);
    if (minor.length) add('goplus_minor', minor.length, minor.join(', ').replace(/_/g, ' '));
  }
  const allCp = chains.flatMap(c => (c.counterparties || []).map(cp => ({ ...cp, chain: c.name })));
  const sanctionedCp = allCp.filter(cp => ofac.set.has(lc(cp.address)));
  const mixerCp = allCp.filter(cp => MIXERS.has(lc(cp.address)));
  const scamCp = allCp.filter(cp => cp.isScam && (cp.out || 0) > 0); // incoming-only = spam/address poisoning, not the wallet's doing
  if (sanctionedCp.length) add('cp_sanctioned', 1, sanctionedCp.slice(0, 3).map(c => `${c.address} on ${c.chain}`).join('; '));
  if (mixerCp.length) add('cp_mixer', 1, mixerCp.slice(0, 3).map(c => `${MIXERS.get(lc(c.address))} on ${c.chain}`).join('; '));
  const sxCp = allCp.filter(cp => exLabel(cp.address)?.sanctioned && ((cp.in || 0) + (cp.out || 0)) > 0);
  if (sxCp.length) { const ents = [...new Set(sxCp.map(c => exLabel(c.address).entity))]; add('cp_sanctioned_exchange', 1, `${ents.join(', ')} (${sxCp.slice(0, 3).map(c => `${exLabel(c.address).label} on ${c.chain}`).join('; ')})`); }
  if (scamCp.length) add('cp_scam', scamCp.length, `Sent to ${scamCp.length} address(es) tagged scam by Blockscout`);
  const risky = approvals.filter(x => x.risk === 'high' || x.spenderIsContract === false || x.spenderOpenSource === false);
  if (risky.length) add('approval_risky', risky.length, risky.slice(0, 3).map(x => `${x.tokenName || x.token} → ${x.spenderName || x.spender}${x.malicious?.length ? ` (GoPlus: ${x.malicious.join(', ').replace(/_/g, ' ')})` : x.spenderIsContract === false ? ' (not a contract)' : ''}`).join('; '));
  const unl = approvals.filter(x => x.unlimited && !risky.includes(x) && !x.spenderTrusted);
  if (unl.length) add('approval_unlimited', unl.length, `${unl.length} unlimited approval(s) to spenders not on GoPlus trust list`);
  if (scamTokens > 0) add('scam_tokens', scamTokens, `${scamTokens} flagged token(s) held`);
  // behaviour heuristics
  // Age heuristics only run when every active explorer-backed chain returned its first activity,
  // so a failed lookup can never make an old wallet look new. RPC-only chains have no history and are ignored.
  const firsts = chains.map(c => c.firstActivity).filter(Boolean);
  const first = firsts.length ? Math.min(...firsts) : null;
  const firstComplete = chains.filter(c => c.active && c.status !== 'limited' && c.status !== 'error').every(c => c.firstActivity);
  const ageDays = first && firstComplete ? (Date.now() - first) / 86_400_000 : null;
  const flowIn = chains.reduce((s, c) => s + (c.flowUsd?.in || 0), 0);
  const flowOut = chains.reduce((s, c) => s + (c.flowUsd?.out || 0), 0);
  if (ageDays != null && ageDays < 30 && flowIn >= 10_000 && flowOut >= 0.8 * flowIn) add('pass_through', 1, `First seen ${ageDays.toFixed(1)} days ago; ~$${flowIn.toLocaleString('en-US')} in, ~$${flowOut.toLocaleString('en-US')} out in recent activity.`);
  if (ageDays != null && ageDays < 7) add('new_wallet', 1, `First seen ${ageDays.toFixed(1)} days ago.`);

  const critical = factors.some(f => WEIGHTS[f.key].critical);
  const score = critical ? 100 : Math.min(100, factors.reduce((s, f) => s + f.points, 0));
  return { score, band: band(score), factors, sanctionedCounterparties: sanctionedCp.length, mixerCounterparties: mixerCp.length, first, firstComplete, ageDays };
}

// ---------------------------------------------------------------- main
export function parseChains(param) {
  if (!param) return CHAINS;
  const keys = String(param).toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  const picked = CHAINS.filter(c => keys.includes(c.key) || keys.includes(String(c.id)));
  return picked.length ? picked : null;
}

export async function scanAddress(address, chains = CHAINS) {
  const addr = address.toLowerCase();
  const ck = `${addr}|${chains.map(c => c.key).join(',')}`;
  const hit = scanCache.get(ck);
  if (hit) return { ...hit, cached: true };
  if (inflight.has(ck)) return inflight.get(ck);
  const p = (async () => {
    const started = Date.now();
    const deadline = started + SCAN_DEADLINE_MS;
    const notes = [];
    const gpP = goplus(`/api/v1/address_security/${addr}?chain_id=1`, deadline).catch(e => { notes.push(`GoPlus address check unavailable (${e.message}).`); return null; });
    const chainResults = await Promise.all(chains.map(c => scanChain(c, address, deadline)));
    const gp = await gpP;
    const approvals = await collectApprovals(chainResults, address, deadline).catch(() => []);

    // token security for held tokens (GoPlus, budgeted): only active chains with priced/unflagged tokens, max 3 chains
    // Price ETH-native L2s that lack a rate (RPC fallback, zkSync) at the Ethereum ETH rate from Blockscout.
    // Fill missing prices from DefiLlama (keyless): native coins and tokens without an explorer rate.
    {
      const keys = new Set();
      for (const c of chainResults) {
        if (c.native && c.native.usd == null && c.native.amount && NATIVE_CG[c.symbol]) keys.add(`coingecko:${NATIVE_CG[c.symbol]}`);
        const lch = LLAMA_CHAIN[c.chain];
        if (lch) for (const t of c.tokens || []) if (t.priceUsd == null && !t.flagged && t.address && t.amount) keys.add(`${lch}:${t.address}`);
      }
      const px = keys.size ? await llamaPrices([...keys], deadline + 4000) : {};
      for (const c of chainResults) {
        if (c.native && c.native.usd == null && c.native.amount != null && NATIVE_CG[c.symbol]) {
          const p = px[`coingecko:${NATIVE_CG[c.symbol]}`];
          if (p) { c.native.usd = roundUsd(c.native.amount * p); c.native.priceNote = 'Price: DefiLlama'; }
        }
        const lch = LLAMA_CHAIN[c.chain];
        for (const t of c.tokens || []) {
          if (t.priceUsd == null && !t.flagged && lch) { const p = px[`${lch}:${t.address}`]; if (p) t.priceUsd = p; }
          if (t.usd == null && t.priceUsd && t.amount != null && !t.flagged) t.usd = roundUsd(t.amount * t.priceUsd);
        }
        if (c.tokens) c.tokens.sort((a, b) => (b.usd || 0) - (a.usd || 0));
      }
    }
    let scamTokens = 0;
    const gpTokenChains = chainResults.filter(c => c.tokens?.length && CHAIN_BY_KEY.get(c.chain).gp).slice(0, 3);
    await Promise.allSettled(gpTokenChains.map(async c => {
      const cand = c.tokens.filter(t => !t.flagged).slice(0, 20).map(t => lc(t.address)).sort();
      if (!cand.length) return;
      const r = await goplus(`/api/v1/token_security/${c.chainId}?contract_addresses=${cand.join(',')}`, deadline);
      for (const t of c.tokens) {
        const s = r?.[lc(t.address)];
        if (!s) continue;
        const flags = [];
        if (s.is_honeypot === '1') flags.push('honeypot');
        if (s.is_airdrop_scam === '1') flags.push('airdrop scam');
        if (s.fake_token && s.fake_token.value === 1) flags.push('fake token');
        if (flags.length) { t.flagged = `GoPlus: ${flags.join(', ')}`; t.usd = null; }
      }
    }));
    for (const c of chainResults) scamTokens += (c.tokens || []).filter(t => t.flagged && !t.spamUnverified).length;

    const risk = computeRisk({ addr, gp, chains: chainResults, approvals, scamTokens });

    // top counterparties across chains
    for (const c of chainResults) for (const cp of c.counterparties || []) { const x = exLabel(cp.address); if (x) { cp.name = x.label; cp.exchange = x.entity; } }
    const cpAll = chainResults.flatMap(c => (c.counterparties || []).map(cp => ({ ...cp, chain: c.name, chainKey: c.chain })));
    // Deposit-address heuristic (as explorers like Arkham do): most of what this wallet sends goes to one exchange's hot wallets.
    let entityGuess = null;
    { const outTot = cpAll.filter(cp => cp.exchange || cp.isContract !== true).reduce((t, cp) => t + (cp.out || 0), 0); const byEx = new Map();
      for (const cp of cpAll) if (cp.exchange && cp.out) byEx.set(cp.exchange, (byEx.get(cp.exchange) || 0) + cp.out);
      const best = [...byEx.entries()].sort((a, b) => b[1] - a[1])[0];
      if (best && outTot) entityGuess = best[1] / outTot >= 0.5
        ? { entity: best[0], type: 'Likely deposit address', basis: `${best[1]} of ${outTot} outgoing transfers to non-contract addresses went to ${best[0]} hot wallets` }
        : { entity: best[0], type: 'Sends funds to', basis: `${best[1]} of ${outTot} outgoing transfers went to ${best[0]} hot wallets` }; }
    const topCounterparties = cpAll.sort((x, y) => y.count - x.count).slice(0, 12).map(cp => ({
      address: cp.address, name: cp.name, chain: cp.chain, interactions: cp.count, in: cp.in, out: cp.out, last: cp.last || null,
      isContract: cp.isContract, exchange: cp.exchange || null, flags: [ofac.set.has(lc(cp.address)) && 'sanctioned', exLabel(cp.address)?.sanctioned && 'sanctioned exchange', MIXERS.has(lc(cp.address)) && 'mixer', cp.isScam && 'scam-tagged'].filter(Boolean),
    }));
    const flaggedCounterparties = cpAll.filter(cp => ofac.set.has(lc(cp.address)) || MIXERS.has(lc(cp.address)) || exLabel(cp.address)?.sanctioned).slice(0, 10)
      .map(cp => ({ address: cp.address, chain: cp.chain, interactions: cp.count, label: ofac.set.has(lc(cp.address)) ? 'OFAC sanctioned' : MIXERS.get(lc(cp.address)) || `${exLabel(cp.address).label} (OFAC-sanctioned exchange)` }));

    const recent = chainResults.flatMap(c => (c.txs || []).map(t => ({ ...t, chain: c.name }))).sort((a, b) => (b.ts || 0) - (a.ts || 0)).slice(0, 30);
    const lasts = chainResults.map(c => c.lastActivity).filter(Boolean);
    const ens = chainResults.find(c => c.chain === 'ethereum')?.ens || null;
    const totalUsd = chainResults.reduce((s, c) => s + (c.native?.usd || 0) + (c.tokens || []).reduce((t, k) => t + (k.usd || 0), 0), 0);

    const chainsOut = chainResults.map(c => ({
      chain: c.chain, chainId: c.chainId, name: c.name, status: c.status, error: c.error || null, limitedReason: c.limitedReason || (c.via ? null : CHAIN_BY_KEY.get(c.chain).note) || null,
      partial: c.partial || [], active: !!c.active, explorer: c.explorer || null, native: c.native || null,
      tokens: (c.tokens || []).slice(0, 40), tokensMore: !!c.tokensMore || (c.tokens || []).length > 40, tokenCount: (c.tokens || []).length,
      nfts: c.nfts || [], nftCount: c.nftCount || 0, nftMore: !!c.nftMore,
      txCount: c.txCount ?? c.sentTxCount ?? null, firstActivity: c.firstActivity || null, lastActivity: c.lastActivity || null,
      isContract: c.isContract || false, delegated7702: c.delegated7702 || false, explorerTags: c.explorerTags || [], explorerScam: c.explorerScam || false,
      usd: roundUsd((c.native?.usd || 0) + (c.tokens || []).reduce((t, k) => t + (k.usd || 0), 0)) ?? 0,
    }));
    const result = {
      address, ens, scannedAt: new Date().toISOString(), tookMs: Date.now() - started,
      risk: { score: risk.score, band: risk.band, factors: risk.factors, disclaimer: DISCLAIMER },
      summary: {
        totalUsd: roundUsd(totalUsd) ?? 0, activeChains: chainsOut.filter(c => c.active).length,
        firstActivity: risk.first, firstActivityComplete: risk.firstComplete, lastActivity: lasts.length ? Math.max(...lasts) : null,
        isContract: chainsOut.some(c => c.isContract), delegated7702: chainsOut.some(c => c.delegated7702),
        explorerTags: [...new Set([...(entityGuess ? [entityGuess.type === 'Likely deposit address' ? `Likely ${entityGuess.entity} deposit address` : `Sends to ${entityGuess.entity}`] : []), ...chainsOut.flatMap(c => c.explorerTags)])].slice(0, 8),
        entityGuess,
      },
      goplus: gp ? { available: true, flags: Object.entries(gp).filter(([k, v]) => (v === '1' || v === 1) && k !== 'contract_address').map(([k]) => k.replace(/_/g, ' ')), dataSource: gp.data_source || null } : { available: false, flags: [] },
      sanctionsList: { entries: ofac.count, fetchedAt: ofac.fetchedAt ? new Date(ofac.fetchedAt).toISOString() : null, source: ofac.source },
      chains: chainsOut, approvals, topCounterparties, flaggedCounterparties, recentTransactions: recent,
      notes: [...notes, 'Counterparties, approvals and flows are based on the most recent page of activity per chain (up to 50 transactions and 50 token transfers).'],
      weights: WEIGHTS, bands: BANDS,
    };
    scanCache.set(ck, result, CACHE_TTL_MS);
    return result;
  })();
  inflight.set(ck, p);
  try { return await p; } finally { inflight.delete(ck); }
}

// ---------------------------------------------------------------- recent activity (watchlist tx alerts)
export function addressLabel(a) {
  const k = lc(a);
  if (ofac.set.has(k)) return 'OFAC sanctioned';
  return MIXERS.get(k) || null;
}
// Latest transactions + ERC-20 transfers for one wallet on Blockscout chains. Returns normalized events.
export async function recentActivity(address, chainKeys) {
  const addr = lc(address);
  const chains = CHAINS.filter(c => c.bs && !c.routescan && (!chainKeys || chainKeys.includes(c.key)));
  const deadline = Date.now() + 20_000;
  const out = [];
  await Promise.all(chains.map(async chain => {
    const base = `${chain.bs}/api/v2/addresses/${address}`;
    const [txs, tr] = await Promise.allSettled([getJson(`${base}/transactions`, { deadline }), getJson(`${base}/token-transfers?type=ERC-20`, { deadline })]);
    const ok = { chain: chain.key, txOk: txs.status === 'fulfilled' && !txs.value.__notFound, trOk: tr.status === 'fulfilled' && !tr.value.__notFound };
    if (ok.txOk) for (const t of (txs.value.items || []).slice(0, 25)) {
      if (t.status === 'error' || /error|fail|revert/i.test(String(t.result || ''))) continue;
      const outgoing = lc(t.from?.hash) === addr;
      const cp = party(outgoing ? (t.to || t.created_contract) : t.from);
      const amount = toNum(t.value || '0', 18) || 0;
      const rate = Number(t.exchange_rate) || 0;
      const method = t.method || null;
      const isApproval = outgoing && /^(approve|increaseAllowance|setApprovalForAll)$/i.test(method || '');
      out.push({ id: `${chain.key}:${t.hash}:n`, chain: chain.key, chainName: chain.name, hash: t.hash, ts: parseTs(t.timestamp), dir: outgoing ? 'out' : 'in',
        kind: isApproval ? 'approval' : (amount > 0 ? 'native' : 'call'), method, amount, symbol: chain.symbol, usd: amount && rate ? +(amount * rate).toFixed(2) : (amount ? null : 0),
        cp: cp ? { hash: cp.hash, name: cp.name, isScam: cp.isScam, label: addressLabel(cp.hash) } : null, url: `${chain.bs}/tx/${t.hash}` });
    }
    if (ok.trOk) for (const t of (tr.value.items || []).slice(0, 25)) {
      const tok = t.token || {};
      if (tok.reputation && tok.reputation !== 'ok') continue; // spam / scam airdrops
      const outgoing = lc(t.from?.hash) === addr;
      const cp = party(outgoing ? t.to : t.from);
      const amount = toNum(t.total?.value || '0', t.total?.decimals ?? tok.decimals ?? 18) || 0;
      const price = Number(tok.exchange_rate) || 0;
      out.push({ id: `${chain.key}:${t.transaction_hash}:${t.log_index ?? ''}`, chain: chain.key, chainName: chain.name, hash: t.transaction_hash, ts: parseTs(t.timestamp), dir: outgoing ? 'out' : 'in',
        kind: 'token', amount, symbol: (tok.symbol || '?').slice(0, 16), usd: price ? +(amount * price).toFixed(2) : null,
        cp: cp ? { hash: cp.hash, name: cp.name, isScam: cp.isScam, label: addressLabel(cp.hash) } : null, url: `${chain.bs}/tx/${t.transaction_hash}` });
    }
    out.push({ __status: ok });
  }));
  return out;
}

