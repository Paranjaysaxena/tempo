/* Tempo's screens and the focus timer. All data goes through Store (store.js). The timer is plain browser code: it never calls Claude. */
const $ = id => document.getElementById(id), esc = s => String(s ?? '').replace(/[&<>"']/g,c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const COLORS = {brick:'#b3361b',rose:'#a82a5c',violet:'#6b3fa0',blue:'#2456a6',teal:'#0f6b6b',moss:'#4f6b1d',ochre:'#8a5a00',slate:'#4a5568'};
const PRI = ['None','Low','Medium','High'], REP = {'':'Doesn’t repeat',day:'Every day',workday:'Every weekday',week:'Every week',month:'Every month'}, PST = {active:'Active',hold:'On hold',done:'Done'};
const IC = {today:'<path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4"/>',tasks:'<path d="M4 6l1.5 1.5L8 5M4 13l1.500 1.500L8 12M4 20l1.500 1.500L8 19M12 6h8M12 13h8M12 20h8"/>',projects:'<path d="M3 6h7l2 3h9v11H3z"/>',focus:'<path d="M9 3h6l4 18H5zM12 17L17 6"/>',rewards:'<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H3c0 3 1.500 5 4.500 5M17 6h4c0 3-1.500 5-4.500 5"/>',setup:'<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',play:'<path d="M8 5l11 7-11 7z"/>',pause:'<path d="M8 5v14M16 5v14"/>',x:'<path d="M6 6l12 12M18 6L6 18"/>',plus:'<path d="M12 5v14M5 12h14"/>',back:'<path d="M15 5l-7 7 7 7"/>',edit:'<path d="M4 20l1-4L16 5l3 3L8 19z"/>'};
const ic = n => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;

const DEF = Object.fromEntries(Store.SETTINGS.map(([k,,d]) => [k,d]));
let S = {projects:{},tasks:{},focus:{},miles:{},rewards:{},older:0,settings:{...DEF}}, ready = false;
const U = {view:'today',pid:null,filter:'open',q:'',keep:new Set(),draft:'',form:null};
const today = () => Dates.today(), list = t => Object.values(S[t]), open = () => list('tasks').filter(t => t.st !== 'done'), P = id => S.projects[id], col = p => COLORS[p?.color] || COLORS.slate;
const isToday = t => t.st !== 'done' && (t.due && t.due <= today() || t.plan && t.plan <= today());
const order = (a,b) => (b.st==='doing')-(a.st==='doing') || (a.due||'9').localeCompare(b.due||'9') || (a.time||'99').localeCompare(b.time||'99') || b.pri-a.pri || a.at-b.at;
const spent = (key,o) => (o.old||0)+list('focus').reduce((n,f) => n+(f[key]===o.id?f.min:0),0), sessions = tid => list('focus').filter(f => f.tid===tid && f.full).length, day = d => list('focus').filter(f => f.d===d);

/* ---------- changing data, always with undo ---------- */
function apply(changes) {
  for (const [t,id,v] of changes) {
    if (!v) { delete S[t][id]; Store.put(t,id,null); continue; }
    if (t==='tasks' || t==='miles') { const p = P(v.pid); v.pn = p?.name || ''; if (!p) v.pid = ''; }
    S[t][id] = v; Store.put(t,id,v);
  }
  reckon(); render();
}

/* ---------- beats: bonuses, badges and level changes are settled after every change ---------- */
let level = -1, joys = [], joyT; const cheered = new Set();
function reckon() {
  if (!ready || !Store.st.loadedAt) return; const {out,joy} = Rewards.check(S,S.settings.goal);
  for (const [t,id,v] of out) { if (v) S[t][id] = v; else delete S[t][id]; Store.put(t,id,v); }
  const x = Rewards.totals(S); if (level>=0 && x.level>level) joy.push({t:`You’ve reached ${x.name}`,s:x.next?`Level ${x.level+1} of 8. ${x.need.toLocaleString('en-GB')} beats to ${x.next}`:'The fastest tempo there is'}); level = x.level;
  const fresh = joy.filter(j => !cheered.has(today()+j.t)); fresh.forEach(j => cheered.add(today()+j.t));   // once a day each, even after an undo
  if (S.settings.party==='Yes' && fresh.length) { joys.push(...fresh); setTimeout(celebrate,500); }
}
function celebrate() {
  const el = $('party'); if (!el.hidden || !joys.length) return; if (U.form) return void setTimeout(celebrate,1500); const j = joys.shift(), C = ['#fbe7e3','#d5380f','#f2683f','#e6b9b3'];
  el.innerHTML = `${Array.from({length:18},(_,i) => `<i style="left:${(i*37+11)%100}%;background:${C[i%4]};animation-delay:${(i*7%10)/10}s"></i>`).join('')}<div><svg class="ic" style="width:52px;height:52px" viewBox="0 0 24 24" aria-hidden="true">${IC.rewards}</svg><h2>${esc(j.t)}</h2><p>${esc(j.s)}</p><button class="btn" data-act="joy">${joys.length?'Next':'Nice'}</button></div>`; el.hidden = false; chime(true); clearTimeout(joyT); joyT = setTimeout(A.joy,9000);
}
function commit(changes,label) { const undo = changes.map(([t,id]) => [t,id,S[t][id] ? structuredClone(S[t][id]) : null]).reverse(); apply(changes); if (label) toast(label,() => apply(undo)); }
const newTask = o => ({id:Store.newId(),name:'',st:'todo',pid:'',due:'',time:'',pri:0,est:0,tags:[],notes:'',plan:'',rep:'',done:'',d:today(),at:Date.now(),subs:[],...o});
const newProject = name => ({id:Store.newId(),name,st:'active',due:'',color:Object.keys(COLORS)[list('projects').length%8],goal:'',at:Date.now()});
// Tidying away finished work doesn’t cost its beats
function keepBeats(t,id) { const x = S[t][id], n = t==='tasks' ? Rewards.task(x) : x.done ? Rewards.MILE : 0; return n ? [['rewards','kept-'+id,{id:'kept-'+id,name:x.name,beats:n,kind:'earned',d:x.done && x.done!==true ? x.done : today()}]] : []; }
function finish(id) {
  const t = S.tasks[id]; if (!t) return; if (t.st==='done') return commit([['tasks',id,{...t,st:'todo',done:''}]],'Task reopened');
  const c = [['tasks',id,{...t,st:'done',done:today()}]]; let msg = `Done, +${Rewards.task(c[0][2])} beats`;
  if (t.rep) { const due = Dates.next(t.rep,t.due||t.plan||today()); c.push(['tasks',...(n => [n.id,n])(newTask({...structuredClone(t),id:Store.newId(),st:'todo',done:'',plan:'',due,d:today(),at:Date.now(),subs:t.subs.map(s => ({...s,d:0})),old:undefined}))]); msg += `. Next one: ${Fmt.day(due)}`; }
  if (clk.tid===id && clk.s==='idle') setClock({tid:''}); commit(c,msg);
}
function add(text) {
  const x = parseTask(text,list('projects').map(p => p.name),U.keep); if (!x.name) return toast('Give the task a name too');
  const c = []; let pid = U.view==='project' ? U.pid : '';
  if (x.project) { let p = list('projects').find(p => p.name===x.project); if (!p) { p = newProject(x.project); c.push(['projects',p.id,p]); } pid = p.id; }
  const t = newTask({name:x.name,pid,due:x.due,time:x.time,pri:x.pri,est:x.est,tags:x.tags,rep:x.rep,plan:U.view==='today' && !x.due ? today() : ''}); c.push(['tasks',t.id,t]);
  U.draft = ''; U.keep.clear(); commit(c,`Added${t.pid?` to ${P(t.pid)?.name || x.project}`:U.view==='today'||t.due?'':' to Inbox'}${t.due?`, ${Fmt.day(t.due)}`:''}`); const i = $('new'); if (i) { i.value = ''; chips(); i.focus(); }
}

/* ---------- pieces ---------- */
function row(t,o = {}) {
  const p = P(t.pid), late = t.due && t.due < today() && t.st!=='done', n = sessions(t.id), subs = t.subs.length, m = [];
  if (p && U.view!=='project') m.push(`<span><i class="dot" style="background:${col(p)}"></i>${esc(p.name)}</span>`);
  if (t.st==='done') m.push(`<span>Done ${esc(Fmt.day(t.done||today()).toLowerCase())}</span>`); else if (t.due) m.push(`<span${late?' class="late"':''}>${esc(Fmt.day(t.due))}${t.time?', '+esc(Fmt.time(t.time)):''}</span>`);
  if (t.st==='doing') m.push('<span>In progress</span>'); if (t.est||n) m.push(`<span>${t.est?`${n} of ${t.est} sessions`:`${n} session${n>1?'s':''}`}</span>`);
  if (subs) m.push(`<span>${t.subs.filter(s => s.d).length} of ${subs} steps</span>`); if (t.rep) m.push(`<span>${REP[t.rep]}</span>`); for (const g of t.tags) m.push(`<span>@${esc(g)}</span>`);
  return `<div class="task p${t.pri} ${t.st==='done'?'done':''}"><button class="tick" data-act="finish" data-id="${esc(t.id)}" aria-label="${t.st==='done'?'Reopen':'Finish'} ${esc(t.name)}"></button><button class="t" data-act="edit" data-id="${esc(t.id)}"><span class="nm">${esc(t.name)}</span>${m.length?`<span class="meta">${m.join('')}</span>`:''}</button>${t.st==='done'?'<span></span>':o.plan?`<button class="chip" data-act="plan" data-id="${esc(t.id)}">Add to today</button>`:`<button class="icon" data-act="start" data-id="${esc(t.id)}" aria-label="Focus on ${esc(t.name)}">${ic('play')}</button>`}</div>`;
}
const rows = (a,o) => a.map(t => row(t,o)).join(''), sec = (h,a,o) => a.length ? `<div class="sec"><h2>${h}</h2><span class="mut sm">${a.length}</span></div>${rows(a,o)}` : '';
const composer = ph => `<div class="composer"><form data-form="add"><input id="new" aria-label="New task" placeholder="${ph}" autocomplete="off" enterkeyhint="done" value="${esc(U.draft)}"><button class="btn" aria-label="Add task">${ic('plus')}</button></form><div class="chips" id="chips"></div></div>`;
function chips() {
  const box = $('chips'), v = $('new')?.value || ''; if (!box) return; const names = list('projects').filter(p => p.st!=='done').map(p => p.name), tag = /(?:^|\s)#([^\s]*)$/.exec(v);
  if (tag) { const hits = names.filter(n => n.toLowerCase().replace(/\s/g,'').includes(tag[1].toLowerCase())).slice(0,6); if (hits.length) return void (box.innerHTML = hits.map(n => `<button class="chip" data-act="usep" data-id="${esc(n)}"><i class="dot" style="background:${col(list('projects').find(p => p.name===n))}"></i>${esc(n)}</button>`).join('')); }
  box.innerHTML = v ? parseTask(v,names,U.keep).chips.map(c => c.raw ? `<button class="chip x" data-act="keep" data-id="${esc(c.raw)}" aria-label="${esc(c.label)}. Tap to keep it as text">${esc(c.label)}</button>` : `<span class="chip">${esc(c.label)}</span>`).join('') : '';
}
const metronome = len => { const n = 5, y = i => 66+i*31; return `<svg viewBox="0 0 320 350" role="img" aria-label="Metronome. The weight slides down as time passes"><ellipse cx="160" cy="334" rx="138" ry="11" fill="#0003"/><path d="M112 14h96q9 0 11 9l54 290q2 13-11 13H58q-13 0-11-13l54-290q2-9 11-9z" fill="#d5380f"/><path d="M208 14q9 0 11 9l54 290q2 13-11 13h-34L186 14z" fill="#a82a08"/><path d="M112 14h96q9 0 11 9l1 5H100l1-5q2-9 11-9z" fill="#f2683f"/><path d="M127 44h66l31 212H96z" fill="#fbdcd6"/><path d="M193 44l31 212h-9L186 44z" fill="#e6b9b3"/>${Array.from({length:n+1},(_,i) => `<path d="M${132-i*4.5} ${y(i)}h13M${175+i*4.500} ${y(i)}h13" stroke="#2a1620" stroke-width="2"/><text x="${i%2?172+i*4.5:148-i*4.5}" y="${y(i)+5}" text-anchor="${i%2?'end':'start'}" font-family="Besley,serif" font-weight="700" font-size="13" fill="#2a1620">${Math.round(len*(n-i)/n*10)/10}</text>`).join('')}<g id="arm"><path d="M160 262V24" stroke="#2a1620" stroke-width="5" stroke-linecap="round"/><g id="wt"><path d="M143 -13h34l-6 26h-22z" fill="#2a1620"/><path d="M143 -13h34l-1.500 6h-31z" fill="#6b4456"/></g></g><path d="M70 256h180l12 58q1 5-5 5H63q-6 0-5-5z" fill="#c22f0a"/><path d="M70 256h180l1 6H69z" fill="#f2683f"/><circle cx="160" cy="289" r="9" fill="#fbdcd6"/><circle cx="160" cy="289" r="4" fill="#a82a08"/></svg>`; };

/* ---------- screens ---------- */
const VIEWS = {
  today() {
    const now = today(), all = open().filter(isToday).sort(order), late = all.filter(t => t.due && t.due < now), rest = all.filter(t => !late.includes(t)), done = list('tasks').filter(t => t.done===now && t.st==='done').sort((a,b) => b.at-a.at);
    const f = day(now), full = f.filter(x => x.full).length, mins = f.reduce((n,x) => n+x.min,0), goal = S.settings.goal, next = rest[0] || late[0], d = new Date();
    const ideas = all.length < 3 ? open().filter(t => !isToday(t) && P(t.pid)?.st!=='hold').sort(order).slice(0,5) : [];
    return `<div class="band"><div class="in"><div class="row"><h1 class="grow">${d.toLocaleDateString('en-GB',{weekday:'long'})}, ${d.toLocaleDateString('en-GB',{day:'numeric',month:'long'})}</h1><button class="icon narrow" data-act="go" data-id="setup" aria-label="Settings">${ic('setup')}</button></div>
      <div class="beats" role="img" aria-label="${full} of ${goal} focus sessions done today">${Array.from({length:Math.min(16,Math.max(goal,full))},(_,i) => `<i${i<full?' class="on"':''}></i>`).join('')}</div>
      <p class="mut">${full} of ${goal} focus sessions${mins?`, ${Fmt.mins(mins)}`:''}. ${all.length?`${all.length} task${all.length>1?'s':''} to go`:done.length?'All tasks done':'Nothing planned yet'}${done.length&&all.length?`, ${done.length} done`:''}.</p>
      ${(() => { const x = Rewards.totals(S), k = Rewards.streak(S); return `<button class="rbar" data-act="go" data-id="rewards">${ic('rewards')}<span><b>${x.name}</b></span><span>${x.left.toLocaleString('en-GB')} beats</span>${k.days?`<span>${k.days}-day streak</span>`:''}</button>`; })()}
      ${next && clk.s==='idle'?`<button class="btn" style="margin-top:16px;max-width:100%" data-act="start" data-id="${esc(next.id)}">${ic('play')}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Focus on ${esc(next.name)}</span></button>`:''}</div></div>
      <div class="main"><div class="in">${composer('Add a task for today')}${sec('Overdue',late)}${sec('Today',rest)}
      ${all.length?'':`<div class="empty"><b>${done.length?'That’s everything for today':'A clear day'}</b>Type a task above. Try <code>Write report 4pm #Work ~2</code></div>`}
      ${sec('Pick something for today',ideas,{plan:1})}${done.length?`<details id="dn" ${U.dn?'open':''}><summary>Done today (${done.length})</summary>${rows(done)}</details>`:''}</div></div>`;
  },
  tasks() {
    const F = [['open','All open'],['inbox','Inbox'],['up','Upcoming'],['high','High priority'],['done','Done']];
    return `<div class="band"><div class="in"><h1>Tasks</h1></div></div><div class="main"><div class="in">${composer('Add a task')}
      <input id="q" type="search" aria-label="Search tasks" placeholder="Search tasks, projects, notes or @tags" value="${esc(U.q)}" style="margin:8px 0"><div class="filters">${F.map(([k,l]) => `<button class="chip" data-act="filter" data-id="${k}" aria-pressed="${U.filter===k}">${l}</button>`).join('')}</div><div id="list">${VIEWS.list()}</div></div></div>`;
  },
  list() {
    const q = U.q.trim().toLowerCase(), now = today(), wk = Dates.add(now,7), fit = t => !q || [t.name,P(t.pid)?.name,t.notes,...t.tags.map(g => '@'+g),...t.subs.map(s => s.t)].join(' ').toLowerCase().includes(q);
    const inbox = t => !t.pid && !t.due && !t.plan, a = (U.filter==='done' ? list('tasks').filter(t => t.st==='done').sort((a,b) => b.done.localeCompare(a.done)||b.at-a.at) : open().filter({open:() => 1,inbox,up:t => t.due > now,high:t => t.pri===3}[U.filter]).sort(order)).filter(fit);
    if (!a.length) return `<div class="empty"><b>${q?'No matches':{open:'No open tasks',inbox:'Inbox is empty',up:'Nothing coming up',high:'No high priority tasks',done:'Nothing finished yet'}[U.filter]}</b>${q?'Try another word or filter.':U.filter==='inbox'?'Tasks without a date or project land here until you sort them.':'Add one above.'}</div>`;
    if (U.filter==='done') return (U.more?a:a.slice(0,100)).length < a.length ? rows(a.slice(0,100))+`<button class="btn alt" style="margin-top:14px" data-act="more">Show all ${a.length}</button>` : rows(a);
    const g = [['Overdue',t => t.due && t.due < now],['Today',t => t.due===now || !t.due && t.plan && t.plan <= now],['Tomorrow',t => t.due===Dates.add(now,1)],['Next 7 days',t => t.due > now && t.due <= wk],['Later',t => t.due],['No date',() => 1]], left = new Set(a);
    return g.map(([h,f]) => { const x = [...left].filter(f); x.forEach(t => left.delete(t)); return sec(h,x); }).join('');
  },
  projects() {
    const card = p => { const a = list('tasks').filter(t => t.pid===p.id), dn = a.filter(t => t.st==='done').length, m = spent('pid',p), late = p.due && p.due < today() && p.st!=='done'; return `<button class="proj" style="background:${col(p)}" data-act="project" data-id="${esc(p.id)}"><span class="num">${esc(p.name)}</span><span class="sm">${a.length?`${a.length-dn} open, ${dn} done`:'No tasks yet'}${m?`<br>${Fmt.mins(m)} focused`:''}${p.due?`<br>${late?'Was due':'Due'} ${esc(Fmt.day(p.due))}`:''}</span><span class="bar" style="width:100%"><i style="width:${a.length?100*dn/a.length:0}%"></i></span></button>`; };
    const by = s => list('projects').filter(p => p.st===s).sort((a,b) => (a.due||'9').localeCompare(b.due||'9')||a.at-b.at), act = by('active');
    return `<div class="band"><div class="in row"><h1 class="grow">Projects</h1><button class="btn" data-act="newproj">${ic('plus')}New project</button></div></div><div class="main"><div class="in">${act.length?`<div class="projects">${act.map(card).join('')}</div>`:'<div class="empty"><b>No active projects</b>A project groups tasks, milestones and focus time towards one goal.</div>'}${['hold','done'].map(s => by(s).length?`<div class="sec"><h2>${PST[s]}</h2></div><div class="projects" style="margin-top:6px">${by(s).map(card).join('')}</div>`:'').join('')}</div></div>`;
  },
  project() {
    const p = P(U.pid); if (!p) { U.view = 'projects'; return VIEWS.projects(); }
    const a = list('tasks').filter(t => t.pid===p.id), op = a.filter(t => t.st!=='done').sort(order), dn = a.filter(t => t.st==='done').sort((x,y) => y.done.localeCompare(x.done)), ms = list('miles').filter(m => m.pid===p.id).sort((x,y) => (x.due||'9').localeCompare(y.due||'9'));
    return `<div class="band" style="background:${col(p)};color:#fff"><div class="in"><div class="row"><button class="icon" style="margin-left:-12px" data-act="go" data-id="projects" aria-label="All projects">${ic('back')}</button><span class="grow sm">${PST[p.st]}${p.due?`, due ${esc(Fmt.day(p.due))}`:''}</span><button class="icon" data-act="editproj" aria-label="Edit project">${ic('edit')}</button></div><h1 style="margin-top:6px;overflow-wrap:anywhere">${esc(p.name)}</h1>${p.goal?`<p style="margin-top:8px;max-width:62ch;white-space:pre-line">${esc(p.goal)}</p>`:''}
      <div class="stats"><div><span class="num">${op.length}</span><span class="sm">open</span></div><div><span class="num">${dn.length}</span><span class="sm">done</span></div><div><span class="num">${Fmt.mins(spent('pid',p))}</span><span class="sm">focused</span></div></div><div class="bar" style="margin-top:14px"><i style="width:${a.length?100*dn.length/a.length:0}%"></i></div></div></div>
      <div class="main"><div class="in">${composer('Add a task to this project')}${sec('In progress',op.filter(t => t.st==='doing'))}${sec('To do',op.filter(t => t.st!=='doing'))}${op.length?'':`<div class="empty"><b>${dn.length?'All tasks done':'No tasks yet'}</b>Add the first small step above.</div>`}
      <div class="sec" style="margin-top:32px"><h2>Milestones</h2></div>${ms.map(m => `<div class="mile ${m.done?'done':''}"><button class="tick" data-act="mdone" data-id="${esc(m.id)}" aria-label="${m.done?'Reopen':'Reach'} ${esc(m.name)}"></button><span class="nm">${esc(m.name)}</span><span class="sm ${m.due&&m.due<today()&&!m.done?'late':'mut'}">${m.due?esc(Fmt.day(m.due)):''}</span><button class="icon mut" data-act="mdel" data-id="${esc(m.id)}" aria-label="Delete ${esc(m.name)}">${ic('x')}</button></div>`).join('')}
      <form class="addm" data-form="mile"><input id="mname" aria-label="Milestone" placeholder="Such as First version live" autocomplete="off"><input id="mdue" type="date" aria-label="Milestone date"><button class="btn alt">Add</button></form>
      ${dn.length?`<details id="dn" ${U.dn?'open':''}><summary>Done (${dn.length})</summary>${rows(dn)}</details>`:''}</div></div>`;
  },
  focus() {
    const t = S.tasks[clk.tid], f = day(today()).sort((a,b) => b.time.localeCompare(a.time)), idle = clk.s==='idle', name = {focus:'Focus',short:'Short break',long:'Long break'}, W = clk.mode==='focus';
    return `<div class="focus"><h1 hidden>Focus</h1><div class="modes">${Object.keys(name).map(k => `<button data-act="mode" data-id="${k}" aria-pressed="${clk.mode===k}">${name[k]}</button>`).join('')}</div>
      <div class="stagewrap"><div class="stage ${clk.s==='run'?'swing':''}" id="stage">${metronome(clk.len/6e4)}</div><div><div class="num time" id="time" role="timer">${Fmt.clock(leftMs())}</div>
      ${W?`<button class="pick" data-act="choose">${t?`<i class="dot" style="background:${t.pid?col(P(t.pid)):'#fbe7e3'}"></i>`:''}<span>${t?esc(t.name):'Choose a task'}</span></button>`:'<p class="mut" style="margin:10px 0 18px">Look away from the screen for a bit.</p>'}
      <div class="ctl">${idle?`<button class="btn" data-act="run">Start</button>`:clk.s==='run'?`<button class="btn" data-act="pause">Pause</button>`:`<button class="btn" data-act="resume">Resume</button>`}${idle?`<button class="btn line" data-act="less" aria-label="5 minutes less">−5 min</button>`:''}<button class="btn line" data-act="more5" aria-label="5 minutes more">+5 min</button>${idle?'':`<button class="btn line" data-act="stop">${W?'Finish early':'Skip'}</button>`}</div>
      ${W&&!idle?`<div class="park"><form data-form="park" class="row"><input id="parkin" aria-label="Distraction" placeholder="Something on your mind? Park it" autocomplete="off"><button class="btn line">Park</button></form>${clk.notes?.length?`<ul class="sm" style="margin:10px 0 0;padding-left:20px">${clk.notes.map((n,i) => `<li>${esc(n)} <button class="mut" style="text-decoration:underline;padding:4px 6px" data-act="toinbox" data-id="${i}">Make it a task</button></li>`).join('')}</ul>`:''}</div>`:''}</div></div></div>
      <div class="main"><div class="in"><div class="sec"><h2>Today’s sessions</h2><span class="mut sm">${f.length?Fmt.mins(f.reduce((n,x) => n+x.min,0)):''}</span></div>${f.map(x => `<div class="log"><span class="mut sm">${x.time?esc(Fmt.time(x.time)):''}</span><span style="overflow-wrap:anywhere">${esc(S.tasks[x.tid]?.name||x.tn||'No task')}${x.notes?.length?`<br><span class="mut sm">Parked: ${esc(x.notes.join(', '))}</span>`:''}</span><span class="sm">${Fmt.mins(x.min)}</span><button class="icon mut" data-act="fdel" data-id="${esc(x.id)}" aria-label="Delete this session">${ic('x')}</button></div>`).join('')||'<p class="empty">Your sessions will be listed here.</p>'}</div></div>`;
  },
  rewards() {
    const x = Rewards.totals(S), k = Rewards.streak(S), w = Rewards.week(S), num = n => n.toLocaleString('en-GB'), all = list('rewards'), prizes = all.filter(r => r.kind==='reward').sort((a,b) => a.beats-b.beats), log = all.filter(r => r.kind==='claimed').sort((a,b) => (b.at||0)-(a.at||0)), at = w ? Rewards.progress(S,w) : 0, unit = w?.k==='min' ? Fmt.mins : String, left = Dates.gap(today(),Dates.add(Rewards.monday(today()),6));
    return `<div class="band"><div class="in"><p class="mut">Level ${x.level+1} of 8</p><h1>${x.name}</h1><div class="ladder" role="img" aria-label="Level ${x.level+1} of 8">${Rewards.LEVELS.map((_,i) => `<i class="${i<x.level?'got':i===x.level?'now':''}" style="height:${22+i*11}%"></i>`).join('')}</div>
      ${x.next?`<div class="bar"><i style="width:${100*x.part}%"></i></div><p class="mut sm" style="margin-top:6px">${num(x.need)} beats to ${x.next}</p>`:''}
      <div class="stats"><div><span class="num">${num(x.left)}</span><span class="sm mut">beats to spend</span></div><div><span class="num">${k.days}</span><span class="sm mut">day streak</span></div><div><span class="num">${num(x.earned)}</span><span class="sm mut">earned in all</span></div></div>
      <p class="sm mut" style="margin-top:12px">${k.today?'Today is counted.':k.days?'One full session today keeps your streak going.':'Finish a full session to start a streak.'} ${k.rest?'Your rest day this week is still free.':'You’ve used this week’s rest day.'}</p></div></div>
      <div class="main"><div class="in">${w?`<div class="chal"><p class="sm mut">This week’s challenge</p><b>${esc(w.name)}</b><div class="bar"><i style="width:${w.n?100*at/w.n:0}%"></i></div><p class="sm">${w.kind==='earned'?`Done, +${w.beats} beats`:`${esc(unit(at))} of ${esc(unit(w.n))}. ${left?`${left} day${left>1?'s':''} left`:'Last day'}, ${w.beats} beats`}</p></div>`:''}
      <div class="sec"><h2>Your rewards</h2></div>${prizes.map(r => { const ok = x.left>=r.beats; return `<div class="prize"><button data-act="rform" data-id="${esc(r.id)}"><span class="nm">${esc(r.name)}</span><span class="mut sm">${num(r.beats)} beats${ok?'':`, ${num(r.beats-x.left)} to go`}</span></button><button class="btn ${ok?'':'alt'}" data-act="claim" data-id="${esc(r.id)}" ${ok?'':'disabled'} aria-label="Claim ${esc(r.name)}">Claim</button>${ok?'':`<div class="bar"><i style="width:${Math.max(0,100*x.left/r.beats)}%"></i></div>`}</div>`; }).join('')||'<p class="empty">Add something you’d enjoy.</p>'}
      <button class="btn alt" style="margin-top:14px" data-act="rnew">${ic('plus')}Add a reward</button>
      <div class="sec" style="margin-top:32px"><h2>Badges</h2><span class="mut sm">${all.filter(r => r.kind==='badge').length} of ${Rewards.BADGES.length}</span></div><div class="badges">${Rewards.BADGES.map(([id,n,how,f,max]) => { const b = S.rewards['badge-'+id]; return `<div class="badge ${b?'got':''}"><b>${n}</b><span class="sm">${b?`${how}. ${b.d?esc(Fmt.day(b.d)):''}`:how+(max>1?`. ${Math.min(max,f(S))} of ${max}`:'')}</span></div>`; }).join('')}</div>
      ${log.length?`<details><summary>Claimed (${log.length})</summary>${log.slice(0,50).map(r => `<div class="log" style="grid-template-columns:minmax(0,1fr) auto auto 44px"><span style="overflow-wrap:anywhere">${esc(r.name)}</span><span class="mut sm">${r.d?esc(Fmt.day(r.d)):''}</span><span class="sm">${num(r.beats)}</span><button class="icon mut" data-act="unclaim" data-id="${esc(r.id)}" aria-label="Give back ${esc(r.name)}">${ic('x')}</button></div>`).join('')}</details>`:''}
      <details><summary>How beats work</summary><ul style="margin:0;padding-left:20px"><li>1 for each focused minute</li><li>5 for a finished task, or 10 if it’s high priority</li><li>5 more if it’s done by its due date</li><li>${Rewards.GOAL} for reaching your daily focus goal</li><li>${Rewards.MILE} for a milestone, ${Rewards.WEEK} for the weekly challenge</li></ul><p class="mut" style="margin-top:8px">Levels go by everything you’ve ever earned, so spending never lowers yours. One missed day a week, Monday to Sunday, is a rest day and won’t break your streak.</p></details></div></div>`;
  },
  setup() {
    const n = (k,l,u,min,max) => `<div class="set"><span>${l}</span><span class="step"><button class="icon" data-act="set" data-id="${k}" data-by="-1" data-min="${min}" aria-label="Less: ${l}">−</button><span class="num">${esc(S.settings[k])}</span><button class="icon" data-act="set" data-id="${k}" data-by="1" data-max="${max}" aria-label="More: ${l}">+</button><span class="mut sm" style="width:58px">${u}</span></span></div>`, b = (k,l) => `<div class="set"><span>${l}</span><button class="chip" data-act="flip" data-id="${k}" aria-pressed="${S.settings[k]==='Yes'}">${S.settings[k]==='Yes'?'On':'Off'}</button></div>`;
    return `<div class="band"><div class="in row"><h1 class="grow">Settings</h1><claude-share style="--claude-color:#fbe7e3"></claude-share></div></div><div class="main"><div class="in"><div class="sec"><h2>Focus</h2></div>${n('focus','Focus length','minutes',5,180)}${n('short','Short break','minutes',1,60)}${n('long','Long break','minutes',1,90)}${n('every','Long break after','sessions',2,12)}${n('goal','Daily goal','sessions',1,16)}${b('autoBreak','Start breaks by themselves')}${b('autoFocus','Start focus after a break')}${b('chime','Sound at the end')}${b('tick','Ticking sound')}${b('party','Celebrations')}
      <p class="mut sm" style="margin-top:10px">The timer stays right if you close Tempo, but the end sound may not play while your phone is locked.</p>
      <div class="sec"><h2>Your Google Sheet</h2></div><p class="mut" style="margin-bottom:12px">Everything is stored here. You can edit it, and Tempo picks the changes up when you refresh. Leave the grey columns alone.</p><div class="row wrap">${Store.url?`<a class="btn" target="_blank" rel="noopener" href="${esc(Store.url)}">Open the sheet</a>`:''}<button class="btn alt" data-act="refresh">Refresh</button><button class="btn alt" data-act="schoose">Use another sheet</button></div><p class="mut sm" id="saved" style="margin-top:10px"></p>
      <div class="sec"><h2>Quick add</h2></div><p>Type it all in one line: <code>Fix login tomorrow 5pm #Website !high ~3 @bug</code></p><ul style="padding-left:20px;margin:10px 0"><li><b>#</b> picks a project, or makes a new one</li><li><b>!high</b>, <b>!med</b> or <b>!low</b> sets the priority</li><li><b>~3</b> plans 3 focus sessions</li><li><b>@bug</b> adds a tag</li><li><b>every day</b>, <b>weekdays</b>, <b>every monday</b> or <b>monthly</b> repeats it</li></ul><p class="mut">If Tempo reads a word wrongly, tap its label to keep it as text.</p>
      <div class="sec"><h2>Keyboard</h2></div><p><kbd>N</kbd> new task &nbsp; <kbd>/</kbd> search &nbsp; <kbd>1</kbd> to <kbd>5</kbd> switch screens &nbsp; <kbd>Space</kbd> start or pause on Focus</p></div></div>`;
  }
};
function render() {
  if (!ready) return; const a = document.activeElement, id = $('view').contains(a) && a.id, sel = id && a.selectionStart, hold = ['mname','mdue','parkin'].map(k => [k,$(k)?.value]).filter(x => x[1]);
  if ($('new')) U.draft = $('new').value; $('view').innerHTML = VIEWS[U.view](); chips(); for (const [k,v] of hold) if ($(k)) $(k).value = v; $('dn')?.addEventListener('toggle',e => U.dn = e.target.open);
  if (id && $(id)) { $(id).focus({preventScroll:true}); try { $(id).setSelectionRange(sel,sel); } catch {} }
  const cur = U.view==='project'?'projects':U.view; $('nav').hidden = false; $('nav').innerHTML = '<b>Tempo</b>'+[['today','Today'],['tasks','Tasks'],['projects','Projects'],['focus','Focus'],['rewards','Rewards']].map(([k,l]) => `<button data-act="go" data-id="${k}"${cur===k?' aria-current="page"':''}>${ic(k)}${l}</button>`).join('')+(innerWidth>=900?`<button data-act="go" data-id="setup" style="margin-top:auto"${cur==='setup'?' aria-current="page"':''}>${ic('setup')}Settings</button>`:'');
  shown = ''; paint(); saved();
}
function go(v,pid) { if ($('new')) { U.draft = ''; $('new').value = ''; } U.keep.clear(); U.view = v; U.pid = pid || null; U.dn = false; U.more = false; render(); scrollTo(0,0); const h = v==='project'?'p-'+pid:v; if (location.hash.slice(1)!==h) try { location.hash = h; } catch {} }
function route() { const h = location.hash.slice(1); if (h.startsWith('p-')) { if (P(h.slice(2))) { if (U.pid!==h.slice(2)) go('project',h.slice(2)); } } else if (['today','tasks','projects','focus','rewards','setup'].includes(h) && U.view!==h) go(h); }

/* ---------- toast and dialogs ---------- */
let toastT, undoFn; function toast(msg,undo,ms) { undoFn = undo; const el = $('toast'); el.innerHTML = `<span>${esc(msg)}</span>${undo?'<button data-act="undo">Undo</button>':''}`; el.hidden = false; const d = $('dlg'); (d.open?d:document.body).append(el); clearTimeout(toastT); toastT = setTimeout(() => el.hidden = true,ms || (undo?6500:3200)); }
const seg = (k,opts,v) => `<div class="seg">${opts.map(([x,l]) => `<button class="chip" data-act="f" data-k="${k}" data-id="${esc(x)}" aria-pressed="${String(v)===String(x)}">${l}</button>`).join('')}</div>`;
const dlgHead = t => `<div class="dh"><h2 id="dtitle">${t}</h2><button class="icon" data-act="close" aria-label="Close">${ic('x')}</button></div>`;
function readForm() { const f = U.form; if (!f) return; const v = f.v; for (const e of $('dlg').querySelectorAll('[data-f]')) v[e.dataset.f] = e.dataset.f==='tags' ? e.value.split(/[,\s]+/).map(x => x.replace(/^@/,'')).filter(Boolean) : e.value; $('dlg').querySelectorAll('[data-sub]').forEach(e => { if (v.subs[e.dataset.sub]) v.subs[e.dataset.sub].t = e.value; }); }
function drawForm() {
  const f = U.form, v = f.v, d = $('dlg'), top = d.scrollTop; if (f.kind==='task') {
    const now = today(), o = S.tasks[v.id], n = sessions(v.id), m = o?spent('tid',o):0;
    d.innerHTML = dlgHead('Edit task')+`<div class="db"><label><span>Task</span><textarea id="f-name" data-f="name" rows="2" style="min-height:58px;font-weight:600">${esc(v.name)}</textarea></label>
    <div>${seg('st',[['todo','To do'],['doing','In progress'],['done','Done']],v.st)}</div>
    <label><span>Project</span><select id="f-pid" data-f="pid"><option value="">No project</option>${list('projects').filter(p => p.st!=='done'||p.id===v.pid).map(p => `<option value="${esc(p.id)}"${p.id===v.pid?' selected':''}>${esc(p.name)}</option>`).join('')}</select></label>
    <div><span class="lab">Due</span>${seg('due',[[now,'Today'],[Dates.add(now,1),'Tomorrow'],[Dates.add(now,7),'In a week'],['','No date']],v.due)}<div class="two" style="margin-top:8px"><input id="f-due" type="date" data-f="due" aria-label="Due date" value="${esc(v.due)}"><input id="f-time" type="time" data-f="time" aria-label="Due time" value="${esc(v.time)}"></div></div>
    ${v.due && v.due<=now?'':`<div>${seg('plan',[[v.plan&&v.plan<=now?v.plan:now,'Do it today'],['','Not today']],v.plan)}</div>`}
    <div><span class="lab">Priority</span>${seg('pri',PRI.map((l,i) => [i,l]),v.pri)}</div>
    <div class="row wrap" style="justify-content:space-between"><div><span class="lab" style="margin:0">Focus sessions planned</span><span class="mut sm">${n} done${m?`, ${Fmt.mins(m)} in total`:''}</span></div><span class="step"><button class="icon" data-act="fest" data-by="-1" aria-label="One session fewer">−</button><span class="num">${v.est||0}</span><button class="icon" data-act="fest" data-by="1" aria-label="One session more">+</button></span></div>
    <div><span class="lab">Steps</span>${v.subs.map((s,i) => `<div class="sub ${s.d?'done':''}"><button class="tick" data-act="subt" data-id="${i}" aria-label="${s.d?'Reopen':'Finish'} step"></button><input id="s-${i}" class="nm" data-sub="${i}" aria-label="Step ${i+1}" value="${esc(s.t)}"><button class="icon mut" data-act="subx" data-id="${i}" aria-label="Remove step">${ic('x')}</button></div>`).join('')}<form data-form="sub" class="row"><input id="f-sub" aria-label="New step" placeholder="Add a step" autocomplete="off"><button class="btn alt">Add</button></form></div>
    <label><span>Repeats</span><select id="f-rep" data-f="rep">${Object.entries(REP).map(([k,l]) => `<option value="${k}"${k===v.rep?' selected':''}>${l}</option>`).join('')}</select></label>
    <label><span>Tags</span><input id="f-tags" data-f="tags" value="${esc((v.tags||[]).join(', '))}" placeholder="bug, home" autocomplete="off"></label><label><span>Notes</span><textarea id="f-notes" data-f="notes">${esc(v.notes)}</textarea></label>
    <div class="row wrap"><button class="btn" data-act="close">Save</button><button class="btn alt" data-act="fstart">${ic('play')}Focus</button><button class="btn alt" style="margin-left:auto;color:var(--hot)" data-act="fdelete">Delete</button></div></div>`;
  } else if (f.kind==='project') {
    d.innerHTML = dlgHead(f.fresh?'New project':'Edit project')+`<div class="db"><label><span>Name</span><input id="f-name" data-f="name" value="${esc(v.name)}" autocomplete="off"></label><label><span>Goal</span><textarea id="f-goal" data-f="goal" placeholder="What does finished look like?">${esc(v.goal)}</textarea></label><label><span>Deadline</span><input id="f-due" type="date" data-f="due" value="${esc(v.due)}"></label>
    <div><span class="lab">Colour</span><div class="seg">${Object.entries(COLORS).map(([k,c]) => `<button class="sw" style="background:${c}" data-act="f" data-k="color" data-id="${k}" aria-label="${k}" aria-pressed="${v.color===k}"></button>`).join('')}</div></div>${f.fresh?'':`<div><span class="lab">Status</span>${seg('st',Object.entries(PST),v.st)}</div>`}
    <div class="row wrap"><button class="btn" data-act="${f.fresh?'pcreate':'close'}">${f.fresh?'Create project':'Save'}</button>${f.fresh?'':'<button class="btn alt" style="margin-left:auto;color:var(--hot)" data-act="pdelete">Delete</button>'}</div></div>`;
  } else if (f.kind==='reward') {
    d.innerHTML = dlgHead(f.fresh?'New reward':'Edit reward')+`<div class="db"><label><span>Reward</span><input id="f-name" data-f="name" value="${esc(v.name)}" placeholder="Such as A long walk" autocomplete="off"></label><label><span>Price in beats</span><input id="f-beats" data-f="beats" type="number" inputmode="numeric" min="1" value="${esc(v.beats||'')}"></label><p class="mut sm">A full day at your focus goal earns about ${S.settings.focus*S.settings.goal+Rewards.GOAL+20} beats.</p><div class="row wrap"><button class="btn" data-act="rsave">${f.fresh?'Add reward':'Save'}</button>${f.fresh?'':'<button class="btn alt" style="margin-left:auto;color:var(--hot)" data-act="rdelete">Delete</button>'}</div></div>`;
  } else d.innerHTML = dlgHead('Focus on')+`<div class="db" style="gap:0"><button class="btn alt" style="justify-self:start;margin-bottom:8px" data-act="pickt" data-id="">No task</button>${[...open()].sort((a,b) => isToday(b)-isToday(a)||order(a,b)).slice(0,60).map(t => `<button style="padding:12px 0;border-bottom:1px solid var(--line)" data-act="pickt" data-id="${esc(t.id)}"><span style="font-weight:500;overflow-wrap:anywhere">${esc(t.name)}</span><span class="meta">${t.pid?`<span><i class="dot" style="background:${col(P(t.pid))}"></i>${esc(P(t.pid)?.name)}</span>`:''}${isToday(t)?'<span>Today</span>':''}</span></button>`).join('')||'<p class="empty">No open tasks yet.</p>'}</div>`;
  if (!d.open) d.showModal(); d.scrollTop = top;
}
function form(kind,v,fresh) { U.form = {kind,v:structuredClone(v),fresh,was:JSON.stringify(v)}; drawForm(); }
function closeForm(save = true) {
  const f = U.form; if (f && save) { readForm(); const v = f.v; U.form = null; $('dlg').close(); document.body.append($('toast'));
    if (f.kind==='task' && S.tasks[v.id] && JSON.stringify(v)!==f.was) { v.name = v.name.trim().replace(/\s+/g,' ') || S.tasks[v.id].name; v.subs = v.subs.filter(s => s.t.trim()); if (v.rep && !v.due) v.due = today(); const o = S.tasks[v.id]; if (v.st==='done' && o.st!=='done') { v.st = o.st; S.tasks[v.id] = v; return finish(v.id); } if (v.st!=='done') v.done = ''; commit([['tasks',v.id,v]],'Saved'); }
    if (f.kind==='project' && !f.fresh && S.projects[v.id] && JSON.stringify(v)!==f.was) saveProject(v); return; }
  U.form = null; $('dlg').close(); document.body.append($('toast'));
}
function saveProject(v,fresh) { v.name = v.name.trim().replace(/\s+/g,' ') || S.projects[v.id]?.name || ''; if (!v.name) return toast('Give the project a name');
  if (list('projects').some(p => p.id!==v.id && p.name.toLowerCase()===v.name.toLowerCase())) return toast('You already have a project with that name');
  const old = S.projects[v.id], c = [['projects',v.id,v]]; if (old && old.name!==v.name) for (const t of ['tasks','miles']) for (const x of list(t)) if (x.pid===v.id) c.push([t,x.id,{...x}]);
  commit(c,fresh?'Project created':'Saved'); return true; }

/* ---------- the timer: s is idle, run or pause. While running only the end time matters, so closing the page changes nothing ---------- */
const minutes = m => S.settings[m]*6e4;
let clk = {v:0,s:'idle',mode:'focus',len:25*6e4,left:25*6e4,end:0,tid:'',notes:[],id:'',start:0}, live = false, shown = '', audio;
const leftMs = () => clk.s==='run' ? Math.max(0,clk.end-Date.now()) : clk.left;
function setClock(p,quiet) { clk = {...clk,...p,v:Math.max(Date.now(),clk.v+1)}; if (!quiet) Store.clock.write(clk); }
function idle(mode,extra) { setClock({s:'idle',mode,len:minutes(mode),left:minutes(mode),end:0,id:'',start:0,notes:[],...extra}); }
function start(mode,tid = clk.tid,len) { const now = Date.now(); len ??= clk.s==='idle' && clk.mode===mode ? clk.len : minutes(mode); setClock({s:'run',mode,tid,len,left:len,end:now+len,start:now,id:Store.newId(),notes:[]}); const t = S.tasks[tid]; if (mode==='focus' && t && t.st==='todo') apply([['tasks',tid,{...t,st:'doing'}]]); }
function wind(m) { const s = clk.s; if (s==='idle') { const len = Math.min(180,Math.max(5,clk.len/6e4+m))*6e4; setClock({len,left:len}); } else setClock({len:clk.len+m*6e4,left:clk.left+m*6e4,end:clk.end+m*6e4}); }
function record(full) { if (clk.mode!=='focus' || !clk.id) return 0; const min = Math.round((clk.len-(full?0:leftMs()))/6e4); if (min < 1) return 0; const t = S.tasks[clk.tid], d = new Date(clk.start), p = P(t?.pid);
  apply([['focus',clk.id,{id:clk.id,d:Dates.str(d),time:`${String(d.getHours()).padStart(2,'0')}:${String(d.getMinutes()).padStart(2,'0')}`,min,tid:t?.id||'',tn:t?.name||'',pid:p?.id||'',pn:p?.name||'',full:!!full,notes:clk.notes||[],len:Math.round(clk.len/6e4)}]]); return min; }
const restAfter = () => { const n = day(today()).filter(f => f.full).length; return n && n % S.settings.every===0 ? 'long' : 'short'; };
function ended() {                          // the clock reached zero, just now or while Tempo was closed
  const ago = Date.now()-clk.end, W = clk.mode==='focus', tid = clk.tid, name = S.tasks[tid]?.name, got = W ? record(true) : 0;
  const next = W ? restAfter() : 'focus', auto = ago < 6e4 && S.settings[W?'autoBreak':'autoFocus']==='Yes'; idle(next,{tid}); if (auto) start(next,tid);
  if (ago < 6e4) chime(W); toast(W ? `Session done${name?`: ${name}`:''}, +${got} beats. ${ago < 6e4?(auto?'Break started':'Time for a break'):'It finished while you were away'}` : ago < 6e4 ? 'Break over' : 'Your break has ended',null,7000); render();
}
function sound(at,freq,dur,vol) { const o = audio.createOscillator(), g = audio.createGain(); o.type = 'triangle'; o.frequency.value = freq; g.gain.setValueAtTime(vol,at); g.gain.exponentialRampToValueAtTime(.0001,at+dur); o.connect(g).connect(audio.destination); o.start(at); o.stop(at+dur); }
function wake() { try { audio ??= new (window.AudioContext||window.webkitAudioContext)(); audio.resume().catch(() => {}); } catch {} }
function chime(up) { if (S.settings.chime!=='Yes' || !audio) return; try { (up?[523,659,784]:[784,659,523]).forEach((f,i) => sound(audio.currentTime+i*.22,f,1.1,.3)); } catch {} }
let lastTick = 0;
function paint() {
  const left = leftMs(), txt = Fmt.clock(left), on = clk.s!=='idle', mini = $('mini'), key = [txt,clk.s,clk.mode,clk.tid,U.view,ready].join(); if (key===shown) return; shown = key;
  if ($('time')) $('time').textContent = txt; const w = $('wt'); if (w) w.setAttribute('style',`transform:translate(0,${66+155*(1-left/clk.len)}px)`);
  const show = ready && on && U.view!=='focus'; mini.hidden = !show; if (show) { const label = clk.mode==='focus' ? S.tasks[clk.tid]?.name || 'Focus' : 'Break', k = clk.s+label; if (mini.dataset.k!==k) { mini.dataset.k = k; mini.innerHTML = `<button data-act="go" data-id="focus"><span class="num"></span><span>${esc(label)}</span></button><button class="icon" data-act="${clk.s==='run'?'pause':'resume'}" aria-label="${clk.s==='run'?'Pause':'Resume'}">${ic(clk.s==='run'?'pause':'play')}</button>`; } mini.querySelector('.num').textContent = txt; }
  document.title = on ? `${txt} ${clk.mode==='focus'?'Focus':'Break'} - Tempo` : 'Tempo';
}
let dayNow = today();
setInterval(() => {
  if (!ready || !live) return; if (clk.s==='run') { if (Date.now() >= clk.end) return ended(); const s = Math.floor(clk.end/1000-Date.now()/1000); if (s!==lastTick) { lastTick = s; if (S.settings.tick==='Yes' && clk.mode==='focus' && audio && !document.hidden) try { sound(audio.currentTime,s%2?1500:1150,.035,.12); } catch {} } }
  paint(); if (dayNow!==today()) { dayNow = today(); reckon(); if (!U.form) render(); }
},250);
document.addEventListener('visibilitychange',() => { if (!document.hidden) { shown = ''; if (ready && live && clk.s==='run' && Date.now() >= clk.end) ended(); else paint(); } });

/* ---------- store hooks and the first screens ---------- */
const ACTS = {retry:['Try again','sretry'],signin:['Sign in with Google','signin'],choose:['Use another sheet','schoose']};
function takeData(d) { S = {projects:d.projects,tasks:d.tasks,focus:d.focus,miles:d.miles,rewards:d.rewards||{},older:d.older||0,settings:{...DEF,...d.settings}}; if (clk.s==='idle') { clk.len = clk.left = minutes(clk.mode); } const first = !ready; ready = true; if (first) route(); render(); }
function saved() { const el = $('saved'); if (!el) return; const st = Store.st, e = st.error||st.saveError; el.textContent = navigator.onLine===false ? 'Offline. Changes are kept in this browser until you’re back.' : e ? e.title : st.saving||st.pending ? 'Saving…' : st.loadedAt ? 'All changes saved' : ''; }
let gateKey = '', slowT = 0, seen = 0;
function status(st) {
  const e = st.error, g = !['ready','boot'].includes(st.phase) && !(st.phase==='loading' && ready), key = st.phase+st.step+(e?.code||'')+st.replace;
  if (g || !ready) {
    document.body.classList.toggle('gated',true); $('nav').hidden = true; $('mini').hidden = true; $('strip').hidden = true;
    if (key!==gateKey) { gateKey = key; const busy = `<div class="stage swing">${metronome(25)}</div>`;
      $('view').innerHTML = `<section class="gate"><div>${{
        welcome:`${metronome(25)}<h1>${st.replace?'Choose a sheet':'Welcome to Tempo'}</h1><p>Tasks, projects and focus time in one place, stored in a Google Sheet in your own Drive.</p><button class="btn" data-act="screate">Create my Tempo sheet</button><form data-form="link"><label for="slink" class="sm">Already have a Tempo sheet?</label><div class="row"><input id="slink" placeholder="Paste its link" inputmode="url" autocomplete="off"><button class="btn line">Use it</button></div><p id="linkerr" class="sm" role="alert"></p></form>${st.replace?'<button class="btn line" data-act="skeep">Keep my current sheet</button>':''}`,
        signin:`${metronome(25)}<h1>Tempo</h1><p>Tasks, projects and focus time in one place, stored in your own Google Sheet.</p><button class="btn" data-act="signin">Sign in with Google</button><p class="sm mut">Tempo can only open sheets it made for you, nothing else in your Drive.</p>`,
        setup:`${busy}<h1>Setting up your sheet</h1><p id="gstep">${esc(st.step)}</p><div class="bar"><i id="gbar" style="width:${st.progress*100}%"></i></div>`,
        unavailable:window.claude?.use?`${metronome(25)}<h1>Make your own Tempo</h1><p>This copy belongs to someone else. On a computer, sign in to Claude, open this link and choose Duplicate from the menu. Then connect Google Sheets and Google Drive in Claude and open your copy.</p><p class="sm mut">If this one is yours, check that both are connected and try again.</p><button class="btn" data-act="reload">Try again</button>`:`${metronome(25)}<h1>Sign-in isn’t set up yet</h1><p>The owner of this website needs to add a Google sign-in id first.</p>`,
        error:`<h1>${esc(e?.title)}</h1><p role="alert">${esc(e?.text)}</p><div class="row wrap" style="justify-content:center">${e?`<button class="btn" data-act="${ACTS[e.act][1]}">${ACTS[e.act][0]}</button>`:''}${e?.act==='choose'?'<button class="btn line" data-act="sretry">Try again</button>':''}</div>`
      }[st.phase] || `${busy}<p class="mut">${esc(st.step||'Opening Tempo')}</p>`}</div></section>`; }
    clearTimeout(slowT); if (['boot','loading'].includes(st.phase)) slowT = setTimeout(() => { if (gateKey) $('view').querySelector('.gate>div')?.insertAdjacentHTML('beforeend','<p class="sm">Google is taking longer than usual. Still trying.</p><button class="btn line" data-act="reload">Start again</button>'); },15000);
    if ($('gbar')) $('gbar').style.width = st.progress*100+'%'; return;
  }
  clearTimeout(slowT); if (gateKey) { gateKey = ''; render(); }
  if (st.loadedAt && st.loadedAt!==seen) { seen = st.loadedAt; reckon(); render(); }
  const off = navigator.onLine===false, x = e||st.saveError, n = st.pending, wait = n?`${n} change${n>1?'s':''} waiting to save.`:'', m = off ? ['You’re offline. '+(n?`${n} change${n>1?'s':''} will save when you’re back.`:'You can keep working.')] : x ? [`${x.title}. ${wait}`,ACTS[x.act]] : !st.loadedAt ? ['Showing your last saved copy while Tempo catches up'] : null;
  $('strip').hidden = !m; if (m) $('strip').innerHTML = `<span>${esc(m[0])}</span>${m[1]?`<button data-act="${m[1][1]}">${m[1][0]}</button>`:''}`; saved();
}

/* ---------- input ---------- */
const FORMS = {
  add:() => { const v = $('new').value.trim(); if (v) add(v); },
  mile:() => { const name = $('mname').value.trim(); if (!name) return $('mname').focus(); const m = {id:Store.newId(),name,pid:U.pid,due:$('mdue').value,done:false}; $('mname').value = $('mdue').value = ''; commit([['miles',m.id,m]],'Milestone added'); },
  park:() => { const v = $('parkin').value.trim(); if (!v) return; $('parkin').value = ''; setClock({notes:[...(clk.notes||[]),v]}); render(); $('parkin')?.focus(); },
  sub:() => { const v = $('f-sub').value.trim(); if (!v) return; readForm(); U.form.v.subs.push({t:v,d:0}); drawForm(); $('f-sub').focus(); },
  link:() => Store.useSheet($('slink').value).catch(() => { if ($('linkerr')) $('linkerr').textContent = 'That doesn’t look like a Google Sheets link.'; })
};
const A = {
  go:id => go(id), project:id => go('project',id), finish, edit:id => S.tasks[id] && form('task',S.tasks[id]), undo:() => { $('toast').hidden = true; undoFn?.(); undoFn = null; },
  plan:id => commit([['tasks',id,{...S.tasks[id],plan:today()}]],'Added to today'), filter:id => { U.filter = id; U.more = false; render(); }, more:() => { U.more = true; render(); },
  keep:id => { U.keep.add(id); chips(); $('new').focus(); }, usep:id => { const i = $('new'); i.value = i.value.replace(/#[^\s]*$/,'#'+id+' '); chips(); i.focus(); },
  newproj:() => { form('project',newProject(''),true); $('f-name').focus(); }, editproj:() => form('project',P(U.pid)), pcreate:() => { readForm(); const v = U.form.v; if (saveProject(v,true)) { closeForm(false); go('project',v.id); } },
  pdelete:() => { const id = U.form.v.id, p = P(id); closeForm(false); const c = [['projects',id,null]]; for (const t of ['tasks','miles']) for (const x of list(t)) if (x.pid===id) { c.push([t,x.id,t==='miles'?null:{...x,pid:''}]); if (t==='miles') c.push(...keepBeats(t,x.id)); } U.view = 'projects'; U.pid = null; const keep = c.filter(x => x[0]!=='projects').concat(c.filter(x => x[0]==='projects')); commit(keep,`Deleted ${p.name}. Its tasks were kept`); go('projects'); },
  mdone:id => commit([['miles',id,{...S.miles[id],done:!S.miles[id].done}]],S.miles[id].done?'Milestone reopened':`Milestone reached, +${Rewards.MILE} beats`), mdel:id => commit([['miles',id,null],...keepBeats('miles',id)],'Milestone deleted'), fdel:id => commit([['focus',id,null]],'Session deleted'),
  close:() => closeForm(), f:(id,el) => { readForm(); U.form.v[el.dataset.k] = el.dataset.k==='pri' ? +id : id; drawForm(); }, fest:(_,el) => { readForm(); const v = U.form.v; v.est = Math.min(20,Math.max(0,(v.est||0)+ +el.dataset.by)); drawForm(); },
  subt:id => { readForm(); const s = U.form.v.subs[id]; s.d = s.d?0:1; drawForm(); }, subx:id => { readForm(); U.form.v.subs.splice(id,1); drawForm(); },
  fdelete:() => { const id = U.form.v.id; closeForm(false); commit([['tasks',id,null],...keepBeats('tasks',id)],'Task deleted'); }, fstart:() => { const id = U.form.v.id; closeForm(); if (S.tasks[id]?.st!=='done') A.start(id); },
  start:id => { wake(); if (clk.s!=='idle' && clk.mode==='focus') { if (clk.tid!==id) { setClock({tid:id}); toast('Switched the running session to this task'); } } else start('focus',id,minutes('focus')); go('focus'); },
  run:() => { wake(); start(clk.mode); render(); }, pause:() => { setClock({s:'pause',left:leftMs()}); render(); }, resume:() => { wake(); setClock({s:'run',end:Date.now()+clk.left}); render(); }, more5:() => { wind(5); render(); }, less:() => { wind(-5); render(); },
  stop:() => { const W = clk.mode==='focus', m = W ? record(false) : 0, tid = clk.tid; idle(W && m ? restAfter() : 'focus',{tid}); toast(W ? m ? `Logged ${Fmt.mins(m)}, +${m} beats` : 'Stopped. Under a minute isn’t logged' : 'Break skipped'); render(); },
  mode:id => { if (id===clk.mode) return; if (clk.s!=='idle') { const m = record(false); if (m) toast(`Logged ${Fmt.mins(m)}`); } idle(id,{tid:clk.tid}); render(); },
  choose:() => { U.form = {kind:'pick',v:{}}; drawForm(); }, pickt:id => { closeForm(false); setClock({tid:id}); render(); },
  toinbox:i => { const n = clk.notes[i]; if (!n) return; setClock({notes:clk.notes.filter((_,j) => j!=i)}); const t = newTask({name:n}); commit([['tasks',t.id,t]],'Added to Inbox'); },
  set:(k,el) => { const big = ['focus'].includes(k)?5:1, lo = +el.dataset.min||1, hi = +el.dataset.max||999; saveSettings({[k]:Math.min(hi,Math.max(lo,S.settings[k]+big*el.dataset.by))}); }, flip:k => { wake(); saveSettings({[k]:S.settings[k]==='Yes'?'No':'Yes'}); },
  refresh:async () => { toast('Refreshing…'); if (Store.st.pending) await Store.flush(); await Store.open(); if (!Store.st.error) toast('Up to date with your sheet'); },
  joy:() => { clearTimeout(joyT); $('party').hidden = true; if (joys.length) setTimeout(celebrate,150); },
  rnew:() => { form('reward',{id:Store.newId(),name:'',beats:100,kind:'reward',d:''},true); $('f-name').focus(); }, rform:id => S.rewards[id] && form('reward',S.rewards[id]),
  rsave:() => { readForm(); const v = U.form.v; v.name = v.name.trim(); v.beats = Math.min(1e6,Math.round(+v.beats)); if (!v.name) return toast('Give the reward a name'); if (!(v.beats>0)) return toast('Set a price of at least 1 beat'); const fresh = U.form.fresh; closeForm(false); commit([['rewards',v.id,v]],fresh?'Reward added':'Saved'); },
  rdelete:() => { const id = U.form.v.id; closeForm(false); commit([['rewards',id,null]],'Reward deleted'); },
  claim:id => { const r = S.rewards[id]; if (!r || Rewards.totals(S).left<r.beats) return; const c = {id:Store.newId(),name:r.name,beats:r.beats,kind:'claimed',d:today(),at:Date.now()}; commit([['rewards',c.id,c]],`Enjoy it: ${r.name}`); }, unclaim:id => commit([['rewards',id,null]],'Given back'),
  signin:() => Store.signIn(), screate:() => Store.create(), schoose:() => { ready = false; Store.choose(); }, skeep:() => Store.keep(), sretry:() => Store.retry(), reload:() => location.reload()
};
function saveSettings(p) { S.settings = {...S.settings,...p}; Store.put('meta','settings',S.settings); if (clk.s==='idle') { const l = minutes(clk.mode); setClock({len:l,left:l}); } render(); }
document.addEventListener('click',e => { if (e.target===$('dlg')) return closeForm(); const b = e.target.closest('[data-act]'); if (!b) return; if (b.tagName!=='A') e.preventDefault(); A[b.dataset.act]?.(b.dataset.id,b); });
document.addEventListener('submit',e => { e.preventDefault(); FORMS[e.target.dataset.form]?.(); });
document.addEventListener('input',e => { if (e.target.id==='new') { U.draft = e.target.value; chips(); } if (e.target.id==='q') { U.q = e.target.value; $('list').innerHTML = VIEWS.list(); } });
document.addEventListener('change',e => { if (e.target.id==='f-due' && U.form?.kind==='task') { readForm(); drawForm(); } });
$('dlg').addEventListener('cancel',e => { e.preventDefault(); closeForm(); });
document.addEventListener('keydown',e => { if (!ready || U.form || gateKey || e.metaKey || e.ctrlKey || e.altKey || /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return; const k = e.key.toLowerCase();
  if (k==='n') { e.preventDefault(); if (!$('new')) go('today'); $('new').focus(); } else if (k==='/') { e.preventDefault(); if (U.view!=='tasks') go('tasks'); $('q').focus(); } else if ('12345'.includes(k)) go(['today','tasks','projects','focus','rewards'][k-1]); else if (k===' ' && U.view==='focus' && !e.target.closest('button,a,summary')) { e.preventDefault(); A[{idle:'run',run:'pause',pause:'resume'}[clk.s]](); } });
addEventListener('hashchange',() => ready && route());

/* ---------- start ---------- */
const hot = window.claude?.hot; hot?.snapshot?.(() => { if (U.form) readForm(); return {view:U.view,pid:U.pid,draft:$('new')?.value||'',filter:U.filter,q:U.q,form:U.form}; });
function boot(d) {
  if (d?.view) { Object.assign(U,{view:d.view,pid:d.pid,draft:d.draft||'',filter:d.filter||'open',q:d.q||''}); }
  const was = Store.peek(); if (was?.v) clk = {...clk,...was};
  const adopt = t => { if (t?.v > clk.v) { clk = {...clk,...t}; render(); } };
  Store.start({data:x => { takeData(x); if (d?.form) { U.form = d.form; d.form = null; drawForm(); } },status,snapshot:() => structuredClone(S),settings:() => S.settings})
    .then(() => Store.clock.read()).then(t => { adopt(t); live = true; Store.clock.watch(adopt); });
}
hot?.ready ? hot.ready(boot) : boot(hot?.data);
