/* Tempo's database is the person's own Google Sheet. This file is the only one that talks to it.

   Two ways in, same behaviour:
     - inside Claude: the person's Google Sheets and Google Drive connectors
     - on a normal website: Google sign-in, limited to files Tempo itself creates (site-config.json holds the client id)
   Nothing about any particular sheet is in the code. A new sheet is built from sheet-template.json.

   Changes show at once, wait in an outbox kept in this browser, and are written by row id, so a retry never duplicates. */
const Store = (() => {
  const TEXT = s => "'" + String(s ?? ''), NUM = s => { const n = parseFloat(String(s ?? '').replace(/,/g,'')); return isFinite(n) ? n : 0; };
  const STATUS = {todo:'To do',doing:'Doing',done:'Done'}, PRIO = {3:'High',2:'Medium',1:'Low'}, REPEAT = {day:'Daily',workday:'Weekdays',week:'Weekly',month:'Monthly'}, PSTATUS = {active:'Active',hold:'On hold',done:'Done'};
  const back = (o,v) => Object.keys(o).find(k => o[k].toLowerCase() === String(v ?? '').trim().toLowerCase());
  const json = s => { try { return JSON.parse(s) || {}; } catch { return {}; } }, day = v => /^\d{4}-\d\d-\d\d$/.test(v||'') ? v : '', clock = v => { const m = /^(\d{1,2}):(\d\d)/.exec(v||''); return m ? m[1].padStart(2,'0')+':'+m[2] : ''; };
  const low = s => String(s ?? '').trim().toLowerCase(), newId = () => Date.now().toString(36)+Math.random().toString(36).slice(2,6);
  const localDay = (t=Date.now()) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`; };
  // Settings tab, in row order from row 3: key, label, default, what it does
  const SETTINGS = [['focus','Focus length',25,'Minutes'],['short','Short break',5,'Minutes'],['long','Long break',15,'Minutes'],['every','Long break after',4,'Focus sessions'],['goal','Daily goal',8,'Focus sessions'],['autoBreak','Start breaks by themselves','Yes','Yes or No'],['autoFocus','Start focus after a break','No','Yes or No'],['chime','Sound at the end','Yes','Yes or No'],['tick','Ticking sound','No','Yes or No'],['party','Celebrations','Yes','Yes or No']];
  const TABLES = ['projects','tasks','focus','miles','rewards'], RKIND = {reward:'Reward',claimed:'Claimed',earned:'Earned',challenge:'Challenge',badge:'Badge'};

  /* Each table: tab, sheetId, last column the app writes, column holding the id, and how a row is written.
     Columns after the last one are formulas the sheet works out itself.
     pn and tn are the project and task names, kept beside their ids so the sheet reads well. */
  const T = {
    projects:{tab:'Projects',gid:1,end:'G',id:'F',row:p => [TEXT(p.name),PSTATUS[p.st]||'Active',p.due||'',p.color||'',TEXT(p.goal),TEXT(p.id),TEXT(JSON.stringify({at:p.at||0,...(p.o!=null?{o:p.o}:{})}))]},
    tasks:{tab:'Tasks',gid:2,end:'O',id:'N',row:t => [TEXT(t.name),STATUS[t.st]||'To do',TEXT(t.pn),t.due||'',t.time||'',PRIO[t.pri]||'',t.est||'',TEXT((t.tags||[]).join(', ')),TEXT(t.notes),t.plan||'',REPEAT[t.rep]||'',t.done||'',t.d||'',TEXT(t.id),TEXT(JSON.stringify({p:t.pid||'',pn:t.pn||'',at:t.at||0,...(t.subs?.length?{s:t.subs}:{}),...(t.o!=null?{o:t.o}:{})}))]},
    focus:{tab:'Focus log',gid:3,end:'K',id:'H',row:f => [f.d,f.time,f.min,TEXT(f.tn),TEXT(f.pn),f.full?'Completed':'Stopped early',TEXT((f.notes||[]).join('; ')),TEXT(f.id),TEXT(f.tid),TEXT(f.pid),TEXT(JSON.stringify({n:f.notes||[],len:f.len}))]},
    miles:{tab:'Milestones',gid:4,end:'F',id:'E',row:m => [TEXT(m.name),TEXT(m.pn),m.due||'',m.done?'Yes':'No',TEXT(m.id),TEXT(JSON.stringify({p:m.pid||'',pn:m.pn||''}))]},
    rewards:{tab:'Rewards',gid:6,end:'F',id:'E',row:r => [TEXT(r.name),r.beats||0,RKIND[r.kind]||'Reward',r.d||'',TEXT(r.id),TEXT(JSON.stringify({...(r.k?{k:r.k}:{}),...(r.n?{n:r.n}:{}),...(r.at?{at:r.at}:{})}))]}
  };

  /* ---------- the two connections ---------- */
  const fail = (code,message) => Object.assign(Error(message||code),{code});
  function viaClaude(mcp) {
    const call = async (server,tool,args) => { const r = await mcp.callTool(server,tool,args); let p = r.payload; if (typeof p === 'string') p = json(p); return p?.content && !p.values ? p.content : p; };
    const S = (tool,args) => call('Google Sheets',tool,args);
    return {kind:'claude',
      get:async (id,range) => (await S('get_values',{spreadsheetId:id,range}))?.values || [],
      set:(id,range,values) => S('update_values',{spreadsheetId:id,range,values}),
      batch:(id,requests) => S('update_spreadsheet',{spreadsheetId:id,requests}),
      tabs:async id => ((await S('get_spreadsheet',{spreadsheetId:id,fields:['sheets.properties']}))?.sheets || []).map(s => s.properties),
      create:async title => (await call('Google Drive','create_file',{title,contentMimeType:'application/vnd.google-apps.spreadsheet'}))?.id};
  }
  function viaGoogle(clientId) {
    let token = null, until = 0, client;
    const lib = () => window.google?.accounts?.oauth2 ? Promise.resolve() : new Promise((ok,no) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.onload = ok; s.onerror = () => no(fail('offline')); document.head.append(s); });
    const api = async (url,opt={}) => {
      if (!token || Date.now() > until) throw fail('needs_reauth');
      let r; try { r = await fetch(url,{...opt,headers:{Authorization:'Bearer '+token,...(opt.body?{'Content-Type':'application/json'}:{})}}); } catch { throw fail('offline'); }
      if (r.ok) return r.status === 204 ? {} : r.json(); if (r.status === 401) { token = null; throw fail('needs_reauth'); }
      const m = (await r.json().catch(() => null))?.error?.message || ''; throw fail(r.status === 404 || r.status === 403 && !/rate|quota/i.test(m) ? 'gone' : r.status === 429 || r.status >= 500 || r.status === 403 ? 'server_unavailable' : 'tool_error',m);
    };
    const base = 'https://sheets.googleapis.com/v4/spreadsheets', R = encodeURIComponent;
    return {kind:'google',
      get signedIn() { return !!token && Date.now() < until; }, prepare:lib,
      async signIn() { await lib(); return new Promise((ok,no) => { client = google.accounts.oauth2.initTokenClient({client_id:clientId,scope:'https://www.googleapis.com/auth/drive.file',callback:r => { if (r.error) return no(fail('consent_required')); token = r.access_token; until = Date.now() + (r.expires_in-60)*1000; ok(); },error_callback:() => no(fail('consent_required'))}); client.requestAccessToken(); }); },
      find:async () => (await api('https://www.googleapis.com/drive/v3/files?pageSize=5&orderBy=createdTime&fields=files(id)&q='+R("appProperties has { key='tempo' and value='1' } and trashed=false"))).files?.[0]?.id || null,
      get:async (id,range) => (await api(`${base}/${R(id)}/values/${R(range)}`)).values || [],
      set:(id,range,values) => api(`${base}/${R(id)}/values/${R(range)}?valueInputOption=USER_ENTERED`,{method:'PUT',body:JSON.stringify({values})}),
      batch:(id,requests) => api(`${base}/${R(id)}:batchUpdate`,{method:'POST',body:JSON.stringify({requests})}),
      tabs:async id => (await api(`${base}/${R(id)}?fields=sheets.properties`)).sheets.map(s => s.properties),
      create:async title => (await api('https://www.googleapis.com/drive/v3/files?fields=id',{method:'POST',body:JSON.stringify({name:title,mimeType:'application/vnd.google-apps.spreadsheet',appProperties:{tempo:'1'}})})).id};
  }

  /* ---------- state ---------- */
  // phase: boot, unavailable, signin, welcome, setup, loading, ready, error
  const st = {phase:'boot',error:null,progress:0,step:'',cached:false,saving:false,pending:0,saveError:null,loadedAt:0,id:null,kind:null};
  let io = null, ptr = null, timerDoc = null, hooks = {}, out = null, timer = 0, tries = 0, flushing = false, loading = false;
  const tell = p => { Object.assign(st,p); st.pending = out ? Object.values(out).reduce((n,t) => n + Object.keys(t).length,0) : 0; hooks.status?.(st); };
  const ls = {get:k => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },set:(k,v) => { try { localStorage.setItem(k,JSON.stringify(v)); return true; } catch { return false; } },del:k => { try { localStorage.removeItem(k); } catch {} }};
  const emptyOut = () => ({projects:{},tasks:{},focus:{},miles:{},rewards:{},meta:{}}), keepOut = () => ls.set('tempo-out-'+(st.id||'new'),out);
  out = {...emptyOut(),...(ls.get('tempo-out-new')||{})};

  function explain(e) {
    const c = e?.code, m = String(e?.message||'');
    if (navigator.onLine === false || c === 'offline') return {code:'offline',title:'You’re offline',text:'Tempo will carry on when your connection is back.',act:'retry'};
    if (c === 'needs_reauth') return {code:c,title:'Google needs you to sign in again',text:st.kind==='google'?'Your sign-in lasts about an hour.':'Reconnect Google Sheets and Google Drive in Claude’s connector settings, then try again.',act:st.kind==='google'?'signin':'retry'};
    if (['server_not_connected','selection_required','server_not_found'].includes(c)) return {code:c,title:'Google Sheets isn’t connected',text:'Connect Google Sheets and Google Drive in Claude’s connector settings, then try again.',act:'retry'};
    if (['consent_required','not_in_manifest','approval_required','cancelled','not_granted'].includes(c)) return {code:c,title:'Tempo needs your permission',text:'Allow access to Google Sheets and Google Drive when asked. Tempo uses it only for its own sheet.',act:st.kind==='google'?'signin':'retry'};
    if (c === 'blocked_by_policy') return {code:c,title:'Google Sheets isn’t available here',text:'Your connector or its settings don’t allow Tempo to use it.',act:'retry'};
    if (c === 'nottempo') return {code:c,title:'That isn’t a Tempo sheet',text:'Open the sheet to check it, or make a new one.',act:'choose'};
    if (c === 'gone' || /not found|404|deleted|trash|permission|403|does not exist/i.test(m) && !/quota|rate/i.test(m)) return {code:'gone',title:'Your sheet can’t be opened',text:'It may be in the bin, or owned by another Google account. Restore it in Google Drive and try again, or use a different sheet.',act:'choose'};
    if (c === 'server_unavailable' || c === 'rate_limited' || c === 'upstream_error') return {code:'busy',title:'Google Sheets isn’t answering',text:'This is usually short. Try again in a moment.',act:'retry',soon:true};
    return {code:'other',title:'Something went wrong with your sheet',text:'Nothing is lost. Try again in a moment.',act:'retry'};
  }
  const crash = e => { console.warn('Tempo store',e?.code,e?.message); tell({phase:st.cached?'ready':'error',error:explain(e)}); };

  /* ---------- start, connect, set up ---------- */
  async function start(h) {
    hooks = h; tell({});
    if (window.claude?.use) {
      const [mcp,db] = await Promise.all([window.claude.use('mcp').catch(() => null),window.claude.use('db').catch(() => null)]);
      if (!mcp || !db) return tell({phase:'unavailable'});
      io = viaClaude(mcp); st.kind = 'claude'; const doc = db.doc('app/sheet');
      timerDoc = db.doc('app/timer'); ptr = {get:async () => { for (let t=0;;t++) try { return (await doc.get()).data()?.id || null; } catch (e) { if (t || e?.code !== 'unavailable') throw e; await new Promise(r => setTimeout(r,900)); } },set:id => doc.set({id})};
    } else {
      const cfg = await fetch('site-config.json').then(r => r.ok ? r.json() : null).catch(() => null);
      if (!cfg?.googleClientId) return tell({phase:'unavailable'});
      io = viaGoogle(cfg.googleClientId); st.kind = 'google'; ptr = {get:async () => ls.get('tempo-sheet') || (io.signedIn ? io.find() : null),set:async id => ls.set('tempo-sheet',id)};
      io.prepare().catch(() => {}); const known = ls.get('tempo-sheet'); if (known) useCache(known); return tell({phase:st.cached?'ready':'signin',error:st.cached?explain({code:'needs_reauth'}):null});
    }
    open();
  }
  function useCache(id) {
    if (st.id !== id) { const o = ls.get('tempo-out-'+id); out = {...emptyOut(),...(o||{})}; const n = ls.get('tempo-out-new'); if (n) { for (const t in out) Object.assign(out[t],n[t]||{}); ls.del('tempo-out-new'); } st.id = id; keepOut(); }
    const c = ls.get('tempo-cache-'+id); if (c && !st.cached) { hooks.data(overlay(c)); tell({cached:true,phase:'ready'}); }
  }
  async function open() { tell({error:null,phase:st.cached?'ready':'loading',step:'Opening your sheet'}); let id; try { id = await ptr.get(); } catch (e) { return crash(e); } if (!id) return tell({phase:'welcome'}); useCache(id); await load(); }
  async function signIn() { try { await io.signIn(); } catch (e) { return crash(e); } tell({saveError:null}); await open(); schedule(300); }

  async function create() {
    tell({phase:'setup',error:null,progress:.05,step:'Creating a sheet in your Google Drive'});
    try { const tpl = await template(); let id = await ptr.get(); if (!id || st.replace) { id = await io.create(tpl.title); if (!id) throw fail('tool_error','No sheet id came back'); await ptr.set(id); st.replace = false; st.cached = false; } await build(id); useCache(id); await load(); } catch (e) { crash(e); }
  }
  const template = () => fetch('sheet-template.json').then(r => { if (!r.ok) throw fail('offline'); return r.json(); });
  async function build(id) {              // safe to run again after an interruption
    const tpl = await template(); tell({phase:'setup',progress:.25,step:'Copying the Tempo template'});
    if (!(await io.tabs(id)).some(t => t.title === 'Settings')) await io.batch(id,tpl.requests);
    // New sheets start on GMT, which would make the sheet's own idea of today wrong for most people
    const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone; if (timeZone) await io.batch(id,[{updateSpreadsheetProperties:{properties:{timeZone},fields:'timeZone'}}]).catch(() => {});
    let i = 0; for (const v of tpl.values) { tell({progress:.45+.45*i++/tpl.values.length,step:`Setting up ${v.range.split('!')[0].replace(/'/g,'')}`}); await io.set(id,v.range,v.values); }
    tell({progress:.95,step:'Finishing up'}); const now = hooks.settings(); await io.set(id,`Settings!A2:C${SETTINGS.length+2}`,[['Tempo version',tpl.version,'Used by Tempo. Please leave it'],...SETTINGS.map(([k,l,d,w]) => [l,now[k] ?? d,w])]);
  }
  // Adds what newer versions of Tempo need. It only adds tabs and rows, and is safe to run again
  async function upgrade(id,from,now) {
    const tpl = await template(); for (let v=from+1;v<=tpl.version;v++) { const u = tpl.upgrades?.[v]; if (!u) continue; tell({step:'Adding what’s new to your sheet'});
      if (!(await io.tabs(id)).some(t => t.title === u.tab)) await io.batch(id,u.requests);
      if (!(await io.get(id,`${u.tab}!A2:A3`)).length) for (const x of u.values) await io.set(id,x.range,x.values); }
    await io.set(id,`Settings!A3:C${SETTINGS.length+2}`,SETTINGS.map(([k,l,d,w]) => [l,now[k] ?? d,w])); await io.set(id,'Settings!B2',[[tpl.version]]);
  }
  async function useSheet(link) {
    const id = String(link).match(/\/d\/([\w-]{20,})/)?.[1] || String(link).trim().match(/^[\w-]{20,}$/)?.[0]; if (!id) throw fail('badlink');
    tell({phase:'loading',error:null,step:'Checking that sheet'}); try { const v = await io.get(id,'Settings!A1:B2').catch(e => { throw /parse range/i.test(e?.message) ? fail('nottempo') : e; }); if (v[1]?.[0] !== 'Tempo version') throw fail('nottempo'); st.cached = false; await ptr.set(id); st.replace = false; useCache(id); await load(); } catch (e) { crash(e); }
  }
  const choose = () => { st.replace = true; tell({phase:'welcome',error:null}); };

  const keep = () => { st.replace = false; load(); };

  /* ---------- read ---------- */
  const VERSION = 2, DAYS = 130, last = 'B'+(SETTINGS.length+2);
  async function chunk(id,tab,end,a,b) { try { return await io.get(id,`'${tab}'!A${a}:${end}${b}`); } catch (e) { if (e?.code !== 'response_too_large' || b-a < 20) throw e; const m = (a+b)>>1, x = await chunk(id,tab,end,a,m); while (x.length < m-a+1) x.push([]); return x.concat(await chunk(id,tab,end,m+1,b)); } }
  async function readFocus(id) {
    const n = (await io.get(id,"'Focus log'!A2:A")).length, cut = localDay(Date.now()-DAYS*864e5), rows = [];
    for (let hi=n+1; hi>=2; hi-=350) { const lo = Math.max(2,hi-349), part = await chunk(id,'Focus log','K',lo,hi); part.forEach((r,i) => rows.push([lo+i,r])); const ds = part.map(r => r[0]).filter(Boolean).sort(); if (ds.length && ds.at(-1) < cut) break; }
    return rows;
  }
  async function readAll(id,tab,end) { const n = (await io.get(id,`${tab}!A2:A`)).length, jobs = []; for (let a=2;a<n+2;a+=300) jobs.push(chunk(id,tab,end,a,Math.min(n+1,a+299))); const parts = await Promise.all(jobs); parts.forEach((p,i) => { if (i < parts.length-1) while (p.length < 300) p.push([]); }); return parts.flat(); }
  // Rows typed or changed by hand in the sheet are completed and written back, neighbours together
  async function repair(id,name,fixes) { const t = T[name]; fixes.sort((a,b) => a[0]-b[0]); for (let i=0;i<fixes.length;) { let j = i+1; while (j < fixes.length && fixes[j][0] === fixes[j-1][0]+1 && j-i < 150) j++; await io.set(id,`'${t.tab}'!A${fixes[i][0]}:${t.end}${fixes[j-1][0]}`,fixes.slice(i,j).map(x => t.row(x[1]))); i = j; } }
  async function load() {
    if (loading) return; loading = true; const id = st.id; tell({error:null,phase:st.cached?'ready':'loading',step:'Reading your tasks'});
    try {
      const set = await io.get(id,`Settings!A1:${last}`).catch(e => { if (/parse range/i.test(e?.message)) return []; throw e; });
      if (set[1]?.[0] !== 'Tempo version' || !set[1][1]) { if (set.length && set[1]?.[0] && set[1][0] !== 'Tempo version') throw fail('nottempo'); await build(id); loading = false; return load(); }
      const d = {settings:{},projects:{},tasks:{},focus:{},miles:{},rewards:{}};
      SETTINGS.forEach(([k,,def],i) => { const v = set[i+2]?.[1]; d.settings[k] = typeof def === 'number' ? NUM(v) || def : v === 'Yes' || v === 'No' ? v : def; });
      if (NUM(set[1][1]) < VERSION) await upgrade(id,NUM(set[1][1]),d.settings);
      const [projects,tasks,focus,miles,rewards,total] = await Promise.all([readAll(id,'Projects','J'),readAll(id,'Tasks','P'),readFocus(id),readAll(id,'Milestones','F'),readAll(id,'Rewards','F'),io.get(id,'Rewards!G2:G2')]);
      if (id !== st.id) return; const fix = {projects:[],tasks:[],focus:[],miles:[],rewards:[]};
      const free = (table,x) => x && !d[table][x] ? x : newId();           // a copied row keeps its text but gets its own id
      projects.forEach((r,i) => { if (!r[0]) return; const pid = free('projects',r[5]), x = json(r[6]); const p = d.projects[pid] = {id:pid,name:r[0],st:back(PSTATUS,r[1])||'active',due:day(r[2]),color:/^\w+$/.test(r[3]||'')?r[3]:'',goal:r[4]||'',at:x.at||0,...(x.o!=null?{o:x.o}:{}),all:NUM(r[9])}; if (pid !== r[5]) fix.projects.push([i+2,p]); });
      const byName = {}; for (const p of Object.values(d.projects)) byName[low(p.name)] ??= p;
      const made = [];
      // The name in the cell wins if someone changed it there; if only the project was renamed, the id wins
      const project = (cell,x) => { const n = low(cell); if (!n) return null; if (byName[n]) return byName[n]; if (x.p && low(x.pn) === n && d.projects[x.p]) return d.projects[x.p]; const p = {id:newId(),name:String(cell).trim(),st:'active',due:'',color:'',goal:'',at:Date.now(),all:0}; d.projects[p.id] = byName[n] = p; made.push(p); return p; };
      tasks.forEach((r,i) => { if (!r[0]) return; const x = json(r[14]), p = project(r[2],x), tid = free('tasks',r[13]), s = back(STATUS,r[1])||'todo';
        const t = d.tasks[tid] = {id:tid,name:r[0],st:s,pid:p?.id||'',pn:p?.name||'',due:day(r[3]),time:clock(r[4]),pri:+back(PRIO,r[5])||0,est:Math.round(NUM(r[6])),tags:String(r[7]||'').split(',').map(y => y.trim().replace(/^@/,'')).filter(Boolean),notes:r[8]||'',plan:day(r[9]),rep:back(REPEAT,r[10])||'',done:s==='done'?day(r[11])||localDay():'',d:day(r[12])||localDay(),at:x.at||Date.now()+i,subs:Array.isArray(x.s)?x.s:[],...(x.o!=null?{o:x.o}:{}),all:NUM(r[15])};
        if (tid !== r[13] || t.pn !== (r[2]||'') || t.pid !== (x.p||'') || (s==='done') !== !!r[11]) fix.tasks.push([i+2,t]); });
      const taskName = {}; for (const t of Object.values(d.tasks)) taskName[low(t.name)] ??= t;
      const seen = {};
      for (const [row,r] of focus) { if (!day(r[0]) || !NUM(r[2]) || r[7] && seen[r[7]]) continue; const x = json(r[10]), hand = !r[7], t = hand && taskName[low(r[3])], p = hand && (byName[low(r[4])] || d.projects[t?.pid]); const f = {id:r[7]||newId(),d:r[0],time:clock(r[1]),min:NUM(r[2]),tn:r[3]||'',pn:hand?p?.name||r[4]||'':r[4]||'',full:r[5]!=='Stopped early',notes:Array.isArray(x.n)?x.n:r[6]?[r[6]]:[],tid:hand?t?.id||'':r[8]||'',pid:hand?p?.id||'':r[9]||'',len:x.len||NUM(r[2])}; seen[f.id] = 1; d.focus[f.id] = f; if (hand) fix.focus.push([row,f]); }
      miles.forEach((r,i) => { if (!r[0]) return; const x = json(r[5]), p = project(r[1],x), mid = free('miles',r[4]), m = d.miles[mid] = {id:mid,name:r[0],pid:p?.id||'',pn:p?.name||'',due:day(r[2]),done:/^yes$/i.test(r[3]||'')}; if (mid !== r[4] || m.pn !== (r[1]||'') || m.pid !== (x.p||'')) fix.miles.push([i+2,m]); });
      rewards.forEach((r,i) => { if (!r[0]) return; const x = json(r[5]), rid = free('rewards',r[4]), v = d.rewards[rid] = {id:rid,name:r[0],beats:Math.max(0,Math.round(NUM(r[1]))),kind:back(RKIND,r[2])||'reward',d:day(r[3]),...(x.k?{k:String(x.k)}:{}),...(NUM(x.n)?{n:NUM(x.n)}:{}),...(NUM(x.at)?{at:NUM(x.at)}:{})}; if (rid !== r[4]) fix.rewards.push([i+2,v]); });
      d.older = Math.max(0,NUM(total[0]?.[0])-Object.values(d.focus).reduce((n,f) => n+f.min,0));
      // Focus time older than the sessions read here, so totals still cover everything
      for (const [table,key] of [['projects','pid'],['tasks','tid']]) { const near = {}; for (const f of Object.values(d.focus)) near[f[key]] = (near[f[key]]||0)+f.min; for (const o of Object.values(d[table])) { const old = Math.max(0,o.all-(near[o.id]||0)); delete o.all; if (old) o.old = old; } }
      if (made.length) await io.set(id,`Projects!A${projects.length+2}:G${projects.length+1+made.length}`,made.map(T.projects.row));
      for (const t of TABLES) if (fix[t].length) await repair(id,t,fix[t]);
      ls.set('tempo-cache-'+id,d) || ls.del('tempo-cache-'+id); hooks.data(overlay(d)); tell({phase:'ready',cached:true,loadedAt:Date.now(),error:null}); loading = false; schedule(200);
    } catch (e) { crash(e); } finally { loading = false; }
  }
  function overlay(d) { const o = structuredClone(d); for (const t of TABLES) o[t] ??= {}; for (const t of TABLES) for (const k in out[t]) out[t][k] ? o[t][k] = out[t][k] : delete o[t][k]; if (out.meta.settings) o.settings = {...o.settings,...out.meta.settings}; return o; }

  /* ---------- write ---------- */
  function put(table,id,value) { out[table][id] = value === undefined ? null : value === null ? null : structuredClone(value); keepOut(); tell({}); schedule(1200); }
  function schedule(ms) { clearTimeout(timer); if (st.pending && st.id && st.loadedAt) timer = setTimeout(flush,ms); }
  async function flush() {
    clearTimeout(timer); if (flushing || !st.id || !st.pending) return; if (!st.loadedAt) return load(); flushing = true; tell({saving:true,saveError:null}); const id = st.id;
    try {
      for (const name in T) {
        const ops = Object.entries(out[name]); if (!ops.length) continue; const t = T[name], wide = s => `'${t.tab}'!A${s}:${t.end}`;
        const col = c => io.get(id,`'${t.tab}'!${c}2:${c}`), [ids,first] = await Promise.all([col(t.id),t.id === 'A' ? [] : col('A')]);
        const at = {}; ids.forEach((r,i) => { if (r[0]) at[r[0]] = i+2; }); const done = [], add = [], del = [];
        for (const [k,v] of ops) { if (v && at[k]) { await io.set(id,wide(at[k])+at[k],[t.row(v)]); done.push([k,v]); } else if (v) add.push([k,v]); else { if (at[k]) del.push(at[k]-1); else done.push([k,v]); } }
        let next = Math.max(ids.length,first.length)+2;
        for (let i=0;i<add.length;i+=150) { const p = add.slice(i,i+150); await io.set(id,wide(next)+(next+p.length-1),p.map(x => t.row(x[1]))); next += p.length; done.push(...p); }
        if (del.length) { await io.batch(id,del.sort((a,b) => b-a).map(i => ({deleteDimension:{range:{sheetId:t.gid,dimension:'ROWS',startIndex:i,endIndex:i+1}}}))); done.push(...ops.filter(x => !x[1])); }
        for (const [k,v] of done) if (out[name][k] === v) delete out[name][k]; keepOut();
      }
      const m = {...out.meta};
      if (m.settings) await io.set(id,`Settings!B3:${last}`,SETTINGS.map(([k,,d]) => [m.settings[k] ?? d]));
      for (const k in m) if (out.meta[k] === m[k]) delete out.meta[k]; keepOut(); tries = 0; ls.set('tempo-cache-'+id,hooks.snapshot()); tell({saving:false});
      if (st.pending) schedule(600);
    } catch (e) { console.warn('Tempo save',e?.code,e?.message); const x = explain(e); tell({saving:false,saveError:x}); if (x.soon && tries++ < 3) schedule(8000*tries); }
    finally { flushing = false; }
  }
  addEventListener('online',() => { if (st.error || !st.loadedAt) { if (io && st.id && (io.kind==='claude' || io.signedIn)) load(); } else flush(); });
  addEventListener('offline',() => tell({}));
  document.addEventListener('visibilitychange',() => { if (document.hidden) { if (st.pending) flush(); } else if (st.loadedAt && !st.pending && Date.now()-st.loadedAt > 12e4 && (io.kind==='claude' || io.signedIn)) load(); });
  /* ---------- the running timer, shared between this person's devices when inside Claude ---------- */
  const clockStore = {
    async read() { const here = ls.get('tempo-timer'); if (!timerDoc) return here; try { const s = await Promise.race([timerDoc.get(),new Promise((_,no) => setTimeout(() => no(Error('slow')),8000))]), there = s.data()?.t; return !there || (here?.v||0) > there.v ? here : structuredClone(there); } catch { return here; } },
    write(t) { ls.set('tempo-timer',t); clockStore.next = t; if (timerDoc && !clockStore.busy) (async () => { clockStore.busy = true; while (clockStore.next) { const n = clockStore.next; clockStore.next = null; await timerDoc.set({t:n}).catch(() => {}); } clockStore.busy = false; })(); },
    watch(fn) { try { timerDoc?.onSnapshot(s => { const t = s.data()?.t; if (t) fn(structuredClone(t)); },() => {}); } catch {} }
  };
  return {start,open,signIn,create,choose,keep,useSheet,put,flush,SETTINGS,newId,localDay,clock:clockStore,peek:() => ls.get('tempo-timer'),retry:() => st.phase==='setup'||st.phase==='boot'||!st.id?open():st.error?load():flush(),st,get url() { return st.id && /^[\w-]+$/.test(st.id) ? `https://docs.google.com/spreadsheets/d/${st.id}/edit` : ''; }};
})();
