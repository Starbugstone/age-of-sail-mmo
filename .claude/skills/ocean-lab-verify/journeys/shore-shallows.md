# Journey: shore foam and shallow-water colour (by eye)

Refresh the [nine comparison sheets](concept-captures.md) together. Inspect
`frontend/lab-captures/sheets/wild-shore.png` and `close-coastal-approach.png`.
Low blends turquoise over 0.2–14 m of water. Medium and High shade the seabed down to 20 m.
Inspect the close surf band at depths from −0.36 to 3 m. It fades over 350–450 m from the
camera. Check `waterShader.ts` and `shoreWater.ts` in `packages/ocean/src`.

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
