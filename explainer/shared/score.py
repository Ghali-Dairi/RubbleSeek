"""Score for the RubbleSeek explainer: a quiet pad in A minor under the whole search, a soft click for every dashboard
click and material pick, a blip on each chapter, and the seeker's own buzzer: every beep of the simulated run at the
pitch and length the firmware plays (400-2000 Hz guidance, 2.6 kHz alarm, 1.8 kHz mark). The victim alert gets the
one chime of the film.

    python $TEARDOWN/run_sfx.py shared/score.py      (from the explainer folder)

Every time comes from rubbleseek-film/timeline.json (written by gen_timeline.mjs from the same simulation).
"""

import math
import os

from sfx.score_kit import hz
from sfx.synth import SR, blip, chime, click, pad

TIMELINE = "../rubbleseek-film/timeline.json"
OUT = os.path.join(os.environ.get("TEARDOWN_OUT", "teardown-out"), "rubbleseek-score.wav")
TARGET_LUFS = -14.0
SEED = 7

KEY = {"A2": hz("A2"), "C3": hz("C3"), "E3": hz("E3"), "F2": hz("F2"), "G2": hz("G2"), "B2": hz("B2"), "D3": hz("D3")}


def buzzer(freq, dur):
    """The passive buzzer: a square-ish tone (odd harmonics), short attack, quick release."""
    n = int(dur * SR)
    out = []
    ph = 0.0
    for k in range(n):
        ph += 2 * math.pi * freq / SR
        s = math.sin(ph) + math.sin(3 * ph) / 3 + math.sin(5 * ph) / 5
        env = min(1.0, k / (0.003 * SR)) * min(1.0, (n - k) / (0.008 * SR))
        out.append(0.55 * s * env)
    return out


def score(mix, tl):
    dur = tl["duration"]
    chords = []
    prog = [["A2", "C3", "E3"], ["F2", "A2", "C3"], ["C3", "E3", "G2"], ["G2", "B2", "D3"]]
    t = 0.0
    i = 0
    while t < dur:
        chords.append((t, [KEY[n] for n in prog[i % 4]]))
        t += 8.0
        i += 1
    left, right = pad(dur, chords)
    mix.put_stereo(0, left, right, 0.11)

    for b in tl["beats"]:
        if b["kind"] == "chapter" and b["t"] > 0:
            mix.put(b["t"], blip(hz("E5"), 0.4, 0.14), 0.05)
        elif b["kind"] == "click":
            mix.put(b["t"], click(2400, 0.025), 0.06)
        elif b["kind"] == "button":
            mix.put(b["t"], click(1500, 0.04), 0.08)
        elif b["kind"] == "alert" and b["name"] != "A":
            mix.put(b["t"] + 0.84, chime([hz("A5"), hz("C6"), hz("E6")], 2.2, 0.8), 0.06)

    for bp in tl["beeps"]:
        gain = {"guide": 0.09, "alarm": 0.07, "mark": 0.08}.get(bp["kind"], 0.08)
        mix.put(bp["t"], buzzer(bp["hz"], bp["dur"]), gain)
