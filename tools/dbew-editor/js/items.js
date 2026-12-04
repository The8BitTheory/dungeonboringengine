// Items tab (docs/specs/E1-dbew-editor.md 6 / 6.1, phase E3): the items (number = order + 1 = the content byte of their
// cells, index of in$() / it%() in the game) as a table with the extra fields as columns, the form of the selected item
// (id with rename: the legend entries and events follow; name, kind, floor sprite (an existing [sprites.ID], import
// only) with a preview of its nearest image, the extra field values), Add / Delete (asks, lists the users), and the
// extra field definitions of [game] item_fields (name, type int / text, default; rename and delete change every item).
import * as R from '../../js/core/dbewres.js';
import * as W from '../../js/core/wire.js';
import { el, field, select, ask, confirmUse } from './ui.js';

const ID = /^[A-Za-z_][A-Za-z0-9_-]*$/;

export class Items {
  constructor(root, st, { jump }) {
    this.st = st; this.jump = jump;
    this.table = el('table', { class: 'tiles records', id: 'itemstable' });
    this.form = el('div', { class: 'card recform', id: 'itemform' });
    this.fields = el('div', { class: 'card', id: 'itemfields' });
    root.append(
      el('div', { class: 'card tablecard' }, el('h2', {}, 'Items (in$, it%)'), this.table,
        el('div', { class: 'toolbar' }, el('button', { id: 'items-add', onclick: () => this.add() }, 'Add item'), el('button', { id: 'items-del', onclick: () => this.del() }, 'Delete item'))),
      el('div', { class: 'itemside' }, this.form, this.fields),
    );
    st.on((r) => { if (r.has('project') || r.has('open') || r.has('tab')) this.draw(); });
  }

  draw() {
    const st = this.st, pr = st.pr;
    if (!pr || st.tab !== 'items') return;
    const items = pr.data.items || {}, list = Object.keys(items), defs = R.itemFields(pr.data);
    if (!items[st.sel_item]) st.sel_item = list[0] || null;
    const head = el('tr', {}, ...['#', 'id', 'name', 'kind', 'floor sprite', ...defs.map((d) => d.name), 'used'].map((h) => el('th', {}, h)));
    const rows = list.map((id, n) => {
      const it = items[id];
      const v = (d) => String(it[d.name] ?? R.fieldDefault(d));
      return el('tr', { class: id === st.sel_item ? 'active' : '', onclick: () => { st.sel_item = id; this.draw(); } },
        el('td', {}, String(n + 1)), el('td', {}, id), el('td', {}, String(it.name ?? id)), el('td', {}, String(it.kind ?? '')),
        el('td', { class: it.sprite ? '' : 'muted' }, it.sprite || '(none)'), ...defs.map((d) => el('td', { class: 'small' }, v(d))),
        el('td', {}, String(pr.usedBy('item', id).length)));
    });
    this.table.replaceChildren(head, ...rows);
    this.drawForm(items, defs);
    this.drawFields(defs);
  }

  drawForm(items, defs) {
    const st = this.st, pr = st.pr, id = st.sel_item;
    if (!id) { this.form.replaceChildren(el('h2', {}, 'Item'), el('p', { class: 'muted' }, 'no item yet')); return; }
    const it = items[id], path = ['items', id], n = Object.keys(items).indexOf(id) + 1;
    const idIn = el('input', { value: id, id: 'item-id' });
    idIn.onchange = () => {
      const v = idIn.value.trim();
      try { pr.rename('item', id, v); st.sel_item = v; } catch (e) { alert(e.message); this.draw(); }
    };
    const name = el('input', { value: it.name ?? '', id: 'item-name', placeholder: id, maxlength: String(R.RLIMITS.textLen) });
    name.onchange = () => pr.set([...path, 'name'], name.value === '' ? undefined : name.value);
    const kind = select(R.ITEM_KINDS.map((k, i) => [k, `${k} (${i + 1})`]), it.kind, (v) => pr.set([...path, 'kind'], v));
    kind.id = 'item-kind';
    const sprIds = Object.keys(pr.data.sprites || {});
    const spr = select([['', '(none: not shown on the floor)'], ...sprIds.map((s, i) => [s, `${s} (set ${i})`])], it.sprite ?? '', (v) => pr.set([...path, 'sprite'], v || undefined));
    spr.id = 'item-sprite';
    const prev = el('canvas', { class: 'sprprev', id: 'item-sprprev', width: '1', height: '1' });
    if (it.sprite) drawSprite(prev, st.spriteSets()[sprIds.indexOf(it.sprite)]);
    const extras = defs.map((d) => {
      const cur = it[d.name];
      const inp = el('input', d.type === 'int' ? { type: 'number', min: '-32768', max: '32767', class: 'narrow' } : { maxlength: String(R.RLIMITS.textLen) });
      inp.value = String(cur ?? '');
      inp.placeholder = String(R.fieldDefault(d));
      inp.dataset.field = d.name;
      inp.onchange = () => {
        if (inp.value === '') { pr.set([...path, d.name], undefined); return; }
        const v = d.type === 'int' ? parseInt(inp.value, 10) : inp.value;
        if (d.type === 'int' && !(Number.isInteger(v) && v >= -32768 && v <= 32767)) { this.draw(); return; }
        pr.set([...path, d.name], v);
      };
      return field(`${d.name} (${d.type})`, inp, el('span', { class: 'small muted' }, cur === undefined ? `default ${JSON.stringify(R.fieldDefault(d))}` : ''));
    });
    const users = pr.usedBy('item', id);
    const usedList = el('ul', { class: 'users small' }, ...(users.length ? users.map((u) => {
      const m = pr.data.maps[u[1]];
      if (u[2] === 'legend') {                          // the cells with this legend character
        const ch = u[3], rows = String(m.tiles || '').split('\n').filter((r) => r !== '');
        const cells = [];
        rows.forEach((r, y) => [...r].forEach((c, x) => { if (c === ch) cells.push([x, y]); }));
        return el('li', { class: 'link', onclick: () => cells.length && this.jump({ map: u[1], x: cells[0][0], y: cells[0][1] }) }, `maps.${u[1]}: on the floor at ${cells.map((c) => c.join(',')).join(' ') || '-'}`);
      }
      const ev = m.events?.[u[3]];
      return el('li', { class: 'link', onclick: () => ev && this.jump({ map: u[1], x: ev.at[0], y: ev.at[1] }) }, `maps.${u[1]}: ${ev?.kind} event at ${ev?.at?.join(',')}`);
    }) : [el('li', { class: 'muted' }, 'not used')]));
    this.form.replaceChildren(
      el('h2', {}, `item ${n}: ${id}`),
      field('Id', idIn), field('Name', name, el('span', { class: 'small muted' }, `in$(${n}), ${String(it.name ?? id).length + 3} bytes in game.res`)),
      field('Kind', kind), field('Floor sprite', spr, prev),
      ...extras,
      el('div', { class: 'field' }, el('span', {}, 'Used by'), usedList),
    );
  }

  drawFields(defs) {
    const pr = this.st.pr;
    const raw = Array.isArray(pr.data.game?.item_fields) ? pr.data.game.item_fields : [];
    const setDefs = (l) => pr.set(['game', 'item_fields'], l.length ? l : undefined);
    const rows = raw.map((d, i) => {
      const name = el('input', { value: d.name ?? '', class: 'narrow' });
      name.onchange = () => this.renameField(i, name.value.trim());
      const type = select(R.FIELD_TYPES.map((t) => [t, t]), d.type, (v) => this.retypeField(i, v));
      const def = el('input', { value: d.default === undefined ? '' : String(d.default), class: 'narrow', placeholder: d.type === 'text' ? '""' : '0' });
      def.onchange = () => {
        const l = structuredClone(raw);
        if (def.value === '') delete l[i].default;
        else if (d.type === 'int') { const v = parseInt(def.value, 10); if (!Number.isInteger(v)) { this.draw(); return; } l[i].default = v; } else l[i].default = def.value;
        setDefs(l);
      };
      const col = d.type === 'int' ? `it%(i,${R.IT_FIXED + defs.filter((x) => x.type === 'int').indexOf(d)})` : `ix$(i,${defs.filter((x) => x.type === 'text').indexOf(d)})`;
      return el('tr', {}, el('td', {}, name), el('td', {}, type), el('td', {}, def), el('td', { class: 'small muted' }, col),
        el('td', {}, el('button', { title: 'delete this field (and its values)', onclick: () => this.delField(i) }, '×')));
    });
    const add = el('button', { id: 'field-add', onclick: () => {
      const n = ask('Name of the new extra field (lower case letters, digits, _):', `field${raw.length + 1}`);
      if (!n) return;
      if (!/^[a-z][a-z0-9_]*$/.test(n) || R.ITEM_KEYS.includes(n) || raw.some((d) => d.name === n)) { alert(`${n}: not a free field name`); return; }
      setDefs([...structuredClone(raw), { name: n, type: 'int', default: 0 }]);
    } }, '+ field');
    this.fields.replaceChildren(
      el('h2', {}, 'Extra fields of the items'),
      el('p', { class: 'small muted' }, 'game.item_fields: int fields go to it%(i, 2 …), text fields to ix$(i, 0 …), in this order; the rules that use them are the game\'s BASIC.'),
      el('table', { class: 'tiles' }, el('tr', {}, ...['name', 'type', 'default', 'BASIC', ''].map((h) => el('th', {}, h))), ...rows),
      el('div', { class: 'toolbar' }, add),
    );
  }

  renameField(i, n) {
    const pr = this.st.pr, raw = pr.data.game.item_fields, old = raw[i].name;
    if (n === old) return;
    if (!/^[a-z][a-z0-9_]*$/.test(n) || R.ITEM_KEYS.includes(n) || raw.some((d) => d.name === n)) { alert(`${n}: not a free field name`); this.draw(); return; }
    pr.transaction(`rename field ${old} -> ${n}`, () => {
      const l = structuredClone(raw); l[i].name = n;
      pr.set(['game', 'item_fields'], l);
      for (const [id, it] of Object.entries(pr.data.items || {})) {
        if (it[old] === undefined) continue;
        const neu = {};
        for (const [k, v] of Object.entries(it)) neu[k === old ? n : k] = v;
        pr.set(['items', id], neu);
      }
    });
  }

  retypeField(i, t) {
    const pr = this.st.pr, raw = pr.data.game.item_fields, d = raw[i];
    if (d.type === t) return;
    const has = Object.entries(pr.data.items || {}).filter(([, it]) => it[d.name] !== undefined);
    if (has.length && !window.confirm(`${has.length} items have a value for ${d.name}; they get the default of the new type. Go on?`)) { this.draw(); return; }
    pr.transaction(`field ${d.name}: ${t}`, () => {
      const l = structuredClone(raw); l[i] = { name: d.name, type: t, default: t === 'int' ? 0 : '' };
      pr.set(['game', 'item_fields'], l);
      for (const [id] of has) pr.delete(['items', id, d.name]);
    });
  }

  delField(i) {
    const pr = this.st.pr, raw = pr.data.game.item_fields, d = raw[i];
    const has = Object.entries(pr.data.items || {}).filter(([, it]) => it[d.name] !== undefined).map(([id]) => ['items', id, d.name]);
    if (!confirmUse(`extra field ${d.name}`, has)) return;
    pr.transaction(`delete field ${d.name}`, () => {
      const l = structuredClone(raw); l.splice(i, 1);
      pr.set(['game', 'item_fields'], l.length ? l : undefined);
      for (const p of has) pr.delete(p);
    });
  }

  add() {
    const st = this.st, pr = st.pr;
    const n = Object.keys(pr.data.items || {}).length;
    if (n >= R.RLIMITS.items) { alert(`at most ${R.RLIMITS.items} items (content byte bits 0-5)`); return; }
    const id = ask('Id of the new item:', `item${n + 1}`);
    if (!id) return;
    if (pr.data.items?.[id]) { alert(`item ${id} exists already`); return; }
    if (!ID.test(id)) { alert(`${id}: an id starts with a letter or _ and uses only letters, digits, _ and -`); return; }
    pr.set(['items', id], { name: id.replace(/_/g, ' '), kind: 'misc' });
    st.sel_item = id;
    this.draw();
  }

  del() {
    const st = this.st, pr = st.pr, id = st.sel_item;
    if (!id) return;
    const users = pr.usedBy('item', id);
    const later = Object.keys(pr.data.items).slice(Object.keys(pr.data.items).indexOf(id) + 1);
    const note = later.length ? `\n(the items behind it get a number one lower: ${later.join(', ')}; cells keep their item by id)` : '';
    if (users.length ? !confirmUse(`item ${id}${note}`, users) : !window.confirm(`Delete item ${id}?${note}`)) return;
    pr.transaction(`delete item ${id}`, () => {
      pr.delete(['items', id]);
      if (!Object.keys(pr.data.items || {}).length) pr.delete(['items']);
    });
    st.sel_item = null;
  }
}

/** The nearest image (scale 0, phase 0) of a parsed sprite set (wire.js parseSw) on canvas cv, 3 x, white on black,
 *  transparent pixels grey. */
export function drawSprite(cv, sw) {
  if (!sw || !sw.img.length) { cv.width = 1; cv.height = 1; return; }
  const ii = sw.index.find((v) => v !== 0xFE);
  const im = sw.img[ii ?? 0], ppb = sw.mode === W.MODE_HIRES ? 8 : 4, w = im.w * ppb, z = 3;
  cv.width = w * z; cv.height = im.h * z;
  const g = cv.getContext('2d');
  g.fillStyle = '#556'; g.fillRect(0, 0, cv.width, cv.height);
  for (let y = 0; y < im.h; y++) {
    for (let x = 0; x < w; x++) {
      const b = Math.floor(x / ppb), bit = ppb === 8 ? 0x80 >> (x & 7) : 0xC0 >> (2 * (x & 3));
      if (!(im.data[y * im.w * 2 + b] & bit)) continue;
      g.fillStyle = im.data[y * im.w * 2 + im.w + b] & bit ? '#fff' : '#000';
      g.fillRect(x * z, y * z, z, z);
    }
  }
}
