// The one project model of the editor and what the panels derive from it (docs/specs/E1-dbew-editor.md, principles:
// "one project model, live"). Every change goes through state.pr (tools/js/core/project.js Project); its change events
// clear the derived data and notify all panels once per microtask, so a change anywhere is visible everywhere at once.
import * as P from '../../js/core/project.js';
import * as M from '../../js/core/map.js';
import * as W from '../../js/core/wire.js';
import * as SW from '../../js/core/wspr.js';
import * as C from '../../js/core/mapcells.js';
import * as L from '../../js/core/dbewlayout.js';
import * as R from '../../js/core/dbewres.js';
import { Selection } from '../../js/core/gridsel.js';
import { dirname, join } from '../../web/js/fs.js';

export class State {
  constructor() {
    this.folder = null;                                 // tools/web/js/fs.js project folder (read / write)
    this.path = null;                                   // project file, relative to the folder
    this.pr = null;                                     // the Project
    this.saved = '';                                    // TOML text at the last open / save
    this.listeners = new Set();
    this.pending = new Set();
    this.mapId = null;                                  // map shown in the Map tab
    this.sel = new Selection(1, 1);
    this.cam = { x: 0, y: 0, v: 0 };                    // party position / direction in the 3D view
    this.walk = false;
    this.amap = false;                                  // automap overlay
    this.amAll = false;                                 // automap: all cells (mode 0) instead of seen only
    this.seen = new Map();                              // map id -> Uint8Array of seen bits (walk reveal, amap.js)
    this.tab = 'map';
    this.tileset = null; this.tile = null;              // Tiles tab
    this.clip = null;                                   // copied cells (mapcells.js copy)
    this.pick = null;                                   // event form: {label, cb(x, y)} = the next grid click picks a target cell
    this.sel_text = null; this.sel_flag = null;         // Texts / Flags tab
    this.sel_item = null;                               // Items tab (E3)
    this.files = new Map();                             // pictures relative to the project file -> bytes (null: missing)
    this.am = null;                                     // {load, length} of build/wire/dbew.am, null: estimate
    this.d = {};                                        // derived data, cleared on every change
  }

  /** Listener fn(reasons: Set of 'project' | 'select' | 'camera' | 'tab' | 'open'); returns the unsubscribe function. */
  on(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); }

  notify(reason) {
    if (!this.pending.size) {
      queueMicrotask(() => {
        const r = new Set(this.pending);
        this.pending.clear();
        for (const fn of [...this.listeners]) fn(r);
      });
    }
    this.pending.add(reason);
  }

  /** Open project file path of folder (text read already, pictures loaded before the first render). */
  async open(folder, path) {
    const text = await folder.readText(path);
    const pr = P.Project.fromToml(text, { validate: false, src: path });
    this.folder = folder; this.path = path; this.pr = pr; this.saved = pr.toToml(); this.savedData = structuredClone(pr.data);
    this.files.clear();
    for (const s of Object.values(pr.data.sprites || {})) if (typeof s.png === 'string') await this.loadFile(s.png);
    this.am = null;
    for (const f of ['build/wire/dbew.am', join(dirname(path), '../build/wire/dbew.am')]) {
      try { this.am = L.amOf(await folder.read(f)); this.amFrom = f; break; } catch { /* not there: estimate */ }
    }
    pr.subscribe(() => { this.d = {}; this.notify('project'); });
    this.d = {};
    const ids = P.mapIds(pr.data);
    this.selectMap(ids.includes(pr.data.game?.start_map) ? pr.data.game.start_map : ids[0] || null, true);
    this.tileset = Object.keys(pr.data.tilesets || {})[0] || null;
    this.notify('open');
  }

  /** A picture relative to the project file into the cache (missing: null). */
  async loadFile(rel) {
    const p = join(dirname(this.path), rel);
    if (this.files.has(rel)) return;
    try { this.files.set(rel, await this.folder.read(p)); } catch { this.files.set(rel, null); }
  }

  resolve(rel) { return this.files.get(rel) || null; }

  get dirty() { return !!this.pr && this.pr.toToml() !== this.saved; }

  async save() {
    const text = this.pr.toToml();
    await this.folder.write(this.path, text);
    this.saved = text; this.savedData = structuredClone(this.pr.data);
    this.notify('project');
  }

  // ------------------------------------------------------------------ derived data (cached until the next change)

  cache(key, fn) {
    if (!(key in this.d)) { try { this.d[key] = { v: fn() }; } catch (e) { this.d[key] = { err: e }; } }
    if (this.d[key].err) throw this.d[key].err;
    return this.d[key].v;
  }

  /** Cell view of a map (mapcells.js decode). */
  cells(id = this.mapId) { return this.cache(`cells:${id}`, () => C.decode(this.pr.data.maps[id])); }

  /** map.js Map of a map (throws with the validation message if the map is broken). */
  mapObj(id = this.mapId) { return this.cache(`map:${id}`, () => P.mapOf(this.pr.data, id)); }

  /** Parsed DWG of the project's view (as the build bakes it; the load address does not change the content used here). */
  dwg() {
    const key = `dwg:${JSON.stringify(this.pr.data.view)}`;
    this.dwgs ||= new Map();
    if (!this.dwgs.has(key)) {
      let v;
      try { v = { v: W.parseDwg(W.bakeDwg(P.wireCfg(this.pr.data)).content) }; } catch (e) { v = { err: e }; }
      this.dwgs.clear();
      this.dwgs.set(key, v);
    }
    const r = this.dwgs.get(key);
    if (r.err) throw r.err;
    return r.v;
  }

  /** Parsed sprite sets (wire.js parseSw) in project order; null for a set that does not build. */
  spriteSets() {
    return this.cache('sprites', () => Object.keys(this.pr.data.sprites || {}).map((id) => {
      try { return W.parseSw(SW.buildSw(P.spriteInput(this.pr.data, id), (r) => this.resolve(r)).content); } catch { return null; }
    }));
  }

  /** ITEMSET table as the template sets it (E3, dbewres.js itemSets): item number -> sprite set + 1. */
  itemSets() { return this.cache('itemsets', () => R.itemSets(this.pr.data)); }

  /** Bank 1 layout (dbewlayout.js, as the builder computes it). */
  layout() { return this.cache('layout', () => L.layout(this.pr.data, { am: this.am || L.AM_ESTIMATE, resolve: (r) => this.resolve(r) })); }

  /** All problems: [{level, msg, at}] (project validate, then builder-level checks). */
  problems() {
    return this.cache('problems', () => {
      const errs = P.validate(this.pr.data).map((msg) => ({ level: 'error', msg, at: locate(msg) }));
      if (errs.length) return errs;
      let lay = null;
      try { lay = this.layout(); } catch { /* reported by checks */ }
      return L.checks(this.pr.data, { am: this.am || L.AM_ESTIMATE, resolve: (r) => this.resolve(r) }, lay)
        .map((c) => ({ ...c, at: c.at || locate(c.msg) }));
    });
  }

  // ------------------------------------------------------------------ map tab

  selectMap(id, camToStart = true) {
    this.mapId = id;
    if (!id) { this.sel.resize(1, 1); this.notify('select'); return; }
    const d = this.cells(id);
    this.sel.resize(d.w, d.h);
    if (camToStart) {
      const st = this.pr.data.maps[id].start || [0, 0];
      this.cam = { x: st[0], y: st[1], v: Math.max(0, M.DIRS.indexOf(this.pr.data.maps[id].dir)) };
    }
    this.notify('select'); this.notify('camera');
  }

  /** Tile names of the current map's tile set in index order (the palette; digit keys 1-9 = the first nine). */
  palette(id = this.mapId) {
    const ts = this.pr.data.tilesets?.[this.pr.data.maps[id]?.tileset] || {};
    return Object.keys(ts).sort((a, b) => (ts[a].index ?? 0) - (ts[b].index ?? 0));
  }

  /** Change cells of the current map (Map index -> cell value, or fn(cell, index) -> cell for the selection): one undo step. */
  setCells(changes, label = 'edit cells') {
    const id = this.mapId;
    if (typeof changes === 'function') {
      const d = this.cells(id), f = changes;
      changes = new Map(this.sel.list().map((i) => [i, f(structuredClone(d.cells[i]), i)]));
    }
    if (!changes.size) return;
    const r = C.apply(this.pr.data.maps[id], changes);
    this.pr.transaction(label, () => { for (const k of ['tiles', 'legend', 'events', 'marks']) this.pr.set(['maps', id, k], r[k]); });
  }

  /** Seen bits of a map for the automap (content bit 6), kept while walking. */
  seenOf(id = this.mapId) {
    const m = this.mapObj(id);
    let s = this.seen.get(id);
    if (!s || s.length !== m.content.length) { s = new Uint8Array(m.content.length); this.seen.set(id, s); }
    return s;
  }
}

/** Place of a message (map / tile set / text / flag / item): {map, x, y} | {map, event} | {tileset, tile} | {text} | {flag} | {item} | {map} | null. */
export function locate(msg) {
  let m = /^maps\.([A-Za-z0-9_-]+)/.exec(msg);
  if (m) {
    const at = { map: m[1] };
    const ev = /^maps\.[A-Za-z0-9_-]+\.events\[(\d+)\]/.exec(msg);
    if (ev) { at.event = +ev[1] - 1; return at; }
    const rc = /row (\d+), column (\d+)/.exec(msg);
    if (rc) { at.y = +rc[1] - 1; at.x = +rc[2] - 1; }
    const c = /cell (\d+)/.exec(msg);
    if (!rc && c) at.cell = +c[1];
    return at;
  }
  m = /^tilesets\.([A-Za-z0-9_-]+)(?:\.([A-Za-z0-9_-]+))?/.exec(msg);
  if (m) return { tileset: m[1], tile: m[2] || null };
  m = /^(texts|flags)\.([A-Za-z0-9_-]+)/.exec(msg);
  if (m) return m[1] === 'texts' ? { text: m[2] } : { flag: m[2] };
  m = /^items\.([A-Za-z0-9_-]+)/.exec(msg);
  if (m) return { item: m[1] };
  if (/^game\.item_fields/.test(msg)) return { item: null };
  m = /^sprites\.([A-Za-z0-9_-]+)/.exec(msg);
  if (m) return null;
  return null;
}
