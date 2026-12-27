(function(){
  var b=document.querySelector('.burger'),m=document.querySelector('.mnav');
  if(b&&m){b.addEventListener('click',function(){var o=m.classList.toggle('open');b.setAttribute('aria-expanded',o)});
    m.querySelectorAll('a').forEach(function(a){a.addEventListener('click',function(){m.classList.remove('open');b.setAttribute('aria-expanded','false')})});}
  var els=document.querySelectorAll('.rv');
  if('IntersectionObserver' in window){var io=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){e.target.classList.add('in');io.unobserve(e.target)}})},{threshold:.12});els.forEach(function(e){io.observe(e)});}
  else els.forEach(function(e){e.classList.add('in')});
  // TOC highlight
  var toc=document.querySelectorAll('.toc a');
  if(toc.length&&'IntersectionObserver' in window){var map={};toc.forEach(function(a){map[a.getAttribute('href').slice(1)]=a});
    var o2=new IntersectionObserver(function(es){es.forEach(function(e){if(e.isIntersecting){toc.forEach(function(a){a.classList.remove('on')});var a=map[e.target.id];if(a)a.classList.add('on')}})},{rootMargin:'-20% 0px -70% 0px'});
    document.querySelectorAll('.prose h2[id]').forEach(function(h){o2.observe(h)});}
  // Donut
  document.querySelectorAll('[data-donut]').forEach(function(svg){
    var data=JSON.parse(svg.getAttribute('data-donut')),r=80,c=2*Math.PI*r,off=0,ns='http://www.w3.org/2000/svg';
    data.forEach(function(d){var s=document.createElementNS(ns,'circle');s.setAttribute('cx',100);s.setAttribute('cy',100);s.setAttribute('r',r);s.setAttribute('fill','none');s.setAttribute('stroke',d.c);s.setAttribute('stroke-width',26);
      var len=c*d.v/100;s.setAttribute('stroke-dasharray',(len-2)+' '+(c-len+2));s.setAttribute('stroke-dashoffset',-off);off+=len;
      var t=document.createElementNS(ns,'title');t.textContent=d.n+' '+d.v+'%';s.appendChild(t);svg.appendChild(s)});
  });
  // Unlock chart: circulating supply (M) by month, project-stated schedule
  var uc=document.getElementById('unlock');
  if(uc){
    var M=48,pts=[];
    function lin(total,tge,cliff,months,m){var rest=total-tge;if(m<cliff)return tge; if(months===0)return total; var k=Math.min(m-cliff,months)/months;return tge+rest*k;}
    for(var m=0;m<=M;m++){
      var v=100+50                       // liquidity, public sale
        +lin(100,10,3,12,m)              // strategic: 10% TGE, 3m cliff, 12m linear
        +lin(100,10,0,18,m)              // marketing: 10% TGE, 18m linear
        +lin(150,0,12,24,m)              // team: 12m cliff, 24m linear
        +lin(50,0,6,18,m);               // advisors: 6m cliff, 18m linear
      pts.push(v);
    }
    var W=760,H=300,P=44,max=600,ns='http://www.w3.org/2000/svg';
    function x(i){return P+(W-P-14)*i/M} function y(v){return H-30-(H-50)*v/max}
    var g='';for(var k=0;k<=max;k+=150){g+='<line x1="'+P+'" x2="'+(W-14)+'" y1="'+y(k)+'" y2="'+y(k)+'" stroke="rgba(150,210,200,.12)"/><text x="'+(P-8)+'" y="'+(y(k)+4)+'" fill="#6f8890" font-size="11" text-anchor="end">'+k+'M</text>'}
    for(var i=0;i<=M;i+=6){g+='<text x="'+x(i)+'" y="'+(H-10)+'" fill="#6f8890" font-size="11" text-anchor="middle">'+(i===0?'TGE':'M'+i)+'</text>'}
    var d='M'+x(0)+' '+y(pts[0]);pts.forEach(function(v,i){d+=' L'+x(i)+' '+y(v)});
    var area=d+' L'+x(M)+' '+y(0)+' L'+x(0)+' '+y(0)+' Z';
    uc.innerHTML='<defs><linearGradient id="ug" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#35bda5" stop-opacity=".35"/><stop offset="1" stop-color="#35bda5" stop-opacity="0"/></linearGradient></defs>'+g+'<path d="'+area+'" fill="url(#ug)"/><path d="'+d+'" fill="none" stroke="#35bda5" stroke-width="2.5"/>';
    uc.setAttribute('viewBox','0 0 '+W+' '+H);
  }
})();
