// Exam film script and the precomputed run: pure data, no three.js (node reads it for the timeline and the score).
import {createExam, DT, ROOM, TABLES} from './physics.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smoother = (x) => {
  const u = clamp(x, 0, 1);
  return u * u * u * (u * (u * 6 - 15) + 10);
};
const ss = (a, b, t) => smoother((t - a) / (b - a));

export const DURATION = 88;
export const PHONE_TABLE = 13;                      // C4: row C, column 4
export const CAL = {t0: 19, per: 0.82};             // calibration: one table every 0.82 s (time-lapse of ~8 s each)
export const SCRIPT = {
  chapters: [[0, 'room'], [8, 'baseline'], [18, 'calibrate'], [37, 'exam'], [47, 'locate'], [57, 'pipeline'], [65, 'verify'], [80, 'limits']],
  phases: [[0, 'idle'], [9, 'learning'], [17.5, 'idle'], [18.5, 'calibrating'], [CAL.t0 + 20 * CAL.per + 0.3, 'idle'], [38, 'exam']],
  phoneOn: 38.5,
  verify: [66, 79.5],
  found: 78.2,
  clicks: [[9, 'start'], [18.5, 'calibrate'], [38, 'exam'], [66, 'verify'], [78.2, 'found']],
};
export const CAPTIONS = {
  room: ['Exam mode: the same radio, another room', 'Room B12, 20 desks. Three fixed seekers (S1 lead + S2, S3) and the proctor\'s handheld S5. Used only with the exam centre\'s authorisation and students informed beforehand.'],
  baseline: ['1 · Learning the room', 'Before the students come in, every device heard (Wi-Fi access point, projector, the proctor\'s phone) is put on an <b>ignore list</b>. Only new devices can raise an alert later.'],
  calibrate: ['2 · Fingerprinting every desk', 'The proctor holds the handheld S5 (a known beacon) at each desk. Each seeker writes down the RSSI it hears: a <b>fingerprint</b> of 3 numbers per desk, walls and furniture included.'],
  exam: ['3 · A phone left on in a bag', 'At desk C4 a phone is on in a bag. It is not on the ignore list and is heard <b>3 times above −80 dBm</b>: a presence alert. (Phones that are off or in flight mode send nothing.)'],
  locate: ['4 · Which desk? Fingerprint matching', 'The phone\'s RSSI at S1, S2, S3 is compared with every desk\'s fingerprint. Its unknown power is removed first (mean difference), then the closest pattern wins. Simulation: <b>63 % exact desk, 79 % within one desk</b>.'],
  pipeline: ['5 · Telemetry in exam mode', 'S2 and S3 send what they hear to S1 every second over <b>ESP-NOW</b> (same anonymous key on all seekers, no raw address). S1 fuses, ranks the desks and notifies the proctor\'s phone over <b>BLE GATT</b>.'],
  verify: ['6 · Verify at the desk', 'The proctor walks with the handheld. Once the signal is above <b>−72 dBm</b> (≈ 2–3 m) the buzzer starts: hotter / colder, like rescue mode. Phone found at C4: the alert is closed (ground truth for RQ7).'],
  limits: ['What it can and cannot see', 'An alert means "a new device is here", <b>never proof of cheating</b>: a passive 2.4 GHz receiver cannot see 5 GHz Wi-Fi, 4G/5G data or a BLE connection\'s traffic, and phones that are off are invisible.'],
};

const at = (list, t) => list.filter((e) => e[0] <= t).pop();
export const chapterAt = (t) => at(SCRIPT.chapters, t);
export const phaseAt = (t) => at(SCRIPT.phases, t)[1];
const lerp = (a, b, k) => a + (b - a) * k;
const FRONT = {x: 5.2, y: 0.9};
// the verify walk: front -> aisle between columns 2 and 3 -> next to desk B3
const T7 = TABLES[PHONE_TABLE];
const VWALK = [[FRONT.x, FRONT.y], [T7.x - 0.9, 1.3], [T7.x - 0.9, T7.y - 0.1], [T7.x - 0.55, T7.y + 0.15]];
const pathAt = (pts, k) => {
  const L = [];
  let tot = 0;
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    L.push(l);
    tot += l;
  }
  let u = clamp(k, 0, 1) * tot;
  let i = 0;
  while (i < L.length - 1 && u > L[i]) u -= L[i++];
  const f = clamp(u / L[i], 0, 1);
  return {x: lerp(pts[i][0], pts[i + 1][0], f), y: lerp(pts[i][1], pts[i + 1][1], f)};
};
export function proctorAt(t) {
  const end = CAL.t0 + 20 * CAL.per;
  if (t >= CAL.t0 - 0.6 && t < end + 0.6) {
    const k = clamp((t - CAL.t0) / CAL.per, 0, 19.999);
    const i = Math.floor(k);
    const f = ss(0.55, 1, k - i);
    const a = TABLES[i];
    const b = TABLES[Math.min(19, i + 1)];
    return {x: lerp(a.x + 0.5, b.x + 0.5, f), y: lerp(a.y + 0.45, b.y + 0.45, f), walk: f > 0 && f < 1 ? 1 : 0};
  }
  if (t >= end + 0.6 && t < end + 2.6) {
    const k = ss(end + 0.6, end + 2.6, t);
    const last = TABLES[19];
    return {x: lerp(last.x + 0.5, FRONT.x, k), y: lerp(last.y + 0.45, FRONT.y, k), walk: 1};
  }
  if (t >= SCRIPT.verify[0]) {
    const k = ss(SCRIPT.verify[0] + 0.8, SCRIPT.found - 1.2, t);
    return {...pathAt(VWALK, k), walk: k > 0 && k < 1 ? 1 : 0};
  }
  return {...FRONT, walk: 0};
}
export const beaconAt = (t) => {
  const k = (t - CAL.t0) / CAL.per;
  if (phaseAt(t) !== 'calibrating' || k < 0 || k >= 20) return {beacon: null, beaconTable: -1};
  const i = Math.floor(k);
  const p = proctorAt(t);
  return {beacon: {x: p.x - 0.3, y: p.y - 0.25}, beaconTable: k - i < 0.55 ? i : -1};
};
export const phoneAt = (t) => ({x: T7.x + 0.3, y: T7.y + 0.32, on: t >= SCRIPT.phoneOn});

export const filmInputs = (t) => {
  const b = beaconAt(t);
  const verify = t >= SCRIPT.verify[0] && t < SCRIPT.verify[1];
  const action = Math.abs(t - SCRIPT.found) < DT / 2 + 1e-9 ? 'found' : null;
  return {phase: phaseAt(t), proctor: proctorAt(t), ...b, phone: phoneAt(t), verify, action};
};
export function simulate(inputsAt = filmInputs, duration = DURATION, opts = {}) {
  const ex = createExam(opts);
  const snaps = [];
  const n = Math.ceil(duration / DT) + 2;
  for (let i = 0; i < n; i++) snaps.push(ex.step(inputsAt(ex.st.t + DT)));
  return {snaps, lines: ex.st.allLines.slice(), beeps: ex.st.allBeeps.slice(), espnow: ex.st.espnow.slice()};
}
export {ROOM};
