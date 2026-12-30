'use strict';
/* =====================================================================
   FLASH CODE (home page → Flash code, #flash) · sign-in needed
   Writes a compiled .bin to an ESP32 over USB (Web Serial), taken from the
   CognoSpace Flasher: esptool-js (vendor/), port handling, serial monitor.
   Ready-made codes: js/flash-config.js. The file never leaves the laptop.
   ===================================================================== */
const FL_USB = [0x10c4, 0x1a86, 0x0403, 0x303a];                     // CP210x · CH340 · FTDI · Espressif USB
const FL_LIB = ['../vendor/esptool-js/bundle.js', 'https://cdn.jsdelivr.net/npm/esptool-js@0.5.4/bundle.js', 'https://unpkg.com/esptool-js@0.5.4/bundle.js'];
const FL_CHIP = {0:'ESP32', 2:'ESP32-S2', 5:'ESP32-C3', 9:'ESP32-S3', 12:'ESP32-C2', 13:'ESP32-C6', 16:'ESP32-H2'};
const flTimeout = (p, ms, what) => Promise.race([Promise.resolve(p), new Promise((_, no) => setTimeout(() => no(new Error(what + ' timed out')), ms))]);
const flStr = u8 => { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return s; };

/* MD5 of a binary string: the ESP32 answers with the MD5 of its flash, so every upload is checked */
function flMd5(str){
  const n = str.length, W = new Uint32Array((((n + 8) >> 6) + 1)*16);
  for (let i = 0; i < n; i++) W[i >> 2] |= str.charCodeAt(i) << (i%4*8);
  W[n >> 2] |= 0x80 << (n%4*8); W[W.length - 2] = n*8; W[W.length - 1] = Math.floor(n/536870912);
  const R = [7, 12, 17, 22, 5, 9, 14, 20, 4, 11, 16, 23, 6, 10, 15, 21], K = Array.from({length:64}, (_, i) => Math.floor(Math.abs(Math.sin(i + 1))*4294967296) | 0);
  let a0 = 0x67452301, b0 = 0xefcdab89 | 0, c0 = 0x98badcfe | 0, d0 = 0x10325476;
  for (let o = 0; o < W.length; o += 16){
    let a = a0, b = b0, c = c0, d = d0;
    for (let i = 0; i < 64; i++){
      let f, g; const q = i >> 4;
      if (q === 0){ f = (b & c) | (~b & d); g = i; } else if (q === 1){ f = (d & b) | (~d & c); g = (5*i + 1)%16; } else if (q === 2){ f = b ^ c ^ d; g = (3*i + 5)%16; } else { f = c ^ (b | ~d); g = (7*i)%16; }
      f = (f + a + K[i] + W[o + g]) | 0; a = d; d = c; c = b; const s = R[q*4 + i%4]; b = (b + ((f << s) | (f >>> (32 - s)))) | 0;
    }
    a0 = (a0 + a) | 0; b0 = (b0 + b) | 0; c0 = (c0 + c) | 0; d0 = (d0 + d) | 0;
  }
  return [a0, b0, c0, d0].map(v => [0, 8, 16, 24].map(s => ((v >>> s) & 255).toString(16).padStart(2, '0')).join('')).join('');
}

/* what kind of .bin is this? app = goes to 0x10000 · full = everything in one file, goes to 0 */
function flInspect(u8){
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), bad = t => ({err:t});
  if (u8.length < 1024) return bad('This file is too small to be a vehicle code.');
  const ver = () => { const m = /(?:aiv|test)-\d+\.\d+/.exec(new TextDecoder('latin1').decode(u8)); return m ? m[0] : ''; };
  if (u8.length > 0x8002 && u8[0x8000] === 0xAA && u8[0x8001] === 0x50){
    const at = u8[0] === 0xE9 ? 0 : u8[0x1000] === 0xE9 ? 0x1000 : -1; if (at < 0) return bad('This full image has no start-up code in it.');
    return {kind:'full', chip:FL_CHIP[dv.getUint16(at + 12, true)] || '', ver:ver()};
  }
  if (u8[0] === 0xAA && u8[1] === 0x50) return bad('This is the partitions file. Choose the file that ends in .ino.bin.');
  if (u8[0] !== 0xE9) return bad('This is not an ESP32 code. In the Arduino IDE use Sketch → Export Compiled Binary, then choose the .ino.bin file.');
  if (dv.getUint32(0x20, true) !== 0xABCD5432) return bad('This is the bootloader file. Choose the file that ends in .ino.bin.');
  return {kind:'app', chip:FL_CHIP[dv.getUint16(12, true)] || '', ver:ver()};
}

/* a merged (4 MB) file is mostly empty. Send only the filled part, and leave out the empty settings area (nvs), so the
   vehicle keeps its name, sensors and rules. Everything between the first and the last code stays exactly as in the file. */
function flSplit(u8){
  const S = 4096, blank = (a, b) => { for (let i = a; i < b; i++) if (u8[i] !== 0xFF) return false; return true; };
  let from = 0, to = u8.length; while (from + S < to && blank(from, from + S)) from += S;
  while (to > from + S){ const a = Math.floor((to - 1)/S)*S; if (!blank(a, to)) break; to = a; }
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength), out = [];
  for (let o = 0x8000; o < 0x8C00 && u8[o] === 0xAA && u8[o + 1] === 0x50; o += 32){
    const at = dv.getUint32(o + 4, true), end = at + dv.getUint32(o + 8, true);
    if (u8[o + 2] === 1 && u8[o + 3] === 2 && at > from && end < to && at%S === 0 && end%S === 0 && blank(at, end)){ out.push({address:from, u8:u8.subarray(from, at)}); from = end; }
  }
  out.push({address:from, u8:u8.subarray(from, to)}); return out;
}

const Flash = {
  pick:null, own:null, vers:{}, cache:{},
  port:null, transport:null, esp:null, chip:'', mac:'', connected:false, busy:'', cancel:false, touched:false, result:null, pct:0, stage:'',
  mon:{open:false, closing:false, port:null, reader:null, task:null, tail:'', lines:[]},
  ok(){ return 'serial' in navigator; },
  locked(){ return Gate.need(); },                                     // not signed in

  /* ---- library ---- */
  lib(){
    if (this._lib) return this._lib;
    this._lib = (async () => { for (const u of FL_LIB){ try { const m = await flTimeout(import(u), 8000, 'download'); if (m.ESPLoader && m.Transport) return m; } catch {} } throw new Error('flasher library'); })();
    this._lib.catch(() => { this._lib = null; }); return this._lib;
  },
  async file(path){
    if (this.cache[path]) return this.cache[path];
    const r = await fetch(path, {cache:'no-cache'}); if (!r.ok) throw new Error(`The file ${path} is not on the website`);
    return this.cache[path] = new Uint8Array(await r.arrayBuffer());
  },

  /* ---- port ---- */
  async ask(all){ return all ? navigator.serial.requestPort() : navigator.serial.requestPort({filters:FL_USB.map(usbVendorId => ({usbVendorId}))}); },
  async freePort(port){
    if (!port) return; const t0 = performance.now();
    while (performance.now() - t0 < 800 && (port.readable?.locked || port.writable?.locked)) await sleep(20);
    try { await port.close(); } catch {}
  },
  async close(){
    const p = this.port; try { await flTimeout(this.transport?.disconnect(), 1200, 'close'); } catch {}
    await this.freePort(p); this.esp = this.transport = null; this.connected = false;
  },
  async link(port){                                                     // reset into the bootloader and say hello
    this.port = port; const {ESPLoader, Transport} = await this.lib();
    this.transport = new Transport(port, false);
    const loader = new ESPLoader({transport:this.transport, baudrate:+$('#flBaud').value || 115200, romBaudrate:115200, terminal:{clean(){}, writeLine:t => /^Writing at/.test(t) || this.note(t), write(){}}});
    this.chip = await loader.main(); this.esp = loader; this.connected = true;
    try { this.mac = await flTimeout(loader.chip.readMac(loader), 3000, 'mac'); } catch { this.mac = ''; }
  },
  async connect(all){
    if (this.busy || this.locked()) return;
    if (this.connected){ await this.close(); this.render(); return; }
    let port; try { port = await this.ask(all); } catch (e) { this.portErr(e); return; }
    this.busy = 'connect'; this.result = null; this.render();
    try { await this.monClose(); await this.link(port); this.note(`Connected: ${this.chip}`); toast('ESP32 connected', 'ok'); }
    catch (e) { await this.close(); this.port = null; this.fail(e); }
    this.busy = ''; this.render();
  },
  portErr(e){ if (e?.name === 'NotFoundError') this.result = {bad:true, t:'No port was chosen', d:'If the list was empty, use a data USB cable and install the USB driver (below), then plug the ESP32 in again.'}; else this.fail(e); this.render(); },

  /* ---- upload ---- */
  chosen(){ return this.pick === 'own' ? this.own : (window.CQ_FIRMWARE || []).find(f => f.id === this.pick) || null; },
  async parts(){
    const c = this.chosen(), u8 = this.pick === 'own' ? c.u8 : await this.file(c.file), inf = flInspect(u8); if (inf.err) throw new Error(inf.err);
    const on = FL_CHIP_OF(this.chip);
    if (inf.chip && on && inf.chip !== on) throw new Error(`This code is for an ${inf.chip}, but the board is an ${on}.`);
    if (inf.kind === 'full') return flSplit(u8);
    const boot = $('#flBoot').checked && (!on || on === 'ESP32') ? await Promise.all((window.CQ_FIRMWARE_BOOT || []).map(async ([address, f]) => ({address, u8:await this.file(f)}))) : [];
    return [...boot, {address:0x10000, u8}];
  },
  /* the checksum answer of some boards is nonsense (all f or all 0) although the code was written. Ask again, then check
     the memory in small pieces: that also shows where it is wrong. Used by writeFlash in place of its own single question. */
  checker(esp, parts){
    const ask = Object.getPrototypeOf(esp).flashMd5sum, one = async (a, n) => { this.stopCheck(); return String(await ask.call(esp, a, n)).toLowerCase(); }, junk = h => !/^[0-9a-f]{32}$/.test(h) || /^(f+|0+)$/.test(h);
    const sure = async (a, n) => { let h = ''; for (let i = 0; i < 3; i++){ if (i) await sleep(250); try { h = await one(a, n); } catch (e) { if (e.cancelled) throw e; h = ''; } if (!junk(h)) break; } return h; };
    esp.flashMd5sum = async (addr, len) => {
      const h = await sure(addr, len); if (!junk(h)) return h;
      const p = parts.find(x => x.address === addr); if (!p) return h;
      this.note('The checksum answer was not usable. Checking in small pieces…'); this.stage = 'Checking the code…'; this.paint();
      const N = 65536, data = new Uint8Array(len).fill(0xFF); data.set(p.u8); let silent = 0;
      for (let o = 0; o < len; o += N){
        const n = Math.min(N, len - o), got = await sure(addr + o, n);
        if (got === flMd5(flStr(data.subarray(o, o + n)))) continue;
        this.note(`Wrong at 0x${(addr + o).toString(16)}: ${junk(got) ? 'no usable answer' : got}`);
        if (!junk(got)) return got;
        if (++silent >= 2) throw new Error('flash memory silent');
      }
      if (silent) throw new Error('flash memory silent');
      this.note('All pieces are correct.'); return flMd5(flStr(data));
    };
  },
  async upload(){
    if (this.busy || this.locked() || !this.chosen()) return;
    let port = null;
    if (!this.connected){                                               // same board as before: no second question
      port = this.port && this.port.connected !== false && (await navigator.serial.getPorts()).includes(this.port) ? this.port : null;
      if (!port){ try { port = await this.ask(); } catch (e) { this.portErr(e); return; } }
    }
    this.busy = 'flash'; this.cancel = this.touched = false; this.result = null; this.pct = 0; this.stage = 'Connecting to the ESP32…'; this.render();
    const t0 = performance.now(), c = this.chosen(), erase = $('#flErase').checked;
    try {
      await this.monClose(); if (port) await this.link(port);
      this.stage = 'Getting the code ready…'; this.paint();
      const parts = await this.parts(), size = parts.reduce((n, p) => n + p.u8.length, 0); this.stopCheck(); if (erase && !this.esp.IS_STUB) throw new Error('The ESP32 could not be erased. Unplug it, plug it in and upload again.');
      this.stage = erase ? 'Erasing the ESP32… (up to a minute)' : 'Uploading…'; if (erase) this.touched = true; this.paint();
      try { await flTimeout(this.esp.flashId(), 3000, 'flash id'); } catch {}          // writes the maker and size of the memory chip in the monitor
      this.checker(this.esp, parts);
      const write = async all => { let before = 0, last = 0;
        await this.esp.writeFlash({fileArray:parts.map(p => ({data:flStr(p.u8), address:p.address})), flashSize:'keep', flashMode:'keep', flashFreq:'keep', eraseAll:all, compress:true, calculateMD5Hash:flMd5,
          reportProgress:(i, done, total) => { this.touched = true; this.stopCheck(); if (i !== last){ before += parts[last].u8.length; last = i; } this.stage = 'Uploading…'; this.pct = Math.min(99, Math.round(100*(before + parts[i].u8.length*(total ? done/total : 1))/size)); this.paint(); }}); };
      try { await write(erase); }
      catch (e) { if (e?.cancelled || !/MD5/i.test(e?.message || '')) throw e; this.note('The code did not match. Uploading once more…'); this.pct = 0; await write(false); }
      this.stage = 'Restarting the vehicle…'; this.pct = 100; this.paint();
      try { await this.esp.after(); } catch {}
      this.result = {t:'Code uploaded and checked', d:`${esc(c.title || c.name)}${c.ver || this.vers[c.id] ? ' · ' + esc(c.ver || this.vers[c.id]) : ''} · ${Math.round((performance.now() - t0)/1000)} s`, done:true};
      this.note('Upload finished. The ESP32 is restarting.'); await this.close();
      if ($('#flMonAfter').checked) await this.monOpen(this.port);
    } catch (e) {
      await this.close();
      if (e?.cancelled) this.result = {bad:this.touched, t:'Upload stopped', d:this.touched ? 'The ESP32 now has only part of the code. Upload again before you use the vehicle.' : 'Nothing was changed on the ESP32.'};
      else { this.slower(e); this.fail(e); }
    }
    this.busy = ''; this.stage = ''; this.render();
  },
  stopCheck(){ if (this.cancel) throw Object.assign(new Error('stopped'), {cancelled:true}); },
  slower(e){ if (!/packet|noise|corrupt|timed? ?out|MD5/i.test(e?.message || '')) return; const s = $('#flBaud'), next = [...s.options].map(o => +o.value).filter(v => v < +s.value).sort((a, b) => b - a)[0]; if (next){ s.value = next; this.note(`Speed lowered to ${next}`); } },
  fail(e){
    const m = e?.message || String(e); this.note('Error: ' + m);
    const d = /already open|Failed to open/i.test(m) ? 'Another program is using this port. Close the Arduino IDE serial monitor (and other browser tabs), unplug the ESP32, plug it in and try again.'
      : /boot mode|Failed to connect|No serial data|Couldn.t sync/i.test(m) ? 'The ESP32 did not answer. Hold the BOOT button on the board, press Upload again, and let go when the bar moves. Also try another USB cable.'
      : /library/i.test(m) ? 'The upload tool could not load. Check the internet and refresh the page.'
      : /memory silent/i.test(m) ? 'The memory of the ESP32 does not answer correctly. Take the ESP32 off the motor board, connect only the USB cable and upload again. If it still fails, try another ESP32: this one may be damaged.'
      : /MD5/i.test(m) ? 'The ESP32 did not keep the code, also not on the second try. Take it off the motor board, connect only the USB cable and upload again. If it still fails, try another ESP32: the memory of this one may be damaged.'
      : /packet|noise|corrupt|timed? ?out/i.test(m) ? 'The connection broke. Upload again. If it keeps happening, use a shorter USB cable.'
      : /lost|disconnected|NetworkError|not open/i.test(m) ? 'The ESP32 was unplugged. Plug it in and upload again.' : m;
    this.result = {bad:true, t:this.touched ? 'Upload failed' : 'Could not upload', d:d + (this.touched ? ' The vehicle will not work until the upload is finished.' : '')};
    this.touched = false;
  },

  /* ---- own file ---- */
  async take(f){
    if (!f || this.busy) return;
    if (!/\.bin$/i.test(f.name)){ toast(/\.ino$/i.test(f.name) ? 'An .ino file must be compiled first: Arduino IDE → Sketch → Export Compiled Binary' : 'Choose a .bin file', 'warn'); return; }
    if (f.size > 16*1048576){ toast('This file is too big for an ESP32', 'warn'); return; }
    const u8 = new Uint8Array(await f.arrayBuffer()), i = flInspect(u8); if (i.err){ toast(i.err, 'bad'); return; }
    this.own = {name:f.name, u8, ...i}; this.pick = 'own'; this.result = null; this.render();
  },

  /* ---- serial monitor ---- */
  note(t){ t = String(t ?? '').trimEnd(); if (t) this.print('· ' + t); },
  print(t){ const L = this.mon.lines; L.push(t); if (L.length > 400) L.splice(0, L.length - 400); if (this._pq) return; this._pq = setTimeout(() => { this._pq = 0; const e = $('#flOut'), end = e.scrollHeight - e.scrollTop - e.clientHeight < 40; e.textContent = L.join('\n'); if (end) e.scrollTop = e.scrollHeight; }, 60); },
  async monOpen(port){
    const M = this.mon; if (M.open || M.closing || this.locked()) return;
    try {
      if (!port){ if (this.connected) await this.close(); port = this.port && this.port.connected !== false ? this.port : await this.ask(); }
      await port.open({baudRate:+$('#flMonBaud').value, bufferSize:4096}); try { await port.setSignals({dataTerminalReady:false, requestToSend:false}); } catch {}
      M.port = this.port = port; M.open = true; M.tail = ''; this.note('Serial monitor open'); M.task = this.monRead(port);
    } catch (e) { if (e?.name !== 'NotFoundError') this.note('Monitor: ' + (e?.message || e)); }
    this.render();
  },
  async monRead(port){
    const M = this.mon, dec = new TextDecoder();
    try { M.reader = port.readable.getReader(); for (;;){ const {value, done} = await M.reader.read(); if (done) break; M.tail += dec.decode(value, {stream:true}); const p = M.tail.split(/\r\n|\n|\r/); M.tail = p.pop().slice(-2000); p.forEach(l => this.print(l)); } }
    catch (e) { if (!M.closing){ this.note('The ESP32 was unplugged'); setTimeout(() => this.monClose(), 0); } }
    finally { try { M.reader?.releaseLock(); } catch {} M.reader = null; }
  },
  async monClose(){
    const M = this.mon; if (!M.open || M.closing) return; M.closing = true;
    try { await M.reader?.cancel(); } catch {} try { await M.task; } catch {} await this.freePort(M.port);
    M.port = M.task = null; M.open = M.closing = false; this.render();
  },
  async monReset(){ const p = this.mon.port; if (!p) return; try { await p.setSignals({dataTerminalReady:false, requestToSend:true}); await sleep(120); await p.setSignals({dataTerminalReady:false, requestToSend:false}); this.note('ESP32 restarted'); } catch (e) { this.note(e.message); } },
  async monSend(){ const i = $('#flIn'), t = i.value, p = this.mon.port; if (!t || !p?.writable) return; const w = p.writable.getWriter(); try { await w.write(new TextEncoder().encode(t + '\n')); this.print('> ' + t); i.value = ''; } catch (e) { this.note(e.message); } finally { w.releaseLock(); } },

  /* ---- page ---- */
  enter(){
    this.on = true; this.render(); if (this.locked()) return;
    if (this.ok()) this.lib().catch(() => {});
    for (const f of window.CQ_FIRMWARE || []) if (this.vers[f.id] === undefined) this.file(f.file).then(u => { this.vers[f.id] = flInspect(u).ver || ''; this.render(); }).catch(() => { this.vers[f.id] = null; this.render(); });
  },
  async leave(){ if (!this.on) return; this.on = false; if (this.busy) return; await this.monClose(); if (this.connected) await this.close(); },
  paint(){ $('#flBar').style.width = this.pct + '%'; $('#flPct').textContent = this.pct + '%'; $('#flStage').textContent = this.stage; $('#flProg').setAttribute('aria-valuenow', this.pct); },
  render(){
    const lock = this.locked(), can = this.ok(), b = this.busy, c = this.chosen(), R = this.result, M = this.mon;
    $('#flMain').hidden = lock; if (lock) return;
    $('#flNo').hidden = can;
    $('#flCodes').innerHTML = [...(window.CQ_FIRMWARE || []).map(f => [f.id, f.title, f.sub, this.vers[f.id] === null ? 'File missing' : this.vers[f.id] || '', f.icon]), ['own', 'My own .bin file', this.own ? this.own.name : 'Choose or drop a file from this laptop', this.own ? this.own.ver || (this.own.kind === 'full' ? 'Full image' : this.own.chip) : '', 'i-upload']]
      .map(([id, t, s, v, ic]) => `<button class="flcode ${this.pick === id ? 'on' : ''}" data-code="${esc(id)}" aria-pressed="${this.pick === id}" ${b || (id !== 'own' && this.vers[id] === null) ? 'disabled' : ''}>${icon(ic)}<span><b>${esc(t)}</b><small>${esc(s)}</small></span>${v ? `<em>${esc(v)}</em>` : ''}</button>`).join('');
    $('#flOwnNew').hidden = !(this.pick === 'own' && this.own) || !!b;
    $('#flConn').innerHTML = icon('i-link') + (b === 'connect' ? 'Connecting…' : this.connected ? 'Disconnect' : 'Connect ESP32'); $('#flConn').disabled = !can || !!b;
    $('#flInfo').innerHTML = this.connected ? `<b class="ok">${icon('i-check')}${esc(this.chip)}</b>${this.mac ? `<small>${esc(this.mac)}</small>` : ''}` : `<span>Not connected</span>`;
    const u = $('#flUp'); u.hidden = b === 'flash'; u.disabled = !can || !c || !!b; $('#flStop').hidden = b !== 'flash'; $('#flStop').disabled = this.cancel;
    $('#flProg').hidden = b !== 'flash'; for (const i of ['#flBaud', '#flErase', '#flBoot', '#flMonAfter', '#flHome']) $(i).disabled = !!b; this.paint();
    $('#flNeed').textContent = b ? '' : !c ? 'Choose a code first.' : '';
    $('#flRes').innerHTML = R ? `<div class="flres ${R.bad ? 'bad' : 'ok'}">${icon(R.bad ? 'i-warn' : 'i-check')}<div><b>${esc(R.t)}</b><p>${R.done ? R.d : esc(R.d)}</p>${R.done ? `<button class="btn btn--sm" data-test>${icon('i-motor')}Test vehicle</button>` : ''}</div></div>` : '';
    $('#flMon').textContent = M.open ? 'Close' : 'Open'; $('#flMon').disabled = !can || !!b; $('#flMonBaud').disabled = M.open; $('#flRst').disabled = $('#flIn').disabled = $('#flSend').disabled = !M.open;
  },
  init(){
    $('#hFlash').onclick = () => go('flash', 'flash'); $('#flHome').onclick = $('#flLogo').onclick = () => { if (!this.busy) go('home'); };
    $('#flCodes').addEventListener('click', e => { const b = e.target.closest('[data-code]'); if (!b) return; if (b.dataset.code === 'own' && !this.own){ $('#flFile').click(); return; } this.pick = b.dataset.code; this.result = null; this.render(); });
    $('#flOwnNew').onclick = () => $('#flFile').click();
    $('#flFile').onchange = e => { this.take(e.target.files[0]); e.target.value = ''; };
    const z = $('#flMain'); z.addEventListener('dragover', e => { e.preventDefault(); $('#flPick').classList.add('over'); }); z.addEventListener('dragleave', e => { if (!z.contains(e.relatedTarget)) $('#flPick').classList.remove('over'); }); z.addEventListener('drop', e => { e.preventDefault(); $('#flPick').classList.remove('over'); this.take(e.dataTransfer.files[0]); });
    $('#flConn').onclick = e => this.connect(e.shiftKey); $('#flUp').onclick = () => this.upload(); $('#flStop').onclick = () => { this.cancel = true; $('#flStop').disabled = true; };
    $('#flRes').addEventListener('click', e => { if (e.target.closest('[data-test]')) go('test', 'test'); });
    $('#flMon').onclick = () => this.mon.open ? this.monClose() : this.monOpen(); $('#flRst').onclick = () => this.monReset(); $('#flSend').onclick = () => this.monSend(); $('#flIn').addEventListener('keydown', e => { if (e.key === 'Enter') this.monSend(); }); $('#flClr').onclick = () => { this.mon.lines = []; $('#flOut').textContent = ''; };
    addEventListener('beforeunload', e => { if (this.busy === 'flash') e.preventDefault(); });
    if (this.ok()) navigator.serial.addEventListener('disconnect', e => { if (e.target === this.port && this.connected && !this.busy){ this.close().then(() => { this.port = null; this.render(); }); toast('The ESP32 was unplugged', 'warn'); } });
    if (typeof Cloud !== 'undefined') Cloud.onUser(() => { if (View.cur === 'flash') this.enter(); });
  }
};
/* "ESP32-D0WD-V3 (revision 3)" → "ESP32", "ESP32-S3 (QFN56)" → "ESP32-S3" */
const FL_CHIP_OF = t => { const m = /^ESP32(-(?:S2|S3|C2|C3|C6|H2))?/.exec(t || ''); return m ? m[0] : ''; };
document.addEventListener('DOMContentLoaded', () => Flash.init());
