// Cell selection of a map grid (docs/specs/E1-dbew-editor.md 4.1; editor phase E1). No DOM: the editor feeds it the
// mouse and key input as cell indices and modifier flags.
//   click                       this cell only           drag            the rectangle
//   Ctrl + click / Ctrl + drag  add / remove (a drag that starts on a selected cell removes, else adds)
//   Shift + click               rectangle from the last clicked cell (the anchor stays)
//   all() / none()              Ctrl + A / Esc
export class Selection {
  constructor(w, h) { this.resize(w, h); }

  /** New grid size: empty selection. */
  resize(w, h) { this.w = w; this.h = h; this.cells = new Set(); this.anchor = null; this.drag = null; }

  /** Cell indices of the rectangle spanned by cells a and b. */
  rect(a, b) {
    const w = this.w, x0 = Math.min(a % w, b % w), x1 = Math.max(a % w, b % w);
    const y0 = Math.min(Math.floor(a / w), Math.floor(b / w)), y1 = Math.max(Math.floor(a / w), Math.floor(b / w));
    const out = [];
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) out.push(y * w + x);
    return out;
  }

  /** Mouse down on cell i: {ctrl, shift}. */
  down(i, { ctrl = false, shift = false } = {}) {
    if (shift && this.anchor !== null) {
      const r = this.rect(this.anchor, i);
      this.cells = ctrl ? new Set([...this.cells, ...r]) : new Set(r);
      this.drag = null;
      return;
    }
    this.drag = { start: i, ctrl, base: new Set(this.cells), remove: ctrl && this.cells.has(i) };
    this.move(i);
  }

  /** Mouse moved to cell i (while the button is down). */
  move(i) {
    const g = this.drag;
    if (!g) return;
    const r = this.rect(g.start, i);
    if (!g.ctrl) { this.cells = new Set(r); return; }
    const s = new Set(g.base);
    for (const c of r) if (g.remove) s.delete(c); else s.add(c);
    this.cells = s;
  }

  /** Mouse up: the start cell becomes the anchor of Shift + click. */
  up() { if (this.drag) this.anchor = this.drag.start; this.drag = null; }

  /** Click = down + up on the same cell. */
  click(i, mods = {}) { this.down(i, mods); this.up(); if (!mods.shift) this.anchor = i; }

  all() { this.cells = new Set(Array.from({ length: this.w * this.h }, (_, i) => i)); }

  none() { this.cells = new Set(); }

  /** Selected cell indices in ascending order. */
  list() { return [...this.cells].sort((a, b) => a - b); }

  has(i) { return this.cells.has(i); }

  get size() { return this.cells.size; }
}
