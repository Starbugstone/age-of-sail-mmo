"""Hydrodynamic sections, falcate appendages and paired notched flukes in the animal's long axis."""

from math import sin, pi
from mesh import clamp, fair


def cetacean(m, pose, s):
    L = s.length
    whale = s.name == "whale"

    m.loft(
        [(0, y * L, z * L, w * L, d * L) for z, y, w, d in s.body],
        "pelt",
        sides=s.sides,
        cuts=s.cuts,
        axial=True,
    )
    body = m.flank_sampler()
    # Dorsal: separate leading and trailing edges through a series of chord cross-sections.
    fin = s.dorsal
    m.loft(
        [(0, y * L, z * L, chord * L, w * L) for y, z, chord, w in fin],
        s.back,
        sides=12,
        cuts=2,
        across=(0, 0, 1),
    )
    for side in (-1, 1):
        m.loft(
            [(side * x * L, y * L, z * L, c * L, d * L) for x, y, z, c, d in s.pectoral],
            lambda t, v: s.back if -side * sin(v * 2 * pi) > 0.2 else "fin",
            sides=10,
            cuts=2,
            across=(0, 0, 1),
        )
        m.weight = lambda p: (0, clamp(abs(p.x) / (L * 0.035)), 0, 0)
        # Thick rooted flukes narrow into flexible tips and sweep aft on either side of the notch.
        m.loft(
            [(side * x * L, y * L, z * L, c * L, d * L) for x, y, z, c, d in s.fluke],
            lambda t, v: "fin" if -side * sin(v * 2 * pi) > -0.25 else s.flank,
            sides=12,
            cuts=2,
            across=(0, 0, 1),
        )
        m.weight = lambda p: (0, 0, 0, 0)
        x, y, z = s.eye
        m.lens(
            (side * (body(y * L, z * L) + 0.0001 * L), y * L, z * L),
            (side, 0.13, 0.06),
            s.eye_size * L,
            s.eye_size * L * 0.78,
            [(1, 0, s.flank), (0.73, L * 0.0007, "lip"), (0.38, L * 0.0013, "eye")],
            12,
        )
        # Slender mouth line flush against the jaw, above the creamy ventral field.
        mouth = [
            (side * body(y * L, z * L), y * L, z * L, r * L, r * L * 0.6) for x, y, z, r in s.mouth
        ]
        if s.name == "striped":
            # Keep the seam on the surface through the sharp bend at the melon.
            mouth = [(side * (body(y, z) + 0.0004), y, z, w, d)
                     for _, y, z, w, d in fair(mouth, 2)]
        m.loft(mouth, "lip", sides=5, cuts=1 if s.name == "striped" else 2, across=(0, 1, 0))
    x0, y0, z0 = s.spout
    for side in (-1, 1) if whale else (0,):
        # Paired rorqual openings; a single crescent in the dolphin's melon.
        m.lens(
            (side * x0 * L, y0 * L, z0 * L),
            (side * 0.19, 0.98, 0.14),
            L * (0.004 if whale else 0.009),
            L * 0.004,
            [(1, 0, s.back), (0.65, L * 0.0003, "lip"), (0.28, L * 0.00035, "eye")],
            10,
        )
