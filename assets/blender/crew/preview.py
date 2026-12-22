"""A line-up of dressed figures for judging the models without starting the game."""

from math import radians

import bpy
from mathutils import Euler

DYES = {
    1: (0.42, 0.20, 0.115), 2: (0.045, 0.026, 0.017), 3: (0.62, 0.55, 0.42), 4: (0.10, 0.12, 0.14), 5: (0.018, 0.055, 0.12),
    6: (0.30, 0.20, 0.10), 7: (0.30, 0.03, 0.025), 8: (0.33, 0.045, 0.03), 9: (0.38, 0.05, 0.035), 10: (0.045, 0.026, 0.018), 11: (0.62, 0.55, 0.42),
}
FIGURES = [
    ["head", "neck", "cropped", "long cap", "shirt", "rolled sleeves", "forearms", "hands", "breeches", "calves", "bare feet", "sash", "neckerchief"],
    ["head", "neck", "combed", "queue", "beard", "round hat", "shirt front", "jacket", "hands", "trousers", "shoes"],
    ["head", "neck", "cropped", "queue", "kerchief", "shirt", "waistcoat", "rolled sleeves", "forearms", "hands", "trousers", "bare feet", "belt"],
    ["head", "neck", "cropped", "beard", "knit cap", "shirt", "long sleeves", "hands", "breeches", "stockings", "shoes", "sash"],
    ["head", "neck", "combed", "beard", "queue", "cocked hat", "captain's coat", "captain's linen", "captain's sash", "hands", "breeches", "boots"],
]


def line_up(near, atlas, path):
    scene = bpy.context.scene
    image = bpy.data.images.load(str(atlas))
    materials = {}
    for slot in range(12):
        mat = materials[slot] = bpy.data.materials.new(f"dye {slot}")
        mat.use_nodes = True
        nodes, link = mat.node_tree.nodes, mat.node_tree.links.new
        shader = nodes.get("Principled BSDF")
        shader.inputs["Roughness"].default_value = 0.9
        tex = nodes.new("ShaderNodeTexImage")
        tex.image = image
        air = nodes.new("ShaderNodeAttribute")
        air.attribute_name = "air"
        tint = nodes.new("ShaderNodeMix")
        tint.data_type, tint.blend_type = "RGBA", "MULTIPLY"
        tint.inputs[0].default_value = 1
        dark = nodes.new("ShaderNodeMix")
        dark.data_type, dark.blend_type = "RGBA", "MULTIPLY"
        dark.inputs[0].default_value = 1
        link(tex.outputs[0], tint.inputs[6])
        c = DYES.get(slot, (0.72, 0.72, 0.72))
        tint.inputs[7].default_value = (*[v / 0.72 for v in c], 1)
        link(tint.outputs[2], dark.inputs[6])
        link(air.outputs["Color"], dark.inputs[7])
        link(dark.outputs[2], shader.inputs["Base Color"])
    for obj in near.values():
        obj.hide_render = True
        slots = [0] * len(obj.data.polygons)
        obj.data.attributes["slot"].data.foreach_get("value", slots)
        used = sorted(set(slots))
        for s in used:
            obj.data.materials.append(materials[s])
        obj.data.polygons.foreach_set("material_index", [used.index(s) for s in slots])
    for k, outfit in enumerate(FIGURES):
        for n, turn in enumerate((-28, 150)):
            for name in outfit:
                obj = bpy.data.objects.new(f"{name} {k} {n}", near[name].data)
                obj.location = (0.95 * (k - 2), 0, -2.0 * n)
                obj.rotation_euler = (0, 0, radians(turn + 6 * k))
                bpy.context.collection.objects.link(obj)
    sun = bpy.data.lights.new("sun", "SUN")
    sun.energy = 3.4
    sun.angle = radians(3)
    sun.color = (1, 0.93, 0.80)
    lamp = bpy.data.objects.new("sun", sun)
    lamp.rotation_euler = Euler((radians(52), 0, radians(38)))
    bpy.context.collection.objects.link(lamp)
    world = bpy.data.worlds.new("sky")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.50, 0.62, 0.78, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.75
    scene.world = world
    cam = bpy.data.cameras.new("camera")
    cam.type = "ORTHO"
    cam.ortho_scale = 4.9
    view = bpy.data.objects.new("camera", cam)
    view.location = (0, -8, -0.12)
    view.rotation_euler = (radians(90), 0, 0)
    bpy.context.collection.objects.link(view)
    scene.camera = view
    scene.render.engine = "BLENDER_EEVEE"
    scene.view_settings.view_transform = "Standard"
    scene.render.resolution_x, scene.render.resolution_y = 1960, 1600
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
