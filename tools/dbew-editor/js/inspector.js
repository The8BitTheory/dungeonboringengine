// Map tab inspector (docs/specs/E1-dbew-editor.md 4.2): one form for the whole selection (a field whose value differs
// between the selected cells shows "(mixed)"; setting it sets all), and the map properties. Fields: tile, item on the
// floor (E3: a dropdown of the project's items; the cell's content byte = the item number), events (E2: one form per
// event, js/events.js), start cell + direction, automap marker.
import * as C from '../../js/core/mapcells.js';
import * as R from '../../js/core/dbewres.js';
import { el, select, field } from './ui.js';
import { eventCard, newEvent } from './events.js';

const same = (vals) => vals.every((v) => JSON.stringify(v) === JSON.stringify(vals[0]));

export class Inspector {
  constructor(root, st, { editTile }) {
    this.st = st; this.editTile = editTile;
    this.cellBox = el('div', { class: 'card', id: 'inspector' });
    this.mapBox = el('div', { class: 'card', id: 'mapprops' });
    root.append(this.cellBox, this.mapBox);
    st.on((r) => { if (r.has('project') || r.has('select') || r.has('open')) this.draw(); });
  }

  draw() {
    const st = this.st;
    if (!st.pr || !st.mapId) { this.cellBox.replaceChildren(); this.mapBox.replaceChildren(); return; }
    this.drawCells();
    this.drawMap();
  }

  drawCells() {
    const st = this.st, rec = st.pr.data.maps[st.mapId];
    let d;
    try { d = st.cells(); } catch { return; }
    const sel = st.sel.list();
    const box = this.cellBox;
    if (!sel.length) {
      box.replaceChildren(el('h2', {}, 'Cells'), el('p', { class: 'muted' }, 'Select cells in the grid (click, drag, Ctrl, Shift, Ctrl+A).'));
      return;
    }
    const cells = sel.map((i) => d.cells[i]);
    const set = (f, label) => st.setCells((c) => { f(c); return c; }, label);
    const pal = st.palette();
    // tile
    const tiles = cells.map((c) => c.tile);
    const tileSel = select(pal.map((n, k) => [n, k < 9 ? `${k + 1}  ${n}` : `   ${n}`]), tiles[0], (v) => { if (v) set((c) => { c.tile = v; }, 'set tile'); }, !same(tiles));
    tileSel.id = 'in-tile';
    const editBtn = el('button', { onclick: () => this.editTile(rec.tileset, same(tiles) ? tiles[0] : null) }, 'edit tile …');
    // item
    const items = cells.map((c) => c.item || '');
    const pitems = st.pr.data.items || {};
    const opts = [['', '(none)'], ...Object.keys(pitems).map((id, n) => [id, `${n + 1}  ${id}${pitems[id].sprite ? '' : '  (no floor sprite)'}`])];
    for (const v of items) if (v !== '' && !pitems[v] && !opts.some((o) => o[0] === String(v))) opts.push([String(v), `${v} (unknown)`]);
    const item = select(opts, items[0], (v) => { if (v !== '(mixed)') set((c) => { c.item = v === '' ? 0 : v; }, 'set item'); }, !same(items));
    item.id = 'in-item';
    if (!same(items)) item.options[0].value = '(mixed)';
    const item0 = same(items) && pitems[items[0]] ? pitems[items[0]] : null;
    // events (E2): one form per event of the (first) cell; editing sets the list for all selected cells
    const evs = cells.map((c) => c.events);
    const evMixed = !same(evs);
    const list = structuredClone(evs[0]);
    const writeEvents = (l, label = 'set events') => set((c) => { c.events = structuredClone(l); }, label);
    const at0 = [sel[0] % d.w, Math.floor(sel[0] / d.w)];
    const rows = list.map((e, k) => eventCard(st, e, at0, {
      n: k, count: list.length,
      write: (neu) => { if (neu) list[k] = neu; else list.splice(k, 1); writeEvents(list, neu ? `edit ${neu.kind} event` : 'remove event'); },
      move: (dd) => { const j = k + dd; [list[k], list[j]] = [list[j], list[k]]; writeEvents(list, 'move event'); },
    }));
    const kindAdd = select(R.KIND_NAMES.filter((k) => !R.KINDS[k].placeholder).map((k) => [k, k]), 'text', () => {});
    kindAdd.id = 'in-evkind';
    const addEv = el('button', { id: 'in-evadd', onclick: () => { list.push(newEvent(st.pr.data, kindAdd.value, st.mapId, at0[0], at0[1])); writeEvents(list, `add ${kindAdd.value} event`); } }, '+ event');
    // start / automap marker
    const one = sel.length === 1 ? sel[0] : -1;
    const st0 = rec.start || [0, 0];
    const isStart = one >= 0 && st0[1] * d.w + st0[0] === one;
    const startCb = el('input', { type: 'checkbox', checked: isStart, disabled: one < 0 || isStart });
    startCb.onchange = () => { if (startCb.checked) st.pr.set(['maps', st.mapId, 'start'], [one % d.w, Math.floor(one / d.w)]); };
    const dirSel = select([...'NESW'].map((c) => [c, c]), rec.dir, (v) => st.pr.set(['maps', st.mapId, 'dir'], v));
    const marks = cells.map((c) => !!c.mark);
    const markCb = el('input', { type: 'checkbox', id: 'in-mark', checked: marks[0] && same(marks) });
    markCb.indeterminate = !same(marks);
    markCb.onchange = () => set((c) => { c.mark = markCb.checked; }, 'set automap marker');
    box.replaceChildren(
      el('h2', {}, `Cells: ${sel.length} selected`),
      field('Tile', tileSel, editBtn),
      field('Item on the floor', item, el('span', { class: 'muted small' }, item0 ? `${item0.name ?? items[0]}, ${item0.kind}` : 'Items tab: the items')),
      el('div', { class: 'field evfieldset' }, el('span', {}, 'Events'),
        el('div', { class: 'evlist', id: 'in-events' }, evMixed ? el('div', { class: 'muted small' }, '(mixed) editing sets this list for all selected cells') : null,
          ...rows, el('div', { class: 'toolbar' }, kindAdd, addEv),
          st.pick ? el('div', { class: 'small pickhint' }, `click the ${st.pick.label} in the grid (Esc: cancel)`) : null)),
      field('Start', startCb, el('span', { class: 'small' }, one < 0 ? 'one cell only' : 'party starts here'), dirSel),
      field('Automap marker', markCb),
    );
  }

  drawMap() {
    const st = this.st, pr = st.pr, id = st.mapId, rec = pr.data.maps[id];
    let d;
    try { d = st.cells(); } catch { d = { w: 0, h: 0 }; }
    const txt = (key, maxLen = 64) => {
      const i = el('input', { value: rec[key] ?? '', maxlength: String(maxLen) });
      i.onchange = () => pr.set(['maps', id, key], i.value || undefined);
      return i;
    };
    const tss = Object.keys(pr.data.tilesets || {});
    const tsSel = select(tss.map((t) => [t, t]), rec.tileset, (v) => pr.set(['maps', id, 'tileset'], v));
    const outSel = select(st.palette().map((n) => [n, n]), rec.outside, (v) => pr.set(['maps', id, 'outside'], v));
    const w = el('input', { type: 'number', min: '1', max: '255', value: String(d.w), class: 'narrow', id: 'in-w' });
    const h = el('input', { type: 'number', min: '1', max: '255', value: String(d.h), class: 'narrow', id: 'in-h' });
    const fill = select(st.palette().map((n) => [n, n]), rec.outside, () => {});
    const resize = el('button', {
      onclick: () => {
        const nw = parseInt(w.value, 10), nh = parseInt(h.value, 10);
        if (!(nw >= 1 && nh >= 1 && nw <= 255 && nh <= 255)) return;
        const r = C.resize(rec, nw, nh, fill.value);
        pr.transaction('resize map', () => { for (const k of ['tiles', 'legend', 'events', 'marks', 'start']) pr.set(['maps', id, k], r[k]); });
      },
    }, 'Resize');
    this.mapBox.replaceChildren(
      el('h2', {}, `Map ${id}`),
      field('Name', txt('name')),
      field('Disk file', txt('file', 16)),
      field('Tile set', tsSel),
      field('Outside tile', outSel),
      field('Size', w, el('span', {}, '×'), h, el('span', { class: 'small' }, 'fill'), fill, resize),
    );
  }
}
