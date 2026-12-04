"""Procedural texture maps for the RubbleSeek renders (run with system Python + Pillow, before Blender):
   python3 cad/make_textures.py  ->  cad/textures/*.png
PCB tops (solder mask, copper traces, pads, vias, silkscreen), perfboard, chip markings, brushed metal, layer lines."""
import os, random, math
from PIL import Image, ImageDraw, ImageFont, ImageFilter

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "textures")
os.makedirs(OUT, exist_ok=True)
PX = 24          # pixels per millimetre (2k-ish textures for 50-100 mm boards)

def font(sz, bold=True):
    for f in ["/System/Library/Fonts/Supplemental/Arial Bold.ttf", "/System/Library/Fonts/Helvetica.ttc", "/Library/Fonts/Arial.ttf"]:
        if os.path.exists(f):
            try: return ImageFont.truetype(f, sz)
            except Exception: pass
    return ImageFont.load_default()

def pcb(name, w, d, mask, labels, pads=(), seed=1, holes=()):
    rnd = random.Random(seed)
    W, H = int(w * PX), int(d * PX)
    im = Image.new("RGB", (W, H), mask)
    dr = ImageDraw.Draw(im)
    # copper traces under the mask: slightly lighter, 45-degree routing
    tr = tuple(min(255, int(c * 1.35 + 12)) for c in mask)
    for _ in range(int(w * d / 18)):
        x, y = rnd.randrange(W), rnd.randrange(H)
        pts = [(x, y)]
        for _ in range(rnd.randint(2, 5)):
            L = rnd.randint(int(2 * PX), int(14 * PX)); a = rnd.choice([0, 45, 90, 135, 180, 225, 270, 315]) * math.pi / 180
            x, y = x + L * math.cos(a), y + L * math.sin(a); pts.append((x, y))
        dr.line(pts, fill=tr, width=max(2, int(0.25 * PX)), joint="curve")
    for _ in range(int(w * d / 30)):                     # vias
        x, y = rnd.randrange(W), rnd.randrange(H); r = 0.35 * PX
        dr.ellipse([x - r, y - r, x + r, y + r], fill=(196, 160, 72)); dr.ellipse([x - r / 2.5, y - r / 2.5, x + r / 2.5, y + r / 2.5], fill=(30, 30, 30))
    for (px, py, pw, ph) in pads:                         # gold pads (mm, from the top-left corner)
        dr.rounded_rectangle([px * PX, py * PX, (px + pw) * PX, (py + ph) * PX], radius=int(0.2 * PX), fill=(212, 170, 70))
    for (hx, hy, hr) in holes:                            # plated mounting / header holes
        dr.ellipse([(hx - hr - 0.35) * PX, (hy - hr - 0.35) * PX, (hx + hr + 0.35) * PX, (hy + hr + 0.35) * PX], fill=(212, 170, 70))
        dr.ellipse([(hx - hr) * PX, (hy - hr) * PX, (hx + hr) * PX, (hy + hr) * PX], fill=(18, 18, 18))
    for (txt, x, y, sz) in labels:                        # white silkscreen
        dr.text((x * PX, y * PX), txt, font=font(int(sz * PX)), fill=(240, 240, 236))
    im = im.filter(ImageFilter.GaussianBlur(0.6))
    im.save(os.path.join(OUT, f"pcb_{name}.png"))

def header_holes(x0, y, n, pitch=2.54, r=0.5):
    return [(x0 + i * pitch, y, r) for i in range(n)]

def pin_pads(x0, y, n, pitch=2.54, s=1.6):
    return [(x0 + i * pitch - s / 2, y - s / 2, s, s) for i in range(n)]

# ESP32-WROOM-32 38-pin USB-C board (the boards in hand): 55 x 28 mm, pins labelled G<n>; USB end on the left
ROW_TOP = "5V CMD SD3 SD2 G13 GND G12 G14 G27 G26 G25 G33 G32 G35 G34 SVN SVP EN 3V3".split()
ROW_BOT = "CLK SD0 SD1 G15 G2 G0 G4 G16 G17 G5 G18 G19 GND G21 RX TX G22 G23 GND".split()
X0 = 27.5 - 22.86
pin_labels = [(t, X0 + i * 2.54 - 0.95, 3.0, 0.75) for i, t in enumerate(ROW_TOP)] + \
             [(t, X0 + i * 2.54 - 0.95, 23.9, 0.75) for i, t in enumerate(ROW_BOT)]
pcb("esp32", 55, 28, (22, 24, 28),
    [("ESP32-WROOM-32", 12, 10.6, 2.0), ("38PIN  USB-C  CH340C", 12, 13.6, 1.3), ("EN", 3.5, 6.2, 1.1), ("BOOT", 3.0, 19.8, 1.1)] + pin_labels,
    pads=pin_pads(X0, 1.3, 19) + pin_pads(X0, 26.7, 19), holes=header_holes(X0, 1.3, 19) + header_holes(X0, 26.7, 19), seed=3)
# SX1278 Ra-02 on breakout: 33 x 33, green
pcb("lora", 33, 33, (32, 92, 52), [("SX1278", 3, 26.5, 2.4), ("Ra-02 433MHz", 3, 29.6, 1.6), ("ANT", 25.5, 2.5, 1.5)],
    pads=pin_pads(7, 30.8, 8), holes=header_holes(7, 30.8, 8) + [(2.5, 2.5, 1.2), (30.5, 2.5, 1.2)], seed=5)
# microSD module: 42 x 24, blue
pcb("microsd", 42, 24, (24, 74, 150), [("MicroSD Card Adapter", 2, 1.5, 1.8), ("GND VCC MISO MOSI SCK CS", 3, 19.6, 1.2)],
    pads=pin_pads(8, 22, 6), holes=header_holes(8, 22, 6) + [(2.2, 12, 1.4), (39.8, 12, 1.4)], seed=7)
# MPU-6050 GY-521: 21 x 16, blue-purple
pcb("mpu", 21, 16, (60, 48, 138), [("GY-521", 2, 1.2, 1.6), ("MPU-6050", 2, 3.3, 1.2), ("VCC GND SCL SDA", 1.6, 11.6, 0.85)],
    pads=pin_pads(1.8, 14.4, 8), holes=header_holes(1.8, 14.4, 8) + [(1.6, 1.6, 1.0), (19.4, 1.6, 1.0)], seed=9)
# GY-NEO6MV2 GPS: 35 x 25, blue
pcb("gps", 35, 25, (24, 74, 150), [("GY-NEO6MV2", 1.5, 1.2, 1.8), ("VCC RX TX GND", 1.5, 21.8, 1.2)],
    pads=pin_pads(4, 23.2, 4), holes=header_holes(4, 23.2, 4) + [(2, 12.5, 1.4), (33, 12.5, 1.4)], seed=11)
# OLED 0.96" module: 27 x 27.5, blue
pcb("oled", 27, 27.5, (20, 70, 150), [("GND VCC SCL SDA", 4.5, 1.2, 1.2)], pads=pin_pads(9.7, 2.6, 4),
    holes=header_holes(9.7, 2.6, 4) + [(2, 2, 1.0), (25, 2, 1.0), (2, 25.5, 1.0), (25, 25.5, 1.0)], seed=13)
# ESP32-CAM + MB: 40 x 27, black
pcb("esp32cam", 40, 27, (20, 22, 26), [("ESP32-CAM", 2, 21.5, 2.0), ("AI-Thinker", 2, 24.5, 1.3)], seed=15,
    pads=pin_pads(4, 1.3, 8) + pin_pads(4, 25.7, 8), holes=header_holes(4, 1.3, 8) + header_holes(4, 25.7, 8))
pcb("esp32cam_mb", 40, 27, (20, 22, 26), [("ESP32-CAM-MB", 2, 2, 1.8), ("CH340C  USB", 2, 22, 1.3)], seed=17)

# perfboard / protoboard: FR-4 tan with copper rings every 2.54 mm
def perf(name, w, d):
    W, H = int(w * PX), int(d * PX)
    im = Image.new("RGB", (W, H), (196, 160, 104)); dr = ImageDraw.Draw(im)
    p = 2.54 * PX
    y = p / 2
    while y < H:
        x = p / 2
        while x < W:
            dr.ellipse([x - 0.85 * PX, y - 0.85 * PX, x + 0.85 * PX, y + 0.85 * PX], fill=(205, 140, 70))
            dr.ellipse([x - 0.42 * PX, y - 0.42 * PX, x + 0.42 * PX, y + 0.42 * PX], fill=(40, 30, 22))
            x += p
        y += p
    im.filter(ImageFilter.GaussianBlur(0.5)).save(os.path.join(OUT, f"{name}.png"))
perf("perf_handheld", 102, 66); perf("perf_cp", 88, 56)

# chip marking (laser-etched grey on black epoxy) and shield can marking
def marking(name, text, w, d, fg=(150, 150, 150), bg=(18, 18, 20), lines=None):
    W, H = int(w * PX * 2), int(d * PX * 2)
    im = Image.new("RGB", (W, H), bg); dr = ImageDraw.Draw(im)
    lines = lines or [text]
    for i, t in enumerate(lines):
        dr.text((W * 0.08, H * (0.18 + 0.22 * i)), t, font=font(int(H * 0.16)), fill=fg)
    im.save(os.path.join(OUT, f"mark_{name}.png"))
marking("esp32can", "", 18, 16, fg=(70, 72, 76), bg=(198, 202, 206), lines=["ESPRESSIF", "ESP32-WROOM-32", "FCC ID:2AC7Z", "CE  ⓒ"])
marking("lorachip", "", 17, 16, fg=(70, 72, 76), bg=(198, 202, 206), lines=["Ai-Thinker", "Ra-02", "SX1278 433M"])

# brushed metal + PLA layer lines (tileable, used as bump maps)
def brushed():
    rnd = random.Random(2)
    im = Image.new("L", (1024, 1024), 128); dr = ImageDraw.Draw(im)
    for _ in range(5000):
        y = rnd.randrange(1024); g = rnd.randint(95, 165); dr.line([(0, y), (1024, y + rnd.randint(-2, 2))], fill=g, width=1)
    im.filter(ImageFilter.GaussianBlur(0.7)).save(os.path.join(OUT, "brushed.png"))
def layers():
    im = Image.new("L", (64, 1024), 128); dr = ImageDraw.Draw(im)
    for y in range(1024):
        v = 128 + int(42 * math.sin(y / 1024 * math.tau * 64))      # 64 layers per tile
        dr.line([(0, y), (64, y)], fill=v)
    im.save(os.path.join(OUT, "layers.png"))
brushed(); layers()
print("textures:", sorted(os.listdir(OUT)))
