'use strict';
/* CognoQuest Studio · ROAD LINE
   On the mat the signs stand on the footpath. A strip of tape across the road,
   next to the sign (or just before it), marks the spot where the vehicle must act.
   1. the AI reads the sign as the vehicle comes closer: we remember it ("sign memory")
   2. the camera finds the line in the lower part of the picture (simple colour check, no AI)
   3. when the line reaches the trigger height, the remembered sign "fires":
      conditions set to "at the line" run, and at_line("sign") is true in Text code.
   A line is a long, thin, horizontal band of one colour: lane markings along the road
   are vertical, so they are not taken for a line. */

const LINE_COLS = {
  white: {t:'White', sw:'#F4F4F4'},
  black: {t:'Black', sw:'#1D1D22'},
  yellow:{t:'Yellow', sw:'#F7C925', hsv:[50, .7, .85]},
  blue:  {t:'Blue', sw:'#1E7BE0', hsv:[212, .7, .65]},
  pick:  {t:'Pick from camera'}
};
const LINE_DEF = {lineCol:'white', lineRGB:null, lineAt:.72, lineMem:4, lineShow:false};
for (const [k, v] of Object.entries(LINE_DEF)) if (S[k] === undefined) S[k] = v;

function rgbHsv(r, g, b){
  r /= 255; g /= 255; b /= 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d){ h = mx === r ? ((g - b)/d) % 6 : mx === g ? (b - r)/d + 2 : (r - g)/d + 4; h *= 60; if (h < 0) h += 360; }
  return [h, mx ? d/mx : 0, mx];
}
const hueGap = (a, b) => { const d = Math.abs(a - b) % 360; return d > 180 ? 360 - d : d; };

/* the colour test for one pixel. med = the typical brightness of the road (so white / black work in any light) */
function lineMatcher(col, rgb, med){
  if (col === 'white') return (h, s, v) => s < .28 && v > Math.max(.42, med + .2);
  if (col === 'black') return (h, s, v) => v < Math.min(.36, med - .2);
  const t = col === 'pick' && rgb ? rgbHsv(...rgb) : LINE_COLS[col]?.hsv;
  if (!t) return () => false;
  const [th, ts, tv] = t;
  if (ts < .2) return (h, s, v) => s < .3 && Math.abs(v - tv) < .16;        // a grey / white / black tape picked from the camera
  return (h, s, v) => hueGap(h, th) < 22 && s > Math.max(.2, ts*.5) && v > tv*.45;
}

/* find the nearest line in the picture. data = RGBA of rows y0..y1 of a W-wide picture.
   The line can be tilted (the vehicle comes at an angle), so a few slopes are tried (±30°).
   returns {y, top, bot, cov, deg} as fractions of the picture height (y = middle of the band, at the centre), or null */
const LINE_SLOPES = [-30, -22, -15, -8, 0, 8, 15, 22, 30].map(d => [d, Math.tan(d*Math.PI/180)]);
function findLine(data, W, H, y0, y1, col, rgb){
  const SX = 2, SY = 2, nx = Math.floor(W/SX), ny = Math.floor((y1 - y0)/SY);
  const vs = [];                                                     // the road's typical brightness (median of a sample)
  for (let y = y0; y < y1; y += 8) for (let x = 0; x < W; x += 16){ const p = ((y - y0)*W + x)*4; vs.push(Math.max(data[p], data[p + 1], data[p + 2])/255); }
  vs.sort((a, b) => a - b); const med = vs[vs.length >> 1] || .5;
  const ok = lineMatcher(col, rgb, med), M = new Uint8Array(nx*ny);
  let all = 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++){ const p = (j*SY*W + i*SX)*4, [h, s, v] = rgbHsv(data[p], data[p + 1], data[p + 2]); if (ok(h, s, v)){ M[j*nx + i] = 1; all++; } }
  if (all > nx*ny*.6 || all < nx*.25) return null;                   // the whole picture is that colour, or almost nothing is
  const MIN = .34, cx = nx/2;
  /* tape has road right above and right below it. A wheel, a shadow or a dark object goes on in the same colour: share of road in one row */
  const road = (j, sl, a, b) => { let n = 0, free = 0; for (let i = a; i <= b; i++){ const q = Math.round(j + (i - cx)*sl); if (q < 0 || q >= ny) continue; n++; if (!M[q*nx + i]) free++; } return n < (b - a + 1)*.5 ? null : free/n; };
  let pick = null;
  for (const [deg, tg] of LINE_SLOPES){
    const sl = tg*SX/SY;                                             // rows moved per column
    const rows = [];
    for (let j = -Math.ceil(Math.abs(sl)*cx); j < ny + Math.ceil(Math.abs(sl)*cx); j++){
      let run = 0, best = 0, gap = 0, seen = 0, end = 0;
      for (let i = 0; i < nx; i++){
        const r = Math.round(j + (i - cx)*sl); if (r < 0 || r >= ny){ run = 0; gap = 0; continue; }
        seen++;
        if (M[r*nx + i]){ run += 1 + gap; gap = 0; if (run > best){ best = run; end = i; } }
        else if (run && gap < 3) gap++;                              // small holes (glare, dirt) are allowed
        else { run = 0; gap = 0; }
      }
      rows.push({j, cov:seen > nx*.5 ? best/nx : 0, a:end - best + 1, b:end});
    }
    /* a line: a few neighbouring rows, each with one long run across the road */
    let cur = null, miss = 0; const bands = [];
    for (const r of rows){
      if (r.cov >= MIN){ if (!cur) cur = {top:r.j, bot:r.j, cov:0, n:0, best:0}; if (r.cov > cur.best){ cur.best = r.cov; cur.a = r.a; cur.b = r.b; } cur.bot = r.j; cur.cov += r.cov; cur.n++; miss = 0; }
      else if (cur && ++miss > 1){ bands.push(cur); cur = null; miss = 0; }
    }
    if (cur) bands.push(cur);
    for (const b of bands){
      const th = (b.bot - b.top + 1)*SY*Math.cos(deg*Math.PI/180)/H;
      if (b.n < 2 || th < .012 || th > .22) continue;
      if (b.best*W < th*H*4) continue;                               // long and thin, not a block
      const m = 2 + Math.round((b.bot - b.top + 1)*.25), up = road(b.top - m, sl, b.a, b.b), dn = road(b.bot + m, sl, b.a, b.b);
      if ((up === null && dn === null) || (up !== null && up < .7) || (dn !== null && dn < .7)) continue;
      const c = {deg, top:y0 + b.top*SY, bot:y0 + (b.bot + 1)*SY, cov:b.cov/b.n};
      /* the nearest line (lowest in the picture) wins; for the same line, the slope that fits it best */
      if (!pick || c.bot > pick.bot + H*.04 || (Math.abs(c.bot - pick.bot) <= H*.04 && c.cov > pick.cov)) pick = c;
    }
  }
  if (!pick) return null;
  return {y:(pick.top + pick.bot)/2/H, top:pick.top/H, bot:pick.bot/H, cov:pick.cov, deg:pick.deg};
}

const Line = {
  band:null, inN:0, outT:0, armed:true, cool:0, hitAt:0, ev:null, pend:0, mem:new Map(), block:new Map(), n:0, picking:false, last:null,
  /* is anything using the line? (conditions "at the line", at_line() in Text code, or the line is shown) */
  used(){
    const now = performance.now(); if (now - (this.uT || 0) < 1000) return this.uV; this.uT = now;
    const r = typeof Rules !== 'undefined' && Rules.on().some(x => x.line);
    const c = typeof CodeMode !== 'undefined' && CodeMode.on() && typeof CodeStore !== 'undefined' && /\bat_line\s*\(/.test(JSON.stringify(CodeStore.d));
    return (this.uV = !!(r || c || S.lineShow));
  },
  want(){ return typeof View !== 'undefined' && View.cur === 'app' && Page.cur === 'mission' && Source.kind !== 'none'; },
  /* every AI frame: what the AI sees now (sign memory) */
  see(c, now = performance.now()){
    if (!c || c.bg) return;
    if ((this.block.get(c.id) || 0) > now) return;                   // this sign just fired at a line
    this.mem.set(c.id, {c, t:now});
    if (this.pend && now < this.pend){ this.pend = 0; this.emit(c, now); }   // the line came first, the sign right after
  },
  /* every frame on the Mission page: look for the line */
  tick(ctx, W, H, now = performance.now()){
    const y0 = Math.floor(H*.38), y1 = Math.floor(H*.98);
    let b = null;
    try { b = findLine(ctx.getImageData(0, y0, W, y1 - y0).data, W, H, y0, y1, S.lineCol, S.lineRGB); } catch (e) { b = null; }
    this.band = b ? {...b, t:now} : (this.band && now - this.band.t < 250 ? this.band : null);   // keep it for a moment (one missed frame)
    const inZone = !!b && b.y >= S.lineAt;
    /* a real line comes closer from further away. Something dark that is just there (the vehicle's own wheels) never does */
    if (b && b.y < S.lineAt - .03){ this.came = true; } if (b) this.seenT = now; else if (now - (this.seenT || 0) > 1500) this.came = false;
    if (inZone){ this.inN++; this.outT = now; }
    else { this.inN = 0; if (now - this.outT > 450) this.armed = true; }
    if (this.inN >= 2 && this.came && this.armed && now > this.cool) this.hit(now);
    if (this.pend && now >= this.pend){ this.pend = 0; this.ev = {name:'', c:null, t:now, n:++this.n}; this.last = this.ev; renderLine(); }
  },
  /* the vehicle reached a line: which sign is it for? the newest sign seen in the last few seconds */
  hit(now){
    this.armed = this.came = false; this.cool = now + 1500; this.hitAt = now;
    let best = null;
    for (const m of this.mem.values()) if (now - m.t <= S.lineMem*1000 && (this.block.get(m.c.id) || 0) <= now && (!best || m.t > best.t)) best = m;
    if (best) this.emit(best.c, now); else this.pend = now + 1200;  // no sign yet: the first sign in the next 1.2 s
    renderLine();
  },
  emit(c, now){
    this.ev = {name:c.name, c, t:now, n:++this.n}; this.last = this.ev;
    this.mem.delete(c.id); this.block.set(c.id, now + 3500);       // one sign, one line
    if (typeof Rules !== 'undefined' && Rules.active()) Rules.onLine(this.ev);
    renderLine();
  },
  /* for Text code: at_line() / at_line("stop") are true for 1 s after the line */
  frame(now = performance.now()){ return {any:now - this.hitAt < 1000, label:this.ev && now - this.ev.t < 1000 ? this.ev.name : ''}; },
  reset(){ this.band = null; this.came = false; this.inN = 0; this.armed = true; this.cool = 0; this.ev = null; this.pend = 0; this.mem.clear(); this.block.clear(); },
  /* draw the trigger line and the line found, on the camera picture */
  draw(x, rc, k){
    if (!this.want() || !(this.used() || this.picking)) return;
    const ty = rc.y + S.lineAt*rc.h, now = performance.now(), fresh = this.ev && now - this.ev.t < 1600;
    x.save();
    x.setLineDash([10, 8]); x.lineWidth = 2; x.strokeStyle = fresh ? '#FF5468' : 'rgba(255,177,86,.9)';
    x.beginPath(); x.moveTo(rc.x + 8, ty); x.lineTo(rc.x + rc.w - 8, ty); x.stroke(); x.setLineDash([]);
    x.font = '700 11px "Plus Jakarta Sans",system-ui,sans-serif'; x.fillStyle = 'rgba(255,177,86,.95)'; x.textBaseline = 'bottom';
    x.fillText('ACT HERE', rc.x + 12, ty - 4);
    const b = this.band;
    if (b){
      const y0 = rc.y + b.top*rc.h, h = Math.max(4, (b.bot - b.top)*rc.h), hot = b.y >= S.lineAt;
      x.fillStyle = hot ? 'rgba(255,84,104,.32)' : 'rgba(30,155,255,.26)'; x.fillRect(rc.x, y0, rc.w, h);
      x.lineWidth = 2; x.strokeStyle = hot ? '#FF5468' : '#1E9BFF'; x.strokeRect(rc.x + 1, y0, rc.w - 2, h);
      x.fillStyle = '#fff'; x.textBaseline = 'top'; x.fillText(hot ? 'LINE REACHED' : 'LINE', rc.x + rc.w - 110, y0 + h + 3);
    }
    if (fresh && this.ev.name){
      const t = `LINE → ${this.ev.name.toUpperCase()}`; x.font = '800 15px "Plus Jakarta Sans",system-ui,sans-serif';
      const w = x.measureText(t).width + 24, cx = rc.x + (rc.w - w)/2, cy = ty - 44;
      x.fillStyle = 'rgba(255,84,104,.92)'; rr(x, cx, cy, w, 30, 15); x.fill(); x.fillStyle = '#fff'; x.textBaseline = 'middle'; x.fillText(t, cx + 12, cy + 15);
    }
    x.restore();
  },
  /* "Pick from camera": tap the tape on the picture */
  pickAt(e){
    const st = $('#stage').getBoundingClientRect(), rc = contentRect(st.width, st.height, proc.width, proc.height), k = rc.w/proc.width;
    let px = (e.clientX - st.left - rc.x)/k, py = (e.clientY - st.top - rc.y)/k;
    if (S.mirror) px = proc.width - px;
    if (px < 0 || py < 0 || px >= proc.width || py >= proc.height) return;
    const d = pctx.getImageData(Math.max(0, Math.round(px) - 3), Math.max(0, Math.round(py) - 3), 7, 7).data; let r = 0, g = 0, bl = 0, n = 0;
    for (let i = 0; i < d.length; i += 4){ r += d[i]; g += d[i + 1]; bl += d[i + 2]; n++; }
    S.lineRGB = [Math.round(r/n), Math.round(g/n), Math.round(bl/n)]; S.lineCol = 'pick'; saveS();
    this.picking = false; $('#stage').classList.remove('lnpick'); toast('Line colour saved. Drive up to the line to test it.', 'ok'); renderLine();
  }
};

/* ---------- Mission page: the Road line card ---------- */
let lnT = 0;
function renderLine(force){
  const el = $('#lnBody'); if (!el) return;
  const now = performance.now(); if (!force && now - lnT < 200) return; lnT = now;
  const b = Line.band, ev = Line.last, fresh = ev && now - ev.t < 4000;
  const tag = $('#lnTag');
  tag.className = 'tag ' + (fresh ? 'bad' : b ? 'sky' : '');
  tag.textContent = fresh ? (ev.name ? `Line → ${ev.name}` : 'Line · no sign') : b ? (b.y >= S.lineAt ? 'Line reached' : 'Line seen') : Line.used() ? 'Looking for a line' : 'Off';
  if (!force && el.dataset.built) { const s = $('#lnLive'); if (s) s.innerHTML = lnLive(); return; }
  el.dataset.built = 1;
  const sw = S.lineCol === 'pick' && S.lineRGB ? `rgb(${S.lineRGB.join(',')})` : '';
  el.innerHTML = `<p class="hint" style="margin:0 0 .6rem">Stick a strip of tape <b>across the road</b>, next to each sign (or just before it). The vehicle reads the sign, then acts <b>when it reaches the line</b>. Use it in a condition (<b>at the line</b>) or in Text code: <code>at_line("stop sign")</code>.</p>
    <div class="lnrow"><b>Line colour</b><div class="lncols">${Object.entries(LINE_COLS).map(([k, c]) => `<button data-lncol="${k}" class="${S.lineCol === k ? 'on' : ''}">${k === 'pick' ? `<i style="background:${sw || 'conic-gradient(#F44,#FC2,#4C4,#29F,#C4F,#F44)'}"></i>` : `<i style="background:${c.sw}"></i>`}${c.t}</button>`).join('')}</div></div>
    ${Line.picking ? `<p class="hint cwarn">Tap the tape on the camera picture.</p>` : ''}
    <label class="field lnfield">Act when the line is <output class="mono">${S.lineAt >= .85 ? 'very near' : S.lineAt >= .7 ? 'near' : S.lineAt >= .58 ? 'medium' : 'far'}</output><input type="range" id="lnAt" min=".5" max=".92" step=".02" value="${S.lineAt}"><small class="hint">The orange <b>ACT HERE</b> line on the camera. Lower = closer to the vehicle.</small></label>
    <label class="field lnfield">Remember the sign for <output class="mono">${S.lineMem} s</output><input type="range" id="lnMem" min="2" max="8" step="1" value="${S.lineMem}"><small class="hint">The sign must be seen this long before the line at most.</small></label>
    <label class="tgrow" style="margin:.4rem 0 .7rem;cursor:pointer">Show the line on the camera<button type="button" class="toggle ${S.lineShow ? 'on' : ''}" id="lnShow" role="switch" aria-checked="${!!S.lineShow}"></button></label>
    <div class="lnlive" id="lnLive">${lnLive()}</div>`;
  $$('#lnBody input[type=range]').forEach(r => typeof setRange === 'function' && setRange(r));
}
function lnLive(){
  const b = Line.band, ev = Line.last, now = performance.now();
  const mem = [...Line.mem.values()].filter(m => now - m.t <= S.lineMem*1000).sort((a, c) => c.t - a.t)[0];
  return `<span class="lnst ${b ? (b.y >= S.lineAt ? 'hot' : 'on') : ''}"><i></i>${b ? (b.y >= S.lineAt ? 'Line reached' : 'Line seen') : 'No line'}</span>
    <span class="lnst ${mem ? 'on' : ''}"><i></i>${mem ? `Sign in memory: <b>${esc(mem.c.name)}</b>` : 'No sign in memory'}</span>
    ${ev ? `<span class="lnst last"><i></i>Last line: <b>${ev.name ? esc(ev.name) : 'no sign found'}</b> · ${Math.round((now - ev.t)/1000)} s ago</span>` : ''}`;
}
document.addEventListener('click', e => {
  const c = e.target.closest('[data-lncol]');
  if (c){ const k = c.dataset.lncol; if (k === 'pick'){ Line.picking = true; $('#stage').classList.add('lnpick'); toast('Tap the tape on the camera picture', 'ok'); } else { S.lineCol = k; Line.picking = false; $('#stage').classList.remove('lnpick'); saveS(); } renderLine(true); return; }
  if (e.target.closest('#lnShow')){ S.lineShow = !S.lineShow; saveS(); Line.uT = 0; renderLine(true); }
});
document.addEventListener('input', e => {
  if (e.target.id === 'lnAt'){ S.lineAt = +e.target.value; saveS(); e.target.previousElementSibling.textContent = S.lineAt >= .85 ? 'very near' : S.lineAt >= .7 ? 'near' : S.lineAt >= .58 ? 'medium' : 'far'; typeof setRange === 'function' && setRange(e.target); }
  if (e.target.id === 'lnMem'){ S.lineMem = +e.target.value; saveS(); e.target.previousElementSibling.textContent = S.lineMem + ' s'; typeof setRange === 'function' && setRange(e.target); }
});
/* the colour pick wins over tap-to-focus on the picture */
document.addEventListener('DOMContentLoaded', () => {
  $('#stage')?.addEventListener('click', e => { if (!Line.picking) return; e.stopPropagation(); e.preventDefault(); Line.pickAt(e); }, true);
  renderLine(true);
  setTimeout(() => { const d = $('#linePanel'); if (d && Line.used()) d.open = true; }, 300);   // open when a condition / code uses the line
});
setInterval(() => { if (Line.want()) renderLine(); }, 500);
if (typeof module !== 'undefined') module.exports = {findLine, rgbHsv, lineMatcher};
