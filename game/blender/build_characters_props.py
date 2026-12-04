"""Hand props: seeker (simplified from cad/out/handheld/handheld.glb: same sizes, positions and colours), phone, marker flag.
Prop frame (Blender): +Z = face/screen normal, -Y = top of the screen (away from the holder), origin = grip point.
Attach with identity transform to the bone Prop_R / Prop_L."""
import bpy, bmesh, math
from mathutils import Vector as V
from build_characters_lib import hexc

def flat(name, hx, rough=0.6, metal=0.0, emit=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name); m.use_nodes = True
    b = m.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = (*hexc(hx), 1)
    b.inputs["Roughness"].default_value = rough; b.inputs["Metallic"].default_value = metal
    if emit: b.inputs["Emission Color"].default_value = (*hexc(emit), 1); b.inputs["Emission Strength"].default_value = 1.0
    return m

class PB:
    def __init__(self): self.bm = bmesh.new(); self.uv = self.bm.loops.layers.uv.verify(); self.mats = []
    def mi(self, m):
        if m not in self.mats: self.mats.append(m)
        return self.mats.index(m)
    def poly(self, pts, m, uvs=None, smooth=False):
        f = self.bm.faces.new([self.bm.verts.new(p) for p in pts]); f.material_index = self.mi(m); f.smooth = smooth; f.tag = True
        if uvs:
            for l, uv in zip(f.loops, uvs): l[self.uv].uv = uv
        return f
    def prism(self, outline, z0, z1, m, cap0=True, cap1=True, smooth=True, inset=1.0):
        """Extrude an XY outline (ccw) from z0 to z1."""
        n = len(outline); lo = [self.bm.verts.new((x, y, z0)) for x, y in outline]; hi = [self.bm.verts.new((x * inset, y * inset, z1)) for x, y in outline]
        for k in range(n):
            f = self.bm.faces.new([lo[k], lo[(k + 1) % n], hi[(k + 1) % n], hi[k]]); f.material_index = self.mi(m); f.smooth = smooth
        if cap1: self.bm.faces.new(hi).material_index = self.mi(m)
        if cap0: self.bm.faces.new(lo[::-1]).material_index = self.mi(m)
    def cyl(self, c, r, h, n, m, axis="z", r1=None):
        import mathutils
        ring = lambda rr, t: [V(c) + self._ax(axis, rr * math.cos(2 * math.pi * k / n), rr * math.sin(2 * math.pi * k / n), t) for k in range(n)]
        a = [self.bm.verts.new(p) for p in ring(r, 0)]; b = [self.bm.verts.new(p) for p in ring(r if r1 is None else r1, h)]
        for k in range(n):
            f = self.bm.faces.new([a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]]); f.material_index = self.mi(m); f.smooth = True
        self.bm.faces.new(b).material_index = self.mi(m); self.bm.faces.new(a[::-1]).material_index = self.mi(m)
    @staticmethod
    def _ax(axis, u, v, t): return V((u, v, t)) if axis == "z" else (V((t, u, v)) if axis == "x" else V((v, t, u)))
    def done(self, name):
        bmesh.ops.recalc_face_normals(self.bm, faces=[f for f in self.bm.faces if not f.tag])
        me = bpy.data.meshes.new(name); self.bm.to_mesh(me); self.bm.free()
        for m in self.mats: me.materials.append(m)
        me.set_sharp_from_angle(angle=math.radians(40))
        ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob

def rrect(w, d, r, seg=3):
    pts = []
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg); pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts

def build_seeker():
    mm = 0.001; p = PB()
    shell, lid, dark = flat("seeker_shell", "ffb020", 0.5), flat("seeker_lid", "22272c", 0.55), flat("seeker_dark", "0a0d0e", 0.4)
    red, steel, brass = flat("seeker_btn", "d0342c", 0.35), flat("seeker_steel", "a0a4a8", 0.3, 1.0), flat("seeker_brass", "b58a3a", 0.35, 1.0)
    scr = flat("oled_screen", "05070a", 0.15, emit="0d2a33")
    W, D, H, T = 126 * mm, 80 * mm, 46 * mm, 2.6 * mm
    p.prism(rrect(W, D, 7 * mm), 0, H, shell, cap1=False)
    p.prism(rrect(W + 0.4 * mm, D + 0.4 * mm, 7 * mm), H - 1.2 * mm, H, dark, cap0=False, cap1=False)       # accent band under the lid
    p.prism(rrect(W, D, 7 * mm), H, H + T, lid, cap0=False)
    z = H + T
    # CAD (x, y) -> prop (-x, -y): the holder reads the screen with the antenna on the right
    gx0, gx1, gy0, gy1 = 13.5 * mm, 38.5 * mm, -19 * mm, -5 * mm
    p.poly([(gx0, gy0, z + 0.1 * mm), (gx1, gy0, z + 0.1 * mm), (gx1, gy1, z + 0.1 * mm), (gx0, gy1, z + 0.1 * mm)], dark)
    x0, x1, y0, y1 = 15 * mm, 37 * mm, -17.7 * mm, -6.7 * mm                                    # 22 x 11 mm active area, 128 x 64 px
    p.poly([(x1, y1, z + 0.25 * mm), (x0, y1, z + 0.25 * mm), (x0, y0, z + 0.25 * mm), (x1, y0, z + 0.25 * mm)], scr, uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
    p.cyl((-34 * mm, -12 * mm, z), 5.8 * mm, 4.0 * mm, 12, red, r1=5.2 * mm)                      # MARK button
    p.cyl((-34 * mm, 18 * mm, z), 4.6 * mm, 0.25 * mm, 8, dark)                                   # buzzer grille
    p.cyl((48 * mm, 20 * mm, z), 2.0 * mm, 1.2 * mm, 6, flat("seeker_led", "ff5040", 0.3, emit="ff3020"))
    for sx in (-1, 1):
        for sy in (-1, 1): p.cyl((sx * 55.4 * mm, sy * 32.4 * mm, z), 2.2 * mm, 0.9 * mm, 6, steel)
    p.cyl((-63 * mm, -24 * mm, 30 * mm), 3.2 * mm, -8 * mm, 6, brass, axis="x")                   # SMA
    p.cyl((-75 * mm, -24 * mm, 26 * mm), 4.4 * mm, 8 * mm, 8, dark)                               # hinge
    p.cyl((-75 * mm, -24 * mm, 34 * mm), 4.6 * mm, 105 * mm, 8, dark, r1=4.0 * mm)                # antenna rod
    return p.done("seeker")

def build_phone():
    mm = 0.001; p = PB(); body, glass = flat("phone_body", "1c1f24", 0.45), flat("screen", "07090c", 0.12, emit="0b1622")
    p.prism(rrect(72 * mm, 150 * mm, 9 * mm, 3), 0, 8 * mm, body)
    z = 8.15 * mm; x, y = 33 * mm, 71 * mm
    p.poly([(x, y, z), (-x, y, z), (-x, -y, z), (x, -y, z)], glass, uvs=[(0, 0), (1, 0), (1, 1), (0, 1)])
    p.cyl((-20 * mm, 55 * mm, 0), 7 * mm, -1.5 * mm, 8, flat("phone_lens", "0a0a0c", 0.2))
    return p.done("phone")

def build_flag():
    p = PB(); pole, flag = flat("pole", "d9dcdf", 0.5), flat("flag", "ffffff", 0.7)
    p.cyl((0, 0, 0.04), 0.004, 0.56, 6, pole); p.cyl((0, 0, 0.0), 0.0005, 0.04, 6, pole, r1=0.004)
    pts = [(0.004, 0, 0.59), (0.004, 0, 0.46), (0.19, 0, 0.525)]
    p.poly(pts, flag, uvs=[(0, 1), (0, 0), (1, 0.5)]); p.poly([(x, 0.0006, z) for x, _, z in pts][::-1], flag, uvs=[(1, 0.5), (0, 0), (0, 1)])
    ob = p.done("marker_flag")
    return ob

PROPS = {"seeker": (build_seeker, "grip: centre of the case bottom (sits on the palm); +Z lid/screen normal; -Y top of the screen", "box 0.126x0.080x0.049 + antenna"),
         "phone": (build_phone, "centre of the back face; +Z screen normal; -Y top of the screen", "box 0.072x0.150x0.008"),
         "marker_flag": (build_flag, "tip of the pole on the ground; +Z up; flag points +X", "capsule r 0.02 h 0.60")}
