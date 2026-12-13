"""Section and swept profiles for the watch. Coordinates and pose channels are in ship space."""

from enum import IntEnum
from math import cos, sin, tau

import bpy
import numpy as np
from mathutils import Vector
from paint import brush, save_png
from shipyard import blender_point

# Keep eight columns and four quarter-height outfits in sync with CrewMaterial.
CLOTH, BREECHES, SKIN, HAT, SCARF, SHOES, GOLD, WOOD = range(8)
PALETTES = [
    ["ded0ae", "465a68", "bc805c", "a34334", "334e69", "614337", "c6a069", "9b7049"],
    ["d7c6a3", "766248", "996146", "324958", "b96341", "473b34", "ccb582", "9b7049"],
    ["a48b6b", "42515c", "85563f", "b99970", "854236", "704e3b", "ceb68a", "9b7049"],
    ["23425b", "58493d", "bf805a", "332d2c", "ecdab5", "583d30", "d4a555", "98603c"],
]
# Subregions within the swatches. The face spans the middle half-turn with
# extra horizontal resolution around the eyes. Angle zero is straight ahead.
HAIR = (SHOES, 0.055, 0.59, 0.945, 0.94)
SOLE = (SHOES, 0.08, 0.42, 0.92, 0.49)
LEATHER = (SHOES, 0.06, 0.05, 0.94, 0.33)
FACE = (SKIN, 0.06, 0.30, 0.94, 0.94)
FLESH = (SKIN, 0.06, 0.04, 0.94, 0.21)
TRIM = (GOLD, 0.06, 0.10, 0.94, 0.82)
EYE = (WOOD, 0.075, 0.70, 0.925, 0.945)


class Region(IntEnum):
    """Skipper regions packed in COLOR_0.b. The deckhands always use FIXED."""

    FIXED = 0
    COAT = 1
    SASH = 2
    SKIN = 3
    HAIR = 4
    HAT = 5
    BEARD = 6
    QUEUE = 7
    TIE = 8


DYES = {CLOTH: Region.COAT, FACE: Region.SKIN, FLESH: Region.SKIN, HAIR: Region.HAIR, HAT: Region.HAT}


def paint_face(field, u, v, row):
    """Model the planes in warm and cool glazes. Landmarks match head sections in crew_portrait."""
    a = abs(u - 0.5) / 0.25
    y = 1.44 + 0.25 * (v - FACE[2]) / (FACE[4] - FACE[2])

    def daub(x, h, w, d):
        return np.exp(-(((a - x) / w) ** 2) - ((y - h) / d) ** 2)[:, :, None]

    field += daub(0.58, 1.539, 0.31, 0.025) * [18, -5, -9]
    field += daub(0.46, 1.55, 0.28, 0.009) * [20, 16, 10]
    field -= daub(0.41, 1.566, 0.32, 0.015) * [45, 41, 38]
    field -= daub(0.16, 1.522, 0.12, 0.005) * [47, 38, 33]
    field += daub(0.02, 1.529, 0.13, 0.01) * [22, 4, 0]
    field -= daub(0.04, 1.491, 0.33, 0.007) * [34, 54, 48]
    field += daub(0.05, 1.484, 0.20, 0.004) * [20, 11, 7]
    field -= daub(0.04, 1.476, 0.26, 0.004) * [25, 22, 25]
    field -= daub(0.22, 1.465, 0.74, 0.042) * [33, 21, 12]
    field -= daub(0.39, 1.500, 0.048, 0.019) * [15, 16, 15]
    field += daub(0.18, 1.601, 0.62, 0.021) * [14, 10, 6]
    field -= daub(0.4, 1.624, 1, 0.012) * 25
    # Only the second deckhand has painted stubble. The skipper's beard is removable.
    if row == 1:
        field -= daub(0.22, 1.467, 0.69, 0.034) * [38, 30, 22]


def material(directory):
    rng = np.random.default_rng(1763)
    atlas = np.empty((512, 1024, 3), dtype=np.uint8)
    v, u = (np.mgrid[:128, :128] + 0.5) / 128
    for row, colors in enumerate(PALETTES):
        for col, value in enumerate(colors):
            base = np.array(list(bytes.fromhex(value)), dtype=float)
            pigment = (
                8 * brush(rng, u, v, 10, 6) + 5 * brush(rng, u, v, 38, 29) + 2 * brush(rng, u, v, 98, 79)
            )
            pigment += 9 * v - 6
            stripe = np.sin(tau * (11 * u + 0.29 * np.sin(5 * v) + 0.25 * v))
            if col in (CLOTH, BREECHES, HAT, SCARF):
                pigment += 12 * (0.5 + 0.5 * stripe) ** 6 - 18 * (0.5 - 0.5 * stripe) ** 9
                pigment -= 12 * np.exp(-(((v - 0.09) / 0.055) ** 2))
            field = base + pigment[:, :, None]
            if col == SKIN:
                paint_face(field, u, v, row)
            if col == CLOTH and row == 1:
                field[(v * 7 % 1) < 0.27] *= [0.43, 0.56, 0.67]
            if col == SHOES:
                field[(v > 0.37) & (v < 0.55)] *= [0.44, 0.48, 0.54]
                locks = 12 * np.sin(131 * u + 4 * np.sin(v * 18)) + 6 * np.sin(248 * u + v * 34)
                hair = [[57, 36, 26], [40, 28, 21], [33, 27, 24], [78, 60, 48]][row]
                field[v > 0.55] = hair + (locks + pigment)[v > 0.55, None]
            if col == WOOD:
                # Reserve the upper band for cornea, iris, pupil and a small reflected light.
                pupil = ((u - 0.49) / 0.134) ** 2 + ((v - 0.821) / 0.144) ** 2
                eye = np.zeros_like(field) + [168, 138, 111]
                eye[pupil < 1] = [70, 50, 37]
                eye[pupil < 0.46] = [27, 21, 20]
                eye[((u - 0.447) / 0.028) ** 2 + ((v - 0.866) / 0.031) ** 2 < 1] = [226, 218, 191]
                field[v > 0.64] = eye[v > 0.64]
            if col == GOLD:
                field += (29 * np.sin(v * 17) + 45 * np.exp(-(((v - 0.49) / 0.05) ** 2)))[:, :, None]
            atlas[row * 128 : (row + 1) * 128, col * 128 : (col + 1) * 128] = np.clip(field, 0, 255)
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
    """Section rows run bottom to top, winding from the front towards starboard."""

    def __init__(self, simple, captain):
        self.captain = captain
        self.simple = simple
        self.vertices, self.faces, self.uvs, self.joints = [], [], [], []
        self.smooth, self.colors = [], []

    def surface(self, rows, swatch, joint, weights=None, caps=True, closed=True, uv=None, region=None):
        sides = len(rows[0])
        base = len(self.vertices)
        last = len(rows) - 1
        for i, row in enumerate(rows):
            assert len(row) == sides
            self.vertices.extend(map(blender_point, row))
            weight = weights[i] if weights is not None else 1
            self.joints.extend([(joint / 10, weight)] * sides)

        def face(ids, coords, cloth, smooth=True):
            c, l, b, r, t = cloth if isinstance(cloth, tuple) else (cloth, 0.06, 0.06, 0.94, 0.94)
            # A sleeve can share smooth vertices with its braid and cuff. Write
            # colour per corner so every triangle still has a single region.
            dye = region if region is not None else DYES.get(cloth, Region.FIXED)
            blue = dye / 10 if self.captain else 0
            self.colors.extend((*self.joints[k], blue, 1) for k in ids)
            self.smooth.append(smooth)
            self.faces.append(ids)
            self.uvs.extend([((c + l + u * (r - l)) / 8, (b + v * (t - b)) / 4) for u, v in coords])

        count = sides if closed else sides - 1
        for i in range(last):
            cloth = swatch[i] if isinstance(swatch, list) else swatch
            for j in range(count):
                lo = base + i * sides
                a, b = lo + j, lo + (j + 1) % sides
                corners = [(j, i), (j + 1, i), (j + 1, i + 1), (j, i + 1)]
                face(
                    [a, b, b + sides, a + sides],
                    [uv(x / count, y) if uv else (x / count, y / last) for x, y in corners],
                    cloth,
                )
        if caps:
            for i, order in ((0, -1), (last, 1)):
                cloth = swatch[0 if not i else -1] if isinstance(swatch, list) else swatch
                indices = range(sides)[::order]
                face(
                    [base + i * sides + j for j in indices],
                    [(0.5 + 0.39 * cos(tau * j / sides), 0.5 + 0.39 * sin(tau * j / sides)) for j in indices],
                    cloth,
                    False,
                )

    def form(self, sections, swatch, joint, sides, shape=None, **opts):
        """Each cross-section gives centre X, height, centre Z and two radii."""
        rows = []
        for i, (x, y, z, rx, rz) in enumerate(sections):
            row = []
            for j in range(sides):
                a = tau * (j / sides - 0.5)
                p = x + rx * sin(a), y, z + rz * cos(a)
                row.append(shape(i, a, *p) if shape else p)
            rows.append(row)
        self.surface(rows, swatch, joint, **opts)

    def sweep(self, points, radii, swatch, joint, sides, across=(1, 0, 0), **opts):
        """Parallel-transport an oval along a bent limb, maintaining continuous elbow normals."""
        path = list(map(Vector, points))
        u = Vector(across)
        rows = []
        for i, p in enumerate(path):
            tangent = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            v = u.cross(tangent).normalized()
            u = tangent.cross(v)
            rx, rz = radii[i] if isinstance(radii[i], tuple) else (radii[i], radii[i])
            rows.append(
                [p + u * (rx * sin(tau * j / sides)) + v * (rz * cos(tau * j / sides)) for j in range(sides)]
            )
        self.surface(rows, swatch, joint, **opts)

    def object(self, name, mat):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.update()
        mesh.polygons.foreach_set("use_smooth", self.smooth)
        mesh.materials.append(mat)
        mesh.uv_layers.new(name="Livery").uv.foreach_set("vector", [v for p in self.uvs for v in p])
        ink = mesh.color_attributes.new(name="Pose weights", type="FLOAT_COLOR", domain="CORNER")
        ink.data.foreach_set("color", [v for p in self.colors for v in p])
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        return obj
