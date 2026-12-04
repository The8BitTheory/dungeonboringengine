// Map tab, left side: map list (select / add / rename / delete) and the grid (tile colours, markers, selection as
// docs/specs/E1-dbew-editor.md 4.1, the party cell of the 3D view).
import * as C from '../../js/core/mapcells.js';
import { el, ask, confirmUse, tileColor } from './ui.js';
import { KIND_MARK, summary } from './events.js';

const CELL = 22;

export class Grid {
  constructor(root, st) {
    this.st = st;
    this.list = el('ul', { class: 'maplist' });
    const add = el('button', { onclick: () => this.addMap() }, 'Add');
    const ren = el('button', { onclick: () => this.renameMap() }, 'Rename');
    const del = el('button', { onclick: () => this.deleteMap() }, 'Delete');
    this.info = el('div', { class: 'muted small', id: 'gridinfo' });
    this.canvas = el('canvas', { id: 'grid', tabindex: '0' });
    root.append(
      el('div', { class: 'card maps' }, el('h2', {}, 'Maps'), this.list, el('div', { class: 'toolbar' }, add, ren, del)),
      el('div', { class: 'card gridcard' }, el('div', { class: 'grid-wrap' }, this.canvas), this.info),
    );
    this.mouse();
    st.on((r) => { if (r.has('project') || r.has('select') || r.has('camera') || r.has('open')) this.draw(); });
  }

  mouse() {
    const cv = this.canvas, st = this.st;
    const idx = (e) => {
      const r = cv.getBoundingClientRect(), d = st.cells();
      const x = Math.floor((e.clientX - r.left) / CELL), y = Math.floor((e.clientY - r.top) / CELL);
      return x >= 0 && y >= 0 && x < d.w && y < d.h ? y * d.w + x : -1;
    };
    let down = false;
    cv.addEventListener('mousedown', (e) => {
      if (!st.mapId || e.button !== 0) return;
      const i = idx(e);
      if (i < 0) return;
      e.preventDefault();
      cv.focus();
      if (st.pick) {                                    // pick mode (event form: target cell): this click only sets it
        const p = st.pick, w = st.cells().w;
        st.pick = null;
        p.cb(i % w, Math.floor(i / w));
        st.notify('select');
        return;
      }
      down = true;
      st.sel.down(i, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey });
      if (!st.walk) { const w = st.cells().w; st.cam = { ...st.cam, x: i % w, y: Math.floor(i / w) }; st.notify('camera'); }
      st.notify('select');
    });
    cv.addEventListener('mousemove', (e) => {
      if (!down) return;
      const i = idx(e);
      if (i >= 0) { st.sel.move(i); st.notify('select'); }
    });
    window.addEventListener('mouseup', () => { if (down) { down = false; st.sel.up(); st.notify('select'); } });
  }

  draw() {
    const st = this.st, pr = st.pr;
    if (!pr) return;
    // map list
    this.list.replaceChildren(...Object.keys(pr.data.maps || {}).map((id, n) => {
      const m = pr.data.maps[id];
      return el('li', { class: id === st.mapId ? 'active' : '', onclick: () => st.selectMap(id) },
        el('span', {}, id), el('span', { class: 'muted' }, ` ${m.file || ''}${n === 0 ? ' · level 0' : ''}${pr.data.game?.start_map === id ? ' · start' : ''}`));
    }));
    if (!st.mapId) { this.info.textContent = 'no map'; return; }
    let d;
    try { d = st.cells(); } catch (e) { this.info.textContent = e.message; return; }
    const rec = pr.data.maps[st.mapId];
    const ts = pr.data.tilesets?.[rec.tileset] || {};
    const cv = this.canvas;
    if (cv.width !== d.w * CELL || cv.height !== d.h * CELL) { cv.width = d.w * CELL; cv.height = d.h * CELL; }
    if (st.sel.w !== d.w || st.sel.h !== d.h) st.sel.resize(d.w, d.h);
    const targets = new Set();                          // cells of this map that events (of any map) send the party to or change
    for (const [mid, m] of Object.entries(pr.data.maps || {})) {
      for (const e of Array.isArray(m.events) ? m.events : []) {
        if ((e.kind === 'teleport' || e.kind === 'link') && (e.map ?? mid) === st.mapId && Array.isArray(e.to)) targets.add(e.to[1] * d.w + e.to[0]);
        for (const c of Array.isArray(e.changes) ? e.changes : []) if ((c.map ?? mid) === st.mapId && Array.isArray(c.at)) targets.add(c.at[1] * d.w + c.at[0]);
      }
    }
    const itemIds = Object.keys(pr.data.items || {});
    const g = cv.getContext('2d');
    g.font = '10px ui-monospace, monospace';
    g.textBaseline = 'middle';
    g.textAlign = 'center';
    for (let y = 0; y < d.h; y++) {
      for (let x = 0; x < d.w; x++) {
        const c = d.cells[y * d.w + x], t = ts[c.tile];
        const X = x * CELL, Y = y * CELL;
        g.fillStyle = t ? tileColor(t) : '#ff00ff';
        g.fillRect(X, Y, CELL, CELL);
        g.strokeStyle = 'rgba(0,0,0,.18)';
        g.strokeRect(X + 0.5, Y + 0.5, CELL - 1, CELL - 1);
        if (c.item) {                                   // item on the floor (E3): its number in a yellow box, red without a floor sprite
          const n = itemIds.indexOf(c.item) + 1, it = pr.data.items?.[c.item];
          g.fillStyle = it?.sprite ? '#ffd54a' : '#e74c3c'; g.fillRect(X + CELL - 11, Y + CELL - 9, 10, 8);
          g.fillStyle = '#000'; g.fillText(n ? String(n) : '?', X + CELL - 6, Y + CELL - 5);
        }
        if (c.events.length) {                          // events (E2): tag with the letter of the first kind (js/events.js KIND_MARK), +n more
          const [mk, col] = KIND_MARK[c.events[0].kind] || ['?', '#d33'];
          g.fillStyle = col; g.fillRect(X + 1, Y + 1, 10, 10);
          g.fillStyle = '#fff'; g.fillText(mk, X + 6, Y + 6.5);
          if (c.events.length > 1) { g.fillStyle = '#000'; g.fillText(`+${c.events.length - 1}`, X + 17, Y + 6.5); }
        }
        if (targets.has(y * d.w + x)) {                 // target of a teleport / link / tile change of an event
          g.strokeStyle = '#8e44ad'; g.setLineDash([2, 2]); g.strokeRect(X + 3.5, Y + 3.5, CELL - 7, CELL - 7); g.setLineDash([]);
        }
        if (c.mark) {                                   // automap marker
          g.strokeStyle = '#000'; g.beginPath(); g.moveTo(X + 3, Y + CELL - 9); g.lineTo(X + 9, Y + CELL - 3);
          g.moveTo(X + 9, Y + CELL - 9); g.lineTo(X + 3, Y + CELL - 3); g.stroke();
        }
      }
    }
    // start arrow
    const s = rec.start || [0, 0], sd = Math.max(0, 'NESW'.indexOf(rec.dir));
    arrow(g, s[0] * CELL + CELL / 2, s[1] * CELL + CELL / 2, sd, '#0a0', 7);
    // selection
    g.fillStyle = 'rgba(255, 213, 74, .45)';
    g.strokeStyle = '#e0a800';
    for (const i of st.sel.cells) {
      const X = (i % d.w) * CELL, Y = Math.floor(i / d.w) * CELL;
      g.fillRect(X, Y, CELL, CELL);
      g.strokeRect(X + 0.5, Y + 0.5, CELL - 1, CELL - 1);
    }
    // party (3D view camera)
    const c = st.cam;
    g.lineWidth = 2.5; g.strokeStyle = '#00b7d4';
    g.strokeRect(c.x * CELL + 1.5, c.y * CELL + 1.5, CELL - 3, CELL - 3);
    g.lineWidth = 1;
    arrow(g, c.x * CELL + CELL / 2, c.y * CELL + CELL / 2, c.v, '#00b7d4', 5);
    const n = st.sel.size;
    const one = n === 1 ? st.sel.list()[0] : -1;
    this.info.textContent = `map ${st.mapId}: ${d.w} × ${d.h} · ${n} selected${one >= 0 ? ` (${one % d.w}, ${Math.floor(one / d.w)}: ${d.cells[one].tile}${d.cells[one].item ? `, item ${d.cells[one].item}` : ''}${d.cells[one].events.length ? `; ${d.cells[one].events.map(summary).join('; ')}` : ''})` : ''} · party ${c.x},${c.y} ${'NESW'[c.v]}${st.pick ? ` · pick the ${st.pick.label}` : ''}`;
    cv.classList.toggle('picking', !!st.pick);
  }

  // ------------------------------------------------------------------ map list actions

  addMap() {
    const pr = this.st.pr;
    const id = ask('Id of the new map:', `map${Object.keys(pr.data.maps || {}).length + 1}`);
    if (!id) return;
    if (pr.data.maps?.[id]) { alert(`map ${id} exists already`); return; }
    const tsId = this.st.pr.data.maps?.[this.st.mapId]?.tileset || Object.keys(pr.data.tilesets || {})[0];
    const ts = pr.data.tilesets?.[tsId] || {};
    const names = Object.keys(ts);
    const solid = names.find((n) => (ts[n].flags || []).includes('solid')) || names[0];
    const floor = names.find((n) => !(ts[n].flags || []).includes('solid')) || names[0];
    const w = 10, h = 8;
    const cells = [];
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      cells.push({ tile: x === 0 || y === 0 || x === w - 1 || y === h - 1 ? solid : floor, item: 0, events: [], mark: false, seen: false });
    }
    const g = C.encode({ tiles: '', legend: {} }, w, h, cells);
    pr.set(['maps', id], { file: `${id}.dmp`.slice(0, 16), tileset: tsId, start: [1, 1], dir: 'N', outside: solid, tiles: g.tiles, legend: g.legend });
    this.st.selectMap(id);
  }

  renameMap() {
    const st = this.st, id = st.mapId;
    if (!id) return;
    const nid = ask(`New id of map ${id}:`, id);
    if (!nid || nid === id) return;
    try { st.pr.rename('map', id, nid); st.selectMap(nid, false); } catch (e) { alert(e.message); }
  }

  deleteMap() {
    const st = this.st, id = st.mapId;
    if (!id || !confirmUse(`map ${id}`, st.pr.usedBy('map', id))) return;
    st.pr.delete(['maps', id]);
    st.selectMap(Object.keys(st.pr.data.maps || {})[0] || null);
  }
}

/** Direction arrow (0 N ... 3 W) centred at (x, y). */
function arrow(g, x, y, dir, color, r) {
  const a = [-Math.PI / 2, 0, Math.PI / 2, Math.PI][dir & 3];
  g.fillStyle = color;
  g.beginPath();
  g.moveTo(x + r * Math.cos(a), y + r * Math.sin(a));
  g.lineTo(x + r * Math.cos(a + 2.5), y + r * Math.sin(a + 2.5));
  g.lineTo(x + r * Math.cos(a - 2.5), y + r * Math.sin(a - 2.5));
  g.fill();
}
