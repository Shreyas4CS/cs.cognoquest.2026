'use strict';
/* Cogno AI-Vision Mission · Cloud: Google sign-in + a shared database
   =====================================================================
   Sign-in: Google Identity Services (CQ_GOOGLE_CLIENT_ID). Data: Firebase Firestore when js/firebase-config.js has a config,
   otherwise a local demo mode: localStorage + BroadcastChannel, so an admin tab and
   a team tab on the same browser see each other live.
   Collections: arenaMissions · teams (id = gmail) · assignments (id = 4-digit code) · results · presence (id = gmail) */
const FB_VER = '10.12.2', FB_URL = `https://www.gstatic.com/firebasejs/${FB_VER}/`;
const Cloud = {
  mode:'local', ready:null, user:null, fb:null, subs:new Set(), userSubs:new Set(),
  cid(){ return window.CQ_GOOGLE_CLIENT_ID || LS.get('cq.gcid', '') || ''; },
  /* Google Identity Services (the OAuth client from Google Cloud console), loaded early so the popup opens on the click */
  gis(){
    return this._gis ||= new Promise((ok, bad) => {
      if (window.google?.accounts?.oauth2) return ok();
      const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true;
      s.onload = () => ok(); s.onerror = () => { this._gis = null; bad(new Error('Google sign-in could not load (offline?)')); };
      document.head.appendChild(s);
    });
  },
  googleToken(){
    return this.gis().then(() => new Promise((ok, bad) => {
      const c = google.accounts.oauth2.initTokenClient({client_id:this.cid(), scope:'openid email profile',
        callback:r => r.error ? bad(new Error(r.error_description || r.error)) : ok(r.access_token),
        error_callback:e => bad(new Error(e.type === 'popup_closed' ? 'closed' : e.type || 'popup failed'))});
      c.requestAccessToken({prompt:'select_account'});
    }));
  },
  init(){
    if (this.ready) return this.ready;
    if (this.cid()) this.gis().catch(() => {});
    this.ready = (async () => {
      const cfg = /[?&]local\b/.test(location.search) ? null : (window.CQ_FIREBASE || LS.get('cq.fbcfg', null));   // ?local = demo mode (safe for testing)
      if (cfg && cfg.apiKey && cfg.projectId){
        try {
          if (cfg.databaseURL){                                          // Realtime Database
            const [app, rt] = await Promise.all(['firebase-app.js', 'firebase-database.js'].map(f => import(FB_URL + f)));
            this.rt = {m:rt, db:rt.getDatabase(app.initializeApp(cfg))};
          } else {                                                       // Cloud Firestore
            const [app, fs] = await Promise.all(['firebase-app.js', 'firebase-firestore.js'].map(f => import(FB_URL + f)));
            this.fb = {fs, db:fs.getFirestore(app.initializeApp(cfg))};
          }
          this.mode = 'firebase';                                        // sign-in is Google Identity Services, not Firebase Auth
          this.user = LS.get('cq.localUser', null); setTimeout(() => this.userSubs.forEach(f => f(this.user)));
          return;
        } catch (e){ console.warn('Firebase did not start, using local demo mode', e); toast('Firebase did not start: local demo mode', 'warn'); }
      }
      this.mode = 'local';
      this.user = LS.get('cq.localUser', null);
      this.bc = 'BroadcastChannel' in window ? new BroadcastChannel('cq-cloud') : null;
      const ping = col => this.subs.forEach(s => s.col === col && s.fire());
      if (this.bc) this.bc.onmessage = e => ping(e.data);
      addEventListener('storage', e => { if (e.key?.startsWith('cq.cloud.')) ping(e.key.slice(9)); });
      setTimeout(() => this.userSubs.forEach(f => f(this.user)));
    })();
    return this.ready;
  },
  onUser(f){ this.userSubs.add(f); if (this.ready) this.ready.then(() => f(this.user)); return () => this.userSubs.delete(f); },
  async signIn(){
    await this.init();
    if (this.cid()){                                                   // sign in with the Google Cloud OAuth client
      try {
        const tok = this.tok = await this.googleToken();
        const u = await (await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {headers:{Authorization:'Bearer ' + tok}})).json();
        if (!u.email) throw new Error('Google did not share the email address');
        const em = u.email.toLowerCase();
        if (this.check && !(await this.check(em))){ try { google.accounts.oauth2.revoke(tok); } catch {} this.tok = null; this.denied?.(em); return null; }
        this.user = {uid:'g-' + u.sub, email:em, name:u.name || '', photo:u.picture || ''}; LS.set('cq.localUser', this.user);
        this.userSubs.forEach(f => f(this.user)); toast(`Signed in as ${this.user.email}`, 'ok'); return this.user;
      } catch (e){ if (e.message !== 'closed') toast('Google sign-in failed: ' + (e.code || e.message), 'bad'); return null; }
    }
    /* no Google Client ID yet (testing): type the Gmail the admin registered */
    const em = (prompt('Demo mode (no Firebase yet): type the Gmail address of your team') || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)){ if (em) toast('That is not an email address', 'warn'); return null; }
    if (this.check && !(await this.check(em))){ this.denied?.(em); return null; }
    this.user = {uid:'local-' + em, email:em, name:em.split('@')[0], photo:''}; LS.set('cq.localUser', this.user);
    this.userSubs.forEach(f => f(this.user)); return this.user;
  },
  async signOut(){
    await this.init();
    try { if (this.tok && window.google?.accounts?.oauth2) google.accounts.oauth2.revoke(this.tok); } catch {}
    this.tok = null; this.user = null; LS.set('cq.localUser', null); this.userSubs.forEach(f => f(null));
  },

  /* ---------- data ---------- */
  /* Realtime Database keys cannot hold . # $ [ ] /  (Gmail ids have dots): encode them */
  ek(k){ return String(k).replace(/[%.#$\[\]\/]/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase()); },
  dk(k){ return String(k).replace(/%([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))); },
  rref(col, id){ const {m, db} = this.rt; return m.ref(db, id == null ? col : `${col}/${this.ek(id)}`); },
  rrows(v){ return Object.entries(v || {}).map(([k, o]) => ({...o, id:this.dk(k)})); },
  lget(col){ return LS.get('cq.cloud.' + col, {}) || {}; },
  lput(col, o){ LS.set('cq.cloud.' + col, o); this.bc?.postMessage(col); this.subs.forEach(s => s.col === col && s.fire()); },
  async get(col, id){
    await this.init();
    if (this.rt){ const s = await this.rt.m.get(this.rref(col, id)); return s.exists() ? {...s.val(), id} : null; }
    if (this.mode === 'firebase'){ const {fs, db} = this.fb, s = await fs.getDoc(fs.doc(db, col, id)); return s.exists() ? {id, ...s.data()} : null; }
    const o = this.lget(col)[id]; return o ? {id, ...o} : null;
  },
  async set(col, id, data, merge = true){
    await this.init(); data = JSON.parse(JSON.stringify(data));             // no undefined values
    if (this.rt){ delete data.id; await (merge ? this.rt.m.update : this.rt.m.set)(this.rref(col, id), data); return; }
    if (this.mode === 'firebase'){ const {fs, db} = this.fb; await fs.setDoc(fs.doc(db, col, id), data, {merge}); return; }
    const all = this.lget(col); all[id] = merge ? {...(all[id] || {}), ...data} : data; this.lput(col, all);
  },
  async add(col, data){ const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7); await this.set(col, id, data, false); return id; },
  async del(col, id){
    await this.init();
    if (this.rt){ await this.rt.m.remove(this.rref(col, id)); return; }
    if (this.mode === 'firebase'){ const {fs, db} = this.fb; await fs.deleteDoc(fs.doc(db, col, id)); return; }
    const all = this.lget(col); delete all[id]; this.lput(col, all);
  },
  async list(col){
    await this.init();
    if (this.rt){ const s = await this.rt.m.get(this.rref(col)); return this.rrows(s.val()); }
    if (this.mode === 'firebase'){ const {fs, db} = this.fb, s = await fs.getDocs(fs.collection(db, col)); return s.docs.map(d => ({id:d.id, ...d.data()})); }
    return Object.entries(this.lget(col)).map(([id, v]) => ({id, ...v}));
  },
  /* live list of a collection: cb(rows) now and on every change. Returns stop() */
  watch(col, cb){
    let stop = () => {}, dead = false;
    this.init().then(() => {
      if (dead) return;
      if (this.rt){ stop = this.rt.m.onValue(this.rref(col), s => cb(this.rrows(s.val())), e => console.warn(col, e)); return; }
      if (this.mode === 'firebase'){ const {fs, db} = this.fb; stop = fs.onSnapshot(fs.collection(db, col), s => cb(s.docs.map(d => ({id:d.id, ...d.data()}))), e => console.warn(col, e)); return; }
      const s = {col, fire:() => cb(Object.entries(this.lget(col)).map(([id, v]) => ({id, ...v})))}; this.subs.add(s); s.fire(); stop = () => this.subs.delete(s);
    });
    return () => { dead = true; stop(); };
  },
  watchDoc(col, id, cb){
    let stop = () => {}, dead = false;
    this.init().then(() => {
      if (dead) return;
      if (this.rt){ stop = this.rt.m.onValue(this.rref(col, id), s => cb(s.exists() ? {...s.val(), id} : null), e => console.warn(col, e)); return; }
      if (this.mode === 'firebase'){ const {fs, db} = this.fb; stop = fs.onSnapshot(fs.doc(db, col, id), s => cb(s.exists() ? {id, ...s.data()} : null), e => console.warn(col, e)); return; }
      const s = {col, fire:() => { const o = this.lget(col)[id]; cb(o ? {id, ...o} : null); }}; this.subs.add(s); s.fire(); stop = () => this.subs.delete(s);
    });
    return () => { dead = true; stop(); };
  }
};
