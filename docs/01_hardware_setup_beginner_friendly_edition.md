# 01 — Hardware Setup: Breadboard, Pins, and Your First Wires

You have already done the hardest "first": your board powers on and the Blink test works! 
This guide teaches you the rest of the hardware basics from scratch so Phase 1 feels easy and stress-free.

**How to use this guide:** Read Sections 1–4 once just to get the big picture (you don't need to memorize anything). Then, follow the step-by-step checklist in **Section 5** to build your first circuit.

---

## 1. The 3-Minute Electronics Crash Course

Every sensor you use only needs three types of connections. Think of it like a **water pipe system**:

| Connection Type | Printed on Sensor As | What It Does (Water Analogy) | Wire Color We Use |
| :--- | :--- | :--- | :--- |
| **Power** | `VCC`, `+`, `3V3` | **Water pressure:** Supplies 3.3 volts of energy to turn the sensor on. | **RED** |
| **Ground** | `GND`, `-` | **The drain pipe:** Completes the loop so electricity can flow back out. | **BLACK** |
| **Signal** | `DATA`, `OUT`, `DO`, `AO`, `S`, `I/O` | **The water gauge:** Sends information from the sensor back to your ESP32. | **YELLOW / ORANGE / GREEN** |

### Digital vs. Analog Signals (Briefly)
* **Digital:** Only has two answers—**YES** (3.3 V) or **NO** (0 V). *Example: "Is something vibrating right now?"*
* **Analog:** Measures a smooth range of levels from `0` to `4095`. *Example: "How high is the water level?"*

> **Why your sensors are easy to use:** Your sensors come mounted on tiny circuit boards ("modules") that already have protective resistors and status lights built in. You don't need to build complex circuits—just connect the wires!

---

## 2. Your Board: ESP32 DevKit V1

Keep your `ESP32-DevKit-V1-Pinout-Diagram.png` open on your screen as a map.

* **Pins:** The metal legs sticking out along the edges.
* **GPIO:** Stands for *General-Purpose Input/Output*. When our code says "read pin 27," it looks at the pin labeled `D27` (or `27`) on your board.

Hold the ESP32 with the **USB port at the bottom** and the **silver antenna at the top**:

```text
         [ Silver Antenna (TOP) ]
   LEFT SIDE                  RIGHT SIDE
   EN                         D23
   VP                         D22
   VN                         TX0
   D34  <-- Water Signal      RX0
   D35                        D21
   D32                        D19
   D33                        D18
   D25                        D5
   D26                        TX2
   D27  <-- Touch / Vibration RX2
   D14                        D4   <-- Temp/Humidity (DHT11)
   D12                        D2   (Onboard Blue LED)
   D13                        D15
   GND  <-- Ground            GND  <-- Ground
   VIN  (5V - DO NOT USE)     3V3  <-- Power (3.3V)
         [ USB Port (BOTTOM) ]
```

### Pins You Will Use in This Project
* **`3V3` (Bottom Right):** Powers all your sensors.
* **`GND` (Second from bottom, either side):** Ground for all your sensors.
* **`D4`, `D27`, `D34`:** Signal pins for your sensors.
* ⚠️ **Avoid `VIN`:** That pin outputs 5 Volts, which can damage 3.3V sensors.

---

## 3. How Your Breadboard Works (No Guessing!)

A breadboard has no electronics inside—it is just a plastic block with hidden metal clips underneath that connect certain holes together.

### Step A: Set up your board orientation
1. Place the breadboard on your desk with the letters **`E D C B A`** at the top (just like in your photo).
2. We are **only** using two sections on the right side:
   * The main grid labeled **`E D C B A`**
   * The thin power strip on the far right with the **`-` (blue)** and **`+` (red)** lines.
   * *(Completely ignore the `J I H G F` half on the left and the far-left power strip.)*

### Step B: Ignore the printed numbers!
The numbers printed along the plastic (`5`, `10`, `15`...) sit *between* the holes and do not line up accurately. **Ignore them.**

Instead, count the horizontal lines of holes yourself starting from the top:
* **Row 1** is the very first line of 5 holes (`E, D, C, B, A`) directly under the printed letters.
* **Row 10** is the 10th line of holes down from the top.

> 💡 **Pro Tip (Do this now!):** Count down 10 rows from the top and stick a tiny piece of masking tape or sticky note on the plastic edge next to **Row 10** (and **Row 5** and **Row 15**). You will never have to count holes again!

### Step C: The 3 Golden Rules of Breadboard Connections

```text
   MAIN GRID (Rows connect sideways)      POWER RAILS (Columns connect vertically)
     E   D   C   B   A                      - (Blue)   + (Red)
Row 1: [ o - o - o - o - o ]                    |          |
Row 2: [ o - o - o - o - o ]                    o          o
Row 3: [ o - o - o - o - o ]                    |          |
  ...                                           o          o
Row 10:[ o - o - o - o - o ]                    |          |
                                           (Stay in top 10 holes!)
```

1. **Horizontal Rows (`E` through `A`) are connected:** Underneath the plastic, holes `10E`, `10D`, `10C`, `10B`, and `10A` all touch the **exact same metal clip**.
   * *What this means for you:* If you plug a sensor wire into **10A** and an ESP32 wire into **10B**, they are connected! It doesn't even matter which wire goes in `10A` and which goes in `10B`—as long as both are in **Row 10**, they are joined together.
2. **Vertical Power Rails (`-` and `+`) are connected:** Every hole going straight down the blue `-` column is connected together. Every hole going straight down the red `+` column is connected together.
   * *Note:* Your power rails have a break in the middle of the board, so always stay in the **top 10 holes** of the rail strip.
3. **The Main Grid and Power Rails do NOT touch:** Nothing in rows `1–10` connects to the `+` or `-` rails unless you bridge them with a wire.

---

## 4. Your Cables (Male-to-Female)

Look at the two ends of your DuPont jumper wires:
* **Male end:** Has a solid metal pin sticking out. $\rightarrow$ **Plugs into the breadboard holes.**
* **Female end:** Has a hollow plastic socket. $\rightarrow$ **Pushes onto the metal pins of your ESP32 and sensors.**

Because both your ESP32 and your sensors stay flat on your desk next to the breadboard, you have plenty of room to see every label clearly!

---

## 5. Golden Safety Rules

Before plugging in your USB cable, always check these 4 rules:
1. **Unplug the USB cable** before adding, moving, or removing any wires.
2. **Wire Power (`RED`) and Ground (`BLACK`) first**, and Signal (`COLORED`) last.
3. **Check for shorts:** Make sure no `RED` wire (`3V3`) ever shares a row or rail with a `BLACK` wire (`GND`).
4. **Water safety:** Keep liquids away from the ESP32 and breadboard. Only the gold-striped probe tip of the water sensor ever touches water.

*(Good news: Plugging a signal wire into the wrong GPIO pin won't break anything—your code just won't read a signal until you move it to the right pin!)*

---

## 6. Hands-On Practice: Wire Your First Sensor (Touch Module)

Let's practice the exact wiring pattern you will use for every sensor in this project.

**What you need:**
* ESP32 board (unplugged!)
* Breadboard
* TTP223B Touch Module *(If you don't have this module, skip ahead to `02-phase1-bench.md` and use the vibration module instead)*
* **6 Male-to-Female wires:** 2 Red, 2 Black, 2 Orange

### Step 1: Build the Power & Ground Highways (4 Wires)
We are going to bring 3.3V power and Ground from your ESP32 onto the breadboard's right-hand rail strip so any sensor can tap into them.

| Wire # | Color | Push **Female End** onto... | Push **Male End** into Breadboard... |
| :---: | :--- | :--- | :--- |
| **1** | **RED** | ESP32 **`3V3`** pin (bottom right) | **`+` (Red) Rail**, 1st hole at the top |
| **2** | **BLACK** | ESP32 **`GND`** pin (right above `3V3`) | **`-` (Blue) Rail**, 1st hole at the top |
| **3** | **RED** | Touch Module **`VCC`** pin | **`+` (Red) Rail**, 2nd hole from the top |
| **4** | **BLACK** | Touch Module **`GND`** pin | **`-` (Blue) Rail**, 2nd hole from the top |

*(Note: Wires #1 and #2 will stay plugged in for the entire project!)*

### Step 2: Connect the Signal Bridge (2 Orange Wires)
Now we connect the Touch Module's signal pin (`I/O`) to the ESP32 (`D27`) by meeting in **Row 10** of the main grid.

| Wire # | Color | Push **Female End** onto... | Push **Male End** into Breadboard... |
| :---: | :--- | :--- | :--- |
| **5** | **ORANGE** | Touch Module **`I/O`** pin | Hole **10A** (Row 10, Column A) |
| **6** | **ORANGE** | ESP32 **`D27`** pin (left side) | Hole **10B** (Row 10, Column B) |

*(Remember: Because `10A` and `10B` are connected underneath, it doesn't matter which orange wire goes into `10A` and which goes into `10B`!)*

### Step 3: Visual Verification Checkpoint
Compare your breadboard to this diagram before plugging in the USB cable:

```text
   MAIN GRID (Count down 10 rows from top)        POWER RAILS (Top 2 holes)
     E     D     C       B         A               - (Blue)     + (Red)
Row 10: .  .     .    [ORANGE]  [ORANGE]     Hole 1: [BLACK]     [RED]    <-- From ESP32
                                             Hole 2: [BLACK]     [RED]    <-- To Sensor
```

**Pre-Power Checklist:**
- [ ] Both **RED** wires are in the **`+`** rail column.
- [ ] Both **BLACK** wires are in the **`-`** rail column.
- [ ] Both **ORANGE** wires are side-by-side in **Row 10** (`10A` and `10B`).
- [ ] All female ends are pushed firmly onto the correct metal pins (check the tiny text printed next to each pin!).

---

## 7. Run the Test Code

1. **Plug the USB cable** into your ESP32. Look at the touch module—a tiny LED on the module should light up (or blink briefly), confirming it has power.
2. Open **Arduino IDE**, select your ESP32 board and COM port (just like you did for Blink), and paste this code:

```cpp
#define TOUCH_PIN 27          // Tells the ESP32 to listen on pin D27

void setup() {
  Serial.begin(115200);       // Starts communication with your computer
  pinMode(TOUCH_PIN, INPUT);  // Sets D27 to listen for signals
}

void loop() {
  int state = digitalRead(TOUCH_PIN);   // Reads HIGH (touched) or LOW (not touched)
  
  if (state == HIGH) {
    Serial.println("TOUCHED!");
  } else {
    Serial.println("not touched");
  }
  
  delay(300);                           // Waits 0.3 seconds before checking again
}
```

3. Click **Upload** (the right-pointing arrow button).
4. Once uploaded, open **Tools $\rightarrow$ Serial Monitor**.
5. At the bottom-right corner of the Serial Monitor window, change the baud rate dropdown to **`115200`**.
6. You should see `not touched` scrolling down the screen. Touch the circular pad on the sensor with your finger—it should immediately change to **`TOUCHED!`**

> **Troubleshooting:**
> * *Screen is blank?* Press the small **`EN`** (reset) button on your ESP32 once.
> * *Seeing weird symbols/gibberish?* Make sure the Serial Monitor dropdown is set to **`115200`**.
> * *Stuck on "not touched"?* Unplug USB and double-check that both orange wires are in the exact same row (Row 10) and pushed all the way down.

---

## Ready for Phase 1?

- [x] ESP32 powers on and Blink works
- [ ] I understand that Red = Power (`3V3`), Black = Ground (`GND`), and Colored = Signal
- [ ] I know how to find **Row 10** and understand that `10A` and `10B` are connected together
- [ ] I successfully wired the touch module and saw `TOUCHED!` in the Serial Monitor

**Next Step:** When you're ready to move on to your project sensors, unplug the USB cable, remove Wires #3–#6 (keep Wires #1 and #2!), and open **`02-phase1-bench.md`**.