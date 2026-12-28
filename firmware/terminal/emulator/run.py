#!/usr/bin/env python3
"""The wall terminal on a computer: the real firmware in Espressif's QEMU, operated from a browser.

    python3 emulator/run.py --listen 0.0.0.0        then open http://<this computer>:7111

QEMU emulates the ESP32-S3 itself: processor, flash, PSRAM, network card, display memory. This script
is everything around the board: finger, cards, buzzer, power plug, network cable, and a faulty network
between terminal and backend. Setup and limits: README.md next to this file.
"""

import argparse
import hashlib
import http.client
import http.server
import ipaddress
import json
import os
import pathlib
import queue
import shutil
import signal
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import zlib

HERE = pathlib.Path(__file__).resolve().parent
HOME = pathlib.Path(os.environ.get("WL_EMULATOR_HOME", pathlib.Path.home() / ".local/share/wl-terminal-emulator"))
FLASH_SIZE = 16 * 1024 * 1024
WIDTH, HEIGHT = 320, 240  # as mounted; the panel itself is 240 x 320 and the firmware turns the picture
DEVICE_PROXY_PORT = 7110  # fixed in emulator.yaml

# Answers the backend would only give in rare situations. Sent instead of asking it, so nothing is booked.
CANNED = {
    "unknownCard": (404, "terminal.unknownCard"),
    "tooManyUnknown": (429, "terminal.tooManyUnknown"),
    "cardBlocked": (403, "terminal.cardBlocked"),
    "twoFactorRequired": (403, "org.twoFactorRequired"),
    "timerElsewhere": (409, "terminal.timerElsewhere"),
    "periodClosed": (409, "period.closed"),
    "outOfOrder": (409, "terminal.outOfOrder"),
    "invalidKey": (401, "terminal.invalidKey"),
    "serverError": (409, "common.unexpected"),
    "started": (200, "Started"),
    "stopped": (200, "Stopped"),
    "closedFailure": (200, "ClosedFailure"),
    "repeated": (200, "Started"),
}
FAULTS = ("none", "down", "lostAnswer", "slow", "badGateway", "guestWifi")


class Panel:
    """What the browsers see. Every change goes to all of them."""

    def __init__(self):
        self.lock = threading.Lock()
        self.browsers = set()
        self.frame, self.frame_number = b"", 0
        self.state = {"power": False, "cable": True, "fault": "none", "canned": "", "areas": [], "backlight": 1.0,
                      "frame": 0, "cards": [], "backend": ""}
        self.log = []

    def set(self, **changes):
        with self.lock:
            changes = {k: v for k, v in changes.items() if self.state.get(k) != v}
            self.state.update(changes)
        if changes:
            self.tell("state", changes)

    def write(self, source, text):
        line = {"at": time.strftime("%H:%M:%S"), "source": source, "text": text}
        with self.lock:
            self.log = self.log[-299:] + [line]
        self.tell("log", line)

    def tell(self, event, data):
        with self.lock:
            for browser in self.browsers:
                try:
                    browser.put_nowait((event, data))
                except queue.Full:
                    pass

    def show(self, png):
        with self.lock:
            self.frame, self.frame_number = png, self.frame_number + 1
        self.set(frame=self.frame_number)


def png(width, height, rgb):
    def chunk(kind, data):
        return len(data).to_bytes(4, "big") + kind + data + zlib.crc32(kind + data).to_bytes(4, "big")

    rows = b"".join(b"\0" + rgb[y * width * 3:(y + 1) * width * 3] for y in range(height))
    header = width.to_bytes(4, "big") + height.to_bytes(4, "big") + bytes((8, 2, 0, 0, 0))
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows, 1)) + chunk(b"IEND", b"")


def upright(ppm):
    """QEMU's picture of the 240 x 320 panel, turned the way the terminal hangs on the wall."""
    magic, size, depth, pixels = ppm.split(b"\n", 3)
    w, h = map(int, size.split())
    if magic != b"P6" or depth != b"255" or (w, h) != (HEIGHT, WIDTH):
        return None
    planes = [pixels[c::3] for c in range(3)]
    out = bytearray(w * h * 3)
    for y in range(HEIGHT):  # each upright row is a column of the panel, read from the bottom up
        column = HEIGHT - 1 - y if TURN_LEFT else y
        for c in range(3):
            line = planes[c][column::w]
            out[y * WIDTH * 3 + c:(y + 1) * WIDTH * 3:3] = line if TURN_LEFT else line[::-1]
    return bytes(out)


TURN_LEFT = True


def to_panel(x, y):
    """Upright coordinates to those the touch controller reports."""
    return (HEIGHT - 1 - y, x) if TURN_LEFT else (y, WIDTH - 1 - x)


class Device:
    """The board: QEMU, its serial ports and its flash."""

    def __init__(self, panel, args):
        self.panel, self.args = panel, args
        self.folder = args.state
        self.folder.mkdir(parents=True, exist_ok=True)
        self.flash = self.folder / "flash.bin"
        self.process = self.link = self.monitor = None
        self.lock = threading.RLock()
        self.monitor_lock = threading.Lock()

    def flash_firmware(self):
        """Like esphome run: replaces the firmware, never the queue or the settings."""
        image = self.args.firmware.read_bytes()
        stamp, digest = self.folder / "firmware.sha256", hashlib.sha256(image).hexdigest()
        if self.args.erase or not self.flash.exists():
            with self.flash.open("wb") as f:
                for _ in range(FLASH_SIZE // 65536):
                    f.write(b"\xff" * 65536)
        elif stamp.exists() and stamp.read_text() == digest:
            return
        with self.flash.open("r+b") as f:
            f.write(image)
        stamp.write_text(digest)
        self.panel.write("emulator", f"Firmware flashed ({len(image) // 1024} kB)")

    def on(self):
        with self.lock:
            if self.process:
                return
            for name in ("link", "monitor"):
                (self.folder / name).unlink(missing_ok=True)
            env = dict(os.environ)
            libs = [str(HOME / "libs"), str(HOME / "libs/pulseaudio"), env.get("LD_LIBRARY_PATH", "")]
            env["LD_LIBRARY_PATH"] = ":".join(p for p in libs if p)
            self.process = subprocess.Popen([
                str(self.args.qemu), "-machine", "esp32s3", "-m", "8M", "-display", "none",
                "-drive", f"file={self.flash},if=mtd,format=raw",
                "-global", "driver=ssi_psram,property=is_octal,value=true",
                "-nic", "user,model=open_eth,id=net",
                "-serial", "stdio",
                "-chardev", f"socket,id=link,path={self.folder}/link,server=on,wait=off", "-serial", "chardev:link",
                "-qmp", f"unix:{self.folder}/monitor,server=on,wait=off",
            ], stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env)
            threading.Thread(target=self.read_log, args=(self.process,), daemon=True).start()
            self.monitor = self.connect("monitor").makefile("rw")
            self.monitor.readline()  # greeting
            self.ask("qmp_capabilities")
            self.link = self.connect("link")
            threading.Thread(target=self.read_link, args=(self.link,), daemon=True).start()
            if not self.panel.state["cable"]:
                self.ask("set_link", name="net", up=False)
            self.panel.set(power=True)
            self.panel.write("emulator", "Power on")

    def connect(self, name):
        for _ in range(100):
            s = socket.socket(socket.AF_UNIX)
            try:
                s.connect(str(self.folder / name))
                return s
            except OSError:
                s.close()
                if self.process.poll() is not None:
                    break
                time.sleep(0.05)
        raise SystemExit("QEMU did not start. Is setup.sh done?\n" + "\n".join(e["text"] for e in self.panel.log[-10:]))

    def off(self):
        """Pulls the plug: whatever was not in flash is gone."""
        with self.lock:
            if not self.process:
                return
            self.process.kill()
            self.process.wait()
            with self.monitor_lock:
                self.link.close()
                self.monitor.close()
                self.process = self.link = self.monitor = None
            self.panel.set(power=False, areas=[], backlight=0.0)
            self.panel.tell("sound", [0, 0])
            self.panel.write("emulator", "Power cut")

    def ask(self, command, **arguments):
        with self.monitor_lock:
            if not self.monitor:
                return False
            try:
                self.monitor.write(json.dumps({"execute": command, "arguments": arguments}) + "\n")
                self.monitor.flush()
                while line := self.monitor.readline():
                    answer = json.loads(line)
                    if "return" in answer or "error" in answer:
                        return "return" in answer
            except (OSError, ValueError):
                pass
            return False

    def tell(self, line):
        with self.lock:
            if self.link:
                self.link.sendall(line.encode() + b"\n")

    def read_log(self, process):
        for raw in process.stdout:
            text = raw.decode(errors="replace").rstrip()
            while "\x1b[" in text:  # colours
                start = text.index("\x1b[")
                end = next((i for i in range(start + 2, len(text)) if text[i].isalpha()), len(text) - 1)
                text = text[:start] + text[end + 1:]
            if text:
                self.panel.write("device", text)
                if self.args.verbose:
                    print(text, flush=True)
        if self.process is process and process.wait() != 0:
            self.panel.write("emulator", f"QEMU ended with code {process.returncode}")

    def read_link(self, link):
        try:
            for raw in link.makefile("rb"):
                kind, _, rest = raw.decode(errors="replace").rstrip().partition(" ")
                try:
                    if kind == "A":
                        self.panel.set(areas=json.loads(rest))
                    elif kind == "B":
                        self.panel.set(backlight=float(rest))
                    elif kind == "F":
                        self.panel.tell("sound", [float(v) for v in rest.split()])
                except ValueError:
                    pass
        except OSError:
            pass

    def film(self):
        """Ten pictures a second of what is on the display, while somebody watches."""
        shot, last = self.folder / "screen.ppm", None
        while True:
            time.sleep(0.1)
            if not self.panel.browsers or not self.ask("screendump", filename=str(shot)):
                last = last if self.process else None
                continue
            data = shot.read_bytes()
            if data != last:
                last = data
                if picture := upright(data):
                    self.panel.show(png(WIDTH, HEIGHT, picture))


class Backend:
    """The development server, with the emulator as one of its terminals."""

    def __init__(self, panel, args):
        self.panel, self.url, self.key = panel, args.backend.rstrip("/"), args.key
        parts = urllib.parse.urlsplit(self.url)
        self.host, self.port, self.https = parts.hostname, parts.port, parts.scheme == "https"
        self.args, self.key_id = args, None
        if not self.key:
            self.enrol(args)

    def enrol(self, args):
        """Creates a key and gives the demo organization's members cards."""
        self.log_in()
        org = f"organizations/{args.org}"
        for key in self.call(f"{org}/api-keys"):
            if key["name"] == "Emulator":
                self.call(f"{org}/api-keys/{key['id']}", "DELETE")
        created = self.call(f"{org}/api-keys", "POST", {"name": "Emulator"})
        self.key, self.key_id = created["key"], created["id"]
        cards = []
        members = sorted(self.call(org)["members"], key=lambda m: m["id"])[:4]
        for i, member in enumerate(members):
            uid = f"04-E3-A0-00-00-00-{i + 1:02X}"
            self.card(org, member["id"], uid, "Emulator")
            cards.append({"uid": uid, "name": f"{member['firstName']} {member['lastName']}"})
        blocked = "04-E3-A0-00-00-00-B0"
        if card := self.card(org, members[0]["id"], blocked, "Emulator (blocked)"):
            self.call(f"{org}/members/{members[0]['id']}/cards/{card['id']}", "PUT", {"isBlocked": True})
        cards.append({"uid": blocked, "name": "Blocked card"})
        self.panel.set(cards=cards)

    def log_in(self):
        self.token = ""
        email, _, password = self.args.login.partition(":")
        self.token = self.call("Auth/login", "POST", {"email": email, "password": password})["accessToken"]

    def card_setup(self, on):
        """What an admin does in the app: Organisation, Terminal, "Karten anlernen"."""
        self.admin("card-setup", "POST" if on else "DELETE")

    def admin(self, what, method, body=None):
        path = f"organizations/{self.args.org}/api-keys/{self.key_id}/{what}"
        try:
            self.call(path, method, body)
        except urllib.error.HTTPError as e:
            if e.code != 401:
                raise
            self.log_in()  # the login of the start has expired
            self.call(path, method, body)

    def card(self, org, member, uid, label):
        try:
            return self.call(f"{org}/members/{member}/cards", "POST", {"cardId": uid.replace("-", ""), "label": label})
        except urllib.error.HTTPError as e:
            if e.code != 409:  # there since the last run
                raise
            return None

    def call(self, path, method="GET", body=None):
        request = urllib.request.Request(f"{self.url}/api/v1/{path}", None if body is None else json.dumps(body).encode(),
                                         {"Content-Type": "application/json", "Authorization": f"Bearer {self.token}"},
                                         method=method)
        with urllib.request.urlopen(request, timeout=30) as r:
            raw = r.read()
        return json.loads(raw) if raw else None

    def forward(self, method, path, body, headers):
        kind = http.client.HTTPSConnection if self.https else http.client.HTTPConnection
        connection = kind(self.host, self.port, timeout=30)
        try:
            connection.request(method, path, body or None, headers)
            answer = connection.getresponse()
            return answer.status, answer.headers.get("Content-Type", ""), answer.read()
        finally:
            connection.close()


def network_handler(panel, backend):
    """The network between terminal and backend, with whatever fault is switched on."""

    class Handler(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *_):
            pass

        def handle_request(self):
            body = self.rfile.read(int(self.headers.get("Content-Length") or 0))
            fault, punch = panel.state["fault"], self.path.endswith("/terminal/punch")
            self.quiet = self.path.endswith(("/terminal/state", "/terminal/info"))  # asked every five seconds
            if fault == "down":
                return self.drop("no answer")
            if fault == "badGateway":
                return self.answer(502, "text/html", b"<h1>502 Bad Gateway</h1>")
            if fault == "guestWifi":
                return self.answer(200, "text/html", b"<html>Please accept our terms</html>")
            if fault == "slow":
                time.sleep(4)
            canned = panel.state["canned"]
            if canned and (punch or (canned == "invalidKey" and self.path.startswith("/api/"))):
                status, code = CANNED[canned]
                if status == 200:
                    now = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
                    data = {"action": code, "repeated": canned == "repeated", "firstName": "Mia", "lastName": "Muster",
                            "entry": {"startTime": now, "endTime": None if code == "Started" else now}}
                    return self.answer(200, "application/json", json.dumps(data).encode())
                return self.answer(status, "application/problem+json",
                                   json.dumps({"status": status, "code": code, "detail": "from the emulator"}).encode())
            headers = {"Content-Type": "application/json"}
            if self.path.startswith("/api/"):
                headers["X-Api-Key"] = backend.key
            try:
                status, kind, data = backend.forward(self.command, self.path, body, headers)
            except OSError as e:
                return self.drop(f"backend: {e}")
            if fault == "lostAnswer" and punch:
                return self.drop(f"answer {status} lost on the way")
            self.answer(status, kind, data)

        do_GET = do_POST = handle_request

        def drop(self, why):
            panel.write("network", f"{self.command} {self.path}: {why}")
            self.close_connection = True
            self.connection.shutdown(socket.SHUT_RDWR)

        def answer(self, status, kind, data):
            text = ""
            if "json" in kind:
                parsed = json.loads(data)
                text = " " + str(parsed.get("code") or parsed.get("action") or parsed.get("status") or "")
            if not (self.quiet and status == 200):
                panel.write("network", f"{self.command} {self.path}: {status}{text}")
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)

    return Handler


def panel_handler(panel, device, backend):
    class Handler(http.server.BaseHTTPRequestHandler):
        protocol_version = "HTTP/1.1"

        def log_message(self, *_):
            pass

        def do_GET(self):
            path = self.path.partition("?")[0]
            if path == "/":
                self.reply(200, "text/html; charset=utf-8", (HERE / "panel.html").read_bytes())
            elif path == "/screen.png":
                self.reply(200, "image/png", panel.frame)
            elif path == "/events":
                self.events()
            else:
                self.reply(404, "text/plain", b"")

        def events(self):
            mine = queue.Queue(1000)
            with panel.lock:
                first = [("state", dict(panel.state)), *(("log", line) for line in panel.log)]
                panel.browsers.add(mine)
            try:
                self.send_response(200)
                self.send_header("Content-Type", "text/event-stream")
                self.send_header("Cache-Control", "no-store")
                self.send_header("Connection", "close")
                self.end_headers()
                self.close_connection = True
                while True:
                    for event, data in first:
                        self.wfile.write(f"event: {event}\ndata: {json.dumps(data)}\n\n".encode())
                    self.wfile.flush()
                    try:
                        first = [mine.get(timeout=10)]
                    except queue.Empty:
                        first = [("ping", 0)]
            except OSError:
                pass
            finally:
                with panel.lock:
                    panel.browsers.discard(mine)

        def do_POST(self):
            # JSON only: no other web page can send that here without this server's consent
            if self.headers.get("Content-Type") != "application/json":
                return self.reply(415, "text/plain", b"")
            try:
                body = json.loads(self.rfile.read(min(int(self.headers["Content-Length"]), 4096)))
                self.act(body)
                self.reply(204, "text/plain", b"")
            except (KeyError, TypeError, ValueError):
                self.reply(400, "text/plain", b"")

        def act(self, body):
            do = body["do"]
            if do == "touch":
                x, y = to_panel(min(max(int(body["x"]), 0), WIDTH - 1), min(max(int(body["y"]), 0), HEIGHT - 1))
                device.tell(f"T {x} {y}")
            elif do == "release":
                device.tell("U")
            elif do == "card":
                uid = str(body["uid"]).strip().upper().replace(":", "-").replace(" ", "-")
                if not uid or len(uid) > 40 or set(uid) - set("0123456789ABCDEF-"):
                    raise ValueError
                panel.write("emulator", f"Card held up: ...{uid.replace('-', '')[-4:]}")
                device.tell(f"C {uid}")
            elif do == "power":
                device.on() if body["on"] else device.off()
            elif do == "cable":
                panel.set(cable=bool(body["on"]))
                device.ask("set_link", name="net", up=bool(body["on"]))
                panel.write("emulator", "Network cable " + ("plugged in" if body["on"] else "pulled"))
            elif do == "setup" and backend.key_id:
                try:
                    backend.card_setup(bool(body["on"]))
                    panel.write("emulator", "Admin: card setup " + ("started" if body["on"] else "finished"))
                except OSError as e:
                    panel.write("emulator", f"Card setup: {e}")
            elif do in ("settings", "restart") and backend.key_id:  # what an admin does to this terminal in the app
                try:
                    if do == "settings":
                        backend.admin("terminal-settings", "PUT", dict(body["value"]))
                    else:
                        backend.admin("restart", "POST")
                    panel.write("emulator", f"Admin: {do}")
                except OSError as e:
                    panel.write("emulator", f"{do}: {e}")
            elif do == "fault" and body["value"] in FAULTS:
                panel.set(fault=body["value"])
            elif do == "canned" and (not body["value"] or body["value"] in CANNED):
                panel.set(canned=body["value"])
            else:
                raise ValueError

        def reply(self, status, kind, data):
            self.send_response(status)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(data)

    return Handler


def local(url):
    host = urllib.parse.urlsplit(url).hostname or ""
    try:
        return host == "localhost" or ipaddress.ip_address(host).is_private
    except ValueError:
        return False


class Server(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def handle_error(self, *_):  # a browser or the device hung up
        if not isinstance(sys.exc_info()[1], OSError):
            super().handle_error(*_)


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--firmware", type=pathlib.Path, default=HOME / "firmware.bin", help="made by setup.sh / build.sh")
    parser.add_argument("--qemu", type=pathlib.Path, default=HOME / "qemu/bin/qemu-system-xtensa")
    parser.add_argument("--state", type=pathlib.Path, default=HOME / "device", help="folder with the device's flash")
    parser.add_argument("--erase", action="store_true", help="start with an empty flash, like a new board")
    parser.add_argument("--listen", default="127.0.0.1", help="0.0.0.0: the panel is open to the whole network, without a password")
    parser.add_argument("--port", type=int, default=7111)
    parser.add_argument("--backend", default="http://127.0.0.1:7000")
    parser.add_argument("--org", default="mueller-software")
    parser.add_argument("--login", default="max.mueller@example.com:Password123", help="email:password of an admin, to create key and cards")
    parser.add_argument("--key", help="use this terminal key instead of creating one")
    parser.add_argument("--verbose", action="store_true", help="print the device's log")
    args = parser.parse_args()
    if not local(args.backend):
        parser.error("only against a server in the local network: every scan books real working time")
    for path in (args.firmware, args.qemu):
        if not path.exists():
            parser.error(f"{path} is missing, see README.md")

    panel = Panel()
    panel.set(backend=args.backend)
    try:
        backend = Backend(panel, args)
    except urllib.error.HTTPError as e:
        parser.error(f"{e.url} answered {e.code}; check --login and --org")
    except OSError as e:
        parser.error(f"{args.backend} is not reachable: {e}")
    device = Device(panel, args)
    device.flash_firmware()
    network = Server(("127.0.0.1", DEVICE_PROXY_PORT), network_handler(panel, backend))
    threading.Thread(target=network.serve_forever, daemon=True).start()
    browser = Server((args.listen, args.port), panel_handler(panel, device, backend))
    device.on()
    threading.Thread(target=device.film, daemon=True).start()
    signal.signal(signal.SIGTERM, lambda *_: sys.exit())
    print(f"Terminal: http://{args.listen}:{args.port}", flush=True)
    try:
        browser.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        device.off()


if __name__ == "__main__":
    main()
