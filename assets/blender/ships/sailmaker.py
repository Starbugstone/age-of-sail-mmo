"""Seamed sail lofts, running and standing rig, and the swallowtail house flag."""

from math import sin, cos, pi, tau
from zlib import crc32
from mathutils import Vector
from shipyard import uv
from hull import skin, deck


def cloth(batch, bone, lod, length, head, foot, normal, camber, triangular=False):
    """Loft panels between their bent-on edge and the free edge. Blend keys use metres."""
    batch.bone = bone
    # Rig names persist across LODs. Offset the travelling fold on each sheet of canvas.
    phase = tau * crc32(bone.encode("ascii")) / 2**32
    nx, ny = ((20, 12), (12, 7), (7, 4))[lod]
    rows = []
    for j in range(ny + 1):
        v = j / ny
        row = []
        for i in range(nx + 1):
            u = i / nx
            a, b = Vector(head(u)), Vector(foot(u))
            # The free edge stays tensioned at the clews. Broad central belly and smaller
            # diagonal folds run out into the bolt ropes at the corners.
            edge = sin(pi * u)
            bow = sin(v * pi * 0.86) * (0.24 + 0.76 * edge)
            twist = sin(7 * pi * u + v * 1.7) * 0.12 * (0.18 + v) * sin(v * pi * 0.93)
            p = a.lerp(b, v) + normal * (camber * (0.06 * bow + twist))
            idx = batch.vertex(p, 0.84 + 0.16 * edge * sin(pi * v))
            row.append(idx)
            gather = a + (b - a) * (0.04 * v)
            gather.y -= 0.20 * edge * v
            gather += normal * (0.15 * sin(3 * pi * v) + 0.075 * sin(6 * pi * u) * v)
            batch.target(idx, "Gather", gather)
            batch.target(idx, "Pressure", p + normal * (camber * 0.94 * bow))
            if normal.x:
                batch.target(idx, "Backwind", p - normal * (camber * 1.88 * bow))
            # Keep the yard fixed. On triangular sails the rows converge on a single clew,
            # so their phase must converge too or that point tears into a fan.
            across = (u - 0.5) * (1 - v if triangular else 1)
            wave = v**1.3 * (0.35 + 0.65 * edge) * min(1, length / 5)
            if triangular:
                wave *= 1 - v**4
            elif not normal.x:
                wave *= 1 - (1 - edge) * v**3  # sheeted square-sail clews
            fold = 2.4 * pi * across + 2.2 * v + phase
            batch.target(idx, "LuffSin", p + normal * 0.64 * wave * sin(fold))
            batch.target(idx, "LuffCos", p + normal * 0.64 * wave * cos(fold))
        rows.append(row)
    for j in range(ny):
        for i in range(nx):
            coords = [
                (i / nx, j / ny),
                ((i + 1) / nx, j / ny),
                ((i + 1) / nx, (j + 1) / ny),
                (i / nx, (j + 1) / ny),
            ]
            batch.face(
                [rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]],
                [
                    uv("linen", (0.5 + (u - 0.5) * (1 - v * 0.97)) if triangular else u, 1 - v)
                    for u, v in coords
                ],
                True,
            )
    batch.bone = None


def mast(rigid, z, peak, lod):
    h = deck(z / 15)
    top = 0.68 * peak
    sides = (12, 9, 6)[lod]
    # Overlapping lower mast and topmast, with partners, cheeks and a trestletree.
    rigid.rod((0, h, z), (0, top + 0.65, z - 0.26), 0.34, "deck", tip=0.235, sides=sides)
    rigid.rod((0, top - 0.9, z - 0.39), (0, peak + 0.65, z - 0.65), 0.208, "deck", tip=0.093, sides=sides)
    for y, r in (
        (h + 0.27, 0.44),
        (h + 0.49, 0.39),
        (top - 0.40, 0.30),
        (top + 0.35, 0.28),
        (peak - 0.24, 0.13),
    ):
        zz = z - 0.26 * (y - h) / (top - h)
        rigid.rod((0, y, zz), (0, y + 0.15, zz), r, "pitch", sides=sides)
    rigid.box((0, top, z - 0.30), (1.72, 0.23, 1.04), "pitch")
    for s in (-1, 1):
        # Four lower shrouds on each channel, converging above the masthead.
        feet = []
        for j in range((5, 4, 2)[lod]):
            f = j / ((5, 4, 2)[lod] - 1)
            zz = z + 0.45 - 3.1 * f
            x = skin(zz / 15, 0.84, s)[0] + s * 0.15
            y = skin(zz / 15, 0.84, s)[1]
            rigid.rod((x, y, zz), (x + s * 0.22, y + 0.53, zz), 0.083, "pitch", sides=5)
            foot = Vector((x + s * 0.22, y + 0.60, zz))
            head = Vector((s * 0.44, top + 0.02, z - 0.30))
            feet.append(foot)
            if lod == 0:
                rigid.rod(foot, foot + Vector((0, 0.27, 0)), 0.128, "pitch", tip=0.095)
            rigid.rod(foot, head, (0.048, 0.053, 0.065)[lod], "pitch", sides=4)
        head = Vector((s * 0.44, top + 0.02, z - 0.30))
        if lod < 2:
            for j in range(1, (24, 12)[lod]):
                t = j / (24 if lod == 0 else 13)
                rigid.rod(feet[0].lerp(head, t), feet[-1].lerp(head, t), (0.019, 0.026)[lod], "cord", sides=3)
        rigid.rod(
            (s * 0.72, top + 0.18, z - 0.34), (s * 0.10, peak - 0.39, z - 0.62), 0.040, "pitch", sides=4
        )
        back = z - 5.0
        rigid.rod(
            (skin(back / 15, 0.88, s)[0], skin(back / 15, 0.88, s)[1], back),
            (s * 0.13, peak - 0.70, z - 0.64),
            0.043,
            "pitch",
            sides=4,
        )


def running_line(rig, moving_end, fixed_end, joint, radius):
    start = len(rig.vertices)
    rig.rod(moving_end, fixed_end, radius, "cord", sides=4)
    moving_ring = range(start, start + 4)
    rig.weights.setdefault(joint, []).extend(moving_ring)
    rig.weights.setdefault("Belay", []).extend(range(start + 4, start + 8))
    return moving_ring


def square(rig, bones, name, z, y, span, drop, lod):
    # Each sail and its own yard share a joint at the mast parrel.
    pivot = (0, y, z - 0.32)
    bones[name] = (pivot, (0, 1, 0))
    rig.bone = name
    for side in (-1, 1):
        rig.rod(
            (0, y, z),
            (side * (span * 0.5 + 0.35), y + 0.08, z),
            0.14 if drop > 5 else 0.10,
            "pitch",
            tip=0.065,
            sides=8 - lod,
        )
        rig.rod((side * span * 0.48, y + 0.08, z), (side * span * 0.50, y + 0.08, z), 0.095, "cord", sides=6)
        rig.rod(
            (0, y + min(drop * 0.49, 2.1), z - 0.31),
            (side * span * 0.49, y + 0.09, z),
            0.037,
            "cord",
            sides=4,
        )
        if lod == 0:
            for i in range(1, 6):
                x = side * span * i / 12
                rig.rod((x, y + 0.13, z), (x, y - 0.15, z + 0.06), 0.043, "cord", sides=4)

    def head(u):
        return ((u - 0.5) * span, y - 0.12 + 0.08 * (2 * u - 1) ** 2, z + 0.045)

    def foot(u):
        return (
            (u - 0.5) * span * 1.14,
            y - drop + min(1.02, drop * 0.13) * sin(pi * u) ** 0.80,
            z + 0.15 + 0.50 * sin(pi * u),
        )

    cloth(rig, name, lod, drop, head, foot, Vector((0, 0, 1)), span * 0.13)
    if lod < 2:
        bones["Belay"] = ((0, 0, 0), (0, 1, 0))
        for u, side in ((0, -1), (1, 1)):
            for sail_end, anchor, gathers in (
                (foot(u), (side * 3.1, 3.8, z - 3.1), True),
                (head(u), (side * 2.9, 4.0, max(-13, z - 8.5)), False),
            ):
                ring = running_line(rig, sail_end, anchor, name, 0.033)
                if gathers:
                    offset = Vector(head(u)) - Vector(foot(u))
                    for i in ring:
                        x, neg_z, height = rig.vertices[i]
                        rig.target(i, "Gather", Vector((x, height, -neg_z)) + 0.96 * offset)


def fore_aft(rig, bones, name, pivot, throat, peak, clew, lod, gaff=False):
    bones[name] = (pivot, (0, 1, 0))
    rig.bone = name
    a, b, c = Vector(throat), Vector(peak), Vector(clew)
    if name.startswith("Jib"):
        bones[name] = (pivot, (b - a).normalized())
    if gaff:
        rig.rod(a, b, 0.12, "deck", tip=0.078, sides=7 - lod)
        rig.rod(Vector((0, c.y - 0.34, a.z)), c + Vector((0, 0, -0.52)), 0.115, "deck", tip=0.083)
    else:
        rig.rod(a, b, 0.041, "pitch", sides=4)

    def head(u):
        return a.lerp(b, u)

    def foot(u):
        if gaff:
            return Vector((0, c.y + 0.35 * sin(pi * u), a.z + (c.z - a.z) * u))
        return c + 0.012 * (u - 0.5) * (b - a)

    cloth(rig, name, lod, (b - a).length, head, foot, Vector((1, 0, 0)), 1.0, not gaff)


def flag(rig, bones, p, lod, joint="Flag", size=1):
    bones[joint] = (p, (0, 1, 0))
    rig.bone = joint
    x, y, z = p
    rows = []
    nx, ny = (20, 12, 8)[lod], (8, 6, 4)[lod]
    for j in range(ny + 1):
        v = j / ny
        row = []
        for i in range(nx + 1):
            u = i / nx
            notch = 1.28 * (1 - abs(2 * v - 1))
            fly = size * (4.8 - notch * u**4) * u
            fold = 2.5 * pi * u + 0.48 * v + (1.7 if joint == "Ensign" else 0)
            p = Vector(
                (
                    x + size * u * 0.12 * sin(2.5 * pi * u + 0.48 * v),
                    y + size * (-1.54 * v - 0.33 * sin(u * pi) + 0.14 * sin(u * 7) * u),
                    z - fly,
                )
            )
            idx = rig.vertex(p)
            row.append(idx)
            # Gravity folds the fly below the hoist. Keep both ends of the hoist
            # fixed and a little clearance aft of the mast or ensign staff.
            rig.target(idx, "FlagDroop", Vector((
                x + size * 0.24 * u * sin(2 * pi * u + 2.1 * v),
                y - size * 1.54 * v - fly * (0.78 + 0.12 * u),
                z - fly * (0.17 + 0.25 * (1 - u)),
            )))
            rig.target(
                idx,
                "FlagWave",
                p + Vector((size * u * 0.78 * sin(fold), size * u * 0.25 * cos(fold), 0)),
            )
            rig.target(
                idx,
                "FlagReturn",
                p + Vector((size * u * 0.78 * cos(fold), -size * u * 0.25 * sin(fold), 0)),
            )
        rows.append(row)
    for j in range(ny):
        for i in range(nx):
            rig.face(
                [rows[j][i], rows[j][i + 1], rows[j + 1][i + 1], rows[j + 1][i]],
                [
                    uv("ensign", u, v)
                    for u, v in (
                        (i / nx, 1 - j / ny),
                        ((i + 1) / nx, 1 - j / ny),
                        ((i + 1) / nx, 1 - (j + 1) / ny),
                        (i / nx, 1 - (j + 1) / ny),
                    )
                ],
                True,
            )
    rig.bone = None


def rigging(h, r, bones, kind, lod):
    if kind == "hero-merchant":
        masts = [("Fore", 7.0, 21.8), ("Main", -4.9, 24.5)]
    elif kind == "three-mast-trader":
        masts = [("Fore", 8.4, 22.0), ("Main", -0.85, 24.9), ("Mizzen", -9.2, 18.3)]
    else:
        masts = [("Lateen", 1.8, 20.0)]
    for name, z, peak in masts:
        mast(h, z, peak, lod)
        if name == "Lateen":
            fore_aft(r, bones, "LateenYard", (0, 15, z), (0, 7.7, 11.8), (0, 23.1, -7), (0, 5.25, -11.2), lod)
            r.bone = "LateenYard"
            r.rod((0, 7.55, 12.0), (0, 23.4, -7.3), 0.15, "deck", tip=0.09)
        elif name != "Mizzen":
            span = 12.8 if name == "Main" else 11.6
            square(r, bones, name + "Course", z + 0.09, peak * 0.655, span, peak * 0.36, lod)
            square(r, bones, name + "Topsail", z - 0.17, peak * 0.895, span * 0.71, peak * 0.215, lod)
            square(r, bones, name + "Topgallant", z - 0.37, peak * 0.986, span * 0.48, peak * 0.092, lod)
    fore = masts[0]
    h.rod((0, 3.35, 11.75), (0, 6.35, 20.6), 0.245, "deck", tip=0.092, sides=9 - lod)
    h.rod((0, 0.35, 14.18), (0, 6.25, 20.28), 0.073, "pitch", sides=5)
    for s in (-1, 1):
        h.rod((s * 2.35, 3.27, 11.65), (0, 5.73, 18.85), 0.054, "pitch", sides=4)
    z, peak = fore[1], fore[2]
    for j, (end, f, offset) in enumerate(
        ((17.8, 0.72, 0.0), (20.12, 0.93, 1.65)) if len(masts) > 1 else ((18.3, 0.77, 0),)
    ):
        # Jibs gather to the sloping stay. The tack remains attached at the bowsprit.
        p = (0, 5.58 + 0.28 * j, end)
        fore_aft(
            r,
            bones,
            "Jib" + str(j),
            p,
            p,
            (0, peak * f, z + 0.30),
            (0, 6.0 + 1.25 * j, z + 0.06 + offset),
            lod,
        )
    for a, b in zip(masts, masts[1:]):
        h.rod((0, a[2] * 0.63, a[1]), (0, b[2] - 0.85, b[1] - 0.65), 0.061, "pitch", sides=5)
    aft = masts[-1]
    if len(masts) > 1:
        z, peak = aft[1], aft[2]
        end = -14.45
        fore_aft(
            r,
            bones,
            "Driver",
            (0, 6.5, z),
            (0, 0.445 * peak, z - 0.35),
            (0, 0.62 * peak, end + 0.9),
            (0, 6.25, end),
            lod,
            True,
        )
        running_line(r, (0, peak * 0.62, end + 0.9), (0, peak * 0.77, z - 0.4), "Driver", 0.052)
    flag_at = (0, aft[2] + 0.55, aft[1] - 0.65)
    flag(r, bones, flag_at, lod)
    anchors = {"flagTop": flag_at}
    if kind == "hero-merchant":
        peak = (-2.0, 10.05, -15.08)
        h.rod((-2.0, 4.67, -13.95), peak, 0.093, "deck", tip=0.046, sides=7 - lod)
        flag(r, bones, peak, lod, "Ensign", 0.89)
        anchors["ensignPeak"] = peak
    return anchors
