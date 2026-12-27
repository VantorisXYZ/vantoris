/* Vantoris AI access — wallet sign-in + daily message quota (site client).
 * Every AI request must carry a token proving the user owns a wallet.
 * Flow: connect wallet -> POST /api/ai/nonce -> personal_sign (no gas, no transaction)
 *       -> POST /api/ai/session -> token stored per address in localStorage.
 * Exposes window.VantorisAI. Classic script, no dependencies. */
(function () {
    'use strict';
    var TOKEN_PREFIX = 'vantoris_ai_token:';
    var LAST_ADDR = 'vantoris_ai_addr';
    var listeners = [];
    var lastQuota = null;
    var pendingAuth = null;

    function AiError(code, message, extra) {
        var e = new Error(message);
        if (extra) for (var k in extra) if (k !== 'code' && k !== 'message') e[k] = extra[k];
        e.code = code;
        if (extra && extra.code) e.serverCode = extra.code;
        return e;
    }

    function injected() {
        var eth = window.ethereum;
        if (!eth) return null;
        if (Array.isArray(eth.providers) && eth.providers.length) return eth.providers.find(function (p) { return p.isMetaMask; }) || eth.providers[0];
        return eth;
    }
    function waitForWallet(ms) {
        return new Promise(function (resolve) {
            var eth = injected();
            if (eth) return resolve(eth);
            var t0 = Date.now();
            var iv = setInterval(function () {
                var e = injected();
                if (e || Date.now() - t0 > ms) { clearInterval(iv); resolve(e || null); }
            }, 100);
            window.addEventListener('ethereum#initialized', function () { clearInterval(iv); resolve(injected()); }, { once: true });
        });
    }
    function utf8Hex(str) {
        var bytes = new TextEncoder().encode(str), out = '0x';
        for (var i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, '0');
        return out;
    }
    function isRejected(e) {
        return e && (e.code === 4001 || e.code === 'ACTION_REJECTED' || /user (rejected|denied)/i.test(e.message || ''));
    }

    function storedToken(addr) {
        try {
            var t = JSON.parse(localStorage.getItem(TOKEN_PREFIX + addr.toLowerCase()) || 'null');
            if (!t || !t.token || !t.expiresAt || Date.parse(t.expiresAt) < Date.now() + 60000) return null;
            return t;
        } catch (_) { return null; }
    }
    function saveToken(t) {
        try {
            localStorage.setItem(TOKEN_PREFIX + t.address.toLowerCase(), JSON.stringify({ token: t.token, address: t.address, expiresAt: t.expiresAt }));
            localStorage.setItem(LAST_ADDR, t.address.toLowerCase());
        } catch (_) {}
    }
    function dropToken(addr) {
        try { if (addr) localStorage.removeItem(TOKEN_PREFIX + addr.toLowerCase()); } catch (_) {}
    }
    function currentSaved() {
        try { var a = localStorage.getItem(LAST_ADDR); return a ? storedToken(a) : null; } catch (_) { return null; }
    }

    function emit() { listeners.forEach(function (cb) { try { cb(state()); } catch (_) {} }); renderBadges(); }
    function state() {
        var s = currentSaved();
        return { signedIn: !!s, address: s ? s.address : null, quota: lastQuota };
    }

    // Connect the wallet and prove ownership. Prompts the wallet; never sends a transaction.
    function signIn(opts) {
        if (pendingAuth) return pendingAuth;
        pendingAuth = (async function () {
            var eth = await waitForWallet(2500);
            if (!eth) throw AiError('NO_WALLET', 'Vantoris AI needs a connected wallet. Install a browser wallet such as MetaMask, or open this page in your wallet app\'s browser.');
            var accounts;
            try {
                accounts = await eth.request({ method: 'eth_accounts' });
                if (!accounts || !accounts.length || (opts && opts.forcePrompt)) accounts = await eth.request({ method: 'eth_requestAccounts' });
            } catch (e) {
                if (isRejected(e)) throw AiError('REJECTED', 'Wallet connection was cancelled. Connect your wallet to use Vantoris AI.');
                throw AiError('WALLET_ERROR', 'Could not connect to your wallet. Unlock it and try again.');
            }
            if (!accounts || !accounts.length) throw AiError('REJECTED', 'No wallet account available. Unlock your wallet and try again.');
            var address = String(accounts[0]).toLowerCase();
            var existing = storedToken(address);
            if (existing && !(opts && opts.fresh)) { try { localStorage.setItem(LAST_ADDR, address); } catch (_) {} return existing; }

            var nr = await fetch('/api/ai/nonce', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address: address }) });
            var nonce = await nr.json().catch(function () { return {}; });
            if (!nr.ok) throw AiError('AUTH_ERROR', nonce.error || 'Could not start wallet sign-in.');
            var signature;
            try {
                signature = await eth.request({ method: 'personal_sign', params: [utf8Hex(nonce.message), address] });
            } catch (e) {
                if (isRejected(e)) throw AiError('REJECTED', 'Signature cancelled. Vantoris AI needs a free signature (no gas, no transaction) to verify your wallet.');
                throw AiError('WALLET_ERROR', 'Your wallet could not sign the message.');
            }
            var sr = await fetch('/api/ai/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ address: address, signature: signature, message: nonce.message }) });
            var sess = await sr.json().catch(function () { return {}; });
            if (!sr.ok || !sess.token) throw AiError('AUTH_ERROR', sess.error || 'Wallet verification failed.');
            saveToken(sess);
            lastQuota = { remaining: sess.remaining, limit: sess.limit, resetAt: sess.resetAt };
            return { token: sess.token, address: sess.address, expiresAt: sess.expiresAt };
        })();
        pendingAuth.then(emit, emit);
        var p = pendingAuth;
        p.finally(function () { pendingAuth = null; }).catch(function () {});
        return p;
    }

    async function ensureToken() {
        var eth = injected(), acc = null;
        if (eth) { try { acc = await eth.request({ method: 'eth_accounts' }); } catch (_) { acc = null; } }
        if (acc && acc.length) {
            var t = storedToken(acc[0]);
            if (t) { try { localStorage.setItem(LAST_ADDR, t.address.toLowerCase()); } catch (_) {} return t; }
            return signIn();
        }
        var saved = currentSaved();
        return saved || signIn();
    }

    function resetText(iso) {
        var ms = Date.parse(iso) - Date.now();
        if (!(ms > 0)) return 'at 00:00 UTC';
        var h = Math.floor(ms / 3600000), m = Math.floor((ms % 3600000) / 60000);
        return 'at 00:00 UTC (in ' + (h ? h + 'h ' : '') + m + 'm)';
    }
    function quotaError(data) {
        var when = resetText(data.resetAt);
        if (data.code === 'wallet_quota') return AiError('AI_QUOTA', 'You\'ve used all ' + (data.limit || 20) + ' free AI messages for this wallet today. Your limit resets ' + when + '.', data);
        if (data.code === 'ip_quota') return AiError('AI_QUOTA', 'Your network has reached today\'s AI message limit. It resets ' + when + '.', data);
        if (data.code === 'global_quota') return AiError('AI_QUOTA', 'Vantoris AI has reached its overall daily capacity. Please try again after the reset ' + when + '.', data);
        return AiError('AI_LIMIT', data.error || 'Too many requests. Try again in a minute.', data);
    }

    // POST to /api/ai with the wallet token. Resolves with the reply text.
    async function ask(model, question) {
        var body = JSON.stringify({ model: model, question: question, chatHistory: 'off' });
        for (var attempt = 0; attempt < 2; attempt++) {
            var tok = attempt === 0 ? await ensureToken() : await signIn({ fresh: true });
            var res;
            try {
                res = await fetch('/api/ai', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok.token }, body: body });
            } catch (_) { throw AiError('AI_ERROR', 'Could not reach the Vantoris server.'); }
            var rem = res.headers.get('X-AI-Remaining');
            if (rem !== null && lastQuota) { lastQuota.remaining = Number(rem); emit(); }
            if (res.ok) {
                if (rem !== null && !lastQuota) refreshQuota();
                return (await res.text()) || '';
            }
            var data = await res.json().catch(function () { return {}; });
            if (res.status === 401 && data.code === 'wallet_required' && attempt === 0) { dropToken(tok.address); continue; }
            if (res.status === 401) throw AiError('WALLET_REQUIRED', 'Connect and verify your wallet to use Vantoris AI.');
            if (res.status === 429) {
                if (data.remaining === 0 && lastQuota) { lastQuota.remaining = 0; lastQuota.resetAt = data.resetAt; emit(); }
                throw quotaError(data);
            }
            if (res.status === 503) throw AiError('AI_OFFLINE', 'The AI engine is not connected on this server yet.');
            if (res.status === 502) throw AiError('AI_ERROR', 'The AI provider is temporarily unavailable. This message did not count toward your daily limit.');
            throw AiError('AI_ERROR', data.error || ('AI request failed (' + res.status + ').'));
        }
    }

    async function refreshQuota() {
        var s = currentSaved();
        if (!s) { lastQuota = null; emit(); return null; }
        try {
            var r = await fetch('/api/ai/quota', { headers: { Authorization: 'Bearer ' + s.token }, cache: 'no-store' });
            if (r.status === 401) { dropToken(s.address); lastQuota = null; emit(); return null; }
            if (r.ok) { lastQuota = await r.json(); emit(); return lastQuota; }
        } catch (_) {}
        return null;
    }

    function signOut() {
        var s = currentSaved();
        if (s) dropToken(s.address);
        try { localStorage.removeItem(LAST_ADDR); } catch (_) {}
        lastQuota = null; emit();
    }

    // ── Small status line under each AI input box (keeps the page's own styling) ──
    var badges = [];
    function short(a) { return a ? a.slice(0, 6) + '…' + a.slice(-4) : ''; }
    function renderBadges() {
        var st = state();
        badges.forEach(function (el) {
            var txt = el.querySelector('.ai-q-text'), btn = el.querySelector('.ai-q-btn');
            if (!st.signedIn) {
                txt.textContent = 'AI needs a connected wallet · free signature, no gas';
                btn.textContent = 'Connect wallet'; btn.hidden = false;
            } else {
                var q = st.quota;
                var left = q && typeof q.remaining === 'number' ? q.remaining + ' of ' + (q.limit || 20) + ' AI messages left today' : 'Wallet verified';
                txt.textContent = left + ' · ' + short(st.address);
                btn.textContent = 'Switch'; btn.hidden = false;
            }
        });
    }
    function mountBadge(container) {
        if (!container || container.querySelector('.ai-quota')) return;
        var el = document.createElement('div');
        el.className = 'ai-quota';
        el.style.cssText = 'display:flex;align-items:center;justify-content:center;gap:10px;margin-top:8px;font-size:0.75rem;color:var(--muted,#71717a);font-family:var(--font-body,inherit);flex-wrap:wrap;text-align:center';
        el.innerHTML = '<span class="ai-q-text"></span><button type="button" class="ai-q-btn" style="border:1px solid var(--wire,#e4e4e7);background:var(--white,#fff);color:var(--ink,#09090b);border-radius:100px;padding:3px 12px;font:inherit;font-weight:600;cursor:pointer"></button>';
        el.querySelector('.ai-q-btn').addEventListener('click', function () {
            var btn = this; btn.disabled = true;
            signIn({ fresh: state().signedIn, forcePrompt: state().signedIn }).then(refreshQuota).catch(function (e) {
                el.querySelector('.ai-q-text').textContent = e.message || 'Wallet sign-in failed.';
            }).finally(function () { btn.disabled = false; });
        });
        container.appendChild(el);
        badges.push(el);
        renderBadges();
    }
    function autoMount() {
        document.querySelectorAll('[data-ai-quota]').forEach(mountBadge);
        refreshQuota();
        var eth = injected();
        if (eth && eth.on) eth.on('accountsChanged', function (acc) {
            var a = acc && acc[0] ? String(acc[0]).toLowerCase() : null;
            try { if (a && storedToken(a)) localStorage.setItem(LAST_ADDR, a); else localStorage.removeItem(LAST_ADDR); } catch (_) {}
            lastQuota = null; refreshQuota(); emit();
        });
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', autoMount); else autoMount();

    window.VantorisAI = {
        ask: ask, signIn: signIn, signOut: signOut, refreshQuota: refreshQuota, ensureToken: ensureToken,
        state: state, mountBadge: mountBadge,
        onChange: function (cb) { listeners.push(cb); },
    };
})();
