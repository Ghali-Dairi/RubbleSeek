# Wiring – rescue mode

![Seeker wiring](images/wiring_seeker.png)

## 1. Handheld seeker (ESP32-WROOM-32, 38 pin, USB-C)

Board pins are printed as G<n> (G18 = GPIO 18). Never wire CMD, CLK, SD0–SD3 (flash); keep G0 and G12 free (boot pins).
The board covers a whole breadboard: use two side by side. Use a USB-A to USB-C data cable (CH340 driver).

| Module | Module pin | ESP32 pin |
|---|---|---|
| LoRa SX1278 | VCC / GND | **3.3 V** (never 5 V) / GND |
| | SCK / MISO / MOSI | GPIO 18 / 19 / 23 |
| | NSS / RST / DIO0 | GPIO 5 / 14 / 26 |
| microSD | VCC / GND | 5 V (VIN) / GND |
| | SCK / MISO / MOSI | GPIO 18 / 19 / 23 (shared with LoRa) |
| | CS | GPIO 13 |
| GPS NEO-6M | VCC / GND | 3.3 V / GND |
| | TX / RX | GPIO 16 (RX2) / GPIO 17 (TX2) |
| OLED 0.96" SSD1306 (I²C 0x3C) — replaces the LCD | VCC / GND | **3.3 V** / GND |
| | SDA / SCL | GPIO 21 / 22 |
| MPU-6050 | VCC / GND | 3.3 V / GND |
| | SDA / SCL | GPIO 21 / 22 (shared with LCD) |
| Buzzer | + / − | GPIO 25 / GND |
| Push button (4 legs) | two diagonal legs | G27 / GND (internal pull-up, no resistor) |
| Power | USB power bank | ESP32 USB port |

## 2. Command post (second ESP32)

![Command post](images/assembly_command_post.png)

| Module | Module pin | ESP32 pin |
|---|---|---|
| LoRa SX1278 | same as the seeker | 3.3 V, GND, 18, 19, 23, 5, 14, 26 |
| microSD (optional) | same as the seeker | CS 13 |
| Link to Uno | TX2 | GPIO 17 → Uno D10 |
| | RX2 | GPIO 16 ← junction of the divider (Uno D11 → 1 kΩ → junction → 2 kΩ → GND) |
| | GND | Uno GND |

## 3. Uno display

| Module | Module pin | Uno pin |
|---|---|---|
| LCD 16×2 I²C | VCC / GND | 5 V / GND |
| | SDA / SCL | A4 / A5 |

## Rules

1. **LoRa runs on 3.3 V only.** 5 V destroys it.
2. **Screw the antenna on before powering a LoRa module.**
3. **The divider is required:** the Uno sends 5 V, the ESP32 accepts 3.3 V.
4. **All grounds connect together**, including ESP32 ↔ Uno.
5. **GPS needs sky:** first fix outdoors or at a window, 1–5 minutes.
6. Displays: the seekers and the command post use a 0.96" OLED on 3.3 V (no 5 V on the ESP32 I²C pins). The firmware also
   accepts the 16×2 I²C LCD (auto-detected). The Arduino Uno is **not needed** any more (see `docs/SYSTEM_MAP.md`).
