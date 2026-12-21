"""Rebuild the five transparent icons with Blender 5.3 in background mode."""

import os
import bpy as b
from math import pi, sin, cos

if not b.app.background:
    raise RuntimeError("Run with blender --background --python render.py")
out = os.path.dirname(os.path.abspath(__file__))
b.ops.wm.read_factory_settings(use_empty=True)
s = b.context.scene
s.render.engine = "CYCLES"
s.cycles.samples = 12
s.cycles.use_denoising = True
s.render.resolution_x = s.render.resolution_y = 320
s.render.resolution_percentage = 100
s.render.film_transparent = True
s.render.image_settings.color_mode = "RGBA"
s.view_settings.view_transform = "AgX"
s.view_settings.look = "AgX - Medium High Contrast"
s.world = b.data.worlds.new("studio")
s.world.color = (0.55, 0.62, 0.58)


def material(name, rgb, metal=0, rough=0.32):
    mat = b.data.materials.new(name)
    if not mat.node_tree:
        mat.use_nodes = True
    bs = mat.node_tree.nodes.get("Principled BSDF")
    bs.inputs["Base Color"].default_value = (*rgb, 1)
    bs.inputs["Roughness"].default_value = rough
    bs.inputs["Metallic"].default_value = metal
    bs.inputs["Coat Weight"].default_value = 0.18
    return mat


forest = material("Forest", (0.008, 0.063, 0.036), 0.18)
lime = material("Lime", (0.69, 0.98, 0.012), 0.14)
mint = material("Mint", (0.28, 0.69, 0.43), 0.15)
cream = material("Paper", (0.95, 1, 0.83))
deep = material("Night", (0.003, 0.018, 0.012), 0.06)
gold = material("Citron", (0.93, 0.84, 0.055), 0.48, 0.27)


def point(obj):
    obj.rotation_euler = (-obj.location).to_track_quat("-Z", "Y").to_euler()


b.ops.object.camera_add(location=(3, -10, 3.1))
cam = b.context.object
point(cam)
cam.data.type = "ORTHO"
s.camera = cam
for loc, size, power in [
    ((-4, -4, 6), 4, 590),
    ((3, -5, 1), 5, 230),
    ((2, 3, 4), 3, 760),
    ((-4, 1, 0), 2, 190),
]:
    b.ops.object.light_add(type="AREA", location=loc)
    l = b.context.object
    l.data.energy = power
    l.data.shape = "DISK"
    l.data.size = size
    point(l)


def finish(o, m, r=0):
    o.data.materials.append(m)
    if r:
        mod = o.modifiers.new("Rounded", "BEVEL")
        mod.width = r
        mod.segments = 8
        mod.harden_normals = True
        o.modifiers.new("Normals", "WEIGHTED_NORMAL")
    return o


def box(x, y, z, w, d, h, m, r=0.1):
    b.ops.mesh.primitive_cube_add(size=1, location=(x, y, z))
    o = b.context.object
    o.dimensions = (w, d, h)
    b.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o, m, r)


def disk(x, y, z, r, d, m, edge=0.04):
    b.ops.mesh.primitive_cylinder_add(
        vertices=96, radius=r, depth=d, location=(x, y, z), rotation=(pi / 2, 0, 0)
    )
    return finish(b.context.object, m, edge)


def tube(points, r, m):
    c = b.data.curves.new("Stroke", "CURVE")
    c.dimensions = "3D"
    c.bevel_depth = r
    c.bevel_resolution = 6
    c.use_fill_caps = True
    st = c.splines.new("POLY")
    st.points.add(len(points) - 1)
    for p, co in zip(st.points, points):
        p.co = (*co, 1)
    o = b.data.objects.new("line", c)
    s.collection.objects.link(o)
    return finish(o, m)


def shape(points, y, d, m, r):
    me = b.data.meshes.new("profile")
    n = len(points)
    me.from_pydata(
        [(x, k, z) for k in (y - d / 2, y + d / 2) for x, z in points],
        [],
        [list(range(n)), list(reversed(range(n, 2 * n)))]
        + [[(i + 1) % n, i, i + n, n + (i + 1) % n] for i in range(n)],
    )
    o = b.data.objects.new("shape", me)
    s.collection.objects.link(o)
    b.context.view_layer.objects.active = o
    o.select_set(True)
    b.ops.object.mode_set(mode="EDIT")
    b.ops.mesh.select_all(action="SELECT")
    b.ops.mesh.normals_make_consistent(inside=False)
    b.ops.object.mode_set(mode="OBJECT")
    o.select_set(False)
    return finish(o, m, r)


def render(name, scale, angle=0, roll=0):
    b.ops.object.empty_add(type="PLAIN_AXES")
    parent = b.context.object
    for o in s.objects:
        if o.type in ["MESH", "CURVE"]:
            o.parent = parent
    parent.rotation_euler = (0, roll, angle)
    cam.data.ortho_scale = scale
    s.render.filepath = os.path.join(out, name + ".png")
    b.ops.render.render(write_still=True)
    for o in list(s.objects):
        if o.type in ["MESH", "CURVE", "EMPTY"]:
            b.data.objects.remove(o, do_unlink=True)


def star(x, z, r, y, m):
    pts = []
    for i in range(80):
        a = 2 * pi * i / 80
        pts.append((x + r * cos(a) ** 3, z + r * sin(a) ** 3))
    shape(pts, y, 0.12, m, 0.018)


# speech balloon with embossed sparkle
box(-0.05, 0, 0.08, 2.38, 0.86, 1.83, lime, 0.42)
shape([(-0.8, -0.47), (-0.88, -1.19), (-0.04, -0.59)], -0.02, 0.47, lime, 0.105)
star(-0.10, 0.1, 0.63, -0.459, forest)
star(0.50, 0.54, 0.22, -0.46, forest)
star(1.09, 0.93, 0.39, -0.42, cream)
render("gist", 3.13, -0.03, -0.15)
# soft shopping bag
shape([(-1.16, -1), (1.16, -1), (0.94, 0.58), (-0.94, 0.58)], 0, 0.94, forest, 0.14)
for y in (0.28, -0.29):
    tube(
        [
            (0.5 * cos(i * pi / 40), y, 0.45 + 0.78 * sin(i * pi / 40))
            for i in range(41)
        ],
        0.098,
        lime,
    )
for x in (-0.5, 0.5):
    disk(x, -0.48, 0.24, 0.095, 0.04, mint, 0.012)
tube(
    [
        (0.50 * cos(i * pi / 40), -0.496, 0.24 - 0.65 * sin(i * pi / 40))
        for i in range(41)
    ],
    0.065,
    lime,
)
render("out", 3.08, 0.12, -0.13)
# wallet and coin
box(-0.07, 0.09, -0.17, 2.21, 0.7, 1.59, deep, 0.22)
box(-0.09, 0.015, 0.45, 1.89, 0.24, 0.56, mint, 0.11)
disk(-0.28, -0.13, 0.62, 0.61, 0.21, gold, 0.07)
disk(-0.28, -0.25, 0.62, 0.48, 0.055, lime, 0.025)
box(-0.28, -0.29, 0.75, 0.55, 0.046, 0.105, forest, 0.02)
box(-0.28, -0.29, 0.75, 0.105, 0.046, 0.55, forest, 0.02)
box(-0.07, -0.28, -0.34, 2.26, 0.35, 1.38, forest, 0.17)
box(0.69, -0.49, -0.24, 0.91, 0.22, 0.53, lime, 0.1)
disk(0.51, -0.62, -0.24, 0.122, 0.06, deep, 0.024)
render("in", 3.12, -0.12, 0.12)
# paired records
box(-0.21, 0.22, 0.32, 2.04, 0.33, 1.42, lime, 0.16)
box(-0.27, 0.046, 0.61, 1.92, 0.04, 0.22, forest, 0.019)
box(0.17, -0.2, -0.26, 2.1, 0.4, 1.5, forest, 0.19)
for sign in [1, -1]:
    pts = [
        (0.17 + sign * x, -0.26 + sign * z)
        for x, z in [
            (-0.71, 0.13),
            (0.23, 0.13),
            (0.23, -0.02),
            (0.75, 0.25),
            (0.23, 0.55),
            (0.23, 0.39),
            (-0.71, 0.39),
        ]
    ]
    shape(pts, -0.438, 0.10, lime if sign == 1 else cream, 0.04)
render("between", 3.28, 0.12, -0.14)
# victory cup
for sign in (-1, 1):
    tube(
        [
            (sign * (0.55 + 0.68 * sin(i * pi / 48)), 0, 0.72 - 0.91 * i / 48)
            for i in range(49)
        ],
        0.107,
        gold,
    )
b.ops.mesh.primitive_uv_sphere_add(
    segments=64, ring_count=48, radius=0.84, location=(0, 0, 0.61)
)
o = b.context.object
o.scale.z = 1.16
for p in o.data.vertices:
    p.co.z = min(p.co.z, 0.20)
b.ops.object.shade_smooth()
finish(o, lime)
b.ops.mesh.primitive_torus_add(
    major_radius=0.828, minor_radius=0.073, location=(0, 0, 0.80)
)
finish(b.context.object, gold)
b.ops.mesh.primitive_cylinder_add(
    vertices=96, radius=0.78, depth=0.04, location=(0, 0, 0.81)
)
finish(b.context.object, gold, 0.015)
box(0, 0, -0.51, 0.36, 0.36, 0.64, gold, 0.15)
box(0, 0, -0.91, 1.36, 0.89, 0.42, forest, 0.13)
box(0, -0.45, -0.91, 0.78, 0.06, 0.16, gold, 0.025)
star(0, 0.41, 0.4, -0.82, forest)
render("reached", 3.14, 0.08, -0.14)
