// Converter of the DBE BASIC keywords (engine/dbebasic.s, docs/dbebasic.md) into plain BASIC 7 for Blitz!
// (docs/specs/B1-basic-extension.md section 7, phase B1b). No DOM, no fs.
//
// It works on the listing TEXT (before VDC-BASIC's blitzprep.py and bastok.py) and gives a listing in which every DBE
// keyword is replaced by POKEs into the parameter block $0C00, `sys 3331,f,x,y` (DINIT: `sys 3328`) and
// `rreg za,zx,zy` (as far as the results may be read), with exactly the semantics of the extension:
//   - all parameters are evaluated before the first POKE (an argument that reads memory goes to a helper variable first),
//   - P0-P3 a keyword does not list keep their value, X and Y are 0 when not parameters, defaults as the descriptors of
//     dbebasic.s (DGEOM origin 65535, DSOUND voice 3, the rest 0; DAMDRAW vram / attr, DLIB p0-p3 and DOBJ fields: keep),
//   - DERR(0) / DRX(0) / DRY(0) -> za / zx / zy, DPAR(n) -> (peek(3072+2n)+256*peek(3073+2n)) (constant n folded),
//   - DCELL(c) is called in front of its statement (as blitzprep.py hoists VMD / RGD); the last DCELL of a statement
//     leaves its value in zx, earlier ones in helper variables z0 ... z9,
//   - DOBJN / DOBJ: POKEs only, DLIB: raw call,
//   - an empty optional parameter (B1-12: `dobj g,c,,,ph`) is not given: its default, or the slot / field keeps its value.
// 16-bit values are split as `poke a+1,v*.00390625:poke a,v-256*peek(a+1)` (.00390625 = 1/256 exactly; POKE truncates;
// exact for 0 ... 65535 and fractions, interpreted and under Blitz!; B1b measured the form with /256, the B1c follow-up
// the multiplication, which is faster under Blitz!); constants are folded to bytes. The DOBJ address helper is an
// integer variable (z0%: 3153 ... 3243). The RREG behind a lib call keeps only the results that may be read (prunable()).
//
// Keywords are found with the same longest-match tokeniser as VDC-BASIC's bastok.py (strings, REM and DATA are never
// converted). Refused (ConvertError with the line number): a listing that uses the names za, zx, zy, z0 ... z9, a DCELL
// in the THEN / ELSE part of its statement, in a DO or DEF statement, or behind a result function it would overtake,
// a DBE statement keyword that does not start a statement, wrong parameter counts, constants out of range, functions
// without a bracket, and converted lines longer than 250 bytes.
//
// API: parseTokenFile(text [, map]) -> Map(WORD -> hex bytes); convert(text, {tokens, prune = true}) -> {text, lines:
// [numbers of the converted lines], dropped / partial: RREGs left out / shortened (prune false: every RREG complete)}; uses(text, {tokens}) -> numbers of the lines with DBE keywords; STATEMENTS, FUNCTIONS (keyword tables, the test compares them with dbebasic.s).

export class ConvertError extends Error {
  constructor(line, msg) { super(`line ${line}: ${msg}`); this.line = line; this.name = 'ConvertError'; }
}

/** Token file in C64 Studio format (as bastok.py reads it) -> Map(WORD -> hex string); GO is added as bastok.py does. */
export function parseTokenFile(text, toks = new Map()) {
  let header = false;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === 'ExOpcodes') break;
    if (!header) { header = line.startsWith('Token;'); continue; }
    if (!line || line.startsWith('#')) continue;
    const [w, b] = line.split(';');
    const word = w.toUpperCase(), hex = b.toLowerCase();
    if (toks.has(word) && toks.get(word) !== hex) throw new Error(`token file: ${word} already defined as ${toks.get(word)}`);
    toks.set(word, hex);
  }
  toks.set('GO', 'cb');
  return toks;
}

const PB = 3072;                        // parameter block $0C00
const OBJN = 3152, OBJL = 3153;         // $0C50 object count, $0C51 object list (6 bytes per object)
const MAXOBJ = 16;
const KEEP = 'keep';

/** Statements: [keyword, function (number, or 'init' / 'objn' / 'obj' / 'lib'), required, slots [[slot, default]...]]
 *  in token order ($FE50 ...); slot P0-P3 / X / Y / F, default for optional parameters (number or KEEP). */
export const STATEMENTS = [
  ['DINIT', 'init', 0, []],
  ['DMAP', 1, 1, [['P0'], ['P1', 0], ['X', 0]]],
  ['DGEOM', 12, 1, [['P0'], ['P1', 65535]]],
  ['DSCREEN', 15, 3, [['P0'], ['P1'], ['X'], ['P2', 0], ['P3', 0]]],
  ['DSPRITES', 9, 2, [['X'], ['P0'], ['P1', 0]]],
  ['DRES', 21, 1, [['P0']]],
  ['DAMINIT', 17, 1, [['X'], ['Y', 0], ['P0', 0]]],
  ['DSOUND', 20, 1, [['X'], ['Y', 3]]],
  ['DSETPOS', 2, 2, [['P0'], ['X']]],
  ['DMOVE', 3, 1, [['X']]],
  ['DVIEW', 4, 0, [['X', 0], ['Y', 0]]],
  ['DAMDRAW', 18, 2, [['X'], ['Y'], ['P0', KEEP], ['P1', KEEP]]],
  ['DSETCELL', 6, 2, [['P0'], ['X']]],
  ['DSETITEM', 16, 2, [['P0'], ['X'], ['Y', 0]]],
  ['DITEM', 10, 2, [['X'], ['Y']]],
  ['DVCOPY', 19, 4, [['X'], ['P0'], ['P1'], ['P2']]],
  ['DOBJN', 'objn', 1, [['P0']]],
  ['DOBJ', 'obj', 2, [['P0'], ['P1'], ['P2', KEEP], ['P3', KEEP], ['X', KEEP], ['Y', KEEP]]],
  ['DLIB', 'lib', 1, [['F'], ['X', 0], ['Y', 0], ['P0', KEEP], ['P1', KEEP], ['P2', KEEP], ['P3', KEEP]]],
];
export const FUNCTIONS = ['DERR', 'DRX', 'DRY', 'DPAR', 'DCELL'];
const STAT = new Map(STATEMENTS.map((s) => [s[0], s]));
const RESULT = new Set(['DERR', 'DRX', 'DRY', 'DPAR']);
const REG = { DERR: 'za', DRX: 'zx', DRY: 'zy' };
const RESERVED = new Set(['ZA', 'ZX', 'ZY', ...Array.from({ length: 10 }, (_, i) => `Z${i}`)]);
const RRET = 'rregza,zx,zy';

// ------------------------------------------------------------------ tokeniser (bastok.py's tokenize_line)
/** Tokens of a line body: {t: 'kw' (w = word), 'str', 'rem', 'data' (one character of a DATA statement), 'sp', 'ch'
 *  (c = character), s, e (positions in body), n (bytes in the PRG)}. */
function lex(body, toks, maxlen) {
  const out = [], up = body.toUpperCase();
  let i = 0, data = false;
  while (i < up.length) {
    const c = up[i];
    if (c === '"') {
      let j = i + 1, n = 1;
      while (j < up.length && up[j] !== '"') {
        if (up[j] === '{') { const k = up.indexOf('}', j); j = k < 0 ? up.length : k + 1; } else j++;
        n++;
      }
      if (j < up.length) { j++; n++; }
      out.push({ t: 'str', s: i, e: j, n });
      i = j;
      continue;
    }
    if (data) {
      if (c === ':') data = false;
      out.push(c === ':' ? { t: 'ch', c, s: i, e: i + 1, n: 1 } : { t: 'data', s: i, e: i + 1, n: 1 });
      i++;
      continue;
    }
    if (c === ' ') { out.push({ t: 'sp', s: i, e: i + 1, n: 1 }); i++; continue; }
    let hit = null;
    for (let n = Math.min(maxlen, up.length - i); n > 0; n--) {
      if (toks.has(up.slice(i, i + n))) { hit = up.slice(i, i + n); break; }
    }
    if (hit) {
      out.push({ t: 'kw', w: hit, s: i, e: i + hit.length, n: toks.get(hit).length / 2 });
      i += hit.length;
      if (hit === 'REM') { out.push({ t: 'rem', s: i, e: up.length, n: up.length - i }); i = up.length; }
      else if (hit === 'DATA') data = true;
      continue;
    }
    out.push({ t: 'ch', c, s: i, e: i + 1, n: 1 });
    i++;
  }
  return out;
}

const isAlnum = (c) => /[A-Za-z0-9]/.test(c);

/** Variable names of a token list (letters / digits not part of a keyword, spaces skipped as the ROM does), upper case. */
function names(T) {
  const out = [];
  for (let i = 0; i < T.length; i++) {
    if (T[i].t !== 'ch' || !/[A-Z]/.test(T[i].c)) continue;
    if (i > 0 && T[i - 1].t === 'ch' && isAlnum(T[i - 1].c)) continue;   // inside a number like 1E5
    let n = T[i].c, j = i + 1;
    for (; j < T.length; j++) {
      if (T[j].t === 'sp') continue;
      if (T[j].t !== 'ch' || !isAlnum(T[j].c)) break;
      n += T[j].c;
    }
    out.push(n);
    i = j - 1;
  }
  return out;
}

/** Numbers of the lines that use a DBE keyword (outside strings, REM, DATA). */
export function uses(text, { tokens } = {}) {
  const maxlen = Math.max(...[...tokens.keys()].map((w) => w.length));
  const out = [];
  for (const raw of text.split('\n')) {
    const m = /^\s*(\d+)\s*(.*?)\r?$/.exec(raw);
    if (m && lex(m[2], tokens, maxlen).some((t) => t.t === 'kw' && (STAT.has(t.w) || FUNCTIONS.includes(t.w)))) out.push(parseInt(m[1], 10));
  }
  return out;
}

// ------------------------------------------------------------------ result liveness (which RREG can be dropped)
// A converted lib call ends with `rreg za,zx,zy` only where DERR(0) / DRX(0) / DRY(0) may read its A / X / Y. The rule
// (docs/specs/B1-basic-extension.md, "B1c follow-up"): a backward liveness analysis of the three results over the
// statements ("nodes": the segments between colons) of the whole program; a statement's RREG is dropped when no result
// read is reachable from behind the call before another DBE lib call. Every read then still sees the values of the last
// call executed in front of it (that call keeps its RREG, because the read is reachable from it). Conservative throughout:
//   - flow: the next statement (none behind GOTO / RETURN / END / STOP / RUN / RESUME at the start of a statement);
//     an IF also reaches every ELSE part behind it in its line and the next line; a statement that starts with ELSE runs
//     only when an IF jumps to it, reached in any other way it skips to the next line; GOTO / THEN n / ELSE n /
//     ON ... GOTO targets;
//     every TRAP target is reachable from every statement; DO / LOOP / EXIT reach behind every LOOP / DO;
//   - NEXT loops back behind the FORs it can belong to (forStacks(): the possible FOR stacks of BASIC, per subroutine
//     level; unknown: behind every FOR);
//   - GOSUB: the reads of the subroutine up to its RETURN (summary "A", computed with RETURN reaching nothing) plus the
//     statement behind the GOSUB; a RETURN reaches behind every GOSUB of the program;
//   - a statement that starts with a DBE lib call (also behind its leading ELSE) (or contains a DCELL, which runs in front of the statement and always
//     keeps its RREG: its value is zx) kills the results; one behind THEN / ELSE does not;
//   - give up (keep every RREG) on RESUME, COLLISION, BEGIN / BEND, a GOTO / GOSUB without a line number, or a result
//     read inside a DEF statement.
const RBIT = { DERR: 1, DRX: 2, DRY: 4 };
const CALLF = (w) => STAT.has(w) && STAT.get(w)[1] !== 'objn' && STAT.get(w)[1] !== 'obj';

/** The FOR a NEXT loops back to (n.back of every NEXT node): forward analysis of the possible FOR stacks of BASIC (frames
 *  of one subroutine level: a NEXT never searches below a GOSUB frame, a RETURN drops the frames above it, so a GOSUB
 *  passes the stack on unchanged and a subroutine starts with an empty one). A FOR drops an open loop of its variable and
 *  everything above it and pushes itself (behind THEN: maybe not); a NEXT loops back to the top FOR (NEXT v: the one of v)
 *  with the stack up to that FOR, and goes on to the next statement without it. Unknown (TRAP target, DO loops in the program, too many stacks): every FOR. */
function forStacks(nodes, fors, unknown, trapNodes, sk) {
  const TOP = 'T', MAXD = 8, MAXS = 64;
  const st = new Array(nodes.length).fill(null);
  const work = [];
  const add = (i, v) => {
    if (i < 0) return;
    const old = st[i];
    let nv;
    if (old === TOP || v === TOP) nv = TOP;
    else { nv = new Set(old || []); for (const x of v) nv.add(x); if (nv.size > MAXS) nv = TOP; }
    if (nv === TOP ? old === TOP : (old && old.size === nv.size)) return;
    st[i] = nv;
    work.push(i);
  };
  for (const n of nodes) n.back = new Set();
  if (!nodes.length) return;
  add(sk(0), new Set(['']));
  for (const n of nodes) for (const g of n.subs) add(g, new Set(['']));
  for (const t of trapNodes) add(t, TOP);
  if (unknown) for (let i = 0; i < nodes.length; i++) add(i, TOP);
  const key = (a) => a.join(',');
  while (work.length) {
    const i = work.pop(), n = nodes[i], v = st[i];
    let out = v;
    const back = [];                                      // [FOR node, stack] of the loop backs (only to behind that FOR)
    if (v === TOP) { if (n.isNext) for (const f of fors) { n.back.add(f); back.push([f, TOP]); } }
    else if (n.isFor || n.isNext) {
      out = new Set();
      for (const k of v) {
        const a = k ? k.split(',').map(Number) : [];
        if (n.isFor) {
          if (n.forCond) out.add(k);
          const j = a.findIndex((f) => nodes[f].forVar === n.forVar);
          const b = j < 0 ? a : a.slice(0, j);
          if (b.length >= MAXD) { out = TOP; break; }
          out.add(key([...b, i]));
        } else {
          let cur = a;
          for (const vn of (n.nextVars.length ? n.nextVars : [''])) {
            let j = cur.length - 1;
            if (vn) while (j >= 0 && nodes[cur[j]].forVar !== vn) j--;
            if (j < 0) { cur = null; break; }             // NEXT without FOR: an error (TRAP)
            n.back.add(cur[j]);
            back.push([cur[j], new Set([key(cur.slice(0, j + 1))])]);
            cur = cur.slice(0, j);                        // the loop ends
          }
          if (cur) out.add(key(cur));
        }
      }
    }
    for (const s of n.flow) add(s, out);
    for (const [f, b] of back) add(sk(nodes[f].fall), b);
  }
}

/** Map "line index:segment index" -> results (bits 1 za, 2 zx, 4 zy) that may be read behind the lib call of that statement
 *  (lines: [{ln, body}]); a statement not in the map keeps the whole RREG. */
function prunable(lines, L) {
  const nodes = [], first = new Map(), lineStart = [];
  lines.forEach(({ ln, body }, li) => {
    lineStart.push(nodes.length);
    if (!first.has(+ln)) first.set(+ln, nodes.length);
    segments(body, L).forEach((seg, si) => nodes.push({ li, si, T: L(seg).filter((t) => t.t !== 'sp') }));
  });
  lineStart.push(nodes.length);
  const none = new Map();
  const fors = [], dos = [], loops = [], gosubNodes = [], traps = [];
  const digit = (T, j) => j < T.length && T[j].t === 'ch' && /[0-9]/.test(T[j].c);
  const num = (T, j) => {                               // line number at token j: [number, next j] or null
    if (!digit(T, j)) return null;
    let s = '';
    for (; digit(T, j); j++) s += T[j].c;
    return [parseInt(s, 10), j];
  };
  const lineList = (T, j) => {                         // n [, n ...] behind GOTO / GOSUB
    const out = [];
    for (;;) {
      const r = num(T, j);
      if (!r) return null;
      out.push(r[0]);
      j = r[1];
      if (!(j < T.length && T[j].t === 'ch' && T[j].c === ',')) return out;
      j++;
    }
  };
  for (const [i, n] of nodes.entries()) {
    const T = n.T, kw = (j) => T[j] && T[j].t === 'kw' && T[j].w;
    n.reads = 0; n.kill = false; n.dcell = false; n.call = false; n.cond = false; n.go = []; n.sub = []; n.ret = false;
    n.fall = i + 1 < nodes.length ? i + 1 : -1;
    n.nextLine = lineStart[n.li + 1] < nodes.length ? lineStart[n.li + 1] : -1;
    const k0 = kw(0);
    n.noFall = ['GOTO', 'GO', 'RETURN', 'END', 'STOP', 'RUN', 'RESUME'].includes(k0);
    let afterThen = false;
    for (let j = 0; j < T.length; j++) {
      const w = kw(j);
      if (!w) continue;
      if (RBIT[w]) n.reads |= RBIT[w];
      else if (w === 'DCELL') { n.dcell = true; n.kill = true; }
      else if (CALLF(w)) { n.call = true; n.cond = afterThen; if (!afterThen) n.kill = true; }
      else if (w === 'IF') n.if = true;
      else if (w === 'THEN' || w === 'ELSE') {
        if (j === 0) n.isElse = true;                     // an ELSE part: runs only when its IF is false
        else afterThen = true;
        const r = num(T, j + 1);
        if (r) n.go.push(r[0]);
      } else if (w === 'GOTO' || w === 'GOSUB' || (w === 'GO' && kw(j + 1) === 'TO')) {
        const l = lineList(T, w === 'GO' ? j + 2 : j + 1);
        if (!l) return none;
        (w === 'GOSUB' ? n.sub : n.go).push(...l);
      } else if (w === 'RUN') {
        const r = num(T, j + 1);
        if (r) n.go.push(r[0]);
        else if (!(T[j + 1] && T[j + 1].t === 'str')) n.goNode = 0;
      } else if (w === 'TRAP') { const r = num(T, j + 1); if (r) traps.push(r[0]); }
      else if (w === 'RETURN') n.ret = true;
      else if (w === 'FOR') { n.isFor = true; n.forCond = afterThen; let v = ''; for (let k = j + 1; k < T.length && T[k].t === 'ch' && /[A-Z0-9%]/.test(T[k].c); k++) v += T[k].c; n.forVar = v.slice(0, 2); }
      else if (w === 'NEXT') {
        n.isNext = true;
        const vs = [];
        let v = '';
        for (let k = j + 1; k < T.length && T[k].t === 'ch'; k++) {
          if (T[k].c === ',') { vs.push(v); v = ''; } else v += T[k].c;
        }
        if (v) vs.push(v);
        n.nextVars = vs.map((x) => x.slice(0, 2));
      } else if (w === 'DO') n.isDo = true;
      else if (w === 'LOOP') n.isLoop = true;
      else if (w === 'EXIT') n.isExit = true;
      else if (['RESUME', 'COLLISION', 'BEGIN', 'BEND'].includes(w)) return none;
      else if (w === 'DEF' && T.some((t) => t.t === 'kw' && RBIT[t.w])) return none;
    }
    if (n.isFor) fors.push(i);
    if (n.isDo) dos.push(i);
    if (n.isLoop) loops.push(i);
    if (n.sub.length) gosubNodes.push(i);
  }
  // an ELSE part is entered only from its IF; reached in any other way, ELSE skips the rest of the line
  const sk = (k) => (k >= 0 && nodes[k].isElse ? sk(nodes[k].nextLine) : k);
  const at = (l) => (first.has(l) ? sk(first.get(l)) : -1);   // a missing line is an error (TRAP)
  const retPts = gosubNodes.map((i) => sk(nodes[i].fall)).filter((s) => s >= 0);
  const trapNodes = traps.map(at).filter((s) => s >= 0);
  for (const [i, n] of nodes.entries()) {
    const s = new Set();
    if (!n.noFall) s.add(sk(n.fall));
    if (n.if) {                                         // false: an ELSE part behind it in the line, or the next line
      for (let k = i + 1; k < lineStart[n.li + 1]; k++) if (nodes[k].isElse) s.add(k);
      s.add(sk(n.nextLine));
    }
    for (const l of n.go) s.add(at(l));
    if (n.goNode === 0) s.add(sk(0));
    if (n.isLoop) for (const d of dos) s.add(sk(nodes[d].fall));
    if (n.isDo || n.isExit) for (const d of loops) s.add(sk(nodes[d].fall));
    s.delete(-1);
    n.flow = [...s];
    n.subs = n.sub.map(at).filter((x) => x >= 0);
  }
  forStacks(nodes, fors, dos.length > 0, trapNodes, sk);
  for (const n of nodes) {
    const s = new Set(n.flow);
    if (n.isNext) for (const f of n.back) s.add(sk(nodes[f].fall));
    for (const t of trapNodes) s.add(t);
    s.delete(-1);
    n.succ = [...s];
  }
  // A: reads up to the RETURN of the current subroutine level; B: reads anywhere behind (RETURN: behind every GOSUB)
  const solve = (full, A) => {
    const inn = new Array(nodes.length).fill(0), out = new Array(nodes.length).fill(0);
    for (let ch = true; ch;) {
      ch = false;
      for (let i = nodes.length - 1; i >= 0; i--) {
        const n = nodes[i];
        let o = 0;
        for (const s of n.succ) o |= inn[s];
        for (const g of n.subs) o |= (A || inn)[g];
        if (n.ret && full) for (const r of retPts) o |= inn[r];
        const v = n.dcell ? 0 : n.kill ? n.reads : n.reads | o;   // DCELL runs first; a call reads its arguments first
        if (o !== out[i] || v !== inn[i]) { out[i] = o; inn[i] = v; ch = true; }
      }
    }
    return { inn, out };
  };
  const A = solve(false, null).inn;
  const B = solve(true, A);
  const live = new Map();
  nodes.forEach((n, i) => { if (n.call) live.set(`${n.li}:${n.si}`, B.out[i]); });
  return live;
}

// ------------------------------------------------------------------ converter
export function convert(text, { tokens, prune = true } = {}) {
  if (!(tokens instanceof Map)) throw new Error('convert: tokens (Map from parseTokenFile) missing');
  for (const w of [...STATEMENTS.map((s) => s[0]), ...FUNCTIONS]) if (!tokens.has(w)) throw new Error(`convert: token ${w} missing (engine/dbebasic.txt)`);
  const maxlen = Math.max(...[...tokens.keys()].map((w) => w.length));
  const L = (s) => lex(s, tokens, maxlen);
  const raws = text.split('\n'), prog = [];
  for (const [ri, raw] of raws.entries()) {
    if (!raw.trim() || raw.trimStart().startsWith('#')) continue;
    const m = /^\s*(\d+)\s*(.*?)\r?$/.exec(raw);
    if (!m) throw new ConvertError('?', `no line number: ${raw}`);
    prog.push({ ri, ln: m[1], body: m[2] });
  }
  const live = prune ? prunable(prog, L) : new Map();
  const lines = [...raws], conv = [];
  let dropped = 0, partial = 0;
  prog.forEach(({ ri, ln, body }, li) => {
    const T = L(body);
    for (const n of names(T)) if (RESERVED.has(n.slice(0, 2))) throw new ConvertError(ln, `uses the name ${n.toLowerCase()} (za, zx, zy, z0 ... z9 are reserved for the DBE converter)`);
    if (!T.some((t) => t.t === 'kw' && (STAT.has(t.w) || FUNCTIONS.includes(t.w)))) return;
    const out = segments(body, L).map((seg, si) => {
      const k = `${li}:${si}`, regs = live.has(k) ? live.get(k) : 7;
      if (regs === 0) dropped++; else if (regs !== 7) partial++;
      return convertSegment(seg, ln, L, regs);
    }).join(':');
    const len = L(out).reduce((a, t) => a + t.n, 0);
    if (len > 250) throw new ConvertError(ln, `converted line has ${len} bytes (max. 250): split the line`);
    lines[ri] = `${ln} ${out}`;
    conv.push(parseInt(ln, 10));
  });
  return { text: lines.join('\n'), lines: conv, dropped, partial };
}

/** Splits a line body at the colons between statements (not in strings, REM, DATA contents). */
function segments(body, L) {
  const out = [];
  let a = 0;
  for (const t of L(body)) if (t.t === 'ch' && t.c === ':') { out.push(body.slice(a, t.s)); a = t.e; }
  out.push(body.slice(a));
  return out;
}

/** Replaces s[a, b) by txt; a space keeps the replacement from merging with neighbouring letters into another word. */
function splice(s, a, b, txt) {
  const l = a > 0 && isAlnum(s[a - 1]) && isAlnum(txt[0]) ? ' ' : '';
  const r = b < s.length && isAlnum(s[b]) && isAlnum(txt[txt.length - 1]) ? ' ' : '';
  return s.slice(0, a) + l + txt + r + s.slice(b);
}

/** DBE function calls of a token list: {w, s, a (argument start), b (argument end), e}. */
function calls(T, s, ln) {
  const out = [];
  T.forEach((t, i) => {
    if (t.t !== 'kw' || !FUNCTIONS.includes(t.w)) return;
    let j = i + 1;
    while (j < T.length && T[j].t === 'sp') j++;
    if (j >= T.length || T[j].t !== 'ch' || T[j].c !== '(') throw new ConvertError(ln, `${t.w} needs an argument in brackets (${t.w}(0))`);
    let d = 0, k = j;
    for (; k < T.length; k++) {
      if (T[k].t !== 'ch') continue;
      if (T[k].c === '(') d++;
      else if (T[k].c === ')' && --d === 0) break;
    }
    if (k >= T.length) throw new ConvertError(ln, `${t.w}: unbalanced brackets`);
    out.push({ w: t.w, s: t.s, a: T[j].e, b: T[k].s, e: T[k].e });
  });
  return out;
}

/** Innermost (no other call of the list inside its argument), leftmost call of the list. */
const innermost = (cs, all = cs) => cs.find((c) => !all.some((o) => o !== c && o.s >= c.a && o.e <= c.b));

/** Context of one statement: helper variables z0 ... z9. */
class Ctx {
  constructor(ln, L, regs = 7) { this.ln = ln; this.L = L; this.hn = 0; this.regs = regs; }
  /** RREG of the statement's lib call: only the results that may be read (none: no RREG; `rreg,zx`: X only). */
  rreg() {
    if (this.regs === 7) return [RRET];
    if (!this.regs) return [];
    const v = ['za', 'zx', 'zy'].map((r, i) => (this.regs & (1 << i) ? r : ''));
    while (!v[v.length - 1]) v.pop();
    return [`rreg${v.join(',')}`];
  }
  helper() {
    if (this.hn > 9) throw new ConvertError(this.ln, 'more than ten DBE helper variables in one statement');
    return `z${this.hn++}`;
  }
  err(msg) { return new ConvertError(this.ln, msg); }
}

const NUM = /^\s*(\d+\.?\d*|\.\d+)\s*$/;
/** Value of a numeric constant (truncated as BASIC's integer conversion does) or null. */
const constOf = (a) => (NUM.test(a) ? Math.floor(parseFloat(a)) : null);
/** A plain scalar variable (not an array element, no keyword inside). */
function isVar(a, ctx) {
  const s = a.trim();
  if (!/^[A-Za-z][A-Za-z0-9]*%?$/.test(s)) return false;
  return ctx.L(s).every((t) => t.t === 'ch');
}
/** Does the expression read memory (PEEK, also through DPAR, or a user function / USR)? */
const readsMem = (a, ctx) => ctx.L(a).some((t) => t.t === 'kw' && (t.w === 'PEEK' || t.w === 'FN' || t.w === 'USR'));

/** One statement; regs: the results its lib call must keep (prunable(); 7 = all). */
function convertSegment(seg, ln, L, regs = 7) {
  const ctx = new Ctx(ln, L, regs);
  let s = seg;
  const pre = [];
  const first = () => L(s).find((t) => t.t !== 'sp');
  const thenAt = (T) => { const t = T.find((x) => x.t === 'kw' && (x.w === 'THEN' || x.w === 'ELSE')); return t ? t.s : Infinity; };
  // 1. DCELL calls go in front of the statement, innermost first (evaluation order)
  for (;;) {
    const T = L(s), cs = calls(T, s, ln), dc = cs.filter((c) => c.w === 'DCELL');
    if (!dc.length) break;
    const c = innermost(dc);
    if (c.s > thenAt(T)) throw ctx.err('DCELL in the THEN / ELSE part of an IF: assign it to a variable in front of the IF');
    const f = first();
    if (f.t === 'kw' && (f.w === 'DO' || f.w === 'DEF')) throw ctx.err(`DCELL in a ${f.w} statement (it would be evaluated only once)`);
    if (cs.some((o) => RESULT.has(o.w) && o.e <= c.s)) throw ctx.err('a result function (DERR, DRX, DRY, DPAR) in front of a DCELL in the same statement: the converted DCELL would run first');
    const arg = convertFuncs(s.slice(c.a, c.b), ctx);
    const name = dc.length > 1 ? ctx.helper() : 'zx';
    const hs = [], ps = [];
    wordWrite(PB, arg, ctx, hs, ps);
    pre.push(...hs, ...ps, 'sys3331,5,0,0', RRET, ...(name === 'zx' ? [] : [`${name}=zx`]));
    s = splice(s, c.s, c.e, name);
  }
  // 2. result functions
  s = convertFuncs(s, ctx);
  // 3. a DBE statement (at the start of the segment or behind THEN / ELSE)
  const T = L(s);
  T.forEach((t, i) => {
    if (t.t !== 'kw' || !STAT.has(t.w)) return;
    let j = i - 1;
    while (j >= 0 && T[j].t === 'sp') j--;
    if (j >= 0 && !(T[j].t === 'kw' && (T[j].w === 'THEN' || T[j].w === 'ELSE'))) throw ctx.err(`${t.w} does not start a statement`);
    const rest = T.slice(i + 1);
    const bad = rest.find((x) => x.t === 'rem' || (x.t === 'kw' && ['THEN', 'ELSE', 'REM', 'DATA'].includes(x.w)));
    if (bad) throw ctx.err(`${t.w}: ${bad.t === 'rem' ? 'REM' : bad.w} inside the statement (put a colon in front of it)`);
    if (rest.some((x) => x.t === 'kw' && STAT.has(x.w))) throw ctx.err('two DBE statements without a colon');
    s = s.slice(0, t.s) + statement(t.w, s.slice(t.e), ctx).join(':');
  });
  return [...pre, s].join(':');
}

/** Replaces DERR / DRX / DRY / DPAR calls (innermost first). */
function convertFuncs(s, ctx) {
  for (;;) {
    const cs = calls(ctx.L(s), s, ctx.ln);
    if (!cs.length) return s;
    const c = innermost(cs);
    if (c.w === 'DCELL') throw ctx.err('DCELL inside a DCELL argument that cannot be hoisted');
    let txt;
    if (REG[c.w]) txt = REG[c.w];
    else {
      const a = s.slice(c.a, c.b), k = constOf(a);
      if (k !== null) {
        if (k > 3) throw ctx.err(`DPAR(${a.trim()}): n must be 0 ... 3`);
        txt = `(peek(${PB + 2 * k})+256*peek(${PB + 2 * k + 1}))`;
      } else {
        const n = isVar(a, ctx) ? a.trim() : `(${a.trim()})`;
        txt = `(peek(${PB}+2*${n})+256*peek(${PB + 1}+2*${n}))`;
      }
    }
    s = splice(s, c.s, c.e, txt);
  }
}

/** Top-level comma split of an argument list. */
function splitArgs(s, ctx) {
  const T = ctx.L(s);
  if (!T.some((t) => t.t !== 'sp')) return [];
  const out = [];
  let a = 0, d = 0;
  for (const t of T) {
    if (t.t === 'str') throw ctx.err('string argument of a DBE keyword');
    if (t.t !== 'ch') continue;
    if (t.c === '(') d++;
    else if (t.c === ')') d--;
    else if (t.c === ',' && d === 0) { out.push(s.slice(a, t.s)); a = t.e; }
  }
  out.push(s.slice(a));
  if (!out[out.length - 1].trim()) throw ctx.err('empty last parameter (a comma at the end)');
  return out.map((x) => x.trim());
}

/** 16-bit write of the expression arg to address addr (number or helper name): helper assignments to hs, POKEs to ps. */
function wordWrite(addr, arg, ctx, hs, ps) {
  const a1 = typeof addr === 'number' ? addr + 1 : `${addr}+1`;
  const k = constOf(arg);
  if (k !== null) {
    if (k > 65535) throw ctx.err(`${arg.trim()}: out of range 0 ... 65535`);
    ps.push(`poke${addr},${k & 255}`, `poke${a1},${k >> 8}`);
    return;
  }
  let v = arg.trim();
  if (!isVar(v, ctx)) { const h = ctx.helper(); hs.push(`${h}=${v}`); v = h; }
  ps.push(`poke${a1},${v}*.00390625`, `poke${addr},${v}-256*peek(${a1})`);
}

/** Byte parameter: folded constant (range checked), or the expression; max = upper limit of a constant. */
function byteArg(arg, ctx, max = 255) {
  const k = constOf(arg);
  if (k === null) return arg.trim();
  if (k > max) throw ctx.err(`${arg.trim()}: out of range 0 ... ${max}`);
  return String(k);
}

/** One DBE statement -> list of BASIC 7 statements. */
function statement(w, argText, ctx) {
  const [, f, req, slots] = STAT.get(w);
  const args = splitArgs(argText, ctx);
  if (args.length < req || args.length > slots.length) {
    throw ctx.err(`${w} takes ${req === slots.length ? req : `${req} ... ${slots.length}`} parameter(s), not ${args.length}`);
  }
  args.forEach((a, i) => { if (!a && i < req) throw ctx.err(`${w}: empty parameter ${i + 1} (only optional parameters may be left empty)`); });
  if (f === 'init') return ['sys3328', ...ctx.rreg()];
  if (f === 'objn') return [`poke${OBJN},${byteArg(args[0], ctx, MAXOBJ)}`];
  const hs = [], ps = [];
  if (f === 'obj') {
    let base;
    const k = constOf(args[0]);
    if (k !== null) {
      if (k >= MAXOBJ) throw ctx.err(`${args[0]}: object out of range 0 ... ${MAXOBJ - 1}`);
      base = OBJL + 6 * k;
    } else {
      base = `${ctx.helper()}%`;                        // integer helper: faster address arithmetic under Blitz! (B1c follow-up)
      hs.push(`${base}=${OBJL}+6*${isVar(args[0], ctx) ? args[0] : `(${args[0]})`}`);
    }
    const at = (o) => (typeof base === 'number' ? base + o : `${base}+${o}`);
    // fields set, dir, phase, flags: memory readers go to helpers first (everything is evaluated before the first POKE)
    const fields = args.slice(2).map((a) => {
      if (!a) return null;                              // empty: the field keeps its value
      const v = byteArg(a, ctx);
      if (constOf(v) === null && !isVar(v, ctx) && readsMem(v, ctx)) { const h = ctx.helper(); hs.push(`${h}=${v}`); return h; }
      return v;
    });
    wordWrite(base, args[1], ctx, hs, ps);
    fields.forEach((v, i) => { if (v !== null) ps.push(`poke${at(2 + i)},${v}`); });
    return [...hs, ...ps];
  }
  // lib call
  const val = { X: '0', Y: '0', F: String(f) };
  const words = [];                                     // [slot number, expression]
  slots.forEach(([slot, def], i) => {
    const given = i < args.length && args[i] !== '';    // an empty optional parameter = not given
    if (!given && def === KEEP) return;
    const a = given ? args[i] : String(def);
    if (slot[0] === 'P') words.push([+slot[1], a]);
    else val[slot] = byteArg(a, ctx);
  });
  for (const [p, a] of words) wordWrite(PB + 2 * p, a, ctx, hs, ps);
  if (ps.length) {                                      // X / Y / F evaluated after the POKEs: memory readers first
    for (const r of ['F', 'X', 'Y']) {
      const v = val[r];
      if (constOf(v) === null && !isVar(v, ctx) && readsMem(v, ctx)) { const h = ctx.helper(); hs.push(`${h}=${v}`); val[r] = h; }
    }
  }
  return [...hs, ...ps, `sys3331,${val.F},${val.X},${val.Y}`, ...ctx.rreg()];
}
