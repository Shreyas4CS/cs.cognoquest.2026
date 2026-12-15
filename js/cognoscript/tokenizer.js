/* CognoScript · tokenizer: text → tokens, with INDENT / DEDENT like Python */
(function (root) {
  const CS = root.CognoScript = root.CognoScript || {};
  const { CSError } = CS;

  const KEYWORDS = new Set(['var', 'if', 'elif', 'else', 'and', 'or', 'not', 'loop', 'repeat', 'forever', 'when', 'do', 'pass',
    'true', 'false', 'True', 'False', 'null', 'None']);
  const OPS = ['===', '==', '!=', '<=', '>=', '+=', '-=', '=', '<', '>', '+', '-', '*', '/', '%', '(', ')', ',', ':'];

  /* tokens: {t:'NAME'|'KW'|'NUM'|'STR'|'OP'|'NEWLINE'|'INDENT'|'DEDENT'|'EOF', v, line, col, end} */
  /* Forgiving on purpose: names and words ignore UPPER/lower case (If, IF, Forward, MY_SPEED all work),
     curly quotes pasted from a PDF become normal quotes, and && || ! mean and / or / not. */
  function tokenize(src) {
    const out = [], stack = [0], alias = new Map(); let depth = 0, braceTk = null; const last = () => out[out.length - 1];
    const lines = String(src ?? '').replace(/\r\n?/g, '\n').replace(/[\u201C\u201D\u201E\u2033]/g, '"').replace(/[\u2018\u2019\u2032]/g, "'").replace(/\u00A0/g, ' ').split('\n');
    let lastLine = 1;
    lines.forEach((text, li) => {
      const line = li + 1;
      let i = 0, ind = 0;
      while (i < text.length && (text[i] === ' ' || text[i] === '\t')) { ind += text[i] === '\t' ? 4 : 1; i++; }
      if (i >= text.length || text[i] === '#') return;                    // blank line or only a comment
      lastLine = line;
      if (alias.has(ind)) ind = alias.get(ind);                             // the same odd indent again: same block as before
      const top = depth ? ind : stack[stack.length - 1];                   // inside { } the spaces at the start do not matter
      if (!depth) {
      if (ind > top) { stack.push(ind); out.push({ t: 'INDENT', v: '', line, col: 1, end: i + 1 }); }
      else if (ind < top) {
        while (stack[stack.length - 1] > ind) { stack.pop(); out.push({ t: 'DEDENT', v: '', line, col: 1, end: i + 1 }); }
        if (stack[stack.length - 1] !== ind) {                                 // forgiving: an indent between two levels joins the block it is closest to
          const lo = stack[stack.length - 1], hi = top, to = ind - lo <= hi - ind && stack.length > 1 ? lo : lo;
          alias.set(ind, to); ind = to;
        }
      }
      }
      while (i < text.length) {
        const c = text[i], col = i + 1;
        if (c === ' ' || c === '\t') { i++; continue; }
        if (c === '#') break;
        /* curly brackets make a block too:  repeat 3 { forward(50, 1); turn_left(90) }   (; = a new line) */
        if (c === '{') { if (last() && last().t !== 'NEWLINE' && last().t !== 'INDENT' && last().t !== 'DEDENT') out.push({ t: 'NEWLINE', v: '', line, col, end: col }); out.push({ t: 'INDENT', v: '', line, col, end: col + 1 }); if (!depth) braceTk = { line, col }; depth++; i++; continue; }
        if (c === '}') { if (!depth) throw new CSError('this } has no { before it', line, col, col + 1); if (!['NEWLINE', 'INDENT', 'DEDENT'].includes(last().t)) out.push({ t: 'NEWLINE', v: '', line, col, end: col }); out.push({ t: 'DEDENT', v: '', line, col, end: col + 1 }); depth--; i++; continue; }
        if (c === ';') { if (last() && !['NEWLINE', 'INDENT', 'DEDENT'].includes(last().t)) out.push({ t: 'NEWLINE', v: '', line, col, end: col + 1 }); i++; continue; }
        if (c === '"' || c === "'") {
          let j = i + 1, s = '';
          while (j < text.length && text[j] !== c) { if (text[j] === '\\' && j + 1 < text.length) { j++; s += text[j] === 'n' ? '\n' : text[j]; } else s += text[j]; j++; }
          if (j >= text.length) throw new CSError(`this text is missing its closing ${c}`, line, col, text.length + 1);
          out.push({ t: 'STR', v: s, line, col, end: j + 2 }); i = j + 1; continue;
        }
        if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(text[i + 1] || ''))) {
          const m = /^(\d+\.?\d*|\.\d+)/.exec(text.slice(i));
          if (/[A-Za-z_]/.test(text[i + m[0].length] || '')) throw new CSError('a name cannot start with a number', line, col, col + m[0].length + 1);
          out.push({ t: 'NUM', v: parseFloat(m[0]), line, col, end: col + m[0].length }); i += m[0].length; continue;
        }
        if (/[A-Za-z_]/.test(c)) {
          const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i))[0], w = m.toLowerCase(), prev = out[out.length - 1];
          if ((w === 'elseif' || w === 'elsif') ) { out.push({ t: 'KW', v: 'elif', line, col, end: col + m.length }); i += m.length; continue; }
          if (w === 'if' && prev && prev.t === 'KW' && prev.v === 'else' && prev.line === line) { prev.v = 'elif'; prev.end = col + m.length; i += m.length; continue; }   // else if → elif
          if (w === 'then') { out.push({ t: 'OP', v: ':', line, col, end: col + m.length }); i += m.length; continue; }                // if see("cone") then  → :
          if (w === 'equals' || w === 'is') { out.push({ t: 'OP', v: '==', line, col, end: col + m.length, word: true }); i += m.length; continue; } // count("cone") is 3
          if (w === 'not' && prev && prev.word && prev.line === line) { prev.v = '!='; prev.word = false; prev.end = col + m.length; i += m.length; continue; }   // is not → !=
          out.push({ t: KEYWORDS.has(w) ? 'KW' : 'NAME', v: w, line, col, end: col + m.length }); i += m.length; continue;
        }
        const word = text.startsWith('&&', i) || text.startsWith('||', i) ? 2 : (c === '&' || c === '|' || (c === '!' && text[i + 1] !== '=')) ? 1 : 0;
        if (word) { out.push({ t: 'KW', v: c === '&' ? 'and' : c === '|' ? 'or' : 'not', line, col, end: col + word }); i += word; continue; }
        const op = OPS.find(o => text.startsWith(o, i));
        if (op) { out.push({ t: 'OP', v: op === '===' ? '==' : op, line, col, end: col + op.length }); i += op.length; continue; }
        throw new CSError(`"${c}" is not allowed here`, line, col, col + 1);
      }
      if (!['NEWLINE', 'INDENT', 'DEDENT'].includes(last()?.t)) out.push({ t: 'NEWLINE', v: '', line, col: text.length + 1, end: text.length + 2 });
    });
    if (depth) throw new CSError('a { is missing its closing }', braceTk.line, braceTk.col, braceTk.col + 1);
    while (stack.length > 1) { stack.pop(); out.push({ t: 'DEDENT', v: '', line: lastLine, col: 1, end: 2 }); }
    out.push({ t: 'EOF', v: '', line: lastLine, col: 1, end: 2 });
    return out;
  }

  Object.assign(CS, { tokenize, KEYWORDS });
  if (typeof module !== 'undefined' && module.exports) module.exports = CS;
})(typeof globalThis !== 'undefined' ? globalThis : this);
