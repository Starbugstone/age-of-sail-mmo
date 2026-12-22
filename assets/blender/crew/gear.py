"""The helm, and the tools a hand picks up. A tool's grip lies along +Z at the origin."""

from math import cos, pi, sin, tau

from cloth import cell
from loft import FIXED, Part
from mathutils import Vector

OAK = (cell("wood"), FIXED)
GOLD = (cell("gold"), FIXED)
IRON = (cell("iron"), FIXED)
ROPE = (cell("rope"), FIXED)
LEATHER = (cell("sole"), FIXED)

HUB = (0, 1.04, 0.414)
RIM = 0.46
PINTLE = (-0.18, 0, -0.84)


def wheel():
    """Hub at the origin. The post stands on the deck in the skipper's own space."""
    f = Part("wheel")
    n = 32
    rim = [Vector((RIM * cos(tau * i / n), RIM * sin(tau * i / n), 0)) for i in range(n)]
    f.sweep(rim + rim[:1], [0.033] * (n + 1), OAK, "wheel", 8, (0, 0, 1), caps=False)
    for i in range(8):
        a = tau * i / 8
        axis = Vector((cos(a), sin(a), 0))
        f.sweep(
            [axis * r for r in (0.033, 0.092, 0.13, 0.166, 0.377, 0.409, 0.487, 0.542, 0.555)],
            [0.039, 0.03, 0.032, 0.018, 0.02, 0.028, 0.02, 0.025, 0.014],
            [OAK, GOLD, OAK, OAK, GOLD, OAK, OAK, GOLD],
            "wheel",
            7,
            (0, 0, 1),
        )
    f.sweep([(0, 0, z) for z in (-0.058, -0.04, 0.049, 0.063)], [0.064, 0.09, 0.09, 0.064], [GOLD, OAK, GOLD], "wheel", 14)
    return f


def wheel_post():
    f = Part("wheel post")
    f.sweep([(0, 0, 0.49), (0, 0.09, 0.49), (0, 0.10, 0.49), (0, 1.04, 0.49)], [0.105, 0.100, 0.085, 0.067], OAK, "post", 10)
    return f


def tiller():
    """The cranked tiller sweeps to port of the helmsman. Its pintle is the origin."""
    f = Part("tiller")
    path = [
        (-0.18, 0.98, -0.84),
        (-0.55, 1.004, -0.51),
        (-0.635, 1.02, -0.36),
        (-0.655, 1.043, 0.193),
        (-0.62, 1.05, 0.3),
        (-0.535, 1.05, 0.347),
        (-0.38, 1.05, 0.347),
        (-0.352, 1.05, 0.347),
        (0.115, 1.05, 0.347),
        (0.14, 1.05, 0.347),
    ]
    f.sweep(
        [(x - PINTLE[0], y, z - PINTLE[2]) for x, y, z in path],
        [0.06, 0.051, 0.048, 0.045, 0.043, 0.041, 0.039, 0.032, 0.032, 0.037],
        [OAK] * 6 + [GOLD, OAK, GOLD],
        "tiller",
        9,
        (0, 1, 0),
    )
    return f


def tiller_post():
    f = Part("tiller post")
    f.sweep([(-0.18, 0, -0.84), (-0.18, 1.039, -0.84)], [0.077, 0.072], OAK, "post", 10)
    return f


def coil():
    """Loops of a line hanging from the palm, each a little out of round."""
    f = Part("coil")
    for k in range(4):
        n = 14
        loop = []
        for i in range(n + 1):
            a = tau * i / n
            w = 0.085 + 0.012 * k
            h = 0.185 + 0.018 * ((k * 2) % 3)
            loop.append((0.010 * (k - 1.5) + 0.012 * sin(a + k), -h + h * cos(a), w * sin(a) * (1 - 0.35 * cos(a))))
        f.sweep(loop, [0.0125] * (n + 1), (cell("rope", 0, 0, 0.5, 1), FIXED), "coil", 5, (1, 0, 0), caps=False)
    return f


def mallet():
    f = Part("mallet")
    f.sweep([(0, 0, -0.07), (0, 0, 0.20)], [0.015, 0.013], OAK, "mallet", 6)
    f.sweep([(0, -0.070, 0.235), (0, -0.064, 0.235), (0, 0.064, 0.235), (0, 0.070, 0.235)], [0.038, 0.044, 0.044, 0.038], OAK, "mallet", 9)
    return f


def iron():
    """A caulking iron: a flared blade towards -Z under a mushroomed head."""
    f = Part("iron")
    f.sweep(
        [(0, 0, z) for z in (-0.125, -0.06, 0.06, 0.066, 0.078)],
        [(0.030, 0.003), (0.011, 0.009), (0.010, 0.010), (0.018, 0.018), (0.015, 0.015)],
        IRON,
        "iron",
        7,
    )
    return f


def cutlass():
    f = Part("cutlass")
    f.sweep([(0, 0, -0.06), (0, 0, 0.055)], [0.016, 0.015], LEATHER, "cutlass", 6)
    # A figure-of-eight guard and a broad, slightly curved blade.
    f.sweep([(0, 0.004, 0.056), (0, 0.004, 0.062)], [(0.040, 0.056), (0.042, 0.058)], IRON, "cutlass", 10)
    f.sweep([(0, 0.052, 0.058), (0, 0.066, 0.02), (0, 0.055, -0.045), (0, 0.010, -0.066)], [(0.012, 0.004)] * 4, IRON, "cutlass", 5, caps=False)
    blade = [(0, 0, 0.060), (0, 0.002, 0.24), (0, 0.010, 0.42), (0, 0.026, 0.56), (0, 0.046, 0.635)]
    f.sweep(blade, [(0.0045, 0.021), (0.0045, 0.022), (0.0042, 0.024), (0.0035, 0.022), (0.001, 0.002)], IRON, "cutlass", 6)
    return f


def glass():
    """A three-draw telescope held at the small tube, eyepiece towards -Z."""
    f = Part("glass")
    f.sweep(
        [(0, 0, z) for z in (-0.20, -0.18, -0.175, -0.03, -0.025, 0.12, 0.125, 0.36, 0.365, 0.38)],
        [0.017, 0.017, 0.013, 0.013, 0.018, 0.018, 0.023, 0.025, 0.029, 0.029],
        [GOLD, GOLD, GOLD, GOLD, GOLD, GOLD, LEATHER, LEATHER, GOLD],
        "glass",
        9,
    )
    return f


def fittings():
    return [wheel(), wheel_post(), tiller(), tiller_post(), coil(), mallet(), iron(), cutlass(), glass()]
