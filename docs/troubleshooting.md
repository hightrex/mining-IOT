# Troubleshooting Guide

Use this when something does not work.  
Start at the top of the relevant section and work down.

---

## ESP32 not detected / Upload fails

| Symptom | Likely cause | Fix |
|---------|--------------|-----|
| No port appears | Charge-only cable or missing driver | Try another cable. Install CP2102 or CH340 driver. |
| “Failed to connect” | Board not in bootloader | Hold BOOT button while clicking Upload, release when “Connecting…” appears. |
| Wrong board selected | — | Tools → Board → choose the correct ESP32 variant. |
| Permission denied (Linux) | User not in dialout group | `sudo usermod -a -G dialout $USER` then log out and back in. |

---

## Fedora-specific notes

| Symptom | Check |
|---------|-------|
| Port missing in Arduino IDE | `ls /dev/ttyUSB* /dev/ttyACM*` — if nothing, try another cable and run `sudo dmesg --follow` while you plug it in to see what the system says. |
| "Permission denied" on the port | `sudo usermod -aG dialout $USER`, then log out and back in. Check with `groups`. |
| Port appears then vanishes after a second | On some Linux systems `brltty` grabs the USB serial device. Try `sudo dnf remove brltty`, then replug. |
| Blink worked before but now fails | Close the Serial Monitor (or any other program using the port), then upload again. |
| Install a package | `sudo dnf install <name>` |

---

## Nothing happens after wiring (no breadboard experience yet? start here)

Work down the list. Each check takes seconds.

1. **Unplug USB before touching anything.**
2. **Look for the module's power LED.** Most modules have a tiny LED. If it is off, the sensor has no power. Check the VCC and GND cables.
3. **Push each cable in fully.** Female ends should sit all the way down on the pin. Male ends should go all the way into the hole. Tug gently to test.
4. **Signal pair in the same row?** The sensor's signal cable and the ESP32 GPIO cable must both be in the same numbered row, on the same side of the centre gap. In these guides that is columns `A` and `B` of rows 5, 10 and 15 (for example `10A` and `10B`).
5. **Right rail, right half?** Only RED cables belong in the + rail and only BLACK cables in the − rail. Your rail strips have a break in the middle, so every rail cable must be in the **top half** (the holes above the break). A cable in the bottom half is not connected to one in the top half.
6. **Right pin on the ESP32?** Compare the printed label (`D4`, `D27`, `D34`) with your code (`4`, `27`, `34`).
7. **Is the module hot?** Unplug at once. Power and ground are probably swapped. Fix the wiring and test again; a module that got only briefly warm often survives.
8. **Swap one thing at a time.** Try a different cable, then a different breadboard hole, then a different module.
9. **Still stuck?** Go back to the touch-module practice wire in 01-hardware-setup.md. If that works, the board is fine and the problem is in your new wiring.

---

## DHT11 always fails

1. Check DATA is on GPIO4 and VCC is on 3V3 (not 5 V).
2. Confirm the library is installed (Adafruit DHT sensor library + Unified Sensor).
3. Wait at least 2 seconds between reads.
4. Try a different DHT11 module — some are DOA.
5. Add a 4.7 kΩ–10 kΩ pull-up between DATA and 3V3 if your module does not already have one.

---

## Vibration switch always on or always off

- Turn the small potentiometer on the module.
- Confirm the module is powered from 3V3 and GND.
- Most modules are **active LOW** when vibration is detected. The code already accounts for this.
- Make sure the DO pin (not AO) is connected to GPIO27.

---

## Water level always 0 or always max

- Confirm the signal wire is on **GPIO34** (or another ADC1 pin: 32–39).
- ADC2 pins give garbage once Wi-Fi is running.
- The sensor needs to actually touch water. Dry = near 0.
- Try powering it from 5 V temporarily to see if the range improves (still keep signal on an ADC1 pin).

---

## Wi-Fi connects but POST fails

1. Double-check the laptop IP address (`ipconfig` / `ifconfig`).
2. Confirm the dashboard is running (`npm run dev`).
3. Test the API with curl from the laptop first.
4. Disable VPN on the laptop.
5. **Fedora's firewall (firewalld) blocks incoming connections by default**, so the ESP32 can't reach port 3000. Open it for testing:
   ```bash
   sudo firewall-cmd --add-port=3000/tcp
   ```
   This lasts until reboot or `firewall-cmd --reload`. To keep it: add `--permanent`, then run `sudo firewall-cmd --reload`. Check with `sudo firewall-cmd --list-ports`. (On Windows, allow Node.js through Windows Firewall instead.)
6. Make sure the ESP32 and laptop are on the **same** Wi-Fi (not guest network isolation).

---

## Dashboard shows no data

- Open the browser console (F12) and look for fetch errors.
- Call `http://localhost:3000/api/readings` directly — does it return JSON?
- Check that `data/readings.db` exists and has grown in size.
- Restart `npm run dev` after changing API code.

---

## “Module not found” or TypeScript errors in Next.js

```bash
cd dashboard
rm -rf .next node_modules
npm install
npm run dev
```

---

## Serial Monitor shows garbage characters

- Baud rate must be 115200 on both the code and the Serial Monitor.
- Close any other program that might be using the same COM port.

---

## Still stuck?

When you ask for help, include:

1. Which phase and which exact step
2. The last working state
3. The exact error message or what you see on screen
4. A clear photo of the wiring if it is a hardware issue

Most problems are a wrong pin, a missing library, or a Wi-Fi/IP mismatch. We will find it.
