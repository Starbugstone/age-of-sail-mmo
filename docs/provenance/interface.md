# Interface fonts, textures and pictures

Files in `frontend/apps/ocean-lab/public/assets/ui`. The [look](../navigation-and-hud.md#the-look) says where each is used.

| File | Source | Licence |
| --- | --- | --- |
| `libre-caslon-text.woff2` | Libre Caslon Text, by Impallari Type, from Google Fonts | SIL Open Font License 1.1 |
| `alegreya-sans-medium.woff2`, `alegreya-sans-bold.woff2` | Alegreya Sans, by Juan Pablo del Peral for Huerta Tipográfica, from Google Fonts | SIL Open Font License 1.1 |
| `OFL.txt` | The licence text and both copyright notices | |
| `wood.webp`, `paper.webp` | Original. Drawn from seeded noise by `tools/ui/make-textures.mjs`, then encoded with ffmpeg | Project artwork |
| `sunset.webp`, `night.webp` | Project concept art, `docs/concept-art`, scaled and encoded with ffmpeg | As the concept art |

`tools/ui/subset-fonts.mjs` cuts the fonts to the Latin characters the game writes. In Alegreya Sans it also makes the lining, equal-width figures the default ones, so prices line up in columns without a font feature. Icons (`packages/ui/src/icons.ts`), frames and the captain's portrait are original vector drawings.
