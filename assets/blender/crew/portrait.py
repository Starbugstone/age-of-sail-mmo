"""Heads, hair and headwear. Everything here is carved at the old head height, then `settle`
brings it to the figure's scale: a little over seven heads tall."""

from math import cos, exp, pi, sin

from cloth import cell
from loft import FIXED, HAIR as HAIR_DYE, HAT as HAT_DYE, SASH, SCARF as SCARF_DYE, SKIN, Part, smooth

FACE = (cell("face"), SKIN)
EYE = (cell("eye"), FIXED)
FLESH = (cell("flesh"), SKIN)
HAIR = (cell("hair"), HAIR_DYE)
SOLE = (cell("sole"), FIXED)
TRIM = (cell("gold"), FIXED)
FELT = (cell("felt"), HAT_DYE)
KNIT = (cell("knit"), HAT_DYE)
STRAW = (cell("straw"), HAT_DYE)
RIBBON = (cell("linen"), SASH)
SCALE = 0.95


def settle(part):
    part.points = [(x * SCALE, 1.45 + (y - 1.45) * SCALE, 0.02 + (z - 0.02) * SCALE) for x, y, z in part.points]
    return part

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


def section(i, a, skipper=True):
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


def ellipse(f, sections, swatch, sides, shape=None, **opts):
    f.form(sections, swatch, "head", sides, shape, **opts)


def eyes(f, s):
    # A shallow, almond-shaped lid opening fitted across the curved socket.
    def point(a, y, lift):
        x, _, z = section(12, a)
        return s * x, y, z + lift

    angles = [0.19, 0.29, 0.42, 0.55, 0.65]
    rows = []
    for height in (-1, 0, 1):
        row = []
        for j, a in enumerate(angles):
            t = j / 4
            width = 0.0006 + 0.0050 * sin(pi * t)
            row.append(point(a, 1.565 + 0.002 * t + width * height, 0.0025 + 0.0038 * sin(pi * t)))
        rows.append(row[::s])
    f.surface(rows, EYE, "head", closed=False, uv=lambda u, v: (u if s > 0 else 1 - u, v))
    f.sweep(rows[2], [0.0008, 0.0021, 0.0025, 0.0020, 0.0008], SOLE, "head", 4, across=(0, 1, 0), caps=False)
    brow = []
    for a, h in [(0.14, 1.580), (0.30, 1.5855), (0.52, 1.589), (0.80, 1.581)]:
        x, _, z = section(14, a)
        brow.append((s * x, h, z + 0.0015))
    f.sweep(brow, [0.0025, 0.0055, 0.005, 0.001], HAIR, "head", 5, across=(0, 1, 0), caps=False)


def ears(f):
    for s in (-1, 1):
        ellipse(
            f,
            [
                (s * 0.079, 1.510, 0.040, 0.008, 0.009),
                (s * 0.088, 1.527, 0.040, 0.010, 0.016),
                (s * 0.093, 1.552, 0.036, 0.013, 0.021),
                (s * 0.092, 1.568, 0.034, 0.011, 0.017),
                (s * 0.087, 1.577, 0.036, 0.006, 0.008),
            ],
            FLESH,
            7,
            caps=True,
        )


def head():
    f = Part("head")
    angles = [0, 0.09, 0.18, 0.27, 0.39, 0.53, 0.69, 0.89, 1.14, 1.42, 1.80, 2.40, pi]
    arc = [-a for a in angles[:0:-1]] + angles
    levels = [i for i in range(len(PROFILE)) if i not in (2, 15)]

    def uv(t, v):
        a = arc[round(t * (len(arc) - 1))]
        u = (
            0.5 + 0.25 * a / 0.88
            if abs(a) < 1.32
            else 0.5 + (0.375 + 0.125 * (abs(a) - 1.32) / (pi - 1.32)) * (1 if a > 0 else -1)
        )
        return u, (PROFILE[levels[round(v * (len(levels) - 1))]][0] - 1.44) / 0.257

    f.surface([[section(i, a) for a in arc[:-1]] for i in levels], FACE, "head", uv=uv)
    for s in (-1, 1):
        eyes(f, s)
    ears(f)
    return settle(f)


def combed(name="combed", length=1.0):
    """A full head of hair swept back from the brow. The locks fall to the collar."""
    f = Part(name)
    profile = [
        # Height, centre, radii, fraction of the hairline's drop to retain.
        (1.632, 0.026, 0.066, 0.074, 1),
        (1.632, 0.022, 0.085, 0.101, 1),
        (1.640, 0.024, 0.094, 0.104, 0.69),
        (1.651, 0.027, 0.097, 0.101, 0.37),
        (1.667, 0.026, 0.092, 0.096, 0.12),
        (1.684, 0.024, 0.074, 0.078, 0.03),
        (1.697, 0.023, 0.020, 0.022, 0),
    ]

    def comb(i, a):
        y, z, rx, rz, weight = profile[i]
        drop = length * 0.177 * (1 - exp(-((a / 1.36) ** 6)))
        drop += 0.011 * cos(5 * a + 0.5) + 0.003 * sin(11 * a)
        front = max(0, cos(a))
        phase = sin(i * 0.46)
        wave = 0.0045 * sin(a * 11 + 1.4 * cos(4 * a + i * 0.7))
        a += 0.47 * phase * front
        return (
            -0.001 * i + (rx + wave) * sin(a),
            y - weight * drop + 0.006 * phase * front + wave * 0.45,
            z + (rz + wave) * cos(a) + 0.006 * phase * front,
        )

    n = 26
    f.surface(
        [[comb(i, 2 * pi * j / n - pi) for j in range(n)] for i in range(len(profile))],
        HAIR,
        "head",
        uv=lambda u, v: (2 * u % 1.0001, 1 - v),
    )
    for s in (-1, 1):
        for j in range(4):
            a = 1.50 + j * 0.40
            p, q = sin(a) * s, cos(a)
            low = 1.600 - length * (0.155 - 0.012 * (j % 2) - 0.010 * cos(4 * j + s))
            f.sweep(
                [
                    (0.080 * p, 1.602, 0.02 + 0.092 * q),
                    (0.092 * p, 0.55 * 1.602 + 0.45 * low, 0.01 + 0.099 * q),
                    (0.094 * p + 0.008 * q, low + 0.022, 0.006 + 0.098 * q - 0.008 * p),
                    (0.085 * p + 0.018 * q, low, 0.013 + 0.100 * q - 0.018 * p),
                ],
                [0.015, 0.024, 0.017, 0.003],
                HAIR,
                "head",
                5,
                across=(q, 0, -p),
                caps=False,
                flutter=lambda _, t, u: 0.35 * t * t,
            )
    return settle(f)


def cropped():
    """Short hair worn under a cap or hat, with sideboards."""
    f = Part("cropped")

    def fringe(i, a, x, y, z):
        lift = exp(-((a / 0.99) ** 4))
        k = 1 + 0.02 * sin(9 * a + 2 * i)
        return x * k, y + (1.606 - y) * lift + 0.006 * cos(a * 11) + 0.003 * i, z

    ellipse(
        f,
        [
            (0, 1.470, 0.008, 0.080, 0.088),
            (0, 1.495, 0.010, 0.091, 0.098),
            (0, 1.555, 0.020, 0.0965, 0.108),
            (0, 1.632, 0.031, 0.093, 0.100),
        ],
        HAIR,
        22,
        fringe,
        uv=lambda u, v: (2 * u % 1.0001, v),
    )
    return settle(f)


def queue():
    """A seaman's pigtail, clubbed and tied."""
    f = Part("queue")
    path = [(0, 1.55, -0.048), (0, 1.502, -0.081), (0, 1.445, -0.099), (0.002, 1.405, -0.108)]
    path += [(0.006, 1.35, -0.124), (0.010, 1.30, -0.126), (0.014, 1.25, -0.120)]

    def hang(p):
        t = smooth(1.53, 1.46, p[1]) if p[1] < 1.53 else 0
        return {"head": 1 - t, "queue": t}

    f.sweep(path, [0.022, 0.038, 0.036, 0.020, 0.029, 0.021, 0.004], HAIR, hang, 8, caps=False)
    f.sweep([(0.002, 1.420, -0.105), (0.002, 1.394, -0.111)], [0.029, 0.027], RIBBON, "queue", 8)
    for s in (-1, 1):
        f.sweep(
            [(0, 1.406, -0.131), (s * 0.026, 1.412, -0.138), (s * 0.044, 1.394, -0.134), (s * 0.010, 1.402, -0.133)],
            [0.004, 0.010, 0.009, 0.004],
            RIBBON,
            "queue",
            5,
            caps=False,
        )
    return settle(f)


def beard():
    """Follow the sections of the bare jaw, tucked under the chin and into the cheek."""
    f = Part("beard")
    n = 13
    rows = []
    for t, depth, drop in [(0, -0.014, 0.003), (0, 0.003, -0.014), (0.30, 0.013, -0.005), (0.76, 0.008, 0), (1, -0.003, 0)]:
        row = []
        for j in range(-n, n + 1):
            u = abs(j / n)
            a = 1.48 * j / n
            high = 2.7 + 5.5 * u**2 + 5.2 * u**5 + 0.5 * exp(-((u / 0.10) ** 2))
            level = 0.6 + u**2 + t * (high - 0.6 - u**2)
            i = int(level)
            lo, hi = section(i, a), section(i + 1, a)
            x, y, z = [v + (w - v) * (level - i) for v, w in zip(lo, hi)]
            d = depth + 0.0022 * sin(33 * a + 3 * t)
            if j in (-n, n):
                d = -0.004
            row.append((x + d * sin(a), y + drop * (1 - u * 0.6), z + d * cos(a)))
        rows.append(row)
    f.surface(rows, HAIR, "head", closed=False, uv=lambda u, v: (3 * u % 1.0001, v))
    for s in (-1, 1):
        f.sweep(
            [
                (s * 0.0005, 1.505, 0.139),
                (s * 0.012, 1.505, 0.141),
                (s * 0.026, 1.501, 0.133),
                (s * 0.036, 1.486, 0.121),
                (s * 0.041, 1.480, 0.113),
            ],
            [0.003, 0.0075, 0.008, 0.005, 0.001],
            HAIR,
            "head",
            5,
            across=(0, 1, 0),
            caps=False,
        )
    return settle(f)


def cocked_hat():
    f = Part("cocked hat")
    n = 28
    ellipse(
        f,
        [
            (0, 1.607, 0.031, 0.108, 0.118),
            (0, 1.68, 0.029, 0.110, 0.120),
            (0, 1.712, 0.027, 0.100, 0.108),
            (0, 1.732, 0.024, 0.066, 0.070),
            (0, 1.737, 0.024, 0.012, 0.012),
        ],
        FELT,
        n,
    )

    def brim(i, a, x, y, z):
        bent = 0.5 - 0.5 * cos(3 * a)
        return (
            x * (1 - 0.37 * bent),
            y + 0.096 * bent * (0.12 if i in (0, 5) else 1),
            0.033 + (z - 0.033) * (1 - 0.39 * bent),
        )

    ellipse(
        f,
        [
            (0, 1.61, 0.033, 0.098, 0.105),
            (0, 1.60, 0.033, 0.194, 0.218),
            (0, 1.609, 0.033, 0.203, 0.224),
            (0, 1.618, 0.033, 0.202, 0.223),
            (0, 1.621, 0.033, 0.193, 0.214),
            (0, 1.625, 0.033, 0.095, 0.108),
        ],
        [FELT, FELT, TRIM, TRIM, FELT],
        n,
        brim,
    )
    # Button and loop on the cock over the left eye.
    f.sweep([(-0.101, 1.655, 0.082), (-0.104, 1.690, 0.085), (-0.100, 1.705, 0.082)], [0.004, 0.012, 0.004], TRIM, "head", 6)
    return settle(f)


def knit_cap():
    """A thrummed seaman's cap, rolled at the brow and slumped to one side."""
    f = Part("knit cap")

    def slouch(i, a, x, y, z):
        return x + 0.004 * sin(6 * a + i), y + 0.013 * sin(a + 0.5) + 0.004 * cos(3 * a), z

    ellipse(
        f,
        [
            (0, 1.605, 0.030, 0.095, 0.107),
            (0, 1.612, 0.031, 0.108, 0.117),
            (0, 1.630, 0.031, 0.112, 0.120),
            (0, 1.642, 0.031, 0.105, 0.113),
            (0, 1.645, 0.030, 0.100, 0.108),
            (-0.004, 1.672, 0.020, 0.105, 0.111),
            (-0.016, 1.702, 0.004, 0.100, 0.098),
            (-0.034, 1.722, -0.012, 0.072, 0.068),
            (-0.050, 1.729, -0.026, 0.014, 0.014),
        ],
        KNIT,
        16,
        slouch,
    )
    return settle(f)


def long_cap():
    """The long red berretta of the western Mediterranean, falling down the back of the head."""
    f = Part("long cap")
    ellipse(
        f,
        [
            (0, 1.605, 0.030, 0.096, 0.108),
            (0, 1.615, 0.031, 0.108, 0.117),
            (0, 1.633, 0.031, 0.109, 0.118),
            (0, 1.640, 0.031, 0.102, 0.111),
        ],
        KNIT,
        16,
        lambda i, a, x, y, z: (x, y + 0.010 * sin(a + 0.4), z),
    )

    def hang(p):
        t = smooth(-0.02, -0.12, p[2]) * smooth(1.76, 1.70, p[1]) * 0.8
        return {"head": 1 - t, "queue": t}

    f.sweep(
        [
            # The first ring sits level inside the roll. A tilted one would bare the brow.
            (0, 1.620, 0.031),
            (0, 1.638, 0.031),
            (0.004, 1.668, 0.018),
            (0.014, 1.700, -0.010),
            (0.032, 1.711, -0.052),
            (0.050, 1.690, -0.096),
            (0.060, 1.645, -0.122),
            (0.064, 1.596, -0.128),
            (0.064, 1.556, -0.124),
        ],
        [(0.102, 0.111), (0.105, 0.113), (0.104, 0.109), (0.094, 0.090), (0.072, 0.068), (0.052, 0.050), (0.040, 0.040), (0.030, 0.030), (0.006, 0.006)],
        KNIT,
        hang,
        12,
        across=(1, 0, 0),
        caps=False,
        shape=lambda i, a: 0.05 * sin(3 * a + 1.3 * i),
        flutter=lambda p, t, u: 0.5 * max(0, t - 0.6),
    )
    return settle(f)


def round_hat():
    """A low tarred hat with a short brim, its edge worn out of true."""
    f = Part("round hat")

    def worn(i, a, x, y, z):
        droop = -0.012 * cos(2 * a + 0.4) - 0.006 * sin(3 * a)
        edge = 1 if i in (1, 2) else 0.2
        return x, y + droop * edge, z

    ellipse(
        f,
        [
            (0, 1.612, 0.030, 0.097, 0.108),
            (0, 1.606, 0.031, 0.158, 0.170),
            (0, 1.615, 0.031, 0.160, 0.172),
            (0, 1.626, 0.030, 0.110, 0.121),
            (0, 1.700, 0.027, 0.102, 0.110),
            (0, 1.722, 0.026, 0.088, 0.094),
            (0, 1.726, 0.026, 0.012, 0.012),
        ],
        FELT,
        20,
        worn,
    )
    ellipse(
        f,
        [(0, 1.627, 0.030, 0.111, 0.122), (0, 1.652, 0.029, 0.110, 0.121)],
        (cell("sash", 0, 0.3, 1, 0.6), SCARF_DYE),
        20,
    )
    return settle(f)


def straw_hat():
    f = Part("straw hat")

    def sun(i, a, x, y, z):
        droop = -0.016 * cos(2 * a) - 0.007 * sin(3 * a + 1)
        return x, y + droop * (1 if i in (1, 2) else 0.15), z

    ellipse(
        f,
        [
            (0, 1.612, 0.030, 0.097, 0.108),
            (0, 1.598, 0.031, 0.196, 0.205),
            (0, 1.606, 0.031, 0.197, 0.206),
            (0, 1.626, 0.030, 0.108, 0.118),
            (0, 1.690, 0.027, 0.096, 0.104),
            (0, 1.716, 0.026, 0.070, 0.076),
            (0, 1.720, 0.026, 0.012, 0.012),
        ],
        STRAW,
        22,
        sun,
    )
    ellipse(
        f,
        [(0, 1.627, 0.030, 0.110, 0.120), (0, 1.648, 0.029, 0.106, 0.116)],
        (cell("sash", 0, 0.3, 1, 0.6), SCARF_DYE),
        22,
    )
    return settle(f)


def kerchief():
    """A square of cloth folded over the crown and knotted at the nape."""
    f = Part("kerchief")
    cloth = (cell("linen"), HAT_DYE)

    def wrap(i, a, x, y, z):
        back = max(0, -cos(a))
        return x, y - 0.050 * back**2 * (1 - i / 6) + 0.003 * sin(7 * a + i), z

    ellipse(
        f,
        [
            (0, 1.612, 0.030, 0.094, 0.105),
            (0, 1.618, 0.031, 0.1015, 0.112),
            (0, 1.640, 0.030, 0.102, 0.112),
            (0, 1.670, 0.026, 0.094, 0.101),
            (0, 1.692, 0.022, 0.068, 0.072),
            (0, 1.701, 0.020, 0.012, 0.012),
        ],
        cloth,
        18,
        wrap,
    )
    f.sweep([(-0.014, 1.560, -0.086), (0, 1.560, -0.098), (0.014, 1.560, -0.086)], [0.010, 0.016, 0.010], cloth, "head", 6, (0, 1, 0))
    for s in (-1, 1):
        f.sweep(
            [(0, 1.558, -0.094), (s * 0.020, 1.525, -0.112), (s * 0.034 + 0.01, 1.478, -0.116)],
            [(0.006, 0.006), (0.019, 0.005), (0.023, 0.003)],
            cloth,
            "head",
            6,
            caps=False,
            flutter=lambda p, t, u: t,
        )
    return settle(f)


def heads():
    return [
        head(),
        cropped(),
        combed(),
        combed("bobbed", 0.55),
        queue(),
        beard(),
        cocked_hat(),
        knit_cap(),
        long_cap(),
        round_hat(),
        straw_hat(),
        kerchief(),
    ]
