/* Beats, levels, streaks, challenges and badges. Everything is worked out from saved data, so it never calls Claude.
   Focus minutes, tasks and milestones are counted live, so undoing one takes its beats back.
   Bonuses, badges, claimed rewards and the week's challenge are rows on the Rewards tab, with fixed ids so two devices never add one twice. */
const Rewards = (() => {
  const LEVELS = [['Largo',0],['Adagio',300],['Andante',900],['Moderato',2000],['Allegro',4000],['Vivace',7500],['Presto',13000],['Prestissimo',22000]];
  const GOAL = 30, WEEK = 100, MILE = 50, sum = (a,f) => a.reduce((n,x) => n+f(x),0), V = o => Object.values(o||{});
  const task = t => t.st!=='done' ? 0 : (t.pri===3?10:5)+(t.due && t.done && t.done<=t.due?5:0);
  const monday = d => Dates.add(d,-((Dates.of(d).getDay()+6)%7));
  const minutes = S => (S.older||0)+sum(V(S.focus),f => f.min), kind = (S,k) => V(S.rewards).filter(r => r.kind===k);
  function totals(S) {
    const earned = minutes(S)+sum(V(S.tasks),task)+MILE*V(S.miles).filter(m => m.done).length+sum(kind(S,'earned'),r => r.beats), spent = sum(kind(S,'claimed'),r => r.beats);
    let i = LEVELS.length-1; while (earned < LEVELS[i][1]) i--; const next = LEVELS[i+1];
    return {earned,left:earned-spent,level:i,name:LEVELS[i][0],next:next?.[0],need:next?next[1]-earned:0,part:next?(earned-LEVELS[i][1])/(next[1]-LEVELS[i][1]):1};
  }
  // Days in a row with a full session. One missed day in each Monday to Sunday week is a rest day. Today never counts as missed.
  function streak(S,now = Dates.today()) {
    const on = new Set(V(S.focus).filter(f => f.full).map(f => f.d)), rest = new Set(); let n = 0, d = now, used = false;
    if (!on.has(d)) d = Dates.add(d,-1);
    for (let i=0;i<4000;i++,d = Dates.add(d,-1)) { if (on.has(d)) { n++; continue; } const w = monday(d); if (rest.has(w)) break; rest.add(w); }
    const w = monday(now); for (let x=w;x<now;x = Dates.add(x,1)) if (!on.has(x)) used = true;
    return {days:n,today:on.has(now),rest:!used};
  }
  /* The week's challenge: fixed when the week is first opened, from what the last four weeks looked like */
  const KIND = {
    late:{text:n => `Finish ${n} overdue tasks`,at:(S,a,b) => V(S.tasks).filter(t => t.st==='done' && t.done>=a && t.done<b && t.due && t.due<t.done).length},
    min:{text:n => `Focus for ${Fmt.mins(n)}`,at:(S,a,b) => sum(V(S.focus).filter(f => f.d>=a && f.d<b),f => f.min)},
    task:{text:n => `Finish ${n} tasks`,at:(S,a,b) => V(S.tasks).filter(t => t.st==='done' && t.done>=a && t.done<b).length},
    days:{text:n => `Focus on ${n} different days`,at:(S,a,b) => new Set(V(S.focus).filter(f => f.full && f.d>=a && f.d<b).map(f => f.d)).size}
  };
  function challenge(S,w) {
    const late = V(S.tasks).filter(t => t.st!=='done' && t.due && t.due<Dates.today()).length, turn = ['min','task','days'][Math.round(Dates.gap('2026-01-05',w)/7)%3];
    if (late >= 3) return {k:'late',n:Math.min(5,late)};
    const past = [1,2,3,4].map(i => KIND[turn].at(S,Dates.add(w,-7*i),Dates.add(w,-7*i+7))).filter(Boolean), avg = past.length ? sum(past,x => x)/past.length : 0, gap = 7-Dates.gap(w,Dates.today()), fit = gap/7;   // a week joined late gets a smaller target
    return {k:turn,n:turn==='min' ? Math.max(50,Math.round(Math.max(150,avg*1.1)*(past.length?1:fit)/25)*25) : turn==='task' ? Math.max(3,Math.round(Math.max(7,avg*1.1)*(past.length?1:fit))) : Math.min(past.length?6:Math.max(1,gap-1),Math.max(3,Math.round(avg)+1))};
  }
  const progress = (S,r) => { const w = r.d; return Math.min(r.n,KIND[r.k]?.at(S,w,Dates.add(w,7))||0); };
  const hours = S => Math.floor(minutes(S)/60), done = S => V(S.tasks).filter(t => t.st==='done'), perDay = S => { const m = {}; for (const f of V(S.focus)) m[f.d] = (m[f.d]||0)+f.min; return Math.max(0,...V(m)); };
  // id, name, what it takes, how far along, target
  const BADGES = [
    ['first','First beat','Finish a full focus session',S => V(S.focus).some(f => f.full)?1:0,1],
    ['treat','Well earned','Claim your first reward',S => kind(S,'claimed').length,1],
    ['mile','Marker','Reach a milestone',S => V(S.miles).filter(m => m.done).length,1],
    ['ship','Finale','Finish a project with 3 or more tasks',S => V(S.projects).filter(p => p.st==='done' && done(S).filter(t => t.pid===p.id).length>=3).length,1],
    ['dawn','Early start','Finish a session begun before 7 am',S => V(S.focus).filter(f => f.full && f.time && f.time>='04:00' && f.time<'07:00').length,1],
    ['deep','Deep day','Focus 4 hours in one day',S => Math.floor(perDay(S)/60),4],
    ['week','Steady','Keep a 7-day streak',S => streak(S).days,7],
    ['month','Unbroken','Keep a 30-day streak',S => streak(S).days,30],
    ['time','On the beat','Finish 25 tasks by their due date',S => done(S).filter(t => t.due && t.done<=t.due).length,25],
    ['hundred','Century','Finish 100 tasks',S => done(S).length,100],
    ['ten','Ten hours','Focus for 10 hours in total',hours,10],
    ['hundredh','Hundred hours','Focus for 100 hours in total',hours,100]
  ];
  /* Compares saved rows with what has been earned. Returns the rows to change and what to celebrate */
  function check(S,goal) {
    const now = Dates.today(), w = monday(now), out = [], joy = [], n = V(S.focus).filter(f => f.d===now && f.full).length, row = (id,o) => ({id,name:'',beats:0,d:now,...o});
    const g = 'goal-'+now, has = S.rewards[g]; if (!has && n>=goal) { out.push(['rewards',g,row(g,{name:'Daily goal reached',beats:GOAL,kind:'earned',n:goal})]); joy.push({t:'Daily goal reached',s:`${goal} focus sessions. +${GOAL} beats`}); } else if (has && n<has.n) out.push(['rewards',g,null]);
    const c = 'week-'+w, r = S.rewards[c]; if (!r) { const x = challenge(S,w); out.push(['rewards',c,row(c,{name:KIND[x.k].text(x.n),beats:WEEK,kind:'challenge',d:w,k:x.k,n:x.n})]); }
    else { const full = progress(S,r)>=r.n; if (full && r.kind==='challenge') { out.push(['rewards',c,{...r,kind:'earned'}]); joy.push({t:'Weekly challenge done',s:`${r.name}. +${r.beats} beats`}); } else if (!full && r.kind==='earned') out.push(['rewards',c,{...r,kind:'challenge'}]); }
    const won = BADGES.filter(([id,,,at,n]) => !S.rewards['badge-'+id] && at(S)>=n); for (const [id,name] of won) out.push(['rewards','badge-'+id,row('badge-'+id,{name,kind:'badge'})]);
    if (won.length) joy.push({t:won.length>1?`${won.length} new badges`:`New badge: ${won[0][1]}`,s:won.length>1?won.map(b => b[1]).join(', '):won[0][2]});
    return {out,joy};
  }
  return {LEVELS,BADGES,GOAL,WEEK,MILE,totals,task,streak,progress,check,monday,week:S => S.rewards['week-'+monday(Dates.today())]};
})();
