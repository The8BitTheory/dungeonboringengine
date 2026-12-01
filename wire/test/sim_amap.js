#!/usr/bin/env node
// sim65 test of the automap module dbew.am (wire/amap.s; F 17 AMINIT, F 18 AMDRAW) against its normative model
// tools/js/core/amap.js (docs/specs/W1-wireframe.md "Automap module dbew.am", paragraph "Test sim65").
//
// Usage: node wire/test/sim_amap.js [--seed N] [--random N]
//   Builds build/wire/sim/wsim-am.prg (the sim65 lib with -DSIM -DSIM_AM: amap.s included at $5800 = AM_BASE like in the
//   real build; vaddr / vput write into logs instead of the VDC) and runs scenes: MAPINIT (map in place at $4000),
//   SETPOS, AMINIT, AMDRAW ... Per AMDRAW the sequence of (VRAM address, 2 W bytes) writes, the log counts and the
//   content bytes of the map (marking, bit 6) are compared with amapDraw() / amapMark(); likewise the return codes.
// Sim memory (wsim.cfg): module $5600-$5FFF (checked), custom glyph tables $5400 / $5500 (2026-12-01: the module grew by the reveal),
//   map DMP $4000-$57FF (6 KB: maps up to about 2 800 cells), logs: address low / high bytes $0D00 / $0E00 (one page each),
//   data bytes $6000-$9F3F (16 192 bytes = the bitmap of 40 x 25 cells; with attributes at most 899 cells).
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as M from '../../tools/js/core/map.js';
import * as A from '../../tools/js/core/amap.js';
import { loadProject } from '../../tools/js/cli/dbew-project.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const OUT = join(ROOT, 'build', 'wire', 'sim');
const args = process.argv.slice(2);
const opt = (n, d) => (args.includes(n) ? Number(args[args.indexOf(n) + 1]) : d);
const SEED = opt('--seed', 20261201), NRANDOM = opt('--random', 120);
const DMP_AT = 0x4000, DMP_MAX = 0x1400, ALO = 0x0D00, AHI = 0x0E00, BUF = 0x6000, BUF_MAX = 0x9F40 - 0x6000;
const BUILTIN = A.amapTable();

// ------------------------------------------------------------------ build, run (as sim_view.js)
function build() {
  mkdirSync(OUT, { recursive: true });
  const prg = join(OUT, 'wsim-am.prg');
  const src = [join(HERE, 'sim', 'wsim.c'), join(HERE, 'sim', 'glue.s'), join(ROOT, 'wire', 'wlib.s')];
  const r = spawnSync('cl65', ['-t', 'sim6502', '-g', '-C', join(HERE, 'sim', 'wsim.cfg'), '-O', '--asm-define', 'SIM',
    '--asm-define', 'SIM_AM', '--asm-include-dir', join(ROOT, 'engine'), '--asm-include-dir', join(ROOT, 'wire'),
    '-Ln', prg.replace(/\.prg$/, '.lbl'), '-m', prg.replace(/\.prg$/, '.map'), '-o', prg, ...src], { cwd: OUT, stdio: 'inherit' });
  for (const s of src) { const o = s.replace(/\.[^.]+$/, '.o'); if (existsSync(o)) rmSync(o); }
  if (r.status !== 0) throw new Error('cl65 failed');
  return prg;
}
function labels(prg) {
  const d = {};
  for (const line of readFileSync(prg.replace(/\.prg$/, '.lbl'), 'latin1').split('\n')) {
    const m = /^al ([0-9A-Fa-f]+) \.(\S+)/.exec(line);
    if (m) d[m[2]] = parseInt(m[1], 16);
  }
  return d;
}
const TMP = mkdtempSync(join(tmpdir(), 'wsim-am-'));
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }));
let tmpN = 0;
const le = (v) => [v & 255, (v >> 8) & 255];
class Scene {
  constructor() { this.parts = [Buffer.from('DWS1')]; }
  push(...b) { this.parts.push(Buffer.from(b.flat(2))); return this; }
  seg(addr, data) { this.push(1, le(addr), le(data.length)); this.parts.push(Buffer.from(data)); return this; }
  call(f, x = 0, y = 0, p = [0, 0, 0, 0]) { return this.push(2, f, x, y, p.map(le)); }
  dump(addr, n) { return this.push(3, le(addr), le(n)); }
  encode() { return Buffer.concat([...this.parts, Buffer.from([0])]); }
}
function run(prg, scene) {
  const n = tmpN++;
  const sc = join(TMP, `s${n}`), rs = join(TMP, `r${n}`);
  writeFileSync(sc, scene.encode());
  return new Promise((resolve, reject) => {
    const p = spawn('sim65', ['-c', prg, sc, rs]);
    let txt = '';
    const guard = setTimeout(() => p.kill(), 120000);         // guard against hangs only
    p.stdout.on('data', (d) => { txt += d; });
    p.stderr.on('data', (d) => { txt += d; });
    p.on('close', (code) => {
      clearTimeout(guard);
      if (code) { reject(new Error(`sim65 exit ${code}: ${txt}`)); return; }
      const cycles = parseInt(/(\d+) cycles/.exec(txt)[1], 10);
      const d = readFileSync(rs);
      rmSync(sc); rmSync(rs);
      const items = [];
      let i = 4;
      while (i < d.length) {
        if (d[i] === 0x43) { items.push({ t: 'C', f: d[i + 1], a: d[i + 2] }); i += 13; }
        else if (d[i] === 0x44) {
          const nn = d[i + 3] | (d[i + 4] << 8);
          items.push({ t: 'D', data: d.subarray(i + 5, i + 5 + nn) });
          i += 5 + nn;
        } else { reject(new Error(`result: record ${d[i]} at ${i}`)); return; }
      }
      resolve({ items, cycles });
    });
  });
}
async function pool(jobs, par = Math.max(1, cpus().length)) {
  const res = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(par, jobs.length) }, async () => {
    while (next < jobs.length) { const k = next++; res[k] = await jobs[k](); }
  }));
  return res;
}

// ------------------------------------------------------------------ random numbers, maps
function rng(seed) {                                   // mulberry32
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Synthetic map: w x h, nt tiles with random flags / automap characters, content with markers (bit 7) and seen (bit 6). */
function synthMap(R, w, h, nt) {
  const ri = (n) => Math.floor(R() * n);
  const tiles = [];
  for (let i = 0; i < nt; i++) {
    const flags = (ri(128) & ~1) | (R() < 0.4 ? 16 : 0);
    tiles.push(new M.Tile([ri(4), ri(4), ri(4), ri(4)], ri(4), ri(4), flags, R() < 0.5 ? 0 : ri(256), `t${i}`));
  }
  const cells = Uint8Array.from({ length: w * h }, () => ri(nt));
  const content = Uint8Array.from({ length: w * h }, () => (R() < 0.15 ? 0x80 : 0) | (R() < 0.4 ? 0x40 : 0) | (R() < 0.2 ? ri(8) : 0));
  return new M.Map('synth', w, h, tiles, cells, content, [], 0, 0, 0);
}
const DEMO = loadProject(join(ROOT, 'demo-vector', 'game.toml'));   // the vector demo game (maps main, up, down)
const demoMap = () => DEMO.map('main');
/** Copy with random markers (bit 7, probability p7) and seen bits (bit 6, p6) over the content (item bits kept). */
function withContent(m, R, p7, p6) {
  const c = m.clone();
  for (let i = 0; i < c.content.length; i++) c.content[i] = (c.content[i] & 0x3F) | (R() < p7 ? 0x80 : 0) | (R() < p6 ? 0x40 : 0);
  return c;
}

// ------------------------------------------------------------------ the model of a scene
const SLOT = [0x5400, 0x5500];                         // custom glyph tables
/** Runs the ops against amap.js; returns the expected results per op. */
function modelOps(m0, ops, mapOk) {
  const m = m0.clone();
  const st = { amOk: false, mode: 0, rad: 0, table: BUILTIN, px: m.start % m.width, py: Math.floor(m.start / m.width), dir: m.direction };
  return ops.map((op) => {
    const e = {};
    if (op.t === 'pos') { st.px = op.x; st.py = op.y; st.dir = op.dir; e.a = 0; }
    else if (op.t === 'init') {
      if (op.mode > 1) e.a = 6;
      else { e.a = 0; st.amOk = true; st.mode = op.mode; st.rad = op.r; st.table = op.slot < 0 ? BUILTIN : op.table; }
    } else {
      if (!mapOk || !st.amOk) e.a = 5;
      else if (op.W > 40 || op.H > 25) e.a = 6;
      else {
        e.a = 0;
        if (st.mode === 1 && st.rad === A.AM_REVEAL) A.amapReveal(m, st.px, st.py, st.dir);   // r = 255: view-based reveal
        else if (st.mode === 1 && st.rad > 0) A.amapMark(m, st.px, st.py, st.rad);
        e.writes = [];
        if (op.W > 0 && op.H > 0) {
          const { bm, at } = A.amapDraw(m, st.px, st.py, st.dir, op.W, op.H, st.mode, st.table);
          const n = 2 * op.W;
          for (let cy = 0; cy < op.H; cy++) {
            if (op.p1 !== 0xFFFF) e.writes.push({ addr: (op.p1 + 80 * cy) & 0xFFFF, data: at.subarray(cy * n, cy * n + n) });
            for (let r = 0; r < 8; r++) e.writes.push({ addr: (op.p0 + 80 * (8 * cy + r)) & 0xFFFF, data: bm.subarray((cy * 8 + r) * n, (cy * 8 + r) * n + n) });
          }
        }
      }
      e.content = Uint8Array.from(m.content);
    }
    return e;
  });
}

// ------------------------------------------------------------------ running a scene
let LB = null, PRG = null;
let nScenes = 0, nDraws = 0, nCalls = 0, nBytes = 0, nFail = 0;
const fail = (name, msg) => { nFail++; if (nFail <= 25) console.log(`FAIL ${name}: ${msg}`); };

async function runScene(name, m, ops, mapinit = true) {
  const exp = modelOps(m, ops, mapinit);
  const dmp = M.toDmp(m, DMP_AT).subarray(2);
  if (dmp.length > DMP_MAX) throw new Error(`${name}: DMP ${dmp.length} bytes > $${DMP_MAX.toString(16)}`);
  const nc = m.width * m.height, cont = DMP_AT + M.HEADER + nc;
  const sc = new Scene().call(0);
  if (mapinit) sc.seg(DMP_AT, dmp).call(1, 0, 0, [DMP_AT, 0, 0, 0]);
  const ptr = (lab) => LB[lab] + 1;                   // operand of the store: pointer into the log
  ops.forEach((op, i) => {
    if (op.t === 'pos') { sc.call(2, op.dir, 0, [op.y * m.width + op.x, 0, 0, 0]); return; }
    if (op.t === 'init') {
      if (op.slot >= 0) sc.seg(SLOT[op.slot], op.table);
      sc.call(17, op.mode, op.r, [op.slot < 0 ? 0 : SLOT[op.slot], 0, 0, 0]);
      return;
    }
    sc.seg(ptr('sim_al'), le(ALO)).seg(ptr('sim_ah'), le(AHI)).seg(ptr('sim_vd'), le(BUF));
    sc.call(18, op.W, op.H, [op.p0, op.p1, 0, 0]);
    sc.dump(ptr('sim_al'), 2).dump(ptr('sim_ah'), 2).dump(ptr('sim_vd'), 2);
    const e = exp[i];
    if (e.writes && e.writes.length) {
      const nW = e.writes.length, len = nW * e.writes[0].data.length;
      sc.dump(ALO, nW).dump(AHI, nW).dump(BUF, len);
    }
    if (mapinit) sc.dump(cont, nc);
  });
  const r = await run(PRG, sc);
  const it = r.items;
  let k = 0;
  const next = () => it[k++];
  const chk = (x) => { if (x.a !== 0) throw new Error(`${name}: set-up call A=${x.a}`); };
  chk(next());
  if (mapinit) chk(next());
  const p = (d) => d[0] | (d[1] << 8);
  nScenes++;
  ops.forEach((op, i) => {
    const e = exp[i];
    const c = next();
    nCalls++;
    const lab = `${name} op ${i} ${JSON.stringify({ ...op, table: undefined })}`;
    if (c.a !== e.a) fail(lab, `A = ${c.a}, expected ${e.a}`);
    if (op.t !== 'draw') return;
    nDraws++;
    const pa = next().data, pv = next().data, pd = next().data;
    const nW = e.writes ? e.writes.length : 0, w1 = nW ? e.writes[0].data.length : 0;
    nBytes += nW * w1;
    let ok = true;
    if (c.a !== 0 || !e.writes) {
      if (p(pa) !== ALO || p(pv) !== AHI || p(pd) !== BUF) { fail(lab, 'VRAM writes logged although the call failed'); ok = false; }
    } else if (p(pa) !== ALO + nW || p(pv) !== AHI + nW || p(pd) !== BUF + nW * w1) {
      fail(lab, `write counts: ${p(pa) - ALO} / ${p(pv) - AHI} address pairs, ${p(pd) - BUF} bytes; expected ${nW} / ${nW} / ${nW * w1}`); ok = false;
    }
    if (nW && c.a === 0) {
      const lo = next().data, hi = next().data, dat = next().data;
      if (ok) for (let q = 0; q < nW; q++) {
        const ad = lo[q] | (hi[q] << 8);
        if (ad !== e.writes[q].addr) { fail(lab, `write ${q}: VRAM address $${ad.toString(16)}, expected $${e.writes[q].addr.toString(16)}`); break; }
        const got = dat.subarray(q * w1, (q + 1) * w1), want = e.writes[q].data;
        const j = got.findIndex((v, z) => v !== want[z]);
        if (j >= 0) { fail(lab, `write ${q} (address $${ad.toString(16)}) byte ${j}: sim $${got[j].toString(16)} <> model $${want[j].toString(16)}`); break; }
      }
    }
    if (mapinit) {
      const cdata = next().data;
      const j = cdata.findIndex((v, q) => v !== e.content[q]);
      if (j >= 0) fail(lab, `content cell ${j} (x ${j % m.width}, y ${Math.floor(j / m.width)}): sim $${cdata[j].toString(16)} <> model $${e.content[j].toString(16)}`);
    }
  });
  return r.cycles;
}

// ------------------------------------------------------------------ cases
const fits = (W, H, p1) => 16 * W * H + (p1 === 0xFFFF ? 0 : 2 * W * H) <= BUF_MAX;
const rtable = (R) => Uint8Array.from({ length: 144 }, () => Math.floor(R() * 256));
const rint = (R, n) => Math.floor(R() * n);

/** AMDRAW op: VRAM addresses chosen so that bitmap and attributes stay below $10000; p1 undefined = random ($FFFF 25 %). */
function drawOp(R, W, H, p1) {
  const hh = Math.min(H, 26), ww = Math.min(W, 41);
  const p0 = rint(R, 0xFFFF - 80 * 8 * hh - 2 * ww - 8);
  let pa = p1;
  if (pa === undefined) pa = R() < 0.25 ? 0xFFFF : rint(R, 0xFFFF - 80 * hh - 2 * ww - 8);
  if (W <= 40 && H <= 25 && !fits(W, H, pa)) pa = 0xFFFF;
  return { t: 'draw', W, H, p0, p1: pa };
}
const init = (R, mode, r, own) => ({ t: 'init', mode, r, slot: own ? rint(R, 2) : -1, table: own ? rtable(R) : null });
const pos = (x, y, dir) => ({ t: 'pos', x, y, dir });
const SIZES = [[0, 0], [0, 5], [5, 0], [1, 1], [2, 2], [3, 3], [1, 25], [40, 1], [40, 22], [35, 25], [40, 25], [39, 24], [7, 8], [18, 18], [4, 17], [17, 4], [9, 9], [10, 10]];

async function main() {
  PRG = build();
  LB = labels(PRG);
  const mapTxt = readFileSync(PRG.replace(/\.prg$/, '.map'), 'latin1');
  const am = /^WAMAP\s+([0-9A-F]+)\s+([0-9A-F]+)/m.exec(mapTxt);
  if (!am) throw new Error('segment WAMAP missing in the map file');
  const amEnd = parseInt(am[2], 16);
  if (parseInt(am[1], 16) !== 0x5600 || amEnd >= 0x6000) throw new Error(`module $${am[1]}-$${am[2]}: expected $5600 ... below $6000`);
  for (const l of ['sim_al', 'sim_ah', 'sim_vd']) if (LB[l] === undefined) throw new Error(`label ${l} missing`);
  console.log(`module $5600-$${amEnd.toString(16).toUpperCase()}, custom tables $5400 / $5500`);

  const R = rng(SEED);
  const jobs = [];
  const add = (name, m, ops, mapinit = true) => jobs.push(() => runScene(name, m, ops, mapinit));
  const demo = demoMap();
  const small = synthMap(R, 3, 2, 5);
  const tpos = (m) => {                                // corners, edge centres, centre
    const xs = [0, m.width >> 1, m.width - 1], ys = [0, m.height >> 1, m.height - 1];
    return ys.flatMap((y) => xs.map((x) => [x, y]));
  };
  const clearSeen = (m) => { for (let c = 0; c < m.content.length; c++) m.content[c] &= ~0x40; return m; };

  // 1. edge cases: every mode x radius 0/1/2 x table (built-in / own) x attributes (normal / $FFFF); nine positions
  //    (corners, edge centres, centre) with window sizes and directions in turn, then every size next to the map corner;
  //    demo-vector map with random markers / seen bits, and a 3 x 2 map (windows beyond all four edges)
  for (const [mn, m0] of [['demo', withContent(demo, R, 0.15, 0.3)], ['small', small]]) {
    for (const mode of [0, 1]) for (const rad of [0, 1, 2]) for (const own of [false, true]) for (const noat of [false, true]) {
      const ops = [init(R, mode, rad, own)];
      let q = 0;
      for (const [x, y] of tpos(m0)) {
        const [W, H] = SIZES[q % SIZES.length];
        ops.push(pos(x, y, q & 3), drawOp(R, W, H, noat ? 0xFFFF : undefined));
        q++;
      }
      SIZES.forEach(([W, H], z) => {
        ops.push(pos(Math.min(m0.width - 1, z % 3), Math.min(m0.height - 1, z % 2), z & 3), drawOp(R, W, H, noat ? 0xFFFF : undefined));
      });
      add(`edge ${mn} mode ${mode} r ${rad} ${own ? 'own' : 'builtin'} ${noat ? 'noattr' : 'attr'}`, m0, ops);
    }
  }
  // 2. odd / even W and H
  for (const mode of [0, 1]) {
    const ops = [init(R, mode, 1, false), pos(5, 5, 1)];
    for (const W of [1, 2, 3, 4, 5, 6, 37, 38, 39, 40]) for (const H of [1, 2, 3, 4, 22, 23, 24, 25]) ops.push(drawOp(R, W, H));
    add(`parity mode ${mode}`, withContent(demo, R, 0.1, 0.2), ops);
  }
  // 3. long and tall maps (255 columns / 255 rows), windows across all four edges
  for (const [w, h] of [[255, 1], [255, 9], [1, 255], [9, 255], [200, 11], [2, 255]]) {
    const m0 = synthMap(R, w, h, 9);
    for (const mode of [0, 1]) {
      const ops = [init(R, mode, mode ? 2 : 0, false)];
      let q = 0;
      for (const x of [0, 1, 19, w >> 1, w - 20, w - 2, w - 1]) for (const y of [0, 1, 12, h >> 1, h - 13, h - 2, h - 1]) {
        if (x < 0 || y < 0 || x >= w || y >= h || (q++ % 3)) continue;
        ops.push(pos(x, y, q & 3), drawOp(R, 1 + rint(R, 40), 1 + rint(R, 25)));
      }
      add(`long ${w}x${h} mode ${mode}`, m0, ops);
    }
  }
  // 4b. view-based reveal (r = 255): the three demo-vector maps, every cell x 4 directions (mark only, content compared
  //     after each call), plus synthetic maps with random BLOCKSIGHT including edge-hugging positions and 255-wide maps
  for (const f of Object.keys(DEMO.data.maps)) {
    const m0 = clearSeen(DEMO.map(f));
    for (let y0 = 0; y0 < m0.height; y0 += 4) {
      const ops = [init(R, 1, 255, false)];
      for (let y = y0; y < Math.min(m0.height, y0 + 4); y++) for (let x = 0; x < m0.width; x++) for (let d = 0; d < 4; d++) ops.push(pos(x, y, d), drawOp(R, 0, 0, 0xFFFF));
      add(`reveal ${f} rows ${y0}-`, m0, ops);
    }
  }
  for (const [w, h] of [[3, 2], [5, 5], [7, 6], [255, 9], [9, 255]]) {
    const m0 = clearSeen(synthMap(R, w, h, 9));
    const ops = [init(R, 1, 255, false)];
    for (let k = 0; k < 60; k++) ops.push(pos(rint(R, w), rint(R, h), rint(R, 4)), drawOp(R, k % 5 ? 0 : 1 + rint(R, 12), k % 5 ? 0 : 1 + rint(R, 12)));
    for (const [x, y] of [[0, 0], [w - 1, 0], [0, h - 1], [w - 1, h - 1]]) for (let d = 0; d < 4; d++) ops.push(pos(x, y, d), drawOp(R, 0, 0, 0xFFFF));
    add(`reveal synth ${w}x${h}`, m0, ops);
  }
  // 4. marking: radius 0 ... 3 (255 is the reveal, 4b), W = 0 / H = 0 (mark only), repeated calls accumulate
  for (const rad of [0, 1, 2, 3, 254]) {
    const ops = [init(R, 1, rad, false)];
    for (const [x, y, W, H] of [[0, 0, 0, 0], [19, 15, 0, 7], [10, 8, 6, 0], [10, 8, 1, 1], [3, 12, 40, 25], [0, 15, 20, 20], [19, 0, 20, 20]]) {
      ops.push(pos(x, y, (x + y) & 3), drawOp(R, W, H, 0xFFFF));
    }
    add(`mark r ${rad}`, clearSeen(withContent(demo, R, 0.1, 0)), ops);
  }
  // 5. error returns: without MAPINIT (5), without AMINIT (5), mode 2 (6, settings kept), W > 40, H > 25 (6, no marking)
  add('err no MAPINIT', demo, [init(R, 0, 0, false), drawOp(R, 10, 10), drawOp(R, 41, 10)], false);
  add('err no AMINIT / mode 2 / ranges', clearSeen(withContent(demo, R, 0.1, 0)), [
    drawOp(R, 10, 10), drawOp(R, 41, 26), init(R, 2, 1, false), drawOp(R, 10, 10), init(R, 255, 1, false), drawOp(R, 0, 0),
    init(R, 1, 1, false), drawOp(R, 41, 10), drawOp(R, 40, 26), drawOp(R, 255, 0), drawOp(R, 0, 255),
    pos(4, 4, 2), drawOp(R, 41, 0),
    { t: 'init', mode: 2, r: 0, slot: 1, table: rtable(R) }, drawOp(R, 12, 9),      // failed AMINIT keeps mode 1, r 1, table
    drawOp(R, 40, 0), drawOp(R, 0, 25), drawOp(R, 40, 25, 0xFFFF),
  ]);
  // 6. random scenes (fixed seed)
  for (let s = 0; s < NRANDOM; s++) {
    let w, h;
    if (R() < 0.15) { w = R() < 0.5 ? 255 : 1 + rint(R, 12); h = w === 255 ? 1 + rint(R, 10) : 255; }
    else { w = 1 + rint(R, R() < 0.5 ? 8 : 50); h = 1 + rint(R, R() < 0.5 ? 8 : 45); }
    if (w * h > 2400) h = Math.max(1, Math.floor(2400 / w));   // DMP area $1400 (sim layout, 2026-12-01)
    const m0 = R() < 0.2 ? withContent(demo, R, 0.2, 0.3) : synthMap(R, w, h, 1 + rint(R, 20));
    const ops = [];
    const nOps = 8 + rint(R, 8);
    for (let k = 0; k < nOps; k++) {
      const q = R();
      if (q < 0.2 || k === 0) {
        const rr = R();
        ops.push(init(R, R() < 0.5 ? 0 : 1, rr < 0.3 ? 0 : rr < 0.6 ? 1 : rr < 0.9 ? 2 : rint(R, 256), R() < 0.4));
      } else if (q < 0.55) {
        const edge = R() < 0.35;
        const x = edge && R() < 0.5 ? (R() < 0.5 ? 0 : m0.width - 1) : rint(R, m0.width);
        const y = edge && R() < 0.5 ? (R() < 0.5 ? 0 : m0.height - 1) : rint(R, m0.height);
        ops.push(pos(x, y, rint(R, 4)));
      } else {
        const pick = (n) => { const v = R(); return v < 0.1 ? 0 : v < 0.2 ? 1 : v < 0.3 ? n : v < 0.35 ? n + 1 + rint(R, 200) : rint(R, n + 1); };
        ops.push(drawOp(R, pick(40), pick(25)));
      }
    }
    add(`random ${s} (${m0.width}x${m0.height})`, m0, ops);
  }
  const t0 = Date.now();
  const cyc = await pool(jobs);
  console.log(`${nScenes} scenes, ${nCalls} calls (${nDraws} AMDRAW), ${nBytes} VRAM bytes compared, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  console.log(`max cycles of a scene ${Math.max(...cyc)}`);
  console.log(nFail ? `FAILED: ${nFail} mismatches` : 'all equal to amap.js');
  process.exit(nFail ? 1 : 0);
}
main().catch((e) => { console.error(e); process.exit(2); });
