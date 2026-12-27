/*! Vantoris Suite — isolated-world bridge between the page hook (content/inject.js, MAIN world)
 *  and the extension. The two sides agree on a random channel name before any page script runs,
 *  so the page cannot read or forge channel events by name. Only strings cross the boundary. */
(function () {
  'use strict';
  if (window.top !== window || window.__vantorisBridge) return;
  window.__vantorisBridge = true;

  let token = null;
  const pending = new Map();
  let seq = 0;

  function toPage(obj) {
    if (!token) return;
    document.dispatchEvent(new CustomEvent('vantoris:' + token + ':toPage', { detail: JSON.stringify(obj) }));
  }
  function onHello(ev) {
    if (token || typeof ev.detail !== 'string' || !/^[0-9a-f]{32}$/.test(ev.detail)) return;
    token = ev.detail;
    document.removeEventListener('vantoris:hello', onHello, true);
    document.addEventListener('vantoris:' + token + ':toExt', onExt, true);
    document.dispatchEvent(new CustomEvent('vantoris:ack', { detail: token }));
    pushSettings();
  }
  document.addEventListener('vantoris:hello', onHello, true);
  // if the page hook ran first, ask it to say hello again (it answers only once, before page scripts run)
  document.dispatchEvent(new CustomEvent('vantoris:ping'));

  function send(msg) {
    return new Promise((resolve) => {
      try { chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; resolve(r || { ok: false, code: 'NO_RESPONSE', message: 'Extension did not answer.' }); }); }
      catch (_) { resolve({ ok: false, code: 'EXT_RELOADED', message: 'Vantoris was updated. Reload the page.' }); }
    });
  }
  async function pushSettings() {
    const r = await send({ type: 'settings' });
    if (r && r.ok) {
      const s = r.settings;
      toPage({ type: 'settings', intentMatch: s.intentMatch !== false, autoScan: s.autoScan !== false });
    }
  }
  try {
    chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.settings) pushSettings(); });
  } catch (_) {}

  async function onExt(ev) {
    let m; try { m = JSON.parse(String(ev.detail)); } catch (_) { return; }
    if (!m || typeof m.type !== 'string') return;
    if (m.type === 'scan' && typeof m.address === 'string' && VS.isAddress(m.address)) {
      const r = await send({ type: 'scan', address: m.address });
      toPage({ type: 'scanResult', id: m.id, ok: !!(r && r.ok), data: r && r.slim, cached: r && r.cached, code: r && r.code, message: r && r.message });
    } else if (m.type === 'txResult' && pending.has(m.id)) {
      const cb = pending.get(m.id); pending.delete(m.id); cb(m);
    } else if (m.type === 'getSettings') {
      pushSettings();
    }
  }

  // AI sign-in hand-off fallback: only on https://www.vantoris.xyz/ai-auth, only from the page itself.
  if (location.origin === VS.SITE && /^\/ai-auth(\.html)?$/.test(location.pathname)) {
    window.addEventListener('message', async (ev) => {
      if (ev.source !== window || ev.origin !== VS.SITE || !ev.data || ev.data.type !== 'VANTORIS_AI_TOKEN') return;
      const p = ev.data.payload || {};
      const r = await send({ type: 'aiAuth:token', token: String(p.token || ''), address: String(p.address || ''), expiresAt: String(p.expiresAt || '') });
      window.postMessage({ type: 'VANTORIS_AI_TOKEN_ACK', ok: !!(r && r.ok) }, VS.SITE);
    });
  }

  // requests from the extension (panel → background → this tab)
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (sender.id !== chrome.runtime.id || !msg) return false;
    if (msg.type === 'vantoris:host') { sendResponse({ host: location.hostname }); return false; }
    if (msg.type === 'vantoris:sendTx') {
      if (!token) { sendResponse({ ok: false, code: 'NO_HOOK', message: 'The Vantoris page hook is not active on this tab. Reload the page.' }); return false; }
      const id = 'tx' + (++seq) + '-' + Date.now();
      const timer = setTimeout(() => { if (pending.has(id)) { pending.delete(id); sendResponse({ ok: false, code: 'TIMEOUT', message: 'No answer from the wallet within 5 minutes.' }); } }, 5 * 60 * 1000);
      pending.set(id, (r) => { clearTimeout(timer); sendResponse({ ok: !!r.ok, hash: r.hash, code: r.code, message: r.message }); });
      toPage({ type: 'sendTx', id, tx: msg.tx });
      return true;
    }
    return false;
  });
})();
