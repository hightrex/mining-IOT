# 01 — Hardware Setup: Breadboard, Pins and Your First Wires

You have already done the hardest "first": the board powers on and Blink works.
This guide teaches the rest of the hardware basics from scratch, so Phase 1 feels easy.

Read it once, then do the practice wire in section 8.

---

## 1. Electronics in five minutes

You only need these ideas.

**Power, ground and signal.** Every sensor needs three kinds of connection:

| Wire | Printed on the module as | What it does |
|------|--------------------------|--------------|
| Power | `VCC`, `+`, `3V3` | Supplies the energy. On your ESP32 this pin gives 3.3 volts. |
| Ground | `GND`, `-` | The return path. Every part must share the same ground. |
| Signal | `DATA`, `OUT`, `DO`, `AO`, `S`, `I/O` | Carries information back to the ESP32. |

**Water-pipe picture:** power is the pressure pushing water in, ground is the drain pipe back out, and the signal is a little gauge that tells you what the sensor sees. Without both the supply and the drain, nothing flows.

**Digital vs analog signals:**

- **Digital** = only two states: HIGH (about 3.3 V) or LOW (0 V). Example: "is it vibrating, yes or no?"
- **Analog** = a smooth range of voltages. The ESP32 turns it into a number from 0 to 4095. Example: the water level sensor.

**Module vs bare sensor.** Your sensors are small boards ("modules") with extra parts already soldered on, such as resistors and a status LED. That is why you can plug them straight in without building any circuit.

**The three rules that keep hardware alive:**

1. 3V3 and GND must **never touch each other** (that is a short circuit).
2. Power goes to power pins, ground goes to ground pins. Swapping them can destroy a sensor.
3. Unplug USB before changing wires.

---

## 2. Your board: ESP32 DevKit V1

You uploaded the pinout diagram (`ESP32-DevKit-V1-Pinout-Diagram.png`). Keep it open on a second screen. It is your map.

A **pin** is one of the metal legs along the two long edges. A **GPIO** ("general-purpose input/output") is a pin the code can read or control. The number is its name: GPIO27 is pin number 27 in your code.

Hold the board with the USB port at the bottom and the silver antenna at the top. The pins we use in this project are:

```
        antenna (top)
  LEFT SIDE                 RIGHT SIDE
  EN                        D23
  VP                        D22
  VN                        TX0
  D34   <- water signal     RX0
  D35                       D21
  D32                       D19
  D33                       D18
  D25   (stretch goals)     D5
  D26                       TX2
  D27   <- vibration        RX2
  D14                       D4    <- DHT11 data
  D12                       D2    (onboard LED)
  D13                       D15
  GND   <- ground           GND   <- ground
  VIN   (5 V, avoid)        3V3   <- power
        USB port (bottom)
```

Use these three pins for power and ground:

| Pin | Where | Use |
|-----|-------|-----|
| `3V3` | bottom of the right side | Power for all sensors |
| `GND` | second from the bottom, either side | Ground for all sensors |
| `VIN` | bottom of the left side | Do **not** use for now (that is 5 V from USB) |

How to find a pin: look for the tiny printed label next to each pin (for example `D27` or `27`). The label is the GPIO number.

Pins to avoid for sensors: `TX0`, `RX0` (used by USB/Serial), `EN` (reset), and GPIO12 (can stop the board booting). The ones in the table above are all safe.

**Analog rule:** for analog sensors use GPIO32 to GPIO39 only (the water sensor uses GPIO34). Other analog-capable pins stop working once Wi-Fi is on.

---

## 3. The breadboard (yours)

Your photo shows a full-size breadboard in four pieces: two thin **rail strips** (with the red `+` and blue `-` lines) and two **main halves** (one marked `J I H G F`, one marked `E D C B A`). That is normal. The pieces clip together at the sides, but each piece works on its own.

We use only:

- **the half marked `E D C B A`** (the right-hand main half in your photo)
- **the rail strip right next to it** (the right-hand strip, touching column A)

Ignore the other half and the other strip.

### Keep it the way your photo shows it

You do not need to rotate anything. Place the board so the letters are at the top, like in your photo. Then:

- the half we use reads `E D C B A` from left to right, and **column A is the one touching the rail strip**
- the rail strip is on the right. Its left column (blue line) is `−`, its right column (red line) is `+`

### Forget the printed numbers

The numbers printed on the board (0, 5, 10 …) sit **between** the hole rows and do not line up with them. **Do not use them.** Instead we count the holes ourselves:

> **Hole row 1** is the first line of holes directly under the letters `E D C B A`.
> **Hole row 2** is the next line down, and so on.
> A "hole row" is one horizontal line of 5 holes: E, D, C, B, A.

A hole's name is its hole-row number plus its column letter. `5A` is the 5th line of holes from the top, in column A.

**How to find row 5, 10 or 15:** put your finger on hole row 1 and count down, saying the numbers out loud. Then stick a small piece of tape on the plastic beside rows 5, 10 and 15 (on the left edge of the half, next to column E). Now you never have to count again.

### What it looks like

```
   J  I  H  G  F          E  D  C  B  A        −  +
  (not used)            (the half we use)     (rail strip we use)
                      
                          o  o  o  o  o        o  o      hole row 1  (rail hole 1)
                          o  o  o  o  o        o  o      hole row 2  (rail hole 2)
                          o  o  o  o  o        o  o      hole row 3  (rail hole 3)
                          o  o  o  o  o        o  o      hole row 4  (rail hole 4)
                          o  o  o  o  o        o  o      hole row 5
                          ...                  ...
                                           rail strip break (lines stop here)
```

The rail holes and the hole rows are *separate things*. The picture puts them side by side only to save space. "Rail hole 2" is the 2nd hole from the top of that rail column. It has nothing to do with hole row 2.

### The rules

1. **In each hole row, E D C B A are connected.** So `10A`, `10B`, `10C`, `10D` and `10E` are all one electrical point.
2. **This half is NOT connected to the other half.** The gap in the middle keeps them apart.
3. **On the rail strip, every hole down one column is connected.** The `−` column is one wire, the `+` column is another.
4. **Your rails have a break in the middle.** A cable in the top half is not connected to a cable in the bottom half. Stay in the top half: the first 10 holes at the top of each rail column.
5. **The rail strip is a separate piece.** Nothing in the hole rows touches the rails unless a cable joins them. In our wiring, no cable does that. The sensors and the ESP32 are the links.
6. **Trust the printing on the rail strip:** blue line and `−` = ground, red line and `+` = power.

A breadboard has no electronics. It is just a very tidy junction box.

---

## 4. Your cables (male-to-female) and how we will wire

DuPont cables have two kinds of ends:

- **Male** = has a metal pin sticking out. It plugs into a breadboard hole.
- **Female** = has a hole. It pushes onto a metal pin.

Your ESP32 pins are male and the sensor module pins are male. Your cables are male-to-female. So the plan is:

> The **female end** goes onto a pin of the ESP32 or the sensor module.
> The **male end** goes into the breadboard.

That means the ESP32 and the sensors both sit on the desk next to the breadboard. Only the cable ends go into the breadboard. This is simple and avoids the problem that a wide ESP32 board covers most of a small breadboard.

### The shared power and ground rails (do this once)

```
ESP32 3V3  ──cable──> + rail        (carries 3.3 V to every sensor)
ESP32 GND  ──cable──> - rail        (carries ground to every sensor)
```

Then each sensor needs:

```
Sensor VCC ──cable──> + rail
Sensor GND ──cable──> - rail
Sensor signal ──cable──> a numbered row (say row 10)
ESP32 GPIO pin ──cable──> the same numbered row (row 10, another hole)
```

The last two lines are the trick: both cables end in the **same row**, so the breadboard joins the sensor's signal to the ESP32 pin.

### Colour plan (makes mistakes easy to spot)

| Colour | Used for |
|--------|----------|
| **Red** | Power (3.3 V): ESP32 `3V3` and each sensor's power pin |
| **Black** (or brown) | Ground: ESP32 `GND` and each sensor's ground pin |
| **Yellow** | DHT11 signal (2 cables) |
| **Orange** | GPIO27 signal: touch practice, then vibration (2 cables) |
| **Green** | Water sensor signal (2 cables) |
| **Blue** | Optional water-power improvement, later (2 cables) |

**Only red and black cables go into the rail strip.** Coloured signal cables go into hole rows 5, 10 and 15, in columns A and B (count the holes, ignore the printed numbers).

The full picture of every cable is in [wiring-map.md](wiring-map.md). If you are short of one colour, use any colour and tag each end with a bit of tape.

---

## 5. Safety rules (memorise these)

1. **Unplug USB before changing any wire.**
2. Wire **power and ground first**, signal last.
3. Before plugging USB back in, check: is anything red/3V3 touching anything black/GND? Do both of the sensor's power cables go where they should?
4. Never connect 5 V (`VIN`) to a signal pin. ESP32 signal pins only tolerate 3.3 V.
5. If anything gets warm, or smells hot, unplug USB at once.
6. Keep liquids away from the board. For the water sensor, only the sensor's long probe goes in the water.

Good news: connecting a signal cable to the wrong GPIO is almost always harmless. The code just reads nothing. So mistakes in signal wiring cost you time, not parts.

---

## 6. Which sensor gets which pin

| Sensor | Signal pin | Type | Power |
|--------|-----------|------|-------|
| DHT11 | GPIO4 | digital (special protocol) | 3V3 |
| Vibration switch | GPIO27 | digital | 3V3 |
| Water level | GPIO34 | analog | 3V3 (later: switched from a GPIO) |
| Touch module (practice) | GPIO27 | digital | 3V3 |

Both the touch module and the vibration switch use GPIO27. You will only have one of them connected at a time.

---

## 7. Power strategy for the water sensor

Water sensors corrode if power flows through the probes all the time. For Phase 1 we power it from 3V3 and keep it dry unless testing. Later, in an optional improvement, you power it from a GPIO so it is only on for 50 ms per reading.

---

## 8. Practice wire #1 — touch module

Goal: connect one module with three cables and read it. It is a throw-away exercise to learn the pattern. Every other sensor repeats it.

You need: ESP32, breadboard, TTP223B touch module, 6 male-to-female cables.
(No touch module? Skip this section and go to [02-phase1-bench.md](02-phase1-bench.md). Step 2 there uses the same pattern with the vibration module.)

### Wiring (USB unplugged)

Read the tiny labels on the touch module. Typical labels are `VCC`, `I/O` and `GND`. The order can differ between modules, so trust the labels, not the position.

| # | Colour | Female end (onto a pin) | Male end (into the breadboard) |
|---|--------|------------------------|--------------------------------|
| 1 | RED | ESP32 `3V3` | + rail, hole 1 (first hole at the top) |
| 2 | BLACK | ESP32 `GND` (right side, just above `3V3`) | − rail, hole 1 |
| 3 | RED | touch module `VCC` | + rail, hole 2 |
| 4 | BLACK | touch module `GND` | − rail, hole 2 |
| 5 | ORANGE | touch module `I/O` | **10A** |
| 6 | ORANGE | ESP32 `D27` | **10B** |

Cables 1 and 2 stay in place for the whole project. Cables 3 to 6 come out when you move on to the DHT11.

"Rail hole 1" means the first hole at the top of that rail line.

### What your breadboard should look like now

```
 RAIL STRIP  (the strip on the right, touching column A; look at its top end)
 rail hole      −  (blue)      +  (red)
     1          BLACK          RED
     2          BLACK          RED
     3          .              .
     4          .              .

 MAIN AREA  (the 5 columns next to that strip; count hole rows from the top)
 hole row       E        D        C        B        A
   10           .        .        .        ORANGE   ORANGE
```

(Hole row 10 = the 10th line of holes from the top. The rows in between are empty.)

And on the ESP32 (USB at the bottom):

```
  LEFT SIDE                       RIGHT SIDE
  D27  <-- ORANGE                 GND  <-- BLACK
                                  3V3  <-- RED
```

Check list before USB goes back in:

- [ ] Both RED cables have their male end in the + rail
- [ ] Both BLACK cables have their male end in the − rail
- [ ] The two ORANGE cables are in `10A` and `10B` (same row, same side of the gap)
- [ ] Each female end is pushed fully onto its pin and is on the right pin
- [ ] No cable is pushed in half-way

### Code

```cpp
#define TOUCH_PIN 27          // the GPIO the signal cable goes to

void setup() {
  Serial.begin(115200);       // start the USB serial link at 115200 baud
  pinMode(TOUCH_PIN, INPUT);  // we only read this pin, we don't drive it
}

void loop() {
  int state = digitalRead(TOUCH_PIN);   // HIGH or LOW
  Serial.println(state == HIGH ? "TOUCHED" : "not touched");
  delay(300);                           // wait 0.3 s
}
```

What the Arduino-specific parts mean:

- `setup()` runs once at power-on. `loop()` then runs forever.
- `Serial.begin(115200)` opens a text channel to your computer. Both sides must use the same speed ("baud rate").
- `pinMode(pin, INPUT)` says the pin listens. `digitalRead()` returns `HIGH` (3.3 V) or `LOW` (0 V).

### Run it

1. Plug USB in. The module's small LED should light up (that means it has power).
2. In Arduino IDE: select the board and port as you did for Blink, then Upload.
3. Open **Tools → Serial Monitor**, and set the baud drop-down (bottom right) to **115200**.
4. You should see `not touched` repeating. Put a finger on the pad and it changes to `TOUCHED`.

If the screen is empty, press the **EN** button on the ESP32 once. If you see strange characters, the baud rate is wrong.

### What you just learned

- Power and ground rails feed every module.
- A signal cable and an ESP32 cable meet in the same row.
- You can read a pin and see the result on your computer.

That is the whole skill. Everything else is more of the same.

---

## 9. Optional: a multimeter

A multimeter measures voltage, and it can beep when two points are connected (continuity mode). It is handy for checking whether the + rail really has 3.3 V, but you can finish this whole project without one. A module's power LED is a good-enough "is it powered?" check.

---

## 10. Common beginner mistakes

| Mistake | Result | Prevention |
|---------|--------|------------|
| Changing wires with USB plugged in | Risk of shorts | Always unplug first |
| Cable not pushed all the way in | Sensor reads nothing | Push until it sits firmly; tug gently |
| Signal cables in different rows | No data | Both cables must share a row, same side of the gap |
| Power and ground swapped | Sensor may heat up or die | Check labels; wire power first |
| Using a split rail across the gap | One half unpowered | Check for the stripe gap |
| Charge-only USB cable | Board missing from port list | Already solved (Blink works) |
| Wrong board selected in Arduino IDE | Upload fails | Tools → Board → "ESP32 Dev Module" |

---

## Checklist before Phase 1

- [x] ESP32 powers on and Blink works
- [ ] I can say what power, ground and signal wires are
- [ ] I can explain which breadboard holes are connected to each other
- [ ] I know where `3V3`, `GND`, `D4`, `D27` and `D34` are on my board
- [ ] I completed the touch (or vibration) practice wire and saw output in the Serial Monitor

→ Next: [02-phase1-bench.md](02-phase1-bench.md)