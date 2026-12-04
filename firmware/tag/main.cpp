// RubbleSeek calibration beacon (runs on the ESP32-CAM or any ESP32).
// Advertises "RS" + id 9 several times a second. Seekers measure it like a phone; the app stores what every
// seeker hears when the beacon sits at each table (fingerprint) -> exact-table locating in exam mode.
// It never scans, never connects, never stores anything.
#include <Arduino.h>
#include <NimBLEDevice.h>
#include "config.h"

#define TAG_ID 9

void setup() {
  Serial.begin(SERIAL_BAUD);
  NimBLEDevice::init("RubbleSeek-Tag");
  NimBLEDevice::setPower(ESP_PWR_LVL_P3);            // same level as the seekers' beacons
  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  const char mfg[] = {(char)0xFF, (char)0xFF, 'R', 'S', (char)TAG_ID};
  adv->setManufacturerData(std::string(mfg, sizeof(mfg)));
  adv->setMinInterval(160);                           // 100 ms (units of 0.625 ms): ~10 samples/s per seeker
  adv->setMaxInterval(200);
  adv->start();
  pinMode(4, OUTPUT);                                 // ESP32-CAM flash LED: one blink = alive
  digitalWrite(4, HIGH); delay(40); digitalWrite(4, LOW);
  Serial.println("RubbleSeek calibration tag advertising (id 9)");
}

void loop() { delay(1000); }
