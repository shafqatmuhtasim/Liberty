/* Shared behaviour for the studies: segmented controls, checks with a live tally, undo receipts. */
(function(){
var p=new URLSearchParams(location.search);if(p.get('dir')==='rtl')document.documentElement.dir='rtl';
function ready(f){document.readyState!=='loading'?f():document.addEventListener('DOMContentLoaded',f)}
ready(function(){
  document.querySelectorAll('[data-seg]').forEach(function(g){
    var cls=g.dataset.seg||'on',btns=[].slice.call(g.querySelectorAll(':scope > button')),thumb=null;
    g.setAttribute('role','radiogroup');
    if(g.hasAttribute('data-thumb')){thumb=document.createElement('span');thumb.className='seg-thumb';thumb.setAttribute('aria-hidden','true');g.prepend(thumb)}
    function cur(){return btns.filter(function(b){return b.classList.contains(cls)})[0]||btns[0]}
    function place(b,instant){if(!thumb||!b.offsetWidth)return;if(instant)thumb.style.transition='none';
      thumb.style.width=b.offsetWidth+'px';thumb.style.height=b.offsetHeight+'px';thumb.style.transform='translate('+b.offsetLeft+'px,'+b.offsetTop+'px)';
      if(instant){thumb.getBoundingClientRect();thumb.style.transition=''}}
    function select(b){btns.forEach(function(x){x.classList.toggle(cls,x===b);x.setAttribute('aria-checked',String(x===b))});place(b)}
    btns.forEach(function(b){b.setAttribute('role','radio');b.setAttribute('aria-checked',String(b===cur()));b.addEventListener('click',function(){select(b)})});
    place(cur(),true);if(document.fonts)document.fonts.ready.then(function(){place(cur(),true)});
    addEventListener('resize',function(){place(cur(),true)});
  });
  document.querySelectorAll('.check').forEach(function(c){
    var row=c.closest('.thing,.row,.mini,.pill')||c.parentElement,label=row.querySelector('b,.grow');
    c.setAttribute('role','checkbox');c.setAttribute('aria-checked','false');c.tabIndex=0;
    if(label)c.setAttribute('aria-label',label.textContent.trim());
    if(window.icon)c.insertAdjacentHTML('beforeend',icon('Check','bold',12));
    function toggle(){var on=!row.classList.contains('is-done');row.classList.toggle('is-done',on);c.setAttribute('aria-checked',String(on));
      var t=row.closest('[data-tally]');if(t){var n=t.querySelectorAll('.check').length,d=t.querySelectorAll('.is-done').length,o=t.querySelector('[data-count]');if(o)o.textContent=d+' of '+n}}
    c.addEventListener('click',toggle);
    c.addEventListener('keydown',function(e){if(e.key===' '||e.key==='Enter'){e.preventDefault();toggle()}});
  });
  document.querySelectorAll('[data-undo]').forEach(function(r){
    var txt=r.querySelector('.rtext'),btn=r.querySelector('button'),before=txt.innerHTML,after=r.dataset.undo,undone=false;
    btn.addEventListener('click',function(){undone=!undone;txt.classList.add('swap');
      setTimeout(function(){txt.innerHTML=undone?after:before;btn.lastChild.textContent=undone?'Redo':'Undo';txt.classList.remove('swap')},140)});
  });
});
})();
