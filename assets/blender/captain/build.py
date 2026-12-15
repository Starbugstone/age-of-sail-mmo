"""Original Velastra captain. Run with Blender 5.2 --background --factory-startup --python build.py."""

from pathlib import Path
import sys

import bpy

here = Path(__file__).resolve().parent
output = here.parents[2] / "frontend/apps/ocean-lab/public/assets/captain.glb"
sys.dont_write_bytecode = True
sys.path.insert(0, str(here))

from workshop import chunks, clamp, point
from portrait import make_portrait
from uniform import make_uniform
from fitting import shape, tresses

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0


def object_for(name, data):
    obj = bpy.data.objects.new(name, data)
    bpy.context.collection.objects.link(obj)
    return obj


arm = bpy.data.armatures.new("Quay")
rig = object_for("CaptainRig", arm)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")


def joint(name, parent, x, y, z=0):
    bone = arm.edit_bones.new(name)
    bone.head = point(x, y, z)
    bone.tail = point(x, y + 100, z)
    if parent:
        bone.parent = arm.edit_bones[parent]


joint("Hips", None, 0, 910)
joint("Spine", "Hips", 0, 1050)
joint("Chest", "Spine", 0, 1190)
joint("Neck", "Chest", 0, 1465, 5)
joint("Head", "Neck", 0, 1530, 8)
joint("Ponytail", "Head", 0, 1550, -110)
joint("Satchel", "Hips", -112, 965, -140)
for sign, suffix in [(-1, "L"), (1, "R")]:
    joint("Thigh" + suffix, "Hips", 92 * sign, 907)
    joint("Shin" + suffix, "Thigh" + suffix, 107 * sign, 492, 17)
    joint("Foot" + suffix, "Shin" + suffix, 117 * sign, 94)
    joint("Toes" + suffix, "Foot" + suffix, 117 * sign, 3, 122)
    joint("Shoulder" + suffix, "Chest", 38 * sign, 1428)
    joint("Arm" + suffix, "Shoulder" + suffix, 194 * sign, 1428)
    joint("Elbow" + suffix, "Arm" + suffix, 262 * sign, 1118, -23)
    joint("Wrist" + suffix, "Elbow" + suffix, 282 * sign, 846, 43)
    joint("Fingers" + suffix, "Wrist" + suffix, 282 * sign, 772, 53)
    joint("Tail" + suffix, "Hips", 98 * sign, 946, -65)
bpy.ops.object.mode_set(mode="OBJECT")

colors = {
    "Skin": "dea071",
    "Hair": "603827",
    "Coat": "21476b",
    "Sash": "d84830",
    "Gold": "dfac5e",
    "Hide": "774531",
    "Boot": "3c2a27",
    "Linen": "f5e1c0",
    "Felt": "222530",
    "Eye": "201822",
    "Breeches": "9e7957",
}
materials = {}
for name, tint in colors.items():
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = [pow(v / 255, 2.2) for v in bytes.fromhex(tint)] + [1]
    mat.roughness = 0.42 if name == "Gold" else 0.83
    shader = mat.node_tree.nodes.get("Principled BSDF")
    shader.inputs["Base Color"].default_value = mat.diffuse_color
    shader.inputs["Roughness"].default_value = mat.roughness
    materials[name] = mat

make_portrait()
make_uniform()
tresses()
blink, *_ = chunks.pop("Blink")


def ease(t):
    x = clamp(t)
    return x * x * (3 - 2 * x)


def skin(position, binding):
    """Keep the braid, shoulder seams, cross belt and jacket moving as one surface."""
    x, back, y = position
    side = "R" if x > 0 else "L"
    weight = {key: value for key, value in binding.items() if value}

    def share(source, target, amount):
        if source in weight and amount:
            part = weight[source] * amount
            weight[source] -= part
            weight[target] = part

    share("Spine", "Chest", ease((y - 1.10) / 0.24))
    share("Chest", "Shoulder" + side, ease((abs(x) - 0.060) / 0.133) * ease((y - 1.302) / 0.149))
    # Keep the cap on the shoulder socket as the humerus swings underneath it.
    share("Arm" + side, "Shoulder" + side, ease((y - 1.365) / 0.115))
    share("Foot" + side, "Toes" + side, ease((-back - 0.105) / 0.035))
    return {key: value for key, value in weight.items() if value}


for part, (verts, faces, weights, mats, tones) in chunks.items():
    mesh = bpy.data.meshes.new(part)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = object_for(part, mesh)
    if part == "Lids":
        obj.shape_key_add(name="Basis")
        closed = obj.shape_key_add(name="Blink")
        closed.value = 0
        for vertex, position in zip(closed.data, blink, strict=True):
            vertex.co = position
    if part in {"Uniform", "Beard"}:
        obj.shape_key_add(name="Basis")
        alternate = obj.shape_key_add(name="Female")
        fabric = {index: mat for face, mat in zip(faces, mats, strict=True) for index in face}
        for i, vertex in enumerate(alternate.data):
            vertex.co = shape(verts[i], weights[i], fabric[i])
    if part == "Tresses":
        obj.hide_render = True
        obj.hide_set(True)
    obj.parent = rig
    names = sorted(set(mats))
    for name in names:
        mesh.materials.append(materials[name])
    for face, mat in zip(mesh.polygons, mats):
        face.material_index = names.index(mat)
        face.use_smooth = len(face.vertices) == 4
    # Blender 5.2 compares the attribute name with the glTF semantic on later
    # material slots. Keep them identical or those slots export solid white.
    tint = mesh.color_attributes.new(name="COLOR_0", type="FLOAT_COLOR", domain="POINT")
    for i, v in enumerate(tones):
        tint.data[i].color = (*map(clamp, v), 1)
    groups = {b.name: obj.vertex_groups.new(name=b.name) for b in rig.data.bones}
    for i, weight in enumerate(weights):
        if part == "Queue":
            free = clamp((1.56 - verts[i][2]) / 0.045)
            weight = {"Head": 1 - free, "Ponytail": free}
        weight = skin(verts[i], weight)
        assert 1 <= len(weight) <= 4 and all(0 <= v <= 1 for v in weight.values())
        assert abs(sum(weight.values()) - 1) < 0.0001
        for name, value in weight.items():
            groups[name].add([i], value, "REPLACE")
    obj.modifiers.new("Captain", "ARMATURE").object = rig
    assert not mesh.validate()
    print(part, len(verts), len(mesh.loop_triangles))

for area in bpy.context.screen.areas:
    if area.type == "VIEW_3D":
        view = area.spaces.active.region_3d
        view.view_location = (0, 0, 0.94)
        view.view_distance = 3.2
        view.view_rotation = (0.7071068, 0.7071068, 0, 0)
        area.spaces.active.shading.color_type = "MATERIAL"

# In glTF the renderer multiplies the base factor by COLOR_0 automatically. Make
# that same paint visible in the editable scene when switching to material preview.
for mat in materials.values():
    tree = mat.node_tree
    paint = tree.nodes.new("ShaderNodeVertexColor")
    paint.layer_name = "COLOR_0"
    paint.location = (-710, 300)
    multiply = tree.nodes.new("ShaderNodeMix")
    multiply.data_type = "RGBA"
    multiply.location = (-490, 300)
    multiply.blend_type = "MULTIPLY"
    multiply.inputs[0].default_value = 1
    multiply.inputs[6].default_value = mat.diffuse_color
    tree.links.new(paint.outputs["Color"], multiply.inputs[7])
    tree.links.new(multiply.outputs[2], tree.nodes["Principled BSDF"].inputs["Base Color"])
bpy.ops.wm.save_as_mainfile(filepath=str(here / "captain.blend"), compress=True)
bpy.ops.export_scene.gltf(
    filepath=str(output),
    export_format="GLB",
    export_animations=False,
    export_yup=True,
    export_skins=True,
    export_try_sparse_sk=True,
    export_vertex_color="MATERIAL",
    export_all_vertex_colors=False,
)
