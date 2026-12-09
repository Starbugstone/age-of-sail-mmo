# Asset provenance: audio

Sound follows the game-audio rules of the `media-tooling` skill: only CC0 or CC-BY (with attribution) recordings, each one reproducible by a prepare script that downloads the source and applies the documented ffmpeg filters, and credited here.

## How the files are made

- One data file, [`frontend/packages/audio/src/sounds.ts`](../../frontend/packages/audio/src/sounds.ts), lists every source (title, author, page, licence, download URL, SHA-256) and every shipped file (trim, filters, loudness target, seam or fades, encoding). The prepare script, the Web Audio engine and the in-lab **Sound credits** dialog all read it.
- [`tools/audio/prepare-sailing-audio.mjs`](../../tools/audio/prepare-sailing-audio.mjs) rebuilds the files into `frontend/apps/ocean-lab/public/assets/audio/`:
  `FFMPEG=/path/to/ffmpeg node tools/audio/prepare-sailing-audio.mjs [file ...]` (Node 24, an ffmpeg with libmp3lame and loudnorm). It downloads each Freesound HQ preview, warns if its SHA-256 changed, trims, filters, normalises with two-pass linear `loudnorm` (loops -22…-28 LUFS, true peak -2 dBTP; one-shots -21…-26 LUFS, -3 dBTP), folds the loop tail into the head with an equal-power cross-fade (loops) or fades in and out (one-shots), and encodes CBR MP3 at 44.1 kHz.
- `frontend/apps/ocean-lab/src/audioAssets.test.ts` fails if a file is missing, unlisted, not credited here, or the set exceeds 4 MB. The `sound` journey (`e2e/journeys.spec.ts`) decodes every file in Chromium and opens the credits dialog.
- Format: MP3, because every browser's `decodeAudioData` accepts it. The ambience engine skips any MP3 priming or padding a browser leaves in the decoded buffer (`loopBounds` in `seaAudio.ts`), so loops stay seamless. Total 2.80 MiB for 32 files; loops are 96 kbps stereo (sea, bow wash, surf) or 64 kbps mono (wind and windlass), one-shots 64 kbps mono.

## Sources

The sailing ambience sources below are Freesound recordings released under [Creative Commons 0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) (public domain dedication). The licence was confirmed on each sound's own page on 2026-12-07. CC0 asks for no attribution; we credit the recordists anyway.

| Source | Author | Page | Licence | Used for |
| --- | --- | --- | --- | --- |
| rowing boat from inside.wav | Fenodyrie | https://freesound.org/people/Fenodyrie/sounds/588307/ | CC0 1.0, confirmed 2026-12-09 | `oar-stroke.mp3` |
| Sailboat, mic at the side of the boat | borralbi | https://freesound.org/people/borralbi/sounds/371169/ | CC0 1.0 | `sea-calm.mp3` |
| StormAtSea.mp3 | KevinT1001 | https://freesound.org/people/KevinT1001/sounds/170829/ | CC0 1.0 | `sea-rough.mp3` |
| R03-03-Cold Wind on Ship.wav | craigsmith | https://freesound.org/people/craigsmith/sounds/481139/ | CC0 1.0 | `wind-light.mp3` |
| Storm wind whistling through harbour boat masts.wav | dangale | https://freesound.org/people/dangale/sounds/463373/ | CC0 1.0 | `wind-strong.mp3` |
| Sailing boat, bow wave (close perspective) | Pfannkuchn | https://freesound.org/people/Pfannkuchn/sounds/360631/ | CC0 1.0 | `bow-wash.mp3` |
| Ocean waves crushing on the chilean shore. | felix.blume | https://freesound.org/people/felix.blume/sounds/155641/ | CC0 1.0 | `surf.mp3` |
| Wood Creaking.wav | laft2k | https://freesound.org/people/laft2k/sounds/397620/ | CC0 1.0 | `creak-1.mp3` … `creak-5.mp3` |
| R28-03-Large Wood Ship Creaking.wav | craigsmith | https://freesound.org/people/craigsmith/sounds/483355/ | CC0 1.0 | `groan-1.mp3`, `groan-2.mp3` |
| flag.wav | GeorgeHopkins | https://freesound.org/people/GeorgeHopkins/sounds/448975/ | CC0 1.0 | `canvas-1.mp3` … `canvas-4.mp3` |
| Canvas Dropcloth Snap 1 | zembacraftworks | https://freesound.org/people/zembacraftworks/sounds/428337/ | CC0 1.0 | `canvas-5.mp3` |
| Canvas Dropcloth Snap 2 | zembacraftworks | https://freesound.org/people/zembacraftworks/sounds/428336/ | CC0 1.0 | `canvas-6.mp3` |
| Seagulls / gaviotas clean wildtrack.WAV | Soojay | https://freesound.org/people/Soojay/sounds/462462/ | CC0 1.0 | `gull-1.mp3` … `gull-5.mp3` |
| Distant Thunder | richwise | https://freesound.org/people/richwise/sounds/361401/ | CC0 1.0 | `thunder-1.mp3` … `thunder-3.mp3` |
| Distant Thunder Clap_Gentle.wav | mikala_oidua | https://freesound.org/people/mikala_oidua/sounds/347562/ | CC0 1.0 | `thunder-4.mp3` |

`StormAtSea.mp3` is described by its uploader as "a combination of wind and water sounds to simulate a storm at sea"; we rely on the uploader's CC0 dedication for its components.

## Ground tackle

The effects bus plays a short chain run at release, water impact at entry and a hand-powered ratchet loop during weighing. Each uses the Freesound HQ MP3 from the manifest. Source licences verified on 2026-12-09.

| File and recording | Recordist | Source and licence | Edits | Source SHA-256 |
| --- | --- | --- | --- | --- |
| `anchor-run.mp3` · Anchor Chain 2.wav | Benboncan | https://freesound.org/people/Benboncan/sounds/61688/ · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 0.31–1.86 s, band-limited, -22 LUFS, faded tail | `552301fa7227d04db73e56a7fb0af2cd70b47b88ef5584d4faabe4d394f18215` |
| `anchor-splash.mp3` · Rock Splash 7 | deadrobotmusic | https://freesound.org/people/deadrobotmusic/sounds/609950/ · [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) | Band-limited, -21 LUFS, short fades | `8ec867e609e639b50dad4fb948aa2c3897061f730b2d4aad6e48902438e2bbfb` |
| `windlass.mp3` · Hand Winch, Double Ratchet.wav | Benboncan | https://freesound.org/people/Benboncan/sounds/69158/ · [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | 0.45–4.00 s, band-limited, -22 LUFS, 0.22 s seam crossfade | `1949aecb4626366e3bff7dfbb0bddba2b9ce3cb19fd414827aabe344195a90af` |

## Files

All in `frontend/apps/ocean-lab/public/assets/audio/`. Integrated loudness and duration are measured on the shipped file (`ebur128`).

| File | Layer | Source | Edits | Duration | Loudness |
| --- | --- | --- | --- | --- | --- |
| `sea-calm.mp3` | sea-calm | Sailboat, mic at the side of the boat (borralbi) | 6–44 s of the source; water along the side of a yacht at sea; rumble and top end trimmed; normalised to -26 LUFS; 3 s seam cross-fade for looping; stereo 96 kbps MP3 | 35.00 s | -26.2 LUFS |
| `sea-rough.mp3` | sea-rough | StormAtSea.mp3 (KevinT1001) | 43–79 s of the source; steady stretch without the louder crashes; sub-bass trimmed; normalised to -26 LUFS; 3 s seam cross-fade for looping; stereo 96 kbps MP3 | 33.00 s | -26.4 LUFS |
| `wind-light.mp3` | wind-light | R03-03-Cold Wind on Ship.wav (craigsmith) | 0.5–26.5 s of the source; low-passed to a soft breeze in the rigging; normalised to -28 LUFS; 3 s seam cross-fade for looping; mono 64 kbps MP3 | 23.00 s | -28.6 LUFS |
| `wind-strong.mp3` | wind-strong | Storm wind whistling through harbour boat masts.wav (dangale) | 6–48 s of the source; whistling rigging with one gust; rumble trimmed; normalised to -26 LUFS; 4 s seam cross-fade for looping; mono 64 kbps MP3 | 38.00 s | -29.3 LUFS |
| `bow-wash.mp3` | bow-wash | Sailing boat, bow wave (close perspective) (Pfannkuchn) | 5–37 s of the source; steady bow wave; rumble trimmed; normalised to -27 LUFS; 2 s seam cross-fade for looping; stereo 96 kbps MP3 | 30.00 s | -26.9 LUFS |
| `surf.mp3` | surf | Ocean waves crushing on the chilean shore. (felix.blume) | 22–60.6 s of the source; waves breaking on rocks, cut between two quiet troughs; normalised to -25 LUFS; 3 s seam cross-fade for looping; stereo 96 kbps MP3 | 35.60 s | -25.1 LUFS |
| `oar-stroke.mp3` | oars | rowing boat from inside.wav (Fenodyrie) | 9.34–10.50 s, 85–6900 Hz, mono 64 kbps, 35 ms entry and 150 ms release | 1.16 s | -29.7 LUFS |
| `creak-1.mp3` | creak | Wood Creaking.wav (laft2k) | 3.1–4.8 s of the source; single creak, band-limited; normalised to -24 LUFS; fades 0.02/0.3 s; mono 64 kbps MP3 | 1.70 s | -24.4 LUFS |
| `creak-2.mp3` | creak | Wood Creaking.wav (laft2k) | 16.3–18.3 s of the source; single creak, band-limited; normalised to -24 LUFS; fades 0.02/0.3 s; mono 64 kbps MP3 | 2.00 s | -24.5 LUFS |
| `creak-3.mp3` | creak | Wood Creaking.wav (laft2k) | 31.3–33.3 s of the source; single creak, band-limited; normalised to -24 LUFS; fades 0.02/0.3 s; mono 64 kbps MP3 | 2.00 s | -24.5 LUFS |
| `creak-4.mp3` | creak | Wood Creaking.wav (laft2k) | 35.1–36.5 s of the source; single creak, band-limited; normalised to -24 LUFS; fades 0.02/0.25 s; mono 64 kbps MP3 | 1.40 s | -24.5 LUFS |
| `creak-5.mp3` | creak | Wood Creaking.wav (laft2k) | 55.4–57.2 s of the source; single creak, band-limited; normalised to -24 LUFS; fades 0.02/0.3 s; mono 64 kbps MP3 | 1.80 s | -24.5 LUFS |
| `groan-1.mp3` | creak-heavy | R28-03-Large Wood Ship Creaking.wav (craigsmith) | 7–9.5 s of the source; heavy hull groan for rough seas; normalised to -25 LUFS; fades 0.25/0.6 s; mono 64 kbps MP3 | 2.50 s | -26.2 LUFS |
| `groan-2.mp3` | creak-heavy | R28-03-Large Wood Ship Creaking.wav (craigsmith) | 41–43.5 s of the source; heavy hull groan for rough seas; normalised to -25 LUFS; fades 0.25/0.6 s; mono 64 kbps MP3 | 2.50 s | -26.0 LUFS |
| `canvas-1.mp3` | canvas | flag.wav (GeorgeHopkins) | 0.85–1.7 s of the source; one flap, pitched down 18% to sound like heavier sailcloth; normalised to -24 LUFS; fades 0.01/0.2 s; mono 64 kbps MP3 | 1.03 s | -27.6 LUFS |
| `canvas-2.mp3` | canvas | flag.wav (GeorgeHopkins) | 1.85–2.55 s of the source; one flap, pitched down 18% to sound like heavier sailcloth; normalised to -24 LUFS; fades 0.01/0.2 s; mono 64 kbps MP3 | 0.85 s | -27.1 LUFS |
| `canvas-3.mp3` | canvas | flag.wav (GeorgeHopkins) | 9.1–10.05 s of the source; one flap, pitched down 18% to sound like heavier sailcloth; normalised to -24 LUFS; fades 0.01/0.2 s; mono 64 kbps MP3 | 1.15 s | -24.8 LUFS |
| `canvas-4.mp3` | canvas | flag.wav (GeorgeHopkins) | 14.95–16.05 s of the source; one flap, pitched down 18% to sound like heavier sailcloth; normalised to -24 LUFS; fades 0.01/0.25 s; mono 64 kbps MP3 | 1.34 s | -24.8 LUFS |
| `canvas-5.mp3` | canvas | Canvas Dropcloth Snap 1 (zembacraftworks) | canvas snap, pitched down 15%; normalised to -24 LUFS; fades 0.005/0.15 s; mono 64 kbps MP3 | 0.98 s | -24.4 LUFS |
| `canvas-6.mp3` | canvas | Canvas Dropcloth Snap 2 (zembacraftworks) | canvas snap, pitched down 15%; normalised to -24 LUFS; fades 0.005/0.15 s; mono 64 kbps MP3 | 0.75 s | -24.4 LUFS |
| `gull-1.mp3` | gull | Seagulls / gaviotas clean wildtrack.WAV (Soojay) | 4.55–5.9 s of the source; a few calls from the wildtrack, band-limited; normalised to -26 LUFS; fades 0.05/0.4 s; mono 64 kbps MP3 | 1.35 s | -28.0 LUFS |
| `gull-2.mp3` | gull | Seagulls / gaviotas clean wildtrack.WAV (Soojay) | 5.9–7.5 s of the source; a few calls from the wildtrack, band-limited; normalised to -26 LUFS; fades 0.05/0.3 s; mono 64 kbps MP3 | 1.60 s | -28.5 LUFS |
| `gull-3.mp3` | gull | Seagulls / gaviotas clean wildtrack.WAV (Soojay) | 7.75–9.35 s of the source; a few calls from the wildtrack, band-limited; normalised to -26 LUFS; fades 0.05/0.3 s; mono 64 kbps MP3 | 1.60 s | -28.2 LUFS |
| `gull-4.mp3` | gull | Seagulls / gaviotas clean wildtrack.WAV (Soojay) | 24.45–26.15 s of the source; a few calls from the wildtrack, band-limited; normalised to -26 LUFS; fades 0.05/0.3 s; mono 64 kbps MP3 | 1.70 s | -30.2 LUFS |
| `gull-5.mp3` | gull | Seagulls / gaviotas clean wildtrack.WAV (Soojay) | 50.5–52 s of the source; a few calls from the wildtrack, band-limited; normalised to -26 LUFS; fades 0.05/0.3 s; mono 64 kbps MP3 | 1.50 s | -30.4 LUFS |
| `thunder-1.mp3` | thunder | Distant Thunder (richwise) | 91.4–107.9 s of the source; one distant rumble; normalised to -21 LUFS; fades 0.3/4 s; mono 64 kbps MP3 | 16.50 s | -21.3 LUFS |
| `thunder-2.mp3` | thunder | Distant Thunder (richwise) | 230.4–246.7 s of the source; one distant rumble; normalised to -21 LUFS; fades 0.3/4 s; mono 64 kbps MP3 | 16.30 s | -21.2 LUFS |
| `thunder-3.mp3` | thunder | Distant Thunder (richwise) | 317.4–337.6 s of the source; one distant rumble; normalised to -21 LUFS; fades 0.3/5 s; mono 64 kbps MP3 | 20.20 s | -21.3 LUFS |
| `thunder-4.mp3` | thunder | Distant Thunder Clap_Gentle.wav (mikala_oidua) | 0.46–15.16 s of the source; distant clap and rumble; normalised to -21 LUFS; fades 0.2/4 s; mono 64 kbps MP3 | 14.70 s | -21.9 LUFS |

## Procedural fallback

| Asset | Path | Author / tool | Source | Licence | Notes |
| --- | --- | --- | --- | --- | --- |
| Procedural sailing ambience (wind, sea wash, bow wash, surf, canvas, hull creaks) | `frontend/packages/audio/src/seaAudio.ts` | Generated at runtime by this project (Web Audio noise and oscillators) | Original code | Project code (licence not yet chosen) | Plays before the recordings decode and for any layer whose file fails to load. |
