// RubbleSeek LoRa protocol, shared by the seeker and the command post (docs/PROJECT_BRIEF.md §7).
#pragma once
#include <stdint.h>
#include <math.h>

#define RS_MAGIC          0xB5
#define PKT_FIND          1
#define PKT_STATUS_UPDATE 2
#define PKT_ACK           3

// Spot status, same numbers in firmware, app and command post.
#define SPOT_DIG_HERE     0
#define SPOT_TEAM_ON_SITE 1
#define SPOT_FOUND        2

struct __attribute__((packed)) FindPacket {   // seeker -> command post, 24 bytes
  uint8_t  magic;      // RS_MAGIC
  uint8_t  type;       // PKT_FIND or PKT_STATUS_UPDATE
  uint8_t  seekerId;
  uint8_t  seq;
  uint32_t utc;        // seconds since epoch (GPS), 0 if unknown
  int32_t  lat_e6;     // degrees * 1e6
  int32_t  lon_e6;
  int8_t   rssi;       // strongest smoothed RSSI at the spot
  uint8_t  phones;     // fingerprinted device count
  uint8_t  status;     // SPOT_*
  uint8_t  hdop_x10;
  uint16_t spotId;
  uint16_t reserved;
};

struct __attribute__((packed)) AckPacket {    // command post -> seeker, 4 bytes
  uint8_t magic, type, seekerId, seq;
};

static_assert(sizeof(FindPacket) == 24, "FindPacket must stay 24 bytes on air");
static_assert(sizeof(AckPacket) == 4, "AckPacket must stay 4 bytes on air");

// LoRa time on air in ms (Semtech AN1200.13), used to respect the 1 % duty cycle.
static inline uint32_t loraAirtimeMs(uint8_t payloadLen, uint8_t sf, uint32_t bwHz, uint8_t crDenom,
                                     uint8_t preamble = 8, bool crc = true, bool explicitHeader = true) {
  const double tSym = (double)(1UL << sf) / (double)bwHz * 1000.0;
  const int de = (sf >= 11 && bwHz <= 125000) ? 1 : 0;           // low data-rate optimisation
  const int ih = explicitHeader ? 0 : 1;
  const double num = 8.0 * payloadLen - 4.0 * sf + 28 + 16 * (crc ? 1 : 0) - 20 * ih;
  double nPayload = ceil(num / (4.0 * (sf - 2 * de))) * (crDenom);
  if (nPayload < 0) nPayload = 0;
  nPayload += 8;
  return (uint32_t)((preamble + 4.25 + nPayload) * tSym + 0.5);
}
