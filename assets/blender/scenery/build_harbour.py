"""Build the reusable one-atlas harbour kit. Blender units are metres, Z is up."""

import json
import math
import sys
from pathlib import Path
import bpy
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).parent))
from harbour_paint import MATERIALS, paint

OUT = Path(sys.argv[sys.argv.index("--") + 1])
OUT.mkdir(parents=True, exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
paint(OUT / "harbour-paint.png")


class Form:
    def __init__(self, lod, kind):
        self.lod = lod
        self.foundation = kind in ("white-house", "ochre-house", "long-house", "warehouse", "watchtower", "chapel", "terrace")
        self.grade = -2.1 if kind == "terrace" else -0.20
        self.colours = []
        self.points, self.faces, self.uv = [], [], []

    def face(self, points, pigment, uv=None):
        n = len(points)
        masonry = self.foundation and pigment in ("rubble", "ashlar", "lime", "ochre")
        if masonry and uv is None and n == 4 and points[0][2] == points[1][2] and points[2][2] == points[3][2]:
            lo, hi = points[0][2], points[3][2]
            # Split at the ends of the contact wash so a tall plaster wall stays pale above the cellar.
            cuts = [0] + [(z - lo) / (hi - lo) for z in (self.grade, self.grade + 2.1) if lo < z < hi] + [1]
            if len(cuts) > 2:
                for a, b in zip(cuts, cuts[1:]):
                    v = [Vector(p) for p in points]
                    band = [v[0].lerp(v[3], a), v[1].lerp(v[2], a), v[1].lerp(v[2], b), v[0].lerp(v[3], b)]
                    self.face(band, pigment, [(0, a), (1, a), (1, b), (0, b)])
                return
        for p in points:
            contact = max(0, min(1, (self.grade + 2.1 - p[2]) / 2.1)) if masonry else 0
            self.colours.append((1 - .30 * contact, 1 - .32 * contact, 1 - .34 * contact, 1))
        i = len(self.points)
        self.points.extend(points)
        self.faces.append(tuple(range(i, i + n)))
        tile = MATERIALS.index(pigment)
        if uv is None:
            uv = (
                [(0, 0), (1, 0), (1, 1), (0, 1)]
                if n == 4
                else [
                    (
                        0.5 + 0.49 * math.cos(2 * math.pi * j / n),
                        0.5 + 0.49 * math.sin(2 * math.pi * j / n),
                    )
                    for j in range(n)
                ]
            )
        self.uv.extend(
            [
                (
                    (tile % 4 + 0.03 + 0.94 * u) / 4,
                    (3 - tile // 4 + 0.03 + 0.94 * v) / 4,
                )
                for u, v in uv
            ]
        )

    def rings(self, loops, pigment, cap=True):
        for a, b in zip(loops, loops[1:]):
            for j in range(len(a)):
                k = (j + 1) % len(a)
                self.face([a[j], a[k], b[k], b[j]], pigment)
        if cap:
            self.face(loops[-1], pigment)

    def box(self, x, y, z, w, d, h, pigment):
        def rim(alt):
            return [
                (x + u * w / 2, y + v * d / 2, alt)
                for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))
            ]

        self.rings([rim(z), rim(z + h)], pigment)

    def spindle(self, x, y, profile, sides, pigment, phase=0):
        self.rings(
            [
                [
                    (
                        x + r * math.cos(phase + j * math.tau / sides),
                        y + r * math.sin(phase + j * math.tau / sides),
                        z,
                    )
                    for j in range(sides)
                ]
                for z, r in profile
            ],
            pigment,
        )

    def spar(self, a, b, r, pigment, sides=5):
        a, b = Vector(a), Vector(b)
        axis = (b - a).normalized()
        u = axis.cross(Vector((0.38, 0.79, 0.18))).normalized()
        v = axis.cross(u)
        self.rings(
            [
                [
                    tuple(
                        p
                        + r
                        * (
                            math.cos(j * math.tau / sides) * u
                            + math.sin(j * math.tau / sides) * v
                        )
                    )
                    for j in range(sides)
                ]
                for p in (a, b)
            ],
            pigment,
        )

    def save(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.points, [], self.faces)
        mesh.update()
        colours = mesh.color_attributes.new(name="Contact", type="BYTE_COLOR", domain="POINT")
        for i, tint in enumerate(self.colours):
            colours.data[i].color = tint
        uv = mesh.uv_layers.new(name="Paint")
        for p in mesh.polygons:
            for j in p.loop_indices:
                uv.data[j].uv = self.uv[mesh.loops[j].vertex_index]
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)


def roof(f, x, y, z, w, d, pitch, pigment):
    # Hipped roof with overhanging eave and a rolled ridge.
    a, b, c, e = [
        (x + i * w / 2, y + j * d / 2, z)
        for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))
    ]
    l = (x - w * 0.31, y, z + pitch)
    r = (x + w * 0.31, y, z + pitch)
    for face in [[a, b, r, l], [b, c, r], [c, e, l, r], [e, a, l]]:
        f.face(face, pigment)
    if f.lod == 0:
        f.spar(l, r, 0.14, pigment, 6)


def window(f, x, y, z, w=1.05, h=1.55, sign=1, shutters=True):
    f.box(x, y, z, w + 0.33, 0.15, h + 0.32, "ashlar")
    f.box(x, y + sign * 0.12, z + 0.14, w, 0.12, h, "glass")
    if shutters and f.lod == 0:
        for i in (-1, 1):
            f.box(
                x + i * 0.76 * w,
                y + sign * 0.14,
                z + 0.15,
                0.46 * w,
                0.12,
                h,
                "shutters",
            )
        f.box(x, y + sign * 0.13, z - 0.10, w + 0.56, 0.4, 0.18, "lime")


def arch(f, x, y, z, width, height, sign):
    # A recessed semicircular opening with individually cut limestone voussoirs.
    rad = width * 0.5
    spring = z + height - rad
    ring = [
        (
            x + rad * math.cos(j * math.pi / 10),
            y,
            spring + rad * math.sin(j * math.pi / 10),
        )
        for j in range(11)
    ]
    face = [(x - rad, y, z), (x + rad, y, z)] + ring
    f.face(face if sign == -1 else face[::-1], "door")
    trim = 0.21
    for side in (-1, 1):
        f.box(
            x + side * (rad + trim / 2),
            y + 0.08 * sign,
            z,
            trim,
            0.24,
            height - rad,
            "ashlar",
        )
    for j in range(9):
        a, b = j * math.pi / 9, (j + 1) * math.pi / 9 - 0.016
        points = [
            (x + r * math.cos(t), y + 0.15 * sign, spring + r * math.sin(t))
            for r, t in [(rad, a), (rad + trim, a), (rad + trim, b), (rad, b)]
        ]
        f.face(points if sign == -1 else points[::-1], "ashlar")


def house(f, variant):
    w, d, h, pigment = [
        (9, 6.8, 5.5, "lime"),
        (7.5, 6.1, 7.2, "ochre"),
        (11, 7, 5.9, "ochre"),
        (15, 8.5, 6.2, "rubble"),
    ][variant]
    f.box(0, 0, -6, w + 0.4, d + 0.45, 6.65, "rubble")
    f.box(0, 0, 0.62, w, d, h - 0.62, pigment)
    f.box(0, 0, h - 0.23, w + 0.46, d + 0.45, 0.29, "ashlar")
    roof(
        f,
        0,
        0,
        h + 0.04,
        w + 0.88,
        d + 0.82,
        d * 0.32,
        "oldtile" if variant in (1, 3) else "pantile",
    )
    if variant in (0, 1, 3):
        # Attached lean-to gives an asymmetric mass to the fishermen’s houses and bonded store.
        ex = -w * 0.49 if variant != 1 else w * 0.49
        ey = d * 0.29
        ew, ed = (w * 0.60, d * 0.84)
        eh = h * 0.65
        f.box(ex, ey, -5, ew, ed, 5.55, "rubble")
        f.box(ex, ey, 0.55, ew, ed, eh - 0.55, "lime" if variant == 1 else "ochre")
        roof(f, ex, ey, eh, ew + 0.55, ed + 0.57, 1.34, "oldtile")
        if f.lod < 2:
            arch(f, ex, ey + ed / 2 + 0.03, 0.55, 1.22, 2.4, 1)
    if f.lod == 2:
        return
    for side in (-1, 1):
        y = side * d / 2
        for frac in (-0.31, 0, 0.31):
            window(f, w * frac, y, h - 2.22, sign=side, shutters=variant != 3)
        arch(
            f,
            -w * 0.18,
            y + 0.14 * side,
            0.62,
            2.5 if variant == 3 else 1.5,
            2.85,
            side,
        )
        if variant == 3:
            arch(f, w * 0.25, y + 0.14 * side, 0.62, 2.5, 2.85, side)
        if f.lod == 0:
            f.box(
                -w * 0.18,
                y + 0.17 * side,
                3.18,
                2.9 if variant == 3 else 1.85,
                0.30,
                0.22,
                "ashlar",
            )
            for end in (-1, 1):
                f.box(
                    end * (w / 2 + 0.03),
                    side * d * 0.24,
                    h - 2.15,
                    0.16,
                    1.05,
                    1.48,
                    "glass",
                )
    f.box(w * 0.27, -d * 0.20, h + 0.48, 0.87, 0.9, 2.25, "lime")
    f.box(w * 0.27, -d * 0.20, h + 2.7, 1.12, 1.14, 0.28, "oldtile")
    if variant == 2 and f.lod == 0:
        # A shaded loggia with three square limestone pillars, beam rail and vine planter.
        f.box(0.2, d * 0.58, 2.97, w * 0.76, 2.16, 0.33, "ashlar")
        for x in (-w * 0.32, 0, w * 0.32):
            f.box(x, d * 0.72, -0.9, 0.35, 0.4, 3.98, "rubble")
            f.box(x, d * 0.72, 3.3, 0.19, 0.19, 1.04, "boards")
        f.box(0, d * 0.72, 4.27, w * 0.70, 0.14, 0.12, "boards")
        f.box(w * 0.2, d * 0.68, 3.3, 1.8, 0.46, 0.41, "oldtile")
        f.spindle(
            w * 0.2, d * 0.68, [(3.63, 0.32), (3.88, 0.59), (4.15, 0.22)], 7, "leaves"
        )
    if variant in (0, 2) and f.lod == 0:
        sy = 1
        y = d / 2
        f.face(
            [(-3, y, 3.7), (-3, y + 1.9, 3.05), (1.2, y + 1.9, 3.05), (1.2, y, 3.7)],
            "canvas",
        )
        for x in (-2.9, 1.1):
            f.spar((x, y + 1.8, 0.65), (x, y + 1.8, 3.1), 0.065, "boards")


def chapel(f):
    house(f, 0)
    x, y = 4.8, 2.0
    f.box(x, y, -4, 4.0, 4.1, 16.3, "lime")
    if f.lod < 2:
        for side in (-1, 1):
            window(f, x, y + side * 2.08, 8.2, 0.62, 1.65, sign=side, shutters=False)
    for z in (7.5, 11.8):
        f.box(x, y, z, 4.5, 4.55, 0.48, "ashlar")
    for a in (-1, 1):
        for b in (-1, 1):
            f.box(x + a * 1.52, y + b * 1.52, 12.25, 0.78, 0.78, 3.95, "ochre")
    f.spindle(
        x, y, [(12.6, 0.81), (12.95, 0.72), (13.7, 0.48), (13.95, 0.26)], 8, "iron"
    )
    f.box(x, y, 15.92, 4.56, 4.56, 0.55, "ashlar")
    f.spindle(
        x,
        y,
        [(16.46, 2.99), (16.86, 2.63), (18.3, 1.72), (19.65, 0.32)],
        8,
        "pantile",
        math.pi / 8,
    )
    f.spar((x, y, 19.5), (x, y, 21.5), 0.11, "iron")
    f.spar((x - 0.59, y, 20.8), (x + 0.59, y, 20.8), 0.095, "iron")


def tower(f):
    n = (18, 12, 8)[f.lod]
    f.spindle(
        0,
        0,
        [(-6, 6.7), (1, 6.7), (5, 5.35), (13.9, 4.76), (15.0, 5.54), (16.7, 5.54)],
        n,
        "rubble",
    )
    for z, r in [(4.8, 5.65), (14.6, 5.5), (16.65, 5.68)]:
        f.spindle(0, 0, [(z, r), (z + 0.38, r)], n, "ashlar")
    for j in range(10):
        a = j * math.tau / 10
        f.box(5.0 * math.cos(a), 5.0 * math.sin(a), 17, 1.68, 1.45, 1.25, "ashlar")
    f.box(0, 0, 16.95, 4.1, 3.9, 2.3, "ochre")
    roof(f, 0, 0, 19.2, 4.8, 4.6, 1.5, "oldtile")
    if f.lod < 2:
        for a in range(8):
            t = a * math.tau / 8
            f.box(
                4.97 * math.cos(t), 4.97 * math.sin(t), 10.4, 0.63, 0.64, 1.7, "shade"
            )


def terrace(f):
    def rim(half, z):
        return [(u * half, v * half, z) for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))]

    # One exposed coping surface, with a returned lip over the uncapped rubble wall.
    shoulder = rim(0.4925, -0.3)
    f.rings([rim(0.4925, -8), shoulder], "rubble", cap=False)
    f.rings([shoulder, rim(0.5, -0.3), rim(0.5, 0)], "ashlar")


def quay(f, spec):
    # Tile the paving along the mole, drawing the ashlar course and rubble only on its perimeter.
    # The unparented glTF kit in the lab maps Blender -Y to inland (+Z).
    half = spec["width"] / 2
    end, start = spec["seawardEnd"], spec["inlandEnd"]
    yard = spec.get("yard")
    stations = {end + (start - end) * i / 8 for i in range(9)}
    widths = [-half, half]
    if yard:
        stations.update([yard["seawardEnd"], yard["inlandEnd"]])
        widths = [-yard["width"] / 2, -half, half, yard["width"] / 2]
    stations = sorted(stations)
    perimeter = set()
    for a, b in zip(stations, stations[1:]):
        for left, right in zip(widths, widths[1:]):
            if abs((left + right) / 2) > half and not (
                yard and yard["seawardEnd"] <= a < yard["inlandEnd"]
            ):
                continue
            corners = [(left, -b), (right, -b), (right, -a), (left, -a)]
            f.face([(x, y, 0) for x, y in corners], "ashlar")
            for u, v in zip(corners, corners[1:] + corners[:1]):
                if (v, u) in perimeter:
                    perimeter.remove((v, u))
                else:
                    perimeter.add((u, v))
    for u, v in sorted(perimeter):
        for low, high, pigment in [(-8, -0.30, "rubble"), (-0.30, 0, "ashlar")]:
            f.face([(*u, low), (*v, low), (*v, high), (*u, high)], pigment)


def jetty(f):
    # One six-metre bent, with external rubbing piles, diagonal bracing and mooring heads.
    f.box(0, 0, -0.46, 5.4, 5.96, 0.46, "boards")
    for x in (-2.42, 2.42):
        f.box(x, 0, -0.86, 0.42, 5.94, 0.40, "boards")
        for y in (-2.4,):
            f.spindle(x, y, [(-18, 0.30), (0.55, 0.29), (0.73, 0.38)], 6, "boards")
            if f.lod == 0:
                f.spindle(x, y, [(0.20, 0.32), (0.38, 0.32)], 6, "iron")
        if f.lod < 2:
            f.spar((x, -2.4, -3.3), (x, 2.9, -0.60), 0.18, "boards")


def skiff(f):
    # Sheered stem/stern, open cockpit, painted strakes and thwart seats.
    loops = []
    for z, width in [(0, 0.18), (0.37, 0.72), (0.91, 1)]:
        loops.append(
            [
                (x * width, y, z + abs(y / 3.5) ** 2 * 0.54)
                for x, y in [
                    (0, -3.6),
                    (0.87, -2.5),
                    (1.12, -0.7),
                    (1.06, 1.5),
                    (0.64, 2.8),
                    (0, 3.55),
                    (-0.64, 2.8),
                    (-1.06, 1.5),
                    (-1.12, -0.7),
                    (-0.87, -2.5),
                ]
            ]
        )
    f.rings(loops, "boat", False)
    inner = [(x * 0.82, y * 0.87, z - 0.08) for x, y, z in loops[-1]]
    f.rings([loops[-1], inner], "ochre", False)
    f.rings([inner, [(x * 0.65, y * 0.88, z - 0.47) for x, y, z in inner]], "boards")
    for y in (-1.6, 0.2, 1.6):
        f.box(0, y, 0.76, 1.77, 0.32, 0.13, "ashlar")


def nets(f):
    for x in (-3, 0, 3):
        f.spar((x, 0, -1), (x, 0.16, 3.4), 0.11, "boards")
    for row in range(5):
        h = 0.68 + 0.56 * row
        for a, b in [(-3, 0), (0, 3)]:
            f.spar((a, 0.1, h + 0.17), ((a + b) / 2, 0.22, h - 0.13), 0.04, "canvas")
            f.spar(((a + b) / 2, 0.22, h - 0.13), (b, 0.1, h + 0.17), 0.04, "canvas")
    for i in range(-5, 6):
        x = i * 0.5
        f.spar((x - 0.28, 0.14, 0.56), (x + 0.42, 0.17, 3.03), 0.045, "boards")


def cypress(f):
    f.spindle(0, 0, [(-1, 0.35), (2.5, 0.23)], 6, "boards")
    loops = []
    for i, (z, r) in enumerate(
        [
            (1.1, 0.35),
            (1.6, 1.15),
            (2.7, 1.41),
            (4.3, 1.31),
            (5.5, 1.05),
            (6.9, 0.64),
            (8.2, 0.11),
        ]
    ):
        loops.append(
            [
                (
                    0.13 * math.sin(i * 0.72)
                    + r * (1 + 0.11 * math.sin(j * 4 + i)) * math.cos(j * math.tau / 9),
                    r
                    * (0.92 + 0.11 * math.sin(j * 2 + i))
                    * math.sin(j * math.tau / 9),
                    z + 0.34 * math.sin(j * 4.2 + i),
                )
                for j in range(9)
            ]
        )
    f.rings(loops, "leaves")


def salt(f):
    for x, y, r in [(0, 0, 3.3), (3.25, 0.6, 2.2), (-2.2, 1.2, 1.85)]:
        f.spindle(
            x,
            y,
            [(-0.23, r), (0.34, r * 0.97), (r * 0.57, r * 0.50), (r * 0.81, 0.38)],
            9,
            "salt",
            x,
        )


def gull(f):
    for x, y, profile, mat in [
        (0, 0, [(0.09, 0.12), (0.23, 0.24), (0.35, 0.15)], "lime"),
        (0, -0.21, [(0.25, 0.09), (0.37, 0.13), (0.44, 0.07)], "lime"),
    ]:
        f.spindle(x, y, profile, 6, mat)
    for s in (-1, 1):
        f.face(
            [(s * 0.2, -0.04, 0.29), (s * 0.07, -0.12, 0.34), (s * 0.13, 0.47, 0.23)],
            "iron",
        )
    f.spar((0, -0.25, 0.33), (0, -0.49, 0.31), 0.045, "ochre")


def lantern(f):
    f.spindle(
        0,
        0,
        [(-0.2, 0.8), (0.2, 0.82), (0.45, 0.5), (3.8, 0.36), (4.0, 0.62)],
        8,
        "rubble",
    )
    for a in range(4):
        t = a * math.pi / 2
        f.spar(
            (0.42 * math.cos(t), 0.42 * math.sin(t), 4),
            (0.42 * math.cos(t), 0.42 * math.sin(t), 5.25),
            0.06,
            "iron",
        )
    f.spindle(0, 0, [(5.24, 0.65), (5.39, 0.69), (5.92, 0.1)], 8, "iron")


def goods(f):
    for x, y, z in [(-1.3, 0, 0), (0.1, 0, 0), (-0.65, 0, 1.30)]:
        f.box(x, y, z, 1.34, 1.31, 1.30, "boards")
        for a in (-1, 1):
            f.spar(
                (x - 0.59, y + a * 0.68, z + 0.1),
                (x + 0.59, y + a * 0.68, z + 1.20),
                0.075,
                "ochre",
            )
    for x, y in [(1.48, 0.65), (1.6, -0.53)]:
        f.spindle(
            x,
            y,
            [(0, 0.41), (0.2, 0.48), (0.71, 0.55), (1.19, 0.47), (1.34, 0.42)],
            8,
            "boards",
        )
        for z, r in [(0.20, 0.49), (0.94, 0.53)]:
            f.spindle(x, y, [(z, r), (z + 0.1, r)], 8, "iron")


def crane(f):
    f.spindle(0, 0, [(0, 0.7), (0.4, 0.72), (0.55, 0.38), (6.1, 0.30)], 8, "boards")
    f.spar((0, 0, 5.75), (0, 4.6, 6.6), 0.24, "boards")
    f.spar((0, 0, 2.1), (0, 3.8, 6.45), 0.23, "boards")
    f.spar((0, 4.39, 6.52), (0, 4.39, 2.99), 0.055, "iron")
    f.box(0, 4.39, 1.85, 1.35, 1.24, 1.12, "boards")


parts = {
    "goods": goods,
    "crane": crane,
    "white-house": lambda f: house(f, 0),
    "ochre-house": lambda f: house(f, 1),
    "long-house": lambda f: house(f, 2),
    "warehouse": lambda f: house(f, 3),
    "chapel": chapel,
    "watchtower": tower,
    "terrace": terrace,
    "jetty": jetty,
    "skiff": skiff,
    "nets": nets,
    "cypress": cypress,
    "salt": salt,
    "perched-gull": gull,
    "lantern": lantern,
}
quay_plans = Path(__file__).resolve().parents[3] / "shared/data/world/harbour-quays.json"
quays = json.loads(quay_plans.read_text())
for spec in quays:
    f = Form(0, "quay")
    quay(f, spec)
    f.save(f"{spec['id']}-quay-0")

for name, build in parts.items():
    for lod in range(
        3
        if name
        in (
            "white-house",
            "ochre-house",
            "long-house",
            "warehouse",
            "chapel",
            "watchtower",
            "jetty",
        )
        else 1
    ):
        f = Form(lod, name)
        build(f)
        f.save(f"{name}-{lod}")
bpy.ops.export_scene.gltf(
    filepath=str(OUT / "harbour-kit.glb"),
    export_format="GLB",
    export_materials="NONE",
    export_vertex_color="ACTIVE",
    export_all_vertex_colors=True,
    export_animations=False,
    export_yup=True,
)
