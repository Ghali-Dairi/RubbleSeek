// Hardware self-test: checks every part of the seeker is wired and answering.
#pragma once
#include <Arduino.h>

struct SelfTestResult {
  bool display, mpu, sd, lora;
  uint32_t gpsChars;
  bool gpsFix;
};

SelfTestResult selfTestRun(bool verbose);
