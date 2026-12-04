/* RubbleSeek simulated seeker.
   Emits exactly the JSON the real firmware sends on its GATT characteristics (docs/PROJECT_BRIEF.md §6/§8),
   at the same rates, and reacts to the same writes. Lets every screen run before any hardware exists.
   Physics: log-distance path loss + rubble attenuation + Gaussian noise, smoothed like the firmware's Kalman. */
(function () {
  "use strict";
  const RSSI_1M = -50, N_PATH = 2.6;
  const gauss = () => { let u = 0, v = 0; while (!u) u = Math.random(); while (!v) v = Math.random(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  class SimSeeker {
    constructor() {
      this.handlers = {};
      this.timers = [];
      this.mode = "rescue";
      this.radio = "shared";
      this.muted = false;
      this.target = "";
      this.walk = 0;            // -1 away, +1 closer, 0 idle; "auto" walks toward target
      this.auto = true;
      this.me = { x: 0, y: 0 };
      this.counters = { w: 0, b: 0, fm: 0 };
      this.finds = [];
      this.nextSpot = 1;
      this.seq = 0;
      this.session = { state: "idle", room: "", left: 0, elapsed: 0, ignored: 0, alerts: 0, open: 0, seeker: "S1" };
      this.alerts = [];
      this.nextAlert = 1;
      this.baseLat = 31.0628; this.baseLon = -8.3802;   // Al Haouz region, illustrative coordinates
      // Hidden phones (metres from the start point) + a few transient devices.
      this.phones = [
        { id: "A", src: "wb", x: 6, y: 4, att: 9, n: 1, fm: 0, rate: 1.0 },   // Android under ~30 cm of earth brick
        { id: "B", src: "b",  x: -5, y: 7, att: 14, n: 1, fm: 1, rate: 1.4 }, // iPhone switched off: Find My beacons
        { id: "C", src: "w",  x: 12, y: -3, att: 6, n: 1, fm: 0, rate: 0.4 }, // phone in standby, sparse probes
        { id: "D", src: "b",  x: -14, y: -10, att: 4, n: 1, fm: 0, rate: 0.8 },
      ];
      this.rssiS = {};       // smoothed RSSI per device (Kalman-like)
      this.guideHist = [];
    }
    on(evt, cb) { (this.handlers[evt] = this.handlers[evt] || []).push(cb); }
    emit(evt, data) { (this.handlers[evt] || []).forEach(cb => cb(data)); }

    async connect() {
      await new Promise(r => setTimeout(r, 900));      // pairing feel
      this.t0 = Date.now();
      this.timers.push(setInterval(() => this.tickPhysics(), 250));
      this.timers.push(setInterval(() => this.emit("guide", this.guideJson()), 250));
      this.timers.push(setInterval(() => this.emit("devices", this.devicesJson()), 1000));
      this.timers.push(setInterval(() => this.emit("status", this.statusJson()), 2000));
      this.timers.push(setInterval(() => this.tickExam(), 1000));
      this.emit("status", this.statusJson());
      this.emit("devices", this.devicesJson());
      return { name: "RubbleSeek-S1 (demo)" };
    }
    disconnect() { this.timers.forEach(clearInterval); this.timers = []; }

    // ---------- physics ----------
    rssiOf(p) {
      const d = Math.max(0.3, Math.hypot(p.x - this.me.x, p.y - this.me.y));
      return RSSI_1M - 10 * N_PATH * Math.log10(d) - p.att + gauss() * 4;
    }
    tickPhysics() {
      const tgt = this.phones.find(p => p.id === this.target);
      let dir = this.walk;
      if (this.auto && tgt) dir = 1;
      if (this.sweeping) dir = 0;                         // standing still while turning
      if (tgt && dir) {
        const dx = tgt.x - this.me.x, dy = tgt.y - this.me.y, d = Math.hypot(dx, dy);
        const step = 0.12 * dir;                               // ~0.5 m/s walking pace
        if (d > 0.6 || dir < 0) {
          const jitter = this.auto ? 0.35 : 0.1;                // rescuers don't walk straight lines
          this.me.x += (dx / d) * step + gauss() * jitter * 0.12;
          this.me.y += (dy / d) * step + gauss() * jitter * 0.12;
        }
      }
      // transient devices come and go (passers-by, rescuers' own phones)
      if (Math.random() < 0.004 && this.phones.length < 7) {
        const id = String.fromCharCode(69 + this.phones.length - 4);
        this.phones.push({ id, src: Math.random() < .5 ? "b" : "w", x: (Math.random() - .5) * 40, y: (Math.random() - .5) * 40, att: 2, n: 1, fm: 0, rate: .6, ttl: 60 + Math.random() * 90 });
      }
      this.phones = this.phones.filter(p => p.ttl === undefined || (p.ttl -= 0.25) > 0);
      for (const p of this.phones) {
        if (Math.random() > p.rate * 0.25 * (this.radio === "wifi" && !p.src.includes("w") ? 0 : 1) * (this.radio === "ble" && !p.src.includes("b") ? 0 : 1)) continue;
        const z = this.rssiOf(p);
        const s = this.rssiS[p.id];
        this.rssiS[p.id] = s === undefined ? { x: z, last: Date.now() } : { x: s.x + 0.25 * (z - s.x), last: Date.now() };
        if (Math.random() < 0.01) p.n++;                        // address rotation (MAC randomisation)
        if (p.src.includes("w")) this.counters.w++;
        if (p.src.includes("b")) this.counters.b++;
        if (p.fm) this.counters.fm++;
      }
    }

    // ---------- JSON exactly as the firmware ----------
    devicesJson() {
      const now = Date.now();
      return this.phones.filter(p => this.rssiS[p.id] && now - this.rssiS[p.id].last < 60000)
        .map(p => ({ id: p.id, src: p.src, n: p.n, rssi: Math.round(this.rssiS[p.id].x), age: Math.round((now - this.rssiS[p.id].last) / 1000), ...(p.fm ? { fm: 1 } : {}) }))
        .sort((a, b) => b.rssi - a.rssi).slice(0, 8);
    }
    guideJson() {
      // Patrol: proctor with handheld S5 walks to the open alerts one after another (or the focused one).
      if (this.mode === "exam" && this.session.state === "active" && this.layout) {
        const open = this.alerts.filter(x => !x.outcome && (!this.focus || x.id === this.focus));
        if (open.length) {
          const P = this.proctor || (this.proctor = { x: this.layout.W / 2, y: 0.6, goal: null, dwell: 0 });
          const tableOf = a => this.layout.tables.find(t => t.label === a.truth);
          if (!P.goal || !open.includes(P.goal) || (P.dwell > 40)) {        // pick the nearest open alert not just visited
            const cand = open.filter(a => a !== P.last).map(a => ({ a, t: tableOf(a) })).filter(c => c.t)
              .sort((p, q) => Math.hypot(p.t.x - P.x, p.t.y - P.y) - Math.hypot(q.t.x - P.x, q.t.y - P.y));
            if (cand.length) { P.last = P.goal; P.goal = cand[0].a; P.dwell = 0; }
          }
          const gt = P.goal && tableOf(P.goal);
          if (gt) {
            const dx = gt.x - P.x, dy = gt.y + 0.5 - P.y, d = Math.hypot(dx, dy);
            if (d > 0.4) { P.x += dx / d * 0.06 + gauss() * 0.02; P.y += dy / d * 0.06 + gauss() * 0.02; } else P.dwell++;
          }
          const seen = open.map(a => { const t = tableOf(a); return [a.id, t ? this.rssiAt(-50 + this.shadowOf(t.label, 5), Math.hypot(t.x - P.x, t.y - P.y), 2.5) : -127]; });
          const best = seen.reduce((b, s) => s[1] > b[1] ? s : b, [0, -127]);
          const now = Date.now(); this.pHist = (this.pHist || []).filter(h => now - h.t <= 6000 && h.id === best[0]); this.pHist.push({ t: now, r: best[1], id: best[0] });
          const A = this.pHist.filter(h => now - h.t <= 3000), B = this.pHist.filter(h => now - h.t > 3000), mean = x => x.reduce((s, h) => s + h.r, 0) / x.length;
          const trend = A.length > 3 && B.length > 3 ? (mean(A) - mean(B) > 2 ? "hot" : mean(A) - mean(B) < -2 ? "cold" : "steady") : "steady";
          return { id: "V" + best[0], verify: best[0], rssi: best[1], trend, lvl: clamp(Math.round((best[1] + 95) * 100 / 55), 0, 100), lost: 0,
                   area: best[1] >= -72 ? 1 : 0, from: 5, seen };
        }
      }
      if (!this.target) return { id: "" };
      const s = this.rssiS[this.target];
      if (!s || Date.now() - s.last > 5000) return { id: this.target, lost: 1, trend: "lost", rssi: -127, dmin: 0, dmax: 0, lvl: 0, mute: +this.muted };
      let rssi = Math.round(s.x); const now = Date.now();
      // heading: walking direction, or a slow 360 deg turn during a sweep; the body blocks ~10 dB behind you
      const tp = this.phones.find(p => p.id === this.target);
      const bearing = tp ? (Math.atan2(tp.x - this.me.x, tp.y - this.me.y) * 180 / Math.PI + 360) % 360 : 0;
      if (this.sweeping) this.hdg = ((this.hdg || 0) + 9 + gauss() * 1.5) % 360;          // ~36 deg/s
      else this.hdg = this.hdg === undefined ? 0 : this.hdg;
      if (this.sweeping && tp) { const d = ((this.hdg - bearing + 540) % 360) - 180; rssi = Math.round(rssi - 10 * (1 - Math.cos(d * Math.PI / 180)) / 2 + gauss() * 1.5); }
      this.steps = (this.steps || 0) + (!this.sweeping && (this.auto || this.walk) && Math.random() < 0.4 ? 1 : 0);
      this.guideHist.push({ t: now, r: s.x });
      this.guideHist = this.guideHist.filter(h => now - h.t <= 10000);
      const a = this.guideHist.filter(h => now - h.t <= 5000), b = this.guideHist.filter(h => now - h.t > 5000);
      let trend = "steady";
      if (a.length > 3 && b.length > 3) {
        const d = a.reduce((x, h) => x + h.r, 0) / a.length - b.reduce((x, h) => x + h.r, 0) / b.length;
        trend = d > 2 ? "hot" : d < -2 ? "cold" : "steady";
      }
      const loss = RSSI_1M - rssi;
      const dmax = clamp(Math.pow(10, loss / 20), 0.1, 99), dmin = clamp(Math.pow(10, loss / 35), 0.1, dmax);
      const lvl = clamp(Math.round((rssi + 95) * 100 / 55), 0, 100);
      return { id: this.target, rssi, trend, dmin: +dmin.toFixed(1), dmax: +dmax.toFixed(1), lvl, lost: 0, mute: +this.muted, hdg: Math.round(this.hdg), steps: this.steps };
    }
    statusJson() {
      const up = (Date.now() - (this.t0 || Date.now())) / 1000;
      const devs = this.devicesJson();
      return { gps: up > 6 ? 3 : 1, sats: up > 6 ? 8 : 0, hdop: up > 6 ? 1.1 : 99.9, lora: 1, bat: -1, ch: [1, 6, 11][Math.floor(up * 5) % 3],
               mode: this.mode, st: this.mode === "exam" ? "exam" : (this.target ? "track" : "scan"), radio: this.radio,
               n: devs.length, naive: devs.reduce((s, d) => s + d.n, 0), w: this.counters.w, b: this.counters.b, fm: this.counters.fm,
               sd: 1, duty: +(this.finds.length * 0.006).toFixed(2), seeker: 1, fw: "0.2.0-sim" };
    }

    // ---------- writes ----------
    async write(ch, text) {
      await new Promise(r => setTimeout(r, 60));
      if (ch === "track") { this.target = text; this.guideHist = []; }
      else if (ch === "mode") { this.mode = text; this.emit("status", this.statusJson()); }
      else if (ch === "session") this.sessionCmd(text);
      else if (ch === "alertact") this.alertAction(text);
      else if (ch === "cmd") {
        if (text === "mute" || text === "unmute") this.muted = text === "mute";
        else if (text === "mark") this.markFind();
        else if (text.startsWith("radio:")) this.radio = text.slice(6);
        else if (text.startsWith("spot:")) { const [, id, st] = text.split(":"); this.setSpot(+id, +st); }
        else if (text === "sweep") this.hdg = 0;
        else if (text.startsWith("verify:")) { this.focus = +text.slice(7) || 0; if (this.proctor) this.proctor.goal = null; }
      }
    }
    async read(ch) {
      if (ch === "finds") return this.finds;
      if (ch === "alerts") return this.alerts;
      if (ch === "session") return this.session;
      if (ch === "status") return this.statusJson();
      return null;
    }

    // ---------- LoRa finds (ACK after a realistic airtime + round trip) ----------
    markFind() {
      const g = this.guideJson();
      const devs = this.devicesJson();
      const f = { spot: this.nextSpot++, lat: +(this.baseLat + this.me.y / 111320).toFixed(6), lon: +(this.baseLon + this.me.x / 95000).toFixed(6),
                  rssi: g.id && !g.lost ? g.rssi : (devs[0] ? devs[0].rssi : -127), phones: devs.filter(d => d.rssi > -85).length,
                  status: 0, acked: 0, failed: 0, retries: 0, rtt: 0, utc: Math.floor(Date.now() / 1000) };
      this.finds.unshift(f);
      this.emit("finds", { ...f });
      this.sendLora(f);
      return f.spot;
    }
    sendLora(f, attempt = 0) {
      setTimeout(() => {
        const ok = Math.random() < 0.88;                       // ~88 % per-try delivery at range
        if (ok) { f.acked = 1; f.failed = 0; f.retries = attempt; f.rtt = 380 + Math.round(Math.random() * 90); }
        else if (attempt < 2) return this.sendLora(f, attempt + 1);
        else { f.failed = 1; f.retries = attempt; }
        this.emit("finds", { ...f });
      }, 450 + Math.random() * 400 + attempt * 2400);
    }
    setSpot(id, st) {
      const f = this.finds.find(x => x.spot === id);
      if (!f) return;
      f.status = st; f.acked = 0; this.emit("finds", { ...f });
      this.sendLora(f);
    }

    // ---------- exam (4 seekers placed in the app's room layout) ----------
    setLayout(l) { this.layout = JSON.parse(JSON.stringify(l)); }
    setCalibTable(label) { this.calibTable = label; }
    // Static shadowing per (table, seeker): furniture, walls, bodies. Real rooms have it; fingerprints capture it.
    shadowOf(label, seekerId) {
      this.shadow = this.shadow || {};
      const k = label + "|" + seekerId;
      if (this.shadow[k] === undefined) this.shadow[k] = gauss() * 3;
      return this.shadow[k];
    }
    tagVector() {
      const L = this.layout, t = L && this.calibTable && L.tables.find(x => x.label === this.calibTable);
      if (!t) return [-127, -127, -127, -127];
      return [1, 2, 3, 4].map(id => {
        const k = L.seekers.find(z => z.id === id); if (!k) return -127;
        const r = this.rssiAt(-52 + this.shadowOf(t.label, id), Math.hypot(t.x - k.x, t.y - k.y), 1);
        return r > -95 ? r : -127;
      });
    }
    rssiAt(p0, d, sigma) { return Math.round(p0 - 10 * 2.7 * Math.log10(Math.max(0.3, d)) + gauss() * sigma); }   // true room n = 2.7
    links() {
      const L = this.layout, out = [];
      if (!L) return out;
      for (const a of L.seekers) for (const b of L.seekers) if (a.id !== b.id) {
        const r = this.rssiAt(-52, Math.hypot(a.x - b.x, a.y - b.y), 2);
        if (r > -95) out.push([a.id, b.id, r]);
      }
      return out;
    }
    sessionCmd(text) {
      if (text.startsWith("start")) {
        this.session = { state: "baseline", room: text.split(":")[1] || "room", left: 60, elapsed: 0, ignored: 0, alerts: 0, open: 0, seeker: "S1", demoBaseline: true, online: [1, 2, 3, 4], links: this.links(), tag: [-127, -127, -127, -127] };
        this.alerts = []; this.examStart = Date.now();
        this.emit("session", { ...this.session });
      } else {
        this.session.state = "idle";
        this.emit("session", { ...this.session });
      }
    }
    tickExam() {
      const s = this.session;
      if (s.state === "idle") return;
      s.elapsed = Math.floor((Date.now() - this.examStart) / 1000);
      if (s.elapsed % 5 === 0) s.links = this.links();
      s.tag = this.tagVector();
      if (s.state === "baseline") {
        s.left = Math.max(0, 60 - s.elapsed);
        s.ignored = Math.min(9, Math.floor(s.elapsed / 2) + 2);
        if (s.left === 0) s.state = "active";
      } else if (Math.random() < 0.09 && this.alerts.length < 14 && this.layout) {
        const tables = this.layout.tables.filter(t => !t.off);
        const t = tables[Math.floor(Math.random() * tables.length)];
        const px = t.x + gauss() * 0.25, py = t.y + gauss() * 0.2;          // phone in a bag or pocket at that table
        const p0 = -45 - Math.random() * 13;                                  // each phone transmits differently
        const by = [1, 2, 3, 4].map(id => {
          const k = this.layout.seekers.find(z => z.id === id);
          if (!k) return -127;
          const r = this.rssiAt(p0 + this.shadowOf(t.label, id), Math.hypot(px - k.x, py - k.y), 2);   // static 3 dB + dynamic 2 dB
          return r > -95 ? r : -127;
        });
        const best = Math.max(...by), nearest = by.indexOf(best) + 1;
        const a = { id: this.nextAlert++, kind: "presence", dev: Math.random().toString(36).slice(2, 6), by, rssi: best,
                    zone: "S" + nearest, hits: 3 + Math.floor(Math.random() * 6), t: s.elapsed, outcome: 0, truth: t.label };
        this.alerts.unshift(a);
        this.emit("alerts", { ...a });
      }
      s.alerts = this.alerts.length; s.open = this.alerts.filter(a => !a.outcome).length;
      this.emit("session", { ...s });
    }
    alertAction(text) {
      const [id, out] = text.split(":");
      const a = this.alerts.find(x => x.id === +id);
      if (a) { a.outcome = out === "found" ? 2 : 1; this.emit("alerts", { ...a }); }
    }
    // demo controls
    setWalk(dir) { this.walk = dir; this.auto = false; }
    setSweep(on) { this.sweeping = on; if (on) this.hdg = 0; }
    setAuto(on) { this.auto = on; if (on) this.walk = 0; }
  }
  window.SimSeeker = SimSeeker;
})();
