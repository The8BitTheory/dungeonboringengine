// Tiles tab (docs/specs/E1-dbew-editor.md 4.3): tile sets, their tiles as a table and a form (name = id, rename updates
// the references; index; wall style per face N E S W or the same on all; floor; ceiling; flags; automap glyph). Preview:
// the tile alone in the 3D view from its four sides.
import * as M from '../../js/core/map.js';
import * as W from '../../js/core/wire.js';
import * as G from '../../js/core/wpage.js';
import { el, select, field, ask, confirmUse, tileColor } from './ui.js';

const FLAGS = Object.keys(M.FLAGS);                     // solid blocksight occluding door automap content distant
const GLYPHS = ['auto (wall / floor)', 'wall', 'floor', 'abyss', 'door', 'window', 'grating', 'stairs down', 'stairs up', 'ladder down', 'ladder up'];
const FACES = 'NESW';

/** map.js Tile of a tile record. */
function tileObj(t) {
  const w = Array.isArray(t.walls) ? t.walls : [t.walls || 0, t.walls || 0, t.walls || 0, t.walls || 0];
  const fl = (t.flags || []).reduce((a, f) => a | (M.FLAGS[f] || 0), 0);
  return new M.Tile(w, t.floor || 0, t.ceiling || 0, fl, t.automap_char || 0);
}

export class Tiles {
  constructor(root, st) {
    this.st = st;
    this.sets = el('ul', { class: 'maplist', id: 'tilesets' });
    this.table = el('table', { class: 'tiles', id: 'tiletable' });
    this.form = el('div', { class: 'card', id: 'tileform' });
    this.prev = el('div', { class: 'previews' });
    root.append(
      el('div', { class: 'card maps' }, el('h2', {}, 'Tile sets'), this.sets),
      el('div', { class: 'card tablecard' }, el('h2', {}, 'Tiles'), this.table,
        el('div', { class: 'toolbar' }, el('button', { onclick: () => this.addTile() }, 'Add tile'), el('button', { onclick: () => this.deleteTile() }, 'Delete tile'))),
      el('div', { class: 'col' }, this.form, el('div', { class: 'card' }, el('h2', {}, 'Preview (from N, E, S, W)'), this.prev)),
    );
    st.on((r) => { if (r.has('project') || r.has('open') || r.has('tab')) this.draw(); });
  }

  draw() {
    const st = this.st, pr = st.pr;
    if (!pr || st.tab !== 'tiles') return;
    const tss = pr.data.tilesets || {};
    if (!tss[st.tileset]) st.tileset = Object.keys(tss)[0] || null;
    this.sets.replaceChildren(...Object.keys(tss).map((id) => el('li', { class: id === st.tileset ? 'active' : '', onclick: () => { st.tileset = id; st.tile = null; this.draw(); } },
      el('span', {}, id), el('span', { class: 'muted' }, ` ${Object.keys(tss[id]).length} tiles · ${pr.usedBy('tileset', id).length} maps`))));
    const ts = tss[st.tileset] || {};
    if (!ts[st.tile]) st.tile = Object.keys(ts)[0] || null;
    const names = Object.keys(ts).sort((a, b) => (ts[a].index ?? 0) - (ts[b].index ?? 0));
    const head = el('tr', {}, ...['', 'name', 'index', 'walls N E S W', 'floor', 'ceiling', 'flags', 'glyph', 'used'].map((h) => el('th', {}, h)));
    const rows = names.map((n) => {
      const t = ts[n], o = tileObj(t);
      return el('tr', { class: n === st.tile ? 'active' : '', onclick: () => { st.tile = n; this.draw(); } },
        el('td', {}, el('span', { class: 'swatch', style: `background:${tileColor(t)}` })),
        el('td', {}, n), el('td', {}, String(t.index ?? '')), el('td', {}, o.walls.join(' ')),
        el('td', {}, String(o.floor)), el('td', {}, String(o.ceiling)), el('td', { class: 'small' }, (t.flags || []).join(' ')),
        el('td', {}, String(t.automap_char || '')), el('td', {}, String(pr.usedBy('tile', `${st.tileset}.${n}`).length)));
    });
    this.table.replaceChildren(head, ...rows);
    this.drawForm(ts);
    this.drawPreview(ts[st.tile]);
  }

  drawForm(ts) {
    const st = this.st, pr = st.pr, tsId = st.tileset, n = st.tile;
    if (!n) { this.form.replaceChildren(el('h2', {}, 'Tile'), el('p', { class: 'muted' }, 'no tile')); return; }
    const t = ts[n], path = ['tilesets', tsId, n];
    const setK = (k, v) => pr.set([...path, k], v);
    const name = el('input', { value: n, id: 'tile-name' });
    name.onchange = () => {
      try { pr.rename('tile', `${tsId}.${n}`, name.value.trim()); st.tile = name.value.trim(); } catch (e) { alert(e.message); this.draw(); }
    };
    const num = (k, min, max, v) => {
      const i = el('input', { type: 'number', min: String(min), max: String(max), value: String(v), class: 'narrow' });
      i.onchange = () => { const x = parseInt(i.value, 10); if (Number.isInteger(x) && x >= min && x <= max) setK(k, x); else this.draw(); };
      return i;
    };
    const maxStyle = Math.max(1, ...Object.keys(pr.data.view?.styles || {}).map(Number).filter(Number.isInteger));
    const styleOpts = Array.from({ length: maxStyle + 1 }, (_, s) => {
      const def = pr.data.view?.styles?.[s];
      const info = s === 0 ? 'none' : def ? `${(def.lines || []).length} lines${def.opening ? ', opening' : ''}` : 'outline';
      return [s, `${s} · ${info}`];
    });
    const o = tileObj(t);
    const sameAll = !Array.isArray(t.walls);
    const allCb = el('input', { type: 'checkbox', checked: sameAll, id: 'tile-sameall' });
    allCb.onchange = () => setK('walls', allCb.checked ? o.walls[0] : [...o.walls]);
    const faces = sameAll
      ? [select(styleOpts, o.walls[0], (v) => setK('walls', +v))]
      : FACES.split('').map((f, k) => el('span', { class: 'face' }, f, select(styleOpts, o.walls[k], (v) => { const w = [...o.walls]; w[k] = +v; setK('walls', w); })));
    const flags = FLAGS.map((f) => {
      const cb = el('input', { type: 'checkbox', checked: (t.flags || []).includes(f) });
      cb.onchange = () => {
        const fl = FLAGS.filter((g) => (g === f ? cb.checked : (t.flags || []).includes(g)));
        setK('flags', fl.length ? fl : undefined);
      };
      return el('label', { class: 'flag' }, cb, ` ${f}`);
    });
    const glyph = select(GLYPHS.map((g, k) => [k, `${k} · ${g}`]), t.automap_char || 0, (v) => setK('automap_char', +v ? +v : undefined));
    this.form.replaceChildren(
      el('h2', {}, `Tile ${tsId}.${n}`),
      field('Name (id)', name),
      field('Index', num('index', 0, 255, t.index ?? 0)),
      field('Walls', el('label', { class: 'flag' }, allCb, ' same on all faces'), ...faces),
      field('Floor', num('floor', 0, 255, o.floor), el('span', { class: 'muted small' }, '0 none (with no walls: abyss), 1 floor, 2 ladder hatch')),
      field('Ceiling', num('ceiling', 0, 255, o.ceiling), el('span', { class: 'muted small' }, '0 none, 1 ceiling, 2 ladder hatch')),
      el('div', { class: 'field' }, el('span', {}, 'Flags'), el('div', { class: 'flags' }, ...flags)),
      field('Automap glyph', glyph),
    );
  }

  /** The tile alone (floor and ceiling around it) seen from two cells away on each side. */
  drawPreview(t) {
    const st = this.st;
    this.prev.replaceChildren();
    if (!t) return;
    let d;
    try { d = st.dwg(); } catch (e) { this.prev.append(el('p', { class: 'muted' }, e.message)); return; }
    const tile = tileObj(t), air = new M.Tile([0, 0, 0, 0], 1, 1, 0, 0);
    const acc = (x, y) => (x === 0 && y === 0 ? tile : air);
    acc.inside = (x, y) => Math.abs(x) <= 4 && Math.abs(y) <= 4;
    const vr = G.viewRect(d);
    for (const [x, y, v] of [[0, -2, 2], [2, 0, 3], [0, 2, 0], [-2, 0, 1]]) {   // two cells away, looking at it
      const pg = G.page(d, W.render(d, acc, { x, y, v, pose: 0 }), false);
      const cv = el('canvas', { width: String(vr.w), height: String(2 * vr.h), class: 'tileprev' });
      cv.getContext('2d').putImageData(new ImageData(G.rgba(pg, vr.x, vr.y, vr.w, vr.h), vr.w, 2 * vr.h), 0, 0);
      this.prev.append(cv);
    }
  }

  addTile() {
    const st = this.st, pr = st.pr, ts = pr.data.tilesets?.[st.tileset];
    if (!ts) return;
    const n = ask('Name of the new tile:', 'tile');
    if (!n) return;
    if (ts[n]) { alert(`tile ${n} exists already`); return; }
    const index = Math.max(-1, ...Object.values(ts).map((t) => t.index ?? -1)) + 1;
    try { pr.set(['tilesets', st.tileset, n], { index, walls: 0, floor: 1, ceiling: 1 }); st.tile = n; } catch (e) { alert(e.message); }
  }

  deleteTile() {
    const st = this.st, pr = st.pr;
    if (!st.tile || !confirmUse(`tile ${st.tileset}.${st.tile}`, pr.usedBy('tile', `${st.tileset}.${st.tile}`))) return;
    pr.delete(['tilesets', st.tileset, st.tile]);
    st.tile = null;
  }
}
