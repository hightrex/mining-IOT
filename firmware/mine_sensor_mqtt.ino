/*
 * mine_sensor_mqtt.ino
 * --------------------
 * Production MQTT ESP32 telemetry node for Mine Sensor Monitor.
 *
 * Features:
 * - Filtered sensor acquisition (5-sample water median, DHT bounds check, ISR vibration latch)
 * - Hardware Task Watchdog (esp_task_wdt) auto-reset on lockup
 * - NTP UTC ISO-8601 timestamping (recorded_at) for accurate event & offline-buffer timing
 * - Non-blocking Wi-Fi + MQTT auto-reconnect with Last Will & Testament (mine/<id>/status)
 * - In-memory offline ring buffer (flushes queued batches once broker reconnects)
 * - Server-authoritative thresholds by default (live-configurable from dashboard UI)
 *
 * Libraries required in Arduino IDE:
 * - ArduinoJson (by Benoit Blanchon)
 * - PubSubClient (by Nick O'Leary)
 * - DHT sensor library (by Adafruit)
 */

#include <WiFi.h>
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <time.h>
#include <esp_task_wdt.h>
#include <esp_idf_version.h>
#include "DHT.h"
#include "secrets.h"

// ---------- Optional secrets.h fallbacks (keeps older secrets.h compiling) ----------
#ifndef MQTT_BROKER
  #define MQTT_BROKER "192.168.1.100"
#endif
#ifndef MQTT_PORT
  #define MQTT_PORT 1883
#endif
#ifndef MQTT_USER
  #define MQTT_USER ""
#endif
#ifndef MQTT_PASS
  #define MQTT_PASS ""
#endif
#ifndef NODE_LABEL
  #define NODE_LABEL ""
#endif

// ---------- Pins ----------
#define DHTPIN 4
#define DHTTYPE DHT11
#define VIBRATION_PIN 27
#define WATER_PIN 34

// Optional anti-corrosion power pin for water sensor (-1 = always powered on 3V3)
#define WATER_POWER_PIN -1

// Optional battery ADC pin via 1:2 voltage divider (-1 = USB/mains powered)
#define BATTERY_PIN -1
#define BATTERY_DIVIDER_RATIO 2.0f

// ---------- Operational & Reliability Settings ----------
#define POLL_INTERVAL_MS 5000UL
#define MQTT_RECONNECT_INTERVAL_MS 5000UL
#define WIFI_RECONNECT_INTERVAL_MS 10000UL
#define WDT_TIMEOUT_S 20
#define OFFLINE_QUEUE_SIZE 12
#define ENABLE_DEEP_SLEEP 0
#define DEEP_SLEEP_SECONDS 60

// NTP servers for UTC timestamps (recorded_at)
#define NTP_SERVER_1 "pool.ntp.org"
#define NTP_SERVER_2 "time.nist.gov"

// Calibration & Noise Filtering
#define WATER_DRY_RAW 0
#define WATER_WET_RAW 2800

// 0 = server/dashboard thresholds are authoritative (recommended)
// 1 = also flag local fallback alarms on the edge node
#define ENABLE_LOCAL_FALLBACK_ALARM 0
#define TEMP_ALARM_C 45.0f
#define HUMIDITY_ALARM_PCT 85.0f
#define WATER_ALARM_PCT 40.0f

// MQTT Topics
#define MQTT_TOPIC_TELEMETRY "mine/" DEVICE_ID "/telemetry"
#define MQTT_TOPIC_STATUS    "mine/" DEVICE_ID "/status"

DHT dht(DHTPIN, DHTTYPE);
WiFiClient wifiClient;
PubSubClient mqtt(wifiClient);

volatile bool vibrationLatched = false;
bool ntpConfigured = false;
unsigned long lastSampleMs = 0;
unsigned long lastMqttAttemptMs = 0;
unsigned long lastWifiAttemptMs = 0;

// Small ring buffer so temporary Wi-Fi/broker outages don't lose recent readings
String offlineQueue[OFFLINE_QUEUE_SIZE];
size_t queueHead = 0;
size_t queueCount = 0;

void IRAM_ATTR onVibrationEdge() {
  vibrationLatched = true;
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

void enqueueOfflineBatch(const String& json) {
  if (queueCount == OFFLINE_QUEUE_SIZE) {
    // Drop oldest sample to preserve freshest telemetry
    queueHead = (queueHead + 1) % OFFLINE_QUEUE_SIZE;
    queueCount--;
  }
  size_t tail = (queueHead + queueCount) % OFFLINE_QUEUE_SIZE;
  offlineQueue[tail] = json;
  queueCount++;
}

bool flushOneQueuedBatch() {
  if (queueCount == 0 || !mqtt.connected()) return false;
  const String& payload = offlineQueue[queueHead];
  if (mqtt.publish(MQTT_TOPIC_TELEMETRY, payload.c_str(), false)) {
    queueHead = (queueHead + 1) % OFFLINE_QUEUE_SIZE;
    queueCount--;
    Serial.printf("Flushed queued batch (%u remaining)\n", (unsigned)queueCount);
    return true;
  }
  return false;
}

bool getIsoTimestamp(char* out, size_t len) {
  time_t now = 0;
  time(&now);
  if (now < 1700000000UL) {
    return false; // NTP not synced yet
  }
  struct tm utcTm;
  gmtime_r(&now, &utcTm);
  strftime(out, len, "%Y-%m-%dT%H:%M:%SZ", &utcTm);
  return true;
}

void ensureNtp() {
  if (!ntpConfigured && WiFi.status() == WL_CONNECTED) {
    configTime(0, 0, NTP_SERVER_1, NTP_SERVER_2);
    ntpConfigured = true;
    Serial.println("NTP sync requested.");
  }
}

void maintainWiFi() {
  if (WiFi.status() == WL_CONNECTED) {
    ensureNtp();
    return;
  }

  unsigned long now = millis();
  if (lastWifiAttemptMs != 0 && now - lastWifiAttemptMs < WIFI_RECONNECT_INTERVAL_MS) {
    return;
  }
  lastWifiAttemptMs = now;

  Serial.println("Reconnecting Wi-Fi...");
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);
}

bool maintainMqtt() {
  if (WiFi.status() != WL_CONNECTED) return false;
  if (mqtt.connected()) {
    mqtt.loop();
    return true;
  }

  unsigned long now = millis();
  if (lastMqttAttemptMs != 0 && now - lastMqttAttemptMs < MQTT_RECONNECT_INTERVAL_MS) {
    return false;
  }
  lastMqttAttemptMs = now;

  const char* user = strlen(MQTT_USER) > 0 ? MQTT_USER : nullptr;
  const char* pass = strlen(MQTT_PASS) > 0 ? MQTT_PASS : nullptr;

  Serial.printf("Connecting to MQTT broker %s:%d...\n", MQTT_BROKER, MQTT_PORT);
  // Last Will & Testament notifies broker immediately if node drops ungracefully
  if (mqtt.connect(DEVICE_ID, user, pass, MQTT_TOPIC_STATUS, 1, true, "offline")) {
    mqtt.publish(MQTT_TOPIC_STATUS, "online", true);
    Serial.println("MQTT connected (LWT armed, status=online)");
    return true;
  }

  Serial.printf("MQTT connect failed (rc=%d)\n", mqtt.state());
  return false;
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

void addReading(
  JsonArray& arr,
  const char* sensorType,
  float value,
  const char* unit,
  bool hasRaw = false,
  long rawValue = 0,
  bool localAlarm = false
) {
  JsonObject item = arr.createNestedObject();
  item["sensor_type"] = sensorType;
  item["value"] = roundf(value * 10.0f) / 10.0f;
  item["unit"] = unit;
  if (hasRaw) {
    item["raw_value"] = rawValue;
  }
#if ENABLE_LOCAL_FALLBACK_ALARM
  item["alarm"] = localAlarm;
#else
  (void)localAlarm;
#endif
}

String buildTelemetryJson() {
  unsigned long sampleStartMs = millis();

  float temperature = dht.readTemperature();
  float humidity = dht.readHumidity();
  bool dhtValid = !isnan(temperature) && !isnan(humidity) &&
                  temperature >= -40.0f && temperature <= 80.0f &&
                  humidity >= 0.0f && humidity <= 100.0f;

  noInterrupts();
  bool vibDetected = vibrationLatched || (digitalRead(VIBRATION_PIN) == LOW);
  vibrationLatched = false;
  interrupts();

  int waterRaw = readWaterMedian5();
  long span = max(1, WATER_WET_RAW - WATER_DRY_RAW);
  float waterPct = constrain(((float)(waterRaw - WATER_DRY_RAW) / (float)span) * 100.0f, 0.0f, 100.0f);

  float battV = readBatteryVolts();
  float battPct = batteryPercentFromVolts(battV);
  unsigned long sampleAgeMs = millis() - sampleStartMs;

  StaticJsonDocument<1024> doc;
  doc["device_id"]     = DEVICE_ID;
  if (strlen(NODE_LABEL) > 0) {
    doc["label"]       = NODE_LABEL;
  }
  doc["rssi_dbm"]      = WiFi.status() == WL_CONNECTED ? WiFi.RSSI() : -100;
  doc["power_mode"]    = ENABLE_DEEP_SLEEP ? "deep_sleep" : (BATTERY_PIN >= 0 ? "battery" : "mains");
  doc["uptime_s"]      = (unsigned long)(millis() / 1000UL);
  doc["sample_age_ms"] = sampleAgeMs;

  char tsBuf[25];
  if (getIsoTimestamp(tsBuf, sizeof(tsBuf))) {
    doc["recorded_at"] = tsBuf;
  }
  if (battV >= 0.0f) {
    doc["battery_v"]   = roundf(battV * 100.0f) / 100.0f;
    doc["battery_pct"] = roundf(battPct * 10.0f) / 10.0f;
  }

  JsonArray readings = doc.createNestedArray("readings");
  if (dhtValid) {
    addReading(readings, "temperature", temperature, "C", false, 0, temperature >= TEMP_ALARM_C);
    addReading(readings, "humidity", humidity, "%", false, 0, humidity >= HUMIDITY_ALARM_PCT);
  }
  addReading(readings, "vibration", vibDetected ? 1.0f : 0.0f, "bool", false, 0, vibDetected);
  addReading(readings, "water_level", waterPct, "%", true, waterRaw, waterPct >= WATER_ALARM_PCT);

  // --- Add expansion sensors below using addReading(...) ---
  // Example (GY-BMP280): addReading(readings, "pressure", pressureHpa, "hPa");
  // Example (HC-SR04):   addReading(readings, "ultrasonic_level", distanceCm, "cm");

  String json;
  serializeJson(doc, json);
  return json;
}

void setup() {
  Serial.begin(115200);
  delay(300);

  dht.begin();
  pinMode(VIBRATION_PIN, INPUT);
  attachInterrupt(digitalPinToInterrupt(VIBRATION_PIN), onVibrationEdge, FALLING);

  if (WATER_POWER_PIN >= 0) {
    pinMode(WATER_POWER_PIN, OUTPUT);
    digitalWrite(WATER_POWER_PIN, LOW);
  }

  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  mqtt.setServer(MQTT_BROKER, MQTT_PORT);
  mqtt.setBufferSize(1024);
  mqtt.setKeepAlive(30);

  initWatchdog();
  Serial.println("Mine Sensor MQTT node booted (watchdog + NTP + LWT enabled).");
}

void loop() {
  esp_task_wdt_reset();

  maintainWiFi();
  bool mqttUp = maintainMqtt();

  if (mqttUp && queueCount > 0) {
    flushOneQueuedBatch();
  }

  unsigned long now = millis();
  if (lastSampleMs == 0 || now - lastSampleMs >= POLL_INTERVAL_MS) {
    lastSampleMs = now;
    String json = buildTelemetryJson();

    if (mqttUp && mqtt.publish(MQTT_TOPIC_TELEMETRY, json.c_str(), false)) {
      Serial.printf("MQTT TX (%u bytes, RSSI %d dBm): %s\n",
                    (unsigned)json.length(), WiFi.RSSI(), json.c_str());
    } else {
      enqueueOfflineBatch(json);
      Serial.printf("Link offline — queued batch (%u/%d)\n",
                    (unsigned)queueCount, OFFLINE_QUEUE_SIZE);
    }

#if ENABLE_DEEP_SLEEP
    if (mqttUp) {
      mqtt.disconnect();
    }
    Serial.printf("Entering deep sleep for %d s...\n", DEEP_SLEEP_SECONDS);
    Serial.flush();
    esp_sleep_enable_timer_wakeup((uint64_t)DEEP_SLEEP_SECONDS * 1000000ULL);
    esp_deep_sleep_start();
#endif
  }

  delay(25);
}
