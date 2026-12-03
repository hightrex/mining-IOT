# System Architecture

Mine Sensor Monitor is a multi-node OT/IIoT telemetry pipeline designed around an extensible sensor schema so new hardware modules can be added with minimal code changes.

## End-to-End Architecture

```mermaid
flowchart LR
  subgraph Edge["Edge Layer (ESP32 Nodes)"]
    S["Sensors\n(DHT11, SW-420, Water ADC,\nBMP280, HC-SR04, Voltage...)"]
    FW["mine_sensor_mqtt.ino\n• 5-sample median filter\n• ISR vibration latch\n• NTP UTC (recorded_at)\n• esp_task_wdt (20s)\n• 12-batch offline ring buffer"]
    S --> FW
  end

  subgraph Transport["Transport & Bridges"]
    MOSQ["Mosquitto MQTT Broker (:1883)\n• mine/+/telemetry\n• mine/+/status (LWT)\n• mine/config/thresholds & mine/+/config (retained)"]
    MBRIDGE["mqtt-bridge.ts\n• Exponential backoff reconnect\n• Keepalive PINGREQ/PINGRESP\n• Forwards LWT offline"]
    SBRIDGE["serial-bridge.ts\n• USB /dev/ttyUSB*\n• JSON or bench text"]
    FW -- "MQTT QoS 0 + QoS 1 LWT" --> MOSQ
    MOSQ -. "Retained config sync" .-> FW
    MOSQ --> MBRIDGE
  end

  subgraph Backend["Next.js Backend (:3000)"]
    INGEST["POST /api/ingest\n(X-API-Key + Zod slug validation)"]
    DEVSTAT["POST /api/devices/status\n(Immediate LWT offline/online)"]
    SWEEP["offlineMonitor.ts\n(15s sweep for HTTP/USB nodes)"]
    DB["SQLite WAL (readings.db)\n• readings • devices\n• events   • settings"]
    BUS["readingBus (EventEmitter)\nSSE /api/readings/stream"]
    ALERTS["alerts.ts\nWebhook / Telegram\n(60s per-sensor cooldown)"]
    MBRIDGE --> INGEST
    MBRIDGE --> DEVSTAT
    SBRIDGE --> INGEST
    FW -. "HTTP fallback (mine_sensor.ino)" .-> INGEST
    INGEST --> DB
    DEVSTAT --> DB
    SWEEP --> DB
    INGEST --> BUS
    DEVSTAT --> BUS
    SWEEP --> BUS
    INGEST --> ALERTS
    DEVSTAT --> ALERTS
    SWEEP --> ALERTS
    CFG["PUT /api/settings/thresholds\n(Per-device overrides, hysteresis, debounce)\n→ mqttPublisher.ts (retained MQTT)"]
    CFG --> DB
    CFG --> BUS
    CFG -. "Retained publish" .-> MOSQ
  end

  subgraph UI["Operator Dashboard (Auth-Gated)"]
    DASH["DashboardOverview\n• FleetPanel (ONLINE / STALE / OFFLINE)\n• Dynamic SensorCards & Recharts\n• Thresholds & Calibration\n• CSV Export & Event Audit Log"]
    BUS -- "Server-Sent Events" --> DASH
  end
```

## Key Reliability & Extensibility Flows

### 1. Node Liveness Detection (Two-Tier)
* **Immediate (MQTT LWT):** `mine_sensor_mqtt.ino` connects to Mosquitto with a retained Last Will & Testament on `mine/<device_id>/status` (`"offline"`). If the ESP32 drops power or Wi-Fi ungracefully, Mosquitto publishes `"offline"` after the keepalive expires, `mqtt-bridge.ts` calls `POST /api/devices/status`, and SQLite/UI immediately mark the node `OFFLINE` and log `device_offline`.
* **Periodic Sweep (HTTP / USB / Seed nodes):** `offlineMonitor.ts` sweeps `devices` every 15 seconds. Nodes silent for `> 60s` (`> 300s` for `deep_sleep` nodes) are transitioned to `offline`, logged as `device_offline`, pushed over SSE, and dispatched to external alert channels.

### 2. Adding a New Sensor Type
1. **Firmware:** Wire the sensor to a safe GPIO (see [bom-and-wiring.md](bom-and-wiring.md)) and append a reading via `addReading(readings, "pressure", hpa, "hPa")` in `firmware/mine_sensor_mqtt/mine_sensor_mqtt.ino`.
2. **Ingest & Storage:** `POST /api/ingest` accepts any lowercase slug matching `^[a-z0-9][a-z0-9_]{1,31}$` and stores it in SQLite immediately.
3. **Dashboard UI:** `DashboardOverview` auto-discovers incoming `sensor_type`s and renders cards, charts, and threshold controls automatically. Optionally add friendly labels, units, and default thresholds in `dashboard/types/sensor.ts` (`SENSOR_REGISTRY`).
