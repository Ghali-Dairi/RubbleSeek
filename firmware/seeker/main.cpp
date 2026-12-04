// RubbleSeek seeker v0.2 – listen, fingerprint, guide, report.
// Passively records Wi-Fi probe requests and BLE advertisements (hashed), groups them into phones,
// guides the rescuer with buzzer + display, serves the phone app over BLE GATT, and sends finds over LoRa.
//
// Serial commands (115200 baud, also accepted from the app's Command characteristic where it makes sense):
//   h help            s status            x hardware self-test     d device table
//   p pause logging   r resume logging    f flush SD now           t <tag> experiment marker
//   k <id> track      k  stop tracking    m mark find here         u <spot> <0|1|2> spot status
//   radio shared|wifi|ble                 ch <0|1|6|11> Wi-Fi channel (0 = hop)
//   mute / unmute     exam start <room> | exam stop                 mode rescue|exam
// Button (GPIO27): SCAN short = track closest phone · TRACK short = mark find · TRACK long = stop tracking.
#include <Arduino.h>
#include <Wire.h>
#include "config.h"
#include "protocol.h"
#include "obs.h"
#include "sniffer.h"
#include "ble_scan.h"
#include "gps.h"
#include "logger.h"
#include "tracker.h"
#include "guidance.h"
#include "lora_link.h"
#include "exam.h"
#include "gatt.h"
#include "display.h"
#include "selftest.h"
#include "imu.h"

#include <Preferences.h>
#include <SPI.h>
#include "spi_lock.h"
uint8_t                g_seekerId   = 1;
QueueHandle_t          g_obsQueue   = nullptr;
std::atomic<uint32_t>  g_obsDropped{0};

enum AppMode : uint8_t { MODE_RESCUE, MODE_EXAM };
enum RescueState : uint8_t { ST_SCAN, ST_TRACK, ST_FOUND };

static AppMode     s_mode = MODE_RESCUE;
static RescueState s_state = ST_SCAN;
static RadioMode   s_radio = RADIO_MODE_DEFAULT;
static uint32_t    s_foundUntil = 0;
static uint16_t    s_lastSpot = 0;
static char        s_cmd[96];
static size_t      s_cmdLen = 0;

// Button: the ISR only records edges; the loop decides short vs long press.
static volatile uint32_t s_btnDownAt = 0, s_btnLastEdge = 0;
static volatile bool     s_btnReleased = false;
static volatile uint32_t s_btnHeldMs = 0;

static void IRAM_ATTR onButton() {
  uint32_t now = millis();
  if (now - s_btnLastEdge < BUTTON_DEBOUNCE_MS) return;
  s_btnLastEdge = now;
  if (digitalRead(PIN_BUTTON) == LOW) s_btnDownAt = now;
  else if (s_btnDownAt) { s_btnHeldMs = now - s_btnDownAt; s_btnDownAt = 0; s_btnReleased = true; }
}

static const char* radioName(RadioMode r) { return r == RADIO_WIFI_ONLY ? "wifi" : (r == RADIO_BLE_ONLY ? "ble" : "shared"); }
static const char* stateName() {
  if (s_mode == MODE_EXAM) return "exam";
  return s_state == ST_TRACK ? "track" : (s_state == ST_FOUND ? "found" : "scan");
}

static void setRadio(RadioMode r) {
  s_radio = r;
  snifferSetEnabled(r != RADIO_BLE_ONLY);
  bleScanSetWindow(r == RADIO_WIFI_ONLY ? 0 : (r == RADIO_BLE_ONLY ? BLE_SCAN_WINDOW_ONLY_MS : BLE_SCAN_WINDOW_SHARED_MS));
  loggerEvent("radio", radioName(r));      // every log row after this marker was captured in this radio mode
  Serial.printf("radio mode: %s\n", radioName(r));
}

// "Phones at this spot": fingerprinted devices clearly above the noise floor.
static uint8_t phonesNearby() {
  DeviceView d[TRACK_MAX_DEVICES];
  size_t n = trackerSnapshot(d, TRACK_MAX_DEVICES), k = 0;
  for (size_t i = 0; i < n; i++) if (d[i].rssi > -85 && d[i].ageS < 15) k++;
  return (uint8_t)min<size_t>(k, 255);
}

static void markFind() {
  GuideState g = guidanceState();
  int8_t rssi = -127;
  if (g.active && !g.lost) rssi = g.rssi;
  else { DeviceView d[1]; if (trackerSnapshot(d, 1)) rssi = d[0].rssi; }
  s_lastSpot = loraMarkFind(rssi, phonesNearby());
  char det[24]; snprintf(det, sizeof(det), "%u", s_lastSpot);
  loggerEvent("mark", det);
  s_state = ST_FOUND; s_foundUntil = millis() + 4000;
  ledcWriteTone(BUZZER_LEDC_CH, 2400); delay(150); ledcWriteTone(BUZZER_LEDC_CH, 0);
  Serial.printf("FIND spot=%u rssi=%d phones=%u (sending over LoRa)\n", s_lastSpot, rssi, phonesNearby());
}

static void trackClosest() {
  DeviceView d[1];
  if (!trackerSnapshot(d, 1)) { Serial.println("no device heard yet"); return; }
  guidanceSetTarget(d[0].id);
  s_state = ST_TRACK;
  loggerEvent("track", d[0].id);
  Serial.printf("tracking %s (%d dBm)\n", d[0].id, d[0].rssi);
}

static size_t statusJson(char* out, size_t max) {
  GpsSnap g = gpsSnapshot();
  return snprintf(out, max,
      "{\"gps\":%u,\"sats\":%u,\"hdop\":%.1f,\"lora\":%d,\"bat\":-1,\"ch\":%u,\"mode\":\"%s\",\"st\":\"%s\","
      "\"radio\":\"%s\",\"n\":%u,\"naive\":%u,\"w\":%lu,\"b\":%lu,\"fm\":%lu,\"sd\":%d,\"duty\":%.2f,\"seeker\":%u,\"fw\":\"%s\"}",
      g.quality, g.sats, g.hdop, loraLinkOk() ? 1 : 0, snifferChannel(), s_mode == MODE_EXAM ? "exam" : "rescue",
      stateName(), radioName(s_radio), trackerCount(), trackerNaiveCount(), (unsigned long)snifferProbeCount(),
      (unsigned long)bleAdvCount(), (unsigned long)bleFindMyCount(), loggerSdOk() ? 1 : 0, loraDutyUsedPct(),
      (unsigned)RS_SEEKER_ID, RS_FW_VERSION);
}

static void printStatus() {
  GpsSnap g = gpsSnapshot();
  Serial.printf("STATUS fw=%s session=%s mode=%s state=%s radio=%s sd=%s logging=%s wifi_probes=%lu ble_adv=%lu findmy=%lu "
                "rows_wifi=%lu rows_ble=%lu dropped=%lu bytes=%lu devices=%u naive=%u ch=%u gps_q=%u sats=%u "
                "lora=%s tx=%lu ack=%lu duty_pct=%.2f display=%s gatt=%s heap=%lu\n",
                RS_FW_VERSION, loggerSessionName(), s_mode == MODE_EXAM ? "exam" : "rescue", stateName(),
                radioName(s_radio), loggerSdOk() ? "ok" : "none", loggerPaused() ? "paused" : "on",
                (unsigned long)snifferProbeCount(), (unsigned long)bleAdvCount(), (unsigned long)bleFindMyCount(),
                (unsigned long)loggerWifiRows(), (unsigned long)loggerBleRows(), (unsigned long)g_obsDropped.load(),
                (unsigned long)loggerBytes(), trackerCount(), trackerNaiveCount(), snifferChannel(), g.quality, g.sats,
                loraLinkOk() ? "ok" : "missing", (unsigned long)loraTxCount(), (unsigned long)loraAckCount(),
                loraDutyUsedPct(), displayKind(), gattConnected() ? (gattPairing() ? "pairing" : "connected") : "idle",
                (unsigned long)ESP.getFreeHeap());
}

static void printHelp() {
  Serial.println("Commands: h s x d | p r f | t <tag> | k <id> | k | m | u <spot> <0-2> | radio shared|wifi|ble |"
                 " ch <0|1|6|11> | mute | unmute | sweep | exam start <room> | exam stop | mode rescue|exam | id <1-9> | oled on|off | btn | btn long | pins | bridge on|off (exam base lines for the gateway)");
}

static void setMode(const char* m) {
  if (strcmp(m, "exam") == 0) { s_mode = MODE_EXAM; guidanceSetTarget(""); s_state = ST_SCAN; }
  else { s_mode = MODE_RESCUE; examStop(); }
  gattSetMode(s_mode == MODE_EXAM ? "exam" : "rescue");
  loggerEvent("mode", s_mode == MODE_EXAM ? "exam" : "rescue");
  Serial.printf("mode: %s\n", s_mode == MODE_EXAM ? "exam" : "rescue");
}

// Wire check: reads each signal pin with the internal pull-up, then the pull-down. A pin nothing drives follows
// the resistor ("floating"); a pin held by a powered module stays HIGH or LOW. Tells "wire goes nowhere" from "module dead".
static const char* pinState(int pin) {
  pinMode(pin, INPUT_PULLUP);   delay(3); const int up = digitalRead(pin);
  pinMode(pin, INPUT_PULLDOWN); delay(3); const int dn = digitalRead(pin);
  pinMode(pin, INPUT);
  return (up && !dn) ? "floating" : (up && dn) ? "HIGH" : (!up && !dn) ? "LOW" : "odd";
}

static void pinsCheck() {
  Serial.println("PINS check (floating = nothing connected there, or that module has no power)");
  const char* miso;
  {
    SpiGuard g;
    digitalWrite(PIN_LORA_NSS, HIGH); digitalWrite(PIN_SD_CS, HIGH);
    SPI.end();
    miso = pinState(PIN_LORA_MISO);
    SPI.begin(PIN_LORA_SCK, PIN_LORA_MISO, PIN_LORA_MOSI);
  }
  Serial.printf("PINS spi miso_g19=%s   (both chips deselected: expect floating; HIGH/LOW = a module holds the bus)\n", miso);
  Serial.printf("PINS lora dio0_g26=%s   (expect LOW when the LoRa module is powered and wired)\n", pinState(PIN_LORA_DIO0));
}

// One command language for serial and the app's Command characteristic.
static void handleCommand(const char* line) {
  while (*line == ' ') line++;
  if (!*line) return;
  if (!strncmp(line, "exp:", 4))        { loggerEvent("tag", line + 4); Serial.printf("marker written: %s\n", line + 4); }
  else if (!strcmp(line, "mute"))       { guidanceSetMuted(true);  Serial.println("muted"); }
  else if (!strcmp(line, "sweep"))      { imuZero(); loggerEvent("sweep", ""); Serial.println("sweep: heading zeroed, turn slowly 360 deg holding the seeker against your chest"); }
  else if (!strcmp(line, "unmute"))     { guidanceSetMuted(false); Serial.println("unmuted"); }
  else if (!strcmp(line, "mark") || !strcmp(line, "m")) markFind();
  else if (!strncmp(line, "radio ", 6) || !strncmp(line, "radio:", 6)) {
    const char* r = line + 6;
    setRadio(!strcmp(r, "wifi") ? RADIO_WIFI_ONLY : (!strcmp(r, "ble") ? RADIO_BLE_ONLY : RADIO_SHARED));
  }
  else if (!strncmp(line, "ch ", 3))    { snifferSetFixedChannel((uint8_t)atoi(line + 3)); loggerEvent("channel", line + 3); Serial.printf("wifi channel: %s\n", line + 3); }
  else if (!strncmp(line, "spot:", 5) || !strncmp(line, "u ", 2)) {
    // "spot:<id>:<status>" from the app, "u <id> <status>" from serial
    int spot = 0, st = 0;
    if (line[0] == 's') sscanf(line + 5, "%d:%d", &spot, &st); else sscanf(line + 2, "%d %d", &spot, &st);
    Serial.printf("spot %d status %d: %s\n", spot, st, loraSetStatus(spot, st) ? "queued" : "unknown spot");
  }
  else if (!strncmp(line, "exam start", 10)) { if (s_mode != MODE_EXAM) setMode("exam"); examStart(line[10] ? line + 11 : "room"); }
  else if (!strcmp(line, "exam stop"))  examStop();
  else if (!strncmp(line, "verify:", 7)) { int id = atoi(line + 7); if (id) Serial.printf("verify %d: %s\n", id, examVerifyStart(id) ? "handheld guiding" : "unknown alert"); else examVerifyStop(); }
  else if (!strncmp(line, "mode ", 5))  setMode(line + 5);
  else if (!strcmp(line, "k"))          { guidanceSetTarget(""); s_state = ST_SCAN; Serial.println("tracking stopped"); }
  else if (!strncmp(line, "k ", 2))     { guidanceSetTarget(line + 2); s_state = ST_TRACK; loggerEvent("track", line + 2); Serial.printf("tracking %s\n", line + 2); }
  else if (!strncmp(line, "t ", 2))     { loggerEvent("tag", line + 2); Serial.printf("marker written: %s\n", line + 2); }
  else if (!strncmp(line, "id ", 3)) {
    int id = atoi(line + 3);
    if (id < 1 || id > 9) { Serial.println("id must be 1..9 (1 lead, 2-4 corners, 5 handheld)"); return; }
    Preferences p; p.begin("rubbleseek", false); p.putUChar("id", (uint8_t)id); p.end();
    Serial.printf("seeker id saved: S%d. Restarting...\n", id); delay(300); ESP.restart();
  }
  else if (!strcmp(line, "pins"))       pinsCheck();
  else if (!strcmp(line, "oled on"))    { displaySetMirror(true);  Serial.println("oled mirror on"); }
  else if (!strcmp(line, "oled off"))   { displaySetMirror(false); Serial.println("oled mirror off"); }
  else if (!strcmp(line, "btn") || !strcmp(line, "btn long")) {   // virtual MARK press (same path as the real button)
    s_btnHeldMs = line[3] ? BUTTON_LONG_MS : 100; s_btnReleased = true;
  }
  else if (!strcmp(line, "h"))          printHelp();
  else if (!strcmp(line, "s"))          printStatus();
  else if (!strcmp(line, "x"))          selfTestRun(true);
  else if (!strcmp(line, "d"))          trackerPrint();
  else if (!strcmp(line, "p"))          { loggerSetPaused(true);  loggerEvent("pause", "");  Serial.println("logging paused"); }
  else if (!strcmp(line, "r"))          { loggerSetPaused(false); loggerEvent("resume", ""); Serial.println("logging resumed"); }
  else if (!strcmp(line, "f"))          { loggerFlushNow(); Serial.println("flushed"); }
  else if (examBridgeCommand(line))   { /* exam base protocol: bridge on|off, MOVE, FAIL, REVIVE, REMOVE, AUTO, RESET */ }
  else Serial.println("unknown command, type h");
}

// App writes arrive on the BLE host task: copy them into a queue and run them on the main loop.
static QueueHandle_t s_appCmds;
struct AppCmd { char text[96]; };
static void queueAppCmd(const char* t) { AppCmd c{}; strncpy(c.text, t, sizeof(c.text) - 1); xQueueSend(s_appCmds, &c, 0); }
static void onAppMode(const char* m)  { char b[96]; snprintf(b, sizeof(b), "mode %s", m); queueAppCmd(b); }
static void onAppSession(const char* s) {
  char b[96];
  if (!strncmp(s, "start", 5)) snprintf(b, sizeof(b), "exam start %s", s[5] == ':' ? s + 6 : "room");
  else snprintf(b, sizeof(b), "exam stop");
  queueAppCmd(b);
}

static void pollSerial() {
  while (Serial.available()) {
    char c = (char)Serial.read();
    if (c == '\r') continue;
    if (c == '\n' || s_cmdLen >= sizeof(s_cmd) - 1) {
      s_cmd[s_cmdLen] = 0;
      handleCommand(s_cmd);
      s_cmdLen = 0;
    } else {
      s_cmd[s_cmdLen++] = c;
    }
  }
}

static void handleButton() {
  if (!s_btnReleased) return;
  s_btnReleased = false;
  const bool isLong = s_btnHeldMs >= BUTTON_LONG_MS;
  loggerEvent("button", isLong ? "long" : "short");
  if (s_mode == MODE_EXAM) return;
  if (s_state == ST_SCAN) trackClosest();
  else if (s_state == ST_TRACK) {
    if (isLong) { guidanceSetTarget(""); s_state = ST_SCAN; Serial.println("tracking stopped (long press)"); }
    else markFind();
  }
}

static void updateUi() {
  UiModel m{};
  GpsSnap g = gpsSnapshot();
  m.gpsQ = g.quality; m.lora = loraLinkOk(); m.sd = loggerSdOk(); m.channel = snifferChannel();
  m.radio = s_radio == RADIO_WIFI_ONLY ? 'W' : (s_radio == RADIO_BLE_ONLY ? 'B' : 'S');
  m.wifi = snifferProbeCount(); m.ble = bleAdvCount(); m.findMy = bleFindMyCount();
  m.devices = trackerCount(); m.naive = trackerNaiveCount();
  DeviceView best[1];
  if (trackerSnapshot(best, 1)) { m.bestRssi = best[0].rssi; memcpy(m.bestId, best[0].id, 4); }

  if (gattPairing()) { m.screen = UI_PASSKEY; m.passkey = gattPasskey(); }
  else if (examProbeKey()) {                       // handheld verifying a seat: rescue-style guidance
    GuideState gs = guidanceState();
    m.screen = UI_TRACK; strcpy(m.trackId, "VFY"); m.rssi = gs.rssi; m.trend = gs.trend;
    m.dmin = gs.dmin; m.dmax = gs.dmax; m.level = gs.level; m.muted = gs.muted; m.lost = gs.lost; m.inArea = gs.inArea;
  }
  else if (s_mode == MODE_EXAM || examState() != EXAM_IDLE) {
    m.screen = UI_EXAM; m.examState = examState(); m.examLeft = examBaselineLeftS();
    m.examIgnored = examIgnoredCount(); m.examElapsed = examElapsedS(); m.examSeekers = examSeekersOnline();
    ExamAlert a[EXAM_MAX_ALERTS]; m.examAlerts = examAlerts(a, EXAM_MAX_ALERTS);
  } else if (s_state == ST_FOUND) {
    m.screen = UI_FOUND; m.spot = s_lastSpot;
    FindRecord f[1];
    m.foundMsg = (loraFinds(f, 1) && f[0].spotId == s_lastSpot)
                   ? (f[0].acked ? "LoRa: ACK received" : (f[0].failed ? "LoRa: no ACK, kept" : "LoRa: sending...")) : "";
  } else if (s_state == ST_TRACK) {
    GuideState gs = guidanceState();
    m.screen = UI_TRACK; memcpy(m.trackId, gs.id, 4); m.rssi = gs.rssi; m.trend = gs.trend;
    m.dmin = gs.dmin; m.dmax = gs.dmax; m.level = gs.level; m.muted = gs.muted; m.lost = gs.lost;
  } else m.screen = UI_SCAN;
  displayRender(m);
}

void setup() {
  Serial.begin(SERIAL_BAUD);
  delay(300);
  { Preferences p; p.begin("rubbleseek", true); g_seekerId = p.getUChar("id", 1); p.end(); }
  Serial.printf("\nRubbleSeek seeker %s (seeker id %u)\n", RS_FW_VERSION, (unsigned)RS_SEEKER_ID);

  pinMode(PIN_LED, OUTPUT);
  pinMode(PIN_BUTTON, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(PIN_BUTTON), onButton, CHANGE);
  ledcSetup(BUZZER_LEDC_CH, 2000, 8);
  ledcAttachPin(PIN_BUZZER, BUZZER_LEDC_CH);

  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  Wire.setClock(400000);
  bool disp = displayBegin();
  Serial.printf("IMU (MPU-6050): %s\n", imuBegin() ? "ok, heading + steps" : "missing");
  Serial.printf("display: %s\n", disp ? displayKind() : "none found");
  displayMessage("RubbleSeek " RS_FW_VERSION, "starting...");

  g_obsQueue = xQueueCreate(OBS_QUEUE_LEN, sizeof(Observation));
  s_appCmds  = xQueueCreate(8, sizeof(AppCmd));
  trackerBegin();
  gpsBegin();
  bool sd = loggerBegin();
  Serial.printf("SD card: %s\n", sd ? "ok" : "not found (logging to SD disabled)");
  bool lora = loraLinkBegin();
  Serial.printf("LoRa: %s (%.3f MHz SF%u %u dBm)\n", lora ? "ok" : "missing", LORA_FREQ_HZ / 1e6, LORA_SF, LORA_TX_DBM);

  guidanceBegin();
  gattBegin(queueAppCmd, onAppMode, onAppSession, statusJson);   // NimBLE init must come before the scanner
  snifferBegin();
  examBegin();                                                   // ESP-NOW needs the Wi-Fi driver started by the sniffer
  bleScanBegin();
  setRadio(RADIO_MODE_DEFAULT);

  selfTestRun(true);
  loggerEvent("boot", RS_FW_VERSION);
  printHelp();
}

void loop() {
  static uint32_t lastUi = 0, lastStatus = 0;
  pollSerial();
  AppCmd c;
  while (xQueueReceive(s_appCmds, &c, 0) == pdTRUE) { Serial.printf("app> %s\n", c.text); handleCommand(c.text); }
  handleButton();

  const uint32_t now = millis();
  if (s_state == ST_FOUND && (int32_t)(now - s_foundUntil) >= 0) s_state = guidanceState().active ? ST_TRACK : ST_SCAN;
  if (now - lastUi >= 250) {
    lastUi = now;
    updateUi();
    digitalWrite(PIN_LED, (now / 500) % 2);            // heartbeat
  }
  if (now - lastStatus >= 30000) {                      // periodic status line = evidence in the serial log
    lastStatus = now;
    printStatus();
  }
  delay(5);
}
