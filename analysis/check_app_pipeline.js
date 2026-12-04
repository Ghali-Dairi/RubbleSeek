/* Headless check of the APP's exam pipeline: app/sim.js (seekers + calibration beacon + alerts) -> app/room.js.
   Same code paths as the phone: fingerprints recorded from the session "tag" vector (median), then rankTables. */
const fs = require("fs"), path = require("path"), vm = require("vm");
const win = {};
const ctx = { window: win, localStorage: { getItem: () => null, setItem: () => {} }, Math, JSON, console, setTimeout, setInterval, clearInterval, Date };
vm.createContext(ctx);
for (const f of ["room.js", "sim.js"]) vm.runInContext(fs.readFileSync(path.join(__dirname, "../app", f), "utf8"), ctx);
const R = win.RSRoom, sim = new win.SimSeeker();
const L = R.defaultLayout(); R.applyPreset(L, "grid");
sim.setLayout(L);
sim.sessionCmd("start:B12");
// calibration: 3 tag readings per table, median (what the app does)
for (const t of L.tables) {
  sim.setCalibTable(t.label);
  const s = [0, 1, 2].map(() => sim.tagVector());
  L.fp[t.label] = [0, 1, 2, 3].map(q => { const v = s.map(x => x[q]).filter(r => r > -127).sort((a, b) => a - b); return v.length >= 2 ? v[1] : -127; });
}
sim.setCalibTable(null);
sim.session.state = "active";
let n = 0, exact = 0, adj = 0;
for (let i = 0; i < 3000 && n < 600; i++) {
  sim.alerts = []; sim.tickExam();
  const a = sim.alerts[0]; if (!a) continue;
  n++;
  const rk = R.rankTables(L, a.by, R.calibrate(L, sim.session.links));
  const truth = L.tables.find(t => t.label === a.truth);
  if (rk[0].t.label === a.truth) exact++;
  if (Math.hypot(rk[0].t.x - truth.x, rk[0].t.y - truth.y) <= R.neighbourDist(L, truth)) adj++;
}
console.log(`app pipeline: ${n} alerts, exact table ${Math.round(100 * exact / n)}%, within one table ${Math.round(100 * adj / n)}%`);
