# C1. What's next (E4)

As of E3 (placeholder; this chapter grows with E4).

The manual covers what the editor and the engine do today. Phase E4 of the editor plan
([docs/specs/E1-dbew-editor.md](../specs/E1-dbew-editor.md)) brings monsters, sprite import, loot and combat. When they
exist, the manual grows by:

| Planned | Content |
|---|---|
| A10 monsters | monster types and placing them in the editor (the `monster` events kept as placeholders since E0) |
| A11 loot | what monsters and chests drop |
| [A8](a8-by-hand.md) | sprite import moves from "by hand" into the editor |
| new BASIC steps | the object list (`DOBJ`, `DOBJN`: objects in the view, blocking `DMOVE`), monsters that move and attack, an example combat that reads the item fields `damage` and `armour` |

Until then the demo game (`demo-vector/`) shows the object list with its two goblins on fixed routes (chapter
[B10](b10-to-the-template.md)). The keyword `DLIB` (a raw call of any lib function) is not needed by the tutorial; it is
described in [docs/dbebasic.md](../dbebasic.md).
