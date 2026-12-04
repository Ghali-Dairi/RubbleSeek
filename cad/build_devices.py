"""RubbleSeek device models for Blender 5.x (headless).

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P cad/build_devices.py -- [device ...] [--frames] [--quick]

For every device: printable STL (case + lid, millimetres), GLB (whole assembly), .blend, 4 stills
(carcass / mounted / exploded / final) and PNG frames for the 12 s video (assembled by cad/make_videos.py).
All dimensions are millimetres in the specs below; the scene itself is in metres (1 mm = 0.001)."""
import bpy, bmesh, math, os, sys
from mathutils import Vector

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "out")
TEX = os.path.join(ROOT, "textures")
MM = 0.001
FPS, F_END = 24, 288
PH = {"carcass": (1, 60), "mount": (61, 175), "explode": (176, 215), "collapse": (216, 250), "power": (251, 288)}

# ------------------------------------------------------------------ helpers
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    sc = bpy.context.scene
    sc.unit_settings.system = "METRIC"; sc.unit_settings.scale_length = 1.0
    sc.render.fps = FPS; sc.frame_start = 1; sc.frame_end = F_END
    return sc

def mat(name, color, metallic=0.0, rough=0.5, emit=None, strength=0.0, image=None, alpha=1.0, transmission=0.0):
    m = bpy.data.materials.get(name)
    if m: return m
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree; b = nt.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = rough
    if transmission:
        b.inputs["Transmission Weight"].default_value = transmission
    if alpha < 1:
        b.inputs["Alpha"].default_value = alpha
    if emit is not None:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = strength
    if image:
        tex = nt.nodes.new("ShaderNodeTexImage"); tex.image = bpy.data.images.load(image)
        nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
        nt.links.new(tex.outputs["Color"], b.inputs["Emission Color"])
        b.inputs["Emission Strength"].default_value = strength
    return m

WEB = os.path.join(ROOT, "assets_web")        # CC0 assets from Poly Haven (see assets_web/LICENSE.txt)

def _nodes(m):
    nt = m.node_tree; return nt, nt.nodes, nt.links, nt.nodes.get("Principled BSDF")

def _set(b, name, v):
    try: b.inputs[name].default_value = v
    except Exception: pass

def tex_mat(name, path, rough=0.4, metallic=0.0, coat=0.0):
    """Image on the top face via Generated coordinates (boxes span 0..1 in X/Y)."""
    key = "tex_" + name
    m = bpy.data.materials.get(key)
    if m: return m
    m = bpy.data.materials.new(key); m.use_nodes = True
    nt, n, l, b = _nodes(m)
    tc = n.new("ShaderNodeTexCoord"); im = n.new("ShaderNodeTexImage"); im.image = bpy.data.images.load(path)
    im.interpolation = "Cubic"; im.extension = "EXTEND"
    l.new(tc.outputs["Generated"], im.inputs["Vector"]); l.new(im.outputs["Color"], b.inputs["Base Color"])
    _set(b, "Roughness", rough); _set(b, "Metallic", metallic); _set(b, "Coat Weight", coat); _set(b, "Coat Roughness", 0.15)
    return m

def pla(name, color, rough=0.48):
    """FDM-printed PLA: 0.2 mm layer lines (wave bump along Z) + fine grain in the roughness."""
    key = "pla_" + name
    m = bpy.data.materials.get(key)
    if m: return m
    m = bpy.data.materials.new(key); m.use_nodes = True
    nt, n, l, b = _nodes(m)
    _set(b, "Base Color", (*color, 1)); _set(b, "Roughness", rough); _set(b, "Specular IOR Level", 0.45)
    tc = n.new("ShaderNodeTexCoord")
    wave = n.new("ShaderNodeTexWave"); wave.wave_type = "BANDS"; wave.bands_direction = "Z"
    wave.inputs["Scale"].default_value = 2 * math.pi / (10 * 0.0002)   # Blender bands: period = 2*pi / (10*scale) m -> 0.2 mm layers
    wave.inputs["Distortion"].default_value = 0.6; wave.inputs["Detail"].default_value = 1.0
    l.new(tc.outputs["Object"], wave.inputs["Vector"])
    noise = n.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 900.0; noise.inputs["Detail"].default_value = 6.0
    l.new(tc.outputs["Object"], noise.inputs["Vector"])
    bump = n.new("ShaderNodeBump"); bump.inputs["Strength"].default_value = 0.22; bump.inputs["Distance"].default_value = 0.00006
    mix = n.new("ShaderNodeMath"); mix.operation = "MULTIPLY_ADD"; mix.inputs[1].default_value = 0.85; mix.inputs[2].default_value = 0.0
    l.new(wave.outputs["Fac"], mix.inputs[0])
    add = n.new("ShaderNodeMath"); add.operation = "ADD"
    l.new(mix.outputs[0], add.inputs[0]); n_scale = n.new("ShaderNodeMath"); n_scale.operation = "MULTIPLY"; n_scale.inputs[1].default_value = 0.15
    l.new(noise.outputs["Fac"], n_scale.inputs[0]); l.new(n_scale.outputs[0], add.inputs[1])
    l.new(add.outputs[0], bump.inputs["Height"]); l.new(bump.outputs["Normal"], b.inputs["Normal"])
    rr = n.new("ShaderNodeMapRange"); rr.inputs["To Min"].default_value = rough - 0.08; rr.inputs["To Max"].default_value = rough + 0.08
    l.new(noise.outputs["Fac"], rr.inputs["Value"]); l.new(rr.outputs["Result"], b.inputs["Roughness"])
    return m

def brushed_metal(name, color=(0.78, 0.8, 0.82), label=None):
    """Brushed tin-plate can; optional laser marking on top (label image)."""
    key = "metal_" + name
    m = bpy.data.materials.get(key)
    if m: return m
    m = bpy.data.materials.new(key); m.use_nodes = True
    nt, n, l, b = _nodes(m)
    _set(b, "Metallic", 1.0); _set(b, "Base Color", (*color, 1))
    tc = n.new("ShaderNodeTexCoord")
    br = n.new("ShaderNodeTexImage"); br.image = bpy.data.images.load(os.path.join(TEX, "brushed.png")); br.image.colorspace_settings.name = "Non-Color"
    l.new(tc.outputs["Generated"], br.inputs["Vector"])
    rr = n.new("ShaderNodeMapRange"); rr.inputs["To Min"].default_value = 0.18; rr.inputs["To Max"].default_value = 0.34
    l.new(br.outputs["Color"], rr.inputs["Value"]); l.new(rr.outputs["Result"], b.inputs["Roughness"])
    if label:
        im = n.new("ShaderNodeTexImage"); im.image = bpy.data.images.load(os.path.join(TEX, label)); im.extension = "EXTEND"
        l.new(tc.outputs["Generated"], im.inputs["Vector"]); l.new(im.outputs["Color"], b.inputs["Base Color"])
    return m

def hexc(h):
    h = h.lstrip("#"); c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)   # sRGB -> linear

def link(obj, coll=None):
    (coll or bpy.context.scene.collection).objects.link(obj); return obj

def mesh_obj(name, bm, material=None, loc=(0, 0, 0), coll=None):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); o.location = Vector(loc) * MM
    if material: me.materials.append(material)
    return link(o, coll)

def box(name, w, d, h, loc, material=None, bevel=0.0, coll=None):
    """Box w x d x h (mm) whose BOTTOM-centre sits at loc (mm)."""
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * w, v.co.y * d, v.co.z * h + h / 2)) * MM
    o = mesh_obj(name, bm, material, loc, coll)
    if bevel:
        mod = o.modifiers.new("bevel", "BEVEL"); mod.width = bevel * MM; mod.segments = 4; mod.limit_method = "ANGLE"
    return o

def cyl(name, r, h, loc, material=None, seg=40, axis="Z", coll=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=seg, radius1=r * MM, radius2=r * MM, depth=h * MM)
    for v in bm.verts: v.co.z += h * MM / 2
    if axis == "X":
        for v in bm.verts: v.co = Vector((v.co.z - h * MM / 2, v.co.y, v.co.x))
    if axis == "Y":
        for v in bm.verts: v.co = Vector((v.co.x, v.co.z - h * MM / 2, v.co.y))
    return mesh_obj(name, bm, material, loc, coll)

def bake(o):
    """Apply all modifiers (headless-safe: through the evaluated mesh)."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    mats = [m for m in o.data.materials if m]
    o.modifiers.clear(); o.data = me
    me.materials.clear()
    for m in mats[:1]: me.materials.append(m)
    for poly in me.polygons: poly.material_index = 0          # cutter faces take the part's own material
    return o

def cut(target, cutters, union=False):
    for c in cutters:
        m = target.modifiers.new("b", "BOOLEAN"); m.operation = "UNION" if union else "DIFFERENCE"; m.object = c; m.solver = "EXACT"
    bake(target)
    for c in cutters: bpy.data.objects.remove(c, do_unlink=True)
    return target

def rbox(name, w, d, h, r, loc, material=None, coll=None):
    """Rounded-corner box (vertical edges rounded)."""
    # Closed solid by construction: rounded-rectangle outline (arc vertices) extruded from z=0 to z=h.
    r = max(0.2, min(r, w / 2 - 0.01, d / 2 - 0.01))
    seg = 10
    ring = []
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            ring.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    bm = bmesh.new()
    bot = [bm.verts.new(Vector((x, y, 0)) * MM) for x, y in ring]
    top = [bm.verts.new(Vector((x, y, h)) * MM) for x, y in ring]
    bm.faces.new(list(reversed(bot))); bm.faces.new(top)
    n = len(ring)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bot[i], bot[j], top[j], top[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = mesh_obj(name, bm, material, loc, coll)
    for p in o.data.polygons: p.use_smooth = abs(p.normal.z) < 0.5      # smooth rounded walls, flat top/bottom
    return o

def text_mesh(txt, size, loc, depth=1.0, coll=None, material=None, rot_z=0.0):
    cu = bpy.data.curves.new("txt", "FONT"); cu.body = txt; cu.size = size * MM; cu.extrude = depth * MM / 2
    cu.align_x = "CENTER"; cu.align_y = "CENTER"
    o = bpy.data.objects.new("txt_" + txt, cu); o.location = Vector(loc) * MM; o.rotation_euler.z = rot_z; link(o, coll)
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    m = bpy.data.objects.new("txtmesh_" + txt, me); m.location = o.location; m.rotation_euler = o.rotation_euler
    if material: me.materials.append(material)
    link(m, coll); bpy.data.objects.remove(o, do_unlink=True)
    return m

def wire(name, pts_mm, color, radius=0.55, coll=None):
    cu = bpy.data.curves.new(name, "CURVE"); cu.dimensions = "3D"; cu.bevel_depth = radius * MM; cu.bevel_resolution = 3
    sp = cu.splines.new("BEZIER"); sp.bezier_points.add(len(pts_mm) - 1)
    for bp, p in zip(sp.bezier_points, pts_mm):
        bp.co = Vector(p) * MM; bp.handle_left_type = bp.handle_right_type = "AUTO"
    o = bpy.data.objects.new(name, cu); link(o, coll)
    wm = mat("wire_" + color, hexc(color), rough=0.28)
    _set(wm.node_tree.nodes["Principled BSDF"], "Coat Weight", 0.6)
    cu.materials.append(wm)
    return o

def parent(child, par):
    """Parent without moving the child (parents here are never rotated at build time)."""
    child.location = child.location - par.location
    child.parent = par

def group(name, coll=None):
    e = bpy.data.objects.new(name, None); e.empty_display_size = 0.01; return link(e, coll)

# ------------------------------------------------------------------ component library (all mm)
M = {}
def mats():
    M.update(
        pcb_black=mat("pcb_black", hexc("1b1f24"), rough=0.45), pcb_blue=mat("pcb_blue", hexc("1d4f91"), rough=0.4),
        pcb_green=mat("pcb_green", hexc("2f6b3c"), rough=0.4), pcb_purple=mat("pcb_purple", hexc("5b3a8c"), rough=0.4),
        perf=mat("perfboard", hexc("c8a46a"), rough=0.7), shield=mat("shield", hexc("c9ced3"), metallic=1.0, rough=0.25),
        chip=mat("chip", hexc("111214"), rough=0.35), gold=mat("gold", hexc("d4a43a"), metallic=1.0, rough=0.3),
        header=mat("header", hexc("16181a"), rough=0.6), patch=mat("gps_patch", hexc("d8c08a"), rough=0.6),
        bank=pla("powerbank", hexc("2b2f34"), rough=0.35), rubber=mat("rubber", hexc("141516"), rough=0.78),
        red=mat("btn_red", hexc("d23b3b"), rough=0.4), glass=mat("oled_glass", hexc("05080a"), rough=0.08),
        led_off=mat("led", hexc("ff3b30"), rough=0.2, emit=hexc("ff3b30"), strength=0.0),
        brass=mat("brass", hexc("b8923a"), metallic=1.0, rough=0.35), lens=mat("cam_lens", hexc("0b0d10"), rough=0.05, metallic=0.4),
    )
    M["shield"] = brushed_metal("shield")
    M["steel"] = brushed_metal("steel", (0.62, 0.64, 0.66))
    # rubber: fine ribbed bump; solder-mask colours get a gloss coat
    b = M["rubber"].node_tree.nodes["Principled BSDF"]; nt = M["rubber"].node_tree
    wv = nt.nodes.new("ShaderNodeTexWave"); wv.bands_direction = "Z"; wv.inputs["Scale"].default_value = 400.0
    tc = nt.nodes.new("ShaderNodeTexCoord"); nt.links.new(tc.outputs["Object"], wv.inputs["Vector"])
    bp = nt.nodes.new("ShaderNodeBump"); bp.inputs["Strength"].default_value = 0.15; bp.inputs["Distance"].default_value = 0.0002
    nt.links.new(wv.outputs["Fac"], bp.inputs["Height"]); nt.links.new(bp.outputs["Normal"], b.inputs["Normal"])
    for k in ("pcb_black", "pcb_blue", "pcb_green", "pcb_purple"):
        _set(M[k].node_tree.nodes["Principled BSDF"], "Coat Weight", 0.5)
    _set(M["glass"].node_tree.nodes["Principled BSDF"], "Coat Weight", 1.0)

PCB_TEX = {"esp32": "pcb_esp32.png", "lora_sx1278": "pcb_lora.png", "microsd": "pcb_microsd.png", "mpu6050": "pcb_mpu.png",
           "gps_neo6m": "pcb_gps.png", "esp32cam": "pcb_esp32cam.png", "esp32cam_mb": "pcb_esp32cam_mb.png", "oled": "pcb_oled.png"}
def pcb_mat(name, fallback):
    t = PCB_TEX.get(name)
    return tex_mat(name, os.path.join(TEX, t), rough=0.35, coat=0.45) if t and os.path.exists(os.path.join(TEX, t)) else M[fallback]

def gold_pins(pref, x0, y, n, z, coll, h=11.0, pitch=2.54):
    """Row of square gold pins (0.64 mm) through a header, built with an Array modifier."""
    p = box(pref + "_pins_gold", 0.64, 0.64, h, (x0, y, z - 2.5), M["gold"], coll=coll)
    a = p.modifiers.new("arr", "ARRAY"); a.count = n; a.use_relative_offset = False; a.use_constant_offset = True
    a.constant_offset_displace = (pitch * MM, 0, 0)
    return p

def headers(pref, x0, y, n, z, coll, pitch=2.54):
    bar = box(pref + "_hdr", pitch * n, 2.5, 8.5, (x0 + pitch * (n - 1) / 2, y, z), M["header"], coll=coll)
    return [bar, gold_pins(pref, x0, y, n, z + 1.0, coll, h=9.0)]

def esp32(name, loc, coll, on_headers=True):
    """ESP32-WROOM-32 38-pin dev board, USB-C (the boards in hand): 55 x 28 mm, 2 x 19 pins, rows 25.4 mm apart.
    Pin 0 of each row is at the USB end (-X)."""
    x, y, z = loc
    g = group(name, coll); g.location = Vector(loc) * MM
    zz = z + (8.5 if on_headers else 0)
    parts = [box(name + "_pcb", 55, 28, 1.6, (x, y, zz), pcb_mat("esp32", "pcb_black"), coll=coll),
             box(name + "_can", 18, 16, 3.2, (x + 13.5, y, zz + 1.6), brushed_metal("esp32can", label="mark_esp32can.png"), coll=coll),
             box(name + "_ant", 6, 18, 0.8, (x + 24.5, y, zz + 1.6), M["pcb_black"], coll=coll),
             box(name + "_usb", 7.5, 9, 3.2, (x - 26, y, zz + 1.6), M["shield"], bevel=1.2, coll=coll),
             box(name + "_btn1", 3, 4, 1.5, (x - 19, y + 9, zz + 1.6), M["chip"], coll=coll),
             box(name + "_btn2", 3, 4, 1.5, (x - 19, y - 9, zz + 1.6), M["chip"], coll=coll),
             box(name + "_ch340", 5, 5, 1, (x - 11, y, zz + 1.6), M["chip"], coll=coll)]
    if on_headers:
        parts += headers(name + "_L", x - 22.86, y + 12.7, 19, z, coll) + headers(name + "_R", x - 22.86, y - 12.7, 19, z, coll)
    for p in parts: parent(p, g)
    return g

# 38-pin header index (0 = USB end) for the GPIOs used; L row = +Y side, R row = -Y side
PIN_L = {"5V": 0, "G13": 4, "GND": 5, "G14": 7, "G27": 8, "G26": 9, "G25": 10, "3V3": 18}
PIN_R = {"G2": 4, "G16": 7, "G17": 8, "G5": 9, "G18": 10, "G19": 11, "G21": 13, "G22": 16, "G23": 17}

def board(name, w, d, loc, pcb, chips, coll, pins=0):
    """Generic module: PCB + chips [(w,d,h,dx,dy,material)] + optional pin header row."""
    x, y, z = loc
    g = group(name, coll); g.location = Vector(loc) * MM
    parts = [box(name + "_pcb", w, d, 1.6, (x, y, z), pcb_mat(name, pcb), coll=coll)]
    for i, (cw, cd, ch, dx, dy, m) in enumerate(chips):
        mm = brushed_metal("lorachip", label="mark_lorachip.png") if name.startswith("lora") and i == 0 else M[m]
        parts.append(box(f"{name}_c{i}", cw, cd, ch, (x + dx, y + dy, z + 1.6), mm, coll=coll))
    if pins:
        parts.append(box(name + "_pins", 2.54 * pins, 2.5, 2.5, (x, y - d / 2 + 2, z + 1.6), M["header"], coll=coll))
        parts.append(gold_pins(name, x - 2.54 * (pins - 1) / 2, y - d / 2 + 2, pins, z + 1.6, coll, h=8.0))
    for p in parts: parent(p, g)
    return g

def oled_module(name, loc, coll, screen_img):
    x, y, z = loc
    g = group(name, coll); g.location = Vector(loc) * MM
    scr = mat("screen_" + name, (0, 0, 0), rough=0.08, image=screen_img, strength=0.0)
    parts = [box(name + "_pcb", 27, 27.5, 1.2, (x, y, z), pcb_mat("oled", "pcb_blue"), coll=coll),
             box(name + "_glass", 26, 19, 1.4, (x, y + 1.5, z + 1.2), M["glass"], coll=coll),
             box(name + "_screen", 22, 11, 0.05, (x, y + 2.2, z + 2.62), scr, coll=coll),
             box(name + "_pins", 10.2, 2.5, 2.5, (x, y - 12, z + 1.2), M["header"], coll=coll)]
    for p in parts: parent(p, g)
    return g, scr

def antenna(name, loc, coll, axis="X", length=105):
    x, y, z = loc
    g = group(name, coll); g.location = Vector(loc) * MM
    parts = [cyl(name + "_sma", 3.2, 9, (x, y, z), M["brass"], axis=axis, coll=coll),
             cyl(name + "_hinge", 4.2, 10, (x + (9 if axis == "X" else 0), y + (9 if axis == "Y" else 0), z), M["rubber"], axis=axis, coll=coll)]
    rod = cyl(name + "_rod", 4.6, length, (x + (14 if axis == "X" else 0), y, z + 2), M["rubber"], coll=coll)   # stands up (vertical)
    parts.append(rod)
    for p in parts: parent(p, g)
    return g

# ------------------------------------------------------------------ enclosure generator
def enclosure(spec, coll):
    W, D, H, wall, r = spec["W"], spec["D"], spec["H"], spec["wall"], spec["r"]
    shell_m = pla("shell_" + spec["key"], hexc(spec["shell"]))
    lid_m = pla("lid_" + spec["key"], hexc(spec["lidc"]), rough=0.42)
    accent_m = pla("accent_" + spec["key"], hexc(spec["accent"]), rough=0.4)
    shell = rbox("case_" + spec["key"], W, D, H, r, (0, 0, 0), shell_m, coll)
    inner = rbox("inner", W - 2 * wall, D - 2 * wall, H, r - wall, (0, 0, wall), None, coll)
    cutters = [inner]
    for c in spec.get("wall_cuts", []):                     # ("X+"|"X-"|"Y+"|"Y-", along, z, w, h) rectangles / ("hole", ...)
        side, along, zc, cw, ch = c
        if side in ("X+", "X-"):
            x = (W / 2) * (1 if side == "X+" else -1)
            cutters.append(box("cutw", wall * 4, cw, ch, (x, along, zc - ch / 2), None, coll=coll))
        else:
            y = (D / 2) * (1 if side == "Y+" else -1)
            cutters.append(box("cutw", cw, wall * 4, ch, (along, y, zc - ch / 2), None, coll=coll))
    for c in spec.get("wall_holes", []):                    # round holes in walls: (side, along, z, radius)
        side, along, zc, rad = c
        if side in ("X+", "X-"):
            x = (W / 2) * (1 if side == "X+" else -1) - wall * 2
            cutters.append(cyl("cuth", rad, wall * 4, (x, along, zc), None, axis="X", coll=coll))
        else:
            y = (D / 2) * (1 if side == "Y+" else -1) - wall * 2
            cutters.append(cyl("cuth", rad, wall * 4, (along, y, zc), None, axis="Y", coll=coll))
    cut(shell, cutters)
    # corner bosses with screw holes (lid screws M2.5) + board standoffs
    adds = []
    bx, by = W / 2 - wall - 5.2, D / 2 - wall - 5.2          # inside the rounded corner, never through the skin
    for sx in (-1, 1):
        for sy in (-1, 1):
            adds.append(cyl("boss", 3.4, H - wall - 2.6, (sx * bx, sy * by, wall), None, coll=coll))
    for (sx, sy) in spec.get("standoffs", []):
        adds.append(cyl("so", 3.0, spec["so_h"], (sx, sy, wall), None, coll=coll))
    cut(shell, adds, union=True)
    holes = [cyl("bh", 1.25, H, (sx * bx, sy * by, wall + 2), None, coll=coll) for sx in (-1, 1) for sy in (-1, 1)]
    holes += [cyl("sh", 1.25, spec["so_h"], (sx, sy, wall + 1.5), None, coll=coll) for (sx, sy) in spec.get("standoffs", [])]
    cut(shell, holes)
    # vents
    if spec.get("vents"):
        v = [box("vent", 1.6, 14, 1.6 * 0 + wall * 3, (-W / 2 + 14 + i * 4, 0, -wall), None, coll=coll) for i in range(spec["vents"])]
        for o in v: o.location.z = -0.5 * MM
        cut(shell, v)

    # lid with inner lip
    lt = spec["lid_t"]
    lid = rbox("lid_" + spec["key"], W, D, lt, r, (0, 0, H), lid_m, coll)
    lip = rbox("lip", W - 2 * wall - 0.6, D - 2 * wall - 0.6, 2.0, r - wall, (0, 0, H - 2.0), None, coll)
    lipcut = rbox("lipcut", W - 2 * wall - 3.6, D - 2 * wall - 3.6, 2.2, r - wall - 1.5, (0, 0, H - 2.1), None, coll)
    cut(lip, [lipcut]); cut(lid, [lip], union=True)
    lc = []
    for (kind, x, y, a, b) in spec.get("lid_cuts", []):
        if kind == "rect": lc.append(box("lcut", a, b, lt * 4, (x, y, H - lt), None, coll=coll))
        if kind == "hole": lc.append(cyl("lhole", a, lt * 4, (x, y, H - lt), None, coll=coll))
        if kind == "grille":
            for i in range(7):
                ang = i / 7 * math.tau
                lc.append(cyl("g", 0.8, lt * 4, (x + (a * math.cos(ang) if i else 0), y + (a * math.sin(ang) if i else 0), H - lt), None, coll=coll))
    lc += [cyl("lsh", 1.4, lt * 4, (sx * bx, sy * by, H - lt), None, coll=coll) for sx in (-1, 1) for sy in (-1, 1)]
    if spec.get("logo"):
        lx, ly, ls = spec["logo"]
        lc.append(text_mesh("RUBBLESEEK", ls, (lx, ly, H + lt - 0.6), depth=2.0, coll=coll))
    cut(lid, lc)
    # accent ring (a thin coloured band under the lid edge: makes it look like a product)
    band = rbox("band_" + spec["key"], W + 0.4, D + 0.4, 1.2, r + 0.2, (0, 0, H - 1.2), accent_m, coll)
    bandcut = rbox("bandcut", W - 0.8, D - 0.8, 1.6, r - 0.4, (0, 0, H - 1.4), None, coll)
    cut(band, [bandcut])
    # stainless M2.5 socket-head screws in the lid corners
    screws = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            sc_ = cyl(f"screw_{sx}_{sy}", 2.2, 1.6, (sx * bx, sy * by, H + lt - 0.2), M["steel"], seg=32, coll=coll)
            hexr = cyl("hexcut", 1.05, 3, (sx * bx, sy * by, H + lt + 0.4), None, seg=6, coll=coll)
            cut(sc_, [hexr]); screws.append(sc_)
    spec["_screws"] = screws
    return shell, lid, band

# ------------------------------------------------------------------ devices
def wires_for(spec, coll):
    return [wire(f"w{i}_{n}", pts, col, coll=coll) for i, (n, col, pts) in enumerate(spec.get("wires", []))]

DEVICES = {
    "handheld": dict(key="handheld", title="Rescue handheld seeker (S5)", W=126, D=80, H=46, wall=2.4, r=7, lid_t=2.6,
                     shell="ffb020", lidc="22272c", accent="0a0d0e", vents=0,
                     standoffs=[(-47, -29), (47, -29), (-47, 29), (47, 29)], so_h=13,
                     wall_cuts=[("X-", -8, 28.7, 13, 8), ("X-", 20, 9, 11, 5.5)], wall_holes=[("X+", 24, 30, 3.4)],
                     lid_cuts=[("rect", -26, 12, 25, 14), ("hole", 34, 12, 6.4, 0), ("grille", 34, -18, 4.2, 0), ("hole", -48, -20, 2.6, 0)],
                     logo=(-12, -22, 7.5), screen="oled_handheld.png"),
    "corner": dict(key="corner", title="Exam corner seeker (S1–S4)", W=72, D=44, H=26, wall=2.0, r=5, lid_t=2.2,
                   shell="f4f5fb", lidc="ffffff", accent="4b3fe0", vents=6, standoffs=[], so_h=0,
                   wall_cuts=[("X-", -2, 5.6, 13, 7)], wall_holes=[],
                   lid_cuts=[("rect", 12, 2, 25, 14), ("hole", -24, 10, 2.6, 0)], logo=(-12, -12, 4.2), screen="oled_corner.png"),
    "cp": dict(key="cp", title="Command post", W=104, D=68, H=34, wall=2.2, r=6, lid_t=2.4,
               shell="22272c", lidc="2c3238", accent="ffb020", vents=8,
               standoffs=[(-40, -24), (40, -24), (-40, 24), (40, 24)], so_h=5,
               wall_cuts=[("X-", -6, 20.7, 13, 8)], wall_holes=[("X+", 14, 22, 3.4)],
               lid_cuts=[("rect", -18, 6, 25, 14), ("hole", 34, 14, 2.6, 0)], logo=(10, -18, 5.5), screen="oled_cp.png"),
    "tag": dict(key="tag", title="Calibration tag (ESP32-CAM)", W=52, D=38, H=30, wall=2.0, r=6, lid_t=2.2,
                shell="4b3fe0", lidc="5d52ef", accent="ffffff", vents=0, standoffs=[], so_h=0,
                wall_cuts=[("X-", 0, 8, 11, 6)], wall_holes=[("Y+", 18, 24, 2.2), ("Y+", 12, 24, 2.2)],
                lid_cuts=[("hole", 8, 4, 4.2, 0)], logo=(0, -11, 3.6), screen=None),
}

def build(key, frames=True, quick=False):
    spec = DEVICES[key]
    sc = reset(); mats()
    coll = bpy.context.scene.collection
    W, D, H = spec["W"], spec["D"], spec["H"]
    shell, lid, band = enclosure(spec, coll)
    lidgroup = [lid, band] + spec.get("_screws", [])
    comps = []        # (object/group, explode dz mm, order)
    screen_mat = None
    if key == "handheld":
        comps.append((box("powerbank", 96, 62, 11, (0, 0, 2.6), M["bank"], bevel=2.5, coll=coll), 0, 0))
        comps.append((box("protoboard", 102, 66, 1.6, (0, 0, 15.4), tex_mat("perf_handheld", os.path.join(TEX, "perf_handheld.png"), rough=0.6), coll=coll), 8, 1))
        comps.append((esp32("esp32", (-24, -8, 17.0), coll), 22, 2))
        comps.append((board("lora_sx1278", 33, 33, (34, 16, 17), "pcb_green", [(17, 16, 2.2, 0, 2, "shield"), (5, 5, 1, -11, -11, "gold")], coll, pins=8), 28, 3))
        comps.append((board("microsd", 42, 24, (32, -18, 17), "pcb_blue", [(15, 14, 2, -4, 0, "shield"), (6, 6, 1, 13, 4, "chip")], coll, pins=6), 26, 4))
        comps.append((board("mpu6050", 21, 16, (-42, 20, 17), "pcb_purple", [(4, 4, 1, 0, 1, "chip")], coll, pins=8), 30, 5))
        comps.append((antenna("antenna", (W / 2 + 2, 24, 30), coll), 0, 6))
        lidc = []
        lidc.append(board("gps_neo6m", 35, 25, (6, 20, H - 6.5), "pcb_blue", [(25, 25, 4, 0, 0, "patch")], coll, pins=0))
        g, screen_mat = oled_module("oled", (-26, 10, H - 6.8), coll, os.path.join(TEX, spec["screen"])); lidc.append(g)
        lidc.append(cyl("buzzer", 6, 9.5, (34, -18, H - 9.5 - 0.5), M["rubber"], coll=coll))
        sw = group("button", coll); sw.location = Vector((34, 12, H - 5)) * MM
        for p in (box("btn_body", 12, 12, 3.5, (34, 12, H - 6), M["chip"], coll=coll), cyl("btn_cap", 5.8, 5.2, (34, 12, H - 2.6), M["red"], coll=coll)): parent(p, sw)
        lidc.append(sw)
        led = cyl("led", 2.5, 6, (-48, -20, H - 4), M["led_off"], coll=coll); lidc.append(led)
        lidgroup += lidc
        # wires (ESP32 header pins -> modules), coloured by bus like docs/images/wiring_seeker.png
        ex, ey = -24, -8; R_ = ey - 12.7; L_ = ey + 12.7; zt = 26
        p = lambda pin, row: (ex - 22.86 + 2.54 * (PIN_L if row == L_ else PIN_R)[pin], row, zt)
        spec["wires"] = [
            ("SCK", "1f6fd1", [p("G18", R_), (5, -2, 34), (30, 4, 23)]), ("MISO", "2a9d3a", [p("G19", R_), (8, -1, 35), (33, 4, 23)]),
            ("MOSI", "6d4bd8", [p("G23", R_), (12, 0, 36), (36, 4, 23)]), ("NSS", "c9245a", [p("G5", R_), (14, 4, 33), (39, 4, 23)]),
            ("LORA_RST", "7f8a8f", [p("G14", L_), (6, 8, 37), (27, 4, 23)]), ("LORA_DIO0", "12a37a", [p("G26", L_), (14, 9, 38), (42, 4, 23)]),
            ("SD_CS", "b23ccf", [p("G13", L_), (10, -12, 33), (24, -25, 23)]), ("SDA", "0f97b8", [p("G21", R_), (-24, 6, 34), (-44, 15, 23)]),
            ("SCL", "f08a00", [p("G22", R_), (-28, 8, 35), (-40, 15, 23)]), ("GPS_RX", "8e44ad", [p("G17", R_), (0, 10, 38), (0, 14, H - 8)]),
            ("GPS_TX", "5b8f0d", [p("G16", R_), (3, 11, 39), (3, 14, H - 8)]), ("OLED_SDA", "0f97b8", [p("G21", R_), (-20, 4, 40), (-27, 0, H - 7)]),
            ("OLED_SCL", "f08a00", [p("G22", R_), (-22, 5, 41), (-24, 0, H - 7)]), ("BUZZER", "e2580b", [p("G25", L_), (20, -10, 38), (34, -18, H - 10)]),
            ("BUTTON", "45494d", [p("G27", L_), (24, 6, 40), (34, 12, H - 6)]), ("LED", "ff3b30", [p("G2", R_), (-36, -22, 36), (-48, -20, H - 5)]),
            ("3V3", "ef7d00", [p("3V3", L_), (-30, -22, 30), (-44, 12, 23)]),
            ("5V", "d32f2f", [p("5V", L_), (-38, -2, 22), (-46, 20, 23)]), ("GND", "111111", [p("GND", L_), (-38, 4, 22), (-40, 26, 23)]),
            ("ANT", "7a5c1c", [(34, 30, 21), (48, 30, 26), (W / 2 - 1, 24, 30)]),
        ]
    elif key == "corner":
        comps.append((esp32("esp32", (-4, -2, 2.0), coll, on_headers=False), 14, 1))
        g, screen_mat = oled_module("oled", (12, 2, H - 6.6), coll, os.path.join(TEX, spec["screen"]))
        led = cyl("led", 2.5, 5, (-24, 10, H - 4), M["led_off"], coll=coll)
        lidgroup += [g, led]
        spec["wires"] = [("OLED_SDA", "0f97b8", [(4, 8, 6), (8, 8, 14), (10, -10, H - 6)]), ("OLED_SCL", "f08a00", [(6, 8, 6), (10, 8, 15), (13, -10, H - 6)]),
                         ("3V3", "ef7d00", [(-14, 9, 6), (-2, 9, 16), (8, -10, H - 6)]), ("GND", "111111", [(-12, 9, 6), (0, 9, 15), (16, -10, H - 6)])]
    elif key == "cp":
        comps.append((box("protoboard", 88, 56, 1.6, (0, 0, 7.4), tex_mat("perf_cp", os.path.join(TEX, "perf_cp.png"), rough=0.6), coll=coll), 6, 1))
        comps.append((esp32("esp32", (-15, -6, 9.0), coll), 16, 2))
        comps.append((board("lora_sx1278", 33, 33, (30, 12, 9), "pcb_green", [(17, 16, 2.2, 0, 2, "shield")], coll, pins=8), 20, 3))
        comps.append((board("microsd", 42, 24, (24, -16, 9), "pcb_blue", [(15, 14, 2, -4, 0, "shield")], coll, pins=6), 18, 4))
        comps.append((antenna("antenna", (W / 2 + 2, 14, 22), coll), 0, 5))
        g, screen_mat = oled_module("oled", (-18, 6, H - 6.6), coll, os.path.join(TEX, spec["screen"]))
        led = cyl("led", 2.5, 5, (34, 14, H - 4), M["led_off"], coll=coll)
        lidgroup += [g, led]
        ex, ey = -15, -6; R_ = ey - 12.7; L_ = ey + 12.7; zt = 18
        p = lambda pin, row: (ex - 22.86 + 2.54 * (PIN_L if row == L_ else PIN_R)[pin], row, zt)
        spec["wires"] = [("SCK", "1f6fd1", [p("G18", R_), (10, 0, 24), (26, 6, 15)]), ("MISO", "2a9d3a", [p("G19", R_), (12, 1, 25), (29, 6, 15)]),
                         ("MOSI", "6d4bd8", [p("G23", R_), (15, 2, 26), (32, 6, 15)]), ("NSS", "c9245a", [p("G5", R_), (16, 6, 24), (35, 6, 15)]),
                         ("SD_CS", "b23ccf", [p("G13", L_), (6, -10, 24), (18, -22, 15)]), ("OLED_SDA", "0f97b8", [p("G21", R_), (-14, 4, 28), (-19, -6, H - 7)]),
                         ("OLED_SCL", "f08a00", [p("G22", R_), (-16, 5, 29), (-16, -6, H - 7)]), ("ANT", "7a5c1c", [(30, 26, 13), (44, 20, 18), (W / 2 - 1, 14, 22)])]
    elif key == "tag":
        mb = board("esp32cam_mb", 40, 27, (0, 0, 2.0), "pcb_black", [(8, 7, 3, -16, 0, "shield"), (5, 5, 1, 4, 0, "chip")], coll)
        cam = board("esp32cam", 40, 27, (0, 0, 13.0), "pcb_black", [(17, 16, 3, -6, 0, "shield"), (5, 3, 1, 14, 9, "chip")], coll)
        lens = cyl("cam_lens", 4, 5, (8, 4, 14.6), M["lens"], coll=coll); parent(lens, cam)
        comps += [(mb, 6, 1), (cam, 16, 2)]
        led = cyl("led", 2.0, 4, (8, 4, H - 3.5), M["led_off"], coll=coll); lidgroup.append(led)
        spec["wires"] = []
        # lanyard loop on the +Y wall
        loop = box("lanyard_loop", 10, 6, 6, (15, D / 2 + 2, 20), mat("shell_tag", hexc("4b3fe0")), coll=coll)
        hole = box("loophole", 4, 10, 3, (15, D / 2 + 2, 21.5), None, coll=coll); cut(loop, [hole]); cut(shell, [loop], union=True)

    ws = wires_for(spec, coll)

    # ------------------------------------------------ export printable parts (mm) + GLB
    os.makedirs(os.path.join(OUT, key), exist_ok=True)
    def export_stl(o, fname):
        bpy.ops.object.select_all(action="DESELECT"); o.select_set(True); bpy.context.view_layer.objects.active = o
        bpy.ops.wm.stl_export(filepath=os.path.join(OUT, key, fname), export_selected_objects=True, global_scale=1000.0, apply_modifiers=True)
    export_stl(shell, f"{key}_case.stl")
    # lid printed upside-down (flat top on the bed): rotate a copy
    export_stl(lid, f"{key}_lid.stl")

    # ------------------------------------------------ look: Poly Haven HDRI studio, concrete floor, key lights, camera
    world = bpy.data.worlds.new("w"); sc.world = world; world.use_nodes = True
    wn, wl = world.node_tree.nodes, world.node_tree.links
    bg = wn["Background"]
    hdr = os.path.join(WEB, "studio_small_09_2k.hdr")
    if os.path.exists(hdr):
        env = wn.new("ShaderNodeTexEnvironment"); env.image = bpy.data.images.load(hdr)
        mp = wn.new("ShaderNodeMapping"); tc = wn.new("ShaderNodeTexCoord")
        mp.inputs["Rotation"].default_value[2] = math.radians(140)
        wl.new(tc.outputs["Generated"], mp.inputs["Vector"]); wl.new(mp.outputs["Vector"], env.inputs["Vector"])
        wl.new(env.outputs["Color"], bg.inputs["Color"]); bg.inputs["Strength"].default_value = 0.9
    else:
        bg.inputs["Color"].default_value = (0.86, 0.87, 0.89, 1); bg.inputs["Strength"].default_value = 0.35
    fm = bpy.data.materials.new("concrete"); fm.use_nodes = True
    nt, n, l, fb = _nodes(fm)
    tc = n.new("ShaderNodeTexCoord"); mp = n.new("ShaderNodeMapping"); mp.inputs["Scale"].default_value = (3.0, 3.0, 3.0)
    l.new(tc.outputs["Generated"], mp.inputs["Vector"])
    def ftex(fname, noncolor=False):
        t = n.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(os.path.join(WEB, fname))
        if noncolor: t.image.colorspace_settings.name = "Non-Color"
        l.new(mp.outputs["Vector"], t.inputs["Vector"]); return t
    if os.path.exists(os.path.join(WEB, "concrete_diff.jpg")):
        dt = ftex("concrete_diff.jpg"); hsv = n.new("ShaderNodeHueSaturation"); hsv.inputs["Value"].default_value = 1.15; hsv.inputs["Saturation"].default_value = 0.6
        l.new(dt.outputs["Color"], hsv.inputs["Color"]); l.new(hsv.outputs["Color"], fb.inputs["Base Color"])
        rt = ftex("concrete_rough.jpg", True); l.new(rt.outputs["Color"], fb.inputs["Roughness"])
        nm = ftex("concrete_nor_gl.jpg", True); nmap = n.new("ShaderNodeNormalMap"); nmap.inputs["Strength"].default_value = 0.8
        l.new(nm.outputs["Color"], nmap.inputs["Color"]); l.new(nmap.outputs["Normal"], fb.inputs["Normal"])
    floor = box("floor", 1400, 1400, 1, (0, 0, -1.01), fm, coll=coll)
    for nm_, loc, en, sz in (("key", (-0.35, -0.45, 0.55), 14, 0.45), ("rim", (0.15, 0.6, 0.45), 16, 0.3), ("kick", (0.55, -0.15, 0.12), 4, 0.25)):
        lt_ = bpy.data.lights.new(nm_, "AREA"); lt_.energy = en; lt_.size = sz
        lo = bpy.data.objects.new(nm_, lt_); lo.location = loc; link(lo, coll)
        lo.rotation_euler = (Vector((0, 0, 0.02)) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    size = max(W, D) * MM
    rig = group("cam_rig", coll); rig.location = (0, 0, H * MM * 0.5)
    cam_d = bpy.data.cameras.new("cam"); cam_d.lens = 55; cam_d.clip_start = 0.005; cam_d.clip_end = 20
    focus = group("focus", coll); focus.location = (0, 0, H * MM * 0.6)
    cam_d.dof.use_dof = True; cam_d.dof.focus_object = focus; cam_d.dof.aperture_fstop = 5.6
    cam = bpy.data.objects.new("camera", cam_d); link(cam, coll)
    cam.location = (size * 1.75, -size * 2.35, size * 1.75 + H * MM)
    cam.rotation_euler = (Vector((0, 0, H * MM * 0.9)) - cam.location).to_track_quat("-Z", "Y").to_euler()
    parent(cam, rig); sc.camera = cam
    sc.render.engine = "BLENDER_EEVEE"
    ee = sc.eevee
    for attr, val in (("taa_render_samples", 16 if quick else 64), ("use_raytracing", True), ("use_shadows", True),
                      ("shadow_ray_count", 3), ("shadow_step_count", 12), ("use_fast_gi", True), ("fast_gi_method", "GLOBAL_ILLUMINATION"),
                      ("use_gtao", True), ("gtao_distance", 0.02)):
        try: setattr(ee, attr, val)
        except Exception: pass
    try:
        ee.ray_tracing_options.resolution_scale = "1"; ee.ray_tracing_options.screen_trace_quality = 0.75
    except Exception: pass
    sc.render.use_motion_blur = not quick
    sc.render.film_transparent = False
    sc.view_settings.view_transform = "AgX"
    for look in ("AgX - Medium High Contrast", "Medium High Contrast"):
        try: sc.view_settings.look = look; break
        except Exception: pass

    # ------------------------------------------------ animation
    def key_vis(o, frame_on):
        for ob in [o] + list(o.children_recursive):          # groups: hide every part, not just the empty
            for f, v in ((1, True), (frame_on, False)):
                ob.hide_render = v; ob.keyframe_insert("hide_render", frame=f)
    def key_loc(o, frame, loc):
        o.location = loc; o.keyframe_insert("location", frame=frame)
    lid_lift = (H * 0.8 + 22) * MM
    movers = []
    # lid (with everything mounted in it) hovers above the open case until it closes
    for o in lidgroup:
        base = o.location.copy()
        key_loc(o, 1, base + Vector((0, 0, lid_lift))); key_loc(o, PH["explode"][0], base + Vector((0, 0, lid_lift)))
        key_loc(o, PH["explode"][1], base + Vector((0, 0, lid_lift * 1.7)))
        key_loc(o, PH["collapse"][1], base)
        if o not in [lid, band] + spec.get("_screws", []):
            key_vis(o, PH["mount"][0] + 70)
    # components fly in one by one, explode, come back
    comps.sort(key=lambda c: c[2])
    n = max(1, len(comps))
    step = (PH["mount"][1] - PH["mount"][0] - 40) / n
    for i, (o, dz, _) in enumerate(comps):
        base = o.location.copy()
        t0 = int(PH["mount"][0] + i * step); t1 = int(t0 + step)
        key_vis(o, t0)
        key_loc(o, 1, base + Vector((0, 0, 0.09 + 0.01 * i))); key_loc(o, t0, base + Vector((0, 0, 0.09 + 0.01 * i)))
        key_loc(o, t1, base); key_loc(o, PH["explode"][0], base)
        key_loc(o, PH["explode"][1], base + Vector((0, 0, dz * 2.2 * MM)))
        key_loc(o, PH["collapse"][1] - 6, base)
    # wires draw themselves after the boards, then hide during the exploded view
    for i, w in enumerate(ws):
        t0 = PH["mount"][1] - 44 + int(i * 26 / max(1, len(ws)))
        w.data.bevel_factor_end = 0.0; w.data.keyframe_insert("bevel_factor_end", frame=t0)
        w.data.bevel_factor_end = 1.0; w.data.keyframe_insert("bevel_factor_end", frame=t0 + 12)
        w.hide_render = False; w.keyframe_insert("hide_render", frame=PH["explode"][0] - 1)
        w.hide_render = True; w.keyframe_insert("hide_render", frame=PH["explode"][0])
        w.hide_render = False; w.keyframe_insert("hide_render", frame=PH["collapse"][1] - 4)
    # powered on: screen + LED glow
    if screen_mat:
        s = screen_mat.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"]
        s.default_value = 0.0; s.keyframe_insert("default_value", frame=PH["power"][0])
        s.default_value = 14.0; s.keyframe_insert("default_value", frame=PH["power"][0] + 10)
    le = M["led_off"].node_tree.nodes["Principled BSDF"].inputs["Emission Strength"]
    for f, v in ((PH["power"][0] + 4, 0), (PH["power"][0] + 8, 25), (PH["power"][0] + 16, 2), (PH["power"][0] + 24, 25), (F_END, 25)):
        le.default_value = v; le.keyframe_insert("default_value", frame=f)
    # camera: slow quarter turn, ends on the hero 3/4 view
    rig.rotation_euler.z = math.radians(-70); rig.keyframe_insert("rotation_euler", frame=1)
    rig.rotation_euler.z = math.radians(8); rig.keyframe_insert("rotation_euler", frame=F_END)
    for ob in bpy.data.objects:
        if ob.animation_data and ob.animation_data.action:
            try:
                for fc in ob.animation_data.action.fcurves:
                    for kp in fc.keyframe_points: kp.interpolation = "BEZIER"
            except Exception:
                pass

    # ------------------------------------------------ outputs
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, key, f"{key}.blend"))
    try:
        sc.frame_set(PH["collapse"][1] + 5)
        bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, key, f"{key}.glb"), export_format="GLB", export_animations=False)
    except Exception as e:
        print("GLB export failed:", e)
    sc.render.image_settings.file_format = "PNG"
    stills = {"1_carcass": 40, "2_mounted": 174, "3_exploded": 212, "4_final": 286}
    sc.render.resolution_x, sc.render.resolution_y = (1280, 720) if quick else (2560, 1440)
    try: sc.eevee.taa_render_samples = 16 if quick else 128
    except Exception: pass
    for nm, f in stills.items():
        sc.frame_set(f); sc.render.filepath = os.path.join(OUT, key, f"{key}_{nm}.png")
        bpy.ops.render.render(write_still=True)
    if frames:
        sc.render.resolution_x, sc.render.resolution_y = (640, 360) if quick else (1920, 1080)
        try: sc.eevee.taa_render_samples = 8 if quick else 48
        except Exception: pass
        sc.render.filepath = os.path.join(OUT, key, "frames", "f_")
        bpy.ops.render.render(animation=True)
    print("DONE", key)

if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    keys = [a for a in argv if a in DEVICES] or list(DEVICES)
    for k in keys:
        build(k, frames="--frames" in argv, quick="--quick" in argv)
