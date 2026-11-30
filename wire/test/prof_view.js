#!/usr/bin/env node
// Cycle profile of wv_render per routine label (JS 6502 interpreter wire/test/prof6502.js on the sim65 build image
// build/wire/sim/wsim.prg of wire/test/sim_view.js).
// Usage: node wire/test/prof_view.js [hires|double|hires-styled|double-styled|demo|demo-styled|demo-col|demo-styled-col|hires-styled-col][-spr] [--case x,y,v,pose] [--every n] [--top n] [--map FILE]
//   -spr: W3 sprites as in sim_view.js (goblin set at $4800, 10 test objects per frame, items in every fifth cell)
// Checks the frame buffer of every profiled frame against render(); totals agree with sim65 (same cycle rules).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as W from '../../tools/js/core/wire.js';
import * as M from '../../tools/js/core/map.js';
import * as SPR from '../../tools/js/core/wspr.js';
import { existsSync } from 'node:fs';
import { Cpu } from './prof6502.js';
import { viewOf, addLadders } from './views.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const args = process.argv.slice(2);
const cfgName = args.find((a) => !a.startsWith('--') && !/^[\d,]+$/.test(a)) || 'hires-styled';
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const every = +opt('--every', 7), top = +opt('--top', 40);
const one = opt('--case', null);

const SPRC = cfgName.endsWith('-spr');
const vp = viewOf(cfgName);
if (vp === undefined) throw new Error(`unknown config ${cfgName}`);
const cfg = W.parseWire(vp);
const dwg = W.bakeDwg(cfg);
const d = W.parseDwg(dwg.content);
const mapf = opt('--map', null);                       // --map FILE: another map (TOML) instead of the test map
const m = mapf ? M.loadsToml(readFileSync(mapf, 'utf8'), mapf)
  : addLadders(M.loadsToml(readFileSync(join(ROOT, 'demo', 'demo.toml'), 'utf8'), 'demo.toml'));   // ladders as sim_view.js
const tile0 = W.mapAccess(m);
// W3 (as sim_view.js): map copy with items, goblin set, objects relative to the view
const mi = m.clone();
if (SPRC) for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
  if ((x * 7 + y * 3) % 5 === 0) mi.content[y * m.width + x] = (mi.content[y * m.width + x] & 0xC0) | (1 + ((x + y) % 3));
}
const tile = SPRC ? W.mapAccess(mi) : tile0;
function goblinSw() {
  const f = join(ROOT, 'demo', 'wire', 'goblin.toml');
  if (!existsSync(join(ROOT, 'build', 'demo', 'art', 'goblin.png'))) throw new Error('build/demo/art/goblin.png missing: node demo/build.js');
  const view = readFileSync(join(ROOT, 'demo', 'wire', 'view.toml'), 'utf8');
  const vtxt = view.replace(/^mode\s*=\s*"(hires|double)"/m, `mode = "${cfg.mode === W.MODE_DOUBLE ? 'double' : 'hires'}"`);
  return SPR.buildSw(readFileSync(f, 'utf8'), (q) => (q === 'view.toml' ? new TextEncoder().encode(vtxt)
    : (existsSync(join(dirname(f), q)) ? new Uint8Array(readFileSync(join(dirname(f), q))) : null))).content;
}
const OBJREL = [[0, 1], [0, 2], [1, 1], [-1, 1], [0, 3], [2, 2], [-2, 3], [1, 4], [0, 0], [3, 1]];
const DXY = [[0, -1], [1, 0], [0, 1], [-1, 0]];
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
const sw = SPRC ? goblinSw() : null;
const sets = SPRC ? [W.parseSw(sw), null, null, null, null, null, null, null] : null;
const scene = (c) => ({ objs: objsFor(c), content: (x, y) => mi.content[y * m.width + x], itemSet: [0, 1, 1, 0].concat(new Array(60).fill(0)),
  itemPhase: 1, sets, mapW: m.width, mapH: m.height, tile });

const SIMB = cfg.mode === W.MODE_DOUBLE ? 'wsim' : 'wsim-h';      // build-time mode: run sim_view.js first (builds both)
const prg = readFileSync(join(ROOT, 'build', 'wire', 'sim', `${SIMB}.prg`));
const lbl = {};
const labs = [];
for (const line of readFileSync(join(ROOT, 'build', 'wire', 'sim', `${SIMB}.lbl`), 'latin1').split('\n')) {
  const mm = /^al ([0-9A-Fa-f]+) \.(\S+)/.exec(line);
  if (mm) { lbl[mm[2]] = parseInt(mm[1], 16); labs.push([parseInt(mm[1], 16), mm[2]]); }
}
labs.sort((a, b) => a[0] - b[0]);
const load = prg[0x08] | (prg[0x09] << 8);                      // header: load address (sim65 V2)
const mem = new Uint8Array(65536);
mem.set(prg.subarray(12), load);
mem.set(M.toDmp(SPRC ? mi : m, 0x4000).subarray(2), 0x4000);
mem.set(dwg.content, 0x6000);
const cpu = new Cpu(mem);
const PARM = 0x0C00;
const call = (f, x = 0, y = 0, p = [0, 0, 0, 0]) => {
  p.forEach((v, i) => { mem[PARM + 2 * i] = v & 255; mem[PARM + 2 * i + 1] = v >> 8; });
  cpu.call(lbl.dbe_entry, f, x, y);
  if (cpu.a !== 0 && f !== 0) throw new Error(`F=${f}: A=${cpu.a}`);
};
call(0); call(1, 0, 0, [0x4000, 0, 0, 0]); call(12, 0, 0, [0x6000, 0xFFFF, 0, 0]); call(15, 0, 0, [0, 0x4000, 0, 0]);
if (SPRC) { mem.set(sw, 0x4800); call(9, 0, 0, [0x4800, 0, 0, 0]); call(10, 1, 1); call(10, 2, 1); mem[0x0C08] = 1; }
mem.fill(0, 0x8000, 0x9F40);                                   // set-up loader (dbew.ini at $8000): cleared as the first VIEW does

const cases = [];
if (one) { for (const q of one.split('/')) { const [x, y, v, pose] = q.split(',').map(Number); cases.push({ x, y, v, pose }); } } else {   // --case a/b/...: frames in order
  let k = 0;
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
    if (tile0(x, y).flags & 1) continue;
    for (let v = 0; v < 4; v++) for (let pose = 0; pose < d.npose; pose++) if (k++ % every === 0) cases.push({ x, y, v, pose });
  }
}
cpu.prof = new Float64Array(65536);
if (args.includes('--incl')) cpu.incl = new Map();          // --incl: inclusive cycles per JSR target
const fbLen = d.vw * d.vh;
let total = 0, mx = 0, bad = 0;
for (const c of cases) {
  mem[lbl.rb_x] = c.x; mem[lbl.rb_y] = c.y; mem[lbl.rb_v] = c.v; mem[lbl.rb_pose] = c.pose;
  if (SPRC) mem.set(objBytes(objsFor(c)), 0x0C50);
  mem[lbl.nbl] = 0;                                             // as VIEW (sprite count of this frame)
  const cy = cpu.call(lbl.wv_render);
  total += cy; mx = Math.max(mx, cy);
  const res = SPRC ? W.render(d, tile, c, scene(c)) : W.render(d, tile, c), exp = res.bitmap;
  if (args.includes('--wbuf')) {                                // --wbuf: depth buffer / ids lib vs model, sprite count
    let n = 0;
    for (let x = 0; x < d.nc; x++) {
      const w = mem[lbl.wl + x] | (mem[lbl.wh + x] << 8), id = mem[lbl.idb + x];
      if ((w !== res.wbuf[x] || id !== res.idb[x]) && n++ < 10) console.log(`  x ${x}: lib W ${w} id ${id}, model W ${res.wbuf[x]} id ${res.idb[x]}`);
    }
    console.log(`  wbuf: ${n} columns differ; nbl lib ${mem[lbl.nbl]} model ${res.stats.blits}`);
    const L = res.layer2;                                       // W4 arrays at $9600 (w4.s OCEL, OYT, OYB, OW2L/H, OID2)
    let n4 = 0;
    for (let x = 0; x < d.nc; x++) {
      const cel = mem[0x9600 + x], m4 = L ? L.cell[x] : 0;
      if ((cel !== 0) !== (m4 !== 0)) { if (n4++ < 10) console.log(`  x ${x}: lib cell ${cel}, model ${m4}`); continue; }
      if (!cel) continue;
      const w2 = mem[0x9900 + x] | (mem[0x9A00 + x] << 8);
      if (mem[0x9700 + x] !== L.yt[x] + 1 || mem[0x9800 + x] !== L.yb[x] || w2 !== L.w2[x] || mem[0x9B00 + x] !== L.id2[x]) {
        if (n4++ < 10) console.log(`  x ${x}: lib yt+1 ${mem[0x9700 + x]} yb ${mem[0x9800 + x]} w2 ${w2} id2 ${mem[0x9B00 + x]}, model ${L.yt[x] + 1} ${L.yb[x]} ${L.w2[x]} ${L.id2[x]}`);
      }
    }
    console.log(`  W4: ${n4} columns differ`);
  }
  if (opt('--labels', null)) for (const n of opt('--labels').split(',')) {   // --labels a,b: 16-bit words after the frame
    const [b, o] = n.split("+"), a = (lbl[b] ?? parseInt(b, 16)) + (+o || 0);
    console.log(`  ${n} = ${mem[a]} (word ${(mem[a] | (mem[a + 1] << 8)) << 16 >> 16})`);
  }
  let nd = 0;
  for (let i = 0; i < fbLen; i++) if (mem[0x8000 + i] !== exp[i]) {
    if (!nd) { bad++; if (args.includes('--cases')) console.log(`  differs: ${c.x},${c.y},${c.v},${c.pose}`); }
    if (args.includes('--diff') && nd < 20) console.log(`  diff row ${Math.floor(i / d.vw)} byte ${i % d.vw}: lib ${mem[0x8000 + i].toString(16)} model ${exp[i].toString(16)}`);
    nd++;
  }
  mem.fill(0, 0x8000, 0x8000 + fbLen);
  mem.fill(0, lbl.rgm_l, lbl.rgm_l + 400);
  if (d.color) mem.fill(0, 0x6000 + d.color.work, 0x6000 + d.color.work + d.vw * d.color.ah);   // W5: marks (cleared by the transfer)
}
console.log(`${cfgName}: ${cases.length} frames, avg ${(total / cases.length).toFixed(0)} cycles, max ${mx}, ${bad} frames differ`);
// per label (nearest preceding label)
const per = new Map();
let li = 0;
for (let pc = 0; pc < 65536; pc++) {
  const v = cpu.prof[pc];
  if (!v) continue;
  while (li + 1 < labs.length && labs[li + 1][0] <= pc) li++;
  const name = labs[li] && labs[li][0] <= pc ? labs[li][1] : '?';
  per.set(name, (per.get(name) || 0) + v);
}
const rows = [...per.entries()].sort((a, b) => b[1] - a[1]).slice(0, top);
for (const [n, v] of rows) console.log(`${(v / cases.length).toFixed(0).padStart(8)}  ${(100 * v / total).toFixed(1).padStart(5)} %  ${n}`);
// --pcs label: cycles per instruction address inside the label's range (up to the next label)
const pcsLab = opt('--pcs', null);
if (pcsLab) {
  const i0 = labs.findIndex(([, n]) => n === pcsLab);
  const a0 = labs[i0][0], a1 = labs[i0 + 1] ? labs[i0 + 1][0] : 65536;
  for (let pc = a0; pc < a1; pc++) if (cpu.prof[pc]) console.log(`  $${pc.toString(16)}  ${(cpu.prof[pc] / cases.length).toFixed(0).padStart(7)}`);
}
if (cpu.incl) {
  const byA = new Map(labs.map(([a, n]) => [a, n]));
  console.log('inclusive (calls per frame, cycles per frame):');
  for (const [a, [n, c]] of [...cpu.incl.entries()].sort((x, y) => y[1][1] - x[1][1]).slice(0, top)) {
    console.log(`  ${(byA.get(a) || a.toString(16)).padEnd(14)} ${(n / cases.length).toFixed(1).padStart(7)} ${(c / cases.length).toFixed(0).padStart(9)}`);
  }
}
