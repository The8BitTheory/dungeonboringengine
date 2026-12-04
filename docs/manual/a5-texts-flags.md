# A5. Texts and flags

As of build 045 / E3 / B1c.

Events (chapter [A6](a6-events.md)) do not hold their texts and flags themselves: they name them by id. The texts and
the flags are records of their own, in the Texts and the Flags tab. The tutorial has ten texts and two flags.

## Texts

![The Texts tab: the ten texts of the tutorial, the sign selected](img/ed-texts.png)

The table lists every text with its number, id, text, length and how many events use it. The form of the selected text:

- **Id**: the name the events use. Renaming it updates every event that names it.
- **Text**: up to 255 characters.
- **Preview**: the text in capitals, as the C128 font shows lowercase letters; a character the font does not have turns
  the preview red, and the line below names it. Below it the length and the bytes in `game.res` (length + 3).
- **Used by**: the events that use the text; a click shows the cell in the Map tab.

**Add text** asks for an id; **Delete text** asks and lists the users.

The preview is generic: where and how a text appears in the game, how many characters fit into a line and how it is
broken, is the game's BASIC. The tutorial's message area has two lines of 36 characters below the view (its choice,
chapter [B4](b4-game-data.md)); keep the texts short enough for your own layout.

The tutorial's texts, in file order:

```toml
[texts.sign]
text = "a sign: press the plate to pass the barrier."

[texts.drip]
text = "water drips from the ceiling."

[texts.plate]
text = "click! a plate moves under your feet."
```

and further `barrier`, `secret`, `dart`, `fountain`, `lever`, `locked` and `chest`.

## Flags

![The Flags tab: plate and gate](img/ed-flags.png)

A flag is a switch of the game: on or off. The table lists number, id, start value and users; the form has the id
(renaming updates the events), **Start value** (on at the start of the game) and the users. **Add flag**, **Delete
flag**.

The tutorial's two flags start off:

| Flag | Set by | Needed by |
|---|---|---|
| `plate` (0) | the pressure plate at 4,8 (a switch event) | the barrier at 2,4 (a lock event) |
| `gate` (1) | the lever in the cellar at 2,0 (a switch event with a tile change) | – (the switch changes the grating at 8,5 of the main level itself) |

```toml
[flags.plate]
start = false

[flags.gate]
start = false
```

A flag that no event uses is reported as a warning (chapter [A9](a9-problems-budget-build.md)).

## The numbers are the file order

The number in the first column is what the program sees: the builder writes the texts into the array `tx$()` and the
flags into `fl%()` of `game.res`, in the order of the `[texts.*]` and `[flags.*]` tables in the file, from 0. So the
sign is `tx$(0)`, the plate flag `fl%(0)`, the gate flag `fl%(1)`. A new record is added at the end; deleting one moves
the records behind it down by one. The events always name records by id, so they keep working; only a program that uses
a fixed number (`tx$(4)`) must follow. The tutorial's program uses none: it takes the numbers from the events (chapter
[B4](b4-game-data.md)), and it may change `fl%()` while the game runs (a flag is the program's variable from then on).

## Reference

- Texts and Flags tabs: [tools/dbew-editor/README.md](../../tools/dbew-editor/README.md) ("Panels")
- `[texts.ID]`, `[flags.ID]`, the arrays of `game.res`: [docs/specs/E1-dbew-editor.md](../specs/E1-dbew-editor.md) section 5.1
- Reserved array names in the template: [demo-vector/README.md](../../demo-vector/README.md) ("Events")
