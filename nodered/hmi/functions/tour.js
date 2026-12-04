// Demo tours and single scenarios (Simulation page).
// A tour is a list of steps; each step runs timed actions on the simulator (GUID/sim), the rescue core or the exam
// controller, exactly as an operator would, then narrates "now / you should see / next". Loop = unattended stand.
// Inputs: 1 s tick, GUID/sim/state (data mode + scenario acks), clicks {topic: 'ui', payload: {to: 'tour', do}}.
// Outputs: 1 view + alarm actions -> hub, 2 scenarios -> GUID/sim, 3 -> rescue core, 4 -> exam controller.
const now = Date.now();
const V = context.get('V') || {run: null, active: 'normal', since: now, log: [], sim: null};
const out = [[], [], [], []];
const T = msg.topic || '';
const p = msg.payload || {};

// actions: [seconds into the step, target, payload]. Targets: sim (simulator), r (rescue core), x (exam), a (alarms)
const NORMAL = [[0, 'sim', {scenario: 'normal'}], [0, 'sim', {scenario: 'team-leaves'}], [0, 'sim', {scenario: 'ack-ok'}],
  [0, 'sim', {scenario: 'replug'}], [0, 'r', {do: 'device', c: {cmd: 'stop'}}],
  [0, 'r', {do: 'debris', debris: {mat: 'earth', depth: 50}, lora: {sf: 0, cpDist: 400}}]];
const RESCUE = [
  {key: 'survey', chip: 'scan', page: 'overview', s: 18, title: 'Site survey',
    now: 'The seeker listens passively to the Wi-Fi probe requests and BLE adverts that phones send on their own.',
    expect: 'Overview: 5 phones heard, every value neutral (no alarm). LIVE in the header, the data path is animated.',
    act: [...NORMAL, [0, 'r', {do: 'rule', rule: {on: true, level: -70, hold: 20}}], [0, 'r', {do: 'rearm'}], [0, 'r', {do: 'clearTeam'}]]},
  {key: 'bury', chip: 'debris', page: 'overview', s: 18, title: 'Phone buried under concrete',
    now: 'The team reports concrete blocks, about 50 cm deep, over the victims.',
    expect: 'Debris card: −15 dB for Wi-Fi/BLE, distance ranges corrected; phone C loses 15 dB on the seeker.',
    act: [[0, 'r', {do: 'debris', debris: {mat: 'block', depth: 50}}]]},
  {key: 'team', chip: 'team', page: 'overview', s: 20, title: 'Team phone next to the seeker',
    now: 'A rescuer\'s own phone (G) is 1–2 m from the seeker. At −50 dBm it would look like a victim.',
    expect: 'Phone G becomes the strongest. At 9 s the tour presses "Ignore team phones": G is tagged TEAM and never alerts.',
    act: [[0, 'sim', {scenario: 'team-phone'}], [9, 'r', {do: 'learnTeam'}]]},
  {key: 'track', chip: 'track', page: 'overview', s: 20, title: 'Tracking the buried phone',
    now: 'The rescuer tracks phone C and climbs onto the pile above it.',
    expect: 'Hero dials rise (proximity, RSSI, buzzer pitch). The tracking card says HOTTER. The trend climbs into the alert band.',
    act: [[0, 'sim', {scenario: 'victim-near'}], [0, 'r', {do: 'device', c: {cmd: 'track', id: 'C'}}]]},
  {key: 'alert', chip: 'P1', page: 'alerts', s: 26, title: 'Victim alert',
    now: 'Phone C stays at −70 dBm or stronger. The rule in Node-RED waits 20 s: a person who is not moving.',
    expect: '◆ P1 Victim alert · Phone C blinks in the header and on the Alerts page. The seeker sounds its alarm, LCD "!! VICTIM? C".',
    act: []},
  {key: 'mark', chip: 'mark', page: 'spots', s: 18, title: 'Mark the find',
    now: 'The rescuer presses MARK on the seeker. The base acknowledges the alarm and sends a team.',
    expect: 'Rescue spots: a new spot DIG HERE, then TEAM ON SITE. The alarm stops blinking (ACK by Demo tour in the journal).',
    act: [[2, 'r', {do: 'device', c: {cmd: 'mark'}}], [6, 'a', {to: 'alarm', do: 'ackAll', by: 'Demo tour'}], [11, 'r', {do: 'spot', spot: 'last', status: 1}]]},
  {key: 'found', chip: 'found', page: 'spots', s: 14, title: 'Person found',
    now: 'The team reaches the victim.',
    expect: 'The spot turns green: PERSON FOUND. The victim alarm is resolved and leaves the list (RESOLVED in the journal).',
    act: [[0, 'r', {do: 'spot', spot: 'last', status: 2}], [3, 'a', {to: 'alarm', do: 'resolve', key: 'victim:C', by: 'Demo tour'}],
      [6, 'r', {do: 'device', c: {cmd: 'stop'}}], [6, 'sim', {scenario: 'victim-far'}]]},
  {key: 'unplug', chip: 'unplug', page: 'devices', s: 20, title: 'Seeker unplugged',
    now: 'The USB cable between the seeker and the laptop is pulled. The gateway publishes "device-lost".',
    expect: 'Header: LINK LOST. Panels grey out with a violet STALE pill, the data path stops after the gateway, ▲ P2 Seeker unplugged.',
    act: [[0, 'sim', {scenario: 'unplug'}]]},
  {key: 'replug', chip: 'reboot', page: 'devices', s: 16, title: 'Seeker back · reboot',
    now: 'The cable is plugged back in. The ESP32 restarts and the gateway reconnects by itself.',
    expect: 'LIVE again. Letters restart from A, alerts re-armed, team list cleared, the debris loss is re-sent (command log).',
    act: [[0, 'sim', {scenario: 'replug'}]]},
];
const LINKS = [
  {key: 'normal', chip: 'normal', page: 'overview', s: 12, title: 'Normal search',
    now: 'Everything works: telemetry every second, every command acknowledged.',
    expect: 'LIVE, no alarm, all hops of the data path green.', act: NORMAL},
  {key: 'ackloss', chip: 'no ack', page: 'devices', s: 24, title: 'Commands lost on the link',
    now: 'The seeker still talks, but commands from the base are lost on the way.',
    expect: 'Command log: MUTE and PING stay PENDING. After 4 s: ▲ P2 Commands not acknowledged.',
    act: [[0, 'sim', {scenario: 'ack-loss'}], [2, 'r', {do: 'device', c: {cmd: 'mute', on: true}}], [5, 'r', {do: 'device', c: {cmd: 'ping'}}]]},
  {key: 'ackok', chip: 'acks', page: 'devices', s: 14, title: 'Link recovers',
    now: 'The link works again.',
    expect: 'MUTE OFF is acknowledged with its round-trip time; the P2 alarm returns to normal (CLEARED in the journal).',
    act: [[0, 'sim', {scenario: 'ack-ok'}], [1, 'r', {do: 'device', c: {cmd: 'mute', on: false}}]]},
  {key: 'lora', chip: 'LoRa', page: 'overview', s: 20, title: 'Command post 3 km away',
    now: 'Deep reinforced concrete (1 m) and a command post 3 km away, radio forced to SF7.',
    expect: 'Debris −54 dB: phone C is no longer heard. LoRa margin below zero: ▲ P2 LoRa link margin low.',
    act: [[0, 'r', {do: 'debris', debris: {mat: 'rc', depth: 100}, lora: {cpDist: 3000, sf: 7}}]]},
  {key: 'auto', chip: 'auto SF', page: 'overview', s: 16, title: 'Automatic spreading factor',
    now: 'The radio is set back to automatic.',
    expect: 'Auto picks SF12: slower packets (~1.3 s on air) but +11 dB margin; the LoRa alarm clears.',
    act: [[0, 'r', {do: 'lora', lora: {sf: 0}}]]},
  {key: 'restore', chip: 'normal', page: 'overview', s: 10, title: 'Back to normal',
    now: 'Earth-brick debris, command post 400 m away.', expect: 'Every value back to normal; phone C heard again.',
    act: [[0, 'r', {do: 'debris', debris: {mat: 'earth', depth: 50}, lora: {sf: 0, cpDist: 400}}]]},
];
const EXAM = [
  {key: 'room', chip: 'room', page: 'exam', s: 14, title: 'Room ready',
    now: 'Four seekers in the corners of room B12 send a heartbeat every second.',
    expect: 'Exam room: 4 of 4 seekers online, nearest-table locating, no alert.',
    act: [[0, 'sim', {scenario: 'exam-reset'}], [0, 'x', {do: 'stop'}], [0, 'x', {do: 'cfg', cfg: {baseS: 15, auto: true, timeout: 5}}],
      [2, 'x', {do: 'students', on: false}]]},
  {key: 'baseline', chip: 'baseline', page: 'exam', s: 18, title: 'Learning the empty room',
    now: 'The proctor starts the session while the room is empty.',
    expect: 'Baseline countdown (15 s): the access point, the projector and the proctor\'s phone become known devices.',
    act: [[0, 'x', {do: 'start'}]]},
  {key: 'inuse', chip: 'P1', page: 'exam', s: 22, title: 'Phone in use at table B3',
    now: 'A student at B3 starts using a phone: a burst of data frames.',
    expect: 'Within ~10 s: ▲ New phone, then ◆ P1 Phone in use near B3 (magenta, ±1.5–3 m: a neighbouring table is possible). A cue to look, never proof.',
    act: [[0, 'sim', {scenario: 'exam-phone-in-use', table: 'B3'}]]},
  {key: 'standby', chip: 'P2', page: 'exam', s: 18, title: 'Phone on standby at D5',
    now: 'Another phone, in a bag at D5, only sends a probe from time to time.',
    expect: '▲ P2 New phone near D5 after 3 hits in 2 min (blue triangle): presence only, lower priority than in use.',
    act: [[0, 'sim', {scenario: 'exam-phone-standby', table: 'D5'}]]},
  {key: 'down', chip: 'S2 down', page: 'exam', s: 24, title: 'Seeker S2 fails',
    now: 'The power bank of S2 is empty: its heartbeat stops.',
    expect: 'After 5 s: ▲ P2 Exam seeker down. Locating switches to six zones; S1, S3, S4 get a new layout (dashed targets).',
    act: [[0, 'sim', {scenario: 'exam-seeker-down', id: 2}]]},
  {key: 'back', chip: 'S2 back', page: 'exam', s: 16, title: 'S2 back online',
    now: 'S2 gets a new power bank.',
    expect: 'The heartbeat is back: the alarm clears, locating returns to the nearest table, seekers go back to the corners.',
    act: [[0, 'sim', {scenario: 'exam-seeker-back', id: 2}]]},
  {key: 'close', chip: 'close', page: 'alerts', s: 14, title: 'Proctor checks the desks',
    now: 'The proctor walks to the two desks and closes the alerts.',
    expect: 'Both alerts closed as "phone found" (exam report CSV): CLOSED in the journal, the list is empty.',
    act: [[0, 'x', {do: 'resolveAll', outcome: 'found', by: 'Demo tour'}], [4, 'x', {do: 'stop'}], [4, 'x', {do: 'students', on: true}]]},
];
const TOURS = [
  {id: 'full', title: 'Full demo tour', desc: 'Rescue search, link faults and the exam room, chained with recoveries. Hands-free.', steps: [...RESCUE, ...LINKS, ...EXAM]},
  {id: 'rescue', title: 'Rescue search', desc: 'Survey, debris, team phones, tracking, victim alert, mark, person found, seeker unplugged.', steps: RESCUE},
  {id: 'links', title: 'Link & radio faults', desc: 'Commands lost on the link, recovery, LoRa margin too low at 3 km, automatic SF.', steps: LINKS},
  {id: 'exam', title: 'Exam room drill', desc: 'Baseline, a phone in use, a phone on standby, a seeker failure and re-layout, closing.', steps: EXAM},
];
const SCEN = [
  {id: 'normal', kind: 'n', title: 'Normal', desc: '5 phones, earth-brick debris, LoRa 400 m auto SF, every link up.', act: NORMAL},
  {id: 'phone-appears', kind: 'i', title: 'Phone appears', desc: 'A phone deeper in the pile (F) starts advertising at −86 dBm.', act: [[0, 'sim', {scenario: 'phone-appears'}]]},
  {id: 'buried', kind: 'i', title: 'Buried deeper', desc: 'Reinforced concrete, 1 m: −54 dB on Wi-Fi/BLE, victim C is lost.', act: [[0, 'r', {do: 'debris', debris: {mat: 'rc', depth: 100}}]]},
  {id: 'concrete', kind: 'i', title: 'Concrete blocks', desc: 'Concrete blocks, 50 cm: −15 dB, distances corrected.', act: [[0, 'r', {do: 'debris', debris: {mat: 'block', depth: 50}}]]},
  {id: 'victim-near', kind: 'c', title: 'Victim near', desc: 'Track phone C while the rescuer stands on the pile: victim alert after the hold time.', act: [[0, 'sim', {scenario: 'victim-near'}], [0, 'r', {do: 'device', c: {cmd: 'track', id: 'C'}}]]},
  {id: 'mark', kind: 'i', title: 'Mark a find', desc: 'Press MARK on the seeker: a new spot, DIG HERE.', act: [[0, 'r', {do: 'device', c: {cmd: 'mark'}}]]},
  {id: 'team-phone', kind: 'i', title: 'Team phone nearby', desc: 'A rescuer\'s phone (G) at −50 dBm next to the seeker.', act: [[0, 'sim', {scenario: 'team-phone'}]]},
  {id: 'ignore-team', kind: 'n', title: 'Ignore team phones', desc: 'Every phone stronger than −60 dBm goes on the team list.', act: [[0, 'r', {do: 'learnTeam'}]]},
  {id: 'unplug', kind: 'c', title: 'Seeker unplugged', desc: 'USB cable pulled: no more telemetry, LINK LOST, STALE.', act: [[0, 'sim', {scenario: 'unplug'}]]},
  {id: 'replug', kind: 'n', title: 'Seeker back', desc: 'Cable back in: the ESP32 reboots, the gateway reconnects.', act: [[0, 'sim', {scenario: 'replug'}]]},
  {id: 'ack-loss', kind: 'i', title: 'Command / ack loss', desc: 'Commands are lost on the link: no effect, no ack.', act: [[0, 'sim', {scenario: 'ack-loss'}], [0, 'r', {do: 'device', c: {cmd: 'ping'}}]]},
  {id: 'ack-ok', kind: 'n', title: 'Acks restored', desc: 'Commands reach the seeker again.', act: [[0, 'sim', {scenario: 'ack-ok'}], [0, 'r', {do: 'device', c: {cmd: 'ping'}}]]},
  {id: 'lora-far', kind: 'i', title: 'LoRa at 3 km, SF7', desc: 'Command post 3 km away, SF forced to 7: link margin too low.', act: [[0, 'r', {do: 'debris', debris: {mat: 'rc', depth: 100}, lora: {cpDist: 3000, sf: 7}}]]},
  {id: 'lora-auto', kind: 'n', title: 'LoRa auto SF', desc: 'Back to the automatic spreading factor.', act: [[0, 'r', {do: 'lora', lora: {sf: 0}}]]},
  {id: 'exam-start', kind: 'n', title: 'Exam: start session', desc: 'New session, 15 s baseline of the empty room.', act: [[0, 'x', {do: 'stop'}], [0, 'x', {do: 'cfg', cfg: {baseS: 15}}], [0, 'x', {do: 'start'}]]},
  {id: 'exam-in-use', kind: 'c', title: 'Exam: phone in use', desc: 'A phone in use at table B3 (data burst).', act: [[0, 'sim', {scenario: 'exam-phone-in-use', table: 'B3'}]]},
  {id: 'exam-standby', kind: 'i', title: 'Exam: phone on standby', desc: 'A phone on standby at table D5 (presence).', act: [[0, 'sim', {scenario: 'exam-phone-standby', table: 'D5'}]]},
  {id: 'exam-down', kind: 'i', title: 'Exam: seeker S2 down', desc: 'S2 stops its heartbeat: six zones, new layout.', act: [[0, 'sim', {scenario: 'exam-seeker-down', id: 2}]]},
  {id: 'exam-back', kind: 'n', title: 'Exam: S2 back', desc: 'S2 heartbeat back: nearest table again.', act: [[0, 'sim', {scenario: 'exam-seeker-back', id: 2}]]},
  {id: 'exam-reset', kind: 'n', title: 'Exam: reset room', desc: 'Seekers back in the corners, session ended.', act: [[0, 'sim', {scenario: 'exam-reset'}], [0, 'x', {do: 'stop'}]]},
];

const simOk = !!(V.sim && V.sim.mode === 'simulated');
const fire = ([, target, payload]) => {
  if (target === 'sim') {
    if (!simOk) return;
    out[1].push({topic: '__GUID__/sim', payload, dir: 'out'});
    V.log = [{t: now, scenario: payload.scenario, args: payload.table || payload.id || '', ack: null}, ...V.log].slice(0, 12);
  } else if (target === 'r') out[2].push({topic: 'ui', payload});
  else if (target === 'x') out[3].push({topic: 'ui', payload});
  else if (target === 'a') out[0].push({topic: 'ui', payload});
};
const stepAt = (run) => TOURS.find((t) => t.id === run.id).steps[run.i];
const startStep = (run) => { run.t = now; run.fired = []; const st = stepAt(run); V.active = st.key; V.since = now; };
const runDue = (run) => {
  const st = stepAt(run);
  st.act.forEach((a, i) => { if (!run.fired.includes(i) && now - run.t >= a[0] * 1000) { run.fired.push(i); fire(a); } });
};

if (T.endsWith('/sim/state')) {
  V.sim = {...p, rx: now};
  const e = V.log.find((x) => x.scenario === p.last && !x.ack);
  if (e && p.t >= e.t - 2000) e.ack = {ok: p.ok, info: p.info, rtt: Math.max(0, now - e.t)};
} else if (T === 'ui') {
  if (p.do === 'tour' && p.id) {
    V.run = {id: p.id, loop: !!p.loop, i: 0, t0: now};
    startStep(V.run); runDue(V.run);
  } else if (p.do === 'stopTour') {
    V.run = null;
  } else if (p.do === 'scenario') {
    const sc = SCEN.find((s) => s.id === p.id);
    if (sc) { V.run = null; sc.act.forEach(fire); V.active = sc.id; V.since = now; }
  }
} else if (T === 'tick' && V.run) {
  const tour = TOURS.find((t) => t.id === V.run.id);
  runDue(V.run);
  if (now - V.run.t >= stepAt(V.run).s * 1000) {
    V.run.i++;
    if (V.run.i >= tour.steps.length) {
      if (V.run.loop) { V.run.i = 0; V.run.t0 = now; startStep(V.run); runDue(V.run); }
      else { V.run = null; NORMAL.forEach(fire); V.active = 'normal'; V.since = now; }
    } else { startStep(V.run); runDue(V.run); }
  }
}
context.set('V', V);

// ---------------------------------------------------------------- view
const total = (t) => t.steps.reduce((s, x) => s + x.s, 0);
let run = null;
if (V.run) {
  const tour = TOURS.find((t) => t.id === V.run.id);
  const st = tour.steps[V.run.i];
  const done = tour.steps.slice(0, V.run.i).reduce((s, x) => s + x.s, 0) + (now - V.run.t) / 1000;
  const next = tour.steps[V.run.i + 1] || (V.run.loop ? tour.steps[0] : null);
  let acc = 0;
  run = {id: tour.id, title: tour.title, loop: V.run.loop, i: V.run.i, of: tour.steps.length, key: st.key, page: st.page,
    stepTitle: st.title, narration: st.now, expect: st.expect, chip: st.chip,
    next: next ? {title: next.title, chip: next.chip} : null, progress: Math.min(1, done / total(tour)),
    stepLeft: Math.max(0, Math.ceil(st.s - (now - V.run.t) / 1000)), left: Math.max(0, Math.ceil(total(tour) - done)),
    marks: tour.steps.slice(0, -1).map((x) => ((acc += x.s) / total(tour)) * 100)};
}
out[0].push({topic: 'tour', ui: T === 'ui', payload: {
  now, sim: V.sim, simOk, active: V.active, since: V.since, run,
  tours: TOURS.map((t) => ({id: t.id, title: t.title, desc: t.desc, seconds: total(t), steps: t.steps.map((s) => ({title: s.title, chip: s.chip, s: s.s}))})),
  scenarios: SCEN.map((s) => ({id: s.id, title: s.title, desc: s.desc, kind: s.kind})),
  log: V.log.map((e) => ({...e, ago: Math.round((now - e.t) / 1000)})),
}});
node.status(run ? {fill: 'blue', shape: 'dot', text: `${run.title} ${run.i + 1}/${run.of} · ${run.stepTitle}`} : {fill: 'grey', shape: 'ring', text: simOk ? 'idle (simulator ready)' : 'no simulator'});
return out;
