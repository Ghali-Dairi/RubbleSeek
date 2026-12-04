"""Bodies, faces, hair, headgear and outfits of the RubbleSeek characters (DESIGN.md §3)."""
import math
from mathutils import Vector as V, Matrix
from build_characters_lib import Builder, make_armature, catmull, cuts, surf_y, sst, X, Y, Z

HEAD = [(1.497, 0, -0.030, 0.028, 0.030), (1.515, 0, -0.022, 0.050, 0.062), (1.545, 0, -0.012, 0.066, 0.082), (1.58, 0, -0.006, 0.076, 0.094),
        (1.62, 0, 0.0, 0.082, 0.102), (1.66, 0, 0.003, 0.084, 0.105), (1.70, 0, 0.005, 0.079, 0.100), (1.73, 0, 0.007, 0.062, 0.080), (1.745, 0, 0.008, 0.036, 0.047)]

def w_torso(p):
    z = p.z; a = sst(0.98, 1.08, z); b = sst(1.15, 1.25, z); c = sst(1.41, 1.47, z); d = sst(1.49, 1.53, z)
    w = {"Hips": 1 - a, "Spine": a * (1 - b), "Chest": b * (1 - c), "Neck": c * (1 - d), "Head": d}
    k = sst(0.06, 0.14, abs(p.x)) * sst(1.27, 1.35, z) * (1 - c) * 0.5
    if k > 0:
        w = {n: x * (1 - k) for n, x in w.items()}; w["LeftShoulder" if p.x > 0 else "RightShoulder"] = k
    return w
def w_arm(p):
    a = sst(0.375, 0.465, p.x); h = sst(0.50, 0.66, p.x) * 0.8
    return {"L:UpperArm": 1 - a, "L:LowerArm": a * (1 - h), "L:Hand": a * h}
def w_leg(p):
    a = sst(0.555, 0.445, p.z); f = sst(0.13, 0.06, p.z)
    return {"L:UpperLeg": 1 - a, "L:LowerLeg": a * (1 - f), "L:Foot": a * f}
def w_foot(p):
    t = sst(-0.105, -0.155, p.y); return {"L:Foot": 1 - t, "L:Toes": t}
def w_skirt(p):
    k = sst(0.95, 0.72, p.z) * 0.75 * sst(0.0, 0.05, abs(p.x))
    return {"Hips": 1 - k, ("LeftUpperLeg" if p.x > 0 else "RightUpperLeg"): k}

def bands(base, bl=()):
    """Colour function of the axial coordinate: base colour with [(t0, t1, colour)] bands. Also returns the ring cuts."""
    f = lambda t, a=0: next((c for a0, a1, c in bl if a0 <= t <= a1), base)
    return f, [x for a0, a1, _ in bl for x in (a0, a1)]

def build(name, P):
    s = P["s"]; hi = P.get("dens", 1); sub = 2 if hi else 1
    nT, nL, nH = (20, 12, 16) if hi else (12, 8, 12)
    arm = make_armature(name, s); b = Builder(s)
    sh, wa, hp, lm, ch = (P.get(k, 1.0) for k in ("sh", "wa", "hp", "lm", "ch"))
    skin = P["skin"]
    # ---------------- torso + neck
    T = [(0.835, 0, 0, 0.075, 0.07), (0.87, 0, 0.004, 0.150 * hp, 0.105), (0.93, 0, 0.006, 0.166 * hp, 0.116 * hp), (1.00, 0, 0.005, 0.156 * hp, 0.108),
         (1.08, 0, 0.0, 0.136 * wa, 0.092 * wa), (1.17, 0, -0.004, 0.146 * (wa + sh) / 2, 0.100 * ch), (1.27, 0, -0.008, 0.166 * sh, 0.114 * ch),
         (1.345, 0, -0.002, 0.176 * sh, 0.104 * ch), (1.395, 0, 0.004, 0.150 * sh, 0.086), (1.43, 0, 0.006, 0.076, 0.065), (1.46, 0, 0.004, 0.049, 0.052),
         (1.50, 0, 0.0, 0.047, 0.050), (1.535, 0, 0.0, 0.046, 0.050)]
    tcol, tcut = P["torso"]; infl = P.get("infl", lambda z: 0.0)
    T = cuts(catmull(T, sub), tcut + P.get("tcuts", []))
    T = [(z, cx, cy, rx + infl(z), ry + infl(z)) for z, cx, cy, rx, ry in T]
    b.tube(T, nT, w_torso, lambda z, a: skin if z > P.get("neck_z", 1.445) else tcol(z, a), cap0=True, cap1=True)
    if P.get("hem"):                                   # jacket / cardigan skirt below the hips
        hz, hc = P["hem"]; S = [(hz, 0, 0.002, 0.188 * hp + 0.004, 0.140), (0.93, 0, 0.004, 0.188 * hp, 0.138), (1.03, 0, 0.004, 0.150 * hp + infl(1.03), 0.106 + infl(1.03))]
        b.tube(catmull(S, sub), nT, w_skirt, hc, cap0=False, cap1=False)
    # ---------------- head + face
    hcol = P.get("headcol", lambda z, a: skin)
    b.tube(catmull(HEAD, sub), nH, "Head", hcol)
    fy = lambda x, z, e: V((x, surf_y(HEAD, x, z) - e, z))
    def disc(cx, cz, rx, rz, e, col, n=8): b.patch([fy(cx + rx * math.cos(2 * math.pi * k / n), cz + rz * math.sin(2 * math.pi * k / n), e) for k in range(n)], "Head", col)
    dark = P.get("hair_c", "1c1612")
    for sx in (-1, 1):
        disc(sx * 0.034, 1.632, 0.0135, 0.0085, 0.0012, "f4f1ea"); disc(sx * 0.033, 1.631, 0.0068, 0.0072, 0.0024, P.get("eye", "2a1a10"))
        b.patch([fy(sx * 0.017, 1.661, 0.002), fy(sx * 0.050, 1.657, 0.002), fy(sx * 0.050, 1.664, 0.002), fy(sx * 0.018, 1.669 + P.get("brow", 0.0), 0.002)], "Head", dark)
        b.tube([(sx * 0.079, 0.012, 1.622, 0.011, 0.021), (sx * 0.091, 0.016, 1.622, 0.008, 0.016)], 6, "Head", skin, u=Y, v=Z, axis=X, cap0=False)
    tip = V((0, surf_y(HEAD, 0, 1.598) - 0.021, 1.596)); nb = [fy(-0.013, 1.59, 0), fy(0, 1.642, 0), fy(0.013, 1.59, 0)]
    nc = (nb[0] + nb[1] + nb[2]) / 3 + V((0, 0.012, 0))
    for i in range(3): b.patch([nb[i], nb[(i + 1) % 3], tip], "Head", skin, facing=(nb[i] + nb[(i + 1) % 3] + tip) / 3 - nc)
    b.patch([fy(-0.021, 1.553, 0.0015), fy(0.021, 1.553, 0.0015), fy(0.017, 1.559, 0.0015), fy(-0.017, 1.559, 0.0015)], "Head", P.get("lip", "9a4a40"))
    # ---------------- arms + hands (left built, right mirrored)
    acol, acut = P["arm"]; ai = P.get("ainfl", 0.0)
    A = [(0.112, 0, 1.370, 0.034, 0.034), (0.15, 0, 1.366, 0.050, 0.052), (0.20, 0, 1.371, 0.050, 0.052), (0.30, 0, 1.38, 0.046, 0.047), (0.38, 0, 1.38, 0.042, 0.043),
         (0.42, 0, 1.38, 0.041, 0.041), (0.455, 0, 1.38, 0.042, 0.043), (0.52, 0, 1.38, 0.040, 0.041), (0.60, 0, 1.38, 0.033, 0.031), (0.652, 0, 1.38, 0.029, 0.023)]
    A = cuts(catmull([(t, cu, cv, (ru + ai) * lm, (rv + ai) * lm) for t, cu, cv, ru, rv in A], sub), acut)
    L = [(0.985, 0.09, 0, 0.050, 0.055), (0.93, 0.09, 0.002, 0.086, 0.094), (0.86, 0.09, 0.004, 0.086, 0.095), (0.76, 0.09, 0.002, 0.079, 0.084), (0.64, 0.09, 0, 0.067, 0.070),
         (0.55, 0.09, 0, 0.058, 0.060), (0.50, 0.09, -0.003, 0.056, 0.058), (0.455, 0.09, 0.0, 0.055, 0.057), (0.38, 0.09, 0.006, 0.055, 0.060), (0.30, 0.09, 0.005, 0.049, 0.053),
         (0.20, 0.09, 0.002, 0.041, 0.043), (0.12, 0.09, 0, 0.037, 0.039), (0.065, 0.09, 0, 0.036, 0.038)]
    lcol, lcut = P["leg"]; li = P.get("linfl", 0.0)
    L = cuts(catmull([(z, cx, cy, (rx + li) * lm if z < 0.9 else rx, (ry + li) * lm if z < 0.9 else ry) for z, cx, cy, rx, ry in L][::-1], sub), lcut)
    F = [(0.062, 0.09, 0.040, 0.030, 0.040), (0.03, 0.09, 0.052, 0.041, 0.052), (-0.03, 0.09, 0.050, 0.046, 0.050), (-0.09, 0.09, 0.040, 0.049, 0.040),
         (-0.14, 0.092, 0.031, 0.051, 0.031), (-0.19, 0.092, 0.025, 0.044, 0.025), (-0.213, 0.092, 0.020, 0.030, 0.020)]
    hand_c = P.get("glove", skin)
    for side in (1, -1):
        b.mx = side
        b.tube(A, nL, w_arm, acol, u=Y, v=Z, axis=X, cap1=False)
        # hand: palm, curled fingers (shaped to carry the seeker), thumb in the palm plane
        zc = 1.38; n = 8; rg = []
        for t, ry, rz, th in ((0.645, 0.026, 0.021, 0), (0.675, 0.038, 0.017, 0), (0.715, 0.043, 0.015, 0), (0.757, 0.042, 0.013, 27)):
            rg.append(b.ring(V((t, 0, zc)), ry, rz, n, "L:Hand", Y, V((math.sin(math.radians(th)), 0, math.cos(math.radians(th)))), 0.7))
        p = V((0.757, 0, zc))
        for seg, ang, th, ry, rz in ((0.040, 55, 70, 0.040, 0.0115), (0.035, 85, 85, 0.036, 0.0100)):
            d = V((math.cos(math.radians(ang)), 0, -math.sin(math.radians(ang)))); p = p + d * seg
            rg.append(b.ring(p, ry, rz, n, "L:Hand", Y, V((math.sin(math.radians(th)), 0, math.cos(math.radians(th)))), 0.7))
        b.loft(rg, hand_c, cap1=p + d * 0.011, w1="L:Hand")
        d = V((0.55, -0.83, 0.0)).normalized(); u = Z; v = d.cross(u); r0 = V((0.685, -0.034, 1.379))
        b.tube([(r0.dot(d) + t, r0.dot(u), r0.dot(v), r, r) for t, r in ((0, 0.0135), (0.03, 0.0125), (0.055, 0.0105))], 6, "L:Hand", hand_c, u=u, v=v, axis=d, cap0=False)
        b.tube(L, nL, w_leg, lcol, cap0=False, cap1=True)
        b.tube(F, 8 if hi else 6, w_foot, P["shoe"], u=X, v=Z, axis=Y, e=0.8, zmin=0.0)
    b.mx = 1
    for fn in P.get("extras", []): fn(b, P, T)
    ob = b.finish(name, arm)
    return arm, ob, b.cols

# ------------------------------------------------------------------ hair / headgear / accessories
def hair(kind, col=None):
    def f(b, P, T):
        c = col or P.get("hair_c", "1c1612")
        def cutf(front, side, back):
            def g(a):
                d = math.cos(math.radians(a - 270)); return side + (front - side) * d if d > 0 else side + (back - side) * (-d)
            return g
        if kind in ("short", "bun"):
            b.dome((0, 0.010, 1.662), (0.0925, 0.116, 0.112), 16, 6, cutf(54, 96, 124), "Head", c, rim=0.92)
            if kind == "bun":
                b.dome((0, 0.118, 1.585), (0.043, 0.043, 0.043), 10, 5, 170, "Head", c)
        if kind == "scarf":
            def g(a):
                d = abs(((a - 270 + 180) % 360) - 180); return 55 + (91 - 55) * sst(38, 60, d)
            b.dome((0, 0.008, 1.662), (0.096, 0.118, 0.113), 20, 6, g, "Head", c)
            # wrap: from the dome's equator down around the jaw and neck onto the shoulders, open over the face
            wrap = [(1.385, 0, 0.012, 0.152, 0.118), (1.425, 0, 0.008, 0.100, 0.092), (1.47, 0, 0.002, 0.074, 0.080), (1.52, 0, 0.0, 0.080, 0.092), (1.57, 0, 0.004, 0.090, 0.108), (1.62, 0, 0.007, 0.095, 0.116), (1.664, 0, 0.008, 0.096, 0.118)]
            b.tube(catmull(wrap, 2), 20, lambda p: {"Chest": 1 - sst(1.41, 1.46, p.z), "Neck": sst(1.41, 1.46, p.z) * (1 - sst(1.49, 1.53, p.z)), "Head": sst(1.49, 1.53, p.z)},
                   lambda z, a: None if (z > 1.512 and abs(((a - 270 + 180) % 360) - 180) < 50) else c, cap0=False, cap1=False)
    return f

def helmet(col, lamp=True):
    def f(b, P, T):
        b.dome((0, 0.004, 1.695), (0.106, 0.128, 0.092), 18, 5, 90, "Head", col, rim=0.86, flare=lambda a: 1.10 + 0.07 * max(0.0, math.cos(math.radians(a - 270))))
        b.tube([(1.74, 0, 0.004, 0.012, 0.105), (1.792, 0, 0.004, 0.008, 0.07)], 6, "Head", col, cap0=False)          # crest
        if lamp:
            b.box((0, -0.128, 1.722), (0.05, 0.03, 0.04), "Head", "2b2e33"); b.patch([(-0.018, -0.1435, 1.708), (0.018, -0.1435, 1.708), (0.018, -0.1435, 1.736), (-0.018, -0.1435, 1.736)], "Head", "ffe9a3")
            b.tube([(1.7, 0, 0.004, 0.1075, 0.1295), (1.714, 0, 0.004, 0.1055, 0.1275)], 18, "Head", "2b2e33", cap0=False, cap1=False)   # lamp strap
    return f

def cap(col, visor):
    def f(b, P, T):
        b.dome((0, 0.006, 1.688), (0.099, 0.120, 0.078), 16, 4, 88, "Head", col, rim=0.9)
        b.box((0, -0.150, 1.692), (0.135, 0.085, 0.008), "Head", visor, rot=Matrix.Rotation(math.radians(8), 3, "X"), taper=1.0)
    return f

def collar(col):
    return lambda b, P, T: b.tube([(1.418, 0, 0.004, 0.074, 0.070), (1.45, 0, 0.004, 0.058, 0.060), (1.474, 0, 0.006, 0.057, 0.060)], 12, w_torso, col, cap0=False, cap1=False)

def lanyard(col="4b3fe0", badge="f4f5fb"):
    def f(b, P, T):
        ty = lambda x, z, e=0.006: V((x, surf_y(T, x, z) - e, z))
        for sx in (-1, 1):
            pts = [(sx * 0.058, 1.425), (sx * 0.044, 1.36), (sx * 0.024, 1.29), (sx * 0.004, 1.225)]
            for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
                b.patch([ty(x0 - 0.006, z0), ty(x0 + 0.006, z0), ty(x1 + 0.006, z1), ty(x1 - 0.006, z1)], w_torso, col)
        b.patch([ty(-0.03, 1.135, 0.009), ty(0.03, 1.135, 0.009), ty(0.03, 1.222, 0.009), ty(-0.03, 1.222, 0.009)], w_torso, badge)
        b.patch([ty(-0.022, 1.178, 0.0105), ty(0.022, 1.178, 0.0105), ty(0.022, 1.212, 0.0105), ty(-0.022, 1.212, 0.0105)], w_torso, col)
    return f

def kneepads(col):
    def f(b, P, T):
        for side in (1, -1):
            b.mx = side
            b.tube([(-0.040, 0.09, 0.492, 0.052, 0.066), (-0.066, 0.09, 0.492, 0.044, 0.056), (-0.079, 0.09, 0.492, 0.024, 0.032)], 8, {"L:LowerLeg": 0.6, "L:UpperLeg": 0.4}, col, u=X, v=Z, axis=Y, cap0=False, cap1=True)
        b.mx = 1
    return f

def backpack(col, band):
    def f(b, P, T):
        b.box((0, 0.175, 1.245), (0.25, 0.11, 0.32), "Chest", col, taper=0.9); b.box((0, 0.232, 1.20), (0.17, 0.02, 0.12), "Chest", band)
        b.box((0.085, 0.19, 1.50), (0.014, 0.014, 0.22), "Chest", "15171a")
        for sx in (-1, 1):                                               # shoulder straps over the chest
            for z0, z1 in ((1.12, 1.22), (1.22, 1.32), (1.32, 1.385)):
                b.patch([V((sx * 0.085, surf_y(T, sx * 0.085, z0) - 0.005, z0)), V((sx * 0.125, surf_y(T, sx * 0.125, z0) - 0.005, z0)),
                         V((sx * 0.125, surf_y(T, sx * 0.125, z1) - 0.005, z1)), V((sx * 0.085, surf_y(T, sx * 0.085, z1) - 0.005, z1))], w_torso, col)
    return f

def sidebag(col, stripe, strap):
    def f(b, P, T):
        b.box((0.150, 0.128, 0.90), (0.19, 0.08, 0.15), "Hips", col, taper=0.92); b.box((0.150, 0.1685, 0.90), (0.185, 0.004, 0.04), "Hips", stripe)
        pts = [(-0.115, 1.385), (-0.06, 1.30), (0.0, 1.21), (0.06, 1.12), (0.115, 1.035), (0.15, 0.985)]
        for front in (True, False):
            for (x0, z0), (x1, z1) in zip(pts, pts[1:]):
                e = -0.006 if front else 0.006
                b.patch([V((x, surf_y(T, x, z, front) + e, z + dz)) for x, z, dz in ((x0, z0, -0.016), (x0, z0, 0.016), (x1, z1, 0.016), (x1, z1, -0.016))], w_torso, strap, facing=-Y if front else Y)
    return f

def glasses(col="1b1b1f"):
    def f(b, P, T):
        y = surf_y(HEAD, 0.034, 1.632) - 0.012
        for sx in (-1, 1):
            cx = sx * 0.034; n = 10
            ring = lambda r: [V((cx + r * 1.15 * math.cos(2 * math.pi * k / n), y, 1.632 + r * 0.85 * math.sin(2 * math.pi * k / n))) for k in range(n)]
            o, i = ring(0.0215), ring(0.0175)
            for k in range(n): b.patch([o[k], o[(k + 1) % n], i[(k + 1) % n], i[k]], "Head", col)
            b.patch([V((sx * 0.058, y, 1.630)), V((sx * 0.058, y, 1.638)), V((sx * 0.086, 0.01, 1.640)), V((sx * 0.086, 0.01, 1.632))], "Head", col, facing=X * sx)
        b.patch([V((-0.011, y, 1.634)), V((0.011, y, 1.634)), V((0.011, y, 1.640)), V((-0.011, y, 1.640))], "Head", col)
    return f
