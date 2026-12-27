/*! Vantoris Suite — popup / side panel. Every string from the network or the user is escaped
 *  (VU.esc / textContent) before it reaches the DOM. Network calls go through the service worker. */
(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const esc = VU.esc;
  const IS_SIDE = document.body.classList.contains('side');
  let settings = Object.assign({}, VS.DEFAULT_SETTINGS);
  const L = VI18N.en;
  let windowId = null;

  const bg = (msg) => new Promise((resolve) => {
    try { chrome.runtime.sendMessage(msg, (r) => { const e = chrome.runtime.lastError; resolve(r || { ok: false, code: 'ERROR', message: e ? e.message : 'No response' }); }); }
    catch (e) { resolve({ ok: false, code: 'ERROR', message: String(e && e.message || e) }); }
  });
  function errText(r) {
    const f = r && L.err[r.code];
    if (typeof f === 'function') return r.code === 'AI_ORIGIN' ? f(r.origin || ('chrome-extension://' + chrome.runtime.id)) : f(r.wait);
    if (f) return f;
    return (r && r.message) || L.err.generic;
  }
  const copyLbl = () => 'Copy';
  const bandName = (b) => L.bands[b] || b;
  const bandColor = (b) => VS.BAND_COLORS[b] || VS.BAND_COLORS.Unknown;
  function status(el, kind, text, spin) {
    el.innerHTML = '<div class="status ' + (kind || '') + '">' + (spin ? '<span class="spinner"></span>' : '') + esc(text) + '</div>';
  }
  function wireCopy(root) {
    root.querySelectorAll('.copy-btn').forEach((b) => b.addEventListener('click', () => {
      const code = b.closest('pre').querySelector('.pre-code').textContent;
      navigator.clipboard.writeText(code).then(() => { const o = b.textContent; b.textContent = L.copied; setTimeout(() => { b.textContent = o; }, 1400); });
    }));
  }
  function setBusy(btn, busy, label) { btn.classList.toggle('loading', busy); btn.disabled = busy; if (label) btn.textContent = label; }

  // ── i18n ───────────────────────────────────────────────────────────────────
  const pick = (path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), L);
  function applyI18n() {
    document.documentElement.lang = 'en';
    document.querySelectorAll('[data-t]').forEach((el) => { const v = pick(el.getAttribute('data-t')); if (typeof v === 'string') el.textContent = v; });
    document.querySelectorAll('[data-tp]').forEach((el) => { const v = pick(el.getAttribute('data-tp')); if (typeof v === 'string') el.placeholder = v; });
    document.querySelectorAll('[data-tt]').forEach((el) => { const v = pick(el.getAttribute('data-tt')); if (typeof v === 'string') el.title = v; });
  }

  // ── tabs ───────────────────────────────────────────────────────────────────
  function showTab(name) {
    document.querySelectorAll('.tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
    document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + name));
    if (name === 'watch') renderWatch();
    if (name === 'set') renderSettings();
    if (typeof renderAi === 'function') renderAi();
    try { chrome.storage.local.set({ lastTab: name }); } catch (_) {}
  }
  document.querySelectorAll('.tab').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

  // side panel
  $('openSide').addEventListener('click', () => {
    if (windowId == null || !chrome.sidePanel) return;
    chrome.sidePanel.open({ windowId }).then(() => window.close()).catch(() => {});
  });
  if (IS_SIDE) $('openSide').classList.add('hidden');

  async function activeTab() {
    const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    return tabs && tabs[0];
  }

  // ═══ SCANNER ══════════════════════════════════════════════════════════════
  let lastScan = null;
  $('scanForm').addEventListener('submit', (e) => { e.preventDefault(); runScan($('scanIn').value, false); });
  async function runScan(target, force) {
    target = String(target || '').trim();
    const out = $('scanOut');
    if (!VS.isAddress(target) && !VS.isEns(target)) { status(out, 'err', L.err.BAD_ADDRESS); return; }
    $('scanIn').value = target;
    try { chrome.storage.local.set({ lastScanTarget: target }); } catch (_) {}
    setBusy($('scanBtn'), true);
    status(out, '', L.scanning, true);
    const r = await bg({ type: 'scan', address: target, force: !!force });
    setBusy($('scanBtn'), false, L.scanBtn);
    if (!r.ok) { status(out, 'err', errText(r)); return; }
    lastScan = r.data;
    renderScan(r.data, r.cached, r.at);
  }
  function fmtUsd(n) { return n == null || !isFinite(n) ? '—' : '$' + Number(n).toLocaleString('en-US', { maximumFractionDigits: n >= 100 ? 0 : 2 }); }
  function renderScan(d, cached, at) {
    const out = $('scanOut');
    const score = Math.max(0, Math.min(100, Number(d.risk && d.risk.score) || 0));
    const band = (d.risk && d.risk.band) || VS.bandOf(score);
    const factors = ((d.risk && d.risk.factors) || []).slice().sort((a, b) => (b.points || 0) - (a.points || 0));
    const chains = (d.chains || []).slice().sort((a, b) => (b.usd || 0) - (a.usd || 0) || (b.txCount || 0) - (a.txCount || 0));
    const approvals = d.approvals || [];
    const mins = Math.max(0, Math.round((Date.now() - (at || Date.now())) / 60000));
    let h = '<div class="res">' +
      '<div class="gauge-row"><div class="gauge" id="g"><b>' + esc(score) + '<small>' + esc(L.riskScore) + '</small></b></div>' +
      '<div><div class="band" id="gb">' + esc(bandName(band)) + '</div>' +
      (d.ens ? '<div class="meta">' + esc(L.ensLabel) + ': ' + esc(d.ens) + '</div>' : '') +
      '<div class="addr">' + esc(d.address) + '</div>' +
      '<div class="meta">' + esc(cached ? L.cachedAt(mins) : L.freshAt) + '</div></div></div>';
    h += '<div class="sec"><h3>' + esc(L.factors) + '</h3>' + (factors.length ? factors.map((f) =>
      '<div class="factor"><div>' + esc(f.label || f.key) + (f.detail ? '<small>' + esc(f.detail) + '</small>' : '') + '</div><span class="pts">+' + esc(f.points || 0) + '</span></div>').join('')
      : '<p class="fine">' + esc(L.noFactors) + '</p>') + '</div>';
    if (chains.length) {
      h += '<div class="sec"><h3>' + esc(L.balances) + '</h3><table><thead><tr><th>' + esc(L.chain) + '</th><th>' + esc(L.usd) + '</th><th>' + esc(L.txs) + '</th></tr></thead><tbody>' +
        chains.map((c) => {
          const nat = c.native && c.native.amount != null ? ' <span class="meta">' + esc(Number(c.native.amount).toLocaleString('en-US', { maximumFractionDigits: 5 })) + ' ' + esc(c.native.symbol || '') + '</span>' : '';
          const idle = !(c.usd > 0) && !(c.txCount > 0);
          return '<tr' + (idle ? ' class="idle"' : '') + '><td>' + esc(c.name || c.chain) + nat + '</td><td class="num">' + esc(fmtUsd(c.usd)) + '</td><td class="num">' + esc(c.txCount == null ? '—' : c.txCount) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    h += '<div class="sec"><h3>' + esc(L.approvals) + '</h3>' + (approvals.length ? '<table><thead><tr><th>' + esc(L.token) + '</th><th>' + esc(L.spender) + '</th><th></th></tr></thead><tbody>' +
      approvals.map((a) => {
        const kind = a.kind === 'nft-all' ? L.allNfts : a.unlimited ? L.unlimited : L.limited;
        const r = String(a.risk || 'low');
        const rc = { low: VS.BAND_COLORS.Low, medium: VS.BAND_COLORS.Medium, high: VS.BAND_COLORS.High, critical: VS.BAND_COLORS.Critical }[r.toLowerCase()] || VS.BAND_COLORS.Unknown;
        return '<tr><td>' + esc(a.tokenName || VS.short(a.token)) + '<div class="meta">' + esc(a.chainName || '') + ' · ' + esc(kind) + '</div></td>' +
          '<td><span class="mono" title="' + esc(a.spender) + '">' + esc(a.spenderName || VS.short(a.spender)) + '</span></td>' +
          '<td><span class="pill" data-c="' + esc(rc) + '">' + esc(r) + '</span></td></tr>';
      }).join('') + '</tbody></table>' : '<p class="fine">' + esc(L.noApprovals) + '</p>') + '</div>';
    const addr = VS.isAddress(d.address) ? d.address : '';
    h += '<div class="acts"><button class="btn pri" type="button" id="scWatch">' + esc(L.addWatch) + '</button>' +
      '<button class="btn ghost" type="button" id="scRescan">' + esc(L.rescan) + '</button>' +
      (addr ? '<a class="btn ghost" target="_blank" rel="noopener noreferrer" href="' + esc(VS.SITE + '/scanner.html?address=' + addr) + '">' + esc(L.openSite) + ' ↗</a>' +
        '<a class="btn ghost" target="_blank" rel="noopener noreferrer" href="' + esc('https://revoke.cash/address/' + addr) + '">' + esc(L.revokeCash) + ' ↗</a>' : '') + '</div>' +
      '<div id="scMsg" class="msg"></div><p class="fine">' + esc((d.risk && d.risk.disclaimer) || L.disclaimer) + '</p></div>';
    out.innerHTML = h;
    const g = $('g'); g.style.setProperty('--p', String(score)); g.style.setProperty('--c', bandColor(band));
    $('gb').style.setProperty('--c', bandColor(band));
    out.querySelectorAll('.pill[data-c]').forEach((p) => p.style.setProperty('--c', p.getAttribute('data-c')));
    $('scRescan').addEventListener('click', () => runScan(d.ens || d.address, true));
    $('scWatch').addEventListener('click', async () => {
      const r = await bg({ type: 'watch:add', address: d.address, label: d.ens || '' });
      const m = $('scMsg'); m.className = 'msg ' + (r.ok ? 'ok' : 'err');
      m.textContent = r.ok ? (r.already ? '✓' : '✓ ' + L.addWatch) : errText(r);
    });
  }

  // ═══ ASSISTANT ════════════════════════════════════════════════════════════
  const chatLog = [];
  const CHAT_PROMPT = 'You are Vantoris, an AI assistant for Web3: blockchains, wallets, gas, tokens, DeFi concepts and smart contracts. Answer clearly and concisely, in the language the user writes in. Do not give financial advice or guarantee safety. When a question involves sending funds, remind the user to verify the asset, amount, network and recipient before signing.\n\nUser message:\n';
  function addBubble(role, text, isErr) {
    const b = document.createElement('div');
    b.className = 'bubble ' + role + (isErr ? ' err' : '');
    if (role === 'ai' && !isErr) { b.innerHTML = VU.renderMarkdown(text, copyLbl()); wireCopy(b); }
    else b.textContent = text;
    $('chatLog').appendChild(b); $('chatLog').scrollTop = $('chatLog').scrollHeight;
    return b;
  }
  function saveChat() { try { chrome.storage.local.set({ chatLog: chatLog.slice(-30) }); } catch (_) {} }
  const chatIn = $('chatIn'), chatBtn = $('chatBtn');
  chatIn.addEventListener('input', () => { chatBtn.disabled = !chatIn.value.trim(); });
  chatIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!chatBtn.disabled) chatGo(); } });
  chatBtn.addEventListener('click', chatGo);
  $('chatClear').addEventListener('click', () => { chatLog.length = 0; $('chatLog').textContent = ''; saveChat(); });
  async function chatGo() {
    const msg = chatIn.value.trim(); if (!msg) return;
    chatIn.value = ''; chatBtn.disabled = true;
    addBubble('user', msg); chatLog.push({ role: 'user', text: msg });
    const wait = addBubble('ai', L.thinking, true); wait.classList.remove('err'); wait.classList.add('meta');
    const r = await bg({ type: 'ai', model: 'general_assistant', question: CHAT_PROMPT + msg });
    wait.remove();
    if (r.ok) { addBubble('ai', r.text || 'No response'); chatLog.push({ role: 'ai', text: r.text || '' }); }
    else addBubble('ai', errText(r), true);
    saveChat();
  }

  // ═══ TXT2TXN ══════════════════════════════════════════════════════════════
  const txnIn = $('txnIn'), txnBtn = $('txnBtn');
  txnIn.addEventListener('input', () => { txnBtn.disabled = !txnIn.value.trim(); });
  txnIn.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!txnBtn.disabled) txnGo(); } });
  txnBtn.addEventListener('click', txnGo);
  async function txnGo() {
    const msg = txnIn.value.trim(); if (!msg) return;
    const out = $('txnOut');
    setBusy(txnBtn, true);
    status(out, '', L.parsing, true);
    let intent = null, aiText = '';
    const quick = VU.localParse(msg);
    if (quick && quick.action && (quick.action !== 'transfer' || (quick.amount && quick.to))) intent = quick;
    else {
      const r = await bg({ type: 'ai', model: 'general_assistant', question: VU.TX_SYSTEM_PROMPT + '\n\nUser message:\n' + msg });
      if (!r.ok) { if (quick && quick.action) intent = quick; else { setBusy(txnBtn, false, L.parse); status(out, 'err', errText(r)); return; } }
      else {
        aiText = r.text || '';
        intent = VU.extractJson(aiText);
        if (!intent || !intent.action) intent = quick;
      }
    }
    setBusy(txnBtn, false, L.parse);
    if (!intent || !intent.action) {
      if (aiText) { out.innerHTML = '<div class="md">' + VU.renderMarkdown(aiText, copyLbl()) + '</div>'; wireCopy(out); }
      else status(out, 'err', L.notUnderstood);
      return;
    }
    intent.action = String(intent.action).toLowerCase();
    if (intent.action === 'send') intent.action = 'transfer';
    if (intent.action !== 'transfer') { status(out, 'err', L.unsupported(intent.action[0].toUpperCase() + intent.action.slice(1))); return; }
    buildTxCard(intent, msg);
  }

  async function buildTxCard(intent, original) {
    const out = $('txnOut');
    const net0 = VU.networkFromText(intent.chain || '') || VU.networkFromText(VU.latinDigits(original));
    const token = String(intent.token || (net0 ? net0.native : 'ETH')).toUpperCase().replace(/[^A-Z]/g, '') || 'ETH';
    const amount = String(intent.amount == null ? '' : intent.amount).replace(',', '.');
    let to = String(intent.to || '').trim().replace(/[.,!?؟]$/, '');
    const plan = { amount, token, to, resolved: null, net: net0 };
    out.innerHTML = '<div class="tx"><h3>' + esc(L.review) + '</h3>' +
      '<div class="amt" id="txAmt"></div>' +
      '<div class="kv"><span class="k">' + esc(L.to) + '</span><span class="v"><span class="addr" id="txTo"></span><div class="note" id="txToNote"></div></span></div>' +
      '<div class="kv"><span class="k">' + esc(L.network) + '</span><span class="v"><select id="txNet"><option value="">' + esc(L.choose) + '</option>' +
        VU.NETWORKS.map((n) => '<option value="' + esc(n.key) + '">' + esc(n.name + ' · ' + n.native) + '</option>').join('') + '</select></span></div>' +
      '<div class="kv"><span class="k">' + esc(L.from) + '</span><span class="v">' + esc(L.fromWallet) + '</span></div>' +
      '<div class="kv"><span class="k">' + esc(L.recipientRisk) + '</span><span class="v" id="txRisk"></span></div>' +
      '<div id="txErr" class="note bad"></div>' +
      '<div class="acts"><button class="btn pri" type="button" id="txSend">' + esc(L.sendTab) + '</button><button class="btn ghost" type="button" id="txApp">' + esc(L.openApp) + ' ↗</button></div>' +
      '<div id="txStatus"></div></div>';
    $('txAmt').textContent = (amount || '?') + ' ';
    const sm = document.createElement('small'); sm.textContent = token; $('txAmt').appendChild(sm);
    if (net0) $('txNet').value = net0.key;
    $('txNet').addEventListener('change', () => { plan.net = VU.networkFromText($('txNet').value); validate(); });

    const riskBox = $('txRisk');
    const showRisk = (s) => {
      riskBox.innerHTML = '<span class="pill" id="txPill">' + esc(s.score) + ' · ' + esc(bandName(s.band)) + '</span>';
      $('txPill').style.setProperty('--c', bandColor(s.band));
    };
    const scanRecipient = async (target) => {
      riskBox.innerHTML = '<span class="meta">…</span>';
      const r = await bg({ type: 'scan', address: target });
      if (r.ok) {
        const d = r.data; showRisk({ score: d.risk.score, band: d.risk.band || VS.bandOf(d.risk.score) });
        if (VS.isEns(target) && VS.isAddress(d.address)) { plan.resolved = d.address; renderTo(); validate(); }
      } else riskBox.innerHTML = '<span class="note bad">' + esc(errText(r)) + '</span>';
    };
    function renderTo() {
      const toEl = $('txTo'), note = $('txToNote');
      if (plan.resolved) { toEl.textContent = plan.resolved; note.className = 'note good'; note.textContent = plan.to + ' · ' + L.ensResolved; return; }
      toEl.textContent = plan.to || '—';
      if (VS.isAddress(plan.to)) {
        const cs = VU.checksumOk(plan.to);
        note.className = 'note ' + (cs === true ? 'good' : cs === 'unchecked' ? 'warn' : 'bad');
        note.textContent = cs === true ? L.csOk : cs === 'unchecked' ? L.csNone : L.csBad;
      } else note.textContent = '';
    }
    renderTo();
    // ENS needs the Scanner to resolve; plain addresses are checked only on request (saves quota)
    if (VS.isEns(plan.to)) scanRecipient(plan.to.toLowerCase());
    else if (VS.isAddress(plan.to)) {
      const c = await bg({ type: 'cached', addresses: [plan.to] });
      const hit = c.ok && c.map && c.map[plan.to.toLowerCase()];
      if (hit) showRisk(hit);
      else { riskBox.innerHTML = '<button class="btn ghost" type="button" id="txRiskBtn">' + esc(L.checkRisk) + '</button>'; $('txRiskBtn').addEventListener('click', () => scanRecipient(plan.to)); }
    } else riskBox.textContent = '—';

    function validate() {
      const errEl = $('txErr'); let err = '';
      const dest = plan.resolved || plan.to;
      let wei = null;
      try { if (!plan.amount || plan.amount === 'all' || Number(plan.amount) <= 0) throw 0; wei = VU.parseUnits(plan.amount, 18); if (wei <= 0n) throw 0; } catch (_) { err = L.errAmount; }
      if (!err && !VS.isAddress(dest)) err = VS.isEns(dest) ? '' : L.errTo;
      if (!err && VS.isAddress(dest) && /^0x0{40}$/i.test(dest)) err = L.errZero;
      if (!err && VS.isAddress(dest) && !plan.resolved && VU.checksumOk(dest) === false) err = L.csBad;
      if (!err && !plan.net) err = L.errNet;
      if (!err && plan.net && plan.token !== plan.net.native) err = L.errToken(plan.token, plan.net.name);
      errEl.textContent = err;
      $('txSend').disabled = !!err || !VS.isAddress(dest);
      return err ? null : { to: dest, wei, net: plan.net };
    }
    validate();

    $('txApp').addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(original); } catch (_) {}
      $('txStatus').innerHTML = '<div class="status ok">' + esc(L.appCopied) + '</div>';
      chrome.tabs.create({ url: VS.SITE + '/app.html#txn' });
    });
    $('txSend').addEventListener('click', async () => {
      const v = validate(); if (!v) return;
      const tab = await activeTab();
      if (!tab || tab.id == null) { status($('txStatus'), 'err', L.errNoTab); return; }
      const btn = $('txSend'); setBusy(btn, true);
      status($('txStatus'), '', L.txnWait, true);
      const intentText = 'Send ' + plan.amount + ' ' + v.net.native + ' to ' + v.to;
      const r = await bg({ type: 'sendTxOnTab', tabId: tab.id, tx: { to: v.to, value: '0x' + v.wei.toString(16), chainId: '0x' + v.net.id.toString(16), intent: intentText } });
      setBusy(btn, false, L.sendTab);
      if (r.ok) {
        const st = $('txStatus');
        st.innerHTML = '<div class="status ok">' + esc(L.txnSent) + ' <span class="mono">' + esc(r.hash) + '</span> <span id="txLink"></span></div>';
        const last = await new Promise((res) => chrome.storage.local.get('lastTx', (o) => res(o.lastTx)));
        if (last && last.hash === r.hash && last.link && /^https:\/\//.test(last.link)) {
          const a = document.createElement('a'); a.href = last.link; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.textContent = L.viewTx + ' ↗'; $('txLink').appendChild(a);
        }
      } else status($('txStatus'), 'err', errText(r));
    });
  }

  // ═══ GENERATOR ════════════════════════════════════════════════════════════
  let lastCode = '';
  const genIn = $('genIn'), genBtn = $('genBtn');
  const genSync = () => { $('genCount').textContent = genIn.value.length + ' / 4000'; genBtn.disabled = !genIn.value.trim(); };
  genIn.addEventListener('input', genSync);
  genBtn.addEventListener('click', async () => {
    const q = genIn.value.trim(); if (!q) return;
    setBusy(genBtn, true, L.generating); $('genOut').textContent = ''; $('genActs').classList.add('hidden');
    const r = await bg({ type: 'ai', model: 'smart_contract_generator', question: q });
    setBusy(genBtn, false, L.genBtn); genBtn.disabled = !genIn.value.trim();
    if (!r.ok) { status($('genOut'), 'err', errText(r)); return; }
    $('genOut').innerHTML = VU.renderMarkdown(r.text, copyLbl()); wireCopy($('genOut'));
    lastCode = VU.firstSolidity(r.text);
    if (lastCode) $('genActs').classList.remove('hidden');
  });
  $('genDl').addEventListener('click', () => {
    const name = (lastCode.match(/contract\s+([A-Za-z_]\w*)/) || [, 'Contract'])[1];
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([lastCode], { type: 'text/plain' }));
    a.download = name + '.sol'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  });
  $('genToAudit').addEventListener('click', () => { $('audIn').value = lastCode; $('audIn').dispatchEvent(new Event('input')); showTab('audit'); });

  // ═══ AUDIT ════════════════════════════════════════════════════════════════
  let lastReport = '';
  const audIn = $('audIn'), audBtn = $('audBtn');
  audIn.addEventListener('input', () => { $('audCount').textContent = audIn.value.length + ' / 60000'; audBtn.disabled = !audIn.value.trim(); });
  audBtn.addEventListener('click', async () => {
    const code = audIn.value.trim(); if (!code) return;
    setBusy(audBtn, true, L.auditing); $('audOut').textContent = ''; $('audActs').classList.add('hidden');
    const r = await bg({ type: 'ai', model: 'smart_contract_auditor', question:
      'Audit the following Solidity smart contract. Give an overall score out of 100, then list findings grouped by severity (critical, high, medium, low, informational) with the affected function and a concrete fix, then gas optimisations.\n\n' + code });
    setBusy(audBtn, false, L.audBtn); audBtn.disabled = !audIn.value.trim();
    if (!r.ok) { status($('audOut'), 'err', errText(r)); return; }
    lastReport = r.text || '';
    $('audOut').innerHTML = VU.renderMarkdown(lastReport, copyLbl()); wireCopy($('audOut'));
    $('audActs').classList.remove('hidden');
  });
  $('audCopy').addEventListener('click', () => navigator.clipboard.writeText(lastReport).then(() => { const b = $('audCopy'); b.textContent = L.copied; setTimeout(() => { b.textContent = L.copyReport; }, 1400); }));

  // ═══ WATCHLIST ════════════════════════════════════════════════════════════
  $('watchForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const a = $('watchIn').value.trim(), label = $('watchLabel').value.trim();
    const m = $('watchMsg');
    if (!VS.isAddress(a) && !VS.isEns(a)) { m.className = 'msg err'; m.textContent = L.err.BAD_ADDRESS; return; }
    const r = await bg({ type: 'watch:add', address: a, label });
    m.className = 'msg ' + (r.ok ? 'ok' : 'err'); m.textContent = r.ok ? '✓' : errText(r);
    if (r.ok) { $('watchIn').value = ''; $('watchLabel').value = ''; renderWatch(r.list); }
  });
  $('watchCheck').addEventListener('click', async () => {
    const b = $('watchCheck'); setBusy(b, true);
    const r = await bg({ type: 'watch:check' });
    setBusy(b, false, L.checkNow);
    if (r.ok) renderWatch(r.list); else { $('watchMsg').className = 'msg err'; $('watchMsg').textContent = errText(r); }
  });
  async function renderWatch(list) {
    if (!list) { const r = await bg({ type: 'watch:list' }); list = r.ok ? r.list : []; }
    const ul = $('watchList');
    if (!list.length) { ul.innerHTML = '<li class="empty">' + esc(L.watchEmpty) + '</li>'; return; }
    ul.innerHTML = list.map((w, i) => {
      const name = w.label || w.ens || VS.short(w.resolved || w.address);
      const when = w.lastCheck ? new Date(w.lastCheck).toLocaleString('en-US') : L.never;
      const pill = w.band ? '<span class="pill" data-band="' + esc(w.band) + '">' + esc(w.score) + ' · ' + esc(bandName(w.band)) + '</span>' : '';
      return '<li><div class="wl"><b title="' + esc(w.resolved || w.address) + '">' + esc(name) + '</b><div class="addr">' + esc(VS.short(w.resolved || w.address)) + '</div>' +
        '<div class="meta">' + esc(L.lastCheck) + ': ' + esc(when) + (w.lastError ? ' · ' + esc(w.lastError) : '') + '</div></div>' +
        '<div class="wa">' + pill + '<button class="link" type="button" data-scan="' + i + '">↗</button><button class="link" type="button" data-rm="' + i + '" title="' + esc(L.remove) + '">✕</button></div></li>';
    }).join('');
    ul.querySelectorAll('.pill[data-band]').forEach((p) => p.style.setProperty('--c', bandColor(p.getAttribute('data-band'))));
    ul.querySelectorAll('[data-rm]').forEach((b) => b.addEventListener('click', async () => { const w = list[+b.getAttribute('data-rm')]; const r = await bg({ type: 'watch:remove', address: w.address }); renderWatch(r.list); }));
    ul.querySelectorAll('[data-scan]').forEach((b) => b.addEventListener('click', () => { const w = list[+b.getAttribute('data-scan')]; showTab('scan'); runScan(w.resolved || w.address, false); }));
  }

  // ═══ SETTINGS ═════════════════════════════════════════════════════════════
  async function saveSettings(patch) {
    settings = Object.assign({}, settings, patch);
    await chrome.storage.local.set({ settings });
  }
  const lines = (s) => String(s || '').split(/[\n,\s]+/).map(VS.cleanDomain).filter(Boolean).filter((d, i, a) => a.indexOf(d) === i).slice(0, 500);
  function validEndpoint(u) {
    try {
      const x = new URL(String(u || '').trim());
      if (x.protocol === 'https:' && (x.hostname === 'www.vantoris.xyz' || x.hostname.endsWith('.vantoris.xyz'))) return x.href;
    } catch (_) {}
    return null;
  }
  let siteHost = null;
  async function renderSettings() {
    $('setIM').checked = settings.intentMatch !== false;
    $('setAutoScan').checked = settings.autoScan !== false;
    $('setPhish').checked = settings.phishing !== false;
    $('setBadgesEx').checked = settings.badgesExplorers !== false;
    $('setAi').value = settings.aiEndpoint || VS.DEFAULT_AI;
    $('setKnown').value = (settings.phishKnown || []).join('\n');
    $('setBlocked').value = (settings.phishBlocked || []).join('\n');
    $('setTrusted').value = (settings.phishTrusted || []).join('\n');
    $('extOrigin').textContent = 'chrome-extension://' + chrome.runtime.id;
    $('ver').textContent = chrome.runtime.getManifest().version;
    const q = await bg({ type: 'quota' });
    $('quotaLine').textContent = q.ok ? L.quotaLine(q.quota) : errText(q);
    // current site (asks the content script on the active tab for its hostname)
    siteHost = null;
    const tab = await activeTab().catch(() => null);
    if (tab && tab.id != null) {
      siteHost = await new Promise((res) => { try { chrome.tabs.sendMessage(tab.id, { type: 'vantoris:host' }, (r) => { void chrome.runtime.lastError; res(r && r.host ? String(r.host) : null); }); } catch (_) { res(null); } });
    }
    const box = $('setBadgesHere');
    if (!siteHost) { $('siteHost').textContent = '—'; box.disabled = true; box.checked = false; $('siteNote').classList.remove('hidden'); return; }
    $('siteNote').classList.add('hidden');
    $('siteHost').textContent = siteHost;
    const isExplorer = VS.hostIn(siteHost, VS.EXPLORERS);
    box.disabled = isExplorer;
    box.checked = isExplorer ? settings.badgesExplorers !== false : VS.hostIn(siteHost, settings.badgeSites || []);
  }
  $('setIM').addEventListener('change', () => saveSettings({ intentMatch: $('setIM').checked }));
  $('setAutoScan').addEventListener('change', () => saveSettings({ autoScan: $('setAutoScan').checked }));
  $('setPhish').addEventListener('change', () => saveSettings({ phishing: $('setPhish').checked }));
  $('setBadgesEx').addEventListener('change', () => saveSettings({ badgesExplorers: $('setBadgesEx').checked }));
  $('setBadgesHere').addEventListener('change', () => {
    if (!siteHost) return;
    const h = siteHost.toLowerCase().replace(/^www\./, '');
    let list = (settings.badgeSites || []).filter((d) => d !== h);
    if ($('setBadgesHere').checked) list = list.concat([h]);
    saveSettings({ badgeSites: list.slice(0, 200) });
  });
  $('setAiSave').addEventListener('click', async () => {
    const u = validEndpoint($('setAi').value); const m = $('setAiMsg');
    if (!u) { m.className = 'msg err'; m.textContent = L.aiEndpointHint; return; }
    await saveSettings({ aiEndpoint: u }); $('setAi').value = u; m.className = 'msg ok'; m.textContent = L.saved;
  });
  $('setAiReset').addEventListener('click', async () => { await saveSettings({ aiEndpoint: VS.DEFAULT_AI }); $('setAi').value = VS.DEFAULT_AI; $('setAiMsg').className = 'msg ok'; $('setAiMsg').textContent = L.saved; });
  $('setListsSave').addEventListener('click', async () => {
    const known = lines($('setKnown').value), blocked = lines($('setBlocked').value), trusted = lines($('setTrusted').value);
    await saveSettings({ phishKnown: known, phishBlocked: blocked, phishTrusted: trusted });
    $('setKnown').value = known.join('\n'); $('setBlocked').value = blocked.join('\n'); $('setTrusted').value = trusted.join('\n');
    $('setListsMsg').className = 'msg ok'; $('setListsMsg').textContent = L.saved;
  });
  $('clearCache').addEventListener('click', async () => { await bg({ type: 'clearCache' }); renderSettings(); });

  // ── AI access (wallet-verified token + daily quota) ─────────────────────────
  const AI_TABS = ['chat', 'txn', 'gen', 'audit'];
  let aiState = { signedIn: false };
  function renderAi() {
    const bar = $('aiBar'), active = document.querySelector('.tab.active');
    bar.classList.toggle('hidden', !(active && AI_TABS.includes(active.dataset.tab)));
    const q = aiState.quota;
    bar.classList.toggle('need', !aiState.signedIn);
    bar.classList.toggle('empty', !!(aiState.signedIn && q && q.remaining === 0));
    $('aiBarText').textContent = aiState.signedIn ? L.aiLeft(q, VS.short(aiState.address)) : L.aiNeed;
    $('aiBarBtn').textContent = aiState.signedIn ? L.aiSwitch : L.aiConnect;
    $('aiSetLine').textContent = aiState.signedIn ? L.aiSetOn(VS.short(aiState.address), q) : L.aiSetNone;
    $('aiSetConnect').textContent = aiState.signedIn ? L.aiSwitch : L.aiConnect;
    $('aiSetOut').classList.toggle('hidden', !aiState.signedIn);
  }
  async function loadAi(refresh) {
    const r = await bg({ type: 'aiAuth:status', refresh: !!refresh });
    aiState = r && r.ok ? r : { signedIn: false };
    renderAi();
  }
  async function connectAi() {
    $('aiBarText').textContent = L.aiOpened;
    await bg({ type: 'aiAuth:connect' });
  }
  $('aiBarBtn').addEventListener('click', connectAi);
  $('aiSetConnect').addEventListener('click', connectAi);
  $('aiSetOut').addEventListener('click', async () => { await bg({ type: 'aiAuth:signOut' }); loadAi(false); });
  try { chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch.aiAuth || ch.aiQuota)) loadAi(false); }); } catch (_) {}

  // ── boot ───────────────────────────────────────────────────────────────────
  (async function init() {
    const o = await chrome.storage.local.get(['settings', 'lastTab', 'lastScanTarget', 'chatLog']);
    settings = Object.assign({}, VS.DEFAULT_SETTINGS, o.settings || {});
    applyI18n();
    $('genChips').innerHTML = L.genChips.map((c) => '<button type="button" class="chip">' + esc(c) + '</button>').join('');
    $('genChips').querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => { genIn.value = c.textContent; genSync(); genIn.focus(); }));
    if (o.lastScanTarget) $('scanIn').value = o.lastScanTarget;
    (o.chatLog || []).forEach((m) => { chatLog.push(m); addBubble(m.role === 'user' ? 'user' : 'ai', m.text); });
    try { const w = await chrome.windows.getCurrent(); windowId = w.id; } catch (_) {}
    showTab(['scan', 'chat', 'txn', 'gen', 'audit', 'watch', 'set'].includes(o.lastTab) ? o.lastTab : 'scan');
    loadAi(true);
  })();
})();
