// Minimal 6502 interpreter with cycle counts (official opcodes, page-cross and branch penalties) for profiling the
// dbew lib of the sim65 build: cycles per routine label. Used by wire/test/prof_view.js.
export class Cpu {
  constructor(mem) {
    this.m = mem; this.a = 0; this.x = 0; this.y = 0; this.s = 0xFF; this.p = 0x24; this.pc = 0; this.cyc = 0;
    this.prof = null;              // Float64Array(65536) of cycles per PC, or null
    this.incl = null;              // Map(target -> [calls, inclusive cycles]) of JSR targets (set to new Map() to enable)
    this.cs = [];
  }
  rd(a) { return this.m[a & 0xFFFF]; }
  wr(a, v) { this.m[a & 0xFFFF] = v & 255; }
  push(v) { this.m[0x100 + this.s] = v & 255; this.s = (this.s - 1) & 255; }
  pop() { this.s = (this.s + 1) & 255; return this.m[0x100 + this.s]; }
  nz(v) { this.p = (this.p & 0x7D) | (v & 0x80) | ((v & 255) === 0 ? 2 : 0); return v & 255; }
  /** JSR to addr with A, X, Y; runs until the matching RTS. Returns cycles. */
  call(addr, a = 0, x = 0, y = 0) {
    const c0 = this.cyc;
    this.a = a; this.x = x; this.y = y;
    const sentinel = 0xFFF0;
    this.push((sentinel - 1) >> 8); this.push((sentinel - 1) & 255);
    this.pc = addr;
    let guard = 0;
    while (this.pc !== sentinel) {
      this.step();
      if (++guard > 200000000) throw new Error('runaway');
    }
    return this.cyc - c0;
  }
  step() {
    const m = this.m, pc0 = this.pc, op = m[pc0];
    const b1 = m[(pc0 + 1) & 0xFFFF], b2 = m[(pc0 + 2) & 0xFFFF];
    const w = b1 | (b2 << 8);
    let c = 0, ea = 0, len = 1;
    const C = this.p & 1;
    const rdv = () => this.rd(ea);
    // addressing helpers
    const zp = () => { ea = b1; len = 2; };
    const zpx = () => { ea = (b1 + this.x) & 255; len = 2; };
    const zpy = () => { ea = (b1 + this.y) & 255; len = 2; };
    const ab = () => { ea = w; len = 3; };
    const abx = (pen) => { ea = (w + this.x) & 0xFFFF; len = 3; if (pen && ((w & 0xFF00) !== (ea & 0xFF00))) c++; };
    const aby = (pen) => { ea = (w + this.y) & 0xFFFF; len = 3; if (pen && ((w & 0xFF00) !== (ea & 0xFF00))) c++; };
    const izx = () => { const z = (b1 + this.x) & 255; ea = m[z] | (m[(z + 1) & 255] << 8); len = 2; };
    const izy = (pen) => { const base = m[b1] | (m[(b1 + 1) & 255] << 8); ea = (base + this.y) & 0xFFFF; len = 2; if (pen && ((base & 0xFF00) !== (ea & 0xFF00))) c++; };
    const imm = () => { ea = (pc0 + 1) & 0xFFFF; len = 2; };
    const adc = (v) => {
      const r = this.a + v + C;
      const ov = (~(this.a ^ v) & (this.a ^ r) & 0x80);
      this.p = (this.p & 0x3C) | (r > 255 ? 1 : 0) | (ov ? 0x40 : 0);
      this.a = this.nz(r);
    };
    const sbc = (v) => adc(v ^ 255);
    const cmp = (r, v) => { const t = r - v; this.p = (this.p & 0x7C) | (t >= 0 ? 1 : 0); this.nz(t & 255); };
    const br = (cond) => {
      len = 2;
      if (cond) {
        const off = b1 > 127 ? b1 - 256 : b1;
        const dst = (pc0 + 2 + off) & 0xFFFF;
        c += ((pc0 + 2) & 0xFF00) !== (dst & 0xFF00) ? 2 : 1;
        this.pc = dst; return true;
      }
      return false;
    };
    let jumped = false;
    // read-modify-write helper
    const rmw = (f) => { this.wr(ea, f(this.rd(ea))); };
    const asl = (v) => { this.p = (this.p & 0xFE) | ((v >> 7) & 1); return this.nz(v << 1); };
    const lsr = (v) => { this.p = (this.p & 0xFE) | (v & 1); return this.nz(v >> 1); };
    const rol = (v) => { const r = (v << 1) | C; this.p = (this.p & 0xFE) | ((v >> 7) & 1); return this.nz(r); };
    const ror = (v) => { const r = (v >> 1) | (C << 7); this.p = (this.p & 0xFE) | (v & 1); return this.nz(r); };
    switch (op) {
      // LDA
      case 0xA9: imm(); c = 2; this.a = this.nz(rdv()); break;
      case 0xA5: zp(); c = 3; this.a = this.nz(rdv()); break;
      case 0xB5: zpx(); c = 4; this.a = this.nz(rdv()); break;
      case 0xAD: ab(); c = 4; this.a = this.nz(rdv()); break;
      case 0xBD: abx(1); c += 4; this.a = this.nz(rdv()); break;
      case 0xB9: aby(1); c += 4; this.a = this.nz(rdv()); break;
      case 0xA1: izx(); c = 6; this.a = this.nz(rdv()); break;
      case 0xB1: izy(1); c += 5; this.a = this.nz(rdv()); break;
      // LDX
      case 0xA2: imm(); c = 2; this.x = this.nz(rdv()); break;
      case 0xA6: zp(); c = 3; this.x = this.nz(rdv()); break;
      case 0xB6: zpy(); c = 4; this.x = this.nz(rdv()); break;
      case 0xAE: ab(); c = 4; this.x = this.nz(rdv()); break;
      case 0xBE: aby(1); c += 4; this.x = this.nz(rdv()); break;
      // LDY
      case 0xA0: imm(); c = 2; this.y = this.nz(rdv()); break;
      case 0xA4: zp(); c = 3; this.y = this.nz(rdv()); break;
      case 0xB4: zpx(); c = 4; this.y = this.nz(rdv()); break;
      case 0xAC: ab(); c = 4; this.y = this.nz(rdv()); break;
      case 0xBC: abx(1); c += 4; this.y = this.nz(rdv()); break;
      // STA/STX/STY
      case 0x85: zp(); c = 3; this.wr(ea, this.a); break;
      case 0x95: zpx(); c = 4; this.wr(ea, this.a); break;
      case 0x8D: ab(); c = 4; this.wr(ea, this.a); break;
      case 0x9D: abx(0); c = 5; this.wr(ea, this.a); break;
      case 0x99: aby(0); c = 5; this.wr(ea, this.a); break;
      case 0x81: izx(); c = 6; this.wr(ea, this.a); break;
      case 0x91: izy(0); c = 6; this.wr(ea, this.a); break;
      case 0x86: zp(); c = 3; this.wr(ea, this.x); break;
      case 0x96: zpy(); c = 4; this.wr(ea, this.x); break;
      case 0x8E: ab(); c = 4; this.wr(ea, this.x); break;
      case 0x84: zp(); c = 3; this.wr(ea, this.y); break;
      case 0x94: zpx(); c = 4; this.wr(ea, this.y); break;
      case 0x8C: ab(); c = 4; this.wr(ea, this.y); break;
      // transfers
      case 0xAA: c = 2; this.x = this.nz(this.a); break;
      case 0xA8: c = 2; this.y = this.nz(this.a); break;
      case 0x8A: c = 2; this.a = this.nz(this.x); break;
      case 0x98: c = 2; this.a = this.nz(this.y); break;
      case 0xBA: c = 2; this.x = this.nz(this.s); break;
      case 0x9A: c = 2; this.s = this.x; break;
      // stack
      case 0x48: c = 3; this.push(this.a); break;
      case 0x68: c = 4; this.a = this.nz(this.pop()); break;
      case 0x08: c = 3; this.push(this.p | 0x30); break;
      case 0x28: c = 4; this.p = (this.pop() & 0xCF) | 0x20; break;
      // ADC/SBC
      case 0x69: imm(); c = 2; adc(rdv()); break;
      case 0x65: zp(); c = 3; adc(rdv()); break;
      case 0x75: zpx(); c = 4; adc(rdv()); break;
      case 0x6D: ab(); c = 4; adc(rdv()); break;
      case 0x7D: abx(1); c += 4; adc(rdv()); break;
      case 0x79: aby(1); c += 4; adc(rdv()); break;
      case 0x61: izx(); c = 6; adc(rdv()); break;
      case 0x71: izy(1); c += 5; adc(rdv()); break;
      case 0xE9: imm(); c = 2; sbc(rdv()); break;
      case 0xE5: zp(); c = 3; sbc(rdv()); break;
      case 0xF5: zpx(); c = 4; sbc(rdv()); break;
      case 0xED: ab(); c = 4; sbc(rdv()); break;
      case 0xFD: abx(1); c += 4; sbc(rdv()); break;
      case 0xF9: aby(1); c += 4; sbc(rdv()); break;
      case 0xE1: izx(); c = 6; sbc(rdv()); break;
      case 0xF1: izy(1); c += 5; sbc(rdv()); break;
      // AND/ORA/EOR
      case 0x29: imm(); c = 2; this.a = this.nz(this.a & rdv()); break;
      case 0x25: zp(); c = 3; this.a = this.nz(this.a & rdv()); break;
      case 0x35: zpx(); c = 4; this.a = this.nz(this.a & rdv()); break;
      case 0x2D: ab(); c = 4; this.a = this.nz(this.a & rdv()); break;
      case 0x3D: abx(1); c += 4; this.a = this.nz(this.a & rdv()); break;
      case 0x39: aby(1); c += 4; this.a = this.nz(this.a & rdv()); break;
      case 0x31: izy(1); c += 5; this.a = this.nz(this.a & rdv()); break;
      case 0x09: imm(); c = 2; this.a = this.nz(this.a | rdv()); break;
      case 0x05: zp(); c = 3; this.a = this.nz(this.a | rdv()); break;
      case 0x15: zpx(); c = 4; this.a = this.nz(this.a | rdv()); break;
      case 0x0D: ab(); c = 4; this.a = this.nz(this.a | rdv()); break;
      case 0x1D: abx(1); c += 4; this.a = this.nz(this.a | rdv()); break;
      case 0x19: aby(1); c += 4; this.a = this.nz(this.a | rdv()); break;
      case 0x11: izy(1); c += 5; this.a = this.nz(this.a | rdv()); break;
      case 0x49: imm(); c = 2; this.a = this.nz(this.a ^ rdv()); break;
      case 0x45: zp(); c = 3; this.a = this.nz(this.a ^ rdv()); break;
      case 0x4D: ab(); c = 4; this.a = this.nz(this.a ^ rdv()); break;
      case 0x5D: abx(1); c += 4; this.a = this.nz(this.a ^ rdv()); break;
      case 0x59: aby(1); c += 4; this.a = this.nz(this.a ^ rdv()); break;
      case 0x55: zpx(); c = 4; this.a = this.nz(this.a ^ rdv()); break;
      case 0x51: izy(1); c += 5; this.a = this.nz(this.a ^ rdv()); break;
      // CMP/CPX/CPY
      case 0xC9: imm(); c = 2; cmp(this.a, rdv()); break;
      case 0xC5: zp(); c = 3; cmp(this.a, rdv()); break;
      case 0xD5: zpx(); c = 4; cmp(this.a, rdv()); break;
      case 0xCD: ab(); c = 4; cmp(this.a, rdv()); break;
      case 0xDD: abx(1); c += 4; cmp(this.a, rdv()); break;
      case 0xD9: aby(1); c += 4; cmp(this.a, rdv()); break;
      case 0xC1: izx(); c = 6; cmp(this.a, rdv()); break;
      case 0xD1: izy(1); c += 5; cmp(this.a, rdv()); break;
      case 0xE0: imm(); c = 2; cmp(this.x, rdv()); break;
      case 0xE4: zp(); c = 3; cmp(this.x, rdv()); break;
      case 0xEC: ab(); c = 4; cmp(this.x, rdv()); break;
      case 0xC0: imm(); c = 2; cmp(this.y, rdv()); break;
      case 0xC4: zp(); c = 3; cmp(this.y, rdv()); break;
      case 0xCC: ab(); c = 4; cmp(this.y, rdv()); break;
      // BIT
      case 0x24: zp(); c = 3; { const v = rdv(); this.p = (this.p & 0x3D) | (v & 0xC0) | ((v & this.a) === 0 ? 2 : 0); } break;
      case 0x2C: ab(); c = 4; { const v = rdv(); this.p = (this.p & 0x3D) | (v & 0xC0) | ((v & this.a) === 0 ? 2 : 0); } break;
      // INC/DEC
      case 0xE6: zp(); c = 5; rmw((v) => this.nz(v + 1)); break;
      case 0xF6: zpx(); c = 6; rmw((v) => this.nz(v + 1)); break;
      case 0xEE: ab(); c = 6; rmw((v) => this.nz(v + 1)); break;
      case 0xFE: abx(0); c = 7; rmw((v) => this.nz(v + 1)); break;
      case 0xC6: zp(); c = 5; rmw((v) => this.nz(v - 1)); break;
      case 0xD6: zpx(); c = 6; rmw((v) => this.nz(v - 1)); break;
      case 0xCE: ab(); c = 6; rmw((v) => this.nz(v - 1)); break;
      case 0xDE: abx(0); c = 7; rmw((v) => this.nz(v - 1)); break;
      case 0xE8: c = 2; this.x = this.nz(this.x + 1); break;
      case 0xCA: c = 2; this.x = this.nz(this.x - 1); break;
      case 0xC8: c = 2; this.y = this.nz(this.y + 1); break;
      case 0x88: c = 2; this.y = this.nz(this.y - 1); break;
      // shifts
      case 0x0A: c = 2; this.a = asl(this.a); break;
      case 0x06: zp(); c = 5; rmw(asl); break;
      case 0x16: zpx(); c = 6; rmw(asl); break;
      case 0x0E: ab(); c = 6; rmw(asl); break;
      case 0x1E: abx(0); c = 7; rmw(asl); break;
      case 0x4A: c = 2; this.a = lsr(this.a); break;
      case 0x46: zp(); c = 5; rmw(lsr); break;
      case 0x56: zpx(); c = 6; rmw(lsr); break;
      case 0x4E: ab(); c = 6; rmw(lsr); break;
      case 0x5E: abx(0); c = 7; rmw(lsr); break;
      case 0x2A: c = 2; this.a = rol(this.a); break;
      case 0x26: zp(); c = 5; rmw(rol); break;
      case 0x36: zpx(); c = 6; rmw(rol); break;
      case 0x2E: ab(); c = 6; rmw(rol); break;
      case 0x3E: abx(0); c = 7; rmw(rol); break;
      case 0x6A: c = 2; this.a = ror(this.a); break;
      case 0x66: zp(); c = 5; rmw(ror); break;
      case 0x76: zpx(); c = 6; rmw(ror); break;
      case 0x6E: ab(); c = 6; rmw(ror); break;
      case 0x7E: abx(0); c = 7; rmw(ror); break;
      // flags
      case 0x18: c = 2; this.p &= 0xFE; break;
      case 0x38: c = 2; this.p |= 1; break;
      case 0x58: c = 2; this.p &= 0xFB; break;
      case 0x78: c = 2; this.p |= 4; break;
      case 0xB8: c = 2; this.p &= 0xBF; break;
      case 0xD8: c = 2; this.p &= 0xF7; break;
      case 0xF8: throw new Error(`SED at ${pc0.toString(16)}`);
      case 0xEA: c = 2; break;
      // branches
      case 0x10: c = 2; jumped = br(!(this.p & 0x80)); break;
      case 0x30: c = 2; jumped = br(this.p & 0x80); break;
      case 0x50: c = 2; jumped = br(!(this.p & 0x40)); break;
      case 0x70: c = 2; jumped = br(this.p & 0x40); break;
      case 0x90: c = 2; jumped = br(!(this.p & 1)); break;
      case 0xB0: c = 2; jumped = br(this.p & 1); break;
      case 0xD0: c = 2; jumped = br(!(this.p & 2)); break;
      case 0xF0: c = 2; jumped = br(this.p & 2); break;
      // jumps
      case 0x4C: c = 3; this.pc = w; jumped = true; break;
      case 0x6C: c = 5; this.pc = m[w] | (m[(w & 0xFF00) | ((w + 1) & 255)] << 8); jumped = true; break;
      case 0x20: c = 6; { const r = (pc0 + 2) & 0xFFFF; this.push(r >> 8); this.push(r & 255); this.pc = w; jumped = true; if (this.incl) this.cs.push([w, this.cyc]); } break;
      case 0x60: c = 6; { const lo = this.pop(), hi = this.pop(); this.pc = ((lo | (hi << 8)) + 1) & 0xFFFF; jumped = true;
        if (this.incl && this.cs.length) { const [t, c0] = this.cs.pop(); const e = this.incl.get(t) || [0, 0]; e[0]++; e[1] += this.cyc + 6 - c0; this.incl.set(t, e); } } break;
      default: throw new Error(`opcode $${op.toString(16)} at $${pc0.toString(16)}`);
    }
    if (!jumped) this.pc = (pc0 + len) & 0xFFFF;
    this.cyc += c;
    if (this.prof) this.prof[pc0] += c;
  }
}
