"""Shared helpers for the RubbleSeek rescue kit (Blender 5.2, headless).
Mesh builders, procedural source materials (CC0 Poly Haven maps, box-mapped on a metric 'src' UV layer),
the bake pipeline (albedo + AO + dust mask + normal -> one JPEG atlas per asset) and the GLB export + manifest records."""
import bpy, bmesh, math, os, sys, json, random, time
import numpy as np
from mathutils import Vector, Matrix, Euler
from mathutils.bvhtree import BVHTree

HERE = os.path.dirname(os.path.abspath(__file__))
GAME = os.path.dirname(HERE)
SRC = os.path.join(HERE, "build_rescue_src", "polyhaven")
CONC = os.path.join(GAME, "..", "cad", "assets_web", "concrete_diff.jpg")
OUT = os.path.join(HERE, "out")
PARTS = os.path.join(OUT, "rescue_parts")
TEXDIR = os.path.join(OUT, "rescue_tex")
RES = os.path.join(GAME, "assets", "rescue")
PREV = os.path.join(GAME, "assets", "previews")
for d in (PARTS, TEXDIR, RES, PREV):
    os.makedirs(d, exist_ok=True)
BLENDER = bpy.app.binary_path
QUICK = "--quick" in sys.argv
RECORDS = []
SUN_AZ, SUN_EL = 285.0, 5.0     # dusk sun in game axes: azimuth in degrees from +z towards +x, elevation
DUST = (0.36, 0.29, 0.21)          # street dust, shared by the ground texture and the foot of every asset


def args():
    return [a for a in (sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []) if not a.startswith("--")]


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"
    sc.render.engine = "CYCLES"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "METAL"; prefs.get_devices()
        for d in prefs.devices: d.use = d.type == "METAL"
        sc.cycles.device = "GPU"
    except Exception:
        sc.cycles.device = "CPU"
    sc.view_settings.view_transform = "Standard"
    w = bpy.data.worlds.new("bakeworld"); sc.world = w
    return sc


# ------------------------------------------------------------------ materials (source, procedural; baked later)
def _mix(nt, a, b, fac=1.0, blend="MULTIPLY"):
    n = nt.nodes.new("ShaderNodeMix"); n.data_type = "RGBA"; n.blend_type = blend
    for sock, v in ((n.inputs[0], fac), (n.inputs[6], a), (n.inputs[7], b)):
        if hasattr(v, "node"): nt.links.new(v, sock)
        elif isinstance(v, (int, float)): sock.default_value = v
        else: sock.default_value = (*v[:3], 1)
    return n.outputs[2]


def _math(nt, op, a, b=None, clamp=False):
    n = nt.nodes.new("ShaderNodeMath"); n.operation = op; n.use_clamp = clamp
    for sock, v in ((n.inputs[0], a), (n.inputs[1], b)):
        if v is None: continue
        if hasattr(v, "node"): nt.links.new(v, sock)
        else: sock.default_value = v
    return n.outputs[0]


def _img(path, noncolor=False):
    im = bpy.data.images.load(path, check_existing=True)
    if noncolor: im.colorspace_settings.name = "Non-Color"
    return im


def _srcuv(nt, scale=1.0, rot90=False, layer="src"):
    uv = nt.nodes.new("ShaderNodeUVMap"); uv.uv_map = layer
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (scale, scale, 1)
    if rot90: mp.inputs["Rotation"].default_value = (0, 0, math.pi / 2)
    nt.links.new(uv.outputs[0], mp.inputs["Vector"])
    return mp.outputs[0]


def _noise(nt, scale, detail=3.0, coord=None):
    n = nt.nodes.new("ShaderNodeTexNoise"); n.inputs["Scale"].default_value = scale; n.inputs["Detail"].default_value = detail
    if coord is None:
        tc = nt.nodes.new("ShaderNodeTexCoord"); coord = tc.outputs["Object"]
    nt.links.new(coord, n.inputs["Vector"])
    return n.outputs[0]


MATS = {
    # tex: file, tiles per metre, tint (chroma only), (hue, saturation, target mean linear albedo), bump, rot90
    "plaster":   ("tex", "clay_plaster", 0.45, (1.00, 0.80, 0.66), (0.5, 0.95, 0.38), 0.5, False),
    "plaster_r": ("tex", "red_plaster_weathered", 0.4, (0.95, 0.74, 0.62), (0.5, 0.7, 0.33), 0.4, False),
    "plaster_w": ("tex", "clay_plaster", 0.45, (1.0, 0.94, 0.84), (0.5, 0.45, 0.58), 0.4, False),
    "earth":     ("tex", "excavated_soil_wall", 0.6, (1.0, 0.86, 0.70), (0.5, 0.8, 0.22), 0.8, False),
    "adobe":     ("tex", "dirt_floor", 0.9, (1.0, 0.84, 0.65), (0.5, 0.85, 0.30), 0.6, False),
    "dust":      ("tex", "dry_ground_rocks", 0.5, (1.0, 0.92, 0.80), (0.5, 0.7, 0.30), 0.7, False),
    "gravel":    ("tex", "rocky_trail", 0.45, (1.0, 0.95, 0.88), (0.5, 0.75, 0.26), 0.9, False),
    "rubble":    ("tex", "rubble", 0.45, (1.0, 0.98, 0.95), (0.5, 0.35, 0.34), 0.9, False),
    "stonewall": ("tex", "old_stone_wall", 0.5, (1.0, 0.93, 0.84), (0.5, 0.8, 0.24), 0.9, False),
    "rock":      ("tex", "rock_08", 0.9, (1.0, 0.93, 0.84), (0.5, 0.7, 0.29), 0.9, False),
    "rock_d":    ("tex", "rock_08", 1.1, (1.0, 0.96, 0.93), (0.5, 0.4, 0.19), 0.9, False),
    "beam":      ("tex", "rough_wood", 0.9, (1.0, 0.85, 0.70), (0.5, 0.9, 0.16), 0.8, True),
    "planks":    ("tex", "wood_planks_grey", 0.8, (1.0, 0.90, 0.78), (0.5, 0.9, 0.24), 0.6, True),
    "planks_b":  ("tex", "weathered_brown_planks", 0.8, (1.0, 0.89, 0.78), (0.5, 0.8, 0.17), 0.6, False),
    "planks_bl": ("tex", "blue_painted_planks", 0.9, (0.85, 1.0, 1.05), (0.5, 1.15, 0.18), 0.6, False),
    "planks_gr": ("tex", "blue_painted_planks", 0.9, (0.9, 1.0, 0.8), (0.36, 0.9, 0.14), 0.6, False),
    "reed":      ("tex", "reed_roof_03", 0.8, (1.0, 0.92, 0.75), (0.5, 0.8, 0.26), 0.8, False),
    "bark":      ("tex", "bark_brown_02", 0.9, (1.0, 0.94, 0.87), (0.5, 0.5, 0.09), 1.0, False),
    "concrete":  ("tex", CONC, 0.5, (1.0, 0.99, 0.97), (0.5, 0.6, 0.40), 0.5, False),
    "concrete_b": ("tex", "rubble", 1.4, (1.0, 0.99, 0.98), (0.5, 0.2, 0.30), 1.0, False),   # broken face, aggregate
    "cblock":    ("tex", CONC, 1.2, (1.0, 1.0, 0.99), (0.5, 0.3, 0.36), 0.9, False),
    "mortar":    ("flat", (0.62, 0.60, 0.56), 0.25, 0.6),
    "rebar":     ("flat", (0.23, 0.10, 0.06), 0.5, 0.3),
    "void":      ("flat", (0.012, 0.011, 0.01), 0.0, 0.0),
    "glass":     ("flat", (0.035, 0.05, 0.06), 0.3, 0.0),
    "iron":      ("flat", (0.10, 0.10, 0.11), 0.3, 0.2),
    "steel":     ("flat", (0.45, 0.46, 0.47), 0.15, 0.1),
    "galv":      ("flat", (0.60, 0.62, 0.63), 0.2, 0.15),
    "rubber":    ("flat", (0.035, 0.035, 0.038), 0.3, 0.4),
    "red":       ("flat", (0.55, 0.035, 0.03), 0.12, 0.05),
    "white":     ("flat", (0.82, 0.81, 0.78), 0.10, 0.05),
    "canvas":    ("flat", (0.80, 0.79, 0.74), 0.12, 0.5),
    "yellow":    ("flat", (0.85, 0.55, 0.03), 0.12, 0.05),
    "orange":    ("flat", (0.90, 0.25, 0.03), 0.12, 0.15),
    "blue":      ("flat", (0.05, 0.13, 0.30), 0.15, 0.05),
    "blue_l":    ("flat", (0.10, 0.30, 0.75), 0.05, 0.0),
    "grey_d":    ("flat", (0.07, 0.075, 0.08), 0.2, 0.15),
    "grey":      ("flat", (0.28, 0.29, 0.30), 0.2, 0.15),
    "olive":     ("flat", (0.16, 0.19, 0.10), 0.25, 0.2),
    "leaf":      ("flat", (0.17, 0.23, 0.11), 0.55, 0.0),
    "leaf_l":    ("flat", (0.33, 0.38, 0.24), 0.45, 0.0),
    "light":     ("flat", (0.95, 0.92, 0.80), 0.0, 0.0),
    "taillight": ("flat", (0.60, 0.02, 0.02), 0.1, 0.0),
    "refl":      ("flat", (0.85, 0.80, 0.10), 0.05, 0.0),
}


COMPOSITE = {  # plaster coat, masonry revealed where it fell off, noise threshold (higher = less bare), crack amount
    "wall_pise":   ("plaster", "adobewall", 0.60, 1.0),
    "wall_pise_r": ("plaster_r", "adobewall", 0.62, 1.0),
    "wall_pise_i": ("plaster_w", "adobewall", 0.68, 0.7),
    "wall_block":  ("render", "blockwall", 0.46, 1.0),
    "wall_stone":  ("plaster", "stonewall", 0.47, 0.5),
}
MATS["render"] = ("tex", CONC, 0.35, (0.80, 0.78, 0.74), (0.5, 0.5, 0.38), 0.4, False)
_LUM = {}


def _tex_lum(path):
    """Mean linear luminance of a source texture, so every look can be set to a target albedo."""
    if path not in _LUM:
        lin = srgb2lin(load_rgb(path, 64)); _LUM[path] = float((lin @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)).mean())
    return _LUM[path]


def _layer(nt, key):
    """Colour socket, height socket and bump strength of a source look (texture, flat colour or coursed masonry)."""
    if key in ("blockwall", "adobewall"):   # coursed masonry on the src UV (metres)
        br = nt.nodes.new("ShaderNodeTexBrick")
        bw, bh = (0.41, 0.21) if key == "blockwall" else (0.40, 0.14)
        br.inputs["Scale"].default_value = 1.0; br.inputs["Brick Width"].default_value = bw; br.inputs["Row Height"].default_value = bh
        br.inputs["Mortar Size"].default_value = 0.012 if key == "blockwall" else 0.016; br.inputs["Mortar Smooth"].default_value = 0.3
        nt.links.new(_srcuv(nt, 1.0), br.inputs["Vector"])
        im = nt.nodes.new("ShaderNodeTexImage")
        path = CONC if key == "blockwall" else os.path.join(SRC, "dirt_floor_diff_1k.jpg")
        im.image = _img(path); g = 1.0 / _tex_lum(path)
        nt.links.new(_srcuv(nt, 1.1), im.inputs["Vector"])
        if key == "blockwall":
            br.inputs["Color1"].default_value = (0.44, 0.44, 0.43, 1); br.inputs["Color2"].default_value = (0.33, 0.335, 0.34, 1)
            br.inputs["Mortar"].default_value = (0.24, 0.23, 0.22, 1)
        else:
            br.inputs["Color1"].default_value = (0.40, 0.30, 0.20, 1); br.inputs["Color2"].default_value = (0.31, 0.23, 0.15, 1)
            br.inputs["Mortar"].default_value = (0.21, 0.16, 0.11, 1)
        col = _mix(nt, _mix(nt, im.outputs[0], br.outputs["Color"]), (g, g, g))
        bw_ = nt.nodes.new("ShaderNodeRGBToBW"); nt.links.new(col, bw_.inputs[0])
        return col, _math(nt, "SUBTRACT", bw_.outputs[0], _math(nt, "MULTIPLY", br.outputs["Fac"], 0.6)), 0.9
    spec = MATS[key]
    if spec[0] == "tex":
        _, f, scale, tint, hsv, bump, rot = spec
        path = f if os.path.isabs(f) or f.endswith(".jpg") else os.path.join(SRC, f + "_diff_1k.jpg")
        im = nt.nodes.new("ShaderNodeTexImage"); im.image = _img(path)
        nt.links.new(_srcuv(nt, scale, rot), im.inputs["Vector"])
        hs = nt.nodes.new("ShaderNodeHueSaturation")
        tl = 0.2126 * tint[0] + 0.7152 * tint[1] + 0.0722 * tint[2]; tint = tuple(c / tl for c in tint)
        hs.inputs["Hue"].default_value, hs.inputs["Saturation"].default_value = hsv[:2]; hs.inputs["Value"].default_value = hsv[2] / _tex_lum(path)
        nt.links.new(im.outputs[0], hs.inputs["Color"])
        var = _mix(nt, (0.82, 0.82, 0.82), (1.18, 1.16, 1.12), _noise(nt, 0.9, 4.0), "MIX")
        bw = nt.nodes.new("ShaderNodeRGBToBW"); nt.links.new(im.outputs[0], bw.inputs[0])
        return _mix(nt, _mix(nt, hs.outputs[0], tint), var), bw.outputs[0], bump
    _, rgb, var, bump = spec
    n1 = _noise(nt, 2.5, 5.0); n2 = _noise(nt, 40.0, 3.0)
    v = _mix(nt, (1 - var,) * 3, (1 + var,) * 3, n1, "MIX")
    return _mix(nt, _mix(nt, rgb, v), _mix(nt, (1 - var * 0.5,) * 3, (1 + var * 0.5,) * 3, n2, "MIX")), n2, bump


def M(key):
    """Source material by key (procedural, to be baked). 'lamp' is kept as a real slot in the export."""
    m = bpy.data.materials.get(key)
    if m: return m
    m = bpy.data.materials.new(key); m.use_nodes = True
    nt = m.node_tree; b = nt.nodes["Principled BSDF"]; b.inputs["Roughness"].default_value = 0.9
    if key == "lamp":
        b.inputs["Base Color"].default_value = (1.0, 0.95, 0.82, 1)
        b.inputs["Emission Color"].default_value = (1.0, 0.88, 0.62, 1); b.inputs["Emission Strength"].default_value = 6.0
        b.inputs["Roughness"].default_value = 0.3; m.use_backface_culling = True
        return m
    if key == "tape":                      # red / white hazard stripes along src u
        sep = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(_srcuv(nt, 1.0), sep.inputs[0])
        d = _math(nt, "ADD", sep.outputs[0], sep.outputs[1])
        s = _math(nt, "GREATER_THAN", _math(nt, "FRACT", _math(nt, "MULTIPLY", d, 4.0)), 0.5)
        nt.links.new(_mix(nt, (0.80, 0.80, 0.76), (0.62, 0.03, 0.03), s, "MIX"), b.inputs["Base Color"]); return m
    if key in COMPOSITE:                   # weathered wall: coat with organic bare patches and cracks
        a, u, thr, crk = COMPOSITE[key]
        ca, ha, _ = _layer(nt, a); cb, hb, _ = _layer(nt, u)
        n = _noise(nt, 0.55, 9.0)
        mask = _math(nt, "MULTIPLY", _math(nt, "SUBTRACT", n, thr), 30.0, clamp=True)
        rim = _math(nt, "SUBTRACT", 1.0, _math(nt, "MULTIPLY", _math(nt, "ABSOLUTE", _math(nt, "SUBTRACT", n, thr + 0.012)), 45.0), clamp=True)
        col = _mix(nt, ca, cb, mask, "MIX")
        col = _mix(nt, col, (0.5, 0.45, 0.4), _math(nt, "MULTIPLY", rim, 0.7), "MULTIPLY")
        tc = nt.nodes.new("ShaderNodeTexCoord"); nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 2.2
        nt.links.new(tc.outputs["Object"], nz.inputs["Vector"])
        sc_ = nt.nodes.new("ShaderNodeVectorMath"); sc_.operation = "SCALE"; sc_.inputs[3].default_value = 0.35
        nt.links.new(nz.outputs["Color"], sc_.inputs[0])
        ad = nt.nodes.new("ShaderNodeVectorMath"); ad.operation = "ADD"
        nt.links.new(tc.outputs["Object"], ad.inputs[0]); nt.links.new(sc_.outputs[0], ad.inputs[1])
        vo = nt.nodes.new("ShaderNodeTexVoronoi"); vo.feature = "DISTANCE_TO_EDGE"; vo.inputs["Scale"].default_value = 0.75
        nt.links.new(ad.outputs[0], vo.inputs["Vector"])
        line = _math(nt, "SUBTRACT", 1.0, _math(nt, "MULTIPLY", vo.outputs["Distance"], 115.0), clamp=True)
        zone = _math(nt, "MULTIPLY", _math(nt, "SUBTRACT", _noise(nt, 0.3, 2.0), 0.53), 9.0, clamp=True)
        crack = _math(nt, "MULTIPLY", _math(nt, "MULTIPLY", line, zone), crk, clamp=True)
        col = _mix(nt, col, (0.06, 0.05, 0.045), _math(nt, "MULTIPLY", crack, 0.85), "MIX")
        nt.links.new(col, b.inputs["Base Color"])
        h = _math(nt, "ADD", _math(nt, "MULTIPLY", _math(nt, "SUBTRACT", 1.0, mask), _math(nt, "ADD", _math(nt, "MULTIPLY", ha, 0.3), 0.75)), _math(nt, "MULTIPLY", mask, hb))
        h = _math(nt, "SUBTRACT", h, _math(nt, "MULTIPLY", crack, 1.5))
        bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.8; bp.inputs["Distance"].default_value = 0.04
        nt.links.new(h, bp.inputs["Height"]); nt.links.new(bp.outputs[0], b.inputs["Normal"]); return m
    col, h, bump = _layer(nt, key)
    nt.links.new(col, b.inputs["Base Color"])
    if bump:
        bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = bump; bp.inputs["Distance"].default_value = 0.025
        nt.links.new(h, bp.inputs["Height"]); nt.links.new(bp.outputs[0], b.inputs["Normal"])
    return m


# ------------------------------------------------------------------ mesh builders
def box_uv(bm, off=(0.0, 0.0), faces=None):
    """Metric box mapping into the 'src' UV layer (1 unit = 1 m), by the dominant axis of each face normal."""
    uv = bm.loops.layers.uv.get("src") or bm.loops.layers.uv.new("src")
    for f in (faces or bm.faces):
        n = f.normal; a = max(range(3), key=lambda i: abs(n[i]))
        for l in f.loops:
            c = l.vert.co
            p = ((c.y, c.z), (c.x, c.z), (c.x, c.y))[a]
            l[uv].uv = (p[0] + off[0], p[1] + off[1])


def new_obj(bm, name, mats=("concrete",), loc=None, rot=None, uv=True, rnd=None, normals=True):
    if normals: bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:])
    if uv:
        bm.normal_update()
        r = rnd or random
        box_uv(bm, (r.random() * 7.0, r.random() * 7.0))
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    for k in mats: me.materials.append(M(k) if isinstance(k, str) else k)
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    if loc is not None: ob.location = loc
    if rot is not None: ob.rotation_euler = rot
    return ob


def bm_box(sx, sy, sz, bm=None, mat=0, at=(0, 0, 0), rot=None):
    bm = bm or bmesh.new()
    r = bmesh.ops.create_cube(bm, size=1.0)
    Mx = Matrix.Translation(at) @ (Euler(rot).to_matrix().to_4x4() if rot else Matrix()) @ Matrix.Diagonal((sx, sy, sz, 1))
    bmesh.ops.transform(bm, matrix=Mx, verts=r["verts"])
    for f in {f for v in r["verts"] for f in v.link_faces}: f.material_index = mat
    return bm


def box(sx, sy, sz, at=(0, 0, 0), rot=None, mat="concrete", name="box"):
    """Box centred at 'at' (world), optional euler rotation."""
    return new_obj(bm_box(sx, sy, sz), name, (mat,), loc=at, rot=rot)


def bm_cyl(r, h, n=10, r2=None, bm=None, mat=0, at=(0, 0, 0), rot=None, caps=True):
    """Cylinder / cone along +Z from z=0 to h (before 'rot' and 'at')."""
    bm = bm or bmesh.new()
    res = bmesh.ops.create_cone(bm, cap_ends=caps, segments=n, radius1=r, radius2=r if r2 is None else r2, depth=h)
    Mx = Matrix.Translation(at) @ (Euler(rot).to_matrix().to_4x4() if rot else Matrix()) @ Matrix.Translation((0, 0, h / 2))
    bmesh.ops.transform(bm, matrix=Mx, verts=res["verts"])
    for f in {f for v in res["verts"] for f in v.link_faces}: f.material_index = mat
    return bm


def cyl(r, h, n=10, at=(0, 0, 0), rot=None, mat="steel", r2=None, name="cyl", caps=True):
    return new_obj(bm_cyl(r, h, n, r2, caps=caps), name, (mat,), loc=at, rot=rot)


def bm_tube(pts, r, n=3, bm=None, mat=0, caps=True, r_end=None):
    """Sweep an n-gon along a polyline (rebar, wires, poles, branches)."""
    bm = bm or bmesh.new()
    pts = [Vector(p) for p in pts]; rings = []
    up = Vector((0, 0, 1))
    for i, p in enumerate(pts):
        t = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
        a = t.cross(up)
        if a.length < 1e-3: a = t.cross(Vector((1, 0, 0)))
        a.normalize(); b_ = t.cross(a).normalized()
        rr = r if r_end is None else r + (r_end - r) * i / max(1, len(pts) - 1)
        rings.append([bm.verts.new(p + (a * math.cos(2 * math.pi * k / n) + b_ * math.sin(2 * math.pi * k / n)) * rr) for k in range(n)])
    for i in range(len(rings) - 1):
        for k in range(n):
            f = bm.faces.new((rings[i][k], rings[i][(k + 1) % n], rings[i + 1][(k + 1) % n], rings[i + 1][k])); f.material_index = mat
    if caps:
        for ring, flip in ((rings[0], True), (rings[-1], False)):
            f = bm.faces.new(ring[::-1] if flip else ring); f.material_index = mat
    return bm


def tube(pts, r, n=3, mat="rebar", name="tube", r_end=None):
    return new_obj(bm_tube(pts, r, n, r_end=r_end), name, (mat,), normals=False)


def cut(bm, co, no, core=1):
    """Cut a convex bmesh with a plane, drop the +normal side and cap the wound with material index 'core'."""
    r = bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_outer=True, dist=1e-5)
    edges = [e for e in r["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
    if len(edges) >= 3:
        bmesh.ops.edgeloop_fill(bm, edges=edges, mat_nr=core, use_smooth=False)
    return bm


def bm_chunk(sx, sy, sz, rnd, cuts=3, depth=0.3, core=1):
    """A broken piece: a box with 'cuts' random break planes (convex, material 0 = old surface, 1 = fresh break)."""
    bm = bm_box(sx, sy, sz)
    dims = Vector((sx, sy, sz))
    for _ in range(cuts):
        n = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.6, 0.6)))
        n = Vector((n.x / max(sx, 1e-3), n.y / max(sy, 1e-3), n.z / max(sz, 1e-3)))     # prefer cuts across the long axis
        n = Vector((n.x * sx * sx, n.y * sy * sy, n.z * sz * sz)) if rnd.random() < 0.5 else n
        if n.length < 1e-6: continue
        n.normalize()
        ext = sum(abs(n[i]) * dims[i] for i in range(3)) / 2
        cut(bm, n * ext * (1 - rnd.uniform(0.25, 1.0) * depth * 2), n, core)
    return bm


def bm_stone(r, rnd, n=13, squash=(1.0, 0.8, 0.55)):
    """Irregular convex stone: hull of random points on a squashed sphere."""
    bm = bmesh.new()
    for _ in range(n):
        v = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 1))).normalized() * r * rnd.uniform(0.8, 1.1)
        bm.verts.new((v.x * squash[0], v.y * squash[1], v.z * squash[2]))
    res = bmesh.ops.convex_hull(bm, input=bm.verts[:])
    junk = [v for v in bm.verts if not v.link_faces]
    if junk: bmesh.ops.delete(bm, geom=junk, context="VERTS")
    return bm


def fracture(sx, sy, sz, n, rnd, core=1, flat=True):
    """Voronoi fracture of a box into n convex cells (bmesh list, each with its seed point). flat: seeds in a plane."""
    seeds = [Vector((rnd.uniform(-sx, sx) / 2, rnd.uniform(-sy, sy) / 2, 0 if flat else rnd.uniform(-sz, sz) / 2)) for _ in range(n)]
    cells = []
    for i, p in enumerate(seeds):
        bm = bm_box(sx, sy, sz)
        for j, q in enumerate(seeds):
            if i == j: continue
            d = q - p
            if flat: d.z = rnd.uniform(-0.25, 0.25) * d.length
            cut(bm, (p + q) / 2, d.normalized(), core)
            if not bm.faces: break
        if len(bm.faces) >= 4:
            c = sum((v.co for v in bm.verts), Vector()) / len(bm.verts)
            bmesh.ops.translate(bm, verts=bm.verts[:], vec=-c)
            cells.append((bm, c))
        else:
            bm.free()
    return cells


def join(objs, name):
    objs = [o for o in objs if o is not None]
    vl = bpy.context.view_layer
    for o in bpy.context.scene.objects: o.select_set(False)
    for o in objs: o.select_set(True)
    vl.objects.active = objs[0]
    if len(objs) > 1: bpy.ops.object.join()
    ob = vl.objects.active; ob.name = name; ob.data.name = name
    vl.update()
    ob.data.transform(ob.matrix_world); ob.matrix_world = Matrix()
    return ob


def tri_count(ob):
    return sum(len(p.vertices) - 2 for p in ob.data.polygons)


def cull_hidden(ob, reach=5.0, min_z=0.004):
    """Delete faces no ray can reach from the upper hemisphere (inside the heap) and faces lying on the ground."""
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.faces.ensure_lookup_table()
    bvh = BVHTree.FromBMesh(bm, epsilon=0.0)
    dirs = [Vector((math.cos(a) * math.cos(e), math.sin(a) * math.cos(e), math.sin(e)))
            for e in (0.12, 0.6, 1.1) for a in [i * math.pi / 5 for i in range(10)]] + [Vector((0, 0, 1))]
    dead = []
    for f in bm.faces:
        if max(v.co.z for v in f.verts) < min_z: dead.append(f); continue
        n = f.normal; c = f.calc_center_median()
        pts = [c] + ([c + (v.co - c) * 0.7 for v in f.verts] if f.calc_area() > 0.02 else [])
        seen = False
        for p in pts:
            o = p + n * 0.012
            for d in dirs + [n]:
                if d.dot(n) < 0.08: continue
                if bvh.ray_cast(o, d, reach)[0] is None: seen = True; break
            if seen: break
        if not seen: dead.append(f)
    k = len(dead)
    if dead: bmesh.ops.delete(bm, geom=dead, context="FACES")
    bm.to_mesh(ob.data); bm.free()
    return k


# ------------------------------------------------------------------ baking
def _bake(ob, kind, res, samples, noncolor=False, **kw):
    sc = bpy.context.scene
    img = bpy.data.images.new("bk_" + kind, res, res, alpha=False, float_buffer=True)
    if noncolor: img.colorspace_settings.name = "Non-Color"
    nodes = []
    for m in ob.data.materials:
        n = m.node_tree.nodes.new("ShaderNodeTexImage"); n.image = img
        m.node_tree.nodes.active = n; nodes.append((m, n))
    sc.cycles.samples = samples
    bpy.ops.object.bake(type=kind, margin=max(4, res // 256), use_clear=True, **kw)
    for m, n in nodes: m.node_tree.nodes.remove(n)
    a = np.empty(res * res * 4, dtype=np.float32); img.pixels.foreach_get(a)
    bpy.data.images.remove(img)
    return a.reshape(res, res, 4)[..., :3].copy()


def _mask_mat(hmax):
    m = bpy.data.materials.get("bk_mask")
    if m: bpy.data.materials.remove(m)
    m = bpy.data.materials.new("bk_mask"); m.use_nodes = True; nt = m.node_tree
    for n in list(nt.nodes): nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial"); em = nt.nodes.new("ShaderNodeEmission")
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    sn = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(geo.outputs["Normal"], sn.inputs[0])
    sp = nt.nodes.new("ShaderNodeSeparateXYZ"); nt.links.new(geo.outputs["Position"], sp.inputs[0])
    up = _math(nt, "ADD", _math(nt, "MULTIPLY", sn.outputs[2], 0.5), 0.5)
    hz = _math(nt, "DIVIDE", sp.outputs[2], hmax, clamp=True)
    nz = nt.nodes.new("ShaderNodeTexNoise"); nz.inputs["Scale"].default_value = 3.0; nz.inputs["Detail"].default_value = 6.0
    nt.links.new(geo.outputs["Position"], nz.inputs["Vector"])
    cb = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(up, cb.inputs[0]); nt.links.new(hz, cb.inputs[1]); nt.links.new(nz.outputs[0], cb.inputs[2])
    nt.links.new(cb.outputs[0], em.inputs[0]); nt.links.new(em.outputs[0], out.inputs[0])
    return m


def lin2srgb(a):
    a = np.clip(a, 0, 1)
    return np.where(a <= 0.0031308, a * 12.92, 1.055 * np.power(a, 1 / 2.4) - 0.055)


def srgb2lin(a):
    return np.where(a <= 0.04045, a / 12.92, np.power((a + 0.055) / 1.055, 2.4))


def save_jpg(rgb, path, q=80, srgb=True):
    """rgb: float array (h, w, 3), bottom row first; linear if srgb=True (encoded here), raw data otherwise."""
    h, w = rgb.shape[:2]
    img = bpy.data.images.new("save_tmp", w, h, alpha=False)
    if not srgb: img.colorspace_settings.name = "Non-Color"
    px = np.ones((h, w, 4), dtype=np.float32); px[..., :3] = lin2srgb(rgb) if srgb else np.clip(rgb, 0, 1)
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = path; img.file_format = "JPEG"; img.save(quality=q)
    bpy.data.images.remove(img)
    return os.path.getsize(path)


def load_rgb(path, size=None):
    """Image file -> float array (h, w, 3) in sRGB-encoded 0..1, bottom row first."""
    im = bpy.data.images.load(path)
    if size: im.scale(size, size)
    w, h = im.size
    a = np.empty(w * h * 4, dtype=np.float32); im.pixels.foreach_get(a)
    bpy.data.images.remove(im)
    return a.reshape(h, w, 4)[..., :3].copy()


def final_mat(name, base, normal=None, rough=0.9, metal=0.0, double=False, nor_scale=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; b = nt.nodes["Principled BSDF"]
    ti = nt.nodes.new("ShaderNodeTexImage"); ti.image = _img(base); nt.links.new(ti.outputs[0], b.inputs["Base Color"])
    if normal:
        tn = nt.nodes.new("ShaderNodeTexImage"); tn.image = _img(normal, True)
        nm = nt.nodes.new("ShaderNodeNormalMap"); nt.links.new(tn.outputs[0], nm.inputs["Color"]); nt.links.new(nm.outputs[0], b.inputs["Normal"])
        if nor_scale:
            nt.links.new(_srcuv(nt, nor_scale, layer=""), tn.inputs["Vector"])
    b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    m.use_backface_culling = not double
    return m


KEEP = ("lamp",)


def finish(name, objs, cat, res=512, normal=False, rough=0.9, double=False, dust=0.35, dust_col=DUST, ao=0.8, ao_dist=0.8,
           q=82, sharp=38.0, cull=False, recenter=True, collider="box", extra=None, ground_fade=0.25, island_margin=0.004, hmax=None):
    """Join, unwrap to one atlas, bake albedo * AO + settled dust into a JPEG, set one material, export GLB, record."""
    t0 = time.time(); sc = bpy.context.scene
    ob = join(objs, name); me = ob.data
    if recenter:
        xs = [v.co for v in me.vertices]
        cx = (min(v.x for v in xs) + max(v.x for v in xs)) / 2; cy = (min(v.y for v in xs) + max(v.y for v in xs)) / 2
        me.transform(Matrix.Translation((-cx, -cy, -min(v.z for v in xs))))
    culled = cull_hidden(ob) if cull else 0
    if QUICK: res = min(res, 512)
    # atlas UV
    for o in sc.objects: o.select_set(False)
    ob.select_set(True); bpy.context.view_layer.objects.active = ob
    atlas = me.uv_layers.new(name="atlas", do_init=False); me.uv_layers.active = atlas
    bpy.ops.object.mode_set(mode="EDIT"); bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=island_margin, area_weight=0.0)
    bpy.ops.object.mode_set(mode="OBJECT")
    me.set_sharp_from_angle(angle=math.radians(sharp))
    me.polygons.foreach_set("use_smooth", [True] * len(me.polygons))
    # temporary ground so the base gets occlusion
    gp = box(60, 60, 0.02, at=(0, 0, -0.012), mat="void", name="bk_ground")
    for o in sc.objects: o.select_set(False)
    ob.select_set(True); bpy.context.view_layer.objects.active = ob
    sc.world.light_settings.distance = ao_dist
    alb = _bake(ob, "DIFFUSE", res, 4, pass_filter={"COLOR"})
    occ = _bake(ob, "AO", res, 24 if QUICK else 72, noncolor=True)[..., :1]
    nor = _bake(ob, "NORMAL", max(256, res // 2), 4, noncolor=True) if normal else None
    zs = [v.co.z for v in me.vertices]; hm = hmax or max(max(zs), 0.2)
    idx = np.empty(len(me.polygons), dtype=np.int32); me.polygons.foreach_get("material_index", idx)
    me.materials.append(_mask_mat(hm)); me.polygons.foreach_set("material_index", np.full(len(idx), len(me.materials) - 1, dtype=np.int32))
    msk = _bake(ob, "EMIT", res, 1, noncolor=True)
    me.polygons.foreach_set("material_index", idx); me.materials.pop(index=len(me.materials) - 1)
    bpy.data.objects.remove(gp)
    # compose: dust settles on up-facing surfaces and near the ground, AO darkens the crevices
    up, hz, nz = msk[..., 0:1], msk[..., 1:2], msk[..., 2:3]
    cov = alb.sum(axis=2) > 1e-4
    if "--debug" in sys.argv: print("DEBUG cover", cov.mean(), "alb", alb[cov].mean(axis=0), "occ", occ[cov].mean(), "up", up[cov].mean(), "hz", hz[cov].mean(), "nz", nz[cov].mean(), flush=True)
    upf = np.clip((up - 0.55) / 0.35, 0, 1)
    d = upf * (0.4 + 0.6 * np.clip(nz * 1.6 - 0.25, 0, 1)) * dust
    d = np.clip(d + (1 - occ) * 0.25 * dust, 0, 0.92)
    col = alb * (1 - d) + np.array(dust_col, dtype=np.float32) * d
    g = np.clip(1 - hz * hm / max(ground_fade, 1e-3), 0, 1) ** 1.5 * (0.35 + 0.65 * nz) * min(1.0, dust * 2.2)   # street dust creeping up
    col = col * (1 - g) + np.array(DUST, dtype=np.float32) * g
    shade = (1 - ao) + ao * np.clip(occ * 1.15, 0, 1) ** 0.6
    apron = upf * np.clip(1 - hz * hm / 0.16, 0, 1) ** 1.5                 # flat skirts lying on the ground melt into it: no contact shadow
    shade = shade * (1 - apron) + apron
    col = col * (1 - 0.85 * apron) + np.array(DUST, dtype=np.float32) * 0.85 * apron
    col = col * shade * (0.93 + 0.14 * nz)
    bpath = os.path.join(TEXDIR, name + "_base.jpg"); bsz = save_jpg(col, bpath, q)
    npath = None
    if normal:
        npath = os.path.join(TEXDIR, name + "_nor.jpg"); save_jpg(nor, npath, 86, srgb=False)
    # single final material (+ kept slots such as 'lamp')
    keep = [m for m in me.materials if m.name in KEEP]
    fm = final_mat(name, bpath, npath, rough, 0.0, double)
    remap = [(1 + keep.index(m)) if m in keep else 0 for m in me.materials]
    idx = np.array([remap[i] for i in idx], dtype=np.int32)
    me.materials.clear(); me.materials.append(fm)
    for m in keep: me.materials.append(m)
    me.polygons.foreach_set("material_index", idx)
    src = me.uv_layers.get("src")
    if src: me.uv_layers.remove(src)
    me.update()
    rec = record(ob, cat, collider, extra)
    rec["texture"] = {"base": res, "normal": (max(256, res // 2) if normal else 0)}
    export_glb([ob], name)
    rec["bytes"] = os.path.getsize(os.path.join(RES, name + ".glb"))
    print(f"ASSET {name}: {rec['triangles']} tris, culled {culled}, tex {res}, glb {rec['bytes'] // 1024} KB, {time.time() - t0:.1f}s", flush=True)
    return ob


def record(ob, cat, collider="box", extra=None):
    me = ob.data; cs = [v.co for v in me.vertices]
    mn = Vector((min(c.x for c in cs), min(c.y for c in cs), min(c.z for c in cs)))
    mx = Vector((max(c.x for c in cs), max(c.y for c in cs), max(c.z for c in cs)))
    rec = {"name": ob.name, "category": cat, "files": {"glb": ob.name + ".glb"}, "triangles": tri_count(ob),
           "size_m": [round(mx.x - mn.x, 3), round(mx.z - mn.z, 3), round(mx.y - mn.y, 3)],
           "bounds_min": [round(mn.x, 3), round(mn.z, 3), round(-mx.y, 3)], "bounds_max": [round(mx.x, 3), round(mx.z, 3), round(-mn.y, 3)],
           "pivot": "base centre, on the ground (0,0,0)", "collider": collider, "materials": [m.name for m in me.materials]}
    if extra: rec.update(extra)
    ob["rs_cat"] = cat
    RECORDS.append(rec)
    return rec


MESHOPT = "--no-meshopt" not in sys.argv


def export_glb(objs, name, meshopt=None):
    """GLB export. Meshes over 1500 triangles are stored with EXT_meshopt_compression (three.js: loader.setMeshoptDecoder)."""
    for o in bpy.context.scene.objects: o.select_set(False)
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    mo = MESHOPT and (sum(tri_count(o) for o in objs) > 1500 if meshopt is None else meshopt)
    kw = dict(export_meshopt_compression_enable=True, export_meshopt_extension="EXT_meshopt_compression") if mo else {}
    bpy.ops.export_scene.gltf(filepath=os.path.join(RES, name + ".glb"), export_format="GLB", use_selection=True, export_image_format="AUTO",
                              export_yup=True, export_apply=True, export_tangents=False, export_extras=False, export_cameras=False,
                              export_lights=False, export_animations=False, export_vertex_color="NONE", **kw)
    if RECORDS and RECORDS[-1]["name"] == name: RECORDS[-1]["compression"] = "EXT_meshopt_compression" if mo else "none"
    return mo


def save_part(part):
    """Write this worker's manifest records and a .blend with its finished assets."""
    with open(os.path.join(PARTS, part + ".json"), "w") as f: json.dump(RECORDS, f, indent=1)
    RECORDS.clear()
    for o in list(bpy.context.scene.objects):
        if "rs_cat" not in o: bpy.data.objects.remove(o)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(PARTS, part + ".blend"), compress=True)
