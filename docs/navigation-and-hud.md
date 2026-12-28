# Navigation, HUD and sound

How the captain steers, plans a route and reads the ship: the compass, minimap and chart, waypoints and the pilot, the camera, the phone layout and the sound mix. The sailing rules behind the pilot are in [wind physics](wind-physics.md#9-tacking-navigation-and-waypoints). Instruments, waypoint estimates and coastal routing specific to the Mediterranean are in [the Mediterranean atlas](mediterranean.md#sailing-instruments-and-settings). The code lives in `@aos/ui` and the [client](client.md).

## The look

Lacquered wood, brass and ink on aged paper, on every screen. [`theme.css`](../frontend/packages/ui/src/theme.css) in `@aos/ui` holds the whole design, and a screen takes it by class.

| Class | Use |
| --- | --- |
| `.m-window` | A dialog: wood panel, brass double frame, header, buttons, inputs and focus rings. It has no specificity, so any rule of the screen itself wins. |
| `.m-paper` | A reading surface. It sets the same tokens to their ink values, so whatever stands on it changes colour with it. |
| `.m-sheet` | The paper page inside a window |
| `.m-button`, `.m-primary` | A button outside a window, and the one main action in gold. A purchase or sale is wax red. |
| `.m-key` | A key hint |

- **Tokens.** `--m-*`. `--m-panel`, `--m-gold`, `--m-raised` and `--m-wax-face` are images: use them in `background` only. Every text colour reaches AA on its own surface.
- **Fonts.** Libre Caslon Text for titles, Alegreya Sans for text, served from `assets/ui`. The two weights the first screen needs are preloaded. Figures line up by default.
- **Icons.** `UiIcon` draws one of the named paths in `icons.ts` in the text colour. `ActionSlot` is a square button with an icon, a name, a key and up to two badges. `HelpNote` keeps an explanation behind a **?**.
- **Motion.** Under 200 ms, on opacity and transform only, and off with reduced motion. Nothing blurs the sea behind a panel: it costs a full-screen pass on each frame.
- **Loading.** The splash is in `index.html`, so it shows before the script arrives, and `LoadingScreen.vue` takes it over. The bar follows time, not downloads.

[Sources and licences](provenance/interface.md)

## The HUD on a wide screen

- **Top left.** `CaptainPlate.vue`: portrait, name, hull, hold and sail, and what the crew is doing (`crewWatch.ts`). The game has no crew numbers, so it shows none.
- **Top right.** The fleet's side and purse, then the round chart with the nearest place under it. The goal in hand from [the captain's log](captains-log.md) hangs below it, in `#quest-slot`.
- **Bottom.** The compass, the helm, and the action bar. Other screens join the bar through the default slot of `SeaToolbar.vue` with an `ActionSlot` of their own.
- **Middle.** The one thing to do now, such as **Dock at Venice**, is a gold button above the helm. **E** presses the first one that is ready ([orders in one tap](#orders-in-one-tap)). A [story](stories.md) that waits is one quiet slip of paper under it, and **E** opens it when there is no order to give. Only one slip shows, and **E** opens that one (`helmSlip` in `helmActions.ts`). Near a [town in crisis](town-crises.md#what-a-captain-reads) a slip with a coloured edge says what it needs. At sea a story comes before it, in a berth it comes first.
- **Chosen ship.** `TargetFrame.vue` shows the ship picked in **Ships**: side, trade, range, speed, **Signals** and **Shadow**.
- **News.** `SeaBanner.vue` announces a landfall with the town's motto (`townMottos.json`), a first sighting, and what a call in port did to the purse. `announcements.ts` decides when.

At 1180 CSS pixels and below the action bar stands in two columns, and a short window puts the goal beside the small chart. At 960 and below the compass moves up under the captain.

A slip from the log gives its lower edge as `--slip-end`. The harbour master's notice, the banner and the chosen ship stand below that edge while it shows. On a phone held sideways there is no room for both, so the slip waits until the banner is gone. At sea on a phone held sideways the slip lies between the thumb pods instead, because the gold orders stand at the top. A new notice at the top of the screen should do the same. On a phone in town a story's slip waits until the log's slip is gone. There the log's slip hangs below the town's buttons, and in landscape beside the standing plate, so the silver stays in view. The docking news is folded behind **News** there, or behind **News & notes** for a signed-in captain.

## Orders in one tap

The gold buttons above the helm ([`helmActions.ts`](../frontend/apps/ocean-lab/src/atlas/helmActions.ts)) always hold the next useful order, at most a few at a time:

- **Dock at …** leads to the town on foot. **Market** beside it docks and opens the market at once, over the ship at her quay, without building the town. Leaving that market returns to the helm.
- **Stop and dock** appears in reach of a quay while the ship still has way on, sails set or a pilot whose course ends close by. It furls, ships the oars, waits until she is below 1 kn and docks. **Weigh and dock** does the same from the anchor. **Stop and fish** and **Anchor and fish** bring her to rest on a ground and cast.
- **Back to course · …** stays for 45 seconds after a touch of the helm or a tap on the water dropped a course with more than 1.5 km to run. It takes up the marks still ahead, and stands beside the orders of a quay. On a phone held sideways the goal and a ship's hail start below the last row of these buttons, however many rows they take. While a pirate waits for an answer to a toll, the buttons make room for it, and E waits with them. A course that ended by itself, or was changed on the chart, is not offered. In solo play a page that reloads under way starts with her sails furled and offers the course for ten minutes. The course is kept in the solo store until it ends, with the place of the ship and the time of the order. Every order has its own entry, also with several tabs, and a course taken up again, edited or resumed is a new order. A dropped course keeps its entry only while no other is under way. A page that loads only reads them, and offers the newest order within 500 m of the ship for as long as its entry stands, with the marks another tab still has ahead. The first course set on that page ends the offer. It is never made after a new start (**Start solo here** on the chart, or `?port=`).

[`useSeaFlow.ts`](../frontend/apps/ocean-lab/src/atlas/useSeaFlow.ts) carries these orders out through the ordinary commands, step by step from the ship's readings, so distance, speed, depth and server refusals are unchanged. Setting sail, rowing or plotting ends a standing order. The anchor is tried once.

In the quay market, **Show … on the chart** leaves for the chart with that port selected. Once a course is set there, the same button becomes **Return to helm**. On foot, a second tap on a destination, or **Go straight there**, skips the rest of the walk.

[`firstVoyage.ts`](../frontend/apps/ocean-lab/src/atlas/firstVoyage.ts) gives a new captain one short hint at a time: set sail, steer, look around, buy a cargo while docked, set a course, dock. The order is that of the log's opening goals, so the hint, the goal and the gold button ask for the same thing. A hint shows the button it means with the button's own icon. It goes when the captain has done the thing, with or without it, and never returns. The × ends them all. They live in the solo store, set no goals and give no rewards.

## Leaving the berth

In solo play **Dock** appears as soon as the pilot has furled, slowed below 1 kn and come within 40 m of her last mark, and docking ends the course. Online it waits until the server has ended the voyage. A waypoint or active route planned at the berth takes effect on **Undock**. Without an order the ship stays furled. See the [departure test](gameplay-demo.md#planning-before-undocking).

A quay can leave the pilot no room to turn her. In solo play he then has her rowed clear first, says so, and takes up the same course once she is more than 48 m from shore. If she is still stuck within 500 m of that spot, he furls and reports the course as blocked. A sail or oar order ends the row clear and keeps the course under manual trim, and one press of **Oars** stops the oars. **Auto sails** or **Row clear of shore** takes her out again on the same course. A pause or the anchor keeps the course too, and **Resume** does the same. A captain's voyage online has the server's pilot, who turns her with the sweeps before he sets sail. A guest has neither. Their course is sailed by the pilot in the page, within the server's coast limits, so hard against a quay it can hang or end as blocked. **Row clear of shore** is offered there, and ends the course. **Row clear of shore** also stays beside **Back to course**, for a ship that finds no way back to her course from where she lies. On a phone the helm shows what the pilot says, or else the destination and the sailing time.

## Compass and charts

The compass, minimap and chart all stay north-up. Camera orbit changes the view of the sea while the compass retains the same geographic reference as both maps. The pale needle is the ship's heading. The cyan arrow starts on the wind's **FROM** side and points inward along the flow. Text names the source and Beaufort force of the true wind. A gold diamond marks the waypoint bearing.

| Quantity | Convention | Regression coverage |
| --- | --- | --- |
| World heading and compass needle | North is 0°, east 90°. The rose stays at 0° rotation and the needle turns clockwise. Display degrees round and wrap to `000°` at north. | [Compass journey](../frontend/e2e/journeys.spec.ts) |
| SVG and canvas angles | Both draw in a right/down screen plane. North is negative screen y. SVG takes clockwise degrees and Canvas takes clockwise radians. A chart marker rotates by its bearing relative to the chart's up bearing. | [Compass journey](../frontend/e2e/journeys.spec.ts), [projection and marker alignment](../frontend/packages/ui/src/chart.test.ts) |
| Wind FROM and flow TO | The flow bearing is FROM + 180°, wrapped once around the dial. Wind from 315° NW flows toward 135° SE. The striped sector stays centred on FROM. | [Compass journey](../frontend/e2e/journeys.spec.ts) |
| Relative bearing | The shortest clockwise difference is positive to starboard. From 359° to 001° it is +2°, and the reverse is −2°. | [Compass geometry](../frontend/packages/ui/src/navigation.test.ts) |
| No-go and points of sail | The last zero-speed angle of the active hull's polar is the inclusive edge of the striped sector. The current brig's half-angle is 36°. Outside it, the geometric true-wind bands start at 75° for beam reach, 105° for broad reach and 150° for running. The band between the no-go sector and beam reach is close-hauled. | [Both tacks at the boundaries](../frontend/packages/ui/src/navigation.test.ts), [hull sector and steering](../frontend/apps/ocean-lab/src/autopilot.test.ts) |

## Waypoints and routes

Click the scene to mark a waypoint on mean sea level at y = 0, or pick a point on either chart. On a scene click the lab checks the terrain height field and the active ship meshes along the ray before the water intersection. The waypoint must be inside the region, deep enough for the current draft and beyond the current arrival radius for a new single waypoint. The chart and the course on the water show the direct bearing. Check the charted coast and shoals when choosing a waypoint.

On the water the course is a line of gilt chevrons that leads to a [marker buoy](../frontend/apps/ocean-lab/src/courseBuoy.ts): a wooden cask with a staff, a red pennant that flies downwind and a lantern after dark. A wood and brass plate over the buoy names the stop and its distance. The chevrons are [part of the sea](sea-rendering.md#the-course-on-the-water), so they keep their place on the waves while the ship sails past them. The whole mark is placed again for every frame. A new course comes up over 0.7 seconds. The mark on a ship that the captain follows glides with her. Where a story sign stands at the mark and can be seen, it takes the place of the plate. Reduced motion shows a new course at once and keeps its light and pennant still. **H** hides it with the HUD.

The helm assist samples each hull's polar at 0.1° intervals and chooses the angle that maximises upwind velocity made good, `polarFactor(θ) × cos θ`. For the merchant brig this is 56.3° off the true wind. A waypoint closer to the wind than that course prompts the tracker to show both tack headings. The assist alternates tacks on the layline and checks the turning footprint for shoals. Sail and rowing orders keep the pilot steering. A/D, the left and right arrow keys or the helm buttons clear the entire route, as do the tracker’s × button and Escape at sea. Anchoring or docking pauses navigation. An unreachable stop pauses the route with its reason, furls the sails and ships the oars. [Planner and recovery](wind-physics.md#9-tacking-navigation-and-waypoints)

Shift-click or Shift+Enter appends a stop. The chart has an **Add stop** toggle for touch and a 12-stop limit. Numbered stops appear on both maps. Select a stop on the chart to drag or remove it. Select a stop in the toolbar and choose **Move stop** to place it at the chart's keyboard target. The chart joins the planned coordinates with straight lines and samples the hull footprint for the current draft at intervals of at most half a beam. A dashed leg and numbered warning indicate a direct line over land or shoal water. The pilot still checks its own course against terrain, and grounding physics still apply.

On departure the pilot starts with a reef if the sails are down. It makes full sail after five seconds of clear conditions, reefs near landings, in a gale or on final approach, and can furl and row when the wind fails. It raises sail again in stages when wind returns. The crew can row straight out of a berth if the first turn under sail would cross the jetty. The automatic pilot checks the other tack when a bank blocks the preferred one. In confined waters it furls sail, tries small heading adjustments and rows through the turn. It gives the oars time to catch water and checks clearance each second. If all courses are blocked, it stops short and asks for a new waypoint. A manual sail or rowing order leaves steering active and overrides automatic trim for that leg. **Auto sails** hands trim back before the next leg. At anchor, weigh first to activate a single destination. A new route there starts paused.

The tracker shows the current stop, its bearing and the sum of the remaining straight-line legs. The compass and 3D marker follow the current stop. At an intermediate stop the pilot starts a fresh TackPlanner for the next leg and keeps the sail plan. For a single waypoint or the last stop, the pilot furls early and ships the oars so the ship can coast to a stop. The tracker shows “Arrived” at rest and keeps the mark until cleared or replaced. Appending a stop then starts the new leg. Clearing a destination by hand preserves the current propulsion orders.

The tracker shows the ship's current tack alongside “Autopilot” or “Auto-tacking” when the helm assist is active. The tracker exposes `money`, `cargo` and `crew` slots for game data.

The ship and traffic readings refresh at 10 Hz. Chart canvases repaint on the next animation frame after the view, size or data changes. Picks use the current view in CSS pixels. The backing buffer scales with pixel density. The full chart draws the rhumb lines and windrose beneath the coast and relief. A town dot sits on land, the landing uses its world footprint and the offshore anchor keeps a navigable target. Chart labels include the controlling faction when the canvas is at least 480 CSS pixels wide. The accessible chart description always includes it. Each hatched fishing ring retains its true radius. If the fish glyph needs to sit outside, selecting it still marks the centre. It measures the painted text and halo in CSS pixels, leaves six pixels between place names and eases them back to their anchors as zoom opens up space. Including names outside the viewport keeps their offsets stable while panning. A waypoint name that would collide with a place name stays in the tracker, and its diamond stays on the chart. Drag or use arrow keys to pan the full chart. On the minimap, the arrow keys move the target. Enter places a waypoint on either chart.

**Help** offers an interface scale and the wind-lines toggle. Wind lines start off. The toggle remembers an explicit choice and uses static marks under reduced motion. Chart, Help, Sound credits and Market are modal. Escape closes the active dialog from its controls or the chart canvas. Outside dialogs, Escape clears the waypoint when focus is outside form controls. Waypoint notices update a mounted status region and clear after six seconds or when the chart closes.

## When the camera turns with the ship

In the Mediterranean game the camera turns with the ship only under the manual helm at sailing distance: keys, touch helm or rudder, with no waypoint or autopilot course, and the camera closer than `OVERVIEW_DISTANCE_M`. While the pilot sails to a waypoint, or once the view is zoomed out, the camera keeps its yaw. It still follows the ship's position, and the captain can still drag to orbit. `cameraFollowsHeading` in [the camera rig](../frontend/apps/ocean-lab/src/cameraRig.ts) makes the decision, and `atlas/sailing.ts` applies it each frame.

`OVERVIEW_DISTANCE_M` is about 94 m, the camera distance at zoom 0.32 where the low chase band ends. This is a tuning default. The game opens at zoom 0.19, about 65 m. Taking the helm back resumes heading follow with the existing smoothing: a 0.75 s time constant, or 2.5 s under reduced motion. Handing the helm to the pilot, or zooming out, holds the yaw the camera has at that moment, so the view never jumps. The island lab (`lab.ts`) leaves `followHeading` on, so its camera works as before. [The camera journey](../frontend/e2e/journeys-camera.spec.ts) drives a waypoint turn, a close manual turn and a zoomed-out manual turn in the game.

## From the captain's eyes

**V**, or the eye button, puts the player behind the captain's eyes at the wheel. The button stands beside **Chart** under the small chart, and under the compass on a phone. A drag looks anywhere from the planks at his feet to almost straight overhead. The wheel or a pinch raises a glass of up to four times. The mast stands straight ahead of the wheel, so the view opens 16° to windward of it, the side the boom leaves open. **C** turns back to that view, at once under reduced motion, and **V** goes back to the view outside, which is where it was left.

[`CaptainView`](../frontend/apps/ocean-lab/src/captainView.ts) borrows the sailing camera after that camera has moved for the frame, and hands it back before it moves again. There is still one camera, so the sky, the sea, the names and the course marks need to know nothing about it.

- **The eye rides the hull as drawn,** heave, heel and pitch included, so the deck stays put under it. The horizon stays level, also under reduced motion: the ship rolls round the captain. His head turns with her heading, under the pilot too.
- **He sees his own hands.** `RigState.captainView` folds away only his head. The eye turns about the middle of it, 14 cm out, and the picture never dips past straight down, so his own neck stays behind him. When she heels, the eye leans out a little further on the high side, and he stands firm at the wheel. The rest of him goes on steering. On Low, which draws no crew, the simple crew mesh comes on, because the wheel is part of it.
- **A tap on the deck plots nothing.** Nor does one on the rail or the raised stern: the hull as it is drawn stops the ray (`drawnHull`).
- **Not in a fight or at a berth.** Those have their own view. One rule in the page (`canLookOut`) shows the button and lets the camera follow it, so nobody is left in the view without the button. The choice is kept, and his eyes come back when they end. It is not saved between visits.

## How the view answers the hand

A drag turns the view with the next frame: the ordered orbit changes at once and the drawn view closes on it with a 30 ms time constant ([`orbitFeel.ts`](../frontend/apps/ocean-lab/src/orbitFeel.ts)). A flick runs on for about a third of a second. After 26 px of rise or fall a drag also tilts, from the deck up to the sky, with the eye kept above the crests. **C** brings the view back behind the ship. **H** hides every control for a clear picture.

[`waterInput.ts`](../frontend/apps/ocean-lab/src/waterInput.ts) sorts the gestures. A finger may roll 11 px, a mouse 6 px, before a tap becomes a drag. A tap that stops a gliding view does only that. A finger held for 480 ms asks about the ship under it and never plots. The page itself neither scrolls nor zooms.

[`CameraDirector`](../frontend/apps/ocean-lab/src/cameraDirector.ts) makes a few gentle moves: towards a port on the last 1.1 km of a course to it, round to the quay once docked, towards a ship whose card is open, down to the nets while they go out or come in, and home again afterwards. Each moment moves the view once, eased at both ends, by turning the captain's own controls. Any drag, wheel or pinch ends the move where it is, and nothing moves again until the moment changes. An overview is never brought down. Reduced motion has no moves, no flick and no surge.

[`HelmFeel`](../frontend/apps/ocean-lab/src/atlas/helmFeel.ts) draws the ship's answer on the frame of the order, alone or on the shared sea: the blade moves, the hull leans into the turn, setting or furling rocks her once with the sound of canvas, she draws a few metres ahead of the view as she gathers way, and a passing gust heels her and fills the sails. It is presentation only. Speeds, headings, wind readings and every movement rule ignore it.

Going ashore never goes dark. The sea drifts slowly closer while the town is built, the quay fades in over it, and the camera comes down from the height of the yards to the captain's shoulder in about three seconds. Any step, tap or drag hurries it. Going back to the helm takes a short dip through dark, which lifts on the sea's second frame. Reduced motion changes at once, both ways.

## Phone layout and local feedback

Local traffic and shoal contacts supply short HUD notices. The [visual response](../frontend/apps/ocean-lab/src/contactMotion.ts) adds damped motion to the render pose only. Reduced motion leaves the notice visible. The client never infers damage, rewards or server outcomes from this effect.

On phones, **Chart** and **Menu** sit beside the current objective. The buoy and a small gilt lozenge mark the destination on the water, and the helm names it with the time to go. Use **Menu** for the ship’s ledger, contracts, piracy and help. Tap the compass to expand the sailing details and minimap controls. Closing the menu leaves the course intact.

On arrival the HUD puts docking, fishing or rescue actions first. The mark and its clear button remain in **Menu**. During a pursuit on a short portrait screen, swipe the hull readings to see the rest of the report. The countdown and orders stay in place as you scroll.

The shared phone look for buttons and windows is in [`mobileProposal.css`](../frontend/apps/ocean-lab/src/atlas/mobileProposal.css). Its window and chart rules carry little selector weight, so a screen that names its own window or button keeps its own look without `!important` or repeated class names. Put new exceptions inside `:where()`, which adds no weight.

The [safe area](../frontend/apps/ocean-lab/src/safeArea.css) applies to controls and dialogs while the sea fills the screen. Some Android custom tabs report zero bottom inset when the system navigation buttons overlap the page. Android reserves the larger of 56 CSS pixels and the reported bottom inset. Browsers that already exclude the bar can show extra sea below the helm. The [compact layout](../frontend/apps/ocean-lab/src/mobileHud.css) starts at widths up to 720 CSS pixels and also covers landscape windows up to 1000 × 500.

The [sailing camera](../frontend/apps/ocean-lab/src/cameraRig.ts) uses the space reserved for the closed instruments and helm. A resize observer measures that space on layout changes. The default opening view pulls back enough to see the coast above the sails. An explicit zoom takes precedence, and opening the instruments or rotating the phone preserves the chosen zoom. [Mediterranean phone journeys](../frontend/e2e/journeys-instruments.spec.ts) exercise touch input, viewport changes and menu focus.

## Fleet standing and purse

One plate always shows the side the whole fleet is on, with its number, and the silver the current captain carries. It is `FleetStanding.vue` in `frontend/apps/ocean-lab/src/atlas`, and [the standing journey](../frontend/e2e/journeys-standing.spec.ts) checks it at sea, on the chart, ashore, in windows and docked, on a phone and a wide screen.

- **Place.** Left of the small chart on a wide screen, in the top right corner ashore and on a portrait phone, beside the compass on a phone held sideways. `standingRoom.css` moves other controls out of its way. In a duel or a Kraken hunt on a phone, the whole report starts below it. **H** hides it with the other controls.
- **Windows.** A modal window covers and disables what is behind it, so the plate moves into the window on top and keeps its place. Windows open below it.
- **Reading it.** Each side has its own flag shape and its name: a crossed ensign for the merchants, a torn black flag with a skull for the pirates, a bare pennant for neutral. `standingStep` in `factions.ts` names the score. The purse is exact below 10,000 silver, then shortened and rounded down. A dash means the value is not known yet.
- **The panel.** Selecting the plate shows the named step, the scale from pirates to merchants with the neutral stretch marked, what moves it, the exact purse and, once the captain has opened the bank, the last balance seen. Standing belongs to the fleet. The purse belongs to this captain alone ([captains](captains.md)). Escape closes the panel before the window under it.
- **Changes.** The difference takes the place of the unit for 4.5 seconds, with an arrow for its direction, and is announced once to screen readers. Reduced motion drops the fade.

Both numbers are for display only, and the server still decides every order. Standing arrives with the movement sync. `usePurse.ts` reads the purse from replies the game already asks for: market and outpost boards, the hold, the bank and tolls. It requests `GET /api/v1/captain/inventory` on joining, on docking, after an order whose reply has no purse, after a toll or a hunt's result, and on returning to the tab after ten seconds. Requests close together become one, and there is no timer. A page read while an order was under way is dropped and asked for again. A solo voyage reads its own save after each write.

## Sound

In the Mediterranean, **Settings** has **Mute sound**, **Master volume**, **Ambience** and **Effects**. **Town sound** toggles the same mute. Signed-in players keep the [mix on their account](api.md#account-sound) across captains, tabs and devices. The solo demo keeps the mix in this browser under `maestrale.mediterranean.solo.sound.v1`. With storage blocked, solo changes last for this page. Guest changes always last for this page only. Neither guests nor signed-in players read or write the solo mix.

The game sets the mix before the first gesture starts Web Audio. A slider previews locally while you drag. Finishing the adjustment or toggling mute saves the change. One save runs at a time and the next carries the latest edits. The usual session checks pick up newer settings from other devices. If a save fails, the mix still works in this tab. **Retry save** in Settings lets you confirm the levels after a conflict. A fresh sign-in restores the server mix and discards pending edits from the previous session.

- Decision (2026-12-07): recorded CC0 field recordings replace the synthesised layers where recordings sound better; the synthesised voices stay as the fallback before decoding finishes or when a file fails, so the game never goes silent or throws.
- One data file, `frontend/packages/audio/src/sounds.ts`, drives the prepare script (`tools/audio/prepare-sailing-audio.mjs`), the engine and the **Sound credits** dialog in **Help**; [`docs/provenance/audio.md`](provenance/audio.md) lists every file and is checked against it by `apps/ocean-lab/src/audioAssets.test.ts`.
- MP3 (44.1 kHz; 96 kbps stereo loops, 64 kbps mono wind and windlass loops and one-shots): every browser decodes it with `decodeAudioData`. Loops are seam-cross-faded offline; the engine also skips any MP3 priming a decoder leaves in (`loopBounds`). 58 files, 4.41 MiB in plain Git.
- Loading is lazy: `start()` runs on the first pointer or key gesture, creates the `AudioContext` and fetches the files from the URL the app passes (`${BASE_URL}assets/audio/`). On a voyage, rain, crickets, bells and dogs wait until first wanted.
- Mix: `levels.ts` maps `SoundConditions` (apparent wind, speed, sea state, sail fill, shore proximity, camera closeness, optional storm intensity) to layer gains and one-shot rates; equal-power cross-fades calm↔rough sea and light↔strong wind. Pure and unit-tested; `writeLayerLevels` fills a preallocated object.
- One-shots: a 4 Hz Poisson scheduler (rates adapt immediately), a minimum gap per kind, never the same variant twice running, random pitch ±6–10 %, gain and stereo position; a fixed pool of voices per kind is the voice budget (an event is skipped, not cut, when the pool is busy). Gulls scale with shore proximity; thunder follows the lightning.
- The effects bus also carries the commanded anchor sounds. The chain starts on release, the splash follows the water impact and the hand winch loops during weighing. Pausing the simulation silences these cues. Each resumes at its simulation-time offset.
- The ambient and effects buses feed the master volume and compressor. Diagnostics shows both bus sliders and the recording load status.

### What the captain hears

[`seaSound.ts`](../frontend/apps/ocean-lab/src/atlas/seaSound.ts) reports what the view draws and where she sails; [`levels.ts`](../frontend/packages/audio/src/levels.ts) turns that into levels. All numbers are tuning defaults, set from measured loudness and not yet judged by ear.

| Sound | Follows |
| --- | --- |
| Wind | Apparent wind: up to 15 % louder and brighter on a beat, softer on a run. A passing gust is heard too. |
| Canvas | Load on the sails. Pinched within 43° of the apparent wind, the luff shakes more often. |
| Creaks | How fast the drawn hull rolls, from the side that takes the strain |
| Rain | The rain in the [weather](weather-service.md) over the ship, on deck and ashore |
| Town | Voices from 1,600 m, full at 200 m, duller with distance and nearly gone at night. A bell about once a minute by day. Far dogs by night. |
| Crickets | A coast close by, at night, from April to October |
| Gulls | Drawn birds, the shore and the town, one tenth as many calls at night |
| Whales and dolphins | [Each spout drawn](wildlife.md#94-sound) |
| Thunder | The lightning. [`strikeAt()`](../frontend/packages/ocean/src/lightning.ts) decides when a bolt falls, where and how far off. The sky draws it and `SeaAudio.thunder` claps once for it, later by its distance at 343 m/s and from its side. Reduced motion draws no flash and keeps the thunder. The island fixture still rolls thunder by chance. |

Weather and places fade over about 12 seconds, the ship's own sounds over 2. The recordings for rain, crickets, bells and dogs load when first wanted, so a voyage that meets none of them downloads none. Everything passes through the ambience or effects volume and the mute.

## Mediterranean sea view and chart

The rules above describe the island fixture. The Mediterranean game follows the same layout principles with its own components in `frontend/apps/ocean-lab/src/atlas`.

- `SeaToolbar.vue` holds **Cargo** (I), **Ships** (N), **Market book** (B), **Log** (L), **Officers** (P) and **Menu**. The officers' button carries `!` when [wages are owed or a speciality waits](ships-company.md#on-screen), and the log's when [a decision or a trait waits](commissions.md#on-screen). `HelmKeys.vue` lists every key in the menu.
- `helmActions.ts` decides which orders are possible now. They appear as gold buttons on desktop and phone. When a quay is close and docking is refused, `quayAdvice` says what to change. An [outpost](economy.md#outpost-provisions) in reach adds its own dock button after the town's, and gets the same advice when no town is near.
- The chart's side panel reads from top to bottom: the course (`CourseCard.vue`), the place chosen, then the ports or the pins.
- The sheet itself is [an engraving from our own data](chart-performance.md#how-the-engraving-is-made). The names of ports try four places round their dot and never cover each other or a sea's name. Great ports have a small picture where there is room.
- Under a port with known prices stands what it pays for the cargo in the hold: the good that brings the most there, with **Best** on the port that pays most in all. A good chosen in the ports list takes the hold's place. A signed-in captain sees only the chosen good, because the hold is not read for the chart.
- The plates over the chart name the goal in hand, with one tap to its place, and the wind. Each stop of the course shows the time to it. Ships in sight are blue dots, and pirates red triangles with the word beside them.
- `ChartLayers.vue` chooses what the chart draws: pins, known markets, food shortages, fishing grounds, ships in sight, the goal, villages, shore sites, and lights and landmarks. On a phone the goal's mark stands clear of the chart's buttons and plates and of the ship, tied to its true place by a line, or by an arrow when the controls cover that place. `sights.ts` places the landmark marks: from a 700 km view inwards, beside a port's name and never on it, lighthouses first, with their own names from 90 km. Coloured price marks always carry a text age in the lists.
- A place that takes provisions carries a small badge on its mark: a sack, `!` when it was short at the last visit, a tick when it was well stocked. The mark's label, the place card and the name over the sea view say the same in words.
- `OutpostVisit.vue` is the window of a docked outpost. It uses the trade desk's styles and the quantity control shared with the order slip (`QuantityPicker.vue`). On a phone the sale sits under the list in one scrolling column.
- Escape goes back one step before it closes the chart.
- Every town name carries `TownPin.vue`. Use `PlacesNamed.vue` under a text that names several towns.
