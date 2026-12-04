#include "display.h"
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <LiquidCrystal_I2C.h>
#include "config.h"
#include <mbedtls/base64.h>

enum Kind : uint8_t { K_NONE, K_OLED, K_LCD };
static Kind s_kind = K_NONE;
static Adafruit_SSD1306 s_oled(128, 64, &Wire, -1);
static LiquidCrystal_I2C* s_lcd = nullptr;
// Every OLED frame is drawn into this canvas first. It is copied to the real OLED when one is plugged in, and
// streamed over serial as "@OLED <base64>" when the mirror is on (tools/oled_sim shows it on a laptop).
static GFXcanvas1 s_cv(128, 64);
static bool s_mirror = false;
static uint8_t s_lastSent[128 * 64 / 8];
static uint32_t s_lastSentAt = 0;

static void flush() {
  if (s_kind == K_OLED) {
    s_oled.clearDisplay();
    s_oled.drawBitmap(0, 0, s_cv.getBuffer(), 128, 64, SSD1306_WHITE);
    s_oled.display();
  }
  if (!s_mirror) return;
  const uint8_t* buf = s_cv.getBuffer();
  const uint32_t now = millis();
  if (!memcmp(buf, s_lastSent, sizeof(s_lastSent)) && now - s_lastSentAt < 2000) return;   // unchanged: resend every 2 s
  memcpy(s_lastSent, buf, sizeof(s_lastSent)); s_lastSentAt = now;
  static char line[1400];
  size_t n = 0;
  memcpy(line, "@OLED ", 6);
  mbedtls_base64_encode((unsigned char*)line + 6, sizeof(line) - 8, &n, buf, sizeof(s_lastSent));
  line[6 + n] = '\n'; line[7 + n] = 0;
  Serial.write((const uint8_t*)line, 7 + n);
}

void displaySetMirror(bool on) { s_mirror = on; s_lastSentAt = 0; memset(s_lastSent, 0xFF, sizeof(s_lastSent)); }
bool displayMirror() { return s_mirror; }

static bool present(uint8_t a) { Wire.beginTransmission(a); return Wire.endTransmission() == 0; }

bool displayBegin() {
  for (uint8_t a : {0x3C, 0x3D}) {
    if (present(a) && s_oled.begin(SSD1306_SWITCHCAPVCC, a)) {
      s_kind = K_OLED;
      s_oled.clearDisplay(); s_oled.setTextColor(SSD1306_WHITE); s_oled.display();
      return true;
    }
  }
  for (uint8_t a : {(uint8_t)I2C_ADDR_LCD, (uint8_t)0x3F}) {
    if (present(a)) {
      s_lcd = new LiquidCrystal_I2C(a, 16, 2);
      s_lcd->init(); s_lcd->backlight();
      s_kind = K_LCD;
      return true;
    }
  }
  return false;
}

const char* displayKind() { return s_kind == K_OLED ? "oled" : (s_kind == K_LCD ? "lcd" : "none"); }

// ---------------- 16x2 LCD ----------------
static void lcdLines(const char* a, const char* b) {
  char l1[17], l2[17];
  snprintf(l1, sizeof(l1), "%-16s", a); snprintf(l2, sizeof(l2), "%-16s", b);
  s_lcd->setCursor(0, 0); s_lcd->print(l1);
  s_lcd->setCursor(0, 1); s_lcd->print(l2);
}

static void renderLcd(const UiModel& m) {
  char a[24], b[24];
  switch (m.screen) {
    case UI_SCAN:
      snprintf(a, sizeof(a), "%u DEV  #%s %ddBm", m.devices, m.devices ? m.bestId : "-", m.devices ? m.bestRssi : 0);
      snprintf(b, sizeof(b), "ch%-2u %c %s %s", m.channel, m.radio, m.gpsQ >= 2 ? "GPS" : "gps", m.sd ? "SD" : "--");
      break;
    case UI_TRACK: {
      snprintf(a, sizeof(a), "#%s %ddBm %.0f-%.0fm", m.trackId, m.rssi, m.dmin, m.dmax);
      char bar[8]; int n = m.level * 6 / 100;
      for (int i = 0; i < 6; i++) bar[i] = i < n ? '#' : '-'; bar[6] = 0;
      snprintf(b, sizeof(b), "%s %s", bar, (!strcmp(m.trackId, "VFY") && !m.inArea) ? "PATROL" : m.lost ? "LOST" : (m.trend > 0 ? "HOTTER" : (m.trend < 0 ? "COLDER" : "STEADY")));
      break;
    }
    case UI_FOUND:   snprintf(a, sizeof(a), "SPOT %u MARKED", m.spot); snprintf(b, sizeof(b), "%s", m.foundMsg ? m.foundMsg : ""); break;
    case UI_PASSKEY: snprintf(a, sizeof(a), "PAIR PASSKEY"); snprintf(b, sizeof(b), "    %06lu", (unsigned long)m.passkey); break;
    case UI_EXAM:
      if (m.examState == 1) { snprintf(a, sizeof(a), "EXAM LEARNING"); snprintf(b, sizeof(b), "%lus left %u ign", (unsigned long)m.examLeft, m.examIgnored); }
      else { snprintf(a, sizeof(a), "EXAM ACTIVE %lum", (unsigned long)(m.examElapsed / 60)); snprintf(b, sizeof(b), "alerts %u", m.examAlerts); }
      break;
    default: snprintf(a, sizeof(a), "RubbleSeek"); snprintf(b, sizeof(b), "v%s", RS_FW_VERSION);
  }
  lcdLines(a, b);
}

// ---------------- 128x64 OLED ----------------
static void header(const UiModel& m, const char* title) {
  s_cv.fillRect(0, 0, 128, 11, SSD1306_WHITE);
  s_cv.setTextColor(SSD1306_BLACK); s_cv.setTextSize(1);
  s_cv.setCursor(2, 2); s_cv.print(title);
  char st[24];
  snprintf(st, sizeof(st), "%s %s %c", m.gpsQ >= 2 ? "GPS" : "gps", m.lora ? "LR" : "--", m.radio);
  s_cv.setCursor(128 - 6 * (int)strlen(st) - 2, 2); s_cv.print(st);
  s_cv.setTextColor(SSD1306_WHITE);
}

static void renderOled(const UiModel& m) {
  s_cv.fillScreen(SSD1306_BLACK);
  char t[32];
  switch (m.screen) {
    case UI_SCAN: {
      header(m, "SCAN");
      s_cv.setTextSize(3); s_cv.setCursor(2, 16); s_cv.print(m.devices);
      s_cv.setTextSize(1); s_cv.setCursor(2, 42); s_cv.print(m.devices == 1 ? "phone" : "phones");
      snprintf(t, sizeof(t), "naive %u", m.naive); s_cv.setCursor(2, 54); s_cv.print(t);
      // strongest device on the right
      s_cv.drawRoundRect(56, 15, 70, 46, 3, SSD1306_WHITE);
      s_cv.setCursor(61, 19); s_cv.print("closest");
      if (m.devices) {
        s_cv.setTextSize(2); s_cv.setCursor(61, 31); s_cv.print(m.bestId);
        s_cv.setTextSize(1); snprintf(t, sizeof(t), "%ddBm", m.bestRssi); s_cv.setCursor(61, 50); s_cv.print(t);
      } else { s_cv.setCursor(61, 35); s_cv.print("listening"); }
      if (m.findMy) { s_cv.setCursor(98, 31); s_cv.print("FM"); }
      break;
    }
    case UI_TRACK: {
      snprintf(t, sizeof(t), "TRACK #%s", m.trackId); header(m, t);
      s_cv.setTextSize(2); s_cv.setCursor(2, 15);
      const bool goSeat = !strcmp(m.trackId, "VFY") && !m.inArea;
      s_cv.print(goSeat ? "PATROL" : m.lost ? "LOST" : (m.trend > 0 ? "HOTTER" : (m.trend < 0 ? "COLDER" : "STEADY")));
      s_cv.setTextSize(1);
      snprintf(t, sizeof(t), "%ddBm  ~%.0f-%.0f m", m.rssi, m.dmin, m.dmax); s_cv.setCursor(2, 34); s_cv.print(t);
      // FAR -> NEAR bar
      s_cv.drawRect(2, 45, 124, 10, SSD1306_WHITE);
      s_cv.fillRect(4, 47, (int)(120 * m.level / 100), 6, SSD1306_WHITE);
      s_cv.setCursor(2, 56); s_cv.print(m.muted ? "muted" : "FAR");   // 56 + 7 rows fits the 64-px screen
      s_cv.setCursor(104, 56); s_cv.print("NEAR");
      // trend arrow
      if (!m.lost && m.trend != 0) {
        int x = 112, y = 22;
        if (m.trend > 0) s_cv.fillTriangle(x, y - 8, x - 8, y + 6, x + 8, y + 6, SSD1306_WHITE);
        else             s_cv.fillTriangle(x, y + 8, x - 8, y - 6, x + 8, y - 6, SSD1306_WHITE);
      }
      break;
    }
    case UI_FOUND:
      header(m, "FIND MARKED");
      s_cv.setTextSize(2); snprintf(t, sizeof(t), "SPOT %u", m.spot); s_cv.setCursor(2, 20); s_cv.print(t);
      s_cv.setTextSize(1); s_cv.setCursor(2, 46); s_cv.print(m.foundMsg ? m.foundMsg : "");
      break;
    case UI_PASSKEY:
      header(m, "PAIR PHONE");
      s_cv.setTextSize(1); s_cv.setCursor(2, 18); s_cv.print("Type this passkey:");
      s_cv.setTextSize(2); snprintf(t, sizeof(t), "%06lu", (unsigned long)m.passkey); s_cv.setCursor(28, 36); s_cv.print(t);
      break;
    case UI_EXAM:
      header(m, "EXAM");
      s_cv.setTextSize(1);
      if (m.examState == 1) {
        s_cv.setCursor(2, 16); s_cv.print("Learning the room");
        s_cv.setTextSize(2); snprintf(t, sizeof(t), "%lu:%02lu", (unsigned long)(m.examLeft / 60), (unsigned long)(m.examLeft % 60));
        s_cv.setCursor(2, 30); s_cv.print(t);
        s_cv.setTextSize(1); snprintf(t, sizeof(t), "%u ignored", m.examIgnored); s_cv.setCursor(2, 54); s_cv.print(t);
      } else {
        snprintf(t, sizeof(t), "Active %lum  %u/4 seekers", (unsigned long)(m.examElapsed / 60), m.examSeekers); s_cv.setCursor(2, 16); s_cv.print(t);
        s_cv.setTextSize(3); s_cv.setCursor(2, 30); s_cv.print(m.examAlerts);
        s_cv.setTextSize(1); s_cv.setCursor(40, 42); s_cv.print("alerts");
      }
      break;
    default:
      s_cv.setTextSize(2); s_cv.setCursor(4, 16); s_cv.print("RubbleSeek");
      s_cv.setTextSize(1); s_cv.setCursor(4, 40); s_cv.print("v" RS_FW_VERSION);
  }
  flush();
}

void displayRender(const UiModel& m) {
  if (s_kind == K_LCD) renderLcd(m);
  else if (s_kind == K_OLED || s_mirror) renderOled(m);
}

void displayMessage(const char* l1, const char* l2) {
  if (s_kind == K_LCD) { lcdLines(l1, l2); return; }
  if (s_kind != K_OLED && !s_mirror) return;
  s_cv.fillScreen(SSD1306_BLACK); s_cv.setTextSize(1);
  s_cv.setCursor(2, 20); s_cv.print(l1);
  s_cv.setCursor(2, 36); s_cv.print(l2);
  flush();
}
