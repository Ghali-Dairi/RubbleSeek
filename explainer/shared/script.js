// The film's script and the precomputed search: pure data, no three.js, so node can read it too (timeline, score).
import {createPipeline, DT, WALK_LEN} from './physics.js';

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smoother = (x) => {
  const u = clamp(x, 0, 1);
  return u * u * u * (u * (u * 6 - 15) + 10);
};
const ss = (a, b, t) => smoother((t - a) / (b - a));

// ------------------------------------------------------------ the script (seconds)
export const DURATION = 86;
export const HOLD = 8;                       // victim rule hold time in the film (dashboard slider; default 20 s)
export const DEPTH = 0.5;
export const SCRIPT = {
  chapters: [
    [0, 'site'], [8, 'signal'], [21, 'rubble'], [33, 'search'], [46, 'track'], [59, 'telemetry'], [67.5, 'alert'],
  ],
  mats: [[0, 'earth'], [22, 'wood'], [25, 'block'], [28, 'rc'], [31, 'earth']],
  walk: [[34, 46, 0, 12], [47, 58, 12, WALK_LEN]],
  dash: [[15.5, {cmd: 'team'}, 'team'], [46.4, {cmd: 'track', id: 'C'}, 'trackC']],
  press: [[73, 'short']],
};
export const CAPTIONS = {
  site: ['A phone under the rubble', 'A house fell. Someone is trapped <b>50 cm</b> under earth bricks, with a phone in a pocket. The rescuer is 16 m away with the seeker (ESP32).'],
  signal: ['The phone keeps talking', 'Even in standby a phone sends <b>Bluetooth adverts</b> (4 per second here) and <b>Wi-Fi probe requests</b> (a burst every few seconds), at 2.4 GHz: waves <b>12.3 cm</b> long.'],
  signal2: ['False alarm: phone A is ours', 'The strongest phone is the rescuer\'s own, in his pocket. Node-RED flagged it. <b>Ignore team phones</b> keeps every phone stronger than −60 dBm out of the rule.'],
  rubble: ['What the rubble does to the signal', 'Each metre of air costs about 22 dB × log<sub>10</sub>, each 10 cm of solid material a few dB. The wave leaves the pile where the cover is <b>thinnest</b>. Reinforced concrete hides the phone completely.'],
  search: ['Sensor 1: the radio measures the signal', 'Every frame gives a <b>raw RSSI</b> (grey dots). Reflections make it jump by ±5 dB, so the ESP32 smooths it with a <b>Kalman filter</b> (orange line).'],
  track: ['Hotter / colder', 'Tracking phone C: proximity = (RSSI + 95) / 55. The buzzer goes from <b>400 to 2000 Hz</b> and beeps faster; the LCD shows <b>HOT</b> when the last 5 s are 2 dB stronger than the 5 s before.'],
  telemetry: ['Telemetry: one line, five hops', 'The ESP32 prints a text line, the gateway turns it into JSON on an <b>MQTT topic</b>, Node-RED runs the rule, the dashboard draws it. Commands go back the same way (≈ 0.8 s).'],
  alert: ['Victim alert, then mark the spot', 'Phone C stayed above −70 dBm for the hold time: Node-RED sent <b>alert C</b>. Alarm and <b>VICTIM? C</b> on the LCD. A short press marks the find: spot 1 goes to the dashboard.'],
};
export const LCD_NOTES = {
  SCAN: 'SCAN: phones heard above the threshold, and the strongest one',
  TRACK: 'TRACK: smoothed RSSI, trend (HOT / COLD / =), proximity bar',
  ALERT: 'sent by Node-RED (cloud algorithm), shown for 8 s',
  MSG: 'confirmation of the button press (sensor 2)',
};

const at = (list, t) => list.filter((e) => e[0] <= t).pop();
export const chapterAt = (t) => at(SCRIPT.chapters, t);
export const matAt = (t) => at(SCRIPT.mats, t)[1];
export const walkAtT = (t) => {
  let s = 0;
  for (const [a, b, s0, s1] of SCRIPT.walk) if (t >= a) s = s0 + (s1 - s0) * ss(a, b, t);
  return s;
};

// ------------------------------------------------------------ the gateway's translation (gateway.py, same rules)
const GUID = 'a2bee9dc…';
export function gatewayView(s) {
  const f = s.split(',');
  const trend = {1: 'hotter', '-1': 'colder', 0: 'steady'};
  if (f[0] === 'S') return {topic: `${GUID}/telemetry/status`, qos: 0, json: `{"state":"${f[2].toLowerCase()}","target":${f[3] === '-' ? 'null' : `"${f[3]}"`},\n "phonesNearby":${f[4]},"devices":${f[5]},\n "best":{"id":"${f[7]}","rssi":${f[8]}},"muted":${f[12] === '1'}}`};
  if (f[0] === 'D') return {topic: `${GUID}/telemetry/devices`, qos: 0, json: `{"count":${f[1]},"devices":[\n ` + f.slice(2, 4).map((x) => {
    const [i, src, r] = x.split('/');
    return `{"id":"${i}","src":"${src}","rssi":${r}}`;
  }).join(',\n ') + (f.length > 4 ? ', …' : '') + ']}'};
  if (f[0] === 'T') return {topic: `${GUID}/telemetry/track`, qos: 0, json: `{"id":"${f[1]}","rssi":${f[2]},\n "trend":"${trend[f[3]]}","level":${f[4]},\n "dmin":${f[5]},"dmax":${f[6]}}`};
  if (f[0] === 'E') return {topic: `${GUID}/events`, qos: 1, json: f[1] === 'MARK' ? `{"event":"mark","spot":${f[2]},\n "id":"${f[3]}","rssi":${f[4]},"phones":${f[5]}}` : `{"event":"${f[1].toLowerCase()}"${f[2] ? `,"id":"${f[2]}"` : ''}}`};
  if (f[0] === 'A') return {topic: `${GUID}/ack`, qos: 1, json: `{"cmd":"${f[1]}","ok":${f[2] === 'OK'},"info":"${f[3] || ''}"}`};
  return {topic: '', qos: 0, json: s};
}

// ------------------------------------------------------------ precompute the whole search
export function simulate(inputsAt, duration, holdS) {
  const pl = createPipeline();
  const snaps = [];
  const n = Math.ceil(duration / DT) + 2;
  for (let i = 0; i < n; i++) snaps.push(pl.step(inputsAt(pl.st.t + DT)));
  return {snaps, raw: pl.st.raw.slice(), lines: pl.st.allLines.slice(), beeps: pl.st.allBeeps.slice(), cmds: pl.st.cmds.slice(), events: pl.st.events.slice()};
}
export const filmInputs = (t) => {
  const hit = (list) => list.find((e) => Math.abs(e[0] - t) < DT / 2 + 1e-9);
  const d = hit(SCRIPT.dash);
  const p = hit(SCRIPT.press);
  return {s: walkAtT(t), mat: matAt(t), depth: DEPTH, press: p ? p[1] : null, dash: d ? d[1] : null, holdS: HOLD};
};

