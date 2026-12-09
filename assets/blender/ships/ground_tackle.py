"""Starboard bower, with an oak stock across the plane of the palms."""

from math import cos, sin, tau
from shipyard import uv
from hull import skin

EYE = (3.62, 4.12, 12.35)
STOW_ANGLE = 0.72


def bower(hull, rig, bones, lod):
    x, y, z = EYE
    hull.rod((1.1, 3.80, 11.55), (x, y + 0.22, z), 0.24, "oak", sides=4)
    hawse = skin(0.9, 0.79, 1)
    hx, hy, hz = hawse
    # Dark throat and an iron-bound wooden bolster stand proud of the planking.
    hull.rod((hx, hy, hz), (hx + 0.19, hy, hz + 0.09), 0.29, "oak", sides=8)
    hull.rod((hx + 0.17, hy, hz + 0.08), (hx + 0.21, hy, hz + 0.10), 0.18, "pitch", sides=8)
    bones["Bower"] = (EYE, (0, 1, 0))
    rig.bone = "Bower"

    def point(p):
        a, b, c = p
        return (x + a, y + b * cos(STOW_ANGLE) - c * sin(STOW_ANGLE),
                z + b * sin(STOW_ANGLE) + c * cos(STOW_ANGLE))

    def spar(a, b, radius, region="iron", tip=None, sides=5):
        rig.rod(point(a), point(b), radius, region, tip=tip, sides=sides)

    spar((0, -0.15, 0), (0, -2.80, 0), 0.12, tip=0.16)
    for side in (-1, 1):
        spar((0, -2.73, 0), (0, -2.57, side * 0.68), 0.17, tip=0.14)
        spar((0, -2.57, side * 0.68), (0, -1.99, side * 1.17), 0.14, tip=0.07)
        # Forged fluke with a raised ridge on its broad face.
        palm = [(-0.31, -2.23, side * 0.88), (0.31, -2.23, side * 0.88),
                (0, -1.62, side * 1.34), (0, -2.33, side * 1.17)]
        for face in ((0, 1, 2), (0, 3, 1), (0, 2, 3), (1, 3, 2)):
            indices = [rig.vertex(point(palm[i])) for i in (face if side > 0 else face[::-1])]
            rig.face(indices, [uv("iron", u, v) for u, v in ((0, 0), (1, 0), (0.5, 1))])
        spar((0, -0.49, 0), (1.29 * side, -0.54, 0), 0.21, "deck", 0.11, 4)
        if lod < 2:
            spar((0.52 * side, -0.51, 0), (0.62 * side, -0.515, 0), 0.18, sides=4)
    ring = [(0, 0.17 * cos(tau * i / 8), 0.17 * sin(tau * i / 8)) for i in range(9)]
    rig.chain([point(p) for p in ring], 0.056, "iron", sides=4)
    rig.bone = None
    return {"cathead": EYE, "hawse": (hx + 0.21, hy, hz + 0.10)}
