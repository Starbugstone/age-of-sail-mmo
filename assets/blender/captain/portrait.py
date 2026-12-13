"""Continuous sculpted face, inset eyes, swept hair and the optional beard, queue and hat."""

from math import cos, exp, pi, sin, sqrt, tau

from workshop import clamp, loft, mix, sample, stud, surface, sweep, vertex

# Horizontal sections of the mandible, zygoma and skull. Heights relative to the chin,
# half-width, depth at centre front, depth at the ear plane, depth at centre back.
CHIN = 1555
HEAD = [
    (0, 13, 106, 92, 82), (3, 24, 115, 81, 69), (8, 34, 121, 61, 43),
    (15, 44, 124, 38, 9), (24, 53, 122, 22, -19), (31, 58, 121, 17, -31),
    (38, 61, 122, 15, -45), (46, 63, 122, 14, -53), (55, 66, 122, 13, -60),
    (65, 68, 120, 12, -67), (75, 71, 117, 11, -74), (89, 76, 115, 10, -82),
    (99, 78, 114, 9, -85), (109, 77, 114, 9, -89), (120, 75, 116, 9, -90),
    (130, 75, 121, 9, -91), (140, 77, 122, 9, -90), (157, 80, 119, 9, -85),
    (172, 81, 114, 9, -80), (189, 78, 104, 8, -71), (207, 69, 89, 8, -58),
    (221, 51, 67, 8, -39), (231, 30, 43, 7, -22), (235, 8, 17, 7, -1),
]
# Projection and half-width of nose from columella to glabella.
NOSE = [
    (58, 0, 6), (63, 5, 5), (66, 11, 5.5), (68, 13.5, 6), (70, 15.6, 7),
    (73, 23, 9), (77, 27.5, 11), (81, 28, 11), (86, 26, 10), (94, 21, 9), (106, 14, 8),
    (117, 7, 9), (129, 2, 10), (137, 0, 13),
]


def bell(t):
    return exp(-t * t)


def mouth(x):
    return 43 - 0.92 * bell((abs(x) - 11) / 7) + 3.7 * (x / 26) ** 2 + 0.059 * x


def face(x, y):
    """Sculpt and paint the same surface the brows, lids, lips and whiskers follow."""
    w, front, side, _ = sample(HEAD, y)
    a = abs(x)
    u = min(1, a / w)
    # A flatter facial mask than the cranium, tapering to the side plane at the temple.
    z = mix(side, front, sqrt(1 - u * u) * (1 + 0.23 * u ** 2))
    cheek = bell((a - 46) / 20) * bell((y - 91) / 17)
    hollow = bell((a - 51) / 14) * bell((y - 61) / 16)
    socket = bell((a - 32) / 19) * bell((y - 113) / 11)
    ridge = bell((a - 27) / 23) * bell((y - 126 - a * 0.13) / 7)
    smile = bell((a - 19 - (67 - y) * 0.4) / 3.8) * bell((y - 56) / 15)
    muzzle = bell(a / 32) * bell((y - 50) / 19)
    z += 5.2 * cheek - 3.1 * hollow - 7 * socket + 3.5 * ridge - 2 * smile + 3 * muzzle
    z += 0.95 * bell((a - 5) / 3.9) * bell((y - 56) / 7)
    length, width = sample(NOSE, y)
    wing = bell((a - 12) / 6) * bell((y - 72) / 6.7)
    # Round the outer rim and hollow each nostril either side of the septum.
    rim = bell((a - 15) / 4.8) * bell((y - 74) / 4.5)
    nostril = bell((a - 10.6) / 4.2) * bell((y - 68.6 + 0.18 * (a - 11)) / 1.8)
    z += length * bell((a / width) ** 1.34) + 9 * wing + 3 * rim - 1.5 * nostril
    # Lower lip rolls into a shadow above the chin. Slightly raised left corner.
    dy = y - mouth(x)
    lip = clamp((27 - a) / 13)
    cupid = 2.4 + 1.3 * bell((a - 6) / 4)
    upper = lip * bell((dy - cupid) / 3.9)
    lower = lip * bell((dy + 3.7) / 4.1)
    seam = clamp((28 - a) / 6) * bell(dy / 1.15)
    z += 3.8 * upper + 4.25 * lower - 0.82 * seam
    z -= 1.35 * bell((y - 33) / 4.6) * bell(a / 17)
    z -= 1.1 * bell((a - 26) / 3.2) * bell(dy / 3)
    v = 0.96 - 0.18 * u ** 3 - 0.09 * hollow - 0.21 * socket - 0.085 * smile
    v -= 0.11 * bell((y - 32) / 3.4) * bell(a / 18)
    v -= 0.09 * bell((y - 65) / 3.6) * bell(a / 18)
    v -= 0.26 * bell((a - 25.5) / 3.8) * bell(dy / 2.9) + 0.56 * seam
    v -= 0.06 * bell((a - 33) / 18) * bell((y - 103) / 4.5)
    v -= 0.12 * bell((a - 12) / 4) * bell((y - 122) / 7)
    # Nostrils are shaded recesses under the alae, feathered into the wing.
    v += 0.14 * bell(a / 5) * bell((y - 70) / 6) - 0.77 * nostril
    v += 0.04 * cheek + 0.035 * ridge
    v -= 0.046 * bell((y - 148 - 1.25 * sin(x / 8)) / 2.5) * bell(a / 39)
    v -= 0.06 * bell((y - 108 + 0.19 * (a - 47)) / 2.5) * bell((a - 52) / 9)
    flush = 0.068 * cheek + 0.083 * bell(a / 18) * bell((y - 76) / 12)
    red = 0.36 * upper + 0.27 * lower
    return z, (v * (1 - 0.41 * red), v * (1 - flush - red), v * (1 - 0.66 * flush - 0.66 * red))


def skull():
    rows = []
    levels = sorted({row[0] for row in HEAD + NOSE} | set(range(32, 54, 2)) |
                    {43, 57, 61, 67, 69, 71, 83, 91, 96, 102, 112, 115, 124, 133, 144, 148, 151, 162})
    for y in levels:
        w, _, side, back = sample(HEAD, y)
        row = []
        for j in range(-28, 29):
            x = w * sin(pi * j / 56)
            # Concentrate points around the features while retaining the side curvature.
            x *= 0.64 + 0.36 * (x / w) ** 2
            # Bend the central rows along the mouth so its crease is part of the skin.
            follow = clamp((36 - abs(x)) / 9) * clamp((12 - abs(y - 43)) / 9)
            height = y + follow * (mouth(x) - 43)
            z, paint = face(x, height)
            row.append(vertex(x, CHIN + height, z, paint))
        for j in range(1, 16):
            t = pi * j / 16
            row.append(vertex(w * cos(t), CHIN + y, mix(side, back, sin(t)), 0.73))
        rows.append(row)
    surface("Skin", "Head", rows, closed=True, caps=True)

    for s in (-1, 1):
        ear(s)
        eye(s)


def ear(s):
    # Recessed concha, rolled helix and lobule.
    rows = []
    for r, elevation, v in [(1, 0, 0.7), (0.91, 3.7, 0.93), (0.76, 5, 1),
                             (0.64, 2, 0.79), (0.39, 3, 0.74), (0.2, -2, 0.42), (0.02, -3, 0.4)]:
        row = []
        for j in range(18):
            a = tau * j / 18
            u, h = r * cos(a), r * sin(a)
            x = 79 + 11 * u + 6 * h + elevation * 0.6
            row.append(vertex(s * x, 1651 + 32 * h, 22 - 13 * u + elevation, (v, 0.79 * v, 0.8 * v)))
        rows.append(row)
    surface("Skin", "Head", rows, closed=True, flip=s < 0)
    stud("Skin", "Head", s * 77, 1649, 12, 11, 26, 6)
    if s < 0:
        loop = [(s * (82 + 7 * cos(tau * i / 16)), 1620 + 10 * sin(tau * i / 16),
                 20 + 4 * cos(tau * i / 16), 1.55, 1.55) for i in range(17)]
        sweep("Gold", "Head", loop, n=6)


def eye(s):
    """An almond aperture cut by upper and lower lids. The iris shares its curvature."""
    centre = 32
    height = 113 + 0.42 * s

    def lid(u, top):
        return height + u * 0.78 + (1 - u * u) ** 0.82 * ((4.7 - u) if top else (-3.3 - u * 0.5))

    def cornea(x, y):
        return 112.6 - 0.36 * (x - centre) - 0.034 * ((x - centre) ** 2 + (y - height) ** 2)

    # Paint the sclera, iris, pupil and catchlight into one convex surface. A separate
    # iris disc flickers behind the whites at the port camera's near/far ratio.
    rows = []
    for i in range(13):
        row = []
        for j in range(-20, 21):
            u = j / 20.05
            x = centre + 15.3 * u
            y = mix(lid(u, False), lid(u, True), i / 12)
            dx, dy = x - centre + 0.6, y - height - 0.1
            r = sqrt(dx ** 2 + dy ** 2)
            v = 0.98 - 0.22 * u ** 2 - 0.22 * (i / 12) ** 3
            iris = 0.014 + 0.33 * clamp((r - 2.6) / 1.2) * clamp((6.2 - r) / 1.4) * (1 - 0.77 * i / 12)
            highlight = 0.98 * bell((dx + s * 1.65) / 1.13) * bell((dy - 2.05) / 0.96)
            paint = (iris * 0.47 + highlight, iris * 0.83 + highlight, iris + highlight)
            if r > 5.97:
                paint = (v * 0.84, v * 0.93, v)
            row.append(vertex(s * x, CHIN + y, cornea(x, y), paint))
        rows.append(row)
    surface("Linen", "Head", rows, flip=s < 0)
    for closed, part in [(False, "Lids"), (True, "Blink")]:
        for top in (True, False):
            rim, rows = [], []
            for step, bulge, tone in [(0, 0.5, 0.65), (1.45, 0.9, 0.91), (3, 0.78, 0.88),
                                      (5.5, 0.32, 0.78), (8, 0.15, 0.85), (12, -0.8, 0.83)]:
                row = []
                for j in range(-12, 13):
                    u = j / 12
                    x = centre + (15.3 + step * 0.76) * u
                    y = lid(u, top) + (1 if top else -1) * step * (1 - 0.86 * u ** 2)
                    blend = clamp(step / 12)
                    z = mix(cornea(centre + 15.3 * u, lid(u, top)), face(x, y)[0], blend * (2 - blend))
                    z += bulge * (1 if top else 0.62) - 1.7 * u ** 4
                    if closed:
                        # Meet just above the lower lid. Stretch the fold over the globe
                        # while the outermost ring stays anchored in the socket.
                        seam = mix(lid(u, False), lid(u, True), 0.16)
                        y += (seam - lid(u, top)) * (1 - blend)
                        if step == 0:
                            x += 0.9 * u ** 3
                        if step < (8 if top else 3):
                            z = max(z, cornea(x, y) + 0.75 + bulge)
                    row.append(vertex(s * x, CHIN + y, z, (tone, tone * 0.947, tone * 0.942)))
                    if top and step == 0:
                        rim.append((s * x, CHIN + y, z + 0.33, 0.17 + 0.55 * (1 - u * u), 0.46))
                rows.append(row)
            surface("Skin", "Head", rows, flip=top != (s > 0), part=part)
            if top:
                sweep("Eye", "Head", rim, n=5, part=part)
    brow = []
    for x, y, w in [(11, 127, 0.7), (15, 127, 2.4), (23, 128, 3.1), (32, 129, 3.4),
                    (42, 130, 3.3), (48, 129, 2.8), (54, 126, 1.7), (60, 122, 0.3)]:
        y += s * (1.65 - x / 60)
        brow.append((s * x, CHIN + y, face(x, y)[0] + 1.25, w, 2))
    sweep("Hair", "Head", brow, value=0.69)


def make_portrait():
    skull()
    whiskers()
    hair()
    hat()


def whiskers():
    # Short boxed beard following the lower jaw. The top curves under the lip and up
    # to each temple. Turning the bottom back under the chin keeps the beard solid.
    rows = []
    for t, depth, tone in [(-0.2, -27, 0.39), (0, -6, 0.54), (0.13, 6, 0.65),
                           (0.33, 10, 0.85), (0.54, 8, 0.92), (0.77, 5, 0.7),
                           (0.96, 2.6, 0.65), (1, -1.5, 0.49)]:
        row = []
        for j in range(-44, 45):
            u = abs(j / 48)
            x = 70 * sin(u * 1.49)
            top = 27 + 5 * bell(x / 8) + 42 * u ** 2 + 69 * u ** 9 + 0.25 * sin(j * 0.77)
            bottom = -13 + 39 * u ** 2.4 + 0.32 * sin(j * 2.5)
            y = mix(bottom, top, max(t, 0))
            w = sample(HEAD, max(y, 10))[0] + max(0, 29 - y) * 0.39
            curl = 0.82 * sin(0.055 * y + j * 0.31) + 0.65 * sin(0.74 * j)
            strand = (0.46 * sin(j * 1.41 + curl) + 0.23 * sin(j * 3.7 - curl)) * (1 - 0.85 * u ** 2)
            x = w * sin(u * 1.56) * (1 - 0.13 * max(0, -t))
            z = face(x, max(y, 10) + max(0, 29 - y) * 0.38)[0] + (depth + strand) * cos(1.57 * u) - max(0, 7 - y) * 0.63
            x += (depth + strand) * u ** 1.7
            row.append(vertex(x if j >= 0 else -x, CHIN + y + max(0, -t) * 45, z,
                              tone * (0.9 + 0.14 * strand + 0.06 * sin(j * 5.7 + 0.04 * y))))
        rows.append(row)
    surface("Hair", "Head", rows, part="Beard")
    for s in (-1, 1):
        for j in range(3):
            path = []
            for x, y, w in [(-0.6, 57, 2.6), (7, 57, 4), (15, 55, 4.7), (22, 52, 4.2),
                            (28, 52, 3.8), (33, 50, 3), (39, 47, 0.35)]:
                y -= j * 2.35
                path.append((x * s, CHIN + y, face(x, y)[0] + 3.2 + j, w, w + 0.8))
            sweep("Hair", "Head", path, part="Beard", value=0.93 - 0.14 * j)
        wave([(s * x, y, z, w, d) for x, y, z, w, d in [
            (75, 1671, 45, 7, 5), (73, 1646, 40, 13, 7), (67, 1624, 31, 23, 8),
            (63, 1601, 30, 25, 8), (52, 1581, 46, 28, 12), (35, 1565, 76, 28, 12),
            (13, 1550, 91, 13, 4)]], axis=(s, 0, 0), n=8, part="Beard", value=0.71)


def wave(path, axis, n, value, part="Uniform"):
    # Round off each change of direction and taper the roots into the hairline.
    smooth = [path[0]]
    for a, b in zip(path, path[1:]):
        for t in (0.25, 0.75):
            smooth.append(tuple(mix(x, y, t) for x, y in zip(a, b)))
    sweep("Hair", "Head", smooth + [path[-1]], axis=axis, n=n, value=value, part=part)


def hair():
    # Combed scalp from the receding hairline over the crown. Easing the azimuth
    # towards the part sweeps the fine ridges sideways without separating the locks.
    rows = []
    for i in range(21):
        v = i / 20
        row = []
        for j in range(110):
            phi = tau * j / 110
            a = phi + 0.62 * sin(v * pi) * (0.65 + 0.35 * cos(phi))
            f = cos(a)
            front = max(0, f)
            start = 1.93 - 0.92 * f + 0.18 * cos(4 * a) - 0.09 * sin(3 * a)
            start += 0.023 * sin(17 * a) + 0.012 * sin(28 * a)
            t = mix(start, 0.026, v)
            sweep_phase = 15 * phi + 1.4 * sin(4 * phi - 5 * v) + 0.82 * sin(7 * phi + 2.5 * v)
            ridge = sin(sweep_phase) + 0.48 * cos(37 * phi + 1.66 * sin(6 * v + 3 * phi))
            roll = bell((v - 0.31) / 0.27) * front
            radius = (2.1 * ridge + 8.5 * roll) * (0.56 + 0.44 * sin(pi * v))
            radius -= 14 * front * bell(v / 0.04)
            radius -= 24 * bell((f - 0.18) / 0.22) * bell((t - 1.8) / 0.35)
            # Set the scalp into the temple beneath the swept locks.
            radius -= 11 * bell((f - 0.48) / 0.18) * bell((t - 1.35) / 0.23)
            x = (95 + radius) * sin(a) * sin(t)
            y = 1683 + (121 + radius) * cos(t) + roll * (9 - 5 * sin(a))
            z = 9 + (124 + radius) * f * sin(t)
            shade = 0.77 + 0.095 * ridge + 0.08 * roll + 0.052 * sin(47 * phi + sin(t))
            row.append(vertex(x, y, z, shade))
        rows.append(row)
    surface("Hair", "Head", rows, closed=True, caps=True)

    for s in (-1, 1):
        for j in range(4):
            path = [(s * x, y, z, w, d) for x, y, z, w, d in [
                (46 + j * 5, 1740 - j * 11, 85 - j * 9, 2, 2),
                (67, 1751 - j * 16, 69 - j * 6, 12, 11),
                (83, 1741 - j * 15, 40, 16, 10),
                (86 + 1.8 * j, 1730 - j * 16, 2, 15, 12),
                (82 + 3 * j, 1715 - j * 18, -28, 16, 13),
                (74 + 3 * j, 1670 - j * 17, -48 + j * 8, 15, 12),
                (70 + j * 3, 1626 - j * 11, -55 + j * 10, 16, 13),
                (56 + 8 * j, 1599 - j * 10, -63 + j * 10, 14, 13),
                (33 + 9 * j, 1573 - j * 7, -71 + j * 8, 6, 6),
                (26 + 8 * j, 1565 - j * 6, -62 + j * 9, 1, 1)]]
            wave(path, axis=(s, 0.3, 0.52), n=8, value=1 - 0.09 * j)
        wave([(s * x, y, z, w, d) for x, y, z, w, d in [
            (61, 1742, 60, 6, 6), (76, 1710, 54, 15, 12), (78, 1689, 45, 15, 11),
            (74, 1668, 47, 10, 9), (73, 1652, 44, 8, 7), (73, 1642, 48, 4, 5),
            (72, 1637, 49, 1, 1)]], axis=(s, 0, 0), n=9, value=0.72)
    # A few unruly curls at the high temple and the far side of the part.
    for j in (0, 1, 2):
        wave([
            (-60 + 6 * j, 1702 + 11 * j, 83 + 9 * j, 0.7, 0.65),
            (-60 + 6 * j, 1720 + 8 * j, 96 + 8 * j, 2.3, 2.5),
            (-52 + 6 * j, 1738 + 5 * j, 113 + 4 * j, 3.8, 3),
            (-33 + 7 * j, 1756 + 4 * j, 120, 4.7, 3.3),
            (-3 + j * 7, 1774, 97, 3.1, 3.4),
            (21 + j * 6, 1786, 64, 1.3, 1.5)
        ], axis=(1, 0.15, 0.08), n=7, value=0.94 - 0.06 * j)
    # Optional tied queue.
    for j in range(-3, 4):
        x = j * 8
        sweep("Hair", "Head", [
            (x, 1641, -84, 15, 14), (x, 1601, -101 + abs(j) * 4, 14, 20),
            (x * 0.7, 1560, -110 + abs(j) * 4, 11, 15),
            (x, 1517, -126 + abs(j) * 4, 11, 18), (x + 9, 1471, -144, 13, 18),
            (x + 6, 1438 + j * 3, -157, 10, 14), (x - 7, 1413 + j * 4, -162, 2, 2)
        ], part="Queue", value=0.81 + 0.17 * sin(j * 2))
    loft("Sash", "Head", [(1549, 0, -111, 32, 23), (1564, 0, -107, 31, 24),
                          (1571, 0, -105, 35, 26)], part="Queue")


def hat():
    # Cocked felt brim curls steeply between three drooping corners. Roll the upper
    # edge back into the crown. A double braid follows the same tilted perimeter.
    loft("Felt", "Head", [(1746, 0, 5, 107, 134), (1801, 0, 5, 109, 127),
                          (1834, 0, 4, 98, 115), (1845, 0, 3, 92, 111),
                          (1850, 0, 3, 69, 84)], 32, part="Tricorne")

    def brim(x, y, z, t, i):
        corner = cos(3 * t + 0.39)
        amount = clamp((y - 1730) / 93)
        scale = 1 + (0.09 + 0.17 * amount) * corner
        return (x * scale, y - (9 + amount * 31) * corner + 9 * sin(t),
                z * scale, 0.77 + 0.18 * amount + 0.04 * sin(7 * t))

    loft("Felt", "Head", [(1745, 0, 0, 101, 125), (1735, 0, 0, 128, 144),
                          (1739, 0, 0, 151, 158), (1757, 0, 0, 165, 165),
                          (1802, 0, 0, 168, 169), (1827, 0, 0, 165, 166),
                          (1829, 0, 0, 161, 162), (1822, 0, 0, 157, 158),
                          (1771, 0, 0, 152, 153), (1754, 0, 0, 132, 140),
                          (1752, 0, 0, 103, 123)], 60, brim, "Tricorne")
    for y, h, r in [(1827, 5, 165), (1814, 1.5, 168)]:
        path = []
        for j in range(61):
            t = tau * j / 60
            x, b, z, _ = brim(r * sin(t), y, (r + 1) * cos(t), t, 0)
            path.append((x, b, z, h, h))
        sweep("Gold", "Head", path, axis=(0, 1, 0), n=6, part="Tricorne")

    # Gathered rosette and brass pin.
    rows = []
    for r, depth in [(35, 0), (32, 6), (19, 9), (8, 12)]:
        row = []
        for j in range(40):
            a = tau * j / 40
            k = depth + 3 * cos(10 * a)
            u = r * cos(a)
            row.append(vertex(-134 + 0.67 * u - 0.74 * k, 1813 + r * sin(a),
                              46 + 0.74 * u + 0.67 * k, 0.8 + 0.2 * cos(10 * a)))
        rows.append(row)
    surface("Sash", "Head", rows, closed=True, part="Tricorne")
    stud("Gold", "Head", -146, 1813, 57, 11, 12, 10, "Tricorne")
