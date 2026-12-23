"""Mesh lofts and fittings. Points throughout the shipyard are (starboard, up, bow)."""

from math import cos, pi, sin, sqrt, tau
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from paint import REGIONS

# Contact shade: how far timber darkens its neighbours, the rays cast for each corner and the
# shade left in a closed joint. Rope and rails this thin cast none.
SHADE_REACH = 2.6
SHADE_RAYS = 36
SHADE_FLOOR = 0.24
THIN = 0.09


def blender_point(p):
    x, y, z = p
    return (x, -z, y)


def uv(region, u, v):
    x, y, xx, yy = REGIONS[region]
    # Two texels of margin to keep neighbouring materials out of the first mip levels.
    return (x + 0.002 + (xx - x - 0.004) * u, y + 0.002 + (yy - y - 0.004) * v)


class Batch:
    def __init__(self):
        self.vertices, self.faces, self.uvs, self.smooth = [], [], [], []
        self.weights, self.targets, self.colors = {}, {}, []
        # Rope between two joints: (vertex, joint, share). Sway is how freely it swings, 0 to 1.
        self.shared, self.sway = [], {}
        self.thin = set()
        # Sheets, sticks and shrouds in the round, for the shade they throw at run time.
        self.canvas, self.masts, self.shrouds = [], [], []
        self.bone = None
        self.tint = 1.0

    def vertex(self, p, color=None):
        i = len(self.vertices)
        self.vertices.append(blender_point(p))
        self.colors.append(self.tint if color is None else color)
        if self.bone:
            self.weights.setdefault(self.bone, []).append(i)
        return i

    def target(self, i, name, p):
        self.targets.setdefault(name, {})[i] = blender_point(p)

    def face(self, indices, coords, smooth=False):
        self.faces.append(indices)
        self.uvs.extend(coords)
        self.smooth.append(smooth)

    def quad(self, pts, region, rect=(0, 0, 1, 1), colors=(None,) * 4):
        a, b, c, d = rect
        self.face(
            [self.vertex(p, shade) for p, shade in zip(pts, colors)],
            [uv(region, u, v) for u, v in ((a, b), (c, b), (c, d), (a, d))],
        )

    def rod(self, a, b, r, region, tip=None, sides=6, caps=True):
        a, b = Vector(a), Vector(b)
        axis = (b - a).normalized()
        if axis.length < 0.1:
            return
        first = len(self.faces)
        side = axis.cross(Vector((0, 1, 0) if abs(axis.y) < 0.9 else (0, 0, 1))).normalized()
        across = axis.cross(side)
        rings = []
        for p, rad in ((a, r), (b, r if tip is None else tip)):
            rings.append(
                [
                    self.vertex(p + rad * (side * cos(tau * j / sides) + across * sin(tau * j / sides)))
                    for j in range(sides)
                ]
            )
        for j in range(sides):
            k = (j + 1) % sides
            self.face(
                [rings[0][j], rings[0][k], rings[1][k], rings[1][j]],
                [
                    uv(region, u, v)
                    for u, v in ((0, j / sides), (0, (j + 1) / sides), (1, (j + 1) / sides), (1, j / sides))
                ],
                sides >= 6,
            )
        if r < THIN:
            self.thin.update(range(first, first + sides))
        if not caps:
            return
        for ring in (rings[0][::-1], rings[1]):
            self.face(
                ring,
                [
                    uv(region, 0.5 + 0.48 * cos(tau * j / sides), 0.5 + 0.48 * sin(tau * j / sides))
                    for j in range(sides)
                ],
            )

    def turned(self, centre, profile, region, sides=8, axis=(0, 1, 0)):
        """Coopered and lathed work: (height, radius) pairs revolved round an axis, closed at the top."""
        centre, axis = Vector(centre), Vector(axis).normalized()
        side = axis.orthogonal().normalized()
        across = axis.cross(side)
        rings = [
            [self.vertex(centre + axis * y + r * (side * cos(tau * j / sides) + across * sin(tau * j / sides)))
             for j in range(sides)]
            for y, r in profile
        ]
        for i, (lo, hi) in enumerate(zip(rings, rings[1:])):
            for j in range(sides):
                k = (j + 1) % sides
                u = i / (len(rings) - 1), (i + 1) / (len(rings) - 1)
                self.face([lo[j], lo[k], hi[k], hi[j]], [
                    uv(region, a, b / sides) for a, b in ((u[0], j), (u[0], j + 1), (u[1], j + 1), (u[1], j))
                ], True)
        top = [self.vertex(self.point(i)) for i in rings[-1]]
        self.face(top, [uv(region, 0.5 + 0.48 * cos(tau * j / sides), 0.5 + 0.48 * sin(tau * j / sides))
                        for j in range(sides)])

    def point(self, i):
        x, neg_z, y = self.vertices[i]
        return (x, y, -neg_z)

    def box(self, center, size, region):
        x, y, z = center
        w, h, l = (v / 2 for v in size)
        pts = [(x + i * w, y + j * h, z + k * l) for k in (-1, 1) for j in (-1, 1) for i in (-1, 1)]
        for idx in ((0, 1, 5, 4), (2, 6, 7, 3), (0, 2, 3, 1), (4, 5, 7, 6), (0, 4, 6, 2), (1, 3, 7, 5)):
            self.quad([pts[i] for i in idx], region)

    def chain(self, points, radius, region, sides=5, caps=True):
        # Sweep a single section through bends. No hidden discs or cracks
        # between adjacent lengths of the same moulding.
        first = len(self.faces)
        points = list(map(Vector, points))
        directions = [(b - a).normalized() for a, b in zip(points, points[1:])]
        axis = directions[0]
        side = axis.orthogonal().normalized()
        rings = []
        for i, p in enumerate(points):
            tangent = (directions[max(0, i - 1)] + directions[min(i, len(directions) - 1)]).normalized()
            side = axis.rotation_difference(tangent) @ side
            axis = tangent
            across = axis.cross(side)
            rings.append([
                self.vertex(p + radius * (side * cos(tau * j / sides) + across * sin(tau * j / sides)))
                for j in range(sides)
            ])
        for a, b in zip(rings, rings[1:]):
            for j in range(sides):
                k = (j + 1) % sides
                self.face([a[j], a[k], b[k], b[j]], [
                    uv(region, u, v / sides) for u, v in ((0, j), (0, j + 1), (1, j + 1), (1, j))
                ], True)
        if radius < THIN:
            self.thin.update(range(first, len(self.faces)))
        if not caps:
            return
        for ring in (rings[0][::-1], rings[-1]):
            self.face(ring, [uv(region, 0.5 + 0.48 * cos(tau * j / sides), 0.5 + 0.48 * sin(tau * j / sides))
                             for j in range(sides)])

    def contact_shade(self):
        """Darken the corners where timbers meet, by the open sky each vertex sees nearby."""
        normals = [Vector() for _ in self.vertices]
        points = [Vector(p) for p in self.vertices]
        for face in self.faces:
            normal = (points[face[1]] - points[face[0]]).cross(points[face[2]] - points[face[0]])
            for i in face:
                normals[i] += normal
        timbers = [face for i, face in enumerate(self.faces) if i not in self.thin]
        tree = BVHTree.FromPolygons(points, timbers)
        # One spiral of cosine-weighted directions for every vertex, so equal corners get equal shade.
        golden = pi * (3 - sqrt(5))
        spiral = []
        for i in range(SHADE_RAYS):
            r = sqrt((i + 0.5) / SHADE_RAYS)
            spiral.append((r * cos(golden * i), r * sin(golden * i), sqrt(1 - r * r)))
        known = {}
        for i, (p, n) in enumerate(zip(points, normals)):
            if n.length < 1e-9:
                continue
            n.normalize()
            key = tuple(round(v, 3) for v in (*p, *n))
            if key not in known:
                side = n.orthogonal().normalized()
                across = n.cross(side)
                closed = 0
                for x, y, z in spiral:
                    hit = tree.ray_cast(p + n * 0.02, side * x + across * y + n * z, SHADE_REACH)[3]
                    if hit is not None:
                        closed += (1 - hit / SHADE_REACH) ** 0.7
                known[key] = SHADE_FLOOR + (1 - SHADE_FLOOR) * (1 - closed / SHADE_RAYS) ** 1.5
            shade = self.colors[i]
            self.colors[i] = tuple(c * known[key] for c in shade) if isinstance(shade, tuple) else shade * known[key]

    def object(self, name, mat, scale=(1, 1, 1)):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.vertices, [], self.faces)
        mesh.materials.append(mat)
        mesh.update()
        mesh.polygons.foreach_set("use_smooth", self.smooth)
        layer = mesh.uv_layers.new(name="Shipwright UV")
        layer.uv.foreach_set("vector", [n for coords in self.uvs for n in coords])
        # A shade is one grey level or a linear RGB stain on the painted colour.
        shades = [shade if isinstance(shade, tuple) else (shade,) * 3 for shade in self.colors]
        # The alpha channel is free on opaque timber: it says how still a rope hangs.
        color = mesh.color_attributes.new(name="Contact shade", type="BYTE_COLOR", domain="POINT")
        color.data.foreach_set(
            "color", [n for i, shade in enumerate(shades) for n in (*shade, 1 - self.sway.get(i, 0))]
        )
        obj = bpy.data.objects.new(name, mesh)
        bpy.context.collection.objects.link(obj)
        # Bake dimensions into geometry so all rig nodes retain metre-scale transforms.
        sx, sy, sz = scale
        for vert in mesh.vertices:
            vert.co.x *= sx
            vert.co.y *= sz
            vert.co.z *= sy
        for bone, indices in self.weights.items():
            obj.vertex_groups.new(name=bone).add(indices, 1, "REPLACE")
        for i, bone, share in self.shared:
            group = obj.vertex_groups.get(bone) or obj.vertex_groups.new(name=bone)
            group.add([i], share, "REPLACE")
        if self.targets:
            obj.shape_key_add(name="Basis", from_mix=False)
            for key, positions in self.targets.items():
                target = obj.shape_key_add(name=key, from_mix=False)
                target.value = 0.0
                for vert in mesh.vertices:
                    target.data[vert.index].co = vert.co
                for i, (x, y, z) in positions.items():
                    target.data[i].co = (sx * x, sz * y, sy * z)
        return obj
