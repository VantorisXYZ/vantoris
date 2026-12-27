/*! Vantoris Intent Match — lookalike-domain warning. Runs locally; sends nothing anywhere. */
(function () {
  'use strict';
  if (window.top !== window || window.__vantorisPhish) return;
  window.__vantorisPhish = true;
  const KNOWN = ['uniswap.org','opensea.io','metamask.io','pancakeswap.finance','aave.com','lido.fi','curve.fi','curve.finance','1inch.io','1inch.com','blur.io','sushi.com','coinbase.com','binance.com','etherscan.io','basescan.org','arbiscan.io','polygonscan.com','bscscan.com','arbitrum.io','optimism.io','base.org','polygon.technology','compound.finance','makerdao.com','sky.money','ens.domains','rabby.io','phantom.app','phantom.com','magiceden.io','zapper.xyz','debank.com','revoke.cash','eigenlayer.xyz','pendle.finance','jup.ag','raydium.io','safe.global','ledger.com','trezor.io','vantoris.xyz','layerzero.network','stargate.finance','across.to','hop.exchange','gmx.io','dydx.exchange','hyperliquid.xyz','balancer.fi','yearn.fi','convexfinance.com','frax.finance','ethena.fi','rocketpool.net','kraken.com','okx.com','bybit.com','kucoin.com','mexc.com','gate.io','bitget.com','trustwallet.com','walletconnect.com','reown.com','zora.co','foundation.app','rarible.com','looksrare.org','x2y2.io','chainlink.com','chain.link','lens.xyz','farcaster.xyz','warpcast.com','friend.tech','blast.io','linea.build','zksync.io','scroll.io','starknet.io','manta.network','mantle.xyz','celestia.org','eigenfoundation.org','paraswap.io','matcha.xyz','cow.fi','odos.xyz','kyberswap.com','orbiter.finance','relay.link','jumper.exchange','li.fi','socket.tech','bungee.exchange','morpho.org','spark.fi','instadapp.io','defillama.com','dexscreener.com','dextools.io','coingecko.com','coinmarketcap.com'];
  // brands that are also ordinary words or other companies: never used for lookalike matching
  const GENERIC = new Set(['foundation','ledger','relay','socket','matcha','scroll','mantle','manta','linea','blast','spark','chain','morpho','bungee','jumper','balancer','kraken','across','sushi','curve','polygon','optimism','compound','celestia','phantom','base','zora','rarible','yearn','frax','lens','farcaster','warpcast','friend','orbiter','instadapp','convexfinance','paraswap','odos','cow','safe','gate','okx','bybit','mexc','reown','starknet','eigenfoundation','defillama','dexscreener','dextools','coingecko','coinmarketcap','arbitrum','makerdao','sky','ens','jup','gmx','hop','dydx','looksrare','x2y2','chainlink','zksync','socket','relay','trezor','bitget','kucoin']);
  const TWO_LEVEL = new Set(['co.uk','com.au','co.jp','com.br','co.in']);
  const host = location.hostname.toLowerCase().replace(/\.$/, '');
  if (!host || /^(localhost|\d+\.\d+\.\d+\.\d+)$/.test(host)) return;
  const labels = host.split('.');
  const reg = labels.length > 2 && TWO_LEVEL.has(labels.slice(-2).join('.')) ? labels.slice(-3).join('.') : labels.slice(-2).join('.');
  if (KNOWN.some(d => host === d || host.endsWith('.' + d))) return;

  const norm = s => s.replace(/rn/g, 'm').replace(/vv/g, 'w').replace(/0/g, 'o').replace(/[1il|]/g, 'l').replace(/5/g, 's').replace(/3/g, 'e').replace(/-/g, '');
  function lev(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    const d = Array.from({ length: a.length + 1 }, (_, i) => [i]);
    for (let j = 1; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return d[a.length][b.length];
  }
  const brandOf = d => d.split('.')[0];
  const regBrand = brandOf(reg);
  const all = labels.join('-');
  let hit = null;
  for (const d of KNOWN) {
    const b = brandOf(d);
    if (b.length < 4 || GENERIC.has(b)) continue;
    const nb = norm(b), nr = norm(regBrand);
    if (nr === nb && reg !== d) { hit = d; break; }                         // same brand, other TLD or homoglyphs
    if (b.length >= 5 && lev(nr, nb) <= (b.length >= 8 ? 2 : 1)) { hit = d; break; } // typo-squat
    if (b.length >= 5 && norm(all).includes(nb)) { hit = d; break; }         // brand inside a longer/unrelated domain
  }
  // ordinary-word brands still count when paired with typical scam words
  if (!hit && /(claim|airdrop|wallet|connect|update|recover|restore|sync|verify|reward|bonus|giveaway|migrat|validate|rectify|unlock|drop)/.test(all)) {
    for (const d of KNOWN) { const b = brandOf(d); if (b.length >= 4 && GENERIC.has(b) && all.includes(b)) { hit = d; break; } }
  }
  if (!hit && /(^|\.)xn--/.test(host)) hit = '';
  if (hit === null) return;
  try { if (sessionStorage.getItem('vantoris-phish-ok') === host) return; } catch (_) {}

  const FA = /^fa\b/i.test(navigator.language || '');
  const T = FA ? {
    t: 'هشدار Vantoris: احتمال سایت جعلی', b: hit ? `آدرس این سایت (${host}) شبیه ${hit} است ولی همان نیست. کیف‌پولتان را وصل نکنید و چیزی امضا نکنید.` : `آدرس این سایت (${host}) از حروف غیرلاتین استفاده می‌کند و ممکن است تقلیدی باشد.`,
    go: hit ? `رفتن به ${hit}` : 'خروج', stay: 'می‌دانم، ادامه می‌دهم',
  } : {
    t: 'Vantoris warning: this may be a fake site', b: hit ? `This address (${host}) looks like ${hit} but is not it. Do not connect your wallet or sign anything.` : `This address (${host}) uses non-Latin characters and may imitate a known site.`,
    go: hit ? `Go to ${hit}` : 'Leave', stay: 'I understand, continue',
  };
  function show() {
    const el = document.createElement('div');
    const root = el.attachShadow({ mode: 'closed' });
    root.innerHTML = `<style>
      .w{position:fixed;inset:0 0 auto 0;z-index:2147483647;background:#2a0d10;color:#fff;border-bottom:2px solid #e5484d;font:15px/1.45 system-ui,sans-serif;padding:14px 18px;display:flex;gap:14px;align-items:center;flex-wrap:wrap;direction:${FA ? 'rtl' : 'ltr'};box-shadow:0 6px 30px rgba(0,0,0,.5)}
      b{display:block;color:#ff8a8d;font-size:16px}.m{flex:1 1 320px}
      button{font:inherit;border-radius:999px;padding:8px 16px;cursor:pointer;border:1px solid #e5484d}
      .g{background:#e5484d;color:#fff}.s{background:transparent;color:#ffb3b5}</style>
      <div class="w" role="alert"><div class="m"><b></b><span></span></div><button class="g"></button><button class="s"></button></div>`;
    root.querySelector('b').textContent = T.t;
    root.querySelector('span').textContent = T.b;
    const g = root.querySelector('.g'), s = root.querySelector('.s');
    g.textContent = T.go; s.textContent = T.stay;
    g.onclick = () => { location.href = hit ? 'https://' + hit + '/' : 'about:blank'; };
    s.onclick = () => { try { sessionStorage.setItem('vantoris-phish-ok', host); } catch (_) {} el.remove(); };
    (document.body || document.documentElement).appendChild(el);
  }
  if (document.body) show(); else document.addEventListener('DOMContentLoaded', show);
})();
