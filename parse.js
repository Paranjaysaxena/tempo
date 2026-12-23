/* Reads a line such as  Fix login tomorrow 5pm #Bhook !high ~3 @web every week
   and returns the task's name plus what it found. `keep` holds bits the person tapped to keep as plain text. */
const Dates = {
  str:d => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`,
  of:s => { const [y,m,d] = s.split('-').map(Number); return new Date(y,m-1,d); },
  today:() => Dates.str(new Date()),
  add:(s,n) => { const d = Dates.of(s); d.setDate(d.getDate()+n); return Dates.str(d); },
  gap:(a,b) => Math.round((Dates.of(b)-Dates.of(a))/864e5),
  month:s => { const d = Dates.of(s), n = d.getDate(); d.setDate(1); d.setMonth(d.getMonth()+1); d.setDate(Math.min(n,new Date(d.getFullYear(),d.getMonth()+1,0).getDate())); return Dates.str(d); },
  // The next time a repeating task falls due, always after today
  next:(rep,from) => { const now = Dates.today(); let d = from||now, i = 0; do { d = rep==='month' ? Dates.month(d) : Dates.add(d,rep==='week'?7:1); } while ((d <= now || rep==='workday' && [0,6].includes(Dates.of(d).getDay())) && i++ < 4000); return d; }
};
function parseTask(input,projects = [],keep = new Set()) {
  const DAYS = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'], MONTHS = ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'], now = Dates.today();
  const out = {name:'',due:'',time:'',pri:0,est:0,tags:[],project:null,rep:'',chips:[]}; let text = ' '+input.trim()+' ';
  const chip = (kind,label,raw) => out.chips.push({kind,label,raw:raw.trim().toLowerCase()});
  const take = (re,fn) => { const m = re.exec(text); if (!m || keep.has(m[0].trim().toLowerCase())) return false; const label = fn(m); if (!label) return false; chip(label[0],label[1],m[0]); text = text.slice(0,m.index)+' '+text.slice(m.index+m[0].length); return true; };
  const END = '(?=\\s|$)', R = s => new RegExp('\\s'+s+END,'i'), flat = s => s.toLowerCase().replace(/[\s_-]+/g,'');
  const weekday = w => { const i = DAYS.findIndex(d => d.startsWith(w.toLowerCase().slice(0,3))); return Dates.add(now,((i-new Date().getDay()+7)%7)||7); };
  const date = (d,m,y) => { let yr = y ? +y+(+y<100?2000:0) : +now.slice(0,4), x = new Date(yr,m,d); if (x.getMonth() !== m || x.getDate() !== d) return ''; if (!y && Dates.str(x) < now) x = new Date(yr+1,m,d); return Dates.str(x); };

  // project: the longest existing name first, then one word
  const at = text.search(/\s#\S/);
  if (at >= 0) { const rest = text.slice(at+2), whole = [...projects].sort((a,b) => b.length-a.length).find(p => rest.toLowerCase().startsWith(p.toLowerCase()) && /^(\s|$)/.test(rest.slice(p.length)));
    const word = whole || /^\S+/.exec(rest)[0], raw = '#'+rest.slice(0,word.length);
    if (!keep.has(raw.toLowerCase())) { const f = flat(word), hit = whole || projects.find(p => flat(p) === f) || (f.length > 1 && projects.filter(p => flat(p).startsWith(f)).length === 1 ? projects.find(p => flat(p).startsWith(f)) : null), fresh = word.replace(/[_-]+/g,' ').trim();
      if (hit || fresh) { out.project = hit || fresh[0].toUpperCase()+fresh.slice(1); chip('project',hit ? hit : `New project: ${out.project}`,raw); text = text.slice(0,at)+' '+text.slice(at+1+raw.length); } } }
  while (take(new RegExp('\\s@([\\p{L}\\d_-]+)'+END,'iu'),m => (out.tags.push(m[1]),['tag','@'+m[1]])));
  take(R('!(high|hi|h|3|medium|med|m|2|low|lo|l|1)'),m => { const c = m[1].toLowerCase(); out.pri = /^(h|3)/.test(c) ? 3 : /^(m|2)/.test(c) ? 2 : 1; return ['pri',['','Low','Medium','High'][out.pri]+' priority']; });
  take(R('~(\\d{1,2})'),m => { out.est = +m[1]; return out.est ? ['est',`${out.est} session${out.est>1?'s':''}`] : null; });
  // repeats
  take(R('(?:every\\s?day|daily)'),() => (out.rep = 'day',['rep','Every day'])) ||
  take(R('(?:every\\s(?:weekday|workday)|weekdays)'),() => (out.rep = 'workday',['rep','Every weekday'])) ||
  take(R('(?:every\\s+(sun|mon|tues?|wed(?:nes)?|thu(?:rs)?|fri|sat(?:ur)?)(?:day)?s?)'),m => { out.rep = 'week'; out.due = m[1].slice(0,3).toLowerCase() === DAYS[new Date().getDay()].slice(0,3) ? now : weekday(m[1]); return ['rep','Every '+DAYS.find(d => d.startsWith(m[1].slice(0,3).toLowerCase())).replace(/^./,c => c.toUpperCase())]; }) ||
  take(R('(?:every\\s+week|weekly)'),() => (out.rep = 'week',['rep','Every week'])) ||
  take(R('(?:every\\s+month|monthly)'),() => (out.rep = 'month',['rep','Every month']));
  // time
  take(R('(?:at\\s+)?(\\d{1,2})(?::([0-5]\\d))?\\s?(am|pm)'),m => { let h = +m[1]; if (h < 1 || h > 12) return null; h = h%12+(m[3].toLowerCase()==='pm'?12:0); out.time = String(h).padStart(2,'0')+':'+(m[2]||'00'); return ['time',Fmt.time(out.time)]; }) ||
  take(R('(?:at\\s+)?([01]?\\d|2[0-3]):([0-5]\\d)'),m => { out.time = m[1].padStart(2,'0')+':'+m[2]; return ['time',Fmt.time(out.time)]; });
  // date
  const due = v => v ? (out.due = v,['due',Fmt.day(v)]) : null, ON = '(?:(?:on|by|due)\\s+)?', MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*';
  if (!out.due) take(R(ON+'(today|tod|tonight)'),() => due(now)) || take(R(ON+'(tomorrow|tmrw?|tmr)'),() => due(Dates.add(now,1))) ||
  take(R('in\\s+(\\d{1,3})\\s+(day|week|month)s?'),m => { let d = now; if (m[2].toLowerCase()==='month') for (let i=0;i<Math.min(+m[1],60);i++) d = Dates.month(d); else d = Dates.add(now,+m[1]*(m[2].toLowerCase()==='week'?7:1)); return due(d); }) ||
  take(R('next\\s+week'),() => due(Dates.add(now,((8-new Date().getDay())%7)||7))) || take(R('next\\s+month'),() => due(Dates.month(now))) ||
  take(R(ON+'(\\d{4})-(\\d\\d)-(\\d\\d)'),m => due(date(+m[3],+m[2]-1,m[1]))) ||
  take(R(ON+'(\\d{1,2})(?:st|nd|rd|th)?\\s+'+MON+'(?:\\s+(\\d{4}))?'),m => due(date(+m[1],MONTHS.indexOf(m[2].toLowerCase()),m[3]))) ||
  take(R(ON+MON+'\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?'),m => due(date(+m[2],MONTHS.indexOf(m[1].toLowerCase()),m[3]))) ||
  take(R(ON+'(\\d{1,2})/(\\d{1,2})(?:/(\\d{2,4}))?'),m => due(date(+m[1],+m[2]-1,m[3]))) ||
  take(R('(?:(?:on|by|due|next|this)\\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)'),m => due(weekday(m[1]))) ||
  take(R('(?:on|by|due|next|this)\\s+(sun|mon|tue|wed|thu|fri|sat)'),m => due(weekday(m[1]))) ||
  take(/\s(mon|tue|wed|thu|fri)\s*$/i,m => due(weekday(m[1])));  // short names only at the end, so 'Call Sun Pharma' stays whole
  if (out.time && !out.due) { const d = new Date(), t = d.getHours()*60+d.getMinutes(), [h,m] = out.time.split(':').map(Number); out.due = h*60+m > t ? now : Dates.add(now,1); chip('due',Fmt.day(out.due),''); }
  if (out.rep && !out.due) { out.due = out.rep==='workday' && [0,6].includes(new Date().getDay()) ? Dates.next('workday',now) : now; }
  out.name = text.replace(/\s+/g,' ').trim(); return out;
}
const Fmt = {
  day:s => { const n = Dates.gap(Dates.today(),s), d = Dates.of(s); return n === 0 ? 'Today' : n === 1 ? 'Tomorrow' : n === -1 ? 'Yesterday' : n > 1 && n < 7 ? d.toLocaleDateString('en-GB',{weekday:'long'}) : d.toLocaleDateString('en-GB',{weekday:n>0&&n<60?'short':undefined,day:'numeric',month:'short',year:d.getFullYear()!==new Date().getFullYear()?'numeric':undefined}); },
  time:s => { const [h,m] = s.split(':').map(Number); return `${h%12||12}${m?':'+String(m).padStart(2,'0'):''} ${h<12?'am':'pm'}`; },
  mins:n => { n = Math.round(n); return n < 60 ? `${n} min` : `${Math.floor(n/60)} h${n%60?` ${n%60} min`:''}`; },
  clock:ms => { const s = Math.max(0,Math.ceil(ms/1000)); return `${String(Math.floor(s/60)).padStart(2,'0')}:${String(s%60).padStart(2,'0')}`; }
};
if (typeof module !== 'undefined') module.exports = {parseTask,Dates,Fmt};
