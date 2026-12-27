/*! Vantoris Intent Match — page hook. Runs in the page's main world, before the dapp, and pauses
 *  signing requests until the user has compared them with what they meant to do. */
(function () {
  'use strict';
  if (window.__vantorisIM) return;
  window.__vantorisIM = true;
  const IM = window.VantorisIntentMatch;
  if (!IM) return;

  const WATCH = new Set(['eth_sendtransaction', 'eth_signtypeddata', 'eth_signtypeddata_v3', 'eth_signtypeddata_v4', 'personal_sign', 'eth_sign']);
  const MARK = Symbol.for('vantoris.im.wrapped');
  const FA = /^fa\b/i.test(navigator.language || '');
  const S = FA ? {
    title: 'Vantoris Intent Match', ask: 'این سایت می‌خواد کیف‌پولت چیزی رو امضا کنه. دقیقاً می‌خوای چه کار کنی؟',
    ph: 'مثلاً: مینت رایگان، ارسال ۰٫۱ ETH به 0x…', check: 'بررسی', cont: 'ادامه در کیف‌پول', anyway: 'با این حال امضا می‌کنم',
    reject: 'رد درخواست', back: 'تغییر خواسته', does: 'این درخواست چه کار می‌کنه', why: 'دلایل', site: 'سایت',
    chips: ['مینت', 'سواپ', 'ارسال', 'ورود به سایت', 'دریافت ایردراپ', 'فروش NFT', 'خرید', 'استیک'], match: 'همخوانی', safety: 'ایمنی',
    confirm: 'مطمئنی؟ این درخواست با چیزی که گفتی همخوانی نداره.',
  } : {
    title: 'Vantoris Intent Match', ask: 'This site wants your wallet to sign something. What are you trying to do?',
    ph: 'e.g. Free mint, send 0.1 ETH to 0x…', check: 'Check', cont: 'Continue to wallet', anyway: 'Sign anyway',
    reject: 'Reject request', back: 'Change intent', does: 'What this request does', why: 'Why', site: 'Site',
    chips: ['Mint', 'Swap', 'Send', 'Sign in', 'Claim airdrop', 'List NFT', 'Buy', 'Stake'], match: 'MATCH', safety: 'SAFETY',
    confirm: 'Are you sure? This request does not match what you said.',
  };

  // ── provider wrapping ───────────────────────────────────────────────────
  let queue = Promise.resolve();
  function guard(method, params) {
    // one dialog at a time
    const run = () => review(method, params);
    const p = queue.then(run, run);
    queue = p.catch(() => {});
    return p;
  }
  function rejection() {
    const e = new Error('User rejected the request (Vantoris Intent Match).');
    e.code = 4001; return e;
  }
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
  window.addEventListener('eip6963:announceProvider', (ev) => { try { wrap(ev.detail && ev.detail.provider); } catch (_) {} });

  // ── review dialog ───────────────────────────────────────────────────────
  const KEY = 'vantoris_im_intent';
  function review(method, params) {
    return new Promise((resolve) => {
      const host = document.createElement('div');
      host.style.cssText = 'all:initial;position:fixed;inset:0;z-index:2147483647;';
      const root = host.attachShadow({ mode: 'closed' });
      root.innerHTML = '<style>' + CSS + '</style><div class="bg"><div class="card" dir="' + (FA ? 'rtl' : 'ltr') + '" role="dialog" aria-modal="true">' +
        '<div class="hd"><img alt="" src="' + LOGO + '"><div><b>' + S.title + '</b><small>' + S.site + ': ' + esc(location.hostname) + ' · ' + esc(method) + '</small></div></div>' +
        '<div class="bd" id="bd"></div></div></div>';
      (document.documentElement || document.body).appendChild(host);
      const bd = root.getElementById('bd');
      const done = (ok) => { host.remove(); resolve(ok); };
      let prev = ''; try { prev = sessionStorage.getItem(KEY) || ''; } catch (_) {}

      function askStep() {
        bd.innerHTML = '<p class="q">' + S.ask + '</p><div class="chips">' + S.chips.map((c) => '<button class="chip">' + c + '</button>').join('') + '</div>' +
          '<input id="in" maxlength="200" placeholder="' + esc(S.ph) + '" value="' + esc(prev) + '"><div class="row"><button class="ghost" id="rj">' + S.reject + '</button><button class="pri" id="ck">' + S.check + '</button></div>';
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
        try { a = IM.analyze({ intent, request: { method, params }, lang: FA || /[\u0600-\u06FF]/.test(intent) ? 'fa' : 'en' }); }
        catch (e) { a = { verdict: 'check', verdictText: FA ? 'قابل بررسی نیست' : 'Could not decode this request', safety: 40, score: null, actions: [], reasons: [] }; }
        const val = a.score != null ? a.score : a.safety;
        const icon = { good: '✓', bad: '!', info: 'i' };
        bd.innerHTML = '<div class="top"><div class="ring ' + a.verdict + '" style="--p:' + val + '"><b>' + val + '<small>' + (a.score != null ? S.match : S.safety) + '</small></b></div>' +
          '<div class="vd ' + a.verdict + '">' + esc(a.verdictText) + '</div></div>' +
          (a.actions.length ? '<div class="h">' + S.does + '</div>' + a.actions.map((x) => '<div class="it"><span class="d r' + x.risk + '"></span><span>' + esc(x.text) + '</span></div>').join('') : '') +
          (a.reasons.length ? '<div class="h">' + S.why + '</div>' + a.reasons.map((r) => '<div class="it ' + r.level + '"><i>' + icon[r.level] + '</i><span>' + esc(r.text) + '</span></div>').join('') : '') +
          '<div class="row"><button class="link" id="bk">' + S.back + '</button>' +
          (a.verdict === 'mismatch'
            ? '<button class="ghost" id="go">' + S.anyway + '</button><button class="pri" id="rj">' + S.reject + '</button>'
            : '<button class="ghost" id="rj">' + S.reject + '</button><button class="pri" id="go">' + S.cont + '</button>') + '</div>';
        root.getElementById('bk').addEventListener('click', askStep);
        root.getElementById('rj').addEventListener('click', () => done(false));
        root.getElementById('go').addEventListener('click', () => {
          if (a.verdict === 'mismatch' && !window.confirm(S.confirm)) return;
          done(true);
        });
      }
      askStep();
    });
  }
  function esc(s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  const LOGO = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 280"><path d="M140 20 235 75v110l-95 55-95-55V75z" fill="none" stroke="#132a35" stroke-width="34"/><path d="M140 20 235 75" stroke="#2bbf9b" stroke-width="34"/></svg>');
  const CSS = `
  *{box-sizing:border-box;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Tahoma,sans-serif}
  .bg{position:fixed;inset:0;background:rgba(10,20,26,.55);backdrop-filter:blur(3px);display:flex;align-items:center;justify-content:center;padding:16px}
  .card{width:100%;max-width:420px;max-height:92vh;overflow:auto;background:#fff;border-radius:20px;box-shadow:0 24px 60px rgba(0,0,0,.3);color:#132a35}
  .hd{display:flex;gap:12px;align-items:center;padding:16px 18px;border-bottom:1px solid #e6ecee}
  .hd img{width:30px;height:30px}.hd b{display:block;font-size:15px}.hd small{display:block;font-size:11.5px;color:#6b7c84;margin-top:2px;word-break:break-all}
  .bd{padding:16px 18px 18px}
  .q{margin:0 0 12px;font-size:14px;line-height:1.55}
  .chips{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:12px}
  .chip{border:1px solid #d9e2e5;background:#f5f8f9;border-radius:99px;padding:7px 12px;font-size:12.5px;cursor:pointer;color:#132a35}
  .chip:hover{border-color:#1e8f7a}
  input{width:100%;border:1px solid #d9e2e5;border-radius:12px;padding:11px 12px;font-size:14px;outline:none;color:#132a35;background:#fff}
  input:focus{border-color:#1e8f7a}
  .row{display:flex;gap:8px;margin-top:16px;align-items:center;flex-wrap:wrap}
  .row button{border-radius:99px;padding:10px 16px;font-size:13px;font-weight:600;cursor:pointer;border:1px solid transparent}
  .pri{background:linear-gradient(135deg,#0f5e63,#2bbf9b);color:#fff}
  .ghost{background:#f1f4f5;border-color:#d9e2e5!important;color:#132a35}
  .link{background:none;color:#6b7c84;width:100%;text-align:start;padding:0 2px!important;order:-1}
  .row .pri,.row .ghost{flex:1}
  .top{display:flex;gap:14px;align-items:center;margin-bottom:6px}
  .ring{--c:#167c63;width:70px;height:70px;border-radius:50%;flex-shrink:0;display:grid;place-items:center;background:conic-gradient(var(--c) calc(var(--p)*1%),#eef2f3 0)}
  .ring.check{--c:#9b6a1e}.ring.mismatch{--c:#b54440}
  .ring b{width:54px;height:54px;border-radius:50%;background:#fff;display:grid;place-items:center;align-content:center;font-size:19px;line-height:1}
  .ring small{display:block;font-size:8.5px;color:#6b7c84;letter-spacing:.05em;margin-top:3px;font-weight:600}
  .vd{font-weight:700;font-size:16px}.vd.match{color:#167c63}.vd.check{color:#9b6a1e}.vd.mismatch{color:#b54440}
  .h{font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:#6b7c84;margin:14px 0 6px}
  .it{display:flex;gap:9px;font-size:13px;line-height:1.5;padding:3px 0;overflow-wrap:anywhere}
  .it i{font-style:normal;width:14px;flex-shrink:0;text-align:center;font-weight:700}
  .it.good i{color:#167c63}.it.bad i{color:#b54440}.it.info i{color:#6b7c84}
  .d{width:8px;height:8px;border-radius:50%;margin-top:6px;flex-shrink:0;background:#167c63}.d.r1{background:#0f5e63}.d.r2{background:#9b6a1e}.d.r3{background:#b54440}
  `;
})();
