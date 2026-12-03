# E1: dbew editor – one simple editor for a whole dbew game

As of: 2026-12-01. **Draft for review.** Requested by the user after the question "what must a jam participant be able
to do?": everything a game needs is set in **one editor**, as simple as possible, tailored to dbew (the wireframe engine,
not the textured DBE). Decisions already made (2026-12-01):

| # | Decision |
|---|---|
| U1 | Browser only, as the existing DBE tools (`tools/web`): static page, project folder through the File System Access API (Chromium browsers). Building the d81 stays a command line step. |
| U2 | Game data: **fixed fields per kind plus free extra fields** that the game author adds (number or text); BASIC gets them too. |
| U3 | Events on map cells: **fixed event types with parameters** (forms), plus one type "BASIC subroutine" for special cases. |
| U4 | Preview: map plus the **3D view of the JS model, walkable**, with item and monster sprites; every change is visible at once. |
| U5 | Sprites: **import only** (PNG / GIF from a PC paint program), the editor converts and previews; no pixel editor. |
| U6 | Order: this spec first, then editor part and BASIC template part together, topic by topic (section 10). |
| U7 | **One big TOML file** per game holds everything (maps, tiles, data, texts, settings); not several files. |
| U8 | No pixel / colour budget check: the view renders to at most 320 x 200 (VDC, 16 colours), the jam limits cannot be exceeded. |
| U9 | One phase after the other; **E0–E4 is the MVP frame**. |
| U10 | Party, combat, weapon and player stats and the combat formulas are **BASIC** (template), not set in the editor. |
| U11 | Own app (`tools/dbew-editor/`). Tile set **per map**; several maps may use the same one. |
| U12 | Game data reach BASIC as **pre-filled arrays** (`m%(7)` instead of `peek(1234+7)`), section 9. |
| U13 | The editor holds the **values** (extra fields); the build writes them into **predefined arrays** with fixed names (e.g. item stats: first index = item id, second = field: 0 damage, 1 armour, 2 price …). The engine's **loader fills them during engine init** (ideally the set-up loader, so no resident memory is lost); after init all arrays are filled; the documentation lists them. |
| U14 | Pictures are separate files (referenced from the TOML); `game.bas` is a separate file and must compile with Blitz!. |
| U15 | **Texts out of the program code** as far as possible: everything narrative or defined in the editor certainly; short texts in the code are acceptable. |
| U16 | Arrays (2026-12-01, after the prototype `docs/analysis/array-loader-prototype.md`, variant **C**): engine init loads the resource and publishes the sizes; a **fixed, documented template line** in `game.bas` runs BASIC's own `DIM` with these sizes (`dim is%(ni,nf),in$(ni),…`, not generated, ~43 bytes in Blitz!); a loader fill call then finds the arrays by name and writes values and string descriptors. Rejected: the loader calling the ROM DIM (Blitz! dimensions undimensioned arrays at start, REDIM'D), hand-built arrays (ties the engine to Blitz! internals). Rules for `game.bas`: no `CLR` / `RUN` after engine init; the array names are reserved; assigning to the loader's string elements is allowed. Texts in the resource need 2 spare bytes each and a fixed place outside the string heap (not the `dbew.ini` area at `$8000`). |
| U17 | Where texts appear (message line, popup) is decided by the game's BASIC code, not by the engine. |
| U18 | Texts are printed with VDC-BASIC `VMP`, so they reach BASIC as **string arrays** filled by the loader (names, messages); ideally the descriptors point into the text resource (no copy in the string heap). |

Principles that hold for everything below:

- **The map only selects, the details live elsewhere.** A cell picks a tile, an item, a monster, an event; what a tile,
  item, monster or event *is* is set in its own tab or dialog.
- **One project model, live.** All tabs and the preview show the same in-memory project; a change anywhere (a tile's
  wall style, an item's sprite, a monster's name) is visible at once in every place that uses it.
- **References by id.** Every record has a stable id (`short_sword`) and a display name. Renaming an id updates every
  reference; deleting a record that is used shows the users and asks.
- **DBE is a BASIC 7 engine** (AGENTS.md): the editor writes data, the game logic that uses it is BASIC (the template,
  section 9). Nothing the BASIC programmer must control is hidden in ML.
- English UI and files; all files are TOML (diffable, git friendly, readable without the editor).

## 1. What a game author must be able to do

| Area | In the editor | Today |
|---|---|---|
| Map layout | grid, tiles, start, several maps, level links | `map.toml` by hand, `tools/web` map editor (DBE oriented) |
| Look of walls | tile = wall styles per face, floor, ceiling, flags; styles = line sets (`view.toml`) | TOML by hand |
| Monsters | stats, behaviour, loot, sprite import | `goblin.toml` (sprite only), stats nowhere |
| Items | weapons, armour, consumables, keys …, sprite on the floor | item numbers only (content layer) |
| Party, combat | – (BASIC, U10) | – |
| Spells | later (after E4) | – |
| Loot | loot tables (item / gold, chance, count) | – |
| NPCs, dialogs, shops | later (after E4) | – |
| Events | text, trap, teleport, level link, door lock, lever, plate, secret wall, NPC, shop, encounter, BASIC | level links only (type 128) |
| Texts | all messages in one place, with their memory cost | in `demo.bas` |
| Sound | step / turn table (SNDSET P0), event sounds | built-in table |
| Packing | one command builds the d81; budget checked before | `demo-vector/build.js` (demo specific) |

## 2. Project file (U7)

One TOML file per game (`mygame.toml`), sections in this order:

```
[game]              title, start map, settings, extra field definitions (U2), sound tables
[view]              viewport, animation, colours, wall styles (today's view.toml)
[tilesets.<id>]     tile sets (U11: a map names one; several maps may share it)
[maps.<id>]         per level: tile set, grid as text (tiles), cell entries (items, monsters, events), start
[items.<id>]  [monsters.<id>]  [loot.<id>]  [flags.<id>]  [texts.<id>]   (later: spells, npcs, dialogs, shops)
```

The grid stays text as in today's `dbemap` (legend generated by the editor), so `tools/js/core/map.js` and the DMP
compiler are reused. A converter takes `demo-vector/` over as the first project (test data, start of the template).

### 2.1 Schema (E0)

```toml
format  = "dbewgame"
version = 1

[game]
title     = "vector demo"
start_map = "main"            # map id
program   = "demo.bas"        # game.bas (U14), relative to the TOML
disk      = "vector-demo"     # disk file / disk name stem (build index appended)

[view]                         # today's view.toml as one table: [view.viewport], [view.anim], [view.color], [view.styles.N] ...

[tilesets.dungeon.wall]        # tile set "dungeon", tile "wall": the fields of dbemap [tiles.NAME] (index, walls, floor, ceiling, flags, automap_char)

[maps.main]                    # map id; order of the [maps.*] tables = order of the levels (index 0 = first)
file    = "demo.dmp"           # name on the disk
tileset = "dungeon"
start   = [2, 11]
dir     = "W"
outside = "outside"
tiles   = """ ... """          # grid text
legend  = { "#" = "wall", "m" = { tile = "corridor", item = 1 }, ... }   # as dbemap [legend]
[[maps.main.events]]           # as dbemap [[events]] (E2 replaces the raw types by the event types of section 5)

[sprites.goblin]               # sprite set: the fields of today's sprite TOML [sprite] (png path relative to the TOML)
[[sprites.goblin.image]]       # as [[image]]
```

Data kinds (`[items.*]`, `[monsters.*]`, `[loot.*]`, `[texts.*]`, `[flags.*]`, extra field definitions in `[game]`) are
added by their phases (E2–E4). Pictures stay files (`demo-vector/art/goblin.png`). The separate files `map.toml`,
`map-up.toml`, `map-down.toml`, `view.toml`, `goblin.toml` of `demo-vector/` are replaced by `demo-vector/game.toml`.

## 3. Editor layout

```
+--------------------------------------------------------------------------------------------+
| [Map] [Tiles] [Styles] [Items] [Monsters] [Loot] [Texts] [Flags] [Sound] [Game]            |
|                                                                    Problems (3)  Budget ▮▮▯ |
+------------------------------------------+-------------------------------------------------+
|  map list | grid (selection, markers)    |  3D view (JS model), walk with W S A D Q E       |
|           |                              |  automap overlay (M)                             |
|           |                              +-------------------------------------------------+
|           |                              |  Inspector: everything for the selected cells    |
+------------------------------------------+-------------------------------------------------+
```

- **Tabs** for the data kinds; each is a table (one row per record, columns = fields, extra fields at the end) with a
  form for the selected row. Lists inside a record (loot entries, shop stock, dialog choices) are small sub tables.
- **Problems** lists every error and warning (dangling reference, value out of range, budget exceeded); a
  click jumps to the place.
- **Budget** shows the memory use (section 8) at all times.
- Undo / redo over the whole project (Ctrl+Z / Ctrl+Y); save writes the changed files (Ctrl+S); unsaved changes are
  marked per tab.

## 4. Map tab

### 4.1 Selection

| Input | Effect |
|---|---|
| click | select this cell (only) |
| drag | select the rectangle |
| Ctrl + click / Ctrl + drag | add / remove the cell / rectangle (multi select) |
| Shift + click | rectangle from the last clicked cell |
| Ctrl + A, Esc | all cells, none |
| Ctrl + C / Ctrl + V | copy the selected cells (tiles and entries) / paste at the clicked cell |
| digit keys 1 … 9 | quick tile (the first nine tiles of the palette) for the selection |

### 4.2 Inspector (all options of the selected cells)

One form for the whole selection. A field whose value differs between the selected cells shows *(mixed)*; setting it
sets it for all selected cells.

| Field | Choice from |
|---|---|
| Tile | tile list (with a small preview of its faces); "edit tile …" opens it in the Tiles tab |
| Item on the floor | item list (only items with a floor sprite), or none |
| Monster | monster list, facing, behaviour (stand / patrol route / follow); patrol route drawn on the grid |
| NPC | NPC list, facing |
| Events | list of events of the cell (section 5), add / remove / order, each with its form |
| Start | "party starts here", direction |
| Automap | marker (bit 7) for the start state |

The grid shows each cell's tile colour, small icons for item / monster / NPC / event, the start arrow, link arrows and
patrol routes. The 3D view follows the selection (camera on the clicked cell, keeping the direction) unless "walk" is on.

### 4.3 Tiles and styles

- **Tiles tab**: name, wall style per face N E S W (or "same on all faces"), floor style, ceiling style, flags (solid,
  blocks sight, occluding, door, automap wall, draw content, distant), automap glyph. Preview: the tile alone in the 3D
  view from four sides.
- **Styles tab**: line sets of `view.toml` (`v` / `h` lines, opening), viewport, animation and colour settings, with the
  3D view as preview. Simple form editing of the lines (add a line, set its numbers); no free drawing.

## 5. Events

An event belongs to a cell, has a type, a **trigger** and parameters. Triggers: *enter* (step on the cell), *use* (action
key while facing the cell), *look* (the cell comes into view, at most once). Common options: *once* (removed after it
fired), *needs flag* / *needs item* (condition), *sets flag*.

| Type | Parameters | Template behaviour |
|---|---|---|
| text | text id | show the text |
| trap | damage min–max, text id, sound | damage to the party (save by stat optional) |
| teleport | map, cell, direction (or keep) | move the party, no question |
| level link | target map, cell, direction, kind (stairs / ladder up / down), question text | today's level change with question |
| door lock | needs item (key, consumed or not) or flag; text when locked | opens the door tile |
| lever | flag to toggle; cells to change (tile A ↔ tile B) | e.g. opens a gate elsewhere |
| pressure plate | as lever, trigger *enter* | |
| secret wall | tile it becomes, condition | on *use* |
| NPC talk | NPC id | dialog of the NPC |
| shop | shop id | shop screen |
| encounter | monster ids, count, chance % | fight |
| heal / fountain | amount, once / always | heal the party |
| give item | item id, count | into the inventory |
| BASIC | subroutine label | `gosub` into `game.bas` |

Compilation: the DMP keeps one event record per event (type byte, param byte, as today); the param is the index into an
event table that BASIC gets (section 9). Level links stay type 128 so the existing level change keeps working.

### 5.1 E2 design (2026-12-01)

**Project file.** `[texts.ID] text = "..."` (number = order in the file, from 0), `[flags.ID] start = false`
(number = order). Events per map as `[[maps.ID.events]]` with `at`, `kind`, `trigger` (`enter` / `use`), `once`,
`needs_flag`, `sets_flag` (flag ids or empty) and the kind's parameters by id (texts, flags, maps). The raw type-128
level link pairs of E0 are converted into `link` events with an explicit target (map, cell, direction or keep, kind
stairs / ladder up / down as `links()` derives it today). The *look* trigger and the kinds that need items, monsters,
NPCs or shops (door lock by item, give item, encounter, NPC, shop) come with their phases; door lock by flag is in E2.

| Kind (code) | Parameters (p1 … p4) |
|---|---|
| text (1) | text |
| trap (2) | damage min, max, text |
| teleport (3) | map, cell, direction (255 keep) |
| link (4) | map, cell, direction (255 keep), link kind (0 stairs down, 1 stairs up, 2 ladder down, 3 ladder up) |
| switch (5) | first change, number of changes (lever: trigger *use*; pressure plate: trigger *enter*); toggles `sets_flag` |
| secret wall (6) | first change, number of changes (trigger *use*) |
| door lock (7) | flag needed, text when locked |
| heal (8) | amount, text |
| BASIC (9) | number n (the template calls the game's hook with `bn = n`) |

**Resource file `game.res`** (built by `dbew-build.js`, `bload` into the bank 1 data area behind the sprite sets, at a
fixed address `mr` from line 16 `@mem`; not the `dbew.ini` area): a header with one entry per array (BASIC name, type
integer / string, dimensions), then the integer data (2 bytes, BASIC order) and the texts (length, bytes, 2 spare bytes
each, U16). Arrays (fixed names, documented in the template and `docs`):

| Array | Content |
|---|---|
| `tx$(n)` | texts |
| `fl%(f)` | flags (start values; the game changes them) |
| `ev%(e, k)` | events of all maps, e = global number; k: 0 kind (0 = disabled), 1 trigger (1 enter, 2 use), 2 once, 3 needs flag (−1 none), 4 sets flag (−1 none), 5 map, 6 cell, 7 … 10 p1 … p4 |
| `eo%(m)` | first global event of map m (`eo%(nm)` = number of events) |
| `ch%(c, k)` | tile changes of switches / secret walls: 0 map, 1 cell, 2 tile A, 3 tile B |
| `ma$(m)` | disk file of map m (replaces `m$()` and the `@links` DATA lines) |

The DMP keeps one event record per event, type = kind, param = local index (global = `eo%(mi)` + local), so the
*enter* events of the new position come from MOVE's P2 without a search; *use* scans the events of the map for the cell
in front. **Engine init**: the template `bload`s `game.res`, runs the fixed DIM line (sizes by `peek` from the
resource header, variant C) and calls the new lib function **21 RESFILL** (P0 = `mr`), which lives in the set-up loader
`dbew.ini` (no resident cost; called before the first VIEW) and fills the arrays by name.

**Template.** Event dispatcher after every successful step (*enter*) and on the use key (**space**, facing cell);
`once` disables the event (`ev%(e,0)=0`); messages in a message area below the view with VMP; a party HP variable for
trap / heal as an example rule (U10: the rules are BASIC); switch / secret wall apply their changes with SETCELL (and
the other maps' changes when the level is entered); door lock blocks the step while the flag is off.

## 6. Data kinds (fixed fields; extra fields U2 per kind in `game.toml`)

| Kind | Fixed fields |
|---|---|
| Item | id, name, kind (weapon, armour, consumable, key, quest, misc, …), floor sprite (import); everything else as extra fields (stats are BASIC, U10) |
| Monster | id, name, loot table, behaviour default, sprite (import, phases); stats as extra fields |
| Loot table | id, entries: item id or gold, chance %, count min–max |
| Text | id, text (screen width checked, line breaks) |
| later (after E4) | spells, NPCs, dialogs, shops |
| Flag | id, start value (on / off); used by events, dialogs, locks |
| Sound | step / turn table (SNDSET P0), event sounds (trap, door, hit) as 7-byte SID tables, test button plays the WebAudio approximation |

Extra fields: per kind a list `{ name, type = "int" | "text", default }`; they appear as columns and in the forms and are
compiled behind the fixed fields.

### 6.1 E3 design (2026-12-03)

**Project file.**

```toml
[game]
item_fields = [{ name = "damage", type = "int", default = 0 }, { name = "info", type = "text", default = "" }]

[items.rusty_key]            # number = order in the file + 1 (1 ... 63; 0 = no item in the content byte)
name   = "rusty key"         # display name (default: the id), reaches BASIC as in$(n)
kind   = "key"               # weapon, armour, consumable, key, quest, misc
sprite = "key"               # floor sprite: an existing [sprites.ID] (import only, U5); optional
damage = 0                   # extra fields by name (a missing one has its default)
```

- The **map cell** names the item by id: legend `item = "rusty_key"` (E0 – E2 had the raw number; such a legend entry is
  now an error, the demo was converted by hand). The DMP content byte gets the item number (bits 0 – 5), as before.
- Extra field names: lower case letters, digits, `_`, not `name` / `kind` / `sprite`; `int` values −32768 … 32767,
  `text` values as texts (the VMP font; at most 255 characters).
- Sprite sets: any number up to the lib's 8 (one per floor picture; items may share one). Set number = order of the
  `[sprites.*]` tables; the template's goblins use set 0 until E4.

**Events.** Two kinds of section 5 fit E3 and are built: **door lock by item** (the `lock` kind takes `item` instead of
`flag`, plus `consume = true | false`) and **give item** (kind `give`, code 10: `item`, `text`, default trigger *use*).
`ev%` p1 … p4: lock p1 flag (−1 for an item lock), p2 text when locked, p3 item number (0 = a flag lock), p4 consume;
give p1 item number, p2 text.

**Arrays** (appended to `game.res`, which stays version 1: entries are found by name, RESFILL and `dbew.ini` unchanged;
the fixed DIM line of the template grows by the five names):

| Array | Content |
|---|---|
| `in$(i)` | name of item i (i = 1 … ni; `in$(0)` = "" so that `in$(content)` works for an empty cell) |
| `it%(i, k)` | k: 0 kind code (1 weapon, 2 armour, 3 consumable, 4 key, 5 quest, 6 misc; 0 for i = 0), 1 sprite set (−1 none), 2 … the `int` extra fields in their definition order |
| `ix$(i, j)` | the `text` extra fields in their definition order (one empty column when there is none) |
| `sa%(s)` | bank 1 address of sprite set s (0: not on this disk, e.g. `--nosprites`) |
| `sf$(s)` | disk file of sprite set s (`ID.sw`) |

ni = the max index of `in$` (header entry 6), number of sprite sets − 1 = the max index of `sa%` (entry 9). The builder
packs all sprite sets one after the other behind the DMP slot and writes their addresses into `sa%`; `ms` of line 16 stays
the first one.

**Template** (BASIC; how things look and which keys are used is the game's choice, this is the first simple version):
items on the floor through ITEMSET (`DITEM i, it%(i,1)+1` at set-up, every set loaded from `sf$()` / `sa%()`); a step onto
an item shows "YOU SEE: name. (G: TAKE)" (MOVE P1 = content byte, no extra call); **G** takes the item of the own cell
(DCELL, then `DSETITEM cell,0`: automap bits kept; the change stays in the level's DMP and so in its VRAM copy like
SETCELL changes); **I** opens the inventory popup over the view (8 slots `iv%()`, weapon `ew`, armour `ea`; digit = use /
equip: weapon and armour swap with the equipped one, a consumable heals by its `heal` extra field and is gone, others "can
not be used here"); a lock by item opens when the party carries the item (that step shows the message, the next one
passes; consumed if `consume`); give puts the item into the first free slot (pack full: message, a `once` give stays).

**Editor.** Items tab (table + form: id with rename, name, kind, floor sprite, extra field values; add / delete with
users; extra field definitions add / rename / delete / type / default), the inspector's item field becomes a dropdown of
the items (grid: the item's number in yellow, red if it has no floor sprite), the 3D view draws the items with their floor
sprites (ITEMSET as the template sets it), events lock-by-item and give with item dropdowns. Problems: unknown item
(legend, events), item on the floor without a sprite, more than 63 items, unknown sprite, more than 8 sprite sets, bad
extra field values; budget: sprite sets one by one, `game.res` with the item arrays.

Proposals for the user to confirm (simplest option taken): items by id in the legend; item number = file order;
pick-up from the own cell (not the cell in front); the unlock step does not move; text extras in a separate string array
`ix$`; sprite set addresses and files as arrays `sa%` / `sf$` in `game.res`.

## 7. Preview

- The 3D view is the normative JS model of the lib (`tools/js/core/wire.js` render, sprites from `wspr.js`, automap from
  `amap.js`), drawn into a canvas in the VDC look (640 × 200 cells and attributes). It shows exactly what the C128 shows.
- Walk mode: W S A D Q E move and turn as MOVE does (solid tiles block); M shows the automap; the cell under the party is
  selected in the grid. Events are not run in the preview (that is the game's BASIC); their cells are marked.
- Sprite import (U5): pick the PNG, mark the boxes and foot points of the phases, threshold / key colour; the result is
  shown at once in all five distances in the 3D view. Conversion limits (size per distance, monochrome) are reported,
  not silently changed.

## 8. Checks and budget (always on)

| Check | Source |
|---|---|
| Bank 1 data area (dbew.am, DWG, DMP slot, sprite sets, game tables) up to `$8000` | layout as `demo-vector/build.js` prints it |
| VRAM level slots (`$9000–$9FFF`, today 5 × 788 bytes) | all levels in VRAM at the start (build 040) |
| sprite sets ≤ 8, items per map ≤ 63, objects in the object list ≤ 15, event params ≤ 255 | lib limits |
| BASIC variable memory of the pre-filled arrays and strings (variables end at `$2000`), program size | section 9 |
| dangling references, unreachable maps, missing start | project |

## 9. BASIC template and generated data

- The editor's data become **pre-filled BASIC arrays** (U12, U13) with fixed, documented names: per kind one integer
  array, first index = record id, second = field (fixed fields first, then the extra fields in their editor order),
  e.g. `is%(7,0)` = damage of item 7. The build writes the values into a resource file; **engine init** (the set-up
  loader, ML) writes them into the arrays, so no `DATA` lines and no resident code are needed. The game reads plain
  array elements. The DMPs stay as today.
- **Texts** (U15, U18): narrative and editor-defined texts live in a text resource in bank 1, not in the program; the
  loader fills string arrays with them (e.g. `in$(7)` item name, `tx$(n)` message n); the game prints them with `VMP`
  wherever its BASIC code wants (U17). No ML for game logic.
- **Template `game.bas`**: the demo-vector program grows into the template: main loop and movement (today), event
  dispatcher (section 5), inventory and equipment screen, combat, character screen, shops, dialogs, save / load
  (party, flags, the levels from the VRAM slots). The game author changes rules there; the editor never writes BASIC
  except the generated data lines (`@mem`, `@links`, tables).
- **Build**: `node tools/js/cli/dbew-build.js mygame` (generic successor of `demo-vector/build.js`): compiles the maps,
  sprites, tables and `game.bas` (Blitz! or interpreted), builds the d81 with the next build index. The editor shows the
  command and the result of the last checks.

## 10. Phases (each: editor part + template part + tests)

| Phase | Content |
|---|---|
| E0 | project format, core project model (load, save, references, undo, change events) in `tools/js/core`, converter demo-vector → project, `dbew-build.js` reproduces build 040 byte for byte |
| E1 | map tab (selection, inspector, grid), tiles tab, 3D view walkable, problems + budget panel |
| E2 | events, flags, texts; template: event dispatcher |
| E3 | items (+ floor sprites), inventory; template: pick up, inventory, equipment |
| E4 | monsters (+ sprite import), loot; template: monsters on the map, an example combat in BASIC |
| E5 … | after the MVP (E0–E4, U9): spells, NPCs, dialogs, shops, sound and styles tabs, save / load |

Tests: the core (model, references, compilation) with node tests in `tools/js/test`; the compiled DMP / tables against
the generated BASIC with the existing VICE tests (`vice_demo.js` tours); a browser smoke test as `tools/web/smoke.sh`.

### 10.1 E0 status (2026-12-01)

Built (commits 381a31a, 56ec7d5, f586c90 on `vector-demo`):

- `tools/js/core/project.js` (no DOM, no fs): `parse` / `parseWithComments` / `validate` (readable messages: unknown
  start map, tile set, outside or legend tile, duplicate tile index or disk file, bad id, unknown keys, view errors of
  `wire.js`, grid errors of `map.js` prefixed with `maps.ID`; duplicate TOML keys are TOML syntax errors) / `toToml`
  (deterministic; full-line and trailing comments are kept per data path, so a hand-written file survives a save;
  `load` written in hex). Accessors: `mapOf` (`map.js` Map, as `M.loadsToml` of the former map TOML; new
  `M.loadsObject`), `wireCfg` (as `W.parseWire`), `viewToml` (the `[view]` as a standalone view.toml text),
  `spriteInput` (input of `wspr.js` `buildSw`, which now also takes a parsed table with the view as a table), `levels`.
  Editor model `Project`: `get` / `set` / `delete` by path (array or dotted), `subscribe` (event per changed path with
  old / new value and cause), `undo` / `redo` (key order of tables restored, so level order survives), `transaction`,
  `rename(kind, id, newId)` for map / tileset / tile (`'TILESET.TILE'`) / sprite with all references, `usedBy`.
- `tools/js/cli/dbew-convert.js` (separate files -> project; identical tile tables share one tile set: the three demo
  maps share `dungeon`), `tools/js/cli/dbew-project.js` (`loadProject`, `viewTomlOf`, `mapFrom`: the fs side),
  `tools/js/cli/dbew-build.js` (generic builder; `demo-vector/build.js` is a wrapper with the same exports `build`,
  `MAPS`, `links`, `linkData`, `nextIndex`, `OUT`, `LIBDIR`; new options `--out DIR`, `--no-index`).
- `demo-vector/game.toml` (+ `demo-vector/art/goblin.png`) replaces `map.toml`, `map-up.toml`, `map-down.toml`,
  `view.toml`, `goblin.toml`; all users (wire prototypes, `sim_amap.js`, `views.js`) read it through `dbew-project.js`.
- Tests: `tools/js/test/project.test.js` (15 tests: game.toml round trip and idempotent write, the build 040 DMP / DWG / SW
  hashes, accessors, validation messages, writer, editor model, converter).

Byte identity (2026-12-01): HEAD d888d0d (old builder) against 56ec7d5 and again f586c90, 8 variants (Blitz! / interpreted,
with / without sprites, trap exit as `vice_demo.js`, `--keys`, CLI builds with index 40, `--nostyles --nocolor`), all
files compared (DMPs, `wire.dwg`, `goblin.sw`, `demo-prep.bas`, `demo.prg`, boot, the files inside the d81). All
identical, interpreted d81 images included, except: (1) Blitz! output (`demo.prg`, `blitz/c.prg`, `z.prg`, so the Blitz!
d81): the compiler is not deterministic (RND keys and padding, `blitzc.js` `rndFor`; two runs on the same input differ),
its input `demo-blitz-src.prg` is identical; (2) since f586c90 `demo-prep.bas` differs by the comment of `demo.bas`
line 650 (now names `game.toml`; the tokenized program is unchanged). `.build-index` stayed at 40.

Tests (2026-12-01, f586c90): `project.test.js`, `map*.test.js`, `spr.test.js` 86/86; `vice_demo.js --game demo-vector
--blitz --sprites --styles` 72/72 equal (385 ms per animated key), `--tour levels` Blitz! 83/83 (508 ms), interpreted
83/83; `sim_amap.js` all equal; `sim_view.js --only` `vector-styled-col-spr`, `hires-styled-floor-spr`,
`hires-styled-col-spr` ok (all 15 `views.js` configs: parsed cfg and DWG identical to before); the changed prototypes
(`floor.js`, `abyss.js`, `mock_full.mjs`, `mockups.mjs`, `grating.js`, `bench_amap.mjs`, `vmc/equalrows.mjs`,
`vmc/prebake.mjs`) run.

Deviations from 2.1 and decisions for review:

- `[maps.ID]` has an optional `name` (display name; default the id): the main map keeps `name = "demo"` of the old
  file so the map objects stay identical. The legend is written as a `[maps.ID.legend]` section (inline tables per
  entry) rather than one inline `legend = { ... }`.
- `[view.output]` and `[sprites.ID] load` are kept (ignored by the builder, which packs bank 1).
- Builder rules of the current template: the start map must be the first map (the program starts on level 0); exactly one
  sprite set when sprites are on (`@mem` has one `ms`); sprite set disk file `ID.sw`; map files must not use the fixed
  disk names (`RESERVED_FILES`).
- `--view FILE` (a view.toml or a project) still replaces the project's view, as the old `--view`.
- Open: the build index stays a file next to the project (`.build-index`); the Blitz! nondeterminism means Blitz!
  builds can only be compared by their compiler input.

### 10.2 E1 status (2026-12-01)

Built (commits 17c0c77, e8cce64 on `vector-demo`): the app `tools/dbew-editor/` (`README.md` there: how to open, keys,
panels), browser only, plain DOM, no build step; everything goes through one `Project` (`tools/js/core/project.js`),
every panel redraws on its change events, undo / redo over the whole project, Ctrl+S writes `toToml()` (comments
kept); folder access is `tools/web/js/fs.js` (imported), `?http=/&open=PATH` opens read-only over HTTP.

- Map tab (4.1, 4.2): map list (select / add / rename / delete with `usedBy`), grid (tile colours, item, link, event,
  automap marker, start and party markers), the selection of 4.1 (click, drag, Ctrl toggle, Shift rectangle, Ctrl+A,
  Esc, Ctrl+C / Ctrl+V, digit keys), inspector with *(mixed)* (tile, item 0 … 63, raw event list, start + direction,
  automap marker), map properties (name, file, tile set, outside tile, resize).
- Tiles tab (4.3): tile sets, tile table and form (rename with references, index, walls per face or all, floor,
  ceiling, flags, automap glyph), add / delete tile, preview from four sides.
- 3D view (7): `wire.js` render of the project's baked `[view]` at the party pose, drawn as the VDC page
  (`tools/js/core/wpage.js`: bitmap + attributes, frame of `demo.bas` line 120, lines doubled); walk W S A D Q E through
  `move.js`; M: automap popup of `amap.js` with the seen bits the walk reveals; re-rendered on every change.
- Problems and budget (3, 8): `validate()` messages and the builder-level checks, click jumps to the map cell / tile;
  bank 1 layout, VRAM level slots, lib limits.
- New core modules (no DOM, no fs): `gridsel.js` (selection), `mapcells.js` (cell values of a map: decode, encode with
  minimal text change, copy / paste, resize), `dbewlayout.js` (bank 1 layout, VRAM slots, `links` / `linkData`,
  builder-level checks; **factored out of `dbew-build.js`**, which now uses it and re-exports `links` / `linkData`),
  `wpage.js` (VDC page, automap overlay, CRC).

Deviations and decisions for review:

- Cell encoding (`mapcells.js`): a changed cell keeps its legend character when it still fits, else takes an existing
  character whose entry matches (tile, item, a prefix of the events), else a new one from `LEGEND_POOL` (no digits:
  integer-like keys reorder in JS objects); events the character does not carry go to `[[maps.ID.events]]`, the marker
  to `[[maps.ID.marks]]`; characters no longer used after the change leave the legend. Undo restores the text exactly.
- Walk shows the final view per key only (no intermediate animation frames); events are not run (as 7 says).
- No objects in the view yet (monsters E4, item floor sprites E3): the sprite set is built (`wspr.js`, budget) and an
  option draws set 0 on the selected cell to preview it.
- Event list with a mixed selection: the form shows the first cell's list; editing sets that list on all selected
  cells. Paste goes to the last clicked cell.
- Tile preview from two cells away (one cell away the face fills the view).
- dbew.am: read from `build/wire/dbew.am` of the opened folder (both modes) when present, else `AM_ESTIMATE`
  (`$39FC`, 2066 bytes: lib build f38ea93); the budget names the source.
- While `validate()` reports errors, the problems panel lists only those (the builder checks need valid maps).
- Not tested headless: the folder picker and saving to disk (need a user gesture); the HTTP mode is read-only.

Tests (2026-12-01, e8cce64):

- `tools/js/test/dbew-editor.test.js` (9 tests: selection, cells round trip of the three demo maps, set tile + undo,
  item / events / marker, copy / paste, resize, layout = build 041 values, builder-level problems, VDC page) and
  `project.test.js`: 24/24, ≈ 1.5 s.
- Byte identity of the refactored builder: `build()` into a temp folder (`libs: false`, no index; `.build-index` stays
  41) before (f38ea93) and after, three variants (Blitz! with sprites and trap exit; interpreted without sprites and
  styles with `keys`; interpreted default): all files identical (DMPs, `wire.dwg`, `goblin.sw`, `demo-prep.bas`,
  `demo-blitz-src.prg`, interpreted `demo.prg` and d81) except the Blitz! output (`blitz/c.prg`, `demo.prg`, d81; not
  deterministic, 10.1). VICE tours not run (inputs identical).
- `tools/dbew-editor/smoke.sh` (headless Chrome, ≈ 5 s; ≈ 8 s with screenshots): app ready, grid 20 × 16, no problems,
  budget; the CRC of the start view page (`73df17db`) equals a node render of the same pose (`wire.js` + `wpage.js`:
  the page `vice_demo.js`'s model writes for prompt 0 without sprites, frame + bitmap + attributes); `?test=edit`:
  mouse rectangle, tile set in the inspector (view changes), Ctrl+Z restores the text and the view, copy / paste and
  quick tile then undo, one walk step; sprite drawn on a selected cell; Tiles tab with four previews.
- Note: with a forwarded X display (`DISPLAY` set by ssh -X) every headless Chrome start waits ≈ 16 s for its GPU
  process; `smoke.sh` unsets `DISPLAY` (`tools/web/smoke.sh` has the same delay, unchanged).

### 10.3 E2 status (2026-12-01)

Built (commits ca73b74 lib, 7a6a470 core / builder / template / models, c552400 editor on `vector-demo`):

- **Project file** (5.1): `[texts.ID] text`, `[flags.ID] start`, typed `[[maps.ID.events]]` (`at`, `kind`, `trigger`,
  `once`, `needs_flag`, `sets_flag`, the kind's fields by id). Schema, validation, compile and `game.res` are one module,
  `tools/js/core/dbewres.js` (no DOM, no fs); `project.js` validates through it, writes the DMP records of the typed
  events (`mapData`: type = kind code, param = local index), knows `text` / `flag` in `usedBy` / `rename` (and map
  references of teleports, links and tile changes, tile names of tile changes), writes `changes` inline. Fields per kind:
  text `text`; trap `damage = [min, max]`, `text`; teleport `map`, `to = [x, y]`, `dir` (N E S W keep); link the same +
  `link` (stairs_down, stairs_up, ladder_down, ladder_up); switch `changes` (optional), `text`, needs `sets_flag`;
  secret `changes`, `text`; lock `flag`, `text`; heal `amount`, `text`; basic `number`; `changes = [{ map, at, tiles =
  [A, B] }]` (map default: the event's map).
- **Conversion**: `node tools/js/cli/dbew-convert.js --e2 GAME.toml` (`toE2`; `convert()` applies it too): the type-128
  pairs become `link` events with the explicit target of the former `links()`; the compiled link rows equal the DATA
  lines 651-658 of build 041 (test). The E0 **enemy events** (type 1 at 12,1 / 13,2 / 15,5) were never read by
  `demo.bas` (only MOVE's P2 pointed at them): they became placeholders `kind = "monster"` (`param` kept), not compiled
  (not in the DMP, not in `ev%`) until E4; behaviour unchanged.
- **game.res** (format in `dbewres.js` header): `"DR"`, version 1, 6 entries of 5 bytes (BASIC name, dimensions, max
  index 1 / 2: one byte each), then the data in BASIC order; texts and map files as length + bytes + 2 spare bytes.
  Arrays: `tx$`, `fl%`, `ev%(e, 0 … 10)`, `eo%`, `ch%(c, 0 … 3)`, `ma$` (5.1 table; p1 … p4 per kind: `dbewres.js`
  `KINDS`; switch and secret wall have the text in p3, lock p1 flag, p2 text, heal p1 amount, p2 text). Texts are
  shown in capitals (VMP font: codes 32 … 93 without `\`).
- **Builder**: `game.res` packed behind the sprite set (`mr` in line 16 `@mem`); the `@links` DATA lines are gone (an old
  program with them is refused). Layout of the demo (build 041 → now): DMP slot 788 → 816 (event records), sprite set
  `$5CAC` → `$5CC8`, **game.res `$6878`, 830 bytes**, data end `$6BB6`, 5 194 bytes free to `$8000` (was 6 052); VRAM
  level slots 3 × 816. BASIC variable memory of the arrays: 533 bytes (template arrays `sv cq% eq kc ke` ≈ 180 more; the
  six float link arrays `lm … lq` and `m$` of E1 are gone).
- **Lib**: F 21 **RESFILL** in `dbew.ini` (W1 section "RESFILL and game.res"): `dbew.ini` 1 259 → 1 758 bytes (LDR
  `$8000-$86DB`), CODE + 2 bytes (functab); resident segments unchanged otherwise; `dbe0.2.lib` byte-identical (md5
  `57dad504…`).
- **Template** (`demo-vector/demo.bas`): line 42 `bload"game.res"`, 45 the fixed DIM line, 46 RESFILL, 47 template
  arrays and `hp`; dispatcher 7100-7590 (enter events via MOVE P2 after the step's frames, SPACE = use on the cell in
  front, once / needs / sets, kinds 7310-7390), message area 7450-7480 (bitmap lines 184-199 under the position line,
  2 × 36 characters, broken at spaces), HP on the position line (9650; example rule: never below 1), door locks checked
  before MOVE (7150, list of the level's locks from 7500), tile changes by SETCELL (7550; other levels on entry, 7520),
  teleports (SETPOS, or the level change without question), links through the existing question / level change
  (6900, 7000), BASIC hook 8500 (`bn`). Rules (reserved names, no CLR / RUN after init): template header and
  `demo-vector/README.md`.
- **Demo content** (`game.toml`): a sign (use, 0,10), a dart trap (4,10), a fountain (heal, use, 5,9), a pressure plate
  (5,11, flag `plate`) and the magic barrier it opens (lock, 8,2), a secret wall (use, 9,4 → 9,4 and 10,4 corridor), a
  teleport 1,14 → 17,7 into the corridor behind the new gate at 14,7, the BASIC hook (18,8), the teleport back (18,9 →
  1,13), a once text (3,9), on the level above a lever (use, 9,5, flag `gate`) that opens / closes the gate at 14,7 of
  the main level (applied when the player comes back).
- **Editor**: inspector event forms (dropdowns, tile change rows, target cell picked in the grid), Texts and Flags tabs
  (number, width check with a message-area preview, used by, rename / delete), grid markers per kind and dashed target
  cells, problems with jumps to texts / flags / event cells, budget and limits with `game.res` (README there).

Checks (problems panel and builder): references, ranges, kind rules (validate); ≤ 255 events per map, ≤ 256 events /
texts / flags / changes in all, ≤ 8 events per cell and 8 locks per map (template), unused flags (warning), stairs links on walkable / ladder links on solid cells (warning), BASIC
array bytes > 2 500 (warning). No check of the message area: where and how texts appear is the game's BASIC
(2026-12-02); the editor only previews the text generically.

Deviations from 5.1 and decisions for review:

- Switch / secret wall carry a text (p3); a switch may have no changes (it only toggles its flag: the pressure plate).
- Door lock: blocks the step **before** MOVE (a blocked move, no sound, the lock's text); it takes no once / needs /
  sets. Locks per level are listed at level entry (≤ 8), so a step costs one short loop only on levels with locks.
- Link events need the trigger enter; on a solid cell (stairs) the blocked step finds them by a scan of the level's
  events (7100), on a walkable cell (ladder) MOVE's P2 does.
- Message area layout (2 lines directly under the position line, capitals, white) and HP on the position line ("HP nn",
  never below 1) are a first proposal (user decision open). A message stays until the next successful move.
- Monster placeholders (E0 enemies) are kept in the project and shown in the editor, not compiled.

Tests (2026-12-01, 7a6a470 / c552400):

- `cd tools/js && node --test test/project.test.js test/dbew-editor.test.js`: 30/30 (new: E2 upgrade = build 041 link
  rows, toE2, compile arrays, game.res bytes, wrap / screen codes, layout with game.res, validation messages, rename /
  usedBy of texts / flags / maps; DMP hashes of E2 recorded; DWG and sprite set still those of build 040).
- `node wire/test/vice_resfill.js` and `--blitz`: PASS (all elements, string operations and garbage collection, new
  scalars after the fill, assignment, error codes 1 / 12 / 13; game.res changed only in the spare bytes: interpreted 11
  bytes, Blitz! 2).
- `vice_demo.js --game demo-vector --blitz --sprites --styles`: default 72/72, `--tour levels` 83/83 (interpreted
  83/83), `--tour levelmap` 21/21, `--tour automap` 35/35, `--burst 3` 25/25, `--sound` 72/72, **`--tour events`
  178/178 (Blitz! and interpreted; also with `--sound`)**; the model now also compares the text rows (position line, HP,
  message area) and the font at VRAM 40960. `sim_view.js --full --no-cycles --only demo-styled-col-spr` all ok,
  `vice_wire.js --mode full --plain` all equal. `tools/dbew-editor/smoke.sh` ok.
- Time per animated key, default sprite tour (Blitz!, VICE): 421 ms (E0 baseline 385 ms, f586c90). Measured on the same
  build: without the gate at 14,7 396 ms, without gate and lock 391 ms: the template costs ≈ 6 ms per key, the lock check
  on the main level ≈ 5 ms, the grating now visible on the tour ≈ 25 ms (more faces). Levels tour 514 ms (508), events
  tour 508 ms (interpreted 887 ms).

### 10.4 E3 status (2026-12-03)

Built (commits 5beff53 core / builder / demo data, 9b4f33a template / test model, 7c12e27 editor on `vector-demo`;
design 6.1):

- **Project file**: `[items.ID]` (name, kind, sprite, extra fields), `[game] item_fields` (written inline), legend
  `item = "ID"`; `lock` with `item` + `consume`, kind `give` (code 10). Schema, validation, compile in
  `tools/js/core/dbewres.js` (`validateItems`, `itemFields`, `itemNumber`, `itemSets`, `ITEM_KINDS`); `project.js`
  turns the legend's item ids into the content byte (`mapData`), knows `item` in `usedBy` / `rename` (legend entries,
  lock / give events) and the floor sprites of the items as users of a sprite set (renaming a set updates them).
- **game.res** (still version 1, RESFILL unchanged): 11 arrays, the five new ones appended: `in$`, `it%(i, 0 kind, 1
  sprite set, 2 … int extras)`, `ix$(i, j)` (text extras), `sa%` / `sf$` (sprite set addresses / files). Demo: 1 229
  bytes (E2 830), BASIC array bytes 743 (533).
- **Builder / layout** (`dbewlayout.js`): any number of sprite sets up to 8 (the rule "exactly one" is gone), packed in
  `[sprites]` order behind the DMP slot, their addresses into `sa%`; `build()` returns `sws`. Demo layout: sprite sets
  `$5CC8` (goblin 2 992, key 190, potion 202, sword 318, gem 184 bytes), game.res `$6BF6`, data end `$70C3`, **3 901
  bytes free** to `$8000` (E2 5 194). DMPs: main changed only in the item numbers of its four item cells, up by the locked
  door, the closet and two events (hashes in `project.test.js`); DWG and goblin set unchanged.
- **Template** (`demo-vector/demo.bas`): fixed DIM lines 44 (E2) and 45 (E3); sprite sets loaded / set from `sf$` /
  `sa%` (49-50, 221-222); ITEMSET per item (224); inventory `iv%(7)` (240); "you see" on a step onto an item (2111 reads
  MOVE P1, 2140 → 9820); G / I handled behind the movement keys (2160-2170); take 9800-9855 (DCELL, DSETITEM, view
  again); inventory popup and use / equip 9700-9790; lock by item 7170-7178; give 7395-7397 (`kp`: a once give stays
  with a full pack). The E3 code lies behind line 9600 and the E3 variables are made late, because interpreted BASIC
  searches lines and variables in order (first version cost ≈ 50 ms per key interpreted, now ≈ 16).
- **Test model** (`wire/test/vice_demo.js`): items drawn from the level's content layer (seen bits and SETITEM) with all
  sprite sets of the build, "you see", G, I popup (compared), use / equip, lock by item, give; `--tour items` (114
  prompts: empty take, potion, popup, plate, trap and potion, once text, barrier, key, ladder, unlock, chest, equip
  armour, ladder, yard, sword, equip); the BASIC variable memory at the last prompt.
- **Editor**: Items tab (`js/items.js`: table with extra field columns, form, floor sprite preview, add / delete with
  users, extra field definitions with rename / retype / delete over all items), inspector item dropdown, grid item marker
  (red without a floor sprite), the 3D view draws the items as the game does (`itemSets`), lock by flag / item and give
  in the event forms, problems (unknown item, item on the floor without a sprite, > 63 items, > 8 sprite sets, bad
  fields) with jumps to the Items tab, budget per sprite set with its users and the item count; URL `cam=X,Y,DIR`.
- **Art**: `demo-vector/art/items.png` from `art/make-items.mjs` (key, potion, sword, gem).

Checks (problems panel and builder): validate: item kind, sprite, extra field names / types / defaults / values, unknown
items in legend and events, a lock with flag and item, ≤ 63 items, ≤ 32 extra fields; checks: ≤ 8 sprite sets (layout
error), an item on the floor without a floor sprite (warning, with the cell).

Deviations from 6.1 and decisions for review (proposals, user to confirm):

- Items by id in the legend (not numbers); item number = file order (deleting an item renumbers the ones behind it, the
  cells keep their item by id).
- Pick-up from the own cell (key G), not the cell in front; the unlock step does not move (the message must stay; a
  successful move clears the message area).
- Text extras in a separate string array `ix$`; sprite set addresses / files in `game.res` (`sa%` / `sf$`) instead of
  more `@mem` variables; `ms` of line 16 stays (first set).
- Template presentation (user decision open, BASIC only): popup layout and texts, keys G / I, 8 slots, no drop, no
  unequip (equipping swaps), what weapon / armour do (combat is E4); the goblins still use set 0 by convention until E4.
- Blitz! limit found: DATA for every element of all arrays in the RESFILL test program stopped the Blitz! compiler
  (`?ILLEGAL QUANTITY (int 328xx)`, its DATA area); the Blitz! variant checks `ev%` by a positional checksum.

Tests (2026-12-03):

- `cd tools/js && node --test test/project.test.js test/dbew-editor.test.js`: 34/34 (new: items arrays, lock / give
  rows, `ix$` byte order, validation messages, usedBy / rename of items and sprites, demo items, `itemSets`, layout of
  E3, item without a floor sprite, 9 sprite sets).
- `node wire/test/vice_resfill.js` and `--blitz`: PASS (game.res changed only in spare bytes: 25 / 2 bytes).
- `vice_demo.js --game demo-vector --sprites --styles`, all prompts equal to the model: default 72/72 (Blitz! and
  interpreted), `--tour levels` 83/83 (both), `--tour events` 178/178 (both; Blitz! also `--sound`), **`--tour items`
  114/114 (both)**, `--tour automap` 35/35, `--tour levelmap` 21/21, `--burst 3` 25/25, `--sound` 72/72 (Blitz!).
- Z64K (`--z64k --tour items --at 6,9,110`): the potion on the floor ahead, the inventory popup with the potion, the popup
  with sword and armour (VDC frames as expected).
- `tools/dbew-editor/smoke.sh`: ok (≈ 5 min on this machine: every headless Chrome start waits ≈ 25 s before its first HTTP request, the editor loads in < 1 s; view CRC of the start pose and of a pose with the potion ahead equal to the node model with the items scene; `?test=edit` incl. the new item steps; Items tab).
- B1 tests not run (extension and converter unchanged; the template's new keyword uses `DCELL`, `DSETITEM`, `DITEM` are
  converted and run in every Blitz! tour).

Measurements (2026-12-03, VICE, sprites + styles, time per animated key; baseline build 044 at 13bd7eb):

| Tour | Blitz! E3 | Blitz! 044 | interpreted E3 | interpreted 044 |
|---|---|---|---|---|
| default | 426 ms | 422 | 731 | 715 |
| levels | 518 | 515 | 798 | 781 |
| events | 509 | 509 | 803 | 789 |
| items | 508 | – | 811 | – |

Blitz!: +4 ms on the default tour (the potion in view on two keys, the "you see" message), +3 levels, ±0 events.
Inventory popup ≈ 780 ms (14 VMP lines on both pages), take ≈ 250 ms (view again). Memory: bank 1 data 3 901 bytes free;
BASIC variables at the end of the items tour (Blitz!): scalars 539 bytes, arrays 1 292, string heap 733, 4 604 bytes free
(interpreted 469 / 1 237 / 905, 4 557 free); program 8 739 bytes interpreted, ≈ 21 190 bytes compiled (Blitz! output varies by a few bytes between runs) (044: 6 790 /
19 810); `dbew.ini` and all lib files unchanged, `dbe0.2.lib` md5 `57dad504…`. Build 045:
`build/demo-vector/vector-demo-blitz-045.d81`.

## 11. Open questions

none at the moment.
