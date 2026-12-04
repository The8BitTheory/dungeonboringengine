# A1. Getting started

As of build 045 / E3 / B1c.

The dbew editor makes all the data of a game: the levels, the tiles, the events, the texts, the flags and the items. It
runs in the browser, straight from the repository, and writes one file, the project TOML (`format = "dbewgame"`). This
chapter opens the editor, looks around in it and starts a game of your own, the way the tutorial project
[tutorial/game.toml](../../tutorial/game.toml) was started.

## What you need

| Tool | What for |
|---|---|
| Chrome or Edge | the editor; only these browsers can write to a folder (File System Access API); others read a folder and offer the saved file as a download |
| Python 3 | a small local web server for the repository (`python3 -m http.server`) |
| Node 24 or newer, VICE 3.10 | building and running the game (chapter [A9](a9-problems-budget-build.md), Part B) |

## Serving the repository and opening a project

The editor is a page of the repository. Serve the repository root on your own machine:

```
python3 -m http.server --bind 127.0.0.1
```

and open `http://localhost:8000/tools/dbew-editor/` in Chrome. Click **Open project folder** and choose the repository
folder (or any folder with a game project in it). The editor lists every TOML file with `format = "dbewgame"` below that
folder; when there are several (the repository has `demo-vector/game.toml` and `tutorial/game.toml`), a selector appears
next to the button. The browser remembers the folder: next time the button **Reopen …** asks once for permission.

**A quick look** without the folder picker opens a project read only (saving downloads the file):

```
http://localhost:8000/tools/dbew-editor/?http=/&open=tutorial/game.toml
```

**Online**, the editor is also published on GitHub Pages:
`https://the8bittheory.github.io/dungeonboringengine/tools/dbew-editor/`. It is served over https, so the folder picker
works there too; the folder you open is always the one on your own machine. `?http=../../&open=demo-vector/game.toml`
shows the demo there read only.

## A tour of the window

![The editor with the tutorial project: map list, grid, 3D view, inspector](img/ed-overview.png)

- **The bar at the top**: **Open project folder**, the open project (with "read only" for a quick look), the tabs
  **Map**, **Tiles**, **Texts**, **Flags**, **Items**, then **Undo**, **Redo**, **Save** and the problems badge (here
  "No problems"; a click scrolls to the list). The status line below says what the last action did.
- **Map tab** (chapter [A2](a2-maps.md)): on the left the map list and the grid of the selected map; on the right the 3D
  view (chapter [A4](a4-3d-view.md)), below it the inspector for the selected cells (tile, item, events, start) and the
  properties of the map.
- **Tiles, Texts, Flags, Items** (chapters [A3](a3-tiles.md), [A5](a5-texts-flags.md), [A7](a7-items.md)): a table with
  one row per record and a form for the selected row.
- **At the bottom**, on every tab: the problems and the budget (chapter [A9](a9-problems-budget-build.md)).

In the screenshot the grid shows the main level of the tutorial: the start room in the south-west with the green start
arrow at 3,7 (the cyan frame is the party of the 3D view, which starts there too), the key room in the north-west, the
yard (light green) in the north-east, the corridor to the stairs in the east. The small letters are the events of
chapter [A6](a6-events.md), the yellow numbers the items of chapter [A7](a7-items.md).

## Starting a game of your own

The editor has no "new project": you start from a project that works and trim it. The demo game is the natural
starting point, since its view, its tile set and its item pictures are made already.

For your own game, copy the whole folder:

```
cp -r demo-vector mygame
```

That copies `game.toml`, the program `demo.bas` (the template of chapter [B10](b10-to-the-template.md)), `build.js` and
the pictures in `art/`. Delete `mygame/README.md` (it describes the demo) and `mygame/.build-index` if the copy has one
(the build index counter of the demo).

The tutorial project was started a little differently: it lives in `tutorial/` beside its BASIC steps, and it copied only
`demo-vector/game.toml`. Its pictures stay in the demo's folder, so their paths point there:

```toml
[sprites.key]
png = "../demo-vector/art/items.png"
```

Then the copy was trimmed:

1. **By hand in the TOML** (the editor has no form for these yet, chapter [A8](a8-by-hand.md)): the sprite set
   `[sprites.goblin]` (the tutorial has no monsters), the picture paths, and in `[game]` the title, the disk name and the
   program:

   ```toml
   [game]
   title = "dbew tutorial"
   start_map = "main"
   program = "steps/08-inventory.bas"
   disk = "tutorial"
   ```

   and `dir = "../build/tutorial"` in `[view.output]`.
2. **In the editor**: open the copy (choose it in the selector), delete the demo's events (inspector, the × of each
   event form), then its levels `up` and `down` (**Delete** in the map list; it asks and lists what still uses the map,
   so delete the events that lead there first), and the demo's text `draught` (Texts tab). New texts came later
   (chapter [A5](a5-texts-flags.md)). Then the main level was resized and redrawn, and the cellar was added: chapter [A2](a2-maps.md).

The tutorial kept the demo's `[view]`, its tile set `dungeon` (chapter [A3](a3-tiles.md)), the four item pictures and
the five items.

## Saving and undo

**Ctrl+S** (or **Save**) writes the project file. The editor writes the whole TOML again but keeps your comments, so a
hand-edited file stays readable. Unsaved changes show a `*` in the window title and a dot on each changed tab.

**Ctrl+Z** and **Ctrl+Y** (or **Ctrl+Shift+Z**) undo and redo any change over the whole project, whichever tab made it.
Keys other than Ctrl+S do nothing while a form field has the focus.

## Reference

- Opening, URL parameters, keys, panels: [tools/dbew-editor/README.md](../../tools/dbew-editor/README.md)
- The project file: [docs/specs/E1-dbew-editor.md](../specs/E1-dbew-editor.md) section 2.1
- The demo game and its template: [demo-vector/README.md](../../demo-vector/README.md)
