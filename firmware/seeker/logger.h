// CSV logging to the SD card. Raw MAC addresses never leave RAM: they are salted and hashed here.
// The logger task is also the single consumer of the observation queue: it feeds the device tracker.
#pragma once
#include <Arduino.h>

bool     loggerBegin();                         // false if no SD card: the seeker still runs, prints to Serial
void     loggerSetPaused(bool paused);
bool     loggerPaused();
void     loggerEvent(const char* event, const char* detail);   // experiment markers (button, serial tag, alerts)
void     loggerFind(const char* csvRow);        // one row in finds.csv (utc,spot_id,lat,lon,rssi,phones,status,acked,retries)
void     loggerFlushNow();
bool     loggerSdOk();
uint32_t loggerWifiRows();
uint32_t loggerBleRows();
uint32_t loggerBytes();
const char* loggerSessionName();
void     hashMac(const uint8_t mac[6], char out[2 * 8 + 1]);
uint32_t hashMac32(const uint8_t mac[6]);       // salted 32-bit key for RAM tables
