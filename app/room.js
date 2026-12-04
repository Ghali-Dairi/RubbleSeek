/* RubbleSeek exam rooms: modular layouts + locating a phone between seekers.
   - A layout is a room (metres), free-standing tables and 2-4 seekers at measured positions.
   - Self-calibration: seekers hear each other's beacons at KNOWN distances -> fit the room's path-loss exponent n.
   - Locating: RSSI_i = P0 - 10 n log10(d_i). Each phone's P0 (TX power + antenna + body) is unknown, so it is
     solved per candidate point (least squares, closed form); a 0.2 m grid search gives the best point,
     an uncertainty radius (points whose error is within the noise budget) and the nearest table. */
(function () {
  "use strict";
  const KEY = "rubbleseek.layout.v1";
  const SENS = -95;              // below this a seeker hears nothing
  const SIGMA = 4;               // dB, typical RSSI shadowing indoors

  function table(x, y, label, w = 1.2, d = 0.6, row = 0, col = 0) { return { x: +x.toFixed(2), y: +y.toFixed(2), w, d, label, off: false, row, col }; }
  // Human name of a seat: "Row 2 · Column 3" for grids, the label otherwise.
  function seatName(t) { return t.row && t.col ? `Row ${t.row} · Column ${t.col}` : t.label; }

  // ---------- presets (all editable afterwards) ----------
  const PRESETS = {
    grid(W, H, rows, cols) {
      const t = [], mx = 1.0, top = 1.6, bottom = 0.8;
      for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
        const x = mx + (W - 2 * mx) * (cols === 1 ? 0.5 : c / (cols - 1));
        const y = top + (H - top - bottom) * (rows === 1 ? 0.5 : r / (rows - 1));
        t.push(table(x, y, `R${r + 1}·T${c + 1}`, 1.2, 0.6, r + 1, c + 1));
      }
      return t;
    },
    lecture(W, H, rows, cols) {           // long benches, two aisles
      const t = [], top = 1.8, bottom = 0.8, seg = Math.max(2, cols);
      for (let r = 0; r < rows; r++) for (let c = 0; c < seg; c++) {
        const block = c < seg / 2 ? 0 : 1;
        const x = 1.0 + (W - 2.0) * (c + block * 0.6) / (seg - 1 + 0.6);
        const y = top + (H - top - bottom) * (rows === 1 ? 0.5 : r / (rows - 1));
        t.push(table(x, y, `R${r + 1}·S${c + 1}`, 0.9, 0.5, r + 1, c + 1));
      }
      return t;
    },
    ushape(W, H) {                        // tables along three walls, proctor in the middle
      const t = []; let i = 1;
      for (let x = 1.4; x <= W - 1.4 + 1e-6; x += Math.max(1.4, (W - 2.8) / 5)) t.push(table(x, 1.6, `U${i++}`));
      for (let y = 2.8; y <= H - 1.0 + 1e-6; y += Math.max(1.3, (H - 3.8) / 4)) { t.push(table(0.9, y, `U${i++}`, 0.6, 1.2)); t.push(table(W - 0.9, y, `U${i++}`, 0.6, 1.2)); }
      return t;
    },
    clusters(W, H) {                      // islands of 4 tables
      const t = []; let g = 1;
      const cx = [W * 0.27, W * 0.73], cy = [H * 0.38, H * 0.78];
      for (const y of cy) for (const x of cx) {
        [[-0.65, -0.35], [0.65, -0.35], [-0.65, 0.35], [0.65, 0.35]].forEach(([dx, dy], k) => t.push(table(x + dx, y + dy, `G${g}·${k + 1}`)));
        g++;
      }
      return t;
    },
  };

  function defaultLayout() {
    const W = 10, H = 8;
    return { name: "B12", W, H, preset: "grid", rows: 4, cols: 5, tables: PRESETS.grid(W, H, 4, 5),
             seekers: [{ id: 1, x: 0.3, y: 0.3 }, { id: 2, x: W - 0.3, y: 0.3 }, { id: 3, x: 0.3, y: H - 0.3 }, { id: 4, x: W - 0.3, y: H - 0.3 }] };
  }
  function load() { try { const l = JSON.parse(localStorage.getItem(KEY)); if (l && l.tables && l.seekers) return l; } catch (_) {} return defaultLayout(); }
  function save(l) { try { localStorage.setItem(KEY, JSON.stringify(l)); } catch (_) {} }
  function applyPreset(l, preset) {
    l.preset = preset;
    l.tables = PRESETS[preset](l.W, l.H, l.rows, l.cols);
    l.fp = {}; l.learn = {};                    // new tables -> old fingerprints no longer apply
    // keep seekers inside the room
    l.seekers.forEach(s => { s.x = Math.min(l.W, Math.max(0, s.x)); s.y = Math.min(l.H, Math.max(0, s.y)); });
    return l;
  }

  // ---------- self-calibration from seeker-to-seeker links ----------
  // links: [[listenerId, beaconId, rssi], ...]; returns {n, p0, used}
  function calibrate(layout, links) {
    const pos = id => layout.seekers.find(s => s.id === id);
    const pts = (links || []).map(([a, b, r]) => {
      const A = pos(a), B = pos(b);
      if (!A || !B || r <= -120) return null;
      const d = Math.hypot(A.x - B.x, A.y - B.y);
      return d > 0.5 ? [Math.log10(d), r] : null;
    }).filter(Boolean);
    if (pts.length < 3) return { n: 2.5, p0: -50, used: pts.length, fitted: false };
    const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length, my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    let sxx = 0, sxy = 0;
    pts.forEach(([x, y]) => { sxx += (x - mx) ** 2; sxy += (x - mx) * (y - my); });
    if (sxx < 1e-3) return { n: 2.5, p0: my, used: pts.length, fitted: false };
    const slope = sxy / sxx;                       // = -10 n
    const nFit = Math.min(4.5, Math.max(1.6, -slope / 10));
    // Seekers in the corners give similar distances, so the slope alone is noisy. Blend with the indoor prior
    // (n = 2.6 ± 0.4) weighted by how informative this geometry is: var(n_fit) = sigma^2 / (100 * Sxx).
    const vPrior = 0.4 * 0.4, vFit = (3 * 3) / (100 * sxx);
    const n = (2.6 / vPrior + nFit / vFit) / (1 / vPrior + 1 / vFit);
    const sd = Math.sqrt(1 / (1 / vPrior + 1 / vFit));
    return { n: +n.toFixed(2), sd: +sd.toFixed(2), nFit: +nFit.toFixed(2), p0: +(my + 10 * n * mx).toFixed(1), used: pts.length, fitted: true };
  }

  // ---------- locate one device from its RSSI vector ----------
  // by: [rssi at S1..S4], -127 = not heard. Returns null if fewer than 2 seekers heard it.
  function locate(layout, by, model) {
    const n = model.n;
    const S = layout.seekers.map(s => ({ ...s, r: by[s.id - 1] })).filter(s => s.r !== undefined);
    const heard = S.filter(s => s.r > -127), silent = S.filter(s => s.r <= -127);
    if (heard.length < 2) return heard.length === 1 ? { x: heard[0].x, y: heard[0].y, r: 2.5, onlyNear: heard[0].id } : null;
    const step = 0.2, cand = [];
    let best = { cost: Infinity };
    for (let x = 0.1; x <= layout.W - 0.1 + 1e-9; x += step) for (let y = 0.1; y <= layout.H - 0.1 + 1e-9; y += step) {
      const g = heard.map(s => 10 * n * Math.log10(Math.max(0.3, Math.hypot(x - s.x, y - s.y))));
      const p0 = heard.reduce((a, s, i) => a + s.r + g[i], 0) / heard.length;      // best TX level for this point
      let cost = heard.reduce((a, s, i) => a + (s.r - (p0 - g[i])) ** 2, 0);
      silent.forEach(s => {                                                         // "not heard" is information too
        const pred = p0 - 10 * n * Math.log10(Math.max(0.3, Math.hypot(x - s.x, y - s.y)));
        if (pred > SENS) cost += (pred - SENS) ** 2;
      });
      cand.push([x, y, cost]);
      if (cost < best.cost) best = { x, y, cost };
    }
    // uncertainty: points that explain the data within the noise budget
    const budget = best.cost + 2 * SIGMA * SIGMA;
    let r2 = 0, k = 0;
    cand.forEach(([x, y, c]) => { if (c <= budget) { r2 += (x - best.x) ** 2 + (y - best.y) ** 2; k++; } });
    const r = Math.max(0.4, Math.sqrt(r2 / Math.max(1, k)) * 1.6);
    return { x: +best.x.toFixed(2), y: +best.y.toFixed(2), r: +r.toFixed(2), heard: heard.length };
  }

  // Phones sit at tables: rank the tables themselves by how well each explains the RSSI vector
  // (the layout acts as a prior). Small search around each table covers bags and pockets (±0.4 m).
  function rankTables(layout, by, model) {
    const n = model.n;
    const S = layout.seekers.map(s => ({ ...s, r: by[s.id - 1] })).filter(s => s.r !== undefined);
    const heard = S.filter(s => s.r > -127), silent = S.filter(s => s.r <= -127);
    if (heard.length < 2) return [];
    const costAt = (x, y) => {
      const g = heard.map(s => 10 * n * Math.log10(Math.max(0.3, Math.hypot(x - s.x, y - s.y))));
      const p0 = heard.reduce((a, s, i) => a + s.r + g[i], 0) / heard.length;
      let c = heard.reduce((a, s, i) => a + (s.r - (p0 - g[i])) ** 2, 0);
      silent.forEach(s => { const pred = p0 - 10 * n * Math.log10(Math.max(0.3, Math.hypot(x - s.x, y - s.y))); if (pred > SENS) c += (pred - SENS) ** 2; });
      return c;
    };
    const fps = layout.fp || {};
    const ranked = layout.tables.filter(t => !t.off).map(t => {
      // calibration fingerprint + vectors learned from confirmed finds ("phone found at this table")
      const samples = [fps[t.label]].concat((layout.learn || {})[t.label] || []).filter(Boolean);
      let fpBest = Infinity;
      for (const f of samples) {
        // Fingerprint: what the seekers heard when the calibration beacon sat at this table. It already contains
        // this room's shadowing. Remove the phone's unknown TX offset (mean difference), then compare.
        const idx = [0, 1, 2, 3].filter(q => by[q] > -127 && f[q] > -127);
        if (idx.length >= 2) {
          const off = idx.reduce((a, q) => a + by[q] - f[q], 0) / idx.length;
          let c = idx.reduce((a, q) => a + (by[q] - f[q] - off) ** 2, 0);
          [0, 1, 2, 3].forEach(q => { if ((by[q] > -127) !== (f[q] > -127)) c += 25; });   // heard here but not there
          fpBest = Math.min(fpBest, c);
        }
      }
      if (fpBest < Infinity) return { t, cost: fpBest, fp: true };
      let c = Infinity;
      for (const dx of [-0.4, 0, 0.4]) for (const dy of [-0.3, 0, 0.3]) c = Math.min(c, costAt(t.x + dx, t.y + dy));
      return { t, cost: c, fp: false };
    }).sort((a, b) => a.cost - b.cost);
    // confidence: softmax over costs with the noise model (cost ~ chi-square scaled by sigma^2)
    const w = ranked.map(r => Math.exp(-(r.cost - ranked[0].cost) / (2 * SIGMA * SIGMA)));
    const sum = w.reduce((a, b) => a + b, 0);
    ranked.forEach((r, i) => { r.p = w[i] / sum; });
    return ranked;
  }

  // Distance below which two tables count as neighbours, from this layout's own spacing.
  function neighbourDist(layout, t) {
    let nn = Infinity;
    layout.tables.forEach(o => { if (o !== t && !o.off) nn = Math.min(nn, Math.hypot(o.x - t.x, o.y - t.y)); });
    return nn * 1.15;
  }

  function nearestTables(layout, p) {
    if (!p) return [];
    return layout.tables.filter(t => !t.off)
      .map(t => ({ t, d: Math.hypot(t.x - p.x, t.y - p.y) }))
      .sort((a, b) => a.d - b.d).slice(0, 2);
  }

  // Confirmed find: keep the alert's RSSI vector as an extra fingerprint of that table (max 5 per table).
  function learn(layout, label, by) {
    layout.learn = layout.learn || {};
    const l = (layout.learn[label] = layout.learn[label] || []);
    l.push(by.slice(0, 4)); if (l.length > 5) l.shift();
  }
  window.RSRoom = { seatName, learn, load, save, defaultLayout, applyPreset, calibrate, locate, rankTables, neighbourDist, nearestTables, PRESETS };
})();
