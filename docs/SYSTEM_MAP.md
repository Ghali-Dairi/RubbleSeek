# RubbleSeek — system map

Which board does what, how it talks, what it shows, and which dashboard it feeds.
One firmware (`seeker`) runs on every seeker; its role comes from the id stored in flash (`id <n>` in the serial monitor).

## 1. Boards and roles (4 × ESP32 DevKit, no ESP32-CAM)

Two ESP32s you own + two you buy. Modes are never used at the same time, so boards change role with `id <n>`.

| Board | Case | Rescue mode | Exam mode | Firmware / id |
|---|---|---|---|---|
| **ESP32 #1** | amber handheld (OLED, buzzer, MARK, LoRa, GPS, MPU, SD) | **Handheld seeker S5** | **Handheld S5**: calibration beacon while learning the room, then patrol / hotter-colder at the desk | `seeker`, `id 5` |
| **ESP32 #2** | graphite (OLED, LoRa, SD) | **Command post** | **Fixed seeker S3** (flash `seeker`, `id 3`) | `command_post` ↔ `seeker` |
| **ESP32 #3** (new) | white corner case (OLED) | spare / 2nd handheld | **Lead seeker S1** (talks to the proctor's phone) | `seeker`, `id 1` |
| **ESP32 #4** (new) | white corner case | spare | **Fixed seeker S2** | `seeker`, `id 2` |

- **Calibration needs no extra board:** the handheld broadcasts its own beacon; the seekers fingerprint it at every table.
- **Exam accuracy with this set** (3 fixed seekers + calibration, simulated): 63 % exact table, 79 % within one table on a
  4×5 grid (71 % / 89 % in a U-shape); the handheld's patrol then confirms the exact desk.
  A 5th ESP32 as a 4th fixed seeker raises this to 79 % / 92 % (`analysis/sim_exam_fingerprint_results.json`).
- Place S1–S3 as a triangle: two front corners + the middle of the back wall.

## 2. Links between devices

```
RESCUE
  victims' phones ──(Wi-Fi probes, BLE adverts, Find My beacons: passive)──► Handheld S5
  Handheld S5 ──BLE GATT, passkey──► Rescuer's phone   (app · Rescue mode: Scan / Track / Finds)
  Handheld S5 ──LoRa 433 MHz, ACK──► Command post ESP32
  Command post ──Wi-Fi SoftAP "RubbleSeek-CP", HTTP /api/state──► Team leader's phone (app · Command post mode)
                                                              └─► laptop: Node-RED dashboard (optional, research logging)

EXAM
  students' phones ──(passive)──► S1 S2 S3 (fixed)  and  Handheld S5 (patrol)
  S2 S3 S5 ──ESP-NOW reports──► S1 (lead)            S1 ──ESP-NOW session beacon + patrol list──► S2, S3, S5
  Handheld S5 beacon (carried table to table while learning) ──► S1..S3 (table fingerprints)
  S1 ──BLE GATT, passkey──► Proctor's phone (app · Exam mode: Room / Phone check)
```

## 3. Interfaces per board (pins in `include/config.h`)

| Board | Bus / interface | Connected to | Purpose |
|---|---|---|---|
| **Handheld S5** | VSPI (18/19/23, CS 5) | SX1278 LoRa | finds to the command post |
| | VSPI (CS 13) | microSD | CSV logs (Wi-Fi, BLE, events, finds) |
| | UART2 (16/17, 9600 8N1) | NEO-6M GPS | position + UTC time |
| | I²C (21/22) | OLED 0x3C, MPU-6050 0x68 | UI; heading + steps (direction sweep, search trail) |
| | LEDC PWM (25) | passive buzzer | hotter/colder pitch |
| | GPIO 27 interrupt | MARK button | short = track / mark, long = stop |
| | 2.4 GHz radio | Wi-Fi promiscuous + BLE scan + BLE GATT + ESP-NOW | sensing, phone link, exam patrol |
| **Command post** | VSPI | SX1278 LoRa, microSD | receive finds, send ACK, log `cp_rx.csv` |
| | I²C | OLED | last spot, packet count |
| | Wi-Fi SoftAP + HTTP | phones / laptop | `/` web page, `/api/state` JSON |
| | UART2 (optional) | Arduino Uno + LCD | only if you want the TP2 UART demo |
| **S1 lead** | 2.4 GHz | BLE GATT (phone), ESP-NOW, sniffing on channel 1 | exam fusion, alerts |
| | I²C (optional) | OLED | "EXAM S1 · 4/4 seekers · alerts" |
| **S2–S3 fixed** | 2.4 GHz | ESP-NOW to S1, sniffing | per-seeker RSSI of every device |

## 4. Dashboards: which one, where, and why

| Who | Device it runs on | What it shows | Source |
|---|---|---|---|
| **Rescuer** | phone, app **Rescue** mode | radar, insight banner, phone list with trends, Track gauge + hotter/colder, **direction sweep**, search trail, finds + LoRa ACK | BLE GATT from handheld |
| **Team leader (main dashboard)** | phone, app **Command post** mode (Apple-style) | live spots map, KPIs, spot list by status, delivery ratio per seeker, RSSI/SNR | Wi-Fi HTTP from command post |
| **Proctor** | phone, app **Exam** mode | modular room editor, calibration, located alerts (row/column), seats with alerts, patrol with hotter/colder | BLE GATT from S1 |
| Research / report | laptop, **Node-RED** Dashboard 2.0 (`nodered/flows.json`) | same command-post data + CSV log for RQ5 | Wi-Fi HTTP from command post |
| On the devices | 0.96" OLED | short status only (no big screens needed) | local |

**Decision: the phone is the main dashboard for every role** (portable, always charged, no extra hardware).
The OLEDs only confirm status at a glance. Node-RED stays optional, for logging experiments on a laptop.

## 5. App technology: native app with an HTML UI (not Flutter)

The app ships as a **real installable app** (Android APK, iOS via Xcode) built with **Capacitor**: the UI is HTML/CSS/JS,
the Bluetooth and networking are **native** (`@capacitor-community/bluetooth-le`, `CapacitorHttp`).

| | Capacitor (chosen) | Flutter |
|---|---|---|
| Native BLE on Android + iOS | yes (plugin) | yes (`flutter_blue_plus`) |
| iPhone support | yes | yes |
| Already built and tested | **yes, all 3 modes + simulator** | no, full rewrite (~2 500 lines of UI) |
| Same code also runs as a website / PWA (demo, Chrome) | yes | partly |
| Visual quality | decided by the design (Apple-style command post, rescue/exam palettes) | same |

Flutter would not add a feature the project needs; it would cost the remaining weeks. The quality comes from the design.
