"""Blender 5.2 headless. Build the original single-material silhouettes used for coastal instancing."""

import bpy
import math
import random
import sys
from pathlib import Path
from mathutils import Vector

OUT = Path(sys.argv[sys.argv.index("--") + 1])
bpy.ops.wm.read_factory_settings(use_empty=True)
rng = random.Random()
TAU = math.tau


def tint(rgb, value):
    return [min(1, max(0, c * value)) for c in rgb]


class Form:
    def __init__(self):
        self.vertices, self.faces, self.colours = [], [], []

    def vertex(self, point, rgb):
        index = len(self.vertices)
        self.vertices.append(point)
        self.colours.append(rgb)
        return index

    def rings(self, loops):
        for lo, hi in zip(loops, loops[1:]):
            for j in range(len(lo)):
                k = (j + 1) % len(lo)
                self.faces.extend([(lo[j], lo[k], hi[k]), (lo[j], hi[k], hi[j])])
        self.faces += [tuple(reversed(loops[0])), tuple(loops[-1])]

    def branch(self, nodes, radii, sides, bark):
        loops = []
        axis = (Vector(nodes[-1]) - Vector(nodes[0])).normalized()
        u = axis.cross(Vector((0.38, 0.88, 0.17))).normalized()
        v = axis.cross(u)
        for point, rad in zip(nodes, radii):
            loop = []
            for j in range(sides):
                a = j * TAU / sides
                p = Vector(point) + rad * (math.cos(a) * u + math.sin(a) * v)
                loop.append(self.vertex(p, tint(bark, 0.85 + 0.25 * math.sin(a + 0.6))))
            loops.append(loop)
        self.rings(loops)

    def foliage(self, cx, cy, cz, rx, ry, rz, sides, rgb, profile=None):
        # Ring lobes share one underlying outline; they give the crown a ragged skirt
        # and a dark underside without cards, alpha sorting, or camera-facing geometry.
        if profile is None:
            profile = [
                (-0.66, 0.25),
                (-0.49, 0.79),
                (-0.16, 1),
                (0.34, 0.88),
                (0.7, 0.57),
                (0.89, 0.16),
            ]
        irregular = [rng.uniform(0.82, 1.18) for _ in range(sides)]
        phase = rng.random() * TAU
        loops = []
        for height, radius in profile:
            loop = []
            for j in range(sides):
                a = phase + j * TAU / sides
                r = radius * irregular[j] * rng.uniform(0.90, 1.1)
                p = (
                    cx + rx * r * math.cos(a),
                    cy + ry * r * math.sin(a),
                    cz + rz * (height + rng.uniform(-0.12, 0.12)),
                )
                sun = 0.76 + 0.28 * height + 0.11 * math.cos(a - 0.4)
                loop.append(self.vertex(p, tint(rgb, sun * rng.uniform(0.80, 1.18))))
            loops.append(loop)
        self.rings(loops)

    def save(self, name):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.update()
        for f in mesh.polygons:
            f.use_smooth = True
        if name.startswith("talus-"):
            # Abraded flanks still roll into the light, with a broken plane along each ledge.
            mesh.set_sharp_from_angle(angle=math.radians(52))
        colour = mesh.color_attributes.new(name="Pigment", type="BYTE_COLOR", domain="POINT")
        for i, col in enumerate(self.colours):
            colour.data[i].color_srgb = (*col, 1)
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        return obj


def pine(form, far):
    if far:
        form.branch(
            [(0, 0, -0.8), (0.2, 0, 4.2), (0.35, 0.15, 8.5)],
            [0.44, 0.32, 0.15],
            5,
            (0.41, 0.295, 0.185),
        )
        for i in range(5):
            a = 2.4 * i
            bx, by = math.cos(a), math.sin(a)
            form.branch(
                [(0.2, 0, 4.3), (1.6 * bx, 1.6 * by, 6.0), (3.1 * bx, 3.1 * by, 8.0 + 0.45 * i)],
                [0.26, 0.19, 0.09],
                4,
                (0.44, 0.33, 0.23),
            )
            form.foliage(
                3.0 * math.cos(a),
                3.0 * math.sin(a),
                8.1 + 0.55 * i,
                3.0,
                2.6,
                1.9,
                7,
                (0.30 + 0.024 * i, 0.34 + 0.019 * i, 0.16),
                [(-0.65, 0.50), (-0.32, 1), (0.4, 0.86), (0.85, 0.18)],
            )
        return
    bark = (0.41, 0.295, 0.185)
    form.branch(
        [(0, 0, -0.8), (0.24, 0, 2.4), (0.05, -0.3, 4.9), (0.7, 0.15, 7.4)],
        [0.5, 0.36, 0.29, 0.16],
        5 if far else 8,
        bark,
    )
    for i in range(7):
        a = i * 2.39996 + 0.26
        dist = rng.uniform(2.1, 4.1)
        x, y = math.cos(a) * dist, math.sin(a) * dist
        z = rng.uniform(7.7, 9.3) + (0.3 if dist < 3 else 0)
        form.branch(
            [(0.2, -0.12, 4.1 + i % 3 * 0.65), (x * 0.55, y * 0.55, z - 2), (x, y, z)],
            [0.24, 0.15, 0.06],
            4 if far else 6,
            bark,
        )
        form.foliage(
            x,
            y,
            z,
            2.6,
            2.35,
            1.8,
            7 if far else 12,
            tint((0.265, 0.33, 0.13), rng.uniform(0.84, 1.18)),
        )
        if not far:
            for j in range(2):
                angle = a + j * 2
                form.foliage(
                    x + 1.5 * math.cos(angle),
                    y + 1.4 * math.sin(angle),
                    z + 0.23,
                    1.5,
                    1.45,
                    1.18,
                    7,
                    tint((0.31, 0.375, 0.145), rng.uniform(0.88, 1.13)),
                )
    form.foliage(0.2, 0.2, 9.6, 3.8, 3.1, 1.65, 7 if far else 13, (0.31, 0.38, 0.15))


def cypress(form, far):
    form.branch([(0, 0, -0.6), (0.07, 0, 6)], [0.24, 0.12], 5, (0.35, 0.27, 0.19))
    form.foliage(
        0,
        0,
        6.6,
        1.38,
        1.17,
        6.3,
        7 if far else 12,
        (0.18, 0.275, 0.185),
        [
            (-0.93, 0.18),
            (-0.85, 0.56),
            (-0.62, 0.92),
            (-0.3, 1),
            (0.15, 0.83),
            (0.6, 0.44),
            (1, 0.045),
        ],
    )
    if not far:
        for i in range(11):
            a = 2.4 * i
            h = 2 + i * 0.74
            r = 1 - 0.044 * h
            form.foliage(
                r * math.cos(a), r * math.sin(a), h, 0.62, 0.62, 1.7, 6, (0.215, 0.31, 0.175)
            )


def macchia(form, far):
    for i in range(2 if far else 10):
        a = i * 2.4
        r = rng.uniform(0.3, 2.4)
        form.foliage(
            math.cos(a) * r,
            math.sin(a) * r,
            0.48 + 0.4 / (1 + r),
            rng.uniform(0.9, 1.6),
            rng.uniform(0.9, 1.4),
            rng.uniform(0.7, 1.4),
            5 if far else 8,
            rng.choice([(0.39, 0.405, 0.165), (0.33, 0.37, 0.19), (0.43, 0.39, 0.17)]),
            [(-0.6, 0.6), (-0.1, 1), (0.6, 0.65)] if far else None,
        )
    if not far:
        for i in range(18):
            a = i * 2.4
            x, y = rng.uniform(0.6, 2.7) * math.cos(a), rng.uniform(0.6, 2.7) * math.sin(a)
            col = tint((0.58, 0.505, 0.29), rng.uniform(0.77, 1.1))
            ids = [
                form.vertex(p, col)
                for p in [
                    (x - 0.15, y - 0.06, 0),
                    (x + 0.15, y + 0.06, 0.05),
                    (x + 0.36, y + 0.16, rng.uniform(0.6, 1.3)),
                ]
            ]
            form.faces.append(tuple(ids))


def talus(form, far):
    for cx, cy, rx, ry, h in [
        (0, 0, 3.4, 2.2, 3.4),
        (-2.2, 1.1, 1.5, 1.2, 1.8),
        (2.6, -0.7, 1.2, 1.5, 1.15),
    ]:
        if far and cx != 0:
            continue
        n = 6 if far else 10
        outline = [rng.uniform(0.8, 1.15) for _ in range(n)]
        loops = []
        strike = rng.uniform(-0.65, 0.65)
        for j, (k, radius) in enumerate([(-0.50, 1.12), (0.13, 1.04), (0.64, 0.84), (0.96, 0.58)]):
            loop = []
            for i in range(n):
                a = TAU * i / n
                # One chipped shoulder faces across the bedding; the opposite flank stays continuous.
                cleave = max(0, math.cos(a - strike)) ** 2
                r = radius * outline[i] * (1 - (0.25 if j == 2 else 0.09 if j == 3 else 0) * cleave)
                dx, dy = rx * math.cos(a) * r, ry * math.sin(a) * r
                cut = max(0, 0.22 * dx + 0.12 * dy - 0.18)
                z = h * (k + rng.uniform(-0.055, 0.055)) + 0.19 * dx - 0.11 * dy
                if j >= 2:
                    z -= cut * (0.4 if j == 2 else 1.2)
                col = tint((0.63, 0.555, 0.445), (0.77, 0.90, 0.99, 1.09)[j] * rng.uniform(.93, 1.06))
                loop.append(form.vertex((cx + dx - 0.34 * k, cy + dy + 0.13 * k, z), col))
            loops.append(loop)
        form.rings(loops)


def olive(form, far):
    bark = (0.43, 0.395, 0.31)
    form.branch([(0, 0, -0.65), (-0.19, 0.11, 1.15), (0.27, 0.03, 2.45)],
                [0.61, 0.42, 0.26], 3 if far else 7, bark)
    # Broad upper caps catch sky light. Adjacent lobes overlap across the main fork.
    for i in range(3 if far else 6):
        a = i * (TAU / 3 if far else 2.39996) + 0.35
        dx, dy = math.cos(a), math.sin(a)
        r = (1.55 if far else 1.86) + 0.43 * (i % 3)
        tip = (r * dx, r * dy, 3.50 + 0.49 * (i % 3))
        crown = tint((0.52, 0.57, 0.46), rng.uniform(0.98, 1.11))
        if far:
            form.branch([(0.12, 0.03, 1.4), tip], [0.27, 0.12], 3, bark)
            form.foliage(*tip, 2.68, 2.34, 1.14, 5, crown,
                         [(-0.56, 0.75), (0.12, 1), (0.68, 0.65)])
        else:
            elbow = (dx * 1.12, dy * 0.99, 2.32 + 0.15 * (i % 2))
            form.branch([(0.17, 0.06, 1.4), elbow, tip], [0.31, 0.21, 0.10], 5, bark)
            for j in (-1, 1):
                bud = (tip[0] - j * .78 * dy, tip[1] + j * .78 * dx, tip[2] + .23 * j)
                form.foliage(*bud, 1.93, 1.56, 1.05, 7, crown,
                             [(-.72, .46), (-.29, .91), (.23, 1), (.77, .58)])


for kind, fn in [("pine", pine), ("cypress", cypress), ("macchia", macchia), ("talus", talus), ("olive", olive)]:
    for lod in (0, 1):
        rng.seed(938 + ["pine", "cypress", "macchia", "talus", "olive"].index(kind) * 101)
        f = Form()
        fn(f, lod == 1)
        o = f.save(f"{kind}-{lod}")
        print(
            o.name,
            len(o.data.vertices),
            "vertices",
            sum(len(p.vertices) - 2 for p in o.data.polygons),
            "triangles",
        )
OUT.parent.mkdir(exist_ok=True, parents=True)
bpy.ops.export_scene.gltf(
    filepath=str(OUT),
    export_format="GLB",
    export_vertex_color="ACTIVE",
    export_all_vertex_colors=True,
    export_materials="NONE",
    export_yup=True,
    export_animations=False,
)
