'use strict';
/* Cogno AI-Vision Mission · ADMIN → CONTENT
   The admin adds videos (a link or embed code) and PDF manuals to the Tutorials page, and deletes them.
   Saved in the shared database, so every laptop sees them at once:
     tutorials/<id>   {type:'video', title, cat, about, link, at, by}
                      {type:'pdf', title, cat, about, fid, parts, pages, size, at, by}
                      {type:'hide', key}   a video or manual of js/tutorials-config.js that the admin removed
     tutorialFiles/<fid>_<n>   {d}   the PDF itself, in parts (base64), so Firebase Storage is not needed
   The database rules must allow it: database.rules.json. */
const PDF_MAX = 10e6, PDF_PART = 699996;                              // 10 MB · part = a multiple of 4, so each one decodes alone
const Content = {
  form:null, busy:false,
  show(){ Tut.watch(); this.render(); },
  refresh(){ if (View.cur === 'admin' && Admin.tab === 'content') this.renderList(); },

  render(){
    $('#aContent').innerHTML = `<div class="phead"><div><h1>Content</h1><p>Add videos and PDF manuals to the Tutorials page, or delete the ones you do not need.</p></div>
      <div class="row"><button class="btn" data-ct="open">${icon('i-eye')}Tutorials page</button><button class="btn btn--dark" data-ct="pdf">${icon('i-plus')}Add PDF</button><button class="btn btn--grad" data-ct="video">${icon('i-plus')}Add video</button></div></div>
      <div id="ctForm"></div><div id="ctList"></div>`;
    this.renderForm(); this.renderList();
  },
  renderForm(){
    const el = $('#ctForm'), F = this.form; if (!el) return; if (!F){ el.innerHTML = ''; return; }
    const pdf = F.type === 'pdf';
    const cats = [...new Set([...Tut.cats().map(c => c[0]), ...Tut.items().map(x => x.cat).filter(Boolean)])];
    el.innerHTML = `<form class="panel ctform" id="ctF" autocomplete="off"><div class="ph"><h2>${icon(pdf ? 'i-book' : 'i-play')}${F.id ? 'Edit' : 'Add'} ${pdf ? 'PDF manual' : 'video'}</h2></div><div class="pb">
      <label class="field">Name<input class="inp" id="ctTitle" maxlength="80" value="${esc(F.title || '')}" placeholder="${pdf ? 'e.g. Wiring the vehicle' : 'e.g. How to connect the vehicle'}"></label>
      <label class="field">Topic<input class="inp" id="ctCat" list="ctCats" maxlength="40" value="${esc(F.cat || '')}" placeholder="Type a topic or pick one"><datalist id="ctCats">${cats.map(c => `<option value="${esc(c)}"></option>`).join('')}</datalist></label>
      ${pdf ? `<div class="field ctwide">PDF file<div class="ctfile"><input type="file" id="ctFile" accept=".pdf,application/pdf" hidden><button type="button" class="btn" data-ct="file">${icon('i-upload')}${F.id ? 'Choose a new PDF' : 'Choose PDF'}</button><span id="ctFileT">${F.id ? `Now: ${F.pages || '?'} pages. Keep it, or choose a new file.` : 'Up to 10 MB'}</span></div></div>` : `<label class="field ctwide">Video link or embed code<textarea class="inp" id="ctLink" maxlength="2000" rows="2" placeholder="Paste the link or the &lt;iframe …&gt; code from YouTube, Vimeo or Google Drive">${esc(F.link || '')}</textarea><small class="hint" id="ctLinkOk"></small></label>`}
      <label class="field ctwide">Short description (optional)<input class="inp" id="ctAbout" maxlength="200" value="${esc(F.about || '')}"></label>
      <div class="row ctwide ctacts"><button type="button" class="btn" data-ct="cancel">Cancel</button><button type="submit" class="btn btn--brand" id="ctSave">${icon('i-check')}Save</button></div></div></form>`;
    this.linkText();
  },
  linkText(){ const e = $('#ctLinkOk'); if (!e) return; const raw = $('#ctLink').value.trim(), u = ctLink(raw); e.textContent = !raw ? '' : !u ? 'This is not a video link yet. It must start with https://' : Tut.known(u) ? 'The link looks good.' : 'Some websites do not allow their videos to play here. Check it on the Tutorials page after saving.'; },
  renderList(){
    const el = $('#ctList'); if (!el) return;
    const row = x => { const [, , cc] = Tut.catOf(x.cat);
      return `<div class="ctrow" style="--c:${cc}"><span class="ctic">${icon(x.type === 'pdf' ? 'i-book' : 'i-play')}</span><div class="grow"><b>${esc(x.title || 'Untitled')}</b><small>${esc([x.cat, x.time, x.type === 'pdf' && x.pages ? x.pages + ' pages' : ''].filter(Boolean).join(' · '))}</small></div>
        <button class="ibtn" data-ct="view" data-k="${esc(x.k)}" title="Open" aria-label="Open">${icon('i-eye')}</button>${x.id ? `<button class="ibtn" data-ct="edit" data-k="${esc(x.k)}" title="Edit" aria-label="Edit">${icon('i-edit')}</button>` : ''}<button class="ibtn danger" data-ct="del" data-k="${esc(x.k)}" title="Delete" aria-label="Delete">${icon('i-trash')}</button></div>`; };
    const all = Tut.items(), gone = Tut.items(true).filter(x => !all.some(y => y.k === x.k));
    const sec = (t, type, none) => { const l = all.filter(x => x.type === type); return `<section class="panel ctsec"><div class="ph"><h2>${t}</h2><span class="tag">${l.length}</span></div><div class="pb">${l.length ? l.map(row).join('') : `<p class="hint">${none}</p>`}</div></section>`; };
    el.innerHTML = sec('Videos', 'video', 'No videos yet.') + sec('PDF manuals', 'pdf', 'No manuals yet.')
      + (gone.length ? `<details class="more ctgone"><summary>${icon('i-chev')}Removed items (${gone.length})</summary>${gone.map(x => `<div class="ctrow"><div class="grow"><b>${esc(x.title)}</b></div><button class="btn btn--sm" data-ct="back" data-k="${esc(x.k)}">Put back</button></div>`).join('')}</details>` : '');
  },

  open(x){ this.form = {...x}; this.pdf = null; this.renderForm(); $('#ctF').scrollIntoView({block:'nearest'}); $('#ctTitle').focus(); },
  close(){ this.form = null; this.renderForm(); },

  async save(){
    const F = this.form; if (!F || this.busy) return;
    if (this.reading){ toast('Wait, the PDF is being checked', 'warn'); return; }
    const pdf = F.type === 'pdf', title = clean($('#ctTitle').value).slice(0, 80), typed = clean($('#ctCat').value).slice(0, 40), cat = [...Tut.cats().map(c => c[0]), ...Tut.items().map(x => x.cat || '')].find(c => c.toLowerCase() === typed.toLowerCase()) || typed, d = {type:pdf ? 'pdf' : 'video', title, cat, about:clean($('#ctAbout').value).slice(0, 200), ...(pdf ? {fid:F.fid, parts:F.parts, pages:F.pages, size:F.size} : {link:ctLink($('#ctLink').value)}), at:F.at || Date.now(), by:Cloud.user?.email || ''};
    if (!title){ toast('Type a name', 'warn'); $('#ctTitle').focus(); return; }
    if (!cat){ toast('Type a topic', 'warn'); $('#ctCat').focus(); return; }
    if (pdf && !this.pdf && !F.fid){ toast('Choose a PDF file', 'warn'); return; }
    if (!pdf && !d.link){ toast('Paste a video link that starts with https://', 'warn'); $('#ctLink').focus(); return; }
    this.busy = true; const els = $$('#ctF input,#ctF select,#ctF textarea,#ctF button'); els.forEach(x => x.disabled = true); $('#ctSave').textContent = 'Saving…';
    let fresh = null;
    try {
      if (pdf && this.pdf){ fresh = await this.send(this.pdf, p => $('#ctSave').textContent = `Uploading… ${p}%`); Object.assign(d, fresh, {pages:this.pdf.pages, size:this.pdf.size}); }
      await ctTime(F.id ? Cloud.set('tutorials', F.id, d, false) : Cloud.add('tutorials', d));
      this.busy = false; this.close(); if (fresh && F.fid) this.wipe(F);
      modal({title:'Saved', text:`<b>${esc(title)}</b> is now on the Tutorials page.`, ok:'OK', cancel:''});
    } catch (e){
      console.warn('content', e); if (fresh) this.wipe(fresh);
      this.busy = false; els.forEach(x => x.disabled = false); $('#ctSave').innerHTML = icon('i-check') + 'Save'; this.failed(e, 'Not saved');
    }
  },
  /* ---------- PDF ---------- */
  async take(f){
    const t = $('#ctFileT'), no = s => { this.pdf = null; t.textContent = s; t.className = 'bad'; }; if (!f || !t) return;
    this.pdf = null; t.className = ''; t.textContent = 'Checking…'; this.reading = true;
    try {
      if (f.size > PDF_MAX) return no(`This file is ${(f.size/1e6).toFixed(1)} MB. The limit is 10 MB: make it smaller with a PDF compressor, then choose it again.`);
      const u = new Uint8Array(await f.arrayBuffer());
      if (!String.fromCharCode(...u.subarray(0, 1024)).includes('%PDF')) return no('This is not a PDF file.');
      const lib = await Tut.pdfjs(); let pages;
      try { const doc = await lib.getDocument({data:u.slice(), isEvalSupported:false}).promise; pages = doc.numPages; doc.destroy(); }
      catch (e){ return no(e?.name === 'PasswordException' ? 'This PDF has a password. Save it without a password first.' : 'This PDF is damaged and cannot be opened.'); }
      if (!t.isConnected) return;
      this.pdf = {u, pages, size:f.size}; t.textContent = `${f.name} · ${pages} page${pages === 1 ? '' : 's'} · ${(f.size/1e6).toFixed(1)} MB`; t.className = 'good';
      const n = $('#ctTitle'); if (!n.value.trim()) n.value = clean(f.name.replace(/\.pdf$/i, '').replace(/[_-]+/g, ' ')).slice(0, 80);
    } catch (e){ console.warn(e); no('The PDF could not be checked. Check the internet and try again.'); }
    finally { this.reading = false; }
  },
  async send(p, pct){
    const s = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(r.error); r.readAsDataURL(new Blob([p.u])); });
    const fid = Date.now().toString(36) + Math.random().toString(36).slice(2, 8), parts = Math.ceil(s.length/PDF_PART); let next = 0, done = 0, stop = false; pct(0);
    const work = async () => { while (next < parts && !stop){ const i = next++, k = `${fid}_${i}`; await ctTime(Cloud.set('tutorialFiles', k, {d:s.slice(i*PDF_PART, (i + 1)*PDF_PART)}, false));
      if (Cloud.mode === 'local' && !(await Cloud.get('tutorialFiles', k))) throw Object.assign(new Error('full'), {say:'Demo mode has no space for this PDF.'}); pct(Math.round(++done/parts*100)); } };
    try { await Promise.all([work(), work()]); } catch (e){ stop = true; this.wipe({fid, parts}); throw e; }
    return {fid, parts};
  },
  async wipe({fid, parts}){ for (let i = 0; i < parts; i++) await Cloud.del('tutorialFiles', `${fid}_${i}`).catch(() => {}); },
  failed(e, title){ modal({title, cancel:'', text:/permission/i.test((e?.code || '') + (e?.message || '')) ? 'The database does not allow this yet. In the Firebase console open <b>Realtime Database → Rules</b>, paste the file <b>database.rules.json</b> and press <b>Publish</b>. Then try again.' : esc(e?.say || 'Check the internet and try again.')}); },
  async del(x){
    if (!(await modal({title:'Delete this from Tutorials?', text:`<b>${esc(x.title)}</b> disappears for every team.`, ok:'Delete', danger:true}))) return;
    try {
      if (x.id){ await ctTime(Cloud.del('tutorials', x.id)); if (this.form?.id === x.id) this.close(); if (x.type === 'pdf') this.wipe(x); }
      else await ctTime(Cloud.add('tutorials', {type:'hide', key:x.k, title:x.title || ''}));
      toast('Deleted', 'ok');
    } catch (e){ this.failed(e, 'Not deleted'); }
  },
  init(){
    const el = $('#aContent');
    el.addEventListener('click', async e => {
      const b = e.target.closest('[data-ct]'); if (!b || this.busy) return; const k = b.dataset.ct, x = b.dataset.k && Tut.items(true).find(y => y.k === b.dataset.k);
      if (k === 'open') go('tut', 'tutorials');
      else if (k === 'video') this.open({type:'video'});
      else if (k === 'pdf') this.open({type:'pdf'});
      else if (k === 'file') $('#ctFile').click();
      else if (k === 'cancel') this.close();
      else if (!x) return;
      else if (k === 'edit') this.open(x);
      else if (k === 'view') x.type === 'pdf' ? Tut.view(x.file, x.title) : Tut.play(x.k);
      else if (k === 'del') this.del(x);
      else if (k === 'back'){ try { for (const h of Tut.rows.filter(r => r.type === 'hide' && r.key === x.k)) await ctTime(Cloud.del('tutorials', h.id)); toast('It is back on the Tutorials page', 'ok'); } catch (er){ this.failed(er, 'Not changed'); } }
    });
    el.addEventListener('submit', e => { e.preventDefault(); this.save(); });
    el.addEventListener('change', e => { if (e.target.id === 'ctFile'){ this.take(e.target.files[0]); e.target.value = ''; } });
    el.addEventListener('input', e => { if (e.target.id === 'ctLink') this.linkText(); });
  }
};
const ctTime = p => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), 60000))]);
/* a pasted link or <iframe> code → a safe https link, or '' */
function ctLink(t){
  t = String(t || '').trim(); const m = /<iframe[^>]*?\ssrc\s*=\s*["']([^"']+)["']/i.exec(t); let u = (m ? m[1] : t).replace(/&amp;/g, '&');
  if (/^\/\//.test(u)) u = 'https:' + u; else if (!/^[a-z]+:/i.test(u) && /^[\w-]+(\.[\w-]+)+\//.test(u)) u = 'https://' + u;
  try { const x = new URL(u); return x.protocol === 'https:' && u.length <= 500 && !/\s/.test(u) ? x.href : ''; } catch { return ''; }
}
Content.init();
