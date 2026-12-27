/*! Vantoris Suite — address risk badges. Active on etherscan-family explorers by default and on any
 *  other site only after the user opts it in (Settings → this site), to save Scanner quota.
 *  Cached results show as a coloured dot; hovering or clicking an address shows its badge.
 *  A new scan only happens when the user presses "Check risk". */
(function () {
  'use strict';
  if (window.top !== window || window.__vantorisBadges) return;
  window.__vantorisBadges = true;

  const host = location.hostname.toLowerCase();
  const RE = /0x[a-fA-F0-9]{40}(?![a-fA-F0-9])/;
  let enabled = false, observer = null, tip = null, hideT = 0, showT = 0, curAddr = null;
  const seen = new WeakSet();

  function send(msg) {
    return new Promise((res) => {
      try { chrome.runtime.sendMessage(msg, (r) => { void chrome.runtime.lastError; res(r || { ok: false }); }); }
      catch (_) { res({ ok: false, code: 'EXT_RELOADED' }); }
    });
  }
  function readSettings() {
    try { chrome.storage.local.get('settings', (o) => { void chrome.runtime.lastError; apply(Object.assign({}, VS.DEFAULT_SETTINGS, (o && o.settings) || {})); }); }
    catch (_) {}
  }
  function apply(s) {
    const on = (s.badgesExplorers !== false && VS.hostIn(host, VS.EXPLORERS)) || VS.hostIn(host, s.badgeSites || []);
    if (on && !enabled) start();
    if (!on && enabled) stop();
  }
  try { chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.settings) readSettings(); }); } catch (_) {}

  const T = () => ({
    check: 'Check risk (1 scan)', checking: 'Checking…', risk: 'Risk', open: 'Details on Vantoris', cached: 'cached',
    err: { RATE_DAY: 'Daily scan limit reached.', RATE_MINUTE: 'Limit is 6 scans per minute.', RATE_SERVER: 'Scanner rate limit reached.', EXT_RELOADED: 'Extension updated; reload the page.', _: 'Risk check failed.' },
  });
  const bandTxt = (b) => b;

  // ── inline dots for addresses already in the cache (no quota used) ──────────
  function candidates() {
    const out = [];
    const els = document.querySelectorAll('a[href*="0x"], [data-clipboard-text^="0x"], [data-highlight-target^="0x"], [data-address^="0x"]');
    for (const el of els) {
      if (out.length >= 400) break;
      if (seen.has(el) || el.closest('[data-vantoris]')) continue;
      const a = addrOfEl(el, true);
      if (a) out.push([el, a.toLowerCase()]);
    }
    return out;
  }
  async function markCached() {
    if (!enabled) return;
    const c = candidates();
    if (!c.length) return;
    c.forEach(([el]) => seen.add(el));
    const r = await send({ type: 'cached', addresses: Array.from(new Set(c.map((x) => x[1]))) });
    if (!r || !r.ok || !enabled) return;
    for (const [el, a] of c) {
      const d = r.map && r.map[a];
      if (!d || !el.isConnected) continue;
      if (el.nextSibling && el.nextSibling.nodeType === 1 && el.nextSibling.hasAttribute('data-vantoris')) continue;
      const dot = document.createElement('span');
      dot.setAttribute('data-vantoris', 'dot');
      dot.title = 'Vantoris ' + T().risk + ': ' + d.score + ' (' + bandTxt(d.band) + ')';
      Object.assign(dot.style, { display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%', margin: '0 4px', verticalAlign: 'middle', cursor: 'pointer', background: VS.BAND_COLORS[d.band] || VS.BAND_COLORS.Unknown, boxShadow: '0 0 0 2px rgba(0,0,0,.08)' });
      dot.addEventListener('click', (e) => { e.preventDefault(); e.stopPropagation(); showTip(dot, a); });
      el.insertAdjacentElement('afterend', dot);
    }
  }
  let markT = 0;
  const scheduleMark = () => { clearTimeout(markT); markT = setTimeout(markCached, 1200); };

  // ── hover / click badge ──────────────────────────────────────────────────────
  function addrOfEl(el, strict) {
    let n = el;
    for (let i = 0; n && i < (strict ? 1 : 4); i++, n = n.parentElement) {
      if (n.nodeType !== 1 || n.hasAttribute('data-vantoris')) continue;
      const attrs = [n.getAttribute('data-clipboard-text'), n.getAttribute('data-highlight-target'), n.getAttribute('data-address'), n.tagName === 'A' ? n.getAttribute('href') : null, n.getAttribute('title')];
      for (const c of attrs) { const m = c && String(c).match(RE); if (m) return m[0]; }
      const t = n.textContent;
      if (t && t.length <= 90) { const m = t.match(RE); if (m) return m[0]; }
      if (strict) break;
    }
    return null;
  }
  function onOver(e) {
    const el = e.target;
    if (!(el instanceof Element) || el.closest('[data-vantoris]')) return;
    clearTimeout(showT);
    showT = setTimeout(() => { const a = addrOfEl(el, false); if (a) showTip(el, a.toLowerCase()); }, 450);
  }
  function onOut() { clearTimeout(showT); scheduleHide(); }
  function scheduleHide() { clearTimeout(hideT); hideT = setTimeout(hideTip, 500); }
  function hideTip() { if (tip) { tip.host.remove(); tip = null; curAddr = null; } }

  const CSS = `*{box-sizing:border-box;font-family:-apple-system,"Segoe UI",Roboto,Tahoma,sans-serif}
    .t{position:fixed;z-index:2147483647;min-width:230px;max-width:320px;background:#0f2433;color:#e6f2ef;border:1px solid #1f3d4c;border-radius:14px;padding:10px 12px;font-size:12.5px;line-height:1.5;box-shadow:0 12px 30px rgba(0,0,0,.35)}
    .h{display:flex;align-items:center;gap:8px;justify-content:space-between}
    .lg{display:flex;align-items:center;gap:6px;font-weight:700}.hx{width:14px;height:14px;clip-path:polygon(50% 0,93% 25%,93% 75%,50% 100%,7% 75%,7% 25%);background:linear-gradient(135deg,#0d7775,#2bbf9b)}
    code{display:block;font-family:ui-monospace,Consolas,monospace;font-size:11px;color:#8fa6ab;direction:ltr;text-align:left;margin:4px 0 6px;word-break:break-all}
    .p{--c:#8fa6ab;display:inline-block;padding:2px 9px;border-radius:99px;font-weight:700;color:var(--c);border:1px solid var(--c);white-space:nowrap}
    ul{margin:4px 0 0;padding-inline-start:16px;color:#c8d8d5}li{margin:1px 0}
    button{font:inherit;font-weight:600;border:0;border-radius:99px;padding:6px 12px;cursor:pointer;background:linear-gradient(135deg,#0d7775,#2bbf9b);color:#fff;margin-top:4px}
    a{color:#7fd8c4;text-decoration:none;font-size:11.5px;display:inline-block;margin-top:6px;margin-inline-start:8px}.m{color:#8fa6ab}.e{color:#ff8a8d}`;
  function makeTip() {
    const h = document.createElement('div');
    h.setAttribute('data-vantoris', 'tip');
    h.style.cssText = 'all:initial';
    const root = h.attachShadow({ mode: 'closed' });
    try { const sh = new CSSStyleSheet(); sh.replaceSync(CSS); root.adoptedStyleSheets = [sh]; }
    catch (_) { const st = document.createElement('style'); st.textContent = CSS; root.appendChild(st); }
    const box = document.createElement('div'); box.className = 't'; box.dir = 'ltr';
    root.appendChild(box);
    box.addEventListener('mouseenter', () => clearTimeout(hideT));
    box.addEventListener('mouseleave', scheduleHide);
    (document.body || document.documentElement).appendChild(h);
    return { host: h, box };
  }
  function place(anchor) {
    const r = anchor.getBoundingClientRect();
    const b = tip.box; const w = 300;
    let left = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    let top = r.bottom + 6;
    if (top + 170 > window.innerHeight) top = Math.max(8, r.top - 176);
    b.style.left = left + 'px'; b.style.top = top + 'px';
  }
  async function showTip(anchor, addr) {
    clearTimeout(hideT);
    if (tip && curAddr === addr) return;
    hideTip();
    tip = makeTip(); curAddr = addr; place(anchor);
    const r = await send({ type: 'cached', addresses: [addr] });
    if (!tip || curAddr !== addr) return;
    render(addr, r && r.ok && r.map ? r.map[addr] : null);
  }
  function render(addr, d, state, code) {
    if (!tip) return;
    const S = T(); const box = tip.box;
    box.textContent = '';
    const h = el('div', 'h'); const lg = el('div', 'lg'); lg.append(el('span', 'hx'), document.createTextNode('Vantoris'));
    h.append(lg);
    if (d) { const p = el('span', 'p', d.score + ' · ' + bandTxt(d.band)); p.style.setProperty('--c', VS.BAND_COLORS[d.band] || VS.BAND_COLORS.Unknown); h.append(p); }
    box.append(h, el('code', '', addr));
    if (d) {
      const tops = (d.top || []).filter((x) => x.points > 0).slice(0, 2);
      if (tops.length) { const ul = el('ul'); tops.forEach((x) => ul.append(el('li', '', x.label))); box.append(ul); }
      const ago = Math.max(1, Math.round((Date.now() - d.at) / 60000));
      box.append(el('div', 'm', 'Cached result, ' + ago + ' min ago'));
    } else if (state === 'loading') box.append(el('div', 'm', S.checking));
    else {
      if (state === 'err') box.append(el('div', 'e', S.err[code] || S.err._));
      const b = el('button', '', S.check);
      b.addEventListener('click', async () => {
        render(addr, null, 'loading');
        const r = await send({ type: 'scan', address: addr });
        if (curAddr !== addr) return;
        if (r && r.ok && r.slim) { render(addr, r.slim); scheduleMark(); } else render(addr, null, 'err', r && r.code);
      });
      box.append(b);
    }
    const a = el('a', '', S.open + ' ↗'); a.href = VS.SITE + '/scanner.html?address=' + addr; a.target = '_blank'; a.rel = 'noopener noreferrer';
    box.append(a);
  }
  function el(tag, cls, text) { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = String(text); return e; }

  function start() {
    enabled = true;
    document.addEventListener('mouseover', onOver, true);
    document.addEventListener('mouseout', onOut, true);
    window.addEventListener('scroll', hideTip, { passive: true, capture: true });
    observer = new MutationObserver(scheduleMark);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    markCached();
  }
  function stop() {
    enabled = false;
    document.removeEventListener('mouseover', onOver, true);
    document.removeEventListener('mouseout', onOut, true);
    window.removeEventListener('scroll', hideTip, true);
    if (observer) observer.disconnect();
    hideTip();
    document.querySelectorAll('[data-vantoris="dot"]').forEach((d) => d.remove());
  }
  readSettings();
})();
