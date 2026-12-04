// 3D view (docs/specs/E1-dbew-editor.md 7): the normative JS model of the lib (tools/js/core/wire.js render, sprites
// parsed from the SW sets wspr.js builds, automap of amap.js) drawn as the VDC page the game shows (wpage.js: bitmap +
// attributes, 640 x 200 with doubled lines). Walk mode: W S A D Q E as MOVE (tools/js/core/move.js, solid tiles block),
// M the automap popup. Every project change re-renders. E3: the items on the floor with their floor sprites (content
// byte of the cells, ITEMSET as the template sets it: dbewres.js itemSets), as the game shows them.
import * as W from '../../js/core/wire.js';
import * as G from '../../js/core/wpage.js';
import { move } from '../../js/core/move.js';
import { amapReveal } from '../../js/core/amap.js';
import { el } from './ui.js';

const ACTION = { w: 0, s: 1, a: 2, d: 3, q: 4, e: 5 };

export class View {
  constructor(root, st) {
    this.st = st;
    this.canvas = el('canvas', { id: 'view3d' });
    this.status = el('div', { class: 'muted small', id: 'viewstatus' });
    this.walkCb = el('input', { type: 'checkbox', id: 'walk', onchange: () => { st.walk = this.walkCb.checked; if (st.walk) this.canvas.focus(); st.notify('camera'); } });
    this.amCb = el('input', { type: 'checkbox', id: 'amap', onchange: () => { st.amap = this.amCb.checked; st.notify('camera'); } });
    this.allCb = el('input', { type: 'checkbox', onchange: () => { st.amAll = this.allCb.checked; st.notify('camera'); } });
    this.sprCb = el('input', { type: 'checkbox', onchange: () => st.notify('camera') });
    root.append(el('div', { class: 'card viewcard' },
      el('div', { class: 'toolbar' },
        el('label', {}, this.walkCb, ' walk (W S A D Q E)'),
        el('label', {}, this.amCb, ' automap (M)'),
        el('label', {}, this.allCb, ' all cells'),
        el('label', { title: 'draws the first sprite set on the selected cell (monsters come with E4; the items on the floor are always drawn)' }, this.sprCb, ' sprite on the selected cell')),
      this.canvas, this.status));
    st.on((r) => this.draw(r));
  }

  /** Walk key (w s a d q e, m); true if used. */
  key(k) {
    const st = this.st;
    if (k === 'm') { st.amap = !st.amap; st.notify('camera'); return true; }
    if (!st.walk || !(k in ACTION)) return false;
    let m;
    try { m = st.mapObj(); } catch { return true; }
    const c = st.cam, pos = c.y * m.width + c.x;
    const mv = move(m, pos, c.v, [], ACTION[k]);
    if (mv.x === 0) {
      st.cam = { x: mv.pos % m.width, y: Math.floor(mv.pos / m.width), v: mv.dir };
      this.reveal(m);
      st.notify('camera');
    } else this.status.dataset.blocked = String((+this.status.dataset.blocked || 0) + 1);
    return true;
  }

  /** Seen bits around the party (AMDRAW mode 1 with Y = 255, as the game marks after every view). */
  reveal(m) {
    const seen = this.st.seenOf();
    const content = Uint8Array.from(m.content, (v, i) => v | seen[i]);
    amapReveal({ ...m, content }, this.st.cam.x, this.st.cam.y, this.st.cam.v);
    for (let i = 0; i < seen.length; i++) seen[i] = content[i] & 0x40;
  }

  draw(reasons) {
    const st = this.st;
    if (!st.pr || !st.mapId) return;
    if (reasons && !['project', 'camera', 'select', 'open'].some((r) => reasons.has(r))) return;
    this.walkCb.checked = st.walk; this.amCb.checked = st.amap;
    let d, m;
    try { d = st.dwg(); } catch (e) { this.status.textContent = `view: ${e.message}`; return; }
    try { m = st.mapObj(); } catch (e) { this.status.textContent = `map: ${e.message}`; return; }
    const c = st.cam;
    if (c.x >= m.width || c.y >= m.height) { st.cam = { ...c, x: Math.min(c.x, m.width - 1), y: Math.min(c.y, m.height - 1) }; }
    if (reasons && reasons.has('open')) this.reveal(m);
    const sets = [...st.spriteSets(), null, null, null, null, null, null, null, null].slice(0, 8);
    const sel = st.sel.list();
    const objs = this.sprCb.checked && sets[0] && sel.length ? [{ cell: sel[0], set: 0, dir: 0xFF, phase: 0, flags: 4, hidden: false, noblock: true }] : [];
    const scene = { objs, sets, mapW: m.width, mapH: m.height, content: (x, y) => m.content[y * m.width + x], itemSet: st.itemSets(), itemPhase: 0 };
    const t0 = performance.now();
    const r = W.render(d, W.mapAccess(m), { x: st.cam.x, y: st.cam.y, v: st.cam.v, pose: 0 }, scene);
    const pg = G.page(d, r);
    const crc = G.checksum(pg);                         // of the view itself (the smoke test compares it with the model)
    if (st.amap) {
      const seen = st.seenOf();
      G.automap(d, pg, { ...m, content: Uint8Array.from(m.content, (v, i) => v | seen[i]) }, st.cam.x, st.cam.y, st.cam.v, st.amAll ? 0 : 1);
    }
    const ms = performance.now() - t0;
    const vr = G.viewRect(d);
    const x0 = Math.max(0, vr.x - 8), y0 = Math.max(0, vr.y - 8);
    const w = Math.min(G.PW - x0, vr.w + 16), h = Math.min(G.PH - y0, vr.h + 16);
    const cv = this.canvas;
    if (cv.width !== w || cv.height !== 2 * h) { cv.width = w; cv.height = 2 * h; }
    cv.getContext('2d').putImageData(new ImageData(G.rgba(pg, x0, y0, w, h), w, 2 * h), 0, 0);
    cv.dataset.crc = crc;
    this.status.textContent = `${st.mapId} ${st.cam.x},${st.cam.y} ${'NESW'[st.cam.v]} · ${r.stats.faces} faces, ${r.stats.blits} sprites · ${ms.toFixed(1)} ms · crc ${crc}`;
  }
}
