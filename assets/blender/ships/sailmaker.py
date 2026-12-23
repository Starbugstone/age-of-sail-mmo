"""Seamed sail lofts, running and standing rig, and the swallowtail house flag."""

from math import sin, cos, pi, tau
from zlib import crc32
from mathutils import Vector
from shipyard import uv
from hull import skin, deck
from beakhead import beakhead, spar_at


def bundle(head, foot, normal, u, v, girth):
    """Where a point of the sail lies once the watch has rolled it up along its yard, gaff or stay."""
    a, b = Vector(head(max(0, u - 0.01))), Vector(head(min(1, u + 0.01)))
    along = (b - a).normalized()
    drop = Vector(foot(0.5)) - Vector(head(0.5))
    drop = (drop - along * drop.dot(along) - normal * drop.dot(normal)).normalized()
    # Fullest in the bunt, nipped in by gaskets, fine at the ends.
    bunt = 0.40 + 0.60 * sin(pi * u) ** 0.7
    nip = 0.72 + 0.28 * abs(sin(GASKETS * pi * u)) ** 0.6
    turn = pi * (2.1 * v - 0.62)
    radius = girth * bunt * nip * (1 + 0.10 * sin(5 * turn + 9 * u))
    # Square canvas is stowed on the fore side of the yard, the rest hangs under its spar.
    seat = normal * 0.13 - drop * 0.05 if normal.z else drop * (girth * 0.85)
    # The clew comes home along the spar with its sheet still made fast.
    return Vector(head(u)) + seat + radius * (normal * cos(turn) - drop * sin(turn))


# Must match the bands drawn by canvasMaterial.ts.
GASKETS = 6


def cloth(batch, bone, lod, length, head, foot, normal, camber, triangular=False):
    """Loft panels between their bent-on edge and the free edge. Blend keys use metres."""
    batch.bone = bone
    # Rig names persist across LODs. Offset the travelling fold on each sheet of canvas.
    phase = tau * crc32(bone.encode("ascii")) / 2**32
    nx, ny = ((24, 14), (12, 8), (8, 5))[lod]
    girth = 0.13 + 0.030 * min(length, 10)
    rows = []
    for j in range(ny + 1):
        v = j / ny
        row = []
        for i in range(nx + 1):
            u = i / nx
            a, b = Vector(head(u)), Vector(foot(u))
            # The free edge stays tensioned at the clews. A deep central belly runs out into
            # the bolt ropes, and the leeches curve with it between the yard and the sheets.
            edge = sin(pi * u) ** 0.85
            deep = sin(pi * v**0.82 * 0.90)
            bow = deep * (0.17 + 0.83 * edge)
            if triangular:
                bow *= 1 - 0.35 * v
            twist = sin(7 * pi * u + v * 1.7) * 0.05 * (0.18 + v) * sin(v * pi * 0.93)
            p = a.lerp(b, v) + normal * (camber * (0.05 * bow + twist))
            idx = batch.vertex(p, 1)
            row.append(idx)
            batch.target(idx, "Gather", bundle(head, foot, normal, u, v, girth))
            # Cloth does not stretch: the free edge rises as the belly draws it forward.
            belly = camber * 0.94 * bow
            rise = Vector((0, 0.42 * v * v * edge * belly * belly / max(3, length), 0))
            batch.target(idx, "Pressure", p + normal * belly + rise)
            if normal.x:
                batch.target(idx, "Backwind", p - normal * (2 * belly))
            # Keep the yard fixed. On triangular sails the rows converge on a single clew,
            # so their phase must converge too or that point tears into a fan.
            across = (u - 0.5) * (1 - v if triangular else 1)
            wave = v**1.3 * (0.35 + 0.65 * edge) * min(1, length / 5)
            if triangular:
                wave *= 1 - v**4
            elif not normal.x:
                wave *= 1 - (1 - edge) * v**3  # sheeted square-sail clews
            fold = 2.4 * pi * across + 2.2 * v + phase
            batch.target(idx, "LuffSin", p + normal * 0.86 * wave * sin(fold))
            batch.target(idx, "LuffCos", p + normal * 0.86 * wave * cos(fold))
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
    rigid.rod((0, h, z), (0, top + 0.65, z - 0.26), 0.34, "spar", tip=0.235, sides=sides)
    rigid.masts.append(((0, h, z), (0, peak, z - 0.65), 0.29))
    rigid.rod((0, top - 0.9, z - 0.39), (0, peak + 0.65, z - 0.65), 0.208, "spar", tip=0.093, sides=sides)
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
    if lod < 2:
        channel(rigid, z, 0.75, -2.95, lod)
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
        rigid.shrouds.append((feet[0], feet[-1], head))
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


def channel(rigid, z, first, last, lod):
    """The plank that spreads the shrouds outboard, with knees under it."""
    for s in (-1, 1):
        ends = [skin(at / 15, 0.84, s) for at in (z + first, z + (first + last) / 2, z + last)]
        for (x, y, a), (xx, yy, b) in zip(ends, ends[1:]):
            wide = 0.47
            top = [(x - s * 0.05, y + 0.52, a), (xx - s * 0.05, yy + 0.52, b), (xx + s * wide, yy + 0.47, b), (x + s * wide, y + 0.47, a)]
            low = [(px, py - 0.13, pz) for px, py, pz in top]
            rigid.quad(top[::-s], "pitch")
            rigid.quad(low[::s], "pitch")
            rigid.quad([top[3], top[2], low[2], low[3]][::-s], "gilt")
        if lod == 0:
            for x, y, at in ends:
                rigid.rod((x + s * 0.02, y + 0.02, at), (x + s * 0.40, y + 0.38, at), 0.06, "pitch", sides=4, caps=False)


def pole_mast(rigid, z, peak, lod, rake=0.0):
    """A single stick for lateen yards: no top, no ratlines, three shrouds a side on runners."""
    h = deck(z / 15)
    head = (0, peak, z + rake)
    rigid.masts.append(((0, h, z), head, 0.24))
    rigid.rod((0, h, z), head, 0.31, "spar", tip=0.13, sides=(10, 9, 6)[lod])
    rigid.rod((0, h, z), (0, h + 0.30, z + 0.02 * rake), 0.45, "pitch", tip=0.38, sides=(10, 9, 6)[lod])
    rigid.rod((0, peak - 0.95, z + rake * 0.94), (0, peak - 0.55, z + rake * 0.965), 0.235, "pitch", sides=6)
    for s in (-1, 1):
        for j in range((3, 3, 2)[lod]):
            x, y, at = skin((z - 0.6 - 1.25 * j) / 15, 0.84, s)
            foot = Vector((x + s * 0.12, y + 0.60, at))
            rigid.rod((x, y, at), foot, 0.075, "pitch", sides=4, caps=False)
            if lod < 2:
                block = Vector((s * 0.09, 0, 0))
                rigid.rod(foot - block, foot + block, 0.15, "oak", sides=5)
            rigid.rod(foot, (s * 0.12, peak - 0.8, z + rake * 0.95), (0.044, 0.048, 0.065)[lod], "pitch", sides=4, caps=False)
    return head


def lateen(r, bones, name, z, rake, peak, low, high, clew, lod, x=0.0):
    """One long yard slung at the mast and bent all along its triangular sail."""
    low, high = Vector((x, *low)), Vector((x, *high))
    # The sling is where the yard crosses the mast.
    t = (low.z - z - 0.6 * rake) / (low.z - high.z)
    pivot = low.lerp(high, t)
    tack, head = low.lerp(high, 0.02), low.lerp(high, 0.975)
    fore_aft(r, bones, name, (0, pivot.y, pivot.z), tack, head, (x, *clew), lod)
    r.bone = name
    # Two spars fished together: thick in the middle, whippy at the peak.
    middle = low.lerp(high, 0.45)
    for a, b, start, tip in ((low, middle, 0.10, 0.17), (middle, high, 0.17, 0.055)):
        r.rod(a, b, start, "spar", tip=tip, sides=8 - lod)
    if lod < 2:
        for f in (0.36, 0.45, 0.54):
            p = low.lerp(high, f)
            along = (high - low).normalized() * 0.11
            r.rod(p - along, p + along, 0.195, "cord", sides=6)
    r.bone = None


def running_line(rig, moving_end, fixed_end, joint, radius):
    """A taut rope from a turning spar or sail corner to a fixed belay. Only its two ends are pinned,
    so it stays straight however far the yard is braced round."""
    first = len(rig.vertices)
    rig.rod(moving_end, fixed_end, radius, "cord", sides=4, caps=False)
    rings = []
    for end, bone in enumerate((joint, "Belay")):
        ring = range(first + 4 * end, first + 4 * end + 4)
        rig.shared += [(k, bone, 1) for k in ring]
        rings.append((ring, 1 - end))
    return rings


def halyards(rig, z, peak, after, lod):
    """Slack falls from the masthead to the pins at the foot, and a signal line aft. These swing in the wind."""
    if lod == 2:
        return
    spans = 6 - 2 * lod
    lines = [((side * 0.16, peak * f, mast_axis(z, peak, peak * f) - 0.16), (side * x, deck((z - 0.86) / 15) + 0.98, z - 0.86))
             for side in (-1, 1) for f, x in ((0.93, 0.25), (0.64, 0.75))]
    if after is not None:
        lines += [((side * 0.06, peak, mast_axis(z, peak, peak) - 0.1), (side * 1.5, deck(after / 15) + 1.15, after)) for side in (-1, 1)]
    for a, b in lines:
        a, b = Vector(a), Vector(b)
        sag = (b - a).length * 0.02
        first = len(rig.vertices)
        rig.chain([a.lerp(b, i / spans) + Vector((0, 0, -sag * sin(pi * i / spans))) for i in range(spans + 1)],
                  0.028, "cord", sides=3, caps=False)
        for k in range(first, len(rig.vertices)):
            rig.shared.append((k, "Belay", 1))
            rig.sway[k] = sin(pi * ((k - first) // 3) / spans)


def sheet(rig, corner, belay, joint, lod):
    # Move the sheet's end ring with the actual cloth corner on *every*
    # blend shape. This also keeps angled jibs sheeted when backwinded.
    end = Vector(rig.point(corner))
    rings = running_line(rig, end, belay, joint, 0.036)
    if lod == 0:
        # A block at the clew, its shell across the line of the sheet.
        first = len(rig.vertices)
        pull = (Vector(belay) - end).normalized()
        rig.bone = joint
        rig.rod(end + pull * 0.05, end + pull * 0.34, 0.085, "pitch", tip=0.065, sides=5)
        rig.bone = None
        rings.append((range(first, len(rig.vertices)), 1))
    for name, targets in rig.targets.items():
        if corner not in targets:
            continue
        offset = Vector(targets[corner]) - Vector(rig.vertices[corner])
        for ring, share in rings:
            if not share:
                continue
            for i in ring:
                targets[i] = tuple(Vector(rig.vertices[i]) + offset * share)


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
            # Footropes hang in stirrups under the yard for the men aloft.
            horse = [Vector((side * span * (0.03 + 0.46 * i / 8), y - 0.10 - 0.24 * abs(sin(pi * i / 4)) ** 0.7, z - 0.20))
                     for i in range(9)]
            rig.chain(horse, 0.018, "pitch", sides=3, caps=False)
            for i in (3, 6):
                rig.rod(horse[i] + Vector((0, 0.10, 0.10)), horse[i] - Vector((0, 0.03, 0)), 0.022, "pitch", sides=3, caps=False)

    def head(u):
        return ((u - 0.5) * span, y - 0.12 + 0.08 * (2 * u - 1) ** 2, z + 0.045)

    def foot(u):
        return (
            (u - 0.5) * span * 1.14,
            y - drop + min(1.25, drop * 0.15) * sin(pi * u) ** 0.80,
            z + 0.15 + 0.50 * sin(pi * u),
        )

    # Straight edges stand in for the cloth: the yard, then the foot at its mean height.
    rig.canvas.append((name, [head(0), head(1), Vector(foot(0)) + Vector((0, 0.5, 0)), Vector(foot(1)) + Vector((0, 0.5, 0))]))
    rows = cloth(rig, name, lod, drop, head, foot, Vector((0, 0, 1)), min(span * 0.24, drop * 0.36))
    if lod < 2:
        bones["Belay"] = ((0, 0, 0), (0, 1, 0))
        for i, side in ((0, -1), (-1, 1)):
            sheet(rig, rows[-1][i], skin((mast_z - 3.1) / 15, 1, side), name, lod)
            sheet(rig, rows[0][i], skin(max(-13, mast_z - 8.5) / 15, 1, side), name, lod)


def fore_aft(rig, bones, name, pivot, throat, peak, clew, lod, gaff=False):
    bones[name] = (pivot, (0, 1, 0))
    rig.bone = name
    a, b, c = Vector(throat), Vector(peak), Vector(clew)
    if name.startswith("Jib"):
        bones[name] = (pivot, (b - a).normalized())
    if gaff:
        rig.rod(a, b, 0.12, "spar", tip=0.078, sides=7 - lod)
        rig.rod(Vector((0, c.y - 0.34, a.z)), c + Vector((0, 0, -0.52)), 0.115, "spar", tip=0.083)
    else:
        rig.rod(a, b, 0.041, "pitch", sides=4)

    def head(u):
        return a.lerp(b, u)

    def foot(u):
        if gaff:
            return Vector((0, c.y + 0.35 * sin(pi * u), a.z + (c.z - a.z) * u))
        return c + 0.012 * (u - 0.5) * (b - a)

    span = (b - a).length
    rig.canvas.append((name, [a, b, *([Vector(foot(0)), Vector(foot(1))] if gaff else [c])]))
    rows = cloth(rig, name, lod, span, head, foot, Vector((1, 0, 0)), min(1.75, span * 0.12), not gaff)
    if not gaff and lod < 2:
        bones["Belay"] = ((0, 0, 0), (0, 1, 0))
        for side in (-1, 1):
            sheet(rig, rows[-1][len(rows[-1]) // 2], skin((c.z - 2.45) / 15, 1, side), name, lod)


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


# Pole-masted rigs: mast foot, rake, height, then the yard's low and high ends and the clew as
# (height, z), and the side of the mast the yard is slung on. The far edge of one sail overlaps
# the next, so neighbours hang on opposite sides.
LATEEN_RIGS = {
    "lateen-coaster": [("LateenYard", 1.8, 0.5, 18.4, (7.55, 12.0), (23.4, -7.3), (5.25, -11.2), 0.0)],
    "felucca": [
        ("LateenFore", 9.9, 1.6, 16.2, (6.6, 16.4), (20.3, 3.4), (5.6, 1.9), 0.26),
        ("LateenYard", -1.5, 0.9, 18.6, (7.4, 5.9), (23.6, -9.4), (5.6, -12.2), -0.26),
    ],
    "xebec": [
        ("LateenFore", 8.4, 2.3, 18.6, (6.3, 16.6), (22.0, 3.0), (6.0, 1.6), 0.28),
        ("LateenYard", -0.85, 0.9, 21.2, (7.2, 7.4), (26.2, -8.0), (6.3, -8.6), -0.28),
        ("LateenMizzen", -9.2, 0.3, 15.6, (7.0, -4.4), (18.8, -13.9), (6.7, -15.6), 0.28),
    ],
}


def rigging(h, r, bones, kind, lod):
    latin = LATEEN_RIGS.get(kind)
    if latin:
        masts = [(name, z, peak) for name, z, rake, peak, *_ in latin]
        for name, z, rake, peak, low, high, clew, side in latin:
            pole_mast(h, z, peak, lod, rake)
            lateen(r, bones, name, z, rake, peak, low, high, clew, lod, side)
    elif kind == "hero-merchant":
        masts = [("Fore", 7.0, 21.8), ("Main", -4.9, 24.5)]
    else:
        masts = [("Fore", 8.4, 22.0), ("Main", -0.85, 24.9), ("Mizzen", -9.2, 18.3)]
    for name, z, peak in () if latin else masts:
        mast(h, z, peak, lod)
        halyards(r, z, peak, -13.4 if name == masts[-1][0] else None, lod)
        if name != "Mizzen":
            span = 12.8 if name == "Main" else 11.6
            square(r, bones, name + "Course", z, peak, peak * 0.655, span, peak * 0.36, lod)
            square(r, bones, name + "Topsail", z, peak, peak * 0.895, span * 0.71, peak * 0.215, lod)
            square(r, bones, name + "Topgallant", z, peak, peak * 0.986, span * 0.48, peak * 0.092, lod)
    fore = masts[0]
    beakhead(h, lod, "lateen-coaster" if kind == "felucca" else kind)
    z, peak = fore[1], fore[2]
    # Cut a slot between overlapping staysails so they do not intersect at rest.
    jibs = ((17.8, 0.62, 6.0, z + 0.06), (20.12, 0.94, 10.36, z + 4.76))
    if latin:
        jibs = ((18.30, 0.95, 8.25, 12.35),) if len(masts) == 1 else ()
    for j, (end, f, y, clew) in enumerate(jibs):
        # Jibs gather to the sloping stay. The tack remains attached at the bowsprit.
        p = spar_at(end)
        fore_aft(
            r,
            bones,
            "Jib" + str(j),
            p,
            p,
            (0, peak * f, z + latin[0][2] * f if latin else mast_axis(z, peak, peak * f)),
            (0, y, clew),
            lod,
        )
    for a, b in () if latin else zip(masts, masts[1:]):
        y = a[2] * 0.63
        h.rod((0, y, mast_axis(a[1], a[2], y)), (0, b[2] - 0.85, b[1] - 0.65), 0.061, "pitch", sides=5)
    aft = masts[-1]
    if not latin:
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
    if latin:
        # The colours fly from the tallest pole.
        _, z, rake, peak, *_ = max(latin, key=lambda rig: rig[3])
        flag_at = (0, peak + 0.40, z + rake)
        h.rod((0, peak - 0.1, z + rake), (0, peak + 0.62, z + rake), 0.05, "gilt", tip=0.035, sides=5)
    flag(r, bones, flag_at, lod)
    anchors = {"flagTop": flag_at}
    if kind == "hero-merchant":
        peak = (-2.0, 10.05, -15.08)
        h.rod((-2.0, 4.67, -13.95), peak, 0.093, "spar", tip=0.046, sides=7 - lod)
        flag(r, bones, peak, lod, "Ensign", 0.89)
        anchors["ensignPeak"] = peak
    return anchors
