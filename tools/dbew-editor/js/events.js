// Event forms of the map inspector (docs/specs/E1-dbew-editor.md 5 / 5.1, phase E2): one card per event of the cell with
// the common options (kind, trigger, once, needs / sets flag) and the fields of the kind; texts, flags and maps are
// dropdowns of the project's records, a target cell (teleport / link / tile change) can be typed or picked by clicking
// in the grid (st.pick). The event records are tools/js/core/dbewres.js records without `at` (mapcells.js cells).
// E3: door lock by flag or by item (consume), give item.
import * as R from '../../js/core/dbewres.js';
import { el, select } from './ui.js';

/** Short label and colour of an event kind (grid markers, legend). */
export const KIND_MARK = Object.freeze({
  text: ['T', '#5d6d7e'], trap: ['!', '#c0392b'], teleport: ['@', '#8e44ad'], link: ['L', '#2f6fd6'], switch: ['S', '#d68910'],
  secret: ['?', '#7d6608'], lock: ['K', '#a93226'], heal: ['+', '#1e8449'], basic: ['B', '#117a65'], give: ['G', '#b9770e'],
  monster: ['M', '#616a6b'],
});

const ids = (t) => Object.keys(t || {});

/** A new event of kind k for the cell (x, y) of map mapId (sensible defaults from the project). */
export function newEvent(p, k, mapId, x, y) {
  const t0 = ids(p.texts)[0], f0 = ids(p.flags)[0], i0 = ids(p.items)[0];
  const other = ids(p.maps).find((m) => m !== mapId) || mapId;
  const tile = (mid) => Object.keys(p.tilesets?.[p.maps[mid]?.tileset] || {});
  switch (k) {
    case 'text': return { kind: 'text', text: t0 };
    case 'trap': return { kind: 'trap', damage: [1, 3], ...(t0 ? { text: t0 } : {}) };
    case 'teleport': return { kind: 'teleport', map: mapId, to: [x, y], dir: 'keep' };
    case 'link': return { kind: 'link', map: other, to: p.maps[other]?.start?.slice() || [1, 1], dir: 'keep', link: 'stairs_down' };
    case 'switch': return { kind: 'switch', trigger: 'use', sets_flag: f0 };
    case 'secret': { const ts = tile(mapId); return { kind: 'secret', changes: [{ at: [x, y], tiles: [ts[0], ts[1] || ts[0]] }] }; }
    case 'lock': return { kind: 'lock', flag: f0, ...(t0 ? { text: t0 } : {}) };
    case 'heal': return { kind: 'heal', amount: 5, ...(t0 ? { text: t0 } : {}) };
    case 'basic': return { kind: 'basic', number: 1 };
    case 'give': return { kind: 'give', item: i0, ...(t0 ? { text: t0 } : {}) };
    default: return { kind: 'monster', param: 0 };
  }
}

/** One-line summary of an event (lists, tooltips). */
export function summary(ev) {
  const t = (k) => (ev[k] ? ` "${ev[k]}"` : '');
  const at = (a) => (Array.isArray(a) ? `${a[0]},${a[1]}` : '?');
  switch (ev.kind) {
    case 'text': return `text${t('text')}`;
    case 'trap': return `trap ${ev.damage?.join('-')}${t('text')}`;
    case 'teleport': return `teleport to ${ev.map} ${at(ev.to)} ${ev.dir || 'keep'}`;
    case 'link': return `${ev.link} to ${ev.map} ${at(ev.to)}`;
    case 'switch': return `switch ${ev.sets_flag || '?'} (${(ev.changes || []).length} changes)`;
    case 'secret': return `secret wall (${(ev.changes || []).length} changes)`;
    case 'lock': return ev.item ? `lock: item ${ev.item}${ev.consume ? ' (used up)' : ''}` : `lock: flag ${ev.flag}`;
    case 'give': return `give ${ev.item}${t('text')}`;
    case 'heal': return `heal ${ev.amount}`;
    case 'basic': return `BASIC hook ${ev.number}`;
    default: return `${ev.kind} ${ev.param ?? ''}`;
  }
}

/**
 * Form of one event. st: editor state (project, current map, pick), ev: the record (without at), at: [x, y] of its cell,
 * write(newRecord | null): replaces (null removes) the event, move(d): moves it up / down in the cell's list.
 */
export function eventCard(st, ev, at, { write, move, n, count }) {
  const p = st.pr.data, mapId = st.mapId;
  const K = R.KINDS[ev.kind];
  const upd = (f) => { const e = structuredClone(ev); f(e); write(e); };
  const setOpt = (k, v) => upd((e) => { if (v === '' || v === undefined || v === false) delete e[k]; else e[k] = v; });
  const textSel = (k, opt) => select([...(opt ? [['', '(none)']] : []), ...ids(p.texts).map((t) => [t, `${t}: ${p.texts[t].text}`.slice(0, 48)])], ev[k] ?? '', (v) => setOpt(k, v));
  const flagSel = (k, none = true) => select([...(none ? [['', '(none)']] : []), ...ids(p.flags).map((f) => [f, f])], ev[k] ?? '', (v) => setOpt(k, v));
  const itemSel = (k) => select(ids(p.items).map((i, n) => [i, `${n + 1} ${i}`]), ev[k] ?? '', (v) => setOpt(k, v));
  const mapSel = (k, def) => select(ids(p.maps).map((m) => [m, m]), ev[k] ?? def, (v) => setOpt(k, v));
  const num = (v, min, max, f, cls = 'narrow') => {
    const i = el('input', { type: 'number', min: String(min), max: String(max), value: String(v ?? ''), class: cls });
    i.onchange = () => { const x = parseInt(i.value, 10); if (Number.isInteger(x) && x >= min && x <= max) f(x); else i.value = String(v ?? ''); };
    return i;
  };
  const cell = (a, f, mid) => {                         // [x, y] inputs + pick in the grid (when the target is this map)
    const xy = Array.isArray(a) ? a : [0, 0];
    const pick = el('button', { title: 'click the target cell in the grid', disabled: mid !== mapId, class: 'pick' }, 'pick');
    pick.onclick = () => { st.pick = { label: 'target cell', cb: (x, y) => f([x, y]) }; st.notify('select'); };
    return [num(xy[0], 0, 254, (x) => f([x, xy[1]])), num(xy[1], 0, 254, (y) => f([xy[0], y])), pick];
  };
  const row = (label, ...inputs) => el('div', { class: 'evfield' }, el('span', {}, label), ...inputs);
  const rows = [];
  // common options
  const kindSel = select(R.KIND_NAMES.map((k) => [k, R.KINDS[k].placeholder ? `${k} (placeholder until E4)` : k]), ev.kind, (v) => {
    const neu = newEvent(p, v, mapId, at[0], at[1]);
    for (const k of ['once', 'needs_flag']) if (ev[k] !== undefined && !R.KINDS[v].placeholder && !R.KINDS[v].fixed) neu[k] = ev[k];
    write(neu);
  });
  kindSel.className = 'evkind';
  if (K && !K.placeholder) {
    const trig = select(Object.keys(R.TRIGGERS).map((t) => [t, t]), ev.trigger || K.trigger, (v) => setOpt('trigger', v === K.trigger && !ev.trigger ? undefined : v));
    trig.disabled = !!K.fixed;
    const once = el('input', { type: 'checkbox', checked: !!ev.once, disabled: ev.kind === 'lock' });
    once.onchange = () => setOpt('once', once.checked || undefined);
    rows.push(row('trigger', trig, el('label', { class: 'small' }, once, ' once')));
    if (ev.kind !== 'lock') rows.push(row('needs flag', flagSel('needs_flag'), el('span', { class: 'small muted' }, 'sets'), flagSel('sets_flag')));
  }
  // kind fields
  switch (ev.kind) {
    case 'text': rows.push(row('text', textSel('text', false))); break;
    case 'trap': {
      const d = Array.isArray(ev.damage) ? ev.damage : [1, 1];
      rows.push(row('damage', num(d[0], 0, 255, (v) => upd((e) => { e.damage = [v, Math.max(v, d[1])]; })), el('span', {}, '…'), num(d[1], 0, 255, (v) => upd((e) => { e.damage = [Math.min(d[0], v), v]; }))));
      rows.push(row('text', textSel('text', true)));
      break;
    }
    case 'teleport': case 'link': {
      const tm = ev.map ?? mapId;
      rows.push(row('to map', mapSel('map', mapId)));
      rows.push(row('cell', ...cell(ev.to, (v) => upd((e) => { e.to = v; }), tm)));
      rows.push(row('direction', select(R.DIRS.map((d) => [d, d]), ev.dir || 'keep', (v) => setOpt('dir', v))));
      if (ev.kind === 'link') rows.push(row('link', select(R.LINK_KINDS.map((k) => [k, k.replace('_', ' ')]), ev.link, (v) => setOpt('link', v))));
      break;
    }
    case 'switch': case 'secret': {
      const ch = Array.isArray(ev.changes) ? ev.changes : [];
      ch.forEach((c, j) => {
        const cm = c.map ?? mapId;
        const tiles = Object.keys(p.tilesets?.[p.maps[cm]?.tileset] || {});
        const setC = (f) => upd((e) => { f(e.changes[j]); if (e.changes[j].map === mapId) delete e.changes[j].map; });
        const tA = select(tiles.map((t) => [t, t]), c.tiles?.[0], (v) => setC((q) => { q.tiles = [v, q.tiles?.[1]]; }));
        const tB = select(tiles.map((t) => [t, t]), c.tiles?.[1], (v) => setC((q) => { q.tiles = [q.tiles?.[0], v]; }));
        rows.push(el('div', { class: 'evchange' },
          select(ids(p.maps).map((m) => [m, m]), cm, (v) => setC((q) => { q.map = v; })),
          ...cell(c.at, (v) => setC((q) => { q.at = v; }), cm),
          tA, el('span', { class: 'small' }, ev.kind === 'switch' ? '↔' : '→'), tB,
          el('button', { title: 'remove this change', onclick: () => upd((e) => { e.changes.splice(j, 1); if (!e.changes.length && e.kind === 'switch') delete e.changes; }) }, '×')));
      });
      rows.push(row(ev.kind === 'switch' ? 'tile changes' : 'walls', el('button', {
        onclick: () => upd((e) => {
          const ts = Object.keys(p.tilesets?.[p.maps[mapId]?.tileset] || {});
          (e.changes ||= []).push({ at: at.slice(), tiles: [ts[0], ts[1] || ts[0]] });
        }),
      }, '+ change'), el('span', { class: 'small muted' }, ev.kind === 'switch' ? 'tile A while the flag is off, B while on' : 'the cell gets tile B')));
      rows.push(row('text', textSel('text', true)));
      break;
    }
    case 'lock': {                                      // by flag (E2) or by item (E3)
      const byItem = ev.item !== undefined && ev.item !== '';
      const mode = select([['flag', 'flag'], ['item', 'item']], byItem ? 'item' : 'flag', (v) => upd((e) => {
        if (v === 'item') { delete e.flag; e.item = ids(p.items)[0]; } else { delete e.item; delete e.consume; e.flag = ids(p.flags)[0]; }
      }));
      if (byItem) {
        const cons = el('input', { type: 'checkbox', checked: !!ev.consume });
        cons.onchange = () => setOpt('consume', cons.checked || undefined);
        rows.push(row('needs', mode, itemSel('item'), el('label', { class: 'small' }, cons, ' used up')));
      } else rows.push(row('needs', mode, flagSel('flag', false)));
      rows.push(row('text locked', textSel('text', true)));
      break;
    }
    case 'give': rows.push(row('item', itemSel('item')), row('text', textSel('text', true))); break;
    case 'heal': rows.push(row('amount', num(ev.amount, 0, 255, (v) => upd((e) => { e.amount = v; }))), row('text', textSel('text', true))); break;
    case 'basic': rows.push(row('number', num(ev.number, 0, 255, (v) => upd((e) => { e.number = v; })), el('span', { class: 'small muted' }, 'demo.bas line 8500, bn = number'))); break;
    default: rows.push(row('param', num(ev.param, 0, 255, (v) => upd((e) => { e.param = v; })), el('span', { class: 'small muted' }, 'not compiled (monsters: phase E4)')));
  }
  const [mk, col] = KIND_MARK[ev.kind] || ['?', '#999'];
  return el('div', { class: 'evcard' },
    el('div', { class: 'evhead' }, el('span', { class: 'evmark', style: `background:${col}` }, mk), kindSel,
      el('span', { class: 'small muted grow' }, summary(ev)),
      el('button', { title: 'up', disabled: n === 0, onclick: () => move(-1) }, '↑'),
      el('button', { title: 'down', disabled: n === count - 1, onclick: () => move(1) }, '↓'),
      el('button', { title: 'remove', onclick: () => write(null) }, '×')),
    ...rows);
}
