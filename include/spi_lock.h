// One lock for the shared VSPI bus (LoRa + microSD). Every SD or LoRa access must hold it,
// otherwise a LoRa transfer can land in the middle of an SD write and corrupt the card.
#pragma once
#include <Arduino.h>

inline SemaphoreHandle_t spiLock() {
  static SemaphoreHandle_t m = xSemaphoreCreateRecursiveMutex();   // created once, on first use
  return m;
}

struct SpiGuard {
  SpiGuard()  { xSemaphoreTakeRecursive(spiLock(), portMAX_DELAY); }
  ~SpiGuard() { xSemaphoreGiveRecursive(spiLock()); }
  SpiGuard(const SpiGuard&) = delete;
  SpiGuard& operator=(const SpiGuard&) = delete;
};
