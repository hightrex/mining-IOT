# 05 — Phase 4: Connect ESP32 to Dashboard

Goal: Stream live sensor readings from your ESP32 into the Next.js dashboard in real time.

There are two ways to connect:
- **Option A (Fastest — USB Serial Bridge):** Keep your existing Phase 1 bench sketch running over USB and run `npm run bridge` on your laptop.
- **Option B (Wireless — Wi-Fi HTTP):** Flash `firmware/mine_sensor/mine_sensor.ino` so the ESP32 POSTs directly to `/api/ingest` over Wi-Fi.

---

## Option A — Immediate live data via USB Serial Bridge

If your ESP32 is already plugged into USB and printing `T:... H:... | VIB:... | Water raw: ...`:

1. **Close Arduino IDE's Serial Monitor** (only one program can read `/dev/ttyUSB0` at a time).
2. In terminal 1, start the dashboard:
   ```bash
   cd dashboard
   npm run dev
   ```
3. In terminal 2, start the serial bridge:
   ```bash
   cd dashboard
   npm run bridge
   ```
4. Open `http://localhost:3000`, sign in, and watch the cards and charts update live.

---

## Option B — Wireless over Wi-Fi (`firmware/mine_sensor/mine_sensor.ino`)

### Before you start

1. Phase 1 wiring matches [wiring-map.md](wiring-map.md). Nothing moves.
2. Dashboard is running (`npm run dev`).
3. Your laptop and ESP32 are on the **same Wi-Fi network**.
4. Find your laptop's local IP address (`hostname -I` or `ip -4 addr show | grep inet`), ignoring `127.0.0.1` and Docker `172.17.*`.
5. **Fedora's firewall blocks port 3000 by default.** Open it before testing:
   ```bash
   sudo firewall-cmd --add-port=3000/tcp
   ```
   (Add `--permanent` and run `sudo firewall-cmd --reload` to keep it across reboots.)

---

### Step 1 — Configure `firmware/secrets.h`

Copy `firmware/secrets.h.example` to `firmware/secrets.h` (which is gitignored) and fill in:
- `WIFI_SSID` and `WIFI_PASSWORD`
- `API_URL`: `"http://<YOUR_LAPTOP_IP>:3000/api/ingest"`
- `INGEST_API_KEY`: the exact `INGEST_API_KEY` value from `dashboard/.env.local`

### Step 2 — Install libraries & upload

In Arduino IDE, install:
- **ArduinoJson** (by Benoit Blanchon)
- **DHT sensor library** (already installed from Phase 1)

Open `firmware/mine_sensor/mine_sensor.ino` (or run `./firmware/flash.sh upload http`), upload it to the ESP32, and open Serial Monitor at `115200`.

### Step 3 — Verify live ingestion

Each cycle sends a single batched `POST /api/ingest` request containing all active sensor readings (`temperature`, `humidity`, `vibration`, `water_level`) with header `X-API-Key: <INGEST_API_KEY>` and body:

```json
{
  "device_id": "esp32-mine-01",
  "rssi_dbm": -58,
  "power_mode": "mains",
  "uptime_s": 42,
  "readings": [
    { "sensor_type": "temperature", "value": 34.2, "unit": "C" },
    { "sensor_type": "humidity", "value": 52.0, "unit": "%" },
    { "sensor_type": "vibration", "value": 0, "unit": "bool" },
    { "sensor_type": "water_level", "value": 12.5, "raw_value": 350, "unit": "%" }
  ]
}
```

You should see `WiFi connected` followed by sensor lines in Serial Monitor, and the dashboard will update automatically via Server-Sent Events (`/api/readings/stream`).

If you get connection errors:
- Double-check your laptop IP in `API_URL` and that `INGEST_API_KEY` matches `dashboard/.env.local`
- Ensure `npm run dev` is running (`next dev` listens on all interfaces by default)
- Disable any VPN on the laptop
- Check the Fedora firewall (`sudo firewall-cmd --add-port=3000/tcp`)
- Make sure your Wi-Fi network does not isolate client devices (a phone hotspot works well for testing)
