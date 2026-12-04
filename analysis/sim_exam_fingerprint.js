/* Does per-table fingerprint calibration (beacon carried to each table before the exam) beat the path-loss model?
   Truth model: RSSI = P0_phone - 10 n log10(d) + S[table][seeker] (static shadowing, sigma_s) + noise (sigma_d).
   Run: node analysis/sim_exam_fingerprint.js */
const fs = require("fs"), path = require("path"), vm = require("vm");
const ctx = { window: {}, localStorage: { getItem: () => null, setItem: () => {} }, Math, JSON, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "../app/room.js"), "utf8"), ctx);
const R = ctx.window.RSRoom;
let seed = 7; const rnd = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
const gauss = () => { let u = 0, v = 0; while (!u) u = rnd(); while (!v) v = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };

function run({ preset = "grid", rows = 4, cols = 5, sigS = 3, sigD = 2, n = 2.7, trials = 800, fpSeconds = 8, seekers = 4, layoutMod }) {
  const L = R.defaultLayout(); L.rows = rows; L.cols = cols; R.applyPreset(L, preset);
  if (layoutMod) layoutMod(L);
  L.seekers = L.seekers.slice(0, seekers);
  const T = L.tables.filter(t => !t.off), K = L.seekers;
  const shadow = T.map(() => K.map(() => gauss() * sigS));
  const ideal = (p0, ti, k, dx = 0, dy = 0) => p0 - 10 * n * Math.log10(Math.max(0.3, Math.hypot(T[ti].x + dx - k.x, T[ti].y + dy - k.y))) + shadow[ti][K.indexOf(k)];
  // fingerprints: beacon (ESP32-CAM, P0 -52) held at each table, averaged over fpSeconds (~3 adverts/s)
  const fp = T.map((t, ti) => [1, 2, 3, 4].map(id => { const k = K.find(z => z.id === id); return k ? ideal(-52, ti, k) + gauss() * sigD / Math.sqrt(fpSeconds * 3) : -127; }));
  const m = { n: 2.6 };
  let model = 0, modelAdj = 0, fpExact = 0, fpAdj = 0;
  for (let i = 0; i < trials; i++) {
    const ti = Math.floor(rnd() * T.length), p0 = -45 - rnd() * 13, dx = gauss() * 0.25, dy = gauss() * 0.2;
    const by = [1, 2, 3, 4].map(id => { const k = K.find(z => z.id === id); if (!k) return -127; const r = Math.round(ideal(p0, ti, k, dx, dy) + gauss() * sigD); return r > -95 ? r : -127; });
    const nd = R.neighbourDist(L, T[ti]);
    const rk = R.rankTables(L, by, m);
    if (rk[0] && rk[0].t === T[ti]) model++;
    if (rk[0] && Math.hypot(rk[0].t.x - T[ti].x, rk[0].t.y - T[ti].y) <= nd) modelAdj++;
    // fingerprint match with the phone's unknown TX offset removed (mean difference over heard seekers)
    let best = -1, bestC = Infinity;
    fp.forEach((f, j) => {
      const idx = by.map((r, q) => r > -127 && f[q] > -127 ? q : -1).filter(q => q >= 0);
      if (idx.length < 2) return;
      const off = idx.reduce((a, q) => a + by[q] - f[q], 0) / idx.length;
      const c = idx.reduce((a, q) => a + (by[q] - f[q] - off) ** 2, 0);
      if (c < bestC) { bestC = c; best = j; }
    });
    if (best === ti) fpExact++;
    if (best >= 0 && Math.hypot(T[best].x - T[ti].x, T[best].y - T[ti].y) <= nd) fpAdj++;
  }
  const pc = x => Math.round(100 * x / trials);
  return { tables: T.length, model_exact: pc(model), model_1table: pc(modelAdj), fingerprint_exact: pc(fpExact), fingerprint_1table: pc(fpAdj) };
}
const tri = L => { L.seekers = [{ id: 1, x: 0.3, y: 0.3 }, { id: 2, x: L.W - 0.3, y: 0.3 }, { id: 3, x: L.W / 2, y: L.H - 0.3 }]; };
const cases = [
  ["3 seekers (2 front corners + back middle), 4x5 grid", { seekers: 3, layoutMod: tri }],
  ["3 seekers, U-shape", { seekers: 3, preset: "ushape", layoutMod: tri }],
  ["3 seekers, islands", { seekers: 3, preset: "clusters", layoutMod: tri }],
  ["4x5 grid, static 3 dB + dynamic 2 dB", {}],
  ["4x5 grid, harsher: static 4 dB + dynamic 3 dB", { sigS: 4, sigD: 3 }],
  ["6x6 dense lecture", { preset: "lecture", rows: 6, cols: 6 }],
  ["U-shape", { preset: "ushape" }],
  ["islands of 4", { preset: "clusters" }],
];
const out = cases.map(([s, c]) => ({ scenario: s, ...run(c) }));
console.table(out);
fs.writeFileSync(path.join(__dirname, "sim_exam_fingerprint_results.json"), JSON.stringify(out, null, 2));
