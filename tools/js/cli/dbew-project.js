// File side of the dbew game project (tools/js/core/project.js has no fs): load a project file, resolve paths relative
// to it. Used by dbew-build.js, demo-vector/build.js and the wire/ tests and prototypes.
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from '../core/project.js';
import * as M from '../core/map.js';
import { parseToml } from '../core/io/toml.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
/** The project of the vector demo game. */
export const DEMO_VECTOR = join(ROOT, 'demo-vector', 'game.toml');

/**
 * Load (and validate) a project file. Returns {path, dir, data, comments, project (editor model), resolve(rel) ->
 * Uint8Array | null, map(id), maps() ([[file, Map]] in level order), wire(), viewToml(), spriteInput(id)}.
 */
export function loadProject(path = DEMO_VECTOR, opts = {}) {
  path = resolvePath(path);
  const { data, comments } = P.parseWithComments(readFileSync(path, 'utf8'), { src: path, ...opts });
  const dir = dirname(path);
  return {
    path, dir, data, comments,
    project: new P.Project(data, comments),
    resolve: (rel) => { const f = resolvePath(dir, rel); return existsSync(f) ? new Uint8Array(readFileSync(f)) : null; },
    map: (id) => P.mapOf(data, id),
    maps: () => P.levels(data).map(([f, id]) => [f, P.mapOf(data, id)]),
    wire: () => P.wireCfg(data),
    viewToml: () => P.viewToml(data, comments),
    spriteInput: (id) => P.spriteInput(data, id),
  };
}

/** Text of a view.toml from FILE: a dbew game project (its [view]) or a plain view.toml. */
export function viewTomlOf(file = DEMO_VECTOR) {
  const text = readFileSync(file, 'utf8');
  return parseToml(text).format === P.FORMAT ? loadProject(file).viewToml() : text;
}

/** Map of a project (FILE, map id; default the start map) or of a plain dbemap file (id ignored). */
export function mapFrom(file = DEMO_VECTOR, id = null) {
  const text = readFileSync(file, 'utf8');
  if (parseToml(text).format !== P.FORMAT) return M.loadsToml(text, file);
  const pr = loadProject(file);
  return pr.map(id || pr.data.game.start_map);
}
