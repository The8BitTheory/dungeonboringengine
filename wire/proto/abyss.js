#!/usr/bin/env node
// Abyss preview (model only, 2026-11-30; not normative): pits = map cells inside the map without walls and floor style 0.
// Drawn per pit region: rim (boundary edges at floor level), bottom edges at depth D (= wall height, v = -1), vertical
// lines only at the corners where the boundary turns. Visibility: a point below the floor is visible if the ray from the
// eye crosses the floor plane inside a pit cell (otherwise solid ground hides it) and its W >= wbuf[x] (nearer walls).
// Lines are sampled in 3D (preview only, no exact DDA). Writes a PNG: per view the current image and the preview.
// Usage: node wire/proto/abyss.js OUT.png x,y,v,pose ...  [--view VIEW.toml | GAME.toml] [--game GAME.toml] [--map ID | MAP.toml]   (default demo-vector/game.toml, map main)
import { readFileSync, writeFileSync } from 'node:fs';
import * as W from '../../tools/js/core/wire.js';
import * as M from '../../tools/js/core/map.js';
import { encodePng } from '../../tools/js/core/io/png.js';
import { viewTomlOf, mapFrom } from '../../tools/js/cli/dbew-project.js';

const args = process.argv.slice(2);
const opt = (k, def) => (args.includes(k) ? args[args.indexOf(k) + 1] : def);
const out = args[0];
const cases = args.slice(1).filter((a) => /^\d+,\d+,\d+,\d+$/.test(a)).map((a) => a.split(',').map(Number));
const game = opt('--game', 'demo-vector/game.toml');
const cfg = W.parseWire(viewTomlOf(opt('--view', game)));
const d = W.parseDwg(W.bakeDwg(cfg).content);
const mapArg = opt('--map', 'main');
const m = mapArg.endsWith('.toml') ? mapFrom(mapArg) : mapFrom(game, mapArg);
const tile = W.mapAccess(m);
const cam = W.camera(cfg);
const poses = W.poseList(cfg);
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
const DEPTH = 1;                                      // pit depth in wall heights (v = -DEPTH)

const isPit = (x, y) => tile.inside(x, y) && !(tile(x, y).walls.some((w) => w)) && !tile(x, y).floor;

function abyss(r, pos) {
  const pose = poses[pos.pose], p = d.poses[pos.pose], bm = r.bitmap, wbuf = r.wbuf;
  const v = pos.v, fx = DX[v], fy = DY[v], rx = DX[(v + 1) & 3], ry = DY[(v + 1) & 3];
  const cellAt = (i, j) => [pos.x + i * rx + j * fx, pos.y + i * ry + j * fy];
  const pitV = (i, j) => isPit(...cellAt(i, j));
  const c = Math.cos(pose.theta), s = Math.sin(pose.theta);
  const proj = (a, b, h) => {                         // view point (a lateral, b ahead), height h (wall heights, 0 = floor)
    const x = a - pose.ox, z = b - pose.oz, X = x * c - z * s, Z = x * s + z * c;
    if (Z < cfg.near) return null;
    return [Math.round(cam.cx + cam.fx * X / Z), Math.round(cfg.horizon + cam.fy * cfg.wallHeight * (cfg.eye - h) / Z - 0.5), cam.k / Z];
  };
  const eyeH = cfg.eye;                               // eye height in wall heights
  const visible = (a, b, h) => {
    if (h >= -1e-9) return true;
    const t0 = eyeH / (eyeH - h);                     // fraction of the ray eye -> point where it crosses the floor
    const ga = pose.ox + t0 * (a - pose.ox), gb = pose.oz + t0 * (b - pose.oz);
    const eps = 1e-6;
    for (const [da, db] of [[eps, eps], [-eps, eps], [eps, -eps], [-eps, -eps]]) {
      if (pitV(Math.round(ga + da), Math.round(gb + db))) return true;
    }
    return false;
  };
  const plot = (x, y) => { if (x >= 0 && x < d.nc && y >= 0 && y < d.vh) bm[y * d.vw + (x >> 2)] |= 0xC0 >> (2 * (x & 3)); };
  const seg = (a0, b0, h0, a1, b1, h1) => {
    const N = 600;
    for (let k = 0; k <= N; k++) {
      const t = k / N, a = a0 + t * (a1 - a0), b = b0 + t * (b1 - b0), h = h0 + t * (h1 - h0);
      const q = proj(a, b, h);
      if (!q || q[0] < 0 || q[0] >= d.nc) continue;
      if (q[2] * 1.01 + 2 < wbuf[q[0]]) continue;     // a nearer wall (points on a wall plane stay visible)
      if (!visible(a, b, h)) continue;
      plot(q[0], q[1]);
    }
  };
  // boundary edges of the pits in the pose rectangle (lattice segments), keyed by their end points
  const edges = [];
  for (let j = p.bmin; j < p.bmax; j++) for (let i = p.amin; i < p.amax; i++) {
    if (!pitV(i, j)) continue;
    if (!pitV(i, j - 1)) edges.push([i - 0.5, j - 0.5, i + 0.5, j - 0.5, 'h']);
    if (!pitV(i, j + 1)) edges.push([i - 0.5, j + 0.5, i + 0.5, j + 0.5, 'h']);
    if (!pitV(i - 1, j)) edges.push([i - 0.5, j - 0.5, i - 0.5, j + 0.5, 'v']);
    if (!pitV(i + 1, j)) edges.push([i + 0.5, j - 0.5, i + 0.5, j + 0.5, 'v']);
  }
  const at = new Map();
  for (const e of edges) for (const k of [`${e[0]},${e[1]}`, `${e[2]},${e[3]}`]) {
    const s0 = at.get(k) || new Set(); s0.add(e[4]); at.set(k, s0);
  }
  for (const e of edges) {
    seg(e[0], e[1], 0, e[2], e[3], 0);                // rim
    seg(e[0], e[1], -DEPTH, e[2], e[3], -DEPTH);      // bottom
  }
  for (const [k, kinds] of at) {
    if (kinds.size < 2) continue;                     // straight boundary: no corner line
    const [a, b] = k.split(',').map(Number);
    seg(a, b, 0, a, b, -DEPTH);
  }
}

const G = 8, w1 = cfg.nc * 2, h1 = d.vh * 2, Wd = cases.length * (w1 + G), Hd = 2 * (h1 + G);
const rgb = new Uint8Array(Wd * Hd * 3).fill(60);
cases.forEach(([x, y, v, pose], n) => {
  const pos = { x, y, v, pose };
  [false, true].forEach((pre, row) => {
    const r = W.render(d, tile, pos);
    if (pre) abyss(r, pos);
    for (let yy = 0; yy < h1; yy++) for (let xx = 0; xx < w1; xx++) {
      const lx = xx >> 1, ly = yy >> 1;
      const on = (r.bitmap[ly * d.vw + (lx >> 2)] >> (6 - 2 * (lx & 3))) & 3;
      rgb.fill(on ? 255 : 0, ((row * (h1 + G) + yy) * Wd + n * (w1 + G) + xx) * 3, ((row * (h1 + G) + yy) * Wd + n * (w1 + G) + xx) * 3 + 3);
    }
  });
});
writeFileSync(out, encodePng({ width: Wd, height: Hd, rgb }));
console.log(`${out}: ${cases.length} views, top: now, bottom: with abyss`);
