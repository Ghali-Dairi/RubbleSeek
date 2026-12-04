// RubbleSeek exam mode: room, radio and the seekers' algorithm, one source for the film, the live page and the score.
// Follows the project design (docs/PROJECT_BRIEF.md §8, docs/SYSTEM_MAP.md, include/config.h, app/room.js):
//   S1 lead (front-left corner, BLE GATT to the proctor's phone), S2 front-right, S3 middle of the back wall,
//   S2/S3 report to S1 over ESP-NOW every second, the handheld S5 is the calibration beacon and the patrol unit.
// Radio: RSSI = P0 - 10 n log10(d) + shadow(table, seeker) + noise, indoor n = 2.7, as in analysis/sim_exam_fingerprint.js.

// ------------------------------------------------------------------ the room (metres; x across, y from the front wall)
export const ROOM = {W: 10, H: 8, name: 'B12'};
export const ROWS = 4;
export const COLS = 5;
export const TABLES = [];
for (let r = 0; r < ROWS; r++)
  for (let c = 0; c < COLS; c++)
    TABLES.push({i: r * COLS + c, r, c, x: 1.4 + c * ((ROOM.W - 2.8) / (COLS - 1)), y: 2.2 + r * ((ROOM.H - 3.2) / (ROWS - 1)), name: 'ABCD'[r] + (c + 1)});
export const SEEKERS = [
  {id: 1, name: 'S1', x: 0.3, y: 0.3, lead: true},
  {id: 2, name: 'S2', x: ROOM.W - 0.3, y: 0.3},
  {id: 3, name: 'S3', x: ROOM.W / 2, y: ROOM.H - 0.3},
];
export const S4 = {id: 4, name: 'S4', x: ROOM.W - 0.3, y: ROOM.H - 0.3};

// ------------------------------------------------------------------ radio constants
export const N_IN = 2.7;               // indoor path-loss exponent (furniture, people)
export const SIG_S = 3;                // static shadowing, dB (desks, bodies, walls): fixed per table x seeker
export const SIG_D = 2;                // dynamic noise, dB (people moving)
export const SENS = -95;
export const BEACON_P0 = -52;          // S5 beacon at 1 m
export const ALERT_MIN_HITS = 3;       // config.h EXAM_ALERT_MIN_HITS
export const ALERT_WINDOW = 120;       // s, EXAM_ALERT_WINDOW_MS
export const ALERT_MIN_RSSI = -80;     // EXAM_ALERT_MIN_RSSI
export const VERIFY_AREA = -72;        // VERIFY_AREA_RSSI: hotter/colder starts this close (~2-3 m)
export const DT = 0.1;

const hash = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const gauss = (n) => Math.sqrt(-2 * Math.log(Math.max(1e-9, hash(n)))) * Math.cos(2 * Math.PI * hash(n + 0.37));
export const shadowAt = (x, y, sid) => SIG_S * gauss(Math.round(x * 4) * 131 + Math.round(y * 4) * 17 + sid * 7919);
export function rssiAt(p0, x, y, s, noiseSeed, h = 0.75) {
  const d = Math.max(0.3, Math.hypot(x - s.x, y - s.y, h - 1.8));
  return p0 - 10 * N_IN * Math.log10(d) + shadowAt(x, y, s.id) + (noiseSeed === null ? 0 : SIG_D * gauss(noiseSeed));
}

// ------------------------------------------------------------------ devices in the room
// kind: 'ap' Wi-Fi access point on the wall, 'proj' projector BLE, 'proctor' proctor's phone (moves with the proctor),
// 'beacon' handheld S5 beacon, 'phone' a student's phone left ON in a bag. p0 = RSSI at 1 m (unknown to the seekers).
export const STATIC_DEVICES = [
  {key: 'ap', label: 'Wi-Fi access point', x: 9.6, y: 4.0, p0: -38, period: 0.1},
  {key: 'proj', label: 'Projector (BLE)', x: 5.0, y: 1.6, p0: -55, period: 0.5},
];

/** Pure positions of the proctor, the handheld and the hidden phone from the script's inputs. */
export function createExam(opts = {}) {
  const seekers = opts.four ? [...SEEKERS, S4] : SEEKERS;
  const st = {
    t: 0, phase: 'idle', baseline: {}, ignored: [], fp: {}, fpN: {}, k: {}, last: {}, hits: {},
    alerts: [], nextAlert: 1, espnow: [], lines: [], allLines: [], beeps: [], allBeeps: [], verify: null, nextBeep: 0,
    sessionSalt: 'k3f2', seekersOnline: seekers.length, vec: null, rank: [], costAvg: {},
  };
  const keyOf = (dev) => dev.key;
  const kal = (sid, key, z) => {
    const id = sid + ':' + key;
    const x = st.k[id];
    if (!x) {
      st.k[id] = {x: z, p: 4};
      return z;
    }
    x.p += 0.05;
    const g = x.p / (x.p + 4);
    x.x += g * (z - x.x);
    x.p *= 1 - g;
    return x.x;
  };
  const line = (s) => {
    st.lines.push({t: st.t, s});
    st.allLines.push({t: st.t, s});
    if (st.lines.length > 40) st.lines.shift();
  };
  const tone = (hz, dur, kind) => {
    st.beeps.push({t: st.t, hz, dur, kind});
    st.allBeeps.push({t: st.t, hz, dur, kind});
    if (st.beeps.length > 40) st.beeps.shift();
  };
  // fingerprint match with the phone's unknown power removed (mean difference over the seekers that heard it)
  function rank(by) {
    const out = [];
    for (const t of TABLES) {
      const f = st.fp[t.i];
      if (!f) continue;
      const idx = by.map((r, q) => (r > -127 && f[q] > -127 ? q : -1)).filter((q) => q >= 0);
      if (idx.length < 2) continue;
      const off = idx.reduce((a, q) => a + by[q] - f[q], 0) / idx.length;
      const c = idx.reduce((a, q) => a + (by[q] - f[q] - off) ** 2, 0);
      out.push({t: t.i, name: t.name, cost: c, off});
    }
    return out.sort((a, b) => a.cost - b.cost);
  }

  return {
    st, seekers, rank,
    /** inp: {phase, proctor:{x,y}, beaconAt (table index while calibrating, or -1), phone: {x,y,on}, action} */
    step(inp) {
      st.t += DT;
      const t = st.t;
      st.phase = inp.phase;
      const devs = [...STATIC_DEVICES];
      devs.push({key: 'proctor', label: "Proctor's phone", x: inp.proctor.x, y: inp.proctor.y, p0: -48, period: 0.7});
      if (inp.beacon) devs.push({key: 'beacon', label: 'Handheld S5 beacon', x: inp.beacon.x, y: inp.beacon.y, p0: BEACON_P0, period: 0.33, h: 0.9});
      if (inp.phone && inp.phone.on) devs.push({key: 'phone', label: 'Phone in a bag', x: inp.phone.x, y: inp.phone.y, p0: -50, period: 0.5, h: 0.35});
      // ---- frames heard by each fixed seeker
      const frames = [];
      for (const d of devs) {
        const n0 = Math.floor((t - DT) / d.period);
        const n1 = Math.floor(t / d.period);
        if (n1 === n0) continue;
        for (const s of seekers) {
          const r = Math.round(rssiAt(d.p0, d.x, d.y, s, n1 * 3.1 + s.id * 101 + d.key.length * 7, d.h ?? 1.2));
          if (r < SENS) continue;
          const sm = kal(s.id, keyOf(d), r);
          st.last[s.id + ':' + d.key] = t;
          frames.push({s: s.id, key: d.key, r, sm});
        }
        if (st.phase === 'learning' && !st.baseline[d.key] && d.key !== 'beacon') {
          st.baseline[d.key] = true;
          st.ignored.push(d.label);
          line(`BASE ignore ${d.key === 'proctor' ? 'proctor phone' : d.key} (${st.ignored.length})`);
        }
        if (st.phase === 'calibrating' && d.key === 'beacon' && inp.beaconTable >= 0) {
          // average the beacon's RSSI at each seeker while it sits on the table
          const f = st.fp[inp.beaconTable] || seekers.map(() => -127);
          const nN = st.fpN[inp.beaconTable] || 0;
          seekers.forEach((s, q) => {
            const r = rssiAt(d.p0, d.x, d.y, s, n1 * 5.3 + s.id * 17, d.h);
            f[q] = nN ? f[q] + (r - f[q]) / (nN + 1) : r;
          });
          st.fp[inp.beaconTable] = f;
          st.fpN[inp.beaconTable] = nN + 1;
        }
        if (st.phase === 'exam' && d.key === 'phone') {
          const best = Math.max(...seekers.map((s) => (st.k[s.id + ':phone'] ? st.k[s.id + ':phone'].x : -127)));
          if (best >= ALERT_MIN_RSSI) st.hits.phone = [...(st.hits.phone || []).filter((x) => t - x < ALERT_WINDOW), t];
        }
      }
      // ---- side seekers -> lead over ESP-NOW, once per second
      if (Math.floor(t) !== Math.floor(t - DT)) {
        for (const s of seekers.filter((x) => !x.lead)) {
          const r = st.k[s.id + ':phone'] && t - (st.last[s.id + ':phone'] ?? -99) < 6 ? Math.round(st.k[s.id + ':phone'].x) : -127;
          st.espnow.push({t, from: s.name, s: `${s.name}→S1 ${st.sessionSalt}:${r}`});
          if (st.espnow.length > 12) st.espnow.shift();
        }
      }
      // ---- the RSSI vector of the phone and the presence alert
      const vec = seekers.map((s) => (st.k[s.id + ':phone'] && t - (st.last[s.id + ':phone'] ?? -99) < 6 ? Math.round(st.k[s.id + ':phone'].x) : -127));
      st.vec = vec.some((r) => r > -127) ? vec : null;
      // costs averaged over time (EMA, ~5 s): the estimate does not flicker with every frame
      if (st.vec) for (const r of rank(st.vec)) st.costAvg[r.t] = st.costAvg[r.t] === undefined ? r.cost : st.costAvg[r.t] + 0.02 * (r.cost - st.costAvg[r.t]);
      st.rank = st.vec ? Object.entries(st.costAvg).map(([i, c]) => ({t: +i, name: TABLES[i].name, cost: c})).sort((a, b) => a.cost - b.cost) : [];
      if (st.phase === 'exam' && (st.hits.phone || []).length >= ALERT_MIN_HITS && !st.alerts.find((a) => a.key === 'phone')) {
        const top = st.rank[0];
        const a = {id: st.nextAlert++, key: 'phone', dev: st.sessionSalt, by: [...vec], t: Math.round(t), seat: top ? top.name : '?', rank: st.rank.slice(0, 3).map((x) => x.name), outcome: 0};
        st.alerts.push(a);
        line(`ALERT #${a.id} new device ${a.dev} by=[${vec.join(',')}] seat≈${a.seat}`);
        tone(1500, 0.12, 'chime');
      }
      // keep the alert's estimate fresh while it is open
      for (const a of st.alerts) if (a.outcome === 0 && st.rank[0]) {
        a.seat = st.rank[0].name;
        a.rank = st.rank.slice(0, 3).map((x) => x.name);
        a.by = [...vec];
      }
      // ---- verify at the desk: the handheld follows the phone, hotter/colder once inside the area
      if (inp.verify && inp.phone && inp.phone.on) {
        const r = Math.round(rssiAt(-50, inp.phone.x, inp.phone.y, {id: 5, x: inp.proctor.x + 0.35, y: inp.proctor.y}, Math.floor(t * 4) * 9.7, 0.6));
        const prev = st.verify ? st.verify.sm : r;
        const sm = prev + 0.35 * (r - prev);
        const inArea = sm >= VERIFY_AREA;
        const level = Math.round(Math.min(100, Math.max(0, ((sm + 95) * 100) / 55)));
        const hist = [...(st.verify ? st.verify.hist : []), [t, sm]].filter(([x]) => t - x <= 10);
        const a5 = hist.filter(([x]) => t - x <= 5).map((h) => h[1]);
        const b5 = hist.filter(([x]) => t - x > 5).map((h) => h[1]);
        const avg = (v) => v.reduce((p, q) => p + q, 0) / v.length;
        const trend = a5.length < 4 || b5.length < 4 ? 0 : avg(a5) - avg(b5) > 2 ? 1 : avg(a5) - avg(b5) < -2 ? -1 : 0;
        st.verify = {sm, raw: r, inArea, level, trend, hist};
        if (inArea && t >= st.nextBeep) {
          tone(400 + 16 * level, 0.06, 'guide');
          st.nextBeep = t + (900 - 7 * level) / 1000;
        }
      } else st.verify = null;
      // ---- the proctor closes the alert (ground truth for RQ7)
      if (inp.action === 'found' || inp.action === 'none') {
        const a = st.alerts.find((x) => x.outcome === 0);
        if (a) {
          a.outcome = inp.action === 'found' ? 2 : 1;
          line(`ACTION #${a.id} ${inp.action === 'found' ? 'phone found' : 'checked, nothing'}`);
          tone(inp.action === 'found' ? 1800 : 900, 0.25, 'close');
        }
      }
      return {
        t, phase: st.phase, devs: devs.map((d) => ({...d})), frames, vec: st.vec, rank: st.rank.slice(0, 20),
        fp: JSON.parse(JSON.stringify(st.fp)), fpDone: Object.keys(st.fp).length, ignored: [...st.ignored],
        alerts: st.alerts.map((a) => ({...a})), verify: st.verify ? {...st.verify, hist: undefined} : null,
        proctor: {...inp.proctor}, beacon: inp.beacon ? {...inp.beacon} : null, beaconTable: inp.beaconTable ?? -1,
        phone: inp.phone ? {...inp.phone} : null, hits: (st.hits.phone || []).length, seekers: seekers.map((s) => ({...s})),
      };
    },
  };
}

/** The proctor app's alert JSON (GATT Alerts characteristic, docs/PROJECT_BRIEF.md §8). */
export const alertJson = (a) => `{"id":${a.id},"kind":"presence","seat":"${a.seat}","by":[${a.by.join(',')}],"t":"${a.t}s"}`;
