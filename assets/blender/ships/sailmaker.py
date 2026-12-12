"""Seamed sail lofts, running and standing rig, and the swallowtail house flag."""

from math import sin, cos, pi, tau
from zlib import crc32
from mathutils import Vector
from shipyard import uv
from hull import skin, deck
from beakhead import beakhead, spar_at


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
    return rows


def mast_axis(z, peak, y):
    """Point on the correct section of the raked mast, including the topmast lap."""
    h = deck(z / 15)
    top = 0.68 * peak
    if y < top + 0.35:
        return z - 0.26 * (y - h) / (top + 0.65 - h)
    return z - 0.39 - 0.26 * (y - top + 0.9) / (peak + 1.55 - top)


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
        if lod == 2:
            continue
        zz = mast_axis(z, peak, y)
        rigid.rod((0, y, zz), (0, y + 0.15, zz), r, "pitch", sides=sides)
    rigid.box((0, top, z - 0.30), (1.72, 0.23, 1.04), "pitch")
    for s in (-1, 1):
        # Lower shrouds converge at the trestletree.
        feet = []
        for j in range((5, 4, 2)[lod]):
            f = j / ((5, 4, 2)[lod] - 1)
            zz = z + 0.45 - 3.1 * f
            x, y, zz = skin(zz / 15, 0.84, s)
            foot = Vector((x + s * 0.37, y + 0.60, zz))
            rigid.rod((x, y, zz), foot, 0.085, "pitch", sides=4, caps=False)
            head = Vector((s * 0.44, top + 0.02, z - 0.30))
            feet.append(foot)
            if lod < 2:
                # Readable blocks at the feet of the tarred shrouds.
                deadeye = Vector((s * 0.094, 0, 0))
                rigid.rod(foot - deadeye, foot + deadeye, 0.162, "oak", sides=7 if lod == 0 else 4)
                if lod == 0:
                    rigid.rod(foot + deadeye, foot + deadeye * 1.22, 0.088, "pitch", sides=6)
                    upper = foot.lerp(head, 0.042)
                    rigid.rod(upper - deadeye, upper + deadeye, 0.14, "oak", sides=6)
                    for sign in (-1, 1):
                        d = Vector((0, 0, sign * 0.095))
                        rigid.rod(foot + d, upper + d, 0.022, "cord", sides=3, caps=False)
            rigid.rod(foot, head, (0.048, 0.053, 0.065)[lod], "pitch", sides=4, caps=False)
        if lod < 2:
            for j in range(1, (24, 12)[lod]):
                t = j / (24 if lod == 0 else 13)
                rigid.rod(feet[0].lerp(head, t), feet[-1].lerp(head, t), (0.019, 0.026)[lod], "cord", sides=3, caps=False)
        rigid.rod(
            (s * 0.72, top + 0.05, z - 0.34), (0, peak - 0.39, z - 0.62), 0.040, "pitch", sides=4, caps=False
        )
        back = z - 5.0
        rigid.rod(
            skin(back / 15, 0.88, s),
            (0, peak - 0.70, z - 0.64),
            0.043,
            "pitch",
            sides=4,
        )


def running_line(rig, moving_end, fixed_end, joint, radius):
    start = len(rig.vertices)
    rig.rod(moving_end, fixed_end, radius, "cord", sides=4, caps=False)
    moving_ring = range(start, start + 4)
    rig.weights.setdefault(joint, []).extend(moving_ring)
    rig.weights.setdefault("Belay", []).extend(range(start + 4, start + 8))
    return moving_ring


def sheet(rig, corner, belay, joint):
    # Move the sheet's end ring with the actual cloth corner on *every*
    # blend shape. This also keeps angled jibs sheeted when backwinded.
    x, neg_z, height = rig.vertices[corner]
    ring = running_line(rig, (x, height, -neg_z), belay, joint, 0.036)
    for name, targets in rig.targets.items():
        if corner not in targets:
            continue
        offset = Vector(targets[corner]) - Vector(rig.vertices[corner])
        for i in ring:
            targets[i] = tuple(Vector(rig.vertices[i]) + offset)


def square(rig, bones, name, mast_z, peak, y, span, drop, lod):
    # Each sail and its own yard share a joint at the mast parrel.
    pivot = (0, y, mast_axis(mast_z, peak, y))
    z = pivot[2] + 0.27
    bones[name] = (pivot, (0, 1, 0))
    rig.bone = name
    rig.rod(pivot, (0, y, z), 0.16, "cord", sides=5, caps=False)
    for side in (-1, 1):
        rig.rod(
            (0, y, z),
            (side * (span * 0.5 + 0.35), y + 0.08, z),
            0.14 if drop > 5 else 0.10,
            "pitch",
            tip=0.065,
            sides=8 - lod,
        )
        if lod != 2:
            rig.rod((side * span * 0.48, y + 0.08, z), (side * span * 0.50, y + 0.08, z),
                    0.095, "cord", sides=6, caps=False)
        # The lift turns with the yard at one end only. Its peak stays
        # on the mast, even where the upper yard crosses the topmast lap.
        lift = min(y + min(drop * 0.49, 2.1), peak + 0.42)
        rig.bone = None
        running_line(rig, (side * span * 0.49, y + 0.08, z), (0, lift, mast_axis(mast_z, peak, lift)), name, 0.037)
        rig.bone = name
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

    rows = cloth(rig, name, lod, drop, head, foot, Vector((0, 0, 1)), span * 0.13)
    if lod < 2:
        bones["Belay"] = ((0, 0, 0), (0, 1, 0))
        for i, side in ((0, -1), (-1, 1)):
            sheet(rig, rows[-1][i], skin((mast_z - 3.1) / 15, 1, side), name)
            sheet(rig, rows[0][i], skin(max(-13, mast_z - 8.5) / 15, 1, side), name)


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

    rows = cloth(rig, name, lod, (b - a).length, head, foot, Vector((1, 0, 0)), 1.0, not gaff)
    if not gaff and lod < 2:
        bones["Belay"] = ((0, 0, 0), (0, 1, 0))
        for side in (-1, 1):
            sheet(rig, rows[-1][len(rows[-1]) // 2], skin((c.z - 2.45) / 15, 1, side), name)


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
            pivot = (0, 16.3, mast_axis(z, peak, 16.3))
            fore_aft(r, bones, "LateenYard", pivot, (0, 7.7, 11.8), (0, 23.1, -7), (0, 5.25, -11.2), lod)
            r.bone = "LateenYard"
            r.rod((0, 7.55, 12.0), (0, 23.4, -7.3), 0.15, "deck", tip=0.09)
        elif name != "Mizzen":
            span = 12.8 if name == "Main" else 11.6
            square(r, bones, name + "Course", z, peak, peak * 0.655, span, peak * 0.36, lod)
            square(r, bones, name + "Topsail", z, peak, peak * 0.895, span * 0.71, peak * 0.215, lod)
            square(r, bones, name + "Topgallant", z, peak, peak * 0.986, span * 0.48, peak * 0.092, lod)
    fore = masts[0]
    beakhead(h, lod, kind)
    z, peak = fore[1], fore[2]
    # Cut a slot between overlapping staysails so they do not intersect at rest.
    jibs = ((17.8, 0.62, 6.0, z + 0.06), (20.12, 0.94, 10.36, z + 4.76))
    if len(masts) == 1:
        jibs = ((18.30, 0.95, 8.25, 12.35),)
    for j, (end, f, y, clew) in enumerate(jibs):
        # Jibs gather to the sloping stay. The tack remains attached at the bowsprit.
        p = spar_at(end)
        fore_aft(
            r,
            bones,
            "Jib" + str(j),
            p,
            p,
            (0, peak * f, mast_axis(z, peak, peak * f)),
            (0, y, clew),
            lod,
        )
    for a, b in zip(masts, masts[1:]):
        y = a[2] * 0.63
        h.rod((0, y, mast_axis(a[1], a[2], y)), (0, b[2] - 0.85, b[1] - 0.65), 0.061, "pitch", sides=5)
    aft = masts[-1]
    if len(masts) > 1:
        z, peak = aft[1], aft[2]
        end = -14.45
        fore_aft(
            r,
            bones,
            "Driver",
            (0, 6.5, mast_axis(z, peak, 6.5)),
            (0, 0.445 * peak, mast_axis(z, peak, 0.445 * peak)),
            (0, 0.62 * peak, end + 0.9),
            (0, 6.25, end),
            lod,
            True,
        )
        running_line(r, (0, peak * 0.62, end + 0.9), (0, peak * 0.77, mast_axis(z, peak, peak * 0.77)), "Driver", 0.052)
    flag_at = (0, aft[2] + 0.55, aft[1] - 0.65)
    flag(r, bones, flag_at, lod)
    anchors = {"flagTop": flag_at}
    if kind == "hero-merchant":
        peak = (-2.0, 10.05, -15.08)
        h.rod((-2.0, 4.67, -13.95), peak, 0.093, "deck", tip=0.046, sides=7 - lod)
        flag(r, bones, peak, lod, "Ensign", 0.89)
        anchors["ensignPeak"] = peak
    return anchors
