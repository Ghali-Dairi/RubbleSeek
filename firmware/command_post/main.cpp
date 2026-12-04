// RubbleSeek command post v0.2 – LoRa receiver + ACK, SD log, OLED/LCD status, Wi-Fi dashboard.
// No Arduino Uno needed: the ESP32 drives the display over I2C and serves the dashboard itself.
//   1. Power it, join the Wi-Fi "RubbleSeek-CP" (password in config.h) with a phone or laptop.
//   2. Open http://192.168.4.1  -> live spots, site sketch, packet delivery ratio (RQ5).
// Serial commands: s status | l list spots
// Optional: an Uno + LCD can still listen on UART2 (TX GPIO17 -> Uno D10) for "SPOT,..." lines.
#include <Arduino.h>
#include <SPI.h>
#include <SD.h>
#include <LoRa.h>
#include <Wire.h>
#include <WiFi.h>
#include <WebServer.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <LiquidCrystal_I2C.h>
#include "config.h"
#include "protocol.h"
#include "spi_lock.h"
#include "dashboard.h"

struct Spot {
  uint8_t  seeker; uint16_t spot; uint8_t status, phones; int8_t rssi;
  double   lat, lon; uint32_t utc, lastMs; uint16_t rxCount;
};
struct SeekerStats { bool used; uint8_t id; uint32_t rx, lost; int16_t lastSeq; int16_t rssi; float snr; uint32_t lastMs; };

static const int MAX_SPOTS = 40;
static Spot        s_spots[MAX_SPOTS]; static int s_nSpots = 0;
static SeekerStats s_seekers[8];
static uint32_t    s_rx = 0, s_bad = 0, s_dups = 0;
static int16_t     s_lastRssi = 0; static float s_lastSnr = 0;
static bool        s_loraOk = false, s_sdOk = false;
static WebServer   s_web(80);
static Adafruit_SSD1306 s_oled(128, 64, &Wire, -1);
static LiquidCrystal_I2C* s_lcd = nullptr;
static uint8_t     s_disp = 0;   // 0 none, 1 oled, 2 lcd
static HardwareSerial s_uno(2);
// Dedupe: a lost ACK makes the seeker resend with a NEW seq, so dedupe on (seeker, spot, status) within 30 s.
struct Recent { uint8_t seeker; uint16_t spot; uint8_t status; uint32_t ms; };
static Recent s_recent[16]; static int s_recentHead = 0;

static bool i2c(uint8_t a) { Wire.beginTransmission(a); return Wire.endTransmission() == 0; }

static void displayBegin() {
  for (uint8_t a : {0x3C, 0x3D}) if (i2c(a) && s_oled.begin(SSD1306_SWITCHCAPVCC, a)) { s_disp = 1; s_oled.setTextColor(SSD1306_WHITE); return; }
  for (uint8_t a : {(uint8_t)I2C_ADDR_LCD, (uint8_t)0x3F}) if (i2c(a)) { s_lcd = new LiquidCrystal_I2C(a, 16, 2); s_lcd->init(); s_lcd->backlight(); s_disp = 2; return; }
}

static void render() {
  char l1[24], l2[24];
  const Spot* last = s_nSpots ? &s_spots[0] : nullptr;
  static const char* st[] = {"DIG HERE", "TEAM ON SITE", "FOUND"};
  if (last) {
    snprintf(l1, sizeof(l1), "SPOT %u: %u PH", last->spot, last->phones);
    snprintf(l2, sizeof(l2), "%ddBm %s", last->rssi, st[last->status % 3]);
  } else {
    snprintf(l1, sizeof(l1), "CP %s rx %lu", s_loraOk ? "LoRa" : "NO LORA", (unsigned long)s_rx);
    snprintf(l2, sizeof(l2), "192.168.4.1");
  }
  if (s_disp == 2) {
    char a[17], b[17]; snprintf(a, sizeof(a), "%-16s", l1); snprintf(b, sizeof(b), "%-16s", l2);
    s_lcd->setCursor(0, 0); s_lcd->print(a); s_lcd->setCursor(0, 1); s_lcd->print(b);
  } else if (s_disp == 1) {
    s_oled.clearDisplay();
    s_oled.fillRect(0, 0, 128, 11, SSD1306_WHITE); s_oled.setTextColor(SSD1306_BLACK); s_oled.setTextSize(1);
    s_oled.setCursor(2, 2); s_oled.print("COMMAND POST");
    char r[12]; snprintf(r, sizeof(r), "rx %lu", (unsigned long)s_rx); s_oled.setCursor(128 - 6 * strlen(r) - 2, 2); s_oled.print(r);
    s_oled.setTextColor(SSD1306_WHITE);
    s_oled.setTextSize(2); s_oled.setCursor(2, 16); s_oled.print(last ? l1 + 0 : "WAITING");
    s_oled.setTextSize(1); s_oled.setCursor(2, 38); s_oled.print(l2);
    char k[24]; snprintf(k, sizeof(k), "%d spots  %s", s_nSpots, s_loraOk ? "LoRa ok" : "NO LORA");
    s_oled.setCursor(2, 54); s_oled.print(k);
    s_oled.display();
  }
}

static SeekerStats* seekerStats(uint8_t id) {
  for (auto& k : s_seekers) if (k.used && k.id == id) return &k;
  for (auto& k : s_seekers) if (!k.used) { k = {true, id, 0, 0, -1, 0, 0, 0}; return &k; }
  return &s_seekers[0];
}

static void logRx(const FindPacket& p, int rssi, float snr, bool dup) {
  if (!s_sdOk) return;
  SpiGuard g;
  bool isNew = !SD.exists(LOG_DIR "/cp_rx.csv");
  File f = SD.open(LOG_DIR "/cp_rx.csv", FILE_APPEND);
  if (!f) { s_sdOk = false; return; }
  if (isNew) f.print("t_ms,seeker,seq,type,spot,status,phones,rssi_find,lat,lon,lora_rssi,lora_snr,dup\n");
  f.printf("%lu,%u,%u,%u,%u,%u,%u,%d,%.6f,%.6f,%d,%.1f,%d\n", (unsigned long)millis(), p.seekerId, p.seq, p.type,
           p.spotId, p.status, p.phones, p.rssi, p.lat_e6 / 1e6, p.lon_e6 / 1e6, rssi, snr, dup ? 1 : 0);
  f.close();
}

static void handlePacket(const FindPacket& p, int rssi, float snr) {
  // 1) ACK first: the seeker is waiting with a 2 s timeout.
  AckPacket a{RS_MAGIC, PKT_ACK, p.seekerId, p.seq};
  { SpiGuard g; LoRa.beginPacket(); LoRa.write((const uint8_t*)&a, sizeof(a)); LoRa.endPacket(); }   // next parsePacket() re-arms RX

  // 2) Stats for RQ5: every try uses a new seq, so gaps = packets that never arrived.
  SeekerStats* k = seekerStats(p.seekerId);
  if (k->lastSeq >= 0) { uint8_t gap = (uint8_t)(p.seq - (uint8_t)k->lastSeq - 1); if (gap < 100) k->lost += gap; }
  k->lastSeq = p.seq; k->rx++; k->rssi = rssi; k->snr = snr; k->lastMs = millis();
  s_rx++; s_lastRssi = rssi; s_lastSnr = snr;

  // 3) Dedupe resends of the same event.
  bool dup = false;
  for (auto& r : s_recent) if (r.ms && r.seeker == p.seekerId && r.spot == p.spotId && r.status == p.status && millis() - r.ms < 30000) dup = true;
  if (!dup) { s_recent[s_recentHead] = {p.seekerId, p.spotId, p.status, millis()}; s_recentHead = (s_recentHead + 1) % 16; }
  else s_dups++;
  logRx(p, rssi, snr, dup);
  Serial.printf("RX seeker=%u seq=%u type=%u spot=%u status=%u phones=%u find_rssi=%d lora_rssi=%d snr=%.1f%s\n",
                p.seekerId, p.seq, p.type, p.spotId, p.status, p.phones, p.rssi, rssi, snr, dup ? " (dup)" : "");
  if (dup) return;

  // 4) Update the spot table (newest first).
  int idx = -1;
  for (int i = 0; i < s_nSpots; i++) if (s_spots[i].seeker == p.seekerId && s_spots[i].spot == p.spotId) { idx = i; break; }
  Spot s{};
  if (idx >= 0) { s = s_spots[idx]; memmove(&s_spots[1], &s_spots[0], sizeof(Spot) * idx); }
  else { if (s_nSpots < MAX_SPOTS) s_nSpots++; memmove(&s_spots[1], &s_spots[0], sizeof(Spot) * (s_nSpots - 1)); }
  s.seeker = p.seekerId; s.spot = p.spotId; s.status = p.status;
  if (p.type == PKT_FIND) { s.phones = p.phones; s.rssi = p.rssi; s.lat = p.lat_e6 / 1e6; s.lon = p.lon_e6 / 1e6; s.utc = p.utc; }
  s.lastMs = millis(); s.rxCount++;
  s_spots[0] = s;
  s_uno.printf("SPOT,%u,%u,%d,%u\n", s.spot, s.phones, s.rssi, s.status);   // optional Uno display
  render();
}

static void apiState() {
  String j; j.reserve(2048);
  j += "{\"uptime\":"; j += millis() / 1000; j += ",\"rx\":"; j += s_rx; j += ",\"dups\":"; j += s_dups;
  j += ",\"lastRssi\":"; j += s_lastRssi; j += ",\"lastSnr\":"; j += String(s_lastSnr, 1);
  uint32_t rx = 0, lost = 0;
  for (auto& k : s_seekers) if (k.used) { rx += k.rx; lost += k.lost; }
  j += ",\"pdr\":"; j += (rx + lost) ? String((float)rx / (rx + lost), 3) : String("-1");
  j += ",\"spots\":[";
  for (int i = 0; i < s_nSpots; i++) {
    const Spot& s = s_spots[i];
    char b[200];
    snprintf(b, sizeof(b), "%s{\"seeker\":%u,\"spot\":%u,\"status\":%u,\"phones\":%u,\"rssi\":%d,\"lat\":%.6f,\"lon\":%.6f,\"age\":%lu}",
             i ? "," : "", s.seeker, s.spot, s.status, s.phones, s.rssi, s.lat, s.lon, (unsigned long)((millis() - s.lastMs) / 1000));
    j += b;
  }
  j += "],\"seekers\":[";
  bool first = true;
  for (auto& k : s_seekers) if (k.used) {
    char b[160];
    snprintf(b, sizeof(b), "%s{\"id\":%u,\"rx\":%lu,\"lost\":%lu,\"pdr\":%.3f,\"rssi\":%d,\"snr\":%.1f,\"age\":%lu}", first ? "" : ",",
             k.id, (unsigned long)k.rx, (unsigned long)k.lost, (k.rx + k.lost) ? (float)k.rx / (k.rx + k.lost) : -1.0f,
             k.rssi, k.snr, (unsigned long)((millis() - k.lastMs) / 1000));
    j += b; first = false;
  }
  j += "]}";
  s_web.sendHeader("Cache-Control", "no-store");
  s_web.sendHeader("Access-Control-Allow-Origin", "*");      // the phone app reads this from another origin
  s_web.send(200, "application/json", j);
}

void setup() {
  Serial.begin(SERIAL_BAUD);
  delay(300);
  Serial.printf("\nRubbleSeek command post %s\n", RS_FW_VERSION);
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  displayBegin();
  Serial.printf("display: %s\n", s_disp == 1 ? "oled" : (s_disp == 2 ? "lcd" : "none"));
  s_uno.begin(CP_UNO_BAUD, SERIAL_8N1, PIN_GPS_RX, PIN_GPS_TX);

  {
    SpiGuard g;
    pinMode(PIN_LORA_NSS, OUTPUT); digitalWrite(PIN_LORA_NSS, HIGH);
    SPI.begin(PIN_LORA_SCK, PIN_LORA_MISO, PIN_LORA_MOSI);
    s_sdOk = SD.begin(PIN_SD_CS, SPI, 10000000);
    if (s_sdOk && !SD.exists(LOG_DIR)) SD.mkdir(LOG_DIR);
    LoRa.setSPI(SPI);
    LoRa.setPins(PIN_LORA_NSS, PIN_LORA_RST, PIN_LORA_DIO0);
    s_loraOk = LoRa.begin(LORA_FREQ_HZ);
    if (s_loraOk) {
      LoRa.setSpreadingFactor(LORA_SF); LoRa.setSignalBandwidth(LORA_BW_HZ); LoRa.setCodingRate4(LORA_CR_DENOM);
      LoRa.setSyncWord(LORA_SYNC_WORD); LoRa.setTxPower(LORA_TX_DBM); LoRa.setPreambleLength(LORA_PREAMBLE);
      LoRa.enableCrc();             // RX is armed by parsePacket() polling in loop()
    }
  }
  Serial.printf("SELFTEST lora=%s sd=%s\n", s_loraOk ? "OK" : "MISSING", s_sdOk ? "OK" : "MISSING");

  WiFi.mode(WIFI_AP);
  WiFi.softAP(CP_AP_SSID, CP_AP_PASS);
  s_web.on("/", [] { s_web.send_P(200, "text/html", DASHBOARD_HTML); });
  s_web.on("/api/state", apiState);
  s_web.begin();
  Serial.printf("dashboard: join Wi-Fi \"%s\" and open http://%s\n", CP_AP_SSID, WiFi.softAPIP().toString().c_str());
  render();
}

void loop() {
  int n;
  FindPacket p{};
  int rssi = 0; float snr = 0;
  {
    SpiGuard g;
    n = LoRa.parsePacket();
    if (n == sizeof(FindPacket)) { LoRa.readBytes((uint8_t*)&p, sizeof(p)); rssi = LoRa.packetRssi(); snr = LoRa.packetSnr(); }
    else if (n > 0) { while (LoRa.available()) LoRa.read(); s_bad++; }
  }
  if (n == sizeof(FindPacket)) {
    if (p.magic == RS_MAGIC && (p.type == PKT_FIND || p.type == PKT_STATUS_UPDATE)) handlePacket(p, rssi, snr);
    else s_bad++;
  }
  s_web.handleClient();

  while (Serial.available()) {
    char c = Serial.read();
    if (c == 's') Serial.printf("STATUS fw=%s lora=%s sd=%s rx=%lu bad=%lu dups=%lu spots=%d clients=%d heap=%lu\n", RS_FW_VERSION,
                                s_loraOk ? "ok" : "missing", s_sdOk ? "ok" : "none", (unsigned long)s_rx, (unsigned long)s_bad,
                                (unsigned long)s_dups, s_nSpots, WiFi.softAPgetStationNum(), (unsigned long)ESP.getFreeHeap());
    if (c == 'l') for (int i = 0; i < s_nSpots; i++)
      Serial.printf("  S%u spot %u status %u phones %u rssi %d %.6f,%.6f\n", s_spots[i].seeker, s_spots[i].spot,
                    s_spots[i].status, s_spots[i].phones, s_spots[i].rssi, s_spots[i].lat, s_spots[i].lon);
  }
  static uint32_t lastRender = 0;
  if (millis() - lastRender > 5000) { lastRender = millis(); render(); }
  delay(2);
}
