"""Lofted parts for the crew wardrobe.

Coordinates are metres in a figure's own space: +X is the man's right hand, +Y up, +Z ahead.
Every part is modelled round the same standing skeleton, arms held a little away from the body.
"""

from math import cos, radians, sin, tau

from mathutils import Vector



def lerp(a, b, t):
    return a + (b - a) * t


# Joint centres of the standing figure. crewSkeleton.ts reads these from the exported sidecar.
ARM = radians(20)
SHOULDER = (0.170, 1.348, -0.004)
UPPER, FORE, HAND = 0.285, 0.250, 0.092
HIP = (0.094, 0.905, 0.0)
THIGH, SHIN, ANKLE = 0.425, 0.400, 0.080


def along_arm(s, d, out=0.0, ahead=0.0):
    """A point d metres down the straight arm on side s, offset away from the body and ahead."""
    x = SHOULDER[0] + d * sin(ARM) + out * cos(ARM)
    y = SHOULDER[1] - d * cos(ARM) + out * sin(ARM)
    return s * x, y, SHOULDER[2] + ahead


BEND = 0.055


def over_shoulder(s, d, out=0.0, ahead=0.0):
    """The same, but above the deltoid the sleeve curves in along the collarbone to the neck."""
    if d >= BEND:
        return along_arm(s, d, out, ahead)
    x, y, z = along_arm(1, BEND)
    steps = 12
    for k in range(steps):
        # Degrees below the horizontal, easing from the arm's own line to the yoke.
        a = radians(70 - 58 * min(1, (BEND - lerp(BEND, d, (k + 0.5) / steps)) / 0.11))
        x -= cos(a) * (BEND - d) / steps
        y += sin(a) * (BEND - d) / steps
    a = radians(70 - 58 * min(1, (BEND - d) / 0.11))
    return s * (x + out * sin(a)), y + out * cos(a), z + ahead


BONES = {
    "pelvis": (0, 0.93, 0),
    "spine": (0, 1.06, -0.012),
    "chest": (0, 1.20, -0.016),
    "neck": (0, 1.43, -0.004),
    "head": (0, 1.505, 0.018),
}
for s, side in ((-1, "L"), (1, "R")):
    BONES["clavicle" + side] = (s * 0.030, 1.385, 0.0)
    BONES["upper" + side] = along_arm(s, 0)
    BONES["fore" + side] = along_arm(s, UPPER)
    BONES["hand" + side] = along_arm(s, UPPER + FORE)
    BONES["fingers" + side] = along_arm(s, UPPER + FORE + 0.088)
    BONES["thigh" + side] = (s * HIP[0], HIP[1], HIP[2])
    BONES["shin" + side] = (s * HIP[0], HIP[1] - THIGH, HIP[2])
    BONES["foot" + side] = (s * HIP[0], ANKLE, HIP[2])
    BONES["tail" + side] = (s * 0.11, 0.945, -0.07)
BONES["queue"] = (0, 1.50, -0.085)
BONES["knot"] = (0, 1.350, 0.118)
BONES["ends"] = (-0.150, 0.945, 0.075)
# Each tool has its own channel so an idle hand can put it away.
for tool in ("coil", "mallet", "iron", "cutlass", "glass"):
    BONES[tool] = (0, 0, 0)
ORDER = list(BONES)

# Palette slots. A slot takes one of the wearer's dyes, FIXED keeps the painted pigment.
FIXED, SKIN, HAIR, SHIRT, LEGS, COAT, VEST, HAT, SCARF, SASH, SHOES, STRIPED = range(12)


def clamp(x, lo=0.0, hi=1.0):
    return max(lo, min(hi, x))


def smooth(lo, hi, x):
    t = clamp((x - lo) / (hi - lo))
    return t * t * (3 - 2 * t)


def trunk(p):
    """Weights up the back, easing across each joint."""
    y = p[1]
    chain = [("pelvis", 0.965), ("spine", 1.125), ("chest", 1.415), ("neck", 1.475), ("head", 9)]
    width = [0.055, 0.075, 0.035, 0.022]
    for i, (bone, top) in enumerate(chain[:-1]):
        if y < top + width[i]:
            t = smooth(top - width[i], top + width[i], y)
            return {bone: 1 - t, chain[i + 1][0]: t}
    return {"head": 1}


def limb(chain, soft=0.055):
    """Weights along a limb. chain holds (bone, distance at which it hands over)."""

    def weigh(d):
        for i, (bone, end) in enumerate(chain[:-1]):
            if d < end + soft:
                t = smooth(end - soft, end + soft, d)
                return {bone: 1 - t, chain[i + 1][0]: t}
        return {chain[-1][0]: 1}

    return weigh


def rigid(bone):
    return lambda p: {bone: 1}


class Part:
    """One garment, feature or tool. Rows run upwards or along a limb, columns run round it."""

    def __init__(self, name):
        self.name = name
        self.points, self.weights, self.flutter = [], [], []
        self.faces, self.uvs, self.slots = [], [], []

    def surface(self, rows, swatch, weigh, closed=True, caps=False, uv=None, flutter=None, slot=None):
        if isinstance(weigh, str):
            weigh = rigid(weigh)
        base, sides, last = len(self.points), len(rows[0]), len(rows) - 1
        first = len(self.faces)
        for i, row in enumerate(rows):
            assert len(row) == sides
            for j, p in enumerate(row):
                self.points.append(tuple(p))
                self.weights.append(weigh(p))
                self.flutter.append(flutter(p, i / max(1, last), j / sides) if flutter else 0.0)

        def face(ids, coords, cloth):
            cell, dye = cloth
            l, b, r, t = cell
            self.faces.append(ids)
            self.uvs.append([(l + u * (r - l), b + v * (t - b)) for u, v in coords])
            self.slots.append(dye if slot is None else slot)

        count = sides if closed else sides - 1
        for i in range(last):
            cloth = swatch[i] if isinstance(swatch, list) else swatch
            for j in range(count):
                a, b = base + i * sides + j, base + i * sides + (j + 1) % sides
                corners = [(j, i), (j + 1, i), (j + 1, i + 1), (j, i + 1)]
                coords = [uv(x / count, y / last) if uv else (x / count, y / last) for x, y in corners]
                face([a, b, b + sides, a + sides], coords, cloth)
        if caps:
            for i, order in ((0, -1), (last, 1)):
                cloth = swatch[0 if not i else -1] if isinstance(swatch, list) else swatch
                ids = list(range(sides))[::order]
                ring = [(0.5 + 0.4 * cos(tau * j / sides), 0.5 + 0.4 * sin(tau * j / sides)) for j in ids]
                face([base + i * sides + j for j in ids], ring, cloth)
        self.outward(first, closed)

    def form(self, sections, swatch, weigh, sides, shape=None, **opts):
        """Each section gives centre X, height, centre Z and two radii. Angle zero faces ahead."""
        rows = []
        for i, (x, y, z, rx, rz) in enumerate(sections):
            row = []
            for j in range(sides):
                a = tau * (j / sides - 0.5)
                p = x + rx * sin(a), y, z + rz * cos(a)
                row.append(shape(i, a, *p) if shape else p)
            rows.append(row)
        self.surface(rows, swatch, weigh, **opts)

    def sweep(self, points, radii, swatch, weigh, sides, across=(1, 0, 0), shape=None, **opts):
        """Parallel-transport an oval along a bent path. Radii are (across, through) or one number."""
        path = list(map(Vector, points))
        u = Vector(across)
        rows = []
        for i, p in enumerate(path):
            tangent = (path[min(i + 1, len(path) - 1)] - path[max(i - 1, 0)]).normalized()
            v = u.cross(tangent).normalized()
            u = tangent.cross(v)
            rx, rz = radii[i] if isinstance(radii[i], tuple) else (radii[i], radii[i])
            row = []
            for j in range(sides):
                a = tau * j / sides
                k = 1 + (shape(i, a) if shape else 0)
                row.append(p + u * (rx * k * sin(a)) + v * (rz * k * cos(a)))
            rows.append(row)
        self.surface(rows, swatch, weigh, **{"caps": True, **opts})

    def outward(self, first, closed):
        """Wind every face away from the limb it wraps. Both arms and legs share one description."""
        faces = self.faces[first:]
        ids = {k for ids in faces for k in ids}
        middle = sum((Vector(self.points[k]) for k in ids), Vector()) / len(ids)
        if not closed:
            middle = Vector((0, middle.y, 0))
        total = 0
        for ids in faces:
            p = [Vector(self.points[k]) for k in ids]
            normal = (p[2] - p[0]).cross(p[-1] - p[1]) if len(p) == 4 else (p[1] - p[0]).cross(p[2] - p[1])
            total += normal.dot(sum(p, Vector()) / len(p) - middle)
        # Ship space is left-handed beside Blender's, build.py mirrors the axes once more.
        if total < 0:
            for i in range(first, len(self.faces)):
                self.faces[i] = self.faces[i][::-1]
                self.uvs[i] = self.uvs[i][::-1]
