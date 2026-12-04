"""RubbleSeek gateway: ESP32 (USB serial) <-> MQTT broker <-> Node-RED.

Same role as the TP5 gateway: it only translates formats, the decisions stay on the device (fast buzzer loop)
and in Node-RED (victim alerts).

    Device -> Cloud   "S,12,SCAN,-,3,5,9,C,-61,..."   ->  GUID/telemetry/status   {"state": "scan", ...}
                      "D,2,C/WB/-61/1/80/3/0,..."     ->  GUID/telemetry/devices  {"devices": [...]}
                      "T,C,-58,1,67,1.2,2.8,0"        ->  GUID/telemetry/track    {"trend": "hotter", ...}
                      "E,MARK,1,C,-55,3"              ->  GUID/events             {"event": "mark", ...}
                      "A,MUTE,OK,ON"                  ->  GUID/ack                {"cmd": "MUTE", "ok": true}
    Cloud -> Device   GUID/commands {"cmd": "track", "id": "C"}  ->  "TRACK C\\n"   (full list: COMMANDS below)

Exam room (second scenario, same dashboard): the exam base ESP32 receives the seekers S1-S4 over ESP-NOW and prints
    "N,2,97,3,412,88"           ->  GUID/exam/node   {"id": 2, "x": 9.7, "y": 0.3, "up": 412, "bat": 88}  (heartbeat)
    "X,p7,-61/-/-70/-74,23"     ->  GUID/exam/seen   {"key": "p7", "rssi": [-61, null, -70, -74], "frames": 23}
    GUID/exam/commands {"cmd": "move", "id": 3, "x": 5, "y": 7.7}  ->  "MOVE 3 50 77"  (new layout from the controller)

Demo scenarios (only with --sim, used by the dashboard's Simulation page and guided tours):
    GUID/sim {"scenario": "victim-near"}  ->  the simulated seeker / exam room changes what it "hears"
    GUID/sim/state (retained)             <-  {"mode": "simulated", "scenario": "victim-near", "since": ..., "ok": true}
    Scenarios: normal, phone-appears, victim-near, victim-far, team-phone, team-leaves, unplug, replug, ack-loss,
    ack-ok, exam-phone-in-use, exam-phone-standby, exam-seeker-down, exam-seeker-back, exam-reset (SIM_SCENARIOS).
    With a real ESP32 the gateway publishes {"mode": "live"} there and refuses scenarios.

Run (conda env IoT: paho-mqtt 2.1, pyserial 3.5):
    python gateway.py /dev/cu.usbserial-XXXX      real ESP32 on USB
    python gateway.py --sim                       built-in fake ESP32 (no hardware)
    python gateway.py --manual                    type telemetry lines yourself (TP5 method: input() / print())
    add --broker localhost to use a local Mosquitto instead of broker.hivemq.com
"""
import argparse
import builtins
import json
import math
import queue
import random
import threading
import time

import paho.mqtt.client as mqtt

GUID = "a2bee9dc-4eaf-4866-bf59-0ae019b899a0"   # makes our topics unique on a public broker
T_STATUS = GUID + "/telemetry/status"
T_DEVICES = GUID + "/telemetry/devices"
T_TRACK = GUID + "/telemetry/track"
T_EVENTS = GUID + "/events"
T_ACK = GUID + "/ack"
T_COMMANDS = GUID + "/commands"
T_GATEWAY = GUID + "/gateway"                     # "online" / "offline" (retained, last will)
T_EXAM_NODE = GUID + "/exam/node"
T_EXAM_SEEN = GUID + "/exam/seen"
T_EXAM_ACK = GUID + "/exam/ack"
T_EXAM_CMD = GUID + "/exam/commands"
T_SIM = GUID + "/sim"                             # demo scenarios for --sim (dashboard tours)
T_SIM_STATE = GUID + "/sim/state"                 # retained: data mode + active scenario
BAUD = 115200
MAX_LINE = 512                    # longest valid line is ~300 bytes (D line with 8 phones)
SIM_SCENARIOS = ("normal", "phone-appears", "victim-near", "victim-far", "team-phone", "team-leaves", "unplug",
                 "replug", "ack-loss", "ack-ok", "exam-phone-in-use", "exam-phone-standby", "exam-seeker-down",
                 "exam-seeker-back", "exam-reset")

_print_lock = threading.Lock()


def print(*args, **kw):
    """Thread-safe print: the MQTT thread and the serial loop never mix their lines."""
    with _print_lock:
        builtins.print(*args, **kw, flush=True)


TREND = {"1": "hotter", "-1": "colder", "0": "steady"}


# ------------------------------------------------------------------ device line -> JSON
def parse_line(text):
    """Return (topic, dict, qos) for one line from the ESP32, or None if the line is not telemetry."""
    f = text.split(",")
    kind, now = f[0], int(time.time() * 1000)
    try:
        if kind == "S" and len(f) == 15:
            return T_STATUS, {
                "uptime": int(f[1]), "state": f[2].lower(), "target": None if f[3] == "-" else f[3],
                "phonesNearby": int(f[4]), "devices": int(f[5]), "naiveAddrs": int(f[6]),
                "best": None if f[7] == "-" else {"id": f[7], "rssi": int(f[8])},
                "wifiProbes": int(f[9]), "bleAdverts": int(f[10]), "findMy": int(f[11]),
                "muted": f[12] == "1", "radio": f[13].lower(), "threshold": int(f[14]), "ts": now}, 0
        if kind == "D" and len(f) == int(f[1]) + 2:
            devs = []
            for item in f[2:]:
                i, src, rssi, age, hits, addrs, fm = item.split("/")
                devs.append({"id": i, "src": src, "rssi": int(rssi), "age": int(age), "hits": int(hits),
                             "addrs": int(addrs), "findMy": fm == "1"})
            return T_DEVICES, {"count": len(devs), "devices": devs, "ts": now}, 0
        if kind == "T" and len(f) == 8:
            return T_TRACK, {"id": f[1], "rssi": int(f[2]), "trend": TREND.get(f[3], "steady"), "level": int(f[4]),
                             "dmin": float(f[5]), "dmax": float(f[6]), "lost": f[7] == "1", "ts": now}, 0
        if kind == "E" and len(f) >= 2:
            ev = {"event": f[1].lower(), "ts": now}
            if f[1] == "MARK" and len(f) == 6:
                ev.update(spot=int(f[2]), id=None if f[3] == "-" else f[3], rssi=int(f[4]), phones=int(f[5]))
            elif f[1] == "TRACK" and len(f) == 3:
                ev["id"] = f[2]
            elif f[1] == "BTN" and len(f) == 3:
                ev.update(event="button", press=f[2].lower())
            elif f[1] == "STOP" and len(f) == 3:
                ev["why"] = f[2].lower()          # marked | lost | button | cmd | user
            elif f[1] == "BOOT" and len(f) == 3:
                ev["fw"] = f[2]
            return T_EVENTS, ev, 1
        if kind == "A" and len(f) >= 3:
            return T_ACK, {"cmd": f[1], "ok": f[2] == "OK", "info": ",".join(f[3:]), "ts": now}, 1
    except ValueError:
        return None
    return None


# ------------------------------------------------------------------ JSON command -> device line
def command_line(c):
    """Translate one JSON command from Node-RED into the ESP32's text command. Raises ValueError if invalid."""
    cmd = str(c.get("cmd", "")).lower()
    if cmd == "track":
        i = str(c.get("id", "")).strip().upper()
        if i != "BEST" and (not i.isalpha() or len(i) > 3):
            raise ValueError("track needs an id like 'C' or 'best'")
        return "TRACK " + i
    if cmd in ("stop", "mark", "beep", "ping"):
        return cmd.upper()
    if cmd == "mute":
        return "MUTE " + ("ON" if c.get("on") else "OFF")
    if cmd == "radio":
        mode = str(c.get("mode", "")).upper()
        if mode not in ("SHARED", "WIFI", "BLE"):
            raise ValueError("radio mode must be shared, wifi or ble")
        return "RADIO " + mode
    if cmd == "threshold":
        dbm = int(c.get("dbm"))
        if not -100 <= dbm <= -30:
            raise ValueError("threshold must be -100..-30 dBm")
        return "THRESH %d" % dbm
    if cmd == "alert":
        i = str(c.get("id", "")).strip().upper()
        if not i.isalpha() or len(i) > 3:
            raise ValueError("alert needs a device id")
        return "ALERT " + i
    if cmd == "lcd":
        text = "".join(ch for ch in str(c.get("text", "")) if 32 <= ord(ch) < 127)[:16]
        return "LCD " + text
    if cmd == "debris":
        db = float(c.get("db"))
        if not 0 <= db <= 80:
            raise ValueError("debris loss must be 0..80 dB")
        return "DEBRIS %.1f" % db
    raise ValueError("unknown command %r" % cmd)


# ------------------------------------------------------------------ exam base lines <-> JSON
def parse_exam_line(text):
    f = text.split(",")
    now = int(time.time() * 1000)
    try:
        if f[0] == "N" and len(f) == 6:
            return T_EXAM_NODE, {"id": int(f[1]), "x": int(f[2]) / 10, "y": int(f[3]) / 10, "up": int(f[4]),
                                 "bat": int(f[5]), "ts": now}, 0
        if f[0] == "X" and len(f) == 4:
            return T_EXAM_SEEN, {"key": f[1], "rssi": [None if v == "-" else int(v) for v in f[2].split("/")],
                                 "frames": int(f[3]), "ts": now}, 0
        if f[0] == "A" and len(f) >= 3:
            return T_EXAM_ACK, {"cmd": f[1], "ok": f[2] == "OK", "info": ",".join(f[3:]), "ts": now}, 1
    except ValueError:
        return None
    return None


def exam_command_line(c):
    cmd = str(c.get("cmd", "")).lower()
    if cmd in ("fail", "revive"):
        return "%s %d" % (cmd.upper(), int(c["id"]))
    if cmd == "move":
        x, y = float(c["x"]), float(c["y"])
        if not (0 <= x <= 30 and 0 <= y <= 30):
            raise ValueError("position outside the room")
        return "MOVE %d %d %d" % (int(c["id"]), round(x * 10), round(y * 10))
    if cmd == "phone":
        kind = str(c.get("kind", "standby")).upper()
        if kind not in ("STANDBY", "ACTIVE"):
            raise ValueError("kind must be standby or active")
        return "PHONE %s %s" % (str(c.get("table", "?"))[:3].upper(), kind)
    if cmd == "remove":
        return "REMOVE " + str(c["key"])[:8]
    if cmd == "auto":
        return "AUTO " + ("ON" if c.get("on") else "OFF")
    if cmd == "reset":
        return "RESET"
    raise ValueError("unknown exam command %r" % cmd)

# ------------------------------------------------------------------ links to the device
class ManualLink:
    """Consignes method: telemetry typed on the keyboard, commands printed on the terminal."""

    def readline(self):
        return (input("telemetry line> ") + "\n").encode()

    def write(self, data):
        print("   [to ESP32]", data.decode().strip())

    def close(self):
        pass


class FakeSeeker:
    """Software ESP32 speaking the same serial protocol, so the dashboard can be built without hardware.
    Phone C is the 'victim': its signal gets stronger while it is tracked (the rescuer walks towards it).
    scenario() changes the simulated world for the dashboard's demo tours (GUID/sim)."""
    BASE = [("A", -78, "W", 0), ("B", -84, "B", 0), ("C", -71, "WB", 0), ("D", -90, "B", 1), ("E", -88, "W", 0)]

    def __init__(self, on_state=None):
        self.on_state = on_state or (lambda st: None)    # publishes GUID/gateway online / device-lost
        self.lock = threading.RLock()                    # scenarios arrive on the MQTT thread
        self.out = queue.Queue()
        self.unplugged, self.ack_loss = False, False
        self._boot()

    def _boot(self):
        self.t0 = time.time()
        self.phones = {k: {"rssi": r, "base": r, "src": s, "hits": 0, "addrs": 1, "fm": fm}
                       for k, r, s, fm in self.BASE}
        self.state, self.target, self.muted, self.radio, self.thresh = "SCAN", "-", False, "SHARED", -85
        self.debris = 0.0       # dB set by the dashboard; the sim also buries victim C under it (the "true" field)
        self.spot, self.hist = 0, []
        self.wifi = self.ble = self.fm = 0
        self.next = {"S": 0.0, "D": 0.0, "T": 0.0}
        self.out.put(b"# RubbleSeek course firmware (simulated)\n")
        self.out.put(b"E,BOOT,sim\n")

    def _add(self, k, rssi, src):
        self.phones[k] = {"rssi": rssi, "base": rssi, "src": src, "hits": 0, "addrs": 1, "fm": 0}

    def scenario(self, name):
        """Demo scenario from the dashboard. Returns (ok, info)."""
        with self.lock:
            if name == "normal":
                for k in [k for k in self.phones if k not in "ABCDE"]:
                    del self.phones[k]
                for k, r, _, _ in self.BASE:
                    self.phones[k]["base"] = r
                self.ack_loss = False
                return True, "5 phones, victim C far"
            if name == "phone-appears":
                if "F" not in self.phones:
                    self._add("F", -86, "B")             # a phone deeper in the pile starts advertising
                return True, "phone F heard at -86 dBm"
            if name == "victim-near":
                self.phones["C"]["base"] = -48           # the rescuer stands on the pile above victim C
                return True, "victim C under the seeker"
            if name == "victim-far":
                self.phones["C"]["base"] = -71
                return True, "victim C 8-15 m away"
            if name == "team-phone":
                if "G" not in self.phones:
                    self._add("G", -50, "WB")            # a rescuer's own phone, 1-2 m from the seeker
                return True, "team phone G at -50 dBm"
            if name == "team-leaves":
                self.phones.pop("G", None)
                return True, "team phone G gone"
            if name == "unplug":
                if not self.unplugged:
                    self.unplugged = True                # no more lines, like a pulled USB cable
                    self.on_state("device-lost")
                return True, "USB cable pulled"
            if name == "replug":
                if self.unplugged:
                    self.unplugged = False
                    self.on_state("online")
                    self._boot()                         # plugging back in resets the ESP32: letters from A, debris 0
                return True, "seeker rebooted"
            if name in ("ack-loss", "ack-ok"):
                self.ack_loss = name == "ack-loss"       # commands are lost on the link: no effect, no ack
                return True, "commands dropped" if self.ack_loss else "commands acknowledged"
        return False, "unknown scenario"

    def _tick(self):
        now = time.time()
        for k, p in self.phones.items():
            # mean-reverting walk around each phone's base level; the tracked phone gets closer (the rescuer walks to it)
            goal = -42 if (self.state == "TRACK" and k == self.target) else p["base"]
            if k == "C":
                goal -= self.debris                # the buried victim: the debris eats part of its signal
            p["rssi"] = max(-125, min(-40, p["rssi"] + 0.04 * (goal - p["rssi"]) + random.gauss(0, 0.35)))
            p["hits"] += random.randint(1, 6)
            if random.random() < 0.002:
                p["addrs"] += 1                    # MAC rotation merged by the fingerprint
        self.wifi += random.randint(0, 4)
        self.ble += random.randint(5, 20)
        self.fm += random.random() < 0.1
        lines = []
        heard = {k: p for k, p in self.phones.items() if p["rssi"] >= -97}   # below the ESP32 sensitivity: not heard
        if now >= self.next["S"]:
            self.next["S"] = now + 1
            best = max(self.phones, key=lambda k: self.phones[k]["rssi"])
            near = sum(1 for p in heard.values() if p["rssi"] >= self.thresh)
            lines.append("S,%d,%s,%s,%d,%d,%d,%s,%d,%d,%d,%d,%d,%s,%d" % (
                now - self.t0, self.state, self.target, near, len(heard), len(heard) + 4, best,
                self.phones[best]["rssi"], self.wifi, self.ble, self.fm, self.muted, self.radio, self.thresh))
        if now >= self.next["D"]:
            self.next["D"] = now + 3
            order = sorted(heard, key=lambda k: -self.phones[k]["rssi"])
            lines.append("D,%d," % len(order) + ",".join(
                "%s/%s/%d/%d/%d/%d/%d" % (k, self.phones[k]["src"], self.phones[k]["rssi"], random.randint(0, 3),
                                         self.phones[k]["hits"], self.phones[k]["addrs"], self.phones[k]["fm"])
                for k in order))
        if self.state == "TRACK" and now >= self.next["T"] and self.target in self.phones:
            self.next["T"] = now + 0.5
            r = self.phones[self.target]["rssi"]
            if r < -97:
                lines.append("T,%s,-127,0,0,0.0,0.0,1" % self.target)
                for ln in lines:
                    self.out.put((ln + "\n").encode())
                return
            self.hist.append((now, r))
            self.hist = [(t, v) for t, v in self.hist if now - t <= 10]
            a = [v for t, v in self.hist if now - t <= 5]
            b = [v for t, v in self.hist if now - t > 5]
            tr = 0 if len(a) < 4 or len(b) < 4 else (1 if sum(a) / len(a) - sum(b) / len(b) > 2 else
                                                     (-1 if sum(a) / len(a) - sum(b) / len(b) < -2 else 0))
            level = max(0, min(100, int((r + 95) * 100 / 55)))
            dmax = min(99, 10 ** ((-50 - self.debris - r) / 20))     # same as distanceRange() in the firmware
            dmin = max(0.1, 10 ** ((-50 - self.debris - r) / 35))
            dmax = max(dmax, dmin)
            lines.append("T,%s,%d,%d,%d,%.1f,%.1f,0" % (self.target, r, tr, level, dmin, dmax))
        for ln in lines:
            self.out.put((ln + "\n").encode())

    def readline(self):
        deadline = time.time() + 1
        while time.time() < deadline:
            try:
                line = self.out.get(timeout=0.1)
                if not self.unplugged:
                    return line
            except queue.Empty:
                with self.lock:
                    if not self.unplugged:
                        self._tick()
        return b""

    def close(self):
        pass

    def write(self, data):
        with self.lock:
            if self.unplugged:
                raise OSError("ESP32 not connected")
            if self.ack_loss:
                return                                 # lost on the link: not executed, never acknowledged
            self._command(data)

    def _command(self, data):
        parts = data.decode().strip().split(" ", 1)
        cmd, arg = parts[0], (parts[1] if len(parts) > 1 else "")

        def ack(ok, info=""):
            self.out.put(("A,%s,%s,%s\n" % (cmd, "OK" if ok else "ERR", info)).encode())

        if cmd == "TRACK":
            tgt = max(self.phones, key=lambda k: self.phones[k]["rssi"]) if arg == "BEST" else arg
            if tgt not in self.phones:
                return ack(False, "unknown id")
            self.state, self.target, self.hist = "TRACK", tgt, []
            self.out.put(("E,TRACK,%s\n" % tgt).encode())
            return ack(True, tgt)
        if cmd == "STOP":
            self.state, self.target = "SCAN", "-"
            self.out.put(b"E,STOP\n")
            return ack(True)
        if cmd == "MARK":
            self.spot += 1
            tgt = self.target if self.target in self.phones else max(self.phones, key=lambda k: self.phones[k]["rssi"])
            near = sum(1 for p in self.phones.values() if p["rssi"] >= self.thresh)
            self.out.put(("E,MARK,%d,%s,%d,%d\n" % (self.spot, self.target, self.phones[tgt]["rssi"], near)).encode())
            return ack(True)
        if cmd == "MUTE":
            self.muted = arg == "ON"
            return ack(True, arg)
        if cmd == "RADIO":
            self.radio = arg
            return ack(True, arg)
        if cmd == "THRESH":
            self.thresh = int(arg)
            return ack(True, arg)
        if cmd == "DEBRIS":
            self.debris = float(arg)
            return ack(True, arg)
        if cmd in ("ALERT", "LCD", "BEEP"):
            print("   [sim ESP32] buzzer/LCD:", cmd, arg)
            return ack(True, arg)
        if cmd == "PING":
            return ack(True, "PONG")
        return ack(False, "unknown command")


class FakeExamRoom:
    """Software exam base: room B12 (10 x 8 m, tables A1-D5), seekers S1-S4 in the corners, path loss
    RSSI = P0 - 27 log10(d) + shadowing (as in explainer/exam/physics.js). Every second it prints one heartbeat per
    live seeker and one line per device heard. Demo commands: FAIL/REVIVE a seeker, MOVE it, PHONE (hide one at a table)."""
    W, H = 10.0, 8.0

    def __init__(self):
        self.out = queue.Queue()
        self.t0 = time.time()
        self.seekers = {1: [0.3, 0.3], 2: [9.7, 0.3], 3: [0.3, 7.7], 4: [9.7, 7.7]}
        self.goal = {k: list(v) for k, v in self.seekers.items()}
        self.bat = {1: 96, 2: 91, 3: 88, 4: 83}
        self.down = set()
        self.tables = {"ABCD"[r] + str(c + 1): (1.4 + c * 1.8, 2.2 + r * 5 / 3) for r in range(4) for c in range(5)}
        # baseline devices of the room: they are learnt during the baseline and never alert
        self.devices = {"ap": {"x": 9.6, "y": 4.0, "p0": -38, "p": 1.0, "fr": 0},
                        "proj": {"x": 5.0, "y": 1.6, "p0": -55, "p": 0.9, "fr": 0},
                        "proctor": {"x": 5.0, "y": 0.9, "p0": -50, "p": 0.6, "fr": 2}}
        self.shadow = {}
        self.auto, self.nextAuto, self.n = True, time.time() + 50, 0
        self.next = 0.0

    def _sh(self, key, sid):
        if (key, sid) not in self.shadow:
            self.shadow[key, sid] = random.gauss(0, 3)
        return self.shadow[key, sid]

    def _phone(self, table, kind):
        self.n += 1
        x, y = self.tables[table]
        self.devices["p%d" % self.n] = {"x": x + random.uniform(-0.4, 0.4), "y": y + random.uniform(-0.2, 0.2),
                                        "p0": random.uniform(-58, -50), "p": 1.0 if kind == "ACTIVE" else 0.35,
                                        "fr": 3 if kind == "ACTIVE" else 1, "table": table}
        return "p%d" % self.n

    def _tick(self):
        now = time.time()
        for sid, pos in self.seekers.items():           # a seeker being moved walks at ~0.6 m per tick
            g = self.goal[sid]
            d = math.hypot(g[0] - pos[0], g[1] - pos[1])
            if d > 0.01:
                k = min(1, 0.6 / d)
                pos[0] += (g[0] - pos[0]) * k
                pos[1] += (g[1] - pos[1]) * k
        if self.auto and now >= self.nextAuto and sum(1 for k in self.devices if k.startswith("p")) < 3:
            self.nextAuto = now + random.uniform(45, 80)
            free = [t for t in self.tables if t not in [d.get("table") for d in self.devices.values()]]
            self._phone(random.choice(free), random.choice(["ACTIVE", "STANDBY"]))
        p = self.devices["proctor"]                      # the proctor walks slowly along the front
        p["x"] = 5 + 3.5 * math.sin((now - self.t0) / 25)
        if now < self.next:
            return
        self.next = now + 1
        up = int(now - self.t0)
        for sid, (x, y) in self.seekers.items():
            if sid not in self.down:
                self.out.put(("N,%d,%d,%d,%d,%d\n" % (sid, round(x * 10), round(y * 10), up, self.bat[sid])).encode())
        for key, d in self.devices.items():
            if random.random() > d["p"]:
                continue                                 # this device sent nothing this second
            vals = []
            for sid in (1, 2, 3, 4):
                if sid in self.down:
                    vals.append("-")
                    continue
                sx, sy = self.seekers[sid]
                dist = max(0.3, math.hypot(d["x"] - sx, d["y"] - sy, 1.05))
                r = d["p0"] - 27 * math.log10(dist) + self._sh(key, sid) + random.gauss(0, 2)
                vals.append("-" if r < -95 else str(round(r)))
            if any(v != "-" for v in vals):
                fr = max(0, round(random.gauss(d["fr"], d["fr"] * 0.2 + 0.5)))
                self.out.put(("X,%s,%s,%d\n" % (key, "/".join(vals), fr)).encode())

    def readline(self):
        deadline = time.time() + 1
        while time.time() < deadline:
            try:
                return self.out.get(timeout=0.1)
            except queue.Empty:
                self._tick()
        return b""

    def write(self, data):
        f = data.decode().strip().split(" ")
        cmd = f[0]

        def ack(ok, info=""):
            self.out.put(("A,%s,%s,%s\n" % (cmd, "OK" if ok else "ERR", info)).encode())

        try:
            if cmd in ("FAIL", "REVIVE"):
                sid = int(f[1])
                if sid not in self.seekers:
                    return ack(False, "no seeker %d" % sid)
                (self.down.add if cmd == "FAIL" else self.down.discard)(sid)
                return ack(True, "S%d" % sid)
            if cmd == "MOVE":
                sid = int(f[1])
                self.goal[sid] = [min(self.W, max(0, int(f[2]) / 10)), min(self.H, max(0, int(f[3]) / 10))]
                return ack(True, "S%d" % sid)
            if cmd == "PHONE":
                t = f[1] if f[1] in self.tables else random.choice(list(self.tables))
                return ack(True, "%s at %s" % (self._phone(t, f[2]), t))
            if cmd == "REMOVE":
                return ack(self.devices.pop(f[1], None) is not None, f[1])
            if cmd == "AUTO":
                self.auto = f[1] == "ON"
                self.nextAuto = time.time() + 20
                return ack(True, f[1])
            if cmd == "RESET":
                self.__init__()
                return ack(True)
        except (IndexError, ValueError, KeyError):
            return ack(False, "bad arguments")
        return ack(False, "unknown command")

    def close(self):
        pass


class SerialLink:
    """Real ESP32 on USB. If the cable is pulled (or the board resets), keep retrying instead of crashing,
    and tell Node-RED through GUID/gateway: "online" / "device-lost"."""

    def __init__(self, port, on_state):
        import serial
        self.serial, self.port, self.on_state, self.s = serial, port, on_state, None
        self.buf = b""

    def _open(self):
        while self.s is None:
            try:
                s = self.serial.Serial()
                s.port, s.baudrate, s.timeout = self.port, BAUD, 1
                # DTR/RTS low before open: opening the port must not pulse EN/IO0 (no reset, no boot-ROM noise)
                s.dtr = False
                s.rts = False
                s.open()
                time.sleep(0.05)
                s.reset_input_buffer()                         # drop whatever was half-sent before we connected
                self.s = s
                self.buf = b""
                print("Serial port open:", self.port)
                self.on_state("online")
            except (self.serial.SerialException, OSError) as e:
                print("Waiting for the ESP32 on %s (%s)" % (self.port, e.__class__.__name__))
                time.sleep(2)

    def _lost(self, e):
        print("ESP32 connection lost:", e)
        self.on_state("device-lost")
        try:
            self.s.close()
        except Exception:
            pass
        self.s = None

    def readline(self):
        self._open()
        try:
            # buffered: return one whole line; a line is only cut when it grows past MAX_LINE (noise), never by a timeout
            while True:
                i = self.buf.find(b"\n")
                if i >= 0:
                    line, self.buf = self.buf[:i + 1], self.buf[i + 1:]
                    return line
                if len(self.buf) >= MAX_LINE:
                    line, self.buf = self.buf, b""
                    return line
                chunk = self.s.read(max(1, min(self.s.in_waiting, 4096)))
                if not chunk:
                    return b""                                  # 1 s of silence: let the caller loop
                self.buf += chunk
        except (self.serial.SerialException, OSError) as e:
            self._lost(e)
            return b""

    def write(self, data):
        if self.s is None:
            raise OSError("ESP32 not connected")
        try:
            self.s.write(data)
        except (self.serial.SerialException, OSError) as e:
            self._lost(e)
            raise OSError("ESP32 not connected") from e

    def close(self):
        if self.s is not None:
            self.s.close()


# ------------------------------------------------------------------ gateway
def main():
    ap = argparse.ArgumentParser(description="RubbleSeek serial <-> MQTT gateway")
    ap.add_argument("port", nargs="?", default="/dev/cu.usbserial-0001", help="ESP32 serial port")
    ap.add_argument("--sim", action="store_true", help="use the built-in fake ESP32")
    ap.add_argument("--manual", action="store_true", help="type telemetry lines yourself (TP5 method)")
    ap.add_argument("--broker", default="broker.hivemq.com")
    ap.add_argument("--mqtt-port", type=int, default=1883)
    ap.add_argument("--quiet", action="store_true", help="do not print every status/devices line")
    ap.add_argument("--exam-port", help="serial port of the exam base ESP32 (with --sim: simulated exam room)")
    ap.add_argument("--no-exam", action="store_true", help="with --sim: do not simulate the exam room")
    args = ap.parse_args()

    gw_state = lambda st: client.publish(T_GATEWAY, st, qos=1, retain=True)   # noqa: E731 (client is set below)
    if args.sim:
        link = FakeSeeker(gw_state)
    elif args.manual:
        link = ManualLink()
    else:
        link = SerialLink(args.port, gw_state)
    if args.exam_port:
        def on_exam_state(st):
            print("Exam base:", st)
            if st == "online":                         # opening the port resets the ESP32: wait for boot, then ask
                threading.Timer(3.0, lambda: exam.write(b"bridge on\n")).start()   # the lead seeker for N/X lines
        exam = SerialLink(args.exam_port, on_exam_state)
    elif args.sim and not args.no_exam:
        exam = FakeExamRoom()
    else:
        exam = None
    wlock = threading.Lock()
    elock = threading.Lock()
    mode = "simulated" if args.sim else ("manual" if args.manual else "live")
    sim = {"mode": mode, "scenario": "normal" if args.sim else None, "since": int(time.time() * 1000),
           "ok": True, "info": "", "exam": "simulated" if isinstance(exam, FakeExamRoom) else (
               "live" if exam else "none")}

    def publish_sim():
        client.publish(T_SIM_STATE, json.dumps(sim), qos=1, retain=True)

    def run_scenario(c):
        """GUID/sim: demo scenario for the simulated seeker or exam room (refused with a real ESP32)."""
        name = str(c.get("scenario", "")).lower()
        if not args.sim:
            ok, info = False, "scenarios need the simulator (gateway.py --sim)"
        elif name not in SIM_SCENARIOS:
            ok, info = False, "unknown scenario %r" % name
        elif name.startswith("exam-"):
            if not isinstance(exam, FakeExamRoom):
                ok, info = False, "exam room not simulated"
            else:
                table = "".join(ch for ch in str(c.get("table", "B3")).upper() if ch.isalnum())[:3] or "B3"
                sid = int(c.get("id", 2))
                line = {"exam-phone-in-use": "PHONE %s ACTIVE" % table, "exam-phone-standby": "PHONE %s STANDBY" % table,
                        "exam-seeker-down": "FAIL %d" % sid, "exam-seeker-back": "REVIVE %d" % sid,
                        "exam-reset": "RESET"}[name]
                with elock:
                    exam.write((line + "\n").encode())
                ok, info = True, line
        else:
            ok, info = link.scenario(name)
        if ok:
            sim.update(scenario=name, since=int(time.time() * 1000))
        sim.update(ok=ok, info=info, last=name, t=int(time.time() * 1000))
        print("Scenario %s: %s (%s)" % (name, "OK" if ok else "refused", info))
        publish_sim()

    def on_connect(client, userdata, flags, reason_code, properties):
        print("Connected to %s - %s" % (args.broker, reason_code))
        client.subscribe(T_COMMANDS, qos=1)                    # (re)subscribe on every connect
        if exam:
            client.subscribe(T_EXAM_CMD, qos=1)
        client.subscribe(T_SIM, qos=1)
        client.publish(T_GATEWAY, "device-lost" if getattr(link, "unplugged", False) else "online", qos=1, retain=True)
        publish_sim()

    def on_message(client, userdata, msg):
        """Cloud -> Device: JSON command -> one text line on the serial port."""
        if msg.topic == T_SIM:
            try:
                run_scenario(json.loads(msg.payload.decode()))
            except (ValueError, TypeError, AttributeError) as e:
                sim.update(ok=False, info=str(e), t=int(time.time() * 1000))
                publish_sim()
            return
        if msg.topic == T_EXAM_CMD:
            try:
                line = exam_command_line(json.loads(msg.payload.decode()))
                with elock:
                    exam.write((line + "\n").encode())
                print("Cloud: %s -> exam base: %s" % (msg.payload.decode(), line))
            except (ValueError, TypeError, KeyError, AttributeError, OSError) as e:
                client.publish(T_EXAM_ACK, json.dumps({"cmd": "?", "ok": False, "info": str(e)}), qos=1)
            return
        try:
            line = command_line(json.loads(msg.payload.decode()))
        except (ValueError, TypeError, AttributeError) as e:
            print("Invalid command:", msg.payload, "-", e)
            client.publish(T_ACK, json.dumps({"cmd": "?", "ok": False, "info": str(e)}), qos=1)
            return
        try:
            with wlock:
                link.write((line + "\n").encode())
        except OSError as e:
            print("Not sent:", line, "-", e)
            client.publish(T_ACK, json.dumps({"cmd": line.split(" ")[0], "ok": False, "info": "ESP32 not connected"}), qos=1)
            return
        print("Cloud: %s -> device: %s" % (msg.payload.decode(), line))

    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id="rubbleseek-gw-" + GUID[:8])
    client.on_connect = on_connect
    client.on_message = on_message
    client.will_set(T_GATEWAY, "offline", qos=1, retain=True)  # broker announces it if we die
    client.connect(args.broker, args.mqtt_port, keepalive=30)
    client.loop_start()
    print("Gateway started:", "simulated ESP32" if args.sim else ("manual input" if args.manual else args.port))
    print("Topics:", GUID + "/{telemetry/status, telemetry/devices, telemetry/track, events, ack, commands, gateway}")

    def exam_loop():
        """Second link: the exam base (heartbeats of S1-S4 and devices heard) -> GUID/exam/*."""
        while True:
            raw = exam.readline()
            text = raw.decode(errors="ignore").strip() if raw else ""
            parsed = parse_exam_line(text) if text and not text.startswith("#") else None
            if parsed:
                topic, data, qos = parsed
                client.publish(topic, json.dumps(data), qos=qos)
                if topic == T_EXAM_ACK:
                    print("Exam base:", text)

    if exam:
        threading.Thread(target=exam_loop, daemon=True).start()
        print("Exam room:", "simulated (S1-S4, room B12)" if isinstance(exam, FakeExamRoom) else args.exam_port)

    noise = [0, 0.0]
    try:
        while True:
            raw = link.readline()                              # blocks until \n (or timeout)
            if not raw:
                continue
            # serial noise (board booting, brownout, loose cable): count it, report it briefly, never publish it
            ok = sum(32 <= c < 127 or c in (9, 10, 13) for c in raw)
            if ok < 0.9 * len(raw) or (len(raw) >= MAX_LINE and not raw.endswith(b"\n")):
                noise[0] += len(raw)
                if time.time() - noise[1] > 5:
                    print("Serial noise skipped: %d bytes (board resetting, brownout or loose wire?)" % noise[0])
                    noise[0], noise[1] = 0, time.time()
                continue
            text = raw.decode(errors="ignore").strip()
            if not text or text.startswith("#"):
                if text:
                    print("ESP32 log:", text[1:].strip())
                continue
            parsed = parse_line(text)
            if not parsed:
                print("Ignored (bad line):", repr(text[:100]))
                continue
            topic, data, qos = parsed
            client.publish(topic, json.dumps(data), qos=qos)
            if not (args.quiet and topic in (T_STATUS, T_DEVICES, T_TRACK)):
                print("Device: %s -> %s" % (text, topic.split("/", 1)[1]))
    except (KeyboardInterrupt, EOFError):
        print("\nStopped")
    finally:
        client.publish(T_GATEWAY, "offline", qos=1, retain=True).wait_for_publish(2)
        client.loop_stop()
        client.disconnect()
        link.close()


if __name__ == "__main__":
    main()
