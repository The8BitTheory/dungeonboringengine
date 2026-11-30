#!/usr/bin/env node
// VICE / Z64K test of the wireframe lib dbew (docs/specs/W1-wireframe.md 6, 9): transfer into the hidden VRAM page,
// page flip, page extents. Real x128 (or --emu z64k) with the real stub and lib.
//
// Usage: node wire/test/vice_wire.js [--mode preload|full] [--emu vice|z64k] [--variant hires,double,small]
//                                    [--frames N] [--port N] [--timeout S] [--no-build] [--plain] [--seq a,b,..] [--debug]
//   preload  frames of render() / synthetic frames (empty, full, noise, edge bytes) are loaded into the frame buffer
//            (bank 1 $8000) with BLOAD and VIEW is called (render is not needed: wv_render may be an RTS)
//   full     SETPOS/MOVE/VIEW tour (all intermediate frames of the moves); needs render.s (W1b)
//   vice     breakpoints at three markers (RTS in bank 0: $0C4C before, $0C4D after VIEW, $0C4E end); the harness reads
//            the whole VRAM (`bank vdc`), the frame buffer, the page extents, the access counter (test build -DXCOUNT)
//            and checks them against the model (encodeVdc + the written ranges)
//   z64k     no monitor: the BASIC program compares a checksum of VRAM $0000-$7FFF (helper wire/test/zt.s) and R12/R13
//            with the model; the timing table is saved to the disk image (BSAVE) and read back
// Timing per VIEW: CIA 2 (us, helper zt.s TCALL, FAST) in both emulators; VICE additionally the monitor stopwatch.
//
// Layout of the test (bank 0): stub $0D00, helper zt.s $0E00, result table $1000 (8 bytes per VIEW).
// VICE monitor port: --port, else DBE_VICE_PORT, else 6640; only 6640-6644 are tried. Only the own VICE/Z64K process is
// ended. No sleep: breakpoints and the exit code (debug cartridge $D7FF); timeouts are guards only.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync, renameSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import * as W from '../../tools/js/core/wire.js';
import * as M from '../../tools/js/core/map.js';
import { move } from '../../tools/js/core/move.js';
import * as vs from '../../test/lib/vice.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = dirname(dirname(HERE));
const OUT = join(ROOT, 'build', 'wire', 'test');
const MA = 0x0C4C, MB = 0x0C4D, ME = 0x0C4E;           // markers
const TAB = 0x1000;                                    // result table of zt.s
const PAGES = [0x0000, parseInt(process.argv.includes('--page1') ? process.argv[process.argv.indexOf('--page1') + 1] : '0x4000')];   // --page1 0x4080: different low bytes (vblank wait path)
const STUB = `dbe${vs.VERSION}.stub`;

const args = process.argv.slice(2);
const opt = (n, d = null) => { const i = args.indexOf(`--${n}`); return i < 0 ? d : args[i + 1]; };
const flag = (n) => args.includes(`--${n}`);
const MODE = opt('mode', 'preload');
const EMU = opt('emu', 'vice');
const VARIANTS = opt('variant', 'hires,double,small').split(',');
const NFRAMES = parseInt(opt('frames', EMU === 'z64k' ? '10' : '18'), 10);
const PLAIN = args.includes('--plain');          // VICE with the normal lib (no access counter)
const MASK = opt('mask', 'mixed');                // preload: group masks exact | super | full | mixed
const TMO = parseInt(opt('timeout', EMU === 'z64k' ? '900' : '300'), 10);

const hex = (v, n = 4) => v.toString(16).padStart(n, '0');
const run = (cmd, a, o = {}) => {
  const r = spawnSync(cmd, a, { encoding: 'utf8', ...o });
  if (r.error || r.status) { console.error(`Error (${r.error ? r.error.code : r.status}): ${cmd} ${a.join(' ')}\n${r.stdout || ''}${r.stderr || ''}`); process.exit(1); }
  return r;
};

// ------------------------------------------------------------------ build
function build() {
  run('sh', [join(ROOT, 'engine', 'build.sh')]);
  run('sh', [join(ROOT, 'wire', 'build.sh')]);
  const b = join(ROOT, 'build', 'wire');
  // access counter builds (-DXCOUNT) of both modes, same layout as the normal libs (wlib.cfg). Until 2026-11-28 the counter
  // build used its own configuration (CODE from $B600, WTAB from $EC00): WTAB then overlapped the quarter-square tables at
  // $F500-$F8FF (rowh, tpl/tph/tsm), which made the demo variant fail in frames 57, 60, 64.
  for (const [sfx, mdef] of [['', []], ['-h', ['-DHIRES']]]) {
    run('ca65', ['-t', 'none', '-I', join(ROOT, 'engine'), '-DXCOUNT', ...mdef, ...(process.env.XDEF ? [process.env.XDEF] : []), '-o', join(b, `wlib${sfx}-xc.o`), join(ROOT, 'wire', 'wlib.s')]);
    run('ld65', ['-C', join(ROOT, 'wire', 'wlib.cfg'), '-m', join(b, `wlib${sfx}-xc.map`), '-Ln', join(b, `wlib${sfx}-xc.lbl`), '-o', join(b, `dbew${sfx}-xc.lib`), join(b, `wlib${sfx}-xc.o`)]);
    renameSync(join(b, `dbew${sfx}-xc.lib.lo`), join(b, `dbew${sfx}-xc.lo`));
    renameSync(join(b, `dbew${sfx}-xc.lib.ini`), join(b, `dbew${sfx}-xc.ini`));
    renameSync(join(b, `dbew${sfx}-xc.lib.x`), join(b, `dbew${sfx}-xc.x`));
  }
  run('ca65', ['-t', 'none', '-o', join(b, 'zt.o'), join(HERE, 'zt.s')]);
  run('ld65', ['-C', join(HERE, 'zt.cfg'), '-o', join(b, 'zt.bin'), join(b, 'zt.o')]);
}

function labels(path) {
  const l = {};
  for (const line of readFileSync(path, 'latin1').split('\n')) {
    const m = /^al ([0-9A-Fa-f]+) \.(\w+)$/.exec(line.trim());
    if (m) l[m[2]] = parseInt(m[1], 16);
  }
  return l;
}

// ------------------------------------------------------------------ data: map, DWG, frames
const VIEWS = {
  // since FB_MAX = 8000 (before: 512 x 144, origin 1608): hires 320 x 176, double 288 x 176, both fov 100, wall 0.75; no [styles] (W2) in the test DWGs
  hires: () => W.parseWire({ viewport: { mode: 'hires', width_px: 320, height: 176, origin: 960, stride: 80, depth: 6 } }),
  double: () => W.parseWire({ viewport: { mode: 'double', width_px: 288, height: 176, origin: 960, stride: 80, depth: 6 } }),
  demo: () => W.parseWire({ viewport: { mode: 'double', width_px: 288, height: 144, origin: 962, stride: 80, depth: 6, fov: 65, wall_height: 1.25 } }),   // demo/wire/view.toml without [styles]
  small: () => W.parseWire({ viewport: { mode: 'hires', width_px: 320, height: 100, origin: 4020, stride: 80, depth: 5 } }),
};

function rng(seed) {                                   // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function synth(kind, vw, vh, rnd) {
  const bm = new Uint8Array(vw * vh);
  const px = (r, c, v) => { bm[r * vw + c] = v; };
  switch (kind) {
    case 'zero': break;
    case 'ff': bm.fill(0xFF); break;
    case 'c55': bm.fill(0x55); break;
    case 'edge': px(0, 0, 0x81); px(0, vw - 1, 0x18); px(vh - 1, 0, 0xC3); px(vh - 1, vw - 1, 0x3C); px(vh >> 1, 0, 0xFF); px(vh >> 1, 1, 0xFF); px(vh >> 1, vw - 1, 0xFF); break;
    case 'run3': for (let r = 0; r < vh; r += 3) for (let c = 5; c < Math.min(vw, 8); c++) px(r, c, 0x77); break;   // runs of exactly 3 at rows 0, 3, ...
    default:                                           // noise: sparse rows with random bytes and runs
      for (let r = 0; r < vh; r++) {
        if (rnd() < 0.35) continue;
        let c = Math.floor(rnd() * vw);
        const end = Math.min(vw, c + 1 + Math.floor(rnd() * vw));
        while (c < end) {
          const v = [0, 0xFF, 0xAA, 0x01, 0x80, Math.floor(rnd() * 256)][Math.floor(rnd() * 6)];
          const n = 1 + Math.floor(rnd() * (rnd() < 0.3 ? 40 : 4));
          for (let k = 0; k < n && c < end; k++) px(r, c++, v);
        }
      }
  }
  return bm;
}

/** Group masks of the render core (rgm_l / rgm_h): bit g = bytes 8g ... 8g+7 may be nonzero. kind: exact, super (random extra
 *  groups), full (all groups of the row). */
function masks(bm, vw, vh, kind, rnd) {
  const ng = Math.ceil(vw / 8), lo = new Uint8Array(200), hi = new Uint8Array(200);
  for (let r = 0; r < vh; r++) {
    let m = 0;
    for (let g = 0; g < ng; g++) {
      let nz = false;
      for (let x = 8 * g; x < Math.min(vw, 8 * g + 8); x++) if (bm[r * vw + x]) nz = true;
      if (kind === 'none') nz = false;
      if (nz || kind === 'full' || (kind === 'super' && rnd() < 0.3)) m |= 1 << g;
    }
    lo[r] = m & 255; hi[r] = m >> 8;
  }
  return [lo, hi];
}

/** Model: both pages, page extents, display start (docs/specs/W1-wireframe.md 6). */
class Model {
  constructor(d) {
    this.d = d;
    this.vram = new Uint8Array(65536);
    for (let a = 0; a < 0x8000; a++) this.vram[a] = ((a & 255) ^ (a >> 8) ^ 0xA5) & 255;   // zt.s PREFILL
    this.ext = [null, null];
    this.ok = [false, false];
    this.show = 0;
  }

  /** Transfer of a frame (flag = Y of VIEW). Returns {acc, hid, lo, hi, r12, r13, ok}. */
  view(bm, y) {
    const d = this.d, hid = 1 - this.show;
    const prev = this.ok[hid] ? this.ext[hid] : null;
    const e = W.encodeVdc(bm, d.vw, d.vh, d.stride, prev, PAGES[hid] + d.origin);
    for (let r = 0; r < d.vh; r++) {
      let a = 0, b = d.vw;
      const nw = e.ext[r];
      const pv = prev ? prev[r] : [0, d.vw];
      a = nw ? nw[0] : 255; b = nw ? nw[1] : 0;
      if (pv) { a = Math.min(a, pv[0]); b = Math.max(b, pv[1]); }
      if (a >= b) continue;
      this.vram.set(bm.subarray(r * d.vw + a, r * d.vw + b), PAGES[hid] + d.origin + r * d.stride + a);
    }
    this.ext[hid] = e.ext;
    this.ok[hid] = true;
    if (!(y & 1)) this.show = hid;
    const base = PAGES[this.show];
    const lo = new Uint8Array(400), hi = new Uint8Array(400);
    for (let p = 0; p < 2; p++) {
      if (!this.ok[p]) continue;
      this.ext[p].forEach((x, r) => { lo[p * 200 + r] = x ? x[0] : 255; hi[p * 200 + r] = x ? x[1] : 0; });
    }
    return { acc: e.acc, hid, lo, hi, r12: base >> 8, r13: base & 255, ok: this.ok[0] | (this.ok[1] << 1), show: this.show };
  }

  /** zt.s CHECKSUM over VRAM $0000-$7FFF. */
  checksum() {
    let a = 0, c = 0;
    for (let i = 0; i < 0x8000; i++) { a = (a + this.vram[i]) & 0xFFFF; c = (c + a) & 0xFFFF; }
    return [a & 255, a >> 8, c & 255, c >> 8];
  }
}

/** Tour of MOVE actions (model): entries {act} (MOVE) and {k, bm} (VIEW k) in call order. */
function tour(d, tile, map, nacts) {
  const out = [];
  let pos = map.start, dir = map.direction;
  const acts = [0, 0, 5, 0, 4, 4, 1, 2, 3, 0, 6, 0, 0, 5, 0, 3, 3, 2, 0, 0, 4, 0];
  const xy = (c) => ({ x: c % map.width, y: Math.floor(c / map.width) });
  const view = (k, p, v) => out.push({ k, bm: W.render(d, tile, { x: p.x, y: p.y, v, pose: p.pose }).bitmap });
  for (const act of acts.slice(0, nacts)) {
    const old = { ...xy(pos), v: dir };
    const mv = move(map, pos, dir, [], act);
    out.push({ act });
    pos = mv.pos; dir = mv.dir;
    if (mv.x === 0) {
      const neu = { ...xy(pos), v: dir };
      for (let k = 1; k <= W.animFrames(d, act); k++) {
        const p = W.animPose(d, act, old, neu, k);
        view(k, p, p.v);
      }
    }
    view(0, { ...xy(pos), pose: 0 }, dir);
  }
  return out;
}

/** Test plan of a variant: records [t, a, b, bitmap|null] (t: 0 SETPOS cell a dir b, 1 MOVE a, 2 VIEW k = a flag b,
 *  3 load frame file a, VIEW 0 flag b) and the expected result per VIEW. */
function plan(variant) {
  const cfg = VIEWS[variant]();
  const dwg = W.bakeDwg(cfg);
  if (dwg.bytes.length - 2 > 0x2000) throw new Error(`DWG ${variant}: ${dwg.bytes.length - 2} bytes > 8 KB`);
  const d = W.parseDwg(dwg.content);
  const map = M.loadsToml(readFileSync(join(ROOT, 'demo', 'demo.toml'), 'utf8'), 'demo.toml');
  const tile = W.mapAccess(map);
  const dmp = M.toDmp(map, 0x4000);
  const model = new Model(d);
  const recs = [], views = [];
  const addView = (rec, bm, y) => { recs.push(rec); views.push({ bm, y, exp: model.view(bm, y), cs: null }); views[views.length - 1].cs = model.checksum(); };
  const rnd = rng(12345);
  const walk = [];
  for (let y = 0; y < map.height; y++) for (let x = 0; x < map.width; x++) if (!(tile(x, y).flags & 1)) walk.push([x, y]);
  const rframe = () => {
    for (;;) {
      const [x, y] = walk[Math.floor(rnd() * walk.length)];
      const r = W.render(d, tile, { x, y, v: Math.floor(rnd() * 4), pose: Math.floor(rnd() * d.npose) });
      if (r.stats.pix > 50) return r.bitmap;
    }
  };
  if (MODE === 'preload') {
    const seq = opt('seq') ? opt('seq').split(',') : ['r', 'r', 'r', 'zero', 'noise:1', 'noise', 'r', 'ff', 'edge', 'r', 'c55', 'r', 'zero', 'run3', 'r', 'noise:1', 'noise:1', 'r', 'r', 'r'];
    let n = 0;
    for (let i = 0; i < NFRAMES; i++) {
      const [kind, fl] = seq[i % seq.length].split(':');
      const bm = kind === 'r' ? rframe() : kind.startsWith('tour') ? tour(d, tile, map, 22).filter((e) => e.bm)[parseInt(kind.slice(4), 10)].bm : synth(kind, d.vw, d.vh, rnd);
      const mk = MASK === 'mixed' ? ['exact', 'super', 'full'][n % 3] : MASK;
      addView([3, n++, fl ? parseInt(fl, 10) : 0, bm, masks(bm, d.vw, d.vh, mk, rnd)], bm, fl ? parseInt(fl, 10) : 0);
    }
  } else {                                              // full: tour with all intermediate frames
    recs.push([0, map.start, map.direction, null]);
    for (const e of tour(d, tile, map, NFRAMES)) {
      if (e.act !== undefined) recs.push([1, e.act, 0, null]);
      else addView([2, e.k, 0, e.bm], e.bm, 0);
    }
  }
  return { cfg, dwg, d, dmp, recs, views, map };
}

// ------------------------------------------------------------------ BASIC program
function basic(pl, z64k, wvRender) {
  const L = [];
  const add = (s) => L.push(s);
  add('1 poke 57,0:poke 58,56:clr:trap 9000');                 // dbew.x at bank 1 $3800
  add(`10 bank 0:poke 3148,96:poke 3149,96:poke 3150,96:bload"${STUB}",b0,u8:bload"zt",b0,u8:bload"dbew.lo",b0,u8:bload"dbew.lib",b1,u8:bload"dbew.ini",b1,u8:bload"dbew.x",b1,u8`);
  add('12 bload"dmp",b1,u8:bload"dwg",b1,u8:if ds<>0 then r=60:goto 8995');
  add('20 sys 3328:rreg a,x,y:if a<>0 or x<>1 then r=10:goto 8995');
  add('30 bank 15:poke 54784,25:poke 54785,(peek(54785) and 15) or 128');
  add('40 poke 54784,28:poke 54785,peek(54785) or 16');
  add('50 sys 3584:sys 3593');
  if (MODE === 'preload') add(`55 bank 1:poke ${wvRender},96:bank 15`);   // RTS at wv_render: VIEW keeps the preloaded frame
  add('60 poke 3072,0:poke 3073,96:poke 3074,255:poke 3075,255:sys 3331,12,0,0:rreg a,x,y:if a<>0 then r=11:goto 8995');
  add('70 poke 3072,0:poke 3073,64:poke 3074,0:poke 3075,0:sys 3331,1,0,0:rreg a,x,y:if a<>0 then r=12:goto 8995');
  add(`80 poke 3072,0:poke 3073,0:poke 3074,${PAGES[1] & 255}:poke 3075,${PAGES[1] >> 8}:sys 3331,15,0,0:rreg a,x,y:if a<>0 then r=13:goto 8995`);
  add('100 read t,a,b,c0,c1,c2,c3,ra,rb:if t<0 then 8000');
  add('110 if t=0 then poke 3072,a-256*int(a/256):poke 3073,int(a/256):sys 3331,2,b,0:goto 100');
  add('120 if t=1 then sys 3331,3,a,0:goto 100');
  add('130 k=a:if t=3 then k=0:f$="f"+mid$(str$(a),2):bload(f$),b1,u8:bload("l"+mid$(str$(a),2)),b1,u8:bload("h"+mid$(str$(a),2)),b1,u8:if ds<>0 then r=61:goto 8995');
  add('140 poke 2832,4:poke 2833,k:poke 2834,b:sys 3148:sys 3590:sys 3149');
  if (z64k) add('150 gosub 3000');
  add('160 goto 100');
  if (z64k) {
    add('3000 sys 3587:fr=peek(2864)-1:q=4096+8*fr');
    add('3010 if peek(q+4)<>0 then r=70:goto 8995');
    add('3020 if peek(q+5)<>ra or peek(q+6)<>rb then r=71:goto 8995');
    add('3030 if peek(2848)<>c0 or peek(2849)<>c1 or peek(2850)<>c2 or peek(2851)<>c3 then r=100+fr:goto 8995');
    add('3040 return');
  }
  add('8000 sys 3150');
  add('8990 r=0');
  add(z64k ? '8995 bank 0:poke 4344,r:poke 4345,fr:poke 4346,peek(2864):bsave"res",b0,p4096 to p4352,u8:bank 15:if r>=70 and r<200 then sys 3596:bank 0:bsave"vram",b0,p16384 to p49152,u8:bank 15\n8996 poke dec("d7ff"),r:end' : '8995 bank 15:poke dec("d7ff"),r:end');
  add('9000 r=200+er:goto 8995');
  // DATA: one record per call
  const recs = [];
  let vi = 0;
  for (const [t, a, b] of pl.recs) {
    if (t >= 2) {
      const v = pl.views[vi++];
      recs.push([t, a, b, ...v.cs, v.exp.r12, v.exp.r13]);
    } else recs.push([t, a, b, 0, 0, 0, 0, 0, 0]);
  }
  recs.push([-1, 0, 0, 0, 0, 0, 0, 0, 0]);
  recs.forEach((r, i) => add(`${500 + i} data ${r.join(',')}`));
  return L.join('\n') + '\n';
}

// ------------------------------------------------------------------ disk
/** Lib file name stem of a plan: double build dbew, hires build dbew-h (build-time mode); xc: access counter build. */
const libStem = (pl, xc) => `dbew${pl.cfg.mode ? '' : '-h'}${xc ? '-xc' : ''}`;
const libLabels = (pl, xc) => labels(join(ROOT, 'build', 'wire', `wlib${pl.cfg.mode ? '' : '-h'}${xc ? '-xc' : ''}.lbl`));

function makeDisk(pl, variant, d64, xc, lbl) {
  const b = join(ROOT, 'build', 'wire');
  const dir = join(OUT, variant);
  mkdirSync(dir, { recursive: true });
  const files = [[STUB, join(ROOT, 'build', STUB)], ['zt', join(b, 'zt.bin')], ['dbew.lib', join(b, `${libStem(pl, xc)}.lib`)], ['dbew.lo', join(b, `${libStem(pl, xc)}.lo`)],
    ['dbew.ini', join(b, `${libStem(pl, xc)}.ini`)], ['dbew.x', join(b, `${libStem(pl, xc)}.x`)]];
  writeFileSync(join(dir, 'dmp'), pl.dmp);
  writeFileSync(join(dir, 'dwg'), pl.dwg.bytes);
  files.push(['dmp', join(dir, 'dmp')], ['dwg', join(dir, 'dwg')]);
  if (MODE === 'preload') {
    pl.recs.forEach(([t, a, , bm, masks_]) => {
      if (t !== 3) return;
      const f = new Uint8Array(2 + bm.length);
      f[0] = 0; f[1] = 0x80; f.set(bm, 2);
      writeFileSync(join(dir, `f${a}`), f);
      files.push([`f${a}`, join(dir, `f${a}`)]);
      [['l', lbl.rgm_l], ['h', lbl.rgm_h]].forEach(([c, ad], i) => {
        const m = new Uint8Array(202);
        m[0] = ad & 255; m[1] = ad >> 8; m.set(masks_[i], 2);
        writeFileSync(join(dir, `${c}${a}`), m);
        files.push([`${c}${a}`, join(dir, `${c}${a}`)]);
      });
    });
  }
  const cmd = ['-format', 'wire,01', d64.endsWith('.d81') ? 'd81' : 'd64', d64];
  for (const [n, p] of files) cmd.push('-write', p, n);
  run('c1541', cmd, { stdio: ['ignore', 'ignore', 'inherit'] });
}

// ------------------------------------------------------------------ VICE run
async function pickPort() {
  const p0 = parseInt(opt('port', process.env.DBE_VICE_PORT || '6640'), 10);
  for (const p of [p0, 6640, 6641, 6642, 6643, 6644]) {
    if (p >= 6640 && p <= 6644 && await vs.portFree(p)) return p;
  }
  console.error('no free VICE monitor port in 6640-6644');
  process.exit(2);
}

async function runVice(pl, d64, boot, lbl, port, dir) {
  const res = { shots: [], errors: [], t: [] };
  const vramf = join(dir, 'vram.bin'), fbf = join(dir, 'fb.bin');
  const d = pl.d;
  const stubl = labels(join(ROOT, 'build', 'stub.lbl'));
  const script = async (m) => {
    const ev = await m.mem(0x300, 2);
    const errAt = ev[0] | (ev[1] << 8);
    await m.bp(errAt);
    for (const a of [MA, MB, ME]) await m.bp(a);
    const cl = await m.bp(stubl.call_lib), cr = await m.bp(stubl.call_ret);
    await m.cmd(`disable ${cl}`);
    await m.cmd(`disable ${cr}`);
    let cur = null;
    for (;;) {
      let pc;
      try { [pc] = await m.go(); } catch (e) { if (e instanceof vs.Exited) return; throw e; }
      if (pc === errAt) {
        const [lo, hi] = await m.mem(0x3B, 2);
        res.errors.push([await m.regX(), lo | (hi << 8), res.shots.length]);
        m.send('quit\n');
        return;
      } else if (pc === MA) {
        cur = {};
        if (flag('debug')) {
          await m.cmd('bank ram01');
          await m.cmd(`bsave "${fbf}" 0 8000 ${hex(0x8000 + d.vw * d.vh - 1)}`);
          cur.fb0 = new Uint8Array(readFileSync(fbf));
          await m.cmd('bank ram00');
        }
        await m.cmd('stopwatch reset');
        await m.cmd(`enable ${cl}`);
        await m.cmd(`enable ${cr}`);
      } else if (pc === stubl.call_lib) cur.t0 = await vs.stopwatch(m);
      else if (pc === stubl.call_ret) cur.t1 = await vs.stopwatch(m);
      else if (pc === MB) {
        await m.cmd(`disable ${cl}`);
        await m.cmd(`disable ${cr}`);
        await m.cmd('bank ram00');
        cur.tab = await m.mem(TAB + 8 * (res.shots.length & 31), 8);    // zt.s wraps its table pointer (idx * 8 mod 256)
        res.cal = await m.mem(TAB + 0xF0, 4);
        cur.par = await m.mem(0x0C00, 8);
        await m.cmd('bank ram01');
        const nb = d.vw * d.vh;
        if (existsSync(fbf)) rmSync(fbf);
        await m.cmd(`bsave "${fbf}" 0 8000 ${hex(0x8000 + nb - 1)}`);
        cur.fb = new Uint8Array(readFileSync(fbf));
        cur.lo = await m.mem(lbl.ext_lo, 400);
        cur.hi = await m.mem(lbl.ext_hi, 400);
        cur.vars = await m.mem(lbl.pg_show, 1);
        cur.rgm = [...await m.mem(lbl.rgm_l, 200), ...await m.mem(lbl.rgm_h, 200)];
        cur.ok = (await m.mem(lbl.ext_ok, 1))[0];
        cur.acc = PLAIN ? [0, 0] : await m.mem(lbl.xc_acc, 2);
        await m.cmd('bank vdc');
        if (existsSync(vramf)) rmSync(vramf);
        await m.cmd(`bsave "${vramf}" 0 0000 7fff`);
        cur.vram = new Uint8Array(readFileSync(vramf));
        await m.cmd('bank ram00');
        res.shots.push(cur);
      }
    }
  };
  const args = ['-default', '-warp', '-sounddev', 'dummy', '-debugcart', '-80col', '-VDC64KB', '+drive8truedrive', '-trapdevice8',
    '-8', d64, '-autostartprgmode', '1', '-autostart', boot, '-limitcycles', '1500000000'];
  const [, rc] = await vs.runVice(args, port, TMO, script);
  res.rc = rc;
  return res;
}

function compareVice(pl, res) {
  const bad = [];
  const d = pl.d;
  if (res.errors.length) bad.push(`BASIC error ${JSON.stringify(res.errors)}`);
  if (res.shots.length !== pl.views.length) bad.push(`${res.shots.length} VIEW calls reported, expected ${pl.views.length}`);
  const rows = [];
  const n = Math.min(res.shots.length, pl.views.length);
  for (let k = 0; k < n; k++) {
    const s = res.shots[k], v = pl.views[k], e = v.exp;
    const msg = [];
    if (s.tab[4] !== 0) msg.push(`A = ${s.tab[4]}`);
    if (s.tab[5] !== e.r12 || s.tab[6] !== e.r13) msg.push(`R12/R13 ${hex(s.tab[5], 2)}/${hex(s.tab[6], 2)} <> ${hex(e.r12, 2)}/${hex(e.r13, 2)}`);
    if (s.vars[0] !== e.show) msg.push(`pg_show ${s.vars[0]} <> ${e.show}`);
    if (s.ok !== e.ok) msg.push(`ext_ok ${s.ok} <> ${e.ok}`);
    if (s.rgm.some((x) => x)) msg.push('group masks not cleared');
    if (s.fb.some((x) => x)) msg.push(`frame buffer not cleared (${s.fb.filter((x) => x).length} bytes)`);
    const acc = s.acc[0] | (s.acc[1] << 8);
    if (!PLAIN && acc !== e.acc) msg.push(`accesses ${acc} <> model ${e.acc}`);
    for (let p = 0; p < 2; p++) {
      if (!(e.ok & (1 << p))) continue;
      for (let r = 0; r < d.vh; r++) {
        if (s.lo[p * 200 + r] !== e.lo[p * 200 + r] || s.hi[p * 200 + r] !== e.hi[p * 200 + r]) {
          msg.push(`extent page ${p} row ${r}: ${s.lo[p * 200 + r]}/${s.hi[p * 200 + r]} <> ${e.lo[p * 200 + r]}/${e.hi[p * 200 + r]}`);
          break;
        }
      }
    }
    // VRAM: whole range $0000-$7FFF against the model (pages, outside the viewport the pattern)
    const want = vramAt(pl, k);
    let nbad = 0, first = -1;
    for (let i = 0; i < 0x8000; i++) if (s.vram[i] !== want[i]) { nbad++; if (first < 0) first = i; }
    if (nbad && flag('debug')) { writeFileSync(join(OUT, 'got.bin'), s.vram); writeFileSync(join(OUT, 'want.bin'), want); writeFileSync(join(OUT, 'fb.bin'), pl.views[k].bm); }
    if (nbad) msg.push(`VRAM ${nbad} bytes wrong, first $${hex(first)}: ${hex(s.vram[first], 2)} <> model ${hex(want[first], 2)}`);
    if (s.fb0) { const bm = pl.views[k].bm; let nd = 0; for (let i = 0; i < bm.length; i++) if (bm[i] !== s.fb0[i]) nd++; msg.push(`[debug] FB before VIEW differs from the frame in ${nd} bytes`); }
    const us = (s.tab[0] | (s.tab[1] << 8) | (s.tab[2] << 16)) >>> 0;
    const cyc = s.t1 - s.t0;
    rows.push({ k, acc: e.acc, us, cyc, msg });
    if (msg.length) bad.push(`frame ${k}: ${msg.join('; ')}`);
  }
  return [bad, rows];
}

const vramCache = new WeakMap();
function vramAt(pl, k) {                               // model VRAM after frame k (replay)
  let c = vramCache.get(pl);
  if (!c) {
    c = [];
    const m = new Model(pl.d);
    for (const v of pl.views) { m.view(v.bm, v.y); c.push(m.vram.slice(0, 0x8000)); }
    vramCache.set(pl, c);
  }
  return c[k];
}

// ------------------------------------------------------------------ Z64K run
function runZ64k(d64, boot, dir) {
  const save = join(dir, 'saved.d64');
  if (existsSync(save)) rmSync(save);
  const r = spawnSync('python3', ['-B', join(vs.VDC, 'test', 'z64k.py'), '--prg', boot, '--d64', d64, '--save', save, '--limit', '4000000000', '--timeout', String(TMO)],
    { encoding: 'utf8' });
  return { rc: r.status, save, log: (r.stdout || '') + (r.stderr || '') };
}

function readTable(img, dir, nviews) {
  const out = join(dir, 'res.bin');
  if (existsSync(out)) rmSync(out);
  const r = spawnSync('c1541', [img, '-read', 'res', out], { encoding: 'utf8' });
  if (!existsSync(out)) return null;
  const b = readFileSync(out);
  const t = [];
  for (let k = 0; k < nviews; k++) t.push((b[2 + 8 * k] | (b[3 + 8 * k] << 8) | (b[4 + 8 * k] << 16)) >>> 0);
  t.raw = b.subarray(2);
  return t;
}

/** After a checksum error: VRAM dump of the Z64K run (zt.s DUMP, BSAVE "vram") against the model of frame k. */
function zdiff(pl, img, dir, k) {
  const out = join(dir, 'vram.z64k');
  if (existsSync(out)) rmSync(out);
  spawnSync('c1541', [img, '-read', 'vram', out], { encoding: 'utf8' });
  if (!existsSync(out)) { console.log('  no VRAM dump on the disk image'); return; }
  const got = readFileSync(out).subarray(2), want = vramAt(pl, k), d = pl.d;
  let n = 0, first = -1;
  for (let i = 0; i < 0x8000; i++) if (got[i] !== want[i]) { n++; if (first < 0) first = i; }
  console.log(`  VRAM dump vs model of VIEW ${k}: ${n} bytes differ, first $${hex(first < 0 ? 0 : first)}`);
  const rows = new Map();
  for (let i = 0; i < 0x8000; i++) {
    if (got[i] === want[i]) continue;
    for (let p = 0; p < 2; p++) {
      const rel = i - PAGES[p] - d.origin;
      if (rel >= 0 && rel < d.vh * d.stride && (rel % d.stride) < d.vw) {
        const key = `${p}:${Math.floor(rel / d.stride)}`;
        if (!rows.has(key)) rows.set(key, []);
        rows.get(key).push([rel % d.stride, got[i], want[i]]);
      }
    }
  }
  let c = 0;
  for (const [key, e] of rows) if (c++ < 12) console.log(`    page:row ${key} columns ${e.slice(0, 8).map(([x, g, w]) => `${x}:${hex(g, 2)}/${hex(w, 2)}`).join(' ')}${e.length > 8 ? ' ...' : ''} (${e.length} bytes)`);
  console.log(`    ${rows.size} rows differ (got/want)`);
}

// ------------------------------------------------------------------ main
async function main() {
  if (!flag('no-build')) build();
  mkdirSync(OUT, { recursive: true });
  for (const [n, f] of [['double', 'wlib.lbl'], ['hires', 'wlib-h.lbl']]) {
    const l0 = labels(join(ROOT, 'build', 'wire', f));
    console.log(`${n} lib: code ${l0.code_end - 0x9F40} bytes ($9F40-$${hex(l0.code_end)})`);
  }
  console.log(`mode ${MODE}, emulator ${EMU}, variants ${VARIANTS.join(',')}`);
  let fail = 0;
  const port = EMU === 'vice' ? await pickPort() : 0;
  for (const variant of VARIANTS) {
    const dir = join(OUT, variant);
    mkdirSync(dir, { recursive: true });
    const pl = plan(variant);
    const lbl = libLabels(pl, true), lbl0 = libLabels(pl, false);
    const z = EMU === 'z64k';
    if (z && pl.views.length > 31) throw new Error(`Z64K: at most 31 VIEW calls (table $1000), plan has ${pl.views.length}: lower --frames`);
    const bas = join(dir, 'boot.bas'), boot = join(dir, 'boot.prg');
    writeFileSync(bas, basic(pl, z, (z || PLAIN ? lbl0 : lbl).wv_render));
    vs.tok(bas, boot);
    const d64 = join(dir, z ? 'test.d64' : 'test.d81');
    makeDisk(pl, variant, d64, !z && !PLAIN, (z || PLAIN) ? lbl0 : lbl);
    const nv = pl.views.length;
    const accs = pl.views.map((v) => v.exp.acc);
    const mean = accs.reduce((a, b) => a + b, 0) / nv;
    console.log(`--- ${variant}: ${pl.cfg.widthPx}x${pl.cfg.height} ${pl.cfg.mode ? 'double' : 'hires'}, ${nv} VIEW calls, model accesses mean ${mean.toFixed(0)} (min ${Math.min(...accs)}, max ${Math.max(...accs)})`);
    if (z) {
      const r = runZ64k(d64, boot, dir);
      const t = readTable(r.save, dir, nv);
      console.log(`Z64K exit code ${r.rc} (0 = all frames equal; 70 A, 71 R12/R13, 100+k checksum of VIEW k, 200+ BASIC error)`);
      if (r.rc !== 0) { console.log(r.log.split('\n').slice(-5).join('\n')); fail++; }
      if (r.rc >= 100 && r.rc < 200) zdiff(pl, r.save, dir, t ? t.raw[249] : r.rc - 100);
      if (t && r.rc !== 0) {
        console.log(`  at exit: r ${t.raw[248]} fr ${t.raw[249]} idx ${t.raw[250]}`);
        for (let k = 0; k < nv; k++) {
          const q = t.raw.subarray(8 * k, 8 * k + 8);
          console.log(`  VIEW ${k}: A ${q[4]} R12/R13 ${hex(q[5], 2)}/${hex(q[6], 2)} expected ${hex(pl.views[k].exp.r12, 2)}/${hex(pl.views[k].exp.r13, 2)} us ${t[k]}`);
        }
      }
      if (t && r.rc === 0) {
        console.log(`CPU calibration (327680 cycles): ${(t.raw[240] | (t.raw[241] << 8) | (t.raw[242] << 16)) >>> 0} us (1 MHz = 327680, 2 MHz = 163840)`);
        console.log(`time per VIEW (CIA, us): ${t.join(' ')}`);
        const ratio = t.map((u, k) => u / (accs[k] * 15));
        console.log(`  mean ${(t.reduce((a, b) => a + b, 0) / nv).toFixed(0)} us, vs accesses * 15 us: ${(ratio.reduce((a, b) => a + b, 0) / nv).toFixed(2)}`);
      }
    } else {
      const res = await runVice(pl, d64, boot, PLAIN ? lbl0 : lbl, port, dir);
      const [bad, rows] = compareVice(pl, res);
      for (const r of rows) console.log(`  ${String(r.k).padStart(2)} acc ${String(r.acc).padStart(5)}  CIA ${String(r.us).padStart(7)} us  VICE ${String(r.cyc).padStart(8)} cycles  ${r.msg.length ? 'ERROR' : 'ok'}`);
      const ok = rows.filter((r) => !r.msg.length).length;
      if (res.cal) console.log(`  CPU calibration (327680 cycles): ${(res.cal[0] | (res.cal[1] << 8) | (res.cal[2] << 16)) >>> 0} us (1 MHz = 327680, 2 MHz = 163840)`);
      console.log(`${variant}: ${ok}/${rows.length} frames equal (VRAM, R12/R13, FB cleared, extents, accesses), VICE exit ${res.rc}`);
      if (rows.length) {
        const mc = rows.reduce((a, r) => a + r.cyc, 0) / rows.length, mu = rows.reduce((a, r) => a + r.us, 0) / rows.length;
        console.log(`  mean per VIEW: ${mc.toFixed(0)} cycles (VICE stopwatch), ${mu.toFixed(0)} us (CIA); accesses * 15 us = ${(mean * 15).toFixed(0)} us`);
      }
      for (const b of bad) console.log('  ' + b);
      if (bad.length) fail++;
    }
  }
  console.log(fail ? `${fail} variant(s) with errors` : 'all equal');
  process.exit(fail ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
