#!/usr/bin/env node
// Usage: node wire/proto/vmc/equalrows.mjs   (demo-vector view and map)
// Rows equal to the row above (whole view row) in demo-vector views: transfer accesses now (encodeVdc, full frame)
// vs. such rows as one VDC block copy each (R18/R19 dest as now, R32/R33 source, R30 count: est. 4 accesses + mode
// switches) and vs. one copy per run of equal rows.
const R = new URL('../../../', import.meta.url).pathname;   // repository root
const W = await import(R + 'tools/js/core/wire.js');
const M = await import(R + 'tools/js/core/map.js');
const fs = await import('node:fs');
const d = W.parseDwg(W.bakeDwg(W.parseWire(fs.readFileSync(R + 'demo-vector/view.toml', 'utf8'))).content);
const m = M.loadsToml(fs.readFileSync(R + 'demo-vector/map.toml', 'utf8'), 'm');
const t = W.mapAccess(m);
const rowAcc = (row, vw) => {                          // accesses of one row as encodeVdc (range lo..hi, runs >= 3: 2)
  let lo = 0, hi = vw; while (lo < vw && !row[lo]) lo++; while (hi > lo && !row[hi - 1]) hi--;
  if (lo >= hi) return 0;
  let acc = 2, x = lo;
  while (x < hi) { let n = 1; while (x + n < hi && row[x + n] === row[x]) n++; if (n >= 3) { acc += 2; x += n; } else { acc++; x++; } }
  return acc;
};
let N = 0, A = 0, Aper = 0, Arun = 0, eqRows = 0, totRows = 0;
const per = [];
for (let y = 0; y < m.height; y++) for (let x = 0; x < m.width; x++) {
  if (m.tiles[m.cells[y * m.width + x]].flags & 1) continue;
  for (let v = 0; v < 4; v++) for (let pose = 0; pose < d.npose; pose++) {
    const bm = W.render(d, t, { x, y, v, pose }).bitmap;
    let a = 0, ap = 0, ar = 0, inRun = false, eq = 0;
    for (let r = 0; r < d.vh; r++) {
      const row = bm.subarray(r * d.vw, (r + 1) * d.vw), ra = rowAcc(row, d.vw);
      a += ra;
      const same = r > 0 && ra > 0 && row.every((b, i) => b === bm[(r - 1) * d.vw + i]);
      if (same) { eq++; ap += Math.min(ra, 4); ar += inRun ? 0 : Math.min(ra, 5); inRun = true; }
      else { ap += ra; ar += ra; inRun = false; }
      if (ra) totRows++;
    }
    eqRows += eq; N++; A += a; Aper += ap; Arun += ar;
    per.push([a - ap, x, y, v, pose, eq]);
  }
}
per.sort((p, q) => q[0] - p[0]);
console.log(`${N} views (all walkable cells x 4 directions x ${d.npose} poses): rows equal to the row above ${(100 * eqRows / totRows).toFixed(1)} % of the non-empty rows`);
console.log(`transfer accesses per view: now ${(A / N).toFixed(0)}, equal rows as a copy each ${(Aper / N).toFixed(0)} (${(100 * (A - Aper) / A).toFixed(1)} % less), one copy per run ${(Arun / N).toFixed(0)} (${(100 * (A - Arun) / A).toFixed(1)} % less)`);
console.log('largest savings (per-row copies):', per.slice(0, 5).map(([s, x, y, v, p, e]) => `${x},${y} ${'NESW'[v]} pose ${p}: -${s} (${e} rows)`).join('; '));
