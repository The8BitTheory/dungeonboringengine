# A6. Events

As of build 045 / E3 / B1c.

An event belongs to one cell. It has a kind, a trigger and the fields of its kind: a text to show, a flag to switch, a
target cell, tile changes. The editor stores events; what happens when one triggers is the game's program (Part B,
chapters [B4](b4-game-data.md) to [B8](b8-inventory.md)). This chapter makes the 14 events of the tutorial, one section
per kind.

## Events in the inspector

Select one cell. The **Events** part of the inspector has one form per event of the cell:

- the head: the kind's letter, the kind (changing it makes a new event of that kind), a one-line summary, **↑** **↓** to
  change the order and **×** to remove it;
- the common options: **trigger** (*enter*: stepping onto the cell; *use*: the player uses the cell, for a wall cell
  the one in front of the party), **once** (the event runs only the first time), **needs flag** (it runs only while that
  flag is on) and **sets** (it switches that flag on when it runs);
- the fields of the kind, with dropdowns of the project's texts, flags, maps and items.

Below the forms, choose a kind and press **+ event** to add one. A cell holds up to 8 events; they run in the order of
the list.

How a player "uses" a cell is the program's choice: the tutorial's program uses the cell in front of the party when
**SPACE** is pressed (chapter [B4](b4-game-data.md)). That is why the sign, the fountain, the lever and the chest sit on
wall cells: you face the wall and use it.

**In the grid** a cell with events shows the letter of its first event (**T** text, **!** trap, **@** teleport, **L**
link, **S** switch, **?** secret wall, **K** lock, **+** heal, **B** BASIC, **G** give, **M** monster placeholder), and
`+n` for more. Cells that a teleport or link leads to, or that a tile change changes, have a dashed purple frame. The
line below the grid names the events of a single selected cell.

**Target cells** (teleport, link, tile change) are typed as x and y, or picked: press **pick**, then click the cell in
the grid (**Esc** cancels). Pick works when the target lies on the shown map; for another map type the numbers.

## Text

![The sign at 0,6: a text event on a wall cell, used from 1,6 facing west](img/ed-ev-text.png)

Shows a text (chapter [A5](a5-texts-flags.md)). The tutorial has two: the sign on the west wall of the start room, used
from 1,6 facing west (the screenshot: the party at 1,6 looks at the wall), and a text that comes once, on the first step
onto 2,5:

```toml
[[maps.main.events]]
at = [0, 6]
kind = "text"
trigger = "use"
text = "sign"

[[maps.main.events]]
at = [2, 5]
kind = "text"
once = true
text = "drip"
```

The trigger *enter* is the default of a text, so the second event does not name it. Chapter [B4](b4-game-data.md).

## Trap

![The dart trap at 7,6](img/ed-ev-trap.png)

Fields: **damage** (a range, min … max, 0–255) and an optional text. The tutorial's dart trap in the corridor:

```toml
[[maps.main.events]]
at = [7, 6]
kind = "trap"
damage = [2, 4]
text = "dart"
```

The hit points and what they mean are the tutorial's rule, written in BASIC: it subtracts a random 2 to 4 and never goes
below 1 (chapter [B5](b5-events.md)). A game with other rules reads the same numbers.

## Heal

![The fountain at 8,7, used from 8,6 facing south](img/ed-ev-heal.png)

Fields: **amount** (0–255) and an optional text; trigger *use* by default. The fountain in the south wall of the corridor:

```toml
[[maps.main.events]]
at = [8, 7]
kind = "heal"
amount = 5
text = "fountain"
```

## Switch

![The lever in the cellar at 2,0 with its tile change on the main level](img/ed-ev-switch.png)

A switch toggles its flag (**sets**, required) each time it runs, and with it its **tile changes**: each row is a map, a
cell and two tiles, A while the flag is off and B while it is on (**+ change** adds a row, **×** removes it). A switch
without changes only toggles the flag. Trigger *use* by default.

The tutorial has both kinds. The pressure plate in the start room triggers on *enter* and only toggles `plate`, which
the barrier needs (below). The lever in the north wall of the cellar (used from 2,1 facing north) toggles `gate` and
changes a cell of the other level, the grating in front of the gem at 8,5 of the main level:

```toml
[[maps.main.events]]
at = [4, 8]
kind = "switch"
trigger = "enter"
sets_flag = "plate"
text = "plate"

[[maps.cellar.events]]
at = [2, 0]
kind = "switch"
sets_flag = "gate"
changes = [{ map = "main", at = [8, 5], tiles = ["grating", "corridor"] }]
text = "lever"
```

A change on another level cannot be made while that level is not loaded; the tutorial's program keeps it waiting and
makes it when the player is back on the main level (chapter [B6](b6-levels.md)).

## Secret wall

![The secret wall at 3,2 between the key room and the yard](img/ed-ev-secret.png)

Like a switch without a flag: the changes are made once, each cell gets its tile B (**walls**, **+ change**). The
trigger is always *use*. The tutorial's secret wall is the east wall of the key room, used from 2,2 facing east:

```toml
[[maps.main.events]]
at = [3, 2]
kind = "secret"
changes = [{ at = [3, 2], tiles = ["wall", "corridor"] }]
text = "secret"
```

A change without `map` is on the event's own map. The program changes the cell with `DSETCELL` (chapter
[B5](b5-events.md)).

## Lock

A lock keeps the party out of its cell (usually a door tile) until a condition holds. Trigger, once, needs flag and
sets flag are fixed for a lock. **needs** chooses the condition:

- **flag**: the cell is passable while the flag is on;
- **item**: the cell is passable when the party carries the item; **used up** takes the item away when the lock opens.

The optional **text locked** is shown when the step is refused.

![The magic barrier at 2,4: a lock by flag](img/ed-ev-lock-flag.png)

The barrier in the doorway to the key room needs the flag `plate` (the pressure plate above):

```toml
[[maps.main.events]]
at = [2, 4]
kind = "lock"
flag = "plate"
text = "barrier"
```

![The cellar door at 4,2: a lock by item](img/ed-ev-lock-item.png)

The cellar door needs the rusty key, and the key stays in the lock:

```toml
[[maps.cellar.events]]
at = [4, 2]
kind = "lock"
item = "rusty_key"
consume = true
text = "locked"
```

The tutorial's program checks the locks before each step and refuses the step like a wall (chapter
[B5](b5-events.md)); the lock by item opens from step 8 on, with the inventory (chapter [B8](b8-inventory.md)). The
template takes at most 8 locks per level.

## Teleport

![The teleport at 10,3 in the yard; its target 5,6 has a dashed frame](img/ed-ev-teleport.png)

Fields: **to map**, the target **cell** (pick) and the **direction** after the teleport (N, E, S, W or keep). The
tutorial's teleport in the south-east corner of the yard sends the party back to the corridor, facing east:

```toml
[[maps.main.events]]
at = [10, 3]
kind = "teleport"
map = "main"
to = [5, 6]
dir = "E"
```

A teleport to another map changes the level (chapter [B6](b6-levels.md)).

## Link

![The stairs down at 11,6: a link to the cellar](img/ed-ev-link.png)

A link joins two levels: stairs or ladders. Fields as a teleport, plus the **link** kind: stairs down, stairs up, ladder
down, ladder up (the tutorial's program asks "go down?" or "go up?" with it, its choice, chapter [B6](b6-levels.md)). The
trigger is fixed. Stairs are solid tiles: the step into them is refused, and the link of the blocked cell starts the level
change. Ladders are walkable: the link triggers on the step onto the cell. A link on the wrong kind of cell is a warning
(chapter [A9](a9-problems-budget-build.md)).

The tutorial's stairs go both ways; each side has its own link, and each lands on the walkable cell next to the other
stairs, facing away from them:

```toml
[[maps.main.events]]
at = [11, 6]
kind = "link"
map = "cellar"
to = [1, 2]
dir = "E"
link = "stairs_down"

[[maps.cellar.events]]
at = [0, 2]
kind = "link"
map = "main"
to = [10, 6]
dir = "W"
link = "stairs_up"
```

## BASIC

![The BASIC event at 9,6](img/ed-ev-basic.png)

Field: **number** (0–255). The editor has no form for what it does: the program's hook decides. The template calls its
hook at line 8500 with `bn` = the number; the tutorial's hook shows a line for number 1 (chapter [B5](b5-events.md)).
This is the place for rules the editor has no event kind for.

```toml
[[maps.main.events]]
at = [9, 6]
kind = "basic"
number = 1
```

## Give

![The chest at 7,2 in the cellar, used from 6,2 facing east](img/ed-ev-give.png)

Fields: **item** and an optional text; trigger *use* by default. The chest in the east wall of the cellar closet gives
the leather armour, once:

```toml
[[maps.cellar.events]]
at = [7, 2]
kind = "give"
once = true
item = "leather_armour"
text = "chest"
```

The inventory that receives it is the tutorial's program (chapter [B8](b8-inventory.md)).

## Monster (E4)

The kind `monster` is a placeholder: projects converted from older files keep their monster events, the editor shows
them as "monster (placeholder until E4)" with one number, and the builder does not compile them. Monsters, their
placement and behaviour come with E4 (chapter [C1](c1-whats-next.md)). The tutorial has none.

## Reference

- Event forms, grid markers: [tools/dbew-editor/README.md](../../tools/dbew-editor/README.md) ("Panels: Map tab", "Inspector")
- Event kinds, fields and the compiled arrays (`ev%()`, `ch%()`): [docs/specs/E1-dbew-editor.md](../specs/E1-dbew-editor.md) section 5.1
- What the template does with each kind: [demo-vector/README.md](../../demo-vector/README.md) ("Events")
