#include "imu.h"
#include <Wire.h>
#include "config.h"

static uint8_t  s_addr = 0;
static volatile float    s_heading = 0;
static volatile uint32_t s_steps = 0;
static float    s_biasZ = 0;
static portMUX_TYPE s_mux = portMUX_INITIALIZER_UNLOCKED;

static bool wr(uint8_t reg, uint8_t v) { Wire.beginTransmission(s_addr); Wire.write(reg); Wire.write(v); return Wire.endTransmission() == 0; }
static bool rd(uint8_t reg, uint8_t* buf, uint8_t n) {
  Wire.beginTransmission(s_addr); Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((int)s_addr, (int)n) != n) return false;
  for (uint8_t i = 0; i < n; i++) buf[i] = Wire.read();
  return true;
}
static bool readRaw(int16_t a[3], int16_t g[3]) {
  uint8_t b[14];
  if (!rd(0x3B, b, 14)) return false;
  for (int i = 0; i < 3; i++) { a[i] = (int16_t)(b[2 * i] << 8 | b[2 * i + 1]); g[i] = (int16_t)(b[8 + 2 * i] << 8 | b[9 + 2 * i]); }
  return true;
}

static void imuTask(void*) {
  int16_t a[3], g[3];
  uint32_t last = micros();
  float magLP = 1.0f; bool above = false; uint32_t lastStep = 0;
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(10));                                  // 100 Hz
    if (!readRaw(a, g)) continue;
    const uint32_t now = micros(); const float dt = (now - last) * 1e-6f; last = now;
    const float gz = g[2] / 131.0f - s_biasZ;                       // deg/s at +-250 dps
    portENTER_CRITICAL(&s_mux);
    float h = s_heading + (fabsf(gz) > 0.4f ? gz * dt : 0);          // dead band kills slow drift while still
    while (h < 0) h += 360; while (h >= 360) h -= 360;
    s_heading = h;
    portEXIT_CRITICAL(&s_mux);
    // steps: peaks of acceleration magnitude (in g) above 1.18 g, at most 3 per second
    const float mag = sqrtf((float)a[0] * a[0] + (float)a[1] * a[1] + (float)a[2] * a[2]) / 16384.0f;
    magLP += 0.25f * (mag - magLP);
    const uint32_t ms = millis();
    if (!above && magLP > 1.18f && ms - lastStep > 330) { above = true; s_steps++; lastStep = ms; }
    if (above && magLP < 1.05f) above = false;
  }
}

bool imuBegin() {
  for (uint8_t addr : {(uint8_t)I2C_ADDR_MPU, (uint8_t)(I2C_ADDR_MPU + 1)}) {
    Wire.beginTransmission(addr);
    if (Wire.endTransmission() == 0) { s_addr = addr; break; }
  }
  if (!s_addr) return false;
  wr(0x6B, 0x00);            // wake up, internal clock
  wr(0x1A, 0x03);            // DLPF ~44 Hz
  wr(0x1B, 0x00);            // gyro +-250 dps
  wr(0x1C, 0x00);            // accel +-2 g
  delay(50);
  // gyro Z bias: average 1 s while the device lies still at boot
  int16_t a[3], g[3]; float sum = 0; int n = 0;
  for (int i = 0; i < 100; i++) { if (readRaw(a, g)) { sum += g[2] / 131.0f; n++; } delay(10); }
  s_biasZ = n ? sum / n : 0;
  xTaskCreatePinnedToCore(imuTask, "imu", 3072, nullptr, 1, nullptr, 1);
  return true;
}

bool     imuOk()      { return s_addr != 0; }
float    imuHeading() { portENTER_CRITICAL(&s_mux); float h = s_heading; portEXIT_CRITICAL(&s_mux); return h; }
uint32_t imuSteps()   { return s_steps; }
void     imuZero()    { portENTER_CRITICAL(&s_mux); s_heading = 0; portEXIT_CRITICAL(&s_mux); }
