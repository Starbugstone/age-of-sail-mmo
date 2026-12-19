"""Coastal mosques and places of pilgrimage. Original silhouettes at port scale."""

from math import cos, sin, tau

from keeps import bluff, ridge, scrub
from kit import (
    arch,
    box,
    cypress,
    dome,
    face,
    finial,
    frieze,
    gable,
    gallery,
    lead,
    marble,
    panel,
    recess,
    rng,
    stone,
    tile,
    turn,
)

jade = 0x296F59
sand = 0xD9A66B
snow = 0xFFEFD7


def algiers():
    """Eleven parallel roof ridges, square minaret and copper finial."""
    box(snow, 0, 0, 0, 24, 16, 7.94)
    for i in range(-5, 6):
        x = i * 2.18
        gable(x, 0, 7.94, 1.96, 15.95, 1.46 if i else 1.94, jade, snow)
        arch(x, 8.05, 1, 0.71, 2.38, sand, stroke=0.23, height=1.09)
        panel(jade, x, 8.09, 5.61, 0.39, 1)
    box(stone, 0, 8.13, 7.64, 24.38, 0.54, 0.35)
    x, y = 7.04, 6.09
    box(snow, x, y, 0, 4.52, 4.52, 20)
    for z in (8, 11.44, 18.42, 19.86):
        box(marble, x, y, z, 4.89, 4.89, 0.34)
    for i in range(3):
        arch(x - 1.3 + i * 1.3, y + 2.31, 15.44, 0.44, 1.37, sand, jade, 0.14)
    frieze(x, y + 2.36, 18.88, 4.56, jade, 7)
    for s in (-1, 1):
        arch(x + s * 0.89, y + 2.31, 12.41, 0.57, 1.1, tile, jade, 0.14)
        for k in range(5):
            box(snow, x - 1.97 + k * 0.98, y + s * 2.04, 20.18, 0.55, 0.49, 0.82)
        for z in (10, 14, 16):
            box(jade, x + s * 2.28, y, z, 0.11, 0.44, 0.66)
    box(snow, x, y, 20.18, 2.35, 2.35, 3.43)
    arch(x, y + 1.24, 21, 0.44, 1.13, sand)
    dome(jade, x, y, 23.61, 1.18, 1.1)
    finial(x, y, 24.66)


def yussef():
    """Wooden balcony over an octagonal shaft, tiled canopy of the turbe."""
    box(0xE4B685, -1, -3, 0, 21, 10, 9.5)
    box(stone, -1, -3, 9.5, 21.6, 10.43, 0.57)
    for i in range(7):
        arch(-10 + 3 * i, 2.06, 1.36, 1.16, 4.66, snow, 0x563928, 0.28, 1.56)
    frieze(-1, 2.16, 8.28, 20.46, jade, 20)
    for x in (-10, 7.99):
        for i in range(4):
            turn(marble, x, i * 1.98 + 2, 0.16, 0.28, 4.98, n=8)
        box(sand, x, 5, 5.02, 2.86, 7, 1.14)
        box(jade, x, 5, 6.16, 3.06, 7.3, 0.33)
    x, y = 7, 0
    box(stone, x, y, 0, 5.73, 5.73, 10.94)
    turn(marble, x, y, 10.87, 2.83, 1.12, 2.01, 8)
    turn(snow, x, y, 11.97, 1.88, 8.29, n=8)
    for i in range(8):
        a = tau * (i + 0.5) / 8
        box(sand, x + 1.74 * cos(a), y + 1.74 * sin(a), 12.4, 0.15, 0.38, 6.83, a)
    turn(sand, x, y, 20, 1.91, 0.76, 2.97, 8)
    turn(marble, x, y, 20.76, 3, 0.43, n=8)
    turn(stone, x, y, 21.19, 1.39, 4.36, n=8)
    gallery(x, y, 21.19, 2.68, 8, 2.87, 0x77412E)
    for i in range(8):
        a = tau * (i + 0.5) / 8
        box(jade, x + 2.47 * cos(a), y + 2.47 * sin(a), 21.28, 0.17, 2.1, 0.79, a)
    turn(0x714734, x, y, 24.11, 3.47, 0.34, n=8)
    turn(jade, x, y, 24.43, 3.56, 1.21, 1.43, 8)
    turn(jade, x, y, 25.64, 1.61, 2.01, 0.07, 8)
    finial(x, y, 27.56, 0.84)
    box(snow, -4, 5, 0, 8.72, 8.72, 8.6)
    for j in range(3):
        arch(-6.64 + j * 2.64, 9.43, 1.3, 1.05, 4, 0x8C6237, 0x443626, 0.23, 1.65)
    frieze(-4, 9.47, 7.35, 8.43, jade, 10)
    box(sand, -4, 5, 8.6, 9.68, 9.68, 0.54)
    for j in range(9):
        r = 4.96 - j * 0.5
        a, b = 9.1 + j * 0.68, 9.86 + j * 0.68
        for s in (-1, 1):
            face(
                0x398565,
                (-4 - r, 5 + s * r, a),
                (-4 + r, 5 + s * r, a),
                (-4 + r + 0.1 - 0.5, 5 + s * (r - 0.5), b),
                (-4 - r - 0.1 + 0.5, 5 + s * (r - 0.5), b),
            )
            face(
                jade,
                (-4 + s * r, 5 - r, a),
                (-4 + s * r, 5 + r, a),
                (-4 + s * (r - 0.5), 5 + r - 0.4, b),
                (-4 + s * (r - 0.5), 5 - r + 0.4, b),
            )
    box(jade, -4, 5, 15.21, 1.18, 1.18, 0.36)
    finial(-4, 5, 15.55, 0.65)


def sfax():
    """Cut stone. Two square stages, lantern and the recessed east elevation."""
    ochre = 0xD4A15F
    box(ochre, 0, -1, 0, 23, 12, 8.54)
    box(stone, 0, -1, 8.54, 23.43, 12.41, 0.51)
    for j in range(7):
        x = (j - 3) * 3.24
        for i in range(3):
            arch(
                x,
                5.06 + 0.04 * i,
                0.22,
                1.37 - 0.24 * i,
                4.02,
                stone if i != 1 else 0xBB8650,
                recess if i == 2 else None,
                0.24,
                1.78 - 0.24 * i,
            )
        panel(0x91663E, x, 5.18, 2.1, 0.15, 2.77)
    for i in range(6):
        arch(i * 3.24 - 8.1, 5.1, 4.9, 0.26, 1.14, stone, 0x945F36, 0.09)
    frieze(0, 5.13, 7.32, 22.74, 0x865532, 25)
    for u in (-8.19, 4.5):
        turn(ochre, u, -1, 8.95, 3, 0.81, n=8)
        dome(stone, u, -1, 9.76, 2.83, 2.4)
    for z, w, h in ((0, 6.93, 11.8), (11.8, 4.7, 5.7), (17.5, 2.92, 2.9)):
        x = 0
        box(ochre, x, 3, z, w, w, h)
        for s in (-1, 1):
            box(stone, x + s * (w / 2 - 0.16), 3, z, 0.43, w + 0.41, h)
        box(stone, x, 3, z + h - 0.66, w + 0.66, w + 0.66, 0.41)
        for j in (-1, 0, 1):
            arch(
                x + j * w * 0.267,
                3 + w / 2 + 0.07,
                z + h - 2.85,
                w * 0.093,
                1.16,
                stone,
                0x865238,
                0.13,
                min(0.82, w * 0.18),
            )
        frieze(x, 3 + w / 2 + 0.08, z + h - 1.32, w, 0xA5713E, round(w * 1.78))
        for i in range(round(w)):
            box(stone, x + i - (round(w) - 1) / 2, 3 + w / 2 - 0.14, z + h - 0.27, 0.59, 0.56, 0.63)
    dome(marble, 0, 3, 20.4, 1.49, 1.24)
    finial(0, 3, 21.59, 0.67)


def omari():
    """Basilican nave, stepped stone apses and one Mamluk minaret."""
    honey = 0xE7B777
    box(honey, -2, -1, 0, 16.3, 13, 8.76)
    box(honey, -2, -1, 8.76, 8.9, 13, 5.05)
    gable(-2, -1, 13.81, 8.9, 13, 2.19, 0xA9774C, honey)
    for i in (-1, 0, 1):
        x, r, h = -2 + 5.33 * i, 2.66 if i else 3.79, 7.8 if i else 10.83
        turn(honey, x, 4.8, 0, r, h, n=12)
        turn(marble, x, 4.8, h - 0.41, r + 0.25, 0.47, n=12)
        dome(0xBB8354, x, 4.8, h, r, 0.62 * r, n=12)
        for j in range(6):
            a = tau * (j + 0.5) / 12
            box(stone, x + r * 0.97 * cos(a), 4.8 + r * 0.97 * sin(a), 0, 0.41, 0.42, h - 0.52, a)
            box(recess, x + r * 0.97 * cos(a), 4.8 + r * 0.97 * sin(a), h - 3.1, 0.46, 0.54, 1.96, a)
    for u in (-3.81, -2, -0.19):
        arch(u, 5.61, 11.74, 0.51, 1.26, stone, height=0.9)
    x, y = 8, 3
    box(honey, x, y, 0, 5.45, 5.45, 10.83)
    for i in range(8):
        box(marble if i % 2 else 0x77493E, x, y, 6.38 + 0.5 * i, 5.54, 5.54, 0.48)
    turn(stone, x, y, 10.82, 3.27, 1.09, 2.28, 8)
    turn(honey, x, y, 11.91, 2.19, 6.33, n=8)
    for s in (-1, 1):
        arch(x + 0.89 * s, y + 2.09, 13.14, 0.42, 2.69, marble)
    for i in range(4):
        turn(stone, x, y, 18.16 + i * 0.35, 2.22 + i * 0.27, 0.37, n=8)
    turn(0x704734, x, y, 19.53, 1.49, 3.16, n=8)
    gallery(x, y, 19.53, 2.57, 8, 2.7)
    dome(lead, x, y, 22.62, 1.6, 2.09)
    finial(x, y, 24.67, 0.67)
    cypress(-11.63, 0.67, 0, 12.81)


def carmel():
    """An enlarged shaded cave high on a bedded limestone headland."""
    cliff = 0xD7B787
    bluff(
        [
            (-16, 0),
            (-14, 4),
            (-12, 10),
            (-11, 11.3),
            (-10, 11.6),
            (-8, 13.2),
            (-5, 14.4),
            (-2, 14.9),
            (1, 16.3),
            (3, 16.4),
            (4, 18.8),
            (6, 19.21),
            (7, 18.9),
            (8, 18.3),
            (10, 16.42),
            (12, 15.72),
            (13, 14.67),
            (15, 6),
            (17, 0),
        ],
        5,
        15,
        cliff,
    )
    ridge(2, 1.8, 0, 31, 16, 8.33, cliff)
    ridge(-7, 1.5, 4, 13.76, 10.21, 6.42, 0xBA925F)
    ridge(9, 4, 4, 12.6, 10.12, 8.4, 0xBA925F)
    # The grotto opens above an exposed ledge, beside the pilgrim stair.
    rim = [
        (-6.3, 8.96),
        (-6.11, 11.36),
        (-5.23, 11.46),
        (-4.86, 12.48),
        (-3, 12.73),
        (-1.71, 12.31),
        (-0.69, 12.64),
        (0.71, 12.53),
        (1.54, 11.67),
        (1.95, 9),
    ]
    for j in range(len(rim) - 1):

        def edge(i, t):
            x, z = rim[i]
            return x * (1 + t * 0.19), 7.92 + t * 0.4, z + (z - 9) * t * 0.16

        face(0x35291D, edge(j, 0), edge(j + 1, 0), (-1.9, 7.88, 8.9))
        face(0x6E5137, edge(j, 0), edge(j, 1), edge(j + 1, 1), edge(j + 1, 0))
        face(0xA17950, edge(j, 1), edge(j, 2), edge(j + 1, 2), edge(j + 1, 1))
        x, z = rim[j]
        xx, zz = rim[j + 1]
        face(cliff, edge(j, 2), (x * 1.58, 1, z * 1.17), (xx * 1.58, 1, zz * 1.17), edge(j + 1, 2))
    box(0xBD8B61, -2, 7.15, 7.89, 14.21, 5.72, 1.15)
    for i in range(20):
        box(stone, 11.6 - i * 0.43, 8.76, 0, 0.44, 2.53, 0.45 * (i + 1))
        if i % 4 == 0:
            box(0xA7764C, 11.6 - i * 0.43, 10.13, 0, 0.53, 0.42, 0.45 * (i + 1) + 0.72)
    # A small whitewashed chapel and the shaded shelter by the path.
    box(marble, 5, 4.15, 11.12, 4.67, 4.6, 3.8)
    gable(5, 4.15, 14.92, 4.68, 4.6, 1.22, 0x986748, marble)
    arch(5, 6.51, 12, 0.48, 1.38, stone)
    box(0xD5C49C, 5, 6.45, 12.04, 5.36, 1.06, 0.42)
    box(0xBA9562, 5, 7.35, 8.85, 4.56, 2, 2.97)
    for x in (-7.81, -6.53):
        turn(marble, x, 9.42, 9, 0.17, 2.21, n=8)
    box(0x8E613B, -7.16, 9.38, 11.18, 2.78, 1.18, 0.27)
    for x, y, z, r in [
        (8, 2, 17.92, 1.29),
        (5.1, 2, 18.67, 1),
        (-9.4, 0.74, 11.59, 1.87),
        (-10.43, 3.25, 10, 1.06),
        (-7, 3.63, 10.4, 0.88),
        (-3, 4, 14, 0.91),
        (9, 5.24, 11.91, 2),
        (6.81, 6.79, 11.38, 0.93),
        (-10, 5.59, 9, 0.71),
        (-11, 7.06, 7.93, 1.18),
        (2, 5, 13.67, 0.88),
        (-7.61, 8.83, 8.56, 0.52),
    ]:
        scrub(x, y, z, r)


def palm(x, y, z, h):
    turn(0x91613B, x, y, z, 0.33, h, 0.23, 8)
    for i in range(13):
        a = tau * i / 13
        length = h * (0.42 + 0.04 * (i % 3))

        def leaf(j, edge=0, a=a, i=i, length=length):
            t = j / 4
            w = edge * length * 0.18 * sin(t * tau / 2)
            return (
                x + t * length * cos(a) + w * sin(a),
                y + t * length * sin(a) - w * cos(a),
                z + h + length * (t * (1 + 0.16 * (i % 4)) - 1.39 * t * t) - abs(w) * 0.55,
            )

        for j in range(4):
            for side in (-1, 1):
                if j == 0:
                    face(jade, leaf(j), leaf(j + 1, side), leaf(j + 1))
                elif j == 3:
                    face(jade, leaf(j), leaf(j, side), leaf(j + 1))
                else:
                    face(0x527039, leaf(j), leaf(j, side), leaf(j + 1, side), leaf(j + 1))


def sidi_ghazi():
    """Imagined garden of tombs for the saint from whom the port takes its name."""
    for x, y, r, h in ((0, 0, 6.6, 10.85), (-8, 2, 2.47, 5.3), (8, 4, 2.49, 5.64), (-4, 7, 1.64, 4)):
        box(stone, x, y, 0, 2 * r, 2 * r, h - 2)
        box(marble, x, y, h - 2, 2 * r + 0.4, 2 * r + 0.4, 0.51)
        turn(snow, x, y, h - 1.51, r * 0.97, 1.51, n=8)
        dome(snow, x, y, h, r * 0.91, r * 1.01)
        finial(x, y, h + r, min(1, r * 0.14))
        if r > 5:
            for i in range(-2, 3):
                arch(x + 2.48 * i, y + r + 0.05, 0.53, 1, 3.94, marble, 0x6A483D, 0.22, 1.54)
                panel(jade, x + 2.48 * i, y + r + 0.07, 3, 0.21, 1.3)
            frieze(x, y + r + 0.09, 6.47, 12.92, jade, 12)
            for i in range(8):
                a = tau * (i + 0.5) / 8
                box(jade, r * 0.90 * cos(a), r * 0.90 * sin(a), h - 1.17, 0.18, 1.04, 0.96, a)
    for x, y, h in ((-11.58, -1, 12.43), (-8.86, -2, 15.12), (11.03, -1, 13.49), (13.02, 6.24, 8.33)):
        palm(x, y, 0, h)


def sanctuaries(finish):
    for name, builder in (
        ("djamaa-el-kebir", algiers),
        ("yussef-dey", yussef),
        ("sfax", sfax),
        ("omari", omari),
        ("carmel", carmel),
        ("sidi-ghazi", sidi_ghazi),
    ):
        rng.seed(name)
        builder()
        finish(name, wash=True)
