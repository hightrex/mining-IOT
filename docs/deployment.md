# How to Run & Deploy

## 1. Prerequisites

* **Node.js 18+** (tested on Node 22) and `npm`
* **C++ build tools** (only if `better-sqlite3` compiles from source; on Fedora: `sudo dnf install gcc-c++ make python3`)
* **Mosquitto MQTT broker** (for MQTT mode; on Fedora: `sudo dnf install mosquitto`, on Ubuntu/Debian: `sudo apt install mosquitto`)
* **Arduino CLI** (`./firmware/flash.sh setup`) or **Arduino IDE 2.x** with ESP32 board support and libraries:
  * `ArduinoJson` (by Benoit Blanchon)
  * `DHT sensor library` (by Adafruit)
  * `PubSubClient` (by Nick O'Leary — for `mine_sensor_mqtt.ino`)

---

## 2. Configure Environment & Secrets

### Dashboard (`dashboard/.env.local`)

```bash
cd dashboard
cp .env.example .env.local
```

Edit `dashboard/.env.local`:
* `INGEST_API_KEY`: long random shared secret (must match `firmware/secrets.h`)
* `DASHBOARD_USER` / `DASHBOARD_PASS`: login credentials for the operator UI
* `SESSION_SECRET`: random HMAC signing secret for session cookies
* Optional external alerts: `ALERT_WEBHOOK_URL` (e.g., `https://ntfy.sh/<topic>` or Slack/Discord webhook) or `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`

### Firmware (`firmware/secrets.h`)

```bash
cp firmware/secrets.h.example firmware/secrets.h
```

Fill in `WIFI_SSID`, `WIFI_PASSWORD`, `MQTT_BROKER` (your host's LAN IP via `hostname -I`), `DEVICE_ID`, `NODE_LABEL`, and `INGEST_API_KEY`.

---

## 3. Running Locally

Install dependencies once:

```bash
cd dashboard
npm install
```

### Option A — Demo / Simulation Mode (No Hardware Required)

Terminal 1 (Dashboard):
```bash
cd dashboard
npm run dev
```

Terminal 2 (Simulated 2-node fleet):
```bash
cd dashboard
npm run seed -- --fleet
```

Open `http://localhost:3000` and sign in with `DASHBOARD_USER` / `DASHBOARD_PASS`.

### Option B — Recommended Production Path (ESP32 MQTT + Mosquitto + Bridge)

1. Start Mosquitto on your host (ensure LAN clients can connect on port `1883` with authentication and ACLs enabled):
   ```bash
   # Create password file for dashboard, mqtt-bridge, and each ESP32 <device_id>
   sudo mosquitto_passwd -c -b /etc/mosquitto/passwd dashboard "<dashboard-mqtt-pass>"
   sudo mosquitto_passwd -b /etc/mosquitto/passwd mqtt-bridge "<bridge-mqtt-pass>"
   sudo mosquitto_passwd -b /etc/mosquitto/passwd esp32-mine-01 "<node-mqtt-pass>"

   # Copy mosquitto/mosquitto.conf and mosquitto/acl (adjusting paths to /etc/mosquitto/)
   sudo systemctl enable --now mosquitto
   sudo firewall-cmd --add-port=1883/tcp --permanent && sudo firewall-cmd --reload
   ```
   Ensure `MQTT_USERNAME`/`MQTT_PASSWORD` (for `dashboard`), `MQTT_BRIDGE_USERNAME`/`MQTT_BRIDGE_PASSWORD` (for `mqtt-bridge`) in `dashboard/.env.local`, and `MQTT_USER`/`MQTT_PASS` in `firmware/secrets.h` match the generated accounts.
2. Flash `firmware/mine_sensor_mqtt/mine_sensor_mqtt.ino` to your ESP32 (`./firmware/flash.sh upload mqtt`, or via Arduino IDE).
3. Terminal 1 — start the dashboard (`npm run dev` or production `npm run build && npm start`):
   ```bash
   cd dashboard
   npm run dev
   ```
4. Terminal 2 — start the MQTT bridge:
   ```bash
   cd dashboard
   npm run mqtt-bridge
   ```
   *(Optional env vars: `MQTT_HOST`, `MQTT_PORT`, `MQTT_USERNAME`, `MQTT_PASSWORD`, `INGEST_URL`.)*

### Option C — Direct Wi-Fi HTTP (`mine_sensor.ino`) or USB Serial (`npm run bridge`)

* **Wi-Fi HTTP:** Open port `3000/tcp` on your host firewall and flash `firmware/mine_sensor/mine_sensor.ino` (`./firmware/flash.sh upload http`).
* **USB Serial:** Flash `firmware/temphumidity_vibration_waterlevel/temphumidity_vibration_waterlevel.ino` (`./firmware/flash.sh upload bench`), close Serial Monitor, and run `npm run bridge` inside `dashboard/`.

### Useful Maintenance Commands

```bash
cd dashboard
npm run db:reset -- --seed   # Remove simulated sim-* rows only
npm run db:reset             # Clear all readings, devices, and events
```

---

## 4. Production Deployment (Linux Host / Raspberry Pi)

1. Build the production Next.js bundle:
   ```bash
   cd dashboard
   npm ci
   npm run build
   ```
2. Run Next.js (`npm start`) and the MQTT bridge (`npm run mqtt-bridge`) as managed `systemd` services:

   ```ini
   # /etc/systemd/system/mine-dashboard.service
   [Unit]
   Description=Mine Sensor Monitor Dashboard
   After=network.target

   [Service]
   WorkingDirectory=/opt/mine-sensor-monitor/dashboard
   ExecStart=/usr/bin/npm start
   Restart=always
   Environment=NODE_ENV=production

   [Install]
   WantedBy=multi-user.target
   ```

   ```ini
   # /etc/systemd/system/mine-mqtt-bridge.service
   [Unit]
   Description=Mine Sensor Monitor MQTT Bridge
   After=network.target mosquitto.service mine-dashboard.service

   [Service]
   WorkingDirectory=/opt/mine-sensor-monitor/dashboard
   ExecStart=/usr/bin/npm run mqtt-bridge
   Restart=always

   [Install]
   WantedBy=multi-user.target
   ```

3. Place **Caddy** or **Nginx** in front of `localhost:3000` for HTTPS/TLS termination (required so dashboard session cookies and SSE streams are encrypted on shared networks). Forward `X-Forwarded-Proto: https` (or set `FORCE_SECURE_COOKIE=1` in `dashboard/.env.local`) so `mom_session` is issued with the `Secure` attribute.

---

## 5. Containerized Stack (Fedora Podman / Docker Compose)

The repository includes [compose.yml](../compose.yml), [dashboard/Containerfile](../dashboard/Containerfile), and [mosquitto/mosquitto.conf](../mosquitto/mosquitto.conf) to run **Mosquitto + Next.js Dashboard + MQTT Bridge** with read-only root filesystems, dropped capabilities, and least-privilege secret separation.

1. Ensure `dashboard/.env.local` exists (copied from `dashboard/.env.example`) with `MQTT_USERNAME`, `MQTT_PASSWORD`, `MQTT_BRIDGE_USERNAME`, and `MQTT_BRIDGE_PASSWORD` set.
2. Create `dashboard/.env.bridge` (copied from [dashboard/.env.bridge.example](../dashboard/.env.bridge.example)) containing **only** `INGEST_API_KEY`, `MQTT_BRIDGE_USERNAME`, and `MQTT_BRIDGE_PASSWORD` so `mqtt-bridge` never receives `SESSION_SECRET` or `DASHBOARD_PASS`.
3. Generate `mosquitto/passwd` (mounted read-only by `compose.yml` alongside `mosquitto/acl`):
   ```bash
   mosquitto_passwd -c -b mosquitto/passwd dashboard "<dashboard-mqtt-pass>"
   mosquitto_passwd -b mosquitto/passwd mqtt-bridge "<bridge-mqtt-pass>"
   mosquitto_passwd -b mosquitto/passwd esp32-mine-01 "<node-mqtt-pass>"
   ```
   *(If `mosquitto_passwd` isn't installed on the host, you can run `podman run --rm -v ./mosquitto:/m:Z docker.io/library/eclipse-mosquitto:2 mosquitto_passwd -c -b /m/passwd dashboard "<pass>"`.)*
4. Start the full stack on Fedora using `podman compose` (or `podman-compose` / `docker compose`):
   ```bash
   podman-compose -f compose.yml up -d --build
   # or with Podman 5's compose plugin / Docker:
   # podman compose -f compose.yml up -d --build
   ```
5. Open Fedora's firewall ports if ESP32 nodes connect from your LAN:
   ```bash
   sudo firewall-cmd --add-port=1883/tcp --add-port=3000/tcp --permanent
   sudo firewall-cmd --reload
   ```
6. Useful commands:
   ```bash
   podman-compose -f compose.yml ps
   podman-compose -f compose.yml logs -f mqtt-bridge dashboard
   podman-compose -f compose.yml down   # preserves SQLite & Mosquitto volumes
   ```
   *(Note: [compose.yml](../compose.yml) mounts `mosquitto.conf` with `:ro,Z` for Fedora SELinux compatibility.)*

---

## 6. Production Field Hardening (MQTTS + mTLS & ESP32 Secure Boot)

1. **MQTTS (TLS 1.3 + Mutual TLS on `:8883`):**
   * Use [mosquitto/mosquitto.tls.conf.example](../mosquitto/mosquitto.tls.conf.example) as a starting point with your site CA, broker cert, and per-node client certificates (`CN=<device_id>`).
   * Set `MQTT_TLS=1`, `MQTT_PORT=8883`, `MQTT_CA_CERT`, `MQTT_CLIENT_CERT`, and `MQTT_CLIENT_KEY` on `dashboard` and `mqtt-bridge`.
   * Set `#define ENABLE_MQTT_TLS 1` in `firmware/mine_sensor_mqtt/mine_sensor_mqtt.ino` and define `MQTT_CA_CERT` (plus optional `MQTT_CLIENT_CERT` / `MQTT_CLIENT_KEY`) in `firmware/secrets.h`.
2. **ESP32 Hardware Security (Field Nodes):**
   * Enable **ESP32 Secure Boot v2** and **Flash Encryption** via `idf.py` / `espefuse.py` before deploying nodes to the field so Wi-Fi credentials, mTLS private keys, and LittleFS queues cannot be extracted over UART.
