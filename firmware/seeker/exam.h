// Exam mode (docs/PROJECT_BRIEF.md §8), multi-seeker.
//  - S1 (lead) is connected to the proctor's phone. S2..S4 sit elsewhere in the room and report over ESP-NOW.
//  - The lead broadcasts a session beacon with a fresh random salt; every seeker hashes addresses with it,
//    so the same phone gets the same anonymous key on all seekers (no raw address ever leaves a seeker).
//  - Each device gets an RSSI vector {S1..S4}; the app turns it into a position + nearest table (trilateration
//    with a path-loss model self-calibrated from seeker-to-seeker beacons at known distances).
// A passive 2.4 GHz receiver cannot see BLE connection traffic, 5 GHz Wi-Fi or 4G/5G data, so alerts mean
// "a new device is present here", never "this student is cheating".
#pragma once
#include <Arduino.h>
#include "obs.h"
#include "config.h"

enum ExamState : uint8_t { EXAM_IDLE = 0, EXAM_BASELINE = 1, EXAM_ACTIVE = 2 };

struct ExamAlert {
  uint16_t id;
  char     dev[5];                    // short anonymous id ("k3f2"), from the session key
  int8_t   by[EXAM_MAX_SEEKERS];      // RSSI at S1..S4, -127 = not heard
  int8_t   rssi;                      // strongest
  uint8_t  nearest;                   // seeker id with the strongest signal
  uint16_t hits;
  uint32_t tS;                        // seconds since the session started
  uint8_t  outcome;                   // 0 open, 1 checked-nothing, 2 phone found
  uint32_t key;                       // session key (RAM only, used by "verify at desk")
};

// "Verify at desk": the proctor carries the handheld seeker (id >= 5) to the flagged seats; it follows ONE
// anonymous device with hotter/colder, exactly like rescue mode, and streams its RSSI back to the lead.
struct VerifyState { bool active; uint16_t alertId; int8_t rssi; int8_t trend; uint8_t level; uint8_t from; bool fresh; };

void      examBegin();                // after snifferBegin() (ESP-NOW needs the Wi-Fi driver)
void      examObserve(const Observation& o);   // called for every radio observation (logger task)
void      examStart(const char* room);         // lead only: starts baseline learning, beacons the session
void      examStop();
bool      examIsLead();
ExamState examState();
const char* examRoom();
uint32_t  examBaselineLeftS();
uint32_t  examElapsedS();
uint16_t  examIgnoredCount();
uint8_t   examSeekersOnline();        // lead + side seekers heard in the last few seconds
size_t    examAlerts(ExamAlert* out, size_t max);   // newest first
bool      examAction(const char* idColonOutcome);  // "3:none" | "3:found"
uint32_t  examVersion();                           // bumps on every change
size_t    examSessionJson(char* out, size_t max);  // includes seekers online + seeker-to-seeker links
size_t    examAlertJson(const ExamAlert& a, char* out, size_t max);
bool      examVerifyStart(uint16_t alertId);   // lead: focus the patrol on one alert (0 = all open alerts)
void      examVerifyStop();
VerifyState examVerifyState();                 // lead: the alert whose area the handheld is in (strongest), if any
size_t    examPatrolJson(char* out, size_t max);
uint32_t  examProbeKey();                      // handheld: strongest patrolled key right now (0 = no patrol)
int8_t    examLocalRssi(uint32_t key);         // smoothed RSSI of a session key on THIS seeker, -127 if stale
// Serial bridge to the course gateway (gateway.py --exam-port): lead prints N/X lines, takes MOVE/FAIL/REVIVE/REMOVE/AUTO/RESET.
void      examBridgeSet(bool on);
bool      examBridgeCommand(const char* line);   // true if the line was a bridge command
