// Passive BLE advertisement scanner. NimBLEDevice::init() must already have run (gatt.cpp).
#pragma once
#include <Arduino.h>

void     bleScanBegin();
void     bleScanSetWindow(uint16_t windowMs);   // 0 = stop scanning (WIFI_ONLY radio mode)
void     bleScanSetPaused(bool paused);
uint32_t bleAdvCount();
uint32_t bleFindMyCount();                      // Apple offline-finding frames (also sent by powered-off iPhones)
