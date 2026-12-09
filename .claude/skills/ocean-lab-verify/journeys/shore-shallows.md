# Journey: shore foam and shallow-water colour (by eye)

**Run:** `$S/captures.sh -g 'wild-shore|close-coastal|sheets'` (about 1–2 min), then open
`frontend/lab-captures/sheets/wild-shore.png` and `close-coastal-approach.png`.
**Relies on:** the shore elevation texture (`world.shore`, else `setFallbackShore`) sampled by
`depthAt` in the water shader: `shallow = 1 − smoothstep(0.2, 14, depth)` lifts deep blue to
turquoise; surf foam in a collar 2–6 m deep (wider where the depth changes fast on screen), moving
with lab time, drawn only within 400 m of the camera and fading from 80 m: judge it at close zoom.

| Look for | Wrong when |
| --- | --- |
| Turquoise band over the shoal, fading to deep blue offshore | uniform deep colour up to the beach (shore texture missing or misaligned), or turquoise far from any shore |
| Surf foam along beach and rocks | no foam, or a foam line floating off the beach (texture offset) |
| Water meets terrain without a hard seam or gap | visible seam or sea showing through land |

No automated pixel check: the frame mixes terrain, vegetation and foam, and a colour heuristic
would be tuned to today's art. A regression in alignment shows on both sheets. Also check in a real
browser while sailing along the coast (`?x=…&z=…` near the `wild-shore` chart place), and at night
(foam should stay visible but dim). The physics of shallow water (finite-depth waves, shoaling,
breaking, slower sailing over a shoal) is proved by the [WebGL probe](wave-agreement.md) and the
`shallow water` journey in [hull contact](hull-contact.md); this recipe is only the look.
