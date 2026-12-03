# 00 — Learning Path & Mindset

This is your first board + sensors project, and you are starting from zero on the hardware side. That is a good thing.
We will treat it like learning a musical instrument: small, daily practice beats one long weekend of frustration.

You already write software, so the code parts will feel familiar. The new skill is **hardware**: wires, power, breadboards, pins. This guide spends most of its effort there.

---

## Where you are right now

- [x] ESP32 DevKit V1 plugged into your Fedora machine
- [x] Arduino IDE installed, ESP32 board selected
- [x] Blink test passed (board, cable, drivers and port are all good)
- [ ] Learn what a breadboard is and how to wire on it → [01-hardware-setup.md](01-hardware-setup.md)

If a word in these guides is new, look it up in [glossary.md](glossary.md).

---

## Core principles

1. **One working thing at a time**
   Never wire three sensors and write the full program in one sitting.
   Wire one sensor → make it print a number → celebrate → then add the next.

2. **Understand before you copy**
   Every wiring step says what each cable does and why. If it still feels magical, ask, or change one thing and watch what happens.

3. **Unplug USB before you change any wire**
   This is the one habit that protects your board. Make it automatic.

4. **Write it down**
   Keep a simple notebook (paper or digital). After each successful step write:
   - What I did
   - What worked
   - What broke and how I fixed it
   This becomes gold for interviews ("Tell me about a time you debugged hardware").

5. **Power is dangerous, data is not**
   You can wire a signal to the wrong pin and usually nothing bad happens.
   You can connect power and ground the wrong way round (or short them together) and kill a sensor or the board.
   So we always check the power and ground wires first, with USB unplugged.

6. **Progress is measured by working demos, not by lines of code**
   A single sensor printing to the Serial Monitor is already a real achievement.

---

## What you will be able to do at the end

- Use a breadboard confidently and read an ESP32 pinout
- Explain why an ESP32 is used in industrial monitoring
- Wire digital and analog sensors correctly
- Write and upload Arduino code that reads sensors safely
- Build a small REST API that stores sensor data
- Show a live dashboard with OK / Warning / Alarm states
- Talk about OT security (API keys, network segmentation, input validation)
- Map every sensor to a real mining scenario

---

## Suggested pace (very flexible)

| Week | Goal | Time estimate |
|------|------|---------------|
| 1 | Hardware basics: breadboard, pinout, practice wiring with one simple module | 2–3 hours |
| 1–2 | DHT11 working on Serial, then vibration + water level | 4–6 hours total |
| 3 | Next.js backend + SQLite | 4–6 hours |
| 4 | Dashboard UI (tiles + chart) | 5–7 hours |
| 5 | Connect ESP32 ↔ dashboard, add retry logic | 3–5 hours |
| 6 | Polish README, mining map, security page, demo script | 3–4 hours |

You can go slower. There is no race.

---

## What you need (all of it is in your starter kit)

### Hardware

- ESP32 DevKit V1 (30-pin) — you have it
- DHT11 temperature & humidity sensor
- Vibration switch module
- Water level sensor (the long PCB type with analog output)
- Breadboard
- Male-to-female DuPont jumper cables (this is what your kit has — the guides are written for them)
- USB data cable (you already proved it works with Blink)
- Optional: the TTP223B touch module, used for a first practice wire
- Optional: a multimeter (nice to have, never required)

### Software (Fedora)

- Arduino IDE 2.x — done
- Git: `sudo dnf install git`
- Node.js 18+ and npm (for the dashboard): `sudo dnf install nodejs npm`, then check with `node -v`

### Knowledge you do **not** need yet

- C++ experience beyond what you already know from other languages
- Electronics theory beyond what 01-hardware-setup.md teaches
- Mining industry knowledge

---

## How to work through each phase

1. Read the whole phase guide once without touching anything.
2. Gather the exact parts listed.
3. **Unplug USB.** Wire exactly as listed (colour, pin and hole), one cable at a time. [wiring-map.md](wiring-map.md) shows the finished wiring on one page.
4. Double-check every cable against the list, then plug USB back in.
5. Upload the starter code.
6. Verify the expected Serial output.
7. Only then experiment or improve.
8. When the phase works, tick it off and move to the next file.

---

## When you feel stuck

1. Check [troubleshooting.md](troubleshooting.md)
2. Re-read the last successful step
3. Power-cycle everything (unplug USB, wait 5 seconds, plug back)
4. Ask for help with the three pieces of information listed at the bottom of the troubleshooting guide

You are not expected to know everything. You are expected to keep going one small step at a time.

Ready? → Go to [01-hardware-setup.md](01-hardware-setup.md)
