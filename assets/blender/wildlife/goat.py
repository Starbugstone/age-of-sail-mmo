"""Small Mediterranean landrace with a narrow face, convex horns, split hooves and a bronze bell."""

from math import sin, cos, pi
from mathutils import Vector
from mesh import clamp


def sculpt(m, pose):
    def head(p):
        # Rotation around the withers, followed by neck extension as the muzzle seeks the turf.
        if pose != "graze":
            return p
        w = clamp((p.z - 0.08) / 0.19)
        a = -1.42 * w
        y, z = p.y - 0.54, p.z - 0.14
        return Vector(
            (
                p.x,
                0.54 + y * cos(a) + z * sin(a) - 0.11 * w,
                0.14 + z * cos(a) - y * sin(a) + 0.045 * w,
            )
        )

    m.weight = lambda p: (0, 0, 0, clamp((p.z - 0.08) / 0.19))
    m.deform = head
    m.loft(
        [
            (0, y, z, w, d)
            for z, y, w, d in [
                (-0.47, 0.60, 0.028, 0.052),
                (-0.42, 0.563, 0.095, 0.105),
                (-0.32, 0.529, 0.144, 0.146),
                (-0.18, 0.514, 0.160, 0.165),
                (0, 0.518, 0.154, 0.172),
                (0.14, 0.55, 0.144, 0.155),
                (0.233, 0.585, 0.112, 0.129),
                (0.289, 0.651, 0.078, 0.108),
                (0.35, 0.722, 0.063, 0.083),
                (0.409, 0.776, 0.064, 0.071),
                (0.47, 0.786, 0.077, 0.081),
                (0.527, 0.761, 0.073, 0.064),
                (0.58, 0.726, 0.052, 0.045),
                (0.636, 0.704, 0.041, 0.034),
            ]
        ],
        "pelt",
        sides=16,
        cuts=2,
    )
    for side in (-1, 1):
        m.lens(
            (side * 0.07, 0.79, 0.506),
            (side, 0.11, 0.08),
            0.018,
            0.012,
            [(1, 0, "umber"), (0.76, 0.0008, "amber"), (0.28, 0.0015, "eye")],
            10,
        )
        m.lens(
            (side * 0.032, 0.712, 0.632), (side * 0.7, 0.3, 0.6), 0.007, 0.005, [(1, 0, "hoof")], 8
        )
        m.loft(
            [
                (side * x, y, z, w, d)
                for x, y, z, w, d in [
                    (0.045, 0.816, 0.443, 0.021, 0.023),
                    (0.067, 0.865, 0.422, 0.024, 0.021),
                    (0.081, 0.925, 0.389, 0.020, 0.019),
                    (0.097, 0.977, 0.351, 0.015, 0.015),
                    (0.108, 1.008, 0.304, 0.011, 0.011),
                    (0.111, 1.021, 0.265, 0.006, 0.007),
                    (0.112, 1.014, 0.236, 0.001, 0.001),
                ]
            ],
            "horn",
            sides=9,
            cuts=2,
        )
        m.loft(
            [
                (side * x, y, z, w, d)
                for x, y, z, w, d in [
                    (0.05, 0.788, 0.443, 0.022, 0.015),
                    (0.085, 0.795, 0.43, 0.032, 0.019),
                    (0.134, 0.786, 0.399, 0.025, 0.014),
                    (0.166, 0.771, 0.374, 0.007, 0.006),
                ]
            ],
            lambda t, v: "ear" if -side * sin(2 * pi * v) > 0.3 else "umber",
            sides=8,
            across=(0, 0, 1),
        )
    # Wedge-like beard with two unequal locks.
    for side in (-1, 1):
        m.loft(
            [
                (side * 0.013, 0.692, 0.565, 0.025, 0.028),
                (side * 0.015, 0.641, 0.553, 0.021, 0.024),
                (side * 0.014, 0.6, 0.539, 0.014, 0.017),
                (side * 0.02, 0.557 + 0.01 * side, 0.527, 0.001, 0.002),
            ],
            "beard",
            sides=7,
        )
    m.weight = lambda p: (0, 0, 0, 0)
    m.deform = lambda p: p
    m.loft(
        [
            (0, 0.60, -0.39, 0.043, 0.039),
            (0, 0.65, -0.43, 0.040, 0.043),
            (0, 0.69, -0.47, 0.027, 0.039),
            (0, 0.708, -0.504, 0.006, 0.008),
        ],
        "beard",
        sides=8,
    )
    for side in (-1, 1):
        for fore in (-1, 1):
            hip = 0.217 if fore == 1 else -0.30
            m.deform = lambda p: p
            m.weight = lambda p: (0, 0, clamp((0.46 - p.y) / 0.43), 0)
            marks = [
                (0.098, 0.553, 0, 0.052),
                (0.103, 0.459, -0.014, 0.051),
                (0.103, 0.343, 0.009 if fore == 1 else 0.053, 0.035),
                (0.106, 0.253, -0.014 if fore == 1 else -0.025, 0.030),
                (0.106, 0.182, -0.006 if fore == 1 else -0.042, 0.021),
                (0.108, 0.078, 0.001, 0.019),
                (0.109, 0.043, 0.014, 0.018),
            ]
            m.loft(
                [(side * x, y, hip + z, r, r * 1.10) for x, y, z, r in marks],
                lambda t, v: "sock" if t > 0.54 else "goat",
                sides=8,
                cuts=2,
            )
            for toe in (-1, 1):
                m.loft(
                    [
                        (side * 0.109 + toe * 0.009, 0.046, hip + 0.014, 0.013, 0.018),
                        (side * 0.109 + toe * 0.013, 0.021, hip + 0.022, 0.014, 0.026),
                        (side * 0.109 + toe * 0.014, 0.003, hip + 0.028, 0.013, 0.026),
                    ],
                    "hoof",
                    sides=6,
                    across=(1, 0, 0),
                )
    m.weight = lambda p: (0, 0, 0, 0)
    m.weight = lambda p: (0, 0, 0, clamp((p.z - 0.08) / 0.19))
    m.deform = head
    # Buckled leather collar and flared, open-mouthed livestock bell.
    m.loft([(0, 0.667, 0.303, 0.080, 0.100), (0, 0.678, 0.317, 0.080, 0.100)], "leather", sides=14)
    m.loft(
        [
            (0, 0.578, 0.354, 0.015, 0.012),
            (0, 0.552, 0.357, 0.026, 0.021),
            (0, 0.518, 0.357, 0.034, 0.027),
            (0, 0.516, 0.357, 0.029, 0.023),
            (0, 0.540, 0.357, 0.019, 0.016),
        ],
        "bell",
        sides=10,
    )
