/*! Vantoris Suite — lookalike-domain warning bar. Runs locally; sends nothing anywhere.
 *  The built-in list can be extended in Settings: extra domains to protect, domains to always flag,
 *  and domains to trust. */
(function () {
  'use strict';
  if (window.top !== window || window.__vantorisPhish) return;
  window.__vantorisPhish = true;

  const KNOWN_BASE = ['uniswap.org','opensea.io','metamask.io','pancakeswap.finance','aave.com','lido.fi','curve.fi','curve.finance','1inch.io','1inch.com','blur.io','sushi.com','coinbase.com','binance.com','etherscan.io','basescan.org','arbiscan.io','polygonscan.com','bscscan.com','arbitrum.io','optimism.io','base.org','polygon.technology','compound.finance','makerdao.com','sky.money','ens.domains','rabby.io','phantom.app','phantom.com','magiceden.io','zapper.xyz','debank.com','revoke.cash','eigenlayer.xyz','pendle.finance','jup.ag','raydium.io','safe.global','ledger.com','trezor.io','vantoris.xyz','layerzero.network','stargate.finance','across.to','hop.exchange','gmx.io','dydx.exchange','hyperliquid.xyz','balancer.fi','yearn.fi','convexfinance.com','frax.finance','ethena.fi','rocketpool.net','kraken.com','okx.com','bybit.com','kucoin.com','mexc.com','gate.io','bitget.com','trustwallet.com','walletconnect.com','reown.com','zora.co','foundation.app','rarible.com','looksrare.org','x2y2.io','chainlink.com','chain.link','lens.xyz','farcaster.xyz','warpcast.com','friend.tech','blast.io','linea.build','zksync.io','scroll.io','starknet.io','manta.network','mantle.xyz','celestia.org','eigenfoundation.org','paraswap.io','matcha.xyz','cow.fi','odos.xyz','kyberswap.com','orbiter.finance','relay.link','jumper.exchange','li.fi','socket.tech','bungee.exchange','morpho.org','spark.fi','instadapp.io','defillama.com','dexscreener.com','dextools.io','coingecko.com','coinmarketcap.com'];
  // brands that are also ordinary words or other companies: never used for lookalike matching on their own
  const GENERIC = new Set(['foundation','ledger','relay','socket','matcha','scroll','mantle','manta','linea','blast','spark','chain','morpho','bungee','jumper','balancer','kraken','across','sushi','curve','polygon','optimism','compound','celestia','phantom','base','zora','rarible','yearn','frax','lens','farcaster','warpcast','friend','orbiter','instadapp','convexfinance','paraswap','odos','cow','safe','gate','okx','bybit','mexc','reown','starknet','eigenfoundation','defillama','dexscreener','dextools','coingecko','coinmarketcap','arbitrum','makerdao','sky','ens','jup','gmx','hop','dydx','looksrare','x2y2','chainlink','zksync','trezor','bitget','kucoin']);
  const TWO_LEVEL = new Set(['co.uk','com.au','co.jp','com.br','co.in']);
  const host = location.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || /^(localhost|\d+\.\d+\.\d+\.\d+)$/.test(host)) return;

  function load() {
    try { chrome.storage.local.get('settings', (o) => { void chrome.runtime.lastError; run(Object.assign({}, VS.DEFAULT_SETTINGS, (o && o.settings) || {})); }); }
    catch (_) { run(VS.DEFAULT_SETTINGS); }
  }

  function run(s) {
    if (s.phishing === false) return;
    const clean = (arr) => (Array.isArray(arr) ? arr : []).map(VS.cleanDomain).filter(Boolean);
    const trusted = clean(s.phishTrusted), blocked = clean(s.phishBlocked);
    if (VS.hostIn(host, trusted)) return;
    const KNOWN = KNOWN_BASE.concat(clean(s.phishKnown).filter((d) => KNOWN_BASE.indexOf(d) < 0));
    let hit = null, reason = 'lookalike';

    if (VS.hostIn(host, blocked)) { hit = ''; reason = 'blocked'; }
    else {
      const labels = host.split('.');
      const reg = labels.length > 2 && TWO_LEVEL.has(labels.slice(-2).join('.')) ? labels.slice(-3).join('.') : labels.slice(-2).join('.');
      if (KNOWN.some((d) => host === d || host.endsWith('.' + d))) return;
      const norm = (x) => x.replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/0/g, 'o').replace(/[1il|]/g, 'l').replace(/5/g, 's').replace(/3/g, 'e').replace(/-/g, '');
      const lev = (a, b) => {
        if (Math.abs(a.length - b.length) > 2) return 9;
        const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
        for (let j = 1; j <= b.length; j++) d[0][j] = j;
        for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
          d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        return d[a.length][b.length];
      };
      const brandOf = (d) => d.split('.')[0];
      const regBrand = brandOf(reg);
      const all = labels.join('-');
      for (const d of KNOWN) {
        const b = brandOf(d);
        if (b.length < 4 || GENERIC.has(b)) continue;
        const nb = norm(b), nr = norm(regBrand);
        if (nr === nb && reg !== d) { hit = d; break; }                                   // same brand, other TLD or homoglyphs
        if (b.length >= 5 && lev(nr, nb) <= (b.length >= 8 ? 2 : 1)) { hit = d; break; }  // typo-squat
        if (b.length >= 5 && norm(all).includes(nb)) { hit = d; break; }                   // brand inside a longer domain
      }
      if (!hit && /(claim|airdrop|wallet|connect|update|recover|restore|sync|verify|reward|bonus|giveaway|migrat|validate|rectify|unlock|drop)/.test(all)) {
        for (const d of KNOWN) { const b = brandOf(d); if (b.length >= 4 && GENERIC.has(b) && all.includes(b)) { hit = d; break; } }
      }
      if (!hit && /(^|\.)xn--/.test(host)) { hit = ''; reason = 'idn'; }
    }
    if (hit === null) return;
    try { if (sessionStorage.getItem('vantoris-phish-ok') === host) return; } catch (_) {}

    const T = {
      t: 'Vantoris warning: this may be a fake site',
      b: reason === 'blocked' ? `This domain (${host}) is on your Vantoris block list. Do not connect your wallet or sign anything.`
        : hit ? `This address (${host}) looks like ${hit} but is not it. Do not connect your wallet or sign anything.`
        : `This address (${host}) uses non-Latin characters and may imitate a known site.`,
      go: hit ? `Go to ${hit}` : 'Leave', stay: 'I understand, continue',
    };
    const CSS = `.w{position:fixed;inset:0 0 auto 0;z-index:2147483647;background:#2a0d10;color:#fff;border-bottom:2px solid #e5484d;font:15px/1.5 system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;padding:14px 18px;display:flex;gap:14px;align-items:center;flex-wrap:wrap;box-shadow:0 6px 30px rgba(0,0,0,.5)}
      b{display:block;color:#ff8a8d;font-size:16px}.m{flex:1 1 320px}
      button{font:inherit;border-radius:999px;padding:8px 16px;cursor:pointer;border:1px solid #e5484d}
      .g{background:#e5484d;color:#fff}.s{background:transparent;color:#ffb3b5}`;
    function show() {
      const el = document.createElement('div');
      el.style.cssText = 'all:initial';
      const root = el.attachShadow({ mode: 'closed' });
      try { const sh = new CSSStyleSheet(); sh.replaceSync(CSS); root.adoptedStyleSheets = [sh]; }
      catch (_) { const st = document.createElement('style'); st.textContent = CSS; root.appendChild(st); }
      const w = document.createElement('div'); w.className = 'w'; w.setAttribute('role', 'alert'); w.dir = 'ltr';
      const m = document.createElement('div'); m.className = 'm';
      const b = document.createElement('b'); b.textContent = T.t;
      const sp = document.createElement('span'); sp.textContent = T.b;
      m.append(b, sp);
      const g = document.createElement('button'); g.className = 'g'; g.textContent = T.go;
      const st = document.createElement('button'); st.className = 's'; st.textContent = T.stay;
      w.append(m, g, st); root.appendChild(w);
      g.onclick = () => { location.href = hit ? 'https://' + hit + '/' : 'about:blank'; };
      st.onclick = () => { try { sessionStorage.setItem('vantoris-phish-ok', host); } catch (_) {} el.remove(); };
      (document.body || document.documentElement).appendChild(el);
    }
    if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
  }
  load();
})();
