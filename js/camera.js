'use strict';
/* Cogno AI-Vision Mission · video source, Wi-Fi link, robot camera phone */
/* =====================================================================
   VIDEO SOURCE on the laptop: its own camera, or the vehicle camera
   ===================================================================== */
const LAP_RES = {480:[640, 480], 720:[1280, 720], 1080:[1920, 1080]};
const vid = $('#mVideo');
/* camera zoom, focus and Wi-Fi path helpers (used by the laptop and the phone) */
/* the most zoom a camera can do (its own zoom; 3x digital when it has none), up to 20x */
const zMax = track => { const z = track?.getCapabilities?.().zoom; if (!z || !z.max) return 3; const min = Math.max(1, z.min || 1); return clamp(Math.floor(z.max/min*2)/2, 3, 20); };
const zSteps = max => [...new Set([1, 1.5, 2, 3, 4, 5, 6, 8, 10, 15, 20].filter(v => v <= max).concat(max))];
const zFmt = z => (Math.round(z*10)/10) + 'x';
async function hwZoom(track, z){                       // returns how much of the zoom the camera did itself (1 = none)
  const caps = track?.getCapabilities?.() || {};
  if (!caps.zoom || z <= 1){ if (caps.zoom) try { await track.applyConstraints({advanced:[{zoom:clamp(1, caps.zoom.min || 1, caps.zoom.max || 1)}]}); } catch {} return 1; }
  const min = Math.max(1, caps.zoom.min || 1), max = Math.max(min, caps.zoom.max || min), v = clamp(min*z, min, max);
  try { await track.applyConstraints({advanced:[{zoom:v}]}); return v/min; } catch { return 1; }
}
async function hwFocus(track, mode, pt){                // mode 'auto' | 'lock'; pt = {x,y} 0..1 to focus on a spot
  const caps = track?.getCapabilities?.() || {}, modes = caps.focusMode || [];
  if (!modes.length) return false;
  const pick = (...m) => m.find(x => modes.includes(x));
  const c = {focusMode:pt || mode === 'lock' ? pick('single-shot', 'manual') : pick('continuous', 'single-shot')};
  if (!c.focusMode) return false;
  if (pt && caps.pointsOfInterest !== undefined) c.pointsOfInterest = [{x:clamp(pt.x, 0, 1), y:clamp(pt.y, 0, 1)}];
  try { await track.applyConstraints({advanced:[c]}); return true; }
  catch { try { delete c.pointsOfInterest; await track.applyConstraints({advanced:[c]}); return true; } catch { return false; } }
}
async function netType(pc){                             // 'lan' = same Wi-Fi (direct), 'internet', 'relay', 'unknown'
  try {
    const st = await pc.getStats(); let pair = null;
    st.forEach(r => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = st.get(r.selectedCandidatePairId); });
    if (!pair) st.forEach(r => { if (!pair && r.type === 'candidate-pair' && r.state === 'succeeded' && (r.nominated || r.selected)) pair = r; });
    const L = pair && st.get(pair.localCandidateId), Rm = pair && st.get(pair.remoteCandidateId);
    if (!L || !Rm) return 'unknown';
    if (L.candidateType === 'relay' || Rm.candidateType === 'relay') return 'relay';
    const priv = a => !a || /\.local$/i.test(a) || /^(10\.|127\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.|::1|fe80|fd|fc)/i.test(a);
    const near = c => c.candidateType === 'host' || (c.candidateType === 'prflx' && priv(c.address || c.ip));
    return near(L) && near(Rm) ? 'lan' : 'internet';
  } catch { return 'unknown'; }
}
const NET_TXT = {lan:'Same Wi-Fi', internet:'Over the internet', relay:'Over the internet (relayed)', unknown:'Checking the network…'};
/* STUN lets two devices on different networks find each other. TURN relays the video when a network blocks a direct link.
   Set CQ_TURN in firebase-config.js to use your own relay; otherwise the free shared PeerJS relay is used. */
const peerOpts = () => ({debug:1, config:{iceServers:[
  {urls:['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478']},
  ...(window.CQ_TURN ? [].concat(window.CQ_TURN) : [{urls:['turn:eu-0.turn.peerjs.com:3478', 'turn:us-0.turn.peerjs.com:3478'], username:'peerjs', credential:'peerjsp'}])
]}});
const pairCodeFrom = s => { const m = /[#&?]cam=([A-Za-z]{4})/.exec(s || '') || /^\s*([A-Za-z]{4})\s*$/.exec(s || ''); return m ? m[1].toUpperCase() : null; };

/* the rules (Conditions and Text code) only run while a camera is on: without it the vehicle sees nothing */
const camOn = () => Source.kind !== 'none' || (typeof GCam !== 'undefined' && !!GCam.on);
const Source = {
  kind:'none', want:LS.get('src', 'laptop'), off:false, local:null, remote:null, devs:[], devIdx:0, zf:1, focus:'auto',
  show(kind){
    this.kind = kind; vid.srcObject = kind === 'laptop' ? this.local : kind === 'phone' ? this.remote : null; vid.play?.().catch(() => {});
    Engine.reset(); this.focus = 'auto'; renderSource(); if (kind !== 'none') this.applyZoom();
  },
  /* digital zoom that is still needed after the camera's own (optical / sensor) zoom */
  dz(){ const z = S.zoom || 1, f = this.kind === 'phone' ? (Link.info?.zoomF || 1) : this.kind === 'laptop' ? this.zf : 1; return Math.max(1, z/f); },
  async applyZoom(){
    if (this.kind === 'laptop') this.zf = await hwZoom(this.local?.getVideoTracks()[0], S.zoom || 1);
    else if (this.kind === 'phone') Link.send({t:'zoom', v:S.zoom || 1});
    renderSource();
  },
  zMax(){ return this.kind === 'phone' ? (Link.info?.zMax || 3) : this.kind === 'laptop' ? zMax(this.local?.getVideoTracks()[0]) : 3; },
  setZoom(z){ if (this.kind === 'none') return; S.zoom = clamp(+z || 1, 1, this.zMax()); saveS(); renderSource(); clearTimeout(this.zT); this.zT = setTimeout(() => this.applyZoom(), 120); },
  zoomStep(){ if (this.kind === 'none') return; const p = $('#zPop'); p.hidden = !p.hidden; if (!p.hidden) renderZoomPop(); },
  async focusStep(pt){
    if (this.kind === 'none') return;
    const next = pt ? 'lock' : this.focus === 'auto' ? 'lock' : 'auto';
    if (this.kind === 'phone'){ Link.send({t:'focus', mode:next, pt:pt || null}); return; }   // the phone answers with its real focus state
    const ok = await hwFocus(this.local?.getVideoTracks()[0], next, pt);
    if (!ok){ if (!pt) toast('This laptop camera focuses by itself. The browser cannot change its focus.', 'warn'); return; }
    this.focus = next; renderSource(); toast(pt ? 'Focused on that spot' : next === 'auto' ? 'Auto focus' : 'Focus locked');
  },
  /* laptop camera resolution (480p / 720p / 1080p): reopen the camera at the new size */
  async setRes(r){ S.lapRes = +r; saveS(); if (this.kind !== 'laptop') return; this.stopLocal(); await this.laptop(); const s = this.local?.getVideoTracks()[0]?.getSettings(); if (s?.width) toast(`Laptop camera: ${s.width}×${s.height}${s.height < (LAP_RES[r] || [0,0])[1] ? ' (the most this camera gives)' : ''}`, 'ok'); },
  async laptop(){
    this.want = 'laptop'; this.off = false; LS.set('src', 'laptop');
    if (!this.local){
      try {
        const vc = this.devs[this.devIdx] ? {deviceId:{exact:this.devs[this.devIdx].deviceId}} : {};
        const [rw, rh] = LAP_RES[S.lapRes] || LAP_RES[480];
        this.local = await navigator.mediaDevices.getUserMedia({audio:false, video:{...vc, width:{ideal:rw}, height:{ideal:rh}}});
        this.devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
        const cur = this.local.getVideoTracks()[0]?.getSettings().deviceId; const i = this.devs.findIndex(d => d.deviceId === cur); if (i >= 0) this.devIdx = i;
      } catch (e) { toast(e.name === 'NotAllowedError' ? 'Camera permission was blocked. Allow it in the browser settings.' : 'Camera error: ' + (e.message || e.name), 'bad'); this.local = null; renderSource(); return; }
    }
    this.show('laptop');
  },
  phone(){
    this.want = 'phone'; this.off = false; LS.set('src', 'phone');
    if (this.remote){ Link.send({t:'camOn'}); this.stopLocal(); this.show('phone'); } else { renderSource(); openPair(); }
  },
  /* camera on / off button: off stops the laptop camera, or hides the robot camera (the phone stays paired) */
  async power(){
    if (this.kind !== 'none'){
      if (['search', 'run'].includes(Mission.state) && !(await modal({title:'Turn the camera off?', text:'The mission is running. The vehicle cannot see or scan QR cards while the camera is off.', ok:'Turn off', danger:true}))) return;
      this.off = true; if (Shoot.on) Shoot.stop(); Drive.stopAll();
      if (this.kind === 'laptop') this.stopLocal();
      if (this.kind === 'phone') Link.send({t:'camOff'});          // phone stops its camera but stays connected
      this.show('none'); toast(this.remote ? 'Camera off · the vehicle camera is paused, still connected' : 'Camera off');
    } else { this.off = false; this.want === 'phone' ? this.phone() : await this.laptop(); if (this.kind !== 'none') toast('Camera on', 'ok'); }
  },
  /* quietly off (switching tabs): the laptop camera stops, the robot camera pauses and stays paired */
  camOff(){
    if (this.kind === 'none') return false;
    this.off = true; if (Shoot.on) Shoot.stop();
    if (this.kind === 'laptop') this.stopLocal();
    if (this.kind === 'phone') Link.send({t:'camOff'});
    this.show('none'); return true;
  },
  stopLocal(){ this.local?.getTracks().forEach(t => t.stop()); this.local = null; },
  async switchCam(){
    if (this.kind === 'phone'){ Link.send({t:'switch'}); return; }
    if (this.kind !== 'laptop') return;
    if (this.devs.length < 2){ toast('Only one camera found on this laptop', 'warn'); return; }
    this.devIdx = (this.devIdx + 1) % this.devs.length; this.stopLocal(); await this.laptop();
    toast((this.devs[this.devIdx]?.label || 'Camera ' + (this.devIdx + 1)).replace(/\s*\(.*\)/, ''));
  },
  setRemote(stream){
    this.remote = stream; $('#modal')._pair && $('#modal')._close?.(true);
    if (!this.off && (this.want === 'phone' || this.kind === 'none')){ this.want = 'phone'; LS.set('src', 'phone'); this.stopLocal(); this.show('phone'); }
    toast('Vehicle camera connected', 'ok'); renderSource(); renderPairStatus();
  },
  remoteLost(why){
    const was = !!this.remote; this.remote = null;
    if (this.kind === 'phone'){ if (Shoot.on) Shoot.stop(); this.show('none'); if (Drive.moving()) Drive.stopAll(); }
    if (was) toast(why || 'Vehicle camera disconnected. It reconnects when the phone is back.', 'warn');
    renderSource(); renderPairStatus();
  }
};
function renderSource(){
  const k = Source.kind, on = k !== 'none';
  $('#stEmpty').hidden = on;
  $('#emTitle').textContent = Source.off ? 'Camera is off' : 'Choose a camera';
  $('#emSub').textContent = Source.off && Source.remote ? 'The vehicle camera is paused and still connected. Press the power button to turn it back on.' : Source.off ? 'Press the power button to turn it back on, or pick a camera.' : 'Use this laptop\'s camera, or the phone on the vehicle.'; $('#det').hidden = !on; $('#pFps').hidden = !on; $('#pLat').hidden = k !== 'phone';
  const res = on && vid.videoHeight ? ` · ${vid.videoHeight}p` : '';
  $('#pSrc').innerHTML = icon(k === 'laptop' ? 'i-laptop' : k === 'phone' ? 'i-phone' : 'i-cam') + `<span>${k === 'phone' ? 'Vehicle camera' + res : k === 'laptop' ? 'Laptop camera' + res : 'No camera'}</span>`;
  $$('#srcSeg button').forEach(b => b.classList.toggle('on', b.dataset.src === (on ? k : Source.want)));
  const ph = !!Source.remote;
  $('#camChip').classList.toggle('on', ph); $('#camChipDot').dataset.s = ph ? 'ok' : Link.state === 'bad' ? 'bad' : '';
  const paused = ph && Source.off;
  $('#camChipTxt').textContent = paused ? 'Camera paused' : ph ? 'Camera live' : 'Vehicle camera';
  if (paused) $('#camChipDot').dataset.s = 'busy';
  $('[data-v="torch"]').disabled = k !== 'phone'; $('[data-v="torch"]').classList.toggle('on', !!Link.info?.torch);
  $('[data-v="switch"]').disabled = !on;
  const rs = $('#lapRes'); if (rs){ rs.closest('.resz').hidden = k === 'none'; const au = rs.querySelector('[value=auto]'); au.hidden = au.disabled = k !== 'phone';
    rs.value = k === 'phone' ? String(Link.info?.qSel || 'auto') : String(S.lapRes || 480); rs.title = k === 'phone' ? `Vehicle camera resolution (now ${Link.info?.q || '?'}p). Auto = 720p on the same Wi-Fi, else 480p` : 'Laptop camera resolution. Higher is sharper but can be slower'; }
  const pw = $('[data-v="power"]'); pw.classList.toggle('off', !on); pw.title = on ? 'Turn camera off' : 'Turn camera on';
  for (const v of ['rot', 'mirror', 'flip']) $(`[data-v="${v}"]`).classList.toggle('on', !!S[v]);
  const dz = on ? Source.dz() : 1;
  vid.style.transform = `scale(${(S.mirror ? -1 : 1)*(S.rot ? -1 : 1)*dz},${(S.flip ? -1 : 1)*(S.rot ? -1 : 1)*dz})`;
  const zo = $('#zoneOut'); if (zo) zo.textContent = fullScan() ? 'Full' : S.zone + '%'; if (zo) zo.title = isWide() ? 'Ultrawide is on: the AI checks the full height' : fullScan() ? 'Left + centre + right: the AI checks the whole picture' : '';
  const wb = $('[data-v="wide"]'), wok = k === 'phone' && !!Link.info?.wideOk; wb.classList.toggle('dim', !wok); wb.classList.toggle('on', wok && !!Link.info?.wide); wb.title = !wok ? 'Ultrawide (0.5x): needs a vehicle phone with an ultrawide lens' : Link.info?.wide ? 'Ultrawide on · click for the normal lens' : 'Ultrawide lens on the vehicle phone (0.5x)';
  $('#zoomTxt').textContent = zFmt(S.zoom || 1); if (!on) $('#zPop').hidden = true; else if (!$('#zPop').hidden) renderZoomPop(); $('[data-v="zoom"]').disabled = !on; $('[data-v="zoom"]').classList.toggle('on', (S.zoom || 1) > 1);
  const fb = $('[data-v="focus"]'); fb.disabled = !on; fb.classList.toggle('on', Source.focus === 'lock'); fb.title = Source.focus === 'lock' ? 'Focus locked · click for auto focus' : 'Auto focus · click to lock. Click the video to focus on a spot';
  const net = k === 'phone' ? Link.info?.net : null;
  if (net && net !== 'unknown'){ const n = $('#pSrc'); n.insertAdjacentHTML('beforeend', `<span class="nettag ${net === 'lan' ? 'ok' : 'net'}">${icon('i-wifi')}${net === 'lan' ? 'Same Wi-Fi' : 'Internet'}</span>`); }
  if (Page.cur === 'mission' && Mission.state === 'idle') Mission.render();
}
vid.addEventListener('resize', renderSource);
const proc = document.createElement('canvas'), pctx = proc.getContext('2d', {willReadFrequently:true});
function grab(){
  const vw = vid.videoWidth, vh = vid.videoHeight; if (!vw || Source.kind === 'none') return null;
  const k = 480/Math.max(vw, vh), W = Math.round(vw*k), H = Math.round(vh*k);
  if (proc.width !== W || proc.height !== H){ proc.width = W; proc.height = H; }
  const sx = S.rot ? -1 : 1, sy = (S.flip ? -1 : 1)*(S.rot ? -1 : 1);
  const dz = Source.dz(), cw = vw/dz, chh = vh/dz;
  pctx.setTransform(sx, 0, 0, sy, sx < 0 ? W : 0, sy < 0 ? H : 0); pctx.drawImage(vid, (vw - cw)/2, (vh - chh)/2, cw, chh, 0, 0, W, H); pctx.setTransform(1, 0, 0, 1, 0, 0);
  return proc;
}
/* Collect: the photo box is a rectangle the student moves and resizes on the picture (stored as fractions of the picture) */
const CROP_DEF = {x:.15, y:.1, w:.7, h:.68};
const cropOf = () => { const c = S.crop; return c && c.w >= .08 && c.h >= .08 && c.x >= 0 && c.y >= 0 && c.x + c.w <= 1.001 && c.y + c.h <= 1.001 ? c : CROP_DEF; };
const zoneBox = (W, H) => { const c = cropOf(), w = c.w*W, h = c.h*H; return {x:c.x*W, y:c.y*H, w, h, s:Math.max(w, h)}; };
/* ultrawide (0.5x) on the robot phone: signs end up near the top and bottom of the picture, so the AI checks the full height */
const isWide = () => (Source.kind === 'phone' && !!Link.info?.wide) || (View.cur === 'cam' && !!Cam.wide);
/* left + centre + right on the Mission: three full-height squares, so the AI covers the whole picture */
const fullScan = () => isWide() || (Page.cur !== 'collect' && (S.scan || 'wide') === 'wide');
const scanZone = (W, H) => { const s = Math.min(W, H)*(fullScan() ? 100 : S.zone)/100; return {x:(W - s)/2, y:(H - s)/2, s}; };
/* where the AI looks: one square, or left + centre + right so signs at the side of the road are seen too */
function scanBoxes(W, H){
  const c = scanZone(W, H), m = fullScan() ? 0 : Math.round(W*.02), L = {x:m, y:c.y, s:c.s}, Rt = {x:W - c.s - m, y:c.y, s:c.s};
  const mode = S.scan || 'wide';
  const t = c.s*.6, T = {x:(W - t)/2, y:c.y + (c.s - t)*.6, s:t};
  if (mode === 'left') return [L]; if (mode === 'right') return [Rt]; if (mode === 'center' || W - c.s < c.s*.25) return [c, T];
  return [L, c, Rt, T];
}
/* run the AI on each box and keep the most confident sign (falls back to the centre box) */
function classifyBoxes(classify, f, boxes, gray){
  let best = null, base = null;
  const mid = boxes.length > 2 ? boxes[1] : boxes[0], dets = AI.objects(f);
  for (const b of boxes){
    const fb = focusIn(dets, b, f.width, f.height) || b;                 // the object itself, not the floor around it
    const r = classify(AI.embed(f, fb), gray ? AI.embed(f, fb, true) : null); if (!r) continue;
    const sb = fb.w ? {x:fb.sx, y:fb.sy, s:fb.s} : fb;                    // square for the highlight on screen
    if (b === mid) base = {r, b:sb}; if (r.c && (!best || r.conf > best.r.conf)) best = {r, b:sb};
  }
  return best || base || {r:null, b:mid};
}

/* =====================================================================
   WI-FI LINK (laptop side) · WebRTC via PeerJS
   ===================================================================== */
const newCode = () => Array.from({length:4}, () => 'ABCDEFGHJKMNPQRSTUVWXYZ'[Math.floor(Math.random()*23)]).join('');
/* the code is kept for this browser tab only: a refresh reconnects, a new day / new team is asked again */
const tabCode = {
  get(){ try { return sessionStorage.getItem('cq.code') || ''; } catch { return ''; } },
  set(c){ try { c ? sessionStorage.setItem('cq.code', c) : sessionStorage.removeItem('cq.code'); } catch {} }
};
const Link = {
  peer:null, owner:null, code:tabCode.get(), maxTries:8, conn:null, call:null, state:'off', rtt:null, info:null, retryT:0, onAck:null,
  url(){ return location.href.split('#')[0] + '#cam=' + this.code; },
  start(){
    clearTimeout(this.retryT); if (!this.code) return;                 // no code entered yet: no phone can connect
    tabCode.set(this.code);
    try { this.peer?.destroy(); } catch {}
    if (!window.Peer){ this.state = 'bad'; renderPairStatus('The Wi-Fi link library did not load. Check the internet connection.'); return; }
    this.state = 'busy'; renderPairStatus();
    const p = this.peer = new Peer(PEER_PREFIX + this.code.toLowerCase(), peerOpts());
    p.on('open', () => { if (p === this.peer){ this.idTries = 0; this.state = 'ready'; renderPairStatus(); renderSource(); } });
    p.on('error', e => {
      if (p !== this.peer) return;
      if (e.type === 'unavailable-id'){ try { p.destroy(); } catch {} this.state = 'busy'; renderPairStatus(); if ((this.idTries = (this.idTries || 0) + 1) > this.maxTries){ this.codeTaken(); return; } this.retryT = setTimeout(() => this.start(), 2500); return; }
      if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)){ this.state = 'bad'; renderPairStatus('Cannot reach the pairing service. Retrying…'); renderSource(); this.retryT = setTimeout(() => this.start(), 5000); return; }
      console.warn('peer', e.type, e);
    });
    p.on('disconnected', () => { if (p === this.peer && !p.destroyed) setTimeout(() => { try { p.reconnect(); } catch {} }, 1500); });
    p.on('call', call => {
      if (!this.accept(call)){ setTimeout(() => { try { call.close(); } catch {} }, 1500); return; }
      if (this.call && this.call !== call){ try { this.call.close(); } catch {} }
      this.call = call; this.seen = performance.now(); call.answer();
      call.on('stream', s => { if (this.call === call){ this.seen = performance.now(); Source.setRemote(s); } });
      call.on('close', () => { if (this.call === call){ this.call = null; Source.remoteLost(); } });
      const pc = call.peerConnection;
      pc?.addEventListener('iceconnectionstatechange', () => { if (['failed', 'closed'].includes(pc.iceConnectionState) && this.call === call){ this.call = null; Source.remoteLost(); } });
    });
    p.on('connection', conn => {
      if (!this.accept(conn)){ conn.on('open', () => { conn.send({t:'busy'}); setTimeout(() => { try { conn.close(); } catch {} }, 1000); }); return; }
      if (this.conn && this.conn !== conn){ try { this.conn.close(); } catch {} }
      this.conn = conn;
      conn.on('data', d => { if (this.conn === conn) this.onData(d); });
      conn.on('open', () => { this.seen = performance.now(); if (Source.off && Source.want === 'phone') conn.send({t:'camOff'}); renderSource(); renderSend(); });
      conn.on('close', () => { if (this.conn === conn){ this.conn = null; this.rtt = null; renderSource(); renderSend(); } });
    });
  },
  /* one laptop = one phone: while a phone is connected, any other phone is refused. The same phone may always come back */
  accept(c){
    const dev = c.metadata?.dev || c.peer;
    if (this.owner && this.owner !== dev && performance.now() - (this.seen || 0) < 6000) return false;
    if (this.owner !== dev) this.seen = performance.now();
    this.owner = dev; return true;
  },
  /* another laptop has this code: never share it, ask for a different one */
  codeTaken(){
    const old = this.code, m = $('#modal'), open = !m.hidden && m._pair;
    this.peer = null; this.code = ''; this.idTries = 0; this.state = 'off'; tabCode.set('');
    toast(`Code ${old} is already used by another laptop. Enter a different code.`, 'bad'); renderSource();
    if (open){ m._close?.(false); setTimeout(openPair, 0); }
  },
  /* the organisers / team can pick their own 4-letter code */
  setCode(c){
    c = (c || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (c.length !== 4){ toast('The code must be exactly 4 letters (A to Z)', 'warn'); return false; }
    if (c === this.code){ if (!this.peer) this.start(); return true; }
    if (Source.remote && !confirm(`The vehicle camera is connected with code ${this.code}. Changing the code disconnects it. Continue?`)) return false;
    clearTimeout(this.retryT); this.idTries = 0; this.maxTries = 2; this.code = c;
    if (Source.remote || this.call) this.drop(`Pairing code changed to ${c}. Reconnect the phone with the new code.`);
    this.start(); return true;
  },
  newCode(){ this.idTries = 0; this.maxTries = 2; this.code = newCode(); this.drop(); this.start(); },
  send(o){ if (this.conn?.open) this.conn.send(o); },
  /* the phone went away (screen off, browser closed, out of range): drop it right away */
  drop(why){
    const c = this.call, k = this.conn; this.call = null; this.conn = null; this.owner = null; this.rtt = null; this.info = null;
    try { c?.close(); } catch {} try { k?.close(); } catch {}
    if (Source.remote) Source.remoteLost(why); else { renderSource(); renderPairStatus(); }
    renderSend();
  },
  onData(d){
    if (!d || typeof d !== 'object') return;
    this.seen = performance.now();
    if (d.t === 'bye'){ this.drop('Vehicle camera phone was switched off. Disconnected.'); return; }
    if (d.t === 'ping') this.send({t:'pong', ts:d.ts});
    else if (d.t === 'rtt'){ this.rtt = d.v; $('#pLat').textContent = Math.round(d.v) + ' ms'; }
    else if (d.t === 'info'){
      const was = this.info?.net; this.info = d;
      if (this.qWant && d.h){ const w = this.qWant; this.qWant = null; toast(`Vehicle camera: ${d.w}×${d.h}${w !== 'auto' && d.h < +w ? ` (the most this phone gives is ${d.h}p)` : ''}`, 'ok'); }
      if (d.zoom && d.zoom !== S.zoom){ S.zoom = d.zoom; saveS(); }
      if (d.focus && d.focus !== Source.focus){ Source.focus = d.focus; if (was !== undefined) toast(d.focus === 'lock' ? 'Vehicle camera focus locked' : 'Vehicle camera auto focus'); }
      if (d.net && d.net !== was && d.net !== 'unknown') d.net === 'lan' ? toast(`Vehicle camera on the same Wi-Fi · ${d.q}p HD`, 'ok') : toast(`Vehicle camera connected over the internet · ${d.q}p`, 'ok');
      renderSource(); renderPairStatus();
    }
    else if (d.t === 'note') toast(d.text, 'warn');
    else if (d.t === 'modelAck'){ this.onAck?.(d); }
  }
};
/* heartbeat: the phone pings every 2 s. If nothing arrives for 6 s, the phone is off or gone */
setInterval(() => { if (Source.remote && performance.now() - (Link.seen || 0) > 6000) Link.drop('Vehicle camera phone stopped responding. Disconnected.'); }, 1500);
/* Vehicle cam: first ask for the code, then show the QR for the phone */
async function openPair(){ if (await askCode()) showPair(); }
function askCode(){
  return modal({title:'Enter your vehicle camera code', ok:'', cancel:'Cancel', text:'Type <b>4 letters</b> for your team. Your phone must use the <b>same code</b>, so it cannot connect to another team\'s laptop.', extra:`
    <div class="codeedit" style="margin-top:.9rem;flex-wrap:wrap"><input class="inp" id="askIn" maxlength="4" placeholder="ABCD" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Vehicle camera code"><button class="btn btn--brand" id="askGo">Continue</button><button class="btn btn--ghost btn--sm" id="askRnd">Make a code for me</button></div>
    <p class="hint" style="margin-top:.6rem">Every team needs a different code.</p>`,
    onOpen:m => { m._pair = true;
      const inp = $('#askIn'), go = () => { if (Link.setCode(inp.value)) m._close?.(true); else inp.focus(); };
      inp.value = Link.code; setTimeout(() => { inp.focus(); inp.select(); }, 50);
      $('#askGo').onclick = go; $('#askRnd').onclick = () => { inp.value = newCode(); inp.focus(); };
      inp.addEventListener('input', () => { inp.value = inp.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); go(); } });
    }}).then(v => { $('#modal')._pair = false; return v && !Source.remote; });
}
function showPair(){
  modal({title:'Connect the vehicle camera', ok:'', cancel:'Close', wide:true, text:'The phone connects with this code from <b>any Wi-Fi or mobile data</b>. The same Wi-Fi as this laptop gives the sharpest, fastest video.', extra:`
    <div class="pair"><div class="qrbox" id="pairQr"></div><div>
      <small class="hint">Pairing code</small><div class="paircode" id="pairCode">${Link.code}</div>
      <div class="row wrap" style="margin-top:.5rem"><span class="tag" id="peerTag"></span><button class="btn btn--sm" id="copyLink">${icon('i-copy')}Copy link</button><button class="btn btn--sm btn--ghost" id="editCodeBtn">${icon('i-edit')}Change code</button><button class="btn btn--sm btn--ghost" id="newCodeBtn">Random</button></div>
      <div class="codeedit" id="codeEdit" hidden><input class="inp" id="codeIn" maxlength="4" placeholder="ABCD" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="New pairing code"><button class="btn btn--sm btn--dark" id="codeSet">Save</button><button class="btn btn--sm btn--ghost" id="codeCancel">Cancel</button></div>
      <ol class="psteps"><li><span>Turn on Wi-Fi or mobile data on the phone</span></li><li><span>Scan this QR with the phone camera, <b>or</b> open this page on the phone → <b>I'm the vehicle camera</b> → <b>Scan laptop QR</b></span></li><li><span>Mount the phone on the vehicle, camera facing forward</span></li></ol><p class="hint" style="margin-top:.4rem">No QR reader? Type the code instead.</p>
    </div></div>
    <p class="hint" id="fileWarn" style="margin-top:.8rem;color:var(--sun-d)" ${location.protocol === 'file:' ? '' : 'hidden'}><b>Heads-up:</b> this page is opened as a local file, so the phone cannot open the QR link. Host it on an https:// site, or just type the code on the phone.</p>`,
    onOpen:m => { m._pair = true; renderPairStatus();
      $('#copyLink').onclick = async () => { try { await navigator.clipboard.writeText(Link.url()); toast('Link copied', 'ok'); } catch { toast(Link.url()); } };
      $('#newCodeBtn').onclick = () => { Link.newCode(); renderPairStatus(); };
      const ed = $('#codeEdit'), inp = $('#codeIn');
      const openEd = on => { ed.hidden = !on; if (on){ inp.value = Link.code; inp.focus(); inp.select(); } };
      const save = () => { const c = inp.value; if (Link.setCode(c)){ openEd(false); renderPairStatus(); toast(`Pairing code is now ${Link.code}. Use it on the phone.`, 'ok'); } };
      $('#editCodeBtn').onclick = () => openEd(ed.hidden);
      $('#codeCancel').onclick = () => openEd(false);
      $('#codeSet').onclick = save;
      inp.addEventListener('input', () => { inp.value = inp.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4); });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); save(); } else if (e.key === 'Escape'){ e.stopPropagation(); openEd(false); } });
    }}).then(() => { $('#modal')._pair = false; });
}
function renderPairStatus(msg){
  const q = $('#pairQr'); if (!q) return;
  const st = Link.state, tag = $('#peerTag');
  $('#pairCode').textContent = Link.code;
  const sure = Source.remote || st === 'ready';                        // the QR shows only once the code is really ours
  if (!sure) q.innerHTML = `<small class="hint" style="text-align:center">${st === 'bad' ? 'Offline' : 'Checking the code…'}</small>`;
  else if (window.qrcode){ const g = qrcode(0, 'M'); g.addData(Link.url()); g.make(); q.innerHTML = g.createSvgTag({cellSize:4, margin:1, scalable:true}); }
  tag.className = 'tag ' + (Source.remote ? 'ok' : st === 'ready' ? 'sky' : st === 'bad' ? 'bad' : 'warn');
  const nt = Source.remote && Link.info?.net && Link.info.net !== 'unknown' ? ` · ${NET_TXT[Link.info.net]}` : '';
  tag.innerHTML = `<span class="dot" data-s="${Source.remote || st === 'ready' ? 'ok' : st === 'bad' ? 'bad' : 'busy'}"></span>${Source.remote ? 'Phone streaming' + nt : st === 'ready' ? 'Waiting for the phone' : st === 'bad' ? esc(msg || 'Offline') : 'Starting…'}`;
}

/* =====================================================================
   VEHICLE CAMERA (phone side)
   ===================================================================== */
/* a random id for this phone, so the laptop knows the same phone is coming back */
const camDev = LS.get('camDev', null) || Array.from({length:4}, () => Math.random().toString(36).slice(2, 7)).join(''); LS.set('camDev', camDev);
const Cam = {
  stream:null, facing:'environment', torch:false, qSel:LS.get('camQSel', 'auto'), q:'480', net:'unknown', zoom:1, zoomF:1, focus:'auto', wide:LS.get('camWide', false), wideHow:undefined, wideDev:null, wideMin:1, scanning:false, peer:null, conn:null, call:null, code:'', joined:false, retryT:0, pingT:0, wake:null, model:null, detT:0,
  async open(){
    this.stream?.getTracks().forEach(t => t.stop());
    this.q = this.qSel !== 'auto' ? this.qSel : this.net === 'lan' ? '720' : '480';   // same Wi-Fi = HD automatically
    const [w, h] = {480:[640, 480], 720:[1280, 720], 1080:[1920, 1080]}[this.q];
    const back = this.facing === 'environment', lens = back && this.wide && this.wideHow === 'lens' && this.wideDev;
    const vc = lens ? {deviceId:{exact:this.wideDev}} : {facingMode:{ideal:this.facing}};
    try { this.stream = await navigator.mediaDevices.getUserMedia({audio:false, video:{...vc, width:{ideal:w}, height:{ideal:h}, frameRate:{ideal:24, max:30}}}); }
    catch (e) { if (lens){ this.wide = false; this.wideHow = null; LS.set('camWide', false); toast('The ultrawide lens could not be opened', 'warn'); return this.open(); } this.stream = null; camStatus('bad', 'Camera blocked', e.name === 'NotAllowedError' ? 'Allow the camera for this page in the browser settings' : (e.message || e.name)); return false; }
    const v = $('#camLocal'); v.srcObject = this.stream; v.play().catch(() => {}); v.style.transform = this.facing === 'user' ? 'scaleX(-1)' : '';
    this.torch = false; this.renderTools();
    const tr = this.stream.getVideoTracks()[0]; this.zMax = zMax(tr); const snd = this.call?.peerConnection?.getSenders?.().find(s => s.track?.kind === 'video' || s.track === null);
    if (snd && tr) await snd.replaceTrack(tr).catch(e => console.warn(e));
    if (back && this.wideHow === undefined){ await this.detectWide(tr); if (this.wide && this.wideHow === 'lens') return this.open(); }
    if (back && this.wide && !this.wideHow){ this.wide = false; LS.set('camWide', false); }
    if (back && this.wide && this.wideHow === 'zoom'){ this.zoom = 1; this.zoomF = 1; try { await tr.applyConstraints({advanced:[{zoom:this.wideMin}]}); } catch {} }
    else if (this.zoom > 1) this.zoomF = await hwZoom(tr, this.zoom); else this.zoomF = 1;
    if (this.focus === 'lock') await hwFocus(tr, 'lock');
    this.setBitrate(); this.renderTools(); this.sendInfo(); return true;
  },
  async join(code){
    code = (code || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    if (code.length !== 4){ toast('Type the 4-letter code shown on the laptop', 'warn'); return; }
    if (this.asleep) return;
    this.code = code; this.joined = true; $('#camJoin').hidden = true;
    if (!this.stream && !(await this.open())){ $('#camJoin').hidden = false; this.joined = false; return; }
    this.keepAwake();
    if (!window.Peer){ camStatus('bad', 'Link library missing', 'Check the internet connection and reload'); return; }
    camStatus('busy', 'Connecting…', 'Looking for laptop ' + code);
    try { this.peer?.destroy(); } catch {}
    const p = this.peer = new Peer(peerOpts());
    p.on('open', () => { if (p === this.peer) this.connect(); });
    p.on('error', e => {
      if (p !== this.peer) return;
      if (e.type === 'peer-unavailable'){ camStatus('busy', 'Laptop not found yet', `Is the app open on the laptop with code ${this.code}? Retrying…`); this.retry(); }
      else if (['network', 'server-error', 'socket-error', 'socket-closed'].includes(e.type)){ camStatus('bad', 'No internet for pairing', 'Retrying…'); setTimeout(() => this.joined && this.join(this.code), 4000); }
      else console.warn(e);
    });
    p.on('disconnected', () => { if (p === this.peer && !p.destroyed) setTimeout(() => { try { p.reconnect(); } catch {} }, 1500); });
  },
  connect(){
    clearTimeout(this.retryT);
    if (!this.joined || this.asleep || !this.peer || this.peer.destroyed) return;
    const id = PEER_PREFIX + this.code.toLowerCase();
    const oc = this.conn, ok = this.call; this.conn = this.call = null; this.linkUp = false;   // forget the old link first, so closing it does not start another retry
    try { oc?.close(); } catch {} try { ok?.close(); } catch {}
    const conn = this.conn = this.peer.connect(id, {reliable:true, metadata:{dev:camDev}});
    conn.on('open', () => { this.sendInfo(); this.startPing(); });
    conn.on('data', d => this.onCmd(d));
    conn.on('close', () => { if (this.conn === conn) this.lost(); });
    const call = this.call = this.peer.call(id, this.stream, {metadata:{dev:camDev}});
    if (!call){ this.retry(); return; }
    call.on('close', () => { if (this.call === call) this.lost(); });
    const pc = call.peerConnection;
    pc?.addEventListener('iceconnectionstatechange', () => {
      if (this.call !== call) return; const s = pc.iceConnectionState;
      if (s === 'connected' || s === 'completed'){ this.linkUp = true; if (this.paused) camStatus('busy', 'Camera paused', `Still connected to laptop ${this.code}`); else { this.okStatus(); $('#camLive').hidden = false; } setTimeout(() => this.checkNet(pc), 600); }
      else if (s === 'failed') this.lost();
      else if (s === 'disconnected') setTimeout(() => { if (this.call === call && pc.iceConnectionState === 'disconnected') this.lost(); }, 3000);   // short internet hiccups heal by themselves
    });
  },
  /* which way the video goes: same Wi-Fi (direct, HD) or through the internet */
  async checkNet(pc){
    const n = await netType(pc); if (this.call?.peerConnection !== pc) return;
    const changed = n !== this.net; this.net = n;
    if (changed && this.qSel === 'auto' && !this.paused && (n === 'lan' ? '720' : '480') !== this.q) await this.open();
    this.setBitrate(); this.sendInfo(); if (!this.paused) this.okStatus();
  },
  setBitrate(){
    const snd = this.call?.peerConnection?.getSenders?.().find(s => s.track?.kind === 'video'); if (!snd?.getParameters) return;
    const p = snd.getParameters(); if (!p.encodings?.length) p.encodings = [{}];
    p.encodings[0].maxBitrate = this.net === 'lan' ? {480:1500000, 720:3500000, 1080:6000000}[this.q] : {480:900000, 720:1800000, 1080:3000000}[this.q];
    p.encodings[0].scaleResolutionDownBy = 1;
    if (this.qSel !== 'auto') p.degradationPreference = 'maintain-resolution';   // a picked resolution stays; the frame rate drops instead
    snd.setParameters(p).catch(() => {});
  },
  okStatus(){ const lan = this.net === 'lan'; camStatus('ok', lan ? `Same Wi-Fi · HD ${this.q}p` : this.net === 'unknown' ? 'Streaming to the laptop' : `Over the internet · ${this.q}p`, this.net === 'unknown' ? `Laptop ${this.code} · ${this.q}p` : `Laptop ${this.code} · keep this screen on`); },
  note(t){ toast(t, 'warn'); this.conn?.open && this.conn.send({t:'note', text:t}); },
  /* does this phone have an ultrawide view? a separate "Ultra Wide" back lens, or a camera that zooms out below 1x */
  async detectWide(tr){
    this.wideHow = null; this.wideDev = null; this.wideMin = 1;
    try {
      const cur = tr.getSettings?.().deviceId, ds = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
      const uw = ds.find(d => d.deviceId !== cur && /ultra ?wide|ultrawide|0[.,]5 ?x/i.test(d.label) && !/front|user|selfie/i.test(d.label));
      if (uw){ this.wideHow = 'lens'; this.wideDev = uw.deviceId; return; }
    } catch {}
    const z = tr.getCapabilities?.().zoom;
    if (z && z.min < .95){ this.wideHow = 'zoom'; this.wideMin = z.min; }
  },
  async setWide(on){
    if (this.paused) return;
    if (this.facing !== 'environment'){ this.note('Ultrawide works with the back camera only'); return; }
    if (on && !this.wideHow){ toast('This phone does not let the browser use its ultrawide lens. Try Chrome, or stand the phone further back.', 'warn'); return; }
    this.wide = !!on; LS.set('camWide', this.wide); if (this.wide) this.zoom = 1;
    await this.open(); this.renderTools(); this.sendInfo();
    toast(this.wide ? 'Ultrawide 0.5x · sees more of the track' : 'Normal lens 1x');
  },
  async setZoom(z){
    if (this.paused) return; z = clamp(+z || 1, 1, this.zMax || 3);
    if (this.wide && z > 1){ this.wide = false; LS.set('camWide', false); this.zoom = z; await this.open(); return; }
    this.zoom = z;
    this.zoomF = await hwZoom(this.stream?.getVideoTracks()[0], this.zoom);
    this.renderTools(); this.sendInfo();
  },
  async setFocus(mode, pt){
    if (this.paused) return;
    const ok = await hwFocus(this.stream?.getVideoTracks()[0], mode, pt);
    if (!ok){ this.note('This phone camera does not let the browser change focus. It uses auto focus.'); this.focus = 'auto'; }
    else this.focus = mode;
    this.renderTools(); this.sendInfo();
  },
  /* scan the pairing QR on the laptop screen: no typing */
  async scan(){
    if (!window.jsQR){ toast('The QR reader did not load. Type the code instead.', 'warn'); $('#camType').open = true; return; }
    this.facing = 'environment';
    if (!this.stream && !(await this.open())) return;
    $('#camJoin').hidden = true; $('#camScan').hidden = false; this.scanning = true;
    const cv = document.createElement('canvas'), x = cv.getContext('2d', {willReadFrequently:true}), v = $('#camLocal'); let warned = false;
    while (this.scanning){
      if (v.videoWidth){
        const k = 720/Math.max(v.videoWidth, v.videoHeight); cv.width = Math.round(v.videoWidth*k); cv.height = Math.round(v.videoHeight*k); x.drawImage(v, 0, 0, cv.width, cv.height);
        const q = jsQR(x.getImageData(0, 0, cv.width, cv.height).data, cv.width, cv.height), code = q && pairCodeFrom(q.data);
        if (code){ this.scanning = false; $('#camScan').hidden = true; beep(990, .08); $('#camCode').value = code; this.join(code); return; }
        if (q && !warned){ warned = true; toast('That is not the laptop pairing QR', 'warn'); }
      }
      await sleep(150);
    }
  },
  stopScan(){ this.scanning = false; $('#camScan').hidden = true; if (!this.joined){ $('#camJoin').hidden = false; this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; } },
  /* screen switched off / app hidden: tell the laptop, release the camera, stop retrying */
  sleep(){
    if (!this.joined || this.asleep) return;
    this.asleep = true; clearTimeout(this.retryT); clearInterval(this.pingT);
    try { this.conn?.open && this.conn.send({t:'bye'}); } catch {}
    const c = this.call, k = this.conn; this.call = null; this.conn = null;
    setTimeout(() => { try { c?.close(); } catch {} try { k?.close(); } catch {} }, 150);   // let the bye message go out first
    this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; $('#camLocal').srcObject = null;
    $('#camLive').hidden = true; camStatus('busy', 'Disconnected', 'The screen was turned off');
  },
  /* screen back on: camera on again and reconnect to the same laptop */
  async wakeUp(){
    if (!this.joined || !this.asleep) return;
    this.asleep = false; this.paused = false; $('#camPaused').hidden = true;
    camStatus('busy', 'Reconnecting…', 'Looking for laptop ' + this.code);
    if (!(await this.open())) return;
    this.keepAwake();
    if (!this.peer || this.peer.destroyed) this.join(this.code); else this.connect();
  },
  lost(){ if (this.asleep) return; $('#camLive').hidden = true; clearInterval(this.pingT); if (this.joined){ this.linkUp ? camStatus('busy', 'Reconnecting…', 'Connection to the laptop dropped') : camStatus('busy', 'Could not connect yet', 'Retrying… If this goes on, try another network or the same Wi-Fi'); this.retry(); } },
  retry(){ clearTimeout(this.retryT); this.retryT = setTimeout(() => this.connect(), 2500); },
  startPing(){ clearInterval(this.pingT); this.pingT = setInterval(() => { if (this.conn?.open) this.conn.send({t:'ping', ts:performance.now()}); }, 2000); },
  onCmd(d){
    if (!d) return;
    if (d.t === 'busy'){ const c = this.code; this.leave(); toast(`Laptop ${c} already has another phone. Check your team's code.`, 'bad'); return; }
    if (d.t === 'pong'){ const r = performance.now() - d.ts; $('#camRtt').textContent = Math.round(r) + ' ms'; this.conn?.open && this.conn.send({t:'rtt', v:r}); }
    else if (d.t === 'camOff') this.pause();
    else if (d.t === 'camOn') this.resume();
    else if (d.t === 'switch') this.tool('switch');
    else if (d.t === 'torch') this.tool('torch');
    else if (d.t === 'model') this.setModel(d);
    else if (d.t === 'zoom') this.setZoom(d.v);
    else if (d.t === 'wide') this.setWide(d.v);
    else if (d.t === 'q'){ if (['auto', '480', '720', '1080'].includes(d.v)){ this.qSel = d.v; LS.set('camQSel', d.v); this.open().then(() => { this.okStatus(); this.sendInfo(); }); } }
    else if (d.t === 'hornVol') LS.set('hornVol', d.v);
    else if (d.t === 'focus') this.setFocus(d.mode, d.pt);
  },
  /* the trained model sent from the laptop: the phone shows its own live labels */
  async setModel(d){
    try {
      const buf = x => x instanceof ArrayBuffer ? x : x.buffer.slice(x.byteOffset, x.byteOffset + x.byteLength);   // PeerJS may deliver a typed array
      const q = new Int8Array(buf(d.E)), E = new Float32Array(d.n*1024);
      for (let i = 0; i < d.n; i++) E.set(dequant(q.subarray(i*1024, i*1024 + 1024)), i*1024);
      this.model = {cls:d.cls, n:d.n, E, ci:new Int16Array(buf(d.ci)), g:d.g ? new Uint8Array(buf(d.g)) : null, at:d.at};
      this.conn?.open && this.conn.send({t:'modelAck', n:d.n, at:d.at});
      const objs = d.cls.filter(c => !c.bg).length;
      $('#camModel').hidden = false; $('#camModel').textContent = `AI · ${objs} objects`; $('#camDet').hidden = false;
      toast(`AI model received: ${objs} objects`, 'ok');
      await AI.init(); if (AI.ready && !this.detT) this.detLoop();
    } catch (e) { console.warn(e); toast('Could not read the model', 'bad'); }
  },
  async detLoop(){
    this.detT = 1; const cv = document.createElement('canvas'), x = cv.getContext('2d');
    while (View.cur === 'cam' && this.model){
      const v = $('#camLocal');
      if (v.videoWidth){
        const k = 360/Math.max(v.videoWidth, v.videoHeight); cv.width = Math.round(v.videoWidth*k); cv.height = Math.round(v.videoHeight*k); x.drawImage(v, 0, 0, cv.width, cv.height);
        const r = classifyBoxes((e, eg) => classifyWith(this.model, e, 1, eg), cv, scanBoxes(cv.width, cv.height), !!this.model.g?.some(x => x)).r;
        $('#camDetDot').style.background = r?.c ? r.c.color : 'var(--faint)'; $('#camDetName').textContent = r?.c ? r.c.name : 'Looking…'; $('#camDetPct').textContent = r?.c ? Math.round(r.conf*100) + '%' : '';
      }
      await sleep(300);
    }
    this.detT = 0;
  },
  sendInfo(){ if (this.conn?.open) this.conn.send({t:'info', facing:this.facing, torch:this.torch, q:this.q, qSel:this.qSel, w:this.stream?.getVideoTracks()[0]?.getSettings().width || 0, h:this.stream?.getVideoTracks()[0]?.getSettings().height || 0, zMax:this.zMax || 3, paused:!!this.paused, net:this.net, zoom:this.zoom, zoomF:this.zoomF, focus:this.focus, wide:!!this.wide, wideOk:this.facing === 'environment' && !!this.wideHow}); },
  /* the laptop switched the camera off: release the camera, keep the Wi-Fi link */
  pause(){
    if (this.paused) return;
    this.paused = true;
    this.stream?.getTracks().forEach(t => t.stop());
    $('#camLocal').srcObject = null; $('#camPaused').hidden = false; $('#camLive').hidden = true; $('#camDet').hidden = true;
    camStatus('busy', 'Camera paused', `Still connected to laptop ${this.code}`);
    this.sendInfo();
  },
  async resume(){
    if (!this.paused) return;
    this.paused = false;
    if (await this.open()){
      $('#camPaused').hidden = true; $('#camLive').hidden = false; $('#camDet').hidden = !this.model;
      this.okStatus(); toast('Camera back on', 'ok');
    }
  },
  async tool(a){
    if (this.paused && a !== 'full'){ toast('The camera is paused from the laptop', 'warn'); return; }
    if (a === 'switch'){ this.facing = this.facing === 'environment' ? 'user' : 'environment'; await this.open(); toast(this.facing === 'user' ? 'Front camera' : 'Back camera'); }
    else if (a === 'torch'){
      const tr = this.stream?.getVideoTracks()[0], caps = tr?.getCapabilities?.() || {};
      if (!caps.torch){ toast('This camera has no torch the browser can use', 'warn'); return; }
      this.torch = !this.torch; try { await tr.applyConstraints({advanced:[{torch:this.torch}]}); } catch { this.torch = false; }
      this.renderTools(); this.sendInfo();
    }
    else if (a === 'quality'){ const o = ['auto', '480', '720', '1080']; this.qSel = o[(o.indexOf(this.qSel) + 1) % o.length]; LS.set('camQSel', this.qSel); await this.open(); this.okStatus(); toast(this.qSel === 'auto' ? `Quality auto (${this.q}p${this.net === 'lan' ? ', same Wi-Fi' : ''})` : `Stream quality ${this.q}p`); }
    else if (a === 'zoom'){ const st = zSteps(this.zMax || 3), i = st.findIndex(v => v > this.zoom + .01); await this.setZoom(i < 0 ? 1 : st[i]); toast(`Zoom ${zFmt(this.zoom)}`); }
    else if (a === 'wide') await this.setWide(!this.wide);
    else if (a === 'horn') {}   // the horn is the buzzer on the vehicle now
    else if (a === 'focus'){ await this.setFocus(this.focus === 'auto' ? 'lock' : 'auto'); toast(this.focus === 'lock' ? 'Focus locked' : 'Auto focus'); }
    else if (a === 'full'){ document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => {}); }
  },
  renderTools(){
    $('#camQ').textContent = this.qSel === 'auto' ? 'AUTO' : this.q + 'p'; $('[data-ct="torch"]').classList.toggle('on', this.torch);
    const wb = $('[data-ct="wide"]'); wb.hidden = this.facing !== 'environment'; wb.classList.toggle('dim', !this.wideHow); wb.classList.toggle('on', !!this.wide);
    $('#camZ').textContent = zFmt(this.zoom); $('[data-ct="zoom"]').classList.toggle('on', this.zoom > 1); $('[data-ct="focus"]').classList.toggle('on', this.focus === 'lock');
    const dz = Math.max(1, this.zoom/(this.zoomF || 1)), v = $('#camLocal'); v.style.transform = `${this.facing === 'user' ? 'scaleX(-1) ' : ''}scale(${dz})`;
  },
  async keepAwake(){ try { this.wake = await navigator.wakeLock?.request('screen'); } catch {} },
  leave(){ this.scanning = false; $('#camScan').hidden = true; this.joined = false; this.paused = false; this.asleep = false; $('#camPaused').hidden = true; clearTimeout(this.retryT); clearInterval(this.pingT); try { this.call?.close(); this.conn?.close(); this.peer?.destroy(); } catch {} this.call = this.conn = this.peer = null; this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; this.wake?.release?.(); this.wake = null;
    $('#camLocal').srcObject = null; $('#camLive').hidden = true; $('#camDet').hidden = true; $('#camJoin').hidden = false; camStatus('', 'Not connected', 'Enter the code from the laptop'); clearCamCode(); }
};
/* status pill: shows the details for a few seconds when something changes, then shrinks to one short line. Problems stay open */
let camStatT = 0, camIdleT = 0;
function camStatOpen(on){
  clearTimeout(camStatT); $('#camStat').classList.toggle('open', on);
  if (on && $('#camDot').dataset.s === 'ok') camStatT = setTimeout(() => $('#camStat').classList.remove('open'), 3500);
}
function camStatus(s, title, sub){
  const changed = $('#camDot').dataset.s !== s || $('#camState').textContent !== title;
  $('#camDot').dataset.s = s; $('#camState').textContent = title; $('#camSub').textContent = sub;
  if (s !== 'ok') $('#camRtt').textContent = '';
  if (changed){ camStatOpen(true); camPoke(); }
}
/* while streaming, the buttons fade away after 5 s so the picture is clear. A tap brings them back */
function camPoke(){
  clearTimeout(camIdleT); $('#vCam').classList.remove('idle');
  camIdleT = setTimeout(() => { if (Cam.joined && !Cam.paused && $('#camDot').dataset.s === 'ok') $('#vCam').classList.add('idle'); }, 5000);
}
$('#vCam').addEventListener('click', camPoke);
$('#camStat').onclick = () => camStatOpen(!$('#camStat').classList.contains('open'));
document.addEventListener('visibilitychange', () => { if (!Cam.joined) return; document.hidden ? Cam.sleep() : Cam.asleep ? Cam.wakeUp() : Cam.keepAwake(); });
window.addEventListener('pagehide', () => Cam.sleep());
document.addEventListener('change', e => { if (e.target.id !== 'lapRes') return; const v = e.target.value;
  if (Source.kind === 'phone'){ Link.qWant = v; Link.send({t:'q', v}); toast(v === 'auto' ? 'Vehicle camera: auto resolution…' : `Asking the phone for ${v}p…`);
    clearTimeout(Link.qT); Link.qT = setTimeout(() => { if (Link.qWant){ Link.qWant = null; toast('The phone did not answer. Reload the camera page on the phone (it may have the old version), then try again.', 'warn'); } }, 6000); }
  else if (v !== 'auto') Source.setRes(v); });

/* zoom pop-up in the camera bar: a slider up to the camera's own max zoom (some phones go to 10x or more) */
function renderZoomPop(){
  const p = $('#zPop'), max = Source.zMax(), z = S.zoom || 1, r = $('#zR');
  r.max = max; r.value = z; $('#zV').textContent = zFmt(z); $('#zMx').textContent = `max ${zFmt(max)}`;
  $('#zQ').innerHTML = zSteps(max).map(v => `<button data-zq="${v}" class="${Math.abs(v - z) < .01 ? 'on' : ''}">${zFmt(v)}</button>`).join('');
}
document.addEventListener('input', e => { if (e.target.id === 'zR') Source.setZoom(e.target.value); });
document.addEventListener('click', e => { const q = e.target.closest('[data-zq]'); if (q){ Source.setZoom(q.dataset.zq); return; }
  const p = $('#zPop'); if (p && !p.hidden && !e.target.closest('#zPop,[data-v="zoom"]')) p.hidden = true; });

/* portrait warning: the vehicle phone should lie sideways (landscape) on the vehicle.
   Laptop: shown on the Collect and Mission pages when the phone picture is taller than wide.
   Phone : shown on the camera page while the phone is held upright. */
const RotWarn = {
  tick(){
    const w = $('#rotWarn'), c = $('#camRot');
    if (w){
      const v = $('#stage video'), port = Source.kind === 'phone' && v?.videoHeight > v?.videoWidth*1.05;
      w.hidden = !(port && typeof View !== 'undefined' && View.cur === 'app' && ['collect', 'mission'].includes(Page.cur));
    }
    if (c){ const cv = $('#camLocal'); c.hidden = !(cv?.srcObject && !$('#vCam')?.hidden && innerHeight > innerWidth); }
  }
};
setInterval(() => RotWarn.tick(), 700);
