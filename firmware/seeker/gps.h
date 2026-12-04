// NEO-6M GPS on UART2: UTC time base for the logs, position for find reports.
#pragma once
#include <Arduino.h>

struct GpsSnap {
  bool     fix;        // valid position younger than 3 s
  double   lat, lon;
  uint8_t  sats;
  float    hdop;       // 99.9 if unknown
  uint8_t  quality;    // 0 no data, 1 time only, 2 fix, 3 good fix (HDOP < 2)
};

void     gpsBegin();
GpsSnap  gpsSnapshot();                 // consistent copy, safe from any task
bool     gpsTimeValid();
uint64_t gpsUtcMs(uint32_t tMs);        // convert a millis() stamp to UTC ms; 0 if no GPS time yet
bool     gpsDateString(char out[9]);    // "YYYYMMDD"
bool     gpsHasFix();
uint8_t  gpsSats();
uint32_t gpsChars();                    // NMEA characters received (wiring check)
