"""Deck stations and original miniature figures. Figure dimensions stay in metres on every hull."""

from math import cos, sin, tau

from crew_loft import (
    BREECHES,
    CLOTH,
    FLESH,
    LEATHER,
    SCARF,
    SOLE,
    TRIM,
    WOOD,
    Figure,
    Region,
    material,
)
from crew_portrait import portrait
from hull import CAPSTAN_Z, deck_surface
from mathutils import Vector
from shipyard import blender_point


def stations(kind, scale):
    sx, sy, sz = scale
    coaster = kind == "lateen-coaster"
    # x and z refer to the unscaled deck plan. Yaw is clockwise from the bow.
    places = [
        (
            "captain",
            0 if not coaster else 0.77,
            -9.48 if kind == "hero-merchant" else -6.30 if not coaster else -8.7,
            0,
        ),
        ("lookout", -1.02, 12.08 if not coaster else 11.6, -26),
        ("capstan", 0.82 / sx, CAPSTAN_Z[kind] - 0.44 / sz, 0),
        ("rail", -2.52, -7.25, -80),
    ]
    if not coaster:
        places += [
            ("capstan", -0.82 / sx, CAPSTAN_Z[kind] + 0.44 / sz, 180),
            ("rail", 2.48, 4.18, 76),
            ("rail", -2.55, 2.95, -66),
            ("watch", 2.10, -13.1, 142),
        ]
    if kind == "three-mast-trader":
        places += [("rail", 2.60, -8.60, 66), ("watch", -2.64, -13.15, -130)]
    result = []
    for job, x, z, yaw in places:
        y = deck_surface(x, z)
        dx = (deck_surface(x + 0.01, z) - deck_surface(x - 0.01, z)) * sy / (0.02 * sx)
        dz = (deck_surface(x, z + 0.01) - deck_surface(x, z - 0.01)) * sy / (0.02 * sz)
        result.append(
            dict(
                job=job,
                x=round(x * sx, 4),
                y=round(y * sy, 4),
                z=round(z * sz, 4),
                slopeX=round(dx, 5),
                slopeZ=round(dz, 5),
                yaw=yaw,
            )
        )
    return result


def capstan_deck(kind, scale):
    """Fit the crowned planks under the sweep of the handspike, in ship metres."""
    sx, sy, sz = scale
    z = CAPSTAN_Z[kind]
    y = deck_surface(0, z) * sy
    fore = deck_surface(0, z + 1 / sz) * sy
    aft = deck_surface(0, z - 1 / sz) * sy
    return dict(
        y=round(y, 5),
        slope=round((fore - aft) / 2, 5),
        crown=round(deck_surface(1 / sx, z) * sy - y, 5),
        sheer=round((fore + aft) / 2 - y, 5),
    )


def handspike(rig, bones, kind, scale, lod):
    sx, sy, sz = scale
    z = CAPSTAN_Z[kind]
    y = deck_surface(0, z) + 0.90 / sy
    pivot = (0, y, z)
    bones["Capstan"] = (pivot, (0, 1, 0))
    if lod < 2:
        rig.bone = "Capstan"
        rig.rod((-1.06 / sx, y, z), (1.06 / sx, y, z), 0.049, "deck", sides=5)
        rig.bone = None
    return {"capstan": pivot}


def legs(f, s, captain):
    x, z = s * 0.153, s * 0.078

    # Toe box, welt, heel and instep. Feet turn out from the ankle.
    def last(i, a, u, y, v):
        w = u * (1 + 0.099 * cos(a) - 0.11 * cos(2 * a))
        return x + w + s * 0.17 * v, y, z + v - s * 0.17 * w

    shoe = [
        (0, 0, 0.065, 0.060, 0.139),
        (0, 0.021, 0.065, 0.061, 0.142),
        (0, 0.025, 0.065, 0.056, 0.138),
        (0, 0.057, 0.063, 0.056, 0.134),
        (0, 0.071, 0.047, 0.054, 0.113),
        (0, 0.095, 0.020, 0.051, 0.081),
        (0, 0.132, 0, 0.046, 0.057),
        (0, 0.153, 0, 0.048, 0.057),
    ]
    if f.simple:
        f.form([shoe[i] for i in [0, 3, 7]], LEATHER, 0, 6, last)
    else:
        f.form(shoe, [SOLE, SOLE] + [LEATHER] * 5, 0, 12, last)
        f.form(
            [
                (x + 0.014 * s, 0.073, z + 0.129, 0.028, 0.011),
                (x + 0.014 * s, 0.088, z + 0.112, 0.027, 0.009),
                (x + 0.014 * s, 0.10, z + 0.095, 0.022, 0.008),
            ],
            TRIM,
            0,
            6,
        )
    # A calf with a rear bulge, a high folded boot top for the skipper,
    # bare shin and below-knee drawstring for the deckhands.
    calf = [
        (x, 0.099, z, 0.039, 0.043),
        (x, 0.16, z, 0.043, 0.046),
        (x, 0.188, z - 0.004, 0.038, 0.041),
        (x - 0.002 * s, 0.257, z - 0.014, 0.045, 0.054),
        (x - 0.007 * s, 0.338, z - 0.010, 0.060, 0.066),
        (x - 0.010 * s, 0.4, z + 0.006, 0.057, 0.056),
        (x - 0.01 * s, 0.484, z + 0.024, 0.049, 0.053),
    ]
    if captain:
        calf = [(a, b, c, w + 0.008, d + 0.009) for a, b, c, w, d in calf]
    f.form(
        [calf[i] for i in [0, 2, 4, 6]] if f.simple else calf,
        LEATHER if captain else FLESH,
        0,
        5 if f.simple else 10,
    )
    if captain and not f.simple:
        f.form(
            [
                (x - 0.009 * s, 0.337, z - 0.010, 0.070, 0.077),
                (x - 0.009 * s, 0.346, z - 0.006, 0.076, 0.079),
                (x - 0.009 * s, 0.415, z + 0.014, 0.072, 0.077),
                (x - 0.009 * s, 0.426, z + 0.017, 0.069, 0.073),
            ],
            [SOLE, LEATHER, SOLE],
            0,
            10,
        )
    k = 0.141 * s
    breeches = [
        (k, 0.413, z + 0.016, 0.061, 0.064),
        (k, 0.425, z + 0.016, 0.072, 0.075),
        (k, 0.452, z + 0.02, 0.072, 0.076),
        (k, 0.459, z + 0.023, 0.066, 0.072),
        (k, 0.477, z + 0.027, 0.082, 0.084),
        (k, 0.496, z + 0.035, 0.083, 0.086),
        (k, 0.509, z + 0.037, 0.076, 0.08),
        (k, 0.545, z + 0.036, 0.082, 0.09),
        (0.123 * s, 0.658, z * 0.76 + 0.024, 0.088, 0.096),
        (0.108 * s, 0.749, z * 0.48, 0.097, 0.113),
        (0.09 * s, 0.815, z * 0.20 - 0.012, 0.107, 0.120),
        (0.083 * s, 0.90, -0.008, 0.093, 0.111),
        (0.08 * s, 0.96, -0.01, 0.094, 0.116),
    ]
    if captain:
        breeches = [
            (u, y, v * 0.72, w * 0.94, d * 0.91) if y > 0.61 else (u, y, v, w, d)
            for u, y, v, w, d in breeches
        ]

    def fold(i, a, u, y, v):
        ridge = sin(5 * a + 11 * y) * 0.005
        return u + ridge * sin(a), y + 0.009 * cos(a * 2 + i * 0.55), v + ridge * cos(a)

    if f.simple:
        f.form([breeches[i] for i in [0, 5, 8, 10, 12]], BREECHES, 1, 6)
    else:
        f.form(breeches, BREECHES, 1, 12, fold)


def waist(f, captain):
    # The sash draws the blouse into the waist. The coat opens over the knees
    # and has a rear riding vent between its swept-back tails.
    if captain:
        rows = []
        n = 6 if f.simple else 16
        for s in (-1, 1):
            rows.clear()
            for h, w, d, gap in [
                (0.546, 0.26, 0.211, 0.65),
                (0.56, 0.257, 0.206, 0.63),
                (0.746, 0.228, 0.181, 0.35),
                (0.857, 0.209, 0.162, 0.19),
                (0.95, 0.179, 0.119, 0.065),
            ]:
                row = []
                for j in range(n + 1):
                    t = j / n
                    a = gap + (tau / 2 - gap - max(0, 0.82 - h) * 0.27) * t
                    pleat = 0.016 * cos(a * 9 + s * 0.3) * (0.96 - h) * 2.6
                    y = h + (0.92 - h) * (0.39 * (1 - t) ** 5 + 0.034 * sin(18 * t))
                    # The leading thigh needs extra allowance under the skirt.
                    fullness = max(0, min(1, (0.866 - y) / 0.15)) * max(0, cos(a))
                    row.append(
                        (s * (w + pleat) * sin(a), y, -0.017 + (d + pleat) * cos(a) + 0.045 * fullness)
                    )
                rows.append(row[::s])
            f.surface(rows, CLOTH, 1, caps=False, closed=False)
        if not f.simple:
            for s in (-1, 1):
                f.sweep(
                    [(0.064 * s, 0.909, -0.138), (0.064 * s, 0.909, -0.166), (0.064 * s, 0.909, -0.17)],
                    [0.012, 0.014, 0.009],
                    TRIM,
                    1,
                    8,
                )
    else:
        f.form(
            [
                (0, 0.791, -0.012, 0.084, 0.085),
                (0, 0.845, -0.012, 0.145, 0.116),
                (0, 0.923, -0.01, 0.17, 0.126),
            ],
            BREECHES,
            1,
            8 if f.simple else 14,
        )
    belt = LEATHER if captain else SCARF
    sash = [
        (-0.003, 0.895, -0.01, 0.205, 0.157),
        (0, 0.91, -0.01, 0.205, 0.157),
        (0.003, 0.928, -0.01, 0.196, 0.151),
        (0, 0.936, -0.01, 0.199, 0.149),
        (0, 0.974, -0.01, 0.192, 0.141),
        (0, 0.98, -0.01, 0.187, 0.134),
    ]

    def wrap(i, a, x, y, z):
        return x, y + 0.009 * sin(a) + 0.003 * cos(a * 2 + i), z

    f.form([sash[0], sash[-1]] if f.simple else sash, belt, 1, 8 if f.simple else 18, wrap)
    if captain:
        # A narrow double wrap just above the leather belt. The raised seam
        # falls towards one hip and turns back into the coat at the top.
        silk = [
            (0, 0.968, -0.010, 0.191, 0.137),
            (0, 0.980, -0.008, 0.207, 0.159),
            (0, 0.994, -0.009, 0.212, 0.167),
            (0, 1.000, -0.009, 0.210, 0.164),
            (0, 1.009, -0.009, 0.215, 0.167),
            (0, 1.022, -0.009, 0.213, 0.163),
            (0, 1.027, -0.009, 0.196, 0.138),
        ]
        f.form(
            [silk[i] for i in (0, 1, 5, 6)] if f.simple else silk,
            SCARF,
            1,
            8 if f.simple else 20,
            wrap,
            caps=False,
            region=Region.SASH,
        )
    if f.simple:
        return
    if captain:
        for w, d, cloth in [(0.044, 0.014, TRIM), (0.032, 0.016, LEATHER)]:
            f.form([(0, 0.948 - w * 0.62, 0.14, w, d), (0, 0.948 + w * 0.62, 0.14, w, d)], cloth, 1, 8)
    else:
        for s in [-1, 1]:
            f.form(
                [
                    (-0.157 + s * 0.036, 0.745 + s * 0.045, 0.116, 0.009, 0.009),
                    (-0.146 + s * 0.016, 0.814, 0.11, 0.029, 0.016),
                    (-0.137, 0.921, 0.105, 0.026, 0.018),
                    (-0.132, 0.945, 0.092, 0.033, 0.019),
                    (-0.132, 0.956, 0.080, 0.019, 0.016),
                ],
                SCARF,
                1,
                7,
            )


def jacket(f, captain):
    profile = [
        (0, 0.916, -0.01, 0.161, 0.112),
        (0, 0.927, -0.01, 0.178, 0.13),
        (0, 0.972, -0.009, 0.177, 0.125),
        (0, 0.995, -0.011, 0.2, 0.143),
        (0, 1.017, -0.008, 0.206, 0.147),
        (0, 1.045, -0.012, 0.192, 0.133),
        (0, 1.104, -0.01, 0.19, 0.127),
        (0, 1.21, 0.002, 0.212, 0.142),
        (0, 1.274, 0.003, 0.218, 0.14),
        (0, 1.336, 0.002, 0.222, 0.12),
        (0, 1.370, 0.004, 0.179, 0.102),
        (0, 1.398, 0.01, 0.099, 0.075),
        (0, 1.402, 0.014, 0.072, 0.069),
    ]

    def gather(i, a, x, y, z):
        depth = 0.013 if i in (3, 4, 5) else 0.005
        dr = depth * (0.72 * cos(a * 7 + i * 0.36) + 0.55 * sin(a * 9 - i * 0.65))
        return x + dr * sin(a), y + depth * sin(3 * a + i * 0.85), z + dr * cos(a)

    if f.simple:
        f.form([profile[i] for i in [0, 2, 4, 8, 10, 12]], CLOTH, 1, 8)
    else:
        f.form(profile, CLOTH, 1, 24, None if captain else gather)
    waist(f, captain)
    f.form(
        [(0, 1.364, 0.02, 0.078, 0.075), (0, 1.439, 0.024, 0.062, 0.064), (0, 1.518, 0.028, 0.06, 0.062)],
        FLESH,
        1,
        6 if f.simple else 12,
    )
    if captain and not f.simple:
        # Rolled lapels, the buff waistcoat between them and paired rows of brass buttons.
        levels = [
            (0.963, 0.042, 0.127),
            (1.007, 0.043, 0.134),
            (1.05, 0.044, 0.13),
            (1.12, 0.046, 0.127),
            (1.21, 0.058, 0.143),
            (1.277, 0.081, 0.136),
            (1.32, 0.1, 0.117),
            (1.337, 0.076, 0.115),
            (1.351, 0.088, 0.103),
            (1.4, 0.069, 0.073),
        ]
        for s in (-1, 1):
            lapel = []
            for y, w, z in levels:
                lapel.append(
                    [
                        (s * (w + dx), y, z + dz)
                        for dx, dz in [
                            (0, 0.011),
                            (0.008, 0.015),
                            (0.017, 0.011),
                            (0.047, -0.013),
                            (0.052, -0.023),
                        ]
                    ][::s]
                )
            f.surface(lapel, CLOTH, 1, closed=False, caps=False)
            f.sweep([row[0 if s == 1 else -1] for row in lapel], [0.004] * len(lapel), TRIM, 1, 5)
            for i in (2, 3, 4, 5, 6):
                y, w, z = levels[i]
                f.sweep(
                    [
                        (s * (w + 0.029), y, z - 0.009),
                        (s * (w + 0.029), y, z + 0.007),
                        (s * (w + 0.029), y, z + 0.01),
                    ],
                    [0.01, 0.011, 0.007],
                    TRIM,
                    1,
                    7,
                )
        f.surface(
            [[(-w, y, z + 0.004), (0, y, z + 0.012), (w, y, z + 0.004)] for y, w, z in levels],
            BREECHES,
            1,
            caps=False,
            closed=False,
        )
    collar = [
        (0, 1.357, 0.019, 0.123, 0.099),
        (0, 1.382, 0.023, 0.106, 0.096),
        (0, 1.406, 0.025, 0.093, 0.084),
        (0, 1.419, 0.024, 0.087, 0.085),
        (0, 1.429, 0.023, 0.079, 0.08),
    ]

    def line(i, a, x, y, z):
        return x, y - 0.057 * max(0, cos(a)) ** 4 * (1 - 0.18 * i), z + 0.025 * max(0, cos(a)) ** 3

    f.form([collar[0], collar[-1]] if f.simple else collar, SCARF, 1, 8 if f.simple else 16, line)
    if f.simple:
        return
    for s in [-1, 1]:
        f.form(
            [
                (s * 0.047, 1.167 + 0.029 * s, 0.156, 0.009, 0.007),
                (s * 0.039, 1.216, 0.164, 0.022, 0.012),
                (s * 0.018, 1.282, 0.162, 0.026, 0.016),
                (s * 0.008, 1.339, 0.143, 0.014, 0.016),
            ],
            SCARF,
            1,
            8,
        )
    f.form(
        [
            (0, 1.311, 0.141, 0.02, 0.018),
            (0, 1.338, 0.146, 0.034, 0.027),
            (0, 1.356, 0.142, 0.03, 0.021),
            (0, 1.36, 0.137, 0.018, 0.016),
        ],
        SCARF,
        1,
        9,
    )


def grip(f, s, center, joint, across, up, forward, r):
    """Fingers curl from the palm over the rim. The thumb opposes the index."""

    def at(x, y, z):
        return center + x * across + y * up + z * forward

    wrist = at(0.005 * s, -0.022, -r - 0.061)
    points = [wrist, at(0.004 * s, -0.008, -r - 0.029), at(0, 0.01, -r - 0.015), at(0, 0.032, -r * 0.55)]
    if f.simple:
        f.sweep(
            [wrist, at(0, 0.007, -0.021), at(0, 0.026, 0.034)],
            [(0.033, 0.03), (0.05, 0.052), (0.039, 0.032)],
            FLESH,
            joint,
            6,
            across,
        )
        return wrist
    f.sweep(points, [(0.033, 0.028), (0.042, 0.027), (0.046, 0.025), (0.041, 0.018)], FLESH, joint, 9, across)
    for i in range(4):
        x = s * (i - 1.5) * 0.021
        length = 1 - 0.12 * max(0, i - 1)
        f.sweep(
            [
                at(x, 0.024, -r * 0.87),
                at(x, r + 0.009, -r * 0.19),
                at(x, r + 0.006, r * 0.56),
                at(x * 0.96, 0.016, r + 0.008),
                at(x * 0.92, 0.012 - 0.024 * length, r + 0.005),
            ],
            [0.0125, 0.012, 0.011, 0.010, 0.0075],
            FLESH,
            joint,
            6,
            across,
        )
    f.sweep(
        [
            at(-s * 0.024, 0, -r - 0.022),
            at(-s * 0.044, -0.007, -r - 0.01),
            at(-s * 0.052, -r * 0.81, -r * 0.61),
            at(-s * 0.043, -r - 0.006, 0.003),
            at(-s * 0.028, -r - 0.005, 0.022),
        ],
        [0.018, 0.017, 0.014, 0.013, 0.008],
        FLESH,
        joint,
        7,
        up,
    )
    return wrist


def arm(f, s, captain, tiller):
    joint = 3
    x_axis = Vector((1, 0, 0))
    y_axis = Vector((0, 1, 0))
    z_axis = Vector((0, 0, 1))
    elbow = Vector((s * 0.286, 1.083, 0.049))
    if captain and tiller:
        joint = 6
        center = Vector((-0.066 + s * 0.108, 1.05, 0.347))
        wrist = grip(f, s, center, joint, x_axis, y_axis, z_axis, 0.031)
        elbow = Vector((s * 0.278 - 0.018, 1.089, 0.046 + s * 0.02))
    elif captain:
        joint = 5
        radial = Vector((s, 1, 0)).normalized()
        center = Vector((0, 1.04, 0.414)) + 0.46 * radial
        wrist = grip(f, s, center, joint, Vector((1, -s, 0)).normalized(), radial, z_axis, 0.033)
        elbow = Vector((s * 0.326, 1.136, 0.119))
    else:
        center = Vector((s * 0.192, 1.05, 0.30))
        wrist = grip(f, s, center, joint, x_axis, y_axis, z_axis, 0.029)
    # The shoulder cap sits inside the sloping shirt yoke. The elbow, cuff and
    # wrist carry a continuous weight gradient in the same section sweep.
    shoulder = Vector((s * 0.209, 1.304, 0.003))
    wheel = captain and not tiller
    points = [
        (s * 0.187, 1.365, 0.006),
        (s * 0.193, 1.347, 0.003),
        shoulder,
        shoulder.lerp(elbow, 0.28),
        shoulder.lerp(elbow, 0.37 if wheel else 0.52),
    ]
    # The raised wheel grip needs a wider bend to clear the inside of the sleeve.
    start = shoulder.lerp(elbow, 0.47 if wheel else 0.62)
    end = elbow.lerp(wrist, 0.40 if wheel else 0.37)
    for t in (0, 0.14, 0.29, 0.49, 0.69, 0.86, 1):
        points.append(start.lerp(elbow, t).lerp(elbow.lerp(end, t), t))
    widths = [0.024, 0.058, 0.079, 0.084, 0.079, 0.084]
    weights = [0, 0, 0.026, 0.098, 0.19, 0.25, 0.29, 0.34, 0.38, 0.43, 0.49, 0.56 if captain else 0.58]
    if captain:
        widths.extend([0.078, 0.081, 0.073, 0.075, 0.066, 0.068])
        lower = [
            (0.47, 0.067, 0.65),
            (0.49, 0.083, 0.66),
            (0.53, 0.084, 0.69),
            (0.58, 0.076, 0.72),
            (0.81, 0.069, 0.86),
            (0.84, 0.07, 0.87),
            (0.86, 0.053, 0.89),
            (0.94, 0.048, 0.96),
            (1.08, 0.04, 1),
        ]
        cloth = [CLOTH] * 12 + [TRIM, CLOTH, CLOTH, CLOTH, TRIM, CLOTH, SCARF, SCARF]
    else:
        widths.extend([0.075, 0.078, 0.081, 0.069, 0.063, 0.057])
        lower = [
            (0.56, 0.05, 0.74),
            (0.78, 0.038, 0.87),
            (0.91, 0.034, 0.95),
            (1.09, 0.029, 1),
        ]
        cloth = [CLOTH] * 10 + [FLESH] * 5
    points.extend(elbow.lerp(wrist, t) for t, _, _ in lower)
    widths.extend([r for _, r, _ in lower])
    weights.extend([w for _, _, w in lower])
    if f.simple:
        indices = [0, 2, 5, 9, 11, len(points) - 1]
        f.sweep(
            [points[i] for i in indices],
            [widths[i] for i in indices],
            CLOTH if captain else [CLOTH] * 3 + [FLESH] * 2,
            joint,
            6,
            weights=[weights[i] for i in indices],
        )
    else:
        f.sweep(
            points,
            [(r, r * (1.09 if i < 9 else 0.95)) for i, r in enumerate(widths)],
            cloth,
            joint,
            12,
            weights=weights,
        )


OAK = (WOOD, 0.06, 0.06, 0.94, 0.55)


def tackle(f, captain, tiller):
    if not captain:
        if f.simple:
            return
        f.sweep(
            [
                (-0.16, 0.013, 0.36),
                (-0.20, 0.95, 0.32),
                (-0.192, 1.05, 0.30),
                (-0.095, 0.967, 0.314),
                (0.016, 0.939, 0.328),
                (0.108, 0.975, 0.313),
                (0.192, 1.05, 0.30),
                (0.18, 0.98, 0.40),
                (0.18, 0.60, 0.69),
            ],
            [0.015] * 9,
            OAK,
            9,
            6,
            weights=[0, 0.89, 1, 1, 1, 1, 1, 0.86, 0],
        )
        f.sweep([(0.18, 0, 0.69), (0.18, 0.65, 0.69)], [0.034, 0.029], OAK, 9, 6, weights=[0, 0])
    elif tiller:
        # The cranked tiller sweeps to port of the helmsman. Its cross-grip
        # and both hands rotate about the same pintle below the stern.
        points = [
            (-0.18, 0.98, -0.84),
            (-0.55, 1.004, -0.51),
            (-0.635, 1.02, -0.36),
            (-0.655, 1.043, 0.193),
            (-0.62, 1.05, 0.3),
            (-0.535, 1.05, 0.347),
            (-0.38, 1.05, 0.347),
            (-0.352, 1.05, 0.347),
            (0.115, 1.05, 0.347),
            (0.14, 1.05, 0.347),
        ]
        f.sweep(
            points,
            [0.06, 0.051, 0.048, 0.045, 0.043, 0.041, 0.039, 0.032, 0.032, 0.037],
            [OAK] * 6 + [TRIM, OAK, TRIM],
            8,
            5 if f.simple else 9,
            (0, 1, 0),
        )
        f.sweep([(-0.18, 0, -0.84), (-0.18, 1.039, -0.84)], [0.077, 0.072], OAK, 0, 6 if f.simple else 10)
    else:
        f.sweep([(0, 0, 0.49), (0, 1.04, 0.49)], [0.085, 0.067], OAK, 0, 6 if f.simple else 10)
        n = 12 if f.simple else 32
        center = Vector((0, 1.04, 0.414))
        rim = [center + 0.46 * Vector((cos(tau * i / n), sin(tau * i / n), 0)) for i in range(n)]
        f.sweep(rim + rim[:1], [0.033] * (n + 1), OAK, 4, 5 if f.simple else 8, (0, 0, 1), caps=False)
        for i in range(8):
            a = tau * i / 8
            axis = Vector((cos(a), sin(a), 0))
            if f.simple:
                f.sweep([center, center + 0.541 * axis], [0.021, 0.018], OAK, 4, 4, (0, 0, 1))
            else:
                f.sweep(
                    [
                        center + axis * r
                        for r in [0.033, 0.092, 0.13, 0.166, 0.377, 0.409, 0.487, 0.542, 0.555]
                    ],
                    [0.039, 0.03, 0.032, 0.018, 0.02, 0.028, 0.02, 0.025, 0.014],
                    [OAK, TRIM, OAK, OAK, TRIM, OAK, OAK, TRIM],
                    4,
                    7,
                    (0, 0, 1),
                )
        f.sweep(
            [(0, 1.04, 0.356), (0, 1.04, 0.374), (0, 1.04, 0.463), (0, 1.04, 0.477)],
            [0.064, 0.09, 0.09, 0.064],
            [TRIM, OAK, TRIM],
            4,
            6 if f.simple else 14,
        )


def figure(f, captain, tiller):
    for side in (-1, 1):
        legs(f, side, captain)
        arm(f, side, captain, tiller)
    jacket(f, captain)
    portrait(f, captain)
    tackle(f, captain, tiller)


def figures(kind, directory, places):
    mat = material(directory)
    objs = []
    for captain in (False, True):
        for simple in (False, True):
            f = Figure(simple, captain)
            figure(f, captain, kind == "lateen-coaster")
            name = ("Skipper" if captain else "Deckhand") + ("Distant" if simple else "Near")
            obj = f.object(name, mat)
            p = places[0 if captain else 1]
            obj.location = blender_point((p["x"], p["y"], p["z"]))
            objs.append((obj, simple))
    return objs
