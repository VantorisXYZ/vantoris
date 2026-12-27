// Vantoris AI access: wallet sign-in (EIP-191 personal_sign) + per-wallet / per-IP / global daily quotas.
// No dependencies: keccak-256 and secp256k1 public-key recovery are implemented here with BigInt.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { readFile, writeFile, rename, mkdir, open } from 'node:fs/promises';
import path from 'node:path';

// ───────────────────────── keccak-256 (Ethereum flavour, 0x01 padding) ─────────────────────────
const RC = [
  0x0000000000000001n, 0x0000000000008082n, 0x800000000000808an, 0x8000000080008000n,
  0x000000000000808bn, 0x0000000080000001n, 0x8000000080008081n, 0x8000000000008009n,
  0x000000000000008an, 0x0000000000000088n, 0x0000000080008009n, 0x000000008000000an,
  0x000000008000808bn, 0x800000000000008bn, 0x8000000000008089n, 0x8000000000008003n,
  0x8000000000008002n, 0x8000000000000080n, 0x000000000000800an, 0x800000008000000an,
  0x8000000080008081n, 0x8000000000008080n, 0x0000000080000001n, 0x8000000080008008n,
];
const ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
const M64 = (1n << 64n) - 1n;
const rotl = (x, n) => (n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64);
function keccakF(s) {
  for (let round = 0; round < 24; round++) {
    const C = new Array(5), D = new Array(5);
    for (let x = 0; x < 5; x++) C[x] = s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20];
    for (let x = 0; x < 5; x++) D[x] = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1);
    for (let i = 0; i < 25; i++) s[i] ^= D[i % 5];
    const B = new Array(25);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(s[x + 5 * y], ROT[x + 5 * y]);
    for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) s[x + 5 * y] = B[x + 5 * y] ^ ((~B[((x + 1) % 5) + 5 * y] & M64) & B[((x + 2) % 5) + 5 * y]);
    s[0] ^= RC[round];
  }
}
function keccakPure(data) {
  const rate = 136;
  const padLen = rate - (data.length % rate);
  const msg = Buffer.concat([data, Buffer.alloc(padLen)]);
  msg[data.length] ^= 0x01;
  msg[msg.length - 1] ^= 0x80;
  const s = new Array(25).fill(0n);
  for (let off = 0; off < msg.length; off += rate) {
    for (let i = 0; i < rate / 8; i++) s[i] ^= msg.readBigUInt64LE(off + i * 8);
    keccakF(s);
  }
  const out = Buffer.alloc(32);
  for (let i = 0; i < 4; i++) out.writeBigUInt64LE(s[i], i * 8);
  return out;
}
let nativeKeccak = false;
try { createHash('keccak-256'); nativeKeccak = true; } catch { nativeKeccak = false; }
export function keccak256(data) {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
  return nativeKeccak ? createHash('keccak-256').update(buf).digest() : keccakPure(buf);
}
export const _keccakPure = keccakPure;

// ───────────────────────── secp256k1 recovery ─────────────────────────
const P = 0xfffffffffffffffffffffffffffffffffffffffffffffffffffffffefffffc2fn;
const N = 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n;
const G = [0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n, 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n];
const mod = (a, m) => { const r = a % m; return r >= 0n ? r : r + m; };
function powmod(b, e, m) { let r = 1n; b = mod(b, m); while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; } return r; }
function inv(a, m) { // extended Euclid
  let [lm, hm, low, high] = [1n, 0n, mod(a, m), m];
  if (low === 0n) throw new Error('no inverse');
  while (low > 1n) { const q = high / low; [lm, hm, low, high] = [hm - lm * q, lm, high - low * q, low]; }
  return mod(lm, m);
}
// Jacobian coordinates [X, Y, Z]; Z === 0n is infinity.
const INF = [0n, 1n, 0n];
function jDouble([X, Y, Z]) {
  if (Z === 0n || Y === 0n) return INF;
  const YY = (Y * Y) % P, S = (4n * X * YY) % P, M = (3n * X * X) % P;
  const X3 = mod(M * M - 2n * S, P);
  const Y3 = mod(M * (S - X3) - 8n * YY * YY, P);
  return [X3, Y3, (2n * Y * Z) % P];
}
function jAdd(p1, p2) {
  if (p1[2] === 0n) return p2; if (p2[2] === 0n) return p1;
  const [X1, Y1, Z1] = p1, [X2, Y2, Z2] = p2;
  const Z1Z1 = (Z1 * Z1) % P, Z2Z2 = (Z2 * Z2) % P;
  const U1 = (X1 * Z2Z2) % P, U2 = (X2 * Z1Z1) % P;
  const S1 = (Y1 * Z2 * Z2Z2) % P, S2 = (Y2 * Z1 * Z1Z1) % P;
  if (U1 === U2) return S1 === S2 ? jDouble(p1) : INF;
  const H = mod(U2 - U1, P), R = mod(S2 - S1, P);
  const HH = (H * H) % P, HHH = (H * HH) % P, V = (U1 * HH) % P;
  const X3 = mod(R * R - HHH - 2n * V, P);
  const Y3 = mod(R * (V - X3) - S1 * HHH, P);
  return [X3, Y3, (H * Z1 * Z2) % P];
}
function jMul(pt, k) { let r = INF, a = pt; while (k > 0n) { if (k & 1n) r = jAdd(r, a); a = jDouble(a); k >>= 1n; } return r; }
function toAffine([X, Y, Z]) { if (Z === 0n) return null; const zi = inv(Z, P), zi2 = (zi * zi) % P; return [(X * zi2) % P, (Y * zi2 * zi) % P]; }
const bnFromBuf = b => BigInt('0x' + (b.length ? b.toString('hex') : '0'));
const bufFromBn = (n, len = 32) => Buffer.from(n.toString(16).padStart(len * 2, '0'), 'hex');

export function hashPersonalMessage(message) {
  const msg = Buffer.from(String(message), 'utf8');
  return keccak256(Buffer.concat([Buffer.from(`\x19Ethereum Signed Message:\n${msg.length}`, 'utf8'), msg]));
}

// Returns lowercase 0x address or null.
export function recoverPersonalSign(message, signatureHex) {
  const hex = String(signatureHex || '').replace(/^0x/i, '');
  if (!/^[0-9a-fA-F]{130}$/.test(hex)) return null;
  const sig = Buffer.from(hex, 'hex');
  const r = bnFromBuf(sig.subarray(0, 32)), s = bnFromBuf(sig.subarray(32, 64));
  let v = sig[64];
  if (v >= 27) v -= 27;
  if (v !== 0 && v !== 1) return null;
  if (r <= 0n || r >= N || s <= 0n || s >= N || r >= P) return null;
  const x = r;
  const alpha = mod(x * x * x + 7n, P);
  let y = powmod(alpha, (P + 1n) / 4n, P);
  if ((y * y) % P !== alpha) return null;
  if ((y & 1n) !== BigInt(v)) y = P - y;
  const e = mod(bnFromBuf(hashPersonalMessage(message)), N);
  const rInv = inv(r, N);
  const u1 = mod(-e * rInv, N), u2 = mod(s * rInv, N);
  const Q = toAffine(jAdd(jMul([G[0], G[1], 1n], u1), jMul([x, y, 1n], u2)));
  if (!Q) return null;
  const pub = Buffer.concat([bufFromBn(Q[0]), bufFromBn(Q[1])]);
  return '0x' + keccak256(pub).subarray(12).toString('hex');
}

// ───────────────────────── nonces / tokens / quotas ─────────────────────────
const ADDR_RE = /^0x[0-9a-fA-F]{40}$/;
export const isEvmAddress = a => ADDR_RE.test(String(a || ''));
const NONCE_TTL_MS = 5 * 60_000;
const TOKEN_TTL_MS = 24 * 3600_000;
const b64u = buf => Buffer.from(buf).toString('base64url');

export function createAiAuth({ dataDir, walletDaily = 20, ipDaily = 30, globalDaily = 500 }) {
  const nonces = new Map(); // nonce -> { address, message, exp }
  let secret = null;
  const quotaFile = path.join(dataDir, 'ai-quota.json');
  let quota = { day: '', wallets: {}, ips: {}, global: 0 };
  let saveTimer = null;
  let saving = Promise.resolve();

  const today = () => new Date().toISOString().slice(0, 10);
  const resetAt = () => { const d = new Date(); d.setUTCHours(24, 0, 0, 0); return d.toISOString(); };
  function rollDay() { const d = today(); if (quota.day !== d) quota = { day: d, wallets: {}, ips: {}, global: 0 }; }
  const ipKey = ip => createHmac('sha256', secret).update('ip|' + ip).digest('base64url').slice(0, 22); // never store raw IPs

  async function init() {
    await mkdir(dataDir, { recursive: true });
    const sf = path.join(dataDir, 'ai-auth-secret');
    try {
      const fh = await open(sf, 'wx', 0o600);
      await fh.writeFile(randomBytes(32).toString('hex')); await fh.close();
    } catch (e) { if (e.code !== 'EEXIST') throw e; }
    const s = (await readFile(sf, 'utf8')).trim();
    if (!/^[0-9a-f]{64}$/.test(s)) throw new Error('bad ai-auth secret');
    secret = Buffer.from(s, 'hex');
    try {
      const q = JSON.parse(await readFile(quotaFile, 'utf8'));
      if (q && typeof q === 'object' && typeof q.day === 'string') quota = { day: q.day, wallets: q.wallets || {}, ips: q.ips || {}, global: Number(q.global) || 0 };
    } catch { /* fresh */ }
    rollDay();
  }
  function persistSoon() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => { saveTimer = null; flush(); }, 500);
    saveTimer.unref?.();
  }
  function flush() {
    const snapshot = JSON.stringify(quota);
    saving = saving.then(async () => {
      const tmp = `${quotaFile}.tmp`;
      await writeFile(tmp, snapshot, { mode: 0o600 });
      await rename(tmp, quotaFile);
    }).catch(() => {});
    return saving;
  }

  function issueNonce(address) {
    const now = Date.now();
    if (nonces.size > 20_000) for (const [k, v] of nonces) if (v.exp < now) nonces.delete(k);
    if (nonces.size > 50_000) return null;
    const nonce = randomBytes(16).toString('hex');
    const message = `Sign in to Vantoris AI\nAddress: ${address.toLowerCase()}\nNonce: ${nonce}\nIssued: ${new Date(now).toISOString()}`;
    nonces.set(nonce, { address: address.toLowerCase(), message, exp: now + NONCE_TTL_MS });
    return { nonce, message, expiresAt: new Date(now + NONCE_TTL_MS).toISOString() };
  }

  // -> { ok, token, address, expiresAt } | { ok:false, status, error, code }
  function createSession(address, signature, message) {
    if (!isEvmAddress(address)) return { ok: false, status: 400, error: 'Invalid wallet address.', code: 'bad_request' };
    const m = /\nNonce: ([0-9a-f]{32})\n/.exec(String(message || ''));
    const entry = m && nonces.get(m[1]);
    if (m) nonces.delete(m[1]); // single use, even on failure
    if (!entry || entry.exp < Date.now()) return { ok: false, status: 401, error: 'Sign-in request expired. Please try again.', code: 'nonce_invalid' };
    if (entry.message !== message || entry.address !== address.toLowerCase()) return { ok: false, status: 401, error: 'Signed message does not match.', code: 'bad_signature' };
    let rec = null;
    try { rec = recoverPersonalSign(message, signature); } catch { rec = null; }
    if (!rec || rec !== entry.address) return { ok: false, status: 401, error: 'Signature does not match this wallet.', code: 'bad_signature' };
    const exp = Date.now() + TOKEN_TTL_MS;
    const body = b64u(JSON.stringify({ v: 1, a: rec, exp }));
    const mac = createHmac('sha256', secret).update(body).digest('base64url');
    return { ok: true, token: `${body}.${mac}`, address: rec, expiresAt: new Date(exp).toISOString() };
  }

  function verifyToken(header) {
    const m = /^Bearer ([A-Za-z0-9_-]{10,400})\.([A-Za-z0-9_-]{43})$/.exec(String(header || '').trim());
    if (!m) return null;
    const want = createHmac('sha256', secret).update(m[1]).digest();
    const got = Buffer.from(m[2], 'base64url');
    if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
    let p; try { p = JSON.parse(Buffer.from(m[1], 'base64url').toString('utf8')); } catch { return null; }
    if (!p || p.v !== 1 || !isEvmAddress(p.a) || typeof p.exp !== 'number' || p.exp < Date.now()) return null;
    return { address: p.a.toLowerCase(), exp: p.exp };
  }

  function status(address, ip) {
    rollDay();
    const w = walletDaily - (quota.wallets[address] || 0);
    const i = ipDaily - (quota.ips[ipKey(ip)] || 0);
    const g = globalDaily - quota.global;
    return { wallet: Math.max(0, w), ip: Math.max(0, i), global: Math.max(0, g), remaining: Math.max(0, Math.min(w, i, g)), limit: walletDaily, resetAt: resetAt() };
  }
  // Reserve one message before calling the provider; release() if the provider call fails.
  function reserve(address, ip) {
    const st = status(address, ip);
    if (st.wallet <= 0) return { ok: false, code: 'wallet_quota', error: `Daily AI limit reached for this wallet (${walletDaily} messages per day).`, ...st };
    if (st.ip <= 0) return { ok: false, code: 'ip_quota', error: `Daily AI limit reached for this network (${ipDaily} messages per day).`, ...st };
    if (st.global <= 0) return { ok: false, code: 'global_quota', error: 'Vantoris AI has reached its daily capacity. Please try again after the reset.', ...st };
    const day = quota.day, k = ipKey(ip);
    quota.wallets[address] = (quota.wallets[address] || 0) + 1;
    quota.ips[k] = (quota.ips[k] || 0) + 1;
    quota.global += 1;
    persistSoon();
    let done = false;
    return {
      ok: true,
      release() {
        if (done) return; done = true;
        if (quota.day !== day) return;
        quota.wallets[address] = Math.max(0, (quota.wallets[address] || 1) - 1);
        quota.ips[k] = Math.max(0, (quota.ips[k] || 1) - 1);
        quota.global = Math.max(0, quota.global - 1);
        persistSoon();
      },
      commit() { done = true; },
    };
  }

  return { init, issueNonce, createSession, verifyToken, status, reserve, flush, limits: { walletDaily, ipDaily, globalDaily } };
}
