#include "logger.h"
#include <SD.h>
#include <SPI.h>
#include "mbedtls/sha256.h"
#include "esp_system.h"
#include "config.h"
#include "spi_lock.h"
#include "obs.h"
#include "gps.h"
#include "tracker.h"
#include "exam.h"

static uint8_t  s_salt[SALT_BYTES];
static volatile bool s_sdOk = false;
static volatile bool s_paused = false;
static char     s_session[16] = "nosd";         // "20261012" or "b0007"
static bool     s_filesReady = false;

static char     s_wifiBuf[8192]; static size_t s_wifiLen = 0;
static char     s_bleBuf[8192];  static size_t s_bleLen  = 0;
static char     s_evtBuf[2048];  static size_t s_evtLen  = 0;
static char     s_findBuf[1024]; static size_t s_findLen = 0;
static SemaphoreHandle_t s_lock;
static uint32_t s_wifiRows = 0, s_bleRows = 0, s_bytes = 0;

static inline uint32_t fnv1a(uint32_t h, const uint8_t* d, size_t n) {
  for (size_t i = 0; i < n; i++) { h ^= d[i]; h *= 16777619u; }
  return h;
}

void hashMac(const uint8_t mac[6], char out[2 * MAC_HASH_BYTES + 1]) {
  uint8_t in[SALT_BYTES + 6], dig[32];
  memcpy(in, s_salt, SALT_BYTES);
  memcpy(in + SALT_BYTES, mac, 6);
  mbedtls_sha256_ret(in, sizeof(in), dig, 0);
  static const char hex[] = "0123456789abcdef";
  for (int i = 0; i < MAC_HASH_BYTES; i++) {
    out[2 * i]     = hex[dig[i] >> 4];
    out[2 * i + 1] = hex[dig[i] & 0xF];
  }
  out[2 * MAC_HASH_BYTES] = 0;
}

// Cheap salted key for the in-RAM tracker (never written to the card).
uint32_t hashMac32(const uint8_t mac[6]) {
  return fnv1a(fnv1a(2166136261u, s_salt, SALT_BYTES), mac, 6);
}

// The IE fingerprint is the same for every phone of a model, across boots. Salting it keeps
// within-session clustering (RQ3) but stops linking logs between sessions (privacy rule §12).
static uint32_t saltIeHash(uint32_t ie) {
  return fnv1a(fnv1a(2166136261u, s_salt, SALT_BYTES), (const uint8_t*)&ie, 4);
}

// Timestamp: GPS UTC ms when available, else ms since boot. t_src says which, so analysis never mixes them up.
static void stamp(uint32_t tMs, uint64_t& t, const char*& src) {
  uint64_t utc = gpsUtcMs(tMs);
  if (utc) { t = utc; src = "gps"; } else { t = tMs; src = "boot"; }
}

static void appendFile(const char* kind, const char* header, char* buf, size_t& len) {
  if (len == 0) return;
  if (s_sdOk) {
    char path[48];
    snprintf(path, sizeof(path), "%s/%s_%s.csv", LOG_DIR, kind, s_session);
    SpiGuard g;
    bool isNew = !SD.exists(path);
    File f = SD.open(path, FILE_APPEND);
    if (f) {
      if (isNew) f.print(header);
      f.write((const uint8_t*)buf, len);
      f.close();
      s_bytes += len;
    } else {
      s_sdOk = false;   // card removed or full: keep running, report it in status
    }
  }
  len = 0;
}

static void chooseSession() {
  // Name the session by GPS date if known, otherwise by a boot counter kept on the card.
  char date[9];
  if (gpsDateString(date)) {
    snprintf(s_session, sizeof(s_session), "%s", date);
  } else if (s_sdOk) {
    SpiGuard g;
    uint32_t n = 0;
    File f = SD.open(LOG_DIR "/boot.txt", FILE_READ);
    if (f) { n = f.parseInt(); f.close(); }
    n++;
    f = SD.open(LOG_DIR "/boot.txt", FILE_WRITE);
    if (f) { f.print(n); f.close(); }
    snprintf(s_session, sizeof(s_session), "b%04lu", (unsigned long)n);
  }
  s_filesReady = true;
}

static void flushAll() {
  if (!s_filesReady) chooseSession();
  xSemaphoreTake(s_lock, portMAX_DELAY);
  appendFile("wifi", "t_ms,ch,rssi,mac_hash,local_bit,seq,ie_hash,t_src\n", s_wifiBuf, s_wifiLen);
  appendFile("ble", "t_ms,rssi,addr_hash,addr_type,company_id,sub_type,tx_power,len,t_src\n", s_bleBuf, s_bleLen);
  appendFile("events", "t_ms,event,detail,t_src\n", s_evtBuf, s_evtLen);
  appendFile("finds", "utc,spot_id,lat,lon,rssi,phones,status,acked,retries\n", s_findBuf, s_findLen);
  xSemaphoreGive(s_lock);
}

static void loggerTask(void*) {
  Observation o;
  uint32_t lastFlush = millis();
  char h[2 * MAC_HASH_BYTES + 1];
  for (;;) {
    if (xQueueReceive(g_obsQueue, &o, pdMS_TO_TICKS(100)) == pdTRUE) {
      if (!o.peerId) trackerUpdate(o, hashMac32(o.mac));   // guidance and the app work even when logging is paused
      examObserve(o);                                      // exam mode: per-session keys + seeker beacons
      if (!s_paused) {
        hashMac(o.mac, h);
        uint64_t t; const char* src; stamp(o.tMs, t, src);
        xSemaphoreTake(s_lock, portMAX_DELAY);
        if (o.kind == OBS_WIFI && s_wifiLen < sizeof(s_wifiBuf) - 96) {
          s_wifiLen += snprintf(s_wifiBuf + s_wifiLen, sizeof(s_wifiBuf) - s_wifiLen,
                                "%llu,%u,%d,%s,%u,%u,%08lx,%s\n", (unsigned long long)t, o.channel, o.rssi,
                                h, o.addrType, o.seq, (unsigned long)saltIeHash(o.ieHash), src);
          s_wifiRows++;
        } else if (o.kind == OBS_BLE && s_bleLen < sizeof(s_bleBuf) - 96) {
          s_bleLen += snprintf(s_bleBuf + s_bleLen, sizeof(s_bleBuf) - s_bleLen,
                               "%llu,%d,%s,%u,%u,%u,%d,%u,%s\n", (unsigned long long)t, o.rssi, h,
                               o.addrType, o.companyId, o.subType, o.txPower, o.len, src);
          s_bleRows++;
        } else {
          g_obsDropped++;   // buffer full until next flush
        }
        xSemaphoreGive(s_lock);
      }
    }
    if (millis() - lastFlush >= LOG_FLUSH_MS) {
      flushAll();
      lastFlush = millis();
    }
  }
}

bool loggerBegin() {
  for (int i = 0; i < SALT_BYTES; i += 4) {      // new salt every boot: hashes can't be linked across sessions
    uint32_t r = esp_random();
    memcpy(s_salt + i, &r, 4);
  }
  s_lock = xSemaphoreCreateMutex();
  {
    SpiGuard g;
    pinMode(PIN_LORA_NSS, OUTPUT);                 // keep LoRa deselected so it never answers on the shared bus
    digitalWrite(PIN_LORA_NSS, HIGH);
    SPI.begin(PIN_LORA_SCK, PIN_LORA_MISO, PIN_LORA_MOSI);
    s_sdOk = SD.begin(PIN_SD_CS, SPI, 10000000);
    if (s_sdOk && !SD.exists(LOG_DIR)) SD.mkdir(LOG_DIR);
  }
  xTaskCreatePinnedToCore(loggerTask, "logger", 6144, nullptr, 2, nullptr, 1);
  return s_sdOk;
}

void loggerEvent(const char* event, const char* detail) {
  uint64_t t; const char* src; stamp(millis(), t, src);
  xSemaphoreTake(s_lock, portMAX_DELAY);
  if (s_evtLen < sizeof(s_evtBuf) - 160)
    s_evtLen += snprintf(s_evtBuf + s_evtLen, sizeof(s_evtBuf) - s_evtLen, "%llu,%s,%s,%s\n",
                         (unsigned long long)t, event, detail ? detail : "", src);
  xSemaphoreGive(s_lock);
}

void loggerFind(const char* row) {
  xSemaphoreTake(s_lock, portMAX_DELAY);
  if (s_findLen < sizeof(s_findBuf) - 128)
    s_findLen += snprintf(s_findBuf + s_findLen, sizeof(s_findBuf) - s_findLen, "%s\n", row);
  xSemaphoreGive(s_lock);
}

void        loggerSetPaused(bool p) { s_paused = p; }
bool        loggerPaused()          { return s_paused; }
void        loggerFlushNow()        { flushAll(); }
bool        loggerSdOk()            { return s_sdOk; }
uint32_t    loggerWifiRows()        { return s_wifiRows; }
uint32_t    loggerBleRows()         { return s_bleRows; }
uint32_t    loggerBytes()           { return s_bytes; }
const char* loggerSessionName()     { return s_session; }
