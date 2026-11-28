#!/bin/sh
# Builds build/wire/dbew.lib (bank 1, $B000) and build/wire/dbew.lo (bank 0, $1300, LOW segment) with ca65/ld65; the stub is
# DBE's build/dbe$VERSION.stub (engine/build.sh). ld65 writes the second memory area file as <output>.lo.
set -e
cd "$(dirname "$0")"
mkdir -p ../build/wire
ca65 -t none -I ../engine $XDEF -o ../build/wire/wlib.o wlib.s
ld65 -C wlib.cfg -m ../build/wire/wlib.map -Ln ../build/wire/wlib.lbl -o ../build/wire/dbew.lib ../build/wire/wlib.o
mv ../build/wire/dbew.lib.lo ../build/wire/dbew.lo
ls -l ../build/wire/dbew.lib ../build/wire/dbew.lo
