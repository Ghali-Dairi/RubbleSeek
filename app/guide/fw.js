// Simulated S5 seeker firmware for the guide. Strings, order and numbers follow firmware/seeker/main.cpp (setup, handleCommand,
// handleButton, markFind, pinsCheck, printStatus), selftest.cpp, guidance.cpp and include/config.h.
import { Gfx, renderOled, displayMessage, FW } from "./oled.js";

export const C = {
  RSSI_MAP_MIN: -95, RSSI_MAP_MAX: -40, BUZZ_MIN_HZ: 400, BUZZ_MAX_HZ: 2000, RSSI_AT_1M: -50, N_LO: 2.0, N_HI: 3.5,
  TREND_WINDOW_MS: 5000, TREND_THRESHOLD_DB: 2.0, BUTTON_LONG_MS: 1500, DEBOUNCE_MS: 50,
  LORA_FREQ_MHZ: "433.175", LORA_SF: 9, LORA_TX_DBM: 10, SEEKER_ID: 5,
};

// guidance.cpp
export function proximityLevel(rssi) {
  const v = Math.trunc((rssi - C.RSSI_MAP_MIN) * 100 / (C.RSSI_MAP_MAX - C.RSSI_MAP_MIN));
  return Math.max(0, Math.min(100, v));
}
export function distanceRange(rssi) {
  const loss = C.RSSI_AT_1M - rssi;
  let dmax = Math.pow(10, loss / (10 * C.N_LO)), dmin = Math.pow(10, loss / (10 * C.N_HI));
  if (dmin < 0.1) dmin = 0.1; if (dmax < dmin) dmax = dmin; if (dmax > 99) dmax = 99;
  return { dmin, dmax };
}
export const beepHz = level => C.BUZZ_MIN_HZ + Math.trunc((C.BUZZ_MAX_HZ - C.BUZZ_MIN_HZ) * level / 100);
export const beepPeriod = level => 900 - level * 7;

export class Seeker {
  constructor(hooks) {
    this.h = hooks;                     // { line(text, cls), frame(px, on), led(on), beep(hz, ms), state() }
    this.g = new Gfx();
    this.faults = new Set();
    this.powered = false; this.ready = false;
    this.muted = false; this.audible = false;
    this.timers = []; this.loopTimer = null; this.guideTimer = null;
    this.reset();
  }
  reset() {
    this.screen = "off"; this.state = "scan"; this.spot = 0; this.foundUntil = 0; this.foundMsg = "";
    this.track = null; this.samples = []; this.lastBeep = 0; this.bootAt = 0; this.ledOn = false; this.selfBlink = false;
    this.phones = [{ id: "A", rssi: -63 }, { id: "B", rssi: -77 }, { id: "C", rssi: -86 }];
    this.heard = 0; this.passkey = 100000 + Math.floor(Math.random() * 900000);
    this.wifi = 0; this.ble = 0; this.txCount = 0; this.ackCount = 0;
  }
  has(f) { return this.faults.has(f); }
  get loraOk() { return !this.has("lora_miso") && !this.has("lora_vcc") && !this.has("sd_blocks"); }
  get sdOk() { return !this.has("sd_missing"); }
  get i2cOk() { return !this.has("i2c_swap"); }
  get gpsOk() { return !this.has("gps_uncrossed"); }
  get buttonStuck() { return this.has("button_legs"); }
  gpsChars() { return this.gpsOk && this.powered ? Math.round((performance.now() - this.bootAt) * 0.47) : 0; }

  after(ms, fn) { const t = setTimeout(() => { this.timers = this.timers.filter(x => x !== t); fn(); }, ms); this.timers.push(t); }
  clear() { this.timers.forEach(clearTimeout); this.timers = []; clearInterval(this.loopTimer); clearTimeout(this.guideTimer); this.loopTimer = null; this.guideTimer = null; }
  out(text, cls) { this.h.line(text, cls); }

  // ---------------------------------------------------------------- power
  powerOn(instant = false) {
    this.clear(); this.reset();
    this.powered = true; this.ready = false; this.bootAt = performance.now();
    this.h.led(false); this.h.frame(null, false); this.h.state();
    const L = this.loraOk, S = this.sdOk, I = this.i2cOk;
    const seq = [
      [300, () => { this.out(""); this.out(`RubbleSeek seeker ${FW} (seeker id ${C.SEEKER_ID})`); }],
      [1150, () => this.out(`IMU (MPU-6050): ${I ? "ok, heading + steps" : "missing"}`)],
      [20, () => { this.out(`display: ${I ? "oled" : "none found"}`); if (I) { this.screen = "boot"; this.draw(); } }],
      [260, () => this.out(`SD card: ${S ? "ok" : "not found (logging to SD disabled)"}`, S ? "" : "bad")],
      [120, () => this.out(`LoRa: ${L ? "ok" : "missing"} (${C.LORA_FREQ_MHZ} MHz SF${C.LORA_SF} ${C.LORA_TX_DBM} dBm)`, L ? "" : "bad")],
      [240, () => this.out(`GATT advertising as RubbleSeek-S${C.SEEKER_ID}, passkey ${String(this.passkey).padStart(6, "0")} (auth required)`)],
      [60, () => this.out("radio mode: shared")],
      [80, () => this.selfTest(true, () => {
        this.out("Commands: h s x d | p r f | t <tag> | k <id> | k | m | u <spot> <0-2> | radio shared|wifi|ble | ch <0|1|6|11> | mute | unmute | sweep | exam start <room> | exam stop | mode rescue|exam | id <1-9> | oled on|off | btn | btn long | pins | bridge on|off (exam base lines for the gateway)", "sys");
        this.ready = true; this.screen = "scan"; this.startLoop(); this.h.state();
      })],
    ];
    if (instant) { seq.forEach(([, fn]) => fn()); return; }
    let t = 0; for (const [d, fn] of seq) { t += d; this.after(t, fn); }
  }
  powerOff() {
    this.clear(); this.powered = false; this.ready = false; this.screen = "off"; this.audible = false;
    this.h.led(false); this.h.frame(null, false); this.h.state();
  }

  // ---------------------------------------------------------------- loop(): UI every 250 ms, heartbeat LED
  startLoop() {
    const t0 = performance.now();
    this.loopTimer = setInterval(() => {
      const now = performance.now();
      // phones appear one by one as the radios hear them
      const up = (now - t0) / 1000;
      this.heard = up < 2.5 ? 0 : up < 5 ? 1 : up < 8 ? 2 : 3;
      this.wifi += Math.round(Math.random() * 3); this.ble += Math.round(4 + Math.random() * 8);
      for (const p of this.phones) p.rssi += (Math.random() - 0.5) * 1.2;
      if (this.state === "found" && now >= this.foundUntil) this.state = this.track ? "track" : "scan";
      if (!this.selfBlink) { this.ledOn = Math.floor(now / 500) % 2 === 1; this.h.led(this.ledOn); }
      this.draw();
    }, 250);
    this.guideTask();
  }

  model() {
    const best = this.heard ? [...this.phones.slice(0, this.heard)].sort((a, b) => b.rssi - a.rssi)[0] : null;
    const m = { screen: this.state, gpsQ: 0, lora: this.loraOk, radio: "S", devices: this.heard, naive: this.heard ? this.heard * 2 + 1 : 0,
      bestId: best ? best.id : "", bestRssi: best ? Math.round(best.rssi) : 0, findMy: 0 };
    if (this.state === "track" && this.track) {
      const r = Math.round(this.track.rssi), dr = distanceRange(r);
      Object.assign(m, { trackId: this.track.id, rssi: r, trend: this.trend(), dmin: dr.dmin, dmax: dr.dmax, level: proximityLevel(r), muted: this.muted, lost: false });
    }
    if (this.state === "found") Object.assign(m, { spot: this.spot, foundMsg: this.foundMsg });
    return m;
  }
  draw() {
    if (!this.powered || !this.i2cOk) { this.h.frame(null, false); return; }
    if (this.screen === "boot") displayMessage(this.g, "RubbleSeek " + FW, "starting...");
    else renderOled(this.g, this.model());
    this.h.frame(this.g.px, true);
  }

  // ---------------------------------------------------------------- guidance.cpp: 4 Hz samples, two 5 s windows, beep cadence
  trend() {
    const now = performance.now(); let a = 0, b = 0, na = 0, nb = 0;
    for (const s of this.samples) {
      const age = now - s.t;
      if (age <= C.TREND_WINDOW_MS) { a += s.v; na++; } else if (age <= 2 * C.TREND_WINDOW_MS) { b += s.v; nb++; }
    }
    if (na < 4 || nb < 4) return 0;
    const d = a / na - b / nb;
    return d > C.TREND_THRESHOLD_DB ? 1 : (d < -C.TREND_THRESHOLD_DB ? -1 : 0);
  }
  guideTask() {
    let beeped = false;
    if (this.state === "track" && this.track) {
      const now = performance.now(), r = Math.round(this.track.rssi);
      this.samples.push({ t: now, v: r });
      if (this.samples.length > 40) this.samples.shift();          // N_SAMPLES = 2 * 5000 / 250
      const level = proximityLevel(r);
      if (!this.muted && now - this.lastBeep >= beepPeriod(level)) {
        this.lastBeep = now;
        if (this.audible) this.h.beep(beepHz(level), 60, "guide");
        beeped = true;
      }
    }
    this.guideTimer = setTimeout(() => this.guideTask(), 250 + (beeped ? 60 : 0));
  }

  // ---------------------------------------------------------------- selftest.cpp
  selfTest(verbose, done) {
    const I = this.i2cOk, L = this.loraOk, S = this.sdOk;
    this.after(40, () => this.out("[selftest] I2C devices:" + (I ? " 0x3C 0x68" : "")));
    this.after(180, () => {
      this.selfBlink = true; this.h.led(true); this.h.beep(1500, 120, "selftest");
      this.after(120, () => {
        this.selfBlink = false; this.h.led(false);
        const chars = this.gpsChars();
        this.out(`SELFTEST display=${I ? "OK" : "MISSING"}(${I ? "oled" : "none"}) mpu=${I ? "OK" : "MISSING"} sd=${S ? "OK" : "MISSING"} ` +
          `lora=${L ? "OK" : "MISSING"} gps_chars=${chars} gps_fix=no sats=0 button=${this.buttonStuck ? "pressed" : "released"}`,
          I && L && S && chars > 0 && !this.buttonStuck ? "ok" : "bad");
        if (verbose && chars === 0) this.out("[selftest] GPS: no characters yet. Check GPS TX -> GPIO16, 3.3-5V power, 9600 baud.", "warn");
        if (verbose) this.out("[selftest] GPS: no fix yet. Go outside or near a window; first fix can take 1-5 min.", "warn");
        if (verbose && S && !L) this.out("[selftest] LoRa missing while SD works: your SD module may block MISO. See BUILD_GUIDE 'SPI sharing'.", "warn");
        if (done) done();
      });
    });
  }

  // ---------------------------------------------------------------- main.cpp handleCommand()
  command(raw) {
    const line = raw.trim();
    if (!line) return;
    this.out("> " + line, "me");
    if (!this.powered) { this.out("(no answer: the seeker is off)", "sys"); return; }
    if (!this.ready) { this.out("(still booting...)", "sys"); return; }
    if (line === "x") this.selfTest(true);
    else if (line === "pins") this.pins();
    else if (line === "s") this.status();
    else if (line === "h") this.out("Commands: h s x d | p r f | t <tag> | k <id> | k | m | u <spot> <0-2> | radio shared|wifi|ble | ch <0|1|6|11> | mute | unmute | sweep | exam start <room> | exam stop | mode rescue|exam | id <1-9> | oled on|off | btn | btn long | pins | bridge on|off (exam base lines for the gateway)");
    else if (line === "d") this.devicesTable();
    else if (line === "mute") { this.muted = true; this.out("muted"); }
    else if (line === "unmute") { this.muted = false; this.out("unmuted"); }
    else if (line === "m" || line === "mark") this.markFind();
    else if (line === "k") { this.track = null; this.state = "scan"; this.out("tracking stopped"); }
    else if (line.startsWith("k ")) { const id = line.slice(2, 5); const p = this.phones.find(q => q.id === id); this.track = p || { id, rssi: -90 }; this.samples = []; this.state = "track"; this.out(`tracking ${id}`); }
    else if (line === "btn" || line === "btn long") this.release(line === "btn long" ? C.BUTTON_LONG_MS : 100, true);
    else if (line.startsWith("id ")) {
      const id = parseInt(line.slice(3), 10);
      if (!(id >= 1 && id <= 9)) { this.out("id must be 1..9 (1 lead, 2-4 corners, 5 handheld)"); return; }
      this.out(`seeker id saved: S${id}. Restarting...`); this.after(300, () => this.powerOn());
    }
    else if (line === "sweep") this.out("sweep: heading zeroed, turn slowly 360 deg holding the seeker against your chest");
    else if (line.startsWith("t ")) this.out(`marker written: ${line.slice(2)}`);
    else if (line === "oled on") this.out("oled mirror on");
    else if (line === "oled off") this.out("oled mirror off");
    else this.out("unknown command, type h");
    this.h.state();
  }
  pins() {
    const miso = this.has("sd_blocks") ? "HIGH" : "floating";
    const dio0 = this.has("lora_vcc") ? "floating" : "LOW";
    this.out("PINS check (floating = nothing connected there, or that module has no power)");
    this.after(30, () => this.out(`PINS spi miso_g19=${miso}   (both chips deselected: expect floating; HIGH/LOW = a module holds the bus)`, miso === "floating" ? "" : "bad"));
    this.after(60, () => this.out(`PINS lora dio0_g26=${dio0}   (expect LOW when the LoRa module is powered and wired)`, dio0 === "LOW" ? "" : "bad"));
  }
  status() {
    const S = this.sdOk, rows = S ? this.wifi : 0;
    this.out(`STATUS fw=${FW} session=b0007 mode=rescue state=${this.state} radio=shared sd=${S ? "ok" : "none"} logging=on wifi_probes=${this.wifi} ` +
      `ble_adv=${this.ble} findmy=0 rows_wifi=${rows} rows_ble=${S ? this.ble : 0} dropped=0 bytes=${S ? (this.wifi + this.ble) * 61 : 0} devices=${this.heard} ` +
      `naive=${this.heard ? this.heard * 2 + 1 : 0} ch=6 gps_q=0 sats=0 lora=${this.loraOk ? "ok" : "missing"} tx=${this.txCount} ack=${this.ackCount} duty_pct=${(this.txCount * 0.0058).toFixed(2)} ` +
      `display=${this.i2cOk ? "oled" : "none"} gatt=idle heap=148720`);
  }
  devicesTable() {
    const n = this.heard;
    this.out(`DEVICES fingerprinted=${n} naive_addrs=${n ? n * 2 + 1 : 0}`);
    this.phones.slice(0, n).forEach((p, i) => {
      const r = Math.round(p.rssi), src = i === 1 ? "-B" : "WB";
      this.out(`  ${p.id.padEnd(3)} src=${src} rssi=${String(r).padStart(4)} raw=${String(r - 2).padStart(4)} addrs=${String(i + 2).padStart(3)} hits=${String(180 - i * 50).padStart(6)} age=${i}s`);
    });
  }

  // ---------------------------------------------------------------- MARK button: the ISR records edges, the loop decides short/long
  press() {
    if (!this.powered || this.buttonStuck) return false;   // stuck LOW: no edge, no interrupt
    this.downAt = performance.now(); return true;
  }
  release(heldMs, virtual = false) {
    if (!virtual) { if (!this.downAt || this.buttonStuck) return; heldMs = performance.now() - this.downAt; this.downAt = 0; }
    if (!this.ready) return;
    heldMs = Math.max(heldMs, C.DEBOUNCE_MS + 10);        // a mouse click can be shorter than a finger press
    const isLong = heldMs >= C.BUTTON_LONG_MS;
    if (this.state === "scan") this.trackClosest();
    else if (this.state === "track") {
      if (isLong) { this.track = null; this.state = "scan"; this.out("tracking stopped (long press)"); }
      else this.markFind();
    }
    this.h.state();
  }
  trackClosest() {
    if (!this.heard) { this.out("no device heard yet"); return; }
    const best = [...this.phones.slice(0, this.heard)].sort((a, b) => b.rssi - a.rssi)[0];
    this.track = best; this.samples = []; this.state = "track";
    this.out(`tracking ${best.id} (${Math.round(best.rssi)} dBm)`);
  }
  markFind() {
    const rssi = this.track ? Math.round(this.track.rssi) : (this.heard ? Math.round(this.phones[0].rssi) : -127);
    const phones = this.phones.slice(0, this.heard).filter(p => p.rssi > -85).length;
    this.spot += 1; const spot = this.spot;
    this.state = "found"; this.foundUntil = performance.now() + 4000;
    this.foundMsg = "LoRa: sending...";
    this.h.beep(2400, 150, "mark");
    this.out(`FIND spot=${spot} rssi=${rssi} phones=${phones} (sending over LoRa)`);
    if (this.loraOk) {
      const rtt = 380 + Math.round(Math.random() * 260);
      this.after(rtt, () => {
        this.txCount++; this.ackCount++;
        this.out(`LORA tx spot=${spot} type=1 try=1 ack=yes rtt_ms=${rtt} duty_pct=${(this.txCount * 0.0058).toFixed(2)}`, "ok");
        if (this.spot === spot && this.state === "found") this.foundMsg = "LoRa: ACK received";
      });
    }
    this.renderNow();
  }
  renderNow() {
    if (!this.powered || !this.i2cOk) return;
    renderOled(this.g, this.model()); this.h.frame(this.g.px, true);
  }
}
