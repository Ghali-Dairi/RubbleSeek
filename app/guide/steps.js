// Content of the S5 3D build guide. Every pin, number and serial string comes from include/config.h,
// firmware/seeker/*.cpp, docs/HANDHELD_MOUNTING.html and cad/build_devices.py (the CAD that made handheld.glb).

// ---------------------------------------------------------------- ESP32 38-pin header (USB-C end = index 0)
// Same order as PIN_L / PIN_R in cad/build_devices.py and the printed G<n> labels on the board.
export const HEADER_L = ["5V", "CMD", "SD3", "SD2", "G13", "GND", "G12", "G14", "G27", "G26", "G25", "G33", "G32", "G35", "G34", "VN", "VP", "EN", "3V3"];
export const HEADER_R = ["CLK", "SD0", "SD1", "G15", "G2", "G0", "G4", "G16", "G17", "G5", "G18", "G19", "GND", "G21", "RX", "TX", "G22", "G23", "GND"];
export const USED_PINS = { "5V": "power in", "G13": "SD CS", "GND": "ground", "G14": "LoRa RST", "G27": "MARK", "G26": "LoRa DIO0", "G25": "buzzer",
  "3V3": "3.3 V out", "G2": "LED", "G16": "RX2 ← GPS TX", "G17": "TX2 → GPS RX", "G5": "LoRa NSS", "G18": "SCK", "G19": "MISO", "G21": "SDA", "G22": "SCL", "G23": "MOSI" };
export const FLASH_PINS = ["CMD", "CLK", "SD0", "SD1", "SD2", "SD3"];
export const BOOT_PINS = ["G0", "G12"];

// Pin catalogue for the wiring quiz: label, role, and what goes wrong if you pick it by mistake.
export const PINS = {
  "3V3": { role: "3.3 V regulator output", warn: "" },
  "5V":  { role: "5 V in from USB / power bank", warn: "" },
  "GND": { role: "ground", warn: "" },
  "G18": { role: "VSPI SCK", warn: "" }, "G19": { role: "VSPI MISO", warn: "" }, "G23": { role: "VSPI MOSI", warn: "" },
  "G5":  { role: "LoRa NSS", warn: "" }, "G14": { role: "LoRa RST", warn: "" }, "G26": { role: "LoRa DIO0", warn: "" },
  "G13": { role: "SD CS", warn: "" }, "G21": { role: "I²C SDA", warn: "" }, "G22": { role: "I²C SCL", warn: "" },
  "G16": { role: "RX2 (UART2 in)", warn: "" }, "G17": { role: "TX2 (UART2 out)", warn: "" },
  "G25": { role: "LEDC PWM", warn: "" }, "G2": { role: "status LED", warn: "" }, "G27": { role: "MARK input", warn: "" },
  "G0":  { role: "BOOT strap", warn: "G0 decides the boot mode. Anything on it can stop the board from booting or flashing: keep it free." },
  "G12": { role: "boot strap", warn: "G12 sets the flash voltage at reset. A module pulling it high makes the board boot-loop: keep it free." },
  "CMD": { role: "flash", warn: "CMD, CLK and SD0–SD3 are wired to the board's own flash chip. Never connect anything to them." },
  "G15": { role: "strap / free", warn: "G15 is free on this board but not the pin config.h uses." },
  "G4":  { role: "free", warn: "G4 is free but not in config.h: the firmware would never look there." },
  "TX0": { role: "USB serial TX", warn: "TX0/RX0 (G1/G3) are the USB serial link to your laptop. Leave them alone or you lose the serial monitor." },
  "RX0": { role: "USB serial RX", warn: "TX0/RX0 (G1/G3) are the USB serial link to your laptop. Leave them alone or you lose the serial monitor." },
};

// ---------------------------------------------------------------- 3D parts (node names in handheld.glb)
// lift = the offset the Blender build keyed at frame 1 (exported pose): comps +0.09 + 0.01*i, lid group +lid_lift (58.8 mm).
// dz = exploded-view lift in mm (build_devices.py: dz * 2.2).
export const LID_LIFT = 0.0588;
export const PARTS = {
  case:       { nodes: ["case_handheld"], name: "Printed case", short: "Case", group: "base", lift: 0, dz: 0 },
  powerbank:  { nodes: ["powerbank"], name: "Slim power bank", short: "Power bank", group: "base", lift: 0.09, dz: 0 },
  protoboard: { nodes: ["protoboard"], name: "Protoboard 102 × 66", short: "Protoboard", group: "base", lift: 0.10, dz: 17.6 },
  esp32:      { nodes: ["esp32"], name: "ESP32-WROOM-32", short: "ESP32", group: "base", lift: 0.11, dz: 48.4 },
  lora:       { nodes: ["lora_sx1278"], name: "LoRa SX1278 (Ra-02)", short: "LoRa SX1278", group: "base", lift: 0.12, dz: 61.6 },
  microsd:    { nodes: ["microsd"], name: "microSD module", short: "microSD", group: "base", lift: 0.13, dz: 57.2 },
  mpu:        { nodes: ["mpu6050"], name: "MPU-6050 (GY-521)", short: "MPU-6050", group: "base", lift: 0.14, dz: 66 },
  antenna:    { nodes: ["antenna"], name: "433 MHz antenna + SMA", short: "Antenna", group: "base", lift: 0.15, dz: 0 },
  lid:        { nodes: ["lid_handheld"], name: "Printed lid", short: "Lid", group: "lid", lift: LID_LIFT, dz: 0 },
  band:       { nodes: ["band_handheld"], name: "Accent band", short: "Band", group: "lid", lift: LID_LIFT, dz: 0 },
  screws:     { nodes: ["screw_1_1", "screw_1_-1", "screw_-1_1", "screw_-1_-1"], name: "4 × M2.5 × 6 lid screws", short: "Screws", group: "lid", lift: LID_LIFT, dz: 0 },
  gps:        { nodes: ["gps_neo6m"], name: "GPS NEO-6M", short: "GPS", group: "lid", lift: LID_LIFT, dz: -10 },
  oled:       { nodes: ["oled"], name: "OLED 0.96″ SSD1306", short: "OLED", group: "lid", lift: LID_LIFT, dz: -12 },
  buzzer:     { nodes: ["buzzer"], name: "Passive buzzer", short: "Buzzer", group: "lid", lift: LID_LIFT, dz: -12 },
  button:     { nodes: ["button"], name: "MARK button", short: "MARK", group: "lid", lift: LID_LIFT, dz: -10 },
  led:        { nodes: ["led"], name: "Status LED", short: "LED", group: "lid", lift: LID_LIFT, dz: -8 },
};

// Tap-a-part info cards.
export const INFO = {
  esp32: { role: "The brain. Sniffs Wi-Fi probe requests and BLE adverts, groups them into phones, runs hotter/colder, the phone-app GATT server and the LoRa link.",
    rows: [["Board", "ESP32-WROOM-32 · 38 pin · USB-C"], ["Labels", "pins printed G<n> = GPIO n"], ["Power", "5 V into the 5V pin; its regulator feeds the 3V3 rail"], ["Firmware", "env seeker · role id 5"]],
    warn: ["Never wire CMD, CLK, SD0–SD3 (flash).", "Keep G0 and G12 free: they decide how the board boots.", "Use a USB-A → USB-C data cable; install the CH340 driver if no port appears."] },
  lora: { role: "Sends each find (GPS, phone count, RSSI) to the command post and waits for an ACK (2 s timeout, 3 tries).",
    rows: [["SPI", "SCK G18 · MISO G19 · MOSI G23"], ["Control", "NSS G5 · RST G14 · DIO0 G26"], ["Radio", "433.175 MHz · SF9 · BW 125 kHz · CR 4/5 · sync 0x12"], ["Power", "3.3 V only · TX 10 dBm · ≤ 1 % duty"]],
    warn: ["SX1278 is 3.3 V only — 5 V kills it at once.", "Never power the LoRa module without its antenna screwed on."], danger: true },
  antenna: { role: "433 MHz whip on an SMA bulkhead in the right wall, pigtail to the Ra-02.",
    rows: [["Hole", "Ø6.8 mm, right wall"], ["Fix", "washer + nut outside"]], warn: ["Screw it on before the first power-up.", "Keep metal and wires away from it."] },
  microsd: { role: "Logs every probe, advert, find and experiment marker as CSV in /logs (session = GPS date or boot counter).",
    rows: [["SPI", "shares SCK G18 · MISO G19 · MOSI G23"], ["Chip select", "CS G13 (LoRa keeps G5)"], ["Power", "5 V (VIN)"], ["Card", "≤ 32 GB, FAT32"]],
    warn: ["lora=MISSING while sd=OK → the SD module may hold MISO. Test without the card; if LoRa then works, give the SD its own SPI pins."] },
  mpu: { role: "Gyro + accelerometer: relative heading for the 360° direction sweep and step count for the search trail.",
    rows: [["I²C", "SDA G21 · SCL G22 · 0x68"], ["AD0", "to GND → 0x68 (high → 0x69)"], ["Power", "3.3 V"]],
    warn: ["Mount it flat and fixed: a tilted MPU gives a drifting heading.", "Keep still for 1 s at boot: it averages the gyro bias."] },
  oled: { role: "The 128 × 64 screen: SCAN, TRACK (HOTTER/COLDER, FAR→NEAR bar), FIND MARKED and the 6-digit pairing passkey.",
    rows: [["Chip", "SSD1306 0.96″, 4 pin"], ["I²C", "SDA G21 · SCL G22 · 0x3C (or 0x3D)"], ["Power", "3.3 V"], ["Fallback", "16×2 LCD 0x27/0x3F auto-detected"]],
    warn: ["Power it from 3V3: on 5 V its pull-ups put 5 V on the ESP32's I²C pins."] },
  gps: { role: "UTC time and position for every find packet and log file name.",
    rows: [["UART2", "GPS TX → G16 (RX2) · GPS RX ← G17 (TX2)"], ["Baud", "9600"], ["Power", "3.3 V"]],
    warn: ["TX and RX must cross: GPS TX goes to the ESP32's RX (G16).", "Ceramic patch facing up, no wire or metal above it. First fix outdoors: 1–5 min."] },
  buzzer: { role: "Hotter/colder by ear: pitch 400–2000 Hz follows the signal, beeps come faster when closer.",
    rows: [["Pin", "G25 → buzzer → GND"], ["Drive", "LEDC PWM channel 0"], ["Type", "PASSIVE (so the pitch can change)"]],
    warn: ["An active buzzer gives one fixed tone: use a passive one."] },
  button: { role: "MARK. SCAN: short = track the closest phone. TRACK: short = mark find here, long (1.5 s) = stop tracking.",
    rows: [["Pin", "G27 ↔ GND, internal pull-up"], ["Debounce", "50 ms in the ISR"], ["Switch", "12 × 12 mm tactile, 4 legs, Ø12.8 lid hole"]],
    warn: ["Wire two DIAGONAL legs. Two legs of the same pair are always joined: the ESP32 sees it pressed forever."] },
  led: { role: "Heartbeat: toggles every 500 ms while the firmware loop runs, flashes once in the self-test.",
    rows: [["Pin", "G2 → 220 Ω → anode, cathode → GND"], ["Part", "5 mm red, Ø5.2 lid hole"]],
    warn: ["G2 is a boot strapping pin: if uploads fail, unplug the LED wire while flashing."] },
  powerbank: { role: "The battery. A 12 cm lead from a cut USB cable feeds the 5V and GND rails.",
    rows: [["Size", "max 96 × 62 × 11 mm"], ["Lead", "red → 5V · black → GND"], ["Fix", "velcro on the case floor"]],
    warn: ["Prefer one without auto-off at low current (or with an always-on mode).", "Thicker than 11 mm pushes the protoboard into the lid."] },
  protoboard: { role: "Carries the ESP32 and the modules on female headers, so any module can be pulled out and swapped.",
    rows: [["Size", "102 × 66 mm, 2.54 mm pitch"], ["Holes", "4 at 94 × 58 mm (±47, ±29)"], ["Rails", "3V3 · 5V · GND"], ["Screws", "4 × M2.5 × 5 on 13 mm standoffs"]],
    warn: ["Solder headers, never the modules themselves."] },
  case: { role: "Printed shell: 4 corner bosses for the lid, 4 standoffs, slots in the left wall.",
    rows: [["Size", "126 × 80 × 46 mm, wall 2.4 mm"], ["Openings", "USB-C 13 × 8 · charge 11 × 5.5 · SMA Ø6.8"], ["Print", "PLA/PETG · 0.2 mm · 3 walls · 20 %"]], warn: [] },
  lid: { role: "Carries the OLED, MARK, buzzer, LED and GPS. Printed top face down.",
    rows: [["Thickness", "2.6 mm"], ["Holes", "OLED 25 × 14 · button Ø12.8 · LED Ø5.2 · grille"], ["Screws", "4 × M2.5 × 6"]], warn: [] },
  band: { role: "Dark accent band under the lid edge.", rows: [], warn: [] },
  screws: { role: "Close the lid into the 4 corner bosses.", rows: [["Size", "M2.5 × 6 mm"]], warn: ["Drive each screw once into the boss before final assembly to cut the thread."] },
};

// ---------------------------------------------------------------- wires
// Points in Blender millimetres (x right, y back, z up), from cad/build_devices.py. ESP32 header pin = (−46.86 + 2.54·i, row, 26).
const ex = -24, ey = -8, R_ = ey - 12.7, L_ = ey + 12.7, zt = 26;
const PL = { "5V": 0, "G13": 4, "GND": 5, "G14": 7, "G27": 8, "G26": 9, "G25": 10, "3V3": 18 };
const PR = { "G2": 4, "G16": 7, "G17": 8, "G5": 9, "G18": 10, "G19": 11, "G21": 13, "G22": 16, "G23": 17 };
const p = pin => (pin in PL ? [ex - 22.86 + 2.54 * PL[pin], L_, zt] : [ex - 22.86 + 2.54 * PR[pin], R_, zt]);
const Hc = 46;
// id, colour, points, from part, to part, module pin label, ESP32 end label, step
export const WIRES = [
  ["SCK", "#1f6fd1", [p("G18"), [5, -2, 34], [30, 4, 23]], "esp32", "lora", "SCK", "G18", 3],
  ["MISO", "#2a9d3a", [p("G19"), [8, -1, 35], [33, 4, 23]], "esp32", "lora", "MISO", "G19", 3],
  ["MOSI", "#6d4bd8", [p("G23"), [12, 0, 36], [36, 4, 23]], "esp32", "lora", "MOSI", "G23", 3],
  ["NSS", "#c9245a", [p("G5"), [14, 4, 33], [39, 4, 23]], "esp32", "lora", "NSS", "G5", 3],
  ["LORA_RST", "#7f8a8f", [p("G14"), [6, 8, 37], [27, 4, 23]], "esp32", "lora", "RST", "G14", 3],
  ["LORA_DIO0", "#12a37a", [p("G26"), [14, 9, 38], [42, 4, 23]], "esp32", "lora", "DIO0", "G26", 3],
  ["LORA_3V3", "#ef7d00", [p("3V3"), [12, 10, 33], [24.5, 4, 23]], "esp32", "lora", "VCC", "3V3", 3],
  ["ANT", "#7a5c1c", [[34, 30, 21], [48, 30, 26], [62, 24, 30]], "lora", "antenna", "ANT", "SMA", 3],
  ["SD_SCK", "#1f6fd1", [[30, 4, 23], [29, -11, 28], [28.2, -25, 22]], "lora", "microsd", "SCK", "G18", 4],
  ["SD_MISO", "#2a9d3a", [[33, 4, 23], [32, -11, 29.5], [30.7, -25, 22]], "lora", "microsd", "MISO", "G19", 4],
  ["SD_MOSI", "#6d4bd8", [[36, 4, 23], [35, -11, 31], [33.3, -25, 22]], "lora", "microsd", "MOSI", "G23", 4],
  ["SD_CS", "#b23ccf", [p("G13"), [10, -12, 33], [25.6, -25, 22]], "esp32", "microsd", "CS", "G13", 4],
  ["SD_5V", "#d32f2f", [p("5V"), [-30, -27, 31], [12, -31, 31], [35.8, -25, 22]], "esp32", "microsd", "VCC", "5V", 4],
  ["SDA", "#0f97b8", [p("G21"), [-24, 6, 34], [-44, 15, 23]], "esp32", "mpu", "SDA", "G21", 5],
  ["SCL", "#f08a00", [p("G22"), [-28, 8, 35], [-40, 15, 23]], "esp32", "mpu", "SCL", "G22", 5],
  ["MPU_3V3", "#ef7d00", [p("3V3"), [-20, 15, 32], [-47, 15, 23]], "esp32", "mpu", "VCC", "3V3", 5],
  ["OLED_SDA", "#0f97b8", [p("G21"), [-20, 4, 40], [-27, 0, Hc - 7]], "esp32", "oled", "SDA", "G21", 5],
  ["OLED_SCL", "#f08a00", [p("G22"), [-22, 5, 41], [-24, 0, Hc - 7]], "esp32", "oled", "SCL", "G22", 5],
  ["GPS_RX", "#8e44ad", [p("G17"), [0, 10, 38], [0, 14, Hc - 8]], "esp32", "gps", "RX", "G17", 6],
  ["GPS_TX", "#5b8f0d", [p("G16"), [3, 11, 39], [3, 14, Hc - 8]], "esp32", "gps", "TX", "G16", 6],
  ["BUZZER", "#e2580b", [p("G25"), [20, -10, 38], [34, -18, Hc - 10]], "esp32", "buzzer", "+", "G25", 7],
  ["LED", "#ff3b30", [p("G2"), [-36, -22, 36], [-48, -20, Hc - 5]], "esp32", "led", "anode", "G2", 7],
  ["BUTTON", "#8a9399", [p("G27"), [24, 6, 40], [34, 12, Hc - 6]], "esp32", "button", "leg", "G27", 8],
  ["PB_5V", "#d32f2f", [[-48.5, 14, 9], [-54, 14, 12], [-54, 8, 22], p("5V")], "powerbank", "esp32", "red", "5V", 9],
  ["PB_GND", "#30363a", [[-48.5, 18, 9], [-55, 19, 12], [-53, 12, 22], p("GND")], "powerbank", "esp32", "black", "GND", 9],
  ["GND", "#30363a", [p("GND"), [-38, 14, 30], [-40, 26, 23]], "esp32", "mpu", "GND", "GND", 9],
].map(([id, color, pts, from, to, mod, esp, step]) => ({ id, color, pts, from, to, mod, esp, step }));

// ---------------------------------------------------------------- wiring quizzes
// item: module pin → correct ESP32 pin, wire to draw, why, and specific traps.
const Q = (mod, esp, wire, why, traps = {}) => ({ mod, esp, wire, why, traps });
export const QUIZ = {
  3: { module: "LoRa SX1278", pins: ["3V3", "5V", "GND", "G18", "G19", "G23", "G5", "G14", "G26", "G0", "G12", "CMD"], items: [
    Q("VCC", "3V3", "LORA_3V3", "The Ra-02 runs on 3.3 V.", { "5V": "SX1278 is 3.3 V only — 5 V kills it at once. VCC goes on the 3V3 rail; check it with the multimeter." }),
    Q("SCK", "G18", "SCK", "SPI clock: VSPI SCK is G18."),
    Q("MISO", "G19", "MISO", "Master In, Slave Out: data INTO the ESP32 → G19.", { G23: "MISO and MOSI swapped: that is the classic lora=MISSING. MISO = data into the ESP32 = G19." }),
    Q("MOSI", "G23", "MOSI", "Master Out, Slave In: data OUT of the ESP32 → G23.", { G19: "MISO and MOSI swapped: MOSI = data out of the ESP32 = G23." }),
    Q("NSS", "G5", "NSS", "Chip select for the LoRa chip: PIN_LORA_NSS = 5.", { G13: "G13 is the microSD chip select. Each chip on the shared bus needs its own CS: LoRa NSS = G5." }),
    Q("RST", "G14", "LORA_RST", "PIN_LORA_RST = 14: the firmware resets the radio at begin()."),
    Q("DIO0", "G26", "LORA_DIO0", "DIO0 signals 'packet sent / received': PIN_LORA_DIO0 = 26."),
  ] },
  4: { module: "microSD", pins: ["3V3", "5V", "GND", "G18", "G19", "G23", "G5", "G13", "G12", "G15"], items: [
    Q("VCC", "5V", "SD_5V", "This module has its own 3.3 V regulator and level shifter: it wants 5 V (VIN).", { "3V3": "The common microSD breakout regulates down from 5 V; on 3V3 it browns out and gives sd=MISSING. VCC → 5V." }),
    Q("CS", "G13", "SD_CS", "Its own chip select: PIN_SD_CS = 13.", { G5: "G5 is LoRa's NSS. Two chips on one select pin answer together and corrupt the bus. SD CS = G13." }),
    Q("SCK", "G18", "SD_SCK", "Shared SPI bus: the same SCK wire as LoRa (G18)."),
    Q("MISO", "G19", "SD_MISO", "Shared MISO (G19). The SD must release it when CS is high.", { G23: "Swapped: MISO is data into the ESP32 → G19." }),
    Q("MOSI", "G23", "SD_MOSI", "Shared MOSI (G23).", { G19: "Swapped: MOSI is data out of the ESP32 → G23." }),
  ] },
  5: { module: "OLED + MPU-6050", pins: ["3V3", "5V", "GND", "G21", "G22", "G19", "G23", "G16", "G17"], items: [
    Q("MPU SDA", "G21", "SDA", "I²C data: PIN_I2C_SDA = 21.", { G22: "SDA and SCL swapped: nothing answers on the bus (display=MISSING, mpu=MISSING). SDA = G21." }),
    Q("MPU SCL", "G22", "SCL", "I²C clock: PIN_I2C_SCL = 22.", { G21: "SDA and SCL swapped. SCL = G22." }),
    Q("MPU VCC", "3V3", "MPU_3V3", "GY-521 on 3.3 V.", { "5V": "Keep the I²C bus at 3.3 V: the GY-521 pull-ups would follow VCC. Use 3V3." }),
    Q("OLED SDA", "G21", "OLED_SDA", "Same bus, same SDA (G21). Twist SDA with SCL in the lid harness.", { G22: "SDA and SCL swapped. OLED SDA = G21." }),
    Q("OLED SCL", "G22", "OLED_SCL", "Same bus, same SCL (G22).", { G21: "SDA and SCL swapped. OLED SCL = G22." }),
    Q("OLED VCC", "3V3", null, "OLED on 3.3 V: no level problem.", { "5V": "No 5 V on the OLED: its pull-ups would put 5 V on G21/G22, and the ESP32 pins are 3.3 V only." }),
    Q("MPU AD0", "GND", null, "AD0 to GND → address 0x68 (I2C_ADDR_MPU).", { "3V3": "AD0 high gives 0x69. Only needed if a DS3231 (also 0x68) shares the bus. This build: AD0 → GND." }),
  ] },
  6: { module: "GPS NEO-6M", pins: ["3V3", "5V", "GND", "G16", "G17", "TX0", "RX0", "G21"], items: [
    Q("GPS TX", "G16", "GPS_TX", "TX talks, RX listens: GPS TX → ESP32 RX2 = G16.", { G17: "Not crossed! G17 is the ESP32's TX2 — two transmitters face each other and the ESP32 hears nothing (gps_chars=0). GPS TX goes to RX2 = G16.", TX0: "TX0/RX0 are the laptop USB serial. The GPS uses UART2: GPS TX → G16." }),
    Q("GPS RX", "G17", "GPS_RX", "GPS RX ← ESP32 TX2 = G17.", { G16: "Not crossed: G16 is the ESP32's receive pin. GPS RX listens to the ESP32's TX2 = G17." }),
    Q("VCC", "3V3", null, "NEO-6M module on 3.3 V (WIRING.md)."),
    Q("GND", "GND", null, "One common ground."),
  ] },
  7: { module: "Buzzer + LED", pins: ["G25", "G2", "G26", "G12", "G0", "GND", "3V3"], items: [
    Q("Buzzer +", "G25", "BUZZER", "PIN_BUZZER = 25, LEDC PWM channel 0.", { G26: "G26 is LoRa DIO0. The buzzer is on G25." }),
    Q("Buzzer −", "GND", null, "Back to ground."),
    Q("LED anode (220 Ω)", "G2", "LED", "PIN_LED = 2, heartbeat. Resistor on the anode leg.", { G12: "G12 is a boot strap: a LED there can stop the board from booting. LED → G2." }),
    Q("LED cathode", "GND", null, "Short leg, flat side → GND."),
  ] },
  8: { module: "MARK button", pins: ["G27", "GND", "3V3", "G25", "G0"], items: [
    Q("Diagonal leg A", "G27", "BUTTON", "PIN_BUTTON = 27, INPUT_PULLUP + interrupt.", { G0: "G0 is the BOOT pin: holding MARK at power-up would enter the bootloader. MARK → G27." }),
    Q("Diagonal leg B", "GND", null, "Pressing pulls G27 to GND (active LOW).", { "3V3": "No: the internal pull-up already holds G27 high. Pressing must pull it LOW, so the other leg goes to GND." }),
  ] },
  9: { module: "Power", pins: ["5V", "3V3", "GND", "G0", "EN"], items: [
    Q("Lead red (+)", "5V", "PB_5V", "Power bank 5 V into the 5V pin; the board's regulator makes 3.3 V.", { "3V3": "3V3 is the regulator OUTPUT. 5 V there over-volts every 3.3 V module (LoRa first). Red → 5V." }),
    Q("Lead black (−)", "GND", "PB_GND", "Every GND joins one rail: ESP32, modules, power bank."),
    Q("Module GND rail", "GND", "GND", "One ground for everything."),
  ] },
};
PINS.EN = { role: "reset", warn: "EN is the reset line: tying it low holds the ESP32 in reset." };

// ---------------------------------------------------------------- faults for the virtual serial monitor
export const FAULTS = [
  { id: "lora_miso", name: "LoRa MISO not connected", wires: ["MISO"],
    explain: "x says lora=MISSING but sd=OK, so the firmware hints at the SD module. pins tells the truth: miso_g19=floating (nobody holds the bus) and dio0_g26=LOW (the radio IS powered). Powered but silent → the MISO wire from G19 to the Ra-02." },
  { id: "lora_vcc", name: "LoRa VCC not connected", wires: ["LORA_3V3"],
    explain: "lora=MISSING and pins shows dio0_g26=floating: a powered Ra-02 holds DIO0 LOW, an unpowered one leaves it floating. Check VCC on the 3V3 rail (never 5 V)." },
  { id: "sd_blocks", name: "SD module holds MISO", wires: ["SD_MISO"], part: "microsd",
    explain: "lora=MISSING while sd=OK, and pins shows miso_g19=HIGH with both chips deselected: a module is driving MISO when it should let go. Test without the SD module; if LoRa then works, give the SD its own SPI pins (BUILD_GUIDE)." },
  { id: "sd_missing", name: "microSD missing / wrong CS", wires: ["SD_CS"],
    explain: "SD card: not found at boot and sd=MISSING. LoRa still OK, so the bus is fine: card formatted FAT32? CS on G13? VCC on 5 V?" },
  { id: "i2c_swap", name: "I²C SDA/SCL swapped", wires: ["SDA", "SCL", "OLED_SDA", "OLED_SCL"],
    explain: "The I²C scan finds nothing, display=MISSING(none), mpu=MISSING and the OLED stays dark. Both devices missing at once points at the shared bus: SDA must be G21, SCL G22." },
  { id: "gps_uncrossed", name: "GPS TX/RX not crossed", wires: ["GPS_TX", "GPS_RX"],
    explain: "gps_chars=0 and the self-test says 'Check GPS TX -> GPIO16'. A GPS that is merely indoors still sends characters (gps_chars grows, gps_fix=no). Zero characters = wiring: cross TX and RX." },
  { id: "button_legs", name: "MARK on one leg pair", wires: ["BUTTON"], part: "button",
    explain: "The self-test reads button=pressed although nobody touches it, and MARK does nothing: G27 is wired to two legs of the same pair, which are always joined. Move one wire to the diagonally opposite leg." },
];

// ---------------------------------------------------------------- steps
// cam: target [x,y,z] mm (world: y up, z towards the viewer), az/el in degrees, r = framing radius in mm.
export const STEPS = [
  { key: "overview", nav: "Overview", title: "Parts and tools", eyebrow: "Overview", min: 5,
    cam: { t: [2, 66, 0], az: 34, el: 22, r: 120 }, explode: 1, lid: "lifted", show: "all", turntable: true, current: [],
    intro: "From an empty printed case to a sealed seeker that hears trapped phones, guides you with hotter/colder beeps and reports finds over LoRa. Every part is labelled in 3D: tap one to see what it does, its pins and its warnings.",
    stats: [["Case", "126 × 80 × 46 mm"], ["Wall / lid", "2.4 / 2.6 mm"], ["Board", "ESP32-WROOM-32 · 38 pin"], ["Firmware", "seeker · id 5"], ["Radio", "433 MHz LoRa · ≤ 1 %"], ["Lid screws", "4 × M2.5 × 6"]],
    rules: [["LoRa on 3.3 V only", "5 V on the Ra-02 destroys it at once."], ["Antenna before power", "Never power the LoRa module without its antenna."], ["One ground", "Every GND joins one rail: ESP32, modules, power bank."], ["Sky for the GPS", "Patch facing up, no metal or wires above it."]],
    parts: [["1", "ESP32-WROOM-32 dev board, 38 pin, USB-C", "pins labelled G<number>"], ["1", "LoRa SX1278 433 MHz (Ra-02)", "with 433 MHz antenna + SMA bulkhead pigtail"], ["1", "microSD module + card", "≤ 32 GB, FAT32"], ["1", "GPS NEO-6M (GY-NEO6MV2)", "with ceramic patch"], ["1", "OLED 0.96″ SSD1306, I²C, 4 pin", "0x3C or 0x3D"], ["1", "MPU-6050 (GY-521)", "AD0 to GND → 0x68"], ["1", "Passive buzzer", "pitch follows the signal"], ["1", "Tactile button 12 × 12, 4 legs + round cap", "MARK, Ø12.8 lid hole"], ["1", "5 mm red LED + 220 Ω", "heartbeat on G2"], ["1", "Slim USB power bank", "max 96 × 62 × 11 mm"], ["1", "Protoboard 102 × 66 mm", "2.54 mm pitch"], ["2 + 4", "Female headers 19 pin + 8/6/4 pin", "modules plug in"], ["4 + 4", "M2.5 × 6 (lid) + M2.5 × 5 (board)", ""], ["—", "2 breadboards, jumpers, 0.25 mm² silicone wire, velcro, hot glue, heat-shrink, spare USB cable", ""]],
    tools: ["3D printer (PLA/PETG)", "Soldering iron", "Multimeter", "Side cutters, small files", "Laptop + VS Code + PlatformIO", "USB-A → USB-C data cable"],
    tasks: ["Lay out every part and tick it off", "Measure the power bank: ≤ 11 mm thick, ≤ 96 × 62 mm", "Format the microSD card as FAT32"] },

  { key: "print", nav: "Print", title: "Print the case", eyebrow: "Two parts · no supports", min: 20, minNote: "≈ 20 min hands-on + print time",
    cam: { t: [76, 14, 0], az: 10, el: 40, r: 132 }, explode: 0, lid: "print", show: ["case", "lid"], current: ["case", "lid"],
    intro: "The empty carcass: 4 corner bosses for the lid, 4 standoffs on the floor, two slots in the left wall and the SMA hole in the right wall. The lid prints top face down, as shown.",
    table: [["Files", "handheld_case.stl · handheld_lid.stl"], ["Folder", "cad/out/handheld/"], ["Material", "PLA, or PETG for hot sites"], ["Layer height", "0.2 mm"], ["Walls / infill", "3 walls · 20 %"], ["Case", "opening up"], ["Lid", "top face down on the bed"], ["Supports", "none"]],
    tools: ["3D printer", "Files / drill bits", "M2.5 screw"],
    tasks: ["Print the case and the lid", "Clean the openings: OLED window 25 × 14, button Ø12.8, LED Ø5.2, SMA Ø6.8, USB-C slot 13 × 8, charge slot 11 × 5.5", "Drive each M2.5 screw once into the bosses and standoffs to cut the thread"],
    mistake: "Printing the lid top-up: the logo and the button hole need supports and come out rough. Flip it.",
    check: { label: "Check", text: "The lid sits flat on the case with all 4 screws in; the 12 mm button, the LED and the SMA connector pass through their holes." } },

  { key: "esp32", nav: "ESP32", title: "ESP32 onto the protoboard", eyebrow: "Bench first · 102 × 66 mm", min: 30,
    cam: { t: [-14, 22, 2], az: 10, el: 58, r: 62 }, explode: 0, lid: "lifted", show: ["case", "lid", "protoboard", "esp32"], current: ["protoboard", "esp32"], ghostCase: true,
    intro: "Wire everything on two breadboards first and prove it works, then copy the circuit onto the protoboard. Solder female headers, never the modules, so any module can be pulled out for a test. The 38-pin board covers a whole breadboard: put two side by side with the ESP32 across the gap.",
    pinout: true,
    tools: ["2 breadboards", "Soldering iron", "Drill 2.5 mm", "USB-A → USB-C data cable"],
    tasks: ["Cut the protoboard to 102 × 66 mm; drill the 4 standoff holes at 94 × 58 mm (±47, ±29 from the centre)", "Solder two 19-pin female headers 25.4 mm apart (10 holes), USB-C end on the left edge in line with the USB-C slot", "Run three rails along the edge: 3V3, 5V and GND", "Plug the laptop in, flash: pio run -e seeker -t upload, then pio device monitor -b 115200", "Type id 5 — the board saves the handheld role and restarts"],
    mistake: "A USB-C to USB-C cable or a C charger: many 38-pin boards stay dark and no serial port appears. Use a USB-A → USB-C data cable and install the CH340 driver.",
    check: { label: "Check · serial monitor", text: "seeker id saved: S5. Restarting...\nRubbleSeek seeker 0.2.0 (seeker id 5)", mono: true } },

  { key: "lora", nav: "LoRa", title: "LoRa SX1278 on the SPI bus", eyebrow: "VSPI · 433 MHz", min: 25,
    cam: { t: [20, 28, -4], az: 30, el: 46, r: 80 }, explode: 0, lid: "lifted", show: ["case", "lid", "protoboard", "esp32", "lora", "antenna"], current: ["lora", "antenna"], ghostCase: true, quiz: 3,
    intro: "The Ra-02 talks SPI: a clock (SCK), data in and out (MISO, MOSI) and its own chip select (NSS), plus RST and the DIO0 interrupt. Screw the antenna on first — always.",
    radio: [["Frequency", "433.175 MHz"], ["SF / BW / CR", "SF9 · 125 kHz · 4/5"], ["Sync word", "0x12"], ["TX power", "10 dBm"], ["Duty cycle", "≤ 1 % = 36 s / hour"], ["ACK", "2 s timeout · 3 tries"]],
    tools: ["Multimeter", "SMA pigtail + 433 MHz antenna"],
    tasks: ["Screw the antenna onto the LoRa module before any power", "Wire VCC to the 3V3 rail and check it with the multimeter", "Keep the SPI wires (G18, G19, G23) short"],
    mistake: "5 V on VCC kills the SX1278 instantly, and powering it without an antenna can damage the output stage.",
    check: { label: "Check · boot log", text: "LoRa: ok (433.175 MHz SF9 10 dBm)", mono: true } },

  { key: "sd", nav: "microSD", title: "microSD on the shared bus", eyebrow: "SPI · CS 13", min: 15,
    cam: { t: [16, 24, 4], az: 28, el: 46, r: 84 }, explode: 0, lid: "lifted", show: ["case", "lid", "protoboard", "esp32", "lora", "antenna", "microsd"], current: ["microsd"], ghostCase: true, quiz: 4,
    intro: "The microSD shares SCK, MISO and MOSI with the LoRa radio and gets its own chip select on G13. The firmware keeps LoRa's NSS high while it talks to the card, and every SPI access goes through one lock.",
    tools: ["microSD ≤ 32 GB, FAT32"],
    tasks: ["Daisy-chain SCK, MISO, MOSI from the LoRa header to the SD header", "CS to G13, VCC to the 5V rail (the only module on 5 V)", "Insert the FAT32 card"],
    mistake: "Some SD modules never release MISO. Symptom: lora=MISSING while sd=OK. Test without the SD module; if LoRa then works, put the SD on its own SPI pins.",
    check: { label: "Check · boot log", text: "SD card: ok\nLoRa: ok (433.175 MHz SF9 10 dBm)", mono: true } },

  { key: "i2c", nav: "I²C", title: "I²C bus: OLED + MPU-6050", eyebrow: "SDA 21 · SCL 22", min: 20,
    cam: { t: [-30, 52, -6], az: -18, el: 30, r: 88 }, explode: 0, lid: "lifted", show: ["case", "lid", "protoboard", "esp32", "lora", "antenna", "microsd", "mpu", "oled"], current: ["mpu", "oled"], ghostCase: true, ghostLid: true, quiz: 5,
    intro: "Two wires, many devices: each chip answers to its own address. The firmware scans the bus at boot: OLED at 0x3C (or 0x3D), else a 16×2 LCD at 0x27/0x3F; MPU-6050 at 0x68 (or 0x69). Bus speed 400 kHz.",
    addr: [["0x3C", "OLED SSD1306 (0x3D on some boards)"], ["0x68", "MPU-6050, AD0 → GND"], ["0x27", "16×2 LCD fallback (0x3F)"]],
    oled: true,
    tools: ["Hot glue or M2 screws", "Double-sided tape for the MPU"],
    tasks: ["Fit the OLED behind its window, screen flat against the plastic: 4 dots of hot glue on the PCB corners, or M2 screws", "Fix the MPU-6050 flat on the protoboard (AD0 → GND)", "Lid harness: twist SDA with SCL, 15 cm wires"],
    mistake: "OLED on 5 V puts 5 V on the ESP32's I²C pins through its pull-ups. And swapping SDA/SCL makes BOTH devices disappear at once.",
    check: { label: "Check · serial", text: "IMU (MPU-6050): ok, heading + steps\ndisplay: oled\n[selftest] I2C devices: 0x3C 0x68", mono: true } },

  { key: "gps", nav: "GPS", title: "GPS NEO-6M on UART2", eyebrow: "9600 baud · crossed TX/RX", min: 15,
    cam: { t: [0, 60, -8], az: 8, el: 30, r: 86 }, explode: 0, lid: "lifted", show: ["case", "lid", "protoboard", "esp32", "lora", "antenna", "microsd", "mpu", "oled", "gps"], current: ["gps"], ghostCase: true, ghostLid: true, quiz: 6,
    intro: "A serial link crosses over: what one side transmits, the other receives. GPS TX → ESP32 RX2 (G16), GPS RX ← ESP32 TX2 (G17). The GPS gives UTC time and position for every find and log file.",
    tools: ["Hot glue"],
    tasks: ["Glue the GPS under the lid at the dashed position, ceramic patch facing up towards the sky", "No wire across the patch; keep metal away", "Twist GPS TX with RX in the lid harness"],
    mistake: "TX to TX: two transmitters face each other and the ESP32 receives nothing — gps_chars=0. Indoors without a fix is normal (gps_fix=no), zero characters is not.",
    check: { label: "Check · self-test", text: "gps_chars=<growing> gps_fix=no sats=0\n(fix: outdoors or at a window, 1–5 min)", mono: true } },

  { key: "buzzled", nav: "Buzzer · LED", title: "Buzzer G25 · LED G2", eyebrow: "LEDC PWM 400–2000 Hz", min: 15,
    cam: { t: [-4, 66, 4], az: 0, el: 26, r: 96 }, explode: 0, lid: "lifted", show: ["case", "lid", "protoboard", "esp32", "lora", "antenna", "microsd", "mpu", "oled", "gps", "buzzer", "led"], current: ["buzzer", "led"], ghostCase: true, ghostLid: true, quiz: 7,
    intro: "The buzzer is the rescuer's ears-only display: the pitch maps the smoothed RSSI (−95 → −40 dBm) to 400 → 2000 Hz, and the beeps come faster as you get closer. The LED is the heartbeat: it toggles every 500 ms while the firmware loop runs.",
    buzzer: true,
    tools: ["Hot glue", "220 Ω resistor", "Heat-shrink"],
    tasks: ["Glue the buzzer under the grille, sound hole facing the holes", "Press the LED into its Ø5.2 hole", "Solder the 220 Ω resistor on the anode leg, then heat-shrink"],
    mistake: "An ACTIVE buzzer plays one fixed tone whatever the firmware asks. Use a passive one. No beeps at all? Type unmute.",
    check: { label: "Check", text: "The LED blinks once a second. In the self-test you hear one short 1500 Hz beep and see one blink." } },

  { key: "mark", nav: "MARK", title: "MARK button on diagonal legs", eyebrow: "G27 · INPUT_PULLUP · 50 ms", min: 20,
    cam: { t: [22, 90, -6], az: 26, el: 36, r: 62 }, explode: 0, lid: "lifted", show: ["case", "lid", "protoboard", "esp32", "lora", "antenna", "microsd", "mpu", "oled", "gps", "buzzer", "led", "button"], current: ["button"], ghostCase: true, ghostLid: true, quiz: 8,
    intro: "Inside the 4-leg switch the legs are two pairs that are always joined; pressing connects one pair to the other. Two diagonally opposite legs are always on different pairs, so wire one diagonal leg to G27 and the other to GND, whatever way the switch is turned.",
    legs: true, mark: true,
    tools: ["Multimeter (beep mode)", "20 × 20 mm protoboard", "Hot glue", "2 mm shims"],
    tasks: ["Find the pairs: multimeter on beep. Two legs that beep without pressing are one pair", "Push the round cap onto the stem; solder the switch in the centre of a 20 × 20 mm board (all 4 legs)", "Solder two 15 cm wires on DIAGONAL legs: one to G27, one to GND", "Measure H (board top to cap top); glue gap = H − 4.6 mm (2.6 mm lid + 2 mm cap out)", "Lid face down on two 2 mm shims, drop the cap in, build 4 hot-glue pillars at the corners; hold 1 min", "Press it a few times: it must click, spring back and not rub on the hole"],
    mistake: "Wires on two legs of the same pair: the ESP32 sees MARK pressed forever (button=pressed in x) and MARK does nothing.",
    check: { label: "Check", text: "A short press switches SCAN to TRACK; in TRACK a short press marks a find, a 1.5 s press stops tracking." } },

  { key: "power", nav: "Power", title: "Power: 5V, 3V3, one GND", eyebrow: "Power bank → 5V rail", min: 15,
    cam: { t: [-22, 16, 4], az: -38, el: 32, r: 82 }, explode: 0, lid: "lifted", show: ["case", "lid", "protoboard", "esp32", "lora", "antenna", "microsd", "mpu", "oled", "gps", "buzzer", "led", "button", "powerbank"], current: ["powerbank"], ghostCase: true, ghostLid: true, quiz: 9,
    intro: "The power bank feeds 5 V into the ESP32's 5V pin. The on-board regulator makes 3.3 V for the 3V3 rail (LoRa, GPS, OLED, MPU); only the microSD takes 5V. All grounds join one rail.",
    rails: [["5V", "power bank, ESP32 5V pin, microSD"], ["3V3", "ESP32 3V3 out → LoRa, GPS, OLED, MPU"], ["GND", "everything"]],
    tools: ["Spare USB cable", "Heat-shrink", "Velcro", "Multimeter"],
    tasks: ["With nothing plugged in: 3V3–GND and 5V–GND read no short", "Cut the spare USB cable, keep 12 cm: red → 5V rail, black → GND, heat-shrink", "Power bank on the case floor with velcro, charge port facing the 11 × 5.5 mm slot"],
    mistake: "Feeding the battery into 3V3: that pin is the regulator OUTPUT. And a power bank with auto-off at low current switches the seeker off after a few seconds.",
    note: "Laptop and battery together: most 38-pin USB-C boards have a diode between the USB-C port and the 5V pin. If yours has none next to the connector, switch the power bank off before plugging the laptop in.",
    check: { label: "Check · multimeter", text: "No short on 3V3–GND and 5V–GND, then 5.0 V on the 5V rail and 3.3 V on the 3V3 rail." } },

  { key: "case", nav: "Case", title: "Into the case and close", eyebrow: "Bottom to top · this order", min: 20,
    cam: { t: [0, 38, 0], az: 32, el: 30, r: 108 }, explode: 0, lid: "closed", show: "all", current: ["lid", "screws", "band"],
    intro: "Layers go in from the bottom up. Then the lid comes down with its harness, and 4 screws close it.",
    tools: ["4 × M2.5 × 5", "4 × M2.5 × 6", "Small spanner for the SMA nut"],
    tasks: ["Power bank on the floor with velcro; lay the 12 cm lead flat", "Protoboard on the 4 standoffs with 4 × M2.5 × 5 — USB-C lined up with the 13 × 8 slot", "SMA bulkhead through the Ø6.8 hole in the right wall, washer and nut outside; pigtail to the Ra-02, screw the antenna on", "Plug in ESP32, LoRa, microSD, MPU. Press the MPU flat", "Plug the lid harness; fold the wires along the long walls, away from the antenna side", "Close the lid with 4 × M2.5 × 6. No wire pinched at the rim"],
    mistake: "Wires folded over the antenna side or pinched under the rim — and metal above the GPS patch.",
    check: { label: "Check", text: "Lid flat, 4 screws in, USB-C reachable through the slot, antenna upright." } },

  { key: "test", nav: "Power on", title: "Power on and self-test", eyebrow: "Sealed · bench test", min: 15,
    cam: { t: [-6, 44, 2], az: 8, el: 52, r: 86 }, explode: 0, lid: "closed", show: "all", current: [],
    intro: "Switch the power bank on: the OLED lights, the LED blinks, the self-test beeps once. Then debug like a pro: inject a wiring fault, read the serial monitor, find the wire.",
    power: true, serial: true,
    tasks: ["Switch the power bank on: the OLED lights and the LED blinks", "Connect the laptop through the USB slot and run x with the lid closed", "Outdoors: wait 1–5 min and check gps_fix=yes with s", "App → Connect seeker → RubbleSeek-S5 → type the 6-digit passkey from the OLED → Rescue", "Hide your own phone, track it, walk: the gauge and the beeps rise as you get closer", "Command post on: press MARK while tracking — the find appears on the leader's phone"],
    check: { label: "Evidence for RQ5", text: "handheld: LORA tx spot=1 ... ack=yes rtt_ms=...\ncommand post: RX seeker=5 ... spot=1", mono: true },
    note: "Test only with your own phones and volunteers who agreed." },
];

export const TROUBLE = [
  ["lora=MISSING, sd=OK", "the SD module holds MISO", "Test without the SD card. If LoRa then works, put the SD on its own SPI pins."],
  ["lora=MISSING", "power or NSS", "3.3 V on VCC, NSS on G5, MISO (G19) and MOSI (G23) not swapped."],
  ["display=MISSING", "I²C wiring", "SDA on G21, SCL on G22, VCC on 3V3. The OLED is 0x3C or 0x3D."],
  ["mpu=MISSING", "address", "AD0 must go to GND for 0x68."],
  ["sd=MISSING", "card or CS", "FAT32 card, CS on G13, VCC on 5V."],
  ["gps_chars=0", "TX and RX swapped", "GPS TX goes to G16."],
  ["Resets when LoRa sends", "weak supply", "Shorter, thicker power lead; 100 µF across 3V3 and GND near the Ra-02."],
  ["Power bank switches off", "auto-off at low current", "Use a bank without auto-off, or with an always-on mode."],
  ["No serial port", "C-to-C cable or driver", "USB-A → USB-C data cable; install the CH340 driver."],
  ["Won't boot / upload with modules in", "something on G0, G2 or G12", "Keep G0 and G12 free; unplug the LED wire (G2) while flashing."],
  ["Boot loop: assert failed: xQueueSemaphoreTake", "old firmware (fixed in v0.2.1)", "Flash the latest seeker build: the exam mutex is now created at static init."],
  ["MARK does nothing / always pressed", "two legs of the same pair", "Move one wire to the diagonally opposite leg."],
  ["No beeps", "active buzzer, or muted", "Use a passive buzzer; type unmute."],
];
