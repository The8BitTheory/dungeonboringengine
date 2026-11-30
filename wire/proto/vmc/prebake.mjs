#!/usr/bin/env node
// Usage: node wire/proto/vmc/prebake.mjs   (demo-vector view and map)
// Pre-bake estimate: frontal faces of pattern styles as VRAM rows + VCL runs; how often they occur fully visible.
const R = new URL('../../../', import.meta.url).pathname;   // repository root
const W = await import(R + 'tools/js/core/wire.js');
const M = await import(R + 'tools/js/core/map.js');
const fs = await import('node:fs');
const cfg = W.parseWire(fs.readFileSync(R + 'demo-vector/view.toml', 'utf8'));
const d = W.parseDwg(W.bakeDwg(cfg).content);
const nostyle = (s) => ({ ...d, color: null, styles: { ...d.styles, pat: d.styles.pat.map((p, i) => (i === s ? [] : p)) } });
const dc = { ...d, color: null };
const STY = [2, 3, 4, 5, 6], NAMES = { 2: 'grating', 3: 'window', 4: 'arch', 5: 'stairs down', 6: 'stairs up' };
const POSES = [0, d.turn, d.turn + 1, d.turn + d.steps - 1, d.turn + d.steps];   // standing, forward k1/k2, strafe k1/k2
const wallT = { walls: [1, 1, 1, 1], floor: 0, ceiling: 0, flags: 0x17 };
const floorT = { walls: [0, 0, 0, 0], floor: 1, ceiling: 1, flags: 0 };
// 1. variants: one wall cell (i, j) with style s in an empty hall (its near face fully visible), pose p
const res = {};
for (const s of STY) {
  const rows = new Set(); let nvar = 0, bytes = 0, cmds = 0, rowsTot = 0;
  for (const pose of POSES) {
    const p = d.poses[pose];
    for (let j = Math.max(1, p.bmin); j < p.bmax; j++) for (let i = p.amin; i < p.amax; i++) {
      const c0 = p.corner(i, j), c1 = p.corner(i + 1, j);     // near face corners (a, b) = (i, j), (i + 1, j)
      if (!c0[1] || !c1[1] || c0[0] < 0 || c1[0] > d.nc) continue;   // behind the near plane or not fully on screen
      const T = { walls: [s, s, s, s], floor: 0, ceiling: 0, flags: [2, 3].includes(s) ? 0x01 : 0x17 };
      const tile = (x, y) => (x === 50 + i && y === 50 - j ? T : floorT);   // view north from (50, 50)
      tile.inside = () => true;
      const pos = { x: 50, y: 50, v: 0, pose };
      const a = W.render(dc, tile, pos).bitmap, b = W.render(nostyle(s), tile, pos).bitmap;
      let r0 = 999, r1 = -1, x0 = 999, x1 = -1;
      for (let r = 0; r < d.vh; r++) for (let c = 0; c < d.vw; c++) if (a[r * d.vw + c] !== b[r * d.vw + c]) { r0 = Math.min(r0, r); r1 = Math.max(r1, r); x0 = Math.min(x0, c); x1 = Math.max(x1, c); }
      if (r1 < 0) continue;
      nvar++;
      let prev = null;
      for (let r = r0; r <= r1; r++) {
        const k = Array.from(a.subarray(r * d.vw + x0, r * d.vw + x1 + 1)).join(',');
        if (k !== prev) { cmds++; if (!rows.has(k)) { rows.add(k); bytes += x1 - x0 + 1; } }
        prev = k; rowsTot++;
      }
    }
  }
  res[s] = { nvar, bytes, cmds, rowsTot };
  console.log(`${NAMES[s].padEnd(12)} variants ${String(nvar).padStart(3)}, VRAM (distinct rows) ${String(bytes).padStart(5)} bytes, VCL commands ${(cmds / nvar).toFixed(1)} per face, rows copied ${(rowsTot / nvar).toFixed(0)} per face`);
}
console.log(`total VRAM ${Object.values(res).reduce((q, r) => q + r.bytes, 0)} bytes`);
// 2. frequency: demo-vector map, every walkable cell x 4 directions x all poses: frontal pattern faces fully visible
const m = M.loadsToml(fs.readFileSync(R + 'demo-vector/map.toml', 'utf8'), 'm');
const tile = W.mapAccess(m);
const DX = [0, 1, 0, -1], DY = [-1, 0, 1, 0];
let views = 0, withFace = 0; const per = {}; STY.forEach((s) => { per[s] = 0; });
for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
  if (m.tiles[m.cells[y * m.width + x]].flags & 1) continue;
  for (let v = 0; v < 4; v++) for (let pose = 0; pose < d.npose; pose++) {
    views++;
    if (!POSES.includes(pose)) continue;
    const r = W.render(dc, tile, { x, y, v, pose }), p = d.poses[pose];
    const fx = DX[v], fy = DY[v], rx = DX[(v + 1) & 3], ry = DY[(v + 1) & 3];
    let any = false;
    for (let j = Math.max(1, p.bmin); j < p.bmax; j++) for (let i = p.amin; i < p.amax; i++) {
      const t = tile(x + i * rx + j * fx, y + i * ry + j * fy);
      const s = t.walls[(v + 2) & 3];
      if (!STY.includes(s)) continue;
      const c0 = p.corner(i, j), c1 = p.corner(i + 1, j);
      if (!c0[1] || !c1[1] || c0[0] < 0 || c1[0] > d.nc) continue;
      const id = 0x40 | (j & 0x1F);
      let vis = true;
      for (let c = c0[0]; c < c1[0] && vis; c++) if ((r.idb[c] & 0xDF) !== id) vis = false;
      if (vis) { per[s]++; any = true; }
    }
    if (any) withFace++;
  }
}
console.log(`demo-vector map: ${views} views (all poses); ${withFace} (${(100 * withFace / views).toFixed(1)} %) with a fully visible frontal pattern face; faces by style: ${STY.map((s) => `${NAMES[s]} ${per[s]}`).join(', ')}`);
