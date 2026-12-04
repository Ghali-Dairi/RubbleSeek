"""Rubble piles for the rescue scenario: debris generated per style, dropped and settled with the rigid-body solver
on a fine-rubble mound, merged, hidden faces removed, baked to one atlas.
  Blender -b --factory-startup -P build_rescue_piles.py -- wood_M [earth_M ...]
The radio model treats a pile as a half-ellipsoid {rx, rz, h}: the mesh is kept inside that footprint and height."""
import bpy, bmesh, math, os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_rescue_common import *

SIZES = {"M": (3.2, 2.6, 1.55), "L": (4.2, 3.2, 1.9)}
STYLES = {  # mound material, mound height / h, dust colour, roughness
    "wood":  ("earth", 0.52, (0.42, 0.35, 0.25)),
    "earth": ("earth", 0.60, (0.48, 0.38, 0.24)),
    "block": ("rubble", 0.74, (0.42, 0.40, 0.37)),
    "stone": ("gravel", 0.80, (0.40, 0.34, 0.26)),
    "rc":    ("rubble", 0.26, (0.45, 0.44, 0.42)),
}
MATS["splinter"] = ("flat", (0.50, 0.36, 0.21), 0.3, 0.6)
pi = math.pi


# ------------------------------------------------------------------ pieces
def mound(rx, ry, hm, rnd, mat, nr=11, ns=46, flat_top=False):
    bm = bmesh.new(); ph = [rnd.uniform(0, 6.28) for _ in range(8)]
    def z(t, x, y):
        lump = 0.18 * math.sin(2.1 * x + ph[3]) * math.cos(1.7 * y + ph[4]) + 0.11 * math.sin(4.3 * x + 1.9 * y + ph[5]) + 0.08 * math.sin(7 * x - 5 * y + ph[6])
        p = (1 - t ** 2.3) ** 1.15
        if flat_top and p > 0.78: p = 0.78 + (p - 0.78) * 0.3          # plateau: loose stones stay on top instead of rolling off a cone
        return hm * p * (1 + lump) + rnd.uniform(-0.015, 0.015)
    top = bm.verts.new((0, 0, z(0, 0, 0))); rings = []
    for i in range(1, nr + 1):
        t = i / nr; ring = []
        for k in range(ns):
            a = 2 * pi * k / ns
            e = 0.925 + 0.04 * math.sin(3 * a + ph[0]) + 0.02 * math.sin(5 * a + ph[1]) + 0.012 * math.sin(11 * a + ph[2])
            x, y = rx * e * t * math.cos(a), ry * e * t * math.sin(a)
            ring.append(bm.verts.new((x, y, -0.03 if i == nr else z(t, x, y))))
        rings.append(ring)
    for k in range(ns): bm.faces.new((top, rings[0][k], rings[0][(k + 1) % ns]))
    for i in range(nr - 1):
        for k in range(ns): bm.faces.new((rings[i][k], rings[i + 1][k], rings[i + 1][(k + 1) % ns], rings[i][(k + 1) % ns]))
    return new_obj(bm, "mound", (mat,), rnd=rnd)


def timber(rnd, L=None, s=None, mat="beam", round_=None):
    L = L or rnd.uniform(1.7, 3.2); s = s or rnd.uniform(0.11, 0.17)
    if (rnd.random() < 0.45) if round_ is None else round_:
        bm = bm_cyl(s * 0.56, L, 8, rot=(0, pi / 2, 0), at=(-L / 2, 0, 0))
    else:
        bm = bm_box(L, s, s * rnd.uniform(0.9, 1.3))
    for sg in (-1, 1):
        if rnd.random() < 0.75:
            cut(bm, Vector((sg * (L / 2 - rnd.uniform(0.02, 0.3)), 0, 0)), Vector((sg, rnd.uniform(-0.9, 0.9), rnd.uniform(-0.9, 0.9))).normalized(), 1)
    return new_obj(bm, "timber", (mat, "splinter"), rnd=rnd)


def plank(rnd, L=None, mat=None):
    L = L or rnd.uniform(0.5, 1.9)
    bm = bm_box(L, rnd.uniform(0.11, 0.22), rnd.uniform(0.022, 0.04))
    for sg in (-1, 1):
        if rnd.random() < 0.8:
            cut(bm, Vector((sg * (L / 2 - rnd.uniform(0.01, 0.2)), 0, 0)), Vector((sg, rnd.uniform(-1.2, 1.2), 0)).normalized(), 1)
    return new_obj(bm, "plank", (mat or rnd.choice(("planks", "planks", "planks_b", "beam")), "splinter"), rnd=rnd)


def panel(rnd, w, h, t, mat, battens=True, broken=0.5):
    """Door / shutter / table top lying in XY: boards with cross battens, maybe a broken corner."""
    bm = bm_box(w, h, t)
    if rnd.random() < broken:
        cut(bm, Vector((w * rnd.uniform(0.15, 0.35), h * rnd.uniform(0.2, 0.4), 0)), Vector((rnd.uniform(0.5, 1), rnd.uniform(0.3, 1), 0)).normalized(), 1)
    if battens:
        for y in (-h * 0.33, h * 0.33): bm_box(w * 0.9, 0.09, 0.025, bm, at=(-w * 0.03, y, t / 2 + 0.012))
    return new_obj(bm, "panel", (mat, "splinter"), rnd=rnd)


def wardrobe(rnd):
    w, d, h, t = 1.0, 0.48, 1.7, 0.025
    bm = bm_box(w, h, t, at=(0, 0, -d / 2))
    for x in (-w / 2, w / 2): bm_box(t, h, d, bm, at=(x, 0, 0))
    for y in (-h / 2, 0.1, h / 2): bm_box(w, t, d, bm, at=(0, y, 0))
    bm_box(w / 2, h * 0.98, t, bm, at=(-w / 4, 0, d / 2), rot=(0, rnd.uniform(-0.5, -0.15), 0))
    return new_obj(bm, "wardrobe", ("planks_b",), rnd=rnd)


def slab_cells(sx, sy, sz, n, rnd, mats, extra_cuts=0):
    """Fractured wall / floor slab: Voronoi plates with the two old faces and a fresh core. mats = (top, core, bottom)."""
    out = []
    for bm, c in fracture(sx, sy, sz, n, rnd):
        for _ in range(extra_cuts):
            nrm = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-0.8, 0.8))).normalized()
            ext = max(v.co.dot(nrm) for v in bm.verts)
            cut(bm, nrm * ext * rnd.uniform(0.72, 0.9), nrm, 1)
        bm.normal_update()
        for f in bm.faces:
            if f.material_index != 1: f.material_index = 0 if f.normal.z > -0.5 else 2
        o = new_obj(bm, "slab", mats, rnd=rnd); o["c"] = c[:]
        out.append(o)
    return out


def hollow_block(rnd):
    L, W, H = 0.39, 0.19, 0.19
    xs = [0, 0.032, 0.18, 0.21, 0.358, L]; ys = [0, 0.032, W - 0.032, W]
    bm = bmesh.new(); holes = {(1, 1), (3, 1)}
    v = {(i, j, k): bm.verts.new((xs[i] - L / 2, ys[j] - W / 2, k * H - H / 2)) for i in range(6) for j in range(4) for k in (0, 1)}
    for i in range(5):
        for j in range(3):
            q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            if (i, j) in holes:
                for a, b_ in zip(q, q[1:] + q[:1]):
                    bm.faces.new((v[(*a, 0)], v[(*a, 1)], v[(*b_, 1)], v[(*b_, 0)]))
            else:
                bm.faces.new([v[(*p, 1)] for p in q]); bm.faces.new([v[(*p, 0)] for p in reversed(q)])
    for a, b_ in (((0, 0), (5, 0)), ((5, 0), (5, 3)), ((5, 3), (0, 3)), ((0, 3), (0, 0))):
        bm.faces.new((v[(*a, 0)], v[(*b_, 0)], v[(*b_, 1)], v[(*a, 1)]))
    bmesh.ops.dissolve_limit(bm, angle_limit=0.01, verts=bm.verts[:], edges=bm.edges[:])
    return new_obj(bm, "hblock", ("cblock",), rnd=rnd, normals=False)


def block_cluster(rnd, nx=3, nz=2):
    bm = bmesh.new()
    for k in range(nz):
        for i in range(nx):
            if rnd.random() < 0.18 and (k == nz - 1 or i in (0, nx - 1)): continue
            bm_box(0.39, 0.19, 0.19, bm, at=((i + 0.5 * (k % 2)) * 0.4, 0, k * 0.2), mat=0)
        bm_box(nx * 0.4 - 0.12, 0.15, 0.03, bm, at=((nx - 1) * 0.2 + 0.1, 0, k * 0.2 - 0.1), mat=1)
    c = sum((v.co for v in bm.verts), Vector()) / len(bm.verts)
    bmesh.ops.translate(bm, verts=bm.verts[:], vec=-c)
    return new_obj(bm, "cluster", ("cblock", "mortar"), rnd=rnd)


def rebars(pts_dirs, rnd, lmin=0.25, lmax=0.7, r=0.011):
    """Bent bars starting at (point, direction) pairs: one mesh."""
    bm = bmesh.new()
    for p, d in pts_dirs:
        p = Vector(p); d = Vector(d).normalized(); L = rnd.uniform(lmin, lmax); n = 4
        bend = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1.2, 0.4))) * rnd.uniform(0.2, 0.9)
        pts = [p - d * 0.06]
        for i in range(1, n + 1):
            s = i / n
            pts.append(p + d * L * s + bend * L * s * s * 0.6)
        bm_tube(pts, r, 3, bm)
    return new_obj(bm, "rebar", ("rebar",), normals=False, uv=True)


def with_rebar(o, rnd, density=1.6, lmax=0.7):
    """Give a concrete piece bars sticking out of its broken (material 1) faces, as a child that follows the simulation."""
    pd = []
    for p in o.data.polygons:
        if p.material_index == 1 and p.area > 0.03:
            for _ in range(max(1, int(p.area * density * 6))):
                if rnd.random() < 0.6:
                    v = o.data.vertices[rnd.choice(p.vertices)].co
                    pd.append((p.center.lerp(v, rnd.uniform(0.2, 0.8)), p.normal))
    if not pd: return None
    rb = rebars(pd[:14], rnd, lmax=lmax)
    rb.parent = o; rb["of"] = o.name
    return rb


# ------------------------------------------------------------------ simulation
def simulate(active, passive, rx, ry, frames=190):
    sc = bpy.context.scene
    ground = box(40, 40, 1, at=(0, 0, -0.5), name="sim_ground")
    bm = bmesh.new(); ns = 40; ring = []
    for k in range(ns):
        a = 2 * pi * k / ns; x, y = rx * 0.965 * math.cos(a), ry * 0.965 * math.sin(a)
        ring.append((bm.verts.new((x, y, -0.2)), bm.verts.new((x, y, 14))))
    for k in range(ns):
        a, b_ = ring[k], ring[(k + 1) % ns]; bm.faces.new((a[0], b_[0], b_[1], a[1]))
    fence = new_obj(bm, "sim_fence", ("void",), uv=False, normals=False)
    bpy.ops.rigidbody.world_add()
    rbw = sc.rigidbody_world; rbw.substeps_per_frame = 10; rbw.solver_iterations = 24
    rbw.point_cache.frame_start = 1; rbw.point_cache.frame_end = frames; sc.frame_start = 1; sc.frame_end = frames
    vl = bpy.context.view_layer
    def add(objs, kind):
        for o in sc.objects: o.select_set(False)
        for o in objs: o.select_set(True)
        vl.objects.active = objs[0]; bpy.ops.rigidbody.objects_add(type=kind)
    add([ground, fence] + passive, "PASSIVE")
    ground.rigid_body.collision_shape = "BOX"
    for o in [fence] + passive: o.rigid_body.collision_shape = "MESH"
    for o in [ground, fence] + passive: o.rigid_body.friction = 1.0; o.rigid_body.use_margin = True; o.rigid_body.collision_margin = 0.002
    add(active, "ACTIVE")
    for o in active:
        rb = o.rigid_body; rb.collision_shape = "CONVEX_HULL"; rb.friction = 0.95; rb.restitution = 0.0
        rb.use_margin = True; rb.collision_margin = 0.003; rb.linear_damping = 0.12; rb.angular_damping = 0.72
        d = o.dimensions; rb.mass = max(0.3, d.x * d.y * d.z * 900)
        rb.use_deactivation = True
    for f in range(1, frames + 1): sc.frame_set(f)
    dg = bpy.context.evaluated_depsgraph_get()
    kids = [c for o in active for c in o.children]
    mats = {o.name: o.evaluated_get(dg).matrix_world.copy() for o in active + kids}
    for o in sc.objects: o.select_set(False)
    for o in active + passive + [ground, fence]: o.select_set(True)
    bpy.ops.rigidbody.objects_remove(); bpy.ops.rigidbody.world_remove()
    for c in kids: c.parent = None
    for o in active + kids: o.matrix_world = mats[o.name]
    sc.frame_set(1)
    for o in active + kids: o.matrix_world = mats[o.name]
    bpy.data.objects.remove(ground); bpy.data.objects.remove(fence)
    vl.update()
    return kids


def rain(objs, rx, ry, rnd, z0, spread=0.7, flat=0.5):
    """Stack the loose pieces in non-overlapping layers above the mound, biggest first, so they fall in sequence."""
    objs = sorted(objs, key=lambda o: -max(o.dimensions))
    z = z0; i = 0
    while i < len(objs):
        cell = max(0.3, max(objs[i].dimensions) * 1.15)
        slots = []
        x = -rx * spread
        while x <= rx * spread:
            y = -ry * spread
            while y <= ry * spread:
                if (x / (rx * spread)) ** 2 + (y / (ry * spread)) ** 2 <= 1: slots.append((x, y))
                y += cell
            x += cell
        rnd.shuffle(slots)
        if not slots: slots = [(0, 0)]
        for (x, y) in slots:
            if i >= len(objs): break
            o = objs[i]; i += 1
            long_ = max(o.dimensions) > 0.6
            o.location = (x + rnd.uniform(-0.03, 0.03), y + rnd.uniform(-0.03, 0.03), z + rnd.uniform(0, 0.08))
            t = flat if long_ else 3.1
            o.rotation_euler = (rnd.uniform(-t, t), rnd.uniform(-t, t), rnd.uniform(0, 6.28))
        z += max(0.3, cell * 0.8)
    bpy.context.view_layer.update()


def place_big(objs, hf, rx, ry, rnd, t=(0.0, 0.55), tilt=0.45, lift=0.3):
    n = len(objs)
    for i, o in enumerate(objs):
        a = 2 * pi * (i + rnd.uniform(-0.3, 0.3)) / max(1, n); tt = rnd.uniform(*t)
        x, y = rx * tt * math.cos(a), ry * tt * math.sin(a)
        pitch = rnd.uniform(-tilt, tilt)
        o.rotation_euler = (rnd.uniform(-0.25, 0.25), pitch, rnd.uniform(0, 6.28))
        o.location = (x, y, hf(x, y) + lift + 0.5 * max(o.dimensions) * abs(math.sin(pitch)) + 0.5 * min(o.dimensions) + i * 0.12)
    bpy.context.view_layer.update()


# ------------------------------------------------------------------ styles: (big pieces, loose pieces, foot fragments maker)
def style_pieces(style, k, rnd):
    big, loose = [], []
    N = lambda n: max(1, int(round(n * k)))
    if style == "wood":
        big += [timber(rnd, rnd.uniform(2.3, 3.3)) for _ in range(N(9))]
        big += [panel(rnd, 0.88, 1.95, 0.045, "planks_bl"), wardrobe(rnd), panel(rnd, 1.1, 0.7, 0.04, "planks_b", battens=False),
                panel(rnd, 0.5, 0.95, 0.03, "planks_gr"), panel(rnd, 1.7, 1.2, 0.04, "reed", battens=False, broken=1), panel(rnd, 1.3, 1.0, 0.04, "reed", battens=False, broken=1)]
        loose += [timber(rnd, rnd.uniform(0.7, 1.6)) for _ in range(N(12))]
        loose += [plank(rnd) for _ in range(N(70))]
        loose += [new_obj(bm_stone(rnd.uniform(0.07, 0.2), rnd, 10, (1, 0.85, 0.7)), "lump", ("earth",), rnd=rnd) for _ in range(N(45))]
        loose += [new_obj(bm_chunk(0.38, 0.19, 0.11, rnd, rnd.randint(0, 2)), "adobe", ("adobe", "earth"), rnd=rnd) for _ in range(N(25))]
    elif style == "earth":
        for _ in range(3):                      # pise wall broken into lumps: plaster skin on one face, raw earth elsewhere
            big += slab_cells(1.9, 1.3, 0.42, N(5), rnd, (rnd.choice(("plaster", "plaster_r")), "earth", "earth"), extra_cuts=6)
        big += [timber(rnd, rnd.uniform(1.6, 2.5), round_=True) for _ in range(N(4))]
        loose += [new_obj(bm_chunk(0.38, 0.19, 0.11, rnd, rnd.randint(0, 3), 0.35), "adobe", ("adobe", "earth"), rnd=rnd) for _ in range(N(135))]
        loose += [new_obj(bm_chunk(rnd.uniform(0.25, 0.55), rnd.uniform(0.2, 0.4), rnd.uniform(0.15, 0.3), rnd, 4, 0.4), "clod", ("earth", "earth"), rnd=rnd) for _ in range(N(50))]
        loose += [new_obj(bm_stone(rnd.uniform(0.06, 0.2), rnd, 10, (1, 0.85, 0.7)), "lump", ("earth",), rnd=rnd) for _ in range(N(70))]
        loose += [plank(rnd, rnd.uniform(0.5, 1.2)) for _ in range(N(8))]
    elif style == "block":
        big += [block_cluster(rnd, rnd.randint(2, 4), rnd.randint(2, 3)) for _ in range(N(5))]
        for _ in range(N(2)):
            o = new_obj(bm_chunk(rnd.uniform(1.2, 1.8), 0.2, 0.22, rnd, 2, 0.15), "lintel", ("concrete", "concrete_b"), rnd=rnd); with_rebar(o, rnd); big.append(o)
        loose += [hollow_block(rnd) for _ in range(N(62))]
        loose += [new_obj(bm_box(0.39, 0.19, 0.19), "block", ("cblock",), rnd=rnd) for _ in range(N(30))]
        loose += [new_obj(bm_chunk(0.39, 0.19, 0.19, rnd, rnd.randint(1, 3), 0.4), "bblock", ("cblock", "concrete_b"), rnd=rnd) for _ in range(N(45))]
        loose += [new_obj(bm_chunk(rnd.uniform(0.1, 0.3), rnd.uniform(0.1, 0.2), rnd.uniform(0.03, 0.08), rnd, 3, 0.4), "mortar", ("mortar", "concrete_b"), rnd=rnd) for _ in range(N(50))]
    elif style == "stone":
        big += [new_obj(bm_stone(rnd.uniform(0.28, 0.48), rnd, 16, (1, rnd.uniform(0.7, 0.9), rnd.uniform(0.4, 0.65))), "stone", (rnd.choice(("rock", "rock", "rock_d")),), rnd=rnd) for _ in range(N(24))]
        big += [timber(rnd, rnd.uniform(1.8, 2.8), round_=True) for _ in range(N(3))]
        loose += [new_obj(bm_stone(rnd.uniform(0.11, 0.28), rnd, 12, (1, rnd.uniform(0.65, 0.9), rnd.uniform(0.4, 0.7))), "stone", (rnd.choice(("rock", "rock", "rock_d")),), rnd=rnd) for _ in range(N(235))]
        loose += [new_obj(bm_stone(rnd.uniform(0.06, 0.16), rnd, 9, (1, 0.85, 0.7)), "lump", ("earth",), rnd=rnd) for _ in range(N(40))]
    elif style == "rc":
        slabs = slab_cells(5.0 * math.sqrt(k), 4.2 * math.sqrt(k), 0.17, N(6), rnd, ("concrete", "concrete_b", "plaster_w"))
        for o in slabs: with_rebar(o, rnd, 0.9)
        big += slabs
        for _ in range(N(3)):
            L = rnd.uniform(1.2, 2.1); bm = bm_box(L, 0.3, 0.3)
            for sg in (-1, 1): cut(bm, Vector((sg * (L / 2 - rnd.uniform(0.03, 0.2)), 0, 0)), Vector((sg, rnd.uniform(-0.5, 0.5), rnd.uniform(-0.5, 0.5))).normalized(), 1)
            o = new_obj(bm, "column", ("concrete", "concrete_b"), rnd=rnd)
            pd = [((sg * (L / 2 - 0.2), sy * 0.11, sz * 0.11), (sg, 0, 0)) for sg in (-1, 1) for sy in (-1, 1) for sz in (-1, 1)]
            rb = rebars(pd, rnd, 0.4, 0.8, 0.011); rb.parent = o; rb["of"] = o.name; big.append(o)
        loose += [new_obj(bm_chunk(rnd.uniform(0.2, 0.6), rnd.uniform(0.18, 0.45), rnd.uniform(0.1, 0.2), rnd, 4, 0.35), "chunk", ("concrete", "concrete_b"), rnd=rnd) for _ in range(N(120))]
        loose += [hollow_block(rnd) for _ in range(N(14))]
        loose += [new_obj(bm_chunk(0.39, 0.19, 0.19, rnd, rnd.randint(1, 3), 0.4), "bblock", ("cblock", "concrete_b"), rnd=rnd) for _ in range(N(22))]
    return big, loose


def mid_piece(style, rnd):
    """A medium fragment for the lower flanks (placed on the settled surface, not simulated)."""
    if style == "stone": return new_obj(bm_stone(rnd.uniform(0.11, 0.24), rnd, 11, (1, 0.8, 0.6)), "stone", (rnd.choice(("rock", "rock", "rock_d")),), rnd=rnd)
    if style == "earth": return new_obj(bm_chunk(0.38, 0.19, 0.11, rnd, rnd.randint(1, 3), 0.35), "adobe", ("adobe", "earth"), rnd=rnd) if rnd.random() < 0.6 else \
        new_obj(bm_chunk(rnd.uniform(0.2, 0.45), rnd.uniform(0.18, 0.35), rnd.uniform(0.12, 0.25), rnd, 4, 0.4), "clod", ("earth", "earth"), rnd=rnd)
    if style == "wood": return plank(rnd, rnd.uniform(0.35, 0.9)) if rnd.random() < 0.6 else new_obj(bm_stone(rnd.uniform(0.08, 0.18), rnd, 10, (1, 0.85, 0.7)), "lump", ("earth",), rnd=rnd)
    if style == "block": return new_obj(bm_chunk(0.39, 0.19, 0.19, rnd, rnd.randint(1, 3), 0.4), "bblock", ("cblock", "concrete_b"), rnd=rnd)
    return new_obj(bm_chunk(rnd.uniform(0.2, 0.45), rnd.uniform(0.16, 0.35), rnd.uniform(0.08, 0.18), rnd, 4, 0.35), "chunk", ("concrete", "concrete_b"), rnd=rnd)


def crumb(style, rnd):
    if style in ("stone",):
        return new_obj(bm_stone(rnd.uniform(0.04, 0.11), rnd, 8, (1, 0.8, 0.6)), "peb", (rnd.choice(("rock", "rock_d", "earth")),), rnd=rnd)
    if style in ("earth", "wood"):
        if style == "wood" and rnd.random() < 0.35:
            return new_obj(bm_box(rnd.uniform(0.15, 0.5), rnd.uniform(0.02, 0.07), rnd.uniform(0.01, 0.03)), "splint", (rnd.choice(("planks", "splinter", "beam")),), rnd=rnd)
        return new_obj(bm_stone(rnd.uniform(0.04, 0.11), rnd, 8, (1, 0.85, 0.65)), "crumb", (rnd.choice(("earth", "adobe")),), rnd=rnd)
    return new_obj(bm_chunk(rnd.uniform(0.06, 0.2), rnd.uniform(0.05, 0.15), rnd.uniform(0.03, 0.09), rnd, 2, 0.4), "chip", (rnd.choice(("concrete", "cblock", "mortar")), "concrete_b"), rnd=rnd)


# ------------------------------------------------------------------ one pile
def build(style, size, seed):
    rx, ry, h = SIZES[size]; rnd = random.Random(seed); random.seed(seed)
    mmat, mh, dust_col = STYLES[style]
    k = (rx * ry) / (3.2 * 2.6)
    name = f"pile_{style}_{size}"
    md = mound(rx, ry, h * mh, rnd, mmat, ns=46 if size == "M" else 56, flat_top=style == "stone")
    bm = bmesh.new(); bm.from_mesh(md.data); bvh = BVHTree.FromBMesh(bm); bm.free()
    def hf(x, y):
        r = bvh.ray_cast(Vector((x, y, 9)), Vector((0, 0, -1)))
        return r[0].z if r[0] else 0.0
    big, loose = style_pieces(style, k, rnd)
    bpy.context.view_layer.update()
    if style == "rc":
        slabs = [o for o in big if o.name.startswith("slab")]; rest = [o for o in big if o not in slabs]
        for i, o in enumerate(slabs):          # pancake stack, leaning
            c = Vector(o["c"]) * 0.72
            o.location = (c.x, c.y, hf(c.x, c.y) + 0.3 + i * 0.22)
            o.rotation_euler = (rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3), rnd.uniform(-0.3, 0.3))
        place_big(rest, hf, rx, ry, rnd, (0.3, 0.6), 0.5, lift=0.6 + len(slabs) * 0.3)
    elif style == "earth":
        place_big(big, hf, rx, ry, rnd, (0.05, 0.5), 0.6)
    else:
        place_big(big, hf, rx, ry, rnd, (0.0, 0.5), 0.5)
    top = max((o.location.z + max(o.dimensions) * 0.5 for o in big), default=h)
    rain(loose, rx, ry, rnd, top + 0.6, spread={"stone": 0.6, "rc": 0.82, "block": 0.62}.get(style, 0.7))
    kids = simulate(big + loose, [md], rx, ry, frames=120 if QUICK else 210)
    for o in big + loose + kids: o.location.z -= 0.012
    bpy.context.view_layer.update()
    tall = [o for o in big + loose if max((o.matrix_world @ v.co).z for v in o.data.vertices) > h * 1.13]   # pieces left standing on end
    for o in tall:
        for c in [k for k in kids if k.get("of") == o.name]: kids.remove(c); bpy.data.objects.remove(c)
        (big if o in big else loose).remove(o); bpy.data.objects.remove(o)
    ob = join([md] + big + loose + kids, name)
    # foot fragments and fines, laid on the settled surface
    bm = bmesh.new(); bm.from_mesh(ob.data); bvh2 = BVHTree.FromBMesh(bm); bm.free()
    extra = []
    for i in range(int((150 if style != "wood" else 110) * k)):
        a = rnd.uniform(0, 2 * pi); t = rnd.uniform(0.72, 0.955) if i % 3 else rnd.uniform(0.1, 0.72)
        x, y = rx * t * math.cos(a), ry * t * math.sin(a)
        hit = bvh2.ray_cast(Vector((x, y, 9)), Vector((0, 0, -1)))
        if not hit[0] or hit[1].z < 0.35: continue
        o = crumb(style, rnd)
        o.location = hit[0] + Vector((0, 0, min(o.dimensions) * 0.22))
        o.rotation_euler = (rnd.uniform(-0.4, 0.4), rnd.uniform(-0.4, 0.4), rnd.uniform(0, 6.28))
        extra.append(o)
    for i in range(int(48 * k)):               # medium fragments where the lower flanks stayed bare
        a = rnd.uniform(0, 2 * pi); t = rnd.uniform(0.4, 0.93)
        hit = bvh2.ray_cast(Vector((rx * t * math.cos(a), ry * t * math.sin(a), 9)), Vector((0, 0, -1)))
        if not hit[0] or hit[1].z < 0.5 or hit[0].z > 0.5 * h: continue
        o = mid_piece(style, rnd)
        o.location = hit[0] + Vector((0, 0, min(o.dimensions) * 0.28))
        o.rotation_euler = (rnd.uniform(-0.5, 0.5), rnd.uniform(-0.5, 0.5), rnd.uniform(0, 6.28))
        extra.append(o)
    if style == "rc":                         # loose bent bars standing out of the heap
        pd = []
        for _ in range(int(12 * k)):
            a = rnd.uniform(0, 2 * pi); t = rnd.uniform(0.15, 0.75); x, y = rx * t * math.cos(a), ry * t * math.sin(a)
            hit = bvh2.ray_cast(Vector((x, y, 9)), Vector((0, 0, -1)))
            if hit[0]: pd.append((hit[0] - Vector((0, 0, 0.1)), (rnd.uniform(-0.6, 0.6), rnd.uniform(-0.6, 0.6), 1)))
        extra.append(rebars(pd, rnd, 0.45, 0.95, 0.009))
    ob = join([ob] + extra, name)
    # fit the half-ellipsoid: exact height, nothing outside the footprint
    me = ob.data
    zs = sorted(v.co.z for v in me.vertices); zmax = zs[int(len(zs) * 0.997)]; s = max(0.8, min(1.25, h * 0.985 / zmax))
    me.transform(Matrix.Diagonal((1, 1, s, 1)))
    out = 0
    for v in me.vertices:
        q = (v.co.x / rx) ** 2 + (v.co.y / ry) ** 2
        if q > 0.998: f = 0.999 / math.sqrt(q); v.co.x *= f; v.co.y *= f; out += 1
        if v.co.z > h: v.co.z = h
    print(f"PILE {name}: raw height {zmax:.2f} (scaled x{s:.2f}), {out} verts pulled inside, {len(tall)} standing pieces dropped, pieces {len(big)}+{len(loose)}+{len(extra)}", flush=True)
    ob = finish(name, [ob], "pile", res=2048, normal=True, rough=0.92, dust=0.85, dust_col=dust_col, ao=0.85, ao_dist=1.0, q=72, cull=True,
                recenter=False, collider=name + "_col", ground_fade=0.12, island_margin=0.0025, hmax=h,
                extra={"ellipsoid": {"rx": rx, "rz": ry, "h": h}, "style": style, "size": size})
    # fill ratio against the ellipsoid + collision shell from the height field
    bm = bmesh.new(); bm.from_mesh(ob.data); bvh3 = BVHTree.FromBMesh(bm); bm.free()
    def top_at(x, y):
        r = bvh3.ray_cast(Vector((x, y, 9)), Vector((0, 0, -1))); return max(0.0, r[0].z) if r[0] else 0.0
    ratio = []
    for t in (0.2, 0.4, 0.6, 0.8):
        for i in range(16):
            a = 2 * pi * i / 16; ratio.append(top_at(rx * t * math.cos(a), ry * t * math.sin(a)) / (h * math.sqrt(1 - t * t)))
    RECORDS[-1]["fill_vs_ellipsoid"] = round(sum(ratio) / len(ratio), 2)
    cb = bmesh.new(); ns = 20; ts = (0.3, 0.55, 0.8, 0.96)
    topv = cb.verts.new((0, 0, max(top_at(dx, dy) for dx in (-0.2, 0, 0.2) for dy in (-0.2, 0, 0.2))))
    rings = []
    for t in ts:
        ring = []
        for i in range(ns):
            a = 2 * pi * i / ns; x, y = rx * t * math.cos(a), ry * t * math.sin(a)
            z = 0.0 if t == ts[-1] else max(top_at(x + dx, y + dy) for dx in (-0.25, 0, 0.25) for dy in (-0.25, 0, 0.25))
            ring.append(cb.verts.new((x, y, z)))
        rings.append(ring)
    for i in range(ns): cb.faces.new((topv, rings[0][i], rings[0][(i + 1) % ns]))
    for j in range(len(ts) - 1):
        for i in range(ns): cb.faces.new((rings[j][i], rings[j + 1][i], rings[j + 1][(i + 1) % ns], rings[j][(i + 1) % ns]))
    cb.faces.new(rings[-1][::-1])
    col = new_obj(cb, name + "_col", (), uv=False)
    export_glb([col], name + "_col")
    RECORDS[-1]["files"]["collision_glb"] = name + "_col.glb"; RECORDS[-1]["collision_triangles"] = tri_count(col)
    col["rs_cat"] = "collision"
    return ob


if __name__ == "__main__":
    for spec in args() or ["wood_M"]:
        style, size = spec.split("_")
        reset()
        RECORDS.clear()
        build(style, size, seed=11 + list(STYLES).index(style) * 7 + (3 if size == "L" else 0))
        save_part(f"pile_{style}_{size}")
