#!/usr/bin/env node
// sim65 test of the dbew render core (docs/specs/W1-wireframe.md 9): frame buffer of wv_render / VIEW byte-identical
// with render() of tools/js/core/wire.js over the demo map, plus cycles per render.
//
// Usage: node wire/test/sim_view.js [--full] [--no-cycles] [--max] [--phases] [--only <config>]
//   default      every 4th walkable cell x 4 directions x all poses (direct, rb_*), VIEW path (SETPOS/MOVE/VIEW k
//                against animPose) on a few cells; cycles: average over the tested cases
//   --full       all walkable cells, VIEW path on all walkable cells; with --max per-case maximum over all
//   --max        per-case cycles (one sim65 run per case; default: the tested subset) -> max and average
//   --phases     cycle shares: clear + pose, cells + face tests, z setup + division, z loops, edge pass (extra builds
//                with SIM_NOFACES, SIM_NOEDGES, SIM_NOZ, SIM_NOZL: phases skipped)
//   --defs A,B   extra assembler defines for the main build (e.g. SIM_NOERUN, SIM_NOVRUN: span drawing skipped)
// Builds build/wire/sim/wsim.prg (double) and wsim-h.prg (-DHIRES) (cl65, lib with -DSIM: VIEW without transfer).
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, mkdtempSync } from 'node:fs';
import { tmpdir, cpus } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as W from '../../tools/js/core/wire.js';
import * as M from '../../tools/js/core/map.js';
import * as SPR from '../../tools/js/core/wspr.js';
import { viewOf, CONFIG_NAMES, addLadders } from './views.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const OUT = join(ROOT, 'build', 'wire', 'sim');
const args = process.argv.slice(2);
const FULL = args.includes('--full'), NOCYC = args.includes('--no-cycles');
const MAX = args.includes('--max'), PHASES = args.includes('--phases');
const EXTRA = args.includes('--defs') ? args[args.indexOf('--defs') + 1].split(',') : [];
const ONLY = args.includes('--only') ? args[args.indexOf('--only') + 1] : null;
const DMP_AT = 0x4000, DWG_AT = 0x6000, FB = 0x8000;

const CONFIGS = CONFIG_NAMES.map((name) => ({ name, vp: viewOf(name), spr: name.endsWith('-spr') }));
const SW_AT = 0x4800;

// ------------------------------------------------------------------ build, run
function build(name, defs = []) {
  mkdirSync(OUT, { recursive: true });
  const prg = join(OUT, `${name}.prg`);
  const src = [join(HERE, 'sim', 'wsim.c'), join(HERE, 'sim', 'glue.s'), join(ROOT, 'wire', 'wlib.s')];
  const r = spawnSync('cl65', ['-t', 'sim6502', '-g', '-C', join(HERE, 'sim', 'wsim.cfg'), '-O', '--asm-define', 'SIM',
    ...defs.flatMap((d) => ['--asm-define', d]), '--asm-include-dir', join(ROOT, 'engine'),
    '--asm-include-dir', join(ROOT, 'wire'), '-Ln', prg.replace(/\.prg$/, '.lbl'), '-m', prg.replace(/\.prg$/, '.map'),
    '-o', prg, ...src], { cwd: OUT, stdio: 'inherit' });
  for (const s of src) { const o = s.replace(/\.[^.]+$/, '.o'); if (existsSync(o)) rmSync(o); }
  if (r.status !== 0) throw new Error(`cl65 failed (${name})`);
  const map = readFileSync(prg.replace(/\.prg$/, '.map'), 'latin1');
  const lo = /^WLOW\s+([0-9A-F]+)\s+([0-9A-F]+)/m.exec(map);
  if (lo && parseInt(lo[2], 16) > 0x1BFF) throw new Error(`LOWSEG ends at $${lo[2]} (limit $1BFF)`);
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

const TMP = mkdtempSync(join(tmpdir(), 'wsim-'));
process.on('exit', () => rmSync(TMP, { recursive: true, force: true }));
let tmpN = 0;

class Scene {
  constructor() { this.parts = [Buffer.from('DWS1')]; }
  clone() { const s = new Scene(); s.parts = this.parts.slice(); return s; }
  push(...b) { this.parts.push(Buffer.from(b.flat(2))); return this; }
  seg(addr, data) { this.push(1, le(addr), le(data.length)); this.parts.push(Buffer.from(data)); return this; }
  call(f, x = 0, y = 0, p = [0, 0, 0, 0]) { return this.push(2, f, x, y, p.map(le)); }
  dump(addr, n) { return this.push(3, le(addr), le(n)); }
  clear(addr, n) { return this.push(4, le(addr), le(n)); }
  render(t, pos, n = 0, vh = 0) { return this.push(t, pos.x, pos.y, pos.v, pos.pose, t === 5 ? [le(n), vh] : []); }
  encode() { return Buffer.concat([...this.parts, Buffer.from([0])]); }
}
const le = (v) => [v & 255, (v >> 8) & 255];

/** sim65 run (async) -> {items, cycles}; items: {t: 'C', f, a, x, y, p} | {t: 'D', addr, data} | {t: 'F', data} */
function run(prg, scene, fbLen) {
  const n = tmpN++;
  const sc = join(TMP, `s${n}`), rs = join(TMP, `r${n}`);
  writeFileSync(sc, scene.encode());
  return new Promise((resolve, reject) => {
    const p = spawn('sim65', ['-c', prg, sc, rs]);
    let txt = '';
    const guard = setTimeout(() => p.kill(), 600000);         // guard against hangs only
    p.stdout.on('data', (d) => { txt += d; });
    p.stderr.on('data', (d) => { txt += d; });
    p.on('close', (code) => {
      clearTimeout(guard);
      if (code) { reject(new Error(`sim65 exit ${code}: ${txt}`)); return; }
      const cycles = parseInt(/(\d+) cycles/.exec(txt)[1], 10);
      const d = readFileSync(rs);
      rmSync(sc); rmSync(rs);
      if (d.subarray(0, 4).toString() !== 'DWR1') { reject(new Error('result: magic')); return; }
      const items = [];
      let i = 4;
      while (i < d.length) {
        const t = String.fromCharCode(d[i]);
        if (t === 'C') {
          items.push({ t, f: d[i + 1], a: d[i + 2], x: d[i + 3], y: d[i + 4], p: [0, 1, 2, 3].map((k) => d[i + 5 + 2 * k] | (d[i + 6 + 2 * k] << 8)) });
          i += 13;
        } else if (t === 'D') {
          const nn = d[i + 3] | (d[i + 4] << 8);
          items.push({ t, addr: d[i + 1] | (d[i + 2] << 8), data: d.subarray(i + 5, i + 5 + nn) });
          i += 5 + nn;
        } else if (t === 'F') {
          items.push({ t, data: d.subarray(i + 1, i + 1 + fbLen) });
          i += 1 + fbLen;
        } else { reject(new Error(`result: record ${d[i]} at ${i}`)); return; }
      }
      resolve({ items, cycles });
    });
  });
}

/** Runs the jobs (functions returning promises) with limited parallelism. */
async function pool(jobs, par = Math.max(1, cpus().length)) {
  const res = new Array(jobs.length);
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(par, jobs.length) }, async () => {
    while (next < jobs.length) { const k = next++; res[k] = await jobs[k](); }
  }));
  return res;
}

/** Row group masks (rgm_l/rgm_h, bit g = bytes 8 g ... 8 g + 7): missing bits over nonzero groups (bug), set and
 *  truly nonzero groups (tightness). gl, gh: vh bytes each. */
function maskCheck(fb, gl, gh, vw, vh, st, what) {
  for (let r = 0; r < vh; r++) {
    const m = gl[r] | (gh[r] << 8);
    for (let g = 0; 8 * g < vw; g++) {
      let nz = false;
      for (let b = 8 * g; b < Math.min(8 * g + 8, vw); b++) if (fb[r * vw + b]) { nz = true; break; }
      const set = (m >> g) & 1;
      st.set += set; st.nz += nz ? 1 : 0;
      if (nz && !set) { if (st.miss++ < 5) console.log(`FAIL mask ${what}: row ${r} group ${g} nonzero, bit not set`); }
    }
    if (m >> Math.ceil(vw / 8)) st.extra++;
  }
}

/** W5: attribute bytes from the colour state of the lib after a render (colc, mark ranges elo/ehi, marks in the work area),
 *  decoded with the rule of the transfer (xattr in xfer.s); marks outside the ranges count as errors (st.out). */
function resolveAttr(d, colc, ext, marks, st) {
  const C = d.color, vw = d.vw, ah = C.ah;
  const attr = new Uint8Array(vw * ah);
  for (let r = 0; r < ah; r++) {
    const lo = ext[r], hi = ext[25 + r];
    for (let c = 0; c < vw; c++) {
      const m = marks[r * vw + c], ci = colc[c];
      let col = ci === C.n ? C.l2 : C.ramp[ci];   // colc = n: cell column mostly inside an opening (layer-2 colour)
      if (m) {
        if (c < lo || c >= hi) st.out++;
        if (m === 0x80) col = C.l2;
        else if (m & 0x80) col = C.ramp[(m & 0x7F) - 1];
        else if (m & 0x70) {                          // W5 shade bits (as xshade in shade.s)
          let e = Math.min(C.n - 1, Math.max(ci, 7 - ((m >> 4) & 7)));
          if ((m & 15) && (m & 15) - 1 < e) e = (m & 15) - 1;
          col = C.ramp[e];
        } else if (m - 1 < ci) col = C.ramp[m - 1];
      }
      attr[r * vw + c] = col;
    }
  }
  return attr;
}

function firstDiff(got, exp, vw) {
  for (let i = 0; i < exp.length; i++) {
    if (got[i] !== exp[i]) return `row ${Math.floor(i / vw)} byte ${i % vw}: sim $${got[i].toString(16)} <> ref $${exp[i].toString(16)}`;
  }
  return got.length === exp.length ? null : 'length';
}

// ------------------------------------------------------------------ test
const m = M.loadsToml(readFileSync(join(ROOT, 'demo', 'demo.toml'), 'utf8'), 'demo.toml');
addLadders(m);                                         // ladders (views.js)
const tile = W.mapAccess(m);
const dmp = M.toDmp(m, DMP_AT).subarray(2);
// W3: map copy with items (content bits 0-5) in every fifth cell, item 1/2 -> set 0, item 3 without set
const mi = m.clone();
for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
  if ((x * 7 + y * 3) % 5 === 0) mi.content[y * m.width + x] = (mi.content[y * m.width + x] & 0xC0) | (1 + ((x + y) % 3));
}
const dmpi = M.toDmp(mi, DMP_AT).subarray(2);
const ITEMSET = [0, 1, 1, 0];
const ITEMPH = 1;
/** Goblin SW for the mode of cfg (the set is built for its own view; parity only needs identical bytes). */
function goblinSw(cfg) {
  const f = join(ROOT, 'demo', 'wire', 'goblin.toml');
  if (!existsSync(join(ROOT, 'build', 'demo', 'art', 'goblin.png'))) throw new Error('build/demo/art/goblin.png missing: node demo/build.js');
  const view = readFileSync(join(ROOT, 'demo', 'wire', 'view.toml'), 'utf8');
  const vtxt = view.replace(/^mode\s*=\s*"(hires|double)"/m, `mode = "${cfg.mode === W.MODE_DOUBLE ? 'double' : 'hires'}"`);
  const r = SPR.buildSw(readFileSync(f, 'utf8'), (q) => (q === 'view.toml' ? new TextEncoder().encode(vtxt)
    : (existsSync(join(dirname(f), q)) ? new Uint8Array(readFileSync(join(dirname(f), q))) : null)));
  return r.content;
}
const OBJREL = [[0, 1], [0, 2], [1, 1], [-1, 1], [0, 3], [2, 2], [-2, 3], [1, 4], [0, 0], [3, 1]];
const DXY = [[0, -1], [1, 0], [0, 1], [-1, 0]];
/** Objects of a frame: OBJREL cells relative to the view (i right, j forward), inside the map. */
function objsFor(c) {
  const [fx, fy] = DXY[c.v], [rx, ry] = DXY[(c.v + 1) & 3];
  const out = [];
  OBJREL.forEach(([i, j], k) => {
    const x = c.x + i * rx + j * fx, y = c.y + i * ry + j * fy;
    if (x < 0 || y < 0 || x >= m.width || y >= m.height) return;
    out.push({ cell: y * m.width + x, set: k === 7 ? 1 : 0, dir: [0, 1, 2, 3, 0xFF][k % 5], phase: k,
      flags: (k % 5) | (k === 6 ? 0x40 : 0) | (k === 3 ? 0x80 : 0) });
  });
  return out;
}
const objBytes = (objs) => [objs.length, ...objs.flatMap((o) => [o.cell & 255, o.cell >> 8, o.set, o.dir, o.phase, o.flags])];
const walk = [];
for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) if (!(tile(x, y).flags & 1)) walk.push([x, y]);
const cells = FULL ? walk : walk.filter((_, i) => i % 4 === 0);
const viewCells = FULL ? walk : walk.filter((_, i) => i % 16 === 5);

// build-time mode (spec 8): double configs run the double build wsim.prg, hires configs the -DHIRES build wsim-h.prg
const PRGS = {};
const prgOf = (mode) => (PRGS[mode] ||= build(mode ? 'wsim' : 'wsim-h', mode ? EXTRA : [...EXTRA, 'HIRES']));
let fails = 0;
const summary = [];

for (const C of CONFIGS) {
  if (ONLY && C.name !== ONLY) continue;
  const cfg = W.parseWire(C.vp);
  const dwg = W.bakeDwg(cfg);
  const d = W.parseDwg(dwg.content);
  const fbLen = d.vw * d.vh;
  if (dwg.content.length > 0x2000) throw new Error(`${C.name}: DWG (with the W5 work area) ${dwg.content.length} bytes > $2000`);
  const prg = prgOf(d.mode);
  const lb = labels(prg);
  const setup = new Scene().seg(DMP_AT, C.spr ? dmpi : dmp).seg(DWG_AT, dwg.content)
    .call(0).call(1, 0, 0, [DMP_AT, 0, 0, 0]).call(12, 0, 0, [DWG_AT, 0xFFFF, 0, 0]).call(15, 0, 0, [0, 0x4000, 0, 0]);
  let nSetup = 4;
  let scene = null;
  // the set-up loader (dbew.ini, WLDR at $8000) lies in the frame buffer area until the first wv_render clears it; the
  // direct and cycle runs clear it in the scene (setupD) so that no render pays the clear, the VIEW path runs the lib's clear
  const LDR_AREA = [FB, 0x1F40];
  if (C.spr) {                                        // W3: SPRITESET 0, ITEMSET 1, 2
    const sw = goblinSw(cfg);
    setup.seg(SW_AT, sw).call(9, 0, 0, [SW_AT, 0, 0, 0]).call(10, 1, 1).call(10, 2, 1).seg(0x0C08, [ITEMPH]);
    nSetup += 3;
    const sets = [W.parseSw(sw), null, null, null, null, null, null, null];
    const tilei = W.mapAccess(mi);
    scene = (c) => ({ objs: objsFor(c), content: (x, y) => mi.content[y * m.width + x], itemSet: ITEMSET.concat(new Array(60).fill(0)),
      itemPhase: ITEMPH, sets, mapW: m.width, mapH: m.height, tile: tilei });
  }
  const setupD = setup.clone().clear(...LDR_AREA);
  const refRender = (c) => (scene ? W.render(d, scene(c).tile, c, scene(c)) : W.render(d, tile, c));
  // W5: after every render dump colc, the mark ranges (elo, ehi: 25 each) and the marks; clear the marks (the transfer does it)
  const COL = d.color;
  const workAt = COL ? DWG_AT + COL.work : 0, nWork = COL ? d.vw * COL.ah : 0;
  const colDump = (sc) => (COL ? sc.dump(lb.colc, d.vw).dump(lb.elo, 50).dump(workAt, nWork).clear(workAt, nWork) : sc);
  const NCD = (COL ? 3 : 0) + (scene ? 1 : 0);        // items per render (W5 colour state; nbl with sprites)
  const nblDump = (sc) => (scene ? sc.dump(lb.nbl, 1).clear(lb.nbl, 1) : sc);
  const ast = { out: 0, bad: 0, ok: 0 };
  const attrCheck = (items, exp, what) => {
    const a = resolveAttr(d, items[0].data, items[1].data, items[2].data, ast);
    const e = firstDiff(a, exp, d.vw);
    if (e) { if (ast.bad++ < 10) console.log(`FAIL attr ${C.name} ${what}: ${e}`); } else ast.ok++;
  };
  const checkSetup = (items) => {
    for (let k = 0; k < nSetup; k++) if (items[k].a !== 0) throw new Error(`${C.name}: setup call F=${items[k].f} A=${items[k].a}`);
  };

  // 1. direct: rb_* + wv_render
  const cases = [];
  for (const [x, y] of cells) for (let v = 0; v < 4; v++) for (let pose = 0; pose < d.npose; pose++) cases.push({ x, y, v, pose });
  const CH = 200;
  const jobs = [];
  for (let k = 0; k < cases.length; k += CH) {
    const part = cases.slice(k, k + CH);
    jobs.push(async () => {
      const sc = setupD.clone();
      for (const c of part) {
        if (scene) sc.seg(0x0C50, objBytes(objsFor(c)));
        nblDump(colDump(sc.render(5, c, fbLen, d.vh)));
      }
      const r = await run(prg, sc, fbLen + 2 * d.vh);
      checkSetup(r.items);
      return part.map((c, n) => [c, r.items[nSetup + n * (1 + NCD)].data, r.items.slice(nSetup + n * (1 + NCD) + 1, nSetup + (n + 1) * (1 + NCD))]);
    });
  }
  let nok = 0, nbad = 0, nbOk = 0, nbBad = 0, nbSum = 0;
  const mst = { miss: 0, set: 0, nz: 0, extra: 0 };
  for (const res of await pool(jobs)) {
    for (const [c, all, cd] of res) {
      const got = all.subarray(0, fbLen);
      maskCheck(got, all.subarray(fbLen, fbLen + d.vh), all.subarray(fbLen + d.vh), d.vw, d.vh, mst,
        `${C.name} x=${c.x} y=${c.y} v=${c.v} pose=${c.pose}`);
      const ref = refRender(c);
      if (COL) attrCheck(cd, ref.attr, `x=${c.x} y=${c.y} v=${c.v} pose=${c.pose}`);
      if (scene) {                                    // adaptive step frames: blits that reached the line loop
        const nb = cd[cd.length - 1].data[0];
        nbSum += nb;
        if (nb === ref.stats.blits) nbOk++;
        else if (nbBad++ < 10) console.log(`FAIL nbl ${C.name} x=${c.x} y=${c.y} v=${c.v} pose=${c.pose}: sim ${nb} <> ref ${ref.stats.blits}`);
      }
      const exp = ref.bitmap;
      const e = firstDiff(got, exp, d.vw);
      if (e) { if (nbad++ < 10) console.log(`FAIL ${C.name} x=${c.x} y=${c.y} v=${c.v} pose=${c.pose}: ${e}`); } else nok++;
    }
  }
  console.log(`${C.name}: direct ${nok}/${cases.length} ok`);
  if (scene) {
    console.log(`${C.name}: sprite count (nbl) ${nbOk}/${cases.length} ok, mean ${(nbSum / cases.length).toFixed(2)} per frame`);
    fails += nbBad;
  }
  if (COL) {
    console.log(`${C.name}: attributes ${ast.ok}/${cases.length} ok, ${ast.out} marks outside the mark ranges`);
    fails += ast.bad + ast.out;
  }
  console.log(`${C.name}: row group masks: ${mst.miss} missing bits, ${mst.extra} bits beyond VW; set groups `
    + `${(mst.set / cases.length).toFixed(1)} per frame vs nonzero ${(mst.nz / cases.length).toFixed(1)} `
    + `(${(100 * mst.nz / Math.max(1, mst.set)).toFixed(1)} % tight)`);
  fails += nbad + mst.miss + mst.extra;

  // 2. VIEW path: SETPOS, VIEW 0; MOVE act, VIEW 1 ... P3 against animPose (configurations without sprites). Adaptive step
  //    frames: before MOVE nbl is set to a count below / at the DWG threshold (alternating), frames and poses as the model;
//    every move with an empty and a non-empty Kernal keyboard buffer (NDX $D0 = 0 / 3: fast turn)
  const vjobs = (C.spr ? [] : viewCells).map(([x, y]) => async () => {
    const sc = setup.clone();
    const plan = [];
    for (let v = 0; v < 4; v++) {
      for (let act = 0; act < 7; act++) for (const fast of [0, 1]) {   // keys waiting (NDX $D0): fast turn (steps ignore it)
        colDump(sc.call(2, v, 0, [y * m.width + x, 0, 0, 0]).call(4, 0, 1).dump(FB, fbLen).clear(FB, fbLen).dump(lb.rgm_l, 400).clear(lb.rgm_l, 400));
        const cnt = (v + act) & 1 ? (d.adapt || 3) : Math.max(0, d.adapt - 1);
        sc.seg(lb.nbl, [cnt]).seg(0xD0, [fast ? 3 : 0]).call(3, act).dump(lb.px, 2).dump(lb.vdir, 1);
        const nf = W.animFrames(d, act, cnt, fast);
        for (let k = 1; k <= nf; k++) colDump(sc.call(4, k, 1).dump(FB, fbLen).clear(FB, fbLen).dump(lb.rgm_l, 400).clear(lb.rgm_l, 400));
        plan.push({ v, act, nf, cnt, fast });
      }
    }
    const r = await run(prg, sc, fbLen);
    checkSetup(r.items);
    let i = nSetup, ok = 0, bad = 0;
    const vst = { miss: 0, set: 0, nz: 0, extra: 0 };
    for (const { v, act, nf, cnt, fast } of plan) {
      const chk = (got, gm, pos, what) => {
        maskCheck(got, gm.subarray(0, d.vh), gm.subarray(200, 200 + d.vh), d.vw, d.vh, vst, `VIEW ${what} ${x},${y},${v}`);
        const ref = W.render(d, tile, pos);
        if (COL) { attrCheck(r.items.slice(i, i + NCD), ref.attr, `VIEW ${what} ${x},${y},${v}`); i += NCD; }
        const e = firstDiff(got, ref.bitmap, d.vw);
        if (e) { if (bad++ < 5) console.log(`FAIL ${C.name} VIEW ${what} fast ${fast} cell ${x},${y} v=${v} act=${act}: ${e}`); } else ok++;
      };
      const sp = r.items[i++], v0 = r.items[i++], fb0 = r.items[i++], gm0 = r.items[i++];
      if (sp.a !== 0 || v0.a !== 0) throw new Error(`SETPOS/VIEW A=${sp.a}/${v0.a}`);
      chk(fb0.data, gm0.data, { x, y, v, pose: 0 }, 'k=0');
      const mv = r.items[i++], pxy = r.items[i++].data, vd = r.items[i++].data[0];
      const moved = mv.a === 0 && mv.x === 0;
      const n = mv.p[3];
      if (n !== (moved ? nf : 0)) { bad++; console.log(`FAIL ${C.name} MOVE ${act} fast ${fast} at ${x},${y},${v}: P3 = ${n}, expected ${moved ? nf : 0}`); }
      const neu = { x: pxy[0], y: pxy[1], v: vd };
      for (let k = 1; k <= nf; k++) {
        const vk = r.items[i++], fbk = r.items[i++], gmk = r.items[i++];
        if (k > n) { if (vk.a !== 6) { bad++; console.log(`FAIL VIEW ${k} > P3: A = ${vk.a}`); } i += NCD; continue; }
        if (vk.a !== 0) { bad++; console.log(`FAIL VIEW ${k}: A = ${vk.a}`); i += NCD; continue; }
        chk(fbk.data, gmk.data, W.animPose(d, act, { x, y, v }, neu, k, cnt, fast), `k=${k}${fast ? ' fast' : ''}`);
      }
    }
    return [ok, bad + vst.miss + vst.extra];
  });
  let vok = 0, vbad = 0;
  for (const [o, b] of await pool(vjobs)) { vok += o; vbad += b; }
  console.log(`${C.name}: VIEW path ${vok}/${vok + vbad} frames ok (${viewCells.length} cells x 4 directions x 7 moves)`
    + (COL ? `; attributes: ${ast.ok} ok, ${ast.bad} wrong, ${ast.out} marks outside the ranges (direct + VIEW)` : ''));
  fails += vbad + (COL ? ast.bad + ast.out : 0);

  // 3. cycles
  if (!NOCYC) {
    const avgOf = async (p, list) => {
      const a = setupD.clone(), b = setupD.clone();
      for (const c of list) {
        if (scene) { a.seg(0x0C50, objBytes(objsFor(c))); b.seg(0x0C50, objBytes(objsFor(c))); }
        a.render(6, c); b.render(7, c);
      }
      const [ra, rb] = await Promise.all([run(p, a, fbLen), run(p, b, fbLen)]);
      return (ra.cycles - rb.cycles) / list.length;
    };
    const avg = await avgOf(prg, cases);
    const turn = await avgOf(prg, cases.filter((c) => c.pose < d.turn));
    const step = await avgOf(prg, cases.filter((c) => c.pose >= d.turn));
    let line = `${C.name}: cycles per render avg ${avg.toFixed(0)} (turn poses ${turn.toFixed(0)}, step poses ${step.toFixed(0)}) over ${cases.length} cases`;
    if (MAX) {
      const base = (await run(prg, (scene ? setupD.clone().seg(0x0C50, objBytes(objsFor(cases[0]))) : setupD.clone()).render(7, cases[0]), fbLen)).cycles;
      const per = await pool(cases.map((c) => async () => (await run(prg, (scene ? setupD.clone().seg(0x0C50, objBytes(objsFor(c))) : setupD.clone()).render(6, c), fbLen)).cycles - base));
      let mx = 0, mi = 0;
      per.forEach((v, k) => { if (v > mx) { mx = v; mi = k; } });
      const c = cases[mi];
      line += `; max ${mx} at x=${c.x} y=${c.y} v=${c.v} pose=${c.pose} (per-case avg ${(per.reduce((s, v) => s + v, 0) / per.length).toFixed(0)})`;
    }
    console.log(line);
    summary.push(line);
    if (PHASES) {
      const [e, zs, f, c] = await Promise.all([['noedge', ['SIM_NOEDGES']], ['nozl', ['SIM_NOEDGES', 'SIM_NOZL']],
        ['noz', ['SIM_NOEDGES', 'SIM_NOZ']], ['noface', ['SIM_NOFACES', 'SIM_NOEDGES']]]
        .map(([n, defs]) => avgOf(build(`wsim_${n}${d.mode ? '' : '-h'}`, d.mode ? defs : [...defs, 'HIRES']), cases)));
      console.log(`${C.name}: phases: clear + pose ${c.toFixed(0)}, cells + face tests ${(f - c).toFixed(0)},`
        + ` z setup + division ${(zs - f).toFixed(0)}, z loops ${(e - zs).toFixed(0)}, edge pass ${(avg - e).toFixed(0)}`);
    }
  }
}
// W4 sprite line range against the opening rows (blit: a sprite whose lines all lie inside every opening's rows merges VM2 once
// instead of the per-line masks). Clip columns x have the inside rows OYT[x] <= y < OYB[x] (model: yt < y < yb); gyt = max
// OYT, gyb = min OYB. Synthetic set: one opaque image per (first line, line count) with the first / last line at gyt - 1,
// gyt, gyt + 1 and gyb - 1, gyb, gyb + 1 (an early version of the merge accepted a sprite whose last line is gyb and passed
// all other parity tests: the demo views mostly have gyb = VH, and a white sprite line on the outline row changes nothing).
// Views facing an arch with gyb < VH, the object behind it.
{
  const cases = [['demo-styled-col-spr', [[13, 8, 0]], [2, 3]], ['hires-styled-col-spr', [[13, 7, 0], [13, 8, 0]], [1, 2, 3]],
    ['hires-styled-dep-spr', [[13, 7, 0], [13, 8, 0]], [1, 2, 3]]];
  for (const [name, posl, js] of cases) {
    const cfg = W.parseWire(viewOf(name));
    const dw = W.bakeDwg(cfg).content, d = W.parseDwg(dw);
    const prg = prgOf(d.mode), lb = labels(prg);
    const fbLen = d.vw * d.vh, ppb = d.mode === W.MODE_DOUBLE ? 4 : 8;
    const COL = d.color, workAt = COL ? DWG_AT + COL.work : 0, nWork = COL ? d.vw * COL.ah : 0;
    let nf = 0, nbad = 0, nin = 0;
    for (const pos0 of posl) {
      const pos = { x: pos0[0], y: pos0[1], v: pos0[2], pose: 0 };
      const L = W.render(d, tile, pos).layer2;
      if (!L) throw new Error(`${name} ${pos0}: no clip columns`);
      const cl = (q) => Math.max(0, Math.min(d.vh, q));
      let gyt = 0, gyb = 255, x0 = 999, x1 = -1;
      for (let c = 0; c < d.nc; c++) if (L.cell[c]) { gyt = Math.max(gyt, cl(L.yt[c] + 1)); gyb = Math.min(gyb, cl(L.yb[c])); x0 = Math.min(x0, c); x1 = Math.max(x1, c); }
      if (gyb >= d.vh) throw new Error(`${name} ${pos0}: gyb = VH, the boundary cannot be tested`);
      for (const j of js) {
        const w = Math.min(65535, Math.floor(d.k * 256 / (256 * j)));            // pose 0, object in the cell centre: X = 0, Z = 256 j
        const foot = W.rowOf(d, w, d.cfloor);
        const tgt = [];
        for (const t of [gyt - 1, gyt, gyt + 1]) for (const l of [t, t + 2, gyb - 1, gyb, gyb + 1]) tgt.push([t, l]);
        for (const l of [gyb - 1, gyb, gyb + 1]) for (const t of [l, l - 2, foot]) tgt.push([t, l]);
        const ims = [];
        for (const [t, l] of tgt) {
          const f = Math.min(t, foot);                // the first line cannot lie below the foot (fy >= 0): start there
          if (l < f || foot - f > 255 || l - f + 1 > 200) continue;
          if (!ims.some((q) => q.fy === foot - f && q.h === l - f + 1)) ims.push({ fy: foot - f, h: l - f + 1 });
        }
        const wb = Math.ceil((x1 - x0 + 1 + 2 * ppb) / ppb), fxp = (d.nc >> 1) - (x0 - ppb);   // image over the clip columns
        const hmax = Math.max(...ims.map((q) => q.h)), n = ims.length;
        const hdr = 18, oi = hdr, od = oi + n, odat = od + 6 * n;
        const sw = new Uint8Array(odat + 2 * wb * hmax);
        sw.set([0x53, 0x57, 2, d.mode, 1, n, 1, n, 0, 0, 0, 0, oi & 255, oi >> 8, od & 255, od >> 8, 0, 0]);
        ims.forEach((q, k) => { sw[oi + k] = k; sw.set([wb, q.h, fxp, q.fy, odat & 255, odat >> 8], od + 6 * k); });
        for (let r = 0; r < hmax; r++) sw.fill(0xFF, odat + 2 * wb * r, odat + 2 * wb * r + wb);   // opaque, black: the boundary rows
        // gyt - 1 and gyb are the outline lines of the opening (white), a wrongly visible sprite line clears them
        if (SW_AT + sw.length > DWG_AT) throw new Error('boundary SW too large');
        const sets = [W.parseSw(sw), null, null, null, null, null, null, null];
        const [ffx, ffy] = DXY[pos.v];
        const cell = (pos.y + j * ffy) * m.width + pos.x + j * ffx;
        const sc = new Scene().seg(DMP_AT, dmp).seg(DWG_AT, dw).call(0).call(1, 0, 0, [DMP_AT, 0, 0, 0]).call(12, 0, 0, [DWG_AT, 0xFFFF, 0, 0])
          .call(15, 0, 0, [0, 0x4000, 0, 0]).seg(SW_AT, sw).call(9, 0, 0, [SW_AT, 0, 0, 0]).clear(FB, 0x1F40);
        const objs = ims.map((_, k) => ({ cell, set: 0, dir: 0xFF, phase: k, flags: 4 }));
        for (const o of objs) {
          sc.seg(0x0C50, objBytes([o])).render(5, pos, fbLen, d.vh);
          if (COL) sc.dump(lb.colc, d.vw).dump(lb.elo, 50).dump(workAt, nWork).clear(workAt, nWork);
        }
        const it = (await run(prg, sc, fbLen + 2 * d.vh)).items;
        if (it.slice(0, 5).some((q) => q.a !== 0)) throw new Error(`${name}: boundary set-up A = ${it.slice(0, 5).map((q) => q.a)}`);
        let i = 5;
        objs.forEach((o, k) => {
          const ref = W.render(d, tile, pos, { objs: [o], sets, mapW: m.width, mapH: m.height });
          const got = it[i++].data.subarray(0, fbLen);
          let e = firstDiff(got, ref.bitmap, d.vw);
          if (COL) {
            const st = { out: 0 };
            const a = resolveAttr(d, it[i].data, it[i + 1].data, it[i + 2].data, st);
            i += 3;
            e = e || firstDiff(a, ref.attr, d.vw) || (st.out ? 'marks outside the ranges' : null);
          }
          const first = foot - ims[k].fy, last = first + ims[k].h - 1;
          if (first >= gyt && last < gyb) nin++;
          nf++;
          if (e) { if (nbad++ < 8) console.log(`FAIL ${name} boundary ${pos0} j=${j} lines ${first}..${last} (gyt ${gyt}, gyb ${gyb}): ${e}`); }
        });
      }
    }
    fails += nbad;
    console.log(`${name}: sprite lines at the opening rows (gyt / gyb boundaries) ${nf - nbad}/${nf} ok, ${nin} with all lines inside`);
  }
}
// GEOMSET of a DWG whose mode does not match the build: A = 7 (E_MODE), both builds
for (const mode of [0, 1]) {
  const dw = W.bakeDwg(W.parseWire(viewOf(mode ? 'hires' : 'double'))).content;
  const sc = new Scene().seg(DMP_AT, dmp).seg(DWG_AT, dw).call(0).call(1, 0, 0, [DMP_AT, 0, 0, 0]).call(12, 0, 0, [DWG_AT, 0xFFFF, 0, 0]);
  const r = await run(prgOf(mode), sc, 0);
  const a = r.items[2].a;
  if (a !== 7) { fails++; console.log(`FAIL ${mode ? 'double' : 'hires'} build: GEOMSET of a ${mode ? 'hires' : 'double'} DWG A = ${a} (want 7)`); }
  else console.log(`${mode ? 'double' : 'hires'} build: GEOMSET of a ${mode ? 'hires' : 'double'} DWG -> A = 7 (E_MODE) ok`);
}
// W4: GEOMSET of a DWG with openings whose frame buffer exceeds $1600 bytes: A = 6 (E_RANGE)
{
  const big = viewOf('demo-styled').replace(/^height\s*=\s*\d+/m, 'height = 176');
  const dw = W.bakeDwg(W.parseWire(big)).content;
  const sc = new Scene().seg(DMP_AT, dmp).seg(DWG_AT, dw).call(0).call(1, 0, 0, [DMP_AT, 0, 0, 0]).call(12, 0, 0, [DWG_AT, 0xFFFF, 0, 0]);
  const a = (await run(prgOf(1), sc, 0)).items[2].a;
  if (a !== 6) { fails++; console.log(`FAIL W4: GEOMSET with openings and VW * VH = 6336: A = ${a} (want 6)`); }
  else console.log('W4: GEOMSET with openings and VW * VH > $1600 -> A = 6 ok');
}
// set-up loader (spec "Set-up loader"): the first VIEW clears $8000-$9F3F (frame buffer zero, loader gone); afterwards the
// set-up functions INIT, SPRITESET, GEOMSET return E_NOLDR = 8, the others work (MAPINIT is resident since 2026-12-01); a reloaded loader works again
for (const mode of [0, 1]) {
  const dw = W.bakeDwg(W.parseWire(viewOf(mode ? 'demo-styled-col' : 'hires-styled-col-spr'))).content;
  const ldr = (await run(prgOf(mode), new Scene().dump(FB, 0x1F40), 0x1F40)).items[0].data;
  const sc = new Scene().seg(DMP_AT, dmp).seg(DWG_AT, dw).call(0).call(1, 0, 0, [DMP_AT, 0, 0, 0]).call(12, 0, 0, [DWG_AT, 0xFFFF, 0, 0])
    .call(15, 0, 0, [0, 0x4000, 0, 0]).call(4, 0, 1).dump(FB, 0x1F40).clear(FB, 0x1F40)
    .call(12, 0, 0, [DWG_AT, 0xFFFF, 0, 0]).call(0).call(1, 0, 0, [DMP_AT, 0, 0, 0]).call(9, 0, 0, [SW_AT, 0, 0, 0]).call(15, 0, 0, [0, 0x4000, 0, 0])
    .seg(FB, [...ldr]).call(12, 0, 0, [DWG_AT, 0xFFFF, 0, 0]).call(4, 0, 1).dump(FB, 3);
  const it = (await run(prgOf(mode), sc, 0x1F40)).items;
  const name = mode ? 'double' : 'hires';
  const fbAfter = it[5].data, ref = W.render(W.parseDwg(dw), tile, { x: m.start % m.width, y: Math.floor(m.start / m.width), v: m.direction, pose: 0 });
  const vw = W.parseDwg(dw).vw * W.parseDwg(dw).vh;
  const errs = [];
  if (ldr[0] !== 0x44 || ldr[1] !== 0x42 || ldr[2] !== 0x57) errs.push('no loader signature at $8000');
  if (it.slice(0, 5).some((x) => x.a !== 0)) errs.push(`set-up A = ${it.slice(0, 5).map((x) => x.a)}`);
  if (firstDiff(fbAfter.subarray(0, vw), ref.bitmap, W.parseDwg(dw).vw)) errs.push('first VIEW frame');
  if (fbAfter.subarray(vw, 0x1600).some((b) => b)) errs.push('frame buffer area not cleared behind the frame');   // ($9600-: W4 buffers)
  const g = it.slice(6, 11).map((x) => x.a);
  if (g.join() !== '8,8,0,8,0') errs.push(`without the loader GEOMSET/INIT/MAPINIT/SPRITESET/SCREENSET A = ${g} (want 8,8,0,8,0)`);
  if (it[11].a !== 0 || it[12].a !== 0 || String.fromCharCode(...it[13].data) === 'DBW') errs.push(`reloaded loader: GEOMSET A = ${it[11].a}, VIEW A = ${it[12].a}`);
  if (errs.length) { fails += errs.length; console.log(`FAIL ${name} build loader: ${errs.join('; ')}`); }
  else console.log(`${name} build: loader (first VIEW clears it, then E_NOLDR, reload works) ok`);
}
// SETITEM (dbew = DBE): content = old & ($C0 ^ Y) | X (Y = automap bits to clear); cell outside the map: A = 6
for (const mode of [0, 1]) {
  const name = mode ? 'double' : 'hires';
  const sc = new Scene().seg(DMP_AT, dmp).call(0).call(1, 0, 0, [DMP_AT, 0, 0, 0])
    .call(16, 0xC0, 0, [0, 0, 0, 0]).call(16, 5, 0, [0, 0, 0, 0]).call(5, 0, 0, [0, 0, 0, 0])
    .call(16, 3, 0x40, [0, 0, 0, 0]).call(5, 0, 0, [0, 0, 0, 0])
    .call(16, 7, 0xC0, [0, 0, 0, 0]).call(5, 0, 0, [0, 0, 0, 0])
    .call(16, 1, 0, [m.width * m.height, 0, 0, 0]);
  const it = (await run(prgOf(mode), sc, 0)).items;
  const got = [it[2].a, it[3].a, it[4].y, it[5].a, it[6].y, it[7].a, it[8].y, it[9].a].join();
  const want = [0, 0, 0xC5, 0, 0x83, 0, 7, 6].join();
  if (got !== want) { fails++; console.log(`FAIL ${name} build SETITEM: ${got} (want ${want})`); }
  else console.log(`${name} build: SETITEM keeps / clears the automap bits by Y, range check ok`);
}
console.log(fails ? `FAILED: ${fails}` : 'all ok');
process.exit(fails ? 1 : 0);
