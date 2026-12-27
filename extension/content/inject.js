/*! Vantoris Suite — Intent Match page hook. Runs in the page's MAIN world at document_start, before
 *  the dapp, and pauses signing requests until the user has compared them with what they meant to do.
 *  Decoding and scoring run locally (lib/intent-match.js). Address risk scores come from the extension
 *  through a private event channel (content/bridge.js). Never touches keys: the wallet still signs. */
(function () {
  'use strict';
  if (window.__vantorisIM) return;
  window.__vantorisIM = true;
  const IM = window.VantorisIntentMatch;
  if (!IM) return;

  // Keep our own references so page scripts that patch these later cannot observe our channel.
  const _dispatch = EventTarget.prototype.dispatchEvent;
  const _add = EventTarget.prototype.addEventListener;
  const _remove = EventTarget.prototype.removeEventListener;
  const _CE = window.CustomEvent;
  const _parse = JSON.parse, _stringify = JSON.stringify;
  const _confirm = window.confirm.bind(window);
  const doc = document;

  // ── private channel to the isolated-world bridge ───────────────────────────
  const TOKEN = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
  let linked = false, helloAgain = true;
  const cfg = { intentMatch: true, autoScan: true };
  const waiting = new Map(); let seq = 0;
  function hello() { _dispatch.call(doc, new _CE('vantoris:hello', { detail: TOKEN })); }
  function onAck(ev) { if (ev.detail === TOKEN && !linked) { linked = true; _remove.call(doc, 'vantoris:ack', onAck, true); } }
  _add.call(doc, 'vantoris:ack', onAck, true);
  _add.call(doc, 'vantoris:ping', function onPing() { if (!linked && helloAgain) { helloAgain = false; hello(); } _remove.call(doc, 'vantoris:ping', onPing, true); }, true);
  _add.call(doc, 'vantoris:' + TOKEN + ':toPage', (ev) => {
    let m; try { m = _parse(String(ev.detail)); } catch (_) { return; }
    if (!m) return;
    if (m.type === 'settings') { cfg.intentMatch = m.intentMatch !== false; cfg.autoScan = m.autoScan !== false; }
    else if (m.type === 'scanResult' && waiting.has(m.id)) { const cb = waiting.get(m.id); waiting.delete(m.id); cb(m); }
    else if (m.type === 'sendTx') bridgeSend(m.id, m.tx);
  }, true);
  hello();
  function toExt(obj) { if (linked) _dispatch.call(doc, new _CE('vantoris:' + TOKEN + ':toExt', { detail: _stringify(obj) })); }
  function scanAddr(address) {
    return new Promise((resolve) => {
      if (!linked) return resolve({ ok: false, code: 'NO_BRIDGE' });
      const id = 's' + (++seq);
      const t = setTimeout(() => { waiting.delete(id); resolve({ ok: false, code: 'TIMEOUT' }); }, 45000);
      waiting.set(id, (m) => { clearTimeout(t); resolve(m); });
      toExt({ type: 'scan', id, address });
    });
  }

  // ── strings ────────────────────────────────────────────────────────────────
  const STR = {
    en: {
      title: 'Vantoris Intent Match', ask: 'This site wants your wallet to sign something. What are you trying to do?',
      ph: 'e.g. Free mint, send 0.1 ETH to 0x…', check: 'Check', cont: 'Continue to wallet', anyway: 'Sign anyway',
      reject: 'Reject request', back: 'Change intent', does: 'What this request does', why: 'Why', site: 'Site',
      chips: ['Mint', 'Swap', 'Send', 'Sign in', 'Claim airdrop', 'List NFT', 'Buy', 'Stake'], match: 'MATCH', safety: 'SAFETY',
      confirm: 'Are you sure? This request does not match what you said.', risk: 'Address risk (Vantoris Scanner)',
      checking: 'Checking…', riskBtn: 'Check address risk', cached: 'cached',
      role: { spender: 'Spender', recipient: 'Recipient', contract: 'Contract' },
      band: { Low: 'Low', Medium: 'Medium', High: 'High', Critical: 'Critical' },
      err: { RATE_DAY: 'Daily scan limit (40) reached.', RATE_MINUTE: 'Limit is 6 scans per minute. Try again shortly.', RATE_SERVER: 'Scanner rate limit reached.', NO_BRIDGE: 'Risk check is not available on this page.', TIMEOUT: 'The Scanner did not answer.', _: 'Risk check failed.' },
      fromTool: 'You started this request from Vantoris Txt2Txn.', lowNote: 'A low score means no known risk signals were found, not that the address is safe.',
      noWallet: 'No injected wallet was found on this tab.', wrongChain: 'The wallet did not switch network.',
    },
  };
  const BANDCOL = { Low: '#24a48d', Medium: '#d4a017', High: '#e07b39', Critical: '#e5484d' };
  const bandOf = (s) => s >= 80 ? 'Critical' : s >= 50 ? 'High' : s >= 25 ? 'Medium' : 'Low';

  // ── provider wrapping ──────────────────────────────────────────────────────
  const WATCH = new Set(['eth_sendtransaction', 'eth_signtypeddata', 'eth_signtypeddata_v3', 'eth_signtypeddata_v4', 'personal_sign', 'eth_sign']);
  const MARK = Symbol.for('vantoris.im.wrapped');
  let queue = Promise.resolve();
  function guard(method, params) {
    if (!cfg.intentMatch) return Promise.resolve(true);
    const run = () => review(method, params);
    const p = queue.then(run, run);
    queue = p.catch(() => {});
    return p;
  }
  function rejection() { const e = new Error('User rejected the request (Vantoris Intent Match).'); e.code = 4001; return e; }
  function wrap(provider) {
    if (!provider || typeof provider !== 'object' || provider[MARK]) return;
    try {
      const origRequest = typeof provider.request === 'function' ? provider.request.bind(provider) : null;
      if (origRequest) {
        provider.request = async function (args) {
          const m = String(args && args.method || '').toLowerCase();
          if (WATCH.has(m)) { const ok = await guard(m, (args && args.params) || []); if (!ok) throw rejection(); }
          return origRequest(args);
        };
      }
      for (const name of ['sendAsync', 'send']) {
        const orig = typeof provider[name] === 'function' ? provider[name].bind(provider) : null;
        if (!orig) continue;
        provider[name] = function (payload, cb) {
          const m = String(payload && payload.method || (typeof payload === 'string' ? payload : '')).toLowerCase();
          if (!WATCH.has(m)) return orig(payload, cb);
          const params = typeof payload === 'string' ? (Array.isArray(cb) ? cb : []) : (payload.params || []);
          if (typeof cb === 'function') {
            guard(m, params).then((ok) => ok ? orig(payload, cb) : cb(rejection(), { id: payload.id, jsonrpc: '2.0', error: { code: 4001, message: rejection().message } }));
            return;
          }
          return guard(m, params).then((ok) => { if (!ok) throw rejection(); return orig(payload, cb); });
        };
      }
      Object.defineProperty(provider, MARK, { value: true });
    } catch (_) { /* frozen provider: nothing we can do */ }
  }
  function hookWindowEthereum() {
    let cur = window.ethereum;
    if (cur) { wrap(cur); (cur.providers || []).forEach(wrap); }
    try {
      const d = Object.getOwnPropertyDescriptor(window, 'ethereum');
      if (!d || d.configurable) {
        Object.defineProperty(window, 'ethereum', {
          configurable: true, enumerable: true,
          get() { return cur; },
          set(v) { cur = v; wrap(v); (v && v.providers || []).forEach(wrap); },
        });
      }
    } catch (_) {}
    let n = 0; const t = setInterval(() => { if (window.ethereum) { wrap(window.ethereum); (window.ethereum.providers || []).forEach(wrap); } if (++n > 40) clearInterval(t); }, 250);
  }
  hookWindowEthereum();
  _add.call(window, 'eip6963:announceProvider', (ev) => { try { wrap(ev.detail && ev.detail.provider); } catch (_) {} });

  // ── Txt2Txn hand-off: a plain native transfer reviewed in the extension ───────
  let expected = null;   // {to, value, intent} — set only here, matched in review()
  async function bridgeSend(id, tx) {
    const S = STR.en;
    const reply = (o) => toExt(Object.assign({ type: 'txResult', id }, o));
    try {
      if (!tx || !/^0x[0-9a-fA-F]{40}$/.test(tx.to) || !/^0x[0-9a-fA-F]{1,64}$/.test(tx.value) || !/^0x[0-9a-fA-F]{1,12}$/.test(tx.chainId)) throw { code: 'BAD_TX', message: 'Invalid transfer.' };
      const p = window.ethereum;
      if (!p || typeof p.request !== 'function') throw { code: 'NO_WALLET', message: S.noWallet };
      const accts = await p.request({ method: 'eth_requestAccounts' });
      const from = accts && accts[0];
      if (!from) throw { code: 'NO_ACCOUNT', message: 'No account.' };
      let cid = String(await p.request({ method: 'eth_chainId' })).toLowerCase();
      const want = '0x' + parseInt(tx.chainId, 16).toString(16);
      if (parseInt(cid, 16) !== parseInt(want, 16)) {
        await p.request({ method: 'wallet_switchEthereumChain', params: [{ chainId: want }] });
        cid = String(await p.request({ method: 'eth_chainId' })).toLowerCase();
        if (parseInt(cid, 16) !== parseInt(want, 16)) throw { code: 'WRONG_CHAIN', message: S.wrongChain };
      }
      expected = { to: tx.to.toLowerCase(), value: BigInt(tx.value), intent: String(tx.intent || '').slice(0, 200) };
      const hash = await p.request({ method: 'eth_sendTransaction', params: [{ from, to: tx.to, value: tx.value }] });
      expected = null;
      reply({ ok: true, hash: String(hash) });
    } catch (e) {
      expected = null;
      const code = e && (e.code === 4001 || e.code === 'ACTION_REJECTED') ? 'REJECTED' : (e && typeof e.code === 'string' ? e.code : 'WALLET_ERROR');
      reply({ ok: false, code, message: String((e && (e.message || e.shortMessage)) || 'Wallet error').slice(0, 300) });
    }
  }
  function matchesExpected(method, params) {
    if (!expected || method !== 'eth_sendtransaction') return false;
    const t = (params && params[0]) || {};
    try { return String(t.to || '').toLowerCase() === expected.to && BigInt(t.value || 0) === expected.value && (!t.data || t.data === '0x'); } catch (_) { return false; }
  }

  // ── review dialog ──────────────────────────────────────────────────────────
  const KEY = 'vantoris_im_intent';
  function review(method, params) {
    return new Promise((resolve) => {
      const S = STR.en;
      const fromTool = matchesExpected(method, params) ? expected : null;
      const host = doc.createElement('div');
      host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
      const root = host.attachShadow({ mode: 'closed' });
      applyCss(root);
      root.innerHTML += '<div class="bg"><div class="card" dir="ltr" role="dialog" aria-modal="true">' +
        '<div class="hd"><div class="logo"></div><div><b>' + esc(S.title) + '</b><small>' + esc(S.site) + ': ' + esc(location.hostname) + ' · ' + esc(method) + '</small></div></div>' +
        (fromTool ? '<div class="tool">' + esc(S.fromTool) + '</div>' : '') +
        '<div class="bd" id="bd"></div></div></div>';
      (doc.documentElement || doc.body).appendChild(host);
      const bd = root.getElementById('bd');
      const done = (ok) => { host.remove(); resolve(ok); };
      let prev = ''; try { prev = sessionStorage.getItem(KEY) || ''; } catch (_) {}

      function askStep() {
        bd.innerHTML = '<p class="q">' + esc(S.ask) + '</p><div class="chips">' + S.chips.map((c) => '<button class="chip">' + esc(c) + '</button>').join('') + '</div>' +
          '<input id="in" maxlength="200" placeholder="' + esc(S.ph) + '" value="' + esc(prev) + '"><div class="row"><button class="ghost" id="rj">' + esc(S.reject) + '</button><button class="pri" id="ck">' + esc(S.check) + '</button></div>';
        const inp = root.getElementById('in');
        bd.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => { inp.value = c.textContent; check(); }));
        root.getElementById('ck').addEventListener('click', check);
        root.getElementById('rj').addEventListener('click', () => done(false));
        inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') check(); });
        setTimeout(() => inp.focus(), 30);
        function check() { prev = inp.value.trim(); try { sessionStorage.setItem(KEY, prev); } catch (_) {} resultStep(prev); }
      }
      function resultStep(intent) {
        let a;
        try { a = IM.analyze({ intent, request: { method, params }, lang: 'en' }); }
        catch (e) { a = { verdict: 'check', verdictText: 'Could not decode this request', safety: 40, score: null, actions: [], reasons: [] }; }
        const val = a.score != null ? a.score : a.safety;
        const icon = { good: '✓', bad: '!', info: 'i' };
        const targets = riskTargets(a, method, params);
        bd.innerHTML = '<div class="top"><div class="ring ' + esc(a.verdict) + '" id="ring"><b>' + esc(val) + '<small>' + esc(a.score != null ? S.match : S.safety) + '</small></b></div>' +
          '<div class="vd ' + esc(a.verdict) + '">' + esc(a.verdictText) + '</div></div>' +
          (a.actions.length ? '<div class="h">' + esc(S.does) + '</div>' + a.actions.map((x) => '<div class="it"><span class="d r' + (Number(x.risk) | 0) + '"></span><span>' + esc(x.text) + '</span></div>').join('') : '') +
          (a.reasons.length ? '<div class="h">' + esc(S.why) + '</div>' + a.reasons.map((r) => '<div class="it ' + esc(r.level) + '"><i>' + (icon[r.level] || 'i') + '</i><span>' + esc(r.text) + '</span></div>').join('') : '') +
          (targets.length ? '<div class="h">' + esc(S.risk) + '</div><div id="risk"></div>' : '') +
          '<div class="row"><button class="link" id="bk">' + esc(S.back) + '</button>' +
          (a.verdict === 'mismatch'
            ? '<button class="ghost" id="go">' + esc(S.anyway) + '</button><button class="pri" id="rj">' + esc(S.reject) + '</button>'
            : '<button class="ghost" id="rj">' + esc(S.reject) + '</button><button class="pri" id="go">' + esc(S.cont) + '</button>') + '</div>';
        root.getElementById('ring').style.setProperty('--p', String(Math.max(0, Math.min(100, Number(val) || 0))));
        root.getElementById('bk').addEventListener('click', askStep);
        root.getElementById('rj').addEventListener('click', () => done(false));
        root.getElementById('go').addEventListener('click', () => {
          if (a.verdict === 'mismatch' && !_confirm(S.confirm)) return;
          done(true);
        });
        if (targets.length) riskSection(root.getElementById('risk'), targets, S);
      }
      if (fromTool && fromTool.intent) { prev = fromTool.intent; resultStep(prev); } else askStep();
    });
  }

  function riskTargets(a, method, params) {
    const out = [];
    let self = '';
    const add = (addr, role) => {
      addr = String(addr || '').toLowerCase();
      if (!/^0x[0-9a-f]{40}$/.test(addr) || /^0x0{40}$/.test(addr) || addr === self || out.some((t) => t.a === addr)) return;
      out.push({ a: addr, role });
    };
    if (method === 'eth_sendtransaction') {
      const t = (params && params[0]) || {};
      self = String(t.from || '').toLowerCase();
      (a.actions || []).forEach((x) => { if (x.spender) add(x.spender, 'spender'); });
      (a.actions || []).forEach((x) => { if (x.recipient && x.kind !== 'native') add(x.recipient, 'recipient'); });
      add(t.to, t.data && t.data !== '0x' ? 'contract' : 'recipient');
    } else {
      (a.actions || []).forEach((x) => { if (x.spender) add(x.spender, 'spender'); });
      (a.actions || []).forEach((x) => { if (x.recipient) add(x.recipient, 'recipient'); });
    }
    return out.slice(0, 3);
  }
  function riskSection(box, targets, S) {
    const render = (t) => {
      let right;
      if (t.state === 'loading') right = '<span class="muted">' + esc(S.checking) + '</span>';
      else if (t.state === 'ok') {
        const band = t.data.band || bandOf(t.data.score);
        right = '<span class="pill" data-band="' + esc(band) + '">' + esc(t.data.score) + ' · ' + esc(S.band[band] || band) + '</span>';
      } else if (t.state === 'err') right = '<span class="muted">' + esc(S.err[t.code] || S.err._) + '</span>';
      else right = '';
      const top = t.state === 'ok' && t.data.top && t.data.top.length && t.data.score > 0 ? '<div class="sub">' + esc(t.data.top[0].label) + '</div>' : '';
      return '<div class="rk"><div class="rl"><span class="role">' + esc(S.role[t.role]) + '</span><code title="' + esc(t.a) + '">' + esc(t.a.slice(0, 8) + '…' + t.a.slice(-6)) + '</code>' + top + '</div><div>' + right + '</div></div>';
    };
    const paint = () => {
      box.innerHTML = targets.map(render).join('') + (targets.some((t) => !t.state) ? '<button class="ghost small" id="rb">' + esc(S.riskBtn) + '</button>' : '') +
        (targets.some((t) => t.state === 'ok') ? '<div class="sub">' + esc(S.lowNote) + '</div>' : '');
      box.querySelectorAll('.pill').forEach((p) => { p.style.setProperty('--c', BANDCOL[p.getAttribute('data-band')] || '#8fa6ab'); });
      const rb = box.querySelector('#rb'); if (rb) rb.addEventListener('click', run);
    };
    const run = () => {
      targets.forEach((t) => {
        t.state = 'loading';
        scanAddr(t.a).then((r) => { if (r.ok && r.data) { t.state = 'ok'; t.data = r.data; } else { t.state = 'err'; t.code = r.code; } paint(); });
      });
      paint();
    };
    if (cfg.autoScan && linked) run(); else paint();
  }

  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }

  const CSS = `
  *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Tahoma,"Vazirmatn",sans-serif}
  .bg{position:fixed;inset:0;background:rgba(4,12,18,.62);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:16px}
  .card{width:100%;max-width:430px;max-height:92vh;overflow:auto;background:#0f2433;border:1px solid #1f3d4c;border-radius:20px;box-shadow:0 24px 60px rgba(0,0,0,.5);color:#e6f2ef}
  .hd{display:flex;gap:12px;align-items:center;padding:16px 18px;border-bottom:1px solid #1f3d4c}
  .logo{width:30px;height:30px;flex-shrink:0;clip-path:polygon(50% 0,93% 25%,93% 75%,50% 100%,7% 75%,7% 25%);background:linear-gradient(135deg,#0d7775,#2bbf9b)}
  .hd b{display:block;font-size:15px}.hd small{display:block;font-size:11.5px;color:#8fa6ab;margin-top:2px;word-break:break-all}
  .tool{margin:12px 18px 0;padding:8px 12px;border-radius:10px;background:#123a3a;color:#9fe3d3;font-size:12.5px}
  .bd{padding:16px 18px 18px}
  .q{margin:0 0 12px;font-size:14px;line-height:1.6}
  .chips{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:12px}
  .chip{border:1px solid #2a4a59;background:#14303f;border-radius:99px;padding:7px 12px;font-size:12.5px;cursor:pointer;color:#e6f2ef}
  .chip:hover{border-color:#2bbf9b}
  input{width:100%;border:1px solid #2a4a59;border-radius:12px;padding:11px 12px;font-size:14px;outline:none;color:#e6f2ef;background:#0b1d2a}
  input:focus{border-color:#2bbf9b}
  .row{display:flex;gap:8px;margin-top:16px;align-items:center;flex-wrap:wrap}
  button{border-radius:99px;padding:10px 16px;font-size:13px;font-weight:600;cursor:pointer;border:1px solid transparent;font-family:inherit}
  .pri{background:linear-gradient(135deg,#0d7775,#2bbf9b);color:#fff}
  .ghost{background:#14303f;border-color:#2a4a59;color:#e6f2ef}
  .small{padding:6px 12px;font-size:12px;margin-top:6px}
  .link{background:none;color:#8fa6ab;width:100%;text-align:start;padding:0 2px;order:-1}
  .row .pri,.row .ghost{flex:1}
  .top{display:flex;gap:14px;align-items:center;margin-bottom:6px}
  .ring{--c:#2bbf9b;--p:0;width:70px;height:70px;border-radius:50%;flex-shrink:0;display:grid;place-items:center;background:conic-gradient(var(--c) calc(var(--p)*1%),#1f3d4c 0)}
  .ring.check{--c:#d4a017}.ring.mismatch{--c:#e5484d}
  .ring b{width:54px;height:54px;border-radius:50%;background:#0f2433;display:grid;place-items:center;align-content:center;font-size:19px;line-height:1}
  .ring small{display:block;font-size:8.5px;color:#8fa6ab;letter-spacing:.05em;margin-top:3px;font-weight:600}
  .vd{font-weight:700;font-size:16px}.vd.match{color:#2bbf9b}.vd.check{color:#e3b341}.vd.mismatch{color:#ff6b6f}
  .h{font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#8fa6ab;margin:14px 0 6px}
  .it{display:flex;gap:9px;font-size:13px;line-height:1.55;padding:3px 0;overflow-wrap:anywhere}
  .it i{font-style:normal;width:14px;flex-shrink:0;text-align:center;font-weight:700}
  .it.good i{color:#2bbf9b}.it.bad i{color:#ff6b6f}.it.info i{color:#8fa6ab}
  .d{width:8px;height:8px;border-radius:50%;margin-top:6px;flex-shrink:0;background:#2bbf9b}.d.r1{background:#4fa3c7}.d.r2{background:#e3b341}.d.r3{background:#ff6b6f}
  .rk{display:flex;justify-content:space-between;gap:10px;align-items:center;padding:7px 10px;border:1px solid #1f3d4c;border-radius:10px;margin-bottom:6px;font-size:12.5px}
  .rl{min-width:0}.role{color:#8fa6ab;margin-inline-end:6px}code{font-family:ui-monospace,Consolas,monospace;font-size:12px;direction:ltr;unicode-bidi:embed}
  .sub{color:#8fa6ab;font-size:11.5px;margin-top:2px}
  .pill{--c:#8fa6ab;display:inline-block;white-space:nowrap;padding:3px 9px;border-radius:99px;font-weight:700;font-size:12px;color:var(--c);border:1px solid var(--c)}
  .muted{color:#8fa6ab;font-size:12px}
  `;
  let sheet = null;
  function applyCss(root) {
    try {
      if (!sheet) { sheet = new CSSStyleSheet(); sheet.replaceSync(CSS); }
      root.adoptedStyleSheets = [sheet];
    } catch (_) {
      const st = doc.createElement('style'); st.textContent = CSS; root.appendChild(st);
    }
  }
})();
