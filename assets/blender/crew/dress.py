"""Bodies and clothes: linen, slops, jackets, the captain's coat, bare arms, hands and feet."""

from math import cos, exp, pi, radians, sin, tau

from cloth import DRAPES, cell
from loft import (
    ARM,
    COAT,
    FIXED,
    FORE,
    HIP,
    LEGS,
    SASH,
    SCARF,
    SHIRT,
    SHOES,
    SHOULDER,
    SKIN,
    STRIPED,
    THIGH,
    UPPER,
    VEST,
    Part,
    along_arm,
    clamp,
    lerp,
    limb,
    over_shoulder,
    smooth,
    trunk,
)

FLESH = (cell("flesh"), SKIN)
LINEN = (cell("linen"), SHIRT)
WHITE = (cell("linen"), FIXED)
GOLD = (cell("gold"), FIXED)
SOLE = (cell("sole"), FIXED)
LEATHER = (cell("leather"), SHOES)

arm_weights = limb([("clavicle", 0.0), ("upper", UPPER), ("fore", UPPER + FORE), ("hand", 9)], 0.045)
finger_weights = limb([("hand", 0.088), ("fingers", 9)], 0.012)


def on_arm(s):
    side = "R" if s > 0 else "L"

    def weigh(p):
        dx, dy = s * p[0] - SHOULDER[0], p[1] - SHOULDER[1]
        d = dx * sin(ARM) - dy * cos(ARM)
        return {bone + side: w for bone, w in arm_weights(d).items()}

    return weigh


def torso(p):
    """The back's weights, handing the shoulders to the collarbones."""
    weights = trunk(p)
    k = 0.85 * smooth(0.085, 0.185, abs(p[0])) * smooth(1.22, 1.35, p[1])
    if k <= 0:
        return weights
    return {"chest": 1 - k, "clavicle" + ("R" if p[0] > 0 else "L"): k}


def skirted(p):
    """A hem below the waist rides up and out with the thigh under it."""
    weights = torso(p)
    k = 0.62 * smooth(0.965, 0.865, p[1])
    if k <= 0:
        return weights
    return {"pelvis": 1 - k, "thigh" + ("R" if p[0] > 0 else "L"): k}


def on_leg(s):
    side = "R" if s > 0 else "L"

    def weigh(p):
        x, y, _ = p
        knee = HIP[1] - THIGH
        if y > knee + 0.07:
            # The crease of the hip runs down towards the crotch.
            t = smooth(0.83, 0.975, y - 0.35 * (0.09 - abs(x)))
            return {"thigh" + side: 1 - t, "pelvis": t}
        if y > 0.16:
            t = smooth(knee - 0.055, knee + 0.055, y)
            return {"shin" + side: 1 - t, "thigh" + side: t}
        t = smooth(0.075, 0.125, y)
        return {"foot" + side: 1 - t, "shin" + side: t}

    return weigh


def boxy(a, squareness):
    """Shoulders are broader across than an ellipse, flatter in front and behind."""
    k = squareness
    s, c = sin(a), cos(a)
    m = (abs(s) ** (2 + k) + abs(c) ** (2 + k)) ** (-1 / (2 + k))
    return s * m, c * m


def shell(f, rows, swatch, drape, sides, *, gap=0.0, puff=1.0, neck=0.0, weigh=torso, flutter=None, slot=None, lining=0.012):
    """A garment round the trunk. rows are (height, half width, half depth, centre, squareness)
    from the hem up. gap opens the front by that angle at the hem and at the neck."""
    field = DRAPES[drape]
    lo, hi = rows[0][0], rows[-1][0]
    open_front = isinstance(gap, tuple) or gap > 0
    count = sides + 1 if open_front else sides
    out, coords = [], []
    for y, w, d, c, sq in rows:
        v = (y - lo) / (hi - lo)
        g = lerp(gap[0], gap[1], v) if isinstance(gap, tuple) else gap
        row = []
        for j in range(count):
            t = j / sides
            # Columns run clockwise from the back seam, or from one front edge to the other.
            a = g + (tau - 2 * g) * t if open_front else tau * (t - 0.5)
            u = (a / tau + (0.5 if open_front else 0.5)) % 1
            sx, cz = boxy(a, sq)
            bump = puff * float(field(u, v))
            fall = neck * exp(-((((a + pi) % tau - pi) / 0.34) ** 2)) * smooth(0.55, 1, v) if neck else 0
            row.append(((w + bump) * sx, y - fall, c + (d + bump) * cz))
        if open_front and lining:
            # Turn the front edges in so the cloth has a thickness.
            for end, near in ((0, 1), (-1, -2)):
                x, yy, z = row[end]
                n = max(1e-6, (x * x + (z - c) ** 2) ** 0.5)
                turned = (x - x / n * lining, yy, z - (z - c) / n * lining)
                row.insert(0 if end == 0 else len(row), turned)
        out.append(row)
    cloth, dye = swatch
    l, b, r, t = cloth
    n = len(out[0]) - (1 if open_front else 0)

    def uv(u, v):
        if not open_front:
            return u, v
        j = round(u * n)
        y = rows[round(v * (len(rows) - 1))][0]
        vv = (y - lo) / (hi - lo)
        g = lerp(gap[0], gap[1], vv) if isinstance(gap, tuple) else gap
        if lining:
            j = clamp(j - 1, 0, sides)
        # The atlas has the front in the middle, so shift the seam to the back.
        k = g / tau + (1 - 2 * g / tau) * j / sides
        return k, vv

    if open_front:
        # Split at the back seam so no triangle spans the wrap of the swatch.
        half = len(out[0]) // 2
        for a, b2 in ((0, half + 1), (half, len(out[0]))):
            part = [row[a:b2] for row in out]
            m = b2 - a - 1

            def piece(u, v, a=a, m=m):
                k, vv = uv((a + u * m) / n, v)
                return (k + 0.5 if a == 0 else k - 0.5), vv

            f.surface(part[::1], swatch, weigh, closed=False, uv=piece, flutter=flutter, slot=slot)
    else:
        f.surface(out, swatch, weigh, uv=uv, flutter=flutter, slot=slot)


SHIRT_ROWS = [
    (0.925, 0.140, 0.102, -0.006, 0.1),
    (0.955, 0.146, 0.110, -0.006, 0.1),
    (0.985, 0.165, 0.128, -0.006, 0.1),
    (1.012, 0.172, 0.135, -0.007, 0.15),
    (1.045, 0.169, 0.132, -0.008, 0.2),
    (1.085, 0.167, 0.128, -0.009, 0.25),
    (1.130, 0.171, 0.128, -0.010, 0.3),
    (1.175, 0.179, 0.130, -0.010, 0.4),
    (1.220, 0.187, 0.131, -0.009, 0.5),
    (1.265, 0.194, 0.129, -0.008, 0.6),
    (1.305, 0.197, 0.123, -0.007, 0.6),
    (1.342, 0.189, 0.111, -0.006, 0.5),
    (1.374, 0.158, 0.095, -0.004, 0.3),
    (1.399, 0.114, 0.081, 0.000, 0.1),
    (1.416, 0.086, 0.073, 0.004, 0),
]


def shirt():
    f = Part("shirt")
    # Rolls of blouse over the sash, flat over the shoulder blades, an open throat.
    shell(f, SHIRT_ROWS, (cell("shirt"), STRIPED), "shirt", 28, neck=0.105)
    # A narrow band collar standing away from the neck.
    edge = []
    for lift, spread in ((-0.006, 0.002), (0.020, 0.010), (0.024, 0.004), (0.006, -0.004)):
        row = []
        for j in range(19):
            a = 0.30 + (tau - 0.60) * j / 18
            y = 1.412 - 0.105 * exp(-((min(a, tau - a) / 0.34) ** 2))
            row.append(((0.087 + spread) * sin(a), y + lift, 0.004 + (0.071 + spread) * cos(a)))
        edge.append(row)
    f.surface(edge, LINEN, torso, closed=False)
    return f


def shirt_front():
    """The part of a shirt that shows between open lapels. Nothing underneath to poke through."""
    f = Part("shirt front")
    whole = shirt()
    keep = [i for i, ids in enumerate(whole.faces) if all(whole.points[k][2] > 0.045 or whole.points[k][1] > 1.39 for k in ids)]
    used = sorted({k for i in keep for k in whole.faces[i]})
    remap = {k: i for i, k in enumerate(used)}
    f.points = [(x * 0.95, y, z * 0.95) for x, y, z in (whole.points[k] for k in used)]
    f.weights = [whole.weights[k] for k in used]
    f.flutter = [0.0] * len(used)
    f.faces = [[remap[k] for k in whole.faces[i]] for i in keep]
    f.uvs = [whole.uvs[i] for i in keep]
    f.slots = [whole.slots[i] for i in keep]
    return f


def neck():
    """Throat and the wedge of chest that shows in an open shirt."""
    f = Part("neck")
    f.form(
        [
            (0, 1.255, 0.024, 0.085, 0.090),
            (0, 1.310, 0.020, 0.105, 0.089),
            (0, 1.365, 0.012, 0.094, 0.076),
            (0, 1.400, 0.010, 0.068, 0.066),
            (0, 1.440, 0.014, 0.058, 0.062),
            (0, 1.480, 0.020, 0.057, 0.063),
            (0, 1.525, 0.022, 0.056, 0.060),
        ],
        FLESH,
        trunk,
        14,
        lambda i, a, x, y, z: (x, y, z + (0.006 * cos(6 * a) if 1 < i < 5 else 0) * max(0, cos(a))),
    )
    return f


def sleeve_path(f, rings, swatch, drape=None, sides=12, drape_span=(0.0, 0.5), weigh=None, flutter=None, slot=None, bend=0.0):
    """Rings are (distance down the arm, radius out, radius fore-and-aft) for both arms."""
    lo, hi = drape_span
    for s in (-1, 1):
        rows, swatches = [], swatch
        for d, ro, rz in rings:
            row = []
            for j in range(sides):
                # Start under the arm. A quarter turn on faces ahead, half way faces outwards.
                a = tau * j / sides
                u = j / sides
                bump = float(DRAPES[drape](u, clamp((d - lo) / (hi - lo)))) if drape else 0
                # A raised arm would fold a deep crease through itself at the armhole.
                bump *= smooth(-0.03, 0.10, d)
                r = 1 + bump / max(0.02, ro)
                row.append(over_shoulder(s, d, -ro * r * cos(a), rz * r * sin(a)))
            rows.append(row[::-1] if s > 0 else row)
        flip = s > 0

        def uv(u, v, flip=flip):
            i = v * (len(rings) - 1)
            k = int(min(i, len(rings) - 2))
            d = lerp(rings[k][0], rings[k + 1][0], i - k)
            # Reversed rows start one column early. Follow the same quarter turns on both arms.
            x = (1 - u - 1 / sides) % 1 if flip and u < 1 else (0 if flip else u)
            if flip:
                x = 1 - u - 1 / sides
                x = x + 1 if x < -1e-6 else x
            return x, clamp((d - lo) / (hi - lo))

        f.surface(rows, swatches, weigh or on_arm(s), uv=uv, flutter=flutter, slot=slot)


def shirt_sleeves(rolled):
    f = Part("rolled sleeves" if rolled else "long sleeves")
    cloth = (cell("sleeve"), STRIPED)
    # Full at the shoulder, slack over the elbow.
    rings = [
        (-0.075, 0.026, 0.032),
        (-0.038, 0.047, 0.058),
        (0.000, 0.060, 0.070),
        (0.045, 0.067, 0.074),
        (0.095, 0.070, 0.075),
        (0.145, 0.067, 0.071),
        (0.190, 0.064, 0.067),
        (0.225, 0.062, 0.065),
        (0.255, 0.062, 0.065),
        (0.283, 0.061, 0.064),
        (0.308, 0.060, 0.062),
    ]
    if rolled:
        sleeve_path(f, rings[:-1], cloth, "sleeve", 12, (-0.05, 0.31))
        # Three turns of linen above the forearm.
        sleeve_path(f, [(0.272, 0.058, 0.060), (0.276, 0.068, 0.070), (0.293, 0.070, 0.072), (0.306, 0.067, 0.068), (0.312, 0.052, 0.053)], LINEN, None, 12)
    else:
        rings += [
            (0.340, 0.059, 0.061),
            (0.380, 0.056, 0.058),
            (0.425, 0.054, 0.055),
            (0.465, 0.053, 0.053),
            (0.492, 0.048, 0.047),
            (0.502, 0.034, 0.034),
        ]
        sleeve_path(f, rings, cloth, "sleeve", 12, (-0.05, 0.51))
        sleeve_path(f, [(0.498, 0.030, 0.031), (0.500, 0.037, 0.037), (0.524, 0.036, 0.035), (0.527, 0.029, 0.029)], LINEN, None, 10)
    return f


def forearms():
    f = Part("forearms")
    sleeve_path(
        f,
        [
            (0.272, 0.047, 0.046),
            (0.315, 0.047, 0.045),
            (0.355, 0.046, 0.043),
            (0.400, 0.042, 0.038),
            (0.445, 0.036, 0.032),
            (0.490, 0.030, 0.027),
            (0.522, 0.027, 0.0275),
            (0.550, 0.025, 0.030),
        ],
        (cell("arm"), SKIN),
        None,
        10,
        (0.27, 0.56),
    )
    return f


def hands():
    f = Part("hands")
    wrist = UPPER + FORE
    for s in (-1, 1):
        side = "R" if s > 0 else "L"

        def at(down, fwd, palm, s=s):
            return along_arm(s, wrist + down, -palm, fwd)

        def closing(p, s=s, side=side):
            d = (s * p[0] - SHOULDER[0]) * sin(ARM) - (p[1] - SHOULDER[1]) * cos(ARM) - wrist
            return {b + side: w for b, w in finger_weights(d).items()}

        palm = []
        for d, c, half, thick, lean in [
            (-0.020, 0.000, 0.027, 0.0235, 0.000),
            (0.010, 0.000, 0.031, 0.0200, 0.000),
            (0.040, 0.003, 0.038, 0.0195, 0.002),
            (0.070, 0.002, 0.042, 0.0170, 0.004),
            (0.092, 0.000, 0.040, 0.0130, 0.007),
        ]:
            row = []
            for j in range(10):
                a = tau * j / 10
                x, z = boxy(a, 0.7)
                row.append(at(d, c + half * z, lean + thick * x))
            palm.append(row if s > 0 else row[::-1])
        f.surface(palm, (cell("arm", 0.1, 0.55, 0.9, 0.98), SKIN), "hand" + side, caps=True)
        for i, length in enumerate((0.074, 0.083, 0.078, 0.062)):
            fwd = (1.5 - i) * 0.0195 + 0.001
            path, r = [], []
            d, p = 0.082 - 0.004 * abs(i - 1.2), 0.005
            path.append(at(d, fwd, p))
            for k, curl in enumerate((12, 38, 62)):
                c = radians(curl + 4 * i)
                step = length * (0.42, 0.33, 0.25)[k]
                d, p = d + step * cos(c), p + step * sin(c)
                path.append(at(d, fwd * (1 - 0.05 * k), p))
            f.sweep(path, [0.0108, 0.0100, 0.0090, 0.0062], (cell("arm", 0.2, 0.5, 0.8, 0.95), SKIN), closing, 5, (0, 0, 1))
        f.sweep(
            [at(0.012, 0.022, 0.006), at(0.038, 0.043, 0.018), at(0.064, 0.050, 0.032), at(0.086, 0.044, 0.042)],
            [0.0165, 0.0150, 0.0120, 0.0075],
            (cell("arm", 0.2, 0.5, 0.8, 0.95), SKIN),
            "hand" + side,
            6,
            (0, 0, 1),
        )
    return f


def leg_tube(f, rings, swatch, drape, sides, span, flutter=None, slot=None, caps=False):
    lo, hi = span
    for s in (-1, 1):
        rows = []
        for y, x, z, rx, rz in rings:
            row = []
            for j in range(sides):
                a = tau * (j / sides - 0.5)
                # Creases mirror between the legs: a half turn of the swatch faces outwards.
                u = (0.5 + s * (j / sides - 0.5)) % 1
                bump = float(DRAPES[drape](u, clamp((y - lo) / (hi - lo)))) if drape else 0
                row.append((s * x + (rx + bump) * sin(a), y, z + (rz + bump) * cos(a)))
            rows.append(row)

        def uv(u, v, s=s):
            i = v * (len(rings) - 1)
            k = int(min(i, len(rings) - 2))
            y = lerp(rings[k][0], rings[k + 1][0], i - k)
            return (u if s > 0 else 1 - u), clamp((y - lo) / (hi - lo))

        f.surface(rows, swatch, on_leg(s), uv=uv, flutter=flutter, slot=slot, caps=caps)


HIPS = [(0.830, 0.080, -0.008, 0.100, 0.115), (0.880, 0.074, -0.010, 0.096, 0.116), (0.925, 0.068, -0.010, 0.086, 0.104), (0.955, 0.062, -0.009, 0.080, 0.096)]


def breeches():
    f = Part("breeches")
    leg_tube(
        f,
        [
            (0.420, 0.094, -0.006, 0.054, 0.058),
            (0.424, 0.095, -0.005, 0.064, 0.067),
            (0.444, 0.095, -0.003, 0.064, 0.067),
            (0.450, 0.095, -0.002, 0.060, 0.063),
            (0.466, 0.096, 0.004, 0.074, 0.076),
            (0.488, 0.097, 0.006, 0.079, 0.081),
            (0.515, 0.097, 0.005, 0.077, 0.081),
            (0.560, 0.097, 0.003, 0.077, 0.084),
            (0.620, 0.096, 0.001, 0.081, 0.090),
            (0.690, 0.093, -0.002, 0.088, 0.099),
            (0.765, 0.087, -0.005, 0.097, 0.110),
            *HIPS,
        ],
        (cell("breeches"), LEGS),
        "breeches",
        16,
        (0.42, 0.955),
    )
    return f


def trousers():
    """Wide striped or tow-cloth trousers, cut short of the ankle."""
    f = Part("trousers")
    leg_tube(
        f,
        [
            (0.106, 0.098, 0.010, 0.064, 0.074),
            (0.100, 0.098, 0.010, 0.076, 0.087),
            (0.130, 0.098, 0.008, 0.077, 0.087),
            (0.190, 0.097, 0.003, 0.075, 0.083),
            (0.270, 0.097, -0.002, 0.075, 0.081),
            (0.335, 0.097, -0.003, 0.074, 0.079),
            (0.400, 0.096, -0.001, 0.073, 0.077),
            (0.445, 0.096, 0.002, 0.074, 0.078),
            (0.490, 0.096, 0.005, 0.075, 0.081),
            (0.545, 0.096, 0.003, 0.077, 0.085),
            (0.620, 0.095, 0.000, 0.082, 0.092),
            (0.695, 0.092, -0.003, 0.089, 0.101),
            (0.765, 0.087, -0.005, 0.097, 0.110),
            *HIPS,
        ],
        (cell("trousers"), LEGS),
        "trousers",
        16,
        (0.100, 0.955),
        flutter=lambda p, t, u: 0.35 * smooth(0.45, 0.15, p[1]) if p[1] < 0.45 else 0,
    )
    return f


CALF = [
    (0.072, 0.094, 0.000, 0.028, 0.031),
    (0.100, 0.094, -0.003, 0.035, 0.039),
    (0.130, 0.094, -0.005, 0.035, 0.038),
    (0.185, 0.095, -0.010, 0.039, 0.044),
    (0.245, 0.096, -0.016, 0.048, 0.055),
    (0.310, 0.096, -0.017, 0.055, 0.062),
    (0.375, 0.095, -0.010, 0.053, 0.056),
    (0.440, 0.094, 0.000, 0.050, 0.053),
    (0.490, 0.094, 0.004, 0.052, 0.055),
]


def calves():
    f = Part("calves")
    leg_tube(f, CALF, (cell("flesh"), SKIN), None, 10, (0.07, 0.49))
    return f


def stockings():
    f = Part("stockings")
    leg_tube(f, [(y, x, z, a + 0.002, b + 0.002) for y, x, z, a, b in CALF], (cell("stocking"), FIXED), None, 10, (0.07, 0.49))
    return f


def shoe_last(s, scale=1.0):
    # Toe box, welt, heel and instep about an ankle at the origin of the foot.
    def last(i, a, u, y, v):
        w = u * (1 + 0.10 * cos(a) - 0.11 * cos(2 * a))
        return s * HIP[0] + scale * (w + s * 0.10 * v), y, scale * v

    return last


def shoes():
    f = Part("shoes")
    for s in (-1, 1):
        side = "R" if s > 0 else "L"
        f.form(
            [
                (0, 0.000, 0.055, 0.050, 0.128),
                (0, 0.018, 0.055, 0.053, 0.132),
                (0, 0.022, 0.055, 0.049, 0.128),
                (0, 0.048, 0.053, 0.049, 0.124),
                (0, 0.064, 0.036, 0.046, 0.102),
                (0, 0.086, 0.008, 0.044, 0.068),
                (0, 0.108, -0.004, 0.041, 0.048),
                (0, 0.112, -0.004, 0.036, 0.043),
            ],
            [SOLE, SOLE] + [LEATHER] * 5,
            "foot" + side,
            14,
            shoe_last(s),
            caps=True,
        )
        # Pinchbeck buckle over the instep.
        x = s * (HIP[0] + 0.007)
        f.form([(x, 0.066, 0.108, 0.026, 0.010), (x, 0.082, 0.092, 0.025, 0.009), (x, 0.094, 0.076, 0.020, 0.007)], GOLD, "foot" + side, 6)
    return f


def bare_feet():
    f = Part("bare feet")
    for s in (-1, 1):
        side = "R" if s > 0 else "L"

        def toes(i, a, u, y, v, s=s):
            front = max(0, cos(a)) ** 3
            x, y, z = shoe_last(s, 0.95)(i, a, u, y, v)
            slant = -0.016 * front * (0.5 + 0.5 * s * sin(a) * 2)
            return x, y, z + slant + 0.004 * front * cos(22 * a)

        f.form(
            [
                (0, 0.000, 0.054, 0.042, 0.122),
                (0, 0.010, 0.054, 0.046, 0.128),
                (0, 0.026, 0.052, 0.045, 0.125),
                (0, 0.040, 0.040, 0.042, 0.105),
                (0, 0.062, 0.018, 0.039, 0.078),
                (0, 0.084, 0.004, 0.0385, 0.052),
                (0, 0.108, -0.001, 0.0385, 0.0445),
                (0, 0.140, -0.006, 0.0375, 0.0415),
                (0, 0.150, -0.007, 0.030, 0.033),
            ],
            FLESH,
            "foot" + side,
            18,
            toes,
            caps=True,
        )
    return f


def sash():
    """Two turns of cloth at the waist, tucked over one hip."""
    f = Part("sash")
    field = DRAPES["sash"]

    def wind(i, a, x, y, z):
        u, v = (a / tau + 0.5) % 1, i / 7
        b = 1.5 * float(field(u, v))
        return x + b * sin(a), y + 0.010 * sin(a) + 0.004 * cos(2 * a + i), z + b * cos(a)

    f.form(
        [
            (0, 0.896, -0.010, 0.158, 0.114),
            (0, 0.899, -0.010, 0.176, 0.134),
            (0, 0.915, -0.010, 0.179, 0.138),
            (0, 0.934, -0.010, 0.172, 0.132),
            (0, 0.940, -0.010, 0.174, 0.134),
            (0, 0.958, -0.009, 0.171, 0.131),
            (0, 0.976, -0.009, 0.165, 0.125),
            (0, 0.982, -0.009, 0.148, 0.109),
        ],
        (cell("sash"), SASH),
        trunk,
        20,
        wind,
    )

    def hang(p):
        t = smooth(0.945, 0.90, p[1])
        return {"pelvis": 1 - t, "ends": t}

    for s in (-1, 1):
        f.sweep(
            [
                (-0.146, 0.948, 0.070),
                (-0.150 - 0.006 * s, 0.900, 0.092),
                (-0.152 - 0.016 * s, 0.815, 0.098 - 0.012 * s),
                (-0.150 - 0.024 * s, 0.735 + 0.030 * s, 0.094 - 0.018 * s),
                (-0.150 - 0.025 * s, 0.728 + 0.030 * s, 0.093 - 0.018 * s),
            ],
            [(0.016, 0.014), (0.026, 0.011), (0.031, 0.008), (0.034, 0.006), (0.030, 0.002)],
            (cell("sash"), SASH),
            hang,
            7,
            caps=False,
            flutter=lambda p, t, u: 0.8 * t * t,
        )
    return f


def belt():
    f = Part("belt")
    f.form(
        [(0, 0.915, -0.010, 0.158, 0.118), (0, 0.916, -0.010, 0.172, 0.131), (0, 0.956, -0.009, 0.171, 0.130), (0, 0.957, -0.009, 0.158, 0.116)],
        LEATHER,
        trunk,
        18,
        lambda i, a, x, y, z: (x, y + 0.006 * sin(a), z),
    )
    f.form([(0, 0.911, 0.124, 0.030, 0.012), (0, 0.961, 0.124, 0.030, 0.012)], GOLD, trunk, 8, caps=True)
    return f


def neckerchief():
    f = Part("neckerchief")
    cloth = (cell("linen"), SCARF)

    def roll(i, a, x, y, z):
        ahead = max(0, cos(a)) ** 2
        return x, y - (0.052 - 0.003 * i) * ahead + 0.004 * sin(5 * a + i), z + 0.022 * ahead

    f.form(
        [
            (0, 1.388, 0.006, 0.098, 0.084),
            (0, 1.392, 0.006, 0.112, 0.097),
            (0, 1.412, 0.007, 0.101, 0.092),
            (0, 1.428, 0.008, 0.086, 0.082),
            (0, 1.432, 0.009, 0.071, 0.070),
        ],
        cloth,
        torso,
        18,
        roll,
    )
    # The fold of the square lies between the shoulder blades.
    rows = []
    for t in (0, 0.12, 0.34, 0.67, 1):
        w = 0.122 * (1 - t) + 0.004
        rows.append([(x * w, 1.412 - 0.165 * t - 0.012 * abs(x), -0.098 - 0.060 * min(1, 2.6 * t) ** 0.7 + 0.026 * x * x * (1 - t)) for x in (-1, -0.5, 0, 0.5, 1)])
    f.surface(rows, cloth, torso, closed=False, flutter=lambda p, t, u: 0.5 * t)
    f.form([(0, 1.322, 0.116, 0.017, 0.014), (0, 1.341, 0.121, 0.026, 0.020), (0, 1.360, 0.115, 0.018, 0.014)], cloth, "knot", 8, caps=True)
    for s in (-1, 1):
        f.sweep(
            [(s * 0.006, 1.336, 0.126), (s * 0.026, 1.292, 0.145), (s * 0.040, 1.238 - 0.02 * s, 0.150), (s * 0.044, 1.228 - 0.02 * s, 0.149)],
            [(0.009, 0.008), (0.021, 0.008), (0.027, 0.005), (0.022, 0.001)],
            cloth,
            "knot",
            6,
            caps=False,
            flutter=lambda p, t, u: 0.7 * t * t,
        )
    return f


def grown(rows, by, lo=0.0, hi=9.0):
    return [(y, w + by, d + by, c, s) for y, w, d, c, s in rows if lo <= y <= hi]


def buttons(f, spots, weigh, r=0.0095):
    for x, y, z in spots:
        f.form([(x, y - r * 0.75, z, r * 0.7, r * 0.45), (x, y, z + 0.003, r, r * 0.75), (x, y + r * 0.75, z, r * 0.7, r * 0.45)], GOLD, weigh, 6, caps=True)


def waistcoat():
    """Skirted over the hips and drawn in at the small of the back by a buckled strap."""
    f = Part("waistcoat")
    rows = [(0.866, 0.206, 0.161, -0.010, 0.1), (0.900, 0.200, 0.156, -0.010, 0.1), (0.955, 0.187, 0.146, -0.008, 0.1), (1.002, 0.183, 0.146, -0.007, 0.13)]
    rows += [(1.040, 0.180, 0.143, -0.007, 0.18), (1.080, 0.179, 0.140, -0.008, 0.25)]
    rows += [(y, w + 0.011, d + 0.011, c, s) for y, w, d, c, s in SHIRT_ROWS if 1.10 < y < 1.38]
    rows[-1] = (1.392, 0.150, 0.100, -0.003, 0.2)
    shell(f, rows, (cell("vest"), VEST), "vest", 26, gap=(0.30, 0.52), puff=0.9, weigh=skirted)
    # The strap runs round the back from one side seam to the other.
    angles = [1.3 * k / 4 for k in range(-4, 5)]
    path = [(0.186 * sin(a), 1.034 + 0.008 * abs(a), -0.007 - 0.151 * cos(a)) for a in angles]
    f.sweep(path, [(0.014, 0.0055)] * len(path), (cell("vest", 0.35, 0.02, 0.6, 0.12), VEST), torso, 6, across=(0, 1, 0), caps=False)
    f.sweep([(-0.017, 1.034, -0.163), (0.017, 1.034, -0.163)], [(0.018, 0.005)] * 2, GOLD, torso, 6, across=(0, 1, 0))
    spots = [(0.052 + 0.012 * i, 0.96 + 0.068 * i, 0.132 - 0.001 * i * i) for i in range(5)]
    buttons(f, spots, torso)
    return f


def lapels(f, swatch, levels, weigh, trim=None):
    for s in (-1, 1):
        rows = []
        for y, w, z, wide in levels:
            rows.append([(s * (w + dx * wide), y, z + dz) for dx, dz in ((-0.05, -0.006), (0, 0.010), (0.25, 0.016), (0.85, 0.004), (1, -0.012))][::s])
        f.surface(rows, swatch, weigh, closed=False)
        if trim:
            f.sweep([row[1 if s > 0 else 3] for row in rows], [0.0045] * len(rows), trim, weigh, 5, caps=False)


def jacket():
    """A seaman's short jacket, unbuttoned, with slit cuffs."""
    f = Part("jacket")
    rows = [(0.842, 0.208, 0.163, -0.008, 0.15), (0.890, 0.200, 0.155, -0.008, 0.15)]
    rows += [(y, max(w, 0.172) + 0.017, max(d, 0.130) + 0.016, c, s) for y, w, d, c, s in SHIRT_ROWS if 0.95 < y < 1.38 and y not in (1.012, 1.085)]
    rows[-1] = (1.398, 0.150, 0.100, -0.003, 0.2)
    shell(f, rows, (cell("coat"), COAT), "coat", 26, gap=(0.52, 0.42), weigh=skirted, flutter=lambda p, t, u: 0.25 * (1 - t) ** 3)
    # A stand-and-fall collar.
    f.form(
        [(0, 1.385, -0.004, 0.120, 0.090), (0, 1.420, -0.002, 0.099, 0.086), (0, 1.436, -0.002, 0.104, 0.091), (0, 1.404, -0.006, 0.128, 0.101)],
        (cell("coat", 0.3, 0.55, 0.7, 0.9), COAT),
        torso,
        16,
        lambda i, a, x, y, z: (x, y - 0.085 * max(0, cos(a)) ** 5, z + 0.026 * max(0, cos(a)) ** 3),
    )
    spots = [(s * (0.085 + 0.005 * i), 0.95 + 0.075 * i, 0.143 - 0.002 * i) for s in (-1, 1) for i in range(5)]
    buttons(f, spots, torso)
    sleeve_path(f, COAT_SLEEVE, (cell("coat sleeve"), COAT), "coat sleeve", 13, (-0.05, 0.52))
    sleeve_path(f, [(0.497, 0.030, 0.031), (0.505, 0.036, 0.036), (0.530, 0.036, 0.035), (0.533, 0.028, 0.028)], LINEN, None, 10)
    return f


COAT_SLEEVE = [
    (-0.080, 0.030, 0.038),
    (-0.040, 0.054, 0.066),
    (0.000, 0.067, 0.077),
    (0.050, 0.071, 0.078),
    (0.110, 0.070, 0.075),
    (0.165, 0.066, 0.070),
    (0.210, 0.064, 0.067),
    (0.245, 0.064, 0.067),
    (0.280, 0.063, 0.066),
    (0.320, 0.061, 0.063),
    (0.370, 0.058, 0.060),
    (0.420, 0.054, 0.056),
    (0.470, 0.050, 0.052),
    (0.506, 0.048, 0.050),
    (0.510, 0.038, 0.040),
]


def captains_coat():
    """Collarless full coat, cut away over the thighs, vented behind and laced at every edge."""
    f = Part("captain's coat")
    blue = (cell("coat"), COAT)
    rows = [(0.930, 0.176, 0.128, -0.009, 0.15)]
    rows += [(y, max(w, 0.165) + 0.015, max(d, 0.124) + 0.015, c, s) for y, w, d, c, s in SHIRT_ROWS if 0.95 < y < 1.38 and y not in (1.012, 1.085)]
    rows[-1] = (1.400, 0.140, 0.098, -0.002, 0.2)
    shell(f, rows, blue, "coat", 28, gap=(0.26, 0.58))
    f.form(
        [(0, 1.388, -0.004, 0.122, 0.092), (0, 1.428, -0.002, 0.092, 0.080), (0, 1.434, -0.002, 0.088, 0.076)],
        [(cell("coat", 0.3, 0.55, 0.7, 0.9), COAT), GOLD],
        torso,
        18,
        lambda i, a, x, y, z: (x, y - 0.060 * max(0, cos(a)) ** 5, z + 0.022 * max(0, cos(a)) ** 3),
    )
    lapels(
        f,
        blue,
        [(0.985, 0.045, 0.131, 0.040), (1.05, 0.048, 0.134, 0.044), (1.12, 0.052, 0.133, 0.050), (1.19, 0.060, 0.133, 0.056), (1.26, 0.068, 0.130, 0.062), (1.32, 0.074, 0.119, 0.060), (1.365, 0.074, 0.103, 0.046)],
        torso,
        GOLD,
    )
    spots = [(s * (0.075 + 0.008 * i), 1.02 + 0.062 * i, 0.139 - 0.002 * i * i * 0.6) for s in (-1, 1) for i in range(5)]
    buttons(f, spots, torso, 0.0105)
    # Skirts: each side hangs from the waist to the knee, flaring in deep pleats.
    field = DRAPES["skirt"]
    for s in (-1, 1):
        side = "R" if s > 0 else "L"

        def hang(p, side=side):
            t = smooth(0.945, 0.80, p[1])
            return {"pelvis": 1 - t, "tail" + side: t}

        levels = [(0.505, 0.268, 0.232, 0.80, 0.30), (0.512, 0.273, 0.237, 0.79, 0.30), (0.590, 0.258, 0.222, 0.66, 0.24), (0.680, 0.238, 0.203, 0.52, 0.17), (0.770, 0.216, 0.180, 0.40, 0.10), (0.855, 0.199, 0.157, 0.31, 0.05), (0.915, 0.187, 0.140, 0.26, 0.02), (0.955, 0.183, 0.134, 0.25, 0.01)]
        rows = []
        n = 15
        for y, w, d, gap, vent in levels:
            v = (y - 0.505) / 0.45
            row = []
            for j in range(n + 1):
                t = j / n
                a = gap + (pi - gap - vent) * t
                full = (1 - v) * 1.6
                bump = float(field(t, v)) * (0.6 + 1.2 * full) + 0.010 * full * cos(a * 9 + s)
                hem = 0.115 * (1 - v) * (1 - t) ** 4
                row.append((s * (w + bump) * sin(a), y + hem, -0.012 + (d + bump) * cos(a)))
            # Turned edges front and back.
            row.insert(0, (row[0][0] * 0.90, row[0][1], row[0][2] - 0.012))
            row.append((row[-1][0] + s * 0.004, row[-1][1], row[-1][2] + 0.014))
            rows.append(row[::s])
        f.surface(rows, (cell("skirt"), COAT), hang, closed=False, flutter=lambda p, t, u: 0.55 * (1 - t) ** 2)
        front = [row[1 if s > 0 else -2] for row in rows]
        f.sweep([(x, y, z + 0.003) for x, y, z in front], [0.0048] * len(front), GOLD, hang, 5, caps=False, flutter=lambda p, t, u: 0.55 * (1 - t) ** 2)
        # Pocket flap with three buttons.
        flap = [[(s * 0.206 * k * sin(a), y, -0.012 + 0.164 * k * cos(a)) for a in (0.95, 1.2, 1.45, 1.7)][::s] for y, k in ((0.800, 1.075), (0.805, 1.105), (0.850, 1.045), (0.856, 0.99))]
        f.surface(flap, (cell("skirt", 0.2, 0.4, 0.6, 0.7), COAT), hang, closed=False)
        buttons(f, [(s * 0.226 * sin(a), 0.792, -0.012 + 0.188 * cos(a)) for a in (1.0, 1.3, 1.6)], hang)
        f.form([(s * 0.052, 0.940, -0.150, 0.012, 0.007), (s * 0.052, 0.953, -0.152, 0.013, 0.009), (s * 0.052, 0.965, -0.150, 0.010, 0.006)], GOLD, trunk, 7, caps=True)
    sleeve_path(f, COAT_SLEEVE[:12] + [(0.440, 0.053, 0.055)], (cell("coat sleeve"), COAT), "coat sleeve", 14, (-0.05, 0.52))
    # Deep turned-back cuffs with lace, and linen at the wrist.
    sleeve_path(f, [(0.425, 0.050, 0.052), (0.420, 0.068, 0.070), (0.428, 0.071, 0.073)], GOLD, None, 14)
    sleeve_path(f, [(0.428, 0.071, 0.073), (0.470, 0.069, 0.071), (0.505, 0.066, 0.068), (0.508, 0.045, 0.046)], (cell("coat sleeve", 0, 0.72, 1, 0.98), COAT), None, 14, (0.42, 0.51))
    sleeve_path(f, [(0.495, 0.034, 0.036), (0.508, 0.044, 0.046), (0.532, 0.049, 0.052), (0.538, 0.044, 0.047), (0.530, 0.030, 0.032)], WHITE, None, 12, flutter=lambda p, t, u: 0.15)
    return f


def captains_linen():
    """Buff waistcoat, stock and falling cravat."""
    f = Part("captain's linen")
    rows = [(0.880, 0.166, 0.126, -0.008, 0.1), (0.930, 0.166, 0.124, -0.008, 0.1), (1.0, 0.168, 0.124, -0.008, 0.2), (1.10, 0.174, 0.126, -0.008, 0.3), (1.20, 0.182, 0.127, -0.008, 0.4), (1.29, 0.188, 0.121, -0.007, 0.5), (1.37, 0.140, 0.098, -0.003, 0.2)]
    shell(f, rows, (cell("vest"), VEST), "vest", 22, puff=0.6)
    buttons(f, [(0.004, 0.99 + 0.052 * i, 0.121) for i in range(5)], torso, 0.0075)
    f.form(
        [(0, 1.372, 0.012, 0.098, 0.086), (0, 1.392, 0.012, 0.088, 0.083), (0, 1.420, 0.013, 0.076, 0.076), (0, 1.446, 0.016, 0.070, 0.073), (0, 1.452, 0.017, 0.062, 0.064)],
        WHITE,
        torso,
        16,
        lambda i, a, x, y, z: (x, y + 0.004 * sin(7 * a + i) - 0.020 * max(0, cos(a)) ** 2, z),
    )
    f.form([(0, 1.356, 0.106, 0.016, 0.013), (0, 1.376, 0.112, 0.025, 0.019), (0, 1.395, 0.106, 0.017, 0.013)], WHITE, "knot", 8, caps=True)
    for s in (-1, 1):
        f.sweep(
            [(s * 0.008, 1.368, 0.116), (s * 0.018, 1.318, 0.135), (s * 0.024, 1.250, 0.144), (s * 0.026, 1.185 + 0.014 * s, 0.142), (s * 0.026, 1.178 + 0.014 * s, 0.140)],
            [(0.010, 0.009), (0.022, 0.012), (0.030, 0.010), (0.034, 0.007), (0.030, 0.002)],
            WHITE,
            "knot",
            7,
            caps=False,
            shape=lambda i, a: 0.10 * sin(5 * a),
            flutter=lambda p, t, u: 0.5 * t * t,
        )
    return f


def captains_sash():
    f = Part("captain's sash")
    field = DRAPES["sash"]

    def wind(i, a, x, y, z):
        b = 1.5 * float(field((a / tau + 0.5) % 1, i / 6))
        return x + b * sin(a), y + 0.010 * sin(a) + 0.003 * cos(2 * a + i), z + b * cos(a)

    f.form(
        [
            (0, 0.958, -0.009, 0.176, 0.128),
            (0, 0.964, -0.009, 0.200, 0.151),
            (0, 0.984, -0.009, 0.204, 0.156),
            (0, 1.002, -0.009, 0.200, 0.151),
            (0, 1.008, -0.009, 0.203, 0.154),
            (0, 1.026, -0.009, 0.200, 0.151),
            (0, 1.034, -0.009, 0.176, 0.128),
        ],
        (cell("sash"), SASH),
        trunk,
        22,
        wind,
    )

    def hang(p):
        t = smooth(0.99, 0.93, p[1])
        return {"pelvis": 1 - t, "ends": t}

    for s in (-1, 1):
        f.sweep(
            [(-0.170, 0.996, 0.066), (-0.180 - 0.006 * s, 0.940, 0.082), (-0.190 - 0.014 * s, 0.850, 0.090 - 0.012 * s), (-0.196 - 0.020 * s, 0.770 + 0.030 * s, 0.090 - 0.018 * s), (-0.196 - 0.020 * s, 0.764 + 0.030 * s, 0.088 - 0.018 * s)],
            [(0.016, 0.014), (0.028, 0.012), (0.032, 0.009), (0.036, 0.006), (0.030, 0.002)],
            (cell("sash"), SASH),
            hang,
            7,
            caps=False,
            flutter=lambda p, t, u: 0.8 * t * t,
        )
    # Sword belt below the silk.
    f.form(
        [(0, 0.912, -0.010, 0.170, 0.124), (0, 0.913, -0.010, 0.196, 0.148), (0, 0.950, -0.009, 0.195, 0.147), (0, 0.951, -0.009, 0.170, 0.124)],
        LEATHER,
        trunk,
        20,
        lambda i, a, x, y, z: (x, y + 0.006 * sin(a), z),
    )
    f.form([(0, 0.905, 0.140, 0.034, 0.012), (0, 0.958, 0.140, 0.034, 0.012)], GOLD, trunk, 8, caps=True)
    return f


def boots():
    f = Part("boots")
    shaft = [(y, x, z, a + 0.011, b + 0.012) for y, x, z, a, b in CALF[2:-1]]
    creases = [(0.106, 0.095, -0.001, 0.051, 0.061), (0.118, 0.095, -0.002, 0.056, 0.066), (0.134, 0.095, -0.004, 0.050, 0.057), (0.150, 0.095, -0.005, 0.053, 0.059)]
    leg_tube(f, [*creases, *shaft[1:]], LEATHER, None, 12, (0.085, 0.44))
    # Folded tops below the knee.
    leg_tube(
        f,
        [(0.352, 0.095, -0.010, 0.066, 0.070), (0.350, 0.095, -0.010, 0.078, 0.082), (0.400, 0.095, -0.006, 0.079, 0.083), (0.446, 0.095, -0.001, 0.075, 0.079), (0.450, 0.095, 0.000, 0.062, 0.066)],
        (cell("sole", 0, 0.4, 1, 1), FIXED),
        None,
        12,
        (0.35, 0.45),
    )
    for s in (-1, 1):
        side = "R" if s > 0 else "L"
        f.form(
            [
                (0, 0.000, 0.055, 0.051, 0.130),
                (0, 0.020, 0.055, 0.054, 0.134),
                (0, 0.024, 0.055, 0.050, 0.130),
                (0, 0.052, 0.053, 0.050, 0.126),
                (0, 0.072, 0.036, 0.049, 0.104),
                (0, 0.100, 0.010, 0.049, 0.074),
                (0, 0.128, -0.002, 0.046, 0.054),
            ],
            [SOLE, SOLE] + [LEATHER] * 4,
            "foot" + side,
            14,
            shoe_last(s),
            caps=True,
        )
    return f


def garments():
    return [
        neck(),
        shirt(),
        shirt_front(),
        shirt_sleeves(True),
        shirt_sleeves(False),
        forearms(),
        hands(),
        breeches(),
        trousers(),
        calves(),
        stockings(),
        shoes(),
        bare_feet(),
        sash(),
        belt(),
        neckerchief(),
        waistcoat(),
        jacket(),
        captains_coat(),
        captains_linen(),
        captains_sash(),
        boots(),
    ]
