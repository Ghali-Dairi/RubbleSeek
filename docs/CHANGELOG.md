# Changelog

## Milestone 0 – project setup
- PlatformIO project with `seeker`, `command_post`, `uno_display` environments; all pins in `include/config.h`.
- Wiring and assembly drawings in `docs/images/`.

## Milestone 1 – Listen (starter, not yet compiled)
- Wi-Fi probe-request sniffer, channels 1/6/11, 200 ms hop. SSID content is never read.
- Passive BLE scan (NimBLE-Arduino 1.4.x), duplicates kept for transmission-rate analysis.
- MAC addresses hashed with SHA-256 and a new random salt per boot.
- CSV logs on SD: `wifi_<session>.csv`, `ble_<session>.csv`, `events_<session>.csv`. Session = GPS date or boot counter.
  Each row has a `t_src` column (`gps` = UTC ms, `boot` = ms since boot).
- Serial commands: `h s x p r f t <tag>`. Button writes a `button` marker.
- Hardware self-test (`x`): LCD, MPU-6050, SD, LoRa, GPS, buzzer, LED, button.
- To do: build and test on hardware.

## v0.2 – full prototype (compiled + simulated, not yet run on hardware)
- **Review fixes:** SPI bus mutex (LoRa + SD), atomic drop counter, salted IE fingerprint, GPS snapshot, LoRa 10 dBm,
  packed + static_assert LoRa structs, radio-time modes (`radio shared|wifi|ble`) for fair Wi-Fi vs BLE comparisons.
- **Seeker:** device tracker (MAC de-randomisation, Kalman RSSI, naive count), guidance (hotter/colder, buzzer, distance range),
  BLE GATT server with passkey (10 characteristics), LoRa finds with ACK/retries/1 % duty budget, OLED or LCD auto-detect,
  MPU-6050 heading + steps (direction sweep, search trail), Find My beacon counter, runtime seeker id (`id <n>`).
- **Exam:** multi-seeker over ESP-NOW (session salt, reports, self-calibration links), calibration tag (ESP32-CAM, `tag` env),
  patrol / verify at desk with the handheld, row/column locating with fingerprints and learning from confirmations.
- **Command post:** LoRa receiver + ACK + dedupe, delivery ratio from sequence gaps, SD log, OLED, Wi-Fi SoftAP dashboard + `/api/state`.
- **App** (`app/`, `mobile/`): Rescue, Exam and Command-post modes, simulator for every screen, native Android/iOS build (Capacitor).
- **Node-RED** (`nodered/flows.json`), **CAD** (`cad/`: printable STL, GLB, Blender files, videos), **analysis** simulations.

## v0.2.1 — OLED simulator, 38-pin board
- Firmware draws every OLED frame into a 128×64 canvas; `oled on|off` streams it over serial as `@OLED <base64>` (plus `@BEEP <hz>`), `btn` / `btn long` press MARK virtually.
- `tools/oled_sim/`: Chrome page (Web Serial) that shows the live OLED, plays the beeps and has a virtual MARK button; demo mode without a board uses a JS port of `renderOled()`.
- Fixed: Track screen FAR/NEAR labels were drawn at y=58 and lost their bottom pixel row; bar and labels moved up 2 px.
- CAD and docs: ESP32-WROOM-32 38-pin USB-C board (pins printed G<n>), 13×8 mm USB-C slots; MARK is a 4-leg tactile switch wired on diagonal legs.
- Fixed (found on the first real board): boot loop `assert failed: xQueueSemaphoreTake` — the guidance task called
  `examProbeKey()` before `examBegin()` created the exam mutex. The mutex is now created at static init.
- `pins` serial command: wire check for the SPI bus (MISO held by a module?) and LoRa DIO0 (module powered?).

## v0.3 – IoT course version (2026-11-09)
- `course` firmware env: one ESP32, radio RSSI + button → buzzer + 16×2 LCD, line protocol over USB serial
  (status, devices, track, events, acks; commands TRACK/STOP/MARK/MUTE/RADIO/THRESH/ALERT/LCD/BEEP/PING).
- `gateway/gateway.py`: serial ⇄ MQTT translator on `GUID/telemetry/*`, `GUID/events`, `GUID/ack`, `GUID/commands`,
  `GUID/gateway` (retained + last will); command validation; `--sim` (fake ESP32) and `--manual` (input/print) modes.
- `nodered/course_flow.json`: Dashboard 2.0 page with live status, tracking gauge/charts, phones table (tap to track),
  controls, marked spots, CSV event log, and the victim alert rule (strong for N s → `alert` command).
- Tested end to end in simulation with Mosquitto + Node-RED 5; not yet on hardware.

## v0.3.1 – review fixes (2026-11-10)
- Victim rule: alerts and state were kept by phone letter, so after an ESP32 reboot (letters restart at A) new phones
  never alerted. A `boot` event now re-arms alerts and clears the team list.
- Team list: "Ignore team phones (heard now)" / "Clear team list" / "Re-arm alerts"; the rescuers' own phones no longer
  raise false victim alerts.
- Dashboard controls (mute, radio, threshold) follow the device's real state from `telemetry/status`.
- Gateway: USB unplug no longer crashes it; it publishes `device-lost`, retries every 2 s and reconnects. Commands sent
  while unplugged are answered with `ok:false`. Log lines are thread-safe.

## v0.3.2 – explainer + team rule fix (2026-11-11)
- `explainer/`: 3D explainer of the physics and the telemetry (film + live page), driven by the same model as the
  firmware: link budget (free-space loss, rubble loss along the lowest-loss exit path, multipath), Kalman, buzzer,
  trend, serial lines, Node-RED rule. Video `explainer/teardown-out/RubbleSeek_explainer.mp4`.
- Team list: only phones stronger than −60 dBm are added (found by the simulation: "all phones heard in the last 10 s"
  would also have ignored a buried phone heard from 16 m away).

## v0.4 – dashboard UI (2026-11-11)
- Node-RED: one core function (telemetry, victim rule, team list, spots, inspector) feeding six custom Vue cards:
  status bar, hotter/colder (arc, trend, distance range, buzzer, 90 s chart, controls), phones by distance (log-scale
  ranges, tap to track), phones table (sparklines, rule progress, track/team per row), victim rule + device settings,
  marked spots with status (dig here / team on site / person found) + events, telemetry inspector (topic, QoS, rate,
  age, JSON) + commands and acks.
- Reboot also detected from uptime going backwards (boot event lost during a broker outage).
- Gateway simulator: phones follow a mean-reverting walk (no drift to −40 dBm over long runs).

## v0.6 – two scenarios, one dashboard (2026-11-11)
- Dashboard redesigned with one design system for both pages (Apple-style: system font, segmented controls, switches,
  grouped rows, one accent per scenario; rules from the stageshow skill). Rescue = dark/orange, Exam = light/indigo.
- Rescue: debris control (material + depth). Wi-Fi/BLE (2.4 GHz) and LoRa (433 MHz) losses, reach and link margin;
  distances corrected for the debris; new firmware command `DEBRIS <dB>` (course env builds), resent after a reboot.
- Exam: second page in the same dashboard. Exam controller in Node-RED: heartbeats of S1-S4, a seeker silent for N s is
  down -> locating adapts (table -> 6 zones -> halves -> presence) and the remaining seekers get a new layout (fewest
  metres among all rotations), MOVE commands resent until they arrive; baseline, new-phone / in-use alerts, accuracy map.
- Gateway: exam base protocol (`N`, `X` lines -> `GUID/exam/node|seen`, `MOVE/FAIL/REVIVE/PHONE` commands) and a
  simulated exam room in `--sim`. Not yet on hardware: the exam base firmware for this line protocol is still to write.

## v0.7 – operator HMI (2026-11-27)
- Node-RED dashboard rebuilt as an operator HMI (ISA-101 / ISA-18.2 style), eight pages with an icon rail:
  **Overview** (key figures, live-readings hero with dial gauges, hotter/colder and debris cards, range map with spots,
  seeker state), **Alerts** (active list with ◆ P1 / ▲ P2, Ack / Ack all / Resolve with operator name, journal with CSV
  export, 24 h summary, victim rule, team list), **Trends** (RSSI per phone over 90 s / 10 min / 1 h with the alert band
  and the nearby threshold, hover readout, phone counts vs raw addresses, sparklines), **Devices & data path** (animated
  path phones → ESP32 → USB serial → gateway → MQTT → Node-RED → HMI with each hop's health / rate / age, phones table,
  seeker settings, MQTT topic inspector, command / ack log), **Rescue spots** (dig here → team on site → person found,
  events), **Exam room** (light palette), **Explainer 3D** (served by Node-RED at `/rubbleseek/explainer`),
  **Simulation** (guided tours with "now / you should see / next", Loop, follow-the-tour, every single scenario).
- Header on every page: highest-priority alert pill (blinks until acknowledged), running tour step, SIMULATED / LIVE DEVICE,
  LIVE / LINK LOST, P1 / P2 counters, audible alert with SILENCE, operator chip. Lost link (gateway last will, seeker
  unplugged, or no telemetry for 5 s) greys every panel with a violet STALE pill; data-path lines move only while data flows.
- Alarm manager in Node-RED (hub): raise → ack → cleared (kept until acknowledged) → resolve; victim alerts and phones in use
  are P1; new phone, seeker / link lost, commands not acknowledged, LoRa margin below 10 dB are P2. Journal also written to
  `rubbleseek_alarms.csv`. Every v0.6 feature kept (victim rule, team list, debris + LoRa budget, exam controller, CSV logs).
- Source split: `nodered/hmi/theme.css`, `nodered/hmi/widgets/*.vue` (one ui-template each), `nodered/hmi/functions/*.js`;
  `python3 nodered/build_course_flow.py` assembles `course_flow.json` and checks the ui-template parser rules.
- Gateway: `--sim` honours demo scenarios on `GUID/sim` (phone appears, victim near / far, team phone, unplug / replug,
  command loss, exam phone in use / standby, exam seeker down / back, reset) and publishes the data mode on the retained
  `GUID/sim/state`; with a real ESP32 scenarios are refused. All v0.6 topics and commands unchanged.
- Screenshots from the real board: `docs/images/live/`.
- Field Trainer (`app/trainer/`): 3D search-and-rescue training game for the phone app (`openTrainer(container, {onExit, level})`,
  standalone page `app/trainer/index.html`). Five levels (open air tutorial, earth brick 30 cm, concrete block 50 cm + team
  phone decoy, two victims under 60 cm of stone, reinforced concrete 80 cm at night with a switched-off iPhone), the real
  physics + firmware pipeline (`app/trainer/physics.js`, copy of `explainer/shared/physics.js`) and the real OLED screens,
  buzzer through WebAudio, debrief with RSSI chart and path map. Screenshots: `docs/images/trainer/`.
- 3D build guide (`app/guide/`, opened from the phone app as `guide/index.html?from=app`, linked from
  `docs/HANDHELD_MOUNTING.html`): 12 steps on `handheld.glb` (camera flights, parts flying in, ghosted future parts, X-ray,
  exploded view, pin labels projected from 3D, tap a part for pins/voltage/warnings, progress saved in the browser).
  Simulations from the real firmware strings: wiring quiz per bus (traps such as GPS TX/RX not crossed, LoRa on 5 V),
  serial monitor with `x`, `pins`, `s`, `d`, `btn` and seven injectable faults (+ mystery-fault game), buzzer test with the
  guidance.cpp pitch/cadence, MARK on the 3D cap or a big button (SCAN → TRACK → FIND MARKED, LoRa ACK), power-on sequence
  with the OLED renderer port. Wires are rebuilt in JS from the CAD wire table (the GLB carries empty wire nodes); the GLB
  copy drops the unused 4 MB concrete floor textures (6.4 → 1.8 MB). Screenshots: `docs/images/guide/`.
- Phone app redesigned (`app/`, synced to `mobile/www`): new design system for the three themes (layered surfaces, floating
  tab bar, screen transitions, ripples), and a 3D layer `app/fx3d.js` (three.js r186 vendored in `app/vendor/three`, works
  offline, SVG fallbacks kept when WebGL is missing): Pair = the handheld in 3D (drag to turn, live OLED, signal rings);
  Scan = 3D sonar (rings at −55/−70/−85 dBm, sweep, one light beacon per phone, tap to track); Track = heat core inside the
  FAR→NEAR gauge, pulsing on the seeker buzzer's exact rhythm (`900 − 7·level` ms, `400 + 16·level` Hz, from
  `guidance.cpp`), with haptics and optional phone beeps, HOTTER/COLDER animation and "closing in" streak; Finds = status
  counters; Exam check = 3D room (seekers S1–S4, located alerts with uncertainty discs) or plan. Pair screen opens the Field
  Trainer and the 3D build guide.
- Exam room on real hardware: the lead seeker (id 1) now speaks the gateway's exam base protocol (`bridge on|off`,
  persisted). It prints `N,<id>,<x*10>,<y*10>,<up>,<bat>` for every seeker heard and `X,<key>,<r1>/<r2>/<r3>/<r4>,<frames>`
  for every device heard in the last second (frames = max over seekers), and answers MOVE / FAIL / REVIVE / REMOVE / AUTO /
  RESET with `A,…` lines (PHONE is refused: simulation only). `gateway.py --exam-port <S1 port>` sends `bridge on` by itself
  after the port opens. The Exam room page therefore runs on S1–S4, not only on the simulated room. Seeker builds; checked
  that every bridge line parses in the gateway (not yet run on four boards).

## v0.8 – Field Trainer as a game (2026-11-27)
- Field Trainer (`app/trainer/`): title → scenario (Rescue: collapse site | Exam: phone check) → avatar (Amina, Youssef, Salma; Blender GLBs, procedural fallback) → missions R1–R5 and E1–E4 → briefing → play → debrief; exam room with seekers S1–S4, alerts placed by `app/room.js`, handheld verify from −72 dBm, calm meter; Blender collapse-site kit loaded only for rescue; Xbox / standard gamepad support; screenshots in `docs/images/trainer/`.
