// Seeker display: SSD1306 OLED 128x64 (0x3C/0x3D) preferred, 16x2 I2C LCD (0x27/0x3F) as fallback.
// Detected at boot, so the same firmware runs with whichever screen is plugged in.
#pragma once
#include <Arduino.h>

enum UiScreen : uint8_t { UI_BOOT, UI_SCAN, UI_TRACK, UI_FOUND, UI_PASSKEY, UI_EXAM };

struct UiModel {
  UiScreen screen;
  // scan
  uint16_t devices, naive;
  int8_t   bestRssi; char bestId[4];
  uint8_t  channel, gpsQ; bool sd, lora; char radio;   // radio: 'S' shared, 'W', 'B'
  uint32_t wifi, ble, findMy;
  // track
  char     trackId[4]; int8_t rssi; int8_t trend; float dmin, dmax; uint8_t level; bool muted, lost, inArea;
  // found
  uint16_t spot; const char* foundMsg;
  // pairing
  uint32_t passkey;
  // exam
  uint8_t  examState; uint32_t examLeft; uint16_t examIgnored, examAlerts; uint32_t examElapsed; uint8_t examSeekers;
};

bool        displayBegin();
const char* displayKind();       // "oled", "lcd" or "none"
void        displayRender(const UiModel& m);
void        displayMessage(const char* l1, const char* l2);
// Serial mirror of the OLED (128x64 frames as "@OLED <base64>" lines) for testing without a screen.
void        displaySetMirror(bool on);
bool        displayMirror();
