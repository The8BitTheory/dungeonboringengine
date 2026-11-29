// dbe wire: wireframe geometry (docs/specs/W1-wireframe.md).
//   wire build view.toml [--out DIR]       writes <name>.dwg (PRG, load address [output].load, default $6000)
//   wire info  view.toml                   pose sizes and DWG length
//   wire sprite sprites.toml [--out DIR]   monochrome sprite set <name>.sw (SW v2, W3)
// [output].dir is relative to the TOML file; --out overrides it.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import * as W from '../core/wire.js';
import * as S from '../core/wspr.js';
import { existsSync } from 'node:fs';

function usage(msg) { const e = new Error(msg); e.usage = true; return e; }

const hex = (v) => '$' + v.toString(16);

export function wireCli(argv, io) {
  const [cmd, toml, ...rest] = argv;
  if (!['build', 'info', 'sprite'].includes(cmd) || !toml) throw usage('usage: dbe.js wire build|info view.toml [--out DIR] | wire sprite sprites.toml [--out DIR]');
  let out = null;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--out' && i + 1 < rest.length) out = rest[++i];
    else throw usage(`wire: unknown argument ${rest[i]}`);
  }
  if (cmd === 'sprite') {
    const base = dirname(toml);
    const r = S.buildSw(readFileSync(toml, 'utf8'), (p) => { const f = resolve(base, p); return existsSync(f) ? new Uint8Array(readFileSync(f)) : null; });
    const end = r.info.load + r.info.total;
    io.out(`${r.info.name}: ${r.info.images} images, SW ${r.info.total} bytes at ${hex(r.info.load)}-${hex(end - 1)}`);
    if (r.info.load < 0x4000 || end > 0x8000 && r.info.load < 0xF500 || end > 0xFC00) throw new S.SprWError('SW outside the free bank 1 areas');
    const dir = out ? resolve(out) : resolve(base, '../../build/demo/wire');
    mkdirSync(dir, { recursive: true });
    const p = join(dir, `${r.info.name}.sw`);
    writeFileSync(p, r.bytes);
    io.out(`written ${p}`);
    return 0;
  }
  const cfg = W.parseWire(readFileSync(toml, 'utf8'));
  const dwg = W.bakeDwg(cfg);
  const end = cfg.load + dwg.info.total;
  io.out(`${cfg.name}: ${cfg.mode ? 'double' : 'hires'} ${cfg.widthPx} x ${cfg.height}, ${dwg.info.poses.length} poses, `
    + `DWG ${dwg.info.total} bytes at ${hex(cfg.load)}-${hex(end - 1)}${cfg.color ? ' (with the W5 colour table and work area)' : ''}, frame buffer ${cfg.vw * cfg.height} bytes`);
  if (cmd === 'info') {
    for (const p of dwg.info.poses) io.out(`  ${p.kind} ${p.k}: cells ${p.amax - p.amin} x ${p.bmax - p.bmin}, near ${p.near}, ${p.bytes} bytes`);
    return 0;
  }
  const inLow = cfg.load >= 0x4000 && end <= 0x8000, inHigh = cfg.load >= 0xF500 && end <= 0xFC00;
  if (!inLow && !inHigh) throw new W.WireError(`DWG ${hex(cfg.load)}-${hex(end - 1)} outside the free bank 1 areas ($4000-$7FFF, $F500-$FBFF)`);
  if (cfg.vw * cfg.height > 8000) throw new W.WireError(`frame buffer ${cfg.vw * cfg.height} bytes > 8000`);
  if (cfg.openings && cfg.openings.size && (cfg.vw * cfg.height > W.W4_FB || cfg.nc > W.W4_NC)) {
    throw new W.WireError(`openings (W4) need VW * VH <= ${W.W4_FB} and NC <= ${W.W4_NC} (buffers from $9600)`);
  }
  const dir = out ? resolve(out) : resolve(dirname(toml), cfg.dir);
  mkdirSync(dir, { recursive: true });
  const p = join(dir, `${cfg.name}.dwg`);
  writeFileSync(p, dwg.bytes);
  io.out(`written ${p}`);
  return 0;
}
