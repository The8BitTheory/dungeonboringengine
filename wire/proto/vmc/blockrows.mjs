#!/usr/bin/env node
// Usage: node wire/proto/vmc/blockrows.mjs wire/proto/vmc/hall.toml
// Stairs block per covered frame: rows, width, distinct row contents (VRAM need of a "unique rows + bands" layout),
// runs of equal consecutive rows (= VMC commands if every run is one command: copy the first row of a run from VRAM,
// then replicate it downwards from the screen row above, VMC dst,dst+80,w,n,80,80)
const R = new URL('../../../', import.meta.url).pathname;   // repository root
const W = await import(R + 'tools/js/core/wire.js');
const M = await import(R + 'tools/js/core/map.js');
const V = await import(R + 'wire/test/views.js');
const fs = await import('node:fs');
const d = W.parseDwg(W.bakeDwg(W.parseWire(V.viewOf('vector-styled-col'))).content);
const d0 = { ...d, styles: { ...d.styles, pat: d.styles.pat.map((p, i) => (i === 5 ? [] : p)) } };
const m = M.loadsToml(fs.readFileSync(process.argv[2], 'utf8'), 'hall');
const t = W.mapAccess(m);
for (const [x, y, pose] of [[3, 3, 0], [3, 2, 0], [3, 1, 0], [2, 1, 5]]) {
  const a = W.render(d, t, { x, y, v: 0, pose }).bitmap, b = W.render(d0, t, { x, y, v: 0, pose }).bitmap;
  let r0 = 999, r1 = -1, c0 = 999, c1 = -1;
  for (let r = 0; r < d.vh; r++) for (let c = 0; c < d.vw; c++) if (a[r * d.vw + c] !== b[r * d.vw + c]) { r0 = Math.min(r0, r); r1 = Math.max(r1, r); c0 = Math.min(c0, c); c1 = Math.max(c1, c); }
  const w = c1 - c0 + 1, rows = r1 - r0 + 1;
  const key = (r) => Array.from(a.subarray(r * d.vw + c0, r * d.vw + c1 + 1)).join(',');
  const distinct = new Set(); let runs = 0, prev = null;
  for (let r = r0; r <= r1; r++) { const k = key(r); distinct.add(k); if (k !== prev) runs++; prev = k; }
  console.log(`${x},${y} pose ${pose}: block ${w} bytes x ${rows} rows = ${w * rows} bytes; distinct rows ${distinct.size} (${w * distinct.size} bytes VRAM), runs of equal rows ${runs}`);
}
