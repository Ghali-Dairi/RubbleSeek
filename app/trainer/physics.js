// RubbleSeek physics + firmware pipeline: the Field Trainer's copy of explainer/shared/physics.js.
// Copied unchanged in its constants and formulas (link budget, rubble loss per material with porosity, multipath,
// frame timing, Kalman Q/R, proximity, buzzer, trend, distance range, sensitivity, team-phone level). The only change is
// additive: the pile is now a parameter (a site can hold several piles, see "Field Trainer additions" at the end), and
// budget()/rubblePath()/multipath() are the default-pile case of budgetAt()/rubblePathIn()/multipathAt(), so the
// explainer's numbers are reproduced exactly (checked by the trainer's test: same output for the same inputs).
// If the model changes, change explainer/shared/physics.js and copy it here again.
// Units: metres, seconds, dBm. No three.js here.
//
// Signal chain for one radio frame sent by the buried phone and heard by the seeker:
//   RSSI = P_tx - L_body + G_rx - PL_air(d) - L_rubble(path inside the pile) + F_multipath + noise
// then exactly what firmware/course/main.cpp does: Kalman filter, proximity, buzzer, trend, distance range,
// the S / D / T serial lines, and what Node-RED does with them (victim rule, team list, ALERT back).

// ------------------------------------------------------------------ constants (physics)
export const C0 = 299792458;            // speed of light, m/s
export const FREQ = 2.437e9;            // Wi-Fi channel 6 / BLE is 2.402-2.480 GHz: same band
export const LAMBDA = C0 / FREQ;        // 0.1230 m
export const PL1M = 20 * Math.log10((4 * Math.PI * 1) / LAMBDA); // free-space loss at 1 m: 40.2 dB
export const N_AIR = 2.2;               // path-loss exponent near the ground (2 = free space)
export const TX_BLE = 4;                // phone BLE advertising power, dBm
export const TX_WIFI = 12;              // phone Wi-Fi probe request power, dBm
export const L_BODY = 16;               // body, pocket and antenna orientation, dB
export const G_RX = 0;                  // ESP32 PCB antenna, dBi
export const SENS = -97;                // ESP32 receiver sensitivity, dBm (frames below are not heard)
export const POROSITY = 0.6;            // rubble is ~40 % voids: only 60 % of the path crosses solid material

// Typical attenuation at 2.4 GHz per 10 cm of solid material (orders of magnitude from building-loss studies;
// RQ1 of the project measures the real values on Moroccan materials).
export const MATERIALS = [
  {key: 'wood', name: 'Wood / furniture', short: 'WOOD', db10: 1.5, color: '#a8794e'},
  {key: 'earth', name: 'Earth brick (pisé)', short: 'EARTH BRICK', db10: 3.0, color: '#c79a66'},
  {key: 'block', name: 'Concrete block', short: 'CONCRETE BLOCK', db10: 5.0, color: '#9ea3a6'},
  {key: 'stone', name: 'Stone', short: 'STONE', db10: 6.0, color: '#b3ab9c'},
  {key: 'rc', name: 'Reinforced concrete', short: 'REINF. CONCRETE', db10: 9.0, color: '#7f8589'},
];
export const matByKey = Object.fromEntries(MATERIALS.map((m) => [m.key, m]));
// Trainer: the tutorial phone lies in the open (no rubble at all)
export const OPEN_AIR = {key: 'air', name: 'Open air', short: 'OPEN AIR', db10: 0, color: '#8a8f92'};
matByKey.air = OPEN_AIR;

// ------------------------------------------------------------------ firmware constants (include/config.h)
export const FW = {
  KALMAN_Q: 0.05, KALMAN_R: 4.0, TREND_WINDOW: 5, TREND_DB: 2.0,
  RSSI_MIN: -95, RSSI_MAX: -40, BUZZ_MIN: 400, BUZZ_MAX: 2000,
  RSSI_1M: -50, N_LO: 2.0, N_HI: 3.5, THRESH: -85,
};
export const ALERT_LEVEL = -70;         // Node-RED rule default
export const CLOUD_DELAY = 0.84;
export const TEAM_RSSI = -60;           // "Ignore team phones" keeps only phones this strong (carried by the team)        // ESP32 -> gateway -> broker -> Node-RED -> back: 835 ms measured in TP5

// ------------------------------------------------------------------ the site
export const PILE = {rx: 3.2, rz: 2.6, h: 1.55};       // collapsed house: half-ellipsoid of rubble
export const pileTop = (x, z) => {
  const q = 1 - (x / PILE.rx) ** 2 - (z / PILE.rz) ** 2;
  return q > 0 ? PILE.h * Math.sqrt(q) : 0;
};
export const phonePos = (depth) => {
  const x = 0.35, z = -0.15;
  return [x, Math.max(0.08, pileTop(x, z) - depth), z];
};
// scatterers: big slabs and the ground; each adds a reflected path (multipath)
export const SCATTER = [
  [-4.5, 0.3, 2.6, 0.38], [-2.2, 1.6, -2.9, 0.32], [3.9, 0.5, 1.8, 0.3], [-7.5, 2.2, -1.2, 0.25],
];

// the rescuer's walk: a curve towards the pile and up onto it (seeker held 1.05 m above the feet)
const WALK = [[-15.5, 4.2], [-12, 3.4], [-9, 2.2], [-6.5, 1.2], [-4.2, 0.6], [-2.4, 0.25], [-1.0, 0.05], [-0.05, -0.1]];
const seg = [];
let WALK_LEN = 0;
for (let i = 1; i < WALK.length; i++) {
  const l = Math.hypot(WALK[i][0] - WALK[i - 1][0], WALK[i][1] - WALK[i - 1][1]);
  seg.push(l);
  WALK_LEN += l;
}
export {WALK_LEN};
/** Feet position after walking s metres along the path, and the heading. */
export function walkAt(s) {
  let u = Math.min(Math.max(s, 0), WALK_LEN);
  let i = 0;
  while (i < seg.length - 1 && u > seg[i]) u -= seg[i++];
  const k = Math.min(1, u / seg[i]);
  const [x0, z0] = WALK[i];
  const [x1, z1] = WALK[i + 1];
  const x = x0 + (x1 - x0) * k;
  const z = z0 + (z1 - z0) * k;
  return {x, z, y: pileTop(x, z), head: Math.atan2(z1 - z0, x1 - x0)};
}
export const seekerAt = (s) => {
  const w = walkAt(s);
  return [w.x + 0.32 * Math.cos(w.head), w.y + 1.05, w.z + 0.32 * Math.sin(w.head)];
};

// ------------------------------------------------------------------ one frame's link budget
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Length of the straight line phone -> seeker that runs inside the pile (m). */
export function rubblePath(P, S) {
  return rubblePathIn(P, S, DEFAULT_PILE);
}
export function rubblePathIn(P, S, pile) {
  if (!pile) return {len: 0, exitK: 0};
  const N = 160;
  let inside = 0;
  let exit = null;
  for (let i = 0; i < N; i++) {
    const k = (i + 0.5) / N;
    const x = P[0] + (S[0] - P[0]) * k;
    const y = P[1] + (S[1] - P[1]) * k;
    const z = P[2] + (S[2] - P[2]) * k;
    if (y < pile.top(x, z)) {
      inside++;
      exit = k;
    }
  }
  const d = dist(P, S);
  return {len: (inside / N) * d, exitK: exit ?? 0};
}
/** Multipath gain in dB at the seeker: direct ray + rays bounced off the scatterers (coherent sum, real phases). */
export function multipath(P, S) {
  return multipathAt(P, S, SCATTER);
}
export function multipathAt(P, S, scatter) {
  const k = (2 * Math.PI) / LAMBDA;
  const d0 = dist(P, S);
  let re = 1;
  let im = 0;
  for (const [x, y, z, g] of scatter) {
    const dr = dist(P, [x, y, z]) + dist([x, y, z], S);
    const a = (g * d0) / dr;
    re += a * Math.cos(-k * (dr - d0));
    im += a * Math.sin(-k * (dr - d0));
  }
  const gi = -0.3 * (d0 / (d0 + 2 * P[1] * 1.2));             // ground bounce (phase-inverted)
  const dg = Math.hypot(S[0] - P[0], S[1] + P[1], S[2] - P[2]);
  re += gi * Math.cos(-k * (dg - d0));
  im += gi * Math.sin(-k * (dg - d0));
  return Math.max(-18, Math.min(6, 10 * Math.log10(re * re + im * im)));
}
// Points on the pile's surface where the signal can leave the rubble (upper half-ellipsoid, fixed grid).
// (Trainer: built per pile by makePile(); the explainer's single pile is DEFAULT_PILE.)
const airLoss = (d) => (d < 1 ? 20 * Math.log10((4 * Math.PI * Math.max(0.15, d)) / LAMBDA) : PL1M + 10 * N_AIR * Math.log10(d));
export const BEND_DB = 4;               // extra loss when the path bends at the exit (diffraction / scattering)
/**
 * Link budget. The signal does not cross the whole pile: it leaves the rubble where the total loss is lowest
 * (usually through the thinnest cover), then flies through the air. Every surface point is tried; the best wins.
 */
export function budget(P, S, matKey, tx = TX_BLE) {
  return budgetAt(P, S, matKey, tx, DEFAULT_PILE, SCATTER);
}
/** Same link budget for any pile (null = phone in the open) and any set of scatterers. */
export function budgetAt(P, S, matKey, tx, pile, scatter) {
  const m = matByKey[matKey];
  const perM = m.db10 * 10 * POROSITY;
  const dDirect = Math.max(0.15, dist(P, S));
  // the straight line, in case the seeker is close above the phone
  const rp = rubblePathIn(P, S, pile);
  let best = {cost: perM * rp.len + airLoss(dDirect), E: null, matLen: rp.len, air: airLoss(dDirect), d: dDirect};
  if (pile && perM > 0) for (const E of pile.exits) {
    const a = dist(P, E);
    const b = dist(E, S);
    const cos = ((E[0] - P[0]) * (S[0] - E[0]) + (E[1] - P[1]) * (S[1] - E[1]) + (E[2] - P[2]) * (S[2] - E[2])) / (a * b + 1e-9);
    const air = airLoss(a + b);
    const cost = perM * a + air + BEND_DB * (1 - cos) / 2;
    if (cost < best.cost) best = {cost, E, matLen: a, air, d: a + b, bend: BEND_DB * (1 - cos) / 2};
  }
  const mat = perM * best.matLen;
  const fade = multipathAt(P, S, scatter);
  const mean = tx - L_BODY + G_RX - best.air - mat - (best.bend || 0);
  return {d: best.d, direct: dDirect, tx, air: best.air, mat, matLen: best.matLen, exit: best.E, bend: best.bend || 0, fade, mean, rx: mean + fade};
}

// ------------------------------------------------------------------ deterministic noise
const hash = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const gauss = (n) => Math.sqrt(-2 * Math.log(Math.max(1e-9, hash(n)))) * Math.cos(2 * Math.PI * hash(n + 0.37));

// ------------------------------------------------------------------ the firmware + Node-RED pipeline
// Frames: BLE adverts every 0.25 s (heard while the ESP32's scan window is open: half the time),
// Wi-Fi probe bursts every 6 s (3 frames on channels 1/6/11; the seeker sits on one channel at a time).
export const BLE_PERIOD = 0.25;
export const WIFI_PERIOD = 6;
export const DT = 0.05;

export const proximity = (r) => Math.round(Math.min(100, Math.max(0, ((r - FW.RSSI_MIN) * 100) / (FW.RSSI_MAX - FW.RSSI_MIN))));
export const pitchOf = (lvl) => FW.BUZZ_MIN + ((FW.BUZZ_MAX - FW.BUZZ_MIN) * lvl) / 100;
export const periodOf = (lvl) => (900 - lvl * 7) / 1000;
export function distRange(r) {
  const loss = FW.RSSI_1M - r;
  let dmax = 10 ** (loss / (10 * FW.N_LO));
  let dmin = 10 ** (loss / (10 * FW.N_HI));
  dmin = Math.max(0.1, dmin);
  dmax = Math.min(99, Math.max(dmin, dmax));
  return [dmin, dmax];
}

/**
 * A pipeline you step at DT. inputs(t) -> {s (metres walked), mat, depth, press: 'short'|'long'|null,
 * dash: null | {cmd...} (a dashboard click), holdS (rule hold time)}.
 * Every step returns a snapshot; the film stores them, the live page keeps the last ones.
 */
export function createPipeline(opts = {}) {
  const st = {
    t: 0, state: 'SCAN', target: '-', muted: false, spot: 0,
    k: {}, heard: {}, lastHeard: {}, hits: {}, addrs: {}, ids: {}, nextId: 0,
    buf: [], trend: 0, level: 0, dmin: 0, dmax: 0, lost: true, gRssi: -127,
    nextBeep: 0, beeps: [], alarmLeft: 0, alarmNext: 0,
    lines: [], cmds: [], ruleSeen: {}, ruleDone: {}, team: {}, alertId: '', alertUntil: -1,
    msg: '', msgUntil: -1, events: [], lastS: -9, lastD: -9, lastT: -9, lastG: -9, pending: [],
    wifiCount: 0, bleCount: 0, raw: [], frames: [], allBeeps: [], allLines: [],
  };
  // three phones: A = the rescuer's own phone (in the pocket, always strong), B = a phone in a house nearby,
  // V = the victim's phone under the rubble (gets its letter when the seeker first hears it)
  const OTHERS = {
    A: (S) => -44 + 2 * Math.sin(st.t * 0.7),
    B: (S) => -86 + 3 * Math.sin(st.t * 0.31 + 1),
  };
  const idOf = (key) => {
    if (!st.ids[key]) st.ids[key] = String.fromCharCode(65 + st.nextId++);
    return st.ids[key];
  };
  const line = (s) => {
    st.lines.push({t: st.t, s});
    st.allLines.push({t: st.t, s});
  };
  const kalman = (id, z) => {
    let x = st.k[id];
    if (!x) {
      st.k[id] = {x: z, p: FW.KALMAN_R};
      return z;
    }
    x.p += FW.KALMAN_Q;
    const g = x.p / (x.p + FW.KALMAN_R);
    x.x += g * (z - x.x);
    x.p *= 1 - g;
    return x.x;
  };
  const observe = (id, rssi, kind) => {
    const sm = kalman(id, rssi);
    st.lastHeard[id] = st.t;
    st.hits[id] = (st.hits[id] || 0) + 1;
    st.addrs[id] = st.addrs[id] || 1;
    if (kind === 'wifi') st.wifiCount++;
    else st.bleCount++;
    return sm;
  };
  const devices = () =>
    Object.keys(st.k)
      .filter((id) => st.t - st.lastHeard[id] <= 60)
      .map((id) => ({id, rssi: Math.round(st.k[id].x), age: Math.floor(st.t - st.lastHeard[id]), hits: st.hits[id], addrs: st.addrs[id]}))
      .sort((a, b) => b.rssi - a.rssi);
  const tone = (hz, dur, kind) => {
    st.beeps.push({t: st.t, hz, dur, kind});
    st.allBeeps.push({t: st.t, hz, dur, kind});
  };

  function handleCmd(c) {
    // a command arriving at the ESP32 over USB (after the cloud round trip)
    if (c.cmd === 'track') {
      const id = c.id === 'best' ? devices()[0]?.id : c.id;
      if (!id || !st.k[id]) return line(`A,TRACK,ERR,unknown id`);
      startTrack(id);
      line(`A,TRACK,OK,${id}`);
    } else if (c.cmd === 'alert') {
      st.alertId = c.id;
      st.alertUntil = st.t + 8;
      st.alarmLeft = 6;
      st.alarmNext = st.t;
      line(`A,ALERT,OK,${c.id}`);
    } else if (c.cmd === 'mute') {
      st.muted = !!c.on;
      line(`A,MUTE,OK,${c.on ? 'ON' : 'OFF'}`);
    } else if (c.cmd === 'stop') {
      st.state = 'SCAN';
      st.target = '-';
      line('E,STOP');
      line('A,STOP,OK,');
    } else if (c.cmd === 'mark') mark();
  }
  function startTrack(id) {
    st.state = 'TRACK';
    st.target = id;
    st.buf = [];
    st.alertUntil = -1;
    line(`E,TRACK,${id}`);
  }
  function mark() {
    st.spot++;
    const r = st.state === 'TRACK' ? st.gRssi : devices()[0]?.rssi ?? -127;
    const near = devices().filter((d) => d.rssi >= FW.THRESH && d.age < 15).length;
    line(`E,MARK,${st.spot},${st.target},${r},${near}`);
    st.events.push({t: st.t, type: 'mark', spot: st.spot, id: st.target, rssi: r});
    st.msg = `SPOT ${st.spot} MARKED`;
    st.msgUntil = st.t + 3;
    tone(1800, 0.3, 'mark');
    st.nextBeep = st.t + 0.6;
  }
  // Node-RED: the victim rule runs on every D message
  function nodeRed(devs, holdS) {
    const out = [];
    for (const d of devs) {
      if (st.team[d.id]) continue;
      if (d.rssi >= ALERT_LEVEL) {
        if (st.ruleSeen[d.id] === undefined) st.ruleSeen[d.id] = st.t;
      } else if (d.rssi < ALERT_LEVEL - 5) delete st.ruleSeen[d.id];
      if (st.ruleSeen[d.id] !== undefined && st.t - st.ruleSeen[d.id] >= holdS && !st.ruleDone[d.id]) {
        st.ruleDone[d.id] = st.t;
        out.push(d.id);
      }
    }
    for (const id of out) {
      st.events.push({t: st.t, type: 'alert', id});
      st.pending.push({at: st.t + CLOUD_DELAY, c: {cmd: 'alert', id}});
      st.cmds.push({t: st.t, s: `{"cmd":"alert","id":"${id}"}`});
    }
  }

  return {
    st,
    devices,
    step(inp) {
      st.t += DT;
      const t = st.t;
      const P = phonePos(inp.depth);
      const S = seekerAt(inp.s);
      // the other phones (rescuer's own, a neighbour) as one BLE frame per 0.5 s each
      if (t <= DT + 1e-9 || Math.floor(t / 0.5) !== Math.floor((t - DT) / 0.5))
        for (const [key, fn] of Object.entries(OTHERS)) observe(idOf(key), Math.round(fn(S) + 1.2 * gauss(t * 3 + key.charCodeAt(0))), 'ble');
      // ---- radio frames that arrive during this step
      const frames = [];
      const nb = Math.floor(t / BLE_PERIOD) - Math.floor((t - DT) / BLE_PERIOD);
      for (let i = 0; i < nb; i++) frames.push({kind: 'ble', n: Math.floor(t / BLE_PERIOD)});
      const wn = Math.floor(t / WIFI_PERIOD);
      if (wn !== Math.floor((t - DT) / WIFI_PERIOD)) for (let c = 0; c < 3; c++) frames.push({kind: 'wifi', n: wn * 3 + c, ch: [1, 6, 11][c]});
      let bud = budget(P, S, inp.mat, TX_BLE);
      for (const f of frames) {
        const b = budget(P, S, inp.mat, f.kind === 'wifi' ? TX_WIFI : TX_BLE);
        const raw = Math.round(b.rx + 1.6 * gauss(f.n * 7.13 + (f.kind === 'wifi' ? 99 : 0)));
        // heard? BLE: scan window open 50 % of the time; Wi-Fi: the seeker is on that frame's channel (1 in 3)
        const open = f.kind === 'ble' ? hash(f.n * 3.7) < 0.5 : (Math.floor(t / 0.2) % 3) === [1, 6, 11].indexOf(f.ch);
        const heard = open && raw >= SENS;
        st.frames.push({t, kind: f.kind, raw, heard});
        if (heard) {
          const id = idOf('V');
          const sm = observe(id, raw, f.kind);
          st.raw.push({t, raw, sm, kind: f.kind});
        }
      }
      // ---- the button (sensor 2)
      if (inp.press === 'short') {
        line('E,BTN,SHORT');
        if (st.state === 'SCAN') {
          const cand = st.alertId && t < st.alertUntil ? st.alertId : devices()[0]?.id;
          if (cand) startTrack(cand);
        } else mark();
      } else if (inp.press === 'long') {
        line('E,BTN,LONG');
        if (st.state === 'TRACK') {
          st.state = 'SCAN';
          st.target = '-';
          line('E,STOP');
        }
      }
      // ---- dashboard clicks: they go up to Node-RED and come back down after the cloud delay
      if (inp.dash) {
        if (inp.dash.cmd === 'team') {
          // team phones are on the rescuers' bodies: very strong. A buried phone heard far away is not added.
          for (const d of devices()) if (d.age <= 10 && d.rssi >= TEAM_RSSI) st.team[d.id] = true;
        } else {
          st.pending.push({at: t + CLOUD_DELAY, c: inp.dash});
          st.cmds.push({t, s: JSON.stringify(inp.dash)});
        }
      }
      for (const p of st.pending.filter((p) => p.at <= t)) handleCmd(p.c);
      st.pending = st.pending.filter((p) => p.at > t);
      // ---- guidance, 4 Hz (firmware guideLoop)
      if (t - st.lastG >= 0.25 - 1e-9) {
        st.lastG = t;
        if (st.state === 'TRACK') {
          const id = st.target;
          if (st.k[id] && t - st.lastHeard[id] <= 5) {
            const r = Math.round(st.k[id].x);
            st.buf.push([t, r]);
            st.buf = st.buf.filter(([tt]) => t - tt <= 2 * FW.TREND_WINDOW);
            const a = st.buf.filter(([tt]) => t - tt <= FW.TREND_WINDOW).map((x) => x[1]);
            const b = st.buf.filter(([tt]) => t - tt > FW.TREND_WINDOW).map((x) => x[1]);
            const avg = (v) => v.reduce((p, q) => p + q, 0) / v.length;
            st.trend = a.length < 4 || b.length < 4 ? 0 : avg(a) - avg(b) > FW.TREND_DB ? 1 : avg(a) - avg(b) < -FW.TREND_DB ? -1 : 0;
            st.gRssi = r;
            st.level = proximity(r);
            [st.dmin, st.dmax] = distRange(r);
            st.lost = false;
          } else st.lost = true;
        }
      }
      // ---- buzzer (actuator 1)
      if (t >= st.nextBeep) {
        if (st.alarmLeft > 0) {
          st.alarmLeft--;
          tone(2600, 0.09, 'alarm');
          st.nextBeep = t + (st.alarmLeft % 3 ? 0.15 : 0.6);
        } else if (st.state === 'TRACK' && !st.lost && !st.muted) {
          tone(pitchOf(st.level), 0.06, 'guide');
          st.nextBeep = t + periodOf(st.level);
        }
      }
      // ---- serial lines (telemetry) and Node-RED
      const devs = devices();
      if (t - st.lastS >= 1 - 1e-9) {
        st.lastS = t;
        const near = devs.filter((d) => d.rssi >= FW.THRESH && d.age < 15).length;
        line(`S,${Math.floor(t)},${st.state},${st.target},${near},${devs.length},${devs.length + 4},${devs[0]?.id ?? '-'},${devs[0]?.rssi ?? -127},${st.wifiCount},${st.bleCount},0,${st.muted ? 1 : 0},SHARED,${FW.THRESH}`);
      }
      if (t - st.lastD >= 3 - 1e-9) {
        st.lastD = t;
        line(`D,${devs.length},` + devs.map((d) => `${d.id}/${d.id === st.ids.V ? 'WB' : 'B'}/${d.rssi}/${d.age}/${d.hits}/${d.addrs}/0`).join(','));
        nodeRed(devs, inp.holdS ?? 20);
      }
      if (st.state === 'TRACK' && t - st.lastT >= 0.5 - 1e-9) {
        st.lastT = t;
        line(`T,${st.target},${st.lost ? -127 : st.gRssi},${st.trend},${st.level},${st.dmin.toFixed(1)},${st.dmax.toFixed(1)},${st.lost ? 1 : 0}`);
      }
      // keep the logs short
      if (st.lines.length > 60) st.lines.splice(0, st.lines.length - 60);
      if (st.raw.length > 400) st.raw.splice(0, st.raw.length - 400);
      if (st.frames.length > 200) st.frames.splice(0, st.frames.length - 200);
      if (st.beeps.length > 60) st.beeps.splice(0, st.beeps.length - 60);
      if (st.cmds.length > 12) st.cmds.splice(0, st.cmds.length - 12);
      const vid = st.ids.V;
      return {
        t, P, S, bud, s: inp.s, mat: inp.mat, depth: inp.depth,
        state: st.state, target: st.target, muted: st.muted, spot: st.spot,
        vid, vSm: vid && st.k[vid] ? st.k[vid].x : null, vHeard: vid ? st.lastHeard[vid] : -99,
        trend: st.trend, level: st.state === 'TRACK' && !st.lost ? st.level : 0, gRssi: st.gRssi, lost: st.lost,
        dmin: st.dmin, dmax: st.dmax,
        alertId: t < st.alertUntil ? st.alertId : '', msg: t < st.msgUntil ? st.msg : '',
        ruleSeen: {...st.ruleSeen}, ruleDone: {...st.ruleDone}, team: {...st.team}, holdS: inp.holdS ?? 20,
        devs, wifiCount: st.wifiCount, bleCount: st.bleCount,
      };
    },
  };
}

/** The LCD's two lines for a snapshot (same text as lcdRender in the firmware). */
export function lcdLines(sn) {
  const pad = (s) => (s + ' '.repeat(16)).slice(0, 16);
  if (sn.alertId) return [pad(`!! VICTIM? ${sn.alertId}`), pad('press btn: track')];
  if (sn.msg) return [pad('MSG FROM BASE:'), pad(sn.msg)];
  if (sn.state === 'TRACK') {
    if (sn.lost) return [pad(`TRACK ${sn.target}  LOST`), pad('move slowly...')];
    const tr = sn.trend > 0 ? 'HOT' : sn.trend < 0 ? 'COLD' : '=';
    const bars = Math.floor((sn.level * 16) / 100);
    return [pad(`${sn.target} ${sn.gRssi}dB ${tr}${sn.muted ? ' M' : ''}`), '█'.repeat(bars) + '.'.repeat(16 - bars)];
  }
  const near = sn.devs.filter((d) => d.rssi >= FW.THRESH && d.age < 15).length;
  return [pad(`SCAN phones:${near}`), pad(sn.devs.length ? `best ${sn.devs[0].id} ${sn.devs[0].rssi}dB` : 'listening...')];
}

// ================================================================== Field Trainer additions (app/trainer only)
// 1) a pile is a parameter: half-ellipsoid centred at (x, z), radii rx/rz, height h, turned by rot (rad).
//    Its exit grid is the same 15 x 36 grid the explainer uses, so DEFAULT_PILE === the explainer's PILE.
export function makePile({x = 0, z = 0, rx = PILE.rx, rz = PILE.rz, h = PILE.h, rot = 0} = {}) {
  const c = Math.cos(rot);
  const s = Math.sin(rot);
  const pile = {x, z, rx, rz, h, rot, exits: []};
  pile.top = (wx, wz) => {
    const dx = wx - x;
    const dz = wz - z;
    const lx = dx * c + dz * s;
    const lz = -dx * s + dz * c;
    const q = 1 - (lx / rx) ** 2 - (lz / rz) ** 2;
    return q > 0 ? h * Math.sqrt(q) : 0;
  };
  for (let i = 0; i <= 14; i++)
    for (let j = 0; j < 36; j++) {
      const el = (i / 14) * (Math.PI / 2) * 0.98;
      const az = (j / 36) * Math.PI * 2;
      const lx = rx * Math.cos(el) * Math.cos(az);
      const lz = rz * Math.cos(el) * Math.sin(az);
      pile.exits.push([x + lx * c - lz * s, h * Math.sin(el) + 0.01, z + lx * s + lz * c]);
    }
  return pile;
}
export const DEFAULT_PILE = makePile();
export {airLoss};
/** Expected loss of the cover straight above the phone (what the level card shows). */
export const coverLoss = (matKey, depth) => matByKey[matKey].db10 * (depth * 10) * POROSITY;
/** Farthest open-air distance at which a frame still arrives above sensitivity after `extraDb` of loss. */
export function hearRange(extraDb, tx = TX_BLE) {
  const room = tx - L_BODY + G_RX - extraDb - SENS;           // dB left for the air path
  if (room <= PL1M) return Math.max(0.15, (4 * Math.PI * 1) / LAMBDA / 10 ** ((PL1M - room) / 20));
  return 10 ** ((room - PL1M) / (10 * N_AIR));
}

// 2) the seeker with several phones around it: the same frame timing, Kalman, trend, proximity, buzzer and
//    distance range as createPipeline() above (= firmware/course/main.cpp), generalised from one victim phone
//    to a list of phones (victims under rubble, the team's own phones, phones that are switched off).
//    phones: [{key, label, kind: 'victim'|'team'|'own', on, mat, pile, pos: Float64Array(3) | () => [x,y,z],
//              noBle?, noWifi?, rssi?(P, S, kind) for a different propagation model}]
//    step(S) advances DT with the seeker antenna at S (array of 3). No allocations in the per-step path except
//    when a frame is actually heard (a few per second).
export function createSeeker({phones, scatter = []}) {
  const st = {
    t: 0, state: 'SCAN', target: '-', muted: false,
    k: {}, lastHeard: {}, hits: {}, addrs: {}, src: {}, ids: {}, keyOf: {}, nextId: 0, ignored: {},
    buf: [], trend: 0, level: 0, dmin: 0, dmax: 0, lost: true, gRssi: -127,
    nextBeep: 0, beeps: [], lastG: -9, frames: 0, heard: 0, firstHeard: {}, chan: 1, rawQ: [],
  };
  const ph = phones.map((p, i) => ({p, ble: hash(i * 9.1 + 0.3) * BLE_PERIOD, wifi: hash(i * 5.7 + 1.1) * WIFI_PERIOD, seed: i * 101.3}));
  const tmpP = [0, 0, 0];
  const posOf = (p) => {
    if (typeof p.pos === 'function') return p.pos();
    tmpP[0] = p.pos[0];
    tmpP[1] = p.pos[1];
    tmpP[2] = p.pos[2];
    return tmpP;
  };
  const idOf = (key) => {
    if (!st.ids[key]) {
      const id = String.fromCharCode(65 + st.nextId++);
      st.ids[key] = id;
      st.keyOf[id] = key;
    }
    return st.ids[key];
  };
  const kalman = (id, z) => {
    const x = st.k[id];
    if (!x) {
      st.k[id] = {x: z, p: FW.KALMAN_R};
      return z;
    }
    x.p += FW.KALMAN_Q;
    const g = x.p / (x.p + FW.KALMAN_R);
    x.x += g * (z - x.x);
    x.p *= 1 - g;
    return x.x;
  };
  const observe = (p, raw, kind, S) => {
    const id = idOf(p.key);
    kalman(id, raw);
    st.lastHeard[id] = st.t;
    st.hits[id] = (st.hits[id] || 0) + 1;
    // Wi-Fi probes come from a fresh random MAC on every burst (that is what the naive count counts)
    st.addrs[id] = (st.addrs[id] || 1) + (kind === 'wifi' && st.hits[id] % 3 === 0 ? 1 : 0);
    const s = st.src[id] || '';
    if (kind === 'wifi' && !s.includes('W')) st.src[id] = 'W' + s;
    if (kind === 'ble' && !s.includes('B')) st.src[id] = s + 'B';
    if (!st.firstHeard[p.key]) st.firstHeard[p.key] = {t: st.t, S: [S[0], S[1], S[2]], raw, id};
    st.heard++;
    st.rawQ.push({t: st.t, id, raw, kind});                    // drained by the caller (debrief chart)
    if (st.rawQ.length > 64) st.rawQ.shift();
  };
  const devices = (withIgnored = false) =>
    Object.keys(st.k)
      .filter((id) => st.t - st.lastHeard[id] <= 60 && (withIgnored || !st.ignored[id]))
      .map((id) => ({id, key: st.keyOf[id], rssi: Math.round(st.k[id].x), age: Math.floor(st.t - st.lastHeard[id]), hits: st.hits[id], addrs: st.addrs[id], src: st.src[id] || 'B', team: !!st.ignored[id]}))
      .sort((a, b) => b.rssi - a.rssi);
  const tone = (hz, dur, kind) => st.beeps.push({t: st.t, hz, dur, kind});

  function frameRssi(p, P, S, kind, n, extra) {
    // a phone may bring its own propagation (the exam room uses app/sim.js's indoor model, n = 2.7)
    if (p.rssi) return p.rssi(P, S, kind);
    const b = budgetAt(P, S, p.mat || 'air', TX_BLE, p.pile || null, scatter);
    const txGain = kind === 'wifi' ? TX_WIFI - TX_BLE : 0;          // budget is linear in tx: one budget, two radios
    return Math.round(b.rx + txGain + 1.6 * gauss(n * 7.13 + (kind === 'wifi' ? 99 : 0) + extra));
  }
  return {
    st,
    devices,
    idOf: (key) => st.ids[key],
    track(id) {
      if (!st.k[id]) return false;
      st.state = 'TRACK';
      st.target = id;
      st.buf = [];
      st.lost = false;
      st.trend = 0;
      st.gRssi = Math.round(st.k[id].x);                        // show the current value at once
      st.level = proximity(st.gRssi);
      [st.dmin, st.dmax] = distRange(st.gRssi);
      return true;
    },
    stop() {
      st.state = 'SCAN';
      st.target = '-';
    },
    /** "Ignore team phones": phones heard in the last 10 s at >= TEAM_RSSI are carried by the team (Node-RED rule). */
    ignoreTeam() {
      const added = [];
      for (const d of devices()) if (d.age <= 10 && d.rssi >= TEAM_RSSI) {
        st.ignored[d.id] = true;
        added.push(d.id);
      }
      if (st.ignored[st.target]) this.stop();
      return added;
    },
    step(S) {
      st.t += DT;
      const t = st.t;
      // the seeker hops 1 -> 6 -> 11 every 200 ms
      const chIdx = Math.floor(t / 0.2) % 3;
      st.chan = [1, 6, 11][chIdx];
      for (const q of ph) {
        const p = q.p;
        if (!p.on) continue;                                   // switched off, flat, flight mode: nothing to hear
        const tb = t + q.ble;
        const nb = Math.floor(tb / BLE_PERIOD) - Math.floor((tb - DT) / BLE_PERIOD);
        const tw = t + q.wifi;
        const wn = Math.floor(tw / WIFI_PERIOD);
        const burst = wn !== Math.floor((tw - DT) / WIFI_PERIOD);
        if (!nb && !burst) continue;
        const P = posOf(p);
        for (let i = 0; i < nb && !p.noBle; i++) {
          const n = Math.floor(tb / BLE_PERIOD) + q.seed;
          st.frames++;
          if (hash(n * 3.7) >= 0.5) continue;                  // scan window closed (open 50 % of the time)
          const raw = frameRssi(p, P, S, 'ble', n, q.seed);
          if (raw >= SENS) observe(p, raw, 'ble', S);
        }
        if (burst && !p.noWifi)
          for (let c = 0; c < 3; c++) {
            st.frames++;
            if (c !== chIdx) continue;                         // the probe went out on a channel we were not on
            const raw = frameRssi(p, P, S, 'wifi', wn * 3 + c + q.seed, q.seed);
            if (raw >= SENS) observe(p, raw, 'wifi', S);
          }
      }
      // ---- guidance, 4 Hz (firmware guideLoop)
      if (t - st.lastG >= 0.25 - 1e-9) {
        st.lastG = t;
        if (st.state === 'TRACK') {
          const id = st.target;
          if (st.k[id] && t - st.lastHeard[id] <= 5) {
            const r = Math.round(st.k[id].x);
            st.buf.push([t, r]);
            while (st.buf.length && t - st.buf[0][0] > 2 * FW.TREND_WINDOW) st.buf.shift();
            let sa = 0, na = 0, sb = 0, nb2 = 0;
            for (const [tt, v] of st.buf) {
              if (t - tt <= FW.TREND_WINDOW) {
                sa += v;
                na++;
              } else {
                sb += v;
                nb2++;
              }
            }
            const dlt = na >= 4 && nb2 >= 4 ? sa / na - sb / nb2 : 0;
            st.trend = na < 4 || nb2 < 4 ? 0 : dlt > FW.TREND_DB ? 1 : dlt < -FW.TREND_DB ? -1 : 0;
            st.gRssi = r;
            st.level = proximity(r);
            [st.dmin, st.dmax] = distRange(r);
            st.lost = false;
          } else st.lost = true;
        }
      }
      // ---- buzzer: pitch and cadence from the proximity level (firmware mapping)
      if (t >= st.nextBeep && st.state === 'TRACK' && !st.lost && !st.muted) {
        tone(pitchOf(st.level), 0.06, 'guide');
        st.nextBeep = t + periodOf(st.level);
      }
    },
  };
}
