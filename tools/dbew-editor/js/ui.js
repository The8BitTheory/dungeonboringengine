// Small DOM helpers of the dbew editor.

/** Element with attributes (on* = listeners, class, other attributes / properties) and children (strings or nodes). */
export function el(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k in e && typeof v !== 'string') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c !== null && c !== undefined && c !== false) e.append(c);
  return e;
}

/** <select> with options [[value, label]]; value '' with label '(mixed)' when mixed. */
export function select(options, value, onchange, mixed = false) {
  const s = el('select', { onchange: () => onchange(s.value) });
  if (mixed) s.append(el('option', { value: '' }, '(mixed)'));
  for (const [v, l] of options) s.append(el('option', { value: String(v) }, l));
  s.value = mixed ? '' : String(value ?? '');
  return s;
}

/** Labelled form row. */
export const field = (label, ...input) => el('label', { class: 'field' }, el('span', {}, label), ...input);

/** prompt() (tests replace window.prompt). */
export const ask = (q, def = '') => { const r = window.prompt(q, def); return r === null ? null : r.trim(); };

/** Ask before deleting a record that is used (refs: paths of usedBy); true = go on. */
export function confirmUse(what, refs) {
  if (!refs.length) return window.confirm(`Delete ${what}?`);
  return window.confirm(`${what} is used by:\n${refs.map((r) => r.join('.')).join('\n')}\n\nDelete it anyway?`);
}

/** Grid colour of a tile record (TOML table): hue by index, dark for solid tiles. */
export function tileColor(t) {
  const fl = t.flags || [];
  const h = ((t.index ?? 0) * 47) % 360;
  if (fl.includes('solid')) return fl.includes('occluding') ? `hsl(${h}, 12%, 30%)` : `hsl(${h}, 40%, 42%)`;
  return `hsl(${h}, 45%, 74%)`;
}

export const hex = (v, n = 4) => '$' + v.toString(16).toUpperCase().padStart(n, '0');
