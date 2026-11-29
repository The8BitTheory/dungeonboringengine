# Vector demo (game)

Demo game on top of the wireframe view `dbew` (`wire/`, spec [docs/specs/W1-wireframe.md](../docs/specs/W1-wireframe.md)).
Starting point: tag `dbew-0.1`. Game and engine are developed in parallel: engine changes go into `wire/` and the model
`tools/js/core/wire.js` (sim65 parity, see [AGENTS.md](../AGENTS.md)), the game into this folder.

Template: [demo/wire/](../demo/wire/) (`build.js`, `demo.bas`, `view.toml`, `goblin.toml`). Known constraints so far: at
most 2 monsters; the look of the demo view (grey depth colours, thick near edges, depth 4, camera 0.35 cells behind the
cell centre); Blitz! compiled BASIC calling the lib through the stub (`sys 3331,f,x,y`).
