# Asset provenance: audio

Sound follows the game-audio rules of the `media-tooling` skill: only CC0 or CC-BY (with attribution) recordings, each one reproducible by a prepare script that downloads the source and applies the documented ffmpeg filters, and credited here.

## How the files are made

- One data file, [`frontend/packages/audio/src/sounds.ts`](../../frontend/packages/audio/src/sounds.ts), lists every source (title, author, page, licence, download URL, SHA-256) and every shipped file (trim, filters, loudness target, seam or fades, encoding). The prepare script, the Web Audio engine and the in-lab **Sound credits** dialog all read it.
- [`tools/audio/prepare-sailing-audio.mjs`](../../tools/audio/prepare-sailing-audio.mjs) rebuilds the files into `frontend/apps/ocean-lab/public/assets/audio/`:
  `FFMPEG=/path/to/ffmpeg node tools/audio/prepare-sailing-audio.mjs [file ...]` (Node 24, an ffmpeg with libmp3lame and loudnorm). It downloads each credited source, warns if its SHA-256 changed, trims, filters, normalises with two-pass linear `loudnorm` (loops -22…-30 LUFS, true peak -2 dBTP; one-shots -21…-27 LUFS, -3 dBTP), folds the loop tail into the head with an equal-power cross-fade (loops) or fades in and out (one-shots), and encodes CBR MP3 at 44.1 kHz.
- `frontend/apps/ocean-lab/src/audioAssets.test.ts` fails if a file is missing, unlisted, not credited here, or the set exceeds 4.5 MiB. The `sound` journey (`e2e/journeys.spec.ts`) decodes every file in Chromium and opens the credits dialog.
- The 58 MP3 files occupy 4,620,096 bytes (4.41 MiB). On a voyage the 446,679 bytes for [weather and the coast](#weather-and-the-coast) load only when first wanted. The ambience engine skips MP3 priming or padding left in the decoded buffer (`loopBounds` in `seaAudio.ts`) so loops stay seamless. Sea, bow wash, surf and tuna boil use 96 kbps stereo. Wind, market, windlass and most short effects use 64 kbps mono.

## Kraken water

These six stereo cuts use three [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) field recordings, checked on 2026-12-20. The game loads their 204,220 bytes at 128 kbps only for a Kraken scene or the sound lab. Times are offsets in the original recordings. Loudness is measured after encoding.

| Clip | Recording and recordist | Source time (s) | LUFS |
| --- | --- | ---: | ---: |
| `kraken-breaker.mp3` | [Waves crashing into sea wall, Freshwater Bay, Isle of Wight](https://freesound.org/people/richwise/sounds/847909/) by richwise | 60.78–62.98 | −21.3 |
| `kraken-curl.mp3` | Same sea wall, richwise | 31.07–33.20 | −22.3 |
| `kraken-thump.mp3` | [Storm spray at Irving Nature Park](https://freesound.org/people/TRP/sounds/574542/) by TRP | 41.26–42.47 | −23.4 |
| `kraken-spray.mp3` | Same storm, TRP | 4.52–6.75 | −21.9 |
| `kraken-surge.mp3` | [Crashing Waves into Rocks 1](https://freesound.org/people/amholma/sounds/376799/) by Andrew Holman (amholma) | 19.06–21.42 | −22.3 |
| `kraken-foam.mp3` | Same recording, Sound Effects by Andrew Holman | 0.53–2.73 | −22.1 |

On contact the low pressure peak and the seawall breaker start together. The higher spray follows 80 ms later at normal speed. The hook's return triggers a lighter crest, keyed to its live crossing after a hold. The surfacing roll and the dive each have their own mix. All follow the pass speed, distance and effects level. The anchor and cannon splashes stay separate.

## Kraken voice

The six clips below use five [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) recordings, checked on 2026-12-19. They occupy 149,160 bytes at 96 kbps mono. The table gives source times and measured loudness after encoding. The manifest records each source checksum, filter and fade.

| Clip | Recording and recordist | Source time (s) | LUFS |
| --- | --- | ---: | ---: |
| `kraken-throat.mp3` | [Creature Throat Growl 1_3](https://freesound.org/people/Joao_Janz/sounds/483823/) by Joao_Janz | 0–1.40 | −21.4 |
| `kraken-rattle.mp3` | [Voice_Monster_Rattle_Mono.wav](https://freesound.org/people/Nox_Sound/sounds/496080/) by Nox_Sound | 3.80–6.46 | −22.4 |
| `kraken-cry.mp3` | [Screeching Inhale Pack 01](https://freesound.org/people/FuzzyTuesday/sounds/737561/) by FuzzyTuesday | 27.72–29.86 | −21.4 |
| `kraken-inhale.mp3` | [Screeching Inhale Pack 01](https://freesound.org/people/FuzzyTuesday/sounds/737561/) by FuzzyTuesday | 9.10–11.21 | −21.4 |
| `kraken-bark.mp3` | [Lobo Marino Grunendo - Growling Sea Lion](https://freesound.org/people/Diim_1/sounds/849186/) by Diim_1 | 0.70–2.88 | −22.4 |
| `kraken-rasp.mp3` | [Macaw Screech](https://freesound.org/people/loganzsound/sounds/875521/) by loganzsound | 0–1.56 | −23.4 |

The rising call layers a rattle, a low growl and a slowed sea lion bark. A different breath leads each attack, with a slowed macaw rasp near the peak. The [mix](../../frontend/packages/audio/src/combat.ts) leaves a gap for the sound of the slap or grab. Playback speeds up with the attack and falls away as the brig sails clear. The effects volume and master mute apply.

The fight and sighting prefetch these six clips. Ordinary voyages and the gun range skip them. The sound lab loads every recording for its decode and credit checks.

The practice speaker follows the browser's playback state. If the browser suspends audio, the next tap or keyboard activation can resume it. Tab, Escape and modifier keys leave the speaker alone. When the enabling gesture coincides with a call, ready layers play immediately. A layer decoded within 250 ms can join once at the matching point in its recording, so the breath still ends before impact. Muting or leaving practice cancels any pending layers.

## Boarding

[**Crowd Shouting/Speaking Ambience**](https://opengameart.org/content/crowd-shoutingspeaking-ambience) by [StarNinjas](https://opengameart.org/users/starninjas), [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). `boarding.mp3` uses seconds 3–13, high and low cuts, −19 LUFS and mono 96 kbps. The effects mix layers different passages with the credited chain, windlass, cloth, oar, wood and water recordings for grappling, crossing, the struggle and each result.

## Pursuit music

[**Pirate Indenture**](https://opengameart.org/content/pirate-indenture) by Eldritch Grim, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The composer’s 14.49 s stereo WAV loop is normalised to −19 LUFS with 2 ms edge fades and encoded as `combat.mp3` at 160 kbps. Web Audio fades it in during pursuit and releases it on escape, defeat, victory or pause. Ambient volume and master mute apply.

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

## Tuna boil

The churning water of a feeding shoal and the splash of a fish falling back in. Found with Freesound's CC0 filter; the [Creative Commons 0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) dedication was confirmed on each sound's own page on 2026-12-09. No recording of a tuna boil at sea was found under a licence we can ship: the churn is water thrashed by hand, and the splashes are freshwater fish.

| File and recording | Recordist | Source and licence | Edits | Source SHA-256 |
| --- | --- | --- | --- | --- |
| `boil.mp3` · frantic splashing | adviseme333 | https://freesound.org/people/adviseme333/sounds/679403/ · CC0 1.0 | 15.2–25.8 s (the heaviest stretch), 150–10000 Hz, -26 LUFS, 1.6 s seam cross-fade | `ed40a55fec2e13873afb682888d6d914a015196628169c97c2641b37a6c9ddc7` |
| `fish-splash-1.mp3` · Fish Jumping Splash 1.wav | paulprit | https://freesound.org/people/paulprit/sounds/507092/ · CC0 1.0 | 0.15–2.35 s, 120–9000 Hz, -24 LUFS, fades 0.01/0.4 s | `19bc2418b81839f41d5d35e98f1b9d514cd91774a2164be77fcf79e7803c5d0a` |
| `fish-splash-2.mp3` · Fish Jumping Splash 2.wav | paulprit | https://freesound.org/people/paulprit/sounds/507091/ · CC0 1.0 | 0.95–2.35 s (the first landing), 120–9000 Hz, -24 LUFS, fades 0.01/0.35 s | `f0ef515427c62c2fb6d80ba466f9ed5f4ff4cdcfe4e89b01312f67951cb12a1f` |
| `fish-splash-3.mp3` · Fish Splashing Release 1.wav | paulprit | https://freesound.org/people/paulprit/sounds/507094/ · CC0 1.0 | 0.15–1.85 s, 120–9000 Hz, -24 LUFS, fades 0.01/0.3 s | `019b9fd64d205d0d3a88c1eb6dae84d8e22efb9a343d2d85036ec1337b1a83bf` |

The boil is heard only while it is drawn ([wildlife §9.8](../wildlife.md#98-the-tuna-boil)). The gulls over it are the `gull-*.mp3` calls above.

`StormAtSea.mp3` is described by its uploader as "a combination of wind and water sounds to simulate a storm at sea"; we rely on the uploader's CC0 dedication for its components.

## Weather and the coast

Rain on deck, crickets on a warm night, church bells and far dogs. The licence was confirmed on each sound's own page on 2026-12-23. The rain is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) and its recordist, GregorQuendel, must stay credited here and in the game's **Sound credits**. The others are [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). The manifest holds each source checksum.

| Recording | Recordist | Source | Licence |
| --- | --- | --- | --- |
| Rain falling on a wooden roof.wav | GregorQuendel | https://freesound.org/people/GregorQuendel/sounds/578730/ | CC BY 4.0 |
| Crickets Orchestra.flac (Mljet, Croatia) | Znalac | https://freesound.org/people/Znalac/sounds/163697/ | CC0 1.0 |
| Dogs barking far with echo in a small village at night | felix.blume | https://freesound.org/people/felix.blume/sounds/705299/ | CC0 1.0 |
| Church bells in Napoli Italy | YannSauvin | https://freesound.org/people/YannSauvin/sounds/782970/ | CC0 1.0 |
| Italian church bell close up no background noise.WAV (Palermo) | Paul368 | https://freesound.org/people/Paul368/sounds/369678/ | CC0 1.0 |

| File | Source time (s) | Edits | Duration | Loudness |
| --- | ---: | --- | ---: | ---: |
| `rain.mp3` | 9.6–24.1 | 180–9500 Hz, 2.5 s seam cross-fade, stereo 96 kbps | 12.0 s | -26.7 LUFS |
| `insects.mp3` | 20.0–32.5 | 1900–8500 Hz, which removes the surf under the crickets, 2.5 s seam cross-fade, mono 64 kbps | 10.0 s | -30.5 LUFS |
| `bell-1.mp3` | 9.4–19.6 (Naples) | 180–2600 Hz, fades 0.6/3.5 s, mono 64 kbps | 10.2 s | -25.2 LUFS |
| `bell-2.mp3` | 87.5–97.0 (Palermo) | 180–2600 Hz, fades 0.6/3.5 s, mono 64 kbps | 9.5 s | -26.5 LUFS |
| `dog-1.mp3` | 112.7–115.3 | 220–2800 Hz, fades 0.05/0.5 s, mono 64 kbps | 2.6 s | -27.4 LUFS |
| `dog-2.mp3` | 119.2–121.9 | as `dog-1.mp3` | 2.7 s | -27.4 LUFS |
| `dog-3.mp3` | 129.7–132.0 | as `dog-1.mp3` | 2.3 s | -27.4 LUFS |

The engine was rendered offline on 2026-12-23 at full volume through 126 seconds of changing conditions. Nobody has judged the mix by ear.

| Passage | Loudness | Highest peak |
| --- | ---: | ---: |
| Light air, running | -28.9 LUFS | -9.7 dBFS |
| Breeze, beating | -23.6 LUFS | -6.3 dBFS |
| Storm with rain and a strike 1.2 km off | -18.1 LUFS | -3.8 dBFS |
| Coming up to a town by day | -25.1 LUFS | -6.7 dBFS |
| At rest off a town on a July night | -23.7 LUFS | -5.8 dBFS |
| Whale and dolphins alongside | -27.1 LUFS | -6.9 dBFS |

No sample step stood more than 14 times above the sound within 10 ms of it, which is how a click would show. The thunder began 3.5 s after its flash.

The breath of a whale or a dolphin is synthesised from filtered noise. No recording of a blow was looked for.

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
| `boil.mp3` | boil | frantic splashing (adviseme333) | 15.2–25.8 s of the source; the heaviest stretch of hand-thrashed water, for the churn of a feeding shoal; rumble trimmed; normalised to -26 LUFS; 1.6 s seam cross-fade for looping; stereo 96 kbps MP3 | 9.00 s | -26.4 LUFS |
| `fish-splash-1.mp3` | fish-splash | Fish Jumping Splash 1.wav (paulprit) | 0.15–2.35 s of the source; one fish leaping and falling back, band-limited; normalised to -24 LUFS; fades 0.01/0.4 s; mono 64 kbps MP3 | 2.20 s | -24.7 LUFS |
| `fish-splash-2.mp3` | fish-splash | Fish Jumping Splash 2.wav (paulprit) | 0.95–2.35 s of the source; the first landing of a jumping fish, band-limited; normalised to -24 LUFS; fades 0.01/0.35 s; mono 64 kbps MP3 | 1.40 s | -25.1 LUFS |
| `fish-splash-3.mp3` | fish-splash | Fish Splashing Release 1.wav (paulprit) | 0.15–1.85 s of the source; a fish thrashing at the surface, band-limited; normalised to -24 LUFS; fades 0.01/0.3 s; mono 64 kbps MP3 | 1.70 s | -24.4 LUFS |

## Procedural fallback

| Asset | Path | Author / tool | Source | Licence | Notes |
| --- | --- | --- | --- | --- | --- |
| Procedural sailing ambience (wind, sea wash, bow wash, surf, canvas, hull creaks, tuna boil churn) | `frontend/packages/audio/src/seaAudio.ts` | Generated at runtime by this project (Web Audio noise and oscillators) | Original code | Project code (licence not yet chosen) | Plays before the recordings decode and for any layer whose file fails to load. |


### Bow wash in a swell

The [mix](../../frontend/packages/audio/src/levels.ts) uses the existing Pfannkuchn recording and the same gain envelope on its procedural substitute. On Medium and High, the [bow sample](../../frontend/packages/ocean/src/ocean.ts) already used for spray also measures the slope ahead and the recent rise at the stem. A rising face adds up to 18% to the speed and distance gain, with a 0.2 s time constant. The lift diminishes as the bow clears the water. A stationary hull has no bow wash.

The extra gain drops out on Low, with reduced motion, while paused or after a reset. Hiding the page also mutes the master bus. No extra sample, sound file, playback voice or network request is needed.

### Pirate encounters

The [combat mix](../../frontend/packages/audio/src/combat.ts) layers short sections of the existing CC0 recordings. Thunder by richwise and mikala_oidua supplies the low report, with zembacraftworks’ canvas snap at the front. The ram layers laft2k’s creaking wood, craigsmith’s ship groan and deadrobotmusic’s splash. Playback offsets, pitch, levels and envelopes are set in the mix. All layers pass through the effects bus and master mute. This adds no new downloads.

## Towns

[**S13-06 Crowd walla at outdoor farmers’ market**](https://freesound.org/people/craigsmith/sounds/675026/) by craigsmith, [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/). `market.mp3` uses seconds 10–54 of the HQ preview, band-limited to 170–4200 Hz, normalised to −26 LUFS with a four-second equal-power overlap and encoded in mono at 64 kbps. Voices carry from the stalls by day and the inn after dark. The waterfront uses the credited light wind, calm sea, gulls and timber creaks.
