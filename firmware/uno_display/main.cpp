// RubbleSeek command-post display (Arduino Uno) – shows lines received from the command-post ESP32.
// Expected lines (milestone 7): SPOT,<id>,<phones>,<rssi>,<status>
// Wiring: ESP32 GPIO17 -> Uno D10 (RX). Uno D11 (TX) -> 1k/2k divider -> ESP32 GPIO16. Common GND.
#include <Arduino.h>
#include <SoftwareSerial.h>
#include <Wire.h>
#include <LiquidCrystal_I2C.h>

static SoftwareSerial link(10, 11);
static LiquidCrystal_I2C lcd(0x27, 16, 2);
static char line[48];
static uint8_t len = 0;

static void showSpot(char* s) {
  // SPOT,3,2,-58,0  ->  "SPOT 3: 2 PHONES" / "-58dBm DIG HERE"
  char* parts[5] = {0};
  uint8_t n = 0;
  for (char* tok = strtok(s, ","); tok && n < 5; tok = strtok(nullptr, ",")) parts[n++] = tok;
  if (n < 5 || strcmp(parts[0], "SPOT") != 0) return;
  static const char* status[] = {"DIG HERE", "TEAM ON SITE", "FOUND"};
  int st = atoi(parts[4]);
  lcd.clear();
  lcd.setCursor(0, 0); lcd.print("SPOT "); lcd.print(parts[1]); lcd.print(": "); lcd.print(parts[2]); lcd.print(" PH");
  lcd.setCursor(0, 1); lcd.print(parts[3]); lcd.print("dBm "); lcd.print(st >= 0 && st <= 2 ? status[st] : "?");
}

void setup() {
  Serial.begin(9600);
  link.begin(9600);
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0); lcd.print("RubbleSeek CP");
  lcd.setCursor(0, 1); lcd.print("waiting...");
}

void loop() {
  while (link.available()) {
    char c = link.read();
    if (c == '\n' || len >= sizeof(line) - 1) {
      line[len] = 0;
      Serial.println(line);
      showSpot(line);
      len = 0;
    } else if (c != '\r') {
      line[len++] = c;
    }
  }
}
