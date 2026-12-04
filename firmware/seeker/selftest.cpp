#include "selftest.h"
#include <Wire.h>
#include "config.h"
#include "gps.h"
#include "logger.h"
#include "lora_link.h"
#include "display.h"

static bool i2cPresent(uint8_t addr) {
  Wire.beginTransmission(addr);
  return Wire.endTransmission() == 0;
}

SelfTestResult selfTestRun(bool verbose) {
  SelfTestResult r{};

  // I2C bus: list everything so a wrong address (e.g. LCD at 0x3F, OLED at 0x3D) is obvious.
  if (verbose) Serial.print("[selftest] I2C devices:");
  for (uint8_t a = 1; a < 127; a++) {
    if (i2cPresent(a) && verbose) Serial.printf(" 0x%02X", a);
  }
  if (verbose) Serial.println();
  r.display = strcmp(displayKind(), "none") != 0;
  r.mpu = i2cPresent(I2C_ADDR_MPU) || i2cPresent(I2C_ADDR_MPU + 1);

  r.sd = loggerSdOk();
  // LoRa: re-runs begin() under the SPI lock (reads the chip version register), then restores our settings.
  r.lora = loraLinkBegin();

  r.gpsChars = gpsChars();
  r.gpsFix   = gpsHasFix();

  // Buzzer and LED: you should hear one short beep and see one blink.
  ledcWriteTone(BUZZER_LEDC_CH, 1500);
  digitalWrite(PIN_LED, HIGH);
  delay(120);
  ledcWriteTone(BUZZER_LEDC_CH, 0);
  digitalWrite(PIN_LED, LOW);

  Serial.printf("SELFTEST display=%s(%s) mpu=%s sd=%s lora=%s gps_chars=%lu gps_fix=%s sats=%u button=%s\n",
                r.display ? "OK" : "MISSING", displayKind(), r.mpu ? "OK" : "MISSING", r.sd ? "OK" : "MISSING",
                r.lora ? "OK" : "MISSING", (unsigned long)r.gpsChars, r.gpsFix ? "yes" : "no",
                gpsSats(), digitalRead(PIN_BUTTON) == LOW ? "pressed" : "released");
  if (verbose && r.gpsChars == 0)
    Serial.println("[selftest] GPS: no characters yet. Check GPS TX -> GPIO16, 3.3-5V power, 9600 baud.");
  if (verbose && !r.gpsFix)
    Serial.println("[selftest] GPS: no fix yet. Go outside or near a window; first fix can take 1-5 min.");
  if (verbose && r.sd && !r.lora)
    Serial.println("[selftest] LoRa missing while SD works: your SD module may block MISO. See BUILD_GUIDE 'SPI sharing'.");
  return r;
}
