# Terminal emulator

Runs the terminal's firmware on a computer and lets you operate it in a browser: the display, where touch
works, cards, buzzer, power and network.

```sh
firmware/terminal/emulator/setup.sh          # once, and after every change to the firmware
python3 firmware/terminal/emulator/run.py    # then open http://localhost:7111
```

`--listen 0.0.0.0` opens the panel to other devices in the network. It has no password: everybody there can
book on the demo organization. The backend must be running (`dotnet run`, port 7000); run.py logs in with a
seeded demo admin, creates the key "Emulator" and gives the first four members a card. Other server or
organization: `--backend`, `--org`, `--login`, or `--key`. Public addresses are refused, since scans are real bookings.

## What is real and what is not

| Part | In the emulator |
|---|---|
| Processor, both cores, ROM, bootloader, partitions, 16 MB flash, 8 MB PSRAM | Emulated by [Espressif's QEMU](https://github.com/espressif/qemu) |
| Component, queue, flash store, texts, screens, sounds (`wl_terminal`, `ui.yaml`) | The same source files as on the device |
| Picture | What LVGL drew, read from QEMU's display. The ILI9341 driver and its SPI bus are not involved |
| Touch | Goes through ESPHome's touchscreen and LVGL. The XPT2046, its calibration and noise are not |
| Cards | Enter where the PN532 driver would report them. The reader, its I2C bus and reading range are not |
| Network | QEMU's network card instead of Wi-Fi, plain HTTP to run.py instead of HTTPS to the server |
| Time | Real NTP from the internet |
| Speed | Not comparable. Measure response times on the board |

So it shows what a person sees and proves the software's behaviour. Pins, wiring, colours on the real panel,
touch accuracy, card reading, Wi-Fi and TLS still need the bench (phase 0 of `docs/TERMINAL_DEVICE_PLAN.md`).

The pink frames are not drawn by hand: the firmware reports which of LVGL's objects take a touch right now.

## Automatic checks

```sh
python3 emulator/check.py                    # every answer in both languages, status pages, faults, about 1 minute
python3 emulator/check.py --pictures out/    # the same, and a picture of every screen
python3 emulator/check.py --power-cuts 20    # plug pulled at random moments while scanning
```

The device keeps its flash between starts, like the real one, in
`~/.local/share/wl-terminal-emulator/device`. `run.py --erase` starts with an empty one.
