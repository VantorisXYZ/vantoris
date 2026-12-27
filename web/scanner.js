(function(){
  'use strict';
  var $=function(id){return document.getElementById(id)};
  var form=$('scanForm'),input=$('scanAddr'),btn=$('scanBtn'),results=$('results'),status=$('scanStatus'),body=$('resBody');
  if(!form)return;
  var INFO=null;
  function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]})}
  function short(a){a=String(a||'');return a.length>14?a.slice(0,6)+'…'+a.slice(-4):a}
  function usd(n){if(n==null||!isFinite(n))return '–';var a=Math.abs(n);return '$'+(a>=1e9?(n/1e9).toFixed(2)+'B':a>=1e6?(n/1e6).toFixed(2)+'M':a>=1e4?Math.round(n).toLocaleString('en-US'):(a>0&&a<0.01)?'<0.01':n.toLocaleString('en-US',{maximumFractionDigits:2}))}
  function amt(n){if(n==null||!isFinite(n))return '–';var a=Math.abs(n);if(a===0)return '0';if(a<0.0001)return '<0.0001';if(a>=1e12)return n.toExponential(2);return n.toLocaleString('en-US',{maximumFractionDigits:a>=1000?0:a>=1?4:6})}
  function date(ts){if(!ts)return '–';var d=new Date(ts);return d.toLocaleDateString(undefined,{year:'numeric',month:'short',day:'numeric'})}
  function ago(ts){if(!ts)return '–';var s=(Date.now()-ts)/1000;if(s<3600)return Math.max(1,Math.round(s/60))+'m ago';if(s<86400)return Math.round(s/3600)+'h ago';if(s<86400*60)return Math.round(s/86400)+'d ago';return date(ts)}
  function safeUrl(u){return /^https:\/\/[a-z0-9.-]+\//i.test(String(u||''))?u:'#'}
  function bandClass(b){return 'b-'+String(b||'low').toLowerCase()}
  var BANDCOL={Low:'#35bda5',Medium:'#d9a95c',High:'#e2766f',Critical:'#ff5f56'};

  fetch('/api/scan/info').then(function(r){return r.ok?r.json():null}).then(function(j){
    if(!j)return;INFO=j;
    if(j.disclaimer){$('disc').textContent=j.disclaimer}
    var names=j.chains.map(function(c){return c.name});
    names=names.concat(names.indexOf('TON')<0?['TON']:[]);$('chainList').textContent='Checks '+names.length+' networks: '+names.join(', ')+'.';
  }).catch(function(){});

  document.querySelectorAll('[data-example]').forEach(function(b){b.addEventListener('click',function(){input.value=b.getAttribute('data-example');form.requestSubmit?form.requestSubmit():form.dispatchEvent(new Event('submit',{cancelable:true}))})});
  var fc=$('freeCta');if(fc)fc.addEventListener('click',function(){setTimeout(function(){input.focus()},300)});
  $('copyAddr').addEventListener('click',function(){var t=$('sAddr').textContent;if(navigator.clipboard)navigator.clipboard.writeText(t).then(function(){$('copyAddr').textContent='Copied';setTimeout(function(){$('copyAddr').textContent='Copy'},1500)})});
  $('howBtn').addEventListener('click',function(){var h=$('how');h.hidden=!h.hidden;this.setAttribute('aria-expanded',!h.hidden)});

  form.addEventListener('submit',function(e){
    e.preventDefault();
    var a=input.value.trim();
    var nm=a.toLowerCase().replace(/\s+/g,' ');
    var J={'shakib shams':['100%','Scam','#e5484d','100% scam detected.','Just kidding. This is a joke, not a real assessment.'],'alireza armand':['0%','Fully trusted','#35bda5','Completely trustworthy.','Just kidding. This is a joke, not a real assessment.']};
    if(J[nm]){var j=J[nm];results.hidden=false;body.hidden=true;status.className='scanstatus joke';status.innerHTML='<div style="text-align:center;padding:28px 16px;border:1px solid '+j[2]+';border-radius:18px;background:rgba(255,255,255,.03)"><div style="font-size:3rem;font-weight:800;color:'+j[2]+'">'+j[0]+'</div><div style="font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:'+j[2]+';margin:4px 0 12px">'+j[1]+'</div><div style="font-size:1.15rem;font-weight:700">'+esc(input.value.trim())+': '+j[3]+'</div><div style="margin-top:10px;opacity:.7">'+j[4]+'</div></div>';results.scrollIntoView({behavior:'smooth',block:'start'});return}
    var isEns=/^([a-z0-9-]+\.)+eth$/i.test(a);
    if(!/^0x[0-9a-fA-F]{40}$/.test(a)&&!isEns&&!/^(-?[01]:[0-9a-fA-F]{64}|[A-Za-z0-9_-]{48})$/.test(a)){results.hidden=false;body.hidden=true;status.className='scanstatus err';status.textContent='Enter a valid EVM address (0x followed by 40 hex characters), an ENS name ending in .eth, or a TON address (EQ…/UQ…).';return}
    if(isEns)a=a.toLowerCase();
    try{history.replaceState(null,'','?address='+a)}catch(_){}
    scan(a);
  });

  function scan(a){
    results.hidden=false;body.hidden=true;btn.disabled=true;
    status.className='scanstatus';status.innerHTML='<span class="spin"></span>Scanning public data across networks. This usually takes 5–20 seconds…';
    results.scrollIntoView({behavior:'smooth',block:'start'});
    fetch('/api/scan?address='+encodeURIComponent(a)).then(function(r){return r.json().then(function(j){return {ok:r.ok,j:j}})})
    .then(function(x){
      btn.disabled=false;
      if(!x.ok){status.className='scanstatus err';status.textContent=x.j&&x.j.error||'Scan failed.';return}
      render(x.j);
    }).catch(function(){btn.disabled=false;status.className='scanstatus err';status.textContent='Scan failed. Check your connection and try again.'});
  }

  function render(d){
    var lim=d.plan&&d.plan.scansLeftToday!=null?' · '+d.plan.scansLeftToday+' free scans left today':'';
    status.className='scanstatus';status.textContent='Scanned '+new Date(d.scannedAt).toLocaleString()+(d.cached?' (cached)':'')+lim;
    body.hidden=false;
    // gauge
    var sc=d.risk.score,band=d.risk.band,arc=$('gArc');
    arc.style.stroke=BANDCOL[band]||'#35bda5';
    requestAnimationFrame(function(){arc.style.strokeDashoffset=String(283-283*Math.max(0,Math.min(100,sc))/100)});
    $('gScore').textContent=sc;var gb=$('gBand');gb.textContent=band;gb.className=bandClass(band);
    // summary
    $('sAddr').textContent=d.address;
    $('sEns').textContent=d.ens||'';
    $('sUsd').textContent=usd(d.summary.totalUsd);
    $('sChains').textContent=d.summary.activeChains+' of '+d.chains.length;
    $('sFirst').textContent=d.summary.firstActivity?(d.summary.firstActivityComplete?'':'≤ ')+date(d.summary.firstActivity):'–';$('sFirst').title=d.summary.firstActivityComplete?'':'Some networks did not return their first transaction, so the real first activity may be earlier.';
    $('sLast').textContent=d.summary.lastActivity?ago(d.summary.lastActivity):'–';
    var tags=[];
    if(d.summary.delegated7702)tags.push('<span class="tag">EIP-7702 smart account</span>');
    else if(d.summary.isContract)tags.push('<span class="tag">Contract</span>');
    (d.summary.explorerTags||[]).forEach(function(t){tags.push('<span class="tag">'+esc(t)+'</span>')});
    (d.goplus&&d.goplus.flags||[]).forEach(function(f){tags.push('<span class="tag t-high">GoPlus: '+esc(f)+'</span>')});
    if(d.goplus&&!d.goplus.available)tags.push('<span class="tag t-medium">GoPlus check unavailable</span>');
    $('sTags').innerHTML=tags.join('');
    // factors
    var f=d.risk.factors||[];
    $('factors').innerHTML=f.length?f.map(function(x){return '<li><span class="pts">+'+x.points+'</span><div><b>'+esc(x.label)+'</b><small>'+esc(x.detail||'')+'</small></div></li>'}).join('')
      :'<li><span class="pts ok">0</span><div><b>No risk factors found</b><small>Nothing in the checked sources flagged this address or its recent counterparties. That is not a guarantee.</small></div></li>';
    $('disc2').textContent=d.risk.disclaimer;
    var w=d.weights||(INFO&&INFO.weights)||{};
    $('how').innerHTML='<p class="small">Points add up and are capped at 100. A sanctions match sets the score to 100. Bands: '+(d.bands||[]).map(function(b,i,arr){var lo=i?arr[i-1].max+1:0;return esc(b.label)+' '+lo+'–'+b.max}).join(' · ')+'.</p><table><tbody>'+
      Object.keys(w).map(function(k){var x=w[k];return '<tr><td>'+esc(x.label)+'</td><td>'+(x.critical?'sets 100':'+'+x.points+(x.cap?' each, max '+x.cap:''))+'</td></tr>'}).join('')+'</tbody></table>';
    // chains
    var lim2=d.chains.filter(function(c){return c.status==='limited'}).map(function(c){return c.name});
    $('covNote').textContent=lim2.length?'Limited data: '+lim2.join(', '):'';
    var chains=d.chains.slice().sort(function(a,b){return (b.active-a.active)||(b.usd-a.usd)});
    $('chains').innerHTML=chains.map(function(c){
      var st=c.status==='ok'?'Full':c.status==='partial'?'Partial':c.status==='limited'?'Limited':'Error';
      var nat=c.native?amt(c.native.amount)+' '+esc(c.native.symbol)+(c.native.usd!=null?' <span class="muted small">'+usd(c.native.usd)+'</span>':''):'<span class="muted">'+esc(c.error||'Unavailable')+'</span>';
      var meta=[];
      if(c.tokenCount)meta.push(c.tokenCount+(c.tokensMore?'+':'')+' tokens');
      if(c.nftCount)meta.push(c.nftCount+(c.nftMore?'+':'')+' NFTs');
      if(c.txCount!=null)meta.push(Number(c.txCount).toLocaleString('en-US')+' txs');
      if(c.usd)meta.push('≈ '+usd(c.usd));
      var why=c.limitedReason||(c.partial&&c.partial.length?'Missing: '+c.partial.join(', '):'');
      var toks=(c.tokens||[]).length?'<details><summary>Tokens</summary><ul class="toks">'+c.tokens.map(function(t){return '<li title="'+esc(t.name)+'"><span'+(t.flagged?' class="fl"':'')+'>'+esc(t.symbol)+(t.flagged?' ⚠ '+esc(t.flagged):'')+'</span><span>'+amt(t.amount)+(t.usd!=null?' · '+usd(t.usd):'')+'</span></li>'}).join('')+'</ul></details>':'';
      return '<div class="chain'+(c.active?'':' idle')+'"><div class="ct"><b>'+esc(c.name)+'</b><span class="st st-'+esc(c.status)+'" title="'+esc(why)+'">'+st+'</span></div><div class="bal">'+nat+'</div><div class="meta2">'+(meta.join(' · ')||(c.active?'':'No activity found'))+'</div>'+(why?'<div class="meta2">'+esc(why)+'</div>':'')+toks+(c.explorer?'<div class="meta2"><a href="'+esc(safeUrl(c.explorer))+'" target="_blank" rel="noopener noreferrer">Explorer ↗</a></div>':'')+'</div>';
    }).join('');
    // approvals
    var ap=d.approvals||[];
    $('approvals').innerHTML=ap.length?'<div class="dtw"><table class="dt resp"><thead><tr><th>Network</th><th>Token</th><th>Spender</th><th>Allowance</th><th>Risk</th><th></th></tr></thead><tbody>'+ap.map(function(a){
      var r=a.risk||'low';var why=a.malicious&&a.malicious.length?'GoPlus: '+a.malicious.join(', ').replace(/_/g,' '):a.spenderIsContract===false?'Spender is not a contract':a.spenderOpenSource===false?'Spender code not verified':a.unlimited&&!a.spenderTrusted?'Unlimited':'';
      return '<tr><td data-l="Network">'+esc(a.chainName)+'</td><td data-l="Token" class="ink">'+esc(a.tokenName||short(a.token))+'</td><td data-l="Spender"><span class="mono" title="'+esc(a.spender)+'">'+esc(a.spenderName||short(a.spender))+'</span></td><td data-l="Allowance">'+(a.kind==='nft-all'?'All NFTs':a.unlimited?'Unlimited':'Limited')+'</td><td data-l="Risk"><span class="tag t-'+esc(r)+'" title="'+esc(why)+'">'+esc(r)+'</span></td><td data-l="Revoke"><button type="button" class="rvk" data-i="'+ap.indexOf(a)+'">Revoke</button></td></tr>';
    }).join('')+'</tbody></table></div>':'<p class="empty">No open approvals found in recent transactions. Older approvals may still exist; <a href="https://revoke.cash/address/'+esc(d.address)+'" target="_blank" rel="noopener noreferrer">check on revoke.cash ↗</a></p>';
    LAST=d;var isTon=d.network==='ton';if(isTon){$('approvals').innerHTML='<p class="empty">TON has no token approvals, so there is nothing to revoke.</p>'}if(window.vWatchRefresh)window.vWatchRefresh();
    // counterparties
    var cps=d.topCounterparties||[];
    $('cps').innerHTML=cps.length?'<div class="dtw"><table class="dt resp"><thead><tr><th>Address</th><th>Network</th><th>Txs</th><th>Last</th></tr></thead><tbody>'+cps.map(function(c){
      var fl=(c.flags||[]).map(function(x){return ' <span class="tag t-high">'+esc(x)+'</span>'}).join('');
      return '<tr><td data-l="Address"><span class="mono" title="'+esc(c.address)+'">'+esc(c.name||short(c.address))+'</span>'+fl+'</td><td data-l="Network">'+esc(c.chain)+'</td><td data-l="Txs">'+c.interactions+'</td><td data-l="Last">'+ago(c.last)+'</td></tr>'}).join('')+'</tbody></table></div>':'<p class="empty">No counterparties in the data available.</p>';
    // nfts
    var nfts=[];var ncount=0,nmore=false;d.chains.forEach(function(c){ncount+=c.nftCount||0;nmore=nmore||c.nftMore;(c.nfts||[]).forEach(function(n){nfts.push({c:c.name,n:n})})});
    $('nftNote').textContent=ncount?ncount+(nmore?'+':'')+' found':'';
    $('nfts').innerHTML=nfts.length?'<ul class="nftl">'+nfts.slice(0,24).map(function(x){return '<li title="'+esc(x.n.collection+' #'+x.n.tokenId)+'"><b>'+esc(x.n.collection)+'</b> #'+esc(String(x.n.tokenId).slice(0,12))+'<br><span class="small">'+esc(x.c)+(x.n.flagged?' · ⚠ flagged':'')+'</span></li>'}).join('')+'</ul>':'<p class="empty">No NFTs found on networks with NFT data.</p>';
    // txs
    var tx=d.recentTransactions||[];
    $('txs').innerHTML=tx.length?'<div class="dtw"><table class="dt resp"><thead><tr><th>When</th><th>Network</th><th>Dir</th><th>Method</th><th>Counterparty</th><th>Value</th><th></th></tr></thead><tbody>'+tx.slice(0,20).map(function(t){
      var cp=t.direction==='out'?t.to:t.from;
      return '<tr><td data-l="When">'+ago(t.ts)+'</td><td data-l="Network">'+esc(t.chain)+'</td><td data-l="Dir"><span class="dir '+(t.direction==='out'?'out':'in')+'">'+(t.direction==='out'?'OUT':'IN')+'</span></td><td data-l="Method">'+esc(t.method||'transfer')+'</td><td data-l="Counterparty"><span class="mono" title="'+esc(cp)+'">'+esc(short(cp))+'</span></td><td data-l="Value" class="ink">'+amt(t.value)+' '+esc(t.symbol)+'</td><td data-l="Link"><a href="'+esc(safeUrl(t.url))+'" target="_blank" rel="noopener noreferrer">View ↗</a></td></tr>'}).join('')+'</tbody></table></div>':'<p class="empty">No recent transactions in the data available.</p>';
    var sl=d.sanctionsList||{};
    $('srcNote').textContent=(d.notes||[]).join(' ')+(sl.entries?' Sanctions list: '+sl.entries+' EVM addresses, updated '+date(sl.fetchedAt)+'.':' Sanctions list not loaded yet.');
  }

  // auto-scan from ?address=
  var q=new URLSearchParams(location.search).get('address');
  if(q&&(/^0x[0-9a-fA-F]{40}$/.test(q)||/^([a-z0-9-]+\.)+eth$/i.test(q)||/^(-?[01]:[0-9a-fA-F]{64}|[A-Za-z0-9_-]{48})$/.test(q))){input.value=q;scan(q)}


  // one-tap revoke (user signs in their own wallet; only when connected account == scanned address)
  var LAST=null;
  function pad64(a){return a.toLowerCase().replace(/^0x/,'').padStart(64,'0')}
  document.addEventListener('click',function(e){
    var b=e.target.closest&&e.target.closest('.rvk');if(!b||!LAST)return;
    var a=(LAST.approvals||[])[+b.getAttribute('data-i')];if(!a)return;
    var m=$('revokeMsg');
    var eth=window.ethereum;
    if(!eth){m.textContent='No browser wallet found. Open this page in a wallet browser, or use revoke.cash.';return}
    b.disabled=true;m.textContent='Open your wallet to continue…';
    var from;
    eth.request({method:'eth_requestAccounts'}).then(function(acc){
      from=acc&&acc[0];
      if(!from||from.toLowerCase()!==(LAST.watchKey||LAST.address.toLowerCase()))throw {msg:'Connect the wallet you scanned ('+short(LAST.address)+'). Only its owner can revoke its approvals.'};
      return eth.request({method:'wallet_switchEthereumChain',params:[{chainId:'0x'+Number(a.chainId).toString(16)}]}).catch(function(err){if(err&&err.code===4902)throw {msg:'Add '+a.chainName+' to your wallet first, then try again.'};throw err});
    }).then(function(){
      var data=a.kind==='nft-all'?'0xa22cb465'+pad64(a.spender)+pad64('0'):'0x095ea7b3'+pad64(a.spender)+pad64('0');
      return eth.request({method:'eth_sendTransaction',params:[{from:from,to:a.token,data:data,value:'0x0'}]});
    }).then(function(h){b.textContent='Sent';m.textContent='Revoke sent ('+short(h)+'). It takes effect once the transaction confirms.'})
    .catch(function(err){b.disabled=false;m.textContent=err&&err.msg?err.msg:(err&&err.code===4001?'Cancelled in your wallet.':'Revoke failed: '+(err&&err.message||'unknown error'))});
  });


  // watchlist alerts (browser push)
  var WK=null,wMsg=$('watchMsg'),wBtn=$('watchBtn'),wList=$('watchList'),wTest=$('watchTest'),wOff=$('watchOff');
  var pushOk='serviceWorker' in navigator&&'PushManager' in window&&'Notification' in window;
  function b64uToU8(s){s=s.replace(/-/g,'+').replace(/_/g,'/');while(s.length%4)s+='=';var r=atob(s),a=new Uint8Array(r.length);for(var i=0;i<r.length;i++)a[i]=r.charCodeAt(i);return a}
  function post(u,b){return fetch(u,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)}).then(function(r){return r.json().then(function(j){return {ok:r.ok,j:j}})})}
  function reg(){return navigator.serviceWorker.register('/sw.js',{scope:'/'}).then(function(){return navigator.serviceWorker.ready})}
  function currentSub(){if(!pushOk)return Promise.resolve(null);return navigator.serviceWorker.getRegistration('/').then(function(r){return r?r.pushManager.getSubscription():null}).catch(function(){return null})}
  function ensureSub(){
    return Notification.requestPermission().then(function(p){
      if(p!=='granted')throw {msg:'Notifications are blocked for this site. Allow them in your browser settings, then try again.'};
      return fetch('/api/watch/key').then(function(r){return r.json()});
    }).then(function(k){
      if(!k.publicKey)throw {msg:k.error||'Alerts are not available right now.'};
      return reg().then(function(rg){return rg.pushManager.getSubscription().then(function(s){return s||rg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:b64uToU8(k.publicKey)})})});
    });
  }
  var watched=[];
  function renderWatch(){
    if(!wList)return;
    wTest.hidden=wOff.hidden=!watched.length;
    wList.innerHTML=watched.length?'<ul class="wl">'+watched.map(function(w){
      return '<li><div><b class="mono" title="'+esc(w.address)+'">'+esc(w.label||short(w.address))+'</b><div class="small muted">'+(w.band?'Last check: '+esc(w.band)+' ('+w.score+') · '+ago(w.lastCheck):'First check pending')+'</div></div><div class="acts"><a href="?address='+esc(w.address)+'">Scan</a><button type="button" class="linkbtn" data-unwatch="'+esc(w.address)+'">Remove</button></div></li>'}).join('')+'</ul>'
      :'<p class="empty">No wallets watched in this browser yet. Scan a wallet and press Watch this wallet.</p>';
    renderTg();
    if(wBtn&&LAST){var on=watched.some(function(w){return w.address===(LAST.watchKey||LAST.address.toLowerCase())});wBtn.textContent=on?'🔕 Stop watching':'🔔 Watch this wallet';wBtn.setAttribute('data-on',on?'1':'')}
  }
  function loadWatch(){currentSub().then(function(s){if(!s){watched=[];renderWatch();return}post('/api/watch/list',{endpoint:s.endpoint}).then(function(x){watched=x.j.addresses||[];renderWatch()})}).catch(function(){})}
  var TGBOT=null;
  fetch('/api/watch/key').then(function(r){return r.json()}).then(function(k){if(k&&k.telegramBot){TGBOT=k.telegramBot;var l=$('tgLink');if(l){l.href='https://t.me/'+TGBOT;$('tgLine').hidden=false}renderWatch()}}).catch(function(){});
  function renderTg(){var b=$('tgBtn');if(!b||!TGBOT||!LAST)return;b.href='https://t.me/'+TGBOT+'?start='+(LAST.network==='ton'?LAST.address:LAST.address.toLowerCase());b.hidden=false}
  window.vWatchRefresh=function(){renderWatch();renderTg()};
  if(!pushOk&&wBtn){wBtn.disabled=true;wMsg.textContent='This browser does not support notifications.'}
  if(wBtn)wBtn.addEventListener('click',function(){
    if(!LAST)return;var addr=LAST.address;wBtn.disabled=true;
    if(wBtn.getAttribute('data-on')){currentSub().then(function(s){return s&&post('/api/watch/remove',{endpoint:s.endpoint,address:addr})}).then(function(x){wBtn.disabled=false;if(x&&x.ok)watched=x.j.addresses||[];wMsg.textContent='Stopped watching.';loadWatch()});return}
    wMsg.textContent='Allow notifications to continue…';
    ensureSub().then(function(s){return post('/api/watch',{subscription:s.toJSON(),address:addr,label:LAST.ens||''})})
    .then(function(x){wBtn.disabled=false;if(!x.ok)throw {msg:x.j.error};wMsg.textContent=x.j.already?'Already on your watchlist.':'Watching. You will get a notification here if its risk changes.';loadWatch()})
    .catch(function(e){wBtn.disabled=false;wMsg.textContent=e&&e.msg||'Could not turn on alerts in this browser.'});
  });
  document.addEventListener('click',function(e){
    var b=e.target.closest&&e.target.closest('[data-unwatch]');if(!b)return;
    currentSub().then(function(s){return s&&post('/api/watch/remove',{endpoint:s.endpoint,address:b.getAttribute('data-unwatch')})}).then(function(){loadWatch()});
  });
  if(wTest)wTest.addEventListener('click',function(){currentSub().then(function(s){if(!s)throw 0;return post('/api/watch/test',{endpoint:s.endpoint})}).then(function(x){$('watchNote').textContent=x.ok?'Test sent. It should appear in a few seconds.':x.j.error}).catch(function(){$('watchNote').textContent='Turn alerts on first.'})});
  if(wOff)wOff.addEventListener('click',function(){currentSub().then(function(s){if(!s)return;return post('/api/watch/remove',{endpoint:s.endpoint,address:'*'}).then(function(){return s.unsubscribe()})}).then(function(){watched=[];renderWatch();$('watchNote').textContent='All alerts are off for this browser.'})});
  if(pushOk)loadWatch();
  // scam report
  var rp=$('rpForm'),rpm=$('rpMsg');
  if(rp)rp.addEventListener('submit',function(e){
    e.preventDefault();
    var addr=$('rpAddr').value.trim(),cat=$('rpCat').value,det=$('rpDetails').value.trim(),ev=$('rpEvidence').value.trim();
    if(!/^0x[0-9a-fA-F]{40}$/.test(addr)){rpm.textContent='Enter the reported 0x address.';return}
    if(!cat){rpm.textContent='Choose a category.';return}
    if(det.length<20){rpm.textContent='Describe what happened in at least 20 characters.';return}
    if(ev&&!/^https:\/\//i.test(ev)){rpm.textContent='Evidence must be an https link.';return}
    var b=rp.querySelector('button');b.disabled=true;
    fetch('/api/report',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({address:addr,category:cat,details:det,evidence:ev,contact:$('rpContact').value.trim(),website:$('rpHp').value})})
    .then(function(r){return r.json().then(function(j){return {ok:r.ok,j:j}})}).then(function(x){
      b.disabled=false;
      if(x.ok){rpm.textContent='Thanks. Your report is in the review queue'+(x.j.id?' (ref '+x.j.id+')':'')+'.';rp.reset()}
      else rpm.textContent=x.j&&x.j.error||'Could not send right now.';
    }).catch(function(){b.disabled=false;rpm.textContent='Could not send right now.'});
  });
  // waitlist
  var wl=$('wlForm'),msg=$('wlMsg');
  if(wl)wl.addEventListener('submit',function(e){
    e.preventDefault();
    var em=$('wlEmail').value.trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(em)){msg.textContent='Enter a valid email address.';return}
    var b=wl.querySelector('button');b.disabled=true;
    fetch('/api/waitlist',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:em,plan:'pro',website:$('wlHp').value})})
    .then(function(r){return r.json().then(function(j){return {ok:r.ok,j:j}})}).then(function(x){
      b.disabled=false;
      if(x.ok){msg.textContent=x.j.already?'You are already on the list. We will email you when Pro opens.':'Thanks. You are on the Pro waitlist; we will email you when it opens.';wl.reset()}
      else msg.textContent=x.j&&x.j.error||'Could not join right now.';
    }).catch(function(){b.disabled=false;msg.textContent='Could not join right now.'});
  });
})();
