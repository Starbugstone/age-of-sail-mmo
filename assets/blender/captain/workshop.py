"""Captain mesh tools. Author in millimetres, X across, Y up, Z forward."""

from math import cos, sin, tau
from mathutils import Vector

chunks = {}


def point(x, y, z):
    return x / 1000, -z / 1000, y / 1000


def mix(a, b, t):
    return a + (b - a) * t


def clamp(t):
    return min(1, max(t, 0))


def sample(table, y):
    """Piecewise section through a table of heights and measurements."""
    for a, b in zip(table, table[1:]):
        if y <= b[0]:
            t = clamp((y - a[0]) / (b[0] - a[0]))
            return tuple(mix(u, v, t) for u, v in zip(a[1:], b[1:]))
    return table[-1][1:]


def vertex(x, y, z, tint=1, weights=None):
    if isinstance(tint, (int, float)):
        tint = (tint,) * 3
    return point(x, y, z), tint, weights


def surface(mat, bone, rows, *, closed=False, caps=False, flip=False, part="Uniform"):
    """Build a patch from directed rows, with per-point paint and optional weight overrides."""
    verts, faces, weights, mats, tones = chunks.setdefault(part, ([], [], [], [], []))
    start = len(verts)
    n = len(rows[0])

    def face(indices):
        faces.append(tuple(reversed(indices)) if flip else tuple(indices))
        mats.append(mat)

    for i, row in enumerate(rows):
        assert len(row) == n
        for j, (position, tint, blend) in enumerate(row):
            verts.append(position)
            weights.append(blend or {bone: 1})
            tones.append(tint)
            if i and (closed or j < n - 1):
                k = start + n * i + j
                l = start + n * i + (j + 1) % n
                face((k - n, l - n, l, k))
    if caps:
        face([start + j for j in reversed(range(n))])
        face([start + (len(rows) - 1) * n + j for j in range(n)])


def loft(mat, bone, sections, n=16, sculpt=None, part="Uniform"):
    rows = []
    for i, (y, x, z, w, d, *extras) in enumerate(sections):
        row = []
        for j in range(n):
            angle = tau * j / n
            a, b, c = x + w * sin(angle), y, z + d * cos(angle)
            tint = 0.88 + 0.08 * cos(angle - 0.5)
            if sculpt:
                a, b, c, tint = sculpt(a, b, c, angle, i)
            row.append(vertex(a, b, c, tint, extras[0] if extras else None))
        rows.append(row)
    surface(mat, bone, rows, closed=True, caps=True, part=part)


def sweep(mat, bone, path, axis=(0, 0, 1), n=8, part="Uniform", value=1, bind=None):
    """Ribbon or cord with varying breadth, depth and local highlights along a spine."""
    centres = [Vector(p[:3]) for p in path]
    rows = []
    for i, centre in enumerate(centres):
        tangent = (centres[min(i + 1, len(path) - 1)] - centres[max(0, i - 1)]).normalized()
        across = tangent.cross(Vector(axis)).normalized()
        normal = across.cross(tangent)
        w, d, *paint = path[i][3:]
        row = []
        for j in range(n):
            t = tau * j / n
            pos = centre + w * sin(t) * across + d * cos(t) * normal
            v = (0.78 + 0.19 * cos(t - 0.35) + 0.08 * sin(t * 3)) * value
            row.append(vertex(*pos, v * (paint[0] if paint else 1), bind(centre.y) if bind else None))
        rows.append(row)
    surface(mat, bone, rows, closed=True, caps=True, part=part)


def stud(mat, bone, x, y, z, w, h, d, part="Uniform", n=10):
    rows = []
    for i in range(5):
        t = (i / 4 - 0.5) * 2.98
        rows.append((y + h * sin(t), x, z, w * cos(t), d * cos(t)))
    loft(mat, bone, rows, n, part=part)
