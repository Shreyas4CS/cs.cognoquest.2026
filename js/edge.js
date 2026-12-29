'use strict';
/* =====================================================================
   EDGE PANEL · tools on every screen, like the edge panel on a phone.
   The orange tab on the right edge opens it (tap it or swipe it left).
   It hides by itself: the open panel after EDGE_HIDE, the tab shrinks to a
   thin line after EDGE_TUCK (still works: tap or point at it).
   Drag the tab up or down to move it; the place is saved on this device.
   Vehicle camera is not listed on laptops; phones have no edge panel (js/device.js).
   To add a tool: add a line to EDGE_TOOLS.
     view = the screen it opens (View.set)   hash = its web address
     or  run:() => { … }  for a tool that does something else
     when = show it only then   state = live status: {dot:'ok|busy|bad|', s:'text'}
   ===================================================================== */
const EDGE_TOOLS = [
  {id:'phone', t:'Vehicle camera', icon:'i-phone', when:() => View.cur === 'app',
    run:() => Source.remote && Source.kind !== 'phone' ? Source.phone() : openPair(),
    state:() => Source.remote ? Source.off ? {dot:'busy', s:'Paused, still connected'} : {dot:'ok', s:'Connected'} : {dot:Link.state === 'bad' ? 'bad' : '', s:'Not connected · tap to link the phone'}},
  {id:'ble',   t:'Vehicle', icon:'i-bt', when:() => View.cur === 'app', run:() => bleToggle(),
    state:() => BLE.connected ? {dot:'ok', s:'Connected' + (BLE.name || BLE.dev?.name ? ' · ' + (BLE.name || BLE.dev.name) : '')} : BLE.connecting ? {dot:'busy', s:'Connecting…'} : {dot:'', s:'Not connected · tap to connect'}},
  {id:'flash', t:'Flash code',     s:'Put a code on the ESP32', icon:'i-upload', view:'flash', hash:'flash'},
  {id:'test',  t:'Test vehicle',   s:'Check motors and Bluetooth', icon:'i-motor', view:'test', hash:'test'},
  {id:'tut',   t:'Tutorials',      s:'Videos and manuals', icon:'i-book', view:'tut', hash:'tutorials'},
  {id:'app',   t:'User mode',      s:'Collect, train and drive', icon:'i-robot', view:'app', hash:'app'},
  {id:'cam',   t:'Vehicle camera', s:'Use this device as the camera', icon:'i-phone', view:'cam', hash:'cam', when:() => View.cur !== 'app'},
  {id:'admin', t:'Admin mode',     s:'For organisers', icon:'i-shield', view:'admin', hash:'admin'},
  {id:'home',  t:'Home',           s:'Back to the first page', icon:'i-home', view:'home', hash:''}
];
const EDGE_HIDE = 6000, EDGE_TUCK = 4000;                             // milliseconds without a touch
const Edge = {
  hideT:0, tuckT:0, mouse:false, open:false, drag:null, moved:false,
  set(on, keys){
    if (this.open === on) return; this.open = on;
    if (on) this.render();
    $('#edge').classList.toggle('open', on); $('#edgeTab').setAttribute('aria-expanded', on);
    $('#edgePanel').inert = !on; this.mouse = false; this.wake();
    if (on && keys) $('#edgePanel button').focus();
    else if (!on){ if (keys) $('#edgeTab').focus(); else document.activeElement?.closest?.('#edge') && document.activeElement.blur(); }   // Space must stay the stop key
  },
  /* start the waiting time again */
  wake(){
    clearTimeout(this.hideT); clearTimeout(this.tuckT); $('#edge').classList.remove('tuck');
    if (this.open) this.hideT = setTimeout(() => { if (this.mouse || $('#edgePanel :focus-visible')) this.wake(); else this.set(false); }, EDGE_HIDE);   // not while the mouse or keyboard is in it
    else this.tuckT = setTimeout(() => { if (this.drag) this.wake(); else $('#edge').classList.add('tuck'); }, EDGE_TUCK);
  },
  render(){
    $('#edgeList').innerHTML = EDGE_TOOLS.filter(x => (!x.view || Device.can(x.view)) && (!x.when || x.when())).map(x => { const here = x.view && x.view === View.cur, st = x.state?.();
      return `<button class="edgei ${here ? 'on' : ''}" data-edge-tool="${x.id}" ${here ? 'aria-current="page"' : ''}><i>${icon(x.icon)}</i><span><b>${x.t}</b><small>${here ? 'You are here' : st ? esc(st.s) : x.s}</small></span>${st ? `<em class="dot" data-s="${st.dot}"></em>` : ''}</button>`; }).join('');
  },
  /* the phone or the vehicle connected / disconnected: update the open panel, without rebuilding the buttons */
  status(){
    if (!this.open) return;
    for (const x of EDGE_TOOLS){ const b = x.state && $(`[data-edge-tool="${x.id}"]`); if (b){ const st = x.state(); b.querySelector('small').textContent = st.s; b.querySelector('.dot').dataset.s = st.dot; } }
  },
  /* never leave a screen in the middle of something without asking */
  async mayLeave(){
    if (Flash.busy){ toast('The ESP32 is busy. Wait until it is finished.', 'warn'); return false; }
    if (View.cur === 'app' && (Mission.scanning() || Mission.state === 'reveal')) return modal({title:'Leave the mission?', text:'A mission is running. The vehicle stops and the timer keeps running while you are away.', ok:'Leave', danger:true});
    if (View.cur === 'cam' && Cam.conn) return modal({title:'Stop the vehicle camera?', text:'This device is sending video to a laptop. Leaving disconnects it.', ok:'Leave', danger:true});
    return true;
  },
  async use(id){
    const x = EDGE_TOOLS.find(k => k.id === id); this.set(false); if (!x) return;
    if (x.run){ x.run(); return; }
    if (x.view === View.cur || !(await this.mayLeave())) return;
    if (View.cur === 'cam') Cam.leave();
    Drive.stopAll(); go(x.view, x.hash);
  },
  place(p){ this.pos = clamp(p, 12, 88); $('#edge').style.setProperty('--ey', this.pos + '%'); },
  init(){
    const tab = $('#edgeTab'); this.place(+LS.get('edge.y', 50) || 50); $('#edgePanel').inert = true;
    tab.addEventListener('pointerdown', e => { this.wake(); this.drag = {id:e.pointerId, x:e.clientX, y:e.clientY, p:this.pos, way:''}; this.moved = false; try { tab.setPointerCapture(e.pointerId); } catch {} });
    tab.addEventListener('pointermove', e => {
      const d = this.drag; if (!d || e.pointerId !== d.id) return; const dx = e.clientX - d.x, dy = e.clientY - d.y;
      if (!d.way && Math.hypot(dx, dy) > 8){ d.way = Math.abs(dy) > Math.abs(dx) ? 'move' : 'swipe'; this.moved = true; }
      if (d.way === 'move') this.place(d.p + dy/innerHeight*100);
      else if (d.way === 'swipe' && dx < -14) this.set(true);
    });
    const end = () => { if (this.drag?.way === 'move') LS.set('edge.y', this.pos); this.drag = null; };
    tab.addEventListener('pointerup', end); tab.addEventListener('pointercancel', end);
    tab.addEventListener('click', e => { if (this.moved && e.detail){ this.moved = false; return; } this.set(!this.open, e.detail === 0); });
    $('#edgeShade').onclick = () => this.set(false); $('#edgeX').onclick = e => this.set(false, e.detail === 0);
    $('#edgeList').addEventListener('click', e => { const b = e.target.closest('[data-edge-tool]'); if (b) this.use(b.dataset.edgeTool); });
    const pn = $('#edgePanel'); for (const t of ['pointerdown', 'pointermove', 'scroll', 'keydown']) pn.addEventListener(t, () => this.open && this.wake(), {passive:true});
    pn.addEventListener('pointerover', e => { this.mouse = e.pointerType === 'mouse'; }); pn.addEventListener('pointerleave', () => { this.mouse = false; });
    this.wake(); let sx = null;                             // swipe right closes it
    pn.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, {passive:true});
    pn.addEventListener('touchend', e => { if (sx !== null && e.changedTouches[0].clientX - sx > 50) this.set(false); sx = null; });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && this.open) this.set(false, true); });
    addEventListener('hashchange', () => this.set(false));
  }
};
Edge.init();
