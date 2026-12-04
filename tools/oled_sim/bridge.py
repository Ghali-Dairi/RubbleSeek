"""Serial <-> browser bridge for the S5 OLED simulator.
   ~/.platformio/penv/bin/python tools/oled_sim/bridge.py [--port /dev/cu.usbserial-0001] [--http 8767]
Serves this folder, streams every serial line to the page (GET /events, server-sent events) and forwards
commands from the page to the ESP32 (POST /cmd). The page finds the bridge by itself (GET /bridge)."""
import argparse, glob, json, os, queue, threading, time
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import serial

HERE = os.path.dirname(os.path.abspath(__file__))
clients, clients_lock = [], threading.Lock()
ser = None
info = {"port": None, "open": False}

def find_port():
    ports = sorted(glob.glob("/dev/cu.usbserial*") + glob.glob("/dev/cu.wchusbserial*") + glob.glob("/dev/cu.SLAB_USBtoUART*") + glob.glob("/dev/ttyUSB*"))
    return ports[0] if ports else None

def broadcast(line):
    with clients_lock:
        for q in clients:
            try: q.put_nowait(line)
            except queue.Full: pass

def serial_loop(wanted):
    global ser
    buf = b""
    while True:
        if ser is None:
            port = wanted or find_port()
            if not port: time.sleep(1); continue
            try:
                s = serial.Serial(); s.port = port; s.baudrate = 115200; s.timeout = 0.1
                s.dtr = False; s.rts = False          # do not hold the ESP32 in reset
                s.open(); ser = s; info.update(port=port, open=True)
                broadcast(f"#bridge connected {port}")
                time.sleep(0.3); ser.write(b"oled on\n")
            except Exception as e:
                info.update(open=False); broadcast(f"#bridge cannot open {port}: {e}"); time.sleep(2); continue
        try:
            buf += ser.read(4096)
        except Exception as e:
            broadcast(f"#bridge serial lost: {e}"); info.update(open=False)
            try: ser.close()
            except Exception: pass
            ser = None; time.sleep(1); continue
        while b"\n" in buf:
            line, buf = buf.split(b"\n", 1)
            broadcast(line.decode(errors="replace").rstrip("\r"))

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=HERE, **k)
    def log_message(self, format, *args): pass
    def do_GET(self):
        if self.path == "/bridge":
            body = json.dumps(info).encode()
            self.send_response(200); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body); return
        if self.path == "/events":
            self.send_response(200); self.send_header("Content-Type", "text/event-stream"); self.send_header("Cache-Control", "no-cache"); self.end_headers()
            q = queue.Queue(maxsize=2000)
            with clients_lock: clients.append(q)
            try:
                self.wfile.write(f"data: #bridge {'connected ' + info['port'] if info['open'] else 'waiting for the ESP32'}\n\n".encode()); self.wfile.flush()
                while True:
                    try: line = q.get(timeout=15)
                    except queue.Empty: line = None
                    self.wfile.write((": ping\n\n" if line is None else f"data: {line}\n\n").encode()); self.wfile.flush()
            except Exception: pass
            finally:
                with clients_lock: clients.remove(q)
            return
        super().do_GET()
    def do_POST(self):
        if self.path == "/reset" and ser is not None:   # pulse EN through RTS: clean reboot, like the board's EN button
            ser.rts = True; time.sleep(0.1); ser.rts = False
            self.send_response(200); self.send_header("Content-Length", "0"); self.end_headers(); return
        if self.path != "/cmd": self.send_error(404); return
        n = int(self.headers.get("Content-Length", 0)); line = self.rfile.read(n).decode(errors="replace").strip()[:95]
        ok = False
        if ser is not None and line:
            try: ser.write((line + "\n").encode()); ok = True
            except Exception: ok = False
        self.send_response(200 if ok else 503); self.send_header("Content-Length", "0"); self.end_headers()

if __name__ == "__main__":
    ap = argparse.ArgumentParser(); ap.add_argument("--port"); ap.add_argument("--http", type=int, default=8767); a = ap.parse_args()
    threading.Thread(target=serial_loop, args=(a.port,), daemon=True).start()
    print(f"OLED simulator + bridge: http://localhost:{a.http}  (serial: {a.port or 'auto'})")
    ThreadingHTTPServer(("127.0.0.1", a.http), Handler).serve_forever()
