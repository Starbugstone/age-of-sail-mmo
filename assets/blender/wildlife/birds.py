"""Flight skeleton and feather groups. Species modules specify the body section line and wing plan."""

from math import sin, pi
from mathutils import Vector
from mesh import mix, clamp


def bird(m, pose, s):
    L, half = s.length, s.span / 2
    folded = pose in ("rest", "stand")
    perched = pose == "perch"
    upright = folded or perched
    # Body sections are in fractions of bill-to-tail length, measured back to front.
    # An S-neck has a different centre line in each posture while its girth stays continuous.
    sections = []
    for i, (z, y, wide, deep) in enumerate(s.body):
        py, pz = s.rest[i] if upright else (y, z)
        sections.append((0, py * L, pz * L, wide * L, deep * L))
    m.loft(sections, "pelt", sides=(12 if s.name == "heron" else 10), cuts=2)
    # Bill has separate upper and lower mandibles, a wedge-shaped tip and a fine dark commissure.
    y, z = s.rest[-1] if upright else (s.body[-1][1], s.body[-1][0])
    h = s.bill_height
    bill = L * s.bill
    for lower in (False, True):
        line = []
        for t, w, d in [
            (0, 1, 1),
            (0.26, 0.9, 0.82),
            (0.67, 0.62, 0.65),
            (0.83, 0.45, 0.66),
            (1, 0.025, 0.035),
        ]:
            bend = s.hook * max(0, (t - 0.73) / 0.27) ** 2
            line.append(
                (
                    0,
                    L * (y + (-0.46 if lower else 0.38) * h * d - h * 0.25 * t - bend),
                    L * z + bill * t,
                    L * s.bill_width * w,
                    L * h * d * (0.48 if lower else 0.68),
                )
            )
        m.loft(
            line,
            lambda t, v: (
                "red"
                if lower and s.name == "gull" and 0.6 < t < 0.87
                else "gape"
                if s.name == "shag" and t < 0.2
                else ("lip" if lower and sin(2 * pi * v) > 0.55 else s.bill_colour)
            ),
            sides=6,
        )
    # Flush iris and pupil in the cheek; tiny relative to the skull.
    eye_row = -3
    eye = sections[eye_row]
    for side in (-1, 1):
        m.lens(
            (side * eye[3] * 0.985, eye[1] + 0.014 * L, eye[2] + 0.005 * L),
            (side, 0.13, 0.06),
            s.eye * L,
            s.eye * L * 0.87,
            [(1, 0, s.head), (0.78, L * 0.001, s.iris), (0.36, L * 0.0018, "eye")],
            8,
        )

    def wing_point(p, side):
        x, y, z = p
        u = clamp((abs(x) - 0.073 * L) / (half - 0.073 * L))
        if folded:
            # Humerus draws back, wrist tucks at the shoulder, primaries lie along the tail.
            return Vector(
                (
                    side * L * (0.099 + 0.045 * sin(pi * u) - 0.062 * u * u)
                    + side * (z / L) * 0.06 * L,
                    0.035 * L + L * (0.047 * sin(pi * u) - 0.042 * u) + y * 0.55 + z * 0.15,
                    L * (0.095 - 0.66 * u) + z * (1 - 0.64 * u),
                )
            )
        if perched:
            return Vector(
                (
                    side * (abs(x) * (0.89 - 0.32 * u)),
                    y + 0.09 * L - abs(x) * (0.10 + 0.22 * u),
                    z - 0.15 * u * L,
                )
            )
        return p

    for side in (-1, 1):
        m.deform = lambda p, side=side: wing_point(p, side)
        m.weight = lambda p, side=side: (1.0, float(abs(p.x) > 0.48 * half), 0.0, 0.0)
        rows = []
        for u, lead, chord, camber in s.wing:
            x = mix(0.073 * L, half, u)
            rows.append(
                (
                    side * x,
                    camber * L,
                    (lead - chord / 2) * L,
                    chord * 0.5 * L,
                    max(0.00045, chord * 0.083 * L),
                )
            )
        m.loft(rows, "wing", sides=6, cuts=1, across=(0, 0, 1), flip_uv=side > 0)
        # Layered primary vanes open into fingers at the tip; the inner ones overlap the secondaries.
        for j in range(6):
            f = j / 5
            u = 0.35 + 0.26 * f
            reach = 0.63 + 0.37 * f
            root_x = mix(0.073 * L, half, u)
            end_x = mix(0.073 * L, half, reach)
            root_z = (0.075 - 0.026 * (1 - f)) * L
            a, b = next((a, b) for a, b in zip(s.wing, s.wing[1:]) if a[0] <= reach <= b[0] + 1e-8)
            trailing = mix(a[1] - a[2], b[1] - b[2], (reach - a[0]) / (b[0] - a[0]))
            end_z = (trailing - 0.032 - 0.018 * (1 - f)) * L
            vane = []
            for t, w in [(0, 0.08), (0.30, 0.75), (0.67, 1), (0.90, 0.64), (1, 0.012)]:
                vane.append(
                    (
                        side * mix(root_x, end_x, t),
                        L * (0.046 - 0.031 * t + 0.004 * f),
                        mix(root_z, end_z, t),
                        L * (0.052 + 0.016 * (1 - f)) * w,
                        L * 0.004 * w,
                    )
                )
            m.vane(
                vane,
                lambda t, v: (
                    "white-tip"
                    if s.name == "gull" and j >= 3 and t > 0.86
                    else s.tip
                    if t > 0.38
                    else s.cover
                ),
            )
        m.weight = lambda p: (0, 0, 0, 0)
        m.deform = lambda p: p
    # Fan of rectrices: each vane starts underneath the rump.
    tail_start = len(m.vertices)
    for j in range(-2, 3):
        spread = j / 2
        y0, z0 = s.rest[0] if upright else (s.body[0][1], s.body[0][0])
        tail = [
            (
                L * spread * w,
                L * (y0 + rise - (0.65 * run if perched else 0)),
                L * (z0 - run),
                L * w2,
                L * d,
            )
            for run, w, w2, d, rise in [
                (0, 0.034, 0.027, 0.009, 0),
                (0.09, 0.043, 0.036, 0.009, 0.006),
                (s.tail * 0.86, 0.062, 0.032, 0.006, 0.003),
                (s.tail - 0.024 * abs(spread), 0.068, 0.014, 0.002, 0),
            ]
        ]
        m.loft(tail, s.tail_colour, sides=4)
    # Tarsus and joint from abdomen. Trailing toes in flight, spread contact on the ground.
    leg_start = len(m.vertices)
    for side in (-1, 1):
        leg = s.leg
        hip = Vector((side * 0.05 * L, sections[3][1] - 0.035 * L, sections[3][2] + 0.04 * L))
        standing = pose in ("stand", "perch") or (folded and s.name == "heron")
        heel = hip + Vector(
            (0, -leg * (0.45 if standing else 0.32), -leg * (0.22 if standing else 0.40))
        )
        foot = hip + Vector(
            (
                side * 0.008 * L,
                -leg if standing else -leg * 0.36,
                leg * 0.04 if standing else -leg * 0.98,
            )
        )
        if folded and s.name == "gull":
            # The tarsus folds forward below the belly, with the web tucked back underneath.
            foot = hip + Vector((0, -0.68 * leg, -0.24 * leg))
            heel = hip + Vector((0, -0.38 * leg, -0.48 * leg))
        r = s.leg_radius * L
        if s.name == "heron":
            m.weight = lambda p: (0, 0, clamp((hip - p).length / leg), 0)
        m.loft(
            [(*hip, r * 1.25, r * 1.25), (*heel, r * 1.22, r * 1.22), (*foot, r * 0.8, r * 0.8)],
            s.leg_colour,
            sides=6,
        )
        if s.name == "heron":
            m.weight = lambda p: (0, 0, clamp((hip - p).length / leg), 0)
        for toe in (-1, 0, 1):
            tip = foot + Vector(
                (
                    toe * leg * 0.15,
                    -r * 0.37,
                    (1 - abs(toe) * 0.16) * leg * (0.42 if standing else -0.32),
                )
            )
            mid = foot.lerp(tip, 0.58) + Vector((0, r * 0.3, 0))
            m.loft(
                [
                    (*foot, r * 0.85, r * 0.85),
                    (*mid, r * 0.62, r * 0.48),
                    (*tip, r * 0.12, r * 0.12),
                ],
                s.leg_colour,
                sides=4,
            )
        if s.name != "heron":
            # Palmation connects the toes in a crescent rather than a solid shoe.
            dim = leg * 0.22
            m.loft(
                [
                    (foot.x, foot.y, foot.z, r, r * 0.44),
                    (
                        foot.x,
                        foot.y - r * 0.2,
                        foot.z + (1 if standing else -1) * 0.16 * leg,
                        dim * 0.40,
                        r * 0.32,
                    ),
                    (
                        foot.x,
                        foot.y - r * 0.3,
                        foot.z + (1 if standing else -1) * 0.25 * leg,
                        dim * 0.55,
                        r * 0.18,
                    ),
                ],
                s.leg_colour,
                sides=6,
            )
    if pose in ("perch", "stand"):
        legs = m.vertices[leg_start:]
        ground = min(p.y for p in legs)
        toes = [p.z for p in legs if p.y < ground + 0.006]
        foot_centre = (min(toes) + max(toes)) / 2
        if perched:
            # The central rectrix and both feet meet the ledge. Keep the tail rooted at the rump.
            rump_z = s.rest[0][1] * L
            tail = m.vertices[tail_start:leg_start]
            slope = min((p.y - ground) / (rump_z - p.z) for p in tail if p.z < rump_z - 0.001)
            for p in tail:
                p.y -= slope * max(0, rump_z - p.z)
    m.weight = lambda p: (0, 0, 0, 0)
    if s.name in ("shag", "heron"):
        # Breeding crest: swept forelock in the shag, two dark nape streamers in the heron.
        p = sections[-4]
        for side in (-1, 1):
            dz = 0.08 if s.name == "shag" else -0.19
            start = Vector((side * 0.014 * L, p[1] + p[4] * 0.84, p[2]))
            m.loft(
                [
                    (*start, 0.012 * L, 0.008 * L),
                    (*(start + Vector((0, 0.042 * L, dz * 0.2 * L))), 0.009 * L, 0.006 * L),
                    (
                        *(
                            start
                            + Vector((side * 0.009 * L, (0.053 if dz > 0 else -0.035) * L, dz * L))
                        ),
                        0.0005,
                        0.0004,
                    ),
                ],
                s.tail_colour,
                sides=4,
            )
    if pose in ("perch", "stand"):
        for p in m.vertices:
            p.z -= foot_centre
    if pose == "rest" and s.name == "shag":
        # The water cuts across the mantle. The upright neck remains clear.
        for p in m.vertices:
            p.y -= 0.105
