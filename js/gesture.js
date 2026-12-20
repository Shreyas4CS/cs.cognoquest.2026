'use strict';
/* Cogno AI-Vision Mission · hand gestures (the laptop camera)
   =====================================================================
   Step 1 · Collect: with the Gesture switch on, the team names a gesture
     (e.g. "Thumbs up") and holds Record while showing it to the laptop
     camera. Each sample is the 21 hand points MediaPipe finds, not a photo,
     so the background and the light matter much less.
   The gesture AI is a KNN on those points: it is ready the moment a
   gesture has 10+ samples, no training step needed. A hand it was not
   taught, or no hand at all, is "no gesture".
   Step 4 · Conditions: "WHEN you show the gesture …" (Rule Builder) and
     gesture("…") in Code mode. Gesture control switches keyboard driving
     OFF and opens a split view on the Mission page: vehicle camera on the
     left, laptop camera (your hand) on the right, each with its own tools.
   ===================================================================== */
const HAND_MODEL = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const G_MIN = 10, G_GOOD = 60, G_MAX = 300;          // samples per gesture: to use it · good · most
const G_DIM = 63;                                     // 21 points × (x, y, z)
const HAND_LINKS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const G_STRICT = [['Relaxed', .5], ['Normal', .6], ['Strict', .72]];
Object.assign(S, {gCollect:false, gestureMode:false, gMirror:true, gFlip:false, gRot:false, gZoom:1, gSkel:true, gSteady:3, gStrict:1, ...S});
S.gestureMode = false;                                 // no Gesture control switch any more: gestures drive inside a Gesture zone

/* the hand, made the same size and place every time: wrist at 0, biggest reach 1 (depth counts half) */
function handVec(lm){
  const w = lm[0]; let s = 0;
  for (const q of lm) s = Math.max(s, Math.hypot(q.x - w.x, q.y - w.y));
  s = s || 1; const v = new Float32Array(G_DIM);
  lm.forEach((q, i) => { v[i*3] = (q.x - w.x)/s; v[i*3 + 1] = (q.y - w.y)/s; v[i*3 + 2] = (q.z - w.z)/s*.5; });
  return v;
}
const gDist = (a, ao, b, bo) => { let d = 0; for (let j = 0; j < G_DIM; j++){ const x = a[ao + j] - b[bo + j]; d += x*x; } return Math.sqrt(d); };

/* =====================================================================
   LAPTOP CAMERA for gestures (its own stream, so it runs next to the vehicle camera)
   ===================================================================== */
const GCam = {
  stream:null, devs:[], on:false, starting:false, userOff:false,
  async start(){
    if (this.on || this.starting) return; this.starting = true; GestUI.renderStage();
    try {
      const id = LS.get('gDev', null), vc = id ? {deviceId:{ideal:id}} : {facingMode:'user'};
      this.stream = await navigator.mediaDevices.getUserMedia({audio:false, video:{...vc, width:{ideal:640}, height:{ideal:480}}});
      this.devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
      const v = $('#gVideo'); v.srcObject = this.stream; v.play().catch(() => {});
      this.on = true; this.userOff = false; Gest.init(); Gest.loop();
    } catch (e) { this.stream = null; toast(e.name === 'NotAllowedError' ? 'Laptop camera permission was blocked. Allow it in the browser settings to use gestures.' : 'Laptop camera error: ' + (e.message || e.name), 'bad'); }
    this.starting = false; GestUI.renderStage();
  },
  stop(user){
    this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; this.on = false;
    const v = $('#gVideo'); if (v) v.srcObject = null;
    if (user) this.userOff = true;
    Gest.stopRec(); Gest.reset(); GestUI.renderStage();
  },
  toggle(){ this.on ? this.stop(true) : this.start(); },
  async switchCam(){
    if (!this.on) return;
    if (this.devs.length < 2){ toast('Only one camera found on this laptop', 'warn'); return; }
    const cur = this.stream?.getVideoTracks()[0]?.getSettings().deviceId, i = this.devs.findIndex(d => d.deviceId === cur), nx = this.devs[(i + 1) % this.devs.length];
    LS.set('gDev', nx.deviceId); this.stop(); await this.start();
    toast((nx.label || 'Camera ' + ((i + 1) % this.devs.length + 1)).replace(/\s*\(.*\)/, ''));
  }
};

/* =====================================================================
   GESTURES · data (saved in this browser) + the gesture AI
   ===================================================================== */
const Gest = {
  list:[], sel:LS.get('gSel', null), M:null, acc:null, lm:null, loading:null, looping:false,
  res:null, cur:null, conf:0, hand:false, pts:null, cand:{id:null, n:0}, unk:0, fps:0, frames:0, fpsT:0, lastTs:0,
  rec:false, recKey:false, recN:0, lastRec:0, saveT:0, buildT:0,
  cv:null, cx:null,
  byId(id){ return this.list.find(g => g.id === id); },
  byName(n){ return this.list.find(g => norm(g.name) === norm(n)); },
  ready(){ return this.list.filter(g => g.samples.length >= G_MIN); },
  names(){ return this.list.map(g => g.name); },
  total(){ return this.list.reduce((a, g) => a + g.samples.length, 0); },
  async load(){
    try { const r = await DB.get('kv', 'gestures'); this.list = Array.isArray(r?.v) ? r.v : []; } catch (e) { console.warn(e); this.list = []; }
    if (!this.byId(this.sel)) this.sel = this.list[0]?.id || null;
    this.build();
  },
  save(){ clearTimeout(this.saveT); this.saveT = setTimeout(() => DB.put('kv', {k:'gestures', v:this.list}).catch(e => console.warn(e)), 300); },
  changed(){ clearTimeout(this.buildT); this.buildT = setTimeout(() => { this.build(); GestUI.renderList(); GestUI.renderSelCount(); if (Page.cur === 'rules') renderRules(); renderStepper(); }, 250); this.save(); },
  add(name){
    name = clean(name).slice(0, 28); if (!name) return null;
    if (this.byName(name)){ toast('That gesture already exists', 'warn'); return null; }
    const used = new Set(this.list.map(g => g.color)); let i = 3; while (used.has(colorFor(i))) i++;
    const g = {id:uid(), name, color:colorFor(i), at:Date.now(), samples:[]};
    this.list.push(g); this.select(g.id); this.changed(); return g;
  },
  rename(id, name){ const g = this.byId(id); name = clean(name).slice(0, 28); if (!g || !name) return false; const o = this.byName(name); if (o && o !== g) return false; g.name = name; this.changed(); return true; },
  remove(id){ this.list = this.list.filter(g => g.id !== id); if (this.sel === id) this.select(this.list[0]?.id || null); this.changed(); },
  clear(id){ const g = this.byId(id); if (g){ g.samples = []; this.changed(); } },
  delSample(gid, sid){ const g = this.byId(gid); if (g){ g.samples = g.samples.filter(s => s.id !== sid); this.changed(); } },
  select(id){ this.stopRec(); this.sel = id; LS.set('gSel', id); GestUI.renderSel(); GestUI.renderList(); },

  /* ---------- the gesture AI: KNN on the hand points ---------- */
  build(){
    const L = this.ready(), n = L.reduce((a, g) => a + g.samples.length, 0);
    if (!L.length){ this.M = null; this.acc = null; return; }
    const X = new Float32Array(n*G_DIM), ci = new Int16Array(n); let k = 0;
    L.forEach((g, c) => g.samples.forEach(s => { X.set(s.v, k*G_DIM); ci[k++] = c; }));
    const M = {ids:L.map(g => g.id), X, ci, n, thr:.6};
    /* how far apart two samples of the SAME gesture usually are → beyond ~3.5× that, it is "a gesture it was not taught" */
    const step = Math.max(1, Math.floor(n/400)), near = [];
    for (let i = 0; i < n; i += step){ let b = Infinity; for (let j = 0; j < n; j++) if (j !== i && ci[j] === ci[i]){ const d = gDist(X, i*G_DIM, X, j*G_DIM); if (d < b) b = d; } if (isFinite(b)) near.push(b); }
    near.sort((a, b) => a - b); const med = near.length ? near[Math.floor(near.length/2)] : .15;
    M.thr = clamp(med*3.5, .18, 1.2); this.M = M;
    /* self-check: every sample is guessed by the others (leave one out), like the hidden test photos in Step 5 */
    if (L.length < 2){ this.acc = null; return; }
    let ok = 0, tot = 0;
    for (let i = 0; i < n; i += step){ const r = this.knn(X.subarray(i*G_DIM, i*G_DIM + G_DIM), i); tot++; if (r && r.c === ci[i]) ok++; }
    this.acc = tot ? ok/tot : null;
  },
  knn(v, skip = -1){
    const M = this.M; if (!M || !M.n) return null;
    const C = M.ids.length, K = Math.min(5, M.n - (skip >= 0 ? 1 : 0)), minC = new Float32Array(C).fill(Infinity), top = [];
    if (K < 1) return null;
    for (let i = 0; i < M.n; i++){
      if (i === skip) continue;
      const d = gDist(v, 0, M.X, i*G_DIM), c = M.ci[i]; if (d < minC[c]) minC[c] = d;
      if (top.length < K){ top.push([d, c]); top.sort((a, b) => a[0] - b[0]); } else if (d < top[K - 1][0]){ top[K - 1] = [d, c]; top.sort((a, b) => a[0] - b[0]); }
    }
    const vote = new Float32Array(C); let tot = 0;
    for (const [d, c] of top){ const w = 1/(d + .05); vote[c] += w; tot += w; }
    let c = 0; for (let j = 1; j < C; j++) if (vote[j] > vote[c]) c = j;
    return {c, p:vote[c]/tot, d0:minC[c], list:[...vote].map((w, j) => ({g:this.byId(M.ids[j]), p:w/tot})).filter(x => x.g && x.p > .01).sort((a, b) => b.p - a.p)};
  },
  classify(v){
    if (!this.M) return {g:null, why:this.list.length ? `Record ${G_MIN}+ samples of a gesture first` : 'No gestures yet · record some in Step 1', list:[]};
    const r = this.knn(v); if (!r) return null;
    const g = this.byId(this.M.ids[r.c]);
    if (r.d0 > this.M.thr) return {g:null, why:'A hand it was not taught', list:r.list};
    if (r.p < .55) return {g:null, why:'Not sure which gesture', list:r.list};
    const conf = clamp(r.p*(1.2 - .5*r.d0/this.M.thr), 0, 1);
    if (conf < G_STRICT[S.gStrict]?.[1]) return {g:null, why:'Not sure enough', conf, list:r.list};
    return {g, conf, list:r.list};
  },

  /* ---------- the hand tracker (MediaPipe) ---------- */
  init(){
    if (this.loading) return this.loading;
    this.loading = (async () => {
      try {
        const {FilesetResolver, HandLandmarker} = await import(VISION);
        const vision = await FilesetResolver.forVisionTasks(WASM);
        const o = d => ({baseOptions:{modelAssetPath:HAND_MODEL, delegate:d}, runningMode:'VIDEO', numHands:1, minHandDetectionConfidence:.5, minHandPresenceConfidence:.5, minTrackingConfidence:.5});
        try { this.lm = await HandLandmarker.createFromOptions(vision, o('GPU')); } catch { this.lm = await HandLandmarker.createFromOptions(vision, o('CPU')); }
      } catch (e) { console.error(e); this.loading = null; toast('Could not load the hand tracker. Check the internet connection, then try again.', 'bad'); }
      GestUI.renderStage();
    })();
    return this.loading;
  },
  reset(){ this.res = null; this.cur = null; this.conf = 0; this.hand = false; this.pts = null; this.cand = {id:null, n:0}; this.unk = 0; GestUI.renderBadge(true); GestUI.draw(); },
  async loop(){
    if (this.looping) return; this.looping = true;
    while (GCam.on){
      const t0 = performance.now();
      try { this.step(); } catch (e) { console.warn(e); }
      const fast = typeof gestOn === 'function' && gestOn() && Page.cur === 'mission';   // a Gesture zone drives the vehicle: look twice as often
      await sleep(Math.max(fast ? 4 : 8, (fast ? 33 : 66) - (performance.now() - t0)));   // ~30 looks a second in a zone, ~15 otherwise
    }
    this.looping = false; this.reset();
  },
  step(){
    const v = $('#gVideo'), vw = v.videoWidth, vh = v.videoHeight;
    if (!this.lm || !vw || v.readyState < 2){ GestUI.draw(); return; }
    /* digital zoom: the AI looks at the middle of the picture, like the screen shows it */
    const z = clamp(S.gZoom || 1, 1, 3), k = 480/Math.max(vw, vh), W = Math.round(vw*k), H = Math.round(vh*k);
    if (!this.cv){ this.cv = document.createElement('canvas'); this.cx = this.cv.getContext('2d', {willReadFrequently:true}); }
    if (this.cv.width !== W || this.cv.height !== H){ this.cv.width = W; this.cv.height = H; }
    const cw = vw/z, ch = vh/z; this.cx.drawImage(v, (vw - cw)/2, (vh - ch)/2, cw, ch, 0, 0, W, H);
    const ts = Math.max(this.lastTs + 1, Math.round(performance.now())); this.lastTs = ts;
    const out = this.lm.detectForVideo(this.cv, ts), lm = out?.landmarks?.[0];
    this.hand = !!lm;
    this.pts = lm ? lm.map(p => ({x:(1 - 1/z)/2 + p.x/z, y:(1 - 1/z)/2 + p.y/z})) : null;   // back to the whole picture, for drawing
    if (lm){
      const vec = handVec(lm);
      if (this.rec) this.record(vec, lm, W, H);
      this.res = this.classify(vec);
    } else this.res = {g:null, why:this.rec ? 'No hand seen · show it to the laptop camera' : 'No hand in view', list:[]};
    /* steady: the same gesture a few looks in a row before it counts; 2 looks without it and it is gone */
    const r = this.res, was = this.cur?.id || null, live = typeof gestOn === 'function' && gestOn() && Page.cur === 'mission';
    const need = live ? Math.min(2, clamp(S.gSteady || 3, 1, 8)) : clamp(S.gSteady || 3, 1, 8);   // in a zone: 2 looks (~70 ms) is enough
    if (r?.g){ this.unk = 0; this.cand = this.cand.id === r.g.id ? {id:r.g.id, n:this.cand.n + 1} : {id:r.g.id, n:1}; if (this.cand.n >= need){ this.cur = r.g; this.conf = r.conf; } else if (this.cur?.id === r.g.id) this.conf = r.conf; }
    else { this.cand = {id:null, n:0}; if (++this.unk >= 2){ this.cur = null; this.conf = 0; } }
    /* the gesture changed: tell the rules and the code now, not at their next 100 ms tick */
    if (live && (this.cur?.id || null) !== was){
      try { if (Rules.active()) Rules.time(); } catch (e){ console.warn(e); }
      try { if (CodeMode.on()) CodeMode.tick(); } catch (e){ console.warn(e); }
    }
    this.frames++; const now = performance.now();
    if (now - this.fpsT > 1000){ this.fps = Math.round(this.frames*1000/(now - this.fpsT)); this.frames = 0; this.fpsT = now; const f = $('#gFps'); if (f) f.textContent = this.fps + ' fps'; }
    GestUI.draw(); GestUI.renderBadge();
    if (Page.cur === 'rules') renderRuleLive();
  },

  /* ---------- recording (Step 1, Gesture switch on) ---------- */
  startRec(key){
    const g = this.byId(this.sel); if (!g){ toast('Add or pick a gesture first', 'warn'); return; }
    if (!GCam.on){ toast('Turn on the laptop camera first', 'warn'); GCam.start(); return; }
    if (!this.lm){ toast('The hand tracker is still loading…', 'warn'); return; }
    if (g.samples.length >= G_MAX){ toast(`${g.name} already has ${G_MAX} samples`, 'warn'); return; }
    this.rec = true; this.recKey = !!key; this.recN = 0; $('#gRecBtn')?.classList.add('on'); GestUI.renderStage(); renderMode();
  },
  stopRec(){
    if (!this.rec) return; this.rec = false; this.recKey = false; $('#gRecBtn')?.classList.remove('on');
    const g = this.byId(this.sel); if (g && this.recN) toast(`${g.name}: +${this.recN} samples`, 'ok');
    this.changed(); GestUI.renderStage(); GestUI.renderGallery(); renderMode();
  },
  record(vec, lm, W, H){
    const g = this.byId(this.sel), now = performance.now(); if (!g || now - this.lastRec < 110) return;
    if (g.samples.length >= G_MAX){ this.stopRec(); return; }
    this.lastRec = now;
    /* a small picture of the hand for the gallery */
    let x0 = 1, y0 = 1, x1 = 0, y1 = 0; for (const p of lm){ x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    const s = clamp(Math.max((x1 - x0)*W, (y1 - y0)*H)*1.35, 40, Math.min(W, H)), cx = (x0 + x1)/2*W, cy = (y0 + y1)/2*H;
    const t = document.createElement('canvas'); t.width = t.height = 72; const tx = t.getContext('2d');
    if (S.gMirror){ tx.translate(72, 0); tx.scale(-1, 1); }
    tx.drawImage(this.cv, clamp(cx - s/2, 0, W - s), clamp(cy - s/2, 0, H - s), s, s, 0, 0, 72, 72);
    const smp = {id:uid(), at:Date.now(), v:Array.from(vec, x => Math.round(x*1e4)/1e4), url:t.toDataURL('image/jpeg', .7)};
    g.samples.push(smp); this.recN++;
    GestUI.addGalleryItem(smp, true); GestUI.renderSelCount();
  },
  blocked(){ const n = performance.now(); if (n - (this.lastBlock || 0) < 2200) return; this.lastBlock = n; toast('Gesture zone: keyboard driving is off. Your hand drives (Space still stops).', 'warn'); $('#drivePanel')?.classList.remove('shake'); void $('#drivePanel')?.offsetWidth; $('#drivePanel')?.classList.add('shake'); }
};

/* =====================================================================
   SCREEN · split view, the laptop camera pane, Collect (Gesture switch)
   ===================================================================== */
const GestUI = {
  badgeT:0,
  /* the split view: robot camera + laptop camera, side by side */
  splitOn(){ return View.cur === 'app' && ((Page.cur === 'collect' && S.gCollect) || (Page.cur === 'mission' && gestOn())); },
  renderSplit(){
    const on = this.splitOn(), grid = $('#vApp .agrid'), solo = on && Page.cur === 'collect';   // Collect: only the laptop camera, no split
    grid.classList.toggle('split', on && !solo); $('#gStage').hidden = !on; $('#gTools').hidden = !on;
    $('#stage').hidden = solo; $('#vApp .toolbar:not(.gtools)').hidden = solo;
    if (on && !GCam.on && !GCam.starting && !GCam.userOff) GCam.start();
    if (!on && GCam.on) GCam.stop();
    this.renderStage(); this.renderModeBtns();
  },
  renderStage(){
    const st = $('#gStage'); if (!st) return;
    const on = GCam.on, loading = on && !Gest.lm;
    $('#gEmpty').hidden = on;
    $('#gEmTitle').textContent = GCam.starting ? 'Opening the laptop camera…' : 'Laptop camera is off';
    $('#gEmBtn').hidden = GCam.starting;
    $('#gLoad').hidden = !loading;
    $('#gFps').hidden = !on;
    const z = clamp(S.gZoom || 1, 1, 3);
    $('#gView').style.transform = `scale(${(S.gMirror ? -1 : 1)*(S.gRot ? -1 : 1)*z},${(S.gFlip ? -1 : 1)*(S.gRot ? -1 : 1)*z})`;
    const t = $('#gTools'), pw = t.querySelector('[data-g="power"]');
    pw.classList.toggle('off', !on); pw.title = on ? 'Turn the laptop camera off' : 'Turn the laptop camera on';
    for (const [k, v] of [['mirror', S.gMirror], ['flip', S.gFlip], ['rot', S.gRot], ['skel', S.gSkel]]) t.querySelector(`[data-g="${k}"]`).classList.toggle('on', !!v);
    t.querySelector('[data-g="switch"]').disabled = !on; t.querySelector('[data-g="zoom"]').disabled = !on;
    $('#gZoomTxt').textContent = z + 'x'; t.querySelector('[data-g="zoom"]').classList.toggle('on', z > 1);
    const m = $('#gModePill'), col = Page.cur === 'collect';
    m.className = 'pill' + (Gest.rec ? ' rec' : '');
    m.innerHTML = Gest.rec ? '<span class="dot"></span>Recording' : col ? `${icon('i-hand')}Gesture data` : gestOn() ? `${icon('i-hand')}Gesture zone ON` : `${icon('i-hand')}Gestures`;
    this.renderBadge(true);
  },
  renderBadge(force){
    const now = performance.now(); if (!force && now - this.badgeT < 100) return; this.badgeT = now;
    const el = $('#gDet'); if (!el) return;
    el.hidden = !GCam.on;
    const r = Gest.res, c = Gest.cur, sel = Gest.byId(Gest.sel);
    let col = 'var(--faint)', name, why, pct = 0;
    if (!Gest.lm){ name = 'Loading the hand tracker…'; why = 'The first time takes a few seconds'; }
    else if (Gest.rec){ col = sel?.color || col; name = `Recording ${sel?.name || ''}`; why = Gest.hand ? `+${Gest.recN} samples · move closer, farther, tilt a little` : 'No hand seen · show it to the laptop camera'; pct = Math.min(100, Math.round((sel?.samples.length || 0)/G_GOOD*100)); }
    else if (c){ col = c.color; name = c.name; pct = Math.round(Gest.conf*100); why = Page.cur === 'mission' && S.gestureMode ? 'Your conditions react to it' : 'Steady · the vehicle would see this gesture'; }
    else { name = !Gest.hand ? 'No hand' : r?.g ? `Checking ${r.g.name}…` : 'No gesture'; why = r?.why || 'Show your hand to the laptop camera'; }
    $('#gDetSw').style.background = col; $('#gDetName').textContent = name; $('#gDetWhy').textContent = why;
    $('#gDetPct').textContent = Gest.rec ? (sel?.samples.length || 0) : pct + '%'; $('#gDetPct').nextElementSibling.textContent = Gest.rec ? 'samples' : 'sure';
    $('#gDetBar').style.width = pct + '%'; $('#gDetBar').style.background = col;
  },
  /* the hand skeleton, drawn in the picture's own space (the pane's mirror / zoom apply to it too) */
  draw(){
    const cv = $('#gOv'), box = $('#gView'); if (!cv || !box || $('#gStage').hidden) return;
    const W = box.clientWidth, H = box.clientHeight, dpr = devicePixelRatio || 1;
    if (cv.width !== Math.round(W*dpr) || cv.height !== Math.round(H*dpr)){ cv.width = Math.round(W*dpr); cv.height = Math.round(H*dpr); }
    const x = cv.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
    const v = $('#gVideo'), P = Gest.pts; if (!P || !S.gSkel || !v.videoWidth) return;
    const rc = contentRect(W, H, v.videoWidth, v.videoHeight), pt = p => [rc.x + p.x*rc.w, rc.y + p.y*rc.h];
    const col = Gest.rec ? '#F0434F' : Gest.cur ? Gest.cur.color : '#FFFFFF';
    x.lineCap = 'round'; x.lineWidth = 4; x.strokeStyle = col; x.globalAlpha = .9;
    for (const [a, b] of HAND_LINKS){ const [ax, ay] = pt(P[a]), [bx, by] = pt(P[b]); x.beginPath(); x.moveTo(ax, ay); x.lineTo(bx, by); x.stroke(); }
    x.globalAlpha = 1;
    P.forEach((p, i) => { const [px, py] = pt(p); x.beginPath(); x.arc(px, py, [4, 8, 12, 16, 20].includes(i) ? 5.5 : 4, 0, 7); x.fillStyle = '#fff'; x.fill(); x.lineWidth = 2; x.strokeStyle = col; x.stroke(); });
  },
  tool(k){
    if (k === 'power') GCam.toggle();
    else if (k === 'switch') GCam.switchCam();
    else if (k === 'mirror' || k === 'flip' || k === 'rot' || k === 'skel'){ const f = {mirror:'gMirror', flip:'gFlip', rot:'gRot', skel:'gSkel'}[k]; S[f] = !S[f]; saveS(); this.renderStage(); this.draw(); }
    else if (k === 'zoom'){ S.gZoom = (S.gZoom || 1) % 3 + 1; saveS(); this.renderStage(); toast(`Laptop camera zoom ${S.gZoom}x`); }
    else if (k === 'full'){ document.fullscreenElement ? document.exitFullscreen() : $('#gStage').requestFullscreen?.(); }
  },

  /* ---------- Gesture control (Conditions + Mission): keyboard off, hand drives ---------- */
  setMode(on){
    if (on && ['search', 'reveal', 'run'].includes(Mission.state) && !S.gestureMode) toast('Gesture control is on for the rest of this mission', 'warn');
    S.gestureMode = !!on; saveS();
    if (on){
      Drive.stopAll();
      if (!Gest.ready().length) toast(`Gesture control is on, but no gesture has ${G_MIN}+ samples yet. Record gestures in Step 1 (Gesture switch).`, 'warn');
      else toast('Gesture control ON: keyboard driving is off. On the Mission page the laptop camera opens next to the vehicle camera.', 'ok');
    } else toast('Gesture control off: you drive with the keyboard again', 'ok');
    this.renderSplit(); $('#modeBar') && ($('#modeBar').dataset.k = ''); Rules.renderBar(); renderRuleLive(); renderHud(); renderStepper();
    if (Page.cur === 'rules') renderRuleList();
  },
  renderModeBtns(){
    $$('[data-gmode]').forEach(b => { b.classList.toggle('on', !!S.gestureMode); b.setAttribute('aria-checked', S.gestureMode ? 'true' : 'false'); });
    $('#drivePanel')?.classList.toggle('gesture', gestOn());
  },

  /* ---------- Step 1 with the Gesture switch on ---------- */
  renderCollect(){
    const on = !!S.gCollect, sw = $('#gSwitch');
    sw.classList.toggle('on', on); sw.setAttribute('aria-checked', on ? 'true' : 'false');
    $('#pCollect').classList.toggle('gmode', on);
    const ph = $('#pCollect .phead p'); ph.dataset.obj = ph.dataset.obj || ph.textContent;
    ph.textContent = on ? 'Name a gesture, then hold Record while you show it to the laptop camera.' : ph.dataset.obj;
    $('#objName').placeholder = on ? 'Gesture name, e.g. Thumbs up' : 'Object name, e.g. Traffic signal';
    $('#objName').maxLength = 28;
    $('#oListT').textContent = 'All objects';
    if (on){ $('#offWrap').hidden = true; this.renderSel(); this.renderList(); }
  },
  /* one list for objects and gestures (renderObjects draws it); these are the gesture buttons */
  renderList(){ renderObjects(); },
  listItems(){
    return Gest.list.map(g => {
      const k = g.samples.length, last = g.samples.at(-1), lv = k >= G_GOOD ? 'ok' : k >= G_MIN ? 'mid' : '';
      return `<button class="obj${S.gCollect && g.id === Gest.sel ? ' sel' : ''}" data-gid="${g.id}" style="--c:${g.color}"><span class="th">${last ? `<img src="${last.url}" alt="">` : icon('i-hand')}</span><span style="min-width:0"><b>${esc(g.name)}</b><small><i class="${lv}"></i>${k} sample${k === 1 ? '' : 's'} · gesture</small></span></button>`;
    }).join('');
  },
  renderSel(){
    if (!S.gCollect) return;
    const g = Gest.byId(Gest.sel), box = $('#selCard');
    if (!g){ box.style.removeProperty('--c'); box.innerHTML = `<div class="pb" style="padding:1.6rem;text-align:center"><span class="gbig">${icon('i-hand')}</span><b style="font-family:var(--f-d);font-size:1.2rem;display:block">No gesture selected</b><p class="hint" style="margin-top:.3rem">Add a gesture above, or pick one from the list below. The laptop camera opens on the right of the screen.</p></div>`; return; }
    box.style.setProperty('--c', g.color);
    box.innerHTML = `<div class="selhead"><span class="sw"></span><input id="gName" value="${esc(g.name)}" maxlength="28" aria-label="Gesture name"><div class="row"><span class="tag violet">${icon('i-hand', 'width:13px;height:13px')}Gesture</span><button class="ibtn danger" id="gDel" title="Delete gesture" aria-label="Delete gesture">${icon('i-trash')}</button></div></div>
      <div class="capzone"><button class="capbtn" id="gRecBtn" title="Hold to record (or hold C)" aria-label="Hold to record"></button>
        <div class="capinfo grow"><b id="gCount">0</b><small id="gHint"></small><div class="meter"><i id="gMeter"></i></div></div>
        <button class="btn btn--sm btn--ghost" id="gClear">Clear samples</button></div>
      <div class="aiopts"><p class="hint">${icon('i-sparkle')}<span>Hold <b>Record</b> and show <b>${esc(g.name)}</b> to the <b>laptop camera</b>. Move your hand closer and farther, tilt it a little. Record in <b>2 or 3 sessions</b>, ${G_GOOD}+ samples. A hand it was not taught means <b>no gesture</b>: the vehicle stays still.</span></p></div>
      <div class="gallery" id="gGal"></div>`;
    this.renderGallery(); this.renderSelCount();
  },
  renderGallery(){
    const el = $('#gGal'), g = Gest.byId(Gest.sel); if (!el || !g) return;
    el.innerHTML = g.samples.length ? '' : '<div class="gempty">No samples yet. Hold Record while the laptop camera sees your hand.</div>';
    [...g.samples].reverse().slice(0, 120).forEach(s => this.addGalleryItem(s, false));
  },
  addGalleryItem(s, fresh){
    const el = $('#gGal'); if (!el) return; el.querySelector('.gempty')?.remove();
    const d = document.createElement('div'); d.className = 'ggi'; d.dataset.sid = s.id; d.innerHTML = `<img src="${s.url}" alt=""><button title="Delete sample" aria-label="Delete sample">${icon('i-x')}</button>`;
    fresh ? el.prepend(d) : el.appendChild(d);
    if (fresh && el.children.length > 120) el.lastElementChild.remove();
  },
  renderSelCount(){
    const g = Gest.byId(Gest.sel); if (!g || !$('#gCount')) return;
    const n = g.samples.length; $('#gCount').textContent = n;
    $('#gHint').textContent = n < G_MIN ? `samples · ${G_MIN - n} more to use it` : n < G_GOOD ? `samples · aim for ${G_GOOD}+, in 2 or 3 sessions` : 'samples · great!';
    $('#gMeter').style.width = Math.min(100, n/G_GOOD*100) + '%';
    $('#cTotal').textContent = `${Gest.total()} samples`;
  },
  toggleCollect(){
    if (Shoot.on) Shoot.stop(); Gest.stopRec();
    S.gCollect = !S.gCollect; saveS();
    renderCollect(); this.renderSplit(); renderDet(); renderMode();
    toast(S.gCollect ? 'Gesture switch ON: new names are gestures, recorded with the laptop camera' : 'Gesture switch off: back to objects and photos', 'ok');
  },

  /* ---------- events (once) ---------- */
  init(){
    $('#gSwitch').addEventListener('click', () => this.toggleCollect());
    $('#gEmBtn').addEventListener('click', () => GCam.start());
    $$('#gTools [data-g]').forEach(b => b.addEventListener('click', () => this.tool(b.dataset.g)));
    $$('[data-gmode]').forEach(b => b.addEventListener('click', () => this.setMode(!S.gestureMode)));
    const sd = $('#gSteady'), so = $('#gSteadyOut'), st = $('#gStrict'), sto = $('#gStrictOut');
    sd.value = S.gSteady; setRange(sd); so.textContent = S.gSteady;
    sd.addEventListener('input', () => { S.gSteady = +sd.value; setRange(sd); so.textContent = S.gSteady; saveS(); });
    st.value = S.gStrict; setRange(st); sto.textContent = G_STRICT[S.gStrict][0];
    st.addEventListener('input', () => { S.gStrict = +st.value; setRange(st); sto.textContent = G_STRICT[S.gStrict][0]; saveS(); });
    /* Collect: gesture list, the selected gesture card */
    $('#objList').addEventListener('click', e => { const o = e.target.closest('[data-gid]'); if (o){ e.stopPropagation(); if (!S.gCollect) this.toggleCollect(); Gest.select(o.dataset.gid); } }, true);
    const sc = $('#selCard');
    sc.addEventListener('pointerdown', e => { const b = e.target.closest('#gRecBtn'); if (!b) return; e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch {} Gest.startRec(); });
    ['pointerup', 'pointercancel'].forEach(ev => document.addEventListener(ev, () => { if (Gest.rec && !Gest.recKey) Gest.stopRec(); }));
    sc.addEventListener('click', async e => {
      if (!S.gCollect) return; const g = Gest.byId(Gest.sel); if (!g) return;
      if (e.target.closest('#gDel')){ if (await modal({title:`Delete “${g.name}”?`, text:`Its ${g.samples.length} samples are removed from this device.`, ok:'Delete', danger:true})){ Gest.remove(g.id); toast(`Deleted ${g.name}`); } }
      else if (e.target.closest('#gClear')){ if (g.samples.length && await modal({title:`Clear samples of “${g.name}”?`, text:'The gesture stays. Record new samples afterwards.', ok:'Clear', danger:true})){ Gest.clear(g.id); this.renderGallery(); this.renderSelCount(); } }
      else { const b = e.target.closest('.ggi button'); if (b){ const d = b.closest('.ggi'); Gest.delSample(g.id, d.dataset.sid); d.remove(); this.renderSelCount(); } }
    });
    sc.addEventListener('change', e => { if (e.target.id !== 'gName') return; if (!Gest.rename(Gest.sel, e.target.value)){ toast('Name is empty or already used', 'warn'); e.target.value = Gest.byId(Gest.sel)?.name || ''; } else toast('Gesture renamed. Update conditions that use the old name.', 'ok'); });
    addEventListener('blur', () => { if (Gest.rec) Gest.stopRec(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && Gest.rec) Gest.stopRec(); });
    this.renderModeBtns();
  }
};

/* live check on the Conditions page: which gesture conditions would fire */
function gestLive(){
  const on = Rules.on(), used = on.some(r => isG(r) || (r.acts || []).some(s => (s.subs || []).some(isG)));
  if (!used) return '';
  if (!gestOn()) return `<div class="uslive"><p class="hint">${icon('i-hand')}You have gesture conditions. They work inside a <b>Gesture zone</b> (DO → Zones → Gesture zone, or <code>gesture_zone()</code> in code): the keyboard goes off and the laptop camera opens next to the vehicle camera.</p></div>`;
  if (!GCam.on) return `<div class="uslive"><p class="hint">${icon('i-hand')}Gesture zone is on: the laptop camera is opening…</p></div>`;
  const c = Gest.cur, rows = [];
  for (const r of on.filter(isG)) rows.push(`<div class="rlh ${c && norm(c.name) === norm(r.label) ? 'go' : ''}" style="--c:#7C5CFF">${icon('i-hand')}<span>${esc(r.label)} · ${c && norm(c.name) === norm(r.label) ? 'Would' : 'when shown it would'}: ${actsText(r.acts, t => t, r)}</span></div>`);
  return `<div class="uslive"><p class="hint">${icon('i-hand')}Laptop camera: <b>${c ? esc(c.name) : Gest.hand ? 'unknown hand' : 'no hand'}</b></p>${rows.join('')}</div>`;
}
