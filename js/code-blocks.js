'use strict';
/* Cogno AI-Vision Mission · code blocks and obstacle rules (Step 2) */
/* =====================================================================
   CODE (Step 3) · kid blocks → a small program saved on the vehicle
   The vehicle runs firmware aiv-2.0 ("block runner"). The webpage sends the
   program over Bluetooth (G,BEGIN … G,END), the vehicle checks it, saves it
   and answers G,OK. Obstacle rules run on the vehicle itself.
   ===================================================================== */
const PKEYS = [...'WASDQEZXRFGTIJKLUYBNVM', 'Up', 'Down', 'Left', 'Right', ...'1234567890'];
const PKEY_LBL = k => ({Up:'↑ Up', Down:'↓ Down', Left:'← Left', Right:'→ Right'})[k] || k;
const PMOVES = {f:'Move forward', b:'Move backward', l:'Spin left', r:'Spin right', fl:'Curve left', fr:'Curve right', tl:'Turn left (one tap)', tr:'Turn right (one tap)', stop:'Stop'};
const PSPEEDS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];
for (const v of PSPEEDS) PMOVES['sp' + v] = `Set speed ${v}%`;
const PMOVE_SHORT = {f:'forward', b:'back', l:'spin L', r:'spin R', fl:'curve L', fr:'curve R', tl:'turn L', tr:'turn R', stop:'stop'};
for (const v of PSPEEDS) PMOVE_SHORT['sp' + v] = `speed ${v}%`;
const moveOpts = cur => `<optgroup label="Move">${Object.entries(PMOVES).filter(([m]) => !m.startsWith('sp')).map(([m, t]) => `<option value="${m}" ${m === cur ? 'selected' : ''}>${t}</option>`).join('')}</optgroup><optgroup label="Speed">${PSPEEDS.map(v => `<option value="sp${v}" ${'sp' + v === cur ? 'selected' : ''}>Set speed ${v}%</option>`).join('')}</optgroup>`;
const HOLD = {f:[1, 0], b:[-1, 0], l:[0, -1], r:[0, 1], fl:[1, -1], fr:[1, 1]};
const KEYCODES = {ArrowUp:'Up', ArrowDown:'Down', ArrowLeft:'Left', ArrowRight:'Right'};   // keyboard code → block key name
const SENS = {F:'Front', L:'Left', R:'Right', B:'Back'};
const TRIG_PINS = [4, 5, 15, 16, 17, 18, 19, 21, 22, 23, 32, 33], ECHO_PINS = [...TRIG_PINS, 34, 35, 36, 39];
const SENS_DEF = {F:[5, 18], L:[16, 35], R:[19, 34], B:[23, 36]};
const OACT = {
  STOP: {t:'Stop', d:'Stops while it is too close. You can still back away.', ic:'i-stop', c:'#F0434F'},
  SLOW: {t:'Slow down', d:'Caps the speed while it is close.', ic:'i-slow', c:'#D69A00', speed:1},
  LEFT: {t:'Steer left', d:'Spins left for the seconds you set, then drives on.', ic:'i-turnl', c:'#10C08A', speed:1, secs:1},
  RIGHT:{t:'Steer right', d:'Spins right for the seconds you set, then drives on.', ic:'i-turnr', c:'#10C08A', speed:1, secs:1},
  BACK: {t:'Back up', d:'Reverses for the seconds you set, then drives on.', ic:'i-arrowdown', c:'#0B74CF', speed:1, secs:1}
};
/* Calibrate → "Swap left and right wheels": the obstacle rules run on the robot, so the swap is written into
   the program we upload (steer left ↔ steer right). The page always shows what you chose. */
const oMirror = act => S.swapLR ? ({LEFT:'RIGHT', RIGHT:'LEFT'}[act] || act) : act;
const ODEF = {s:'F', cm:20, act:'STOP', secs:.6, speed:50, always:false, on:true};
const PROG_DEF = () => ({name:'CognoAIV-Car-01', sensors:[], keys:[], obs:[]});   // empty: only the fixed motor driver pins
/* one-time reset: older versions started with key blocks. Every device starts again with an empty
   Code tab (only the fixed motor driver pins). The Bluetooth name is kept */
(() => { if (LS.get('progV', 0) >= 2) return; const p = LS.get('prog', null); if (p) LS.set('prog', {name:p.name || PROG_DEF().name, sensors:[], keys:[], obs:[]}); LS.set('progV', 2); })();
function obsText(o, html = true){
  const b = s => html ? `<b>${esc(s)}</b>` : s, A = OACT[o.act];
  const what = {STOP:b('stop'), SLOW:`${b('slow down')} to ${o.speed}%`, LEFT:`${b('steer left')} for ${fmtS(o.secs)} at ${o.speed}%`, RIGHT:`${b('steer right')} for ${fmtS(o.secs)} at ${o.speed}%`, BACK:`${b('back up')} for ${fmtS(o.secs)} at ${o.speed}%`}[o.act];
  return `When the ${b(SENS[o.s] + ' sensor')} is less than ${b(o.cm + ' cm')} → ${what}${o.always ? ' · always' : ' · in Auto drive'}`;
}

const Prog = {
  d:Object.assign(PROG_DEF(), LS.get('prog', {})),
  robot:null, reading:null, dist:{}, distAt:0, wait:null, busy:false, oForm:null,
  save(){ LS.set('prog', this.d); renderStepper(); },
  move(k){ return this.d.keys.find(x => x.k === k)?.m; },
  sensor(id){ return this.d.sensors.find(s => s.id === id); },
  /* the program as text lines (the same text the robot stores) */
  lines(){
    const L = [`N,${this.d.name}`];
    for (const s of this.d.sensors) L.push(`U,${s.id},${s.trig},${s.echo}`);
    if (this.d.buzz) L.push(`Z,${this.d.buzz}`);
    for (const o of this.d.obs) if (o.on && this.sensor(o.s)) L.push(`R,${o.s},${o.cm},${oMirror(o.act)},${Math.round((o.secs || .5)*1000)},${o.speed},${o.always ? 1 : 0},0`);
    for (const k of this.d.keys) L.push(`K,${k.k},${k.m}`);
    return L;
  },
  synced(){ return !!this.robot && this.robot.join('|') === this.lines().join('|'); },
  problems(){
    const p = [], used = {};
    if (!/^Cogno[A-Za-z0-9_-]{1,19}$/.test(this.d.name)) p.push({w:'name', t:'The Bluetooth name must be Cogno + 1 to 19 letters, numbers, - or _'});
    for (const s of this.d.sensors) for (const [pin, role] of [[s.trig, 'TRIG'], [s.echo, 'ECHO']]){
      if (used[pin]) p.push({w:'s' + s.id, t:`Pin ${pin} is used twice (${used[pin]} and ${SENS[s.id]} ${role})`}); else used[pin] = `${SENS[s.id]} ${role}`;
    }
    if (this.d.buzz && used[this.d.buzz]) p.push({w:'buzz', t:`Pin ${this.d.buzz} is used twice (${used[this.d.buzz]} and Buzzer)`});
    if (this.d.buzz && BLE.connected && BLE.fw && !BLE.canBuzz) p.push({w:'buzz', t:'The buzzer needs vehicle code aiv-2.2. Upload it once with the Arduino IDE.'});
    const keys = {}; for (const k of this.d.keys){ if (keys[k.k]) p.push({w:'k' + k.k, t:`Key ${k.k} has two blocks`}); keys[k.k] = 1; }
    return p;
  },
  /* ---- from the robot ---- */
  onLine(p){
    const k = p[1];
    if (k === 'BEGIN'){ this.reading = []; return; }
    if (k === 'END'){ if (this.reading){ this.robot = this.reading; this.reading = null; renderCode(); renderStepper(); this.autoScan(); } return; }
    if (k === 'OK'){ this.robot = this.lines(); this.done(true); return; }
    if (k === 'ERR'){ this.done(false, p.slice(2).join(',')); return; }
    if (k === 'RESTART'){ this.restarting = p[2]; toast(`Vehicle restarts as ${p[2]}… reconnecting`, 'ok'); return; }
    if (this.reading) this.reading.push(p.slice(1).join(','));
  },
  onDist(parts){
    /* the vehicle uses the positions saved on it; the page may already have a newer choice for the same pins */
    const now0 = {}, pageId = id => { const l = this.robot?.find(x => x.startsWith(`U,${id},`))?.split(','); return (l && this.d.sensors.find(s => s.trig === +l[2] && s.echo === +l[3])?.id) || id; };
    for (const x of parts){ const [id, v] = x.split('='); if (SENS[id]) now0[pageId(id)] = +v || 0; }
    this.dist = now0;
    const now = performance.now(); if (now - this.distAt < 120) return; this.distAt = now; renderDist();
  },
  onObstacle(p){
    const o = {s:p[2], cm:+p[3], act:oMirror(p[4])}, A = OACT[o.act];
    const msg = `Obstacle! ${SENS[o.s] || o.s} sensor ${o.cm} cm → ${A ? A.t.toLowerCase() : o.act}`;
    toast(msg, o.act === 'STOP' ? 'bad' : 'warn'); Rules.log('Ultrasonic', msg);
  },
  /* use the program that is on the robot */
  fromLines(L){
    const d = {name:this.d.name, buzz:0, sensors:[], keys:[], obs:this.d.obs.map(o => ({...o, on:false}))};
    for (const ln of L){ const p = ln.split(',');
      if (p[0] === 'N') d.name = p[1];
      else if (p[0] === 'U') d.sensors.push({id:p[1], trig:+p[2], echo:+p[3]});
      else if (p[0] === 'Z') d.buzz = +p[1];
      else if (p[0] === 'K' && PMOVES[p[2]]) d.keys.push({k:p[1], m:p[2]});
      else if (p[0] === 'R'){
        const o = {s:p[1], cm:+p[2], act:oMirror(p[3]), secs:+p[4]/1000, speed:+p[5], always:p[6] === '1', on:true};
        const same = d.obs.find(x => !x.on && x.s === o.s && x.cm === o.cm && x.act === o.act && x.secs === o.secs && x.speed === o.speed && x.always === o.always);
        if (same) same.on = true; else d.obs.push({...o, id:'o' + Math.random().toString(36).slice(2, 8)});
      }
    }
    this.d = d; this.save();
  },
  /* ---- find the ultrasonic sensors: the vehicle (aiv-2.1) tries its free pins and tells us which ones answer ---- */
  scanning:false, found:[], scanMsg:null, manual:false, autoScanned:false,
  autoScan(){ if (this.autoScanned || Page.cur !== 'code' || !BLE.canScan || this.d.sensors.length || this.robot?.some(l => l[0] === 'U')) return; this.autoScanned = true; this.findSensors(); },
  onScan(p){
    if (!this.scanning) return;
    if (p[1] === 'P') this.found.push({trig:+p[2], echo:+p[3], cm:+p[4] || 0});
    else if (p[1] === 'END') this.scanDone(this.found);
    else if (p[1] === 'ERR') this.scanDone(null, p.slice(2).join(','));
  },
  scanDone(list, err){ const w = this.scanW; this.scanW = null; clearTimeout(this.scanT); if (w) w({list, err}); },
  async findSensors(){
    if (this.scanning || this.busy) return;
    if (!BLE.connected){ toast('Connect the vehicle first', 'warn'); return; }
    if (!BLE.canScan){ toast('This vehicle needs the new vehicle code (aiv-2.1) to find sensors by itself', 'warn'); return; }
    /* send the result by ourselves only when that cannot overwrite something else on the vehicle */
    const safe = this.synced() || (this.robot?.length === 1 && this.robot[0] === `N,${this.d.name}`);
    Drive.stopAll(); this.scanning = true; this.found = []; this.scanMsg = null; renderCode();
    const res = new Promise(r => { this.scanW = r; this.scanT = setTimeout(() => this.scanDone(null, 'The vehicle did not answer. Try again.'), 15000); });
    BLE.send('X');
    const {list, err} = await res; this.scanning = false;
    if (err){ this.scanMsg = {bad:true, t:err}; toast(err, 'bad'); renderCode(); return; }
    if (!list.length){ this.scanMsg = {bad:true, t:'No sensors found. Check VCC → 5V, GND → GND, and that TRIG and ECHO are pushed in. Then search again.'}; renderCode(); return; }
    /* same pins keep their position; moved ones take over a position that lost its sensor; new ones get the next free one */
    const old = this.d.sensors, out = list.map(f => ({trig:f.trig, echo:f.echo, cm:f.cm, id:old.find(s => s.trig === f.trig && s.echo === f.echo)?.id}));
    const kept = new Set(out.map(s => s.id)), free = [...new Set([...old.map(s => s.id), ...Object.keys(SENS)])].filter(id => !kept.has(id));
    for (const s of out) if (!s.id) s.id = free.shift();
    this.dist = Object.fromEntries(out.map(s => [s.id, s.cm]));
    this.d.sensors = out.map(({id, trig, echo}) => ({id, trig, echo})); this.save();
    const n = out.length;
    this.scanMsg = {t:`Found ${n} sensor${n > 1 ? 's' : ''}. Hold your hand in front of one: its number turns orange. Then choose where it is on the vehicle.`};
    toast(`Found ${n} ultrasonic sensor${n > 1 ? 's' : ''}`, 'ok');
    if (safe && !this.synced()) await this.upload(); else renderCode();
  },
  done(ok, err){ const w = this.wait; this.wait = null; clearTimeout(this.waitT); if (w) w(ok ? null : (err || 'No answer')); },
  async upload(){
    if (this.busy || this.scanning) return;
    if (!BLE.connected){ toast('Connect the vehicle first', 'warn'); return; }
    if (!BLE.canProg){ toast('This vehicle has old firmware. Upload the new vehicle code once with the Arduino IDE.', 'bad'); return; }
    const pr = this.problems(); if (pr.length){ toast(pr[0].t, 'bad'); renderCode(); return; }
    Drive.stopAll(); this.busy = true; renderCode();
    const L = this.lines(), oldName = BLE.name;
    const res = new Promise(r => { this.wait = r; this.waitT = setTimeout(() => this.done(false, 'The vehicle did not answer. Try again.'), 6000); });
    BLE.sendBulk(['G,BEGIN', ...L.map(l => 'G,' + l), `G,END,${L.length}`]);
    const err = await res; this.busy = false;
    if (err){ toast('Upload failed: ' + err, 'bad'); renderCode(); return; }
    toast(this.d.name !== oldName ? `Uploaded! The vehicle is now called ${this.d.name}.` : 'Sent! The vehicle saved your commands.', 'ok');
    renderCode(); renderObs(); renderStepper();
  }
};

/* ---------- Commands page: settings form (manual-control keys + robot setup) ---------- */
const pinOpts = (list, cur, taken) => [...new Set([...list, cur])].map(p => `<option value="${p}" ${p === cur ? 'selected' : ''} ${taken.has(p) && p !== cur ? 'disabled' : ''}>${p}${taken.has(p) && p !== cur ? ' ·used' : ''}</option>`).join('');
function renderCode(){
  if (Page.cur !== 'code') return;
  const d = Prog.d, pr = Prog.problems(), bad = new Set(pr.map(x => x.w)), taken = new Set(d.sensors.flatMap(s => [s.trig, s.echo]));
  const usedKeys = new Set(d.keys.map(k => k.k)), freeKeys = PKEYS.filter(k => !usedKeys.has(k)), freeSens = Object.keys(SENS).filter(id => !Prog.sensor(id));
  const nObs = d.obs.filter(o => o.on && Prog.sensor(o.s)).length;
  $('#cKeys').innerHTML = d.keys.length ? `<div class="cmdh"><span>Key</span><span></span><span>Action</span><span></span></div>` + d.keys.map((k, i) => `<div class="cmdr ${bad.has('k' + k.k) ? 'bad' : ''} ${k.m.startsWith('sp') ? 'sp' : ''}">
      <select class="inp" data-ki="${i}" data-kf="k" aria-label="Key">${PKEYS.map(x => `<option value="${x}" ${x === k.k ? 'selected' : ''} ${x !== k.k && usedKeys.has(x) ? 'disabled' : ''}>${PKEY_LBL(x)}</option>`).join('')}</select>
      <span class="cmda">${icon('i-next')}</span>
      <select class="inp" data-ki="${i}" data-kf="m" aria-label="Action">${moveOpts(k.m)}</select>
      <button class="ibtn danger" data-xk="${i}" title="Remove" aria-label="Remove">${icon('i-trash')}</button></div>`).join('')
    : `<div class="gempty">No commands yet. Add a move or speed command to drive the vehicle with the keyboard.</div>`;
  $('#cPal').innerHTML = `<button class="cadd" data-add="key" ${freeKeys.length ? '' : 'disabled'}>${icon('i-plus')}Move command</button><button class="cadd" data-add="speed" ${freeKeys.length ? '' : 'disabled'}>${icon('i-gauge')}Speed command</button>`;
  $('#hornVolZ')?.classList.toggle('nobuzz', !!d.buzz);   // the buzzer has no volume
  $('#cProg').innerHTML = `
    <div class="cset ${bad.has('name') ? 'bad' : ''}"><label for="cName">Bluetooth name</label><div class="cname"><span>Cogno</span><input id="cName" maxlength="19" value="${esc(d.name.replace(/^Cogno/, ''))}" aria-label="Bluetooth name after Cogno"></div></div>
    <div class="cset"><label>${icon('i-motor')}Motor driver pins <small>different for each team</small></label><p class="hint" style="margin:0">Every team has its own motor driver pins, set in its vehicle code. The sensor search below skips them by itself.</p></div>
    <div class="cset"><label>Ultrasonic sensors <small>${d.sensors.length}/4</small></label>
      ${Prog.scanning ? `<div class="cscan"><span class="csr">${icon('i-sonar')}</span><div><b>Searching the pins…</b><small>Keep the vehicle still for a few seconds</small></div></div>`
        : `<button class="btn btn--block ${d.sensors.length ? '' : 'btn--grad'}" id="cFind" ${BLE.connected && BLE.canScan && !Prog.busy ? '' : 'disabled'}>${icon('i-sonar')}${d.sensors.length ? 'Search again' : 'Find my sensors'}</button>`}
      ${!BLE.connected ? `<p class="hint">Plug the sensors into any free pins, then connect the vehicle. It finds the pins by itself.</p>` : !BLE.canScan ? `<p class="hint">This vehicle has older code. Upload vehicle code aiv-2.1 once to find sensors automatically, or set the pins by hand.</p>` : ''}
      ${Prog.scanMsg && !Prog.scanning ? `<p class="hint ${Prog.scanMsg.bad ? 'cwarn' : ''}">${esc(Prog.scanMsg.t)}</p>` : ''}
      <div class="cslist">${d.sensors.map(s => { const pos = `<select class="inp" data-sid="${s.id}" data-sf="id" aria-label="Position">${Object.entries(SENS).map(([k, v]) => `<option value="${k}" ${k === s.id ? 'selected' : ''}>${v}</option>`).join('')}</select>`, del = `<button class="ibtn danger" data-xs="${s.id}" title="Remove sensor" aria-label="Remove sensor">${icon('i-trash')}</button>`, er = bad.has('s' + s.id) ? 'bad' : '';
        return Prog.manual ? `<div class="csens ${er}">${pos}<label>TRIG<select class="inp" data-sid="${s.id}" data-sf="trig">${pinOpts(TRIG_PINS, s.trig, new Set([...taken, d.buzz]))}</select></label><label>ECHO<select class="inp" data-sid="${s.id}" data-sf="echo">${pinOpts(ECHO_PINS, s.echo, new Set([...taken, d.buzz]))}</select></label>${del}</div>`
          : `<div class="csens auto ${er}">${pos}<b class="csv" data-ud="${s.id}">—</b><small>TRIG ${s.trig}<br>ECHO ${s.echo}</small>${del}</div>`; }).join('')}</div>
      ${Prog.manual ? `<button class="cadd" data-add="sensor" ${freeSens.length ? '' : 'disabled'}>${icon('i-plus')}Add sensor</button>` : ''}
      <button class="btn btn--ghost btn--sm" id="cManual">${Prog.manual ? 'Done setting pins' : 'Set pins by hand'}</button></div>
    <div class="cset ${bad.has('buzz') ? 'bad' : ''}"><label>${icon('i-horn')}Horn buzzer <small>${d.buzz ? 'pin ' + d.buzz : 'not added'}</small></label>
      <div class="cbuzz"><select class="inp" id="cBuzz" aria-label="Buzzer pin"><option value="0" ${d.buzz ? '' : 'selected'}>No buzzer (horn plays on the phone)</option>${TRIG_PINS.map(p => `<option value="${p}" ${p === d.buzz ? 'selected' : ''} ${taken.has(p) ? 'disabled' : ''}>Buzzer on pin ${p}${taken.has(p) ? ' · used' : ''}</option>`).join('')}</select>
      <button class="btn btn--sm" id="cBuzzT" ${d.buzz && Prog.synced() && BLE.canBuzz ? '' : 'disabled'}>${icon('i-horn')}Test</button></div>
      <p class="hint" style="margin:.35rem 0 0">Buzzer + → the pin, − → GND. Use an <b>active</b> buzzer (it beeps by itself). Send your commands, then the horn button beeps on the vehicle.</p></div>
    ${nObs ? `<p class="hint">${icon('i-sonar')} ${nObs} obstacle rule${nObs > 1 ? 's' : ''} from the <a href="#" class="lnk" data-go="obs">Rule builder</a> are sent with these settings.</p>` : ''}
    ${pr.length ? `<div class="warnlist" style="margin-top:.5rem">${pr.map(x => `<span class="tag bad">${esc(x.t)}</span>`).join('')}</div>` : ''}`;
  renderCodeRobot(); renderDist();
  $('#toTrain3').innerHTML = `<span class="ni">${icon('i-motor')}</span><span><b>Next: calibrate &amp; check</b><small>${Prog.synced() ? 'Commands are on the vehicle · now test the motors and sensors' : 'Send your commands, then test the motors and sensors'}</small></span><span class="go">Calibrate${icon('i-next')}</span>`;
}
function renderCodeRobot(){
  const el = $('#cRobot'); if (!el) return;
  const tag = $('#cTag'), synced = Prog.synced();
  tag.className = 'tag ' + (synced ? 'ok' : 'violet'); tag.textContent = synced ? 'On vehicle ✓' : 'Not uploaded';
  let ic = 'i-bt', cls = '', title, sub, btns;
  if (!BLE.connected){ title = 'Connect your vehicle'; sub = 'Turn the vehicle on, then connect over Bluetooth to send your commands.'; btns = `<button class="btn btn--grad" id="cConnect">${icon('i-bt')}Connect vehicle</button>`; }
  else if (!BLE.canProg){ ic = 'i-warn'; cls = 'warn'; title = `${esc(BLE.name || 'Vehicle')} · firmware ${esc(BLE.fw || '?')}`; sub = 'This vehicle has old firmware. Upload the new vehicle code (aiv-2.0) once with the Arduino IDE, then come back.'; btns = ''; }
  else {
    cls = synced ? 'ok' : ''; ic = synced ? 'i-check' : 'i-upload';
    title = `${esc(BLE.name || 'Vehicle')} · firmware ${esc(BLE.fw)}`;
    sub = synced ? 'Your commands are on the vehicle.' : Prog.robot ? 'Your commands are different from the ones on the vehicle.' : 'Reading the commands on the vehicle…';
    btns = `${!synced && Prog.robot ? `<button class="btn btn--ghost btn--sm" id="cUseRobot">Use the vehicle's commands</button>` : ''}<button class="btn btn--grad" id="cUpload" ${Prog.busy || synced || Prog.problems().length ? 'disabled' : ''}>${icon('i-upload')}${Prog.busy ? 'Sending…' : synced ? 'Sent' : 'Send to vehicle'}</button>`;
  }
  el.innerHTML = `<div class="crobot"><span class="ci ${cls}">${icon(ic)}</span><div class="grow"><b>${title}</b><small>${sub}</small></div><div class="row wrap">${btns}</div></div>`;
}
function renderDist(){
  const S0 = Prog.d.sensors, live = BLE.connected && BLE.canProg;
  const box = (s, big) => { const v = Prog.dist[s.id], has = live && v !== undefined, near = has && v > 0 && Prog.d.obs.some(o => o.on && o.s === s.id && v < o.cm);
    return big ? `<div class="usb" style="--w:${has && v ? Math.max(4, 100 - Math.min(v, 150)/1.5) : 0}%;--c:${near ? 'var(--red)' : 'var(--mint)'}"><small>${SENS[s.id]} · pins ${s.trig}/${s.echo}</small><b>${!has ? '—' : v ? v + ' cm' : 'clear'}</b><i></i></div>`
      : `<span class="${near ? 'near' : ''}">${s.id} ${!has ? '—' : v ? v + ' cm' : 'clear'}</span>`; };
  const html = !S0.length ? `<p class="hint">No sensors yet. Add one in <b>Vehicle setup</b>.</p>` : `${live ? '' : `<p class="hint" style="margin-bottom:.5rem">Connect the vehicle and send your commands to see live distances.</p>`}<div class="uslive">${S0.map(s => box(s, true)).join('')}</div>`;
  for (const id of ['#cLive', '#oLive']){ const el = $(id); if (el && el.dataset.h !== html){ el.dataset.h = html; el.innerHTML = html; } }
  for (const el of $$('[data-ud]')){ const v = Prog.dist[el.dataset.ud], has = live && v !== undefined; el.textContent = !has ? '—' : v ? v + ' cm' : 'clear'; el.parentElement.classList.toggle('hand', has && v > 0 && v < 15); }
  const st = $('#usStrip'); if (st){ st.hidden = !S0.length || !live; const h = S0.map(s => box(s, false)).join(''); if (st.dataset.h !== h){ st.dataset.h = h; st.innerHTML = h; } }
}
function addBlock(kind){
  const d = Prog.d;
  if (kind === 'sensor'){
    const id = Object.keys(SENS).find(k => !Prog.sensor(k)); if (!id) return toast('4 sensors is the maximum', 'warn');
    const taken = new Set([...d.sensors.flatMap(s => [s.trig, s.echo]), d.buzz]);
    let [t, e] = SENS_DEF[id]; if (taken.has(t)) t = TRIG_PINS.find(p => !taken.has(p)); taken.add(t); if (taken.has(e)) e = ECHO_PINS.slice().reverse().find(p => !taken.has(p));
    d.sensors.push({id, trig:t, echo:e});
  } else {
    const order = kind === 'speed' ? [...'1234567890', ...PKEYS] : PKEYS;   // speed blocks start on the number keys
    const k = order.find(x => !d.keys.some(y => y.k === x)); if (!k) return toast('All keys are used', 'warn');
    const n = '1234567890'.indexOf(k);
    d.keys.push({k, m:kind === 'speed' ? 'sp' + (n >= 0 ? (n + 1)*10 : 50) : 'f'});
  }
  Prog.save(); renderCode(); renderKeys();
}
function codeEvents(){
  const P = $('#pCode');
  P.addEventListener('click', async e => {
    const t = e.target, d = Prog.d;
    const xs = t.closest('[data-xs]'), xk = t.closest('[data-xk]'), add = t.closest('[data-add]'), go = t.closest('[data-go]');
    if (xs){ const id = xs.dataset.xs, n = d.obs.filter(o => o.s === id).length;
      if (n && !(await modal({title:`Remove the ${SENS[id]} sensor?`, text:`${n} obstacle rule${n > 1 ? 's use' : ' uses'} this sensor. ${n > 1 ? 'They' : 'It'} will stop working until you add the sensor again.`, ok:'Remove', danger:true}))) return;
      d.sensors = d.sensors.filter(s => s.id !== id); Prog.save(); renderCode(); }
    else if (xk){ d.keys.splice(+xk.dataset.xk, 1); Prog.save(); renderCode(); renderKeys(); }
    else if (add) addBlock(add.dataset.add);
    else if (go){ e.preventDefault(); if (go.dataset.go === 'obs'){ Page.set('rules'); openObs(true); } else Page.set(go.dataset.go); }
    else if (t.closest('#cFind')) Prog.findSensors();
    else if (t.closest('#cBuzzT')) horn(2);
    else if (t.closest('#cManual')){ Prog.manual = !Prog.manual; renderCode(); }
    else if (t.closest('#cConnect')) BLE.pair();
    else if (t.closest('#cUpload')) Prog.upload();
    else if (t.closest('#cUseRobot')){ if (await modal({title:"Use the vehicle's commands?", text:'Your commands will be replaced by the ones saved on the vehicle.', ok:'Use it'})){ Prog.fromLines(Prog.robot); renderCode(); renderKeys(); } }
    else if (t.closest('#cReset')){ if (await modal({title:'Reset your commands?', text:'Removes all key commands and sensors. The Bluetooth name stays. Obstacle rules stay in the Rule builder.', ok:'Reset', danger:true})){ const obs = d.obs; Prog.d = {...PROG_DEF(), name:d.name, obs}; Prog.save(); renderCode(); renderKeys(); } }
  });
  P.addEventListener('change', e => {
    const t = e.target, d = Prog.d;
    if (t.dataset.sid){ const s = Prog.sensor(t.dataset.sid), f = t.dataset.sf;
      const was = Prog.synced();
      if (f === 'id'){ const old = s.id, other = Prog.sensor(t.value); s.id = t.value;
        if (other && other !== s) other.id = old;                                   // two sensors trade places; the rules stay with the position
        else d.obs.forEach(o => { if (o.s === old) o.s = s.id; }); }
      else s[f] = +t.value;
      Prog.save(); renderCode(); if (f === 'id' && was && BLE.connected && BLE.canProg) Prog.upload(); }
    if (t.id === 'cBuzz'){ d.buzz = +t.value; Prog.save(); renderCode(); }
    if (t.dataset.ki){ const k = d.keys[+t.dataset.ki]; k[t.dataset.kf] = t.value; Prog.save(); renderCode(); renderKeys(); }
  });
  P.addEventListener('input', e => { if (e.target.id === 'cName'){ Prog.d.name = 'Cogno' + e.target.value.trim(); Prog.save(); clearTimeout(Prog.nameT); Prog.nameT = setTimeout(() => { const f = document.activeElement === e.target, pos = e.target.selectionStart; renderCode(); if (f){ const n = $('#cName'); n.focus(); n.setSelectionRange(pos, pos); } }, 400); renderCodeRobot(); } });
  $('#toTrain3').onclick = () => Page.set('calib');
}

/* ---------- obstacle rules (in Step 2 · Conditions) ---------- */
function renderObs(){
  const el = $('#oBody'); if (!el || Page.cur !== 'rules') return;
  const d = Prog.d, F = Prog.oForm || (Prog.oForm = {...ODEF}), sens = d.sensors;
  $('#oOn').textContent = $('#oOn2').textContent = d.obs.filter(o => o.on && Prog.sensor(o.s)).length + ' on';
  if (!sens.length){ el.innerHTML = `<p class="hint" style="margin-bottom:.7rem">Ultrasonic sensors measure how far away things are. In <b>Auto drive</b> the vehicle can use them to steer around obstacles by itself.</p><div class="gempty">No sensors yet. Add <b>Ultrasonic sensors</b> in <b>Step 2 · Commands</b> first.<div style="margin-top:.6rem"><button class="btn btn--sm" data-go="code">${icon('i-code')}Go to Commands</button></div></div>`; return; }
  if (!Prog.sensor(F.s)) F.s = sens[0].id;
  const A = OACT[F.act];
  const fld = (k, lab, min, max, step, fmt) => `<label class="field">${lab} <output class="mono">${fmt(F[k])}</output><input type="range" data-of="${k}" min="${min}" max="${max}" step="${step}" value="${F[k]}"></label>`;
  let opts = fld('cm', 'Less than', 5, 100, 1, v => v + ' cm');
  if (A.secs) opts += fld('secs', 'For how long', .1, 3, .1, fmtS);
  if (A.speed) opts += fld('speed', 'Speed', 15, 100, 5, v => v + '%');
  opts += `<div class="field">Works<div class="seg3" id="oAlways" style="margin-top:.3rem"><button data-al="0" class="${F.always ? '' : 'on'}">in Auto drive</button><button data-al="1" class="${F.always ? 'on' : ''}">always</button></div></div>`;
  const synced = Prog.synced(), ready = BLE.connected && BLE.canProg;
  el.innerHTML = `
    <p class="hint" style="margin-bottom:.7rem">These rules run <b>on the vehicle</b>, so it reacts fast. They work in <b>Auto drive</b> (an auto zone), or always if you choose. The first rule in the list that matches wins.</p>
    <div class="rf-h"><span class="rf-n">1</span><b>When this sensor…</b></div>
    <div class="lchips">${sens.map(s => `<button class="lchip ${s.id === F.s ? 'on' : ''}" data-os="${s.id}" style="--c:#0EA5B7"><i></i>${SENS[s.id]} sensor</button>`).join('')}</div>
    <div class="rf-h"><span class="rf-n">2</span><b>…reads less than the distance, the vehicle does</b></div>
    <div class="actgrid">${Object.entries(OACT).map(([k, a]) => `<button class="actc ${F.act === k ? 'on' : ''}" data-oa="${k}" style="--c:${a.c}"><span class="ai">${icon(a.ic)}</span><b>${a.t}</b><small>${a.d}</small></button>`).join('')}</div>
    <div class="rf-h"><span class="rf-n">3</span><b>Settings</b></div>
    <div class="fgrid rfopts">${opts}</div>
    <div class="rfsum" style="--c:${A.c}">${icon(A.ic)}<p id="oSum">${obsText(F)}</p></div>
    <div class="row wrap" style="margin-top:.8rem"><button class="btn btn--grad" id="oAdd">${icon(F.id ? 'i-check' : 'i-plus')}${F.id ? 'Save changes' : 'Add obstacle rule'}</button>${F.id ? '<button class="btn btn--ghost" id="oCancel">Cancel</button>' : ''}</div>
    <div class="rlist" style="margin-top:1rem">${d.obs.length ? d.obs.map((o, i) => { const a = OACT[o.act], miss = !Prog.sensor(o.s);
      return `<div class="ritem oitem ${o.on && !miss ? '' : 'off'}" style="--c:${a.c}"><span class="ord"><button data-up="${i}" ${i ? '' : 'disabled'} aria-label="Move up">${icon('i-arrowup')}</button><button data-dn="${i}" ${i < d.obs.length - 1 ? '' : 'disabled'} aria-label="Move down">${icon('i-arrowdown')}</button></span><span class="ri">${icon(a.ic)}</span><div class="grow"><p>${obsText(o)}</p><small>Rule ${i + 1}${miss ? ` · <span style="color:var(--red)">the ${SENS[o.s]} sensor is not in Step 2 · Commands</span>` : ''}</small></div><span class="toggle ${o.on ? 'on' : ''}" data-otog="${i}" role="switch" title="On / off"></span><button class="ibtn" data-oed="${i}" title="Edit" aria-label="Edit">${icon('i-edit')}</button><button class="ibtn danger" data-odel="${i}" title="Delete" aria-label="Delete">${icon('i-trash')}</button></div>`; }).join('') : '<div class="gempty">No obstacle rules yet.</div>'}</div>
    <div class="osync ${synced ? 'ok' : 'warn'}">${icon(synced ? 'i-check' : 'i-upload')}<span>${synced ? 'Rules are on the vehicle' : !BLE.connected ? 'Not on the vehicle yet · connect the vehicle to send them' : !BLE.canProg ? 'This vehicle needs the new firmware (aiv-2.0)' : 'Changed · send them to the vehicle'}</span>${!synced && ready ? `<button class="btn btn--sm btn--grad" id="oSend" ${Prog.busy ? 'disabled' : ''}>${icon('i-upload')}Send to vehicle</button>` : !BLE.connected ? `<button class="btn btn--sm" id="oConnect">${icon('i-bt')}Connect</button>` : ''}</div>
    <div style="margin-top:.8rem"><div class="hint" style="font-weight:700;margin-bottom:.4rem">Sensors live</div><div id="oLive"></div></div>
    <div class="row wrap" style="margin-top:.8rem"><button class="btn btn--sm" id="oTest" ${ready && synced ? '' : 'disabled'}>${icon('i-robot')}Test: Auto drive for 15 s</button><small class="hint">Opens the Mission page. Press <kbd>O</kbd> or <kbd>Space</kbd> to stop.</small></div>`;
  $$('#oBody input[type=range]').forEach(setRange); delete ($('#oLive') || {}).dataset?.h; renderDist();
}
function obsEvents(){
  const el = $('#oBody');
  el.addEventListener('click', async e => {
    const F = Prog.oForm, d = Prog.d, t = e.target, g = (s) => t.closest(s);
    if (g('[data-os]')){ F.s = g('[data-os]').dataset.os; renderObs(); }
    else if (g('[data-oa]')){ F.act = g('[data-oa]').dataset.oa; renderObs(); }
    else if (g('[data-al]')){ F.always = g('[data-al]').dataset.al === '1'; renderObs(); }
    else if (g('[data-go]')) Page.set(g('[data-go]').dataset.go);
    else if (g('#oCancel')){ Prog.oForm = {...ODEF}; renderObs(); }
    else if (g('#oAdd')){
      if (d.obs.length >= 8 && !F.id) return toast('8 obstacle rules is the maximum', 'warn');
      const o = {s:F.s, cm:F.cm, act:F.act, secs:F.secs, speed:F.speed, always:F.always, on:true, id:F.id || 'o' + Date.now().toString(36)};
      const i = d.obs.findIndex(x => x.id === F.id); if (i >= 0){ o.on = d.obs[i].on; d.obs[i] = o; } else d.obs.push(o);
      Prog.save(); toast(F.id ? 'Obstacle rule updated' : 'Obstacle rule added · send it to the vehicle', 'ok'); Prog.oForm = {...ODEF, s:F.s}; renderObs();
    }
    else if (g('[data-otog]')){ const o = d.obs[+g('[data-otog]').dataset.otog]; o.on = !o.on; Prog.save(); renderObs(); }
    else if (g('[data-oed]')){ Prog.oForm = {...d.obs[+g('[data-oed]').dataset.oed]}; renderObs(); $('#oPanel').scrollIntoView({behavior:'smooth', block:'start'}); }
    else if (g('[data-odel]')){ const i = +g('[data-odel]').dataset.odel; if (await modal({title:'Delete this obstacle rule?', text:obsText(d.obs[i]), ok:'Delete', danger:true})){ d.obs.splice(i, 1); Prog.save(); renderObs(); } }
    else if (g('[data-up]') || g('[data-dn]')){ const b = g('[data-up]') || g('[data-dn]'), i = +(b.dataset.up ?? b.dataset.dn), j = b.dataset.up !== undefined ? i - 1 : i + 1; [d.obs[i], d.obs[j]] = [d.obs[j], d.obs[i]]; Prog.save(); renderObs(); }
    else if (g('#oSend')) await Prog.upload();
    else if (g('#oConnect')) BLE.pair();
    else if (g('#oTest')){ Page.set('mission'); Rules.testAuto(15); }
  });
  el.addEventListener('input', e => {
    const k = e.target.dataset.of; if (!k) return; const F = Prog.oForm, v = +e.target.value; F[k] = v; setRange(e.target);
    const o = e.target.previousElementSibling; if (o) o.textContent = k === 'cm' ? v + ' cm' : k === 'speed' ? v + '%' : fmtS(v);
    $('#oSum').innerHTML = obsText(F);
  });
}
/* key labels on the Mission page keyboard + hint */
function renderKeys(){
  /* the on-screen keys are exactly the keys from the Code blocks */
  const short = k => ({Up:'↑', Down:'↓', Left:'←', Right:'→'})[k] || k;
  const moves = Prog.d.keys.filter(k => !k.m.startsWith('sp')), speeds = Prog.d.keys.filter(k => k.m.startsWith('sp')).sort((a, b) => +a.m.slice(2) - +b.m.slice(2));
  const kb = $('#kbd'); if (!kb) return;
  /* arrow pad, like Q W E / A S D on a keyboard. Keys that do the same move share one button (e.g. "W ↑").
       turn L / curve L | forward | turn R / curve R
       spin L           |  back   | spin R
       curve or turn    |  stop   | curve or turn       (when both a curve and a one-tap turn exist) */
  const SLOT = {f:[1, 2], b:[2, 2], l:[2, 1], r:[2, 3], fl:[1, 1], fr:[1, 3], tl:[1, 1], tr:[1, 3], stop:[3, 2]}, ALT = {fl:[3, 1], fr:[3, 3], tl:[3, 1], tr:[3, 3]};
  const groups = []; for (const k of moves){ const g = groups.find(x => x.m === k.m); if (g) g.keys.push(k.k); else groups.push({m:k.m, keys:[k.k]}); }
  const order = ['f', 'b', 'l', 'r', 'tl', 'tr', 'fl', 'fr', 'stop'], taken = new Set();
  groups.sort((x, y) => order.indexOf(x.m) - order.indexOf(y.m));
  for (const g of groups) g.p = [SLOT[g.m], ALT[g.m]].find(p => p && !taken.has(p + '')) || null, g.p && taken.add(g.p + '');
  const rows = Math.max(2, ...groups.map(g => g.p ? g.p[0] : 3));
  const keyHtml = g => `<div class="key${g.m === 'tl' || g.m === 'tr' ? ' turnk' : ''}${g.m === 'stop' ? ' stopk' : ''}${g.keys.length > 1 ? ' multi' : ''}" data-k="${esc(g.keys[0])}" data-ks="${esc(g.keys.join(' '))}" title="${esc(g.keys.map(PKEY_LBL).join(' or '))}: ${esc(PMOVES[g.m])}"${g.p ? ` style="grid-row:${g.p[0]};grid-column:${g.p[1]}"` : ''}>${esc(g.keys.map(short).join(' '))}<small>${PMOVE_SHORT[g.m]}</small></div>`;
  kb.innerHTML = (moves.length ? groups.map(keyHtml).join('')
    : `<div class="kbempty">No move keys yet.<br>Add a <b>move command</b> in <a href="#" class="lnk" data-go="code">Commands</a>.</div>`) + `<div class="key space" data-k="stop" style="grid-row:${moves.length ? rows + 1 + Math.ceil(groups.filter(g => !g.p).length/3) : 'auto'}">SPACE · STOP</div>`;
  const nr = $('#numrow'); nr.hidden = !speeds.length;
  nr.innerHTML = speeds.map(k => `<div class="key" data-k="${esc(k.k)}" data-sp="${k.m.slice(2)}" title="${esc(PKEY_LBL(k.k))}: ${esc(PMOVES[k.m])}">${esc(short(k.k))}<small>${k.m.slice(2)}%</small></div>`).join('');
  const h = $('#keyHint'); if (h) h.innerHTML = `${Prog.d.keys.length ? '' : 'No keys yet: add commands in <b>Step 2 · Commands</b>.<br>'}<kbd>Space</kbd> stop <kbd>Shift</kbd> slow <kbd>C</kbd> capture <kbd>H</kbd> peek <kbd>O</kbd> take over`;
  renderDrive();
}
