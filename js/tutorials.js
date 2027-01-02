/* Tutorials page (#tutorials): videos and PDF manuals, grouped by category.
   The list = js/tutorials-config.js + what the admin adds in Admin → Content (js/content.js). Only signed-in people see it (the sign-in gate covers it). */
const Tut = {
  tab: 'all', q: '', cat: '',
  cats(){ return window.CQ_TUTORIAL_CATS || []; },
  catOf(n){ return this.cats().find(c => c[0] === n) || [n || 'Other', 'i-sparkle', '#6B6670']; },
  /* a link → how to play it */
  media(link){
    const u = String(link || '').trim(); let m;
    if ((m = /(?:youtube(?:-nocookie)?\.com\/(?:watch\?(?:.*&)?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([\w-]{11})/.exec(u))) return {kind:'frame', src:`https://www.youtube.com/embed/${m[1]}?autoplay=1&rel=0`, thumb:`https://i.ytimg.com/vi/${m[1]}/hqdefault.jpg`};
    if ((m = /vimeo\.com\/(?:video\/)?(\d+)(?:\/([\da-f]+))?/.exec(u))) return {kind:'frame', src:`https://player.vimeo.com/video/${m[1]}?autoplay=1${(m[2] ||= /[?&]h=([\da-f]+)/.exec(u)?.[1]) ? '&h=' + m[2] : ''}`};
    if ((m = /drive\.google\.com\/file\/d\/([\w-]+)/.exec(u))) return {kind:'frame', src:`https://drive.google.com/file/d/${m[1]}/preview`};
    if (/\.(mp4|webm|ogg|mov)(\?|$)/i.test(u)) return {kind:'file', src:u};
    return /^(https?:\/\/|docs\/)/i.test(u) ? {kind:'frame', src:u} : {kind:'frame', src:'about:blank'};
  },
  known(u){ return /youtu\.?be|vimeo\.com|drive\.google\.com\/file/.test(u) || this.media(u).kind === 'file'; },
  /* what the admin added or removed, live */
  rows: [],
  watch(){ if (this._w) return; this._w = Cloud.watch('tutorials', r => { this.rows = r.filter(x => x && x.type); this.render(); if (typeof Content !== 'undefined') Content.refresh(); }); },
  locked(){ return typeof Gate !== 'undefined' && Gate.need(); },
  items(all){                                                         // all = also the ones the admin removed
    const own = this.rows.filter(x => x.type === 'video').sort((a, b) => (a.at || 0) - (b.at || 0)).map(x => ({...x, k:'c:' + x.id})), pdf = this.rows.filter(x => x.type === 'pdf').sort((a, b) => (a.at || 0) - (b.at || 0)).map(x => ({...x, file:`db:${x.fid}:${x.parts}`, k:'c:' + x.id}));
    const gone = new Set(this.rows.filter(x => x.type === 'hide').map(x => x.key));
    const v = (window.CQ_VIDEOS || []).map(x => ({...x, type:'video', k:'v:' + x.link})), p = (window.CQ_MANUALS || []).map(x => ({...x, type:'pdf', k:'p:' + x.file}));
    return [...v, ...p, ...own, ...pdf].filter(x => all || !gone.has(x.k));
  },
  pdfjs(){ return this._pj ||= (async () => { if (!window.pdfjsLib) await loadScript('https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.min.js'); pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@3.11.174/build/pdf.worker.min.js'; return pdfjsLib; })().catch(e => { this._pj = null; throw e; }); },
  /* a manual the admin uploaded: kept in the shared database in parts (tutorialFiles/<fid>_<n>), and after the first time in this browser */
  async pdfData(file, pct){
    const m = /^db:([a-z0-9]+):(\d{1,2})$/.exec(file); if (!m) throw new Error('no such manual');
    const key = '/_manual/' + m[1], n = +m[2]; let box = null;
    try { box = await caches.open('cq-manuals'); const hit = await box.match(key); if (hit) return new Uint8Array(await hit.arrayBuffer()); } catch {}
    const out = []; let next = 0, got = 0;
    const work = async () => { while (next < n){ const i = next++, r = await Cloud.get('tutorialFiles', `${m[1]}_${i}`); if (!r?.d) throw new Error('part missing'); const t = atob(r.d), u = new Uint8Array(t.length); for (let j = 0; j < t.length; j++) u[j] = t.charCodeAt(j); out[i] = u; pct?.(Math.round(++got/n*100)); } };
    await Promise.all([work(), work(), work()]);
    const b = new Blob(out); try { await box?.put(key, new Response(b)); } catch {}
    return new Uint8Array(await b.arrayBuffer());
  },
  card(x){
    const [cn, ci, cc] = this.catOf(x.cat);
    if (x.type === 'video'){
      const md = this.media(x.link), th = x.thumb || md.thumb;
      return `<button class="tcard tvid" data-play="${esc(x.k)}" style="--c:${cc}">
        <span class="tthumb">${th ? `<img src="${esc(th)}" alt="" loading="lazy">` : `<span class="tph">${icon(ci)}</span>`}<span class="tplay">${icon('i-play')}</span>${x.time ? `<span class="ttime">${esc(x.time)}</span>` : ''}</span>
        <span class="tinfo"><small>${icon('i-play')}Video · ${esc(cn)}</small><b>${esc(x.title || 'Video')}</b>${x.about ? `<span>${esc(x.about)}</span>` : ''}</span></button>`;
    }
    return `<div class="tcard tman" style="--c:${cc}">
      <a class="tcover" role="button" tabindex="0" data-pdf="${esc(x.file)}" data-pdft="${esc(x.title || 'Manual')}" title="Read"><span class="tci">${icon(ci)}</span><b>${esc(x.title || 'Manual')}</b><small>CognoQuest Studio</small><span class="tpg">PDF${x.pages ? ` · ${x.pages} pages` : ''}</span></a>
      <span class="tinfo"><small>${icon('i-book')}Manual · ${esc(cn)}</small><b>${esc(x.title || 'Manual')}</b>${x.about ? `<span>${esc(x.about)}</span>` : ''}
      <span class="tacts"><button class="btn btn--sm btn--grad" data-pdf="${esc(x.file)}" data-pdft="${esc(x.title || 'Manual')}">${icon('i-eye')}Read</button><span class="tvo">${icon('i-lock')}View only</span></span></span></div>`;
  },
  render(){
    const body = $('#tBody'); if (!body) return;
    if (this.locked()){ body.innerHTML = `<div class="tlock">${icon('i-lock')}<b>Sign in to see the tutorials</b><span>Videos and manuals are only for signed-in teams.</span></div>`; return; }
    this.watch();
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
    if (!all.some(x => x.type === 'video') && this.tab !== 'pdf' && !q) h = `<div class="tsoon"><span class="tplay">${icon('i-play')}</span><div><b>Videos are coming soon</b><span>Your organiser will add step-by-step videos here. The manuals are ready below.</span></div></div>` + h;
    body.innerHTML = h || `<div class="tlock">${icon('i-eye')}<b>Nothing found</b><span>Try another word or topic.</span></div>`;
  },
  play(k){
    const x = this.items(true).find(y => y.k === k); if (!x) return;
    const md = this.media(x.link), box = $('#tPlayer');
    box.querySelector('.tpv').innerHTML = md.kind === 'file' ? `<video src="${esc(md.src)}"${x.thumb ? ` poster="${esc(x.thumb)}"` : ''} controls autoplay playsinline controlslist="nodownload" disablepictureinpicture oncontextmenu="return false">${x.subs ? `<track kind="subtitles" src="${esc(x.subs)}" srclang="en" label="English" default>` : ''}</video>` : `<iframe src="${esc(md.src)}" allow="autoplay; fullscreen; picture-in-picture" allowfullscreen></iframe>`;
    box.querySelector('.tpt').innerHTML = `<b>${esc(x.title || '')}</b>${x.about ? `<span>${esc(x.about)}</span>` : ''}`;
    box.hidden = false;
  },
  /* manuals open here, view only: the pages are drawn as pictures (PDF.js), with no download or print button */
  async view(file, title){
    if (typeof Gate !== 'undefined' && Gate.need()){ toast('Sign in to read the manuals', 'warn'); return; }
    const box = $('#tPlayer'), v = box.querySelector('.tpv'), tok = this.pdfTok = (this.pdfTok || 0) + 1;
    box.classList.add('pdfv'); box.hidden = false;
    box.querySelector('.tpt').innerHTML = `<b>${esc(title || 'Manual')}</b><span>${icon('i-lock')} View only</span><button class="tpfs" title="Full screen (F)" aria-label="Full screen">${icon('i-full')}<em>Full screen</em></button>`;
    v.innerHTML = '<div class="tpdf"><div class="tpload">Opening…</div></div>';
    const wrap = v.firstChild;
    try {
      const lib = await this.pdfjs();
      const doc = await lib.getDocument({...(file.startsWith('db:') ? {data:await this.pdfData(file, p => { if (wrap.firstChild && tok === this.pdfTok) wrap.firstChild.textContent = `Opening… ${p}%`; })} : {url:file}), isEvalSupported:false}).promise;
      if (tok !== this.pdfTok){ doc.destroy(); return; }
      this.pdf = doc; wrap.innerHTML = '';
      const dpr = Math.min(2, devicePixelRatio || 1); let W = 0;
      const io = new IntersectionObserver(es => es.forEach(async e => {
        if (!e.isIntersecting || e.target.dataset.done) return; e.target.dataset.done = 1; io.unobserve(e.target);
        const pg = await doc.getPage(+e.target.dataset.p), vp1 = pg.getViewport({scale:1}), vp = pg.getViewport({scale:W/vp1.width*dpr});
        if (tok !== this.pdfTok) return; const c = e.target; c.width = vp.width; c.height = vp.height; await pg.render({canvasContext:c.getContext('2d'), viewport:vp}).promise;
      }), {root:wrap, rootMargin:'600px 0px'});
      const p1 = (await doc.getPage(1)).getViewport({scale:1});
      for (let i = 1; i <= doc.numPages; i++){ const c = document.createElement('canvas'); c.className = 'tpage'; c.dataset.p = i; c.style.aspectRatio = `${p1.width} / ${p1.height}`; wrap.appendChild(c); }
      /* page width: fits the reader (wider in full screen); pages are drawn again at the new size */
      this.layout = () => { const nW = Math.round(Math.min(wrap.clientWidth - 24, document.fullscreenElement ? 1400 : 900)); if (nW === W) return;
        const at = wrap.scrollTop/(wrap.scrollHeight || 1); W = nW;
        wrap.querySelectorAll('.tpage').forEach(c => { c.style.width = W + 'px'; delete c.dataset.done; io.unobserve(c); io.observe(c); });
        wrap.scrollTop = at*wrap.scrollHeight; };
      this.layout();
      box.querySelector('.tpt span').innerHTML = `${icon('i-lock')} View only · ${doc.numPages} pages`;
    } catch (e) { console.warn(e); wrap.innerHTML = '<div class="tpload">Could not open this manual. Check the internet and try again.</div>'; }
  },
  full(){ const b = $('#tPlayer .tpbox'); if (document.fullscreenElement) document.exitFullscreen?.(); else b.requestFullscreen?.().catch(() => toast('Full screen is not allowed here', 'warn')); },
  close(){ if (document.fullscreenElement) document.exitFullscreen?.(); const box = $('#tPlayer'); box.hidden = true; box.classList.remove('pdfv'); box.querySelector('.tpv').innerHTML = ''; this.pdfTok = (this.pdfTok || 0) + 1; try { this.pdf?.destroy(); } catch {} this.pdf = null; },
  init(){
    $('#tTabs').onclick = e => { const b = e.target.closest('button'); if (b){ this.tab = b.dataset.t; this.render(); } };
    $('#tCats').onclick = e => { const b = e.target.closest('button'); if (b){ this.cat = b.dataset.cat; this.render(); } };
    $('#tSearch').oninput = e => { this.q = e.target.value.trim(); this.render(); };
    $('#tBody').onclick = e => { const b = e.target.closest('[data-play]'); if (b) this.play(b.dataset.play); };
    document.body.appendChild($('#tPlayer'));                               // the viewer works on every page (the Rule builder has manual buttons too)
    document.addEventListener('click', e => { const p = e.target.closest('[data-pdf]'); if (p){ e.preventDefault(); this.view(p.dataset.pdf, p.dataset.pdft); } });
    $('#tPlayer').addEventListener('click', e => { if (e.target.closest('.tpfs')) this.full(); });
    document.addEventListener('fullscreenchange', () => { const on = !!document.fullscreenElement, b = $('#tPlayer .tpfs'); if (b){ b.classList.toggle('on', on); b.querySelector('em').textContent = on ? 'Exit full screen' : 'Full screen'; } setTimeout(() => this.layout?.(), 120); });
    document.addEventListener('keydown', e => { if ($('#tPlayer').hidden || !$('#tPlayer').classList.contains('pdfv') || e.target.closest?.('input,textarea')) return; if (e.key === 'f' || e.key === 'F') this.full(); });
    $('#tPlayer').addEventListener('contextmenu', e => { if (e.target.closest('.tpdf')) e.preventDefault(); });   // no right-click → save image
    document.addEventListener('keydown', e => { if (!$('#tPlayer').hidden && $('#tPlayer').classList.contains('pdfv') && (e.ctrlKey || e.metaKey) && /^[sp]$/i.test(e.key)) e.preventDefault(); });   // no Ctrl+S / Ctrl+P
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
