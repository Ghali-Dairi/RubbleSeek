#!/usr/bin/env bash
# Starts the whole course chain on this Mac with a LOCAL broker (no internet needed):
#   Mosquitto :1883  ->  gateway.py  ->  Node-RED :1895  ->  http://127.0.0.1:1895/dashboard
# Usage:  tools/run_course.sh                    simulated ESP32
#         tools/run_course.sh /dev/cu.usbserial-0001   real ESP32
# Ctrl+C stops everything.
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(pwd)
PY="${PY:-/opt/homebrew/Caskroom/miniconda/base/envs/IoT/bin/python}"   # any Python with gateway/requirements.txt
[ -x "$PY" ] || PY=python3
NR_PORT=1895
USERDIR="$ROOT/nodered/userdir"

# 1. Node-RED user dir with Dashboard 2.0 (installed once)
mkdir -p "$USERDIR"
if [ ! -d "$USERDIR/node_modules/@flowfuse/node-red-dashboard" ]; then
  echo "Installing Dashboard 2.0 (first run only)..."
  [ -f "$USERDIR/package.json" ] || echo '{"name":"rubbleseek-nodered","version":"1.0.0","private":true}' > "$USERDIR/package.json"
  (cd "$USERDIR" && npm install --no-audit --no-fund @flowfuse/node-red-dashboard@1 >/dev/null)
fi
RS_BROKER=localhost RS_BROKER_PORT=1883 python3 nodered/build_course_flow.py >/dev/null
cp nodered/course_flow.json "$USERDIR/flows.json"
python3 nodered/build_course_flow.py >/dev/null                    # keep the committed file on HiveMQ

PIDS=()
cleanup() { echo; echo "Stopping..."; kill "${PIDS[@]}" 2>/dev/null || true; }
trap cleanup EXIT INT TERM

# 2. Broker
if ! lsof -iTCP:1883 -sTCP:LISTEN >/dev/null 2>&1; then
  /opt/homebrew/sbin/mosquitto -p 1883 >"$USERDIR/mosquitto.log" 2>&1 & PIDS+=($!)
fi

# 3. Node-RED (CSV logs are written in nodered/userdir/). RS_EXPLAINER: page served at /rubbleseek/explainer (Explainer 3D)
export RS_EXPLAINER="$ROOT/explainer/teardown-out/dist/rubbleseek-live.html"
export RS_APP_DIR="$ROOT/app"                                     # served read-only at /rsapp/ (Field Trainer auto demo on the Explainer page)
if lsof -iTCP:$NR_PORT -sTCP:LISTEN >/dev/null 2>&1; then
  echo "Port $NR_PORT is busy: stop the other Node-RED first."; exit 1
fi
(cd "$USERDIR" && exec node-red --userDir "$USERDIR" --port $NR_PORT flows.json >"$USERDIR/node-red.log" 2>&1) & PIDS+=($!)
for _ in $(seq 1 40); do curl -s -o /dev/null "http://127.0.0.1:$NR_PORT/dashboard" && break; sleep 0.5; done
echo "Dashboard: http://127.0.0.1:$NR_PORT/dashboard      (editor: http://127.0.0.1:$NR_PORT)"
echo "Pages: overview, alerts, trends, devices, spots, exam, explainer, simulation (guided demo tours)"

# 4. Gateway (foreground)
if [ $# -ge 1 ]; then
  "$PY" -u gateway/gateway.py "$1" --broker localhost --quiet
else
  "$PY" -u gateway/gateway.py --sim --broker localhost --quiet
fi
