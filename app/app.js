/* RubbleSeek companion app: Web Bluetooth client for the seeker's GATT service, with a simulator fallback.
   One store, small render functions per screen, no framework and no build step. */
(function () {
  "use strict";

  // ---------------- GATT (must match include/config.h) ----------------
  const SVC = "6b3d0000-5265-6b21-9e1a-52554242534b";
  const uuid = n => `6b3d${n}-5265-6b21-9e1a-52554242534b`;
  const CH = { status: uuid("0001"), devices: uuid("0002"), track: uuid("0003"), cmd: uuid("0004"), finds: uuid("0005"),
               guide: uuid("0006"), mode: uuid("0007"), session: uuid("0008"), alerts: uuid("0009"), alertact: uuid("000a") };

  class BleSeeker {
    constructor() { this.handlers = {}; this.chars = {}; }
    on(evt, cb) { (this.handlers[evt] = this.handlers[evt] || []).push(cb); }
    emit(evt, data) { (this.handlers[evt] || []).forEach(cb => cb(data)); }
    async connect() {
      this.device = await navigator.bluetooth.requestDevice({ filters: [{ services: [SVC] }, { namePrefix: "RubbleSeek" }], optionalServices: [SVC] });
      this.device.addEventListener("gattserverdisconnected", () => this.emit("disconnected"));
      const server = await this.device.gatt.connect();
      const svc = await server.getPrimaryService(SVC);
      for (const [k, u] of Object.entries(CH)) this.chars[k] = await svc.getCharacteristic(u);
      // First encrypted read triggers pairing: the phone asks for the passkey shown on the seeker screen.
      this.emit("status", await this.read("status"));
      const dec = new TextDecoder();
      for (const k of ["status", "devices", "guide", "finds", "session", "alerts"]) {
        const c = this.chars[k];
        c.addEventListener("characteristicvaluechanged", e => {
          try { this.emit(k, JSON.parse(dec.decode(e.target.value))); } catch (_) { /* partial packet: ignore */ }
        });
        await c.startNotifications();
      }
      this.emit("finds", await this.read("finds"));
      return { name: this.device.name };
    }
    async read(k) {
      const v = await this.chars[k].readValue();
      try { return JSON.parse(new TextDecoder().decode(v)); } catch (_) { return null; }
    }
    async write(k, text) { await this.chars[k].writeValueWithResponse(new TextEncoder().encode(text)); }
    disconnect() { try { this.device && this.device.gatt.disconnect(); } catch (_) {} }
  }

  // Native app (Capacitor, Android/iOS): same GATT, through the phone's native Bluetooth stack
  // (@capacitor-community/bluetooth-le). Values cross the bridge as hex strings; calls are serialised.
  const Cap = window.Capacitor;
  const isNative = !!(Cap && Cap.isNativePlatform && Cap.isNativePlatform());
  const hexToText = hex => {
    const b = (hex || "").replace(/[^0-9a-f]/gi, "").match(/../g) || [];
    return new TextDecoder().decode(new Uint8Array(b.map(x => parseInt(x, 16))));
  };
  const textToHex = t => Array.from(new TextEncoder().encode(t), x => x.toString(16).padStart(2, "0")).join(" ");
  class NativeBleSeeker {
    constructor() { this.handlers = {}; this.q = Promise.resolve(); this.ble = Cap.Plugins.BluetoothLe; }
    on(evt, cb) { (this.handlers[evt] = this.handlers[evt] || []).push(cb); }
    emit(evt, data) { (this.handlers[evt] || []).forEach(cb => cb(data)); }
    run(fn) { const p = this.q.then(fn, fn); this.q = p.catch(() => {}); return p; }   // one BLE operation at a time
    async connect() {
      const ble = this.ble;
      await ble.initialize({ androidNeverForLocation: true });
      const dev = await ble.requestDevice({ services: [SVC], namePrefix: "RubbleSeek" });
      this.id = dev.deviceId;
      await ble.addListener(`disconnected|${this.id}`, () => this.emit("disconnected"));
      await this.run(() => ble.connect({ deviceId: this.id, timeout: 15000 }));
      // Android: ask for bonding explicitly so the passkey dialog appears; iOS pairs on the first encrypted read.
      if (Cap.getPlatform() === "android") { try { await this.run(() => ble.createBond({ deviceId: this.id })); } catch (_) { /* already bonded */ } }
      this.emit("status", await this.read("status"));
      for (const k of ["status", "devices", "guide", "finds", "session", "alerts"]) {
        await ble.addListener(`notification|${this.id}|${SVC}|${CH[k]}`, ev => {
          try { this.emit(k, JSON.parse(hexToText(ev && ev.value))); } catch (_) {}
        });
        await this.run(() => ble.startNotifications({ deviceId: this.id, service: SVC, characteristic: CH[k] }));
      }
      this.emit("finds", await this.read("finds"));
      return { name: dev.name || "RubbleSeek" };
    }
    async read(k) {
      const r = await this.run(() => this.ble.read({ deviceId: this.id, service: SVC, characteristic: CH[k] }));
      try { return JSON.parse(hexToText(r.value)); } catch (_) { return null; }
    }
    async write(k, text) {
      await this.run(() => this.ble.write({ deviceId: this.id, service: SVC, characteristic: CH[k], value: textToHex(text) }));
    }
    disconnect() { if (this.id) this.run(() => this.ble.disconnect({ deviceId: this.id })).catch(() => {}); }
  }

  // ---------------- store ----------------
  const S = {
    link: null, demo: false, mode: null, screen: "pair",
    status: {}, devices: [], guide: { id: "" }, finds: [], session: { state: "idle" }, alerts: [],
    hist: [], trail: [], rates: { w: 0, b: 0, fm: 0 }, lastCounters: null, muted: false, foundAt: {}, verifying: 0,
  };
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const lvlOf = r => Math.max(0, Math.min(100, Math.round((r + 95) * 100 / 55)));
  const fmtM = v => (v < 10 ? (+v).toFixed(1) : String(Math.round(v)));      // metres: 1 decimal below 10 m
  const fmtT = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

  // Everything from the radio is untrusted: keep known text fields as strings (escaped at render), force the rest to numbers.
  const TEXT = new Set(["id", "src", "trend", "zone", "dev", "kind", "mode", "st", "radio", "fw", "room", "state", "seeker", "truth"]);   // everything else -> numbers
  function clean(v) {
    if (Array.isArray(v)) return v.map(clean);
    if (!v || typeof v !== "object") return v;
    const o = {};
    for (const [k, x] of Object.entries(v))
      o[k] = TEXT.has(k) ? String(x).slice(0, 24)
           : Array.isArray(x) ? x.map(e => Array.isArray(e) ? e.map(n => Number(n) || 0) : (Number(e) || 0))   // by: [..], links: [[a,b,r],..], online: [..]
           : (typeof x === "boolean" ? x : (Number(x) || 0));
    return o;
  }

  function toast(msg) {
    const t = $("toast"); t.textContent = msg; t.classList.add("show");
    clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove("show"), 2200);
  }

  // ---------------- navigation ----------------
  const RESCUE = ["scan", "track", "finds"], EXAM = ["learn", "check"], CMD = ["cpconnect", "cp", "cpspots", "cplink"];
  function go(screen) {
    S.screen = screen;
    document.querySelectorAll(".screen").forEach(s => s.classList.toggle("active", s.id === "s-" + screen));
    const theme = RESCUE.includes(screen) ? "rescue" : EXAM.includes(screen) ? "exam" : CMD.includes(screen) ? "command" : "neutral";
    document.body.dataset.theme = theme;
    document.querySelector('meta[name="theme-color"]').content = theme === "exam" ? "#f4f5fb" : theme === "rescue" ? "#0a0d0e" : theme === "command" ? "#000000" : "#14181b";
    $("tabsCp").classList.toggle("hidden", !(theme === "command" && screen !== "cpconnect"));
    $("brand").innerHTML = theme === "command" ? "" : "Rubble<b>Seek</b>";
    $("linkChip").classList.toggle("hidden", theme === "command");
    $("tabsRescue").classList.toggle("hidden", theme !== "rescue");
    $("tabsExam").classList.toggle("hidden", theme !== "exam");
    document.querySelectorAll(".tab").forEach(t => t.classList.toggle("active", t.dataset.go === screen));
    $("menuBtn").classList.toggle("hidden", !S.link || theme === "command");
    if (window.RSCP) window.RSCP.onScreen(screen);
    $("simPanel").classList.toggle("hidden", !(S.demo && screen === "track"));
    window.scrollTo({ top: 0 });
    mount3d(screen);
    renderAll();
  }

  // ---------------- 3D layer (fx3d.js, optional) ----------------
  const FX = {};
  function mount3d(screen) {
    const X = window.RSFX; if (!X || !X.ok) return;
    if (screen === "pair" && !FX.hero) FX.hero = X.mount("hero", $("heroCanvas"));
    if (screen === "scan" && !FX.sonar) FX.sonar = X.mount("sonar", $("sonarCanvas"), $("sonarTags"), id => trackPhone(id));
    if (screen === "track" && !FX.heat) { FX.heat = X.mount("heat", $("heatCanvas")); if (FX.heat) FX.heat.external = true; }
    if (screen === "check" && !FX.room) FX.room = X.mount("room", $("roomCanvas"));
    if (FX.sonar) FX.sonar.update(S.devices, S.guide.id);
  }
  window.addEventListener("rsfx-ready", () => { mount3d(S.screen); renderAll(); });

  // ---------------- feel: haptics + phone beeps on the buzzer's rhythm ----------------
  // Same mapping as the seeker firmware: pitch 400-2000 Hz with proximity, one beep every 900 ms (far) .. 200 ms (near).
  const FEEL = { haptic: true, sound: false, ac: null };
  try { const f = JSON.parse(localStorage.getItem("rubbleseek.feel") || "{}"); if (typeof f.haptic === "boolean") FEEL.haptic = f.haptic; if (typeof f.sound === "boolean") FEEL.sound = f.sound; } catch (_) {}
  function saveFeel() { try { localStorage.setItem("rubbleseek.feel", JSON.stringify({ haptic: FEEL.haptic, sound: FEEL.sound })); } catch (_) {} }
  function vibrate(p) { if (FEEL.haptic && navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate(p); }
  function tone(freq, ms) {
    if (!FEEL.sound) return;
    try {
      FEEL.ac = FEEL.ac || new (window.AudioContext || window.webkitAudioContext)();
      const ac = FEEL.ac, o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
      o.type = "square"; o.frequency.value = freq;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.06, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
      o.connect(g).connect(ac.destination); o.start(t); o.stop(t + ms / 1000 + 0.02);
    } catch (_) {}
  }
  function beat() {
    const g = S.guide, active = S.screen === "track" && g.id && !g.lost && !g.mute;
    if (!active) return setTimeout(beat, 300);
    const lvl = Math.max(0, Math.min(100, g.lvl || 0));
    if (FX.heat) FX.heat.beep();
    vibrate(lvl > 75 ? 35 : lvl > 45 ? 22 : 12);
    tone(400 + 16 * lvl, 70);
    setTimeout(beat, 900 - 7 * lvl);
  }
  setTimeout(beat, 500);

  // ---------------- connect ----------------
  async function connect(demo) {
    const link = demo ? new window.SimSeeker() : (isNative ? new NativeBleSeeker() : new BleSeeker());
    const raw = link.on.bind(link);
    link.on = (evt, cb) => raw(evt, d => cb(clean(d)));
    link.on("status", d => { if (!d) return; S.status = d; computeRates(); renderTelemetry(); renderLink(); renderSheet(); });
    link.on("devices", d => {
      S.devices = Array.isArray(d) ? d : [];
      S.devHist = S.devHist || {};
      S.devices.forEach(x => { const h = (S.devHist[x.id] = S.devHist[x.id] || []); h.push(x.rssi); if (h.length > 24) h.shift(); });
      renderScan();
    });
    link.on("guide", d => { S.guide = d || { id: "" }; onGuide(); });
    link.on("finds", d => { mergeFinds(d); renderFinds(); });
    link.on("session", d => { if (d) { S.session = { ...S.session, ...d }; onSessionForCalib(); renderExam(); } });
    link.on("alerts", d => { mergeAlerts(d); renderExam(); });
    link.on("disconnected", () => { toast("Seeker disconnected"); S.link = null; renderLink(); go("pair"); });
    try {
      $("linkText").textContent = demo ? "starting demo…" : "pairing…";
      const info = await link.connect();
      S.link = link; S.demo = demo; S.name = info.name;
      toast(demo ? "Demo seeker connected" : `Connected to ${info.name}`);
      renderLink();
      go("mode");
    } catch (e) {
      $("linkText").textContent = "offline";
      if (e && e.name !== "NotFoundError") toast("Connection failed: " + (e.message || e));
    }
  }

  function renderLink() {
    const c = $("linkChip");
    if (!S.link) { c.className = "chip"; $("linkText").textContent = "offline"; return; }
    const st = S.status;
    c.className = "chip live";
    $("linkText").textContent = (S.demo ? "DEMO · " : "") + (st.seeker ? "S" + st.seeker : "seeker") + (S.mode ? " · " + S.mode : "");
  }

  async function setMode(m) {
    S.mode = m;
    if (m === "exam") pushLayoutToSim();
    await S.link.write("mode", m);
    go(m === "rescue" ? "scan" : (S.session.state === "active" ? "check" : "learn"));
    renderLink();
  }

  // ---------------- data merges ----------------
  function mergeFinds(d) {
    if (Array.isArray(d)) { S.finds = d; return; }
    if (!d || d.spot === undefined) return;
    const i = S.finds.findIndex(f => f.spot === d.spot);
    if (i >= 0) {
      const was = S.finds[i];
      S.finds[i] = d;
      if (!was.acked && d.acked) toast(`Spot ${d.spot}: command post acknowledged (${d.rtt} ms)`);
      if (!was.failed && d.failed) toast(`Spot ${d.spot}: no ACK after retries — kept, will resend`);
    } else S.finds.unshift(d);
  }
  function mergeAlerts(d) {
    if (Array.isArray(d)) { S.alerts = d; return; }
    if (!d || d.id === undefined) return;
    const i = S.alerts.findIndex(a => a.id === d.id);
    if (i >= 0) S.alerts[i] = d; else { S.alerts.unshift(d); if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate([120, 60, 120]); toast(`New alert in zone ${d.zone}`); }
  }
  function computeRates() {
    const now = Date.now(), c = S.status;
    if (S.lastCounters) {
      const dt = (now - S.lastCounters.t) / 1000;
      if (dt > 0.5) for (const k of ["w", "b", "fm"]) S.rates[k] = Math.max(0, ((c[k] || 0) - (S.lastCounters[k] || 0)) / dt);
    }
    S.lastCounters = { t: now, w: c.w, b: c.b, fm: c.fm };
  }
  function onGuide() {
    const g = S.guide, now = Date.now();
    if (g.id && !g.lost) {
      S.hist.push({ t: now, r: g.rssi });
      S.hist = S.hist.filter(h => now - h.t <= 30000);
      const stepped = g.steps !== undefined && g.steps >= 0 && S.lastSteps !== undefined && g.steps !== S.lastSteps;
      if (stepped || (!(g.steps >= 0) && (!S.trailAt || now - S.trailAt > 3000))) { S.trailAt = now; S.trail.push(g.lvl); S.trail = S.trail.slice(-10); }
      S.lastSteps = g.steps;
      if (S.sweep && S.sweep.active && g.hdg >= 0) S.sweep.samples.push([g.hdg, g.rssi]);
    }
    if (S.screen === "track") renderTrack();
    if (S.screen === "check") renderVerify();
  }

  // ---------------- RESCUE: scan ----------------
  function renderTelemetry() {
    const st = S.status;
    const gpsTxt = st.gps >= 2 ? `${st.sats} sat` : st.gps === 1 ? "time" : "none";
    const items = [
      ["GPS", gpsTxt, st.gps >= 3 ? "ok" : st.gps >= 1 ? "warn" : "bad"],
      ["LoRa", st.lora ? "ready" : "off", st.lora ? "ok" : "bad"],
      ["BLE", S.link ? "paired" : "—", S.link ? "ok" : "bad"],
      ["SD", st.sd ? "log" : "none", st.sd ? "ok" : "warn"],
      ["Power", st.bat >= 0 ? st.bat + "%" : "USB", "ok"],
    ];
    $("telemetry").innerHTML = items.map(([k, v, c]) => `<div class="tel"><span class="k">${k}</span><span class="v ${c}">${v}</span></div>`).join("");
    $("radioMode").textContent = `radio: ${st.radio || "shared"} · ch ${st.ch || "-"}`;
    $("naiveNote").textContent = st.naive !== undefined ? `${st.n} phones · ${st.naive} raw addresses` : "";
    const max = Math.max(4, S.rates.w, S.rates.b, S.rates.fm);
    const bar = (k, label, cls) => `<div class="bar ${cls}"><div class="track"><div class="fill" style="height:${Math.round(S.rates[k] / max * 100)}%"></div></div><div class="cap"><span>${label}</span><span class="mono">${S.rates[k].toFixed(1)}/s</span></div></div>`;
    $("airBars").innerHTML = bar("w", "Wi-Fi probes", "") + bar("b", "BLE adverts", "") + bar("fm", "Find My", "fm");
  }

  // RSSI gives distance, not direction: the angle is only a stable, well-spread slot per device (golden angle).
  function hashAngle(id) { let h = 0; for (const c of id) h = h * 26 + c.charCodeAt(0) - 64; return ((h * 137.508) % 360) * Math.PI / 180; }
  function renderRadar() {
    const svg = $("radar"), cx = 160, cy = 160;
    let h = `<defs><radialGradient id="rg"><stop offset="0" stop-color="#ffb020" stop-opacity=".08"/><stop offset="1" stop-color="#ffb020" stop-opacity="0"/></radialGradient>
      <linearGradient id="sw" x1="0" x2="1"><stop offset="0" stop-color="#ffb020" stop-opacity="0"/><stop offset="1" stop-color="#ffb020" stop-opacity=".35"/></linearGradient></defs>
      <circle cx="160" cy="160" r="150" fill="url(#rg)"/>`;
    [50, 100, 150].forEach((r, i) => { h += `<circle cx="160" cy="160" r="${r}" fill="none" stroke="#1d2529" stroke-width="1.5"/><text x="${164 + r * .707}" y="${156 - r * .707}" fill="#56656c" font-size="10" font-family="IBM Plex Mono">${["−55", "−70", "−85"][i]}</text>`; });
    h += `<line x1="10" y1="160" x2="310" y2="160" stroke="#1d2529"/><line x1="160" y1="10" x2="160" y2="310" stroke="#1d2529"/>`;
    h += `<path class="sweep" d="M160 160 L310 160 A150 150 0 0 0 266 54 Z" fill="url(#sw)"/>`;
    S.devices.forEach(d => {
      const r = Math.max(14, Math.min(148, (-d.rssi - 40) * 150 / 55)), a = hashAngle(d.id);
      const x = cx + r * Math.cos(a), y = cy + r * Math.sin(a);
      const col = d.rssi > -60 ? "#ff6a3d" : d.rssi > -75 ? "#ffb020" : "#4aa3ff";
      const tracked = S.guide.id === d.id;
      h += `<g><circle class="blip" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${tracked ? 13 : 9}" fill="${col}" opacity=".18"/><circle class="blip" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="5.5" fill="${col}"/>${tracked ? `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="11" fill="none" stroke="#eef2f3" stroke-width="1.5"/>` : ""}<text x="${(x + 9).toFixed(1)}" y="${(y + 4).toFixed(1)}" fill="#eef2f3" font-size="12" font-weight="700" font-family="Barlow Condensed">${esc(d.id)}</text></g>`;
    });
    svg.innerHTML = h;
    if (FX.sonar) FX.sonar.update(S.devices, S.guide.id);
    if (FX.hero) FX.hero.phones = S.devices.length;
    $("radarCount").textContent = S.devices.length;
    $("radarLabel").textContent = S.devices.length === 1 ? "phone" : "phones";
  }

  function slope(h) {                                   // dB per sample over the last ~8 updates (least squares)
    const v = (h || []).slice(-8); if (v.length < 4) return 0;
    const n = v.length, mx = (n - 1) / 2, my = v.reduce((a, b) => a + b, 0) / n;
    let sxy = 0, sxx = 0; v.forEach((y, i) => { sxy += (i - mx) * (y - my); sxx += (i - mx) ** 2; });
    return sxy / sxx;
  }
  function sparkSvg(h) {
    if (!h || h.length < 2) return "";
    const pts = h.map((r, i) => `${(i / (h.length - 1) * 64).toFixed(1)},${(18 - Math.max(0, Math.min(18, (r + 95) / 55 * 18))).toFixed(1)}`).join(" ");
    return `<svg class="spark" viewBox="0 0 64 18" preserveAspectRatio="none"><polyline points="${pts}" fill="none" stroke="#ffb020" stroke-width="1.6"/></svg>`;
  }
  function renderInsight() {
    const el = $("insight"); if (!el) return;
    const fm = S.devices.filter(d => d.fm);
    const rising = S.devices.map(d => ({ d, s: slope((S.devHist || {})[d.id]) })).filter(x => x.s > 0.6).sort((a, b) => b.s - a.s)[0];
    const ic = {
      fm: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="7" y="2" width="10" height="20" rx="2.5"/><path d="M11 18h2"/><path d="M3 9a9 9 0 0 1 0 6M21 9a9 9 0 0 0 0 6"/></svg>',
      up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 17l6-6 4 4 6-8"/><path d="M14 7h6v6"/></svg>',
      ear: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="2"/><path d="M7 7a7 7 0 0 0 0 10M17 7a7 7 0 0 1 0 10M4 4a11 11 0 0 0 0 16M20 4a11 11 0 0 1 0 16"/></svg>',
    };
    let cls = "", html;
    if (fm.length) { cls = "fm"; html = `${ic.fm}<div><b>Find My beacon · phone ${esc(fm[0].id)}</b><span>An iPhone keeps beaconing for up to 24 h after it is switched off or the battery dies. Track it.</span></div>`; }
    else if (rising) html = `${ic.up}<div><b>Phone ${esc(rising.d.id)} is getting stronger</b><span>+${(rising.s * 4).toFixed(1)} dB over the last seconds — you are moving toward it. Tap it to track.</span></div>`;
    else if (S.devices.length) html = `${ic.ear}<div><b>${S.devices.length} phone${S.devices.length > 1 ? "s" : ""} in range</b><span>Walk slowly in one direction; the app tells you which signal starts rising.</span></div>`;
    else html = `${ic.ear}<div><b>Listening</b><span>Hold the seeker high and walk slowly. Phones in standby transmit every few seconds to minutes.</span></div>`;
    el.className = "insight " + cls; el.innerHTML = html;
  }

  function renderScan() {
    if (S.screen !== "scan") return;
    renderInsight();
    renderRadar();
    const list = $("devList");
    if (!S.devices.length) { list.innerHTML = `<li class="empty">Listening… walk slowly and keep the seeker high.</li>`; return; }
    list.innerHTML = S.devices.map(d => {
      const lvl = lvlOf(d.rssi);
      const kind = d.fm ? `<span class="badge fm">Find My</span>` : "";
      const src = d.src.split("").map(s => `<span class="badge">${s === "w" ? "Wi-Fi" : "BLE"}</span>`).join("");
      const c = d.rssi > -60 ? "var(--hot)" : d.rssi > -75 ? "var(--accent)" : "var(--cold)";
      return `<li class="dev" data-id="${esc(d.id)}" style="--c:${c}"><div class="id">${esc(d.id)}</div>
        <div><div>${src}${kind}</div><div class="meta">${d.n} address${d.n > 1 ? "es" : ""} merged · heard ${d.age}s ago</div></div>
        <div class="rssi"><b>${d.rssi}</b>${sparkSvg((S.devHist || {})[d.id]) || `<span class="mini"><i style="width:${lvl}%"></i></span>`}</div></li>`;
    }).join("");
  }

  // ---------------- RESCUE: track ----------------
  function gaugeSvg(lvl, active) {
    const cx = 160, cy = 170, R = 130;
    const pt = (deg, r) => [cx + r * Math.cos(Math.PI - deg * Math.PI / 180), cy - r * Math.sin(Math.PI - deg * Math.PI / 180)];
    let h = `<defs><linearGradient id="gg" x1="0" x2="1"><stop offset="0" stop-color="#4aa3ff"/><stop offset=".55" stop-color="#ffb020"/><stop offset="1" stop-color="#ff6a3d"/></linearGradient></defs>`;
    const [x0, y0] = pt(0, R), [x1, y1] = pt(180, R);
    h += `<path d="M${x0} ${y0} A${R} ${R} 0 0 1 ${x1} ${y1}" fill="none" stroke="#1d2529" stroke-width="22" stroke-linecap="round"/>`;
    h += `<path d="M${x0} ${y0} A${R} ${R} 0 0 1 ${x1} ${y1}" fill="none" stroke="url(#gg)" stroke-width="22" stroke-linecap="round" opacity="${active ? 1 : .25}" stroke-dasharray="${Math.PI * R}" stroke-dashoffset="${Math.PI * R * (1 - lvl / 100)}" style="transition:stroke-dashoffset .6s"/>`;
    for (let i = 0; i <= 10; i++) { const [a, b] = pt(i * 18, R - 20), [c, d] = pt(i * 18, R - 28); h += `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" stroke="#56656c" stroke-width="2"/>`; }
    h += `<text x="22" y="194" fill="#4aa3ff" font-family="Barlow Condensed" font-weight="700" font-size="15" letter-spacing="2">FAR</text>`;
    h += `<text x="262" y="194" fill="#ff6a3d" font-family="Barlow Condensed" font-weight="700" font-size="15" letter-spacing="2">NEAR</text>`;
    h += `<g class="needle" style="transform:rotate(${-90 + lvl * 1.8}deg)"><line x1="160" y1="170" x2="160" y2="62" stroke="#eef2f3" stroke-width="4" stroke-linecap="round"/></g><g class="hub"><circle cx="160" cy="170" r="10" fill="#eef2f3"/><circle cx="160" cy="170" r="4" fill="#0a0d0e"/></g>`;
    return h;
  }

  function renderTrack() {
    if (S.screen !== "track") return;
    const g = S.guide;
    const active = g.id && !g.lost;
    $("trackTitle").textContent = g.id ? `Tracking phone ${g.id}` : "No phone selected";
    $("trackBadge").textContent = g.id ? String(g.id).slice(0, 3) : "–";
    $("trackSub").textContent = g.id ? (g.lost ? "not heard for 5 s · keep still" : `${g.mute ? "buzzer muted" : "buzzer on"}${g.steps >= 0 ? ` · ${g.steps} steps` : ""}`) : "pick a phone on Scan";
    $("lvlText").textContent = active ? `${g.lvl}% · ${400 + 16 * g.lvl} Hz` : "– %";
    if (FX.heat) FX.heat.set({ lvl: active ? g.lvl : 0, active: !!active, trend: g.trend, mute: !!g.mute });
    const word = !g.id ? "pick" : g.lost ? "lost" : g.trend;
    if (word !== S.lastWord) { S.lastWord = word; const el = $("trendText"); el.classList.remove("bump"); void el.offsetWidth; el.classList.add("bump"); if (word === "hot") vibrate([18, 40, 18]); }
    S.streak = active && g.trend === "hot" ? (S.streak || 0) + 1 : active && g.trend === "steady" ? S.streak || 0 : 0;
    $("streak").classList.toggle("off", !(S.streak >= 4));
    $("streak").textContent = g.lvl >= 85 ? "◆ very close · dig carefully" : "▲ closing in";
    $("gauge").innerHTML = gaugeSvg(active ? g.lvl : 0, active);
    const tr = !g.id ? "steady" : g.lost ? "lost" : g.trend;
    $("trendText").className = "trend " + tr;
    $("trendText").textContent = !g.id ? "SELECT A PHONE" : g.lost ? "SIGNAL LOST" : ({ hot: "HOTTER", cold: "COLDER", steady: "STEADY" }[g.trend]);
    $("rangeText").innerHTML = active ? `≈ ${fmtM(g.dmin)}–${fmtM(Math.max(g.dmax, g.dmin))} m<small>distance range · never a single number</small>` : "≈ – m";
    $("rssiText").textContent = active ? `${g.rssi} dBm · level ${g.lvl}%` : "tap a phone on the Scan screen";
    // 30 s chart
    const now = Date.now(), pts = S.hist;
    let h = `<rect width="400" height="120" fill="transparent"/>`;
    [-50, -70, -90].forEach(v => { const y = (v + 40) / -60 * 120; h += `<line x1="0" x2="400" y1="${y}" y2="${y}" stroke="#1d2529"/><text x="4" y="${y - 3}" fill="#56656c" font-size="10" font-family="IBM Plex Mono">${v}</text>`; });
    if (pts.length > 1) {
      const xy = pts.map(p => [400 - (now - p.t) / 30000 * 400, Math.max(2, Math.min(118, (p.r + 40) / -60 * 120))]);
      h += `<polygon points="${xy.map(p => p.join(",")).join(" ")} ${xy[xy.length - 1][0]},120 ${xy[0][0]},120" fill="#ffb020" opacity=".10"/>`;
      h += `<polyline points="${xy.map(p => p.join(",")).join(" ")}" fill="none" stroke="#ffb020" stroke-width="2.5" stroke-linejoin="round"/>`;
      const last = xy[xy.length - 1]; h += `<circle cx="${last[0]}" cy="${last[1]}" r="4.5" fill="#ff6a3d"/>`;
      const rs = pts.map(p => p.r); $("chartRange").textContent = `${Math.round(Math.min(...rs))} … ${Math.round(Math.max(...rs))} dBm`;
    }
    $("chart").innerHTML = h;
    const tl = S.trail.concat(Array(10 - S.trail.length).fill(null)).slice(0, 10);
    $("trail").innerHTML = tl.map(v => v === null ? `<i style="height:6px"></i>` :
      `<i style="height:${8 + v * .32}px;background:${v > 70 ? "#ff6a3d" : v > 45 ? "#ffb020" : "#4aa3ff"}"></i>`).join("");
    $("muteBtn").textContent = g.mute ? "Unmute" : "Mute";
    renderSweep();
    $("markBtn").disabled = !S.link;
  }

  // ---------------- RESCUE: direction sweep (body shadow) ----------------
  function sweepAnalyse(samples) {
    const B = 24, sum = new Array(B).fill(0), cnt = new Array(B).fill(0);
    samples.forEach(([h, r]) => { const b = Math.floor(((h % 360) + 360) % 360 / 15); sum[b] += r; cnt[b]++; });
    const covered = cnt.filter(c => c).length;
    const raw = sum.map((v, i) => cnt[i] ? v / cnt[i] : null);
    const filled = raw.map((v, i) => v !== null ? v : (raw[(i + 23) % 24] ?? raw[(i + 1) % 24] ?? null));
    const sm = filled.map((v, i) => { const a = filled[(i + 23) % 24], c = filled[(i + 1) % 24]; return v === null ? null : ((a ?? v) + 2 * v + (c ?? v)) / 4; });
    const vals = sm.filter(v => v !== null); if (!vals.length) return null;
    const mn = Math.min(...vals), mx = Math.max(...vals), med = vals.slice().sort((a, b) => a - b)[Math.floor(vals.length / 2)];
    let x = 0, y = 0;                                  // weighted circular mean of the strong sectors
    sm.forEach((v, i) => { if (v === null) return; const w = Math.max(0, v - med) ** 2; const a = (i * 15 + 7.5) * Math.PI / 180; x += w * Math.cos(a); y += w * Math.sin(a); });
    const bearing = ((Math.atan2(y, x) * 180 / Math.PI) + 360) % 360;
    return { sm, mn, mx, bearing, conf: mx - med, coverage: covered * 15 };
  }
  function renderSweep() {
    const el = $("sweepPlot"); if (!el) return;
    const sw = S.sweep, res = sw && !sw.active ? sw.result : sw && sw.active ? sweepAnalyse(sw.samples) : null;
    let h = `<circle cx="130" cy="130" r="112" fill="none" stroke="#1d2529" stroke-width="1.5"/><circle cx="130" cy="130" r="74" fill="none" stroke="#1d2529"/><circle cx="130" cy="130" r="36" fill="none" stroke="#1d2529"/>`;
    for (let a = 0; a < 360; a += 30) { const r = a * Math.PI / 180; h += `<line x1="${130 + 112 * Math.sin(r)}" y1="${130 - 112 * Math.cos(r)}" x2="${130 + 104 * Math.sin(r)}" y2="${130 - 104 * Math.cos(r)}" stroke="#56656c"/>`; }
    h += `<text x="130" y="12" text-anchor="middle" fill="#9fabb1" font-size="10" font-family="IBM Plex Mono">start ↑</text>`;
    if (res) {
      const span = Math.max(4, res.mx - res.mn);
      const pts = res.sm.map((v, i) => { if (v === null) return null; const rr = 20 + 90 * (v - res.mn) / span, a = (i * 15 + 7.5) * Math.PI / 180; return `${(130 + rr * Math.sin(a)).toFixed(1)},${(130 - rr * Math.cos(a)).toFixed(1)}`; }).filter(Boolean);
      h += `<polygon points="${pts.join(" ")}" fill="#ffb020" fill-opacity=".16" stroke="#ffb020" stroke-width="2" stroke-linejoin="round"/>`;
      if (!sw.active) h += `<g class="arrow" style="transform:rotate(${res.bearing}deg)"><line x1="130" y1="130" x2="130" y2="30" stroke="#ff6a3d" stroke-width="4" stroke-linecap="round"/><path d="M130 20 L121 38 L139 38 Z" fill="#ff6a3d"/></g>`;
    }
    if (sw && sw.active && sw.samples.length) { const hd = sw.samples[sw.samples.length - 1][0] * Math.PI / 180; h += `<line x1="130" y1="130" x2="${130 + 100 * Math.sin(hd)}" y2="${130 - 100 * Math.cos(hd)}" stroke="#eef2f3" stroke-width="2" stroke-dasharray="4 4"/>`; }
    h += `<circle cx="130" cy="130" r="6" fill="#eef2f3"/>`;
    el.innerHTML = h;
  }
  async function startSweep() {
    if (!S.link || !S.guide.id || S.guide.lost) { toast("Track a phone first"); return; }
    await S.link.write("cmd", "sweep");                     // seeker zeroes its heading
    if (S.link.setSweep) S.link.setSweep(true);
    S.sweep = { active: true, t0: Date.now(), samples: [] };
    $("sweepBtn").classList.add("running"); $("sweepBtn").textContent = "Turn slowly… 10";
    const tick = setInterval(() => {
      const left = 10 - Math.floor((Date.now() - S.sweep.t0) / 1000);
      $("sweepBtn").textContent = left > 0 ? `Turn slowly… ${left}` : "Analysing…";
      renderSweep();
      if (left <= 0) {
        clearInterval(tick);
        if (S.link.setSweep) S.link.setSweep(false);
        S.sweep.active = false; S.sweep.result = sweepAnalyse(S.sweep.samples);
        const r = S.sweep.result;
        $("sweepBtn").classList.remove("running"); $("sweepBtn").textContent = "Sweep again";
        if (!r || r.coverage < 270) $("sweepText").innerHTML = `Only ${r ? r.coverage : 0}° covered — turn a <b>full circle</b> next time.`;
        else {
          const rel = r.bearing <= 180 ? `${Math.round(r.bearing)}° to your <b>right</b>` : `${Math.round(360 - r.bearing)}° to your <b>left</b>`;
          const q = r.conf >= 6 ? "strong" : r.conf >= 3.5 ? "usable" : "weak — the phone may be very close or the rubble scatters the signal";
          $("sweepText").innerHTML = `Phone most likely <b>${rel}</b> of the direction you faced at the start. Contrast ${r.conf.toFixed(1)} dB: ${q}. Walk that way and watch HOTTER/COLDER.`;
        }
        $("sweepNote").textContent = r ? `${r.coverage}° covered` : "";
        renderSweep();
      }
    }, 250);
  }

  // ---------------- RESCUE: finds ----------------
  const ST = ["Dig here", "Team on site", "Found"];
  function renderFinds() {
    if (S.screen !== "finds") return;
    const pts = S.finds.filter(f => f.lat || f.lon);
    let h = `<rect width="400" height="260" rx="10" fill="#0d1214"/>`;
    for (let i = 1; i < 8; i++) h += `<line x1="${i * 50}" y1="0" x2="${i * 50}" y2="260" stroke="#1d2529"/>`;
    for (let i = 1; i < 6; i++) h += `<line x1="0" y1="${i * 43}" x2="400" y2="${i * 43}" stroke="#1d2529"/>`;
    if (pts.length) {
      const la = pts.map(p => p.lat), lo = pts.map(p => p.lon);
      const [a, b, c, d] = [Math.min(...la), Math.max(...la), Math.min(...lo), Math.max(...lo)];
      const sx = v => d === c ? 200 : 40 + (v - c) / (d - c) * 320, sy = v => b === a ? 130 : 225 - (v - a) / (b - a) * 190;
      const col = ["#ff6a3d", "#ffb020", "#5fd6a0"];
      if (pts.length > 1) h += `<polyline points="${pts.slice().reverse().map(p => sx(p.lon) + "," + sy(p.lat)).join(" ")}" fill="none" stroke="#56656c" stroke-dasharray="4 5"/>`;
      pts.forEach(p => { const x = sx(p.lon), y = sy(p.lat); h += `<circle cx="${x}" cy="${y}" r="20" fill="${col[p.status]}" opacity=".15"/><circle cx="${x}" cy="${y}" r="12" fill="${col[p.status]}"/><text x="${x}" y="${y + 4.5}" text-anchor="middle" font-size="13" font-weight="800" font-family="Barlow Condensed" fill="#000">${p.spot}</text>`; });
      h += `<text x="12" y="250" fill="#56656c" font-size="10" font-family="IBM Plex Mono">relative GPS · north up</text>`;
    } else h += `<text x="200" y="135" text-anchor="middle" fill="#9fabb1" font-size="14">No finds yet — use “Mark find here” on Track</text>`;
    $("sketch").innerHTML = h;
    const cnt = [0, 1, 2].map(i => S.finds.filter(f => f.status === i).length);
    $("findKpis").innerHTML = ["Dig here", "Team on site", "Found"].map((k, i) => `<div class="kpi k${i}"><span class="label">${k}</span><b>${cnt[i]}</b></div>`).join("");
    $("spotList").innerHTML = S.finds.length ? S.finds.map(f => {
      const ack = f.acked ? `<span class="ack ok">✓ ACK ${f.rtt} ms${f.retries ? " · " + f.retries + " retry" : ""}</span>` : f.failed ? `<span class="ack bad">✕ no ACK · kept</span>` : `<span class="ack wait">● sending over LoRa…</span>`;
      return `<div class="spot"><div class="n st${f.status}">${f.spot}</div><div>
        <div class="row between"><b>${f.phones} phone${f.phones === 1 ? "" : "s"} · ${f.rssi} dBm</b>${ack}</div>
        <div class="note mono">${f.lat ? f.lat.toFixed(5) + ", " + f.lon.toFixed(5) : "no GPS fix"}</div>
        <div class="seg">${ST.map((s, i) => `<button data-spot="${f.spot}" data-st="${i}" class="${f.status === i ? "on" : ""}">${s}</button>`).join("")}</div></div></div>`;
    }).join("") : `<div class="empty">Marked spots appear here with their LoRa delivery status.</div>`;
  }

  // ---------------- EXAM (modular rooms, located alerts) ----------------
  const R = window.RSRoom;
  S.layout = R.load();
  const VB = { w: 400, h: 320, pad: 14 };
  function roomScale(l) {
    const s = Math.min((VB.w - 2 * VB.pad) / l.W, (VB.h - 2 * VB.pad - 14) / l.H);
    return { s, ox: (VB.w - l.W * s) / 2, oy: VB.pad + 14 + (VB.h - 2 * VB.pad - 14 - l.H * s) / 2 };
  }
  function roomSvg(l, opts = {}) {
    const { s, ox, oy } = roomScale(l), X = x => ox + x * s, Y = y => oy + y * s;
    let h = `<rect x="${X(0)}" y="${Y(0)}" width="${l.W * s}" height="${l.H * s}" rx="10" fill="#ffffff" stroke="#e1e3ef" stroke-width="2"/>`;
    h += `<rect x="${X(l.W / 2) - 50}" y="${Y(0) - 12}" width="100" height="8" rx="3" fill="#161a3a" opacity=".85"/><text x="${X(l.W / 2)}" y="${Y(0) + 13}" text-anchor="middle" font-size="9" fill="#5d6283" font-family="IBM Plex Sans">front · board</text>`;
    // 1 m grid ticks along the edges
    for (let x = 1; x < l.W; x++) h += `<line x1="${X(x)}" y1="${Y(l.H)}" x2="${X(x)}" y2="${Y(l.H) - 4}" stroke="#c9ccdf"/>`;
    for (let y = 1; y < l.H; y++) h += `<line x1="${X(0)}" y1="${Y(y)}" x2="${X(0) + 4}" y2="${Y(y)}" stroke="#c9ccdf"/>`;
    const hl = opts.highlight || {};
    l.tables.forEach((t, i) => {
      const w = t.w * s, d = t.d * s, mark = hl[i];
      const fill = t.off ? "none" : mark === "open" ? "#d62f6c" : mark === "found" ? "#13875a" : mark === "none" ? "#9fd9bf"
                 : mark === "calnow" ? "#ffb020" : mark === "cal" ? "#c9c4fb" : "#eef0f8";
      h += `<g class="tbl" data-t="${i}"><rect x="${X(t.x) - w / 2}" y="${Y(t.y) - d / 2}" width="${w}" height="${d}" rx="4" fill="${fill}" stroke="${t.off ? "#c9ccdf" : "#d6d9ea"}" ${t.off ? 'stroke-dasharray="3 3"' : ""}/>`;
      if (!t.off && (opts.labels || mark)) h += `<text x="${X(t.x)}" y="${Y(t.y) + 3}" text-anchor="middle" font-size="${Math.max(6, Math.min(9, s * 0.22))}" font-weight="700" fill="${mark === "open" || mark === "found" ? "#fff" : "#5d6283"}" font-family="IBM Plex Mono" pointer-events="none">${esc(t.label)}</text>`;
      h += `</g>`;
    });
    (opts.locs || []).forEach(L => {
      h += `<g class="loc"><circle cx="${X(L.x)}" cy="${Y(L.y)}" r="${Math.max(6, L.r * s)}" fill="${L.open ? "#d62f6c" : "#13875a"}" opacity=".12" stroke="${L.open ? "#d62f6c" : "#13875a"}" stroke-dasharray="4 3"/>
        <circle cx="${X(L.x)}" cy="${Y(L.y)}" r="9" fill="${L.open ? "#d62f6c" : "#13875a"}"/><text x="${X(L.x)}" y="${Y(L.y) + 3.5}" text-anchor="middle" font-size="9" font-weight="800" fill="#fff" font-family="IBM Plex Mono">${L.id}</text></g>`;
    });
    const online = opts.online || [];
    l.seekers.forEach(k => {
      const on = online.includes(k.id);
      h += `<g class="seeker" data-s="${k.id}"><circle cx="${X(k.x)}" cy="${Y(k.y)}" r="13" fill="${on ? "#4b3fe0" : "#ffffff"}" stroke="#4b3fe0" stroke-width="2"/><text x="${X(k.x)}" y="${Y(k.y) + 3.5}" text-anchor="middle" font-size="9" font-weight="700" fill="${on ? "#fff" : "#4b3fe0"}" font-family="IBM Plex Mono" pointer-events="none">S${k.id}</text></g>`;
    });
    return h;
  }

  function svgToRoom(svg, l, evt) {
    const pt = svg.createSVGPoint(); pt.x = evt.clientX; pt.y = evt.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse()), { s, ox, oy } = roomScale(l);
    return { x: Math.min(l.W, Math.max(0, (p.x - ox) / s)), y: Math.min(l.H, Math.max(0, (p.y - oy) / s)) };
  }

  function online() { return S.demo ? [1, 2, 3, 4] : (S.session.online && S.session.online.length ? S.session.online : [1]); }
  function model() { return R.calibrate(S.layout, S.session.links || []); }
  function locateAlert(a, m) {
    if (!Array.isArray(a.by)) return null;
    const loc = R.locate(S.layout, a.by, m);
    if (!loc) return null;
    const rank = R.rankTables(S.layout, a.by, m);
    const near = rank.length ? rank.slice(0, 2).map(r => ({ t: r.t, d: Math.hypot(r.t.x - loc.x, r.t.y - loc.y), p: r.p, fp: r.fp }))
                             : R.nearestTables(S.layout, loc);
    if (near[0] && near[0].fp) { loc.x = near[0].t.x; loc.y = near[0].t.y; loc.r = Math.max(0.4, loc.r * 0.5); }   // calibrated: trust the table
    return { ...loc, near };
  }

  function renderEditor() {
    const l = S.layout;
    $("roomW").value = l.W; $("roomH").value = l.H;
    $("rowsV").textContent = l.rows; $("colsV").textContent = l.cols;
    $("rcRow").style.display = (l.preset === "grid" || l.preset === "lecture") ? "" : "none";
    document.querySelectorAll("#presetSeg button").forEach(b => b.classList.toggle("on", b.dataset.preset === l.preset));
    $("planSetup").innerHTML = roomSvg(l, { labels: true, online: online() });
    $("seekerPos").textContent = l.seekers.map(k => `S${k.id} (${k.x.toFixed(1)}, ${k.y.toFixed(1)}) m`).join(" · ") + ` · ${l.tables.filter(t => !t.off).length} tables`;
  }

  function renderExam() {
    const s = S.session;
    $("kSeekers").textContent = `${online().length}/4`;
    if (S.screen === "learn") {
      const running = s.state === "baseline";
      $("learnSetup").classList.toggle("hidden", running);
      $("learnRun").classList.toggle("hidden", !running);
      $("startSessionBtn").classList.toggle("hidden", running);
      $("stepper").children[1].classList.toggle("on", running || s.state === "active");
      $("stepper").children[2].classList.toggle("on", s.state === "active");
      $("learnTitle").textContent = running ? "Learning the room" : "Set up the room";
      $("learnSub").textContent = running ? "Keep students out. Every device heard now is added to the ignore list." : "Draw the room as it is today: tables move, so the layout is yours to edit.";
      if (!running) renderEditor();
      if (running) {
        const total = s.demoBaseline ? 60 : 300, left = s.left || 0, C = 2 * Math.PI * 70;
        $("ring").innerHTML = `<circle cx="85" cy="85" r="70" fill="none" stroke="#e1e3ef" stroke-width="12"/>
          <circle class="prog" cx="85" cy="85" r="70" fill="none" stroke="#4b3fe0" stroke-width="12" stroke-linecap="round" transform="rotate(-90 85 85)" stroke-dasharray="${C}" stroke-dashoffset="${C * left / total}"/>
          <text x="85" y="92" text-anchor="middle" font-size="30" font-weight="700" font-family="Bricolage Grotesque" fill="#161a3a">${fmtT(left)}</text>
          <text x="85" y="114" text-anchor="middle" font-size="11" fill="#5d6283" font-family="IBM Plex Sans">left to learn</text>`;
        $("ignoredCount").textContent = s.ignored || 0;
      }
      $("calibCard").classList.toggle("hidden", !running);
      if (running) renderCalib();
      if (s.state === "active") { stopCalib(); toast("Room learned — monitoring started"); go("check"); return; }
    }
    if (S.screen === "check") {
      $("roomChip").textContent = s.room || S.layout.name || "room";
      $("kElapsed").textContent = fmtT(s.elapsed || 0);
      $("kOpen").textContent = S.alerts.filter(a => !a.outcome).length;
      const m = model();
      const hl = {}, locs = [];
      let exact = 0, close = 0, judged = 0;
      const located = S.alerts.map(a => {
        const L = locateAlert(a, m);
        if (L && L.near[0]) {
          const ti = S.layout.tables.indexOf(L.near[0].t);
          if (!a.outcome || hl[ti] === undefined) hl[ti] = a.outcome === 2 ? "found" : a.outcome === 1 ? "none" : "open";
          locs.push({ x: L.x, y: L.y, r: L.r, id: a.id, open: !a.outcome });
          if (a.truth) {                                   // demo only: the simulator knows where the phone really is
            judged++;
            if (L.near[0].t.label === a.truth) exact++;
            const tt = S.layout.tables.find(t => t.label === a.truth);
            if (tt && Math.hypot(tt.x - L.near[0].t.x, tt.y - L.near[0].t.y) <= 1.6) close++;
          }
        }
        return [a, L];
      });
      $("zoneMap").innerHTML = roomSvg(S.layout, { highlight: hl, locs, online: online() });
      const v3 = !!FX.room && S.view !== "2d";
      $("zoneMap").classList.toggle("hidden", v3); $("room3dWrap").classList.toggle("hidden", !v3);
      if (FX.room) FX.room.update(S.layout, hl, locs, online());
      const nfp = Object.keys(S.layout.fp || {}).length, nact = S.layout.tables.filter(t => !t.off).length;
      $("modelNote").textContent = `Fingerprints: ${nfp}/${nact} tables · ` + (m.fitted ? `Room model self-calibrated: n = ${m.n} ± ${m.sd} (${m.used} seeker links, raw fit ${m.nFit})` : `Room model: default n = ${m.n} (needs ≥ 3 seeker links)`) +
        (judged ? ` · demo accuracy: ${exact}/${judged} exact table, ${close}/${judged} within one table` : "");
      const T = Math.max(60, s.elapsed || 60);
      let tl = `<line x1="0" y1="40" x2="400" y2="40" stroke="#e1e3ef" stroke-width="2"/>`;
      S.alerts.forEach(a => { const x = Math.min(396, a.t / T * 400); tl += `<line x1="${x}" x2="${x}" y1="12" y2="40" stroke="${a.outcome ? "#13875a" : "#d62f6c"}" stroke-width="3" stroke-linecap="round"/>`; });
      tl += `<text x="0" y="52" font-size="9" fill="#5d6283">0:00</text><text x="400" y="52" text-anchor="end" font-size="9" fill="#5d6283">${fmtT(T)}</text>`;
      $("timeline").innerHTML = tl;
      const byTxt = a => Array.isArray(a.by) ? a.by.map((r, i) => `S${i + 1} ${r > -127 ? r : "—"}`).join(" · ") : `${a.rssi} dBm`;
      $("alerts").innerHTML = S.alerts.length ? located.map(([a, L]) => {
        const where = L && L.near[0]
          ? `<b>${esc(R.seatName(L.near[0].t))}</b> <span class="muted">(${L.near[0].p ? Math.round(L.near[0].p * 100) + "%" : "±" + L.r.toFixed(1) + " m"}${L.near[1] && (L.near[1].p || 0) > 0.15 ? `, or ${esc(R.seatName(L.near[1].t))} ${Math.round(L.near[1].p * 100)}%` : ""})</span>`
          : `near S${esc(String(a.zone || "").replace("S", ""))}`;
        return `<div class="alert ${a.outcome ? "closed" : ""}">
        <div class="row between"><span class="t">#${a.id} · ${where}</span><span class="note mono">${fmtT(a.t)}</span></div>
        <div class="note">New device ${esc(a.dev)} heard ${a.hits}× after learning · <span class="mono">${byTxt(a)}</span></div>
        ${a.outcome ? `<div class="note" style="margin-top:6px;color:var(--ok);font-weight:600">${a.outcome === 2 ? "Phone found" + (S.foundAt[a.id] ? " at " + esc(S.foundAt[a.id]) + " · learned" : "") : "Checked, nothing"}</div>` :
        `<div class="seg">${(L && L.near.length ? L.near.slice(0, 2) : []).map(n => `<button data-alert="${a.id}" data-out="found" data-seat="${esc(n.t.label)}">Found at ${esc(n.t.label)}</button>`).join("")}
          <button data-alert="${a.id}" data-out="none">Checked, nothing</button></div>
         ${L && L.near[0] ? `<button class="btn block verify-btn" data-verify="${a.id}" style="margin-top:8px;min-height:40px">Focus the patrol on ${esc(L.near[0].t.label)}</button>` : ""}`}</div>`;
      }).join("") : `<div class="card empty">No alerts. The room matches its baseline.</div>`;
      // who has what: seats with alerts, by row and column
      const seats = {};
      located.forEach(([a, L]) => {
        const label = S.foundAt[a.id] || (L && L.near[0] ? L.near[0].t.label : null); if (!label) return;
        const t = S.layout.tables.find(x => x.label === label);
        const k = seats[label] = seats[label] || { t, n: 0, open: 0, found: 0 };
        k.n++; if (!a.outcome) k.open++; if (a.outcome === 2) k.found++;
      });
      const list = Object.values(seats).sort((p, q) => (p.t.row - q.t.row) || (p.t.col - q.t.col) || p.t.label.localeCompare(q.t.label));
      $("seatCard").innerHTML = `<div class="row between" style="margin-bottom:6px"><span class="label">Seats with alerts</span><span class="note">${list.length} seat${list.length === 1 ? "" : "s"}</span></div>` +
        (list.length ? list.map(k => `<div class="row between" style="padding:8px 0;border-top:1px solid var(--line)"><b>${esc(R.seatName(k.t))}</b>
          <span class="note">${k.n} alert${k.n > 1 ? "s" : ""}${k.open ? ` · <b style="color:var(--alert)">${k.open} open</b>` : ""}${k.found ? ` · <b style="color:var(--ok)">phone found</b>` : ""}</span></div>`).join("")
        : `<p class="note" style="margin:4px 0 0">No seat flagged yet.</p>`);
      renderVerify();
    }
  }

  // Patrol: several phones may be in several areas. The handheld (S5) watches every open alert at once; whenever it
  // walks into one alert's area, that alert's rescue-style hotter/colder is revealed (phone + handheld buzzer).
  function renderVerify() {
    const card = $("verifyCard"); if (!card) return;
    const open = S.alerts.filter(a => !a.outcome);
    if (S.session.state !== "active" || !open.length) { card.classList.add("hidden"); return; }
    const g = S.guide || {}, m = model();
    const seen = {}; (Array.isArray(g.seen) ? g.seen : []).forEach(([id, r]) => { seen[id] = r; });
    const seatOf = a => { if (S.foundAt[a.id]) return S.foundAt[a.id]; const L = locateAlert(a, m); return L && L.near[0] ? R.seatName(L.near[0].t) : "unlocated"; };
    const active = g.verify && g.area && !g.lost ? S.alerts.find(a => a.id === g.verify) : null;
    card.classList.remove("hidden");
    let body;
    if (active) {
      const word = { hot: "HOTTER", cold: "COLDER", steady: "STEADY" }[g.trend] || "STEADY";
      const col = g.trend === "hot" ? "var(--alert)" : g.trend === "cold" ? "var(--standby)" : "var(--accent)";
      body = `<div class="note" style="margin:8px 0 0;color:var(--ok);font-weight:600">● Handheld is in the area of alert #${active.id}</div>
        <div style="font:700 18px/1.2 var(--font-exam);margin:4px 0">${esc(seatOf(active))}</div>
        <div style="font:800 36px/1.05 var(--font-exam);color:${col};margin:4px 0 6px">${word}</div>
        <div style="height:12px;border-radius:6px;background:var(--line);overflow:hidden"><div style="height:100%;width:${g.lvl}%;background:linear-gradient(90deg,var(--standby),var(--accent),var(--alert));transition:width .5s"></div></div>
        <p class="note" style="margin:8px 0 0">${g.rssi} dBm · move the handheld from desk to desk, the buzzer speeds up at the phone.</p>`;
    } else {
      body = `<p class="note" style="margin:8px 0 6px">Walk the room with the handheld seeker (S5). Hotter/colder appears by itself when you enter one of these areas.</p>` +
        open.slice(0, 8).map(a => {
          const r = seen[a.id], heard = r !== undefined && r > -127, pct = heard ? Math.max(4, Math.min(100, Math.round((r + 95) * 100 / 23))) : 0;   // full bar = area threshold
          return `<div class="row between" style="padding:7px 0;border-top:1px solid var(--line)"><span><b>#${a.id}</b> ${esc(seatOf(a))}${S.verifying === a.id ? ` <span class="badge" style="color:var(--accent)">focus</span>` : ""}</span>
            <span class="row" style="gap:8px"><span style="width:70px;height:6px;border-radius:3px;background:var(--line);overflow:hidden;display:inline-block"><i style="display:block;height:100%;width:${pct}%;background:var(--standby)"></i></span>
            <span class="note mono" style="min-width:52px;text-align:right">${heard ? r + " dBm" : "—"}</span></span></div>`;
        }).join("");
    }
    card.innerHTML = `<div class="row between"><span class="label">Patrol · ${open.length} open area${open.length > 1 ? "s" : ""}</span>
      ${S.verifying ? `<button class="btn" id="verifyStop" style="min-height:32px;padding:0 12px">Patrol all</button>` : `<span class="note">handheld S${g.from || 5}</span>`}</div>` + body;
    const stop = $("verifyStop"); if (stop) stop.onclick = async () => { S.verifying = 0; await S.link.write("cmd", "verify:0"); renderVerify(); };
  }



  // ----- fingerprint calibration (during "learn the room") -----
  S.calib = null;   // { idx, label, samples: [[r1..r4],...], until }
  function renderCalib() {
    const l = S.layout, hl = {};
    l.tables.forEach((t, i) => { if ((l.fp || {})[t.label]) hl[i] = "cal"; });
    if (S.calib) hl[S.calib.idx] = "calnow";
    $("calibMap").innerHTML = roomSvg(l, { labels: true, highlight: hl, online: online() });
    const nact = l.tables.filter(t => !t.off).length, nfp = l.tables.filter(t => !t.off && (l.fp || {})[t.label]).length;
    $("calibCount").textContent = `${nfp}/${nact}`;
    const tag = Array.isArray(S.session.tag) ? S.session.tag : [];
    $("calibNote").textContent = S.calib ? `Recording ${S.calib.label}: ${Math.max(0, Math.ceil((S.calib.until - Date.now()) / 1000))} s · ${S.calib.samples.length} samples`
      : (tag.some(r => r > -127) ? `Beacon heard: ${tag.map((r, i) => `S${i + 1} ${r > -127 ? r : "—"}`).join(" · ")}` : "Handheld not heard yet: switch on the handheld seeker (S5) in the room.");
  }
  function onSessionForCalib() {
    if (!S.calib || !Array.isArray(S.session.tag)) return;
    if (S.session.tag.some(r => r > -127)) S.calib.samples.push(S.session.tag.slice(0, 4));
    if (Date.now() >= S.calib.until) finishCalib();
  }
  function finishCalib() {
    const c = S.calib; if (!c) return;
    S.calib = null;
    if (S.link && S.link.setCalibTable) S.link.setCalibTable(null);
    if (c.samples.length < 2) { toast(`No signal from the handheld at ${c.label}: is it switched on?`); renderCalib(); return; }
    const med = [0, 1, 2, 3].map(q => {
      const v = c.samples.map(x => x[q]).filter(r => r > -127).sort((a, b) => a - b);
      return v.length >= c.samples.length / 2 ? v[Math.floor(v.length / 2)] : -127;
    });
    S.layout.fp = S.layout.fp || {};
    S.layout.fp[c.label] = med;
    R.save(S.layout);
    toast(`${c.label} calibrated`);
    renderCalib();
  }
  function stopCalib() { if (S.calib) { S.calib = null; if (S.link && S.link.setCalibTable) S.link.setCalibTable(null); } }

  function bindEditor() {
    $("calibMap").addEventListener("click", e => {
      const t = e.target.closest(".tbl"); if (!t || S.calib) return;
      const i = +t.dataset.t, tb = S.layout.tables[i]; if (tb.off) return;
      S.calib = { idx: i, label: tb.label, samples: [], until: Date.now() + (S.demo ? 3000 : 8000) };   // demo: shorter recording
      if (S.link && S.link.setCalibTable) S.link.setCalibTable(tb.label);
      renderCalib();
      const tick = setInterval(() => { if (!S.calib || S.calib.label !== tb.label) return clearInterval(tick); if (Date.now() >= S.calib.until) { clearInterval(tick); finishCalib(); } else renderCalib(); }, 500);
    });
    const svg = $("planSetup");
    let drag = null;
    svg.addEventListener("pointerdown", e => {
      const k = e.target.closest(".seeker");
      if (k) { drag = +k.dataset.s; svg.setPointerCapture(e.pointerId); e.preventDefault(); return; }
      const t = e.target.closest(".tbl");
      if (t) { const tb = S.layout.tables[+t.dataset.t]; tb.off = !tb.off; R.save(S.layout); renderEditor(); }
    });
    svg.addEventListener("pointermove", e => {
      if (!drag) return;
      const p = svgToRoom(svg, S.layout, e), k = S.layout.seekers.find(x => x.id === drag);
      k.x = Math.round(p.x * 10) / 10; k.y = Math.round(p.y * 10) / 10;
      renderEditor();
    });
    const end = () => { if (drag) { drag = null; R.save(S.layout); pushLayoutToSim(); } };
    svg.addEventListener("pointerup", end); svg.addEventListener("pointercancel", end);
    $("presetSeg").onclick = e => { const b = e.target.closest("button"); if (!b) return; R.applyPreset(S.layout, b.dataset.preset); R.save(S.layout); renderEditor(); pushLayoutToSim(); };
    $("rcRow").onclick = e => {
      const b = e.target.closest("button[data-rc]"); if (!b) return;
      const [k, d] = b.dataset.rc.split(":"); S.layout[k] = Math.min(10, Math.max(1, S.layout[k] + +d));
      R.applyPreset(S.layout, S.layout.preset); R.save(S.layout); renderEditor(); pushLayoutToSim();
    };
    const size = () => {
      const W = Math.min(40, Math.max(4, +$("roomW").value || S.layout.W)), H = Math.min(40, Math.max(4, +$("roomH").value || S.layout.H));
      const fx = W / S.layout.W, fy = H / S.layout.H;
      S.layout.seekers.forEach(k => { k.x = +(k.x * fx).toFixed(1); k.y = +(k.y * fy).toFixed(1); });
      S.layout.W = W; S.layout.H = H; R.applyPreset(S.layout, S.layout.preset); R.save(S.layout); renderEditor(); pushLayoutToSim();
    };
    $("roomW").onchange = size; $("roomH").onchange = size;
    $("roomInput").oninput = () => { S.layout.name = $("roomInput").value; R.save(S.layout); };
    $("roomInput").value = S.layout.name || "B12";
  }
  function pushLayoutToSim() { if (S.demo && S.link && S.link.setLayout) S.link.setLayout(S.layout); }

  function saveReport() {
    const s = S.session;
    const m = model();
    const rows = ["alert_id,table,second_table,x_m,y_m,radius_m,device,kind,rssi_s1,rssi_s2,rssi_s3,rssi_s4,hits,t_s,outcome"].concat(S.alerts.slice().reverse().map(a => {
      const L = locateAlert(a, m), by = Array.isArray(a.by) ? a.by : [a.rssi, -127, -127, -127];
      return [a.id, S.foundAt[a.id] || (L && L.near[0] ? L.near[0].t.label : ""), L && L.near[1] ? L.near[1].t.label : "", L ? L.x : "", L ? L.y : "", L ? L.r : "",
              a.dev, a.kind, ...by, a.hits, a.t, ["open", "checked_nothing", "phone_found"][a.outcome]].join(",");
    }));
    const found = S.alerts.filter(a => a.outcome === 2).length, none = S.alerts.filter(a => a.outcome === 1).length;
    const summary = `# RubbleSeek exam session\n# room=${s.room} duration_s=${s.elapsed} alerts=${S.alerts.length} found=${found} false_alarms=${none} model_n=${m.n} fitted=${m.fitted}\n# layout=${JSON.stringify(S.layout)}\n`;
    const blob = new Blob([summary + rows.join("\n") + "\n"], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob); a.download = `exam_${s.room || "room"}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
  }

  // ---------------- settings sheet ----------------
  function renderSheet() {
    const st = S.status;
    $("sheetInfo").innerHTML = `<div class="row between"><b>${esc(S.name || "Seeker")}</b><span class="note mono">fw ${esc(st.fw || "?")}</span></div>
      <div class="note mono" style="margin-top:6px">Wi-Fi ${st.w || 0} · BLE ${st.b || 0} · Find My ${st.fm || 0} · LoRa duty ${st.duty || 0}%</div>`;
    document.querySelectorAll("#radioSeg button").forEach(b => b.classList.toggle("on", b.dataset.radio === (st.radio || "shared")));
  }
  const openSheet = o => { $("sheet").classList.toggle("open", o); $("sheetBg").classList.toggle("open", o); if (o) renderSheet(); };

  function renderAll() { renderTelemetry(); renderScan(); renderTrack(); renderFinds(); renderExam(); renderLink(); }

  // ---------------- events ----------------
  function bind() {
    if (isNative) {
      /* native app: Bluetooth always available through the plugin */
    } else if (!("bluetooth" in navigator)) {
      const w = $("bleWarn"); w.classList.remove("hidden");
      w.innerHTML = "This browser has no Web Bluetooth. Use <b>Chrome on Android</b> (or Chrome/Edge on a laptop) to connect a real seeker. The demo works everywhere.";
      $("connectBtn").disabled = true;
    } else if (!window.isSecureContext) {
      const w = $("bleWarn"); w.classList.remove("hidden");
      w.innerHTML = "Web Bluetooth needs a secure page: open the app over <b>https</b> or <b>http://localhost</b> (see docs/BUILD_GUIDE.md).";
    }
    $("connectBtn").onclick = () => connect(false);
    $("demoBtn").onclick = () => connect(true);
    document.querySelectorAll(".modecard").forEach(b => b.onclick = () => setMode(b.dataset.mode));
    document.querySelectorAll(".tab").forEach(t => t.onclick = () => go(t.dataset.go));
    $("devList").onclick = e => { const li = e.target.closest(".dev"); if (li) trackPhone(li.dataset.id); };
    $("trainerBtn").onclick = openTrainer;
    $("guideBtn").onclick = () => { location.href = "guide/index.html?from=app"; };
    const fb = (id, k) => { const b = $(id); b.setAttribute("aria-pressed", String(FEEL[k])); b.onclick = () => { FEEL[k] = !FEEL[k]; b.setAttribute("aria-pressed", String(FEEL[k])); saveFeel(); if (k === "sound" && FEEL.sound) tone(1200, 60); if (k === "haptic") vibrate(20); }; };
    fb("hapticBtn", "haptic"); fb("soundBtn", "sound");
    $("viewSeg").onclick = e => { const b = e.target.closest("button"); if (!b) return; S.view = b.dataset.v; document.querySelectorAll("#viewSeg button").forEach(x => x.classList.toggle("on", x === b)); renderExam(); };
    document.addEventListener("pointerdown", e => {          // material ripple on buttons
      const b = e.target.closest(".btn, .tool, .seg button"); if (!b || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
      const r = b.getBoundingClientRect(), d = Math.max(r.width, r.height), sp = document.createElement("span");
      sp.className = "ripple"; sp.style.cssText = `width:${d}px;height:${d}px;left:${e.clientX - r.left - d / 2}px;top:${e.clientY - r.top - d / 2}px`;
      if (getComputedStyle(b).position === "static") b.style.position = "relative";
      b.style.overflow = "hidden"; b.appendChild(sp); setTimeout(() => sp.remove(), 650);
    });
    $("stopTrackBtn").onclick = async () => { if (S.link) await S.link.write("track", ""); S.hist = []; S.trail = []; go("scan"); };
    $("sweepBtn").onclick = startSweep;
    $("muteBtn").onclick = () => S.link && S.link.write("cmd", S.guide.mute ? "unmute" : "mute");
    $("markBtn").onclick = async () => {
      if (!S.link) return;
      const b = $("markBtn"); b.classList.remove("flash"); void b.offsetWidth; b.classList.add("flash");
      vibrate([40, 60, 90]); tone(1800, 120);
      await S.link.write("cmd", "mark"); toast("Find marked — sending to command post over LoRa");
    };
    $("spotList").onclick = e => { const b = e.target.closest("button[data-spot]"); if (b && S.link) S.link.write("cmd", `spot:${b.dataset.spot}:${b.dataset.st}`); };
    $("startSessionBtn").onclick = async () => {
      const room = ($("roomInput").value || "room").replace(/[^\w-]/g, "").slice(0, 12) || "room";
      S.alerts = [];
      pushLayoutToSim();
      await S.link.write("session", "start:" + room);
      toast("Learning the room…");
    };
    $("alerts").onclick = async e => {
      const v = e.target.closest("button[data-verify]");
      if (v && S.link) { S.verifying = +v.dataset.verify; await S.link.write("cmd", "verify:" + v.dataset.verify); toast("Patrol focused on that seat"); renderVerify(); window.scrollTo({ top: 0, behavior: "smooth" }); return; }
      const b = e.target.closest("button[data-alert]"); if (!b || !S.link) return;
      const id = +b.dataset.alert;
      if (b.dataset.seat) {                       // confirmed position: the system learns this room
        const a = S.alerts.find(x => x.id === id);
        if (a && Array.isArray(a.by)) { R.learn(S.layout, b.dataset.seat, a.by); R.save(S.layout); }
        S.foundAt[id] = b.dataset.seat;
        toast(`Learned: this signal pattern = ${b.dataset.seat}`);
      }
      if (S.verifying === id) { S.verifying = 0; S.link.write("cmd", "verify:0"); }
      S.link.write("alertact", `${id}:${b.dataset.out}`);
    };
    $("endSessionBtn").onclick = async () => { await S.link.write("session", "stop"); saveReport(); toast("Session ended — report saved"); go("learn"); };
    $("menuBtn").onclick = () => openSheet(true);
    $("sheetBg").onclick = () => openSheet(false);
    $("radioSeg").onclick = e => { const b = e.target.closest("button"); if (b && S.link) { S.link.write("cmd", "radio:" + b.dataset.radio); toast("Radio: " + b.textContent); } };
    $("tagBtn").onclick = () => { const v = $("tagInput").value.trim().replace(/[^\w-]/g, "_"); if (v && S.link) { S.link.write("cmd", "exp:" + v); toast("Marker written: " + v); $("tagInput").value = ""; } };
    $("switchModeBtn").onclick = () => { openSheet(false); go("mode"); };
    $("disconnectBtn").onclick = () => { openSheet(false); S.link && S.link.disconnect(); S.link = null; S.mode = null; renderLink(); go("pair"); };
    $("simCloser").onclick = () => { S.link.setWalk && S.link.setWalk(1); simButtons("simCloser"); };
    $("simAway").onclick = () => { S.link.setWalk && S.link.setWalk(-1); simButtons("simAway"); };
    $("simAuto").onclick = () => { S.link.setAuto && S.link.setAuto(true); simButtons("simAuto"); };
    simButtons("simAuto");
    bindEditor();
    setInterval(() => { if (S.screen === "scan") renderRadar(); }, 1000);
  }
  async function trackPhone(id) {
    if (!S.link) return;
    await S.link.write("track", id);
    S.hist = []; S.trail = []; S.streak = 0;
    vibrate(20);
    toast(`Tracking phone ${id}`);
    go("track");
  }

  // Field trainer: full-screen 3D game (app/trainer/trainer.js), loaded only when opened.
  async function openTrainer() {
    const host = document.createElement("div"); host.className = "layer"; host.innerHTML = `<div class="layer-loading">Loading field trainer…</div>`;
    document.body.appendChild(host);
    if (FX.hero) { FX.hero.st.visible = false; FX.hero.st.kick(); }
    const done = () => { host.remove(); if (FX.hero) { FX.hero.st.visible = true; FX.hero.st.kick(); } };
    try {
      const m = await import("./trainer/trainer.js");
      host.innerHTML = "";
      await m.openTrainer(host, { onExit: r => { done(); if (r && r.found) toast(`Training: ${r.found}/${r.total} found · ${r.score} pts`); } });
    } catch (e) { done(); toast("Trainer unavailable: " + (e.message || e)); }
  }
  function simButtons(on) { ["simCloser", "simAway", "simAuto"].forEach(id => $(id).classList.toggle("on", id === on)); }

  // Allow ?demo&screen=track for screenshots and quick demos.
  async function autostart() {
    const q = new URLSearchParams(location.search);
    if (!q.has("demo")) return;
    await connect(true);
    const mode = q.get("mode"); if (mode) await setMode(mode);
    const screen = q.get("screen");
    if (screen === "track" || screen === "finds") {
      await new Promise(r => setTimeout(r, 1500));
      await S.link.write("track", "A");
    }
    if (screen === "finds") { for (let i = 0; i < 3; i++) { await new Promise(r => setTimeout(r, 2500)); await S.link.write("cmd", "mark"); } await S.link.write("cmd", "spot:1:1"); }
    if (screen === "check") { await S.link.write("session", "start:B12"); }
    if (screen) go(screen === "check" ? "learn" : screen);
  }

  if (!isNative && "serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
  window.RSApp = { go, toast, S };
  bind();
  autostart();
})();
