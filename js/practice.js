'use strict';
/* =====================================================================
   PRACTICE SESSION · try the Rule builder with names only
   (no photos, no camera, no AI training, no vehicle).
   Opened from the edge panel. It is a second copy of this website inside a
   frame (index.html?practice) with its OWN storage (js/core.js: LS and DB),
   so nothing done here touches the team's real objects, rules or vehicle.
     PracHost = the normal page: shows the frame
     Prac     = inside the frame: the names, the "what does the vehicle see"
                buttons and the pretend vehicle. The rules run on the same
                engine as in a mission (js/conditions.js, js/code-mode.js).
   ===================================================================== */
const PracHost = {
  prev:['home', ''],
  note(v){ if (v !== 'prac') this.prev = [v, {home:'', tut:'tutorials'}[v] ?? v]; },
  enter(){ const f = $('#pracFrame'); if (!f.src) f.src = location.pathname + '?practice'; },
  leave(){ const f = $('#pracFrame'); if (f.src) f.contentWindow?.postMessage({prac:'stop'}, location.origin); },
  init(){ addEventListener('message', e => { if (e.origin === location.origin && e.source === $('#pracFrame').contentWindow && e.data?.prac === 'close' && View.cur === 'prac') go(...this.prev); }); }
};

const PRAC_EX = {obj:['Stop sign', 'Red signal', 'Green signal', 'School zone', 'School zone end'], ges:['Forward', 'Stop', 'Left', 'Right']};
const Prac = {
  on:false, obj:null, ges:null, sure:95, t0:0, lines:[], due:{}, started:false, h:{},
  code(){ return CodeMode.on(); },

  /* ---------- names ---------- */
  async add(kind, text){
    const names = [...new Set(String(text).split(/[,\n]/).map(x => clean(x).slice(0, 28)).filter(Boolean))]; let n = 0;
    for (const x of names){
      if (kind === 'obj' ? Data.byName(x) : Gest.byName(x)){ toast(`“${x}” is already in the list`, 'warn'); continue; }
      if (kind === 'obj' ? await Data.add(x) : Gest.add(x)) n++;
    }
    if (n){ this.names(); renderRules(); } return n;
  },
  async del(kind, id){
    const x = kind === 'obj' ? Data.byId(id) : Gest.byId(id); if (!x) return;
    const k = norm(x.name), used = Rules.list.filter(r => (kind === 'obj' ? ruleLabels(r).includes(k) : ruleGestures(r).some(g => norm(g) === k))).length;
    if (used && !(await modal({title:`Delete “${x.name}”?`, text:`${used} condition${used > 1 ? 's use' : ' uses'} this name. ${used > 1 ? 'They stay' : 'It stays'} in your list but cannot work without it.`, ok:'Delete', danger:true}))) return;
    if (this[kind] === id) this[kind] = null;
    if (kind === 'obj') await Data.remove(id); else Gest.remove(id);
    this.names(); renderRules();
  },
  names(){
    const chip = (kind, x) => `<span class="prchip ${this.on && this[kind] === x.id ? 'on' : ''}" style="--c:${x.color}"><button data-pr-see="${kind}" data-id="${x.id}" aria-pressed="${this.on && this[kind] === x.id}">${kind === 'obj' ? '<i></i>' : icon('i-hand')}${esc(x.name)}</button><button class="x" data-pr-del="${kind}" data-id="${x.id}" title="Delete ${esc(x.name)}" aria-label="Delete ${esc(x.name)}">${icon('i-x')}</button></span>`;
    const none = (kind, t) => `<button class="btn btn--sm" data-pr-ex="${kind}">${icon('i-plus')}${t}</button>`;
    $('#prObj').innerHTML = Data.real().map(x => chip('obj', x)).join('') || none('obj', 'Add example objects');
    $('#prGes').innerHTML = Gest.list.map(x => chip('ges', x)).join('') || none('ges', 'Add example gestures');
    $('#prLine').hidden = !(this.on && this.obj);
  },

  /* ---------- start, stop, show something ---------- */
  async start(){
    if (this.on) return;
    if (this.code() && CodeMode.dirty()) CodeMode.saveAll();
    if (this.code()){ const rt = CodeMode.makeRt(); if (!rt.ok){ const e = rt.firstError(); toast(`Fix the code first: ${CodeMode.cardName(e.cardId)}, line ${e.line}`, 'bad'); CodeMode.open(e.cardId, e.line); return; } }
    else if (!Rules.on().length){ toast('Make a condition first: press New condition', 'warn'); return; }
    Rules.clear(); Object.assign(Rules, {armed:{}, gone:{}, done:{}, cool:{}, counts:{}, cpN:0, linePend:null});
    this.on = true; this.t0 = performance.now(); this.due = {}; this.started = false; this.obj = this.ges = null; this.lines = []; S.speed = 50;
    if (this.code()){ CodeMode.armed = false; CodeMode.rt = null; CodeMode.testing = true; CodeMode.rtErr = null; CodeMode.renderAll(); }
    this.say('', 'Practice started. Tap a name to show it to the vehicle.'); this.names(); this.draw();
  },
  stop(){
    if (!this.on) return; this.on = false; this.obj = this.ges = null; Engine.cur = Engine.res = null; Gest.cur = null; S.gestureMode = false;
    Rules.clear(); if (CodeMode.testing){ CodeMode.testing = false; CodeMode.halt(); CodeMode.renderAll(); }
    try { speechSynthesis.cancel(); } catch {}
    this.say('', 'Practice stopped'); this.names(); this.draw();
  },
  async see(kind, id){
    if (!this.on){ await this.start(); if (!this.on) return; }
    const off = this[kind] === id; this[kind] = off ? null : id; this.names(); if (off) return;
    const x = kind === 'obj' ? Data.byId(id) : Gest.byId(id), k = norm(x.name), ai = kind === 'obj';
    this.say(x.name, ai ? 'The AI sees it' : 'You show this gesture');
    if (this.code()) return;
    if (!ai && !gestOn()){ this.say('Tip', 'Gestures work only inside a Gesture zone. Add one in DO → Zones, then show what starts it.'); return; }
    if (!Rules.on().some(r => ai ? ruleLabels(r).includes(k) : ruleGestures(r).some(g => norm(g) === k))) this.say(x.name, 'No condition uses it, so nothing happens');
  },
  line(){ const x = Data.byId(this.obj); if (!this.on || !x) return; const t = performance.now(); Line.ev = {name:x.name, t}; Line.hitAt = t; this.say(x.name, 'The vehicle is at the line'); if (Rules.active()) Rules.onLine({name:x.name, t}); },
  say(label, text){ this.lines.unshift({t:this.t0 ? (performance.now() - this.t0)/1000 : 0, label, text}); this.lines.length = Math.min(this.lines.length, 40); this.drawLog(); },

  /* ---------- 10 times a second: give the rule engine what the vehicle "sees" ---------- */
  tick(){
    const now = performance.now();
    if (this.on && this.code() !== CodeMode.testing){ this.stop(); return; }       // the builder was switched, or the code stopped on an error
    for (const s of Prog.d.sensors) Prog.dist[s.id] = this.cm(s.id); Prog.distAt = this.on ? now : 0;
    if (!this.on) return;
    const o = Data.byId(this.obj), p = this.sure/100;
    Engine.cur = o || null; Engine.res = o ? {c:o, conf:p, list:[{c:o, p}]} : null;
    Gest.cur = Gest.byId(this.ges) || null; Gest.conf = Gest.cur ? .95 : 0; Gest.hand = !!Gest.cur;
    S.gestureMode = this.code() && CodeMode.last?.zone?.kind === 'gesture';
    if (Rules.active()) Rules.onFrame();
    this.draw();
  },
  cm(id){ return +($(`#prSens [data-s="${id}"]`)?.value || 200); },

  /* ---------- the pretend vehicle ---------- */
  state(){
    const now = performance.now(), left = u => isFinite(u) ? `${Math.ceil(Math.max(0, (u - now)/1000))} s left` : '';
    if (!this.on) return {k:'off', t:'Not started', s:'Press Start, then tap a name', w:[0, 0]};
    const L = Rules.active() ? Rules.rbLock() : null, c = Rules.seq?.cur, z = Rules.zone;
    const wait = w => w.mode === 'gone' ? 'until it is gone' : `until ${w.t.label || 'seen'}`;
    if (L?.kind === 'stop') return {k:'stop', t:'Stopped', s:`${Rules.seq.label} · ${c.w ? wait(c.w) : left(c.until)}`, w:[0, 0]};
    if (L?.kind === 'move') return {k:'move', t:c.name, s:`${Rules.seq.label} · ${c.w ? wait(c.w) : left(c.until)}`, w:[c.l, c.r]};
    if (L?.kind === 'auto') return {k:'auto', t:L.park ? 'Parking' : 'Driving by itself', s:`${z.label} zone · ${Math.abs(L.speed)}%`, w:[L.speed, L.speed]};
    if (this.code() && CodeMode.last){
      const r = CodeMode.last, [a, b] = CodeMode.wheels(r.cmd), by = r.controller ? CodeMode.cardName(r.controller) : 'Default', go = a || b;
      const nm = {forward:'Forward', backward:'Backward', left:'Turning left', right:'Turning right', curve_left:'Curving left', curve_right:'Curving right'}[r.cmd?.kind] || 'Moving';
      return {k:go ? 'move' : 'stop', t:go ? nm : 'Stopped', s:`${by}${go ? ` · ${Math.max(Math.abs(a), Math.abs(b))}%` : ''}`, w:[a, b]};
    }
    if (z?.k === 'gzone') return {k:'auto', t:'Gesture zone', s:'Tap a gesture to drive', w:[0, 0]};
    const v = Math.min(S.speed, Rules.cap()), why = Rules.slow?.label || (z && z.label) || Rules.boost?.label;
    return {k:'man', t:'You drive', s:`${v}%${why ? ` · ${why}` : ' · no condition is acting'}`, w:[v, v]};
  },
  draw(){
    const x = this.state(), [l, r] = x.w, v = (l + r)/2, turn = Math.abs(l - r) > 8 ? Math.sign(l - r) : 0;
    const set = (k, val, fn) => { if (this.h[k] !== val){ this.h[k] = val; fn(val); } };
    set('box', `${x.k}|${v < 0}|${turn}|${Math.round(Math.abs(v)/5)}`, () => { const e = $('#prCar'); e.className = 'prcar ' + x.k + (turn ? turn > 0 ? ' tr' : ' tl' : ''); e.style.setProperty('--d', Math.abs(v) > 4 ? (40/Math.abs(v)).toFixed(2) + 's' : '0s'); e.style.setProperty('--dir', v < 0 ? 'reverse' : 'normal'); e.style.setProperty('--run', Math.abs(v) > 4 ? 'running' : 'paused'); });
    set('t', x.t, t => { $('#prT').textContent = t; }); set('s', x.s, t => { $('#prS').textContent = t; });
    set('on', this.on, on => { const b = $('#prGo'); b.className = 'btn ' + (on ? 'btn--danger' : 'btn--grad'); b.innerHTML = icon(on ? 'i-stop' : 'i-play') + (on ? 'Stop' : 'Start'); });
  },
  drawLog(){ $('#prLog').innerHTML = this.lines.map(x => `<li><time>${x.t.toFixed(1)}s</time><span>${x.label ? `<b>${esc(x.label)}</b> ` : ''}${esc(x.text)}</span></li>`).join(''); },

  async reset(){
    if (!(await modal({title:'Clear the practice?', text:'All practice names, conditions and code are deleted. Your real project is not touched.', ok:'Clear', danger:true}))) return;
    this.stop(); for (const s of ['classes', 'images', 'runs', 'kv']) await DB.clear(s);
    for (const k of ['settings', 'page', 'sel', 'gSel', 'rules', 'prog', 'cs']) LS.del(k);
    location.reload();
  },
  close(){ this.stop(); if (parent !== window) parent.postMessage({prac:'close'}, location.origin); else location.href = location.pathname; },

  pages(){ const view = View.set.bind(View), page = Page.set.bind(Page); View.set = () => view('app'); Page.set = (p, force) => page('rules', force); },   // called by js/app.js: only the Rule builder opens

  /* ---------- turn this copy of the website into the practice page (before js/app.js starts) ---------- */
  setup(){                                                             // called before js/app.js
    const none = async () => {};
    Cloud.init = none; AI.init = none; Link.start = () => {}; Gest.warm = () => {}; Gest.init = none;                // no sign-in, no AI download, no phone, no camera
    GCam.start = none; GCam.stop = () => {}; GCam.on = true; GestUI.renderSplit = () => {};
    Gate.check = () => { $('#gate').hidden = true; };
    Rules.active = () => this.on && !(CodeMode.on() && !CodeMode.mix());
    Rules.log = (label, text) => { if (this.on) this.say(label, text); };
    Rules.note = (r, text) => { if (!r.acts?.length) Rules.log(r.label, text); };   // the steps themselves are already in the list
    Rules.timeTick = now => {                                          // "mission starts" = Start was pressed
      const el = (now - this.t0)/1000;
      for (const r of Rules.on()){
        if (r.src === 'start' && !this.started) Rules.queue(r, now);
        if (r.src === 'timer'){ const d = this.due[r.id] ?? r.at; if (el >= d){ this.due[r.id] = r.every ? d + Math.max(1, r.at) : Infinity; Rules.queue(r, now); } }
      }
      this.started = true;
    };
    CodeMode.test = () => this.on ? this.stop() : this.start();
    const say = CodeMode.say.bind(CodeMode); CodeMode.say = (type, text, ...a) => { if (this.on) this.say('', text); return say(type, text, ...a); };
    if (!LS.get('prog', null)) Prog.d.sensors = Object.entries(SENS_DEF).map(([id, [trig, echo]]) => ({id, trig, echo}));
    S.gestureMode = false;
    const ph = $('#pRules .phead'); ph.querySelector('.k').textContent = 'Practice';

    const bar = document.createElement('header'); bar.className = 'prbar';
    bar.innerHTML = `<button class="btn btn--sm" id="prBack">${icon('i-next')}Back</button><div><b>Practice session</b><small>Names only: no photos, camera or vehicle. Your real project is not changed.</small></div><button class="btn btn--sm btn--ghost" id="prReset">${icon('i-trash')}Clear</button>`;
    $('#vApp').prepend(bar);
    const side = document.createElement('aside'); side.className = 'prside'; side.setAttribute('aria-label', 'Practice');
    const form = (kind, ph) => `<form class="pradd" data-pr-form="${kind}"><input class="inp" maxlength="200" placeholder="${ph}" aria-label="${ph}"><button class="btn btn--brand btn--sm" aria-label="Add">${icon('i-plus')}Add</button></form>`;
    side.innerHTML = `
      <section class="panel"><h2>${icon('i-eye')}Objects</h2>${form('obj', 'e.g. Stop sign')}<div class="prchips" id="prObj"></div>
        <button class="btn btn--sm" id="prLine" hidden>${icon('i-line')}Reach the line next to it</button>
        <h2>${icon('i-hand')}Gestures</h2>${form('ges', 'e.g. Forward')}<div class="prchips" id="prGes"></div></section>
      <section class="panel prtry"><div class="prhead"><h2>${icon('i-robot')}Try it</h2><button class="btn btn--grad" id="prGo"></button></div>
        <div class="prcar off" id="prCar"><div class="prroad"></div><div class="prveh"><i></i><i></i><i></i><i></i></div></div>
        <div class="prst" aria-live="polite"><b id="prT"></b><small id="prS"></small></div>
        <details class="more"><summary>${icon('i-chev')}Distance sensors and AI</summary>
          <div id="prSens">${Prog.d.sensors.map(s => `<label>${SENS[s.id]}<input type="range" min="5" max="200" step="5" value="200" data-s="${s.id}"><output>200 cm</output></label>`).join('')}<label>AI sure<input type="range" min="50" max="100" step="5" value="95" id="prSure"><output>95%</output></label></div></details></section>
      <section class="panel prlogp"><h2>${icon('i-clock')}What happened</h2><ol class="prlog" id="prLog"></ol></section>`;
    $('#pRules').before(side);

    $('#prBack').onclick = () => this.close(); $('#prReset').onclick = () => this.reset(); $('#prGo').onclick = () => this.on ? this.stop() : this.start(); $('#prLine').onclick = () => this.line();
    side.addEventListener('submit', async e => { e.preventDefault(); const f = e.target, i = f.querySelector('input'); if (!clean(i.value)){ i.focus(); return; } await this.add(f.dataset.prForm, i.value); i.value = ''; i.focus(); });
    side.addEventListener('click', e => {
      const a = e.target.closest('[data-pr-see]'), d = e.target.closest('[data-pr-del]'), x = e.target.closest('[data-pr-ex]');
      if (a) this.see(a.dataset.prSee, a.dataset.id); else if (d) this.del(d.dataset.prDel, d.dataset.id); else if (x) this.add(x.dataset.prEx, PRAC_EX[x.dataset.prEx].join(','));
    });
    side.addEventListener('input', e => { const t = e.target; if (t.type !== 'range') return; setRange(t); t.nextElementSibling.textContent = t.value + (t.id ? '%' : ' cm'); if (t.id) this.sure = +t.value; });
    side.querySelectorAll('input[type=range]').forEach(setRange);
    addEventListener('message', e => { if (e.origin === location.origin && e.source === parent && e.data?.prac === 'stop') this.stop(); });
    const t = setInterval(() => { if (View.cur !== 'app') return; clearInterval(t); this.names(); this.draw(); setInterval(() => this.tick(), 100); }, 50);   // once app.js has loaded the saved names
  }
};
if (Device.practice) Prac.setup(); else PracHost.init();
