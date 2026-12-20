"""Run with Blender 5.2 LTS in background. See docs/provenance/kraken.md."""

import argparse
import json
import struct
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np
from mathutils import Euler, Matrix, Quaternion, Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.dont_write_bytecode = True
from motion import (
    ARMS,
    FIN_RAYS,
    FPS,
    JAW,
    MANTLE,
    ROOT,
    SECONDS,
    TIP,
    TIP_ORIGIN,
    Arm,
    arm_name,
    body,
    close_lids,
    eye_name,
    fin,
    fin_name,
    hood,
    lid_name,
    reach,
)
from pigment import paint, relief, roughness
from sculpt import BASE, CUPS, EYES, build_skin, socket

ROOT_DIR = HERE.parents[2]
PUBLIC = ROOT_DIR / "frontend/apps/ocean-lab/public/assets/kraken"
REVIEW = ROOT_DIR / "frontend/lab-captures/kraken-motion"


def blender(p):
    return p[0], -p[2], p[1]


def new_object(name, data):
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    return obj


def armature():
    rig = bpy.data.armatures.new("Storm hunter")
    obj = new_object("Kraken rig", rig)
    bpy.ops.object.mode_set(mode="EDIT")

    def add(name, start, length, parent=None, chain=False):
        bone = rig.edit_bones.new(name)
        bone.head = blender(start)
        bone.tail = bone.head + Vector((0, 0, length))
        bone.roll = 0
        if parent:
            bone.parent = rig.edit_bones[parent]
            bone.use_connect = chain

    add(ROOT, (0, 0, 0), 6)
    add(MANTLE, (0, 7.8, 1.3), 6, ROOT)
    add(JAW, (0, 1.6, -4), 0.72, ROOT)
    add(TIP, TIP_ORIGIN, 0.32, MANTLE)
    for side in (-1, 1):
        for i, (x, y, z) in enumerate(FIN_RAYS):
            add(fin_name(side, i), (side * x, y, z), 0.7, MANTLE)
        add(eye_name(side), socket(side)[0], 0.35, ROOT)
        for upper in (True, False):
            add(lid_name(side, upper), socket(side)[0], 0.25, ROOT)
    for pair, (x, y, z, length, _, count) in enumerate(ARMS):
        for side in (-1, 1):
            parent = ROOT
            for i in range(count):
                name = arm_name(pair, side, i)
                begin, end = reach(i / count), reach((i + 1) / count)
                add(name, (x * side, y + length * begin, z), length * (end - begin), parent, i > 0)
                parent = name
    bpy.ops.object.mode_set(mode="OBJECT")
    rig.display_type = "STICK"
    return obj


def keyframes(rig):
    tracks = {bone.name: [] for bone in rig.pose.bones}
    frames = []
    translations = {ROOT: []}
    scales = []
    for side in (-1, 1):
        translations[eye_name(side)] = []
        for upper in (True, False):
            translations[lid_name(side, upper)] = []
    for f in range(FPS * SECONDS + 1):
        t = f / FPS
        pos, rotation, mantle, jaw = body(t)
        translations[ROOT].append(pos)
        scales.append(hood(t))
        for side in (-1, 1):
            for i in range(len(FIN_RAYS)):
                tracks[fin_name(side, i)].append(Euler(fin(side, i, t), "XYZ").to_quaternion())
            _, normal, _, up = socket(side)
            blink = close_lids(side, t)
            translations[eye_name(side)].append(-0.375 * blink * normal)
            # Clear the curved iris before closing across the pupil.
            outward = normal * (0.267 * (1 - (1 - blink) ** 3))
            for upper in (True, False):
                translations[lid_name(side, upper)].append(
                    outward + up * ((-0.76 if upper else 0.76) * blink)
                )
        tracks[ROOT].append(Euler(rotation, "XYZ").to_quaternion())
        tracks[MANTLE].append(Quaternion((1, 0, 0), mantle))
        tracks[JAW].append(Quaternion((1, 0, 0), -jaw))
        frames.append((pos, np.array(tracks[ROOT][-1].to_matrix()), t))
    arms = [Arm(pair, side) for pair in range(len(ARMS)) for side in (-1, 1)]
    for arm in arms:
        for pose in arm.perform(frames):
            previous = Quaternion()
            for i, (axis, cup) in enumerate(pose):
                up, back = Vector(axis), -Vector(cup)
                q = Matrix((up.cross(back), up, back)).transposed().to_quaternion()
                rel = previous.rotation_difference(q)
                values = tracks[arm_name(arm.pair, arm.side, i)]
                if values and values[-1].dot(rel) < 0:
                    rel.negate()
                values.append(rel)
                previous = q
    action = bpy.data.actions.new("Soundings")
    slot = action.slots.new("OBJECT", rig.name)
    strip = action.layers.new("Choreography").strips.new(type="KEYFRAME")
    bag = strip.channelbag(slot, ensure=True)

    def keys(name, prop, values):
        path = rig.pose.bones[name].path_from_id(prop)
        for i, col in enumerate(zip(*values)):
            curve = bag.fcurves.new(path, index=i)
            curve.keyframe_points.add(len(col))
            curve.keyframe_points.foreach_set("co", [v for f, x in enumerate(col) for v in (f + 1, x)])
            for key in curve.keyframe_points:
                key.interpolation = "LINEAR"
            curve.update()

    keys(MANTLE, "scale", scales)
    for name, values in translations.items():
        keys(name, "location", values)
    for name, values in tracks.items():
        if values:
            keys(name, "rotation_quaternion", values)
    a = rig.animation_data_create()
    a.action = action
    a.action_slot = slot


def skin(rig, image, wet, detail):
    s = build_skin()
    mesh = bpy.data.meshes.new("Storm hunter")
    mesh.from_pydata([blender(v) for v in s.vertices], [], s.faces)
    mesh.update()
    uv = mesh.uv_layers.new(name="Brushed hide")
    uv.data.foreach_set("uv", [v for row in s.uv for v in row])
    labels = (BASE, CUPS, EYES)
    for name in labels:
        mat = bpy.data.materials.new(name)
        if not mat.node_tree:
            mat.use_nodes = True
        mat.use_backface_culling = True
        bsdf = mat.node_tree.nodes.get("Principled BSDF")
        if name == EYES:
            bsdf.inputs["Roughness"].default_value = 0.21
        else:
            texture = mat.node_tree.nodes.new("ShaderNodeTexImage")
            texture.image = wet
            texture.location = (-570, 0)
            channels = mat.node_tree.nodes.new("ShaderNodeSeparateColor")
            channels.location = (-260, 0)
            mat.node_tree.links.new(texture.outputs["Color"], channels.inputs["Color"])
            mat.node_tree.links.new(channels.outputs["Green"], bsdf.inputs["Roughness"])
        if name == BASE:
            texture = mat.node_tree.nodes.new("ShaderNodeTexImage")
            texture.image = detail
            texture.location = (-570, -330)
            normal = mat.node_tree.nodes.new("ShaderNodeNormalMap")
            normal.location = (-260, -330)
            mat.node_tree.links.new(texture.outputs["Color"], normal.inputs["Color"])
            mat.node_tree.links.new(normal.outputs["Normal"], bsdf.inputs["Normal"])
        texture = mat.node_tree.nodes.new("ShaderNodeTexImage")
        texture.image = image
        texture.location = (-350, 290)
        mat.node_tree.links.new(texture.outputs["Color"], bsdf.inputs["Base Color"])
        if name == EYES:
            mat.node_tree.links.new(texture.outputs["Color"], bsdf.inputs["Emission Color"])
            bsdf.inputs["Emission Strength"].default_value = 0.36
        mesh.materials.append(mat)
    mesh.polygons.foreach_set("use_smooth", [True] * len(s.faces))
    mesh.polygons.foreach_set("material_index", [labels.index(p) for p in s.parts])
    obj = new_object(mesh.name, mesh)
    groups = {b.name: obj.vertex_groups.new(name=b.name) for b in rig.data.bones}
    for i, group in enumerate(s.groups):
        for bone, w in group:
            if w > 0:
                groups[bone].add([i], w, "REPLACE")
    obj.parent = rig
    arm = obj.modifiers.new("Eight arms", "ARMATURE")
    arm.object = rig
    return obj


def report(path):
    raw = path.read_bytes()
    size = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20 : 20 + size])
    print(
        "Kraken bytes",
        len(raw),
        "joints",
        len(doc["skins"][0]["joints"]),
        "clips",
        [a["name"] for a in doc["animations"]],
        "channels",
        len(doc["animations"][0]["channels"]),
    )
    for p in doc["meshes"][0]["primitives"]:
        print(
            doc["materials"][p["material"]]["name"], doc["accessors"][p["indices"]]["count"] // 3, "triangles"
        )
    print("Atlas:", [doc["bufferViews"][im["bufferView"]]["byteLength"] for im in doc["images"]])


def author():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    with tempfile.TemporaryDirectory() as work:
        def texture(name, render):
            path = Path(work) / name
            render(path)
            image = bpy.data.images.load(str(path))
            if render is not paint:
                image.colorspace_settings.name = "Non-Color"
            image.pack()
            image.filepath_raw = "//" + name
            return image

        image = texture("pigment.png", paint)
        wet = texture("roughness.png", roughness)
        detail = texture("relief.png", relief)
    scene = bpy.context.scene
    scene.render.fps = FPS
    scene.frame_start = 1
    scene.frame_end = FPS * SECONDS + 1
    rig = armature()
    keyframes(rig)
    skin(rig, image, wet, detail)
    scene.frame_set(1)
    return scene


def export(path):
    path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=str(path),
        export_format="GLB",
        export_image_format="JPEG",
        export_jpeg_quality=92,
        export_yup=True,
        export_skins=True,
        export_texcoords=True,
        export_animations=True,
        export_animation_mode="ACTIONS",
        export_optimize_animation_size=True,
        export_optimize_animation_keep_anim_armature=False,
        export_frame_range=True,
        export_anim_slide_to_zero=True,
        export_morph=False,
        export_all_influences=False,
        export_lights=False,
        export_cameras=False,
        export_copyright="Original Maestrale creature art",
    )
    report(path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--out", type=Path, default=PUBLIC)
    parser.add_argument("--review", action="store_true")
    parser.add_argument("--blend", action="store_true")
    args = parser.parse_args(sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else [])
    scene = author()
    export(args.out / "kraken.glb")
    if args.review or args.blend:
        REVIEW.mkdir(parents=True, exist_ok=True)
        if args.blend:
            scene.frame_set(1 + 7 * FPS)
            bpy.context.preferences.filepaths.save_version = 0
            bpy.ops.wm.save_as_mainfile(filepath=str(REVIEW / "kraken.blend"), compress=True)
        if args.review:
            from review import render

            render(scene, REVIEW)
