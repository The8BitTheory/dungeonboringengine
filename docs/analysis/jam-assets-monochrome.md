# Limited Dungeon Crawler Jam 2025 assets: fit for a monochrome UI

Assets: `assets/limited-dc-jam-2025/` (CC0, commit 4f32bbe). Analysis 2026-11-30 for the vector demo (VDC bitmap,
1 bpp, double mode 320 logical columns, pixel aspect 0.83, colour only per attribute cell).

## Facts

- 1493 tiles in 55 groups, all **12 x 12 px**, RGBA with hard alpha; also `atlas.png` (504 x 912), a greyscale copy and
  a palette-index (`lookup`) copy. 71 colours in total; per tile 2–11 colours (mean ≈ 4.6). 272 tiles have ≤ 2
  colours, 561 ≤ 3.
- The pack comes from a past jam (2025); its usage rules do not apply to this project. Licence CC0.
- 26 fonts (7–16 px pixel fonts, CC0 / public domain) as TTF.
- A 12 x 12 tile in double mode = 24 hires px = 3 bytes x 12 lines (36 bytes VRAM); 3 attribute cells wide, so one
  colour per tile third is possible. Screen grid: 26 x 16 tiles.

## 1-bit test

Per tile three conversions were rendered: Otsu threshold on luminance (white on black, transparent = black),
4 x 4 ordered dither, and "outline off" (opaque pixels except dark < 70 luminance). Measure "edges kept" =
share of neighbour pixel pairs with different colours that stay different after the Otsu threshold.

| Group | Tiles | Colours | Edges kept | Verdict |
|---|---:|---:|---:|---|
| frames, frames2 | 62 | 2.4–3.4 | 0.53–0.74 | good: thin line frames and corners map 1:1 to 1 bit |
| tiles, wallstiles, shadows | 158 | 2.0–3.7 | 0.77–0.85 | good (simple patterns) |
| ui-navbuttons, minimap arrows/icons | 58 | 2.8–4.0 | 0.38–0.60 | good as silhouettes (arrows, squares, skull, "?" "!") |
| compass, ui digits (ui-109..134), heart | 50 | ≈ 4 | 0.35–0.60 | good: letters N/E/S/W, 3x5 digits, heart outline; heart fill levels need a pattern |
| icons, ui-icons, keys, potions | 70 | 3.6–10.5 | 0.38–0.58 | mostly good as silhouettes; inner detail lost |
| ui (panels, 9-slice), ui-simple, ui-scifi | 184 | 3–8 | 0.46–0.66 | poor: filled beige/grey panels turn into solid white blocks; only the frame lines survive |
| equipment, weapons | 53 | ≈ 6 | 0.41–0.44 | fair: diagonal 1-px blades readable, handles vanish |
| monsters, monsters2, portraits, crystalwarriors | 244 | 5–11 | 0.43–0.49 | poor: outlined colour sprites; Otsu leaves noise, only the silhouette is clear |
| biomes, walls, floors, world-tiles (textures) | 300+ | 3–6 | 0.54–0.70 | not needed by the wireframe view; dithered they become noise |

## Conclusion

Suitable for a monochrome UI: frames/frames2 (window borders), compass letters, digits, arrows/nav buttons,
minimap symbols, hearts, simple icons, keys, potions — about 300 tiles, either as plain threshold or as silhouette
(alpha mask). They need a per-tile choice of method (threshold value, silhouette, or "dark outline off"); no single
automatic rule works for all. Not suitable without redrawing: filled panels (ui 8–97 group), colour sprites
(monsters, portraits), textures. For monsters in the wireframe view only the silhouette (alpha) or a hand-made
1-bit version works; the dark outline that carries these sprites disappears on a black background.
Colour per attribute cell (white / light grey / dark grey, W5 palette) can bring back one tone level per 8-px cell.
