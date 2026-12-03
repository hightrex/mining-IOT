# Firmware (ESP32)

This folder holds the Arduino C++ sketches for the ESP32 sensor nodes, organized into per-sketch directories so both **Arduino CLI** and **Arduino IDE** can compile them directly.

## Sketches

- `mine_sensor_mqtt/mine_sensor_mqtt.ino` — **Recommended MQTT node**: filtered readings (5-sample water median, 3-sample DHT11 median, ISR vibration pulse-count debounce window), hardware watchdog (`esp_task_wdt`), NTP UTC timestamps (`recorded_at`), non-blocking Wi-Fi/MQTT reconnect, persistent **LittleFS** offline ring buffer (RAM fallback), auto-derived MAC `DEVICE_ID` if `""`, two-way retained MQTT config sync, fixed-buffer JSON serialization, and Last Will & Testament (`mine/<id>/status`). Run with Mosquitto + `npm run mqtt-bridge`.
- `mine_sensor/mine_sensor.ino` — **HTTP fallback node**: same filtering, watchdog, and NTP timestamps, posting batched JSON directly to `POST /api/ingest`.
- `temphumidity_vibration_waterlevel/temphumidity_vibration_waterlevel.ino` — Phase 1 bench sketch (Serial-only; compatible with `npm run bridge`).

## Setup & Flashing (`arduino-cli` or Arduino IDE)

1. Copy `secrets.h.example` to `secrets.h` (gitignored) and fill in your Wi-Fi, `MQTT_BROKER` LAN IP, `DEVICE_ID`, `NODE_LABEL`, and `INGEST_API_KEY`.
   *(Each sketch folder links `secrets.h -> ../secrets.h` so you only maintain one file.)*
2. **With `arduino-cli`** (using [flash.sh](flash.sh)):
   ```bash
   # One-time setup (ESP32 core + ArduinoJson, PubSubClient, DHT sensor library)
   ./firmware/flash.sh setup

   # Compile & upload MQTT firmware (auto-detects /dev/ttyUSB0 or pass port)
   ./firmware/flash.sh upload mqtt
   ./firmware/flash.sh monitor
   ```
3. **With Arduino IDE**: install **ArduinoJson** (Benoit Blanchon), **DHT sensor library** (Adafruit), and **PubSubClient** (Nick O'Leary), open `firmware/mine_sensor_mqtt/mine_sensor_mqtt.ino`, and upload at `115200` baud.
