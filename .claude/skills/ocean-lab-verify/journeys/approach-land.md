# Journey: approach land, shoal warning and refloat

Run `$S/run.sh journeys -g 'approach land|shallow water|traffic contact'` against a worktree lab. Footprint grounding, squat, contact events and the pending hysteresis check are in [hull contact](hull-contact.md).

The approach starts 700 m from wild-shore at 11.6 kn, under full sail on a broad reach in 18 kn of wind. Advance one simulated second at a time. At each position check the depth at the brig's centre and 15 m forward at its bow. Require a visible shoal warning at least ten seconds before grounding, then measure from the first scrape sample to grounding. Require less than ten simulated seconds, zero speed and the aground message. The screenshot is saved as aground.png in the journey results.

Hold the starboard helm until the bow has turned 160 degrees from its inbound course. Centre the rudder and sail for one minute. Sample the HUD warning and grounded state each simulated second through the turn and departure. The warning should clear once when the brig refloats. Require the brig to finish afloat and making more than half a knot.

The shallow-water journey compares four seconds of sailing away from the same coast and in deep water with matched wind, heading, sail plan and initial speed. The traffic journey places the brig ahead of the moving trader and steers bow to bow. Check the collision event, vessel identity and loss of speed.
