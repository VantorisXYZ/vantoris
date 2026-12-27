// ============================================================================
// Vantoris — Web3 core module
// Wallet connection (injected + WalletConnect v2) and browser-local message signing,
// AI-driven Text-to-Transaction, transaction building/signing and error handling.
//
// This is a browser ES module. Import it from a page served over http(s):
//   import { Leonis } from './vantoris-web3.js';
// dApps do not work from file:// — run e.g.  python3 -m http.server  in /front.
// ============================================================================

import { ethers } from 'https://esm.sh/ethers@6.13.4';

// ─────────────────────────────────────────────────────────────────────────────
// CONFIG
// ─────────────────────────────────────────────────────────────────────────────

export const CHAINGPT_ENDPOINT = '/api/ai';
const SESSION_KEY = 'leonis_session';
const HISTORY_KEY = 'leonis_tx_history';
const SESSION_TTL_MS = 1000 * 60 * 60 * 24; // 24h

// Chains we recognise (id → metadata). Transactions run on whatever chain the
// connected wallet is on; this table is used for names, explorers, native asset
// and token resolution.
export const CHAINS = {
    11155111: { name: 'Sepolia', native: 'ETH', explorer: 'https://sepolia.etherscan.io', ens: false },
};

// Canonical ERC-20 addresses per chain (symbol → { address, decimals }).
export const TOKENS = Object.freeze({});

// ─────────────────────────────────────────────────────────────────────────────
// ERRORS
// ─────────────────────────────────────────────────────────────────────────────
export class LeonisError extends Error {
    constructor(code, message) { super(message); this.code = code; this.name = 'LeonisError'; }
}
function mapError(e) {
    if (e instanceof LeonisError) return e;
    const code = e && (e.code || (e.info && e.info.error && e.info.error.code));
    const msg = (e && (e.shortMessage || e.message)) || String(e);
    if (code === 4001 || code === 'ACTION_REJECTED' || /user rejected|user denied/i.test(msg))
        return new LeonisError('REJECTED', 'You rejected the request in your wallet.');
    if (code === 'INSUFFICIENT_FUNDS' || /insufficient funds/i.test(msg))
        return new LeonisError('INSUFFICIENT_FUNDS', 'Insufficient balance to cover the amount plus gas.');
    if (code === 'CALL_EXCEPTION' || /revert|execution reverted/i.test(msg))
        return new LeonisError('REVERTED', 'The transaction reverted on-chain.');
    if (code === 'NETWORK_ERROR' || /network|failed to fetch|rpc/i.test(msg))
        return new LeonisError('RPC_ERROR', 'Network / RPC error — please try again.');
    return new LeonisError('UNKNOWN', msg);
}

// ─────────────────────────────────────────────────────────────────────────────
// CONNECTION STATE (live, per page-load)
// ─────────────────────────────────────────────────────────────────────────────
const state = {
    method: null,        // 'injected' only in this staging build
    eip1193: null,       // raw EIP-1193 provider
    provider: null,      // ethers BrowserProvider
    signer: null,
    address: null,
    chainId: null,       // number
};
const listeners = { change: [], disconnect: [] };
export function on(event, cb) { (listeners[event] || (listeners[event] = [])).push(cb); }
function emit(event, payload) { (listeners[event] || []).forEach(cb => { try { cb(payload); } catch (_) {} }); }

export function getState() {
    return { method: state.method, address: state.address, chainId: state.chainId, connected: !!state.address };
}
export function chainMeta(id) { return CHAINS[Number(id)] || { name: 'Chain ' + id, native: 'ETH', explorer: null, ens: false }; }
export function explorerTx(hash, chainId) {
    const c = chainMeta(chainId || state.chainId);
    return c.explorer ? c.explorer + '/tx/' + hash : null;
}
export function explorerAddr(addr, chainId) {
    const c = chainMeta(chainId || state.chainId);
    return c.explorer ? c.explorer + '/address/' + addr : null;
}

function getInjected() {
    const eth = window.ethereum;
    if (!eth) return null;
    if (Array.isArray(eth.providers) && eth.providers.length) {
        return eth.providers.find(p => p.isMetaMask) || eth.providers[0];
    }
    return eth;
}
export function hasInjected() { return !!getInjected(); }

function waitForInjected(timeoutMs = 2500, intervalMs = 100) {
    return new Promise((resolve) => {
        const existing = getInjected();
        if (existing) return resolve(existing);
        const started = Date.now();
        function cleanup() {
            clearInterval(poll);
            window.removeEventListener('ethereum#initialized', onInit);
        }
        function onInit() { cleanup(); resolve(getInjected()); }
        window.addEventListener('ethereum#initialized', onInit, { once: true });
        const poll = setInterval(() => {
            const eth = getInjected();
            if (eth || Date.now() - started > timeoutMs) {
                cleanup();
                resolve(eth || null);
            }
        }, intervalMs);
    });
}

async function adopt(eip1193, method) {
    const provider = new ethers.BrowserProvider(eip1193, 'any');
    const signer = await provider.getSigner();
    const address = ethers.getAddress(await signer.getAddress());
    const chainId = Number((await provider.getNetwork()).chainId);
    if (chainId !== 11155111) {
        throw new LeonisError('UNSUPPORTED_CHAIN', 'Connect a wallet set to Sepolia. This staging build is Sepolia-only.');
    }
    state.eip1193 = eip1193;
    state.method = method;
    state.provider = provider;
    state.signer = signer;
    state.address = address;
    state.chainId = chainId;
    wireProviderEvents(eip1193);
    return getState();
}

let wired = null;
function wireProviderEvents(eip1193) {
    if (wired === eip1193 || !eip1193.on) return;
    wired = eip1193;
    eip1193.on('accountsChanged', async (accounts) => {
        if (!accounts || accounts.length === 0) { await disconnect(); return; }
        state.address = ethers.getAddress(accounts[0]);
        try { state.signer = await state.provider.getSigner(); } catch (_) {}
        emit('change', getState());
    });
    eip1193.on('chainChanged', async () => {
        try {
            const provider = new ethers.BrowserProvider(eip1193, 'any');
            const signer = await provider.getSigner();
            const chainId = Number((await provider.getNetwork()).chainId);
            if (chainId !== 11155111) {
                state.method = state.eip1193 = state.provider = state.signer = state.address = state.chainId = null;
                clearSession();
                emit('disconnect', null);
                return;
            }
            state.provider = provider;
            state.signer = signer;
            state.chainId = chainId;
        } catch (_) {
            state.method = state.eip1193 = state.provider = state.signer = state.address = state.chainId = null;
            clearSession();
            emit('disconnect', null);
            return;
        }
        emit('change', getState());
    });
    eip1193.on('disconnect', async () => { await disconnect(); });
}

// ─── Connect: injected ───
export async function connectInjected() {
    const eth = await waitForInjected();
    if (!eth) throw new LeonisError('NO_WALLET', 'No browser wallet detected. Use an injected browser wallet set to Sepolia.');
    try {
        await eth.request({ method: 'eth_requestAccounts' });
    } catch (e) { throw mapError(e); }
    return adopt(eth, 'injected');
}

// WalletConnect is intentionally unavailable in this private staging build.
export async function connectWalletConnect() {
    throw new LeonisError('WC_NOT_CONFIGURED', 'WalletConnect is disabled in this private staging release.');
}

// ─── Eager reconnect (no prompts) ───
export async function eagerReconnect() {
    const sess = getSession();
    if (!sess) return null;
    try {
       if (sess.method === 'injected') {
            const eth = await waitForInjected();
            if (!eth) return null;
            let accounts = await eth.request({ method: 'eth_accounts' });
            if (!accounts || !accounts.length) {
                await new Promise(r => setTimeout(r, 300));
                accounts = await eth.request({ method: 'eth_accounts' });
            }
            if (!accounts || !accounts.length) return null;
            const st = await adopt(eth, 'injected');
            return st.address.toLowerCase() === sess.address.toLowerCase() ? st : null;
        }
    } catch (_) { return null; }
    return null;
}

export async function disconnect() {
    state.method = state.eip1193 = state.provider = state.signer = state.address = state.chainId = null;
    clearSession();
    emit('disconnect', null);
}

// ─────────────────────────────────────────────────────────────────────────────
// SIWE AUTHENTICATION
// ─────────────────────────────────────────────────────────────────────────────
function randomNonce() {
    const a = new Uint8Array(16);
    crypto.getRandomValues(a);
    return Array.from(a, b => b.toString(16).padStart(2, '0')).join('');
}

function buildSiweMessage({ address, chainId, nonce, issuedAt }) {
    const domain = window.location.host || 'localhost';
    const uri = window.location.origin || 'http://localhost';
    return [
        `${domain} requests a message signature from this Ethereum account:`,
        address,
        '',
        'Sign a message to set up this browser session. This is separate from a blockchain transaction.',
        '',
        `URI: ${uri}`,
        'Version: 1',
        `Chain ID: ${chainId}`,
        `Nonce: ${nonce}`,
        `Issued At: ${issuedAt}`,
    ].join('\n');
}

// Requires an active connection. Prompts a real personal_sign and verifies it.
export async function signIn() {
    if (!state.signer || !state.address) throw new LeonisError('NOT_CONNECTED', 'Connect a wallet first.');
    const nonce = randomNonce();
    const issuedAt = new Date().toISOString();
    const message = buildSiweMessage({ address: state.address, chainId: state.chainId, nonce, issuedAt });

    let signature;
    try { signature = await state.signer.signMessage(message); }
    catch (e) { throw mapError(e); }

    const recovered = ethers.verifyMessage(message, signature);
    if (recovered.toLowerCase() !== state.address.toLowerCase())
        throw new LeonisError('BAD_SIGNATURE', 'Signature verification failed.');

    const session = {
        address: state.address,
        chainId: state.chainId,
        method: state.method,
        provider: 'Injected browser wallet',
        signature, message, nonce, issuedAt,
        expiresAt: Date.now() + SESSION_TTL_MS,
    };
    localStorage.setItem(SESSION_KEY, JSON.stringify(session));
    return session;
}

export function getSession() {
    try {
        const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
        if (!s || !s.address || !s.signature) return null;
        if (s.expiresAt && Date.now() > s.expiresAt) { clearSession(); return null; }
        // integrity: signature must still recover to the stored address
        const recovered = ethers.verifyMessage(s.message, s.signature);
        if (recovered.toLowerCase() !== s.address.toLowerCase()) { clearSession(); return null; }
        return s;
    } catch (_) { return null; }
}
export function clearSession() { try { localStorage.removeItem(SESSION_KEY); } catch (_) {} }
export function isAuthenticated() { return !!getSession(); }

// ─────────────────────────────────────────────────────────────────────────────
// WALLET INFO (real chain reads)
// ─────────────────────────────────────────────────────────────────────────────
export async function getNativeBalance() {
    if (!state.provider || !state.address) return null;
    const wei = await state.provider.getBalance(state.address);
    return { wei, formatted: ethers.formatEther(wei), symbol: chainMeta(state.chainId).native };
}
export async function resolveEnsName() {
    if (!state.provider || !state.address || !chainMeta(state.chainId).ens) return null;
    try { return await state.provider.lookupAddress(state.address); } catch (_) { return null; }
}
export function shortAddr(a) { return a ? a.slice(0, 6) + '…' + a.slice(-4) : ''; }

// ─────────────────────────────────────────────────────────────────────────────
// AI — structured Text-to-Transaction intent
// ─────────────────────────────────────────────────────────────────────────────
const TX_SYSTEM_PROMPT =
`You are Vantoris, an informational assistant for Web3 wallet users.
For an on-chain transfer request supported by this interface, return ONLY a compact single-line JSON object with these keys:
{"action":"transfer","amount":"<number or all>","token":"<SYMBOL>","to":"<address or ENS>","chain":"<chain name>"}
For swap, bridge, stake, contract deployment, or other unsupported actions, explain in plain text that this interface does not support that action; do not return an action JSON.
For general questions, answer in plain text. Do not claim to perform an independent security audit, guarantee safety, or provide financial advice. Remind the user to verify the asset, amount, network, destination, and wallet confirmation before signing.`;

export async function askAi(userMessage) {
    return askModel('general_assistant', TX_SYSTEM_PROMPT + '\n\nUser message:\n' + userMessage);
}

function extractJson(text) {
    // find the first balanced {...} block and try to parse it
    const start = text.indexOf('{');
    if (start === -1) return null;
    let depth = 0;
    for (let i = start; i < text.length; i++) {
        if (text[i] === '{') depth++;
        else if (text[i] === '}') { depth--; if (depth === 0) {
            const slice = text.slice(start, i + 1);
            try { return JSON.parse(slice); } catch (_) { return null; }
        } }
    }
    return null;
}

// Deterministic fallback so the workflow is resilient if the model returns prose.
const KNOWN_SYMBOLS = ['ETH','WETH','USDC','USDT','DAI','WBTC','MATIC','POL','ARB','OP','LINK','UNI','AAVE'];
function localParse(text) {
    const lower = text.toLowerCase();
    const words = text.trim().split(/\s+/);
    const amountMatch = text.match(/\b\d+(?:[.,]\d+)?\b/);
    const amount = /\ball\b/.test(lower) ? 'all' : (amountMatch ? amountMatch[0].replace(',', '.') : null);
    const symUp = (w) => w.toUpperCase().replace(/[^A-Z]/g, '');
    const findSym = (exclude) => { for (const w of words) { const u = symUp(w); if (KNOWN_SYMBOLS.includes(u) && u !== exclude) return u; } return null; };

    if (/\bswap\b|\bconvert\b|\btrade\b/.test(lower)) {
        const m = lower.match(/(?:swap|convert|trade)\s+(?:all|[\d.,]+)?\s*([a-z]+)?\s+(?:to|for|into)\s+([a-z]+)/);
        const tokenIn = (m && m[1] && KNOWN_SYMBOLS.includes(m[1].toUpperCase())) ? m[1].toUpperCase() : (findSym() || null);
        const tokenOut = (m && m[2] && KNOWN_SYMBOLS.includes(m[2].toUpperCase())) ? m[2].toUpperCase() : null;
        return { action: 'swap', amount, tokenIn, tokenOut };
    }
    if (/\bbridge\b/.test(lower)) {
        const chain = Object.values(CHAINS).map(c => c.name).find(n => lower.includes(n.toLowerCase()));
        return { action: 'bridge', amount, token: findSym(), chain };
    }
    if (/\bstake\b|\bdeposit\b/.test(lower)) return { action: 'stake', amount, token: findSym() };
    if (/\bsend\b|\btransfer\b|\bpay\b/.test(lower)) {
        let to = null; const ti = words.findIndex(w => w.toLowerCase() === 'to');
        if (ti >= 0 && words[ti + 1]) { to = words[ti + 1].replace(/[.,!?]$/, ''); if (KNOWN_SYMBOLS.includes(symUp(to))) to = words[ti + 2] || null; }
        return { action: 'transfer', amount, token: findSym() || 'ETH', to };
    }
    return null;
}

// Returns { kind: 'info', text } OR { kind: 'intent', intent, aiText }
export async function interpret(userMessage) {
    // Try the deterministic parser first for clear commands; use AI for free-form text.
    const quick = localParse(userMessage);
    if (quick && quick.action && (quick.action !== 'transfer' || (quick.amount && quick.to))) {
        return { kind: 'intent', intent: quick, aiText: '' };
    }
    let aiText = '';
    try { aiText = await askAi(userMessage); }
    catch (e) {
        if (quick && quick.action) return { kind: 'intent', intent: quick, aiText: '' };
        throw e;
    }
    let intent = extractJson(aiText);
    if (!intent || !intent.action) intent = localParse(userMessage);
    if (!intent || !intent.action) return { kind: 'info', text: aiText };
    // normalise
    if (intent.action === 'send') intent.action = 'transfer';
    intent.action = String(intent.action).toLowerCase();
    return { kind: 'intent', intent, aiText };
}

// ─────────────────────────────────────────────────────────────────────────────
// TRANSFERS — Sepolia testnet, native ETH. Swaps/bridges/staking are roadmap items.
// ─────────────────────────────────────────────────────────────────────────────
const ROADMAP_ACTIONS = ['swap', 'bridge', 'stake'];

export async function validate(intent) {
    if (!state.address || !state.provider) throw new LeonisError('NOT_CONNECTED', 'Wallet is not connected.');
    const chainId = state.chainId;
    const cmeta = chainMeta(chainId);
    if (chainId !== 11155111) throw new LeonisError('UNSUPPORTED_CHAIN', 'Switch your wallet to Sepolia. The preview runs on Sepolia testnet only.');

    if (ROADMAP_ACTIONS.includes(intent.action)) {
        throw new LeonisError('UNSUPPORTED_ACTION',
            intent.action[0].toUpperCase() + intent.action.slice(1) + ' is on the roadmap and not available in this preview. Transfers of Sepolia ETH work today.');
    }
    if (intent.action !== 'transfer') throw new LeonisError('BAD_INTENT', "I couldn't recognise that as a supported transaction.");

    if (!intent.amount || intent.amount === 'all')
        throw new LeonisError('BAD_AMOUNT', 'Please give an exact amount, e.g. "Send 0.01 ETH to 0x…".');
    const amount = String(intent.amount).replace(',', '.');
    const amountNum = Number(amount);
    if (!isFinite(amountNum) || amountNum <= 0) throw new LeonisError('BAD_AMOUNT', 'The amount must be a positive number.');
    let value;
    try { value = ethers.parseEther(amount); } catch (_) { throw new LeonisError('BAD_AMOUNT', 'That amount has too many decimal places.'); }

    const sym = String(intent.token || 'ETH').toUpperCase();
    if (sym !== 'ETH') throw new LeonisError('UNSUPPORTED_TOKEN', sym + ' is not available in the Sepolia preview. Only Sepolia ETH can be sent.');

    let to = intent.to ? String(intent.to).trim().replace(/[.,!?]$/, '') : '';
    if (!to) throw new LeonisError('NO_RECIPIENT', 'No recipient address was provided.');
    if (!ethers.isAddress(to)) throw new LeonisError('INVALID_ADDRESS', '"' + to + '" is not a valid address.');
    to = ethers.getAddress(to);
    if (to === ethers.ZeroAddress) throw new LeonisError('INVALID_ADDRESS', 'Sending to the zero address would burn the funds.');

    return { action: 'transfer', chainId, chainName: cmeta.name, token: { native: true, symbol: 'ETH', decimals: 18 },
             amount, amountNum, value, to, from: state.address, selfSend: to.toLowerCase() === state.address.toLowerCase() };
}

export async function preflight(plan) {
    const txReq = { to: plan.to, value: plan.value };
    let bal, gas, feeData;
    try {
        bal = await state.provider.getBalance(state.address);
        gas = await state.provider.estimateGas({ ...txReq, from: state.address });
        feeData = await state.provider.getFeeData();
    } catch (e) { throw mapError(e); }
    const gasPrice = feeData.maxFeePerGas || feeData.gasPrice || 0n;
    const gasCostWei = gas * gasPrice;
    if (bal < plan.value + gasCostWei)
        throw new LeonisError('INSUFFICIENT_FUNDS', 'Insufficient Sepolia ETH. You have ' + ethers.formatEther(bal) + ' and need about ' + ethers.formatEther(plan.value + gasCostWei) + ' including gas.');
    return { txReq, gas, gasPrice, gasCostWei, gasCostFormatted: ethers.formatEther(gasCostWei) };
}

export async function send(plan) {
    if (!state.signer) throw new LeonisError('NOT_CONNECTED', 'Wallet is not connected.');
    if (state.chainId !== plan.chainId) throw new LeonisError('UNSUPPORTED_CHAIN', 'Your wallet network changed. Prepare the transfer again.');
    try { return await state.signer.sendTransaction({ to: plan.to, value: plan.value }); }
    catch (e) { throw mapError(e); }
}

// ─────────────────────────────────────────────────────────────────────────────
// AI TOOLS — assistant, contract generator, contract auditor (server proxy)
// ─────────────────────────────────────────────────────────────────────────────
export async function aiStatus() {
    try { const r = await fetch('/api/status', { cache: 'no-store' }); if (!r.ok) return { ai: false }; return await r.json(); }
    catch (_) { return { ai: false }; }
}
export async function askModel(model, question) {
    let res;
    try {
        res = await fetch(CHAINGPT_ENDPOINT, {
            method: 'POST', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ model, question, chatHistory: 'off' }),
        });
    } catch (_) { throw new LeonisError('AI_ERROR', 'Could not reach the Vantoris server.'); }
    if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        const code = res.status === 503 ? 'AI_OFFLINE' : (res.status === 429 ? 'AI_LIMIT' : 'AI_ERROR');
        throw new LeonisError(code, err.error || ('AI request failed (' + res.status + ').'));
    }
    return (await res.text()) || '';
}

// ─────────────────────────────────────────────────────────────────────────────
// TX HISTORY (real, persisted by hash)
// ─────────────────────────────────────────────────────────────────────────────
export function loadHistory() {
    try { return JSON.parse(localStorage.getItem(HISTORY_KEY) || '[]'); } catch (_) { return []; }
}
export function saveHistoryEntry(entry) {
    const list = loadHistory();
    list.unshift(entry);
    try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list.slice(0, 50))); } catch (_) {}
    return list;
}
export function updateHistoryStatus(hash, patch) {
    const list = loadHistory();
    const i = list.findIndex(e => e.hash === hash);
    if (i >= 0) { list[i] = { ...list[i], ...patch }; try { localStorage.setItem(HISTORY_KEY, JSON.stringify(list)); } catch (_) {} }
    return list;
}

export function isMobile() {
    return /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
}

// Deep-link into the wallet's own in-app browser, where window.ethereum
// will exist once the page reloads inside that app.
export function deepLinkToWallet(walletId) {
    const target = window.location.href;
    const hostPath = window.location.host + window.location.pathname + window.location.search;
    if (walletId === 'metamask') {
        window.location.href = 'https://metamask.app.link/dapp/' + hostPath;
    } else if (walletId === 'coinbase') {
        window.location.href = 'https://go.cb-w.com/dapp?cb_url=' + encodeURIComponent(target);
    }
}


export const Leonis = {
    CHAINS, TOKENS,
    connectInjected, connectWalletConnect, eagerReconnect, disconnect,
    hasInjected, isMobile, deepLinkToWallet,   // ← add isMobile, deepLinkToWallet here
    getState, on, chainMeta, explorerTx, explorerAddr,
    signIn, getSession, clearSession, isAuthenticated,
    getNativeBalance, resolveEnsName, shortAddr,
    interpret, askAi, askModel, aiStatus, validate, preflight, send,
    loadHistory, saveHistoryEntry, updateHistoryStatus,
    LeonisError,
};
export const Vantoris = Leonis;
export default Leonis;
