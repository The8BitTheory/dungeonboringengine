// Events, flags, texts, items of a dbew game project and the resource file game.res (docs/specs/E1-dbew-editor.md 5.1,
// phase E2; items 6.1, phase E3). No DOM, no fs. Used by project.js (validation, DMP event records), the builder (game.res), the editor and the
// tests (the model of wire/test/vice_demo.js reads the compiled arrays).
//
// Project file:
//   [texts.ID]  text = "..."        number = order in the file (from 0) = index of tx$()
//   [flags.ID]  start = false        number = order in the file = index of fl%() (0 off, 1 on)
//   [[maps.ID.events]]  at = [x, y], kind, trigger ("enter" | "use"), once, needs_flag, sets_flag (flag ids), and the
//                       fields of the kind (KINDS below; texts, flags, maps and items by id)
//   [items.ID]  name, kind (ITEM_KINDS), sprite (a [sprites.ID]), extra fields by name   number = order in the file + 1
//   [game] item_fields = [{ name, type = "int" | "text", default }]   extra field definitions of the items (U2)
// Compiled (the arrays RESFILL fills; template demo-vector/demo.bas):
//   tx$(n)      texts                       fl%(f)   flag start values
//   ev%(e, k)   e = global event number; k: 0 kind code (0 = disabled), 1 trigger (1 enter, 2 use), 2 once, 3 needs
//               flag (-1 none), 4 sets flag (-1 none), 5 map, 6 cell, 7 ... 10 p1 ... p4 (KINDS)
//   eo%(m)      first global event of map m (eo%(nm) = number of events)
//   ch%(c, k)   tile changes of switches / secret walls: 0 map, 1 cell, 2 tile A, 3 tile B (tile indices of the map)
//   ma$(m)      disk file of map m
//   in$(i)      name of item i (i = 1 ... ni; in$(0) = "")
//   it%(i, k)   item i; k: 0 kind code (ITEM_KINDS: 1 weapon ... 6 misc), 1 sprite set (-1 none), 2 ... the int extra fields
//   ix$(i, j)   item i: the text extra fields in their definition order (one empty column when there is none)
//   sa%(s)      bank 1 address of sprite set s (0 = not packed, e.g. a build without sprites)   sf$(s)  its disk file
// The DMP of a map keeps one event record per compiled event: type = kind code, param = local index (global =
// eo%(m) + local), so MOVE's P2 leads to the enter events of the new position without a search.
//
// game.res (PRG, load address = the bank 1 address the builder gives; position independent):
//   +0 "D" "R", +2 version 1, +3 n = number of arrays, +4 n entries of 5 bytes: name (2 bytes, BASIC 7 coding: integer
//   both bit 7, string the second), number of dimensions, max index 1, max index 2 (0 for one dimension); then the data
//   of each array in entry order: integer elements hi, lo in BASIC order (first index fastest); string elements
//   length, text bytes, 2 spare bytes (U16: BASIC 7 / Blitz! may write there). The fixed DIM line of the template reads
//   the max indices with PEEK (entry i at +4 + 5 i, max index 1 at +7 + 5 i).
import { rowsOf } from './mapcells.js';

/** Event kinds (spec 5.1): code (ev% k = 0) and the meaning of p1 ... p4. */
export const KINDS = Object.freeze({
  text: { code: 1, trigger: 'enter', fields: ['text'] },                                        // p1 text
  trap: { code: 2, trigger: 'enter', fields: ['damage', 'text'] },                              // p1 min, p2 max, p3 text
  teleport: { code: 3, trigger: 'enter', fields: ['map', 'to', 'dir'] },                        // p1 map, p2 cell, p3 dir (255 keep)
  link: { code: 4, trigger: 'enter', fixed: true, fields: ['map', 'to', 'dir', 'link'] },       // p1 map, p2 cell, p3 dir, p4 link kind
  switch: { code: 5, trigger: 'use', fields: ['changes', 'text'] },                             // p1 first change, p2 count, p3 text; toggles sets_flag
  secret: { code: 6, trigger: 'use', fixed: true, fields: ['changes', 'text'] },                // p1 first change, p2 count, p3 text
  lock: { code: 7, trigger: 'enter', fixed: true, fields: ['flag', 'item', 'consume', 'text'] }, // p1 flag needed (-1: item lock), p2 text when locked, p3 item (0: flag lock), p4 consume
  heal: { code: 8, trigger: 'use', fields: ['amount', 'text'] },                                // p1 amount, p2 text
  basic: { code: 9, trigger: 'enter', fields: ['number'] },                                     // p1 number n (the template calls its hook with bn = n)
  give: { code: 10, trigger: 'use', fields: ['item', 'text'] },                                 // p1 item, p2 text (E3)
  monster: { code: 0, placeholder: true, fields: ['param'] },                                   // E0 enemy events: kept, not compiled until E4
});
export const KIND_NAMES = Object.keys(KINDS);
export const TRIGGERS = Object.freeze({ enter: 1, use: 2 });
export const LINK_KINDS = Object.freeze(['stairs_down', 'stairs_up', 'ladder_down', 'ladder_up']);
export const DIRS = Object.freeze(['N', 'E', 'S', 'W', 'keep']);
const COMMON = ['at', 'kind', 'trigger', 'once', 'needs_flag', 'sets_flag'];
/** Limits (spec 8; one byte per max index in the game.res header, local event index = DMP param byte). */
export const RLIMITS = Object.freeze({ eventsPerMap: 255, events: 256, texts: 256, flags: 256, changes: 256, maps: 255, perCell: 8, locksPerMap: 8, textLen: 255, items: 63, itemFields: 32, spriteSets: 8 });
/** Order and BASIC names of the arrays in game.res (E3 appended in$ it% ix$ sa% sf$: entries 6 ... 10). */
export const ARRAYS = Object.freeze([['tx', '$', 1], ['fl', '%', 1], ['ev', '%', 2], ['eo', '%', 1], ['ch', '%', 2], ['ma', '$', 1],
  ['in', '$', 1], ['it', '%', 2], ['ix', '$', 2], ['sa', '%', 1], ['sf', '$', 1]]);
export const EV_FIELDS = 11, CH_FIELDS = 4;
/** Item kinds (E3): code = index + 1 (it%(i, 0); 0 = no item). */
export const ITEM_KINDS = Object.freeze(['weapon', 'armour', 'consumable', 'key', 'quest', 'misc']);
/** Fixed keys of an [items.ID] table and the fixed columns of it%() before the int extra fields. */
export const ITEM_KEYS = Object.freeze(['name', 'kind', 'sprite']);
export const IT_FIXED = 2;
export const FIELD_TYPES = Object.freeze(['int', 'text']);
const FIELD_NAME = /^[a-z][a-z0-9_]*$/;
export const RES_MAGIC = [0x44, 0x52], RES_VERSION = 1;

const isTable = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const isInt = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const ids = (t) => (isTable(t) ? Object.keys(t) : []);
const isCell = (a) => Array.isArray(a) && a.length === 2 && a.every((v) => Number.isInteger(v));

// ---------------------------------------------------------------------------------------------- texts

/** Screen codes of a text for VMP with the template font (character code n = glyph n - 32: capitals 65 ... 90, digits and
 *  punctuation 32 ... 63, @ [ ]): letters of either case become capitals. Returns null if a character cannot be shown. */
export function petText(s) {
  const out = [];
  for (const ch of String(s)) {
    let c = ch.charCodeAt(0);
    if (ch.length !== 1) return null;
    if (c >= 97 && c <= 122) c -= 32;
    if (!((c >= 32 && c <= 93 && c !== 92))) return null;
    out.push(c);
  }
  return out;
}

/** PETSCII of a disk file name as a BASIC 7 string literal of the listing gives it (lowercase -> $41 ...). */
export function petName(s) {
  return [...String(s)].map((ch) => {
    const c = ch.charCodeAt(0);
    if (c >= 97 && c <= 122) return c - 32;
    if (c >= 65 && c <= 90) return c + 128;
    return c;
  });
}

// ---------------------------------------------------------------------------------------------- validation

/** Width and height of map record rec (from its grid text). */
export function mapSize(rec) {
  const rows = rowsOf(rec?.tiles);
  return { w: rows.length ? rows[0].length : 0, h: rows.length };
}

/** Problems of texts, flags and events of project p (plain data), as readable messages appended to errs. */
export function validateEvents(p, errs = []) {
  const e = (m) => errs.push(m);
  const texts = isTable(p.texts) ? p.texts : {}, flags = isTable(p.flags) ? p.flags : {}, maps = isTable(p.maps) ? p.maps : {};
  for (const [id, t] of Object.entries(texts)) {
    if (!isTable(t)) continue;
    for (const k of Object.keys(t)) if (k !== 'text') e(`texts.${id}: unknown key ${JSON.stringify(k)}`);
    if (typeof t.text !== 'string') { e(`texts.${id}.text missing`); continue; }
    if (t.text.length > RLIMITS.textLen) e(`texts.${id}: ${t.text.length} characters (at most ${RLIMITS.textLen})`);
    const bad = [...t.text].find((c) => petText(c) === null);
    if (bad !== undefined) e(`texts.${id}: character ${JSON.stringify(bad)} cannot be shown (letters, digits, space and ! " # $ % & ' ( ) * + , - . / : ; < = > ? @ [ ])`);
  }
  for (const [id, f] of Object.entries(flags)) {
    if (!isTable(f)) continue;
    for (const k of Object.keys(f)) if (k !== 'start') e(`flags.${id}: unknown key ${JSON.stringify(k)}`);
    if (f.start !== undefined && typeof f.start !== 'boolean') e(`flags.${id}.start: true or false expected`);
  }
  if (Object.keys(texts).length > RLIMITS.texts) e(`${Object.keys(texts).length} texts (at most ${RLIMITS.texts})`);
  if (Object.keys(flags).length > RLIMITS.flags) e(`${Object.keys(flags).length} flags (at most ${RLIMITS.flags})`);
  const tilesOf = (mid) => p.tilesets?.[maps[mid]?.tileset] || {};
  for (const [mid, m] of Object.entries(maps)) {
    if (!isTable(m)) continue;
    for (const [ch, v] of Object.entries(isTable(m.legend) ? m.legend : {})) {
      if (isTable(v) && v.events !== undefined) e(`maps.${mid}.legend ${JSON.stringify(ch)}: events in the legend are not used any more (E2: [[maps.${mid}.events]] with a kind; convert with dbew-convert.js --e2)`);
    }
    if (m.events === undefined) continue;
    if (!Array.isArray(m.events)) { e(`maps.${mid}.events must be an array of tables`); continue; }
    const { w, h } = mapSize(m);
    let n = 0;
    m.events.forEach((ev, i) => {
      const where = `maps.${mid}.events[${i + 1}]`;
      if (!isTable(ev)) { e(`${where} must be a table`); return; }
      if (ev.type !== undefined || ev.param !== undefined && ev.kind !== 'monster') {
        e(`${where}: raw event (type / param) is not used any more (E2: kind; convert with dbew-convert.js --e2)`);
        return;
      }
      const K = KINDS[ev.kind];
      if (!K) { e(`${where}: unknown kind ${JSON.stringify(ev.kind)} (${KIND_NAMES.join(', ')})`); return; }
      if (!K.placeholder) n++;
      for (const k of Object.keys(ev)) if (!COMMON.includes(k) && !K.fields.includes(k)) e(`${where}: unknown key ${JSON.stringify(k)} for kind ${ev.kind}`);
      if (!isCell(ev.at) || !isInt(ev.at[0], 0, w - 1) || !isInt(ev.at[1], 0, h - 1)) e(`${where}: at = [x, y] inside the map (${w} x ${h}) expected`);
      if (K.placeholder) {
        if (ev.param !== undefined && !isInt(ev.param, 0, 255)) e(`${where}.param: 0 ... 255 expected`);
        return;
      }
      if (ev.trigger !== undefined && !has(TRIGGERS, ev.trigger)) e(`${where}.trigger ${JSON.stringify(ev.trigger)}: "enter" or "use" expected`);
      if (K.fixed && ev.trigger !== undefined && ev.trigger !== K.trigger) e(`${where}: a ${ev.kind} event has trigger "${K.trigger}"`);
      if (ev.once !== undefined && typeof ev.once !== 'boolean') e(`${where}.once: true or false expected`);
      for (const k of ['needs_flag', 'sets_flag']) {
        if (ev[k] === undefined || ev[k] === '') continue;
        if (!has(flags, ev[k])) e(`${where}.${k}: unknown flag ${JSON.stringify(ev[k])}`);
      }
      if (ev.kind === 'lock' && (ev.once || ev.needs_flag || ev.sets_flag)) e(`${where}: a lock takes no once / needs_flag / sets_flag (it blocks while its flag is off or the item is missing)`);
      const item = (k) => {
        if (ev[k] === undefined || ev[k] === '') { e(`${where}.${k} missing (item id)`); return; }
        if (!has(isTable(p.items) ? p.items : {}, ev[k])) e(`${where}.${k}: unknown item ${JSON.stringify(ev[k])}`);
      };
      if (ev.kind === 'switch' && !ev.sets_flag) e(`${where}: a switch needs sets_flag (the flag it toggles; the changes follow it)`);
      const text = (k, opt) => {
        if (ev[k] === undefined || ev[k] === '') { if (!opt) e(`${where}.${k} missing (text id)`); return; }
        if (!has(texts, ev[k])) e(`${where}.${k}: unknown text ${JSON.stringify(ev[k])}`);
      };
      const target = () => {
        const tm = ev.map === undefined ? mid : ev.map;
        if (!has(maps, tm)) { e(`${where}.map: unknown map ${JSON.stringify(tm)}`); return; }
        const s = mapSize(maps[tm]);
        if (!isCell(ev.to) || !isInt(ev.to[0], 0, s.w - 1) || !isInt(ev.to[1], 0, s.h - 1)) e(`${where}.to = [x, y] inside map ${tm} (${s.w} x ${s.h}) expected`);
        if (ev.dir !== undefined && !DIRS.includes(ev.dir)) e(`${where}.dir ${JSON.stringify(ev.dir)}: N, E, S, W or keep expected`);
      };
      switch (ev.kind) {
        case 'text': text('text', false); break;
        case 'trap':
          if (!(Array.isArray(ev.damage) && ev.damage.length === 2 && isInt(ev.damage[0], 0, 255) && isInt(ev.damage[1], ev.damage[0], 255))) e(`${where}.damage = [min, max] (0 ... 255, min <= max) expected`);
          text('text', true); break;
        case 'teleport': target(); break;
        case 'link':
          target();
          if (ev.map === undefined) e(`${where}.map missing (target map of the link)`);
          if (!LINK_KINDS.includes(ev.link)) e(`${where}.link ${JSON.stringify(ev.link)}: ${LINK_KINDS.join(', ')} expected`);
          break;
        case 'switch': case 'secret': {
          text('text', true);
          if (ev.changes === undefined && ev.kind === 'switch') break;   // a switch may only toggle its flag
          if (!Array.isArray(ev.changes) || !ev.changes.length) { e(`${where}.changes: list of { map, at, tiles = [A, B] } expected`); break; }
          ev.changes.forEach((c, j) => {
            const cw = `${where}.changes[${j + 1}]`;
            if (!isTable(c)) { e(`${cw} must be a table`); return; }
            for (const k of Object.keys(c)) if (!['map', 'at', 'tiles'].includes(k)) e(`${cw}: unknown key ${JSON.stringify(k)}`);
            const tm = c.map === undefined ? mid : c.map;
            if (!has(maps, tm)) { e(`${cw}.map: unknown map ${JSON.stringify(tm)}`); return; }
            const s = mapSize(maps[tm]);
            if (!isCell(c.at) || !isInt(c.at[0], 0, s.w - 1) || !isInt(c.at[1], 0, s.h - 1)) e(`${cw}.at = [x, y] inside map ${tm} expected`);
            const ts = tilesOf(tm);
            if (!(Array.isArray(c.tiles) && c.tiles.length === 2)) e(`${cw}.tiles = [A, B] (tile names) expected`);
            else for (const t of c.tiles) if (!has(ts, t)) e(`${cw}.tiles: unknown tile ${JSON.stringify(t)} (tile set ${maps[tm].tileset})`);
          });
          break;
        }
        case 'lock':
          if (ev.item !== undefined && ev.item !== '') {
            if (ev.flag !== undefined && ev.flag !== '') e(`${where}: a lock needs a flag or an item, not both`);
            item('item');
            if (ev.consume !== undefined && typeof ev.consume !== 'boolean') e(`${where}.consume: true or false expected`);
          } else {
            if (!has(flags, ev.flag)) e(`${where}.flag: unknown flag ${JSON.stringify(ev.flag)}`);
            if (ev.consume !== undefined) e(`${where}.consume: only for a lock by item`);
          }
          text('text', true); break;
        case 'give': item('item'); text('text', true); break;
        case 'heal':
          if (!isInt(ev.amount, 0, 255)) e(`${where}.amount: 0 ... 255 expected`);
          text('text', true); break;
        case 'basic':
          if (!isInt(ev.number, 0, 255)) e(`${where}.number: 0 ... 255 expected`);
          break;
        default:
      }
    });
    if (n > RLIMITS.eventsPerMap) e(`maps.${mid}: ${n} events (at most ${RLIMITS.eventsPerMap} per map)`);
  }
  return errs;
}

/** Extra field definitions of the items: [{name, type, default}] ([] when none or invalid). */
export function itemFields(p) {
  const f = p?.game?.item_fields;
  return Array.isArray(f) ? f.filter((d) => isTable(d) && typeof d.name === 'string') : [];
}

/** Default value of an extra field definition (int 0, text ""). */
export const fieldDefault = (d) => (d.default !== undefined ? d.default : d.type === 'text' ? '' : 0);

/** Item number (content byte bits 0-5) of item id (1 ... ; 0 = none or unknown). */
export function itemNumber(p, id) {
  if (id === undefined || id === '' || id === 0) return 0;
  return ids(p.items).indexOf(id) + 1;
}

/** ITEMSET table of project p as the template sets it (demo.bas line 224: DITEM i, it%(i,1) + 1): [64] item number ->
 *  sprite set + 1 (0 = none); for the scene of wire.js render (editor preview, test model). */
export function itemSets(p) {
  const out = new Array(64).fill(0), spr = ids(p.sprites);
  ids(p.items).forEach((id, n) => { if (n < 63) out[n + 1] = spr.indexOf(p.items[id]?.sprite) + 1; });
  return out;
}

const fieldOk = (d, v) => (d.type === 'int' ? isInt(v, -32768, 32767) : typeof v === 'string' && v.length <= RLIMITS.textLen && [...v].every((c) => petText(c) !== null));

/** Problems of the items and their extra field definitions of project p (plain data), appended to errs. */
export function validateItems(p, errs = []) {
  const e = (m) => errs.push(m);
  const items = isTable(p.items) ? p.items : {}, sprites = isTable(p.sprites) ? p.sprites : {};
  const defs = p.game?.item_fields;
  const names = new Set();
  if (defs !== undefined) {
    if (!Array.isArray(defs)) e('game.item_fields: list of { name, type = "int" | "text", default } expected');
    else {
      if (defs.length > RLIMITS.itemFields) e(`game.item_fields: ${defs.length} fields (at most ${RLIMITS.itemFields})`);
      defs.forEach((d, i) => {
        const w = `game.item_fields[${i + 1}]`;
        if (!isTable(d)) { e(`${w} must be a table`); return; }
        for (const k of Object.keys(d)) if (!['name', 'type', 'default'].includes(k)) e(`${w}: unknown key ${JSON.stringify(k)}`);
        if (typeof d.name !== 'string' || !FIELD_NAME.test(d.name)) { e(`${w}.name: lower case letters, digits and _ expected (starting with a letter)`); return; }
        if (ITEM_KEYS.includes(d.name)) e(`${w}.name ${JSON.stringify(d.name)}: a fixed field of the items`);
        if (names.has(d.name)) e(`${w}.name ${JSON.stringify(d.name)}: duplicate`);
        names.add(d.name);
        if (!FIELD_TYPES.includes(d.type)) { e(`${w}.type: "int" or "text" expected`); return; }
        if (d.default !== undefined && !fieldOk(d, d.default)) e(`${w}.default: ${d.type === 'int' ? 'integer -32768 ... 32767' : 'text (letters, digits, space, punctuation of the font; at most 255)'} expected`);
      });
    }
  }
  const defOf = new Map(itemFields(p).map((d) => [d.name, d]));
  const n = Object.keys(items).length;
  if (n > RLIMITS.items) e(`${n} items (at most ${RLIMITS.items}: item numbers 1 ... 63 of the content byte)`);
  for (const [id, it] of Object.entries(items)) {
    if (!isTable(it)) continue;
    const w = `items.${id}`;
    for (const [k, v] of Object.entries(it)) {
      if (ITEM_KEYS.includes(k)) continue;
      const d = defOf.get(k);
      if (!d) { e(`${w}: unknown key ${JSON.stringify(k)} (no such extra field in game.item_fields)`); continue; }
      if (!fieldOk(d, v)) e(`${w}.${k}: ${d.type === 'int' ? 'integer -32768 ... 32767' : 'text (letters, digits, space, punctuation of the font; at most 255)'} expected`);
    }
    if (it.name !== undefined) {
      if (typeof it.name !== 'string') e(`${w}.name: text expected`);
      else {
        if (it.name.length > RLIMITS.textLen) e(`${w}.name: ${it.name.length} characters (at most ${RLIMITS.textLen})`);
        const bad = [...it.name].find((c) => petText(c) === null);
        if (bad !== undefined) e(`${w}.name: character ${JSON.stringify(bad)} cannot be shown`);
      }
    }
    if (!ITEM_KINDS.includes(it.kind)) e(`${w}.kind ${JSON.stringify(it.kind)}: ${ITEM_KINDS.join(', ')} expected`);
    if (it.sprite !== undefined && it.sprite !== '' && !has(sprites, it.sprite)) e(`${w}.sprite: unknown sprite set ${JSON.stringify(it.sprite)}`);
  }
  return errs;
}

// ---------------------------------------------------------------------------------------------- compile


/** The compiled events of map record m (placeholders skipped), in file order: [{ev, i}] (i = index in m.events). */
export function compiledEvents(m) {
  return (Array.isArray(m?.events) ? m.events : []).map((ev, i) => ({ ev, i })).filter(({ ev }) => isTable(ev) && KINDS[ev.kind] && !KINDS[ev.kind].placeholder);
}

/** DMP event records of map id: [{at, type, param}] (type = kind code, param = local index); invalid events skipped. */
export function dmpEvents(p, id) {
  const m = p.maps?.[id];
  return compiledEvents(m).filter(({ ev }) => isCell(ev.at)).map(({ ev }, local) => ({ at: ev.at.slice(), type: KINDS[ev.kind].code, param: local }));
}

/** Tile index (DMP tile table) of tile name t in the tile set ts (as map.js numbers them: index field, else file order). */
function tileIndex(ts, t) {
  const names = Object.keys(ts || {});
  if (names.length && names.every((n) => ts[n].index !== undefined)) return ts[t]?.index ?? -1;
  return names.indexOf(t);
}

/**
 * Compile texts, flags, events and items of a valid project p. spriteAt: {sprite id: bank 1 address} (the layout of
 * the builder; sets not given get 0). Returns {texts: [id], flags: [id], maps: [id], items: [id], sprites: [id], events:
 * [{map, local, id: 'maps.M.events[i]', kind, row: [11 values]}], eo: [first per map ..., total], changes: [[4]],
 * arrays: {tx, fl, ev, eo, ch, ma, in, it, ix, sa, sf} (values in index order; ev / ch / it / ix as rows), problems:
 * [{level, msg, at}]}.
 */
export function compile(p, { spriteAt = {} } = {}) {
  const texts = ids(p.texts), flags = ids(p.flags), maps = ids(p.maps), items = ids(p.items), sprites = ids(p.sprites);
  const ii = (id) => (id === undefined || id === '' ? 0 : items.indexOf(id) + 1);
  const ti = (id) => (id === undefined || id === '' ? -1 : texts.indexOf(id));
  const fi = (id) => (id === undefined || id === '' ? -1 : flags.indexOf(id));
  const mi = (id) => maps.indexOf(id);
  const problems = [];
  const warn = (msg, at = null) => problems.push({ level: 'warning', msg, at });
  const error = (msg, at = null) => problems.push({ level: 'error', msg, at });
  const events = [], changes = [], eo = [];
  maps.forEach((mid, m) => {
    const rec = p.maps[mid];
    const w = mapSize(rec).w;
    eo.push(events.length);
    const list = compiledEvents(rec);
    const perCell = new Map();
    let locks = 0;
    list.forEach(({ ev, i }, local) => {
      const K = KINDS[ev.kind];
      const cell = ev.at[1] * w + ev.at[0];
      perCell.set(cell, (perCell.get(cell) || 0) + 1);
      const trig = TRIGGERS[ev.trigger || K.trigger];
      const pp = [0, 0, 0, 0];
      const target = () => {
        const tm = ev.map === undefined ? mid : ev.map;
        const tw = mapSize(p.maps[tm]).w;
        pp[0] = mi(tm); pp[1] = ev.to[1] * tw + ev.to[0];
        pp[2] = ev.dir === undefined || ev.dir === 'keep' ? 255 : 'NESW'.indexOf(ev.dir);
      };
      const chg = () => {
        const list = ev.changes || [];
        pp[0] = changes.length; pp[1] = list.length;
        for (const c of list) {
          const tm = c.map === undefined ? mid : c.map;
          const ts = p.tilesets?.[p.maps[tm].tileset];
          changes.push([mi(tm), c.at[1] * mapSize(p.maps[tm]).w + c.at[0], tileIndex(ts, c.tiles[0]), tileIndex(ts, c.tiles[1])]);
        }
        pp[2] = ti(ev.text);
      };
      switch (ev.kind) {
        case 'text': pp[0] = ti(ev.text); break;
        case 'trap': pp[0] = ev.damage[0]; pp[1] = ev.damage[1]; pp[2] = ti(ev.text); break;
        case 'teleport': target(); break;
        case 'link': target(); pp[3] = LINK_KINDS.indexOf(ev.link); break;
        case 'switch': case 'secret': chg(); break;
        case 'lock': pp[0] = fi(ev.flag); pp[1] = ti(ev.text); pp[2] = ii(ev.item); pp[3] = ev.item && ev.consume ? 1 : 0; locks++; break;
        case 'give': pp[0] = ii(ev.item); pp[1] = ti(ev.text); break;
        case 'heal': pp[0] = ev.amount; pp[1] = ti(ev.text); break;
        case 'basic': pp[0] = ev.number; break;
        default:
      }
      events.push({ map: m, mapId: mid, local, index: i, kind: ev.kind, row: [K.code, trig, ev.once ? 1 : 0, fi(ev.needs_flag), fi(ev.sets_flag), m, cell, ...pp] });
    });
    for (const [c, n] of perCell) if (n > RLIMITS.perCell) error(`maps.${mid}: ${n} events on cell ${c % w},${Math.floor(c / w)} (the template takes at most ${RLIMITS.perCell})`, { map: mid, x: c % w, y: Math.floor(c / w) });
    if (locks > RLIMITS.locksPerMap) error(`maps.${mid}: ${locks} locks (the template takes at most ${RLIMITS.locksPerMap} per map)`, { map: mid });
  });
  eo.push(events.length);
  if (events.length > RLIMITS.events) error(`${events.length} events in all (game.res takes at most ${RLIMITS.events})`);
  if (changes.length > RLIMITS.changes) error(`${changes.length} tile changes in all (at most ${RLIMITS.changes})`);
  if (maps.length > RLIMITS.maps) error(`${maps.length} maps (at most ${RLIMITS.maps})`);
  const used = new Set(events.flatMap((ev) => [ev.row[3], ev.row[4], ev.kind === 'lock' ? ev.row[7] : -1]).filter((f) => f >= 0));
  flags.forEach((f, i) => { if (!used.has(i)) warn(`flags.${f}: not used by any event`, { flag: f }); });
  const defs = itemFields(p), intF = defs.filter((d) => d.type === 'int'), txtF = defs.filter((d) => d.type === 'text');
  const val = (it, d) => (it && it[d.name] !== undefined ? it[d.name] : fieldDefault(d));
  const arrays = {
    tx: texts.map((id) => String(p.texts[id].text)),
    fl: flags.map((id) => (p.flags[id]?.start ? 1 : 0)),
    ev: events.map((ev) => ev.row),
    eo,
    ch: changes,
    ma: maps.map((id) => String(p.maps[id].file)),
    in: ['', ...items.map((id) => String(p.items[id]?.name ?? id))],
    it: [[0, -1, ...intF.map(() => 0)], ...items.map((id) => {
      const it = p.items[id] || {};
      return [ITEM_KINDS.indexOf(it.kind) + 1, it.sprite ? sprites.indexOf(it.sprite) : -1, ...intF.map((d) => val(it, d))];
    })],
    ix: [txtF.map(() => ''), ...items.map((id) => txtF.map((d) => String(val(p.items[id], d))))],
    sa: sprites.map((id) => spriteAt[id] || 0),
    sf: sprites.map((id) => `${id}.sw`),
  };
  return { texts, flags, maps, items, sprites, events, eo, changes, arrays, problems };
}

/** BASIC 7 name bytes of array name nm (2 letters) and type ('%' integer, '$' string). */
export function basicName(nm, type) {
  const a = nm.toUpperCase().charCodeAt(0), b = nm.length > 1 ? nm.toUpperCase().charCodeAt(1) : 0;
  return type === '%' ? [a | 0x80, b | 0x80] : type === '$' ? [a, b | 0x80] : [a, b];
}

/** Max indices [d1, d2] of the arrays (a dimension with no elements still gets one, max index 0). */
export function dims(c) {
  const a = c.arrays;
  const mx = (n) => Math.max(n - 1, 0);
  const ni = a.in.length - 1, nx = a.ix[0].length;
  return { tx: [mx(a.tx.length), 0], fl: [mx(a.fl.length), 0], ev: [mx(a.ev.length), EV_FIELDS - 1], eo: [a.eo.length - 1, 0], ch: [mx(a.ch.length), CH_FIELDS - 1], ma: [mx(a.ma.length), 0],
    in: [ni, 0], it: [ni, a.it[0].length - 1], ix: [ni, mx(nx)], sa: [mx(a.sa.length), 0], sf: [mx(a.sf.length), 0] };
}

/** game.res content (without the load address) of a compile() result. */
export function resBytes(c) {
  const d = dims(c), a = c.arrays;
  const out = [...RES_MAGIC, RES_VERSION, ARRAYS.length];
  for (const [nm, type, nd] of ARRAYS) out.push(...basicName(nm, type), nd, d[nm][0], d[nm][1]);
  const int16 = (v) => { const u = v & 0xFFFF; out.push(u >> 8, u & 255); };
  for (const [nm, type, nd] of ARRAYS) {
    const [m1, m2] = d[nm];
    if (type === '%') {
      const rows = nd === 1 ? a[nm].map((v) => [v]) : a[nm];
      for (let k = 0; k <= m2; k++) for (let i = 0; i <= m1; i++) int16(rows[i] ? rows[i][k] : 0);   // first index fastest
    } else {
      const rows = nd === 1 ? a[nm].map((v) => [v]) : a[nm];
      for (let k = 0; k <= m2; k++) {
        for (let i = 0; i <= m1; i++) {                 // first index fastest (2 dimensions: ix$)
          const s = (rows[i] && rows[i][k]) ?? '';
          const b = nm === 'ma' || nm === 'sf' ? petName(s) : (petText(s) || []);
          out.push(b.length, ...b, 0, 0);
        }
      }
    }
  }
  return Uint8Array.from(out);
}

/** game.res as a PRG with load address load. */
export function resPrg(c, load) {
  const b = resBytes(c);
  const out = new Uint8Array(b.length + 2);
  out[0] = load & 255; out[1] = load >> 8;
  out.set(b, 2);
  return out;
}

/** BASIC variable memory of the arrays (bank 1, below $2000): bytes (header + elements; strings point into game.res). */
export function arrayBytes(c) {
  const d = dims(c);
  let n = 0;
  for (const [nm, type, nd] of ARRAYS) {
    const el = (d[nm][0] + 1) * (nd === 2 ? d[nm][1] + 1 : 1);
    n += 5 + 2 * nd + (type === '%' ? 2 : 3) * el;
  }
  return n;
}

/** Usage of texts / flags / maps / items by the events of project p: [path] (paths into p, for Project.usedBy / rename). */
export function eventRefs(p, kind, id) {
  const res = [];
  for (const [mid, m] of Object.entries(isTable(p.maps) ? p.maps : {})) {
    (Array.isArray(m?.events) ? m.events : []).forEach((ev, i) => {
      if (!isTable(ev)) return;
      const at = (...k) => res.push(['maps', mid, 'events', i, ...k]);
      if (kind === 'text' && ev.text === id) at('text');
      if (kind === 'item' && (ev.kind === 'lock' || ev.kind === 'give') && ev.item === id) at('item');
      if (kind === 'flag') {
        if (ev.needs_flag === id) at('needs_flag');
        if (ev.sets_flag === id) at('sets_flag');
        if (ev.kind === 'lock' && ev.flag === id) at('flag');
      }
      if (kind === 'map') {
        if (ev.map === id && (ev.kind === 'teleport' || ev.kind === 'link')) at('map');
        (Array.isArray(ev.changes) ? ev.changes : []).forEach((c, j) => { if (isTable(c) && c.map === id) at('changes', j, 'map'); });
      }
    });
  }
  return res;
}
