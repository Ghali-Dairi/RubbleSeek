// Device tracker (milestone 3 + 5): groups randomised addresses into phones, smooths RSSI.
// Fed by the logger task; read by guidance, GATT, exam mode and the display.
#pragma once
#include <Arduino.h>
#include "obs.h"

struct DeviceView {
  char     id[4];        // "A", "B", ... "AA" (stable while the device is remembered)
  uint8_t  src;          // bit0 Wi-Fi, bit1 BLE
  uint8_t  nAddrs;       // how many addresses were merged into this device (RQ3)
  int8_t   rssi;         // Kalman-smoothed RSSI
  int8_t   rawRssi;      // last raw RSSI
  uint16_t ageS;         // seconds since last heard
  uint32_t hits;         // observations
  uint32_t key;          // internal grouping key (salted, RAM only)
  bool     findMy;       // Apple offline-finding beacon (works on powered-off iPhone 11+)
};

void     trackerBegin();
void     trackerUpdate(const Observation& o, uint32_t macKey);
size_t   trackerSnapshot(DeviceView* out, size_t max);   // sorted strongest first, expired removed
bool     trackerGet(const char* id, DeviceView& out);
void     trackerPin(const char* id);                     // keep this device in the table while tracked (nullptr = none)
uint16_t trackerCount();                                  // fingerprinted devices alive
uint16_t trackerNaiveCount();                             // distinct addresses alive (the naive baseline, RQ3)
void     trackerPrint();                                  // serial table, evidence for the report
