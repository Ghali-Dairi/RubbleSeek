/* Monte Carlo evaluation of exam-mode locating (RQ7), using the SAME code as the app (app/room.js).
   Run: node analysis/sim_exam_locating.js
   Model of the truth: log-distance path loss n_true, per-phone TX offset, Gaussian shadowing, -95 dBm sensitivity. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ctx = { window: {}, localStorage: { getItem: () => null, setItem: () => {} }, Math, JSON, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../app/room.js"), "utf8"), ctx);
const R = ctx.window.RSRoom;

let seed = 42; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
const rssi = (p0, d, n, s) => Math.round(p0 - 10 * n * Math.log10(Math.max(0.3, d)) + gauss() * s);

function run({ preset = "grid", rows = 4, cols = 5, seekers = 4, sigma = 3.5, nTrue = 2.7, trials = 600, calibrate = true, layoutMod }) {
  const L = R.defaultLayout(); L.rows = rows; L.cols = cols; R.applyPreset(L, preset);
  if (layoutMod) layoutMod(L);
  L.seekers = L.seekers.slice(0, seekers);
  const links = [];
  for (const a of L.seekers) for (const b of L.seekers) if (a.id !== b.id) links.push([a.id, b.id, rssi(-52, Math.hypot(a.x - b.x, a.y - b.y), nTrue, 2)]);
  const m = calibrate ? R.calibrate(L, links) : { n: 2.5 };
  const tables = L.tables.filter(t => !t.off);
  let exact = 0, adj = 0, located = 0, exactT = 0, adjT = 0; const errs = [];
  for (let i = 0; i < trials; i++) {
    const t = tables[Math.floor(rnd() * tables.length)];
    const px = t.x + gauss() * 0.25, py = t.y + gauss() * 0.2, p0 = -45 - rnd() * 13;
    const by = [1, 2, 3, 4].map(id => { const k = L.seekers.find(z => z.id === id); if (!k) return -127; const r = rssi(p0, Math.hypot(px - k.x, py - k.y), nTrue, sigma); return r > -95 ? r : -127; });
    const loc = R.locate(L, by, m); if (!loc) continue;
    located++;
    const near = R.nearestTables(L, loc);
    errs.push(Math.hypot(loc.x - px, loc.y - py));
    const nd = R.neighbourDist(L, t);
    if (near[0] && near[0].t === t) exact++;
    if (near[0] && Math.hypot(near[0].t.x - t.x, near[0].t.y - t.y) <= nd) adj++;
    const rk = R.rankTables(L, by, m);                         // table-prior method (what the app shows)
    if (rk[0] && rk[0].t === t) exactT++;
    if (rk[0] && Math.hypot(rk[0].t.x - t.x, rk[0].t.y - t.y) <= nd) adjT++;
  }
  errs.sort((a, b) => a - b);
  const q = p => errs[Math.floor(p * (errs.length - 1))];
  return { tables: tables.length, n: m.n, medianErr_m: +q(0.5).toFixed(2), p90Err_m: +q(0.9).toFixed(2),
           snap_exact: Math.round(100 * exact / located), snap_1table: Math.round(100 * adj / located),
           prior_exact: Math.round(100 * exactT / located), prior_1table: Math.round(100 * adjT / located) };
}

const cases = [
  ["4 seekers, corners, 4x5 grid, sigma 3.5 dB", {}],
  ["2 seekers (front corners), 4x5 grid", { seekers: 2 }],
  ["3 seekers, 4x5 grid", { seekers: 3 }],
  ["4 seekers, default n (no self-calibration)", { calibrate: false }],
  ["4 seekers, noisy room sigma 6 dB", { sigma: 6 }],
  ["4 seekers, U-shape", { preset: "ushape" }],
  ["4 seekers, islands", { preset: "clusters" }],
  ["4 seekers, 6x6 dense lecture", { preset: "lecture", rows: 6, cols: 6 }],
  ["4 seekers at wall midpoints (better geometry)", { layoutMod: L => { L.seekers = [{ id: 1, x: L.W / 2, y: 0.3 }, { id: 2, x: L.W - 0.3, y: L.H / 2 }, { id: 3, x: L.W / 2, y: L.H - 0.3 }, { id: 4, x: 0.3, y: L.H / 2 }]; } }],
];
const out = cases.map(([name, cfg]) => ({ scenario: name, ...run(cfg) }));
console.table(out);
fs.writeFileSync(path.join(__dirname, "sim_exam_locating_results.json"), JSON.stringify(out, null, 2));
