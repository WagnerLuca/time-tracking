#!/usr/bin/env python3
"""Terminals that lose their network, their answers and their power, against a real server.

    make -C firmware/terminal build/core_host
    python3 firmware/terminal/simulator/simulate.py [--url http://localhost:7000] [--terminals 12] [--scans 84]

Drives the terminal's real queue rules (core_host) and sends to the real API. Every terminal gets its own
organization, so nothing existing is touched; still only for a development server, and only local addresses
are accepted. At the end the server must hold exactly the time entries that the scans confirmed with a beep add up to.

Overlapping retries need a server on PostgreSQL. The in-memory database has no transactions: use --no-overlap there.
"""
import argparse
import datetime as dt
import json
import pathlib
import random
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo

HOST = pathlib.Path(__file__).resolve().parent.parent / "build" / "core_host"
ZONE = ZoneInfo("Europe/Berlin")  # default of a new organization, business day end 00:00
DOUBLE_SCAN_MS = 60_000
NOTHING = (0, False, {})


def call(url, method="GET", body=None, headers=None):
    """(status, is problem JSON, parsed body); status 0 without an answer."""
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(url, data, {"Content-Type": "application/json", **(headers or {})}, method=method)
    try:
        with urllib.request.urlopen(request, timeout=30) as r:
            raw, status, kind = r.read(), r.status, r.headers.get_content_type()
    except urllib.error.HTTPError as e:
        raw, status, kind = e.read(), e.code, e.headers.get_content_type()
    except OSError:
        return NOTHING
    try:
        return status, kind == "application/problem+json", json.loads(raw) if raw else {}
    except ValueError:
        return status, False, {}


class Account:
    """An organization with one owner who holds two cards, and one API key."""

    def __init__(self, api, name, settings):
        self.api, stamp = api, f"{name}-{secrets.token_hex(4)}"
        user = {"email": f"{stamp}@sim.test", "password": "Simulator-123", "firstName": "Sim", "lastName": name}
        self.ok("Auth/register", "POST", user)
        login = self.ok("Auth/login", "POST", {"email": user["email"], "password": user["password"]})
        self.token = login["accessToken"]
        org = f"organizations/{stamp}"
        self.org_id = self.ok("organizations", "POST", {"name": stamp, "slug": stamp})["id"]
        self.ok(f"{org}/settings", "PUT", settings)
        self.key = self.ok(f"{org}/api-keys", "POST", {"name": name})["key"]
        # As an admin would type them; the terminal reads the same cards with dashes
        self.cards = [f"04-{random.randbytes(6).hex('-')}".upper() for _ in range(2)]
        for card in self.cards:
            self.ok(f"{org}/members/{login['user']['id']}/cards", "POST", {"cardId": card.replace("-", ":").lower()})

    def ok(self, path, method="GET", body=None):
        auth = {"Authorization": f"Bearer {self.token}"} if hasattr(self, "token") else {}
        status, _, data = call(f"{self.api}/{path}", method, body, auth)
        if not 200 <= status < 300:
            raise SystemExit(f"{method} {path}: {status} {data}")
        return data

    def entries(self):
        items = []
        while True:
            page = self.ok(f"TimeTracking?organizationId={self.org_id}&limit=200&offset={len(items)}")["items"]
            items += page
            if len(page) < 200:
                return sorted(items, key=lambda e: e["startTime"])


class Device:
    def __init__(self, folder, name):
        self.folder, self.name, self.process = folder, name, None
        self.start()

    def start(self):
        self.process = subprocess.Popen([HOST, self.folder, self.name], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
        answer = self.process.stdout.readline().split()
        if answer[:1] != ["ready"]:
            raise RuntimeError(f"{self.name} does not start: {answer}")

    def tell(self, *fields):
        self.process.stdin.write("\t".join(str(f) for f in fields) + "\n")
        self.process.stdin.flush()

    def ask(self, *fields):
        self.tell(*fields)
        return self.process.stdout.readline().rstrip("\n").split("\t")

    def power_cut(self):
        self.process.kill()
        self.process.wait()

    def stored(self):
        return {int(p.stem): p.read_text().split() for p in pathlib.Path(self.folder).glob("*.scan")}

    def answer(self, mono, response):
        status, problem, body = response
        return self.ask("answer", mono, status, int(problem), body.get("code") or "", body.get("action") or "", int(body.get("repeated") or False))


def send(account, punch_id, badge, scanned_at):
    body = {"badgeId": badge, "clientPunchId": punch_id}
    if scanned_at != "-":
        body["scannedAt"] = scanned_at
    return call(f"{account.api}/terminal/punch", "POST", body, {"X-Api-Key": account.key})


def ms(text):
    return round(dt.datetime.fromisoformat(text).timestamp() * 1000)


def expected_entries(scans, cards):
    """What docs/TERMINAL.md says these scans mean: [(start, end or None when forgotten)]."""
    entries, last = [], None
    day = lambda at: dt.datetime.fromtimestamp(at / 1000, ZONE).date()
    for at, card in scans:
        if card not in cards or (last and last[1] == card and at - last[0] < DOUBLE_SCAN_MS):
            continue
        last = (at, card)
        if entries and entries[-1][1] is None and day(entries[-1][0]) == day(at):
            entries[-1] = (entries[-1][0], at)
        else:
            entries.append((at, None))
    return entries


def backlog(args, number, folder, count):
    """Three days of scans in fast motion, all sent late."""
    rng = random.Random(args.seed * 1000 + number)
    account = Account(args.api, f"sim{number}", {"terminalUnknownCardLimit": 200})
    device = Device(folder, f"sim{number}")
    end = int(time.time() * 1000) - 60_000
    now = end - 66 * 3600_000
    beeped, late, mono, made, network = {}, [], 0, 0, True

    def cut(what):
        nonlocal mono
        count["power cut " + what] += 1
        device.power_cut()
        mono = 0

    while made < args.scans or device.stored():
        if made < args.scans and rng.random() < 0.6:
            made += 1
            left, room = args.scans - made, end - now
            again = beeped and rng.random() < 0.1
            now += rng.randint(3_000, 50_000) if again else rng.randint(61_000, min(2 * room // (left + 1), room - left * 61_000))
            card = beeped[max(beeped)][1] if again else rng.choice(account.cards)
            if rng.random() < 0.04:
                card = "04-DE-AD-BE-EF-00-0" + str(number % 10)
            if rng.random() < 0.05:  # power fails while the scan is being saved
                device.tell("scan", card, now, 1)
                time.sleep(rng.random() * 0.002)
                cut("while saving")
                for seq, (_, _, at) in device.stored().items():
                    if int(at) == now:
                        beeped[seq] = (now, card)
                device.start()
            else:
                result = device.ask("scan", card, now, 1)
                if result[0] != "queued":
                    raise RuntimeError(result)
                beeped[int(result[1])] = (now, card)
            if rng.random() < 0.1:
                network = not network
                if network:
                    device.ask("wake")
            continue
        if made >= args.scans:
            network = True
        request = device.ask("next", mono, now + 10_000)  # late enough to be a queued scan
        if request[0] == "wait":
            mono += max(int(request[1]), 1)
            continue
        fault = "no network" if not network else rng.choices(
            ["none", "request lost", "answer lost", "answer late", "502", "guest page", "guest 403", "cut before", "cut after"],
            [60, 7, 10, 8 if args.overlap else 0, 4, 4, 3, 2, 2])[0]
        if fault.startswith("cut"):
            if fault == "cut after":
                send(account, *request[2:])
            cut("after sending" if fault == "cut after" else "before sending")
            device.start()
            continue
        count[fault] += 1
        response = NOTHING
        if fault in ("none", "answer lost", "502"):
            response = send(account, *request[2:])
            count["requests"] += 1
            if response[0] == 429 and not response[2].get("code"):
                count["rate limit"] += 1
                time.sleep(2)
            elif fault == "answer lost":
                response = NOTHING
            elif fault == "502":
                response = (502, False, {})
        elif fault == "answer late":  # the retry overtakes the first attempt
            late.append(threading.Thread(target=send, args=(account, *request[2:])))
            late[-1].start()
        elif fault == "guest page":
            response = (200, False, {})
        elif fault == "guest 403":
            response = (403, False, {})
        outcome = device.answer(mono, response)
        if outcome[0] != "kept":
            count[outcome[2]] += 1
            if outcome[0] == "dropped" and outcome[2] != "unknown_card":
                raise RuntimeError(f"{device.name}: scan {request} refused: {response}")
        mono += 50

    device.power_cut()
    for thread in late:
        thread.join()
    count["scans"] += len(beeped)
    expected = expected_entries([beeped[seq] for seq in sorted(beeped)], account.cards)
    actual = [(ms(e["startTime"]), None if e["isFailure"] or e["isRunning"] else ms(e["endTime"])) for e in account.entries()]
    count["entries"] += len(actual)
    if actual != expected:
        wrong = next((i for i, (a, b) in enumerate(zip(actual, expected)) if a != b), min(len(actual), len(expected)))
        return f"{device.name}: {len(actual)} entries instead of {len(expected)}, first difference at {wrong}: {actual[wrong:wrong + 1]} instead of {expected[wrong:wrong + 1]}"
    return None


def live(args, folder, count):
    """A person in front of the terminal, in real time; the answer to the second scan is lost."""
    account = Account(args.api, "live", {"terminalDoubleScanSeconds": 5})
    device = Device(folder, "live")
    begin = time.monotonic()
    mono = lambda: int((time.monotonic() - begin) * 1000)
    for i, screen in enumerate(["started", "stopped", "started", "stopped"]):
        time.sleep(0 if i == 0 else 5.5)
        at = int(time.time() * 1000)
        device.ask("scan", account.cards[0], at, 1)
        request = device.ask("next", mono(), at + 20)
        if request[0] != "send" or request[4] != "-":
            return f"live scan was not sent at once without scannedAt: {request}"
        response = send(account, *request[2:])
        if i == 1:
            device.answer(mono(), NOTHING)
            time.sleep(int(device.ask("next", mono(), at + 100)[1]) / 1000 + 0.01)
            request = device.ask("next", mono(), int(time.time() * 1000))
            if request[0] != "send" or request[4] == "-":
                return f"retry must name the scan time: {request}"
            response = send(account, *request[2:])
        outcome = device.answer(mono(), response)
        if outcome[0] != "booked" or outcome[2] != screen:
            return f"live scan {i + 1}: {outcome} instead of {screen}, server said {response}"
        times = [ms(t) for e in account.entries() for t in (e["startTime"], e["endTime"]) if t]
        if abs(max(times) - at) > 2000:
            return f"live scan {i + 1} was booked {max(times) - at} ms off"
        count["live"] += 1
    device.power_cut()
    return None if len(account.entries()) == 2 else "live: not two entries"


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--url", default="http://localhost:7000")
    parser.add_argument("--terminals", type=int, default=12)
    parser.add_argument("--scans", type=int, default=84, help="per terminal")
    parser.add_argument("--seed", type=int, default=random.randrange(10**6))
    parser.add_argument("--no-overlap", dest="overlap", action="store_false", help="for a server on the in-memory database")
    args = parser.parse_args()
    if urllib.parse.urlparse(args.url).hostname not in ("localhost", "127.0.0.1", "::1"):
        sys.exit("Only against a local development server: this creates accounts and time entries.")
    if not HOST.exists():
        sys.exit("Build the core first: make -C firmware/terminal build/core_host")
    args.api = args.url.rstrip("/") + "/api/v1"
    print(f"seed {args.seed}")
    count, folder, started = Counter(), tempfile.mkdtemp(prefix="wl-terminal-"), time.monotonic()
    try:
        with ThreadPoolExecutor(args.terminals + 1) as pool:
            runs = [pool.submit(backlog, args, n, f"{folder}/{n}", count) for n in range(1, args.terminals + 1)]
            runs.append(pool.submit(live, args, f"{folder}/live", count))
            problems = []
            for run in runs:
                try:
                    problems.append(run.result())
                except (Exception, SystemExit) as e:  # report every terminal, not only the first
                    problems.append(f"{type(e).__name__}: {e}")
            problems = [p for p in problems if p]
    finally:
        shutil.rmtree(folder)
    print(", ".join(f"{name}: {n}" for name, n in sorted(count.items())))
    print(f"{time.monotonic() - started:.0f} s")
    for problem in problems:
        print("WRONG", problem)
    print("FAILED" if problems else "Every confirmed scan was booked exactly once, in order.")
    sys.exit(1 if problems else 0)


if __name__ == "__main__":
    main()
