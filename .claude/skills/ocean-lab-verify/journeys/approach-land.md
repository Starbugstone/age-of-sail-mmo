# Journey: approach land, shoal warning and refloat

Run `$S/run.sh journeys -g 'approach land|shallow water|traffic contact'` against a worktree lab. `approach land` matches two tests: the opening passage into Cala Velastra (below, last section) and the shoal approach. Footprint grounding, squat, contact events, refloat hysteresis and the pier rule are in [hull contact](hull-contact.md).

The approach starts 700 m from wild-shore at 11.6 kn, under full sail on a broad reach in 18 kn of wind. Advance one simulated second at a time. At each position check the depth at the brig's centre and 15 m forward at its bow. Require a visible shoal warning at least ten seconds before grounding, then measure from the first scrape sample to grounding. Require less than ten simulated seconds, zero speed and the aground message. The screenshot is saved as aground.png in the journey results.

Hold the starboard helm until the bow has turned 160 degrees from its inbound course. Centre the rudder and sail for one minute. Sample the HUD warning and grounded state each simulated second through the turn and departure. The warning should clear once when the brig refloats. Require the brig to finish afloat and making more than half a knot.

The shallow-water journey compares four seconds of sailing away from the same coast and in deep water with matched wind, heading, sail plan and initial speed; it skips candidate poses where `setPose` throws `RangeError` (a quay or pier). The traffic journey places the brig ahead of the moving trader and steers bow to bow. Check the collision event, vessel identity and loss of speed.

## Opening passage to Cala Velastra

`$S/run.sh journeys -g 'approach land: an opening'` (since 569c29b): the default full-sail start
reaches Velastra in 60–90 simulated seconds, peaking above 24 and below 27.6 m of progress per second (hull speed, 6.4 m/s × the voyage scale 4.3, since the sailing-wind floor of 07c9a12 and 387c077), with the
depth ahead shallower than 4 m at least 10 s before stopping. The jetty slows the hull
below 0.5 kn within 30 m of the berth (125, 43) and the brig is **not** grounded: a pier stops a hull but is not seabed.
