# RubbleSeek course version: architecture, data formats and topics

This is the material for the mini-report: how each component talks to the next, with the exact formats.
The project sheet (sensors, actuators, algorithm, dashboard) is in `COURSE_SHEET.md`.

## 1. Architecture

```
 victims' phones                     ESP32 (firmware/course)                 laptop
 ─────────────────                   ───────────────────────                 ──────────────────────────────────────────
 Wi-Fi probe requests ──radio──►  sensor 1: radio RSSI                      gateway/gateway.py  (Python, paho-mqtt)
 BLE advertisements   ──radio──►  sensor 2: push button      USB serial         │   text lines ⇄ JSON
                                  actuator 1: buzzer      ◄──115200 8N1──►      │
                                  actuator 2: 16x2 LCD     one line / message   ▼ MQTT (TCP 1883)
                                  local loop: RSSI → beeps                 broker.hivemq.com  (or local Mosquitto)
                                                                                │
                                                                                ▼ MQTT
                                                                           Node-RED  (nodered/course_flow.json)
                                                                             - victim alert rule
                                                                             - CSV event log
                                                                                │ websocket
                                                                                ▼
                                                                           Dashboard 2.0  http://<laptop>:1880/dashboard
```

The roles follow TP5. The **gateway only translates formats**. Decisions are made in two places:
the fast hotter/colder loop runs on the ESP32 (latency), and the victim alert rule runs in Node-RED.

## 2. Wiring (ESP32 DevKit, pins from `include/config.h`)

| Part | Part pin | ESP32 |
|---|---|---|
| 16×2 LCD with I²C backpack (0x27 or 0x3F, auto-detected) | VCC / GND | 5 V (VIN) / GND |
| | SDA / SCL | GPIO 21 / GPIO 22 |
| Passive buzzer | + / − | GPIO 25 / GND |
| Push button | one leg / diagonal leg | GPIO 27 / GND (internal pull-up, no resistor) |
| Laptop | USB | USB port of the board (also powers it) |

No other module is needed. The radio sensor is the ESP32's own 2.4 GHz radio.

## 3. Link 1: ESP32 ⇄ gateway (USB serial, 115200 8N1, ASCII lines ending in `\n`)

### ESP32 → gateway

| Line | When | Fields |
|---|---|---|
| `S,12,SCAN,-,3,5,9,C,-61,120,800,0,0,SHARED,-85` | every 1 s | uptime_s, state, target, phones_nearby, devices, naive_addrs, best_id, best_rssi, wifi_probes, ble_adverts, findmy, muted, radio, threshold |
| `D,2,C/WB/-61/1/80/3/0,A/W/-78/2/40/1/0` | every 3 s | count, then per phone `id/src/rssi/age_s/hits/addrs/findmy` (src W, B or WB), strongest first, max 8 |
| `T,C,-58,1,67,1.2,2.8,0` | every 0.5 s while tracking | id, rssi, trend (1 hotter, −1 colder, 0 steady), proximity 0–100, dmin, dmax, lost |
| `E,MARK,1,C,-55,3` | on event | `E,BOOT,<fw>` · `E,TRACK,<id>` · `E,STOP,<why>` (why = MARKED, LOST after 15 s unheard, BUTTON, CMD) · `E,BTN,SHORT\|LONG` · `E,MARK,spot,id,rssi,phones` |
| `A,MUTE,OK,ON` | after each command | command, OK or ERR, info |
| `# ...` | any time | debug text, ignored by the gateway |

### Gateway → ESP32

| Line | Effect on the actuators |
|---|---|
| `TRACK C` / `TRACK BEST` | starts hotter/colder on that phone (buzzer + LCD) |
| `STOP` | back to scan, buzzer off |
| `MARK` | marks a find: confirmation beep, `SPOT n MARKED` on the LCD, `E,MARK` event; while tracking it also ends the search (`E,STOP,MARKED`, guidance beeps stop) |
| `MUTE ON` / `MUTE OFF` | silences the guidance beeps (alarms still play) |
| `RADIO SHARED\|WIFI\|BLE` | which signals the radio listens to |
| `THRESH -80` | RSSI needed to count a phone as "nearby" (−100…−30) |
| `ALERT C` | alarm (one group of 3 beeps at 2.6 kHz) and `!! VICTIM? C` on the LCD for 8 s; the same phone does not re-sound within 60 s (ack info `repeat-quiet`). A button press then tracks C. Node-RED sends at most one ALERT per 30 s and, on a live seeker, ignores the devices heard in the first 60 s (surroundings) |
| `LCD Team 2 on site` | shows a message from the base on the LCD for 6 s (16 characters max) |
| `BEEP` / `PING` | buzzer test / link test (`A,PING,OK,PONG`) |

## 4. Link 2: gateway ⇄ broker ⇄ Node-RED (MQTT)

`GUID = a2bee9dc-4eaf-4866-bf59-0ae019b899a0`. A unique prefix is needed because the public broker is shared (same idea as TP5).

| Topic | Direction | QoS | Retained | Payload (JSON) |
|---|---|---|---|---|
| `GUID/telemetry/status` | gateway → Node-RED | 0 | no | `{"uptime":12,"state":"scan","target":null,"phonesNearby":3,"devices":5,"naiveAddrs":9,"best":{"id":"C","rssi":-61},"wifiProbes":120,"bleAdverts":800,"findMy":0,"muted":false,"radio":"shared","threshold":-85,"ts":…}` |
| `GUID/telemetry/devices` | gateway → Node-RED | 0 | no | `{"count":2,"devices":[{"id":"C","src":"WB","rssi":-61,"age":1,"hits":80,"addrs":3,"findMy":false},…],"ts":…}` |
| `GUID/telemetry/track` | gateway → Node-RED | 0 | no | `{"id":"C","rssi":-58,"trend":"hotter","level":67,"dmin":1.2,"dmax":2.8,"lost":false,"ts":…}` |
| `GUID/events` | gateway → Node-RED | 1 | no | `{"event":"mark","spot":1,"id":"C","rssi":-55,"phones":3,"ts":…}` (also `boot`, `track`, `stop`, `button`) |
| `GUID/ack` | gateway → Node-RED | 1 | no | `{"cmd":"MUTE","ok":true,"info":"ON","ts":…}` |
| `GUID/gateway` | gateway → Node-RED | 1 | **yes** | `online`; `device-lost` (USB cable pulled: the gateway keeps retrying every 2 s and reconnects by itself); `offline` (also the MQTT last will, so the broker publishes it if the gateway crashes) |
| `GUID/commands` | Node-RED → gateway | 1 | no | `{"cmd":"track","id":"C"}` · `{"cmd":"track","id":"best"}` · `{"cmd":"stop"}` · `{"cmd":"mark"}` · `{"cmd":"beep"}` · `{"cmd":"ping"}` · `{"cmd":"mute","on":true}` · `{"cmd":"radio","mode":"wifi"}` · `{"cmd":"threshold","dbm":-80}` · `{"cmd":"alert","id":"C"}` · `{"cmd":"lcd","text":"Team 2 on site"}` |
| `GUID/sim` | Node-RED → gateway | 1 | no | demo scenario, honoured only by `gateway.py --sim`: `{"scenario":"victim-near"}` · `phone-appears` · `victim-far` · `team-phone` · `team-leaves` · `unplug` · `replug` · `ack-loss` · `ack-ok` · `normal` · `{"scenario":"exam-phone-in-use","table":"B3"}` · `exam-phone-standby` · `{"scenario":"exam-seeker-down","id":2}` · `exam-seeker-back` · `exam-reset` |
| `GUID/sim/state` | gateway → Node-RED | 1 | **yes** | `{"mode":"simulated","scenario":"victim-near","since":…,"ok":true,"info":"…","last":"victim-near","exam":"simulated"}`; with a real ESP32 `"mode":"live"` and scenarios are refused (`ok:false`) |

**Why these QoS levels.** Telemetry is sent again 1–2 times per second, so a lost message does not matter (QoS 0).
Commands, events and acks must arrive exactly when they happen (QoS 1). The gateway checks every command
(id format, value ranges, ASCII only for the LCD) and answers invalid ones on `GUID/ack` with `"ok":false`.

## 5. Link 3: Node-RED ⇄ Dashboard 2.0 (websocket, handled by Node-RED) — operator HMI (v0.7)

`nodered/build_course_flow.py` assembles the flow from `nodered/hmi/` (`theme.css`, one `widgets/*.vue` per widget,
`functions/*.js`). Two state owners and a hub:

- **core** (rescue): telemetry, victim rule, team list, debris and LoRa budget, spots, command log with acks, 1 h RSSI history.
- **exam controller**: heartbeats of S1–S4, re-layout, baseline, new-phone / in-use alerts, exam report.
- **hub**: alarm manager (raise → acknowledge → cleared → resolve, journal, 24 h summary) and fan-out to the widgets once per second.
- **tour**: guided demo tours and single scenarios (Simulation page), sent to `GUID/sim` and to the same inputs an operator uses.

Every click goes through a router to the owner of that state; device commands are forwarded to `GUID/commands`.

| Page | Shows | Controls |
|---|---|---|
| Header (all pages) | highest-priority alert (◆ P1 / ▲ P2, blinks until acknowledged), tour step, SIMULATED / LIVE DEVICE, LIVE / LINK LOST, P1 / P2 counters, operator and clock | audible alert on/off, SILENCE |
| Overview | phones nearby, strongest signal, active alerts, spots / people found; live-readings dials (proximity, RSSI, buzzer Hz, LoRa margin · or phones, strongest, debris loss, Wi-Fi reach); hotter/colder with 90 s chart; debris and radio budget; range map with spots; seeker state | track strongest, stop, mark, mute, test buzzer, material, depth, command-post distance, SF, ping |
| Alerts | active list (priority, state, value / limit, peak, count, source), journal (alerts + seeker events), 24 h summary | Ack, Ack all, Resolve (exam: nothing / found) with the operator name; journal filter + CSV export; victim rule on/off, level, hold, re-arm; team list |
| Trends | RSSI of one phone over 90 s / 10 min / 1 h with the alert band and the nearby threshold, hover readout, statistics; phones nearby vs heard vs raw addresses (RQ3); sparkline per phone | phone, range, CSV export |
| Devices & data path | animated path phones → ESP32 → USB serial → gateway → MQTT → Node-RED → HMI (+ exam branch) with health, rate and age of each hop; phones table; MQTT topic inspector (in/out, QoS, retained, rate, age, last JSON); command / ack log with round-trip times | track / team per phone, radio mode, nearby threshold, buzzer, LCD message, ping |
| Rescue spots | spot cards with dig here → team on site → person found (time of each step), seeker events | mark, status, clear |
| Exam room (light palette) | session, seekers online, locating, open alerts; room map with zones / accuracy, seekers, moves; heartbeats; alerts and devices | start / end, thresholds, auto re-layout, send layout, fail / restore, simulated phones, close alerts |
| Explainer 3D | the interactive explainer, served by Node-RED at `/rubbleseek/explainer` | — |
| Simulation | guided tours with progress and "now / you should see / next" narration, single scenarios | start, loop, stop, follow the tour across pages, run scenario |

Link loss: `GUID/gateway` = `offline` (last will) or `device-lost`, or no status line for 5 s → header LINK LOST, values greyed
with a STALE pill, data-path lines stop. ISA-101: normal values are neutral, colour only for abnormal states.

Reboot handling: a `boot` event **or** an uptime that goes backwards (boot event lost while the broker was down)
re-arms the alerts and clears the team list, because the ESP32 gives the phone letters again from A.

## 6. How to run

**One command, local broker, no internet needed:** `tools/run_course.sh` (simulated ESP32) or
`tools/run_course.sh /dev/cu.usbserial-XXXX` (real ESP32). It starts Mosquitto, Node-RED on port 1895 and the gateway,
and prints the dashboard link. Ctrl+C stops everything. Step by step:

```bash
# 1. Firmware (once): wire as in §2, then
pio run -e course -t upload && pio device monitor -b 115200     # check that S/D lines appear, then close the monitor

# 2. Gateway (conda env IoT from TP5: paho-mqtt 2.1, pyserial 3.5)
conda activate IoT
python gateway/gateway.py /dev/cu.usbserial-XXXX --quiet          # real ESP32
python gateway/gateway.py --sim                                   # no hardware: built-in simulated ESP32
python gateway/gateway.py --manual                                # method from the instructions: type lines, commands are printed

# 3. Node-RED: Manage palette > install @flowfuse/node-red-dashboard, then Import > nodered/course_flow.json > Deploy
#    Dashboard: http://127.0.0.1:1880/dashboard   (TP5 used port 1895: node-red -p 1895)
```

If the network blocks `broker.hivemq.com`, run a local broker (`/opt/homebrew/sbin/mosquitto -p 1883`), start the gateway
with `--broker localhost`, and rebuild the flow with `RS_BROKER=localhost python3 nodered/build_course_flow.py`
(or edit the broker node in Node-RED).
The dashboard opens on `/dashboard/overview`; the Simulation page runs guided demo tours (simulator only).

### Exam room on real seekers (v0.7)

```bash
# flash the seeker firmware on 4 ESP32, give each its corner once over serial:  id 1 | id 2 | id 3 | id 4
pio run -e seeker -t upload
# S2-S4 on USB power banks in the corners, S1 (lead) on the laptop's USB:
python gateway/gateway.py /dev/cu.usbserial-RESCUE --exam-port /dev/cu.usbserial-S1 --broker localhost --quiet
```

The gateway sends `bridge on` to S1 three seconds after the port opens (the ESP32 resets when the port opens). S1 starts a
session (new salt, S2–S4 join over ESP-NOW on channel 1) and prints `N` heartbeats and `X` device lines every second.
Node-RED does the baseline, alerts and re-layout. `FAIL n` / `REVIVE n` from the dashboard make S1 ignore seeker n
(demo of the re-layout without unplugging); unplugging a seeker really stops its `N` line after 6 s.

## 7. Demo script (session 4, about 5 minutes)

1. Dashboard open. ESP32 on the table in SCAN mode: the LCD shows `SCAN phones:n` and the dashboard shows the same count.
2. A volunteer hides their phone (screen off) under a pile of bags or books, about 3 m away.
3. Press the button (or "Track strongest"): the buzzer starts and the LCD shows the trend and a bar. Walk towards the
   phone: the beeps get higher and faster, `HOT` appears on the LCD, and the gauge and chart rise on the dashboard.
4. (Before step 2, with the team together: press "Ignore team phones" so our own phones never raise an alert.)
   Hold the seeker near the pile for 20 s: Node-RED sends `ALERT`, the alarm sounds, the LCD shows `!! VICTIM? C`,
   and a notification appears on the dashboard.
5. Short press = mark the find: the spot appears in "Marked spots" and the line is added to the CSV.
6. From the dashboard: send "Team 2 on site" to the LCD, mute, change the radio mode (BLE only), tap another phone in the table.
7. Unplug the USB cable: the dashboard shows "ESP32 UNPLUGGED (gateway retrying)". Plug it back in: data comes back without restarting anything.
   Stop the gateway: the broker publishes `offline` (last will).

## 8. Tested

- `pio run -e course` compiles (RAM 17 %, flash 33 %).
- Full chain tested without hardware: simulated ESP32 → gateway → Mosquitto → Node-RED 5 + Dashboard 2.0 1.36.
  All topics carried data. Dashboard buttons, the table row tap and the victim rule all reached the device.
  The CSV log was written.
- **Not yet run on a real ESP32.** The first hardware test must check: LCD address, buzzer, button, that S/D lines
  appear with real phones, and that the gateway accepts the real lines (it prints `Ignored (bad line)` otherwise).
