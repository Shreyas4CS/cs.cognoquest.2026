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
/* light (exposure) in steps like a phone camera: -3 = much darker … 0 = automatic … +3 = much brighter.
   Returns how much the camera did itself; the rest is done on the picture (Source.light) */
const EV_MAX = 3, evFmt = v => v ? (v > 0 ? '+' : '−') + Math.abs(v).toFixed(2).replace(/0$/, '').replace(/\.0$/, '') : 'Auto';
async function hwExpo(track, ev){
  const caps = track?.getCapabilities?.() || {}, c = caps.exposureCompensation; if (!c || !(c.max > c.min)) return 0;
  const v = clamp(ev, c.min, c.max), set = {exposureCompensation:v}; if (caps.exposureMode?.includes?.('continuous')) set.exposureMode = 'continuous';
  try { await track.applyConstraints({advanced:[set]}); return v; } catch { return 0; }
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

/* the rules (Conditions and Text code) only run while a camera is on: without it the vehicle sees nothing */
const camOn = () => Device.practice || Source.kind !== 'none' || (typeof GCam !== 'undefined' && !!GCam.on);
const Source = {
  kind:'none', want:LS.get('src', 'laptop'), off:false, local:null, remote:null, devs:[], devIdx:0, zf:1, ef:0, focus:'auto',
  show(kind){
    this.kind = kind; vid.srcObject = kind === 'laptop' ? this.local : kind === 'phone' ? this.remote : null; vid.play?.().catch(() => {});
    Engine.reset(); this.focus = 'auto'; renderSource(); if (kind !== 'none'){ this.applyZoom(); this.applyExpo(true); }
  },
  /* digital zoom that is still needed after the camera's own (optical / sensor) zoom */
  dz(){ const z = S.zoom || 1, f = this.kind === 'phone' ? (Link.info?.zoomF || 1) : this.kind === 'laptop' ? this.zf : 1; return Math.max(1, z/f); },
  async applyZoom(){
    if (this.kind === 'laptop') this.zf = await hwZoom(this.local?.getVideoTracks()[0], S.zoom || 1);
    else if (this.kind === 'phone') Link.send({t:'zoom', v:S.zoom || 1});
    renderSource();
  },
  zMax(){ return this.kind === 'phone' ? (Link.info?.zMax || 3) : this.kind === 'laptop' ? zMax(this.local?.getVideoTracks()[0]) : 3; },
  setZoom(z){ if (this.kind === 'none') return; S.zoom = clamp(+z || 1, 1, this.zMax()); saveS(); this.zAt = performance.now(); renderSource(); if (!this.zT) this.zT = setTimeout(() => { this.zT = 0; this.applyZoom(); }, 100); },
  /* light (exposure): each camera keeps its own setting */
  expo(){ return this.kind === 'none' ? 0 : +S['expo_' + this.kind] || 0; },
  setExpo(v){ if (this.kind === 'none') return; S['expo_' + this.kind] = clamp(Math.round(v*4)/4 || 0, -EV_MAX, EV_MAX); saveS(); renderSource(); if (!this.eT) this.eT = setTimeout(() => { this.eT = 0; this.applyExpo(); }, 100); },
  async applyExpo(first){
    const v = this.expo();
    if (this.kind === 'laptop'){ const tr = this.local?.getVideoTracks()[0]; if (first && !v){ this.ef = 0; return; } const f = await hwExpo(tr, v); if (tr === this.local?.getVideoTracks()[0]) this.ef = f; }
    else if (this.kind === 'phone') Link.send({t:'expo', v});
    renderSource();
  },
  /* what the camera could not do itself is done on the picture, for the screen and the AI alike */
  light(){ const r = this.expo() - (this.kind === 'phone' ? (Link.info?.expoF || 0) : this.ef); return Math.abs(r) < .05 ? '' : `brightness(${Math.pow(2, r/2.2).toFixed(3)})`; },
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
  const ph = !!Source.remote, paused = ph && Source.off;                 // top bar: is the vehicle camera linked?
  $('#camChip').classList.toggle('on', ph && !paused); $('#camChipDot').dataset.s = paused ? 'busy' : ph ? 'ok' : Link.state === 'bad' ? 'bad' : '';
  $('#camChipTxt').textContent = paused ? 'Camera paused' : ph ? 'Camera live' : 'Camera';
  $('#camChip').title = paused ? 'The vehicle camera is paused, still connected' : ph ? 'Vehicle camera (phone) is connected' : 'Connect the phone on the vehicle';
  $('[data-v="torch"]').disabled = k !== 'phone'; $('[data-v="torch"]').classList.toggle('on', !!Link.info?.torch);
  $('[data-v="switch"]').disabled = !on;
  const rs = $('#lapRes'); if (rs){ rs.closest('.resz').hidden = k === 'none'; const au = rs.querySelector('[value=auto]'); au.hidden = au.disabled = k !== 'phone';
    rs.value = k === 'phone' ? String(Link.info?.qSel || 'auto') : String(S.lapRes || 480); rs.title = k === 'phone' ? `Vehicle camera resolution (now ${Link.info?.q || '?'}p). Auto = 720p on the same Wi-Fi, else 480p` : 'Laptop camera resolution. Higher is sharper but can be slower'; }
  const pw = $('[data-v="power"]'); pw.classList.toggle('off', !on); pw.title = on ? 'Turn camera off' : 'Turn camera on';
  for (const v of ['rot', 'mirror', 'flip']) $(`[data-v="${v}"]`).classList.toggle('on', !!S[v]);
  const dz = on ? Source.dz() : 1;
  vid.style.transform = `scale(${(S.mirror ? -1 : 1)*(S.rot ? -1 : 1)*dz},${(S.flip ? -1 : 1)*(S.rot ? -1 : 1)*dz})`; vid.style.filter = Source.light();
  const zo = $('#zoneOut'); if (zo) zo.textContent = fullScan() ? 'Full' : S.zone + '%'; if (zo) zo.title = isWide() ? 'Ultrawide is on: the AI checks the full height' : fullScan() ? 'Left + centre + right: the AI checks the whole picture' : '';
  const wb = $('[data-v="wide"]'), wok = k === 'phone' && !!Link.info?.wideOk; wb.classList.toggle('dim', !wok); wb.classList.toggle('on', wok && !!Link.info?.wide); wb.title = !wok ? 'Ultrawide (0.5x): needs a vehicle phone with an ultrawide lens' : Link.info?.wide ? 'Ultrawide on · click for the normal lens' : 'Ultrawide lens on the vehicle phone (0.5x)';
  $('#zoomTxt').textContent = zFmt(S.zoom || 1); CamAdj.render(); const lb = $('[data-v="light"]'); lb.disabled = !on; lb.classList.toggle('on', !!Source.expo()); lb.title = `Light (exposure) · ${evFmt(Source.expo())}`; $('[data-v="zoom"]').disabled = !on; $('[data-v="zoom"]').classList.toggle('on', (S.zoom || 1) > 1);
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
  pctx.setTransform(sx, 0, 0, sy, sx < 0 ? W : 0, sy < 0 ? H : 0); pctx.filter = Source.light() || 'none'; pctx.drawImage(vid, (vw - cw)/2, (vh - chh)/2, cw, chh, 0, 0, W, H); pctx.setTransform(1, 0, 0, 1, 0, 0); pctx.filter = 'none';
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
/* kept for this browser tab only: a refresh reconnects, a new tab / new team starts clean */
const tab = {
  get(k){ try { return sessionStorage.getItem('cq.' + k) || ''; } catch { return ''; } },
  set(k, v){ try { v ? sessionStorage.setItem('cq.' + k, v) : sessionStorage.removeItem('cq.' + k); } catch {} }
};
const cleanCode = c => (c || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
const phoneId = code => PEER_PREFIX + code.toLowerCase();
const LINK_GONE = ['network', 'server-error', 'socket-error', 'socket-closed'];
/* The PHONE makes the code, the LAPTOP types it. The laptop calls exactly that phone and takes video from no other;
   the phone belongs to the first laptop that typed its code and refuses every other one. */
const Link = {
  me:tab.get('lapId') || Array.from({length:4}, () => Math.random().toString(36).slice(2, 7)).join(''),
  peer:null, code:tab.get('code'), sure:!!tab.get('code'), tries:0, msg:'', conn:null, call:null, state:'off', rtt:null, info:null, retryT:0, onAck:null,
  url(){ return location.href.split('#')[0] + '#cam'; },               // the QR only opens the website on the phone
  /* the code from the phone was typed */
  connect(c){
    c = cleanCode(c); if (c.length !== 4){ this.say('Type the 4 letters you see on the phone.', 'warn'); return; }
    if (Source.remote && c === this.code) return;
    this.end(true); this.code = c; this.sure = false; this.tries = 0; this.state = 'busy'; this.say(`Looking for phone ${c}…`); this.start();
  },
  say(m, kind = ''){ this.msg = m; this.kind = kind; renderPairStatus(); },
  start(){
    clearTimeout(this.retryT); if (!this.code) return;
    if (!window.Peer){ this.state = 'bad'; this.say('The link library did not load. Check the internet connection.', 'bad'); return; }
    if (this.peer && !this.peer.destroyed){ if (this.peer.open) this.dial(); return; }
    const p = this.peer = new Peer(peerOpts());
    p.on('open', () => { if (p === this.peer) this.dial(); });
    p.on('error', e => {
      if (p !== this.peer) return;
      if (e.type === 'peer-unavailable'){ if (!this.code || Source.remote) return; if (!this.sure) this.fail(`No phone is showing the code ${this.code}. Check the letters on the phone.`); else this.redial(); return; }
      if (LINK_GONE.includes(e.type)){ if (!Source.remote){ this.state = 'bad'; this.say('No internet. Trying again…', 'bad'); renderSource(); } setTimeout(() => { if (p === this.peer && p.destroyed){ this.peer = null; this.start(); } }, 4000); return; }
      console.warn('peer', e.type, e);
    });
    p.on('disconnected', () => { if (p === this.peer && !p.destroyed) setTimeout(() => { try { if (!p.destroyed && p.disconnected) p.reconnect(); } catch {} }, 1500); });
    p.on('call', call => {
      if (!this.code || call.peer !== phoneId(this.code) || !this.conn){ try { call.close(); } catch {} return; }   // only the phone we asked for
      const old = this.call; this.call = call; this.seen = performance.now(); if (old && old !== call){ try { old.close(); } catch {} }
      call.answer();
      call.on('stream', s => { if (this.call !== call || Source.remote === s) return; clearTimeout(this.retryT); this.seen = performance.now(); this.state = 'ready'; this.sure = true; this.tries = 0; tab.set('code', this.code); tab.set('lapId', this.me); Source.setRemote(s); });
      const lost = () => { if (this.call === call) this.drop(); };
      call.on('close', lost);
      const pc = call.peerConnection; pc?.addEventListener('iceconnectionstatechange', () => { if (['failed', 'closed'].includes(pc.iceConnectionState)) lost(); });
    });
  },
  dial(){
    clearTimeout(this.retryT); if (!this.code || Source.remote || !this.peer?.open) return;
    const o = this.conn, oc = this.call; this.conn = this.call = null; try { o?.close(); } catch {} try { oc?.close(); } catch {}
    this.tries++; if (this.state !== 'busy'){ this.state = 'busy'; renderSource(); }
    const conn = this.conn = this.peer.connect(phoneId(this.code), {reliable:true, metadata:{lap:this.me}}); if (!conn){ this.redial(); return; }
    conn.on('data', d => { if (this.conn === conn) this.onData(d); });
    conn.on('open', () => { if (this.conn !== conn) return; this.seen = performance.now(); if (Source.off && Source.want === 'phone') conn.send({t:'camOff'}); renderSource(); renderSend(); });
    conn.on('close', () => { if (this.conn === conn) this.drop(); });
    this.retryT = setTimeout(() => { if (Source.remote) return; if (!this.sure && this.tries >= 3) this.fail('The phone was found but the video could not start. Put both on the same Wi-Fi and try again.'); else this.dial(); }, 9000);
  },
  redial(){ clearTimeout(this.retryT); if (this.code) this.retryT = setTimeout(() => this.dial(), this.tries > 10 ? 6000 : 2500); },
  /* give up on this code: it must be typed again */
  fail(why){ this.end(); this.state = 'off'; this.say(why, 'bad'); if (!$('#askIn')) toast(why, 'bad'); renderSource(); },
  end(tell, why = 'Vehicle camera disconnected'){
    clearTimeout(this.retryT); if (tell) this.send({t:'leave'});
    this.code = ''; this.sure = false; this.state = 'off'; this.msg = ''; tab.set('code', ''); this.drop(why);
  },
  send(o){ if (this.conn?.open) this.conn.send(o); },
  /* the link is gone (screen off, browser closed, out of range): clear it right away and look for the same phone again */
  drop(why){
    const c = this.call, k = this.conn; this.call = null; this.conn = null; this.rtt = null; this.info = null;
    setTimeout(() => { try { c?.close(); } catch {} try { k?.close(); } catch {} }, 150);   // a last message goes out first
    if (Source.remote) Source.remoteLost(why); else { renderSource(); renderPairStatus(); }
    renderSend(); if (this.code) this.redial();
  },
  onData(d){
    if (!d || typeof d !== 'object') return;
    this.seen = performance.now();
    if (d.t === 'busy'){ this.fail('That phone is already connected to another laptop. Check the code, or press New code on the phone.'); return; }
    if (d.t === 'gone'){ this.end(false, 'The phone stopped being the vehicle camera'); return; }
    if (d.t === 'moved'){ this.end(false, 'The vehicle camera moved to another window'); return; }
    if (d.t === 'bye'){ this.drop('Vehicle camera phone was switched off. Disconnected.'); return; }
    if (d.t === 'ping') this.send({t:'pong', ts:d.ts});
    else if (d.t === 'rtt'){ this.rtt = d.v; $('#pLat').textContent = Math.round(d.v) + ' ms'; }
    else if (d.t === 'info'){
      const was = this.info?.net; this.info = d;
      if (this.qWant && d.h){ const w = this.qWant; this.qWant = null; toast(`Vehicle camera: ${d.w}×${d.h}${w !== 'auto' && d.h < +w ? ` (the most this phone gives is ${d.h}p)` : ''}`, 'ok'); }
      if (d.zoom && d.zoom !== S.zoom && performance.now() - (Source.zAt || -1e4) > 1200){ S.zoom = d.zoom; saveS(); }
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
/* Vehicle cam: the QR opens the website on the phone, the phone shows a code, the code is typed here */
function openPair(){
  if (Source.remote) return pairInfo();
  Link.msg = Link.code ? `Looking for phone ${Link.code}…` : ''; Link.kind = '';
  modal({title:'Connect the vehicle camera', ok:'', cancel:'Close', wide:true, extra:`
    <div class="pair"><div class="pairq"><div class="qrbox" id="pairQr"></div><small>Opens the website</small></div>
      <ol class="pairs">
        <li><div><b>Scan the QR with the phone</b><small>Or open this website on it and tap <b>I'm the vehicle camera</b>.</small></div></li>
        <li><div><b>Type the code from the phone</b><div class="codeedit"><input class="inp" id="askIn" maxlength="4" placeholder="ABCD" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Code shown on the phone"><button class="btn btn--brand" id="askGo">Connect</button></div>
          <p class="pairmsg" id="pairMsg" role="status"></p></div></li>
      </ol></div>
    ${location.protocol === 'file:' ? '<p class="hint" style="margin-top:.8rem"><b>Note:</b> this page is opened as a file, so the QR cannot work. Use the https:// website.</p>' : ''}`,
    onOpen:m => { m._pair = true;
      if (window.qrcode){ const g = qrcode(0, 'M'); g.addData(Link.url()); g.make(); $('#pairQr').innerHTML = g.createSvgTag({cellSize:4, margin:1, scalable:true}); }
      const inp = $('#askIn'), go = () => { Link.connect(inp.value); if (cleanCode(inp.value).length !== 4) inp.focus(); };
      setTimeout(() => inp.focus(), 50); $('#askGo').onclick = go;
      inp.addEventListener('input', () => { inp.value = cleanCode(inp.value); });
      inp.addEventListener('keydown', e => { if (e.key === 'Enter'){ e.preventDefault(); go(); } });
      renderPairStatus();
    }}).then(() => { $('#modal')._pair = false; $('#mExtra').innerHTML = ''; if (!Source.remote && Link.code && !Link.sure) Link.end(true); renderSource(); });
}
/* already connected: which phone, and a way to let it go */
async function pairInfo(){
  if (await modal({title:`Vehicle camera ${Link.code} is connected`, text:'To use another phone, disconnect this one first.', ok:'Disconnect', cancel:'Keep it', danger:true})){ Link.end(true); }
}
function renderPairStatus(){
  const m = $('#pairMsg'); if (!m) return;
  m.textContent = Link.msg || ''; m.dataset.k = Link.kind || ''; $('#askGo').disabled = Link.state === 'busy' && !Link.sure;
}

/* =====================================================================
   VEHICLE CAMERA (phone side)
   ===================================================================== */
const Cam = {
  stream:null, facing:'environment', torch:false, qSel:LS.get('camQSel', 'auto'), q:'480', net:'unknown', zoom:1, zoomF:1, expo:0, expoF:0, focus:'auto', wide:LS.get('camWide', false), wideHow:undefined, wideDev:null, wideMin:1, peer:null, conn:null, call:null, code:'', owner:'', up:false, joined:false, retryT:0, pingT:0, wake:null, model:null, detT:0,
  async open(){
    this.stream?.getTracks().forEach(t => t.stop());
    this.q = this.qSel !== 'auto' ? this.qSel : this.net === 'lan' ? '720' : '480';   // same Wi-Fi = HD automatically
    const [w, h] = {480:[640, 480], 720:[1280, 720], 1080:[1920, 1080]}[this.q];
    const back = this.facing === 'environment', lens = back && this.wide && this.wideHow === 'lens' && this.wideDev;
    const vc = lens ? {deviceId:{exact:this.wideDev}} : {facingMode:{ideal:this.facing}};
    try { this.stream = await navigator.mediaDevices.getUserMedia({audio:false, video:{...vc, width:{ideal:w}, height:{ideal:h}, frameRate:{ideal:24, max:30}}}); }
    catch (e) { if (lens){ this.wide = false; this.wideHow = null; LS.set('camWide', false); toast('The ultrawide lens could not be opened', 'warn'); return this.open(); } this.stream = null; this.blocked = true; renderCamCode(); camStatus('bad', 'Camera blocked', e.name === 'NotAllowedError' ? 'Allow the camera for this page in the browser settings' : (e.message || e.name)); return false; }
    this.blocked = false; const v = $('#camLocal'); v.srcObject = this.stream; v.play().catch(() => {}); v.style.transform = this.facing === 'user' ? 'scaleX(-1)' : '';
    this.torch = false; this.renderTools();
    const tr = this.stream.getVideoTracks()[0]; this.zMax = zMax(tr); const snd = this.call?.peerConnection?.getSenders?.().find(s => s.track?.kind === 'video' || s.track === null);
    if (snd && tr) await snd.replaceTrack(tr).catch(e => console.warn(e));
    if (back && this.wideHow === undefined){ await this.detectWide(tr); if (this.wide && this.wideHow === 'lens') return this.open(); }
    if (back && this.wide && !this.wideHow){ this.wide = false; LS.set('camWide', false); }
    if (back && this.wide && this.wideHow === 'zoom'){ this.zoom = 1; this.zoomF = 1; try { await tr.applyConstraints({advanced:[{zoom:this.wideMin}]}); } catch {} }
    else if (this.zoom > 1) this.zoomF = await hwZoom(tr, this.zoom); else this.zoomF = 1;
    if (this.focus === 'lock') await hwFocus(tr, 'lock');
    this.expoF = this.expo ? await hwExpo(tr, this.expo) : 0;
    this.setBitrate(); this.renderTools(); this.sendInfo(); return true;
  },
  /* open the vehicle camera page: show this phone's code, then wait for the laptop to type it */
  async start(){
    if (this.joined) return;
    this.joined = true; this.asleep = this.paused = false; this.code = tab.get('camCode') || newCode(); this.owner = this.code === tab.get('camCode') ? tab.get('camOwner') : '';
    $('#camJoin').hidden = false; renderCamCode(); this.register(); this.keepAwake();
    if (!this.stream) await this.open(); if (!this.joined){ this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; return; }
    renderCamCode();
  },
  /* a new code cuts off whoever had the old one */
  newCode(){ try { this.conn?.open && this.conn.send({t:'gone'}); } catch {} this.unlink(); this.owner = ''; this.code = newCode(); tab.set('camCode', ''); tab.set('camOwner', ''); this.register(); renderCamCode(); $('#camJoin').hidden = false; },
  unlink(){ const c = this.call, k = this.conn; this.call = this.conn = null; this.linkUp = false; clearInterval(this.pingT); $('#camLive').hidden = true; setTimeout(() => { try { c?.close(); } catch {} try { k?.close(); } catch {} }, 150); },
  register(){
    clearTimeout(this.retryT); this.up = false; renderCamCode();
    if (!window.Peer){ this.netMsg = 'Check the internet and reload this page'; renderCamCode(); return; }
    const old = this.peer; this.peer = null; setTimeout(() => { try { old?.destroy(); } catch {} }, old ? 200 : 0);
    const code = this.code, p = this.peer = new Peer(phoneId(code), peerOpts()); let was = false;
    p.on('open', () => { if (p !== this.peer) return; was = true; this.up = true; this.netMsg = ''; this.idTries = 0; tab.set('camCode', code); renderCamCode(); });
    p.on('error', e => {
      if (p !== this.peer) return;
      if (e.type === 'unavailable-id'){                                 // after a refresh the old entry takes a moment to clear; otherwise another phone has this code
        if (was) return;
        if (tab.get('camCode') === code && (this.idTries = (this.idTries || 0) + 1) < 6){ this.retryT = setTimeout(() => this.joined && this.register(), 2000); return; }
        this.idTries = 0; this.owner = ''; tab.set('camCode', ''); tab.set('camOwner', ''); this.code = newCode(); this.register(); return;
      }
      if (LINK_GONE.includes(e.type)){ if (was) return; this.netMsg = 'No internet. Trying again…'; renderCamCode(); this.retryT = setTimeout(() => this.joined && this.register(), 4000); return; }
      console.warn('peer', e.type, e);
    });
    p.on('disconnected', () => { if (p === this.peer && !p.destroyed) setTimeout(() => { try { if (p === this.peer && !p.destroyed && p.disconnected) p.reconnect(); } catch {} }, 1500); });
    p.on('connection', conn => this.accept(conn));
  },
  /* one phone = one laptop: the first laptop that types the code keeps this phone until New code is pressed */
  accept(conn){
    const lap = conn.metadata?.lap, no = t => conn.on('open', () => { conn.send({t}); setTimeout(() => { try { conn.close(); } catch {} }, 800); });
    if (!lap || !this.joined || this.asleep){ try { conn.close(); } catch {} return; }
    if (this.owner && this.owner !== lap){ no('busy'); return; }
    this.owner = lap; tab.set('camOwner', lap);
    if (this.conn?.open){ try { this.conn.send({t:'moved'}); } catch {} }
    this.unlink(); this.conn = conn; camStatus('busy', 'Connecting…', 'Laptop found');
    conn.on('data', d => { if (this.conn === conn) this.onCmd(d); });
    conn.on('close', () => { if (this.conn === conn) this.lost(); });
    conn.on('open', async () => { if (this.conn !== conn) return; if (this.paused){ this.paused = false; $('#camPaused').hidden = true; } if (!this.stream?.getVideoTracks().some(t => t.readyState === 'live') && !(await this.open())) return; if (this.conn !== conn) return; this.sendInfo(); this.startPing(); this.video(conn); });
  },
  video(conn){
    const call = this.call = this.peer?.call(conn.peer, this.stream || new MediaStream()); if (!call) return;
    call.on('close', () => { if (this.call === call) this.lost(); });
    const pc = call.peerConnection;
    pc?.addEventListener('iceconnectionstatechange', () => {
      if (this.call !== call) return; const s = pc.iceConnectionState;
      if (s === 'connected' || s === 'completed'){ this.linkUp = true; $('#camJoin').hidden = true; if (this.paused) camStatus('busy', 'Camera paused', 'Still connected to the laptop'); else { this.okStatus(); $('#camLive').hidden = false; } setTimeout(() => this.checkNet(pc), 600); }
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
  okStatus(){ const lan = this.net === 'lan'; camStatus('ok', lan ? `Same Wi-Fi · HD ${this.q}p` : this.net === 'unknown' ? 'Streaming to the laptop' : `Over the internet · ${this.q}p`, this.net === 'unknown' ? `Code ${this.code} · ${this.q}p` : `Code ${this.code} · keep this screen on`); },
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
  /* screen switched off / app hidden: tell the laptop, release the camera, stop retrying */
  sleep(){
    if (!this.joined || this.asleep) return;
    this.asleep = true; clearTimeout(this.retryT); clearInterval(this.pingT);
    try { this.conn?.open && this.conn.send({t:'bye'}); } catch {}
    const c = this.call, k = this.conn; this.call = null; this.conn = null;
    this.linkUp = false; setTimeout(() => { try { c?.close(); } catch {} try { k?.close(); } catch {} }, 150);   // let the bye message go out first
    this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; $('#camLocal').srcObject = null;
    $('#camLive').hidden = true; camStatus('busy', 'Disconnected', 'The screen was turned off');
  },
  /* screen back on: camera on again and reconnect to the same laptop */
  async wakeUp(){
    if (!this.joined || !this.asleep) return;
    this.asleep = false; this.paused = false; $('#camPaused').hidden = true;
    camStatus('busy', 'Reconnecting…', 'Waiting for the laptop');
    if (!(await this.open())) return;
    this.keepAwake(); if (!this.peer || this.peer.destroyed) this.register();   // the laptop calls again by itself
  },
  /* link gone: the laptop calls again by itself. After a while the code is shown again */
  lost(){ if (this.asleep) return; this.unlink(); if (!this.joined) return; camStatus('busy', 'Reconnecting…', 'Waiting for the laptop'); clearTimeout(this.showT); this.showT = setTimeout(() => { if (this.joined && !this.conn){ $('#camJoin').hidden = false; renderCamCode(); } }, 12000); },
  startPing(){ clearInterval(this.pingT); this.pingT = setInterval(() => { if (this.conn?.open) this.conn.send({t:'ping', ts:performance.now()}); }, 2000); },
  onCmd(d){
    if (!d) return;
    if (d.t === 'leave'){ this.newCode(); toast('The laptop disconnected this phone'); return; }
    if (d.t === 'pong'){ const r = performance.now() - d.ts; $('#camRtt').textContent = Math.round(r) + ' ms'; this.conn?.open && this.conn.send({t:'rtt', v:r}); }
    else if (d.t === 'camOff') this.pause();
    else if (d.t === 'camOn') this.resume();
    else if (d.t === 'switch') this.tool('switch');
    else if (d.t === 'torch') this.tool('torch');
    else if (d.t === 'model') this.setModel(d);
    else if (d.t === 'zoom') this.setZoom(d.v);
    else if (d.t === 'expo') this.setExpo(d.v);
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
  /* light, set on the laptop */
  async setExpo(v){
    v = clamp(+v || 0, -EV_MAX, EV_MAX); if (v === this.expo) return; this.expo = v;
    if (!this.paused) this.expoF = await hwExpo(this.stream?.getVideoTracks()[0], v);
    if (this.expo === v) this.sendInfo();
  },
  sendInfo(){ if (this.conn?.open) this.conn.send({t:'info', facing:this.facing, torch:this.torch, q:this.q, qSel:this.qSel, w:this.stream?.getVideoTracks()[0]?.getSettings().width || 0, h:this.stream?.getVideoTracks()[0]?.getSettings().height || 0, zMax:this.zMax || 3, paused:!!this.paused, net:this.net, zoom:this.zoom, zoomF:this.zoomF, expoF:this.expoF, focus:this.focus, wide:!!this.wide, wideOk:this.facing === 'environment' && !!this.wideHow}); },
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
  leave(){
    if (!this.joined) return;
    try { this.conn?.open && this.conn.send({t:'gone'}); } catch {}
    this.joined = this.paused = this.asleep = this.up = false; this.unlink(); $('#camPaused').hidden = true; clearTimeout(this.retryT); clearTimeout(this.showT);
    const p = this.peer; this.peer = null; setTimeout(() => { try { p?.destroy(); } catch {} }, 250);
    this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; this.wake?.release?.(); this.wake = null; this.code = this.owner = ''; tab.set('camCode', ''); tab.set('camOwner', '');
    $('#camLocal').srcObject = null; $('#camDet').hidden = true; $('#camJoin').hidden = false; camStatus('', 'Not connected', '');
  }
};
function renderCamCode(){
  const lk = !!Cam.owner && !Cam.conn;
  $('#camCodeBig').textContent = Cam.up ? Cam.code : '····'; $('#camNew').disabled = !Cam.up;
  const m = $('#camWait'); m.textContent = Cam.blocked ? 'Allow the camera for this page, then tap Try camera again.' : Cam.netMsg ? Cam.netMsg : !Cam.up ? 'Getting a code…' : lk ? 'Waiting for your laptop to come back…' : 'Waiting for the laptop…'; m.dataset.k = Cam.blocked || Cam.netMsg ? 'bad' : '';
  $('#camRetry').hidden = !Cam.blocked;
}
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

/* ZOOM and LIGHT · one glass control on top of the picture, so you see the effect while you slide.
   The buttons in the camera bar open it; a click anywhere else closes it */
const CamAdj = {
  mode:'',
  toggle(m){ this.mode = Source.kind === 'none' || this.mode === m ? '' : m; this.render(true); },
  render(built){
    const p = $('#camAdj'); if (Source.kind === 'none') this.mode = '';
    p.hidden = !this.mode; for (const k of ['zoom', 'light']) $(`[data-v="${k}"]`).setAttribute('aria-expanded', this.mode === k); if (!this.mode) return;
    const zoom = this.mode === 'zoom', max = Source.zMax(), z = clamp(S.zoom || 1, 1, max), ev = Source.expo(), r = $('#adjR');
    p.dataset.m = this.mode; $('#adjT').textContent = zoom ? 'Zoom' : 'Light';
    $('#adjV').textContent = zoom ? zFmt(z) : evFmt(ev);
    if (built){ $('#adjA').innerHTML = zoom ? '−' : icon('i-moon'); $('#adjB').innerHTML = zoom ? '+' : icon('i-sun'); $('#adjA').setAttribute('aria-label', zoom ? 'Zoom out' : 'Darker'); $('#adjB').setAttribute('aria-label', zoom ? 'Zoom in' : 'Brighter'); r.setAttribute('aria-label', zoom ? 'Zoom' : 'Light'); }
    [r.min, r.max, r.step] = zoom ? [0, Math.log2(max).toFixed(3), .005] : [-EV_MAX, EV_MAX, .25];     // zoom: every double takes the same distance
    if (document.activeElement !== r || !this.drag) r.value = zoom ? Math.log2(z) : ev; setRange(r);
    $('#adjA').disabled = zoom ? z <= 1 : ev <= -EV_MAX; $('#adjB').disabled = zoom ? z >= max : ev >= EV_MAX;
    const q = zoom ? [1, 2, 3, 5, 10, 20].filter(v => v <= max).map(v => [v, v + 'x', Math.abs(v - z) < .05]) : [[-2, 'Much darker'], [-1, 'Darker'], [0, 'Auto'], [1, 'Brighter']].map(([v, t]) => [v, t, v === ev]);
    const h = q.map(([v, t, on]) => `<button data-adj="${v}" class="${on ? 'on' : ''}">${t}</button>`).join(''), Q = $('#adjQ'); if (Q.dataset.h !== h){ Q.dataset.h = h; Q.innerHTML = h; }
    const digital = !zoom && !!Source.light() && !(Source.kind === 'phone' ? Link.info?.expoF : Source.ef), n = $('#adjN');
    n.hidden = !digital; n.textContent = 'This camera sets its own light, so only the picture is changed. Pure white spots cannot come back.';
  },
  set(v){ this.mode === 'zoom' ? Source.setZoom(Math.round(v*10)/10) : Source.setExpo(v); },
  step(d){ if (this.mode === 'zoom'){ const z = S.zoom || 1; this.set(z + d*(z < 3 ? .2 : z < 8 ? .5 : 1)); } else this.set(Source.expo() + d*.5); },
  init(){
    const r = $('#adjR');
    r.addEventListener('input', () => { this.drag = true; this.set(this.mode === 'zoom' ? Math.pow(2, +r.value) : +r.value); });
    r.addEventListener('change', () => { this.drag = false; r.blur(); this.render(); });                 // the arrow keys must drive the vehicle again
    $('#adjA').onclick = () => this.step(-1); $('#adjB').onclick = () => this.step(1); $('#adjX').onclick = () => this.toggle(this.mode);
    $('#adjQ').addEventListener('click', e => { const b = e.target.closest('[data-adj]'); if (b) this.set(+b.dataset.adj); });
    document.addEventListener('pointerdown', e => { if (this.mode && !e.target.closest('#camAdj,[data-v="zoom"],[data-v="light"]')) this.toggle(this.mode); });
  }
};
CamAdj.init();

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
    if (c){ const cv = $('#camLocal'); c.hidden = !(cv?.srcObject && $('#camJoin').hidden && !$('#vCam')?.hidden && innerHeight > innerWidth); }
  }
};
setInterval(() => RotWarn.tick(), 700);
