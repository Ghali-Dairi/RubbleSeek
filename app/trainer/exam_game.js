// Exam scenario ("Phone check", game/DESIGN.md §2.2): baseline learning, seated students, fixed seekers S1-S4 that
// report every second, presence / active-use alerts with a zone and an uncertainty disc, the proctor's handheld S5
// that starts hotter/colder only inside the alert's area, and the decision at one desk.
// Radio and locating: exam_model.js (= app/room.js, app/sim.js, config.h, exam.js). Handheld guidance: physics.js
// createSeeker() (the same Kalman / trend / buzzer pipeline as the rescue seeker) fed by the room's propagation model.
import {calibrate, createRoomRadio, defaultLayout, EXAM, locate, MODES, rankTables, relayout, zoneName} from './exam_model.js';
import {createSeeker} from './physics.js';
import {toRoom, toWorld} from './classroom.js';

const BASELINE_GAME_S = 12;           // the 5-minute baseline, fast-forwarded (shown as 5:00 -> 0:00)
const SEAT_S = 2.4;
const WALL_DB = 10;                   // the corridor wall
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);

export function createExamGame({mission, room, dom, toast, audio}) {
  const radio = createRoomRadio(1000 + mission.n * 17);
  const layout = defaultLayout();
  const tableOf = (label) => layout.tables.find((t) => t.label === label);
  // devices: positions in room coordinates (a bag by the chair, or the corridor)
  const devs = mission.devices.map((d) => {
    const t = d.desk && tableOf(d.desk);
    const rx = t ? t.x + 0.32 : d.corridor.x;
    const ry = t ? t.y + 0.3 : d.corridor.y;
    const [wx, wz] = toWorld(rx, ry);
    return {...d, rx, ry, pos: [wx, 0.45, wz], place: d.desk || 'corridor', wall: d.corridor ? WALL_DB : 0,
      ema: [null, null, null, null], seenT: [-99, -99, -99, -99], hits: [], fr: [], alert: null, out: false, resolved: null};
  });
  const shadow = (d, id) => (d.corridor ? Math.min(0, radio.shadowOf(d.place, id)) : radio.shadowOf(d.place, id));
  // the handheld hears the same devices through the same room model (app/sim.js patrol: rssiAt(p0 + shadow, d, 2.5))
  const handPhones = devs.map((d) => ({
    key: d.key, kind: 'victim', on: d.state !== 'flight', noWifi: d.kind === 'watch', pos: d.pos,
    rssi: (P, S) => radio.rssiAt(d.p0 + 0.5 * shadow(d, 5) - d.wall, Math.hypot(P[0] - S[0], P[1] - S[1], P[2] - S[2]), 2.5),
  }));
  const eng = createSeeker({phones: handPhones});
  for (const p of handPhones) p.on = false;          // nothing transmits before the exam starts
  const live = new Set([1, 2, 3, 4]);
  const liveLayout = () => ({...layout, seekers: layout.seekers.filter((s) => live.has(s.id))});
  let model = calibrate(liveLayout(), radio.links(liveLayout()));
  const S = {
    phase: 'baseline', t: 0, examT: 0, next: 0, alerts: [], nextId: 1, focus: null, calm: 100, hover: 0,
    falseAcc: 0, checks: 0, learned: [], decisions: [], inArea: false, failDone: false, relayoutAt: -1,
    nearDesk: null, busy: false, ended: false, ignored: 0,
  };
  const BASE = [['Projector', 1.5], ['Wi-Fi access point', 4.5], ['Your own phone', 8]];
  const pois = (m) => {
    let k = 0;
    let p = Math.exp(-m);
    const u = radio.rnd();
    let c = p;
    while (u > c && k < 12) {
      k++;
      p *= m / k;
      c += p;
    }
    return k;
  };

  function report() {
    // one EXAM_REPORT_MS tick: every live seeker reports what it heard in the last second
    for (const d of devs) {
      if (d.state === 'flight' || d.out || S.examT < d.t) continue;
      let anyHeard = false;
      let hit = false;
      for (const s of layout.seekers) {
        if (!live.has(s.id)) continue;
        const r = radio.rssiAt(d.p0 + shadow(d, s.id) - d.wall, Math.hypot(d.rx - s.x, d.ry - s.y), 2);
        if (r <= EXAM.SENS || radio.rnd() > 0.75) continue;
        anyHeard = true;
        const i = s.id - 1;
        d.ema[i] = d.ema[i] == null ? r : d.ema[i] + 0.35 * (r - d.ema[i]);
        d.seenT[i] = S.examT;
        if (r >= EXAM.ALERT_MIN_RSSI) hit = true;
      }
      if (hit) d.hits.push(S.examT);
      if (anyHeard && d.state === 'use') d.fr.push([S.examT, pois(2.6)]);
      d.hits = d.hits.filter((x) => S.examT - x <= EXAM.ALERT_WINDOW_S);
      d.fr = d.fr.filter(([x]) => S.examT - x <= EXAM.BURST_WINDOW_S);
      const frames = d.fr.reduce((a, [, n]) => a + n, 0);
      const kind = frames >= EXAM.BURST_FRAMES ? 'active' : d.hits.length >= EXAM.ALERT_MIN_HITS ? 'presence' : null;
      if (kind && !d.alert && !d.resolved) raise(d, kind, frames);
      else if (d.alert && d.alert.status === 'open' && kind === 'active' && d.alert.kind === 'presence') {
        d.alert.kind = 'active';
        toast(`Alert #${d.alert.id} is now <b>in use</b>: ${frames} data frames in 20 s.`, 'hot');
      }
      if (d.alert) Object.assign(d.alert, {frames, hits: d.hits.length});
    }
  }
  function vector(d) {
    return [1, 2, 3, 4].map((id) => (live.has(id) && S.examT - d.seenT[id - 1] <= EXAM.STALE_S && d.ema[id - 1] != null ? Math.round(d.ema[id - 1]) : -127));
  }
  function place(a) {
    const L = liveLayout();
    const by = vector(a.dev);
    const loc = locate(L, by, model);
    const k = live.size;
    a.k = k;
    a.by = by;
    if (!loc) return;
    const mode = MODES[k][0];
    if (mode === 'tables') {
      const rank = rankTables(L, by, model);
      const best = rank[0] ? rank[0].t : null;
      a.zone = best ? 'Desk ' + best.label : zoneName(L, k, loc.x, loc.y).name;
      a.loc = {x: best ? (best.x + loc.x) / 2 : loc.x, y: best ? (best.y + loc.y) / 2 : loc.y, r: Math.max(1.0, loc.r)};
    } else {
      a.zone = zoneName(L, k, loc.x, loc.y).name;
      a.loc = {x: loc.x, y: loc.y, r: Math.max(mode === 'zones' ? 1.9 : 3.2, loc.r)};
    }
  }
  function raise(d, kind, frames) {
    const a = {id: S.nextId++, dev: d, key: d.key, kind, t: S.examT, status: 'open', frames, hits: d.hits.length, zone: '–', loc: null, k: live.size, placedAt: S.examT, missed: false};
    d.alert = a;
    place(a);
    S.alerts.unshift(a);
    if (!S.focus || S.focus.status !== 'open') S.focus = a;
    audio.chime();
    toast(`${kind === 'active' ? '<b>Phone in use</b>' : '<b>New phone</b>'} · ${esc(a.zone)}. An alert is a cue to look, never proof.`, kind === 'active' ? 'hot' : 'cold', 4200);
  }

  // ------------------------------------------------------------ per frame (game time)
  function step(dt, P) {
    S.t += dt;
    if (S.phase === 'baseline') {
      // learning the empty room: what is heard now is known and ignored later
      for (const [name, at] of BASE) if (S.t >= at && !S.learned.includes(name)) S.learned.push(name);
      if (S.t >= BASELINE_GAME_S) {
        S.phase = 'seating';
        S.seatT = S.t;
        room.seatStudents(true);
        toast(`Baseline done: <b>${S.learned.length} known devices</b> ignored. Students take their seats.`, 'ok', 3200);
      }
    } else if (S.phase === 'seating') {
      if (S.t - S.seatT >= SEAT_S) {
        S.phase = 'exam';
        for (const d of devs) if (d.state === 'use') room.setStudent(d.desk, 'nervous');
      }
    } else if (S.phase === 'exam') {
      S.examT += dt;
      for (const p of handPhones) {
        const d = devs.find((x) => x.key === p.key);
        p.on = d.state !== 'flight' && !d.out && S.examT >= d.t;
      }
      S.next -= dt;
      if (S.next <= 0) {
        S.next += 1;
        report();
        for (const a of S.alerts) if (a.status === 'open' && S.examT - a.placedAt >= 4) {
          a.placedAt = S.examT;
          place(a);
        }
      }
      // a seeker fails: heartbeats stop, the controller switches mode and re-plans the others (exam.js)
      const f = mission.fail;
      if (f && !S.failDone && S.examT >= f.t) {
        S.failDone = true;
        live.delete(f.seeker);
        room.seekerAlive(f.seeker, false);
        S.relayoutAt = S.examT + 2.5;
        toast(`<b>S${f.seeker} DOWN</b> (no heartbeat for 5 s). 3 seekers left: locating switches to six zones.`, 'hot', 4500);
      }
      if (S.relayoutAt > 0 && S.examT >= S.relayoutAt) {
        S.relayoutAt = -1;
        for (const m of relayout(layout, [...live])) {
          const s = layout.seekers.find((q) => q.id === m.id);
          if (Math.hypot(s.x - m.to[0], s.y - m.to[1]) > 0.4) {
            s.x = m.to[0];
            s.y = m.to[1];
            room.moveSeeker(m.id, m.to[0], m.to[1]);
            for (const d of devs) d.ema[m.id - 1] = null;        // old readings were taken from the old spot
          }
        }
        model = calibrate(liveLayout(), radio.links(liveLayout()));
        toast('The controller moved the seekers for the best coverage with three.', '', 3200);
      }
    }
    // the handheld verifies the focused open alert
    const open = S.alerts.filter((a) => a.status === 'open');
    if (!S.focus || S.focus.status !== 'open') S.focus = open[0] || null;
    const st = eng.st;
    if (S.focus) {
      const id = eng.idOf(S.focus.key);
      if (id && (st.state !== 'TRACK' || st.target !== id)) eng.track(id);
    } else if (st.state === 'TRACK') eng.stop();
    S.inArea = !!S.focus && st.state === 'TRACK' && !st.lost && st.gRssi >= EXAM.VERIFY_AREA_RSSI;
    // calm: hurrying or hovering over a student lowers it, a calm walk lets it come back
    const [rx, ry] = toRoom(P.x, P.z);
    let nearStudent = 99;
    let near = null;
    let nd = 99;
    for (const s of room.studs) {
      const [sx, sy] = toRoom(s.seat.x, s.seat.z);
      if (s.present && s.seated) nearStudent = Math.min(nearStudent, Math.hypot(sx - rx, sy - ry));
      const t = s.seat.t;
      const dd = Math.hypot(t.x - rx, t.y - ry);
      if (dd < nd) {
        nd = dd;
        near = t;
      }
    }
    S.nearDesk = nd < 1.25 ? near : null;
    if (S.phase === 'exam') {
      if (P.speed > 1.3) S.calm -= dt * 7;
      else if (nearStudent < 0.75 && !S.busy) {
        S.hover += dt;
        if (S.hover > 2) S.calm -= dt * 2;
      } else {
        S.hover = Math.max(0, S.hover - dt);
        S.calm += dt * 0.7;
      }
      S.calm = Math.max(0, Math.min(100, S.calm));
    }
    // end: every device the room can alert on has been decided, or the exam time is over
    const pending = devs.filter((d) => d.state !== 'flight' && !d.corridor && !d.resolved);
    if (!S.ended && S.phase === 'exam' && (!pending.length || S.examT >= mission.limit)) {
      S.ended = true;
      S.endAt = S.t + (pending.length ? 0.5 : 3);
    }
    return S.ended && S.t >= S.endAt;
  }

  /** the proctor decides at the nearest desk: 'found' or 'nothing' */
  function decide(kind) {
    const t = S.nearDesk;
    if (!t) return null;
    const d = devs.find((x) => x.desk === t.label && !x.resolved);
    const focus = S.focus;
    const rec = {t: S.examT, desk: t.label, kind, alert: focus ? focus.id : null};
    let res;
    if (kind === 'found') {
      if (d && d.kind === 'phone') {
        d.resolved = 'found';
        d.out = true;
        if (d.alert) {
          d.alert.status = 'found';
          d.alert.decidedT = S.examT;
          d.alert.missed = !!d.alert.loc && Math.hypot(d.alert.loc.x - d.rx, d.alert.loc.y - d.ry) > d.alert.loc.r;
        }
        room.reveal(t.label, 'phone');
        room.setStudent(t.label, 'caught');
        res = {ok: true, html: `<b>Phone found at desk ${t.label}.</b> ${d.state === 'flight' ? 'It was in flight mode: no seeker could hear it, you found it by looking.' : 'The alert is closed as “phone found”.'}`, kind: 'found', dev: d};
      } else {
        S.falseAcc++;
        S.calm = Math.max(0, S.calm - 30);
        room.setStudent(t.label, 'surprised');
        if (d && d.kind === 'watch') room.reveal(t.label, 'watch');
        res = {ok: false, html: d && d.kind === 'watch' ? `<b>Not a phone:</b> a smartwatch on Bluetooth. The student was wrongly accused.` : `<b>No phone at desk ${t.label}.</b> A wrong accusation costs the most: an alert is a cue to look, never proof.`, kind: 'false'};
      }
    } else {
      S.checks++;
      const isFocusDev = d && focus && d.key === focus.key;
      if (isFocusDev && d.kind === 'watch') {
        d.resolved = 'nothing-ok';
        focus.status = 'nothing';
        focus.decidedT = S.examT;
        room.reveal(t.label, 'watch');
        res = {ok: true, html: `<b>Checked, nothing.</b> A smartwatch on Bluetooth, not a phone. Alert closed.`, kind: 'nothing-ok', dev: d};
      } else if (isFocusDev) {
        d.resolved = 'missed';
        focus.status = 'nothing';
        focus.decidedT = S.examT;
        res = {ok: false, html: `<b>Closed as “checked, nothing”.</b> The alert is closed.`, kind: 'missed', dev: d, silent: true};
      } else {
        S.calm = Math.max(0, S.calm - 4);
        res = {ok: null, html: `<b>Nothing at desk ${t.label}.</b> The alert stays open: try the neighbouring desks.`, kind: 'nothing-stay'};
      }
    }
    rec.result = res.kind;
    S.decisions.push(rec);
    return res;
  }

  // ------------------------------------------------------------ HUD: phase card, alert list + room plan, decision bar
  let lastPlan = 0;
  function render(P, now) {
    const ph = dom.phase;
    if (S.phase === 'baseline') {
      const left = Math.max(0, EXAM.BASELINE_S * (1 - S.t / BASELINE_GAME_S));
      ph.hidden = false;
      ph.innerHTML = `<b>Learning the room</b><span>${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')} left · ${S.learned.length} known device${S.learned.length === 1 ? '' : 's'}${S.learned.length ? ': ' + S.learned.map(esc).join(', ') : ''}</span><i><i style="width:${Math.min(100, (S.t / BASELINE_GAME_S) * 100)}%"></i></i><small>Fast-forward: the real baseline lasts 5 min.</small>`;
    } else if (S.phase === 'seating') {
      ph.hidden = false;
      ph.innerHTML = '<b>Students take their seats</b><span>The exam starts. Keep calm and wait for an alert.</span>';
    } else ph.hidden = true;
    if (now - lastPlan < 0.2) return;
    lastPlan = now;
    const open = S.alerts.filter((a) => a.status === 'open');
    dom.count.textContent = open.length ? `${open.length} open` : S.alerts.length ? 'all closed' : 'none';
    dom.list.innerHTML = S.alerts.length
      ? S.alerts.slice(0, 4).map((a) => `<button type="button" class="rt-al ${a.kind} ${a.status} ${a === S.focus ? 'focus' : ''}" data-id="${a.id}"><i>${a.kind === 'active' ? 'IN USE' : 'NEW'}</i><b>#${a.id} ${esc(a.zone)}</b><span>${a.status === 'open' ? (a.kind === 'active' ? a.frames + ' frames / 20 s' : a.hits + ' hits / 2 min') : a.status === 'found' ? 'phone found' : 'checked, nothing'}</span></button>`).join('')
      : `<p class="rt-al-empty">${S.phase === 'exam' ? 'Quiet room. Seekers listening…' : 'No alert yet.'}</p>`;
    // room plan (10 x 8 m -> 100 x 80)
    let svg = '<rect x="0.5" y="0.5" width="99" height="79" rx="2" class="room"/><rect x="25" y="0.5" width="40" height="2" class="board"/>';
    for (const t of layout.tables) svg += `<rect x="${(t.x - 0.6) * 10}" y="${(t.y - 0.3) * 10}" width="12" height="6" rx="1" class="desk ${S.nearDesk === t ? 'near' : ''}"/><text x="${t.x * 10}" y="${t.y * 10 + 1.6}" class="dl">${t.label}</text>`;
    for (const a of S.alerts) if (a.loc && a.status === 'open') svg += `<circle cx="${a.loc.x * 10}" cy="${a.loc.y * 10}" r="${a.loc.r * 10}" class="disc ${a.kind} ${a === S.focus ? 'focus' : ''}"/>`;
    for (const r of S.decisions) {
      const t = tableOf(r.desk);
      if (t) svg += `<text x="${t.x * 10 + 6}" y="${t.y * 10 - 2}" class="mk ${r.result}">${r.result === 'found' || r.result === 'nothing-ok' ? '✓' : r.result === 'false' ? '✕' : '·'}</text>`;
    }
    for (const s of layout.seekers) {
      const dead = !live.has(s.id);
      svg += `<g class="sk ${dead ? 'dead' : ''}"><circle cx="${s.x * 10}" cy="${s.y * 10}" r="2.2"/><text x="${s.x * 10}" y="${s.y * 10 + 1.2}">${dead ? '×' : s.id}</text></g>`;
    }
    const [rx, ry] = toRoom(P.x, P.z);
    svg += `<g class="me" transform="translate(${rx * 10} ${ry * 10}) rotate(${(-P.head * 180) / Math.PI + 180})"><circle r="2"/><path d="M0 -4.6 L2 -1.4 L-2 -1.4 Z"/></g>`;
    dom.plan.innerHTML = svg;
    const f = S.focus;
    dom.cue.innerHTML = f ? `<b>${f.kind === 'active' ? 'Phone in use' : 'New phone'}</b> · ${esc(f.zone)} · placed with ${f.k} seeker${f.k === 1 ? '' : 's'} (${MODES[f.k][1].toLowerCase()}). A cue to look, never proof.` : S.phase === 'exam' ? 'Watch the room. Alerts appear here with a zone and an uncertainty circle.' : 'Seekers S1–S4 in the corners learn the empty room.';
    // decision bar
    const can = S.phase === 'exam' && S.nearDesk && open.length && !S.busy;
    dom.decide.hidden = !can;
    if (can) dom.desk.textContent = `Desk ${S.nearDesk.label}`;
  }
  function focusAlert(id) {
    const a = S.alerts.find((x) => x.id === id && x.status === 'open');
    if (a) S.focus = a;
  }

  function result() {
    const phones = devs.filter((d) => d.kind === 'phone' && !d.corridor);
    const found = phones.filter((d) => d.resolved === 'found');
    const detectable = phones.filter((d) => d.state !== 'flight');
    const watchOk = devs.filter((d) => d.resolved === 'nothing-ok').length;
    const missed = devs.filter((d) => d.resolved === 'missed');
    const decT = found.filter((d) => d.alert && d.alert.decidedT != null).map((d) => d.alert.decidedT - d.alert.t);
    let score = found.reduce((s, d) => s + 1000 + Math.max(0, Math.round((90 - (d.alert ? d.alert.decidedT - d.alert.t : 90)) * 6)), 0);
    score += watchOk * 600 - 500 * S.falseAcc - 300 * missed.length + Math.round(S.calm * 4);
    score = Math.max(0, score);
    const allFound = detectable.every((d) => d.resolved === 'found') && devs.every((d) => d.kind !== 'watch' || d.resolved === 'nothing-ok');
    let stars = 0;
    if (allFound) stars = 1 + (S.falseAcc <= 1 ? 1 : 0) + (S.falseAcc === 0 && S.calm >= 70 && !missed.length ? 1 : 0);
    else if (found.length || watchOk) stars = 1;
    return {phones, found, detectable, missed, decT, score, stars, falseAcc: S.falseAcc, calm: Math.round(S.calm), devs, layout, alerts: S.alerts, decisions: S.decisions, live: [...live], allFound};
  }

  return {eng, S, devs, layout, step, render, decide, focusAlert, result,
    oled() {
      return {trackId: S.focus ? 'VFY' : '-', inArea: S.inArea};
    }};
}
