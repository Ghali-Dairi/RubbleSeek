# RubbleSeek: phone-signal survivor locator

Project brief: goals, architecture, protocols and rules. Read it before changing the code.

## 1. What we are building

RubbleSeek is a handheld ESP32 device that helps rescuers find people trapped under collapsed buildings by detecting the phones they carry. Phones in standby keep transmitting Wi-Fi probe requests and Bluetooth Low Energy (BLE) advertisements. The **seeker** listens passively for these signals (no app needed on the victim's phone). It groups randomised addresses into individual phones, guides the rescuer with a hotter/colder buzzer and display, and sends each find (GPS position, phone count, signal strength) over LoRa to a **command post**.

Context: the Al Haouz earthquake (Morocco, 8 Sep 2023) killed 2,946 people. The goal is a **working prototype** plus a research report.

### Two modes, one device
The same hardware and the same listening pipeline serve two modes, chosen in the app after pairing:

| | **Rescue mode** (main research contribution) | **Exam mode** (second application) |
|---|---|---|
| Goal | Find people trapped under rubble | Alert a proctor to phones in use during an exam |
| Place | Outdoors, collapse site | Indoors, one exam room |
| Seekers | 1 handheld, walked by a rescuer | 2–4 fixed seekers in the room corners |
| Key signal | Any phone presence + RSSI gradient | A phone that is *new* (not in the room baseline), and especially one that is *sending data* |
| Output | Find packets with GPS over LoRa to command post | Zone alerts (A1…C4) on the proctor's phone + session report |
| Section | §5–§7 | §8 |

Prior art note: exam-room phone/Bluetooth detectors already exist (GitHub ESP32 projects, MDPI Data 2024). The novelty of exam mode here is **baseline learning + data-burst detection + multi-seeker zoning**, reusing the rescue pipeline. Rescue mode stays the core of the report.

### Research gap we address
- Closest work (Tai & Yu, Sensors 2022) needed an app running on the victim's phone, used a laptop, ignored MAC address randomisation and never tested real rubble.
- MAC de-randomisation research (Politecnico di Milano 2024) uses PC Wi-Fi adapters, not a handheld microcontroller.
- Nobody has measured detection through Moroccan building materials (earth bricks, stone, concrete blocks, soil).

### Research questions (every feature should help answer one)
- **RQ1 Burial:** detection range and RSSI attenuation through cardboard, earth brick, concrete block, stone and soil at 0–1 m depth, for Wi-Fi vs BLE.
- **RQ2 Standby behaviour:** how often phones transmit in standby (screen off, battery saver; Android vs iPhone) → time to first detection.
- **RQ3 Counting:** device-count accuracy of our fingerprinting vs a naive MAC count, with 1–6 hidden phones.
- **RQ4 Locating:** error of hotter/colder search vs a multi-point RSSI fit (baseline: 2–5 m in Tai & Yu).
- **RQ5 Reporting:** LoRa packet delivery ratio, latency and range; seeker battery life.
- **RQ6 Exam detection:** detection rate of a phone actively used (messaging, browsing, hotspot) vs on standby vs in flight mode, and time to first alert.
- **RQ7 Exam zoning and false alarms:** zone accuracy with 2 vs 4 seekers in a real classroom, and false alarms per hour after baseline learning.

## 2. System architecture

```
[victim phones] --Wi-Fi probe req / BLE adv--> [SEEKER: ESP32 + GPS + LoRa + LCD + buzzer + SD + MPU-6050]
                                                   |  BLE GATT (passkey pairing)
                                                   v
                                           [phone companion app]
SEEKER --LoRa 433 MHz find packets--> [COMMAND POST: ESP32 + LoRa + SD] --UART--> [Arduino Uno + I2C LCD]
```

Three firmware targets + one app:
1. `firmware/seeker` – ESP32 handheld (sniffing, fingerprinting, guidance, GATT server, LoRa TX).
2. `firmware/command_post` – ESP32 LoRa receiver, ACKs, SD log, forwards to Uno over UART.
3. `firmware/uno_display` – Arduino Uno, shows spot list on 16×2 I2C LCD.
4. `app/` – phone companion app (Web Bluetooth PWA; screens: Pair, Scan, Track, Finds).
5. `analysis/` – Python scripts/notebooks for the experiments (CSV from SD cards).

## 3. Hardware inventory (owned unless noted)

- ESP32 DevKit boards (≥2), Arduino Uno + starter kit (buzzer, push buttons, LEDs, resistors)
- 2× LoRa SX1278 433 MHz (Ra-02 style)
- NEO-6M GPS, MPU-6050, DS3231 RTC, microSD module, DHT22, DS18B20
- I2C 16×2 LCD, LM2596 buck converters
- ESP32-CAM (optional void camera, later phase)
- Nothing to buy for the core project. Test material: bricks, concrete block, soil, cardboard, volunteer phones.

## 4. Pin map

### Seeker (ESP32-WROOM-32 38-pin USB-C board; pins printed G<n>, same GPIO numbers)
| Function | Pins | Notes |
|---|---|---|
| LoRa SX1278 (VSPI) | SCK 18, MISO 19, MOSI 23, NSS 5, RST 14, DIO0 26 | 3.3 V only |
| microSD (shared SPI) | CS 13 | separate CS from LoRa |
| GPS NEO-6M (UART2) | GPS TX → GPIO16, GPS RX ← GPIO17 | 9600 baud |
| I2C bus | SDA 21, SCL 22 | LCD 0x27, MPU-6050 0x68 |
| Buzzer (LEDC PWM) | GPIO25 | pitch = proximity |
| "Mark find" button | GPIO27, INPUT_PULLUP, interrupt | debounce 50 ms |
| Status LED | GPIO2 | |

If the DS3231 is ever added to the same bus, it also uses 0x68: tie MPU-6050 AD0 high (→ 0x69). The seeker uses GPS time, so the RTC is optional here.

### Command post
- ESP32: LoRa on the same pins as the seeker, SD CS 13.
- UART to Uno: ESP32 TX2 (GPIO17) → Uno D10 (SoftwareSerial RX). Uno D11 (TX) → voltage divider (1 kΩ / 2 kΩ) → ESP32 GPIO16. Common GND. 9600 baud.
- Uno: I2C LCD on A4/A5 (0x27).

## 5. Seeker firmware design

Framework: PlatformIO + Arduino-ESP32. Use FreeRTOS tasks, no long `delay()` calls in loops.

Tasks:
1. **WiFiSniffTask** – promiscuous mode, filter management frames subtype 0x04 (probe request). Hop channels 1 → 6 → 11 every 200 ms (configurable). Keep only metadata: timestamp, channel, RSSI, source MAC (hashed), locally-administered bit, sequence number, and an ordered list of Information Element IDs + selected IE contents (supported rates, HT/VHT capabilities, extended capabilities, vendor OUIs). **Never store SSIDs** (they reveal people's home networks).
2. **BleScanTask** – NimBLE-Arduino passive scan, keep RSSI, address type, address (hashed), manufacturer company ID, TX power, payload length, advertising interval estimate.
3. **FingerprintTask** – every 2 s, cluster observations into devices:
   - Wi-Fi: key = hash of (IE ID order + capability IE contents + vendor OUIs); merge MACs sharing a key whose sequence numbers continue (gap < 64) within 60 s.
   - BLE: merge random addresses with the same company ID, payload length and TX power whose appearances do not overlap in time.
   - Output a device table: id, sources (Wi-Fi/BLE), merged address count, smoothed RSSI, last seen.
   - Keep the naive MAC count alongside for RQ3.
4. **GuidanceTask** – for the tracked device: 1-D Kalman filter on RSSI (start Q = 0.01, R = 4, tune), trend over 5 s windows → state HOTTER / COLDER / STEADY. Buzzer PWM frequency 400–2000 Hz mapped to smoothed RSSI (−95…−40 dBm). LCD line 1: `2 DEV  #1 -58dBm`, line 2: bar + HOTTER/COLDER.
5. **GpsTask** – TinyGPSPlus on UART2, provides UTC time + position + fix quality.
6. **LoRaTask** – sends find packets, waits for ACK (timeout 2 s, 3 retries), queues unsent finds on SD.
7. **GattServer** – custom service, passkey pairing (`ESP_IO_CAP_OUT`: the seeker shows the 6-digit passkey on its LCD, the phone types it). Bonding enabled.
8. **Logger** – CSV to SD: `/logs/wifi_YYYYMMDD.csv`, `/logs/ble_….csv`, `/logs/finds.csv`, `/logs/exp_<tag>.csv`.

State machine (TP1 style): `PAIRING → SCAN → TRACK → FOUND → SCAN`. Button press in TRACK = mark find.

Distance estimate (display only, always shown as a range): `d = 10^((RSSI_1m − RSSI) / (10·n))`, with RSSI_1m and n calibrated per material in RQ1. Show as "≈ 1–3 m", never a single number.

## 6. BLE GATT service (seeker ↔ phone app)

Service UUID `6b3d0000-5265-6b21-9e1a-52554242534b` (base; characteristics increment the first block).

| Characteristic | UUID suffix | Props | Payload |
|---|---|---|---|
| Status | 0001 | read, notify | JSON: `{"gps":3,"lora":1,"bat":78,"ch":6}` |
| Devices | 0002 | notify (1 Hz) | JSON array, max 8: `[{"id":"A","src":"wb","n":5,"rssi":-58,"age":2}]` |
| Track | 0003 | write | device id to track, or "" to stop |
| Command | 0004 | write | `mute`, `unmute`, `mark`, `exp:<tag>` |
| Finds | 0005 | read, notify | JSON array of finds with status |
| Guidance | 0006 | notify (4 Hz) | `{"rssi":-58,"trend":"hot","dmin":1,"dmax":3}` |

All characteristics require an encrypted, authenticated link (passkey). Keep payloads under the negotiated MTU (request MTU 247).

## 7. LoRa protocol

Radio: 433.175 MHz, SF9, BW 125 kHz, CR 4/5, sync word 0x12, TX power 14 dBm. Check ANRT (Morocco) rules for 433 MHz short-range devices and keep duty cycle ≤ 1 %.

Packed little-endian structs, with CRC handled by the radio:

```c
struct FindPacket {        // seeker -> command post, 24 bytes
  uint8_t  magic;          // 0xB5
  uint8_t  type;           // 1 = FIND, 2 = STATUS_UPDATE
  uint8_t  seekerId;
  uint8_t  seq;
  uint32_t utc;            // seconds since epoch (GPS)
  int32_t  lat_e6;         // degrees * 1e6
  int32_t  lon_e6;
  int8_t   rssi;           // strongest smoothed RSSI at the spot
  uint8_t  phones;         // fingerprinted device count
  uint8_t  status;         // 0 dig here, 1 team on site, 2 person found
  uint8_t  hdop_x10;
  uint16_t spotId;
  uint16_t reserved;
};
struct AckPacket { uint8_t magic, type /*=3*/, seekerId, seq; };
```

Command post replies with an ACK echoing seekerId + seq, logs RSSI/SNR of each received packet (for RQ5), and forwards a line `SPOT,<id>,<phones>,<rssi>,<status>` to the Uno.

## 8. Exam mode

Setup (proctor, before students enter):
1. Place 2–4 seekers at known corners/walls of the room, powered by USB. One is the **lead** seeker connected to the proctor's phone over BLE; the others report to it over LoRa (or ESP-NOW if all are in one room).
2. Start a session in the app with the room name and zone grid (default 3 rows × 4 columns, A1…C4).
3. **Baseline learning (5 min):** every device heard is added to an ignore list (projector, room access points, proctors' phones). Proctors' phones can also be added by holding them next to a seeker for 10 s.

During the exam:
- **Presence alert (low priority):** a device not in the baseline is heard repeatedly (≥ 3 times in 2 min) above an RSSI threshold (calibrated so devices outside the room stay below it).
- **Active-use alert (high priority):** a burst of Wi-Fi data/QoS-data frames or many BLE connection events from a non-baseline device (default ≥ 20 frames in 20 s). Count frames only; never read payloads.
- **Zone estimate:** compare smoothed RSSI of the same device at all seekers. With 2 seekers give front/back half; with 4, the cell whose expected RSSI pattern (from a 2-minute calibration walk with a test phone) is closest (nearest-neighbour fingerprint).
- Proctor closes each alert as "Checked, nothing" or "Phone found". These labels are the ground truth for RQ6/RQ7.
- End of session: report CSV + summary (alerts, zones, outcomes, false-alarm rate).

Exam-mode rules:
- Only with the exam centre's written authorisation and with students informed beforehand (notice on the door / exam rules).
- An alert is a cue to look, never proof. The app must say so on screen and in the report.
- No identities: devices are shown as zones and hashed IDs only; logs deleted after the session report is saved.
- Phones that are off or in flight mode with radios disabled cannot be detected: state this limitation.

Extra GATT characteristics (exam mode): `Mode` (0007, read/write: `rescue` | `exam`), `Session` (0008, write: start/stop/baseline), `Alerts` (0009, notify: `{"zone":"B2","kind":"active","frames":38,"rssi":-61,"t":"10:42"}`), `AlertAction` (000A, write: `<alertId>:none|found`).

Exam log: `exam_<room>_<date>.csv`: `t_ms,alert_id,kind,zone,device_hash,frames,rssi_by_seeker,outcome`.

## 9. Phone companion app (`app/`)

- Progressive web app using Web Bluetooth (Chrome on Android), so no app store is needed. Plain HTML/CSS/JS, no build step required.
- Screens (match the design canvas "RubbleSeek App"): **Pair** (choose seeker, passkey), **Mode** (Rescue or Exam). Rescue: **Scan** (phone count, range rings, device list closest first), **Track** (distance range, FAR→NEAR gauge, HOTTER/COLDER, 30 s RSSI chart, mute, "Mark find here"), **Finds** (sketch map, spot list, status buttons). Exam: **Phone check** (session timer, seekers online, ignored devices, room zone grid, proctor alerts with "Checked, nothing" / "Phone found", end session and save report).
- Each mode has its own palette so they are never confused:
  - **Rescue (dark, night-ready field instrument):** ground `#0a0d0e`, surfaces `#121719`, hairlines `#1d2529`, text `#eef2f3`, muted `#9fabb1`, accent hi-vis amber `#ffb020`, "very close" red-orange `#ff6a3d`, "cold" blue `#4aa3ff`, found green `#5fd6a0`. Headings in Barlow Condensed (uppercase labels).
  - **Exam (light, calm, institutional):** ground `#f4f5fb`, cards `#ffffff`, lines `#e1e3ef`, ink `#161a3a`, muted `#5d6283`, accent indigo `#4b3fe0`, active-use alert magenta `#d62f6c`, standby blue `#1676b3`, OK green `#13875a`. Headings in Bricolage Grotesque.
  - Pair and Mode screens are neutral graphite (`#14181b`) and preview both palettes.
- Shared fonts: IBM Plex Sans (body), IBM Plex Mono (signal values). Touch targets ≥ 44 px.
- Rescue extras: full-circle range radar with sweep, telemetry strip (GPS accuracy, LoRa, BLE link, battery), air-activity bars per Wi-Fi channel / BLE advertising channel, FAR→NEAR heat gauge (blue→amber→red), search trail of the last 10 steps (MPU-6050 step count). Exam extras: baseline-learning countdown, room plan with seekers S1–S4, zone map, exam activity timeline.
- Distances always shown as ranges. Coordinates and values in mockups are examples.

## 10. Experiments and data formats

All logs are CSV with a header row; timestamps in ms (see `t_src`). Repo docs: `docs/WIRING.md`, `docs/ASSEMBLY.md`, `docs/DESIGN.md`, images in `docs/images/`.

- `wifi_<session>.csv`: `t_ms,ch,rssi,mac_hash,local_bit,seq,ie_hash,t_src`
- `ble_<session>.csv`: `t_ms,rssi,addr_hash,addr_type,company_id,tx_power,len,t_src`
- `events_<session>.csv`: `t_ms,event,detail,t_src` (boot, button, tag, pause, resume markers)
- `<session>` = GPS date `YYYYMMDD` when the GPS has time at the first write, else a boot counter `bNNNN`. `t_src` = `gps` (UTC ms) or `boot` (ms since boot).
- `devices_*.csv`: `t_ms,device_id,n_addrs,src,rssi_smoothed`
- `finds.csv`: `utc,spot_id,lat,lon,rssi,phones,status,acked,retries`
- `exp_<tag>.csv`: free-form per experiment, tag set from the app (`exp:brick_30cm_android1`).

`analysis/` (Python, pandas + matplotlib): attenuation per material (RQ1), inter-transmission time CDF per phone (RQ2), counting error vs truth (RQ3), location error stats (RQ4), LoRa PDR/latency (RQ5).

## 11. Milestones (8 weeks)

1. **Listen** – promiscuous Wi-Fi + BLE scan, CSV to SD. Done when your own phone's probes and adverts appear in the logs.
2. **Standby study (RQ2)** – logging sessions with several phones, screen off / battery saver.
3. **Fingerprint (RQ3)** – device clustering; report device count vs naive MAC count.
4. **Burial tests (RQ1)** – material × depth matrix; attenuation table.
5. **Guidance** – Kalman RSSI, buzzer, LCD, button, state machine.
6. **Locating (RQ4)** – grid tests; hotter/colder vs multi-point fit.
7. **LoRa + command post (RQ5)** – find packets with ACK, Uno LCD, range walk.
8. **App + exam mode + demo** – Web Bluetooth app with both modes; exam mode = baseline learning, data-burst alerts, zoning with 2 seekers (RQ6–RQ7) in a classroom with volunteers; brick-pile rescue demo; ethics section; report figures. Optional: ESP32-CAM void camera.

## 12. Privacy, ethics and safety rules (non-negotiable)

- Read signal metadata only. Never store or display SSIDs, payload contents, or raw MAC addresses.
- Hash MACs with a random per-session salt (SHA-256, keep first 8 bytes); rotate the salt at every boot.
- Delete raw logs after each experiment's analysis is done.
- Test only with our own phones and volunteers who agreed. Do not deploy the sniffer in public places.
- No transmissions that impersonate access points or devices. The seeker never sends Wi-Fi frames.
- State limitations honestly: phones that are off, flat or in flight mode cannot be detected.

## 13. Coding conventions

- PlatformIO project with environments `seeker`, `command_post`, `uno_display`. Build: `pio run -e seeker`; upload: `pio run -e seeker -t upload`; monitor: `pio device monitor -b 115200`.
- Libraries: `sandeepmistry/LoRa`, `mikalhart/TinyGPSPlus`, `h2zero/NimBLE-Arduino`, `marcoschwartz/LiquidCrystal_I2C`, `adafruit/Adafruit MPU6050`, Arduino `SD`.
- Keep pins and radio settings in `include/config.h`, one place only.
- Each module in its own `.h/.cpp` pair (`sniffer`, `ble_scan`, `fingerprint`, `guidance`, `gps`, `lora_link`, `gatt`, `logger`).
- Non-blocking code, FreeRTOS queues between tasks, no `String` concatenation in hot paths.
- Every new feature comes with a serial debug command or a log line we can use as evidence in the report.
- Write short comments explaining *why*, and keep a `docs/CHANGELOG.md` entry per milestone.

## 14. v0.2 decisions (read with docs/SYSTEM_MAP.md)

- Displays: SSD1306 OLED on 3.3 V (LCD still auto-detected). No Arduino Uno in the design.
- Seeker id is runtime (`id <n>`, Preferences): 1 lead, 2–4 exam corners, 5 handheld. `RS_SEEKER_ID` expands to `g_seekerId`.
- Exam: ESP-NOW between seekers on fixed channel 1; session salt from the lead; side seekers report per-device RSSI;
  calibration beacon = the handheld S5 (4 ESP32, no ESP32-CAM; `tag` env optional, unused); locating and table fingerprints run in the app (`app/room.js`).
- Patrol (verify at desk): lead broadcasts open-alert keys; handheld reports RSSI per alert; hotter/colder only once the
  handheld is in an alert's area (`VERIFY_AREA_RSSI`).
- Rescue: MPU-6050 gives relative heading + steps; the app's direction sweep uses body shadowing.
- Phone is the main dashboard for all roles (Capacitor app in `mobile/`); Node-RED is optional for research logging.
