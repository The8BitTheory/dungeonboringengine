# B9. Compiling with Blitz!

As of build 045 / E3 / B1c.

Interpreted BASIC is good for writing and trying out: `LIST`, change a line, `RUN`. A game is compiled with Blitz! before
it is handed out. The compiled program runs the same lines faster; the engine's share of every frame stays the same.

```
node tutorial/build.js --step 8 --blitz
x128 -80col -VDC64KB -autostart build/manual/tutorial-s8-blitz.d81
node wire/test/vice_tutorial.js --step 8 --blitz
```

The first command builds `build/manual/tutorial-s8-blitz.d81`; the test plays the same tour as for the interpreted step
(all 81 prompts, about 5 s in VICE). Your own game: `node tools/js/cli/dbew-build.js GAME.toml --blitz`. The compiler is
found through `BLITZC` (default `~/git/blitz-compiler/blitz128/blitzc/js/cli.js`).

## What the builder does

Blitz! knows only BASIC 7, not the DBE keywords. With `--blitz` the builder

1. drops the `@I:` lines (12–13: the compiled program does not load the extension `dbebasic`),
2. converts every keyword into plain BASIC: the parameters are `POKE`d into the parameter block, the lib is called with
   `SYS 3331,f,x,y`, and the results come back through `RREG` into the variables `za`, `zx`, `zy` (`DERR(0)`, `DRX(0)`,
   `DRY(0)`); the converter writes only the `RREG` results the program may read,
3. prepares the listing for Blitz! (VDC-BASIC's `blitzprep.py`) and compiles it.

The intermediate files stay in `build/manual/s8-blitz/`: `demo-prep.bas` (markers resolved), `demo-dbe.bas` (keywords
converted), `demo-blitz.bas`. The table of conversions and the analysis of the `RREG` results:
[docs/dbebasic.md](../dbebasic.md), section "Compiling with Blitz!".

## Rules for a listing that is compiled

The tutorial's listings follow them from step 1 on, so every step compiles (step 8 is tested compiled):

- **Reserved names.** No variable `za`, `zx`, `zy`, `z0`–`z9` (the converter's), no `q0`–`q9` (Blitz!'s), and no
  variable name that starts with a keyword: `dmap`, `drx`, `dpar`, `dobj` … are keywords also inside a longer name.
  (`dr`, `dx()`, `dy()` and `ds` are fine.)
- **Keep a result before the next call.** `mx=drx(0)` right after `DMOVE`; the next keyword overwrites the results, in
  the interpreter as well as compiled.
- **`DCELL` not in a THEN / ELSE part**, not in a `DO` or `DEF` statement, and not behind `DERR`, `DRX`, `DRY`, `DPAR`
  in the same statement: the converter calls it in front of its statement (line 9800 reads the cell first, then tests).
- **Lines stay short.** A converted keyword line is much longer than the original (about 30 bytes per 16-bit parameter);
  a line over 250 bytes after conversion is refused with its number: split it.
- **Lines in ascending order.** Blitz! sorts the lines, the interpreter does not.
- **Keys only in lines 2000 and 6950** (chapter [B0](b0-toolchain.md)): the test builds replace exactly these `getkey`s.

A line the converter cannot handle stops the build with the line number and the reason.

## Timing

Measured on the demo game (same template, build 045, VICE, with sprites and styles; `demo-vector/README.md` "State"):
an animated key takes 426 ms compiled against 731 ms interpreted on the default tour, 508 against 811 ms on the items
tour. Most of the rest is the view: the engine draws two or three frames per move at about 120 000 cycles each (more
with a pit or a grating in view, [docs/specs/W1-wireframe.md](../specs/W1-wireframe.md)). The tutorial's own steps are
not timed; `wire/test/vice_demo.js` prints the time per key for the demo.
