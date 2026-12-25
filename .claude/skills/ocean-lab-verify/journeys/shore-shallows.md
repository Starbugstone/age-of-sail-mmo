# Journey: shore foam and shallow-water colour (by eye)

Refresh the [nine comparison sheets](concept-captures.md) together. Inspect
`frontend/lab-captures/sheets/wild-shore.png` and `close-coastal-approach.png`.
Low blends turquoise over 0.2–14 m of water. Medium and High shade the seabed until it fades
into deep water, at 21 m over rock and at most 28 m over pale sand.
The surf reaches 560 m on Low, 800 m on Medium and 1,000 m on High. Check `surf.ts`, `splash.ts` and
`waterShader.ts` in `packages/ocean/src`; `unit.sh surf splash` covers the wave shape, the openness of
the coast and the bursts. In the game, compare an open headland with a harbour in the same breeze.

| Look for | Wrong when |
| --- | --- |
| Turquoise band over the shoal, fading to deep blue offshore | uniform deep colour up to the beach (shore texture missing or misaligned), or turquoise far from any shore |
| Separate waves rolling in, white where they break, with a thin wash on the sand | no foam, a foam line floating off the beach (texture offset), or waves running out to sea                  |
| Quiet water in basins and in front of a quay                                    | breakers inside a harbour                                                                                  |
| Fans of water on sheer rock as a wave arrives                                  | bursts on a flat beach or without a wave                                                                   |
| Water meets terrain without a hard seam or gap | visible seam or sea showing through land |

No automated pixel check: the frame mixes terrain, vegetation and foam, and a colour heuristic
would be tuned to today's art. A regression in alignment shows on both sheets. Also check in a real
browser while sailing along the coast (`?x=…&z=…` near the `wild-shore` chart place), and at night
(foam should stay visible but dim). The physics of shallow water (finite-depth waves, shoaling,
breaking, slower sailing over a shoal) is proved by the [WebGL probe](wave-agreement.md) and the
`shallow water` journey in [hull contact](hull-contact.md); this recipe is only the look.
