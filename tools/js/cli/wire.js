// dbe wire: wireframe geometry (docs/specs/W1-wireframe.md).
//   wire build view.toml [--out DIR]       writes <name>.dwg (PRG, load address [output].load, default $6000)
//   wire info  view.toml                   pose sizes and DWG length
// [output].dir is relative to the TOML file; --out overrides it.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve, join } from 'node:path';
import * as W from '../core/wire.js';

function usage(msg) { const e = new Error(msg); e.usage = true; return e; }

const hex = (v) => '$' + v.toString(16);

export function wireCli(argv, io) {
  const [cmd, toml, ...rest] = argv;
  if (!['build', 'info'].includes(cmd) || !toml) throw usage('usage: dbe.js wire build|info view.toml [--out DIR]');
  let out = null;
  for (let i = 0; i < rest.length; i++) {
    if (rest[i] === '--out' && i + 1 < rest.length) out = rest[++i];
    else throw usage(`wire: unknown argument ${rest[i]}`);
  }
  const cfg = W.parseWire(readFileSync(toml, 'utf8'));
  const dwg = W.bakeDwg(cfg);
  const end = cfg.load + dwg.info.total;
  io.out(`${cfg.name}: ${cfg.mode ? 'double' : 'hires'} ${cfg.widthPx} x ${cfg.height}, ${dwg.info.poses.length} poses, `
    + `DWG ${dwg.info.total} bytes at ${hex(cfg.load)}-${hex(end - 1)}, frame buffer ${cfg.vw * cfg.height} bytes`);
  if (cmd === 'info') {
    for (const p of dwg.info.poses) io.out(`  ${p.kind} ${p.k}: cells ${p.amax - p.amin} x ${p.bmax - p.bmin}, near ${p.near}, ${p.bytes} bytes`);
    return 0;
  }
  const inLow = cfg.load >= 0x4000 && end <= 0x8000, inHigh = cfg.load >= 0xF500 && end <= 0xFC00;
  if (!inLow && !inHigh) throw new W.WireError(`DWG ${hex(cfg.load)}-${hex(end - 1)} outside the free bank 1 areas ($4000-$7FFF, $F500-$FBFF)`);
  if (cfg.vw * cfg.height > 12288) throw new W.WireError(`frame buffer ${cfg.vw * cfg.height} bytes > 12288`);
  const dir = out ? resolve(out) : resolve(dirname(toml), cfg.dir);
  mkdirSync(dir, { recursive: true });
  const p = join(dir, `${cfg.name}.dwg`);
  writeFileSync(p, dwg.bytes);
  io.out(`written ${p}`);
  return 0;
}
