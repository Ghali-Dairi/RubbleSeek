// MQTT topic inspector: every message in (mqtt in nodes) and out (commands, exam commands, demo scenarios).
// Keeps, per topic: direction, QoS, count, the arrival times of the last 10 s (rate) and the last payload.
// The hub reads flow 'INSP' once per second for the Devices page (inspector + data-path rates).
const I = flow.get('INSP') || {};
const now = Date.now();
const T = msg.topic || '';
if (!T.includes('/')) return null;
const key = T.split('/').slice(1).join('/');
const e = I[key] || {n: 0, times: [], dir: msg.dir || 'in'};
e.n++; e.t = now; e.qos = msg.qos ?? (e.dir === 'out' ? 1 : 0); e.payload = msg.payload;
e.retain = !!msg.retain;
e.times = [...e.times.filter((x) => now - x < 10000), now];
I[key] = e;
flow.set('INSP', I);
return null;
