# 02 — Phase 1: Sensors on the Bench

Goal of this phase:
Wire three sensors and print clean readings to the Serial Monitor.
No Wi-Fi, no dashboard yet. Just reliable numbers on the screen.

We do this in three small steps so you always know which part is working.

**Before you start:** you have read [01-hardware-setup.md](01-hardware-setup.md) and done the practice wire.

---

## How every wiring step works

Each sensor follows the same recipe you used for the touch module:

1. **Unplug USB.**
2. Power and ground from the ESP32 to the rails (done once, then leave them).
3. Sensor `VCC` → + rail. Sensor `GND` → − rail.
4. Sensor signal → a numbered row. ESP32 GPIO → the same row.
5. Check every cable against the table. Plug USB in. Upload. Read the Serial Monitor.

All cables here are **female end on a pin, male end in the breadboard**.

### Shared rails (leave these in place)

| # | Colour | Female end (onto a pin) | Male end (into the breadboard) |
|---|--------|------------------------|--------------------------------|
| 1 | RED | ESP32 `3V3` | + rail, hole 1 |
| 2 | BLACK | ESP32 `GND` (right side, just above `3V3`) | − rail, hole 1 |

First remove the touch-module cables from the practice wire (cables 3 to 6 in 01). Keep cables 1 and 2.

**Hole names:** `10A` means the 10th line of holes counted from the top, column A. **Ignore the numbers printed on the breadboard**, because they do not line up with the holes. Count the holes yourself (see section 3 of [01-hardware-setup.md](01-hardware-setup.md)). "Rail hole 2" means the 2nd hole from the top of that rail column.

Use only the `E D C B A` half of the main area and the top half of the rail strip next to it (see [wiring-map.md](wiring-map.md) for the full picture).

**Hole-row plan for the whole of Phase 1 (columns A and B)**

| Hole row | Sensor | ESP32 pin | Cable colour |
|-----|--------|-----------|--------------|
| 5 | DHT11 | `D4` | YELLOW |
| 10 | Vibration | `D27` | ORANGE |
| 15 | Water level | `D34` | GREEN |

Only red and black cables go into the rail strip.

---

## Step 1 — DHT11 only (temperature & humidity)

The DHT11 is a digital sensor with its own tiny protocol. The library handles that for you.

### Wiring

Your module probably has three pins. The labels might be `-`, `+` (or `VCC`) and `S`, `OUT` or `DATA`. Read the labels on **your** module. The order is not the same on every module.

| # | Colour | Female end (onto a pin) | Male end (into the breadboard) |
|---|--------|------------------------|--------------------------------|
| 3 | RED | DHT11 `+` / `VCC` | + rail, hole 2 |
| 4 | BLACK | DHT11 `-` / `GND` | − rail, hole 2 |
| 5 | YELLOW | DHT11 `S` / `OUT` / `DATA` | **5A** |
| 6 | YELLOW | ESP32 `D4` | **5B** |

(Some DHT11 modules have 4 pins. Leave the extra pin, usually marked `NC`, unconnected.)

**Your breadboard after Step 1**

```
 RAIL STRIP  (the strip on the right, touching column A; look at its top end)
 rail hole      −  (blue)      +  (red)
     1          BLACK          RED
     2          BLACK          RED
     3          .              .
     4          .              .

 MAIN AREA  (the 5 columns next to that strip; count hole rows from the top)
 hole row       E        D        C        B        A
   5            .        .        .        YELLOW   YELLOW
```

**Cables on the ESP32 after Step 1**

```
  LEFT SIDE                       RIGHT SIDE
                                  D4   <-- YELLOW
                                  GND  <-- BLACK
                                  3V3  <-- RED
```

Before USB goes in: both RED in the + rail, both BLACK in the − rail, both YELLOW in `5A` and `5B`.

### Install the library

Arduino IDE 2 → click the **Library Manager** icon in the left bar (the stack of books) → search `DHT sensor library` → install the one **by Adafruit**.
When it asks to install dependencies (Adafruit Unified Sensor), choose **Install all**.

### Code

Create a new sketch (File → New Sketch) and paste this:

```cpp
#include "DHT.h"

#define DHTPIN 4          // signal cable is on GPIO4
#define DHTTYPE DHT11     // which sensor model we use

DHT dht(DHTPIN, DHTTYPE);   // create a DHT object

void setup() {
  Serial.begin(115200);
  dht.begin();
  Serial.println("DHT11 test starting...");
}

void loop() {
  delay(2000);                     // DHT11 needs ~2 seconds between reads

  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();  // Celsius

  if (isnan(humidity) || isnan(temperature)) {   // isnan = "is not a number" = read failed
    Serial.println("Failed to read from DHT11");
    return;                                      // skip the rest, try again next loop
  }

  Serial.print("Temp: ");
  Serial.print(temperature);
  Serial.print(" °C   Humidity: ");
  Serial.print(humidity);
  Serial.println(" %");
}
```

Notes for a newcomer:

- `#define` gives a number a readable name, so the signal pin is easy to change later.
- `float` is a decimal number. Temperature and humidity are decimals.
- A failed read gives `NaN`, so we always check before printing.

### Expected result

Open **Tools → Serial Monitor**, baud **115200**. Every ~2 seconds:

```
Temp: 24.30 °C   Humidity: 48.00 %
```

Breathe gently on the sensor. Both numbers should rise for a moment.

If you see "Failed to read…", check in this order:

1. Is the module's power LED on? If not, VCC/GND are wrong or loose.
2. Signal cable (`S`/`DATA`) really in the same row as the ESP32 `D4` cable?
3. Wires pushed fully onto the pins?
4. Library installed?
5. Wait a few seconds after power-on.

**Do not continue until this works.**

---

## Step 2 — Add the vibration switch

### Wiring (keep the DHT11 connected)

Add four cables. The rails and the DHT11 stay exactly as they are.

| # | Colour | Female end (onto a pin) | Male end (into the breadboard) |
|---|--------|------------------------|--------------------------------|
| 7 | RED | vibration module `VCC` / `+` | + rail, hole 3 |
| 8 | BLACK | vibration module `GND` / `-` | − rail, hole 3 |
| 9 | ORANGE | vibration module `DO` / `OUT` | **10A** |
| 10 | ORANGE | ESP32 `D27` | **10B** |

Use `DO` (digital out) and not `AO` (analog out) if the module has both.

**Your breadboard after Step 2**

```
 RAIL STRIP  (the strip on the right, touching column A; look at its top end)
 rail hole      −  (blue)      +  (red)
     1          BLACK          RED
     2          BLACK          RED
     3          BLACK          RED
     4          .              .

 MAIN AREA  (the 5 columns next to that strip; count hole rows from the top)
 hole row       E        D        C        B        A
   5            .        .        .        YELLOW   YELLOW
   10           .        .        .        ORANGE   ORANGE
```

**Cables on the ESP32 after Step 2**

```
  LEFT SIDE                       RIGHT SIDE
  D27  <-- ORANGE                 D4   <-- YELLOW
                                  GND  <-- BLACK
                                  3V3  <-- RED
```

Most modules have a small blue box with a screw (a **potentiometer**). Turn it so the module's LED is off when the board is still and lights up when you tap the table.

### Updated code

```cpp
#include "DHT.h"

#define DHTPIN 4
#define DHTTYPE DHT11
#define VIBRATION_PIN 27

DHT dht(DHTPIN, DHTTYPE);

void setup() {
  Serial.begin(115200);
  dht.begin();
  pinMode(VIBRATION_PIN, INPUT);   // we only read this pin
  Serial.println("DHT11 + Vibration test starting...");
}

void loop() {
  delay(2000);

  // --- DHT11 ---
  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();

  if (isnan(humidity) || isnan(temperature)) {
    Serial.println("Failed to read from DHT11");
  } else {
    Serial.print("Temp: ");
    Serial.print(temperature);
    Serial.print(" °C   Humidity: ");
    Serial.print(humidity);
    Serial.print(" %   ");
  }

  // --- Vibration ---
  int vibration = digitalRead(VIBRATION_PIN);
  // Most modules give LOW when vibration is detected ("active LOW")
  if (vibration == LOW) {
    Serial.println("VIBRATION DETECTED!");
  } else {
    Serial.println("No vibration");
  }
}
```

### Expected result

When the board is still:

```
Temp: 24.10 °C   Humidity: 47.00 %   No vibration
```

When you gently tap the table or the module:

```
Temp: 24.10 °C   Humidity: 47.00 %   VIBRATION DETECTED!
```

Because the loop only checks every 2 seconds, tap and keep tapping for a moment so a check catches it.

If it is **reversed** (says "detected" when still, "no vibration" when you tap), your module is active HIGH. Change `vibration == LOW` to `vibration == HIGH` in the code. Both kinds exist, so this is not a wiring error.

---

## Step 3 — Add the water level sensor (analog)

### Wiring

Water sensors usually have three pins labelled `-`, `+` and `S`. Read your labels.

| # | Colour | Female end (onto a pin) | Male end (into the breadboard) |
|---|--------|------------------------|--------------------------------|
| 11 | RED | water sensor `+` | + rail, hole 4 |
| 12 | BLACK | water sensor `-` | − rail, hole 4 |
| 13 | GREEN | water sensor `S` / `A0` | **15A** |
| 14 | GREEN | ESP32 `D34` | **15B** |

**Your breadboard after Step 3 (the finished Phase 1 wiring)**

```
 RAIL STRIP  (the strip on the right, touching column A; look at its top end)
 rail hole      −  (blue)      +  (red)
     1          BLACK          RED
     2          BLACK          RED
     3          BLACK          RED
     4          BLACK          RED

 MAIN AREA  (the 5 columns next to that strip; count hole rows from the top)
 hole row       E        D        C        B        A
   5            .        .        .        YELLOW   YELLOW
   10           .        .        .        ORANGE   ORANGE
   15           .        .        .        GREEN    GREEN
```

**Cables on the ESP32 after Step 3**

```
  LEFT SIDE                       RIGHT SIDE
  D34  <-- GREEN                  D4   <-- YELLOW
  D27  <-- ORANGE                 GND  <-- BLACK
                                  3V3  <-- RED
```

All 14 cables together are listed in [wiring-map.md](wiring-map.md).

**Why `D34`?** GPIO34 is input-only and belongs to ADC1. ADC1 keeps working when Wi-Fi is on in Phase 4. Other analog pins would give garbage once Wi-Fi starts.

**Care with the sensor:** only the lower part (the exposed stripes) goes into water. Keep the top and the electronics dry. Take it out of the water when you are not testing.

### Full Phase 1 code

```cpp
#include "DHT.h"

#define DHTPIN 4
#define DHTTYPE DHT11
#define VIBRATION_PIN 27
#define WATER_PIN 34

DHT dht(DHTPIN, DHTTYPE);

void setup() {
  Serial.begin(115200);
  dht.begin();
  pinMode(VIBRATION_PIN, INPUT);
  // WATER_PIN is analog, no pinMode needed
  Serial.println("Phase 1 complete – all three sensors");
}

void loop() {
  delay(2000);

  // Temperature & Humidity
  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();

  if (isnan(humidity) || isnan(temperature)) {
    Serial.print("DHT fail  |  ");
  } else {
    Serial.print("T:");
    Serial.print(temperature, 1);    // 1 decimal place
    Serial.print("C  H:");
    Serial.print(humidity, 0);       // 0 decimal places
    Serial.print("%  |  ");
  }

  // Vibration
  int vib = digitalRead(VIBRATION_PIN);
  Serial.print(vib == LOW ? "VIB:YES  |  " : "VIB:no   |  ");

  // Water level (0–4095 on ESP32)
  int waterRaw = analogRead(WATER_PIN);
  Serial.print("Water raw: ");
  Serial.println(waterRaw);
}
```

What `analogRead` gives you: a number from 0 (0 V) to 4095 (3.3 V). More water on the probes means more voltage, so a higher number.

### Expected result

```
T:23.8C  H:51%  |  VIB:no   |  Water raw: 0
```

Dip the sensor into a glass of water (up to the line on the PCB, no further). The number should rise, often to somewhere between 1000 and 3000 depending on depth and your sensor. Take it out and dry it.

---

## What "good" looks like at the end of Phase 1

- All three values appear every 2 seconds
- Temperature and humidity change when you breathe on the DHT11
- Vibration message appears when you tap
- Water raw value changes when you dip the sensor
- The Serial output is clean and readable

You now have a working sensor node on the bench.

---

## Optional improvement (only if everything above works)

Power the water sensor only while reading, to reduce corrosion:

1. Unplug USB. Take the male end of cable 11 (RED, water `+`) out of + rail hole 4 and put it into **20A** instead.
   Then add a BLUE cable: female end on ESP32 `D25` (left side), male end in **20B**.
2. In `setup()` add: `pinMode(25, OUTPUT);`
3. Before `analogRead`: `digitalWrite(25, HIGH); delay(50);`
   After reading: `digitalWrite(25, LOW);`

The pin now supplies the sensor's power only for a moment per reading.

---

## Phase 1 checklist

- [ ] DHT11 prints temperature and humidity
- [ ] Vibration switch reacts to taps
- [ ] Water level raw value changes with water depth
- [ ] Serial output is tidy
- [ ] I can explain what each cable does and why each signal pair shares a breadboard row
- [ ] I can say why GPIO34 was chosen for the water sensor

When everything above is true → go to [03-phase2-backend.md](03-phase2-backend.md)

You have finished the hardest part for a complete beginner: making real hardware talk to you.
