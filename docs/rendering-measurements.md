# Rendering reviews and frame-time measurements

A dated log of the water reviews and frame-time windows taken while the client was built. Each entry records the build, browser, GPU, resolution and preset it used. These are short observations on one machine at a time. They do not establish sustained performance or a frame budget on other hardware, and many predate later changes to the sea, the terrain and the Mediterranean game. The Velastra and Cala views are in the [island test fixture](island-fixture.md). The current design is in [sea rendering](sea-rendering.md). Visual review evidence is in [ocean art and rendering](provenance/ocean.md).

Record new frame-time figures with the browser, GPU, resolution and preset, as the [quality bar](client.md#quality-bar) requires.

## Water sampling guards on 28 December 2026

The current baked-sky renderer, based on `develop` at `3b60a097`, with the celestial integration in both variants. The baseline reverses only three water guards: skipping sunlight-shadow taps when their contribution is zero, skipping sediment after its existing distance fade, and reusing coincident ship-reflection taps. It is not a comparison with an older application build. Geometry, render size, effects, reflections and lighting remain the same.

Windows Chrome, ANGLE Direct3D 11 on Intel UHD Graphics 0x9BC4, High at 1920 × 1080 and DPR 1. This initial run did not record the browser version. [`performanceWaterGuards.js`](../frontend/packages/ocean/tests/performanceWaterGuards.js) freezes the scene and wall-clock animation, warms each variant for 80 frames and measures three alternating windows of 40 complete-scene GPU samples. Each window includes shadows, reflections and the baked sky's jobs after the frame. The figures below are the median of the three window medians; the change is the median of paired candidate-minus-baseline windows, with their range.

| View | Baseline GPU p50, ms | Guarded GPU p50, ms | Paired change, ms (range) |
| --- | ---: | ---: | ---: |
| Night | 65.70 | 65.66 | +0.64 (−2.95 to +3.13) |
| Day | 63.09 | 61.00 | −2.09 (−2.33 to −1.86) |
| Storm | 56.94 | 54.87 | −3.27 (−7.13 to −2.07) |
| Horizon | 69.81 | 66.01 | −3.78 (−4.79 to −1.15) |

**The host was busy with CPU checks.** These figures are indicative and need an idle-machine repeat. Night moves in both directions. The other three views favour the guarded shader in this run, but this does not establish a sustained speedup, an FPS gain or a fix for player-visible lag. GPU elapsed time can include waits between submitted work; it does not isolate shader execution or measure CPU astronomy and gameplay updates.

All unchanged-variant pixel controls matched exactly. Night, day and horizon also matched exactly between variants; storm differed by one level in one 8-bit channel. Draw counts remained 55, 51, 51 and 59 respectively, and no timer was disjoint. The [text record](provenance/current-water-20261228.csv) preserves all 960 samples, window summaries, shader hashes and the busy-host qualification. Results from the superseded `6aa9f6f0` checkout are not evidence for this renderer.

## Harbour water, surf and horizon on 25 December 2026

Production demo builds of `develop` at `150dcbdf` and of the branch, at `f296542a` for the first table and at `241616e3` for the second. Headless Edge on the Windows workstation, i7-10750H, DPR 1, ANGLE Direct3D 11. Intel is the UHD 0x9BC4, RTX the GeForce RTX 2060. In the first table both builds are open in one browser and take turns of 2.3 seconds with the other frozen: 24 turns each for the two Medium rows by day, 14 for the others. No timer result was disjoint, and the load average was under 5 before and after every row, here and in the second table. The change is the median of the differences between neighbouring turns, with the smallest and largest in brackets.

| GPU and preset | View | develop p50 / p95, ms | branch p50 / p95, ms | Change in p50, ms |
| --- | --- | ---: | ---: | ---: |
| Intel, Medium, 1920 × 1080 | Sail | 31.09 / 34.23 | 31.27 / 34.85 | +0.10 (−0.6 to +0.8, one turn +26.9) |
| Intel, Medium, 1920 × 1080 | Venice | 28.90 / 31.80 | 28.45 / 31.27 | −0.44 (−1.8 to +0.7) |
| Intel, Low, 1280 × 720 | Sail | 11.41 / 13.86 | 11.19 / 13.72 | −0.26 (−1.0 to +0.6) |
| Intel, Low, 1280 × 720 | Venice | 11.21 / 13.86 | 11.47 / 13.93 | +0.28 (−0.7 to +1.3, one turn −34.0) |
| Intel, Low, 1280 × 720 | Venice at night | 13.11 / 15.33 | 13.11 / 15.56 | +0.01 (−1.1 to +1.0) |
| RTX, High, 1920 × 1080 | Sail | 2.86 / 4.36 | 2.90 / 5.13 | +0.06 (−0.2 to +0.3) |
| RTX, High, 1920 × 1080 | Venice | 2.88 / 3.82 | 2.89 / 6.66 | +0.08 (−0.6 to +1.2) |
| RTX, High, 1920 × 1080 | Venice at night | 3.19 / 6.47 | 3.23 / 5.80 | +0.06 (−0.6 to +0.3) |

The median moves by less than 0.3 ms, or falls. The p95 of High in Venice went from 3.82 to 6.66 ms. That card changes its clock during a run, and the night row moves the other way, so this does not settle whether slow frames became more common.

Medium at night and the surf in front of a headland were measured with eight pairs of fresh pages, four turns of 1.5 seconds each. The change is the median over the pairs.

| GPU and preset | View | develop p50 / p95, ms | branch p50 / p95, ms | Change in p50, ms |
| --- | --- | ---: | ---: | ---: |
| Intel, Medium, 1920 × 1080 | Headland in surf | 35.63 / 42.28 | 35.86 / 45.20 | +0.20 (−0.21 to +1.20) |
| Intel, Medium, 1920 × 1080 | Venice at night | 31.58 / 33.46 | 30.49 / 32.35 | −1.12 (−1.22 to −0.85) |

An earlier night run had six builds in rotation on one set of pages. It read −1.11 ms with turns from −2.3 to +1.0, and a second copy of develop read +0.23 ms, so by itself it only showed no slowdown. With fresh pages all eight pairs agree. Low and High were not timed again after `f296542a`.

Medium started 2.6 ms behind and gave three things up for this:

- Painted houses on the water, about 2 ms. Only the lamps stayed.
- The long ripple in the edges of the surf, 0.7 ms.
- The search for breakers in sheltered water, and the strength of the long faces, which is now one number a frame.

**Small terms, large steps.** On this Intel chip the cost of the water does not follow the count of its operations. Two additions cost 0.7 ms, and leaving out the film over wet sand makes the night 2 ms slower. To find such steps, one page can draw every frame with a variant of the shader picked at random, so that a disturbance falls on all of them alike. Use that to compare variants, never as the final figure. With three variants in one page the night in Venice read 2.6 ms slower in seven loads out of seven, and with nine it read 1.05 ms faster. Why they differ is not known.

## The whole of 23 December 2026

Production demo builds of `6aa9f6f0` (the evening before) and of `develop` after everything merged that day, headless Edge on the Windows workstation, i7-10750H, ANGLE Direct3D 11. Each scene is loaded twice per build, in turn, and measured for five seconds after nine. Low draws 1280 × 720, the others 1920 × 1080. Medians, the two runs averaged:

| GPU and preset | Scene | Frame ms, before → after | GPU ms, before → after | CPU ms, before → after |
| --- | --- | --- | --- | --- |
| Intel UHD, Low | Venice | 16.7 → 14.0 | 14.3 → 11.6 | 3.4 → 2.9 |
| Intel UHD, Low | Under sail | 16.6 → 14.0 | 14.2 → 11.4 | 3.2 → 2.8 |
| Intel UHD, Medium | Venice | 36.5 → 30.6 | 32.5 → 26.4 | 4.2 → 3.4 |
| Intel UHD, Medium | Under sail | 36.9 → 30.1 | 33.2 → 26.6 | 4.1 → 3.4 |
| RTX 2060, High | Venice | 7.0 → 7.0 | 3.8 → 3.5 | 4.1 → 4.1 |
| RTX 2060, High | Under sail | 7.0 → 7.0 | 3.9 → 4.3 | 4.0 → 3.9 |

High is held at the display's 144 pictures a second in both builds. One run of each build on the RTX had a burst of 24 ms frames, so its GPU figures carry some noise.

**Loading.** Seven loads per build in turn after a first one, 1280 × 720. The richer coast had made the terrain worker the last thing the start waits for. Its search for the nearest shore now skips edges that cannot be nearest, with the same results bit for bit.

| GPU and preset | First paint ms, before → after | Helm ready ms: before, with the richer coast, with the quicker search |
| --- | --- | --- |
| Intel UHD, Low | 404 → 140 | 2210, 2506, 2233 |
| RTX 2060, High | 400 → 144 | 2359, 2952, 2778 |

These are short windows on one machine. They do not prove sustained play or phone performance.

## CPU time per frame on 23 December 2026

Production demo builds, headless Edge on the Windows workstation, i7-10750H, DPR 1, ANGLE Direct3D 11. Intel is the UHD 0x9BC4, RTX the GeForce RTX 2060. "After" is `3acf7835`. "Before" is the baseline of the night, `6aa9f6f0`, or develop as this work found it, `aa794742`. The two builds of a row are open in one browser and take six turns of 1.7 seconds each with the other held, the first 0.3 seconds of a turn left out. "Venice" lies at the berth, "sail" is under way. Other work kept the machine busy, so compare only within a row.

| Before | GPU and preset | View | CPU p50 before / after, ms | CPU p95 before / after, ms | GPU p50 before / after, ms |
| --- | --- | --- | ---: | ---: | ---: |
| `6aa9f6f0` | RTX, High, 1920 × 1080 | Venice | 8.8 / 8.2 | 14.3 / 13.1 | 2.75 / 2.83 |
| `6aa9f6f0` | RTX, High, 1920 × 1080 | Sail | 10.7 / 9.6 | 14.0 / 13.8 | 2.86 / 2.93 |
| `6aa9f6f0` | Intel, Medium, 1920 × 1080 | Venice | 8.8 / 7.8 | 12.0 / 11.6 | 45.46 / 38.76 |
| `6aa9f6f0` | Intel, Medium, 1920 × 1080 | Sail | 9.4 / 7.4 | 12.2 / 12.1 | 45.52 / 37.43 |
| `6aa9f6f0` | Intel, Low, 1280 × 720 | Venice | 6.1 / 5.3 | 7.7 / 7.9 | 9.57 / 8.53 |
| `6aa9f6f0` | Intel, Low, 1280 × 720 | Sail | 5.9 / 4.9 | 7.6 / 7.4 | 9.19 / 7.99 |
| `aa794742` | RTX, High, 1920 × 1080 | Venice | 8.2 / 7.4 | 11.0 / 10.8 | 2.78 / 2.75 |
| `aa794742` | RTX, High, 1920 × 1080 | Sail | 8.1 / 6.6 | 10.7 / 9.4 | 3.06 / 3.12 |

CPU profiles of unminified builds on High showed what the frame did for nothing:

- **Crew shade, flags and rig shade.** `Mesh.updateVerticesData` tells Babylon that the geometry is new. It then threw away the vertex array and worked out the shader defines again, in every pass and on every frame. Buffers that change every frame now go through `getVertexBuffer(kind).update(data)`.
- **The mirror of the ships** drew the shade on the planks, which nobody sees from below.
- **Skeletons.** Babylon marks a bone linked to a node as changed on every frame and uploads the whole rig. `restSkeleton` asks first whether a joint has moved.
- **Traffic.** A ship behind the camera, or more than 60 m outside the side of the picture, now moves ten times a second. Her soundings of the shore read packed numbers.
- **Smaller things.** Wake far from the wake map is no longer worked out. The helm searches the page for an open window only while a rudder order is given. Several loops no longer make garbage.

In 60 seconds under sail on High, no frame took more than 50 ms, and the heap after a forced collection grew from 55.6 to 58.6 MB. Develop grew from 55.4 to 58.1 MB in the same minute, so the growth is not new. One minute does not tell a leak from caches that are still filling.

## One light on everything white on 23 December 2026

Production demo builds of `develop` at `9d6bf0ab` and of the branch at `4f1300e2`. Headless Edge on the Windows workstation, i7-10750H, DPR 1, ANGLE Direct3D 11. Intel is the UHD 0x9BC4, RTX the GeForce RTX 2060. Eight pairs of freshly loaded pages per row. The two pages of a pair take turns of 2.5 seconds with the other frozen, four turns each, and the first half second of a turn is dropped. The order changes between pairs and both builds draw the same random numbers. "Venice" lies at the berth, "sail" leaves it under full sail with the town in view. Each figure is the mean over the pages of a page's median GPU time.

| GPU and preset | View | develop, ms | branch, ms | Change |
| --- | --- | ---: | ---: | ---: |
| Intel, Low, 1280 × 720 | Venice | 7.96 | 7.90 | −0.8% |
| Intel, Low, 1280 × 720 | Sail | 7.59 | 7.54 | −0.7% |
| Intel, Medium, 1920 × 1080 | Venice | 27.10 | 26.87 | −0.8% |
| Intel, Medium, 1920 × 1080 | Sail | 27.62 | 27.61 | 0.0% |
| RTX, High, 1920 × 1080 | Venice | 4.30 | 4.29 | −0.2% |
| RTX, High, 1920 × 1080 | Sail | 4.22 | 4.10 | −2.8% |

The RTX changes its clock during a run, so its pairs differ by up to 0.35 ms in either direction. Read High as no slower, not as faster.

**An earlier version was slower.** Medium took 28.07 ms under sail against 27.65 for develop, in all nine pairs. The pattern of the sun glitter cost about 0.35 ms and the tint of the shaded walls about 0.2 ms. The pattern now takes fewer steps, and only High adds the finest ripples and sparks. The shade of a wall is worked out at its corners, and the light of the lanterns is skipped by day.

**How to measure.** One page of a build can differ from the next by as much as 1 ms on Medium, whatever the code, and more turns on the same page do not average that out. Several variants were blamed wrongly before the pages were reloaded for every pair. For a change below 3%, load fresh pages. To find where the time goes, put a timer query round every draw: between pages, most draws repeated within 0.05 ms.

## Baked sky and film grade on 23 December 2026

Production demo builds: the baseline `6aa9f6f0`, develop at `0318937c`, and this branch with that develop merged (`40074a6f`). The gap between the last two is what the sky and the grade cost. Headless Edge on the Windows workstation, i7-10750H, DPR 1, ANGLE Direct3D 11. Intel is the UHD 0x9BC4, RTX the GeForce RTX 2060. The three builds are open in one browser and take turns of 2.5 seconds with the others frozen, 8 turns each on Intel and 12 on the RTX. Every turn counts. "Venice" lies at the berth, "sail" is under way. Figures are GPU times over all frames.

| GPU and preset | View | p50 baseline / develop / branch, ms | p95 baseline / develop / branch, ms |
| --- | --- | ---: | ---: |
| Intel, Low, 1280 × 720 | Venice | 9.43 / 7.86 / 8.08 | 9.86 / 8.49 / 8.66 |
| Intel, Medium, 1920 × 1080 | Venice | 45.32 / 37.57 / 37.36 | 49.19 / 40.96 / 41.20 |
| Intel, Medium, 1920 × 1080 | Sail | 35.54 / 29.17 / 29.86 | 37.69 / 31.10 / 31.81 |
| RTX, High, 1920 × 1080 | Venice | 3.02 / 2.93 / 2.96 | 5.99 / 4.32 / 5.20 |
| RTX, High, 1920 × 1080 | Sail | 3.53 / 3.28 / 3.55 | 8.07 / 23.07 / 9.73 |

CPU p50 per frame rose by 0.2 to 0.3 ms over develop. Two pages of one build differed by up to 0.25 ms in Medium's p50, so smaller gaps mean nothing. The RTX changes its clock in bursts that slow all three builds, which is why its p95 under sail does not settle anything.

**Slow frames on High.** An earlier build of the branch had a p95 of 8 to 11 ms where the baseline had 4. Off-screen painting at the start of a frame made the GPU begin early and then wait for the CPU, and the timer counted the wait. The painting now [follows the frame](sea-rendering.md#the-baked-sky). The slow frames that remain come in runs, in the baseline too, and not at the intervals of the painting.

**Medium.** Three changes removed most of the 1.2 ms that the first version added. The grade of the sea moved to its vertices, the colour of the air takes one division instead of two exponentials at every pixel, and wider strips are painted less often, because a change of render target cost about 1 ms however little was painted.

## The towns on foot on 23 December 2026

Demo builds of `develop` at `0318937c` (before) and `7ff5f5b0` (after), headless Edge on the Windows workstation, i7-10750H, Intel UHD and GeForce RTX 2060. Venice by day at the berth, five seconds per view, in the order before, after, after, before. Each cell gives the two runs.

| GPU, preset and size | View | GPU p50 before, ms | GPU p50 after, ms |
| --- | --- | --- | --- |
| Intel, Low, 1280 × 720 | Town | 7.67 / 7.40 | 7.40 / 7.49 |
| Intel, Low, 1280 × 720 | Sea | 7.20 / 6.98 | 6.97 / 7.17 |
| Intel, Medium, 1920 × 1080 | Town | 19.62 / 20.01 | 21.30 / 21.35 |
| Intel, Medium, 1920 × 1080 | Sea | 20.42 / 20.01 | 21.07 / 21.08 |
| RTX, High, 1920 × 1080 | Town | 2.02 / 3.01 | 2.24 / 3.32 |
| RTX, High, 1920 × 1080 | Sea | 1.59 / 2.24 | 1.73 / 2.31 |

Low costs what it did. Medium on Intel costs about 1.5 ms more in town and 0.9 ms more towards the sea. The RTX changed clock speed between the runs.

Switching parts off in one page found most of that cost in the shader of the paving, which ran for every pixel of the town: without it the town took 19.5 to 20.0 ms instead of 21.5 to 21.7. The figures and the glows cost 0.4 ms or less. The kerb and the light of the street are now worked out per vertex. The same Venice test, with builds of `5c32bfe4` (`develop` before the towns on foot) and `021df4bd`:

| GPU, preset and size | View | GPU p50 before, ms | GPU p50 after, ms |
| --- | --- | --- | --- |
| Intel, Low, 1280 × 720 | Town | 6.99 / 6.98 | 6.99 / 6.68 |
| Intel, Low, 1280 × 720 | Sea | 6.55 / 6.35 | 6.55 / 6.77 |
| Intel, Medium, 1920 × 1080 | Town | 19.33 / 19.73 | 18.58 / 18.54 |
| Intel, Medium, 1920 × 1080 | Sea | 19.46 / 19.79 | 19.52 / 19.31 |
| RTX, High, 1920 × 1080 | Town | 1.97 / 2.34 | 2.04 / 2.14 |
| RTX, High, 1920 × 1080 | Sea | 1.46 / 1.67 | 1.58 / 1.49 |

The table below is from the first pair of builds.

| GPU and preset | Click to quay before, ms | Click to quay after, ms | Longest frame before, ms | Longest frame after, ms |
| --- | --- | --- | --- | --- |
| Intel, Low | 2500 / 1751 | 2085 / 1970 | 430 / 152 | 125 / 158 |
| Intel, Medium | 2383 / 2226 | 2296 / 2246 | 486 / 174 | 181 / 118 |
| RTX, High | 2309 / 2538 | 2519 / 3415 | 312 / 139 | 215 / 201 |

## Sound and life at sea on 23 December 2026

Production demo builds of `57fb1032` (before) and `d03c3ee3` (after), headless Edge on the same workstation, DPR 1, under sail off Venice. One pass each, before first, with 6 seconds measured after a 12-second warm-up. Medians, in milliseconds.

| GPU, preset | Size | Scene | GPU before | GPU after | CPU before | CPU after | Draws before / after |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Intel UHD, Low | 1280 × 720 | Day | 19.85 | 19.29 | 6.9 | 7.0 | 25 / 26 |
| Intel UHD, Low | 1280 × 720 | Night, wake lit | 22.57 | 22.21 | 7.2 | 7.0 | 28 / 29 |
| Intel UHD, Medium | 1920 × 1080 | Day | 43.00 | 31.18 | 8.6 | 6.8 | 31 / 32 |
| Intel UHD, Medium | 1920 × 1080 | Night, wake lit | 40.42 | 42.12 | 6.9 | 8.5 | 32 / 33 |
| Intel UHD, Medium | 1920 × 1080 | Dawn, thin mist | 36.75 | 35.87 | 8.0 | 10.0 | 32 / 33 |
| RTX 2060, High | 1920 × 1080 | Day | 2.61 | 2.80 | 6.9 | 7.1 | 46 / 47 |
| RTX 2060, High | 1920 × 1080 | Night, wake lit | 2.85 | 3.01 | 7.1 | 7.3 | 50 / 51 |

The budget was 0.2 ms of GPU time and 0.1 ms of CPU time. The GPU budget holds on the RTX and on Intel Low. Intel Medium is not settled: the night row is 1.70 ms over, but the day row fell by 11.82 ms between builds, so other work on the machine moved these numbers more than the change can. The CPU columns move both ways by up to 2.0 ms and settle nothing. The mist stood at 18 % of its full strength, sound was off, and no wreckage was in view.

## Water and shore on 23 December 2026

Production builds of `6aa9f6f0` (before) and the water branch (after), headless Edge on the Windows workstation, i7-10750H, 1920 × 1080 at DPR 1, ANGLE Direct3D 11. Intel is the UHD 0x9BC4, RTX the GeForce RTX 2060. Low draws at 1280 × 720. Each window is 6 seconds after 8 seconds of settling. Other work was running on the machine. In these builds Medium and Low still had the [mirrored shore](sea-rendering.md#sheltered-water), and Medium the far swell.

| View    | GPU and preset | GPU p50 before, ms | GPU p50 after, ms | CPU p50 before / after, ms |
| ------- | -------------- | -----------------: | ----------------: | -------------------------: |
| Venice  | RTX, High      |               2.59 |              3.04 |                  7.6 / 8.2 |
| Sailing | RTX, High      |               2.97 |              3.48 |                  7.3 / 7.4 |
| Venice  | Intel, Medium  |              34.48 |             37.09 |                  6.5 / 7.6 |
| Sailing | Intel, Medium  |              34.41 |             38.34 |                  6.9 / 7.1 |
| Venice  | Intel, Low     |              14.48 |             14.16 |                  5.1 / 5.8 |
| Sailing | Intel, Low     |              14.46 |             15.38 |                  5.9 / 5.6 |

The target was 2 ms less than before on Medium and 1.5 ms less on Low, so the mirror and the far swell are now off on both. The final setting has not been timed. In the open sea on Medium the water draw alone took 23.1 ms before and after, and 20.8 ms with the far swell removed.

Removing one part of the Medium water at a time, near Genoa, gave the largest savings for the hull contact block (3.9 ms, although few pixels run it) and for replacing `smoothstep` with straight ramps (1.8 ms). On Low the same two gave 0.6 and 0.7 ms. The far swell cost 5.5 ms in the open sea before its sines became parabolas.

## Interface in wood, brass and paper on 23 December 2026

Demo build with the [new look](navigation-and-hud.md#the-look) (after) against the development server of `6aa9f6f0` (before), headless Edge on the Windows workstation, i7-10750H, DPR 1. Intel is the UHD 0x9BC4, RTX the GeForce RTX 2060. Each window lasts 14 s with the helm on screen. The two builds alternate in one browser. The figures are the mean of the medians.

| View | GPU and preset | Size | Pairs | GPU before, ms | GPU after, ms | CPU before, ms | CPU after, ms |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: |
| Venice roads | Intel, Low | 1280 × 720 | 5 | 14.67 | 14.88 | 5.42 | 5.44 |
| Under sail | Intel, Low | 1280 × 720 | 5 | 15.63 | 15.85 | 5.12 | 5.48 |
| Venice roads | Intel, Medium | 1920 × 1080 | 2 | 34.17 | 34.20 | 5.40 | 5.90 |
| Under sail | Intel, Medium | 1920 × 1080 | 2 | 37.07 | 37.02 | 6.50 | 5.65 |
| Venice roads | RTX, High | 1920 × 1080 | 5 | 3.59 | 3.46 | 5.98 | 6.94 |
| Under sail | RTX, High | 1920 × 1080 | 5 | 4.16 | 3.99 | 7.06 | 6.86 |

Other work ran on the machine, and the CPU column is mostly that. The same build's median moved by 2 to 3 ms between loads. The 1 ms rise in the Venice roads on RTX comes from two of five loads. The change touches no per-frame code. A separate count in Chromium over four alternating 5 s windows found no layout work in either build, and 0.59 ms of style work per frame before against 0.61 ms after. Measure the CPU again on a quiet machine before drawing more from it. The fonts and pictures add 0.37 MB to the first visit.

## Hero ships on 23 December 2026

Production demo builds of `6aa9f6f0` (before) and the branch with the [hero ship pass](provenance/ships.md) (after), headless Edge on the Windows workstation, i7-10750H, DPR 1, ANGLE Direct3D 11. Intel is the UHD 0x9BC4, RTX the GeForce RTX 2060. The builds take turns, each window lasting 6 seconds after 10 seconds of settling. Figures are GPU p50 from `EXT_disjoint_timer_query_webgl2`, one per window. Other work was running on the machine, so rows can be compared only across.

| View    | GPU, preset and window     | Commit after |            Before, ms |             After, ms |
| ------- | -------------------------- | ------------ | --------------------: | --------------------: |
| Venice  | Intel, Medium, 1920 × 1080 | `a8cbf0ce`   | 35.06 / 34.15 / 35.67 | 35.53 / 35.45 / 36.47 |
| Sailing | Intel, Medium, 1920 × 1080 | `a8cbf0ce`   | 35.53 / 35.30 / 36.61 | 36.69 / 36.76 / 37.53 |
| Venice  | Intel, Low, 1280 × 720     | `a8cbf0ce`   |    9.37 / 9.19 / 9.43 |   9.45 / 9.45 / 10.01 |
| Sailing | Intel, Low, 1280 × 720     | `a8cbf0ce`   |    9.11 / 9.06 / 9.35 |    9.29 / 9.29 / 9.52 |
| Venice  | RTX, High, 1920 × 1080     | `7bd3c591`   |                  2.70 |                  3.08 |
| Sailing | RTX, High, 1920 × 1080     | `7bd3c591`   |                  3.59 |                  4.08 |
| Venice  | RTX, High, 1920 × 1080     | `a8cbf0ce`   |                  2.66 |                  2.88 |
| Sailing | RTX, High, 1920 × 1080     | `a8cbf0ce`   |                  3.16 |                  3.28 |

Low draws the 3D view at 853 × 480 in that window. The third Intel figure and the last two RTX rows come from a later run with one window per build. Medium costs 0.5 to 1.5 ms more, Low 0.1 to 0.6 ms, and High 0.1 to 0.2 ms after the change described below. CPU p50 moved both ways by up to 1.2 ms between single windows, which is within the noise of that hour, so a small CPU cost cannot be ruled out.

The first version worked out the shade of every sail, mast and shroud in each pixel and cost Medium 4.5 to 6 ms. Drawing the rig's outline along the sun into one small texture and reading it once per pixel removed most of that. Cloth wear, cloth relief and timber weather are painted once into three textures for the same reason.

Two later commits drop shader terms that change nothing visible: light through cloth on the hull, and highlights on canvas. With the first of them, the ship alone at 1920 × 1080 on Intel fell from 5.72–6.01 ms to 5.42–5.55 ms, against 4.68–4.94 ms for the old ship. The second was not timed, and neither has been timed in the full game. These are short windows on one machine and do not prove sustained play or phone performance.

## Stories and ship ornaments on 23 December 2026

Demo build with [stories](stories.md) (after) against a develop build of the same morning (before), headless Edge on the Windows workstation, i7-10750H, DPR 1. One 6 s window each, under sail from Venice after 12 s of warming up, the ship as the yard left her. Milliseconds are medians.

| GPU and preset | Size | GPU before | GPU after | CPU before | CPU after | Longest frame before / after |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Intel UHD, Low | 1280 × 720 | 12.76 | 12.94 | 5.7 | 5.8 | 26 / 26 |
| Intel UHD, Medium | 1920 × 1080 | 30.82 | 29.44 | 7.3 | 7.6 | 73 / 109 |
| RTX 2060, High | 1920 × 1080 | 2.92 | 3.14 | 7.7 | 7.7 | 28 / 16 |

One window each on a shared machine: the differences are smaller than what the same build moves between loads. The 109 ms frame on Medium was seen once and not explained. A ship wearing ornaments has not been timed. All scripts together grow by 72 KB compressed, and the texts load after the helm.

## From input to the first changed frame on 23 December 2026

Production builds of `6aa9f6f0` with only the timing hook added (before) and `bb65e38a` (after), headless Edge on the Windows workstation, i7-10750H, GeForce RTX 2060, preset High, one page after the other in one browser. The time runs from the event's own time stamp to the first frame that shows the order: the blade, the canvas, the view or the open window. Median of six inputs, four for windows and two for docking. The phone is an emulated 390 × 844 touch screen on the same computer. Other work was running on the machine.

| Order                                   | Desktop before | Desktop after | Phone before | Phone after |
| --------------------------------------- | -------------: | ------------: | -----------: | ----------: |
| Helm: the rudder moves                  |          26 ms |         14 ms |       115 ms |      118 ms |
| Sail: the canvas moves                  |          21 ms |         26 ms |        55 ms |       67 ms |
| Sail: the reading changes               |         139 ms |         23 ms |       176 ms |       49 ms |
| Drag: the view turns                    |          36 ms |         41 ms |        26 ms |       32 ms |
| Drag: the view has made 90% of the turn |        1256 ms |        121 ms |      1234 ms |      112 ms |
| Wheel: the view comes closer            |          29 ms |         27 ms |            – |           – |
| Market opens                            |         106 ms |         26 ms |       139 ms |       86 ms |
| Chart opens                             |         281 ms |        269 ms |       141 ms |      176 ms |
| Chart closes                            |          31 ms |         32 ms |        16 ms |       33 ms |
| Dock: first answer                      |         133 ms |         97 ms |       145 ms |      146 ms |

On the desktop the rudder went from the fourth frame after the key to the first. On the phone it was already the first frame. Differences of 10 ms or so are within what this busy machine does by itself. The chart still opens over the 100 ms target, and docking does on the phone. The longest pause of the page is 245 ms for the chart, 423 ms for the market on the phone and 220 ms on the desktop.

## Taps and seconds round the main loops on 23 December 2026

Production builds of `6aa9f6f0` (before) and `bb65e38a` with [orders in one tap](navigation-and-hud.md) (after), headless Edge on the Windows workstation, i7-10750H, GeForce RTX 2060, preset High. A script plays each loop with real clicks or touches and counts them. The time runs from the first tap until the next screen can be used. Other work was running on the machine, so differences under half a second mean nothing.

| Loop                                          | Desktop before | Desktop after | Phone before  | Phone after   |
| --------------------------------------------- | -------------- | ------------- | ------------- | ------------- |
| On foot at the quay to the market open        | 1 tap, 5.5 s   | 2 taps, 0.6 s | 1 tap, 5.4 s  | 2 taps, 0.7 s |
| At the quay by ship to the market open        | 2 taps, 6.0 s  | 1 tap, 0.4 s  | 2 taps, 5.6 s | 1 tap, 0.2 s  |
| That market back to sea                       | 3 taps, 5.8 s  | 2 taps, 0.7 s | 3 taps, 5.6 s | 2 taps, 0.6 s |
| The market in town back to sea                | 3 taps, 5.8 s  | 4 taps, 0.9 s | 3 taps, 5.7 s | 4 taps, 0.9 s |
| 10 kn under full sail to on foot in Venice    | 3 taps, 13.5 s | 1 tap, 13.7 s | 3 taps, 13.5 s | 1 tap, 13.9 s |
| 10 kn under full sail to nets out on a bank   | 4 taps, 13.5 s | 1 tap, 13.3 s | 4 taps, 13.5 s | 1 tap, 13.2 s |
| Dock button to on foot in Venice, second pair | 1 tap, 2.4 s   | 1 tap, 2.0 s  | 1 tap, 1.7 s  | 1 tap, 1.8 s  |

Stopping takes as long as it did because the ship loses her way under the same rules. In town the second tap, on **Go straight there**, is optional: the walk is still there. These builds came before the [quay built in slices](client.md#loading), which shortens the pause on going ashore.

## Painted houses and living quays on 23 December 2026

Production demo builds of `6aa9f6f0` (before) and `9300d2af` (after), headless Edge on the same workstation, DPR 1. The two builds were loaded in turn, twice each, with 6 seconds measured after a 12-second warm-up. Each figure is the mean of the two p50 values. Low draws 853 × 480 pixels in a 1280 × 720 window; the others draw 1920 × 1080.

| GPU, preset | Scene | GPU ms before | GPU ms after | CPU ms before | CPU ms after | Triangles before | Triangles after |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Intel UHD, Low | Venice, at rest | 9.34 | 9.66 | 4.9 | 5.0 | 470k | 485k |
| Intel UHD, Low | under sail | 9.33 | 9.88 | 4.6 | 5.4 | 425k | 437k |
| Intel UHD, Medium | Venice, at rest | 34.27 | 34.96 | 5.7 | 5.6 | 658k | 700k |
| Intel UHD, Medium | under sail | 36.36 | 38.31 | 5.8 | 6.8 | 605k | 644k |
| RTX 2060, High | Venice, at rest | 2.92 | 3.31 | 6.8 | 8.2 | 1,126k | 1,195k |
| RTX 2060, High | under sail | 3.68 | 3.74 | 7.5 | 7.1 | 1,072k | 1,135k |

Other work shared the machine. CPU time moved by up to 1.6 ms between two runs of the same build, so the CPU columns settle nothing. The budget for the change was 0.7 ms of GPU time on the RTX, 0.3 ms on Medium and nothing on Low: the RTX is inside it, Medium and Low are not.

At dusk, `bfe8723c`, the same work before its last trim of triangles, took 44.49 ms at Venice against 42.71 on Medium and 3.69 against 3.61 on High.

## Wild coasts on 23 December 2026

Development servers of `6aa9f6f0` (before) and `d3e20143` with the [carved and painted coast](mediterranean.md#geography-and-provenance) (after), headless Edge on the Windows workstation, i7-10750H, DPR 1, ANGLE Direct3D 11. Intel is the UHD 0x9BC4 and RTX the GeForce RTX 2060. The ship sails along the Amalfi cliffs from the same saved position. Values are the GPU p50 of single loads of 3.5 to 50 seconds. Other agents were using the machine.

| GPU and preset | Size | Before, ms | After, ms | Triangles before / after |
| --- | --- | ---: | ---: | ---: |
| RTX, High | 1920 × 1080 | 2.67 / 2.78 / 2.68 | 2.70 | 582k / 673k |
| Intel, Medium | 1920 × 1080 | 31.56 / 31.88 | 32.48 / 32.19 | 349k / 390k |
| Intel, Low | 1280 × 720 | 7.47 / 7.57 / 7.65 | 7.94 / 8.04 | 226k / 230k |

Medium is about 0.6 ms and Low about 0.4 ms above the old build here. The Low rows, and two of the High rows, come from separate sessions an hour or more apart, so treat those differences as rough. CPU p50 stayed within the spread between two loads of the same build.

The first version cost 3.0 ms on Medium. Nearly all of it was the land shader, not the added plants or crags. Giving each preset its own program and skipping soil, woods and shore paint where the ground has none removed most of it. Leaving out the relief atlas and the finer rock layer as well saved nothing measurable, so every preset keeps them.

One 35-second passage on High had a single frame of 69 ms. The old build had none above 60 ms in 50 seconds.

## Loading, stalls and frame cost on 23 December 2026

Production demo builds of `6aa9f6f0` (before) and the branch with [split loading](client.md#loading) (after), headless Edge on the Windows workstation, i7-10750H, DPR 1, ANGLE Direct3D 11. Intel is the UHD 0x9BC4, RTX the GeForce RTX 2060. Other work ran on the machine. Every "after" figure is from `6380cc38`, before the chart moved to a worker and before the quay's shaders were requested in slices, so those two changes have no figures here.

Frame cost over 12-second windows, two loads per build in turn. "Venice" lies at the berth, "sail" is under way in the lagoon. Low draws the 1280 × 720 window at 853 × 480.

| GPU and preset | View | CPU p50 before, ms | CPU p50 after, ms | GPU p50 before, ms | GPU p50 after, ms | Draws |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Intel, Low, 1280 × 720 | Venice | 5.20 / 5.30 | 4.70 / 4.60 | 9.36 / 9.16 | 9.13 / 9.14 | 38 → 32 |
| Intel, Low, 1280 × 720 | Sail | 5.00 / 5.50 | 4.20 / 4.70 | 9.26 / 9.24 | 9.18 / 9.34 | 31 → 23 |
| Intel, Medium, 1920 × 1080 | Venice | 7.10 / 6.60 | 6.20 / 6.00 | 34.82 / 34.06 | 33.80 / 33.92 | 42 → 36 |
| Intel, Medium, 1920 × 1080 | Sail | 7.20 / 7.90 | 6.30 / 6.50 | 36.23 / 36.63 | 36.52 / 36.29 | 36 → 28 |
| RTX, High, 1920 × 1080 | Venice | 7.00 / 7.80 | 7.00 / 7.40 | 2.67 / 3.13 | 2.95 / 3.09 | 56 → 52 |
| RTX, High, 1920 × 1080 | Sail | 7.00 / 7.90 | 6.80 / 6.90 | 3.21 / 3.39 | 4.24 / 3.73 | 52 → 44 |

The RTX changes clock speed between windows, so its GPU rows do not settle whether High became dearer.

Longest frame of each step, one run per build with the old build first, so its first step also paid for a cold browser:

| Step | RTX, High before, ms | RTX, High after, ms | Intel, Low before, ms | Intel, Low after, ms |
| --- | ---: | ---: | ---: | ---: |
| Five seconds at the berth | 470 | 43 | 45 | under 34 |
| Docking | 666 | 298 | 601 | 216 |
| Boarding | 47 | 52 | 57 | 49 |
| Nine seconds under sail | under 34 | under 34 | under 34 | under 34 |
| Opening the chart | 374 | 416 | 342 | 291 |
| Forty seconds towards Genoa | 115 | 88 | 89 | 75 |

Docking in a new browser per load, three loads per build in turn. The panels of the town now answer the click at once, and the quay itself stands a little later than before:

| GPU and preset | Click to panels before, ms | Click to panels after, ms | Click to quay before, ms | Click to quay after, ms |
| --- | --- | --- | --- | --- |
| RTX, High | 665 / 728 / 726 | 79 / 75 / 391 | 841 / 912 / 927 | 1260 / 1229 / 1929 |
| Intel, Low | 902 / 699 / 749 | 107 / 78 / 102 | 1085 / 887 / 933 | 1577 / 1096 / 1406 |

**A first visit is not quicker.** In those same new browsers, loading from the same machine, the helm was ready after 12.1, 11.6 and 12.9 s before and 12.3, 12.6 and 13.5 s after on the RTX, and after 6.3, 8.6 and 7.6 s before and 8.9, 8.0 and 8.0 s after on Intel. Compiling the shaders for the first time probably takes most of that wait, since later loads in the same browser are three times as quick on the RTX, and this work does not shorten it. Later loads in the frame-cost run were ready after 3.1 to 4.4 s before and 2.6 to 3.8 s after. The download before the helm fell from 13.4 to 8.7 MB on Low and from 15.9 to 11.2 MB on High, compressed as the host sends it. That did not bring the helm forward on a 20 Mbit/s line with 40 ms of delay either, again with a new browser for each of three loads per build:

| GPU and preset | First paint before, ms | First paint after, ms | Helm ready before, ms | Helm ready after, ms |
| --- | --- | --- | --- | --- |
| RTX, High | 2260 / 2060 / 2572 | 2220 / 1916 / 2372 | 14558 / 13046 / 16815 | 13116 / 14285 / 15434 |
| Intel, Low | 1356 / 1264 / 1204 | 732 / 892 / 824 | 10460 / 10039 / 8963 | 11349 / 9724 / 9277 |

These are short windows on one machine and do not prove sustained play or phone performance.

## Surf and splashes on 22 December 2026

Development servers of `513d0ac1` (before) and the branch with the [surf](sea-rendering.md#surf) (after), headless Edge on the Windows workstation, i7-10750H, DPR 1, ANGLE Direct3D 11. Intel is the UHD 0x9BC4, RTX the GeForce RTX 2060. Each build is loaded twice in one browser. The four pages take turns of 2.6 seconds with the others frozen, three or four turns each. The ship lies still under furled sails, except in the bow rows. A splash fills only part of the time, so its median hides the busiest frames. Figures are GPU p50 from `EXT_disjoint_timer_query_webgl2`, one per page.

| View                            | GPU and preset |    Before, ms |     After, ms |
| ------------------------------- | -------------- | ------------: | ------------: |
| Open sea, breeze                | Intel, Medium  | 23.95 / 23.89 | 23.84 / 24.01 |
| Headland with surf, breeze      | Intel, Medium  | 31.21 / 33.28 | 32.30 / 34.72 |
| Headland with surf, storm       | Intel, Medium  | 32.67 / 32.16 | 33.72 / 35.96 |
| Headland with surf, breeze      | Intel, Low     | 26.71 / 26.58 | 27.07 / 26.93 |
| Headland with surf, breeze      | RTX, High      |   2.95 / 2.96 |   3.26 / 3.40 |
| Bow into a rough open sea, 8 kn | Intel, Low     |   9.36 / 9.39 |   9.43 / 9.45 |
| Bow into a rough open sea, 8 kn | Intel, Medium  | 26.76 / 26.83 | 26.60 / 27.08 |

Rows can be compared only across, because other work was running on the machine: the Low view took 12.7 ms before the change in a quieter hour. Earlier runs of a plainer surf, without the extra foam web, put Medium 4 to 5 ms above the old build at the same headland. Expect between 1 and 5 ms there. The maintainer accepted a few lost frames for the look of the coast. Automatic already picks Low on that Intel adapter.

The Intel compiler reacts to small edits in the water shader. Removing the old shore foam from the open sea's program made it 2.4 ms slower, and removing only part of it 5 ms slower. The open sea therefore keeps its old program unchanged and the surf has its own. Loading the same build twice is the only way to see a difference this small. A timing condition the compiler can prove false also misleads, because it deletes the code under test.

## Sea colour, foam and bow wave on 22 December 2026

Development servers of `af10cd76` (before) and the branch with the new [sea colour, foam web and bow wave](sea-rendering.md#sea-colour-by-region) (after), headless Edge on the Windows workstation, i7-10750H, DPR 1, ANGLE Direct3D 11. Intel is the UHD 0x9BC4, RTX the GeForce RTX 2060. Both builds stay loaded in one browser and take turns of 2 seconds, with the other page frozen. The first half second of each turn is dropped. Each row has five or six turns per build. GPU time comes from `EXT_disjoint_timer_query_webgl2`. The last column is the median of the differences between neighbouring turns.

| View | GPU and preset | Size | GPU p50 before, ms | GPU p50 after, ms | Paired difference, ms |
| --- | --- | --- | ---: | ---: | ---: |
| Breeze, chase view under full sail | Intel, Medium | 1920 × 1080 | 27.71 | 24.32 | −3.31 |
| Breeze, chase view under full sail | Intel, Low | 1280 × 720 | 5.41 | 5.46 | +0.05 |
| Breeze, chase view under full sail | RTX, High | 1920 × 1080 | 1.90 | 1.85 | −0.03 |
| Storm, hove to | Intel, Medium | 1920 × 1080 | 20.37 | 20.41 | +0.04 |
| Storm, hove to | Intel, Low | 1280 × 720 | 4.62 | 4.65 | +0.06 |
| Storm, hove to | RTX, High | 1920 × 1080 | 1.96 | 1.43 | −0.18 |

The baseline against itself differed by 0.03 ms on Medium and 0.01 ms on Low in the storm. The RTX switches clock speed between turns, so its two rows show only that High did not become noticeably dearer.

The breeze gain on Medium comes from leaving the shader early where foam is too thin to see. The first version of this change cost Medium 2.4 ms in the storm. Nearly all of it came from a few extra operations in the hull contact block of [`hullWater.ts`](../frontend/packages/ocean/src/hullWater.ts). The same shape written with the original number of operations costs nothing measurable. Time a storm on Intel after any edit there.

An earlier build of the branch, before those savings, was also compared in production demo builds from the harbour at Venice on Intel Medium. The difference was +0.07 ms with a wide spread. The final build was not timed there. These are short windows on one machine and do not prove sustained play or phone performance.

## Automatic resolution on 22 December 2026

Production builds of `d1bfd06a` (before) and the branch with the larger towns (after), headless Edge on the Windows workstation, i7-10750H, Intel UHD 0x9BC4 via ANGLE Direct3D 11, 1920 × 1080 at DPR 1, graphics set to Automatic. Each window is 8 seconds, after 14 (before) or 24 (after) seconds of settling. GPU time comes from `EXT_disjoint_timer_query_webgl2`. The sailing rows have the brig under way in the lagoon.

| View | Build | Frame p50 ms | Frame p95 ms | GPU p50 ms |
| --- | --- | ---: | ---: | ---: |
| Venice | before | 42.2 | 68.1 | 38.6 |
| Venice | after, three runs | 16.3 / 15.2 / 17.8 | 17.8 / 18.8 / 21.7 | 14.2 / 13.0 / 15.5 |
| Sailing | before | 46.3 | 70.0 | 41.3 |
| Sailing | after, three runs | 18.9 / 19.1 / 19.0 | 22.0 / 22.4 / 23.8 | 16.5 / 16.7 / 16.5 |

The gain comes from drawing fewer pixels and, on this adapter, from Automatic moving to the Low preset. It drew the 3D view at 1280 × 720 or 1088 × 612, stretched to the window, so the sea is softer while text and the chart stay sharp. A fixed Low, Medium or High choice keeps its full resolution and its old cost. In an earlier profile the water took about 47% of the GPU time and multisampling about 24%.

The first version of the pacer accepted 24 ms frames at its softest picture and waited a minute after one step that did not help. The same adapter then sometimes rested at 1267 × 712 on Medium (p50 23.5 ms), and one window in twelve stayed at 1920 × 1080 (p50 40.0 ms). It now moves to a simpler preset above 20.5 ms and retries after 5, 20 and then 60 seconds.

The GeForce RTX 2060 in the same machine holds a 6.9 ms p50 at 1920 × 1080 (p95 8.9 ms at Venice, 8.8 ms sailing), so Automatic never softens the view there. These are short windows on one machine and do not prove sustained play or phone performance.

## Deck crew on 22 December 2026

Development servers of `513d0ac1` (before) and the branch with the [new deck watch](provenance/ships.md#deck-watch) (after), headless Chrome on the Windows workstation, i7-10750H, Intel UHD 0x9BC4 via ANGLE Direct3D 11, Medium, 1920 × 1080 at DPR 1. The ship lies paused under full sail in a breeze at 15:00. Both builds stay loaded in one browser and take five turns each, with the other page frozen. `EXT_disjoint_timer_query_webgl2` brackets the crew's own draw calls, so the figures exclude the rest of the scene. Each cell is the median of five turns of about 30 frames. An earlier run of the old build gave up to 2.08 ms near and 1.38 ms far on the brig, so read the ratios and not the hundredths.

| Hull and view | Crew GPU before, ms | Crew GPU after, ms |
| --- | ---: | ---: |
| Brig, chase, zoom 0 | 1.69 | 0.48 |
| Brig, abeam, zoom 0 | 1.67 | 0.49 |
| Brig, abeam, distant band | 1.00 | 0.10 |
| Trader, chase, zoom 0 | 1.96 | 0.68 |
| Trader, abeam, zoom 0 | 2.02 | 0.68 |
| Trader, abeam, distant band | 1.22 | 0.11 |

The old figures were thin instances, one draw for the hands and one for the captain. The new watch, helm and working lines are one mesh. How much of the gain comes from the vertices and how much from the shorter shading was not separated.

| Whole watch | Near triangles | Distant triangles | Draws near / distant |
| --- | ---: | ---: | ---: |
| Brig, 8 people | 62,266 → 61,508 | 7,978 → 7,603 | 2 → 2 / 2 → 1 |
| Coaster, 4 people | 32,062 → 31,588 | 4,486 → 3,823 | 2 → 2 / 2 → 1 |
| Trader, 10 people | 76,658 → 78,358 | 9,642 → 9,752 | 2 → 2 / 2 → 1 |

The second near draw is the soft shade under the feet, 240, 120 and 300 triangles, which the table leaves out. Draws count the main pass.

| Download | Before, bytes (gzip) | After, bytes (gzip) |
| --- | ---: | ---: |
| Crew atlas, 1024 × 512 → 1024 × 1024 | 392,042 (391,860) | 800,736 (797,956) |
| Shared wardrobe `crew.glb` | none | 912,864 (429,581) |
| Brig hull | 4,391,904 (1,285,725) | 3,576,708 (962,204) |
| Coaster hull | 1,508,180 (487,065) | 760,920 (178,465) |
| Trader hull | 2,051,104 (644,309) | 1,235,912 (321,218) |
| All of the above | 8,343,230 (2,808,959) | 7,287,140 (2,689,424) |

A first visit that loads only the brig downloads about 0.5 MB more after compression. Every further hull is about 0.3 MB smaller.

Posing the men now costs processor time that the old shader did not need. A Node 24 fixture with Babylon's null engine compared `updateRig` with the crew near, distant and hidden, three rounds for each build on a busy workstation. The old crew took about 0.01 ms per frame. The new brig takes 0.36–0.45 ms near and 0.11–0.16 ms distant, the trader 0.31–0.75 ms and 0.13–0.24 ms. The distant band is solved 24 times a second, not on every frame. Each NPC crew inside 60 m adds a similar near cost.

On 23 December 2026 the same poses were made without creating objects on each frame. All 36 pose sequences compared (three hulls, twelve scenes) stayed identical to the last bit. The table gives the lowest of repeated windows in the Node fixture, for the whole crew update under sail in a seaway. The workstation was busy with other work, so read the ratios.

| Crew update, ms | Before | After |
| --- | ---: | ---: |
| Brig, near | 0.54 | 0.22 |
| Trader, near | 0.59 | 0.33 |
| Brig, distant | 0.18 | 0.10 |
| Trader, distant | 0.19 | 0.10 |
| Trader, distant, reduced motion | 0.52 | 0.06 |

In reduced motion a crew is posed again only when an order, the helm or the wind changes it. The distant crew now keeps to 24 poses a second there too. In the whole game on the RTX 2060 at High the saving is smaller than the spread between loads: the processor median in Genoa was 6.6 and 6.9 ms before against 6.6 and 6.7 ms after, and in Venice 7.9 and 8.7 ms against 8.0 and 8.1 ms.

Whole frames were also compared with the brig under way in the chase view, ten turns of 2.5 seconds for each build. The median of the paired differences was −0.55 ms of GPU time, +0.7 ms of processor time and +0.4 ms of frame interval, with single turns between −29 and +4 ms of interval. The intervals were 46–58 ms on the loaded machine, so this shows no measurable change and no gain for the whole frame. It does not cover a machine limited by its processor, sustained play or a phone.

## City skylines on 22 December 2026

Production demo builds of `235c5693` (before) and the branch with regional houses and city skylines (after), headless Edge on the same workstation, 1920 × 1080 at DPR 1. Both builds were loaded at once and measured in turn, 2.6 seconds each for three or four rounds, with the other one stopped. The ship lies still at the harbour approach. Other work used the GPUs at the same time, so compare rows of one port only.

| GPU, preset, port | Build | Frame p50 ms | Frame p95 ms | GPU p50 ms | CPU p50 ms | Triangles |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Intel UHD, Low, Algiers | before | 13.2 | 15.5 | 11.29 | 6.2 | 361k |
| | after | 13.2 | 15.1 | 11.28 | 6.5 | 353k |
| Intel UHD, Medium, Venice | before | 39.1 | 65.7 | 35.67 | 4.8 | 638k |
| | after | 38.6 | 64.9 | 35.60 | 4.3 | 654k |
| Intel UHD, Medium, Valletta | before | 36.3 | 73.2 | 33.20 | 6.2 | 580k |
| | after | 35.4 | 64.9 | 32.22 | 5.5 | 585k |
| RTX 2060, High, Genoa | before | 7.0 | 16.6 | 4.11 | 3.7 | 1,200k |
| | after | 7.0 | 18.8 | 4.16 | 3.9 | 1,233k |
| RTX 2060, High, Istanbul | before | 7.4 | 20.8 | 3.58 | 6.1 | 1,198k |
| | after | 7.2 | 22.3 | 4.14 | 5.5 | 1,174k |

Frame times do not change. GPU time at Istanbul rose by about half a millisecond in one pair and 0.1 ms in another. The largest tile, Valletta, has 467,308 vertices on High (budget 480,000, up from 460,000).

## Coast tiles without a stall on 22 December 2026

A new 2 km shore tile arrives about every 490 m of sailing. The ocean used to compute the tile's swell table on the main thread. The terrain worker now sends it with the tile. Development servers of `d1bfd06a` (before) and the branch with the larger towns (after), headless Edge, GeForce RTX 2060, 1600 × 900, graphics Low, full sail along the coast south of Livorno for 65 seconds from the same position (1,666 and 1,665 m). Tasks of 60 ms or more on the main thread, from the Long Tasks API:

| Build | Stalls ms |
| --- | --- |
| before | 83, 180, 168, 136 |
| after | 74 |

One run of each. A tile takes longer to prepare in the worker, about 1.3 to 1.6 s before this change and slightly more with it, but it is requested well ahead of the ship.

## Water and hull motion on 13 December 2026

The [surface and scene timings](provenance/ocean.md#gpu-cost-near-the-ship-and-the-coast) compare all three presets in open water, a storm, a 5× deck close-up and three views around Velastra. The [reflection test](provenance/ocean.md#reflections-near-the-horizon) measures the darkest flecks while orbiting. See the [wave response replay](ship-physics.md#wave-response-replay-13-december-2026) for how closely the three hulls follow the surface.

## Velastra approach on 12 December 2026

Revision `32420ff`, production build, Windows build 26300, headless Edge 159.0.4402.55, i7-10750H, Intel UHD Graphics 0x9BC4 via ANGLE Direct3D 11. Software rasterisation was disabled. Medium, 1920 × 1080 at DPR 1, zoom 0.22, empty brig, reefed, Breeze, 13 kn from 244°, 17:30, default wildlife, traffic and HUD. The final profiles reported 27 draw calls in each run.

Start each trial from the default spawn with `?paused=1`, set a waypoint at Velastra (125, −52), advance 87 simulated seconds and wait 90 rendered frames. Resume and collect 500 consecutive foreground `requestAnimationFrame` intervals. FPS is the interval count divided by elapsed time. Percentiles use nearest ranks on those intervals. The lab's separate render-loop statistics use another clock and bins.

| Run | FPS | p50 ms | p95 ms | p99 ms | Maximum ms |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 57.32 | 20.6 | 27.7 | 27.8 | 34.8 |
| 2 | 54.22 | 20.7 | 27.8 | 34.6 | 34.8 |
| 3 | 57.14 | 20.7 | 27.6 | 27.9 | 34.8 |
| 4 | 57.24 | 20.7 | 21.3 | 27.9 | 34.8 |
| 5 | 56.21 | 20.7 | 27.6 | 27.8 | 28.0 |

The median run p95 was 27.6 ms. None of the 2,500 intervals exceeded 50 ms and no browser errors were recorded. All five windows fell short of the 60 FPS target. Machine load varied. These short frame intervals cannot isolate GPU cost or establish sustained performance. Repeat the [reference device checks](quality.md#gameplay-demo-coverage) with current assets before budgeting for populated ports.

## Coastal lighting and distance checks on 12 December 2026

On the revised production build, headless Edge 159 on Intel UHD 0x9BC4 via ANGLE Direct3D 11 rendered a 1280 × 720 viewport at DPR 1. The brig coasted off Velastra with sails furled, starting at (89, 3) on heading 025° with 2 kn of way. The camera used 0.19 zoom and 15° orbit, the HUD was hidden, and the Breeze preset had 17 kn of wind from 315° at 16:30. Each window recorded 300 consecutive animation-frame intervals after warm-up.

| Preset | FPS | p50 ms | p95 ms | p99 ms |
| --- | ---: | ---: | ---: | ---: |
| Medium | 80.7 | 13.9 | 14.0 | 20.8 |
| High | 50.2 | 20.8 | 27.6 | 27.8 |

High exceeded the 16.7 ms frame budget here. These are short, single-machine observations. The viewport, camera and route differ from the earlier 1080p trials.

After the spray and beakhead changes, the same route and browser settings gave the following single-window results. Windows Edge used Intel UHD by default. Launching the isolated browser with `--force-high-performance-gpu` selected the GeForce RTX 2060 (0x1F15, driver 591.44). Every window checked the active WebGL renderer and render width. The coaster's last jib clearance adjustment came after these measurements.

| Adapter | Viewport | Setting | FPS | p95 ms |
| --- | --- | --- | ---: | ---: |
| Intel UHD | 1280 × 720 | Medium | 77.4 | 14.0 |
| Intel UHD | 1280 × 720 | High | 48.4 | 27.7 |
| RTX 2060 | 1280 × 720 | High | 144.0 | 7.1 |
| RTX 2060 | 1920 × 1080 | High | 144.0 | 7.1 |

A separate High run on the RTX at 1920 × 1080 followed the reefed brig from open water on heading 250° under a 39 kn storm, wind from 315°, at 17:39. The camera used zoom 0.12 and orbit 62°. Over 1,800 animation-frame intervals the browser delivered 143.9 FPS, p95 7.0 ms, with no interval over 50 ms. The apparent 144 Hz limit prevents estimating the GPU's remaining capacity. These brief render-loop observations do not measure uncapped GPU time or sustained play.

A separate paused probe moved north at x = 125 m across 32 selection boundaries from z = −2000 to −62.5 m. The camera faced north at zoom 0.1 on High, with the clock at 100 s and 15:30. Each pair straddled one boundary by ±1 mm. In the top 417 rows at 1280 × 720, the median count of pixels with summed absolute RGB difference above 75 fell from 346 before the distance changes to 38 in the final build. Maximum counts were 4562 and 237. These counts include the moving viewpoint, reflections and rasterisation effects. This route does not cover every dense stand or orbit angle.

The same hardware tested 600 GPU wave samples against the inverse CPU sampler. Maximum analytic height error was 0.104 mm. This comparison excludes mesh interpolation, the local bow wave and the inertia of the hull. The paused storm also recovered after WebGL context loss.

## Sailing past the new terrain and fishing grounds on 12 December 2026

The comparison used a local production build of Pages revision `09a74ba` and the revised production build on the same i7-10750H, Intel UHD 0x9BC4 and headless Edge 159.0.4402.55 via ANGLE Direct3D 11. Both ran at 1440 × 900, DPR 1, Medium, with the HUD visible. Each fresh session started at 118 simulation seconds, summer, 14:15, Breeze, 15 kn from 250°, with the fixture fishing grounds. The two sailing views started at (−1210, −2760) heading north at 8 kn with full sails. The two stationary views used furled sails.

After one warm-up per build, five pairs alternated which build ran first. Each view settled for 60 frames before measuring 210 consecutive animation frame intervals with the clock running. The table gives the median of the five per-run statistics in milliseconds, with the run range in parentheses. All 8,400 measured intervals were retained. None exceeded 50 ms.

| View, zoom and orbit | Pages p50 | Revised p50 | Pages p95 | Revised p95 |
| --- | ---: | ---: | ---: | ---: |
| Close chase, 0 and 52° | 15.8 (15.8–15.9) | 16.1 (16.0–16.3) | 20.5 (20.0–20.5) | 20.6 (20.4–21.2) |
| Banco at (1500, −2500), 0.22 and 20° | 13.4 (13.3–13.5) | 15.9 (15.9–16.0) | 18.1 (17.7–18.6) | 21.2 (20.4–21.8) |
| Serra at (2104, 3906), heading 268°, 0.09 and 72° | 18.2 (18.1–18.2) | 18.7 (18.5–19.0) | 23.8 (23.2–24.2) | 24.8 (24.3–25.0) |
| Ship detail transition, 0.63 and 112° | 12.0 (12.0–12.1) | 13.7 (13.7–13.8) | 13.6 (13.2–14.1) | 15.4 (15.0–16.4) |

Only the Banco crossed the preselected thresholds of 2 ms at p50 and 3 ms at p95 beyond the larger run range. That view now holds the close ship model and showed 108–109 fish at the sampled endpoints, up from 18. In a separate WebGL timer run of 38 frames, the median cost of drawing the fish was 0.15 ms and the sea took 9.11 ms. The frame measurements include all changes to the game. A fixed number of frames also allows small differences in distance travelled and visible traffic. Serra still exceeds the 16.7 ms median budget on this GPU.

## Contracts and the opening pursuit, 12 December 2026

The local build with the earlier terrain, fishing and sail changes (`index-DJdJK6BZ.js`) and the contract build (`index-ByDwFK7E.js`) ran in headless Edge 159.0.4402.55 on the same i7-10750H and Intel UHD 0x9BC4 via ANGLE D3D11. Both used WebGL 2, Medium, 1440 × 900 at DPR 1, the HUD, a summer breeze from 250° at 15 kn and the fixed training grounds. Each build warmed once. Five pairs alternated order. Each scene settled for 60 frames before sampling 180 consecutive animation frame intervals with the game clock running. The table gives the median of each run's percentile in milliseconds, with the full five-run range in parentheses.

| Brig view | Earlier p50 | Contracts p50 | Earlier p95 | Contracts p95 |
| --- | ---: | ---: | ---: | ---: |
| Full sail at 8 kn, zoom 0 and orbit 52° | 17.4 (16.3–18.6) | 17.5 (16.3–18.9) | 21.9 (21.5–26.6) | 23.2 (21.8–26.9) |
| La Perla at (−185, −835), zoom 0 and orbit 90° | 16.4 (15.9–20.5) | 17.3 (16.3–18.9) | 23.9 (23.1–28.6) | 27.6 (22.8–29.0) |
| Track pirate at (380, −1130), zoom 0.24 | 18.2 (17.5–20.7) | 18.8 (17.9–19.7) | 26.0 (24.0–31.1) | 26.4 (25.6–28.4) |

La Perla compares open water with an active rescue at the same position. Its p95 rose 3.7 ms, within the 6.2 ms range of the new runs. All ranges overlapped. The pursuit samples end before the boarding rush. These measurements cover one desktop GPU. A separate accelerated sail cycled through the four sea states and three quality settings over 606 simulated seconds. The 159 meshes, 80 materials, 58 textures and 14 lights returned to their starting counts. Retained JavaScript heap rose 5.8 MB after collection.

## Earlier moving-frame measurements

On 12 December 2026 a production build ran in headless Windows Edge 159 on Intel UHD 0x9BC4 via ANGLE D3D11 at 1280 × 720, DPR 1. Each preset started on the same breeze course at full sail, with 17 kn wind, hour 17.6, zoom 0.15 and wind lines off. After warm-up, the lab recorded 1,200 moving frame intervals per preset.

| Preset | Duration | Median | p95 | p99 | Maximum |
|---|---:|---:|---:|---:|---:|
| Medium | 11.11 s | 9.5 ms | 11.5 ms | 12 ms | 12.5 ms |
| High | 15.35 s | 12.5 ms | 17 ms | 18.5 ms | 40.5 ms |

These short windows measure the whole render loop. They cannot isolate the cost of the new passes or predict sustained performance. An earlier 360-frame sample on High included a 167.9 ms frame while other checks were running.

The subsequent [sailcloth](provenance/ships.md#canvas-under-sail) and [offshore terrain](provenance/world.md) pass used the same route and settings. On High, a 1,200-frame window during checks had a 14 ms median and 19.5 ms p95 with two frames above 50 ms. A second window after the checks finished had a 14 ms median, 18.5 ms p95 and 29.5 ms maximum. The production build used the same 1280 × 720 Intel UHD setup.

## Water review, third pass

Medium uses one water program at every weather state and hour. The reflected cloud gradient takes over between 0.72 and 0.93 overcast. The pressure slope fades under diffuse daylight and returns as the sky darkens. Direct glints still use the per-pixel normal. The foreground keeps its capillary sample in a storm. The texture footprint sets its weight and the cloud cover narrows its visible range. The spilling front uses per-pixel crest compression and swirl at every hour. In rough and breaking seas, the foam texture brightens individual bubble walls on the near lip, fading them out as their projected footprint grows. Changing a quality preset still selects its own material configuration.

The outer edge of each pressure stamp feathers from alpha 0.004 to 0.08. Dense High whitecaps retain a layer of aerated water beneath softer pore walls. Crest and bow spray share the foam illumination. At night the lantern warms a little more of the stern wash. The foam texture takes its screen footprint from camera-relative position and local warp derivatives.

A Kelvin pressure stamp covers at least 2.7 texels in radius. The CPU skips alternate records when their centres are close, keeping the newest stamp, turns, and isolated records. Old, broad bubble plumes use the same test after their surface foam has disappeared. During the five-ship CPU fixture, median paint times on Low, Medium and High were 0.96, 1.32 and 1.09 ms. The corresponding p95s were 1.63, 2.01 and 1.38 ms. Each of three alternating runs measured 225 paints with texture submission disabled. The moving-route frame windows include the actual 576 KiB uploads.

The full transition probe advances calm to storm at 30 Hz, changes the storm hour through dusk and night, and returns to noon. On Windows Edge with parallel shader compilation enabled and on Chromium SwiftShader, the water drew exactly once in all 455 observed frames. Both runs used one water program and recorded zero new water links. The earlier implementation linked a second water program in the same weather change. [Run the transition probe](../.claude/skills/ocean-lab-verify/journeys/weather-transition.md)

A separate paused Intel capture straddled the former dusk switch at 18.895167 hours by ±0.0001 hours. In a 600 × 200 foreground sea crop, round two changed at least one 8-bit channel by eight levels in 29,706 of 120,000 pixels. The single-program surface changed zero pixels by eight levels. Its maximum change was one level. Repeating the same hour reproduced every pixel on both builds.

In the matched 1440 × 810 daytime storm, a 536 × 244 water-only foreground crop measured the Medium crest edges. For pixels where the pixel or its right or lower neighbour reached luminance 85/255, the 90th percentile of the larger one-pixel difference was 35 levels on main, 19 in round two and 50 here. Pixels at or above 150/255 covered 3.3%, 0.3% and 3.1% respectively. The same crop on High reduced the area below 25/255 from 21.9% in round two to 19.2% with the merged land and sky.

### Paused and sailing costs

Windows Edge 158 used Intel UHD Graphics 0x9BC4 through ANGLE D3D11. Three paired rounds alternated main 13a9b22 and this revision, both with the approved land and sky. Both production builds used a 1920 × 1080 viewport at DPR 1. Low rendered 1280 × 720, Medium and High 1920 × 1080. Each pose received 76 warm-up frames, then 160 measured frames while paused or 400 under sail. Values are the median of the three run-level percentiles. The indexed water draw yielded 3,156 valid GPU queries with zero disjoints. The clock hours for the three 40 kn storm rows were 15.0, 19.15 and 23.0. [All 72 timing windows](provenance/water-round-three-timings.csv)

| Pose | Preset | Main frame p50 / p95, ms | Revised frame p50 / p95, ms | Main water GPU p50 / p95, ms | Revised water GPU p50 / p95, ms |
| --- | --- | ---: | ---: | ---: | ---: |
| Midday | Low | 7.0 / 7.2 | 7.0 / 7.1 | 4.19 / 4.29 | 4.25 / 4.32 |
| Midday | Medium | 14.1 / 16.7 | 13.8 / 15.6 | 8.27 / 8.61 | 7.70 / 8.03 |
| Midday | High | 14.6 / 16.3 | 16.1 / 17.7 | 9.05 / 9.29 | 10.56 / 11.00 |
| Cala coast | Low | 8.0 / 9.1 | 8.3 / 9.2 | 3.89 / 3.95 | 3.88 / 3.98 |
| Cala coast | Medium | 18.4 / 20.0 | 17.2 / 19.0 | 7.80 / 8.21 | 7.02 / 7.33 |
| Cala coast | High | 19.4 / 22.8 | 22.8 / 26.1 | 8.54 / 9.17 | 11.79 / 12.48 |
| Storm, daylight | Low | 7.4 / 8.3 | 7.0 / 8.6 | 3.09 / 3.15 | 2.95 / 3.02 |
| Storm, daylight | Medium | 15.1 / 16.6 | 15.4 / 18.0 | 6.22 / 6.46 | 6.43 / 6.87 |
| Storm, daylight | High | 16.1 / 19.3 | 18.8 / 21.5 | 6.99 / 7.23 | 9.64 / 10.62 |
| Storm, dusk | Medium | 20.8 / 24.1 | 21.1 / 24.4 | 11.41 / 13.85 | 11.68 / 14.26 |
| Storm, night | Medium | 20.7 / 23.6 | 21.1 / 24.4 | 11.15 / 13.69 | 11.77 / 13.04 |
| Coastal passage under sail | Medium | 15.6 / 17.4 | 14.4 / 16.6 | 8.09 / 8.29 | 7.43 / 7.75 |

For the moving coastal passage the brig sailed east off Cala at full sail, under a 12 kn northwesterly. Each revised window covered 104–111 m, ending at about 8.2 kn, and submitted 54–58 wake textures. The complete frame measured 14.4 ms at p50 and 16.6 ms at p95. The median and p95 meet the 16.7 ms budget on this route. The median of its three p99s was 18.0 ms. The paused Medium daytime storm meets the median budget at 15.4 ms. Its p95 was 18.0 ms. The dusk and night storm medians both exceed the budget.

## Stern lantern follow-up timings

The [stern lantern change](sea-rendering.md#stern-lantern-visibility) packs up to eight lamp positions for the water shader.

Three alternating paired runs on Intel UHD compared aa704c8 with this follow-up, using the same two paused 40 kn storm cameras, native resolution, warm-up, sample windows and GPU timer as the third-pass table. Values are the median of three run-level percentiles. All 468 water-draw queries were valid, with zero disjoints. [Twelve timing windows](provenance/water-lantern-timings.csv)

| Medium at 1920 × 1080 | Main frame p50 / p95, ms | Follow-up frame p50 / p95, ms | Main water GPU p50 / p95, ms | Follow-up water GPU p50 / p95, ms |
| --- | ---: | ---: | ---: | ---: |
| Dusk, 19.15 h | 21.1 / 23.8 | 17.1 / 19.1 | 11.69 / 12.64 | 7.56 / 7.94 |
| Night, 23 h | 21.2 / 23.2 | 17.3 / 19.7 | 11.73 / 12.71 | 7.55 / 8.04 |

The follow-up lowers the frame median in both scenes. Both storm medians remain above the 16.7 ms frame budget.

## Water review, second pass

The second audit ranked the visible defects against the sailing, storm and wild-shore concepts.

| Priority | What the camera showed | Change |
| --- | --- | --- |
| 1 | Sharp diamonds and straight bars cut through the sunset and moonlit wake. Kelvin foam formed beads and crowded the inside of a turn. | Resolve the pressure train over several world texels, use a smooth bow slope, and limit the inner arm by the recorded turn. |
| 2 | A milky cyan stern obscured the lantern and sunset. Foam on the brig and the rough sea lost its pores. | Put entrained air beneath the reflection, light the spume from the sky and stern, and cut holes at the scale of the foreground foam. |
| 3 | Hard green edges beside dark rock contrasted with missing wash at the sandy beach. Directional bands showed through the bottom. | Read the bed slope, give dark limestone and pale sand separate optical colours, and resolve the waterline wash and narrow spilling crests. |
| 4 | Grey chop stripes dominated the storm. Small rain rings cost GPU time even under breaking crests. | Broaden the baked wave directions, soften grazing chop, simplify the Medium storm sky and fade out rain rings in breaking water. |
| 5 | Shaped swell and bow spray were weak away from the solar path. | Add a view-independent crest-light term, shade foam with height and normal, and give the spray two feathered droplet sizes. |

The first pass exposed a crease on the Kelvin arms, diamonds in low-sun reflections and an abrupt stripe beside the bow. At 3.75 m per texel the old pressure stamp covered barely one texel. The wake now writes a squared radial falloff with a minimum radius of 2.7 texels. Four bilinear samples measure the height change one texel to either side. The normalized slope has a 0.4 upper bound. Only pixels with a pressure value above 0.004 take the four samples. The field tracks its occupied rectangle to skip empty water. A Gaussian slope along the hull fades out at the stern. A recorded turn limits the inner offset to three quarters of its local radius of curvature. Each arm spreads from the same five-percent-of-beam bow offset. The steady train has a continuous pressure envelope.

The contact skirt uses the fore and aft anchors and taper ratios shared by the CPU and shader. Tests check all three exported hulls at every buoyancy station, accounting for the shipyard's 92% inset. Separate tests check the pressure peaks on either side of a straight track, the inner arc through a turn across north and the shoreward motion of a surf crest. The track is emitted at −0.48 hull lengths and the bow lies at +0.439225, giving a 0.919225-length handover. Entrained bubbles tint the body colour before Fresnel reflection. Dusk warms the crest transmission, the bubbles darken at night and the stern lantern colours nearby foam.

Medium and High use a 3.23 m lace tile. High uses its pore walls to cut gaps in crest lips, residue, churn and surf. Light direction and crest height shade the foam. Broader crossing chop bands and a warp from the long-wave packets interrupt the directional tile. The High rain-ring centres use a PCG hash and stay within the middle 12% of each cell. The rings fade out as breaking reaches 0.72. Reduced motion holds the swash clock and suppresses airborne spray and rain rings. The spray plume mixes two droplet sizes, starting at 0.12–0.28 m radius, with soft edges in the same daylight, dusk and overcast colours as spume.

Near shore the water reads the same triangulated bed as the terrain. Its optical slope distinguishes wet limestone and kelp from pale sand. High takes bottom variation from an isotropic density channel and concentrates caustics over sunny sand under five metres of water. The shallow collar spans approximately −0.18 to +0.45 m. The outer spilling crest peaks inside 2.5 m, and in this pass the collar faded between 350 and 450 m. At this stage full scene hull reflections, a raised bow wave and new storm spindrift remained deferred.

### Second-pass cost

Medium evaluates the reflected cloud deck, long wind packets and distance haze at swell vertices. The direct sun, moon and lantern highlights still follow the fine surface normal. Round two selected a separate shader above 0.93 overcast during daylight. Round three replaced that switch with a continuous fade in one program. The near capillaries and the spilling front now retain per-pixel detail through the storm, and the pressure ridge takes diffuse light as direct glint fades. High keeps per-fragment sky and bed detail, softens the heavy cloud reflection by two mip levels, and reduces chop contrast at grazing angles. The Medium grid uses 1.4 m near the hull and holds its outer spacing to 8.5 m through the 400 m neighbouring-ship test.

| Resource | Low | Medium | High |
| --- | ---: | ---: | ---: |
| Water draws per frame | 1 | 1 | 1 |
| Maximum fragment texture lookups on the triangulated chart | 6 | 12 | 15 |
| Maximum with a legacy bilinear depth grid | 6 | 13 | 16 |
| GPU wake texture / CPU staging buffer | 576 / 576 KiB | 576 / 576 KiB | 576 / 576 KiB |
| Auxiliary render targets | 0 bytes | 0 bytes | 0 bytes |
| Rain / shared crest / bow quads per ship (fleet bow cap) | 0 / 0 / 0 | 330 / 60 / 40 (200) | 750 / 160 / 70 (350) |

Texture counts are static worst-case source calls in one fragment, before hardware filtering. Regional chart triangles need three elevation posts. The legacy grid needs four. The four pressure taps run only on a live arm. The second-pass Medium daytime storm shader omitted both the pressure taps and the capillary lookup. The current Medium shader fades the pressure slope with cloud cover and daylight, skipping the taps at zero weight. Nearby capillaries remain visible in overcast weather and fade as their pixel footprint grows. The foam lookup requires coverage above 0.01 and visible pores. The source counts exclude vertex work. The CPU still paints the fixed RGBA8 window at up to 10 Hz during steady sailing. Five 30 m hulls sampled at 30 Hz produced median CPU repaint times of 1.84, 2.48 and 2.68 ms on Low, Medium and High, with p95s of 2.54, 3.35 and 3.91 ms. The same three alternating runs on baseline returned 1.10, 1.08 and 1.18 ms at p50. Each window had 225 measured paints with texture submission disabled.

Windows Edge 158 ran the main 6d6e34b and revised production builds on Intel UHD Graphics (0x9BC4, ANGLE D3D11). The 1920 × 1080 viewport used DPR 1. Low rendered 1280 × 720, Medium and High 1920 × 1080. Each pose received 76 warm-up frames and 160 measured frames. Three runs alternated the build order. The table gives the median of the three run-level percentiles. GPU p95 uses the nearest rank among completed timers. All 2,099 water queries were valid, with zero disjoints. The scene and indexed water draw cover different portions of the frame. [All 54 windows](provenance/water-round-two-timings.csv)

| Paused pose | Preset | Before frame p50 / p95, ms | After frame p50 / p95, ms | Before water GPU p50 / p95, ms | After water GPU p50 / p95, ms | Scene draws/frame |
| --- | --- | ---: | ---: | ---: | ---: | ---: |
| Midday | Low | 7.2 / 8.4 | 7.7 / 8.9 | 4.17 / 4.25 | 4.60 / 4.70 | 11 → 11 |
| Midday | Medium | 15.5 / 17.4 | 14.4 / 16.7 | 8.61 / 9.05 | 7.87 / 8.29 | 18 → 18 |
| Midday | High | 15.8 / 18.0 | 17.2 / 19.5 | 9.42 / 9.89 | 11.05 / 11.59 | 20 → 20 |
| Coast | Low | 8.6 / 10.9 | 8.9 / 10.1 | 3.89 / 3.93 | 4.18 / 4.29 | 15 → 15 |
| Coast | Medium | 18.1 / 20.0 | 16.8 / 19.0 | 7.82 / 7.97 | 6.86 / 7.31 | 23 → 23 |
| Coast | High | 18.8 / 20.4 | 22.0 / 24.8 | 8.48 / 8.58 | 11.57 / 12.59 | 24 → 24 |
| Storm | Low | 7.5 / 8.3 | 7.5 / 9.4 | 3.09 / 3.13 | 3.09 / 3.23 | 10 → 10 |
| Storm | Medium | 15.7 / 17.5 | 14.2 / 16.7 | 6.24 / 6.42 | 4.99 / 5.09 | 19 → 19 |
| Storm | High | 16.5 / 19.0 | 18.9 / 21.1 | 7.03 / 7.18 | 9.41 / 9.88 | 21 → 21 |

At native 1080p on Intel UHD, Medium's paused frame median was 14.4 ms at midday and 14.2 ms in the 40 kn storm. Both medians are below the 16.7 ms target. Both p95s round to 16.7 ms, leaving no measurable p95 margin at this precision. Main measured 15.5 / 15.7 ms at p50 on the same poses. The coastal Medium median was 16.8 ms. High spent its largest increment on the close, charted bed at Cala Velastra.

The live probe compared 600 GPU samples with the inverse CPU surface. The maximum height error was 0.152 mm on Intel UHD and 0.318 mm on Chromium SwiftShader. Each driver reproduced the paused storm pixels after context loss and restoration, and exercised the three quality presets, rain gating and a frozen swash clock under reduced motion. A separate Intel run compiled and exercised the three presets with the shared sky gradient from the land branch at 0f1ad03. SwiftShader provided correctness evidence only. In a separate paused High view early in the transition from calm to storm, disabling only the rain-ring uniform changed at least one colour channel by two or more 8-bit levels in 17,945 of 201,280 foreground pixels. Re-enabling it reproduced every one of those pixels.

The visual comparison holds time, weather, ship and camera constant across 16 views. The nine audit views are joined by six close-ups and a Medium storm. The comparison includes 44 decoded stills and 76 H.264 clips, with 30 frames in each short clip and 150 in each five-second clip. The full Docker journeys suite passed all 59 cases on SwiftShader with zero retries and zero skips. The production build also passed all 59 on Intel UHD, including wake persistence, reduced motion and pinch zoom.

## Water review, 9 December 2026

The first review compared the brig under way at midday, golden hour, night and in rough weather with the sailing, storm and wild-shore concepts. The table and profiles in this section record that earlier revision. Two views inside Cala Velastra distinguish the bay colour from individual breaking waves. The following priorities came from the matched views.

| Rank | Visible gap | Implementation and limits |
| --- | --- | --- |
| 1 | At close chase the white line floated outside the brig. Astern, the central plume and the two widening arms all had the same milky finish. | Fit the foam skirt to the shipyard loft’s design waterline. Medium and High turn the reflected light at the bow and along the two arms. Surface froth dies first and blue-green entrained bubbles spread through the older wake. Bow droplets spread outward and downwind. |
| 2 | The coast changed from blue to a uniform turquoise band. A broad pale collar pulsed beside the rock. | Medium and High attenuate the red, green and blue components of the bottom light separately along a refracted path through the water. High resolves mottled sand and rock colour and shifting highlights. The bathymetry comes from the region. The material represents the bed colour procedurally. Breakers advance towards decreasing depth, spill into a broken wash and fade across the submerged bar. |
| 3 | Individual bubbles dissolved too early at chase distance, while the whitecaps still covered broad, soft patches. | An eight-metre lace tile breaks up crest, contact and surf coverage on Medium and High. High resolves a second scale of bubble walls close to the camera. The hull's shadowed side and the clear water between breakers stay visible. |
| 4 | Sunlit shoulders on the open sea read weakly between the highlights. A storm flattened the reflection of the overhead cloud shelf. | Daylight scatters through oblique, elevated wave faces. Medium and High read the filtered cloud hemisphere under heavy overcast. The water material can use the dome's shared base sky gradient. High adds footprint-filtered raindrop rings near the observer. Reduced motion suppresses the rings and airborne spray. |
| 5 | Wave shape, distant chop, sun glitter and the lunar path already read across the audit distances. | Retain the shared displacement spectrum and inverse sampler, the three filtered optical scales, distance haze and the broadening specular lobe. At this stage full scene refraction and reflected harbour geometry remained open. No additional evidence here justified an FFT, WebGPU renderer or full-resolution scene capture. |

The ring buffer holds up to 183 stern positions per source. Its 384 × 384 RGBA8 window covers 1,440 m, anchored to world texels. R contains the short-lived surface foam, G the candidate hull index, B the longer-lived bubbles and A the pressure ridge. The hull's heading at emission determines each arm as the stern turns. The deep-water envelope opens at about 19.5° per side. The ridge changes optical normals only. Foam and bubbles last up to 24 and 58 voyage-scaled seconds respectively, about 5.6 and 13.5 seconds of lab time at the current voyage scale. A fishing boil writes only R. Changing quality repaints at the paused simulation time without clearing track history.

| Water cost | Low | Medium (default) | High |
| --- | ---: | ---: | ---: |
| Main surface draws per rendered frame | 1 | 1 | 1 |
| Fragment texture lookups, upper bound at one covered pixel | 6 | 7 | 9 |
| Wake texture, GPU bytes | 589,824 | 589,824 | 589,824 |
| Auxiliary render-target bytes | 0 | 0 | 0 |
| Maximum rain / shared crest / bow quads per ship (fleet bow cap) | 0 / 0 / 0 | 470 / 90 / 40 (200) | 750 / 160 / 70 (350) |

The lookup count is a shader-source proxy. It counts calls before hardware filtering and excludes vertex fetches. Two wind-scale samples are common. Capillaries, the sky reflection, the wake window and its exact hull lookup are conditional. Medium adds lace. High can also read fine bubble walls and a bottom sample. The rain rings use arithmetic. The wake texture was previously 294,912 bytes. Its CPU staging buffer matches the GPU allocation, and each repaint uploads the whole window. The usual cadence is 10 Hz with additional repaints after a large window move, a quality change or a new fishing boil. The bounded history already follows turns, fades after stopping and can repaint exactly when paused. A ping-pong target would duplicate that state.

Windows Edge 158 ran the baseline (6d6e34b) and water pass (f53b8da) production builds on Intel UHD Graphics (ANGLE D3D11, device 0x9BC4). The viewport was 1920 × 1080 at DPR 1. Low rendered 1280 × 720, Medium and High 1920 × 1080. The open-sea brig came to the same pose after nine seconds at sail. The coastal camera faced Cala Velastra. A separate set of paired windows used the same brig in a 40 kn storm with rain, airborne spray and a low chase camera. Each paused pose had 76 warm-up frames after positioning and three alternating baseline/candidate pairs of 160 measured frames. The table gives medians of the three run-level statistics. Every window submitted exactly one water draw per measured frame. All 2095 completed GPU timer queries were valid, with zero disjoints. [All 54 measured windows](provenance/water-wake-timings.csv)

| Pose | Preset | Before frame p50 / p95, ms | After frame p50 / p95, ms | Water GPU p50, ms | Scene draws/frame |
| --- | --- | ---: | ---: | ---: | ---: |
| Midday | Low | 7.1 / 8.2 | 7.1 / 8.6 | 4.18 → 4.18 | 11 → 11 |
| Midday | Medium | 15.4 / 17.2 | 17.0 / 19.8 | 8.55 → 10.19 | 18 → 18 |
| Midday | High | 15.8 / 18.6 | 16.9 / 19.3 | 9.05 → 10.55 | 20 → 20 |
| Coast | Low | 8.7 / 10.0 | 8.7 / 10.2 | 3.89 → 3.91 | 15 → 15 |
| Coast | Medium | 18.1 / 20.3 | 20.1 / 21.9 | 7.82 → 9.28 | 23 → 23 |
| Coast | High | 19.1 / 21.2 | 20.7 / 21.7 | 8.50 → 10.34 | 24 → 24 |
| Storm | Low | 7.5 / 8.5 | 7.4 / 8.7 | 3.07 → 2.99 | 10 → 10 |
| Storm | Medium | 16.0 / 18.5 | 18.0 / 20.6 | 6.24 → 8.42 | 19 → 19 |
| Storm | High | 16.5 / 18.7 | 19.7 / 22.4 | 7.02 → 10.12 | 21 → 21 |

The full-frame intervals include the rest of the scene on this shared workstation. The isolated GPU timer covers the indexed water draw. At the coast the Medium frame median rose by 2.0 ms and High by 1.6 ms. High had its largest water-draw increase in the storm, from 7.02 to 10.12 ms. These three paused poses do not establish a moving-route or second-machine frame budget.

A separate Node 24.19.0 run on the i7-10750H timed just the CPU rasterizer. Five 30 m hulls made different straight tracks at 3.0–4.6 m/s with the lab voyage scale. The fixture sampled the ship positions at 30 Hz, warmed for 600 ticks and timed 225 full repaints per window. It alternated the two builds in three rounds with texture submission disabled. Median repaint times on Low, Medium and High moved from 1.22 / 1.32 / 1.25 ms to 1.70 / 1.81 / 1.63 ms respectively. The workstation was shared with browser tests and the candidate p95s ranged from 5.44 to 10.62 ms. Texture upload time was outside this fixture.

The live WebGL probe compared 600 GPU samples with the inverse CPU surface. The largest analytic height difference was 0.32 mm under Chromium SwiftShader and 0.16 mm on Intel UHD. Both drivers reproduced the paused storm pixels after context loss and restoration, with all scene materials ready on each side of the comparison. The probe also exercised quality changes and reduced-motion rain. A separate Intel run exercised the shared gradient from the sky branch (1f5caaf) in the water shader on all three presets.

All 55 production journeys passed on Intel. The full Docker SwiftShader journey suite completed with 52 first-attempt passes. The ambient bus level, waypoint marker visibility and weather image comparison passed on retry. The frontend check passed 546 unit tests and the build succeeded. The PHP sailing replay matched all 675 checkpoints.
