# Journey: sound recordings, gesture start, buses, mute, fallback and credits

**Run:** `$S/run.sh journeys -g 'sound|audio'` (about 2–3 min; 5 tests, one of them the tuna boil's).
**Unit side:** `npm test` runs `apps/ocean-lab/src/audioAssets.test.ts` (files on disk = manifest, all
credited in `docs/provenance/audio.md`, total < 4.5 MiB: 58 files, 4.41 MiB on 2026-12-23), `packages/audio/src/levels.test.ts` (mix, and the gulls' calls: none with no gull drawn, shore and boil as before),
`packages/wildlife-view/src/motion/motion.test.ts` (which of the ship's gulls are counted as heard) and
`packages/audio/src/boil.test.ts` (which boil is heard, the splash gate). The tuna boil's own sound journey is in
[wildlife](wildlife.md#tuna-boil-sound).

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open `/?diag=1&quality=low` | ready, no console error; diagnostics says sound "starts with your first click or key" |
| 2 | In the page, fetch every file of `SAILING_SOUNDS` and decode it with an `OfflineAudioContext` | HTTP 200, decodes, peak 0.02–1, loops last `trim.duration − seamSec` ± 0.1 s, one-shots last more than 0.3 s |
| 3 | Focus `diag-ambient`, press ArrowLeft (a real key gesture) | `__aosLab.audio.recordings` = `ready`, `loaded` = manifest length, ambient bus 0.95 |
| 4 | Open Help and click Sound credits; press S and click the canvas behind it | dialog `sound-credits` lists every file name and source links for Freesound and both OpenGameArt entries including Eldritch Grim (CC BY licence links go to creativecommons.org and are not counted); `boil.mp3` and `fish-splash-1…3.mp3` each decoded (> 1 s) and listed once, with adviseme333, paulprit and a link to each of their four sound pages; S and the click change neither sails nor waypoint; Close and Escape return focus to Sound credits in Help |
| 5 | `setAnchor(true)`, `setAnchor(false)`, `row(true)`, then `row(false)` | `anchor-run.mp3`, `anchor-splash.mp3`, `windlass.mp3` (looped, then stopped) and `oar-stroke.mp3` each play; the first oar stroke waits out the 5 s sweep run-out |

**Output** (`-g audio`, `journeys-sea.spec.ts`): an init script wraps `AudioContext` and taps every
node the app connects to the speakers with an `AnalyserNode` (test-side; no app hook).

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open `/?quality=low&diag=1&sea=rough&windKn=20`, 10 frames, no input | no `AudioContext` created; `audio.recordings` = `off` |
| 2 | Focus `diag-ambient`, press ArrowLeft (a canvas click would also set a waypoint) | exactly one `AudioContext`, `running`; recordings `ready`; output RMS > 0.002 |
| 3 | Open Help, click "Sound on" | button reads "Sound off", `aria-pressed=true`, `audio.muted`; RMS < 0.0005 |
| 4 | Click "Sound off", Escape closes Help | audible again |
| 5 | `diag-ambient` and `diag-effects` to 0 (real input) | state 0/0; RMS < 0.0005; ambient back to 1 → audible |

## Sound of the Mediterranean game

The journeys above run on the island fixture. The game has its own controls in the Sailing menu under Settings:
the **Mute sound** checkbox and one slider for each level (`atlas/SailingInstruments.vue`, `atlas/useSound.ts`).
`$S/unit.sh useSound shoreLife audioAssets` covers them: the mix at the first gesture, a slider that previews
while dragged and saves once when let go, levels kept on a town mute and after a reload, and a page-only mix for
guests. That signed-in settings follow the account to another browser is an online test
(`make journeys-online E2E_ARGS="-g 'sound preferences'"`). The game's `inspect()` has no audio, so what is
heard is judged by ear.

## The ship's gulls

`-g "ship's own gulls"` (`journeys-sea.spec.ts`). The gulls in company call while they are drawn
(docs/wildlife.md §9.10). `inspect().audio` gives `gullRate` (calls a second before the engine's gap
between calls), `gullCalls` (played since the start) and `gullRecordings` (decoded).

| # | Action | Expected |
| --- | --- | --- |
| 1 | Open `/?paused=1&diag=1&quality=medium&season=summer&hour=12&sea=breeze&t=100&x=1060&z=-420&heading=180&sails=full&windFrom=20&windKn=8.5&zoom=0.22` | `gullRate` 0: no sound before a gesture |
| 2 | Focus `diag-ambient`, press ArrowLeft; `step(0.5)`, two frames | recordings `ready`, `running`; `gullRecordings` 5, `boil.level` 0, `gullRate` 0.12–0.4 (0.3 measured: six gulls within 60 m, 600 m off the coast, where the shore adds nothing) |
| 3 | `setEnvironment({hour: 1})`, step, frames; then `{hour: 12}` | `gullRate` exactly 0 at night (no gull is drawn), back to step 2's value at noon |
| 4 | Twenty `step(0.5)` to gather way (> 3 kn); `resume()`; wait for two more `gullCalls` (60 s at most); `pause()` | two calls played; she has sailed south at over 3 kn; `gullRate` still > 0.12; no more calls than one per 2.6 s |
| 5 | `setEnvironment({sea: 'storm'})`, step, frames | `gullRate` 0 |

Pitfalls: the gulls leave a kilometre from land (on this course after about 60 s of sailing, at
`z` ≈ −1190) and the rate is then 0 by design: shearwaters take over and do not call. `gullRate` is
refreshed by `inspect()` from the last drawn frame, so render a frame after a change. `setEnvironment`
takes `hour` and `sea`, not the field names of `EnvironmentState`: an unknown key is ignored.

Calibration: (2026-12-07) with `setMuted` no longer touching the master gain, step 3 failed (muted RMS 0.046). Passes on the real code.

Chromium's headless audio runs without a device (the context reaches `running` and renders), so
this proves loading, decoding, gesture start, the gain graph and that gull calls are scheduled and
started, not how the mix sounds or where a call sits between the speakers.
Listening checks (by a person): loop seams, relative levels across calm/breeze/rough/storm, gull and
thunder frequency, creak and canvas variety, the anchor chain, windlass and oars. The nets reuse
`anchor-splash` (cast) and `creak-2` (haul).

**Fallback** (`-g "sound fallback"`): every `assets/audio/*.mp3` is served as garbage; after a key
gesture `audio.recordings` = `failed`, diagnostics says "synthesised fallback", one console warning
per file, no console error, and the simulation still steps and renders. By hand: devtools request
blocking on `assets/audio/*` gives the same result plus the browser's own "failed to load" errors.
