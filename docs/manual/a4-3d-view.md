# A4. The 3D view

As of build 045 / E3 / B1c.

The 3D view at the top right of the Map tab shows the map as the game will show it, and every change of the project shows
up there at once. You can walk through the level with W S A D Q E (the keys the tutorial's program uses too; a game
chooses its own keys in BASIC).

![Walking: the party at 5,6 looking east down the corridor](img/ed-walk.png)

## The view is the engine's model

The picture is not an imitation: it is drawn by the normative JavaScript model of the lib (`tools/js/core/wire.js`),
the same code the engine's assembly is tested against byte for byte, with the project's `[view]` baked as the builder
bakes it. It is shown as the VDC page of the game (bitmap and attributes, lines doubled) inside the frame that the
tutorial's program draws around the view (its choice, chapter [B1](b1-first-view.md)). The line below the view says
the map, the cell and direction, how many faces and sprites were drawn, and the checksum of the page (the editor's smoke
test compares it with the model).

What it shows:

- the walls with their styles, floors, ceilings, ladders, abyss and stairs of the tiles (chapter [A3](a3-tiles.md));
- the items on the floor with their floor sprites (chapter [A7](a7-items.md)), as the game draws them;
- with **sprite on the selected cell**: the first sprite set on the selected cell, to try a picture where monsters will
  stand (monsters come with E4).

## Moving the party

The party is the cyan frame with an arrow in the grid. Two ways move it:

- **walk off** (default): a click in the grid puts the party on that cell, the direction stays. This is how the event
  screenshots of chapter [A6](a6-events.md) look at their cells.
- **walk on** (the checkbox **walk (W S A D Q E)**): the keys move as the game's `DMOVE` does: **W** forward, **S** back,
  **A** and **D** step left and right, **Q** and **E** turn left and right. Solid tiles block the step, as `DMOVE` blocks
  it in the game.

In the screenshot the party stands at 5,6 in the corridor of the main level, facing east (with walk off: `cam=5,6,1` in the
URL of a quick look does the same, chapter [A1](a1-getting-started.md)).

## The automap

![The automap over the view, right after opening the project](img/ed-automap.png)

**M** (or the checkbox **automap (M)**) draws the automap of the engine (`DAMDRAW`) over the view, at the place where the
tutorial's program shows it as a popup (its choice, chapter [B3](b3-automap.md)). It shows only the cells the party has
seen: right after opening, the cells seen from the start (3,7 facing north; the arrow), as in the screenshot. Walking
marks more cells, the way the tutorial's program marks them after every view. **all cells** shows the whole map. The
glyphs are the automap glyphs of the tiles (chapter [A3](a3-tiles.md)): here the walls of the room's north side and the
doorway at 2,4.

## Events do not run

The editor's view knows the tiles and the items, not the game rules. Walking over the dart trap at 7,6 does nothing,
the barrier at 2,4 (a door tile with a lock event) lets the party through, the teleport in the yard does not teleport,
and the stairs only block. What events do is the program's work (Part B); the editor shows where they are (the letters
in the grid) and what they hold (chapter [A6](a6-events.md)). To see a secret wall open or a lever change a grating,
build the game and play it (chapter [A9](a9-problems-budget-build.md)).

## Reference

- 3D view, walk, automap: [tools/dbew-editor/README.md](../../tools/dbew-editor/README.md) ("Panels: 3D view")
- The model and the view settings: [docs/specs/W1-wireframe.md](../specs/W1-wireframe.md)
- The keywords `DMOVE`, `DVIEW`, `DAMDRAW`: [docs/dbebasic.md](../dbebasic.md)
