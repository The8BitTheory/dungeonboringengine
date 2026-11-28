#!/usr/bin/env node
// Cycle profile of wv_render per routine label (JS 6502 interpreter wire/test/prof6502.js on the sim65 build image
// build/wire/sim/wsim.prg of wire/test/sim_view.js).
// Usage: node wire/test/prof_view.js [hires|double|hires-styled|double-styled] [--case x,y,v,pose] [--every n] [--top n]
// Checks the frame buffer of every profiled frame against render(); totals agree with sim65 (same cycle rules).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as W from '../../tools/js/core/wire.js';
import * as M from '../../tools/js/core/map.js';
import { Cpu } from './prof6502.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const args = process.argv.slice(2);
const cfgName = args.find((a) => !a.startsWith('--') && !/^[\d,]+$/.test(a)) || 'hires-styled';
const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
const every = +opt('--every', 7), top = +opt('--top', 40);
const one = opt('--case', null);

const STYLED = readFileSync(join(HERE, 'view512.toml'), 'utf8');
const DEMO = readFileSync(join(ROOT, 'demo', 'wire', 'view.toml'), 'utf8');
const vp = { hires: {}, double: { viewport: { mode: 'double', width_px: 512 } }, 'hires-styled': STYLED,
  'double-styled': STYLED.replace(/^mode\s*=\s*"hires"/m, 'mode = "double"'), demo: DEMO.replace(/\[styles[\s\S]*$/, ''), 'demo-styled': DEMO }[cfgName];
const cfg = W.parseWire(vp);
const dwg = W.bakeDwg(cfg);
const d = W.parseDwg(dwg.content);
const m = M.loadsToml(readFileSync(join(ROOT, 'demo', 'demo.toml'), 'utf8'), 'demo.toml');
const tile = W.mapAccess(m);

const prg = readFileSync(join(ROOT, 'build', 'wire', 'sim', 'wsim.prg'));
const lbl = {};
const labs = [];
for (const line of readFileSync(join(ROOT, 'build', 'wire', 'sim', 'wsim.lbl'), 'latin1').split('\n')) {
  const mm = /^al ([0-9A-Fa-f]+) \.(\S+)/.exec(line);
  if (mm) { lbl[mm[2]] = parseInt(mm[1], 16); labs.push([parseInt(mm[1], 16), mm[2]]); }
}
labs.sort((a, b) => a[0] - b[0]);
const load = prg[0x08] | (prg[0x09] << 8);                      // header: load address (sim65 V2)
const mem = new Uint8Array(65536);
mem.set(prg.subarray(12), load);
mem.set(M.toDmp(m, 0x4000).subarray(2), 0x4000);
mem.set(dwg.content, 0x6000);
const cpu = new Cpu(mem);
const PARM = 0x0C00;
const call = (f, x = 0, y = 0, p = [0, 0, 0, 0]) => {
  p.forEach((v, i) => { mem[PARM + 2 * i] = v & 255; mem[PARM + 2 * i + 1] = v >> 8; });
  cpu.call(lbl.dbe_entry, f, x, y);
  if (cpu.a !== 0 && f !== 0) throw new Error(`F=${f}: A=${cpu.a}`);
};
call(0); call(1, 0, 0, [0x4000, 0, 0, 0]); call(12, 0, 0, [0x6000, 0xFFFF, 0, 0]); call(15, 0, 0, [0, 0x4000, 0, 0]);

const cases = [];
if (one) { const [x, y, v, pose] = one.split(',').map(Number); cases.push({ x, y, v, pose }); } else {
  let k = 0;
  for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
    if (tile(x, y).flags & 1) continue;
    for (let v = 0; v < 4; v++) for (let pose = 0; pose < d.npose; pose++) if (k++ % every === 0) cases.push({ x, y, v, pose });
  }
}
cpu.prof = new Float64Array(65536);
const fbLen = d.vw * d.vh;
let total = 0, mx = 0, bad = 0;
for (const c of cases) {
  mem[lbl.rb_x] = c.x; mem[lbl.rb_y] = c.y; mem[lbl.rb_v] = c.v; mem[lbl.rb_pose] = c.pose;
  const cy = cpu.call(lbl.wv_render);
  total += cy; mx = Math.max(mx, cy);
  const exp = W.render(d, tile, c).bitmap;
  for (let i = 0; i < fbLen; i++) if (mem[0x8000 + i] !== exp[i]) { bad++; break; }
  mem.fill(0, 0x8000, 0x8000 + fbLen);
  mem.fill(0, lbl.rgm_l, lbl.rgm_l + 400);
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
