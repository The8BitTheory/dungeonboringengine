// dbew editor (docs/specs/E1-dbew-editor.md, phases E1 / E2 / E3): shell. Opens a dbew game project (one TOML) from a folder
// (File System Access API, tools/web/js/fs.js; ?http=/&open=PATH: read-only over HTTP for tests), tabs, keys, save,
// undo / redo, the test hook (?test=edit) of tools/dbew-editor/smoke.sh.
import { Project as Folder, HttpProject } from '../../web/js/fs.js';
import * as P from '../../js/core/project.js';
import * as C from '../../js/core/mapcells.js';
import { State } from './state.js';
import { Grid } from './grid.js';
import { Inspector } from './inspector.js';
import { View } from './view.js';
import { Tiles } from './tiles.js';
import { Problems } from './problems.js';
import { Records } from './records.js';
import { Items } from './items.js';
import { el } from './ui.js';

const $ = (id) => document.getElementById(id);
const st = new State();
let view;

export function status(msg, err = false) {
  const s = $('status');
  s.textContent = msg;
  s.classList.toggle('err', err);
}

function showTab(tab) {
  st.tab = tab;
  for (const b of document.querySelectorAll('#tabs [role=tab]')) b.setAttribute('aria-selected', String(b.dataset.tab === tab));
  for (const s of document.querySelectorAll('main > section.panel')) s.hidden = s.id !== `tab-${tab}`;
  st.notify('tab');
}

/** Jump to the place of a problem / an "edit tile" request / a user of a text or flag. */
function jump(at) {
  if (at.item !== undefined && at.map === undefined) {   // E3: an item (or the extra field definitions)
    if (at.item) st.sel_item = at.item;
    showTab('items');
    return;
  }
  if (at.text !== undefined || at.flag !== undefined) {
    if (at.text !== undefined) st.sel_text = at.text; else st.sel_flag = at.flag;
    showTab(at.text !== undefined ? 'texts' : 'flags');
    return;
  }
  if (at.map && at.event !== undefined) {               // an event of a map: its cell
    const ev = st.pr.data.maps?.[at.map]?.events?.[at.event];
    if (ev && Array.isArray(ev.at)) at = { map: at.map, x: ev.at[0], y: ev.at[1] };
  }
  if (at.tileset !== undefined) {
    st.tileset = at.tileset; if (at.tile) st.tile = at.tile;
    showTab('tiles');
    return;
  }
  if (at.map && st.pr.data.maps?.[at.map]) {
    showTab('map');
    if (st.mapId !== at.map) st.selectMap(at.map, false);
    let cell = at.cell;
    if (at.x !== undefined) cell = at.y * st.cells().w + at.x;
    if (cell !== undefined && cell >= 0 && cell < st.sel.w * st.sel.h) { st.sel.click(cell); st.notify('select'); }
  }
}

/** Dirty marks per tab (maps / game -> Map, tile sets / view -> Tiles). */
function marks() {
  const d = st.pr.data, s = st.savedData || {};
  const ch = (k) => JSON.stringify(d[k]) !== JSON.stringify(s[k]);
  const dirty = { map: ch('maps') || ch('game'), tiles: ch('tilesets') || ch('view') || ch('sprites'), texts: ch('texts'), flags: ch('flags'), items: ch('items') || ch('game') };
  for (const b of document.querySelectorAll('#tabs [role=tab]')) b.classList.toggle('dirty', !!dirty[b.dataset.tab]);
  $('save').disabled = !st.dirty;
  $('undo').disabled = !st.pr.canUndo; $('redo').disabled = !st.pr.canRedo;
  document.title = `${st.dirty ? '* ' : ''}${st.path} · dbew editor`;
}

async function openProject(folder, path) {
  status(`opening ${path} …`);
  await st.open(folder, path);
  $('project').textContent = `${folder.name}/${path}${folder.writable ? '' : ' (read only: saving downloads the file)'}`;
  const n = P.validate(st.pr.data).length;
  status(`${path}: ${Object.keys(st.pr.data.maps || {}).length} maps, ${Object.keys(st.pr.data.tilesets || {}).length} tile sets${n ? `, ${n} errors` : ''}`);
}

/** dbew game projects of a folder (TOML files with format = "dbewgame"). */
async function projectsOf(folder) {
  const out = [];
  for (const f of await folder.list((p) => p.endsWith('.toml') && !p.startsWith('build/'))) {
    try { if (/^\s*format\s*=\s*"dbewgame"/m.test((await folder.readText(f)).slice(0, 4000))) out.push(f); } catch { /* unreadable */ }
  }
  return out;
}

async function openFolder(folder) {
  const games = await projectsOf(folder);
  const sel = $('games');
  sel.replaceChildren(...games.map((g) => el('option', { value: g }, g)));
  sel.hidden = games.length < 2;
  sel.onchange = () => openProject(folder, sel.value).catch((e) => status(e.message, true));
  if (!games.length) { status(`${folder.name}: no dbew game project (format = "dbewgame")`, true); return; }
  await openProject(folder, games[0]);
}

async function save() {
  if (!st.pr) return;
  try {
    await st.save();
    status(`saved ${st.path}${st.folder.writable ? '' : ' (download)'}`);
    marks();
  } catch (e) { status(`save: ${e.message}`, true); }
}

function undo(redo = false) {
  if (!st.pr) return;
  const ok = redo ? st.pr.redo() : st.pr.undo();
  status(ok ? (redo ? 'redo' : 'undo') : `nothing to ${redo ? 'redo' : 'undo'}`);
}

function onKey(e) {
  const k = e.key.toLowerCase(), ctrl = e.ctrlKey || e.metaKey;
  const inField = /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName || '');
  if (ctrl && k === 's') { e.preventDefault(); save(); return; }
  if (inField || !st.pr) return;
  if (ctrl && (k === 'z' || k === 'y')) { e.preventDefault(); undo(k === 'y' || e.shiftKey); return; }
  if (st.tab !== 'map' || !st.mapId) return;
  if (k === 'escape' && st.pick) { st.pick = null; st.notify('select'); return; }
  const d = st.cells();
  if (ctrl && k === 'a') { e.preventDefault(); st.sel.all(); st.notify('select'); return; }
  if (k === 'escape') { st.sel.none(); st.notify('select'); return; }
  if (ctrl && k === 'c') {
    st.clip = C.copy(d.cells, d.w, st.sel.cells);
    status(st.clip ? `copied ${st.sel.size} cells (${st.clip.w} × ${st.clip.h})` : 'nothing selected');
    return;
  }
  if (ctrl && k === 'v') {
    const a = st.sel.anchor ?? st.sel.list()[0];
    if (!st.clip || a === undefined || a === null) { status('nothing to paste (copy cells, click the target cell)'); return; }
    st.setCells(C.paste(st.clip, a % d.w, Math.floor(a / d.w), d.w, d.h), 'paste cells');
    status(`pasted ${st.clip.w} × ${st.clip.h} at ${a % d.w},${Math.floor(a / d.w)}`);
    return;
  }
  if (!ctrl && /^[1-9]$/.test(k) && st.sel.size) {
    const t = st.palette()[+k - 1];
    if (t) st.setCells((c) => { c.tile = t; return c; }, `tile ${t}`);
    return;
  }
  if (!ctrl && !e.altKey && view.key(k)) e.preventDefault();
}

async function init() {
  const mapTab = $('tab-map');
  const left = el('div', { class: 'mapleft' }), right = el('div', { class: 'mapright' });
  mapTab.append(left, right);
  new Grid(left, st);
  view = new View(right, st);
  new Inspector(right, st, { editTile: (ts, tile) => jump({ tileset: ts, tile }) });
  new Tiles($('tab-tiles'), st);
  new Records($('tab-texts'), st, 'text', { jump });
  new Records($('tab-flags'), st, 'flag', { jump });
  new Items($('tab-items'), st, { jump });
  new Problems($('bottom'), $('badge'), st, { jump });
  st.on((r) => { if (st.pr && (r.has('project') || r.has('open'))) marks(); });
  $('badge').onclick = () => $('bottom').scrollIntoView({ behavior: 'smooth' });
  for (const b of document.querySelectorAll('#tabs [role=tab]')) b.onclick = () => showTab(b.dataset.tab);
  $('undo').onclick = () => undo(); $('redo').onclick = () => undo(true); $('save').onclick = save;
  document.addEventListener('keydown', onKey);
  $('open').onclick = async () => {
    try { await openFolder(await Folder.pick()); } catch (e) { if (e.name !== 'AbortError') status(e.message, true); }
  };
  const q = new URLSearchParams(location.search);
  if (q.has('http')) {                                 // read-only project over HTTP (smoke test, quick look)
    await openProject(new HttpProject(q.get('http') || '/'), q.get('open') || 'demo-vector/game.toml');
    await flush();
    if (st.pr.data.maps?.[q.get('map')]) st.selectMap(q.get('map'));   // map=ID: the map shown in the Map tab
    const row = q.get('row');                          // row=ID: the selected row of the Texts / Flags / Items / Tiles tab
    if (row) {
      const t = q.get('tab');
      if (t === 'texts') st.sel_text = row; else if (t === 'flags') st.sel_flag = row; else if (t === 'items') st.sel_item = row;
      else if (t === 'tiles') { const k = row.indexOf('.'); if (k > 0) st.tileset = row.slice(0, k); st.tile = row.slice(k + 1); }   // TILE or SET.TILE
    }
    if (q.get('tab')) showTab(q.get('tab'));
    if (q.get('sel')) {                                // sel=X0,Y0,X1,Y1: select a rectangle (screenshots, quick looks)
      const [x0, y0, x1, y1] = q.get('sel').split(',').map(Number), w = st.cells().w;
      st.sel.down(y0 * w + x0); st.sel.move(y1 * w + x1); st.sel.up(); st.notify('select');
    }
    if (q.get('cam')) { const [x, y, v] = q.get('cam').split(',').map(Number); st.cam = { x, y, v }; st.notify('camera'); }   // cam=X,Y,DIR: the 3D view's pose
    if (q.get('amap')) { st.amap = true; st.notify('camera'); }
    if (q.get('spr')) { view.sprCb.checked = true; st.notify('camera'); }   // sprite set 0 on the selected cell
    if (q.get('test') === 'edit') await testEdit();
    await flush();
    document.body.dataset.ms = String(Math.round(performance.now()));
    document.body.dataset.ready = '1';
    return;
  }
  const r = await Folder.restore(false);
  if (r && r.pending) {
    const b = $('reopen');
    b.hidden = false;
    b.textContent = `Reopen ${r.pending}`;
    b.onclick = async () => { const f = await Folder.restore(true); if (f && !f.pending) { b.hidden = true; await openFolder(f); } };
  } else if (r) await openFolder(r);
  if (!Folder.supported()) status('this browser cannot write folders (use Chrome / Edge): saving offers a download');
}

/** Wait until the panels have drawn (notifications run as microtasks). */
const flush = () => new Promise((res) => setTimeout(res, 0));

/** Scripted interaction of the smoke test: select a rectangle with the mouse, set a tile in the inspector, undo, walk. */
async function testEdit() {
  const out = [], fail = [];
  const cv = $('grid');
  const at = (x, y, r = cv.getBoundingClientRect()) => ({ clientX: r.left + x * 22 + 11, clientY: r.top + y * 22 + 11, bubbles: true, button: 0 });
  const text0 = st.pr.toToml();
  cv.dispatchEvent(new MouseEvent('mousedown', at(2, 2)));
  cv.dispatchEvent(new MouseEvent('mousemove', at(4, 3)));
  window.dispatchEvent(new MouseEvent('mouseup', at(4, 3)));
  await flush();
  if (st.sel.size !== 6) fail.push(`selection ${st.sel.size} cells (6 expected)`);
  const crc1 = $('view3d').dataset.crc;
  const ts = $('in-tile');
  ts.value = 'courtyard';
  ts.dispatchEvent(new Event('change'));
  await flush();
  const rows = st.pr.data.maps.main.tiles.split('\n');
  if (rows[2] !== '#.,,,###.##,,,,,,,,F' || rows[3] !== '>.,,,###k##,,,,,h,,#') fail.push(`rows after set tile: ${rows[2]} / ${rows[3]}`);
  const crc2 = $('view3d').dataset.crc;
  if (crc2 === crc1) fail.push('3D view did not change');
  out.push(`set tile ok (view ${crc1} -> ${crc2})`);
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true }));
  await flush();
  if (st.pr.toToml() !== text0) fail.push('undo did not restore the project text');
  if ($('view3d').dataset.crc !== crc1) fail.push('3D view after undo differs');
  out.push('undo ok');
  // copy (0,2)-(1,3), paste at (18,14), quick tile 3 (courtyard) on the pasted cell (19,15), undo both
  const key = (k, ctrl = false) => document.body.dispatchEvent(new KeyboardEvent('keydown', { key: k, ctrlKey: ctrl, bubbles: true }));
  cv.dispatchEvent(new MouseEvent('mousedown', at(0, 2)));
  cv.dispatchEvent(new MouseEvent('mousemove', at(1, 3)));
  window.dispatchEvent(new MouseEvent('mouseup', at(1, 3)));
  key('c', true);
  cv.dispatchEvent(new MouseEvent('mousedown', at(18, 14))); window.dispatchEvent(new MouseEvent('mouseup', at(18, 14)));
  key('v', true);
  await flush();
  let rr = st.pr.data.maps.main.tiles.split('\n');
  if (rr[14].slice(18) !== '#.' || rr[15].slice(18) !== '>.') fail.push(`paste: ${rr[14].slice(18)} / ${rr[15].slice(18)}`);
  cv.dispatchEvent(new MouseEvent('mousedown', at(19, 15))); window.dispatchEvent(new MouseEvent('mouseup', at(19, 15)));
  key('3');
  await flush();
  rr = st.pr.data.maps.main.tiles.split('\n');
  if (rr[15].slice(19) !== ',') fail.push(`quick tile: ${rr[15].slice(19)}`);
  key('z', true); key('z', true);
  await flush();
  if (st.pr.toToml() !== text0) fail.push('undo of paste / quick tile');
  else out.push('copy / paste / quick tile ok');
  // walk: back to the start, one step forward (W at 2,11 facing W -> 1,11)
  st.selectMap('main'); $('walk').click(); await flush();
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'w', bubbles: true }));
  await flush();
  if (st.cam.x !== 1 || st.cam.y !== 11) fail.push(`walk: party at ${st.cam.x},${st.cam.y} (1,11 expected)`);
  else out.push('walk ok');
  $('walk').click();
  st.selectMap('main');
  await flush();
  await testEvents(out, fail, at, key, text0);
  await testItems(out, fail, at, key, text0);
  $('test').textContent = fail.length ? `test FAIL: ${fail.join('; ')}` : `test ok: ${out.join(', ')}`;
}

/** E2 part of the smoke test: add an event in the inspector, edit its form, pick a target cell in the grid, rename the
 *  text it uses in the Texts tab (the events follow), the problems panel sees a broken reference, undo restores all. */
async function testEvents(out, fail, at, key, text0) {
  const cv = $('grid');
  const click = (x, y) => { cv.dispatchEvent(new MouseEvent('mousedown', at(x, y))); window.dispatchEvent(new MouseEvent('mouseup', at(x, y))); };
  click(6, 12);
  await flush();
  const ks = $('in-evkind');
  ks.value = 'trap'; ks.dispatchEvent(new Event('change'));
  $('in-evadd').click();
  await flush();
  const evs = () => st.pr.data.maps.main.events;
  const last = () => evs()[evs().length - 1];
  if (JSON.stringify(last()) !== JSON.stringify({ at: [6, 12], kind: 'trap', damage: [1, 3], text: 'sign' })) fail.push(`add event: ${JSON.stringify(last())}`);
  const card = () => [...document.querySelectorAll('#in-events .evcard')].pop();
  const min = card()?.querySelector('input[type=number]');
  if (!min) fail.push('no damage field');
  else { min.value = '2'; min.dispatchEvent(new Event('change')); await flush(); }
  if (JSON.stringify(last().damage) !== '[2,3]') fail.push(`damage: ${JSON.stringify(last().damage)}`);
  if (!/trap 2-3/.test($('gridinfo').textContent)) fail.push(`grid info: ${$('gridinfo').textContent}`);
  // kind teleport, pick its target in the grid
  const kind = card().querySelector('select.evkind');
  kind.value = 'teleport'; kind.dispatchEvent(new Event('change'));
  await flush();
  const pick = card().querySelector('button.pick');
  pick.click();
  await flush();
  click(10, 9);
  await flush();
  if (JSON.stringify(last()) !== JSON.stringify({ at: [6, 12], kind: 'teleport', map: 'main', to: [10, 9], dir: 'keep' })) fail.push(`pick: ${JSON.stringify(last())}`);
  else out.push('event add / form / pick ok');
  // Texts tab: rename "dart" -> "arrow": the trap at 4,10 follows; a dangling reference is a problem
  showTab('texts'); st.sel_text = 'dart'; st.notify('tab'); await flush();
  const tid = $('texts-id');
  tid.value = 'arrow'; tid.dispatchEvent(new Event('change'));
  await flush();
  const trap = evs().find((e) => e.kind === 'trap');
  if (trap?.text !== 'arrow' || !st.pr.data.texts.arrow) fail.push(`rename text: ${trap?.text}`);
  const ti = evs().findIndex((e) => e.kind === 'trap');
  st.pr.set(['maps', 'main', 'events', ti, 'text'], 'nothing');
  await flush();
  if (!new RegExp(`maps\\.main\\.events\\[${ti + 1}\\]\\.text: unknown text "nothing"`).test($('problems').textContent)) fail.push(`problems: ${$('problems').textContent.slice(0, 120)}`);
  else out.push('texts tab rename + problems ok');
  showTab('map');
  for (let i = 0; i < 6; i++) key('z', true);
  await flush();
  if (st.pr.toToml() !== text0) fail.push('undo of the event edits');
  else out.push('event undo ok');
}

/** E3 part of the smoke test: the Items tab (add an item, set its kind and floor sprite, an extra field value), the
 *  inspector puts it on a cell (dropdown; grid marker, the 3D view draws one sprite more), renaming the item updates the
 *  legend, a lock by item in the inspector, deleting a used item is a problem, undo restores all. */
async function testItems(out, fail, at, key, text0) {
  const cv = $('grid');
  const click = (x, y) => { cv.dispatchEvent(new MouseEvent('mousedown', at(x, y))); window.dispatchEvent(new MouseEvent('mouseup', at(x, y))); };
  const prompt0 = window.prompt, confirm0 = window.confirm;
  window.prompt = (q, d) => (/new item/.test(q) ? 'lamp' : d); window.confirm = () => true;
  const change = (e, v) => { e.value = v; e.dispatchEvent(new Event('change')); };
  try {
    showTab('items'); await flush();
    if (!/item 1: rusty_key/.test($('itemform').textContent)) fail.push(`items tab: ${$('itemform').textContent.slice(0, 60)}`);
    $('items-add').click(); await flush();
    if (st.sel_item !== 'lamp' || Object.keys(st.pr.data.items).at(-1) !== 'lamp') fail.push('add item');
    change($('item-kind'), 'quest'); await flush();
    change($('item-sprite'), 'gem'); await flush();
    const dmg = document.querySelector('#itemform input[data-field="damage"]');
    change(dmg, '7'); await flush();
    const it = st.pr.data.items.lamp;
    if (it.kind !== 'quest' || it.sprite !== 'gem' || it.damage !== 7) fail.push(`item form: ${JSON.stringify(it)}`);
    if ($('item-sprprev').width < 10) fail.push('no sprite preview');
    else out.push('items tab add / form ok');
    // on the floor at 1,10 (in front of the start view: 2,11 facing W sees 1,10 ... no: put it straight ahead at 1,11)
    showTab('map'); st.selectMap('main'); await flush();
    const s0 = /(\d+) sprites/.exec($('viewstatus').textContent)?.[1];
    click(1, 11); st.cam = { x: 2, y: 11, v: 3 }; st.notify('camera'); await flush();
    change($('in-item'), 'lamp'); await flush();
    const s1 = /(\d+) sprites/.exec($('viewstatus').textContent)?.[1];
    const rec = st.pr.data.maps.main, ch = [...rec.tiles.split('\n')[11]][1];
    if (rec.legend[ch]?.item !== 'lamp') fail.push(`legend: ${JSON.stringify(rec.legend[ch])}`);
    if (st.mapObj().content[11 * 20 + 1] !== 6) fail.push(`content byte ${st.mapObj().content[11 * 20 + 1]} (6 expected)`);
    if (!(+s1 === +s0 + 1)) fail.push(`3D view sprites ${s0} -> ${s1}`);
    if (!/item lamp/.test($('gridinfo').textContent)) fail.push(`grid info: ${$('gridinfo').textContent}`);
    else out.push(`item on the floor ok (sprites ${s0} -> ${s1})`);
    // rename in the Items tab: the legend follows
    showTab('items'); st.sel_item = 'lamp'; st.notify('tab'); await flush();
    change($('item-id'), 'oil_lamp'); await flush();
    if (st.pr.data.maps.main.legend[ch]?.item !== 'oil_lamp') fail.push('rename item: legend');
    // a lock by item on 6,12 (inspector), then delete the item: problems name the dangling references
    showTab('map'); click(6, 12); await flush();
    change($('in-evkind'), 'lock'); $('in-evadd').click(); await flush();
    const card = [...document.querySelectorAll('#in-events .evcard')].pop();
    change(card.querySelectorAll('.evfield select')[1], 'item'); await flush();   // [0] trigger, [1] lock by flag / item
    const card2 = [...document.querySelectorAll('#in-events .evcard')].pop();
    change(card2.querySelectorAll('.evfield select')[2], 'oil_lamp'); await flush();
    const lk = st.pr.data.maps.main.events.at(-1);
    if (lk.kind !== 'lock' || lk.item !== 'oil_lamp' || lk.flag !== undefined) fail.push(`lock by item: ${JSON.stringify(lk)}`);
    showTab('items'); st.sel_item = 'oil_lamp'; st.notify('tab'); await flush();
    $('items-del').click(); await flush();
    const pt = $('problems').textContent;
    if (!/unknown item "oil_lamp"/.test(pt)) fail.push(`problems after delete: ${pt.slice(0, 160)}`);
    else out.push('rename / lock by item / delete + problems ok');
    showTab('map');
    for (let i = 0; i < 12 && st.pr.canUndo; i++) key('z', true);
    await flush();
    if (st.pr.toToml() !== text0) fail.push('undo of the item edits');
    else out.push('item undo ok');
  } finally { window.prompt = prompt0; window.confirm = confirm0; }
}

init().catch((e) => { status(e.message, true); console.error(e); document.body.dataset.ready = 'error'; });
