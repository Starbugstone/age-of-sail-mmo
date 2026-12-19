"""Island skylines, including the Gothic ribs of La Seu and Palermo's cloisters."""

from math import cos, sin, tau

from kit import (
    arch,
    box,
    cypress,
    dome,
    face,
    gable,
    marble,
    panel,
    recess,
    rng,
    stone,
    turn,
)


def rose(x, y, z, radius):
    """Two bands of tracery with blue, amber and ruby glass sectors."""
    for i in range(24):

        def spoke(j, r, offset=0):
            return x + radius * r * cos(tau * j / 24), y + offset, z + radius * r * sin(tau * j / 24)

        for low, high, colour in (
            (0, 0.45, 0x49888E),
            (0.45, 0.94, [0x315284, 0x963C37, 0xE4B060][i % 3]),
            (0.94, 1.08, marble),
        ):
            if low:
                face(colour, spoke(i, low), spoke(i + 1, low), spoke(i + 1, high), spoke(i, high))
            else:
                face(colour, (x, y, z), spoke(i + 1, high), spoke(i, high))
        face(
            stone,
            spoke(i, 0.45, 0.037),
            spoke(i + 1, 0.45, 0.037),
            spoke(i + 1, 0.49, 0.037),
            spoke(i, 0.49, 0.037),
        )
        face(
            marble,
            spoke(i, 0.15, 0.058),
            spoke(i + 0.13, 0.15, 0.058),
            spoke(i + 0.13, 0.94, 0.058),
            spoke(i, 0.94, 0.058),
        )


def palma():
    """Sandstone pinnacles and paired open flying buttresses."""
    sun = 0xE9B375
    box(sun, 0, 0, 0, 11, 22, 18)
    gable(0, 0, 18, 11, 22, 1.83, 0xAA623A, sun)
    for s in (-1, 1):
        box(sun, 8 * s, 0, 0, 5, 21, 10.64)
        box(stone, 8 * s, 0, 10.64, 5.5, 21.46, 0.54)
        box(marble, 5.3 * s, 0, 17.4, 0.75, 22.64, 0.52)
        for i in range(7):
            y = (i - 3) * 3.49
            box(sun, 11.05 * s, y, 0, 1.51, 1.1, 13.07)
            box(stone, 11.05 * s, y, 13.07, 1.78, 1.4, 0.33)
            for x, h in ((5.42, 19.5), (11.05, 13.38)):
                box(stone, s * x, y, h - 2, 0.98, 1.17, 2.4)
                turn(sun, s * x, y, h + 0.4, 0.74, 2.17, 0.08, 4)
                turn(marble, s * x, y, h + 2.55, 0.18, 0.51, 0.11, 6)
            # Bands follow an arch under the sloping upper edge.
            for j in range(7):

                def rib(k, t, s=s, y=y):
                    u = k / 7
                    return (s * (5.34 + 5.73 * u), y + 0.34 * t, 16.86 - 4.02 * u)

                def soffit(k, t):
                    xx, yy, zz = rib(k, t)
                    return xx, yy, zz - 1.83 + 0.94 * sin(k * tau / 14)

                for t in (-1, 1):
                    face(sun, rib(j, t), rib(j + 1, t), soffit(j + 1, t), soffit(j, t))
                face(marble, rib(j, -1), rib(j + 1, -1), rib(j + 1, 1), rib(j, 1))
                face(0x9B6A4E, soffit(j, -1), soffit(j, 1), soffit(j + 1, 1), soffit(j + 1, -1))
            if i < 6:
                box(0x443938, s * 5.53, y + 1.75, 11.26, 0.24, 1.38, 4.52)
        for x in (4.72, 10.34):
            box(stone, x * s, 10.86, 0, 1.08, 1.1, 18 if x < 5 else 11)
        arch(7.43 * s, 10.58, 4.6, 1.03, 3.54, shadow=0x304760, height=1.46)
        panel(stone, 7.43 * s, 10.69, 4.6, 0.18, 4.54)
        for j in range(4):
            box(stone, s * (4.68 + j * 0.27), 11.42, 0.12, 1.08, 0.38, 16 - j * 1.1)
    arch(0, 11.08, 0, 2.42, 5.41, stroke=0.6, height=2.57)
    rose(0, 11.22, 12.86, 3.61)
    for i in range(-4, 5):
        box(stone, i, 11.02, 17.23, 0.31, 0.3, 1.67 - 0.18 * abs(i))
    box(marble, 0, 11.36, 8.35, 10.25, 0.78, 0.39)
    box(marble, 0, 10, 19.43, 0.28, 0.35, 1.99)
    box(marble, 0, 10, 20.44, 1.41, 0.4, 0.28)


def elephant():
    """Carved elephant and trunk on the corbel above a gate in Castello."""
    chalk = 0xFFEFD2
    box(chalk, 0, 0, 0, 9.3, 9.3, 23.5)
    for z in (4.5, 9.8, 14.4, 19.2, 22.9):
        box(stone, 0, 0, z, 9.48, 9.51, 0.35)
    for s in (-1, 1):
        box(0xC9A478, s * 8.46, 0, 0, 7.9, 5, 7.1)
        for i in range(6):
            box(stone, s * (5.41 + i * 1.26), 2.16, 7.1, 0.64, 0.59, 0.79)
        for z in (7.2, 11, 16.3, 20.2):
            box(recess, 4.68 * s, -1, z, 0.17, 0.48, 1.45)
            panel(recess, 2.22 * s, 4.72, z, 0.27, 1.43)
    arch(0.31, 4.78, 0, 1.94, 3.92, 0xB4825D, stroke=0.48)
    for i in range(9):
        panel(0x7D5235, -1.23 + i * 0.39, 4.88, 2.06, 0.14, 3.03)
    for j in (2.31, 4.31):
        panel(0x845D48, 0.31, 4.92, j, 3.91, 0.15)
    for i in range(6):
        for s in (-1, 1):
            box(chalk, i * 1.65 - 4.13, s * 4.29, 23.5, 0.9, 0.71, 1.43)
            if i % 2 == 0:
                box(0x9F4F2E, s * 4.73, i - 2, 12.2, 0.23, 0.55, 0.72)
    # A stone carving given an extra course of scale at miniature distance.
    xx, yy = -2.21, 5.27
    box(0x996C49, xx, yy, 11.76, 3.43, 1.2, 0.46)
    for dx in (-0.99, 0.53):
        box(stone, xx + dx, yy, 12.17, 0.44, 0.74, 0.98)
    box(stone, xx, yy, 13, 2.67, 1.04, 1.12)
    box(0xE5CC98, xx + 1.11, yy, 13.18, 1.15, 1.14, 1.21)
    box(stone, xx + 1.52, yy, 12.5, 0.28, 0.54, 0.97)
    box(marble, xx + 1.83, yy, 12.44, 0.78, 0.52, 0.33)
    panel(recess, xx + 1.34, yy + 0.58, 13.95, 0.151, 0.151)
    for z in (4.8, 10, 14.7, 19):
        # Timber floors on the town side.
        box(0x704526, 0, -5.24, z, 9.06, 1.56, 0.38)
        for i in range(5):
            box(0x875439, i * 2.08 - 4.16, -5.81, z, 0.21, 0.21, 4.24)


def eremiti():
    """Four prayer hall domes and a fifth on the tower above the cloister."""
    sand, clay = 0xD79C62, 0xBC412B
    for i, (x, y, r, h) in enumerate(
        [
            (-2, -4.2, 4.1, 11.4),
            (-2, 4, 4.1, 10.3),
            (5.15, -4.7, 2.83, 9),
            (5.15, 1.28, 2.83, 9.9),
            (5.15, 7.27, 2.81, 15.3),
        ]
    ):
        box(sand, x, y, 0, 2 * r + 0.21, 2 * r + 0.22, h)
        box(stone, x, y, h - 0.51, 2 * r + 0.44, 2 * r + 0.51, 0.45)
        turn(0xC98954, x, y, h, r + 0.12, 0.55, n=10)
        dome(clay, x, y, h + 0.55, r, r * 0.94)
        for s in (-1, 1):
            box(recess, x + s * (r + 0.09), y, h - 3, 0.21, 1.25, 1.73)
        if i not in (0, 2, 3):
            for dx in (-1, 1):
                arch(x + dx * r * 0.38, y + r + 0.16, h - 4.1, r * 0.199, 1.86, stone, height=1.23)
            arch(x, y + r + 0.17, 0, 1.24, 2.79, stroke=0.39)
        if i == 4:
            for z in (6.6, 10.13):
                box(stone, x, y, z, 6.12, 6.09, 0.32)
                arch(x, y + r + 0.16, z + 0.58, 0.83, 1.15)
    box(0xBB8744, -8.4, 7, 0, 8.57, 2, 5.1)
    for i in range(4):
        arch(-11.46 + i * 2.04, 8.1, 0.31, 0.84, 3.06, marble, stroke=0.17)
    box(stone, -8.4, 7, 5.1, 9, 2.35, 0.4)
    for x, y, h in ((-8, -1, 12), (-11, 3, 9), (10.61, 3, 11.2), (11, -1, 8.2)):
        cypress(x, y, 0, h, 0.112)


def islands(finish):
    for name, builder in (("la-seu", palma), ("elefante", elephant), ("eremiti", eremiti)):
        rng.seed(name)
        builder()
        finish(name, wash=True)
