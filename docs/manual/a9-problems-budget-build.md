# A9. Problems, budget, build

As of build 045 / E3 / B1c.

At the bottom of every tab the editor shows what is wrong with the project and how much memory it takes. When both are
fine, the game is built on the command line and runs in VICE.

## Problems

![Problems of a broken copy of the tutorial: three warnings](img/ed-problems.png)

The problems list holds every error and warning; the badge in the top bar counts them ("No problems" when there are
none) and scrolls to the list. A click on a problem with a place jumps there: the map cell, the event's cell, the tile,
the text, the flag or the item.

The editor checks in two rounds:

1. **Errors of the project file**: a name that points nowhere (an event naming an unknown text, flag, map or item; a
   legend naming an unknown tile), a value out of range, a target cell outside its map, a missing field. While there are
   such errors, only they are listed.
2. **Builder checks**, the same the builder makes (one implementation, `tools/js/core/dbewlayout.js`): the start map
   must be the first map; at most 8 sprite sets; more than 8 events on a cell or 8 locks on a level; an item on the floor
   without a floor sprite; a link on the wrong kind of cell; a flag no event uses; the memory limits of the next section.

The screenshot shows a copy of the tutorial with three mistakes made on purpose (`docs/manual/tools/shots.sh` makes it
in a temporary folder):

| Warning | Cause | Fix |
|---|---|---|
| `maps.cellar: item leather_armour lies on the floor at 2,2 but has no floor sprite (invisible)` | the armour was put on a floor cell of the cellar | give the item a floor sprite (Items tab) or take it off the floor |
| `flags.spare: not used by any event` | a flag `spare` was added and never used | use it in an event or delete it (Flags tab) |
| `maps.main: ladder_down link at 11,6 on a solid cell (stairs: solid, the step is blocked; ladders: walkable)` | the link of the stairs says "ladder down" | set its link kind to "stairs down" (chapter [A6](a6-events.md)) |

Warnings do not stop the build; errors do (the builder refuses a project with errors).

## Budget

The budget shows the memory of the game as the builder will pack it. The engine keeps all data of the game in bank 1
from `$2000` to the frame buffer at `$8000`; the bar shows how much of it is used. For the tutorial (screenshot of
chapter [A8](a8-by-hand.md)):

| Part | Bytes | What |
|---|---|---|
| `dbew.x` | 6652 | the resident engine code |
| `dbew.am` | 2064 | the automap module (read from `build/wire/dbew.am` when the opened folder has it, else an estimate) |
| DWG | 6028 | the view geometry and the wall styles (chapter [A8](a8-by-hand.md)) |
| DMP slot | 400 | room for one level; the largest level (`main`, 12 × 10) sets its size |
| sprite sets 0–3 | 190 … 318 each | `key`, `potion`, `sword`, `gem` |
| `game.res` | 1034 | 10 texts, 2 flags, 14 events, 2 tile changes, 5 items, 4 sprite sets; the arrays take 571 bytes of BASIC variables (a warning above 2500) |
| free | 7504 | up to `$8000` |

Below: the **VRAM level slots** (`$9000`–`$9FFF`; the tutorial's program keeps every level in video memory for a fast
level change, chapter [B6](b6-levels.md)): 2 × 400 bytes, 3296 free. And the **lib limits**: sprite sets, items, cells
with an item, events, texts, flags, tile changes, each with its maximum; a row over its limit turns red.

A bigger level makes the DMP slot bigger, every text and event adds to `game.res`, every sprite set takes its bytes.
When "free" falls below zero it is an error and the build fails; watch it while the game grows.

## Building the disk

Building stays a command line step. For the tutorial, Part B builds each step with its wrapper (chapter
[B0](b0-toolchain.md)):

```
node tutorial/build.js --step 8
```

For your own game, the generic builder takes the project file and builds the program named in `[game] program`:

```
node tools/js/cli/dbew-build.js mygame/game.toml
node tools/js/cli/dbew-build.js mygame/game.toml --blitz
```

The disk goes to `build/mygame/` and is called after `[game] disk` with the build index: `mygame-001.d81`, the next build
`mygame-002.d81` (the counter is `mygame/.build-index`; `--no-index` builds without counting). `--blitz` compiles the
program with Blitz! (chapter [B9](b9-compiling.md)). The builder prints the bank 1 layout it packed; it is the budget of
the editor.

## Running it

In VICE, on the 80-column screen with 64 KB of video memory:

```
x128 -80col -VDC64KB -autostart build/mygame/mygame-001.d81
```

The disk boots by itself. Z64K, an emulator with a more accurate VDC, runs the same disk; the repository uses it for its
visual checks (`wire/test/vice_demo.js --z64k`), so a picture that matters can be checked there too. Playing needs only
VICE.

## Reference

- Problems and budget panels: [tools/dbew-editor/README.md](../../tools/dbew-editor/README.md) ("Panels: Problems", "Budget")
- Checks and budget: [docs/specs/E1-dbew-editor.md](../specs/E1-dbew-editor.md) section 8
- The builder's options and disk layout: the header of [tools/js/cli/dbew-build.js](../../tools/js/cli/dbew-build.js)
- The bank 1 memory plan: [docs/specs/W1-wireframe.md](../specs/W1-wireframe.md) section 8
- Which tests to run after a change: [docs/testing.md](../testing.md)
