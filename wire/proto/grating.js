#!/usr/bin/env node
// Grating cost prototype (2026-11-30): what do grating faces (wall style 2, non-occluding, 4 vertical lines) cost per VIEW?
// Lib cycles of wv_render (JS 6502 profiler on build/wire/sim/wsim.prg, run sim_view.js first) and VDC accesses of the
// transfer (encodeVdc, no previous extents) for all views that see a grating tile of the demo-vector main map, three variants:
//   A  normal map;  B  grating tiles without walls (as if the grating were ignored: open cell);
//   C  B plus the grating lines drawn over afterwards (same pixels as A, so transfer = A; extra compute only the lines).
// Usage: node wire/proto/grating.js [config] (default vector-styled-col)
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as W from '../../tools/js/core/wire.js';
import * as M from '../../tools/js/core/map.js';
import { Cpu } from '../test/prof6502.js';
import { viewOf } from '../test/views.js';
import { mapFrom } from '../../tools/js/cli/dbew-project.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const cfgName = process.argv[2] || 'vector-styled-col';
let vtext = viewOf(cfgName);
const BARS = process.env.BARS;                       // BARS=0 / 2: grating style with no / 2 bars instead of 4 (variant A)
if (BARS === '0') vtext = vtext.replace(/^\[styles\.2\]\s*\nlines = .*$/m, '[styles.2]\nlines = []');
if (BARS === '2') vtext = vtext.replace(/^\[styles\.2\]\s*\nlines = .*$/m, '[styles.2]\nlines = [["v", 0.33, 0, 1], ["v", 0.67, 0, 1]]');
const cfg = W.parseWire(vtext);
const d = W.parseDwg(W.bakeDwg(cfg).content);
const dwg = W.bakeDwg(cfg).content;
const mA = mapFrom(join(ROOT, 'demo-vector', 'game.toml'), 'main');
const mB = mA.clone ? mA.clone() : structuredClone(mA);
const gi = mA.tiles.findIndex((t) => t.name === 'grating');
mB.tiles = mA.tiles.map((t, i) => (i === gi ? { ...t, walls: [0, 0, 0, 0] } : t));
const tA = W.mapAccess(mA), tB = W.mapAccess(mB);

const SIMB = cfg.mode === W.MODE_DOUBLE ? 'wsim' : 'wsim-h';
const prg = readFileSync(join(ROOT, 'build', 'wire', 'sim', `${SIMB}.prg`));
const lbl = {}, labs = [];
for (const line of readFileSync(join(ROOT, 'build', 'wire', 'sim', `${SIMB}.lbl`), 'latin1').split('\n')) {
  const mm = /^al ([0-9A-Fa-f]+) \.(\S+)/.exec(line);
  if (mm) { lbl[mm[2]] = parseInt(mm[1], 16); labs.push([parseInt(mm[1], 16), mm[2]]); }
}
labs.sort((a, b) => a[0] - b[0]);
const perLabel = (prof) => {
  const per = new Map(); let li = 0;
  for (let pc = 0; pc < 65536; pc++) {
    if (!prof[pc]) continue;
    while (li + 1 < labs.length && labs[li + 1][0] <= pc) li++;
    const n = labs[li][1]; per.set(n, (per.get(n) || 0) + prof[pc]);
  }
  return per;
};
const cpus = [];
function lib(m) {
  const mem = new Uint8Array(65536);
  mem.set(prg.subarray(12), prg[8] | (prg[9] << 8));
  mem.set(M.toDmp(m, 0x4000).subarray(2), 0x4000);
  mem.set(dwg, 0x6000);
  const cpu = new Cpu(mem);
  cpus.push(cpu);
  const call = (f, x = 0, y = 0, p = [0, 0, 0, 0]) => {
    p.forEach((v, i) => { mem[0x0C00 + 2 * i] = v & 255; mem[0x0C00 + 2 * i + 1] = v >> 8; });
    cpu.call(lbl.dbe_entry, f, x, y);
    if (cpu.a !== 0 && f !== 0) throw new Error(`F=${f}: A=${cpu.a}`);
  };
  call(0); call(1, 0, 0, [0x4000, 0, 0, 0]); call(12, 0, 0, [0x6000, 0xFFFF, 0, 0]); call(15, 0, 0, [0, 0x4000, 0, 0]);
  mem.fill(0, 0x8000, 0x9F40);
  cpu.prof = new Float64Array(65536);
  cpu.incl = new Map();
  const fbLen = d.vw * d.vh;
  return (c) => {
    mem[lbl.rb_x] = c.x; mem[lbl.rb_y] = c.y; mem[lbl.rb_v] = c.v; mem[lbl.rb_pose] = c.pose;
    const cy = cpu.call(lbl.wv_render);
    mem.fill(0, 0x8000, 0x8000 + fbLen); mem.fill(0, lbl.rgm_l, lbl.rgm_l + 400);
    if (d.color) mem.fill(0, 0x6000 + d.color.work, 0x6000 + d.color.work + d.vw * d.color.ah);
    return cy;
  };
}
const libA = lib(mA), libB = lib(mB);
const acc = (bm) => W.encodeVdc(bm, d.vw, d.vh, d.stride, null).acc;
const pop = (bm) => { let n = 0; for (const b of bm) for (let x = b; x; x &= x - 1) n++; return n; };

const S = { n: 0, cA: 0, cB: 0, aA: 0, aB: 0, pA: 0, pB: 0 };
const rows = [];
for (let y = 0; y < mA.height; y++) for (let x = 0; x < mA.width; x++) {
  if (tA(x, y).flags & 1) continue;
  for (let v = 0; v < 4; v++) for (let pose = 0; pose < d.npose; pose++) {
    const c = { x, y, v, pose };
    const rA = W.render(d, tA, c), rB = W.render(d, tB, c);
    if (rA.bitmap.every((b, i) => b === rB.bitmap[i])) continue;     // no grating in view
    if (process.env.CASE && process.env.CASE !== `${x},${y},${v},${pose}`) continue;
    const cA = libA(c), cB = libB(c), aA = acc(rA.bitmap), aB = acc(rB.bitmap);
    S.n++; S.cA += cA; S.cB += cB; S.aA += aA; S.aB += aB; S.pA += pop(rA.bitmap); S.pB += pop(rB.bitmap);
    if (pose === 0) rows.push(`${x},${y} ${'NESW'[v]}: cycles ${cA} / ${cB} (${cA - cB > 0 ? '+' : ''}${cA - cB}), accesses ${aA} / ${aB} (+${aA - aB}) = +${((aA - aB) * 15 / 1000).toFixed(1)} ms`);
  }
}
const f = (v) => (v / S.n).toFixed(0);
console.log(`${cfgName}: ${S.n} frames see a grating (all poses); A normal / B without grating walls`);
for (const r of rows) console.log('  ' + r);
console.log(`mean cycles A ${f(S.cA)} / B ${f(S.cB)}: ${f(S.cA - S.cB)} cycles = ${((S.cA - S.cB) / S.n / 1000).toFixed(1)} ms compute`);
console.log(`mean accesses A ${f(S.aA)} / B ${f(S.aB)}: +${f(S.aA - S.aB)} = ${((S.aA - S.aB) / S.n * 15 / 1000).toFixed(1)} ms transfer; pixels ${f(S.pA)} / ${f(S.pB)}`);
// per routine: where the difference A - B goes (top 15)
const pA = perLabel(cpus[0].prof), pB = perLabel(cpus[1].prof);
const names = new Set([...pA.keys(), ...pB.keys()]);
const diff = [...names].map((n) => [n, ((pA.get(n) || 0) - (pB.get(n) || 0)) / S.n, (pA.get(n) || 0) / S.n]).sort((a, b) => b[1] - a[1]);
console.log('routine            A - B per frame    A per frame');
for (const [n, dv, a] of diff.slice(0, 15)) console.log(`  ${n.padEnd(16)} ${dv.toFixed(0).padStart(10)} ${a.toFixed(0).padStart(14)}`);
// inclusive cycles per call of the W2 routines (variant A)
const byAddr = new Map(labs.map(([a, n]) => [a, n]));
console.log('A: routine calls/frame cycles/call');
for (const [a, [n, c]] of [...cpus[0].incl.entries()].sort((x, y) => y[1][1] - x[1][1]).slice(0, 25)) {
  console.log(`  ${(byAddr.get(a) || a.toString(16)).padEnd(16)} ${(n / S.n).toFixed(1).padStart(7)} ${(c / n).toFixed(0).padStart(8)}`);
}
