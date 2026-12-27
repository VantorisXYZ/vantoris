/*! Vantoris Suite — panel helpers: escaping, safe Markdown rendering (ported from app.html),
 *  keccak-256 / EIP-55 checksums, decimal ↔ wei conversion and the local Txt2Txn parser. */
(function (root) {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

  // ── Markdown (same subset as app.html; every piece of text is escaped first) ──
  function inl(t) {
    t = esc(t);
    return t.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>').replace(/\*(.+?)\*/g, '<em>$1</em>').replace(/`([^`]+)`/g, '<code>$1</code>');
  }
  function renderMarkdown(text, copyLabel) {
    const lines = String(text || '').split('\n'); let html = ''; let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const fence = line.match(/^```(\w*)/);
      if (fence) {
        const lang = fence[1] || 'code'; let code = ''; i++;
        while (i < lines.length && !lines[i].startsWith('```')) { code += lines[i] + '\n'; i++; }
        html += '<pre><div class="pre-head"><span class="pre-lang">' + esc(lang) + '</span><button class="copy-btn" type="button">' + esc(copyLabel || 'Copy') + '</button></div><div class="pre-code">' + esc(code.trimEnd()) + '</div></pre>'; i++; continue;
      }
      let m;
      if ((m = line.match(/^### (.+)/))) { html += '<h3>' + inl(m[1]) + '</h3>'; i++; continue; }
      if ((m = line.match(/^## (.+)/))) { html += '<h2>' + inl(m[1]) + '</h2>'; i++; continue; }
      if ((m = line.match(/^# (.+)/))) { html += '<h1>' + inl(m[1]) + '</h1>'; i++; continue; }
      if (/^---+$/.test(line.trim())) { html += '<hr>'; i++; continue; }
      if (/^\s*[\*\-] /.test(line)) { html += '<ul>'; while (i < lines.length && /^\s*[\*\-] /.test(lines[i])) { html += '<li>' + inl(lines[i].replace(/^\s*[\*\-] /, '')) + '</li>'; i++; } html += '</ul>'; continue; }
      if (/^\d+\. /.test(line)) { html += '<ol>'; while (i < lines.length && /^\d+\. /.test(lines[i])) { html += '<li>' + inl(lines[i].replace(/^\d+\. /, '')) + '</li>'; i++; } html += '</ol>'; continue; }
      if (line.trim() === '') { i++; continue; }
      html += '<p>' + inl(line) + '</p>'; i++;
    }
    return html;
  }
  function firstSolidity(text) {
    const m = String(text).match(/```(?:solidity|sol)?\s*\n([\s\S]*?)```/i);
    return m ? m[1].trim() : (/pragma solidity/.test(text) ? String(text).trim() : '');
  }

  // ── keccak-256 (BigInt lanes; only used on 40-char inputs, speed is irrelevant) ──
  const M64 = (1n << 64n) - 1n;
  const RC = ['0x1', '0x8082', '0x800000000000808a', '0x8000000080008000', '0x808b', '0x80000001', '0x8000000080008081', '0x8000000000008009',
    '0x8a', '0x88', '0x80008009', '0x8000000a', '0x8000808b', '0x800000000000008b', '0x8000000000008089', '0x8000000000008003',
    '0x8000000000008002', '0x8000000000000080', '0x800a', '0x800000008000000a', '0x8000000080008081', '0x8000000000008080', '0x80000001', '0x8000000080008008'].map(BigInt);
  const ROT = [0, 1, 62, 28, 27, 36, 44, 6, 55, 20, 3, 10, 43, 25, 39, 41, 45, 15, 21, 8, 18, 2, 61, 56, 14];
  const rotl = (x, n) => n === 0 ? x : ((x << BigInt(n)) | (x >> BigInt(64 - n))) & M64;
  function keccakF(s) {
    for (let r = 0; r < 24; r++) {
      const C = [0, 1, 2, 3, 4].map((x) => s[x] ^ s[x + 5] ^ s[x + 10] ^ s[x + 15] ^ s[x + 20]);
      for (let x = 0; x < 5; x++) { const D = C[(x + 4) % 5] ^ rotl(C[(x + 1) % 5], 1); for (let y = 0; y < 25; y += 5) s[y + x] ^= D; }
      const B = new Array(25);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) B[y + 5 * ((2 * x + 3 * y) % 5)] = rotl(s[x + 5 * y], ROT[x + 5 * y]);
      for (let x = 0; x < 5; x++) for (let y = 0; y < 5; y++) s[x + 5 * y] = B[x + 5 * y] ^ ((~B[(x + 1) % 5 + 5 * y] & M64) & B[(x + 2) % 5 + 5 * y]);
      s[0] ^= RC[r];
    }
  }
  function keccak256(bytes) {
    const rate = 136;
    const len = bytes.length, padded = Math.floor(len / rate) * rate + rate;
    const p = new Uint8Array(padded); p.set(bytes); p[len] ^= 0x01; p[padded - 1] ^= 0x80;
    const s = new Array(25).fill(0n);
    for (let off = 0; off < padded; off += rate) {
      for (let i = 0; i < rate / 8; i++) { let v = 0n; for (let b = 7; b >= 0; b--) v = (v << 8n) | BigInt(p[off + i * 8 + b]); s[i] ^= v; }
      keccakF(s);
    }
    let hex = '';
    for (let i = 0; i < 4; i++) { let v = s[i]; for (let b = 0; b < 8; b++) { hex += Number(v & 0xffn).toString(16).padStart(2, '0'); v >>= 8n; } }
    return hex;
  }
  function toChecksum(addr) {
    const a = String(addr).toLowerCase().replace(/^0x/, '');
    const h = keccak256(new TextEncoder().encode(a));
    let out = '0x';
    for (let i = 0; i < 40; i++) out += parseInt(h[i], 16) >= 8 ? a[i].toUpperCase() : a[i];
    return out;
  }
  // true / false, or 'unchecked' when the address is all one case (no checksum present)
  function checksumOk(addr) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(addr)) return false;
    const body = addr.slice(2);
    if (body === body.toLowerCase() || body === body.toUpperCase()) return 'unchecked';
    return toChecksum(addr) === addr;
  }

  // ── units ──
  function parseUnits(str, decimals) {
    const s = String(str).trim().replace(',', '.');
    if (!/^\d+(\.\d+)?$/.test(s)) throw new Error('BAD_AMOUNT');
    const [w, f = ''] = s.split('.');
    if (f.length > decimals) throw new Error('TOO_MANY_DECIMALS');
    return BigInt(w) * 10n ** BigInt(decimals) + BigInt((f + '0'.repeat(decimals)).slice(0, decimals) || '0');
  }
  const FA_DIGITS = { '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9', '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '٫': '.', '،': ',' };
  const latinDigits = (s) => String(s).replace(/[۰-۹٠-٩٫،]/g, (c) => FA_DIGITS[c] || c);

  // ── Txt2Txn ──
  // Networks Txt2Txn can hand to a wallet: native-coin transfers only.
  const NETWORKS = [
    { key: 'ethereum', id: 1, name: 'Ethereum', native: 'ETH', words: ['ethereum', 'mainnet', 'eth mainnet', 'اتریوم'] },
    { key: 'sepolia', id: 11155111, name: 'Sepolia (testnet)', native: 'ETH', words: ['sepolia', 'سپولیا'] },
    { key: 'base', id: 8453, name: 'Base', native: 'ETH', words: ['base', 'بیس'] },
    { key: 'arbitrum', id: 42161, name: 'Arbitrum One', native: 'ETH', words: ['arbitrum', 'arb one', 'آربیتروم'] },
    { key: 'optimism', id: 10, name: 'OP Mainnet', native: 'ETH', words: ['optimism', 'op mainnet', 'اپتیمیزم'] },
    { key: 'polygon', id: 137, name: 'Polygon PoS', native: 'POL', words: ['polygon', 'matic', 'پالیگان', 'پولیگان'] },
    { key: 'bsc', id: 56, name: 'BNB Chain', native: 'BNB', words: ['bnb chain', 'bsc', 'binance smart chain', 'bnb smart chain'] },
  ];
  function networkFromText(t) {
    if (!t) return null;
    const l = String(t).toLowerCase();
    for (const n of NETWORKS) if (n.key === l || n.name.toLowerCase() === l) return n;
    for (const n of NETWORKS) if (n.words.some((w) => new RegExp('(^|[^a-z])' + w.replace(/ /g, '\\s+') + '([^a-z]|$)', 'i').test(l))) return n;
    return null;
  }
  // Same TX_SYSTEM_PROMPT as vantoris-web3.js (askAi).
  const TX_SYSTEM_PROMPT =
`You are Vantoris, an informational assistant for Web3 wallet users.
For an on-chain transfer request supported by this interface, return ONLY a compact single-line JSON object with these keys:
{"action":"transfer","amount":"<number or all>","token":"<SYMBOL>","to":"<address or ENS>","chain":"<chain name>"}
For swap, bridge, stake, contract deployment, or other unsupported actions, explain in plain text that this interface does not support that action; do not return an action JSON.
For general questions, answer in plain text. Do not claim to perform an independent security audit, guarantee safety, or provide financial advice. Remind the user to verify the asset, amount, network, destination, and wallet confirmation before signing.`;

  const KNOWN_SYMBOLS = ['ETH', 'WETH', 'USDC', 'USDT', 'DAI', 'WBTC', 'MATIC', 'POL', 'BNB', 'ARB', 'OP', 'LINK', 'UNI', 'AAVE'];
  // Deterministic parser from vantoris-web3.js, extended for Persian keywords and any-position addresses.
  function localParse(text0) {
    const text = latinDigits(text0);
    const lower = text.toLowerCase();
    const words = text.trim().split(/\s+/);
    const stripped = text.replace(/0x[0-9a-fA-F]{40}/g, ' ');
    const amountMatch = stripped.match(/(?:^|[^\w.])(\d+(?:[.,]\d+)?)(?![\w])/);
    const amount = /\ball\b|همه/.test(lower) ? 'all' : (amountMatch ? amountMatch[1].replace(',', '.') : null);
    const symUp = (w) => w.toUpperCase().replace(/[^A-Z]/g, '');
    const findSym = () => { for (const w of words) { const u = symUp(w); if (KNOWN_SYMBOLS.includes(u)) return u; } if (/اتر|اتریوم/.test(text)) return 'ETH'; return null; };
    const net = networkFromText(lower);
    if (/\bswap\b|\bconvert\b|\btrade\b|سواپ|تبدیل/.test(lower)) return { action: 'swap', amount, token: findSym() };
    if (/\bbridge\b|بریج|پل/.test(lower)) return { action: 'bridge', amount, token: findSym() };
    if (/\bstake\b|\bdeposit\b|استیک/.test(lower)) return { action: 'stake', amount, token: findSym() };
    if (/\bsend\b|\btransfer\b|\bpay\b|بفرست|ارسال|انتقال|واریز|پرداخت/.test(lower)) {
      const addr = text.match(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/);
      const ens = text.match(/\b([a-z0-9-]+\.)+eth\b/i);
      let to = addr ? addr[0] : (ens ? ens[0].toLowerCase() : null);
      if (!to) { const ti = words.findIndex((w) => w.toLowerCase() === 'to' || w === 'به'); if (ti >= 0 && words[ti + 1]) to = words[ti + 1].replace(/[.,!?؟]$/, ''); }
      let token = findSym();
      if (!token && net) token = net.native;
      return { action: 'transfer', amount, token: token || 'ETH', to, chain: net ? net.key : null };
    }
    return null;
  }
  function extractJson(text) {
    const start = text.indexOf('{'); if (start === -1) return null;
    let depth = 0;
    for (let i = start; i < text.length; i++) {
      if (text[i] === '{') depth++;
      else if (text[i] === '}') { depth--; if (depth === 0) { try { return JSON.parse(text.slice(start, i + 1)); } catch (_) { return null; } } }
    }
    return null;
  }

  root.VU = Object.freeze({ esc, renderMarkdown, firstSolidity, keccak256, toChecksum, checksumOk, parseUnits, latinDigits,
    NETWORKS, networkFromText, TX_SYSTEM_PROMPT, localParse, extractJson });
})(typeof globalThis !== 'undefined' ? globalThis : this);
