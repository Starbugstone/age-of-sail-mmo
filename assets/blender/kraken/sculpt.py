"""Sculpt the cephalopod in metres. Only the skinning weights connect to the rig.

A standard set of sections forms the mantle, shell creases and each arm.
Every cup is hollow, with a foot, rounded lip and dark central pit. The arm is
straight in its bind pose so the two rows and the skin deform together.
"""

from math import cos, exp, floor, pi, sin, tau

from mathutils import Vector
from motion import (
    ARMS,
    FIN_RAYS,
    JAW,
    MANTLE,
    ROOT,
    TIP,
    arm_name,
    clamp,
    eye_name,
    fin_name,
    joint_index,
    lid_name,
    profile,
    reach,
    rise,
)
from pigment import uv

X, Y, Z = Vector((1, 0, 0)), Vector((0, 1, 0)), Vector((0, 0, 1))
BASE = "Mantle"
CUPS = "Suckers"
EYES = "Amber"
CORE = ((ROOT, 1),)


def weights(a, b, t):
    t = clamp(t)
    return ((a, 1 - t), (b, t))


def cloak(p):
    if p.y > 13.8:
        return weights(MANTLE, TIP, rise(13.8, 14.58, p.y))
    return weights(ROOT, MANTLE, rise(7, 11, p.y))


def web_weights(p):
    # Wrap the outside in a travelling wave. Keep the inside edge welded to
    # the fluted hood, and give the raised rim exactly the skin's weights.
    side = -1 if p.x < 0 else 1
    u = clamp((p.y - FIN_RAYS[0][1]) / (FIN_RAYS[-1][1] - FIN_RAYS[0][1]))
    k = u * (len(FIN_RAYS) - 1)
    i = min(len(FIN_RAYS) - 2, int(k))
    edge = rise(3.21, 5.32, abs(p.x) + rise(11.9, 13.47, p.y) * 1.3)
    w = edge * rise(7.5, 9.3, p.y) * rise(14.03, 13.1, p.y)
    rings = weights(fin_name(side, i), fin_name(side, i + 1), k - i)
    return tuple((bone, v * (1 - w)) for bone, v in cloak(p)) + tuple((bone, w * v) for bone, v in rings)


def cardinal(rows, t):
    return tuple(profile(col, t) for col in zip(*rows))


class Skin:
    def __init__(self):
        self.parts = []
        self.vertices = []
        self.faces = []
        self.uv = []
        self.groups = []

    def grid(self, n, m, point, texture, pigment, skin=None, part=BASE, seal=False):
        """Longitudinal grid. The last ring loops back around to the first ray."""
        offset = len(self.vertices)
        for i in range(n + 1):
            t = i / n
            for j in range(m):
                p = point(t, tau * j / m)
                self.vertices.append(p)
                self.groups.append(skin(p) if skin else CORE)

        def id(i, j):
            return offset + i * m + j % m

        def add(ids, coords):
            self.parts.append(part)
            self.faces.append(ids)
            self.uv.extend(uv(pigment, *texture(t, s)) for t, s in coords)

        for i in range(n):
            for j in range(m):
                v, w = i / n, (i + 1) / n
                a, b = j / m, (j + 1) / m
                add(
                    (id(i, j), id(i, j + 1), id(i + 1, j + 1), id(i + 1, j)), [(v, a), (v, b), (w, b), (w, a)]
                )
        if seal:
            for i, order in ((0, range(m - 1, -1, -1)), (n, range(m))):
                add(tuple(id(i, j) for j in order), [(i / n, j / m) for j in order])

    def tube(self, rows, pigment="fold", sides=9, cuts=2, skin=None, part=BASE, normal=Z):
        """Tapered sweep with a parallel-transported frame to avoid flips."""
        n = (len(rows) - 1) * cuts
        sections = [cardinal(rows, i / n) for i in range(n + 1)]
        centres = [Vector(s[:3]) for s in sections]
        frames = []
        basis = normal
        for i, section in enumerate(sections):
            axis = (centres[min(n, i + 1)] - centres[max(i - 1, 0)]).normalized()
            a = basis - axis.dot(basis) * axis
            if a.length < 0.05:
                a = axis.orthogonal()
            basis = a.normalized()
            frames.append((basis, axis.cross(basis)))

        def p(t, phi):
            i = round(n * t)
            a, b = frames[i]
            return (
                centres[i]
                + a * (cos(phi) * max(0.002, sections[i][3]))
                + b * (sin(phi) * max(0.002, sections[i][-1]))
            )

        self.grid(n, sides, p, lambda t, s: (t, s), pigment, skin, part, seal=True)


# y, two radii, z axis. The hood leans back, drawing a point above the ears.
PROFILE = [
    (-3.4, 0.15, 0.25, -0.2),
    (-2.25, 2.4, 2.9, -0.35),
    (-0.15, 4.19, 3.8, -0.25),
    (1.36, 4.57, 4.3, -0.25),
    (2.76, 4.52, 4.29, -0.34),
    (3.77, 4.28, 4.06, -0.31),
    (4.98, 4.13, 3.71, -0.19),
    (5.96, 4.11, 3.66, -0.08),
    (6.83, 4.42, 3.61, 0.14),
    (7.77, 4.32, 3.74, 0.61),
    (8.29, 3.95, 3.79, 1.15),
    (9.13, 4.16, 4.15, 1.73),
    (10.46, 4.19, 3.97, 2.22),
    (11.81, 3.88, 3.42, 2.72),
    (12.92, 3.02, 2.65, 3.26),
    (13.77, 2.04, 1.74, 3.85),
    (14.33, 1.05, 0.95, 4.28),
    (14.58, 0.08, 0.08, 4.62),
]


def mantle(t, phi):
    y, w, d, z = cardinal(PROFILE, t)
    rib = cos(phi * 11 - 1.6 * cos(4 * t))
    hood = rise(0.53, 0.71, t)
    groove = 1 + 0.014 * rise(0.25, 0.5, t) * sin(23 * phi + 15 * t) + 0.035 * hood * rib
    groove += 0.033 * sin(10 * phi + 4.8 * t) * rise(0.5, 0.2, t)
    crest = 0.049 * cos(3 * phi) + 0.016 * sin(14 * phi - 4 * t)
    shadow = 0.047 * exp(-(((abs(phi - pi) - 0.64) / 0.15) ** 2)) * exp(-(((y - 5.8) / 0.85) ** 2))
    return Vector(
        (
            w * sin(phi) * (groove + crest - shadow),
            y + 0.19 * sin(6 * phi + 2 * t) * sin(pi * t) ** 2,
            z + d * cos(phi) * (groove + crest - shadow),
        )
    )


def head(s):
    s.grid(
        51, 60, mantle, lambda t, k: (k, (cardinal(PROFILE, t)[0] + 3.4) / 17.98), "mantle", cloak, seal=True
    )
    for sign in (-1, 1):
        # Cartilaginous ear fins with a scalloped edge and a pronounced leading rib.
        def ear(t, a, sign=sign):
            wave = 0.14 * sin(23 * t + 0.6)
            leading = 0.5 + 0.5 * cos(a)
            x, y, z = cardinal(
                [
                    (3.56, 7.23, 1.8),
                    (4.65, 8.48, 2.53),
                    (5.4, 9.87, 3.64),
                    (5.38, 11.31, 4.88),
                    (4.64, 12.41, 5.86),
                    (3.36, 13.21, 6.42),
                    (0.76, 14.18, 5.04),
                ],
                t,
            )
            body = 0.001 + sin(t * pi) ** 0.69
            trail = body * (leading * 2.83 - 2.27)
            # Width travels from embedded edge to rim. Thin rolled sections close the backs.
            return Vector(
                (
                    sign * (x + trail + leading * wave * body),
                    y + 0.32 * trail,
                    z + 0.65 * trail - 0.34 * sign * sin(a) * body,
                )
            )

        s.grid(26, 12, ear, lambda t, k: (0.5 + 0.5 * cos(k * tau), t), "web", web_weights, seal=True)
        s.tube(
            [
                (*ear(i / 15, 0), (0.11 + 0.12 * sin(pi * i / 15)) * (0.2 if i in (0, 15) else 1))
                for i in range(16)
            ],
            skin=web_weights,
            sides=7,
            cuts=1,
        )

        # Cheek plates with carved troughs and eye horns.
        def ridge(entries, skin=None, sign=sign, **kwargs):
            s.tube([(sign * x, *k) for x, *k in entries], skin=skin, **kwargs)

        ridge(
            [
                (0.1, 5.75, -3.63, 0.045),
                (0.91, 6.15, -3.87, 0.38),
                (1.96, 6.75, -3.92, 0.47),
                (3.08, 7.14, -3.18, 0.61),
                (3.91, 7.5, -2.16, 0.52),
                (4.79, 8.23, -1.62, 0.28),
                (5.02, 8.82, -1.18, 0.008),
            ],
            skin=cloak,
            sides=12,
            cuts=3,
        )
        ridge(
            [
                (0.47, 6.42, -3.35, 0.04),
                (1.74, 7.2, -3.42, 0.27),
                (2.62, 7.76, -2.84, 0.27),
                (3.6, 8.36, -1.67, 0.04),
            ],
            skin=cloak,
        )
        for j in range(3):
            ridge(
                [
                    (3.12 - j * 0.21, 4.91 - 0.53 * j, -3.12, 0.035),
                    (3.96 - j * 0.23, 5.16 - 0.58 * j, -2.12, 0.27 - 0.034 * j),
                    (4.18, 5.56 - 0.6 * j, -0.97, 0.23 - 0.034 * j),
                    (3.99, 6.06 - 0.65 * j, 0.21, 0.03),
                ],
                skin=cloak,
            )
        ridge(
            [
                (0.31, 5.74, -3.65, 0.08),
                (0.65, 4.83, -4, 0.32),
                (1.68, 4.07, -4.05, 0.39),
                (2.72, 3.26, -3.94, 0.39),
                (3.17, 2.63, -3.63, 0.024),
            ]
        )
        ridge(
            [
                (0.27, 5.42, -3.82, 0.05),
                (0.39, 4.56, -4, 0.2),
                (1.1, 3.76, -4.43, 0.28),
                (1.42, 2.59, -4.61, 0.38),
                (1.77, 1.64, -4.58, 0.19),
                (1.8, 0.93, -4.29, 0.04),
            ]
        )
        # Axial ridges on the hood fade through the crown joint.
        for chain, thickness in ((0.05, 0.15), (0.52, 0.17), (1.21, 0.16), (2.1, 0.135), (2.77, 0.16)):
            rows = []
            for j in range(10):
                u = j / 9
                pos = mantle(0.524 + 0.427 * u, pi - sign * (chain + 0.096 * sin(pi * u * 1.7)))
                rows.append((*pos, max(0.01, thickness * sin(pi * u) ** 0.5)))
            s.tube(rows, cuts=2, sides=6, skin=cloak)
        eye(s, sign)
    beak(s)


def socket(sign):
    centre = Vector((2.44 * sign, 5.74, -3.25))
    normal = Vector((0.47 * sign, 0.03, -0.88)).normalized()
    right = Vector((-normal.z, 0, normal.x)).normalized()
    return centre, normal, right, right.cross(normal)


def eye(s, sign):
    # The viewing surface sits under an overhanging almond-shaped lid.
    centre, normal, right, up = socket(sign)

    def skin(p):
        # The lids slide over a rigid eye and meet along the sloping pupil.
        offset = p - centre
        h = offset.dot(up) - 0.29 * sign * offset.dot(right)
        return weights(ROOT, lid_name(sign, h > 0), abs(h) / 0.76 * rise(0.09, 0.64, offset.dot(normal)))

    def dome(rows, t, a):
        r, z = rows[round(t * (len(rows) - 1))]
        x = r * cos(a)
        y = r * 0.72 * sin(a) * (0.79 + 0.21 * abs(sin(a))) + 0.29 * x * sign
        return centre + right * x + up * y + normal * z

    # Tuck the ends of the sculpted lid into the cheeks.
    lid = [
        (0.87, 0.64),
        (0.94, 0.74),
        (1.04, 0.76),
        (1.14, 0.66),
        (1.2, 0.56),
        (1.285, 0.462),
        (1.35, 0.333),
        (1.39, 0.21),
        (1.42, -0.22),
        (1.45, -1.03),
    ]
    s.grid(len(lid) - 1, 32, lambda t, a: dome(lid, t, a), lambda t, k: (k, 1 - t), "fold", skin)
    glass = [(0.002, 1), (0.41, 0.938), (0.68, 0.85), (0.88, 0.705), (1.07, 0.58)]

    def iris(t, k):
        r = 0.48 * glass[round(t * (len(glass) - 1))][0] / 1.07
        return 0.5 + r * cos(tau * k), 0.5 + r * sin(tau * k)

    s.grid(
        len(glass) - 1,
        32,
        lambda t, a: dome(glass, t, a),
        iris,
        "iris",
        lambda p: ((eye_name(sign), 1),),
        part=EYES,
    )


def beak(s):
    # Two opposed pieces of hooked horn and a fleshy upper rim.
    s.tube(
        [
            (0.0, 4.15, -3.72, 0.23, 0.55),
            (0.0, 3.19, -4.53, 0.61, 1.37),
            (0.0, 2.15, -4.26, 0.72, 1.39),
            (0.0, 1.21, -4.04, 0.37, 1.02),
        ],
        "beak",
        14,
        3,
    )
    s.tube(
        [
            (0.0, 3.75, -4.12, 0.23, 0.46),
            (0.0, 3.29, -4.72, 0.53, 1.03),
            (0.0, 2.96, -5.24, 0.49, 0.79),
            (0.0, 2.53, -5.61, 0.27, 0.39),
            (0.0, 1.92, -5.62, 0.008, 0.01),
        ],
        "beak",
        14,
        3,
    )
    s.tube(
        [
            (0.0, 1.28, -4.15, 0.42, 0.71),
            (0.0, 1.33, -4.94, 0.38, 0.84),
            (0.0, 1.66, -5.4, 0.21, 0.55),
            (0.0, 2.02, -5.49, 0.008, 0.12),
        ],
        "beak",
        14,
        3,
        skin=lambda p: ((JAW, 1),),
        normal=Y,
    )


def arm(s, pair, sign):
    x, y, z, length, base, count = ARMS[pair]
    start = Vector((x * sign, y, z))

    def radius(t):
        return base * (
            0.036 + 0.97 * (1 - clamp(t)) ** 0.81 + 0.043 * sin(pi * t * 3) ** 2 * rise(0.95, 0.12, t)
        )

    def weight(p):
        # Share across the neighbouring hinges, including the roots of the cups.
        v = joint_index((p.y - y) / length) * count
        i = floor(v)
        w = v - i
        if i <= 0 or i >= count - 1:
            j = 0 if i <= 0 else count - 2
            return weights(arm_name(pair, sign, j), arm_name(pair, sign, j + 1), v - 0.5 - j)
        return tuple(
            (arm_name(pair, sign, i + k - 1), q)
            for k, q in enumerate((0.5 * (1 - w) ** 2, 0.5 + w - w * w, 0.5 * w * w))
        )

    def form(t, a):
        r = radius(t)
        if t == 1:
            r *= 0.07
        flutes = 1 + 0.026 * cos(6 * a + 2.6 * t) + 0.015 * cos(11 * a - 3 * t)
        back = 1 + 0.09 * cos(a) * sin(pi * t)
        return start + Vector((sin(a) * r * flutes, length * t, cos(a) * r * flutes * back))

    s.grid(
        count * 2, 16, lambda t, a: form(reach(t), a), lambda t, k: (k, reach(t)), "arm", weight, seal=True
    )
    # The suckers are part of the skin, never independently moving particles.
    total = round(length / base * 1.32)
    for row in (-1, 1):
        for j in range(total):
            q = (j + 0.5 + 0.13 * row) / total
            t = 0.045 + 0.91 * (1 - (1 - q) ** 1.39)
            a = pi + row * (0.438 + 0.034 * sin(17 * t + pair))
            foot = form(t, a)
            r = radius(t) * 0.392
            direction = Vector((sin(a), 0.04, cos(a))).normalized()
            sucker(s, t, foot, r, direction, weight)


def sucker(s, t, foot, r, direction, weight):
    side = direction.cross(Y).normalized()
    # Axial offset and radial fraction. The seam lies in the shaded foot.
    rings = ((-0.41, 0.84), (0.17, 0.8), (0.42, 1), (0.6, 0.81), (0.45, 0.44), (0.21, 0.17))

    def point(u, phi):
        height, width = rings[round(u * (len(rings) - 1))]
        outer = Y * (cos(phi) * 1.12) + side * sin(phi)
        return foot + (direction * height + outer * width) * r

    def coords(u, k):
        d = (1.03, 0.96, 0.91, 0.76, 0.44, 0.17)[round(u * (len(rings) - 1))]
        return 0.5 + 0.48 * d * cos(k * tau), 0.5 + 0.48 * d * sin(k * tau)

    s.grid(len(rings) - 1, 8 if t < 0.69 else 6, point, coords, "cup", weight, CUPS, seal=True)


def build_skin():
    s = Skin()
    head(s)
    for i in range(len(ARMS)):
        for side in (-1, 1):
            arm(s, i, side)
    return s
