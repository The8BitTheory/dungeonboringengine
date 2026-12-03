#!/bin/sh
# Headless smoke test of the dbew editor (docs/specs/E1-dbew-editor.md 10.2): serves the repo read-only over HTTP, opens
# demo-vector/game.toml in Chrome (headless) and checks: the app finished, the grid of the main map (20 x 16) is drawn,
# the 3D view of the start pose equals the model (CRC-32 of the VDC page, tools/js/core/wpage.js, computed here by
# node from wire.js render), the scripted interaction (?test=edit: mouse rectangle, set a tile in the inspector, undo,
# one walk step; E2: add an event in the inspector, edit its form, pick its target cell in the grid, rename a text in the
# Texts tab (events follow), a broken reference in the problems, undo) passed, the sprite set is drawn on a selected cell,
# the Tiles tab draws its table and previews, the Texts and Flags tabs their tables and forms, the event forms of a cell;
# E3: a view with an item on the floor equals the model, the Items tab (table, extra fields, sprite preview), and in
# ?test=edit: add an item, put it on a cell, rename it, a lock by item, delete it (problems), undo.
# usage: tools/dbew-editor/smoke.sh [SHOTDIR]   (SHOTDIR: screenshots map.png, map-sel.png, map-sprite.png, map-amap.png,
#        tiles.png, map-events.png, map-switch.png, texts.png, flags.png, items.png, map-item.png)   needs: python3, node, chrome
set -eu
unset DISPLAY      # a forwarded X display (ssh -X) makes Chrome wait seconds for its GPU process on every start
export DBUS_SESSION_BUS_ADDRESS=disabled:   # else every headless Chrome start waits ~25 s (D-Bus timeout) before its first request
ROOT=$(cd "$(dirname "$0")/../.." && pwd)
CHROME=${CHROME:-$(command -v chrome || command -v google-chrome || command -v chromium)}
TMP=$(mktemp -d)
PORT=$(python3 -c "import socket;s=socket.socket();s.bind(('127.0.0.1',0));print(s.getsockname()[1])")
python3 -m http.server "$PORT" --bind 127.0.0.1 -d "$ROOT" >"$TMP/http.log" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null; rm -rf "$TMP"' EXIT
until curl -s -o /dev/null "http://127.0.0.1:$PORT/"; do :; done
BASE="http://127.0.0.1:$PORT/tools/dbew-editor/?http=/&open=demo-vector/game.toml"
OPTS="--headless=new --disable-gpu --no-sandbox --user-data-dir=$TMP/chrome --window-size=1500,1000 --virtual-time-budget=20000"
# expected CRCs: the start pose and a pose that sees the potion (5,14 facing N; E3), rendered with the items on the floor as
# the game draws them (all sprite sets, ITEMSET of dbewres.js itemSets)
EXPS=$(cd "$ROOT" && node --input-type=module -e "
import * as W from './tools/js/core/wire.js'; import * as G from './tools/js/core/wpage.js'; import * as SW from './tools/js/core/wspr.js';
import * as P from './tools/js/core/project.js'; import * as R from './tools/js/core/dbewres.js';
import { loadProject } from './tools/js/cli/dbew-project.js';
const pr = loadProject('demo-vector/game.toml'), d = W.parseDwg(W.bakeDwg(pr.wire()).content), m = pr.map('main');
const sets = [...Object.keys(pr.data.sprites).map((id) => W.parseSw(SW.buildSw(P.spriteInput(pr.data, id), pr.resolve).content)), ...new Array(8).fill(null)].slice(0, 8);
const scene = { objs: [], sets, mapW: m.width, mapH: m.height, content: (x, y) => m.content[y * m.width + x], itemSet: R.itemSets(pr.data), itemPhase: 0 };
const crc = (x, y, v) => G.checksum(G.page(d, W.render(d, W.mapAccess(m), { x, y, v, pose: 0 }, scene)));
console.log(crc(m.start % m.width, Math.floor(m.start / m.width), m.direction), crc(5, 14, 0));")
EXP=${EXPS% *}; EXP2=${EXPS#* }
DOM=$(timeout 120 "$CHROME" $OPTS --dump-dom "$BASE" 2>/dev/null)
echo "$DOM" | grep -q 'data-ready="1"' || { echo "FAIL: app did not finish"; echo "$DOM" | grep -o 'id="status"[^<]*<'; exit 1; }
echo "$DOM" | grep -q 'map main: 20 × 16' || { echo "FAIL: grid of the main map not drawn"; exit 1; }
CRC=$(echo "$DOM" | grep -o 'data-crc="[0-9a-f]*"' | head -1 | cut -d'"' -f2)
[ "$CRC" = "$EXP" ] || { echo "FAIL: 3D view crc $CRC, model $EXP"; exit 1; }
echo "$DOM" | grep -q 'No problems' || { echo "FAIL: problems reported for the demo"; echo "$DOM" | grep -o '<ul class="problems"[^>]*>.*</ul>' | head -c 600; exit 1; }
echo "$DOM" | grep -q 'bytes free to \$8000' || { echo "FAIL: budget not shown"; exit 1; }
D2=$(timeout 120 "$CHROME" $OPTS --dump-dom "$BASE&test=edit" 2>/dev/null)
T=$(echo "$D2" | grep -o 'test [^<]*' | head -1)
echo "$T" | grep -q '^test ok' || { echo "FAIL: interaction: ${T:-no result}"; exit 1; }
D4=$(timeout 120 "$CHROME" $OPTS --dump-dom "$BASE&sel=1,11,1,11&spr=1" 2>/dev/null)
echo "$D4" | grep -q ' 1 sprites ·' || { echo "FAIL: sprite set not drawn"; echo "$D4" | grep -o 'id="viewstatus"[^<]*'; exit 1; }
D8=$(timeout 120 "$CHROME" $OPTS --dump-dom "$BASE&cam=5,14,0" 2>/dev/null)
C2=$(echo "$D8" | grep -o 'data-crc="[0-9a-f]*"' | head -1 | cut -d'"' -f2)
[ "$C2" = "$EXP2" ] || { echo "FAIL: 3D view with the potion on the floor: crc $C2, model $EXP2"; exit 1; }
echo "$D8" | grep -q ' 1 sprites ·' || { echo "FAIL: item sprite not drawn"; echo "$D8" | grep -o 'id="viewstatus"[^<]*'; exit 1; }
D9=$(timeout 120 "$CHROME" $OPTS --dump-dom "$BASE&tab=items" 2>/dev/null)
echo "$D9" | grep -q 'item 1: rusty_key' || { echo "FAIL: items tab"; exit 1; }
[ "$(echo "$D9" | grep -o '<tr' | wc -l)" -ge 11 ] || { echo "FAIL: items table / extra fields"; exit 1; }
echo "$D9" | grep -q 'id="item-sprprev" width="[1-9][0-9]' || { echo "FAIL: floor sprite preview"; exit 1; }
D3=$(timeout 120 "$CHROME" $OPTS --dump-dom "$BASE&tab=tiles" 2>/dev/null)
echo "$D3" | grep -q 'Tile dungeon.wall' || { echo "FAIL: tiles tab"; exit 1; }
[ "$(echo "$D3" | grep -o 'class="tileprev"' | wc -l)" = 4 ] || { echo "FAIL: tile preview"; exit 1; }
D5=$(timeout 120 "$CHROME" $OPTS --dump-dom "$BASE&tab=texts" 2>/dev/null)
echo "$D5" | grep -q 'text 0: sign' || { echo "FAIL: texts tab"; exit 1; }
[ "$(echo "$D5" | grep -o '<tr' | wc -l)" -ge 9 ] || { echo "FAIL: texts table"; exit 1; }
echo "$D5" | grep -q 'id="text-preview"' || { echo "FAIL: text preview"; exit 1; }
D6=$(timeout 120 "$CHROME" $OPTS --dump-dom "$BASE&tab=flags" 2>/dev/null)
echo "$D6" | grep -q 'flag 0: plate' || { echo "FAIL: flags tab"; exit 1; }
D7=$(timeout 120 "$CHROME" $OPTS --dump-dom "$BASE&sel=9,4,9,4" 2>/dev/null)
echo "$D7" | grep -q 'class="evcard"' || { echo "FAIL: event form of the secret wall"; exit 1; }
echo "$D7" | grep -q 'secret wall (2 changes)' || { echo "FAIL: event summary"; exit 1; }
if [ $# -ge 1 ]; then
  timeout 120 "$CHROME" $OPTS --window-size=1500,1300 --screenshot="$1/map-events.png" "$BASE&sel=4,10,4,10" >/dev/null 2>&1
  timeout 120 "$CHROME" $OPTS --window-size=1500,1300 --screenshot="$1/map-switch.png" "$BASE&sel=5,11,5,11" >/dev/null 2>&1
  timeout 120 "$CHROME" $OPTS --screenshot="$1/texts.png" "$BASE&tab=texts" >/dev/null 2>&1
  timeout 120 "$CHROME" $OPTS --screenshot="$1/flags.png" "$BASE&tab=flags" >/dev/null 2>&1
  timeout 120 "$CHROME" $OPTS --screenshot="$1/items.png" "$BASE&tab=items" >/dev/null 2>&1
  timeout 120 "$CHROME" $OPTS --window-size=1500,1300 --screenshot="$1/map-item.png" "$BASE&sel=5,12,5,12&cam=5,14,0" >/dev/null 2>&1
  timeout 120 "$CHROME" $OPTS --window-size=1500,1500 --screenshot="$1/map.png" "$BASE" >/dev/null 2>&1
  timeout 120 "$CHROME" $OPTS --screenshot="$1/map-sel.png" "$BASE&sel=11,1,14,3" >/dev/null 2>&1
  timeout 120 "$CHROME" $OPTS --screenshot="$1/map-sprite.png" "$BASE&sel=1,11,1,11&spr=1" >/dev/null 2>&1
  timeout 120 "$CHROME" $OPTS --screenshot="$1/map-amap.png" "$BASE&amap=1" >/dev/null 2>&1
  timeout 120 "$CHROME" $OPTS --screenshot="$1/tiles.png" "$BASE&tab=tiles" >/dev/null 2>&1
fi
echo "smoke ok: view crc $CRC = model, item view $C2 = model; $T"
