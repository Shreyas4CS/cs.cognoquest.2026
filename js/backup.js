'use strict';
/* =====================================================================
   BACKUP · Rule builder → "Download / upload data"
   One .json file with everything the team made on this laptop: objects and
   photos, gestures, rules (conditions + text code), the trained AI, vehicle
   setup, calibration and settings. Open it on another laptop and continue.
   Not in the file: the sign-in, mission results, and things that belong to
   one laptop only (which camera it uses, window positions).
   ===================================================================== */
const Backup = {
  KEYS:['settings', 'rules', 'cs', 'prog', 'progV', 'calib', 'calSpeed', 'calSecs', 'sel', 'gSel'], busy:false,

  /* ---------- small tools ---------- */
  b64(a){ const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); },
  bytes(s){ const t = atob(s), u = new Uint8Array(t.length); for (let i = 0; i < t.length; i++) u[i] = t.charCodeAt(i); return u; },
  stamp(d = new Date()){ const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`; },
  size:n => n > 1e6 ? (n/1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n/1e3)) + ' KB',
  inMission:() => ['search', 'reveal', 'run'].includes(Mission.state),
  list(c){ const n = (k, w) => `<li><b>${k}</b> ${w}${k === 1 ? '' : 's'}</li>`; return `<ul class="bksum">${n(c.objects, 'object')}${n(c.photos, 'photo')}${n(c.gestures, 'gesture')}${n(c.rules, 'condition')}${n(c.code, 'text code rule')}<li>${c.acc == null ? 'AI not trained yet' : `AI trained: <b>${Math.round(c.acc*100)}%</b>`}</li></ul>`; },
  here(){ return {objects:Data.real().length, photos:Data.total(), gestures:Gest.list.length, rules:Rules.list.length, code:CodeStore.d.rules.length, acc:Brain.model ? Brain.model.acc : null}; },
  none:c => !c.objects && !c.photos && !c.gestures && !c.rules && !c.code,

  /* ---------- the window ---------- */
  open(){
    if (this.busy) return;
    modal({title:'Download or upload your data', ok:'', cancel:'Close', wide:true, text:'Move your work to another laptop, or keep a safe copy.',
      extra:`<div class="bkgrid"><section><h4>${icon('i-down')}Download</h4><p>Saves everything on this laptop in one file:</p>${this.list(this.here())}<button class="btn btn--grad" id="bkDown">${icon('i-down')}Download data</button></section>
        <section><h4>${icon('i-upload')}Upload</h4><p>Choose a CognoQuest data file (.json) from another laptop. It <b>replaces</b> the objects, photos, rules and AI on this laptop.</p><button class="btn btn--dark" id="bkUp">${icon('i-upload')}Upload data</button></section></div>`,
      onOpen:() => { $('#bkDown').onclick = () => this.save(); $('#bkUp').onclick = () => this.pick(); }});
  },
  wait(title, text){ modal({title, text:`<i class="spin"></i> ${text}`, ok:'', cancel:''}); $('#modal').classList.add('hold'); return sleep(60); },
  done(){ this.busy = false; $('#modal').classList.remove('hold'); $('#modal')._close?.(false); },

  /* ---------- download ---------- */
  async save(){
    if (this.busy) return;
    $('#modal')._close?.(false);
    if (Gest.rec) Gest.stopRec();
    if (Brain.running){ toast('Wait until the training is finished', 'warn'); return; }
    if (this.none(this.here())){ toast('There is nothing to download yet', 'warn'); return; }
    if (CodeMode.dirty()){ if (!(await modal({title:'Save your code first?', text:'Some text code is not saved yet, so it would not be in the file.', ok:'Save and download'}))) return; CodeMode.saveAll(); }
    this.busy = true; await this.wait('Making your file', 'Keep this page open.');
    try {
      const J = JSON.stringify, parts = [], ls = {};
      for (const k of this.KEYS){ const v = LS.get(k, null); if (v != null) ls[k] = v; }
      parts.push(`{"app":"cognoquest-data","v":1,"at":${J(new Date().toISOString())},"team":${J(S.team || '')},"count":${J(this.here())},"saved":${J(ls)},"classes":${J(Data.classes)},"gestures":${J(Gest.list)},"model":`);
      const m = (await DB.get('kv', 'model'))?.v;
      parts.push(m ? J({sig:m.sig, at:m.at, acc:m.acc, cls:m.cls, n:m.n, per:m.per, conf:m.conf, E:this.b64(new Uint8Array(m.E)), ci:this.b64(new Uint8Array(m.ci)), g:m.g ? this.b64(new Uint8Array(m.g)) : null}) : 'null', ',"images":[');
      const q = a => this.b64(a instanceof Int8Array ? a : new Int8Array(a)), all = await DB.all('images');     // text pieces, so many photos do not need one huge string
      all.forEach((r, i) => parts.push((i ? ',\n' : '\n') + J({id:r.id, cls:r.cls, url:r.url, at:r.at, fv:r.fv || 0, e:r.e ? q(r.e) : null, ea:r.ea ? r.ea.map(q) : null, fe:r.fe ? q(r.fe) : null, ge:r.ge ? r.ge.map(q) : null})));
      parts.push('\n]}');
      const blob = new Blob(parts, {type:'application/json'}), team = (S.team || '').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, ''), name = `CognoQuest_${team ? team + '_' : ''}${this.stamp()}.json`;
      download(name, blob); this.done();
      modal({title:'Your data is downloaded', ok:'OK', cancel:'', text:`Look in the Downloads folder:<br><b class="bkname">${esc(name)}</b> (${this.size(blob.size)})<br><br>Copy it to the other laptop (pen drive, mail or Google Drive), open <b>Rule builder → Download / upload data</b> there and press <b>Upload data</b>.`});
    } catch (e){ console.error(e); this.done(); modal({title:'The file could not be made', text:esc(e.message), cancel:''}); }
  },

  /* ---------- upload ---------- */
  pick(){ const i = document.createElement('input'); i.type = 'file'; i.accept = '.json,application/json'; i.onchange = () => { if (i.files[0]) this.load(i.files[0]); }; i.click(); },
  async load(f){
    if (this.busy) return;
    $('#modal')._close?.(false);
    if (this.inMission()){ toast('Finish or end the mission first', 'warn'); return; }
    if (Brain.running){ toast('Wait until the training is finished', 'warn'); return; }
    this.busy = true; await this.wait('Reading the file', esc(f.name));
    let D;
    try { D = this.read(JSON.parse(await f.text())); }
    catch (e){ console.warn(e); this.done(); modal({title:'This file cannot be used', cancel:'', text:e.say || 'It is not a CognoQuest data file, or it was not copied completely. Download it again on the first laptop.'}); return; }
    this.done();
    const H = this.here(), old = !this.none(H), when = D.at ? new Date(D.at).toLocaleString([], {dateStyle:'medium', timeStyle:'short'}) : '';
    if (!(await modal({title:'Upload this data?', ok:old ? 'Replace and upload' : 'Upload', danger:old, text:`${D.team ? `Team <b>${esc(D.team)}</b> · ` : ''}${when ? `saved on <b>${esc(when)}</b>` : esc(f.name)}`,
      extra:this.list(D.count) + (old ? `<p class="bkwarn">${icon('i-warn')}<span>This laptop already has its own data (objects: ${H.objects}, photos: ${H.photos}, rules: ${H.rules + H.code}). It will be <b>deleted</b> and replaced. If you need it, press Cancel and download it first.</span></p>` : '')}))) return;
    this.busy = true; await this.wait('Uploading', 'Keep this page open.');
    try { await this.write(D); }
    catch (e){ console.error(e); this.done(); modal({title:'Not uploaded', cancel:'', text:/quota/i.test(e.name + e.message) ? 'This laptop does not have enough free space for the data. Nothing was changed.' : 'Your old data is still here. ' + esc(e.message)}); return; }
    try { sessionStorage.setItem('cq.restored', JSON.stringify(D.count)); } catch {}
    history.replaceState(null, '', '#app'); location.reload();                                             // every page starts again with the new data
  },

  /* checks the file and makes it clean: it can come from anyone */
  read(j){
    const bad = say => Object.assign(new Error(say), {say});
    if (j?.app === 'cognoscript') throw bad('This file has only rules. Import it with the small upload button in the <b>Text code</b> tab.');
    if (j?.app !== 'cognoquest-data' || !Array.isArray(j.classes) || !Array.isArray(j.images)) throw bad('This is not a CognoQuest data file.');
    if (!(j.v <= 1)) throw bad('This file was made by a newer version of the website. Refresh this page, then try again.');
    const id = x => /^[\w-]{1,40}$/.test(x || ''), pic = u => typeof u === 'string' && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(u), num = (x, d = 0) => Number.isFinite(+x) ? +x : d;
    const color = c => /^#[0-9a-f]{3,8}$/i.test(c || '') || /^hsl\([\d.%\s]+\)$/i.test(c || '') ? c : '#F5821F';
    const FREE = new Set(['name', 'label', 'endLabel', 'text', 'src', 'setup', 'def', 'team']);           // words people type: the pages escape these
    const tidy = (v, k) => Array.isArray(v) ? v.map(x => tidy(x, k)) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([a]) => a !== '__proto__').map(([a, x]) => [a, tidy(x, a)])) : typeof v === 'string' && !FREE.has(k) ? v.replace(/[<>"'`]/g, '') : v;
    const cls = c => ({id:c.id, name:clean(c.name).slice(0, 28) || 'Object', bg:!!c.bg, color:color(c.color), ...(c.gray ? {gray:true} : {}), ...(c.text ? {text:typeof c.text === 'string' ? c.text.slice(0, 200) : tidy(c.text)} : {})});
    const classes = j.classes.filter(c => c && id(c.id)).map(c => ({...tidy(c), ...cls(c), at:num(c.at)})), ids = new Set(classes.map(c => c.id));
    classes.forEach((c, i) => { if (i && c.at <= classes[i - 1].at) c.at = classes[i - 1].at + 1; });            // keeps the order of the objects: the trained AI belongs to that order
    const vec = s => { if (!s) return null; const u = this.bytes(s); if (u.length !== 1024) throw bad('The photos in this file are damaged. Download it again on the first laptop.'); return new Int8Array(u.buffer); };
    const images = j.images.filter(r => r && id(r.id) && ids.has(r.cls) && pic(r.url)).map(r => { const ea = r.ea?.map(vec), fe = vec(r.fe), ge = r.ge?.map(vec); return {id:r.id, cls:r.cls, url:r.url, at:num(r.at), e:vec(r.e), fv:num(r.fv), ...(ea ? {ea} : {}), ...(fe ? {fe} : {}), ...(ge ? {ge} : {})}; });
    const gestures = (Array.isArray(j.gestures) ? j.gestures : []).filter(g => g && id(g.id)).map(g => ({...tidy({...g, samples:null}), id:g.id, name:clean(g.name).slice(0, 28) || 'Gesture', color:color(g.color), at:num(g.at),
      samples:(Array.isArray(g.samples) ? g.samples : []).filter(s => s && id(s.id) && pic(s.url) && Array.isArray(s.v)).map(s => ({...tidy({...s, url:'', v:null}), url:s.url, v:s.v.map(x => num(x))}))}));
    let model = null; const m = j.model;
    if (m){
      const E = this.bytes(m.E), ci = this.bytes(m.ci), g = m.g ? this.bytes(m.g) : null, n = num(m.n);
      if (!n || E.length !== n*1024 || ci.length !== n*2 || (g && g.length !== n) || !Array.isArray(m.cls) || new Int16Array(ci.buffer).some(x => x < 0 || x >= m.cls.length)) throw bad('The trained AI in this file is damaged. Download it again on the first laptop.');
      model = {sig:String(m.sig || ''), at:num(m.at), acc:num(m.acc), cls:m.cls.map(c => cls({...c, id:id(c.id) ? c.id : uid()})), n, E:E.buffer, ci:ci.buffer, g:g ? g.buffer : null, per:(m.per || []).map(p => [num(p?.[0]), num(p?.[1])]), conf:Object.fromEntries(Object.entries(m.conf || {}).map(([k, v]) => [k, num(v)]))};
    }
    const saved = {}; for (const k of this.KEYS) if (j.saved?.[k] != null) saved[k] = tidy(j.saved[k], k);
    if (saved.rules && !Array.isArray(saved.rules)) delete saved.rules;
    if (saved.cs && !Array.isArray(saved.cs.rules)) delete saved.cs;
    return {at:Date.parse(j.at) || 0, team:typeof j.team === 'string' ? j.team.slice(0, 40) : '', classes, images, gestures, model, saved,
      count:{objects:classes.filter(c => !c.bg).length, photos:images.length, gestures:gestures.length, rules:(saved.rules || []).length, code:(saved.cs?.rules || []).length, acc:model ? model.acc : null}};
  },

  /* all or nothing: a problem half way leaves the old data as it was */
  async write(D){
    clearTimeout(Gest.saveT); Drive.stopAll(); CodeMode.drafts = {};
    const old = this.KEYS.map(k => [LS_P + k, localStorage.getItem(LS_P + k)]), put = (k, v) => v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v);
    try {
      for (const k of this.KEYS) put(LS_P + k, D.saved[k] == null ? null : JSON.stringify(D.saved[k]));
      const db = await DB.open();
      await new Promise((ok, no) => {
        const t = db.transaction(['classes', 'images', 'kv'], 'readwrite'), C = t.objectStore('classes'), I = t.objectStore('images'), K = t.objectStore('kv');
        t.oncomplete = ok; t.onabort = t.onerror = () => no(t.error || new Error('The browser could not save the data.'));
        C.clear(); I.clear(); K.delete('model');
        D.classes.forEach(x => C.put(x)); D.images.forEach(x => I.put(x)); K.put({k:'gestures', v:D.gestures}); if (D.model) K.put({k:'model', v:D.model});
      });
      LS.set('page', 'rules');
    } catch (e){ for (const [k, v] of old) try { put(k, v); } catch {} throw e; }
  },
  /* after the page started again */
  welcome(){
    let c = null; try { c = JSON.parse(sessionStorage.getItem('cq.restored')); sessionStorage.removeItem('cq.restored'); } catch {}
    if (c) modal({title:'Your data is on this laptop', ok:'Continue', cancel:'', extra:this.list(c), text:c.acc == null ? 'Everything is here. Train the AI when you are ready.' : 'Everything is here, and the AI is ready: no new training needed. Now connect the vehicle and the camera to this laptop.'});
  },
  init(){ $('#bkOpen').onclick = () => this.open(); if (!Device.practice) this.welcome(); }
};
Backup.init();
