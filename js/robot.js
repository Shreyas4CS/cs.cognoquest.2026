'use strict';
/* Cogno AI-Vision Mission · Bluetooth and keyboard driving */
/* =====================================================================
   BLUETOOTH · Nordic UART to the ESP32:  D,<left>,<right>  (−100…100)  and  S
   ===================================================================== */
const BLE = {
  dev:null, rx:null, tx:null, job:0, again:false, connected:false, connecting:false, busy:false, latest:null, q:[], inbuf:'',
  async pair(){
    if (this.connecting && !this.again){ toast('Still connecting. Please wait a few seconds.'); return; }
    if (!navigator.bluetooth){ bleHelp('no'); return; }
    this.job++; this.connecting = this.again = false;                    // a new choice ends an old reconnect
    let dev;
    try {
      if (navigator.bluetooth.getAvailability && await Promise.race([navigator.bluetooth.getAvailability(), sleep(800)]) === false){ renderBle(); bleHelp('off'); return; }
      const filters = [{services:[SVC]}]; if (S.blePrefix.trim()) filters.unshift({namePrefix:S.blePrefix.trim()});
      dev = await navigator.bluetooth.requestDevice({filters, optionalServices:[SVC]});
    } catch (e) { renderBle(); if (e.name === 'NotFoundError') bleHelp('list'); else { console.warn('BLE choose', e); bleHelp('blocked'); } return; }
    if (this.dev && this.dev !== dev){ const old = this.dev; this.dev = null; this.connected = false; try { old.gatt.disconnect(); } catch {} }
    try { await this.connect(dev); } catch (e) { if (e.message !== 'stopped') bleHelp('fail'); }
  },
  /* the first try often fails on Windows and Android: clean up, wait a moment and try again */
  async connect(dev, tries = 4){
    const job = ++this.job; this.dev = dev; this.connecting = true; renderBle();
    if (!dev._cq){ dev._cq = true; dev.addEventListener('gattserverdisconnected', () => { if (dev === this.dev) this.onDisc(); }); }
    let last;
    for (let i = 0; i < tries; i++){
      if (i){ try { dev.gatt.disconnect(); } catch {} await sleep(500 + 500*i); }
      if (job !== this.job) throw new Error('stopped');
      let t = 0;
      try {
        const c = await Promise.race([this.open(dev), new Promise((_, no) => { t = setTimeout(() => no(new Error('timeout')), 12000); })]);
        clearTimeout(t); if (job !== this.job) throw new Error('stopped');
        if (!dev.gatt.connected) throw new Error('link lost');
        this.ready(dev, c); return;
      } catch (e) { clearTimeout(t); if (job !== this.job) throw new Error('stopped'); last = e; console.warn(`BLE connect, try ${i + 1}`, e); }
    }
    try { dev.gatt.disconnect(); } catch {}
    this.connecting = false; renderBle(); throw last;
  },
  async open(dev){
    const svc = await (await dev.gatt.connect()).getPrimaryService(SVC), rx = await svc.getCharacteristic(RXU), tx = await svc.getCharacteristic(TXU);
    if (!tx._cq){ tx._cq = true; tx.addEventListener('characteristicvaluechanged', e => { if (this.tx === tx) this.onData(e.target.value); }); }
    await tx.startNotifications(); return {rx, tx};
  },
  ready(dev, {rx, tx}){
    this.rx = rx; this.tx = tx;
    this.sigReset(); this.canSig = false; this.fw = null; this.fwG = false; this.gyro = false; this.heading = null; this.inbuf = ''; this.canProg = false; this.canScan = false; this.canBuzz = false; Prog.autoScanned = false; Prog.scanDone(null, 'The vehicle disconnected'); this.name = dev.name || ''; Prog.robot = null; Prog.reading = null; Prog.dist = {}; Rules.autoSent = false;
    this.connected = true; this.connecting = this.again = false; this.busy = false; this.latest = null; this.q = [];
    toast('Vehicle connected over Bluetooth', 'ok'); renderBle(); this.send('S'); this.hello(0);
  },
  /* ask "who are you?" again until the vehicle answers: a lost first answer looked like old firmware */
  hello(n){ clearTimeout(this.helloT); if (!this.connected || this.fw || n > 4) return; this.send('H'); this.helloT = setTimeout(() => this.hello(n + 1), 1500); },
  onDisc(){ this.sigReset(); const was = this.connected; if (was) this.dropAt = performance.now(); this.connected = false; this.rx = this.tx = null; clearTimeout(this.helloT); renderBle(); if (was && this.dev){ toast('Vehicle disconnected. Reconnecting…', 'warn'); this.reconnect(); } },
  async reconnect(){
    const dev = this.dev; this.again = true; await sleep(1000);
    if (!this.again || dev !== this.dev || this.connected) return;
    try { await this.connect(dev, 8); } catch (e) { if (e.message === 'stopped') return; this.again = false; toast('The vehicle did not come back. Check that it is on, then press Connect vehicle.', 'bad'); }
  },
  disconnect(){ this.sigReset(); this.dropAt = 0; const d = this.dev; this.job++; this.dev = null; this.connected = this.connecting = this.again = false; clearTimeout(this.helloT); try { d?.gatt?.disconnect(); } catch {} renderBle(); },
  /* lines from the robot: I (hello), Y (heading), TD (turn done), B (bump), L (lifted), F (flipped) */
  onData(v){
    this.inbuf += new TextDecoder().decode(v); let i;
    while ((i = this.inbuf.indexOf('\n')) >= 0){ const ln = this.inbuf.slice(0, i).trim(); this.inbuf = this.inbuf.slice(i + 1); if (ln) this.onLine(ln); }
    if (this.inbuf.length > 400) this.inbuf = '';
    /* some Android tablets cut messages at 20 letters (vehicle code before aiv-2.4): use the start of the hello, it has the version */
    clearTimeout(this.cutT); if (/^I,aiv-\d+\.\d+,/.test(this.inbuf)) this.cutT = setTimeout(() => { const ln = this.inbuf; if (!/^I,aiv-/.test(ln)) return; this.inbuf = ''; this.onLine(ln.split(',').slice(0, 2).join(',')); }, 250);
  },
  onLine(ln){
    const p = ln.split(','), k = p[0];
    if (k === 'I'){ this.fw = p[1] || '?'; this.name = p[2] || this.name; this.fwG = false; this.canProg = /^aiv-([2-9]|\d\d)/.test(this.fw); const fv = /^aiv-(\d+)\.(\d+)/.exec(this.fw); this.canScan = !!fv && (+fv[1] > 2 || (+fv[1] === 2 && +fv[2] >= 1)); this.canBuzz = !!fv && (+fv[1] > 2 || (+fv[1] === 2 && +fv[2] >= 2)); this.canSig = !!fv && (+fv[1] > 2 || (+fv[1] === 2 && +fv[2] >= 6)); if (this.canProg) this.send('G?'); renderBle(); renderCode(); renderObs(); Rules.renderBar(); }
    else if (k === 'G') Prog.onLine(p);
    else if (k === 'U') Prog.onDist(p.slice(1));
    else if (k === 'X') Prog.onScan(p);
    else if (k === 'Q') this.onSig(+p[1]);
    else if (k === 'W') this.onWhy(+p[1], p[2], +p[3]);
    else if (k === 'O') Prog.onObstacle(p);
    else if (k === 'Y'){ this.heading = (+p[1] || 0)/10; renderGyro(); }
    else if (k === 'TD') Rules.turnDone(p[1]);
    else if (k === 'B') Rules.bump(+p[1]/10);
    else if (k === 'L') Rules.lift();
    else if (k === 'F') Rules.flip();
    if (typeof MotorTest !== 'undefined') MotorTest.onLine(p);                 // home page → Test vehicle
  },
  /* the vehicle came back after it went away: say why (vehicle code aiv-2.7). It was on for a shorter time than it was away = it restarted */
  onWhy(up, why, drop){
    if (!this.dropAt || !Number.isFinite(drop)) return;
    const away = (performance.now() - this.dropAt)/1000; this.dropAt = 0;
    const t = up <= away + 8 ? why === 'LOWPOWER' ? 'The vehicle restarted: its power dropped for a moment. Charge the battery and check the power wires.'
        : why === 'CRASH' ? 'The vehicle restarted because of an error in its code. Please tell the organisers.'
        : why === 'POWER' ? 'The vehicle was without power for a moment. Check the battery, the switch and the power wires.' : 'The vehicle restarted.'
      : drop === 8 ? 'The Bluetooth signal was lost. Stay closer to the vehicle.' : `The laptop closed the Bluetooth connection (code ${drop}).`;
    console.info('Vehicle came back', {up, why, drop, away}); toast(t, 'warn');
  },
  /* ---- signal strength = how far away the vehicle is. A browser cannot measure it, so the vehicle (aiv-2.6)
     measures it and sends Q,<rssi>. lv 4 very near · 3 near · 2 far · 1 too far · 0 not known. Walls, people and
     the metal of the vehicle weaken the signal too, so the metres are only a rough guide. ---- */
  rssi:null, lv:0, sigT:0, farAt:0,
  sigReset(){ clearTimeout(this.sigT); this.rssi = null; this.lv = 0; renderSig(); },
  onSig(v){
    if (!this.connected || !(v < 0 && v > -128)) return;
    this.rssi = this.rssi === null ? v : this.rssi + (v - this.rssi)*.35;                    // smooth: single values jump a lot
    const at = [-85, -76, -65], lim = at.map((x, i) => x + (this.lv > i + 1 ? -2 : this.lv ? 2 : 0));   // 2 dB of slack, so the bars do not flicker
    const was = this.lv; this.lv = 1 + lim.filter(x => this.rssi >= x).length;
    clearTimeout(this.sigT); this.sigT = setTimeout(() => this.sigReset(), 6000);
    if (this.lv === 1 && was !== 1 && performance.now() - this.farAt > 20000){ this.farAt = performance.now(); toast('The vehicle is too far away. Move closer to it.', 'warn'); }
    renderSig();
  },
  metres(){ const m = 10**((-59 - this.rssi)/25); return m < 1 ? 'less than 1 m' : m > 12 ? 'more than 12 m' : `about ${Math.round(m)} m`; },
  /* Calibrate → "Fix the wheel directions": every drive line to the robot passes here, so the fix works
     everywhere (keys, conditions, Code mode, calibration tests). The page always thinks in "left wheel, right wheel". */
  fixD(s){
    const pl = S.pwmL ?? 100, pr = S.pwmR ?? 100;
    if (!/^D,/.test(s) || !(S.swapLR || S.invL || S.invR || pl !== 100 || pr !== 100)) return s;
    let [, l, r] = s.split(','); l = +l; r = +r;
    l = Math.round(clamp(l*pl/100, -100, 100)); r = Math.round(clamp(r*pr/100, -100, 100));   // Tuning: power of each side of the motor driver
    if (S.invL) l = -l; if (S.invR) r = -r; if (S.swapLR) [l, r] = [r, l];
    return `D,${l},${r}`;
  },
  setLatest(s){ this.latest = this.fixD(s) + '\n'; this.pump(); },
  send(s){ s = this.fixD(s); this.q.push(s + '\n'); if (this.q.length > 20) this.q.splice(0, this.q.length - 20); this.pump(); },
  sendBulk(lines){ this.q.push(...lines.map(s => s + '\n')); this.pump(); },
  async pump(){
    if (this.busy || !this.connected || !this.rx) return;
    let msg; if (this.q.length) msg = this.q.shift(); else if (this.latest){ msg = this.latest; this.latest = null; } else return;
    this.busy = true;
    /* drive commands (D, S) wait for the robot's "got it": then the computer can never pile up old commands,
       so a key press reaches the wheels at once and a stop is never stuck behind seconds of old "go" lines.
       Big uploads (G lines) still go without waiting, they are not time critical. */
    const sendOne = async (ch, sure, tries) => {
      for (let k = 1; ; k++){
        const rx = this.rx; if (!rx) return;
        try {
          const w = sure && rx.writeValueWithResponse && rx.properties?.write !== false ? rx.writeValueWithResponse(ch) : rx.writeValueWithoutResponse ? rx.writeValueWithoutResponse(ch) : rx.writeValue(ch);
          w?.catch?.(() => {}); await Promise.race([w, sleep(1500)]); return;                       // never hang the queue on a bad link
        } catch (e) { if (k >= tries || !this.connected) throw e; await sleep(60*k); }              // Android: "operation already in progress" passes after a moment
      }
    };
    const sure = /^[DS]/.test(msg);
    try { const b = new TextEncoder().encode(msg); for (let i = 0; i < b.length; i += 20) await sendOne(b.slice(i, i + 20), sure, msg[0] === 'D' ? 1 : 4); if (msg === 'S\n') this.retryS = 0; }
    catch (e) { console.warn('BLE write', e); if (msg === 'S\n' && !this.q.includes(msg) && (this.retryS = (this.retryS || 0) + 1) <= 2) this.q.unshift(msg); }   // a stop must arrive
    this.busy = false; if (this.q.length || this.latest) this.pump();
  }
};
/* plain help for every way a connection can fail */
async function bleHelp(k){
  const ua = navigator.userAgent, ios = /iPhone|iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1), android = /Android/.test(ua), win = /Windows/.test(ua);
  if (k === 'no'){
    modal({title:'This browser cannot use Bluetooth', ok:'OK', cancel:'', text:
      ios ? 'iPhone and iPad browsers cannot connect to the vehicle. Use an <b>Android tablet</b> or a <b>laptop</b> with Chrome.'
      : !isSecureContext ? 'Open the website with <b>https://</b> at the start of the address.'
      : 'Open this website in <b>Google Chrome</b> or <b>Microsoft Edge</b>. Firefox, Safari, and browsers inside WhatsApp or Instagram cannot do it.'});
    return;
  }
  const L = [];
  if (k === 'blocked') L.push('Click the icon left of the web address and <b>allow Bluetooth</b> for this website. On a school laptop, the IT team may have blocked it.');
  L.push('The vehicle is <b>switched on</b> and its small light is <b>blinking</b>. If the light stays on, another laptop or tab is connected: disconnect it there.');
  if (android){ L.push('<b>Bluetooth</b> and <b>Location</b> are both on in the tablet settings.'); L.push('Settings → Apps → Chrome → Permissions: allow <b>Nearby devices</b> and <b>Location</b>.'); }
  else L.push(win ? '<b>Bluetooth is on</b> in Windows settings. Do not pair the vehicle there: if it is in the Windows list, remove it.' : '<b>Bluetooth is on</b> in the computer settings.');
  L.push('Come <b>within 2 metres</b> of the vehicle.');
  if (k === 'fail') L.push('Switch the vehicle <b>off and on</b>, turn Bluetooth off and on, then try again.');
  const again = await modal({title:{off:'Bluetooth is off', list:'Vehicle not in the list?', fail:'Could not connect to the vehicle', blocked:'Bluetooth is blocked'}[k], text:'Check these, then try again:', extra:`<ul class="blehelp">${L.map(x => `<li>${x}</li>`).join('')}</ul>`, ok:'Try again', cancel:'Close'});
  if (again) BLE.pair();
}
function renderBle(){
  setTimeout(renderGyro, 0);
  const c = BLE.connected, nm = BLE.name || BLE.dev?.name || 'Vehicle';   // top bar: is the vehicle connected?
  $('#bleChip').classList.toggle('on', c); $('#bleChipDot').dataset.s = c ? 'ok' : BLE.connecting || BLE.again ? 'busy' : '';
  $('#bleChipTxt').textContent = c ? nm : BLE.connecting || BLE.again ? 'Connecting…' : 'Vehicle';
  renderSig();
  if (Page.cur === 'mission' && Mission.state === 'idle') Mission.render();
  if (Page.cur === 'code') renderCode(); if (Page.cur === 'calib') renderCalib(); if (Page.cur === 'rules') renderObs(); renderDist(); renderStepper();
}
/* the signal bars in the top bar, and the bigger picture in the vehicle window */
const SIG = [{t:'Measuring…', d:'Waiting for the signal of the vehicle.'}, {t:'Too far', d:'Move closer to the vehicle, or it may disconnect.'}, {t:'Far', d:'It still works. Move a little closer for a safer connection.'}, {t:'Near', d:'Good signal.'}, {t:'Very near', d:'Best signal.'}];
function renderSig(){
  const c = BLE.connected, lv = BLE.lv, known = c && lv > 0, bars = $('#bleSig'); bars.hidden = !c || !(BLE.canSig || known); bars.dataset.l = $('#bleChip').dataset.l = c ? lv : '';
  $('#bleChip').title = !c ? 'Connect the vehicle over Bluetooth' : `${BLE.name || 'Vehicle'} is connected` + (known ? ` · ${SIG[lv].t}, ${BLE.metres()}` : '');
  const box = $('#sigBox'); if (!box) return;
  const old = c && BLE.fw && !BLE.canSig;
  box.dataset.l = c ? lv : 0; box.style.setProperty('--far', known ? clamp((-45 - BLE.rssi)/50, 0, 1).toFixed(2) : .5);
  $('#sigT').textContent = !c ? 'Disconnected' : old ? 'Connected' : SIG[lv].t + (known ? ` · ${BLE.metres()}` : '');
  $('#sigD').textContent = !c ? 'The vehicle is not connected any more.' : old ? 'To see how far the vehicle is, put the newest code on it: Tools → Flash code.' : SIG[lv].d;
}
async function bleToggle(){
  if (BLE.connected){
    const extra = `<div class="sigbox" id="sigBox" data-l="0"><div class="sigway"><span class="sigme">${icon('i-laptop')}</span><i class="sigwaves"><b></b><b></b><b></b></i><span class="sigcar">${icon('i-robot')}</span></div><b id="sigT"></b><small id="sigD"></small><small class="hint">The distance is a rough guess from the signal. Walls and people make it weaker.</small></div>`;
    if (await modal({title:`${esc(BLE.name || 'Vehicle')} is connected`, text:'', extra, ok:'Disconnect', cancel:'Keep connected', danger:true, onOpen:renderSig})){ Drive.stopAll(); BLE.disconnect(); }
  }
  else BLE.pair();
}

/* =====================================================================
   DRIVE · keyboard → wheel speeds (Mission page)
   ===================================================================== */
const Drive = {
  keys:new Set(), shift:false, l:0, r:0, hb:0, sentStop:true,
  moving(){ return this.l !== 0 || this.r !== 0; },
  compute(){
    let f = 0, t = 0; for (const k of this.keys){ const v = HOLD[Prog.move(k)]; if (v){ f += v[0]; t += v[1]; } } f = Math.sign(f); t = Math.sign(t);
    if (f < 0 && S.backSteer) t = -t;                                            // Calibrate: reversing, Left turns the vehicle's nose left
    let l = 0, r = 0;
    if (f){ l = r = f; if (t > 0) r = f*.35; if (t < 0) l = f*.35; } else if (t){ l = t*S.turn/100; r = -t*S.turn/100; }
    const sp = S.speed*(this.shift ? .45 : 1); l *= sp*(1 + S.trim/100); r *= sp*(1 - S.trim/100);
    return [Math.round(clamp(l, -100, 100)), Math.round(clamp(r, -100, 100))];
  },
  update(){
    let [l, r] = this.compute();
    const cap = Rules.cap(); if (cap < 100){ const m = Math.max(Math.abs(l), Math.abs(r)); if (m > cap){ l = Math.round(l*cap/m); r = Math.round(r*cap/m); } }
    const L = Rules.lock();
    if (L){ clearInterval(this.hb); this.hb = 0; this.sentStop = false; this.l = this.r = L.kind === 'auto' ? L.speed : 0; renderDrive(); return; }   // conditions are driving
    const changed = l !== this.l || r !== this.r; this.l = l; this.r = r;
    if (this.moving()){ this.sentStop = false; if (changed) BLE.setLatest(`D,${l},${r}`); if (!this.hb) this.hb = setInterval(() => this.moving() && BLE.setLatest(`D,${this.l},${this.r}`), 200); }
    else { clearInterval(this.hb); this.hb = 0; if (!this.sentStop){ BLE.latest = null; BLE.send('S'); this.sentStop = true; } }
    renderDrive();
  },
  stopAll(){ this.keys.clear(); this.shift = false; this.update(); if (BLE.connected && !Rules.lock()){ BLE.latest = null; BLE.send('S'); } },
  /* a key or on-screen key went down / up; only keys from the Code blocks do anything */
  press(key, down, shift){
    const m = Prog.move(key); if (!m) return false;
    if (m.startsWith('sp')){ if (down){ S.speed = +m.slice(2); saveS(); this.update(); } return true; }
    if (!down){ if (this.keys.delete(key)) this.update(); return true; }
    if (m === 'stop' && CodeMode.running()){ CodeMode.kill('Stop key'); this.stopAll(); return true; }
    if (gestOn()){                                                                 // Gesture control: the hand drives, the stop key still stops
      if (m === 'stop'){ Rules.clear(true); this.stopAll(); if (BLE.connected){ BLE.latest = null; BLE.send('S'); } toast('Stopped. Show a gesture to drive again.', 'warn'); return true; }
      if (typeof Gest !== 'undefined') Gest.blocked(); return true;
    }
    if (CodeMode.blocksKeys()){ CodeMode.blocked(); return true; }                 // autonomous zone: only the code drives
    if (m === 'stop'){ this.stopAll(); return true; }
    this.keys.add(key); if (shift !== undefined) this.shift = shift;
    if (CodeMode.running()) CodeMode.tick();                                        // let the code see this key first, so a stop() rule wins before the vehicle moves
    if (Rules.lock() && Rules.seq) Rules.blocked(); this.update(); return true;
  }
};
/* =====================================================================
   DASHBOARD · car style speedometer + tachometer under the camera (Mission)
   Speed = how fast the vehicle goes forward / back (average of both wheels).
   Motor = how hard the motors work (the busiest wheel), shown like engine
   rpm: spinning on the spot is 0 speed but high motor rpm, like a car.
   ===================================================================== */
const GAUGES = {
  gSpd:{max:100, major:10, minor:5, every:20, label:'SPEED', unit:'% power', red:null},
  gRpm:{max:8, major:1, minor:.5, every:1, label:'MOTOR', unit:'×1000 rpm', red:6.5}
};
const G_A0 = -125, G_A1 = 125;
const gAng = (g, v) => G_A0 + (G_A1 - G_A0)*clamp(v, 0, g.max)/g.max;
/* digital readout: small tile with a big number and a segment bar, so the camera stays visible */
function gaugeSvg(id){
  const g = GAUGES[id], n = 12;
  const seg = Array.from({length:n}, (_, i) => `<i class="${g.red != null && (i + 1)/n*g.max > g.red ? 'hot' : ''}"></i>`).join('');
  return `<div class="dg" aria-label="${g.label}"><div class="dgt"><span>${g.label}</span><small>${id === 'gSpd' ? '%' : '×1000 rpm'}</small></div>
    <b class="dgv" id="${id}V">0</b><div class="dgb" id="${id}B">${seg}${id === 'gSpd' ? '<em id="gSpdLim"></em>' : ''}</div></div>`;
}
function setGauge(id, v, txt){
  const g = GAUGES[id], b = $('#' + id + 'B'); if (!b) return;
  const on = Math.round(clamp(v, 0, g.max)/g.max*12);
  [...b.children].forEach((x, i) => x.tagName === 'I' && x.classList.toggle('on', i < on));
  $('#' + id + 'V').textContent = txt;
}
function renderCluster(l, r, mag){
  const box = $('#cluster'); if (!box) return;
  if (!box.dataset.built){ box.dataset.built = 1; $('#gSpd').innerHTML = gaugeSvg('gSpd'); $('#gRpm').innerHTML = gaugeSvg('gRpm'); }
  const fwd = (l + r)/2, spd = Math.round(Math.abs(fwd)), L = Rules.lock(), cap = Rules.cap();
  const rpm = mag ? .8 + mag/100*6.4 : BLE.connected ? .8 : 0;        // idles at 800 rpm when the vehicle is on
  setGauge('gSpd', spd, spd); setGauge('gRpm', rpm, rpm.toFixed(1));
  const lim = Math.min(S.speed, cap); const lm = $('#gSpdLim'); if (lm) lm.style.left = clamp(lim, 0, 100) + '%';
  const gear = L?.kind === 'auto' ? 'A' : !mag ? 'N' : fwd > 4 ? 'D' : fwd < -4 ? 'R' : 'S';
  const ge = $('#cGear'); ge.textContent = gear; ge.dataset.g = gear;
  $('#cMode').innerHTML = L?.kind === 'auto' ? (L.park ? 'PARKING' : 'AUTO DRIVE') : `SET ${S.speed}%${Drive.shift ? ' · SLOW' : ''}${cap < 100 ? ` · <b>LIMIT ${cap}%</b>` : ''}`;
  box.classList.toggle('hot', rpm >= GAUGES.gRpm.red);
}
function renderDrive(){
  $$('#kbd .key[data-k]').forEach(k => k.classList.toggle('on', (k.dataset.ks || k.dataset.k).split(' ').some(x => Drive.keys.has(x))));
  const l = Drive.l, r = Drive.r;
  $('#wl').textContent = l; $('#wr').textContent = r;
  for (const [id, v] of [['#wlB', l], ['#wrB', r]]){ const el = $(id), w = Math.abs(v)/2; el.style.width = w + '%'; el.style.left = (v < 0 ? 50 - w : 50) + '%'; el.style.background = v < 0 ? 'var(--red)' : 'var(--mint)'; }
  const mag = Math.max(Math.abs(l), Math.abs(r));
  renderCluster(l, r, mag);
  let d = ['i-stop', 'STOPPED'];
  if (l > 0 && r > 0) d = Math.abs(l - r) < 10 ? ['i-arrowup', 'FORWARD'] : l < r ? ['i-arrowup', 'CURVE LEFT'] : ['i-arrowup', 'CURVE RIGHT'];
  else if (l < 0 && r < 0) d = ['i-arrowdown', 'REVERSE'];
  else if (l || r) d = ['i-rot', l < r ? 'SPIN LEFT' : 'SPIN RIGHT'];
  const dp = $('#dirPill'); dp.className = 'dirpill' + (mag ? ' go' : ''); dp.innerHTML = icon(d[0]) + d[1];
  const cd = $('#cDir'); if (cd) cd.textContent = d[1];
  $$('#numrow .key').forEach(k => k.classList.toggle('sel', +k.dataset.sp === S.speed));
  renderMode();
}
