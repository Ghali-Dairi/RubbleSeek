"""RubbleSeek characters + hand props: one command rebuilds everything (Blender 5.2, headless).

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P game/blender/build_characters.py -- [names ...] [--no-bake] [--fbx] [--no-previews]

Outputs: game/assets/characters/*.glb (+ manifest.json), game/assets/props/*.glb (+ manifest.json),
game/assets/previews/char_*.png, game/blender/out/characters.blend. See game/DESIGN.md §3-§6."""
import bpy, os, sys, math, json
import numpy as np
from mathutils import Vector as V, Matrix
ROOT = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, ROOT)
import build_characters_lib as L, build_characters_looks as K, build_characters_anim as AN, build_characters_props as PR
GAME = os.path.dirname(ROOT); ASSETS = os.path.join(GAME, "assets")
CH_DIR, PROP_DIR, PREV = (os.path.join(ASSETS, d) for d in ("characters", "props", "previews"))
ARGV = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
bands = K.bands

# ------------------------------------------------------------------ who wears what (DESIGN.md §3)
PEOPLE = {"amina": dict(s=0.96, sh=0.93, wa=0.90, hp=1.0, lm=0.92, ch=0.96, skin="c68e6a", hair_c="1c1612", lip="a8554c"),
          "youssef": dict(s=1.04, sh=1.13, wa=1.08, hp=1.02, lm=1.10, ch=1.07, skin="a8754f", hair_c="16110e", lip="8a4a3c", brow=0.002),
          "salma": dict(s=0.915, sh=0.98, wa=1.02, hp=1.05, lm=1.0, ch=1.0, skin="d2a17e", hair_c="2a1c14", lip="b05a55")}
def front(a): return abs(((a - 270 + 180) % 360) - 180)
def vneck(base, inner, zbot=1.21, ztop=1.45, half=40, bl=()):
    f, c = bands(base, bl)
    return (lambda z, a: inner if (z > zbot and front(a) < half * (z - zbot) / (ztop - zbot)) else f(z)), c + [zbot]
def beard(skin, col): return lambda z, a: col if (z < 1.586 and front(a) < 118) or z < 1.52 else skin
step = lambda z0, z1, v: (lambda z: v * L.sst(z0 - 0.012, z0, z) * (1 - L.sst(z1, z1 + 0.012, z)))
OR, SIL, NAVY, HIVIS, BLK = "e8641b", "c9ccce", "1b2438", "d8e021", "1b1b1d"

def spec(name):
    if name.startswith("student"):
        P = {"student_a": dict(s=0.99, sh=1.04, wa=1.0, lm=1.0, skin="b98560", hair_c="2b1d14", torso=bands("3b6ea5", [(0.0, 0.96, "2d3e5c"), (0.96, 1.0, "335f8f")]), arm=bands("3b6ea5", [(0.60, 0.66, "335f8f")]),
                               leg=bands("2d3e5c"), shoe="e4e4e0", infl=step(0.96, 1.42, 0.012), ainfl=0.008, linfl=0.004, extras=[K.hair("short"), K.collar("335f8f")]),
             "student_b": dict(s=0.93, sh=0.94, wa=0.92, hp=1.03, lm=0.92, skin="d6a888", hair_c="3a2416", lip="b05a55", torso=bands("c99a2e", [(0.0, 0.97, "4a4f58"), (0.97, 1.0, "b3882a")]), arm=bands("c99a2e"),
                               leg=bands("4a4f58"), shoe="6b4a3a", infl=step(0.97, 1.42, 0.010), ainfl=0.006, extras=[K.hair("bun"), K.collar("efe9df")])}[name]
        P["dens"] = 0; return P
    who, outfit = name.split("_"); P = dict(PEOPLE[who]); skin = P["skin"]
    if name == "amina_rescue":
        P.update(torso=bands(OR, [(1.02, 1.06, "2b2b2e"), (1.255, 1.30, SIL)]), arm=bands(OR, [(0.31, 0.35, SIL), (0.61, 0.66, "6e7378")]), leg=bands(OR, [(0.30, 0.345, SIL), (0.0, 0.25, BLK)]),
                 shoe=BLK, glove="6e7378", infl=step(0.80, 1.43, 0.008), ainfl=0.006, linfl=0.008, extras=[K.hair("bun"), K.helmet("f2f2ee"), K.kneepads("3a3d42"), K.collar("d2581a")])
    elif name == "youssef_rescue":
        P.update(torso=bands(NAVY, [(0.99, 1.035, HIVIS), (1.245, 1.295, HIVIS)]), arm=bands(NAVY, [(0.30, 0.345, HIVIS), (0.565, 0.61, HIVIS)]), leg=bands(NAVY, [(0.33, 0.38, HIVIS), (0.0, 0.24, BLK)]),
                 shoe=BLK, glove="26282c", infl=step(0.80, 1.43, 0.014), ainfl=0.010, linfl=0.010, hem=(0.89, NAVY), headcol=beard(skin, "1d1612"),
                 extras=[K.hair("short"), K.helmet("c8201c", lamp=False), K.backpack("22262b", HIVIS), K.collar(NAVY)])
    elif name == "salma_rescue":
        P.update(torso=bands("2a2f3a", [(0.0, 0.96, "39404d"), (1.03, 1.215, "f1f1ec"), (1.215, 1.275, "c9241f"), (1.275, 1.415, "f1f1ec")]), arm=bands("2a2f3a"), leg=bands("39404d", [(0.0, 0.17, "2b2b2e")]),
                 shoe="2b2b2e", infl=step(1.03, 1.415, 0.014), ainfl=0.004, linfl=0.006, extras=[K.hair("scarf", "e4d8c6"), K.cap("f1f1ec", "c9241f"), K.sidebag("e9e9e3", "c9241f", "3a3d42")])
    elif name == "amina_proctor":
        P.update(torso=vneck("1f2a44", "e9eef5", bl=[(0.0, 0.97, "2a2f3a")]), arm=bands("1f2a44", [(0.625, 0.66, "e9eef5")]), leg=bands("2a2f3a"), shoe=BLK, hem=(0.87, "1f2a44"),
                 infl=step(0.97, 1.43, 0.010), ainfl=0.007, linfl=0.004, extras=[K.hair("bun"), K.collar("e9eef5"), K.lanyard()])
    elif name == "youssef_proctor":
        P.update(torso=bands("3a3d42", [(0.0, 0.955, "59616d"), (0.955, 1.0, "2f3237")]), arm=bands("3a3d42", [(0.615, 0.66, "dfe6ee")]), leg=bands("59616d"), shoe="4a3426",
                 infl=step(0.955, 1.43, 0.013), ainfl=0.009, linfl=0.006, headcol=beard(skin, "1d1612"), extras=[K.hair("short"), K.collar("dfe6ee"), K.lanyard()])
    elif name == "salma_proctor":
        P.update(torso=vneck("2f6f73", "efe9df", zbot=1.12, half=34, bl=[(0.0, 0.95, "3a3f4a")]), arm=bands("2f6f73"), leg=bands("3a3f4a"), shoe="3a2a22", hem=(0.66, "2f6f73"),
                 infl=step(0.95, 1.43, 0.012), ainfl=0.008, linfl=0.005, extras=[K.hair("scarf", "aab9c9"), K.glasses(), K.lanyard()])
    return P

PLAYERS = [f"{w}_{o}" for w in PEOPLE for o in ("rescue", "proctor")]; STUDENTS = ["student_a", "student_b"]
STUDENT_CLIPS = ["StandIdle", "Walk", "SitWrite", "SitNervous", "SitCaught"]

# ------------------------------------------------------------------ texture: flat colours x baked AO, unique UVs
def srgb(x): return np.where(x <= 0.0031308, x * 12.92, 1.055 * np.power(np.clip(x, 0, None), 1 / 2.4) - 0.055)
def bake_texture(ob, cols, size, label, do_bake=True, exclude=()):
    sc = bpy.context.scene; me = ob.data
    own = not cols; mats = list(me.materials)                 # props come with their own flat materials
    for c in cols:
        m = bpy.data.materials.new("tmp"); m.use_nodes = True; bs = m.node_tree.nodes["Principled BSDF"]
        bs.inputs["Base Color"].default_value = (*L.hexc(c), 1); bs.inputs["Roughness"].default_value = 0.8; me.materials.append(m); mats.append(m)
    if not own: me.set_sharp_from_angle(angle=math.radians(50))
    bpy.ops.object.select_all(action="DESELECT"); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    skip = [me.materials.find(x) for x in exclude]
    bpy.context.tool_settings.mesh_select_mode = (False, False, True)
    for p in me.polygons: p.select = p.material_index not in skip
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004); bpy.ops.object.mode_set(mode="OBJECT")
    if not do_bake: return None
    img = bpy.data.images.new(label + "_bake", size, size, alpha=False, float_buffer=True); img.colorspace_settings.name = "Non-Color"
    dummy = bpy.data.images.new("dummy_bake", 8, 8); nodes = []
    for m in mats:
        n = m.node_tree.nodes.new("ShaderNodeTexImage"); n.image = dummy if m.name in exclude else img; m.node_tree.nodes.active = n; nodes.append((m, n))
    sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 48; sc.render.bake.margin = 8
    if not sc.world: sc.world = bpy.data.worlds.new("w")
    sc.world.light_settings.distance = 0.22
    hidden = [o for o in sc.objects if o.type == "MESH" and o is not ob and not o.hide_render]
    for o in hidden: o.hide_render = True
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"COLOR"}, use_clear=True); d = np.array(img.pixels[:], dtype=np.float32).reshape(size, size, 4)
    sc.cycles.samples = 64
    bpy.ops.object.bake(type="AO", use_clear=True); a = np.array(img.pixels[:], dtype=np.float32).reshape(size, size, 4)
    for o in hidden: o.hide_render = False
    ao = np.clip(a[..., :3], 0, 1) ** 1.25; out = d.copy(); out[..., :3] = srgb(d[..., :3] * (0.30 + 0.70 * ao)); out[..., 3] = 1
    tex = bpy.data.images.new(label, size, size, alpha=False); tex.pixels.foreach_set(out.ravel()); tex.update()
    os.makedirs(os.path.join(ROOT, "out", "tex"), exist_ok=True)
    tex.filepath_raw = os.path.join(ROOT, "out", "tex", label + ".png"); tex.file_format = "PNG"; tex.save(); tex.pack()
    bpy.data.images.remove(img)
    m = bpy.data.materials.new(label); m.use_nodes = True; bs = m.node_tree.nodes["Principled BSDF"]; bs.inputs["Roughness"].default_value = 0.78
    n = m.node_tree.nodes.new("ShaderNodeTexImage"); n.image = tex; m.node_tree.links.new(n.outputs["Color"], bs.inputs["Base Color"])
    keep = [me.materials.find(x) for x in exclude]
    idx = [0 if p.material_index not in keep else 1 + keep.index(p.material_index) for p in me.polygons]
    ex = [me.materials[i] for i in keep]; me.materials.clear(); me.materials.append(m)
    for x in ex: me.materials.append(x)
    me.polygons.foreach_set("material_index", idx); me.update()          # after clear(): it resets the indices
    for t, n in nodes:
        if own and t.name in exclude: t.node_tree.nodes.remove(n)
        else: bpy.data.materials.remove(t)
    bpy.data.images.remove(dummy)
    return tex

# ------------------------------------------------------------------ clips -> actions on NLA tracks (one track per clip)
def set_pose(arm, fr):
    q, loc = fr
    for b, x in q.items(): arm.pose.bones[b].rotation_quaternion = x
    arm.pose.bones["Hips"].location = loc

KEY_STEP = {"Idle": 3, "CrouchIdle": 3, "StandIdle": 3, "SitWrite": 2, "SitNervous": 2}     # keys every n frames (linear), slow clips only
def make_clips(arm, s, names):
    bpy.context.preferences.edit.keyframe_new_interpolation_type = "LINEAR"
    rig = AN.Rig(arm, s); baked = {}; info = {}
    arm.animation_data_create()
    for name, secs, loop, speed, kind, fn in AN.CLIPS:
        if name not in names: continue
        fr, inf = AN.bake_clip(rig, name, secs, loop, kind, fn); baked[name] = fr
        info[name] = dict(name=name, length=secs, fps=AN.FPS, frames=len(fr) - 1, loop=loop, speed_mps=speed, seeker=name in AN.SEEKER_CLIPS, **({"hip_drop_m": inf["drop"]} if kind == "gait" else {}))
        act = bpy.data.actions.new(f"{arm.name}|{name}"); arm.animation_data.action = act; prev = {}
        step = KEY_STEP.get(name, 1); info[name]["key_step"] = step
        for f, (q, loc) in enumerate(fr):
            if f % step: continue
            for b, x in q.items():
                if b in prev and prev[b].dot(x) < 0: x = -x
                prev[b] = x; pb = arm.pose.bones[b]; pb.rotation_quaternion = x; pb.keyframe_insert("rotation_quaternion", frame=f)
            pb = arm.pose.bones["Hips"]; pb.location = loc; pb.keyframe_insert("location", frame=f)
        for layer in act.layers:                                     # Blender 5 layered actions: plain linear keys -> glTF LINEAR samplers
            for strip in layer.strips:
                for bag in strip.channelbags:
                    for fc in bag.fcurves:
                        for kp in fc.keyframe_points: kp.interpolation = "LINEAR"
        slot = arm.animation_data.action_slot
        arm.animation_data.action = None
        tr = arm.animation_data.nla_tracks.new(); tr.name = name; st = tr.strips.new(name, 0, act); st.name = name
        try: st.action_slot = slot
        except Exception: pass
        tr.mute = True
    for pb in arm.pose.bones: pb.rotation_quaternion = (1, 0, 0, 0); pb.location = (0, 0, 0)
    return baked, info

def export_glb(objs, path, anim=True):
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.hide_render = False; o.hide_set(False); o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    kw = dict(filepath=path, export_format="GLB", use_selection=True, export_yup=True, export_animations=anim, export_apply=False)
    acts = []
    if anim:
        kw.update(export_animation_mode="ACTIONS", export_force_sampling=False, export_anim_single_armature=False, export_anim_slide_to_zero=True,
                  export_image_format="JPEG", export_jpeg_quality=90, export_skins=True, export_all_influences=False, export_reset_pose_bones=True)
        acts = [a for a in bpy.data.actions if a.name.startswith(objs[0].name + "|")]
        for a in acts: a.name = a.name.split("|")[1]                 # clip names in the file are exactly DESIGN.md §5
    bpy.ops.export_scene.gltf(**kw)
    for a in acts: a.name = objs[0].name + "|" + a.name

def export_fbx(objs, path):
    """Unity FBX (DESIGN.md §6). Kept for when Unity is installed; run with --fbx."""
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs: o.select_set(True)
    bpy.ops.export_scene.fbx(filepath=path, use_selection=True, axis_forward="-Z", axis_up="Y", apply_unit_scale=True, apply_scale_options="FBX_SCALE_UNITS",
                             add_leaf_bones=False, bake_anim=True, bake_anim_use_nla_strips=True, bake_anim_use_all_actions=False, bake_anim_simplify_factor=0.0,
                             object_types={"ARMATURE", "MESH"}, path_mode="COPY", embed_textures=False, mesh_smooth_type="FACE")

# ------------------------------------------------------------------ previews (Eevee)
KPROP = Matrix(((1, 0, 0), (0, 0, 1), (0, -1, 0))).to_4x4()          # prop axes -> Prop_R bone axes (prop +Z = bone +Y)
def stage(res, cam_loc, target, ortho=None, lens=60):
    sc = bpy.context.scene; coll = bpy.data.collections.new("stage"); sc.collection.children.link(coll)
    sc.render.engine = "BLENDER_EEVEE"; sc.render.resolution_x, sc.render.resolution_y = res; sc.render.resolution_percentage = 100
    try: sc.eevee.taa_render_samples = 24
    except Exception: pass
    sc.view_settings.view_transform = "Standard"; sc.render.image_settings.file_format = "PNG"
    if not sc.world: sc.world = bpy.data.worlds.new("w")
    sc.world.use_nodes = True; bg = sc.world.node_tree.nodes["Background"]; bg.inputs[0].default_value = (0.62, 0.66, 0.72, 1); bg.inputs[1].default_value = 0.9
    cd = bpy.data.cameras.new("cam"); cam = bpy.data.objects.new("cam", cd); coll.objects.link(cam); cam.location = cam_loc
    cam.rotation_euler = (V(target) - V(cam_loc)).to_track_quat("-Z", "Y").to_euler(); cd.lens = lens; cd.clip_end = 200
    if ortho: cd.type = "ORTHO"; cd.ortho_scale = ortho
    sc.camera = cam
    for nm, en, rot in (("key", 3.2, (50, 0, 35)), ("fill", 1.0, (60, 0, -120))):
        ld = bpy.data.lights.new(nm, "SUN"); ld.energy = en; ld.angle = math.radians(12); lo = bpy.data.objects.new(nm, ld); coll.objects.link(lo)
        lo.rotation_euler = [math.radians(a) for a in rot]
    gm = PR.flat("stage_ground", "9aa0a6", 0.9); me = bpy.data.meshes.new("ground"); me.from_pydata([(-40, -40, 0), (40, -40, 0), (40, 40, 0), (-40, 40, 0)], [], [(0, 1, 2, 3)])
    me.materials.append(gm); coll.objects.link(bpy.data.objects.new("ground", me))
    return coll, cam

def box(coll, c, size, hx):
    me = bpy.data.meshes.new("box"); x, y, z = (d / 2 for d in size)
    vs = [(sx * x, sy * y, sz * z) for sz in (-1, 1) for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
    me.from_pydata(vs, [], [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]); me.materials.append(PR.flat("box_" + hx, hx, 0.8))
    o = bpy.data.objects.new("box", me); o.location = c; coll.objects.link(o); return o

def label(coll, cam, text, loc, size=0.13):
    cu = bpy.data.curves.new("txt", "FONT"); cu.body = text; cu.size = size; o = bpy.data.objects.new("txt", cu); coll.objects.link(o)
    o.location = loc; o.rotation_euler = cam.rotation_euler; cu.materials.append(PR.flat("label_ink", "101418", 1.0)); return o

def snap(coll, ch, fr, M, seeker=None):
    arm, body = ch["arm"], ch["body"]; set_pose(arm, fr); bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(body.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    o = bpy.data.objects.new("snap", me); coll.objects.link(o); o.matrix_world = M @ body.matrix_world
    if seeker:
        k = bpy.data.objects.new("snap_seeker", seeker.data); coll.objects.link(k); k.matrix_world = M @ arm.matrix_world @ arm.pose.bones["Prop_R"].matrix @ KPROP
    return o

def shoot(coll, path, originals):
    for o in originals: o.hide_render = True
    bpy.context.scene.render.filepath = path; bpy.ops.render.render(write_still=True)
    for o in list(coll.objects): bpy.data.objects.remove(o, do_unlink=True)
    bpy.data.collections.remove(coll)

def previews(chars, seeker, which):
    orig = [c[k] for c in chars.values() for k in ("arm", "body")] + [seeker]
    T = lambda x, y=0, rz=0: Matrix.Translation((x, y, 0)) @ Matrix.Rotation(math.radians(rz), 4, "Z")
    pl = [n for n in PLAYERS if n in chars]
    if "lineup" in which and pl:
        coll, cam = stage((1600, 760), (0, -13.5, 1.35), (0, 0, 0.90), lens=78)
        for i, n in enumerate(pl): snap(coll, chars[n], chars[n]["baked"]["Idle"][0], T((i - (len(pl) - 1) / 2) * 0.86, 0, 28), seeker)
        shoot(coll, os.path.join(PREV, "char_lineup.png"), orig)
    if "turn" in which:
        for n in [n for n in pl if n.endswith("rescue")]:
            coll, cam = stage((1600, 900), (0, -7.5, 1.0), (0, 0, 0.92), lens=70)
            for i, rz in enumerate((0, 90, 180)): snap(coll, chars[n], chars[n]["baked"]["StandIdle"][0], T((i - 1) * 1.15, 0, rz))
            shoot(coll, os.path.join(PREV, f"char_turn_{n.split('_')[0]}.png"), orig)
    only = next((w[7:].split(",") for w in which if w.startswith("strips:")), None)
    if "strips" in which or only:
        for name, secs, loop, speed, kind, fn in AN.CLIPS:
            n = next((x for x in (["student_a", "student_b"] if name.startswith("Sit") else ["amina_rescue", "youssef_rescue", "salma_rescue"] + pl) if x in chars and name in chars[x]["baked"]), None)
            if not n: continue
            fr = chars[n]["baked"][name]; N = len(fr) - 1; sit = name.startswith("Sit")
            if only and name not in only: continue
            coll, cam = stage((1600, 470), (0, -12, 1.5), (0, 0, 0.98), ortho=8.6)
            for i in range(8):
                x = (i - 3.5) * 1.04; f = round(i * N / 8) if loop else round(i * N / 7)
                snap(coll, chars[n], fr[f], T(x, 0, 62), seeker if name in AN.SEEKER_CLIPS else None)
                if sit: box(coll, (x + 0.02, 0.0, 0.225), (0.40, 0.40, 0.45), "6d7178").rotation_euler.z = math.radians(62)
            label(coll, cam, f"{name}   {secs:.1f} s   {'loop' if loop else 'one-shot'}" + (f"   {speed} m/s" if speed else "") + f"   ({n})", (-4.15, 0, 2.02))
            shoot(coll, os.path.join(PREV, f"char_anim_{name}.png"), orig)
    st = [n for n in STUDENTS if n in chars]
    if "seated" in which and st:
        coll, cam = stage((1600, 900), (2.7, -2.7, 1.45), (0, -0.25, 0.62), lens=50)
        for i, n in enumerate(st):
            x = (i - (len(st) - 1) / 2) * 1.3; cl = "SitWrite" if i % 2 == 0 else "SitNervous"
            snap(coll, chars[n], chars[n]["baked"][cl][20], T(x)); box(coll, (x, 0.02, 0.225), (0.40, 0.40, 0.45), "6d7178"); box(coll, (x, -0.50, 0.725), (1.2, 0.6, 0.03), "b89b74"); [box(coll, (x + sx * 0.57, -0.50 + sy * 0.27, 0.355), (0.03, 0.03, 0.71), "6d7178") for sx in (-1, 1) for sy in (-1, 1)]
        shoot(coll, os.path.join(PREV, "char_students_seated.png"), orig)
    for c in chars.values(): set_pose(c["arm"], ({b: (1, 0, 0, 0) for b in AN.FK}, (0, 0, 0)))

# ------------------------------------------------------------------ main
def tris(ob): ob.data.calc_loop_triangles(); return len(ob.data.loop_triangles)
def merge_manifest(path, head, items):
    old = {}
    if os.path.exists(path):
        try: old = {i["name"]: i for i in json.load(open(path)).get("items", [])}
        except Exception: old = {}
    old.update({i["name"]: i for i in items}); head["items"] = list(old.values())
    json.dump(head, open(path, "w"), indent=1)

def main():
    names = [a for a in ARGV if not a.startswith("--")] or PLAYERS + STUDENTS
    do_bake = "--no-bake" not in ARGV; fbx = "--fbx" in ARGV
    for d in (CH_DIR, PROP_DIR, PREV, os.path.join(ROOT, "out")): os.makedirs(d, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.fps = AN.FPS; sc.unit_settings.system = "METRIC"
    # props
    pitems = []; seeker = None
    for pn, (fn, pivot, col) in PR.PROPS.items():
        ob = fn(); slots = [m.name for m in ob.data.materials]
        if pn == "seeker":
            seeker = ob
            if do_bake: bake_texture(ob, [], 512, "seeker", exclude=("oled_screen",)); slots = [m.name for m in ob.data.materials]
        export_glb([ob], os.path.join(PROP_DIR, pn + ".glb"), anim=False)
        if fbx: export_fbx([ob], os.path.join(PROP_DIR, pn + ".fbx"))
        dim = [round(d, 4) for d in ob.dimensions]
        pitems.append(dict(name=pn, files=[pn + ".glb"] + ([pn + ".fbx"] if fbx else []), triangles=tris(ob), size_m=dim, pivot=pivot, collider=col, material_slots=slots))
        ob.hide_render = True
        if pn != "seeker": ob.hide_set(True)
    merge_manifest(os.path.join(PROP_DIR, "manifest.json"), dict(units="metres", up="Y (glTF) / Z (Blender)", attach="parent to bone Prop_R or Prop_L with identity local transform"), pitems)
    # characters
    chars = {}; items = []
    for n in names:
        P = spec(n); arm, body, cols = K.build(n, P)
        bake_texture(body, cols, 1024, n, do_bake)
        clipnames = STUDENT_CLIPS if n in STUDENTS else [c[0] for c in AN.CLIPS]
        baked, info = make_clips(arm, P["s"], clipnames)
        export_glb([arm, body], os.path.join(CH_DIR, n + ".glb"))
        if fbx: export_fbx([arm, body], os.path.join(CH_DIR, n + ".fbx"))
        h = max(v.co.z for v in body.data.vertices)
        items.append(dict(name=n, files=[n + ".glb"] + ([n + ".fbx", n + ".png"] if fbx else []), kind="student" if n in STUDENTS else "player", triangles=tris(body), height_m=round(h, 3),
                          scale=P["s"], bytes=os.path.getsize(os.path.join(CH_DIR, n + ".glb")), pivot="feet centre on the ground, faces +Z in glTF (-Y in Blender)", collider=f"capsule r 0.25 h {round(h, 2)}", material_slots=[m.name for m in body.data.materials],
                          texture="1024x1024 base colour with baked AO", clips=[info[c] for c in clipnames]))
        chars[n] = dict(arm=arm, body=body, baked=baked); arm.hide_render = True; body.hide_render = True
        print("BUILT", n, items[-1]["triangles"], "tris", os.path.getsize(os.path.join(CH_DIR, n + ".glb")) // 1024, "KB", {c: info[c].get("hip_drop_m") for c in info if "hip_drop_m" in info[c]})
    merge_manifest(os.path.join(CH_DIR, "manifest.json"), dict(units="metres", fps=AN.FPS, skeleton=L.BONES, attach_bones=["Prop_R", "Prop_L", "Prop_Head"],
                   seat=dict(seat_height=0.45, desk_top=0.74, hips_over="seat centre (character origin)", desk_near_edge_z_gltf=0.20),
                   notes="All clips are in place (no root motion); move the character at speed_mps to avoid foot sliding. Loops: last frame = first frame."), items)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(ROOT, "out", "characters.blend"))
    if "--no-previews" not in ARGV:
        which = [a[10:] for a in ARGV if a.startswith("--preview=")] or ["lineup", "turn", "strips", "seated"]
        previews(chars, seeker, which)
    print("DONE")

if __name__ == "__main__":
    main()
