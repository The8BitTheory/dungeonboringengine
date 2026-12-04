// Problems and budget (docs/specs/E1-dbew-editor.md 3, 8): every error and warning of the project (validate) and of the
// builder (dbewlayout.js checks, with the events / texts / flags of dbewres.js compile; a click jumps to the map cell,
// the tile, the text or the flag), the bank 1 data area as the builder packs it (game.res included), the VRAM level
// slots, the lib and template limits.
import * as R from '../../js/core/dbewres.js';
import * as L from '../../js/core/dbewlayout.js';
import * as P from '../../js/core/project.js';
import { el, hex } from './ui.js';

/** Users of sprite set id (number i): the template's goblins (set 0 until E4) and the items with this floor sprite. */
function spriteUse(p, id, i) {
  const items = Object.entries(p.items || {}).filter(([, it]) => it?.sprite === id).map(([k]) => k);
  const u = [...(i === 0 ? ['goblins (template)'] : []), ...items.map((k) => `item ${k}`)];
  return u.length ? `: ${u.join(', ')}` : ': not used';
}

export class Problems {
  constructor(root, badge, st, { jump }) {
    this.st = st; this.jump = jump; this.badge = badge;
    this.list = el('ul', { class: 'problems', id: 'problems' });
    this.budget = el('div', { id: 'budget' });
    root.append(el('div', { class: 'card' }, el('h2', {}, 'Problems'), this.list), el('div', { class: 'card' }, el('h2', {}, 'Budget'), this.budget));
    st.on((r) => { if (r.has('project') || r.has('open')) this.draw(); });
  }

  draw() {
    const st = this.st;
    if (!st.pr) return;
    const ps = st.problems();
    const ne = ps.filter((p) => p.level === 'error').length, nw = ps.length - ne;
    this.badge.textContent = ps.length ? `Problems: ${ne} errors, ${nw} warnings` : 'No problems';
    this.badge.className = `badge ${ne ? 'err' : nw ? 'warn' : 'ok'}`;
    this.list.replaceChildren(...(ps.length ? ps.map((p) => el('li', { class: p.level, onclick: p.at ? () => this.jump(p.at) : null, title: p.at ? 'show' : '' },
      el('span', { class: 'lvl' }, p.level), ` ${p.msg}`)) : [el('li', { class: 'muted' }, 'none')]));
    this.drawBudget();
  }

  drawBudget() {
    const st = this.st;
    let lay;
    try { lay = st.layout(); } catch (e) { this.budget.replaceChildren(el('p', { class: 'muted' }, `layout: ${e.message}`)); return; }
    const m = lay.mem, ids = P.mapIds(st.pr.data);
    const big = lay.dmps.reduce((a, [f, b], i) => (b.length - 2 >= a[1] ? [ids[i], b.length - 2] : a), ['', -1]);
    const swLen = lay.sws.reduce((a, [, s]) => a + s.content.length, 0);
    const row = (k, a, n, note = '') => el('tr', {}, el('td', {}, k), el('td', {}, a === null ? '' : hex(a)), el('td', { class: 'num' }, n === null ? '' : `${n}`), el('td', { class: 'muted small' }, note));
    const used = m.end - 0x2000, total = L.DATA_END - 0x2000;
    const pct = Math.min(100, Math.round((100 * used) / total));
    this.budget.dataset.free = String(m.free);
    this.budget.replaceChildren(
      el('div', { class: 'meter' }, el('div', { style: `width:${pct}%`, class: m.free < 0 ? 'over' : '' })),
      el('p', { class: 'small', id: 'budgetline' }, `bank 1 data: end ${hex(m.end)}, ${m.free} bytes free to $8000`),
      el('table', { class: 'budget' },
        el('tr', {}, el('th', {}, 'bank 1'), el('th', {}, 'address'), el('th', {}, 'bytes'), el('th', {}, '')),
        row('dbew.x', 0x2000, m.am - 0x2000, 'resident lib code'),
        row('dbew.am', m.am, (st.am || L.AM_ESTIMATE).length - 2, st.am ? `read from ${st.amFrom}` : 'estimate (lib build f38ea93, 2026-12-01): build/wire/dbew.am not readable'),
        row('DWG', m.dwg, m.dmp - m.dwg, 'view geometry and styles'),
        row('DMP slot', m.dmp, m.dmpSlot, `largest level: ${big[0]}`),
        ...(lay.sws.length ? lay.sws.map(([id, s], i) => row(`sprite set ${i}`, s.bytes[0] | (s.bytes[1] << 8), s.content.length, `${id}.sw${spriteUse(st.pr.data, id, i)}`)) : [row('sprite sets', m.sw, 0, 'none')]),
        row('game.res', m.res, m.resLen, `${lay.res.compiled.texts.length} texts, ${lay.res.compiled.flags.length} flags, ${lay.res.compiled.events.length} events, ${lay.res.compiled.changes.length} tile changes, ${lay.res.compiled.items.length} items, ${lay.res.compiled.sprites.length} sprite sets; arrays: ${m.arrays} bytes of BASIC variables (warning above ${L.ARRAY_BUDGET})`),
        row('free', m.end, m.free, 'up to the frame buffer at $8000')),
      el('table', { class: 'budget' },
        el('tr', {}, el('th', {}, 'VRAM level slots'), el('th', {}, 'address'), el('th', {}, 'bytes'), el('th', {}, '')),
        row(`${lay.vslots.n} × ${lay.vslots.size}`, lay.vslots.base, lay.vslots.used, `of ${lay.vslots.end - lay.vslots.base} ($9000-$9FFF), slot = largest DMP`),
        row('free', lay.vslots.base + lay.vslots.used, lay.vslots.end - lay.vslots.base - lay.vslots.used)),
      this.limits(lay),
    );
  }

  limits(lay) {
    const p = this.st.pr.data;
    const items = Math.max(0, ...lay.maps.map(([, mm]) => mm.content.filter((c) => c & 0x3F).length));
    const c = lay.res.compiled;
    const perMap = Math.max(0, ...c.eo.slice(1).map((v, i) => v - c.eo[i]));
    const r = (k, v, lim) => el('tr', { class: v > lim ? 'over' : '' }, el('td', {}, k), el('td', { class: 'num' }, String(v)), el('td', { class: 'num' }, String(lim)));
    return el('table', { class: 'budget' },
      el('tr', {}, el('th', {}, 'lib limits'), el('th', {}, 'now'), el('th', {}, 'max')),
      r('sprite sets (items and monsters)', Object.keys(p.sprites || {}).length, L.LIMITS.spriteSets),
      r('items (content byte bits 0-5)', Object.keys(p.items || {}).length, R.RLIMITS.items),
      r('cells with an item (largest map)', items, L.LIMITS.itemsPerMap),
      r('objects in the object list', 0, L.LIMITS.objects),
      r('events (largest map; DMP param = local index)', perMap, R.RLIMITS.eventsPerMap),
      r('events in all (game.res)', c.events.length, R.RLIMITS.events),
      r('texts', c.texts.length, R.RLIMITS.texts),
      r('flags', c.flags.length, R.RLIMITS.flags),
      r('tile changes', c.changes.length, R.RLIMITS.changes),
      r('BASIC variable bytes of the arrays', lay.mem.arrays, L.ARRAY_BUDGET));
  }
}
