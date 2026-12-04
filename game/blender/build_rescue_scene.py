"""Assemble the rescue kit: merge the workers' parts into out/rescue_kit.blend, write manifest.json and layout_site.json,
render the review images (assets/previews/rescue_*.png).
  Blender -b --factory-startup -P build_rescue_scene.py -- [piles] [kit] [site] [manifest]     (default: all)"""
import bpy, bmesh, math, os, sys, json, glob
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_rescue_common import *
import numpy as np

pi = math.pi


# ------------------------------------------------------------------ layout (game axes: x right, z forward, y up; origin = site centre)
def layout():
    L = []
    def put(asset, x, z, rot=0.0, s=1.0): L.append({"asset": asset, "x": x, "z": z, "rot_y": rot, "scale": s})
    # street runs along z (x ~ 0), 7 m wide; camp at the south end (z < -14); houses on both sides
    put("house_collapsed_a", -9.5, 3.0, 90); put("house_standing_a", -9.8, 13.5, 90); put("house_standing_b", -10.0, -7.5, 90)
    put("house_collapsed_b", 9.6, -2.5, -90); put("house_standing_b", 10.2, 9.0, -90); put("house_standing_a", 9.8, 19.5, -90, 1.0)
    put("house_standing_a", -10.5, 23.5, 96, 0.95); put("wall_fragment_a", 6.6, 2.9, 12); put("wall_fragment_a", -6.3, -2.6, 172)
    put("wall_fragment_a", 7.2, 14.3, -80, 0.9)
    for x, z, r, s, a in ((-19.5, 6.5, 80, 1.0, "a"), (-21, 19.5, 95, 1.05, "b"), (-19, -7.5, 100, 1.0, "b"), (20, 4.5, -85, 1.05, "a"), (21, 17.5, -95, 1.0, "b"),
                          (19.5, -8.5, -90, 1.05, "a"), (-25, 27, 120, 1.1, "a"), (25, 27, -120, 1.1, "b"), (-4, 27.4, 178, 1.05, "b"), (8, 27.6, 185, 1.0, "a")):
        put("house_background_" + a, x, z, r, s)
    # rescue camp
    put("tent_command", -6.5, -20.5, 90); put("pickup_4x4", 5.2, -19.5, 205); put("generator_light_tower", 9.0, -14.0, 140)
    put("generator_light_tower", -4.6, 6.6, -40); put("worklight_tripod", 3.6, -4.4, 60); put("worklight_tripod", -3.9, 15.6, -110)
    put("worklight_tripod", -2.6, -15.2, 200); put("stretcher", -2.2, -17.6, 20); put("stretcher", 3.8, 7.6, 75)
    for x, z, r in ((-3.5, -21.8, 10), (-2.4, -22.0, 95), (-3.2, -20.9, 40), (2.4, -16.2, 0), (7.0, -22.2, 30)): put("crate", x, z, r)
    put("barrier_tape", -4.5, -11.6, 0); put("barrier_post", -3.0, -11.6); put("barrier_tape", 4.5, -11.6, 0); put("barrier_post", 6.0, -11.6)   # camp line, gate in the middle
    put("barrier_tape", 3.3, 4.6, 90); put("barrier_tape", 3.3, 1.6, 90); put("barrier_post", 3.3, 0.1)       # rot 90: local +x runs towards -z
    put("barrier_tape", -3.4, 10.9, 90); put("barrier_post", -3.4, 9.4)
    for x, z in ((-1.8, -11.0), (1.6, -11.1), (2.6, -6.0), (-2.9, -0.5), (2.9, 11.5), (-1.2, 20.2), (4.4, -17.6)): put("traffic_cone", x, z, x * 40)
    # village dressing
    put("olive_tree", 15.0, -13.5, 30, 1.0); put("olive_tree", -15.5, -13.0, 200, 1.15); put("olive_tree", 14.2, 25.0, 90, 0.9); put("olive_tree", -16.5, 9.5, 140, 0.85)
    put("power_pole", 4.6, -8.6, 15); put("power_pole", -4.4, 19.0, 190); put("door_broken", 6.0, -0.2, 40); put("door_broken", -6.2, 6.4, 250)
    rnd = random.Random(5)
    for i in range(46):
        side = rnd.choice((-1, 1)); x = side * rnd.uniform(2.2, 7.5); z = rnd.uniform(-10, 25)
        put(rnd.choice(("scatter_rubble", "scatter_rubble", "scatter_stone", "scatter_block", "scatter_brick")), round(x, 2), round(z, 2), rnd.randint(0, 359), round(rnd.uniform(0.8, 1.3), 2))
    slots = [{"id": "slot1", "x": 1.2, "z": -6.8, "rot_y": 15, "size": "M", "note": "tutorial / open air, near the camp"},
             {"id": "slot2", "x": -5.6, "z": 1.6, "rot_y": 80, "size": "M", "note": "in front of the collapsed earth house"},
             {"id": "slot3", "x": 5.4, "z": 8.2, "rot_y": -75, "size": "M", "note": "east side, concrete-block house"},
             {"id": "slot4", "x": -4.6, "z": 14.8, "rot_y": 95, "size": "L", "note": "stone house, two victims"},
             {"id": "slot5", "x": 3.2, "z": 21.5, "rot_y": 20, "size": "L", "note": "reinforced concrete, night mission"}]
    default = ["pile_wood_M", "pile_earth_M", "pile_block_M", "pile_stone_L", "pile_rc_L"]
    for s, a in zip(slots, default): s["default_asset"] = a
    az, el, le = math.radians(SUN_AZ), math.radians(SUN_EL), math.radians(20.0)
    return {"units": "metres", "axes": "x right, y up, z forward (three.js / glTF axes); rot_y in degrees = Object3D.rotation.y; origin = site centre",
            "ground": {"asset": "ground_site", "size": [60, 60]}, "backdrop": {"asset": "mountains_ring", "x": 0, "z": 0},
            "sky": {"dusk": "sky_dusk.jpg", "night": "sky_night.jpg", "mapping": "equirectangular, u=0.5 faces +x in three.js (scene.background = texture, mapping EquirectangularReflectionMapping)",
                    "sun_dir": [round(math.sin(az) * math.cos(el), 4), round(math.sin(el), 4), round(math.cos(az) * math.cos(el), 4)],
                    "light_dir": [round(math.sin(az) * math.cos(le), 4), round(math.sin(le), 4), round(math.cos(az) * math.cos(le), 4)],
                    "light_note": "sun_dir is where the sun sits in sky_dusk.jpg (5 deg up); put the DirectionalLight at light_dir (same azimuth, 20 deg up) so the ground and pile tops still get warm light and long shadows",
                    "sun_color": "#ffb37a", "ambient_sky": "#5f7bb0", "ambient_ground": "#6b5a48", "fog_color": "#b8a595", "fog_density": 0.012},
            "player_start": {"x": 0.5, "z": -14.5, "rot_y": 0}, "street": {"axis": "z", "x_min": -3.5, "x_max": 3.5, "z_min": -12, "z_max": 26},
            "pile_slots": slots, "objects": L}


# ------------------------------------------------------------------ scene helpers
def append_parts(names=None):
    """Append the finished assets of every worker part. Returns {name: object}."""
    got = {}
    for path in sorted(glob.glob(os.path.join(PARTS, "*.blend"))):
        with bpy.data.libraries.load(path, link=False) as (src, dst):
            dst.objects = [n for n in src.objects if names is None or n in names]
        for o in dst.objects:
            if o is None: continue
            if o.name.split(".")[0] in got or o.get("rs_cat") == "collision": bpy.data.objects.remove(o); continue
            bpy.context.scene.collection.objects.link(o); got[o.name] = o
    return got


def look_at(cam, target):
    d = Vector(target) - cam.location
    cam.rotation_euler = d.to_track_quat("-Z", "Y").to_euler()


def camera(loc, target, lens=35):
    sc = bpy.context.scene
    cd = bpy.data.cameras.new("cam"); cd.lens = lens; cd.clip_end = 2000
    cam = bpy.data.objects.new("cam", cd); sc.collection.objects.link(cam)
    cam.location = loc; look_at(cam, target); sc.camera = cam
    return cam


def render(path, w=1600, h=900, samples=64, exposure=0.0):
    sc = bpy.context.scene
    sc.render.resolution_x, sc.render.resolution_y = w, h; sc.render.resolution_percentage = 100
    sc.cycles.samples = 16 if QUICK else samples; sc.cycles.use_denoising = True
    sc.view_settings.view_transform = "AgX"; sc.view_settings.exposure = exposure
    try: sc.view_settings.look = "AgX - Medium High Contrast"
    except Exception: pass
    sc.render.image_settings.file_format = "PNG"; sc.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("RENDER", path, flush=True)


def sky_world(el=22.0, az=-130.0, strength=1.0, image=None):
    sc = bpy.context.scene
    w = bpy.data.worlds.new("sky"); w.use_nodes = True; sc.world = w; nt = w.node_tree
    bg = nt.nodes["Background"]
    if image:
        tex = nt.nodes.new("ShaderNodeTexEnvironment"); tex.image = bpy.data.images.load(image, check_existing=True)
        nt.links.new(tex.outputs[0], bg.inputs[0])
    else:
        sky = nt.nodes.new("ShaderNodeTexSky"); sky.sky_type = "MULTIPLE_SCATTERING"
        sky.sun_elevation = math.radians(el); sky.sun_rotation = math.radians(az); sky.sun_disc = False
        nt.links.new(sky.outputs[0], bg.inputs[0])
    bg.inputs[1].default_value = strength
    return w


def sun(el, az, strength, color=(1.0, 0.82, 0.62), angle=2.0):
    """az: degrees from +Y (Blender) towards +X."""
    ld = bpy.data.lights.new("sun", "SUN"); ld.energy = strength; ld.color = color; ld.angle = math.radians(angle)
    o = bpy.data.objects.new("sun", ld); bpy.context.scene.collection.objects.link(o)
    e, a = math.radians(el), math.radians(az)
    d = Vector((math.sin(a) * math.cos(e), math.cos(a) * math.cos(e), math.sin(e)))
    o.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
    return o


def plain(name, rgb, emit=0.0):
    m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*rgb, 1); b.inputs["Roughness"].default_value = 0.9
    if emit: b.inputs["Emission Color"].default_value = (*rgb, 1); b.inputs["Emission Strength"].default_value = emit
    return m


def tile(paths, cols, out, w=1600):
    ims = [load_rgb(p) for p in paths]
    ch, cw = ims[0].shape[:2]; rows = (len(ims) + cols - 1) // cols
    sheet = np.full((rows * ch, cols * cw, 3), 0.06, dtype=np.float32)
    for i, im in enumerate(ims):
        r, c = i // cols, i % cols
        sheet[(rows - 1 - r) * ch:(rows - r) * ch, c * cw:(c + 1) * cw] = im
    img = bpy.data.images.new("sheet", cols * cw, rows * ch, alpha=False)
    px = np.ones((rows * ch, cols * cw, 4), dtype=np.float32); px[..., :3] = sheet
    img.pixels.foreach_set(px.ravel()); img.filepath_raw = out; img.file_format = "PNG"; img.save()
    for p in paths: os.remove(p)
    print("SHEET", out, flush=True)


# ------------------------------------------------------------------ previews
def piles_sheet(only=None):
    reset(); sc = bpy.context.scene
    allobjs = append_parts()
    objs = {k: v for k, v in allobjs.items() if k.startswith("pile_") and not k.endswith("_col")}
    sky_world(30, -120, 0.05); sun(34, -125, 3.0)
    g = box(200, 200, 0.1, at=(0, 0, -0.05), name="floor"); g.data.materials.clear(); g.data.materials.append(plain("floor", DUST))
    ref = box(0.5, 0.3, 1.75, at=(0, 0, 0.875), name="ref"); ref.data.materials.clear(); ref.data.materials.append(plain("refm", (0.9, 0.35, 0.05)))
    ring = None; shots = []
    for name in sorted(objs):
        if only and name not in only: continue
        o = objs[name]
        for k in allobjs.values(): k.hide_render = k is not o
        size = name.split("_")[-1]; rx, ry, h = {"M": (3.2, 2.6, 1.55), "L": (4.2, 3.2, 1.9)}[size]
        if ring: bpy.data.objects.remove(ring)
        ring = tube([(rx * math.cos(a), ry * math.sin(a), 0.012) for a in [2 * pi * i / 96 for i in range(97)]], 0.012, 4, mat="void", name="ring")
        ring.data.materials.clear(); ring.data.materials.append(plain("ringm" + name, (1.0, 0.6, 0.1), 2.0))
        ref.location = (-rx - 0.45, -ry * 0.55, 0.875)
        camera((rx * 1.55, -ry * 3.25, 3.0), (-0.3, 0, h * 0.35), 40)
        p = os.path.join(PREV, f"_tmp_{name}.png"); render(p, 800, 520, 56); shots.append(p)
    if not only: tile(shots, 2, os.path.join(PREV, "rescue_piles.png"))
    return shots


def kit_sheet():
    reset(); sc = bpy.context.scene
    objs = append_parts()
    sky_world(30, -120, 0.05); sun(34, -125, 3.0)
    g = box(400, 400, 0.1, at=(0, 0, -0.05), name="floor"); g.data.materials.clear(); g.data.materials.append(plain("floor", DUST))
    shots = []
    def row(names, path, gap=1.2, cam=None, lens=50):
        names = [n for n in names if n in objs]
        if not names: return
        for o in objs.values(): o.hide_render = True
        x = 0.0
        for n in names:
            o = objs[n]; o.hide_render = False; w = o.dimensions.x
            o.location = (x + w / 2, 0, 0); x += w + gap
        W = x - gap; hmax = max(objs[n].dimensions.z for n in names); dmax = max(objs[n].dimensions.y for n in names)
        dist = max(W * 1.25, hmax * 3.2)
        camera((W / 2 + dist * 0.25, -dist - dmax, hmax * 0.9 + dist * 0.28), (W / 2, 0, hmax * 0.42), lens)
        render(path, 1600, 620, 48); shots.append(path)
    row(["house_collapsed_a", "house_collapsed_b", "house_standing_a", "house_standing_b"], os.path.join(PREV, "_tmp_k1.png"), 2.0)
    row(["wall_fragment_a", "house_background_a", "house_background_b", "tent_command", "pickup_4x4", "olive_tree", "power_pole", "generator_light_tower"], os.path.join(PREV, "_tmp_k2.png"), 1.5)
    row(["worklight_tripod", "barrier_tape", "barrier_post", "traffic_cone", "stretcher", "crate", "door_broken", "scatter_brick", "scatter_block", "scatter_stone", "scatter_rubble"], os.path.join(PREV, "_tmp_k3.png"), 0.5)
    if shots: tile(shots, 1, os.path.join(PREV, "rescue_kit_sheet.png"))


def compose_site(objs, lay, night=False):
    sc = bpy.context.scene; made = []
    def inst(name, x, z, rot, s=1.0):
        src = objs.get(name)
        if not src: return None
        o = bpy.data.objects.new(name + "_i", src.data); sc.collection.objects.link(o)
        o.location = (x, -z, 0); o.rotation_euler = (0, 0, math.radians(rot)); o.scale = (s, s, s); made.append(o); return o
    inst("ground_site", 0, 0, 0); inst("mountains_ring", 0, 0, 0)
    for e in lay["objects"]: inst(e["asset"], e["x"], e["z"], e["rot_y"], e.get("scale", 1.0))
    for s in lay["pile_slots"]: inst(s["default_asset"], s["x"], s["z"], s["rot_y"])
    for o in objs.values(): o.hide_render = True
    return made


def site_renders():
    reset(); sc = bpy.context.scene
    objs = append_parts(); lay = layout()
    compose_site(objs, lay)
    sky_world(image=os.path.join(RES, "sky_dusk.jpg"), strength=0.9)
    # Blender world: equirect centre (u=0.5) faces -Y; game +x -> Blender +x, game +z -> Blender -y; sky u=0.5 must face game +x
    mp = sc.world.node_tree.nodes.new("ShaderNodeMapping"); tc = sc.world.node_tree.nodes.new("ShaderNodeTexCoord")
    mp.inputs["Rotation"].default_value = (0, 0, math.pi)
    env = [n for n in sc.world.node_tree.nodes if n.type == "TEX_ENVIRONMENT"][0]
    sc.world.node_tree.links.new(tc.outputs["Generated"], mp.inputs[0]); sc.world.node_tree.links.new(mp.outputs[0], env.inputs[0])
    d = lay["sky"]["light_dir"]                     # game (x, y, z) -> Blender (x, -z, y)
    az = math.degrees(math.atan2(d[0], -d[2])); el = math.degrees(math.asin(d[1]))
    sun(el, az, 1.9, (1.0, 0.60, 0.34), angle=3.0)
    for o in list(sc.objects):                      # work lights: emissive lamps + warm spots
        if o.name.startswith(("generator_light_tower_i", "worklight_tripod_i")):
            top = 4.6 if o.name.startswith("gen") else 1.9
            ld = bpy.data.lights.new("wl", "SPOT"); ld.energy = 9000 if top > 3 else 2500; ld.color = (1.0, 0.86, 0.66); ld.spot_size = 1.9; ld.spot_blend = 0.6; ld.shadow_soft_size = 0.2
            l = bpy.data.objects.new("wl", ld); sc.collection.objects.link(l)
            f = o.matrix_world.to_3x3() @ Vector((0, -1, 0))
            l.location = o.location + Vector((0, 0, top)) + f * 0.4
            l.rotation_euler = (f * 1.0 + Vector((0, 0, -0.75))).to_track_quat("-Z", "Y").to_euler()
    ps = lay["player_start"]
    camera((ps["x"] - 0.8, -(ps["z"] + 1.0), 1.62), (0.6, -6.0, 1.25), 24)
    render(os.path.join(PREV, "rescue_site_dusk.png"), 1600, 900, 96, exposure=0.0)
    camera((16, 34, 30), (0, -4, 0), 28)
    render(os.path.join(PREV, "rescue_site_above.png"), 1600, 900, 64, exposure=0.2)


def kit_blend():
    """One .blend with every asset once (rows by category) for inspection and manual edits."""
    reset(); sc = bpy.context.scene
    objs = append_parts(); rows = {}
    for n, o in sorted(objs.items()):
        cat = o.get("rs_cat", "misc"); r = rows.setdefault(cat, [len(rows) * 14.0, 0.0])
        col = bpy.data.collections.get(cat) or bpy.data.collections.new(cat)
        if col.name not in sc.collection.children: sc.collection.children.link(col)
        sc.collection.objects.unlink(o); col.objects.link(o)
        if n in ("ground_site", "mountains_ring"): continue
        o.location = (r[1] + o.dimensions.x / 2, r[0], 0); r[1] += o.dimensions.x + 1.5
    for im in bpy.data.images:
        if im.filepath: im.filepath = bpy.path.relpath(im.filepath, start=OUT)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "rescue_kit.blend"), compress=True, relative_remap=False)
    print("SAVED rescue_kit.blend", flush=True)


def manifest():
    recs = []
    for p in sorted(glob.glob(os.path.join(PARTS, "*.json"))): recs += json.load(open(p))
    recs = list({r["name"]: r for r in recs}.values())
    recs.sort(key=lambda r: (r["category"], r["name"]))
    total = sum(os.path.getsize(os.path.join(RES, f)) for f in os.listdir(RES) if f.endswith(".glb"))
    doc = {"kit": "rescue (earthquake collapse site, High Atlas village at dusk)", "generator": "game/blender/build_rescue_kit.py (Blender 5.2)",
           "format": "glTF 2.0 binary, Y up, metres, metallic-roughness PBR, textures embedded (JPEG); base colour includes baked AO and dust",
           "axes": "glTF: +Y up. size_m = [x width, y height, z depth]", "glb_total_bytes": total,
           "images": {"sky_dusk": "sky_dusk.jpg", "sky_night": "sky_night.jpg", "ground_detail": "ground_detail.jpg", "ground_detail_normal": "ground_detail_nor.jpg"},
           "assets": recs}
    json.dump(doc, open(os.path.join(RES, "manifest.json"), "w"), indent=1)
    json.dump(layout(), open(os.path.join(RES, "layout_site.json"), "w"), indent=1)
    print(f"MANIFEST {len(recs)} assets, {total / 1e6:.2f} MB of GLB", flush=True)


if __name__ == "__main__":
    a = args() or ["manifest", "blend", "piles", "kit", "site"]
    if "manifest" in a: manifest()
    if "blend" in a: kit_blend()
    if "piles" in a: piles_sheet()
    if "kit" in a: kit_sheet()
    if "site" in a: site_renders()
    for x in a:
        if x.startswith("pile_"): piles_sheet([x])
