# A3. Tiles

As of build 045 / E3 / B1c.

A tile says what a cell looks like and how it behaves: the wall style of each of its four faces, its floor and ceiling,
its flags and its automap glyph. A map uses the tiles of one tile set (chapter [A2](a2-maps.md)). The tutorial took the
demo's tile set `dungeon` unchanged; this chapter reads it in the Tiles tab.

![The Tiles tab: the tile set dungeon, the door selected](img/ed-tiles.png)

## The Tiles tab

On the left the tile sets (here one, `dungeon`, 12 tiles, used by 2 maps). In the middle the tiles of the set as a
table, in index order: colour in the grid, name, index, wall styles N E S W, floor, ceiling, flags, automap glyph and how
often the tile is used. On the right the form of the selected tile and, below it, a preview: the tile alone in the 3D
view, seen from two cells away from the north, east, south and west.

## The fields of a tile

| Field | Meaning |
|---|---|
| **Name (id)** | the name the maps use; renaming updates every map that uses it |
| **Index** | the tile's number in the level file (the quick tiles 1 … 9 follow this order) |
| **Walls** | the wall style of each face N E S W, or one style with **same on all faces**: 0 no wall, 1 the plain outline, higher numbers the line patterns of `[view.styles.N]` (the dropdown says how many lines a style has and whether it has an opening) |
| **Floor** | 0 none (a cell without walls and without floor is an abyss), 1 floor, 2 a ladder hatch |
| **Ceiling** | 0 none (open sky), 1 ceiling, 2 a ladder hatch |
| **Flags** | see below |
| **Automap glyph** | the symbol on the automap: 0 automatic (wall or floor by the flag `automap`), or abyss, door, window, grating, stairs down / up, ladder down / up |

| Flag | Meaning |
|---|---|
| `solid` | blocks the way: a step into the cell is refused |
| `blocksight` | blocks the sight (for the game logic) |
| `occluding` | the faces hide what is behind them in the view |
| `door` | a door (for the game logic) |
| `automap` | drawn as a wall on the automap |
| `content` | a cell with faces also draws its content (the item on the floor) between its side faces and its front, as a grating or a doorway shows what is inside |
| `distant` | reverses the far-view fill rule of the textured DBE view; the tutorial does not use it |

## The tutorial's tiles

The door that the tutorial uses for the doorway to the key room (2,4) and the cellar door (4,2), as in the screenshot:
an arch on all faces (style 4: three lines and an opening, so the view continues through it), floor and ceiling, the
flags `door` and `content`, the door glyph on the automap. It has no `solid`: a door cell is walkable, and what keeps the
party out is a lock event (chapter [A6](a6-events.md)).

```toml
[tilesets.dungeon.door]
automap_char = 4
index = 6
walls = 4
floor = 1
ceiling = 1
flags = ["door", "content"]
```

The other tiles the tutorial uses:

| Tile | Walls | Floor, ceiling | Flags | Used for |
|---|---|---|---|---|
| `wall` | 1 on all faces | 0, 0 | solid blocksight occluding automap | every wall |
| `corridor` | 0 | 1, 1 | – | rooms and corridors |
| `courtyard` | 0 | 1, 0 (open sky) | – | the yard |
| `grating` | 2 (vertical bars) | 1, 1 | solid automap content | in front of the gem at 8,5: you see the gem through it |
| `stairsdown`, `stairsup` | 5, 6 (a doorway with steps) | 0, 0 | solid blocksight occluding automap | the stairs at 11,6 (main) and 0,2 (cellar) |

Stairs are solid on purpose: the step into them is refused, and the game changes the level then (chapter
[B6](b6-levels.md); ladders are the walkable kind, chapter [A6](a6-events.md) "Link").

## Add, rename, delete

**Add tile** asks for a name and makes a walkable tile with floor and ceiling and the next free index. **Delete tile**
asks and lists the maps that use it. A wall style that does not exist yet as `[view.styles.N]` draws the plain outline;
new line patterns are written by hand (chapter [A8](a8-by-hand.md); a Styles tab is planned for E4).

## Reference

- Tiles tab: [tools/dbew-editor/README.md](../../tools/dbew-editor/README.md) ("Panels")
- Tile record and flags in the level file: [docs/formats.md](../formats.md) (tile records, flag bits)
- Wall styles, ladders, abyss, stairs in `[view]`: [docs/specs/W1-wireframe.md](../specs/W1-wireframe.md)
