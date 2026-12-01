# B1: DBE BASIC extension (keywords instead of SYS)

As of: 2026-12-01. **Decisions only; the spec follows after E2** (user: "machen wir erst mit E2 weiter").

`SYS 3331,F,X,Y` + `POKE 3072 …` + `RREG` is not usable for human programmers at the size of a game. The engine gets
real BASIC keywords; for Blitz! a converter turns them back into direct `SYS` / `USR` calls (as the blitzc option
`vdcSys` does for VDC-BASIC: `~/git/blitz-compiler/blitz128/blitzc/README.md`, section "VDC-BASIC as USR/SYS").

| # | Decision (2026-12-01) |
|---|---|
| B1-1 | The extension lives in the **DBE project** (this repository), not in VDC-BASIC. It runs beside VDC-BASIC v3 (chained hooks). |
| B1-2 | Its tokens must **differ from VDC-BASIC's**: VDC-BASIC uses the statement tokens `$FE27–$FE42` and the function tokens `$CE0B–$CE0C` (`~/git/vdc-basic/BASIC V7.0 VDC.txt`; BASIC 7 itself `$FE02–$FE26`, `$CE02–$CE0A`). DBE takes a range above them with room left for VDC-BASIC to grow (to be fixed in the spec). |
| B1-3 | Keyword prefix **`D`** (e.g. `DMOVE`, `DVIEW`, `DSETCELL`). |
| B1-4 | Order: E2 first (still with `SYS`), then this spec, then the template is converted to the keywords. |

Topics for the spec: keyword list (one per lib function the BASIC programmer needs), statement vs. function form and how
results reach variables (VDC-BASIC shows that an assignment inside an extension reaches a compiled program), memory place
in bank 0, hook chaining with VDC-BASIC, the Blitz! converter (blitzc option or a pre-pass in `dbew-build.js`), tests in
both modes.
