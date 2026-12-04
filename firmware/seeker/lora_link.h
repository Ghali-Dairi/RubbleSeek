// LoRa link to the command post (milestone 7): find packets with ACK, retries, 1 % duty-cycle budget.
#pragma once
#include <Arduino.h>

struct FindRecord {
  uint16_t spotId;
  uint32_t utc;
  double   lat, lon;
  int8_t   rssi;
  uint8_t  phones;
  uint8_t  status;      // SPOT_* from protocol.h
  uint8_t  retries;
  bool     acked;
  bool     failed;      // gave up after LORA_MAX_RETRIES (kept, can be resent)
  uint16_t rttMs;       // ACK round-trip (RQ5 latency = rtt / 2)
};

bool     loraLinkBegin();                       // init radio + settings; true if the chip answers
bool     loraLinkOk();
uint16_t loraMarkFind(int8_t rssi, uint8_t phones);          // returns the new spot id
bool     loraSetStatus(uint16_t spotId, uint8_t status);      // sends a STATUS_UPDATE packet
size_t   loraFinds(FindRecord* out, size_t max);              // newest first
uint32_t loraFindsVersion();                    // bumps on every change (for GATT notifications)
uint32_t loraTxCount();
uint32_t loraAckCount();
float    loraDutyUsedPct();                     // share of the hourly airtime budget used
