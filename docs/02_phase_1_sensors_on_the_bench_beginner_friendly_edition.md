# 02 — Phase 1: Sensors on the Bench

**Your Goal:** Wire three sensors (Temperature/Humidity, Vibration, and Water Level) to your ESP32 and see live, clean numbers printed on your computer screen. No Wi-Fi or dashboards yet—just getting your sensors talking!

We will build this **one sensor at a time**. That way, if something doesn't work, you'll know immediately which wire caused it.

---

## Before You Start: Reset Your Practice Board

1. **Unplug the USB cable** from your ESP32.
2. **Remove the 4 Touch Sensor wires** from the practice exercise (the Red and Black wires going to the touch sensor, plus both Orange wires in Row 10).
3. **KEEP your main Power and Ground wires!** Leave these two plugged in—they stay for the entire project:
   * **Wire 1 (RED):** ESP32 **`3V3`** $\rightarrow$ **`+` (Red) Rail, Hole 1**
   * **Wire 2 (BLACK):** ESP32 **`GND`** (right side, above `3V3`) $\rightarrow$ **`-` (Blue) Rail, Hole 1**

### Your Master Wiring Plan for Phase 1
Every sensor follows the exact same pattern you just mastered with the touch sensor: **Red to `+` rail, Black to `-` rail, and two matching colored wires meeting in the same breadboard row.**

| Breadboard Row | Sensor | ESP32 Pin | Wire Color |
| :--- | :--- | :--- | :--- |
| **Row 5** (`5A` & `5B`) | Temperature & Humidity (DHT11) | **`D4`** (Right side) | **YELLOW** |
| **Row 10** (`10A` & `10B`) | Vibration Switch | **`D27`** (Left side) | **ORANGE** |
| **Row 15** (`15A` & `15B`) | Water Level Sensor | **`D34`** (Left side) | **GREEN** |

*(Reminder: Ignore the numbers printed on the breadboard plastic! Always count rows starting from the top line of holes directly under `E D C B A`. Also, `A` and `B` in the same row are connected underneath, so it doesn't matter which wire goes into `A` and which goes into `B`.)*

---

## Step 1: Wire & Test the Temperature/Humidity Sensor (DHT11)

The DHT11 is a digital sensor that reads room temperature and humidity.

### 1A. Wire the DHT11 (USB Unplugged!)
Look closely at the tiny labels printed next to the metal pins on your DHT11 module. Depending on the brand, they might be labeled `+` / `-` / `S` or `VCC` / `GND` / `DATA` (or `OUT`). **Trust the printed labels on your board, not the pin order!** *(If your module has 4 pins, leave the extra `NC` pin empty.)*

**Power & Ground (2 Wires):**
| Wire # | Color | Push **Female End** onto... | Push **Male End** into Breadboard... |
| :--- | :--- | :--- | :--- |
| **3** | **RED** | DHT11 **`+`** or **`VCC`** pin | **`+` (Red) Rail, Hole 2** |
| **4** | **BLACK** | DHT11 **`-`** or **`GND`** pin | **`-` (Blue) Rail, Hole 2** |

**Signal Bridge in Row 5 (2 Yellow Wires):**
| Wire # | Color | Push **Female End** onto... | Push **Male End** into Breadboard... |
| :--- | :--- | :--- | :--- |
| **5** | **YELLOW** | DHT11 **`S`**, **`DATA`**, or **`OUT`** pin | Hole **`5A`** (Row 5, Column A) |
| **6** | **YELLOW** | ESP32 **`D4`** pin (Right side) | Hole **`5B`** (Row 5, Column B) |

### 1B. Visual Checkpoint (After Step 1)
```
   MAIN GRID (Count down 5 rows from top)         POWER RAILS (Top 2 holes)
     E     D     C       B         A               - (Blue)     + (Red)
Row 5:  .  .     .    [YELLOW]  [YELLOW]     Hole 1: [BLACK]     [RED]    <-- ESP32
                                             Hole 2: [BLACK]     [RED]    <-- DHT11
```

### 1C. Install the DHT Sensor Library
Because the DHT11 speaks a special digital language, we need to add a helper library to Arduino IDE:
1. Open **Arduino IDE**.
2. Click the **Library Manager** icon on the far-left sidebar (it looks like a stack of books).
3. In the search box, type **`DHT sensor library`**.
4. Scroll to find **`DHT sensor library` by Adafruit** and click **Install**.
5. A pop-up will ask to install dependencies (like *Adafruit Unified Sensor*). Click **Install all**.

### 1D. Upload & Test Step 1
1. **Plug in your USB cable.**
2. Open a new sketch (**File $\rightarrow$ New Sketch**), delete any existing text, and paste this code:

```cpp
#include "DHT.h"

#define DHTPIN 4          // Yellow signal cable goes to pin D4
#define DHTTYPE DHT11     // Tells the library we are using the blue DHT11 model

DHT dht(DHTPIN, DHTTYPE); // Creates the sensor controller

void setup() {
  Serial.begin(115200);
  dht.begin();
  Serial.println("DHT11 test starting...");
}

void loop() {
  delay(2000);                     // The DHT11 needs 2 seconds between readings

  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();  // Reads in Celsius

  // Check if the sensor failed to send numbers
  if (isnan(humidity) || isnan(temperature)) {
    Serial.println("Failed to read from DHT11");
    return;                        // Skip the rest of the loop and try again
  }

  Serial.print("Temp: ");
  Serial.print(temperature);
  Serial.print(" °C   Humidity: ");
  Serial.print(humidity);
  Serial.println(" %");
}
```

3. Click **Upload**, then open **Tools $\rightarrow$ Serial Monitor** (make sure the dropdown is set to **`115200`**).
4. **Expected Result:** Every 2 seconds, you will see something like `Temp: 24.30 °C   Humidity: 48.00 %`. Gently breathe warm air onto the blue grid of the sensor—both numbers should rise!

> **Troubleshooting Step 1 (Do not move to Step 2 until this works!):**
> * *Seeing "Failed to read from DHT11"?* Unplug USB and check: (1) Are your Red (`+`) and Black (`-`) wires on the right pins? (2) Are both Yellow wires pushed all the way into **Row 5** (`5A` and `5B`)? (3) Did you install the Adafruit DHT library?

---

## Step 2: Add the Vibration Switch

Keep all your DHT11 wires in place! We are simply adding 4 new wires for the vibration sensor.

### 2A. Wire the Vibration Switch (USB Unplugged!)
Look at the pin labels on your vibration module:
* If it has 3 pins: **`VCC`**, **`GND`**, and **`DO`** (or `OUT`).
* If it has 4 pins (`VCC`, `GND`, `DO`, `AO`): Use **`DO`** (Digital Out) and leave **`AO`** empty.

**Power & Ground (2 Wires):**
| Wire # | Color | Push **Female End** onto... | Push **Male End** into Breadboard... |
| :--- | :--- | :--- | :--- |
| **7** | **RED** | Vibration **`VCC`** or **`+`** pin | **`+` (Red) Rail, Hole 3** |
| **8** | **BLACK** | Vibration **`GND`** or **`-`** pin | **`-` (Blue) Rail, Hole 3** |

**Signal Bridge in Row 10 (2 Orange Wires):**
| Wire # | Color | Push **Female End** onto... | Push **Male End** into Breadboard... |
| :--- | :--- | :--- | :--- |
| **9** | **ORANGE** | Vibration **`DO`** or **`OUT`** pin | Hole **`10A`** (Row 10, Column A) |
| **10** | **ORANGE** | ESP32 **`D27`** pin (Left side) | Hole **`10B`** (Row 10, Column B) |

### 2B. Visual Checkpoint (After Step 2)
```
   MAIN GRID (Rows 5 and 10)                      POWER RAILS (Top 3 holes)
     E     D     C       B         A               - (Blue)     + (Red)
Row 5:  .  .     .    [YELLOW]  [YELLOW]     Hole 1: [BLACK]     [RED]    <-- ESP32
  ...                                        Hole 2: [BLACK]     [RED]    <-- DHT11
Row 10: .  .     .    [ORANGE]  [ORANGE]     Hole 3: [BLACK]     [RED]    <-- Vibration
```

### 2C. Upload & Test Step 2
1. **Plug in your USB cable.**
2. Replace your code in Arduino IDE with this updated version that reads **both** sensors:

```cpp
#include "DHT.h"

#define DHTPIN 4
#define DHTTYPE DHT11
#define VIBRATION_PIN 27

DHT dht(DHTPIN, DHTTYPE);

void setup() {
  Serial.begin(115200);
  dht.begin();
  pinMode(VIBRATION_PIN, INPUT);
  Serial.println("DHT11 + Vibration test starting...");
}

void loop() {
  delay(2000);

  // --- 1. Read DHT11 ---
  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();

  if (isnan(humidity) || isnan(temperature)) {
    Serial.print("Failed to read from DHT11   |   ");
  } else {
    Serial.print("Temp: ");
    Serial.print(temperature);
    Serial.print(" °C   Humidity: ");
    Serial.print(humidity);
    Serial.print(" %   |   ");
  }

  // --- 2. Read Vibration ---
  int vibration = digitalRead(VIBRATION_PIN);
  // Most vibration modules output LOW when shaken ("active LOW")
  if (vibration == LOW) {
    Serial.println("VIBRATION DETECTED!");
  } else {
    Serial.println("No vibration");
  }
}
```

3. Click **Upload** and check the Serial Monitor.
4. **Expected Result:** When still, it prints `No vibration`. When you tap the table or flick the sensor continuously for 2 seconds, it prints **`VIBRATION DETECTED!`**.

> **Troubleshooting Step 2:**
> * *Is it backwards (says "VIBRATION DETECTED!" when completely still, and "No vibration" when tapped)?* Nothing is wired wrong! Some modules use opposite logic. Simply change `if (vibration == LOW)` in the code to `if (vibration == HIGH)` and re-upload.
> * *Too sensitive or not sensitive enough?* Your module likely has a tiny blue square with a Phillips-head screw on it (a sensitivity dial). Gently turn it with a small screwdriver until the module's LED stays off when still and flickers when you tap the table.

---

## Step 3: Add the Water Level Sensor (Analog)

Keep your DHT11 and Vibration sensors connected! We are adding the final 4 wires for the water sensor.

### 3A. Wire the Water Level Sensor (USB Unplugged!)
Look at the 3 pins at the top of the water sensor: **`-`**, **`+`**, and **`S`**.

**Power & Ground (2 Wires):**
| Wire # | Color | Push **Female End** onto... | Push **Male End** into Breadboard... |
| :--- | :--- | :--- | :--- |
| **11** | **RED** | Water Sensor **`+`** pin | **`+` (Red) Rail, Hole 4** |
| **12** | **BLACK** | Water Sensor **`-`** pin | **`-` (Blue) Rail, Hole 4** |

**Signal Bridge in Row 15 (2 Green Wires):**
| Wire # | Color | Push **Female End** onto... | Push **Male End** into Breadboard... |
| :--- | :--- | :--- | :--- |
| **13** | **GREEN** | Water Sensor **`S`** (or `A0`) pin | Hole **`15A`** (Row 15, Column A) |
| **14** | **GREEN** | ESP32 **`D34`** pin (Left side) | Hole **`15B`** (Row 15, Column B) |

*(Why `D34`? When we turn on Wi-Fi in later phases, many ESP32 analog pins stop working. Pin `D34` belongs to a special group called ADC1 that keeps working reliably even when Wi-Fi is active!)*

### 3B. Visual Checkpoint (Complete Phase 1 Wiring)
```
   MAIN GRID (Rows 5, 10, and 15)                 POWER RAILS (Top 4 holes)
     E     D     C       B         A               - (Blue)     + (Red)
Row 5:  .  .     .    [YELLOW]  [YELLOW]     Hole 1: [BLACK]     [RED]    <-- ESP32
  ...                                        Hole 2: [BLACK]     [RED]    <-- DHT11
Row 10: .  .     .    [ORANGE]  [ORANGE]     Hole 3: [BLACK]     [RED]    <-- Vibration
  ...                                        Hole 4: [BLACK]     [RED]    <-- Water Sensor
Row 15: .  .     .    [GREEN]   [GREEN]
```

**On your ESP32 pins:**
* **Left Side:** `D34` (Green), `D27` (Orange)
* **Right Side:** `D4` (Yellow), `GND` (Black), `3V3` (Red)

### 3C. Upload & Test All 3 Sensors Together
1. **Plug in your USB cable.**
2. Paste this complete Phase 1 code into Arduino IDE and click **Upload**:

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
  // Analog pins like D34 don't need pinMode()
  Serial.println("Phase 1 complete – all three sensors running!");
}

void loop() {
  delay(2000);

  // 1. Temperature & Humidity
  float humidity = dht.readHumidity();
  float temperature = dht.readTemperature();

  if (isnan(humidity) || isnan(temperature)) {
    Serial.print("DHT fail  |  ");
  } else {
    Serial.print("T:");
    Serial.print(temperature, 1);    // Shows 1 decimal place
    Serial.print("C  H:");
    Serial.print(humidity, 0);       // Shows whole numbers
    Serial.print("%  |  ");
  }

  // 2. Vibration
  int vib = digitalRead(VIBRATION_PIN);
  Serial.print(vib == LOW ? "VIB:YES  |  " : "VIB:no   |  ");

  // 3. Water Level (Prints a number from 0 = dry to 4095 = submerged)
  int waterRaw = analogRead(WATER_PIN);
  Serial.print("Water raw: ");
  Serial.println(waterRaw);
}
```

3. Open the **Serial Monitor** (`115200`).
4. **Expected Result:** You should see a tidy dashboard line every 2 seconds:
   ```
   T:23.8C  H:51%  |  VIB:no   |  Water raw: 0
   ```
5. **Test the water sensor:** Grab a small cup of water. Dip **only the bottom gold-striped probe lines** into the water (keep the top pins and electronics completely dry!). You should see `Water raw:` jump up into the `1000–3000` range. Take it out and dry it off with a paper towel when done!

---

## Phase 1 Completion Checklist

* \[ \] **DHT11:** Prints live temperature and humidity (and rises when breathed on)
* \[ \] **Vibration:** Changes to `VIB:YES` when tapped
* \[ \] **Water Level:** Changes from `0` (dry) to `1000+` when dipped in water
* \[ \] **Understanding:** I can explain why each sensor's signal wire shares a row (`5`, `10`, `15`) with its matching ESP32 wire

**Next Step:** Once all three sensors are printing clean numbers on your screen, you're ready to move on to **`03-phase2-backend.md`**!