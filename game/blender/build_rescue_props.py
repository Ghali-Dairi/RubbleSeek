"""Rescue camp props and village dressing for the rescue kit (pickup, tent, generator light tower, work light, barrier,
cone, stretcher, crate, olive tree, power pole, broken door, scatter meshes).
  Blender -b --factory-startup -P build_rescue_props.py -- [name ...]
Props face -Y in Blender, which is +Z in the exported glTF."""
import bpy, bmesh, math, os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_rescue_common import *
import build_rescue_piles as P

pi = math.pi


def prop(name, objs, cat="prop", **kw):
    d = dict(res=512, rough=0.8, dust=0.22, ao=0.75, ao_dist=0.6, q=82, ground_fade=0.12, collider="box")
    d.update(kw)
    return finish(name, objs, cat, **d)


def profile(pts, x0, x1, mat, name="prof", taper=None):
    """Extrude a (y, z) outline along x. taper(z) -> half-width scale for the cabin."""
    bm = bmesh.new(); a, b = [], []
    for (y, z) in pts:
        s = taper(z) if taper else 1.0
        a.append(bm.verts.new((x0 * s, y, z))); b.append(bm.verts.new((x1 * s, y, z)))
    bm.faces.new(a); bm.faces.new(b[::-1]); n = len(pts)
    for i in range(n): bm.faces.new((a[i], b[i], b[(i + 1) % n], a[(i + 1) % n]))
    return new_obj(bm, name, (mat,))


def wheel(x, y, r=0.40, w=0.26, n=16):
    sg = 1 if x > 0 else -1
    bm = bm_cyl(r, w, n, at=(x - sg * w / 2, y, r), rot=(0, sg * pi / 2, 0), mat=0)
    bm_cyl(r * 0.58, 0.03, 10, bm=bm, at=(x + sg * (w / 2 - 0.02), y, r), rot=(0, sg * pi / 2, 0), mat=1)
    bm_cyl(r * 0.2, 0.05, 6, bm=bm, at=(x + sg * (w / 2 - 0.01), y, r), rot=(0, sg * pi / 2, 0), mat=2)
    return new_obj(bm, "wheel", ("rubber", "steel", "grey_d"))


def pickup(rnd):
    def arch(yc, r=0.48, zc=0.40, n=7): return [(yc + r * math.cos(pi * k / n), zc + r * math.sin(pi * k / n)) for k in range(n + 1)]
    low = [(-2.60, 0.50), (-2.63, 0.90), (-2.48, 1.03), (-1.25, 1.10), (0.92, 1.10), (0.92, 0.93), (2.60, 0.93), (2.63, 0.55), (2.3, 0.48)]
    low += arch(1.55) + [(0.7, 0.46), (-0.7, 0.46)] + arch(-1.60) + [(-2.3, 0.48)]
    o = [profile(low, -0.93, 0.93, "red", "body")]
    o.append(profile([(-1.25, 1.09), (-0.72, 1.73), (0.72, 1.75), (0.90, 1.09)], -0.90, 0.90, "glass", "cab", taper=lambda z: 1.0 - 0.13 * (z - 1.09) / 0.65))
    o.append(box(1.58, 1.5, 0.06, at=(0, 0.0, 1.765), mat="red"))
    pil = bmesh.new()
    for sg in (-1, 1):
        for (y0, y1) in ((-1.25, -0.72), (-0.05, -0.05), (0.90, 0.72)):
            bm_tube([(sg * 0.90, y0, 1.09), (sg * 0.785, y1, 1.75)], 0.045, 4, pil)
    o.append(new_obj(pil, "pillars", ("red",), normals=False))
    for sg in (-1, 1):
        o.append(box(0.07, 1.68, 0.26, at=(sg * 0.895, 1.76, 1.05), mat="red"))                       # bed sides
        o.append(box(0.012, 3.6, 0.15, at=(sg * 0.937, 0.65, 0.86), mat="white"))                    # livery band
        o.append(box(0.012, 3.6, 0.045, at=(sg * 0.938, 0.65, 0.74), mat="refl"))
        o.append(box(0.3, 0.06, 0.16, at=(sg * 0.70, -2.625, 0.88), mat="light"))                    # headlights
        o.append(box(0.1, 0.05, 0.22, at=(sg * 0.86, 2.63, 0.80), mat="taillight"))
        o.append(box(0.16, 0.08, 0.12, at=(sg * 1.02, -1.05, 1.18), mat="grey_d"))                   # mirrors
        o.append(box(0.012, 0.9, 0.02, at=(sg * 0.936, -0.6, 1.0), mat="grey_d"))                    # door handle line
    o.append(box(1.86, 0.06, 0.26, at=(0, 2.61, 1.05), mat="red"))                                   # tailgate
    o.append(box(1.1, 0.05, 0.26, at=(0, -2.64, 0.82), mat="grey_d"))                                # grille
    o.append(box(1.92, 0.22, 0.2, at=(0, -2.62, 0.52), mat="grey_d")); o.append(box(1.92, 0.2, 0.18, at=(0, 2.64, 0.52), mat="grey_d"))
    o.append(box(1.3, 4.7, 0.42, at=(0, 0, 0.56), mat="grey_d"))                                     # underbody
    o.append(box(1.05, 0.24, 0.1, at=(0, -0.3, 1.845), mat="white"))                                 # light bar
    for sg in (-1, 1): o.append(box(0.34, 0.25, 0.11, at=(sg * 0.42, -0.3, 1.85), mat="blue_l"))
    rb = bmesh.new()
    for sg in (-1, 1): bm_tube([(sg * 0.86, 1.0, 1.15), (sg * 0.84, 1.0, 1.82), (sg * 0.84, 1.45, 1.82), (sg * 0.86, 1.6, 1.15)], 0.03, 5, rb)
    bm_tube([(-0.84, 1.0, 1.82), (0.84, 1.0, 1.82)], 0.03, 5, rb); bm_tube([(0.6, -1.1, 1.15), (0.62, -1.15, 2.6)], 0.008, 3, rb)
    o.append(new_obj(rb, "rollbar", ("grey_d",), normals=False))
    o += [wheel(sg * 0.80, y) for sg in (-1, 1) for y in (-1.60, 1.55)]
    o.append(box(0.7, 0.45, 0.4, at=(0.3, 1.6, 1.13), mat="olive")); o.append(cyl(0.2, 0.4, 10, at=(-0.45, 2.1, 0.93), mat="blue"))   # cargo
    return prop("pickup_4x4", o, res=1024, rough=0.5, dust=0.3, ground_fade=0.5, extra={"front": "+z in glTF (Blender -Y)", "hero": True})


def tent(rnd):
    L, W, he, hr = 6.0, 4.0, 2.0, 2.9
    bm = bmesh.new(); nx, ny = 8, 4
    def sag(u, v): return -0.06 * math.sin(pi * v) * (0.6 + 0.4 * math.sin(pi * u * 4) ** 2)
    for sg in (-1, 1):                                              # roof slopes, slightly sagging between the frames
        g = [[bm.verts.new((-L / 2 + L * i / nx, sg * W / 2 * (1 - j / ny), he + (hr - he) * j / ny + sag(i / nx, j / ny))) for j in range(ny + 1)] for i in range(nx + 1)]
        for i in range(nx):
            for j in range(ny): bm.faces.new((g[i][j], g[i + 1][j], g[i + 1][j + 1], g[i][j + 1]))
        w = [[bm.verts.new((-L / 2 + L * i / nx, sg * (W / 2 + 0.02 * math.sin(i * 1.7)), he * k / 2)) for k in range(3)] for i in range(nx + 1)]
        for i in range(nx):
            for k in range(2): bm.faces.new((w[i][k], w[i + 1][k], w[i + 1][k + 1], w[i][k + 1]))
    bm.faces.new([bm.verts.new(p) for p in ((L / 2, -W / 2, 0), (L / 2, W / 2, 0), (L / 2, W / 2, he), (L / 2, 0, hr), (L / 2, -W / 2, he))])   # back gable
    for sg in (-1, 1):                                              # front gable with the door open in the middle
        bm.faces.new([bm.verts.new(p) for p in ((-L / 2, sg * W / 2, 0), (-L / 2, sg * 0.75, 0), (-L / 2, sg * 0.75, 2.05), (-L / 2, sg * W / 2, he))])
    bm.faces.new([bm.verts.new(p) for p in ((-L / 2, -0.75, 2.05), (-L / 2, 0.75, 2.05), (-L / 2, W / 2, he), (-L / 2, 0, hr), (-L / 2, -W / 2, he))])
    o = [new_obj(bm, "canvas", ("canvas",), normals=False)]
    fr = bmesh.new()
    for x in (-L / 2 + 0.03, 0, L / 2 - 0.03):
        for sg in (-1, 1): bm_tube([(x, sg * (W / 2 - 0.04), 0), (x, sg * (W / 2 - 0.04), he - 0.03), (x, 0, hr - 0.05)], 0.025, 5, fr)
    bm_tube([(-L / 2, 0, hr - 0.05), (L / 2, 0, hr - 0.05)], 0.025, 5, fr)
    for sg in (-1, 1):
        for x in (-L / 2, 0, L / 2):
            bm_tube([(x, sg * W / 2, he), (x, sg * (W / 2 + 1.1), 0.0)], 0.008, 3, fr)
    o.append(new_obj(fr, "frame", ("galv",), normals=False))
    for sg in (-1, 1):
        o.append(box(L + 0.02, 0.012, 0.22, at=(0, sg * (W / 2 + 0.012), he - 0.1), mat="orange"))          # eave band
        for x in (-1.6, 1.4): o.append(box(1.1, 0.012, 0.6, at=(x, sg * (W / 2 + 0.03), 1.3), mat="glass"))   # clear windows
        o.append(box(0.5, 0.2, 2.0, at=(-L / 2 - 0.02, sg * 0.95, 1.0), rot=(0, 0, sg * 0.25), mat="canvas"))  # rolled door flaps
    o.append(box(L - 0.2, W - 0.2, 0.012, at=(0, 0, 0.008), mat="grey"))                                # groundsheet
    o.append(box(1.6, 0.7, 0.04, at=(1.2, 0.3, 0.74), mat="grey")); o.append(box(0.34, 0.24, 0.02, at=(1.0, 0.3, 0.77), mat="grey_d"))
    o.append(box(0.34, 0.02, 0.22, at=(1.0, 0.42, 0.88), rot=(-0.25, 0, 0), mat="blue_l"))               # laptop screen
    lg = bmesh.new()
    for x in (0.5, 1.9):
        for y in (0.0, 0.6): bm_tube([(x, y, 0.72), (x, y, 0.0)], 0.015, 4, lg)
    o.append(new_obj(lg, "legs", ("galv",), normals=False))
    return prop("tent_command", o, res=1024, rough=0.85, double=True, dust=0.3, ground_fade=0.35, ao_dist=1.2,
                extra={"note": "door on the -x side of the mesh; double-sided canvas", "hero": True})


def flood(o, at, tilt=0.45, w=0.3, h=0.2, yaw=0.0):
    """Flood lamp: dark housing and an emissive face (material slot 'lamp') looking along -Y, tilted down."""
    R = Euler((tilt, 0, yaw))
    o.append(box(w, 0.1, h, at=at, rot=R, mat="grey_d"))
    f = box(w - 0.04, 0.012, h - 0.04, at=Vector(at) + R.to_matrix() @ Vector((0, -0.052, 0)), rot=R, mat="lamp")
    o.append(f)


def generator(rnd):
    o = [box(1.5, 0.95, 0.8, at=(0, 0.1, 0.9), mat="yellow"), box(1.6, 1.05, 0.08, at=(0, 0.1, 0.48), mat="grey_d")]
    for x in (-0.45, 0.0, 0.45): o.append(box(0.3, 0.012, 0.4, at=(x, -0.381, 0.95), mat="grey_d"))    # louvres
    o.append(box(0.012, 0.45, 0.35, at=(-0.756, 0.1, 1.0), mat="grey")); o.append(box(0.5, 0.3, 0.04, at=(0.3, 0.1, 1.32), mat="grey_d"))
    o += [wheel(sg * 0.86, 0.1, 0.3, 0.2, 12) for sg in (-1, 1)]
    fr = bmesh.new()
    bm_tube([(0, -0.45, 0.48), (0, -1.5, 0.45)], 0.035, 5, fr); bm_tube([(0, -1.35, 0.45), (0, -1.35, 0.0)], 0.025, 5, fr)
    for sx in (-1, 1):
        for sy in (-1, 1): bm_tube([(sx * 0.7, 0.1 + sy * 0.5, 0.5), (sx * 1.25, 0.1 + sy * 1.0, 0.03)], 0.025, 5, fr)
    o.append(new_obj(fr, "frame", ("grey_d",), normals=False))
    mast = bmesh.new(); z = 1.3
    for r, h in ((0.06, 1.3), (0.048, 1.2), (0.036, 1.1)):
        bm_cyl(r, h + 0.1, 8, bm=mast, at=(0.5, 0.35, z - 0.1)); z += h
    bm_box(1.5, 0.06, 0.06, mast, at=(0.5, 0.35, z)); bm_cyl(0.07, 1.0, 8, bm=mast, at=(0.5, 0.35, 0.5))
    o.append(new_obj(mast, "mast", ("galv",)))
    for x in (-0.15, 0.3, 0.7, 1.15): flood(o, (x, 0.28, z + 0.16), 0.5, 0.36, 0.24, yaw=(x - 0.5) * 0.35)
    return prop("generator_light_tower", o, res=512, rough=0.6, dust=0.3, ground_fade=0.3,
                extra={"lamp_height_m": round(z + 0.16, 2), "note": "lamps look towards -Y in Blender = +z in glTF before rot_y", "hero": True})


def worklight(rnd):
    fr = bmesh.new()
    for k in range(3):
        a = 2 * pi * k / 3 + 0.5; bm_tube([(0, 0, 1.0), (0.6 * math.cos(a), 0.6 * math.sin(a), 0.0)], 0.014, 5, fr)
    bm_tube([(0, 0, 0.55), (0, 0, 1.78)], 0.018, 6, fr); bm_tube([(-0.3, 0, 1.78), (0.3, 0, 1.78)], 0.014, 5, fr)
    o = [new_obj(fr, "tripod", ("grey_d",), normals=False)]
    for x in (-0.2, 0.2): flood(o, (x, -0.02, 1.9), 0.3, 0.26, 0.2)
    o.append(tube([(0, 0.02, 1.7), (0.05, 0.1, 0.9), (0.1, 0.3, 0.03), (0.5, 0.5, 0.015), (0.9, 0.35, 0.015)], 0.008, 3, mat="orange"))
    return prop("worklight_tripod", o, res=256, rough=0.6, extra={"lamp_height_m": 1.9}, collider="capsule")


def post(x=0.0):
    o = [cyl(0.17, 0.07, 10, at=(x, 0, 0), mat="rubber"), cyl(0.022, 1.0, 6, at=(x, 0, 0.07), mat="white")]
    for z in (0.3, 0.62, 0.94): o.append(cyl(0.025, 0.13, 6, at=(x, 0, z), mat="red"))
    return o


def barrier_tape(rnd):
    o = post(-1.5); bm = bmesh.new(); n = 18; prev = None
    for i in range(n + 1):
        u = i / n; x = -1.5 + 3.0 * u; z = 0.98 - 0.09 * math.sin(pi * u); tw = 0.5 * math.sin(pi * u * 2)
        a = bm.verts.new((x, -0.035 * math.sin(tw), z - 0.035 * math.cos(tw))); b_ = bm.verts.new((x, 0.035 * math.sin(tw), z + 0.035 * math.cos(tw)))
        if prev: bm.faces.new((prev[0], a, b_, prev[1]))
        prev = (a, b_)
    t = new_obj(bm, "tape", ("tape",), normals=False, uv=False)
    uv = t.data.uv_layers.new(name="src")
    for l in t.data.loops: c = t.data.vertices[l.vertex_index].co; uv.data[l.index].uv = (c.x, 0.0)
    o.append(t)
    return prop("barrier_tape", o, res=256, rough=0.7, double=True, recenter=False, collider="none (tape), capsule on the post",
                extra={"note": "one post at local x = -1.5 and 3 m of tape to x = +1.5; chain segments every 3 m and close with barrier_post"})


def cone(rnd):
    bm = bm_box(0.36, 0.36, 0.03, at=(0, 0, 0.015), mat=0)
    prof = [(0.03, 0.145, 0), (0.2, 0.105, 1), (0.3, 0.082, 0), (0.38, 0.063, 1), (0.45, 0.047, 0), (0.52, 0.03, 0)]
    for (z0, r0, m), (z1, r1, _) in zip(prof, prof[1:]):
        bm_cyl(r0, z1 - z0, 12, r2=r1, bm=bm, at=(0, 0, z0), mat=m, caps=(z1 == 0.52))
    return prop("traffic_cone", [new_obj(bm, "cone", ("orange", "white"), normals=False)], res=256, rough=0.6, collider="capsule")


def stretcher(rnd):
    fr = bmesh.new()
    for sg in (-1, 1):
        bm_tube([(-1.1, sg * 0.27, 0.17), (1.1, sg * 0.27, 0.17)], 0.018, 6, fr)
        for x in (-0.75, 0.75): bm_tube([(x, sg * 0.27, 0.17), (x, sg * 0.27, 0.0), (x + 0.1, sg * 0.27, 0.0)], 0.012, 4, fr)
    o = [new_obj(fr, "frame", ("galv",), normals=False)]
    bm = bmesh.new(); n = 8; rows = []
    for i in range(n + 1):
        x = -0.92 + 1.84 * i / n; rows.append([bm.verts.new((x, y, 0.17 - 0.035 * math.cos(y / 0.27 * pi / 2) * (0.6 + 0.4 * math.sin(i * 1.3) ** 2))) for y in (-0.27, -0.13, 0.0, 0.13, 0.27)])
    for i in range(n):
        for j in range(4): bm.faces.new((rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]))
    o.append(new_obj(bm, "canvas", ("orange",), normals=False))
    for x in (-0.4, 0.35): o.append(box(0.05, 0.6, 0.012, at=(x, 0, 0.175), mat="grey_d"))
    for sg in (-1, 1):
        for x in (-1.05, 1.05): o.append(cyl(0.022, 0.12, 6, at=(x - 0.06, sg * 0.27, 0.17), rot=(0, pi / 2, 0), mat="rubber"))
    o.append(box(0.45, 0.42, 0.07, at=(0.62, 0, 0.19), rot=(0, 0.03, 0.1), mat="grey"))                # folded blanket
    return prop("stretcher", o, res=256, rough=0.8, double=True)


def crate(rnd):
    w, d, h = 0.8, 0.5, 0.42
    o = [box(w, d, h, at=(0, 0, h / 2), mat="olive"), box(w + 0.03, d + 0.03, 0.04, at=(0, 0, h * 0.72), mat="olive")]
    for x in (-w * 0.3, 0, w * 0.3): o.append(box(0.05, d + 0.024, h * 0.95, at=(x, 0, h / 2), mat="olive"))
    for x in (-0.22, 0.22): o.append(box(0.07, 0.02, 0.1, at=(x, -d / 2 - 0.02, h * 0.72), mat="steel"))
    for sg in (-1, 1): o.append(box(0.02, 0.2, 0.04, at=(sg * (w / 2 + 0.012), 0, h * 0.5), mat="grey_d"))
    o.append(box(0.22, 0.012, 0.12, at=(0.0, -d / 2 - 0.008, h * 0.35), mat="white"))                  # blank label
    return prop("crate", o, res=256, rough=0.7)


def olive_tree(rnd):
    tr = bmesh.new(); tips = []
    bm_tube([(0, 0, -0.05), (0.06, 0.03, 0.5), (-0.05, 0.08, 1.0), (0.04, -0.03, 1.45)], 0.24, 8, tr, r_end=0.16)
    for k in range(4):
        a = 2 * pi * k / 4 + rnd.uniform(-0.4, 0.4); r1 = rnd.uniform(0.7, 1.1); r2 = rnd.uniform(1.3, 1.9)
        p1 = (r1 * math.cos(a), r1 * math.sin(a), rnd.uniform(2.0, 2.4)); p2 = (r2 * math.cos(a + 0.3), r2 * math.sin(a + 0.3), rnd.uniform(2.7, 3.3))
        bm_tube([(0.04, -0.03, 1.4), p1, p2], 0.11, 6, tr, r_end=0.035); tips += [p1, p2]
        b3 = (r1 * 1.3 * math.cos(a - 0.6), r1 * 1.3 * math.sin(a - 0.6), rnd.uniform(2.6, 3.0)); bm_tube([p1, b3], 0.05, 4, tr, r_end=0.02); tips.append(b3)
    o = [new_obj(tr, "trunk", ("bark",), normals=False)]
    tips.append((0, 0, 3.3)); lf = bmesh.new(); fl = bmesh.new()
    for p in tips:
        r = rnd.uniform(0.55, 0.85); c = Vector(p) + Vector((0, 0, 0.2))
        s = bm_stone(r, rnd, 12, (1, 1, 0.75)); bmesh.ops.translate(s, verts=s.verts[:], vec=c)
        tmp = bpy.data.meshes.new("t"); s.to_mesh(tmp); s.free(); lf.from_mesh(tmp); bpy.data.meshes.remove(tmp)
        for _ in range(26):                                         # leaf sprays breaking the silhouette
            d = Vector((rnd.gauss(0, 1), rnd.gauss(0, 1), rnd.gauss(0, 0.7))).normalized(); q = c + Vector((d.x * r, d.y * r, d.z * r * 0.75)) * rnd.uniform(0.85, 1.15)
            t = d.cross(Vector((0, 0, 1))); t = t.normalized() if t.length > 0.01 else Vector((1, 0, 0))
            u = (d + Vector((0, 0, -0.5))).normalized() * rnd.uniform(0.22, 0.4); t *= rnd.uniform(0.07, 0.12)
            fl.faces.new([fl.verts.new(v) for v in (q - t, q + t, q + t * 0.4 + u, q - t * 0.4 + u)])
    o.append(new_obj(lf, "crown", ("leaf",))); o.append(new_obj(fl, "sprays", ("leaf_l",), normals=False))
    return prop("olive_tree", o, cat="dressing", res=512, rough=0.85, double=True, dust=0.12, ao=0.8, ao_dist=1.5, recenter=False, collider="capsule (trunk, r 0.3)", extra={"hero": True})


def power_pole(rnd):
    lean = Matrix.Rotation(math.radians(11), 4, "Y") @ Matrix.Rotation(math.radians(4), 4, "X")
    bm = bm_tube([(0, 0, -0.1), (0, 0, 3.5), (0, 0, 7.2)], 0.115, 8, r_end=0.08)
    bm_box(1.7, 0.09, 0.1, bm, at=(0, 0.1, 6.7)); bm_box(0.06, 0.05, 0.9, bm, at=(0.4, 0.1, 6.35), rot=(0, 0.7, 0)); bm_box(0.06, 0.05, 0.9, bm, at=(-0.4, 0.1, 6.35), rot=(0, -0.7, 0))
    ins = bmesh.new(); tops = []
    for x in (-0.75, 0.0, 0.75):
        bm_cyl(0.035, 0.12, 6, bm=ins, at=(x, 0.1, 6.75)); tops.append(Vector((x, 0.1, 6.87)))
    pole = new_obj(bm, "pole", ("beam",), normals=False); iso = new_obj(ins, "ins", ("white",))
    bpy.context.view_layer.update()
    for ob in (pole, iso): ob.matrix_world = lean
    o = [pole, iso]; w = bmesh.new()
    for k, t in enumerate(tops):
        p = lean @ t
        if k != 1:                                                   # snapped wire: hangs and trails on the ground
            end = Vector((p.x + rnd.uniform(-0.4, 0.4), p.y - rnd.uniform(4.5, 6.5), 0.012))
            pts = [p] + [Vector((p.x + (end.x - p.x) * s ** 2, p.y + (end.y - p.y) * s ** 1.6, max(0.012, p.z * (1 - s) ** 2.2))) for s in [i / 9 for i in range(1, 10)]]
            pts.append(end + Vector((0.5, -0.9, 0)))
        else:                                                        # still attached: sags away along +y to the next pole
            pts = [Vector((p.x, p.y + 9.0 * s, p.z - 1.3 * math.sin(pi * s * 0.5))) for s in [i / 8 for i in range(9)]]
        bm_tube(pts, 0.011, 3, w)
    o.append(new_obj(w, "wires", ("grey_d",), normals=False))
    return prop("power_pole", o, cat="dressing", res=256, rough=0.85, recenter=False, collider="capsule (pole)", ao_dist=0.5,
                extra={"note": "pivot at the pole base; wires extend ~6 m to -Y (snapped, on the ground) and 9 m to +Y (to the next pole)"})


def door_broken(rnd):
    d = P.panel(rnd, 0.88, 1.95, 0.045, "planks_bl", broken=1.0); d.location = (0, 0, 0.16); d.rotation_euler = (0.1, -0.12, 0.2)
    o = [d]
    for (x, y, r) in ((0.75, 0.5, 0.4), (-0.7, -0.6, 1.9)):
        p = P.plank(rnd, rnd.uniform(0.7, 1.2), "planks_bl"); p.location = (x, y, 0.025); p.rotation_euler = (0, 0, r); o.append(p)
    f = P.timber(rnd, 2.0, 0.09, "beam", False); f.location = (0.15, 1.15, 0.05); f.rotation_euler = (0, 0, 0.1); o.append(f)
    for _ in range(5):
        s = new_obj(bm_stone(rnd.uniform(0.07, 0.14), rnd, 9, (1, 0.8, 0.6)), "lump", ("earth",), rnd=rnd)
        s.location = (rnd.uniform(-0.3, 0.3), rnd.uniform(-0.7, 0.7), 0.05); o.append(s)
    return prop("door_broken", o, cat="dressing", res=512, rough=0.85, dust=0.4, collider="none")


def scatter(name, rnd):
    if name == "scatter_brick":
        o = [new_obj(bm_chunk(0.38, 0.19, 0.11, rnd, 2, 0.3), "b", ("adobe", "earth"), rnd=rnd)]; o[0].location = (0, 0, 0.05); o[0].rotation_euler = (0.05, 0, 0.3)
    elif name == "scatter_block":
        o = [P.hollow_block(rnd)]; o[0].location = (0, 0, 0.095); o[0].rotation_euler = (pi / 2, 0, 0.2)
    elif name == "scatter_stone":
        o = [new_obj(bm_stone(0.24, rnd, 14, (1, 0.8, 0.55)), "s", ("rock",), rnd=rnd)]; o[0].location = (0, 0, 0.1)
    else:
        o = []
        for i in range(38):
            a = rnd.uniform(0, 6.28); t = rnd.uniform(0, 0.85) ** 0.8; k = rnd.random()
            p = new_obj(bm_chunk(0.38, 0.19, 0.11, rnd, 2, 0.4), "b", ("adobe", "earth"), rnd=rnd) if k < 0.3 else (
                new_obj(bm_stone(rnd.uniform(0.05, 0.15), rnd, 9, (1, 0.8, 0.6)), "s", (rnd.choice(("rock", "earth", "rock_d")),), rnd=rnd) if k < 0.85 else
                new_obj(bm_chunk(0.39, 0.19, 0.19, rnd, 3, 0.45), "c", ("cblock", "concrete_b"), rnd=rnd))
            p.location = (0.95 * t * math.cos(a), 0.75 * t * math.sin(a), min(p.dimensions) * 0.32 + 0.02); p.rotation_euler = (rnd.uniform(-0.2, 0.2), rnd.uniform(-0.2, 0.2), a * 3)
            o.append(p)
    return prop(name, o, cat="scatter", res=512 if name == "scatter_rubble" else 128, rough=0.92, dust=0.45, collider="none", ground_fade=0.06,
                extra={"note": "instance freely; random rot_y and scale 0.8-1.3"})


BUILD = {"pickup_4x4": pickup, "tent_command": tent, "generator_light_tower": generator, "worklight_tripod": worklight, "barrier_tape": barrier_tape,
         "barrier_post": lambda r: prop("barrier_post", post(0.0), res=128, rough=0.7, collider="capsule"), "traffic_cone": cone, "stretcher": stretcher,
         "crate": crate, "olive_tree": olive_tree, "power_pole": power_pole, "door_broken": door_broken,
         "scatter_brick": lambda r: scatter("scatter_brick", r), "scatter_block": lambda r: scatter("scatter_block", r),
         "scatter_stone": lambda r: scatter("scatter_stone", r), "scatter_rubble": lambda r: scatter("scatter_rubble", r)}

if __name__ == "__main__":
    names = args() or list(BUILD)
    reset()
    for n in names: BUILD[n](random.Random(70 + list(BUILD).index(n)))
    save_part("props_" + ("all" if len(names) > 1 else names[0]))
