"""Small Mediterranean landrace with a narrow face, convex horns, split hooves and a bronze bell."""

from math import sin, cos, pi
from mathutils import Vector
from mesh import clamp, mix


def sculpt(m, pose):
    def neck_weight(p):
        neck = clamp((p.z - 0.08) / 0.19)
        return neck * max(clamp((p.y - 0.46) / 0.19), clamp((p.z - 0.24) / 0.11))

    def head(p):
        # Rotation around the withers, followed by neck extension as the muzzle seeks the turf.
        if pose != "graze":
            return p
        w = neck_weight(p)
        a = -1.42 * w
        y, z = p.y - 0.54, p.z - 0.14
        return Vector(
            (
                p.x,
                0.54 + y * cos(a) + z * sin(a) - 0.065 * w,
                0.14 + z * cos(a) - y * sin(a) + 0.045 * w,
            )
        )

    m.weight = lambda p: (0, 0, 0, neck_weight(p))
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
    body_rings = len(m.vertices) // 16
    remove = set()
    skin = m.flank_sampler()
    for side in (-1, 1):
        m.flank_detail(
            skin,
            side,
            0.79,
            0.506,
            0.018,
            0.012,
            [(1, 0, "umber"), (0.76, 0.0008, "amber"), (0.28, 0.0015, "eye")],
            10,
        )
        m.flank_detail(skin, side, 0.712, 0.627, 0.007, 0.0045, [(1, 0, "hoof")], 8)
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
    # Locks share the underside of the jaw, then separate fore-to-aft as well as across it.
    # Each tuple gives the root, the tip and the thickness of the lock.
    locks = [
        ((-0.017, 0.687, 0.540), (-0.028, 0.582, 0.492), 0.018),
        ((0.011, 0.687, 0.544), (0.025, 0.559, 0.509), 0.022),
        ((-0.006, 0.693, 0.559), (-0.013, 0.543, 0.529), 0.023),
        ((0.017, 0.696, 0.568), (0.027, 0.571, 0.550), 0.017),
        ((-0.012, 0.694, 0.576), (-0.024, 0.589, 0.562), 0.014),
    ]
    for root, tip, width in locks:
        a, b = Vector(root), Vector(tip)
        mid = a.lerp(b, 0.43)
        end = a.lerp(b, 0.77)
        mid.z -= 0.004
        end.z -= 0.006
        if pose == "graze":
            # Hair hangs from the lowered chin. The longest ends brush back along the grass.
            chin = head(a)
            clearance = chin.y - 0.012
            length = a.y - b.y

            def drape(p):
                down = a.y - p.y
                t = clamp(down / length)
                bend = max(0, length - clearance) * t * t
                return chin + Vector((p.x - a.x, -down + bend, p.z - a.z - bend * 0.8))

            m.deform = drape
        m.loft(
            [
                (*a, width, width),
                (*mid, width * 0.82, width * 0.76),
                (*end, width * 0.42, width * 0.36),
                (*b, 0.001, 0.001),
            ],
            "beard",
            sides=6,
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
        "tail",
        sides=8,
    )
    for side in (-1, 1):
        for fore in (-1, 1):
            hip = 0.217 if fore == 1 else -0.30
            m.deform = lambda p: p
            m.weight = lambda p: (0, 0, clamp((0.46 - p.y) / 0.43), 0)
            # Fore cannon and pastern stay fine. The hind thigh tapers through the stifle
            # to a fleshy gaskin; the hock sits just behind the line from hip to hoof.
            if fore == 1:
                marks = [
                    (0.091, 0.390, 0.018, 0.043),
                    (0.103, 0.343, 0.009, 0.035),
                    (0.106, 0.253, -0.014, 0.030),
                    (0.106, 0.182, -0.006, 0.021),
                    (0.108, 0.078, 0.001, 0.019),
                    (0.109, 0.043, 0.014, 0.018),
                ]
            else:
                marks = [
                    (0.089, 0.390, 0.021, 0.060),
                    (0.101, 0.340, 0.026, 0.049),
                    (0.103, 0.264, 0.002, 0.040),
                    (0.106, 0.188, -0.016, 0.029),
                    (0.108, 0.078, 0.001, 0.023),
                    (0.109, 0.043, 0.014, 0.019),
                ]
            top = len(m.vertices)
            m.loft(
                [(side * x, y, hip + z, r, r * 1.10) for x, y, z, r in marks],
                "goat",
                sides=8,
                cuts=2,
            )
            # Open four quads in the torso and join the eight boundary vertices directly to the
            # thigh. The shared rim carries smooth normals and stays joined through the stride.
            remove.add(len(m.faces) - 2)  # upper leg cap
            ring = 10 if fore == 1 else 3
            sector = 13 if side == 1 else 9
            for i in (0, 1):
                for k in (0, 1):
                    remove.add((ring + i) * 16 + sector + k)
            outline = [(0, 0), (0, 1), (0, 2), (1, 2), (2, 2), (2, 1), (2, 0), (1, 0)]
            rim = [(ring + i) * 16 + sector + k for i, k in outline]
            shift = min(
                range(8),
                key=lambda o: sum(
                    (m.neutral[r] - m.neutral[top + (k + o) % 8]).length_squared
                    for k, r in enumerate(rim)
                ),
            )
            coords = [((ring + i) / (body_rings - 1), (sector + k) / 16) for i, k in outline]
            inner = [(u, mix(v, 0.75, 0.9)) for u, v in coords]
            for k, r in enumerate(rim):
                j = (k + 1) % 8
                m.face(
                    (r, rim[j], top + (shift + j) % 8, top + (shift + k) % 8),
                    "pelt",
                    [coords[k], coords[j], inner[j], inner[k]],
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
    m.weight = lambda p: (0, 0, 0, neck_weight(p))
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
    m.faces = [face for i, face in enumerate(m.faces) if i not in remove]
    m.uvs = [uv for i, uv in enumerate(m.uvs) if i not in remove]
