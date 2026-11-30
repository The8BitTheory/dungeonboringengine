#!/bin/sh
# Builds the dbew libs with ca65/ld65 (docs/specs/W1-wireframe.md 8): the display mode is a build-time choice.
#   double (default): build/wire/dbew.lib (bank 1, $9F40) + build/wire/dbew.lo (bank 0, $1300) + build/wire/dbew.ini (set-up
#                     loader, bank 1 $8000), wlib.map / wlib.lbl
#   hires (-DHIRES):  build/wire/dbew-h.lib + build/wire/dbew-h.lo + build/wire/dbew-h.ini, wlib-h.map / wlib-h.lbl
# dbew.x (dbew-h.x): bank 1 $2C00 (XTRA, since 2026-11-30; 5 KB since the ladders and shades).
# dbew.am (dbew-h.am): bank 1 $5800, automap module (optional; double layout, also built for hires).
# The stub is DBE's build/dbe$VERSION.stub (engine/build.sh). ld65 writes the other memory area files as <output>.lo / <output>.ini.
# $XDEF: extra assembler options for both builds (e.g. "-D XCOUNT"); $WMODES: "d h" (default), "d" or "h".
set -e
cd "$(dirname "$0")"
mkdir -p ../build/wire
for m in ${WMODES:-d h}; do
  if [ "$m" = h ]; then sfx=-h; mdef="-D HIRES"; else sfx=; mdef=; fi
  ca65 -t none -I ../engine $XDEF $mdef -o ../build/wire/wlib$sfx.o wlib.s
  ld65 -C wlib.cfg -m ../build/wire/wlib$sfx.map -Ln ../build/wire/wlib$sfx.lbl -o ../build/wire/dbew$sfx.lib ../build/wire/wlib$sfx.o
  mv ../build/wire/dbew$sfx.lib.lo ../build/wire/dbew$sfx.lo
  mv ../build/wire/dbew$sfx.lib.ini ../build/wire/dbew$sfx.ini
  mv ../build/wire/dbew$sfx.lib.x ../build/wire/dbew$sfx.x
  mv ../build/wire/dbew$sfx.lib.am ../build/wire/dbew$sfx.am
  ls -l ../build/wire/dbew$sfx.lib ../build/wire/dbew$sfx.lo ../build/wire/dbew$sfx.ini ../build/wire/dbew$sfx.x ../build/wire/dbew$sfx.am
done
