// Map tab inspector (docs/specs/E1-dbew-editor.md 4.2): one form for the whole selection (a field whose value differs
// between the selected cells shows "(mixed)"; setting it sets all), and the map properties. E1 fields: tile, item number
// on the floor (content 0 ... 63), events as a raw type / param list, start cell + direction, automap marker.
import * as C from '../../js/core/mapcells.js';
import { el, select, field } from './ui.js';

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
    const items = cells.map((c) => c.item || 0);
    const item = el('input', { type: 'number', min: '0', max: '63', id: 'in-item', placeholder: '(mixed)' });
    item.value = same(items) ? String(items[0]) : '';
    item.onchange = () => {
      const v = parseInt(item.value, 10);
      if (Number.isInteger(v) && v >= 0 && v <= 63) set((c) => { c.item = v; }, 'set item');
      else this.draw();
    };
    // events (raw type / param list; E2 brings the event types)
    const evs = cells.map((c) => c.events);
    const evMixed = !same(evs);
    const list = structuredClone(evs[0]);
    const writeEvents = (l) => set((c) => { c.events = structuredClone(l); }, 'set events');
    const rows = list.map((e, k) => {
      const ty = el('input', { class: 'narrow', value: String(e.type), title: 'type: 1 ... 255 or enemy / teleport / exit / text (128 = level link)' });
      const pa = el('input', { class: 'narrow', type: 'number', min: '0', max: '255', value: String(e.param ?? 0) });
      const upd = () => {
        const t = /^\d+$/.test(ty.value.trim()) ? parseInt(ty.value, 10) : ty.value.trim();
        list[k] = { type: t, param: parseInt(pa.value, 10) || 0 };
        writeEvents(list);
      };
      ty.onchange = upd; pa.onchange = upd;
      return el('div', { class: 'evrow' }, ty, pa, el('button', { title: 'remove', onclick: () => { list.splice(k, 1); writeEvents(list); } }, '×'));
    });
    const addEv = el('button', { onclick: () => { list.push({ type: 4, param: 0 }); writeEvents(list); } }, '+ event');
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
      field('Item on the floor', item, el('span', { class: 'muted small' }, '0 = none, 1 … 63')),
      el('div', { class: 'field' }, el('span', {}, 'Events'),
        el('div', {}, evMixed ? el('div', { class: 'muted small' }, '(mixed) editing sets this list for all selected cells') : null,
          ...rows, addEv, el('div', { class: 'muted small' }, 'type, param (128 = level link, param = link number)'))),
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
