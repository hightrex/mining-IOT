# Bill of Materials (BOM) & Expansion Wiring Guide

For step-by-step beginner breadboard instructions for the initial 3 sensors, see [wiring-map.md](wiring-map.md) and [01-hardware-setup.md](01-hardware-setup.md). This document provides the full BOM and GPIO allocation plan including expansion sensors.

---

## 1. Bill of Materials (BOM)

### Core Node (Phase 1–4)

| Qty | Component | Spec / Notes | Interface | Est. Cost (USD) |
|-----|-----------|--------------|-----------|-----------------|
| 1 | ESP32 DevKit V1 (30-pin) | ESP-WROOM-32, Wi-Fi 802.11 b/g/n, dual-core | USB-Micro/C, GPIO | \$5–8 |
| 1 | DHT11 Module | Temp (0–50 °C ±2 °C) & Humidity (20–90% ±5%) | 1-wire digital (3.3 V) | \$1–2 |
| 1 | SW-420 Vibration Switch | Comparator LM393, digital `DO` trigger | Digital GPIO (3.3 V) | \$1 |
| 1 | Water Level Sensor PCB | Exposed parallel trace resistive probe | Analog ADC (3.3 V) | \$1 |
| 1 | Full-size Breadboard | 830 tie-points (split power rails) | — | \$2–3 |
| 1 set | DuPont Jumper Wires | Male-to-Female & Male-to-Male | — | \$2 |
| 1 | USB Data Cable | Data-capable (not charge-only) | 5 V / UART | \$2 |

### Expansion Sensors (from Starter Sensor Kit)

| Component | Mining Use Case | Interface | Voltage / Level Note | Recommended `sensor_type` |
|-----------|-----------------|-----------|----------------------|---------------------------|
| **GY-BMP280** | Shaft / ventilation barometric pressure & temp | I2C (`SDA`/`SCL`) | **3.3 V only** (do not feed 5 V) | `pressure` (`hPa`) |
| **HC-SR04 Ultrasonic** | Non-contact sump or ore-bin level | Digital `TRIG`/`ECHO` | **5 V `VCC`**, requires resistor voltage divider on `ECHO` (5 V → 3.3 V) | `ultrasonic_level` (`cm`) |
| **Voltage Sensor Module** | 12 V / 24 V battery or solar bus health | Analog ADC (divider) | Outputs ≤ 3.3 V when input ≤ 16.5 V (verify ratio) | `voltage` (`V`) |
| **Soil Moisture Probe** | Tailings / slope seepage moisture | Analog ADC + optional switched `VCC` | 3.3 V; switch power via GPIO to avoid electrolysis | `soil_moisture` (`%`) |
| **KY-037 Microphone** | Motor / crusher acoustic anomaly proxy | Analog `AO` or Digital `DO` | 3.3 V | `sound_level` (`%`) |
| **Angle Tilt Switch** | Pole / enclosure tamper or tilt alarm | Digital `DO` | 3.3 V | `tilt` (`bool`) |
| **Speed / Hall (KY-003 / KY-024)** | Conveyor / fan RPM or guard interlock | Digital pulse / state | 3.3 V | `rpm` (`RPM`) / `magnetic_detect` (`bool`) |
| **Raindrop Module** | Cabinet roof leak / ingress detection | Digital `DO` / Analog `AO` | 3.3 V | `rain_detect` (`bool`) |
| **LM393 Photosensitive** | Cabinet door-open / lighting check | Digital `DO` / Analog `AO` | 3.3 V | `light_level` (`%`) |

---

## 2. ESP32 GPIO Allocation & Pin Budget

> **Critical ESP32 rules:**
> 1. **Analog sensors MUST use ADC1 (`GPIO32–GPIO39`)** when Wi-Fi is active. ADC2 (`GPIO0, 2, 4, 12–15, 25–27`) fails to read while the Wi-Fi radio is enabled.
> 2. **Avoid strapping/boot pins** (`GPIO0, GPIO2, GPIO12, GPIO15`) for sensors that can pull the pin HIGH/LOW at boot (`GPIO12` HIGH prevents flash boot).
> 3. **GPIO34, 35, 36 (VP), 39 (VN) are input-only** — ideal for analog/digital inputs, cannot be used as outputs (e.g. `TRIG` or power switching).

```
                     ESP32 DevKit V1 (30-Pin) Pin Map
                     ================================
   ADC1 / Input-Only / Safe Digital           I2C / UART / Digital I/O
  ┌──────────────────────────────────┐       ┌──────────────────────────────────┐
  │ EN    (Reset)                    │       │ D23   Spare Digital / SPI MOSI   │
  │ VP/36 Analog In (e.g. Voltage)   │       │ D22   I2C SCL (GY-BMP280)        │
  │ VN/39 Analog In (e.g. Soil)      │       │ TX0   USB Serial (avoid)         │
  │ D34   Water Level ADC (Core)     │       │ RX0   USB Serial (avoid)         │
  │ D35   Analog In (e.g. KY-037)    │       │ D21   I2C SDA (GY-BMP280)        │
  │ D32   Analog/Digital (Battery)   │       │ D19   Digital (HC-SR04 ECHO*)    │
  │ D33   Digital Output (TRIG)      │       │ D18   Digital (RPM / Hall Pulse) │
  │ D25   Switched Water Power (Out) │       │ D5    Spare (CS / Digital)       │
  │ D26   Switched Soil Power (Out)  │       │ TX2/17 Spare Digital             │
  │ D27   SW-420 Vibration (Core)    │       │ RX2/16 Spare Digital             │
  │ D14   Spare Digital (Tilt/Rain)  │       │ D4    DHT11 Data (Core)          │
  │ D12   AVOID (Boot strapping)     │       │ D2    Onboard LED (avoid input)  │
  │ D13   Spare Digital              │       │ D15   AVOID (Boot strapping)     │
  │ GND   Ground                     │       │ GND   Common Ground Rail (-)     │
  │ VIN   5 V USB (HC-SR04 VCC only) │       │ 3V3   Sensor Power Rail (+)      │
  └──────────────────────────────────┘       └──────────────────────────────────┘
```

### *HC-SR04 5 V → 3.3 V Level Divider (Required if adding HC-SR04)

The HC-SR04 requires 5 V (`VIN`) to trigger reliably and outputs a **5 V pulse on `ECHO`**, which can damage a 3.3 V ESP32 GPIO over time. Use two resistors on `ECHO`:

```
HC-SR04 ECHO ──[ 1 kΩ ]──┬──> ESP32 GPIO19
                         │
                      [ 2 kΩ ]
                         │
                        GND
```

*(5 V × 2 kΩ / (1 kΩ + 2 kΩ) = 3.33 V safe for ESP32.)*
