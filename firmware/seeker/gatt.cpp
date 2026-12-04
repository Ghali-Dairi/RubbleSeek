#include "gatt.h"
#include <NimBLEDevice.h>
#include "config.h"
#include "tracker.h"
#include "guidance.h"
#include "lora_link.h"
#include "exam.h"
#include "imu.h"

static NimBLEServer*         s_server = nullptr;
static NimBLECharacteristic *c_status, *c_devices, *c_track, *c_cmd, *c_finds, *c_guide,
                            *c_mode, *c_session, *c_alerts, *c_alertAct;
static GattTextHandler s_onCmd = nullptr, s_onMode = nullptr, s_onSession = nullptr;
static GattStatusFn    s_status = nullptr;
static volatile bool   s_connected = false, s_authed = false;
static volatile uint16_t s_mtu = 23;
static uint32_t        s_passkey = 0;

// Notifications must fit in one ATT packet (MTU - 3). Chrome usually negotiates 247-517.
static size_t payloadMax() { return s_mtu > 3 ? s_mtu - 3 : 20; }

#if GATT_REQUIRE_AUTH
static const uint32_t P_READ  = NIMBLE_PROPERTY::READ  | NIMBLE_PROPERTY::READ_ENC  | NIMBLE_PROPERTY::READ_AUTHEN;
static const uint32_t P_WRITE = NIMBLE_PROPERTY::WRITE | NIMBLE_PROPERTY::WRITE_ENC | NIMBLE_PROPERTY::WRITE_AUTHEN;
#else
static const uint32_t P_READ  = NIMBLE_PROPERTY::READ;
static const uint32_t P_WRITE = NIMBLE_PROPERTY::WRITE;
#endif
static const uint32_t P_NOTIFY = NIMBLE_PROPERTY::NOTIFY;

class ServerCb : public NimBLEServerCallbacks {
  void onConnect(NimBLEServer* s, ble_gap_conn_desc* d) override {
    s_connected = true; s_authed = d->sec_state.encrypted && d->sec_state.authenticated;
    s->updateConnParams(d->conn_handle, 24, 40, 0, 400);   // 30-50 ms interval: snappy UI, modest power
    Serial.println("GATT phone connected");
  }
  void onDisconnect(NimBLEServer*) override {
    s_connected = false; s_authed = false; s_mtu = 23;
    Serial.println("GATT phone disconnected");
  }
  void onMTUChange(uint16_t mtu, ble_gap_conn_desc*) override { s_mtu = mtu; }
  void onAuthenticationComplete(ble_gap_conn_desc* d) override {
    s_authed = d->sec_state.encrypted && d->sec_state.authenticated;
    Serial.printf("GATT pairing %s\n", s_authed ? "OK (bonded)" : "FAILED");
    if (!d->sec_state.encrypted) NimBLEDevice::getServer()->disconnect(d->conn_handle);
  }
};

class WriteCb : public NimBLECharacteristicCallbacks {
  void onWrite(NimBLECharacteristic* c) override {
    std::string v = c->getValue();
    if (v.size() > 96) v.resize(96);
    const char* s = v.c_str();
    if (c == c_track)        guidanceSetTarget(s);
    else if (c == c_cmd)     { if (s_onCmd) s_onCmd(s); }
    else if (c == c_mode)    { if (s_onMode) s_onMode(s); }
    else if (c == c_session) { if (s_onSession) s_onSession(s); }
    else if (c == c_alertAct) examAction(s);
  }
};

static ServerCb s_serverCb;
static WriteCb  s_writeCb;

// ---------- JSON builders (snprintf, no heap) ----------
static size_t devicesJson(char* out, size_t max) {
  DeviceView d[TRACK_MAX_DEVICES];
  size_t n = trackerSnapshot(d, TRACK_MAX_DEVICES);
  size_t len = snprintf(out, max, "[");
  for (size_t i = 0; i < n && i < 8; i++) {
    char one[96];
    size_t l = snprintf(one, sizeof(one), "%s{\"id\":\"%s\",\"src\":\"%s%s\",\"n\":%u,\"rssi\":%d,\"age\":%u%s}",
                        i ? "," : "", d[i].id, (d[i].src & 1) ? "w" : "", (d[i].src & 2) ? "b" : "",
                        d[i].nAddrs, d[i].rssi, d[i].ageS, d[i].findMy ? ",\"fm\":1" : "");
    if (len + l + 2 > max) break;                          // keep the payload inside one notification
    memcpy(out + len, one, l); len += l;
  }
  out[len++] = ']'; out[len] = 0;
  return len;
}

static size_t guideJson(char* out, size_t max) {
  VerifyState v = examVerifyState();
  if (v.active && v.alertId) {
    char seen[120]; examPatrolJson(seen, sizeof(seen));
    return snprintf(out, max, "{\"id\":\"V%u\",\"verify\":%u,\"rssi\":%d,\"trend\":\"%s\",\"lvl\":%u,\"lost\":%d,\"area\":%d,\"from\":%u,\"seen\":%s}",
                    v.alertId, v.alertId, v.rssi, !v.fresh ? "lost" : (v.trend > 0 ? "hot" : (v.trend < 0 ? "cold" : "steady")),
                    v.level, v.fresh ? 0 : 1, (v.fresh && v.rssi >= VERIFY_AREA_RSSI) ? 1 : 0, v.from, seen);
  }
  GuideState g = guidanceState();
  if (!g.active) return snprintf(out, max, "{\"id\":\"\"}");
  return snprintf(out, max, "{\"id\":\"%s\",\"rssi\":%d,\"trend\":\"%s\",\"dmin\":%.1f,\"dmax\":%.1f,\"lvl\":%u,\"lost\":%d,\"mute\":%d,\"hdg\":%d,\"steps\":%lu}",
                  g.id, g.rssi, g.lost ? "lost" : (g.trend > 0 ? "hot" : (g.trend < 0 ? "cold" : "steady")),
                  g.dmin, g.dmax, g.level, g.lost ? 1 : 0, g.muted ? 1 : 0, imuOk() ? (int)lroundf(imuHeading()) : -1, (unsigned long)imuSteps());
}

static size_t findJson(const FindRecord& f, char* out, size_t max) {
  return snprintf(out, max, "{\"spot\":%u,\"lat\":%.6f,\"lon\":%.6f,\"rssi\":%d,\"phones\":%u,\"status\":%u,\"acked\":%d,\"failed\":%d,\"retries\":%u,\"rtt\":%u,\"utc\":%lu}",
                  f.spotId, f.lat, f.lon, f.rssi, f.phones, f.status, f.acked, f.failed, f.retries, f.rttMs,
                  (unsigned long)f.utc);
}

static size_t findsJson(char* out, size_t max) {           // read: whole list (long read is fine here)
  FindRecord f[16];
  size_t n = loraFinds(f, 16), len = snprintf(out, max, "[");
  for (size_t i = 0; i < n; i++) {
    char one[200];
    size_t l = findJson(f[i], one, sizeof(one));
    if (len + l + 3 > max) break;
    if (i) out[len++] = ',';
    memcpy(out + len, one, l); len += l;
  }
  out[len++] = ']'; out[len] = 0;
  return len;
}

static size_t sessionJson(char* out, size_t max) { return examSessionJson(out, max); }
static size_t alertJson(const ExamAlert& a, char* out, size_t max) { return examAlertJson(a, out, max); }

class ReadCb : public NimBLECharacteristicCallbacks {
  void onRead(NimBLECharacteristic* c) override {
    static char buf[1400];
    size_t n = 0;
    if (c == c_status && s_status) n = s_status(buf, sizeof(buf));
    else if (c == c_devices) n = devicesJson(buf, sizeof(buf));
    else if (c == c_guide)   n = guideJson(buf, sizeof(buf));
    else if (c == c_finds)   n = findsJson(buf, sizeof(buf));
    else if (c == c_session) n = sessionJson(buf, sizeof(buf));
    else if (c == c_alerts) {
      ExamAlert a[EXAM_MAX_ALERTS];
      size_t k = examAlerts(a, EXAM_MAX_ALERTS);
      n = snprintf(buf, sizeof(buf), "[");
      for (size_t i = 0; i < k; i++) {
        char one[160]; size_t l = alertJson(a[i], one, sizeof(one));
        if (n + l + 3 > sizeof(buf)) break;
        if (i) buf[n++] = ',';
        memcpy(buf + n, one, l); n += l;
      }
      buf[n++] = ']'; buf[n] = 0;
    } else return;
    c->setValue((uint8_t*)buf, n);
  }
};
static ReadCb s_readCb;

static void notifyText(NimBLECharacteristic* c, const char* s, size_t n) {
  if (!c->getSubscribedCount()) return;
  c->setValue((const uint8_t*)s, n);
  c->notify();
}

static void notifyTask(void*) {
  uint32_t tick = 0, lastFinds = 0, lastExam = 0;
  char buf[520];
  for (;;) {
    vTaskDelay(pdMS_TO_TICKS(250));
    tick++;
    if (!s_connected) continue;
    const size_t max = min(payloadMax(), sizeof(buf) - 1);
    // Guidance 4 Hz
    notifyText(c_guide, buf, guideJson(buf, max));
    // Devices 1 Hz
    if (tick % 4 == 0) notifyText(c_devices, buf, devicesJson(buf, max));
    // Status every 2 s
    if (tick % 8 == 0 && s_status) notifyText(c_status, buf, s_status(buf, max));
    // Finds: on change, newest record only
    if (loraFindsVersion() != lastFinds) {
      lastFinds = loraFindsVersion();
      FindRecord f[1];
      if (loraFinds(f, 1)) notifyText(c_finds, buf, findJson(f[0], buf, max));
    }
    // Exam: session every 2 s, alerts on change
    if (tick % 8 == 4) notifyText(c_session, buf, sessionJson(buf, max));
    if (examVersion() != lastExam) {
      lastExam = examVersion();
      ExamAlert a[1];
      if (examAlerts(a, 1)) notifyText(c_alerts, buf, alertJson(a[0], buf, max));
      notifyText(c_session, buf, sessionJson(buf, max));
    }
  }
}

static NimBLECharacteristic* mk(NimBLEService* s, const char* uuid, uint32_t props, bool readCb, bool writeCb) {
  NimBLECharacteristic* c = s->createCharacteristic(uuid, props, 512);
  if (readCb) c->setCallbacks(&s_readCb);
  if (writeCb) c->setCallbacks(&s_writeCb);
  return c;
}

void gattBegin(GattTextHandler onCommand, GattTextHandler onMode, GattTextHandler onSession, GattStatusFn statusJson) {
  s_onCmd = onCommand; s_onMode = onMode; s_onSession = onSession; s_status = statusJson;

  char name[24];
  snprintf(name, sizeof(name), "%s-S%u", GATT_DEVICE_NAME, (unsigned)RS_SEEKER_ID);
  NimBLEDevice::init(name);
  NimBLEDevice::setMTU(247);
  NimBLEDevice::setPower(ESP_PWR_LVL_P3);
  s_passkey = 100000 + esp_random() % 900000;                  // new passkey every boot
  NimBLEDevice::setSecurityAuth(true, true, true);              // bonding, MITM protection, LE Secure Connections
  NimBLEDevice::setSecurityIOCap(BLE_HS_IO_DISPLAY_ONLY);       // we show the code, the phone types it
  NimBLEDevice::setSecurityPasskey(s_passkey);

  s_server = NimBLEDevice::createServer();
  s_server->setCallbacks(&s_serverCb);
  s_server->advertiseOnDisconnect(true);
  NimBLEService* svc = s_server->createService(GATT_SVC_UUID);
  c_status   = mk(svc, GATT_STATUS_UUID,   P_READ | P_NOTIFY, true, false);
  c_devices  = mk(svc, GATT_DEVICES_UUID,  P_READ | P_NOTIFY, true, false);
  c_track    = mk(svc, GATT_TRACK_UUID,    P_WRITE,           false, true);
  c_cmd      = mk(svc, GATT_CMD_UUID,      P_WRITE,           false, true);
  c_finds    = mk(svc, GATT_FINDS_UUID,    P_READ | P_NOTIFY, true, false);
  c_guide    = mk(svc, GATT_GUIDE_UUID,    P_READ | P_NOTIFY, true, false);
  c_mode     = mk(svc, GATT_MODE_UUID,     P_READ | P_WRITE,  false, true);
  c_session  = mk(svc, GATT_SESSION_UUID,  P_READ | P_WRITE | P_NOTIFY, false, true);
  c_alerts   = mk(svc, GATT_ALERTS_UUID,   P_READ | P_NOTIFY, true, false);
  c_alertAct = mk(svc, GATT_ALERTACT_UUID, P_WRITE,           false, true);
  // Session is read via a callback too, but it also takes writes: one class handles both.
  class SessionCb : public NimBLECharacteristicCallbacks {
    void onRead(NimBLECharacteristic* c) override { static char b[256]; c->setValue((uint8_t*)b, sessionJson(b, sizeof(b))); }
    void onWrite(NimBLECharacteristic* c) override { std::string v = c->getValue(); if (s_onSession) s_onSession(v.c_str()); }
  };
  static SessionCb sessionCb;
  c_session->setCallbacks(&sessionCb);
  gattSetMode("rescue");
  svc->start();

  NimBLEAdvertising* adv = NimBLEDevice::getAdvertising();
  adv->addServiceUUID(GATT_SVC_UUID);
  // Manufacturer data 0xFFFF (test id) + "RS" + seeker id: other seekers hear it passively and measure
  // seeker-to-seeker RSSI at known distances -> the room's own path-loss model (exam self-calibration).
  const char mfg[] = {(char)0xFF, (char)0xFF, 'R', 'S', (char)RS_SEEKER_ID};
  adv->setManufacturerData(std::string(mfg, sizeof(mfg)));
  adv->setScanResponse(true);
  adv->setName(name);
  adv->start();
  xTaskCreatePinnedToCore(notifyTask, "gattNotify", 6144, nullptr, 1, nullptr, 1);
  Serial.printf("GATT advertising as %s, passkey %06lu (auth %s)\n", name, (unsigned long)s_passkey,
                GATT_REQUIRE_AUTH ? "required" : "OFF - debug");
}

void     gattSetMode(const char* mode) { if (c_mode) c_mode->setValue(std::string(mode)); }
bool     gattConnected() { return s_connected; }
bool     gattPairing()   { return s_connected && !s_authed && GATT_REQUIRE_AUTH; }
uint32_t gattPasskey()   { return s_passkey; }
