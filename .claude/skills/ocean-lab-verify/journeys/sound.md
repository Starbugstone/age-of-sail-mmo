# Journey: sound recordings, gesture start, buses, mute, fallback and credits

**Run:** `$S/run.sh journeys -g 'sound|audio'` (about 1–2 min).
**Unit side:** `npm test` runs `apps/ocean-lab/src/audioAssets.test.ts` (files on disk = manifest, all
credited in `docs/provenance/audio.md`, total < 4 MB), `packages/audio/src/levels.test.ts` (mix) and
`packages/audio/src/boil.test.ts` (which boil is heard, the splash gate). The tuna boil's own sound journey is in
[wildlife](wildlife.md#tuna-boil-sound).

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open `/?diag=1&quality=low` | ready, no console error; diagnostics says sound "starts with your first click or key" |
| 2 | In the page, fetch every file of `SAILING_SOUNDS` and decode it with an `OfflineAudioContext` | HTTP 200, decodes, peak 0.02–1, loops last `trim.duration − seamSec` ± 0.1 s |
| 3 | Focus `diag-ambient`, press ArrowLeft (a real key gesture) | `__aosLab.audio.recordings` = `ready`, `loaded` = manifest length, ambient bus 0.95 |
| 4 | Open Help and click Sound credits | dialog `sound-credits` lists every file name and one Freesound link per source; `boil.mp3` and `fish-splash-1…3.mp3` each decoded (> 1 s) and listed once, with adviseme333, paulprit and a link to each of their four sound pages; Close and Escape return focus to Sound credits in Help |

**Output** (`-g audio`, `journeys-sea.spec.ts`): an init script wraps `AudioContext` and taps every
node the app connects to the speakers with an `AnalyserNode` (test-side; no app hook).

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open `/?quality=low&diag=1&sea=rough&windKn=20`, 10 frames, no input | no `AudioContext` created; `audio.recordings` = `off` |
| 2 | Focus `diag-ambient`, press ArrowLeft (a canvas click would also set a waypoint) | exactly one `AudioContext`, `running`; recordings `ready`; output RMS > 0.002 |
| 3 | Open Help, click "Sound on" | button reads "Sound off", `aria-pressed=true`, `audio.muted`; RMS < 0.0005 |
| 4 | Click "Sound off", Escape closes Help | audible again |
| 5 | `diag-ambient` and `diag-effects` to 0 (real input) | state 0/0; RMS < 0.0005; ambient back to 1 → audible |

Calibration: (2026-12-07) with `setMuted` no longer touching the master gain, step 3 failed (muted RMS 0.046). Passes on the real code.

Chromium's headless audio runs without a device (the context reaches `running` and renders), so
this proves loading, decoding, gesture start and the gain graph, not how the mix sounds.
Listening checks (by a person): loop seams, relative levels across calm/breeze/rough/storm, gull and
thunder frequency, creak and canvas variety.

**Fallback** (`-g "sound fallback"`): every `assets/audio/*.mp3` is served as garbage; after a key
gesture `audio.recordings` = `failed`, diagnostics says "synthesised fallback", one console warning
per file, no console error, and the simulation still steps and renders. By hand: devtools request
blocking on `assets/audio/*` gives the same result plus the browser's own "failed to load" errors.
