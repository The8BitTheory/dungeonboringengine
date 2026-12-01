// dbew editor (docs/specs/E1-dbew-editor.md, phase E1): shell. Opens a dbew game project (one TOML) from a folder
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

/** Jump to the place of a problem / an "edit tile" request. */
function jump(at) {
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
  const dirty = { map: ch('maps') || ch('game'), tiles: ch('tilesets') || ch('view') || ch('sprites') };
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
    if (q.get('tab')) showTab(q.get('tab'));
    if (q.get('sel')) {                                // sel=X0,Y0,X1,Y1: select a rectangle (screenshots, quick looks)
      const [x0, y0, x1, y1] = q.get('sel').split(',').map(Number), w = st.cells().w;
      st.sel.down(y0 * w + x0); st.sel.move(y1 * w + x1); st.sel.up(); st.notify('select');
    }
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
  if (rows[2] !== '#.,,,###.##,,,,,,,,F' || rows[3] !== '>.,,,###m##,,,,,h,,#') fail.push(`rows after set tile: ${rows[2]} / ${rows[3]}`);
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
  $('test').textContent = fail.length ? `test FAIL: ${fail.join('; ')}` : `test ok: ${out.join(', ')}`;
}

init().catch((e) => { status(e.message, true); console.error(e); document.body.dataset.ready = 'error'; });
