// Wireframe view (W1): reference model of the assembly renderer `dbew` (spec docs/specs/W1-wireframe.md).
//
// Parts:
//   parseWire(text)          view.toml of the wireframe view ([viewport], [anim], [output]) -> cfg
//   bakeDwg(cfg)             DWG v1 (header, edge tables YT/YB, poses with projected corners) -> {bytes, info}
//   parseDwg(bytes)          DWG content (without load address) -> object used by render()
//   render(dwg, map, pos)    integer model of WVIEW: z pass, edge pass -> {bitmap, wbuf, idb, stats}
//   encodeVdc(bitmap, ...)   transfer model (literal bytes + fill runs per row) -> {acc, rows, ...}
//   W5 depth colours: [color] in view.toml -> colour table in the DWG; render() then also returns the attribute bytes
//

// Coordinates: camera frame of the pose's base direction v: x right, z forward, unit = cell. Cell (i, j) of the
// frame spans x in [i-0.5, i+0.5], z in [j-0.5, j+0.5]; the camera cell is (0, 0). Corner (a, b) lies at
// (a-0.5, b-0.5). Map cell of (i, j) = base cell + i * right(v) + j * forward(v).
// All runtime values are integers so that the assembly code can reproduce them byte for byte.
import { parseToml } from './io/toml.js';

export const MODE_HIRES = 0, MODE_DOUBLE = 1;
export const SIDE_NEAR = 0, SIDE_FAR = 1, SIDE_LEFT = 2, SIDE_RIGHT = 3;
export const HDR = 42, POSEHDR = 24, NEARLEN = 12, MAXFJ = 8, MAXLAD = 8;
export const NOEDGE = 255;
export const MAXZF = 48;                               // W4: depth-pass faces that take part in openings / layer 2
export const W4_FB = 0x1600, W4_NC = 256;              // W4: with openings VW * VH <= $1600, NC <= 256 (buffers $9600)
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];          // N E S W
const NBI = [0, 0, -1, 1], NBJ = [-1, 1, 0, 0];        // neighbour cell beyond the face: near, far, left, right

export class WireError extends Error {
  constructor(msg) { super(msg); this.name = 'WireError'; }
}

const num = (o, k, def, lo, hi) => {
  const v = o[k] === undefined ? def : o[k];
  if (typeof v !== 'number' || !(v >= lo && v <= hi)) throw new WireError(`${k} = ${v}: must lie in ${lo} ... ${hi}`);
  return v;
};

/** view.toml of the wireframe view -> configuration (defaults in docs/specs/W1-wireframe.md 3). */
export function parseWire(text) {
  const d = typeof text === 'string' ? parseToml(text) : text;
  const vp = d.viewport || {}, an = d.anim || {}, out = d.output || {};
  const mode = (vp.mode || 'hires') === 'double' ? MODE_DOUBLE : MODE_HIRES;
  if (vp.mode && !['hires', 'double'].includes(vp.mode)) throw new WireError(`mode = ${vp.mode}: hires or double`);
  const step = mode === MODE_HIRES ? 8 : 16;
  const widthPx = num(vp, 'width_px', 512, step, 640);
  if (widthPx % step) throw new WireError(`width_px = ${widthPx}: multiple of ${step}`);
  const height = num(vp, 'height', 144, 8, 200);
  const cfg = {
    mode, widthPx, height,
    vw: widthPx / 8,
    nc: mode === MODE_HIRES ? widthPx : widthPx / 2,
    stride: num(vp, 'stride', 80, 1, 255),
    origin: num(vp, 'origin', 0, 0, 65535),
    fov: num(vp, 'fov', 100, 30, 120),
    wallHeight: num(vp, 'wall_height', 0.75, 0.2, 2),
    eye: num(vp, 'eye', 0.5, 0.05, 0.95),
    horizon: num(vp, 'horizon', height / 2, 0, height),
    aspect: num(vp, 'pixel_aspect', mode === MODE_HIRES ? 0.4167 : 0.8333, 0.1, 4),
    near: num(vp, 'near', 0.25, 0.05, 0.45),
    depth: num(vp, 'depth', 6, 1, 12),
    thick: num(vp, 'thick_edges', 0, 0, 12),
    back: num(vp, 'camera_back', 0, 0, 0.45),           // camera this far behind the cell centre (along the view direction)            // vertical edges 2 columns wide where Z < thick_edges (0 = off)
    seams: !!vp.tile_seams,                             // vertical edge between coplanar faces of neighbouring cells (DWG byte 38)
    turn: num(an, 'turn_steps', 4, 1, 8),
    steps: num(an, 'step_steps', 4, 1, 8),
    adapt: num(an, 'adapt_sprites', 0, 0, 255),
    name: out.name || 'wire',
    dir: out.dir || '.',
    load: out.load === undefined ? 0x6000 : out.load,
    styles: d.styles === undefined ? null : parseStyles(d.styles),
    openings: d.styles === undefined ? null : parseOpenings(d.styles),
    color: d.color === undefined ? null : parseColor(d.color),
    floor: d.floor === undefined ? null : parseFloor(d.floor),
    pit: d.abyss === undefined || d.styles === undefined ? 0 : Math.max(1, Math.round(num(d.abyss, 'stroke', 0.3, 0.05, 1) * 16)),   // abyss corner stroke, 1/16 wall heights (DWG byte 39, 0 = off; needs [styles])
    ladder: d.ladder === undefined || d.styles === undefined ? null : parseLadder(d.ladder),   // ladders (DWG bytes 40-41; need [styles])
  };
  if (cfg.ladder && cfg.nc > 256) throw new WireError('[ladder] needs NC <= 256');
  if (cfg.vw > cfg.stride) throw new WireError(`width ${cfg.vw} bytes > stride ${cfg.stride}`);
  if (cfg.adapt && cfg.steps < 3) throw new WireError(`adapt_sprites = ${cfg.adapt} needs step_steps >= 3`);
  if (cfg.pit && cfg.nc > 256) throw new WireError('[abyss] needs NC <= 256');
  return cfg;
}

/**
 * W5: [color] ramp = [c0, c1, ...] (1 ... 8 RGBI colours 0 ... 15, nearest first), layer2 (optional, W4 cells inside an
 * opening): a colour c (fixed) or "depth" (ramp colour of the surface behind the opening, 2026-11-29) -> {ramp, layer2
 * (null = none, 0 ... 15 or 'depth')}. DWG colour table byte 1: $FF none, $FE "depth", else the colour.
 */
export function parseColor(c) {
  const ramp = c.ramp;
  if (!Array.isArray(ramp) || ramp.length < 1 || ramp.length > 8 || !ramp.every((x) => Number.isInteger(x) && x >= 0 && x <= 15)) {
    throw new WireError('[color] ramp: 1 ... 8 colours 0 ... 15');
  }
  const l2 = c.layer2 === undefined ? null : c.layer2;
  if (l2 !== null && l2 !== 'depth' && !(Number.isInteger(l2) && l2 >= 0 && l2 <= 15)) throw new WireError('[color] layer2: colour 0 ... 15 or "depth"');
  return { ramp: ramp.slice(), layer2: l2 };
}

/**
 * Ladders (2026-11-30): [ladder] floor = f (floor style of a cell with a ladder down: hatch in the floor, 0 = none),
 * ceiling = c (ceiling style of a cell with a ladder up: hatch in the ceiling, 0 = none), hatch = side of the square hatch
 * (cells, 0.1 ... 0.9), width = distance of the rails (cells, 0.05 ... 0.9), rise = height of the ladder down above the
 * floor (wall heights, 0.05 ... 1), rungs = heights of the rungs (wall heights, ascending, 0 < h < 1, at most 8).
 */
export function parseLadder(l) {
  const r = {
    fs: num(l, 'floor', 0, 0, 255), cs: num(l, 'ceiling', 0, 0, 255), hatch: num(l, 'hatch', 0.6, 0.1, 0.9),
    width: num(l, 'width', 0.26, 0.05, 0.9), rise: num(l, 'rise', 0.4, 0.05, 1), rungs: l.rungs === undefined ? [] : l.rungs,
  };
  if (!Array.isArray(r.rungs) || r.rungs.length > 8 || !r.rungs.every((h, k) => typeof h === 'number' && h > 0 && h < 1 && (!k || h > r.rungs[k - 1]))) {
    throw new WireError('[ladder] rungs: at most 8 heights 0 < h < 1, ascending');
  }
  if (!Number.isInteger(r.fs) || !Number.isInteger(r.cs)) throw new WireError('[ladder] floor, ceiling: style numbers 0 ... 255');
  return r;
}

/**
 * Floor dots (2026-11-29): [floor] dots = [[u, w], ...] (1 ... 8 points of a floor cell in view coordinates, u to the
 * right, w ahead, -0.5 ... 0.5 from the cell centre), depth = d (cells j <= d ahead of the base cell, default 3). Variant 1
 * (cells with (x + y) odd) is variant 0 mirrored: u -> -u. -> {dots, depth}.
 */
export function parseFloor(f) {
  const dots = f.dots;
  if (!Array.isArray(dots) || dots.length < 1 || dots.length > 8
    || !dots.every((q) => Array.isArray(q) && q.length === 2 && q.every((v) => typeof v === 'number' && v >= -0.5 && v <= 0.5))) {
    throw new WireError('[floor] dots: 1 ... 8 points [u, w] with -0.5 <= u, w <= 0.5');
  }
  const depth = f.depth === undefined ? 3 : f.depth;
  if (!Number.isInteger(depth) || depth < 0 || depth > 12) throw new WireError('[floor] depth: 0 ... 12');
  return { dots: dots.map((q) => q.slice()), depth };
}

/**
 * [styles.<n>] lines = [["v", u, v0, v1], ["h", v, u0, u1], ["d", u0, v0, u1, v1], ...] (u across the face from the
 * screen-left end, v up from the floor, both 0 ... 1; "d" = slanted line, 2026-11-30) -> Map n -> lines. Style numbers 1 ... 31 (wall style of the map, as in the DTS of DBE).
 */
export function parseStyles(st) {
  const m = new globalThis.Map();
  for (const [k, v] of Object.entries(st)) {
    const n = Number(k);
    if (!Number.isInteger(n) || n < 1 || n > 31) throw new WireError(`styles.${k}: style number 1 ... 31`);
    const lines = (v.lines || []).map((l, i) => {
      const n = Array.isArray(l) ? (l[0] === 'd' ? 5 : 4) : 0;   // + optional shade (W5: ramp index the line's cells get at least, 0 ... 7)
      const ok = n && (l[0] === 'v' || l[0] === 'h' || l[0] === 'd') && (l.length === n || l.length === n + 1)
        && l.slice(1, n).every((x) => typeof x === 'number' && x >= 0 && x <= 1)
        && (l.length === n || (Number.isInteger(l[n]) && l[n] >= 0 && l[n] <= 6));
      if (!ok) throw new WireError(`styles.${k}.lines[${i}]: ["v", u, v0, v1], ["h", v, u0, u1] or ["d", u0, v0, u1, v1] with values 0 ... 1, optional shade 0 ... 6`);
      return l.length === n ? [...l, 0] : l;
    });
    if (lines.length > 32) throw new WireError(`styles.${k}: at most 32 lines`);
    m.set(n, lines);
  }
  return m;
}

/**
 * W4: [styles.<n>] opening = [u0, u1, v0, v1] (face coordinates as the pattern lines, u0 < u1, v0 < v1) -> Map n ->
 * opening. A face of such a style is OCCLUDING for the depth pass; through the opening the view continues (one level).
 */
export function parseOpenings(st) {
  const m = new globalThis.Map();
  for (const [k, v] of Object.entries(st)) {
    if (v.opening === undefined) continue;
    const o = v.opening;
    const ok = Array.isArray(o) && o.length === 4 && o.every((x) => typeof x === 'number' && x >= 0 && x <= 1) && o[0] < o[1] && o[2] < o[3];
    if (!ok) throw new WireError(`styles.${k}.opening: [u0, u1, v0, v1] with 0 <= u0 < u1 <= 1, 0 <= v0 < v1 <= 1`);
    m.set(Number(k), o);
  }
  return m;
}

/** The poses in DWG order: turn k = 0 .. T-1 (k = 0 cardinal), forward f = 1 .. S-1, strafe right f = 1 .. S-1. */
export function poseList(cfg) {
  const p = [], b = cfg.back || 0;
  // (ox, oz) = camera position in the frame of the base direction: the step / strafe offset minus camera_back along the
  // view direction (sin theta, cos theta); turn poses orbit the cell centre at radius camera_back
  for (let k = 0; k < cfg.turn; k++) {
    const theta = (k * Math.PI / 2) / cfg.turn;
    p.push({ kind: 'turn', k, theta, ox: -b * Math.sin(theta), oz: -b * Math.cos(theta) });
  }
  for (let f = 1; f < cfg.steps; f++) p.push({ kind: 'fwd', k: f, theta: 0, ox: 0, oz: f / cfg.steps - b });
  for (let f = 1; f < cfg.steps; f++) p.push({ kind: 'strafe', k: f, theta: 0, ox: f / cfg.steps, oz: -b });
  return p;
}

const clamp16 = (v) => Math.max(-32767, Math.min(32767, v));

/** Projection constants of a configuration. */
export function camera(cfg) {
  const fx = (cfg.nc / 2) / Math.tan(cfg.fov * Math.PI / 360);
  const fy = fx * cfg.aspect;
  const k = Math.floor(65535 * cfg.near);
  return { fx, fy, cx: cfg.nc / 2, k };
}

function view(pose, px, pz) {
  const x = px - pose.ox, z = pz - pose.oz, c = Math.cos(pose.theta), s = Math.sin(pose.theta);
  return [x * c - z * s, x * s + z * c];
}

function proj(cfg, cam, X, Z) {
  return [clamp16(Math.round(cam.cx + cam.fx * X / Z)), Math.min(65535, Math.round(cam.k / Z))];
}

/** Rows of the top and bottom edge for the 512 classes k = W >> 7 (255 = outside the viewport). */
export function edgeTables(cfg, cam) {
  const yt = new Uint8Array(512), yb = new Uint8Array(512);
  const up = cfg.wallHeight * (1 - cfg.eye), dn = cfg.wallHeight * cfg.eye;
  for (let k = 0; k < 512; k++) {
    const z = cam.k / (k * 128 + 64);
    const t = Math.round(cfg.horizon - cam.fy * up / z - 0.5);
    const b = Math.round(cfg.horizon + cam.fy * dn / z - 0.5);
    yt[k] = t < 0 || t >= cfg.height ? NOEDGE : t;
    yb[k] = b < 0 || b >= cfg.height ? NOEDGE : b;
  }
  return { yt, yb };
}

function cellRelevant(cfg, pose, i, j) {
  const t = Math.tan(cfg.fov * Math.PI / 360);
  let minZ = Infinity, hit = false;
  for (let u = 0; u <= 8; u++) {
    for (let w = 0; w <= 8; w++) {
      const [X, Z] = view(pose, i - 0.5 + u / 8, j - 0.5 + w / 8);
      minZ = Math.min(minZ, Z);
      if (Z >= cfg.near && Math.abs(X) <= Z * t + 0.01) hit = true;
    }
  }
  return hit && minZ <= cfg.depth + 0.5 + (cfg.back || 0);   // depth counts cells from the cell centre
}

/** Floor dot of the view point (X0 lateral, Z0 ahead, cells from the base cell centre) -> [column, row] inside the
 *  viewport or null; the row follows the YB formula of edgeTables (floor line at depth Z). */
function floorDot(cfg, cam, pose, X0, Z0) {
  const [X, Z] = view(pose, X0, Z0);
  if (Z < cfg.near) return null;
  const sx = Math.round(cam.cx + cam.fx * X / Z);
  const y = Math.round(cfg.horizon + cam.fy * cfg.wallHeight * cfg.eye / Z - 0.5);
  return sx >= 0 && sx < cfg.nc && y >= 0 && y < cfg.height ? [sx, y] : null;
}

/**
 * Floor block of a pose (pose header 14-15, 0 = none): byte 0 nfj = rows j = bmin ... bmin + nfj - 1 (j <= depth), then
 * the grid of ni * nfj words (row by row, i = amin ... amax - 1): offset of the cell's dot lists from the block start
 * (0 = no dot of either variant), then per cell n0, n0 x (column, row), n1, n1 x (column, row) (variant 0, variant 1).
 * Limits of the lib: NC <= 256, ni <= 16, nfj <= 8.
 */
function floorBlock(cfg, cam, pose, amin, amax, bmin, bmax) {
  const F = cfg.floor;
  if (!F) return null;
  const ni = amax - amin, nfj = Math.min(bmax, F.depth + 1) - bmin;
  if (nfj <= 0) return null;
  if (cfg.nc > 256) throw new WireError(`[floor] needs NC <= 256 (NC = ${cfg.nc})`);
  if (ni > 16 || nfj > MAXFJ) throw new WireError(`[floor]: pose rectangle ${ni} x ${nfj} cells (at most 16 x ${MAXFJ})`);
  const grid = new Array(ni * nfj).fill(0), lists = [];
  let off = 1 + 2 * ni * nfj;
  for (let r = 0; r < nfj; r++) {
    for (let c = 0; c < ni; c++) {
      const i = amin + c, j = bmin + r;
      const v = [1, -1].map((m) => F.dots.map(([u, w]) => floorDot(cfg, cam, pose, i + m * u, j + w)).filter((q) => q));
      if (!v[0].length && !v[1].length) continue;
      const e = [v[0].length, ...v[0].flat(), v[1].length, ...v[1].flat()];
      grid[r * ni + c] = off;
      lists.push(...e);
      off += e.length;
    }
  }
  return Uint8Array.from([nfj, ...grid.flatMap(le16), ...lists]);
}

/** DWG v1 (docs/specs/W1-wireframe.md 4). Returns {bytes (with 2-byte load address), content, info}. */
export function bakeDwg(cfg) {
  if (cfg.color) {                                    // W5 limits (colour RAM of the lib, attribute cells)
    if (cfg.nc > 256) throw new WireError(`[color] needs NC <= 256 (NC = ${cfg.nc})`);
    if (Math.floor(cfg.origin / cfg.stride) % 8) throw new WireError(`[color]: origin ${cfg.origin} must start on a cell row (line multiple of 8)`);
  }
  const cam = camera(cfg);
  const { yt, yb } = edgeTables(cfg, cam);
  const poses = poseList(cfg);
  const blocks = [];
  const info = { poses: [] };
  for (const pose of poses) {
    let amin = 99, amax = -99, bmin = 99, bmax = -99;
    const R = cfg.depth + 2;
    for (let j = -R; j <= R; j++) {
      for (let i = -R; i <= R; i++) {
        if (!cellRelevant(cfg, pose, i, j)) continue;
        amin = Math.min(amin, i); amax = Math.max(amax, i + 1);
        bmin = Math.min(bmin, j); bmax = Math.max(bmax, j + 1);
      }
    }
    const na = amax - amin + 1, nb = bmax - bmin + 1;
    if (cfg.pit && (amax - amin > 16 || bmax - bmin > 16)) throw new WireError(`[abyss]: pose rectangle ${amax - amin} x ${bmax - bmin} > 16 x 16`);
    const corners = new Uint8Array(na * nb * 4);
    const vz = (a, b) => view(pose, a - 0.5, b - 0.5);
    for (let b = bmin; b <= bmax; b++) {
      for (let a = amin; a <= amax; a++) {
        const [X, Z] = vz(a, b);
        const o = ((b - bmin) * na + (a - amin)) * 4;
        if (Z < cfg.near) continue;                    // W = 0: behind the near plane
        const [sx, w] = proj(cfg, cam, X, Z);
        corners[o] = sx & 255; corners[o + 1] = (sx >> 8) & 255; corners[o + 2] = w & 255; corners[o + 3] = w >> 8;
      }
    }
    // faces with exactly one corner behind the near plane: clipped end points
    const near = [];
    for (let j = bmin; j < bmax; j++) {
      for (let i = amin; i < amax; i++) {
        for (let side = 0; side < 4; side++) {
          const [[a0, b0], [a1, b1]] = faceCorners(i, j, side);
          const p0 = vz(a0, b0), p1 = vz(a1, b1);
          const in0 = p0[1] >= cfg.near, in1 = p1[1] >= cfg.near;
          if (in0 === in1) continue;
          const t = (cfg.near - p0[1]) / (p1[1] - p0[1]);
          const pc = [p0[0] + t * (p1[0] - p0[0]), cfg.near];
          const e0 = proj(cfg, cam, ...(in0 ? p0 : pc)), e1 = proj(cfg, cam, ...(in1 ? p1 : pc));
          if (Math.max(e0[0], e1[0]) <= 0 || Math.min(e0[0], e1[0]) >= cfg.nc) continue;   // outside the view
          near.push([i & 255, j & 255, side, 0, ...le16(e0[0]), ...le16(e0[1]), ...le16(e1[0]), ...le16(e1[1])]);
        }
      }
    }
    const flo = floorBlock(cfg, cam, pose, amin, amax, bmin, bmax);
    const ox = pose.ox, oz = pose.oz;
    const cull = [Math.floor(oz + 0.5) + 1, Math.ceil(oz - 0.5) - 1, Math.floor(ox + 0.5) + 1, Math.ceil(ox - 0.5) - 1];
    const oFlo = POSEHDR + corners.length + near.length * NEARLEN;
    const len = oFlo + (flo ? flo.length : 0);
    const blk = new Uint8Array(len);
    blk.set([amin & 255, amax & 255, bmin & 255, bmax & 255, ...cull.map((c) => c & 255), near.length, na,
      ...le16(POSEHDR), ...le16(POSEHDR + corners.length), ...le16(flo ? oFlo : 0),
      ...le16(Math.round(Math.cos(pose.theta) * 16384) & 0xFFFF), ...le16(Math.round(Math.sin(pose.theta) * 16384) & 0xFFFF),
      ...[Math.round(pose.ox * 256), Math.round(pose.oz * 256)].map((v) => v & 255),
      ...[Math.round(pose.ox * 256), Math.round(pose.oz * 256)].map((v) => (v >> 8) & 255)]);   // 20/22 ox, 21/23 oz (signed 16)
    blk.set(corners, POSEHDR);
    near.forEach((e, n) => blk.set(e, POSEHDR + corners.length + n * NEARLEN));
    if (flo) blk.set(flo, oFlo);
    blocks.push(blk);
    info.poses.push({ kind: pose.kind, k: pose.k, amin, amax, bmin, bmax, near: near.length, bytes: len });
  }
  const npose = poses.length;
  const oYT = HDR, oYB = HDR + 512, oDir = HDR + 1024, oPose0 = oDir + 2 * npose;
  let total = oPose0 + blocks.reduce((s, b) => s + b.length, 0);
  let sty = null, oSty = 0;
  const hz256 = Math.round(cfg.horizon * 256);
  if (cfg.styles) {
    const g = cam.fy * cfg.wallHeight / cam.k * 1048576;               // y = horizon + G (eye - v) W, G scaled 2^20
    const cv = (v) => Math.round(g * (cfg.eye - v));
    const nsty = Math.max(0, ...cfg.styles.keys());
    const nop = cfg.openings ? cfg.openings.size : 0;
    const head = [nsty, nop ? 1 : 0, ...le16(cv(1)), ...le16(cv(0))];
    const pats = [];
    let po = head.length + 2 * nsty + (nop ? 6 * nsty : 0);
    const offs = [];
    for (let n = 1; n <= nsty; n++) {
      const lines = cfg.styles.get(n);
      if (!lines || !lines.length) { offs.push(0, 0); continue; }
      const b = [lines.length];
      const shaded = lines.some((l) => l[l.length - 1] > 0);
      for (const l of lines) {
        // type byte: bits 0-3 type, bits 4-6 shade, bit 7 = the style has shaded lines (all its lines mark their cells, W5)
        const [t, a, b0, b1, b2] = l, sh = (l[l.length - 1] << 4) | (shaded ? 0x80 : 0);
        const u8 = (x) => Math.round(x * 255);
        if (t === 'v') b.push(sh, u8(a), ...le16(cv(b1)), ...le16(cv(b0)));       // top first
        else if (t === 'h') b.push(1 | sh, u8(Math.min(b0, b1)), u8(Math.max(b0, b1)), ...le16(cv(a)), 0);
        else {                                          // "d": type 2, u0 <= u1, c(v at u0), 0, then c(v at u1) and 4 zero bytes
          const [ua, va, ub, vb] = a <= b1 ? [a, b0, b1, b2] : [b1, b2, a, b0];
          b.push(2 | sh, u8(ua), u8(ub), ...le16(cv(va)), 0, ...le16(cv(vb)), 0, 0, 0, 0);
        }
      }
      if (b.length > 250) throw new WireError(`styles.${n}: pattern too long (${b.length} bytes, at most 250)`);
      offs.push(...le16(po));
      pats.push(...b);
      po += b.length;
    }
    const ops = [];                                     // W4: per style u0, u1 (0 ... 255; 0, 0 = none), c(v1), c(v0)
    if (nop) {
      for (let n = 1; n <= nsty; n++) {
        const o = cfg.openings.get(n);
        if (!o) { ops.push(0, 0, 0, 0, 0, 0); continue; }
        ops.push(Math.round(o[0] * 255), Math.round(o[1] * 255), ...le16(cv(o[3])), ...le16(cv(o[2])));
      }
    }
    sty = Uint8Array.from([...head, ...offs, ...ops, ...pats]);
    oSty = total;
    total += sty.length;
  }
  let lad = null, oLad = 0;
  if (cfg.ladder && cfg.styles) {                     // ladders: 0 floor style, 1 ceiling style, 2 hatch half side, 3 rail
    const L = cfg.ladder;                             // half distance (1/256 cell), 4-5 c(rise), 6 rungs below rise, 7 rungs,
    const g = cam.fy * cfg.wallHeight / cam.k * 1048576;   // 8 ... c(rung) (signed words, the class of a height as [styles])
    const cv = (v) => Math.round(g * (cfg.eye - v));
    lad = Uint8Array.from([L.fs, L.cs, Math.round(L.hatch * 128), Math.round(L.width * 128), ...le16(cv(L.rise)),
      L.rungs.filter((h) => h < L.rise).length, L.rungs.length, ...L.rungs.flatMap((h) => le16(cv(h)))]);
    oLad = total;
    total += lad.length;
  }
  let col = null, oCol = 0;
  if (cfg.color) {                                    // W5: colour table + work area (VW * AH bytes, zero)
    col = colorTable(cfg, cam.k);
    oCol = total;
    total += col.length;
  }
  const c = new Uint8Array(total);
  c.set([0x44, 0x57, 1, cfg.mode, cfg.vw, cfg.height, ...le16(cfg.nc), ...le16(cfg.stride), ...le16(cfg.origin),
    cfg.turn, cfg.steps, npose, cfg.adapt, ...le16(oYT), ...le16(oYB), ...le16(oDir), ...le16(total), ...le16(cam.k),
    ...le16(oSty), ...le16(hz256 & 0xFFFF),
    ...le16(Math.round(cam.fx * 64)), ...le16(Math.round(cam.fy * cfg.wallHeight / cam.k * 1048576 * cfg.eye)),
    Math.round(cfg.near * 256), cfg.thick ? Math.max(1, Math.min(255, Math.round(cam.k / (cfg.thick * 256)))) : 0, ...le16(oCol),
    cfg.seams ? 0x20 : 0, cfg.pit, ...le16(oLad)]);
  if (sty) c.set(sty, oSty);
  if (lad) c.set(lad, oLad);
  if (col) c.set(col, oCol);
  c.set(yt, oYT);
  c.set(yb, oYB);
  let o = oPose0;
  blocks.forEach((b, n) => { c[oDir + 2 * n] = o & 255; c[oDir + 2 * n + 1] = o >> 8; c.set(b, o); o += b.length; });
  const bytes = new Uint8Array(total + 2);
  bytes[0] = cfg.load & 255; bytes[1] = cfg.load >> 8;
  bytes.set(c, 2);
  info.total = total; info.k = cam.k; info.fx = cam.fx; info.fy = cam.fy;
  return { bytes, content: c, info };
}

const le16 = (v) => [v & 255, (v >> 8) & 255];

// ------------------------------------------------------------------ W5: depth colours (VDC attributes)
export const CTAB = 20;                                // colour table: header bytes before the work area

/** Attribute cell rows of the viewport (cell = 1 byte x 8 lines). */
export const cellRows = (vh) => (vh + 7) >> 3;

/** Attribute offset of the viewport origin: (origin div (8 stride)) * stride + origin mod stride (origin on a cell row). */
export const attrOffset = (origin, stride) => Math.floor(origin / (8 * stride)) * stride + (origin % stride);

/** W5 thresholds t_i (i = 1 ... n - 1) on the W high byte: t_i = round(2 K / ((2 i + 1) 256)), i.e. W < 256 t_i  <=>
 *  K / W > ~ i + 0.5 (the boundary of floor(K / W - 0.5) rounded to a multiple of 256 in W). */
export const colorThresholds = (k, n) => Array.from({ length: n - 1 }, (_, j) => Math.min(255, Math.round((2 * k) / ((2 * (j + 1) + 1) * 256))));

/**
 * W5 colour table (docs/specs/W1-wireframe.md "Depth colours (W5)"), followed by the work area of VW * AH zero bytes:
 * 0 n (ramp length 1 ... 8), 1 layer-2 colour ($FF = none, $FE = "depth"), 2-3 attribute offset of the origin, 4 AH (cell rows),
 * 5-11 thresholds t_1 ... t_7 (W high bytes), 12-19 ramp (8 bytes).
 */
function colorTable(cfg, k) {
  const C = cfg.color, n = C.ramp.length;
  const t = new Uint8Array(CTAB + cfg.vw * cellRows(cfg.height));
  t.set([n, C.layer2 === null ? 0xFF : C.layer2 === 'depth' ? 0xFE : C.layer2, ...le16(attrOffset(cfg.origin, cfg.stride)), cellRows(cfg.height)]);
  colorThresholds(k, n).forEach((v, j) => { t[5 + j] = v; });
  C.ramp.forEach((v, i) => { t[12 + i] = v; });
  return t;
}

/** Ramp index of W: number of thresholds t_i with (W >> 8) < t_i (W = 0: n - 1 unless a t_i is 0). */
export function colorIndex(C, w) {
  let i = 0;
  while (i < C.n - 1 && (w >> 8) < C.thr[i]) i++;
  return i;
}

/**
 * Attribute bytes of a frame (VW x AH, row by row; low nibble = colour of the 1 bits, high nibble 0 = black).
 * Per cell (r, c): base = ramp index of the largest W of its columns (no surface: n - 1); W4 cells whose pixels all lie
 * inside an opening (L.in for all columns and rows of the cell) have base = n (fixed colour layer2) or, with layer2 =
 * "depth", base = ramp index of the largest layer-2 W (L.w2) of the cell's columns (no surface behind: n - 1); marked cells
 * (marks, 255 = none: floor pixels set min(mark, floor ramp index of the cell row) first, see floorMark; then every sprite
 * that writes a pixel of the cell sets its ramp index, painter order, the last one wins): index = min(base, mark).
 * Shade marks (2026-11-30; only in cell columns without W4 clip columns): base = min(n - 1, max(base, 7 - shade mark)) first.
 * Colour = ramp[index], index n = layer2.
 */
function colorize(d, wbuf, L, marks, shade = null) {
  const C = d.color, vw = d.vw, vh = d.vh, ah = cellRows(vh), ppc = d.mode === MODE_HIRES ? 8 : 4;
  const attr = new Uint8Array(vw * ah);
  for (let c = 0; c < vw; c++) {
    let w = 0;
    for (let x = ppc * c; x < ppc * c + ppc; x++) w = Math.max(w, wbuf[x]);
    const ci = colorIndex(C, w);
    let w2 = 0;                                       // layer2 = "depth": largest layer-2 W of the cell column
    if (L && C.l2 === 'depth') for (let x = ppc * c; x < ppc * c + ppc; x++) if (L.cell[x]) w2 = Math.max(w2, L.w2[x]);
    // shade marks only in cell columns without W4 clip columns (the opening colours of rcol2 stay as they were)
    let shOk = !!shade;
    if (L && shOk) for (let x = ppc * c; x < ppc * c + ppc; x++) if (L.cell[x]) shOk = false;
    for (let r = 0; r < ah; r++) {
      let base = ci;
      if (L && C.l2 !== null) {
        let inside = true;
        for (let x = ppc * c; x < ppc * c + ppc && inside; x++) {
          for (let y = 8 * r; y < Math.min(8 * r + 8, vh); y++) if (!L.in(x, y)) { inside = false; break; }
        }
        if (inside) base = C.l2 === 'depth' ? colorIndex(C, w2) : C.n;
      }
      if (shOk && shade[r * vw + c]) base = Math.min(C.n - 1, Math.max(base, 7 - shade[r * vw + c]));   // shade marks
      const idx = Math.min(base, marks ? marks[r * vw + c] : 255);
      attr[r * vw + c] = idx === C.n ? C.l2 : C.ramp[idx];
    }
  }
  return attr;
}

const s8 = (b) => (b > 127 ? b - 256 : b);
const s16 = (lo, hi) => { const v = lo | (hi << 8); return v > 32767 ? v - 65536 : v; };

/** The two corners (a, b) of face `side` of cell (i, j), left to right as seen from outside. */
export function faceCorners(i, j, side) {
  switch (side) {
    case SIDE_NEAR: return [[i, j], [i + 1, j]];
    case SIDE_FAR: return [[i + 1, j + 1], [i, j + 1]];
    case SIDE_LEFT: return [[i, j + 1], [i, j]];
    default: return [[i + 1, j], [i + 1, j + 1]];
  }
}

/** DWG content (without load address) -> runtime object. */
export function parseDwg(c) {
  if (c[0] !== 0x44 || c[1] !== 0x57 || c[2] !== 1) throw new WireError('DWG: magic/version');
  const u16 = (o) => c[o] | (c[o + 1] << 8);
  const d = {
    mode: c[3], vw: c[4], vh: c[5], nc: u16(6), stride: u16(8), origin: u16(10), turn: c[12], steps: c[13],
    npose: c[14], adapt: c[15], k: u16(24),
  };
  d.yt = c.subarray(u16(16), u16(16) + 512);
  d.hz256 = s16(c[28], c[29]);
  d.fx64 = u16(30); d.cfloor = s16(c[32], c[33]); d.near256 = c[34]; d.thick = c[35]; d.seams = c[38]; d.pit = c[39];
  d.styles = null;
  if (u16(26)) {
    const o = u16(26), n = c[o];
    d.styles = { ctop: s16(c[o + 2], c[o + 3]), cbot: s16(c[o + 4], c[o + 5]), pat: [null], open: [null] };
    for (let k = 1; k <= n; k++) {                    // W4: openings (byte 1 bit 0)
      const q = o + 6 + 2 * n + 6 * (k - 1);
      d.styles.open.push((c[o + 1] & 1) && c[q] < c[q + 1]
        ? { u0: c[q], u1: c[q + 1], ct: s16(c[q + 2], c[q + 3]), cb: s16(c[q + 4], c[q + 5]) } : null);
    }
    for (let k = 1; k <= n; k++) {
      const po = u16(o + 6 + 2 * (k - 1));
      const lines = [];
      if (po) {
        for (let l = 0, q = o + po + 1; l < c[o + po]; l++, q += 6) {
          const ty = c[q] & 15, sh = c[q] & 0x80 ? 7 - ((c[q] >> 4) & 7) : 0;   // sh: shade mark (7 - shade; 0 = none)
          if (ty === 2) {                              // "d": a second record holds the class at u1
            lines.push({ t: 'd', u0: c[q + 1], u1: c[q + 2], c: s16(c[q + 3], c[q + 4]), c1: s16(c[q + 6], c[q + 7]), sh });
            q += 6;
            continue;
          }
          lines.push(ty === 0 ? { t: 'v', u: c[q + 1], ca: s16(c[q + 2], c[q + 3]), cb: s16(c[q + 4], c[q + 5]), sh }
            : { t: 'h', u0: c[q + 1], u1: c[q + 2], c: s16(c[q + 3], c[q + 4]), sh });
        }
      }
      d.styles.pat.push(lines);
    }
  }
  d.ladder = null;
  if (u16(40) && d.styles) {                          // ladders (DWG bytes 40-41)
    const o = u16(40), n = c[o + 7];
    d.ladder = { fs: c[o], cs: c[o + 1], h: c[o + 2], hw: c[o + 3], crise: s16(c[o + 4], c[o + 5]), ndown: c[o + 6],
      rungs: Array.from({ length: n }, (_, k) => s16(c[o + 8 + 2 * k], c[o + 9 + 2 * k])) };
  }
  d.color = null;
  if (u16(36)) {                                      // W5: colour table, work area behind it
    const o = u16(36), n = c[o];
    d.color = { n, l2: c[o + 1] === 0xFF ? null : c[o + 1] === 0xFE ? 'depth' : c[o + 1], aoff: u16(o + 2), ah: c[o + 4], thr: [...c.subarray(o + 5, o + 4 + n)],
      ramp: [...c.subarray(o + 12, o + 12 + n)], work: o + CTAB };
    // floor marks per attribute row: ramp index of the floor W at the top row y = 8 r of the cell (its farthest floor point:
    // never nearer than a wall whose bottom edge lies in the cell; W = ((y << 8) - hz256) * 4096 / c_floor, floor division,
    // <= 65535); 255 = row at or above the horizon
    const hz = s16(c[28], c[29]), cf = s16(c[32], c[33]);
    d.color.fmk = [];
    for (let r = 0; r < d.color.ah; r++) {
      const y = 8 * r, num = y * 256 - hz;
      d.color.fmk.push(num <= 0 || cf <= 0 ? 255 : colorIndex(d.color, Math.min(65535, Math.floor((num * 4096) / cf))));
    }
  }
  d.yb = c.subarray(u16(18), u16(18) + 512);
  d.poses = [];
  for (let n = 0; n < d.npose; n++) {
    const o = u16(u16(20) + 2 * n);
    const p = {
      amin: s8(c[o]), amax: s8(c[o + 1]), bmin: s8(c[o + 2]), bmax: s8(c[o + 3]),
      cull: [s8(c[o + 4]), s8(c[o + 5]), s8(c[o + 6]), s8(c[o + 7])], nnear: c[o + 8], na: c[o + 9],
      c14: s16(c[o + 16], c[o + 17]), s14: s16(c[o + 18], c[o + 19]), ox256: s16(c[o + 20], c[o + 22]), oz256: s16(c[o + 21], c[o + 23]),
    };
    const oc = o + u16(o + 10), on = o + u16(o + 12);
    p.floor = u16(o + 14) ? c.subarray(o + u16(o + 14)) : null;   // floor block (floor dots)
    p.corner = (a, b) => {
      const q = oc + ((b - p.bmin) * p.na + (a - p.amin)) * 4;
      return [s16(c[q], c[q + 1]), u16(q + 2)];
    };
    p.near = [];
    for (let e = 0; e < p.nnear; e++) {
      const q = on + e * NEARLEN;
      p.near.push({ i: s8(c[q]), j: s8(c[q + 1]), side: c[q + 2], e0: [s16(c[q + 4], c[q + 5]), u16(q + 6)],
        e1: [s16(c[q + 8], c[q + 9]), u16(q + 10)] });
    }
    d.poses.push(p);
  }
  return d;
}

/**
 * Map accessor for render(): m = DMP map object of map.js (width, height, tiles, cells, outside).
 * Returns tile(x, y) -> {walls[4], flags}.
 */
export function mapAccess(m) {
  const acc = (x, y) => {
    const t = x < 0 || y < 0 || x >= m.width || y >= m.height ? m.outside : m.cells[y * m.width + x];
    return m.tiles[t];
  };
  acc.inside = (x, y) => x >= 0 && y >= 0 && x < m.width && y < m.height;   // floor dots: cells of the map only
  return acc;
}

/** Pose index for (kind, k) in DWG order. */
export function poseIndex(d, kind, k) {
  if (kind === 'turn') return k;
  if (kind === 'fwd') return d.turn + k - 1;
  return d.turn + d.steps - 1 + k - 1;
}

/**
 * WVIEW model. tile(x, y) from mapAccess; pos = {x, y, v (base direction), pose (index)}.
 * Returns bitmap (vw * vh bytes, row by row), wbuf, idb, stats (stats.blits: sprites with a visible destination byte,
 * the count of the adaptive step frames, animFrames).
 */
export function render(d, tile, pos, scene = null) {
  const p = d.poses[pos.pose];
  const nc = d.nc, vh = d.vh, vw = d.vw;
  const wbuf = new Uint16Array(nc), idb = new Uint8Array(nc);
  const bm = new Uint8Array(vw * vh);
  const st = { faces: 0, cols: 0, pix: 0, blits: 0 };
  const v = pos.v, fx = DX[v], fy = DY[v], rx = DX[(v + 1) & 3], ry = DY[(v + 1) & 3];
  const sideFace = [(v + 2) & 3, v, (v + 3) & 3, (v + 1) & 3];
  const deco = [];                                    // W2: faces with outline and/or pattern lines
  const zf = [];                                      // W4: faces of the depth pass (layer 2 and openings)
  const OP = d.styles ? d.styles.open : null;
  let cellN = 0;
  for (let j = p.bmin; j < p.bmax; j++) {
    for (let i = p.amin; i < p.amax; i++) {
      const t = tile(pos.x + i * rx + j * fx, pos.y + i * ry + j * fy);
      let cellOp = -1;                                // W4: number of the cell (> 0) if it has opening faces
      if (!(t.walls[0] | t.walls[1] | t.walls[2] | t.walls[3])) continue;
      const occ = t.flags & 4;
      if (!occ && !d.styles) continue;                // without style table only OCCLUDING faces (W1)
      for (let side = 0; side < 4; side++) {
        if (side === SIDE_NEAR && j < p.cull[0]) continue;
        if (side === SIDE_FAR && j > p.cull[1]) continue;
        if (side === SIDE_LEFT && i < p.cull[2]) continue;
        if (side === SIDE_RIGHT && i > p.cull[3]) continue;
        if (!t.walls[sideFace[side]]) continue;
        const nb = tile(pos.x + (i + NBI[side]) * rx + (j + NBJ[side]) * fx, pos.y + (i + NBI[side]) * ry + (j + NBJ[side]) * fy);
        if ((nb.flags & 4) && nb.walls[0] && nb.walls[1] && nb.walls[2] && nb.walls[3]) continue;   // inner face
        // face of an occluding cell towards a panel block (SOLID, walls, not OCCLUDING: window, grating): the panel is flat,
        // no reveal (2026-11-30, user: no edge at the panel border; it showed or not by the depth tie at the corner)
        if (occ && (nb.flags & 1) && !(nb.flags & 4) && (nb.walls[0] | nb.walls[1] | nb.walls[2] | nb.walls[3])) continue;
        const [[a0, b0], [a1, b1]] = faceCorners(i, j, side);
        let e0 = p.corner(a0, b0), e1 = p.corner(a1, b1);
        if (e0[1] === 0 && e1[1] === 0) continue;
        if (e0[1] === 0 || e1[1] === 0) {
          const n = p.near.find((q) => q.i === i && q.j === j && q.side === side);
          if (!n) continue;
          e0 = n.e0; e1 = n.e1;
        }
        if (e0[0] > e1[0]) [e0, e1] = [e1, e0];
        if (e0[0] === e1[0] || e1[0] <= 0 || e0[0] >= nc) continue;
        // plane id: $40 | b (near / far) or $80 | a (left / right), bits 0-4; tile seams (DWG byte 38 = $20): bit 5 =
        // parity of the cell along the plane (i for near / far, j for left / right), so neighbouring coplanar faces differ
        const id = (side <= SIDE_FAR ? 0x40 | (b0 & 0x1F) : 0x80 | (a0 & 0x1F)) | ((side <= SIDE_FAR ? i : j) & 1 ? d.seams : 0);
        const style = t.walls[sideFace[side]];
        const op = OP && OP[style];                   // W4: a face with an opening is occluding (depth pass)
        const zocc = occ || !!op;
        if (d.styles && (!zocc || (d.styles.pat[style] && d.styles.pat[style].length))) deco.push({ e0, e1, id, occ: zocc, style, op: !!op });
        if (!zocc) continue;
        if (op && cellOp < 0) cellOp = ++cellN;
        st.faces++;
        zpass(e0, e1, id, nc, wbuf, idb, st);
        if (zf.length < MAXZF) zf.push({ e0, e1, id, cell: op ? cellOp : 0, op });   // W4: first MAXZF faces only
      }
    }
  }
  // W4: clip columns (nearest surface = an opening face, column inside its opening) and layer 2 behind them
  const L = openings(d, zf.filter((g) => g.cell), zf, wbuf, idb);
  edges(d, wbuf, idb, bm, st);
  if (L) edges(d, L.w2, L.id2, bm, st, L);
  // W5 marks (ramp index per attribute cell, 255 = none): floor pixels (dots, abyss lines) first, sprites overwrite them
  const marks = d.color ? new Uint8Array(vw * d.color.ah).fill(255) : null;
  // W5 shade marks (2026-11-30): pattern lines of styles with shaded lines mark their cells with 7 - shade, the largest
  // (= nearest, brightest) wins; 0 = none
  const shade = d.color ? new Uint8Array(vw * d.color.ah) : null;
  if (p.floor) floorDots(d, p, tile, pos, wbuf, idb, bm, st, marks);
  if (d.pit && d.styles) pits(d, p, tile, pos, wbuf, idb, bm, st, marks);
  if (d.ladder) ladders(d, p, tile, pos, wbuf, idb, bm, st, marks);
  const spr = scene ? sprites(d, p, pos, scene) : [];
  if (!spr.length) {
    for (const f of deco) decorate(d, f, wbuf, idb, bm, st, L, shade);
  } else {                                            // W3: back to front, faces before sprites on equal keys
    const items = [...deco.map((f, n) => ({ key: (f.e0[1] + f.e1[1]) >> 1, kind: 0, n, f })),
      ...spr.map((o, n) => ({ key: o.w, kind: 1, n, o }))];
    items.sort((a, b) => a.key - b.key || a.kind - b.kind || a.n - b.n);
    for (const it of items) {
      if (it.kind === 0) decorate(d, it.f, wbuf, idb, bm, st, L, shade);
      else blit(d, it.o, wbuf, bm, st, L, marks, shade);
    }
  }
  if (shade) {                                        // the top / bottom edge rows of the surfaces count as unshaded lines
    for (let x = 0; x < nc; x++) {
      if (!idb[x]) continue;
      for (const y of [d.yt[wbuf[x] >> 7], d.yb[wbuf[x] >> 7]]) {
        if (y === NOEDGE || y >= vh) continue;
        const k = (y >> 3) * vw + (d.mode === MODE_HIRES ? x >> 3 : x >> 2);
        if (shade[k]) shade[k] = 7;
      }
    }
  }
  const attr = d.color ? colorize(d, wbuf, L, marks, shade) : null;
  return { bitmap: bm, wbuf, idb, stats: st, layer2: L, attr };
}

/**
 * Floor dots (spec "Floor dots"): cells (i, j) of the floor block's rows inside the map with floor style <> 0 and no wall;
 * variant (x + y) & 1 of the map cell; a dot (column x, row y) is drawn unless column x has a surface (idb[x] <> 0)
 * whose bottom edge row YB[wbuf[x] >> 7] is >= y (255 = below the viewport: hidden). After the edge passes.
 */
function floorDots(d, p, tile, pos, wbuf, idb, bm, st, marks = null) {
  const f = p.floor, nfj = f[0], ni = p.amax - p.amin;
  const v = pos.v, fx = DX[v], fy = DY[v], rx = DX[(v + 1) & 3], ry = DY[(v + 1) & 3];
  for (let r = 0; r < nfj; r++) {
    for (let c = 0; c < ni; c++) {
      const q = 1 + 2 * (r * ni + c);
      let o = f[q] | (f[q + 1] << 8);
      if (!o) continue;
      const i = p.amin + c, j = p.bmin + r;
      const x = pos.x + i * rx + j * fx, y = pos.y + i * ry + j * fy;
      if (tile.inside && !tile.inside(x, y)) continue;
      const t = tile(x, y);
      if (!t.floor || t.walls[0] | t.walls[1] | t.walls[2] | t.walls[3]) continue;
      if ((x + y) & 1) o += 1 + 2 * f[o];
      for (let n = 0, cnt = f[o]; n < cnt; n++) {
        const sx = f[o + 1 + 2 * n], sy = f[o + 2 + 2 * n];
        if (idb[sx] && d.yb[wbuf[sx] >> 7] >= sy) continue;
        if (d.mode === MODE_HIRES) bm[sy * d.vw + (sx >> 3)] |= 0x80 >> (sx & 7);
        else bm[sy * d.vw + (sx >> 2)] |= 0xC0 >> (2 * (sx & 3));
        floorMark(d, marks, sx, sy);
        st.pix++;
      }
    }
  }
}

/**
 * W5 floor mark (spec "Floor colours"): a floor pixel (x, y) (floor dot, abyss rim or stroke) marks its attribute cell
 * with the ramp index of the floor distance of the cell row (d.color.fmk[r], from the top row of the cell; 255: none,
 * row above the horizon): marks[k] = min(marks[k], fmk[r]).
 */
function floorMark(d, marks, x, y, ov = -1) {
  if (!marks) return;
  const r = y >> 3, v = ov >= 0 ? ov : d.color.fmk[r];
  const k = r * d.vw + (d.mode === MODE_HIRES ? x >> 3 : x >> 2);
  if (v < marks[k]) marks[k] = v;
}

/**
 * Abyss (spec "Abyss", 2026-11-30, simplified look "C"): pit = cell of the pose rectangle inside the map without walls and
 * floor style 0 (cells outside the rectangle: no pit, no walls). Hidden pit cells (all corners in front of the near
 * plane, every column of their x range has a surface nearer than the nearest corner) draw nothing. Visibility of every
 * line: fv(x, y) = not (idb[x] <> 0 and YB[wbuf[x] >> 7] >= y) (as the floor dots).
 * - Rim: per visible pit cell (row by row) and side (near, far, left, right) towards a non-pit cell whose neighbour has no
 *   walls (else its bottom edge is there): line at class c_bot between the side ends (corners, or the near table entry).
 * - Corner strokes: lattice corners of the pose where the pit boundary turns and that end a far side (cell (a - 1, b - 1)
 *   pit and (a - 1, b) not, or (a, b - 1) pit and (a, b) not) and where the camera is on the pit side of the lateral
 *   boundary line a - 0.5 (ox256 < 256 a - 128 if the pit is left of it in row b - 1, or in row b when row b - 1 has no
 *   lateral boundary; > if right): vertical line from c_bot down to cs = c_bot +
 *   floor((c_bot - c_top) s / 16) (s = DWG byte 39), W = 0 corners and corners behind a nearer surface skipped.
 */
function pits(d, p, tile, pos, wbuf, idb, bm, st, marks = null) {
  const S = d.styles, nc = d.nc;
  const cs = S.cbot + Math.floor(((S.cbot - S.ctop) * d.pit) / 16);
  const v = pos.v, fx = DX[v], fy = DY[v], rx = DX[(v + 1) & 3], ry = DY[(v + 1) & 3];
  const inRect = (i, j) => i >= p.amin && i < p.amax && j >= p.bmin && j < p.bmax;
  const cellT = (i, j) => {                           // tile of a cell of the pose rectangle inside the map, else null
    const x = pos.x + i * rx + j * fx, y = pos.y + i * ry + j * fy;
    return inRect(i, j) && tile.inside(x, y) ? tile(x, y) : null;
  };
  const walled = (t) => !!(t && (t.walls[0] | t.walls[1] | t.walls[2] | t.walls[3]));
  const pitV = (i, j) => { const t = cellT(i, j); return !!t && !t.floor && !walled(t); };
  const ends = (i, j, side) => {
    const [[a0, b0], [a1, b1]] = faceCorners(i, j, side);
    let e0 = p.corner(a0, b0), e1 = p.corner(a1, b1);
    if (e0[1] === 0 && e1[1] === 0) return null;
    if (e0[1] === 0 || e1[1] === 0) {
      const n = p.near.find((q) => q.i === i && q.j === j && q.side === side);
      if (!n) return null;
      e0 = n.e0; e1 = n.e1;
    }
    return [e0, e1];
  };
  const hidden = (i, j) => {
    const c = [p.corner(i, j), p.corner(i + 1, j), p.corner(i, j + 1), p.corner(i + 1, j + 1)];
    if (c.some((q) => !q[1])) return false;
    const x0 = Math.max(Math.min(...c.map((q) => q[0])), 0), x1 = Math.min(Math.max(...c.map((q) => q[0])), nc - 1);
    const wmax = Math.max(...c.map((q) => q[1]));
    for (let x = x0; x <= x1; x++) if (!(idb[x] && wbuf[x] > wmax)) return false;
    return true;
  };
  const fv = (x, y) => !(idb[x] && d.yb[wbuf[x] >> 7] >= y);
  const plot = d.mode === MODE_HIRES
    ? (x, y) => { bm[y * d.vw + (x >> 3)] |= 0x80 >> (x & 7); st.pix++; floorMark(d, marks, x, y); }
    : (x, y) => { bm[y * d.vw + (x >> 2)] |= 0xC0 >> (2 * (x & 3)); st.pix++; floorMark(d, marks, x, y); };
  let any = false;
  for (let j = p.bmin; j < p.bmax; j++) {
    for (let i = p.amin; i < p.amax; i++) {
      if (!pitV(i, j) || hidden(i, j)) continue;
      any = true;
      for (let side = 0; side < 4; side++) {
        if (pitV(i + NBI[side], j + NBJ[side]) || walled(cellT(i + NBI[side], j + NBJ[side]))) continue;
        const E = ends(i, j, side);
        if (E) line(d, E[0][0], rowOf(d, E[0][1], S.cbot), E[1][0], rowOf(d, E[1][1], S.cbot), fv, plot);
      }
    }
  }
  if (!any) return;
  for (let b = p.bmin; b <= p.bmax; b++) {
    for (let a = p.amin; a <= p.amax; a++) {
      const p00 = pitV(a - 1, b - 1), p10 = pitV(a, b - 1), p01 = pitV(a - 1, b), p11 = pitV(a, b);
      if (!((p00 !== p10 || p01 !== p11) && (p00 !== p01 || p10 !== p11))) continue;
      if (!((p00 && !p01) || (p10 && !p11))) continue;
      // only seen from the pit side of the lateral boundary line a - 0.5 at the corner (row b - 1 if it has one, else
      // row b): inner face of the side wall; camera x (ox256) left of the line if the pit is left, right if right
      const pitLeft = p00 !== p10 ? p00 : p01;
      const line256 = a * 256 - 128;
      if (pitLeft ? !(p.ox256 < line256) : !(p.ox256 > line256)) continue;
      const e = p.corner(a, b);
      if (!e[1]) continue;
      if (e[0] >= 0 && e[0] < nc && idb[e[0]] && wbuf[e[0]] > e[1]) continue;
      line(d, e[0], rowOf(d, e[1], S.cbot), e[0], rowOf(d, e[1], cs), fv, plot);
    }
  }
}

/**
 * Ladders (spec "Ladders", 2026-11-30): cells of the pose rectangle inside the map without walls whose floor style is
 * L.fs (ladder down; L.fs <> 0) or else whose ceiling style is L.cs (ladder up; L.cs <> 0), in face-loop order (j, i),
 * at most MAXLAD. Points in the camera frame as the sprites (1/256 cell, exact products): dx = 256 i - ox256,
 * dz = 256 j - oz256; centre X = (dx c - dz s) >> 14, Z = (dx s + dz c) >> 14; hatch corner (sa, sb) = (-1, -1), (1, -1),
 * (1, 1), (-1, 1): dx + sa h, dz + sb h (h = hatch half side, 1/256 cell), the products expanded (A + sa h c ...). A ladder
 * with a point Z < near256 is not drawn. W = min(65535, floor(K 256 / Z)), column sx(X, Z) = NC/2 + floor(X fx64 / (64 Z))
 * (as the sprites; a ladder with floor(|X| fx64 / (64 Z)) >= 7936 at a corner or rail is not drawn either). Hatch: closed square through the 4 corners at class c_bot (down) / c_top (up); visibility down fv
 * (as the floor dots), up cv = not (idb[x] and (YT[class] = 255 or YT[class] <= y)). Ladder (billboard at the centre):
 * rails at sx(X -+ hw, Z) from rowOf(W, c_bot) to rowOf(W, c(rise)) (down) / rowOf(W, c_top) (up), rungs (down: those
 * below rise) as lines between the rails; visibility not (idb[x] and wbuf[x] > W). W5: every pixel marks with the ramp
 * index of the centre W.
 */
function ladders(d, p, tile, pos, wbuf, idb, bm, st, marks = null) {
  const L = d.ladder, S = d.styles;
  if (!L.fs && !L.cs) return;
  const v = pos.v, fx = DX[v], fy = DY[v], rx = DX[(v + 1) & 3], ry = DY[(v + 1) & 3];
  const list = [];
  for (let j = p.bmin; j < p.bmax && list.length < MAXLAD; j++) {
    for (let i = p.amin; i < p.amax && list.length < MAXLAD; i++) {
      const x = pos.x + i * rx + j * fx, y = pos.y + i * ry + j * fy;
      if (!tile.inside(x, y)) continue;
      const t = tile(x, y);
      if (t.walls[0] | t.walls[1] | t.walls[2] | t.walls[3]) continue;
      if (L.fs && t.floor === L.fs) list.push([i, j, 0]);
      else if (L.cs && t.ceiling === L.cs) list.push([i, j, 1]);
    }
  }
  const nc = d.nc, c14 = p.c14, s14 = p.s14, h = L.h;
  const W = (Z) => Math.min(65535, Math.floor((d.k * 256) / Z));
  const sx = (X, Z) => {                              // null: |quotient| >= 7936 (the lib's sprite limit; never in a pose rectangle)
    if (Math.floor((Math.abs(X) * d.fx64) / (Z * 64)) >= 7936) return null;
    return (nc >> 1) + Math.floor((X * d.fx64) / (Z * 64));
  };
  const fv = (x, y) => !(idb[x] && d.yb[wbuf[x] >> 7] >= y);
  const cv = (x, y) => !(idb[x] && (d.yt[wbuf[x] >> 7] === NOEDGE || d.yt[wbuf[x] >> 7] <= y));
  for (const [i, j, up] of list) {
    const dx = 256 * i - p.ox256, dz = 256 * j - p.oz256;
    const A = dx * c14, B = dz * s14, C = dx * s14, D = dz * c14, hc = h * c14, hs = h * s14;
    const pts = [[(A - B) >> 14, (C + D) >> 14]];
    for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) pts.push([(A + sa * hc - B - sb * hs) >> 14, (C + sa * hs + D + sb * hc) >> 14]);
    if (pts.some((q) => q[1] < d.near256)) continue;
    const Wc = W(pts[0][1]);
    const ov = marks ? colorIndex(d.color, Wc) : -1;
    const plot = d.mode === MODE_HIRES
      ? (x, y) => { bm[y * d.vw + (x >> 3)] |= 0x80 >> (x & 7); st.pix++; floorMark(d, marks, x, y, ov); }
      : (x, y) => { bm[y * d.vw + (x >> 2)] |= 0xC0 >> (2 * (x & 3)); st.pix++; floorMark(d, marks, x, y, ov); };
    const ch = up ? S.ctop : S.cbot;
    const cr = pts.slice(1).map(([X, Z]) => [sx(X, Z), rowOf(d, W(Z), ch)]);
    const [Xc, Zc] = pts[0];
    const xl = sx(Xc - L.hw, Zc), xr = sx(Xc + L.hw, Zc);
    if (cr.some((q) => q[0] === null) || xl === null || xr === null) continue;
    for (let k = 0; k < 4; k++) line(d, cr[k][0], cr[k][1], cr[(k + 1) & 3][0], cr[(k + 1) & 3][1], up ? cv : fv, plot);
    const lv = (x) => !(idb[x] && wbuf[x] > Wc);
    const y0 = rowOf(d, Wc, S.cbot), y1 = rowOf(d, Wc, up ? S.ctop : L.crise);
    line(d, xl, y0, xl, y1, lv, plot);
    line(d, xr, y0, xr, y1, lv, plot);
    const n = up ? L.rungs.length : L.ndown;
    for (let k = 0; k < n; k++) { const y = rowOf(d, Wc, L.rungs[k]); line(d, xl, y, xr, y, lv, plot); }
  }
}

/** Row of the screen-space line (xa, ya) - (xb, yb) at column x (DDA formula of line(), x-major form for any slope). */
const ddaY = (xa, ya, xb, yb, x) => {
  const n = xb - xa;
  return n ? ya + Math.floor((2 * (x - xa) * (yb - ya) + n) / (2 * n)) : ya;
};

/**
 * W4 (spec "Openings (W4)"). Per opening face f (face order): columns xa = xAt(u0) < x < xb = xAt(u1) (flatGeo; inside the
 * viewport; xa and xb carry the outline, since 2026-11-29) whose nearest surface is f (idb[x] = id of f; faces with the same id do not overlap) are clip columns with the
 * rows yt < y < yb strictly between the top line c(v1) and the bottom line c(v0) of the opening (screen-space lines
 * between the rows at xa and xb, as the pattern lines). Layer 2 of a clip column: the nearest surface among all faces
 * of the depth pass except the opening faces of the same cell (they are see-through there, the hole through a window or
 * arch block), same DDA and tie rule as the depth pass. Null without clip columns.
 */
function openings(d, opf, zf, wbuf, idb) {
  if (!opf.length) return null;
  const nc = d.nc;
  const cell = new Uint8Array(nc), yt = new Int16Array(nc), yb = new Int16Array(nc);
  let any = false;
  for (const f of opf) {
    const G = flatGeo(d, f.e0, f.e1);                 // flat (2026-11-30)
    const xa = G.xAt(f.op.u0), xb = G.xAt(f.op.u1);
    const ta = G.rAt(f.op.u0, f.op.ct), tb = G.rAt(f.op.u1, f.op.ct);
    const ba = G.rAt(f.op.u0, f.op.cb), bb = G.rAt(f.op.u1, f.op.cb);
    // the frame columns xa and xb belong to the face (its outline; 2026-11-29): clip columns only strictly between them
    for (let x = Math.max(xa + 1, 0); x <= Math.min(xb - 1, nc - 1); x++) {
      if (idb[x] !== f.id) continue;
      cell[x] = f.cell; yt[x] = ddaY(xa, ta, xb, tb, x); yb[x] = ddaY(xa, ba, xb, bb, x);
      any = true;
    }
  }
  if (!any) return null;
  const w2 = new Uint16Array(nc), id2 = new Uint8Array(nc);
  for (const g of zf) {
    const [sx0, w0] = g.e0, [sx1, w1] = g.e1;
    const dw = Math.trunc(((w1 - w0) * 256) / (sx1 - sx0));
    const x0 = Math.max(sx0, 0), x1 = Math.min(sx1, nc);
    let acc = w0 * 256 + (x0 - sx0) * dw;
    for (let x = x0; x < x1; x++, acc += dw) {
      if (!cell[x] || cell[x] === g.cell) continue;
      const w = acc >> 8;
      if (w > w2[x]) { w2[x] = w; id2[x] = g.id; }
    }
  }
  return { cell, yt, yb, w2, id2, in: (x, y) => cell[x] !== 0 && y > yt[x] && y < yb[x] };
}

function zpass(e0, e1, id, nc, wbuf, idb, st) {
  const [sx0, w0] = e0, [sx1, w1] = e1;
  const dw = Math.trunc(((w1 - w0) * 256) / (sx1 - sx0));
  const x0 = Math.max(sx0, 0), x1 = Math.min(sx1, nc);
  let acc = w0 * 256 + (x0 - sx0) * dw;
  for (let x = x0; x < x1; x++) {
    const w = acc >> 8;
    if (w > wbuf[x]) { wbuf[x] = w; idb[x] = id; }
    acc += dw;
  }
  st.cols += x1 - x0;
}

/** Edge pass over (wbuf, idb). W4 layer 2 (L given): only clip columns, pairs only of two clip columns, pixels only
 *  inside the opening rows of their column. */
function edges(d, wbuf, idb, bm, st, L = null) {
  const nc = d.nc, vh = d.vh, vw = d.vw, yt = d.yt, yb = d.yb;
  const plot0 = d.mode === MODE_HIRES
    ? (x, y) => { bm[y * vw + (x >> 3)] |= 0x80 >> (x & 7); st.pix++; }
    : (x, y) => { bm[y * vw + (x >> 2)] |= 0xC0 >> (2 * (x & 3)); st.pix++; };
  const plot = L ? (x, y) => { if (L.in(x, y)) plot0(x, y); } : plot0;
  const T = (x) => yt[wbuf[x] >> 7], B = (x) => yb[wbuf[x] >> 7];
  const span = (x, a, b) => {                       // rows strictly between a and b
    const lo = Math.min(a, b), hi = Math.max(a, b);
    for (let y = Math.max(lo + 1, 0); y < Math.min(hi, vh); y++) plot(x, y);
  };
  for (let x = 0; x < nc; x++) {
    if (L && !L.cell[x]) continue;
    const id = idb[x];
    let t = 0, b = 0;
    if (id) {
      t = T(x); b = B(x);
      if (t !== NOEDGE) plot(x, t);
      if (b !== NOEDGE) plot(x, b);
    }
    if (x + 1 >= nc || (L && !L.cell[x + 1])) continue;
    const id2 = idb[x + 1];
    if (id && id === id2) {
      const t2 = T(x + 1), b2 = B(x + 1);
      span(x, t === NOEDGE ? -1 : t, t2 === NOEDGE ? -1 : t2);
      span(x, b === NOEDGE ? vh : b, b2 === NOEDGE ? vh : b2);
    } else if (id || id2) {
      const xe = wbuf[x] >= wbuf[x + 1] ? x : x + 1;
      const te = T(xe), be = B(xe);
      const y0 = te === NOEDGE ? 0 : te, y1 = be === NOEDGE ? vh - 1 : be;
      for (let y = y0; y <= y1; y++) plot(xe, y);
      // thick edges (DWG byte 35; layer 2 too, clipped to the opening): near surface (W high byte >= thick), second
      // column inside the nearer surface
      const xs = xe === x ? x - 1 : x + 2;
      if (d.thick && (wbuf[xe] >> 8) >= d.thick && xs >= 0 && xs < nc) for (let y = y0; y <= y1; y++) plot(xs, y);
    }
  }
}

/**
 * Transfer model: per row the write range = union of the nonzero range of the new frame and the range that was
 * nonzero on this page (prev[r] = [lo, hi) or null); runs of >= 3 equal bytes as fill (R31 + R30), the rest literal.
 * R18/R19 per row: R19 only if the high byte of the VRAM address (base + offset) stays (base = page + origin).
 * Returns {acc (VDC accesses with ready wait), rows, ext (new ranges for this page)}.
 */
export function encodeVdc(bm, vw, vh, stride, prev = null, base = 0) {
  let acc = 0, rows = 0, lastEnd = -1;
  const ext = [];
  for (let r = 0; r < vh; r++) {
    const row = bm.subarray(r * vw, (r + 1) * vw);
    let lo = 0, hi = vw;
    while (lo < vw && !row[lo]) lo++;
    while (hi > lo && !row[hi - 1]) hi--;
    ext.push(lo < hi ? [lo, hi] : null);
    let a = lo < hi ? lo : vw, b = lo < hi ? hi : 0;   // empty new row: only the previous extent
    const pv = prev ? prev[r] : [0, vw];
    if (pv) { a = Math.min(a, pv[0]); b = Math.max(b, pv[1]); }
    if (a >= b) continue;
    rows++;
    const start = r * stride + a;
    if (start !== lastEnd) acc += lastEnd >= 0 && ((base + start) >> 8) === ((base + lastEnd) >> 8) ? 1 : 2;   // R19 only if R18 (high byte) stays
    lastEnd = r * stride + b;
    let x = a;
    while (x < b) {
      let n = 1;
      while (x + n < b && row[x + n] === row[x] && n < 256) n++;
      if (n >= 3) { acc += 2; x += n; } else { acc += 1; x += 1; }
    }
  }
  return { acc, rows, ext };
}

/**
 * Animation frames of a move (docs/specs/W1-wireframe.md 6). act = MOVE action 0-6, old/neu = {x, y, v} before and
 * after the move, k = 1 .. frames(act) - 1. Returns {x, y, v, pose} for render().
 */
export function animFrames(d, act, nspr = 0, fast = 0) {
  if (act <= 3) return d.steps - 1 - (adaptive(d, nspr) ? 1 : 0);
  const n = act <= 5 ? d.turn - 1 : 2 * d.turn - 1;
  return fast && d.turn >= 3 ? n >> 1 : n;            // fast turn (keys waiting at MOVE, NDX $D0 <> 0; T >= 3): every second frame
}

/** Adaptive step frames: nspr = stats.blits of the last final view (VIEW k = 0) >= adapt_sprites (DWG byte 15, 0 = off). */
export const adaptive = (d, nspr) => d.adapt > 0 && nspr >= d.adapt;

/** nspr as for animFrames: a reduced step (S - 2 frames) skips the first intermediate pose (k -> k + 1). */
export function animPose(d, act, old, neu, k, nspr = 0, fast = 0) {
  const T = d.turn, S = d.steps;
  if (act <= 3 && adaptive(d, nspr)) k++;
  if (act >= 4 && fast && T >= 3) k *= 2;             // fast turn: frame k = turn pose 2k
  switch (act) {
    case 0: return { x: old.x, y: old.y, v: old.v, pose: poseIndex(d, 'fwd', k) };
    case 1: return { x: neu.x, y: neu.y, v: old.v, pose: poseIndex(d, 'fwd', S - k) };
    case 2: return { x: neu.x, y: neu.y, v: old.v, pose: poseIndex(d, 'strafe', S - k) };
    case 3: return { x: old.x, y: old.y, v: old.v, pose: poseIndex(d, 'strafe', k) };
    case 4: return { x: old.x, y: old.y, v: neu.v, pose: T - k };
    case 5: return { x: old.x, y: old.y, v: old.v, pose: k };
    default:
      return k < T ? { x: old.x, y: old.y, v: old.v, pose: k } : { x: old.x, y: old.y, v: (old.v + 1) & 3, pose: k - T };
  }
}

// ------------------------------------------------------------------ W2: outlines of non-occluding faces, pattern lines

/** W at column x of the face (same formula as the depth pass, also outside the screen). */
export function faceW(e0, e1, x) {
  const dw = Math.trunc(((e1[1] - e0[1]) * 256) / (e1[0] - e0[0]));
  return (e0[1] * 256 + (x - e0[0]) * dw) >> 8;
}

/** Row of height class c (y = horizon + G (eye - v) W, c = G (eye - v) * 2^20) at W. */
export function rowOf(d, w, c) { return (d.hz256 + Math.floor((w * c) / 4096)) >> 8; }


/**
 * Line (x0, y0) - (x1, y1): iterate over the longer axis (x if |dx| >= |dy|), the other coordinate
 * f(t) = a + floor((2 (t - t0) (b - a) + n) / (2 n)) (n = length); only pixels inside the viewport whose column
 * passes vis(x).
 */
export function line(d, x0, y0, x1, y1, vis, plot) {
  const nc = d.nc, vh = d.vh;
  if (Math.abs(x1 - x0) >= Math.abs(y1 - y0)) {
    if (x0 > x1) [x0, y0, x1, y1] = [x1, y1, x0, y0];
    const n = x1 - x0;
    for (let x = Math.max(x0, 0); x <= Math.min(x1, nc - 1); x++) {
      const y = n ? y0 + Math.floor((2 * (x - x0) * (y1 - y0) + n) / (2 * n)) : y0;
      if (y >= 0 && y < vh && vis(x, y)) plot(x, y);
    }
  } else {
    if (y0 > y1) [x0, y0, x1, y1] = [x1, y1, x0, y0];
    const n = y1 - y0;
    for (let y = Math.max(y0, 0); y <= Math.min(y1, vh - 1); y++) {
      const x = x0 + Math.floor((2 * (y - y0) * (x1 - x0) + n) / (2 * n));
      if (x >= 0 && x < nc && vis(x, y)) plot(x, y);
    }
  }
}

/**
 * Flat face geometry (since 2026-11-30, user decision: no perspective inside a face): corner rows R(c) = rowOf at W0
 * (column sx0) and W1 (column sx1 - 1); a point t (u = 0 ... 255; t = 256: the right end) lies at x = sx0 + floor(n t / 256)
 * (n = sx1 - sx0; t = 256: sx1 - 1), W = W0 + floor((W1 - W0) t / 256), row R0(c) + floor((R1(c) - R0(c)) t / 256).
 * Used by the pattern lines and outlines (decorate) and the opening columns / rows (openings).
 */
export function flatGeo(d, e0, e1) {
  const x0 = e0[0], xr = e1[0] - 1, n = e1[0] - e0[0], W0 = e0[1], W1 = e1[1];
  return {
    xAt: (t) => (t >= 256 ? xr : x0 + Math.floor((n * t) / 256)),
    wAt: (t) => (t >= 256 ? W1 : W0 + Math.floor(((W1 - W0) * t) / 256)),
    rAt: (t, c) => {
      const r0 = rowOf(d, W0, c), r1 = rowOf(d, W1, c);
      return t >= 256 ? r1 : r0 + Math.floor(((r1 - r0) * t) / 256);
    },
  };
}

/**
 * W2 lines of a face, flat (flatGeo). Vertical lines at t: visible where (occluding: idb[x] = id; else W(t) >= wbuf[x])
 * or (W4) inside the opening rows with (occluding without opening: id2[x] = id; else W(t) >= w2[x]). Horizontal lines:
 * line() between their end points with the per-column faceW visibility. Non-occluding faces: outline top, bottom, left,
 * right first, then the pattern lines.
 */
function decorate(d, f, wbuf, idb, bm, st, L = null, shade = null) {
  const { e0, e1 } = f;
  let sh = 0;                                         // shade of the current pattern line (W5)
  const hi = d.mode === MODE_HIRES;
  const plot = (x, y) => {
    if (hi) bm[y * d.vw + (x >> 3)] |= 0x80 >> (x & 7);
    else bm[y * d.vw + (x >> 2)] |= 0xC0 >> (2 * (x & 3));
    st.pix++;
    if (sh && shade) { const k = (y >> 3) * d.vw + (hi ? x >> 3 : x >> 2); if (sh > shade[k]) shade[k] = sh; }   // nearest wins
  };
  const visOf = (wx) => {
    const vis1 = f.occ ? (x) => idb[x] === f.id : (x) => wx(x) >= wbuf[x];
    // W4: behind an opening only inside its rows: layer 2 by id (occluding), W >= w2 (opening and non-occluding faces)
    const vis2 = !L ? null : (f.occ && !f.op ? (x) => L.id2[x] === f.id : (x) => wx(x) >= L.w2[x]);
    return L ? (x, y) => vis1(x) || (L.in(x, y) && vis2(x)) : (x) => vis1(x);
  };
  const vis = visOf((x) => faceW(e0, e1, x));
  const S = d.styles, G = flatGeo(d, e0, e1);
  const fv = (t, ca, cb) => {
    const x = G.xAt(t), w = G.wAt(t);
    line(d, x, G.rAt(t, ca), x, G.rAt(t, cb), visOf(() => w), plot);
  };
  const fh = (t0, t1, c, c1 = c) => line(d, G.xAt(t0), G.rAt(t0, c), G.xAt(t1), G.rAt(t1, c1), vis, plot);
  if (!f.occ) {                                       // outline: top, bottom, left, right
    fh(0, 256, S.ctop);
    fh(0, 256, S.cbot);
    fv(0, S.ctop, S.cbot);
    fv(256, S.ctop, S.cbot);
  }
  for (const l of S.pat[f.style] || []) {
    sh = l.sh;
    if (l.t === 'v') fv(l.u, l.ca, l.cb);
    else if (l.t === 'd') fh(l.u0, l.u1, l.c, l.c1);  // slanted: class c at u0, c1 at u1
    else fh(l.u0, l.u1, l.c);
  }
}

// ------------------------------------------------------------------ W3: monochrome sprites (SW v1)

export const SUBOFS = [[-64, 64], [64, 64], [0, 0], [-64, -64], [64, -64]];   // drawing position p -> (x, z) in 1/256 cell
const SUBPOS_VIEW = [[0, 1, 3, 4, 2], [3, 0, 4, 1, 2], [4, 3, 1, 0, 2], [1, 4, 0, 3, 2]];   // map.js (2.6)

/** Parse an SW v1 sprite set (content without load address). */
export function parseSw(c) {
  if (c[0] !== 0x53 || c[1] !== 0x57 || c[2] !== 2) throw new WireError('SW: magic/version (v2)');
  const u16 = (o) => c[o] | (c[o + 1] << 8);
  const sw = { mode: c[3], na: c[4], np: c[5], ns: c[6], ni: c[7], amap: [c[8], c[9], c[10], c[11]], thr: [], img: [] };
  for (let s = 0; s < sw.ns; s++) sw.thr.push(u16(16 + 2 * s));
  const oi = u16(12), od = u16(14);
  sw.index = c.subarray(oi, oi + sw.np * sw.na * sw.ns);
  for (let n = 0; n < sw.ni; n++) {
    const q = od + 6 * n;
    const im = { w: c[q], h: c[q + 1], fx: c[q + 2], fy: c[q + 3], off: u16(q + 4) };
    im.data = c.subarray(im.off, im.off + im.w * im.h * 2);
    sw.img.push(im);
  }
  return sw;
}

/**
 * Objects and items of the scene in view: scene = {objs: [{cell, set, dir, phase, flags}], content(x, y) -> byte,
 * itemSet[64] (set + 1, 0 = none), itemPhase, sets[8] (parsed SW or null), mapW}. Order: object list, then items in
 * cell order (j, i ascending like the face loop). Returns [{w, sx, y, img}] with the image to draw.
 */
function sprites(d, p, pos, scene) {
  const out = [];
  const v = pos.v, fx = DX[v], fy = DY[v], rx = DX[(v + 1) & 3], ry = DY[(v + 1) & 3];
  const rel = new globalThis.Map();                   // map cell index -> (i, j)
  for (let j = p.bmin; j < p.bmax; j++) {
    for (let i = p.amin; i < p.amax; i++) {
      const x = pos.x + i * rx + j * fx, y = pos.y + i * ry + j * fy;
      if (x < 0 || y < 0 || x >= scene.mapW || y >= scene.mapH) continue;
      rel.set(y * scene.mapW + x, [i, j, x, y]);
    }
  }
  const one = (i, j, set, dir, phase, q) => {
    const sw = scene.sets[set];
    if (!sw) return;
    const [ox, oz] = SUBOFS[SUBPOS_VIEW[v][q]];
    const dx = i * 256 + ox - p.ox256, dz = j * 256 + oz - p.oz256;
    const X = (dx * p.c14 - dz * p.s14) >> 14, Z = (dx * p.s14 + dz * p.c14) >> 14;
    if (Z < d.near256) return;
    const w = Math.min(65535, Math.floor(d.k * 256 / Z));
    let s = 0;
    while (s < sw.ns && w < sw.thr[s]) s++;
    if (s >= sw.ns) return;
    const a = dir === 0xFF ? 0 : (2 + v - dir) & 3;
    const ii = sw.index[((phase % sw.np) * sw.na + sw.amap[a]) * sw.ns + s];
    if (ii === 0xFE) return;
    const im = sw.img[ii];
    const sx = (d.nc >> 1) + Math.floor((X * d.fx64) / (Z * 64));
    const y = rowOf(d, w, d.cfloor);
    out.push({ w, x0: sx - im.fx, y0: y - im.fy, img: im });
  };
  for (const o of scene.objs || []) {
    if (o.flags & 0x40) continue;
    const r = rel.get(o.cell);
    if (!r) continue;
    one(r[0], r[1], o.set, o.dir, o.phase, o.flags & 7);
  }
  if (scene.content && scene.itemSet) {
    for (const [, [i, j, x, y]] of rel) {
      const it = scene.content(x, y) & 0x3F;
      if (it && scene.itemSet[it]) one(i, j, scene.itemSet[it] - 1, 0xFF, scene.itemPhase || 0, 4);
    }
  }
  return out;
}

/**
 * Adaptive step frames (docs/specs/W1-wireframe.md "Adaptive step frames"): does the blit of sprite o reach its line loop?
 * True if one of its destination bytes inside [0, VW) has a visible column (W >= wbuf[x], or W4 clip column with
 * W >= w2[x]); rows and image mask bits are not looked at. Bytes: B0 = x0 >> 3 / x0 >> 2 (floor); hires w + 1 bytes,
 * double w bytes (+ 1 if x0 & 3).
 */
function blitVisible(d, o, wbuf, L) {
  const hi = d.mode === MODE_HIRES, ppb = hi ? 8 : 4;
  const b0 = Math.floor(o.x0 / ppb), n = o.img.w + (hi || (o.x0 & 3) ? 1 : 0);
  for (let b = Math.max(b0, 0); b < Math.min(b0 + n, d.vw); b++) {
    for (let x = b * ppb; x < (b + 1) * ppb; x++) {
      if (o.w >= wbuf[x] || (L && L.cell[x] && o.w >= L.w2[x])) return true;
    }
  }
  return false;
}

/** Draw one sprite: per image pixel with mask bit 1, inside the viewport, column with o.w >= wbuf[x]: set to data.
 *  W5 (marks given): every written pixel marks its attribute cell with the sprite's ramp index (the smaller one wins). */
function blit(d, o, wbuf, bm, st, L = null, marks = null, shade = null) {
  const im = o.img;
  const ppb = d.mode === MODE_HIRES ? 8 : 4;
  if (blitVisible(d, o, wbuf, L)) st.blits++;
  const si = marks ? colorIndex(d.color, o.w) : 0;
  for (let v = 0; v < im.h; v++) {
    const y = o.y0 + v;
    if (y < 0 || y >= d.vh) continue;
    for (let u = 0; u < im.w * ppb; u++) {
      const x = o.x0 + u;
      if (x < 0 || x >= d.nc) continue;
      if (o.w < wbuf[x] && !(L && L.in(x, y) && o.w >= L.w2[x])) continue;   // W4: behind an opening: its rows
      const q = v * im.w * 2 + Math.floor(u / ppb);          // SW v2: per line w mask bytes, then w data bytes
      const bit = d.mode === MODE_HIRES ? 0x80 >> (u & 7) : 0x80 >> (2 * (u & 3));
      if (!(im.data[q] & bit)) continue;
      const on = im.data[q + im.w] & bit;
      if (d.mode === MODE_HIRES) {
        const b = y * d.vw + (x >> 3), m = 0x80 >> (x & 7);
        bm[b] = on ? bm[b] | m : bm[b] & ~m;
      } else {
        const b = y * d.vw + (x >> 2), m = 0xC0 >> (2 * (x & 3));
        bm[b] = on ? bm[b] | m : bm[b] & ~m;
      }
      if (marks) {
        const k = (y >> 3) * d.vw + (d.mode === MODE_HIRES ? x >> 3 : x >> 2);
        marks[k] = si;                                // painter order: the last sprite wins (also over floor marks)
        if (shade) shade[k] = 0;                      // and over the shade marks of lines drawn before
      }
      st.pix++;
    }
  }
}
