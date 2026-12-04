#!/bin/sh
# Editor screenshots of the manual (docs/manual/img/ed-*.png, Part A; spec docs/specs/M1-manual.md 4): the dbew editor
# in headless Chrome (same call as tools/dbew-editor/smoke.sh) on the tutorial project tutorial/game.toml, one
# screenshot per row of the table below (URL parameters of tools/dbew-editor/README.md). The problems screenshot opens a
# broken copy of the project in a temp dir outside the repository (an item without a floor sprite on the floor, an
# unused flag, a stairs link on the wrong kind of cell).
# usage: docs/manual/tools/shots.sh [NAME ...]   (default: all; NAME without ed- and .png)   needs: python3, curl, chrome
set -eu
unset DISPLAY      # a forwarded X display (ssh -X) makes Chrome wait seconds for its GPU process on every start
export DBUS_SESSION_BUS_ADDRESS=disabled:   # else every headless Chrome start waits ~25 s (D-Bus timeout) before its first request
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
OUT=$ROOT/docs/manual/img
CHROME=${CHROME:-$(command -v chrome || command -v google-chrome || command -v chromium)}
TMP=$(mktemp -d)
# the web root: the repository's folders the editor needs, and the broken copy beside them
mkdir "$TMP/www" "$TMP/www/broken"
for d in tools tutorial demo-vector build; do [ -e "$ROOT/$d" ] && ln -s "$ROOT/$d" "$TMP/www/$d"; done
sed -e 's/^<\.\.\.D\.\.#$/<.a.D..#/' \
    -e 's/^link = "stairs_down"$/link = "ladder_down"/' \
    "$ROOT/tutorial/game.toml" >"$TMP/www/broken/game.toml"
printf '\n[flags.spare]\nstart = false\n' >>"$TMP/www/broken/game.toml"
sed -i 's/^"<" = "stairsup"$/&\na = { tile = "corridor", item = "leather_armour" }/' "$TMP/www/broken/game.toml"
PORT=$(python3 -c "import socket;s=socket.socket();s.bind(('127.0.0.1',0));print(s.getsockname()[1])")
python3 -m http.server "$PORT" --bind 127.0.0.1 -d "$TMP/www" >"$TMP/http.log" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null; rm -rf "$TMP"' EXIT
until curl -s -o /dev/null "http://127.0.0.1:$PORT/"; do :; done
OPTS="--headless=new --disable-gpu --no-sandbox --hide-scrollbars --user-data-dir=$TMP/chrome --virtual-time-budget=20000"
# name | project | URL parameters | window   (chapter)
TABLE='
overview      | tutorial | -                                      | 1500,1100   a1
selection     | tutorial | sel=1,5,5,8                            | 1500,1100   a2
tiles         | tutorial | tab=tiles&row=door                     | 1500,900    a3
walk          | tutorial | cam=5,6,1                              | 1500,1100   a4
automap       | tutorial | amap=1                                 | 1500,1100   a4
texts         | tutorial | tab=texts&row=sign                     | 1500,800    a5
flags         | tutorial | tab=flags&row=plate                    | 1500,700    a5
ev-text       | tutorial | sel=0,6,0,6&cam=1,6,3                  | 1500,1100   a6
ev-trap       | tutorial | sel=7,6,7,6&cam=5,6,1                  | 1500,1100   a6
ev-teleport   | tutorial | sel=10,3,10,3&cam=8,3,1                | 1500,1100   a6
ev-link       | tutorial | sel=11,6,11,6&cam=9,6,1                | 1500,1150   a6
ev-switch     | tutorial | map=cellar&sel=2,0,2,0&cam=2,1,0       | 1500,1150   a6
ev-secret     | tutorial | sel=3,2,3,2&cam=2,2,1                  | 1500,1150   a6
ev-lock-flag  | tutorial | sel=2,4,2,4&cam=2,5,0                  | 1500,1100   a6
ev-lock-item  | tutorial | map=cellar&sel=4,2,4,2&cam=3,2,1       | 1500,1100   a6
ev-heal       | tutorial | sel=8,7,8,7&cam=8,6,2                  | 1500,1100   a6
ev-basic      | tutorial | sel=9,6,9,6&cam=8,6,1                  | 1500,1100   a6
ev-give       | tutorial | map=cellar&sel=7,2,7,2&cam=6,2,1       | 1500,1100   a6
items         | tutorial | tab=items&row=potion                   | 1500,900    a7
item-floor    | tutorial | sel=2,7,2,7&cam=2,5,2                  | 1500,1100   a7
sprite-check  | tutorial | tab=items&row=short_sword              | 1500,1500   a8
problems      | broken   | -                                      | 1500,1400   a9
'
echo "$TABLE" | while IFS='|' read -r name proj par win; do
  name=$(echo $name); [ -n "$name" ] || continue
  if [ $# -gt 0 ]; then case " $* " in *" $name "*) ;; *) continue ;; esac; fi
  proj=$(echo $proj); par=$(echo $par); win=$(echo $win); win=${win%% *}   # the chapter after the window size is a comment
  [ "$proj" = broken ] && file=broken/game.toml || file=tutorial/game.toml
  url="http://127.0.0.1:$PORT/tools/dbew-editor/?http=/&open=$file"
  [ "$par" = - ] || url="$url&$par"
  timeout 120 "$CHROME" $OPTS --window-size="$win" --screenshot="$OUT/ed-$name.png" "$url" >/dev/null 2>&1
  echo "img/ed-$name.png"
done
