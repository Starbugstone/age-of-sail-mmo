"""Original Velastra captain. Run with Blender 5.2 --background --factory-startup --python build.py."""

from math import cos, sin, tau
from pathlib import Path

import bpy

here = Path(__file__).resolve().parent
output = here.parents[2] / "frontend/apps/ocean-lab/public/assets/captain.glb"
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.context.preferences.filepaths.save_version = 0


def point(x, y, z):
    return x, -z, y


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
    bone.tail = point(x, y + 0.10, z)
    if parent:
        bone.parent = arm.edit_bones[parent]


joint("Hips", None, 0, 0.91)
joint("Spine", "Hips", 0, 1.05)
joint("Head", "Spine", 0, 1.49)
for sign, suffix in [(-1, "L"), (1, "R")]:
    joint("Thigh" + suffix, "Hips", 0.103 * sign, 0.89)
    joint("Shin" + suffix, "Thigh" + suffix, 0.103 * sign, 0.49, 0.015)
    joint("Foot" + suffix, "Shin" + suffix, 0.103 * sign, 0.10)
    joint("Arm" + suffix, "Spine", 0.214 * sign, 1.405)
    joint("Elbow" + suffix, "Arm" + suffix, 0.285 * sign, 1.115, -0.02)
    joint("Tail" + suffix, "Hips", 0.103 * sign, 0.935, -0.068)
bpy.ops.object.mode_set(mode="OBJECT")

colors = {
    "Skin": "db9769",
    "Hair": "5c3828",
    "Coat": "21476b",
    "Sash": "c53527",
    "Gold": "efbc59",
    "Hide": "57352a",
    "Boot": "2d2325",
    "Linen": "f5e1b4",
    "Felt": "202631",
    "Eye": "241e21",
    "Rose": "a94d41",
    "Breeches": "96704e",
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

# Elliptical sections in metres. Rows carry blend weights at the knees, elbows and waist.
chunks = {}


def loft(material, bone, rows, n=16, warp=None, part="Uniform"):
    verts, faces, weights, mats, tones = chunks.setdefault(part, ([], [], [], [], []))
    start = len(verts)
    for i, row in enumerate(rows):
        y, x, z, w, d, *blend = row
        for j in range(n):
            angle = tau * j / n
            a, b, c = x + w * sin(angle), y, z + d * cos(angle)
            if warp:
                a, b, c = warp(a, b, c, angle, i)
            verts.append(point(a, b, c))
            weights.append(blend[0] if blend else {bone: 1})
            shade = 0.91 + 0.07 * cos(angle - 0.55) + 0.02 * sin(5 * angle + i * 0.3)
            if material in ("Coat", "Breeches", "Sash", "Linen"):
                shade *= 0.79 + 0.19 * sin(angle * 11 + sin(b * 31 + angle * 4))
            tones.append(shade)
            if i:
                k = start + n * i + j
                l = start + n * i + (j + 1) % n
                faces.append((k - n, l - n, l, k))
                mats.append(material)
    for index, order in [(start, reversed(range(n))), (start + (len(rows) - 1) * n, range(n))]:
        faces.append(tuple(index + j for j in order))
        mats.append(material)


def oval(mat, bone, x, y, z, w, h, d, part="Uniform", n=12):
    rows = []
    for i in range(9):
        t = (i / 8 - 0.5) * 3.05
        rows.append((y + h * sin(t), x, z, w * cos(t), d * cos(t)))
    loft(mat, bone, rows, n, part=part)


def band(mat, bone, y, x, z, w, d, h, part="Uniform", warp=None):
    loft(mat, bone, [(y - h / 2, x, z, w, d), (y + h / 2, x, z, w, d)], 24, warp, part)


for sign, suffix in [(-1, "L"), (1, "R")]:
    x = sign * 0.103
    thigh, shin, foot, tail = [s + suffix for s in ("Thigh", "Shin", "Foot", "Tail")]
    arm, elbow = "Arm" + suffix, "Elbow" + suffix
    loft(
        "Breeches",
        thigh,
        [
            (0.415, x, 0.006, 0.064, 0.073, {shin: 1}),
            (0.489, x, 0.016, 0.081, 0.088, {shin: 0.5, thigh: 0.5}),
            (0.545, x, 0.007, 0.084, 0.085),
            (0.582, x, 0.005, 0.097, 0.097),
            (0.62, x, 0, 0.089, 0.092),
            (0.76, x, 0, 0.102, 0.107),
            (0.88, x, 0, 0.105, 0.118),
            (0.98, x, 0, 0.078, 0.09),
        ],
        24,
    )
    loft(
        "Boot",
        shin,
        [
            (0.06, x, 0, 0.071, 0.085, {foot: 1}),
            (0.108, x, 0, 0.075, 0.08, {shin: 0.55, foot: 0.45}),
            (0.134, x, 0, 0.066, 0.071),
            (0.156, x, 0, 0.073, 0.078),
            (0.18, x, 0, 0.063, 0.071),
            (0.32, x, -0.007, 0.085, 0.091),
            (0.425, x, 0.008, 0.083, 0.086),
            (0.46, x, 0.012, 0.087, 0.09),
        ],
    )
    loft(
        "Hide",
        shin,
        [(0.394, x, 0.01, 0.101, 0.106), (0.455, x, 0.01, 0.091, 0.096), (0.47, x, 0.01, 0.095, 0.1)],
    )
    band("Gold", shin, 0.405, x, 0.01, 0.102, 0.107, 0.009)
    band("Hide", shin, 0.173, x, 0, 0.073, 0.082, 0.026)
    oval("Gold", shin, x + sign * 0.073, 0.173, 0.01, 0.012, 0.02, 0.02)
    loft(
        "Boot",
        foot,
        [
            (0.014, x, 0.066, 0.078, 0.155),
            (0.053, x, 0.069, 0.081, 0.161),
            (0.088, x, 0.055, 0.077, 0.148),
            (0.107, x, 0.019, 0.071, 0.108),
            (0.132, x, -0.003, 0.064, 0.079),
        ],
    )
    band("Hide", foot, 0.027, x, 0.066, 0.083, 0.16, 0.026)

    # Independent flared coat panels with gold piping.
    def hem(a, b, c, t, i):
        return a, b + max(0, 0.84 - b) * max(0, cos(t)) * 0.42, c

    loft(
        "Coat",
        tail,
        [
            (0.662, x, -0.021, 0.151, 0.183),
            (0.809, x, -0.009, 0.122, 0.153),
            (0.938, x, 0, 0.102, 0.126, {tail: 0.4, "Hips": 0.6}),
            (0.998, x, 0, 0.089, 0.113, {"Hips": 1}),
        ],
        24,
        hem,
    )
    band("Gold", tail, 0.673, x, -0.021, 0.152, 0.184, 0.011, warp=hem)
    # Sleeves, elbow bridge, turned cuffs, shirt ruffle and fingers.
    wrist = sign * 0.307
    loft(
        "Coat",
        arm,
        [
            (0.89, wrist, 0.03, 0.063, 0.068, {elbow: 1}),
            (0.982, wrist, 0.009, 0.075, 0.078, {elbow: 1}),
            (1.064, 0.291 * sign, -0.01, 0.07, 0.07, {elbow: 0.92, arm: 0.08}),
            (1.115, 0.285 * sign, -0.02, 0.08, 0.08, {elbow: 0.5, arm: 0.5}),
            (1.16, 0.272 * sign, -0.014, 0.079, 0.081),
            (1.30, sign * 0.251, 0, 0.087, 0.091),
            (1.399, sign * 0.219, 0, 0.089, 0.099),
            (1.453, sign * 0.212, 0, 0.057, 0.065),
            (1.468, sign * 0.21, 0, 0.029, 0.026),
        ],
        20,
    )
    band("Linen", elbow, 0.875, wrist, 0.034, 0.058, 0.061, 0.05)
    loft("Sash", elbow, [(0.892, wrist, 0.034, 0.076, 0.078), (0.988, wrist, 0.01, 0.088, 0.09)])
    for y in [0.905, 0.921, 0.979]:
        band(
            "Gold",
            elbow,
            y,
            wrist,
            0.034 - (y - 0.895) * 0.25,
            0.079 + (y - 0.9) * 0.13,
            0.083 + (y - 0.9) * 0.12,
            0.008,
        )
    oval("Skin", elbow, wrist, 0.81, 0.053, 0.044, 0.078, 0.05)
    for f in range(4):
        oval(
            "Skin",
            elbow,
            wrist - sign * 0.01,
            0.754 + 0.006 * abs(f - 1),
            0.019 + 0.022 * f,
            0.024,
            0.044,
            0.014,
            n=8,
        )
    oval("Skin", elbow, wrist - sign * 0.029, 0.803, 0.096, 0.022, 0.044, 0.025)
    oval("Gold", arm, 0.23 * sign, 1.442, 0, 0.088, 0.028, 0.097)
    oval("Sash", arm, 0.23 * sign, 1.453, 0, 0.076, 0.025, 0.085)

loft(
    "Coat",
    "Spine",
    [
        (0.879, 0, 0, 0.207, 0.142, {"Hips": 1}),
        (0.961, 0, 0, 0.195, 0.133, {"Hips": 1}),
        (1.035, 0, 0, 0.178, 0.124, {"Hips": 0.6, "Spine": 0.4}),
        (1.107, 0, 0, 0.165, 0.118),
        (1.235, 0, 0, 0.2, 0.137),
        (1.329, 0, 0.006, 0.229, 0.145),
        (1.405, 0, 0, 0.246, 0.124),
        (1.452, 0, 0, 0.198, 0.113),
        (1.495, 0, 0, 0.096, 0.086),
    ],
    32,
)
# Cross-body bag strap, shaped along the coat from the satchel to the right epaulette.
loft(
    "Hide",
    "Spine",
    [
        (0.976, -0.116, -0.134, 0.034, 0.016),
        (1.052, -0.066, -0.129, 0.032, 0.011),
        (1.134, -0.026, -0.124, 0.033, 0.011),
        (1.205, 0.019, -0.134, 0.033, 0.011),
        (1.32, 0.081, -0.13, 0.033, 0.012),
        (1.397, 0.127, -0.11, 0.031, 0.013),
        (1.465, 0.163, -0.053, 0.03, 0.021),
    ],
    18,
)
band("Gold", "Spine", 1.224, 0.03, -0.145, 0.033, 0.006, 0.02)
band("Sash", "Hips", 1.004, 0, 0, 0.201, 0.144, 0.101)
band("Hide", "Hips", 0.989, 0, 0, 0.208, 0.15, 0.058)
band("Gold", "Hips", 0.989, 0, 0.149, 0.052, 0.011, 0.053)
band("Boot", "Hips", 0.989, 0, 0.158, 0.039, 0.006, 0.032)
# A leather satchel and brass clasp sit below the belt at the back.
loft(
    "Hide",
    "Hips",
    [
        (0.835, -0.106, -0.153, 0.068, 0.035),
        (0.85, -0.106, -0.159, 0.083, 0.045),
        (0.952, -0.106, -0.148, 0.084, 0.045),
        (0.97, -0.106, -0.137, 0.071, 0.036),
    ],
)
band("Boot", "Hips", 0.929, -0.106, -0.173, 0.083, 0.03, 0.058)
oval("Gold", "Hips", -0.107, 0.907, -0.205, 0.013, 0.013, 0.006)
for sign in [-1, 1]:
    for y, z in [(1.116, 0.111), (1.192, 0.124), (1.268, 0.14), (1.344, 0.139), (1.415, 0.12)]:
        oval("Gold", "Spine", sign * (0.08 + (y - 1.10) * 0.19), y, z - 0.009, 0.014, 0.014, 0.008)
    # Twin sweeping lapels.
    loft(
        "Gold",
        "Spine",
        [
            (1.064, sign * 0.014, 0.121, 0.009, 0.009),
            (1.245, sign * 0.053, 0.132, 0.013, 0.011),
            (1.373, sign * 0.101, 0.128, 0.018, 0.011),
            (1.453, sign * 0.133, 0.083, 0.016, 0.017),
        ],
    )
    # Embroidery framing the back seams.
    loft(
        "Gold",
        "Spine",
        [
            (1.068, sign * 0.091, -0.105, 0.004, 0.004),
            (1.248, sign * 0.119, -0.112, 0.005, 0.004),
            (1.39, sign * 0.171, -0.093, 0.006, 0.005),
            (1.428, sign * 0.198, -0.059, 0.006, 0.005),
        ],
    )
loft(
    "Linen",
    "Spine",
    [
        (1.15, 0, 0.129, 0.017, 0.007),
        (1.3, 0, 0.15, 0.044, 0.014),
        (1.413, 0, 0.127, 0.066, 0.027),
        (1.471, 0, 0.086, 0.049, 0.034),
    ],
)
band("Skin", "Head", 1.505, 0, 0.002, 0.074, 0.073, 0.132)
band("Sash", "Spine", 1.475, 0, 0, 0.122, 0.118, 0.074)
band("Gold", "Spine", 1.5, 0, 0, 0.124, 0.119, 0.009)
oval("Gold", "Spine", 0, 1.433, 0.143, 0.024, 0.026, 0.015)
oval("Sash", "Spine", 0, 1.433, 0.155, 0.014, 0.016, 0.008)

# Cheek, brow, jaw and temples share a continuous surface.
loft(
    "Skin",
    "Head",
    [
        (1.509, 0, 0.071, 0.046, 0.054),
        (1.54, 0, 0.039, 0.079, 0.101),
        (1.572, 0, 0.025, 0.103, 0.119),
        (1.627, 0, 0.016, 0.123, 0.132),
        (1.663, 0, 0.01, 0.122, 0.13),
        (1.704, 0, 0.01, 0.123, 0.136),
        (1.757, 0, 0.007, 0.122, 0.129),
        (1.801, 0, 0, 0.092, 0.102),
        (1.824, 0, 0, 0.042, 0.044),
    ],
    32,
)
for sign in [-1, 1]:
    oval("Skin", "Head", sign * 0.12, 1.618, 0.002, 0.022, 0.043, 0.028)
    oval("Gold", "Head", sign * 0.133, 1.585, 0.012, 0.009, 0.014, 0.009)
    oval("Linen", "Head", sign * 0.046, 1.659, 0.132, 0.029, 0.013, 0.009)
    oval("Eye", "Head", sign * 0.044, 1.658, 0.14, 0.012, 0.013, 0.006)
    oval("Linen", "Head", sign * 0.041, 1.663, 0.146, 0.003, 0.003, 0.002, n=6)
    oval("Hair", "Head", sign * 0.048, 1.684, 0.135, 0.037, 0.008, 0.009)
    for k in range(4):
        oval(
            "Hair",
            "Head",
            sign * (0.103 - 0.006 * k),
            1.661 - 0.019 * k,
            0.053 - 0.047 * k,
            0.035,
            0.086,
            0.042,
        )
    oval("Hair", "Head", sign * 0.047, 1.748, 0.104, 0.073, 0.035, 0.041)
    for k in range(3):
        oval(
            "Hair",
            "Head",
            sign * (0.09 - 0.023 * k),
            1.745 + 0.017 * k,
            0.086 + 0.012 * k,
            0.042,
            0.034,
            0.049,
        )
    oval("Hair", "Head", sign * 0.036, 1.579, 0.144, 0.043, 0.013, 0.016, "Beard")
loft(
    "Skin",
    "Head",
    [(1.609, 0, 0.147, 0.023, 0.02), (1.623, 0, 0.157, 0.021, 0.022), (1.667, 0, 0.137, 0.012, 0.013)],
)
oval("Rose", "Head", 0, 1.566, 0.143, 0.036, 0.006, 0.006)
oval("Hair", "Head", 0, 1.705, -0.03, 0.141, 0.15, 0.148, n=24)
oval("Hair", "Head", 0, 1.79, 0.037, 0.13, 0.076, 0.111, n=24)
# Swept locks along the crown and into the ribbon at the nape.
for k in range(-5, 6):
    x = k * 0.022
    t = abs(k) / 5
    loft(
        "Hair",
        "Head",
        [
            (1.535 + 0.036 * t, x * 0.57, -0.13 + 0.036 * t, 0.018, 0.02),
            (1.605, x, -0.133 + 0.078 * t * t, 0.029, 0.035),
            (1.69, x, -0.159 + 0.073 * t * t, 0.026, 0.034),
            (1.772, x, -0.127 + 0.07 * t * t, 0.028, 0.034),
            (1.835 - 0.013 * t, x * 0.8, -0.012, 0.025, 0.057),
            (1.856 - 0.014 * t, x * 0.53, 0.018, 0.016, 0.034),
        ],
        10,
    )

oval("Hair", "Head", 0, 1.582, -0.08, 0.105, 0.079, 0.074)
loft(
    "Hair",
    "Head",
    [
        (1.471, 0, 0.105, 0.041, 0.046),
        (1.526, 0, 0.066, 0.089, 0.097),
        (1.55, 0, 0.042, 0.109, 0.106),
        (1.574, 0, 0.025, 0.11, 0.101),
    ],
    24,
    part="Beard",
)
loft(
    "Hair",
    "Head",
    [
        (1.272, 0, -0.196, 0.018, 0.022),
        (1.357, 0, -0.176, 0.059, 0.045),
        (1.512, 0, -0.137, 0.042, 0.053),
        (1.604, 0, -0.111, 0.083, 0.061),
    ],
    20,
    part="Queue",
)
band("Sash", "Head", 1.51, 0, -0.139, 0.053, 0.054, 0.043, "Queue")

# Curved, upturned three-corner brim, braided rim, cockade.
loft(
    "Felt",
    "Head",
    [
        (1.736, 0, 0, 0.18, 0.18),
        (1.82, 0, 0, 0.172, 0.177),
        (1.872, 0, 0, 0.142, 0.147),
        (1.887, 0, 0, 0.105, 0.112),
    ],
    32,
    part="Tricorne",
)


def brim(a, b, c, t, i):
    fold = cos(t * 3)
    return a * (1 + 0.21 * fold), b - 0.028 * fold, c * (1 + 0.21 * fold)


loft(
    "Felt",
    "Head",
    [
        (1.74, 0, 0, 0.154, 0.172),
        (1.755, 0, 0, 0.217, 0.227),
        (1.81, 0, 0, 0.243, 0.254),
        (1.858, 0, 0, 0.254, 0.263),
    ],
    48,
    brim,
    "Tricorne",
)
loft(
    "Gold",
    "Head",
    [(1.846, 0, 0, 0.256, 0.265), (1.853, 0, 0, 0.26, 0.27), (1.865, 0, 0, 0.26, 0.27)],
    48,
    brim,
    "Tricorne",
)
oval("Sash", "Head", -0.209, 1.845, 0.087, 0.048, 0.057, 0.04, "Tricorne")
oval("Gold", "Head", -0.233, 1.849, 0.113, 0.029, 0.029, 0.02, "Tricorne")

for part, (verts, faces, weights, mats, tones) in chunks.items():
    mesh = bpy.data.meshes.new(part)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = object_for(part, mesh)
    obj.parent = rig
    names = sorted(set(mats))
    for name in names:
        mesh.materials.append(materials[name])
    for face, mat in zip(mesh.polygons, mats):
        face.material_index = names.index(mat)
        face.use_smooth = len(face.vertices) == 4
    tint = mesh.color_attributes.new(name="Weave", type="FLOAT_COLOR", domain="POINT")
    for i, v in enumerate(tones):
        tint.data[i].color = (v, v, v, 1)
    groups = {b.name: obj.vertex_groups.new(name=b.name) for b in rig.data.bones}
    for i, weight in enumerate(weights):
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
bpy.ops.wm.save_as_mainfile(filepath=str(here / "captain.blend"), compress=True)
bpy.ops.export_scene.gltf(
    filepath=str(output),
    export_format="GLB",
    export_animations=False,
    export_yup=True,
    export_skins=True,
    export_vertex_color="ACTIVE",
    export_all_vertex_colors=True,
)
