"""Path-traced hero stills (Cycles, Apple GPU / Metal, denoised) from the .blend files made by build_devices.py.
  /Applications/Blender.app/Contents/MacOS/Blender -b -P cad/render_cycles.py -- [device ...] [--samples N]
Output: cad/out/<device>/<device>_cycles_<phase>.png (2560x1440)."""
import bpy, os, sys

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "out")
STILLS = {"1_carcass": 40, "2_mounted": 174, "3_exploded": 212, "4_final": 286}

def gpu():
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("METAL", "OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
            devs = [d for d in prefs.devices if d.type == kind]
            if devs:
                for d in prefs.devices: d.use = d.type == kind
                return kind
        except Exception:
            continue
    return "CPU"

def render(key, samples):
    bpy.ops.wm.open_mainfile(filepath=os.path.join(OUT, key, f"{key}.blend"))
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    kind = gpu()
    sc.cycles.device = "GPU" if kind != "CPU" else "CPU"
    sc.cycles.samples = samples
    sc.cycles.use_adaptive_sampling = True; sc.cycles.adaptive_threshold = 0.01
    sc.cycles.use_denoising = True
    try: sc.cycles.denoiser = "OPENIMAGEDENOISE"
    except Exception: pass
    sc.cycles.max_bounces = 8; sc.cycles.glossy_bounces = 4; sc.cycles.transmission_bounces = 6
    sc.render.use_motion_blur = False
    sc.render.resolution_x, sc.render.resolution_y = 2560, 1440
    sc.render.image_settings.file_format = "PNG"
    print(f"CYCLES {key} on {kind}, {samples} spp")
    for nm, f in STILLS.items():
        sc.frame_set(f)
        sc.render.filepath = os.path.join(OUT, key, f"{key}_cycles_{nm}.png")
        bpy.ops.render.render(write_still=True)
        print("SAVED", sc.render.filepath)

if __name__ == "__main__":
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    samples = int(argv[argv.index("--samples") + 1]) if "--samples" in argv else 256
    keys = [a for a in argv if a in ("handheld", "corner", "cp", "tag")] or ["handheld", "corner", "cp"]
    for k in keys:
        render(k, samples)
