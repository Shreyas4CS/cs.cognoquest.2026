/* Mission page: Practice mode (default) or Mission mode.
   Practice: no QR, no mission code, no score. Drive with the keys; your conditions / Text code run on what the camera sees.
   Mission : the real competition. The mission code and the START QR card are shown. */
const MMode = {
  get(){ return S.mmode === 'mission' ? 'mission' : 'practice'; },
  busy(){ return (typeof Mission !== 'undefined' && Mission.state !== 'idle') || (typeof ArenaTeam !== 'undefined' && ['start', 'run', 'hits'].includes(ArenaTeam.phase)); },
  set(m){
    if (m === this.get()) return;
    if (m === 'practice' && this.busy()){ toast('A mission is running. Stop it first, then switch to Practice.', 'warn'); return; }
    S.mmode = m; S.practice = m === 'practice'; saveS();
    toast(m === 'practice' ? 'Practice mode: no QR, no score. Your rules drive on what the camera sees.' : 'Mission mode: type your mission code and find the START QR card.', 'ok');
    this.apply();
  },
  apply(){
    const m = this.get(), p = $('#pMission'); if (!p) return;
    p.classList.toggle('practice', m === 'practice');
    $$('#mMode button').forEach(b => b.classList.toggle('on', b.dataset.mm === m));
    const h = $('#pMission .phead p'); if (h) h.textContent = m === 'practice' ? 'Practice: drive with the keys and watch your rules work. No QR, no score.' : 'The real competition: type your mission code, find the START QR and follow the rules.';
    const tag = $('#mTag'); if (tag && m === 'practice'){ tag.textContent = 'Practice'; tag.className = 'tag sky'; }
    else if (tag && typeof Mission !== 'undefined') Mission.render();
    if (typeof Rules !== 'undefined' && Rules.renderBar) try { Rules.renderBar(); } catch(e){}
  },
  init(){
    S.practice = this.get() === 'practice';
    $('#mMode')?.addEventListener('click', e => { const b = e.target.closest('[data-mm]'); if (b) this.set(b.dataset.mm); });
    $('#practGo')?.addEventListener('click', () => this.set('mission'));
    this.apply();
  },
};
document.addEventListener('DOMContentLoaded', () => setTimeout(() => MMode.init(), 0));
