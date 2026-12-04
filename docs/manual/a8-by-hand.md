# A8. By hand: the view and the sprite sets

As of build 045 / E3 / B1c.

Two parts of the project have no forms in the editor yet: the view settings `[view]` and the sprite sets
`[sprites.*]`. You write them in the TOML file with a text editor. The editor reads them, uses them everywhere (3D view,
tile previews, item pictures, budget, problems) and keeps them, comments included, when it saves the file. A Styles tab
for the wall styles and a sprite import come with E4 (chapter [C1](c1-whats-next.md)).

## Editing the file by hand

1. Save in the editor (**Ctrl+S**) so that it has no unsaved changes.
2. Edit the TOML in your text editor and save it.
3. Reload the editor page (and **Reopen …** the folder): the editor reads the file when it opens a project; it does not
   watch the file.

The other way round, the editor writes the whole file when it saves: a hand edit made while the editor had unsaved
changes is overwritten by the next Ctrl+S. Comments survive the editor's saves, so explain your settings there; the
tutorial's file has one comment per setting it took over from the demo.

## The view: `[view]`

`[view]` describes the 3D view: its size and place on the screen, the camera, the animation, the colours and the line
patterns of the wall styles. The tutorial copied it unchanged from `demo-vector/game.toml`:

| Table | Holds |
|---|---|
| `[view.viewport]` | mode (`double`: 2 native pixels per logical pixel), width in native pixels (288), height in lines (144), `origin` (byte offset of the top left corner in the bitmap: line 16, byte 2), stride, field of view (65°), wall height, depth (4 cells), `camera_back`, `thick_edges`, `tile_seams` |
| `[view.anim]` | intermediate frames per turn and per step, `adapt_sprites` |
| `[view.output]` | the name of the geometry file on the disk (`wire` → `wire.dwg`); `dir` and `load` are not used by the builder (it writes to `build/<project folder>` and packs the bank 1 data itself) |
| `[view.color]` | the depth colours (`ramp`: VDC colours by distance) |
| `[view.styles.N]` | the line pattern of wall style N: `["v", u, v0, v1]` a vertical line at u, `["h", v, u0, u1]` a horizontal one, `["d", …]` a slanted one, each optionally with a shade; `opening` = the part the view continues through (window, arch) |
| `[view.ladder]`, `[view.floor]`, `[view.abyss]` | ladders (hatch and rungs), the floor dots, the rim of a pit |

The window of the tile set (wall style 3) as an example of a style: a frame without a cross, with an opening inside it.

```toml
[view.styles.3]
lines = [["v", 0.2, 0.3, 0.85], ["v", 0.8, 0.3, 0.85], ["h", 0.3, 0.2, 0.8], ["h", 0.85, 0.2, 0.8]]  # frame, no cross
opening = [0.2, 0.8, 0.3, 0.85]  # W4: only through the opening (inside the frame) the view continues
```

u runs across the face from 0 to 1, v from the floor (0) to the top of the wall (1). A new style is a new
`[view.styles.N]` table; then choose N as a wall style in the Tiles tab (chapter [A3](a3-tiles.md)), whose dropdown
lists it with its number of lines, and the tile preview and the 3D view show it at once.

Keep in mind that the size and place of the view belong to the program too: the tutorial's program draws its frame,
the position line and the message area around a view of exactly this size (its choice, chapter [B1](b1-first-view.md)).
Change `width_px`, `height` or `origin` and the frame of your program must follow. The memory the view needs (the
geometry, DWG) is shown in the budget (chapter [A9](a9-problems-budget-build.md)).

## The sprite sets: `[sprites.*]`

A sprite set is one picture, pre-scaled for every distance the view needs, made from a PNG at build time. The tutorial
has four, the item pictures of the demo (`demo-vector/art/items.png`, four pictures of 32 × 32 pixels side by side):

```toml
[sprites.sword]
png = "../demo-vector/art/items.png"
key = "5555FF"
height = 0.32
phases = 1
scales = [1.45, 2.45, 3.45, 4.45]

[[sprites.sword.image]]
box = [72, 0, 17, 32]
foot = [8, 31]
phase = 0
```

| Key | Meaning |
|---|---|
| `png` | the picture, relative to the project file |
| `key` | the colour (RRGGBB) that is transparent; the other pixels become white or black by their brightness (`threshold`, default 96) |
| `height` | the height of the image box in the world, in cells (the sword is 0.32 of a wall high) |
| `phases` | animation phases (1 for an item) |
| `scales` | the distances (in cells) for which a scaled copy is made, nearest first |
| `[[sprites.ID.image]]` | one image: `box` = x, y, width, height in the PNG, `foot` = the point (inside the box) that stands on the floor, `phase` |

The number of a sprite set is its place among the `[sprites.*]` tables, from 0: `key` is set 0, `potion` 1, `sword` 2,
`gem` 3. At most 8 sets fit, items and monsters together. An item uses a set as its floor sprite (Items tab, chapter
[A7](a7-items.md)).

## Checking a sprite set

![A sprite set checked in the editor: the sword's preview in the Items tab, the sets in the budget](img/ed-sprite-check.png)

After adding or changing a set and reloading the editor:

- **Items tab**: choose the set as the floor sprite of an item; the preview next to the dropdown shows its nearest image
  (the screenshot: the short sword with the set `sword`, set 2).
- **3D view**: put the item on a cell and look at it from a few distances (chapter [A7](a7-items.md)); **sprite on the
  selected cell** draws set 0 on any selected cell.
- **Budget**: one row per set with its address, size and users ("sword.sw: item short_sword"). Set 0 also names
  "goblins (template)": the demo's template places its goblins with set 0; the tutorial's program has no goblins.
- **Problems**: a set that does not build (missing PNG, bad box) or more than 8 sets is reported there.

## Reference

- `[view]`: [docs/specs/W1-wireframe.md](../specs/W1-wireframe.md) section 3 (viewport), "W2" (wall styles), "W4" (openings), "W5" (depth colours), "Ladders", "Abyss"
- Sprite sets: [docs/specs/W1-wireframe.md](../specs/W1-wireframe.md) "W3", the header of [tools/js/core/wspr.js](../../tools/js/core/wspr.js)
- The project file: [docs/specs/E1-dbew-editor.md](../specs/E1-dbew-editor.md) section 2.1
