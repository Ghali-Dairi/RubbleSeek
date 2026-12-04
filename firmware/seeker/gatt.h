// BLE GATT server for the phone app (docs/PROJECT_BRIEF.md §6 + §8). Passkey pairing: the seeker shows a 6-digit
// code on its screen, the phone types it (ESP_IO_CAP_OUT / display-only). Bonded phones reconnect silently.
#pragma once
#include <Arduino.h>

typedef void   (*GattTextHandler)(const char* text);
typedef size_t (*GattStatusFn)(char* out, size_t max);

void     gattBegin(GattTextHandler onCommand, GattTextHandler onMode, GattTextHandler onSession,
                   GattStatusFn statusJson);
void     gattSetMode(const char* mode);          // "rescue" | "exam" (read by the app)
bool     gattConnected();
bool     gattPairing();                          // connected but not yet authenticated -> show the passkey
uint32_t gattPasskey();
