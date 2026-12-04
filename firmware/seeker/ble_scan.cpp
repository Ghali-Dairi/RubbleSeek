#include "ble_scan.h"
#include <NimBLEDevice.h>
#include "config.h"
#include "obs.h"

static volatile uint32_t s_advCount    = 0;
static volatile uint32_t s_findMyCount = 0;
static volatile bool     s_paused      = false;

class AdvCallbacks : public NimBLEAdvertisedDeviceCallbacks {
  void onResult(NimBLEAdvertisedDevice* d) override {
    if (s_paused) return;
    Observation o{};
    o.kind     = OBS_BLE;
    o.rssi     = (int8_t)d->getRSSI();
    o.channel  = 0;
    NimBLEAddress a = d->getAddress();
    memcpy(o.mac, a.getNative(), 6);
    o.addrType  = a.getType();
    o.companyId = 0xFFFF;
    o.subType   = 0xFF;
    if (d->haveManufacturerData()) {
      std::string m = d->getManufacturerData();
      if (m.size() >= 2) o.companyId = (uint8_t)m[0] | ((uint16_t)(uint8_t)m[1] << 8);
      if (m.size() >= 3) o.subType = (uint8_t)m[2];
      if (o.companyId == 0xFFFF && m.size() >= 5 && m[2] == 'R' && m[3] == 'S') o.peerId = (uint8_t)m[4];
    }
    // Apple (0x004C) type 0x12 = offline finding. Sent for hours even after an iPhone 11+ is switched off.
    if (o.companyId == 0x004C && o.subType == 0x12) s_findMyCount++;
    o.txPower = d->haveTXPower() ? d->getTXPower() : 127;
    o.len     = (uint8_t)d->getPayloadLength();
    o.tMs     = millis();
    if (xQueueSend(g_obsQueue, &o, 0) != pdTRUE) g_obsDropped++;
    s_advCount++;
  }
};

static AdvCallbacks s_cb;

void bleScanBegin() {
  NimBLEScan* scan = NimBLEDevice::getScan();
  // wantDuplicates = true: we need every advert, not one per device, to measure how often phones transmit (RQ2).
  scan->setAdvertisedDeviceCallbacks(&s_cb, true);
  scan->setActiveScan(false);              // passive: never send scan requests to phones
  scan->setMaxResults(0);                  // callbacks only, keep nothing in RAM
  bleScanSetWindow(RADIO_MODE_DEFAULT == RADIO_SHARED ? BLE_SCAN_WINDOW_SHARED_MS : BLE_SCAN_WINDOW_ONLY_MS);
}

void bleScanSetWindow(uint16_t windowMs) {
  NimBLEScan* scan = NimBLEDevice::getScan();
  if (scan->isScanning()) scan->stop();
  if (windowMs == 0) return;
  scan->setInterval(BLE_SCAN_INTERVAL_MS);
  scan->setWindow(windowMs);               // window < interval leaves air time for Wi-Fi (coexistence)
  scan->start(0, nullptr, false);          // 0 = scan forever
}

void     bleScanSetPaused(bool paused) { s_paused = paused; }
uint32_t bleAdvCount()                 { return s_advCount; }
uint32_t bleFindMyCount()              { return s_findMyCount; }
