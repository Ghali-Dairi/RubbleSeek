// RubbleSeek – course version (IoT project: ESP32 -> Gateway -> MQTT -> Node-RED -> Dashboard).
//
// One ESP32, two sensor types, two actuator types (course rule: max 2 + 2):
//   Sensor 1  2.4 GHz radio receiver: passive Wi-Fi probe requests + BLE adverts -> RSSI of nearby phones
//   Sensor 2  push button (GPIO27)
//   Actuator 1 passive buzzer (GPIO25, PWM): hotter/colder beeps, victim alarm
//   Actuator 2 16x2 I2C LCD (0x27/0x3F): status, tracked phone, proximity bar, alerts
//
// Local algorithm (fast loop, must not wait for the cloud):
//   tracked phone's smoothed RSSI -> proximity 0..100 -> buzzer pitch 400..2000 Hz and beep period 900..200 ms,
//   trend of two 5 s windows -> HOTTER / COLDER on the LCD.
// Cloud algorithm (Node-RED): persistent strong phone -> "ALERT <id>" command -> alarm + LCD message.
//
// Serial link to the gateway (USB, 115200 8N1, one line per message, '\n' terminated):
//   ESP32 -> gateway   S,... status   D,... devices   T,... track   E,... event   A,... ack   # debug
//   gateway -> ESP32   TRACK <id|BEST>  STOP  MUTE ON|OFF  RADIO SHARED|WIFI|BLE  THRESH <dBm>
//                      ALERT <id>  MARK  BEEP  LCD <text>  PING  DEBRIS <dB>
// The full format is in docs/COURSE_PROTOCOL.md.
#include <Arduino.h>
#include <Wire.h>
#include <NimBLEDevice.h>
#include <LiquidCrystal_I2C.h>
#include "config.h"
#include "obs.h"
#include "sniffer.h"
#include "ble_scan.h"
#include "tracker.h"

QueueHandle_t         g_obsQueue = nullptr;
std::atomic<uint32_t> g_obsDropped{0};

// ---------------------------------------------------------------- settings
static const uint32_t STATUS_MS  = 1000;   // S line
static const uint32_t DEVICES_MS = 3000;   // D line
static const uint32_t TRACK_MS   = 500;    // T line while tracking
static const uint32_t LCD_MS     = 400;
static const uint8_t  DEV_MAX    = 8;      // phones sent per D line
static const uint32_t ALERT_MS   = 8000;   // how long an ALERT stays on the LCD / alarm repeats
static const int      ALERT_HZ   = 2600;
static const uint32_t LOST_STOP_MS   = 15000;  // tracked phone not heard this long: stop tracking, buzzer quiet
static const uint32_t ALERT_QUIET_MS = 60000;  // the same phone does not re-trigger the alarm within this time

enum State : uint8_t { ST_SCAN, ST_TRACK };
static State     s_state  = ST_SCAN;
static char      s_target[4] = "";
static bool      s_muted  = false;
static int8_t    s_thresh = -85;            // "phone nearby" if smoothed RSSI >= this
static RadioMode s_radio  = RADIO_MODE_DEFAULT;
static uint16_t  s_spot   = 0;

// alert / message overlay on the LCD
static char      s_alertId[4] = "";
static uint32_t  s_alertUntil = 0;
static char      s_msg[17] = "";
static uint32_t  s_msgUntil = 0;

static uint8_t   s_salt[16];
static LiquidCrystal_I2C* s_lcd = nullptr;

// ---------------------------------------------------------------- tracking maths (same as the seeker)
static const int N_SAMPLES = (2 * TREND_WINDOW_MS) / 250;
static float     s_buf[N_SAMPLES];
static uint32_t  s_tbuf[N_SAMPLES];
static int       s_head = 0, s_count = 0;

struct Guide { bool lost; int8_t rssi; int8_t trend; uint8_t level; float dmin, dmax; };
static Guide s_g = {true, -127, 0, 0, 0, 0};

static uint8_t proximity(int8_t rssi) {
  int v = (rssi - RSSI_MAP_MIN) * 100 / (RSSI_MAP_MAX - RSSI_MAP_MIN);
  return (uint8_t)constrain(v, 0, 100);
}
// Loss of the debris between the phone and the seeker (dB), sent by the dashboard from the chosen material and
// depth. Without it a phone under 50 cm of concrete block looks ~3x farther than it is.
static float s_debrisDb = 0.0f;
static void distanceRange(int8_t rssi, float& dmin, float& dmax) {
  const float loss = RSSI_AT_1M - s_debrisDb - rssi;         // only the air part of the loss gives distance
  dmax = powf(10.0f, loss / (10.0f * PATHLOSS_N_LO));
  dmin = powf(10.0f, loss / (10.0f * PATHLOSS_N_HI));
  if (dmin < 0.1f) dmin = 0.1f;
  if (dmax < dmin) dmax = dmin;
  if (dmax > 99.0f) dmax = 99.0f;
}
static int8_t trend(uint32_t now) {
  float a = 0, b = 0; int na = 0, nb = 0;
  for (int i = 0; i < s_count; i++) {
    const uint32_t age = now - s_tbuf[i];
    if (age <= TREND_WINDOW_MS) { a += s_buf[i]; na++; }
    else if (age <= 2 * TREND_WINDOW_MS) { b += s_buf[i]; nb++; }
  }
  if (na < 4 || nb < 4) return 0;
  const float d = a / na - b / nb;
  return d > TREND_THRESHOLD_DB ? 1 : (d < -TREND_THRESHOLD_DB ? -1 : 0);
}

// ---------------------------------------------------------------- radio observations -> tracker
static inline uint32_t fnv1a(uint32_t h, const uint8_t* d, size_t n) {
  for (size_t i = 0; i < n; i++) { h ^= d[i]; h *= 16777619u; }
  return h;
}
static void obsTask(void*) {
  Observation o;
  for (;;) {
    if (xQueueReceive(g_obsQueue, &o, portMAX_DELAY) != pdTRUE) continue;
    if (o.peerId) continue;                                   // another RubbleSeek board, not a phone
    // Salted 32-bit key: the raw MAC never leaves this function (privacy rule of the project).
    trackerUpdate(o, fnv1a(fnv1a(2166136261u, s_salt, sizeof(s_salt)), o.mac, 6));
  }
}

// ---------------------------------------------------------------- buzzer (non-blocking)
static uint32_t s_toneOff = 0, s_nextBeep = 0;
static uint8_t  s_alarmLeft = 0;
static void toneFor(uint32_t hz, uint32_t ms) {
  ledcWriteTone(BUZZER_LEDC_CH, hz);
  s_toneOff = millis() + ms;
}
static void buzzerLoop(uint32_t now) {
  if (s_toneOff && (int32_t)(now - s_toneOff) >= 0) { ledcWriteTone(BUZZER_LEDC_CH, 0); s_toneOff = 0; }
  if (s_toneOff || (int32_t)(now - s_nextBeep) < 0) return;
  if (s_alarmLeft) {                                         // cloud alert: fast high beeps, plays even when muted
    s_alarmLeft--;
    toneFor(ALERT_HZ, 90);
    s_nextBeep = now + ((s_alarmLeft % 3) ? 150 : 600);      // groups of three
    return;
  }
  if (s_state == ST_TRACK && !s_g.lost && !s_muted) {        // hotter/colder guidance
    toneFor(BUZZ_MIN_HZ + (BUZZ_MAX_HZ - BUZZ_MIN_HZ) * s_g.level / 100, 60);
    s_nextBeep = now + 900 - s_g.level * 7;                  // 900 ms far .. 200 ms very close
  }
}

// ---------------------------------------------------------------- status LED (GPIO2): shows the board is alive and what it does
//   scan: 60 ms blink every 2 s · track: on with every beep · lost: slow blink · alarm: fast flashing · button: instant flash
static uint32_t s_ledUntil = 0;
static void ledLoop(uint32_t now) {
  bool on;
  if (s_alarmLeft) on = (now / 90) % 2;
  else if ((int32_t)(now - s_ledUntil) < 0) on = true;
  else if (s_state == ST_TRACK && s_g.lost) on = (now / 500) % 2;
  else if (s_state == ST_TRACK) on = s_toneOff != 0;
  else on = (now % 2000) < 60;
  digitalWrite(PIN_LED, on ? HIGH : LOW);
}

// ---------------------------------------------------------------- LCD
static void lcdLine(uint8_t row, const char* text) {
  if (!s_lcd) return;
  char b[17];
  snprintf(b, sizeof(b), "%-16s", text);
  s_lcd->setCursor(0, row);
  s_lcd->print(b);
}
static bool i2cPresent(uint8_t a) { Wire.beginTransmission(a); return Wire.endTransmission() == 0; }
static void lcdBegin() {
  for (uint8_t a : {(uint8_t)I2C_ADDR_LCD, (uint8_t)0x3F}) {
    if (!i2cPresent(a)) continue;
    s_lcd = new LiquidCrystal_I2C(a, 16, 2);
    s_lcd->init(); s_lcd->backlight();
    Serial.printf("# lcd at 0x%02X\n", a);
    return;
  }
  Serial.println("# no LCD found (0x27/0x3F): running without screen");
}

static uint16_t nearbyCount(DeviceView* d, size_t n) {
  uint16_t k = 0;
  for (size_t i = 0; i < n; i++) if (d[i].rssi >= s_thresh && d[i].ageS < 15) k++;
  return k;
}

static void lcdRender(uint32_t now) {
  if (!s_lcd) return;
  char l1[24], l2[24];
  if (s_alertId[0] && (int32_t)(now - s_alertUntil) < 0) {
    snprintf(l1, sizeof(l1), "!! VICTIM? %s", s_alertId);
    snprintf(l2, sizeof(l2), "press btn: track");
  } else if (s_msg[0] && (int32_t)(now - s_msgUntil) < 0) {
    snprintf(l1, sizeof(l1), "MSG FROM BASE:");
    snprintf(l2, sizeof(l2), "%s", s_msg);
  } else if (s_state == ST_TRACK) {
    if (s_g.lost) {
      snprintf(l1, sizeof(l1), "TRACK %s  LOST", s_target);
      snprintf(l2, sizeof(l2), "move slowly...");
    } else {
      const char* tr = s_g.trend > 0 ? "HOT" : (s_g.trend < 0 ? "COLD" : "=");
      snprintf(l1, sizeof(l1), "%s %ddB %s%s", s_target, s_g.rssi, tr, s_muted ? " M" : "");
      const int bars = s_g.level * 16 / 100;                 // proximity bar
      for (int i = 0; i < 16; i++) l2[i] = i < bars ? (char)0xFF : '.';
      l2[16] = 0;
    }
  } else {
    DeviceView d[TRACK_MAX_DEVICES];
    const size_t n = trackerSnapshot(d, TRACK_MAX_DEVICES);
    snprintf(l1, sizeof(l1), "SCAN phones:%u", nearbyCount(d, n));
    if (n) snprintf(l2, sizeof(l2), "best %s %ddB", d[0].id, d[0].rssi);
    else   snprintf(l2, sizeof(l2), "listening...");
  }
  lcdLine(0, l1);
  lcdLine(1, l2);
}

// ---------------------------------------------------------------- telemetry lines
static const char* radioName() {
  return s_radio == RADIO_WIFI_ONLY ? "WIFI" : (s_radio == RADIO_BLE_ONLY ? "BLE" : "SHARED");
}
static void sendStatus() {
  DeviceView d[TRACK_MAX_DEVICES];
  const size_t n = trackerSnapshot(d, TRACK_MAX_DEVICES);
  // S,uptime_s,state,target,phones_nearby,devices,naive_addrs,best_id,best_rssi,wifi_probes,ble_adverts,findmy,muted,radio,thresh
  Serial.printf("S,%lu,%s,%s,%u,%u,%u,%s,%d,%lu,%lu,%lu,%d,%s,%d\n",
                (unsigned long)(millis() / 1000), s_state == ST_TRACK ? "TRACK" : "SCAN", s_target[0] ? s_target : "-",
                nearbyCount(d, n), (unsigned)n, trackerNaiveCount(), n ? d[0].id : "-", n ? d[0].rssi : -127,
                (unsigned long)snifferProbeCount(), (unsigned long)bleAdvCount(), (unsigned long)bleFindMyCount(),
                s_muted ? 1 : 0, radioName(), s_thresh);
}
static void sendDevices() {
  DeviceView d[TRACK_MAX_DEVICES];
  const size_t n = trackerSnapshot(d, TRACK_MAX_DEVICES);
  // D,count,id/src/rssi/age/hits/addrs/findmy,...   (strongest first, at most DEV_MAX)
  const size_t k = n < DEV_MAX ? n : DEV_MAX;
  Serial.printf("D,%u", (unsigned)k);
  for (size_t i = 0; i < k; i++) {
    const char* src = (d[i].src & 3) == 3 ? "WB" : ((d[i].src & 1) ? "W" : "B");
    Serial.printf(",%s/%s/%d/%u/%lu/%u/%d", d[i].id, src, d[i].rssi, d[i].ageS, (unsigned long)d[i].hits, d[i].nAddrs,
                  d[i].findMy ? 1 : 0);
  }
  Serial.print('\n');
}
static void sendTrack() {
  // T,id,rssi,trend,level,dmin,dmax,lost
  Serial.printf("T,%s,%d,%d,%u,%.1f,%.1f,%d\n", s_target, s_g.lost ? -127 : s_g.rssi, s_g.trend, s_g.level,
                s_g.dmin, s_g.dmax, s_g.lost ? 1 : 0);
}
static void ack(const char* cmd, bool ok, const char* info = "") {
  Serial.printf("A,%s,%s,%s\n", cmd, ok ? "OK" : "ERR", info);
}

// ---------------------------------------------------------------- actions (button + commands)
static void startTrack(const char* id) {
  strncpy(s_target, id, 3); s_target[3] = 0;
  trackerPin(s_target);
  s_state = ST_TRACK;
  s_count = s_head = 0;
  s_g = {true, -127, 0, 0, 0, 0};
  s_alertUntil = 0;                                          // an alert is answered by tracking
  if (!s_muted) { toneFor(1800, 90); s_nextBeep = millis() + 250; }   // "tracking started" chirp
  Serial.printf("E,TRACK,%s\n", s_target);
}
static bool trackBest() {
  DeviceView d[TRACK_MAX_DEVICES];
  const size_t n = trackerSnapshot(d, TRACK_MAX_DEVICES);
  if (!n) return false;
  // strongest phone that is really there (heard in the last 2 s, at least 8 times): a passing random address
  // would be lost at once and the seeker would look dead
  size_t k = 0;
  for (size_t i = 0; i < n; i++) if (d[i].ageS <= 2 && d[i].hits >= 8) { k = i; break; }
  startTrack(d[k].id);
  return true;
}
static uint32_t s_lostSince = 0;
static void stopTrack(const char* why = "USER") {
  s_state = ST_SCAN; s_target[0] = 0; s_lostSince = 0;
  trackerPin(nullptr);
  ledcWriteTone(BUZZER_LEDC_CH, 0); s_toneOff = 0;
  if (!s_muted) { toneFor(650, 140); s_nextBeep = millis() + 400; }   // low "stopped" tone
  Serial.printf("E,STOP,%s\n", why);
}
static void markFind() {
  DeviceView d[TRACK_MAX_DEVICES];
  const size_t n = trackerSnapshot(d, TRACK_MAX_DEVICES);
  s_spot++;
  // E,MARK,spot,target,rssi,phones_nearby
  Serial.printf("E,MARK,%u,%s,%d,%u\n", s_spot, s_target[0] ? s_target : "-", s_state == ST_TRACK ? s_g.rssi : (n ? d[0].rssi : -127),
                nearbyCount(d, n));
  snprintf(s_msg, sizeof(s_msg), "SPOT %u MARKED", s_spot);
  s_msgUntil = millis() + 3000;
  // a find ends the search for this phone: back to SCAN, the guidance beeps stop (like the seeker's FOUND state)
  if (s_state == ST_TRACK) { s_state = ST_SCAN; s_target[0] = 0; s_lostSince = 0; trackerPin(nullptr); Serial.println("E,STOP,MARKED"); }
  toneFor(1800, 300);
  s_nextBeep = millis() + 600;
}
static void setRadio(RadioMode r) {
  s_radio = r;
  snifferSetEnabled(r != RADIO_BLE_ONLY);
  bleScanSetWindow(r == RADIO_WIFI_ONLY ? 0 : (r == RADIO_BLE_ONLY ? BLE_SCAN_WINDOW_ONLY_MS : BLE_SCAN_WINDOW_SHARED_MS));
}

static void handleCommand(char* line) {
  char* cmd = strtok(line, " ");
  if (!cmd) return;
  for (char* p = cmd; *p; p++) *p = toupper(*p);
  char* arg = strtok(nullptr, "");                           // rest of the line (may contain spaces for LCD)
  if (!strcmp(cmd, "PING")) { ack(cmd, true, "PONG"); return; }
  if (!strcmp(cmd, "TRACK")) {
    if (!arg) { ack(cmd, false, "missing id"); return; }
    if (!strcasecmp(arg, "BEST")) { ack(cmd, trackBest(), "best"); return; }
    DeviceView v;
    for (char* p = arg; *p; p++) *p = toupper(*p);
    if (!trackerGet(arg, v)) { ack(cmd, false, "unknown id"); return; }
    startTrack(arg); ack(cmd, true, arg); return;
  }
  if (!strcmp(cmd, "STOP"))  { stopTrack("CMD"); ack(cmd, true); return; }
  if (!strcmp(cmd, "MARK"))  { markFind(); ack(cmd, true); return; }
  if (!strcmp(cmd, "BEEP"))  { toneFor(1000, 200); s_nextBeep = millis() + 400; ack(cmd, true); return; }
  if (!strcmp(cmd, "MUTE")) {
    if (!arg) { ack(cmd, false, "ON|OFF"); return; }
    s_muted = !strcasecmp(arg, "ON");
    if (s_muted) ledcWriteTone(BUZZER_LEDC_CH, 0);
    ack(cmd, true, s_muted ? "ON" : "OFF"); return;
  }
  if (!strcmp(cmd, "RADIO")) {
    if (!arg) { ack(cmd, false, "SHARED|WIFI|BLE"); return; }
    if (!strcasecmp(arg, "WIFI")) setRadio(RADIO_WIFI_ONLY);
    else if (!strcasecmp(arg, "BLE")) setRadio(RADIO_BLE_ONLY);
    else if (!strcasecmp(arg, "SHARED")) setRadio(RADIO_SHARED);
    else { ack(cmd, false, "SHARED|WIFI|BLE"); return; }
    ack(cmd, true, radioName()); return;
  }
  if (!strcmp(cmd, "THRESH")) {
    const int v = arg ? atoi(arg) : 0;
    if (v < -100 || v > -30) { ack(cmd, false, "-100..-30"); return; }
    s_thresh = (int8_t)v; ack(cmd, true, arg); return;
  }
  if (!strcmp(cmd, "ALERT")) {
    if (!arg) { ack(cmd, false, "missing id"); return; }
    static char lastId[4] = "";
    static uint32_t lastT = 0;
    const bool repeat = !strncmp(lastId, arg, 3) && lastT && millis() - lastT < ALERT_QUIET_MS;
    strncpy(s_alertId, arg, 3); s_alertId[3] = 0;
    s_alertUntil = millis() + ALERT_MS;
    if (!repeat) {                                           // one group of three beeps, not a siren
      s_alarmLeft = 3; s_nextBeep = millis();
      strncpy(lastId, s_alertId, 4); lastT = millis();
    }
    ack(cmd, true, repeat ? "repeat-quiet" : s_alertId); return;
  }
  if (!strcmp(cmd, "LCD")) {
    strncpy(s_msg, arg ? arg : "", 16); s_msg[16] = 0;
    s_msgUntil = millis() + 6000;
    ack(cmd, true); return;
  }
  if (!strcmp(cmd, "DEBRIS")) {
    const float v = arg ? atof(arg) : -1.0f;
    if (v < 0.0f || v > 80.0f) { ack(cmd, false, "0..80 dB"); return; }
    s_debrisDb = v; ack(cmd, true, arg); return;
  }
  ack(cmd, false, "unknown command");
}

static char   s_line[64];
static size_t s_len = 0;
static void serialLoop() {
  while (Serial.available()) {
    const char c = Serial.read();
    if (c == '\r') continue;
    if (c == '\n' || s_len >= sizeof(s_line) - 1) {
      s_line[s_len] = 0;
      if (s_len) handleCommand(s_line);
      s_len = 0;
    } else s_line[s_len++] = c;
  }
}

// Button: SCAN short = track strongest (or the alerted phone) · TRACK short = mark find · long = stop.
static uint32_t s_btnDown = 0;
static bool     s_btnLong = false;
static void buttonLoop(uint32_t now) {
  const bool down = digitalRead(PIN_BUTTON) == LOW;
  if (down && !s_btnDown) {                                  // pressed: instant LED flash + click, before any decision
    s_btnDown = now; s_btnLong = false;
    s_ledUntil = now + 120;
    if (!s_muted && !s_toneOff) toneFor(2600, 18);
  }
  if (down && s_btnDown && !s_btnLong && now - s_btnDown >= BUTTON_LONG_MS) {
    s_btnLong = true;
    Serial.println("E,BTN,LONG");
    if (s_state == ST_TRACK) stopTrack("BUTTON");
  }
  if (!down && s_btnDown) {
    const uint32_t held = now - s_btnDown;
    s_btnDown = 0;
    if (s_btnLong || held < BUTTON_DEBOUNCE_MS) return;
    Serial.println("E,BTN,SHORT");
    DeviceView v;
    if (s_state == ST_SCAN) {
      if (s_alertId[0] && (int32_t)(now - s_alertUntil) < 0 && trackerGet(s_alertId, v)) startTrack(s_alertId);
      else trackBest();
    } else markFind();
  }
}

// ---------------------------------------------------------------- guidance update (4 Hz)
static void guideLoop(uint32_t now) {
  if (s_state != ST_TRACK) return;
  DeviceView d;
  if (trackerGet(s_target, d) && d.ageS <= 5) {
    s_buf[s_head] = d.rssi; s_tbuf[s_head] = now;
    s_head = (s_head + 1) % N_SAMPLES; if (s_count < N_SAMPLES) s_count++;
    s_g.lost = false; s_g.rssi = d.rssi; s_g.trend = trend(now); s_g.level = proximity(d.rssi);
    distanceRange(d.rssi, s_g.dmin, s_g.dmax);
    s_lostSince = 0;
  } else {
    s_g.lost = true;
    if (!s_lostSince) s_lostSince = now;
    else if (now - s_lostSince >= LOST_STOP_MS) {             // gone for 15 s: stop instead of waiting forever
      snprintf(s_msg, sizeof(s_msg), "%s LOST: SCAN", s_target);
      s_msgUntil = now + 4000;
      stopTrack("LOST");
    }
  }
}

void setup() {
  Serial.begin(SERIAL_BAUD);
  delay(200);
  Serial.printf("\n# RubbleSeek course firmware %s\n", RS_FW_VERSION);
  for (size_t i = 0; i < sizeof(s_salt); i += 4) { const uint32_t r = esp_random(); memcpy(s_salt + i, &r, 4); }

  pinMode(PIN_BUTTON, INPUT_PULLUP);
  pinMode(PIN_LED, OUTPUT);
  ledcSetup(BUZZER_LEDC_CH, 2000, 8);
  ledcAttachPin(PIN_BUZZER, BUZZER_LEDC_CH);
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  lcdBegin();
  lcdLine(0, "RubbleSeek");
  lcdLine(1, "starting radio..");

  g_obsQueue = xQueueCreate(OBS_QUEUE_LEN, sizeof(Observation));
  trackerBegin();
  xTaskCreatePinnedToCore(obsTask, "obs", 4096, nullptr, 2, nullptr, 1);
  snifferBegin();                    // Wi-Fi promiscuous, channel hop 1/6/11
  NimBLEDevice::init("");            // BLE stack for the passive scanner (we never advertise)
  bleScanBegin();
  setRadio(RADIO_MODE_DEFAULT);

  toneFor(1200, 120);
  Serial.printf("E,BOOT,%s\n", RS_FW_VERSION);
}

void loop() {
  static uint32_t tS = 0, tD = 0, tT = 0, tL = 0, tG = 0;
  const uint32_t now = millis();
  serialLoop();
  buttonLoop(now);
  if (now - tG >= 250)        { tG = now; guideLoop(now); }
  buzzerLoop(now);
  ledLoop(now);
  if (now - tS >= STATUS_MS)  { tS = now; sendStatus(); }
  if (now - tD >= DEVICES_MS) { tD = now; sendDevices(); }
  if (s_state == ST_TRACK && now - tT >= TRACK_MS) { tT = now; sendTrack(); }
  if (now - tL >= LCD_MS)     { tL = now; lcdRender(now); }
  if (g_obsDropped.load()) { Serial.printf("# dropped %lu observations\n", (unsigned long)g_obsDropped.exchange(0)); }
  delay(5);
}
