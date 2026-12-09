"""Deck stations and original miniature figures. Figure dimensions stay in metres on every hull."""

from math import cos, sin, tau
import bpy
import numpy as np
from hull import CAPSTAN_Z, deck_surface
from paint import brush, save_png
from shipyard import blender_point


def stations(kind, scale):
    sx, sy, sz = scale
    coaster = kind == "lateen-coaster"
    # x and z refer to the unscaled deck plan. Yaw is clockwise from the bow.
    places = [
        (
            "captain",
            0 if not coaster else 0.77,
            -9.48 if kind == "hero-merchant" else -6.30 if not coaster else -8.7,
            0,
        ),
        ("lookout", -1.02, 12.08 if not coaster else 11.6, -26),
        ("capstan", 0.82 / sx, CAPSTAN_Z[kind] - 0.44 / sz, 0),
        ("rail", -2.52, -7.25, -80),
    ]
    if not coaster:
        places += [
            ("capstan", -0.82 / sx, CAPSTAN_Z[kind] + 0.44 / sz, 180),
            ("rail", 2.48, 4.18, 76),
            ("rail", -2.55, 2.95, -66),
            ("watch", 2.10, -13.1, 142),
        ]
    if kind == "three-mast-trader":
        places += [("rail", 2.60, -8.60, 66), ("watch", -2.64, -13.15, -130)]
    result = []
    for job, x, z, yaw in places:
        y = deck_surface(x, z)
        dx = (deck_surface(x + 0.01, z) - deck_surface(x - 0.01, z)) * sy / (0.02 * sx)
        dz = (deck_surface(x, z + 0.01) - deck_surface(x, z - 0.01)) * sy / (0.02 * sz)
        result.append(
            dict(
                job=job,
                x=round(x * sx, 4),
                y=round(y * sy, 4),
                z=round(z * sz, 4),
                slopeX=round(dx, 5),
                slopeZ=round(dz, 5),
                yaw=yaw,
            )
        )
    return result


# Eight fabric/skin swatches per outfit, four outfits. Wide marks survive mip filtering.
CLOTH, BREECHES, SKIN, HAT, SCARF, SHOES, GOLD, WOOD = range(8)
PALETTES = [
    ["ded0a9", "465a68", "bb805e", "9a4940", "405970", "533e36", "c6a069", "9b7049"],
    ["d7c6a3", "766248", "996146", "324958", "b96341", "473b34", "ccb582", "9b7049"],
    ["96856b", "42515c", "85563f", "b99970", "854236", "704e3b", "ceb68a", "9b7049"],
    ["2c485b", "52463e", "c4926e", "392f30", "e2c89d", "493a31", "c8a05d", "996944"],
]


def capstan_deck(kind, scale):
    """Fit the crowned planks under the sweep of the handspike, in ship metres."""
    sx, sy, sz = scale
    z = CAPSTAN_Z[kind]
    y = deck_surface(0, z) * sy
    fore = deck_surface(0, z + 1 / sz) * sy
    aft = deck_surface(0, z - 1 / sz) * sy
    return dict(
        y=round(y, 5),
        slope=round((fore - aft) / 2, 5),
        crown=round(deck_surface(1 / sx, z) * sy - y, 5),
        sheer=round((fore + aft) / 2 - y, 5),
    )


def handspike(rig, bones, kind, scale, lod):
    sx, sy, sz = scale
    z = CAPSTAN_Z[kind]
    y = deck_surface(0, z) + 0.90 / sy
    pivot = (0, y, z)
    bones["Capstan"] = (pivot, (0, 1, 0))
    if lod < 2:
        rig.bone = "Capstan"
        rig.rod((-1.06 / sx, y, z), (1.06 / sx, y, z), 0.049, "deck", sides=5)
        rig.bone = None
    return {"capstan": pivot}


def material(directory):
    rng = np.random.default_rng(1763)
    atlas = np.zeros((256, 256, 3), dtype=np.uint8)
    v, u = np.mgrid[:64, :32]
    u, v = (u + 0.5) / 32, (v + 0.5) / 64
    for row, colors in enumerate(PALETTES):
        for col, value in enumerate(colors):
            base = np.array(list(bytes.fromhex(value)), dtype=float)
            pigment = 6 * brush(rng, u, v, 4, 8) + 3 * brush(rng, u, v, 12, 24)
            pigment += 8 * v - 5 + 2.5 * np.sin(23 * u + 7 * v)
            if col in (CLOTH, BREECHES):
                folds = np.sin(28 * u + 3 * np.sin(5 * v))
                pigment += 13 * (0.5 + 0.5 * folds) ** 6 - 16 * (0.5 - 0.5 * folds) ** 9
            field = base + pigment[:, :, None]
            if col == SKIN:
                # The upper half is a wrap for the head, with a warm cheek and shaded eye sockets.
                face_v = (v - 0.5) * 2

                def mark(cx, cy, width, height):
                    return np.exp(-(((u - cx) / width) ** 2) - ((face_v - cy) / height) ** 2)[:, :, None]

                # The cap sits at 1.61 m. Place the eyebrows below its brim.
                for eye in (0.214, 0.366):
                    field -= 84 * mark(eye, 0.514, 0.036, 0.038) + 60 * mark(eye, 0.57, 0.047, 0.032)
                    field += mark(eye, 0.35, 0.053, 0.08) * [9, -3, -5]
                field -= 57 * mark(0.29, 0.27, 0.055, 0.026)
            if col == CLOTH and row == 3:
                lapel = abs(u - 0.29) < (0.022 + 0.089 * v)
                field[lapel] = [159, 130, 87] + pigment[lapel, None]
                for h in (0.22, 0.42, 0.62):
                    button = ((u - 0.345) / 0.013) ** 2 + ((v - h) / 0.022) ** 2 < 1
                    field[button] = [211, 176, 99]
            if col == CLOTH and row == 1:
                field[(v * 7 % 1) < 0.27] *= [0.47, 0.58, 0.68]
            atlas[row * 64 : row * 64 + 64, col * 32 : col * 32 + 32] = np.clip(field, 0, 255)
    path = directory / "crew-cloth.png"
    save_png(path, atlas)
    mat = bpy.data.materials.new("Deck cloth")
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Roughness"].default_value = 0.96
    tex = mat.node_tree.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(str(path))
    tex.image.name = "crew-cloth"
    mat.node_tree.links.new(tex.outputs["Color"], shader.inputs["Base Color"])
    return mat


class Figure:
    """Tailored sectional lofts. Vertex ink channels carry the joint and its soft influence."""

    def __init__(self, simple):
        self.simple = simple
        self.vertices, self.faces, self.uvs, self.joints = [], [], [], []
        self.smooth = []

    def loft(self, rings, swatch, joint=0, sides=None, hat=False):
        sides = sides or (4 if self.simple else 6)
        if self.simple and len(rings) > 3:
            rings = [rings[0], rings[len(rings) // 2], rings[-1]]
        first = len(self.vertices)
        for cx, y, cz, rx, rz, weight in rings:
            for j in range(sides):
                a = tau * j / sides
                # A cocked brim: high on three sides with three projecting points.
                lobe = cos(3 * a) if hat else 0
                self.vertices.append(
                    blender_point(
                        (
                            cx + rx * cos(a) * (1 + 0.17 * lobe),
                            y + (0.047 * (1 - lobe) if hat else 0),
                            cz + rz * sin(a) * (1 + 0.17 * lobe),
                        )
                    )
                )
                self.joints.append((joint / 10, weight, 0, 1))

        def face(ids, coords, smooth=True):
            self.smooth.append(smooth and not self.simple)
            if swatch == SKIN:
                v0 = 0.5 if joint == 2 and len(rings) == 5 else 0
                coords = [(u, v0 + v * 0.5) for u, v in coords]
            if swatch == CLOTH and joint in (5, 6):
                # Coat sleeves take their blue from outside the waistcoat panel.
                coords = [(0.56 + 0.38 * u, v) for u, v in coords]
            self.faces.append(ids[::-1])
            self.uvs.extend(
                [((swatch + 0.08 + 0.84 * u) / 8, (0.06 + 0.88 * v) / 4) for u, v in coords[::-1]]
            )

        for i in range(len(rings) - 1):
            for j in range(sides):
                k = (j + 1) % sides
                lo = first + i * sides
                face(
                    (lo + j, lo + k, lo + k + sides, lo + j + sides),
                    (
                        (j / sides, i / (len(rings) - 1)),
                        ((j + 1) / sides, i / (len(rings) - 1)),
                        ((j + 1) / sides, (i + 1) / (len(rings) - 1)),
                        (j / sides, (i + 1) / (len(rings) - 1)),
                    ),
                )
        for i, order in ((0, reversed(range(sides))), (len(rings) - 1, range(sides))):
            ids = list(order)
            face(
                [first + i * sides + j for j in ids],
                [(0.5 + 0.4 * cos(tau * j / sides), 0.5 + 0.4 * sin(tau * j / sides)) for j in ids],
                False,
            )

    def rod(self, start, end, radius, swatch, joint, weights=(1, 1)):
        from mathutils import Vector

        a, b = Vector(start), Vector(end)
        axis = (b - a).normalized()
        u = axis.cross(Vector((0, 0, 1)) if abs(axis.z) < 0.9 else Vector((0, 1, 0))).normalized()
        v = axis.cross(u)
        first = len(self.vertices)
        for p, weight in zip((a, b), weights):
            for j in range(4):
                self.vertices.append(
                    blender_point(p + radius * (u * cos(j * tau / 4) + v * sin(j * tau / 4)))
                )
                self.joints.append((joint / 10, weight, 0, 1))
        for j in range(4):
            k = (j + 1) % 4
            self.smooth.append(joint in (3, 5, 6))
            self.faces.append([first + j, first + k, first + k + 4, first + j + 4])
            self.uvs.extend(
                [((swatch + u) / 8, v / 4) for u, v in ((0.1, 0.1), (0.8, 0.1), (0.8, 0.9), (0.1, 0.9))]
            )

    def object(self, name, mat):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.update()
        mesh.polygons.foreach_set("use_smooth", self.smooth)
        mesh.materials.append(mat)
        mesh.uv_layers.new(name="Livery").uv.foreach_set("vector", [v for p in self.uvs for v in p])
        ink = mesh.color_attributes.new(name="Pose weights", type="FLOAT_COLOR", domain="POINT")
        ink.data.foreach_set("color", [v for p in self.joints for v in p])
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        return obj


def figure(f, captain, tiller):
    def torso(sections, color, joint=1, **opts):
        f.loft([(0, y, z, w, d, 1) for y, z, w, d in sections], color, joint, **opts)

    for side in (-1, 1):
        x, z = side * 0.153, side * 0.078
        f.loft(
            [
                (x, 0, z + 0.065, 0.096, 0.173, 0),
                (x, 0.085, z + 0.048, 0.101, 0.158, 0),
                (x, 0.15, z, 0.075, 0.09, 0),
            ],
            SHOES,
        )
        f.loft(
            [
                (x, 0.10, z, 0.073, 0.08, 0),
                (x, 0.32, z - 0.025, 0.083, 0.086, 0.2),
                (x, 0.55, z + 0.035, 0.08, 0.092, 0.4),
            ],
            SCARF if captain else SKIN,
        )
        f.loft(
            [
                (x, 0.45, z + 0.023, 0.098, 0.098, 0.35),
                (x, 0.56, z + 0.026, 0.126, 0.118, 0.42),
                (side * 0.12, 0.81, 0, 0.142, 0.144, 0.70),
                (side * 0.106, 0.91, 0, 0.132, 0.137, 0.8),
            ],
            BREECHES,
            1,
        )
    if captain:
        torso([(0.59, -0.046, 0.28, 0.18), (0.77, -0.026, 0.255, 0.17), (0.97, 0, 0.21, 0.151)], CLOTH)
    torso(
        [
            (0.81, 0, 0.224, 0.153),
            (0.96, -0.012, 0.202, 0.144),
            (1.19, 0, 0.259, 0.175),
            (1.34, 0.005, 0.264, 0.14),
            (1.40, 0.01, 0.139, 0.099),
        ],
        CLOTH,
    )
    torso([(0.868, 0, 0.229, 0.165), (0.932, -0.003, 0.219, 0.162)], GOLD if captain else SCARF)
    torso([(1.34, 0.013, 0.147, 0.106), (1.402, 0.022, 0.119, 0.10), (1.431, 0.02, 0.094, 0.084)], SCARF)
    if not f.simple:
        # The kerchief is knotted under the collar, its two loose ends caught at the chest.
        for side in (-1, 1):
            f.loft(
                [
                    (side * 0.084, 1.22, 0.154, 0.019, 0.016, 1),
                    (side * 0.052, 1.29, 0.155, 0.037, 0.023, 1),
                    (side * 0.025, 1.386, 0.125, 0.030, 0.026, 1),
                ],
                SCARF,
                1,
                4,
            )
        if captain:
            f.loft(
                [
                    (0, 1.34, -0.12, 0.025, 0.025, 1),
                    (0, 1.40, -0.13, 0.052, 0.045, 1),
                    (0, 1.50, -0.10, 0.075, 0.069, 1),
                ],
                SHOES,
                2,
                5,
            )
    # Jaw, cheeks, brow, queue and a projecting nose read in profile under the brim.
    torso(
        [
            (1.39, 0.018, 0.08, 0.088),
            (1.445, 0.063, 0.095, 0.105),
            (1.53, 0.042, 0.137, 0.133),
            (1.63, 0.012, 0.130, 0.120),
            (1.662, 0.008, 0.095, 0.091),
        ],
        SKIN,
        2,
    )
    if not f.simple:
        f.loft(
            [
                (0, 1.51, 0.153, 0.045, 0.04, 1),
                (0, 1.548, 0.168, 0.044, 0.055, 1),
                (0, 1.59, 0.147, 0.033, 0.031, 1),
            ],
            SKIN,
            2,
            5,
        )
        f.loft(
            [
                (0, 1.44, -0.079, 0.088, 0.079, 1),
                (0, 1.54, -0.068, 0.127, 0.097, 1),
                (0, 1.65, -0.039, 0.137, 0.107, 1),
            ],
            SHOES,
            2,
        )
    if captain:
        torso([(1.61, 0.024, 0.216, 0.213), (1.663, 0.024, 0.244, 0.228)], HAT, 2, sides=12, hat=True)
        torso([(1.657, 0.024, 0.246, 0.229), (1.672, 0.024, 0.244, 0.228)], GOLD, 2, sides=12, hat=True)
        torso(
            [(1.65, 0.018, 0.147, 0.145), (1.77, 0.018, 0.131, 0.126), (1.795, 0.018, 0.086, 0.087)], HAT, 2
        )
    else:
        torso([(1.607, 0.021, 0.143, 0.143), (1.646, 0.023, 0.154, 0.151)], HAT, 2)
        f.loft(
            [
                (0, 1.637, 0.022, 0.15, 0.145, 1),
                (-0.020, 1.699, -0.010, 0.15, 0.133, 1),
                (-0.048, 1.753, -0.037, 0.10, 0.087, 1),
                (-0.064, 1.762, -0.042, 0.05, 0.043, 1),
            ],
            HAT,
            2,
        )
    for side in (-1, 1):
        j = (6 if tiller else 5) if captain else 3
        ex, ey, ez = side * 0.303, 1.095, 0.077
        hx, hy, hz = (side * 0.34, 1.35, 0.405) if captain else (side * 0.192, 1.05, 0.30)
        if tiller:
            hx, hy, hz = -0.15 + side * 0.044, 1.04, 0.29
        # A sleeve narrows to a rolled cuff, with forearm and hand on the same blend.
        f.loft(
            [
                (ex, ey, ez, 0.083, 0.086, 0.48),
                (side * 0.291, 1.20, 0.029, 0.10, 0.102, 0.28),
                (side * 0.218, 1.335, 0, 0.102, 0.105, 0),
            ],
            CLOTH,
            j,
        )
        f.loft(
            [(ex, ey - 0.029, ez, 0.088, 0.09, 0.5), (ex, ey + 0.044, ez, 0.093, 0.092, 0.45)],
            SCARF if captain else CLOTH,
            j,
        )
        # Stack cross sections along the forearm, including horizontal reaches.
        f.rod((ex, ey, ez), (hx, hy, hz), 0.061, CLOTH if captain else SKIN, j, weights=(0.48, 1))
        f.loft(
            [
                (hx, hy - 0.055, hz, 0.061, 0.061, 1),
                (hx, hy + 0.014, hz + 0.007, 0.071, 0.074, 1),
                (hx, hy + 0.072, hz, 0.052, 0.054, 1),
            ],
            SKIN,
            j,
        )
    if not captain and not f.simple:
        # A working end, its bight in the left hand and its standing part belayed outward.
        # Only the rail watch draws this rope; pins and both soles stay fixed in ship space.
        points = [
            ((-0.16, 0.045, 0.36), 0),
            ((-0.20, 0.38, 0.32), 0.30),
            ((-0.19, 1.05, 0.30), 1),
            ((0.02, 0.92, 0.35), 1),
            ((0.19, 1.05, 0.30), 1),
            ((0.18, 0.71, 0.64), 0.25),
            ((0.18, 0.60, 0.69), 0),
        ]
        for (a, wa), (b, wb) in zip(points, points[1:]):
            f.rod(a, b, 0.018, WOOD, 9, weights=(wa, wb))
        f.rod((0.18, 0.02, 0.69), (0.18, 0.65, 0.69), 0.033, WOOD, 9, weights=(0, 0))
    if captain:
        if tiller:
            f.rod((-0.18, 0.98, -0.84), (-0.15, 1.035, 0.33), 0.047, WOOD, 8)
            f.rod((-0.18, 0.05, -0.84), (-0.18, 1.01, -0.84), 0.077, WOOD, 0)
        else:
            f.rod((0, 0.03, 0.49), (0, 1.04, 0.49), 0.083, WOOD, 0)
            n = 8 if f.simple else 16
            pts = [(0.46 * cos(tau * i / n), 1.04 + 0.46 * sin(tau * i / n), 0.414) for i in range(n)]
            for a, b in zip(pts, pts[1:] + pts[:1]):
                f.rod(a, b, 0.034, WOOD, 4)
            for i in range(8):
                angle = i * tau / 8
                f.rod(
                    (0, 1.04, 0.414), (0.535 * cos(angle), 1.04 + 0.535 * sin(angle), 0.414), 0.021, GOLD, 4
                )


def figures(kind, directory, places):
    mat = material(directory)
    objs = []
    for captain in (False, True):
        for simple in (False, True):
            f = Figure(simple)
            figure(f, captain, kind == "lateen-coaster")
            name = ("Skipper" if captain else "Deckhand") + ("Distant" if simple else "Near")
            obj = f.object(name, mat)
            p = places[0 if captain else 1]
            obj.location = blender_point((p["x"], p["y"], p["z"]))
            objs.append((obj, simple))
    return objs
