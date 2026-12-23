"""Run with Blender 5.2 --background --python-exit-code 1 --python build.py."""

import json
import struct
import sys
from hashlib import sha256
from pathlib import Path
import bpy
import numpy as np

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))
from paint import paint
from shipyard import Batch, blender_point
from hull import hull, skin, waterline
from ground_tackle import bower
from crew import capstan_deck, handspike, stations
from deck_gear import deck_gear
from sailmaker import rigging

PUBLIC = HERE.parents[2] / "frontend/apps/ocean-lab/public/assets/ships"
FLEET = {
    "hero-merchant": (30, 8, 1, 0),
    "lateen-coaster": (16, 4.7, 0.60, 1),
    "three-mast-trader": (27, 7.1, 0.90, 1),
}
# Other rigs stepped in the same three hulls. They keep the hull's id, size, stations and floats.
RIGS = {"felucca": "lateen-coaster", "xebec": "three-mast-trader"}


def materials():
    mat = bpy.data.materials.new("Shipwright")
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    link = mat.node_tree.links.new
    shader = nodes.get("Principled BSDF")

    def image(name, x, y):
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = bpy.data.images.load(str(PUBLIC / (name + ".png")))
        tex.image.name = name
        tex.location = (x, y)
        return tex

    color = image("shipwright", -560, 300)
    link(color.outputs["Color"], shader.inputs["Base Color"])
    orm = image("surfaces", -600, -10)
    orm.image.colorspace_settings.name = "Non-Color"
    channels = nodes.new("ShaderNodeSeparateColor")
    channels.location = (-295, -15)
    link(orm.outputs["Color"], channels.inputs[0])
    link(channels.outputs["Green"], shader.inputs["Roughness"])
    link(channels.outputs["Blue"], shader.inputs["Metallic"])
    glass = bpy.data.materials.new("LanternGlass")
    glass.use_nodes = True
    bsdf = glass.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.56, 0.30, 0.087, 1)
    bsdf.inputs["Roughness"].default_value = 0.31
    bsdf.inputs["Emission Color"].default_value = (1, 0.43, 0.09, 1)
    bsdf.inputs["Emission Strength"].default_value = 1
    return mat, glass


def armature(bones, scale):
    arm = bpy.data.armatures.new("Rig plan")
    obj = bpy.data.objects.new("Trim", arm)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    for name, (p, axis) in bones.items():
        bone = arm.edit_bones.new(name)
        x, y, z = [a * b for a, b in zip(p, scale)]
        bone.head = blender_point((x, y, z))
        bone.tail = blender_point(
            (x + axis[0] * scale[0] * 0.4, y + axis[1] * scale[1] * 0.4, z + axis[2] * scale[2] * 0.4)
        )
    bpy.ops.object.mode_set(mode="OBJECT")
    obj.select_set(False)
    return obj


def quantize(doc, old):
    """Narrow every attribute that does not need 32 bits: normals to bytes, atlas coordinates to
    shorts, shades and joint shares to bytes. Positions and their blend shapes stay in floats."""
    float_type, byte, ubyte, ushort = 5126, 5120, 5121, 5123
    source = {float_type: "<f4", ushort: "<u2", ubyte: "u1"}
    kinds = {}
    for mesh in doc["meshes"]:
        for prim in mesh["primitives"]:
            for name, index in prim["attributes"].items():
                kinds[index] = name
            for target in prim.get("targets", []):
                kinds[target["NORMAL"]] = "NORMAL"
    views, binary = [], bytearray()

    def store(data, stride=None, target=None):
        view = {"buffer": 0, "byteOffset": len(binary), "byteLength": len(data)}
        if stride:
            view["byteStride"] = stride
        if target:
            view["target"] = target
        binary.extend(data)
        binary.extend(bytes(-len(binary) % 4))
        views.append(view)
        return len(views) - 1

    def raw(view, offset=0):
        view = doc["bufferViews"][view]
        at = view.get("byteOffset", 0)
        return old[at + offset : at + view["byteLength"]], view.get("target")

    def narrow(values, kind):
        """Bytes of the attribute, its component type and how many of its components are padding."""
        if kind == "NORMAL":
            return np.rint(np.clip(values, -1, 1) * 127).astype("i1"), byte, 1
        if kind == "TEXCOORD_0":
            return np.rint(np.clip(values, 0, 1) * 65535).astype("<u2"), ushort, 0
        shares = np.rint(values * 255).astype(int)
        if kind == "WEIGHTS_0":
            shares[np.arange(len(shares)), values.argmax(axis=1)] += 255 - shares.sum(axis=1)
        return shares.astype("u1"), ubyte, 0

    for index, accessor in enumerate(doc["accessors"]):
        kind = kinds.get(index)
        width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4, "MAT4": 16}[accessor["type"]]
        small = kind in ("NORMAL", "TEXCOORD_0", "COLOR_0", "WEIGHTS_0")
        component = accessor["componentType"]
        if "sparse" in accessor:
            sparse = accessor["sparse"]
            data, _ = raw(sparse["indices"]["bufferView"], sparse["indices"].pop("byteOffset", 0))
            sparse["indices"]["bufferView"] = store(data)
            data, _ = raw(sparse["values"]["bufferView"], sparse["values"].pop("byteOffset", 0))
            if small:
                values = np.frombuffer(data, "<f4", sparse["count"] * width).reshape(-1, width)
                values, accessor["componentType"], _ = narrow(values, kind)
                data = values.tobytes()
            sparse["values"]["bufferView"] = store(data)
        if "bufferView" in accessor:
            data, target = raw(accessor["bufferView"], accessor.pop("byteOffset", 0))
            stride = None
            if small:
                values = np.frombuffer(data, source[component], accessor["count"] * width).reshape(-1, width)
                values = values / (1 if component == float_type else np.iinfo(source[component]).max)
                values, accessor["componentType"], pad = narrow(values, kind)
                if pad:
                    values = np.pad(values, ((0, 0), (0, pad)))
                    stride = values.shape[1]
                data = values.tobytes()
            accessor["bufferView"] = store(data, stride, target)
        if small:
            accessor["normalized"] = True
            accessor.pop("min", None)
            accessor.pop("max", None)
    doc["bufferViews"] = views
    for key in ("extensionsUsed", "extensionsRequired"):
        doc[key] = sorted({*doc.get(key, []), "KHR_mesh_quantization"})
    return binary


def external_images(path):
    """Blender embeds PNGs in GLB. Share identical atlases across the fleet via relative URIs."""
    raw = path.read_bytes()
    size = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20 : 20 + size])
    old = raw[28 + size :]
    remove = set()
    for im in doc["images"]:
        idx = im.pop("bufferView")
        view = doc["bufferViews"][idx]
        payload = old[view.get("byteOffset", 0) : view.get("byteOffset", 0) + view["byteLength"]]
        # The source surface PNG also carries the cloth transmission mask in alpha.
        file = im["name"] + ".png"
        target = PUBLIC / file
        if file == "shipwright.png" and payload != target.read_bytes():
            raise ValueError(f"Exported texture differs from atlas: {file}")
        im["uri"] = file
        remove.add(idx)
    views = []
    binary = bytearray()
    remap = {}
    for i, view in enumerate(doc["bufferViews"]):
        if i in remove:
            continue
        remap[i] = len(views)
        at = view.get("byteOffset", 0)
        data = old[at : at + view["byteLength"]]
        view["byteOffset"] = len(binary)
        binary.extend(data)
        binary.extend(bytes((-len(binary)) % 4))
        views.append(view)
    for ac in doc["accessors"]:
        if "bufferView" in ac:
            ac["bufferView"] = remap[ac["bufferView"]]
        if "sparse" in ac:
            for k in ("indices", "values"):
                v = ac["sparse"][k]
                v["bufferView"] = remap[v["bufferView"]]
    doc["bufferViews"] = views
    binary = quantize(doc, bytes(binary))
    doc["buffers"][0]["byteLength"] = len(binary)
    desc = json.dumps(doc, separators=(",", ":")).encode()
    desc += b" " * ((-len(desc)) % 4)
    path.write_bytes(
        struct.pack("<4sIIII", b"glTF", 2, 28 + len(desc) + len(binary), len(desc), 0x4E4F534A)
        + desc
        + struct.pack("<I4s", len(binary), b"BIN\0")
        + binary
    )


def build(rig, kind, length, beam, vertical, minlod):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version = 0
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scale = (beam / 8, vertical, length / 30)
    mat, glassmat = materials()
    bones = {}
    rig_meshes = []
    lod_objects = {}
    for lod in range(minlod, 3):
        h, r, g = Batch(), Batch(), Batch()
        anchors = hull(h, g, lod, kind)
        anchors.update(rigging(h, r, bones, rig, lod))
        anchors.update(deck_gear(h, g, lod, kind, rig))
        anchors.update(bower(h, r, bones, lod))
        anchors.update(handspike(r, bones, kind, scale, lod))
        h.contact_shade()
        rig_mesh = r.object(f"LOD{lod}_Rig", mat, scale)
        rig_meshes.append(rig_mesh)
        lod_objects[lod] = [
            h.object(f"LOD{lod}_Hull", mat, scale),
            rig_mesh,
            g.object(f"LOD{lod}_Glass", glassmat, scale),
        ]
        if lod == minlod:
            # The far model drops the mast lamps. Their light still falls on her deck.
            plan, lamps = (h, r), {k: v for k, v in anchors.items() if k.startswith("lamp")}
    skeleton = armature(bones, scale)
    for obj in rig_meshes:
        modifier = obj.modifiers.new("Yards and stays", "ARMATURE")
        modifier.object = skeleton
        obj.parent = skeleton

    def point(p):
        return {key: (round(v * s, 4) or 0) for key, v, s in zip("xyz", p, scale)}

    buoy = []
    for s in (-0.90, -0.43, 0.30, 0.85):
        x, y, z = waterline(s)
        buoy.extend([point((side * x * 0.92, 0, z)) for side in (-1, 1)])
    anchors.update(lamps)
    for name, s in (("bowWake", 1), ("sternWake", -1)):
        anchors[name] = (0, 0, waterline(s)[2])
    for name, side in (("bowSprayPort", -1), ("bowSprayStarboard", 1)):
        x, y, z = waterline(0.85)
        anchors[name] = (side * x, 0, z)
    # Both sides share the same ornamental band on the painted strake.
    for i, s in enumerate((-0.24, -0.08, 0.08, 0.24)):
        anchors[f"ornament{i}"] = skin(s, 0.82, 1)
    crew = stations(kind, scale)
    spec = dict(
        id=kind,
        lengthM=length,
        beamM=beam,
        buoyancyPoints=buoy,
        crewStations=crew,
        capstanDeck=capstan_deck(kind, scale),
        anchors={k: point(v) for k, v in anchors.items()},
        # What throws shade: each sheet on its joint, the sticks and the fans of shrouds.
        shade=dict(
            canvas=[dict(joint=name, corners=[point(p) for p in corners]) for name, corners in plan[1].canvas],
            masts=[dict(foot=point(a), head=point(b), radius=round(r * scale[0], 3)) for a, b, r in plan[0].masts],
            shrouds=[[point(p) for p in fan] for fan in plan[0].shrouds],
        ),
    )
    spec_dir = HERE.parents[2] / "frontend/packages/ships/src/specs"
    spec_dir.mkdir(exist_ok=True, parents=True)
    (spec_dir / (rig + ".json")).write_text(json.dumps(spec, indent=2) + "\n", encoding="utf8", newline="\n")
    path = PUBLIC / (rig + ".glb")
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        export_animations=False,
        export_yup=True,
        export_morph_normal=True,
        export_morph_tangent=False,
        export_vertex_color="ACTIVE",
        export_all_vertex_colors=True,
        export_image_format="AUTO",
        export_skins=True,
    )
    external_images(path)
    for lod, objs in lod_objects.items():
        for obj in objs:
            obj.hide_set(lod != minlod)
            obj.hide_render = lod != minlod
    # Lower LODs remain editable; the native file opens on a single ship.
    for area in bpy.context.screen.areas:
        if area.type == "VIEW_3D":
            area.spaces.active.region_3d.view_distance = 46
            area.spaces.active.region_3d.view_location = (0, 0, 9)
            area.spaces.active.shading.color_type = "TEXTURE"
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE / (rig + ".blend")), compress=True, relative_remap=True)
    bpy.ops.file.make_paths_relative()
    bpy.ops.wm.save_as_mainfile(filepath=str(HERE / (rig + ".blend")), compress=True)


PUBLIC.mkdir(parents=True, exist_ok=True)
paint(PUBLIC)
for rig, kind in {**dict(zip(FLEET, FLEET)), **RIGS}.items():
    build(rig, kind, *FLEET[kind])
# Fingerprints of everything the game loads, the crew from ../crew included. A rebuild that leaves this file alone was byte-identical.
loaded = sorted(path for kind in ("*.glb", "*.png") for path in PUBLIC.glob(kind))
(HERE / "exports.sha256").write_text(
    "".join(f"{sha256(path.read_bytes()).hexdigest()}  {path.name}\n" for path in loaded), encoding="utf8", newline="\n"
)
