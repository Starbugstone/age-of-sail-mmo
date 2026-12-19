"""Modelled ramparts, rock and coastal forts, in miniature town metres."""

from math import cos, sin, tau

from kit import (
    arch,
    box,
    cypress,
    dome,
    face,
    frieze,
    gable,
    marble,
    panel,
    recess,
    rng,
    standard,
    stone,
    tint,
    turn,
)


def battlement(x, y, z, w, d, h, col, crown=marble):
    box(col, x, y, z, w, d, h)
    box(tint(col, 0.72), x, y, z + h - 0.92, w + 0.18, d + 0.18, 0.42)
    box(crown, x, y, z + h - 0.49, w + 0.42, d + 0.42, 0.37)
    for s in (-1, 1):
        for i in range(round(w / 1.49)):
            u = x + w * ((i + 0.5) / round(w / 1.49) - 0.5)
            box(col, u, y + s * (d / 2 - 0.22), z + h - 0.12, 0.8, 0.53, 1.05)
            if i % 2 == 0:
                box(recess, u, y + s * d / 2, z + h - 3, 0.29, 0.12, 1.28)
        for i in range(round(d / 1.51)):
            u = y + d * ((i + 0.5) / round(d / 1.51) - 0.5)
            box(col, x + s * (w / 2 - 0.2), u, z + h - 0.12, 0.52, 0.73, 1.06)


def rounded(x, y, z, r, h, col):
    turn(tint(col, 0.83), x, y, z, r * 1.25, 2, r)
    turn(col, x, y, z + 2, r, h - 3)
    turn(marble, x, y, z + h - 1, r, 1, r + 0.42)
    turn(col, x, y, z + h, r + 0.42, 0.73)
    for i in range(14):
        a = tau * i / 14
        box(col, x + (r + 0.16) * cos(a), y + (r + 0.16) * sin(a), z + h + 0.68, 0.48, 0.73, 0.81, a)
        if i % 2 == 0:
            box(recess, x + r * cos(a), y + r * sin(a), z + h - 3.5, 0.14, 0.42, 1.32, a)


def bluff(profile, y, depth, col):
    """Broken shelves over a tilted sawtooth crest, descending into the hill."""
    previous = []
    for level, reach, value in (
        (0, 0, 0.66),
        (0.39, 0.03, 0.91),
        (0.5, 0.12, 0.7),
        (0.56, 0.07, 0.87),
        (0.81, 0.17, 0.98),
        (0.88, 0.14, 0.8),
        (1, 0.27, 1.12),
    ):
        row = []
        for i, (x, h) in enumerate(profile):
            height = level * h
            z = height if level in (0, 1) else height + rng.uniform(-0.026, 0.026) * h
            v = y + depth * (0.13 * sin(x * 1.25) + 0.086 * cos(x * 0.59) - reach)
            row.append((x, v, z))
            if not previous or not i:
                continue
            shade = tint(col, value * rng.uniform(0.81, 1.14))
            face(shade, row[i], previous[i], previous[i - 1])
            face(tint(shade, 1.08), row[i - 1], row[i], previous[i - 1])
        previous = row
    for i in range(1, len(profile)):
        x, _ = profile[i - 1]
        u, _ = profile[i]
        face(col, previous[i - 1], (x, y - depth, 0), (u, y - depth, 0), previous[i])


def scrub(x, y, z, r):
    """Low, wind-cut crowns following the rock seams."""
    for dx, dy, dz, b in [(-0.6, 0.24, 0.21, 0.69), (0.46, -0.25, 0.04, 0.79), (0, 0, 0.7, 0.67)]:
        u, v, w = x + r * dx, y + r * dy, z + r * dz
        leaf = rng.choice([0x58683B, 0x69763D, 0x656A3B, 0x566144])
        turn(tint(leaf, 0.73), u, v, w - r * 0.41, 0.24 * r, r * 0.45, r * b, n=7)
        turn(leaf, u, v, w + 0.04 * r, r * b, r * 0.47, r * 0.34, n=7)


def ridge(x, y, z, w, d, h, col):
    """Erosion along the face of a headland with distinct bedding planes."""
    n = 22
    angle = [tau * i / n for i in range(n)]
    crags = [rng.uniform(0.91, 1.12) for _ in angle]
    ledge = [rng.uniform(-0.07, 0.08) * h for _ in angle]
    rim = []
    for j, (reach, level, light) in enumerate(
        [(1, 0, 1), (0.89, 0.39, 0.8), (0.94, 0.44, 1), (0.82, 0.83, 0.94), (0.8, 1, 1.16)]
    ):
        row = []
        for i, a in enumerate(angle):
            r = reach * crags[i]
            row.append(
                (
                    x + w * r * cos(a) / 2,
                    y + d * r * sin(a) / 2,
                    z + h * level + (ledge[i] if j in (1, 2, 3) else 0),
                )
            )
        if rim:
            for i in range(n):
                shade = tint(col, light * rng.uniform(0.85, 1.14))
                face(shade, rim[i - 1], rim[i], row[i])
                face(tint(shade, 1.06), row[i], row[i - 1], rim[i - 1])
        rim = row
    for i in range(n):
        face(col, rim[i - 1], rim[i], (x, y, z + h))


def kolossi():
    """Square Hospitaller keep, projecting hoarding and the sugar works below."""
    cream = 0xE9C389
    battlement(3, 0, 0, 11, 11, 18, cream)
    for z in (4.6, 10.6):
        box(stone, 3, 0, z, 11.21, 11.27, 0.22)
    for x in (-0.6, 5.9):
        for z in (7.2, 12.7):
            arch(x, 5.56, z, 0.51, 1.31, marble, stroke=0.22)
        box(marble, x, 5.73, 12.39, 1.72, 0.71, 0.22)
    for s in (-1, 1):
        for z in (2.1, 7.8, 13.2):
            for j in (-1, 1):
                box(recess, 3 + s * 5.5, 2.4 * j, z, 0.22, 0.46, 1.59)
    for i in range(4):
        box(stone, 1.6 + i * 0.96, 5.84, 15.46, 0.46, 1.16, 1.47)
    box(marble, 3, 6.12, 16.9, 4.36, 1.56, 1.82)
    for i in range(3):
        box(cream, 1.19 + i * 1.78, 6.56, 18.6, 0.64, 0.59, 0.9)
    panel(0x922F24, 3, 6.94, 17.09, 1.22, 1.35)
    panel(marble, 3, 6.99, 17.28, 0.21, 0.97)
    panel(marble, 3, 7, 17.67, 0.88, 0.21)
    arch(2.94, 5.58, 4.98, 1.04, 2.26)
    for i in range(16):
        box(cream, -7.2 + i * 0.64, 6.74, 0, 0.68, 2.14, (i + 1) * 0.31)
    # Profiled vault of the mill house.
    box(stone, -7, -1, 0, 7, 11, 4.2)
    for i in range(12):

        def roof(j, v):
            return (-7 + 3.68 * cos(j * tau / 24), v, 4.2 + 3.44 * sin(j * tau / 24))

        face(cream, roof(i, -6.5), roof(i + 1, -6.5), roof(i + 1, 4.5), roof(i, 4.5))
        face(stone, (-7, 4.5, 4.2), roof(i + 1, 4.5), roof(i, 4.5))
    arch(-7, 4.57, 0, 1.14, 2.56)
    cypress(-11.67, -2, 0, 10.5)
    standard(7, -3.6, 18, 0xB63829)


def santa_cruz():
    """Three escarpments carry the pale irregular parapets on Aïdour."""
    for x, y, z, w, d, h in [(-8, -1, 0, 16, 16, 7), (0, 0, 0, 25, 20, 11), (7, 0, 0, 15, 17, 14.4)]:
        ridge(x, y, z, w, d, h, 0xA47754)
    lime = 0xE2C697
    for x, y, z, r, h in [(-9, 0, 6, 3.54, 5.2), (1, 0, 10, 5.1, 6.5), (7, 0.5, 13, 4.41, 6.9)]:
        turn(lime, x, y, z, r * 1.16, h - 0.45, r, 6)
        turn(marble, x, y, z + h - 0.45, r + 0.09, 0.48, n=6)
        for s in (-1, 1):
            box(recess, x + 0.96 * s, y + r * 0.88, z + h - 1.6, 0.75, 0.19, 0.53)
    box(lime, -4, 0, 4, 7, 6, 9)
    box(marble, -4, 0, 13, 7.31, 6.21, 0.38)
    for u, z in [(-10, 11.2), (6.1, 19.9), (9.3, 19.9)]:
        turn(stone, u, 2.59, z, 0.88, 1.8, n=8)
        turn(marble, u, 2.59, z + 1.8, 0.99, 0.31, n=8)
        dome(0xBB8B67, u, 2.59, z + 2.1, 0.88, 0.72, n=8, bands=3)
        panel(recess, u, 3.49, z + 0.64, 0.27, 0.68)
    standard(7.7, 0, 19.89, 0xA23C24, 1.28)


def saraya():
    """Red curtain running to an angled drum with an arcaded upper residence."""
    russet, amber = 0xBE5838, 0xD88755
    battlement(-1, 0, 0, 22, 12, 9.3, russet, amber)
    turn(russet, -10, 5, 0, 5.03, 9.1, 4.06, n=8)
    turn(amber, -10, 5, 9.1, 4.35, 0.49, n=8)
    turn(russet, -10, 5, 9.59, 4.19, 1.38, n=8)
    for i in range(8):
        a = (i + 0.5) * tau / 8
        box(recess, -10 + 4.11 * cos(a), 5 + 4.11 * sin(a), 5.4, 0.51, 1.18, 0.81, a)
    battlement(7, 4.3, 0, 8.3, 8.2, 15, amber, stone)
    box(0xE4B77D, -1, -1.62, 9.29, 10.54, 6.8, 4.12)
    box(stone, -1, -1.62, 13.41, 10.96, 7.14, 0.36)
    for i in range(5):
        arch(-5 + 2 * i, 1.85, 9.67, 0.72, 2.06, stone)
    arch(7, 8.46, 0, 1.67, 4.33, stone, stroke=0.55)
    for j in [5, 7, 9]:
        arch(j, 8.46, 9.2, 0.53, 1.28, stone)
    for z in (2, 7.3):
        box(stone, 7, 8.41, z, 8.49, 0.38, 0.27)
    for i in range(4):
        arch(-4.83 + 2 * i, 6.05, 2, 0.52, 1.68, amber)
    turn(marble, -5, -3, 13.76, 1.44, 0.38, n=8)
    dome(0x9D5736, -5, -3, 14.14, 1.42, 1.18)
    standard(8, 3, 14.99, 0x457764)


def kasbah():
    """A low limewashed enclosure around the Portuguese-era upper fort."""
    snow = 0xFFE6BF
    battlement(-1, 0, 0, 23, 9, 7.3, snow)
    battlement(-6, -1, 6, 9, 8, 7.3, 0xEBD2AD)
    battlement(7, -1, 6, 6, 6.4, 10, snow)
    for x in (-11, 10):
        rounded(x, 4, 0, 2.82, 10, snow)
    for i in range(4):
        arch(-8.97 + i * 1.95, 3.07, 8.65, 0.53, 1.02, 0xC0A37A)
    box(stone, -5, -1, 13.19, 6, 5, 0.56)
    gable(-5, -1, 13.74, 6, 5, 1.78, 0x526D61, snow)
    frieze(-1, 4.63, 5.5, 17, 0x366285, 17)
    arch(0, 4.68, 0, 1.69, 3.03, 0xC08D54, stroke=0.5)
    for j in (-1, 1):
        panel(0x30526B, j * 2.7, 4.69, 0.2, 0.39, 4.38)
        arch(7 + j, 2.26, 11, 0.43, 1.32, stone)
    standard(7, -1, 16, marble, 1.24)


def kadifekale():
    """A winding towered curtain climbing the crest of Pagos."""
    ash = 0xA88365
    ridge(-4, 0, 0, 25, 16, 9, 0x8C745E)
    ridge(8, 0, 0, 16, 15, 5, 0x998365)
    for i in range(8):
        x, z = -11.9 + i * 3.4, [12, 14, 15.6, 15, 13, 11.5, 10, 9][i]
        y = 1.76 + 1.68 * sin(i * 0.88)
        box(ash, x, y, z - 8.6, 3.5, 2.31, 8.6)
        box(stone, x, y, z - 0.5, 3.52, 2.57, 0.35)
        for j in range(4):
            box(ash, x - 1.33 + j * 0.84, y + 0.73, z - 0.15, 0.57, 0.67, rng.uniform(0.4, 1.2))
    for x, y, h in [(-9.8, 1.6, 10.3), (-3.4, 3.55, 14.6), (6.8, 1.9, 8.6)]:
        # Tower embedded into the slope.
        turn(ash, x, y, 5, 2.61, h - 0.31, 2.36, 10)
        turn(stone, x, y, 5 + h - 0.31, 2.48, 0.41, n=10)
        for j in range(10):
            a = tau * j / 10
            box(ash, x + 2.2 * cos(a), y + 2.2 * sin(a), 5 + h, 0.41, 0.81, 0.82, a)
            box(recess, x + 2.39 * cos(a), y + 2.39 * sin(a), h + 2.17, 0.23, 0.32, 1, a)
    for x, h in [(-12, 6.5), (-8, 8.6), (6, 9.4), (12, 6.4)]:
        cypress(x, 5, 2, h)


def strongholds(finish):
    for name, builder in (
        ("kolossi", kolossi),
        ("santa-cruz", santa_cruz),
        ("saraya", saraya),
        ("tangier-kasbah", kasbah),
        ("kadifekale", kadifekale),
    ):
        rng.seed(name)
        builder()
        finish(name, wash=True)
