'use strict';
/* =====================================================================
   DEVICE · which screens this device may open. Loads first (in <head>),
   so the wrong page never flashes up.
     phone  = only the vehicle camera: one button, no menu, no tools
     laptop = everything except the vehicle camera
     tablet = both
   ===================================================================== */
const Device = {
  kind:(() => {
    const n = navigator, ua = n.userAgent, mq = q => matchMedia(q).matches;
    if (n.userAgentData?.mobile === true || /iPhone|iPod|Windows Phone|Android.*Mobile/i.test(ua)) return 'phone';
    if (/Windows|CrOS/.test(ua)) return 'laptop';                      // also laptops with a touch screen
    const touch = n.maxTouchPoints > 1 && mq('(pointer:coarse)') && !mq('(any-pointer:fine)');
    if (touch && Math.min(screen.width, screen.height) < 600) return 'phone';   // a phone with "Desktop site" switched on
    return touch || /iPad|Android/.test(ua) ? 'tablet' : 'laptop';
  })(),
  can(v){ return this.kind === 'phone' ? v === 'home' || v === 'cam' : this.kind === 'laptop' ? v !== 'cam' : true; }
};
document.documentElement.classList.add('is-' + Device.kind);
/* index.html?practice = the practice page (js/practice.js), shown in a frame, with its own storage */
Device.practice = Device.kind !== 'phone' && new URLSearchParams(location.search).has('practice');
if (Device.practice) document.documentElement.classList.add('practice');
