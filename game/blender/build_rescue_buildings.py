"""High Atlas village buildings for the rescue kit: partly collapsed houses, standing damaged houses, background houses,
a free-standing wall fragment. Walls are cell grids with openings and a broken top profile (core exposed on the breaks).
  Blender -b --factory-startup -P build_rescue_buildings.py -- [name ...]"""
import bpy, bmesh, math, os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_rescue_common import *
import build_rescue_piles as P

pi = math.pi


def _cuts(L, cell, extra):
    n = max(1, round(L / cell)); vals = [L * i / n for i in range(n + 1)]
    for e in extra:
        if e <= 0.01 or e >= L - 0.01: continue
        k = min(range(len(vals)), key=lambda i: abs(vals[i] - e))
        if abs(vals[k] - e) < 0.16 and 0 < k < len(vals) - 1: vals[k] = e
        elif abs(vals[k] - e) > 1e-4: vals.append(e)
    return sorted(vals)


def wall(L, H, th, rnd, openings=(), top=None, cell=0.42, mats=("wall_pise", "wall_pise_i", "earth", "stonewall"), inner=True,
         caps=(True, True), jag=0.06, plinth=0.45, inner_from=0.0, name="wall"):
    """Wall in local axes: x 0..L, z 0..H, outer face at y=0 (faces -y), inner at y=th. openings: (x0, x1, z0, z1).
    top(x): broken height profile. mats: outer, inner, core (breaks), plinth."""
    xs = _cuts(L, cell, [v for o in openings for v in o[:2]])
    zs = _cuts(H, cell, [v for o in openings for v in o[2:]] + ([plinth] if plinth else []))
    nx, nz = len(xs) - 1, len(zs) - 1
    zt = [H if top is None or top(x) >= H - 0.01 else max(0.12, top(x) + rnd.uniform(-jag, jag)) for x in xs]
    def opening(i, j):
        xc, zc = (xs[i] + xs[i + 1]) / 2, (zs[j] + zs[j + 1]) / 2
        return any(o[0] < xc < o[1] and o[2] < zc < o[3] for o in openings)
    def state(i, j):          # 1 present, 0 opening, -1 broken away, -2 outside
        if i < 0 or j < 0 or i >= nx: return -2
        if j >= nz: return -2 if (zt[i] >= H and zt[i + 1] >= H) else -1
        if zs[j] >= max(zt[i], zt[i + 1]) - 0.03: return -1
        if opening(i, j): return 0
        return 1
    bm = bmesh.new(); v0, v1 = {}, {}
    for i in range(nx + 1):
        for j in range(nz + 1):
            z = min(zs[j], zt[i])       # the broken top follows the profile: rows above it collapse onto it
            v0[(i, j)] = bm.verts.new((xs[i], 0, z)); v1[(i, j)] = bm.verts.new((xs[i], th, z))
    def quad(vs, out, mat):
        if len({tuple(v.co) for v in vs}) < 3: return
        f = bm.faces.new(vs); f.normal_update()
        if f.normal.length < 1e-6: bm.faces.remove(f); return
        if f.normal.dot(Vector(out)) < 0: f.normal_flip()
        f.material_index = mat
    for i in range(nx):
        for j in range(nz):
            if state(i, j) != 1: continue
            c = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]
            zc = (zs[j] + zs[j + 1]) / 2
            quad([v0[k] for k in c], (0, -1, 0), 3 if zc < plinth else 0)
            if inner and zc > inner_from: quad([v1[k] for k in c], (0, 1, 0), 1)
            for (di, dj), (a, b_) in (((-1, 0), (c[0], c[3])), ((1, 0), (c[1], c[2])), ((0, -1), (c[0], c[1])), ((0, 1), (c[3], c[2]))):
                s = state(i + di, j + dj)
                if s == 1 or (s == -2 and dj == -1): continue
                if s == -2 and di != 0 and not caps[0 if di < 0 else 1]: continue
                quad([v0[a], v0[b_], v1[b_], v1[a]], (di, 0, dj), 2 if s == -1 else (3 if zc < plinth and di else 0))
    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-4)
    bmesh.ops.dissolve_limit(bm, angle_limit=0.02, verts=bm.verts[:], edges=bm.edges[:], delimit={"MATERIAL"})
    return new_obj(bm, name, mats, rnd=rnd, normals=False)


def place(objs, loc, rz):
    T = Matrix.Translation(loc) @ Matrix.Rotation(rz, 4, "Z")
    bpy.context.view_layer.update()
    for o in objs: o.matrix_world = T @ o.matrix_world
    return objs


def dress(openings, th, rnd, closed=True, door="planks_bl", shutters=None, frame="beam", grille=True):
    """Doors, window frames, grilles and dark backing for the openings of one wall (wall-local axes)."""
    out = []
    for (x0, x1, z0, z1) in openings:
        w, h, xc, zc = x1 - x0, z1 - z0, (x0 + x1) / 2, (z0 + z1) / 2
        if closed: out.append(box(w + 0.2, 0.02, h + 0.2, at=(xc, th - 0.04, zc), mat="void"))
        out.append(box(w + 0.24, 0.16, 0.14, at=(xc, 0.07, z1 + 0.07), mat=frame))                 # lintel
        if z0 < 0.05:
            if door:
                ang = rnd.uniform(-0.5, 0.1) if not closed else 0.0
                d = box(w - 0.04, 0.05, h - 0.03, at=(xc, th * 0.45, zc), mat=door)
                if ang: d.location.x += 0.0; d.rotation_euler = (0, 0, ang); d.location.y += abs(math.sin(ang)) * w / 2
                out.append(d)
                out += [box(w - 0.08, 0.025, 0.1, at=(xc, th * 0.45 - 0.035, z), mat=door) for z in (0.35, h - 0.4)]
            out.append(box(w + 0.3, 0.3, 0.1, at=(xc, 0.1, 0.03), mat="stonewall"))                # threshold
        else:
            out.append(box(w + 0.2, 0.2, 0.07, at=(xc, 0.07, z0 - 0.02), mat=frame))               # sill
            if grille:
                n = max(2, int(w / 0.16))
                bm = bmesh.new()
                for k in range(1, n): bm_box(0.018, 0.018, h, bm, at=(x0 + w * k / n, th * 0.3, zc))
                for z in (z0 + h * 0.3, z0 + h * 0.7): bm_box(w, 0.012, 0.03, bm, at=(xc, th * 0.3, z))
                out.append(new_obj(bm, "grille", ("iron",), rnd=rnd))
            if shutters:
                for sg in (-1, 1):
                    a = rnd.uniform(1.3, 1.5)
                    out.append(box(w / 2, 0.03, h, at=(xc + sg * (w / 2 + w / 4 * math.cos(a)), -w / 4 * math.sin(a), zc), rot=(0, 0, -sg * a), mat=shutters))
    return out


def deck(x0, x1, y0, y1, z, th=0.2, top="adobe", bot="reed", beams=0.7, beam_mat="beam", stub=0.0, rnd=None, edge=None):
    """Flat roof panel between x0..x1, y0..y1 with its top at z; round beams under it along y (stub = overhang past y0/y1)."""
    bm = bm_box(x1 - x0, y1 - y0, th, at=((x0 + x1) / 2, (y0 + y1) / 2, z - th / 2)); bm.normal_update()
    for f in bm.faces: f.material_index = 1 if f.normal.z < -0.5 else (2 if abs(f.normal.z) < 0.5 else 0)
    out = [new_obj(bm, "deck", (top, bot, edge or top), rnd=rnd)]
    if beams:
        n = max(2, int((x1 - x0) / beams)); bm = bmesh.new()
        for k in range(n):
            x = x0 + (x1 - x0) * (k + 0.5) / n
            bm_cyl(0.065, (y1 - y0) + 2 * stub, 6, bm=bm, at=(x, y0 - stub, z - th - 0.06), rot=(-pi / 2, 0, 0))
        out.append(new_obj(bm, "beams", (beam_mat,), rnd=rnd))
    return out


def stubs(W, D, z, rnd, n=None, out=0.32):
    """Beam ends poking through the front and back walls of a closed house."""
    bm = bmesh.new(); n = n or int(W / 0.75)
    for k in range(n):
        x = -W / 2 + W * (k + 0.5) / n
        for sg in (-1, 1): bm_cyl(0.06, out + 0.1, 6, bm=bm, at=(x, sg * (D / 2 - 0.1), z), rot=(-sg * pi / 2, 0, 0))
    return new_obj(bm, "stubs", ("beam",), rnd=rnd)


def hinge(objs, px, pz, ang):
    T = Matrix.Translation((px, 0, pz)) @ Matrix.Rotation(ang, 4, "Y") @ Matrix.Translation((-px, 0, -pz))
    bpy.context.view_layer.update()
    for o in objs: o.matrix_world = T @ o.matrix_world
    return objs


def heap(cx, cy, rx, ry, h, style, rnd, n=45, mat="earth", timbers=0):
    md = P.mound(rx, ry, h, rnd, mat, nr=6, ns=22)
    bm = bmesh.new(); bm.from_mesh(md.data); bvh = BVHTree.FromBMesh(bm); bm.free()
    out = [md]
    for i in range(n + timbers):
        a = rnd.uniform(0, 2 * pi); t = rnd.uniform(0, 0.92) ** 0.7
        hit = bvh.ray_cast(Vector((rx * t * math.cos(a), ry * t * math.sin(a), 9)), Vector((0, 0, -1)))
        if not hit[0]: continue
        if i < timbers: o = P.timber(rnd, rnd.uniform(1.2, 2.4))
        elif style == "earth":
            o = new_obj(bm_chunk(0.38, 0.19, 0.11, rnd, rnd.randint(0, 2)), "adobe", ("adobe", "earth"), rnd=rnd) if rnd.random() < 0.6 else \
                new_obj(bm_chunk(rnd.uniform(0.25, 0.6), rnd.uniform(0.2, 0.4), rnd.uniform(0.15, 0.3), rnd, 4, 0.4), "clod", ("plaster", "earth"), rnd=rnd)
        elif style == "block":
            o = P.hollow_block(rnd) if rnd.random() < 0.4 else new_obj(bm_chunk(0.39, 0.19, 0.19, rnd, rnd.randint(0, 3), 0.4), "bblock", ("cblock", "concrete_b"), rnd=rnd)
        else:
            o = new_obj(bm_stone(rnd.uniform(0.1, 0.28), rnd, 11, (1, 0.8, 0.6)), "stone", ("rock",), rnd=rnd)
        o.location = hit[0] + Vector((0, 0, min(o.dimensions) * 0.3 + (0.15 if i < timbers else 0)))
        o.rotation_euler = (rnd.uniform(-0.5, 0.5), rnd.uniform(-0.5, 0.5) + (0.3 if i < timbers else 0), rnd.uniform(0, 6.28))
        out.append(o)
    for i in range(n):
        a = rnd.uniform(0, 2 * pi); t = rnd.uniform(0.5, 1.0)
        o = P.crumb("earth" if style == "earth" else ("stone" if style == "stone" else "block"), rnd)
        o.location = (rx * t * math.cos(a), ry * t * math.sin(a), min(o.dimensions) * 0.25); o.rotation_euler = (0, 0, rnd.uniform(0, 6.28)); out.append(o)
    return place(out, (cx, cy, 0), rnd.uniform(0, 6.28))


def shell(W, D, H, th, rnd, mats, front, back, left, right, inner=True, inner_from=0.0, plinth=0.45, closed=False, dress_kw=None, cell=0.42):
    """Four walls around the origin (front faces -y). Each side: dict(openings=[...], top=fn)."""
    out = []; kw = dict(mats=mats, inner=inner, inner_from=inner_from, plinth=plinth, cell=cell); dk = dress_kw or {}
    for spec, L, loc, rz, caps in ((front, W, (-W / 2, -D / 2, 0), 0, (True, True)), (back, W, (W / 2, D / 2, 0), pi, (True, True)),
                                   (right, D - 2 * th, (W / 2, -D / 2 + th, 0), pi / 2, (False, False)), (left, D - 2 * th, (-W / 2, D / 2 - th, 0), -pi / 2, (False, False))):
        ops = spec.get("openings", [])
        o = [wall(L, H, th, rnd, ops, spec.get("top"), caps=caps, **kw)]
        vis = [op for op in ops if not spec.get("top") or spec["top"]((op[0] + op[1]) / 2) > op[3]]
        o += dress(vis, th, rnd, closed=closed, **dk)
        out += place(o, loc, rz)
    return out


# ------------------------------------------------------------------ the buildings
def house_collapsed_a(rnd):
    """Pise house: east wall and half the roof down, interior open, roof panel sagging onto the rubble."""
    W, D, H, th = 7.6, 5.4, 3.3, 0.5
    ft = lambda x: H if x < 4.3 else max(0.5, H - (x - 4.3) * 1.7 + 0.25 * math.sin(x * 5))
    bt = lambda x: H if x > 2.9 else max(0.7, 0.8 + (x) * 0.85 + 0.2 * math.sin(x * 7))
    rt = lambda x: 0.55 + 0.3 * math.sin(x * 2.3) + 0.2 * math.sin(x * 6.1)
    o = shell(W, D, H, th, rnd, ("wall_pise", "wall_pise_i", "earth", "stonewall"),
              front=dict(openings=[(1.2, 2.15, 0, 2.0), (3.3, 4.0, 1.05, 1.9)], top=ft), back=dict(openings=[(5.0, 5.7, 1.1, 1.9)], top=bt),
              left=dict(openings=[(1.6, 2.3, 1.1, 1.9)]), right=dict(top=rt), dress_kw=dict(shutters="planks_gr"))
    zr = H - 0.45
    o += deck(-W / 2 + th - 0.05, -0.3, -D / 2 + th - 0.05, D / 2 - th + 0.05, zr, rnd=rnd, stub=0.75, edge="earth")
    o += hinge(deck(-0.3, W / 2 - 0.9, -D / 2 + th + 0.1, D / 2 - th - 0.1, zr, rnd=rnd, stub=0.2, edge="earth"), -0.3, zr, math.radians(29))
    o += heap(W / 2 - 0.9, 0.1, 2.3, 2.5, 1.05, "earth", rnd, n=55, timbers=4)
    o += heap(1.9, -D / 2 - 0.5, 1.5, 1.0, 0.5, "earth", rnd, n=22)
    o.append(box(1.3, 2.0, 0.02, at=(-1.9, 0.2, 0.012), rot=(0, 0, 0.2), mat="red"))          # rug left on the floor
    return finish("house_collapsed_a", o, "building", res=2048, rough=0.93, dust=0.3, ao=0.75, ao_dist=1.6, q=76, collider="mesh (use the render mesh, or a box per wall)",
                  ground_fade=0.5, hmax=H, extra={"style": "earth", "state": "partly collapsed, interior open on the +x side"})


def house_collapsed_b(rnd):
    """Concrete frame + hollow block infill: front-right infill blown out, the east roof slab hinged down to the ground."""
    W, D, H, th = 8.0, 6.0, 3.1, 0.2
    ft = lambda x: H if x < 4.1 else max(0.25, 0.9 + 0.5 * math.sin(x * 3.1) - (x - 4.1) * 0.15)
    rt = lambda x: 0.8 + 0.45 * math.sin(x * 1.9 + 1) + 0.2 * math.sin(x * 7)
    bt = lambda x: H if x > 3.6 else max(0.6, 1.5 + 0.5 * math.sin(x * 2.2))
    o = shell(W, D, H, th, rnd, ("wall_block", "wall_block", "cblock", "wall_block"), plinth=0,
              front=dict(openings=[(1.3, 2.3, 0, 2.1), (2.9, 3.7, 1.0, 2.0)], top=ft), back=dict(openings=[(5.3, 6.2, 1.0, 2.0)], top=bt),
              left=dict(openings=[(2.2, 3.2, 1.0, 2.0)]), right=dict(top=rt), dress_kw=dict(door="blue", frame="concrete"), cell=0.4)
    cols = bmesh.new()
    for x in (-W / 2 + 0.1, 0.0, W / 2 - 0.1):
        for y in (-D / 2 + 0.1, D / 2 - 0.1):
            broken = x > 1
            hh = rnd.uniform(1.1, 1.9) if broken else H
            b2 = bm_box(0.27, 0.27, hh, at=(x, y, hh / 2), rot=(rnd.uniform(-0.12, 0.12), rnd.uniform(0.05, 0.2), 0) if broken else None)
            o.append(new_obj(b2, "col", ("concrete", "concrete_b"), rnd=rnd))
            if broken:
                o.append(P.rebars([((x + sx * 0.09, y + sy * 0.09, hh - 0.05), (rnd.uniform(0.2, 0.9), rnd.uniform(-0.4, 0.4), 1)) for sx in (-1, 1) for sy in (-1, 1)], rnd, 0.4, 0.9, 0.011))
    for y in (-D / 2 + 0.1, D / 2 - 0.1): o.append(box(W / 2 + 0.2, 0.25, 0.3, at=(-W / 4, y, H - 0.15), mat="concrete"))
    o.append(box(0.25, D, 0.3, at=(-W / 2 + 0.1, 0, H - 0.15), mat="concrete")); o.append(box(0.25, D, 0.3, at=(0, 0, H - 0.15), mat="concrete"))
    slab = lambda x0, x1: deck(x0, x1, -D / 2 - 0.25, D / 2 + 0.25, H + 0.15, th=0.15, top="concrete", bot="plaster_w", beams=0, rnd=rnd, edge="concrete_b")
    o += slab(-W / 2 - 0.25, 0.12)
    s2 = slab(0.2, W / 2 + 0.3)
    s2.append(P.rebars([((0.2, -D / 2 + 0.3 + i * 0.42, H + 0.08), (-1, rnd.uniform(-0.3, 0.3), rnd.uniform(-0.6, 0.2))) for i in range(13)], rnd, 0.2, 0.5, 0.009))
    o += hinge(s2, 0.2, H + 0.1, math.radians(37))
    o.append(P.rebars([((0.12, -D / 2 + 0.2 + i * 0.5, H + 0.08), (1, rnd.uniform(-0.3, 0.3), rnd.uniform(-0.9, -0.2))) for i in range(11)], rnd, 0.25, 0.6, 0.009))
    o.append(P.rebars([((x + sx * 0.08, y + sy * 0.08, H + 0.1), (rnd.uniform(-0.15, 0.15), rnd.uniform(-0.15, 0.15), 1)) for x in (-W / 2 + 0.1, 0.0) for y in (-D / 2 + 0.1, D / 2 - 0.1) for sx in (-1, 1) for sy in (-1, 1)], rnd, 0.5, 0.9, 0.011))
    o += heap(2.6, -D / 2 - 0.3, 2.3, 1.5, 0.7, "block", rnd, n=50, mat="rubble")
    o += heap(W / 2 + 0.2, 0.6, 1.3, 2.4, 0.55, "block", rnd, n=40, mat="rubble")
    return finish("house_collapsed_b", o, "building", res=2048, rough=0.9, dust=0.3, dust_col=(0.58, 0.55, 0.50), ao=0.75, ao_dist=1.6, q=76,
                  collider="mesh (use the render mesh, or boxes)", ground_fade=0.4, hmax=H, extra={"style": "block / rc", "state": "partly collapsed, roof slab hinged down on the +x side"})


def house_standing_a(rnd):
    """Pise house, rose plaster: cracked, plaster fallen in patches, parapet broken at one corner."""
    W, D, H, th = 6.8, 5.0, 3.5, 0.5; zr = H - 0.5
    ft = lambda x: H if x < 4.7 else H - min(0.55, (x - 4.7) * 0.5) - 0.12 * abs(math.sin(x * 9))
    rt = lambda x: H if x > 1.4 else H - 0.5 + 0.3 * x
    o = shell(W, D, H, th, rnd, ("wall_pise_r", "wall_pise_i", "earth", "stonewall"), inner_from=zr, closed=True,
              front=dict(openings=[(0.9, 1.85, 0, 2.0), (3.0, 3.65, 1.15, 1.95), (4.9, 5.55, 1.15, 1.95)], top=ft), back=dict(openings=[(3.0, 3.7, 1.2, 1.9)]),
              left=dict(openings=[(1.7, 2.3, 1.2, 1.9)]), right=dict(openings=[(1.6, 2.2, 1.2, 1.9)], top=rt), dress_kw=dict(shutters="planks_bl"))
    o += deck(-W / 2 + th - 0.05, W / 2 - th + 0.05, -D / 2 + th - 0.05, D / 2 - th + 0.05, zr, beams=0, rnd=rnd, bot="void")
    o.append(stubs(W - 1.0, D, zr - 0.3, rnd))
    o += heap(W / 2 - 0.2, -D / 2 - 0.5, 1.3, 0.9, 0.42, "earth", rnd, n=24)
    o.append(box(1.6, 0.45, 0.4, at=(-0.4, -D / 2 - 0.25, 0.2), mat="wall_stone"))               # bench by the door
    return finish("house_standing_a", o, "building", res=2048, rough=0.93, dust=0.28, ao=0.72, ao_dist=1.6, q=76, collider="box",
                  ground_fade=0.6, hmax=H, extra={"style": "earth", "state": "standing, cracked"})


def house_standing_b(rnd):
    """Grey concrete-frame house, unrendered block infill, starter bars on the roof, diagonal cracks."""
    W, D, H, th = 7.6, 5.6, 3.2, 0.2
    o = shell(W, D, H, th, rnd, ("wall_block", "wall_block", "cblock", "wall_block"), plinth=0, inner=False, closed=True,
              front=dict(openings=[(1.0, 2.0, 0, 2.1), (3.2, 4.3, 1.0, 2.0), (5.4, 6.5, 1.0, 2.0)]), back=dict(openings=[(3.0, 4.0, 1.0, 2.0)]),
              left=dict(openings=[(2.0, 3.0, 1.0, 2.0)]), right=dict(openings=[(2.0, 3.0, 1.0, 2.0)]), dress_kw=dict(door="blue", frame="concrete"), cell=0.8)
    cb = bmesh.new()
    xs = (-W / 2 + 0.11, -0.2, W / 2 - 0.11); ys = (-D / 2 + 0.11, D / 2 - 0.11)
    for x in xs:
        for y in ys: bm_box(0.28, 0.28, H, cb, at=(x, y, H / 2))
    for y in ys: bm_box(W + 0.06, 0.28, 0.32, cb, at=(0, y, H - 0.16))
    for x in (xs[0], xs[2]): bm_box(0.28, D + 0.06, 0.32, cb, at=(x, 0, H - 0.16))
    o.append(new_obj(cb, "frame", ("concrete",), rnd=rnd))
    o += deck(-W / 2 - 0.3, W / 2 + 0.3, -D / 2 - 0.3, D / 2 + 0.3, H + 0.16, th=0.16, top="concrete", bot="concrete", beams=0, rnd=rnd)
    o.append(P.rebars([((x + sx * 0.08, y + sy * 0.08, H + 0.14), (rnd.uniform(-0.12, 0.12), rnd.uniform(-0.12, 0.12), 1)) for x in xs for y in ys for sx in (-1, 1) for sy in (-1, 1)], rnd, 0.5, 0.95, 0.011))
    o.append(cyl(0.55, 1.1, 12, at=(1.9, 1.2, H + 0.26), mat="grey_d")); o.append(box(1.3, 1.3, 0.1, at=(1.9, 1.2, H + 0.21), mat="concrete"))
    o.append(box(1.2, 1.0, 0.16, at=(-2.3, -D / 2 - 0.5, 0.08), mat="concrete"))                     # door step
    o += heap(-W / 2 - 0.3, -D / 2 - 0.2, 1.0, 0.8, 0.3, "block", rnd, n=16, mat="rubble")
    return finish("house_standing_b", o, "building", res=2048, rough=0.9, dust=0.25, dust_col=(0.56, 0.52, 0.46), ao=0.72, ao_dist=1.6, q=76, collider="box",
                  ground_fade=0.5, hmax=H, extra={"style": "block / rc frame", "state": "standing, cracked infill"})


def background(name, rnd):
    o = []
    def vol(w, d, h, at, mat, wins):
        o.append(box(w, d, h, at=(at[0], at[1], h / 2), mat=mat))
        o.append(box(w - 0.5, d - 0.5, 0.3, at=(at[0], at[1], h - 0.1), mat="dust"))   # roof well reads as a parapet from above
        for (x, z, ww, hh, face) in wins:
            y = at[1] + face * (d / 2 + 0.005)
            o.append(box(ww, 0.03, hh, at=(at[0] + x, y, z), mat="void"))
    if name.endswith("_a"):
        vol(7.0, 5.0, 3.3, (0, 0), "plaster", [(-1.8, 1.0, 0.9, 2.0, -1), (0.6, 1.6, 0.6, 0.8, -1), (2.3, 1.6, 0.6, 0.8, -1), (0, 1.6, 0.6, 0.8, 1)])
        vol(4.0, 4.2, 2.6, (4.8, 0.6), "plaster_r", [(0.3, 1.5, 0.6, 0.8, -1), (-0.6, 1.0, 0.8, 1.9, 1)])
        vol(3.2, 3.0, 5.4, (-2.2, 0.9), "plaster", [(0, 4.2, 0.6, 0.8, -1), (0.2, 4.2, 0.6, 0.8, 1)])
    else:
        vol(6.6, 6.0, 5.9, (0, 0), "render", [(-1.9, 1.05, 1.0, 2.1, -1), (0.9, 1.6, 1.1, 1.0, -1), (-1.5, 4.4, 1.1, 1.0, -1), (1.4, 4.4, 1.1, 1.0, -1), (0, 4.4, 1.1, 1.0, 1), (0, 1.6, 1.1, 1.0, 1)])
        vol(2.4, 2.6, 8.0, (-1.8, 1.4), "blockwall", [])
        vol(3.6, 4.6, 3.0, (4.9, -0.4), "blockwall", [(0, 1.5, 1.0, 1.0, -1)])
    return finish(name, o, "building", res=512, rough=0.95, dust=0.25, ao=0.7, ao_dist=2.0, q=80, collider="box", ground_fade=0.8,
                  extra={"style": "background, low detail (keep beyond ~18 m)"})


def wall_fragment_a(rnd):
    L, H, th = 4.6, 2.9, 0.5
    tp = lambda x: max(0.35, 2.75 - 0.35 * abs(x - 1.1) ** 1.6 + 0.18 * math.sin(x * 6.5))
    o = [wall(L, H, th, rnd, [(2.1, 2.85, 1.0, 1.9)], tp, mats=("wall_pise", "wall_pise_i", "earth", "stonewall"), cell=0.36)]
    o += dress([(2.1, 2.85, 1.0, 1.9)], th, rnd, closed=False, grille=False)[:1]
    place(o, (-L / 2, -th / 2, 0), 0)
    o += heap(1.2, 0.2, 1.5, 1.1, 0.45, "earth", rnd, n=26)
    return finish("wall_fragment_a", o, "building", res=1024, rough=0.93, dust=0.3, ao=0.75, ao_dist=1.2, q=78, collider="box", ground_fade=0.4, hmax=H,
                  extra={"style": "earth", "state": "free-standing wall fragment"})


BUILD = {"house_collapsed_a": house_collapsed_a, "house_collapsed_b": house_collapsed_b, "house_standing_a": house_standing_a,
         "house_standing_b": house_standing_b, "house_background_a": lambda r: background("house_background_a", r),
         "house_background_b": lambda r: background("house_background_b", r), "wall_fragment_a": wall_fragment_a}

if __name__ == "__main__":
    names = args() or list(BUILD)
    reset()
    for i, n in enumerate(names):
        BUILD[n](random.Random(40 + list(BUILD).index(n)))
    save_part("buildings_" + ("all" if len(names) > 1 else names[0]))
