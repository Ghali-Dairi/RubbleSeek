#include "exam.h"
#include <WiFi.h>
#include <esp_now.h>
#include <Preferences.h>
#include <esp_wifi.h>
#include "logger.h"
#include "sniffer.h"

// ---------------- ESP-NOW messages (broadcast, small, fixed layout) ----------------
#define EN_MAGIC   0xE5
#define EN_BEACON  1
#define EN_REPORT  2
#define EN_VERIFY  3   // lead -> handheld: follow this key (0 = stop)
#define EN_VRSSI   4   // handheld -> lead: my RSSI of that key
#define REPORT_MAX 32

struct __attribute__((packed)) BeaconMsg {
  uint8_t magic, type, from, active;   // active: 0 idle, 1 baseline, 2 monitoring
  uint16_t session;
  uint8_t  salt[8];
};
struct __attribute__((packed)) ReportEntry { uint32_t key; int8_t rssi; uint8_t hits; };
struct __attribute__((packed)) ReportMsg {
  uint8_t magic, type, from, n;
  uint16_t session;
  int8_t   peers[EXAM_MAX_SEEKERS];    // what this seeker hears of S1..S4 beacons (self-calibration)
  int8_t   tag;                        // what this seeker hears of the calibration beacon (fingerprinting)
  ReportEntry e[REPORT_MAX];
};
static_assert(sizeof(ReportMsg) <= 250, "ESP-NOW payload limit is 250 bytes");
#define PATROL_MAX 8
struct __attribute__((packed)) PatrolItem { uint32_t key; uint16_t alertId; };
struct __attribute__((packed)) PatrolMsg { uint8_t magic, type, from, n; uint16_t session; uint16_t focus; PatrolItem it[PATROL_MAX]; };   // lead -> handheld
struct __attribute__((packed)) HeardItem { uint16_t alertId; int8_t rssi; };
struct __attribute__((packed)) HeardMsg { uint8_t magic, type, from, n; uint16_t session; HeardItem it[PATROL_MAX]; };                    // handheld -> lead

// ---------------- local measurements (every seeker) ----------------
struct Local { uint32_t key; float ema; uint16_t hits; uint32_t last; };
static Local    s_local[64];
static int8_t   s_peer[EXAM_MAX_SEEKERS];        // my RSSI of other seekers' beacons
static uint32_t s_peerAt[EXAM_MAX_SEEKERS];
static float    s_tagEma = -127; static uint32_t s_tagAt = 0;   // my RSSI of the calibration beacon (handheld S5, or tag id 9)
static int8_t   s_tagBy[EXAM_MAX_SEEKERS]; static uint32_t s_tagByAt[EXAM_MAX_SEEKERS];
#define TAG_ID 9

// ---------------- fused view (lead) ----------------
struct Fused {
  uint32_t key;
  int8_t   by[EXAM_MAX_SEEKERS];
  uint32_t at[EXAM_MAX_SEEKERS];
  uint16_t hits;              // total hits across seekers in the current window
  uint32_t first, last;
  bool     baseline, alerted;
  uint8_t  sec[EXAM_MAX_SEEKERS];   // frames heard by each seeker since the last bridge line (serial bridge, 1 s)
};
static Fused    s_fused[96];
static int8_t   s_links[EXAM_MAX_SEEKERS][EXAM_MAX_SEEKERS];   // [listener][beacon]
static uint32_t s_seenAt[EXAM_MAX_SEEKERS];

// Created at static init: the guidance, sniffer and BLE tasks call into this module before examBegin() runs.
static SemaphoreHandle_t s_lock = xSemaphoreCreateMutex();
static ExamState s_state = EXAM_IDLE;
static char      s_room[16] = "";
static uint32_t  s_startMs = 0, s_baselineEndMs = 0, s_lastBeacon = 0;
static uint16_t  s_session = 0;
static uint8_t   s_salt[8];
static ExamAlert s_alerts[EXAM_MAX_ALERTS]; static uint8_t s_nAlerts = 0;
static uint16_t  s_nextAlert = 1;
static volatile uint32_t s_version = 0;
static bool      s_espnow = false;
// patrol / verify at desk (several phones in several areas)
static uint16_t  s_focus = 0;                                                    // lead: alert the proctor focused on (0 = all open)
struct Heard { uint16_t alertId; float ema; uint32_t at; float hist[24]; uint32_t histT[24]; int n, head; };
static Heard     s_heard[PATROL_MAX]; static uint8_t s_heardFrom = 0;           // lead: handheld's readings per alert
static PatrolItem s_patrol[PATROL_MAX]; static uint8_t s_nPatrol = 0; static uint32_t s_patrolAt = 0;   // handheld: what to watch
static const uint8_t BCAST[6] = {0xFF, 0xFF, 0xFF, 0xFF, 0xFF, 0xFF};

static inline bool isLead() { return RS_SEEKER_ID == 1; }

// ---------------- serial bridge to the course gateway (lead only) ----------------
// The lead prints the room as the gateway's "exam base" line protocol (docs/COURSE_PROTOCOL.md), so the Node-RED
// Exam room page runs on real seekers:  N,<id>,<x*10>,<y*10>,<uptime_s>,<bat>   heartbeat of each seeker heard
//                                       X,<key>,<r1>/<r2>/<r3>/<r4>,<frames>   one device, RSSI per seeker, frames in 1 s
// and answers MOVE / FAIL / REVIVE / REMOVE / AUTO / RESET with  A,<CMD>,OK|ERR,<info>.
static bool     s_bridge = false;
static float    s_pos[EXAM_MAX_SEEKERS][2] = {{0.3f, 0.3f}, {9.7f, 0.3f}, {0.3f, 7.7f}, {9.7f, 7.7f}};   // metres, 10 x 8 m room
static bool     s_failed[EXAM_MAX_SEEKERS];       // FAIL n: treat seeker n as down (demo of the re-layout on real boards)
static uint32_t s_upSince[EXAM_MAX_SEEKERS];
static inline int  idx(uint8_t seekerId) { return seekerId >= 1 && seekerId <= EXAM_MAX_SEEKERS ? seekerId - 1 : -1; }

static uint32_t sessionKey(const Observation& o) {
  // Same frame -> same key on every seeker. Randomised Wi-Fi MACs are keyed by their IE fingerprint.
  uint32_t h = 2166136261u;
  for (uint8_t b : s_salt) { h ^= b; h *= 16777619u; }
  if (o.kind == OBS_WIFI && o.addrType) { const uint8_t* p = (const uint8_t*)&o.ieHash; for (int i = 0; i < 4; i++) { h ^= p[i]; h *= 16777619u; } }
  else for (int i = 0; i < 6; i++) { h ^= o.mac[i]; h *= 16777619u; }
  return h ? h : 1;
}

static Fused* fusedFor(uint32_t key, uint32_t now, bool create) {
  Fused* freeF = nullptr; Fused* oldest = nullptr;
  for (auto& f : s_fused) {
    if (f.key == key) return &f;
    if (!freeF && f.key == 0) freeF = &f;
    if (!f.baseline && (!oldest || f.last < oldest->last)) oldest = &f;
  }
  if (!create) return nullptr;
  Fused* f = freeF ? freeF : oldest;
  if (!f) return nullptr;
  memset(f, 0, sizeof(*f));
  f->key = key; f->first = now;
  for (auto& b : f->by) b = -127;
  return f;
}

static void fuse(uint8_t seekerId, uint32_t key, int8_t rssi, uint8_t hits, uint32_t now) {
  int i = idx(seekerId);
  if (i < 0 || s_state == EXAM_IDLE || s_failed[i]) return;
  Fused* f = fusedFor(key, now, true);
  if (!f) return;
  f->by[i] = rssi; f->at[i] = now; f->last = now;
  if (now - f->first > EXAM_ALERT_WINDOW_MS && !f->alerted) { f->first = now; f->hits = 0; }   // sliding window
  f->hits = (uint16_t)min<uint32_t>(f->hits + hits, 65535);
  f->sec[i] = (uint8_t)min<int>(f->sec[i] + hits, 255);
  if (s_state == EXAM_BASELINE) f->baseline = true;   // heard while learning the room -> ignored for good
}

// ---------------- ESP-NOW ----------------
static void onRecv(const uint8_t*, const uint8_t* data, int len) {
  if (len < 4 || data[0] != EN_MAGIC) return;
  const uint32_t now = millis();
  if (data[1] == EN_BEACON && len == sizeof(BeaconMsg) && !isLead()) {
    const BeaconMsg* b = (const BeaconMsg*)data;
    xSemaphoreTake(s_lock, portMAX_DELAY);
    if (b->active && (b->session != s_session || s_state == EXAM_IDLE)) {
      memcpy(s_salt, b->salt, 8); s_session = b->session; memset(s_local, 0, sizeof(s_local));
      s_startMs = now; s_version++;
      snifferSetFixedChannel(EXAM_CHANNEL);           // stay where the lead is
      Serial.printf("EXAM joined session %u from S%u\n", b->session, b->from);
    }
    s_state = (ExamState)b->active;
    if (!b->active) snifferSetFixedChannel(0);
    s_lastBeacon = now;
    xSemaphoreGive(s_lock);
  } else if (data[1] == EN_VERIFY && !isLead() && RS_SEEKER_ID >= 5 && len >= (int)offsetof(PatrolMsg, it)) {
    const PatrolMsg* p = (const PatrolMsg*)data;
    if (p->session == s_session) {
      xSemaphoreTake(s_lock, portMAX_DELAY);
      s_nPatrol = min<int>(min<int>(p->n, PATROL_MAX), (len - (int)offsetof(PatrolMsg, it)) / (int)sizeof(PatrolItem));
      memcpy(s_patrol, p->it, s_nPatrol * sizeof(PatrolItem));
      s_patrolAt = now;
      xSemaphoreGive(s_lock);
    }
  } else if (data[1] == EN_VRSSI && isLead() && len >= (int)offsetof(HeardMsg, it)) {
    const HeardMsg* h = (const HeardMsg*)data;
    if (h->session != s_session) return;
    const int n = min<int>(min<int>(h->n, PATROL_MAX), (len - (int)offsetof(HeardMsg, it)) / (int)sizeof(HeardItem));
    xSemaphoreTake(s_lock, portMAX_DELAY);
    s_heardFrom = h->from;
    for (int k = 0; k < n; k++) {
      if (h->it[k].rssi <= -127) continue;
      Heard* e = nullptr;
      for (auto& x : s_heard) if (x.alertId == h->it[k].alertId) { e = &x; break; }
      if (!e) for (auto& x : s_heard) if (!x.alertId || now - x.at > 10000) { memset(&x, 0, sizeof(x)); x.alertId = h->it[k].alertId; e = &x; break; }
      if (!e) continue;
      e->ema = (e->at && now - e->at < 3000) ? e->ema + 0.4f * (h->it[k].rssi - e->ema) : h->it[k].rssi;
      e->at = now;
      e->hist[e->head] = e->ema; e->histT[e->head] = now; e->head = (e->head + 1) % 24; if (e->n < 24) e->n++;
    }
    xSemaphoreGive(s_lock);
  } else if (data[1] == EN_REPORT && isLead()) {
    const ReportMsg* r = (const ReportMsg*)data;
    if (len < (int)offsetof(ReportMsg, e) || r->session != s_session) return;
    const int n = min<int>(r->n, (len - (int)offsetof(ReportMsg, e)) / (int)sizeof(ReportEntry));
    const int si = idx(r->from);
    if (si < 0) return;
    xSemaphoreTake(s_lock, portMAX_DELAY);
    s_seenAt[si] = now;
    for (int j = 0; j < EXAM_MAX_SEEKERS; j++) s_links[si][j] = r->peers[j];
    if (r->tag > -127) { s_tagBy[si] = r->tag; s_tagByAt[si] = now; }
    for (int k = 0; k < n; k++) fuse(r->from, r->e[k].key, r->e[k].rssi, r->e[k].hits, now);
    xSemaphoreGive(s_lock);
  }
}

static void espnowBegin() {
  if (esp_now_init() != ESP_OK) { Serial.println("ESP-NOW init failed"); return; }
  esp_now_register_recv_cb(onRecv);
  esp_now_peer_info_t p{};
  memcpy(p.peer_addr, BCAST, 6);
  p.channel = 0;              // current channel (EXAM_CHANNEL during a session)
  p.encrypt = false;          // payloads are anonymous hashes + RSSI only
  p.ifidx = WIFI_IF_STA;
  s_espnow = esp_now_add_peer(&p) == ESP_OK;
}

// ---------------- alerts (lead) ----------------
static void makeId(uint32_t key, char out[5]) {
  static const char a[] = "abcdefghjkmnpqrstuvwxyz23456789";
  for (int i = 0; i < 4; i++) { out[i] = a[key % 31]; key /= 31; }
  out[4] = 0;
}

static void addAlert(const Fused& f, uint32_t now) {
  if (s_nAlerts < EXAM_MAX_ALERTS) s_nAlerts++;
  memmove(&s_alerts[1], &s_alerts[0], sizeof(ExamAlert) * (s_nAlerts - 1));
  ExamAlert& a = s_alerts[0];
  memset(&a, 0, sizeof(a));
  a.id = s_nextAlert++;
  makeId(f.key, a.dev);
  a.rssi = -127;
  for (int i = 0; i < EXAM_MAX_SEEKERS; i++) {
    a.by[i] = (f.at[i] && now - f.at[i] < EXAM_STALE_MS) ? f.by[i] : -127;
    if (a.by[i] > a.rssi) { a.rssi = a.by[i]; a.nearest = i + 1; }
  }
  a.hits = f.hits; a.tS = (now - s_startMs) / 1000; a.key = f.key;
  s_version++;
  char det[80];
  snprintf(det, sizeof(det), "%u;presence;%s;%d;%d;%d;%d", a.id, a.dev, a.by[0], a.by[1], a.by[2], a.by[3]);
  loggerEvent("alert", det);
  Serial.printf("EXAM alert id=%u dev=%s by=[%d,%d,%d,%d] nearest=S%u\n", a.id, a.dev, a.by[0], a.by[1], a.by[2], a.by[3], a.nearest);
}

static void sendBeacon() {
  BeaconMsg b{EN_MAGIC, EN_BEACON, (uint8_t)RS_SEEKER_ID, (uint8_t)s_state, s_session, {}};
  memcpy(b.salt, s_salt, 8);
  if (s_espnow) esp_now_send(BCAST, (const uint8_t*)&b, sizeof(b));
}

static void sendReport(uint32_t now) {
  ReportMsg r{};
  r.magic = EN_MAGIC; r.type = EN_REPORT; r.from = RS_SEEKER_ID; r.session = s_session;
  for (int j = 0; j < EXAM_MAX_SEEKERS; j++) r.peers[j] = (s_peerAt[j] && now - s_peerAt[j] < EXAM_STALE_MS) ? s_peer[j] : -127;
  r.tag = (s_tagAt && now - s_tagAt < 3000) ? (int8_t)lroundf(s_tagEma) : -127;
  // strongest recent devices first
  int n = 0;
  for (auto& l : s_local) {
    if (!l.key || now - l.last > EXAM_STALE_MS || !l.hits) continue;
    ReportEntry e{l.key, (int8_t)lroundf(l.ema), (uint8_t)min<int>(l.hits, 255)};
    if (n < REPORT_MAX) r.e[n++] = e;
    else { int w = 0; for (int k = 1; k < n; k++) if (r.e[k].rssi < r.e[w].rssi) w = k; if (e.rssi > r.e[w].rssi) r.e[w] = e; }
    l.hits = 0;                                        // hits are counted per report period
  }
  r.n = n;
  if (s_espnow) esp_now_send(BCAST, (const uint8_t*)&r, offsetof(ReportMsg, e) + n * sizeof(ReportEntry));
}

static void makeId(uint32_t key, char out[5]);
static void bridgeTick(uint32_t now) {           // called once per second by the exam task, lock held
  if (!s_bridge || !isLead()) return;
  for (int i = 0; i < EXAM_MAX_SEEKERS; i++) {
    const bool alive = !s_failed[i] && (i == 0 || (s_seenAt[i] && now - s_seenAt[i] < EXAM_STALE_MS));
    if (!alive) { s_upSince[i] = 0; continue; }
    if (!s_upSince[i]) s_upSince[i] = i == 0 ? 1 : now;
    const unsigned long up = i == 0 ? now / 1000 : (now - s_upSince[i]) / 1000;
    Serial.printf("N,%d,%ld,%ld,%lu,%d\n", i + 1, lroundf(s_pos[i][0] * 10), lroundf(s_pos[i][1] * 10), up, 100);   // exam seekers run on USB
  }
  int lines = 0;
  for (auto& f : s_fused) {
    if (!f.key) continue;
    uint8_t frames = 0; bool fresh = false; char v[EXAM_MAX_SEEKERS][6];
    for (int i = 0; i < EXAM_MAX_SEEKERS; i++) {
      if (f.sec[i]) { fresh = true; frames = max(frames, f.sec[i]); }   // max, not sum: every seeker hears the same frames
      if (!s_failed[i] && f.at[i] && now - f.at[i] < EXAM_STALE_MS) snprintf(v[i], sizeof(v[i]), "%d", f.by[i]); else strcpy(v[i], "-");
      f.sec[i] = 0;
    }
    if (!fresh || lines >= 40) continue;                                // only devices heard this second (like the simulator)
    char id[5]; makeId(f.key, id);
    Serial.printf("X,%s,%s/%s/%s/%s,%u\n", id, v[0], v[1], v[2], v[3], frames);
    lines++;
  }
}

static void examTask(void*) {
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(EXAM_REPORT_MS));
    const uint32_t now = millis();
    xSemaphoreTake(s_lock, portMAX_DELAY);
    if (isLead()) {
      if (s_state != EXAM_IDLE) {
        sendBeacon();
        // the lead's own measurements enter the fused table like any seeker's report
        for (auto& l : s_local) if (l.key && l.hits && now - l.last < EXAM_STALE_MS) { fuse(1, l.key, (int8_t)lroundf(l.ema), (uint8_t)min<int>(l.hits, 255), now); l.hits = 0; }
        s_seenAt[0] = now;
        for (int j = 0; j < EXAM_MAX_SEEKERS; j++) s_links[0][j] = (s_peerAt[j] && now - s_peerAt[j] < EXAM_STALE_MS) ? s_peer[j] : -127;
        if (s_tagAt && now - s_tagAt < 3000) { s_tagBy[0] = (int8_t)lroundf(s_tagEma); s_tagByAt[0] = now; }
        if (s_state == EXAM_BASELINE && (int32_t)(now - s_baselineEndMs) >= 0) {
          s_state = EXAM_ACTIVE; s_version++;
          loggerEvent("exam", "active");
          Serial.printf("EXAM baseline done: %u devices ignored\n", examIgnoredCount());
        } else if (s_state == EXAM_ACTIVE) {
          for (auto& f : s_fused) {
            if (!f.key || f.baseline || f.alerted || f.hits < EXAM_ALERT_MIN_HITS) continue;
            int8_t best = -127;
            for (int i = 0; i < EXAM_MAX_SEEKERS; i++) if (f.at[i] && now - f.at[i] < EXAM_STALE_MS && f.by[i] > best) best = f.by[i];
            if (best < EXAM_ALERT_MIN_RSSI) continue;
            f.alerted = true;
            addAlert(f, now);
          }
        }
      }
      bridgeTick(now);
      if (s_state == EXAM_ACTIVE && s_espnow) {          // patrol list: every open alert (or the focused one)
        PatrolMsg p{}; p.magic = EN_MAGIC; p.type = EN_VERIFY; p.from = RS_SEEKER_ID; p.session = s_session; p.focus = s_focus;
        for (int i = 0; i < s_nAlerts && p.n < PATROL_MAX; i++)
          if (!s_alerts[i].outcome && (!s_focus || s_alerts[i].id == s_focus)) p.it[p.n++] = {s_alerts[i].key, s_alerts[i].id};
        if (p.n) esp_now_send(BCAST, (const uint8_t*)&p, offsetof(PatrolMsg, it) + p.n * sizeof(PatrolItem));
      }
    } else if (s_state != EXAM_IDLE) {
      if (now - s_lastBeacon > 10000) { s_state = EXAM_IDLE; s_nPatrol = 0; snifferSetFixedChannel(0); Serial.println("EXAM lead lost, leaving session"); }
      else sendReport(now);
      if (s_nPatrol && now - s_patrolAt > 4000) s_nPatrol = 0;           // lead stopped asking (no open alerts)
    }
    xSemaphoreGive(s_lock);
  }
}

// Handheld: report my RSSI of every patrolled alert 4x per second (light task; the main exam task runs at 1 Hz).
static void probeTask(void*) {
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(250));
    if (!s_nPatrol || !s_espnow) continue;
    HeardMsg h{}; h.magic = EN_MAGIC; h.type = EN_VRSSI; h.from = RS_SEEKER_ID; h.session = s_session;
    PatrolItem items[PATROL_MAX]; uint8_t n;
    xSemaphoreTake(s_lock, portMAX_DELAY); n = s_nPatrol; memcpy(items, s_patrol, sizeof(items)); xSemaphoreGive(s_lock);
    for (int i = 0; i < n; i++) h.it[h.n++] = {items[i].alertId, examLocalRssi(items[i].key)};
    esp_now_send(BCAST, (const uint8_t*)&h, offsetof(HeardMsg, it) + h.n * sizeof(HeardItem));
  }
}

// ---------------- public API ----------------
static void bridgeAck(const char* cmd, bool ok, const char* info) { Serial.printf("A,%s,%s,%s\n", cmd, ok ? "OK" : "ERR", info); }

void examBridgeSet(bool on) {
  s_bridge = on && isLead();
  Preferences p; p.begin("rubbleseek", false); p.putBool("bridge", s_bridge); p.end();
  if (on && !isLead()) { Serial.println("bridge: only the lead seeker (id 1) talks to the gateway"); return; }
  Serial.printf("bridge %s\n", s_bridge ? "on: printing N/X lines for the gateway's --exam-port" : "off");
  if (s_bridge && s_state == EXAM_IDLE) examStart("hmi");          // seekers stream only inside a session
}

bool examBridgeCommand(const char* line) {
  int id = 0, x = 0, y = 0; char info[48];
  if (!strcmp(line, "bridge on") || !strcmp(line, "bridge off")) { examBridgeSet(line[8] == 'n'); return true; }
  if (!strncmp(line, "MOVE ", 5)) {
    if (sscanf(line + 5, "%d %d %d", &id, &x, &y) != 3 || id < 1 || id > EXAM_MAX_SEEKERS || x < 0 || y < 0 || x > 300 || y > 300) { bridgeAck("MOVE", false, "bad arguments"); return true; }
    xSemaphoreTake(s_lock, portMAX_DELAY); s_pos[id - 1][0] = x / 10.0f; s_pos[id - 1][1] = y / 10.0f; xSemaphoreGive(s_lock);
    snprintf(info, sizeof(info), "S%d %.1f %.1f", id, x / 10.0f, y / 10.0f); bridgeAck("MOVE", true, info); return true;
  }
  if (!strncmp(line, "FAIL ", 5) || !strncmp(line, "REVIVE ", 7)) {
    const bool fail = line[0] == 'F'; id = atoi(line + (fail ? 5 : 7));
    if (id < 1 || id > EXAM_MAX_SEEKERS) { bridgeAck(fail ? "FAIL" : "REVIVE", false, "id 1-4"); return true; }
    s_failed[id - 1] = fail; snprintf(info, sizeof(info), "S%d", id); bridgeAck(fail ? "FAIL" : "REVIVE", true, info); return true;
  }
  if (!strncmp(line, "REMOVE ", 7)) {            // the proctor dismissed a device: forget it (it re-appears if heard again)
    bool hit = false; char k[5];
    xSemaphoreTake(s_lock, portMAX_DELAY);
    for (auto& f : s_fused) if (f.key) { makeId(f.key, k); if (!strncmp(k, line + 7, 4)) { f.baseline = true; f.alerted = true; hit = true; } }
    xSemaphoreGive(s_lock);
    bridgeAck("REMOVE", hit, line + 7); return true;
  }
  if (!strncmp(line, "AUTO ", 5)) { bridgeAck("AUTO", true, line + 5); return true; }             // re-layout is decided in Node-RED
  if (!strncmp(line, "PHONE ", 6)) { bridgeAck("PHONE", false, "simulation only: hide a real phone"); return true; }
  if (!strcmp(line, "RESET")) {
    const float def[EXAM_MAX_SEEKERS][2] = {{0.3f, 0.3f}, {9.7f, 0.3f}, {0.3f, 7.7f}, {9.7f, 7.7f}};
    xSemaphoreTake(s_lock, portMAX_DELAY); memcpy(s_pos, def, sizeof(s_pos)); memset(s_failed, 0, sizeof(s_failed)); xSemaphoreGive(s_lock);
    if (isLead()) examStart(s_room[0] ? s_room : "hmi");             // fresh session: new salt, empty tables
    bridgeAck("RESET", true, "corners"); return true;
  }
  return false;
}

void examBegin() {
  memset(s_peer, -127, sizeof(s_peer));
  memset(s_tagBy, -127, sizeof(s_tagBy));
  espnowBegin();
  xTaskCreatePinnedToCore(examTask, "exam", 4096, nullptr, 1, nullptr, 1);
  if (RS_SEEKER_ID >= 5) xTaskCreatePinnedToCore(probeTask, "probe", 2048, nullptr, 1, nullptr, 1);
  Preferences p; p.begin("rubbleseek", true); const bool br = p.getBool("bridge", false); p.end();
  if (br && isLead()) examBridgeSet(true);                          // bridge survives a reboot (USB re-plug)
}

bool examVerifyStart(uint16_t alertId) {           // focus the patrol on one alert (0 = patrol all open alerts)
  if (!isLead()) return false;
  bool ok = alertId == 0;
  xSemaphoreTake(s_lock, portMAX_DELAY);
  for (int i = 0; i < s_nAlerts; i++) if (s_alerts[i].id == alertId) ok = true;
  if (ok) s_focus = alertId;
  xSemaphoreGive(s_lock);
  if (ok && alertId) { char d[16]; snprintf(d, sizeof(d), "%u", alertId); loggerEvent("verify_focus", d); }
  return ok;
}
void examVerifyStop() { s_focus = 0; }

// The alert whose area the handheld is in right now (strongest reading above VERIFY_AREA_RSSI), else the strongest heard.
VerifyState examVerifyState() {
  VerifyState v{};
  const uint32_t now = millis();
  xSemaphoreTake(s_lock, portMAX_DELAY);
  v.active = s_state == EXAM_ACTIVE; v.from = s_heardFrom;
  const Heard* best = nullptr;
  for (auto& e : s_heard) {
    if (!e.alertId || now - e.at > 2500) continue;
    bool open = false;
    for (int i = 0; i < s_nAlerts; i++) if (s_alerts[i].id == e.alertId && !s_alerts[i].outcome) open = true;
    if (!open || (s_focus && e.alertId != s_focus)) continue;
    if (!best || e.ema > best->ema) best = &e;
  }
  if (best) {
    v.alertId = best->alertId; v.fresh = true; v.rssi = (int8_t)lroundf(best->ema);
    float a = 0, b = 0; int na = 0, nb = 0;
    for (int i = 0; i < best->n; i++) { uint32_t age = now - best->histT[i]; if (age <= 3000) { a += best->hist[i]; na++; } else if (age <= 6000) { b += best->hist[i]; nb++; } }
    v.trend = (na >= 3 && nb >= 3) ? ((a / na - b / nb) > 2 ? 1 : ((a / na - b / nb) < -2 ? -1 : 0)) : 0;
  } else v.rssi = -127;
  xSemaphoreGive(s_lock);
  int lvl = (v.rssi - RSSI_MAP_MIN) * 100 / (RSSI_MAP_MAX - RSSI_MAP_MIN);
  v.level = v.fresh ? (uint8_t)constrain(lvl, 0, 100) : 0;
  return v;
}

// [[alertId,rssi],...] of every patrolled alert the handheld heard in the last 2.5 s (for the phone's patrol list).
size_t examPatrolJson(char* out, size_t max) {
  const uint32_t now = millis();
  size_t n = snprintf(out, max, "[");
  xSemaphoreTake(s_lock, portMAX_DELAY);
  bool first = true;
  for (auto& e : s_heard) if (e.alertId && now - e.at < 2500 && n + 16 < max) { n += snprintf(out + n, max - n, "%s[%u,%d]", first ? "" : ",", e.alertId, (int)lroundf(e.ema)); first = false; }
  xSemaphoreGive(s_lock);
  n += snprintf(out + n, max - n, "]");
  return n;
}

// Handheld: the patrolled key heard strongest right now (guidance follows it once it is in the area).
uint32_t examProbeKey() {
  uint32_t key = 0; int8_t best = -127;
  PatrolItem items[PATROL_MAX]; uint8_t n;
  xSemaphoreTake(s_lock, portMAX_DELAY); n = s_nPatrol; memcpy(items, s_patrol, sizeof(items)); xSemaphoreGive(s_lock);
  for (int i = 0; i < n; i++) { int8_t r = examLocalRssi(items[i].key); if (r > best) { best = r; key = items[i].key; } }
  return n ? (key ? key : items[0].key) : 0;
}

int8_t examLocalRssi(uint32_t key) {
  const uint32_t now = millis();
  int8_t r = -127;
  xSemaphoreTake(s_lock, portMAX_DELAY);
  for (auto& l : s_local) if (l.key == key && now - l.last < 3000) r = (int8_t)lroundf(l.ema);
  xSemaphoreGive(s_lock);
  return r;
}

void examObserve(const Observation& o) {
  const uint32_t now = o.tMs;
  // Calibration beacon: the handheld seeker (id >= 5) carried from table to table during "learn the room"
  // (or a dedicated tag, id 9). Its beacon never becomes an alert.
  if (o.peerId == TAG_ID || o.peerId >= 5) {          // smoothed over ~1 s
    s_tagEma = (s_tagAt && now - s_tagAt < 3000) ? s_tagEma + 0.25f * (o.rssi - s_tagEma) : o.rssi;
    s_tagAt = now;
    return;
  }
  if (o.peerId) {                                       // another seeker's beacon: self-calibration link
    int i = idx(o.peerId);
    if (i >= 0 && o.peerId != RS_SEEKER_ID) { s_peer[i] = o.rssi; s_peerAt[i] = now; }
    return;
  }
  if (s_state == EXAM_IDLE) return;
  const uint32_t key = sessionKey(o);
  xSemaphoreTake(s_lock, portMAX_DELAY);
  Local* l = nullptr; Local* freeL = nullptr; Local* oldest = &s_local[0];
  for (auto& x : s_local) {
    if (x.key == key) { l = &x; break; }
    if (!freeL && (!x.key || now - x.last > 30000)) freeL = &x;
    if (x.last < oldest->last) oldest = &x;
  }
  if (!l) { l = freeL ? freeL : oldest; *l = {key, (float)o.rssi, 0, now}; }
  l->ema += 0.3f * (o.rssi - l->ema);                   // light smoothing, the app smooths again
  l->hits++; l->last = now;
  xSemaphoreGive(s_lock);
}

void examStart(const char* room) {
  if (!isLead()) { Serial.println("only S1 (lead) starts a session; this seeker joins automatically"); return; }
  xSemaphoreTake(s_lock, portMAX_DELAY);
  strncpy(s_room, room && *room ? room : "room", sizeof(s_room) - 1);
  for (int i = 0; i < 8; i += 4) { uint32_t r = esp_random(); memcpy(s_salt + i, &r, 4); }
  s_session = (uint16_t)(esp_random() & 0xFFFF);
  s_startMs = millis();
  s_baselineEndMs = s_startMs + EXAM_BASELINE_S * 1000UL;
  memset(s_fused, 0, sizeof(s_fused)); memset(s_local, 0, sizeof(s_local));
  memset(s_links, -127, sizeof(s_links)); memset(s_seenAt, 0, sizeof(s_seenAt));
  memset(s_heard, 0, sizeof(s_heard)); s_focus = 0;
  s_nAlerts = 0;
  s_state = EXAM_BASELINE;
  s_version++;
  xSemaphoreGive(s_lock);
  snifferSetFixedChannel(EXAM_CHANNEL);
  loggerEvent("exam", "baseline");
  Serial.printf("EXAM session %u started room=%s baseline=%us channel=%u\n", s_session, s_room, (unsigned)EXAM_BASELINE_S, EXAM_CHANNEL);
}

void examStop() {
  xSemaphoreTake(s_lock, portMAX_DELAY);
  const bool was = s_state != EXAM_IDLE;
  char det[48];
  snprintf(det, sizeof(det), "stop;alerts=%u;ignored=%u", s_nAlerts, examIgnoredCount());
  s_state = EXAM_IDLE;
  s_version++;
  s_focus = 0; memset(s_heard, 0, sizeof(s_heard));
  if (isLead()) sendBeacon();                          // tell side seekers the session is over
  xSemaphoreGive(s_lock);
  snifferSetFixedChannel(0);
  if (was) loggerEvent("exam", det);
}

bool examAction(const char* s) {
  int id = atoi(s);
  const char* c = strchr(s, ':');
  if (!c) return false;
  uint8_t outcome = strcmp(c + 1, "found") == 0 ? 2 : (strcmp(c + 1, "none") == 0 ? 1 : 0);
  if (!outcome) return false;
  bool ok = false;
  xSemaphoreTake(s_lock, portMAX_DELAY);
  for (int i = 0; i < s_nAlerts; i++) if (s_alerts[i].id == id) { s_alerts[i].outcome = outcome; ok = true; }
  if (ok) s_version++;
  xSemaphoreGive(s_lock);
  if (ok) { char det[24]; snprintf(det, sizeof(det), "%d;%s", id, c + 1); loggerEvent("alert_outcome", det); }
  return ok;
}

size_t examAlerts(ExamAlert* out, size_t max) {
  xSemaphoreTake(s_lock, portMAX_DELAY);
  size_t n = min((size_t)s_nAlerts, max);
  memcpy(out, s_alerts, n * sizeof(ExamAlert));
  xSemaphoreGive(s_lock);
  return n;
}

size_t examAlertJson(const ExamAlert& a, char* out, size_t max) {
  return snprintf(out, max, "{\"id\":%u,\"kind\":\"presence\",\"dev\":\"%s\",\"by\":[%d,%d,%d,%d],\"rssi\":%d,\"zone\":\"S%u\",\"hits\":%u,\"t\":%lu,\"outcome\":%u}",
                  a.id, a.dev, a.by[0], a.by[1], a.by[2], a.by[3], a.rssi, a.nearest, a.hits, (unsigned long)a.tS, a.outcome);
}

size_t examSessionJson(char* out, size_t max) {
  static const char* names[] = {"idle", "baseline", "active"};
  const uint32_t now = millis();
  xSemaphoreTake(s_lock, portMAX_DELAY);
  size_t open = 0;
  for (int i = 0; i < s_nAlerts; i++) if (!s_alerts[i].outcome) open++;
  size_t n = snprintf(out, max, "{\"state\":\"%s\",\"room\":\"%s\",\"left\":%lu,\"elapsed\":%lu,\"ignored\":%u,\"alerts\":%u,\"open\":%u,\"seeker\":\"S%u\",\"online\":[",
                      names[s_state], s_room, (unsigned long)examBaselineLeftS(), (unsigned long)examElapsedS(), examIgnoredCount(),
                      s_nAlerts, (unsigned)open, (unsigned)RS_SEEKER_ID);
  bool first = true;
  for (int i = 0; i < EXAM_MAX_SEEKERS && n < max; i++)
    if (s_seenAt[i] && now - s_seenAt[i] < EXAM_STALE_MS) { n += snprintf(out + n, max - n, "%s%d", first ? "" : ",", i + 1); first = false; }
  n += snprintf(out + n, max > n ? max - n : 0, "],\"links\":[");
  first = true;
  for (int i = 0; i < EXAM_MAX_SEEKERS && n < max; i++)
    for (int j = 0; j < EXAM_MAX_SEEKERS && n < max; j++)
      if (i != j && s_links[i][j] > -127) { n += snprintf(out + n, max - n, "%s[%d,%d,%d]", first ? "" : ",", i + 1, j + 1, s_links[i][j]); first = false; }
  n += snprintf(out + n, max > n ? max - n : 0, "],\"tag\":[");
  for (int i = 0; i < EXAM_MAX_SEEKERS && n < max; i++)
    n += snprintf(out + n, max - n, "%s%d", i ? "," : "", (s_tagByAt[i] && now - s_tagByAt[i] < 3000) ? s_tagBy[i] : -127);
  n += snprintf(out + n, max > n ? max - n : 0, "]}");
  xSemaphoreGive(s_lock);
  return n < max ? n : max - 1;
}

bool        examIsLead()  { return isLead(); }
ExamState   examState()   { return s_state; }
const char* examRoom()    { return s_room; }
uint32_t    examElapsedS(){ return s_state == EXAM_IDLE ? 0 : (millis() - s_startMs) / 1000; }
uint32_t    examBaselineLeftS() {
  if (s_state != EXAM_BASELINE || !isLead()) return 0;
  int32_t left = (int32_t)(s_baselineEndMs - millis());
  return left > 0 ? left / 1000 : 0;
}
uint16_t examIgnoredCount() { uint16_t n = 0; for (auto& f : s_fused) if (f.key && f.baseline) n++; return n; }
uint8_t  examSeekersOnline() { const uint32_t now = millis(); uint8_t n = 0; for (auto t : s_seenAt) if (t && now - t < EXAM_STALE_MS) n++; return n; }
uint32_t examVersion()      { return s_version; }
