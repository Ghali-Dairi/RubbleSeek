#include "tracker.h"
#include <algorithm>
#include "config.h"

// Grouping rules (docs/PROJECT_BRIEF.md §5, simplified for an MCU):
//  Wi-Fi, global MAC      -> key = MAC
//  Wi-Fi, randomised MAC  -> key = IE fingerprint (a phone keeps its capability IEs when it changes MAC)
//  BLE,   public address  -> key = address
//  BLE,   random address  -> signature (company, sub-type, length, TX power). Addresses with the same
//                            signature are merged only if they never overlap in time (rotation, not two phones).
struct Dev {
  bool     used;
  char     id[4];
  uint8_t  src;
  uint32_t key;          // grouping key
  uint32_t curAddr;      // current address (salted 32-bit) for BLE rotation logic
  uint32_t curAddrSeen;
  uint8_t  nAddrs;
  float    x, p;         // Kalman state (dBm) and variance
  int8_t   raw;
  uint32_t first, last, hits;
  bool     findMy;
};

struct Addr { uint32_t key; uint32_t last; };

static Dev      s_dev[TRACK_MAX_DEVICES];
static Addr     s_addr[128];           // distinct addresses seen recently (naive count)
static uint32_t s_nextId = 0;
static SemaphoreHandle_t s_lock;

static void makeId(uint32_t n, char out[4]) {       // 0->A, 25->Z, 26->AA ...
  if (n < 26) { out[0] = 'A' + n; out[1] = 0; return; }
  n -= 26;
  out[0] = 'A' + (n / 26) % 26; out[1] = 'A' + n % 26; out[2] = 0;
}

static inline uint32_t mix(uint32_t h, uint32_t v) { h ^= v; h *= 16777619u; return h; }

static void noteAddr(uint32_t a, uint32_t now) {
  int freeIdx = -1, oldest = 0;
  for (int i = 0; i < 128; i++) {
    if (s_addr[i].key == a) { s_addr[i].last = now; return; }
    if (freeIdx < 0 && (s_addr[i].key == 0 || now - s_addr[i].last > TRACK_EXPIRE_MS)) freeIdx = i;
    if (s_addr[i].last < s_addr[oldest].last) oldest = i;
  }
  int i = freeIdx >= 0 ? freeIdx : oldest;
  s_addr[i] = {a ? a : 1, now};
}

static char s_pin[4] = "";             // the tracked device: never recycled while the table is full
static Dev* newDev(uint32_t key, uint8_t src, uint32_t now) {
  // table full (busy room: dozens of rotating addresses): recycle, in this order, a device silent for > 5 s
  // (the oldest), else the one heard the fewest times (a passing address), never the tracked one
  int idx = -1, quiet = -1, weak = -1;
  for (int i = 0; i < TRACK_MAX_DEVICES; i++) {
    Dev& x = s_dev[i];
    if (!x.used || now - x.last > TRACK_EXPIRE_MS) { idx = i; break; }
    if (s_pin[0] && !strcmp(x.id, s_pin)) continue;
    if (now - x.last > 5000 && (quiet < 0 || x.last < s_dev[quiet].last)) quiet = i;
    if (weak < 0 || x.hits < s_dev[weak].hits) weak = i;
  }
  if (idx < 0) idx = quiet >= 0 ? quiet : weak;
  Dev& d = s_dev[idx];
  memset(&d, 0, sizeof(d));
  d.used = true; d.key = key; d.src = src; d.first = now; d.p = 25.0f;
  makeId(s_nextId++ % 702, d.id);
  return &d;
}

static void kalman(Dev& d, int8_t z) {
  if (d.hits == 0) { d.x = z; d.p = KALMAN_R; return; }
  d.p += KALMAN_Q;                          // predict: the rescuer moves, RSSI drifts
  const float k = d.p / (d.p + KALMAN_R);   // update
  d.x += k * (z - d.x);
  d.p *= (1.0f - k);
}

void trackerBegin() {
  s_lock = xSemaphoreCreateMutex();
  memset(s_dev, 0, sizeof(s_dev));
  memset(s_addr, 0, sizeof(s_addr));
}

void trackerUpdate(const Observation& o, uint32_t macKey) {
  const uint32_t now = o.tMs;
  xSemaphoreTake(s_lock, portMAX_DELAY);
  noteAddr(macKey, now);

  Dev* d = nullptr;
  if (o.kind == OBS_WIFI) {
    const uint32_t key = o.addrType ? mix(0x57u, o.ieHash) : mix(0x47u, macKey);
    for (auto& x : s_dev) if (x.used && x.key == key && now - x.last <= TRACK_EXPIRE_MS) { d = &x; break; }
    if (!d) d = newDev(key, 1, now);
    if (d->curAddr != macKey) { d->curAddr = macKey; if (d->nAddrs < 255) d->nAddrs++; }
  } else {
    const bool isPublic = (o.addrType == 0);
    uint32_t key = isPublic ? mix(0x50u, macKey)
                            : mix(mix(mix(mix(0x52u, o.companyId), o.subType), o.len), (uint8_t)o.txPower);
    if (isPublic) {
      for (auto& x : s_dev) if (x.used && x.key == key && now - x.last <= TRACK_EXPIRE_MS) { d = &x; break; }
    } else {
      // 1) same address already in a device -> that device
      for (auto& x : s_dev) if (x.used && x.key == key && x.curAddr == macKey && now - x.last <= TRACK_EXPIRE_MS) { d = &x; break; }
      // 2) same signature, its address went quiet -> address rotation of the same phone
      if (!d) for (auto& x : s_dev)
        if (x.used && x.key == key && now - x.curAddrSeen > BLE_ROTATE_GAP_MS && now - x.last <= TRACK_EXPIRE_MS) { d = &x; break; }
    }
    if (!d) d = newDev(key, 2, now);
    if (d->curAddr != macKey) { d->curAddr = macKey; if (d->nAddrs < 255) d->nAddrs++; }
    d->curAddrSeen = now;
    if (o.companyId == 0x004C && o.subType == 0x12) d->findMy = true;
  }
  kalman(*d, o.rssi);
  d->raw = o.rssi;
  d->last = now;
  d->hits++;
  xSemaphoreGive(s_lock);
}

size_t trackerSnapshot(DeviceView* out, size_t max) {
  const uint32_t now = millis();
  size_t n = 0;
  xSemaphoreTake(s_lock, portMAX_DELAY);
  for (auto& d : s_dev) {
    if (!d.used || now - d.last > TRACK_EXPIRE_MS || n >= max) continue;
    DeviceView& v = out[n++];
    memcpy(v.id, d.id, 4);
    v.src = d.src; v.nAddrs = d.nAddrs; v.rssi = (int8_t)lroundf(d.x); v.rawRssi = d.raw;
    v.ageS = (uint16_t)((now - d.last) / 1000); v.hits = d.hits; v.key = d.key; v.findMy = d.findMy;
  }
  xSemaphoreGive(s_lock);
  std::sort(out, out + n, [](const DeviceView& a, const DeviceView& b) { return a.rssi > b.rssi; });
  return n;
}

bool trackerGet(const char* id, DeviceView& out) {
  DeviceView all[TRACK_MAX_DEVICES];
  size_t n = trackerSnapshot(all, TRACK_MAX_DEVICES);
  for (size_t i = 0; i < n; i++) if (strcmp(all[i].id, id) == 0) { out = all[i]; return true; }
  return false;
}

uint16_t trackerCount() {
  DeviceView all[TRACK_MAX_DEVICES];
  return (uint16_t)trackerSnapshot(all, TRACK_MAX_DEVICES);
}

uint16_t trackerNaiveCount() {
  const uint32_t now = millis();
  uint16_t n = 0;
  xSemaphoreTake(s_lock, portMAX_DELAY);
  for (auto& a : s_addr) if (a.key && now - a.last <= TRACK_EXPIRE_MS) n++;
  xSemaphoreGive(s_lock);
  return n;
}

void trackerPrint() {
  DeviceView all[TRACK_MAX_DEVICES];
  size_t n = trackerSnapshot(all, TRACK_MAX_DEVICES);
  Serial.printf("DEVICES fingerprinted=%u naive_addrs=%u\n", (unsigned)n, trackerNaiveCount());
  for (size_t i = 0; i < n; i++)
    Serial.printf("  %-3s src=%s%s rssi=%4d raw=%4d addrs=%3u hits=%6lu age=%us%s\n", all[i].id,
                  (all[i].src & 1) ? "W" : "-", (all[i].src & 2) ? "B" : "-", all[i].rssi, all[i].rawRssi,
                  all[i].nAddrs, (unsigned long)all[i].hits, all[i].ageS, all[i].findMy ? " FINDMY" : "");
}

void trackerPin(const char* id) {
  xSemaphoreTake(s_lock, portMAX_DELAY);
  if (id) { strncpy(s_pin, id, 3); s_pin[3] = 0; } else s_pin[0] = 0;
  xSemaphoreGive(s_lock);
}
