# Journey: approach land, shoal warning and refloat

Run `$S/run.sh journeys -g 'approach land|shallow water|traffic contact'` against a worktree lab. Footprint grounding, squat, contact events and the pending hysteresis check are in [hull contact](hull-contact.md).

The approach starts 700 m from wild-shore with 5 kn of way and full sails. Advance one simulated second at a time. At each position check the depth at the brig's centre and 15 m forward at its bow. Observe the HUD's shoal warning before grounding, then zero speed and the aground message. The screenshot is saved as aground.png in the journey results.

Hold the starboard helm until the bow has turned 160 degrees from its inbound course. A glancing scrape can briefly clear the keel while the ship is still pointing along the bank. Centre the rudder and sail for one minute. Require the brig to be afloat and making more than half a knot.

The shallow-water journey compares four seconds of sailing away from the same coast and in deep water with matched wind, heading, sail plan and initial speed. The traffic journey places the brig ahead of the moving trader and steers bow to bow. Check the collision event, vessel identity and loss of speed.
