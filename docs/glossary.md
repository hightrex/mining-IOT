# Glossary — Hardware Words in Plain English

Look here when a word in the guides is new.

| Word | Meaning |
|------|---------|
| **Breadboard** | A plastic board with holes joined by hidden metal strips. Lets you connect wires without soldering. |
| **Row** | A short group of 5 connected holes (`a–e` or `f–j`) on a breadboard. |
| **Rail** | A long strip of connected holes along the edge, marked + and −. Used for power and ground. |
| **Centre gap** | The channel in the middle of a breadboard. The two halves of a row are not connected across it. |
| **Jumper / DuPont cable** | A cable with a connector at each end, used for wiring. |
| **Male end** | The end with a metal pin sticking out. Plugs into a hole. |
| **Female end** | The end with a hole. Pushes onto a pin. |
| **Pin** | A metal leg or connector on a board or module. |
| **GPIO** | General-purpose input/output. A pin your code can read or control. "GPIO27" is pin 27. |
| **Module** | A small circuit board with a sensor and helper parts already attached. |
| **Voltage (V)** | Electrical "pressure". The ESP32 works at 3.3 V on its pins. |
| **3V3 / VCC / +** | The power pin or wire. 3V3 on your board gives 3.3 V. |
| **GND / −** | Ground, the return path for electricity. All parts share it. |
| **Signal** | A wire that carries information, not power. |
| **Digital** | A signal with two states: HIGH (3.3 V) or LOW (0 V). |
| **Analog** | A signal that can be any voltage in a range. Needs an ADC to become a number. |
| **ADC** | Analog-to-digital converter. Turns a voltage into a number (0–4095 on the ESP32). |
| **ADC1 / ADC2** | The ESP32 has two ADC groups. ADC2 pins don't work for analog reads while Wi-Fi is on, so use ADC1 pins (GPIO32–39). |
| **HIGH / LOW** | The two digital states. HIGH ≈ 3.3 V, LOW ≈ 0 V. |
| **Active LOW** | A signal that goes LOW when something happens (e.g. vibration). Some modules are active HIGH instead. |
| **Short circuit** | An accidental direct connection between power and ground. Can damage parts. |
| **Polarity** | Which way power flows. Connecting + and − backwards can destroy a sensor. |
| **Potentiometer** | The small screw knob on a module. Adjusts how sensitive it is. |
| **Pull-up resistor** | A resistor that holds a signal line HIGH when nothing else drives it. Many modules include one already. |
| **Resistor** | A part that limits current. Measured in ohms (Ω). |
| **Voltage divider** | Two resistors that lower a voltage, such as 5 V down to 3.3 V. Used in the HC-SR04 stretch goal. |
| **Baud rate** | Speed of serial communication. Must match on both sides (115200 in our code). |
| **Serial Monitor** | The Arduino IDE window that shows text sent from the ESP32 over USB. |
| **Sketch** | An Arduino program (a `.ino` file). |
| **Upload / flash** | Sending your compiled sketch to the ESP32. |
| **EN button** | Reset button on the ESP32. Restarts your sketch. |
| **BOOT button** | Held during upload on some boards to enter upload mode. |
| **Multimeter** | A tool that measures voltage and continuity. Optional. |
| **OT** | Operational technology: the equipment and controls that run physical plants such as mines. |
