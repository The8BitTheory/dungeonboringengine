// Converter of the DBE BASIC keywords (engine/dbebasic.s, docs/dbebasic.md) into plain BASIC 7 for Blitz!
// (docs/specs/B1-basic-extension.md section 7, phase B1b). No DOM, no fs.
//
// It works on the listing TEXT (before VDC-BASIC's blitzprep.py and bastok.py) and gives a listing in which every DBE
// keyword is replaced by POKEs into the parameter block $0C00, `sys 3331,f,x,y` (DINIT: `sys 3328`) and
// `rreg za,zx,zy`, with exactly the semantics of the extension:
//   - all parameters are evaluated before the first POKE (an argument that reads memory goes to a helper variable first),
//   - P0-P3 a keyword does not list keep their value, X and Y are 0 when not parameters, defaults as the descriptors of
//     dbebasic.s (DGEOM origin 65535, DSOUND voice 3, the rest 0; DAMDRAW vram / attr, DLIB p0-p3 and DOBJ fields: keep),
//   - DERR(0) / DRX(0) / DRY(0) -> za / zx / zy, DPAR(n) -> (peek(3072+2n)+256*peek(3073+2n)) (constant n folded),
//   - DCELL(c) is called in front of its statement (as blitzprep.py hoists VMD / RGD); the last DCELL of a statement
//     leaves its value in zx, earlier ones in helper variables z0 ... z9,
//   - DOBJN / DOBJ: POKEs only, DLIB: raw call.
// 16-bit values are split as `poke a+1,v/256:poke a,v-256*peek(a+1)` (POKE truncates; exact for 0 ... 65535 and
// fractions, interpreted and under Blitz!; measured in B1b, spec "Result B1b"); constants are folded to bytes.
//
// Keywords are found with the same longest-match tokeniser as VDC-BASIC's bastok.py (strings, REM and DATA are never
// converted). Refused (ConvertError with the line number): a listing that uses the names za, zx, zy, z0 ... z9, a DCELL
// in the THEN / ELSE part of its statement, in a DO or DEF statement, or behind a result function it would overtake,
// a DBE statement keyword that does not start a statement, wrong parameter counts, constants out of range, functions
// without a bracket, and converted lines longer than 250 bytes.
//
// API: parseTokenFile(text [, map]) -> Map(WORD -> hex bytes); convert(text, {tokens}) -> {text, lines: [numbers of the
// converted lines]}; uses(text, {tokens}) -> numbers of the lines with DBE keywords; STATEMENTS, FUNCTIONS (keyword tables, the test compares them with dbebasic.s).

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

// ------------------------------------------------------------------ converter
export function convert(text, { tokens } = {}) {
  if (!(tokens instanceof Map)) throw new Error('convert: tokens (Map from parseTokenFile) missing');
  for (const w of [...STATEMENTS.map((s) => s[0]), ...FUNCTIONS]) if (!tokens.has(w)) throw new Error(`convert: token ${w} missing (engine/dbebasic.txt)`);
  const maxlen = Math.max(...[...tokens.keys()].map((w) => w.length));
  const L = (s) => lex(s, tokens, maxlen);
  const lines = [], conv = [];
  for (const raw of text.split('\n')) {
    if (!raw.trim() || raw.trimStart().startsWith('#')) { lines.push(raw); continue; }
    const m = /^\s*(\d+)\s*(.*?)\r?$/.exec(raw);
    if (!m) throw new ConvertError('?', `no line number: ${raw}`);
    const ln = m[1], T = L(m[2]);
    for (const n of names(T)) if (RESERVED.has(n.slice(0, 2))) throw new ConvertError(ln, `uses the name ${n.toLowerCase()} (za, zx, zy, z0 ... z9 are reserved for the DBE converter)`);
    if (!T.some((t) => t.t === 'kw' && (STAT.has(t.w) || FUNCTIONS.includes(t.w)))) { lines.push(raw); continue; }
    const body = convertLine(m[2], ln, L);
    const len = L(body).reduce((a, t) => a + t.n, 0);
    if (len > 250) throw new ConvertError(ln, `converted line has ${len} bytes (max. 250): split the line`);
    lines.push(`${ln} ${body}`);
    conv.push(parseInt(ln, 10));
  }
  return { text: lines.join('\n'), lines: conv };
}

/** Splits a line body at the colons between statements (not in strings, REM, DATA contents). */
function segments(body, L) {
  const out = [];
  let a = 0;
  for (const t of L(body)) if (t.t === 'ch' && t.c === ':') { out.push(body.slice(a, t.s)); a = t.e; }
  out.push(body.slice(a));
  return out;
}

function convertLine(body, ln, L) {
  return segments(body, L).map((seg) => convertSegment(seg, ln, L)).join(':');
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
  constructor(ln, L) { this.ln = ln; this.L = L; this.hn = 0; }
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

function convertSegment(seg, ln, L) {
  const ctx = new Ctx(ln, L);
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
  for (const x of out) if (!x.trim()) throw ctx.err('empty parameter');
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
  ps.push(`poke${a1},${v}/256`, `poke${addr},${v}-256*peek(${a1})`);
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
  if (f === 'init') return ['sys3328', RRET];
  if (f === 'objn') return [`poke${OBJN},${byteArg(args[0], ctx, MAXOBJ)}`];
  const hs = [], ps = [];
  if (f === 'obj') {
    let base;
    const k = constOf(args[0]);
    if (k !== null) {
      if (k >= MAXOBJ) throw ctx.err(`${args[0]}: object out of range 0 ... ${MAXOBJ - 1}`);
      base = OBJL + 6 * k;
    } else {
      base = ctx.helper();
      hs.push(`${base}=${OBJL}+6*${isVar(args[0], ctx) ? args[0] : `(${args[0]})`}`);
    }
    const at = (o) => (typeof base === 'number' ? base + o : `${base}+${o}`);
    // fields set, dir, phase, flags: memory readers go to helpers first (everything is evaluated before the first POKE)
    const fields = args.slice(2).map((a) => {
      const v = byteArg(a, ctx);
      if (constOf(v) === null && !isVar(v, ctx) && readsMem(v, ctx)) { const h = ctx.helper(); hs.push(`${h}=${v}`); return h; }
      return v;
    });
    wordWrite(base, args[1], ctx, hs, ps);
    fields.forEach((v, i) => ps.push(`poke${at(2 + i)},${v}`));
    return [...hs, ...ps];
  }
  // lib call
  const val = { X: '0', Y: '0', F: String(f) };
  const words = [];                                     // [slot number, expression]
  slots.forEach(([slot, def], i) => {
    const given = i < args.length;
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
  return [...hs, ...ps, `sys3331,${val.F},${val.X},${val.Y}`, RRET];
}
