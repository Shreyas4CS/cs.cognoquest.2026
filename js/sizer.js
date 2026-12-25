/* Card sizes: every card (.panel) in the app gets a small bar at the bottom.
   ▲ makes it shorter, ▼ taller, drag the middle to set any size, double-click to go back to normal.
   The size is saved on this device. */
const Sizer = {
  STEP: 80, MIN: 90,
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
  set(p, h){
    const q = p.querySelector('[data-sz-in]') || this.inner(p);
    if (q){ q.style.maxHeight = ''; q.style.height = ''; }
    ['height', 'maxHeight', 'flex', 'overflow'].forEach(k => p.style[k] = ''); p.classList.remove('sized');
    if (h){
      h = Math.max(this.MIN, Math.round(h));
      if (q){                                                          // grow / shrink the inner list so the card has no empty space
        q.dataset.szIn = '1';
        const extra = h - p.getBoundingClientRect().height, qh = Math.max(60, q.getBoundingClientRect().height + extra);
        q.style.maxHeight = qh + 'px'; q.style.height = qh + 'px';
      }
      Object.assign(p.style, {height:h + 'px', maxHeight:'none', flex:'none', overflow:'auto'}); p.classList.add('sized');
    } else if (q) delete q.dataset.szIn;
    const k = this.key(p); if (k){ if (h) LS.set(k, h); else LS.del(k); }
  },
  add(p){
    if (p.tagName === 'DETAILS'){ ['height', 'maxHeight', 'flex', 'overflow'].forEach(k => p.style[k] = ''); p.classList.remove('sized'); p.querySelector(':scope > .psz')?.remove(); return; }   // a folding card sizes itself (open / closed)
    if (p.querySelector(':scope > .psz') || p.closest('.modal')){
      if (p.classList.contains('sized') && !p.querySelector('[data-sz-in]') && this.inner(p)) this.set(p, parseFloat(p.style.height));   // its list appeared later
      return;
    }
    const bar = document.createElement('div');
    bar.className = 'psz';
    bar.title = 'Set how tall this card is: ▲ shorter · ▼ taller · drag the middle · double-click = normal';
    bar.innerHTML = '<button type="button" data-d="-1" aria-label="Shorter">▲</button><span class="grip"></span><button type="button" data-d="1" aria-label="Taller">▼</button>';
    p.appendChild(bar);
    const k = this.key(p), saved = k ? +LS.get(k, 0) : 0;
    if (saved) this.set(p, saved);
    bar.addEventListener('click', e => { const b = e.target.closest('button'); if (b) this.set(p, p.getBoundingClientRect().height + this.STEP * +b.dataset.d); });
    bar.addEventListener('dblclick', e => { if (!e.target.closest('button')) this.set(p, 0); });
    bar.querySelector('.grip').addEventListener('pointerdown', e => {
      e.preventDefault(); const y0 = e.clientY, h0 = p.getBoundingClientRect().height, g = e.currentTarget;
      g.setPointerCapture(e.pointerId);
      const mv = ev => this.set(p, h0 + ev.clientY - y0);
      const up = () => { g.removeEventListener('pointermove', mv); g.removeEventListener('pointerup', up); };
      g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up);
    });
  },
  scan(){ document.querySelectorAll('#vApp .panel').forEach(p => this.add(p)); },
  init(){
    this.scan();
    let t = 0; new MutationObserver(() => { if (!t) t = setTimeout(() => { t = 0; this.scan(); }, 500); }).observe(document.getElementById('vApp') || document.body, {childList:true, subtree:true});
  },
};
document.addEventListener('DOMContentLoaded', () => Sizer.init());
