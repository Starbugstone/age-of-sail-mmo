"""Sperm whale. A high, squared forehead overhangs the long recessed lower jaw."""

from math import sin
from mesh import clamp

spout = (0.36, 1.31, 6.90)  # The loader mirrors file X into the game's port side.
BODY = [
    (-7.16, -0.02, 0.06, 0.06), (-6.77, -0.02, 0.24, 0.19),
    (-6.32, 0.00, 0.25, 0.33), (-5.77, 0.02, 0.29, 0.43),
    (-5.12, 0.05, 0.35, 0.53), (-4.42, 0.07, 0.47, 0.64),
    (-3.63, 0.10, 0.61, 0.76), (-2.80, 0.11, 0.77, 0.87),
    (-1.88, 0.07, 0.96, 1.03), (-0.97, 0.01, 1.13, 1.17),
    (0.07, -0.04, 1.24, 1.28), (1.25, -0.04, 1.28, 1.31),
    (2.24, -0.01, 1.25, 1.30), (3.01, 0.08, 1.17, 1.22),
    (3.74, 0.18, 1.10, 1.13), (4.72, 0.25, 1.05, 1.07),
    (5.64, 0.29, 1.01, 1.04), (6.43, 0.32, 0.98, 1.03),
    (6.94, 0.34, 0.93, 1.00), (7.24, 0.36, 0.84, 0.90),
    (7.44, 0.37, 0.65, 0.72), (7.53, 0.39, 0.34, 0.39),
    (7.55, 0.39, 0.05, 0.06),
]


def sculpt(m, pose):
    def forehead(p):
        # Flatten crown and cheeks progressively as the brow becomes rectangular.
        square = clamp((p.z - 2.8) / 2.0)
        if square:
            p.x += 0.33 * square * p.x * (1 - abs(p.x))
            d = p.y - 0.31
            p.y += 0.32 * square * d * (1 - abs(d))
        # Leather folds run around the barrel. They flatten at the jaw and
        # tail stock, and wander across the spine rather than forming hoops.
        fold = 6.7 * p.z + 1.8 * p.x + 0.9 * sin(1.7 * p.z + 3 * p.y)
        gather = clamp((p.z + 6.5) / 2.5) * clamp((3.45 - p.z) / 1.9)
        relief = gather * (0.015 * sin(fold) + 0.006 * sin(1.9 * fold + 2.7 * p.x))
        p.x *= 1 + relief
        p.y *= 1 + 0.74 * relief
        # Raised left crown around the nostril, low trough running aft.
        crown = clamp((p.y - 0.61) / 0.6) * clamp((p.z - 4.1) / 1.8)
        p.y += crown * (0.059 * p.x - 0.047 * clamp(1 - 4.5 * abs(p.x + 0.05)))
        return p

    m.deform = forehead
    m.loft([(0, y, z, w, h) for z, y, w, h in BODY], "pelt", sides=28, cuts=3, axial=True)
    m.deform = lambda p: p
    skin = m.flank_sampler()
    m.loft([
        (0, -0.63, 2.63, 0.59, 0.44), (0, -0.86, 3.49, 0.49, 0.35),
        (0, -0.88, 4.12, 0.38, 0.26), (0, -0.83, 5.23, 0.28, 0.20),
        (0, -0.76, 6.12, 0.19, 0.16), (0, -0.72, 6.72, 0.12, 0.11),
        (0, -0.68, 6.85, 0.05, 0.04),
    ], "pewter", sides=16, cuts=3, axial=True)
    # Low rounded hump followed by a row of smaller knuckles, each rooted in the back.
    for z, y, h, radius in [
        (-2.77, 0.80, 0.62, 0.84), (-3.56, 0.78, 0.32, 0.42),
        (-4.12, 0.66, 0.27, 0.34), (-4.59, 0.58, 0.23, 0.29),
        (-5.02, 0.51, 0.16, 0.26), (-5.41, 0.44, 0.13, 0.24),
    ]:
        m.loft([(0, y + h * t, z - radius * t * 0.19, radius * r, radius * r * 0.48)
                for t, r in [(0, 1), (0.56, 0.74), (0.92, 0.38), (1, 0.055)]],
               "charcoal", sides=12, cuts=2, across=(0, 0, 1))
    for side in (-1, 1):
        m.flank_detail(skin, side, -0.397, 2.67, 0.131, 0.089,
                       [(1, 0, "pewter"), (0.68, 0.009, "lip"), (0.42, 0.019, "eye")], 14)
        m.loft([(side * skin(y, z), y, z, 0.026, 0.025)
                for y, z in [(-0.67, 2.87), (-0.79, 3.34), (-0.825, 3.89),
                             (-0.79, 4.53), (-0.72, 5.46), (-0.67, 6.20), (-0.65, 6.68)]],
               "lip", sides=6, cuts=2, across=(0, 1, 0))
        m.loft([
            (side * 0.94, -0.54, 2.01, 0.48, 0.17), (side * 1.31, -0.71, 1.79, 0.49, 0.14),
            (side * 1.69, -0.89, 1.42, 0.48, 0.12), (side * 1.98, -0.97, 1.06, 0.37, 0.09),
            (side * 2.12, -0.98, 0.87, 0.18, 0.05), (side * 2.15, -0.97, 0.82, 0.025, 0.012),
        ], "charcoal", sides=14, cuts=3, across=(0, 0, 1))
        m.weight = lambda p: (0, clamp(abs(p.x) / 0.59), 0, 0)
        m.loft([
            (side * 0.012, 0.00, -6.78, 0.31, 0.19), (side * 0.28, 0.01, -6.88, 0.63, 0.20),
            (side * 0.71, 0.04, -6.80, 0.73, 0.18), (side * 1.29, 0.10, -6.89, 0.60, 0.13),
            (side * 1.81, 0.17, -7.09, 0.39, 0.09), (side * 2.19, 0.20, -7.35, 0.18, 0.05),
            (side * 2.36, 0.18, -7.55, 0.012, 0.01),
        ], "fluke", sides=16, cuts=3, across=(0, 0, 1))
        m.weight = lambda p: (0, 0, 0, 0)
    # Embed the outside rim in the curved brow. The joint marks the top of the lip.
    x, y, z = spout
    m.lens((x, y - 0.052, z), (0.28, 1, 0.13), 0.21, 0.11,
           [(1, 0, "charcoal"), (0.78, 0.044, "lip"), (0.50, 0.051, "eye")], 16)
