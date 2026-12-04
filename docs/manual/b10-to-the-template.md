# B10. From step 8 to the template

As of build 045 / E3 / B1c.

Step 8 is the template of the demo game, `demo-vector/demo.bas`, without the goblins. A game of your own starts from
either: from the demo when it needs the object list (goblins now, monsters with E4), from step 8 when it does not. This
chapter shows the difference and where your own rules go.

## Step 8 against the demo

Generated from [tutorial/steps.json](../../tutorial/steps.json) and the two listings (`node docs/manual/tools/sync.mjs`):

<!-- demo-diff -->
```text
08-inventory.bas against demo-vector/demo.bas

Lines that differ (reason from tutorial/steps.json):
  tutorial 10 print"dbew tutorial ...":bank 0:fast:poke 2592,10
  demo     10 print"wireframe demo ...":bank 0:fast:poke 2592,10
           -> the tutorial's own title
  tutorial 222 next
  demo     222 next:ng=2:dim rl(1),rt(1,15),gi(1)
           -> no goblins (the demo's object list and routes come back with E4 monsters)

Demo lines the tutorial leaves out:
  @S:223 for g=0 to ng-1:read rl(g):for i=0 to rl(g)-1:read x,y:rt(g,i)=y*w+x:next:next
  @S:225 for g=0 to ng-1:dobj g,rt(g,0),0,255,0,4:next:dobjn ng:fc=0:gosub 3100
  620 data 10, 13,2, 13,3, 13,4, 13,5, 13,6, 13,7, 13,6, 13,5, 13,4, 13,3
  630 data 6, 15,5, 16,5, 17,5, 18,5, 17,5, 16,5
  @S:2114 if mx=0 then pc=dpar(0)
  @S:2115 gosub 3000:gosub 3100
  @S:3000 fc=fc+1
  @S:3010 for g=0 to ng-1:n=gi(g)+1:if n>=rl(g) then n=0
  @S:3020 if rt(g,n)<>pc then gi(g)=n
  @S:3030 next:return
  @S:3100 for g=0 to ng-1:dobj g,rt(g,gi(g)),,,(fc+g)and3:next:return
  @S:7050 if mi=0 then dobjn ng:gosub 3100
```

The demo's goblins walk fixed routes (`DATA` 620–630): after every key they step (3000–3030) and the object list is
written (`DOBJ` / `DOBJN`, 3100); `DMOVE` then blocks a step into a goblin (`DRX(0)` = 2), and `DVIEW` draws them. The
lines marked `@S:` exist only in a build with sprites. Monsters with their own rules (E4) will replace these routes;
until then the tutorial leaves the object list out (chapter [C1](c1-whats-next.md)).

Apart from that the two programs are the same: every line the tutorial shares with the demo is identical
(`tools/js/test/manual.test.js` checks it). A change to `demo.bas` shows up here, and the chapter of the changed lines has
to follow (rule in [AGENTS.md](../../AGENTS.md)).

## Where your own rules go

The tutorial's rules are examples. These are the places to change them:

| Rule | Lines | The tutorial's choice |
|---|---|---|
| keys | 2010–2020, 2160–2170 | W S A D Q E T, SPACE, M, G, I, X |
| what a BASIC event does | hook 8500 | number 1 shows a text |
| hit points, traps, healing | 47, 7320, 7380, 9780 | 20 hit points, never below 1 |
| what happens at 0 hit points | 7320 (and wherever damage is done) | nothing: the tutorial has no death |
| messages | 7450–7480 | two lines of 36 characters below the view, cleared by the next move |
| position line and HP display | 125, 9600–9655 | below the view, on both pages |
| popups | 6800–6820, 6900–6950, 9700–9735 | automap, level question, inventory over the view |
| items | 9700–9855 | 8 slots, take with G, no drop, weapon / armour / consumable |
| combat | – | none yet: E4 brings monsters; damage and armour are in the item fields already |

Keep the fixed parts: lines 1, 16, 44, 45, 46 (memory and `game.res`), the reserved arrays, the order "set-up keywords
before the first `DVIEW`", and the keys read only in lines 2000 and 6950. The full list:
[demo-vector/README.md](../../demo-vector/README.md), "Template rules".

## Making your own game

1. Copy the project (`tutorial/game.toml` or `demo-vector/game.toml`) into a folder of its own and change it in the
   editor (Part A).
2. Copy `tutorial/steps/08-inventory.bas` next to it as your program (`[game] program`).
3. `node tools/js/cli/dbew-build.js yourgame/game.toml`; with `--blitz` when it is ready
   ([B9](b9-compiling.md)).
