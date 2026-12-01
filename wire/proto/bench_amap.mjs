// Cycles per AMDRAW 0 x 0 in sim65 (needs build/wire/sim/wsim-am.prg from `node wire/test/sim_amap.js`): view reveal
// (AMINIT Y = 255), radius 1 and no marking (= harness overhead of a call), demo-vector map, 200 positions.
// Usage: node wire/proto/bench_amap.mjs
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';
import * as M from '../../tools/js/core/map.js';
import { mapFrom } from '../../tools/js/cli/dbew-project.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const D = tmpdir() + '/';
const PRG = join(ROOT, 'build', 'wire', 'sim', 'wsim-am.prg');
const le = (v) => [v & 255, (v >> 8) & 255];
const m = mapFrom(join(ROOT, 'demo-vector', 'game.toml'), 'main');
const dmp = M.toDmp(m, 0x4000).subarray(2);
const free = []; for (let c = 0; c < m.width * m.height; c++) if (!(m.tiles[m.cells[c]].flags & 1)) free.push(c);
function cycles(rad, calls) {
  const parts = [Buffer.from('DWS1')];
  const call = (f, X, Y, p) => parts.push(Buffer.from([2, f, X, Y, ...p.flatMap(le)]));
  call(0, 0, 0, [0, 0, 0, 0]);
  parts.push(Buffer.from([1, ...le(0x4000), ...le(dmp.length)]), Buffer.from(dmp));
  call(1, 0, 0, [0x4000, 0, 0, 0]); call(17, 1, rad, [0, 0, 0, 0]);
  for (let k = 0; k < 200; k++) { call(2, k & 3, 0, [free[(k * 7) % free.length], 0, 0, 0]); if (calls) call(18, 0, 0, [0, 0xFFFF, 0, 0]); }
  parts.push(Buffer.from([0]));
  writeFileSync(D + 'bench_amap.sc', Buffer.concat(parts));
  const r = spawnSync('sim65', ['-c', PRG, D + 'bench_amap.sc', D + 'bench_amap.rs'], { encoding: 'latin1' });
  return parseInt(/(\d+) cycles/.exec(r.stdout + r.stderr)[1], 10);
}
const base = cycles(255, false);
for (const [n, rad] of [['reveal (255)', 255], ['radius 1', 1], ['no marking (0)', 0]]) console.log(`${n}: ${((cycles(rad, true) - base) / 200).toFixed(0)} cycles per AMDRAW 0 x 0 (incl. dispatch)`);
