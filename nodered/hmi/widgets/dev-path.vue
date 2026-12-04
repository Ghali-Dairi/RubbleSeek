<template>
  <div class="hmi dev-path">
    <span v-if="stale" class="stale-flag">LINK LOST · {{ P.link.reason }} · only the moving lines carry data now</span>
    <div v-if="!P" class="muted">Waiting for Node-RED…</div>
    <template v-else>
      <div class="scroll-x">
        <svg viewBox="0 0 1180 300" class="dp" role="img" aria-label="Data path from the phones to this screen, with the health of each hop">
          <defs>
            <marker id="rs-arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#4b585e"></path></marker>
            <marker id="rs-arr-on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#ffb020"></path></marker>
          </defs>
          <g v-for="l in links" :key="l.id">
            <path :d="l.d" class="lk" :class="{ on: l.on }" :marker-end="l.on ? 'url(#rs-arr-on)' : 'url(#rs-arr)'"></path>
            <text v-if="l.label" :x="l.lx" :y="l.ly" :text-anchor="l.a || 'middle'" class="lk-t">{{ l.label }}</text>
            <text v-if="l.rate" :x="l.lx" :y="l.ly + 13" :text-anchor="l.a || 'middle'" class="lk-r">{{ l.rate }}</text>
          </g>
          <g v-for="n in nodes" :key="n.id" :transform="'translate(' + n.x + ',' + n.y + ')'" class="nd" :class="n.cls">
            <rect :width="n.w" height="74" rx="16"></rect>
            <circle cx="16" cy="18" r="5" class="dot"></circle>
            <text x="28" y="23" class="t">{{ n.title }}</text>
            <text x="14" y="45" class="s">{{ n.l1 }}</text>
            <text x="14" y="62" class="s f">{{ n.l2 }}</text>
          </g>
        </svg>
      </div>
      <div class="legend">
        <span><i class="ok"></i>ok</span><span><i class="sim"></i>simulated</span><span><i class="bad"></i>lost / offline</span><span><i class="nodata"></i>no data</span>
        <span><svg width="28" height="8" aria-hidden="true"><line x1="0" y1="4" x2="28" y2="4" stroke="#ffb020" stroke-width="2" stroke-dasharray="6 5"></line></svg>data flowing</span>
        <span class="spacer"></span>
        <span class="muted">Commands go back the same way: Node-RED → <span class="mono">GUID/commands</span> → gateway → serial line → ESP32 → ack.</span>
      </div>
      <div class="hops">
        <div v-for="h in hops" :key="h.k" class="card">
          <div class="row"><b>{{ h.title }}</b><span class="spacer"></span><span class="tag" :class="h.tag[0]">{{ h.tag[1] }}</span></div>
          <div class="muted hs">{{ h.sub }}</div>
          <div class="kv"><template v-for="f in h.facts" :key="f[0]"><span>{{ f[0] }}</span><span>{{ f[1] }}</span></template></div>
        </div>
      </div>
    </template>
  </div>
</template>

<script>
export default {
  computed: {
    P() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload && this.msg.payload.r !== undefined ? this.msg.payload : null;
    },
    stale() {
      return !!(this.P && this.P.stale);
    },
    I() {
      const m = {};
      ((this.P && this.P.insp) || []).forEach((e) => (m[e.topic] = e));
      return m;
    },
    s() {
      // ages (s) and rates (msg/s) per hop
      const P = this.P, r = P.r || {}, I = this.I;
      const rate = (ks) => ks.reduce((s, k) => s + (I[k] ? I[k].rate : 0), 0);
      const sec = (ms) => (ms === null || ms === undefined ? null : Math.round(ms / 1000));
      const inTopics = Object.values(I).filter((e) => e.dir === 'in');
      const freshest = inTopics.length ? Math.min(...inTopics.map((e) => e.ago)) : null;
      return {
        sim: P.link.mode === 'simulated',
        devAge: sec(r.ages && r.ages.devices), stAge: sec(r.ages && r.ages.status),
        serial: rate(['telemetry/status', 'telemetry/devices', 'telemetry/track', 'events', 'ack']),
        exam: rate(['exam/node', 'exam/seen', 'exam/ack']),
        out: rate(['commands', 'exam/commands', 'sim']),
        mqtt: inTopics.reduce((s, e) => s + e.rate, 0), freshest,
        gw: r.gateway || 'unknown', broker: P.link.broker || {},
        x: P.xs, live: P.link.live,
      };
    },
    nodes() {
      const P = this.P, r = P.r || {}, s = this.s;
      const ok = (good, bad) => (bad ? 'bad' : good ? (s.sim ? 'sim' : 'ok') : 'nodata');
      const xs = s.x;
      const gwBad = s.gw === 'offline';
      const age = (a) => (a === null ? 'no data' : a < 2 ? 'now' : a + ' s ago');
      return [
        { id: 'ph', x: 10, y: 40, w: 160, cls: ok(s.devAge !== null && s.devAge < 8 && s.live, false), title: 'Phones', l1: 'Wi-Fi probes · BLE adverts', l2: (r.devices || []).length + ' heard · ' + age(s.devAge) },
        { id: 'esp', x: 220, y: 40, w: 170, cls: ok(s.stAge !== null && s.stAge < 5, s.gw === 'device-lost'), title: 'ESP32 seeker', l1: 'RSSI · Kalman · buzzer · LCD', l2: s.gw === 'device-lost' ? 'unplugged' : r.st ? 'uptime ' + r.st.uptime + ' s · ' + (r.st.state || '') : 'no data' },
        { id: 'gw', x: 450, y: 110, w: 170, cls: gwBad ? 'bad' : s.gw === 'online' ? (s.sim ? 'sim' : 'ok') : s.gw === 'device-lost' ? 'ok' : 'nodata', title: 'Python gateway', l1: 'gateway.py · ' + (P.link.mode === 'unknown' ? '—' : P.link.mode), l2: 'state: ' + s.gw },
        { id: 'mq', x: 680, y: 110, w: 150, cls: s.broker.ok === false ? 'bad' : s.broker.ok ? 'ok' : 'nodata', title: 'MQTT broker', l1: 'GUID/… · QoS 0 / 1', l2: s.broker.text || 'unknown' },
        { id: 'nr', x: 880, y: 110, w: 140, cls: 'ok', title: 'Node-RED', l1: 'core · exam · hub', l2: (P.a ? P.a.counts.p1 + P.a.counts.p2 : 0) + ' alerts active' },
        { id: 'hmi', x: 1040, y: 210, w: 130, cls: 'ok', title: 'Dashboard', l1: 'this screen', l2: 'websocket · 1 s' },
        { id: 'xs', x: 10, y: 190, w: 160, cls: xs ? ok(xs.live && xs.k > 0, xs.live && xs.k === 0) : 'nodata', title: 'Exam seekers', l1: 'S1–S4 heartbeats', l2: xs ? xs.k + ' of 4 online' : 'no data' },
        { id: 'xb', x: 220, y: 190, w: 170, cls: xs ? ok(xs.live, false) : 'nodata', title: 'Exam base ESP32', l1: 'ESP-NOW → serial', l2: xs ? (xs.live ? 'lines ' + s.exam.toFixed(1) + '/s' : 'silent') : 'no data' },
      ];
    },
    links() {
      const s = this.s;
      const fresh = s.freshest !== null && s.freshest < 5;
      const xl = !!(s.x && s.x.live);
      return [
        { id: 'p-e', d: 'M170 77 H218', label: 'radio', lx: 194, ly: 66, on: s.live && s.devAge !== null && s.devAge < 8 },
        { id: 'e-g', d: 'M390 77 C430 77 420 140 448 140', label: 'USB serial', lx: 440, ly: 60, a: 'start', rate: s.live ? s.serial.toFixed(1) + ' lines/s' : '', on: s.live },
        { id: 'g-m', d: 'M620 147 H678', label: 'MQTT', lx: 649, ly: 120, rate: fresh ? s.mqtt.toFixed(1) + '/s' : '', on: fresh && s.gw === 'online' },
        { id: 'm-n', d: 'M830 147 H878', label: '', lx: 0, ly: 0, on: fresh && s.broker.ok !== false },
        { id: 'n-h', d: 'M1020 160 C1060 160 1105 170 1105 208', label: '1 Hz', lx: 1080, ly: 155, on: true },
        { id: 'xs-xb', d: 'M170 227 H218', label: 'ESP-NOW', lx: 194, ly: 216, on: xl },
        { id: 'xb-g', d: 'M390 227 C430 227 420 160 448 158', label: 'USB serial', lx: 440, ly: 212, a: 'start', rate: xl ? s.exam.toFixed(1) + ' lines/s' : '', on: xl },
        { id: 'n-g', d: 'M880 132 C780 40 560 40 540 108', label: 'commands · scenarios', lx: 700, ly: 38, rate: s.out ? s.out.toFixed(1) + '/s' : '', on: s.out > 0, back: true },
      ];
    },
    hops() {
      const P = this.P, r = P.r || {}, s = this.s, I = this.I, f = r.field || {};
      const sec = (a) => (a === null || a === undefined ? '—' : a < 1 ? 'now' : Math.round(a) + ' s ago');
      const st = r.st || {};
      return [
        { k: 'esp', title: 'ESP32 seeker', sub: P.link.mode === 'simulated' ? 'simulated by gateway.py --sim' : 'firmware ' + (r.fw || '—'), tag: P.link.live ? ['ok', 'LIVE'] : ['off', 'NO DATA'],
          facts: [['Status line', sec(s.stAge)], ['Devices line', sec(s.devAge)], ['Uptime', st.uptime !== undefined ? st.uptime + ' s' : '—'], ['Round trip', f.rtt === null || f.rtt === undefined ? '—' : f.rtt + ' ms']] },
        { k: 'gw', title: 'Python gateway', sub: 'serial ⇄ JSON, validates every command', tag: s.gw === 'online' ? ['ok', 'ONLINE'] : s.gw === 'device-lost' ? ['p2', 'DEVICE LOST'] : s.gw === 'offline' ? ['p1', 'OFFLINE'] : ['off', 'UNKNOWN'],
          facts: [['Mode', P.link.mode], ['Last will', 'offline (retained)'], ['Lines / s', s.serial.toFixed(1)], ['Scenario', r.sim && r.sim.scenario ? r.sim.scenario : '—']] },
        { k: 'mq', title: 'MQTT broker', sub: 'telemetry QoS 0 · events, acks, commands QoS 1', tag: s.broker.ok === false ? ['p1', 'DISCONNECTED'] : s.broker.ok ? ['ok', 'CONNECTED'] : ['off', 'UNKNOWN'],
          facts: [['Topics seen', Object.keys(I).length], ['In', s.mqtt.toFixed(1) + ' msg/s'], ['Out', s.out.toFixed(1) + ' msg/s'], ['Freshest', sec(s.freshest)]] },
        { k: 'nr', title: 'Node-RED + HMI', sub: 'victim rule, exam controller, alarm manager', tag: ['ok', 'RUNNING'],
          facts: [['Active alerts', P.a ? P.a.counts.p1 + P.a.counts.p2 : 0], ['Unacknowledged', P.a ? P.a.counts.unack : 0], ['Exam seekers', s.x ? s.x.k + ' / 4' : '—'], ['Data availability', P.a && P.a.summary.avail !== null ? P.a.summary.avail + ' %' : '—']] },
      ];
    },
  },
};
</script>

<style>
.dev-path svg.dp { width: 100%; min-width: 760px; height: auto; display: block; }
.dev-path .lk { fill: none; stroke: #2c383d; stroke-width: 2; }
.dev-path .lk.on { stroke: #ffb020; stroke-dasharray: 7 6; animation: rs-flow 1.1s linear infinite; }
@media (prefers-reduced-motion: reduce) { .dev-path .lk.on { animation: none; } }
.dev-path .lk-t { font-size: 10.5px; fill: #8a979d; font-weight: 700; letter-spacing: .06em; text-transform: uppercase; font-family: var(--rs-cond); }
.dev-path .lk-r { font-size: 10.5px; fill: #ffb020; font-family: var(--rs-mono); }
.dev-path .nd rect { fill: #182023; stroke: #2a353a; stroke-width: 1.5; }
.dev-path .nd .t { font-size: 13.5px; font-weight: 600; fill: #eef2f3; font-family: var(--rs-font); }
.dev-path .nd .s { font-size: 11px; fill: #9fabb1; font-family: var(--rs-font); }
.dev-path .nd .s.f { fill: #c8d0d3; font-family: var(--rs-mono); font-size: 10.5px; }
.dev-path .nd .dot { fill: #66747a; }
.dev-path .nd.ok .dot { fill: #5fd6a0; }
.dev-path .nd.sim .dot { fill: #a68cff; }
.dev-path .nd.bad rect { stroke: #ff6a3d; stroke-width: 2.5; }
.dev-path .nd.bad .dot { fill: #ff6a3d; }
.dev-path .nd.nodata rect { stroke-dasharray: 5 4; }
.dev-path .legend { display: flex; flex-wrap: wrap; gap: 6px 16px; align-items: center; font-size: 11.5px; color: var(--c-muted); margin: 6px 2px 14px; }
.dev-path .legend span { display: inline-flex; align-items: center; gap: 6px; }
.dev-path .legend i { display: inline-block; width: 9px; height: 9px; border-radius: 50%; }
.dev-path .legend i.ok { background: #5fd6a0; } .dev-path .legend i.sim { background: #a68cff; } .dev-path .legend i.bad { background: #ff6a3d; } .dev-path .legend i.nodata { border: 1.5px dashed #66747a; }
.dev-path .hops { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 10px; }
.dev-path .hs { font-size: 11.5px; margin: 2px 0 8px; }
</style>
