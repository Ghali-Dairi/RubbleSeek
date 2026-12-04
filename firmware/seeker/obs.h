// One radio observation, passed from the Wi-Fi / BLE callbacks to the logger task.
// Kept small and fixed-size so the callbacks only copy bytes into a queue (no heap, no String).
#pragma once
#include <Arduino.h>
#include <atomic>

enum ObsKind : uint8_t { OBS_WIFI = 1, OBS_BLE = 2 };

struct Observation {
  uint8_t  kind;       // ObsKind
  int8_t   rssi;       // dBm
  uint8_t  channel;    // Wi-Fi channel, 0 for BLE
  uint8_t  addrType;   // Wi-Fi: locally administered bit (1 = randomised). BLE: address type
  uint8_t  mac[6];     // raw address, hashed by the logger before anything is stored
  uint16_t seq;        // Wi-Fi sequence number (helps link randomised MACs, RQ3)
  uint16_t companyId;  // BLE manufacturer company ID, 0xFFFF if none
  int8_t   txPower;    // BLE TX power, 127 if not advertised
  uint8_t  len;        // BLE payload length
  uint8_t  subType;    // BLE: first byte after the company ID (Apple 0x12 = Find My offline finding), 0xFF if none
  uint8_t  peerId;     // BLE: another RubbleSeek seeker's id (its beacon), 0 otherwise
  uint32_t ieHash;     // Wi-Fi: FNV-1a of IE order + capability IEs (never the SSID); RAM only, salted before logging
  uint32_t tMs;        // millis() at capture
};

extern QueueHandle_t          g_obsQueue;
extern std::atomic<uint32_t>  g_obsDropped;   // queue/buffer full: counted from both cores, so atomic
