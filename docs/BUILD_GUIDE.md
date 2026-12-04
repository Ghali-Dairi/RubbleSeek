# RubbleSeek — build guide (v0.2)

Follow the steps in order. Each step ends with a **check**: the serial line or screen you must see before moving on.
Paste those lines into your report (they are your evidence).

> The course firmware, gateway and dashboard now run on the real board. Expect to adjust small things
> (I²C address, antenna placement, RSSI thresholds) for your own build.

---

## 0. Tools and files

| Need | Where |
|---|---|
| VS Code + PlatformIO | build/upload: `pio run -e <env> -t upload`, monitor: `pio device monitor -b 115200` |
| 3D printer (PLA/PETG, 0.2 mm, 3 walls, 20 % infill) | `cad/out/<device>/<device>_case.stl` and `_lid.stl` (print the lid **top face down**) |
| M2.5 × 6 mm screws (×4 per case) + M2.5 × 5 mm for boards | any hardware shop |
| Phone app | `mobile/android/app/build/outputs/apk/debug/app-debug.apk` (Android) · or open `app/index.html` (demo) |
| Node-RED (optional, laptop) | `nodered/flows.json` |

Firmware environments: `seeker` (handheld + all exam seekers), `command_post`, `uno_display` (optional). (`tag` is an optional dedicated beacon; not needed — the handheld does it.)

---

## 1. Handheld seeker (S5) — bench wiring

Wire on a breadboard first, exactly as `docs/images/wiring_seeker.png`, with one change: the **OLED replaces the LCD**.

| Part | Pins (ESP32) | Power |
|---|---|---|
| SX1278 LoRa | SCK 18 · MISO 19 · MOSI 23 · NSS 5 · RST 14 · DIO0 26 | **3.3 V only**, antenna on before power |
| microSD | SCK 18 · MISO 19 · MOSI 23 · CS 13 | 5 V (VIN) |
| NEO-6M GPS | GPS TX → 16 · GPS RX ← 17 | 3.3 V |
| OLED 0.96" SSD1306 | SDA 21 · SCL 22 | **3.3 V** (no level problem) |
| MPU-6050 | SDA 21 · SCL 22 (AD0 to GND → 0x68) | 3.3 V |
| Passive buzzer | 25 → buzzer → GND | — |
| MARK button | 27 → button → GND (internal pull-up) | — |

Upload and set the role:
```
pio run -e seeker -t upload
pio device monitor -b 115200
id 5            <- saves "handheld" in flash and restarts
x               <- self-test
```
**Check:** `SELFTEST display=OK(oled) mpu=OK sd=OK lora=OK gps_chars=<growing> ...` and `IMU (MPU-6050): ok`.
- `lora=MISSING` while `sd=OK` → your SD module blocks MISO. Test without the SD card; if LoRa then works, put the SD on its own SPI pins.
- `display=MISSING` → I²C wiring; the OLED is 0x3C (sometimes 0x3D, detected automatically).

## 2. Listening (milestone 1–2)

```
s               <- status every time you want
d               <- device table (fingerprinted phones vs raw addresses)
```
Turn your phone's Wi-Fi off/on: `wifi_probes` grows. Lock the phone: `ble_adv` keeps growing.
**Check:** `d` lists your phone; with an iPhone switched **off**, `findmy` keeps growing (Find My beacons).
Experiment markers: `t brick_30cm_android1`. Radio fairness for Wi-Fi vs BLE comparisons: `radio wifi`, `radio ble`, `radio shared`.

## 3. Phone app (rescue)

Install the APK (Android: allow "install unknown apps"), open it → **Connect seeker** → choose `RubbleSeek-S5` → type the
**6-digit passkey** shown on the OLED. Choose **Rescue**.
**Check:** Scan shows the radar and your phones; tap one → Track shows the gauge, HOTTER/COLDER and the buzzer beeps
faster as you get closer. Press **Start 360° sweep**, hold the seeker against your chest and turn slowly: an arrow shows
the likely direction.

## 4. Command post

Wire the second ESP32: LoRa + microSD as above, OLED on 21/22. Upload `pio run -e command_post -t upload`.
**Check:** `SELFTEST lora=OK sd=OK` and `dashboard: join Wi-Fi "RubbleSeek-CP" and open http://192.168.4.1`.
On the team leader's phone: join the Wi-Fi `RubbleSeek-CP` (password in `include/config.h`), open the app →
**Command post dashboard** → **Connect**. Press **MARK** on the handheld while tracking:
**Check:** handheld serial `LORA tx spot=1 ... ack=yes rtt_ms=...`, command post `RX seeker=5 ... spot=1`, the spot appears on the phone.

## 5. Exam mode (S1 lead + S2 + S3 + handheld S5)

1. Flash `seeker` on the exam boards and set roles: `id 1` (lead, new ESP32 #3), `id 2` (new ESP32 #4),
   `id 3` (the command-post board #2, re-flashed with `seeker`). The handheld stays `id 5`.
2. Place S1–S3 as a triangle (two front corners + middle of the back wall), USB powered; measure their positions.
3. (no extra calibration board: the handheld is the beacon)
4. App → connect **S1** → **Exam** → **Room**: set the size, choose Grid / Lecture / U-shape / Islands, rows × tables,
   tap tables to remove them, **drag S1–S4 to where they really are**.
5. **Start learning** (5 min). While it learns, put the **handheld** on each table and tap that table (8 s each).
6. Monitoring starts: alerts show **Row · Column** with a confidence. Walk the room with the handheld:
   when you enter an alert's area, **hotter/colder appears by itself**. Confirm with "Found at R2·T3" — the system learns.
**Check:** S2–S3 serial `EXAM joined session ...`, S1 `EXAM alert id=... by=[..]`, the app's room map shows located alerts.

## 6. Print and mount

Print each case and lid. Mount in this order (`python3 cad/make_videos.py` renders an assembly video per device into `cad/out/`):
1. power bank (velcro) → 2. protoboard on the 4 standoffs → 3. ESP32 on female headers → 4. LoRa, microSD, MPU →
5. SMA pigtail through the wall hole, antenna outside → 6. OLED, button, buzzer, LED and GPS on the lid (hot glue or M2) →
7. wires with enough slack for the lid to open → 8. close with 4 × M2.5.
Keep metal away from the GPS patch and the antenna. Re-run `x` after closing.

## 7. Research runs (what to log)

| RQ | Run | Command / tool |
|---|---|---|
| RQ1 burial | phone under 0/10/30 cm of brick, block, soil; 3 repeats | `t <material>_<depth>_<phone>`, `radio wifi` then `radio ble` |
| RQ2 standby (+ Find My) | phone locked / battery saver / switched off, 30 min each | logs + `analysis/m1_summary.py` |
| RQ3 counting | 1–6 hidden phones | `d` + device CSV |
| RQ4 locating | grid on the floor, hotter/colder vs sweep | app trail + sweep result screenshots |
| RQ5 LoRa | walk away from the command post | phone Link tab, `cp_rx.csv`, Node-RED CSV |
| RQ6/7 exam | volunteers, calibrated vs uncalibrated room | session report CSV from the app |

Simulated baselines to compare against: `node analysis/sim_exam_locating.js`, `node analysis/sim_exam_fingerprint.js`,
`node analysis/check_app_pipeline.js`.
