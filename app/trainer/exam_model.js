// Exam-room model for the Field Trainer. Nothing new here: it is the project's own exam code, copied so the trainer
// stays one ES-module bundle (the originals are classic scripts / Node-RED functions):
//   - grid layout, calibrate(), locate(), rankTables()  <- app/room.js (RSRoom), unchanged maths
//   - rssiAt() (indoor n = 2.7), shadowing per (table, seeker), seeker-to-seeker links  <- app/sim.js (exam part)
//   - thresholds  <- include/config.h (EXAM_*, VERIFY_AREA_RSSI) and nodered/hmi/functions/exam.js (burst = 20 frames / 20 s)
//   - locating modes for 4 / 3 / 2 / 1 live seekers and the re-layout after a seeker fails  <- exam.js (MODES, LAYOUTS)
// Room coordinates: x along the board wall (0..W), y away from the board (0..H), metres.

export const EXAM = {
  BASELINE_S: 300,          // EXAM_BASELINE_S: 5 min learning (the game plays it fast-forward)
  ALERT_MIN_HITS: 3,        // EXAM_ALERT_MIN_HITS
  ALERT_WINDOW_S: 120,      // EXAM_ALERT_WINDOW_MS
  ALERT_MIN_RSSI: -80,      // EXAM_ALERT_MIN_RSSI (calibrated so the corridor stays below)
  BURST_FRAMES: 20,         // exam.js cfg.burst: >= 20 data frames in 20 s = phone in use
  BURST_WINDOW_S: 20,
  VERIFY_AREA_RSSI: -72,    // VERIFY_AREA_RSSI: hotter/colder starts only this close (~2-4 m)
  STALE_S: 6,               // EXAM_STALE_MS
  SENS: -95,                // room.js: below this a seeker hears nothing
  SIGMA: 4,                 // room.js: dB, indoor shadowing
  N_TRUE: 2.7,              // sim.js: the simulated room's path-loss exponent
};

// ------------------------------------------------------------------ layout (room.js grid preset, defaultLayout)
export function defaultLayout() {
  const W = 10;
  const H = 8;
  const tables = [];
  const mx = 1.0;
  const top = 1.6;
  const bottom = 0.8;
  const rows = 4;
  const cols = 5;
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = mx + ((W - 2 * mx) * c) / (cols - 1);
      const y = top + ((H - top - bottom) * r) / (rows - 1);
      tables.push({x: +x.toFixed(2), y: +y.toFixed(2), w: 1.2, d: 0.6, label: 'ABCD'[r] + (c + 1), off: false, row: r + 1, col: c + 1});
    }
  return {name: 'B12', W, H, tables, seekers: [{id: 1, x: 0.3, y: 0.3}, {id: 2, x: W - 0.3, y: 0.3}, {id: 3, x: 0.3, y: H - 0.3}, {id: 4, x: W - 0.3, y: H - 0.3}]};
}

// ------------------------------------------------------------------ room.js: self-calibration from seeker-to-seeker links
export function calibrate(layout, links) {
  const pos = (id) => layout.seekers.find((s) => s.id === id);
  const pts = (links || []).map(([a, b, r]) => {
    const A = pos(a);
    const B = pos(b);
    if (!A || !B || r <= -120) return null;
    const d = Math.hypot(A.x - B.x, A.y - B.y);
    return d > 0.5 ? [Math.log10(d), r] : null;
  }).filter(Boolean);
  if (pts.length < 3) return {n: 2.5, p0: -50, used: pts.length, fitted: false};
  const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  let sxx = 0;
  let sxy = 0;
  pts.forEach(([x, y]) => {
    sxx += (x - mx) ** 2;
    sxy += (x - mx) * (y - my);
  });
  if (sxx < 1e-3) return {n: 2.5, p0: my, used: pts.length, fitted: false};
  const slope = sxy / sxx;
  const nFit = Math.min(4.5, Math.max(1.6, -slope / 10));
  const vPrior = 0.4 * 0.4;
  const vFit = (3 * 3) / (100 * sxx);
  const n = (2.6 / vPrior + nFit / vFit) / (1 / vPrior + 1 / vFit);
  return {n: +n.toFixed(2), nFit: +nFit.toFixed(2), p0: +(my + 10 * n * mx).toFixed(1), used: pts.length, fitted: true};
}

// ------------------------------------------------------------------ room.js: locate one device from its RSSI vector
export function locate(layout, by, model) {
  const n = model.n;
  const S = layout.seekers.map((s) => ({...s, r: by[s.id - 1]})).filter((s) => s.r !== undefined);
  const heard = S.filter((s) => s.r > -127);
  const silent = S.filter((s) => s.r <= -127);
  if (heard.length < 2) return heard.length === 1 ? {x: heard[0].x, y: heard[0].y, r: 2.5, onlyNear: heard[0].id} : null;
  const step = 0.2;
  const cand = [];
  let best = {cost: Infinity};
  for (let x = 0.1; x <= layout.W - 0.1 + 1e-9; x += step)
    for (let y = 0.1; y <= layout.H - 0.1 + 1e-9; y += step) {
      const g = heard.map((s) => 10 * n * Math.log10(Math.max(0.3, Math.hypot(x - s.x, y - s.y))));
      const p0 = heard.reduce((a, s, i) => a + s.r + g[i], 0) / heard.length;
      let cost = heard.reduce((a, s, i) => a + (s.r - (p0 - g[i])) ** 2, 0);
      silent.forEach((s) => {
        const pred = p0 - 10 * n * Math.log10(Math.max(0.3, Math.hypot(x - s.x, y - s.y)));
        if (pred > EXAM.SENS) cost += (pred - EXAM.SENS) ** 2;
      });
      cand.push([x, y, cost]);
      if (cost < best.cost) best = {x, y, cost};
    }
  const budget = best.cost + 2 * EXAM.SIGMA * EXAM.SIGMA;
  let r2 = 0;
  let k = 0;
  cand.forEach(([x, y, c]) => {
    if (c <= budget) {
      r2 += (x - best.x) ** 2 + (y - best.y) ** 2;
      k++;
    }
  });
  const r = Math.max(0.4, Math.sqrt(r2 / Math.max(1, k)) * 1.6);
  return {x: +best.x.toFixed(2), y: +best.y.toFixed(2), r: +r.toFixed(2), heard: heard.length};
}

// ------------------------------------------------------------------ room.js: rank the tables (model part; no fingerprints in the game)
export function rankTables(layout, by, model) {
  const n = model.n;
  const S = layout.seekers.map((s) => ({...s, r: by[s.id - 1]})).filter((s) => s.r !== undefined);
  const heard = S.filter((s) => s.r > -127);
  const silent = S.filter((s) => s.r <= -127);
  if (heard.length < 2) return [];
  const costAt = (x, y) => {
    const g = heard.map((s) => 10 * n * Math.log10(Math.max(0.3, Math.hypot(x - s.x, y - s.y))));
    const p0 = heard.reduce((a, s, i) => a + s.r + g[i], 0) / heard.length;
    let c = heard.reduce((a, s, i) => a + (s.r - (p0 - g[i])) ** 2, 0);
    silent.forEach((s) => {
      const pred = p0 - 10 * n * Math.log10(Math.max(0.3, Math.hypot(x - s.x, y - s.y)));
      if (pred > EXAM.SENS) c += (pred - EXAM.SENS) ** 2;
    });
    return c;
  };
  const ranked = layout.tables.filter((t) => !t.off).map((t) => {
    let c = Infinity;
    for (const dx of [-0.4, 0, 0.4]) for (const dy of [-0.3, 0, 0.3]) c = Math.min(c, costAt(t.x + dx, t.y + dy));
    return {t, cost: c};
  }).sort((a, b) => a.cost - b.cost);
  const w = ranked.map((r) => Math.exp(-(r.cost - ranked[0].cost) / (2 * EXAM.SIGMA * EXAM.SIGMA)));
  const sum = w.reduce((a, b) => a + b, 0);
  ranked.forEach((r, i) => (r.p = w[i] / sum));
  return ranked;
}

// ------------------------------------------------------------------ sim.js: the simulated room (seeded noise here)
export function createRoomRadio(seed = 7) {
  let s = seed >>> 0 || 1;
  const rnd = () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1e9) / 1e9;
  };
  const gauss = () => Math.sqrt(-2 * Math.log(Math.max(1e-9, rnd()))) * Math.cos(2 * Math.PI * rnd());
  const shadow = {};
  return {
    rnd, gauss,
    // static shadowing per (place, seeker): furniture, walls, bodies (sim.js shadowOf, 3 dB)
    shadowOf(label, id) {
      const k = label + '|' + id;
      if (shadow[k] === undefined) shadow[k] = gauss() * 3;
      return shadow[k];
    },
    // sim.js rssiAt: p0 - 10 * 2.7 * log10(d) + noise
    rssiAt(p0, d, sigma) {
      return Math.round(p0 - 10 * EXAM.N_TRUE * Math.log10(Math.max(0.3, d)) + gauss() * sigma);
    },
    // sim.js links(): every seeker hears the others' beacons (used by calibrate)
    links(layout) {
      const out = [];
      for (const a of layout.seekers) for (const b of layout.seekers) if (a.id !== b.id) {
        const r = this.rssiAt(-52, Math.hypot(a.x - b.x, a.y - b.y), 2);
        if (r > EXAM.SENS) out.push([a.id, b.id, r]);
      }
      return out;
    },
  };
}

// ------------------------------------------------------------------ exam.js: what k live seekers can say, and where they go
export const MODES = {
  4: ['tables', 'Nearest table', '4 seekers: position fitted from 4 signals, nearest table named'],
  3: ['zones', 'Six zones', '3 seekers: too noisy for a single table, 2 × 3 zones'],
  2: ['halves', 'Two halves', '2 seekers: only "which seeker hears it louder": two halves'],
  1: ['presence', 'Presence only', '1 seeker: a new phone is in the room, not where'],
  0: ['blind', 'Blind', 'No seeker alive'],
};
const ZONE6 = ['Front-left', 'Front-middle', 'Front-right', 'Back-left', 'Back-middle', 'Back-right'];
export function zoneName(layout, k, x, y) {
  const mode = MODES[k][0];
  if (mode === 'tables') {
    let bt = layout.tables[0];
    let bd = 1e9;
    for (const t of layout.tables) {
      const d = Math.hypot(t.x - x, t.y - y);
      if (d < bd) {
        bd = d;
        bt = t;
      }
    }
    return {name: 'Desk ' + bt.label, zone: bt.label};
  }
  if (mode === 'zones') {
    const i = (y < layout.H / 2 ? 0 : 3) + Math.min(2, Math.floor(x / (layout.W / 3)));
    return {name: ZONE6[i] + ' zone', zone: ZONE6[i]};
  }
  if (mode === 'halves') return {name: y < layout.H / 2 ? 'Front half' : 'Back half', zone: 'half'};
  return {name: 'In the room', zone: 'room'};
}
/** exam.js LAYOUTS + least-metres assignment: where the live seekers move when one fails. */
export function relayout(layout, liveIds) {
  const W = layout.W;
  const H = layout.H;
  const FL = [0.3, 0.3];
  const FR = [W - 0.3, 0.3];
  const BL = [0.3, H - 0.3];
  const BR = [W - 0.3, H - 0.3];
  const FM = [W / 2, 0.3];
  const BM = [W / 2, H - 0.3];
  const LM = [0.3, H / 2];
  const RM = [W - 0.3, H / 2];
  const LAYOUTS = {4: [[FL, FR, BL, BR]], 3: [[FL, FR, BM], [BL, BR, FM], [FL, BL, RM], [FR, BR, LM]], 2: [[FM, BM], [LM, RM]], 1: [[FM]]};
  const live = layout.seekers.filter((s) => liveIds.includes(s.id));
  const perms = (a) => (a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p])));
  let best = Infinity;
  let plan = [];
  for (const slots of LAYOUTS[live.length] || []) for (const p of perms(live)) {
    const cost = p.reduce((sum, n, i) => sum + Math.hypot(n.x - slots[i][0], n.y - slots[i][1]), 0);
    if (cost < best - 0.01) {
      best = cost;
      plan = p.map((n, i) => ({id: n.id, to: slots[i]}));
    }
  }
  return plan;
}
