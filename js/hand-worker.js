/* HAND TRACKER in the background (used by js/gesture.js)
   MediaPipe runs here, away from the page, so the sign AI, the QR reader and
   the screen can not slow the hand down. Gets a picture, answers with the 21 hand points. */
let H = null, lm = null, cfg = null, bad = 0;
async function setup(delegate){
  lm = null; const o = d => ({baseOptions:{modelAssetPath:cfg.model, delegate:d}, ...cfg.opt});
  try { lm = await H.HandLandmarker.createFromOptions(H.vision, o(delegate)); }
  catch (e){ if (delegate === 'CPU') throw e; lm = await H.HandLandmarker.createFromOptions(H.vision, o('CPU')); }
}
onmessage = async e => {
  const m = e.data;
  if (m.t === 'init'){
    try {
      cfg = m; const {FilesetResolver, HandLandmarker} = await import(m.lib);
      H = {HandLandmarker, vision:await FilesetResolver.forVisionTasks(m.wasm)}; await setup('GPU');
      const c = new OffscreenCanvas(320, 240); c.getContext('2d').fillRect(0, 0, 320, 240); lm.detectForVideo(c, 1);   // the first look is slow: do it now
      postMessage({t:'ready'});
    } catch (err){ postMessage({t:'fail', why:String(err?.message || err)}); }
    return;
  }
  let pts = null, err = '';
  try { if (lm) pts = lm.detectForVideo(m.img, m.ts).landmarks?.[0] || null; bad = 0; }
  catch (x){ err = String(x?.message || x); if (++bad === 3) try { await setup('CPU'); } catch {} }                     // the graphics chip gave up
  m.img.close(); postMessage({t:'hand', id:m.id, pts, err});
};
