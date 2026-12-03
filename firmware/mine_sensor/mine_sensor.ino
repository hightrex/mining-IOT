#include <WiFi.h>
#include <HTTPClient.h>
#include <WiFiClient.h>
#include <ArduinoJson.h>   // install "ArduinoJson" by Benoit Blanchon
#include <time.h>
#include <esp_task_wdt.h>
#include <esp_idf_version.h>
#include <esp_timer.h>
#include "DHT.h"
#include "secrets.h"

#ifndef NODE_LABEL
  #define NODE_LABEL ""
#endif

// ---------- Pins (same wiring as Phase 1) ----------
#define DHTPIN 4
#define DHTTYPE DHT11
#define VIBRATION_PIN 27
#define WATER_PIN 34

// Optional anti-corrosion power pin for water sensor (-1 = always powered on 3V3)
#define WATER_POWER_PIN -1

// Optional battery ADC pin via 1:2 voltage divider (-1 = USB/mains powered)
#define BATTERY_PIN -1
#define BATTERY_DIVIDER_RATIO 2.0f

// Optional deep sleep mode (0 = continuous 5s polling, 1 = sleep between readings)
#define ENABLE_DEEP_SLEEP 0
#define DEEP_SLEEP_SECONDS 60

// ---------- Calibration & Noise Filtering ----------
#define WATER_DRY_RAW 0
#define WATER_WET_RAW 2800
#define POLL_INTERVAL_MS 5000
#define WDT_TIMEOUT_S 20

// ---------- Server thresholds are authoritative by default ----------
#define ENABLE_LOCAL_FALLBACK_ALARM 0
#define TEMP_ALARM_C 45.0f
#define HUMIDITY_ALARM_PCT 85.0f
#define WATER_ALARM_PCT 40.0f

DHT dht(DHTPIN, DHTTYPE);
WiFiClient wifiClient;
HTTPClient http;

volatile bool vibrationLatched = false;
portMUX_TYPE vibMux = portMUX_INITIALIZER_UNLOCKED;
float lastRttMs = -1.0f;
bool ntpConfigured = false;

void IRAM_ATTR onVibrationEdge() {
  portENTER_CRITICAL_ISR(&vibMux);
  vibrationLatched = true;
  portEXIT_CRITICAL_ISR(&vibMux);
}

void initWatchdog() {
#if ESP_IDF_VERSION >= ESP_IDF_VERSION_VAL(5, 0, 0)
  esp_task_wdt_config_t twdt_config = {
    .timeout_ms = WDT_TIMEOUT_S * 1000,
    .idle_core_mask = (1 << portNUM_PROCESSORS) - 1,
    .trigger_panic = true,
  };
  esp_task_wdt_reconfigure(&twdt_config);
#else
  esp_task_wdt_init(WDT_TIMEOUT_S, true);
#endif
  esp_task_wdt_add(NULL);
}

bool getIsoTimestamp(char* out, size_t len) {
  time_t now = 0;
  time(&now);
  if (now < 1700000000UL) return false;
  struct tm utcTm;
  gmtime_r(&now, &utcTm);
  strftime(out, len, "%Y-%m-%dT%H:%M:%SZ", &utcTm);
  return true;
}

int readWaterMedian5() {
  if (WATER_POWER_PIN >= 0) {
    digitalWrite(WATER_POWER_PIN, HIGH);
    delay(15);
  }

  int samples[5];
  for (int i = 0; i < 5; i++) {
    samples[i] = analogRead(WATER_PIN);
    delay(4);
  }

  if (WATER_POWER_PIN >= 0) {
    digitalWrite(WATER_POWER_PIN, LOW);
  }

  // Insertion sort 5 samples for median noise rejection
  for (int i = 1; i < 5; i++) {
    int key = samples[i];
    int j = i - 1;
    while (j >= 0 && samples[j] > key) {
      samples[j + 1] = samples[j];
      j--;
    }
    samples[j + 1] = key;
  }
  return samples[2];
}

float readBatteryVolts() {
  if (BATTERY_PIN < 0) return -1.0f;
  int raw = analogRead(BATTERY_PIN);
  return (raw / 4095.0f) * 3.3f * BATTERY_DIVIDER_RATIO;
}

float batteryPercentFromVolts(float v) {
  if (v < 0) return -1.0f;
  float pct = ((v - 3.2f) / (4.2f - 3.2f)) * 100.0f;
  return constrain(pct, 0.0f, 100.0f);
}

void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) {
    if (!ntpConfigured) {
      configTime(0, 0, "pool.ntp.org", "time.nist.gov");
      ntpConfigured = true;
    }
    return;
  }

  WiFi.mode(WIFI_STA);
  // Disable Wi-Fi modem sleep to eliminate 100-300 ms beacon wake latency
  WiFi.setSleep(false);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  int attempts = 0;
  while (WiFi.status() != WL_CONNECTED && attempts < 20) {
    esp_task_wdt_reset();
    delay(500);
    Serial.print(".");
    attempts++;
  }

  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("\nWiFi connected (%s, RSSI %d dBm)\n",
                  WiFi.localIP().toString().c_str(), WiFi.RSSI());
    if (!ntpConfigured) {
      configTime(0, 0, "pool.ntp.org", "time.nist.gov");
      ntpConfigured = true;
    }
  } else {
    Serial.println("\nWiFi failed - will retry in loop");
  }
}

void setup() {
  Serial.begin(115200);
  delay(500);

  dht.begin();
  pinMode(VIBRATION_PIN, INPUT);
  attachInterrupt(digitalPinToInterrupt(VIBRATION_PIN), onVibrationEdge, FALLING);

  if (WATER_POWER_PIN >= 0) {
    pinMode(WATER_POWER_PIN, OUTPUT);
    digitalWrite(WATER_POWER_PIN, LOW);
  }

  http.setReuse(true); // Keep TCP connection alive between batches
  http.setTimeout(3000);

  initWatchdog();
  Serial.println("Connecting to WiFi...");
  connectWiFi();
}

void loop() {
  esp_task_wdt_reset();

  if (WiFi.status() != WL_CONNECTED) {
    connectWiFi();
    delay(2000);
    return;
  }

  unsigned long sampleStartMs = millis();

  float temperature = dht.readTemperature();
  float humidity = dht.readHumidity();
  bool dhtValid = !isnan(temperature) && !isnan(humidity) &&
                  temperature >= -40.0f && temperature <= 80.0f &&
                  humidity >= 0.0f && humidity <= 100.0f;

  // Capture both instantaneous state and any spike latched since last poll
  portENTER_CRITICAL(&vibMux);
  bool latched = vibrationLatched;
  vibrationLatched = false;
  portEXIT_CRITICAL(&vibMux);
  bool vibDetected = latched || (digitalRead(VIBRATION_PIN) == LOW);

  int waterRaw = readWaterMedian5();
  long span = max(1, WATER_WET_RAW - WATER_DRY_RAW);
  float waterPct = constrain(((float)(waterRaw - WATER_DRY_RAW) / (float)span) * 100.0f, 0.0f, 100.0f);
  waterPct = roundf(waterPct * 10.0f) / 10.0f;

  float battV = readBatteryVolts();
  float battPct = batteryPercentFromVolts(battV);
  unsigned long sampleAgeMs = millis() - sampleStartMs;

  // Build single batched JSON payload (1 TCP round-trip instead of 4)
  StaticJsonDocument<768> doc;
  doc["device_id"]     = DEVICE_ID;
  if (strlen(NODE_LABEL) > 0) {
    doc["label"]       = NODE_LABEL;
  }
  doc["rssi_dbm"]      = WiFi.RSSI();
  doc["power_mode"]    = ENABLE_DEEP_SLEEP ? "deep_sleep" : (BATTERY_PIN >= 0 ? "battery" : "mains");
  doc["uptime_s"]      = (unsigned long long)(esp_timer_get_time() / 1000000ULL);
  doc["sample_age_ms"] = sampleAgeMs;
  char tsBuf[25];
  if (getIsoTimestamp(tsBuf, sizeof(tsBuf))) {
    doc["recorded_at"] = tsBuf;
  }
  if (lastRttMs >= 0.0f) {
    doc["last_rtt_ms"] = roundf(lastRttMs * 10.0f) / 10.0f;
  }
  if (battV >= 0.0f) {
    doc["battery_v"]   = roundf(battV * 100.0f) / 100.0f;
    doc["battery_pct"] = roundf(battPct * 10.0f) / 10.0f;
  }

  JsonArray readings = doc.createNestedArray("readings");
  if (dhtValid) {
    JsonObject t = readings.createNestedObject();
    t["sensor_type"] = "temperature";
    t["value"]       = roundf(temperature * 10.0f) / 10.0f;
    t["unit"]        = "C";
#if ENABLE_LOCAL_FALLBACK_ALARM
    t["alarm"]       = temperature >= TEMP_ALARM_C;
#endif

    JsonObject h = readings.createNestedObject();
    h["sensor_type"] = "humidity";
    h["value"]       = roundf(humidity * 10.0f) / 10.0f;
    h["unit"]        = "%";
#if ENABLE_LOCAL_FALLBACK_ALARM
    h["alarm"]       = humidity >= HUMIDITY_ALARM_PCT;
#endif
  }

  JsonObject v = readings.createNestedObject();
  v["sensor_type"] = "vibration";
  v["value"]       = vibDetected ? 1 : 0;
  v["unit"]        = "bool";
#if ENABLE_LOCAL_FALLBACK_ALARM
  v["alarm"]       = vibDetected;
#endif

  JsonObject w = readings.createNestedObject();
  w["sensor_type"] = "water_level";
  w["value"]       = waterPct;
  w["raw_value"]   = waterRaw;
  w["unit"]        = "%";
#if ENABLE_LOCAL_FALLBACK_ALARM
  w["alarm"]       = waterPct >= WATER_ALARM_PCT;
#endif

  String json;
  serializeJson(doc, json);

  unsigned long txStartMs = millis();
  http.begin(wifiClient, API_URL);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("X-API-Key", INGEST_API_KEY);

  int code = http.POST(json);
  unsigned long txEndMs = millis();
  http.end();

  if (code >= 200 && code < 300) {
    lastRttMs = (float)(txEndMs - txStartMs);
    Serial.printf("BATCH %d (RTT %.0f ms, RSSI %d dBm) | T:%.1fC H:%.0f%% | VIB:%s | Water:%.1f%% (raw %d)\n",
                  code, lastRttMs, WiFi.RSSI(),
                  dhtValid ? temperature : -1.0f,
                  dhtValid ? humidity : -1.0f,
                  vibDetected ? "YES" : "no",
                  waterPct, waterRaw);
  } else {
    Serial.printf("BATCH POST failed (%d): %s\n",
                  code, code > 0 ? "HTTP error" : http.errorToString(code).c_str());
  }

#if ENABLE_DEEP_SLEEP
  Serial.printf("Entering deep sleep for %d s...\n", DEEP_SLEEP_SECONDS);
  Serial.flush();
  esp_sleep_enable_timer_wakeup((uint64_t)DEEP_SLEEP_SECONDS * 1000000ULL);
  esp_deep_sleep_start();
#else
  delay(POLL_INTERVAL_MS);
#endif
}
