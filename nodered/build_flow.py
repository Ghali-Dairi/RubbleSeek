"""Generates nodered/flows.json (Node-RED 4 + @flowfuse/node-red-dashboard 1.x).
Data source: the command post's /api/state (Wi-Fi SoftAP 192.168.4.1) or the built-in simulator."""
import json, itertools
ids = (f"rs{n:04d}" for n in itertools.count(1))
N = {}
def node(key, **kw):
    kw.setdefault("id", next(ids)); N[key] = kw; return kw["id"]

TAB = node("tab", type="tab", label="RubbleSeek command post", disabled=False, info="Polls the command post (or the simulator) every 2 s and drives Dashboard 2.0 at /dashboard.")
BASE = node("base", type="ui-base", name="RubbleSeek", path="/dashboard", appIcon="", includeClientData=True,
            acceptsClientConfig=["ui-notification", "ui-control"], showPathInSidebar=False, showPageTitle=True, navigationStyle="default", titleBarStyle="default")
THEME = node("theme", type="ui-theme", name="Rescue (dark)",
             colors={"surface": "#121719", "primary": "#ffb020", "bgPage": "#0a0d0e", "groupBg": "#121719", "groupOutline": "#1d2529"},
             sizes={"density": "default", "pagePadding": "12px", "groupGap": "12px", "groupBorderRadius": "12px", "widgetGap": "12px"})
PAGE = node("page", type="ui-page", name="Command post", ui=BASE, path="/command-post", icon="radar", layout="grid", theme=THEME,
            breakpoints=[{"name": "Default", "px": "0", "cols": "3"}, {"name": "Tablet", "px": "576", "cols": "6"}, {"name": "Small Desktop", "px": "768", "cols": "9"}, {"name": "Desktop", "px": "1024", "cols": "12"}],
            order=1, className="", visible="true", disabled="false")
def group(key, name, width, order):
    return node(key, type="ui-group", name=name, page=PAGE, width=str(width), height="1", order=order, showTitle=True, className="", visible="true", disabled="false", groupType="default")
G_KPI = group("g_kpi", "Overview", 12, 1)
G_MAP = group("g_map", "Site sketch (relative GPS)", 6, 2)
G_SPOTS = group("g_spots", "Spots", 6, 3)
G_LINK = group("g_link", "LoRa link (RQ5)", 12, 4)
G_SRC = group("g_src", "Data source", 12, 5)

def w(key, **kw):
    kw.setdefault("z", TAB); return node(key, **kw)

# ----- source selection -----
w("tick", type="inject", name="every 2 s", props=[{"p": "payload"}], repeat="2", crontab="", once=True, onceDelay="1", topic="", payload="", payloadType="date", x=120, y=100, wires=[[ "SRC" ]])
w("srcfn", type="function", name="live or simulated?", func="""const live = flow.get('source') === 'live';
node.status({ fill: live ? 'green' : 'yellow', shape: 'dot', text: live ? 'live: ' + (env.get('CP_URL') || 'http://192.168.4.1/api/state') : 'simulation' });
return live ? [msg, null] : [null, msg];""", outputs=2, x=330, y=100, wires=[["HTTP"], ["SIM"]])
w("http", type="http request", name="GET command post /api/state", method="GET", ret="obj", paytoqs="ignore",
  url="${CP_URL}", tls="", persist=False, proxy="", insecureHTTPParser=False, authType="", senderr=False, headers=[], x=600, y=80, wires=[["MERGE"]])
w("catch", type="catch", name="command post unreachable", scope=["HTTP"], uncaught=False, x=600, y=40, wires=[["OFFLINE"]])
w("offline", type="function", name="offline status", func="""node.status({ fill: 'red', shape: 'ring', text: 'command post unreachable' });
return { payload: 'OFFLINE: join the Wi-Fi \\"RubbleSeek-CP\\" or switch to simulation', topic: 'offline' };""", outputs=1, x=860, y=40, wires=[["NOTE"]])
w("sim", type="function", name="simulated command post", func=r"""// Same JSON as firmware/command_post /api/state, so every widget is tested before the hardware exists.
const s = context.get('s') || { t0: Date.now(), rx: 0, lost: 0, spots: [], seq: 0, rssi: -88 };
const up = (Date.now() - s.t0) / 1000;
s.rssi = Math.max(-120, Math.min(-60, s.rssi + (Math.random() - 0.5) * 3));
if (Math.random() < 0.35) {                       // a packet arrives (find or status update)
  if (Math.random() < 0.08) s.lost++;             // simulated loss -> sequence gap
  s.rx++;
  if (s.spots.length < 9 && Math.random() < 0.35) {
    const id = s.spots.length + 1;
    s.spots.unshift({ seeker: 1, spot: id, status: 0, phones: 1 + Math.floor(Math.random() * 4), rssi: -50 - Math.floor(Math.random() * 30),
                      lat: 31.0628 + (Math.random() - 0.5) * 0.0004, lon: -8.3802 + (Math.random() - 0.5) * 0.0005, born: Date.now() });
  } else if (s.spots.length) {
    const sp = s.spots[Math.floor(Math.random() * s.spots.length)];
    sp.status = Math.min(2, sp.status + (Math.random() < 0.4 ? 1 : 0));
  }
}
context.set('s', s);
const now = Date.now();
msg.payload = {
  uptime: Math.round(up), rx: s.rx, dups: 0, lastRssi: Math.round(s.rssi), lastSnr: +(7 + (s.rssi + 90) / 6).toFixed(1),
  pdr: s.rx + s.lost ? +(s.rx / (s.rx + s.lost)).toFixed(3) : -1,
  spots: s.spots.map(p => ({ seeker: p.seeker, spot: p.spot, status: p.status, phones: p.phones, rssi: p.rssi, lat: +p.lat.toFixed(6), lon: +p.lon.toFixed(6), age: Math.round((now - p.born) / 1000) })),
  seekers: [{ id: 1, rx: s.rx, lost: s.lost, pdr: s.rx + s.lost ? +(s.rx / (s.rx + s.lost)).toFixed(3) : -1, rssi: Math.round(s.rssi), snr: +(7 + (s.rssi + 90) / 6).toFixed(1), age: 1 }]
};
return msg;""", outputs=1, x=600, y=140, wires=[["MERGE"]])

# ----- fan-out to widgets -----
w("fan", type="function", name="state -> widgets", outputs=9, func=r"""const d = msg.payload || {};
if (typeof d !== 'object' || !Array.isArray(d.spots)) return null;
const ST = ['DIG HERE', 'TEAM ON SITE', 'FOUND'];
const phones = d.spots.reduce((a, s) => a + (s.phones || 0), 0);
const seen = context.get('seen') || [];
const fresh = d.spots.filter(s => !seen.includes(s.seeker + ':' + s.spot));
context.set('seen', seen.concat(fresh.map(s => s.seeker + ':' + s.spot)).slice(-200));
const rows = d.spots.map(s => ({ Spot: s.spot, Seeker: 'S' + s.seeker, Phones: s.phones, 'Signal (dBm)': s.rssi, Status: ST[s.status] || '?',
  Position: s.lat ? s.lat.toFixed(5) + ', ' + s.lon.toFixed(5) : 'no GPS', 'Age': s.age < 60 ? s.age + ' s' : Math.round(s.age / 60) + ' min' }));
const csv = [new Date().toISOString(), d.rx, d.pdr, d.lastRssi, d.lastSnr, d.spots.length, phones].join(',');
return [
  { payload: d.spots.length, topic: 'spots' },
  { payload: phones, topic: 'phones' },
  { payload: d.rx, topic: 'rx' },
  { payload: d.pdr >= 0 ? Math.round(d.pdr * 100) : 0 },
  [{ topic: 'LoRa RSSI (dBm)', payload: d.lastRssi }, { topic: 'SNR (dB)', payload: d.lastSnr }],
  { payload: rows },
  { payload: d.spots },
  fresh.length && seen.length ? { payload: 'New find: spot ' + fresh.map(s => s.spot).join(', ') + ' (' + fresh.map(s => s.phones + ' phone(s)').join(', ') + ')' } : null,
  { payload: csv }
];""", x=860, y=120, wires=[["T_SPOTS"], ["T_PHONES"], ["T_RX"], ["GAUGE"], ["CHART"], ["TABLE"], ["MAP"], ["NOTE"], ["CSV"]])

def text(key, label, order, wire_key):
    w(key, type="ui-text", group=G_KPI, order=order, width="3", height="1", name=label, label=label, format="{{msg.payload}}", layout="col-center",
      style=True, font="Barlow Condensed, Arial Narrow, sans-serif", fontSize="34", color="#eef2f3", wrapText=False, className="", x=1150, y=40 + 40 * order)
text("t_spots", "Spots", 1, "T_SPOTS"); text("t_phones", "Phones reported", 2, "T_PHONES"); text("t_rx", "Packets received", 3, "T_RX")
w("gauge", type="ui-gauge", name="Delivery ratio", group=G_KPI, order=4, width="3", height="3", gtype="gauge-half", gstyle="rounded", title="Delivery ratio",
  units="%", icon="", prefix="", suffix="%", segments=[{"from": "0", "color": "#ff6a3d"}, {"from": "80", "color": "#ffb020"}, {"from": "95", "color": "#5fd6a0"}],
  min="0", max="100", sizeThickness=16, sizeGap=4, sizeKeyThickness=8, styleRounded=True, styleGlow=False, className="", x=1150, y=220, wires=[])
w("chart", type="ui-chart", group=G_LINK, name="LoRa link", label="Last LoRa packet: RSSI and SNR", order=1, chartType="line", category="topic", categoryType="msg",
  xAxisLabel="", xAxisProperty="", xAxisPropertyType="timestamp", xAxisType="time", xAxisFormat="", xAxisFormatType="auto", xmin="", xmax="",
  yAxisLabel="", yAxisProperty="payload", yAxisPropertyType="msg", ymin="", ymax="", bins=10, action="append", stackSeries=False, pointShape="circle", pointRadius=3,
  showLegend=True, removeOlder="10", removeOlderUnit="60", removeOlderPoints="", colors=["#ffb020", "#4aa3ff", "#ff6a3d", "#5fd6a0", "#9fabb1", "#eef2f3", "#c9c4fb", "#ffd27a", "#8fd0ff"],
  textColor=["#9fabb1"], textColorDefault=False, gridColor=["#1d2529"], gridColorDefault=False, width="12", height="5", className="", interpolation="linear", x=1150, y=280, wires=[[]])
w("table", type="ui-table", group=G_SPOTS, name="Spots", label="", order=1, width="6", height="0", maxrows=0, passthru=False, autocols=True, showSearch=False,
  selectionType="none", columns=[], mobileBreakpoint="sm", mobileBreakpointType="defaults", action="replace", className="", x=1150, y=340, wires=[[]])
w("map", type="ui-template", group=G_MAP, page="", ui="", name="Site sketch", order=1, width="6", height="8", head="", templateScope="local",
  storeOutMessages=True, passthru=True, resendOnRefresh=True, className="", x=1150, y=400, wires=[[]], format=r"""<template>
  <div class="rs-map">
    <svg viewBox="0 0 400 300" width="100%">
      <rect width="400" height="300" rx="10" fill="#0d1214"/>
      <line v-for="i in 7" :key="'v'+i" :x1="i*50" y1="0" :x2="i*50" y2="300" stroke="#1d2529"/>
      <line v-for="i in 5" :key="'h'+i" x1="0" :y1="i*50" x2="400" :y2="i*50" stroke="#1d2529"/>
      <text v-if="!pts.length" x="200" y="155" fill="#9fabb1" text-anchor="middle" font-size="14">waiting for GPS-tagged finds</text>
      <g v-for="p in pts" :key="p.spot">
        <circle :cx="p.x" :cy="p.y" r="20" :fill="col[p.status]" opacity=".18"/>
        <circle :cx="p.x" :cy="p.y" r="11" :fill="col[p.status]"/>
        <text :x="p.x" :y="p.y+4" text-anchor="middle" font-size="12" font-weight="800" fill="#000">{{ p.spot }}</text>
      </g>
    </svg>
    <div class="legend"><span><i style="background:#ff6a3d"></i>Dig here</span><span><i style="background:#ffb020"></i>Team on site</span><span><i style="background:#5fd6a0"></i>Found</span></div>
  </div>
</template>
<script>
export default {
  data () { return { col: ['#ff6a3d', '#ffb020', '#5fd6a0'] } },
  computed: {
    pts () {
      const s = (this.msg && Array.isArray(this.msg.payload)) ? this.msg.payload.filter(p => p.lat || p.lon) : []
      if (!s.length) return []
      const la = s.map(p => p.lat), lo = s.map(p => p.lon)
      const a = Math.min(...la), b = Math.max(...la), c = Math.min(...lo), d = Math.max(...lo)
      return s.map(p => ({ spot: p.spot, status: p.status,
        x: d === c ? 200 : 40 + (p.lon - c) / (d - c) * 320, y: b === a ? 150 : 260 - (p.lat - a) / (b - a) * 220 }))
    }
  }
}
</script>
<style scoped>
.rs-map .legend { display: flex; gap: 14px; margin-top: 8px; color: #9fabb1; font-size: 13px; }
.rs-map .legend i { display: inline-block; width: 10px; height: 10px; border-radius: 50%; margin-right: 6px; }
</style>""")
w("note", type="ui-notification", ui=BASE, position="top right", colorDefault=False, color="#ffb020", displayTime="5", showCountdown=True, outputs=0,
  allowDismiss=True, dismissText="Close", allowConfirm=False, confirmText="Confirm", raw=False, className="", name="New find / offline", x=1150, y=460, wires=[])
w("csv", type="file", name="RQ5 log (CSV)", filename="rubbleseek_cp_log.csv", filenameType="str", appendNewline=True, createDir=True, overwriteFile="false",
  encoding="utf8", x=1140, y=520, wires=[[]])
w("switch", type="ui-switch", name="Live command post", label="Live command post (off = simulation)", group=G_SRC, order=1, width="6", height="1",
  passthru=False, decouple="false", topic="source", topicType="str", style="", className="", layout="row-spread", clickableArea="switch",
  onvalue="live", onvalueType="str", onicon="", oncolor="#5fd6a0", offvalue="sim", offvalueType="str", officon="", offcolor="#9fabb1", x=120, y=200, wires=[["SETSRC"]])
w("setsrc", type="change", name="flow.source", rules=[{"t": "set", "p": "source", "pt": "flow", "to": "payload", "tot": "msg"}], action="", property="",
  from_="", to="", reg=False, x=330, y=200, wires=[[]])

# resolve wire placeholders
alias = {"SRC": "srcfn", "HTTP": "http", "SIM": "sim", "MERGE": "fan", "OFFLINE": "offline", "NOTE": "note", "T_SPOTS": "t_spots", "T_PHONES": "t_phones",
         "T_RX": "t_rx", "GAUGE": "gauge", "CHART": "chart", "TABLE": "table", "MAP": "map", "CSV": "csv", "SETSRC": "setsrc"}
for n in N.values():
    if "wires" in n: n["wires"] = [[N[alias[x]]["id"] if x in alias else x for x in out] for out in n["wires"]]
    if n.get("type") == "catch": n["scope"] = [N[alias[x]]["id"] for x in n["scope"]]
    if "from_" in n: n["from"] = n.pop("from_")
order = ["tab", "base", "theme", "page", "g_kpi", "g_map", "g_spots", "g_link", "g_src"]
flows = [N[k] for k in order] + [v for k, v in N.items() if k not in order]
json.dump(flows, open(__file__.replace("build_flow.py", "flows.json"), "w"), indent=2)
print(len(flows), "nodes")
