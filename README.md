# Mine Sensor Monitor

**Portfolio IoT / OT project** — ESP32 sensor node + Next.js dashboard  
Built for mining-industry job applications (and to actually learn embedded systems).

---

## What this project is

A small but complete monitoring system that:

1. Reads real sensors on an ESP32
2. Sends the data over Wi-Fi (HTTP + API key)
3. Stores readings in SQLite
4. Shows live status tiles + history charts in a clean Next.js dashboard
5. Maps every sensor to a real mining use-case
6. Demonstrates basic OT security practices

You will finish with something you can demo in 2 minutes and talk about confidently in interviews.

---

## Who this is for

This is written for someone who has **never touched a microcontroller or sensors before**.  
Every phase is broken into tiny steps. You only move forward when the current step works.

---

## How to use these guides

Start here and follow the files **in order**:

| Order | File | What you will do |
|-------|------|------------------|
| 0 | [docs/00-learning-path.md](docs/00-learning-path.md) | Mindset, tools you need, how to learn slowly |
| 1 | [docs/01-hardware-setup.md](docs/01-hardware-setup.md) | What to buy, how to power things safely, basic wiring rules |
| 2 | [docs/02-phase1-bench.md](docs/02-phase1-bench.md) | Wire 3 sensors and print readings to Serial Monitor |
| 3 | [docs/03-phase2-backend.md](docs/03-phase2-backend.md) | Create the Next.js API + SQLite storage |
| 4 | [docs/04-phase3-ui.md](docs/04-phase3-ui.md) | Build the live dashboard tiles + history chart |
| 5 | [docs/05-phase4-connect.md](docs/05-phase4-connect.md) | Make the ESP32 talk to the dashboard |
| 6 | [docs/06-interview-ready.md](docs/06-interview-ready.md) | README polish, mining map, security notes, demo script |
| 7 | [docs/07-stretch-goals.md](docs/07-stretch-goals.md) | Extra sensors (only after the core works) |

Supporting reference files (read when needed):

- [docs/sensor-to-mining-map.md](docs/sensor-to-mining-map.md)
- [docs/security-notes.md](docs/security-notes.md)
- [docs/demo-script.md](docs/demo-script.md)
- [docs/troubleshooting.md](docs/troubleshooting.md)

---

## Project structure

```
mine-sensor-monitor/
├── firmware/          # Arduino C++ code for the ESP32
├── dashboard/         # Next.js + TypeScript + Tailwind
│   ├── data/
│   ├── types/
│   ├── components/
│   ├── sections/
│   └── lib/
└── docs/              # All the learning guides (you are here)
```

---

## Decisions already made (you can change them later)

| Decision | Choice | Why |
|----------|--------|-----|
| Firmware language | Arduino C++ | Best library support + closer to real embedded work |
| Transport | HTTP POST + per-device API key | Simple and reliable for a first project |
| Storage | SQLite | Zero setup, runs on your laptop |
| Dashboard | Next.js + TypeScript + Tailwind | Modern, hireable stack |
| First sensors | DHT11, Vibration switch, Water level | One digital, one digital alarm, one analog |

MQTT, extra sensors, and cloud deployment are stretch goals only.

---

## Core sensors for Phase 1

| Sensor | Pin | Mining use case |
|--------|-----|-----------------|
| DHT11 | GPIO4 | Control room / cabinet temperature & humidity |
| Vibration switch | GPIO27 | Conveyor / equipment vibration alarm |
| Water level (analog) | GPIO34 | Sump or tank level |

**Important rules you will learn early:**
- Use only ADC1 pins (GPIO32–39) for analog sensors when Wi-Fi is on.
- Power the water-level sensor only while reading it (prevents corrosion).

---

## Getting help

If something does not work, go to [docs/troubleshooting.md](docs/troubleshooting.md) first.  
Then ask with:
1. Which phase you are on
2. Exact error message or what you see
3. Photo of your wiring (if possible)

You are learning. Getting stuck is normal. We fix one thing at a time.
