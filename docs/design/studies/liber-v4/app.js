const $=(s,r=document)=>r.querySelector(s),$$=(s,r=document)=>[...r.querySelectorAll(s)];
/* Sample content only: never ship it. */
const E={
 zitemaker:{l:'Zitemaker',i:T.zite,k:'space',d:'Space'},life:{l:'Life',i:T.life,k:'space',d:'Space'},minecraft:{l:'Minecraft',i:T.mine,k:'space',d:'Space'},startup:{l:'Startup',i:T.start,k:'space',d:'Space'},
 report:{l:'Dental sites report',i:`<span class="ic doc">${I.file}</span>`,k:'doc',d:'Doc'},sheet:{l:'Clinic list',i:`<span class="ic sh">${I.table}</span>`,k:'sheet',d:'Sheet'},
 run:{l:'Research run',i:I.globe,k:'run',d:'Run'}};
const SK=[
 {id:'audit',l:'Site audit',i:'globe',d:'Opens a website, checks speed, booking and mobile layout, then scores how good a fit it is for Zitemaker.',u:['zite','Zitemaker'],on:1,own:1},
 {id:'pricing',l:'Pricing replies',i:'mail',d:'Answers pricing questions in your tone, using the current plan prices and never offering a discount on its own.',u:['gmail','Gmail'],on:1,own:1},
 {id:'weekly',l:'Weekly review',i:'chart',d:'Looks back at your tasks, habits and wins each Sunday, then suggests three priorities for the week ahead.',u:[0,'Your tasks and habits']},
 {id:'teach',l:'Teach me',i:'book',d:'Turns any topic into a short lesson, asks you to explain it back, and marks what you missed.',u:[0,'Learn']},
 {id:'outreach',l:'Cold outreach',i:'sent',d:'Writes a short first email for one business, based on something real from its website.',u:['gmail','Gmail']},
 {id:'ship',l:'Release checklist',i:'rocket',d:'Walks through tests, notes and a rollback plan before you ship, and turns gaps into tasks.',u:['zite','Zitemaker']},
 {id:'redstone',l:'Redstone helper',i:'cube',d:'Plans a build step by step, lists the materials, and explains why each part works.',u:['mine','Minecraft']},
 {id:'meeting',l:'Meeting prep',i:'cal',d:'Before a call, gathers past emails and notes on one page with the three questions worth asking.',u:['cal','Google Calendar']}];
const skill=id=>SK.find(s=>s.id===id);
const ent=(id,tag='button')=>{const s=skill(id),e=E[id]||{l:s.l,i:I[s.i]};return `<${tag} class="m" ${tag==='button'?`data-open="${id}"`:`contenteditable="false" data-id="${id}"`}>${e.i}<u>${e.l}</u></${tag}>`};
const ct=n=>`<button class="ct" data-open="report" aria-label="Source ${n}">${n}</button>`;
const meter=(v,max=6)=>{const c=v>=80?'#16a34a':v>=60?'#2563eb':'#f59e0b',n=Math.round(v/100*max);return `<span class="mt2"><em>${v}</em><span class="mtr">${Array.from({length:max},(_,i)=>`<i style="${i<n?'background:'+c:''}"></i>`).join('')}</span></span>`};
const bars=a=>`<div class="bars">${a.map((v,i)=>`<i class="${v?'':'off'}" style="height:${v||20}%;animation-delay:${i*14}ms"></i>`).join('')}</div>`;
const stat=(k,b,s,a,c='')=>`<div class="card st"><div class="k">${k}</div><div class="big">${b}<small class="${c}">${s}</small></div>${bars(a)}</div>`;
const ev=(s,len,l,t,c,o)=>`<button class="c-${c}" data-open="${o}" style="left:calc(${(s-8)/12*100}% + 2px);width:calc(${len/12*100}% - 3px)" title="${l}, ${t}">${l}<small>${t}</small></button>`;
const tasks=[['Fix the PDF export bug','Zitemaker','Today',0],['Ship the template gallery','Zitemaker','Tomorrow',0],['Write the investor update','Startup','Mon',1]];
const taskW=()=>{const d=tasks.filter(t=>t[3]).length,c=2*Math.PI*8;return `<div class="th"><svg class="ring" viewBox="0 0 20 20"><circle cx="10" cy="10" r="8"/>${d?`<circle cx="10" cy="10" r="8" stroke-dasharray="${c}" stroke-dashoffset="${c*(1-d/3)}"/>`:''}</svg>Priorities<span>${d} of 3</span></div>`+tasks.map((t,i)=>`<button class="r2 ${t[3]?'ok':''}" role="checkbox" aria-checked="${!!t[3]}" data-task="${i}"><span class="o">${I.tick}</span><span>${t[0]}</span><span class="x"><span class="hide">${t[1]}</span><span class="${t[2]==='Today'&&!t[3]?'d':''}">${t[2]}</span></span></button>`).join('')};
const H=s=>[...s].map(c=>c==='1'?100:0);
const follow=a=>`<div class="acts">${[['copy','Copy'],['redo','Try again']].map(([i,l])=>`<button class="ib" aria-label="${l}">${I[i]}</button>`).join('')}</div><div class="fu">${a.map(([l,go])=>`<button data-say="${go}">${I.turn}${l}</button>`).join('')}</div>`;
const clinics=[['Northside Dental','northsidedental.example',94],['Deansgate Smiles','deansgatesmiles.example',81],['Chorlton Dental Care','chorltondental.example',67],['Ancoats Dental','ancoatsdental.example',48]];
const tableW=n=>`<div class="card tw"><table class="tbl"><thead><tr><th>${I.cube}Clinic</th><th>${I.chart}Fit</th><th class="hide">${I.link}Website</th></tr></thead><tbody>${clinics.slice(0,n).map(c=>`<tr data-open="sheet"><td><b>${c[0]}</b></td><td>${meter(c[2])}</td><td class="hide"><a>${c[1]}</a></td></tr>`).join('')}</tbody></table></div>`;
const C={
 day:{t:'Main chat',q:`Plan my day around ${ent('zitemaker')} and leave the evening free`,s:'6s',r:()=>`<p class="p">You have <b>4 hours 15 minutes</b> booked and the evening is clear after your walk. Start with the PDF bug, since it’s the only thing due today.</p>
 <div class="wg"><div class="card day"><div class="dh"><span class="big">7h 45m</span><span>free</span><span>Saturday</span></div><div class="tl">${ev(9.5,1.5,'PDF bug','09:30','sky','zitemaker')}${ev(13,1,'Beta call','13:00','coral','startup')}${ev(16,1,'Rust','16:00','iris','rust')}${ev(18.5,.75,'Walk','18:30','rose','life')}<span class="now" style="left:29%"></span></div><div class="hrs"><span>08:00</span><span>11:00</span><span>14:00</span><span>17:00</span><span>20:00</span></div></div></div>
 <div class="wg"><div class="card tk" id="tk">${taskW()}</div></div>
 <div class="h3">Habits this month</div><div class="wg"><div class="three">${stat('Sleep by 11:30 PM','5 days','in a row',H('01011011111'))}${stat('Deep work block','9 of 11','days',H('11110111110'))}${stat('Walk outside','6 of 11','days',H('01101001101'))}</div></div>
 ${follow([['Move the Rust session to tomorrow','day'],['How is my Rust going?','rust']])}`},
 audit:{t:'Manchester dental sites',q:`Use ${ent('audit')} to find clinics in Manchester worth pitching for ${ent('zitemaker')}`,s:'1m 28s',r:()=>`<p class="p">Three clinics are worth your time. Their sites are slow on phones and none of them take bookings online.</p>
 <div class="wg">${tableW(3)}</div>
 <div class="wg"><div class="two">${stat('Average load time on a phone','5.2s','+2.7s over target',[58,44,70,62,50,66,84,74,60,78,92,70],'dn')}${stat('Take bookings online','3 of 24','clinics',[0,0,100,0,0,0,0,100,0,0,100,0])}</div></div>
 <div class="h3">What stood out</div><ul class="li"><li><b>Northside Dental</b> takes 6.2 seconds to load and hides its phone number ${ct(1)}</li><li><b>Deansgate Smiles</b> still links to a closed second branch ${ct(2)}</li><li>Only 3 of 24 clinics in ${ent('sheet')} take bookings online ${ct(3)}</li></ul>
 <div class="h3">Made for you</div><div class="wg"><div class="two"><button class="card file" data-open="report"><span class="pv"><span class="sheet"><b>Dental sites in Manchester</b>Three clinics are worth pitching this week. Each has a slow phone site and no way to book online, which are the two things Zitemaker fixes first. Northside Dental is the strongest fit.</span></span><span class="ft"><span>Dental sites report</span><span><i class="ic doc">${I.file}</i>Doc</span></span></button><button class="card file" data-open="sheet"><span class="pv"><span class="sheet"><b>Clinic list</b><span class="gr">${clinics.map(c=>`<span>${c[0]}</span><span>${c[2]}</span><span>No booking</span>`).join('')}</span></span></span><span class="ft"><span>Clinic list</span><span><i class="ic sh">${I.table}</i>Sheet, 24 rows</span></span></button></div></div>
 ${follow([['Write the first email to Northside Dental','mail'],['Plan time to pitch these three','day']])}`,auto:'report'},
 rust:{t:'Rust progress',q:`How is my Rust going? Use ${ent('teach')} if something is weak`,s:'9s',r:()=>`<p class="p">Ownership is solid. <b>Lifetimes</b> is the weak spot: you got 3 of your last 7 answers right.</p>
 <div class="wg"><div class="card tw"><table class="tbl"><thead><tr><th>${I.book}Topic</th><th>${I.chart}Recall</th><th class="hide">${I.cal}Next practice</th></tr></thead><tbody>${[['Ownership and moves',92,'Thu'],['Borrowing',74,'Mon'],['Lifetimes',43,'Today']].map(r=>`<tr data-open="rust"><td><b>${r[0]}</b></td><td>${meter(r[1])}</td><td class="hide" ${r[2]==='Today'?'style="color:var(--attn)"':''}>${r[2]}</td></tr>`).join('')}</tbody></table></div></div>
 <div class="wg"><div class="two">${stat('Practice this week','1h 50m','+35m on last week',[30,55,0,70,40,90,62],'upn')}${stat('Answers right','71%','of 42',[50,62,44,70,66,80,74])}</div></div>
 <p class="p">A 10 minute session on lifetimes today would help most.</p><button class="b1" data-open="rust">Start 10 minutes</button>${follow([['Put it on my schedule at 16:00','day']])}`},
 mail:{t:'Email Northside Dental',q:`Write the first email to Northside Dental using ${ent('outreach')} and send it`,s:'12s',r:()=>`<p class="p">Here’s the email. I kept it to one real problem from their site.</p><div class="wg" id="perm"><div class="card ask"><h4>Send this email to Northside Dental?</h4><p>It goes out as soon as you allow it</p><div class="box"><dl><dt>To</dt><dd>hello@northside.example</dd></dl><dl><dt>Subject</dt><dd>Your site on a phone</dd></dl><dl><dt>Message</dt><dd id="msg">Hi, I opened your site on my phone and it took 6 seconds to load, and I couldn’t find a way to book. I make fast sites for clinics with booking built in. Want to see what yours could look like?</dd></dl></div><div class="via"><img src="${LG.gmail}" alt="">Sends from your Gmail</div><div class="bt"><button class="b1" data-perm="1">Allow</button><button class="b2" data-perm="0">Skip</button><button class="b2" data-edit>Edit</button></div></div></div>`}};
const PAN={
 report:()=>`<div class="doc"><h1>Dental sites in Manchester</h1><p class="sb">Made by Liber today, from 24 websites</p><p>Three clinics are worth pitching this week. Each has a slow phone site and no way to book online, which are the two things ${ent('zitemaker')} fixes first.</p><h2>Who to pitch</h2><div class="wg">${tableW(4)}</div><h2>Northside Dental</h2><p>The homepage takes 6.2 seconds on a phone. The phone number sits in an image, so it can’t be tapped. They opened a second surgery in October, which makes this a good moment.</p><h2>Deansgate Smiles</h2><p>The site still links to a branch that closed. Booking is by email only, and replies take “up to three days”.</p><h2>Sources</h2><ul class="li"><li>northsidedental.example, phone speed test</li><li>deansgatesmiles.example, contact page</li><li>Clinic list, 24 rows</li></ul></div>`,
 sheet:()=>`<div class="doc" style="max-width:820px"><h1>Clinic list</h1><p class="sb">24 rows, showing the best four</p><div class="wg">${tableW(4)}</div></div>`,
 run:()=>`<div class="doc"><h1>Research run</h1><p class="sb">Worked for 1m 28s</p><p>I’m checking speed and booking first, because those are the two things Zitemaker fixes.</p><div style="margin-top:18px">${[['search','Searched for dental clinics in Manchester','24 found'],['globe','Opened 24 websites','41s'],['chart','Tested phone speed','24 of 24'],['cal','Looked for online booking','3 have it'],['table','Made the clinic list',''],['file','Wrote the report','']].map((s,i)=>`<div class="step ar" style="animation-delay:${i*50}ms">${I[s[0]]}${s[1]}<span class="e">${s[2]}</span></div>`).join('')}</div></div>`,
 rust:()=>`<div class="doc"><h1>Rust</h1><p class="sb">3 topics, 42 answers</p><p>Next up is Lifetimes. Explain in your own words why this function needs a lifetime on its return value.</p><div class="bt"><button class="b1">Start 10 minutes</button></div></div>`,
 space:id=>`<div class="doc"><h1>${E[id].l}</h1><p class="sb">2 open tasks, 1 doc</p><h2 style="margin-top:0">Tasks</h2><div>${[['Fix the PDF export bug','Today'],['Ship the template gallery','Tomorrow']].map(t=>`<div class="r2"><span class="o"></span><span>${t[0]}</span><span class="x">${t[1]}</span></div>`).join('')}</div><h2>Docs</h2><div class="r2"><span class="ic doc">${I.file}</span><span>Dental sites report</span><span class="x">Today</span></div></div>`,
 skill:s=>`<div class="doc"><h1>${s.l}</h1><p class="sb">${s.own?'Yours':'Ready-made'}, works with ${s.u[1]}</p><p>${s.d}</p><h2>What Liber follows</h2><p>1. Ask for anything missing before starting.</p><p>2. Use only facts it can point to, and say where each one came from.</p><p>3. Show the result first, then one short reason.</p><p>4. Never send or publish without asking you.</p><div class="bt"><button class="b1" data-try="${s.id}">Use in a chat</button><button class="b2">Edit</button></div></div>`};
let view='new',tabs=[],cur=null;
const meta=id=>E[id]||(id==='rust'?{l:'Rust',i:I.book}:{l:skill(id).l,i:I[skill(id).i]});
const ib=(i,l,x='')=>`<button class="ib" aria-label="${l}" title="${l}" ${x}>${I[i]}</button>`;
const composer=ph=>`<div class="cmp"><div class="ed mt" contenteditable="true" role="textbox" aria-label="Message Liber" aria-multiline="true" data-ph="${ph}"></div><div class="b">${ib('plus','Add to message','data-slash')}<button class="md">Gemini 4 Neon <span>High</span></button><button class="go" aria-label="Send" disabled>${I.up}</button></div></div>`;
const sub=()=>{const n=(v,i,l,c)=>`<button class="n ${view===v?'on':''}" data-v="${v}">${i}<span>${l}</span>${c?`<span class="c">${c}</span>`:''}</button>`;return `<div class="bar">Liber${ib('pen','New chat','data-v="new"')}</div>${n('day',I.chat,'Main chat')}<div class="h">Tools</div>${n('x1',T.activity,'Activity','2')}${n('x2',T.library,'Library')}${n('x3',T.resp,'Responsibilities')}${n('x4',T.auto,'Automations')}${n('skills',T.skills,'Skills')}<div class="h">Chats</div>${n('audit','',C.audit.t)}${n('mail','',C.mail.t)}${n('rust','',C.rust.t)}`};
const card=s=>`<div class="card sk" data-open="${s.id}" tabindex="0"><div class="tp">${I[s.i]}<span>${s.l}</span>${s.own?`<button class="swt ${s.on?'on':''}" role="switch" aria-checked="${!!s.on}" aria-label="${s.l}" data-sw="${s.id}"></button>`:`<button class="add" aria-label="Add ${s.l}" data-add="${s.id}">${I.plus}</button>`}</div><p>${s.d}</p><div class="us">${s.u[0]?(LG[s.u[0]]?`<img src="${LG[s.u[0]]}" alt="">`:T[s.u[0]]):I.spark}${s.u[1]}</div></div>`;
const skillsPage=()=>`<div class="bar"><span class="ttl">Skills</span></div><div class="scroll"><div class="pg"><div class="ph2"><h1>Skills</h1><button class="b2" data-up>${I.upl}Upload</button><button class="b1" data-mk>${I.plus}Create with Liber</button></div><p class="lead">Teach Liber how you like things done. Type / in a chat to use one.</p><h2>Yours</h2><div class="gridc">${SK.filter(s=>s.own).map(card).join('')}<button class="drop" data-up><span>Drop a skill file here<br>or click to choose one</span></button></div><h2>Ready-made</h2><div class="gridc">${SK.filter(s=>!s.own).map(card).join('')}</div></div></div><input type="file" hidden id="fl">`;
const newPage=()=>`<div class="bar"><span class="ttl">New chat</span><span class="r">${ib('temp','Temporary chat')}</span></div><div class="new"><span class="lm">${LIBER}</span><h1>What should we work on?</h1>${composer('Ask anything. Type / for skills or @ to mention')}<div class="starts"><button class="card" data-fill="day">${I.cal}<b>Plan</b><span>Your day or a Space</span></button><button class="card" data-fill="rust">${I.search}<b>Find</b><span>Tasks, docs and chats</span></button><button class="card" data-fill="audit">${I.globe}<b>Research</b><span>The web, with a report</span></button></div><div class="conn"><div class="logos">${['gmail','cal','dc'].map(k=>`<i><img src="${LG[k]}" alt=""></i>`).join('')}</div><span>Connect your email and calendar so Liber can plan around them</span><button>Connect</button></div></div>`;
const chatPage=v=>`<div class="bar"><span class="ttl">${C[v].t}</span><span class="r">${ib('temp','Temporary chat')}${ib('more','More')}</span></div><div class="scroll"><div class="col"><div class="u">${C[v].q}</div><div id="rep"></div></div></div>${composer('Ask Liber')}`;
const done=v=>`<button class="w" ${v==="audit"?`data-open="run"`:""}><span class="lm">${LIBER}</span>Worked for ${C[v].s}${v==="audit"?I.right:""}</button>${C[v].r()}`;
function show(v,live){
 if(v[0]==='x')return;
 view=v;if(!live){tabs=[];cur=null}
 $('.main').innerHTML=v==='new'?newPage():v==='skills'?skillsPage():chatPage(v);$('.sub').innerHTML=sub();panel();
 $$('.sw button').forEach(b=>b.classList.toggle('on',b.dataset.v===v));
 if(C[v]){const r=$('#rep');if(live){
  if(live.html)$('.u').innerHTML=live.html;
  r.innerHTML=`<div class="w"><span class="lm spin">${LIBER}</span><span class="sh2">${v==='audit'?'Checking 24 websites':'Thinking'}</span></div>`;
  setTimeout(()=>{if(view!==v)return;r.innerHTML=done(v);[...r.children].forEach((e,i)=>{e.classList.add('ar');e.style.animationDelay=Math.min(i,6)*60+'ms'});if(C[v].auto)setTimeout(()=>view===v&&open(C[v].auto),900)},v==='audit'?2400:1300)
 }else r.innerHTML=done(v)}
 if(v==='new'&&innerWidth>760)$('.ed').focus()}
function open(id){if(!tabs.includes(id))tabs.push(id);cur=id;panel()}
function panel(){const a=$('.app'),p=$('.pn'),was=a.classList.contains('split');a.classList.toggle('split',!!cur);p.classList.toggle('in',!was);if(!cur){p.innerHTML='';return}
 const e=E[cur],b=PAN[cur]?PAN[cur]():e&&e.k==='space'?PAN.space(cur):PAN.skill(skill(cur));
 p.innerHTML=`<div class="bar"><div class="tabs" role="tablist">${tabs.map(t=>`<div class="tab ${t===cur?'on':''}" role="tab" aria-selected="${t===cur}" tabindex="0" data-open="${t}">${meta(t).i}<span class="l">${meta(t).l}</span>${t===cur?`<button class="xx" aria-label="Close tab" data-cl="${t}">${I.x}</button>`:''}</div>`).join('')}</div>${ib('expand','Open as a page')}${ib('x','Close panel','data-clall')}</div><div class="pb">${b}</div>`}
/* Composer: a mention is one unit inside the sentence, exactly where you typed it. */
let mi=0,opts=[],rg=null;
const trig=()=>{const s=getSelection();if(!s.rangeCount)return;const n=s.anchorNode;if(!n||n.nodeType!==3||!n.parentElement.closest('.ed'))return;const m=/(?:^|\s)([/@])([^\s/@]*)$/.exec(n.data.slice(0,s.anchorOffset).replace(/ /g,' '));return m&&{n,at:s.anchorOffset-m[2].length-1,end:s.anchorOffset,k:m[1],q:m[2].toLowerCase()}};
function menu(){$('.menu')?.remove();rg=trig();if(!rg)return;
 opts=(rg.k==='/'?SK.map(s=>[s.id,I[s.i],s.l,s.d]):Object.entries(E).filter(([k])=>k!=='run').map(([k,e])=>[k,e.i,e.l,e.d])).filter(o=>o[2].toLowerCase().includes(rg.q));
 if(!opts.length)return;mi=Math.min(mi,opts.length-1);const m=document.createElement('div');m.className='menu';
 m.innerHTML=`<p>${rg.k==='/'?'Skills':'Mention'}</p>`+opts.map((o,i)=>`<button class="${i===mi?'on':''}" data-o="${i}">${o[1]}<b>${o[2]}</b><small>${o[3]}</small></button>`).join('');$('.cmp').append(m);$('.on',m)?.scrollIntoView({block:'nearest'})}
function pick(i){const r=document.createRange();r.setStart(rg.n,rg.at);r.setEnd(rg.n,rg.end);r.deleteContents();const t=document.createElement('span');t.innerHTML=ent(opts[i][0],'span');const el=t.firstChild,sp=document.createTextNode(' ');r.insertNode(sp);r.insertNode(el);getSelection().collapse(sp,1);$('.menu')?.remove();rg=null;mi=0;sync()}
function sync(){const e=$('.ed');if(!e)return;const empty=!e.textContent.replace(/ /g,' ').trim();e.classList.toggle('mt',empty);$('.go').disabled=empty}
function send(){if($('.go').disabled)return;const c=$('.ed').cloneNode(true);$$('[data-id]',c).forEach(m=>{m.outerHTML=ent(m.dataset.id)});const x=c.textContent.toLowerCase();
 show(/audit|clinic|research|web/.test(x)?'audit':/rust|teach|learn|find/.test(x)?'rust':/mail|outreach|send|pricing/.test(x)?'mail':'day',{html:c.innerHTML})}
function fill(html){const e=$('.ed');e.innerHTML=html;$$('button[data-open]',e).forEach(m=>{m.outerHTML=ent(m.dataset.open,'span')});e.focus();getSelection().selectAllChildren(e);getSelection().collapseToEnd();sync()}
document.addEventListener('input',e=>{if(e.target.closest?.('.ed')){sync();mi=0;menu()}});
document.addEventListener('paste',e=>{if(!e.target.closest?.('.ed'))return;e.preventDefault();document.execCommand('insertText',false,e.clipboardData.getData('text/plain'))});
document.addEventListener('keydown',e=>{if(e.target.closest?.('.ed')){const m=$('.menu');
 if(m){if(e.key==='ArrowDown'||e.key==='ArrowUp'){e.preventDefault();mi=(mi+(e.key==='ArrowDown'?1:-1)+opts.length)%opts.length;menu();return}if(e.key==='Enter'||e.key==='Tab'){e.preventDefault();pick(mi);return}if(e.key==='Escape'){m.remove();return}}
 if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();send()}}else if(e.key==='Enter'&&e.target.matches?.('[tabindex]'))e.target.click()});
document.addEventListener('mousedown',e=>{if(e.target.closest('.menu'))e.preventDefault()});
document.addEventListener('click',e=>{const q=s=>e.target.closest(s);let b;
 if(b=q('[data-o]'))return pick(+b.dataset.o);if(q('.go'))return send();
 if(q('[data-slash]')){const d=$('.ed');d.focus();document.execCommand('insertText',false,(d.textContent&&!/\s$/.test(d.textContent)?' ':'')+'/');return}
 if(b=q('[data-cl]')){const i=tabs.indexOf(b.dataset.cl);tabs.splice(i,1);cur=tabs[Math.max(0,i-1)]||null;return panel()}
 if(q('[data-clall]')){tabs=[];cur=null;return panel()}
 if(b=q('[data-sw]')){const s=skill(b.dataset.sw);s.on=!s.on;b.classList.toggle('on');b.setAttribute('aria-checked',!!s.on);return}
 if(b=q('[data-add]')){const s=skill(b.dataset.add);s.own=s.on=1;const y=$('.scroll').scrollTop;$('.main').innerHTML=skillsPage();$('.scroll').scrollTop=y;return}
 if(q('[data-up]'))return $('#fl').click();
 if(q('[data-mk]')){show('new');return fill('Create a skill that ')}
 if(b=q('[data-try]')){const id=b.dataset.try;show('new');return fill('Use '+ent(id)+'&nbsp;to ')}
 if(b=q('[data-fill]'))return fill(C[b.dataset.fill].q);
 if(b=q('[data-task]')){tasks[b.dataset.task][3]^=1;$('#tk').innerHTML=taskW();return}
 if(q('[data-edit]')){const m=$('#msg');m.contentEditable=true;m.focus();return}
 if(b=q('[data-perm]')){const ok=b.dataset.perm==='1';$('#perm').innerHTML=`<div class="card rc ar">${ok?I.check:I.x}${ok?'Sent to Northside Dental':'Skipped, nothing was sent'}<button data-v="mail">${ok?'View':'Undo'}</button></div>`;return}
 if(b=q('[data-say]'))return show(b.dataset.say,{});
 if(b=q('[data-open]'))return open(b.dataset.open);
 if(b=q('[data-v]'))return show(b.dataset.v);
 if(!q('.cmp'))$('.menu')?.remove()});
const st=new URLSearchParams(location.hash.slice(1));show(st.get('v')||'new');if(st.get('o'))open(st.get('o'));
