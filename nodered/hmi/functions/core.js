// RubbleSeek base, rescue scenario: one state for the whole rescue side of the HMI.
// Inputs: MQTT telemetry (msg.topic = full topic), GUID/sim/state, the 1 s tick, and operator clicks
// (msg.topic = 'ui', from the widgets through the router, or from the demo tour).
// Outputs: 1 view -> hub, 2 commands -> GUID/commands, 3 notifications, 4 CSV log lines, 5 trends -> Trends widget,
// 6 readings CSV (every phone heard, every 3 s: the raw data of a real session).
const S = flow.get('S') || {
  status: null, devices: [], track: null, trackHist: [], devHist: {}, events: [], spots: [], acks: [],
  gateway: 'unknown', lastStatus: 0, lastCmd: null,
  rule: {on: true, level: -70, hold: 20, seen: {}, done: {}, team: {}},
  fw: null,
};
// field controls (v0.5) and HMI state (v0.7); old saved states get the defaults
S.debris = S.debris || {mat: 'earth', depth: 50};   // what covers the victims, chosen by the rescue team
S.lora = S.lora || {sf: 0, cpDist: 400};             // sf 0 = automatic choice
S.cmdLog = S.cmdLog || [];                           // every command sent to the seeker and its ack (Devices page)
S.rh = S.rh || {};                                   // RSSI history per phone, 1 h (Trends page)
S.ch = S.ch || [];                                   // phones nearby / heard / raw addresses, 1 h
S.alertT = S.alertT || {};                           // when each victim alert was sent
S.sim = S.sim || null;                               // GUID/sim/state: data mode + demo scenario
S.lastDev = S.lastDev || 0; S.lastTrack = S.lastTrack || 0;
// Attenuation per 10 cm of SOLID material: 2.4 GHz values from explainer/shared/physics.js, 433 MHz about 1/3
// (a longer wave crosses brick and concrete better). eps_r = relative permittivity -> wave speed c / sqrt(eps_r).
// Orders of magnitude only: RQ1 measures the real values on Moroccan materials.
const MATS = [
  {key: 'air', name: 'Open air', db24: 0, db433: 0, er: 1.0, col: '#5fd6a0'},
  {key: 'wood', name: 'Wood / furniture', db24: 1.5, db433: 0.5, er: 2.0, col: '#a8794e'},
  {key: 'earth', name: 'Earth brick (pisé)', db24: 3.0, db433: 1.1, er: 4.5, col: '#c79a66'},
  {key: 'block', name: 'Concrete block', db24: 5.0, db433: 1.8, er: 5.0, col: '#9ea3a6'},
  {key: 'stone', name: 'Stone', db24: 6.0, db433: 2.2, er: 6.5, col: '#b3ab9c'},
  {key: 'rc', name: 'Reinforced concrete', db24: 9.0, db433: 3.5, er: 7.0, col: '#7f8589'},
];
const POROSITY = 0.6;                                  // rubble is ~40 % air
const lossOf = (m, depth, band) => +((band === 433 ? m.db433 : m.db24) * depth / 10 * POROSITY).toFixed(1);
let mat = MATS.find((m) => m.key === S.debris.mat) || MATS[2];
let L24 = lossOf(mat, S.debris.depth, 24);            // dB lost by Wi-Fi and BLE
let L433 = lossOf(mat, S.debris.depth, 433);          // dB lost by LoRa
const now = Date.now();
const out = [null, [], [], [], null, []];
const LEARN_MS = 60000;                             // live session: devices heard in the first minute = surroundings
const ALARM_GAP_MS = 30000;                         // the seeker sounds at most one victim alarm per 30 s
const isLive = () => !!(S.sim && S.sim.mode === 'live');
const note = (s) => out[2].push({payload: s});
// device commands: published on GUID/commands, logged with their ack (matched by name, oldest first)
const NAME = {track: 'TRACK', stop: 'STOP', mark: 'MARK', beep: 'BEEP', ping: 'PING', mute: 'MUTE', radio: 'RADIO',
  threshold: 'THRESH', alert: 'ALERT', lcd: 'LCD', debris: 'DEBRIS'};
const cmd = (c) => {
  out[1].push({topic: '__GUID__/commands', payload: c, dir: 'out'});
  S.lastCmd = {c, t: now};
  S.cmdLog = [{t: now, c, name: NAME[c.cmd] || String(c.cmd).toUpperCase(), ack: null}, ...S.cmdLog].slice(0, 30);
};
const T = msg.topic || '';
const key = T.includes('/') ? T.split('/').slice(1).join('/') : T;
const pushHist = (id, r, minGap) => {
  const h = S.rh[id] || (S.rh[id] = []);
  if (h.length && now - h[h.length - 1][0] < minGap) return;
  h.push([now, r]);
  while (h.length && now - h[0][0] > 3600000) h.shift();
};

const resetForReboot = (why) => {
  // letters restart from A after a reboot: old alerts and the team list no longer match any phone
  S.rule.seen = {}; S.rule.done = {}; S.rule.team = {}; S.trackHist = []; S.devHist = {}; S.rh = {}; S.alertT = {};
  S.learnUntil = isLive() ? now + LEARN_MS : 0; S.learned = 0; S.learnDone = false; S.known = {}; S.teamInfo = {};
  note(`ESP32 restarted (${why}). Phone letters restart from A: alerts re-armed, team list cleared.` +
    (S.learnUntil ? ' Learning the surroundings for 60 s: keep the phones to find away from the seeker.' : ''));
};
if (key === 'telemetry/status') {
  // backup for a lost boot event (broker or Node-RED was down when it was sent): uptime went backwards
  if (S.status && msg.payload.uptime + 2 < S.status.uptime) resetForReboot('uptime went back to ' + msg.payload.uptime + ' s');
  S.status = msg.payload; S.lastStatus = now;
  if (S.learnUntil === undefined && isLive()) {        // first live data after Node-RED started
    S.learnUntil = now + LEARN_MS; S.learned = 0;
    note('Live seeker: learning the surroundings for 60 s. Phones, laptops and watches heard now are ignored by the victim rule.');
  }
  const p = msg.payload;
  S.ch.push([now, p.phonesNearby, p.devices, p.naiveAddrs]);
  while (S.ch.length && now - S.ch[0][0] > 3600000) S.ch.shift();
  if (!S.debrisSync && (!S.debrisSent || now - S.debrisSent > 5000)) { cmd({cmd: 'debris', db: L24}); S.debrisSent = now; }
} else if (key === 'telemetry/devices') {
  S.devices = msg.payload.devices; S.lastDev = now;
  // readings CSV: t_ms,phone,src,rssi,age_s,hits,addrs,findmy,ignored (one row per phone per D line)
  if (!S.readHdr) { out[5].push({payload: 't_ms,phone,src,rssi,age_s,hits,addrs,findmy,ignored'}); S.readHdr = true; }
  for (const d of S.devices) out[5].push({payload: [msg.payload.ts || now, d.id, d.src, d.rssi, d.age, d.hits, d.addrs, d.findMy ? 1 : 0, S.rule.team[d.id] ? 1 : 0].join(',')});
  // surroundings learning (live only): everything heard in the first minute goes on the team / ignore list
  if (S.learnUntil && now < S.learnUntil) {
    for (const d of S.devices) if (d.age <= 10 && !S.rule.team[d.id]) { S.rule.team[d.id] = true; S.learned = (S.learned || 0) + 1; }
  }
  // address rotation: phones, laptops and watches change their Bluetooth / Wi-Fi address every few minutes, and each
  // new address looks like a new phone. Keep when each ignored device was last heard; the victim rule (below) checks
  // whether an ignored device of the same radio went silent around the time the "new" one appeared.
  S.known = S.known || {}; S.teamInfo = S.teamInfo || {};
  for (const d of S.devices) {
    if (S.rule.team[d.id] && d.age <= 3) S.teamInfo[d.id] = {rssi: d.rssi, src: d.src, t: now - d.age * 1000};
    if (!S.known[d.id]) S.known[d.id] = now - d.age * 1000;
  }
  if (S.learnUntil && now >= S.learnUntil && !S.learnDone) {
    S.learnDone = true;
    note(`Surroundings learned: ${S.learned || 0} devices ignored (Team on the Devices page). New phones now raise victim alerts.`);
  }
  for (const d of S.devices) { S.devHist[d.id] = [...(S.devHist[d.id] || []), d.rssi].slice(-20); pushHist(d.id, d.rssi, 900); }
  // victim rule: strong for <hold> s and not on the team list -> alert to the ESP32
  const R = S.rule;
  for (const d of S.devices) {
    if (R.team[d.id]) { delete R.seen[d.id]; continue; }
    if (d.rssi >= R.level) { if (R.seen[d.id] === undefined) R.seen[d.id] = now; }
    else if (d.rssi < R.level - 5) delete R.seen[d.id];
    if (R.on && R.seen[d.id] !== undefined && now - R.seen[d.id] >= R.hold * 1000 && !R.done[d.id] && (S.learnDone || !S.learnUntil)) {
      // rotation check: an ignored device of the same radio fell silent within 90 s of this address first appearing
      const born = S.known[d.id] || now;
      const old = Object.entries(S.teamInfo).find(([id, c]) => id !== d.id && c.src === d.src && c.t >= born - 90000 && c.t <= now - 3000 &&
        !S.devices.some((x) => x.id === id && x.age <= 3));
      if (old) {
        R.team[d.id] = true; delete R.seen[d.id]; delete S.teamInfo[old[0]]; S.rotations = (S.rotations || 0) + 1;
        note(`Phone ${d.id} is ${old[0]} with a new radio address (address rotation): ignored, no alert.`);
        continue;
      }
      R.done[d.id] = now; S.alertT[d.id] = {t: now, rssi: d.rssi, peak: d.rssi};
      if (now - (S.lastAlarm || 0) >= ALARM_GAP_MS) {
        cmd({cmd: 'alert', id: d.id}); S.lastAlarm = now;
        note(`Possible victim: phone ${d.id} at ${d.rssi} dBm for ${R.hold} s. Alert sent to the seeker.`);
      } else note(`Possible victim: phone ${d.id} at ${d.rssi} dBm for ${R.hold} s (on the dashboard; the seeker alarmed less than 30 s ago).`);
    }
    if (S.alertT[d.id]) S.alertT[d.id].peak = Math.max(S.alertT[d.id].peak, d.rssi);
  }
  for (const id of Object.keys(R.seen)) if (!S.devices.find((d) => d.id === id)) delete R.seen[id];
} else if (key === 'telemetry/track') {
  S.track = msg.payload; S.lastTrack = now;
  if (!msg.payload.lost) {
    S.trackHist = [...S.trackHist, [now, msg.payload.rssi, msg.payload.id]].filter(([t]) => now - t < 90000);
    pushHist(msg.payload.id, msg.payload.rssi, 900);
  }
} else if (key === 'events') {
  const e = msg.payload;
  S.events = [{...e, t: now}, ...S.events].slice(0, 40);
  out[3].push({payload: [e.ts, e.event, e.spot ?? '', e.id ?? '', e.rssi ?? '', e.phones ?? '', e.press ?? ''].join(',')});
  if (e.event === 'boot') { S.debrisSync = false; S.learnDone = false; }   // the ESP32 forgot the debris loss: send it again
  if (e.event === 'mark') {
    S.spots = [{spot: e.spot, id: e.id, rssi: e.rssi, phones: e.phones, t: now, status: 0, st: [now, null, null]},
      ...S.spots.filter((s) => s.spot !== e.spot)];
    note(`Spot ${e.spot} marked (phone ${e.id || '-'}, ${e.rssi} dBm).`);
  } else if (e.event === 'boot') {
    S.fw = e.fw;
    resetForReboot('firmware ' + e.fw);
  } else if (e.event === 'track') S.trackHist = [];
} else if (key === 'ack') {
  const a = msg.payload;
  S.acks = [{...a, t: now}, ...S.acks].slice(0, 8);
  const pend = S.cmdLog.filter((e) => !e.ack && now - e.t < 5000 && (a.cmd === '?' || e.name === a.cmd)); // older = lost on the link
  const e = pend[pend.length - 1];                   // oldest pending command with this name
  if (e) e.ack = {ok: a.ok, info: a.info, rtt: now - e.t};
  if (a.cmd === 'DEBRIS' && a.ok) { S.debrisSync = true; S.debrisAck = parseFloat(a.info); }
  if (a.cmd === 'PING' && S.pingT) { S.rtt = now - S.pingT; S.pingT = 0; }
  if (!a.ok) note(`ESP32 refused ${a.cmd}: ${a.info}`);
} else if (key === 'gateway') {
  if (msg.payload !== S.gateway && msg.payload !== 'online') note(msg.payload === 'device-lost' ? 'ESP32 unplugged: the gateway keeps retrying.' : 'Gateway offline.');
  S.gateway = msg.payload;
} else if (key === 'sim/state') {
  S.sim = {...msg.payload, rx: now};
} else if (T === 'ui') {
  // --- clicks from the widgets (through the router) and steps of the demo tour
  const u = msg.payload || {};
  const R = S.rule;
  if (u.do === 'device') { cmd(u.c); if (u.c.cmd === 'ping') S.pingT = now; }
  else if (u.do === 'lora') Object.assign(S.lora, u.lora);
  else if (u.do === 'debris') {
    Object.assign(S.debris, u.debris);
    if (u.lora) Object.assign(S.lora, u.lora);          // the demo tour sets both at once
    mat = MATS.find((m) => m.key === S.debris.mat) || MATS[2];
    L24 = lossOf(mat, S.debris.depth, 24); L433 = lossOf(mat, S.debris.depth, 433);
    cmd({cmd: 'debris', db: L24}); S.debrisSync = false; S.debrisSent = now;
    note(`Debris set to ${mat.name}, ${S.debris.depth} cm: Wi-Fi/BLE lose ${L24} dB. Distances are corrected on the dashboard and on the seeker.`);
  }
  else if (u.do === 'learnTeam') {
    const heard = S.devices.filter((d) => d.age <= 10 && d.rssi >= -60);
    heard.forEach((d) => (R.team[d.id] = true));
    note(heard.length ? `Team list: ${heard.map((d) => d.id).join(', ')} will never trigger an alert.` : 'No phone stronger than -60 dBm: hold the seeker next to the team.');
  } else if (u.do === 'teamToggle') { if (R.team[u.id]) delete R.team[u.id]; else R.team[u.id] = true; }
  else if (u.do === 'clearTeam') R.team = {};
  else if (u.do === 'learnAll') {                     // re-learn the surroundings now (everything heard in the last 10 s)
    const heard = S.devices.filter((d) => d.age <= 10);
    heard.forEach((d) => (R.team[d.id] = true));
    note(`Surroundings: ${heard.length} devices ignored by the victim rule.`);
  }
  else if (u.do === 'rearm') { R.done = {}; R.seen = {}; S.alertT = {}; note('Alerts re-armed.'); }
  else if (u.do === 'rule') Object.assign(R, u.rule);
  else if (u.do === 'spot') {
    const s = u.spot === 'last' ? S.spots[0] : S.spots.find((x) => x.spot === u.spot);
    if (s) { s.status = u.status; s.st = s.st || [s.t, null, null]; if (!s.st[u.status]) s.st[u.status] = now; }
  }
  else if (u.do === 'clearSpots') S.spots = [];
}
flow.set('S', S);

// --- what the HMI needs
const st = S.status;
const age = now - S.lastStatus;
const live = !!st && age < 5000 && S.gateway !== 'offline' && S.gateway !== 'device-lost';
// distance range from RSSI: d = 10^((RSSI_1m - L_debris - RSSI) / 10n), n = 2.0 .. 3.5 (firmware distanceRange)
const dist = (r, L = L24) => {
  const loss = -50 - L - r;
  const a = Math.max(0.1, 10 ** (loss / 35));
  return [+a.toFixed(2), +Math.min(99, Math.max(a, 10 ** (loss / 20))).toFixed(2)];
};
// --- radio budget of each link through the chosen debris
const C = 299792458;
const reach = (budget, n) => (budget <= 0 ? 0 : 10 ** (budget / (10 * n)));
const SF_SENS = {7: -123, 8: -126, 9: -129, 10: -132, 11: -134.5, 12: -137};
const airtime = (sf) => {            // Semtech formula, 24-byte FindPacket, BW 125 kHz, CR 4/5, explicit header, CRC on
  const ts = (2 ** sf) / 125000, de = sf >= 11 ? 1 : 0;
  const nPay = 8 + Math.max(Math.ceil((8 * 24 - 4 * sf + 28 + 16) / (4 * (sf - 2 * de))) * 5, 0);
  return (12.25 + nPay) * ts * 1000;
};
const pl433 = (d) => 25.2 + 27 * Math.log10(Math.max(1, d));          // 433 MHz, n = 2.7 over a disaster site
const margin = (sf) => 10 + 4 - L433 - pl433(S.lora.cpDist) - SF_SENS[sf];
let sf = S.lora.sf;
if (!sf) { sf = 12; for (const k of [7, 8, 9, 10, 11, 12]) if (margin(k) >= 10) { sf = k; break; } }
const radios = [
  {key: 'wifi', name: 'Wi-Fi probe', who: 'victim phone → seeker', band: '2.4 GHz', lambda: C / 2.437e9, loss: L24, er: mat.er,
   reach: reach(12 - 16 - L24 - 40.2 + 97, 2.2), note: 'phone sends 12 dBm, every 30 s – 3 min in standby'},
  {key: 'ble', name: 'BLE advert', who: 'victim phone → seeker', band: '2.4 GHz', lambda: C / 2.44e9, loss: L24, er: mat.er,
   reach: reach(4 - 16 - L24 - 40.2 + 97, 2.2), note: 'phone sends ~4 dBm but often: first detection is faster'},
  {key: 'lora', name: 'LoRa find packet', who: 'seeker → command post', band: '433 MHz', lambda: C / 433.175e6, loss: L433, er: mat.er,
   reach: reach(10 + 4 - L433 - 25.2 - SF_SENS[sf], 2.7), note: `SF${sf}: ${airtime(sf).toFixed(0)} ms per packet, max 1 every ${(airtime(sf) / 10).toFixed(1)} s (1 % duty)`,
   margin: +margin(sf).toFixed(1), sf},
].map((x) => ({...x, speed: 1 / Math.sqrt(x.er), cross: S.debris.depth / 100 / (C / Math.sqrt(x.er)) * 1e9, lambdaIn: x.lambda / Math.sqrt(x.er)}));
const R = S.rule;
const loraMargin = radios[2].margin;

// --- abnormal conditions -> alarm manager in the hub (ISA-18.2: the hub raises, acknowledges, returns to normal)
const conds = [];
for (const [id, t] of Object.entries(R.done)) {
  const a = S.alertT[id] || {t, rssi: null, peak: null};
  const d = S.devices.find((x) => x.id === id);
  conds.push({key: 'victim:' + id, prio: 1, kind: 'victim', src: 'rescue', tag: 'Phone ' + id, title: 'Victim alert',
    msg: `Phone ${id} stayed at ${R.level} dBm or stronger for ${R.hold} s: possibly a person who is not moving. Alarm sent to the seeker.`,
    value: d ? d.rssi : a.rssi, limit: R.level, unit: 'dBm', peak: a.peak, t: a.t});
}
if (S.gateway === 'offline') conds.push({key: 'link:gateway', prio: 2, kind: 'link', src: 'rescue', tag: 'Gateway', title: 'Gateway offline',
  msg: 'The broker published the gateway\'s last will: gateway.py stopped or lost its connection. Values on screen are stale.', unit: ''});
else if (S.gateway === 'device-lost') conds.push({key: 'link:seeker', prio: 2, kind: 'link', src: 'rescue', tag: 'Seeker', title: 'Seeker unplugged',
  msg: 'USB serial link lost: the gateway retries every 2 s and reconnects by itself.', unit: ''});
else if (st && age > 5000) conds.push({key: 'link:telemetry', prio: 2, kind: 'link', src: 'rescue', tag: 'Seeker', title: 'No telemetry',
  msg: `No status line for ${Math.round(age / 1000)} s (expected every second).`, value: Math.round(age / 1000), limit: 5, unit: 's'});
// commands lost on the link: one sent after the last acknowledged one has had no answer for 4 s
const lastOk = S.cmdLog.find((e) => e.ack);
const lost = S.cmdLog.filter((e) => !e.ack && now - e.t > 4000 && (!lastOk || e.t > lastOk.t));
if (lost.length && live) conds.push({key: 'link:noack', prio: 2, kind: 'link', src: 'rescue', tag: 'Seeker', title: 'Commands not acknowledged',
  msg: `${lost.length} command${lost.length > 1 ? 's' : ''} (${[...new Set(lost.map((e) => e.name))].join(', ')}) got no ack from the seeker.`,
  value: lost.length, unit: 'cmd'});
if (loraMargin < 10) conds.push({key: 'lora:margin', prio: 2, kind: 'radio', src: 'rescue', tag: 'LoRa', title: 'LoRa link margin low',
  msg: `SF${sf} to the command post ${S.lora.cpDist} m away through ${mat.name.toLowerCase()} ${S.debris.depth} cm: ${loraMargin} dB margin (10 dB needed for fading).`,
  value: loraMargin, limit: 10, unit: 'dB'});

const view = {
  scenario: 'rescue',
  now, live, age, gateway: S.gateway, fw: S.fw, sim: S.sim,
  st, track: S.track && st && st.state === 'track' ? {...S.track, raw: S.track.lost ? null : dist(S.track.rssi, 0)} : null,
  field: {mats: MATS, mat: mat.key, matName: mat.name, depth: S.debris.depth, L24, L433, radios, sf: S.lora.sf, sfUsed: sf,
          cpDist: S.lora.cpDist, sync: !!S.debrisSync, ack: S.debrisAck, rtt: S.rtt ?? null, margin: loraMargin,
          sample: st && st.best ? {id: st.best.id, rssi: st.best.rssi, raw: dist(st.best.rssi, 0), cor: dist(st.best.rssi)} : null},
  bestDist: st && st.best ? dist(st.best.rssi) : null,
  trackHist: S.trackHist.map(([t, r, id]) => [t - now, r, id]),
  devices: S.devices.map((d) => ({...d, dist: dist(d.rssi), dist0: dist(d.rssi, 0), hist: S.devHist[d.id] || [],
    team: !!R.team[d.id], done: !!R.done[d.id], seen: R.seen[d.id] === undefined ? null : (now - R.seen[d.id]) / 1000,
    tracked: !!(st && st.target === d.id)})),
  rule: {on: R.on, level: R.level, hold: R.hold, team: Object.keys(R.team), done: Object.keys(R.done)},
  spots: S.spots.map((s) => ({...s, ago: Math.round((now - s.t) / 1000)})),
  events: S.events.slice(0, 20).map((e) => ({...e, ago: Math.round((now - e.t) / 1000)})),
  acks: S.acks.slice(0, 3).map((a) => ({...a, ago: Math.round((now - a.t) / 1000)})),
  lastCmd: S.lastCmd ? {...S.lastCmd, ago: Math.round((now - S.lastCmd.t) / 1000)} : null,
  cmdLog: S.cmdLog.slice(0, 14).map((e) => ({...e, ago: Math.round((now - e.t) / 1000)})),
  ages: {status: st ? age : null, devices: S.lastDev ? now - S.lastDev : null, track: S.lastTrack ? now - S.lastTrack : null},
  conds,
};
out[0] = {topic: 'rescue', payload: view, ui: T === 'ui'};

// --- trends (every 2 s): bucket averages of the last 90 s / 10 min / 1 h for each phone + the phone counts
if (T === 'tick' && (!S.trendT || now - S.trendT >= 2000)) {
  S.trendT = now;
  const RANGES = [[90, 1], [600, 5], [3600, 30]];
  const bucket = (pts, span, step, pick) => {
    const n = Math.round(span / step), acc = new Array(n).fill(null).map(() => []);
    for (const p of pts) { const i = Math.floor((p[0] - (now - span * 1000)) / (step * 1000)); if (i >= 0 && i < n) acc[i].push(pick(p)); }
    return acc.map((a) => (a.length ? +(a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : null));
  };
  const ranges = {};
  for (const [span, step] of RANGES) {
    const phones = {};
    for (const [id, h] of Object.entries(S.rh)) if (h.length && now - h[h.length - 1][0] < span * 1000 + 60000) phones[id] = bucket(h, span, step, (p) => p[1]);
    ranges[span] = {span, step, phones, near: bucket(S.ch, span, step, (p) => p[1]), heard: bucket(S.ch, span, step, (p) => p[2]), naive: bucket(S.ch, span, step, (p) => p[3])};
  }
  out[4] = {topic: 'trend', payload: {now, ranges, tracked: st && st.target ? st.target : null, best: st && st.best ? st.best.id : null,
    level: R.level, thresh: st ? st.threshold : -85, live, team: Object.keys(R.team), done: Object.keys(R.done),
    phones: S.devices.map((d) => ({id: d.id, rssi: d.rssi, src: d.src}))}};
}
node.status({fill: live ? 'green' : 'red', shape: 'dot', text: live ? 'ESP32 live' : 'no data'});
return out;
