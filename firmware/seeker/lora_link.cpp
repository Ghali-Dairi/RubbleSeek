#include "lora_link.h"
#include <SPI.h>
#include <LoRa.h>
#include "config.h"
#include "protocol.h"
#include "spi_lock.h"
#include "gps.h"
#include "logger.h"

static const int MAX_FINDS = 32;
struct Job { uint16_t spotId; uint8_t type; };   // by spot id: table slots move when new finds arrive

static FindRecord        s_finds[MAX_FINDS];
static uint8_t           s_nFinds = 0;
static uint16_t          s_nextSpot = 1;
static uint8_t           s_seq = 0;
static volatile bool     s_ok = false;
static volatile uint32_t s_version = 0, s_tx = 0, s_ack = 0;
static QueueHandle_t     s_jobs;
static SemaphoreHandle_t s_lock;

// Token bucket: 1 % of an hour = 36 000 ms of airtime. Refills continuously; capped so a burst can't exceed it.
static const double BUDGET_MAX_MS = 3600000.0 * LORA_DUTY_PERMILLE / 1000.0;
static double   s_budgetMs = BUDGET_MAX_MS;
static uint32_t s_budgetAt = 0;
static double   s_usedMs = 0;     // airtime used in the current hour (for the status line)
static uint32_t s_hourStart = 0;

static void refill() {
  const uint32_t now = millis();
  s_budgetMs += (now - s_budgetAt) * (LORA_DUTY_PERMILLE / 1000.0);
  if (s_budgetMs > BUDGET_MAX_MS) s_budgetMs = BUDGET_MAX_MS;
  s_budgetAt = now;
  if (now - s_hourStart >= 3600000UL) { s_hourStart = now; s_usedMs = 0; }
}

static void applySettings() {
  LoRa.setSpreadingFactor(LORA_SF);
  LoRa.setSignalBandwidth(LORA_BW_HZ);
  LoRa.setCodingRate4(LORA_CR_DENOM);
  LoRa.setSyncWord(LORA_SYNC_WORD);
  LoRa.setTxPower(LORA_TX_DBM);
  LoRa.setPreambleLength(LORA_PREAMBLE);
  LoRa.enableCrc();
}

bool loraLinkBegin() {
  if (!s_lock) { s_lock = xSemaphoreCreateMutex(); s_jobs = xQueueCreate(16, sizeof(Job)); }
  SpiGuard g;
  LoRa.setSPI(SPI);
  LoRa.setPins(PIN_LORA_NSS, PIN_LORA_RST, PIN_LORA_DIO0);
  s_ok = LoRa.begin(LORA_FREQ_HZ);            // reads the chip version register: proves SPI wiring + power
  if (s_ok) { applySettings(); LoRa.sleep(); }
  digitalWrite(PIN_LORA_NSS, HIGH);           // release the shared bus for the SD card
  return s_ok;
}

static bool sendOnce(const FindRecord& f, uint8_t type, uint16_t& rtt) {
  FindPacket p{};
  p.magic = RS_MAGIC; p.type = type; p.seekerId = RS_SEEKER_ID; p.seq = ++s_seq;
  p.utc = f.utc; p.lat_e6 = (int32_t)lround(f.lat * 1e6); p.lon_e6 = (int32_t)lround(f.lon * 1e6);
  p.rssi = f.rssi; p.phones = f.phones; p.status = f.status;
  GpsSnap gs = gpsSnapshot();
  p.hdop_x10 = (uint8_t)constrain((int)lroundf(gs.hdop * 10), 0, 255);
  p.spotId = f.spotId;

  const uint32_t air = loraAirtimeMs(sizeof(p), LORA_SF, LORA_BW_HZ, LORA_CR_DENOM, LORA_PREAMBLE);
  for (;;) {                                  // wait for airtime budget instead of breaking the duty cycle
    refill();
    if (s_budgetMs >= air) break;
    vTaskDelay(pdMS_TO_TICKS(250));
  }
  s_budgetMs -= air; s_usedMs += air;

  const uint32_t t0 = millis();
  {
    SpiGuard g;
    LoRa.idle();
    LoRa.beginPacket();
    LoRa.write((const uint8_t*)&p, sizeof(p));
    LoRa.endPacket();                          // blocking until TX done (~0.2 s at SF9)
  }
  s_tx++;
  while (millis() - t0 < LORA_ACK_TIMEOUT_MS) {
    int n;
    AckPacket a{};
    {
      SpiGuard g;
      n = LoRa.parsePacket();
      if (n == sizeof(AckPacket)) LoRa.readBytes((uint8_t*)&a, sizeof(a));
      else if (n > 0) while (LoRa.available()) LoRa.read();
    }
    if (n == sizeof(AckPacket) && a.magic == RS_MAGIC && a.type == PKT_ACK &&
        a.seekerId == RS_SEEKER_ID && a.seq == p.seq) {
      rtt = (uint16_t)(millis() - t0);
      s_ack++;
      SpiGuard g; LoRa.sleep();
      return true;
    }
    vTaskDelay(pdMS_TO_TICKS(15));
  }
  SpiGuard g; LoRa.sleep();
  return false;
}

static void logFind(const FindRecord& f) {
  char row[128];
  snprintf(row, sizeof(row), "%lu,%u,%.6f,%.6f,%d,%u,%u,%u,%u", (unsigned long)f.utc, f.spotId, f.lat, f.lon,
           f.rssi, f.phones, f.status, f.acked ? 1 : 0, f.retries);
  loggerFind(row);
}

static void loraTask(void*) {
  Job j;
  for (;;) {
    if (xQueueReceive(s_jobs, &j, portMAX_DELAY) != pdTRUE || !s_ok) continue;
    auto slotOf = [](uint16_t spot) { for (int i = 0; i < s_nFinds; i++) if (s_finds[i].spotId == spot) return i; return -1; };
    xSemaphoreTake(s_lock, portMAX_DELAY);
    int slot = slotOf(j.spotId);
    FindRecord f = slot >= 0 ? s_finds[slot] : FindRecord{};
    xSemaphoreGive(s_lock);
    if (slot < 0) continue;

    bool ok = false; uint16_t rtt = 0; uint8_t tries = 0;
    while (!ok && tries < LORA_MAX_RETRIES) {
      tries++;
      ok = sendOnce(f, j.type, rtt);
      Serial.printf("LORA tx spot=%u type=%u try=%u ack=%s rtt_ms=%u duty_pct=%.2f\n", f.spotId, j.type, tries,
                    ok ? "yes" : "no", rtt, loraDutyUsedPct());
      if (!ok) vTaskDelay(pdMS_TO_TICKS(400 + (esp_random() % 600)));   // random back-off avoids repeat collisions
    }
    xSemaphoreTake(s_lock, portMAX_DELAY);
    slot = slotOf(j.spotId);
    FindRecord copy = f;
    if (slot >= 0) {
      FindRecord& r = s_finds[slot];
      r.retries = tries - 1; r.acked = ok; r.failed = !ok; r.rttMs = rtt;
      copy = r;
    }
    s_version++;
    xSemaphoreGive(s_lock);
    logFind(copy);
  }
}

static bool started = false;
static void ensureTask() {
  if (started) return;
  started = true;
  s_hourStart = s_budgetAt = millis();
  xTaskCreatePinnedToCore(loraTask, "lora", 4096, nullptr, 1, nullptr, 1);
}

uint16_t loraMarkFind(int8_t rssi, uint8_t phones) {
  ensureTask();
  GpsSnap gs = gpsSnapshot();
  uint64_t utcMs = gpsUtcMs(millis());
  xSemaphoreTake(s_lock, portMAX_DELAY);
  // Newest first: shift the table down, drop the oldest when full.
  if (s_nFinds < MAX_FINDS) s_nFinds++;
  memmove(&s_finds[1], &s_finds[0], sizeof(FindRecord) * (s_nFinds - 1));
  FindRecord& f = s_finds[0];
  memset(&f, 0, sizeof(f));
  f.spotId = s_nextSpot++;
  f.utc = (uint32_t)(utcMs / 1000ULL);
  f.lat = gs.fix ? gs.lat : 0; f.lon = gs.fix ? gs.lon : 0;
  f.rssi = rssi; f.phones = phones; f.status = 0;
  const uint16_t id = f.spotId;
  s_version++;
  xSemaphoreGive(s_lock);
  Job j{id, PKT_FIND};
  xQueueSend(s_jobs, &j, 0);
  return id;
}

bool loraSetStatus(uint16_t spotId, uint8_t status) {
  ensureTask();
  xSemaphoreTake(s_lock, portMAX_DELAY);
  int idx = -1;
  for (int i = 0; i < s_nFinds; i++) if (s_finds[i].spotId == spotId) { idx = i; break; }
  if (idx >= 0) { s_finds[idx].status = status; s_finds[idx].acked = false; s_version++; }
  xSemaphoreGive(s_lock);
  if (idx < 0) return false;
  Job j{spotId, PKT_STATUS_UPDATE};
  xQueueSend(s_jobs, &j, 0);
  return true;
}

size_t loraFinds(FindRecord* out, size_t max) {
  xSemaphoreTake(s_lock, portMAX_DELAY);
  size_t n = min((size_t)s_nFinds, max);
  memcpy(out, s_finds, n * sizeof(FindRecord));
  xSemaphoreGive(s_lock);
  return n;
}

bool     loraLinkOk()       { return s_ok; }
uint32_t loraFindsVersion() { return s_version; }
uint32_t loraTxCount()      { return s_tx; }
uint32_t loraAckCount()     { return s_ack; }
float    loraDutyUsedPct()  { return (float)(s_usedMs / 3600000.0 * 100.0); }
