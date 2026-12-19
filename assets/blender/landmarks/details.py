"""Small-scale sculptural additions to the first set of named ports."""

from math import cos, sin, tau

from islands import rose
from keeps import bluff, ridge, scrub
from kit import (
    arch,
    box,
    cypress,
    dome,
    face,
    finial,
    frieze,
    gold,
    lead,
    marble,
    panel,
    recess,
    standard,
    stone,
    tile,
    turn,
    verts,
)


def lion(x, y, z):
    # The wing and open book have extra contrast to read from the roadstead.
    panel(0xB4865C, x, y, z, 4.82, 2.38)
    panel(marble, x, y + 0.08, z, 0.4, 2.19)
    panel(marble, x - 0.5, y + 0.09, z + 0.68, 2.1, 0.69)
    panel(marble, x + 0.96, y + 0.09, z + 0.32, 1.66, 0.86)
    for i in range(3):
        face(
            marble,
            (x + 0.18, y + 0.1, z + 1),
            (x - 1.42 - 0.26 * i, y + 0.1, z + 2.27 - 0.24 * i),
            (x - 1.76, y + 0.1, z + 1.93 - 0.24 * i),
            (x - 0.47, y + 0.1, z + 0.7),
        )


def trim(name):
    if name == "campanile":
        box(stone, 0, 0, 27.81, 6.32, 6.34, 0.33)
        for s in (-1, 1):
            box(0xE9AA5C, 0, s * 2.99, 28.27, 2.48, 0.21, 1.31)
            for x in (-2.47, 2.47):
                box(stone, x, s * 2.99, 28.13, 0.37, 0.45, 1.83)
            # Gilded weather vane.
            face(gold, (0, 0, 38.77), (s * 0.93, 0, 39.66), (s * 0.71, 0, 39.15), (0, 0, 38.42))
        turn(gold, 0, 0, 39.36, 0.18, 0.27, 0.12, 8)
    elif name == "lanterna":
        for r, z in ((3.28, 13.2), (2.34, 23.21)):
            for s in (-1, 1):
                box(lead, 0, s * r, z + 0.93, 2 * r, 0.15, 0.13)
                box(lead, s * r, 0, z + 0.93, 0.15, 2 * r, 0.13)
                for j in range(9):
                    u = r * (j / 4 - 1)
                    box(lead, u, s * r, z, 0.1, 0.1, 0.96)
                    box(lead, s * r, u, z, 0.1, 0.1, 0.96)
        for z in (4.37, 7.23, 17.33, 20):
            box(stone, 0, 0, z, 6.24 if z < 13 else 4.24, 6.24 if z < 13 else 4.24, 0.23)
    elif name == "john":
        for s in (-1, 1):
            for x in (5.36, 8.48):
                box(marble, x * s, 10.22, 0.13, 0.42, 0.46, 15.46)
            for z in (4.46, 10.82, 14.92):
                box(marble, s * 7, 10.25, z, 4.62, 0.65, 0.31)
            for x in (-0.77, 0.77):
                arch(s * 7 + x, 10.23, 12, 0.54, 1.64, marble)
            for j in range(9):
                box(stone, s * 7 - 1.95 + j * 0.49, 10.06, 15.4, 0.15, 0.19, 0.51)
            box(marble, s * 7, 10.09, 15.88, 4.49, 0.28, 0.16)
            turn(marble, s * 7, 0, 15.3, 1.63, 0.43, n=8)
            dome(stone, s * 7, 0, 15.73, 1.46, 1.31, n=12)
        for j in range(10):
            box(marble, j * 0.46 - 2.1, 10.86, 7.18, 0.16, 0.18, 0.78)
        box(stone, 0, 10.94, 7.96, 4.81, 0.16, 0.14)
        box(marble, 0, 0, 13.93, 0.31, 0.29, 2.12)
        box(marble, 0, 0, 15.13, 1.39, 0.33, 0.31)
    elif name == "mar":
        rose(0, 9.78, 10, 2.21)
        for s in (-1, 1):
            for j in range(8):
                a = tau * (j + 0.5) / 8
                box(recess, 8 * s + 1.86 * cos(a), 1.86 * sin(a), 15, 0.22, 0.85, 2.17, a)
                box(marble, 8 * s + 1.86 * cos(a), 1.86 * sin(a), 20.31, 0.31, 0.44, 1.29, a)
            for u in (-1, 1):
                arch(s * 3.47 + u * 0.44, 9.67, 7, 0.31, 3.8, stroke=0.12, height=0.69)
            box(stone, 6 * s, 9.16, 0, 0.92, 1.54, 14.27)
        for i in range(-5, 6):
            box(marble, i * 0.94, 9.43, 13.89, 0.59, 0.37, 0.82)
    elif name == "yivli":
        # The fluted tower has its own six-domed hall, tucked behind it.
        box(0xCBA376, -3, -5.51, 0, 16.75, 10, 6.67)
        box(stone, -3, -5.51, 6.67, 17.11, 10.44, 0.36)
        for j in range(-1, 2):
            for i in (-1, 1):
                turn(marble, -3 + j * 5.4, -5.51 + i * 2.49, 7, 2.52, 0.62, n=8)
                dome(0xA65232, -3 + j * 5.4, -5.51 + i * 2.49, 7.62, 2.38, 1.93, n=12, bands=4)
        for i in range(5):
            arch(-9 + i * 3, -0.43, 1.26, 0.78, 2.81)
        finial(0, 0, 29.52, 0.56)
    elif name == "sophia":
        for s in (-1, 1):
            for i in range(3):
                box(0xCF8D68, s * (7.58 + i * 1.41), 8.56, 0.31, 1.19, 1.41, 7.77)
                box(marble, s * (7.58 + i * 1.41), 8.56, 8.01, 1.36, 1.62, 0.23)
        for x in (-5.35, -4.24, 4.24, 5.35):
            arch(x, 7.15, 10.4, 0.39, 1.17, marble, stroke=0.17, n=5)
    elif name == "white-tower":
        # Low octagonal enclosure behind which the tower once rose.
        for i in range(8):
            a = tau * (i + 0.5) / 8
            box(stone, 8.43 * cos(a), 8.43 * sin(a), 0, 1.11, 7.06, 4.71, a)
            box(marble, 8.43 * cos(a), 8.43 * sin(a), 4.71, 1.29, 7.23, 0.36, a)
            if i in (0, 3, 6):
                turn(0xB89465, 9.17 * cos(i * tau / 8), 9.17 * sin(i * tau / 8), 0, 2.18, 6.94, n=8)
                turn(stone, 9.17 * cos(i * tau / 8), 9.17 * sin(i * tau / 8), 6.94, 2.33, 0.54, n=8)
        standard(0, 0, 18.43, tile, 1.16)
    elif name == "koules":
        lion(6.83, 7.3, 3.48)
        for i in range(11):
            a = tau * (i - 2) / 18
            box(recess, -10 + 7.47 * cos(a), 7.47 * sin(a), 3.13, 0.31, 1.21, 0.86, a)
        box(stone, -0.56, -1, 7, 8.24, 5.51, 3.33)
        box(marble, -0.56, -1, 10.33, 8.61, 5.93, 0.42)
        for x in (-3, -0.5, 2):
            panel(recess, x, 1.85, 8.21, 1.42, 1.14)
        standard(5.41, -3, 7, tile, 1.71)
    elif name == "nuovo":
        for x in (-1.71, 1.71):
            turn(marble, x, 8.67, 0, 0.34, 9.43, n=8)
        for z in (5.78, 9.28):
            box(marble, 0, 8.73, z, 4.96, 0.97, 0.55)
        arch(0, 8.77, 6.31, 1.11, 1.19, stone)
        for i in range(7):
            box(marble, -1.89 + i * 0.64, 8.52, 9.7, 0.32, 0.43, 0.65)
        standard(-8.1, -3, 11, tile, 1.46)
    elif name == "qaitbay":
        for x in (-5, 5):
            box(marble, x, 8.11, 5.24, 5.68, 0.37, 0.31)
            box(marble, x, 8.11, 9.47, 5.68, 0.37, 0.31)
        arch(0, 8.79, 0, 1.48, 3.69, stone, stroke=0.41)
        for s in (-1, 1):
            box(stone, 4.81 * s, 8.54, 5.1, 2.72, 1.36, 3.51)
            for j in range(3):
                panel(recess, 4.81 * s - 0.8 + j * 0.8, 9.24, 6.32, 0.19, 1.41)
    elif name == "serranos":
        box(stone, 0, 0, 8.86, 5.34, 4.12, 1.76)
        for j in range(5):
            arch(-2.08 + j * 1.04, 2.12, 8.69, 0.41, 1.48, stroke=0.11, n=6)
        for j in (-1, 1):
            standard(j * 5.72, 0, 14.43, 0xC64431, 0.92)
        box(stone, 0, 1.73, 10.53, 5.39, 1.28, 0.32)
        frieze(0, 2.69, 6.84, 4.71, tile, 7)
    elif name == "marine-gate":
        for i in range(3):
            panel(marble, 1.31 * (i - 1), 2.51, 6, 1.02, 1.67)
            panel(tile, 1.31 * (i - 1), 2.54, 6.2, 0.73, 1.18)
            panel(marble, 1.31 * (i - 1), 2.58, 6.64, 0.73, 0.23)
            panel(marble, 1.31 * (i - 1), 2.61, 6.2, 0.24, 1.18)
    elif name == "if":
        # A strip of the island's limestone scarp remains below the towers.
        verts[:] = [(x, y, z + 4.6) for x, y, z in verts]
        ridge(0, 0, 0, 34, 29, 4.6, 0xD5BA91)
        for z in (10.91, 13.74):
            turn(marble, -8, 6.5, z + 4.6, 3.37, 0.27)
        for j in range(13):
            a = tau * j / 24
            box(recess, -8 + 3.19 * cos(a), 6.5 + 3.19 * sin(a), 17.03, 0.22, 0.71, 0.67, a)
        # A low artillery terrace cut into the island, in front of the keep.
        box(0xE4C89E, 0.6, 10.02, 2.1, 14.4, 1.31, 4.1)
        for i in range(7):
            panel(0x794731, 1.98 * i - 5.3, 10.705, 5.08, 0.97, 0.61)
        for s in (-1, 1):
            for z in (3, 6):
                for i in range(4):
                    arch((2.12 + i * 1.34) * s, 7.14, z + 4.6, 0.31, 1.08, stroke=0.14, n=6)
        standard(-8, 6.5, 20.83, 0x293F78, 1.19)
    elif name == "homage":
        bluff(
            [
                (-15, 0),
                (-14, 4),
                (-13, 15),
                (-11.6, 17),
                (-10, 20.2),
                (-8, 21.5),
                (-6, 21.2),
                (-5, 19.1),
                (-3, 18.3),
                (-1, 15),
                (2, 9),
                (5, 5),
                (9, 0),
            ],
            -2,
            8,
            0xB69B87,
        )
        for i in range(6):
            arch(-10.52 + 1.54 * i, 2.34, 1.34, 0.57, 1.79, 0xD3986B, 0x815C44, 0.13)
        for x, y, z in [(-10, -5, 18.6), (-6, -4, 19.8), (-12, -1, 12), (-3, -1, 9)]:
            scrub(x, y, z, 1.1)
        # Scars in the tapia and an inset keyhole opening.
        for x, z in [(3.1, 8.52), (-0.47, 12.67), (4.39, 4.31), (5.16, 12.22)]:
            panel(0x78523E, x, 4.55, z, 0.43, 0.39)
            panel(0xB38266, x - 0.17, 4.57, z + 0.33, 0.52, 0.18)
        arch(2, 4.81, 0, 1.44, 2.68, 0xAE6A42, stroke=0.42)
        for z in (5.6, 11.48):
            box(stone, 2, 0, z, 9.38, 9.38, 0.29)
        for u in (-4.65, 4.65):
            for z in (7.94, 12.74):
                box(recess, 2 + u, 0, z, 0.21, 0.56, 1.16)
        arch(2, 4.63, 9.3, 0.57, 1.12)
        standard(3.88, 0, 16.12, 0xB63829)
    elif name == "alcazaba":
        for x in (-8, -1, 5):
            cypress(x, -4, 0, 13.32 + x * 0.2)
        for i in range(3):
            arch(6 + i * 1.61, 3.16, 8.86, 0.52, 1.41, stroke=0.22)
        box(tile, 7.81, 0, 12.88, 4.89, 6.73, 0.46)
    elif name == "split":
        for j in range(-9, 10):
            arch(j * 1.45, 6.38, 3.46, 0.57, 2.11, stroke=0.13, n=6)
        for i in range(8):
            a = tau * (i + 0.5) / 8
            box(recess, 4 + 4.68 * cos(a), 4.68 * sin(a), 9, 0.29, 0.88, 2.24, a)
        box(stone, -4, 0, 21.68, 4.45, 4.44, 0.44)
    elif name == "minceta":
        for i in range(20):
            a = i * tau / 20
            box(marble, 4.73 * cos(a), 4.73 * sin(a), 12.78, 0.74, 0.47, 1.56, a)
        standard(0, 0, 15.4, 0xB12E27)
    elif name == "parthenon":
        for j in range(9):
            panel(0x974422, 1.16 * (j - 4), 12.09, 9.59, 0.66, 1.34 - 0.25 * abs(j))
    else:
        return False
    return True
