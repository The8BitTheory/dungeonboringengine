# A2. Maps

As of build 045 / E3 / B1c.

A map is one level of the game: a grid of cells, each with a tile (chapter [A3](a3-tiles.md)), optionally an item on the
floor (chapter [A7](a7-items.md)), events (chapter [A6](a6-events.md)) and the automap marker. This chapter draws the two
levels of the tutorial: the main level (12 × 10) and the cellar (8 × 5).

## The map list

The map list at the top left of the Map tab shows every map with its disk file; the first map is marked **level 0**, the
start map **start**. A click shows a map in the grid.

- **Add** asks for an id and makes a 10 × 8 map with the tile set of the shown map: a border of its first solid tile, the
  inside of its first walkable tile, the disk file `ID.dmp`, the start at 1,1 facing north.
- **Rename** changes the id and everything that names it (`start_map` of `[game]`, the events that lead to the map).
- **Delete** asks and lists what still uses the map (events of other maps that lead there).

The order of the maps is the order of the levels in the game: level 0 is the first `[maps.*]` table of the file, and it
must be the start map (the program starts on level 0; a problem says so otherwise). The tutorial's main level comes
first, the cellar second.

## Selecting cells

![The start room selected: 20 cells, the inspector shows one form for all of them](img/ed-selection.png)

| Input | Selects |
|---|---|
| click, drag | a cell, a rectangle |
| Ctrl+click, Ctrl+drag | adds or removes a cell, a rectangle (a drag that starts on a selected cell removes) |
| Shift+click | the rectangle from the last clicked cell |
| Ctrl+A, Esc | all cells, none |

The screenshot shows the start room of the main level selected (from 1,5 to 5,8). The inspector on the right has one
form for the whole selection: a field whose value differs between the cells shows *(mixed)* (here the item on the floor:
the potion lies at 2,7, the other cells are empty), and setting a field sets it for every selected cell. The line under
the grid counts the selected cells; for a single cell it names its tile, item and events.

## Drawing with tiles

Two ways set the tile of the selection:

- **the quick tiles 1 … 9**: the first nine tiles of the map's tile set, in index order. In the tutorial's tile set
  `dungeon` they are 1 wall, 2 corridor, 3 courtyard, 4 abyss, 5 window, 6 grating, 7 door, 8 outside, 9 stairsdown (the
  numbers in front of the names in the **Tile** dropdown);
- **the Tile dropdown** of the inspector, for any tile (in the tutorial `stairsup`, the tenth tile, is set this way).

The main level of the tutorial, drawn this way after a resize to 12 × 10:

1. **Ctrl+A**, **1**: everything wall.
2. Drag the start room from 1,5 to 5,8, **2** (corridor); drag the corridor from 1,6 to 10,6, **2**; the key room: 1,1 to
   2,2 and the passage 2,3, **2**.
3. The yard from 4,1 to 10,3, **3** (courtyard).
4. The doorway to the key room 2,4, **7** (door); the grating in front of the gem 8,5, **6**; the stairs 11,6, **9**.

The wall at 3,2 between the key room and the yard stays a wall: the secret wall event of chapter [A6](a6-events.md)
changes it. The result is the `tiles` text of `[maps.main]` (the editor writes it with a legend of one character per
tile, or per tile and item):

```toml
tiles = '''
############
#k.#,,,,,,,#
#..#,,h,,,,#
##.#,,,,,,,#
##B#########
#.....##G###
#..........>
#.p...######
#.....######
############
'''
```

The cellar: **Add**, id `cellar` (the file becomes `cellar.dmp`), resize it to 8 × 5 (below), then the room 1,1 to 3,3
and the passage 4,2 to 6,2 corridor (**2**), the door 4,2 (**7**) and the stairs up 0,2 (`stairsup` in the dropdown).

## Copy and paste

**Ctrl+C** copies the selected cells with everything on them (tile, item, events, automap marker). Click the target cell
and press **Ctrl+V**: the copy is pasted with its top left corner there (cells of the copied rectangle that were not
selected leave the target alone; the map edge cuts it off). Copied events keep their settings; a teleport still leads to
the cell it led to before.

## The properties of the map

Below the inspector: **Name** (free text), **Disk file** (the name on the disk, at most 16 characters), **Tile set**,
**Outside tile** and **Size**.

- **Outside tile**: the tile that the view shows for cells beyond the edge of the map. The tutorial uses `wall`, so the
  edge looks like a wall from inside.
- **Size**: width × height and **Resize**. Making a map smaller cuts it at the right and the bottom (with the events and
  items there); making it larger fills the new cells with the tile chosen after **fill**.

## Start and automap marker

Select one cell: **Start** ("party starts here") puts the start of the level there, the dropdown beside it sets the
direction. The grid shows the start as a green arrow. The tutorial starts at 3,7 facing north on the main level and at
1,2 facing east in the cellar:

```toml
[maps.main]
start = [3, 7]
dir = "N"
```

(Part B uses this: chapter [B1](b1-first-view.md) draws the first view from the start.) The level entry through the
stairs does not use the start of the cellar: a link event names its own target cell (chapter [A6](a6-events.md)).

**Automap marker**: a mark on the automap from the start of the game (bit 7 of the cell's content byte; the automap
draws a marker glyph over the cell). The grid shows it as a small cross. The tutorial uses none.

## Reference

- Keys and panels: [tools/dbew-editor/README.md](../../tools/dbew-editor/README.md) ("Keys", "Panels: Map tab", "Inspector")
- The map record (`file`, `tileset`, `start`, `dir`, `outside`, `tiles`, `legend`): [docs/specs/E1-dbew-editor.md](../specs/E1-dbew-editor.md) section 2.1
- The content byte and the DMP: [docs/formats.md](../formats.md)
