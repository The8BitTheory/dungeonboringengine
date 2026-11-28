// View configurations of the sim65 / profiler tests (wire/test/sim_view.js, prof_view.js). Since W4 (openings need
// VW * VH <= $1600, NC <= 256) the reference views are hires 256 x 152 and double 288 x 152 (before 320 / 288 x 176) (fov 100, wall 0.75, styles of viewref.toml); `demo*` is
// demo/wire/view.toml (double 288 x 176, fov 65, wall 1.25). -spr: W3 test sprites (see sim_view.js).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REF = readFileSync(join(HERE, 'viewref.toml'), 'utf8');
const DEMO = readFileSync(join(HERE, '..', '..', 'demo', 'wire', 'view.toml'), 'utf8');
const noStyles = (t) => t.replace(/\[styles[\s\S]*$/, '');
const dbl = (t) => t.replace(/^mode\s*=\s*"hires"/m, 'mode = "double"').replace(/^width_px\s*=\s*256/m, 'width_px = 288');

export const VIEWS = {
  hires: noStyles(REF),
  double: noStyles(dbl(REF)),
  'hires-styled': REF,
  'double-styled': dbl(REF),
  demo: noStyles(DEMO),
  'demo-styled': DEMO,
};
/** Config name (with optional -spr) -> view.toml text. */
export const viewOf = (name) => VIEWS[name.replace(/-spr$/, '')];
export const CONFIG_NAMES = ['hires', 'double', 'hires-styled', 'double-styled', 'hires-spr', 'double-spr', 'hires-styled-spr',
  'double-styled-spr', 'demo', 'demo-styled', 'demo-styled-spr'];
