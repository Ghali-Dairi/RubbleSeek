"""Pose solver (FK deltas in rest-frame armature axes + analytic 2-bone IK for legs and arms) and the clips of DESIGN.md §5.
Axes: X = character's left, -Y = forward, Z = up. A rotation list [(axis, deg), ...] is applied in order about the fixed
armature axes ('tw' = about the bone's own rest direction). Feet: (dx, y, lift, pitch, yaw, toe, knee_out): y/lift in metres,
pitch > 0 = heel up (pivot on the ball), < 0 = toes up (pivot on the heel) so soles never go below z = 0."""
import math
from mathutils import Vector as V, Matrix, Quaternion
from build_characters_lib import ANKLE_H, BALL_Y, HEEL_Y, sst, X, Y, Z

FPS = 30
FK = ["Hips", "Spine", "Chest", "Neck", "Head"] + [s + n for s in ("Left", "Right") for n in ("Shoulder", "UpperArm", "LowerArm", "Hand", "UpperLeg", "LowerLeg", "Foot", "Toes")]
SIDE = {"L": ("Left", 1), "R": ("Right", -1)}

def rseq(seq, d=None):
    M = Matrix.Identity(3)
    for ax, deg in seq:
        M = Matrix.Rotation(math.radians(deg), 3, {"x": X, "y": Y, "z": Z}.get(ax, d)) @ M
    return M

def ik2(root, T, L1, L2, pole, a0, f0):
    d = T - root; dist = d.length; mx = (L1 + L2) * 0.999; stretch = dist / (L1 + L2)
    if dist > mx: d = d * (mx / dist); dist = mx
    dn = d / dist; ca = max(-1.0, min(1.0, (L1 * L1 + dist * dist - L2 * L2) / (2 * L1 * dist))); sa = math.sqrt(1 - ca * ca)
    perp = pole - dn * pole.dot(dn); perp.normalize()
    a1 = dn * ca + perp * sa; a2 = (root + d - (root + a1 * L1)).normalized()
    f1 = (perp - a1 * perp.dot(a1)).normalized(); N = a1.cross(f1); f2 = N.cross(a2)
    fr = lambda a, f: Matrix((a.cross(f), f, a)).transposed()
    F0 = fr(a0, f0)
    return fr(a1, f1) @ F0.transposed(), fr(a2, f2) @ F0.transposed(), stretch

class Rig:
    def __init__(self, arm, s):
        self.arm, self.s = arm, s
        self.B = {b.name: b.matrix_local.to_3x3() for b in arm.data.bones}
        self.h = {b.name: b.head_local.copy() for b in arm.data.bones}
        self.par = {b.name: (b.parent.name if b.parent else None) for b in arm.data.bones}
        self.stretch = 0.0
    def torso(self, c):
        A = {"Root": Matrix.Identity(3)}; pos = {"Root": V()}
        for b in ("Hips", "Spine", "Chest", "Neck", "Head", "LeftShoulder", "RightShoulder", "LeftUpperArm", "RightUpperArm", "LeftUpperLeg", "RightUpperLeg"):
            p = self.par[b]; A[b] = A[p] @ c["D"][b].to_matrix(); pos[b] = pos[p] + A[p] @ (self.h[b] - self.h[p])
            if b == "Hips": pos[b] = self.h[b] + c["hip"]
        return A, pos
    def canon(self, spec):
        s = self.s; c = {"hip": V(spec.get("hip", (0, 0, 0))) * s, "D": {}, "feet": {}, "hands": {}}
        if "hip_z" in spec: c["hip"].z = spec["hip_z"] - self.h["Hips"].z
        rot = spec.get("rot", {})
        for b in FK: c["D"][b] = rseq(rot.get(b, []), self.B[b].col[1].normalized()).to_quaternion()
        for sd, f in spec.get("feet", {}).items():
            f = list(f) + [0, 0, 0, 0, 0, 1, 0][len(f):]; c["feet"][sd] = V(f)
        A, pos = self.torso(c)
        for sd, h in spec.get("hands", {}).items():           # resolved to armature space so key poses blend in world space
            rel = h.get("rel", "chest"); p = V(h["p"]) * s
            if "z" in h: p.z = h["z"]
            R = rseq(h.get("rot", [])); pole = V(h.get("pole", (SIDE[sd][1] * 0.5, 0.8, -0.4)))
            if rel != "world":
                b = {"chest": "Chest", "hips": "Hips", "head": "Head"}[rel]
                p = pos[b] + A[b] @ (p - self.h[b]); R = A[b] @ R; pole = A[b] @ pole
            c["hands"][sd] = (p, R.to_quaternion(), pole)
        return c
    def solve(self, c):
        s = self.s; A, pos = self.torso(c); D = {b: q.to_matrix() for b, q in c["D"].items()}
        for sd, (S, sg) in SIDE.items():
            up, lo, ft, to = S + "UpperLeg", S + "LowerLeg", S + "Foot", S + "Toes"
            if sd in c["feet"]:
                dx, y, lift, pitch, yaw, toe, kout = c["feet"][sd]
                Af = Matrix.Rotation(math.radians(yaw * sg), 3, "Z") @ Matrix.Rotation(math.radians(pitch), 3, "X")
                # heel up: the foot turns about the toe joint (toes stay flat on the ground); toes up: about the back of the heel
                piv = V((0, BALL_Y * s, (0.02 - ANKLE_H) * s)) if pitch > 0 else V((0, HEEL_Y * s, -ANKLE_H * s))
                T = V((self.h[ft].x + dx * s * sg, y + piv.y, max(0.0, lift) + piv.z + ANKLE_H * s)) - Af @ piv
                net = math.radians(pitch - max(pitch, 0.0) * toe)       # keep heel, ball and toe tip on or above the ground
                zj = (T + Af @ V((0, BALL_Y * s, (0.02 - ANKLE_H) * s))).z - 0.02 * s * math.cos(net)
                T.z -= min(0.0, (T + Af @ V((0, 0.072 * s, -ANKLE_H * s))).z, zj, zj - 0.088 * s * math.sin(net))
                A1, A2, st = ik2(pos[up], T, (self.h[lo] - self.h[up]).length, (self.h[ft] - self.h[lo]).length, A["Hips"] @ V((sg * kout, -1, 0.12)), -Z, -Y)
                self.stretch = max(self.stretch, st)
                D[up] = A["Hips"].transposed() @ A1; D[lo] = A1.transposed() @ A2; D[ft] = A2.transposed() @ Af
                D[to] = Matrix.Rotation(math.radians(-max(pitch, 0.0) * toe), 3, "X")
            ua, la, hd = S + "UpperArm", S + "LowerArm", S + "Hand"
            if sd in c["hands"]:
                p, q, pole = c["hands"][sd]
                A1, A2, st = ik2(pos[ua], p, (self.h[la] - self.h[ua]).length, (self.h[hd] - self.h[la]).length, pole, X * sg, Y)
                D[ua] = A[S + "Shoulder"].transposed() @ A1; D[la] = A1.transposed() @ A2; D[hd] = A2.transposed() @ q.to_matrix()
        out = {b: (self.B[b].transposed() @ D[b] @ self.B[b]).to_quaternion() for b in FK}
        return out, self.B["Hips"].transposed() @ c["hip"]

def mix(cs, ws):
    """Weighted blend of canonical poses (weights sum to 1; used for Catmull-Rom between key poses)."""
    def qm(qs):
        acc = Quaternion((0, 0, 0, 0))
        for q, w in zip(qs, ws): acc = acc + (q if q.dot(qs[0]) >= 0 else -q) * w
        return acc.normalized()
    vm = lambda vs: sum((v * w for v, w in zip(vs, ws)), vs[0] * 0)
    out = {"hip": vm([c["hip"] for c in cs]), "D": {b: qm([c["D"][b] for c in cs]) for b in FK}, "feet": {}, "hands": {}}
    for sd in cs[0]["feet"]: out["feet"][sd] = vm([c["feet"][sd] for c in cs])
    for sd in cs[0]["hands"]: out["hands"][sd] = (vm([c["hands"][sd][0] for c in cs]), qm([c["hands"][sd][1] for c in cs]), vm([c["hands"][sd][2] for c in cs]))
    return out

def spline(keys, t):
    """Catmull-Rom through [(time, canon)] with clamped ends."""
    ts = [k[0] for k in keys]; i = max(0, max(j for j in range(len(ts)) if ts[j] <= t + 1e-9)); i = min(i, len(ts) - 2)
    u = (t - ts[i]) / (ts[i + 1] - ts[i]); u = u * u * (3 - 2 * u) * 0.5 + u * 0.5        # half eased: soft stops, no robot holds
    P = [keys[max(i - 1, 0)][1], keys[i][1], keys[i + 1][1], keys[min(i + 2, len(keys) - 1)][1]]
    w = [0.5 * (-u + 2 * u * u - u ** 3), 0.5 * (2 - 5 * u * u + 3 * u ** 3), 0.5 * (u + 4 * u * u - 3 * u ** 3), 0.5 * (-u * u + u ** 3)]
    return mix(P, w)

# ------------------------------------------------------------------ pose pieces
S2 = lambda u, k=1, ph=0.0: math.sin(2 * math.pi * (k * u + ph))
C2 = lambda u, k=1, ph=0.0: math.cos(2 * math.pi * (k * u + ph))
def hold(x=-0.13, y=-0.36, z=1.25, tilt=-24, rel="chest", yaw=0):
    return dict(p=(x, y, z), rot=[("z", 90), ("y", 180), ("x", tilt), ("z", yaw)], pole=(-0.75, 0.45, -0.55), rel=rel)
def hang(sd, dx=0.0, dy=0.0, dz=0.0):
    sg = SIDE[sd][1]; return dict(p=(sg * (0.246 + dx), -0.035 + dy, 0.885 + dz), rot=[("y", sg * 78), ("z", sg * -12)], pole=(sg * 0.25, 1, 0.1))
def stand(yaw=9, dx=0.0): return {"L": (dx, 0, 0, 0, yaw), "R": (dx, 0, 0, 0, yaw)}
def look(pitch, yaw=0.0, roll=0.0): return {"Neck": [("x", pitch * 0.35), ("z", yaw * 0.35)], "Head": [("x", pitch * 0.65), ("z", yaw * 0.65), ("y", roll)]}

def gait(u, v, T, duty, lift, strike=-22, off=48, kick=0.0, dx=0.0, yaw=5, ybias=0.02, rise=0.55):
    out = {}; half = v * T * duty / 2
    for sd, o in (("L", 0.0), ("R", 0.5)):
        ph = (u + o) % 1.0
        if ph < duty:
            a = ph / duty; y = -half + 2 * half * a; pitch = strike * (1 - sst(0, 0.18, a)) + off * sst(rise, 1.0, a) ** 1.4; lz = 0.0; toe = 1.0
        else:
            w = (ph - duty) / (1 - duty); m = v * T * (1 - duty)
            y = (2 * w ** 3 - 3 * w * w + 1) * half + (w ** 3 - 2 * w * w + w) * m + (-2 * w ** 3 + 3 * w * w) * -half + (w ** 3 - w * w) * m
            pitch = off * (1 - sst(0, 0.55, w)) + strike * sst(0.5, 1.0, w) + kick * math.sin(math.pi * w) ** 2
            lz = lift * math.sin(math.pi * w) ** 1.3; toe = 1 - sst(0.05, 0.5, w)
        out[sd] = (dx, y + ybias, lz, pitch, yaw, toe, 0.0)
    return out

# ------------------------------------------------------------------ clips: f(u, C) -> spec, u = phase 0..1 (loops) ; C: s, drop
def idle(u, C):
    br = S2(u, 1, 0.1)
    rot = {"Hips": [("y", 1.2 * S2(u))], "Spine": [("x", 2), ("y", -1.4 * S2(u))], "Chest": [("x", 1.5 - 1.3 * br)],
           "LeftShoulder": [("y", -1.6 * br)], "RightShoulder": [("y", 1.6 * br)], **look(31 + 1.5 * S2(u, 2, 0.2), -9 + 2.0 * S2(u, 1, 0.3), 1.5 * S2(u))}
    return dict(hip=(0.014 * S2(u), 0.004 * S2(u, 2), -0.014 + 0.003 * C2(u, 2)), rot=rot, feet=stand(),
                hands={"R": hold(z=1.25 + 0.004 * S2(u, 2, 0.4), x=-0.13 + 0.004 * S2(u)), "L": hang("L", dy=0.01 * S2(u, 1, 0.2))})

def stand_idle(u, C):
    br = S2(u, 2, 0.1); sh = S2(u)
    rot = {"Hips": [("y", 2.2 * sh), ("z", 2 * S2(u, 1, 0.2))], "Spine": [("x", 1.5), ("y", -2.4 * sh)], "Chest": [("x", -1.2 * br), ("z", 3 * S2(u, 1, 0.3))],
           "LeftShoulder": [("y", -1.5 * br)], "RightShoulder": [("y", 1.5 * br)], **look(4 + 3 * S2(u, 2), 24 * S2(u, 1, 0.05) + 7 * S2(u, 2, 0.3), 2 * sh)}
    return dict(hip=(0.024 * sh, 0.004 * S2(u, 2), -0.012 + 0.004 * C2(u, 2)), rot=rot, feet=stand(11),
                hands={"L": hang("L", dy=0.012 * S2(u, 1, 0.2)), "R": hang("R", dy=0.012 * S2(u, 1, 0.6))})

def walk(u, C):
    c, s1 = C2(u), S2(u, 1, -0.06)
    rot = {"Hips": [("z", -7 * c), ("y", -2.6 * s1), ("x", 3)], "Spine": [("x", 4), ("z", 5.5 * c), ("y", 2.4 * s1)], "Chest": [("z", 5.5 * c), ("x", 1)],
           "LeftUpperArm": [("y", 79), ("x", 23 * C2(u, 1, 0.04)), ("z", -4)], "LeftLowerArm": [("z", -(20 - 14 * C2(u, 1, 0.06)))], "LeftHand": [("y", 8)],
           **look(22 + 1.5 * C2(u, 2, 0.1), -4 * c - 6 + 2 * S2(u), -1.5 * s1)}
    hz = -C["drop"] + 0.020 * C2(u, 2, -0.31)
    return dict(hip=(0.020 * s1, 0.006 * S2(u, 2, 0.1), hz), rot=rot, feet=gait(u, 1.4, 1.0, 0.60, 0.07, strike=-24, off=64, ybias=0.10, rise=0.42),
                hands={"R": hold(x=-0.13 + 0.008 * s1, y=-0.37, z=1.235 + hz * 0.55 + 0.004 * C2(u, 2, -0.2), rel="world", tilt=-26)})

def jog(u, C):
    c, s1 = C2(u), S2(u, 1, -0.04)
    rot = {"Hips": [("z", -8 * c), ("y", -3 * s1), ("x", 7)], "Spine": [("x", 8), ("z", 8 * c), ("y", 2.5 * s1)], "Chest": [("z", 7 * c), ("x", 3)],
           "LeftUpperArm": [("y", 76), ("x", 36 * C2(u, 1, 0.03) - 6), ("z", -6)], "LeftLowerArm": [("z", -(88 - 12 * C2(u, 1, 0.05)))], "LeftHand": [("y", 10)],
           **look(-6 + 2 * C2(u, 2), -5 * c, 0)}
    hz = -C["drop"] - 0.032 * C2(u, 2, -0.19)
    return dict(hip=(0.014 * s1, 0.0, hz), rot=rot, feet=gait(u, 2.8, 0.7, 0.38, 0.17, strike=-10, off=58, kick=38, ybias=0.05),
                hands={"R": hold(x=-0.15, y=-0.25, z=1.15 + 0.012 * C2(u, 2, -0.3), tilt=-12)})

def crouch_idle(u, C):
    sw = S2(u)
    rot = {"Hips": [("x", 24)], "Spine": [("x", 16), ("z", -4 * sw)], "Chest": [("x", 8 - 1.2 * S2(u, 1, 0.1))], **look(8 + 2 * S2(u, 2), -10 - 8 * sw, 0)}
    f = lambda: (0.05, 0.0, 0, 30, 20, 1, 0.45)
    return dict(hip=(0.008 * sw, 0.12, -0.50 + 0.005 * C2(u, 2)), rot=rot, feet={"L": f(), "R": f()},
                hands={"R": hold(x=-0.13 - 0.05 * sw, y=-0.44, z=0.34 + 0.01 * C2(u, 2), rel="world", tilt=-8, yaw=-8 * sw),
                       "L": dict(p=(0.215, -0.30, 0.50), rot=[("z", -80), ("x", 20)], pole=(0.9, 0.4, 0.2), rel="world")})

def crouch_walk(u, C):
    c, s1 = C2(u), S2(u, 1, -0.06)
    rot = {"Hips": [("z", -6 * c), ("y", -2 * s1), ("x", 16)], "Spine": [("x", 13), ("z", 5 * c)], "Chest": [("x", 7), ("z", 4 * c)],
           "LeftUpperArm": [("y", 62), ("x", -14 + 12 * c), ("z", -8)], "LeftLowerArm": [("z", -(58 - 8 * c))], **look(4, -8 - 4 * c, 0)}
    hz = -0.25 - C["drop"] + 0.014 * C2(u, 2, -0.33)
    g = gait(u, 0.7, 1.2, 0.66, 0.055, strike=-10, off=30, dx=0.02, yaw=9)
    return dict(hip=(0.022 * s1, 0.03, hz), rot=rot, feet={k: v[:6] + (0.2,) for k, v in g.items()},
                hands={"R": hold(x=-0.14 + 0.02 * s1, y=-0.47, z=0.66 + 0.006 * C2(u, 2), rel="world", tilt=-10)})

def seated(C, lean=6.0, feet_y=-0.40):
    s = C["s"]; f = lambda d: (0.012, (feet_y + d) * s, 0, 0, 6, 1, 0.05)
    return dict(hip_z=0.45 + 0.098 * s, rot={"Hips": [("x", lean * 0.4)], "Spine": [("x", lean * 0.9)], "Chest": [("x", lean * 0.6)]}, feet={"L": f(0.02), "R": f(-0.03)})
DESK = 0.74 + 0.022
def sit_write(u, C):
    p = seated(C, 9.0); line = sst(0.0, 0.78, u) - sst(0.80, 1.0, u); wr = sst(0.02, 0.08, u) * (1 - sst(0.74, 0.80, u))
    p["rot"].update(look(40 + 2 * S2(u, 2), -10 + 9 * line, 2)); p["rot"]["Chest"] += [("z", -3 + 3 * line)]
    p["hands"] = {"R": dict(p=(-0.05 - 0.10 * line + 0.005 * wr * S2(u, 11), -0.36 + 0.004 * wr * C2(u, 11) + 0.003 * S2(u, 3), 0), z=DESK + 0.012, rot=[("z", 112), ("y", -28)], pole=(-0.8, 0.3, -0.5), rel="world"),
                  "L": dict(p=(0.15, -0.39, 0), z=DESK, rot=[("z", -118)], pole=(0.8, 0.3, -0.5), rel="world")}
    return p

def sit_nervous(u, C):
    up = sst(0.52, 0.58, u) * (1 - sst(0.70, 0.78, u)); p = seated(C, 8.0 - 6 * up, -0.37)
    p["rot"].update(look(44 - 50 * up + 2 * S2(u, 3), 4 - 22 * up * (1 - 2 * sst(0.62, 0.66, u)), 0))
    p["rot"]["LeftShoulder"] = [("y", -5 + 3 * up)]; p["rot"]["RightShoulder"] = [("y", 5 - 3 * up)]
    tap = max(0.0, S2(u, 12)) * (1 - up); f = list(p["feet"]["R"]); f[3] = 9 * tap; p["feet"]["R"] = tuple(f)
    lap = 0.45 + 0.20 * C["s"]
    p["hands"] = {"R": dict(p=(-0.045 + 0.004 * S2(u, 6), -0.235 + 0.02 * up, 0), z=lap + 0.006 * S2(u, 2), rot=[("z", 80), ("y", 150), ("x", -30)], pole=(-0.9, 0.3, -0.2), rel="world"),
                  "L": dict(p=(0.06, -0.225 + 0.02 * up, 0), z=lap - 0.01, rot=[("z", -75), ("y", -140), ("x", -25)], pole=(0.9, 0.3, -0.2), rel="world")}
    return p

def one_shot(keys):
    return lambda rig, C: [(t, rig.canon(k(C) if callable(k) else k)) for t, k in keys]

def upd(base, **kw):
    out = dict(base); out["rot"] = dict(base.get("rot", {})); out["hands"] = dict(base.get("hands", {})); out["feet"] = dict(base.get("feet", {}))
    for k, v in kw.items():
        if k in ("rot", "hands", "feet"): out[k].update(v)
        else: out[k] = v
    return out

def mark_keys(C):
    I = idle(0, C); bx, by, bz = -0.085, -0.415, 1.345                      # left wrist when its fingertips are over MARK
    over = dict(p=(bx, by, bz), rot=[("z", -150), ("x", -12)], pole=(0.8, 0.5, -0.3))
    press = dict(over, p=(bx, by, bz - 0.024))
    plant = dict(p=(0.27, -0.44, 0), z=0.46, rot=[("z", -90), ("y", 90)], pole=(0.8, 0.6, 0.2), rel="world")
    bend = {"Hips": [("x", 24)], "Spine": [("x", 20), ("z", 10)], "Chest": [("x", 9), ("z", 8)], **look(22, 30, 0)}
    K4 = upd(I, hip=(0.03, 0.07, -0.17), rot=bend, hands={"L": plant, "R": hold(x=-0.16, y=-0.30, z=1.31, tilt=-10)})
    K5 = upd(K4, hands={"L": dict(plant, z=0.41), "R": hold(x=-0.16, y=-0.30, z=1.31, tilt=-10)})
    return [(0, I), (0.27, upd(I, hands={"L": over})), (0.38, upd(I, hands={"L": press, "R": hold(z=1.242)})), (0.50, upd(I, hands={"L": over})),
            (0.84, K4), (0.96, K5), (1.2, I)]

def celebrate_keys(C):
    I = idle(0, C); fist = lambda x, y, z, a=-90: dict(p=(x, y, z), rot=[("y", a), ("z", 150)], pole=(0.9, 0.3, -0.5))
    tip = {"L": (0, 0, 0, 20, 9), "R": (0, 0, 0, 20, 9)}
    return [(0, I),
            (0.24, upd(I, hip=(0, 0.01, -0.075), rot={"Spine": [("x", 7)], **look(26, -4)}, hands={"L": fist(0.21, -0.16, 1.04, -35), "R": hold(x=-0.16, y=-0.33, z=1.20)})),
            (0.52, upd(I, hip=(0, -0.01, 0.035), feet=tip, rot={"Spine": [("x", -3)], "Chest": [("x", -7)], "LeftShoulder": [("y", -10)], **look(-24, 6)}, hands={"L": fist(0.25, -0.07, 1.70), "R": hold(x=-0.20, y=-0.30, z=1.14, tilt=-14)})),
            (0.80, upd(I, hip=(0, 0, -0.03), rot={"Chest": [("x", -3)], **look(-14, 4)}, hands={"L": fist(0.24, -0.15, 1.50), "R": hold(x=-0.19, y=-0.31, z=1.16, tilt=-16)})),
            (1.02, upd(I, hip=(0, 0, 0.012), rot={"Chest": [("x", -6)], "LeftShoulder": [("y", -8)], **look(-18, 0)}, hands={"L": fist(0.25, -0.09, 1.66), "R": hold(x=-0.18, y=-0.32, z=1.17, tilt=-18)})),
            (1.42, upd(I, hip=(0, 0, -0.02), rot=look(8, -3), hands={"L": fist(0.24, -0.10, 1.10, -30), "R": hold(z=1.23)})), (1.8, I)]

def inspect_keys(C):
    I = idle(0, C)
    def low(dx, yw):
        return upd(I, hip=(0, 0.13, -0.12), rot={"Hips": [("x", 40)], "Spine": [("x", 24)], "Chest": [("x", 10), ("z", yw)], **look(-22, yw, 0)},
                   hands={"R": hold(x=-0.15 + dx, y=-0.56, z=0.60, rel="world", tilt=-4), "L": dict(p=(0.20, -0.17, 0.60), rot=[("z", -85), ("x", 30)], pole=(0.9, 0.5, 0.1), rel="world")})
    return [(0, I), (0.62, low(0.0, 0)), (1.0, low(-0.07, -9)), (1.36, low(0.05, 7)), (2.0, I)]

def caught_keys(C):
    N = sit_nervous(0, C); P = seated(C, 2.0, -0.37)
    def opened(z, sh):
        o = upd(P, rot={**look(-10, 0, 0), "LeftShoulder": [("y", -sh)], "RightShoulder": [("y", sh)]})
        o["hands"] = {"R": dict(p=(-0.23, -0.33, 0), z=z, rot=[("y", 90), ("z", 90), ("x", -32)], pole=(-0.7, 0.4, -0.6), rel="world"),
                      "L": dict(p=(0.23, -0.33, 0), z=z, rot=[("y", -90), ("z", -90), ("x", -32)], pole=(0.7, 0.4, -0.6), rel="world")}
        return o
    return [(0, N), (0.22, upd(N, rot=look(-6, 0, 0))), (0.55, opened(0.93, 9)), (1.10, opened(0.91, 6)), (1.6, N)]

CLIPS = [  # name, seconds, loop, speed m/s, kind, fn
    ("Idle", 3.0, True, 0, "loop", idle), ("Walk", 1.0, True, 1.4, "gait", walk), ("Jog", 0.7, True, 2.8, "gait", jog),
    ("CrouchIdle", 3.0, True, 0, "loop", crouch_idle), ("CrouchWalk", 1.2, True, 0.7, "gait", crouch_walk),
    ("Mark", 1.2, False, 0, "keys", mark_keys), ("Celebrate", 1.8, False, 0, "keys", celebrate_keys), ("Inspect", 2.0, False, 0, "keys", inspect_keys),
    ("StandIdle", 4.0, True, 0, "loop", stand_idle), ("SitWrite", 4.0, True, 0, "loop", sit_write), ("SitNervous", 4.0, True, 0, "loop", sit_nervous),
    ("SitCaught", 1.6, False, 0, "keys", caught_keys),
]
SEEKER_CLIPS = ["Idle", "Walk", "Jog", "CrouchIdle", "CrouchWalk", "Mark", "Celebrate", "Inspect"]

def bake_clip(rig, name, secs, loop, kind, fn):
    """Returns (frames list of (quats, hiploc), info). Gait clips lower the hips just enough for both legs to reach."""
    n = round(secs * FPS); C = {"s": rig.s, "drop": 0.0}
    def run():
        rig.stretch = 0.0; keys = [(t, rig.canon(k)) for t, k in fn(C)] if kind == "keys" else None
        return [rig.solve(spline(keys, f / FPS) if keys else rig.canon(fn((f % n) / n if loop else f / n, C))) for f in range(n + 1)]
    fr = run()
    while kind == "gait" and rig.stretch > 0.992 and C["drop"] < 0.2:
        C["drop"] += 0.004; fr = run()
    return fr, {"drop": round(C["drop"], 3), "stretch": round(rig.stretch, 3)}
