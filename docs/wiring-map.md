# Wiring Map — Exactly What Goes Where

Keep this page open while you wire. It shows the **finished** Phase 1 wiring (all three sensors). The step-by-step guides in [01-hardware-setup.md](01-hardware-setup.md) and [02-phase1-bench.md](02-phase1-bench.md) build it up one sensor at a time.

Phase 4 (Wi-Fi) uses exactly the same wiring. Nothing moves.

---

## 1. How to read this page

**Hole names.** `10A` means row 10, column A. `rail + #2` means the 2nd hole from the top of the + rail line.

**Place the breadboard** so that:

- the letters across the top read `A B C D E`, then the centre gap, then `F G H I J`
- row 1 is at the top and the row numbers grow downward
- one rail strip sits on the left, next to column A

**Use only:**

- the **A–E half** (ignore F–J)
- the **top half of one rail strip** (your rails have a break in the middle, so a cable in the top half and a cable in the bottom half are *not* connected)

Follow the printed symbols on the rail strip: the red line with `+` is power, the blue line with `−` is ground. If `+` and `−` are the other way round on your strip compared with the pictures here, that is fine. Trust the printing.

---

## 2. Colour plan

| Colour | Used for | How many |
|--------|----------|----------|
| **Red** | Power (3.3 V): ESP32 `3V3` and each sensor's power pin | 4 |
| **Black** (or brown) | Ground: ESP32 `GND` and each sensor's ground pin | 4 |
| **Yellow** | DHT11 signal (one cable on the sensor, one on the ESP32) | 2 |
| **Orange** | Vibration / touch signal on GPIO27 | 2 |
| **Green** | Water sensor signal | 2 |
| **Blue** | Only for the optional water-power improvement | 2 |

Rule of thumb: **only red and black cables go into the rail strip.** Coloured signal cables go into rows 5, 10 and 15. If a cable ever ends up in the wrong area, you will spot it straight away.

Not enough cables of one colour? Use any colour and wrap a small piece of tape or paper on each end with `R`, `B`, `Y` and so on.

---

## 3. The ESP32 side (female ends go on these pins)

USB port at the bottom, antenna at the top.

```
  LEFT SIDE                              RIGHT SIDE

  EN                                     D23
  VP                                     D22
  VN                                     TX0
  D34   <-- GREEN  (water signal)        RX0
  D35                                    D21
  D32                                    D19
  D33                                    D18
  D25   (optional, BLUE later)           D5
  D26                                    TX2
  D27   <-- ORANGE (vibration)           RX2
  D14                                    D4    <-- YELLOW (DHT11 signal)
  D12                                    D2
  D13                                    D15
  GND   (unused)                         GND   <-- BLACK (ground)
  VIN   (do NOT use)                     3V3   <-- RED   (power)

                    [ USB port ]
```

Five cables go onto the ESP32 in Phase 1: **RED** on `3V3`, **BLACK** on the right-side `GND`, **YELLOW** on `D4`, **ORANGE** on `D27` and **GREEN** on `D34`.

---

## 4. The breadboard side (male ends go in these holes)

### Rail strip (top half)

```
 rail hole      −  (blue line)        +  (red line)
     1          BLACK  (ESP32 GND)    RED  (ESP32 3V3)
     2          BLACK  (DHT11 GND)    RED  (DHT11 power)
     3          BLACK  (vibration)    RED  (vibration power)
     4          BLACK  (water GND)    RED  (water power)
```

### Main area (A–E half only)

```
 row      A               B               C    D    E
  5       YELLOW          YELLOW          .    .    .
          (DHT11 signal)  (ESP32 D4)

 10       ORANGE          ORANGE          .    .    .
          (vibration)     (ESP32 D27)

 15       GREEN           GREEN           .    .    .
          (water signal)  (ESP32 D34)
```

Why this works: in each row, `A` and `B` are connected inside the breadboard. The sensor's signal cable is in `A`, the ESP32's cable is in `B`, so the signal reaches the ESP32.

---

## 5. The sensor side (female ends go on the sensor's pins)

Read the tiny printed labels on each module. The pin order is **not** the same on every module.

| Sensor | Power pin | Ground pin | Signal pin |
|--------|-----------|-----------|------------|
| DHT11 | `+` or `VCC` | `-` or `GND` | `S`, `OUT` or `DATA` |
| Vibration switch | `VCC` or `+` | `GND` or `-` | `DO` (not `AO`) |
| Water level | `+` | `-` | `S` or `A0` |
| Touch module (practice only) | `VCC` | `GND` | `I/O` |

---

## 6. Every cable, one by one (14 cables)

| # | Colour | Female end (on a pin) | Male end (in the breadboard) |
|---|--------|----------------------|------------------------------|
| 1 | RED | ESP32 `3V3` | + rail, hole 1 |
| 2 | BLACK | ESP32 `GND` (right side) | − rail, hole 1 |
| 3 | RED | DHT11 power | + rail, hole 2 |
| 4 | BLACK | DHT11 ground | − rail, hole 2 |
| 5 | YELLOW | DHT11 signal | **5A** |
| 6 | YELLOW | ESP32 `D4` | **5B** |
| 7 | RED | Vibration power | + rail, hole 3 |
| 8 | BLACK | Vibration ground | − rail, hole 3 |
| 9 | ORANGE | Vibration `DO` | **10A** |
| 10 | ORANGE | ESP32 `D27` | **10B** |
| 11 | RED | Water `+` | + rail, hole 4 |
| 12 | BLACK | Water `-` | − rail, hole 4 |
| 13 | GREEN | Water `S` | **15A** |
| 14 | GREEN | ESP32 `D34` | **15B** |

---

## 7. Build order

| When | Cables to add |
|------|---------------|
| 01 practice wire | 1, 2, then touch module on row 10 (power, ground, signal in orange) |
| 02 Step 1 (DHT11) | Remove the touch module. Keep 1 and 2. Add 3–6 |
| 02 Step 2 (vibration) | Add 7–10 |
| 02 Step 3 (water) | Add 11–14 |

---

## 8. Check before you plug in USB

- [ ] Every **red** cable has its male end in the **+ rail**
- [ ] Every **black** cable has its male end in the **− rail**
- [ ] No coloured signal cable is in the rail strip
- [ ] Each yellow, orange and green pair shares a row, in columns A and B
- [ ] All rail cables are in the **top half** of the rail strip (above the break)
- [ ] Nothing red touches anything black (bare metal to bare metal)
- [ ] Each female end sits fully on its pin
- [ ] Each female end is on the pin named in the table, not the pin next to it

The ESP32's pins are close together. Before power-on, look along the row of pins from the side and confirm that each cable is on the right one.
