#!/usr/bin/env python3
"""Runs a boot PRG with its disk in Z64K (exact VDC) until the debug cartridge ends it ($D7FF) and writes the VDC frame
(Z64KShot.java: reflection on MOS8563.pixels) as raw file. usage: z64k_shot.py DISK BOOT.prg OUT.raw [TIMEOUT]
Own Xvfb and own processes only (vdc-basic test/z64k.py); process end = event, limit and timeout are guards."""
import os, sys
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(os.environ.get('VDCBASIC_DIR', os.path.expanduser('~/git/vdc-basic')), 'test'))
import z64k  # noqa: E402
z64k.RUNNER = os.path.join(HERE, 'Z64KShot.java')
disk, boot, raw = sys.argv[1:4]
tmo = int(sys.argv[4]) if len(sys.argv) > 4 else 1200
os.environ['Z64K_VDCRAW'] = raw
r = z64k.run(boot, d64=disk, limit=3_000_000_000, timeout=tmo)
print('\n'.join(l for l in r.log.splitlines() if l.startswith('Z64KShot')))
print(f'z64k: exit code {r.rc} after {r.secs:.0f} s')
sys.exit(r.rc)
