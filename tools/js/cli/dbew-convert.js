#!/usr/bin/env node
// Converter: separate dbew game files (view.toml, dbemap map TOMLs, SW sprite TOMLs) -> one dbew game project
// (docs/specs/E1-dbew-editor.md 2.1, phase E0). Maps with identical tile tables share one tile set (U11).
//   node tools/js/cli/dbew-convert.js --out GAME.toml --view VIEW.toml --map ID=FILE.dmp:MAP.toml [--map ...]
//        [--sprite ID=SPRITES.toml] [--png ID=PATH] [--title T] [--start ID] [--program FILE.bas] [--disk STEM]
//        [--tilesets NAME,NAME...]
//   --map      level in level order (the first is index 0): map id, file name on the disk, source TOML
//   --sprite   sprite set (id = disk file stem ID.sw); its png path is rewritten relative to GAME.toml, or --png ID=PATH
//   --start    start map (default the first map); --tilesets: names of the tile sets in order of first use (default
//              "tiles", then the id of the first map using it)
// Comments of the sources are kept (moved to the matching place in the project; those of a shared tile set from the
// first map using it).
// The vector demo was converted on 2026-12-01 with (sources removed afterwards, see git history):
//   node tools/js/cli/dbew-convert.js --out demo-vector/game.toml --view demo-vector/view.toml
//        --map main=demo.dmp:demo-vector/map.toml --map up=up.dmp:demo-vector/map-up.toml
//        --map down=down.dmp:demo-vector/map-down.toml --sprite goblin=demo-vector/goblin.toml --png goblin=art/goblin.png
//        --title "vector demo" --program demo.bas --disk vector-demo --tilesets dungeon
// E2 upgrade of a project written before typed events (E0 / E1 raw events type / param):
//   node tools/js/cli/dbew-convert.js --e2 GAME.toml     (in place, comments kept; toE2 below)
// demo-vector/game.toml was upgraded on 2026-12-01 with it.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve, relative } from 'node:path';
import { parseToml } from '../core/io/toml.js';
import * as P from '../core/project.js';
import * as M from '../core/map.js';
import * as L from '../core/dbewlayout.js';
import * as R from '../core/dbewres.js';

const canon = (v) => (Array.isArray(v) ? `[${v.map(canon).join(',')}]`
  : v !== null && typeof v === 'object' ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(',')}}` : JSON.stringify(v));

/** Add the comments of src (paths mapped by fn; null drops) to dst. */
function moveComments(dst, src, fn) {
  for (const [k, v] of Object.entries(src)) {
    const p = fn(JSON.parse(k));
    if (!p) continue;
    const key = JSON.stringify(p), e = dst[key] || {};
    if (v.before) e.before = [...(e.before || []), ...v.before];
    if (v.after !== undefined) e.after = e.after === undefined ? v.after : `${e.after} ${v.after}`;
    dst[key] = e;
  }
}

/**
 * E2 upgrade (docs/specs/E1-dbew-editor.md 5.1) of project data with raw events (legend events and [[maps.ID.events]]
 * with type / param, as E0 / E1 wrote them): the level link pairs (type 128, param = link number, once in each of two
 * maps) become `link` events with the explicit target that dbewlayout.links() derived (the same rows as the former
 * DATA lines 650 ...); the E0 enemy events (type 1 "enemy") become placeholders `kind = "monster"` (not compiled until
 * E4; demo.bas never read them). Other raw types are an error. Returns the new data (input unchanged).
 */
export function toE2(data) {
  const p = structuredClone(data);
  const ids = P.mapIds(p);
  const raw = (id) => {                                 // map.js Map with the raw events of map id (legend + [[events]])
    const d = P.mapData(p, id);
    d.events = (p.maps[id].events || []).filter((e) => e.type !== undefined).map((e) => ({ at: e.at, type: e.type, param: e.param ?? 0 }));
    return M.loadsObject(d, `maps.${id}`);
  };
  const maps = ids.map((id) => [p.maps[id].file, raw(id)]);
  const rows = L.links(maps);
  const out = Object.fromEntries(ids.map((id) => [id, []]));
  for (const r of rows) {
    const w = maps[r.map][1].width, tw = maps[r.tmap][1].width;
    out[ids[r.map]].push({ at: [r.cell % w, Math.floor(r.cell / w)], kind: 'link', map: ids[r.tmap], to: [r.tcell % tw, Math.floor(r.tcell / tw)],
      dir: r.tdir === 255 ? 'keep' : 'NESW'[r.tdir], link: R.LINK_KINDS[r.kind] });
  }
  for (const id of ids) {
    const m = p.maps[id];
    for (const [ch, v] of Object.entries(m.legend || {})) {
      if (!v || typeof v !== 'object' || v.events === undefined) continue;
      if (v.events.some((e) => e.type !== 128 && e.type !== undefined)) throw new Error(`maps.${id}.legend ${ch}: raw event other than a level link (type 128)`);
      m.legend[ch] = v.item ? { tile: v.tile, item: v.item } : v.tile;
    }
    for (const e of m.events || []) {
      if (e.type === undefined) { out[id].push(e); continue; }
      if (e.type === 128) continue;                     // in rows already
      if (e.type !== 'enemy' && e.type !== M.EVENT_TYPES.enemy) throw new Error(`maps.${id}: raw event type ${e.type} at ${e.at}: no E2 kind`);
      out[id].push({ at: e.at, kind: 'monster', param: e.param ?? 0 });
    }
    if (out[id].length) m.events = out[id]; else delete m.events;
  }
  return p;
}

/** Build the project. opts: {out, view, maps: [{id, file, src}], sprites: [{id, src, png?}], title, start, program, disk, tilesets: [names]}. */
export function convert(opts) {
  const outDir = dirname(resolve(opts.out));
  const comments = {};
  const data = { format: P.FORMAT, version: P.VERSION, game: {} };
  const viewText = readFileSync(opts.view, 'utf8');
  if (opts.title) data.game.title = opts.title;
  data.game.start_map = opts.start || opts.maps[0].id;
  if (opts.program) data.game.program = opts.program;
  if (opts.disk) data.game.disk = opts.disk;
  data.view = parseToml(viewText);
  moveComments(comments, P.scanComments(viewText), (p) => ['view', ...p]);
  data.tilesets = {};
  data.maps = {};
  const sets = [];                                      // [canon, name]
  for (const { id, file, src } of opts.maps) {
    const text = readFileSync(src, 'utf8');
    const d = parseToml(text);
    const key = canon(d.tiles);
    let set = sets.find(([c]) => c === key), first = false;
    if (!set) {
      const name = opts.tilesets?.[sets.length] || (sets.length ? id : 'tiles');
      set = [key, name];
      sets.push(set);
      data.tilesets[name] = d.tiles;
      first = true;
    }
    const ts = set[1];
    const mp = d.map || {};
    const m = {};
    if (mp.name !== undefined && mp.name !== id) m.name = mp.name;
    Object.assign(m, { file, tileset: ts });
    for (const k of ['start', 'dir', 'outside']) if (mp[k] !== undefined) m[k] = mp[k];
    if (d.layers?.tiles !== undefined) m.tiles = d.layers.tiles;
    if (d.legend !== undefined) m.legend = d.legend;
    if (d.events !== undefined) m.events = d.events;
    if (d.marks !== undefined) m.marks = d.marks;
    data.maps[id] = m;
    moveComments(comments, P.scanComments(text), (p) => {
      const [h, ...r] = p;
      if (h === 'format' || h === 'version' || h === 'map' || h === 'layers') {
        return h === 'map' && r.length ? ['maps', id, ...r] : h === 'layers' && r.length ? ['maps', id, 'tiles'] : ['maps', id];
      }
      if (h === 'tiles') return first ? ['tilesets', ts, ...r] : null;
      return ['maps', id, h, ...r];                     // legend, events, marks
    });
  }
  if (opts.sprites?.length) data.sprites = {};
  for (const { id, src, png } of opts.sprites || []) {
    const text = readFileSync(src, 'utf8');
    const d = parseToml(text);
    const { view, name, ...sp } = d.sprite || {};
    if (name !== undefined && name !== id) sp.name = name;
    if (png) sp.png = png;
    else if (sp.png) sp.png = relative(outDir, resolve(dirname(src), sp.png));
    const s = {};
    if (sp.name !== undefined) s.name = sp.name;
    Object.assign(s, sp, { image: d.image || [] });
    data.sprites[id] = s;
    moveComments(comments, P.scanComments(text), (p) => {
      const [h, ...r] = p;
      if (h === 'sprite') return r[0] === 'view' ? null : ['sprites', id, ...r];
      if (h === 'image') return ['sprites', id, 'image', ...r];
      return ['sprites', id];
    });
  }
  comments[JSON.stringify(['format'])] = { before: [' dbew game project (docs/specs/E1-dbew-editor.md 2.1): everything of the game except pictures and',
    ' the BASIC program. Edited by the dbew editor or by hand; tools/js/core/project.js writes it (comments are kept).'] };
  const e2 = toE2(data);                                // typed events (E2)
  const text = P.toToml(e2, comments);
  P.parse(text, { src: opts.out });                     // validates
  return { data: e2, comments, text, tilesets: sets.map(([, n]) => n) };
}

if (process.argv[1] && import.meta.url === new URL(`file://${resolve(process.argv[1])}`).href) {
  const a = process.argv.slice(2);
  if (a[0] === '--e2') {                                // in-place E2 upgrade of a project file
    const text = readFileSync(a[1], 'utf8');
    const { data, comments } = P.parseWithComments(text, { validate: false, src: a[1] });
    const neu = P.toToml(toE2(data), comments);
    P.parse(neu, { src: a[1] });
    writeFileSync(a[1], neu);
    console.log(`${a[1]}: events upgraded to E2`);
    process.exit(0);
  }
  const all = (k) => a.flatMap((x, i) => (x === k ? [a[i + 1]] : []));
  const one = (k) => all(k)[0];
  const kv = (s) => { const i = s.indexOf('='); return [s.slice(0, i), s.slice(i + 1)]; };
  const out = one('--out'), view = one('--view');
  if (!out || !view || !all('--map').length) {
    console.error('usage: dbew-convert.js --out GAME.toml --view VIEW.toml --map ID=FILE.dmp:MAP.toml ... [--sprite ID=SPRITES.toml] [--png ID=PATH] [--title T] [--start ID] [--program F] [--disk STEM] [--tilesets A,B]');
    process.exit(2);
  }
  const pngs = Object.fromEntries(all('--png').map(kv));
  const r = convert({
    out, view,
    maps: all('--map').map((s) => { const [id, rest] = kv(s); const i = rest.indexOf(':'); return { id, file: rest.slice(0, i), src: rest.slice(i + 1) }; }),
    sprites: all('--sprite').map((s) => { const [id, src] = kv(s); return { id, src, png: pngs[id] }; }),
    title: one('--title'), start: one('--start'), program: one('--program'), disk: one('--disk'),
    tilesets: one('--tilesets')?.split(','),
  });
  writeFileSync(out, r.text);
  console.log(`${out}: ${Object.keys(r.data.maps).length} maps, tile sets ${r.tilesets.join(', ')}, ${Object.keys(r.data.sprites || {}).length} sprite sets`);
}
