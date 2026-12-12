"""Fair the projecting head into the stem and tie its spars to the hull."""

from math import cos, sin, tau
from mathutils import Vector
from hull import skin

HEEL = Vector((0, 3.35, 11.75))
TIP = Vector((0, 6.35, 20.60))
STEM_FOOT = Vector((0, -2.45, 12.25))
STEM_HEAD = Vector((0, 4.16, 15.10))


def spar_at(z):
    return HEEL.lerp(TIP, (z - HEEL.z) / (TIP.z - HEEL.z))


def stem_at(y):
    return STEM_FOOT.lerp(STEM_HEAD, (y - STEM_FOOT.y) / (STEM_HEAD.y - STEM_FOOT.y))


def beakhead(h, lod, kind):
    """Use one swept oak knee from the stem to the head of the rails.
    The two cheek timbers return into its faces on both sides of the hull.
    """
    sides = (9, 6, 4)[lod]
    h.rod(STEM_FOOT, STEM_HEAD, 0.22, "oak", tip=0.16, sides=sides)
    h.rod(HEEL, TIP, 0.245, "deck", tip=0.092, sides=sides)
    # A stay from the real stem centre, buried inside the timber at both ends.
    eye = stem_at(0.58)
    h.rod(eye, spar_at(20.20), 0.073, "pitch", sides=5 if lod < 2 else 4)
    for side in (-1, 1):
        h.rod(skin(0.77, 0.93, side), spar_at(18.85), 0.054, "pitch", sides=4)

    paint = "umber" if kind == "lateen-coaster" else "blue"
    # Section centres run forward around the cutwater, then sweep up to
    # the gammoning. Each pair is the lower and upper edge of one section.
    profile = [
        (stem_at(1.14), stem_at(3.91)),
        (Vector((0, 2.45, 15.32)), spar_at(15.32)),
        (Vector((0, 3.01, 16.30)), spar_at(16.30)),
        (Vector((0, 3.74, 16.95)), spar_at(16.95)),
    ]
    half = 0.204
    for side in (-1, 1):
        out = Vector((side * half, 0, 0))
        for (lo, hi), (next_lo, next_hi) in zip(profile, profile[1:]):
            # Grain along the ship, with one continuous paint field.
            pts = [lo + out, next_lo + out, next_hi + out, hi + out]
            u, end = (lo.z - 13.5) / 3.5, (next_lo.z - 13.5) / 3.5
            h.quad(pts[::-side], paint, (u, 0.18, end, 0.83))
        h.chain([lo + out for lo, _ in profile], 0.056, "gilt", sides=4)
        # The rails begin in the sheer strakes and finish in the solid knee.
        rails = []
        for upper in (False, True):
            rail = [Vector(skin(s, 0.868 if upper else 0.762, side)) for s in (0.76, 0.82, 0.89)]
            rail += [Vector((side * x, y + (0.61 if upper else 0), z))
                     for x, y, z in ((1.02, 2.86, 14.16), (0.70, 3.07, 15.20),
                                     (0.39, 3.46, 16.12), (0.19, 3.93, 16.84))]
            rails.append(rail)
            h.chain(rail, 0.104 if upper else 0.086, "gilt", sides=(5, 4, 3)[lod])
            if lod < 2:
                h.rod(rail[0] - out * 0.3, rail[0] + out * 0.6, 0.143, "oak", tip=0.11, sides=sides)
        for j in ((4,) if lod == 2 else (3, 4, 5)):
            h.rod(rails[0][j], rails[1][j], 0.086, "oak", tip=0.065, sides=4)
            if lod == 0:
                h.rod(rails[0][j], rails[1][j - 1], 0.037, "deck", sides=4)
        # Gilt roundel with a dark heart and a rim on the cheek.
        if lod == 2:
            continue
        centre = Vector((0, 4.68, 16.42))
        h.rod(centre + out, centre + out * 1.62, 0.292, "gilt", tip=0.252, sides=sides)
        h.rod(centre + out * 1.6, centre + out * 1.83, 0.203, paint, sides=sides)
        if lod == 0:
            for j in range(8):
                a = tau * j / 8
                root = centre + out * 1.85
                ray = Vector((0, cos(a), sin(a))) * (0.19 if j % 2 == 0 else 0.125)
                h.rod(root, root + ray, 0.046, "gilt", tip=0.008, sides=4)
    out = Vector((half, 0, 0))
    for (lo, hi), (next_lo, next_hi) in zip(profile, profile[1:]):
        h.quad([lo - out, lo + out, next_lo + out, next_lo - out], "oak")
        h.quad([hi + out, hi - out, next_hi - out, next_hi + out], "oak")
    lo, hi = profile[-1]
    h.quad([lo - out, lo + out, hi + out, hi - out], "oak")
    if lod == 2:
        return
    h.rod(eye, eye.lerp(spar_at(20.20), 0.054), 0.135, "iron", tip=0.10, sides=sides)
    h.rod(STEM_HEAD, spar_at(STEM_HEAD.z), 0.19, "oak", sides=sides)
    # Lash the sprit over the stem. Tackle tapers with the actual spar.
    tack = 18.30 if kind == "lateen-coaster" else 17.80
    for z in (15.08, 16.72, tack, 18.85, 20.20):
        r = 0.245 - 0.153 * (z - HEEL.z) / (TIP.z - HEEL.z)
        h.rod(spar_at(z - 0.135), spar_at(z + 0.135), r + 0.052, "pitch", sides=sides)
        if lod == 0:
            for dz in (-0.08, 0, 0.08):
                h.rod(spar_at(z + dz - 0.027), spar_at(z + dz + 0.027), r + 0.065, "cord", sides=8)
    h.rod(spar_at(20.43), TIP, 0.133, "gilt", tip=0.105, sides=sides)
