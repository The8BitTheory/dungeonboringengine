// View configurations of the sim65 / profiler tests (wire/test/sim_view.js, prof_view.js). Since W4 (openings need
// VW * VH <= $1600, NC <= 256) the reference views are hires 256 x 152 and double 288 x 152 (before 320 / 288 x 176) (fov 100, wall 0.75, styles of viewref.toml); `demo*` is
// demo/wire/view.toml (double 288 x 144, fov 65, wall 1.25, thick edges) without its [color] section; `-col`: with W5 colours
// (grey ramp, layer2 = "depth"); `-l2`: fixed layer-2 colour, no thick edges; `hires-styled-dep`: hires with depth layer 2 + thick edges. -spr: W3 test sprites (see sim_view.js).
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadProject } from '../../tools/js/cli/dbew-project.js';
import { stringify } from '../../tools/js/core/project.js';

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
// vector demo game view ([view] of demo-vector/game.toml, as view.toml text); `hires-styled-seam`: hires reference with tile seams
const VECP = loadProject(join(HERE, '..', '..', 'demo-vector', 'game.toml'));
const VEC = VECP.viewToml();
const VV = VECP.data.view;
// the demo-vector stair styles 5 / 6 (slanted, shaded lines; 2026-11-30) for the hires configs
const STAIRS = `\n${stringify({ styles: { 5: VV.styles[5], 6: VV.styles[6] } })}`;
const HCOL = REF.replace(/^origin\s*=.*$/m, 'origin = 1280').replace(/^height\s*=.*$/m, 'height = 148')
  .replace(/^turn_steps\s*=.*$/m, 'turn_steps = 3').replace(/^step_steps\s*=.*$/m, 'step_steps = 3')
  + '\n[color]\nramp = [15, 7, 3, 6, 2, 2]\nlayer2 = 2\n' + STAIRS;
// 2026-11-29: hires view with the demo's grey ramp, layer2 = "depth" and thick edges (as demo/wire/view.toml; HCOL keeps
// the fixed layer-2 colour and no thick edges)
const HDEP = HCOL.replace(/^ramp = .*$/m, 'ramp = [15, 15, 14, 14, 1, 1]').replace(/^layer2 = .*$/m, 'layer2 = "depth"')
  .replace(/^depth\s*=.*$/m, (l) => `${l}\nthick_edges = 2.5`);
// demo view with a fixed layer-2 colour (the W5 demo colours before 2026-11-29) and without thick edges
const DL2 = DEMO.replace(/^ramp\s*=.*$/m, 'ramp   = [15, 7, 3, 6, 2, 2]').replace(/^layer2\s*=.*$/m, 'layer2 = 2')
  .replace(/^thick_edges\s*=.*$/m, '');

const HSEAM = REF.replace(/^depth\s*=.*$/m, (l) => `${l}\ntile_seams = true`);
// hires reference with floor dots (the demo-vector [floor] dots, depth 2; fov 80, view depth 4: pose rectangle <= 16 cells wide, DWG <= $2000)
// and the demo-vector [ladder] (2026-11-30)
// (and the demo-vector [abyss])
const HFLOOR = REF.replace(/^fov\s*=.*$/m, 'fov = 80').replace(/^depth\s*=.*$/m, 'depth = 4')
  + `\n${stringify({ floor: { ...VV.floor, depth: 2 }, abyss: VV.abyss, ladder: VV.ladder })}`;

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
  'hires-styled-dep': HDEP,
  'demo-styled-l2': DL2,
  vector: noColor(noStyles(VEC)),
  'vector-styled-col': VEC,
  'hires-styled-seam': HSEAM,
  'hires-styled-floor': HFLOOR,
};
/** Config name (with optional -spr) -> view.toml text. */
export const viewOf = (name) => VIEWS[name.replace(/-spr$/, '')];
export const CONFIG_NAMES = ['hires', 'double', 'hires-styled', 'double-styled', 'hires-spr', 'double-spr', 'hires-styled-spr',
  'double-styled-spr', 'demo', 'demo-styled', 'demo-styled-spr', 'demo-col', 'demo-styled-col', 'demo-styled-col-spr', 'hires-styled-col-spr',
  'hires-styled-dep-spr', 'demo-styled-l2-spr', 'vector', 'vector-styled-col-spr', 'hires-styled-seam', 'hires-styled-floor-spr'];

/** Test map with ladders and stairs (2026-11-30; sim_view.js, prof_view.js): two corridor cells of demo/demo.toml with a
 *  ladder down (floor style 2), two with a ladder up (ceiling style 2), drawn by configs with [ladder]; two wall cells
 *  with wall style 5 / 6 (stairs: slanted and shaded pattern lines in configs with those styles). Changes m in place. */
export function addLadders(m) {
  const td = m.tiles[1].clone(), tu = m.tiles[1].clone(), s5 = m.tiles[0].clone(), s6 = m.tiles[0].clone();
  td.floor = 2; tu.ceiling = 2; s5.walls = [5, 5, 5, 5]; s6.walls = [6, 6, 6, 6];
  m.tiles.push(td, tu, s5, s6);
  const nd = m.tiles.length - 4;
  for (const [x, y, k] of [[2, 12, 0], [9, 8, 0], [4, 13, 1], [6, 7, 1], [0, 3, 2], [8, 0, 3]]) m.cells[y * m.width + x] = nd + k;
  return m;
}
