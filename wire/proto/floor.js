#!/usr/bin/env node
// Floor marks prototype (model only, 2026-11-29): fixed pattern of dots and short lateral strokes per floor cell, two
// variants by world cell parity ((x + y) & 1, variant 1 = variant 0 mirrored across the view axis), in view coordinates
// (u lateral, w depth, -0.5 ... 0.5 from the cell centre). Exact projection per point; visible where W > wbuf[x].
// Measures VDC accesses with page extents (encodeVdc) over all floor cells x 4 directions x poses, with and without marks.
// Usage: node wire/proto/floor.js [view.toml | game.toml] [--pattern NAME] [--png DIR] [--seams]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import * as W from '../../tools/js/core/wire.js';
import * as M from '../../tools/js/core/map.js';
import { encodePng } from '../../tools/js/core/io/png.js';
import { viewTomlOf, mapFrom } from '../../tools/js/cli/dbew-project.js';

const args = process.argv.slice(2);
const opt = (k, def) => (args.includes(k) ? args[args.indexOf(k) + 1] : def);
const pngDir = opt('--png', null);
const vt = args.find((a) => a.endsWith('.toml')) || 'demo-vector/game.toml';   // a view.toml or a game project ([view])
let text = viewTomlOf(vt);
if (!args.includes('--seams')) text = text.replace(/^tile_seams\s*=.*$/m, '');
const cfg = W.parseWire(text);
const dwg = W.bakeDwg(cfg);
const d = W.parseDwg(dwg.content);
const m = mapFrom('demo-vector/game.toml', 'main');
const tile = W.mapAccess(m);
const cam = W.camera(cfg);
const poses = W.poseList(cfg);

// patterns: dots [u, w], strokes [u0, u1, w] (lateral)
const PATTERNS = {
  a: { dots: [[-0.30, -0.25], [0.12, -0.35], [0.32, 0.12], [-0.15, 0.30]], strokes: [[-0.22, 0.10, 0.02]] },
  dots: { dots: [[-0.30, -0.25], [0.12, -0.35], [0.32, 0.12], [-0.15, 0.30]], strokes: [] },
  b: { dots: [[-0.28, -0.30], [0.30, 0.25]], strokes: [[-0.05, 0.25, -0.12], [-0.30, -0.08, 0.28]] },
  none: { dots: [], strokes: [] },
};
const pat = PATTERNS[opt('--pattern', 'a')];
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];

function project(pose, X0, Z0) {
  const x = X0 - pose.ox, z = Z0 - pose.oz, c = Math.cos(pose.theta), s = Math.sin(pose.theta);
  const X = x * c - z * s, Z = x * s + z * c;
  if (Z < cfg.near) return null;
  return [Math.round(cam.cx + cam.fx * X / Z), Math.min(65535, Math.round(cam.k / Z))];
}

/** Adds the floor marks of view pos to the bitmap of render() (r: {bitmap, wbuf}); returns the number of pixels. */
function floorMarks(r, pos, p) {
  const pose = poses[pos.pose], bm = r.bitmap, wbuf = r.wbuf;
  const v = pos.v, fx = DX[v], fy = DY[v], rx = DX[(v + 1) & 3], ry = DY[(v + 1) & 3];
  let pix = 0;
  const plot = (x, y, w) => {
    if (x < 0 || x >= d.nc || y < 0 || y >= d.vh || w <= wbuf[x]) return;
    bm[y * d.vw + (x >> 2)] |= 0xC0 >> (2 * (x & 3));
    pix++;
  };
  for (let j = p.bmin; j < p.bmax; j++) {
    for (let i = p.amin; i < p.amax; i++) {
      const cx = pos.x + i * rx + j * fx, cy = pos.y + i * ry + j * fy;
      const t = tile(cx, cy);
      if (!t.floor) continue;
      const mir = (cx + cy) & 1 ? -1 : 1;
      for (const [u, w] of pat.dots) {
        const q = project(pose, i + mir * u, j + w);
        if (q) plot(q[0], W.rowOf(d, q[1], d.cfloor), q[1]);
      }
      for (const [u0, u1, w] of pat.strokes) {
        const a = project(pose, i + mir * u0, j + w), b = project(pose, i + mir * u1, j + w);
        if (!a || !b) continue;
        const [e0, e1] = a[0] <= b[0] ? [a, b] : [b, a];
        const y0 = W.rowOf(d, e0[1], d.cfloor), y1 = W.rowOf(d, e1[1], d.cfloor);
        for (let x = e0[0]; x <= e1[0]; x++) {
          const f = e1[0] === e0[0] ? 0 : (x - e0[0]) / (e1[0] - e0[0]);
          plot(x, Math.round(y0 + f * (y1 - y0)), Math.round(e0[1] + f * (e1[1] - e0[1])));
        }
      }
    }
  }
  return pix;
}

const US = 15;
const tot = { turn: { n: 0, a0: 0, a1: 0, pix: 0 }, step: { n: 0, a0: 0, a1: 0, pix: 0 } };
let shots = 0;
const SHOTS = [[1, 1, 1], [2, 1, 1], [1, 5, 0], [6, 8, 1], [14, 4, 0], [2, 11, 3], [13, 7, 0]];
for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
  if (tile(x, y).flags & 1) continue;
  for (let v = 0; v < 4; v++) {
    let prev0 = null, prev1 = null;
    for (let pi = 0; pi < d.npose; pi++) {
      const pos = { x, y, v, pose: pi };
      const r = W.render(d, tile, pos);
      const e0 = W.encodeVdc(r.bitmap, d.vw, d.vh, d.stride, prev0); prev0 = e0.ext;
      const pix = floorMarks(r, pos, d.poses[pi]);
      const e1 = W.encodeVdc(r.bitmap, d.vw, d.vh, d.stride, prev1); prev1 = e1.ext;
      const t = tot[pi < d.turn ? 'turn' : 'step'];
      t.n++; t.a0 += e0.acc; t.a1 += e1.acc; t.pix += pix;
      if (pngDir && SHOTS.some(([sx, sy, sv]) => sx === x && sy === y && sv === v)) {
        mkdirSync(pngDir, { recursive: true });
        const w2 = cfg.widthPx, rgb = new Uint8Array(w2 * d.vh * 2 * 3);
        for (let yy = 0; yy < d.vh * 2; yy++) for (let xx = 0; xx < w2; xx++) {
          const on = (r.bitmap[(yy >> 1) * d.vw + (xx >> 3)] >> (7 - (xx & 7))) & 1;
          rgb.fill(on ? 255 : 0, (yy * w2 + xx) * 3, (yy * w2 + xx) * 3 + 3);
        }
        writeFileSync(`${pngDir}/f_${x}_${y}_${'NESW'[v]}_p${pi}.png`, encodePng({ width: w2, height: d.vh * 2, rgb }));
        shots++;
      }
    }
  }
}
for (const [k, t] of Object.entries(tot)) {
  console.log(`${k}: ${t.n} frames, accesses ${(t.a0 / t.n).toFixed(0)} -> ${(t.a1 / t.n).toFixed(0)} `
    + `(+${((t.a1 - t.a0) / t.n).toFixed(0)} = +${((t.a1 - t.a0) / t.n * US / 1000).toFixed(2)} ms), mark pixels ${(t.pix / t.n).toFixed(1)}`);
}
if (pngDir) console.log(`${shots} pngs in ${pngDir}`);
