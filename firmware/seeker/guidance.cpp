#include "guidance.h"
#include "display.h"
#include <math.h>
#include "config.h"
#include "tracker.h"
#include "exam.h"

static portMUX_TYPE s_mux = portMUX_INITIALIZER_UNLOCKED;
static GuideState   s_state = {};
static char         s_target[4] = "";
static volatile bool s_muted = false;

// 4 Hz samples of the smoothed RSSI, enough for two 5 s windows.
static const int  N_SAMPLES = (2 * TREND_WINDOW_MS) / 250;
static float      s_buf[N_SAMPLES];
static uint32_t   s_tbuf[N_SAMPLES];
static int        s_head = 0, s_count = 0;

void distanceRange(int8_t rssi, float& dmin, float& dmax) {
  const float loss = RSSI_AT_1M - rssi;
  dmax = powf(10.0f, loss / (10.0f * PATHLOSS_N_LO));   // open-air exponent -> farthest plausible
  dmin = powf(10.0f, loss / (10.0f * PATHLOSS_N_HI));   // cluttered exponent -> nearest plausible
  if (dmin < 0.1f) dmin = 0.1f;
  if (dmax < dmin) dmax = dmin;
  if (dmax > 99.0f) dmax = 99.0f;
}

uint8_t proximityLevel(int8_t rssi) {
  int v = (rssi - RSSI_MAP_MIN) * 100 / (RSSI_MAP_MAX - RSSI_MAP_MIN);
  return (uint8_t)constrain(v, 0, 100);
}

static int8_t computeTrend(uint32_t now) {
  float a = 0, b = 0; int na = 0, nb = 0;
  for (int i = 0; i < s_count; i++) {
    uint32_t age = now - s_tbuf[i];
    if (age <= TREND_WINDOW_MS) { a += s_buf[i]; na++; }
    else if (age <= 2 * TREND_WINDOW_MS) { b += s_buf[i]; nb++; }
  }
  if (na < 4 || nb < 4) return 0;
  const float d = a / na - b / nb;
  return d > TREND_THRESHOLD_DB ? 1 : (d < -TREND_THRESHOLD_DB ? -1 : 0);
}

static void guidanceTask(void*) {
  uint32_t lastBeep = 0;
  for (;;) {
    const uint32_t now = millis();
    char tgt[4];
    portENTER_CRITICAL(&s_mux); memcpy(tgt, s_target, 4); portEXIT_CRITICAL(&s_mux);

    GuideState g = {};
    g.muted = s_muted;
    const uint32_t probe = examProbeKey();
    if (probe) {                                         // exam "verify at desk": same guidance, one anonymous key
      g.active = true; strcpy(g.id, "VFY");
      const int8_t r = examLocalRssi(probe);
      if (r > -127) {
        g.rssi = r;
        g.inArea = r >= VERIFY_AREA_RSSI;                // phase 1 (walk to the seat) until the signal is this strong
        s_buf[s_head] = r; s_tbuf[s_head] = now;
        s_head = (s_head + 1) % N_SAMPLES; if (s_count < N_SAMPLES) s_count++;
        g.trend = computeTrend(now);
        distanceRange(r, g.dmin, g.dmax);
        g.level = proximityLevel(r);
      } else g.lost = true;
    } else if (tgt[0]) {
      g.active = true;
      memcpy(g.id, tgt, 4);
      DeviceView d;
      if (trackerGet(tgt, d) && d.ageS <= 5) {
        g.rssi = d.rssi;
        s_buf[s_head] = d.rssi; s_tbuf[s_head] = now;
        s_head = (s_head + 1) % N_SAMPLES; if (s_count < N_SAMPLES) s_count++;
        g.trend = computeTrend(now);
        distanceRange(d.rssi, g.dmin, g.dmax);
        g.level = proximityLevel(d.rssi);
      } else {
        g.lost = true;
      }
    }
    portENTER_CRITICAL(&s_mux); s_state = g; portEXIT_CRITICAL(&s_mux);

    // Buzzer: short beeps; pitch = proximity, and beeps come faster when closer (works even half-deaf in noise).
    const bool verifying = probe != 0;
    if (g.active && !g.lost && !g.muted && (!verifying || g.inArea)) {   // verify: silent until in the area
      const uint32_t period = 900 - g.level * 7;        // 900 ms far .. 200 ms very close
      if (now - lastBeep >= period) {
        lastBeep = now;
        const uint32_t hz = BUZZ_MIN_HZ + (BUZZ_MAX_HZ - BUZZ_MIN_HZ) * g.level / 100;
        ledcWriteTone(BUZZER_LEDC_CH, hz);
        if (displayMirror()) Serial.printf("@BEEP %lu\n", (unsigned long)hz);   // laptop simulator plays it
        vTaskDelay(pdMS_TO_TICKS(60));
        ledcWriteTone(BUZZER_LEDC_CH, 0);
      }
    }
    vTaskDelay(pdMS_TO_TICKS(250));
  }
}

void guidanceBegin() {
  xTaskCreatePinnedToCore(guidanceTask, "guide", 4096, nullptr, 1, nullptr, 1);
}

void guidanceSetTarget(const char* id) {
  portENTER_CRITICAL(&s_mux);
  strncpy(s_target, id ? id : "", 3); s_target[3] = 0;
  trackerPin(id && id[0] ? s_target : nullptr);       // keep the tracked phone in a full table (busy rooms)
  s_count = 0; s_head = 0;                               // new target: forget the old trend
  portEXIT_CRITICAL(&s_mux);
}

GuideState guidanceState() {
  portENTER_CRITICAL(&s_mux); GuideState g = s_state; portEXIT_CRITICAL(&s_mux);
  return g;
}

void guidanceSetMuted(bool m) { s_muted = m; if (m) ledcWriteTone(BUZZER_LEDC_CH, 0); }
bool guidanceMuted()          { return s_muted; }
