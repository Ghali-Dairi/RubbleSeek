// Debrief drawings: the RSSI-over-time chart of the run and the top-down map (path walked, true phone positions).
// Plain 2D canvas, drawn once at the device pixel ratio.
import {ALERT_LEVEL, SENS} from './physics.js';
import {SITE as SITE0} from './levels.js';

const COL = {ink: '#eef2f3', muted: '#9fabb1', line: '#1d2529', line2: '#2c383d', amber: '#ffb020', hot: '#ff6a3d', cold: '#4aa3ff', ok: '#5fd6a0', ground: '#0a0d0e', surf: '#121719'};
const MONO = '500 11px "IBM Plex Mono", ui-monospace, Menlo, monospace';

function setup(cv) {
  const pr = Math.min(2, window.devicePixelRatio || 1);
  const r = cv.getBoundingClientRect();
  const w = Math.max(200, r.width);
  const h = Math.max(120, r.height);
  cv.width = Math.round(w * pr);
  cv.height = Math.round(h * pr);
  const g = cv.getContext('2d');
  g.setTransform(pr, 0, 0, pr, 0, 0);
  return {g, w, h};
}

/**
 * hist: [{t, r (smoothed RSSI of the tracked phone or null), trend, id}], raws: [{t, raw, id}], marks: [{t, ok}]
 */
export function drawChart(cv, {hist, raws, marks, duration, ref: refLine, light}) {
  const {g, w, h} = setup(cv);
  const C0 = {...COL};
  if (light) Object.assign(COL, {ink: '#161a3a', muted: '#5d6283', line: '#e1e3ef', ok: '#13875a', amber: '#4b3fe0'});
  const L = 44;
  const Rm = 12;
  const T = 14;
  const B = 26;
  const pw = w - L - Rm;
  const ph = h - T - B;
  const y0 = -104;
  const y1 = -40;
  const X = (t) => L + (t / Math.max(1, duration)) * pw;
  const Y = (r) => T + ((y1 - Math.max(y0, Math.min(y1, r))) / (y1 - y0)) * ph;
  g.clearRect(0, 0, w, h);
  // HOT / COLD shading from the firmware trend
  for (let i = 1; i < hist.length; i++) {
    const a = hist[i - 1];
    const b = hist[i];
    if (a.r == null || !a.trend) continue;
    g.fillStyle = a.trend > 0 ? 'rgba(255,106,61,.16)' : 'rgba(74,163,255,.16)';
    g.fillRect(X(a.t), T, Math.max(1, X(b.t) - X(a.t)), ph);
  }
  // grid
  g.font = MONO;
  g.textBaseline = 'middle';
  for (let r = -100; r <= -40; r += 10) {
    g.strokeStyle = COL.line;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(L, Y(r) + 0.5);
    g.lineTo(L + pw, Y(r) + 0.5);
    g.stroke();
    g.fillStyle = COL.muted;
    g.textAlign = 'right';
    g.fillText(String(r), L - 6, Y(r));
  }
  g.textAlign = 'center';
  g.textBaseline = 'top';
  const step = duration > 240 ? 60 : duration > 90 ? 30 : duration > 40 ? 15 : 5;
  for (let t = 0; t <= duration; t += step) {
    g.fillStyle = COL.muted;
    g.fillText(`${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`, X(t), T + ph + 8);
  }
  // reference levels
  const ref = (r, label, col, left) => {
    g.strokeStyle = col;
    g.setLineDash([5, 4]);
    g.beginPath();
    g.moveTo(L, Y(r));
    g.lineTo(L + pw, Y(r));
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = col;
    const below = r < -90;
    g.textAlign = left ? 'left' : 'right';
    g.textBaseline = below ? 'top' : 'bottom';
    g.fillText(label, left ? L + 4 : L + pw - 4, below ? Y(r) + 3 : Y(r) - 3);
  };
  if (refLine) ref(refLine.level, refLine.label, light ? "#4b3fe0" : COL.amber, true);
  else ref(ALERT_LEVEL, `ALERT ${ALERT_LEVEL} dBm (Node-RED victim rule)`, COL.amber, true);
  ref(SENS, `SENSITIVITY ${SENS} dBm`, '#6b787e', true);
  // raw frames heard from the tracked phone
  g.fillStyle = 'rgba(238,242,243,.35)';
  for (const p of raws) g.fillRect(X(p.t) - 1, Y(p.raw) - 1, 2, 2);
  // smoothed RSSI (Kalman), one colour per tracked phone segment
  g.lineWidth = 2;
  g.lineJoin = 'round';
  let open = false;
  g.strokeStyle = COL.ink;
  g.beginPath();
  for (let i = 0; i < hist.length; i++) {
    const s = hist[i];
    if (s.r == null) {
      open = false;
      continue;
    }
    if (!open || (i && hist[i - 1].id !== s.id)) g.moveTo(X(s.t), Y(s.r));
    else g.lineTo(X(s.t), Y(s.r));
    open = true;
  }
  g.stroke();
  // marks
  for (const m of marks) {
    g.strokeStyle = m.ok ? COL.ok : COL.amber;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(X(m.t), T);
    g.lineTo(X(m.t), T + ph);
    g.stroke();
    g.fillStyle = m.ok ? COL.ok : COL.amber;
    g.beginPath();
    g.arc(X(m.t), T + 4, 3.5, 0, 7);
    g.fill();
  }
  if (!hist.some((s) => s.r != null)) {
    g.fillStyle = COL.muted;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '500 13px "IBM Plex Sans", system-ui, sans-serif';
    g.fillText('No phone was tracked in this run', L + pw / 2, T + ph / 2);
  }
  Object.assign(COL, C0);
}

/** Exam room plan: desks, seekers (failed ones crossed), the path walked, alert circles, the truth revealed. */
export function drawRoomMap(cv, {res, path}) {
  const {g, w, h} = setup(cv);
  const L = res.layout;
  const pad = 12;
  const k = Math.min((w - pad * 2) / L.W, (h - pad * 2) / L.H);
  const ox = (w - L.W * k) / 2;
  const oy = (h - L.H * k) / 2;
  const X = (x) => ox + x * k;
  const Y = (y) => oy + y * k;
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#ffffff';
  g.strokeStyle = '#c9cce0';
  g.lineWidth = 1.5;
  g.fillRect(X(0), Y(0), L.W * k, L.H * k);
  g.strokeRect(X(0), Y(0), L.W * k, L.H * k);
  g.fillStyle = '#161a3a';
  g.fillRect(X(2.5), Y(0) - 1, 4 * k, 3);
  g.font = '500 10px "IBM Plex Mono", monospace';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const t of L.tables) {
    g.fillStyle = '#eef0f8';
    g.strokeStyle = '#d5d8e8';
    g.fillRect(X(t.x - 0.6), Y(t.y - 0.3), 1.2 * k, 0.6 * k);
    g.strokeRect(X(t.x - 0.6), Y(t.y - 0.3), 1.2 * k, 0.6 * k);
    g.fillStyle = '#8a8fb0';
    g.fillText(t.label, X(t.x), Y(t.y));
  }
  // alerts: the uncertainty circle the proctor was given
  for (const a of res.alerts) if (a.loc) {
    g.strokeStyle = a.kind === 'active' ? 'rgba(214,47,108,.75)' : 'rgba(22,118,179,.75)';
    g.fillStyle = a.kind === 'active' ? 'rgba(214,47,108,.08)' : 'rgba(22,118,179,.08)';
    g.setLineDash([4, 3]);
    g.beginPath();
    g.arc(X(a.loc.x), Y(a.loc.y), a.loc.r * k, 0, 7);
    g.fill();
    g.stroke();
    g.setLineDash([]);
  }
  // path
  const n = path.length / 2;
  g.lineWidth = 2;
  g.lineCap = 'round';
  for (let i = 1; i < n; i++) {
    g.strokeStyle = `rgba(75,63,224,${0.15 + 0.7 * (i / n)})`;
    g.beginPath();
    g.moveTo(X(path[(i - 1) * 2]), Y(path[(i - 1) * 2 + 1]));
    g.lineTo(X(path[i * 2]), Y(path[i * 2 + 1]));
    g.stroke();
  }
  // seekers
  for (const s of L.seekers) {
    const dead = !res.live.includes(s.id);
    g.fillStyle = dead ? '#d62f6c' : '#4b3fe0';
    g.beginPath();
    g.arc(X(s.x), Y(s.y), 7, 0, 7);
    g.fill();
    g.fillStyle = '#fff';
    g.font = '600 9px "IBM Plex Mono", monospace';
    g.fillText(dead ? '×' : 'S' + s.id, X(s.x), Y(s.y) + 0.5);
  }
  // decisions
  for (const r of res.decisions) {
    const t = L.tables.find((q) => q.label === r.desk);
    if (!t || r.result !== 'false') continue;
    g.strokeStyle = '#d62f6c';
    g.lineWidth = 2.5;
    const x = X(t.x);
    const y = Y(t.y);
    g.beginPath();
    g.moveTo(x - 6, y - 6);
    g.lineTo(x + 6, y + 6);
    g.moveTo(x + 6, y - 6);
    g.lineTo(x - 6, y + 6);
    g.stroke();
  }
  // truth
  g.font = '600 11px "IBM Plex Sans", system-ui, sans-serif';
  g.textAlign = 'left';
  for (const d of res.devs) {
    const x = Math.min(X(L.W) - 4, X(d.rx));
    const y = Y(d.ry);
    const col = d.resolved === 'found' || d.resolved === 'nothing-ok' ? '#13875a' : d.state === 'flight' ? '#8a8fb0' : d.corridor ? '#8a8fb0' : '#d62f6c';
    g.fillStyle = col;
    g.beginPath();
    if (d.kind === 'watch') g.arc(x, y, 5, 0, 7);
    else g.rect(x - 4, y - 6, 8, 12);
    g.fill();
    const tag = d.corridor ? 'corridor' : d.state === 'flight' ? 'flight mode' : d.kind === 'watch' ? 'watch' : d.resolved === 'found' ? 'found' : 'missed';
    g.fillStyle = '#161a3a';
    const tx = x + 8 + 60 > X(L.W) ? x - 8 - g.measureText(tag).width : x + 8;
    g.fillText(tag, tx, y);
  }
}

/**
 * level: the level data; built: buildLevel() output; path: Float32Array-ish [x,z,...]; marks: [{x,z,ok}];
 * victims: [{pos, found, on, label, id}]
 */
export function drawMap(cv, {L, built, path, marks, victims, team}) {
  const SITE = L.mapSite || SITE0;
  const {g, w, h} = setup(cv);
  g.clearRect(0, 0, w, h);
  const pad = 14;
  const sx = SITE.maxX - SITE.minX;
  const sz = SITE.maxZ - SITE.minZ;
  const k = Math.min((w - pad * 2) / sx, (h - pad * 2) / sz);
  const ox = (w - sx * k) / 2;
  const oz = (h - sz * k) / 2;
  const X = (x) => ox + (x - SITE.minX) * k;
  const Z = (z) => oz + (z - SITE.minZ) * k;
  // site + grid every 5 m
  g.fillStyle = '#0e1315';
  g.fillRect(X(SITE.minX), Z(SITE.minZ), sx * k, sz * k);
  g.strokeStyle = COL.line;
  g.lineWidth = 1;
  for (let x = Math.ceil(SITE.minX / 5) * 5; x <= SITE.maxX; x += 5) {
    g.beginPath();
    g.moveTo(X(x) + 0.5, Z(SITE.minZ));
    g.lineTo(X(x) + 0.5, Z(SITE.maxZ));
    g.stroke();
  }
  for (let z = Math.ceil(SITE.minZ / 5) * 5; z <= SITE.maxZ; z += 5) {
    g.beginPath();
    g.moveTo(X(SITE.minX), Z(z) + 0.5);
    g.lineTo(X(SITE.maxX), Z(z) + 0.5);
    g.stroke();
  }
  g.strokeStyle = COL.line2;
  g.strokeRect(X(SITE.minX) + 0.5, Z(SITE.minZ) + 0.5, sx * k, sz * k);
  // piles
  for (const p of [...L.piles, ...(L.deco || [])]) {
    g.save();
    g.translate(X(p.x), Z(p.z));
    g.rotate(p.rot || 0);
    g.fillStyle = 'rgba(159,171,177,.16)';
    g.strokeStyle = 'rgba(159,171,177,.45)';
    g.beginPath();
    g.ellipse(0, 0, p.rx * k, p.rz * k, 0, 0, 7);
    g.fill();
    g.stroke();
    g.restore();
  }
  // walls
  g.fillStyle = '#4a565c';
  for (const wl of L.walls) g.fillRect(X(wl.x - wl.w / 2), Z(wl.z - wl.d / 2), Math.max(2, wl.w * k), Math.max(2, wl.d * k));
  // north arrow + scale
  g.fillStyle = COL.muted;
  g.font = MONO;
  g.textAlign = 'left';
  g.textBaseline = 'top';
  g.fillText('N ↑', X(SITE.minX) + 6, Z(SITE.minZ) + 6);
  g.strokeStyle = COL.muted;
  g.beginPath();
  g.moveTo(X(SITE.maxX) - 6 - 5 * k, Z(SITE.maxZ) - 8);
  g.lineTo(X(SITE.maxX) - 6, Z(SITE.maxZ) - 8);
  g.stroke();
  g.textAlign = 'right';
  g.textBaseline = 'bottom';
  g.fillText('5 m', X(SITE.maxX) - 6, Z(SITE.maxZ) - 11);
  // path walked: fades from dim to amber over time
  const n = path.length / 2;
  g.lineWidth = 2;
  g.lineCap = 'round';
  for (let i = 1; i < n; i++) {
    const a = i / n;
    g.strokeStyle = `rgba(255,176,32,${0.18 + 0.75 * a})`;
    g.beginPath();
    g.moveTo(X(path[(i - 1) * 2]), Z(path[(i - 1) * 2 + 1]));
    g.lineTo(X(path[i * 2]), Z(path[i * 2 + 1]));
    g.stroke();
  }
  if (n) {
    g.fillStyle = COL.ink;
    g.beginPath();
    g.arc(X(path[0]), Z(path[1]), 3, 0, 7);
    g.fill();
  }
  // teammates
  for (const t of team) {
    g.fillStyle = '#9fabb1';
    g.beginPath();
    g.arc(X(t.x), Z(t.z), 3, 0, 7);
    g.fill();
  }
  // marks
  for (const m of marks) {
    const x = X(m.x);
    const z = Z(m.z);
    g.strokeStyle = m.ok ? COL.ok : COL.amber;
    g.lineWidth = 2;
    g.beginPath();
    if (m.ok) g.arc(x, z, 5, 0, 7);
    else {
      g.moveTo(x - 4, z - 4);
      g.lineTo(x + 4, z + 4);
      g.moveTo(x + 4, z - 4);
      g.lineTo(x - 4, z + 4);
    }
    g.stroke();
  }
  // the true phone positions, revealed
  g.font = '600 12px "IBM Plex Sans", system-ui, sans-serif';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  for (const v of victims) {
    const x = X(v.pos[0]);
    const z = Z(v.pos[2]);
    const col = !v.on ? '#7d878c' : v.found ? COL.ok : COL.hot;
    g.fillStyle = col;
    g.strokeStyle = col;
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(x, z, 1.0 * k, 0, 7);           // the 1 m "found" circle
    g.globalAlpha = 0.18;
    g.fill();
    g.globalAlpha = 1;
    g.stroke();
    g.beginPath();
    g.arc(x, z, 3.5, 0, 7);
    g.fill();
    const tag = `${v.id ? 'Phone ' + v.id : v.label}${!v.on ? ' · OFF' : v.found ? '' : ' · missed'}`;
    g.fillStyle = COL.ink;
    g.fillText(tag, x + 1.0 * k + 5, z);
  }
  void built;
}
