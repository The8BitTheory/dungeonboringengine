# Array loader prototype: pre-filled BASIC arrays from a resource (E1 U12, U13, U15)

As of 2026-12-01, base commit `e5cfc1e` (branch `vector-demo`). Prototype for spec `docs/specs/E1-dbew-editor.md`,
open question 11.1 (who creates the arrays) and 11.2 (string arrays whose descriptors point into the resource).
Code: `wire/proto/arrays/` (`loader.s`, `cp.s`, `run.js`). All measurements: VICE 3.10 x128, VDC-BASIC v3
(`vdcbasic3.bin`), Blitz! JS compiler V261123 with `--runtime improved --fastmath auto` (image 2 at `$4001`, as
`demo-vector/build.js`).

## How to run

```
node wire/proto/arrays/run.js --variant create        # interpreted BASIC 7 (also: --variant romdim, --variant dim)
node wire/proto/arrays/run.js --blitz --variant create  # Blitz! (also: --variant dim)
node wire/proto/arrays/run.js --blitz --variant romdim --force   # shows why romdim fails in Blitz! (exit 219)
```

Each run builds the loader, the resource and the test program, boots a d81 (VDC-BASIC boot, then the program `t`) in
VICE and prints the dumps of 9 or 10 checkpoints; about 2 to 5 s per run. Event driven: a breakpoint on the checkpoint
routine (`SYS 4864,n`, bank 0 `$1300`), where the monitor dumps the BASIC pointers, the array area (bank 1) and the
resource; the end is the debug cartridge (`$D7FF` = error code, 0 = all checks passed). Monitor port from `--port` /
`DBE_VICE_PORT` (runs used 6640–6643). Results are in `build/proto-arrays/<mode>-<variant>/result.txt`.

## Test data and program

- Resource at bank 1 `$6000` (384 bytes): `"AR"`, number of arrays, a dims table (max indices, read by BASIC in variant
  "dim"), then per array a Blitz! slot word and the complete BASIC 7 array image, then the texts. Every text is followed
  by **2 spare bytes** (`$EE` in the test, see question 2).
- `is%(11,3)` (2-D integer, values including -32768, -1, 0, 1, 32767) and `in$(11)` (12 names, one empty, one of 90
  characters). The string descriptors in the image point directly at the texts in the resource.
- Program (`run.js` `program()`, same source for both modes): loader call, value check of all elements (DATA), new
  scalars after the arrays exist, a later `DIM zz%(20)` and `DIM rf%(11,3)` filled with the same values (reference
  layout), string operations (`+`, `LEFT$`, `MID$`, `LEN`, assignment to another variable, PRINT of all elements), 400
  rounds of string building + `FRE(1)`, `in$(3)="changed"`, `in$(6)=in$(4)`, more garbage, VMP, `CLR` and loader
  again, a second loader call without `CLR`; interpreted only: a smaller `DIM in$(2)` in front of a string array with
  heap strings, then the loader (shape change, see below) and garbage collection.

## Results

| Mode / variant | Result | Notes |
|---|---|---|
| interpreted / create | PASS (exit 0, 10 checkpoints) | loader appends the images |
| interpreted / romdim | PASS | ML runs `NAME(d1,d2)` texts through the ROM DIM routine, loader fills |
| interpreted / dim | PASS | BASIC line reads the dims with PEEK and DIMs, loader fills |
| Blitz! / create | PASS (9 checkpoints) | loader replaces Blitz!'s automatic arrays and takes over their z*% slots |
| Blitz! / dim | PASS | compiled DIM, loader fills |
| Blitz! / romdim | **FAIL by design**: exit 219 = error 19 REDIM'D ARRAY | Blitz! has already dimensioned every array (see Q3) |

### Q1: interpreted BASIC 7, arrays appended at STREND

BASIC 7 pointers (bank 1): VARTAB `$2F/$30`, ARYTAB `$31/$32`, STREND `$33/$34`, FRETOP `$35/$36`, FRESPC `$37/$38`,
MEMSIZ `$39/$3A`. (The Blitz! runtime listing calls `$31` "strend", `$33` "fretop" and `$35` "frespc": its labels are
shifted by one, the addresses are the same.)

- Layout (verified: the loader's `is%` image is byte-identical to the BASIC-dimensioned `rf%(11,3)` except the name, in
  both modes): name 2 bytes (integer: both bit 7, string: second bit 7), size word (lo, hi, whole array), number of
  dimensions, element counts **hi, lo, last dimension first**, then the elements with the **first index fastest**;
  integer elements hi, lo; string elements length, address lo, hi. Header of `is%(11,3)`: `c9 d3 69 00 02 00 04 00 0c`.
- Creating at STREND: append the image, STREND += size (check against FRETOP). Later code reads them.
- New scalars after the arrays: BASIC moves the whole array area up by 7 per variable (checkpoint 1 → 2: ARYTAB
  `$041C` → `$0470`); the arrays survive (all values checked after each step).
- A later DIM appends behind the loader's arrays (`zz%`, `rf%` at checkpoint 3); also fine.
- **CLR deletes them** (checkpoint 8: arrays gone, STREND = ARYTAB before the reload). Running the loader after the CLR
  works again. So the loader must run after the program's own `CLR` (line 1 of the demo) and the program must not
  `CLR` later.
- Second loader call without CLR: the arrays exist, it only overwrites their elements (`Y` = 0 created).
- Shape change (interpreted test, line 103): an existing `in$(2)` in front of `zs$(3)` with heap strings: the loader
  marks the heap strings of the old `in$` as garbage, moves `zs$` down, corrects the back-links of its heap strings by
  the distance, then appends the new `in$`; after 200 more string operations and `FRE(1)` `zs$()` is intact.

### Q2: string elements pointing into the resource (bank 1 `$6000`, outside the string heap)

Reading, PRINT, `+`, `LEFT$`, `MID$`, `LEN`, comparison, `FRE(1)` / garbage collection: all correct in both modes.
`t$=in$(2)` and `in$(6)=in$(4)` **copy** the text into the heap (descriptor of `in$(6)` → `$1F17`), so no second
descriptor ever points into the resource. Assigning a new value (`in$(3)="changed"`) works in both modes. The garbage
collectors of BASIC 7 and Blitz! walk the heap from MEMSIZ down via the back-links and never touch the resource.

Two writes into the resource happen, both **only in the 2 bytes behind a text**:

| Who | When | What is written at text + length | Evidence |
|---|---|---|---|
| BASIC 7 (ROM) | the array area moves (a new scalar) | the back-link word of **every** non-empty string element is increased by the distance, without checking that the string is in the heap | checkpoint 1: `$60A6` (behind "fist") `EE`→`FC` = `$EEEE + $0E` after 2 new variables; checkpoint 2: `$EF50` |
| Blitz! runtime | an element is overwritten (`str_store_done`) | the old string is marked as garbage (length, `$FF`), without a heap check | checkpoint 5: `$60D6` = `11 FF` behind "potion of healing" (17 characters) |

BASIC 7 itself checks the old string on assignment (`$54F6`: only `FRETOP <= address < MEMSIZ` counts as heap) and
writes nothing there (checkpoint 5 interpreted: `$60D6` unchanged by the assignment). **Consequence: every text in the
resource needs 2 spare bytes behind it** (cost: 2 bytes per text); without them the next text's first two characters
would be overwritten. The resource must lie outside `FRETOP .. MEMSIZ` (here MEMSIZ = `$2000`, line 1 of the demo; any
address above it is fine) and must never be overwritten while the arrays are in use (not in the set-up loader area at
`$8000`, which the first VIEW clears).

### Q3: Blitz!

Findings (dumps of checkpoint 0, before the loader):

- Blitz! keeps the arrays in the BASIC 7 format between ARYTAB and STREND in bank 1. The first array is the pointer table
  `z*%`: header `da aa 0f 00 01 00 04` (integer, 1 dimension, one element per array of the program), then per array a
  word (lo, hi) = **offset of the array from ARYTAB**; the compiled code addresses arrays only through these slots (byte
  offset 7, 9, 11 … in the bytecode, `var_long_ref`), offset 0 = BAD SUBSCRIPT. Offsets relative to ARYTAB stay valid
  when the area moves.
- **Blitz! dimensions every array that has no DIM in the source at the start, 11 elements per dimension** (also
  2-D: `is%` = 251 bytes = 9 + 2 × 121; `in$` = 40 bytes). So an array used without DIM is not a BAD SUBSCRIPT error
  (that error only appears in programs without any scalar variable, `OVERLAY.md`), it is a fixed 11 × 11.
- Slots are numbered in the order of first appearance in the compiled source (not in `::` extension text): variant
  create `in$` 7 (line 40), `zz%` 9, `rf%` 11, `is%` 13 (line 500); variant dim `is%` 7, `in$` 9. `run.js slots()`
  reproduces this from the listing (`--build-slots`), but it is not needed (next point).
- The array names are not stored in the compiled program (only in DIM operands), so a loader cannot find a slot by name
  in the program. **But** the automatic array carries the name: the loader finds it by name in the array area, finds the
  z*% slot that points at it, removes it (compacting the area, slot offsets behind it − size) and appends the correct
  image with that slot. Verified (variant create, Blitz!): checkpoint 0 `z*% in$@$04F6+40 is%@$051E+251`, slots
  `7:in$ 13:is%` → checkpoint 1 `is%@$04F6+105 in$@$055F+43`, slots unchanged and pointing at the new arrays; all
  checks pass, also after `CLR` (Blitz! re-creates the automatic arrays, the loader replaces them again).
- Calling the BASIC ROM DIM (or Blitz!'s `op10_DIM`) from the loader is not possible as is: the arrays already exist
  (error 19 REDIM'D ARRAY, `--variant romdim --force` → exit 219), and a ROM DIM never sets the z*% slot. It would need
  the same z*% handling as the create variant (remove the automatic array, remember the slot, DIM, set the slot) and
  gains nothing over the ready-made image. `op10_DIM` takes its operands (name, slot, dimension count) from encrypted
  bytecode, so it cannot be called from outside without building bytecode.
- If the source DIMs an array (variant dim), Blitz! does not create it automatically and the compiled DIM sets the slot;
  the loader then only fills it (found path). Blitz! never moves the array area (all scalars exist from the start), so
  the BASIC 7 back-link update of Q2 does not happen there.

Cost of the alternative "the program DIMs" (variant dim): one template line (not generated: the sizes come from the
resource),
`bank 1:ni=peek(24580)+256*peek(24581):nf=peek(24582)+256*peek(24583):bank 15:dim is%(ni,nf),in$(ni)` = 86 bytes
tokenized (interpreted); in Blitz! about 43 bytes of bytecode (program 16 369 vs 16 283 bytes with two such lines; ±10
bytes random filler). Run time: one DIM, negligible.

### Q4: VMP with a resource string

`vmp 0,in$(2)` and `vmp 8000,n2$` (the same text from DATA, a heap string) are compared byte for byte with `VMD` over the
8 rows × length (font copied as in `demo.bas` line 100, sum of the bytes ≠ 0): identical, interpreted and Blitz!. VMP
evaluates its argument with the ROM string parser (`$877B`) and reads the characters with FETCH from bank 1
(`vmp_bank` `$7F`), so a descriptor into the bank-1 resource behaves exactly like a heap string. In Blitz! VMP is an
extension (`::`): the BASIC interpreter evaluates `in$(2)` by searching the array area by name; the loader's arrays have
normal names there, so this works too. (VRAM compared through VMD in VICE only; no visual check needed.)

## Variants compared (user preference: let BASIC's own DIM create the arrays)

| | A: loader builds the images (create) | B: ML runs the ROM DIM (romdim) | C: template DIM line, loader fills (dim) |
|---|---|---|---|
| Interpreted BASIC 7 | works | works (`cp.s`: text `IS%(11,3)` → TXTPTR, CHRGET `$0380`, DIM `$587B`, TXTPTR restored; needs code below `$4000` with the ROM in) | works |
| Blitz! | works, but depends on Blitz! internals: z*% name and layout, automatic 11-element arrays, slot search, compaction | **does not work** (REDIM'D; no slot) | works with the plain compiled DIM; no Blitz! internals |
| Lines in game.bas | none | none | one fixed template line (no generated sizes) |
| Loader size (prototype) | ≈ 950 bytes (fill ≈ 380, create + slot ≈ 175, remove + back-links ≈ 400) | ROM-DIM helper ≈ 200 bytes + fill | fill path only, ≈ 380 bytes |
| Risk | a Blitz! runtime or compiler change (layout of z*%, automatic DIM) breaks it silently | – | REDIM'D if the line runs twice; arrays must not be used before it |

### Recommendation

**Variant C**: engine init in two steps around one fixed DIM line of the template, the DIM done by BASIC itself (the
second alternative the user accepts), sizes taken from the resource:

1. Set-up loader (dbew.ini) loads the resource into the persistent bank-1 data area and publishes the max indices
   (prototype: PEEK into the resource header; real loader: better copied into the parameter block in bank 0, so BASIC
   reads them with plain `PEEK` without `BANK 1`).
2. Template line (fixed, documented, part of `game.bas`, never edited by the author):
   `ni=peek(..):nf=peek(..):…:dim is%(ni,nf),in$(ni),…` – executed once, directly after the engine init.
3. Loader fill call (same set-up loader): finds each array by name between ARYTAB and STREND, checks the header against
   the resource and copies the elements (integers) / descriptors (strings, pointing at the texts in the resource).

This uses BASIC's DIM in both modes (compiled DIM sets the Blitz! slot), needs no knowledge of Blitz! internals, and the
loader is the small fill path. Variant A stays available if the user wants no line at all; it is tested in both modes
but couples the engine to the z*% table and the automatic DIM of the improved runtime. Variant B is only possible for
interpreted BASIC and is therefore not recommended.

### Constraints for game.bas (all variants)

- The loader (and in C the DIM line) runs after the program's own `CLR` (line 1: `poke 57,0:poke 58,32:clr`). **No `CLR`
  after engine init** (it deletes the arrays; reload = DIM line + fill again). `RUN` likewise.
- The array names are reserved (documented list); in C the program must not touch them before the DIM line (interpreted
  BASIC would dimension them automatically → REDIM'D) and must not DIM them elsewhere.
- Assigning to a loader string element is allowed (the old text keeps its 2 spare bytes).
- The resource stays where it is while the game runs, outside the string heap (`FRETOP .. MEMSIZ`), each text ≤ 255
  bytes and followed by 2 spare bytes.

### Memory cost

- BASIC variable memory (bank 1, below `$2000`): integer array 5 + 2 × dimensions + 2 × elements (`is%(11,3)` = 105
  bytes); string array 7 + 3 × elements (`in$(11)` = 43 bytes); Blitz! z*% 2 bytes per array (exists anyway).
- Resource (bank 1 data area, persistent): texts + 2 bytes each (test: 176 + 24 bytes); the array images and the dims
  table only during loading (they can lie in the load area of the set-up loader if the texts are kept separately).
- No string heap is used for the texts.

## Open risks / not tested

- Only the improved Blitz! runtime (V261123) was tested; the automatic DIM of arrays without DIM was observed there,
  not with the original runtime.
- The shape-change path of the loader (removing an array with heap strings in front of others) was tested in interpreted
  BASIC only; in Blitz! it ran only on the automatic arrays at the start (empty strings).
- Arrays larger than 255 bytes of descriptors / more than 125 arrays (the prototype reads the z*% size as one byte) were
  not tested; sizes in the test are small (12 × 4).
- The prototype calls the loader with `BANK 1:SYS 20480` from bank 1 `$5000`; the real one is part of dbew.ini behind
  the stub. The ROM-DIM helper (variant B) must run with the BASIC ROM in, i.e. in bank 0 below `$4000`.
- Zero page: the loader uses `$FA–$FE` and, in the shape-change path, `$24–$27` (BASIC temporaries, free during SYS).
