// Texts and Flags tabs (docs/specs/E1-dbew-editor.md 5.1 / 6, phase E2): one table per kind (number = index of tx$() /
// fl%() in the game, id, value, used by) and a form for the selected record: id (renaming updates every event that
// uses it), the text with its width check (the message area of the template: 2 lines of 36 characters, broken at spaces;
// shown as the game shows it, in capitals) or the start value of the flag; Add, Delete (asks and lists the users).
import * as R from '../../js/core/dbewres.js';
import { el, field, ask, confirmUse } from './ui.js';

export class Records {
  constructor(root, st, kind, { jump }) {
    this.st = st; this.kind = kind; this.jump = jump;   // kind 'text' | 'flag'
    this.key = kind === 'text' ? 'texts' : 'flags';
    this.table = el('table', { class: 'tiles records', id: `${this.key}table` });
    this.form = el('div', { class: 'card recform', id: `${this.key}form` });
    root.append(
      el('div', { class: 'card tablecard' }, el('h2', {}, kind === 'text' ? 'Texts (tx$)' : 'Flags (fl%)'), this.table,
        el('div', { class: 'toolbar' }, el('button', { id: `${this.key}-add`, onclick: () => this.add() }, `Add ${kind}`), el('button', { onclick: () => this.del() }, `Delete ${kind}`))),
      this.form,
    );
    st.on((r) => { if (r.has('project') || r.has('open') || r.has('tab')) this.draw(); });
  }

  get sel() { return this.st[`sel_${this.kind}`]; }

  set sel(v) { this.st[`sel_${this.kind}`] = v; }

  draw() {
    const st = this.st, pr = st.pr;
    if (!pr || st.tab !== this.key) return;
    const recs = pr.data[this.key] || {};
    const list = Object.keys(recs);
    if (!recs[this.sel]) this.sel = list[0] || null;
    const head = el('tr', {}, ...(this.kind === 'text' ? ['#', 'id', 'text', 'lines', 'used'] : ['#', 'id', 'start', 'used']).map((h) => el('th', {}, h)));
    const rows = list.map((id, n) => {
      const r = recs[id], used = pr.usedBy(this.kind, id).length;
      const cls = id === this.sel ? 'active' : '';
      if (this.kind === 'text') {
        const w = R.wrap(r.text ?? '');
        return el('tr', { class: cls, onclick: () => { this.sel = id; this.draw(); } }, el('td', {}, String(n)), el('td', {}, id),
          el('td', { class: 'small' }, String(r.text ?? '')), el('td', { class: w ? '' : 'bad' }, w ? String(w.length) : 'too long'), el('td', {}, String(used)));
      }
      return el('tr', { class: cls, onclick: () => { this.sel = id; this.draw(); } }, el('td', {}, String(n)), el('td', {}, id),
        el('td', {}, r.start ? 'on' : 'off'), el('td', {}, String(used)));
    });
    this.table.replaceChildren(head, ...rows);
    this.drawForm(recs);
  }

  drawForm(recs) {
    const st = this.st, pr = st.pr, id = this.sel;
    if (!id) { this.form.replaceChildren(el('h2', {}, this.kind), el('p', { class: 'muted' }, `no ${this.kind} yet`)); return; }
    const r = recs[id], path = [this.key, id];
    const name = el('input', { value: id, id: `${this.key}-id` });
    name.onchange = () => {
      try { pr.rename(this.kind, id, name.value.trim()); this.sel = name.value.trim(); } catch (e) { alert(e.message); this.draw(); }
    };
    const users = pr.usedBy(this.kind, id);
    const usedList = el('ul', { class: 'users small' }, ...(users.length ? users.map((u) => {
      const m = u[0] === 'maps' ? pr.data.maps[u[1]] : null, ev = m?.events?.[u[3]];
      return el('li', { class: 'link', onclick: () => ev && this.jump({ map: u[1], x: ev.at[0], y: ev.at[1] }) }, `maps.${u[1]} ${ev ? `${ev.kind} at ${ev.at.join(',')}` : ''} (${u.slice(4).join('.')})`);
    }) : [el('li', { class: 'muted' }, 'not used')]));
    const kids = [el('h2', {}, `${this.kind} ${Object.keys(recs).indexOf(id)}: ${id}`), field('Id', name)];
    if (this.kind === 'text') {
      const ta = el('textarea', { id: 'text-text', rows: '3', cols: '40', maxlength: String(R.RLIMITS.textLen) });
      ta.value = r.text ?? '';
      const prev = el('pre', { class: 'msgprev', id: 'text-preview' });
      const show = () => {
        const w = R.wrap(ta.value), bad = [...ta.value].find((c) => R.petText(c) === null);
        prev.textContent = w ? w.map((l) => l.toUpperCase().padEnd(R.MSG.cols)).join('\n') : `does not fit: ${R.MSG.lines} lines of ${R.MSG.cols} characters, broken at spaces`;
        prev.classList.toggle('bad', !w || bad !== undefined);
        info.textContent = `${ta.value.length} characters, ${ta.value.length + 3} bytes in game.res${bad !== undefined ? ` · ${JSON.stringify(bad)} cannot be shown` : ''}`;
      };
      const info = el('div', { class: 'small muted' });
      ta.oninput = show;
      ta.onchange = () => pr.set([...path, 'text'], ta.value);
      show();
      kids.push(field('Text', ta), el('div', { class: 'field' }, el('span', {}, 'Message area'), prev), info);
    } else {
      const cb = el('input', { type: 'checkbox', checked: !!r.start, id: 'flag-start' });
      cb.onchange = () => pr.set([...path, 'start'], cb.checked);
      kids.push(field('Start value', cb, el('span', { class: 'small muted' }, 'on at the start of the game (fl% = 1)')));
    }
    kids.push(el('div', { class: 'field' }, el('span', {}, 'Used by'), usedList));
    this.form.replaceChildren(...kids);
  }

  add() {
    const pr = this.st.pr;
    const id = ask(`Id of the new ${this.kind}:`, `${this.kind}${Object.keys(pr.data[this.key] || {}).length + 1}`);
    if (!id) return;
    if (pr.data[this.key]?.[id]) { alert(`${this.kind} ${id} exists already`); return; }
    if (!/^[A-Za-z_][A-Za-z0-9_-]*$/.test(id)) { alert(`${id}: an id starts with a letter or _ and uses only letters, digits, _ and -`); return; }
    pr.set([this.key, id], this.kind === 'text' ? { text: '' } : { start: false });
    this.sel = id;
    this.draw();
  }

  del() {
    const pr = this.st.pr, id = this.sel;
    if (!id || !confirmUse(`${this.kind} ${id}`, pr.usedBy(this.kind, id))) return;
    pr.transaction(`delete ${this.kind} ${id}`, () => {
      pr.delete([this.key, id]);
      if (!Object.keys(pr.data[this.key] || {}).length) pr.delete([this.key]);
    });
    this.sel = null;
  }
}
