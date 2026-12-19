"""Blender background build. Meshes have identity transforms; held poses are relative shape keys and cyclic motion uses vertex weights."""

import argparse
import json
import struct
import sys
from pathlib import Path
import bpy

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True
from atlas import paint
from mesh import Skin
import birds, gull, shag, shearwater, heron, cetaceans, dolphin, whale, seal, goat, striped, sperm, shark

PUBLIC = HERE.parents[2] / "frontend/apps/ocean-lab/public/assets/wildlife"
SPECS = {
    "striped-dolphin": (cetaceans.cetacean, striped, ()),
    "blue-shark": (shark.sculpt, None, ()),
    "sperm-whale": (sperm.sculpt, None, ()),
    "yellow-legged-gull": (birds.bird, gull, ("rest",)),
    "mediterranean-shag": (birds.bird, shag, ("rest", "perch")),
    "bottlenose-dolphin": (cetaceans.cetacean, dolphin, ()),
    "monk-seal": (seal.sculpt, None, ("rest",)),
    "goat": (goat.sculpt, None, ("rest",)),
    "grey-heron": (birds.bird, heron, ("rest",)),
    "scopolis-shearwater": (birds.bird, shearwater, ("rest",)),
    "fin-whale": (cetaceans.cetacean, whale, ()),
}


def blender(p):
    return p.x, -p.z, p.y


def geometry(name, spec, pose):
    sculpt, description, _ = spec
    m = Skin(name)
    if pose == "rest" and name == "goat":
        pose = "graze"
    if pose == "rest" and name == "grey-heron":
        pose = "stand"
    if description is None:
        sculpt(m, pose)
    else:
        sculpt(m, pose, description)
    if pose in ("perch", "stand") or (
        description is None and (sculpt == goat.sculpt or pose == "rest")
    ):
        minimum = min(p.y for p in m.vertices)
        for p in m.vertices:
            p.y -= minimum
    if name in ("bottlenose-dolphin", "fin-whale", "monk-seal"):
        # The swim transform and tail hinges are relative to the mid-length of the neutral body.
        z_offset = {"bottlenose-dolphin": -0.017, "fin-whale": 0.034, "monk-seal": -0.064}[name]
    elif name == "goat":
        z_offset = -0.0415
    else:
        z_offset = 0.0
    for p in m.vertices:
        p.z -= z_offset
    return m


def joint_positions(name, spec):
    _, s, _ = spec
    if name in ("yellow-legged-gull", "mediterranean-shag", "scopolis-shearwater", "grey-heron"):
        root = 0.073 * s.length
        u, lead, chord, camber = s.wing[2]
        return {
            "shoulder": (
                root,
                s.wing[0][3] * s.length,
                (s.wing[0][1] - 0.5 * s.wing[0][2]) * s.length,
            ),
            "wrist": (
                root + (s.span / 2 - root) * u,
                camber * s.length,
                (lead - chord / 2) * s.length,
            ),
        }
    if name == "goat":
        return {
            "hip." + end + side: (sign * 0.098, 0.553, z + 0.0415)
            for end, z in [("f", 0.217), ("h", -0.30)]
            for side, sign in [("l", 1), ("r", -1)]
        }
    if name == "monk-seal":
        return {"fluke": (0, -0.021 * 2.42, -0.337 * 2.42 + 0.064)}
    if name == "striped-dolphin":
        return {"fluke": (0, 0, -0.98)}
    if name == "blue-shark":
        return {"fluke": (0, 0, -0.94)}
    if name == "sperm-whale":
        return {"fluke": (0, 0, -6.825), "blowhole": sperm.spout}
    shift = 0.017 if name == "bottlenose-dolphin" else -0.034
    joints = {"fluke": (0, s.fluke[0][1] * s.length, s.fluke[0][2] * s.length + shift)}
    if name == "fin-whale":
        joints["blowhole"] = (0, s.spout[1] * s.length, s.spout[2] * s.length + shift)
    return joints


def glb_summary(path):
    raw = path.read_bytes()
    size = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20 : 20 + size])
    prim = doc["meshes"][0]["primitives"][0]
    for attr in (
        "POSITION",
        "NORMAL",
        "TEXCOORD_0",
        "_WILD_WING",
        "_WILD_TIP",
        "_WILD_LEG",
        "_WILD_HEAD",
    ):
        if attr not in prim["attributes"]:
            raise ValueError(f"{path.name}: missing {attr}")
    for target in prim.get("targets", []):
        if "POSITION" not in target or "NORMAL" not in target:
            raise ValueError("Missing morph data")
    return doc["accessors"][prim["indices"]]["count"] // 3


def build(name, spec, dest):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    base = geometry(name, spec, "base")
    mesh = bpy.data.meshes.new(name + ".lod0c")
    mesh.from_pydata([blender(p) for p in base.vertices], [], base.faces)
    mesh.update()
    uv = mesh.uv_layers.new(name="Wildlife atlas")
    for face, coords in zip(mesh.polygons, base.uvs):
        face.use_smooth = True
        for i, pair in zip(face.loop_indices, coords):
            uv.data[i].uv = pair
    obj = bpy.data.objects.new(mesh.name, mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    for i, attr in enumerate(("_WILD_WING", "_WILD_TIP", "_WILD_LEG", "_WILD_HEAD")):
        layer = mesh.attributes.new(attr, "FLOAT", "POINT")
        layer.data.foreach_set("value", [values[i] for values in base.anim])
    if spec[2]:
        obj.shape_key_add(name="Basis")
    for pose in spec[2]:
        shape = geometry(name, spec, pose)
        if shape.faces != base.faces:
            raise ValueError("Incompatible pose topology: " + pose)
        key = obj.shape_key_add(name=pose)
        key.data.foreach_set("co", [n for p in shape.vertices for n in blender(p)])
    for joint, (x, y, z) in joint_positions(name, spec).items():
        empty = bpy.data.objects.new(name + ".joint." + joint, None)
        bpy.context.collection.objects.link(empty)
        empty.location = (x, -z, y)
        empty.select_set(True)
    path = dest / (name + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        use_selection=True,
        export_yup=True,
        export_morph=True,
        export_morph_normal=True,
        export_animations=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="NONE",
        export_attributes=True,
        export_unused_images=False,
    )
    print("WILDLIFE", name, glb_summary(path), "triangles")


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--out", type=Path, default=PUBLIC)
    args.add_argument("--species", choices=SPECS, nargs="+")
    opts = args.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
    opts.out.mkdir(exist_ok=True, parents=True)
    paint(opts.out / "wildlife.png")
    for name in opts.species or SPECS:
        build(name, SPECS[name], opts.out)
