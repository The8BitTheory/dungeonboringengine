# Cartridge delivery (alternative)

Addendum to `dbew_review.md` (branch `vector-demo`, HEAD ce8e8c1, written 2026-12-01). Analysis only; nothing was
built and no emulator was started. Marks: [F] read today in source, binaries or tool output, [D] from a document or a
source comment, not verified by running, [E] my estimate or general platform knowledge not re-checked, [V] must be
verified before building on it.

**Short answer: possible, but not worth it for the jam.** A cartridge removes only the start-up load, about 60 KB.
The loads that hurt during play (every level change) disappear with the memory review's moves M2 + M5 at a fraction
of the effort and with no change of the delivery format. A cartridge would be a "loader cartridge": it copies
everything to RAM once and then gets out of the way. That is about 2 to 3 days [E] with real unknowns in the boot
sequence, and the only cartridge type large enough is not supported by Z64K as far as I can see.

## 1. Cartridge options in C128 mode

| Option | Size | Mapping | VICE 3.10 x128 | Z64K | Fits the demo? |
|---|---|---|---|---|---|
| External function ROM, generic | 8 / 16 / 32 KB [F cartconv `c128-saver.c`] | `$8000-$BFFF` and `$C000-$FFFF`, visible only in MMU configurations that select it [E] | `-cartfrom <file>` (raw or `.crt`) [F `c128cart.c:633`] | "External" function ROM in the C128 configuration, with a size check [F class `FunctionROMHandler` in the jar]; command-line option unknown [V] | no: payload is 59.8 KB, about 39 KB compressed |
| Internal function ROM (socket U36) | 32 KB | same addresses, other MMU selection | `-intfrom <file> -intfunc 1` [F `functionrom.c:161`] | "Internal" in the same handler [F] | no, same reason |
| Internal + external together | 64 KB, no banking | both | both options at once [E, V] | both selectable [E, V] | barely (59.8 of 64 KB), two files for the player, no growth room |
| **Magic Desk 128** | 16 KB banks at `$8000-$BFFF`, up to 1 MB, bank register `$DE00`, bank 0 after reset [D VICE `magicdesk128.c` header] | banked | `-cartmd128 <file>` [F] | no trace in the jar [F string scan]; assume unsupported [V] | **yes**: 4 banks = 64 KB, 8 banks = 128 KB |
| GMod2-C128 | 512 KB flash, 32 x 16 KB, register `$DE00`, plus serial EEPROM for saves [D VICE `gmod2c128.c` header] | banked | `-cartgmod128 <file>` [F] | no trace [F], assume unsupported [V] | yes; only interesting if save games on the cartridge are wanted |
| Warp Speed 128, Partner 128, Comal 80 | special hardware | - | supported [F] | - | not applicable |
| C64 Magic Desk, Ocean, EasyFlash, GMod2 (C64) | - | assert GAME / EXROM | C64 cartridges | present as C64 cartridges [F jar] | **no**: these lines make a C128 start in C64 mode, so they cannot carry a C128-mode game [E] |

`cartconv` knows the C128 types `c128` (generic), `md128`, `gmod128`, `ws128`, `partner128`, `comal128` and writes a
`.crt` with the header "C128 CARTRIDGE" [F `c128-cartridges.c`, `crt.c:88`]. A raw binary works for the generic type
too (VICE mirrors smaller images up to 32 KB [F `generic.c`]).

Autostart [E, V against a Kernal listing before any work starts]: the C128 Kernal scans the function ROM slots at
reset and accepts a ROM with the cold-start vector at `$8000`, the warm-start vector at `$8003`, an ID byte at `$8006`
and the text "CBM" at `$8007-$8009`. With ID 1 the cold start is entered immediately, before BASIC is initialised;
with another non-zero ID the ROM is noted and called later through PHOENIX, when BASIC is up. For a BASIC 7 game the
second form is the one to use.

## 2. What has to come from the cartridge

Everything that is on the disk today [F file sizes in `build/`, including the 2-byte load addresses]:

| File | Bytes | Goes to |
|---|---|---|
| `demo` (Blitz runtime + byte code) | 17 717 | bank 0 `$4001` |
| `dbew.lib` | 16 574 | bank 1 `$9F40` |
| `wire.dwg` | 6 030 | bank 1 `$6000` |
| `vdcbasic3` | 4 844 | bank 0 `$1C00` |
| `dbew.x` | 4 635 | bank 1 `$2C00` |
| `goblin.sw` | 2 994 | bank 1 `$4800` |
| `dbew.lo` | 2 225 | bank 0 `$1300` |
| `dbew.ini` | 1 948 | bank 1 `$8000` |
| `demo.dmp`, `up.dmp`, `down.dmp` | 790 + 290 + 290 | bank 1 `$4000` |
| `dbew.am` | 1 097 | bank 1 `$5800` |
| `dbe0.2.stub` | 223 | bank 0 `$0D00` |
| `boot` | 168 | replaced by the cartridge's start code |
| **Total** | **59 825** | deflate as a size proxy: 39 212 [F measured with zlib] |

VDC-BASIC is needed: the program uses `VMC`, `VMF`, `VMP`, `VCS`, `VDR`, `VDM`, `RGO`, `RGW`, `DISP`, `ATTR`, `RST`
throughout (demo.bas lines 21-24, 89-99, 124-126) [F]. The Blitz runtime is part of `demo` [D blitz128 README].

The jam game will be larger than the demo (more sprite sets at about 3 KB each, more levels, UI code), so plan for
128 KB, i.e. Magic Desk 128 with 8 banks, not for a tight 64 KB [E].

## 3. BASIC dependency and mapping

- **A loader cartridge is enough.** The program is ordinary RAM content: the Blitz runtime and byte code in bank 0,
  the lib in bank 1. It keeps using the BASIC 7 ROM, the Kernal and VDC-BASIC exactly as today once it has been copied
  to the same addresses. Nothing has to execute from ROM after the copy [E].
- **No fetching from ROM at level change is needed** if the levels are resident (M2 of the memory review) or if the
  start code copies all levels to RAM. Fetching a level from a ROM bank later is possible (a small routine in common
  RAM that selects the bank at `$DE00`, maps the cartridge and copies), but it is new asm that carries game data, and
  it is only needed when the data no longer fits into RAM.
- **Mapping conflict: none during play.** The function ROM area overlaps bank 1 `$8000-$BFFF` (frame buffer, loader,
  XFERX, XFER, start of CODE), but the ROM is visible only when MMU bits 2-3 (and 4-5 for `$C000`) select it. The lib
  runs with `$FF00 = $7F` / `$7E`, both with RAM in all three areas [F `dbe.inc:50-51`], the stub uses bank 0
  configurations [F `stub.s`], and BASIC's own configurations select the system ROMs. So the cartridge is simply
  invisible after the copy [E].
- **During the copy** the copy routine must sit in RAM (the Magic Desk bank switch replaces the ROM under it): about
  60 bytes in common RAM, for example the cassette buffer `$0B00` [E]. Writes to `$8000-$BFFF` while the ROM is mapped
  land in the RAM of the selected bank underneath, so the lib can be copied "through" the ROM [E, V]. The part of CODE
  at `$D000-$DFFB` needs I/O switched off for the write and on again for the next `$DE00` access. `$FF00-$FF04` must
  not be written.
- **Starting the program** [V, this is the risky part]: the start code must do what `boot` does today
  (`build/demo-vector/boot.bas` [F]): move the BASIC text start to `$4001` (the Blitz image 2 expects it), set the end
  of text, initialise VDC-BASIC (`sys 7168`) and RUN. The low-risk way is to let BASIC come up, then put a short
  command line into the keyboard buffer; calling BASIC's RUN entry directly is faster but version dependent.
- **Reset behaviour:** the Kernal calls the cartridge on every reset, so the game restarts on reset; that is normal
  for a cartridge. Holding a key to skip the start is a nice-to-have (about 10 bytes).

## 4. Effort, tests, gain against the alternatives

Build changes [E]:

| Step | Effort |
|---|---|
| Cartridge builder in the JS tools: directory of (file, bank, offset, target bank, target address, length), raw image, `.crt` through `cartconv -t md128` | 0.5 day |
| Start code (ca65): header with "CBM", copy routine in common RAM, MMU handling incl. the `$D000` part, BASIC set-up and RUN | 0.5 to 1 day |
| Test: `vice_demo.js` variant that starts `x128 -cartmd128 <file>` instead of the disk, same prompts and VRAM comparison; own monitor port as today | 0.5 day |
| Debugging the boot sequence (PHOENIX timing, VDC-BASIC init from that context, Blitz start) | 0.5 to 1 day, the uncertain item |
| **Total** | **2 to 3 days** |

Z64K: only the plain 32 KB function ROMs appear in the jar [F], so the Magic Desk 128 image could not be checked
there; the visual checks would stay on the disk build (same RAM content afterwards, so that is acceptable) [E].

Gain: the start-up load of about 235 blocks. With a 1581 image and the C128's burst mode that is in the order of
10 to 20 s under true drive emulation [E, V: no measurement exists in the spec]; with VICE's autostart warp or
virtual device traps the player hardly sees it [E]. The level changes cost 400-550 ms (stairs) and 900-1 230 ms
(ladder) in VICE today [D demo-vector README], and those are what the player notices repeatedly.

| Alternative | Removes | Effort | Remark |
|---|---|---|---|
| **M2 + M5 of the memory review** (levels resident, MAPINIT resident) | every load during play | about 3 h [E] | also fixes the lost seen cells; no change for the player |
| Fewer, larger files at start (bank 1 parts merged into one or two files in address order) | most of the per-file overhead of 13 opens | 1-2 h in `build.js` [E] | needs the packed layout M1 so that the gaps are not loaded |
| D81 / 1581 (already used) | - | 0 | burst mode is automatic on a C128 with a 1571 / 1581 [E] |
| JiffyDOS | start-up time | 0 for us | needs replaced ROMs on the player's side: not something a jam entry can ask for |
| SD2IEC | nothing | 0 | no burst mode, so slower than a 1581 without JiffyDOS [E] |
| REU as preloaded storage | level loads | 1 day [E] | needs a REU image and option on the player's side; resident levels do the same without it |
| Cartridge (Magic Desk 128) | start-up load | 2-3 days | second deliverable next to the disk; the player must attach a C128 cartridge instead of autostarting a disk |

Jam fit [E; I did not open the jam page, the rules known from the project notes are the pixel and colour limits and
no generative AI during the jam]: judges mostly run VICE and start what autostarts. A `.d81` autostarts with
drag and drop; a C128 `.crt` needs the right attach option (`-cartmd128` or the cartridge menu) and does not work in
Z64K. A cartridge-only delivery would lose players; a cartridge next to the disk doubles the test matrix shortly
before the deadline.

## 5. Recommendation

1. **Do not build a cartridge before the jam.** Take M2 + M5 (no loads during play) and merge the start-up files.
   Together about half a day, no new risk class.
2. **Measure the remaining start-up time once** in VICE with true drive emulation and without warp, and record it in
   the spec. If it is under about 15 s, the topic is closed for the jam.
3. **If a cartridge is still wanted afterwards** (a post-jam "instant-on" release, or real hardware): Magic Desk 128
   with 8 banks as a pure loader cartridge, delivered in addition to the disk. Before any other work, a 1-hour spike:
   a 16 KB generic function ROM (`-cartfrom`) with the "CBM" header that only prints a text after BASIC has started.
   That settles the autostart and PHOENIX questions marked [V] and can also be tried in Z64K.

Risks if it is built: the autostart details (ID byte, moment of the call), starting a Blitz program without `RUN"..."`
from disk, VDC-BASIC initialisation from the cartridge context, write-through under the mapped ROM, and emulator
support outside VICE. None of them is hard on its own; together they are why the estimate has a full day of debugging
in it.

## Open questions for the user

1. Is the start-up load the pain point, or the level changes? **Default assumed: the level changes**, which M2 + M5
   solve.
2. Is real hardware a target for the jam release, or emulators only? **Default: emulators (VICE)**; then the disk stays
   the only deliverable.
3. If a cartridge comes later: loader cartridge only (everything in RAM, as recommended), or data fetched from ROM
   banks so that the game can outgrow RAM? **Default: loader only**; fetching from ROM is a separate decision once the
   128 KB of RAM are really full.
