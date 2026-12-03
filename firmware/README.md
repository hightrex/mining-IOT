# Firmware (ESP32)

This folder will hold the Arduino sketches.

## Recommended workflow

1. Start with the code in `docs/02-phase1-bench.md` (Serial only).
2. When Phase 1 works, move to the full sketch in `docs/05-phase4-connect.md`.
3. Once the connected version is stable, save it here as `mine_sensor.ino`.

## Suggested final file layout

```
firmware/
├── mine_sensor.ino      # Main sketch (Wi-Fi + sensors + HTTP)
├── secrets.h.example    # Template for Wi-Fi & API credentials
└── README.md            # This file
```

Create `secrets.h` from the example and add `secrets.h` to `.gitignore` so passwords never go into Git.
