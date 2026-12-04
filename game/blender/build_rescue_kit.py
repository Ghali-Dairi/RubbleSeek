"""Rebuild the whole rescue kit (earthquake collapse site) in one command:

  /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P game/blender/build_rescue_kit.py [-- --quick] [-- piles buildings props ground scene]

Workers (one Blender process each, 4 at a time) build, bake and export the assets to game/assets/rescue/*.glb and leave a
part .blend + manifest fragment in game/blender/out/rescue_parts/. build_rescue_scene.py then writes manifest.json,
layout_site.json, out/rescue_kit.blend and the review renders in game/assets/previews/rescue_*.png.
Helpers: build_rescue_common.py (materials, bake, export), build_rescue_piles.py (rigid-body rubble piles),
build_rescue_buildings.py, build_rescue_props.py, build_rescue_ground.py (ground, mountains, skies), build_rescue_scene.py."""
import os, sys, subprocess, time, glob
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
try:
    import bpy
    BLENDER = bpy.app.binary_path
except ImportError:
    BLENDER = "/Applications/Blender.app/Contents/MacOS/Blender"
OUT = os.path.join(HERE, "out"); PARTS = os.path.join(OUT, "rescue_parts"); LOGS = os.path.join(OUT, "rescue_logs")
RES = os.path.join(os.path.dirname(HERE), "assets", "rescue")
argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
flags = [a for a in argv if a.startswith("--")]; only = [a for a in argv if not a.startswith("--")]

PILES = ["wood_M", "earth_M", "block_M", "stone_M", "rc_M", "stone_L", "rc_L"]
JOBS = [("piles", "build_rescue_piles.py", [p]) for p in PILES]
JOBS += [("buildings", "build_rescue_buildings.py", [b]) for b in ("house_collapsed_a", "house_collapsed_b", "house_standing_a", "house_standing_b")]
JOBS += [("buildings", "build_rescue_buildings.py", ["house_background_a", "house_background_b", "wall_fragment_a"]),
         ("props", "build_rescue_props.py", []), ("ground", "build_rescue_ground.py", [])]


def run(job):
    group, script, a = job
    tag = (script[len("build_rescue_"):-3] + "_" + "_".join(a))[:60].rstrip("_")
    t = time.time()
    with open(os.path.join(LOGS, tag + ".log"), "w") as log:
        r = subprocess.run([BLENDER, "-b", "--factory-startup", "-P", os.path.join(HERE, script), "--"] + a + flags, stdout=log, stderr=subprocess.STDOUT)
    lines = [l.rstrip() for l in open(os.path.join(LOGS, tag + ".log"), errors="replace") if l.startswith(("ASSET", "PILE", "SKY", "Traceback", "Error", "MANIFEST", "RENDER", "SHEET", "SAVED")) or "Error:" in l]
    print(f"[{tag}] exit {r.returncode} in {time.time() - t:.0f}s\n  " + "\n  ".join(lines), flush=True)
    return r.returncode


if __name__ == "__main__":
    for d in (PARTS, LOGS, RES): os.makedirs(d, exist_ok=True)
    jobs = [j for j in JOBS if not only or j[0] in only]
    if not only:                                     # full rebuild: forget the previous parts and exports
        for f in glob.glob(os.path.join(PARTS, "*")) + glob.glob(os.path.join(RES, "*.glb")): os.remove(f)
    t0 = time.time()
    with ThreadPoolExecutor(4) as ex: codes = list(ex.map(run, jobs))
    if not only or "scene" in only:
        codes.append(run(("scene", "build_rescue_scene.py", [])))
    print(f"RESCUE KIT {'OK' if not any(codes) else 'FAILED'} in {time.time() - t0:.0f}s", flush=True)
