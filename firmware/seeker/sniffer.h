// Passive Wi-Fi probe-request sniffer with channel hopping (RQ1–RQ3).
#pragma once
#include <Arduino.h>

void     snifferBegin();
void     snifferSetEnabled(bool on);          // radio-mode switch (BLE_ONLY turns it off)
bool     snifferEnabled();
void     snifferSetFixedChannel(uint8_t ch);  // 0 = hop 1/6/11; else stay on one channel (RQ2 duty correction)
void     snifferSetPaused(bool paused);
uint32_t snifferProbeCount();
uint8_t  snifferChannel();
