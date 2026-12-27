import json,os
D=os.path.dirname(os.path.abspath(__file__))
MARK='<svg viewBox="45 20 190 220" aria-hidden="true"><path d="M140 20 L235 75 L235 185 L140 240 L45 185 L45 75 Z M140 65 L197 98 L197 162 L140 195 L83 162 L83 98 Z" fill="#eef6f4" fill-rule="evenodd"/><path d="M140 20 L235 75 L197 98 L140 65 Z" fill="#35BDA5"/></svg>'
NAV=[('index.html#how','How it works'),('index.html#features','Features'),('index.html#intent-match','Intent Match'),('tokenomics.html','Tokenomics'),('whitepaper.html','Whitepaper'),('technical-overview.html','Technical'),('scanner.html','Scanner'),('index.html#team','Team')]
def head(title,desc,active):
    links=''.join(f'<a href="{h}"{" class=\"on\"" if h==active else ""}>{t}</a>' for h,t in NAV)
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{title}</title>
<meta name="description" content="{desc}">
<meta name="theme-color" content="#07141d">
<meta property="og:title" content="{title}">
<meta property="og:description" content="{desc}">
<meta property="og:type" content="website">
<meta property="og:image" content="./vantoris-alternative-mark.png">
<meta name="twitter:card" content="summary">
<link rel="icon" type="image/svg+xml" href="./vantoris-alternative-mark.svg">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="./site.css">
</head>
<body>
<header class="nav">
  <div class="wrap">
    <a class="brand" href="./index.html" aria-label="Vantoris home">{MARK}VANTORIS</a>
    <nav class="links" aria-label="Main">{links}</nav>
    <a class="btn btn-p" href="./app.html">Open app</a>
    <button class="burger" aria-label="Menu" aria-expanded="false"><span></span><span></span><span></span></button>
  </div>
  <nav class="mnav" aria-label="Mobile">{links}<a class="btn btn-p" href="./app.html">Open app</a></nav>
</header>
'''
FOOT='''<footer>
  <div class="wrap">
    <div>
      <a class="brand" href="./index.html">'''+MARK+'''VANTORIS</a>
      <p style="margin-top:16px;max-width:360px">Txt2Txn, a Web3 assistant, contract generation and AI audit in one app. Sign only what you understand.</p>
    </div>
    <div><h4>Product</h4><a href="./index.html#how">How it works</a><a href="./index.html#features">Features</a><a href="./scanner.html">Wallet Scanner</a><a href="./app.html">Open app</a></div>
    <div><h4>Resources</h4><a href="./whitepaper.html">Whitepaper</a><a href="./tokenomics.html">Tokenomics</a><a href="./technical-overview.html">Technical overview</a><a href="./api.html">Scanner API</a></div>
    <div><h4>Community</h4><a href="https://x.com/Vantoris_xyz" target="_blank" rel="noopener noreferrer">X (Twitter)</a><a href="https://t.me/vantorisAI" target="_blank" rel="noopener noreferrer">Telegram</a></div>
    <div class="legal"><span>© 2026 Vantoris</span><span>Testnet preview. Nothing on this site is financial advice.</span></div>
  </div>
</footer>
<script src="./site.js" defer></script>
{EXTRA}</body>
</html>
'''
ALLOC=[('Ecosystem & Community',25,'#35bda5','Community incentives, grants, ecosystem growth and partnerships','Released progressively as the ecosystem grows'),
('Treasury',20,'#1f7f8c','Long-term development, strategic initiatives, operations','Locked; deployed for long-term growth'),
('Team',15,'#d9a95c','Core team and contributors','12-month cliff, then 24-month linear vesting'),
('Liquidity',10,'#7fd8c6','Liquidity across CEXs, DEXs and pools','Unlocked at TGE'),
('Strategic Investors',10,'#3f6f86','Partners and early backers','10% at TGE, 3-month cliff, 12-month linear'),
('Marketing & Growth',10,'#e2766f','Campaigns, adoption programs, growth initiatives','10% at TGE, remainder linear over 18 months'),
('Public Sale',5,'#b6e9de','Public distribution at TGE','Unlocked at TGE'),
('Advisors',5,'#8a7bd1','Strategic advisors and supporters','6-month cliff, then 18-month linear vesting')]
DONUT=json.dumps([{'n':a,'v':v,'c':c} for a,v,c,_,_ in ALLOC]).replace('"','&quot;')
def donut_block():
    leg=''.join(f'<div><i style="background:{c}"></i><span>{a}</span><b>{v}%</b></div>' for a,v,c,_,_ in ALLOC)
    return f'''<div class="donutwrap rv">
  <div class="donut"><svg viewBox="0 0 200 200" data-donut="{DONUT}" role="img" aria-label="Token allocation chart"></svg><div class="mid"><div><b>1B</b><span>TOTAL SUPPLY</span></div></div></div>
  <div class="legend">{leg}</div>
</div>'''
METRICS='''<div class="metrics rv">
  <div class="metric"><span>Total supply</span><b>1 Billion</b></div>
  <div class="metric"><span>TGE price</span><b>$0.008</b></div>
  <div class="metric"><span>Initial circulating</span><b>170M · 17%</b></div>
  <div class="metric"><span>Initial market cap</span><b>$1.36M</b></div>
  <div class="metric"><span>Fully diluted value</span><b>$8M</b></div>
</div>'''
I={ 'chat':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/></svg>',
 'eye':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
 'check':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2l8 4v6c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10V6z"/><path d="M8.5 12l2.5 2.5 4.5-5"/></svg>',
 'q':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01"/></svg>',
 'bolt':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M13 2L3 14h9l-1 8 10-12h-9z"/></svg>',
 'wallet':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="2" y="6" width="20" height="14" rx="3"/><path d="M16 13h2M2 10h20"/></svg>',
 'clock':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>',
 'key':'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3L21 2M16 7l3 3"/></svg>',
}
NETS=[('Ethereum','#8a9cf0'),('Base','#3a6df0'),('Arbitrum One','#4aa3e8'),('Polygon','#8a5cf0'),('OP Mainnet','#ef4f4f'),('Sepolia','#35bda5')]

index=head('Vantoris | Understand every transfer before you sign','Vantoris turns a plain-language request into a clear, reviewable EVM transfer. You see the asset, amount, network, recipient and fee, and your wallet keeps the final say.','')+f'''
<main>
<section class="hero">
  <div class="wrap grid">
    <div>
      <span class="pill"><i></i>Testnet preview on Sepolia</span>
      <h1>Understand every transfer <span class="grad">before you sign.</span></h1>
      <p class="lede">Vantoris turns a plain-language request into a clear, reviewable EVM transfer. You see the asset, amount, network, recipient and fee in one place, and your wallet keeps the final say.</p>
      <div class="cta"><a class="btn btn-p" href="./app.html">Open the app →</a><a class="btn btn-g" href="./whitepaper.html">Read the whitepaper</a></div>
      <div class="stats"><div><b>6</b><span>EVM networks configured</span></div><div><b>0</b><span>private keys touched</span></div><div><b>1B</b><span>VANTORIS supply</span></div></div>
    </div>
    <div class="mock rv" aria-label="Example transfer review">
      <div class="bar"><i></i><i></i><i></i></div>
      <div class="bubble">Send 0.05 ETH to my friend's address on Base</div>
      <div class="review">
        <div class="row"><span>Asset</span><b>ETH</b></div>
        <div class="row"><span>Amount</span><b>0.05</b></div>
        <div class="row"><span>Network</span><b>Base</b></div>
        <div class="row"><span>Recipient</span><b>0x71C4…9A3f</b></div>
        <div class="row"><span>Estimated fee</span><b>≈ 0.00002 ETH</b></div>
      </div>
      <div class="actions"><div class="a1">Reject</div><div class="a2">Review in wallet</div></div>
      <div class="float"><b>●</b> Example only</div>
    </div>
  </div>
</section>

<section id="how" class="alt">
  <div class="wrap">
    <div class="head c rv"><span class="kicker">How it works</span><h2>Three steps. No surprises.</h2><p>The AI does the structuring. You do the deciding.</p></div>
    <div class="cards">
      <div class="card rv"><div class="ico">{I['chat']}</div><span class="num">01 · DESCRIBE</span><h3>Say what you want</h3><p>Type a transfer the way you'd say it out loud. No hex, no contract calls, no guessing which field is which.</p></div>
      <div class="card rv"><div class="ico">{I['eye']}</div><span class="num">02 · REVIEW</span><h3>See every detail</h3><p>Vantoris lays out the asset, amount, network, recipient and estimated fee. If anything looks off, you stop right there.</p></div>
      <div class="card rv"><div class="ico">{I['check']}</div><span class="num">03 · DECIDE</span><h3>Sign in your own wallet</h3><p>Continue and your connected wallet opens the request. Approve it or reject it. Vantoris never holds your keys.</p></div>
    </div>
  </div>
</section>

<section id="features">
  <div class="wrap">
    <div class="head rv"><span class="kicker">Product</span><h2>Five tools in one app.</h2><p>From a question, to a transaction, to a smart contract, its security review, and a check on every signature.</p></div>
    <div class="cards four">
      <div class="card rv"><div class="ico">{I['bolt']}</div><h3>Txt2Txn</h3><p>Turn a plain sentence into a transaction you review line by line, then sign in your own wallet.</p></div>
      <div class="card rv"><div class="ico">{I['q']}</div><h3>Web3 AI Assistant</h3><p>Ask about gas, networks, tokens, DeFi or smart contracts and get a clear answer in your language.</p></div>
      <div class="card rv"><div class="ico">{I['key']}</div><h3>Contract Generator</h3><p>Describe a token, NFT, vesting or multisig contract and get Solidity source code to test.</p></div>
      <div class="card rv"><div class="ico">{I['check']}</div><h3>AI Contract Audit</h3><p>Paste Solidity code and get a scored report of vulnerabilities, gas issues and fixes.</p></div>
    </div>
  </div>
</section>


<section id="intent-match" class="alt">
  <div class="wrap split">
    <div class="rv">
      <span class="kicker">New · Intent Match</span>
      <h2>Does what you sign match what you meant?</h2>
      <p>Most wallet drains don't look like theft. They look like a "free mint" or a "sign in" button. Intent Match asks what you're trying to do, decodes the request, and scores how well the two match, before your wallet even opens.</p>
      <ul class="list">
        <li><div><b>Catches the gap, not just the blocklist</b>Unlimited approvals, Permit and Permit2 signatures, NFT approvals for all, and listings that give items away for nothing.</div></li>
        <li><div><b>Runs in your browser</b>Decoding and scoring happen locally. Nothing is sent anywhere unless you ask the AI to explain.</div></li>
        <li><div><b>English and Persian</b>Describe your intent in either language.</div></li>
      </ul>
      <div class="cta" style="margin-top:22px"><a class="btn btn-p" href="./app.html#intent">Try it in the app →</a><a class="btn btn-g" href="./vantoris-intent-match.zip" download>Chrome extension (beta)</a></div>
    </div>
    <div class="mock rv" aria-label="Example Intent Match result">
      <div class="bar"><i></i><i></i><i></i></div>
      <div class="bubble">I just want to mint a free NFT</div>
      <div class="review">
        <div class="row"><span>Match score</span><b style="color:#ef6b5e">10 / 100</b></div>
        <div class="row"><span>Request does</span><b>Approve unlimited USDT</b></div>
        <div class="row"><span>Spender</span><b>0x5a1e…5a1e</b></div>
        <div class="row"><span>Verdict</span><b style="color:#ef6b5e">Does not match</b></div>
      </div>
      <div class="actions"><div class="a1">Sign anyway</div><div class="a2">Reject request</div></div>
      <div class="float"><b>●</b> Example only</div>
    </div>
  </div>
</section>

<section>
  <div class="wrap">
    <div class="head c rv"><span class="kicker">Networks</span><h2>Where Vantoris works</h2><p>Configured EVM networks. The preview runs on Sepolia testnet first.</p></div>
    <div class="chips rv">{''.join(f'<div class="chip"><i style="background:{c}"></i>{n}{" <small>testnet</small>" if n=="Sepolia" else ""}</div>' for n,c in NETS)}</div>
  </div>
</section>

<section>
  <div class="wrap split">
    <div class="rv"><span class="kicker">Security by design</span><h2>Your keys. Your decision.</h2><p>Vantoris is non-custodial. It prepares and explains; it never signs, never stores keys, and never moves funds on its own.</p><a class="btn btn-g" href="./technical-overview.html" style="margin-top:10px">Technical overview →</a></div>
    <ul class="list rv">
      <li><div><b>Non-custodial</b>Every transaction is approved in your own wallet.</div></li>
      <li><div><b>No secrets in the browser</b>AI requests go through a server-side proxy; no provider key ships to the page.</div></li>
      <li><div><b>Honest scope</b>Swaps, bridges and staking stay on the roadmap until they are fully supported.</div></li>
      <li><div><b>Hardened delivery</b>Strict Content Security Policy, origin checks and rate limits on the AI endpoint.</div></li>
    </ul>
  </div>
</section>

<section id="token" class="alt">
  <div class="wrap">
    <div class="head rv"><span class="kicker">Tokenomics</span><h2>VANTORIS token</h2><p>A fixed supply of one billion tokens, with long cliffs for the team and advisors.</p></div>
    {METRICS}
    {donut_block()}
    <div style="margin-top:40px" class="rv"><a class="btn btn-g" href="./tokenomics.html">Full vesting schedule →</a></div>
  </div>
</section>

<section id="team">
  <div class="wrap">
    <div class="head c rv"><span class="kicker">Team</span><h2>The people building Vantoris</h2><p>Engineers and builders with backgrounds in smart contract engineering, AI and Web3 infrastructure.</p></div>
    <div class="team rv">
      <article class="tcard"><div class="tav"><img src="./team-andrew-wainwright.jpg" alt="Andrew Wainwright" width="96" height="96" loading="lazy"></div><h3>Andrew Wainwright</h3><span class="trole">Co-Founder</span><p>Focused on AI innovation, automation, and building practical tools that simplify Web3 development.</p><div class="tsoc"><a href="https://t.me/Bruno_2nd" target="_blank" rel="noopener noreferrer">Telegram</a></div></article>
      <article class="tcard"><div class="tav"><img src="./team-reinier-dirk.jpg" alt="Reinier Dirk" width="96" height="96" loading="lazy"></div><h3>Reinier Dirk</h3><span class="trole">Co-Founder</span><p>Focused on product strategy, Web3 innovation, and building accessible AI solutions for the next generation of blockchain applications.</p><div class="tsoc"><a href="https://x.com/reinier_dirk" target="_blank" rel="noopener noreferrer">X</a><a href="https://t.me/Reinier_Dirk" target="_blank" rel="noopener noreferrer">Telegram</a></div></article>
    </div>
  </div>
</section>

<section>
  <div class="wrap" style="max-width:860px">
    <div class="head c rv"><span class="kicker">FAQ</span><h2>Questions, answered</h2></div>
    <div class="rv">
      <details class="q"><summary>What is Vantoris?</summary><p>An AI app for Web3 with four tools: Txt2Txn for transactions from plain language, a Web3 assistant, a smart contract generator and an AI contract audit.</p></details>
      <details class="q"><summary>Can Vantoris move my funds?</summary><p>No. Vantoris only prepares the request. Nothing happens until you approve it in your own wallet, and you can always reject it.</p></details>
      <details class="q"><summary>Is it live?</summary><p>Vantoris is in a testnet preview on Sepolia. Mainnet networks are configured and will open after testing.</p></details>
      <details class="q"><summary>Does it do swaps, bridges or staking?</summary><p>Not yet. They are on the roadmap. Until then those requests are declined so nothing unexpected reaches your wallet.</p></details>
      <details class="q"><summary>Can the AI audit replace a professional audit?</summary><p>No. It is a fast first pass that catches common issues. Contracts holding real value still need a professional audit.</p></details>
    </div>
  </div>
</section>

<section style="padding-top:0">
  <div class="wrap"><div class="band rv"><h2>Read the details, then decide.</h2><p>The whitepaper covers the product, architecture and token model.</p><div class="cta"><a class="btn btn-p" href="./whitepaper.html">Read the whitepaper</a><a class="btn btn-g" href="./app.html">Open the app</a></div></div></div>
</section>
</main>
'''+FOOT

rows=''.join(f'<tr><td><span class="sw" style="background:{c}"></span>{a}</td><td>{v}%</td><td>{v*10:,}M</td><td>{p}</td><td>{s}</td></tr>' for a,v,c,p,s in ALLOC)
tok=head('VANTORIS Tokenomics | Allocation and vesting','VANTORIS token: 1B fixed supply, $0.008 TGE price, 17% initial circulation, allocation and vesting schedule.','tokenomics.html')+f'''
<main>
<section class="hero" style="padding-bottom:40px">
  <div class="wrap"><span class="pill"><i></i>Token model</span><h1>VANTORIS <span class="grad">tokenomics</span></h1><p class="lede">Fixed supply, transparent allocation, and vesting that keeps the team and advisors locked in for the long run.</p></div>
</section>
<section style="padding-top:20px">
  <div class="wrap">
    {METRICS}
    {donut_block()}
  </div>
</section>
<section class="alt">
  <div class="wrap">
    <div class="head rv"><span class="kicker">Allocation &amp; vesting</span><h2>Where every token goes</h2></div>
    <div class="tblwrap rv"><table class="tbl"><thead><tr><th>Allocation</th><th>Share</th><th>Tokens</th><th>Purpose</th><th>Unlock schedule</th></tr></thead><tbody>{rows}</tbody></table></div>
  </div>
</section>
<section>
  <div class="wrap">
    <div class="head rv"><span class="kicker">Unlock curve</span><h2>Scheduled supply over 48 months</h2><p>Liquidity, public sale, strategic investors, marketing, team and advisors on their stated schedules. Ecosystem and treasury release separately and are not included in this curve.</p></div>
    <div class="chart rv"><svg id="unlock" role="img" aria-label="Scheduled circulating supply by month"></svg></div>
  </div>
</section>
<section style="padding-top:0"><div class="wrap"><div class="band rv"><h2>Want the full picture?</h2><p>The whitepaper explains how the product and the token fit together.</p><div class="cta"><a class="btn btn-p" href="./whitepaper.html">Read the whitepaper</a></div></div></div></section>
</main>
'''+FOOT

TOC=[('abstract','Abstract'),('problem','The problem'),('solution','The solution'),('product','Product modules'),('how','How Txt2Txn works'),('intent','Intent Match'),('scanner','Wallet Scanner'),('architecture','Architecture'),('security','Security model'),('networks','Networks & scope'),('token','Token model'),('utility','Token utility'),('roadmap','Roadmap'),('team','Team'),('status','Current status'),('risks','Risks & disclaimer')]
wp=head('Vantoris Whitepaper','The Vantoris whitepaper: AI-assisted preparation and review of EVM transfers, architecture, security model and VANTORIS token model.','whitepaper.html')+f'''
<main>
<div class="dochead"><div class="wrap"><span class="kicker">Whitepaper · v2.0</span><h1 style="font-size:clamp(2.2rem,5vw,3.6rem)">Vantoris: <span class="grad">clarity before signature</span></h1><div class="meta"><span>November 2026</span><span>~12 min read</span></div></div></div>
<div class="wrap doc">
  <nav class="toc" aria-label="Contents">{''.join(f'<a href="#{i}">{t}</a>' for i,t in TOC)}</nav>
  <article class="prose">
    <h2 id="abstract">Abstract</h2>
    <p>Vantoris is an AI-assisted interface for preparing and reviewing EVM wallet transfers. A user describes a transfer in plain language; Vantoris structures it into the exact fields a wallet will ask them to sign (asset, amount, network, recipient and estimated fee) and presents them for review. The user's own wallet makes the final decision. Before and after that moment, Vantoris helps users check who they are dealing with and whether a request matches their intent. Vantoris also offers an informational Web3 assistant for questions about gas, networks, tokens and smart contracts, <strong>Intent Match</strong>, which compares what a user asked for with what a wallet is about to sign, and the <strong>Wallet Scanner</strong>, a transparent risk estimate for any EVM address built from public on-chain data.</p>

    <h2 id="problem">The problem</h2>
    <p>Wallet requests are precise and unforgiving. One wrong network, token or address can mean lost funds, and the interfaces that build those requests assume users already speak the language of hex addresses, chain IDs and token decimals.</p>
    <ul><li><strong>Wrong network:</strong> sending on a chain the recipient does not use.</li><li><strong>Wrong asset:</strong> confusing a native asset with a token of the same name.</li><li><strong>Wrong amount:</strong> decimal and unit mistakes.</li><li><strong>Wrong recipient:</strong> copy-paste errors and lookalike addresses.</li><li><strong>Hidden intent:</strong> a dApp asks for an unlimited approval or a different action than the one the user meant.</li><li><strong>Unknown counterparties:</strong> users cannot easily tell whether a wallet has links to mixers, sanctioned addresses or known scams.</li></ul>

    <h2 id="solution">The solution</h2>
    <p>Vantoris puts a conversational layer in front of the wallet, without taking control away from it. The AI interprets intent; the interface shows every consequential detail; the wallet signs. Nothing is ever sent without an explicit approval in the user's own wallet.</p>
    <h3>Design principles</h3>
    <ul><li><strong>Clarity:</strong> every field a wallet will sign is visible before it opens.</li><li><strong>User control:</strong> non-custodial, with reject available at every step.</li><li><strong>Narrow scope:</strong> unsupported actions are refused, not approximated.</li><li><strong>Security-conscious engineering:</strong> no secrets in the browser, strict delivery policies.</li></ul>

    <h2 id="product">Product modules</h2>
    <ul><li><strong>Txt2Txn:</strong> a plain-language request becomes a structured transaction (asset, amount, network, recipient, fee) that the user reviews and signs in their own wallet.</li><li><strong>Web3 AI Assistant:</strong> answers questions about blockchains, wallets, gas, tokens, DeFi and smart contracts.</li><li><strong>Smart Contract Generator:</strong> turns a written specification into Solidity source code, ready for testnet testing and review.</li><li><strong>AI Contract Audit:</strong> scans Solidity source and returns a scored report of vulnerabilities, gas optimisations and suggested fixes. It is a first pass, not a replacement for a professional audit.</li><li><strong>Intent Match:</strong> compares the user's stated intent with the transaction a wallet is about to sign and flags mismatches. Available in the app and as a browser extension.</li><li><strong>Wallet Scanner:</strong> a free risk check for any EVM address, with every scoring factor shown, plus balances, NFTs, open approvals and recent activity.</li></ul>
    <p>The assistant, generator and audit run through the Vantoris server, which holds the AI provider credential and applies per-tool rate limits.</p>

    <h2 id="how">How Txt2Txn works</h2>
    <div class="flow"><div><b>1. Describe</b><small>"Send 0.05 ETH to … on Base"</small></div><em>→</em><div><b>2. Parse</b><small>Asset, amount, network, recipient</small></div><em>→</em><div><b>3. Review</b><small>Balance and gas checks, estimated fee</small></div><em>→</em><div><b>4. Sign</b><small>In the user's wallet, or reject</small></div></div>
    <p>The parser recognises native-asset transfers and selected ERC-20 transfers on configured networks. Before hand-off, the interface checks the connected balance and estimates network fees. After signing, the user can follow transaction status, and a history of their activity is kept locally in the browser.</p>

    <h2 id="intent">Intent Match</h2>
    <p>Most losses do not come from a broken blockchain; they come from signing something different from what the user meant. Intent Match places a plain-language check between the two. The user states what they want ("swap 100 USDC for ETH", "send 0.1 ETH to my friend"), and Intent Match decodes the pending request (the method, the token, the amount, the spender or recipient and the network) and compares them.</p>
    <ul><li><strong>Match:</strong> the request does what the user said.</li><li><strong>Warning:</strong> something differs, such as the amount, the network, or a recipient the user did not mention.</li><li><strong>Danger:</strong> a pattern associated with drains, such as an unlimited approval, setApprovalForAll, or a Permit signature granted to an unknown spender.</li></ul>
    <p>The same analyser runs inside the Vantoris app and in the Vantoris Intent Match browser extension, which checks requests from any dApp before the wallet opens. It reads requests and shows a verdict; it never signs, holds keys, or changes the request. Version 0.2 decodes common transfer, approval and Permit patterns and shows a warning bar on lookalike scam domains (for example a misspelled Uniswap or OpenSea address) before the user connects a wallet. Full transaction simulation is planned.</p>

    <h2 id="scanner">Wallet Scanner</h2>
    <p>The Wallet Scanner answers a simple question before a user trusts an address: what does its public history look like? It reads public on-chain data across supported EVM networks and returns a risk score from 0 to 100, with every factor that contributed shown next to its weight.</p>
    <div class="tblwrap" style="margin:20px 0"><table class="tbl"><thead><tr><th>Band</th><th>Score</th></tr></thead><tbody><tr><td>Low</td><td>0–24</td></tr><tr><td>Medium</td><td>25–49</td></tr><tr><td>High</td><td>50–79</td></tr><tr><td>Critical</td><td>80–100</td></tr></tbody></table></div>
    <ul><li><strong>Sanctions:</strong> a match against the OFAC sanctions list sets the score to 100.</li><li><strong>Mixer exposure:</strong> the address is a mixer contract or has interacted with one.</li><li><strong>Security flags:</strong> third-party security data on theft, phishing, malicious contracts and honeypots.</li><li><strong>Counterparties:</strong> recent interaction with sanctioned or flagged addresses.</li><li><strong>Approvals:</strong> open approvals to risky or unlimited spenders.</li><li><strong>Behaviour:</strong> very new wallets and pass-through patterns.</li></ul>
    <p>The scanner accepts 0x addresses and ENS names, and also shows balances, NFTs, open approvals and recent activity per network. Owners can revoke a risky approval with one tap: the scanner prepares a zero-allowance transaction that they sign in their own wallet. Users can report scam addresses for manual review, and developers can call the same check through a free public API. It is a risk estimate from public data, not a compliance (AML) certification, and not a guarantee of how any exchange will treat a wallet. The free tier analyses the most recent activity on each network; <strong>Scanner Pro</strong> (planned, waitlist open) adds full history, continuous monitoring and alerts.</p>

    <h2 id="architecture">Architecture</h2>
    <div class="flow"><div><b>Browser UI</b><small>Posts questions to /api/ai</small></div><em>→</em><div><b>Vantoris server</b><small>Origin, size, model and rate checks</small></div><em>→</em><div><b>AI provider</b><small>Server-side credential only</small></div></div>
    <ul><li><strong>Client:</strong> static web app with wallet connection through injected EVM wallets and WalletConnect, plus a separate message-signing step for sessions.</li><li><strong>AI proxy:</strong> a Node.js server forwards requests to the AI provider. The provider key lives only in the server's environment and never reaches the page.</li><li><strong>Scan service:</strong> the server queries public block explorers, RPC endpoints, third-party security data and the OFAC list, then caches results briefly. Scans are rate limited per visitor.</li><li><strong>Extension:</strong> the Intent Match extension runs its analyser locally in the browser.</li><li><strong>Storage:</strong> session data and transaction history stay in the user's browser.</li></ul>

    <h2 id="security">Security model</h2>
    <ul><li><strong>Non-custodial:</strong> Vantoris never sees or stores private keys or seed phrases.</li><li><strong>Explicit approval:</strong> every transaction requires a signature in the user's wallet.</li><li><strong>Hardened delivery:</strong> nonce-based Content Security Policy, frame denial, strict referrer and permissions policies.</li><li><strong>Abuse controls:</strong> origin checks, request-size limits and rate limiting on the AI endpoint.</li><li><strong>Read-only analysis:</strong> Intent Match and the Wallet Scanner only read data; neither can sign or move funds.</li><li><strong>Honest limits:</strong> a gas estimate is not a simulation, AI answers are not a security audit, and a risk score is not a compliance verdict.</li></ul>

    <h2 id="networks">Networks &amp; scope</h2>
    <p>Configured networks: Ethereum, Base, Arbitrum One, Polygon, OP Mainnet and the Sepolia testnet. Supported actions: native-asset transfers and selected ERC-20 transfers. Swaps, bridges and staking are on the roadmap; until they are supported, the parser declines them.</p><p>The Wallet Scanner reads Ethereum, Base, Arbitrum One, OP Mainnet, Polygon PoS, Gnosis, ZKsync Era, Scroll, Celo, Unichain, Soneium, Mode, Lisk, Arbitrum Nova, BNB Chain and Avalanche C-Chain. Depth of data varies by network.</p>

    <h2 id="token">Token model</h2>
    <p>VANTORIS has a fixed total supply of <strong>1,000,000,000</strong> tokens. At a TGE price of <strong>$0.008</strong>, initial circulation of 170,000,000 tokens (17%: liquidity, public sale, and the TGE portions of strategic investors and marketing) gives an initial market cap of <strong>$1.36M</strong> and a fully diluted value of <strong>$8M</strong>.</p>
    <div class="tblwrap" style="margin:20px 0"><table class="tbl"><thead><tr><th>Allocation</th><th>Share</th><th>Unlock schedule</th></tr></thead><tbody>{''.join(f'<tr><td><span class="sw" style="background:{c}"></span>{a}</td><td>{v}%</td><td>{s}</td></tr>' for a,v,c,_,s in ALLOC)}</tbody></table></div>
    <p><a href="./tokenomics.html">See the full tokenomics and unlock curve →</a></p>

    <h2 id="utility">Token utility</h2>
    <p>VANTORIS is designed as a utility token for access to the Vantoris product suite. The model below is the planned design; it goes live in phases after TGE and may change.</p>
    <ul><li><strong>Pay for subscriptions:</strong> Scanner Pro and other paid plans can be paid in VANTORIS at a 25% discount to the standard price.</li><li><strong>Stake for access:</strong> holders who stake VANTORIS unlock Pro or Elite features instead of paying monthly. Staking amounts will be set before launch.</li><li><strong>Buyback and burn:</strong> 20% of subscription revenue is planned for buying VANTORIS on the open market and burning it.</li><li><strong>Community rewards:</strong> users who report confirmed scam addresses and phishing contracts are rewarded in VANTORIS.</li><li><strong>Governance:</strong> holders vote on new networks, scanner data sources and grant priorities.</li><li><strong>Developer grants:</strong> funding for builders who integrate Vantoris checks into wallets and dApps.</li></ul>
    <div class="tblwrap" style="margin:20px 0"><table class="tbl"><thead><tr><th>Tier</th><th>Access</th><th>How</th></tr></thead><tbody><tr><td>Explorer</td><td>Free scans, Intent Match, limited daily AI questions</td><td>Free</td></tr><tr><td>Pro</td><td>Full scan history, monitoring and alerts, higher AI limits</td><td>$20/month, 25% less in VANTORIS, or stake</td></tr><tr><td>Elite</td><td>API access, team features, priority AI</td><td>Stake (amount set before launch)</td></tr></tbody></table></div>
    <p>VANTORIS gives access to software. It does not represent equity, a claim on revenue, or a promise of profit.</p>

    <h2 id="roadmap">Roadmap</h2>
    <div class="tblwrap" style="margin:20px 0"><table class="tbl"><thead><tr><th>Phase</th><th>Milestones</th></tr></thead><tbody>
    <tr><td><strong>Phase 1</strong><br>Q4 2026</td><td>Website and Sepolia testnet preview · Txt2Txn · Intent Match v0.1 and browser extension · Wallet Scanner (free) · Scanner Pro waitlist</td></tr>
    <tr><td><strong>Phase 2</strong><br>Q1 2027</td><td>AI tools live · Ethereum and Base mainnet · token contract audit · TGE · DEX liquidity · first exchange listing · Chrome Web Store release</td></tr>
    <tr><td><strong>Phase 3</strong><br>Q2 2027</td><td>Scanner Pro launch · token payments and staking tiers · buyback and burn · Arbitrum, Polygon and OP mainnet · mobile web app</td></tr>
    <tr><td><strong>Phase 4</strong><br>H2 2027</td><td>Transaction simulation · governance · developer API and SDK · swaps through aggregators · wallet and dApp partnerships</td></tr>
    </tbody></table></div>
    <p>Dates are targets and depend on testing, audits and market conditions.</p>

    <h2 id="team">Team</h2>
    <ul><li><strong>Reinier Dirk:</strong> Co-Founder</li><li><strong>Andrew Wainwright:</strong> Co-Founder</li></ul>
    <p><a href="./index.html#team">Meet the team →</a></p>

    <h2 id="status">Current status</h2>
    <p>Vantoris is in a <strong>testnet preview on Sepolia</strong>. Txt2Txn transfers of Sepolia ETH are live in the preview. Intent Match v0.1 is live in the app and as a downloadable browser extension, and the Wallet Scanner is live and free to use. The assistant, contract generator and AI audit are built in and switch on as the AI service goes live. Mainnet networks open after testing is complete.</p>

    <h2 id="risks">Risks &amp; disclaimer</h2>
    <p>Digital assets carry risk, including total loss. Smart contracts, wallets and networks can fail. AI output can be wrong; always check the final request in your wallet before signing. This document is for information only and is not an offer to sell, or a solicitation to buy, any token or security, and it is not financial, legal or tax advice. Token figures, utility and roadmap dates describe the planned model and may change before TGE. Risk scores are estimates from public data and can be wrong in both directions.</p>
  </article>
</div>
</main>
'''+FOOT

tech=head('Vantoris Technical Overview','How Vantoris is built: client, AI proxy, wallet hand-off, security controls and deployment.','technical-overview.html')+f'''
<main>
<section class="hero" style="padding-bottom:40px"><div class="wrap"><span class="pill"><i></i>For developers and reviewers</span><h1>Technical <span class="grad">overview</span></h1><p class="lede">How Vantoris is put together, what it does, and what it deliberately doesn't.</p></div></section>
<section style="padding-top:20px"><div class="wrap">
  <div class="cards">
    <div class="card rv"><div class="ico">{I['wallet']}</div><h3>Wallet connection</h3><p>Injected EVM wallets and WalletConnect, with a message-signing step that is separate from sending a transaction.</p></div>
    <div class="card rv"><div class="ico">{I['bolt']}</div><h3>Transfer preparation</h3><p>A parser for native assets and selected ERC-20 transfers on configured networks, with balance and gas checks.</p></div>
    <div class="card rv"><div class="ico">{I['eye']}</div><h3>Review &amp; status</h3><p>Detail review, wallet confirmation, transaction status and browser-local history.</p></div>
  </div>
</div></section>
<section class="alt"><div class="wrap split">
  <div class="rv"><span class="kicker">AI request path</span><h2>No secrets in the browser</h2><p>The page posts questions to a same-origin endpoint. The server validates and forwards them with a credential held only in its environment.</p></div>
  <div class="rv"><div class="flow" style="flex-direction:column"><div><b>Browser UI</b><small>POST /api/ai, no provider key in the page</small></div><div><b>Vantoris Node server</b><small>Method, origin, size, model and per-IP rate checks</small></div><div><b>AI provider</b><small>Bearer credential from server environment</small></div></div></div>
</div></section>
<section><div class="wrap split">
  <div class="rv"><span class="kicker">Hardening</span><h2>Security controls</h2><p>Defence in depth from the edge to the app.</p></div>
  <ul class="list rv">
    <li><div><b>Content Security Policy</b>Per-request nonce for scripts; no third-party script origins beyond the module CDN.</div></li>
    <li><div><b>Isolation headers</b>Frame denial, COOP/CORP same-origin, strict referrer and permissions policies.</div></li>
    <li><div><b>Sandboxed service</b>Runs as an unprivileged system user, loopback-bound, behind a TLS reverse proxy.</div></li>
    <li><div><b>Scope limits</b>Swap, bridge and stake intents are declined until supported.</div></li>
  </ul>
</div></section>
<section class="alt"><div class="wrap">
  <div class="head rv"><span class="kicker">Stack</span><h2>Runtime &amp; deployment</h2></div>
  <div class="tblwrap rv"><table class="tbl"><tbody>
    <tr><td>Runtime</td><td>Node.js 20+</td></tr>
    <tr><td>Networks</td><td>Ethereum, Base, Arbitrum One, Polygon, OP Mainnet, Sepolia (testnet)</td></tr>
    <tr><td>Wallets</td><td>Injected EVM wallets, WalletConnect</td></tr>
    <tr><td>Storage</td><td>Browser-local session and history</td></tr>
    <tr><td>Configuration</td><td>APP_ORIGIN set to the public origin; AI provider key in the host's secret manager</td></tr>
  </tbody></table></div>
</div></section>
<section style="padding-top:0"><div class="wrap"><div class="band rv"><h2>Go deeper</h2><p>Product, architecture and token model in one document.</p><div class="cta"><a class="btn btn-p" href="./whitepaper.html">Read the whitepaper</a><a class="btn btn-g" href="./app.html">Open the app</a></div></div></div></section>
</main>
'''+FOOT

SCANNER_BODY=f'''
<main class="scanner">
<section class="hero scanhero" id="scan">
  <div class="wrap">
    <span class="pill"><i></i>Free · no sign-up · public data only</span>
    <h1>Check a wallet <span class="grad">before you trust it.</span></h1>
    <p class="lede">Paste any EVM address or ENS name. Vantoris reads public on-chain data across networks and returns a risk estimate with every factor shown, plus balances, NFTs, open approvals and recent activity.</p>
    <form class="scanform" id="scanForm" autocomplete="off" novalidate>
      <label class="sr-only" for="scanAddr">Wallet address</label>
      <input id="scanAddr" name="address" inputmode="text" spellcheck="false" placeholder="0x… address or name.eth" maxlength="255" required>
      <button class="btn btn-p" id="scanBtn" type="submit">Scan wallet</button>
    </form>
    <div class="scanhint"><button type="button" class="linkbtn" data-example="0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045">Try an example</button><span id="chainList">Checks Ethereum, Base, Arbitrum, OP Mainnet, Polygon, Gnosis, ZKsync, Scroll, BNB Chain, Avalanche and more.</span></div>
    <p class="disc" id="disc">Risk estimate from public on-chain data. Not a compliance (AML) certification and not a guarantee of how any exchange will treat this wallet.</p>
  </div>
</section>

<section class="results" id="results" hidden>
  <div class="wrap">
    <div class="scanstatus" id="scanStatus" role="status" aria-live="polite"></div>
    <div id="resBody" hidden>
      <div class="rgrid">
        <div class="rcard gaugecard">
          <svg class="gauge" viewBox="0 0 220 130" aria-hidden="true"><path d="M20 115 A90 90 0 0 1 200 115" class="g-bg"/><path d="M20 115 A90 90 0 0 1 200 115" class="g-fg" id="gArc"/></svg>
          <div class="gval"><b id="gScore">0</b><span id="gBand">Low</span></div>
          <p class="gsub">Risk score 0–100 · higher is riskier</p>
        </div>
        <div class="rcard">
          <span class="kicker">Wallet</span>
          <div class="addrline"><code id="sAddr"></code><button type="button" class="linkbtn" id="copyAddr">Copy</button></div>
          <div class="ens" id="sEns"></div>
          <div class="kv">
            <div><span>Est. value</span><b id="sUsd">–</b></div>
            <div><span>Active networks</span><b id="sChains">–</b></div>
            <div><span>First activity</span><b id="sFirst">–</b></div>
            <div><span>Last activity</span><b id="sLast">–</b></div>
          </div>
          <div class="tags" id="sTags"></div>
          <div class="watchrow"><button type="button" class="btn btn-g" id="watchBtn">🔔 Watch this wallet</button><a class="btn btn-g" id="tgBtn" hidden target="_blank" rel="noopener">✈️ Alerts on Telegram</a><span class="small muted" id="watchMsg" role="status"></span></div>
        </div>
      </div>

      <div class="rcard">
        <div class="rhead"><h3>Risk factors</h3><button type="button" class="linkbtn" id="howBtn" aria-expanded="false">How the score works</button></div>
        <ul class="factors" id="factors"></ul>
        <div class="how" id="how" hidden></div>
        <p class="disc small" id="disc2"></p>
      </div>

      <div class="rcard">
        <div class="rhead"><h3>Balances by network</h3><span class="muted small" id="covNote"></span></div>
        <div class="chains" id="chains"></div>
      </div>

      <div class="rcard">
        <div class="rhead"><h3>Open approvals</h3><span class="muted small">Found in recent transactions, verified on-chain where possible. Revoke works when the connected wallet is the scanned address.</span></div><p class="small" id="revokeMsg" role="status"></p>
        <div id="approvals"></div>
      </div>

      <div class="r2">
        <div class="rcard"><div class="rhead"><h3>Top counterparties</h3></div><div id="cps"></div></div>
        <div class="rcard"><div class="rhead"><h3>NFTs</h3><span class="muted small" id="nftNote"></span></div><div id="nfts"></div></div>
      </div>

      <div class="rcard">
        <div class="rhead"><h3>Recent transactions</h3></div>
        <div id="txs"></div>
      </div>
      <p class="muted small" id="srcNote"></p>
    </div>
  </div>
</section>

<section class="alt" id="pricing">
  <div class="wrap">
    <div class="head c rv"><span class="kicker">Pricing</span><h2>Start free. Go Pro when you need more.</h2><p>Pro is not available yet. Join the waitlist and we will email you when it opens.</p></div>
    <div class="plans">
      <div class="plan rv">
        <h3>Free</h3>
        <div class="price"><b>$0</b><span>/ month</span></div>
        <ul class="list">
          <li><div><b>Risk score with every factor shown</b>Sanctions, mixer exposure, security flags, approvals</div></li>
          <li><div><b>Balances on all supported networks</b>Native coins, tokens and NFTs where the source provides them</div></li>
          <li><div><b>Recent activity</b>Latest transactions and top counterparties</div></li>
          <li><div><b>Watchlist alerts (beta)</b>Up to 5 wallets, checked every 6 hours, browser notifications</div></li>
          <li><div><b>Limited scans per day</b>Fair-use limits per visitor</div></li>
        </ul>
        <a class="btn btn-g" href="#scan" id="freeCta">Scan a wallet</a>
      </div>
      <div class="plan pro rv">
        <span class="badge">50% off · launch discount</span>
        <h3>Pro</h3>
        <div class="price"><s>$40</s><b>$20</b><span>/ month</span></div>
        <ul class="list">
          <li><div><b>Full history</b>Every transaction and counterparty, not just the latest page</div></li>
          <li><div><b>Bigger watchlist, faster checks</b>More wallets, checked more often, with more alert channels</div></li>
          <li><div><b>PDF report</b>A shareable summary of the scan and its factors</div></li>
          <li><div><b>API access</b>Run scans from your own tools</div></li>
        </ul>
        <form class="wlform" id="wlForm" novalidate>
          <label class="sr-only" for="wlEmail">Email</label>
          <input id="wlEmail" type="email" placeholder="you@example.com" required maxlength="254" autocomplete="email">
          <input type="text" name="website" id="wlHp" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true">
          <button class="btn btn-p" type="submit">Join the Pro waitlist</button>
        </form>
        <p class="small muted" id="wlMsg">Coming soon. No payment is taken today.</p>
      </div>
    </div>
  </div>
</section>

<section id="watch">
  <div class="wrap narrow">
    <div class="head rv"><span class="kicker">Watchlist · beta</span><h2>Get alerted when a wallet changes</h2><p>Watch up to 5 wallets for free. Vantoris re-checks them every 6 hours and sends a browser notification when the risk band rises, a new security flag appears, or a new risky approval opens. Browser alerts reach this browser on this device only. <span id="tgLine" hidden>Prefer Telegram? Use our <a id="tgLink" target="_blank" rel="noopener">alerts bot</a> and send /watch with any address.</span></p></div>
    <div class="rcard rv">
      <div id="watchList"><p class="empty">No wallets watched in this browser yet. Scan a wallet and press Watch this wallet.</p></div>
      <div class="cta" style="margin-top:14px"><button type="button" class="btn btn-g" id="watchTest" hidden>Send a test notification</button><button type="button" class="btn btn-g" id="watchOff" hidden>Turn off all alerts</button></div>
      <p class="small muted" id="watchNote">On iPhone and iPad, add this site to your Home Screen first; Safari only allows notifications from installed web apps.</p>
    </div>
  </div>
</section>

<section class="alt" id="report">
  <div class="wrap narrow">
    <div class="head rv"><span class="kicker">Community</span><h2>Report a scam address</h2><p>Seen a drainer, phishing contract or fake token? Send it in. Every report is reviewed by hand before it affects anything, and false reports are discarded.</p></div>
    <form class="rform rv" id="rpForm" novalidate>
      <label for="rpAddr">Address</label>
      <input id="rpAddr" spellcheck="false" placeholder="0x…" maxlength="42" required>
      <label for="rpCat">What kind of scam?</label>
      <select id="rpCat" required><option value="">Choose one</option><option value="phishing">Phishing site or contract</option><option value="drainer">Wallet drainer</option><option value="rug-pull">Rug pull</option><option value="fake-token">Fake or copycat token</option><option value="impersonation">Impersonation</option><option value="investment-scam">Investment scam</option><option value="other">Other</option></select>
      <label for="rpDetails">What happened?</label>
      <textarea id="rpDetails" rows="4" maxlength="2000" placeholder="Describe what happened, with dates and links where you can." required></textarea>
      <label for="rpEvidence">Evidence link (optional)</label>
      <input id="rpEvidence" type="url" maxlength="500" placeholder="https://… transaction, post or screenshot">
      <label for="rpContact">Contact for follow-up (optional)</label>
      <input id="rpContact" maxlength="200" placeholder="Email or Telegram handle">
      <input type="text" id="rpHp" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true">
      <button class="btn btn-p" type="submit">Send report</button>
      <p class="small muted" id="rpMsg" role="status">Rewards for confirmed reports are planned for after the token launch.</p>
    </form>
  </div>
</section>

<section>
  <div class="wrap narrow">
    <div class="head rv"><span class="kicker">Good to know</span><h2>What this scan is, and what it isn't</h2></div>
    <details class="q"><summary>Where does the data come from?</summary><p>Public block explorers (Blockscout instances and Routescan), public network RPC endpoints, GoPlus Security's public address, token and approval checks, and a public mirror of the US Treasury OFAC list of sanctioned digital-currency addresses. Coverage differs by network and is shown next to each one.</p></details>
    <details class="q"><summary>Does a low score mean a wallet is safe?</summary><p>No. The score only reflects what public data shows today. It is a risk estimate, not a compliance (AML) certification, and it does not predict how any exchange or service will treat the wallet.</p></details>
    <details class="q"><summary>Do you identify who owns a wallet?</summary><p>No. Vantoris never claims to know who controls an address. Names shown are public explorer labels or ENS names attached to the address.</p></details>
    <details class="q"><summary>How do I remove an approval?</summary><p>If you scanned your own wallet, press Revoke next to an approval. Your wallet opens with a transaction that sets that allowance to zero; you review and sign it yourself and pay the network fee. Vantoris never asks for your keys. You can also use revoke.cash.</p></details>
    <details class="q"><summary>Is there an API?</summary><p>Yes. <a href="./api.html">The free public API</a> returns the same risk score as JSON, with fair-use limits.</p></details>
  </div>
</section>
</main>
'''

scan=head('Vantoris Wallet Scanner | Free EVM wallet risk check','Paste any EVM address to get a transparent risk estimate from public on-chain data: sanctions and mixer exposure, security flags, open approvals, balances, NFTs and recent activity across chains.','scanner.html')+SCANNER_BODY+FOOT.replace('{EXTRA}','<script src="./scanner.js?v=5" defer></script>\n')

API_BODY='''
<main>
<section class="hero" style="padding-bottom:30px"><div class="wrap"><span class="pill"><i></i>Free · no key needed</span><h1>Wallet Scanner <span class="grad">API</span></h1><p class="lede">Run the same risk check the Wallet Scanner uses from your own wallet, dApp or bot.</p></div></section>
<section style="padding-top:10px"><div class="wrap narrow prose api">
  <h2>Scan an address</h2>
  <pre>GET https://www.vantoris.xyz/api/v1/scan?address=0xd8dA6BF26964aF9D7eEd9e03E53415D37aA96045</pre>
  <p><code>address</code> takes a 0x address or an ENS name ending in .eth. Optional <code>chains</code> takes a comma-separated list of network keys (for example <code>ethereum,base,optimism</code>); see <code>/api/scan/info</code> for the keys.</p>
  <h2>Response</h2>
  <pre>{
  "apiVersion": 1,
  "address": "0x…",
  "ens": "vitalik.eth",
  "risk": { "score": 5, "band": "Low", "factors": [ { "key": "…", "label": "…", "points": 5, "detail": "…" } ] },
  "chains": [ { "chain": "ethereum", "name": "Ethereum", "usd": 1234.5, "txCount": 1500 } ],
  "approvals": [ { "chain": "ethereum", "token": "0x…", "spender": "0x…", "unlimited": true, "risk": "medium" } ],
  "scannedAt": "2026-11-24T08:00:00.000Z",
  "disclaimer": "…",
  "limits": { "scansLeftToday": 39 }
}</pre>
  <p>Bands: Low 0–24, Medium 25–49, High 50–79, Critical 80–100. An OFAC sanctions match sets the score to 100.</p>
  <h2>Limits</h2>
  <ul><li>6 requests per minute and 40 per day per IP.</li><li>Errors return JSON with an <code>error</code> field: 400 bad input, 404 ENS name not found, 429 limit reached, 502 data source busy.</li><li>CORS is open, so you can call it from a browser.</li><li>Higher limits with API keys are planned for the Elite tier.</li></ul>
  <h2>Terms</h2>
  <p>The score is a risk estimate from public on-chain data. It is not a compliance (AML) certification and not a guarantee of how any exchange will treat a wallet. Show this to your users when you display a score.</p>
  <p><a class="btn btn-p" href="./scanner.html">Try the scanner</a></p>
</div></section>
</main>
'''
apip=head('Vantoris Wallet Scanner API','Free public API for the Vantoris wallet risk score: sanctions, mixer exposure, security flags and open approvals for any EVM address.','api.html')+API_BODY+FOOT
for n,c in [('index.html',index),('tokenomics.html',tok),('whitepaper.html',wp),('technical-overview.html',tech),('scanner.html',scan),('api.html',apip)]:
    c=c.replace('{EXTRA}','')
    open(os.path.join(D,n),'w').write(c)
print('ok')
