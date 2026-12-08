"""Monk seal: barrel ribs, blunt whisker pads, small foreflippers and paired webbed hind feet."""

from mathutils import Vector
from mesh import clamp


def sculpt(m, pose):
    L = 2.42
    hauled = pose == "rest"

    def transform(p):
        x, y, z = p
        t = clamp((0.02 - z / L) / 0.54)
        if hauled:
            # The hindquarters sink and flatten against the ledge. Neck carries the head clear.
            y = y * (0.84 if y < 0 else 0.97) + L * (
                0.070 * clamp((z / L - 0.12) / 0.33) ** 1.5 - 0.026 * t
            )
            if y < -L * 0.10:
                y = -L * 0.10 + (y + L * 0.10) * 0.18
        return Vector((x, y, z))

    m.deform = transform
    rows = [
        (-0.40, -0.023, 0.022, 0.021),
        (-0.345, -0.019, 0.051, 0.047),
        (-0.28, -0.013, 0.076, 0.072),
        (-0.20, -0.009, 0.109, 0.101),
        (-0.107, -0.003, 0.127, 0.122),
        (0.01, 0.004, 0.138, 0.133),
        (0.12, 0.012, 0.128, 0.124),
        (0.205, 0.023, 0.105, 0.106),
        (0.264, 0.041, 0.075, 0.078),
        (0.32, 0.058, 0.068, 0.067),
        (0.36, 0.069, 0.073, 0.063),
        (0.397, 0.059, 0.071, 0.056),
        (0.421, 0.048, 0.061, 0.043),
        (0.453, 0.048, 0.042, 0.034),
        (0.469, 0.053, 0.016, 0.019),
    ]
    m.loft([(0, y * L, z * L, w * L, d * L) for z, y, w, d in rows], "pelt", sides=20, cuts=3)
    for side in (-1, 1):
        m.weight = lambda p: (0, 0, 0, 0)
        eye = Vector((side * 0.069 * L, 0.078 * L, 0.379 * L))
        m.lens(
            eye,
            (side, 0.16, 0.17),
            L * 0.014,
            L * 0.010,
            [(1, 0, "seal-dark"), (0.72, 0.0008, "horn"), (0.51, 0.0017, "eye")],
            12,
        )
        m.lens(
            (side * 0.013 * L, 0.065 * L, 0.463 * L),
            (side * 0.48, 0.30, 0.83),
            L * 0.009,
            L * 0.0075,
            [(1, 0, "seal-dark"), (0.59, 0.001, "eye")],
            8,
        )
        # Whisker follicles in three offset rows on each side of the lip pad.
        for j in range(3):
            for k in range(3):
                z = 0.422 + 0.009 * k + 0.003 * j
                x = 0.061 - (z - 0.421) * 0.62
                m.lens(
                    (side * x * L, (0.049 + 0.007 * j) * L, z * L),
                    (side, 0.05, 0.22),
                    L * 0.0018,
                    L * 0.0013,
                    [(1, 0, "seal-dark")],
                    5,
                )
        for hind in (False, True):
            m.weight = lambda p: (0, float(hind), 0, 0)
            if hind:
                rows = [
                    (0.021, -0.021, -0.337, 0.045, 0.020),
                    (0.045, -0.022, -0.387, 0.044, 0.017),
                    (0.067, -0.023, -0.444, 0.051, 0.013),
                    (0.084, -0.022, -0.49, 0.044, 0.007),
                ]
            else:
                rows = [
                    (0.089, -0.035, 0.166, 0.043, 0.027),
                    (0.134, -0.060, 0.147, 0.045, 0.022),
                    (0.169, -0.062, 0.109, 0.045, 0.015),
                    (0.204, -0.068, 0.068, 0.036, 0.009),
                ]
            if hauled and not hind:
                rows = [
                    (x, y + 0.01 * (i + 1), z + 0.025 * i, w, d)
                    for i, (x, y, z, w, d) in enumerate(rows)
                ]
            m.loft(
                [(side * x * L, y * L, z * L, w * L, d * L) for x, y, z, w, d in rows],
                "seal-dark",
                sides=10,
                cuts=2,
                across=(0, 0, 1) if not hind else (1, 0, 0),
            )
            x, y, z, w, d = rows[-1]
            for j in range(5):
                f = (j - 2) / 2
                centre = Vector(
                    (
                        side * (x + (f * w if hind else 0)) * L,
                        y * L,
                        (z + (0 if hind else f * w)) * L,
                    )
                )
                tip = centre + Vector(
                    (
                        side * (0.003 if hind else 0.018) * L,
                        0,
                        (-0.031 if hind else -0.025) * L * (1 + 0.24 * f * f),
                    )
                )
                m.loft(
                    [(*centre, 0.013 * L, 0.007 * L), (*tip, 0.004 * L, 0.002 * L)],
                    "seal-dark",
                    sides=6,
                )
