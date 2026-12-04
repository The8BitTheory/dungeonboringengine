# B0. The toolchain

As of build 045 / E3 / B1c.

Part B writes the BASIC program of the tutorial game. This chapter shows how a listing on the PC becomes a disk that
runs in VICE, and what the builder does to the listing on the way.

## What you need

| Tool | What for |
|---|---|
| VICE 3.10, `x128` (and `c1541`) | running the C128, writing disk images |
| Node 24 or newer | the builder and the tests (`tools/js/`) |
| cc65 (`ca65`, `ld65`) | the builder assembles the engine (`sh wire/build.sh`) when its sources changed |
| VDC-BASIC v3 (`~/git/vdc-basic`, or `VDCBASIC_DIR`) | the boot loader, the BASIC extension for the VDC, the tokeniser |
| Blitz! compiler (`BLITZC`) | only for chapter [B9](b9-compiling.md) |

## Build and boot

```
node tutorial/build.js --step 1
x128 -80col -VDC64KB -autostart build/manual/tutorial-s1.d81
```

The first command builds step 1 into `build/manual/tutorial-s1.d81`. The second starts VICE on the 80-column screen
with 64 KB of video memory (the engine needs both) and boots the disk: `BOOT` installs VDC-BASIC and runs the program
`DEMO`, which is the step. `node tutorial/build.js --all` builds every step and the collection disk
`build/manual/tutorial-NNN.d81` (NNN is the build index, it counts up with every collection build). On that disk the
steps are called `STEP1` … `STEP8`: boot it, then type `RUN"STEP5"`.

Every step ends with **X**. You are back at the BASIC prompt on the 80-column screen with VDC-BASIC and the keyword
extension still installed, so `LIST` shows the program and `RUN` starts it again.

## The edit-build-run cycle

1. Edit `tutorial/steps/NN-name.bas` (or your own listing) on the PC.
2. `node tutorial/build.js --step N` (about a second when the engine is built already).
3. Start VICE on the new disk.

Instead of the wrapper you can call the generic builder directly; that is what you do for your own game:

```
node tools/js/cli/dbew-build.js tutorial/game.toml --program tutorial/steps/03-automap.bas
```

Without `--program` it builds the program named in `[game] program` of the project. Options and the disk layout:
[tools/js/cli/dbew-build.js](../../tools/js/cli/dbew-build.js) (header comment).

To check that a step still does what the chapter says, run its test (about 2–6 s per step, chapter
[B9](b9-compiling.md) for `--blitz`):

```
node wire/test/vice_tutorial.js --step 3
```

## What the builder does with the listing

The listing is plain text: BASIC 7 with the VDC-BASIC commands and the DBE keywords, lowercase, one numbered line per
line. Lines starting with `#` are comments for the PC; they never reach the C128. Before tokenising, the builder looks at
a few markers:

| Marker | Meaning |
|---|---|
| `16 @mem` | the builder replaces the line with the addresses of the data it packed into bank 1: `16 md=…:mg=…:ms=…:mr=…:vb=…:vl=…` (the map slot, the view geometry, the first sprite set, `game.res`, the VRAM slots of the levels). The program uses these variables instead of fixed numbers, so the data can move when the game grows. |
| `@I:` | the line exists only in the interpreted program. The tutorial uses it for lines 12 and 13, which load the keyword extension `dbebasic`; a Blitz! build drops them and converts the keywords to plain BASIC instead. |
| `@S:` / `@N:` | the line exists only with sprites / only without them (`--nosprites`). The demo uses them for its goblins; the tutorial has no goblins and needs neither. |

Then it tokenises the listing from `$4001` (VDC-BASIC moves the start of BASIC there) and writes the disk: the boot loader,
VDC-BASIC, the engine files, `dbebasic`, the program, the levels, the view geometry, the sprite sets and `game.res`.

Two rules about the listing come from the tools around it:

- **Line 1 and line 2000 keep their exact text** (`1 poke 57,0:poke 58,32:clr:trap 9000`, `2000 getkey k$`), and keys
  are read only in line 2000 and in line 6950. The test builds replace exactly these `getkey`s with a key list, and the
  builder refuses a program where they would not apply.
- **Names that Blitz! or the keyword converter need are taken**: no variable `za`, `zx`, `zy`, `z0`–`z9`, `q0`–`q9`, and
  no variable name that starts with a keyword (`dmapx` is `DMAP` + `x`). Details in [B9](b9-compiling.md).

## Bank 0 and bank 1

The C128 has two 64 KB RAM banks. BASIC keeps the program text in bank 0 and its variables in bank 1. The engine uses the
rest of both banks, and its 3D view, maps and tables live in bank 1 with the BASIC variables:

| Bank | Address | Content |
|---|---|---|
| 0 | `$0C00` | parameter block of the lib calls (the keywords fill it) |
| 0 | `$0D00` | `dbe0.2.stub`: the bank switch every lib call goes through |
| 0 | `$0F90` | `dbe0.2.keys`: keyboard helper (RUN/STOP types ESC instead of breaking) |
| 0 | `$1300` | `dbew.lo`: the part of the lib that must sit in bank 0 |
| 0 | `$1C00`–`$3FFF` | VDC-BASIC v3; `dbebasic` at `$3800` in the interpreted program |
| 0 | `$4001` – | your BASIC program |
| 1 | `$0400`–`$1FFF` | BASIC variables (line 1 ends them at `$2000`) |
| 1 | `$2000` – | `dbew.x` (resident code), `dbew.am` (automap), then the data the builder packs: view geometry, map slot, sprite sets, `game.res` (the addresses go into line 16) |
| 1 | `$8000` | frame buffer of the view (holds the set-up loader `dbew.ini` until the first `DVIEW`) |
| 1 | `$9F40` | `dbew.lib`, the lib |

The VDC has its own 64 KB of video memory (VRAM). The tutorial keeps two bitmap pages there (0 and 16384), their colour
attributes (32768 and 34816), a small font (40960), save areas for the popups and one slot per level.

You will not poke any of these addresses yourself: `BANK 1` with `PEEK` reads the game data, the keywords call the lib.
Memory plan of the engine: [docs/specs/W1-wireframe.md](../specs/W1-wireframe.md).
