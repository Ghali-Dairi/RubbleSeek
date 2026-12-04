// MPU-6050 (I2C 0x68/0x69): heading from the gyro (direction sweep) and a step counter (search trail).
// The MPU-6050 has no magnetometer: heading is RELATIVE to where the sweep started and drifts slowly,
// which is fine for a 10 s body-shadow sweep.
#pragma once
#include <Arduino.h>

bool     imuBegin();          // false if no MPU-6050 answers
bool     imuOk();
float    imuHeading();        // degrees, 0..360, integrated gyro Z (relative)
uint32_t imuSteps();          // walking steps since boot
void     imuZero();           // heading := 0 (start of a sweep)
