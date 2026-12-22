#!/usr/bin/env node
/* Builds the two printable student guides (HTML → PDF with Edge/Chrome).
     node tools/make-guides.js
   Every code example is checked with the real CognoScript checker first. */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const CS = require('../js/cognoscript');

const OUT = path.join(__dirname, '..', 'docs');
const OBJ = ['Red signal', 'Green signal', 'Stop sign', 'School zone', 'School zone end', 'Speed limit 20', 'Turn left', 'Turn right', 'Hospital', 'Parking'];
/* ---------- check every example ---------- */
const problems = [];
function code(src, mode = 'rule', label = '') {
  const c = CS.compile(src, mode, { labels: [...OBJ, 'cone'], noVars: true, sensors: ['front', 'back'] });
  const bad = c.diags.filter(d => d.sev === 'error');
  if (bad.length) problems.push(`${label || src.split('\n')[0]}: ${bad.map(d => `Line ${d.line}: ${d.msg}`).join('; ')}`);
  return hl(src);
}
const bad = src => hl(src);                              // examples of WRONG code: not checked

/* ---------- syntax colours ---------- */
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const KW = new Set(['if', 'elif', 'else', 'and', 'or', 'not', 'loop', 'repeat', 'when', 'do', 'pass']);
function hl(src) {
  const lines = src.split('\n').map((line, i) => {
    let out = '', rest = line;
    const re = /(#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')|(\b\d+\.?\d*\b)|([A-Za-z_]\w*)|(\s+)|(.)/g;
    let m;
    while ((m = re.exec(rest))) {
      const [t, com, str, num, word] = m;
      if (com) out += `<span class="c">${esc(com)}</span>`;
      else if (str) out += `<span class="s">${esc(str)}</span>`;
      else if (num) out += `<span class="n">${esc(num)}</span>`;
      else if (word) {
        const B = CS.BUILTINS[word];
        out += /^(true|false|null)$/.test(word) ? `<span class="a">${word}</span>` : KW.has(word) ? `<span class="k">${word}</span>` : B ? `<span class="${B.motor ? 'm' : 'f'}">${word}</span>` : `<span class="v">${word}</span>`;
      } else out += esc(t);
    }
    return `<span class="ln">${i + 1}</span>${out || ' '}`;
  });
  return `<pre class="code">${lines.join('\n')}</pre>`;
}

/* ---------- shared style ---------- */
const STYLE = `
@page{size:A4;margin:14mm 13mm 16mm}
*{box-sizing:border-box}
body{font-family:"Plus Jakarta Sans","Segoe UI",system-ui,sans-serif;color:#141B34;font-size:10.4pt;line-height:1.5;margin:0}
h1,h2,h3{font-family:"Bricolage Grotesque","Segoe UI",sans-serif;letter-spacing:-.02em;line-height:1.15;margin:0}
h1{font-size:27pt}
h2{font-size:16pt;margin:0 0 .5em;padding-top:.2em;color:#141B34;display:flex;align-items:center;gap:.4em}
h2 .no{display:inline-grid;place-items:center;width:1.55em;height:1.55em;border-radius:.45em;background:linear-gradient(115deg,#F5821F,#FF4F87 55%,#7C5CFF);color:#fff;font-size:.8em}
h3{font-size:12pt;margin:.9em 0 .35em}
p{margin:.35em 0}
section{break-inside:auto;margin-bottom:1.2em}
.page{break-before:page}
.cover{height:252mm;display:flex;flex-direction:column;justify-content:center;padding:0 6mm;background:linear-gradient(135deg,#FFF3E6 0%,#FFEDF4 50%,#F1EDFF 100%);border-radius:8mm;position:relative;overflow:hidden}
.cover .k{font-weight:800;letter-spacing:.14em;font-size:9pt;color:#F5821F;text-transform:uppercase}
.cover h1{font-size:34pt;margin:.25em 0 .2em}
.cover h1 b{background:linear-gradient(115deg,#F5821F,#FF4F87 55%,#7C5CFF);-webkit-background-clip:text;background-clip:text;color:transparent}
.cover p.lead{font-size:13pt;color:#2B3553;max-width:150mm}
.cover .toc{margin-top:10mm;columns:2;column-gap:10mm;font-size:10.5pt}
.cover .toc div{break-inside:avoid;padding:.25em 0;border-bottom:1px dashed #D9DEEC}
.cover .toc b{color:#7C5CFF;margin-right:.4em}
.cover .foot{position:absolute;bottom:8mm;left:6mm;right:6mm;display:flex;justify-content:space-between;color:#636D8C;font-size:9pt}
pre.code{font-family:"JetBrains Mono",Consolas,monospace;font-size:8.9pt;line-height:1.55;background:#FBFCFF;border:1.2px solid #E4E8F4;border-left:4px solid #7C5CFF;border-radius:3mm;padding:2.6mm 3.5mm;margin:.45em 0 .7em;white-space:pre-wrap;break-inside:avoid}
pre.code.bad{border-left-color:#F0434F;background:#FFF7F8}
pre.code .ln{display:inline-block;width:1.9em;color:#B4BBD0;user-select:none}
.k{color:#7C3AED;font-weight:700}.a{color:#C2410C;font-weight:600}.n{color:#C2410C}.s{color:#0F8A5F}.c{color:#8A93AD;font-style:italic}.m{color:#D9480F;font-weight:700}.f{color:#1D6FE0;font-weight:600}.v{color:#1F2540}
code{font-family:"JetBrains Mono",Consolas,monospace;font-size:.9em;background:#EFEBFF;color:#4B2FC9;padding:.05em .35em;border-radius:1.2mm}
table{width:100%;border-collapse:collapse;margin:.5em 0 .8em;font-size:9.6pt;break-inside:auto}
th{text-align:left;background:#1F2540;color:#fff;font-weight:700;padding:1.8mm 2.4mm}
th:first-child{border-radius:2mm 0 0 0}th:last-child{border-radius:0 2mm 0 0}
td{padding:1.6mm 2.4mm;border-bottom:1px solid #E4E8F4;vertical-align:top}
tr{break-inside:avoid}
tr:nth-child(even) td{background:#F7F8FC}
.box{border-radius:3mm;padding:3mm 4mm;margin:.6em 0;break-inside:avoid}
.tip{background:#DDF8EE;border:1.2px solid #9BE3C2}
.warn{background:#FFF5D6;border:1.2px solid #F5D77A}
.rule{background:#EFEBFF;border:1.2px solid #C9BDF8}
.danger{background:#FFE7E9;border:1.2px solid #F7A9B0}
.box b.t{display:block;font-family:"Bricolage Grotesque",sans-serif;font-size:11pt;margin-bottom:.15em}
.steps{counter-reset:s;list-style:none;padding:0;margin:.4em 0}
.steps li{counter-increment:s;position:relative;padding:0 0 .55em 2.4em;break-inside:avoid}
.steps li::before{content:counter(s);position:absolute;left:0;top:-.05em;width:1.7em;height:1.7em;border-radius:50%;background:#F5821F;color:#fff;font-weight:800;display:grid;place-items:center;font-size:.85em}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:4mm}
.card{border:1.2px solid #E4E8F4;border-radius:3mm;padding:3mm 3.5mm;break-inside:avoid;margin:.55em 0}
.card .hd{display:flex;align-items:center;gap:.5em;margin-bottom:.2em}
.card .hd .num{width:1.7em;height:1.7em;border-radius:.45em;display:grid;place-items:center;background:#F7F8FC;font-weight:800;font-size:.85em;color:#636D8C}
.card .hd b{font-family:"Bricolage Grotesque",sans-serif;font-size:11.5pt}
.badge{display:inline-block;font-size:7pt;font-weight:800;letter-spacing:.06em;text-transform:uppercase;padding:.15em .5em;border-radius:1.2mm;background:#1F2540;color:#fff;vertical-align:middle}
.badge.v{background:#EFEBFF;color:#5B3FD9}.badge.m{background:#FFE8DA;color:#B13D0A}
.small{font-size:9pt;color:#636D8C}
kbd{font-family:"JetBrains Mono",monospace;font-size:8pt;font-weight:700;background:#fff;border:1px solid #D9DEEC;border-bottom-width:2.5px;border-radius:1.5mm;padding:0 .35em}
.screen{display:grid;grid-template-columns:1.35fr 1fr;gap:3mm;border:1.5px solid #E4E8F4;border-radius:4mm;padding:3mm;background:#F7F8FC;break-inside:avoid;font-size:8.6pt}
.screen .z{border-radius:2.5mm;background:#fff;border:1.2px solid #E4E8F4;padding:2mm 2.5mm;position:relative}
.screen .z>i:first-child{position:absolute;top:-2mm;left:-2mm;width:5.5mm;height:5.5mm;border-radius:50%;background:#FF4F87;color:#fff;font-style:normal;font-weight:800;display:grid;place-items:center;font-size:8pt}
.screen .z b.zt{display:block;font-size:9pt}
.flow{display:flex;align-items:stretch;gap:2mm;margin:.6em 0;break-inside:avoid}
.flow div{flex:1;background:#fff;border:1.2px solid #E4E8F4;border-radius:2.5mm;padding:2mm;font-size:8.8pt;text-align:center}
.flow div b{display:block;color:#7C5CFF}
.flow span{align-self:center;color:#B4BBD0;font-weight:800}
`;
const page = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&family=Plus+Jakarta+Sans:wght@400;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap" rel="stylesheet">
<style>${STYLE}</style></head><body>${body}</body></html>`;

/* =====================================================================
   GUIDE 1 · How to use Code mode and how to code
   ===================================================================== */
const groups = {};
for (const [k, b] of Object.entries(CS.BUILTINS)) (groups[b.group] = groups[b.group] || []).push([k, b]);
const fnTable = g => `<table><tr><th style="width:38%">Function</th><th>What it gives / does</th></tr>${groups[g].map(([k, b]) => `<tr><td><code>${esc(b.sig)}</code>${b.motor ? ' <span class="badge m">motor</span>' : ''}</td><td>${esc(b.doc)}</td></tr>`).join('')}</table>`;

const guide = page('CognoScript · How to code your robot', `
<div class="cover">
  <div class="k">Cogno AI-Vision Mission · Student guide</div>
  <h1>Code your robot with <b>CognoScript</b></h1>
  <p class="lead">How to turn on Code mode, use every button, write rules that react to what the AI sees, test them safely and run them in the mission.</p>
  <div class="toc">
    <div><b>1</b>What Code mode is</div><div><b>2</b>The screen, part by part</div><div><b>3</b>Your first rule in 8 steps</div>
    <div><b>4</b>How your rules run</div><div><b>5</b>Writing code: the language</div><div><b>6</b>Every function + every block as code</div>
    <div><b>7</b>Test, Run and the mission</div><div><b>8</b>Errors and how to fix them</div><div><b>9</b>Saving, backups, converting</div>
    <div><b>10</b>Checklist before the mission</div>
  </div>
  <div class="foot"><span>CognoSpace · Experiential Learning</span><span>See also: “10 objects with functions” guide</span></div>
</div>

<section class="page"><h2><span class="no">1</span>What Code mode is</h2>
<p>On the <b>Conditions</b> page (Step 4) there are two ways to tell the robot what to do:</p>
<table><tr><th style="width:25%">Mode</th><th>How it works</th><th style="width:30%">Good for</th></tr>
<tr><td><b>Rule Builder</b></td><td>You pick blocks: <i>WHEN it sees… DO…</i></td><td>Getting started quickly</td></tr>
<tr><td><b>Code</b></td><td>You write short rules in <b>CognoScript</b>, a small language that looks like Python</td><td>Counting, remembering, timers, smarter decisions. Code mode can earn a <b>score bonus</b> (often ×1.5)</td></tr></table>
<p>Switch with the <b>Rule Builder | Code</b> buttons at the top right of the Conditions page. The mode that is on when the mission starts is the one the robot uses.</p>
<div class="box rule"><b class="t">The big idea</b>Your code is a list of <b>rule cards</b>. About <b>10 times every second</b> the app looks at the camera, then runs every rule from top to bottom. The highest rule that wants to move the motors gets to drive.</div>

<h2 style="margin-top:1em"><span class="no">2</span>The screen, part by part</h2>
<div class="screen">
  <div style="display:flex;flex-direction:column;gap:3mm">
    <div class="z"><i>A</i><b class="zt">Card name + Save</b>Click the name to rename a rule. <b>Templates…</b> adds ready-made example cards. <b>Save</b> (or <kbd>Ctrl</kbd>+<kbd>S</kbd>) keeps your changes.</div>
    <div class="z"><i>B</i><b class="zt">Check · Test · Run · Stop</b>Check finds mistakes. Test runs with motors OFF. Run arms the code for the mission. Stop stops everything. The pill shows the state: <i>Not running / TEST / ARMED / RUNNING / Paused by an error</i>.</div>
    <div class="z"><i>C</i><b class="zt">The editor</b>Type your code here. Colours help you read it. Red wavy lines = a mistake; hover them for the message. Green lines = lines that ran in the last tick while testing.</div>
    <div class="z"><i>D</i><b class="zt">Problems / Now</b>Under the editor: every problem in this card (click to jump to it) and, while testing, what the robot <b>would</b> do.</div>
    <div class="z"><i>E</i><b class="zt">Console · Last tick · Reference</b>Messages from <code>print()</code> and errors · which rule fired · all functions (click one to insert it).</div>
  </div>
  <div style="display:flex;flex-direction:column;gap:3mm">
    <div class="z"><i>F</i><b class="zt">Top rule wins</b>The note at the top of the list: card 1 has the highest priority, then card 2, and so on.</div>
    <div class="z"><i>G</i><b class="zt">Your rule cards</b>Number = priority (1 is the highest). <b>CODE</b> badge = a code rule, <b>RULE</b> = a Rule Builder condition. Switch = on/off. Pencil = edit, copy = duplicate, bin = delete. An orange dot = not saved yet. A red badge = an error: click it to jump to the line. Drag the ⋮⋮ handle to change the order.</div>
    <div class="z"><i>H</i><b class="zt">Default</b>Pinned at the bottom. Drives only when no rule above did, e.g. <code>forward()</code>.</div>
    <div class="z"><i>I</i><b class="zt">New code rule · Free-form · ⬇ ⬆</b>New card with a <code>when:</code>/<code>do:</code> template, a card for plain <code>if</code> code, export all rules to a .json file, import a .json file.</div>
    <div class="z"><i>J</i><b class="zt">Live colours while testing</b>Green = its condition is true now. Thick green outline = this rule is driving the robot now.</div>
  </div>
</div>
</section>

<section class="page"><h2><span class="no">3</span>Your first rule in 8 steps</h2>
<p>Goal: <b>stop for 2 seconds at a red signal</b>, otherwise drive forward. (Use your own object name: it must be one you photographed in Step 1.)</p>
<ol class="steps">
<li>Go to <b>Step 4 · Conditions</b> and click <b>Code</b> (top right).</li>
<li>Click <b>New code rule</b>. A card appears with a template.</li>
<li>Click the card name in the editor and type a name, e.g. <i>Red signal stop</i>.</li>
<li>Change the code to:${code(`when:
    see("Red signal") and confidence("Red signal") > 0.8
do:
    stop(2)`)}</li>
<li>Click the <b>Default</b> card (bottom of the list) and type <code>forward()</code>. Default drives when no rule does.</li>
<li>Click <b>Save</b> on each card (watch the orange dot disappear), then <b>Check</b>. The Console should say <i>all cards look good</i>.</li>
<li>Click <b>Test</b>. Show the red signal to the camera. The card turns green and the line <i>Would: stop for 2 s · by Red signal stop</i> appears. The motors stay off. Click <b>Stop test</b>.</li>
<li>Click <b>Run</b>. You go to the Mission page with your code <b>ARMED</b>. It drives when the mission starts (or switch on <b>Practise now</b> to try it). Press <kbd>Space</kbd> to stop at any time.</li>
</ol>
<div class="box tip"><b class="t">Autocomplete</b>Type <code>see("</code> and the editor lists <b>your own objects</b>. Type <code>fo</code> and it offers <code>forward()</code>. Press <kbd>Enter</kbd> to accept.</div>

<h2 style="margin-top:1em"><span class="no">4</span>How your rules run</h2>
<div class="flow"><div><b>1 · Look</b>The AI checks the camera</div><span>→</span><div><b>2 · Run all</b>Every rule that is on runs, top to bottom</div><span>→</span><div><b>3 · Pick</b>The highest rule that called a motor action wins</div><span>→</span><div><b>4 · Drive</b>The robot does it. Repeat ~10× a second</div></div>
<table><tr><th style="width:30%">Rule</th><th>What it means</th></tr>
<tr><td><b>Top rule wins</b></td><td>Card 1 beats card 2, card 2 beats card 3… Only rules that called a motor action (<code>forward</code>, <code>backward</code>, <code>turn_left</code>, <code>turn_right</code>, <code>stop</code>, <code>speed</code>) compete. Drag cards to change who wins.</td></tr>
<tr><td><b>Timed actions run in order (inside a card)</b></td><td><code>forward(40, 1)</code> then <code>turn_left()</code> drives 1 s, then turns. Among untimed ones (<code>forward()</code>, <code>stop()</code>) the last wins.</td></tr>
<tr><td><b>Every card still runs</b></td><td>Even below the winner, every card runs: its <code>print()</code>, <code>beep()</code> and <code>capture()</code> still happen.</td></tr>
<tr><td><b>Timed actions finish first</b></td><td><code>stop(2)</code>, <code>turn_left(90)</code>, <code>forward(50, 1)</code> keep the motors busy until done. New motor actions are ignored meanwhile; the other cards keep running.</td></tr>
<tr><td><b>Default</b></td><td>Drives only when no card called a motor action this tick.</td></tr>
<tr><td><b>Your keys win</b></td><td>While you hold a drive key, you drive. Let go and the code drives again. Not inside <code>auto_zone()</code> or <code>parking_mode()</code>: there the keyboard is OFF.</td></tr>
<tr><td><b>Autonomous zone</b></td><td>After the robot scans the <b>AUTO ZONE</b> QR card, the keyboard is locked and only your code drives, until <b>ZONE EXIT</b>. A banner shows on screen.</td></tr>
<tr><td><b>Emergency stop</b></td><td><kbd>Space</kbd> or the red <b>STOP</b> button stops the code and the motors at once.</td></tr>
<tr><td><b>Errors stop the robot</b></td><td>If a rule breaks while running, the robot stops, the card gets a red badge and the Console shows the line.</td></tr></table>
</section>

<section class="page"><h2><span class="no">5</span>Writing code: the language</h2>
<h3>Two ways to write a rule card</h3>
<div class="grid2"><div><p><b>when / do</b> (most rules)</p>${code(`when:
    seen_new("Stop sign")
do:
    stop(3)
    beep(1)`)}<p class="small"><code>when:</code> holds <b>one</b> condition (join more with <code>and</code> / <code>or</code>). <code>do:</code> holds the actions.</p></div>
<div><p><b>Free-form</b> (plain if / elif / else)</p>${code(`if see("School zone"):
    speed(30)
elif see("Speed limit 20"):
    speed(20)
else:
    pass`)}<p class="small">The card “drives” if any line in it calls a motor action.</p></div></div>
<p class="small"><b>Forgiving:</b> case does not matter (<code>If</code>, <code>FORWARD()</code>) · the end <code>:</code> is optional · <code>else if</code> = <code>elif</code> · <code>&amp;&amp; || !</code> = <code>and or not</code> · text compares ignore case.</p>
<h3>Indentation: 4 spaces</h3>
<p>Lines inside <code>do:</code>, <code>if</code>, <code>elif</code>, <code>else</code> and <code>repeat</code> must be moved right by <b>4 spaces</b> (press <kbd>Tab</kbd>). After a line ending in <code>:</code>, <kbd>Enter</kbd> indents for you.</p>
<h3>Cheat sheet</h3>
<table><tr><th style="width:32%">You want to…</th><th>Write</th></tr>
<tr><td>Count something</td><td><code>count("cone") == 3</code></td></tr>
<tr><td>Be inside a zone</td><td><code>between("School zone", "School zone end")</code></td></tr>
<tr><td>Recently / ever</td><td><code>last_seen("Hospital") &lt; 5</code> · <code>seen_ever("Speed limit 20")</code></td></tr>
<tr><td>Choose</td><td><code>if …:</code> · <code>elif …:</code> · <code>else:</code></td></tr>
<tr><td>Repeat a few times (max 20)</td><td><code>repeat 3:</code></td></tr>
<tr><td>Compare</td><td><code>==</code> equal · <code>!=</code> not equal · <code>&lt;</code> · <code>&gt;</code> · <code>&lt;=</code> · <code>&gt;=</code></td></tr>
<tr><td>Maths</td><td><code>+ - * / %</code> and brackets <code>( )</code></td></tr>
<tr><td>Join text</td><td><code>"Cones: " + count("cone")</code></td></tr>
<tr><td>Combine conditions</td><td><code>and</code> · <code>or</code> · <code>not</code></td></tr>
<tr><td>Write a note</td><td><code># anything after # is ignored</code></td></tr>
<tr><td>Do nothing</td><td><code>pass</code></td></tr></table>
<div class="box rule"><b class="t">No variables: functions remember for you</b>You never make or change variables. The app already remembers what the robot saw: <code>count()</code> how many times, <code>seen_ever()</code> if at all, <code>last_seen()</code> how long ago, <code>between()</code> if you are inside a zone, <code>elapsed()</code> a stopwatch.</div>
<p class="small"><b>Not allowed (on purpose):</b> variables, <code>while</code> loops, <code>for</code> loops, <code>def</code> functions and <code>import</code>. Your rules already repeat 10 times a second, so you never need a loop to “keep checking”. <code>"Red signal"</code>, <code>"red signal"</code> and <code>"red_signal"</code> are the same object.</p>
</section>

<section class="page"><h2><span class="no">6</span>Every built-in function</h2>
<h3>What the AI sees</h3>${fnTable('Perception')}
<div class="box rule"><b class="t">see() or seen_new()?</b><code>see("x")</code> is true <b>every tick</b> while x is in view: good for “stop <i>while</i> you see it”. <code>seen_new("x")</code> is true <b>only on the first tick</b>: good for counting, honking once, or turning once.</div>
<h3>Inputs</h3>${fnTable('Inputs')}
<h3>Maths helpers</h3>${fnTable('Maths')}
${['Stop', 'Move', 'Speed', 'Wait', 'Zones', 'Sound & screen', 'Mission'].map(g => `<h3>${esc(g)}</h3>${fnTable(g)}`).join('\n')}
</section>

<section class="page"><h2><span class="no">6b</span>Every Rule Builder block, as code</h2>
<p>Each block in the Rule Builder has a function with (almost) the same name. Put them under <code>do:</code>. Timed actions in one card run <b>one after another</b>, like the blocks in a Rule Builder condition.</p>
<table><tr><th style="width:26%">Block</th><th style="width:38%">Code</th><th>Notes</th></tr>
${[
 ['Stop until…', 'stop_until_gone("Red signal")', 'or stop_until("Green signal"): waits until it sees another object'],
 ['Stop and wait', 'stop(3)', 'seconds'],
 ['Go forward · Reverse', 'forward(50, 1) · backward(50, 1)', 'speed %, seconds'],
 ['Turn left · Turn right', 'turn_left(90) · turn_right(90)', 'degrees (uses your Q/E calibration)'],
 ['U-turn', 'u_turn()', '180°'],
 ['Curve left · Curve right', 'curve_left(60, 1) · curve_right(60, 1)', 'speed %, seconds'],
 ['Change lane', 'change_lane("left")', '"left" or "right", then speed and seconds if you like'],
 ['Go around it', 'go_around("right")', 'round an obstacle and back to the line'],
 ['Victory dance', 'victory_dance()', 'wiggle + honk'],
 ['Change speed', 'speed(40)', 'in a zone: the zone speed'],
 ['Speed up by · Slow down by', 'speed_up(10) · slow_down(10)', ''],
 ['Boost for a while', 'boost(90, 3)', 'speed %, seconds'],
 ['Slow down for a while', 'slow_for(40, 4)', 'caps your keys too'],
 ['Wait', 'wait(2)', 'keeps doing the move before it'],
 ['Repeat the actions above', 'repeat 3:', 'indent the actions under it'],
 ['Ignore it for a while', 'ignore_for(8)', 'this card rests for 8 s'],
 ['Auto drive zone', 'auto_zone(30)', '<b>keyboard OFF</b>, the robot drives itself'],
 ['Speed limit zone', 'speed_zone(30)', 'you drive, speed capped'],
 ['Parking mode', 'parking_mode(25, "backward")', '<b>keyboard OFF</b>, creeps; finish with parked()'],
 ['Parked!', 'parked()', 'stops, shows the parking time'],
 ['End the zone', 'end_zone()', 'keyboard ON again'],
 ['Honk · Say it', 'honk(2) · say("Stop!")', ''],
 ['Play a sound · Show on screen', 'play_sound("siren") · show("STOP")', 'chime, siren, alarm, win'],
 ['Take a photo · Mark a checkpoint', 'take_photo() · checkpoint()', 'during a mission'],
 ['Count it', 'count_it("Stop sign")', 'the number is count("Stop sign")'],
].map(([b, c, n]) => `<tr><td><b>${b}</b></td><td><code>${esc(c)}</code></td><td class="small">${n}</td></tr>`).join('')}</table>
<h3>Zones and the keyboard</h3>
<p><code>auto_zone()</code> and <code>parking_mode()</code> switch the keyboard <b>OFF</b>: a banner shows and only your code drives. <kbd>Space</kbd> still stops everything. How long the zone lasts:</p>
<div class="grid2"><div>${code(`# ON while it is true, OFF after
if between("School zone", "School zone end"):
    auto_zone(30)`, 'rule', 'z1')}</div><div>${code(`# ON from the sign until end_zone()
when:
    seen_new("Parking")
do:
    parking_mode(25, "backward")`, 'rule', 'z2')}</div></div>
<p class="small">In a plain <code>if</code> card: ON only while that line runs. In a <code>when:</code> card called once (with <code>seen_new</code>): stays ON until <code>end_zone()</code> or <code>parked()</code> (safety: 60 s). With seconds, e.g. <code>auto_zone(30, 8)</code>: ON for 8 s. Rules <b>inside</b> the zone are cards <b>above</b> the zone card: <code>when: between("School zone", "School zone end") and seen_new("Turn left")</code> <code>do: turn_left()</code>.</p>
${code(`when:
    seen_new("Turn left")
do:
    forward(40)
    wait(1)
    turn_left()
    say("Turning left")`, 'rule', 'seq1')}<p class="small">A sequence: drive 1 s, turn, then speak. The card holds the motors until the moves are done.</p>
</section>

<section class="page"><h2><span class="no">7</span>Test, Run and the mission</h2>
<table><tr><th style="width:18%">Button</th><th>What happens</th></tr>
<tr><td><b>Check</b></td><td>Reads every card for mistakes, without running anything. The Console shows a summary and jumps to the first problem.</td></tr>
<tr><td><b>Test</b></td><td>Runs your <b>saved</b> cards on the live camera with the <b>motors off</b>. You see what the robot <i>would</i> do, which card drives (thick green outline), and which lines ran (green in the editor).</td></tr>
<tr><td><b>Run</b></td><td>Arms your saved code and opens the Mission page. The code drives while the mission is on, or while <b>Practise now</b> is switched on.</td></tr>
<tr><td><b>Stop</b> / <kbd>Space</kbd></td><td>Stops the code and the motors. Press Run again to re-arm.</td></tr></table>
<h3>The tabs under the editor</h3>
<table><tr><th style="width:18%">Tab</th><th>Use it to</th></tr>
<tr><td><b>Console</b></td><td>Read <code>print()</code> messages, warnings and errors. Click a card name to jump to that line.</td></tr>
<tr><td><b>Last tick</b></td><td>See every card: <i>drives</i>, <i>wanted to drive but a higher rule wins</i>, <i>condition true</i> or <i>not true</i>, and the lines that ran.</td></tr>
<tr><td><b>Reference</b></td><td>Look up any function. Click it to insert it into your code.</td></tr></table>
<h3>On the Mission page</h3>
<p>The bar above the drive keys shows <b>CODE · forward at 50% · by Default</b>, <b>MANUAL · you drive</b> (while you hold a key), or <b>AUTONOMOUS ZONE</b> (keyboard locked). The red <b>STOP</b> button is always there.</p>
<div class="box warn"><b class="t">Test before you Run</b>Always Test with the camera first. A rule that turns forever or never stops is easy to spot when the motors are off.</div>

<h2 style="margin-top:1em"><span class="no">8</span>Errors and how to fix them</h2>
<table><tr><th style="width:46%">Message</th><th>Fix</th></tr>
<tr><td><code>"red_lite" is not one of your objects. Did you mean "red_light"?</code></td><td>Fix the spelling. Use autocomplete inside the quotes.</td></tr>
<tr><td><code>expected ':' after elif</code></td><td>Add <code>:</code> at the end of the <code>if</code> / <code>elif</code> / <code>else</code> / <code>repeat</code> line.</td></tr>
<tr><td><code>CognoScript has no variables</code></td><td>Use a function instead: <code>count("cone") == 3</code>, <code>between(…)</code>, <code>last_seen(…)</code>.</td></tr>
<tr><td><code>put the name in quotes: see("cone")</code></td><td>Object names always go in quotes.</td></tr>
<tr><td><code>this line is indented differently…</code></td><td>Use exactly 4 spaces per level. Line it up with the lines of its block.</td></tr>
<tr><td><code>if needs something to do</code> · <code>the lines under if must start with 4 spaces</code></td><td>Write an action on the next line, moved right by 4 spaces (press <kbd>Enter</kbd> after the <code>if</code> line: the editor adds them).</td></tr>
<tr><td><code>count() needs a name in quotes</code></td><td>Write <code>count("cone")</code>, not <code>count(70)</code>. To stop for 7 seconds write <code>stop(7)</code>.</td></tr>
<tr><td><code>write forward() with brackets</code></td><td>Every function needs <code>( )</code>, even with nothing inside.</td></tr>
<tr><td><code>stop() is an action. Put it under do:</code></td><td><code>when:</code> only holds a condition (true/false). Actions go under <code>do:</code>.</td></tr>
<tr><td><code>cannot divide by zero</code> (while running)</td><td>Check the number before dividing: <code>if count("cone") &gt; 0:</code></td></tr>
<tr><td><code>too much work in one tick</code></td><td>Your <code>repeat</code> blocks are too big. Use fewer or smaller repeats.</td></tr>
<tr><td><code>sensor("front") has no reading</code> (warning)</td><td>Add the ultrasonic block in Step 2 · Code, upload it, and connect the robot.</td></tr></table>
<p>Wrong:</p>${bad(`if see("Red signal")
    stop(count(70))`).replace('class="code"', 'class="code bad"')}<p>Right:</p>${code(`if see("Red signal"):
    stop(7)`)}
</section>

<section class="page"><h2><span class="no">9</span>Saving, backups and converting</h2>
<ul>
<li><b>Save</b> every card you change (orange dot = unsaved). Test and Run always use the <b>saved</b> version. If you leave the page with unsaved cards, the app asks first.</li>
<li><b>Export</b> (⬇ under the list) downloads all your rules, code cards and Rule Builder conditions, as one <code>.json</code> file. <b>Import</b> (⬆) loads one back. Export before big changes!</li>
<li><b>Convert my rules</b> (or the <code>&lt;/&gt;</code> button on a RULE card) turns a Rule Builder condition into a code card next to it, and switches the original off. It is a great way to learn: build a condition with blocks, then see how it looks as code.</li>
<li><b>Templates…</b> adds example cards: <i>Traffic rules</i>, <i>Counter example</i>, <i>Timers example</i>. Change the object names to your own.</li>
</ul>
<h3>Three complete examples</h3>
<div class="grid2"><div class="card"><div class="hd"><b>A · Count cones, turn at the 3rd</b></div><p class="small">Default: <code>forward()</code></p>${code(`when:
    seen_new("cone") and count("cone") == 3
do:
    beep(2)
    turn_left(90)`, 'rule', 'cones1')}</div>
<div class="card"><div class="hd"><b>B · Keep a safe distance</b></div><p class="small">Default: <code>forward(50)</code></p>${code(`when:
    sensor("front") < 15
do:
    backward(40, 0.5)`, 'rule', 'us')}<div class="hd" style="margin-top:3mm"><b>C · Honk every 10 seconds</b></div><p class="small"><code>elapsed("lap")</code> counts from the start until you reset it.</p>${code(`when:
    elapsed("lap") > 10
do:
    beep(1)
    reset_timer("lap")`, 'rule', 'lap')}</div></div>

<h2 style="margin-top:1em"><span class="no">10</span>Checklist before the mission</h2>
<table><tr><th style="width:8%">✓</th><th>Check</th></tr>
<tr><td>☐</td><td>All object names in your code are objects you trained (no red lines).</td></tr>
<tr><td>☐</td><td>Every card is saved (no orange dots) and <b>Check</b> says all good.</td></tr>
<tr><td>☐</td><td>The <b>Default</b> card says what to do when nothing is seen.</td></tr>
<tr><td>☐</td><td>Cards are in the right order: the most important (stop!) at the top.</td></tr>
<tr><td>☐</td><td>You tested with the camera (<b>Test</b>) and the robot did what you expected.</td></tr>
<tr><td>☐</td><td>Turns are calibrated in Step 3 (<code>turn_left(90)</code> uses your Q/E turn time).</td></tr>
<tr><td>☐</td><td>You exported a backup <code>.json</code>, then pressed <b>Run</b> and the Mission bar says <b>CODE ARMED</b>. You know <kbd>Space</kbd> = STOP.</td></tr></table>
</section>`);

/* =====================================================================
   GUIDE 2 · A 10-object mission, coded with functions only (no variables)
   ===================================================================== */
const CARDS = [
  {o:'Red signal', why:'Stop <b>while</b> the red signal is in view. Top card: safety first. A message on each new signal.', src:`when:
    see("Red signal")
do:
    stop()
    if seen_new("Red signal"):
        print("Red signals so far: " + count("Red signal"))`},
  {o:'Stop sign', why:'Stop for 3 seconds once per sign (<code>seen_new</code> is true only on the first tick).', src:`when:
    seen_new("Stop sign")
do:
    stop(3)
    print("Stop signs obeyed: " + count("Stop sign"))`},
  {o:'Parking', why:'Stop at the parking board. Take the photo only the <b>first</b> time: <code>count() == 1</code> means “first one”.', src:`when:
    see("Parking")
do:
    stop()
    if seen_new("Parking") and count("Parking") == 1:
        capture()
        print("Parked at " + timer() + " s")`},
  {o:'Turn left', why:'Turn once per arrow board. A timed action: it finishes before anything else drives.', src:`when:
    seen_new("Turn left")
do:
    turn_left(90)`},
  {o:'Turn right', why:'The same for right arrows.', src:`when:
    seen_new("Turn right")
do:
    turn_right(90)`},
  {o:'Green signal', why:'No motor action, so it never blocks a driving card. It stays quiet within 5 s of the hospital.', src:`when:
    seen_new("Green signal")
do:
    if last_seen("Hospital") > 5:
        beep(1)
    print("Green: go!")`},
  {o:'School zone', why:'<code>between()</code> is true from the <b>School zone</b> board until the <b>School zone end</b> board.', src:`if between("School zone", "School zone end"):
    forward(30)`},
  {o:'School zone end', why:'Only a message. Card 7 already stops being true when this board is seen.', src:`when:
    seen_new("School zone end")
do:
    print("School zone over")`},
  {o:'Hospital', why:'Drive slowly for 5 seconds after the hospital board was last seen.', src:`when:
    last_seen("Hospital") < 5
do:
    forward(20)`},
  {o:'Speed limit 20', why:'<code>seen_ever()</code> stays true for the rest of the mission once the board was seen.', src:`when:
    seen_ever("Speed limit 20")
do:
    forward(20)`},
];
const DEF10 = `# Default: drives when no card above did
forward(50)`;
const MOTOR = /\b(stop|forward|backward|turn_left|turn_right|speed)\(/;

const vguide = page('CognoScript · A 10-object mission with functions', `
<div class="cover">
  <div class="k">Cogno AI-Vision Mission · Student guide 2</div>
  <h1>A <b>10-object</b> mission, coded with functions</h1>
  <p class="lead">No variables needed. The app already remembers what your robot has seen: you just ask it with functions, and decide with <b>if / elif / else</b>, <b>and / or / not</b> and <b>repeat</b>.</p>
  <div class="toc">
    <div><b>1</b>Asking instead of remembering</div><div><b>2</b>Deciding: if, and, or, not</div><div><b>3</b>Repeating: repeat N</div>
    <div><b>4</b>Six useful patterns</div><div><b>5</b>The 10-object mission</div><div><b>6</b>Card order and why</div>
    <div><b>7</b>What happens on a run</div><div><b>8</b>Common mistakes</div>
  </div>
  <div class="foot"><span>CognoSpace · Experiential Learning</span><span>Objects used: ${OBJ.length} · every example is checked by the app's checker</span></div>
</div>

<section class="page"><h2><span class="no">1</span>Asking instead of remembering</h2>
<p>Your rules run about 10 times a second. You never need to store anything yourself: the app keeps track of every object for the whole mission. You <b>ask</b> it with these functions:</p>
<table><tr><th style="width:36%">You want to know…</th><th style="width:36%">Ask</th><th>Gives</th></tr>
<tr><td>Is it in view right now?</td><td><code>see("Red signal")</code></td><td>true / false</td></tr>
<tr><td>Did it <b>just</b> appear?</td><td><code>seen_new("Stop sign")</code></td><td>true on the first tick only</td></tr>
<tr><td>How many times has it appeared?</td><td><code>count("Turn left")</code></td><td>a number: 0, 1, 2…</td></tr>
<tr><td>Have I <b>ever</b> seen it?</td><td><code>seen_ever("Speed limit 20")</code></td><td>true / false</td></tr>
<tr><td>How long ago did I last see it?</td><td><code>last_seen("Hospital")</code></td><td>seconds (9999 if never)</td></tr>
<tr><td>Am I inside a zone?</td><td><code>between("School zone", "School zone end")</code></td><td>true after the first, until the second</td></tr>
<tr><td>How long since the start?</td><td><code>timer()</code></td><td>seconds</td></tr>
<tr><td>A stopwatch</td><td><code>elapsed("lap")</code> · <code>reset_timer("lap")</code></td><td>seconds since the reset</td></tr>
<tr><td>A distance sensor</td><td><code>sensor("front")</code></td><td>cm</td></tr></table>
<p class="small"><b>Names in quotes:</b> <code>see("Parking")</code>. Upper/lower case, <code>_</code> or spaces do not matter.</p>

<h2 style="margin-top:1em"><span class="no">2</span>Deciding: if, and, or, not</h2>
<div class="grid2"><div>${code(`if see("Red signal"):
    stop()
elif see("School zone"):
    forward(30)
else:
    forward(50)`, 'rule', 'dec1')}<p class="small">The first true branch runs; <code>else</code> runs if none were true.</p></div>
<div>${code(`if see("Stop sign") and confidence("Stop sign") > 0.8:
    stop(3)
if see("Turn left") or see("Turn right"):
    beep(1)
if not seen_ever("Parking"):
    forward(40)`, 'rule', 'dec2')}<p class="small"><code>and</code>: both true · <code>or</code>: at least one · <code>not</code>: the opposite.</p></div></div>
<p class="small">Compare with <code>==</code> <code>!=</code> <code>&lt;</code> <code>&gt;</code> <code>&lt;=</code> <code>&gt;=</code>. Use brackets to group: <code>(see("A") or see("B")) and timer() &gt; 10</code>.</p>

<h2 style="margin-top:1em"><span class="no">3</span>Repeating: repeat N</h2>
<p>Every card already runs again and again, so you never need a loop to “keep checking”. Use <code>repeat N:</code> (up to 20) to do something a few times in a row:</p>
${code(`if seen_new("Green signal"):
    repeat 3:
        beep(1)`, 'rule', 'rep')}
</section>

<section class="page"><h2><span class="no">4</span>Six useful patterns</h2>
<div class="grid2">
<div class="card"><div class="hd"><span class="num">1</span><b>Do it on the Nth time</b></div><p class="small">Act only on the 3rd stop sign.</p>${code(`when:
    seen_new("Stop sign") and count("Stop sign") == 3
do:
    turn_right(90)`, 'rule', 'p1')}</div>
<div class="card"><div class="hd"><span class="num">2</span><b>Do it once</b></div><p class="small">A photo the first time only.</p>${code(`when:
    seen_new("Parking") and count("Parking") == 1
do:
    capture()`, 'rule', 'p2')}</div>
<div class="card"><div class="hd"><span class="num">3</span><b>Zone</b></div><p class="small">Slow from one board until another.</p>${code(`if between("School zone", "School zone end"):
    forward(30)`, 'rule', 'p3')}</div>
<div class="card"><div class="hd"><span class="num">4</span><b>For a while after</b></div><p class="small">Slow for 5 s after the hospital.</p>${code(`if last_seen("Hospital") < 5:
    forward(20)`, 'rule', 'p4')}</div>
<div class="card"><div class="hd"><span class="num">5</span><b>From now on</b></div><p class="small">After the board, keep the new speed.</p>${code(`if seen_ever("Speed limit 20"):
    forward(20)`, 'rule', 'p5')}</div>
<div class="card"><div class="hd"><span class="num">6</span><b>Every N seconds</b></div><p class="small">A honk every 10 s.</p>${code(`when:
    elapsed("honk") > 10
do:
    beep(1)
    reset_timer("honk")`, 'rule', 'p6')}</div>
</div>
</section>

<section class="page"><h2><span class="no">5</span>The 10-object mission</h2>
<p>Train these <b>10 objects</b> in Step 1 (use your own names if different: the editor tells you if a name doesn't match):</p>
<table><tr>${OBJ.slice(0, 5).map(o => `<td><b>${o}</b></td>`).join('')}</tr><tr>${OBJ.slice(5).map(o => `<td><b>${o}</b></td>`).join('')}</tr></table>
<h3>Default card (pinned at the bottom)</h3>
${code(DEF10, 'default', 'default10')}
<h3>One card per object (in this order)</h3>
<div class="grid2">${CARDS.map((c, i) => `<div class="card"><div class="hd"><span class="num">${i + 1}</span><b>${c.o}</b></div><p class="small">${c.why}</p>${code(c.src, 'rule', c.o)}</div>`).join('')}</div>
</section>

<section class="page"><h2><span class="no">6</span>Card order and why</h2>
<p><b>Top rule wins</b>, so the order is a decision. Put safety first, then actions that must finish (turns), then the slow-down rules, from the most to the least important.</p>
<table><tr><th style="width:6%">#</th><th style="width:20%">Card</th><th style="width:20%">Motor action?</th><th>Why here</th></tr>
${CARDS.map((c, i) => { const m = MOTOR.exec(c.src); return `<tr><td>${i + 1}</td><td><b>${c.o}</b></td><td>${m ? `<code>${m[1]}()</code>` : '<span class="small">none</span>'}</td><td>${['Safety: nothing may drive through a red signal', 'Safety: a full stop before anything else', 'Stop at the finish of the parking task', 'Must win over the speed cards to finish the turn', 'Same as Turn left', 'Only a beep and a message: never blocks a driving card', '30% in the school zone beats the other speeds', 'Only a message', 'Slow near the hospital', 'The new speed limit for the rest of the mission'][i]}</td></tr>`; }).join('')}
<tr><td>↓</td><td><b>Default</b></td><td><code>forward()</code></td><td>Drives at 50% when no card above wanted to</td></tr></table>
<div class="box tip"><b class="t">Try it</b>Drag <b>Turn left</b> above <b>Red signal</b>, Test, and show both boards: now the turn wins. That is why order matters.</div>

<h2 style="margin-top:1em"><span class="no">7</span>What happens on a run</h2>
<table><tr><th style="width:24%">Camera sees</th><th>Card that drives</th><th>Console</th></tr>
<tr><td>nothing</td><td>Default → <code>forward(50)</code></td><td>-</td></tr>
<tr><td>School zone</td><td>Card 7 → <code>forward(30)</code></td><td>-</td></tr>
<tr><td>Red signal</td><td>Card 1 → <code>stop()</code> while it is seen</td><td>Red signals so far: 1</td></tr>
<tr><td>(red gone)</td><td>Card 7 → <code>forward(30)</code>, still in the zone</td><td>-</td></tr>
<tr><td>School zone end</td><td>Default → <code>forward(50)</code></td><td>School zone over</td></tr>
<tr><td>Speed limit 20</td><td>Card 10 → <code>forward(20)</code> from now on</td><td>-</td></tr>
<tr><td>Turn left</td><td>Card 4 → <code>turn_left(90)</code> (timed)</td><td>-</td></tr>
<tr><td>Hospital</td><td>Card 9 → <code>forward(20)</code></td><td>-</td></tr>
<tr><td>Green signal</td><td>Card 9 still drives (no beep: hospital &lt; 5 s ago)</td><td>Green: go!</td></tr>
<tr><td>Parking</td><td>Card 3 → <code>stop()</code> + photo once</td><td>Parked at … s</td></tr></table>

<h2 style="margin-top:1em"><span class="no">8</span>Common mistakes</h2>
<table><tr><th style="width:42%">Wrong</th><th>Right / why</th></tr>
<tr><td><code>cones = 0</code> · <code>cones += 1</code></td><td>There are no variables. Ask instead: <code>count("cone")</code>.</td></tr>
<tr><td><code>see(cone)</code></td><td><code>see("cone")</code>: names go in quotes.</td></tr>
<tr><td><code>forward</code></td><td><code>forward()</code>: every function needs brackets.</td></tr>
<tr><td>Doing something once with <code>see()</code></td><td><code>see()</code> is true every tick. Use <code>seen_new()</code> for “once per appearance”, and <code>count() == 1</code> for “only the first time ever”.</td></tr>
<tr><td><code>stop(count("Red signal"))</code></td><td><code>stop()</code> takes seconds. Stop while seen: <code>stop()</code>. For 3 s: <code>stop(3)</code>.</td></tr>
<tr><td><code>"Cones: " count("cone")</code></td><td>Join with <code>+</code>: <code>"Cones: " + count("cone")</code>.</td></tr></table>
</section>`);

/* =====================================================================
   GUIDE 3 · CognoScript for kids (orange · black · white, CognoSpace logo)
   ===================================================================== */
const LOGO = (fs.readFileSync(path.join(__dirname, '..', 'js', 'logo.js'), 'utf8').match(/"(data:image\/[^"]+)"/) || [])[1] || '';
const FOOT = 'CognoQuest 3.0 · Designed and developed by CognoSpace';
const KSTYLE = `
@page{size:A4;margin:15mm 13mm 18mm;
  @bottom-left{content:"${FOOT}";font-family:"Nunito",sans-serif;font-size:8.5pt;font-weight:700;color:#1D1C26}
  @bottom-right{content:"Page " counter(page);font-family:"Nunito",sans-serif;font-size:8.5pt;font-weight:800;color:#E5620C}}
*{box-sizing:border-box}
body{font-family:"Nunito","Segoe UI",sans-serif;color:#1D1C26;font-size:11.2pt;line-height:1.5;margin:0}
h1,h2,h3{font-family:"Baloo 2","Nunito",sans-serif;line-height:1.1;margin:0;letter-spacing:-.01em}
h2{font-size:20pt;margin:0 0 .35em;display:flex;align-items:center;gap:.4em}
h2 .no{display:inline-grid;place-items:center;width:1.5em;height:1.5em;border-radius:50%;background:#F7941D;color:#fff;font-size:.78em}
h3{font-size:13.5pt;margin:.8em 0 .3em;color:#E5620C}
p{margin:.35em 0}
b{font-weight:800}
.page{break-before:page}
.ph{display:flex;align-items:center;justify-content:space-between;border-bottom:3px solid #1D1C26;padding-bottom:2.5mm;margin-bottom:5mm}
.ph img{height:9mm}
.ph span{font-family:"Baloo 2",sans-serif;font-weight:800;font-size:10pt;color:#fff;background:#1D1C26;border-radius:99px;padding:.15em .9em}
.cover{height:258mm;display:flex;flex-direction:column;background:#1D1C26;color:#fff;border-radius:7mm;padding:12mm 12mm 10mm;position:relative;overflow:hidden}
.cover .logo{background:#fff;border-radius:4mm;padding:3.5mm 5mm;align-self:flex-start}
.cover .logo img{height:13mm;display:block}
.cover .sun{position:absolute;right:-40mm;top:40mm;width:150mm;height:150mm;border-radius:50%;background:radial-gradient(circle,#F7941D 0 38%,rgba(247,148,29,.35) 39% 55%,rgba(247,148,29,.12) 56% 70%,transparent 71%)}
.cover .bot{position:absolute;right:22mm;top:82mm;font-size:62pt}
.cover h1{font-size:44pt;margin-top:auto;position:relative}
.cover h1 b{color:#F7941D}
.cover .lead{font-size:14pt;color:#E9E4DF;max-width:125mm;margin:.4em 0 1.2em;position:relative}
.cover .chips{display:flex;flex-wrap:wrap;gap:2.5mm;position:relative}
.cover .chips span{background:#fff;color:#1D1C26;font-weight:800;border-radius:99px;padding:.3em .9em;font-size:10pt}
.cover .chips span:nth-child(odd){background:#F7941D;color:#fff}
.cover .cfoot{margin-top:9mm;border-top:1px solid rgba(255,255,255,.2);padding-top:3mm;font-size:9.5pt;color:#C9C3BD;display:flex;justify-content:space-between;position:relative}
.cover .cfoot b{color:#F7941D}
pre.code{font-family:"JetBrains Mono",Consolas,monospace;font-size:10pt;line-height:1.6;background:#1D1C26;color:#fff;border-radius:3.5mm;padding:3mm 4mm;margin:.45em 0 .7em;white-space:pre-wrap;break-inside:avoid;border-left:5px solid #F7941D}
pre.code .ln{display:inline-block;width:1.7em;color:#6E6873;user-select:none}
pre.code.bad{border-left-color:#F0434F}
.k{color:#FFB156;font-weight:700}.a{color:#FFD36E}.n{color:#FFD36E}.s{color:#8EE6B4}.c{color:#A39BA0;font-style:italic}.m{color:#FF8A3D;font-weight:700}.f{color:#fff;font-weight:700}.v{color:#fff}
code{font-family:"JetBrains Mono",Consolas,monospace;font-size:.88em;background:#FFF1E3;color:#C94A06;padding:.05em .35em;border-radius:1.2mm;font-weight:700}
table{width:100%;border-collapse:collapse;margin:.4em 0 .8em;font-size:10.4pt}
th{text-align:left;background:#1D1C26;color:#fff;font-weight:800;padding:2mm 2.6mm}
td{padding:1.8mm 2.6mm;border-bottom:1.2px solid #F3E3D2;vertical-align:top}
tr{break-inside:avoid}
tr:nth-child(even) td{background:#FFF8F1}
.box{border-radius:3.5mm;padding:3mm 4mm;margin:.6em 0;break-inside:avoid;border:2px solid #1D1C26;background:#fff}
.box.o{background:#FFF1E3;border-color:#F7941D}
.box.k{background:#1D1C26;color:#fff;border-color:#1D1C26}
.box.k b{color:#F7941D}
.box b.t{display:block;font-family:"Baloo 2",sans-serif;font-size:13pt;margin-bottom:.1em}
.grid2{display:grid;grid-template-columns:1fr 1fr;gap:4mm}
.grid3{display:grid;grid-template-columns:1fr 1fr 1fr;gap:3mm}
.card{border:2px solid #F3E3D2;border-radius:4mm;padding:3mm 3.5mm;break-inside:avoid;margin:.5em 0;background:#fff}
.card .hd{display:flex;align-items:center;gap:.5em;margin-bottom:.25em}
.card .hd .e{font-size:16pt}
.card .hd b{font-family:"Baloo 2",sans-serif;font-size:13pt}
.lbl{display:inline-block;font-size:8pt;font-weight:900;letter-spacing:.08em;text-transform:uppercase;padding:.1em .55em;border-radius:1.2mm;background:#1D1C26;color:#fff;margin-right:.3em}
.lbl.o{background:#F7941D}
.anat{display:grid;grid-template-columns:1.1fr 1fr;gap:4mm;align-items:center;break-inside:avoid}
.anat ol{margin:0;padding-left:1.2em}.anat li{margin:.25em 0}
.say{font-family:"Baloo 2",sans-serif;font-size:14pt;background:#fff;border:2.5px dashed #F7941D;border-radius:4mm;padding:2.5mm 4mm;text-align:center;margin:.5em 0;break-inside:avoid}
.say b{color:#E5620C}
.blank{display:inline-block;min-width:34mm;border-bottom:2px solid #1D1C26;height:1.1em;vertical-align:bottom}
.write{border:2px dashed #A39BA0;border-radius:3mm;height:21mm;margin:.4em 0 .8em;position:relative}
.write::before{content:"Write your code here";position:absolute;left:3mm;top:1.5mm;font-size:8pt;color:#A39BA0;font-weight:700}
.small{font-size:9.4pt;color:#6E6873}
.ans{font-size:9.6pt}
`;
const kpage = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Baloo+2:wght@600;700;800&family=Nunito:wght@400;600;700;800;900&family=JetBrains+Mono:wght@500;700&display=swap" rel="stylesheet">
<style>${KSTYLE}</style></head><body>${body}</body></html>`;
const ph = t => `<div class="ph"><img src="${LOGO}" alt="CognoSpace"><span>${esc(t)}</span></div>`;
const fnRows = list => `<table><tr><th style="width:36%">Write this</th><th>What it means</th></tr>${list.map(([c, d]) => `<tr><td><code>${esc(c)}</code></td><td>${d}</td></tr>`).join('')}</table>`;

const STORIES = [
  ['🚦', 'The traffic light', 'A red light means STOP. The robot must wait while the red light is there.', 'WHEN I see the red signal, DO stop.', `when:
    see("Red signal")
do:
    stop()`],
  ['🛑', 'The stop sign', 'At a stop sign you stop for 3 seconds, then go. Only once per sign!', 'WHEN a NEW stop sign appears, DO stop for 3 seconds.', `when:
    seen_new("Stop sign")
do:
    stop(3)
    say("Stopping at the sign")`],
  ['🏫', 'The school zone', 'Children are crossing. Drive slowly from the "School zone" board until the "School zone end" board.', 'IF I am between the two boards, drive at speed 30.', `if between("School zone", "School zone end"):
    forward(30)`],
  ['🔶', 'Count the cones', 'The road has cones. At the 3rd cone, beep twice and turn left.', 'WHEN a new cone appears AND it is cone number 3, DO beep and turn.', `when:
    seen_new("cone") and count("cone") == 3
do:
    beep(2)
    turn_left(90)`],
  ['🏥', 'Quiet near the hospital', 'Near a hospital, be slow and quiet for 5 seconds after you pass the board.', 'WHEN the hospital was seen less than 5 seconds ago, DO drive slowly.', `when:
    last_seen("Hospital") < 5
do:
    forward(20)`],
  ['🅿️', 'Park and smile', 'At the parking board, stop and take ONE photo, the first time only.', 'WHEN I see parking for the first time ever, DO stop and take a photo.', `when:
    seen_new("Parking") and count("Parking") == 1
do:
    stop(2)
    take_photo()
    play_sound("win")`],
];

const kids = kpage('CognoScript for Kids · CognoQuest 3.0', `
<div class="cover">
  <div class="logo"><img src="${LOGO}" alt="CognoSpace"></div>
  <div class="sun"></div><div class="bot">🤖</div>
  <h1>Talk to your robot with <b>CognoScript</b></h1>
  <p class="lead">A fun guide for young coders. Learn how a rule works, what every word means, and write your own lines to make your robot stop, turn, honk and park!</p>
  <div class="chips"><span>1 · How a rule looks</span><span>2 · The golden rules</span><span>3 · Robot's eyes</span><span>4 · Robot's moves</span><span>5 · Sounds &amp; fun</span><span>6 · Thinking words</span><span>7 · Story missions</span><span>8 · Your turn!</span><span>9 · Fix the bug</span><span>10 · Cheat card</span></div>
  <div class="cfoot"><span><b>CognoQuest 3.0</b> · Rule builder → Code</span><span>Designed and developed by <b>CognoSpace</b></span></div>
</div>

<section class="page">${ph('1 · How a rule looks')}
<h2><span class="no">1</span>Your robot follows rules</h2>
<p>Your robot has a camera and a smart AI brain. The AI tells the robot what it sees: a red light, a stop sign, a cone… But the robot does not know what to <b>do</b>. <b>You</b> tell it, by writing <b>rules</b>.</p>
<div class="say">A rule is like a sentence: <b>WHEN</b> something happens, <b>DO</b> something.</div>
<div class="anat"><div>${code(`when:
    see("Red signal")
do:
    stop()`, 'rule', 'k-anat')}</div>
<ol><li><code>when:</code> starts the question. What should the robot look for?</li>
<li><code>see("Red signal")</code> is the question: “Do I see a red signal?” The answer is <b>true</b> (yes) or <b>false</b> (no).</li>
<li><code>do:</code> starts the actions.</li>
<li><code>stop()</code> is the action. The robot does it only when the answer is yes.</li></ol></div>
<div class="box k"><b class="t">10 times every second!</b>Your robot looks at the camera and reads <b>all</b> your rules, from the top to the bottom, about <b>10 times every second</b>. So you never need to say “keep checking”: it already does!</div>
<h3>Who wins? The top rule!</h3>
<p>If two rules both want to move the robot, the rule <b>higher up</b> in the list wins. Put the most important rule (like stopping at a red light) at the <b>top</b>. The <b>Default</b> card at the bottom says what to do when no rule is busy, for example <code>forward()</code>.</p>
<div class="box o"><b class="t">Where do I write code?</b>Go to <b>Step 4 · Rule builder</b> and press <b>Code</b> at the top right. Press <b>New code rule</b>, type your rule, press <b>Save</b>, then <b>Test</b>. Test keeps the motors off, so it is safe to try anything!</div>
</section>

<section class="page">${ph('2 · The golden rules')}
<h2><span class="no">2</span>The 6 golden rules of writing a line</h2>
<p>Computers are very fussy readers. Follow these 6 rules and your code will always work.</p>
<table><tr><th style="width:28%">Golden rule</th><th style="width:36%">✅ Right</th><th>❌ Wrong</th></tr>
<tr><td><b>1 · Names go in "quotes"</b></td><td><code>see("Stop sign")</code></td><td><code>see(Stop sign)</code></td></tr>
<tr><td><b>2 · Every action has ( )</b></td><td><code>forward()</code></td><td><code>forward</code></td></tr>
<tr><td><b>3 · Numbers go inside ( )</b></td><td><code>stop(3)</code> = stop 3 seconds</td><td><code>stop 3</code></td></tr>
<tr><td><b>4 · A colon : ends when / do / if</b></td><td><code>if see("cone"):</code></td><td><code>if see("cone")</code></td></tr>
<tr><td><b>5 · Move inside lines right by 4 spaces</b></td><td>Press <b>Tab</b> once</td><td>Lines starting at the edge</td></tr>
<tr><td><b>6 · One action per line</b></td><td>two lines: <code>beep(1)</code> then <code>stop(2)</code></td><td><code>beep(1) stop(2)</code></td></tr></table>
<div class="grid2"><div><p><b>✅ This works</b></p>${code(`when:
    see("Red signal")
do:
    beep(1)
    stop(2)`, 'rule', 'k-gold')}</div>
<div><p><b>❌ Can you find 3 mistakes?</b></p>${bad(`when
    see(Red signal)
do:
stop`).replace('class="code"', 'class="code bad"')}<p class="small">Answer: no <code>:</code> after when · no quotes · <code>stop</code> has no <code>( )</code> and no 4 spaces.</p></div></div>
<div class="box o"><b class="t">Good news</b>Big or small letters do not matter: <code>Forward()</code> works too. And <code>"Stop sign"</code>, <code>"stop sign"</code> and <code>"stop_sign"</code> are the same object. The editor also helps: type <code>see("</code> and it shows your objects!</div>
<div class="box"><b class="t"># Notes for humans</b>Anything after a <code>#</code> is a note. The robot skips it. Use notes to explain your idea: <code># stop at every red light</code></div>
</section>

<section class="page">${ph("3 · The robot's eyes")}
<h2><span class="no">3</span>The robot's eyes: asking questions</h2>
<p>These words <b>ask</b> the robot about what the camera saw. You put them after <code>when:</code> or <code>if</code>. Use the names of objects <b>you</b> trained in Step 1.</p>
${fnRows([
  ['see("cone")', 'Do I see a cone <b>right now</b>? Yes the whole time it is there.'],
  ['seen_new("cone")', 'Did a cone <b>just appear</b>? Yes only for one moment. Great for doing something <b>once</b>.'],
  ['count("cone")', 'How many cones have I seen so far? 0, 1, 2, 3…'],
  ['seen_ever("cone")', 'Have I <b>ever</b> seen a cone in this mission? Once yes, always yes.'],
  ['last_seen("cone")', 'How many <b>seconds ago</b> did I last see a cone?'],
  ['between("School zone", "School zone end")', 'Am I <b>inside</b> a zone? Yes after the first board, until the second one.'],
  ['confidence("cone")', 'How <b>sure</b> is the AI? From 0 (not sure) to 1 (very sure).'],
  ['timer()', 'How many seconds since the mission started?'],
  ['sensor("front")', 'How far is the wall in front? (in cm, if your robot has a distance sensor)'],
])}
<div class="box k"><b class="t">see() or seen_new()?</b>Think of a doorbell. <b>see()</b> is like <i>holding</i> the button: it rings the whole time. <b>seen_new()</b> is like <i>one press</i>: ding, once! Use <b>see()</b> to stop <i>while</i> something is there. Use <b>seen_new()</b> to honk or turn <i>once</i>.</div>
</section>

<section class="page">${ph("4 · The robot's moves")}
<h2><span class="no">4</span>The robot's moves: actions</h2>
<p>Actions go under <code>do:</code> (or under an <code>if</code>). Numbers inside the brackets are a <b>speed</b> (15 to 100 %), <b>seconds</b> or <b>degrees</b>.</p>
${fnRows([
  ['forward()', 'Drive forward at your normal speed.'],
  ['forward(40, 2)', 'Drive forward at speed <b>40</b> for <b>2 seconds</b>.'],
  ['backward(30, 1)', 'Reverse at speed 30 for 1 second.'],
  ['turn_left(90)', 'Spin left by 90 degrees (a quarter turn). <code>turn_right(90)</code> spins right.'],
  ['u_turn()', 'Spin all the way round to face the other way.'],
  ['stop()', 'Stop the motors (while the rule is true).'],
  ['stop(3)', 'Stop and wait <b>3 seconds</b>.'],
  ['stop_until("Green signal")', 'Wait until the AI sees the green signal.'],
  ['speed(50)', 'Change your normal driving speed to 50 %.'],
  ['wait(1)', 'Keep doing the last move for 1 more second.'],
  ['victory_dance()', 'Wiggle and honk. For the finish line! 🏁'],
])}
<div class="grid3">
<div class="card"><div class="hd"><span class="e">↩️</span><b>Turn 90</b></div><p class="small">90° = a quarter turn, like turning a corner.</p></div>
<div class="card"><div class="hd"><span class="e">🔄</span><b>Turn 180</b></div><p class="small">180° = a half turn. Same as <code>u_turn()</code>.</p></div>
<div class="card"><div class="hd"><span class="e">⏱️</span><b>Timed moves</b></div><p class="small">Moves with seconds run one after another, in order.</p></div></div>
${code(`# a little dance, step by step
when:
    seen_new("Green signal")
do:
    forward(40, 1)
    turn_left(90)
    forward(40, 1)`, 'rule', 'k-seq')}
</section>

<section class="page">${ph('5 · Sounds & fun')}
<h2><span class="no">5</span>Sounds, words and photos</h2>
<p>These do not move the wheels. They make your robot talk, beep and show things. They never block a moving rule.</p>
${fnRows([
  ['beep(1)', 'Beep once. <code>beep(3)</code> beeps 3 times.'],
  ['honk(2)', 'Sound the horn 2 times (up to 5).'],
  ['say("Hello!")', 'The laptop <b>speaks</b> your sentence out loud.'],
  ['show("STOP")', 'Show big words on the camera picture for 3 seconds.'],
  ['play_sound("siren")', 'Play a sound: <code>"chime"</code>, <code>"siren"</code>, <code>"alarm"</code> or <code>"win"</code>.'],
  ['take_photo()', 'Take a mission photo.'],
  ['print("Hi " + count("cone"))', 'Write a message in the Console. <code>+</code> joins words and numbers.'],
])}
${code(`when:
    seen_new("Hospital")
do:
    show("Hospital: be quiet")
    say("Slowing down near the hospital")`, 'rule', 'k-fun')}
<div class="box o"><b class="t">Try this</b>Make your robot say your team name when it sees the green signal: <code>say("Go Team Rocket!")</code></div>
</section>

<section class="page">${ph('6 · Thinking words')}
<h2><span class="no">6</span>Thinking words: if, and, or, not</h2>
<h3>Choosing with if / elif / else</h3>
<div class="grid2"><div>${code(`if see("Red signal"):
    stop()
elif see("School zone"):
    forward(30)
else:
    forward(50)`, 'rule', 'k-if')}</div>
<div><p><b>if</b> = “if this is true…”<br><b>elif</b> = “or else, if this is true…”<br><b>else</b> = “if nothing above was true…”</p><p class="small">The robot checks from the top and does only the <b>first</b> one that is true.</p></div></div>
<h3>Joining questions</h3>
<table><tr><th style="width:22%">Word</th><th style="width:44%">Example</th><th>Means</th></tr>
<tr><td><b>and</b></td><td><code>see("cone") and timer() &gt; 10</code></td><td><b>Both</b> must be true</td></tr>
<tr><td><b>or</b></td><td><code>see("Turn left") or see("Turn right")</code></td><td>At least <b>one</b> is true</td></tr>
<tr><td><b>not</b></td><td><code>not seen_ever("Parking")</code></td><td>The <b>opposite</b></td></tr></table>
<h3>Comparing numbers</h3>
<table><tr><th style="width:22%">Symbol</th><th style="width:44%">Say it</th><th>Example</th></tr>
<tr><td><code>==</code></td><td>is equal to (two = signs!)</td><td><code>count("cone") == 3</code></td></tr>
<tr><td><code>!=</code></td><td>is not equal to</td><td><code>count("cone") != 0</code></td></tr>
<tr><td><code>&gt;</code> · <code>&lt;</code></td><td>bigger than · smaller than</td><td><code>last_seen("Hospital") &lt; 5</code></td></tr>
<tr><td><code>&gt;=</code> · <code>&lt;=</code></td><td>bigger or equal · smaller or equal</td><td><code>timer() &gt;= 60</code></td></tr></table>
<h3>Doing it again: repeat</h3>
<div class="grid2"><div>${code(`if seen_new("Green signal"):
    repeat 3:
        beep(1)`, 'rule', 'k-rep')}</div><div><p><code>repeat 3:</code> does the lines under it <b>3 times</b> (up to 20). The lines under it move right by 4 more spaces.</p></div></div>
</section>

<section class="page">${ph('7 · Story missions')}
<h2><span class="no">7</span>Story missions: from idea to code</h2>
<p>Good coders first say the idea <b>in words</b>, then turn it into code. Read each story, then the idea, then the code.</p>
<div class="grid2">${STORIES.map(([e, t, story, idea, src], i) => `<div class="card"><div class="hd"><span class="e">${e}</span><b>${i + 1} · ${t}</b></div><p class="small">${story}</p><p><span class="lbl o">Idea</span>${idea}</p>${code(src, 'rule', 'k-story' + i)}</div>`).join('')}</div>
<div class="box k"><b class="t">Put them in order</b>Safety first! A good order is: <b>Traffic light</b> → <b>Stop sign</b> → <b>Count the cones</b> → <b>School zone</b> → <b>Hospital</b> → <b>Park</b>, and <code>forward()</code> in the <b>Default</b> card at the bottom.</div>
</section>

<section class="page">${ph('8 · Your turn!')}
<h2><span class="no">8</span>Your turn: write the line!</h2>
<h3>A · Fill in the blanks</h3>
<ol>
<li>Stop for 5 seconds at a new stop sign:<br><code>when:</code> <code>seen_new("Stop sign")</code> <code>do:</code> <code>stop(</code><span class="blank"></span><code>)</code></li>
<li>Honk 3 times when a green signal appears:<br><code>when:</code> <code>seen_new("Green signal")</code> <code>do:</code> <span class="blank"></span></li>
<li>Turn right at the “Turn right” board:<br><code>when:</code> <code>seen_new(</code><span class="blank"></span><code>)</code> <code>do:</code> <code>turn_right(90)</code></li>
<li>Do something at the 2nd cone:<br><code>seen_new("cone") and count("cone")</code> <span class="blank"></span> <code>2</code></li>
</ol>
<h3>B · Write it yourself</h3>
<p><b>Mission 1.</b> When the robot sees a new “Turn left” board, it should say “Turning left” and turn left by 90 degrees.</p><div class="write"></div>
<p><b>Mission 2.</b> While the robot is between “School zone” and “School zone end”, it should drive at speed 25.</p><div class="write"></div>
<p><b>Mission 3.</b> When something is closer than 15 cm in front (<code>sensor("front")</code>), reverse at speed 40 for 1 second.</p><div class="write"></div>
<p><b>Mission 4 ⭐ Challenge.</b> After the 3rd stop sign, do a victory dance and play the “win” sound.</p><div class="write"></div>
<div class="box ans"><b class="t">Answers (no peeking!)</b>
A: 1 → <code>5</code> · 2 → <code>honk(3)</code> · 3 → <code>"Turn right"</code> · 4 → <code>==</code><br>
B: 1 → <code>when: seen_new("Turn left")</code> <code>do: say("Turning left")</code>, <code>turn_left(90)</code> · 2 → <code>if between("School zone", "School zone end"):</code> <code>forward(25)</code> · 3 → <code>when: sensor("front") &lt; 15</code> <code>do: backward(40, 1)</code> · 4 → <code>when: seen_new("Stop sign") and count("Stop sign") == 3</code> <code>do: victory_dance()</code>, <code>play_sound("win")</code></div>
</section>

<section class="page">${ph('9 · Fix the bug')}
<h2><span class="no">9</span>Bug hunt: fix the code</h2>
<p>A <b>bug</b> is a mistake in code. The editor draws a <b>red wavy line</b> under it. Hover over it to read the message. Can you fix these?</p>
<table><tr><th style="width:34%">🐞 Buggy</th><th style="width:34%">✅ Fixed</th><th>Why</th></tr>
<tr><td><code>see(cone)</code></td><td><code>see("cone")</code></td><td>Names need quotes</td></tr>
<tr><td><code>turn_left</code></td><td><code>turn_left()</code></td><td>Actions need brackets</td></tr>
<tr><td><code>if see("cone")</code></td><td><code>if see("cone"):</code></td><td>The line needs a <code>:</code> at the end</td></tr>
<tr><td><code>count("cone") = 3</code></td><td><code>count("cone") == 3</code></td><td>To compare, use <b>two</b> = signs</td></tr>
<tr><td><code>"Cones: " count("cone")</code></td><td><code>"Cones: " + count("cone")</code></td><td>Join with <code>+</code></td></tr>
<tr><td><code>cones = 0</code></td><td><code>count("cone")</code></td><td>No variables: the robot already counts for you</td></tr>
<tr><td><code>stop(count("Red signal"))</code></td><td><code>stop(3)</code></td><td><code>stop()</code> takes seconds</td></tr>
<tr><td><code>see("Red signl")</code></td><td><code>see("Red signal")</code></td><td>Spell the name like you trained it</td></tr></table>
<div class="grid2"><div><p><b>🐞 Buggy</b></p>${bad(`if see("Stop sign")
stop(3)`).replace('class="code"', 'class="code bad"')}</div><div><p><b>✅ Fixed</b></p>${code(`if see("Stop sign"):
    stop(3)`, 'rule', 'k-fix')}</div></div>
<div class="box o"><b class="t">The coder's loop</b><b>Write</b> → <b>Save</b> → <b>Check</b> → <b>Test</b> (motors off) → fix → <b>Run</b>. Press <b>Space</b> any time to stop the robot.</div>
</section>

<section class="page">${ph('10 · Cheat card')}
<h2><span class="no">10</span>Cheat card: keep it next to your laptop</h2>
<div class="grid2">
<div class="box k"><b class="t">A rule</b>${code(`when:
    see("cone")
do:
    stop(2)`, 'rule', 'k-c1')}<b class="t">Or an if</b>${code(`if see("cone"):
    stop(2)
else:
    forward()`, 'rule', 'k-c2')}</div>
<div><table><tr><th>Ask (eyes)</th></tr>
<tr><td><code>see("x")</code> · <code>seen_new("x")</code></td></tr><tr><td><code>count("x")</code> · <code>seen_ever("x")</code></td></tr>
<tr><td><code>last_seen("x")</code> · <code>between("a", "b")</code></td></tr><tr><td><code>timer()</code> · <code>sensor("front")</code></td></tr></table>
<table><tr><th>Move</th></tr><tr><td><code>forward(speed, sec)</code> · <code>backward(speed, sec)</code></td></tr>
<tr><td><code>turn_left(90)</code> · <code>turn_right(90)</code> · <code>u_turn()</code></td></tr><tr><td><code>stop()</code> · <code>stop(3)</code> · <code>speed(50)</code> · <code>wait(1)</code></td></tr></table>
<table><tr><th>Fun</th></tr><tr><td><code>beep(1)</code> · <code>honk(2)</code> · <code>say("hi")</code> · <code>show("GO")</code></td></tr><tr><td><code>play_sound("win")</code> · <code>take_photo()</code> · <code>victory_dance()</code></td></tr></table></div></div>
<table><tr><th style="width:25%">Think</th><th>Compare</th><th style="width:30%">Remember</th></tr>
<tr><td><code>if</code> · <code>elif</code> · <code>else</code><br><code>and</code> · <code>or</code> · <code>not</code><br><code>repeat 3:</code></td><td><code>==</code> equal · <code>!=</code> not equal<br><code>&gt;</code> bigger · <code>&lt;</code> smaller<br><code>&gt;=</code> · <code>&lt;=</code></td><td>"quotes" for names · ( ) on every action · <code>:</code> at the end · 4 spaces inside · top rule wins</td></tr></table>
<div class="say">You are the boss. The robot does exactly what <b>you</b> write. Have fun coding! 🚀</div>
</section>`);

/* ---------- write + print ---------- */
if (problems.length) { console.error('Examples with errors:\n  ' + problems.join('\n  ')); process.exit(1); }
const only = process.argv[2];   // node tools/make-guides.js kids  → builds just the kids guide
const files = [['CognoScript-Guide', guide], ['CognoScript-10-Objects', vguide], ['CognoScript-Kids-Guide', kids]].filter(([n]) => !only || n.toLowerCase().includes(only.toLowerCase()));
const browsers = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium'];
const browser = browsers.find(b => fs.existsSync(b));
for (const [name, html] of files) {
  const h = path.join(OUT, name + '.html'); fs.writeFileSync(h, html);
  if (!browser) { console.log('Wrote', h, '(no Edge/Chrome found: open it and Print → Save as PDF)'); continue; }
  const pdf = path.join(OUT, name + '.pdf');
  execFileSync(browser, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', '--virtual-time-budget=8000', `--user-data-dir=${path.join(require('os').tmpdir(), 'cq-pdf-prof')}`, `--print-to-pdf=${pdf}`, 'file:///' + h.replace(/\\/g, '/')], { stdio: 'ignore' });
  console.log('Wrote', pdf);
}
