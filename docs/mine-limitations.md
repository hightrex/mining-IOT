# Known Limitations vs. Real Mine Requirements

This project is a **benchtop OT/IIoT engineering prototype** built with hobbyist components to demonstrate telemetry pipelines, edge filtering, watchdog/LWT resilience, and operator visualization. Deploying in an actual surface or underground mining environment requires substantial hardware, network, and compliance upgrades.

| Dimension | This Prototype | Real Mining Requirement |
|-----------|---------------|-------------------------|
| **Hazardous Area Certification** | Uncertified ESP32 DevKit on an open breadboard; exposed 3.3 V / 5 V traces | **ATEX / IECEx / MSHA Intrinsically Safe (`Ex ia` / `Ex ib`)** or explosion-proof (`Ex d`) barriers limiting stored energy and surface temperature in methane/coal-dust zones |
| **Enclosures & Connectors** | DuPont jumper wires and open breadboard | **IP65 / IP67** polycarbonate or stainless steel enclosures, potted PCBs, conformal coating against corrosive humidity/dust, and locking **M12 / Deutsch** aviation connectors for haul/conveyor vibration |
| **Communication Transport** | Consumer 2.4 GHz Wi-Fi (`WiFiClient`, single AP) | **RS-485 / Modbus RTU**, **4–20 mA current loops** (immune to voltage drop over long cable runs), **LoRaWAN / Sub-GHz**, **leaky-feeder VHF/UHF**, or industrial redundant ring Ethernet (PROFINET / EtherNet/IP) |
| **Sensor Accuracy & Longevity** | **DHT11** (±2 °C, ±5% RH, slow 2s poll); **SW-420** uncalibrated spring switch; **exposed PCB water strip** prone to rapid electrolysis | Industrial **PT100 / RTD** or **SHT35/SHT45** sintered-filter probes; **IEPE piezoelectric accelerometers** measuring RMS velocity (`mm/s` per ISO 10816) instead of binary shake detection; **hydrostatic pressure / ultrasonic / radar 4–20 mA** level transmitters; calibrated **electrochemical / catalytic** gas sensors (CH4, CO, O2, H2S) |
| **Power & Edge Persistence** | USB 5 V or basic divider; volatile 12-batch RAM ring buffer | **24 V DC industrial rail with UPS / LiFePO4 battery backup**, hardware brownout supervisor + external hardware watchdog IC, and non-volatile **LittleFS / FRAM / SD** store-and-forward queue surviving power cycles |
| **Storage & Scalability** | Single-node **SQLite** file (`readings.db`) with in-memory `EventEmitter` SSE bus | Time-series database (**TimescaleDB / InfluxDB / QuestDB**) with retention/downsampling policies, **Redis / EMQX** broker cluster, and horizontal backend scaling |
| **OT Cybersecurity** | Shared `INGEST_API_KEY`, local LAN plaintext HTTP/MQTT, single demo admin user | **IEC 62443** zone/conduit segmentation (Purdue Level 1–3 separation via unidirectional gateways/DMZ), **TLS 1.3 + mutual TLS (mTLS)** client certificates per node, **ESP32 Secure Boot + Flash Encryption**, signed OTA updates, and RBAC/SSO with immutable audit trails |
| **Alarming & Safety Interlocks** | Dashboard UI banner + optional Webhook/Telegram | Hardwired **SIL-2 / SIL-3 safety PLC interlocks** (hardware E-stop / pump trip independent of software), SCADA/Historian integration (OPC UA), and multi-channel shift escalation |

## Key Engineering Trade-offs Made Intentionally

1. **Switched water-sensor power (`WATER_POWER_PIN`) & 5-sample median filtering:** Mitigates galvanic corrosion and ADC noise spikes on the hobby water sensor without adding external op-amps.
2. **Interrupt-latched vibration capture (`onVibrationEdge`):** Prevents missing transient vibration events that occur between 5-second telemetry polls.
3. **Server-authoritative thresholds (`ENABLE_LOCAL_FALLBACK_ALARM 0`):** Allows operators to tune alarm limits live in the dashboard without reflashing edge firmware, while retaining an option to enable local edge fallback alarms when disconnected.
4. **NTP + offline ring buffer + hardware WDT:** Preserves event ordering across brief Wi-Fi drops and guarantees automatic recovery if a sensor driver or TCP socket hangs.
