/* /ai-auth page: connect + sign, then (when opened from the Vantoris Suite extension with ?ext=1)
 * hand the AI token to the extension. Primary channel: chrome.runtime.sendMessage via
 * externally_connectable; fallback: window.postMessage picked up by the extension's content script. */
(function () {
    'use strict';
    // The extension passes its own ID (?id=); store builds get IDs assigned by Chrome/Edge.
    var idParam = new URLSearchParams(location.search).get('id') || '';
    var EXT_ID = /^[a-p]{32}$/.test(idParam) ? idParam : 'kgghcfmkcehnnghmiemnmelaafebpdpa';
    var fromExt = new URLSearchParams(location.search).get('ext') === '1';
    var btn = document.getElementById('aiConnect');
    var statusEl = document.getElementById('aiStatus');
    function setStatus(text, kind) { statusEl.textContent = text; statusEl.className = 'ai-status' + (kind ? ' ' + kind : ''); }
    function short(a) { return a ? a.slice(0, 6) + '…' + a.slice(-4) : ''; }

    function sendViaRuntime(payload) {
        return new Promise(function (resolve) {
            try {
                if (!(window.chrome && chrome.runtime && chrome.runtime.sendMessage)) return resolve(false);
                chrome.runtime.sendMessage(EXT_ID, payload, function (resp) {
                    var err = chrome.runtime.lastError; // read to silence errors
                    resolve(!err && resp && resp.ok === true);
                });
                setTimeout(function () { resolve(false); }, 8000);
            } catch (_) { resolve(false); }
        });
    }
    function sendViaBridge(payload) {
        return new Promise(function (resolve) {
            var done = false;
            function onMsg(ev) {
                if (ev.source !== window || !ev.data || ev.data.type !== 'VANTORIS_AI_TOKEN_ACK') return;
                done = true; window.removeEventListener('message', onMsg); resolve(ev.data.ok === true);
            }
            window.addEventListener('message', onMsg);
            window.postMessage({ type: 'VANTORIS_AI_TOKEN', payload: payload }, location.origin);
            setTimeout(function () { if (!done) { window.removeEventListener('message', onMsg); resolve(false); } }, 8000);
        });
    }

    async function handOff(t) {
        var payload = { type: 'vantoris_ai_token', token: t.token, address: t.address, expiresAt: t.expiresAt };
        var ok = await sendViaRuntime(payload);
        if (!ok) ok = await sendViaBridge(payload);
        return ok;
    }

    async function run() {
        btn.disabled = true;
        setStatus('Check your wallet: approve the connection, then sign the message.', '');
        try {
            var t = await window.VantorisAI.signIn({ fresh: true });
            document.getElementById('wpTitle').textContent = 'Verified';
            document.getElementById('wpSub').innerHTML = '<span class="ai-addr">' + short(t.address) + '</span>';
            var q = await window.VantorisAI.refreshQuota();
            var left = q ? ' ' + q.remaining + ' of ' + q.limit + ' AI messages left today.' : '';
            if (fromExt) {
                var ok = await handOff(t);
                if (ok) {
                    document.getElementById('aiTitle').textContent = 'Wallet connected to the extension.';
                    setStatus('Done.' + left + ' You can close this tab and return to Vantoris Suite.', 'ok');
                    btn.textContent = 'Connected ✓';
                    return;
                }
                setStatus('Your wallet is verified, but the Vantoris Suite extension did not respond. Make sure the extension is installed and enabled, then try again.', 'err');
                btn.disabled = false; btn.textContent = 'Try again';
                return;
            }
            document.getElementById('aiTitle').textContent = 'Wallet verified.';
            setStatus('You can use Vantoris AI now.' + left, 'ok');
            btn.textContent = 'Open the AI assistant →';
            btn.disabled = false;
            btn.onclick = function () { location.href = './app.html'; };
        } catch (e) {
            setStatus(e.message || 'Wallet sign-in failed.', 'err');
            btn.disabled = false; btn.textContent = 'Try again';
        }
    }
    btn.addEventListener('click', function () { if (!btn.onclick) run(); });
    if (fromExt) document.getElementById('aiDesc').textContent = 'The Vantoris Suite extension needs a verified wallet for AI features. Sign a short message (no gas, no transaction) and the extension will be connected automatically.';
})();
