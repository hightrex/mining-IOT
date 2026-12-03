/*
 * mine_sensor_mqtt.ino
 * --------------------
 * Production MQTT ESP32 telemetry node for Mine Sensor Monitor.
 *
 * Features:
 * - Filtered sensor acquisition (5-sample water median, 3-sample DHT11 median,
 *   ISR vibration pulse-count debounce window)
 * - Hardware Task Watchdog (esp_task_wdt) auto-reset on lockup
 * - NTP UTC ISO-8601 timestamping (recorded_at) for accurate event & offline-buffer timing
 * - Non-blocking Wi-Fi + MQTT auto-reconnect with Last Will & Testament (mine/<id>/status)
 * - Persistent LittleFS offline ring buffer (survives WDT resets & power cycles; RAM fallback)
 * - Auto-derived MAC-based device_id when DEVICE_ID is empty
 * - Two-way retained MQTT config sync + fixed-buffer JSON serialization (no String heap churn)
 *
 * Libraries required in Arduino IDE:
 * - ArduinoJson (by Benoit Blanchon)
 * - PubSubClient (by Nick O'Leary)
 * - DHT sensor library (by Adafruit)
 */

// Set to 1 to connect over MQTTS (TLS 1.2/1.3, port 8883) with MQTT_CA_CERT in secrets.h
#define ENABLE_MQTT_TLS 0

#include <WiFi.h>
#if ENABLE_MQTT_TLS
  #include <WiFiClientSecure.h>
#endif
#include <PubSubClient.h>
#include <ArduinoJson.h>
#include <LittleFS.h>
#include <time.h>
#include <esp_task_wdt.h>
#include <esp_idf_version.h>
#include <esp_timer.h>
#include "DHT.h"
#include "secrets.h"

// ---------- Optional secrets.h fallbacks (keeps older secrets.h compiling) ----------
#ifndef DEVICE_ID
  #define DEVICE_ID ""
#endif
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
#define OFFLINE_QUEUE_SIZE 24
#define RAM_FALLBACK_QUEUE_SIZE 12
#define TELEMETRY_BUF_SIZE 1024
#define ENABLE_DEEP_SLEEP 0
#define DEEP_SLEEP_SECONDS 60

// NTP servers for UTC timestamps (recorded_at)
#define NTP_SERVER_1 "pool.ntp.org"
#define NTP_SERVER_2 "time.nist.gov"

// Calibration & Noise Filtering
#define WATER_DRY_RAW 0
#define WATER_WET_RAW 2800
// Minimum SW-420 debounced edges per 5 s window to flag vibration (1 = single knock, 2+ = sustained)
#define VIBRATION_MIN_EDGES 2
#define VIBRATION_DEBOUNCE_US 20000LL

// 0 = server/dashboard thresholds are authoritative (recommended)
// 1 = also flag local fallback alarms on the edge node
#define ENABLE_LOCAL_FALLBACK_ALARM 0
#define TEMP_ALARM_C 45.0f
#define HUMIDITY_ALARM_PCT 85.0f
#define WATER_ALARM_PCT 40.0f

// Global config topic is static; per-device topics are populated in initDeviceIdentity()
#define MQTT_TOPIC_CONFIG_GLOBAL "mine/config/thresholds"
char deviceIdBuf[32];
char topicTelemetry[80];
char topicStatus[80];
char topicConfigDevice[80];

struct EdgeRule {
  bool enabled;
  char op[4];       // "gte", "lte", "eq"
  float value;
  float hysteresis;
  uint8_t debounce;
  bool inAlarm;
  uint8_t breachStreak;
};

EdgeRule globalRules[4] = {
  {true, "gte", TEMP_ALARM_C, 0.0f, 1, false, 0},       // 0: temperature
  {true, "gte", HUMIDITY_ALARM_PCT, 0.0f, 1, false, 0}, // 1: humidity
  {true, "eq",  1.0f, 0.0f, 1, false, 0},               // 2: vibration
  {true, "gte", WATER_ALARM_PCT, 0.0f, 1, false, 0},    // 3: water_level
};
EdgeRule activeRules[4] = {
  globalRules[0],
  globalRules[1],
  globalRules[2],
  globalRules[3],
};
bool hasDeviceConfigOverride = false;

DHT dht(DHTPIN, DHTTYPE);
#if ENABLE_MQTT_TLS
WiFiClientSecure wifiClient;
#else
WiFiClient wifiClient;
#endif
PubSubClient mqtt(wifiClient);

volatile uint32_t vibrationEdgeCount = 0;
volatile int64_t lastVibrationUs = 0;
portMUX_TYPE vibMux = portMUX_INITIALIZER_UNLOCKED;
bool ntpConfigured = false;
unsigned long lastSampleMs = 0;
unsigned long lastMqttAttemptMs = 0;
unsigned long lastWifiAttemptMs = 0;

// 3-sample rolling median filter state for DHT11
float dhtTempBuf[3] = {0.0f, 0.0f, 0.0f};
float dhtHumBuf[3]  = {0.0f, 0.0f, 0.0f};
uint8_t dhtValidSamples = 0;
uint8_t dhtWriteIdx = 0;

// Persistent LittleFS offline ring buffer (with fixed-buffer RAM fallback)
struct QueueMeta {
  uint32_t magic;
  uint16_t head;
  uint16_t count;
};
const uint32_t QUEUE_META_MAGIC = 0x4D494E45UL; // "MINE"
bool fsReady = false;
uint16_t queueHead = 0;
uint16_t queueCount = 0;
char ramQueue[RAM_FALLBACK_QUEUE_SIZE][TELEMETRY_BUF_SIZE];
char txBuf[TELEMETRY_BUF_SIZE];

void IRAM_ATTR onVibrationEdge() {
  int64_t nowUs = esp_timer_get_time();
  portENTER_CRITICAL_ISR(&vibMux);
  if (nowUs - lastVibrationUs >= VIBRATION_DEBOUNCE_US) {
    vibrationEdgeCount++;
    lastVibrationUs = nowUs;
  }
  portEXIT_CRITICAL_ISR(&vibMux);
}

void initDeviceIdentity() {
  if (strlen(DEVICE_ID) > 0) {
    strncpy(deviceIdBuf, DEVICE_ID, sizeof(deviceIdBuf) - 1);
    deviceIdBuf[sizeof(deviceIdBuf) - 1] = '\0';
  } else {
    uint64_t mac = ESP.getEfuseMac();
    snprintf(
      deviceIdBuf,
      sizeof(deviceIdBuf),
      "esp32-%02x%02x%02x",
      (unsigned)((mac >> 24) & 0xFF),
      (unsigned)((mac >> 32) & 0xFF),
      (unsigned)((mac >> 40) & 0xFF)
    );
  }
  snprintf(topicTelemetry, sizeof(topicTelemetry), "mine/%s/telemetry", deviceIdBuf);
  snprintf(topicStatus, sizeof(topicStatus), "mine/%s/status", deviceIdBuf);
  snprintf(topicConfigDevice, sizeof(topicConfigDevice), "mine/%s/config", deviceIdBuf);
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

void saveQueueMeta() {
  if (!fsReady) return;
  QueueMeta meta = {QUEUE_META_MAGIC, queueHead, queueCount};
  File f = LittleFS.open("/q_meta.bin", FILE_WRITE);
  if (f) {
    f.write((const uint8_t*)&meta, sizeof(meta));
    f.close();
  }
}

void initOfflineQueue() {
  fsReady = LittleFS.begin(true);
  if (!fsReady) {
    Serial.println("LittleFS mount failed — using volatile RAM ring buffer.");
    queueHead = 0;
    queueCount = 0;
    return;
  }

  File f = LittleFS.open("/q_meta.bin", FILE_READ);
  if (f && f.size() == sizeof(QueueMeta)) {
    QueueMeta meta;
    if (f.read((uint8_t*)&meta, sizeof(meta)) == sizeof(meta) &&
        meta.magic == QUEUE_META_MAGIC &&
        meta.head < OFFLINE_QUEUE_SIZE &&
        meta.count <= OFFLINE_QUEUE_SIZE) {
      queueHead = meta.head;
      queueCount = meta.count;
      f.close();
      Serial.printf("LittleFS offline queue mounted (%u persisted batches).\n", (unsigned)queueCount);
      return;
    }
  }
  if (f) f.close();
  queueHead = 0;
  queueCount = 0;
  saveQueueMeta();
  Serial.println("LittleFS offline queue initialized (0 batches).");
}

void enqueueOfflineBatch(const char* json, size_t len) {
  if (len == 0 || len >= TELEMETRY_BUF_SIZE) return;

  if (!fsReady) {
    if (queueCount == RAM_FALLBACK_QUEUE_SIZE) {
      queueHead = (queueHead + 1) % RAM_FALLBACK_QUEUE_SIZE;
      queueCount--;
    }
    uint16_t tail = (queueHead + queueCount) % RAM_FALLBACK_QUEUE_SIZE;
    memcpy(ramQueue[tail], json, len + 1);
    queueCount++;
    return;
  }

  bool droppingOldest = (queueCount == OFFLINE_QUEUE_SIZE);
  uint16_t tail = droppingOldest
    ? queueHead
    : (queueHead + queueCount) % OFFLINE_QUEUE_SIZE;
  char pathBuf[24];
  snprintf(pathBuf, sizeof(pathBuf), "/q_%u.json", (unsigned)tail);
  File f = LittleFS.open(pathBuf, FILE_WRITE);
  if (!f) return;
  size_t written = f.write((const uint8_t*)json, len);
  f.close();
  if (written != len) {
    LittleFS.remove(pathBuf);
    return;
  }

  if (droppingOldest) {
    queueHead = (queueHead + 1) % OFFLINE_QUEUE_SIZE;
  } else {
    queueCount++;
  }
  saveQueueMeta();
}

bool flushOneQueuedBatch() {
  if (queueCount == 0 || !mqtt.connected()) return false;

  if (!fsReady) {
    if (mqtt.publish(topicTelemetry, ramQueue[queueHead], false)) {
      queueHead = (queueHead + 1) % RAM_FALLBACK_QUEUE_SIZE;
      queueCount--;
      Serial.printf("Flushed RAM queued batch (%u remaining)\n", (unsigned)queueCount);
      return true;
    }
    return false;
  }

  char pathBuf[24];
  snprintf(pathBuf, sizeof(pathBuf), "/q_%u.json", (unsigned)queueHead);
  File f = LittleFS.open(pathBuf, FILE_READ);
  if (!f) {
    // Missing slot file — advance past it so queue doesn't stall
    queueHead = (queueHead + 1) % OFFLINE_QUEUE_SIZE;
    queueCount--;
    saveQueueMeta();
    return false;
  }

  size_t len = f.readBytes(txBuf, sizeof(txBuf) - 1);
  txBuf[len] = '\0';
  f.close();

  uint16_t bufCap = mqtt.getBufferSize();
  size_t maxPayload = bufCap > 64 ? (size_t)(bufCap - 64) : 0;
  if (len == 0 || len >= TELEMETRY_BUF_SIZE || len > maxPayload) {
    Serial.printf("Discarding corrupt/oversized queued batch %s (%u bytes)\n", pathBuf, (unsigned)len);
    LittleFS.remove(pathBuf);
    queueHead = (queueHead + 1) % OFFLINE_QUEUE_SIZE;
    queueCount--;
    saveQueueMeta();
    return false;
  }

  if (mqtt.publish(topicTelemetry, txBuf, false)) {
    LittleFS.remove(pathBuf);
    queueHead = (queueHead + 1) % OFFLINE_QUEUE_SIZE;
    queueCount--;
    saveQueueMeta();
    Serial.printf("Flushed LittleFS queued batch (%u remaining)\n", (unsigned)queueCount);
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

void applyRuleFromJson(JsonObjectConst rulesObj, EdgeRule target[4]) {
  const char* keys[4] = {"temperature", "humidity", "vibration", "water_level"};
  for (int i = 0; i < 4; i++) {
    JsonObjectConst r = rulesObj[keys[i]];
    if (r.isNull()) continue;
    target[i].enabled = r["enabled"] | target[i].enabled;
    if (r["op"].is<const char*>()) {
      const char* op = r["op"].as<const char*>();
      if (strcmp(op, "gte") == 0 || strcmp(op, "lte") == 0 || strcmp(op, "eq") == 0) {
        strncpy(target[i].op, op, sizeof(target[i].op) - 1);
        target[i].op[sizeof(target[i].op) - 1] = '\0';
      }
    }
    target[i].value = r["value"] | target[i].value;
    float hyst = r["hysteresis"] | target[i].hysteresis;
    target[i].hysteresis = hyst >= 0.0f ? hyst : 0.0f;
    int deb = r["debounce"] | (int)target[i].debounce;
    target[i].debounce = (uint8_t)constrain(deb, 1, 20);
  }
}

void copyRulesPreserveState(const EdgeRule src[4], EdgeRule dst[4]) {
  for (int i = 0; i < 4; i++) {
    bool prevAlarm = dst[i].inAlarm;
    uint8_t prevStreak = dst[i].breachStreak;
    dst[i] = src[i];
    dst[i].inAlarm = prevAlarm;
    dst[i].breachStreak = prevStreak;
  }
}

bool isRuleBreaching(const EdgeRule& rule, float val) {
  if (strcmp(rule.op, "lte") == 0) return val <= rule.value;
  if (strcmp(rule.op, "eq") == 0) return fabsf(val - rule.value) < 0.01f;
  return val >= rule.value;
}

bool isRuleClearing(const EdgeRule& rule, float val) {
  float hyst = rule.hysteresis > 0.0f ? rule.hysteresis : 0.0f;
  if (strcmp(rule.op, "lte") == 0) return val > (rule.value + hyst);
  if (strcmp(rule.op, "eq") == 0) return fabsf(val - rule.value) >= 0.01f;
  return val < (rule.value - hyst);
}

bool evaluateLocalRule(EdgeRule& rule, float val) {
  if (!rule.enabled) {
    rule.inAlarm = false;
    rule.breachStreak = 0;
    return false;
  }

  if (rule.inAlarm) {
    if (isRuleClearing(rule, val)) {
      rule.inAlarm = false;
      rule.breachStreak = 0;
    }
    return rule.inAlarm;
  }

  if (isRuleBreaching(rule, val)) {
    if (rule.breachStreak < rule.debounce) {
      rule.breachStreak++;
    }
    if (rule.breachStreak >= rule.debounce) {
      rule.inAlarm = true;
    }
  } else {
    rule.breachStreak = 0;
  }
  return rule.inAlarm;
}

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
  bool isDeviceTopic = strcmp(topic, topicConfigDevice) == 0;
  bool isGlobalTopic = strcmp(topic, MQTT_TOPIC_CONFIG_GLOBAL) == 0;
  if (!isDeviceTopic && !isGlobalTopic) return;

  if (isDeviceTopic && length == 0) {
    // Empty retained payload clears the per-device override -> revert to global rules
    hasDeviceConfigOverride = false;
    copyRulesPreserveState(globalRules, activeRules);
    Serial.println("[MQTT Config] Device override cleared; reverted to global rules.");
    return;
  }

  StaticJsonDocument<2048> cfgDoc;
  DeserializationError err = deserializeJson(cfgDoc, payload, length);
  if (err) {
    Serial.printf("[MQTT Config] JSON parse error (%s): %s\n", topic, err.c_str());
    return;
  }

  JsonObjectConst rulesObj = cfgDoc["rules"];
  if (rulesObj.isNull()) return;

  if (isGlobalTopic) {
    applyRuleFromJson(rulesObj, globalRules);
    if (!hasDeviceConfigOverride) {
      copyRulesPreserveState(globalRules, activeRules);
      Serial.println("[MQTT Config] Applied global threshold rules.");
    }
  } else if (isDeviceTopic) {
    hasDeviceConfigOverride = true;
    applyRuleFromJson(rulesObj, activeRules);
    Serial.println("[MQTT Config] Applied device-specific threshold override.");
  }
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
  if (mqtt.connect(deviceIdBuf, user, pass, topicStatus, 1, true, "offline")) {
    mqtt.publish(topicStatus, "online", true);
    mqtt.subscribe(MQTT_TOPIC_CONFIG_GLOBAL);
    mqtt.subscribe(topicConfigDevice);
    Serial.println("MQTT connected (LWT armed, status=online, config topics subscribed)");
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

float median3(float a, float b, float c) {
  if ((a <= b && b <= c) || (c <= b && b <= a)) return b;
  if ((b <= a && a <= c) || (c <= a && a <= b)) return a;
  return c;
}

size_t buildTelemetryJson(char* outBuf, size_t outSize) {
  unsigned long sampleStartMs = millis();

  float rawTemp = dht.readTemperature();
  float rawHum  = dht.readHumidity();
  bool dhtRawOk = !isnan(rawTemp) && !isnan(rawHum) &&
                  rawTemp >= -40.0f && rawTemp <= 80.0f &&
                  rawHum >= 0.0f && rawHum <= 100.0f;

  float temperature = 0.0f;
  float humidity = 0.0f;
  bool dhtValid = false;
  if (dhtRawOk) {
    dhtTempBuf[dhtWriteIdx] = rawTemp;
    dhtHumBuf[dhtWriteIdx] = rawHum;
    dhtWriteIdx = (dhtWriteIdx + 1) % 3;
    if (dhtValidSamples < 3) dhtValidSamples++;

    if (dhtValidSamples == 3) {
      temperature = median3(dhtTempBuf[0], dhtTempBuf[1], dhtTempBuf[2]);
      humidity    = median3(dhtHumBuf[0], dhtHumBuf[1], dhtHumBuf[2]);
    } else if (dhtValidSamples == 2) {
      temperature = (dhtTempBuf[0] + dhtTempBuf[1]) * 0.5f;
      humidity    = (dhtHumBuf[0] + dhtHumBuf[1]) * 0.5f;
    } else {
      temperature = rawTemp;
      humidity = rawHum;
    }
    dhtValid = true;
  }

  portENTER_CRITICAL(&vibMux);
  uint32_t edgeCount = vibrationEdgeCount;
  vibrationEdgeCount = 0;
  portEXIT_CRITICAL(&vibMux);
  bool pinActive = (digitalRead(VIBRATION_PIN) == LOW);
  bool vibDetected = (edgeCount >= VIBRATION_MIN_EDGES) || pinActive;

  int waterRaw = readWaterMedian5();
  long span = max(1, WATER_WET_RAW - WATER_DRY_RAW);
  float waterPct = constrain(((float)(waterRaw - WATER_DRY_RAW) / (float)span) * 100.0f, 0.0f, 100.0f);

  float battV = readBatteryVolts();
  float battPct = batteryPercentFromVolts(battV);
  unsigned long sampleAgeMs = millis() - sampleStartMs;

  StaticJsonDocument<1024> doc;
  doc["device_id"]     = deviceIdBuf;
  if (strlen(NODE_LABEL) > 0) {
    doc["label"]       = NODE_LABEL;
  }
  doc["rssi_dbm"]      = WiFi.status() == WL_CONNECTED ? WiFi.RSSI() : -100;
  doc["power_mode"]    = ENABLE_DEEP_SLEEP ? "deep_sleep" : (BATTERY_PIN >= 0 ? "battery" : "mains");
  doc["uptime_s"]      = (unsigned long long)(esp_timer_get_time() / 1000000ULL);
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
    addReading(readings, "temperature", temperature, "C", false, 0, evaluateLocalRule(activeRules[0], temperature));
    addReading(readings, "humidity", humidity, "%", false, 0, evaluateLocalRule(activeRules[1], humidity));
  }
  addReading(readings, "vibration", vibDetected ? 1.0f : 0.0f, "bool", true, (long)edgeCount, evaluateLocalRule(activeRules[2], vibDetected ? 1.0f : 0.0f));
  addReading(readings, "water_level", waterPct, "%", true, waterRaw, evaluateLocalRule(activeRules[3], waterPct));

  // --- Add expansion sensors below using addReading(...) ---
  // Example (GY-BMP280): addReading(readings, "pressure", pressureHpa, "hPa");
  // Example (HC-SR04):   addReading(readings, "ultrasonic_level", distanceCm, "cm");

  if (doc.overflowed()) {
    Serial.println("Telemetry JSON document overflowed — dropping batch");
    return 0;
  }
  size_t written = serializeJson(doc, outBuf, outSize);
  return written < outSize ? written : 0;
}

#if ENABLE_DEEP_SLEEP
bool waitForLinkDeepSleep(unsigned long maxWaitMs = 12000UL) {
  unsigned long startMs = millis();
  while (millis() - startMs < maxWaitMs) {
    esp_task_wdt_reset();
    maintainWiFi();
    if (maintainMqtt()) {
      return true;
    }
    delay(100);
  }
  return mqtt.connected();
}
#endif

void setup() {
  Serial.begin(115200);
  delay(300);

  initDeviceIdentity();
  initOfflineQueue();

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

#if ENABLE_MQTT_TLS
  #ifdef MQTT_CA_CERT
  wifiClient.setCACert(MQTT_CA_CERT);
  #endif
  #ifdef MQTT_CLIENT_CERT
  wifiClient.setCertificate(MQTT_CLIENT_CERT);
  #endif
  #ifdef MQTT_CLIENT_KEY
  wifiClient.setPrivateKey(MQTT_CLIENT_KEY);
  #endif
#endif

  mqtt.setServer(MQTT_BROKER, MQTT_PORT);
  mqtt.setBufferSize(2048);
  mqtt.setKeepAlive(30);
  mqtt.setCallback(onMqttMessage);

  initWatchdog();
  Serial.printf("Mine Sensor MQTT node '%s' booted (LittleFS + WDT + NTP + LWT).\n", deviceIdBuf);
}

void loop() {
  esp_task_wdt_reset();

#if ENABLE_DEEP_SLEEP
  bool mqttUp = waitForLinkDeepSleep();
  while (mqttUp && queueCount > 0) {
    esp_task_wdt_reset();
    if (!flushOneQueuedBatch()) break;
    mqtt.loop();
  }
  size_t len = buildTelemetryJson(txBuf, sizeof(txBuf));
  if (len > 0 && len < sizeof(txBuf)) {
    if (queueCount == 0 && mqttUp && mqtt.publish(topicTelemetry, txBuf, false)) {
      Serial.printf("MQTT TX (%u bytes, RSSI %d dBm): %s\n",
                    (unsigned)len, WiFi.RSSI(), txBuf);
    } else {
      enqueueOfflineBatch(txBuf, len);
      Serial.printf("Deep sleep backlog queued (%u/%d)\n",
                    (unsigned)queueCount, fsReady ? OFFLINE_QUEUE_SIZE : RAM_FALLBACK_QUEUE_SIZE);
    }
  }
  if (mqtt.connected()) {
    mqtt.loop();
    wifiClient.flush();
    delay(150);
    mqtt.disconnect();
    delay(50);
  }
  Serial.printf("Entering deep sleep for %d s...\n", DEEP_SLEEP_SECONDS);
  Serial.flush();
  esp_sleep_enable_timer_wakeup((uint64_t)DEEP_SLEEP_SECONDS * 1000000ULL);
  esp_deep_sleep_start();
#else
  maintainWiFi();
  bool mqttUp = maintainMqtt();

  if (mqttUp && queueCount > 0) {
    flushOneQueuedBatch();
  }

  unsigned long now = millis();
  if (lastSampleMs == 0 || now - lastSampleMs >= POLL_INTERVAL_MS) {
    lastSampleMs = now;
    size_t len = buildTelemetryJson(txBuf, sizeof(txBuf));

    // Preserve strict FIFO chronology when draining buffered offline batches.
    if (len > 0 && len < sizeof(txBuf)) {
      if (queueCount == 0 && mqttUp && mqtt.publish(topicTelemetry, txBuf, false)) {
        Serial.printf("MQTT TX (%u bytes, RSSI %d dBm): %s\n",
                      (unsigned)len, WiFi.RSSI(), txBuf);
      } else {
        enqueueOfflineBatch(txBuf, len);
        Serial.printf("%s — queued batch (%u/%d)\n",
                      queueCount > 0 && mqttUp ? "Draining backlog" : "Link offline",
                      (unsigned)queueCount, fsReady ? OFFLINE_QUEUE_SIZE : RAM_FALLBACK_QUEUE_SIZE);
      }
    }
  }

  delay(25);
#endif
}
