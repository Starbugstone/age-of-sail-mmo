"""Frame loft, bent strakes, transom gallery and deck furniture."""

from math import sin, cos, pi, tau
from random import Random
from mathutils import Vector
from shipyard import uv


def fair(x, stations):
    for (a, wa), (b, wb) in zip(stations, stations[1:]):
        if x <= b:
            return wa + (wb - wa) * (x - a) / (b - a)
    return stations[-1][1]


BREADTH = [
    (-1, 3.10),
    (-0.92, 3.49),
    (-0.76, 3.77),
    (-0.52, 3.96),
    (-0.25, 4),
    (0, 3.98),
    (0.25, 3.85),
    (0.48, 3.54),
    (0.65, 3.00),
    (0.79, 2.24),
    (0.89, 1.36),
    (0.96, 0.65),
    (1, 0.12),
]


def sheer(s):
    return 3.18 + 1.96 * max(0, -s) ** 1.4 + 0.89 * max(0, s) ** 2


def skin(s, t, side):
    # Sawn stern, round bilge, slight tumblehome and a fine entry.
    fullness = fair(
        t, [(0, 0.046), (0.10, 0.29), (0.22, 0.62), (0.36, 0.86), (0.52, 0.98), (0.72, 1), (1, 0.958)]
    )
    fullness *= 1 - (1 - t) ** 1.6 * (0.61 * abs(s) ** 3)
    return (
        side * fair(s, BREADTH) * fullness,
        -2.85 + t * (sheer(s) + 2.85),
        15 * s - 3.1 * s * abs(s) ** 4 * (1 - t),
    )


def waterline(s):
    return skin(s, 2.85 / (sheer(s) + 2.85), 1)


def deck(s):
    return sheer(s) - 0.47


def trim(batch, s_values, t, height, proud, region):
    for side in (-1, 1):
        for a, b in zip(s_values, s_values[1:]):

            def edge(s, h, offset):
                x, y, z = skin(s, t, side)
                return (x + side * offset, y + h, z)

            batch.quad(
                [edge(a, 0, proud), edge(b, 0, proud), edge(b, height, proud), edge(a, height, proud)], region
            )
            batch.quad(
                [edge(a, height, 0), edge(a, height, proud), edge(b, height, proud), edge(b, height, 0)],
                region,
            )


def distance_hull(h, glass):
    stations = (-1, -0.77, -0.44, -0.1, 0.35, 0.63, 0.83, 0.94, 1)
    bands = (
        (0, "pitch"),
        (0.27, "pitch"),
        (0.50, "oak"),
        (0.67, "oak"),
        (0.74, "pitch"),
        (0.80, "gilt"),
        (0.96, "blue"),
        (1, "oak"),
    )
    for a, b in zip(stations, stations[1:]):
        for (lo, _), (hi, region) in zip(bands, bands[1:]):
            for side in (-1, 1):
                h.quad([skin(a, lo, side), skin(b, lo, side), skin(b, hi, side), skin(a, hi, side)], region)
        h.quad([skin(a, 1, -1), skin(b, 1, -1), skin(b, 1, 1), skin(a, 1, 1)], "deck")
    for s in (-1, 1):
        for (lo, _), (hi, region) in zip(bands, bands[1:]):
            h.quad([skin(s, lo, -1), skin(s, lo, 1), skin(s, hi, 1), skin(s, hi, -1)], region)
    for x in (-1.84, 0, 1.84):
        corners = [
            transom(x + dx, y) + Vector((0, 0, -0.17))
            for dx, y in ((-0.69, 3.14), (0.69, 3.14), (0.69, 4.30), (-0.69, 4.30))
        ]
        glass.quad(corners, "gilt")
    for y in (3.0, 4.5):
        h.rod(transom(-2.87, y), transom(2.87, y), 0.11, "gilt", sides=4)
    for x in (-1.0, 1.0):
        h.box((x, 4.48, -11.4), (1.6, 1.03, 1.8), "bale")
    h.rod((0, -2.5, 12.25), (0, 4.16, 15.10), 0.21, "oak", tip=0.15, sides=4)


def hull(h, glass, lod, kind):
    hero = kind == "hero-merchant"
    coaster = kind == "lateen-coaster"
    lamps = {
        f"lantern{label}": (x, sheer(-1) + 1.08, -14.90)
        for x, label in ((-2.70, "Port"), (2.70, "Starboard"))
    }
    if lod == 2:
        distance_hull(h, glass)
        for x, y, z in lamps.values():
            glass.rod((x, y - 0.25, z), (x, y + 0.24, z), 0.23, "gilt", sides=4)
        return lamps
    rng = Random(620)
    sections = (42, 15 if kind == "three-mast-trader" else 18)[lod]
    ss = [-1 + 2 * j / sections for j in range(sections + 1)]
    rows = (24, 16, 10)[lod]
    for side in (-1, 1):
        for k in range(rows):
            t0, t1 = k / rows, (k + 1) / rows
            region = ("umber" if coaster else "blue") if 0.69 < t0 < 0.81 else "pitch" if t0 < 0.28 else "oak"
            h.tint = (0.74 + 0.23 * rng.random()) * (0.63 if t0 < 0.35 else 1)
            for s0, s1 in zip(ss, ss[1:]):
                pts = [skin(s0, t0, side), skin(s1, t0, side), skin(s1, t1, side), skin(s0, t1, side)]
                # Light catches the raised upper lip of each run of planking.
                coords = [
                    uv(region, ((s + 1) * 0.5 * 0.77 + 0.011 * (k % 13)), v)
                    for s, v in ((s0, 0.02), (s1, 0.02), (s1, 0.98), (s0, 0.98))
                ]
                if side > 0:
                    pts.reverse()
                    coords.reverse()
                h.face([h.vertex(p) for p in pts], coords)
    h.tint = 1
    trim(h, ss, 0.54, 0.17, 0.13, "pitch")
    trim(h, ss, 0.69, 0.19, 0.15, "pitch")
    trim(h, ss, 0.72, 0.07, 0.17, "gilt")
    trim(h, ss, 0.84, 0.14, 0.12, "oak")
    trim(h, ss, 0.986, 0.12, 0.10, "gilt")
    # Close both ends and the keel.
    for s in (-1, 1):
        for k in range(rows):
            t0, t1 = k / rows, (k + 1) / rows
            h.quad(
                [skin(s, t0, -1), skin(s, t0, 1), skin(s, t1, 1), skin(s, t1, -1)],
                "oak" if t0 > 0.3 else "pitch",
            )
    for s0, s1 in zip(ss, ss[1:]):
        h.quad([skin(s0, 0, -1), skin(s0, 0, 1), skin(s1, 0, 1), skin(s1, 0, -1)], "pitch")

    # Deck boards follow the crown of the beam and narrow gradually into the bow.
    lanes = (22, 8)[lod]
    for lane in range(lanes):
        h.tint = rng.uniform(0.78, 1)
        for a, b in zip(ss, ss[1:]):
            points = []
            for s, v in ((a, lane), (b, lane), (b, lane + 1), (a, lane + 1)):
                f = 2 * v / lanes - 1
                points.append((skin(s, 1, 1)[0] * f, deck(s) + 0.12 * (1 - f * f), 15 * s))
            h.quad(
                points,
                "deck",
                ((a + 1) * 0.38 + 0.015 * (lane % 9), 0, (b + 1) * 0.38 + 0.015 * (lane % 9), 1),
            )
    h.tint = 1
    for side in (-1, 1):
        for a, b in zip(ss, ss[1:]):
            h.quad(
                [
                    skin(a, 1, side),
                    skin(b, 1, side),
                    (skin(b, 1, side)[0] * 0.97, deck(b), 15 * b),
                    (skin(a, 1, side)[0] * 0.97, deck(a), 15 * a),
                ],
                "oak",
            )
        for lo, hi in ((-1, -0.51), (0.77, 0.98)):
            pts = []
            for i in range((10, 7, 4)[lod]):
                s = lo + (hi - lo) * i / ((10, 7, 4)[lod] - 1)
                x, y, z = skin(s, 1, side)
                p = (x, y + 0.56, z)
                h.rod((x, y, z), p, 0.065, "oak", tip=0.05, sides=5)
                if lod == 0:
                    h.rod((x, y + 0.16, z), (x, y + 0.39, z), 0.086, "gilt", tip=0.052, sides=6)
                pts.append(p)
            h.chain(pts, 0.084, "oak")
    if lod == 0:
        deck_fittings(h)
    stern(h, glass, lod, coaster)
    # Rudder, sternpost and stem run down through the design waterline.
    h.rod((0, -2.45, -12.1), (0, 4.0, -14.77), 0.26, "pitch", tip=0.20)
    h.quad(
        [(-0.18, -2.33, -12.25), (-0.18, -2.28, -14.2), (-0.18, 2.73, -15.24), (-0.18, 2.75, -14.38)], "oak"
    )
    h.rod((0, -2.45, 12.25), (0, 4.16, 15.10), 0.22, "oak", tip=0.16)
    for side in (-1, 1):
        for g in (0, 0.5):
            h.chain(
                [
                    (skin(s, 0.77, side)[0], skin(s, 0.77, side)[1] + g, skin(s, 0.77, side)[2])
                    for s in (0.77, 0.83, 0.89)
                ]
                + [(side * 0.60, 3.45 + g, 15.60), (side * 0.24, 4.1 + g, 16.9)],
                0.083,
                "gilt",
            )

    # The companionway and square grated hatches cast a compact shadow on deck.
    for z in (-3.15, 3.1):
        y = deck(z / 15) + 0.15
        h.box((0, y, z), (2.3, 0.22, 2.1), "pitch")
        for x in (-1.09, 1.09):
            h.box((x, y + 0.14, z), (0.14, 0.16, 2.12), "deck")
        if lod < 2:
            for i in range(9):
                h.box((-0.92 + i * 0.23, y + 0.14, z), (0.077, 0.082, 1.97), "oak")
            for i in range(7):
                h.box((0, y + 0.15, z - 0.86 + i * 0.28), (2.05, 0.08, 0.066), "oak")
    cargo(h, lod)
    if hero and lod == 0:
        # Wheel in the after well, hoops and eight turned spokes.
        y, z = deck(-0.60) + 0.94, -9.0
        h.box((0, y - 0.48, z), (0.25, 0.97, 0.29), "oak")
        ring = [(0.61 * cos(tau * i / 16), y + 0.61 * sin(tau * i / 16), z) for i in range(17)]
        h.chain(ring, 0.065, "deck")
        for i in range(8):
            h.rod((0, y, z), (0.82 * cos(i * pi / 4), y + 0.82 * sin(i * pi / 4), z), 0.044, "gilt")
    return lamps


def transom(x, y):
    # Raked transom with a crowned gallery; the fascia stands off the hull planking.
    return Vector((x, y + 0.18 * (1 - (x / 3.2) ** 2), -14.43 - 0.40 * (y - 3.1) + 0.14 * (x / 3.2) ** 2))


def stern(h, glass, lod, coaster):
    # Teal carved stern board, three glazed bays, panelled lower apron.
    def panel(x0, x1, y0, y1, mat, offset=0, batch=None):
        pts = [transom(x, y) + Vector((0, 0, -offset)) for x, y in ((x0, y0), (x1, y0), (x1, y1), (x0, y1))]
        (batch or h).quad(pts, mat)

    panel(-3.04, 3.04, 2.83, 5.00, "umber" if coaster else "blue", 0.06)
    for y, r, mat in (
        (2.86, 0.13, "oak"),
        (2.99, 0.052, "gilt"),
        (4.44, 0.095, "gilt"),
        (4.98, 0.12, "oak"),
        (5.08, 0.054, "gilt"),
    ):
        h.chain([transom(x, y) + Vector((0, 0, -0.17)) for x in (-3.12, -2, -1, 0, 1, 2, 3.12)], r, mat)
    for cx in (-1.42, 1.42) if coaster else (-1.86, 0, 1.86):
        w = 0.73
        panel(cx - w - 0.09, cx + w + 0.09, 3.04, 4.39, "pitch", 0.14)
        panel(cx - w, cx + w, 3.13, 4.30, "gilt", 0.20, glass)
        for x in (cx - w, cx + w):
            h.rod(
                transom(x, 3.10) + Vector((0, 0, -0.24)),
                transom(x, 4.36) + Vector((0, 0, -0.24)),
                0.062,
                "gilt",
            )
        for i in range(1, 4 if lod < 2 else 2):
            x = cx - w + 2 * w * i / (4 if lod < 2 else 2)
            h.rod(
                transom(x, 3.13) + Vector((0, 0, -0.23)),
                transom(x, 4.30) + Vector((0, 0, -0.23)),
                0.030,
                "oak",
                sides=4,
            )
        for y in (3.53, 3.93):
            h.rod(
                transom(cx - w, y) + Vector((0, 0, -0.23)),
                transom(cx + w, y) + Vector((0, 0, -0.23)),
                0.036,
                "oak",
                sides=4,
            )
    for side in (-1, 1):
        # Gilded quarter knees and mirror-paired scrolls around the crest.
        h.chain(
            [
                transom(side * x, y) + Vector((0, 0, -0.22))
                for x, y in ((2.72, 2.84), (2.94, 3.19), (3.10, 4.58), (2.90, 4.91))
            ],
            0.106,
            "gilt",
        )
        if not coaster:
            count = 20 if lod == 0 else 8
            pts = [
                transom(side * (0.23 + 2.35 * j / count), 4.64 + 0.12 * sin(3 * j * pi / count))
                + Vector((0, 0, -0.19))
                for j in range(count + 1)
            ]
            h.chain(pts, 0.051, "gilt")
    if not coaster:
        for i in range(8):
            a = i * pi / 4
            h.rod(
                transom(0, 4.77) + Vector((0, 0, -0.24)),
                transom(0.36 * cos(a), 4.77 + 0.34 * sin(a)) + Vector((0, 0, -0.23)),
                0.077,
                "gilt",
                tip=0.009,
            )
    if not coaster:
        for side in (-1, 1):
            for a, b in ((-0.96, -0.91), (-0.895, -0.845)):

                def corner(s, t, proud=0.13):
                    x, y, z = skin(s, t, side)
                    return Vector((x + side * proud, y, z))

                corners = [corner(s, t) for s, t in ((a, 0.77), (b, 0.77), (b, 0.89), (a, 0.89))]
                glass.quad(corners, "gilt")
                h.chain([*corners, corners[0]], 0.064, "deck", sides=5 if lod == 0 else 4)
                for f in (0.35, 0.68) if lod == 0 else (0.50,):
                    s = a + (b - a) * f
                    h.rod(corner(s, 0.77, 0.15), corner(s, 0.89, 0.15), 0.026, "pitch", sides=4)
                h.rod(corner(a, 0.83, 0.15), corner(b, 0.83, 0.15), 0.030, "oak", sides=4)
    for x in (-2.70, 2.70):
        z = -14.9
        y = sheer(-1) + 1.08
        h.rod((x, y - 0.97, z), (x, y - 0.33, z), 0.092, "pitch", tip=0.07)
        h.rod((x, y - 0.38, z), (x, y - 0.25, z), 0.18, "gilt", tip=0.29, sides=6)
        glass.rod((x, y - 0.25, z), (x, y + 0.24, z), 0.22, "gilt", tip=0.26, sides=6)
        for j in range(6):
            a = j * tau / 6
            h.rod(
                (x + 0.227 * cos(a), y - 0.26, z + 0.227 * sin(a)),
                (x + 0.264 * cos(a), y + 0.25, z + 0.264 * sin(a)),
                0.03,
                "pitch",
                sides=4,
            )
        h.rod((x, y + 0.25, z), (x, y + 0.48, z), 0.31, "pitch", tip=0.08, sides=6)
        h.rod((x, y + 0.45, z), (x, y + 0.58, z), 0.082, "gilt", tip=0.03)
    h.chain([transom(x, 5.6) + Vector((0, 0, 0.39)) for x in (-2.92, -1.5, 0, 1.5, 2.92)], 0.086, "oak")
    for x in (-2.9, -2, -1, 0, 1, 2, 2.9):
        h.rod(transom(x, 5.05), transom(x, 5.6) + Vector((0, 0, 0.39)), 0.068, "gilt", tip=0.051)


def cargo(h, lod):
    for x, z, w, d, height, bale in [
        (-1.45, -11.65, 1.53, 1.65, 1.0, True),
        (0.14, -12.0, 1.53, 1.58, 1.2, True),
        (1.58, -10.65, 1.12, 1.47, 0.90, False),
        (-1.25, -9.6, 1.45, 1.39, 0.83, False),
        (1.78, 0.74, 1.02, 1.55, 1.07, True),
        (-1.8, 1.13, 1.10, 1.23, 0.86, False),
    ]:
        base = deck(z / 15) + 0.10
        y = base + height * 0.5
        if bale:
            rings = []
            for t, full in ((0, 0.84), (0.17, 0.99), (0.73, 1), (0.95, 0.90), (1, 0.73)):
                rings.append(
                    [
                        (x + a * w * full / 2, base + height * t, z + b * d * full / 2)
                        for a, b in (
                            (-0.85, -1),
                            (0.85, -1),
                            (1, -0.8),
                            (1, 0.8),
                            (0.85, 1),
                            (-0.85, 1),
                            (-1, 0.8),
                            (-1, -0.8),
                        )
                    ]
                )
            for lo, hi in zip(rings, rings[1:]):
                for i in range(8):
                    j = (i + 1) % 8
                    h.quad([lo[i], hi[i], hi[j], lo[j]], "bale")
            h.face(
                [h.vertex(p) for p in rings[-1]],
                [uv("bale", (p[0] - x) / w + 0.5, (p[2] - z) / d + 0.5) for p in rings[-1]],
            )
            for f in (-0.26, 0.26):
                h.chain(
                    [
                        (x + w * f, base + height * t, z + d * k)
                        for t, k in (
                            (0.05, -0.44),
                            (0.22, -0.505),
                            (0.77, -0.505),
                            (0.99, -0.40),
                            (1.01, 0),
                            (0.99, 0.40),
                            (0.77, 0.505),
                            (0.20, 0.505),
                        )
                    ],
                    0.043,
                    "cord",
                )
        else:
            h.box((x, y, z), (w, height, d), "oak")
            for end in (-1, 1):
                for band in (-1, 1):
                    h.box((x + end * w * 0.40, y, z + band * d * 0.51), (0.11, height, 0.056), "deck")
                if lod == 0:
                    h.rod(
                        (x - w * 0.41, base + 0.14, z + end * d * 0.52),
                        (x + w * 0.41, base + height - 0.08, z + end * d * 0.52),
                        0.06,
                        "deck",
                        sides=4,
                    )


def deck_fittings(h):
    # Short rounded companion hood, ladder, working capstan, coils and belaying pins.
    z = -7.65
    y = deck(z / 15) + 0.09
    h.box((0.68, y + 0.34, z), (1.37, 0.68, 1.25), "blue")
    h.box((0.68, y + 0.72, z), (1.55, 0.14, 1.46), "deck")
    for x in (0.12, 1.26):
        h.rod((x, y + 0.73, z + 0.51), (x, y - 0.02, z + 1.23), 0.065, "oak")
    for i in range(4):
        h.box((0.69, y + 0.15 + i * 0.16, z + 1.10 - i * 0.15), (1.18, 0.065, 0.17), "deck")
    z = 10.60
    y = deck(z / 15) + 0.14
    for low, high, r, tip, mat in (
        (0, 0.17, 0.50, 0.42, "pitch"),
        (0.17, 0.55, 0.37, 0.31, "oak"),
        (0.55, 0.79, 0.38, 0.48, "deck"),
        (0.79, 0.88, 0.48, 0.45, "pitch"),
    ):
        h.rod((0, y + low, z), (0, y + high, z), r, mat, tip=tip, sides=10)
    for side in (-1, 1):
        for z in (-6.2, 5.4):
            x = side * 2.7
            y = deck(z / 15) + 0.17
            for ring in range(3):
                pts = [
                    (
                        x + (0.30 + 0.059 * ring) * cos(j * pi / 9),
                        y + 0.025 * ring,
                        z + (0.48 + 0.064 * ring) * sin(j * pi / 9),
                    )
                    for j in range(19)
                ]
                h.chain(pts, 0.036, "cord", sides=4)
            h.box((side * 3.23, y + 0.49, z), (0.23, 0.095, 1.38), "deck")
            for j in range(5):
                zz = z - 0.51 + j * 0.25
                h.rod(
                    (side * 3.23, y + 0.29, zz), (side * 3.23, y + 0.67, zz), 0.048, "oak", tip=0.069, sides=6
                )
        for z in range(-10, 11, 2):
            s = z / 15
            x, y, zz = skin(s, 0.795, side)
            h.box((x + side * 0.047, y, zz), (0.085, 0.18, 0.36), "pitch")
            h.rod((x + side * 0.08, y - 0.18, zz), (x + side * 0.13, y - 0.18, zz), 0.048, "gilt", sides=6)
