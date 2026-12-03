# Firmware (ESP32)

This folder holds the Arduino C++ sketches for the ESP32 sensor nodes.

## Sketches

- `mine_sensor_mqtt.ino` — **Recommended MQTT node**: filtered readings (5-sample water median, DHT bounds check, interrupt-latched vibration), hardware watchdog (`esp_task_wdt`), NTP UTC timestamps (`recorded_at`), non-blocking Wi-Fi/MQTT reconnect, offline ring buffer, and Last Will & Testament (`mine/<id>/status`). Run with Mosquitto + `npm run mqtt-bridge`.
- `mine_sensor.ino` — **HTTP fallback node**: same filtering, watchdog, and NTP timestamps, posting batched JSON directly to `POST /api/ingest`.
- `temphumidity_vibration_waterlevel.ino` — Phase 1 bench sketch (Serial-only; compatible with `npm run bridge`).

## Setup

1. Copy `secrets.h.example` to `secrets.h` (gitignored) and fill in your Wi-Fi, broker/API IP, `DEVICE_ID`, and `INGEST_API_KEY`.
2. In Arduino IDE, install:
   - **ArduinoJson** (by Benoit Blanchon)
   - **DHT sensor library** (by Adafruit)
   - **PubSubClient** (by Nick O'Leary, for `mine_sensor_mqtt.ino`)
3. Open the sketch inside Arduino IDE (if Arduino IDE prompts to create a matching folder for the `.ino`, confirm and keep `secrets.h` in that folder) and upload at `115200` baud.
