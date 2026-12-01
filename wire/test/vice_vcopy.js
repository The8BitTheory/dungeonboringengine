#!/usr/bin/env node
// Test of dbew F 19 VCOPY (block copy bank 1 <-> VRAM) in VICE x128 and Z64K (docs/specs/W1-wireframe.md, prototype
// of docs/analysis/memory-review2.md option K3). The real stub and lib; a BASIC program runs the cases, the results are
// read from the disk image afterwards (no monitor, no sleeps: the debug cartridge $D7FF ends the emulator; the cycle
// limit is a guard only):
//   - copy cases: bank 1 S -> VRAM V (F 19, X = 0), VRAM V -> bank 1 D (X = 1), each timed with CIA 2 (helper zt.s TCALL, us)
//   - range / zero-length cases: expected return code A, nothing copied
//   - at the end the helper vt.s dumps VRAM $9000-$9FFF (pre-filled with $5A) and the program saves it and bank 1
//     $4000-$5FFF; this script checks both against its own model (the VRAM image directly, not only the round trip)
// Usage: node wire/test/vice_vcopy.js [--emu vice|z64k] [--speed fast|slow] [--no-build] [--keep]
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as vs from '../../test/lib/vice.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(dirname(HERE));
const OUT = join(ROOT, 'build', 'wire', 'test', 'vcopy');
const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const EMU = opt('emu', 'vice');
const SPEED = opt('speed', 'fast');
const hex = (v, n = 4) => v.toString(16).padStart(n, '0');
const run = (cmd, a, o = {}) => {
  const r = spawnSync(cmd, a, { encoding: 'utf8', ...o });
  if (r.error || r.status) { console.error(`Error (${r.error ? r.error.code : r.status}): ${cmd} ${a.join(' ')}\n${r.stdout || ''}${r.stderr || ''}`); process.exit(1); }
  return r;
};

// cases: VRAM address V in $9000-$9EFF, bank 1 source S = V - $5000 + 7 ($4000-$4FFF, random), destination D = S + $1000
// ($5000-$5FFF, pre-filled with a different pattern)
const LENS = [[788, 0x9010], [1, 0x9340], [255, 0x9360], [256, 0x9480], [257, 0x95A0], [788, 0x96F3], [256, 0x9A8F], [1, 0x9BFF], [513, 0x9C01]];
const CASES = LENS.map(([len, v]) => ({ len, v, s: v - 0x5000 + 7, d: v - 0x5000 + 7 + 0x1000 }));
// range cases [X, P0, P1, P2, expected A]; the two with comments leave data to check (lib code at $CFF0 -> VRAM $FFF0 -> $5FF0)
const RANGE = [
  [2, 0x4000, 0x9000, 16, 6], [0, 0x1FFF, 0x9000, 16, 6], [1, 0x1FFF, 0x9000, 16, 6], [0, 0xCFF1, 0x9000, 16, 6],
  [0, 0xCFF0, 0xFFF0, 17, 6], [0, 0x4000, 0xFFF1, 16, 6], [0, 0x4000, 0x9000, 0, 0], [1, 0x4000, 0x9000, 0, 0],
  [0, 0xCFF0, 0xFFF0, 16, 0], [1, 0x5FF0, 0xFFF0, 16, 0], [0, 0x4000, 0xFFFF, 1, 0], [0, 0x4000, 0xFFFF, 2, 6],
  [0, 0x4000, 0x0000, 0xFFFF, 6], [0, 0x2000, 0x0000, 0xC000, 6],
];

function build() {
  run('sh', [join(ROOT, 'engine', 'build.sh')], { stdio: 'ignore' });
  run('sh', [join(ROOT, 'wire', 'build.sh')], { stdio: 'ignore' });
  const b = join(ROOT, 'build', 'wire');
  for (const [n, cfg] of [['zt', 'zt.cfg'], ['vt', 'vt.cfg']]) {
    run('ca65', ['-t', 'none', '-o', join(b, `${n}.o`), join(HERE, `${n}.s`)]);
    run('ld65', ['-C', join(HERE, cfg), '-o', join(b, `${n}.bin`), join(b, `${n}.o`)]);
  }
}

function data() {
  let a = 12345;                                       // mulberry32
  const rnd = () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const pat = new Uint8Array(2 + 0x2000);
  pat[0] = 0; pat[1] = 0x40;
  for (let i = 0; i < 0x1000; i++) pat[2 + i] = Math.floor(rnd() * 256);
  for (let i = 0; i < 0x1000; i++) pat[2 + 0x1000 + i] = (i * 7 + 1) & 255;
  return pat;
}

function basic() {
  const L = [];
  const add = (s) => L.push(s);
  add('1 poke 57,0:poke 58,32:clr:trap 9000');
  add(`10 bank 0:bload"dbe${vs.VERSION}.stub",b0,u8:bload"zt",b0,u8:bload"vt",b0,u8:bload"dbew.lo",b0,u8:bload"dbew.lib",b1,u8:bload"dbew.ini",b1,u8:bload"dbew.x",b1,u8:bload"pat",b1,u8`);
  add('20 if ds<>0 then r=60:goto 8995');
  add('30 sys 3328:rreg a,x,y:if a<>0 or x<>1 then r=10:goto 8995');
  add('40 bank 15:poke 54784,28:poke 54785,peek(54785) or 16');
  add('50 sys 3968:poke 2864,0');
  if (SPEED === 'fast') add('55 sys 3974');
  add('60 read t:if t<0 then 200');
  add('70 if t=0 then read s,v,l,dd:a=s:b=v:c=l:gosub 2000:poke 2832,19:poke 2833,0:poke 2834,0:sys 3590:if peek(2835)<>0 then r=20:goto 8995');
  add('75 if t=0 then a=dd:gosub 2000:poke 2833,1:sys 3590:if peek(2835)<>0 then r=21:goto 8995');
  add('80 if t=0 then goto 60');
  add('90 read d,a,b,c,e:n=n+1:gosub 2000:sys 3331,19,d,0:rreg q,x,y:if q<>e then r=30+n:goto 8995');
  add('95 goto 60');
  add('200 sys 3971:bank 0');
  add('210 bsave"vram",b0,p16384 to p20480,u8');
  add('220 bsave"b1",b1,p16384 to p24576,u8');
  add('230 bsave"res",b0,p4096 to p4352,u8');
  add('240 r=0:goto 8995');
  add('2000 poke 3072,a-256*int(a/256):poke 3073,int(a/256):poke 3074,b-256*int(b/256):poke 3075,int(b/256):poke 3076,c-256*int(c/256):poke 3077,int(c/256):return');
  add('8995 bank 15:poke dec("d7ff"),r:end');
  add('9000 r=200+er:goto 8995');
  let n = 500;
  for (const c of CASES) add(`${n++} data 0,${c.s},${c.v},${c.len},${c.d}`);
  for (const r of RANGE) add(`${n++} data 1,${r.join(',')}`);
  add(`${n} data -1`);
  return L.join('\n') + '\n';
}

function main() {
  if (!args.includes('--no-build')) build();
  mkdirSync(OUT, { recursive: true });
  const b = join(ROOT, 'build', 'wire');
  const pat = data();
  writeFileSync(join(OUT, 'pat'), pat);
  const bas = join(OUT, 'boot.bas'), boot = join(OUT, 'boot.prg'), img = join(OUT, EMU === 'z64k' ? 'test.d64' : 'test.d81');
  writeFileSync(bas, basic());
  vs.tok(bas, boot);
  const cmd = ['-format', 'vcopy,01', EMU === 'z64k' ? 'd64' : 'd81', img];
  const stub = `dbe${vs.VERSION}.stub`;
  for (const [n, p] of [[stub, join(ROOT, 'build', stub)], ['zt', join(b, 'zt.bin')], ['vt', join(b, 'vt.bin')], ['dbew.lib', join(b, 'dbew.lib')], ['dbew.lo', join(b, 'dbew.lo')],
    ['dbew.ini', join(b, 'dbew.ini')], ['dbew.x', join(b, 'dbew.x')], ['pat', join(OUT, 'pat')]]) cmd.push('-write', p, n);
  if (existsSync(img)) rmSync(img);
  run('c1541', cmd, { stdio: ['ignore', 'ignore', 'inherit'] });
  let rc, read = img, log = '';
  if (EMU === 'z64k') {
    read = join(OUT, 'saved.d64');
    if (existsSync(read)) rmSync(read);
    const r = spawnSync('python3', ['-B', join(vs.VDC, 'test', 'z64k.py'), '--prg', boot, '--d64', img, '--save', read, '--limit', '4000000000', '--timeout', '900'], { encoding: 'utf8' });
    rc = r.status; log = (r.stdout || '') + (r.stderr || '');
  } else {
    const r = spawnSync('x128', ['-default', '-warp', '-sounddev', 'dummy', '-debugcart', '-80col', '-VDC64KB', '+drive8truedrive', '-trapdevice8', '-8', img,
      '-autostartprgmode', '1', '-autostart', boot, '-limitcycles', '3000000000'], { encoding: 'utf8', timeout: 600000 });
    rc = r.status; log = (r.stdout || '') + (r.stderr || '');
  }
  console.log(`${EMU} ${SPEED}: exit code ${rc} (0 = all cases ran; 20/21 copy error code, 30+n range case n, 60 disk, 200+ BASIC error)`);
  if (rc !== 0) { console.log(log.split('\n').slice(-6).join('\n')); process.exit(1); }
  const rd = (name) => {
    const f = join(OUT, `r_${name}`);
    if (existsSync(f)) rmSync(f);
    spawnSync('c1541', [read, '-read', name, f], { encoding: 'utf8' });
    return existsSync(f) ? readFileSync(f).subarray(2) : null;
  };
  const vram = rd('vram'), b1 = rd('b1'), res = rd('res');
  if (!vram || !b1 || !res) { console.log('result files missing on the disk image'); process.exit(1); }
  // model
  const mv = new Uint8Array(0x1000).fill(0x5A), mb = new Uint8Array(0x2000);
  for (let i = 0; i < 0x1000; i++) mb[i] = pat[2 + i], mb[0x1000 + i] = pat[2 + 0x1000 + i];
  for (const c of CASES) for (let i = 0; i < c.len; i++) { mv[c.v - 0x9000 + i] = pat[2 + c.s - 0x4000 + i]; mb[c.d - 0x4000 + i] = pat[2 + c.s - 0x4000 + i]; }
  const lib = readFileSync(join(b, 'dbew.lib'));
  for (let i = 0; i < 16; i++) mb[0x5FF0 - 0x4000 + i] = lib[2 + 0xCFF0 - 0x9F40 + i];
  let bad = 0;
  const cmp = (name, got, want) => {
    let n = 0, first = -1;
    for (let i = 0; i < want.length; i++) if (got[i] !== want[i]) { n++; if (first < 0) first = i; }
    console.log(`${name}: ${n ? `${n} bytes differ, first at +$${hex(first)}: ${hex(got[first], 2)} <> ${hex(want[first], 2)}` : 'identical'} (${want.length} bytes)`);
    if (n) bad++;
  };
  cmp('VRAM $9000-$9FFF (incl. $5A guards)', vram, mv);
  cmp('bank 1 $4000-$5FFF (source, destinations, untouched rest)', b1, mb);
  console.log('time per call (CIA 2, us; 1 us = 1 CPU cycle at 1 MHz; real time at 2 MHz = half the cycles):');
  CASES.forEach((c, k) => {
    const t = (i) => (res[8 * i] | (res[8 * i + 1] << 8) | (res[8 * i + 2] << 16)) >>> 0;
    const f = t(2 * k), r = t(2 * k + 1);
    console.log(`  len ${String(c.len).padStart(3)}  V $${hex(c.v)}  bank1 -> VRAM ${String(f).padStart(6)} us (${(f / c.len).toFixed(1)} us/byte)  VRAM -> bank1 ${String(r).padStart(6)} us (${(r / c.len).toFixed(1)} us/byte)`);
  });
  console.log(bad ? 'FAIL' : 'PASS');
  process.exit(bad ? 1 : 0);
}

main();
