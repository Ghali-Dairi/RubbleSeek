// RubbleSeek – every pin and radio setting lives here, and only here.
#pragma once
#include <stdint.h>

// ---------- Firmware version ----------
#define RS_FW_VERSION "0.2.0"
// Seeker id is stored in flash (Preferences) and set from the serial monitor with "id <n>":
//   1 = lead exam seeker (talks to the proctor's phone), 2..4 = exam corners, 5+ = handheld (rescue + exam patrol).
// One firmware for every board: no rebuild needed to change a board's role.
#include <stdint.h>
extern uint8_t g_seekerId;
#define RS_SEEKER_ID g_seekerId

// ---------- Seeker / command post (ESP32 DevKit V1) ----------
// LoRa SX1278 on VSPI
#define PIN_LORA_SCK   18
#define PIN_LORA_MISO  19
#define PIN_LORA_MOSI  23
#define PIN_LORA_NSS    5
#define PIN_LORA_RST   14
#define PIN_LORA_DIO0  26

// microSD shares the VSPI bus with LoRa, separate chip select (all SPI access goes through spi_lock.h)
#define PIN_SD_CS      13

// GPS NEO-6M on UART2 (GPS TX -> GPIO16, GPS RX <- GPIO17)
#define PIN_GPS_RX     16
#define PIN_GPS_TX     17
#define GPS_BAUD     9600

// I2C bus: LCD 0x27, MPU-6050 0x68
#define PIN_I2C_SDA    21
#define PIN_I2C_SCL    22
#define I2C_ADDR_LCD  0x27
#define I2C_ADDR_MPU  0x68

// Buzzer (LEDC PWM, use a PASSIVE buzzer so the pitch can change), button, status LED
#define PIN_BUZZER     25
#define PIN_BUTTON     27
#define PIN_LED         2
#define BUZZER_LEDC_CH  0
#define BUTTON_DEBOUNCE_MS   50
#define BUTTON_LONG_MS     1500   // long press in TRACK = stop tracking

// ---------- LoRa radio ----------
// 433 MHz short-range devices are usually limited to 10 mW e.r.p. (EU ERC 70-03). Check ANRT before raising it.
#define LORA_FREQ_HZ     433175000L
#define LORA_SF          9
#define LORA_BW_HZ       125000L
#define LORA_CR_DENOM    5          // coding rate 4/5
#define LORA_SYNC_WORD   0x12
#define LORA_TX_DBM      10
#define LORA_PREAMBLE    8
#define LORA_ACK_TIMEOUT_MS  2000
#define LORA_MAX_RETRIES     3
#define LORA_DUTY_PERMILLE   10     // 1 % duty cycle = 36 s of airtime per hour

// ---------- Radio sharing (one 2.4 GHz radio for Wi-Fi sniffing AND BLE scanning) ----------
enum RadioMode : uint8_t { RADIO_SHARED = 0, RADIO_WIFI_ONLY = 1, RADIO_BLE_ONLY = 2 };
#define RADIO_MODE_DEFAULT        RADIO_SHARED
#define BLE_SCAN_INTERVAL_MS      100
#define BLE_SCAN_WINDOW_SHARED_MS  50   // half the air time each: fair Wi-Fi vs BLE comparison
#define BLE_SCAN_WINDOW_ONLY_MS    99

// ---------- Wi-Fi sniffing ----------
// Hop between the three non-overlapping 2.4 GHz channels phones probe most.
static const uint8_t WIFI_CHANNELS[] = {1, 6, 11};
#define WIFI_HOP_MS      200

// ---------- Device tracker / guidance ----------
#define TRACK_MAX_DEVICES     64        // busy rooms: 100+ rotating addresses; the tracked one is pinned
#define TRACK_EXPIRE_MS    60000     // forget a device after 60 s of silence
#define BLE_ROTATE_GAP_MS   1500     // a random BLE address that went quiet this long may have rotated
#define KALMAN_Q          0.05f      // process noise (dB^2 per update): higher = follows movement faster
#define KALMAN_R          4.0f       // measurement noise (dB^2)
#define TREND_WINDOW_MS   5000       // HOTTER/COLDER compares two consecutive 5 s windows
#define TREND_THRESHOLD_DB 2.0f
#define RSSI_MAP_MIN     -95         // buzzer 400 Hz
#define RSSI_MAP_MAX     -40         // buzzer 2000 Hz
#define BUZZ_MIN_HZ      400
#define BUZZ_MAX_HZ     2000
// Distance range (display only, always a range): d = 10^((RSSI_1m - RSSI) / (10 n)). Calibrate per material in RQ1.
#define RSSI_AT_1M      -50.0f
#define PATHLOSS_N_LO     2.0f       // open air  -> upper bound of the range
#define PATHLOSS_N_HI     3.5f       // cluttered -> lower bound of the range

// ---------- BLE GATT (seeker <-> phone app) ----------
#define GATT_DEVICE_NAME   "RubbleSeek"
#define GATT_REQUIRE_AUTH  1         // 1 = passkey shown on the LCD is required (set 0 only for bench debugging)
#define GATT_SVC_UUID      "6b3d0000-5265-6b21-9e1a-52554242534b"
#define GATT_STATUS_UUID   "6b3d0001-5265-6b21-9e1a-52554242534b"
#define GATT_DEVICES_UUID  "6b3d0002-5265-6b21-9e1a-52554242534b"
#define GATT_TRACK_UUID    "6b3d0003-5265-6b21-9e1a-52554242534b"
#define GATT_CMD_UUID      "6b3d0004-5265-6b21-9e1a-52554242534b"
#define GATT_FINDS_UUID    "6b3d0005-5265-6b21-9e1a-52554242534b"
#define GATT_GUIDE_UUID    "6b3d0006-5265-6b21-9e1a-52554242534b"
#define GATT_MODE_UUID     "6b3d0007-5265-6b21-9e1a-52554242534b"
#define GATT_SESSION_UUID  "6b3d0008-5265-6b21-9e1a-52554242534b"
#define GATT_ALERTS_UUID   "6b3d0009-5265-6b21-9e1a-52554242534b"
#define GATT_ALERTACT_UUID "6b3d000a-5265-6b21-9e1a-52554242534b"

// ---------- Exam mode (single seeker: presence alerts; zoning needs 2-4 seekers, later) ----------
#define EXAM_BASELINE_S         300    // 5 min learning
#define EXAM_ALERT_MIN_HITS       3    // heard at least 3 times ...
#define EXAM_ALERT_WINDOW_MS 120000    // ... within 2 minutes ...
#define EXAM_ALERT_MIN_RSSI     -80    // ... above this level (calibrate so the corridor stays below)
#define EXAM_MAX_ALERTS          16
#define EXAM_MAX_SEEKERS          4    // S1 = lead (connected to the proctor's phone), S2..S4 report over ESP-NOW
#define EXAM_CHANNEL              1    // exam mode parks Wi-Fi on one channel so ESP-NOW reports always arrive
#define EXAM_REPORT_MS         1000    // side seekers send their measurements every second
#define VERIFY_AREA_RSSI       -72    // verify at desk: hotter/colder starts only once the handheld is this close (~2-3 m)
#define EXAM_STALE_MS          6000    // a seeker's reading older than this is not used for locating

// ---------- Logging ----------
#define LOG_DIR            "/logs"
#define LOG_FLUSH_MS       2000     // batch SD writes: fewer, larger writes are faster and safer
#define OBS_QUEUE_LEN      256      // radio callbacks -> logger task
#define MAC_HASH_BYTES     8        // SHA-256(salt || mac), first 8 bytes
#define SALT_BYTES         16

// ---------- Command post ----------
#define CP_AP_SSID      "RubbleSeek-CP"
#define CP_AP_PASS      "rubble2026"   // >= 8 chars; change before a demo
#define CP_UNO_BAUD     9600           // optional Uno display on UART2 (TX 17 -> Uno D10)

// ---------- Serial ----------
#define SERIAL_BAUD   115200
