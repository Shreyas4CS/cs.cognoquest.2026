'use strict';
/* Cogno AI-Vision Mission · Cloud: Google sign-in + a shared database
   =====================================================================
   Firebase (Auth with Google + Firestore) when js/firebase-config.js has a config,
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
      const cfg = window.CQ_FIREBASE || LS.get('cq.fbcfg', null);
      if (cfg && cfg.apiKey && cfg.projectId){
        try {
          const [app, auth, fs] = await Promise.all(['firebase-app.js', 'firebase-auth.js', 'firebase-firestore.js'].map(f => import(FB_URL + f)));
          const a = app.initializeApp(cfg), au = auth.getAuth(a), db = fs.getFirestore(a);
          this.fb = {auth, fs, au, db}; this.mode = 'firebase';
          auth.onAuthStateChanged(au, u => { this.user = u ? {uid:u.uid, email:(u.email || '').toLowerCase(), name:u.displayName || '', photo:u.photoURL || ''} : null; this.userSubs.forEach(f => f(this.user)); });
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
        const tok = await this.googleToken();
        if (this.mode === 'firebase'){ const {auth, au} = this.fb; await auth.signInWithCredential(au, auth.GoogleAuthProvider.credential(null, tok)); return this.user; }
        const u = await (await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {headers:{Authorization:'Bearer ' + tok}})).json();
        if (!u.email) throw new Error('Google did not share the email address');
        this.user = {uid:'g-' + u.sub, email:u.email.toLowerCase(), name:u.name || '', photo:u.picture || ''}; LS.set('cq.localUser', this.user);
        this.userSubs.forEach(f => f(this.user)); toast(`Signed in as ${this.user.email}`, 'ok'); return this.user;
      } catch (e){ if (e.message !== 'closed') toast('Google sign-in failed: ' + (e.code || e.message), 'bad'); return null; }
    }
    if (this.mode === 'firebase'){
      const {auth, au} = this.fb;
      try { await auth.signInWithPopup(au, new auth.GoogleAuthProvider()); }
      catch (e){ if (e.code !== 'auth/popup-closed-by-user') toast('Google sign-in failed: ' + (e.code || e.message), 'bad'); }
      return this.user;
    }
    /* local demo: type the Gmail the admin registered */
    const em = (prompt('Demo mode (no Firebase yet): type the Gmail address of your team') || '').trim().toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)){ if (em) toast('That is not an email address', 'warn'); return null; }
    this.user = {uid:'local-' + em, email:em, name:em.split('@')[0], photo:''}; LS.set('cq.localUser', this.user);
    this.userSubs.forEach(f => f(this.user)); return this.user;
  },
  async signOut(){
    await this.init();
    if (this.mode === 'firebase') await this.fb.auth.signOut(this.fb.au);
    else { this.user = null; LS.set('cq.localUser', null); this.userSubs.forEach(f => f(null)); }
  },

  /* ---------- data ---------- */
  lget(col){ return LS.get('cq.cloud.' + col, {}) || {}; },
  lput(col, o){ LS.set('cq.cloud.' + col, o); this.bc?.postMessage(col); this.subs.forEach(s => s.col === col && s.fire()); },
  async get(col, id){
    await this.init();
    if (this.mode === 'firebase'){ const {fs, db} = this.fb, s = await fs.getDoc(fs.doc(db, col, id)); return s.exists() ? {id, ...s.data()} : null; }
    const o = this.lget(col)[id]; return o ? {id, ...o} : null;
  },
  async set(col, id, data, merge = true){
    await this.init(); data = JSON.parse(JSON.stringify(data));             // no undefined values
    if (this.mode === 'firebase'){ const {fs, db} = this.fb; await fs.setDoc(fs.doc(db, col, id), data, {merge}); return; }
    const all = this.lget(col); all[id] = merge ? {...(all[id] || {}), ...data} : data; this.lput(col, all);
  },
  async add(col, data){ const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 7); await this.set(col, id, data, false); return id; },
  async del(col, id){
    await this.init();
    if (this.mode === 'firebase'){ const {fs, db} = this.fb; await fs.deleteDoc(fs.doc(db, col, id)); return; }
    const all = this.lget(col); delete all[id]; this.lput(col, all);
  },
  async list(col){
    await this.init();
    if (this.mode === 'firebase'){ const {fs, db} = this.fb, s = await fs.getDocs(fs.collection(db, col)); return s.docs.map(d => ({id:d.id, ...d.data()})); }
    return Object.entries(this.lget(col)).map(([id, v]) => ({id, ...v}));
  },
  /* live list of a collection: cb(rows) now and on every change. Returns stop() */
  watch(col, cb){
    let stop = () => {}, dead = false;
    this.init().then(() => {
      if (dead) return;
      if (this.mode === 'firebase'){ const {fs, db} = this.fb; stop = fs.onSnapshot(fs.collection(db, col), s => cb(s.docs.map(d => ({id:d.id, ...d.data()}))), e => console.warn(col, e)); return; }
      const s = {col, fire:() => cb(Object.entries(this.lget(col)).map(([id, v]) => ({id, ...v})))}; this.subs.add(s); s.fire(); stop = () => this.subs.delete(s);
    });
    return () => { dead = true; stop(); };
  },
  watchDoc(col, id, cb){
    let stop = () => {}, dead = false;
    this.init().then(() => {
      if (dead) return;
      if (this.mode === 'firebase'){ const {fs, db} = this.fb; stop = fs.onSnapshot(fs.doc(db, col, id), s => cb(s.exists() ? {id, ...s.data()} : null), e => console.warn(col, e)); return; }
      const s = {col, fire:() => { const o = this.lget(col)[id]; cb(o ? {id, ...o} : null); }}; this.subs.add(s); s.fire(); stop = () => this.subs.delete(s);
    });
    return () => { dead = true; stop(); };
  }
};
