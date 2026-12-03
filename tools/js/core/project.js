// dbew game project: one TOML file per game (docs/specs/E1-dbew-editor.md 2 / 2.1, phase E0). No DOM, no fs.
//
//   format = "dbewgame", version = 1
//   [game]                 title, start_map, program, disk
//   [view]                 the wireframe view (the tables of a view.toml: [view.viewport], [view.anim], [view.styles.N] ...)
//   [tilesets.ID.TILE]     tile sets: the fields of dbemap [tiles.NAME] (index, walls, floor, ceiling, flags, automap_char)
//   [maps.ID]              levels in file order (index 0 first): name, file, tileset, start, dir, outside, tiles, legend,
//                          [[maps.ID.events]], [[maps.ID.marks]] (as dbemap)
//   [sprites.ID]           sprite sets: the fields of a sprites.toml [sprite] (no view: the project's [view]), [[sprites.ID.image]]
//   [texts.ID] [flags.ID]  texts (text) and flags (start) of the events (E2, tools/js/core/dbewres.js; [[maps.ID.events]]
//                          are typed events with a kind there)
//   [items.ID]             items (E3, dbewres.js): name, kind, sprite (floor sprite set), extra fields ([game] item_fields);
//                          number = order + 1; a legend entry names its item by id (item = "ID")
//
// parse / parseWithComments / validate / toToml (deterministic; full-line and trailing comments are kept per path),
// accessors for the builder (mapOf: tools/js/core/map.js Map; wireCfg: wire.js cfg; spriteInput: wspr.js buildSw input)
// and the editor model Project (get / set by path, change events, undo / redo, rename with references, usedBy).
import { parseToml } from './io/toml.js';
import * as M from './map.js';
import * as W from './wire.js';
import * as R from './dbewres.js';

export const FORMAT = 'dbewgame';
export const VERSION = 1;
export const KINDS = ['map', 'tileset', 'tile', 'sprite', 'text', 'flag', 'item'];
const ID = /^[A-Za-z_][A-Za-z0-9_-]*$/;                  // ids: never integer-like (JS objects would reorder such keys)
const TOP_KEYS = ['format', 'version', 'game', 'view', 'tilesets', 'maps', 'sprites', 'texts', 'flags', 'items'];
const GAME_KEYS = ['title', 'start_map', 'program', 'disk', 'item_fields'];
const MAP_KEYS = ['name', 'file', 'tileset', 'start', 'dir', 'outside', 'tiles', 'legend', 'events', 'marks'];
const TILE_KEYS = ['index', 'walls', 'floor', 'ceiling', 'flags', 'automap_char'];
const SPRITE_KEYS = ['name', 'png', 'key', 'height', 'phases', 'angles', 'angle_map', 'scales', 'threshold', 'load', 'image'];
const IMAGE_KEYS = ['box', 'foot', 'phase', 'angle'];
/** Fixed file names on the game disk (the builder writes them); map files and sprite sets must not use them. */
export const RESERVED_FILES = ['boot', 'vdcbasic3', 'dbe0.2.stub', 'dbe0.2.keys', 'dbew.lib', 'dbew.lo', 'dbew.ini', 'dbew.x', 'dbew.am', 'demo', 'wire.dwg', 'game.res'];

export class ProjectError extends Error {
  constructor(msg, errors = [msg]) { super(msg); this.name = 'ProjectError'; this.errors = errors; }
}

const isTable = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && !(v instanceof Date);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const clone = (v) => (v === undefined ? undefined : structuredClone(v));
const pkey = (path) => JSON.stringify(path);

// ---------------------------------------------------------------------------------------------- TOML writer

const bareKey = (k) => (/^[A-Za-z0-9_-]+$/.test(k) ? k : JSON.stringify(k));
const keyPath = (path) => path.map((k) => bareKey(String(k))).join('.');
const isTableArray = (v) => Array.isArray(v) && v.length > 0 && v.every(isTable);

function tomlString(s) {
  // multi-line text (map grids) as a literal string, kept verbatim; otherwise a basic string
  if (s.includes('\n') && !s.includes("'''") && !s.endsWith("'") && !/[\x00-\x08\x0b-\x1f\x7f]/.test(s)) return `'''\n${s}'''`;
  return JSON.stringify(s);
}

function tomlNumber(v) {
  if (Number.isNaN(v)) return 'nan';
  if (!Number.isFinite(v)) return v > 0 ? 'inf' : '-inf';
  return String(v);
}

/** TOML value (inline). */
export function tomlValue(v) {
  if (typeof v === 'string') return tomlString(v);
  if (typeof v === 'number') return tomlNumber(v);
  if (typeof v === 'boolean') return String(v);
  if (typeof v === 'bigint') return String(v);
  if (Array.isArray(v)) {
    const items = v.map(tomlValue);
    const one = `[${items.join(', ')}]`;
    return one.length <= 100 || items.some((x) => x.includes('\n')) ? one : `[\n${items.map((x) => `  ${x},`).join('\n')}\n]`;
  }
  if (isTable(v)) {
    const e = Object.entries(v).filter(([, x]) => x !== undefined);
    return e.length ? `{ ${e.map(([k, x]) => `${bareKey(k)} = ${tomlValue(x)}`).join(', ')} }` : '{}';
  }
  throw new ProjectError(`TOML writer: unsupported value ${String(v)}`);
}

/** Tables whose entries are written inline (key = { ... }) instead of as [sections]: the legends of the maps (and of
 *  plain dbemap files). */
const inlineEntries = (path) => path[path.length - 1] === 'legend';
/** Arrays of tables written as one inline value (key = [{ ... }, ...]) instead of [[sections]]: the tile changes of an
 *  event (E2, inside [[maps.ID.events]]) and the extra field definitions of the items ([game] item_fields, E3). */
const inlineArray = (k) => k === 'changes' || k === 'item_fields';

/**
 * Deterministic TOML text of a plain object: simple keys first (in their order), then the sub tables and arrays of
 * tables in their order; comments ({[JSON path]: {before: [text], after: text}}, text after '#') are written before /
 * behind their key or section header.
 */
export function stringify(obj, comments = {}) {
  const out = [];
  const com = (path) => comments[pkey(path)];
  const before = (path) => { for (const t of com(path)?.before || []) out.push(`#${t}`); };
  const after = (line, path) => {
    const a = com(path)?.after;
    return a === undefined ? line : `${line.padEnd(Math.max(30, line.length + 2))}#${a}`;
  };
  const blank = () => { if (out.length && out[out.length - 1] !== '') out.push(''); };
  // path: data path (with array indices, the key of comments); hpath: the same without indices (TOML header names)
  const body = (path, hpath, o, headerFn) => {
    const ent = Object.entries(o).filter(([, v]) => v !== undefined);
    const inl = inlineEntries(path);
    const simple = ent.filter(([k, v]) => inl || !(isTable(v) || isTableArray(v)) || (isTableArray(v) && inlineArray(k)));
    const subs = ent.filter(([k, v]) => !inl && (isTable(v) || (isTableArray(v) && !inlineArray(k))));
    if (headerFn && (simple.length || com(path) || !subs.length)) headerFn();
    for (const [k, v] of simple) {
      before([...path, k]);
      const lit = k === 'load' && Number.isInteger(v) && v >= 0 ? `0x${v.toString(16).toUpperCase().padStart(4, '0')}` : tomlValue(v);   // addresses in hex
      out.push(after(`${bareKey(k)} = ${lit}`, [...path, k]));
    }
    for (const [k, v] of subs) {
      const p = [...path, k], hp = [...hpath, k];
      if (isTable(v)) {
        body(p, hp, v, () => { blank(); before(p); out.push(after(`[${keyPath(hp)}]`, p)); });
      } else {
        v.forEach((e, i) => {
          blank(); before([...p, i]); out.push(after(`[[${keyPath(hp)}]]`, [...p, i]));
          body([...p, i], hp, e, null);
        });
      }
    }
  };
  body([], [], obj, null);
  return `${out.join('\n')}\n`;
}

// ------------------------------------------------------------------------------------------ comment scanner

/** Dotted key at s[i...] -> [parts, end]. */
function readKey(s, i) {
  const parts = [];
  for (;;) {
    while (s[i] === ' ' || s[i] === '\t') i++;
    if (s[i] === '"') {
      let j = i + 1, raw = '"';
      while (j < s.length && s[j] !== '"') { if (s[j] === '\\') { raw += s[j++]; } raw += s[j++]; }
      raw += '"';
      parts.push(JSON.parse(raw));
      i = j + 1;
    } else if (s[i] === "'") {
      const j = s.indexOf("'", i + 1);
      parts.push(s.slice(i + 1, j));
      i = j + 1;
    } else {
      const m = /^[A-Za-z0-9_-]+/.exec(s.slice(i));
      if (!m) return [parts, i];
      parts.push(m[0]);
      i += m[0].length;
    }
    while (s[i] === ' ' || s[i] === '\t') i++;
    if (s[i] !== '.') return [parts, i];
    i++;
  }
}

/**
 * Comments of a TOML text by path: {[JSON path]: {before: [lines], after: text}} (text after '#'). Full-line comments
 * belong to the next key or section header, a trailing comment to the key (on the line where its value ends) or header
 * of its line. Paths are data paths: [[a.b]] sections count their elements ([a, b, i]; [a.b.c] below it is [a, b, i, c]);
 * comments inside multi-line values are dropped.
 */
export function scanComments(text) {
  const res = {};
  const lines = text.split('\n');
  let cur = [], pending = [];
  const counts = {};
  const put = (path, after) => {
    const e = {};
    if (pending.length) e.before = pending;
    if (after !== undefined) e.after = after;
    if (e.before || e.after !== undefined) res[pkey(path)] = e;
    pending = [];
  };
  // value scanner state across lines
  let str = null, depth = 0;
  const scanValue = (s, i) => {                       // -> trailing comment text or undefined; updates str / depth
    let comment;
    while (i < s.length) {
      if (str) {
        if (s.startsWith(str, i)) { i += str.length; str = null; continue; }
        if (s[i] === '\\' && (str === '"' || str === '"""')) { i += 2; continue; }
        i++;
        continue;
      }
      const c = s[i];
      if (c === '#') { comment = s.slice(i + 1); break; }
      if (c === '"' || c === "'") { str = s.startsWith(c.repeat(3), i) ? c.repeat(3) : c; i += str.length; continue; }
      if (c === '[' || c === '{') depth++;
      else if (c === ']' || c === '}') depth--;
      i++;
    }
    if (str && str.length === 1) str = null;           // single-line strings end at the line end (invalid TOML otherwise)
    return comment;
  };
  let valuePath = null;
  for (const line of lines) {
    if (valuePath) {                                    // continuation of a multi-line value
      const c = scanValue(line, 0);
      if (!str && depth <= 0) { put(valuePath, c); valuePath = null; }
      continue;
    }
    const t = line.trim();
    if (!t) continue;
    if (t.startsWith('#')) { pending.push(t.slice(1)); continue; }
    if (t.startsWith('[')) {
      const arr = t.startsWith('[[');
      const [parts, end] = readKey(t, arr ? 2 : 1);
      const path = [];                                  // header names -> data path: the current element of each array of tables
      parts.forEach((k, i) => {
        path.push(k);
        const c = counts[pkey(path)];
        if (c !== undefined && !(arr && i === parts.length - 1)) path.push(c);
      });
      if (arr) { const k = pkey(path); counts[k] = (counts[k] ?? -1) + 1; path.push(counts[k]); }
      cur = path;
      const rest = t.slice(end + (arr ? 2 : 1)).trim();
      put(path, rest.startsWith('#') ? rest.slice(1) : undefined);
      continue;
    }
    const [parts, end] = readKey(line, 0);
    if (!parts.length || line[end] !== '=') { pending = []; continue; }
    str = null; depth = 0;
    const path = [...cur, ...parts];
    const c = scanValue(line, end + 1);
    if (str || depth > 0) { valuePath = path; continue; }
    put(path, c);
  }
  return res;
}

// --------------------------------------------------------------------------------------------- parse, write

/** Project TOML text -> {data, comments}; validates unless validate = false (ProjectError with all messages). */
export function parseWithComments(text, { validate: check = true, src = 'game.toml' } = {}) {
  let data;
  try {
    data = parseToml(text);
  } catch (e) {
    throw new ProjectError(`${src}: TOML syntax error: ${e.message}`);
  }
  if (check) {
    const errs = validate(data);
    if (errs.length) throw new ProjectError(`${src}: ${errs.length} error(s):\n  ${errs.join('\n  ')}`, errs);
  }
  return { data: plain(data), comments: scanComments(text) };
}

/** Deep copy with ordinary objects (the TOML parser gives null-prototype tables). */
function plain(v) {
  if (Array.isArray(v)) return v.map(plain);
  if (isTable(v)) { const o = {}; for (const [k, x] of Object.entries(v)) o[k] = plain(x); return o; }
  return v;
}

/** Project TOML text -> project data (plain object, the TOML tables). */
export function parse(text, opts = {}) { return parseWithComments(text, opts).data; }

/** Project data (+ comments) -> TOML text; parse(toToml(p)) deep-equals p. */
export function toToml(data, comments = {}) {
  const order = {};                                     // schema order of the top level, unknown keys behind
  for (const k of TOP_KEYS) if (has(data, k)) order[k] = data[k];
  for (const k of Object.keys(data)) if (!has(order, k)) order[k] = data[k];
  return stringify(order, comments);
}

// ------------------------------------------------------------------------------------------------- validate

/** All problems of a project as readable messages (empty: ok). */
export function validate(p) {
  const errs = [];
  const e = (m) => errs.push(m);
  if (!isTable(p)) return ['project: table expected'];
  if (p.format !== FORMAT) e(`format ${JSON.stringify(p.format)}: "${FORMAT}" expected`);
  if (p.version !== VERSION) e(`version ${JSON.stringify(p.version)} not supported (${VERSION})`);
  for (const k of Object.keys(p)) if (!TOP_KEYS.includes(k)) e(`unknown top-level key ${JSON.stringify(k)}`);
  const tablesOf = (k) => {
    if (p[k] === undefined) return {};
    if (!isTable(p[k])) { e(`[${k}] must be a table`); return {}; }
    for (const id of Object.keys(p[k])) {
      if (!ID.test(id)) e(`${k}.${id}: id must start with a letter or _ and use only letters, digits, _ and -`);
      if (!isTable(p[k][id])) e(`${k}.${id} must be a table`);
    }
    return Object.fromEntries(Object.entries(p[k]).filter(([, v]) => isTable(v)));
  };
  const tilesets = tablesOf('tilesets'), maps = tablesOf('maps'), sprites = tablesOf('sprites');
  tablesOf('texts'); tablesOf('flags'); tablesOf('items');
  // game
  const g = isTable(p.game) ? p.game : (e('[game] missing'), {});
  for (const k of Object.keys(g)) if (!GAME_KEYS.includes(k)) e(`game: unknown key ${JSON.stringify(k)}`);
  for (const k of ['title', 'program', 'disk']) if (g[k] !== undefined && typeof g[k] !== 'string') e(`game.${k}: text expected`);
  if (!Object.keys(maps).length) e('no map ([maps.ID] missing)');
  if (g.start_map === undefined) e('game.start_map missing');
  else if (!has(maps, g.start_map)) e(`game.start_map: unknown map ${JSON.stringify(g.start_map)}`);
  // view
  if (!isTable(p.view)) e('[view] missing');
  else {
    try { W.parseWire(clone(p.view)); } catch (x) { e(`view: ${x.message}`); }
  }
  // tile sets
  for (const [ts, tiles] of Object.entries(tilesets)) {
    if (!Object.keys(tiles).length) e(`tilesets.${ts}: no tiles`);
    const used = new Map();
    for (const [name, t] of Object.entries(tiles)) {
      if (!ID.test(name)) e(`tilesets.${ts}.${name}: tile name must start with a letter or _ and use only letters, digits, _ and -`);
      if (!isTable(t)) { e(`tilesets.${ts}.${name} must be a table`); continue; }
      for (const k of Object.keys(t)) if (!TILE_KEYS.includes(k)) e(`tilesets.${ts}.${name}: unknown key ${JSON.stringify(k)}`);
      if (t.index !== undefined) {
        if (used.has(t.index)) e(`tilesets.${ts}.${name}: index ${t.index} duplicate (also ${used.get(t.index)})`);
        used.set(t.index, name);
      }
    }
  }
  // maps
  const files = new Map();
  for (const [id, m] of Object.entries(maps)) {
    const w = `maps.${id}`;
    for (const k of Object.keys(m)) if (!MAP_KEYS.includes(k)) e(`${w}: unknown key ${JSON.stringify(k)}`);
    if (typeof m.file !== 'string' || !m.file) e(`${w}.file missing (file name on the disk)`);
    else {
      const f = m.file.toLowerCase();
      if (m.file.length > 16) e(`${w}.file ${JSON.stringify(m.file)}: more than 16 characters`);
      if (files.has(f)) e(`${w}.file ${JSON.stringify(m.file)}: duplicate (also maps.${files.get(f)})`);
      if (RESERVED_FILES.includes(f)) e(`${w}.file ${JSON.stringify(m.file)}: reserved disk file name`);
      files.set(f, id);
    }
    if (typeof m.tileset !== 'string') { e(`${w}.tileset missing`); continue; }
    if (!has(tilesets, m.tileset)) { e(`${w}.tileset: unknown tile set ${JSON.stringify(m.tileset)}`); continue; }
    const tiles = tilesets[m.tileset];
    if (m.outside !== undefined && !has(tiles, m.outside)) e(`${w}.outside: unknown tile ${JSON.stringify(m.outside)} (tile set ${m.tileset})`);
    let legendOk = true;
    for (const [ch, v] of Object.entries(isTable(m.legend) ? m.legend : {})) {
      const tile = typeof v === 'string' ? v : isTable(v) ? v.tile : undefined;
      if (!has(tiles, tile)) { legendOk = false; e(`${w}.legend ${JSON.stringify(ch)}: unknown tile ${JSON.stringify(tile)} (tile set ${m.tileset})`); }
      if (isTable(v) && v.item !== undefined && v.item !== 0 && v.item !== '') {   // E3: the item by id
        if (typeof v.item !== 'string') e(`${w}.legend ${JSON.stringify(ch)}: item ${JSON.stringify(v.item)}: an item id expected (since E3; the number is the item's place in [items])`);
        else if (!has(isTable(p.items) ? p.items : {}, v.item)) e(`${w}.legend ${JSON.stringify(ch)}: unknown item ${JSON.stringify(v.item)}`);
      }
    }
    if (legendOk && (m.outside === undefined || has(tiles, m.outside))) {
      // typed events (E2) are checked by dbewres.validateEvents; the map gets their DMP records (mapData)
      try { M.loadsObject(mapData(p, id), w); } catch (x) { e(x.message); }  // grid, start, events ... (map.js checks)
    }
  }
  // texts, flags, events (E2), items (E3)
  R.validateEvents(p, errs);
  R.validateItems(p, errs);
  // sprites
  for (const [id, s] of Object.entries(sprites)) {
    const w = `sprites.${id}`;
    for (const k of Object.keys(s)) if (!SPRITE_KEYS.includes(k)) e(`${w}: unknown key ${JSON.stringify(k)}`);
    for (const k of ['png', 'phases', 'scales', 'height']) if (s[k] === undefined) e(`${w}.${k} missing`);
    if (s.png !== undefined && typeof s.png !== 'string') e(`${w}.png: file name expected`);
    const f = `${id}.sw`.toLowerCase();
    if (files.has(f)) e(`${w}: disk file ${f} collides with maps.${files.get(f)}.file`);
    (Array.isArray(s.image) ? s.image : []).forEach((im, i) => {
      if (!isTable(im)) { e(`${w}.image[${i + 1}] must be a table`); return; }
      for (const k of Object.keys(im)) if (!IMAGE_KEYS.includes(k)) e(`${w}.image[${i + 1}]: unknown key ${JSON.stringify(k)}`);
      if (!Array.isArray(im.box) || im.box.length !== 4) e(`${w}.image[${i + 1}].box = [x, y, w, h] expected`);
      if (!Array.isArray(im.foot) || im.foot.length !== 2) e(`${w}.image[${i + 1}].foot = [x, y] expected`);
      if (!(Number.isInteger(im.phase) && im.phase >= 0 && im.phase < (s.phases || 0))) e(`${w}.image[${i + 1}].phase ${im.phase}: 0 ... phases - 1 expected`);
    });
  }
  return errs;
}

// ------------------------------------------------------------------------------------- accessors (builder)

/** Map ids in level order (index 0 = first level). */
export const mapIds = (p) => Object.keys(p.maps || {});

/** The levels as [disk file, map id] in level order. */
export const levels = (p) => mapIds(p).map((id) => [p.maps[id].file, id]);

/** dbemap table (as a map TOML parses) of map id: its tile set as [tiles]. */
export function mapData(p, id) {
  const m = p.maps?.[id];
  if (!isTable(m)) throw new ProjectError(`unknown map ${JSON.stringify(id)}`);
  const d = { format: 'dbemap', version: 1, map: {} };
  d.map.name = m.name === undefined ? id : m.name;
  for (const k of ['start', 'dir', 'outside']) if (m[k] !== undefined) d.map[k] = clone(m[k]);
  d.tiles = clone(p.tilesets?.[m.tileset]);
  if (m.legend !== undefined) {                        // items by id (E3) -> item number (content byte bits 0-5)
    d.legend = clone(m.legend);
    for (const v of Object.values(d.legend)) if (isTable(v) && v.item !== undefined) v.item = typeof v.item === 'string' ? R.itemNumber(p, v.item) : 0;
  }
  d.layers = m.tiles === undefined ? {} : { tiles: m.tiles };
  if (m.events !== undefined) d.events = R.dmpEvents(p, id);   // typed events (E2) -> DMP records: type = kind code, param = local index
  if (m.marks !== undefined) d.marks = clone(m.marks);
  return d;
}

/** tools/js/core/map.js Map of map id (as M.loadsToml of the equivalent dbemap file). */
export const mapOf = (p, id) => M.loadsObject(mapData(p, id), `maps.${id}`);

/** wire.js configuration of [view] (as W.parseWire of the equivalent view.toml). */
export const wireCfg = (p) => W.parseWire(clone(p.view));

/** The [view] table as the text of a standalone view.toml (for tools that take one). */
export const viewToml = (p, comments = {}) => stringify(clone(p.view), subComments(comments, ['view']));

/** Input of wspr.js buildSw for sprite set id (the view is the project's [view]); resolve png paths relative to the project file. */
export function spriteInput(p, id) {
  const s = p.sprites?.[id];
  if (!isTable(s)) throw new ProjectError(`unknown sprite set ${JSON.stringify(id)}`);
  const { image, ...sp } = clone(s);
  return { sprite: { name: id, ...sp, view: clone(p.view) }, image: image || [] };
}

/** Comments below path, re-rooted (path prefix removed). */
export function subComments(comments, path) {
  const res = {};
  const pre = pkey(path).slice(0, -1);
  for (const [k, v] of Object.entries(comments)) {
    if (k.startsWith(pre + ',')) res[`[${k.slice(pre.length + 1)}`] = v;
  }
  return res;
}

/** Comments re-rooted below path (prefix added). */
export function prefixComments(comments, path) {
  const res = {};
  for (const [k, v] of Object.entries(comments)) res[pkey([...path, ...JSON.parse(k)])] = v;
  return res;
}

// ---------------------------------------------------------------------------------------- editor model

const toPath = (path) => (Array.isArray(path) ? path : String(path).split('.'));

function getAt(o, path) {
  for (const k of path) {
    if (o === null || typeof o !== 'object' || !has(o, k)) return undefined;
    o = o[k];
  }
  return o;
}

/** Set (value undefined: delete; insert = true: insert into an array) and return the previous key order of the
 *  parent (to restore it on undo; null for an array). */
function setAt(root, path, value, insert = false) {
  let o = root;
  for (const k of path.slice(0, -1)) {
    if (!isTable(o[k]) && !Array.isArray(o[k])) o[k] = {};
    o = o[k];
  }
  const k = path[path.length - 1];
  if (Array.isArray(o)) {
    if (value === undefined) o.splice(k, 1);
    else if (insert) o.splice(k, 0, value);
    else o[k] = value;
    return null;
  }
  const order = Object.keys(o);
  if (value === undefined) delete o[k]; else o[k] = value;
  return order;
}

function reorder(root, path, order) {
  const o = getAt(root, path);
  if (!order || !isTable(o)) return;
  const e = { ...o };
  for (const k of Object.keys(o)) delete o[k];
  for (const k of order) if (has(e, k)) o[k] = e[k];
  for (const k of Object.keys(e)) if (!has(o, k)) o[k] = e[k];
}

/**
 * The project as the editor holds it: one model, change events per path, undo / redo, references by id
 * (docs/specs/E1-dbew-editor.md, principles). Paths are arrays (['maps', 'main', 'start']) or dotted strings.
 */
export class Project {
  constructor(data, comments = {}) {
    this.data = clone(data);
    this.comments = clone(comments);
    this.undoStack = [];
    this.redoStack = [];
    this.listeners = new Set();
    this.tx = null;
  }

  static fromToml(text, opts) { const { data, comments } = parseWithComments(text, opts); return new Project(data, comments); }

  toToml() { return toToml(this.data, this.comments); }

  validate() { return validate(this.data); }

  get(path) { return clone(getAt(this.data, toPath(path))); }

  /** Listener fn({path, value, old, cause: 'set' | 'undo' | 'redo'}) for every changed path; returns the unsubscribe function. */
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  emit(path, value, old, cause) { for (const fn of [...this.listeners]) fn({ path: path.slice(), value: clone(value), old: clone(old), cause }); }

  /** Set path to value (undefined deletes it); one undo step unless inside transaction(). */
  set(path, value) {
    path = toPath(path);
    const old = clone(getAt(this.data, path));
    const neu = clone(value);
    if (JSON.stringify(old) === JSON.stringify(neu)) return;
    const order = setAt(this.data, path, neu);
    this.record({ ops: [{ path, old, value: neu, order }] });
    this.emit(path, neu, old, 'set');
  }

  delete(path) { this.set(path, undefined); }

  /** Several changes as one undo step (label for the UI). */
  transaction(label, fn) {
    if (this.tx) return fn();
    this.tx = { label, ops: [] };
    try {
      fn();
    } finally {
      const t = this.tx;
      this.tx = null;
      if (t.ops.length || t.comments) this.pushUndo(t);
    }
  }

  record(entry) {
    if (this.tx) { this.tx.ops.push(...entry.ops); return; }
    this.pushUndo(entry);
  }

  pushUndo(entry) { this.undoStack.push(entry); this.redoStack = []; }

  get canUndo() { return this.undoStack.length > 0; }

  get canRedo() { return this.redoStack.length > 0; }

  undo() {
    const t = this.undoStack.pop();
    if (!t) return false;
    for (const op of [...t.ops].reverse()) {
      if (op.old === undefined || op.value !== undefined || op.order) setAt(this.data, op.path, clone(op.old));
      else setAt(this.data, op.path, clone(op.old), true);        // array element deleted: insert it again
      reorder(this.data, op.path.slice(0, -1), op.order);
      this.emit(op.path, op.old, op.value, 'undo');
    }
    if (t.comments) this.comments = clone(t.comments.before);
    this.redoStack.push(t);
    return true;
  }

  redo() {
    const t = this.redoStack.pop();
    if (!t) return false;
    for (const op of t.ops) {
      setAt(this.data, op.path, clone(op.value));
      this.emit(op.path, op.value, op.old, 'redo');
    }
    if (t.comments) this.comments = clone(t.comments.after);
    this.undoStack.push(t);
    return true;
  }

  /** Places that refer to a record: [path] (kind map | tileset | tile ('TILESET.TILE') | sprite | text | flag | item). */
  usedBy(kind, id) {
    const p = this.data, res = [];
    const maps = Object.entries(p.maps || {});
    if (kind === 'map') {
      if (p.game?.start_map === id) res.push(['game', 'start_map']);
      res.push(...R.eventRefs(p, 'map', id));
    } else if (kind === 'text' || kind === 'flag') {
      res.push(...R.eventRefs(p, kind, id));
    } else if (kind === 'item') {                       // legend entries and events (E3)
      for (const [mid, m] of maps) for (const [ch, v] of Object.entries(m.legend || {})) if (isTable(v) && v.item === id) res.push(['maps', mid, 'legend', ch, 'item']);
      res.push(...R.eventRefs(p, 'item', id));
    } else if (kind === 'sprite') {                     // floor sprites of the items (E3)
      for (const [iid, it] of Object.entries(p.items || {})) if (it?.sprite === id) res.push(['items', iid, 'sprite']);
    } else if (kind === 'tileset') {
      for (const [mid, m] of maps) if (m.tileset === id) res.push(['maps', mid, 'tileset']);
    } else if (kind === 'tile') {
      const [ts, tile] = splitTile(id);
      for (const [mid, m] of maps) {
        if (m.tileset !== ts) continue;
        if (m.outside === tile) res.push(['maps', mid, 'outside']);
        for (const [ch, v] of Object.entries(m.legend || {})) {
          if (v === tile) res.push(['maps', mid, 'legend', ch]);
          else if (isTable(v) && v.tile === tile) res.push(['maps', mid, 'legend', ch, 'tile']);
        }
      }
      for (const [mid, m] of maps) {                    // tile changes of switches / secret walls (E2)
        (Array.isArray(m.events) ? m.events : []).forEach((ev, i) => (Array.isArray(ev?.changes) ? ev.changes : []).forEach((c, j) => {
          if (p.maps?.[c?.map === undefined ? mid : c.map]?.tileset !== ts || !Array.isArray(c.tiles)) return;
          c.tiles.forEach((t, k) => { if (t === tile) res.push(['maps', mid, 'events', i, 'changes', j, 'tiles', k]); });
        }));
      }
    } else throw new ProjectError(`unknown kind ${JSON.stringify(kind)} (${KINDS.join(', ')})`);
    return res;
  }

  /** Rename a record id and every reference to it (one undo step). kind tile: id 'TILESET.TILE', newId the tile name. */
  rename(kind, id, newId) {
    if (!ID.test(newId)) throw new ProjectError(`${JSON.stringify(newId)}: id must start with a letter or _ and use only letters, digits, _ and -`);
    let parent, key;
    if (kind === 'tile') { const [ts, tile] = splitTile(id); parent = ['tilesets', ts]; key = tile; } else {
      parent = [{ map: 'maps', tileset: 'tilesets', sprite: 'sprites', text: 'texts', flag: 'flags', item: 'items' }[kind]];
      if (!parent[0]) throw new ProjectError(`unknown kind ${JSON.stringify(kind)} (${KINDS.join(', ')})`);
      key = id;
    }
    const tbl = getAt(this.data, parent);
    if (!isTable(tbl) || !has(tbl, key)) throw new ProjectError(`${kind} ${JSON.stringify(id)} not found`);
    if (key === newId) return;
    if (has(tbl, newId)) throw new ProjectError(`${kind} ${JSON.stringify(newId)} exists already`);
    const refs = this.usedBy(kind, id);
    const before = clone(this.comments);
    this.transaction(`rename ${kind} ${id} -> ${newId}`, () => {
      const renamed = {};
      for (const [k, v] of Object.entries(tbl)) renamed[k === key ? newId : k] = v;
      this.set(parent, renamed);
      for (const r of refs) this.set(r, newId);
      this.comments = renameComments(this.comments, [...parent, key], [...parent, newId]);
      this.tx.comments = { before, after: clone(this.comments) };
    });
  }

  // accessors on the current data
  map(id) { return mapOf(this.data, id); }

  wire() { return wireCfg(this.data); }

  spriteInput(id) { return spriteInput(this.data, id); }

  levels() { return levels(this.data); }
}

function splitTile(id) {
  const i = String(id).indexOf('.');
  if (i < 0) throw new ProjectError(`tile id ${JSON.stringify(id)}: 'TILESET.TILE' expected`);
  return [id.slice(0, i), id.slice(i + 1)];
}

function renameComments(comments, from, to) {
  const res = {};
  const pre = pkey(from).slice(0, -1);
  for (const [k, v] of Object.entries(comments)) {
    if (k === pkey(from) || k.startsWith(pre + ',')) res[pkey([...to, ...JSON.parse(k).slice(from.length)])] = v;
    else res[k] = v;
  }
  return res;
}
