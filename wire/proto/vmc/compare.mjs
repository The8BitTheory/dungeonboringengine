#!/usr/bin/env node
// Usage: node wire/proto/vmc/compare.mjs wire/proto/vmc/hall.toml [us_per_copied_row (200)] [--all]
// Stairs down seen from the front: current approach (pattern lines drawn by the lib) vs. pre-rendered stairs blocks in
// VRAM copied with VMC (3 distances; strafe frames need the same size at other x: 4 pixel phases per distance).
// Render: lib cycles per frame (JS profiler on the sim65 image, wire/test/prof_view.js --map); pattern lines = pdisp
// inclusive. Transfer: model encodeVdc accesses with the page extents of two frames before (2 pages), x 15 us.
// VMC variant: covered frames (pose 0 or strafe poses: the face at one of the 3 sizes) render without the stairs lines,
// transfer the frame without them (the page extents still include the copied block), plus one VMC per block row.
import { execFileSync } from 'node:child_process';
const R = new URL('../../../', import.meta.url).pathname;   // repository root
const W = await import(R + 'tools/js/core/wire.js');
const M = await import(R + 'tools/js/core/map.js');
const V = await import(R + 'wire/test/views.js');
const fs = await import('node:fs');
const MAP = process.argv[2], VMC_US = +(process.argv[3] || 200), ALL = process.argv.includes('--all');   // --all: intermediate sizes baked too
const d = W.parseDwg(W.bakeDwg(W.parseWire(V.viewOf('vector-styled-col'))).content);
const d0 = { ...d, styles: { ...d.styles, pat: d.styles.pat.map((p, i) => (i === 5 ? [] : p)) } };
const m = M.loadsToml(fs.readFileSync(MAP, 'utf8'), 'hall');
const t = W.mapAccess(m);
const seqs = {
  approach: [[3, 4, 3, 0], [3, 4, 4, 0], [3, 3, 0, 1], [3, 3, 3, 0], [3, 3, 4, 0], [3, 2, 0, 1], [3, 2, 3, 0], [3, 2, 4, 0], [3, 1, 0, 1]],
  strafe: [[2, 3, 5, 1], [2, 3, 6, 1], [3, 3, 0, 1], [2, 2, 5, 1], [2, 2, 6, 1], [3, 2, 0, 1], [2, 1, 5, 1], [2, 1, 6, 1], [3, 1, 0, 1]],
};   // x, y, pose, covered by a pre-rendered block (1) or not (0)
const prof = (x, y, pose) => {
  const o = execFileSync('node', [R + 'wire/test/prof_view.js', 'vector-styled-col', '--map', MAP, '--case', `${x},${y},0,${pose}`, '--incl', '--top', '200'], { encoding: 'utf8' });
  const tot = +/avg (\d+) cycles/.exec(o)[1], pd = /^\s+pdisp\s+[\d.]+\s+(\d+)/m.exec(o);
  return [tot, pd ? +pd[1] : 0];
};
const ms = (c) => c / 2000;                           // 2 MHz
for (const [name, seq] of Object.entries(seqs)) {
  const ext = { cur: [null, null], vmc: [null, null] };
  let sum = { cur: 0, vmc: 0 };
  console.log(`\n${name}: frame x,y pose | now: render + transfer = ms | VMC: render + transfer + copy = ms`);
  seq.forEach(([x, y, pose, cov0], k) => {
    const cov = cov0 || ALL;
    const pg = k & 1;
    const a = W.render(d, t, { x, y, v: 0, pose }), b = W.render(d0, t, { x, y, v: 0, pose });
    const [tot, pd] = prof(x, y, pose);
    const ea = W.encodeVdc(a.bitmap, d.vw, d.vh, d.stride, ext.cur[pg]);
    ext.cur[pg] = ea.ext;
    const now = ms(tot) + ea.acc * 0.015;
    let vm;
    if (cov) {
      let rows = 0;
      for (let r = 0; r < d.vh; r++) { for (let c = 0; c < d.vw; c++) if (a.bitmap[r * d.vw + c] !== b.bitmap[r * d.vw + c]) { rows++; break; } }
      const eb = W.encodeVdc(b.bitmap, d.vw, d.vh, d.stride, ext.vmc[pg]);
      ext.vmc[pg] = ea.ext;                            // VRAM holds the copied block too
      vm = [ms(tot - pd), eb.acc * 0.015, rows * VMC_US / 1000];
    } else {
      const ec = W.encodeVdc(a.bitmap, d.vw, d.vh, d.stride, ext.vmc[pg]);
      ext.vmc[pg] = ec.ext;
      vm = [ms(tot), ec.acc * 0.015, 0];
    }
    const vt = vm[0] + vm[1] + vm[2];
    sum.cur += now; sum.vmc += vt;
    console.log(`  ${k + 1} ${x},${y} p${pose}${cov ? '' : ' (no block)'} | ${ms(tot).toFixed(1)} + ${(ea.acc * 0.015).toFixed(1)} = ${now.toFixed(1)} | ${vm[0].toFixed(1)} + ${vm[1].toFixed(1)} + ${vm[2].toFixed(1)} = ${vt.toFixed(1)}`);
  });
  console.log(`  sum: now ${sum.cur.toFixed(0)} ms, VMC ${sum.vmc.toFixed(0)} ms (${(100 * (sum.vmc - sum.cur) / sum.cur).toFixed(0)} %)`);
}
