#!/usr/bin/env node
// Array loader prototype (docs/analysis/array-loader-prototype.md): pre-filled BASIC arrays from a bank-1 resource,
// string elements pointing into the resource, in interpreted BASIC 7 and in Blitz!-compiled programs (VICE x128).
//
// Usage: node wire/proto/arrays/run.js [--blitz] [--variant create|romdim|dim] [--build-slots] [--port N] [--keep]
//   (--blitz --variant romdim --force: shows why romdim cannot work in Blitz!: exit code 219 = error 19 REDIM'D ARRAY)
//   create  the loader (loader.s, bank 1 $5000) appends ready-made array images at STREND. Blitz! dimensions every
//           array without DIM to 11 per dimension at the start: the loader removes that array and takes over its z*%
//           slot (--build-slots: the resource carries the slots of slots() instead, only needed for arrays that the
//           compiled code never uses)
//   romdim  (interpreted only) cp.s $1303 runs "NAME(d1,d2)" texts built from the resource through the DIM routine of the
//           BASIC 7 ROM; then the loader fills the arrays (found path)
//   dim     the program (template) reads the max indices from the resource with PEEK and runs its own DIM line; then the
//           loader fills the arrays (found path)
// The test program checks values, new scalars after the arrays (interpreted: the array area moves), a later DIM, string
// operations, garbage collection, assigning to a resource element, VMP (VDC-BASIC) with a resource string, CLR + reload,
// and a second loader call; exit code through the debug cartridge ($D7FF): 0 = all passed. At every checkpoint
// (SYS 4864,n) the monitor dumps the BASIC pointers, the array area and the resource (bank 1). Event driven (breakpoint
// on the checkpoint, the end is VICE's exit); the guard timeout only stops a hang. Port: --port, DBE_VICE_PORT (6640-6645).
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as vs from '../../../test/lib/vice.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..', '..');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const BLITZ = args.includes('--blitz');
const VARIANT = opt('variant', 'create');
const OUT = join(ROOT, 'build', 'proto-arrays', `${BLITZ ? 'blitz' : 'basic'}-${VARIANT}`);
const TMO = 180;
const NCP = BLITZ ? 9 : 10;                              // checkpoints the program passes
const RES = 0x6000;                                     // resource in bank 1
const hex = (v, n = 4) => v.toString(16).padStart(n, '0');
if (!['create', 'romdim', 'dim'].includes(VARIANT)) throw new Error(`unknown variant ${VARIANT}`);
if (BLITZ && VARIANT === 'romdim' && !args.includes('--force')) throw new Error('romdim is for interpreted BASIC only (no z*% slot)');

const run = (cmd, a, o = {}) => {
  const r = spawnSync(cmd, a, { encoding: 'utf8', ...o });
  if (r.error || r.status) { console.error(`Error (${r.error ? r.error.code : r.status}): ${cmd} ${a.join(' ')}\n${r.stdout || ''}${r.stderr || ''}`); process.exit(1); }
  return r;
};

// ------------------------------------------------------------------ test data
const NI = 12, NF = 4;                                   // is%(NI-1, NF-1), in$(NI-1)
const VAL = [];
for (let i = 0; i < NI; i++) for (let f = 0; f < NF; f++) VAL.push(((i * 7919 + f * 10477) % 65536) - 32768);
VAL[0] = -32768; VAL[NI * NF - 1] = 32767; VAL[5] = 0; VAL[6] = -1; VAL[7] = 1;
const val = (i, f) => VAL[i * NF + f];
const NAMES = ['fist', 'short sword', 'leather armour', 'potion of healing', 'iron key', 'gem of truth', 'scroll of light', '',
  'a very long item name that checks texts of more than forty characters in one array element', 'bone', 'x', 'ring of the north wind'];
const pet = (s) => [...s].map((c) => (c >= 'a' && c <= 'z' ? c.charCodeAt(0) - 32 : c.charCodeAt(0)));
const GUARD = 0xEE;                                      // the 2 spare bytes behind every text

/** Resource: "AR", n, dims table, entries (slot word + BASIC 7 array image), texts (+2 spare bytes each). */
function resource(slots) {
  const nm = (a, b, type) => type === '%' ? [a.charCodeAt(0) - 32 + 0x80, b.charCodeAt(0) - 32 + 0x80]
    : type === '$' ? [a.charCodeAt(0) - 32, b.charCodeAt(0) - 32 + 0x80] : [a.charCodeAt(0) - 32, b.charCodeAt(0) - 32];
  const dims = [NI - 1, NF - 1, NI - 1];
  const head = [0x41, 0x52, 2, dims.length, ...dims.flatMap((d) => [d & 255, d >> 8])];
  // is%: header name, size, 2 dims (stored last dimension first, counts hi/lo), elements hi/lo, first index fastest
  const isImg = [...nm('i', 's', '%'), 0, 0, 2, 0, NF, 0, NI];
  for (let f = 0; f < NF; f++) for (let i = 0; i < NI; i++) { const v = val(i, f) & 0xFFFF; isImg.push(v >> 8, v & 255); }
  isImg[2] = isImg.length & 255; isImg[3] = isImg.length >> 8;
  const inHdr = [...nm('i', 'n', '$'), 0, 0, 1, 0, NI];
  const inLen = inHdr.length + 3 * NI;
  inHdr[2] = inLen & 255; inHdr[3] = inLen >> 8;
  const entries = [slots.is & 255, slots.is >> 8, ...isImg, slots.in & 255, slots.in >> 8, ...inHdr];
  const elems = [], texts = [], textAt = [];
  let t = RES + head.length + entries.length + 3 * NI;
  for (const s of NAMES) {
    const b = pet(s);
    elems.push(b.length, b.length ? t & 255 : 0, b.length ? t >> 8 : 0);
    textAt.push(b.length ? t : 0);
    texts.push(...b, GUARD, GUARD);
    t += b.length + 2;
  }
  const bytes = [...head, ...entries, ...elems, ...texts];
  return { bytes, textAt, inElems: RES + head.length + entries.length };
}

// ------------------------------------------------------------------ test program
function program() {
  const L = [];
  const add = (s) => L.push(s);
  const loader = (eb) => `bank 1:sys 20480,${RES & 255},${RES >> 8}:rreg a,x,y:bank 15:if a<>0 then e=${eb}+a:goto 990`;
  const dimLine = (n) => `${n} bank 1:ni=peek(${RES + 4})+256*peek(${RES + 5}):nf=peek(${RES + 6})+256*peek(${RES + 7}):bank 15:dim is%(ni,nf),in$(ni)`;
  add('1 poke 57,0:poke 58,32:clr:trap 9000:e=0:x=0');
  add('10 bank 15:bload"aloader",b1,u8:bload"ares",b1,u8:bload"acp",b0,u8:if ds<>0 then e=90:goto 990');
  if (VARIANT === 'dim') add(dimLine(15));
  if (VARIANT === 'romdim') add(`15 bank 15:sys 4867,${RES & 255},${RES >> 8}`);
  add('18 sys 4864,0');
  add(`20 ${loader(100)}`);
  add(`22 if y<>${VARIANT === 'create' ? 2 : 0} then e=95:goto 990`);
  add('25 sys 4864,1:eb=10:gosub 500:if e then 990');
  add('40 aa=1:bb=2:cc$="abc"+"d":dd%=3:ee=4:ff$=in$(5):gg=5:if ff$<>in$(5) or cc$<>"abcd" then e=19:goto 990');
  add('45 sys 4864,2:eb=20:gosub 500:if e then 990');
  add(`50 dim zz%(20):zz%(20)=7:dim rf%(${NI - 1},${NF - 1}):restore 800:for i=0 to ${NI - 1}:for f=0 to ${NF - 1}:read v:rf%(i,f)=v:next:next`);
  add('52 if zz%(20)<>7 then e=30:goto 990');
  add('55 sys 4864,3:eb=40:gosub 500:if e then 990');
  add('60 restore 900:read n1$,n2$,n3$,n4$');
  add('61 s$=in$(1)+"/"+in$(2):if s$<>n1$+"/"+n2$ then e=51:goto 990');
  add('62 if left$(in$(3),3)<>left$(n3$,3) or mid$(in$(4),2,3)<>mid$(n4$,2,3) or len(in$(4))<>len(n4$) then e=52:goto 990');
  add('63 t$=in$(2):if t$<>n2$ then e=53:goto 990');
  add(`64 for i=0 to ${NI - 1}:print in$(i);:next:print`);
  add('70 for i=1 to 400:t$=in$(i and 7)+str$(i):u$=u$+left$(in$(i and 3),2):if len(u$)>150 then u$=""');
  add('71 next:fr=fre(1)');
  add('75 sys 4864,4:eb=60:gosub 500:if e then 990');
  add('80 in$(3)="changed":c3=1:if in$(3)<>"changed" then e=71:goto 990');
  add('81 eb=70:gosub 500:if e then 990');
  add('82 sys 4864,5');
  add('83 in$(6)=in$(4):c6=1:m6$=n4$:if in$(6)<>n4$ then e=81:goto 990');
  add('84 for i=1 to 300:t$=t$+"z":if len(t$)>100 then t$=""');
  add('85 next:fr=fre(1)');
  add('86 sys 4864,6:eb=80:gosub 500:if e then 990');
  // VMP: the resource string and a heap copy (n2$ from DATA) printed into VRAM, compared with VMD (font from the
  // VDC character set as in demo.bas line 100)
  add('87 rgo 28,16:rst 2:for c=0 to 95:vmc dec("3200")+16*c,40960+8*c,8:next:vcs 40960,1,8');
  add('88 vmp 0,in$(2):vmp 8000,n2$:s=0:for r=0 to 7:for c=0 to len(n2$)-1:a=vmd(r*80+c):b=vmd(8000+r*80+c):if a<>b then e=91');
  add('89 s=s+a:next:next:if e then 990');
  add('90 if s=0 then e=92:goto 990');
  add('95 sys 4864,7');
  add('96 clr:e=0:eb=100');
  if (VARIANT === 'dim') add(dimLine(97));
  if (VARIANT === 'romdim') add(`97 bank 15:sys 4867,${RES & 255},${RES >> 8}`);
  add(`98 ${loader(110)}`);
  add('99 sys 4864,8:eb=120:gosub 500:if e then 990');
  add(`100 ${loader(130)}`);
  add('101 if y<>0 then e=139:goto 990');
  add('102 eb=140:gosub 500:if e then 990');
  if (!BLITZ) {                                          // shape change: the loader removes a smaller in$ (its heap string becomes garbage), moves zs$ down (back-links of its heap strings fixed), GC
    add(`103 clr:e=0:c3=0:c6=0:dim in$(2):dim zs$(3):zs$(1)="ab"+"cd":zs$(3)="xy"+"z":in$(1)="q"+"r"`);
    add(`104 ${loader(150)}`);
    add('105 for i=1 to 200:t$=t$+"w":if len(t$)>90 then t$=""');
    add('106 next:fr=fre(1):if zs$(1)<>"abcd" or zs$(3)<>"xyz" or zs$(2)<>"" then e=161:goto 990');
    add('107 sys 4864,9:eb=170:gosub 500:if e then 990');
  }
  add('110 e=0:goto 990');
  add(`500 restore 800:for i=0 to ${NI - 1}:for f=0 to ${NF - 1}:read v:if is%(i,f)<>v then e=eb+1`);
  add('510 next:next');
  add(`520 for i=0 to ${NI - 1}:read n$:if i=3 and c3=1 then n$="changed"`);
  add('525 if i=6 and c6=1 then n$=m6$');
  add('530 if in$(i)<>n$ then e=eb+2');
  add('535 next:return');
  for (let i = 0; i < NI; i++) add(`${800 + i} data ${Array.from({ length: NF }, (_, f) => val(i, f)).join(',')}`);
  NAMES.forEach((s, i) => add(`${820 + i} data "${s}"`));
  add(`900 data "${NAMES[1]}","${NAMES[2]}","${NAMES[3]}","${NAMES[4]}"`);
  add('990 bank 15:poke dec("d7ff"),e:end');
  add('9000 e=200+er:goto 990');
  return L.join('\n') + '\n';
}

// ------------------------------------------------------------------ build
function build() {
  mkdirSync(OUT, { recursive: true });
  for (const [n, cfg] of [['loader', 'loader.cfg'], ['cp', 'cp.cfg']]) {
    run('ca65', ['-o', join(OUT, `${n}.o`), join(HERE, `${n}.s`)]);
    run('ld65', ['-C', join(HERE, cfg), '-Ln', join(OUT, `${n}.lbl`), '-o', join(OUT, `${n}.prg`), join(OUT, `${n}.o`)]);
  }
  const bas = join(OUT, 't.bas'), prg = join(OUT, 't.prg');
  writeFileSync(bas, program());
  let slots = { is: 0, in: 0 }, compiled = null;
  if (BLITZ) {
    compiled = compileBlitz(bas, prg);
    if (args.includes('--build-slots')) slots = compiled.slots;     // default 0: the loader finds the slot itself
  } else vs.tok(bas, prg, '0x4001');
  const res = resource(slots);
  writeFileSync(join(OUT, 'ares.prg'), Buffer.from([RES & 255, RES >> 8, ...res.bytes]));
  const disk = join(OUT, 'test.d81');
  if (existsSync(disk)) rmSync(disk);
  const boot = vs.makeBoot(OUT);
  run('c1541', ['-format', 'arrays,01', 'd81', disk, '-write', boot, 'boot', '-write', join(vs.VDC, 'vdcbasic3.bin'), 'vdcbasic3', '-write', prg, 't',
    '-write', join(OUT, 'loader.prg'), 'aloader', '-write', join(OUT, 'ares.prg'), 'ares', '-write', join(OUT, 'cp.prg'), 'acp']);
  return { disk, boot, res, slots, compiled };
}

/** Blitz! (improved runtime, fast math auto, image 2 at $4001 as demo-vector/build.js). Slots: see slots(). */
function compileBlitz(bas, prg) {
  const prep = join(OUT, 't-blitz.bas'), src = join(OUT, 't-src.prg'), cdir = join(OUT, 'blitz');
  run('python3', ['-B', join(vs.VDC, 'test', 'blitzprep.py'), bas, prep]);
  vs.tok(prep, src);
  rmSync(cdir, { recursive: true, force: true });
  const r = run(vs.findNode(), [vs.findBlitzc(), src, cdir, '--name', 'T', '--runtime', 'improved', '--fastmath', 'auto']);
  console.log(r.stdout.trim());
  const c = readFileSync(join(cdir, 'c.prg'));
  if (c[0] !== 0x01 || c[1] !== 0x40) throw new Error('Blitz!: not image 2 ($4001)');
  writeFileSync(prg, c);
  return { slots: slots(readFileSync(prep, 'utf8')), size: c.length };
}

/** Blitz! slot offsets of the arrays: the compiler numbers the arrays in the order of their first appearance in the
 *  compiled source (5 + 2 * k + 2: 7, 9, 11 ...; verified by the z*% dump of the "dim" variant, see the report).
 *  Text inside "::" extensions (blitzprep) is not compiled and does not count. */
function slots(text) {
  const FUN = new Set(['left$', 'right$', 'mid$', 'str$', 'chr$', 'len', 'asc', 'val', 'peek', 'dec', 'fre', 'int', 'abs', 'sgn', 'sqr', 'rnd', 'tab', 'spc', 'hex$', 'err$', 'instr', 'usr', 'pos', 'pointer', 'rclr', 'rdot', 'rgr', 'rjoy', 'rpen', 'rpot', 'rsppos', 'rspcolor', 'rsprite', 'rwindow', 'xor', 'joy', 'pot', 'bump', 'pen', 'fn', 'sin', 'cos', 'tan', 'atn', 'exp', 'log']);
  const order = [];
  for (const line of text.split('\n')) {
    if (!/^\d+ /.test(line)) continue;
    for (let st of line.replace(/^\d+ /, '').replace(/"[^"]*"?/g, '""').replace(/(^|:)::/g, '$1:\x01').split(':')) {
      st = st.trim();
      if (!st || st.startsWith('\x01') || /^(rem|data)\b/.test(st)) continue;
      for (const m of st.matchAll(/([a-z][a-z0-9]*[%$]?)\s*\(/g)) {
        const n = m[1];
        if (FUN.has(n) || /^(if|then|else|to|step|and|or|not|go|print|for|dim)$/.test(n)) continue;
        if (!order.includes(n)) order.push(n);
      }
      if (/^rem\b/.test(st)) break;
    }
  }
  const at = (n) => (order.indexOf(n) < 0 ? 0 : 7 + 2 * order.indexOf(n));
  console.log(`Blitz! array order (first appearance): ${order.join(' ')} -> is% slot ${at('is%')}, in$ slot ${at('in$')}`);
  return { is: at('is%'), in: at('in$'), order };
}

// ------------------------------------------------------------------ VICE
async function vice(disk, boot, port) {
  const cps = [];
  const script = async (m) => {
    await m.bp(0x1300);
    for (;;) {
      let pc;
      try { [pc] = await m.go(); } catch (e) { if (e instanceof vs.Exited) return; throw e; }
      if (pc !== 0x1300) continue;
      const a = parseInt(/\.;[0-9a-f]{4} ([0-9a-f]{2})/.exec(await m.cmd('r'))[1], 16);
      const zp = await m.mem(0x2F, 12);
      const w = (o) => zp[o - 0x2F] | (zp[o - 0x2F + 1] << 8);
      const p = { vartab: w(0x2F), arytab: w(0x31), strend: w(0x33), fretop: w(0x35), frespc: w(0x37), memsiz: w(0x39) };
      await m.cmd('bank ram01');
      const arr = await m.mem(p.arytab, Math.min(p.strend - p.arytab, 0x800));
      const res = await m.mem(RES, RESLEN);
      const heap = p.memsiz > p.fretop ? await m.mem(p.fretop, p.memsiz - p.fretop) : [];
      await m.cmd('bank cpu');
      cps.push({ n: a, p, arr, res, heap });
    }
  };
  const a = ['-default', '-warp', '-sounddev', 'dummy', '-debugcart', '-80col', '-VDC64KB', '-drive8type', '1581', '+drive8truedrive', '-trapdevice8',
    '-8', disk, '-autostartprgmode', '1', '-autostart', boot, '-limitcycles', '400000000'];
  const [, rc] = await vs.runVice(a, port, TMO, script);
  return { rc, cps };
}

/** Arrays of a dump of ARYTAB .. STREND: [{name, at, size, hdr}] */
function arrays(arr, base) {
  const out = [];
  for (let o = 0; o + 5 <= arr.length;) {
    const size = arr[o + 2] | (arr[o + 3] << 8);
    const n0 = arr[o], n1 = arr[o + 1];
    const name = String.fromCharCode(n0 & 0x7F) + (n1 & 0x7F ? String.fromCharCode(n1 & 0x7F) : '') + (n0 & 0x80 ? '%' : n1 & 0x80 ? '$' : '');
    out.push({ name: name.toLowerCase(), at: base + o, size, img: arr.slice(o, o + size) });
    if (!size) break;
    o += size;
  }
  return out;
}

let RESLEN = 0;
async function main() {
  const b = build();
  RESLEN = b.res.bytes.length;
  console.log(`${BLITZ ? 'Blitz!' : 'interpreted'} / ${VARIANT}: resource ${RESLEN} bytes at bank 1 $${hex(RES)} (texts behind $${hex(b.res.inElems + 3 * NI)})${BLITZ ? `, program ${b.compiled.size} bytes` : ''}`);
  const port = await vs.choosePort(args.includes('--port') ? parseInt(opt('port'), 10) : null);
  const t0 = Date.now();
  const { rc, cps } = await vice(b.disk, b.boot, port);
  console.log(`VICE exit code ${rc} after ${((Date.now() - t0) / 1000).toFixed(1)} s (0 = all checks passed; 1xx loader status, 200+er BASIC error)`);
  const orig = b.res.bytes;
  const log = [];
  for (const c of cps) {
    const p = c.p;
    const list = arrays(c.arr, p.arytab);
    const diff = [];
    c.res.forEach((v, i) => { if (v !== orig[i]) diff.push(`$${hex(RES + i)}: ${hex(orig[i], 2)}->${hex(v, 2)}`); });
    log.push(`checkpoint ${c.n}: VARTAB $${hex(p.vartab)} ARYTAB $${hex(p.arytab)} STREND $${hex(p.strend)} FRETOP $${hex(p.fretop)} MEMSIZ $${hex(p.memsiz)} ` +
      `heap ${p.memsiz - p.fretop} B; arrays ${list.map((x) => `${x.name}@$${hex(x.at)}+${x.size}`).join(' ')}; resource ${diff.length ? `changed: ${diff.join(' ')}` : 'unchanged'}`);
    const z = list.find((x) => x.name === 'z*%');
    if (z) {
      const sl = [];
      for (let o = 7; o + 1 < z.size; o += 2) {
        const off = z.img[o] | (z.img[o + 1] << 8);
        const t = list.find((x) => x.at === p.arytab + off);
        sl.push(`${o}:${off ? (t ? t.name : `?+$${hex(off)}`) : '-'}`);
      }
      log.push(`  z*% header ${z.img.slice(0, 7).map((v) => hex(v, 2)).join(' ')}, slots ${sl.join(' ')}`);
    }
    const is = list.find((x) => x.name === 'is%'), rf = list.find((x) => x.name === 'rf%');
    if (is && rf) {
      const same = is.img.length === rf.img.length && is.img.every((v, i) => i < 2 || v === rf.img[i]);
      log.push(`  is% image ${same ? 'identical to' : 'DIFFERS from'} the DIMed rf% (bytes 2..${is.img.length - 1}); header ${is.img.slice(0, 9).map((v) => hex(v, 2)).join(' ')}`);
    }
    const inA = list.find((x) => x.name === 'in$');
    if (inA) {
      const d = [];
      for (let i = 0; i < NI; i++) { const o = 7 + 3 * i; d.push(`${inA.img[o]}@$${hex(inA.img[o + 1] | (inA.img[o + 2] << 8))}`); }
      log.push(`  in$ descriptors ${d.join(' ')}`);
    }
  }
  const text = log.join('\n');
  console.log(text);
  writeFileSync(join(OUT, 'result.txt'), `${BLITZ ? 'blitz' : 'basic'} ${VARIANT} rc ${rc}\n${text}\n`);
  if (!args.includes('--keep')) for (const f of ['loader.o', 'cp.o', 'test.d81', 'boot.bas', 't-src.prg']) rmSync(join(OUT, f), { force: true });
  console.log(rc === 0 && cps.length === NCP ? 'PASS' : `FAIL (${cps.length} of ${NCP} checkpoints)`);
  process.exit(rc === 0 && cps.length === NCP ? 0 : 1);
}

main();
