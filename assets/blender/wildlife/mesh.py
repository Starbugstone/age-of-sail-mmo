"""Cross-section modelling in metres (left, up, forward). Every key rebuilds the same topology."""

from math import cos, sin, tau
from mathutils import Vector
from atlas import uv, islands


def mix(a, b, t):
    return a + (b - a) * t


def clamp(t):
    return max(0, min(1, t))


def fair(rows, cuts):
    """Cardinal interpolation through the artist's sections. Hold the end tangents one-sided."""
    result = []
    for i, (a, b) in enumerate(zip(rows, rows[1:])):
        p, q = rows[max(0, i - 1)], rows[min(len(rows) - 1, i + 2)]
        for j in range(cuts):
            t = j / cuts
            result.append(
                tuple(
                    mix(x, y, t)
                    + t
                    * (1 - t)
                    * ((1 - t) * (0.5 * (y - prev) - (y - x)) + t * ((y - x) - 0.5 * (nxt - x)))
                    for prev, x, y, nxt in zip(p, a, b, q)
                )
            )
    return result + [rows[-1]]


class Skin:
    def __init__(self, species):
        self.rect = islands(species)
        self.vertices, self.faces, self.uvs = [], [], []
        self.anim = []
        self.neutral = []
        self.weight = lambda p: (0, 0, 0, 0)
        self.deform = lambda p: p

    def point(self, p):
        p = Vector(p)
        self.neutral.append(p)
        self.anim.append(self.weight(p))
        self.vertices.append(self.deform(Vector(p)))
        return len(self.vertices) - 1

    def face(self, ids, patch, coords):
        self.faces.append(ids)
        self.uvs.append([uv(self.rect, patch, u, v) for u, v in coords])

    def loft(self, rows, patch, sides=10, cuts=1, across=(1, 0, 0), flip_uv=False, axial=False):
        """Rows give centre XYZ and two silhouette radii. UV follows length and circumference."""
        rows = fair(rows, cuts)
        centres = [Vector(r[:3]) for r in rows]
        last = len(rows) - 1
        start = len(self.vertices)
        for i, (centre, row) in enumerate(zip(centres, rows)):
            tangent = (centres[min(last, i + 1)] - centres[max(0, i - 1)]).normalized()
            if axial:
                tangent = Vector((0, 0, 1))
            side = Vector(across)
            side = (side - tangent * side.dot(tangent)).normalized()
            up = tangent.cross(side)
            for k in range(sides):
                phi = tau * k / sides
                self.point(
                    centre
                    + side * (max(row[3], 0.00005) * cos(phi))
                    + up * (max(row[4], 0.00005) * sin(phi))
                )
        for i in range(last):
            for k in range(sides):
                a = start + i * sides + k
                b = start + i * sides + (k + 1) % sides
                tile = patch((i + 0.5) / last, (k + 0.5) / sides) if callable(patch) else patch
                v0, v1 = k / sides, (k + 1) / sides
                if flip_uv:
                    v0, v1 = 1 - v0, 1 - v1
                self.face(
                    (a, b, b + sides, a + sides),
                    tile,
                    [(i / last, v0), (i / last, v1), ((i + 1) / last, v1), ((i + 1) / last, v0)],
                )
        for end in (0, last):
            ids = [start + end * sides + k for k in range(sides)]
            if end == 0:
                ids.reverse()
            tile = patch(end / last, 0) if callable(patch) else patch
            self.face(
                ids,
                tile,
                [
                    (0.5 + 0.45 * cos(tau * k / sides), 0.5 + 0.45 * sin(tau * k / sides))
                    for k in range(sides)
                ],
            )

    def vane(self, rows, patch):
        """A primary feather tapers to a single tip; its shaft rises above the vane."""
        rings = []
        for i, (x, y, z, w, d) in enumerate(rows):
            if i == 0 or i == len(rows) - 1:
                rings.append([self.point((x, y, z))])
            else:
                rings.append(
                    [
                        self.point((x, y + d * dy, z + w * dz))
                        for dy, dz in [(0, 1), (1, 0), (0, -1), (-0.42, 0)]
                    ]
                )
        for i, (a, b) in enumerate(zip(rings, rings[1:])):
            for k in range(4):
                j = (k + 1) % 4
                ids = [a[k % len(a)], a[j % len(a)], b[j % len(b)], b[k % len(b)]]
                coords = [
                    (i / 4, k / 4),
                    (i / 4, (k + 1) / 4),
                    ((i + 1) / 4, (k + 1) / 4),
                    ((i + 1) / 4, k / 4),
                ]
                unique = list(dict.fromkeys(ids))
                # Ring ordering above is positive when the shaft runs in -X.
                if rows[-1][0] > rows[0][0]:
                    unique.reverse()
                self.face(unique, patch((i + 0.5) / 4, 0), [coords[ids.index(v)] for v in unique])

    def flank_sampler(self):
        """Intersect the sculpted torso in YZ so an eye rim or mouth seam sits flush with its skin."""
        triangles = [
            (self.neutral[f[0]], self.neutral[f[k]], self.neutral[f[k + 1]])
            for f in self.faces
            for k in range(1, len(f) - 1)
        ]

        def sample(y, z):
            hits = []
            for a, b, c in triangles:
                by, bz = b.y - a.y, b.z - a.z
                cy, cz = c.y - a.y, c.z - a.z
                det = by * cz - bz * cy
                if abs(det) < 1e-12:
                    continue
                u = ((y - a.y) * cz - (z - a.z) * cy) / det
                v = (by * (z - a.z) - bz * (y - a.y)) / det
                if min(u, v, 1 - u - v) >= -1e-6:
                    hits.append(a.x + u * (b.x - a.x) + v * (c.x - a.x))
            if not hits:
                raise ValueError(f"Face detail outside torso at {(y, z)}")
            return max(hits)

        return sample

    def flank_detail(self, surface, side, y, z, width, height, layers, sides=10):
        """Conform each rim vertex to the cheek before applying the animal's held pose."""
        outer = self.deform

        def attach(p):
            x = side * (surface(p.y, p.z) + 0.0003 + abs(p.x))
            return outer(Vector((x, p.y, p.z)))

        self.deform = attach
        self.lens((0, y, z), (side, 0, 0), width, height, layers, sides)
        self.deform = outer

    def lens(self, centre, outward, width, height, layers, sides=10):
        """Concentric raised elliptical patches for eyes, nostrils and a cetacean blowhole."""
        centre = Vector(centre)
        n = Vector(outward).normalized()
        a = n.cross(Vector((0, 1, 0))).normalized()
        if a.length < 0.5:
            a = Vector((1, 0, 0))
        b = n.cross(a)
        start = len(self.vertices)
        for scale, rise, _ in layers:
            for k in range(sides):
                t = tau * k / sides
                self.point(
                    centre + width * scale * cos(t) * a + height * scale * sin(t) * b + n * rise
                )
        for i, (_, _, tile) in enumerate(layers[:-1]):
            for k in range(sides):
                j = (k + 1) % sides
                self.face(
                    (
                        start + i * sides + k,
                        start + i * sides + j,
                        start + (i + 1) * sides + j,
                        start + (i + 1) * sides + k,
                    ),
                    tile,
                    [(k / sides, 0), ((k + 1) / sides, 0), ((k + 1) / sides, 1), (k / sides, 1)],
                )
        self.face(
            tuple(start + (len(layers) - 1) * sides + k for k in range(sides)),
            layers[-1][2],
            [
                (0.5 + 0.4 * cos(tau * k / sides), 0.5 + 0.4 * sin(tau * k / sides))
                for k in range(sides)
            ],
        )
