#!/usr/bin/env python3
"""Drives a running emulator through every screen and fault, as a person would, and checks what happens.

    python3 emulator/check.py [--url http://127.0.0.1:7111] [--pictures folder]

Books scans in the demo organization of the emulator's backend. About one minute.
"""

import argparse
import json
import pathlib
import queue
import random
import re
import sys
import threading
import time
import urllib.request


class Terminal:
    def __init__(self, url, pictures):
        self.url, self.pictures, self.number = url.rstrip("/"), pictures, 0
        self.state, self.lines, self.news = {}, queue.Queue(), threading.Condition()
        self.sounds = 0
        threading.Thread(target=self.listen, daemon=True).start()
        self.until(lambda: "power" in self.state, "the emulator's state")

    def listen(self):
        with urllib.request.urlopen(self.url + "/events") as stream:
            event = ""
            for raw in stream:
                name, _, value = raw.decode().rstrip("\n").partition(": ")
                if name == "event":
                    event = value
                elif name == "data":
                    data = json.loads(value)
                    with self.news:
                        if event == "state":
                            self.state.update(data)
                        elif event == "log":
                            self.lines.put(data["text"])
                        elif event == "sound" and data[1]:
                            self.sounds += 1
                        self.news.notify_all()

    def until(self, condition, what, seconds=8):
        end = time.monotonic() + seconds
        with self.news:
            while not condition():
                if not self.news.wait(max(end - time.monotonic(), 0.001)) and time.monotonic() >= end:
                    raise AssertionError(f"waited {seconds} s for {what}; areas: {self.state.get('areas')}")

    def act(self, do, **more):
        body = json.dumps({"do": do, **more}).encode()
        urllib.request.urlopen(urllib.request.Request(self.url, body, {"Content-Type": "application/json"})).read()

    def forget_log(self):
        while not self.lines.empty():
            self.lines.get()

    def log(self, pattern, seconds=8):
        end = time.monotonic() + seconds
        while time.monotonic() < end:
            try:
                if match := re.search(pattern, self.lines.get(timeout=max(end - time.monotonic(), 0.01))):
                    return match
            except queue.Empty:
                break
        raise AssertionError(f"not in the log within {seconds} s: {pattern}")

    def ready(self):
        """After power on: time known and key accepted, in either order."""
        missing = {r"Synchronized time", r"Key accepted"}
        end = time.monotonic() + 60
        while missing and time.monotonic() < end:
            line = self.log("|".join(missing), 60).group(0)
            missing = {p for p in missing if not re.search(p, line)}
        time.sleep(0.3)

    def areas(self):
        return [a[4] for a in self.state.get("areas", [])]

    def shows(self, text, seconds=8):
        self.until(lambda: any(text in a for a in self.areas()), f"an area with “{text}”", seconds)

    def tap(self, text):
        x1, y1, x2, y2, _ = next(a for a in self.state["areas"] if text in a[4])
        self.act("touch", x=(x1 + x2) // 2, y=(y1 + y2) // 2)
        time.sleep(0.12)
        self.act("release")

    def picture(self, name):
        if self.pictures:
            time.sleep(0.4)  # the next frame
            self.number += 1
            data = urllib.request.urlopen(self.url + "/screen.png").read()
            (self.pictures / f"{self.number:02d}-{name}.png").write_bytes(data)

    def idle(self):
        if not any(a in ("EN", "DE") for a in self.areas()):
            self.tap(self.areas()[0])
        self.until(lambda: any(a in ("EN", "DE") for a in self.areas()), "the idle screen")

    def restart(self):
        self.act("power", on=False)
        self.forget_log()
        self.act("power", on=True)
        return int(self.log(r"Queue loaded in \d+ ms, (\d+) waiting", 20).group(1))


def power_cuts(t, count):
    """Scans offline and pulls the plug at random moments: nothing that was confirmed may be missing."""
    print(f"{count} power cuts while scanning")
    t.act("fault", value="down")  # time from the internet, but no server
    saved = -1
    for i in range(count + 1):
        t.act("power", on=False)
        while not t.lines.empty():
            if match := re.search(r"Scan \d+ saved, (\d+) waiting", t.lines.get()):
                saved = int(match.group(1))
        t.act("power", on=True)
        loaded = int(t.log(r"Queue loaded in \d+ ms, (\d+) waiting").group(1))
        # One more than confirmed is fine: written, but the plug was faster than the beep
        assert saved in (-1, loaded, loaded - 1), f"{saved} confirmed, {loaded} found after the power cut"
        saved = loaded
        t.log("Synchronized time", 30)  # without the time no scan is taken
        for _ in range(random.randint(1, 6)):
            t.act("card", uid=f"04-{random.randbytes(6).hex('-')}")
            time.sleep(random.random() * 0.05)
    print(f"  {saved} scans waiting, none lost")


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--url", default="http://127.0.0.1:7111")
    parser.add_argument("--pictures", type=pathlib.Path)
    parser.add_argument("--power-cuts", type=int, metavar="N", help="only this: N power cuts at random moments (3 s each)")
    args = parser.parse_args()
    if args.pictures:
        args.pictures.mkdir(parents=True, exist_ok=True)
    t = Terminal(args.url, args.pictures)
    if args.power_cuts:
        return power_cuts(t, args.power_cuts)
    card = "04-FE-00-00-00-00-01"  # only used with made-up answers
    t.act("cable", on=True)
    t.act("fault", value="none")
    t.act("canned", value="")

    print("Start checks")
    if waiting := t.restart():
        print(f"  sending {waiting} scans left from an earlier run")
        t.act("canned", value="unknownCard")
        t.log(r"Scan \d+: HTTP 404 terminal.unknownCard, 0 waiting", 60 + waiting * 2)
        t.act("canned", value="")
        t.restart()
    t.ready()
    t.idle()
    if "DE" in t.areas():
        t.tap("DE")
        t.shows("EN")
    t.picture("idle")

    print("Every answer, in both languages")
    screens = {
        "started": ("Eingestempelt", "Clocked in"),
        "stopped": ("Ausgestempelt", "Clocked out"),
        "closedFailure": ("Ausgestempelt", "Clocked out"),
        "repeated": ("Schon erfasst", "Already recorded"),
        "unknownCard": ("Karte unbekannt", "Unknown card"),
        "tooManyUnknown": ("Karte unbekannt", "Unknown card"),
        "cardBlocked": ("Karte gesperrt", "Card blocked"),
        "twoFactorRequired": ("Bitte die App benutzen", "Please use the app"),
        "timerElsewhere": ("Bitte die App benutzen", "Please use the app"),
        "periodClosed": ("Monat abgeschlossen", "Month closed"),
        "outOfOrder": ("Nicht gebucht", "Not booked"),
    }
    for language in (0, 1):
        for canned, texts in screens.items():
            t.act("canned", value=canned)
            sounds = t.sounds
            t.act("card", uid=card)
            t.shows(texts[language])
            t.until(lambda: t.sounds > sounds, "a beep")
            t.picture(f"{'de' if language == 0 else 'en'}-{canned}")
            t.idle()
        t.act("canned", value="")
        t.act("card", uid="08-3A-91-5C")
        t.shows(("Bitte die Karte benutzen", "Please use your card")[language])
        t.picture("phone")
        t.idle()
        t.tap(("EN", "DE")[language])
        t.shows(("DE", "EN")[language])
    t.act("canned", value="")

    print("Status pages")
    t.tap("Status")
    t.shows("Abgelehnt")
    t.picture("status")
    t.tap("Abgelehnt")
    t.until(lambda: t.areas() == ["Zurück"], "the list of refused scans")
    t.picture("refused")
    t.tap("Zurück")
    t.shows("Abgelehnt")
    t.tap("Zurück")
    t.shows("EN")

    print("Card setup: numbers instead of bookings")
    new = [f"04-FD-{random.randbytes(5).hex('-')}" for _ in range(4)]
    t.act("setup", on=False)
    t.log("card setup finished")
    t.forget_log()
    t.act("setup", on=True)
    t.act("card", uid=new[0])  # at once: the terminal may not know yet
    t.shows("Karte erfasst")
    t.picture("setup-number")
    t.tap("Karte erfasst")
    t.until(lambda: t.areas() == [], "the setup screen")
    t.picture("setup")
    t.forget_log()
    for uid, text in ((new[1], "Karte erfasst"), (new[1], "Karte erfasst"), ("04-E3-A0-00-00-00-01", "Bereits vergeben"),
                      ("08-3A-91-5C", "Bitte die Karte benutzen")):
        t.act("card", uid=uid)
        t.shows(text)
        t.tap(text)
        t.until(lambda: t.areas() == [], "the setup screen")
    while not t.lines.empty():
        line = t.lines.get()
        assert "/terminal/punch" not in line, f"tried to book during card setup: {line}"
    t.act("setup", on=False)
    t.act("card", uid=new[2])  # at once again: must not book either
    t.shows("Anlernen beendet")
    t.picture("setup-ended")
    t.idle()
    t.act("setup", on=True)
    t.log("Card setup on")
    t.until(lambda: t.areas() == [], "the setup screen")
    t.act("fault", value="down")
    t.act("card", uid=new[3])
    t.shows("Keine Verbindung", 20)
    t.picture("setup-offline")
    t.log("Card setup off", 20)
    t.idle()
    t.act("setup", on=False)
    t.act("fault", value="none")
    t.log(r"GET /health: 200", 70)

    print("Settings and restart from remote")
    t.act("settings", value={"brightness": 50, "dimmedBrightness": 0, "dimAfterSeconds": 10, "sound": False, "language": "en"})
    t.shows("DE", 10)  # the button names the other language
    t.until(lambda: 0 < t.state["backlight"] < 0.5, "half brightness")
    t.until(lambda: t.state["backlight"] == 0, "a dark display", 14)
    t.act("canned", value="started")
    sounds = t.sounds
    t.act("card", uid=card)
    t.shows("Clocked in")
    t.until(lambda: t.state["backlight"] > 0, "a card to wake the display")
    assert t.sounds == sounds, "a sound although it is switched off"
    t.act("canned", value="")
    t.idle()
    t.forget_log()
    t.act("restart")
    t.log("Restarting, asked for by an admin", 20)
    t.log(r"Queue loaded in \d+ ms, 0 waiting", 20)
    t.log("Key accepted", 40)
    t.shows("DE")
    t.forget_log()
    t.act("settings", value={"language": "de", "cardCheckMs": 2000})
    t.log("Settings: brightness 100/30 %, dims after 60 s, sound on, language de, card check every 2000 ms", 10)
    t.shows("EN")
    time.sleep(6)  # asked again meanwhile
    while not t.lines.empty():
        assert "Restarting" not in t.lines.get(), "restarted twice"
    t.act("settings", value={})
    t.log("language free, card check every 250 ms", 10)

    print("Finger still down from the last message when the next card comes")
    t.act("canned", value="started")
    t.act("card", uid=card)
    t.shows("Eingestempelt")
    t.act("touch", x=160, y=120)
    time.sleep(0.2)
    t.act("canned", value="stopped")
    t.act("card", uid=card)
    t.shows("Ausgestempelt")
    t.act("release")
    time.sleep(0.5)
    assert "Ausgestempelt" in t.areas(), "the finger dismissed the wrong message"
    t.idle()

    print("Slow server: 'saved' first, then the answer")
    t.act("canned", value="started")
    t.act("fault", value="slow")
    t.act("card", uid=card)
    t.shows("Gespeichert", 4)
    t.picture("saved")
    t.shows("Eingestempelt", 8)
    t.idle()

    print("Lost answer: sent again with the same number, booked once")
    unknown = "04-FE-00-00-00-00-02"
    t.act("canned", value="")
    t.act("fault", value="lostAnswer")
    t.forget_log()
    t.act("card", uid=unknown)
    t.log("answer 404 lost on the way")
    t.shows("Gespeichert")
    t.act("fault", value="none")
    t.log(r"Scan \d+: HTTP 404 terminal.unknownCard, 0 waiting", 70)
    t.idle()

    print("Guest Wi-Fi and proxy errors never cost a scan")
    for fault, status in (("guestWifi", 200), ("badGateway", 502)):
        t.act("fault", value=fault)
        t.forget_log()
        t.act("card", uid=unknown)
        t.log(rf"Scan \d+: HTTP {status} , 1 waiting")
        t.act("fault", value="none")
        t.log(r"Scan \d+: HTTP 404 terminal.unknownCard, 0 waiting", 70)
        t.idle()

    print("Cable pulled, three scans, power cut, power and cable back")
    t.act("cable", on=False)
    t.log("ethernet.*(Disconnected|lost|disconnect)", 15)
    for i in range(3):
        t.act("card", uid=f"04-FE-00-00-00-01-0{i}")
        t.shows("Gespeichert")
        t.idle()
    t.picture("offline")
    t.act("power", on=False)
    t.forget_log()
    t.act("power", on=True)
    t.log(r"Queue loaded in \d+ ms, 3 waiting")
    t.shows("EN")
    t.picture("no-clock")
    t.act("card", uid=card)
    t.shows("Uhrzeit fehlt")
    t.picture("scan-without-clock")
    t.act("canned", value="unknownCard")
    t.act("cable", on=True)
    t.log(r"Scan \d+: HTTP 404 terminal.unknownCard, 0 waiting", 60)

    print("Key refused")
    t.act("canned", value="invalidKey")
    t.idle()
    t.act("card", uid=card)
    t.shows("Terminal nicht eingerichtet")
    t.idle()
    t.picture("wrong-key")
    t.act("canned", value="unknownCard")
    t.restart()
    t.log(r"Scan \d+: HTTP 404 terminal.unknownCard, 0 waiting", 60)
    t.act("canned", value="")
    print("All checks passed")


if __name__ == "__main__":
    try:
        main()
    except AssertionError as e:
        sys.exit(f"FAILED: {e}")
