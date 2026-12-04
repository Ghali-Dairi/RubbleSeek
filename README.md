# RubbleSeek

RubbleSeek is a handheld ESP32 that helps rescuers find people trapped under a collapsed building. It listens to the Wi-Fi probe requests and Bluetooth adverts that phones keep sending in standby, so nothing has to be installed on the victim's phone. The seeker groups what it hears into phones, guides the rescuer with a buzzer that beeps faster and higher as they get closer, and reports each find to a command post. The same device has a second mode for exam rooms, where it flags phones that were not in the room when the exam started.

The idea came from the Al Haouz earthquake of September 2023, where many people were trapped under collapsed houses.

![The prototype on the bench, with the live dashboard](docs/images/prototype_demo.jpg)

## How it works

```
 victim phones ── Wi-Fi probes / BLE adverts ──>  ESP32 seeker  (radio scan, guidance, buzzer, LED, button, display)
                                                     │  USB serial, 115200 baud, one line per message
                                                     v
                                               gateway.py  (serial <-> MQTT)
                                                     │  MQTT topics under one GUID
                                                     v
                                               Node-RED  (victim alert rule, alarms, CSV logs)
                                                     │
                                                     v
                                               Dashboard 2.0  (operator HMI, buttons go back down to the ESP32)
```

The fast part stays on the ESP32: guidance runs four times per second, so the buzzer never waits for the network. Node-RED only takes the slower decisions:

- **Victim alert:** a phone heard at -70 dBm or stronger for 20 s raises an alert, which is sent back to the seeker as `ALERT <id>`. The seeker then plays one group of three beeps.
- **Learning the surroundings:** during the first 60 s the dashboard learns the phones already around the team (their own phones, nearby devices) and ignores them.
- **Address rotation:** when a phone changes its random address, the new address keeps the "ignored" status of the old one.
- **Alarm spacing:** two alarm commands are always at least 30 s apart, so the buzzer does not ring all the time.

## Screenshots from the real board

All the dashboard captures below were taken with the ESP32 plugged in and real phones around it (the header shows LIVE DEVICE), not with the simulator.

**Data path.** Every hop from the phones to the browser, with its rate, its age and its state. Here the serial link carries 1.3 lines per second and phone FI is marked as a team phone, so it never triggers the victim rule.

![Devices and data path page, live](docs/images/live/dashboard_data_path.png)

**Signal trends.** RSSI of one phone over the last 90 s with the -70 dBm alert band, and below it the number of phones after grouping compared with the raw radio addresses.

![Trends page, live](docs/images/live/dashboard_trends.png)

**Node-RED flow.** The MQTT inputs on the left, the rescue core, the alarm hub and the exam controller in the middle, and the dashboard widgets and CSV logs on the right. The status under the core node reads "ESP32 live".

![Node-RED editor with the RubbleSeek flow](docs/images/live/nodered_editor.png)

**Field trainer.** A 3D game in the phone app to practise the search before doing it for real. It uses the same signal model and the same buzzer rules as the firmware.

![Field trainer, rescue mission](docs/images/trainer/07_rescue_play_1440x900.png)

## What is in the repository

| Folder | Content |
|---|---|
| `firmware/course/` | Firmware used for the demo (PlatformIO env `course`): radio scan, tracking, buzzer, LED, button, serial protocol |
| `firmware/seeker/` | Full seeker firmware: Wi-Fi sniffer, BLE scan, tracker, guidance, GATT server for the app, LoRa, GPS, SD logger, self-test |
| `firmware/command_post/`, `firmware/tag/`, `firmware/uno_display/` | Command post (LoRa receiver), calibration tag and the optional Uno display |
| `include/` | `config.h` (all pins and radio settings in one place), LoRa packet format |
| `gateway/` | `gateway.py`: serial to MQTT bridge, with a simulated ESP32 (`--sim`) for testing without hardware |
| `nodered/` | Flow generator (`build_course_flow.py`), the generated flow, and the HMI sources (`hmi/functions`, `hmi/widgets`) |
| `app/` | Phone app (Rescue, Exam, Command post), the 3D field trainer in `app/trainer/` and the 3D build guide in `app/guide/` |
| `mobile/` | Capacitor project that packages `app/` as an Android app |
| `cad/` | Blender script for the device models, and the models themselves in `cad/out/` (printable STL + GLB) |
| `game/` | Design notes and Blender-made assets for the trainer |
| `explainer/` | Interactive explainer of the detection physics |
| `analysis/` | Log summary and the exam locating simulations |
| `docs/` | Project brief, wiring, assembly, protocol, build guide, design notes and screenshots |
| `tools/` | `run_course.sh` starts the whole chain, `web-server.mjs` serves the app |

Start with `docs/PROJECT_BRIEF.md` for the full design, `docs/COURSE_PROTOCOL.md` for the serial format and MQTT topics, and `docs/WIRING.md` for the pin-by-pin wiring.

## Hardware

- ESP32-WROOM-32 DevKit (the seeker)
- Passive buzzer on GPIO25, push button on GPIO27, status LED on GPIO2
- SSD1306 OLED or 16x2 I2C LCD (SDA 21, SCL 22)
- For the full seeker: SX1278 LoRa 433 MHz, NEO-6M GPS, MPU-6050, microSD

![Seeker wiring](docs/images/wiring_seeker.png)

## 3D models

Every device has a printable case and lid (STL, in millimetres) and a full 3D assembly with the boards, modules and antenna (GLB). They are in `cad/out/<device>/` and are all generated by `cad/build_devices.py` in Blender, so a change of size or layout is made in the script, not by hand. GitHub shows the STL files in its 3D viewer, and the GLB files open in any glTF viewer or in Blender.

| Device | Role | Files |
|---|---|---|
| Handheld seeker | the device the rescuer carries | `cad/out/handheld/` |
| Command post | receives the finds over LoRa | `cad/out/cp/` |
| Corner seeker | one of the fixed seekers of the exam room | `cad/out/corner/` |
| Calibration tag | optional beacon for calibrating the exam room (not used in the current setup) | `cad/out/tag/` |

| Handheld seeker, exploded | Handheld seeker, closed |
|---|---|
| ![Handheld seeker, exploded view](docs/images/cad/handheld_exploded.jpg) | ![Handheld seeker, closed](docs/images/cad/handheld_final.jpg) |
| **Command post, exploded** | **Corner seeker, closed** |
| ![Command post, exploded view](docs/images/cad/cp_exploded.jpg) | ![Corner seeker, closed](docs/images/cad/corner_final.jpg) |

The same handheld model is used in the 3D build guide of the phone app (`app/guide/`), which walks through the assembly step by step.

## Running it

You need PlatformIO, Python 3 with `gateway/requirements.txt`, Node.js with Node-RED, and Mosquitto.

```bash
# 1. Flash the firmware
pio run -e course -t upload

# 2. Start the broker, Node-RED and the gateway in one go
tools/run_course.sh /dev/cu.usbserial-XXXX     # with the ESP32 on USB
tools/run_course.sh                            # without hardware: the gateway simulates the ESP32

# 3. Open the dashboard
open http://127.0.0.1:1895/dashboard
```

The first run installs Dashboard 2.0 in `nodered/userdir/`. To change the flow, edit the files in `nodered/hmi/` and run `python3 nodered/build_course_flow.py`.

The phone app works in any browser: `node tools/web-server.mjs` serves the `app/` folder. The Android version is built from `mobile/` with `npx cap sync android` and Gradle.

## Results on the real board

- Round trip from the dashboard to the ESP32 and back (`PING`): 7 ms.
- New radio reading to the browser: 34 ms median.
- Telemetry on time: status every 1 s, device list every 3 s, track line every 0.5 s.
- Victim rule: the alert reaches the seeker after 20 s and only once per phone.
- After the learning phase, false victim alerts in a busy room went from 55 to about 3 per hour.

## How the project grew

1. **Listen.** Wi-Fi probe sniffer on channels 1, 6 and 11 and a passive BLE scan, with hashed addresses and CSV logs.
2. **Full prototype.** Tracker, guidance, LoRa find packets with ACK, GPS, the command post and the phone app, first in simulation.
3. **One-board version.** Radio and button as sensors, buzzer and display as actuators, a Python gateway to MQTT and a Node-RED dashboard.
4. **Operator dashboard.** Eight pages with alerts and their life cycle, trends, the data path, rescue spots and the exam room.
5. **Field trainer and build guide.** A 3D training game and a 3D assembly guide inside the phone app.
6. **Real hardware.** Tested on the real board: false alerts fixed, latency cut, tracking made stable in a busy room, LED and button feedback added.

The details of each step are in `docs/CHANGELOG.md`.

## Limits

- A phone that is switched off, flat or in flight mode sends nothing and cannot be found.
- RSSI through rubble depends a lot on the material, so the distance is always shown as a range, never as one number.
- The LoRa module and the SD card share one SPI bus. The next step is to move the SD card to its own bus.
- The exam room with four seekers has only run in simulation so far.

## Privacy and ethics

The seeker reads signal metadata only: no SSIDs, no payloads, and MAC addresses are hashed with a salt that changes at every boot. Raw logs are deleted after analysis. Exam mode is only meant to be used with the exam centre's permission and with students informed beforehand, and an alert is a reason to look, never a proof.

## License

The code, documentation, models and images in this repository are released under the MIT License (see `LICENSE`). Third-party parts keep their own licenses: three.js in `app/vendor/three` (MIT, see its `LICENSE`) and the Poly Haven textures used for the game bakes (CC0, listed in `game/ASSET_LICENSES.md`).

Ghali Dairi
