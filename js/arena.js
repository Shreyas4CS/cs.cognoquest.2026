'use strict';
/* Cogno AI-Vision Mission · ARENA: league missions on a map
   =====================================================================
   Admin   · Arena      design a mission as a map: points (A, B, C…) joined by lines.
                        A line can be a path, an autonomous zone (speed), a bridge (name,
                        speed limit), a maze (manual or gesture control), a manual zone or
                        "move the block from C to F". Time limit, points, hit penalty,
                        and an Active switch (a code for an inactive mission does not start).
           · Teams      team name + Gmail (+ team code). Signing in with that Gmail shows the name.
           · Live       every team, online or not. "Assign random mission" picks an active
                        mission and makes a 4-digit code. Click a team: the map with its car,
                        its speed and the rule of the zone it is in.
           · Leaderboard best score of every team, live.
   Team    · Mission page: sign in with Google → type the 4-digit code → the map →
             START QR (the same for every mission) → checkpoint QRs (CQ2|CP|name=B) →
             END QR → how many hits → score → leaderboard.
   Data lives in Cloud (Firebase, or a local demo mode). */

const ARENA_START = 'CQ2|ARENA|START', ARENA_END = 'CQ2|ARENA|END';
const ET = {
  path:  {t:'Path',            sh:'Path',      c:'#8E98B8', ic:'i-pin',     d:'Normal road: the team drives with the keyboard.'},
  manual:{t:'Manual zone',     sh:'Manual',    c:'#1E9BFF', ic:'i-key',     d:'The team must drive by hand here (no autonomous help).'},
  auto:  {t:'Autonomous zone', sh:'Auto',      c:'#7C5CFF', ic:'i-robot',   d:'Keyboard off: the vehicle drives itself at this speed.', speed:true},
  bridge:{t:'Bridge',          sh:'Bridge',    c:'#F5821F', ic:'i-gauge',   d:'A bridge with a speed limit.', speed:true},
  maze:  {t:'Maze',            sh:'Maze',      c:'#10C08A', ic:'i-compass', d:'A maze: choose how teams drive it (manual, gesture or autonomous).', control:true},
  push:  {t:'Move block',      sh:'Move block', c:'#FF4F87', ic:'i-push',   d:'Push a block from one point to another, e.g. C to F. Choose how teams drive it.', push:true, control:true},
};
/* how the team drives a maze / move-block line */
const CTL = {manual:{t:'Manual', l:'⌨ manual', ic:'i-key', d:'keyboard'}, gesture:{t:'Gesture', l:'✋ gesture', ic:'i-hand', d:'your hand drives'}, auto:{t:'Autonomous', l:'🤖 auto', ic:'i-robot', d:'the vehicle drives itself'}};
const NK = {start:{t:'Start', c:'#10C08A'}, cp:{t:'Checkpoint', c:'#1E9BFF'}, end:{t:'End', c:'#141B34'}};
const ARENA_DEF = () => ({name:'', active:false, limit:300, finishPts:100, cpPts:20, hitPts:5, nodes:[], edges:[]});
const aid = p => p + Date.now().toString(36).slice(-4) + Math.random().toString(36).slice(2, 5);
const nextLetter = nodes => { for (let i = 0; i < 400; i++){ const n = i < 26 ? String.fromCharCode(65 + i) : String.fromCharCode(65 + Math.floor(i/26) - 1) + String.fromCharCode(65 + i % 26); if (!nodes.some(x => x.name === n)) return n; } return 'P'; };
const online = p => p && Date.now() - (p.at || 0) < 40000;
/* a team's picture: its uploaded photo, else its first letter on its colour */
const TEAM_COLORS = ['#7C5CFF', '#FF4F87', '#F5821F', '#10C08A', '#1E9BFF', '#FFBE2E', '#141B34', '#E0457B'];
const teamAv = (t, i = 0, cls = '', dot) => `<span class="tav ${cls}" style="--c:${esc(t?.color || colorFor(i))}">${t?.avatar ? `<img src="${esc(t.avatar)}" alt="">` : esc(String(t?.name || '?').slice(0, 1).toUpperCase())}${dot === undefined ? '' : `<i class="${dot ? 'on' : ''}"></i>`}</span>`;
/* a photo made small (square JPEG data URL, ~5 KB) so it fits in the database */
const smallPhoto = (file, px = 128) => new Promise((ok, bad) => {
  const img = new Image(); img.onload = () => { const c = document.createElement('canvas'); c.width = c.height = px; const s = Math.min(img.width, img.height);
    c.getContext('2d').drawImage(img, (img.width - s)/2, (img.height - s)/2, s, s, 0, 0, px, px); URL.revokeObjectURL(img.src); ok(c.toDataURL('image/jpeg', .8)); };
  img.onerror = () => bad(new Error('That file is not a picture')); img.src = URL.createObjectURL(file);
});
/* teams written in js/firebase-config.js (CQ_TEAMS) */
const cfgTeams = () => (window.CQ_TEAMS || []).map(t => typeof t === 'string' ? {email:t} : t).filter(t => t && t.email).map(t => ({id:String(t.email).trim().toLowerCase(), email:String(t.email).trim().toLowerCase(), name:t.name || t.email, code:t.code || '', cfg:true}));
/* the speed limit of a line: bridges always have one; any other line (not Auto) only if the admin set one */
const edgeLim = e => { if (!e || e.type === 'auto' || (ET[e.type]?.control && e.control === 'auto')) return null; const T = ET[e.type] || ET.path; return T.speed ? (+e.speed || 30) : (+e.lim || null); };
/* the small chip on a line: its icon + only the key number; the full text shows on hover and in the side panel */
const edgeShort = e => { const T = ET[e.type] || ET.path, l = edgeLim(e), c = T.control ? e.control || 'manual' : '';
  return [c ? {manual:'⌨', gesture:'✋', auto:(+e.aspd || 35) + '%'}[c] : '', T.speed ? (+e.speed || 30) + '%' : l ? '≤' + l + '%' : ''].filter(Boolean).join(' '); };
const edgeLabel = e => { const T = ET[e.type] || ET.path; return [T.sh, T.speed && e.speed ? e.speed + '%' : (!T.speed && edgeLim(e) ? '≤ ' + edgeLim(e) + '%' : ''), T.control ? (CTL[e.control] || CTL.manual).l + (e.control === 'auto' ? ' ' + (+e.aspd || 35) + '%' : '') : '', T.push ? `${e.from || '?'} → ${e.to || '?'}` : ''].filter(Boolean).join(' · '); };
const edgeRule = e => { const T = ET[e.type] || ET.path, L = !T.speed && edgeLim(e) ? ` · speed limit ${edgeLim(e)}%` : ''; return (T.speed ? `${T.t}: ${e.type === 'auto' ? 'the vehicle drives itself at' : 'speed limit'} ${e.speed || 30}%` : T.push ? `Move the block from ${e.from || '?'} to ${e.to || '?'} · ${(CTL[e.control] || CTL.manual).t.toLowerCase()} (${(CTL[e.control] || CTL.manual).d}${e.control === 'auto' ? ' at ' + (+e.aspd || 35) + '%' : ''})` : T.control ? `Maze: ${(CTL[e.control] || CTL.manual).t.toLowerCase()} control (${(CTL[e.control] || CTL.manual).d}${e.control === 'auto' ? ' at ' + (+e.aspd || 35) + '%' : ''})` : `${T.t}: ${T.d}`) + L; };

/* ---------- the map (SVG) ---------- */
/* inside the point: the name if it is short, else its initials (Hospital → H, City Central → CC) */
const short = n => { n = String(n || '?').trim(); return n.length <= 2 ? n : n.split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase(); };
/* the tag under the point: START / END / the full name */
const tagOf = n => { const nm = String(n.name || ''), full = nm.length > 2 && !['start', 'end'].includes(nm.toLowerCase()) ? nm : '', k = n.kind === 'start' ? 'START' : n.kind === 'end' ? 'END' : '';
  const t = [k, full].filter(Boolean).join(' · '); if (!t) return ''; const w = t.length*6.6 + 18;
  return `<g class="tag" transform="translate(0 48)"><rect x="${-w/2}" y="-11" width="${w}" height="22" rx="11"/><text y="4">${esc(t)}</text></g>`; };
function arenaMap(m, o = {}){
  const N = Object.fromEntries((m.nodes || []).map(n => [n.id, n])), vis = new Set(o.visited || []);
  let s = `<svg class="amap ${o.cls || ''}" viewBox="0 0 1000 560" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Mission map">
    <defs><pattern id="agrid${o.k || ''}" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M40 0H0V40" fill="none" stroke="rgba(124,92,255,.09)" stroke-width="1.2"/></pattern>
      <radialGradient id="aglow${o.k || ''}"><stop offset="0" stop-color="#FF4F87" stop-opacity=".55"/><stop offset="1" stop-color="#FF4F87" stop-opacity="0"/></radialGradient></defs>
    <rect class="abg" width="1000" height="560" rx="26" fill="url(#agrid${o.k || ''})"/><rect class="abgv" width="1000" height="560" rx="26"/>`;
  const L = (a, b, c) => `<line class="${c}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`;
  for (const e of m.edges || []){                                 // roads first: the dark casing under every road
    const a = N[e.a], b = N[e.b]; if (a && b) s += L(a, b, 'acase');
  }
  for (const e of m.edges || []){
    const a = N[e.a], b = N[e.b]; if (!a || !b) continue;
    const T = ET[e.type] || ET.path, mx = (a.x + b.x)/2, my = (a.y + b.y)/2, lab = edgeShort(e), w = lab ? Math.min(160, [...lab].length*7 + 34) : 24, done = vis.has(e.a) && vis.has(e.b);
    const ang = Math.atan2(b.y - a.y, b.x - a.x)*180/Math.PI, len = Math.hypot(b.x - a.x, b.y - a.y), ax = a.x + (b.x - a.x)*.78, ay = a.y + (b.y - a.y)*.78;
    s += `<g class="aedge t-${e.type || 'path'} ${o.sel === e.id ? 'sel' : ''} ${o.cur === e.id ? 'cur' : ''} ${done ? 'done' : ''}" data-edge="${e.id}" style="--c:${T.c}">
      ${L(a, b, 'hit')}${L(a, b, 'base')}${L(a, b, 'road')}${L(a, b, 'flow')}
      ${len > 150 ? `<path class="arr" d="M-7 -7 L5 0 L-7 7" transform="translate(${ax} ${ay}) rotate(${ang})"/>` : ''}
      ${o.labels === false ? '' : `<g class="chipg" transform="translate(${mx} ${my})"><title>${esc(edgeLabel(e))}</title><rect class="chip" x="${-w/2}" y="-12" width="${w}" height="24" rx="12"/><use href="#${T.ic}" class="cico" x="${-w/2 + 6}" y="-6" width="12" height="12"/>${lab ? `<text x="7" y="4">${esc(lab)}</text>` : ''}</g>`}</g>`;
  }
  if (o.ghost) s += `<line id="aGhost" class="ghost" x1="${o.ghost.x}" y1="${o.ghost.y}" x2="${o.ghost.x}" y2="${o.ghost.y}"/>`;
  for (const n of m.nodes || []){
    const K = NK[n.kind] || NK.cp;
    s += `<g class="anode k-${n.kind || 'cp'} ${o.sel === n.id || o.link === n.id ? 'sel' : ''} ${vis.has(n.id) ? 'done' : ''} ${o.at === n.id ? 'at' : ''}" data-node="${n.id}" transform="translate(${n.x} ${n.y})" style="--c:${K.c}">
      <circle class="ring" r="34"/><circle class="dot" r="24"/><text class="nm" y="6">${esc(short(n.name))}</text>
      ${tagOf(n)}</g>`;
  }
  if (o.car){ const c = o.car;
    s += `<g class="acar" style="transform:translate(${c.x}px,${c.y}px)"><circle r="46" fill="url(#aglow${o.k || ''})" class="pulse"/><g style="transform:rotate(${c.ang || 0}deg)"><rect x="-22" y="-14" width="44" height="28" rx="9" class="body"/><rect x="-16" y="-19" width="10" height="6" rx="2" class="wh"/><rect x="6" y="-19" width="10" height="6" rx="2" class="wh"/><rect x="-16" y="13" width="10" height="6" rx="2" class="wh"/><rect x="6" y="13" width="10" height="6" rx="2" class="wh"/><path d="M10 -8 L20 0 L10 8 Z" class="nose"/></g>${c.name ? (() => { const nm = String(c.name).slice(0, 22), w = nm.length*7.2 + 20; return `<g class="cname" transform="translate(0 -44)"><rect x="${-w/2}" y="-12" width="${w}" height="24" rx="12"/><text y="4">${esc(nm)}</text></g>`; })() : ''}</g>`; }
  return s + '</svg>';
}
/* where the car is: last point reached, part of the way to the next */
function carPos(m, st){
  const N = Object.fromEntries((m.nodes || []).map(n => [n.id, n]));
  const a = N[st?.node] || (m.nodes || []).find(n => n.kind === 'start') || m.nodes?.[0]; if (!a) return null;
  const b = N[st?.next], f = b ? clamp(+st.prog || 0, 0, .95) : 0;
  return {x:a.x + (b ? (b.x - a.x)*f : 0), y:a.y + (b ? (b.y - a.y)*f : 0), ang:b ? Math.atan2(b.y - a.y, b.x - a.x)*180/Math.PI : 0};
}
/* the next part of the route from a point (not yet driven) */
function nextEdge(m, nodeId, visited){
  const v = new Set(visited), list = (m.edges || []).filter(e => (e.a === nodeId && !v.has(e.b)) || (e.b === nodeId && !v.has(e.a)));
  const N = Object.fromEntries((m.nodes || []).map(n => [n.id, n])), other = e => N[e.a === nodeId ? e.b : e.a];
  list.sort((x, y) => (other(x)?.kind === 'end') - (other(y)?.kind === 'end'));   // the END last when there is a choice
  const e = list[0]; return e ? {e, to:e.a === nodeId ? e.b : e.a} : null;
}
const arenaQRs = m => [{k:'start', t:'START', s:'Every mission', d:ARENA_START}, ...(m.nodes || []).filter(n => n.kind === 'cp').map(n => ({k:'', t:n.name, s:'Checkpoint', d:`CQ2|CP|name=${clean(n.name)}`})), {k:'end', t:'END', s:'Every mission', d:ARENA_END}];
function scoreOf(m, r){
  const cps = (m.nodes || []).filter(n => n.kind === 'cp'), got = cps.filter(n => (r.visited || []).includes(n.id)).length;
  const cpPts = got*(+m.cpPts || 0), fin = r.finished ? +m.finishPts || 0 : 0, tb = r.finished ? Math.floor(Math.max(0, r.remaining || 0)/10) : 0, hit = (+r.hits || 0)*(+r.hitPts || 0);
  return {got, of:cps.length, cpPts, fin, tb, hit, total:Math.max(0, cpPts + fin + tb - hit)};
}

/* =====================================================================
   ADMIN
   ===================================================================== */
const ArenaAdmin = {
  missions:[], teams:[], asg:[], pres:[], results:[], stops:[], ed:null, edIdx:null, tool:'select', sel:null, link:null, drag:null, liveSel:null, tab:'',
  start(){                                                       // live data for the admin pages
    if (this.started) return; this.started = true;
    Cloud.init(); Cloud.onUser(() => this.watchAll());
  },
  watchAll(){                                                    // again after a sign-in: Firestore checks who reads
    this.stops.forEach(f => f());
    this.stops = [
      Cloud.watch('arenaMissions', r => { this.missions = r.sort((a, b) => (a.at || 0) - (b.at || 0)); this.refresh(); }),
      Cloud.watch('teams', r => { this.teams = [...r, ...cfgTeams().filter(c => !r.some(x => x.id === c.id))].sort((a, b) => String(a.name).localeCompare(b.name)); this.refresh(); }),
      Cloud.watch('assignments', r => { this.asg = r; this.refresh(); }),
      Cloud.watch('presence', r => { this.pres = r; this.refresh(); }),
      Cloud.watch('results', r => { this.results = r; this.refresh(); }),
    ];
    this.refresh();
    clearInterval(this.liveT); this.liveT = setInterval(() => { if (View.cur === 'admin' && this.tab === 'live') this.renderLive(); }, 5000);
  },
  show(t){ this.tab = t; this.start(); if (t === 'arena') this.ed ? this.renderEditor() : this.renderMissions(); if (t === 'teams') this.renderTeams(); if (t === 'live') this.renderLive(); if (t === 'board') this.renderBoard(); },
  refresh(){ if (View.cur !== 'admin') return; const t = this.tab; if (t === 'arena' && !this.ed) this.renderMissions(); if (t === 'teams') this.renderTeams(); if (t === 'live') this.renderLive(); if (t === 'board') this.renderBoard(); },
  modePill(){ return Cloud.mode === 'firebase' ? `<span class="cpill ok"${Cloud.user ? ` title="${esc(Cloud.user.email)}"` : ''}><i></i>Firebase live${Cloud.user ? ' · ' + esc(Cloud.user.email) : ''}</span>` : `<span class="cpill"><i></i>Local demo · add Firebase in js/firebase-config.js</span>`; },

  /* ---------- Arena missions ---------- */
  renderMissions(){
    const el = $('#aArena'); if (!el) return;
    el.innerHTML = `<div class="phead"><div><span class="k">Arena</span><h1>Arena missions</h1><p>Draw each mission as a map: points joined by lines. Click a line to make it an autonomous zone, a bridge, a maze… Teams get a 4-digit code in <b>Live</b>.</p></div><div class="row">${this.modePill()}<button class="btn btn--grad" data-anew>${icon('i-plus')}New mission</button></div></div>
      <div class="amgrid">${this.missions.map((m, i) => { const z = (m.edges || []).filter(e => e.type && e.type !== 'path').length;
        return `<div class="amcard ${m.active ? 'on' : ''}" style="animation-delay:${i*45}ms"><div class="ammap">${arenaMap(m, {k:'l' + i, labels:false, cls:'mini'})}</div>
          <div class="ambody"><div class="amtop"><b>${esc(m.name || 'Untitled')}</b><button class="toggle ${m.active ? 'on' : ''}" data-aact="${m.id}" role="switch" aria-checked="${m.active ? 'true' : 'false'}" title="Active: codes for this mission work"></button></div>
          <div class="amchips"><span>${icon('i-clock')}${fmtT(m.limit || 0)}</span><span>${icon('i-pin')}${(m.nodes || []).length} points</span><span>${icon('i-rules')}${z} zone${z === 1 ? '' : 's'}</span><span>${icon('i-trophy')}${m.finishPts || 0} + ${m.cpPts || 0}/cp</span><span>${icon('i-eye')}${+m.showSecs > 0 ? `map ${m.showSecs} s` : 'map always'}</span></div>
          <small class="hint">${m.active ? '<b class="okc">Active</b> · codes start the mission' : 'Not active · a code shows “wait for the organiser”'}</small>
          <div class="row amacts"><button class="btn btn--sm btn--dark" data-aed="${m.id}">${icon('i-edit')}Edit map</button><button class="btn btn--sm" data-apr="${m.id}">${icon('i-print')}QR cards</button><button class="ibtn" data-adup="${m.id}" title="Duplicate">${icon('i-copy')}</button><button class="ibtn danger" data-adel="${m.id}" title="Delete">${icon('i-trash')}</button></div></div></div>`; }).join('')}
        <button class="newm" data-anew><span>${icon('i-plus')}New mission</span></button></div>`;
  },
  edit(id){
    const m = this.missions.find(x => x.id === id);
    this.ed = m ? JSON.parse(JSON.stringify(m)) : {...ARENA_DEF(), id:null, name:'', nodes:[], edges:[]};
    this.ed.nodes ||= []; this.ed.edges ||= [];
    this.sel = null; this.chain = null; this.undoS = []; this.snapOn = LS.get('ar.snap', true);
    this.tool = this.ed.nodes.length ? 'select' : 'draw'; this.renderEditor(); window.scrollTo(0, 0);
  },
  renderEditor(){
    const el = $('#aArena'), e = this.ed;
    el.innerHTML = `<div class="phead"><div><span class="k">Arena · map editor</span><h1>${e.id ? 'Edit ' + esc(e.name || 'mission') : 'New mission'}</h1></div><div class="row"><button class="btn" data-acancel>Cancel</button><button class="btn btn--dark" data-asave>${icon('i-check')}Save mission</button></div></div>
      <div class="aed"><div class="panel aedc">
        <div class="asteps"><span><b>1</b>Draw the route: click to drop points, they join up by themselves</span><span><b>2</b>Click a line: bridge, maze, autonomous…</span><span><b>3</b>Fill in time &amp; points, then Save</span></div>
        <div class="aedt">
          <div class="seg3 atools" id="aTools">${[['draw', 'i-edit', 'Draw route'], ['select', 'i-hand', 'Move & edit']].map(([k, ic, t]) => `<button data-atool="${k}" class="${this.tool === k ? 'on' : ''}">${icon(ic)}${t}</button>`).join('')}</div>
          <button class="btn btn--sm btn--grad" data-afinish hidden>${icon('i-flag')}Finish route</button>
          <div class="grow"></div>
          <button class="ibtn" data-aundo title="Undo (Ctrl+Z)">${icon('i-rot')}</button>
          <label class="asnap" title="Points jump to the grid so lines stay neat"><input type="checkbox" data-asnap ${this.snapOn ? 'checked' : ''}><span>Snap to grid</span></label>
          <select class="inp asel" data-atpl title="Start from a ready-made route"><option value="">Start from…</option><option value="line">Straight line</option><option value="zig">Zig-zag</option><option value="u">U-turn</option><option value="demo">Sample with zones</option></select>
          <button class="ibtn danger" data-aclear title="Clear the map">${icon('i-trash')}</button>
        </div>
        <div class="ahint" id="aHint"></div>
        <div class="aedsvg" id="aSvg"></div>
        <div class="alegend">${Object.entries(ET).map(([k, T]) => `<span style="--c:${T.c}"><i></i>${T.t}</span>`).join('')}</div>
      </div><div class="panel aedp" id="aProps"></div></div>`;
    this.drawEd(); this.renderProps();
  },
  drawEd(){
    const e = this.ed, N = Object.fromEntries(e.nodes.map(n => [n.id, n])), ch = this.chain && N[this.chain];
    let q = '';
    if (this.sel?.kind === 'edge'){ const g = e.edges.find(x => x.id === this.sel.id), a = g && N[g.a], b = g && N[g.b];
      if (a && b) q = `<div class="aqm ${(a.y + b.y)/2 < 190 ? 'below' : ''}" style="left:${clamp((a.x + b.x)/20, 22, 78)}%;top:${(a.y + b.y)/11.2}%"><small>${esc(a.name)} → ${esc(b.name)} is a…</small><div>${Object.entries(ET).map(([k, T]) => `<button data-aet="${k}" class="${(g.type || 'path') === k ? 'on' : ''}" style="--c:${T.c}" title="${T.d}">${icon(T.ic)}<span>${T.sh}</span></button>`).join('')}<button data-asplit title="Add a point in the middle">${icon('i-plus')}<span>Point</span></button><button data-adelsel class="del" title="Delete this line">${icon('i-trash')}</button></div></div>`; }
    if (this.sel?.kind === 'node' && N[this.sel.id]){ const n = N[this.sel.id];
      q = `<div class="aqm node ${n.y < 190 ? 'below' : ''}" style="left:${clamp(n.x/10, 18, 82)}%;top:${n.y/5.6}%"><input class="inp aqn" data-aqn value="${esc(n.name)}" maxlength="24" placeholder="Point name" aria-label="Point name" title="Type a name, then press Enter"><small>is the…</small><div>${Object.entries(NK).map(([k, K]) => `<button data-akind="${k}" class="${n.kind === k ? 'on' : ''}" style="--c:${K.c}">${K.t}</button>`).join('')}<button data-adelsel class="del" title="Delete this point">${icon('i-trash')}</button></div></div>`; }
    $('#aSvg').innerHTML = arenaMap(e, {k:'e', sel:this.sel?.id, link:ch ? ch.id : null, ghost:this.tool === 'draw' && ch ? ch : null, cls:'edit t-' + this.tool}) + q;
    const H = $('#aHint'), F = $('[data-afinish]');
    if (F) F.hidden = !ch;
    H.innerHTML = this.tool === 'draw'
      ? (!e.nodes.length ? `${icon('i-pin')}<span>Click on the map where the vehicle <b>starts</b>.</span>`
        : ch ? `${icon('i-edit')}<span>Click to add the next point: it joins <b>${esc(ch.name)}</b> by itself. Click an old point to join it. Done? Click <b>${esc(ch.name)}</b> again, press <kbd>Esc</kbd> or <b>Finish route</b>.</span>`
        : `${icon('i-link')}<span>Click a point to carry on drawing from it (a branch), or click a line to set it up.</span>`)
      : `${icon('i-hand')}<span>Drag points to move them. Click a <b>line</b> to make it a bridge, maze… Double-click a line to add a point in the middle.</span>`;
  },
  snap(p){ return this.snapOn ? {x:clamp(Math.round(p.x/20)*20, 40, 960), y:clamp(Math.round(p.y/20)*20, 40, 520)} : p; },
  hist(){ this.undoS.push(JSON.stringify({n:this.ed.nodes, e:this.ed.edges})); if (this.undoS.length > 80) this.undoS.shift(); },
  undo(){
    const s = this.undoS.pop(); if (!s){ toast('Nothing to undo'); return; }
    const o = JSON.parse(s); this.ed.nodes = o.n; this.ed.edges = o.e; this.chain = null; this.sel = null; this.drawEd(); this.renderProps();
  },
  addNode(p){ const n = {id:aid('n'), name:nextLetter(this.ed.nodes), kind:this.ed.nodes.length ? 'cp' : 'start', x:p.x, y:p.y}; this.ed.nodes.push(n); return n; },
  join(a, b, type = 'path'){ if (!a || !b || a === b || this.ed.edges.some(e => (e.a === a && e.b === b) || (e.a === b && e.b === a))) return null; const e = {id:aid('e'), a, b, type}; this.ed.edges.push(e); return e; },
  finishRoute(){
    const e = this.ed, n = e.nodes.find(x => x.id === this.chain); this.chain = null;
    if (n && n.kind === 'cp' && !e.nodes.some(x => x.kind === 'end')){ n.kind = 'end'; toast(`${n.name} is the END. Now click a line to make it a bridge, maze…`, 'ok'); }
    this.tool = 'select'; $$('#aTools button').forEach(b => b.classList.toggle('on', b.dataset.atool === 'select')); this.drawEd(); this.renderProps();
  },
  split(eid){
    const e = this.ed, g = e.edges.find(x => x.id === eid); if (!g) return;
    const a = e.nodes.find(n => n.id === g.a), b = e.nodes.find(n => n.id === g.b); this.hist();
    const m = this.addNode(this.snap({x:(a.x + b.x)/2, y:(a.y + b.y)/2})); m.kind = 'cp';
    const g2 = {...JSON.parse(JSON.stringify(g)), id:aid('e'), a:m.id}; g.b = m.id; e.edges.push(g2);
    this.select('node', m.id); toast(`Point ${m.name} added`, 'ok');
  },
  template(k){
    const P = {line:[[100, 280], [366, 280], [633, 280], [900, 280]], zig:[[100, 460], [300, 120], [500, 460], [700, 120], [900, 460]], u:[[140, 480], [140, 120], [500, 120], [860, 120], [860, 480]], demo:[[100, 460], [300, 120], [500, 460], [700, 120], [900, 460]]}[k];
    if (!P) return; this.hist(); this.ed.nodes = []; this.ed.edges = [];
    const ns = P.map(([x, y]) => this.addNode({x, y})); ns[ns.length - 1].kind = 'end';
    ns.slice(1).forEach((n, i) => this.join(ns[i].id, n.id));
    if (k === 'demo'){ const E = this.ed.edges; Object.assign(E[1], {type:'bridge', name:'Bridge', speed:30}); Object.assign(E[2], {type:'maze', name:'Maze', control:'gesture'}); Object.assign(E[3], {type:'auto', speed:35}); }
    this.chain = null; this.sel = null; this.tool = 'select'; this.renderEditor();
  },
  renderProps(){
    const P = $('#aProps'), e = this.ed, s = this.sel;
    if (s?.kind === 'node'){ const n = e.nodes.find(x => x.id === s.id); if (!n){ this.sel = null; return this.renderProps(); }
      P.innerHTML = `<div class="ph"><h2>${icon('i-pin')}Point ${esc(n.name)}</h2><div class="r"><button class="ibtn" data-adesel title="Close">${icon('i-x')}</button></div></div><div class="pb">
        <label class="field">Name<input class="inp" data-af="name" value="${esc(n.name)}" maxlength="24" placeholder="e.g. C or School"></label>
        <div class="field">What is it<div class="seg3" style="margin-top:.35rem">${Object.entries(NK).map(([k, K]) => `<button data-akind="${k}" class="${n.kind === k ? 'on' : ''}">${K.t}</button>`).join('')}</div></div>
        <p class="hint">${n.kind === 'cp' ? `Put the checkpoint QR <b>CQ2|CP|name=${esc(n.name)}</b> here. Teams scan it when they reach this point.` : n.kind === 'start' ? 'The START QR is the same for every mission. Put it here.' : 'The END QR is the same for every mission. Put it here.'}</p>
        ${window.qrcode ? `<div class="aqr">${qrSvg(n.kind === 'start' ? ARENA_START : n.kind === 'end' ? ARENA_END : `CQ2|CP|name=${clean(n.name)}`)}</div>` : ''}
        <button class="btn btn--danger btn--sm" data-adelsel>${icon('i-trash')}Delete point</button></div>`;
      return; }
    if (s?.kind === 'edge'){ const g = e.edges.find(x => x.id === s.id); if (!g){ this.sel = null; return this.renderProps(); }
      const N = Object.fromEntries(e.nodes.map(n => [n.id, n])), T = ET[g.type] || ET.path;
      P.innerHTML = `<div class="ph"><h2>${icon('i-link')}Line ${esc(N[g.a]?.name || '?')} → ${esc(N[g.b]?.name || '?')}</h2><div class="r"><button class="ibtn" data-adesel title="Close">${icon('i-x')}</button></div></div><div class="pb">
        <div class="field">This part of the route is…</div>
        <div class="etypes">${Object.entries(ET).map(([k, X]) => `<button data-aet="${k}" class="${(g.type || 'path') === k ? 'on' : ''}" style="--c:${X.c}">${icon(X.ic)}<b>${X.t}</b><small>${X.d}</small></button>`).join('')}</div>
        ${!T.speed && !(T.control && g.control === 'auto') ? `<label class="asnap alim"><input type="checkbox" data-alim ${g.lim ? 'checked' : ''}><span>Speed limit on this line</span></label>${g.lim ? `<label class="field">Speed limit <output class="mono" id="aSpOut">${g.lim}%</output><input type="range" data-af="lim" min="10" max="100" step="5" value="${g.lim}"></label>` : ''}` : ''}
        ${T.speed ? `<label class="field">${g.type === 'auto' ? 'Vehicle speed' : 'Speed limit'} <output class="mono" id="aSpOut">${g.speed || 30}%</output><input type="range" data-af="speed" min="10" max="100" step="5" value="${g.speed || 30}"></label>` : ''}
        ${T.control ? `<div class="field">How teams drive ${g.type === 'push' ? 'the block' : 'the maze'}<div class="seg3" style="margin-top:.35rem">${Object.entries(CTL).map(([k, C]) => `<button data-actl="${k}" class="${(g.control || 'manual') === k ? 'on' : ''}">${icon(C.ic)}${C.t}</button>`).join('')}</div></div>${g.control === 'auto' ? `<label class="field">Vehicle speed <output class="mono" id="aSpOut">${+g.aspd || 35}%</output><input type="range" data-af="aspd" min="10" max="100" step="5" value="${+g.aspd || 35}"></label>` : ''}` : ''}
        ${T.push ? `<div class="fgrid"><label class="field">Block from<input class="inp" data-af="from" value="${esc(g.from || '')}" maxlength="20" placeholder="e.g. C" list="aNodes"></label><label class="field">to<input class="inp" data-af="to" value="${esc(g.to || '')}" maxlength="20" placeholder="e.g. F" list="aNodes"></label></div><datalist id="aNodes">${e.nodes.map(n => `<option value="${esc(n.name)}">`).join('')}</datalist>` : ''}
        <label class="field">Note for teams (optional)<input class="inp" data-af="note" value="${esc(g.note || '')}" maxlength="80" placeholder="e.g. Go slowly, the bridge is narrow"></label>
        <div class="arule" style="--c:${T.c}">${icon(T.ic)}<span>${esc(edgeRule(g))}</span></div>
        <button class="btn btn--danger btn--sm" data-adelsel>${icon('i-trash')}Delete line</button></div>`;
      $$('#aProps input[type=range]').forEach(setRange); return; }
    const cps = e.nodes.filter(n => n.kind === 'cp').length;
    P.innerHTML = `<div class="ph"><h2>${icon('i-gear')}Mission</h2></div><div class="pb">
      <label class="field">Mission name<input class="inp" data-am="name" value="${esc(e.name)}" maxlength="40" placeholder="e.g. Bridge & maze rescue"></label>
      <div class="fgrid">
        <label class="field">Time limit (seconds)<input class="inp" type="number" data-am="limit" min="30" value="${e.limit}"></label>
        <label class="field">Points for finishing<input class="inp" type="number" data-am="finishPts" min="0" value="${e.finishPts}"></label>
        <label class="field">Points per checkpoint<input class="inp" type="number" data-am="cpPts" min="0" value="${e.cpPts}"></label>
        <label class="field">Points lost per hit<input class="inp" type="number" data-am="hitPts" min="0" value="${e.hitPts}"></label>
        <label class="field">Map visible to teams (seconds)<input class="inp" type="number" data-am="showSecs" min="0" value="${e.showSecs || 0}" placeholder="0 = always"></label>
      </div>
      <p class="hint">${+e.showSecs > 0 ? `Teams see the map for <b>${e.showSecs} s</b> after typing the code, then it hides: they must remember the route. It shows again at the end.` : 'Map visible to teams: <b>always</b>. Type a number of seconds to hide it after that time.'}</p>
      <div class="tgrow" style="margin-top:.6rem"><span><b>Active</b><small>Only active missions start when a team types its code.</small></span><button class="toggle ${e.active ? 'on' : ''}" data-amact role="switch"></button></div>
      <div class="asum"><span>${icon('i-pin')}${e.nodes.length} points · ${cps} checkpoint${cps === 1 ? '' : 's'}</span><span>${icon('i-link')}${e.edges.length} lines</span></div>
      <p class="hint">Score = checkpoints × points + finishing points + 1 per 10 s left − hits × points per hit.</p>
      <div class="ph" style="padding:0;margin-top:.8rem"><h2 style="font-size:1rem">${icon('i-qr')}QR cards</h2><div class="r"><button class="btn btn--sm" data-aprint>${icon('i-print')}Print</button></div></div>
      <div class="qgrid aqgrid">${window.qrcode ? arenaQRs(e).map(c => `<div class="qcard ${c.k}">${qrSvg(c.d)}<small>${esc(c.s)}</small><b>${esc(c.t)}</b></div>`).join('') : ''}</div></div>`;
  },
  pt(ev){ const svg = $('#aSvg svg'), p = svg.createSVGPoint(); p.x = ev.clientX; p.y = ev.clientY; const q = p.matrixTransform(svg.getScreenCTM().inverse()); return {x:Math.round(clamp(q.x, 40, 960)), y:Math.round(clamp(q.y, 40, 520))}; },
  select(kind, id){ this.sel = id ? {kind, id} : null; this.drawEd(); this.renderProps(); },
  delSel(){
    const e = this.ed, s = this.sel; if (!s) return;
    if (s.kind === 'node' && this.chain === s.id) this.chain = null;
    if (s.kind === 'node'){ e.nodes = e.nodes.filter(n => n.id !== s.id); e.edges = e.edges.filter(g => g.a !== s.id && g.b !== s.id); }
    else e.edges = e.edges.filter(g => g.id !== s.id);
    this.select(null);
  },
  async save(){
    const e = this.ed; e.name = clean(e.name).slice(0, 40);
    if (!e.name){ toast('Give the mission a name', 'warn'); return; }
    if (e.nodes.length && !e.nodes.some(n => n.kind === 'start')) e.nodes[0].kind = 'start';
    if (e.nodes.length > 1 && !e.nodes.some(n => n.kind === 'end')){ const l = [...e.nodes].reverse().find(n => n.kind !== 'start'); l.kind = 'end'; toast(`${l.name} was made the END point`); }
    if (!e.nodes.some(n => n.kind === 'start') || !e.nodes.some(n => n.kind === 'end')){ toast('The map needs a Start point and an End point', 'warn'); return; }
    if (!e.edges.length){ toast('Draw the route: click on the map to drop points', 'warn'); return; }
    const id = e.id || aid('m'); e.id = id; e.at = e.at || Date.now(); e.updated = Date.now();
    try { await Cloud.set('arenaMissions', id, e, false); toast(`Mission “${e.name}” saved`, 'ok'); this.ed = null; this.renderMissions(); }
    catch (err){ toast('Could not save: ' + err.message, 'bad'); }
  },
  print(m){
    $('#printArea').innerHTML = arenaQRs(m).map(c => `<div class="pc"><img src="${CQ_LOGO}" alt="CognoSpace"><div>${qrSvg(c.d)}</div><h2>${esc(c.t)}</h2><p>${esc(c.s)}${c.k ? '' : ' · ' + esc(m.name)} · ${APP}</p></div>`).join('');
    setTimeout(() => window.print(), 200);
  },

  /* ---------- Teams ---------- */
  renderTeams(){
    const el = $('#aTeams'); if (!el) return;
    const P = Object.fromEntries(this.pres.map(p => [p.id, p]));
    el.innerHTML = `<div class="phead"><div><span class="k">Admin</span><h1>Teams</h1><p>${window.CQ_ONLY_LISTED === false ? 'Add each team with the Gmail it signs in with. When that Gmail signs in, the team sees its name.' : `${Gate.domain() ? `Everyone with an <b>@${esc(Gate.domain())}</b> mail can sign in. Other mails` : 'Only mails'} written in <b>js/firebase-config.js</b> (CQ_TEAMS, CQ_ADMINS) can sign in. Teams added here show up in Live, but ${Gate.domain() ? 'other mails' : 'they'} can only sign in once they are in CQ_TEAMS too.`}</p></div><div class="row">${this.modePill()}<span class="tag violet">${this.teams.length} teams</span></div></div>
      <div class="panel"><div class="pb" style="padding-top:1.1rem"><div class="tform"><input class="inp" id="tName" maxlength="30" placeholder="Team name, e.g. Robo Rangers"><input class="inp" id="tMail" type="email" maxlength="80" placeholder="Gmail, e.g. rangers@gmail.com"><input class="inp mono" id="tCode" maxlength="8" placeholder="Team code (auto)"><button class="btn btn--brand" id="tAdd">${icon('i-plus')}Add team</button></div></div></div>
      <div class="tgrid">${this.teams.length ? this.teams.map((t, i) => { const on = online(P[t.id]);
        return `<div class="tcard" style="animation-delay:${i*35}ms">${teamAv(t, i, '', on)}
          <div class="grow"><b>${esc(t.name)}</b>${t.school || t.members ? `<small class="tmeta">${esc([t.school, t.members].filter(Boolean).join(' · '))}</small>` : ''}<small>${esc(t.id)}${t.updatedBy === 'team' ? ' · <em class="okc">edited by the team</em>' : ''}</small></div><span class="tcode mono" title="Team code">${esc(t.code || '—')}</span>
          ${t.cfg ? `<span class="tag" title="Listed in js/firebase-config.js (CQ_TEAMS)">config</span>` : `<button class="ibtn" data-ted="${esc(t.id)}" title="Rename">${icon('i-edit')}</button><button class="ibtn danger" data-tdel="${esc(t.id)}" title="Delete">${icon('i-trash')}</button>`}</div>`; }).join('')
        : '<div class="gempty">No teams yet. Add the first one above.</div>'}</div>`;
  },
  async addTeam(){
    const name = clean($('#tName').value).slice(0, 30), mail = $('#tMail').value.trim().toLowerCase(), code = clean($('#tCode').value).toUpperCase().slice(0, 8) || ('T' + Math.floor(1000 + Math.random()*9000));
    if (!name){ toast('Type the team name', 'warn'); return; }
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(mail)){ toast('Type the Gmail address the team signs in with', 'warn'); return; }
    if (this.teams.some(t => t.id === mail)){ toast('That Gmail already has a team', 'warn'); return; }
    await Cloud.set('teams', mail, {name, email:mail, code, at:Date.now()}, false); toast(`Team ${name} added`, 'ok');
  },

  /* ---------- Live ---------- */
  teamAsg(email){ return this.asg.filter(a => a.team === email).sort((a, b) => (b.at || 0) - (a.at || 0))[0] || null; },
  async assign(email){
    const act = this.missions.filter(m => m.active);
    if (!act.length){ toast('No active mission. Switch one on in Arena missions.', 'warn'); return; }
    const t = this.teams.find(x => x.id === email), m = act[Math.floor(Math.random()*act.length)];
    let code; for (let i = 0; i < 60; i++){ code = String(Math.floor(1000 + Math.random()*9000)); if (!this.asg.some(a => a.id === code)) break; }
    await Cloud.set('assignments', code, {code, team:email, teamName:t?.name || email, missionId:m.id, missionName:m.name, status:'assigned', at:Date.now()}, false);
    toast(`${t?.name || email}: code ${code} · ${m.name}`, 'ok'); this.liveSel = email; this.renderLive();
  },
  renderLive(){
    const el = $('#aLive'); if (!el || View.cur !== 'admin') return;
    const P = Object.fromEntries(this.pres.map(p => [p.id, p])), M = Object.fromEntries(this.missions.map(m => [m.id, m]));
    const st = a => !a ? ['', 'No mission'] : a.status === 'running' ? ['run', 'Running'] : a.status === 'done' ? ['done', 'Finished'] : a.status === 'ready' ? ['ready', 'Code entered'] : ['as', 'Code given'];
    const cards = this.teams.map((t, i) => { const a = this.teamAsg(t.id), [c, s] = st(a), on = online(P[t.id]);
      return `<div class="lcard ${this.liveSel === t.id ? 'sel' : ''}" data-lsel="${esc(t.id)}" style="animation-delay:${i*30}ms"><div class="lc1">${teamAv(t, i, 'sm', on)}<div class="grow" title="${esc(t.id)}"><b>${esc(t.name)}</b><small>${on ? 'online' : 'offline'}${t.name !== t.id ? ' · ' + esc(t.id) : ''}</small></div><span class="lst ${c}">${s}</span></div>
        ${a && a.status !== 'done' ? `<div class="lc2"><span class="lcode mono">${esc(a.code)}</span><div class="grow"><small>Mission</small><b>${esc(a.missionName || '')}</b></div>${a.status === 'running' ? `<span class="lspd">${icon('i-gauge')}${Math.round(a.speed || 0)}%</span>` : ''}</div>` : a?.status === 'done' ? `<div class="lc2"><span class="lcode done mono">${a.score ?? '—'}</span><div class="grow"><small>Score · ${esc(a.missionName || '')}</small><b>${a.finished ? 'Reached the END' : 'Did not finish'}</b></div></div>` : ''}
        <div class="row lc3"><button class="btn btn--sm ${a && a.status !== 'done' ? '' : 'btn--grad'}" data-lasg="${esc(t.id)}">${icon('i-dice')}${a && a.status !== 'done' ? 'New random mission' : 'Assign random mission'}</button>${a && a.status !== 'done' ? `<button class="ibtn danger" data-lcancel="${esc(a.id)}" title="Cancel this code">${icon('i-x')}</button>` : ''}</div></div>`; }).join('');
    const t = this.teams.find(x => x.id === this.liveSel), a = t && this.teamAsg(t.id), m = a && M[a.missionId];
    let det = `<div class="ldempty">${icon('i-target')}<b>Click a team</b><p class="hint">Its map, its car, its speed and the zone it is in show here, live.</p></div>`;
    if (t && !a) det = `<div class="ldempty">${icon('i-dice')}<b>${esc(t.name)} has no mission yet</b><p class="hint">Press <b>Assign random mission</b>: a random active mission and a 4-digit code.</p></div>`;
    else if (t && a && !m) det = `<div class="ldempty">${icon('i-warn')}<b>The mission was deleted</b></div>`;
    else if (t && a && m){
      const car = carPos(m, a), N = Object.fromEntries(m.nodes.map(n => [n.id, n])), ce = (m.edges || []).find(e => (e.a === a.node && e.b === a.next) || (e.b === a.node && e.a === a.next));
      const T = ce ? ET[ce.type] || ET.path : null, lim = ce ? edgeLim(ce) : null, spd = Math.round(a.speed || 0), over = lim && ce.type !== 'auto' && spd > lim;
      const left = a.status === 'running' ? (m.limit - (Date.now() - (a.startedAt || Date.now()))/1000) : a.remaining;
      const sc = a.status === 'done' ? null : scoreOf(m, {visited:a.visited || [], finished:false});
      det = `<div class="ldhead"><div class="ldteam">${teamAv(t, this.teams.indexOf(t), '', online(P[t.id]))}<div style="min-width:0"><h2 title="${esc(t.id)}">${esc(t.name)}</h2><small class="hint">Mission <b>${esc(m.name)}</b> · code <b class="mono">${esc(a.code)}</b></small></div></div><div class="row" style="gap:.5rem"><span class="lst ${a.status === 'running' ? 'run' : a.status === 'done' ? 'done' : 'as'}">${a.status === 'running' ? 'Running' : a.status === 'done' ? 'Finished' : a.status === 'ready' ? 'Code entered · waiting for START' : 'Code given'}</span>${this.teams.length > 1 ? `<button class="ibtn lfs-only" data-lnext="-1" title="Previous team">${icon('i-chev')}</button><button class="ibtn lfs-only" data-lnext="1" title="Next team">${icon('i-chev')}</button>` : ''}<button class="ibtn" data-lfull title="${document.fullscreenElement ? 'Exit full screen (Esc)' : 'Full screen'}">${icon(document.fullscreenElement ? 'i-x' : 'i-full')}</button></div></div>
        <div class="ldmap">${arenaMap(m, {k:'live', visited:a.visited || [], cur:ce?.id, at:a.node, car:car && (a.status === 'running' || a.status === 'done' || a.status === 'ready') ? {...car, name:t.name} : null})}</div>
        <div class="lstats">
          <div class="lsb ${over ? 'bad' : ''}"><small>Speed now</small><b>${spd}<i>%</i></b><div class="lbar"><i style="width:${clamp(spd, 0, 100)}%"></i>${lim ? `<em style="left:${lim}%"></em>` : ''}</div></div>
          <div class="lsb"><small>Time ${a.status === 'done' ? 'left at the end' : 'left'}</small><b class="mono">${left != null ? fmtT(left) : fmtT(m.limit)}</b></div>
          <div class="lsb"><small>Checkpoints</small><b>${(a.visited || []).filter(id => N[id]?.kind === 'cp').length}<i>/ ${m.nodes.filter(n => n.kind === 'cp').length}</i></b></div>
          <div class="lsb"><small>${a.status === 'done' ? 'Score' : 'Points so far'}</small><b>${a.status === 'done' ? a.score ?? 0 : sc.total}</b></div>
        </div>
        ${ce ? `<div class="arule big" style="--c:${T.c}">${icon(T.ic)}<span><b>Now: ${esc(N[a.node]?.name || '?')} → ${esc(N[a.next]?.name || '?')}</b>${esc(edgeRule(ce))}${over ? ` · <b class="badc">too fast: ${spd}% (limit ${lim}%)</b>` : lim ? ` · now ${spd}%` : ''}</span></div>` : ''}
        ${a.status === 'done' ? `<div class="ldone">${icon('i-trophy')}<span><b>${a.finished ? 'Reached the END' : 'Did not finish'}</b> · ${a.hits || 0} hit${a.hits === 1 ? '' : 's'} × ${a.hitPts || 0} = −${(a.hits || 0)*(a.hitPts || 0)} points</span></div>` : ''}
        <div class="lroute">${(m.edges || []).map(e => { const X = ET[e.type] || ET.path, done = (a.visited || []).includes(e.a) && (a.visited || []).includes(e.b); return `<span class="${done ? 'done' : ''} ${ce?.id === e.id ? 'cur' : ''}" style="--c:${X.c}">${icon(X.ic)}${esc(N[e.a]?.name || '?')}→${esc(N[e.b]?.name || '?')} · ${esc(edgeLabel(e))}</span>`; }).join('')}</div>`;
    }
    const html = `<div class="phead"><div><span class="k">Admin</span><h1>Live</h1><p>Every team. Give a team a random active mission and its 4-digit code; click a team to follow its car on the map.</p></div><div class="row">${this.modePill()}<span class="tag brand">${this.teams.filter(t => online(P[t.id])).length} online</span></div></div>
      <div class="lgrid"><div class="llist">${cards || `<div class="gempty">No teams yet. Add them in <b>Teams</b>.</div>`}</div><div class="panel ldet">${det}</div></div>`;
    if (el.dataset.h !== html){ el.dataset.h = html; el.innerHTML = html; }
  },

  /* ---------- Leaderboard ---------- */
  renderBoard(){
    const el = $('#aBoard'); if (!el) return;
    const best = {}; for (const r of this.results){ const k = r.team || r.teamName; if (!best[k] || r.score > best[k].score || (r.score === best[k].score && r.time < best[k].time)) best[k] = r; }
    const TM = Object.fromEntries(this.teams.map(t => [t.id, t]));
    for (const k in best){ const t = TM[best[k].team]; if (t) best[k] = {...best[k], teamName:t.name, _t:t}; }
    const rows = Object.values(best).sort((a, b) => b.score - a.score || a.time - b.time), top = rows.slice(0, 3);
    const pod = [top[1], top[0], top[2]].map((r, i) => r ? `<div class="pod p${[2, 1, 3][i]}"><span class="pav" style="--c:${['#FFBE2E', '#9AA3BF', '#F5821F'][[2, 1, 3][i] - 1]}">${r._t?.avatar ? `<img src="${esc(r._t.avatar)}" alt="">` : esc(String(r.teamName || '?').slice(0, 1).toUpperCase())}</span><b>${esc(r.teamName)}</b><span class="psc">${r.score}</span><div class="pbar"><i>${[2, 1, 3][i]}</i></div></div>` : '<div class="pod empty"></div>').join('');
    el.innerHTML = `<div class="phead"><div><span class="k">Admin</span><h1>Leaderboard</h1><p>Best score of every team. It changes by itself when a team finishes.</p></div><div class="row">${this.modePill()}<button class="btn" data-bcsv>${icon('i-down')}CSV</button><button class="btn btn--danger" data-bclear>${icon('i-trash')}Clear</button></div></div>
      ${rows.length ? `<div class="podium">${pod}</div>` : ''}
      <div class="panel"><div class="pb" style="overflow:auto"><table class="rtable ltable"><thead><tr><th>#</th><th>Team</th><th>Mission</th><th>Score</th><th>Checkpoints</th><th>Hits</th><th>Time</th><th>When</th></tr></thead><tbody>
      ${rows.length ? rows.map((r, i) => `<tr style="animation-delay:${i*30}ms"><td><span class="rank ${i < 3 ? 'r' + (i + 1) : ''}">${i + 1}</span></td><td><b>${esc(r.teamName)}</b><small class="hint"> ${esc(r.team || '')}</small></td><td>${esc(r.missionName || '')}</td><td class="sc">${r.score}</td><td>${r.got ?? 0}/${r.of ?? 0}</td><td>${r.hits || 0} <small class="hint">(−${(r.hits || 0)*(r.hitPts || 0)})</small></td><td class="mono">${fmtT(r.time || 0)}${r.finished ? '' : ' <small class="hint">DNF</small>'}</td><td><small class="hint">${new Date(r.at).toLocaleString([], {dateStyle:'medium', timeStyle:'short'})}</small></td></tr>`).join('')
        : '<tr><td colspan="8" style="text-align:center;padding:2rem" class="hint">No results yet. They appear here as soon as a team finishes.</td></tr>'}</tbody></table></div></div>`;
    this.boardRows = rows;
  },

  /* ---------- events (once) ---------- */
  init(){
    $('#admApp').addEventListener('click', ev => { if (ev.target.closest('[data-cin]')) Cloud.signIn(); else if (ev.target.closest('[data-cout]')) Cloud.signOut(); });
    const A = $('#aArena');
    A.addEventListener('click', async ev => {
      const g = s => ev.target.closest(s);
      if (g('[data-anew]')) this.edit(null);
      else if (g('[data-aed]')) this.edit(g('[data-aed]').dataset.aed);
      else if (g('[data-apr]')) this.print(this.missions.find(m => m.id === g('[data-apr]').dataset.apr));
      else if (g('[data-adup]')){ const m = JSON.parse(JSON.stringify(this.missions.find(x => x.id === g('[data-adup]').dataset.adup))); const id = aid('m'); await Cloud.set('arenaMissions', id, {...m, id, name:m.name + ' (copy)', active:false, at:Date.now()}, false); }
      else if (g('[data-adel]')){ const m = this.missions.find(x => x.id === g('[data-adel]').dataset.adel); if (await modal({title:`Delete “${m.name}”?`, text:'Codes already given for it stop working.', ok:'Delete', danger:true})) await Cloud.del('arenaMissions', m.id); }
      else if (g('[data-aact]')){ const m = this.missions.find(x => x.id === g('[data-aact]').dataset.aact); await Cloud.set('arenaMissions', m.id, {active:!m.active}); toast(`${m.name}: ${!m.active ? 'active' : 'not active'}`, 'ok'); }
      else if (g('[data-acancel]')){ this.ed = null; this.renderMissions(); }
      else if (g('[data-asave]')) this.save();
      else if (g('[data-atool]')){ this.tool = g('[data-atool]').dataset.atool; this.chain = null; $$('#aTools button').forEach(b => b.classList.toggle('on', b.dataset.atool === this.tool)); this.drawEd(); }
      else if (g('[data-afinish]')) this.finishRoute();
      else if (g('[data-aundo]')) this.undo();
      else if (g('[data-asplit]')) this.split(this.sel?.id);
      else if (g('[data-aclear]')){ if (this.ed.nodes.length && await modal({title:'Clear the map?', text:'All points and lines go. You can undo it.', ok:'Clear', danger:true})){ this.hist(); this.ed.nodes = []; this.ed.edges = []; this.chain = null; this.sel = null; this.tool = 'draw'; this.renderEditor(); } }
      else if (g('[data-adesel]')) this.select(null);
      else if (g('[data-adelsel]')){ this.hist(); this.delSel(); }
      else if (g('[data-akind]')){ this.hist(); const n = this.ed.nodes.find(x => x.id === this.sel.id), k = g('[data-akind]').dataset.akind; if (k !== 'cp') this.ed.nodes.forEach(x => { if (x.kind === k) x.kind = 'cp'; }); n.kind = k; this.drawEd(); this.renderProps(); }
      else if (g('[data-aet]')){ this.hist(); const e = this.ed.edges.find(x => x.id === this.sel.id); e.type = g('[data-aet]').dataset.aet; if (ET[e.type].speed && !e.speed) e.speed = e.type === 'auto' ? 35 : 30; if (ET[e.type].control && !e.control) e.control = 'manual'; this.drawEd(); this.renderProps(); }
      else if (g('[data-actl]')){ const e = this.ed.edges.find(x => x.id === this.sel.id); e.control = g('[data-actl]').dataset.actl; this.drawEd(); this.renderProps(); }
      else if (g('[data-amact]')){ this.ed.active = !this.ed.active; g('[data-amact]').classList.toggle('on', this.ed.active); }
      else if (g('[data-aprint]')) this.print(this.ed);
    });
    A.addEventListener('input', ev => {
      const t = ev.target;
      if (t.dataset.am){ this.ed[t.dataset.am] = t.type === 'number' ? Math.max(0, +t.value || 0) : t.value; if (t.dataset.am === 'name') return; return; }
      if (!t.dataset.af || !this.sel) return;
      const o = this.sel.kind === 'node' ? this.ed.nodes.find(x => x.id === this.sel.id) : this.ed.edges.find(x => x.id === this.sel.id);
      o[t.dataset.af] = t.type === 'range' ? +t.value : t.value;
      if (t.type === 'range'){ setRange(t); $('#aSpOut').textContent = t.value + '%'; }
      this.drawEd();
      const r = $('#aProps .arule span'); if (r && this.sel.kind === 'edge') r.textContent = edgeRule(o);
    });
    A.addEventListener('change', ev => {
      const t = ev.target;
      if (t.dataset.af === 'name' && this.sel?.kind === 'node') this.renderProps();
      if (t.matches('[data-aqn]') && this.sel?.kind === 'node'){ const n = this.ed.nodes.find(x => x.id === this.sel.id), v = clean(t.value).slice(0, 24); if (n && v && v !== n.name){ this.hist(); n.name = v; this.drawEd(); this.renderProps(); } }
      if (t.matches('[data-alim]') && this.sel?.kind === 'edge'){ const e = this.ed.edges.find(x => x.id === this.sel.id); this.hist(); if (t.checked) e.lim = 30; else delete e.lim; this.drawEd(); this.renderProps(); }
      if (t.matches('[data-asnap]')){ this.snapOn = t.checked; LS.set('ar.snap', this.snapOn); }
      if (t.matches('[data-atpl]') && t.value){ const k = t.value; t.value = ''; if (!this.ed.nodes.length || confirm('Replace the map with this route? (Undo brings it back)')) this.template(k); }
    });
    /* the map: add points, join them, drag them, pick lines */
    A.addEventListener('pointerdown', ev => {
      const svg = ev.target.closest('#aSvg svg'); if (!svg || !this.ed || ev.button > 0) return;
      const nd = ev.target.closest('[data-node]'), eg = ev.target.closest('[data-edge]'), p = this.snap(this.pt(ev));
      if (this.tool === 'draw'){
        this.sel = null;
        if (nd){ const id = nd.dataset.node;
          if (this.chain === id){ this.finishRoute(); return; }
          if (this.chain){ this.hist(); this.join(this.chain, id); }
          this.chain = id; this.drawEd(); this.renderProps(); return; }
        if (eg && !this.chain){ this.select('edge', eg.dataset.edge); return; }
        this.hist(); const n = this.addNode(p); if (this.chain) this.join(this.chain, n.id);
        this.chain = n.id; this.drawEd(); this.renderProps(); return;
      }
      if (nd){ const id = nd.dataset.node, n = this.ed.nodes.find(x => x.id === id); this.drag = {id, dx:n.x - p.x, dy:n.y - p.y, moved:false}; try { svg.setPointerCapture(ev.pointerId); } catch {} if (this.sel?.id !== id) this.select('node', id); return; }
      if (eg){ this.select('edge', eg.dataset.edge); return; }
      this.select(null);
    });
    A.addEventListener('pointermove', ev => {
      if (!this.ed || !$('#aSvg svg')) return;
      if (this.drag){ const p = this.pt(ev), n = this.ed.nodes.find(x => x.id === this.drag.id); if (!this.drag.moved){ this.hist(); this.drag.moved = true; }
        const q = this.snap({x:p.x + this.drag.dx, y:p.y + this.drag.dy}); n.x = clamp(q.x, 40, 960); n.y = clamp(q.y, 40, 520); this.drawEd(); return; }
      const gl = $('#aGhost'); if (gl && ev.target.closest('#aSvg')){ const p = this.snap(this.pt(ev)); gl.setAttribute('x2', p.x); gl.setAttribute('y2', p.y); }
    });
    A.addEventListener('pointerup', () => { this.drag = null; });
    A.addEventListener('dblclick', ev => { const eg = ev.target.closest('#aSvg [data-edge]'); if (eg && this.tool === 'select') this.split(eg.dataset.edge); });
    document.addEventListener('keydown', ev => {
      if (View.cur !== 'admin' || this.tab !== 'arena' || !this.ed || ev.target.matches('input,textarea,select')) return;
      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z'){ ev.preventDefault(); this.undo(); }
      else if (ev.key === 'Escape'){ if (this.chain) this.finishRoute(); else this.select(null); }
      else if (this.sel && (ev.key === 'Delete' || ev.key === 'Backspace')){ ev.preventDefault(); this.hist(); this.delSel(); }
    });

    $('#aTeams').addEventListener('click', async ev => {
      const g = s => ev.target.closest(s);
      if (g('#tAdd')) this.addTeam();
      else if (g('[data-ted]')){ const t = this.teams.find(x => x.id === g('[data-ted]').dataset.ted), n = clean(prompt('Team name', t.name) || '').slice(0, 30); if (n) await Cloud.set('teams', t.id, {name:n}); }
      else if (g('[data-tdel]')){ const t = this.teams.find(x => x.id === g('[data-tdel]').dataset.tdel); if (await modal({title:`Delete team “${t.name}”?`, text:'Its results stay on the leaderboard.', ok:'Delete', danger:true})) await Cloud.del('teams', t.id); }
    });
    $('#aTeams').addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.closest('.tform')) this.addTeam(); });
    $('#aLive').addEventListener('click', async ev => {
      const g = s => ev.target.closest(s);
      if (g('[data-lasg]')){ ev.stopPropagation(); const em = g('[data-lasg]').dataset.lasg, a = this.teamAsg(em); if (a && a.status === 'running' && !(await modal({title:'This team is running a mission', text:'A new code stops following the current run.', ok:'New mission'}))) return; if (a && a.status !== 'done') await Cloud.set('assignments', a.id, {status:'cancelled'}); this.assign(em); }
      else if (g('[data-lcancel]')){ ev.stopPropagation(); await Cloud.set('assignments', g('[data-lcancel]').dataset.lcancel, {status:'cancelled'}); toast('Code cancelled'); }
      else if (g('[data-lsel]')){ this.liveSel = g('[data-lsel]').dataset.lsel; this.renderLive(); }
      else if (g('[data-lfull]')){ const L = $('#aLive'); if (document.fullscreenElement) document.exitFullscreen(); else L.requestFullscreen?.().catch(() => toast('Full screen is not allowed here', 'warn')); }
      else if (g('[data-lnext]')){ const T = this.teams, i = T.findIndex(t => t.id === this.liveSel); this.liveSel = T[(i + +g('[data-lnext]').dataset.lnext + T.length) % T.length].id; this.renderLive(); }
    });
    document.addEventListener('fullscreenchange', () => { if (this.tab === 'live'){ $('#aLive').dataset.h = ''; this.renderLive(); } });
    $('#aBoard').addEventListener('click', async ev => {
      const g = s => ev.target.closest(s);
      if (g('[data-bcsv]')){ const r = this.boardRows || []; download('leaderboard.csv', ['rank,team,email,mission,score,checkpoints,hits,points_lost,time_s,finished', ...r.map((x, i) => [i + 1, x.teamName, x.team, x.missionName, x.score, `${x.got}/${x.of}`, x.hits, (x.hits || 0)*(x.hitPts || 0), Math.round(x.time || 0), x.finished ? 'yes' : 'no'].map(v => `"${String(v ?? '').replace(/"/g, '""')}"`).join(','))].join('\n'), 'text/csv'); }
      else if (g('[data-bclear]')){ if (await modal({title:'Clear the leaderboard?', text:`All ${this.results.length} results are deleted for everyone.`, ok:'Clear', danger:true})) for (const r of this.results) await Cloud.del('results', r.id); }
    });
  }
};

/* =====================================================================
   SIGN-IN GATE: "Launch app" asks for Google first (CQ_LOGIN_REQUIRED)
   ===================================================================== */
const Gate = {
  need(){ return window.CQ_LOGIN_REQUIRED !== false && !!Cloud.cid() && !Cloud.user; },
  check(){ Cloud.init().then(() => { $('#gate').hidden = !(['app', 'tut', 'flash'].includes(View.cur) && this.need()); if (View.cur === 'tut' && typeof Tut !== 'undefined') Tut.render(); this.chip(); }); },
  chip(){
    const u = Cloud.user, c = $('#userChip'); c.hidden = $('#userOut').hidden = !u; if (!u) return;
    const t = ArenaTeam.team;
    c.innerHTML = `${t ? teamAv(t, 0, 'xs') : `<span class="tav xs" style="--c:var(--violet)">${u.photo ? `<img src="${esc(u.photo)}" alt="">` : esc(u.email.slice(0, 1).toUpperCase())}</span>`}<span class="unm">${esc(t?.name || String(u.name || u.email).split(/[\s@]/)[0])}</span>`;
    c.title = `${t?.name ? t.name + ' · ' : ''}${u.name ? u.name + ' · ' : ''}${u.email}`;
  },
  /* the company domain, when CQ_DOMAIN_ACCESS is true ('' = off) */
  domain(){ return window.CQ_DOMAIN_ACCESS === true ? String(window.CQ_DOMAIN || '').trim().toLowerCase().replace(/^@/, '') : ''; },
  /* who may sign in (js/firebase-config.js): CQ_ADMINS + CQ_TEAMS, and everyone at CQ_DOMAIN when CQ_DOMAIN_ACCESS is true */
  async allowed(em){
    em = String(em || '').trim().toLowerCase();
    if (window.CQ_ONLY_LISTED === false) return true;
    const d = this.domain(); if (d && em.split('@').length === 2 && em.endsWith('@' + d)) return true;
    return (window.CQ_ADMINS || []).some(x => String(x).trim().toLowerCase() === em) || cfgTeams().some(t => t.id === em);
  },
  denied(em){
    const msg = `${em} does not have access. ${this.domain() ? `Use your @${this.domain()} mail, or ask your organiser to add this one.` : 'Only the mails your organiser listed can sign in.'}`;
    toast(msg, 'bad'); const e = $('#gateErr'); if (e){ e.textContent = msg; e.hidden = false; }
  },
  async signOut(sure){
    const u = Cloud.user; if (!u) return;
    if (!sure && !(await modal({title:'Sign out?', text:`<b>${esc(u.email)}</b> will be signed out of this laptop. ${ArenaTeam.phase === 'run' ? '<br><b>Your mission is still running.</b>' : ''}`, ok:'Sign out', danger:true}))) return;
    if (ArenaTeam.phase === 'run') ArenaTeam.stopRun();
    ArenaTeam.close(); ArenaTeam.teamStop?.(); ArenaTeam.teamStop = null; await Cloud.signOut(); toast('Signed out', 'ok');
  },
  init(){
    Cloud.check = em => this.allowed(em); Cloud.denied = em => this.denied(em);
    Cloud.onUser(async u => {                                    // a saved sign-in is checked again (the team may have been removed)
      if (u && !(await this.allowed(u.email))){ this.denied(u.email); await Cloud.signOut(); return; }
      this.check();
      if (View.cur === 'admin') Admin.enter();                    // admin pages open / close with the Google sign-in
    });
    $('#gateIn').onclick = () => { $('#gateErr').hidden = true; Cloud.signIn(); };
    $('#gateHome').onclick = () => go('home');
    $('#userOut').onclick = () => this.signOut();
    $('#userChip').onclick = async () => {
      const u = Cloud.user, t = ArenaTeam.team;
      const r = await modal({title:t?.name || u.name || 'Your account', text:`Signed in as <b>${esc(u.email)}</b>${t ? '' : '<br>This Gmail is not in a team yet: ask your organiser.'}`, ok:'Sign out', cancel:'Close', danger:true,
        extra:t ? `<button class="btn btn--sm" id="ucProf" style="margin-top:.6rem">${icon('i-edit')}Edit team profile</button>` : '',
        onOpen:() => { const b = $('#ucProf'); if (b) b.onclick = () => { $('#modal')._close(false); setTimeout(() => ArenaTeam.editProfile(), 50); }; }});
      if (r) this.signOut(true);
    };
    this.check();
  }
};

/* =====================================================================
   TEAM · the Mission page
   ===================================================================== */
const ArenaTeam = {
  user:null, team:null, code:LS.get('ar.code', ''), asg:null, m:null, phase:'none', stops:[], run:null, tickT:0, presT:0, lastPub:0,
  init(){
    Cloud.onUser(u => { this.user = u; this.loadTeam(); });
    Cloud.init();
    $('#arenaPanel').addEventListener('click', ev => this.click(ev));
    $('#arenaPanel').addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.id === 'arCode') this.open($('#arCode').value); });
    this.presT = setInterval(() => this.presence(), 15000);
    this.render();
  },
  async loadTeam(){
    this.teamStop?.(); this.teamStop = null;
    const cfg = () => this.user && cfgTeams().find(t => t.id === this.user.email);
    this.team = this.user ? (await Cloud.get('teams', this.user.email).catch(() => null)) || cfg() || null : null;
    if (this.team?.name){ S.team = this.team.name; saveS(); }
    if (this.user) this.teamStop = Cloud.watchDoc('teams', this.user.email, t => {      // a rename by the admin shows here too
      this.team = t || cfg() || null; if (this.team?.name && S.team !== this.team.name){ S.team = this.team.name; saveS(); } this.render(); });
    this.presence(); if (this.code && this.user) this.open(this.code, true); else this.render();
  },
  /* the team edits its own name, picture, colour, members and school: admin sees it live */
  async editProfile(){
    const t = this.team; if (!t || !this.user) return;
    let photo = t.avatar || '', color = t.color || TEAM_COLORS[0];
    const ok = await modal({title:'Team profile', ok:'Save', wide:false, extra:`<div class="tprof">
      <div class="tpav"><span class="tav big" id="tpAv"></span><div class="row" style="gap:.4rem;flex-wrap:wrap"><label class="btn btn--sm">${icon('i-upload')}Upload photo<input type="file" accept="image/*" id="tpFile" hidden></label>${this.user.photo ? `<button class="btn btn--sm" id="tpG">Use Google photo</button>` : ''}<button class="btn btn--sm btn--ghost" id="tpNo">No photo</button></div></div>
      <div class="tpcol" id="tpCol">${TEAM_COLORS.map(c => `<button data-c="${c}" style="--c:${c}" title="${c}"></button>`).join('')}</div>
      <label class="field">Team name<input class="inp" id="tpName" maxlength="30" value="${esc(t.name || '')}"></label>
      <label class="field">Team members<input class="inp" id="tpMem" maxlength="120" value="${esc(t.members || '')}" placeholder="e.g. Aarav, Diya, Kabir"></label>
      <label class="field">School / club<input class="inp" id="tpSch" maxlength="60" value="${esc(t.school || '')}" placeholder="e.g. Green Valley School"></label></div>`,
      onOpen:() => {
        const draw = () => { $('#tpAv').style.setProperty('--c', color); $('#tpAv').innerHTML = photo ? `<img src="${esc(photo)}" alt="">` : esc(($('#tpName').value || '?').slice(0, 1).toUpperCase()); $$('#tpCol button').forEach(b => b.classList.toggle('on', b.dataset.c === color)); };
        $('#tpFile').onchange = async e => { const f = e.target.files[0]; if (!f) return; try { photo = await smallPhoto(f); draw(); } catch (er){ toast(er.message, 'warn'); } };
        if ($('#tpG')) $('#tpG').onclick = () => { photo = this.user.photo; draw(); };
        $('#tpNo').onclick = () => { photo = ''; draw(); };
        $('#tpCol').onclick = e => { const b = e.target.closest('[data-c]'); if (b){ color = b.dataset.c; draw(); } };
        $('#tpName').oninput = draw; draw();
      }});
    if (!ok) return;
    const name = clean($('#tpName').value).slice(0, 30);
    if (!name){ toast('The team needs a name', 'warn'); return; }
    const data = {name, email:this.user.email, avatar:photo, color, members:clean($('#tpMem').value).slice(0, 120), school:clean($('#tpSch').value).slice(0, 60), updatedBy:'team', updated:Date.now()};
    if (t.code) data.code = t.code;
    try { await Cloud.set('teams', this.user.email, data); this.team = {...t, ...data}; S.team = name; saveS(); toast('Team profile saved', 'ok'); this.presence(); this.render(); }
    catch (e){ toast('Could not save: ' + e.message, 'bad'); }
  },
  presence(){ if (!this.user) return; Cloud.set('presence', this.user.email, {team:this.team?.name || '', at:Date.now(), code:this.code || '', phase:this.phase}).catch(() => {}); },
  watchCode(){
    this.stops.forEach(f => f()); this.stops = []; this.mWatch = null;
    if (!this.code) return;
    this.stops.push(Cloud.watchDoc('assignments', this.code, a => {
      this.asg = a;
      if (!a || a.status === 'cancelled'){ if (this.phase !== 'none'){ toast(a ? 'The organiser cancelled this code' : 'That code does not exist', 'warn'); this.close(); } return; }
      if (a.missionId && a.missionId !== this.mWatch){ this.mWatch = a.missionId; this.stops.push(Cloud.watchDoc('arenaMissions', a.missionId, m => { this.m = m; this.render(); })); }
      this.render();
    }));
  },
  async open(code, quiet){
    code = String(code || '').replace(/\D/g, '').slice(0, 4);
    if (code.length !== 4){ if (!quiet) toast('The mission code has 4 digits', 'warn'); return; }
    if (!quiet && !Data.real().length && !(typeof Gest !== 'undefined' && Gest.list.length)){
      if (await modal({title:'Create an object first', text:'Before you open a mission, add at least <b>one object</b> in <b>1 · Collect data</b> (name it and take its photos) or one gesture.', ok:'Go to Collect data', cancel:'Close'})) Page.set('collect');
      return;
    }
    const a = await Cloud.get('assignments', code).catch(() => null);
    if (!a || a.status === 'cancelled'){ if (!quiet) toast('That code is not valid. Ask your organiser.', 'bad'); this.close(); return; }
    if (this.user && a.team && a.team !== this.user.email){ if (!quiet) toast('That code is for another team', 'bad'); this.close(); return; }
    this.code = code; LS.set('ar.code', code); this.m = null;
    this.phase = a.status === 'done' ? 'done' : 'ready'; this.watchCode();
    if (a.status === 'assigned') Cloud.set('assignments', code, {status:'ready'}).catch(() => {});
  },
  close(){ this.stops.forEach(f => f()); this.stops = []; this.mWatch = null; this.code = ''; LS.set('ar.code', ''); this.asg = null; this.m = null; this.phase = 'none'; this.stopRun(); this.render(); },
  /* ---------- the run ---------- */
  armStart(){
    if (!this.m?.active){ toast('This mission is not active yet. Wait for your organiser.', 'warn'); return; }
    if (Source.kind === 'none'){
      modal({title:'Turn on the camera', text:'The vehicle has to <b>see</b> the START QR. Turn on a camera, then press “I\'m ready” again.', ok:'', cancel:'Close',
        extra:`<div class="row" style="gap:.5rem;margin-top:.4rem"><button class="btn btn--brand" id="mcRob">${icon('i-phone')}Vehicle camera</button><button class="btn" id="mcLap">${icon('i-laptop')}Laptop camera</button></div>`,
        onOpen:() => { $('#mcRob').onclick = () => { $('#modal')._close(false); Source.phone(); }; $('#mcLap').onclick = () => { $('#modal')._close(false); Source.laptop(); }; }});
      return;
    }
    this.phase = 'start'; this.render(); toast('Find the START QR on the track', 'ok');
  },
  begin(){
    const m = this.m, st = m.nodes.find(n => n.kind === 'start') || m.nodes[0];
    this.run = {t0:Date.now(), visited:[st.id], node:st.id, next:null, prog:0, edge:null, lastT:performance.now()};
    this.phase = 'run'; this.goNext(); beep(880, .1); setTimeout(() => beep(1175, .12), 110); toast(`GO! ${fmtT(m.limit)} on the clock`, 'ok');
    clearInterval(this.tickT); this.tickT = setInterval(() => this.tick(), 250);
    this.publish(true); this.render();
  },
  goNext(){
    const r = this.run, nx = nextEdge(this.m, r.node, r.visited);
    r.next = nx?.to || null; r.edge = nx?.e || null; r.prog = 0; this.applyZone(r.edge);
  },
  reach(nodeId){
    const r = this.run, N = Object.fromEntries(this.m.nodes.map(n => [n.id, n])), n = N[nodeId];
    if (r.visited.includes(nodeId)){ toast(`${n.name} already scanned`, 'warn'); return; }
    r.visited.push(nodeId); r.node = nodeId; this.goNext(); beep(988, .08); setTimeout(() => beep(1319, .1), 90);
    toast(`Checkpoint ${n.name} ✓${r.edge ? ' · next: ' + edgeRule(r.edge) : ''}`, 'ok'); this.publish(true); this.render();
  },
  applyZone(e){
    const mine = Rules.zone?.r?.id === 'arena';
    const lim = edgeLim(e), ctl = e && ET[e.type]?.control ? e.control : '', gz = ctl === 'gesture', az = e && (e.type === 'auto' || ctl === 'auto');
    if (!e || (!az && e.type !== 'bridge' && !gz && !lim)){ if (mine) Rules.endZone('next part of the route'); return; }
    const k = az ? 'auto' : gz ? 'gzone' : 'zone';
    if (mine) Rules.zone = null;
    const to = this.m.nodes.find(n => n.id === this.run?.next);
    Rules.startZone({k, speed:(e.type === 'auto' ? +e.speed : az ? (+e.aspd || 35) : lim) || 30, until:'label', endLabel:`checkpoint ${to?.name || 'QR'}`, safe:false, secs:9999, subs:[]}, {id:'arena', label:ET[e.type].t + (az && e.type !== 'auto' ? ' · autonomous' : gz ? ' · gesture' : lim && !ET[e.type].speed ? ` ≤ ${lim}%` : ''), min:.7});
  },
  /* seconds the team may still look at the map (admin: "Map visible to teams"); Infinity = always */
  peekLeft(){
    const m = this.m; if (!m || !(+m.showSecs > 0) || !['ready', 'start', 'run'].includes(this.phase)) return Infinity;
    const k = 'ar.seen.' + this.code + '.' + m.id; let t = LS.get(k, 0); if (!t){ t = Date.now(); LS.set(k, t); }
    return m.showSecs - (Date.now() - t)/1000;
  },
  speedNow(){ const c = Rules.seq?.cur, l = c?.kind === 'move' ? c.l : Drive.l, r = c?.kind === 'move' ? c.r : Drive.r; return Math.round((Math.abs(l || 0) + Math.abs(r || 0))/2); },
  tick(){
    const r = this.run; if (!r || this.phase !== 'run') return;
    const now = performance.now(), dt = (now - r.lastT)/1000; r.lastT = now;
    const sp = this.speedNow(); if (r.next) r.prog = Math.min(.92, r.prog + sp/100*dt/6);   // the car on the admin map creeps on while the vehicle drives
    const left = this.m.limit - (Date.now() - r.t0)/1000, el = $('#arT');
    if (el){ el.textContent = fmtT(left); el.classList.toggle('low', left <= 30); }
    const se = $('#arSpd'); if (se) se.textContent = sp + '%';
    if (left <= 0){ toast('Time is up', 'warn'); this.finish(false); return; }
    if (Date.now() - this.lastPub > 1000) this.publish();
  },
  publish(force){
    const r = this.run; if (!r || !this.code) return; this.lastPub = Date.now();
    Cloud.set('assignments', this.code, {status:'running', startedAt:r.t0, node:r.node, next:r.next, prog:+r.prog.toFixed(3), visited:r.visited, speed:this.speedNow(), edge:r.edge?.id || null, at2:Date.now()}).catch(e => force && console.warn(e));
  },
  stopRun(){ clearInterval(this.tickT); this.tickT = 0; if (Rules.zone?.r?.id === 'arena') Rules.endZone('mission over'); },
  finish(reached){
    const r = this.run; if (!r) return;
    r.finished = reached; r.remaining = Math.max(0, this.m.limit - (Date.now() - r.t0)/1000); r.time = (Date.now() - r.t0)/1000;
    if (reached){ const e = this.m.nodes.find(n => n.kind === 'end'); if (e && !r.visited.includes(e.id)) r.visited.push(e.id); r.node = e?.id || r.node; r.next = null; }
    this.stopRun(); Drive.stopAll(); this.phase = 'hits'; this.publish(true); this.render(); beep(reached ? 1046 : 330, .25);
  },
  async submit(){
    const r = this.run, hits = Math.max(0, Math.round(+$('#arHits').value || 0)), hp = Math.max(0, +$('#arHitPts').value || 0);
    const s = scoreOf(this.m, {visited:r.visited, finished:r.finished, remaining:r.remaining, hits, hitPts:hp});
    const res = {team:this.user?.email || '', teamName:this.team?.name || S.team || this.user?.email || 'Team', code:this.code, missionId:this.m.id, missionName:this.m.name, score:s.total, got:s.got, of:s.of, hits, hitPts:hp, finished:!!r.finished, time:+r.time.toFixed(1), remaining:+r.remaining.toFixed(1), at:Date.now()};
    try {
      await Cloud.add('results', res);
      await Cloud.set('assignments', this.code, {status:'done', score:s.total, hits, hitPts:hp, finished:!!r.finished, remaining:res.remaining, visited:r.visited, node:r.node, next:null, speed:0});
    } catch (e){ toast('Could not save the score: ' + e.message, 'bad'); return; }
    this.result = {...res, s}; this.phase = 'done'; this.render(); if (s.total > 0) confetti();
  },
  /* QR from the camera: returns true when the arena used it */
  onQR(text){
    if (this.phase !== 'start' && this.phase !== 'run') return false;
    if (text === ARENA_START){ if (this.phase === 'start'){ toast('START found!', 'ok'); this.begin(); } return true; }
    if (text === ARENA_END){ if (this.phase === 'run'){ toast('END reached!', 'ok'); this.finish(true); } return true; }
    const m = /^CQ2\|CP\|name=(.+)$/.exec(text || '');
    if (m && this.phase === 'run'){ const n = this.m.nodes.find(x => norm(x.name) === norm(m[1])); if (n) this.reach(n.id); else toast(`${m[1]} is not on this map`, 'warn'); return true; }
    return false;
  },

  /* ---------- the panel ---------- */
  click(ev){
    const g = s => ev.target.closest(s);
    if (g('[data-arin]')) Cloud.signIn();
    else if (g('[data-arprof]')) this.editProfile();
    else if (g('[data-arout]')) Gate.signOut();
    else if (g('[data-aropen]')) this.open($('#arCode').value);
    else if (g('[data-arclose]')) this.close();
    else if (g('[data-arstart]')) this.armStart();
    else if (g('[data-arcancel]')){ this.phase = 'ready'; this.render(); }
    else if (g('[data-arend]')) this.finish(false);
    else if (g('[data-arsubmit]')) this.submit();
    else if (g('[data-arnew]')){ this.close(); }
  },
  render(){
    const P = $('#arenaPanel'); if (!P) return;
    $('#pMission')?.classList.toggle('arena', ['ready', 'start', 'run', 'hits', 'done'].includes(this.phase));
    const who = this.user ? `<div class="arwho">${this.team ? teamAv(this.team, 0, 'sm') : `<span class="tav sm" style="--c:var(--violet)">${this.user.photo ? `<img src="${esc(this.user.photo)}" alt="">` : esc(this.user.email.slice(0, 1).toUpperCase())}</span>`}<div class="grow"><b>${esc(this.team?.name || this.user.name || this.user.email)}</b><small>${esc(this.team?.members || this.user.email)}</small></div>${this.team ? `<button class="ibtn" data-arprof title="Edit team profile">${icon('i-edit')}</button>` : ''}<button class="btn btn--sm btn--ghost" data-arout>Sign out</button></div>` : '';
    let h;
    if (!this.user){
      h = `<div class="arsign"><span class="arlogo">${icon('i-trophy')}</span><div class="grow"><b>Arena mission</b><small>Sign in with your team's Gmail, then type the 4-digit code from your organiser.</small></div><button class="gbtn" data-arin><svg viewBox="0 0 48 48" width="20" height="20"><path fill="#FFC107" d="M43.6 20.1H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.6-.4-3.9z"/><path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.1H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.6-.4-3.9z"/></svg>Sign in with Google</button></div>`;
    } else if (this.phase === 'none'){
      h = who + (this.team ? '' : `<p class="hint arwarn">${icon('i-warn')}<span>This Gmail is not in a team yet. Ask your organiser to add it in <b>Admin → Teams</b>.</span></p>`) +
        `<div class="arcode"><label for="arCode"><b>Mission code</b><small>4 digits from your organiser</small></label><div class="row"><input class="inp mono" id="arCode" inputmode="numeric" maxlength="4" placeholder="0000" autocomplete="off"><button class="btn btn--grad" data-aropen>${icon('i-next')}Open</button></div></div>`;
    } else if (!this.m || !this.asg){
      h = who + `<div class="arload"><i class="spin"></i>Opening mission ${esc(this.code)}…</div>`;
    } else {
      const m = this.m, r = this.run, N = Object.fromEntries(m.nodes.map(n => [n.id, n]));
      const car = r ? carPos(m, r) : carPos(m, {}), cur = r?.edge;
      const head = `<div class="arhead"><div class="grow"><small class="hint">CODE <b class="mono">${esc(this.code)}</b> · ${esc(this.team?.name || '')}</small><h3>${esc(m.name)}</h3></div>${this.phase === 'run' ? `<div class="artimer"><small>TIME LEFT</small><b class="mono" id="arT">${fmtT(m.limit - (Date.now() - r.t0)/1000)}</b></div>` : `<span class="tag ${m.active ? 'ok' : 'warn'}">${m.active ? 'Active' : 'Not active yet'}</span>`}</div>`;
      const peek = this.peekLeft(), hidden = peek <= 0;
      clearTimeout(this.peekT); if (!hidden && isFinite(peek)) this.peekT = setTimeout(() => this.render(), 1000);
      const map = hidden ? `<div class="armask">${icon('i-eye')}<b>Map hidden</b><span>Your organiser showed it for ${m.showSecs} s. Remember the route!</span></div>`
        : `${isFinite(peek) ? `<span class="arpeek">${icon('i-clock')}Map hides in ${Math.ceil(peek)} s: remember the route</span>` : ''}<div class="armap">${arenaMap(m, {k:'team', visited:r?.visited || [], cur:cur?.id, at:r?.node, car:this.phase === 'run' || this.phase === 'hits' ? car : null})}</div>`;
      const legend = hidden ? '' : `<div class="arlist">${m.edges.filter(e => e.type && e.type !== 'path').map(e => { const T = ET[e.type]; return `<div class="arule ${cur?.id === e.id ? 'now' : ''}" style="--c:${T.c}">${icon(T.ic)}<span><b>${esc(N[e.a]?.name || '?')} → ${esc(N[e.b]?.name || '?')}</b>${esc(edgeRule(e))}${e.note ? ` · <i>${esc(e.note)}</i>` : ''}</span></div>`; }).join('') || '<p class="hint">No special zones on this map: drive the route, scan every checkpoint.</p>'}</div>`;
      const facts = `<div class="arfacts"><span>${icon('i-clock')}${fmtT(m.limit)}</span><span>${icon('i-flag')}${m.finishPts} for the END</span><span>${icon('i-pin')}${m.cpPts} per checkpoint</span><span>${icon('i-warn')}−${m.hitPts} per hit</span></div>`;
      if (this.phase === 'ready') h = who + head + map + facts + legend + (m.active ? `<button class="btn btn--grad btn--xl btn--block" data-arstart>${icon('i-play')}I'm ready: find the START QR</button>` : `<div class="arwait">${icon('i-lock')}<span><b>Waiting for the organiser</b><small>This mission is not active yet. It unlocks by itself.</small></span></div>`) + `<button class="btn btn--sm btn--ghost arx" data-arclose>Use another code</button>`;
      else if (this.phase === 'start') h = who + head + `<div class="arscan"><div class="radar">${icon('i-qr')}</div><b>Drive to the START QR</b><p class="hint">The clock starts when the vehicle camera reads it.</p><button class="btn btn--sm" data-arcancel>Back</button></div>` + map;
      else if (this.phase === 'run') h = head + map + `<div class="arnow" style="--c:${cur ? ET[cur.type]?.c : 'var(--mint)'}">${icon(cur ? ET[cur.type]?.ic : 'i-flag')}<span><small>NOW</small><b>${cur ? `${esc(N[r.node]?.name)} → ${esc(N[r.next]?.name)}` : 'Drive to the END'}</b>${cur ? esc(edgeRule(cur)) : 'Scan the END QR'}</span><em><small>speed</small><b id="arSpd">${this.speedNow()}%</b></em></div>` + facts + `<div class="row" style="justify-content:space-between"><small class="hint">Scan each checkpoint QR when you reach it.</small><button class="btn btn--sm btn--ghost" data-arend>End without END QR</button></div>`;
      else if (this.phase === 'hits'){ const s = scoreOf(m, {visited:r.visited, finished:r.finished, remaining:r.remaining});
        h = head + `<div class="arhits"><b>${r.finished ? 'You reached the END! 🎉' : 'Mission over'}</b><p class="hint">How many times did the vehicle hit an obstacle on the mat?</p>
          <div class="fgrid"><label class="field">Number of hits<input class="inp mono" id="arHits" type="number" min="0" value="0"></label><label class="field">Points lost per hit<input class="inp mono" id="arHitPts" type="number" min="0" value="${m.hitPts}"></label></div>
          <div class="arcalc"><span>Checkpoints ${s.got}/${s.of} · +${s.cpPts}</span><span>END · +${s.fin}</span><span>Time left · +${s.tb}</span></div>
          <button class="btn btn--grad btn--lg btn--block" data-arsubmit>${icon('i-check')}Save my score</button></div>` + map; }
      else { const res = this.result, sc = res?.score ?? this.asg?.score ?? 0;
        h = head + `<div class="ardone"><span class="arbig">${sc}</span><b>points</b>${res ? `<div class="arcalc"><span>Checkpoints +${res.s.cpPts}</span><span>END +${res.s.fin}</span><span>Time +${res.s.tb}</span><span class="neg">Hits −${res.s.hit}</span></div>` : ''}<p class="hint">Saved on the leaderboard.</p><button class="btn btn--sm" data-arnew>Done</button></div>` + map; }
    }
    if (P.dataset.h !== h){ P.dataset.h = h; P.innerHTML = h; }
    if (typeof Gate !== 'undefined') Gate.chip();
  }
};
