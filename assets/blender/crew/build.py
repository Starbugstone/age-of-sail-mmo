"""Crew wardrobe. Run with Blender 5.2 --background --factory-startup --python-exit-code 1 --python build.py.

Writes crew.glb and crew-cloth.png for the game, the wardrobe.json sidecar for @aos/ships and an
editable scene beside this file. CREW_PREVIEW=<file.png> adds a line-up of dressed figures."""

import json
import os
import struct
import sys
from hashlib import sha256
from math import pi, radians, sin, cos, sqrt
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path[:0] = [str(HERE), str(HERE.parent / "ships")]

import cloth
import loft
from dress import garments
from gear import HUB, PINTLE, RIM, fittings
from portrait import heads

PUBLIC = HERE.parents[2] / "frontend/apps/ocean-lab/public/assets/ships"
SPEC = HERE.parents[2] / "frontend/packages/ships/src/wardrobe.json"
# Weights name these joints. The helm and its post ride in a row of their own.
JOINTS = [*loft.ORDER, "post", "wheel", "tiller"]
SAILOR = {"head", "cropped", "neck", "shirt", "rolled sleeves", "forearms", "hands", "breeches", "calves", "shoes", "sash"}
CAPTAIN = {"head", "combed", "neck", "captain's coat", "captain's linen", "captain's sash", "hands", "breeches", "boots"}
WORN_BY_CAPTAIN = {"captain's coat", "captain's linen", "captain's sash", "boots", "combed", "beard", "cocked hat"}
REPLACES = {
    "long sleeves": {"rolled sleeves", "forearms"},
    "jacket": {"rolled sleeves", "forearms"},
    # The sash ends would leave their shadow on the hip of a man who wears none.
    "breeches": {"sash"},
    "trousers": {"breeches", "calves", "sash"},
    "stockings": {"calves"},
    "bare feet": {"shoes"},
    "belt": {"sash"},
    "bobbed": {"cropped"},
    "shirt front": {"shirt"},
}
ALONE = {"wheel", "wheel post", "tiller", "tiller post", "coil", "mallet", "iron", "cutlass", "glass"}
# Fraction of the triangles kept in the figure seen beyond 76 m.
FAR = {"head": 0.09, "hands": 0.12, "wheel": 0.17, "cocked hat": 0.20, "combed": 0.16}


def ship(p):
    """Blender's Z-up scene keeps the figure upright: X stays, Y ahead becomes -Y."""
    return p[0], -p[2], p[1]


def back(p):
    return p[0], p[2], -p[1]


def model(part):
    mesh = bpy.data.meshes.new(part.name)
    mesh.from_pydata([ship(p) for p in part.points], [], part.faces)
    mesh.uv_layers.new(name="Swatch").uv.foreach_set("vector", [v for face in part.uvs for uv in face for v in uv])
    mesh.attributes.new("slot", "INT", "FACE").data.foreach_set("value", part.slots)
    mesh.attributes.new("flutter", "FLOAT", "POINT").data.foreach_set("value", [min(1, max(0, v)) for v in part.flutter])
    obj = bpy.data.objects.new(part.name, mesh)
    bpy.context.collection.objects.link(obj)
    for joint in JOINTS:
        if any(joint in w for w in part.weights):
            group = obj.vertex_groups.new(name=joint)
            for i, w in enumerate(part.weights):
                if w.get(joint, 0) > 0:
                    group.add([i], w[joint], "REPLACE")
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=1e-5)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    finish(mesh)
    return obj


def finish(mesh):
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.set_sharp_from_angle(angle=radians(58))
    mesh.update()


def thin(obj, keep):
    """The distant cut of a part, decimated from the near one."""
    copy = obj.copy()
    copy.data = obj.data.copy()
    copy.name = copy.data.name = obj.name + " far"
    bpy.context.collection.objects.link(copy)
    mod = copy.modifiers.new("Distance", "DECIMATE")
    mod.ratio = keep
    mod.use_collapse_triangulate = True
    graph = bpy.context.evaluated_depsgraph_get()
    mesh = bpy.data.meshes.new_from_object(copy.evaluated_get(graph), preserve_all_data_layers=True, depsgraph=graph)
    copy.modifiers.clear()
    copy.data = mesh
    mesh.name = copy.name
    finish(mesh)
    return copy


RAYS = []
for k in range(44):
    # Cosine-weighted directions on a golden spiral.
    r = sqrt((k + 0.5) / 44)
    RAYS.append((r * cos(k * 2.399963), r * sin(k * 2.399963), sqrt(1 - r * r)))


def shade(obj, wearing):
    """Bake how much open air each vertex sees among the clothes it is worn with."""
    points, faces = [], []
    for other in wearing:
        at = len(points)
        points += [v.co.copy() for v in other.data.vertices]
        faces += [[at + i for i in p.vertices] for p in other.data.polygons]
    tree = BVHTree.FromPolygons(points, faces)
    reach = 0.32
    values = []
    for v in obj.data.vertices:
        n = v.normal
        u = n.orthogonal().normalized()
        w = n.cross(u)
        light = 0
        for x, y, z in RAYS:
            d = u * x + w * y + n * z
            hit = tree.ray_cast(v.co + n * 0.005, d, reach)[3]
            light += 1 if hit is None else (hit / reach) ** 0.8 * 0.8
        values.append(light / len(RAYS))
    obj.data.attributes.new("air", "FLOAT", "POINT").data.foreach_set("value", values)


def pack(obj):
    """Quantised, welded corners: position, normal, UV, two joints and a weight, dye slot and air."""
    mesh = obj.data
    names = {g.index: JOINTS.index(g.name) for g in obj.vertex_groups}
    slot, air, flutter = (mesh.attributes[k].data for k in ("slot", "air", "flutter"))
    uv, normals = mesh.uv_layers[0].uv, mesh.corner_normals
    skin = []
    for v in mesh.vertices:
        top = sorted(((g.weight, names[g.group]) for g in v.groups), key=lambda x: (-x[0], x[1]))[:2]
        a, b = top[0], top[1] if len(top) > 1 else (0, top[0][1])
        skin.append((a[1], b[1], round(255 * b[0] / (a[0] + b[0]))))
    index, seen, rows = [], {}, []
    for poly in mesh.polygons:
        # Mirroring the axes reverses the winding once.
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            p = back(mesh.vertices[vi].co)
            n = back(normals[li].vector)
            a, b, w = skin[vi]
            row = struct.pack(
                "<3f4b2H4B4B",
                *(round(c, 5) + 0.0 for c in p),
                *(max(-127, min(127, round(127 * c))) for c in n),
                0,
                *(max(0, min(65535, round(65535 * c))) for c in (uv[li].vector.x, 1 - uv[li].vector.y)),
                a,
                b,
                w,
                round(255 * flutter[vi].value),
                slot[poly.index].value,
                round(255 * min(1, max(0, air[vi].value))),
                0,
                0,
            )
            if row not in seen:
                seen[row] = len(rows)
                rows.append(row)
            index.append(seen[row])
    return rows, index


def write_glb(path, objs):
    doc = {
        "asset": {"version": "2.0", "generator": "Maestrale crew wardrobe"},
        "extensionsUsed": ["KHR_mesh_quantization"],
        "extensionsRequired": ["KHR_mesh_quantization"],
        "scene": 0,
        "scenes": [{"nodes": []}],
        "nodes": [],
        "meshes": [],
        "accessors": [],
        "bufferViews": [],
        "images": [{"uri": "crew-cloth.png"}],
        "textures": [{"source": 0}],
        "materials": [{"name": "Deck cloth", "doubleSided": True, "pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0, "roughnessFactor": 0.9}}],
    }
    data = bytearray()
    triangles = {}
    for obj in objs:
        rows, index = pack(obj)
        assert len(rows) < 65536
        view = len(doc["bufferViews"])
        doc["bufferViews"].append({"buffer": 0, "byteOffset": len(data), "byteLength": 28 * len(rows), "byteStride": 28, "target": 34962})
        data += b"".join(rows)
        doc["bufferViews"].append({"buffer": 0, "byteOffset": len(data), "byteLength": 2 * len(index), "target": 34963})
        data += struct.pack(f"<{len(index)}H", *index)
        data += bytes(-len(data) % 4)
        points = [struct.unpack_from("<3f", row) for row in rows]
        first = len(doc["accessors"])
        for name, kind, count, offset, normal in [
            ("POSITION", 5126, "VEC3", 0, False),
            ("NORMAL", 5120, "VEC3", 12, True),
            ("TEXCOORD_0", 5123, "VEC2", 16, True),
            ("_SKIN", 5121, "VEC4", 20, False),
            ("_DRESS", 5121, "VEC4", 24, False),
        ]:
            accessor = {"bufferView": view, "byteOffset": offset, "componentType": kind, "count": len(rows), "type": count}
            if normal:
                accessor["normalized"] = True
            if name == "POSITION":
                accessor["min"] = [min(p[k] for p in points) for k in range(3)]
                accessor["max"] = [max(p[k] for p in points) for k in range(3)]
            doc["accessors"].append(accessor)
        doc["accessors"].append({"bufferView": view + 1, "componentType": 5123, "count": len(index), "type": "SCALAR"})
        attributes = {k: first + i for i, k in enumerate(("POSITION", "NORMAL", "TEXCOORD_0", "_SKIN", "_DRESS"))}
        doc["scenes"][0]["nodes"].append(len(doc["nodes"]))
        doc["nodes"].append({"name": obj.name, "mesh": len(doc["meshes"])})
        doc["meshes"].append({"name": obj.name, "primitives": [{"attributes": attributes, "indices": first + 5, "material": 0}]})
        triangles[obj.name] = len(index) // 3
    doc["buffers"] = [{"byteLength": len(data)}]
    head = json.dumps(doc, separators=(",", ":")).encode()
    head += b" " * (-len(head) % 4)
    path.write_bytes(
        struct.pack("<4sIIII", b"glTF", 2, 28 + len(head) + len(data), len(head), 0x4E4F534A)
        + head
        + struct.pack("<I4s", len(data), b"BIN\0")
        + bytes(data)
    )
    return triangles


def fingerprint():
    """Refresh this build's lines among the exports the game loads."""
    record = HERE.parent / "ships/exports.sha256"
    lines = {line[66:]: line for line in record.read_text(encoding="utf8").splitlines()}
    for name in ("crew.glb", "crew-cloth.png"):
        lines[name] = f"{sha256((PUBLIC / name).read_bytes()).hexdigest()}  {name}"
    record.write_text("".join(lines[k] + "\n" for k in sorted(lines)), encoding="utf8", newline="\n")


bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0
PUBLIC.mkdir(parents=True, exist_ok=True)
cloth.paint(PUBLIC / "crew-cloth.png")

near = {}
for part in [*heads(), *garments(), *fittings()]:
    near[part.name] = model(part)
for name, obj in near.items():
    if name in ALONE:
        wearing = {name}
    else:
        wearing = ((CAPTAIN if name in WORN_BY_CAPTAIN else SAILOR) - REPLACES.get(name, set())) | {name}
    shade(obj, [near[k] for k in sorted(wearing)])
far = {name: thin(obj, FAR.get(name, 0.115)) for name, obj in near.items()}
triangles = write_glb(PUBLIC / "crew.glb", [*near.values(), *far.values()])

SPEC.write_text(
    json.dumps(
        {
            "joints": JOINTS,
            "pivots": {k: [round(v, 5) for v in p] for k, p in loft.BONES.items()},
            "limbs": {"upper": loft.UPPER, "fore": loft.FORE, "grip": [loft.HAND, 0.031], "thigh": loft.THIGH, "shin": loft.SHIN, "ankle": loft.ANKLE},
            "helm": {"hub": HUB, "rim": RIM, "pintle": PINTLE},
            "slots": ["fixed", "skin", "hair", "shirt", "legs", "coat", "vest", "hat", "scarf", "sash", "shoes", "striped"],
            "white": cloth.WHITE,
            "rope": [round(v, 5) for v in cloth.cell("rope", 0, 0, 0.5, 1)],
            "parts": sorted(near),
        },
        indent=2,
    )
    + "\n",
    encoding="utf8",
    newline="\n",
)
fingerprint()
print("TRIANGLES", json.dumps(triangles))

for obj in far.values():
    obj.hide_set(True)
    obj.hide_render = True

preview = os.environ.get("CREW_PREVIEW")
if preview:
    from preview import line_up

    line_up(near, PUBLIC / "crew-cloth.png", preview)
else:
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE / "crew.blend"), compress=True)
