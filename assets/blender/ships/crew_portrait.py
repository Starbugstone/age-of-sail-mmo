"""Heads, tucked hair and headwear for the watch. The head turns as joint 2."""

from math import cos, exp, pi, sin

from crew_loft import EYE, FACE, FLESH, HAIR, HAT, SCARF, SOLE, TRIM, Region

# Chin through crown. Half breadth, front plane, back of cranium and nasal bridge
# are measured relative to the axis of the neck.
PROFILE = [
    (1.440, 0.034, 0.110, 0.032, 0.000),
    (1.448, 0.048, 0.128, 0.004, 0.000),
    (1.459, 0.058, 0.132, -0.016, 0.000),
    (1.477, 0.070, 0.126, -0.035, 0.000),
    (1.484, 0.072, 0.134, -0.042, 0.000),
    (1.490, 0.073, 0.131, -0.046, 0.000),
    (1.496, 0.074, 0.135, -0.050, 0.000),
    (1.511, 0.078, 0.128, -0.056, 0.002),
    (1.518, 0.080, 0.125, -0.060, 0.019),
    (1.525, 0.082, 0.124, -0.065, 0.033),
    (1.532, 0.084, 0.124, -0.068, 0.034),
    (1.549, 0.086, 0.121, -0.071, 0.024),
    (1.561, 0.085, 0.118, -0.072, 0.020),
    (1.572, 0.083, 0.119, -0.073, 0.016),
    (1.582, 0.084, 0.127, -0.072, 0.010),
    (1.591, 0.085, 0.129, -0.071, 0.004),
    (1.616, 0.086, 0.126, -0.066, 0.000),
    (1.649, 0.081, 0.109, -0.051, 0.000),
    (1.676, 0.052, 0.082, -0.020, 0.000),
]


def section(i, a, skipper):
    y, w, front, back, nose = PROFILE[i]
    r = abs(a)
    x = w * sin(a) * (1.035 if skipper else 1)
    z = (front + back + (front - back) * cos(a)) * 0.5

    def peak(center, width):
        return exp(-(((r - center) / width) ** 2))

    if i < 6:
        y += 0.022 * (1 - i / 6) * min(1, r / 1.35) ** 2
    # The mouth and cheek planes sweep back beneath the zygomatic arch.
    z += 0.010 * peak(0.67, 0.30) * exp(-(((y - 1.54) / 0.017) ** 2))
    z -= 0.005 * peak(0.42, 0.27) * exp(-(((y - 1.566) / 0.011) ** 2))
    z += 0.005 * peak(0.45, 0.32) * exp(-(((y - 1.585) / 0.008) ** 2))
    z += nose * peak(0, 0.165 if i < 11 else 0.123)
    if i in (8, 9, 10):
        z += 0.011 * peak(0.171, 0.085)
        y -= 0.003 * peak(0, 0.11)
    if i in (4, 5, 6):
        y -= 0.003 * peak(0.325, 0.125)
        z -= 0.004 * min(1, r / 0.33)
    if skipper:
        # Keep the covered skull inside even the sparsely sampled distant
        # scalp. The adjustment fades out before the visible forehead.
        covered = min(1, max(0, (y - 1.577) / 0.07)) * min(1, max(0, (r - 0.7) / 0.7))
        nape = min(1, max(0, (r - 1.5) / 0.6))
        covered = max(covered, nape, min(1, max(0, (y - 1.623) / 0.026)))
        x *= 1 - 0.18 * covered
        z += (0.025 - z) * 0.18 * covered
    return x, y, z


def eyes(f, s, skipper):
    # A shallow, almond-shaped lid opening fitted across the curved socket.
    # Fit the curved profile from the bridge of the nose to the temple.
    def point(a, y, lift):
        x, _, z = section(12, a, skipper)
        return s * x, y, z + lift

    angles = [0.19, 0.25, 0.355, 0.43, 0.512, 0.59, 0.65]
    rows = []
    for height in [-1, 0, 1]:
        row = []
        for j, a in enumerate(angles):
            t = j / 6
            width = 0.0005 + 0.0049 * sin(pi * t)
            row.append(point(a, 1.565 + 0.002 * t + width * height, 0.0025 + 0.0038 * sin(pi * t)))
        rows.append(row[::s])
    f.surface(rows, EYE, 2, closed=False, caps=False)
    for lower in [False] if f.simple else [False, True]:
        points = rows[0 if lower else 2]
        f.sweep(
            points,
            [0.0007, 0.0013, 0.0017, 0.0019, 0.0016, 0.0012, 0.0006],
            FLESH if lower else SOLE,
            2,
            4,
            across=(0, 1, 0),
        )
    brow = []
    for a, h in [(0.15, 1.581), (0.265, 1.584), (0.455, 1.588), (0.58, 1.588), (0.78, 1.582)]:
        x, _, z = section(14, a, skipper)
        brow.append((s * x, h, z + 0.002))
    f.sweep(brow, [0.002, 0.005, 0.005, 0.004, 0.001], HAIR, 2, 5, across=(0, 1, 0))
    if f.simple:
        return
    # Nose wing and the corner of the mouth pick up a fine, dark accent.
    f.sweep(
        [(s * 0.006, 1.517, 0.145), (s * 0.010, 1.519, 0.144), (s * 0.014, 1.520, 0.141)],
        [0.0008, 0.0023, 0.001],
        SOLE,
        2,
        4,
        across=(0, 1, 0),
    )


def combed_hair(f):
    # The hairline turns under the temples and dips behind the ears. Blend
    # towards a level crown, sweeping the ridges sideways towards the part.
    profile = [
        # Height, centre, radii, fraction of the hairline's drop to retain.
        (1.632, 0.026, 0.066, 0.074, 1),
        (1.632, 0.022, 0.085, 0.101, 1),
        (1.640, 0.024, 0.093, 0.103, 0.69),
        (1.651, 0.027, 0.096, 0.100, 0.37),
        (1.667, 0.026, 0.091, 0.095, 0.12),
        (1.681, 0.024, 0.076, 0.079, 0.04),
        (1.692, 0.023, 0.052, 0.057, 0),
        (1.697, 0.023, 0.020, 0.022, 0),
    ]

    def comb(i, a):
        y, z, rx, rz, weight = profile[i]
        drop = 0.177 * (1 - exp(-((a / 1.36) ** 6)))
        drop += 0.011 * cos(5 * a + 0.5) + 0.003 * sin(11 * a)
        front = max(0, cos(a))
        phase = sin(i * 0.46)
        wave = 0.003 * sin(a * 13 + 1.4 * cos(4 * a + i * 0.7)) + 0.0015 * sin(a * 23 - i)
        a += 0.47 * phase * front
        return (
            -0.001 * i + (rx + wave) * sin(a),
            y - weight * drop + 0.006 * phase * front + wave * 0.45,
            z + (rz + wave) * cos(a) + 0.006 * phase * front,
        )

    n = 12 if f.simple else 36
    levels = [0, 1, 2, 3, 4, 5, 7] if f.simple else range(len(profile))
    f.surface([[comb(i, 2 * pi * j / n - pi) for j in range(n)] for i in levels], HAIR, 2)
    if f.simple:
        return
    # Short swept waves break the part and tuck behind the ears.
    for j in range(3):
        f.sweep(
            [
                (-0.064 + j * 0.004, 1.59 + j * 0.012, 0.057 + j * 0.006),
                (-0.073 + j * 0.007, 1.62 + j * 0.011, 0.091 + j * 0.007),
                (-0.05 + j * 0.013, 1.644 + j * 0.009, 0.117 + j * 0.002),
                (-0.01 + j * 0.014, 1.667 + j * 0.006, 0.122 - j * 0.007),
                (0.038 + j * 0.006, 1.68, 0.085 - j * 0.008),
            ],
            [0.002, 0.006, 0.008, 0.007, 0.002],
            HAIR,
            2,
            6,
            across=(0, 0, 1),
        )
    for s in (-1, 1):
        for j in range(2):
            f.sweep(
                [
                    (s * 0.059, 1.654 - j * 0.016, 0.084),
                    (s * 0.077, 1.645 - j * 0.023, 0.070),
                    (s * 0.091, 1.634 - j * 0.024, 0.037),
                    (s * 0.090, 1.610 - j * 0.025, -0.008),
                    (s * 0.082, 1.558 - j * 0.024, -0.038),
                    (s * 0.077, 1.504, -0.028),
                ],
                [0.003, 0.008, 0.013, 0.016, 0.014, 0.003],
                HAIR,
                2,
                7,
            )


def cropped_hair(f):
    # The nape drops behind the ears. A broken contour fringes the temples.
    def fringe(i, a, x, y, z):
        y += (1.603 - y) * exp(-((a / 0.99) ** 4)) + 0.007 * cos(a * 11) + 0.004 * i
        return x, y, z

    f.form(
        [
            (0, 1.437, 0.010, 0.082, 0.091),
            (0, 1.483, 0.013, 0.092, 0.099),
            (0, 1.554, 0.023, 0.096, 0.109),
            (0, 1.629, 0.032, 0.093, 0.099),
        ],
        HAIR,
        2,
        20,
        fringe,
        caps=False,
    )


def ears_and_locks(f):
    for s in [-1, 1]:
        f.form(
            [
                (s * 0.079, 1.510, 0.044, 0.008, 0.009),
                (s * 0.086, 1.521, 0.045, 0.009, 0.014),
                (s * 0.089, 1.546, 0.041, 0.013, 0.019),
                (s * 0.091, 1.564, 0.039, 0.012, 0.017),
                (s * 0.088, 1.572, 0.040, 0.008, 0.009),
            ],
            FLESH,
            2,
            8,
        )
        f.sweep(
            [
                (s * 0.098, 1.544, 0.029),
                (s * 0.101, 1.558, 0.032),
                (s * 0.103, 1.558, 0.044),
                (s * 0.100, 1.548, 0.051),
                (s * 0.094, 1.531, 0.052),
            ],
            [0.003, 0.005, 0.005, 0.003, 0.0015],
            FLESH,
            2,
            5,
        )
        for j in range(5):
            a = 1.48 + j * 0.32
            p = sin(a) * s
            q = cos(a)
            low = 1.438 + 0.012 * (j % 2) + 0.012 * cos(4 * j + s)
            f.sweep(
                [
                    (0.079 * p, 1.598, 0.02 + 0.091 * q),
                    (0.090 * p, 1.554, 0.01 + 0.097 * q),
                    (0.091 * p - 0.012 * q, 1.506, 0.003 + 0.095 * q + 0.012 * p),
                    (0.092 * p + 0.009 * q, low + 0.022, 0.008 + 0.097 * q - 0.009 * p),
                    (0.084 * p + 0.020 * q, low, 0.013 + 0.099 * q - 0.020 * p),
                ],
                [0.014, 0.023, 0.020, 0.013, 0.003],
                HAIR,
                2,
                6,
                across=(q, 0, -p),
            )
        f.sweep(
            [
                (s * 0.067, 1.605, 0.072),
                (s * 0.080, 1.582, 0.078),
                (s * 0.077, 1.55, 0.070),
                (s * 0.069, 1.51, 0.069),
            ],
            [0.014, 0.016, 0.011, 0.003],
            HAIR,
            2,
            6,
        )


def queue(f):
    points = [
        (0, 1.55, -0.048),
        (0, 1.502, -0.079),
        (0, 1.452, -0.097),
        (0, 1.411, -0.109),
        (0.012, 1.36, -0.143),
        (0.021, 1.322, -0.154),
        (0.033, 1.29, -0.152),
    ]
    f.sweep(
        points,
        [0.022, 0.041, 0.045, 0.021, 0.036, 0.022, 0.005],
        HAIR,
        2,
        5 if f.simple else 9,
        region=Region.QUEUE,
    )
    f.sweep(
        [(0, 1.422, -0.107), (0, 1.404, -0.116)],
        [0.032, 0.030],
        SCARF,
        2,
        5 if f.simple else 8,
        region=Region.TIE,
    )


def whiskers(f):
    # Fit the beard to the same sections as the bare jaw. Return the bottom
    # edge under the chin and the top into the cheek below the sideburns.
    n = 5 if f.simple else 16
    rows = []
    for t, depth, drop in [
        (0, -0.014, 0.003),
        (0, 0.002, -0.012),
        (0.30, 0.011, -0.004),
        (0.76, 0.007, 0),
        (1, -0.003, 0),
    ]:
        row = []
        for j in range(-n, n + 1):
            u = abs(j / n)
            a = 1.48 * j / n
            high = 2.7 + 5.5 * u**2 + 5.2 * u**5 + 0.5 * exp(-((u / 0.10) ** 2))
            level = 0.6 + u**2 + t * (high - 0.6 - u**2)
            i = int(level)
            lo, hi = section(i, a, True), section(i + 1, a, True)
            x, y, z = [v + (w - v) * (level - i) for v, w in zip(lo, hi)]
            d = depth + 0.0015 * sin(33 * a + 3 * t)
            if j in (-n, n):
                d = -0.004
            row.append((x + d * sin(a), y + drop * (1 - u * 0.6), z + d * cos(a)))
        rows.append(row)
    f.surface(rows, HAIR, 2, caps=False, closed=False, region=Region.BEARD)
    for s in (-1, 1):
        f.sweep(
            [
                (s * 0.0005, 1.505, 0.139),
                (s * 0.012, 1.505, 0.140),
                (s * 0.026, 1.501, 0.132),
                (s * 0.034, 1.488, 0.123),
                (s * 0.041, 1.483, 0.114),
            ],
            [0.002, 0.007, 0.008, 0.004, 0.001],
            HAIR,
            2,
            4 if f.simple else 6,
            across=(0, 1, 0),
            region=Region.BEARD,
        )


def headwear(f, skipper):
    if skipper:
        # Rounded crown and a rolled, upturned brim cocked against three sides.
        n = 12 if f.simple else 30
        f.form(
            [
                (0, 1.607, 0.031, 0.108, 0.118),
                (0, 1.70, 0.029, 0.107, 0.117),
                (0, 1.734, 0.024, 0.083, 0.086),
            ],
            HAT,
            2,
            n,
        )

        def brim(i, a, x, y, z):
            bent = 0.5 - 0.5 * cos(3 * a)
            return (
                x * (1 - 0.37 * bent),
                y + 0.096 * bent * (0.12 if i in (0, 5) else 1),
                0.033 + (z - 0.033) * (1 - 0.39 * bent),
            )

        profile = [
            (0, 1.61, 0.033, 0.098, 0.105),
            (0, 1.60, 0.033, 0.194, 0.218),
            (0, 1.609, 0.033, 0.203, 0.224),
            (0, 1.618, 0.033, 0.202, 0.223),
            (0, 1.621, 0.033, 0.193, 0.214),
            (0, 1.625, 0.033, 0.095, 0.108),
        ]
        if f.simple:
            f.form(
                [profile[i] for i in (0, 1, 3, 5)],
                [HAT, TRIM, HAT],
                2,
                n,
                lambda i, *args: brim([0, 1, 3, 5][i], *args),
                region=Region.HAT,
                caps=False,
            )
        else:
            f.form(profile, [HAT, HAT, TRIM, TRIM, HAT], 2, n, brim, caps=False, region=Region.HAT)
    else:

        def knit(i, a, x, y, z):
            return x + 0.004 * sin(6 * a + i), y + 0.014 * sin(a + 0.5) + 0.004 * cos(3 * a), z

        profile = [
            (0, 1.608, 0.030, 0.096, 0.108),
            (0, 1.612, 0.031, 0.106, 0.114),
            (0, 1.635, 0.031, 0.109, 0.116),
            (0, 1.641, 0.031, 0.103, 0.110),
            (0, 1.642, 0.031, 0.099, 0.107),
            (-0.005, 1.664, 0.021, 0.105, 0.112),
            (-0.016, 1.689, 0.006, 0.104, 0.101),
            (-0.032, 1.713, -0.007, 0.085, 0.078),
            (-0.046, 1.724, -0.019, 0.053, 0.054),
            (-0.059, 1.726, -0.031, 0.02, 0.023),
        ]
        f.form(
            [profile[i] for i in (0, 2, 6, 8)] if f.simple else profile, HAT, 2, 7 if f.simple else 16, knit
        )


def portrait(f, skipper):
    angles = [0, 0.09, 0.18, 0.27, 0.39, 0.53, 0.69, 0.89, 1.14, 1.42, 1.72, 2.1, 2.48, 2.81, pi]
    if f.simple:
        angles = [0, 0.09, 0.18, 0.39, 0.69, 1.14, 1.72, 2.48, pi] if skipper else [0, 0.52, 1.42, 2.23, pi]
    arc = [-a for a in angles[:0:-1]] + angles
    levels = range(len(PROFILE))
    if f.simple:
        levels = [1, 2, 5, 7, 9, 10, 12, 14, 17] if skipper else [1, 8, 11, 15, 17]

    def uv(t, i):
        a = arc[round(t * (len(arc) - 1))]
        u = (
            0.5 + 0.25 * a / 0.88
            if abs(a) < 1.32
            else 0.5 + (0.375 + 0.125 * (abs(a) - 1.32) / (pi - 1.32)) * (1 if a > 0 else -1)
        )
        return u, (PROFILE[levels[i]][0] - 1.44) / 0.25

    f.surface([[section(i, a, skipper) for a in arc[:-1]] for i in levels], FACE, 2, uv=uv)
    if skipper or not f.simple:
        for s in [-1, 1]:
            eyes(f, s, skipper)
        f.sweep(
            [section(5, a, skipper) for a in [-0.33, -0.18, 0, 0.18, 0.33]],
            [0.0009, 0.0014, 0.0016, 0.0014, 0.0009],
            SOLE,
            2,
            4,
            across=(0, 1, 0),
        )
    if skipper:
        combed_hair(f)
        whiskers(f)
        queue(f)
    elif not f.simple:
        cropped_hair(f)
    else:
        f.form(
            [
                (0, 1.45, -0.025, 0.069, 0.061),
                (0, 1.551, -0.012, 0.094, 0.084),
                (0, 1.63, 0.02, 0.093, 0.094),
            ],
            HAIR,
            2,
            6,
        )
    if not f.simple:
        ears_and_locks(f)
    headwear(f, skipper)
