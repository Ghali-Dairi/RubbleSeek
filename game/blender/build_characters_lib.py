"""Mesh builder + skeleton for the RubbleSeek characters (Blender 5.x, headless).
Bodies are lofted from rings with weights given as functions of the rest position, so skinning never depends on
bone-heat. Units: metres at scale 1 (a 1.75 m person); every character multiplies by its own scale `s`."""
import bpy, bmesh, math
from mathutils import Vector as V, Matrix

X, Y, Z = V((1, 0, 0)), V((0, 1, 0)), V((0, 0, 1))
def sst(a, b, x):
    t = min(1.0, max(0.0, (x - a) / (b - a))); return t * t * (3 - 2 * t)
def hexc(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return tuple(((x + 0.055) / 1.055) ** 2.4 if x > 0.04045 else x / 12.92 for x in c)

# ------------------------------------------------------------------ skeleton (DESIGN.md §4), left side; right is mirrored
JOINTS = [  # name, parent, head, tail
    ("Root", None, (0, 0, 0), (0, 0, 0.10)),
    ("Hips", "Root", (0, 0, 0.93), (0, 0, 1.03)), ("Spine", "Hips", (0, 0, 1.03), (0, 0, 1.20)),
    ("Chest", "Spine", (0, 0, 1.20), (0, 0, 1.43)), ("Neck", "Chest", (0, 0, 1.43), (0, 0, 1.51)),
    ("Head", "Neck", (0, 0, 1.51), (0, 0, 1.72)), ("Prop_Head", "Head", (0, -0.125, 1.705), (0, -0.175, 1.705)),
    ("LeftShoulder", "Chest", (0.025, 0, 1.38), (0.15, 0, 1.38)), ("LeftUpperArm", "LeftShoulder", (0.15, 0, 1.38), (0.42, 0, 1.38)),
    ("LeftLowerArm", "LeftUpperArm", (0.42, 0, 1.38), (0.66, 0, 1.38)), ("LeftHand", "LeftLowerArm", (0.66, 0, 1.38), (0.75, 0, 1.38)),
    ("Prop_L", "LeftHand", (0.73, 0, 1.365), (0.73, 0, 1.315)),
    ("LeftUpperLeg", "Hips", (0.09, 0, 0.93), (0.09, 0, 0.50)), ("LeftLowerLeg", "LeftUpperLeg", (0.09, 0, 0.50), (0.09, 0, 0.085)),
    ("LeftFoot", "LeftLowerLeg", (0.09, 0, 0.085), (0.09, -0.13, 0.02)), ("LeftToes", "LeftFoot", (0.09, -0.13, 0.02), (0.09, -0.21, 0.02)),
]
ANKLE_H, BALL_Y, HEEL_Y = 0.085, -0.13, 0.066
def all_joints():
    out = []
    for n, p, h, t in JOINTS:
        out.append((n, p, V(h), V(t)))
        if n.startswith("Left") or n == "Prop_L":
            m = lambda v: V((-v[0], v[1], v[2]))
            rn = lambda s: s.replace("Left", "Right").replace("Prop_L", "Prop_R")
            out.append((rn(n), rn(p), m(h), m(t)))
    return out
BONES = [j[0] for j in all_joints()]

def make_armature(name, s):
    ad = bpy.data.armatures.new(name + "_rig"); arm = bpy.data.objects.new(name, ad)
    bpy.context.scene.collection.objects.link(arm); bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    for n, p, h, t in all_joints():
        e = ad.edit_bones.new(n); e.head = h * s; e.tail = t * s; e.roll = 0
        if p: e.parent = ad.edit_bones[p]
        if n.startswith("Prop_") or n == "Root": e.use_deform = False
        if n in ("Prop_L", "Prop_R"): e.align_roll(V((1 if n == "Prop_L" else -1, 0, 0)))   # see props manifest: prop +Z = bone +Y
        if n == "Prop_Head": e.align_roll(Z)
    bpy.ops.object.mode_set(mode="OBJECT")
    for pb in arm.pose.bones: pb.rotation_mode = "QUATERNION"
    ad.display_type = "STICK"
    return arm

# ------------------------------------------------------------------ mesh builder
class Builder:
    def __init__(self, s):
        self.bm = bmesh.new(); self.s = s; self.mx = 1
        self.dl = self.bm.verts.layers.deform.verify(); self.groups = list(BONES); self.cols = []
    def name(self, n):                       # "L:Hand" -> LeftHand / RightHand depending on the mirror side
        return n if ":" not in n else ("Left" if self.mx > 0 else "Right") + n[2:]
    def vert(self, p, w):
        p = V(p); v = self.bm.verts.new(V((p.x * self.mx, p.y, p.z)) * self.s)
        if callable(w): w = w(p)
        if isinstance(w, str): w = {w: 1.0}
        w = {k: x for k, x in w.items() if x > 1e-3}; tot = sum(w.values())
        for k, x in w.items(): v[self.dl][self.groups.index(self.name(k))] = x / tot
        return v
    def face(self, vs, col):
        if col is None: return None                      # a colour function may return None to leave a hole (scarf face opening)
        if col not in self.cols: self.cols.append(col)
        try: f = self.bm.faces.new(vs)
        except ValueError: return None
        f.material_index = self.cols.index(col); f.smooth = True; return f
    def ring(self, c, rx, ry, n, w, u=X, v=Y, e=1.0, zmin=None):
        out = []
        for k in range(n):
            a = 2 * math.pi * k / n; ca, sa = math.cos(a), math.sin(a)
            if e != 1.0: ca = math.copysign(abs(ca) ** e, ca); sa = math.copysign(abs(sa) ** e, sa)
            p = V(c) + u * (rx * ca) + v * (ry * sa)
            if zmin is not None and p.z < zmin: p.z = zmin
            out.append(self.vert(p, w))
        return out
    def loft(self, rings, col, cap0=None, cap1=None, w0=None, w1=None):
        """rings: lists of verts; col: colour or f(seg, k); cap0/cap1: apex points (unscaled) closing the ends."""
        faces = []
        n = len(rings[0])
        if cap0 is not None: a = self.vert(cap0, w0); faces += [self.face([a, rings[0][(k + 1) % n], rings[0][k]], col(0, k) if callable(col) else col) for k in range(n)]
        for i in range(len(rings) - 1):
            a, b = rings[i], rings[i + 1]
            faces += [self.face([a[k], a[(k + 1) % n], b[(k + 1) % n], b[k]], col(i, k) if callable(col) else col) for k in range(n)]
        if cap1 is not None:
            a = self.vert(cap1, w1); i = len(rings) - 2
            faces += [self.face([rings[-1][k], rings[-1][(k + 1) % n], a], col(i, k) if callable(col) else col) for k in range(n)]
        faces = [f for f in faces if f]
        cen = sum((v.co for r in rings for v in r), V()) / (len(rings) * n)      # orient outward
        self.bm.normal_update()
        if sum((f.calc_center_median() - cen).dot(f.normal) for f in faces) < 0:
            for f in faces: f.normal_flip()
        return faces
    def tube(self, prof, n, w, col, u=X, v=Y, axis=Z, e=1.0, cap0=True, cap1=True, zmin=None):
        """prof: [(t, cu, cv, ru, rv)] along `axis` (centre offset cu,cv in the u,v plane); col: colour or f(t_mid, angle_deg)."""
        rings = [self.ring(axis * t + u * cu + v * cv, ru, rv, n, w, u, v, e, zmin) for t, cu, cv, ru, rv in prof]
        cf = (lambda i, k: col((prof[i][0] + prof[i + 1][0]) / 2, (k + 0.5) * 360 / n)) if callable(col) else col
        p0, p1 = prof[0], prof[-1]
        c0 = axis * (p0[0] - (prof[1][0] - p0[0]) * 0.25) + u * p0[1] + v * p0[2]
        c1 = axis * (p1[0] + (p1[0] - prof[-2][0]) * 0.25) + u * p1[1] + v * p1[2]
        return self.loft(rings, cf, c0 if cap0 else None, c1 if cap1 else None, w, w)
    def dome(self, c, r, n, m, phimax, w, col, rim=None, flare=None):
        """Open cap of an ellipsoid from the +Z pole down to phimax(angle_deg) degrees; rim<1 closes the edge inwards."""
        c = V(c); pm = phimax if callable(phimax) else (lambda a: phimax)
        def pt(a, ph, k=1.0): return c + V((r[0] * math.sin(ph) * math.cos(a) * k, r[1] * math.sin(ph) * math.sin(a) * k, r[2] * math.cos(ph) * (k if k < 1 else 1)))
        rings = []
        for j in range(1, m + 1):
            rings.append([self.vert(pt(2 * math.pi * k / n, math.radians(pm(360 * k / n)) * j / m), w) for k in range(n)])
        if flare: rings.append([self.vert(pt(2 * math.pi * k / n, math.radians(pm(360 * k / n)), flare(360 * k / n)), w) for k in range(n)])
        if rim: rings.append([self.vert(pt(2 * math.pi * k / n, math.radians(pm(360 * k / n)), rim), w) for k in range(n)])
        return self.loft(rings, col, cap0=c + V((0, 0, r[2])), w0=w)
    def box(self, c, size, w, col, rot=None, taper=1.0):
        c = V(c); vs = []
        for dz in (-1, 1):
            k = taper if dz > 0 else 1.0
            for dx, dy in ((-1, -1), (1, -1), (1, 1), (-1, 1)):
                p = V((dx * size[0] / 2 * k, dy * size[1] / 2 * k, dz * size[2] / 2))
                vs.append(self.vert(c + (rot @ p if rot else p), w))
        fs = [self.face([vs[i] for i in q], col) for q in ((3, 2, 1, 0), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7))]
        self.bm.normal_update()
        cen = sum((v.co for v in vs), V()) / 8
        for f in fs:
            if f and (f.calc_center_median() - cen).dot(f.normal) < 0: f.normal_flip()
    def patch(self, pts, w, col, facing=-Y):
        """Flat polygon (decal) from unscaled points; wound to face `facing`."""
        f = self.face([self.vert(p, w) for p in pts], col)
        if f:
            f.normal_update()
            if f.normal.dot(V((facing.x * self.mx, facing.y, facing.z))) < 0: f.normal_flip()
    def finish(self, name, arm):
        me = bpy.data.meshes.new(name + "_mesh"); self.bm.to_mesh(me); self.bm.free()
        ob = bpy.data.objects.new(name + "_body", me); bpy.context.scene.collection.objects.link(ob)
        for g in self.groups: ob.vertex_groups.new(name=g)
        for g in [g for g in ob.vertex_groups if g.name.startswith("Prop_") or g.name == "Root"]: ob.vertex_groups.remove(g)
        ob.parent = arm; md = ob.modifiers.new("Armature", "ARMATURE"); md.object = arm
        return ob

def catmull(prof, sub=2):
    """Smooth a profile [(t, ...)] by Catmull-Rom subdivision (keeps the original rings)."""
    if sub <= 1: return list(prof)
    out = []; P = [prof[0]] + list(prof) + [prof[-1]]
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for j in range(sub):
            t = j / sub
            out.append(tuple(0.5 * ((2 * b) + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (-a + 3 * b - 3 * c + d) * t ** 3) for a, b, c, d in zip(p0, p1, p2, p3)))
    out.append(prof[-1]); return out

def cuts(prof, ts, tol=0.012):
    """Insert rings at the given t values (colour-band borders) by linear interpolation."""
    prof = list(prof)
    for t in ts:
        if any(abs(p[0] - t) < tol for p in prof) or not (prof[0][0] < t < prof[-1][0]): continue
        i = max(k for k in range(len(prof)) if prof[k][0] < t); a, b = prof[i], prof[i + 1]; f = (t - a[0]) / (b[0] - a[0])
        prof.insert(i + 1, tuple(x + (y - x) * f for x, y in zip(a, b)))
    return prof

def surf_y(prof, x, z, front=True):
    """Front (or back) surface y of a Z-tube profile [(z, cx, cy, rx, ry)] at (x, z)."""
    prof = sorted(prof); z = min(max(z, prof[0][0]), prof[-1][0])
    i = max(k for k in range(len(prof) - 1) if prof[k][0] <= z); a, b = prof[i], prof[i + 1]
    f = (z - a[0]) / max(1e-6, b[0] - a[0]); cy = a[2] + (b[2] - a[2]) * f; rx = a[3] + (b[3] - a[3]) * f; ry = a[4] + (b[4] - a[4]) * f
    k = math.sqrt(max(0.0, 1 - min(1.0, (x / rx) ** 2)))
    return cy - ry * k if front else cy + ry * k
