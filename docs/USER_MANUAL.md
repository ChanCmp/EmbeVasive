# User Manual

**PawFeeder** is a WiFi-connected smart pet feeder that dispenses dry kibble on schedule, tracks leftovers to detect appetite drops early, and monitors remaining hopper food levels through a web dashboard (`https://pawfeeder-ten.vercel.app`, available in English and Indonesian).

---

## 1. Safety & Power

- **Power Supply:** Plug **one USB-A to USB-C cable** from a **`5 V >= 2 A`** wall adapter into the **USB-C power breakout port** on the rear board (powering the 5 V rail). **Never connect two power sources at once** (such as the wall adapter and a computer USB cable simultaneously).
- **WiFi:** Requires a **2.4 GHz WiFi** network (5 GHz-only networks are not supported).
- **Food Type:** Dry kibble only. Never put wet food or liquids into the hopper.
- **Placement & Water Safety:** Place the unit on a flat, stable surface. Keep water away from the bowl scale base and rear electronics.

---

## 2. Device Overview & Status LED

- **Hopper & Lid:** Holds dry kibble; the top sensor estimates remaining stock (%).
- **Servo Gate & Chute:** Opens at scheduled times to dispense a target portion of **`15 g`**.
- **Bowl & Scale:** Weighs dispensed food and checks leftovers **30 minutes** after each meal.
- **`BOOT` Button:** Press and hold for **`>= 5 seconds`** to reset WiFi/account settings and re-enter pairing mode.

| Status LED (`GPIO 2`) | Meaning |
| :--- | :--- |
| **Fast blink (`150 ms`)** | Pairing mode active (`PawFeeder-XXXX` hotspot is on) |
| **Medium blink (`400 ms`)** | Connecting to WiFi / linking to your account |
| **Solid on** | **Online** and operating normally |
| **Slow blink (`1500 ms`)** | **Offline** — WiFi disconnected, retrying automatically |

---

## 3. First-Time Setup & Pairing

1. Open **`https://pawfeeder-ten.vercel.app`**, sign in, go to **Devices**, and generate a **6-digit pairing code**.
2. Plug in the power cable. An unpaired device (or after holding `BOOT` for `>= 5 seconds`) blinks rapidly and broadcasts WiFi **`PawFeeder-XXXX`**.
3. Connect your phone to **`PawFeeder-XXXX`** with password **`pawfeeder-setup`** *(temporarily disable Mobile Data if the setup page does not appear)*.
4. Open **`http://192.168.4.1/`** in your phone browser, select your **2.4 GHz WiFi**, enter the WiFi password, the **6-digit pairing code**, and the Dashboard URL (`https://pawfeeder-ten.vercel.app`), then tap **Submit**.
5. Once connected, the LED turns **solid on** and the feeder appears **Online** in your dashboard.

---

## 4. Using the Web Dashboard

- **Dashboard:** Live online/offline status, hopper stock (%), current bowl weight, next meal, and appetite summary.
- **Pet Profile:** Set your pet's name, photo, and appetite-drop alert thresholds (1 feeder = 1 pet; 1 account supports multiple feeders).
- **Schedules:** Create 24-hour (`HH:MM`, WIB) feeding schedules and toggle them on/off anytime. New schedules sync automatically within **1 minute** (no reboot needed), up to **8 active schedules** per feeder.
- **History & Appetite Status:** Logs dispensed weight and 30-minute leftovers. After **3 normal meals**, PawFeeder builds a baseline (up to the last 10 normal meals) and labels each meal:
  - **Normal** (on baseline) · **Watch** (slight drop) · **Moderate** (repeated drop) · **Urgent** (sharp drop — check your pet) · **Pending** (waiting for 30-min leftover reading).
- **Notifications & Devices:** View appetite alerts, add extra feeders, or unpair a device (unpaired devices automatically return to pairing mode).

---

## 5. Care & Important Notes

- **Cleaning:** Lift the clear bowl off the scale platform to wash and dry it. Wipe the hopper chute dry; never pour water onto the scale base or electronics.
- **Offline Feeding & Power-Loss Trade-Off (Important):**
  - Your schedules are saved in permanent device memory, so **the feeder still dispenses on time even if WiFi is down or after a power outage**.
  - Meal logs taken while WiFi is offline are buffered in temporary memory (**RAM, up to 16 meals**) and upload once WiFi reconnects. **If power is lost before WiFi reconnects, unsent offline meal logs are permanently lost** (the food was still dispensed, only the history entry is not saved).
- **Offline Leftovers:** Meals dispensed while offline are recorded without leftover/severity calculation once re-synced.
- **Limits:** Up to **8 active schedules** per device; the gate automatically closes after **6 seconds** if the hopper is empty or jammed.

---

## 6. Quick Troubleshooting

| Issue | What to Do |
| :--- | :--- |
| Setup page `http://192.168.4.1/` will not open | Turn off Mobile Data temporarily, confirm phone WiFi is on `PawFeeder-XXXX` (`pawfeeder-setup`), and reload. |
| LED keeps blinking slowly (`1500 ms`) | Check that your router is on **2.4 GHz WiFi** and within range. |
| Changing WiFi router or account | Hold **`BOOT` for `>= 5 seconds`** until the LED blinks rapidly, then repeat Section 3. |
| Scheduled meal did not dispense | Confirm the schedule is enabled, set at least +1 minute ahead, active schedules are `<= 8`, and kibble is not jammed in the chute. |
| Hopper stock % seems off | Make sure the top lid sits flat and the sensor face is clean. |

*For developer setup, enclosure specs, Serial Monitor calibration, and HTTP/firmware error code diagnostics, see [README.md](../README.md) and [Technical Documentation](TECHNICAL_DOCUMENTATION.md).*
