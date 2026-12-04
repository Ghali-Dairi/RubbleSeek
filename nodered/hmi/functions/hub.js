// RubbleSeek HMI hub: alarm manager (ISA-18.2 life cycle) + fan-out to the widgets.
// Inputs: rescue view (core), exam view (exam controller), tour view, broker status (status node),
//         alarm actions from the Alerts page ({topic: 'ui', payload: {to: 'alarm', do: 'ack'|'ackAll'|'resolve'}}),
//         the 1 s tick.
// Alarm life cycle: a condition appears -> RAISED (unacknowledged, blinking). Ack -> steady. The condition goes away ->
//   CLEARED (returned to normal): removed if acknowledged, otherwise kept until acknowledged. Resolve -> closed by the
//   operator; a condition that is still present stays shelved until it goes away (no re-raise loop).
// Outputs: 1 rescue-theme widgets, 2 exam widgets, 3 header (all pages), 4 exam resolutions -> exam controller,
//          5 alarm journal CSV, 6 live-reading widgets only (fast path between the 1 Hz full refreshes).
const now = Date.now();
const H = context.get('H') || {r: null, x: null, tour: null, alarms: {}, journal: [], seq: 1, shelved: {},
  avail: {live: 0, total: 0, xlive: 0, since: now}, broker: {ok: null, text: 'unknown', t: 0}, sent: 0};
const out = [null, null, null, [], [], null];
const T = msg.topic || '';
const p = msg.payload;

const fmtV = (a) => (a.value === null || a.value === undefined ? '' : a.value + (a.unit ? ' ' + a.unit : ''));
const journal = (type, a, by, extra) => {
  const j = {t: now, type, id: a.id, key: a.key, prio: a.prio, src: a.src, tag: a.tag, title: a.title, value: fmtV(a), by: by || '', note: extra || ''};
  H.journal = [j, ...H.journal].slice(0, 500);
  out[4].push({payload: [new Date(now).toISOString(), type, 'P' + a.prio, a.src, a.tag, a.title, j.value, (by || '').replace(/,/g, ' '), (extra || '').replace(/,/g, ' ')].join(',')});
};

if (T === 'rescue') H.r = p;
else if (T === 'exam') H.x = p;
else if (T === 'tour') H.tour = p;
else if (msg.status && msg.status.source) {
  // status node on the MQTT nodes: "connected" / "disconnected" / "connecting"
  const txt = String(msg.status.text || '');
  H.broker = {ok: msg.status.fill === 'green', text: txt.includes('disconnected') ? 'disconnected' : txt.includes('connecting') ? 'connecting' : txt.includes('connected') ? 'connected' : txt, t: now};
} else if (T === 'ui' && p && p.to === 'alarm') {
  const by = String(p.by || 'Operator').slice(0, 40);
  const acts = p.do === 'ackAll' ? Object.values(H.alarms).filter((a) => !a.acked) : [H.alarms[p.key]].filter(Boolean);
  for (const a of acts) {
    if (p.do === 'ack' || p.do === 'ackAll') {
      if (a.acked) continue;
      a.acked = true; a.ackBy = by; a.ackAt = now;
      journal('ACK', a, by);
      if (a.state === 'rtn') delete H.alarms[a.key];
    } else if (p.do === 'resolve') {
      const outcome = a.src === 'exam' && p.outcome === 'found' ? 'found' : 'nothing';
      if (a.src === 'exam' && a.examId) out[3].push({topic: 'ui', payload: {do: 'resolve', id: a.examId, outcome, by}});
      journal('RESOLVED', a, by, a.src === 'exam' ? (outcome === 'found' ? 'phone found' : 'checked, nothing') : '');
      delete H.alarms[a.key];
      H.shelved[a.key] = true;             // still present? stay closed until the condition goes away
    }
  }
}

// ---------------------------------------------------------------- conditions -> alarms (every message)
const conds = [...((H.r && H.r.conds) || []), ...((H.x && H.x.conds) || [])];
const present = new Map(conds.map((c) => [c.key, c]));
for (const k of Object.keys(H.shelved)) if (!present.has(k)) delete H.shelved[k];
for (const c of conds) {
  if (H.shelved[c.key]) continue;
  let a = H.alarms[c.key];
  if (!a) {
    a = H.alarms[c.key] = {...c, id: H.seq++, raisedAt: c.t || now, count: 1, state: 'active', acked: false, peak: c.value ?? null};
    journal('RAISED', a);
    continue;
  }
  if (a.state === 'rtn') { a.state = 'active'; a.count++; a.acked = false; a.ackBy = null; journal('RAISED', a, '', 'again'); }
  if (c.prio < a.prio) { a.acked = false; a.ackBy = null; journal('ESCALATED', {...a, prio: c.prio, title: c.title}); }
  const num = typeof c.value === 'number';
  Object.assign(a, {prio: c.prio, title: c.title, tag: c.tag, msg: c.msg, value: c.value, limit: c.limit, unit: c.unit, kind: c.kind, examId: c.examId});
  if (num) a.peak = a.peak === null || a.peak === undefined ? c.value : (c.unit === 's' || c.unit === 'frames' || c.unit === 'cmd' || c.unit === 'dBm' && c.kind === 'victim' ? Math.max(a.peak, c.value) : Math.min(a.peak, c.value));
}
for (const a of Object.values(H.alarms)) {
  if (present.has(a.key) || a.state !== 'active') continue;
  const xa = a.src === 'exam' && a.examId && H.x ? (H.x.alerts || []).find((e) => e.id === a.examId) : null;
  if (xa && xa.status !== 'open') {        // closed on the Exam page: the proctor saw it, so it leaves the list
    journal('CLOSED', a, xa.by || 'Proctor', xa.status === 'found' ? 'phone found' : 'checked, nothing');
    delete H.alarms[a.key];
    continue;
  }
  a.state = 'rtn'; a.rtnAt = now;
  journal('CLEARED', a);
  if (a.acked) delete H.alarms[a.key];
}
context.set('H', H);

// ---------------------------------------------------------------- send: at once after an operator action, right after
// new seeker data (track 2 Hz, events, status) at most every 100 ms (the seeker sends ~3 updates a second), and on the 1 s tick as a heartbeat.
// (Sending only on the tick added up to ~1.6 s of lag between the seeker and the screen.)
const fresh = (T === 'rescue' || T === 'exam') && now - (H.lastSend || 0) >= 100;
const op = msg.ui || (T === 'ui') || (T === 'tour' && msg.ui);
const immediate = op || fresh;
if (T !== 'tick' && !immediate) return null;
const fastOnly = T !== 'tick' && !op;     // new seeker data: only the widgets that show it live (bandwidth: ~18 widgets x 4 Hz otherwise)
H.lastSend = now;
if (T === 'tick') {
  H.avail.total++;
  if (H.r && H.r.live) H.avail.live++;
  if (H.x && H.x.live) H.avail.xlive++;
}
const list = Object.values(H.alarms).sort((a, b) => (a.acked - b.acked) || (a.prio - b.prio) || (a.state === 'rtn') - (b.state === 'rtn') || b.raisedAt - a.raisedAt)
  .map((a) => ({...a, ago: Math.round((now - a.raisedAt) / 1000)}));
const act = list.filter((a) => a.state === 'active');
const counts = {
  p1: act.filter((a) => a.prio === 1).length, p2: act.filter((a) => a.prio === 2).length,
  unackP1: list.filter((a) => a.prio === 1 && !a.acked).length, unackP2: list.filter((a) => a.prio === 2 && !a.acked).length,
  unack: list.filter((a) => !a.acked).length, total: list.length,
};
const top = list.filter((a) => a.state === 'active').sort((a, b) => (a.prio - b.prio) || (a.acked - b.acked) || b.raisedAt - a.raisedAt)[0] || null;
// 24 h summary from the journal
const day = H.journal.filter((j) => now - j.t < 86400000);
const raised = day.filter((j) => j.type === 'RAISED');
const ackT = [], fixT = [];
for (const j of day) {
  const r = raised.find((x) => x.id === j.id && x.t <= j.t);
  if (!r) continue;
  if (j.type === 'ACK') ackT.push(j.t - r.t);
  if (j.type === 'CLEARED' || j.type === 'RESOLVED' || j.type === 'CLOSED') fixT.push(j.t - r.t);
}
const mean = (a) => (a.length ? Math.round(a.reduce((s, v) => s + v, 0) / a.length / 1000) : null);
const byKind = {};
for (const j of raised) byKind[j.title] = (byKind[j.title] || 0) + 1;
const summary = {
  raised: raised.length, p1: raised.filter((j) => j.prio === 1).length, p2: raised.filter((j) => j.prio === 2).length,
  mtta: mean(ackT), mttr: mean(fixT), open: list.length,
  byKind: Object.entries(byKind).sort((a, b) => b[1] - a[1]).map(([k, n]) => ({k, n})),
  avail: H.avail.total ? Math.round(H.avail.live / H.avail.total * 1000) / 10 : null,
  xavail: H.avail.total ? Math.round(H.avail.xlive / H.avail.total * 1000) / 10 : null,
  since: H.avail.since,
};
const A = {list, counts, top, journal: H.journal.slice(0, 200), summary};

const r = H.r, x = H.x;
const sim = r && r.sim ? r.sim : null;
const mode = sim ? sim.mode : 'unknown';
// link: gateway LWT on GUID/gateway, or no telemetry for 5 s
let reason = '';
if (!r) reason = 'waiting for Node-RED';
else if (r.gateway === 'offline') reason = 'gateway offline (last will)';
else if (r.gateway === 'device-lost') reason = 'seeker unplugged';
else if (!r.st) reason = 'no telemetry yet';
else if (!r.live) reason = 'no telemetry for ' + Math.round(r.age / 1000) + ' s';
const link = {live: !!(r && r.live), reason, gateway: r ? r.gateway : 'unknown', age: r ? r.age : null, mode, broker: H.broker,
  exam: !!(x && x.live), examAge: x ? x.rxAge : null};
const INSP = flow.get('INSP') || {};
const insp = Object.entries(INSP).map(([k, e]) => ({topic: k, dir: e.dir, qos: e.qos, n: e.n, retain: e.retain,
  rate: e.times.filter((t) => now - t < 10000).length / 10, ago: (now - e.t) / 1000, payload: e.payload}))
  .sort((a, b) => (a.dir === b.dir ? a.topic.localeCompare(b.topic) : a.dir === 'in' ? -1 : 1));
const xs = x ? {k: x.k, live: x.live, rxAge: x.rxAge, modeName: x.modeName, phase: x.phase, devs: (x.devs || []).length,
  nodes: (x.nodes || []).map((n) => ({id: n.id, live: n.live, never: !!n.never, silent: n.silent})), cmdLog: x.cmdLog,
  open: (x.alerts || []).filter((a) => a.status === 'open').length} : null;
const tour = H.tour;

out[0] = {topic: 'hmi', payload: {now, r, a: A, tour, link, insp, xs, stale: !link.live}};
out[1] = {topic: 'hmi', payload: {now, x, a: A, link, stale: !(x && x.live)}};
out[2] = {topic: 'header', payload: {now, counts, top, unackP1: list.filter((a) => a.prio === 1 && !a.acked).map((a) => a.key), link,
  tour: tour && tour.run ? {step: tour.run.i + 1, of: tour.run.of, title: tour.run.title, stepTitle: tour.run.stepTitle, page: tour.run.page, key: tour.run.key} : null}};
node.status({fill: counts.unackP1 ? 'red' : counts.total ? 'yellow' : 'green', shape: 'dot', text: `P1 ${counts.p1} · P2 ${counts.p2} · unack ${counts.unack}`});
if (fastOnly) {
  out[5] = T === 'rescue' ? out[0] : null;
  out[0] = null; out[2] = null;
  if (T !== 'exam') out[1] = null;
}
return out;
