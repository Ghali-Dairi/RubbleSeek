# RubbleSeek: project sheet (IoT course, session 1)

**Subject.** A handheld ESP32 that helps rescuers find people trapped under rubble. It listens passively to the
Wi-Fi and Bluetooth signals that phones send on their own in standby (nothing to install on the victim's phone),
then guides the rescuer towards the strongest phone with a hotter/colder buzzer and an LCD.
A Node-RED dashboard at the base follows the search live and can control the device.

Chain: **ESP32 (Arduino framework)** → USB serial → **Python gateway** → MQTT → **Node-RED** → **Dashboard 2.0**, and back.

## Sensors (2 types)

| # | Sensor | What it measures |
|---|---|---|
| 1 | ESP32 2.4 GHz radio receiver (passive Wi-Fi probe requests and BLE advertisements) | Signal strength (RSSI, dBm) of each nearby phone, how many phones are near |
| 2 | Push button | Short press: track the strongest phone / mark a find. Long press: stop |

## Actuators (2 types)

| # | Actuator | What it does |
|---|---|---|
| 1 | Passive buzzer (PWM) | Hotter/colder beeps: pitch and rhythm go up as the rescuer gets closer. Alarm when the base sends a victim alert |
| 2 | 16×2 I²C LCD | Mode, number of phones, tracked phone, signal level, HOT/COLD, proximity bar, alerts and messages from the base |

## Algorithm linking sensors and actuators

**On the ESP32 (fast loop, 4 times per second).** It has to stay on the device: a round trip through the cloud
took about 0.8 s in TP5, which is too slow for guiding someone step by step.

1. Each phone's RSSI is smoothed with a Kalman filter. Randomised MAC addresses are grouped into one phone.
2. Proximity = (RSSI + 95) / 55 × 100 %, between −95 dBm (far) and −40 dBm (very close).
3. Buzzer: pitch = 400 + 16 × proximity Hz, one beep every 900 − 7 × proximity ms.
4. Trend: compare the average of the last 5 s with the 5 s before. +2 dB = **HOTTER**, −2 dB = **COLDER**. Shown on the LCD.
5. Distance shown as a range, never as one number: d = 10^((−50 − RSSI) / (10·n)), with n between 2 (open air) and 3.5 (rubble).
6. Button: in scan mode, a short press tracks the strongest phone (or the phone the base flagged). While tracking, a short
   press marks a find. A long press stops tracking.

**In Node-RED (decision at the base): the victim alert rule.**
If a phone stays at or above the alert level (default −70 dBm) for the hold time (default 20 s), it is probably a
person who is not moving. Node-RED then sends `alert <id>` to the ESP32, which plays an alarm (three groups of
three beeps) and shows `!! VICTIM? C` on the LCD. A 5 dB margin (hysteresis) keeps the rule from triggering again
and again. The level, the hold time and the on/off switch are set from the dashboard.
The rescuers' own phones are always the strongest, so they would look like victims: one button stores every phone stronger than −60 dBm
(a phone carried by the team is 1–2 m away) in a **team list** that the rule skips. The list and the alerts are reset when the ESP32 reboots, because it then gives
the phone letters again from A.

## Dashboard functions

| Shows | Controls (sent to the ESP32) |
|---|---|
| Mode (SCAN / TRACK), phones nearby, phones vs raw addresses | Track strongest phone, track a phone by id, or tap its row in the table |
| Strongest phone, Wi-Fi / BLE traffic counters, link status (ESP32 + gateway) | Stop tracking, mark a find, test the buzzer |
| Chart: phones over time (our fingerprint count vs the naive MAC count) | Mute the buzzer |
| Tracked phone: proximity gauge, HOTTER/COLDER, distance range, live signal chart | Radio mode: Wi-Fi + BLE / Wi-Fi only / BLE only |
| Table of phones heard (radio, RSSI, addresses merged, Find My) | "Nearby" threshold (dBm) |
| Marked spots table, last event, pop-up notifications | Send a text message to the LCD |
| | Victim rule: on/off, alert level, hold time |
| | Team list: ignore our own phones, clear the list, re-arm alerts |

Every event (track, mark, stop, button) is also saved to `rubbleseek_events.csv` by Node-RED.

## Privacy

Only signal metadata is read: no SSIDs and no content. MAC addresses are hashed with a new random salt at every boot
and never leave the ESP32. Phones are shown only as letters (A, B, C…). Tests use our own phones and volunteers.
