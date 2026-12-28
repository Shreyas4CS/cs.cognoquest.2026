'use strict';
/* =====================================================================
   TEST VEHICLE (home page → Test vehicle, #test) · no sign-in needed
   Checks Bluetooth, the ESP32, the motor driver and every wheel.
   Vehicle codes: ino codes/CQ3_esp_gen (L298N) and ino codes/CQ3_esp_brain
   (NAND-gate board). From aiv-2.3 they also report the real pin levels;
   older codes can still drive every wheel.
   Drive lines go out raw: the Calibrate fixes are NOT used here, so you
   see what the wiring really does.
   ===================================================================== */
const MT_STEPS = [
  {k:'lf', t:'Left wheel forward',   l:1,  r:0,  s:'left'},
  {k:'lb', t:'Left wheel backward',  l:-1, r:0,  s:'left'},
  {k:'rf', t:'Right wheel forward',  l:0,  r:1,  s:'right'},
  {k:'rb', t:'Right wheel backward', l:0,  r:-1, s:'right'},
  {k:'f',  t:'Both wheels forward',  l:1,  r:1},
  {k:'b',  t:'Both wheels backward', l:-1, r:-1},
  {k:'sl', t:'Spin left',            l:-1, r:1},
  {k:'sr', t:'Spin right',           l:1,  r:-1}
];
const MT_PAD = [['lf', 'Left forward', 1, 0, 'i-arrowup'], ['f', 'Forward', 1, 1, 'i-arrowup'], ['rf', 'Right forward', 0, 1, 'i-arrowup'],
  ['sl', 'Spin left', -1, 1, 'i-rot'], ['stop', 'Stop', 0, 0, 'i-stop'], ['sr', 'Spin right', 1, -1, 'i-rot'],
  ['lb', 'Left back', -1, 0, 'i-arrowdown'], ['b', 'Backward', -1, -1, 'i-arrowdown'], ['rb', 'Right back', 0, -1, 'i-arrowdown']];
/* driver side of each wheel on the two boards (the generic code has SWAP_SIDES true) */
const MT_SIDE = {
  gen:  {left:{en:['ENB', 25], io:[['IN3', 27, 3], ['IN4', 26, 4]], duty:5, out:['OUT3', 'OUT4']}, right:{en:['ENA', 13], io:[['IN1', 12, 0], ['IN2', 14, 1]], duty:2, out:['OUT1', 'OUT2']}},
  brain:{left:{en:['ENA', 14], io:[['IN1', 13, 0]], duty:2, out:['OUT1', 'OUT2']}, right:{en:['ENB', 27], io:[['IN3', 26, 3]], duty:5, out:['OUT3', 'OUT4']}}
};

const MotorTest = {
  l:0, r:0, speed:60, both:false, hb:0, tick:0, was:false, pins:null, chk:null, info:null, ms:null, pingAt:0, log:[],
  run:null, res:{},
  isTest(){ return /^test-/.test(BLE.fw || ''); },
  hasMode(){ const v = /^aiv-(\d+)\.(\d+)/.exec(BLE.fw || ''); return !!v && (+v[1] > 2 || (+v[1] === 2 && +v[2] >= 3)); },   // vehicle code with a test mode (T,1)
  full(){ return this.isTest() || this.hasMode(); },
  board(){ return !this.full() ? null : this.pins?.[1] === -1 || (this.chk && !('12' in this.chk)) ? 'brain' : 'gen'; },   // the NAND board has no IN2 / IN4 pins

  /* ---- driving ---- */
  set(l, r){
    if (!BLE.connected){ if (l || r) toast('Connect the vehicle first', 'warn'); l = r = 0; }
    l = Math.round(clamp(l, -100, 100)); r = Math.round(clamp(r, -100, 100));
    const moved = l !== this.l || r !== this.r; this.l = l; this.r = r;
    if (l || r){ if (moved) this.out(); if (!this.hb) this.hb = setInterval(() => this.out(), 200); }
    else { clearInterval(this.hb); this.hb = 0; if (moved) this.halt(); }
    this.live();
  },
  out(){ if (!BLE.connected) return; BLE.latest = `D,${this.l},${this.r}\n`; BLE.pump(); },
  halt(){ BLE.latest = null; if (BLE.connected) BLE.send('S'); },
  stop(){ clearTimeout(this.stepT); this.l = this.r = 0; clearInterval(this.hb); this.hb = 0; this.halt(); if (this.run?.moving) this.run.moving = false; this.live(); this.renderRun(); },

  /* ---- answers from the vehicle (called by BLE.onLine) ---- */
  onLine(p){
    if (View.cur !== 'test') return;
    const k = p[0];
    if (k === 'PONG'){ if (this.pingAt){ this.ms = Math.round(performance.now() - this.pingAt); this.pingAt = 0; } this.status(); return; }
    if (k === 'V'){ this.pins = p.slice(1).map(Number); this.renderPins(); return; }
    if (k === 'C') this.chk = Object.fromEntries(p.slice(1).map(x => x.split('=')).map(([a, b]) => [a, b === '1']));
    if (k === 'W') this.info = {up:+p[1], why:p[2]};
    if (k === 'I' && this.hasMode()) BLE.send('T,1');                 // pause the obstacle rules, report the pins
    if (k === 'I') this.add(`Vehicle answered: ${p[2]} · ${p[1]}`);
    if (k === 'W' && p[2] === 'LOWPOWER') this.add('The ESP32 restarted because its power dropped');
    if ('CWI'.includes(k)){ this.status(); this.renderPins(); }
  },
  add(t){ this.log.unshift(`${new Date().toLocaleTimeString()}  ${t}`); this.log.length = Math.min(this.log.length, 40); $('#mtLog').textContent = this.log.join('\n'); },

  /* ---- open / close the page ---- */
  enter(){
    this.was = null; this.pins = this.chk = this.info = this.ms = null; this.pingAt = 0;
    this.render(); clearInterval(this.tick);
    if (BLE.connected) BLE.send('H');
    this.tick = setInterval(() => {
      if (BLE.connected !== this.was){
        if (this.was && !BLE.connected){ this.add(this.l || this.r ? 'Bluetooth dropped while the wheels were turning: check the battery and the power wires' : 'Bluetooth disconnected'); this.l = this.r = 0; clearInterval(this.hb); this.hb = 0; clearTimeout(this.stepT); this.run = null; this.live(); }
        else if (BLE.connected) this.add('Bluetooth connected');
        this.was = BLE.connected; this.pingAt = 0; if (!BLE.connected) this.pins = this.chk = this.info = this.ms = null;   // on connect the answers may already be here
        this.renderRun(); this.renderPins();
      }
      if (BLE.connected && performance.now() - (this.lastPing || 0) > 1500){ this.lastPing = performance.now(); if (this.pingAt && performance.now() - this.pingAt > 3000) this.ms = -1; if (!this.pingAt || this.ms === -1) this.pingAt = performance.now(); BLE.send('P'); }
      this.status();
    }, 250);
  },
  leave(){ if (!this.tick) return; clearInterval(this.tick); this.tick = 0; if (this.l || this.r) this.stop(); if (BLE.connected && this.hasMode()) BLE.send('T,0'); clearTimeout(this.stepT); this.run = null; },

  /* ---- guided test: one movement, then "did it move right?" ---- */
  start(){ if (!BLE.connected){ toast('Connect the vehicle first', 'warn'); return; } this.res = {}; this.run = {i:0, moving:false}; this.play(); },
  play(){
    const s = MT_STEPS[this.run.i]; this.run.moving = true; this.run.ask = false; this.set(s.l*this.speed, s.r*this.speed); this.renderRun();
    clearTimeout(this.stepT); this.stepT = setTimeout(() => { if (!this.run) return; this.set(0, 0); this.run.moving = false; this.renderRun(); }, 1600);
  },
  answer(a){
    if (!this.run) return; const s = MT_STEPS[this.run.i];
    clearTimeout(this.stepT); this.set(0, 0); this.res[s.k] = a; this.add(`${s.t}: ${{ok:'OK', none:'did not move', way:'wrong way', side:'wrong wheel'}[a]}`);
    if (++this.run.i >= MT_STEPS.length){ this.run = null; this.renderRun(); } else { this.renderRun(); this.stepT = setTimeout(() => this.run && this.play(), 350); }
  },
  advice(){
    const R = this.res, out = [], t = MT_SIDE[this.board()], bad = a => MT_STEPS.filter(s => R[s.k] === a);
    if (bad('side').length) out.push('<b>Left and right are swapped.</b> Exchange the two motor plugs on the driver, or turn on <b>Swap left and right wheels</b> in Calibrate.');
    for (const s of ['left', 'right']){
      const S1 = MT_STEPS.filter(x => x.s === s), n = S1.filter(x => R[x.k] === 'none').length, w = S1.some(x => R[x.k] === 'way'), m = t?.[s], pins = m ? `${[m.en, ...m.io].map(x => x[0] + ' ' + x[1]).join(', ')} and ${m.out.join('/')}` : 'its EN and IN wires and its OUT pair';
      if (n === 2) out.push(`<b>The ${s} motor never moves.</b> Check ${pins}, and the motor wires.`);
      else if (n === 1) out.push(`<b>The ${s} motor moves one way only.</b> One direction signal is missing: check ${pins}${this.board() === 'brain' ? ', and the NAND-gate board' : ''}.`);
      if (w) out.push(`<b>The ${s} motor turns the wrong way.</b> Swap its two motor wires on the driver${m ? ` (${m.out.join(' ↔ ')})` : ''}.`);
    }
    if (['lf', 'lb', 'rf', 'rb'].every(k => R[k] === 'none')) out.unshift('<b>No motor moves.</b> Check the battery and switch, 12V and GND on the driver, and that the driver GND joins the ESP32 GND.');
    if (!out.length && MT_STEPS.some(s => R[s.k] !== 'ok')) out.push('<b>One wheel works alone but not together.</b> The battery is probably weak: charge it and test again.');
    return out;
  },

  /* ---- drawing ---- */
  status(){
    const c = BLE.connected, b = $('#mtConn'), row = (ok, t, v) => `<li class="${ok === null ? '' : ok ? 'ok' : 'bad'}">${icon(ok === null ? 'i-clock' : ok ? 'i-check' : 'i-warn')}<b>${t}</b><span>${v}</span></li>`;
    b.className = 'btn ' + (c ? '' : 'btn--grad'); const lbl = c ? 'Disconnect' : BLE.connecting ? 'Connecting…' : 'Connect vehicle';
    if (b.dataset.l !== lbl){ b.dataset.l = lbl; b.innerHTML = icon('i-bt') + lbl; }
    b.disabled = !!BLE.connecting;
    const stuck = this.chk ? Object.keys(this.chk).filter(p => !this.chk[p]) : null, WHY = {POWER:'Normal power on', LOWPOWER:'Power dropped! Check the battery', CRASH:'Restarted after a crash', OTHER:'Normal restart'};
    const h = '<ul class="mtst">' + row(c ? true : null, 'Bluetooth', c ? esc(BLE.name || 'Connected') : 'Not connected')
      + row(c && BLE.fw ? true : null, 'ESP32', c && BLE.fw ? `Answers · code ${esc(BLE.fw)}` : c ? 'Waiting for an answer…' : '—')
      + row(!c || this.ms === null ? null : this.ms >= 0, 'Reply time', !c || this.ms === null ? '—' : this.ms < 0 ? 'No reply' : this.ms + ' ms')
      + row(!c || !stuck ? null : !stuck.length, 'Motor pins', !c ? '—' : !stuck ? (BLE.fw && !this.full() ? 'Not in this code' : '—') : stuck.length ? 'Stuck: GPIO ' + stuck.map(esc).join(', ') : `All ${Object.keys(this.chk).length} pins OK`)
      + row(!c || !this.info ? null : !['LOWPOWER', 'CRASH'].includes(this.info.why), 'Last restart', c && this.info ? (WHY[this.info.why] || '—') : c && BLE.fw && !this.full() ? 'Not in this code' : '—') + '</ul>';
    const el = $('#mtStatus'); if (el.dataset.h !== h){ el.dataset.h = h; el.innerHTML = h; }
    $('#vTest').classList.toggle('off', !c);
  },
  live(){
    for (const [k, v] of [['L', this.l], ['R', this.r]]){
      const e = $('#mt' + k); if (document.activeElement !== e || !v) e.value = v;
      e.style.setProperty('--a', Math.min(50, 50 + v/2) + '%'); e.style.setProperty('--b', Math.max(50, 50 + v/2) + '%');
      $('#mt' + k + 'v').textContent = v === 0 ? 'Stopped' : `${Math.abs(v)}% ${v > 0 ? 'forward' : 'backward'}`;
    }
  },
  renderPins(){
    const P = this.pins, el = $('#mtPins');
    if (!P){ el.innerHTML = `<p class="hint">${BLE.connected && BLE.fw && !this.full() ? 'Live pins need vehicle code aiv-2.3. Everything else here works.' : 'Connect the vehicle to see its pins live.'}</p>`; return; }
    const io = (n, g, v) => `<div class="${v ? 'hi' : ''}"><small>${n} · GPIO ${g}</small><b>${v ? 'HIGH' : 'LOW'}</b></div>`, en = (n, g, v) => `<div class="${v ? 'hi' : ''}"><small>${n} · GPIO ${g}</small><b>${Math.round(v/2.55)}%</b></div>`;
    const B = MT_SIDE[this.board() || 'gen'];
    el.innerHTML = ['left', 'right'].map(k => { const m = B[k]; return `<h3>${k === 'left' ? 'Left' : 'Right'} wheel</h3><div class="mtpg">${en(...m.en, P[m.duty])}${m.io.map(([n, g, i]) => io(n, g, P[i])).join('')}</div>`; }).join('');
  },
  renderRun(){
    const el = $('#mtRun'), R = this.res, run = this.run, done = !run && Object.keys(R).length === MT_STEPS.length;
    const list = `<ol class="mtsteps">${MT_STEPS.map((s, i) => `<li class="${run && run.i === i ? 'now' : ''} ${R[s.k] ? (R[s.k] === 'ok' ? 'ok' : 'bad') : ''}"><i>${R[s.k] ? icon(R[s.k] === 'ok' ? 'i-check' : 'i-x') : i + 1}</i>${s.t}</li>`).join('')}</ol>`;
    let top;
    if (run){ const s = MT_STEPS[run.i];
      top = `<div class="mtask"><small>${run.moving ? 'Moving now' : 'What happened?'} · ${run.i + 1} of ${MT_STEPS.length}</small><b>${s.t}</b><div class="mtans">
        <button class="btn btn--mint" data-ans="ok">${icon('i-check')}Yes, correct</button><button class="btn" data-ans="none">Did not move</button><button class="btn" data-ans="way">Wrong way</button>${s.s ? '<button class="btn" data-ans="side">Wrong wheel</button>' : ''}<button class="btn btn--ghost" data-again>${icon('i-rot')}Again</button></div></div>`;
    } else if (done){ const a = this.advice();
      top = `<div class="mtask ${a.length ? 'bad' : 'ok'}"><small>Result</small><b>${a.length ? 'Something needs fixing' : 'Everything works'}</b>${a.length ? `<ul>${a.map(x => `<li>${x}</li>`).join('')}</ul>` : '<p>All 8 movements are correct.' + (this.isTest() ? ' Now upload the normal vehicle code again.' : '') + '</p>'}<button class="btn btn--sm" data-start>${icon('i-rot')}Test again</button></div>`;
    } else top = `<p class="hint">The vehicle makes 8 movements, one at a time. After each one, say what you saw. At the end you get what to fix.</p><button class="btn btn--grad" data-start ${BLE.connected ? '' : 'disabled'}>${icon('i-play')}Start the test</button>`;
    el.innerHTML = top + list;
  },
  render(){ this.status(); this.renderPins(); this.renderRun(); this.live(); $('#mtPad').innerHTML = MT_PAD.map(([k, t, , , ic]) => `<button class="${k === 'stop' ? 'st' : ''} ${k === 'sl' ? 'fl' : ''}" data-pad="${k}">${icon(ic)}<span>${t}</span></button>`).join(''); },

  init(){
    $('#hTest').onclick = () => go('test', 'test');
    $('#mtHome').onclick = $('#mtLogo').onclick = () => go('home');
    $('#mtConn').onclick = () => { if (BLE.connected){ this.stop(); BLE.disconnect(); } else BLE.pair(); };
    $('#mtStop').onclick = () => { this.stop(); this.live(); };
    const sl = (id, me) => { const e = $(id); e.addEventListener('input', () => { this.cancelRun(); let v = +e.value; if (Math.abs(v) < 8){ v = 0; } this.set(this.both || me === 'l' ? v : this.l, this.both || me === 'r' ? v : this.r); }); };
    sl('#mtL', 'l'); sl('#mtR', 'r');
    $('#mtBoth').onchange = e => { this.both = e.target.checked; };
    $('#mtSp').oninput = e => { this.speed = +e.target.value; $('#mtSpv').textContent = this.speed + '%'; e.target.style.setProperty('--p', (this.speed - 20)/.8 + '%'); };
    /* hold to move; let go = stop */
    const pad = $('#mtPad'), up = () => { if (this.held){ this.held = null; $$('#mtPad .on').forEach(b => b.classList.remove('on')); this.set(0, 0); } };
    const down = b => { this.cancelRun(); const m = MT_PAD.find(x => x[0] === b.dataset.pad); if (m[0] === 'stop'){ this.stop(); return; } this.held = m[0]; b.classList.add('on'); this.set(m[2]*this.speed, m[3]*this.speed); };
    pad.addEventListener('pointerdown', e => { const b = e.target.closest('[data-pad]'); if (b){ e.preventDefault(); b.focus(); down(b); } });
    for (const ev of ['pointerup', 'pointercancel', 'blur']) addEventListener(ev, up);
    pad.addEventListener('contextmenu', e => e.preventDefault());
    pad.addEventListener('keydown', e => { const b = e.target.closest('[data-pad]'); if (b && e.key === 'Enter' && !e.repeat){ e.preventDefault(); down(b); } });
    pad.addEventListener('keyup', e => { if (e.key === 'Enter') up(); });
    $('#mtRun').addEventListener('click', e => { const a = e.target.closest('[data-ans]'); if (a) this.answer(a.dataset.ans); else if (e.target.closest('[data-again]')) this.play(); else if (e.target.closest('[data-start]')) this.start(); });
    addEventListener('keydown', e => { if (View.cur === 'test' && e.code === 'Space' && $('#modal').hidden){ e.preventDefault(); this.stop(); } }, true);
    const quit = () => { if (View.cur === 'test' && (this.l || this.r)) this.stop(); };
    document.addEventListener('visibilitychange', () => document.hidden && quit()); addEventListener('blur', quit); addEventListener('pagehide', quit);
  },
  cancelRun(){ if (this.run){ clearTimeout(this.stepT); this.run = null; this.res = {}; this.renderRun(); } }
};
document.addEventListener('DOMContentLoaded', () => MotorTest.init());
