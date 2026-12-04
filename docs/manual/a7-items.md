# A7. Items

As of build 045 / E3 / B1c.

Items are the things the party finds: keys, potions, weapons, armour, treasure. The editor keeps the list of items with
their fields, puts them on the floor of map cells, and lets events need or give them. The tutorial has five items.

## The Items tab

![The Items tab: the five items of the tutorial, the healing potion selected](img/ed-items.png)

The table lists the items with their number, id, name, kind, floor sprite, the extra fields as columns and how often they
are used. The form of the selected item:

| Field | Meaning |
|---|---|
| **Id** | the name the maps and events use; renaming updates them |
| **Name** | the name for the player (`in$(n)` in the program, up to 255 characters; empty: the id) |
| **Kind** | weapon, armour, consumable, key, quest or misc (the number in brackets is the code the program sees) |
| **Floor sprite** | the picture on the floor: an existing sprite set (chapter [A8](a8-by-hand.md)), with a preview of its nearest image; "(none)": not shown on the floor |
| extra fields | one input per field of `[game] item_fields`; empty means the default |
| **Used by** | the cells where it lies and the events that need or give it; a click shows the cell |

**Add item** asks for an id (new items are `misc`); **Delete item** asks and lists the users.

**The number is the order.** An item's number is its place in the file plus one: the rusty key is 1, the potion 2, the
short sword 3, the leather armour 4, the blue gem 5. It is the index of `in$()` and `it%()` in the program, and the
value in bits 0–5 of a cell's content byte when the item lies there. Deleting an item gives the items behind it a number
one lower; cells and events keep their item, since they name it by id.

## Extra fields

Below the item form: the **extra fields of the items** (`[game] item_fields`). Each has a name, a type (int or text) and
a default; the column **BASIC** says where the program finds it: int fields in `it%(i, 2 …)`, text fields in
`ix$(i, 0 …)`, in this order. **+ field** adds one; renaming a field renames it in every item, a new type resets the
values to the default (it asks), **×** deletes it and its values.

What the fields mean is the game's BASIC. The tutorial declares four:

```toml
item_fields = [
  { name = "damage", type = "int", default = 0 },
  { name = "armour", type = "int", default = 0 },
  { name = "heal", type = "int", default = 0 },
  { name = "info", type = "text", default = "" },
]
```

and its program shows damage and armour in the inventory and heals by `heal` when a consumable is used (chapter
[B8](b8-inventory.md)). The items:

```toml
[items.rusty_key]
name = "rusty key"
kind = "key"
sprite = "key"
info = "opens the cellar door"

[items.potion]
name = "healing potion"
kind = "consumable"
sprite = "potion"
heal = 8
```

and `short_sword` (weapon, `damage = 4`), `leather_armour` (armour, `armour = 2`, no floor sprite: it is only found in
the chest) and `blue_gem` (quest, `info = "behind the grating"`).

## An item on the floor

![The potion on the floor at 2,7, seen from 2,5](img/ed-item-floor.png)

Select a cell and choose the item in **Item on the floor** (the dropdown marks items without a floor sprite). The grid
shows the item's number in a yellow box (red: the item has no floor sprite, `?`: an unknown item), and the 3D view draws
it as the game does. The tutorial puts four items on the floor:

| Item | Cell |
|---|---|
| `rusty_key` | 1,1, the key room |
| `potion` | 2,7, the start room |
| `short_sword` | 6,2, the yard |
| `blue_gem` | 8,5, on the grating cell (seen through the bars until the lever opens it) |

In the file the item goes into the legend: a character for "this tile with this item".

```toml
[maps.main.legend]
k = { tile = "corridor", item = "rusty_key" }
p = { tile = "corridor", item = "potion" }
h = { tile = "courtyard", item = "short_sword" }
G = { tile = "grating", item = "blue_gem" }
```

Taking an item from the floor is the program's work: the tutorial's program clears the cell's item (`DSETITEM`) and puts
it into the inventory (chapter [B7](b7-items.md)).

## Items in events

Two event kinds use items (chapter [A6](a6-events.md)): a **lock by item** (the cellar door needs `rusty_key`, used up)
and **give** (the chest gives `leather_armour`).

## Limits

| Limit | Value |
|---|---|
| items | 63 (bits 0–5 of the content byte) |
| cells with an item | 63 per map (a warning above; Budget, "lib limits") |
| sprite sets | 8 for items and monsters together (chapter [A8](a8-by-hand.md)) |
| extra fields | 32 |

An item on the floor without a floor sprite is invisible in the game: a warning (chapter
[A9](a9-problems-budget-build.md)).

## Reference

- Items tab, extra fields: [tools/dbew-editor/README.md](../../tools/dbew-editor/README.md) ("Panels: Items tab")
- `[items.ID]`, `item_fields`, the arrays `in$()`, `it%()`, `ix$()`: [docs/specs/E1-dbew-editor.md](../specs/E1-dbew-editor.md) section 6.1
- Items in the template: [demo-vector/README.md](../../demo-vector/README.md) ("Items")
