# Mine Sensor Monitor

**Industrial OT/IIoT Monitoring Prototype** — ESP32 edge nodes (MQTT / HTTP / USB Serial) + Next.js TypeScript dashboard + SQLite time-series storage.

Designed to demonstrate reliable embedded telemetry, real-time operator visibility, configurable server-side alarming, and extensible multi-sensor fleet onboarding for mining-industry environments.

---

## Architecture Overview

```mermaid
flowchart LR
  ESP["ESP32 Node\n(mine_sensor_mqtt.ino)\nMedian filter · ISR latch\nWDT (20s) · NTP · Ring buffer"] -- "MQTT QoS 0 + QoS 1 LWT" --> MOSQ["Mosquitto Broker (:1883)"]
  MOSQ --> BRIDGE["mqtt-bridge.ts\nAuto-reconnect · LWT handler"]
  ESP -. "HTTP fallback" .-> API
  BRIDGE --> API["Next.js API (:3000)\n/api/ingest · /api/devices/status\n15s offlineMonitor sweep"]
  API --> DB[("SQLite WAL\nreadings.db")]
  API --> SSE["SSE Stream\n/api/readings/stream"]
  API --> EXT["Webhook / Telegram\nAlerts (60s cooldown)"]
  SSE --> UI["Operator Dashboard\nFleet status · Live cards\nRecharts · Threshold UI"]
```

For detailed diagrams and sensor-addition steps, see [docs/architecture.md](docs/architecture.md).

---

## Key Capabilities

### Firmware / Edge
* **Filtered acquisition:** 5-sample median filter on analog water level (`readWaterMedian5`), 3-sample median filter + bounds check on DHT11, and debounced ISR vibration pulse counting (`VIBRATION_MIN_EDGES`).
* **Resilience:** Hardware Task Watchdog (`esp_task_wdt`, 20s timeout), non-blocking Wi-Fi + MQTT reconnect, NTP UTC timestamping (`recorded_at`), persistent **LittleFS** offline ring buffer (24 batches with RAM fallback), MAC-derived default `DEVICE_ID`, and fixed-buffer JSON serialization.
* **MQTT + LWT:** [firmware/mine_sensor_mqtt/mine_sensor_mqtt.ino](firmware/mine_sensor_mqtt/mine_sensor_mqtt.ino) arms a Last Will & Testament (`mine/<device_id>/status` → `"offline"`) for immediate disconnect detection alongside [firmware/mine_sensor/mine_sensor.ino](firmware/mine_sensor/mine_sensor.ino) (HTTP) and [firmware/temphumidity_vibration_waterlevel/temphumidity_vibration_waterlevel.ino](firmware/temphumidity_vibration_waterlevel/temphumidity_vibration_waterlevel.ino) (USB Serial).

### Backend & Storage
* **Time-series logging:** SQLite in WAL mode (`readings`, `devices`, `events`, `settings` tables) with time-window queries (`15m`–`7d` + smart spike-preserving downsampling), automated retention pruning (`RETENTION_DAYS`), and CSV export (`/api/readings?format=csv`).
* **Dynamic sensor schema:** `POST /api/ingest` accepts any valid `sensor_type` slug (`^[a-z0-9][a-z0-9_]{1,31}$`); known and expansion sensors are defined in `dashboard/types/sensor.ts` (`SENSOR_REGISTRY`).
* **Alerting & liveness:** Server-authoritative threshold rules (`>=`, `<=`, `==`) with hysteresis deadbands, consecutive-sample debounce, and per-device overrides editable live in the UI (and published to retained MQTT config topics `mine/config/thresholds` and `mine/<device_id>/config`), immediate MQTT LWT offline detection, a 15-second periodic offline sweep (`offlineMonitor.ts`), and optional Webhook/Telegram dispatch.

### Dashboard
* **Fleet & sensor visibility:** Live SSE updates, per-node `ONLINE` / `STALE` / `OFFLINE` badges with last-seen age, RSSI, battery/power mode, RTT, and per-node filtering.
* **Charts & operations:** Recharts history plots with threshold reference lines and 5-point moving average toggle, alarm acknowledgment banner, audit event log, and live threshold configuration.

---

## Core & Expansion Sensors

| Sensor | `sensor_type` | Mining Use Case |
|--------|---------------|-----------------|
| DHT11 | `temperature`, `humidity` | Control room / electrical cabinet thermal & condensation monitoring |
| SW-420 Vibration Switch | `vibration` | Conveyor, pump, or motor abnormal vibration / bearing wear trigger |
| Water Level Probe | `water_level` | Sump or tank flood monitoring and pump control |
| Expansion Kit (GY-BMP280, HC-SR04, Voltage, Soil, Hall, etc.) | `pressure`, `ultrasonic_level`, `voltage`, `soil_moisture`, `rpm`, … | Auto-discovered by dashboard via `SENSOR_REGISTRY` & generic slug ingest |

See [docs/bom-and-wiring.md](docs/bom-and-wiring.md) for the full Bill of Materials, GPIO allocation rules, and 5 V → 3.3 V level-shifting notes.

---

## Quick Start

```bash
# 1. Configure dashboard secrets
cd dashboard
cp .env.example .env.local
npm install

# 2. Run dashboard + simulated 2-node fleet (no hardware required)
npm run dev
# In a second terminal:
npm run seed -- --fleet
```

For real ESP32 hardware over **MQTT + Mosquitto**, **Wi-Fi HTTP**, **USB Serial**, **Fedora Podman / Docker Compose** (`podman-compose -f compose.yml up -d --build`), or **systemd** deployment, follow [docs/deployment.md](docs/deployment.md).

---

## Documentation Index

### Engineering & Operations
| Document | Covers |
|----------|--------|
| [docs/architecture.md](docs/architecture.md) | System architecture diagram, liveness detection, and how to add new sensors |
| [docs/bom-and-wiring.md](docs/bom-and-wiring.md) | Bill of Materials, ESP32 pin budget, and expansion sensor wiring rules |
| [docs/mine-limitations.md](docs/mine-limitations.md) | Known prototype limitations vs. real underground/surface mine requirements (ATEX/IECEx, IP67, 4–20 mA, IEC 62443) |
| [docs/deployment.md](docs/deployment.md) | Environment setup, local dev, Mosquitto MQTT + bridge setup, and `systemd` deployment |
| [firmware/README.md](firmware/README.md) | Arduino libraries and flashing instructions |

### Step-by-Step Hardware Learning Guides
| Order | Guide |
|-------|-------|
| 0 | [docs/00-learning-path.md](docs/00-learning-path.md) |
| 1 | [docs/01-hardware-setup.md](docs/01-hardware-setup.md) |
| 2 | [docs/02-phase1-bench.md](docs/02-phase1-bench.md) |
| 3 | [docs/03-phase2-backend.md](docs/03-phase2-backend.md) |
| 4 | [docs/05-phase4-connect.md](docs/05-phase4-connect.md) |
| Ref | [docs/wiring-map.md](docs/wiring-map.md) · [docs/glossary.md](docs/glossary.md) · [docs/troubleshooting.md](docs/troubleshooting.md) |
