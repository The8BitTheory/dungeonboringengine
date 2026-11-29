// View configurations of the sim65 / profiler tests (wire/test/sim_view.js, prof_view.js). Since W4 (openings need
// VW * VH <= $1600, NC <= 256) the reference views are hires 256 x 152 and double 288 x 152 (before 320 / 288 x 176) (fov 100, wall 0.75, styles of viewref.toml); `demo*` is
// demo/wire/view.toml (double 288 x 144, fov 65, wall 1.25) without its [color] section; `-col`: with W5 colours. -spr: W3 test sprites (see sim_view.js).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REF = readFileSync(join(HERE, 'viewref.toml'), 'utf8');
const DEMO = readFileSync(join(HERE, '..', '..', 'demo', 'wire', 'view.toml'), 'utf8');
/** Removes the TOML sections [name] and [name.*] (up to the next section header). */
const drop = (t, name) => t.split(/^(?=\[)/m).filter((p) => !new RegExp(`^\\[${name}(\\.|\\])`).test(p)).join('');
const noStyles = (t) => drop(t, 'styles');
const noColor = (t) => drop(t, 'color');
const dbl = (t) => t.replace(/^mode\s*=\s*"hires"/m, 'mode = "double"').replace(/^width_px\s*=\s*256/m, 'width_px = 288');
// W5 test colour view: hires 256 x 148 (last cell row partial), origin on a cell row, ramp of the demo, 3 animation steps (the
// DWG and its work area must fit into $6000-$7FFF)
const HCOL = REF.replace(/^origin\s*=.*$/m, 'origin = 1280').replace(/^height\s*=.*$/m, 'height = 148')
  .replace(/^turn_steps\s*=.*$/m, 'turn_steps = 3').replace(/^step_steps\s*=.*$/m, 'step_steps = 3')
  + '\n[color]\nramp = [15, 7, 3, 6, 2, 2]\nlayer2 = 2\n';

export const VIEWS = {
  hires: noStyles(REF),
  double: noStyles(dbl(REF)),
  'hires-styled': REF,
  'double-styled': dbl(REF),
  demo: noColor(noStyles(DEMO)),
  'demo-styled': noColor(DEMO),
  'demo-col': noStyles(DEMO),            // W5: demo view with colours (demo/wire/view.toml has [color])
  'demo-styled-col': DEMO,
  'hires-styled-col': HCOL,
};
/** Config name (with optional -spr) -> view.toml text. */
export const viewOf = (name) => VIEWS[name.replace(/-spr$/, '')];
export const CONFIG_NAMES = ['hires', 'double', 'hires-styled', 'double-styled', 'hires-spr', 'double-spr', 'hires-styled-spr',
  'double-styled-spr', 'demo', 'demo-styled', 'demo-styled-spr', 'demo-col', 'demo-styled-col', 'demo-styled-col-spr', 'hires-styled-col-spr'];
