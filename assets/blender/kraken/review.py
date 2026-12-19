"""Neutral-light studies of the moving rig. Review output stays outside shipped art."""

import bpy
from mathutils import Vector
from motion import FPS


def render(scene, folder):
    def link(data, location):
        obj = bpy.data.objects.new(data.name, data)
        scene.collection.objects.link(obj)
        obj.location = location
        return obj

    def point(obj, at):
        obj.rotation_euler = (Vector(at) - obj.location).to_track_quat("-Z", "Y").to_euler()

    world = bpy.data.worlds.new("Studio grey")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.24, 0.31, 0.39, 1)
    scene.world = world
    for name, colour, location, power in (
        ("Key", (1, 0.86, 0.72), (-22, 25, 36), 44000),
        ("Fill", (0.68, 0.87, 1), (24, 17, 14), 16500),
        ("Rim", (1, 0.87, 0.7), (7, -23, 27), 61000),
    ):
        light = bpy.data.lights.new(name, "AREA")
        light.energy = power
        light.color = colour
        light.shape = "DISK"
        light.size = 18
        point(link(light, location), (0, 0, 6))
    cam = bpy.data.cameras.new("Study")
    cam.type = "ORTHO"
    scene.camera = link(cam, (0, 50, 16))
    scene.render.engine = "CYCLES"
    scene.render.threads_mode = "FIXED"
    scene.render.threads = 4
    scene.cycles.samples = 6
    scene.cycles.max_bounces = 2
    scene.cycles.use_denoising = True
    scene.render.resolution_percentage = 100
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 720
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    for name, time, location, at, width in [
        ("breach", 4.2, (12, 72, 20), (1, 0, 9.5), 64),
        ("guard", 7.5, (2, 67, 18), (-1.3, 0, 7.4), 63),
        ("face", 7.59, (-17, 58, 12), (0, 3.2, 4.8), 13),
        ("charge", 16.3, (36, 64, 21), (0, 0, 11.4), 64),
        ("slam", 17.45, (-57, 14, 24), (0, 8, 4.2), 70),
        ("blink", 17.54, (-17, 58, 12), (0, 6, 3.2), 14),
        ("back", 12, (25, -60, 19), (0, -2, 6.5), 65),
        ("dive", 23.88, (-17, 58, 12), (0, 1, 5), 66),
    ]:
        scene.frame_set(round(time * FPS) + 1)
        scene.camera.location = location
        cam.ortho_scale = width
        point(scene.camera, at)
        scene.render.filepath = str(folder / (name + ".png"))
        bpy.ops.render.render(write_still=True)
