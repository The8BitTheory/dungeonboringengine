#!/usr/bin/env node
// Usage: node wire/proto/vmc/patterncost.mjs name,x,y,v ...   (test map of sim_view.js with stairs and ladders), e.g. arch,13,8,0 stairs-up,8,1,0
// Pattern line cost in the transfer (model): VDC accesses of the frame with and without the pattern lines of the styles
const R = new URL('../../../', import.meta.url).pathname;   // repository root
const W = await import(R + 'tools/js/core/wire.js');
const M = await import(R + 'tools/js/core/map.js');
const V = await import(R + 'wire/test/views.js');
const fs = await import('node:fs');
const d = W.parseDwg(W.bakeDwg(W.parseWire(V.viewOf('vector-styled-col'))).content);
const m = V.addLadders(M.loadsToml(fs.readFileSync(R + 'demo/demo.toml', 'utf8'), 'd'));
const t = W.mapAccess(m);
const d0 = { ...d, styles: { ...d.styles, pat: d.styles.pat.map(() => []) } };
const cases = process.argv.slice(2).map((s) => s.split(','));
for (const [name, x, y, v] of cases) {
  const pos = { x: +x, y: +y, v: +v, pose: 0 };
  const a = W.render(d, t, pos), b = W.render(d0, t, pos);
  const ea = W.encodeVdc(a.bitmap, d.vw, d.vh, d.stride), eb = W.encodeVdc(b.bitmap, d.vw, d.vh, d.stride);
  let rows = 0, px = 0;
  for (let r = 0; r < d.vh; r++) { let diff = false; for (let c = 0; c < d.vw; c++) { const q = a.bitmap[r * d.vw + c] ^ b.bitmap[r * d.vw + c]; if (q) diff = true; for (let k = 0; k < 8; k++) if (q >> k & 1) px++; } if (diff) rows++; }
  console.log(`${name.padEnd(14)} ${x},${y} ${'NESW'[v]}  accesses ${ea.acc} vs ${eb.acc} without patterns: +${ea.acc - eb.acc} (${((ea.acc - eb.acc) * 15 / 1000).toFixed(1)} ms at 15 us), rows touched ${rows}, bits ${px}`);
}
