# Journey: sound recordings, fallback and credits

**Run:** `$S/run.sh journeys -g sound` (about 15–30 s).
**Unit side:** `npm test` runs `apps/ocean-lab/src/audioAssets.test.ts` (files on disk = manifest, all
credited in `docs/provenance/audio.md`, total < 4 MB) and `packages/audio/src/levels.test.ts` (mix).

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open `/?diag=1&quality=low` | ready, no console error; diagnostics says sound "starts with your first click or key" |
| 2 | In the page, fetch every file of `SAILING_SOUNDS` and decode it with an `OfflineAudioContext` | HTTP 200, decodes, peak 0.02–1, loops last `trim.duration − seamSec` ± 0.1 s |
| 3 | Focus `diag-ambient`, press ArrowLeft (a real key gesture) | `__aosLab.audio.recordings` = `ready`, `loaded` = manifest length, ambient bus 0.95 |
| 4 | Open Help and click Sound credits | dialog `sound-credits` lists every file name and one Freesound link per source; Close and Escape return focus to Sound credits in Help |

Headless Chromium has no audio device, so this proves loading, decoding and wiring, not the mix.
Listening checks (by a person): loop seams, relative levels across calm/breeze/rough/storm, gull and
thunder frequency, creak and canvas variety.

**Fallback** (`-g "sound fallback"`): every `assets/audio/*.mp3` is served as garbage; after a key
gesture `audio.recordings` = `failed`, diagnostics says "synthesised fallback", one console warning
per file, no console error, and the simulation still steps and renders. By hand: devtools request
blocking on `assets/audio/*` gives the same result plus the browser's own "failed to load" errors.
