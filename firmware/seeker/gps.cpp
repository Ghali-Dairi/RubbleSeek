#include "gps.h"
#include <TinyGPSPlus.h>
#include "config.h"

// TinyGPSPlus is only touched by the GPS task. Other tasks read the snapshot below (no torn lat/lon).
static TinyGPSPlus    s_gps;
static HardwareSerial s_serial(2);
static portMUX_TYPE   s_mux = portMUX_INITIALIZER_UNLOCKED;
static uint64_t s_epochMsAtSync = 0;   // UTC ms at the last valid time sentence
static uint32_t s_millisAtSync  = 0;   // millis() at that same instant
static bool     s_timeValid     = false;
static char     s_date[9]       = {0};
static GpsSnap  s_snap          = {false, 0, 0, 0, 99.9f, 0};
static uint32_t s_lastFixMs     = 0;
static volatile uint32_t s_chars = 0;

// Days since 1970-01-01 (Howard Hinnant's civil-date algorithm).
static int64_t daysFromCivil(int y, unsigned m, unsigned d) {
  y -= m <= 2;
  const int64_t era = (y >= 0 ? y : y - 399) / 400;
  const unsigned yoe = (unsigned)(y - era * 400);
  const unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1;
  const unsigned doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
  return era * 146097 + (int64_t)doe - 719468;
}

static void gpsTask(void*) {
  for (;;) {
    while (s_serial.available()) s_gps.encode(s_serial.read());
    s_chars = s_gps.charsProcessed();

    // Note: the sentence arrives 0.1–0.5 s after the true second, so this clock is good for intervals,
    // not for comparing two devices (measure LoRa latency with the ACK round-trip instead).
    if (s_gps.time.isUpdated() && s_gps.date.isValid() && s_gps.time.isValid() && s_gps.date.year() >= 2024) {
      int64_t days = daysFromCivil(s_gps.date.year(), s_gps.date.month(), s_gps.date.day());
      uint64_t ms = ((uint64_t)days * 86400ULL + s_gps.time.hour() * 3600ULL +
                     s_gps.time.minute() * 60ULL + s_gps.time.second()) * 1000ULL +
                    s_gps.time.centisecond() * 10ULL;
      uint32_t at = millis() - s_gps.time.age();
      char date[9];
      snprintf(date, sizeof(date), "%04u%02u%02u", s_gps.date.year(), s_gps.date.month(), s_gps.date.day());
      portENTER_CRITICAL(&s_mux);
      s_epochMsAtSync = ms;
      s_millisAtSync  = at;
      s_timeValid     = true;
      memcpy(s_date, date, sizeof(date));
      portEXIT_CRITICAL(&s_mux);
    }

    if (s_gps.location.isUpdated() && s_gps.location.isValid()) s_lastFixMs = millis();
    GpsSnap n;
    n.fix  = s_gps.location.isValid() && (millis() - s_lastFixMs) < 3000;
    n.lat  = s_gps.location.lat();
    n.lon  = s_gps.location.lng();
    n.sats = s_gps.satellites.isValid() ? s_gps.satellites.value() : 0;
    n.hdop = s_gps.hdop.isValid() ? s_gps.hdop.hdop() : 99.9f;
    n.quality = n.fix ? (n.hdop < 2.0f ? 3 : 2) : (s_timeValid ? 1 : 0);
    portENTER_CRITICAL(&s_mux);
    s_snap = n;
    portEXIT_CRITICAL(&s_mux);

    vTaskDelay(pdMS_TO_TICKS(20));
  }
}

void gpsBegin() {
  s_serial.begin(GPS_BAUD, SERIAL_8N1, PIN_GPS_RX, PIN_GPS_TX);
  xTaskCreatePinnedToCore(gpsTask, "gps", 3072, nullptr, 1, nullptr, 1);
}

GpsSnap gpsSnapshot() {
  portENTER_CRITICAL(&s_mux);
  GpsSnap c = s_snap;
  portEXIT_CRITICAL(&s_mux);
  return c;
}

bool gpsTimeValid() { return s_timeValid; }

uint64_t gpsUtcMs(uint32_t tMs) {
  portENTER_CRITICAL(&s_mux);
  bool ok = s_timeValid; uint64_t base = s_epochMsAtSync; uint32_t at = s_millisAtSync;
  portEXIT_CRITICAL(&s_mux);
  if (!ok) return 0;
  return base + (int32_t)(tMs - at);   // signed: the stamp may be slightly older than the sync
}

bool gpsDateString(char out[9]) {
  portENTER_CRITICAL(&s_mux);
  bool ok = s_timeValid;
  if (ok) memcpy(out, s_date, 9);
  portEXIT_CRITICAL(&s_mux);
  return ok;
}

bool     gpsHasFix() { return gpsSnapshot().fix; }
uint8_t  gpsSats()   { return gpsSnapshot().sats; }
uint32_t gpsChars()  { return s_chars; }
