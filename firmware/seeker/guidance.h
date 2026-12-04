// Guidance (milestone 5): follow one device, HOTTER/COLDER trend, buzzer pitch, distance range.
#pragma once
#include <Arduino.h>

struct GuideState {
  bool    active;        // a target is selected
  bool    lost;          // target not heard for > 5 s
  char    id[4];
  int8_t  rssi;          // smoothed
  int8_t  trend;         // +1 hotter, -1 colder, 0 steady
  float   dmin, dmax;    // distance range in metres (display only)
  uint8_t level;         // 0..100 proximity for bars and gauges
  bool    muted;
  bool    inArea;        // verify at desk: handheld has reached the flagged seat area
};

void       guidanceBegin();
void       guidanceSetTarget(const char* id);   // "" stops tracking
GuideState guidanceState();
void       guidanceSetMuted(bool m);
bool       guidanceMuted();
void       distanceRange(int8_t rssi, float& dmin, float& dmax);
uint8_t    proximityLevel(int8_t rssi);
