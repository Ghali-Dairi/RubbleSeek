#include "sniffer.h"
#include <WiFi.h>
#include "esp_wifi.h"
#include "config.h"
#include "obs.h"

static volatile uint32_t s_probeCount = 0;
static volatile uint8_t  s_channel    = 1;
static volatile bool     s_paused     = false;
static volatile bool     s_enabled    = false;
static volatile uint8_t  s_fixedCh    = 0;    // 0 = hop

static inline uint32_t fnv1a(uint32_t h, const uint8_t* d, size_t n) {
  for (size_t i = 0; i < n; i++) { h ^= d[i]; h *= 16777619u; }
  return h;
}

// Runs in the Wi-Fi driver task: keep it short, copy into the queue and return.
static void IRAM_ATTR onPacket(void* buf, wifi_promiscuous_pkt_type_t type) {
  if (type != WIFI_PKT_MGMT || s_paused) return;
  const auto* pkt = static_cast<const wifi_promiscuous_pkt_t*>(buf);
  const uint8_t* p = pkt->payload;
  int len = pkt->rx_ctrl.sig_len - 4;            // drop the 4-byte FCS
  if (len < 24) return;
  if (p[0] != 0x40) return;                      // frame control: management, subtype 4 = probe request

  Observation o{};
  o.kind     = OBS_WIFI;
  o.rssi     = pkt->rx_ctrl.rssi;
  o.channel  = pkt->rx_ctrl.channel;
  memcpy(o.mac, p + 10, 6);                      // addr2 = transmitter
  o.addrType = (o.mac[0] & 0x02) ? 1 : 0;        // locally administered = randomised MAC
  o.seq      = (uint16_t)((p[22] | (p[23] << 8)) >> 4);
  o.companyId = 0xFFFF;
  o.txPower  = 127;
  o.subType  = 0xFF;
  o.tMs      = millis();

  // Fingerprint: IE order + capability contents. A phone keeps these when it changes MAC.
  uint32_t h = 2166136261u;
  int i = 24;
  while (i + 2 <= len) {
    uint8_t id = p[i], l = p[i + 1];
    if (i + 2 + l > len) break;
    h = fnv1a(h, &id, 1);
    const uint8_t* c = p + i + 2;
    switch (id) {
      case 1: case 50:            // supported / extended rates
      case 45: case 191:          // HT / VHT capabilities
      case 127:                   // extended capabilities
        h = fnv1a(h, c, l); break;
      case 221:                   // vendor specific: OUI only
        if (l >= 3) h = fnv1a(h, c, 3);
        break;
      default: break;             // id 0 is the SSID: its content is never read (privacy rule)
    }
    i += 2 + l;
  }
  o.ieHash = h;

  if (xQueueSend(g_obsQueue, &o, 0) != pdTRUE) g_obsDropped++;
  s_probeCount++;
}

static void hopTask(void*) {
  size_t idx = 0;
  const size_t n = sizeof(WIFI_CHANNELS) / sizeof(WIFI_CHANNELS[0]);
  for (;;) {
    if (s_enabled) {
      uint8_t ch = s_fixedCh ? s_fixedCh : WIFI_CHANNELS[idx];
      if (ch != s_channel || !s_fixedCh) {
        s_channel = ch;
        esp_wifi_set_channel(ch, WIFI_SECOND_CHAN_NONE);
      }
      idx = (idx + 1) % n;
    }
    vTaskDelay(pdMS_TO_TICKS(WIFI_HOP_MS));
  }
}

void snifferBegin() {
  // Station mode only to start the radio; we never scan, connect or transmit (privacy rule).
  WiFi.mode(WIFI_STA);
  WiFi.disconnect();
  wifi_promiscuous_filter_t f;
  f.filter_mask = WIFI_PROMIS_FILTER_MASK_MGMT;
  esp_wifi_set_promiscuous_filter(&f);
  esp_wifi_set_promiscuous_rx_cb(&onPacket);
  snifferSetEnabled(true);
  xTaskCreatePinnedToCore(hopTask, "wifiHop", 2048, nullptr, 1, nullptr, 0);
}

void snifferSetEnabled(bool on) {
  s_enabled = on;
  esp_wifi_set_promiscuous(on);
}

void     snifferSetFixedChannel(uint8_t ch) { s_fixedCh = ch; }
bool     snifferEnabled()              { return s_enabled; }
void     snifferSetPaused(bool paused) { s_paused = paused; }
uint32_t snifferProbeCount()           { return s_probeCount; }
uint8_t  snifferChannel()              { return s_channel; }
