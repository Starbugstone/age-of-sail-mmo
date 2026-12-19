"""Common skyline geometry. Blender +Y faces the sea, +Z is up."""

from math import cos, pi, sin, tau
from random import Random

import bpy

stone, marble, brick, lead, tile, recess, gold = (
    0xE4C28E,
    0xFFEBC3,
    0xB46748,
    0x52686C,
    0x913E29,
    0x372C29,
    0xE7A542,
)
verts, faces, colors = [], [], []
rng = Random(1650)


def face(col, *points):
    faces.append(tuple(range(len(verts), len(verts) + len(points))))
    verts.extend(points)
    brightness = rng.uniform(0.86, 1)
    colors.append(tuple(brightness * ((col >> shift) & 255) / 255 for shift in (16, 8, 0)) + (1,))


def box(col, x, y, z, w, d, h, a=0):
    def corner(i, j, k):
        return (
            x + i * w / 2 * cos(a) - j * d / 2 * sin(a),
            y + i * w / 2 * sin(a) + j * d / 2 * cos(a),
            z + h * k,
        )

    rings = [[corner(i, j, k) for i, j in [(-1, -1), (1, -1), (1, 1), (-1, 1)]] for k in (0, 1)]
    face(col, *reversed(rings[0]))
    face(col, *rings[1])
    for i in range(4):
        face(col, rings[0][i - 1], rings[0][i], rings[1][i], rings[1][i - 1])


def turn(col, x, y, z, r, h, top=None, n=24):
    top = r if top is None else top

    def point(i, radius, height):
        return (x + radius * cos(i * tau / n), y + radius * sin(i * tau / n), height)

    for i in range(n):
        face(col, point(i, r, z), point(i + 1, r, z), point(i + 1, top, z + h), point(i, top, z + h))
    face(col, *(point(i, top, z + h) for i in range(n)))


def make_mesh(name, lean=0, wash=False):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([(x + z * lean, y, z) for x, y, z in verts], [], faces)
    assert not mesh.validate(), name
    color = mesh.color_attributes.new(name="Limewash", type="BYTE_COLOR", domain="CORNER")
    for poly, value in zip(mesh.polygons, colors):
        # The town's masonry deepens towards the foot. Paint that falloff
        # per corner on tall faces, independent of the current sun angle.
        high = max(verts[j][2] for j in poly.vertices) if wash else 0
        for i in poly.loop_indices:
            depth = high - verts[mesh.loops[i].vertex_index][2]
            tint = 1 - 0.23 * min(1, max(0, depth - 2) / 7) if wash else 1
            color.data[i].color_srgb = tuple(v * tint for v in value[:3]) + (1,)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    mesh.calc_loop_triangles()
    print(name, len(mesh.loop_triangles), "triangles")
    verts.clear()
    faces.clear()
    colors.clear()


def tint(col, gain):
    return sum(min(255, round(((col >> s) & 255) * gain)) << s for s in (16, 8, 0))


def panel(col, x, y, z, w, h):
    """Flush relief on the seaward elevation, for very small details."""
    face(col, (x + w / 2, y, z), (x - w / 2, y, z), (x - w / 2, y, z + h), (x + w / 2, y, z + h))


def arch(x, y, z, r, h, frame=marble, shadow=recess, stroke=0.21, height=None, n=9):
    """Half-round or elongated opening including its jambs and stone ring."""
    rise = height or r
    spring = z + h
    if shadow:
        panel(shadow, x, y, z, 2 * r, h)
    for s in (-1, 1):
        panel(frame, x + s * (r + stroke / 2), y + 0.015, z, stroke, h)
        panel(frame, x + s * (r + stroke / 2), y + 0.022, spring - 0.08, stroke * 1.6, 0.16)

    def edge(i, outer):
        a = i * pi / n
        return (x + (r + outer) * cos(a), y + (0.015 if outer else 0), spring + (rise + outer) * sin(a))

    for i in range(n):
        if shadow:
            face(shadow, (x, y, spring), edge(i + 1, 0), edge(i, 0))
        face(frame, edge(i, 0), edge(i + 1, 0), edge(i + 1, stroke), edge(i, stroke))


def gable(x, y, z, w, d, h, roof=tile, wall=stone):
    """Ridged roof with a slight projecting eave and a terracotta hip course."""
    for s in (-1, 1):
        a = x + s * (w / 2 + 0.24)
        face(wall, (x - w / 2, y + s * d / 2, z), (x + w / 2, y + s * d / 2, z), (x, y + s * d / 2, z + h))
        face(
            roof,
            (a, y - d / 2 - 0.22, z),
            (a, y + d / 2 + 0.22, z),
            (x, y + d / 2 + 0.22, z + h),
            (x, y - d / 2 - 0.22, z + h),
        )
        box(tint(roof, 0.76), a, y, z - 0.12, 0.2, d + 0.48, 0.19)
    box(tint(roof, 1.15), x, y, z + h - 0.08, 0.24, d + 0.69, 0.21)


def dome(col, x, y, z, r, h, n=16, bands=7):
    """Continuous courses, leaving no horizontal discs inside the dome."""

    def point(i, j):
        a, t = i * tau / n, j * pi / (2 * bands)
        radius = r * cos(t)
        return x + radius * cos(a), y + radius * sin(a), z + h * sin(t)

    for j in range(bands):
        paint = tint(col, 0.79 + 0.21 * min(j / 2, 1))
        for i in range(n):
            if j == bands - 1:
                face(paint, point(i, j), point(i + 1, j), (x, y, z + h))
            else:
                face(paint, point(i, j), point(i + 1, j), point(i + 1, j + 1), point(i, j + 1))


def finial(x, y, h, scale=1):
    turn(gold, x, y, h, 0.09 * scale, 2.4 * scale, 0.035 * scale, 7)
    for j in range(3):
        z = h + (0.35 + j * 0.69) * scale
        r = scale * (0.35 - j * 0.073)
        turn(gold, x, y, z - r, 0.08 * scale, r, r, 8)
        turn(gold, x, y, z, r, r, 0.06 * scale, 8)


def gallery(x, y, z, r, count, h, col=marble, n=8):
    for i in range(count):
        a = tau * i / count
        turn(col, x + r * cos(a), y + r * sin(a), z, 0.135, h, n=n)
    turn(col, x, y, z + h, r + 0.33, 0.34, n=count)


def frieze(x, y, z, span, col, count):
    """Rhythm of inset lozenges between two courses."""
    panel(col, x, y, z, span, span / count)
    w = span / count / 2
    for i in range(count):
        u = x - span / 2 + w * (1 + 2 * i)
        k = w * 0.74
        face(
            marble,
            (u - k, y + 0.03, z + w),
            (u, y + 0.03, z + w + k),
            (u + k, y + 0.03, z + w),
            (u, y + 0.03, z + w - k),
        )


def standard(x, y, z, col, scale=1):
    h = 4 * scale
    turn(0x865533, x, y, z, 0.092 * scale, h, 0.06 * scale, 7)

    def edge(i, v):
        t = i / 6
        return (
            x + 2.55 * t * scale,
            y + 0.23 * sin(t * tau),
            z + h - scale * (0.35 + v + 0.33 * t - 0.2 * sin(t * tau)),
        )

    for i in range(6):
        face(col, edge(i, 0), edge(i + 1, 0), edge(i + 1, 1.4), edge(i, 1.4))


def cypress(x, y, z, h, s=0.16):
    turn(0x694831, x, y, z, 0.18, h * 0.39, n=6)
    turn(0x334B30, x, y, z + 0.2 * h, 0.28, h * 0.33, h * s, n=8)
    turn(0x3E5B3B, x, y, z + 0.53 * h, h * s, h * 0.31, h * 0.68 * s, n=8)
    turn(0x557043, x, y, z + 0.84 * h, h * 0.68 * s, h * 0.16, 0.07, n=8)
