#!/usr/bin/env node
/* Builds the two printable student guides (HTML → PDF with Edge/Chrome).
     node tools/make-guides.js
   Every code example is checked with the real CognoScript checker first. */
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');
const CS = require('../js/cognoscript');

const OUT = path.join(__dirname, '..', 'docs', 'manuals');
const OBJ = ['Red signal', 'Green signal', 'Stop sign', 'School zone', 'School zone end', 'Speed limit 20', 'Turn left', 'Turn right', 'Hospital', 'Parking'];
/* ---------- check every example ---------- */
const problems = [];
function code(src, mode = 'rule', label = '') {
  const c = CS.compile(src, mode, { labels: [...OBJ, 'cone', 'Start', 'End'], noVars: true, sensors: ['front', 'back'] });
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
 ['Turn left · Turn right', 'turn_left(90) · turn_right(90)', 'degrees (uses your quarter turn time from Step 3)'],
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
<tr><td>☐</td><td>Turns are calibrated in Step 3 (<code>turn_left(90)</code> uses your quarter turn time).</td></tr>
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
const FOOT = 'CognoQuest 3.0 · Designed and developed by R&D, CognoSpace · www.cognospace.in';
const KSTYLE = `
@page{size:A4;margin:15mm 15mm 17mm;
  @bottom-left{content:"${FOOT}";font-family:"Nunito",sans-serif;font-size:8.5pt;font-weight:700;color:#A39BA0}
  @bottom-right{content:counter(page);font-family:"Baloo 2",sans-serif;font-size:11pt;font-weight:800;color:#E5620C}}
*{box-sizing:border-box}
body{font-family:"Nunito","Segoe UI",sans-serif;color:#1D1C26;font-size:12.5pt;line-height:1.5;margin:0}
h1,h2,h3{font-family:"Baloo 2","Nunito",sans-serif;line-height:1.1;margin:0}
h2{font-size:25pt;margin:0 0 .2em}
h3{font-size:15pt;margin:.9em 0 .3em}
p{margin:.4em 0}
b{font-weight:800}
.page{break-before:page}
.ph{display:flex;align-items:center;justify-content:space-between;margin-bottom:7mm}
.ph img{height:8mm}
.ph span{font-family:"Baloo 2",sans-serif;font-weight:800;font-size:11pt;color:#E5620C;background:#FFF1E3;border-radius:99px;padding:.2em 1em}
.intro{font-size:13.5pt;color:#6E6873;margin-bottom:5mm}
.cover{height:257mm;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;background:#1D1C26;color:#fff;border-radius:8mm;padding:14mm}
.cover .logo{background:#fff;border-radius:4mm;padding:3mm 5mm}
.cover .logo img{height:12mm;display:block}
.cover .car{font-size:80pt;margin:14mm 0 5mm}
.cover h1{font-size:44pt}
.cover h1 b{color:#F7941D}
.cover .lead{font-size:15pt;color:#E9E4DF;margin:.6em 0 0}
.cover .by{margin-top:auto;font-size:10pt;color:#A39BA0}
.cover .by b{color:#F7941D}
.toc{columns:2;column-gap:8mm;list-style:none;padding:0;margin:4mm 0}
.toc li{break-inside:avoid;padding:2.2mm 0;border-bottom:1.5px dashed #F3E3D2;display:flex;gap:3mm}
.toc li b{color:#E5620C;min-width:7mm}
pre.code{font-family:"JetBrains Mono",Consolas,monospace;font-size:12pt;line-height:1.6;background:#1D1C26;color:#fff;border-radius:4mm;padding:3.5mm 5mm;margin:.4em 0 .7em;white-space:pre-wrap;break-inside:avoid}
pre.code .ln{display:none}
pre.code.bad{background:#3A1F22}
.k{color:#FFB156;font-weight:700}.a{color:#FFD36E}.n{color:#FFD36E}.s{color:#8EE6B4}.c{color:#A39BA0;font-style:italic}.m{color:#FF8A3D;font-weight:700}.f{color:#fff;font-weight:700}.v{color:#fff}
code{font-family:"JetBrains Mono",Consolas,monospace;font-size:.88em;background:#FFF1E3;color:#C94A06;padding:.05em .35em;border-radius:1.2mm;font-weight:700;white-space:nowrap}
.say{font-family:"Baloo 2",sans-serif;font-size:18pt;text-align:center;background:#FFF1E3;border-radius:5mm;padding:4.5mm;margin:5mm 0;break-inside:avoid}
.say b{color:#E5620C}
.tip{display:flex;gap:4mm;align-items:flex-start;background:#FFF8F1;border-radius:4mm;padding:3.5mm 5mm;margin:5mm 0;break-inside:avoid}
.tip .e{font-size:20pt;line-height:1}
.steps{list-style:none;padding:0;margin:3mm 0;counter-reset:s}
.steps li{counter-increment:s;display:flex;gap:4mm;align-items:center;margin:3mm 0}
.steps li::before{content:counter(s);flex:none;width:9mm;height:9mm;border-radius:50%;background:#F7941D;color:#fff;font-family:"Baloo 2",sans-serif;font-weight:800;display:grid;place-items:center}
.words{width:100%;border-collapse:collapse;margin:2mm 0 4mm}
.words th{text-align:left;font-family:"Baloo 2",sans-serif;font-size:11pt;color:#A39BA0;font-weight:700;padding:0 2mm 1.5mm;border-bottom:2px solid #F3E3D2}
.words td{padding:2.6mm 2mm;border-bottom:1.5px dashed #F3E3D2;vertical-align:top}
.words tr{break-inside:avoid}
.words tr:last-child td{border-bottom:0}
.words td:first-child{width:30%}
.words td:last-child{width:34%}
.words td:last-child code{white-space:normal}
.two{display:grid;grid-template-columns:1fr 1fr;gap:5mm}
.card{border:2.5px solid #F3E3D2;border-radius:5mm;padding:3.5mm 5mm;break-inside:avoid;margin:0 0 5mm}
.card h3{margin:0 0 .2em}
.ok,.no{font-family:"Baloo 2",sans-serif;font-weight:800;font-size:12pt;margin:.3em 0 .1em}
.ok{color:#08946A}.no{color:#D23A44}
.write{border:2.5px dashed #D9CFC6;border-radius:4mm;height:27mm;margin:2mm 0 6mm}
.ans{margin-top:6mm;font-size:10pt;color:#6E6873;border-top:1.5px solid #F3E3D2;padding-top:3mm}
.ans code{white-space:normal}
.big{text-align:center;font-family:"Baloo 2",sans-serif;font-size:20pt;margin-top:8mm}
/* ---- same look as the website (fonts, colours, cards, code editor) ---- */
body{font-family:"Plus Jakarta Sans","Segoe UI",sans-serif;font-size:12pt;line-height:1.6}
h1,h2,h3,.say,.big,.ok,.no,.ph span,.words th,.steps li::before{font-family:"Bricolage Grotesque","Plus Jakarta Sans",sans-serif;letter-spacing:-.01em}
h2{font-size:24pt;margin-bottom:.3em}
.ph{padding-bottom:3mm;border-bottom:1.5px solid #F6DEC3}
.ph span{background:none;padding:0;font-size:10pt;letter-spacing:.08em;text-transform:uppercase;color:#C94A06}
.intro{font-size:12.5pt}
.card{border:1px solid #F6DEC3;border-top:4px solid #F7941D;background:#FFF8F1;border-radius:4mm;box-shadow:0 3mm 6mm -5mm rgba(201,74,6,.35)}
.tip{border:1px solid #F6DEC3;border-left:4px solid #F7941D}
.say{background:linear-gradient(115deg,#FFF1E2,#FFE4CC);border:1px solid #F6DEC3}
.words{border:1px solid #F6DEC3;border-radius:4mm;border-collapse:separate;border-spacing:0;overflow:hidden}
.words th{background:#FFF1E2;color:#C94A06;padding:2.2mm 3mm;border-bottom:1px solid #F6DEC3}
.words td{padding:2.6mm 3mm;border-bottom:1px solid #F8EADB}
.words tr:nth-child(odd) td{background:#FFFCF8}
pre.code{position:relative;background:linear-gradient(90deg,#FFF1E2 0 11mm,#FFFDF8 11mm);color:#1F2540;border:1.5px solid #F6DEC3;border-radius:4mm;padding:9.5mm 5mm 3.5mm 3mm;box-shadow:0 3mm 6mm -5mm rgba(201,74,6,.3);font-size:11pt}
pre.code::before{content:'●  ●  ●     Text code';position:absolute;left:0;right:0;top:0;height:6.5mm;line-height:6.5mm;padding-left:3mm;font:700 7.5pt "Plus Jakarta Sans",sans-serif;color:#C94A06;background:#FFE9D2;border-bottom:1px solid #F6DEC3;border-radius:3.5mm 3.5mm 0 0;letter-spacing:.03em}
pre.code .ln{display:inline-block;width:6mm;margin-right:5mm;text-align:right;color:#C9AE95;font-weight:500}
pre.code.bad{background:linear-gradient(90deg,#FFE3E3 0 11mm,#FFF7F7 11mm);border-color:#F5B5B5}
pre.code.bad::before{content:'✗  Wrong code';color:#C92A2A;background:#FFE3E3;border-color:#F5B5B5}
.k{color:#7048E8;font-weight:800}.f{color:#1D6FE0;font-weight:700}.m{color:#D9480F;font-weight:800}.s{color:#0C8A5C}.n,.a{color:#E8590C;font-weight:700}.c{color:#9A8F86;font-style:italic}.v{color:#1F2540}
.exg{display:grid;grid-template-columns:1fr 1fr;gap:5mm}
.ex{background:#fff;border:1px solid #F6DEC3;border-radius:4mm;padding:3.5mm 4mm 1mm;break-inside:avoid}
.ex h3{margin:0;font-size:13pt;display:flex;gap:2mm;align-items:center}
.ex h3 i{font-style:normal;flex:none;width:7mm;height:7mm;border-radius:50%;background:linear-gradient(115deg,#F28310,#E0500A);color:#fff;display:grid;place-items:center;font-size:10pt}
.ex p{margin:.3em 0 .1em;font-size:10.5pt;color:#6E6873}
.ex pre.code{font-size:10pt}
code,pre,pre *{font-variant-ligatures:none;font-feature-settings:"liga" 0,"calt" 0}
`;
const kpage = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link href="https://fonts.googleapis.com/css2?family=Baloo+2:wght@600;700;800&family=Nunito:wght@400;600;700;800;900&family=Bricolage+Grotesque:opsz,wght@12..96,700;12..96,800&family=Plus+Jakarta+Sans:wght@400;600;700;800&family=JetBrains+Mono:wght@500;700&display=swap" rel="stylesheet">
<style>${KSTYLE}</style></head><body>${body}</body></html>`;
const ph = t => `<div class="ph"><img src="${LOGO}" alt="CognoSpace"><span>${esc(t)}</span></div>`;
/* a word list: [word, what it means, example]. Every example is compiled: q = a question (goes after if), a = an action */
function words(kind, list) {
  return `<table class="words"><tr><th>Write</th><th>What it means</th><th>Example</th></tr>${list.map(([w, d, ex]) => {
    code(kind === 'q' ? `if ${ex}:\n    stop()` : `when:\n    see("cone")\ndo:\n    ${ex.split('\n').join('\n    ')}`, 'rule', 'kid word ' + w);
    return `<tr><td><code>${esc(w)}</code></td><td>${d}</td><td><code>${esc(ex)}</code></td></tr>`;
  }).join('')}</table>`;
}
const PAGES = ['Hello!', 'Where to write', 'Golden rules', 'Looking words', 'Hand gestures', 'Keys, sensors, timers', 'Moving words', 'Stop and wait', 'Speed words', 'Zones', 'Sounds and screen', 'Mission and numbers', 'If, elif, else', 'And, or, not', 'Repeat', 'Story missions', 'A full mission', 'Your turn', 'Bug hunt', 'Cheat card', 'Example codes'];
const sec = (i, title, intro, body) => `<section class="page">${ph(`${i} · ${PAGES[i - 1]}`)}<h2>${title}</h2>${intro ? `<p class="intro">${intro}</p>` : ''}${body}</section>`;

const kids = kpage('CognoScript for Kids · CognoQuest 3.0', `
<div class="cover">
  <div class="logo"><img src="${LOGO}" alt="CognoSpace"></div>
  <div class="car">🚗</div>
  <h1>Code your vehicle with <b>CognoScript</b></h1>
  <p class="lead">Every word explained, with an example.<br>Tell your vehicle what to do when it sees a sign!</p>
  <p class="by"><b>CognoQuest 3.0</b> · Designed and developed by <b>CognoSpace</b></p>
</div>

<section class="page">${ph('Contents')}<h2>What is inside 📚</h2>
<p class="intro">Start at page 1. Each page teaches one thing. Use the <b>Cheat card</b> at the end while you code.</p>
<ol class="toc">${PAGES.map((t, i) => `<li><b>${i + 1}</b>${t}</li>`).join('')}</ol>
</section>

${sec(1, 'You are the boss 😎', 'Your vehicle has a camera and an AI brain. The AI tells it what it sees: a red light, a stop sign, a cone… But the vehicle does not know what to <b>do</b>. You tell it, with a <b>rule</b>.', `
<div class="say">A rule says: <b>WHEN</b> I see this, <b>DO</b> that.</div>
${code(`when:
    see("Red signal")
do:
    stop()`, 'rule', 'k-hello')}
<ul class="steps">
<li><span><code>when:</code> means "Look out for…"</span></li>
<li><span><code>see("Red signal")</code> is the question: "Do I see a red signal?" The answer is <b>yes</b> or <b>no</b>.</span></li>
<li><span><code>do:</code> means "Then do this:"</span></li>
<li><span><code>stop()</code> is the action. It happens only when the answer is <b>yes</b>.</span></li>
</ul>
<div class="tip"><span class="e">👀</span><span>Your vehicle reads <b>all</b> your rules, top to bottom, <b>10 times every second</b>. You never need to say "keep checking".</span></div>`)}

${sec(2, 'Where do I write code? 💻', '', `
<ul class="steps">
<li><span>Open <b>Step 4 · Rule builder</b>.</span></li>
<li><span>Press <b>Code</b> at the top.</span></li>
<li><span>Press <b>New code rule</b> and type your rule.</span></li>
<li><span>Press <b>Compile</b>. Green means no mistakes!</span></li>
<li><span>Press <b>Save</b>, then <b>Test</b>. Test keeps the wheels still, so it is safe.</span></li>
<li><span>Happy? Press <b>Run</b> to drive for real.</span></li>
</ul>
<h3>🥇 The top rule wins</h3>
<p>If two rules both want to move the vehicle, the rule <b>higher up</b> in the list wins. Put the most important rule, like stopping at red, at the <b>top</b>.</p>
<h3>🏠 The Default card</h3>
<p>The <b>Default</b> card at the bottom says what to do when no other rule is busy. For example: <code>forward()</code>.</p>
<div class="tip"><span class="e">🛑</span><span>Press <b>Space</b> any time to stop the vehicle.</span></div>`)}

${sec(3, '5 golden rules ✨', 'Computers are very fussy readers. Follow these 5 rules and your code will work.', `
<div class="two">
<div class="card"><h3>1 · Names go in "quotes"</h3><p class="ok">✅ <code>see("Stop sign")</code></p><p class="no">❌ <code>see(Stop sign)</code></p></div>
<div class="card"><h3>2 · Actions need ( )</h3><p class="ok">✅ <code>forward()</code></p><p class="no">❌ <code>forward</code></p></div>
<div class="card"><h3>3 · Numbers go inside ( )</h3><p class="ok">✅ <code>stop(3)</code></p><p class="no">❌ <code>stop 3</code></p></div>
<div class="card"><h3>4 · End with a colon :</h3><p class="ok">✅ <code>if see("cone"):</code></p><p class="no">❌ <code>if see("cone")</code></p></div>
</div>
<div class="card"><h3>5 · Push the inside lines in</h3><p>Lines that belong to <code>when:</code>, <code>do:</code> or <code>if</code> start with <b>4 spaces</b>. Press <b>Tab</b> once.</p></div>
<div class="tip"><span class="e">😌</span><span>Big or small letters don't matter: <code>Forward()</code> works too. <code>"Stop sign"</code> and <code>"stop sign"</code> are the same.</span></div>
<div class="tip"><span class="e">#️⃣</span><span>Anything after a <code>#</code> is a <b>note for people</b>. The vehicle skips it: <code># stop at red lights</code></span></div>`)}

${sec(4, 'Looking words 👀', 'These ask a question about what the camera sees. Use the names <b>you</b> trained in Step 1.', `
${words('q', [
  ['see("x")', 'Do I see it <b>right now</b>?', 'see("cone")'],
  ['seen_new("x")', 'Did it <b>just</b> appear? Yes only once.', 'seen_new("Stop sign")'],
  ['count("x")', 'How many times have I seen it?', 'count("cone") == 3'],
  ['seen_ever("x")', 'Have I <b>ever</b> seen it?', 'seen_ever("Parking")'],
  ['last_seen("x")', 'How many seconds since I last saw it?', 'last_seen("Hospital") < 5'],
  ['between("a", "b")', 'Am I <b>after</b> a and <b>before</b> b?', 'between("School zone", "School zone end")'],
  ['confidence("x")', 'How sure is the AI? 0 = not sure, 1 = very sure.', 'confidence("cone") > 0.8'],
  ['top()', 'The name of what the AI sees most now.', 'top() == "cone"'],
])}
<div class="tip"><span class="e">🔔</span><span><b>see()</b> is like <b>holding</b> a doorbell: it rings the whole time. <b>seen_new()</b> is <b>one press</b>: ding, just once!</span></div>`)}

${sec(5, 'Hand gestures ✋', 'If you trained hand gestures in Step 1, the laptop camera can see your hand.', `
${words('q', [
  ['gesture("x")', 'Is my hand showing this gesture now?', 'gesture("Thumbs up")'],
  ['gesture_new("x")', 'Did I <b>just</b> show it? Yes only once.', 'gesture_new("Thumbs up")'],
  ['gesture_count("x")', 'How many times did I show it?', 'gesture_count("Fist") == 2'],
  ['gesture_conf("x")', 'How sure is the AI about the gesture?', 'gesture_conf("Fist") > 0.8'],
  ['top_gesture()', 'The name of the gesture shown now.', 'top_gesture() == "Fist"'],
  ['hand_seen()', 'Is there any hand in front of the camera?', 'hand_seen()'],
])}
<div class="tip"><span class="e">🖐️</span><span>To drive with your hand, turn on a <b>gesture zone</b> (page 10).</span></div>`)}

${sec(6, 'Keys, sensors and timers ⏱️', 'More questions you can ask.', `
${words('q', [
  ['key("w")', 'Is this key held down?', 'key("w")'],
  ['sensor("front")', 'How far is the thing in front? (in cm)', 'sensor("front") < 15'],
  ['timer()', 'Seconds since the mission started.', 'timer() > 60'],
  ['elapsed("x")', 'Seconds since you started a stopwatch called x.', 'elapsed("lap") > 10'],
])}
${words('a', [
  ['reset_timer("x")', 'Start (or restart) a stopwatch called x.', 'reset_timer("lap")'],
])}
<div class="tip"><span class="e">📏</span><span><code>sensor()</code> works only if your vehicle has a distance sensor, added in <b>Step 2 · Vehicle setup</b>.</span></div>`)}

${sec(7, 'Moving words 🚗', 'Actions go under <code>do:</code>. <b>speed</b> is 15 to 100. <b>seconds</b> is how long. Numbers you leave out use a normal value.', `
${words('a', [
  ['forward(speed, seconds)', 'Drive forward.', 'forward(40, 2)'],
  ['backward(speed, seconds)', 'Drive backward.', 'backward(30, 1)'],
  ['turn_left(degrees)', 'Spin left. 90 = a corner.', 'turn_left(90)'],
  ['turn_right(degrees)', 'Spin right.', 'turn_right(45)'],
  ['u_turn()', 'Turn all the way round.', 'u_turn()'],
  ['curve_left(speed, seconds)', 'Drive while bending left, like a road bend.', 'curve_left(40, 1)'],
  ['curve_right(speed, seconds)', 'Drive while bending right.', 'curve_right(40, 1)'],
  ['change_lane("left")', 'Move over one lane, left or right.', 'change_lane("right")'],
  ['go_around("right")', 'Drive round something and back.', 'go_around("left")'],
  ['victory_dance()', 'Wiggle and honk. For the finish! 🏁', 'victory_dance()'],
])}`)}

${sec(8, 'Stop and wait ✋', 'Ways to stop, and ways to wait.', `
${words('a', [
  ['stop()', 'Stop while the rule is true.', 'stop()'],
  ['stop(seconds)', 'Stop for some seconds.', 'stop(3)'],
  ['stop_until("x")', 'Stop until the AI sees x.', 'stop_until("Green signal")'],
  ['stop_until_gone("x")', 'Stop until x goes away.', 'stop_until_gone("cone")'],
  ['wait(seconds)', 'Keep doing the last move a bit longer.', 'forward(40)\nwait(2)'],
  ['ignore_for(seconds)', 'This rule takes a rest, so one sign is not counted twice.', 'ignore_for(5)'],
])}
<div class="tip"><span class="e">💡</span><span>Moves with seconds happen one after another, in order: <code>forward(40, 1)</code> then <code>turn_left(90)</code>.</span></div>`)}

${sec(9, 'Speed words 🏎️', 'Change how fast your vehicle drives.', `
${words('a', [
  ['speed(percent)', 'Set your normal speed.', 'speed(50)'],
  ['speed_up(by)', 'Go a bit faster.', 'speed_up(10)'],
  ['slow_down(by)', 'Go a bit slower.', 'slow_down(10)'],
  ['boost(speed, seconds)', 'Go extra fast for a while, then back to normal.', 'boost(90, 3)'],
  ['slow_for(speed, seconds)', 'Go slow for a while, e.g. at a speed breaker.', 'slow_for(25, 4)'],
])}`)}

${sec(10, 'Zones 🟧', 'A zone changes <b>who drives</b>. It stays on while its rule keeps calling it, for the seconds you give, or until <code>end_zone()</code>.', `
${words('a', [
  ['auto_zone(speed)', 'Keyboard OFF. The vehicle drives itself.', 'auto_zone(40)'],
  ['speed_zone(speed)', 'You drive, but not faster than this.', 'speed_zone(30)'],
  ['gesture_zone()', 'Keyboard OFF. Your hand gestures drive.', 'gesture_zone()'],
  ['parking_mode(speed, "backward")', 'Keyboard OFF. The vehicle creeps slowly to park.', 'parking_mode(25, "backward")'],
  ['parked()', 'Parked! Stops and ends parking mode.', 'parked()'],
  ['end_zone()', 'Ends any zone. The keyboard works again.', 'end_zone()'],
])}
${code(`if between("Start", "End"):
    auto_zone(40)`, 'rule', 'k-zone')}
<p>"From the Start sign to the End sign, drive by yourself at speed 40."</p>`)}

${sec(11, 'Sounds and screen 🔊', 'These don\'t move the wheels. They make your vehicle beep, talk and show things.', `
${words('a', [
  ['honk(times)', 'Sound the horn (up to 5 times).', 'honk(2)'],
  ['beep(times)', 'A short beep.', 'beep(1)'],
  ['say("text")', 'The laptop speaks out loud.', 'say("Hello!")'],
  ['play_sound("x")', 'Play "chime", "siren", "alarm" or "win".', 'play_sound("win")'],
  ['show("text")', 'Big words on the camera picture.', 'show("STOP")'],
  ['print(value)', 'Write a message in the Console.', 'print("Cones: " + count("cone"))'],
])}
<div class="tip"><span class="e">➕</span><span><code>+</code> joins words and numbers together: <code>"Cones: " + count("cone")</code></span></div>`)}

${sec(12, 'Mission and number words 🏁', 'Words for your mission, and little number helpers.', `
${words('a', [
  ['take_photo()', 'Take a mission photo.', 'take_photo()'],
  ['capture()', 'The same as take_photo().', 'capture()'],
  ['checkpoint()', 'Save a lap time in the report.', 'checkpoint()'],
  ['count_it("x")', 'Show how many times x was seen.', 'count_it("cone")'],
])}
<h3>Number helpers</h3>
${words('q', [
  ['round(x)', 'The nearest whole number.', 'round(timer()) == 30'],
  ['abs(x)', 'The number without a minus sign.', 'abs(-5) == 5'],
  ['min(a, b)', 'The smaller number.', 'min(3, 8) == 3'],
  ['max(a, b)', 'The bigger number.', 'max(3, 8) == 8'],
])}`)}

${sec(13, 'If, elif, else 🤔', 'Use these to <b>choose</b> what to do.', `
${code(`if see("Red signal"):
    stop()
elif see("School zone"):
    forward(30)
else:
    forward(50)`, 'rule', 'k-if')}
<ul class="steps">
<li><span><b>if</b> means "if this is true…"</span></li>
<li><span><b>elif</b> means "or else, if this is true…"</span></li>
<li><span><b>else</b> means "if nothing above was true…"</span></li>
</ul>
<div class="say">The vehicle checks from the top and does only the <b>first</b> one that is true.</div>`)}

${sec(14, 'And, or, not 🔗', 'Join questions together, or compare numbers.', `
<table class="words"><tr><th>Write</th><th>What it means</th><th>Example</th></tr>
<tr><td><code>and</code></td><td><b>Both</b> must be true</td><td><code>see("cone") and timer() &gt; 10</code></td></tr>
<tr><td><code>or</code></td><td><b>One</b> is enough</td><td><code>see("Turn left") or see("Turn right")</code></td></tr>
<tr><td><code>not</code></td><td>The <b>opposite</b></td><td><code>not seen_ever("Parking")</code></td></tr></table>
<h3>Comparing numbers</h3>
<table class="words"><tr><th>Write</th><th>Say it</th><th>Example</th></tr>
<tr><td><code>==</code></td><td>is equal to (two = signs!)</td><td><code>count("cone") == 3</code></td></tr>
<tr><td><code>!=</code></td><td>is not equal to</td><td><code>count("cone") != 0</code></td></tr>
<tr><td><code>&gt;</code></td><td>is bigger than</td><td><code>timer() &gt; 60</code></td></tr>
<tr><td><code>&lt;</code></td><td>is smaller than</td><td><code>sensor("front") &lt; 15</code></td></tr>
<tr><td><code>&gt;=</code> <code>&lt;=</code></td><td>bigger or equal · smaller or equal</td><td><code>count("cone") &gt;= 2</code></td></tr></table>
${code(`when:
    seen_new("cone") and count("cone") == 3
do:
    honk(2)`, 'rule', 'k-and')}
<p>"When a new cone appears <b>and</b> it is cone number 3, honk."</p>`)}

${sec(15, 'Repeat 🔁', 'Do the same thing again and again.', `
${code(`when:
    seen_new("Green signal")
do:
    repeat 3:
        beep(1)`, 'rule', 'k-rep')}
<p><code>repeat 3:</code> does the lines under it <b>3 times</b> (up to 20). Those lines move in by 4 <b>more</b> spaces.</p>
<div class="tip"><span class="e">🚫</span><span>There are no variables like <code>cones = 0</code>. You don't need them: <code>count("cone")</code> already counts for you!</span></div>`)}

${sec(16, 'Story missions 📖', 'First say the idea in words. Then write the code.', `
<div class="two">
<div class="card"><h3>🚦 Traffic light</h3><p>"When I see red, I stop."</p>${code(`when:
    see("Red signal")
do:
    stop()`, 'rule', 'k-s1')}</div>
<div class="card"><h3>🛑 Stop sign</h3><p>"At a new stop sign, I stop for 3 seconds."</p>${code(`when:
    seen_new("Stop sign")
do:
    stop(3)`, 'rule', 'k-s2')}</div>
<div class="card"><h3>🏫 School zone</h3><p>"In the school zone, I drive slowly."</p>${code(`if between("School zone", "School zone end"):
    forward(30)`, 'rule', 'k-s3')}</div>
<div class="card"><h3>🅿️ Parking</h3><p>"At parking, I stop and take a photo."</p>${code(`when:
    seen_new("Parking")
do:
    stop(2)
    take_photo()`, 'rule', 'k-s4')}</div>
</div>`)}

${sec(17, 'A full mission 🗺️', 'One rule card that does a whole trip by itself, from Start to End.', `
${code(`if between("Start", "End"):
    auto_zone(40)
    if seen_new("School zone"):
        honk(3)
    elif seen_new("Hospital"):
        stop(3)
    elif seen_new("Turn right"):
        turn_right()
    else:
        forward(40)`, 'rule', 'k-full')}
<ul class="steps">
<li><span>After <b>Start</b>, the vehicle drives itself at speed 40.</span></li>
<li><span>At the <b>school</b>, it honks 3 times.</span></li>
<li><span>At the <b>hospital</b>, it stops for 3 seconds.</span></li>
<li><span>At <b>Turn right</b>, it turns right.</span></li>
<li><span>At <b>End</b>, the zone stops and you drive again.</span></li>
</ul>
<div class="tip"><span class="e">➕</span><span>To add a sign, add another <code>elif</code> above <code>else</code>.</span></div>`)}

${sec(18, 'Your turn! ✏️', 'Write the code for each mission.', `
<p><b>Mission 1.</b> When you see a new "Turn left" sign, turn left.</p><div class="write"></div>
<p><b>Mission 2.</b> When you see a new green signal, honk 3 times.</p><div class="write"></div>
<p><b>Mission 3.</b> When something is closer than 15 cm in front, go back for 1 second.</p><div class="write"></div>
<p><b>Mission 4 ⭐</b> At the 3rd stop sign, do a victory dance.</p><div class="write"></div>
<div class="ans"><b>Answers:</b> 1 → <code>when: seen_new("Turn left") do: turn_left()</code> · 2 → <code>when: seen_new("Green signal") do: honk(3)</code> · 3 → <code>when: sensor("front") &lt; 15 do: backward(40, 1)</code> · 4 → <code>when: seen_new("Stop sign") and count("Stop sign") == 3 do: victory_dance()</code></div>`)}

${sec(19, 'Bug hunt 🐞', 'A <b>bug</b> is a mistake. The editor shows it with a <b>red wavy line</b>. Point at it to read why.', `
<div class="two">
<div class="card"><p class="no">🐞 <code>see(cone)</code></p><p class="ok">✅ <code>see("cone")</code></p><p>Names need quotes.</p></div>
<div class="card"><p class="no">🐞 <code>turn_left</code></p><p class="ok">✅ <code>turn_left()</code></p><p>Actions need ( ).</p></div>
<div class="card"><p class="no">🐞 <code>if see("cone")</code></p><p class="ok">✅ <code>if see("cone"):</code></p><p>End with a colon.</p></div>
<div class="card"><p class="no">🐞 <code>count("cone") = 3</code></p><p class="ok">✅ <code>count("cone") == 3</code></p><p>To compare, use two = signs.</p></div>
<div class="card"><p class="no">🐞 <code>"Cones: " count("cone")</code></p><p class="ok">✅ <code>"Cones: " + count("cone")</code></p><p>Join with +.</p></div>
<div class="card"><p class="no">🐞 <code>see("Red signl")</code></p><p class="ok">✅ <code>see("Red signal")</code></p><p>Spell it like you trained it.</p></div>
</div>`)}

${sec(20, 'Cheat card 📝', 'Keep this next to your laptop.', `
<div class="two">
${code(`when:
    see("cone")
do:
    stop(2)`, 'rule', 'k-c1')}
${code(`if see("cone"):
    stop(2)
else:
    forward()`, 'rule', 'k-c2')}
</div>
<div class="two">
<div class="card"><h3>👀 Look</h3><p><code>see("x")</code> <code>seen_new("x")</code><br><code>count("x")</code> <code>last_seen("x")</code><br><code>between("a", "b")</code><br><code>sensor("front")</code> <code>timer()</code></p></div>
<div class="card"><h3>🚗 Move</h3><p><code>forward(40, 2)</code> <code>backward()</code><br><code>turn_left(90)</code> <code>u_turn()</code><br><code>stop()</code> <code>stop(3)</code><br><code>speed(50)</code> <code>slow_for(25, 4)</code></p></div>
<div class="card"><h3>🟧 Zones</h3><p><code>auto_zone(40)</code> <code>speed_zone(30)</code><br><code>gesture_zone()</code> <code>end_zone()</code></p></div>
<div class="card"><h3>🔊 Fun</h3><p><code>honk(2)</code> <code>say("hi")</code><br><code>show("GO")</code> <code>take_photo()</code></p></div>
</div>
<p><b>Think:</b> <code>if</code> <code>elif</code> <code>else</code> <code>and</code> <code>or</code> <code>not</code> <code>repeat 3:</code> · <b>Compare:</b> <code>==</code> <code>!=</code> <code>&gt;</code> <code>&lt;</code></p>
<p class="big">You are the boss. Have fun coding! 🚀</p>`)}
${sec(21, 'Example codes ✨', 'Copy one into <b>Text code</b>, press <b>Compile</b>, then <b>Test</b>. Change the numbers and see what happens!', `
<div class="exg"><div class="ex"><h3><i>1</i>Stop at the stop line</h3><p>Read the sign, stop 3 s at the <b>tape line</b> next to it, otherwise drive.</p>${code(`if at_line("Stop sign"):
    stop(3)
else:
    forward(40)`, 'rule', 'k-ex1')}</div><div class="ex"><h3><i>2</i>Red and green signal</h3><p>Wait at red, go at green.</p>${code(`if see("Red signal"):
    stop()
elif see("Green signal"):
    forward(50)`, 'rule', 'k-ex2')}</div><div class="ex"><h3><i>3</i>Honk at the school, only once</h3><p>The first time it sees the school: honk and go slow.</p>${code(`if seen_first("School zone"):
    honk(2)
    slow_for(25, 5)
else:
    forward(40)`, 'rule', 'k-ex3')}</div><div class="ex"><h3><i>4</i>Drive yourself</h3><p>Between the Start and End cards the vehicle drives by itself.</p>${code(`if between("Start", "End"):
    auto_zone(40)`, 'rule', 'k-ex4')}</div><div class="ex"><h3><i>5</i>Stop, then go</h3><p>At the hospital: stop 3 s, then forward for 5 s.</p>${code(`if seen_new("Hospital"):
    stop(3)
    forward(30, 5)`, 'rule', 'k-ex5')}</div><div class="ex"><h3><i>6</i>Wall in front</h3><p>Something closer than 20 cm: stop, back up, turn.</p>${code(`if sensor("front") < 20:
    stop()
    backward(40, 1)
    turn_left(90)
else:
    forward(50)`, 'rule', 'k-ex6')}</div><div class="ex"><h3><i>7</i>Turn at the arrow</h3><p>Turn when the arrow card appears.</p>${code(`if seen_new("Turn left"):
    turn_left(90)
elif seen_new("Turn right"):
    turn_right(90)
else:
    forward(40)`, 'rule', 'k-ex7')}</div><div class="ex"><h3><i>8</i>Park at the end</h3><p>After it sees the Parking card it stays stopped.</p>${code(`if seen_ever("Parking"):
    stop()
else:
    forward(40)`, 'rule', 'k-ex8')}</div></div>`)}`);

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
