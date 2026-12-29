/* Card sizes: every card (.panel) in the app gets a small bar at the bottom.
   ▲ makes it shorter, ▼ taller, drag the middle to set any size, double-click to go back to normal.
   The size is saved on this device. */
const Sizer = {
  STEP: 80, MIN: 140, SHOW: 240,
  key(p){
    const page = p.closest('.side')?.id || 'app';
    const h = p.id || (p.querySelector('.ph h2')?.textContent || '').trim();
    return h ? `sz:${page}:${h}` : '';
  },
  /* the list / gallery inside the card that scrolls: it grows or shrinks with the card */
  inner(p){
    let best = null, bh = 0;
    p.querySelectorAll('*').forEach(el => {
      if (!el.offsetParent || el.closest('.psz')) return;
      const cs = getComputedStyle(el);
      if (!/(auto|scroll)/.test(cs.overflowY) || (cs.maxHeight === 'none' && !el.dataset.szIn)) return;
      if (el.parentElement.closest('[data-sz-in]') && !el.dataset.szIn) return;
      const hh = el.getBoundingClientRect().height; if (hh > bh){ bh = hh; best = el; }
    });
    return best;
  },
  /* limits: never taller than what is inside the card, never taller than the space on screen */
  limits(p, q){
    const box = p.parentElement.closest('.pcol,.side'), scrolls = box && /(auto|scroll|hidden)/.test(getComputedStyle(box).overflowY) && box.clientHeight > 0;
    const room = Math.max(240, (scrolls ? box.clientHeight : innerHeight - 140) - 16);
    const full = p.offsetHeight + Math.max(0, p.scrollHeight - p.clientHeight) + (q ? Math.max(0, q.scrollHeight - q.clientHeight) : 0);
    return {full, min:Math.min(full, this.MIN), max:Math.max(this.MIN, Math.min(full, room))};
  },
  clear(p, q){
    if (q){ q.style.maxHeight = ''; q.style.height = ''; }
    ['height', 'maxHeight', 'flex', 'overflow'].forEach(k => p.style[k] = ''); p.classList.remove('sized');
  },
  set(p, h){
    const q = p.querySelector('[data-sz-in]') || this.inner(p), k = this.key(p); this.clear(p, q);
    if (h){
      const L = this.limits(p, q), h0 = p.offsetHeight; h = Math.round(Math.min(L.max, Math.max(L.min, h)));
      if (h >= L.full && h0 >= L.full) h = 0;                          // everything is visible anyway: back to normal
      else {
        if (q){ q.dataset.szIn = '1'; q.style.maxHeight = Math.max(60, q.offsetHeight + h - h0) + 'px'; }   // the list inside grows / shrinks with the card
        Object.assign(p.style, {height:'auto', maxHeight:h + 'px', flex:'none', overflow:'auto'}); p.classList.add('sized');
      }
    }
    if (!h && q) delete q.dataset.szIn;
    if (k){ if (h) LS.set(k, h); else LS.del(k); }
  },
  add(p){
    if (p.tagName === 'DETAILS'){ this.clear(p); p.querySelector(':scope > .psz')?.remove(); return; }   // a folding card sizes itself (open / closed)
    if (p.closest('.modal') || !p.offsetParent) return;                // not on screen: nothing to measure yet
    let bar = p.querySelector(':scope > .psz');
    if (bar){
      const q = p.querySelector('[data-sz-in]');
      if (p.classList.contains('sized') && !q && this.inner(p)) this.set(p, parseFloat(p.style.maxHeight));   // its list appeared later
      bar.hidden = !p.classList.contains('sized') && this.limits(p, this.inner(p)).full < this.SHOW;          // a small card has nothing to resize
      return;
    }
    bar = document.createElement('div');
    bar.className = 'psz';
    bar.title = 'Card height: ▲ shorter · ▼ taller · drag the middle · double-click = normal';
    bar.innerHTML = '<button type="button" data-d="-1" aria-label="Shorter">▲</button><span class="grip"></span><button type="button" data-d="1" aria-label="Taller">▼</button>';
    p.appendChild(bar);
    const k = this.key(p), saved = k ? +LS.get(k, 0) : 0;
    if (saved) this.set(p, saved);
    bar.hidden = !p.classList.contains('sized') && this.limits(p, this.inner(p)).full < this.SHOW;
    bar.addEventListener('click', e => { const b = e.target.closest('button'); if (b) this.set(p, p.offsetHeight + this.STEP * +b.dataset.d); });
    bar.addEventListener('dblclick', e => { if (!e.target.closest('button')) this.set(p, 0); });
    bar.querySelector('.grip').addEventListener('pointerdown', e => {
      e.preventDefault(); const y0 = e.clientY, h0 = p.offsetHeight, g = e.currentTarget;
      g.setPointerCapture(e.pointerId);
      const mv = ev => this.set(p, Math.max(1, h0 + ev.clientY - y0));
      const up = () => { for (const [t, f] of [['pointermove', mv], ['pointerup', up], ['pointercancel', up]]) g.removeEventListener(t, f); };
      g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up); g.addEventListener('pointercancel', up);
    });
  },
  scan(){ document.querySelectorAll('#vApp .panel').forEach(p => this.add(p)); },
  init(){
    this.scan(); let rt = 0;
    addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => document.querySelectorAll('#vApp .panel.sized').forEach(p => p.offsetParent && this.set(p, parseFloat(p.style.maxHeight))), 200); });
    let t = 0; new MutationObserver(() => { if (!t) t = setTimeout(() => { t = 0; this.scan(); }, 500); }).observe(document.getElementById('vApp') || document.body, {childList:true, subtree:true, attributes:true, attributeFilter:['hidden']});
  },
};
document.addEventListener('DOMContentLoaded', () => Sizer.init());
