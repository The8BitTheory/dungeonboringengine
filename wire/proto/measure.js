#!/usr/bin/env node
// W0/W1 prototype: VDC accesses and pixel counts of the JS model on the demo map (all floor cells x 4 directions x poses).
// Usage: node wire/proto/measure.js [view.toml] [--png dir]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import * as W from '../../tools/js/core/wire.js';
import * as M from '../../tools/js/core/map.js';
import { encodePng } from '../../tools/js/core/io/png.js';

const args = process.argv.slice(2);
const pngDir = args.includes('--png') ? args[args.indexOf('--png') + 1] : null;
const vt = args.find((a) => a.endsWith('.toml')) || null;
const cfg = W.parseWire(vt ? readFileSync(vt, 'utf8') : {});
const dwg = W.bakeDwg(cfg);
const d = W.parseDwg(dwg.content);
const m = M.loadsToml(readFileSync('demo/demo.toml', 'utf8'), 'demo.toml');
const tile = W.mapAccess(m);
console.log(`mode ${cfg.mode} ${cfg.widthPx}x${cfg.height} nc ${cfg.nc} DWG ${dwg.info.total} bytes, poses:`,
  dwg.info.poses.map((p) => `${p.kind}${p.k}:${p.amax - p.amin}x${p.bmax - p.bmin}/${p.near}`).join(' '));
const US = 15;          // µs per VDC access (W0, Z64K bitmap mode, 2 MHz)
const tot = {};
let n = 0, shots = 0;
for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
  if (tile(x, y).flags & 1) continue;
  for (let v = 0; v < 4; v++) {
    let prev = null;
    for (let pi = 0; pi < d.npose; pi++) {
      const r = W.render(d, tile, { x, y, v, pose: pi });
      const full = W.encodeVdc(r.bitmap, d.vw, d.vh, d.stride, null);
      const e = W.encodeVdc(r.bitmap, d.vw, d.vh, d.stride, prev);
      prev = e.ext;
      const kind = pi < d.turn ? 'turn' : 'step';
      const t = (tot[kind] ||= { n: 0, acc: 0, accExt: 0, pix: 0, cols: 0, faces: 0, max: 0 });
      t.n++; t.acc += full.acc; t.accExt += e.acc; t.pix += r.stats.pix; t.cols += r.stats.cols; t.faces += r.stats.faces;
      t.max = Math.max(t.max, full.acc);
      if (pngDir && shots < 40 && (x * 7 + y * 3 + v) % 23 === 0) {
        mkdirSync(pngDir, { recursive: true });
        const rgb = new Uint8Array(cfg.widthPx * cfg.height * 3);
        for (let yy = 0; yy < d.vh; yy++) for (let xx = 0; xx < cfg.widthPx; xx++) {
          const on = (r.bitmap[yy * d.vw + (xx >> 3)] >> (7 - (xx & 7))) & 1;
          rgb.fill(on ? 255 : 0, (yy * cfg.widthPx + xx) * 3, (yy * cfg.widthPx + xx) * 3 + 3);
        }
        // double the lines for the 640 x 200 aspect
        const w2 = cfg.widthPx, rgb2 = new Uint8Array(w2 * d.vh * 2 * 3);
        for (let yy = 0; yy < d.vh * 2; yy++) rgb2.set(rgb.subarray((yy >> 1) * w2 * 3, ((yy >> 1) + 1) * w2 * 3), yy * w2 * 3);
        writeFileSync(`${pngDir}/v_${x}_${y}_${'NESW'[v]}_p${pi}.png`, encodePng({ width: w2, height: d.vh * 2, rgb: rgb2 }));
        shots++;
      }
    }
  }
  n++;
}
for (const [k, t] of Object.entries(tot)) {
  console.log(`${k}: ${t.n} frames, VDC accesses avg ${(t.acc / t.n).toFixed(0)} (max ${t.max}) = ${(t.acc / t.n * US / 1000).toFixed(1)} ms;`
    + ` with page extents ${(t.accExt / t.n).toFixed(0)}; pixels ${(t.pix / t.n).toFixed(0)}, z cols ${(t.cols / t.n).toFixed(0)}, faces ${(t.faces / t.n).toFixed(1)}`);
}
