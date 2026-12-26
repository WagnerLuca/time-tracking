# Terminal device: implementation plan

Status: 2026-12-23, based on the hardware that is already there. The server side is ready (section 7),
the queue logic and its simulator exist in `firmware/terminal/` (phase 1); the device is not built yet. The server contract is [TERMINAL.md](TERMINAL.md).
Check-in with NFC stickers and a phone is a separate idea: [NFC_TAGS_PLAN.md](NFC_TAGS_PLAN.md).

How claims are marked: a link means the page was checked for this plan. **(estimate)** is a
judgement. **(proven)** means it runs in one of the maintainer's existing ESPHome projects:

- **Scanner project**: ESP32-C3 with a PN532 V3 over I2C, reads UID, card type and NDEF content.
- **Hub project**: ESP32-S3 with a 2.8" ILI9341 display and XPT2046 touch on one SPI bus, clock and
  text screens, plus voice and camera.

Both live in the private `esp-projects` repository (`esphome/nfc-c3.yaml` on the branch
`nfc-scanner`, `esphome/s3-hub.yaml`).

## 1. Recommendation in short

- **Hardware:** an ESP32-S3 N16R8 board without camera, the 2.8" ILI9341/XPT2046 touch display and the
  PN532 V3, wired like in the two existing projects. Nothing to buy; a clock chip is optional (section 5.3).
- **Firmware:** ESPHome, like both existing projects, plus **one own C++ component** for what
  ESPHome does not have: a scan queue that survives power cuts.
- **Setup:** one YAML file and one secrets file per terminal, flashed over USB once, later updates
  over Wi-Fi. No setup page in version 1.
- **Cards:** plain UIDs, accepting that they can be copied.
- **First step:** merge both working configs on one board (section 3.2) and test reading beside
  the running display. That is an evening of work, and the only thing that could still change the hardware.

**What changed against the first version:** it recommended a Waveshare board, ESP-IDF in C and a setup
page on the device. With display, reader and two working ESPHome configs at hand, that would mean
buying parts and writing drivers, updates and Wi-Fi handling again.

**Assumptions:** indoor wall mounting, permanent USB power, 2.4 GHz Wi-Fi, 13.56 MHz cards, a
handful of terminals for your own use (no product certification), and a public GitHub repo.

## 2. Hardware

### 2.1 Parts

| Part | Choice | Have it? |
|---|---|---|
| Board | ESP32-S3 N16R8 (16 MB flash, 8 MB octal PSRAM), **no camera connected** | yes |
| Display and touch | 2.8" SPI TFT, 320x240, ILI9341 with XPT2046 resistive touch | yes (proven) |
| NFC | PN532 module V3, 13.56 MHz | yes (proven over I2C) |
| Clock | DS3231 module with coin cell, 3.3 V, on the reader's I2C bus | **no, version 1 runs without it** |
| Sound | passive buzzer. The MAX98357A amplifier with speaker from the hub project also works | yes |
| Power | 5 V / 2 A USB supply | yes |
| Enclosure | printed in PETG or ABS, no metallic filament | print |

Without a clock chip the terminal accepts no scans after a power cut until it has reached the network once
(section 5.3). It can be added later on the same two wires as the reader.

### 2.2 Wiring

All pins stay as in the two existing projects: display and touch as on the hub board, the reader as on
the scanner. They do not collide **once the camera ribbon is unplugged**, because the camera uses 4, 5 and 6 too.
Only the buzzer is new.

| Module | Pin on the module | ESP32-S3 | Note |
|---|---|---|---|
| Display ILI9341 | VCC | 3V3 | |
| | GND | GND | |
| | CS | GPIO 20 | |
| | RESET | EN / RST | resets together with the board |
| | DC | GPIO 3 | |
| | SDI (MOSI) | GPIO 38 | shared with touch |
| | SCK | GPIO 39 | shared with touch |
| | LED | GPIO 19 | backlight, dimmable |
| | SDO (MISO) | not connected | |
| Touch XPT2046 | T_CLK | GPIO 39 | same wire as SCK |
| | T_DIN | GPIO 38 | same wire as SDI |
| | T_DO | GPIO 40 | |
| | T_CS | GPIO 0 | |
| | T_IRQ | not connected | |
| PN532 V3 | VCC | **3V3** | not 5 V |
| | GND | GND | |
| | SDA | GPIO 5 | |
| | SCL | GPIO 6 | |
| Buzzer, passive | + or S | GPIO 4 | bare buzzer: 100 Ω in series |
| | − | GND | module with 3 pins: middle/VCC to 3V3 |

**Before switching on**

- Camera ribbon unplugged, microSD slot empty (38, 39 and 40 are its pins).
- PN532 switches for I2C: 1 = ON, 2 = OFF. They are read at power-up only, so replug after changing.
- PN532 on 3.3 V: the module may pull SDA and SCL up to its supply, and the ESP32 only tolerates 3.3 V.
- Flash and read logs over the **CH340 port** (UART0). The native USB port shares 19 and 20 with the display.
- Do not touch the screen while pressing RESET: GPIO 0 is also the BOOT button.

- **Amplifier wired for `voice-s3.yaml`:** there its SD pin sits on GPIO 40, which touch needs. Take that wire off.

Microphone (41, 42, 2), the amplifier's other wires (47, 21, 14) and the LED strip (1) do not collide and may stay
connected; this firmware ignores them. Free for later: 7–13, 15–18.

**If the reader hangs or slows the screen** in phase 0, move it to its own SPI bus on free pins, for example
SCK 12, MOSI 11, MISO 13, CS 10; ESPHome supports [both](https://esphome.io/components/binary_sensor/pn532/).

### 2.3 What the existing projects already taught

| Observation (hub or scanner project) | Consequence here |
|---|---|
| Redrawing the full 150 KB frame flickers and pushed Wi-Fi ping from 2 ms to over 150 ms | Use LVGL, which redraws only what changed. No animations, clock once a minute |
| Touch calibration of this panel: x 280–3860, y 340–3860 | Take over as start values |
| One S3 board fails the Wi-Fi handshake at full transmit power and has a dead serial port | On that board set `output_power: 8.5dB` and log over native USB. Better use the other one |
| USB port of the hub board is a CH340 on UART0 | Set `logger: hardware_uart: UART0` |
| ESPHome writes card numbers as `04-A2-3B-9C`, the server removes only colons and spaces | The firmware sends `04A23B9C`, otherwise a typed-in card would not match |
| ESPHome restarts after 15 minutes without a Home Assistant client or without Wi-Fi | No `api:` block, `wifi: reboot_timeout: 0s`. A terminal must keep running offline |
| The scanner's web page shows UIDs to everyone on the network | No `web_server:` on a terminal |

### 2.4 Enclosure and antenna

- Nearby metal detunes an NFC coil and shortens its range. Put the reader **beside or below** the
  display, not behind it, with 20 mm or more between them and a front wall of 2 mm or less
  (estimates; phase 0 measures them). A ferrite sheet is the usual remedy if the display still disturbs it.
- Keep the ESP32's antenna end free of wires, coil and display.
- Screws from behind, USB port not reachable from outside, a card symbol over the coil.
- The parametric OpenSCAD case of the motion sensor project (rounded shell, lid, fit check) is a good starting point.
- Resistive touch needs light pressure: leave the display's active area uncovered.

## 3. Firmware

### 3.1 Framework

ESPHome builds on ESP-IDF and already covers most of the list:

| Need | ESPHome |
|---|---|
| Display, touch, screens | `mipi_spi`, `xpt2046`, [`lvgl`](https://esphome.io/components/lvgl/) |
| Reader | [`pn532_i2c`](https://esphome.io/components/binary_sensor/pn532/) |
| Clock | [`sntp`](https://esphome.io/components/time/), later also `ds3231`, time zone by name such as `Europe/Berlin` |
| HTTPS with checked certificates, own certificate authority | [`http_request`](https://esphome.io/components/http_request/) with `ca_certificate_path` |
| Update over Wi-Fi with rollback, signed updates | `ota`, [`enable_ota_rollback`, `signed_ota_verification`](https://esphome.io/components/esp32/) |
| Extra storage partition | [`partitions`](https://esphome.io/components/esp32/) |
| **Durable scan queue, one-at-a-time sender** | **missing: own component** |

ESP-IDF in C stays the fallback if ESPHome blocks something essential. The component's core is plain
C++ without ESPHome types, so it could move.

### 3.2 First prototype

[`firmware/terminal/phase0.yaml`](../firmware/terminal/phase0.yaml) merges both working configs and sends a live
punch. It has **no queue** and is for phase 0 only. ESPHome 2026.12.2 builds it for the ESP32-S3 (1.1 MB of
7.8 MB per app slot, a third of the internal RAM); it has not run on the board yet.

```sh
cd firmware/terminal
cp secrets.example.yaml secrets.yaml    # Wi-Fi, server address, key
esphome run phase0.yaml                 # USB cable in the CH340 port
```

Two things learned from building it: with LVGL the rotation belongs to `lvgl:`, not to the display as in the
hub config, and a page must not be called `main`.

### 3.3 The own component

```
firmware/terminal/
  terminal-eingang.yaml      one per device: name, address, key
  terminal.yaml              hardware: pins and drivers
  ui.yaml                    screens, sounds, backlight; shared with the emulator
  secrets.example.yaml
  components/wl_terminal/
    punch_core.h/.cpp        queue rules, answer mapping, backoff (plain C++)
    punch_text.h/.cpp        every text on the display, German and English (plain C++)
    punch_store.h/.cpp       records in the NVS partition "punchq"
    http_sender.h/.cpp       HTTPS in a task of its own
    wl_terminal.h/.cpp       ESPHome glue: start checks, results, status page
    __init__.py              config options: server, api_key, device, ca_certificate_path
  components/wl_emulator/    replaces display, touch, reader and buzzer in the emulator
  emulator/                  the firmware in QEMU with a browser panel (README.md there)
  tests/, Makefile           `make test`: core and texts on a PC
  simulator/                 the core against a real server
  phase0.yaml                bench prototype
```

| Piece | Job |
|---|---|
| `scan(uid)` action | called by `on_tag`: refuse phones (section 6.4), take the time, write the record to flash, then beep |
| Store | one NVS record per scan: counter, UID, time. Written once, erased once. Never touched by ESPHome's own settings |
| Sender | its own task: takes the oldest scan, posts it, applies table 3.4, deletes or keeps it |
| `on_result` trigger | gives the YAML a finished outcome (name, action, time, message key) for the screen |
| Sensors | waiting scans, age of the oldest, last contact, clock valid |

- **Why an own sender task** instead of the `http_request` action: with it the main loop still
  [pauses for a few hundred milliseconds](https://esphome.io/components/http_request/) during connect and TLS,
  which would delay beep and screen, and its queue logic would end up in YAML lambdas. The component
  uses ESP-IDF's HTTP client directly. Since ESPHome 2026.2 it must
  [enable that explicitly](https://developers.esphome.io/blog/2026/02/20/esp32-unused-built-in-idf-components-excluded-by-default/)
  with `include_builtin_idf_component()`.
- **Threads:** the sender never touches LVGL or the I2C bus. It passes results through a queue to `loop()`.
- **A held card is one scan:** `on_tag` fires once until the card is taken away. The server's double-scan
  window catches the rest.

**Path of a scan**

1. UID read. Refuse if the time is unknown (section 5.3) or the UID belongs to a phone.
2. Write `{uid, time, counter}` to flash, then beep and show "Karte gelesen". Not yet "accepted".
3. If nothing else waits, send at once and wait up to about 2 seconds for the answer.
4. Show the answer for about 3 seconds, or "Gespeichert". The next card may interrupt any result screen.

**Live or queued:** leave out `scannedAt` for a live scan. Add it when the scan is older than about 5
seconds, was sent before, or others wait ahead of it. The `clientPunchId` stays the same in every attempt.

**Text:** the prototype's font covers Latin with accents (German, French, Spanish). For "Yıldız" and similar names add the
extended Latin glyphs, shorten long names and replace anything missing such as emoji.

### 3.4 Every API answer and its screen

| Answer | Screen (German / English) | Queue |
|---|---|---|
| 200 `Started` | green: "Hallo Mia – eingestempelt 07:58" / "Hello Mia – clocked in 07:58" | remove |
| 200 `Stopped` | blue: "Tschüss Mia – ausgestempelt 16:32" / "Goodbye Mia – clocked out 16:32" | remove |
| 200 `ClosedFailure` | blue: "Ausgestempelt – Eintrag von gestern abgeschlossen" / "Clocked out – earlier entry closed" | remove |
| 200, `repeated: true` | grey: "Schon erfasst: eingestempelt 07:58" / "Already recorded: …" (the text follows `action`) | remove |
| 404 `terminal.unknownCard` | amber: "Karte unbekannt …3B9C – bitte beim Admin melden" / "Unknown card …" | remove |
| 403 `terminal.cardBlocked` | red: "Karte gesperrt" / "Card blocked" | remove |
| 403 `org.twoFactorRequired` | amber: "Bitte die App benutzen (2FA fehlt)" / "Please use the app (2FA missing)" | remove |
| 409 `terminal.timerElsewhere` | amber: "Bitte die App benutzen" / "Please use the app" | remove |
| 409 `period.closed` | red: "Monat abgeschlossen – bitte beim Admin melden" / "Month closed – contact your admin" | remove, journal |
| 409 `terminal.outOfOrder`, `entry.overlap`, `timer.alreadyRunning` | amber: "Nicht gebucht – bitte in der App prüfen" / "Not booked – check the app" | remove, journal |
| 400 `entry.*`, 404 `entry.notFound` | same as above | remove, journal |
| 400 `terminal.scannedAtOutOfRange` | same, and check the clock at once | remove, journal |
| 400 `terminal.cardRequired`, or 400 without a code | "Lesefehler – noch einmal" / "Read error – try again" | remove, journal |
| 401 `terminal.invalidKey` | permanent: "Terminal nicht eingerichtet" / "Terminal not configured" | **keep, stop sending** |
| 429 `terminal.tooManyUnknown` | "Karte unbekannt – bitte später" / "Unknown card – try later" | remove, see below |
| 429 without a code | "Gespeichert" / "Saved" | keep, back off |
| 5xx, timeout, TLS or DNS error | "Gespeichert 07:58 – wird übertragen" / "Saved 07:58 – will be sent" | keep, back off |
| anything else | "Gespeichert" / "Saved" | keep, see below |

Three rules, now also part of TERMINAL.md:

- **Only drop a scan when the answer clearly comes from the app**: problem JSON with a known
  `code`, or a validation 400. A proxy or guest Wi-Fi page can return its own 403 or 404. Codes
  starting with `common.` are unexpected server errors, some sent as 409 or 401
  ([ExceptionHandlingMiddleware.cs:52](../backend/src/Middleware/ExceptionHandlingMiddleware.cs)).
  Retry those. After 10 `common.*` answers for the same scan, move it to the journal so it cannot
  block the rest. Never do that for timeouts, 5xx or foreign pages: a long outage must not lose scans.
- **Drop `tooManyUnknown` instead of retrying.** The server sends it only for unknown or blocked
  cards. Retrying would hold up every colleague queued behind for up to 10 minutes.
- **The journal** on the device keeps the last 200 refused scans (time, last four characters, code).

`period.closed` can only follow a queued scan, so usually nobody is standing there to read it.
The admin sees the reason in the punch log of the web app.

### 3.5 Other screens and touch

The screens look like the web app: light, one big figure, one sentence, one box, texts from the left edge.
The whole screen turns green for in, blue for out, mustard or red when nothing was booked.

- **Idle:** large clock, date, "Karte vorhalten", Wi-Fi state, and the number
  of waiting scans if there are any.
- **No valid time:** "Uhrzeit fehlt – bitte die App benutzen". No scans until the time is known, normally a few
  seconds after the network is up.

Touch adds a language switch (DE/EN), a status page ("Status" button: network, server, key, waiting scans, version, and the latest refused scans)
and waking the dimmed display. It should **not** offer start/stop buttons: the API only toggles, so a
button could promise something the server does not do. There is no on-screen typing in version 1.

### 3.6 Saving power (idea, not built)

Decided on 2026-12-26: not needed for now. The dimming works on the real device.

At rest the terminal needs roughly 0.7 W **(estimate)**: about 6 kWh a year. The backlight is not the big part any more:
after 60 s it is at 30 %, which is 3.4 % of its power because of the brightness curve. Biggest first:

| Part | Today | Possible | Saves (estimate) |
|---|---|---|---|
| Wi-Fi | receiver always on (`power_save_mode: none`) | `light`: sleeps between the router's beacons, answers up to about 0.3 s later. [Espressif measured](https://docs.espressif.com/projects/esp-idf/en/stable/esp32s3/api-guides/low-power-mode/low-power-mode-wifi.html) 40 mA on average | about 50 mA |
| Reader | field on for up to 100 ms, 4 times a second | twice a second after 10 minutes without a scan or touch | 10 to 20 mA |
| Processor | ESPHome's default frequency | 80 or 160 MHz, if the screens stay quick enough | 5 to 15 mA |
| Backlight | 3.4 % after 60 s | off after 10 minutes; a card, a touch or card setup wakes it | about 2 mA |

By inactivity instead of business hours: the server knows no opening hours (only `BusinessDayEnd`), and early or late
shifts must be able to clock in at any time. The reader therefore never sleeps completely. Measure with a USB meter first.

## 4. Setup and operation

### 4.1 Address and key

| Way | For | Against |
|---|---|---|
| **In `secrets.yaml`, built into the firmware** | nothing to program, same as the existing projects | needs a computer with ESPHome per terminal; the firmware file contains the key |
| Setup page or pairing code on the device | anyone can set up a terminal | own web page, storage and server work |

**Version 1 builds them in.** It suits a handful of terminals set up by you. ESPHome's own Wi-Fi setup
page has [no documented extra fields](https://esphome.io/components/captive_portal/), so address and key would
need an own solution. That becomes worthwhile when others set up terminals: then the pairing code (section 7, item 8).

### 4.2 Step by step

| # | Step |
|---|---|
| 1 | In the app: Organisation → Terminal → create a key, e.g. "Eingang", and copy it. It is shown once |
| 2 | Copy `terminal-eingang.yaml` for the new device, put the key into `secrets.yaml` under its own name |
| 3 | `esphome run terminal-eingang.yaml` with USB connected. Later the same command works over Wi-Fi |
| 4 | The start screen checks Wi-Fi, time, certificate, server and key in this order and names the step that failed |
| 5 | In the app: "Karten anlernen" next to the terminal. Hold the new cards up one after another; each gets a number, on the display and in the list |
| 6 | Assign each number to its member, then "Fertig" |
| 7 | Test: scan an assigned card, wait longer than the double-scan window, scan again. This creates a **real** time entry, so delete it afterwards |
| 8 | Unplug the router, scan, plug it in, and check that the scan arrives |

**Checking server and key (step 4):** `GET /health` answers without login, `GET /api/v1/terminal/state` with the key.
A wrong key gives 401.

### 4.3 Lost, broken or replaced terminal

1. **Lost or stolen:** revoke the key in the app. The next request gets 401. Revoked keys cannot be
   restored, but the punch log stays.
2. **Ask who used it that day.** Scans still waiting on the device are gone and must be added by hand.
3. **Replacement:** create a new key and run the setup. Cards belong to the organization, so
   nobody needs a new one.
4. **New key on the same device:** the queue is kept and sent with the new key. **Another
   organization:** the queue must be erased, after a warning that shows how many scans are lost.

### 4.4 Updates

- Two app slots, so a failed update cannot destroy the running version. ESPHome
  [rolls back](https://esphome.io/components/esp32/) by default if the new version does not stay up for a
  minute. An update never touches the queue partition.
- Updates are pushed from your computer with `esphome run`. Turn on `signed_ota_verification` **before the
  first terminal is mounted**, because the first firmware must already be signed. Keep the signing key
  outside the repo with an offline copy; without it only USB flashing remains.
- Do not publish built firmware: it contains the API key and the Wi-Fi password.
- An update must never change the queue format without converting old entries.

### 4.5 Monitoring

Today the key list shows "last used" and the punch log marks late scans. You cannot tell a broken
terminal from a quiet Sunday, or see waiting scans or the firmware version. A heartbeat fixes that
(section 7, item 6). Until then, the terminal shows its own state on the idle screen.

## 5. Offline behaviour

### 5.1 Queue

- **Storage:** a separate NVS partition of 512 KB (`partitions:` in the ESPHome config), one record per scan. NVS is
  [designed to survive power loss](https://docs.espressif.com/projects/esp-idf/en/v6.1/esp32s3/api-reference/storage/nvs_flash.html).
  Fifty people scanning four times a day for seven days are 1,400 records. Set the limit at 3,000
  and test that it fits.
- **Full queue:** refuse new scans visibly. Never overwrite old ones.
- **Punch id:** `<device id>-<install id>-<counter>`, at most 64 characters. The install id is
  random and created whenever storage is erased. Without it, a reset counter would reuse old ids;
  the server would answer with the **old** result and book nothing.
- **Order:** strictly by counter. While anything waits, a new scan joins the end.
- **Speed:** at most one request per second. That stays below 120 per minute; 300 waiting scans
  take about five minutes.
- **Retry:** 1 s, 2 s, 4 s up to 5 minutes, with random variation. The server sends no
  `Retry-After` of its own.

### 5.2 Organization limits

The terminal needs the offline window (default 72 hours) but cannot read it today. In version 1,
do not guess: send old scans anyway and let the server decide. Warn on the idle screen once the
oldest waiting scan is a day old. The double-scan window needs no local copy either, because the
server applies it by `scannedAt`.

### 5.3 Time

Version 1 has no clock chip. The ESP32 keeps the time itself as long as it has power.

| Situation | Behaviour |
|---|---|
| Online | NTP at start and regularly |
| NTP blocked | Read `timestamp` from `GET /health`, good to a few seconds |
| Network lost while running | Keep counting, queue normally |
| **Power cut, network back as well** | Ready again a few seconds after Wi-Fi is up |
| **Power cut, network still down** | **No scans.** Show "please use the app". A guessed time is worse than none. Scans already waiting are kept |
| Clock set back by up to 2 minutes on sync | New scans keep the order of the waiting ones |
| Clock jumps by more | Do not alter waiting scans; the server judges them |

**When a clock chip is worth it:** a power cut usually takes the router down too, and it often needs a few
minutes longer. Only if people have to clock in during that time, or if the network at the place is down for hours,
add a DS3231 for about 3 € (estimate): VCC to 3V3, GND, SDA to GPIO 5, SCL to GPIO 6. In ESPHome it needs
`ds3231.read_time` at boot and `ds3231.write_time` after each NTP sync.

Drift is not a concern: even 20 ppm (estimate) is under 2 seconds a day, about 5 seconds over 72
hours. The server allows 2 minutes ahead. Store UTC and use the time zone only for display.

### 5.4 Start or stop?

Offline the terminal cannot know, since the person may have used the app or another terminal. So
it shows **"Gespeichert 07:58 – wird übertragen"** and never "eingestempelt". A guess would be
wrong exactly when it matters. It also shows no name, because no names are stored.

**Limit with two terminals:** if someone scans in at an offline terminal A and later scans at
online terminal B, A's older scan is refused as `terminal.outOfOrder`. The device cannot fix that;
the admin needs to see it.

## 6. Security

### 6.1 Connection

- `verify_ssl` stays on; public certificates are checked against
  [the built-in list](https://esphome.io/components/http_request/). Do not pin the server certificate, which
  changes regularly. The own sender task must set the same options.
- Private authority, as in `deploy/Caddyfile.test-host`: build its root certificate in. Never add an
  "ignore certificate" switch.
- ESP-IDF
  [ignores certificate expiry by default](https://github.com/espressif/esp-idf/blob/v6.1/components/mbedtls/Kconfig).
  Turn the check on (`CONFIG_MBEDTLS_HAVE_TIME_DATE` under `sdkconfig_options`). It needs a valid clock, so NTP
  must run before the first request.

### 6.2 What is protected, and what is not

Anyone with the device and a USB cable can read the API key and the Wi-Fi password out of the flash.
ESPHome documents neither flash encryption nor secure boot, and its NVS encryption would not cover
values built into the firmware. For a few terminals in your own rooms that is acceptable, because the
key can only punch cards and can be revoked in seconds:

- a closed case with the USB port inside,
- a separate Wi-Fi that reaches only the server, DNS and NTP,
- one key per terminal, revoked at once when a device is lost.

If terminals hang in public places later, that needs flash encryption and secure boot, both permanent for
the chip, and a build outside ESPHome's documented options. Decide it then, not now.

### 6.3 What a stolen terminal gives away

The key can only punch cards of its own organization. With a known UID, a thief could book false
punches and see that person's name. The device also holds the Wi-Fi password and waiting UIDs with
times. Revoke the key at once, and put terminals on their own Wi-Fi that reaches only the server,
DNS and NTP.

### 6.4 Cards

- **UID only (version 1):** easy to copy. It records attendance and proves nothing. Colleagues can
  also hand over cards, which no card technology prevents.
- **Phones:** a UID starting with `08`
  [usually means it is random](https://docs.pretix.eu/dev/development/nfc/uid.html). Refuse
  four-byte UIDs starting with 08: "Bitte Karte statt Handy benutzen".
- **Upgrade path: NTAG 424 DNA, checked on the server.** The card produces a
  [new AES-protected message on every tap](https://www.nxp.com/products/rfid-nfc/nfc-hf/NTAG424DNA).
  The terminal only reads and forwards it, so card keys never sit on the wall. It needs new server
  code, because today `badgeId` must be the same on every scan.
- **DESFire EV3,** as TERMINAL.md suggests, needs no server change. But its key must be in every
  terminal, and ESPHome's reader component documents no DESFire authentication. It does not fit this
  firmware.
- **Avoid** Ultralight C, Ultralight AES and NTAG 223/224 DNA:
  [a 2026 paper](https://eprint.iacr.org/2026/100) shows practical weaknesses in all of them.

Changing the card type later means registering every card again. Buying NTAG 424 DNA cards now and
using only their UID keeps the cards, though not the registrations.

### 6.5 Privacy and the public repo

- Show the first name only, for about 3 seconds. No last name, hours, balance or working-time
  warnings, although the answer contains some of them. Never log full UIDs or the key.
- In Germany, a works council has a say in technical systems suited to monitoring employees
  ([§ 87 (1) no. 6 BetrVG](https://www.gesetze-im-internet.de/betrvg/__87.html)). If you have one,
  involve it before the pilot. This is a pointer, not legal advice.
- Nothing secret belongs in the firmware or repo: no Wi-Fi data, server address, API key, card key
  or signing key. `secrets.yaml`, `*.pem` and the build folder stay out of
  git, and built firmware is never published, because it contains the key (section 6.2).

## 7. Backend and frontend

### Done (2026-12-23)

| # | What | Effect |
|---|---|---|
| 1 | A queued scan is judged by its scan time | A forgotten clock-out plus an offline scan the next morning no longer books almost 24 hours |
| 2 | Entry and punch id are saved together, one scan per terminal at a time | A retry never toggles twice |
| 3 | The punch log stores and shows why a scan was refused, including scans outside the offline window, latest arrival first | The admin sees scans that were dropped |
| 4 | [TERMINAL.md](TERMINAL.md) corrected | Live scans omit `scannedAt`, all codes listed, what to retry and what to drop, install id |

### Optional, in order of value

| # | Gap | Files |
|---|---|---|
| 5 | Partly built: `terminal/state` checks the key and carries card setup mode. Open: `GET /api/v1/terminal/config` with the key: terminal and organization name, time zone, limits, server time. Replaces the manual time zone. The ESP32 needs a POSIX time zone string, while the app stores IANA names | `ApiKeysController.cs`, `ApiKeyService.cs`, `ApiKeyDtos.cs` |
| 6 | Partly built: online state and last contact in the key list. Open: heartbeat with firmware version, waiting scans and last error; "offline since" in the key list; later a notification to admins | `Models/ApiKey.cs`, migration, `ApiKeysController.cs`, `ApiKeyService.cs`, `ApiKeysPanel.svelte` |
| 7 | Built: card setup mode with a live list ([TERMINAL.md](TERMINAL.md#card-setup)) | `CardSetupService.cs`, `CardSetup.svelte` |
| 8 | Pairing: the terminal shows a short code, the admin enters it and a name, the terminal collects the key once. Codes expire after 10 minutes and guesses are limited | new model, migration and endpoints beside `ApiKeysController.cs`, rate limit in `Program.cs`, `ApiKeysPanel.svelte` |
| 9 | `Retry-After` on 429 | `Program.cs`, `OrganizationBaseController.cs` |
| 10 | Server check for NTAG 424 DNA messages | `ApiKeyService.cs`, `BadgeCard.cs`, encrypted key storage |


## 8. Phases, tests and risks

### 8.1 Phases

Times are working time for one person who knows ESPHome (estimates).

**Phase 0 – Everything on one board (1–2 evenings).** Wire display, touch, reader and buzzer
as in 2.2 and flash the prototype from 3.2.
1. Display and touch alone, then add the reader, then the buzzer. One change at a time.
2. Point it at the test server with its own organization and key.
- *Done when* 100 of 100 presentations of each of your card types read within 1 second at contact and
  at 20 mm, while the screen changes and Wi-Fi sends; 24 hours of polling pass without a hang; one
  HTTPS punch appears in the punch log.
- *If reading fails:* more distance, ferrite, then the reader on SPI. *If it hangs:* restart the reader's
  power through a transistor on a free pin.

**Phase 1 – Core logic and simulator. Built (2026-12-23).**
- `make -C firmware/terminal test`: every row of table 3.4, order, live or queued, backoff, full queue, clock
  corrections, install id, and 200 random runs of 1,000 scans with power cuts at any flash write.
- [`simulator/simulate.py`](../firmware/terminal/simulator/simulate.py) sends the same core's requests to a real
  development server while it loses requests and answers, lets retries overtake, answers with 502 and
  guest Wi-Fi pages, and kills the terminal. Then it compares the booked entries with the scans. 12 terminals and
  1,000 scans take about a minute. Overlapping retries need a server on PostgreSQL.

**Phase 2 – Terminal online. Built, checked in the emulator only (2026-12-23).** Component with store and
sender, all screens in German and English, status page, start checks.
- The [emulator](../firmware/terminal/emulator/README.md) runs the firmware in Espressif's QEMU.
  `emulator/check.py` shows every row of table 3.4 in both languages and covers slow, lost, 502 and guest Wi-Fi
  answers, a pulled cable, a power cut and a refused key. 15 power cuts at random moments lost no confirmed scan.
- *Still open, needs the board:* the result is visible within 1.5 seconds in 95 % of scans on normal Wi-Fi
  (target); HTTPS with a real certificate; touch calibration and direction; the reader fault message.

**Phase 3 – Offline (1–2 days, mostly testing).**
- *Done when* cutting power 100 times at random moments loses no scan that had beeped and books none
  twice; 500 queued scans arrive in order; without a valid time nothing is queued; the terminal
  still runs after a weekend without Wi-Fi.

**Phase 4 – Case and hardening (2–3 days).** Case, final distances, signed updates, second device from
the same files, written guide.
- *Done when* phase 0's reading test passes in the closed case, a deliberately broken update rolls back,
  an unsigned one is refused, and a new terminal is set up from the guide in 30 minutes.

**Phase 5 – Pilot (two weeks).** One terminal, a few volunteers, the app as fallback.
- *Done when* every difference between the punch log and what people report is explained.

### 8.2 Tests

- **On a PC:** `punch_core`, compiled with an ordinary compiler.
- **CI:** the PC tests run when `firmware/` changes (`firmware.yml`). It also runs `esphome config` with the
  example secrets and a pinned ESPHome version; an upgrade is a deliberate change followed by phase 0's reading test.
- **On the bench:** power cuts through a switchable USB port, router off, blocked NTP, wrong
  certificate, two cards at once, phone instead of card, metal behind the case.
- **Server:** `frontend/tests/e2e/terminal.spec.ts` and the backend's terminal tests already cover enrolling,
  double scans, queued scans, retries and refusals.

### 8.3 Risks

| Risk | Response |
|---|---|
| Card reading is weak beside the display | Phase 0 before anything else |
| PN532 hangs on I2C after days | 24-hour test, SPI fallback, power switch for the reader |
| Weak board (Wi-Fi handshake fails, dead serial port) | Use the healthy board; keep a spare |
| ESPHome upgrade breaks the component | Pinned version, plain C++ core |
| Company Wi-Fi blocks the device (enterprise login, guest page) | Clarify before mounting (section 9) |
| Key readable from a stolen device | Section 6.2: closed case, own Wi-Fi, revoke |

## 9. Decisions

**Made (2026-12-23):** no 125 kHz cards; the existing PN532 V3 and 2.8" touch display are used; all pins stay as in
the existing projects; no clock chip in version 1; the firmware lives in this repo under `firmware/terminal/`.

**Open:**

1. **Is a copyable card acceptable?** *Recommendation:* yes for version 1. If you need proof of
   presence, item 10 in section 7 moves up and new cards should be NTAG 424 DNA.
2. **What Wi-Fi is at the mounting place?** *Recommendation:* a separate 2.4 GHz network with its
   own password, reaching only the server, DNS and NTP.
