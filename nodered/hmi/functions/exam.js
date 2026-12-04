// RubbleSeek exam controller (runs in Node-RED, the "base" of the room).
// Seekers S1-S4 send a heartbeat every second. If one is silent for <timeout> s it is DOWN and the controller
//   1. changes the locating method to what the remaining seekers can really do (tables -> 6 zones -> halves -> presence),
//   2. computes a new layout for the remaining seekers (best coverage, fewest metres moved) and sends MOVE commands,
//   3. recomputes the accuracy map. When the seeker comes back, the same happens in the other direction.
// Inputs: GUID/exam/node, GUID/exam/seen, GUID/exam/ack, 1 s tick, operator clicks and tour steps (topic 'ui').
// Outputs: 1 view -> hub, 2 -> GUID/exam/commands, 3 notifications, 4 report CSV.
const W = 10, H = 8, N = 2.7, SIGMA = 4;
const TABLES = [];
for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) TABLES.push({name: 'ABCD'[r] + (c + 1), x: 1.4 + c * 1.8, y: 2.2 + r * 5 / 3});
const X = flow.get('X') || {
  nodes: {}, devs: {}, phase: 'idle', phaseT: 0, baseline: {}, alerts: [], nextId: 1, log: [], acks: [],
  cfg: {baseS: 30, minRssi: -80, hits: 3, burst: 20, timeout: 5, auto: true, students: true},
  liveKey: null, planKey: null, view: 'zones',
};
X.cmdLog = X.cmdLog || [];                   // exam commands and their acks (Devices page)
X.lastRx = X.lastRx || 0;                    // last line from the exam base: no line for 5 s = stale
const now = Date.now();
const out = [null, [], [], []];
const note = (s) => out[2].push({payload: s});
const send = (c) => {
  out[1].push({topic: '__GUID__/exam/commands', payload: c, dir: 'out'});
  X.cmdLog = [{t: now, c, name: String(c.cmd).toUpperCase(), ack: null}, ...X.cmdLog].slice(0, 20);
};
const log = (s) => { X.log = [{t: now, s}, ...X.log].slice(0, 14); };
const T = msg.topic || '';
const key = T.includes('/') ? T.split('/').slice(1).join('/') : T;

if (key.startsWith('exam/')) X.lastRx = now;
if (key === 'exam/node') {
  const p = msg.payload;
  const n = X.nodes[p.id] || {id: p.id, first: now};
  Object.assign(n, {x: p.x, y: p.y, up: p.up, bat: p.bat, last: now});
  X.nodes[p.id] = n;
} else if (key === 'exam/seen') {
  const p = msg.payload;
  const d = X.devs[p.key] || {key: p.key, r: [null, null, null, null], t: [0, 0, 0, 0], hits: [], fr: [], first: now};
  p.rssi.forEach((v, i) => {
    if (v === null) return;
    d.r[i] = d.r[i] === null || now - d.t[i] > 10000 ? v : Math.round((0.7 * d.r[i] + 0.3 * v) * 10) / 10;
    d.t[i] = now;
  });
  if (Math.max(...p.rssi.filter((v) => v !== null)) >= X.cfg.minRssi) d.hits.push(now);
  d.fr.push([now, p.frames]);
  d.last = now;
  if (!X.devs[p.key] && X.phase === 'exam' && !X.baseline[p.key]) log('New device ' + p.key + ' heard (not in the baseline).');
  X.devs[p.key] = d;
  if (X.phase === 'baseline') X.baseline[p.key] = true;      // everything heard while the room is empty is normal
} else if (key === 'exam/ack') {
  const a = msg.payload;
  X.acks = [{...a, t: now}, ...X.acks].slice(0, 4);
  const pend = X.cmdLog.filter((e) => !e.ack && now - e.t < 5000 && (a.cmd === '?' || e.name === a.cmd));
  const e = pend[pend.length - 1];
  if (e) e.ack = {ok: a.ok, info: a.info, rtt: now - e.t};
} else if (T === 'ui') {
  const u = msg.payload || {};
  if (u.do === 'start' && X.phase === 'idle') { X.phase = 'baseline'; X.phaseT = now; X.baseline = {}; X.alerts = []; log('Session started: learning the room baseline (' + X.cfg.baseS + ' s).'); }
  else if (u.do === 'stop') { X.phase = 'idle'; log('Session ended. ' + X.alerts.length + ' alerts in the report.'); }
  else if (u.do === 'cfg') Object.assign(X.cfg, u.cfg);
  else if (u.do === 'view') X.view = u.view;
  else if (u.do === 'fail' || u.do === 'revive') send({cmd: u.do, id: u.id});
  else if (u.do === 'phone') send({cmd: 'phone', table: u.table, kind: u.kind});
  else if (u.do === 'students') { X.cfg.students = u.on; send({cmd: 'auto', on: u.on}); }
  else if (u.do === 'apply') X.planKey = null;               // re-send the planned moves on this message
  else if (u.do === 'ignore') { X.baseline[u.key] = true; log('Device ' + u.key + ' added to the ignore list by the proctor.'); }
  else if (u.do === 'resolve' || u.do === 'resolveAll') {
    const close = (a, outcome) => {
      a.status = outcome; a.closed = now; a.by = u.by || 'Proctor';
      if (outcome === 'found') send({cmd: 'remove', key: a.key});
      X.baseline[a.key] = true;               // checked or taken away: never alerts again this session
      out[3].push({payload: [new Date(a.t).toISOString(), a.id, a.kind, a.zone, a.key, a.frames, (a.rssi || []).map((v) => v ?? '').join('/'), outcome, a.k].join(',')});
      log('Alert #' + a.id + ' closed by ' + a.by + ': ' + (outcome === 'found' ? 'phone found' : 'checked, nothing') + '.');
    };
    for (const a of X.alerts) if (a.status === 'open' && (u.do === 'resolveAll' || a.id === u.id)) close(a, u.outcome === 'found' ? 'found' : 'nothing');
  }
}

// ---------------------------------------------------------------- which seekers are alive
const nodes = [1, 2, 3, 4].map((id) => {
  const n = X.nodes[id];
  const live = !!n && now - n.last < X.cfg.timeout * 1000;
  return n ? {...n, live, silent: Math.round((now - n.last) / 1000)} : {id, live: false, never: true, silent: null};
});
// the controller only acts on a set of live seekers that has held for 3 s (heartbeats arrive one by one at start-up)
const rawKey = nodes.filter((n) => n.live).map((n) => n.id).join(',');
if (X.pend !== rawKey) { X.pend = rawKey; X.pendT = now; }
const settled = now - X.pendT >= 3000;
if (settled && X.liveKey === null) { X.liveKey = rawKey; X.planKey = null; log('Controller ready: ' + (rawKey ? 'S' + rawKey.split(',').join(', S') : 'no seeker') + ' online.'); }
const liveIds = settled ? rawKey : (X.liveKey || '');
const live = nodes.filter((n) => liveIds.split(',').includes(String(n.id)));
const k = live.length;
const MODES = {
  4: ['tables', 'Nearest table', '4 seekers: position fitted from 4 signals, nearest table named'],
  3: ['zones', 'Six zones', '3 seekers: position fitted from 3 signals, but too noisy for a single table: 2 × 3 zones'],
  2: ['halves', 'Two halves', '2 seekers: only "which seeker hears it louder" is reliable: the room is cut in two halves'],
  1: ['presence', 'Presence only', '1 seeker: it can say a new phone is in the room, not where'],
  0: ['blind', 'Blind', 'No seeker alive: check the power banks'],
};
const mode = MODES[k];

// ---------------------------------------------------------------- the new layout for k seekers
// candidate layouts for k seekers on the walls (every rotation), the controller picks the one needing the fewest metres
const FL = [0.3, 0.3, 'front-left corner'], FR = [W - 0.3, 0.3, 'front-right corner'], BL = [0.3, H - 0.3, 'back-left corner'], BR = [W - 0.3, H - 0.3, 'back-right corner'];
const FM = [W / 2, 0.3, 'middle of the front wall'], BM = [W / 2, H - 0.3, 'middle of the back wall'], LM = [0.3, H / 2, 'middle of the left wall'], RM = [W - 0.3, H / 2, 'middle of the right wall'];
const LAYOUTS = {4: [[FL, FR, BL, BR]], 3: [[FL, FR, BM], [BL, BR, FM], [FL, BL, RM], [FR, BR, LM]], 2: [[FM, BM], [LM, RM]], 1: [[FM]], 0: [[]]};
const perms = (a) => a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map((p) => [x, ...p]));
let plan = [];
if (k) {
  let best = Infinity;
  for (const slots of LAYOUTS[k]) for (const p of perms(live)) {
    const cost = p.reduce((s, n, i) => s + Math.hypot(n.x - slots[i][0], n.y - slots[i][1]), 0);
    if (cost < best - 0.01) { best = cost; plan = p.map((n, i) => ({id: n.id, from: [n.x, n.y], to: slots[i].slice(0, 2), where: slots[i][2], d: Math.hypot(n.x - slots[i][0], n.y - slots[i][1])})); }
  }
}
const liveKey = liveIds;
if (settled && X.liveKey !== null && liveKey !== X.liveKey) {
  const was = X.liveKey ? X.liveKey.split(',').map(Number) : [];
  const ids = live.map((n) => n.id);
  const lost = was.filter((i) => !ids.includes(i)), back = ids.filter((i) => !was.includes(i));
  const why = (lost.length ? 'S' + lost.join(', S') + ' DOWN (no heartbeat for ' + X.cfg.timeout + ' s)' : '') + (lost.length && back.length ? ' · ' : '') + (back.length ? 'S' + back.join(', S') + ' back online' : '');
  log(why + ' → ' + k + ' seeker' + (k === 1 ? '' : 's') + ': locating switches to ' + mode[1].toLowerCase() + '.');
  note(why + '. The controller switches to ' + mode[1].toLowerCase() + ' and re-plans the seekers.');
  X.planKey = null;
}
if (settled) X.liveKey = liveKey;
const moves = plan.filter((m) => m.d > 0.4);
const planKey = plan.map((m) => m.id + '@' + m.to.join(':')).join('|');
const asked = T === 'ui' && msg.payload.do === 'apply';
if (settled && X.liveKey && moves.length && (X.cfg.auto || asked) && (X.planKey !== planKey || asked || now - (X.moveT || 0) > 15000)) {
  // re-sent every 15 s until the seekers are where the plan wants them (a lost command must not freeze the layout)
  for (const m of moves) {
    send({cmd: 'move', id: m.id, x: m.to[0], y: m.to[1]});
    if (X.planKey !== planKey) log('Moving S' + m.id + ' to the ' + m.where + ' (' + m.d.toFixed(1) + ' m).');
  }
  X.planKey = planKey; X.moveT = now;
}

// ---------------------------------------------------------------- locating with the live seekers only
const ln10 = Math.LN10;
function accuracy(px, py, ss) {               // Cramer-Rao bound (m) with an unknown phone power P0
  const J = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], c = -10 * N / ln10;
  for (const q of ss) {
    const dx = px - q.x, dy = py - q.y, d2 = dx * dx + dy * dy + 1.1;
    const h = [c * dx / d2, c * dy / d2, 1];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) J[i][j] += h[i] * h[j] / (SIGMA * SIGMA);
  }
  const [a, b, cc] = J[0], [d, e, f] = J[1], [g, hh, ii] = J[2];
  const det = a * (e * ii - f * hh) - b * (d * ii - f * g) + cc * (d * hh - e * g);
  if (Math.abs(det) < 1e-9) return 99;
  const i00 = (e * ii - f * hh) / det, i11 = (a * ii - cc * g) / det;
  return Math.min(99, Math.sqrt(Math.max(0, i00 + i11)));
}
function locate(obs) {                       // obs: [{x, y, r}] -> best point of a 0.25 m grid search
  let best = null;
  for (let x = 0.25; x < W; x += 0.25) for (let y = 0.25; y < H; y += 0.25) {
    const a = obs.map((o) => o.r + 10 * N * Math.log10(Math.max(0.3, Math.hypot(x - o.x, y - o.y, 1.05))));
    const p0 = a.reduce((s, v) => s + v, 0) / a.length;
    const cost = a.reduce((s, v) => s + (v - p0) ** 2, 0);
    if (!best || cost < best.cost) best = {x, y, cost};
  }
  return best;
}
const sideName = (n) => (n.y < H / 3 ? 'front' : n.y > 2 * H / 3 ? 'back' : '') + (n.x < W / 3 ? (n.y < H / 3 || n.y > 2 * H / 3 ? '-left' : 'left') : n.x > 2 * W / 3 ? (n.y < H / 3 || n.y > 2 * H / 3 ? '-right' : 'right') : '');
const ZONE6 = ['Front-left', 'Front-middle', 'Front-right', 'Back-left', 'Back-middle', 'Back-right'];
function zoneOf(x, y, nearId) {             // zone index + name of a point for the current mode
  if (mode[0] === 'tables') { let bi = 0, bd = 1e9; TABLES.forEach((t, i) => { const d = Math.hypot(t.x - x, t.y - y); if (d < bd) { bd = d; bi = i; } }); return [bi, 'table ' + TABLES[bi].name]; }
  if (mode[0] === 'zones') { const i = (y < H / 2 ? 0 : 3) + Math.min(2, Math.floor(x / (W / 3))); return [i, ZONE6[i] + ' zone']; }
  if (mode[0] === 'halves') { const n = nearId !== undefined ? live.find((s) => s.id === nearId) : live.reduce((b, s) => Math.hypot(s.x - x, s.y - y) < Math.hypot(b.x - x, b.y - y) ? s : b); return [live.indexOf(n), 'half near S' + n.id + ' (' + (sideName(n) || 'centre') + ')']; }
  if (mode[0] === 'presence') return [0, 'in the room'];
  return [-1, 'unknown'];
}
// zone + accuracy map (0.5 m cells)
const cells = [];
for (let y = 0.25; y < H; y += 0.5) for (let x = 0.25; x < W; x += 0.5) cells.push([+x.toFixed(2), +y.toFixed(2), k >= 3 ? +accuracy(x, y, live).toFixed(2) : 99, zoneOf(x, y)[0]]);
const meanAcc = k >= 3 ? cells.reduce((s, c) => s + Math.min(6, c[2]), 0) / cells.length : null;

// ---------------------------------------------------------------- devices + alerts
const devs = [];
for (const d of Object.values(X.devs)) {
  if (now - d.last > 60000) { delete X.devs[d.key]; continue; }
  d.hits = d.hits.filter((t) => now - t < 120000);
  d.fr = d.fr.filter(([t]) => now - t < 20000);
  const frames = d.fr.reduce((s, [, f]) => s + f, 0);
  const obs = live.map((n) => ({x: n.x, y: n.y, r: d.r[n.id - 1], id: n.id, fresh: now - d.t[n.id - 1] < 6000})).filter((o) => o.r !== null && o.fresh);
  let est = null, zone = '–', zi = -1;
  if (k >= 3 && obs.length >= 3) { const b = locate(obs); est = {x: b.x, y: b.y, err: +accuracy(b.x, b.y, live).toFixed(1)}; [zi, zone] = zoneOf(b.x, b.y); }
  else if (obs.length) { const loud = obs.reduce((a, o) => (o.r > a.r ? o : a)); [zi, zone] = k === 2 ? zoneOf(0, 0, loud.id) : k === 1 ? [0, 'in the room (' + loud.r + ' dBm at S' + loud.id + ')'] : [-1, '–']; }
  const status = X.baseline[d.key] ? 'baseline' : 'new';
  const v = {key: d.key, r: [1, 2, 3, 4].map((id) => (now - d.t[id - 1] < 6000 ? d.r[id - 1] : null)), frames, hits: d.hits.length, est, zone, zi, status, age: Math.round((now - d.last) / 1000)};
  devs.push(v);
  if (X.phase === 'exam' && status === 'new' && now - d.last < 8000) {
    let a = X.alerts.find((x) => x.key === d.key && x.status === 'open');
    const kind = frames >= X.cfg.burst ? 'active' : d.hits.length >= X.cfg.hits ? 'presence' : null;
    if (kind && !a) {
      a = {id: X.nextId++, key: d.key, kind, t: now, status: 'open'};
      X.alerts.unshift(a);
      note((kind === 'active' ? 'ACTIVE USE: ' : 'New phone: ') + 'device ' + d.key + ' · ' + zone + '. An alert is a cue to look, never proof.');
      log('Alert #' + a.id + ' (' + kind + '): ' + d.key + ' · ' + zone + '.');
    } else if (a && kind === 'active' && a.kind === 'presence') { a.kind = 'active'; note('Alert #' + a.id + ' is now ACTIVE USE (' + frames + ' frames in 20 s).'); }
    if (a) Object.assign(a, {zone, zi, est, frames, rssi: v.r, k});
  }
}
if (X.phase === 'baseline' && now - X.phaseT >= X.cfg.baseS * 1000) {
  X.phase = 'exam'; X.phaseT = now;
  const n = Object.keys(X.baseline).length;
  log('Baseline done: ' + n + ' devices ignored (access point, projector, proctor). Exam running.');
  note('Baseline learnt (' + n + ' devices ignored). Exam surveillance running.');
}
flow.set('X', X);

// abnormal conditions -> alarm manager in the hub. In use = P1, new phone / seeker down = P2.
const conds = [];
for (const a of X.alerts) if (a.status === 'open') conds.push({key: 'exam:' + a.id, prio: a.kind === 'active' ? 1 : 2, kind: a.kind === 'active' ? 'inuse' : 'presence',
  src: 'exam', examId: a.id, tag: a.zone && a.zone !== '–' ? a.zone.charAt(0).toUpperCase() + a.zone.slice(1) : 'Room B12', title: a.kind === 'active' ? 'Phone in use' : 'New phone',
  msg: (a.kind === 'active' ? a.frames + ' frames in 20 s from device ' + a.key : 'Device ' + a.key + ' heard ' + X.cfg.hits + '+ times, not in the baseline') + ' · placed with ' + (a.k ?? k) + ' seeker' + ((a.k ?? k) === 1 ? '' : 's') + '. A cue to look, never proof.',
  value: a.kind === 'active' ? a.frames : null, limit: a.kind === 'active' ? X.cfg.burst : null, unit: a.kind === 'active' ? 'frames' : '', t: a.t});
for (const n of nodes) if (!n.never && !n.live && X.lastRx && now - X.lastRx < 5000) conds.push({key: 'seeker:' + n.id, prio: 2, kind: 'seeker', src: 'exam', tag: 'S' + n.id,
  title: 'Exam seeker down', msg: 'No heartbeat from S' + n.id + ' for ' + n.silent + ' s: locating switched to ' + mode[1].toLowerCase() + ' with ' + k + ' seeker' + (k === 1 ? '' : 's') + '.',
  value: n.silent, limit: X.cfg.timeout, unit: 's'});

out[0] = {topic: 'exam', ui: T === 'ui', payload: {
  scenario: 'exam', now, W, H, tables: TABLES, k, mode: mode[0], modeName: mode[1], modeWhy: mode[2], meanAcc,
  phase: X.phase, left: X.phase === 'baseline' ? Math.max(0, Math.ceil(X.cfg.baseS - (now - X.phaseT) / 1000)) : null,
  running: X.phase === 'exam' ? Math.round((now - X.phaseT) / 1000) : null,
  nodes, plan, moves: moves.length, cfg: X.cfg, cells, view: X.view,
  devs: devs.sort((a, b) => (a.status === b.status ? Math.max(...b.r.map((x) => x ?? -120)) - Math.max(...a.r.map((x) => x ?? -120)) : a.status === 'new' ? -1 : 1)),
  alerts: X.alerts.slice(0, 12).map((a) => ({...a, ago: Math.round((now - a.t) / 1000)})),
  log: X.log.map((l) => ({...l, ago: Math.round((now - l.t) / 1000)})),
  acks: X.acks.map((a) => ({...a, ago: Math.round((now - a.t) / 1000)})),
  ignored: Object.keys(X.baseline).length,
  rxAge: X.lastRx ? now - X.lastRx : null, live: !!X.lastRx && now - X.lastRx < 5000,
  cmdLog: X.cmdLog.slice(0, 10).map((e) => ({...e, ago: Math.round((now - e.t) / 1000)})),
  conds,
}};
node.status({fill: k >= 3 ? 'green' : k ? 'yellow' : 'red', shape: 'dot', text: k + '/4 seekers · ' + mode[1]});
return out;
