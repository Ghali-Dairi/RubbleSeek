"""Assemble the Blender frames into captioned videos.
   python3 cad/make_videos.py      ->  cad/out/<device>/<device>.mp4  +  cad/out/rubbleseek_devices.mp4
Phases (frame ranges match build_devices.py): empty enclosure -> mounting & wiring -> exploded -> assembled & powered."""
import os, shutil, subprocess, tempfile
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(ROOT, "out")
TITLES = {"handheld": "Rescue handheld seeker · S5", "corner": "Exam corner seeker · S1–S4",
          "cp": "Command post"}
PHASES = [(1, 60, "1 · Empty printed enclosure"), (61, 175, "2 · Mounting the components & wiring"),
          (176, 215, "3 · Exploded view"), (216, 288, "4 · Assembled — powered on")]
FPS = 24

def font(size, bold=False):
    for f in (["/System/Library/Fonts/SFNS.ttf", "/System/Library/Fonts/Helvetica.ttc", "/Library/Fonts/Arial.ttf"]):
        if os.path.exists(f):
            try: return ImageFont.truetype(f, size, index=1 if bold and f.endswith(".ttc") else 0)
            except Exception: pass
    return ImageFont.load_default()

def caption(img, title, phase, frac):
    W, H = img.size
    d = ImageDraw.Draw(img, "RGBA")
    d.rectangle([0, H - 64, W, H], fill=(10, 13, 14, 200))
    d.text((24, H - 54), title, font=font(20, True), fill=(255, 176, 32, 255))
    d.text((24, H - 28), phase, font=font(18), fill=(238, 242, 243, 255))
    d.rectangle([0, H - 4, int(W * frac), H], fill=(255, 176, 32, 255))
    d.text((W - 150, 18), "RUBBLESEEK", font=font(16, True), fill=(30, 34, 38, 170))
    return img

def title_card(path, text, sub, size):
    im = Image.new("RGB", size, (10, 13, 14)); d = ImageDraw.Draw(im)
    W, H = size
    d.text((W / 2, H / 2 - 18), text, font=font(40, True), fill=(255, 176, 32), anchor="mm")
    d.text((W / 2, H / 2 + 30), sub, font=font(20), fill=(159, 171, 177), anchor="mm")
    im.save(path)

def encode(frames_glob_dir, out_mp4):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-framerate", str(FPS), "-i", os.path.join(frames_glob_dir, "c_%04d.png"),
                    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", out_mp4], check=True)

def main():
    made = []
    for key, title in TITLES.items():
        src = os.path.join(OUT, key, "frames")
        if not os.path.isdir(src): print("no frames for", key); continue
        files = sorted(f for f in os.listdir(src) if f.endswith(".png"))
        if not files: continue
        tmp = tempfile.mkdtemp()
        for i, f in enumerate(files):
            n = int(f.split("_")[1].split(".")[0])
            phase = next((p for a, b, p in PHASES if a <= n <= b), PHASES[-1][2])
            im = Image.open(os.path.join(src, f)).convert("RGB")
            caption(im, title, phase, n / PHASES[-1][1]).save(os.path.join(tmp, f"c_{i + 1:04d}.png"))
        mp4 = os.path.join(OUT, key, f"{key}.mp4"); encode(tmp, mp4); made.append((key, mp4, im.size))
        shutil.rmtree(tmp); print("video", mp4)
    if made:   # one showcase film: title card + each device
        size = made[0][2]; tmp = tempfile.mkdtemp(); parts = []
        tc = os.path.join(tmp, "title.png"); title_card(tc, "RubbleSeek · device family", "3 enclosures · printable · assembled in Blender", size)
        tmp_mp4 = os.path.join(tmp, "title.mp4")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-loop", "1", "-t", "2.5", "-i", tc, "-r", str(FPS), "-c:v", "libx264", "-pix_fmt", "yuv420p", tmp_mp4], check=True)
        parts.append(tmp_mp4)
        parts += [m for _, m, _ in made]
        lst = os.path.join(tmp, "list.txt")
        with open(lst, "w") as fh:
            for p in parts: fh.write(f"file '{p}'\n")
        out = os.path.join(OUT, "rubbleseek_devices.mp4")
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", lst, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "20", "-movflags", "+faststart", out], check=True)
        shutil.rmtree(tmp); print("showcase", out)

if __name__ == "__main__":
    main()
