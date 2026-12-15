"""Second captain cut. The alternate shape uses the same seams, rig and bind pose."""

from math import sin

from portrait import CHIN, bell, smooth, wave
from workshop import point


def shape(position, binding, material):
    x, y, z = position[0] * 1000, position[2] * 1000, -position[1] * 1000
    a = abs(x)
    if "Head" in binding:
        h = y - CHIN
        if material == "Gold":
            # The lower arc of the hoop hangs clear of the longer temple locks.
            tip = smooth((y - 1624) / 6)
            x = -85 + 1.24 * (x + 82) + 10 * tip
            y = 1616 + 1.38 * (y - 1620)
            z += 5 - 6 * tip
        elif material == "Hair" and h > 118 and z > 74 and a < 61 and h < 141:
            # Lift the outer arch, thinning the ends.
            arch = bell((a - 39) / 18)
            y += 0.32 * (129 - h) + 2.2 + 2.7 * arch
            z += 1.6 - 0.75 * arch
        elif material == "Hair" and (h >= 110 or z < 44):
            sweep = smooth((1750 - y) / 154)
            x *= 1 + 0.066 * sweep
            y -= (21 + 19 * smooth((35 - z) / 49)) * sweep
            z += 6 * sweep * sin(y / 16)
        else:
            # Ease the chin up towards the mouth. The socket rims and lid hinges stay fixed.
            lower = smooth((97 - h) / 81)
            nose = bell(a / 18) * bell((h - 79) / 17) * smooth((z - 100) / 24)
            lips = bell((h - 44) / 12) * bell(a / 19) * smooth((z - 98) / 20)
            jaw = smooth((90 - h) / 65) * smooth((62 + h) / 64)
            cheek = bell((h - 81) / 16) * bell((a - 45) / 19)
            x *= 1 - 0.145 * jaw - 0.13 * nose + 0.022 * cheek
            y += 10.2 * lower + 0.12 * (h - 43) * lips + 1.2 * nose
            z += 2.3 * cheek - 5.2 * lower - 5.4 * nose + 1.7 * lips
    elif any(name.startswith(("Arm", "Elbow", "Wrist", "Fingers")) for name in binding):
        x *= 0.92 + 0.052 * smooth((1460 - y) / 519)
        z *= 0.91
        y += 0.09 * max(0, 856 - y)
    elif y > 510:
        waist = smooth((y - 884) / 204) * smooth((1350 - y) / 248)
        shoulder = smooth((y - 1178) / 204)
        flare = smooth((952 - y) / 242)
        x *= 1 - 0.122 * waist - 0.102 * shoulder + 0.055 * flare
        z *= 1 - 0.049 * waist - 0.023 * shoulder
        z += 26 * bell((y - 1312) / 79) * smooth((z - 35) / 69)
    return point(x, y, z)


def tresses():
    """Temple curls and longer locks gathered behind the ear, independent of the tied queue."""
    for s in (-1, 1):
        for j in range(3):
            path = [(s * (x + j * 3.2), y - j * 4.7, z - j * 3.6, w, d) for x, y, z, w, d in [
                (53, 1742, 78, 3, 3), (68, 1720, 75, 12, 9), (78, 1696, 51, 11, 9),
                (74, 1671, 55, 9, 7), (69, 1655, 65, 8, 7), (74, 1633, 68, 6, 5),
                (72, 1615, 54, 6, 5), (68, 1594, 49, 5, 4), (62, 1583, 55, 2.3, 2),
                (65, 1575, 56, 0.4, 0.4)]]
            wave(path, axis=(s, 0.2, 0.15), n=7, part="Tresses", value=0.93 - 0.11 * j)
        for j in range(3):
            path = [(s * (x + 5.7 * sin(y / 17 + j)), y - j * 6.1, z - j * 13, w, d) for x, y, z, w, d in [
                (80, 1689, -17, 7, 6), (86, 1640, -22, 16, 11), (78, 1600, -20, 20, 14),
                (88, 1563, -34, 16, 13), (82, 1539, -53, 15, 11),
                (64, 1520, -69, 12, 9), (41, 1508, -79, 3, 2)]]
            wave(path, axis=(s, 0, 0.2), n=8, part="Tresses", value=0.81 + 0.076 * j)
