"""Ground (60 x 60 m), mountain ring and the two sky panoramas of the rescue site.
  Blender -b --factory-startup -P build_rescue_ground.py -- [ground] [mountains] [sky]
Textures are painted with numpy from CC0 tiles; the sky gradient is a Cycles render of Blender's sky model."""
import bpy, bmesh, math, os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from build_rescue_common import *
import numpy as np

pi = math.pi
N = 2048


def up2(a, n):
    """Bilinear resample of a 2-D array to n x n (wraps)."""
    k = a.shape[0]; x = np.arange(n) * k / n; i = np.floor(x).astype(int); f = (x - i).astype(np.float32)
    f = f * f * (3 - 2 * f); i1 = (i + 1) % k
    r = a[i] * (1 - f)[:, None] + a[i1] * f[:, None]
    return r[:, i] * (1 - f)[None, :] + r[:, i1] * f[None, :]


def fbm(n, base, octaves, seed, gain=0.5):
    rs = np.random.RandomState(seed); out = np.zeros((n, n), dtype=np.float32); amp = 1.0; tot = 0.0
    for o in range(octaves):
        k = min(n, base * 2 ** o); out += amp * up2(rs.rand(k, k).astype(np.float32), n); tot += amp; amp *= gain
    return out / tot


def sstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def dist_poly(X, Z, pts):
    d = np.full(X.shape, 1e9, dtype=np.float32)
    for (ax, az), (bx, bz) in zip(pts, pts[1:]):
        vx, vz = bx - ax, bz - az; L2 = vx * vx + vz * vz
        t = np.clip(((X - ax) * vx + (Z - az) * vz) / L2, 0, 1)
        d = np.minimum(d, np.hypot(X - ax - t * vx, Z - az - t * vz))
    return d


def tile(path, px, n=N, roll=(0, 0), flip=False):
    a = srgb2lin(load_rgb(path, px))
    if flip: a = a.transpose(1, 0, 2)[::-1]
    a = np.roll(a, roll, axis=(0, 1)); r = -(-n // px)
    return np.tile(a, (r, r, 1))[:n, :n]


def ground():
    reset()
    g = np.linspace(-30 + 30 / N, 30 - 30 / N, N, dtype=np.float32)
    X, Y = np.meshgrid(g, g)                     # image row 0 = Blender y -30 = game z +30
    Z = -Y
    src = os.path.join(SRC, "dry_ground_rocks_diff_1k.jpg"); trail = os.path.join(SRC, "rocky_trail_diff_1k.jpg"); dirt = os.path.join(SRC, "dirt_floor_diff_1k.jpg")
    n1, n2, n3 = fbm(N, 4, 6, 1), fbm(N, 9, 5, 2), fbm(N, 64, 4, 3)
    a = tile(src, 256); b = tile(src, 205, roll=(77, 31), flip=True)
    base = a * n2[..., None] + b * (1 - n2[..., None])
    base = base / base.mean(axis=(0, 1)) * np.array(DUST, dtype=np.float32)
    rough = tile(trail, 256, roll=(40, 90)); rough = rough / rough.mean(axis=(0, 1)) * np.array((0.27, 0.22, 0.16), dtype=np.float32)
    packed = tile(dirt, 256, roll=(10, 60)); packed = packed / packed.mean(axis=(0, 1)) * np.array((0.42, 0.34, 0.25), dtype=np.float32)
    cx = 0.6 * np.sin(Z / 9.0) + 0.3 * np.sin(Z / 3.7)                         # street centre line (meanders a little)
    street = 1 - sstep(2.6, 4.6, np.abs(X - cx) + (n1 - 0.5) * 2.5)
    street = np.maximum(street, 1 - sstep(0.75, 1.15, np.hypot((X - 0.5) / 12.0, (Z + 19.5) / 7.5) + (n1 - 0.5) * 0.3))   # camp ground
    street *= sstep(-29.5, -24, Z) * (1 - sstep(27, 29.5, Z))
    out = sstep(9.0, 15.0, np.abs(X) + (n1 - 0.5) * 6)                         # behind the houses: rougher, stonier
    col = base * (1 - out[..., None]) + rough * out[..., None]
    col = col * (1 - 0.8 * street[..., None]) + packed * 0.8 * street[..., None]
    grass = sstep(0.56, 0.7, fbm(N, 7, 5, 9)) * out * 0.5                      # dry scrub tint away from the street
    col = col * (1 - grass[..., None]) + np.array((0.20, 0.19, 0.10), dtype=np.float32) * grass[..., None]
    # tyre tracks: along the street, turning into the camp towards the pickup
    zs = np.linspace(26, -12, 60); line = [(0.6 * math.sin(z / 9.0) + 0.3 * math.sin(z / 3.7) + 0.5, z) for z in zs]
    turn = [(line[-1][0] + (5.6 - line[-1][0]) * sstep(0, 1, np.float32(t)) , -12 - 8.5 * t) for t in np.linspace(0.08, 1, 14)]
    path = line + [(float(x), float(z)) for x, z in turn]
    d = dist_poly(X, Z, path)
    for off in (0.78,):
        tr = np.exp(-((np.abs(d - off)) / 0.16) ** 2) * (0.55 + 0.45 * sstep(0.35, 0.6, n3)) * (0.6 + 0.4 * n2)
        tread = 0.5 + 0.5 * np.sin((Z * 0.94 + X * 0.3) * 2 * pi / 0.09)
        col *= (1 - 0.30 * tr * (0.7 + 0.3 * tread))[..., None]
        edge = np.exp(-((np.abs(d - off) - 0.26) / 0.08) ** 2) * 0.10
        col *= (1 + edge)[..., None]
    foot = np.exp(-(dist_poly(X, Z, [(-3.5, -20.0), (-1.5, -15.0), (-0.8, -8.0), (-1.2, 4.0), (-0.6, 15.0), (0.5, 24.0)]) / 0.45) ** 2) * (0.5 + 0.5 * n3)
    col *= (1 + 0.12 * foot)[..., None]                                        # trodden footpath, lighter
    for (sx, sz, r) in ((1.2, -6.8, 4.3), (-5.6, 1.6, 4.3), (5.4, 8.2, 4.3), (-4.6, 14.8, 5.4), (3.2, 21.5, 5.4), (-9.5, 3.0, 7.0), (9.6, -2.5, 7.5)):
        halo = (1 - sstep(0.55, 1.25, np.hypot(X - sx, Z - sz) / r + (n2 - 0.5) * 0.5)) * 0.45       # pale debris dust around collapses
        col = col * (1 - halo[..., None]) + np.array((0.40, 0.36, 0.30), dtype=np.float32) * halo[..., None] * (0.8 + 0.4 * n3[..., None])
    col *= (0.86 + 0.28 * n1[..., None]) * (0.92 + 0.16 * n3[..., None])
    col *= (1 - 0.25 * sstep(24, 30, np.maximum(np.abs(X), np.abs(Z))))[..., None]
    base_path = os.path.join(TEXDIR, "ground_site_base.jpg"); save_jpg(col, base_path, 74)
    det = srgb2lin(load_rgb(src, 512)); lum = det @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    low = np.stack([up2(det[..., c].reshape(16, 32, 16, 32).mean(axis=(1, 3)), 512) for c in range(3)], axis=-1)
    dd = np.clip(0.5 * (det / np.maximum(low, 1e-4)) ** 0.8, 0, 1)        # high-pass: only the grain, so the 2.5 m tiling does not show
    save_jpg(dd, os.path.join(RES, "ground_detail.jpg"), 84, srgb=False)
    save_jpg(load_rgb(os.path.join(SRC, "dry_ground_rocks_nor_1k.jpg"), 512), os.path.join(RES, "ground_detail_nor.jpg"), 86, srgb=False)
    # mesh: flat where things stand, bumps only upward and only away from the street, a low berm on the rim
    bm = bmesh.new(); n = 48; hn = fbm(n + 1, 5, 4, 21)
    vs = [[None] * (n + 1) for _ in range(n + 1)]; uvl = bm.loops.layers.uv.new("atlas")
    for j in range(n + 1):
        for i in range(n + 1):
            x, y = -30 + 60 * i / n, -30 + 60 * j / n; m = max(abs(x), abs(y))
            far = min(1.0, max(0.0, (abs(x) - 11.0) / 9.0)); rim = min(1.0, max(0.0, (m - 27.2) / 2.8))
            vs[j][i] = bm.verts.new((x, y, 0.10 * far * max(0.0, hn[j, i] - 0.45) * 2 * (1 - rim) + rim * rim * (0.9 + 1.6 * hn[j, i])))
    for j in range(n):
        for i in range(n):
            f = bm.faces.new((vs[j][i], vs[j][i + 1], vs[j + 1][i + 1], vs[j + 1][i]))
            for l in f.loops: l[uvl].uv = ((l.vert.co.x + 30) / 60, (l.vert.co.y + 30) / 60)
    ob = new_obj(bm, "ground_site", (), uv=False, normals=False)
    ob.data.materials.append(final_mat("ground_site", base_path, os.path.join(RES, "ground_detail_nor.jpg"), rough=0.95, nor_scale=24.0))
    ob.data.polygons.foreach_set("use_smooth", [True] * len(ob.data.polygons))
    rec = record(ob, "ground", "mesh (or a plane at y = 0: flat inside |x| < 11 m)", {"detail": {"albedo": "ground_detail.jpg (multiply x2, tile every 2.5 m)", "normal": "ground_detail_nor.jpg (in the GLB, KHR_texture_transform x24)"}})
    rec["texture"] = {"base": N, "normal": 512}
    export_glb([ob], "ground_site"); rec["bytes"] = os.path.getsize(os.path.join(RES, "ground_site.glb"))
    print("ASSET ground_site", rec["triangles"], rec["bytes"] // 1024, "KB", flush=True)
    save_part("ground")


def mountains():
    reset(); rnd = random.Random(8)
    W, H = 1024, 256
    n1 = fbm(1024, 8, 6, 31)[:H]; n2 = fbm(1024, 48, 4, 32)[:H]; strat = fbm(1024, 4, 3, 33)[:H]
    v = np.linspace(0, 1, H, dtype=np.float32)[:, None] * np.ones((1, W), dtype=np.float32)
    haze = np.array((0.15, 0.15, 0.23), dtype=np.float32); rock = np.array((0.085, 0.065, 0.06), dtype=np.float32); glow = np.array((0.36, 0.20, 0.17), dtype=np.float32)
    img = np.zeros((H, W, 3), dtype=np.float32)
    for k, (hz, gl) in enumerate(((0.0, 0.0), (0.35, 0.08), (0.6, 0.25), (0.8, 0.5))):    # band 0 = plain, 1..3 = ridges near -> far
        lo, hi = k / 4, (k + 1) / 4; t = np.clip((v - lo) / (hi - lo), 0, 1)
        if k == 0:
            c = np.array(DUST, dtype=np.float32) * 0.36 * (0.85 + 0.3 * fbm(1024, 3, 2, 35)[:H, :, None]); c = c * (1 - 0.35 * t[..., None]) + haze * 0.35 * t[..., None]
        else:
            streak = 0.85 + (n2 - 0.5) * 0.5 + (strat - 0.5) * 0.6
            c = rock * streak[..., None] * (0.7 + 0.5 * t[..., None])
            c = c * (1 - gl * sstep(0.45, 1.0, t)[..., None]) + glow * gl * sstep(0.45, 1.0, t)[..., None]     # last light on the crests
            c = c * (1 - hz) + haze * hz
        m = ((v >= lo) & (v < hi + 1e-6))[..., None]; img = np.where(m, c, img)
    tpath = os.path.join(TEXDIR, "mountains_ring_base.jpg"); save_jpg(img, tpath, 84)
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new("atlas")
    def strip(rings, band, ns, urep):
        rows = []
        for (rf, zf, t) in rings:
            rows.append([(bm.verts.new((rf(a) * math.sin(a), rf(a) * math.cos(a), zf(a))), (urep * i / ns, (band + 0.04 + 0.92 * t) / 4)) for i, a in enumerate([2 * pi * i / ns for i in range(ns + 1)])])
        for r0, r1 in zip(rows, rows[1:]):
            for i in range(ns):
                f = bm.faces.new((r0[i][0], r0[i + 1][0], r1[i + 1][0], r1[i][0]))
                for l, uv in zip(f.loops, (r0[i][1], r0[i + 1][1], r1[i + 1][1], r1[i][1])): l[uvl].uv = uv
    hills = lambda a: 3.0 + 2.5 * math.sin(a * 5 + 1) + 2.0 * math.sin(a * 11)
    strip([(lambda a: 28.0, lambda a: -0.12, 0.0), (lambda a: 70.0, lambda a: 0.4 + 0.3 * hills(a), 0.45), (lambda a: 150.0, lambda a: 2.0 + hills(a) * 1.4, 1.0)], 0, 48, 12)
    for k, (R, Hh, sd) in enumerate(((175.0, 46.0, 1), (255.0, 82.0, 2), (350.0, 135.0, 3))):
        ph = [rnd.uniform(0, 6.28) for _ in range(6)]
        crest = lambda a, Hh=Hh, ph=ph: Hh * (0.42 + 0.22 * math.sin(2 * a + ph[0]) + 0.16 * math.sin(5 * a + ph[1]) + 0.10 * math.sin(9 * a + ph[2]) + 0.07 * math.sin(17 * a + ph[3]) + 0.05 * abs(math.sin(31 * a + ph[4])))
        strip([(lambda a, R=R: R - 55.0, lambda a: -2.0, 0.0), (lambda a, R=R, ph=ph: R - 22.0 + 6 * math.sin(7 * a + ph[5]), lambda a, c=crest: c(a) * 0.52, 0.5),
               (lambda a, R=R, ph=ph: R + 5 * math.sin(13 * a + ph[1]), crest, 1.0)], k + 1, 120, 10)
    ob = new_obj(bm, "mountains_ring", (), uv=False, normals=False)
    m = bpy.data.materials.new("mountains_ring"); m.use_nodes = True; nt = m.node_tree
    for nd in list(nt.nodes): nt.nodes.remove(nd)
    out = nt.nodes.new("ShaderNodeOutputMaterial"); em = nt.nodes.new("ShaderNodeEmission"); ti = nt.nodes.new("ShaderNodeTexImage"); ti.image = bpy.data.images.load(tpath)
    nt.links.new(ti.outputs[0], em.inputs[0]); nt.links.new(em.outputs[0], out.inputs[0]); m.use_backface_culling = False
    ob.data.materials.append(m); ob.data.polygons.foreach_set("use_smooth", [True] * len(ob.data.polygons))
    rec = record(ob, "backdrop", "none", {"note": "unlit (KHR_materials_unlit), haze baked in: set material.fog = false; tint material.color for the night mission (e.g. #141a2c). Plain skirt from r = 28 m (0.12 m below the ground) to the ridges at 175 / 255 / 350 m."})
    rec["texture"] = {"base": [W, H], "normal": 0}
    export_glb([ob], "mountains_ring"); rec["bytes"] = os.path.getsize(os.path.join(RES, "mountains_ring.glb"))
    print("ASSET mountains_ring", rec["triangles"], rec["bytes"] // 1024, "KB", flush=True)
    save_part("mountains")


def sky():
    sc = reset(); W, H = 2048, 1024
    w = sc.world; w.use_nodes = True; nt = w.node_tree
    st = nt.nodes.new("ShaderNodeTexSky"); st.sky_type = "MULTIPLE_SCATTERING"; st.sun_elevation = math.radians(2.0); st.sun_rotation = 0.0
    st.sun_disc = True; st.sun_size = math.radians(1.6); st.sun_intensity = 0.25; st.aerosol_density = 2.2; st.ozone_density = 2.0; st.altitude = 1400.0
    nt.links.new(st.outputs[0], nt.nodes["Background"].inputs[0])
    cd = bpy.data.cameras.new("pano"); cd.type = "PANO"; cd.panorama_type = "EQUIRECTANGULAR"
    cam = bpy.data.objects.new("pano", cd); sc.collection.objects.link(cam); cam.rotation_euler = (pi / 2, 0, 0); sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = W, H; sc.cycles.samples = 8; sc.cycles.use_denoising = False
    sc.render.image_settings.file_format = "OPEN_EXR"; sc.render.filepath = os.path.join(TEXDIR, "sky_raw.exr"); sc.view_settings.view_transform = "Raw"
    bpy.ops.render.render(write_still=True)
    im = bpy.data.images.load(sc.render.filepath); raw = np.empty(W * H * 4, dtype=np.float32); im.pixels.foreach_get(raw); raw = raw.reshape(H, W, 4)[..., :3]
    lum = raw @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
    sun_col = int(np.argmax(lum[H // 2:].max(axis=0)))
    az, el = math.radians(SUN_AZ), math.radians(SUN_EL); sdir = np.array([math.sin(az) * math.cos(el), math.sin(el), math.cos(az) * math.cos(el)])
    u_sun = math.atan2(sdir[2], sdir[0]) / (2 * pi) + 0.5
    raw = np.roll(raw, int(round(u_sun * W)) - sun_col, axis=1)
    lon = (np.arange(W, dtype=np.float32) + 0.5) / W * 2 * pi - pi; lat = (np.arange(H, dtype=np.float32) + 0.5) / H * pi - pi / 2
    LON, LAT = np.meshgrid(lon, lat)
    D = np.stack([np.cos(LAT) * np.cos(LON), np.sin(LAT), np.cos(LAT) * np.sin(LON)], axis=-1)
    cosd = np.clip(D @ sdir.astype(np.float32), -1, 1); ang = np.arccos(cosd)
    hor = raw[H // 2 + 2]                                                       # horizon row, used to fill the lower hemisphere
    below = LAT < 0
    def finish_sky(lin, name, stars, moon=None):
        g = np.array((0.16, 0.13, 0.10), dtype=np.float32) * lin[H // 2 + 3].mean() / 0.25
        low = hor_mix = lin[H // 2 + 3][None, :, :] * 0.55 + g * 0.45
        f = sstep(0.0, 0.35, -LAT)[..., None]
        lin = np.where(below[..., None], low * (1 - f) + g * f, lin)
        rs = np.random.RandomState(5); n = stars
        v = rs.normal(size=(n, 3)); v /= np.linalg.norm(v, axis=1)[:, None]; v = v[v[:, 1] > 0.03]
        px = ((np.arctan2(v[:, 2], v[:, 0]) / (2 * pi) + 0.5) * W).astype(int) % W; py = ((np.arcsin(v[:, 1]) / pi + 0.5) * H).astype(int).clip(0, H - 1)
        mag = rs.rand(len(px)) ** 6 * 1.6 + 0.12
        skyl = lin[py, px] @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32)
        vis = np.clip(1.0 - skyl * 3.2, 0, 1) ** 2 * sstep(0.04, 0.35, v[:, 1].astype(np.float32))
        tint = np.stack([0.9 + 0.2 * rs.rand(len(px)), np.full(len(px), 0.95), 0.85 + 0.3 * rs.rand(len(px))], axis=1).astype(np.float32)
        for dy, dx, wgt in ((0, 0, 1.0), (0, 1, 0.10), (1, 0, 0.10), (0, -1, 0.10), (-1, 0, 0.10)):
            np.add.at(lin, ((py + dy).clip(0, H - 1), (px + dx) % W), (mag * vis * wgt)[:, None] * tint)
        if moon is not None:
            md = np.arccos(np.clip(D @ moon.astype(np.float32), -1, 1))
            lin += (sstep(0.016, 0.012, md)[..., None] * np.array((0.95, 0.93, 0.85), dtype=np.float32) * 1.3 + np.exp(-(md / 0.09) ** 2)[..., None] * np.array((0.10, 0.12, 0.16), dtype=np.float32))
        out = 1 - np.exp(-lin * 1.25)                                           # soft shoulder
        save_jpg(out, os.path.join(RES, name), 90)
        print("SKY", name, "mean", out.mean(axis=(0, 1)), flush=True)
    # dusk: Blender's sky model gives the glow structure; the grade towards deep blue / gold is painted over it
    ref = np.percentile(lum, 60); model = np.minimum(raw * (0.10 / ref), 1.5)
    V3 = lambda *c: np.array(c, dtype=np.float32)
    t = np.clip(np.sin(LAT), 0, 1)[..., None]
    daz = np.abs(np.angle(np.exp(1j * (LON - math.atan2(sdir[2], sdir[0])))))[..., None]         # azimuth distance to the sun
    wside = np.exp(-(daz / 1.15) ** 2)
    hor_c = V3(0.30, 0.20, 0.22) * (1 - wside) + V3(0.95, 0.42, 0.13) * wside                    # mauve dust east, gold west
    mid_c = V3(0.085, 0.13, 0.27) * (1 - wside) + V3(0.30, 0.24, 0.30) * wside
    zen_c = V3(0.012, 0.03, 0.10)
    f1 = sstep(0.0, 0.30, t); f2 = sstep(0.18, 0.9, t)
    paint = (hor_c * (1 - f1) + mid_c * f1) * (1 - f2) + zen_c * f2
    belt = np.exp(-((LAT - 0.16) / 0.07) ** 2)[..., None] * (1 - wside) * 0.5                     # pink belt above the earth shadow, opposite the sun
    paint = paint * (1 - belt) + V3(0.34, 0.20, 0.24) * belt
    shadow = np.exp(-(LAT / 0.07) ** 2)[..., None] * (1 - wside) * 0.45
    paint = paint * (1 - shadow) + V3(0.10, 0.11, 0.17) * shadow
    lin = paint * 0.82 + model * 0.30
    lin += np.exp(-(ang / 0.20) ** 2)[..., None] * V3(1.0, 0.55, 0.20) * 0.9 * sstep(-0.03, 0.05, LAT)[..., None]
    lin += sstep(0.022, 0.014, ang)[..., None] * V3(1.0, 0.85, 0.6) * 4.0
    c1 = fbm(2048, 5, 6, 41); c2 = fbm(2048, 3, 4, 42)
    rows = (np.arange(H) * 5) % 2048
    cn = c1[rows] * 0.7 + np.roll(c2[rows], 500, axis=1) * 0.3
    band = np.exp(-((LAT - 0.20) / 0.13) ** 2) + 0.55 * np.exp(-((LAT - 0.50) / 0.16) ** 2)
    cl = sstep(0.50, 0.66, cn) * band * 0.85
    warm = np.exp(-(ang / 1.0) ** 2)[..., None]
    ccol = V3(1.0, 0.40, 0.16) * warm * 1.25 + V3(0.13, 0.11, 0.17) * (1 - warm)
    lin = lin * (1 - cl[..., None] * 0.8) + ccol * cl[..., None]
    finish_sky(lin, "sky_dusk.jpg", 2600)
    # night: the same gradient pushed down to moonlit deep blue, a trace of afterglow, dense stars, a moon
    g = (paint @ np.array([0.2126, 0.7152, 0.0722], dtype=np.float32))[..., None]
    night = (np.minimum(g, 0.5) * np.array((0.05, 0.08, 0.17), dtype=np.float32) + np.array((0.004, 0.006, 0.014), dtype=np.float32)
             + np.exp(-(ang / 0.45) ** 2)[..., None] * np.array((0.10, 0.045, 0.03), dtype=np.float32) * sstep(-0.02, 0.05, LAT)[..., None] * np.exp(-(LAT / 0.12) ** 2)[..., None])
    night = night * (1 - cl[..., None] * 0.5) + np.array((0.02, 0.025, 0.04), dtype=np.float32) * cl[..., None]
    maz, mel = math.radians(SUN_AZ + 150), math.radians(38)
    finish_sky(night, "sky_night.jpg", 6500, moon=np.array([math.sin(maz) * math.cos(mel), math.sin(mel), math.cos(maz) * math.cos(mel)]))
    json.dump({"sun_u": u_sun, "sun_dir": sdir.tolist(), "moon_dir": [math.sin(maz) * math.cos(mel), math.sin(mel), math.cos(maz) * math.cos(mel)]}, open(os.path.join(PARTS, "sky.info"), "w"))


if __name__ == "__main__":
    a = args() or ["ground", "mountains", "sky"]
    if "ground" in a: ground()
    if "mountains" in a: mountains()
    if "sky" in a: sky()
