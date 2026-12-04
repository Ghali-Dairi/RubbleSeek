# RubbleSeek explainer

How a buried phone is found: the radio physics, the ESP32's algorithm and the telemetry chain, in 3D.
Every number on screen comes from one model (`shared/physics.js`) that uses the firmware's own constants
(`include/config.h`) and the Node-RED rule, so the film, the live page and the sound never disagree.

| File | What it is |
|---|---|
| `teardown-out/RubbleSeek_explainer.mp4` | the film, 86 s, 1920×1080, 60 fps, with the buzzer's real beeps |
| `teardown-out/dist/rubbleseek-live.html` | the interactive page (offline, one file): you walk the rescuer, press the button, send dashboard commands, change the rubble |
| `teardown-out/dist/rubbleseek-film.html` | the film as a page (used for rendering) |
| `shared/physics.js` | link budget, multipath, frame timing, Kalman, buzzer, trend, serial lines, Node-RED rule |
| `shared/script.js` | the film's script (chapters, walk, clicks) and the precomputed run |
| `shared/scene.js` / `console.js` | 3D site / panels |
| `shared/score.py` | the soundtrack (reads `rubbleseek-film/timeline.json`) |

## The model, in one line per stage

1. **Phone** transmits BLE adverts (4 dBm, every 0.25 s) and Wi-Fi probe bursts (12 dBm, every 6 s) at 2.437 GHz, λ = 12.3 cm.
2. **Losses**: body/pocket 16 dB; air `40.2 + 22·log10(d)` dB; rubble `dB per 10 cm × cover × 0.6` (rubble is ~40 % voids).
   The wave leaves the pile where the total loss is lowest (usually the thinnest cover), +up to 4 dB where the path bends.
3. **Multipath**: direct ray + 4 reflectors + ground bounce, summed with real phases: ±5 dB swings every few cm.
4. **ESP32** hears frames above −97 dBm (BLE while its scan window is open, Wi-Fi when it sits on the right channel),
   smooths each phone with a Kalman filter (Q 0.05, R 4), then proximity = (RSSI + 95) / 55 → buzzer 400–2000 Hz,
   beep every 900–200 ms, HOT/COLD from two 5 s windows (±2 dB), distance range with n = 2…3.5.
5. **Telemetry**: S (1 s), D (3 s), T (0.5 s while tracking), E and A lines → gateway JSON → MQTT topics.
6. **Node-RED**: phone ≥ −70 dBm for the hold time → `alert` back to the ESP32 (≈ 0.84 s round trip, measured in TP5).
   Team list = phones ≥ −60 dBm.

Material losses are typical orders of magnitude at 2.4 GHz; RQ1 of the project measures the real ones.

## Rebuild

```bash
cd explainer
export TEARDOWN=/path/to/teardown-toolkit                          # my local render toolkit (Playwright + synth), not in this repo
node gen_timeline.mjs                                              # timeline + beeps for the score
node $TEARDOWN/sims/build.mjs ./rubbleseek-film ./rubbleseek-live
python3 $TEARDOWN/run_sfx.py shared/score.py
export CHROMIUM="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
node $TEARDOWN/sims/capture.mjs rubbleseek-film --size 1600x900 --dpr 1.2 --out teardown-out/rubbleseek-silent.mp4
ffmpeg -y -i teardown-out/rubbleseek-silent.mp4 -i teardown-out/rubbleseek-score.wav -map 0:v -map 1:a -c:v copy -c:a aac -b:a 256k -shortest teardown-out/RubbleSeek_explainer.mp4
```
