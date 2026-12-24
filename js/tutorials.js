/* Tutorials page (#tutorials): videos and PDF manuals, grouped by category.
   The list lives in js/tutorials-config.js. Only signed-in people see it (the sign-in gate covers it). */
const Tut = {
  tab: 'all', q: '', cat: '',
  cats(){ return window.CQ_TUTORIAL_CATS || []; },
  catOf(n){ return this.cats().find(c => c[0] === n) || [n || 'Other', 'i-sparkle', '#6B6670']; },
  /* a link → how to play it */
  media(link){
    const u = String(link || '').trim(); let m;
    if ((m = /(?:youtube\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{11})/.exec(u))) return {kind:'frame', src:`https://www.youtube.com/embed/${m[1]}?autoplay=1&rel=0`, thumb:`https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg`};
    if ((m = /vimeo\.com\/(?:video\/)?(\d+)(?:\/([\da-f]+))?/.exec(u))) return {kind:'frame', src:`https://player.vimeo.com/video/${m[1]}?autoplay=1${m[2] ? '&h=' + m[2] : ''}`};
    if ((m = /drive\.google\.com\/file\/d\/([\w-]+)/.exec(u))) return {kind:'frame', src:`https://drive.google.com/file/d/${m[1]}/preview`};
    if (/\.(mp4|webm|ogg|mov)(\?|$)/i.test(u)) return {kind:'file', src:u};
    return {kind:'frame', src:u};
  },
  locked(){ return typeof Gate !== 'undefined' && Gate.need(); },
  items(){
    const v = (window.CQ_VIDEOS || []).map((x, i) => ({...x, type:'video', i}));
    const p = (window.CQ_MANUALS || []).map((x, i) => ({...x, type:'pdf', i}));
    return [...v, ...p];
  },
  card(x){
    const [cn, ci, cc] = this.catOf(x.cat);
    if (x.type === 'video'){
      const md = this.media(x.link), th = x.thumb || md.thumb;
      return `<button class="tcard tvid" data-play="${x.i}" style="--c:${cc}">
        <span class="tthumb">${th ? `<img src="${esc(th)}" alt="" loading="lazy">` : `<span class="tph">${icon(ci)}</span>`}<span class="tplay">${icon('i-play')}</span>${x.time ? `<span class="ttime">${esc(x.time)}</span>` : ''}</span>
        <span class="tinfo"><small>${icon('i-play')}Video · ${esc(cn)}</small><b>${esc(x.title || 'Video')}</b>${x.about ? `<span>${esc(x.about)}</span>` : ''}</span></button>`;
    }
    return `<div class="tcard tman" style="--c:${cc}">
      <a class="tcover" href="${esc(x.file)}" target="_blank" rel="noopener" title="Open"><span class="tci">${icon(ci)}</span><b>${esc(x.title || 'Manual')}</b><small>CognoQuest Studio</small><span class="tpg">PDF${x.pages ? ` · ${x.pages} pages` : ''}</span></a>
      <span class="tinfo"><small>${icon('i-book')}Manual · ${esc(cn)}</small><b>${esc(x.title || 'Manual')}</b>${x.about ? `<span>${esc(x.about)}</span>` : ''}
      <span class="tacts"><a class="btn btn--sm btn--grad" href="${esc(x.file)}" target="_blank" rel="noopener">${icon('i-eye')}Read</a><a class="btn btn--sm" href="${esc(x.file)}" download>${icon('i-down')}Download</a></span></span></div>`;
  },
  render(){
    const body = $('#tBody'); if (!body) return;
    if (this.locked()){ body.innerHTML = `<div class="tlock">${icon('i-lock')}<b>Sign in to see the tutorials</b><span>Videos and manuals are only for signed-in teams.</span></div>`; return; }
    $$('#tTabs button').forEach(b => b.classList.toggle('on', b.dataset.t === this.tab));
    const q = this.q.toLowerCase(), all = this.items();
    $('#tCount').textContent = `${all.filter(x => x.type === 'video').length} videos · ${all.filter(x => x.type === 'pdf').length} manuals`;
    const list = all.filter(x => (this.tab === 'all' || x.type === this.tab) && (!this.cat || x.cat === this.cat) && (!q || `${x.title} ${x.about} ${x.cat}`.toLowerCase().includes(q)));
    const names = [...new Set([...this.cats().map(c => c[0]), ...all.map(x => x.cat || 'Other')])].filter(n => all.some(x => (x.cat || 'Other') === n));
    $('#tCats').innerHTML = `<button class="${this.cat ? '' : 'on'}" data-cat="">All topics</button>` + names.map(n => { const [, ci, cc] = this.catOf(n); return `<button class="${this.cat === n ? 'on' : ''}" data-cat="${esc(n)}" style="--c:${cc}">${icon(ci)}${esc(n)}</button>`; }).join('');
    let h = '';
    for (const n of names){
      const l = list.filter(x => (x.cat || 'Other') === n); if (!l.length) continue;
      const [, ci, cc] = this.catOf(n);
      h += `<section class="tsec" style="--c:${cc}"><h2><span class="tsi">${icon(ci)}</span>${esc(n)}<small>${l.length}</small></h2>${['video', 'pdf'].map(t => l.some(x => x.type === t) ? `<div class="tgrid ${t === 'pdf' ? 'man' : ''}">${l.filter(x => x.type === t).map(x => this.card(x)).join('')}</div>` : '').join('')}</section>`;
    }
    if (!(window.CQ_VIDEOS || []).length && this.tab !== 'pdf' && !q) h = `<div class="tsoon"><span class="tplay">${icon('i-play')}</span><div><b>Videos are coming soon</b><span>Your organiser will add step-by-step videos here. The manuals are ready below.</span></div></div>` + h;
    body.innerHTML = h || `<div class="tlock">${icon('i-eye')}<b>Nothing found</b><span>Try another word or topic.</span></div>`;
  },
  play(i){
    const x = (window.CQ_VIDEOS || [])[i]; if (!x) return;
    const md = this.media(x.link), box = $('#tPlayer');
    box.querySelector('.tpv').innerHTML = md.kind === 'file' ? `<video src="${esc(md.src)}" controls autoplay playsinline></video>` : `<iframe src="${esc(md.src)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
    box.querySelector('.tpt').innerHTML = `<b>${esc(x.title || '')}</b>${x.about ? `<span>${esc(x.about)}</span>` : ''}`;
    box.hidden = false;
  },
  close(){ const box = $('#tPlayer'); box.hidden = true; box.querySelector('.tpv').innerHTML = ''; },
  init(){
    $('#tTabs').onclick = e => { const b = e.target.closest('button'); if (b){ this.tab = b.dataset.t; this.render(); } };
    $('#tCats').onclick = e => { const b = e.target.closest('button'); if (b){ this.cat = b.dataset.cat; this.render(); } };
    $('#tSearch').oninput = e => { this.q = e.target.value.trim(); this.render(); };
    $('#tBody').onclick = e => { const b = e.target.closest('[data-play]'); if (b) this.play(+b.dataset.play); };
    $('#tPlayer').onclick = e => { if (e.target.id === 'tPlayer' || e.target.closest('.tpx')) this.close(); };
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#tPlayer').hidden) this.close(); });
    $('#tHome').onclick = () => go('home');
    $('#tApp').onclick = () => go('app', 'app');
    $('#tLogo').onclick = () => go('home');
    $$('[data-tut]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); go('tut', 'tutorials'); }));
    if (typeof Cloud !== 'undefined') Cloud.onUser(() => { if (View.cur === 'tut') this.render(); });
  },
};
document.addEventListener('DOMContentLoaded', () => Tut.init());
