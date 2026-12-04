// Auto demo for the Field Trainer: an autopilot walks the mission and a caption card explains, step by step,
// how the seeker detects a phone. Same physics and firmware model as the game (physics.js, exam_model.js):
// the values in the live line (RSSI, trend, pitch, beep period, range) are the ones the seeker computes.
//   const d = createDemo(ctx); d.run('rescue' | 'exam' | 'both'); d.stop();
// ctx = {root, api, G(), startRescue(n), startExam(n), onEnd(kind), cam(on)} built in trainer.js.
import {pitchOf, periodOf} from './physics.js';
import {EXAM} from './exam_model.js';
import {toWorld, toRoom} from './classroom.js';

const STOP = Symbol('demo-stop');

export function createDemo(ctx) {
  const {root, api} = ctx;
  let running = false;
  let token = 0;
  let liveTimer = 0;
  let live = false;

  // ---------------------------------------------------------------- caption card
  const card = document.createElement('div');
  card.className = 'rt-demo';
  card.hidden = true;
  card.innerHTML = `<div class="rt-demo-top"><span class="rt-demo-tag">Auto demo</span><span class="rt-demo-step"></span>
    <button type="button" class="rt-demo-stop">Stop demo</button></div>
    <h3 class="rt-demo-h"></h3><p class="rt-demo-p"></p><div class="rt-demo-live" hidden></div>
    <div class="rt-demo-prog"><i></i></div>`;
  root.appendChild(card);
  const q = (s) => card.querySelector(s);
  q('.rt-demo-stop').addEventListener('click', () => stop(true));

  function caption(n, total, title, html, {sel = null, liveOn = false} = {}) {
    q('.rt-demo-step').textContent = n ? `Step ${n} / ${total}` : '';
    q('.rt-demo-h').innerHTML = title;
    q('.rt-demo-p').innerHTML = html;
    q('.rt-demo-prog i').style.width = `${Math.round(((n || 0) / total) * 100)}%`;
    card.hidden = false;
    card.classList.remove('show');
    void card.offsetWidth;
    card.classList.add('show');
    root.querySelectorAll('.rt-hl').forEach((e) => e.classList.remove('rt-hl'));
    if (sel) root.querySelectorAll(sel).forEach((e) => e.classList.add('rt-hl'));
    live = liveOn;
    q('.rt-demo-live').hidden = !liveOn;
    if (liveOn) paintLive();
  }

  // live line: the seeker's own numbers, refreshed 4x per second
  function paintLive() {
    const G = ctx.G();
    if (!G) return;
    const st = G.eng.st;
    const el = q('.rt-demo-live');
    const exam = G.scenario === 'exam';
    if (st.state !== 'TRACK' || st.lost || (exam && !G.X.S.inArea)) {
      const why = exam ? (G.X.S.focus ? `PATROL · heard at ${st.state === 'TRACK' && !st.lost ? st.gRssi + ' dBm' : '—'}, guidance starts at ${EXAM.VERIFY_AREA_RSSI} dBm` : 'listening') : st.state === 'TRACK' ? 'signal lost, move slowly' : 'scanning';
      el.innerHTML = `<span><b>${why}</b></span>`;
      return;
    }
    const tr = st.trend > 0 ? '<b class="hot">▲ HOTTER</b>' : st.trend < 0 ? '<b class="cold">▼ COLDER</b>' : '<b>STEADY</b>';
    const f = (v) => (v < 3 ? v.toFixed(1) : String(Math.round(v)));
    el.innerHTML = `<span><i>RSSI</i><b>${st.gRssi} dBm</b></span><span><i>Trend</i>${tr}</span><span><i>Proximity</i><b>${Math.round(st.level)} %</b></span>
      <span><i>Buzzer</i><b>${Math.round(pitchOf(st.level))} Hz</b></span><span><i>Beep every</i><b>${Math.round(periodOf(st.level) * 1000)} ms</b></span>
      <span><i>Distance</i><b>≈ ${f(st.dmin)}–${f(st.dmax)} m</b></span>`;
  }

  // ---------------------------------------------------------------- timing helpers (all abort on stop)
  const alive = (my) => {
    if (!running || my !== token) throw STOP;
  };
  const sleep = (my, s) => new Promise((res, rej) => {
    const t0 = performance.now();
    const id = setInterval(() => {
      if (!running || my !== token) {
        clearInterval(id);
        rej(STOP);
      } else if (performance.now() - t0 >= s * 1000) {
        clearInterval(id);
        res();
      }
    }, 100);
  });
  const until = (my, fn, maxS) => new Promise((res, rej) => {
    const t0 = performance.now();
    const id = setInterval(() => {
      if (!running || my !== token) {
        clearInterval(id);
        rej(STOP);
        return;
      }
      let ok = false;
      try {
        ok = !!fn();
      } catch (e) {
        ok = false;
      }
      if (ok || performance.now() - t0 >= maxS * 1000) {
        clearInterval(id);
        res(ok);
      }
    }, 100);
  });
  /** walk the avatar to (x, z) in world metres; gives up after maxS, or as soon as an obstacle stops it for 1.5 s */
  async function walk(my, x, z, speed, maxS = 25) {
    alive(my);
    let done = false;
    let last = null;
    let still = 0;
    api.walkTo(x, z, speed).then(() => (done = true));
    await until(my, () => {
      const P = ctx.G() && ctx.G().player;
      if (P && last) still = Math.hypot(P.x - last[0], P.z - last[1]) < 0.01 ? still + 0.1 : 0;
      if (P) last = [P.x, P.z];
      return done || still >= 1.5;
    }, maxS);
    if (!done) api.stopWalk();
  }

  // ---------------------------------------------------------------- rescue: mission R1, open air
  async function rescue(my) {
    const T = 8;
    await ctx.startRescue(1);
    alive(my);
    await until(my, () => ctx.G() && ctx.G().scenario === 'rescue', 20);
    api.skipCoach();
    ctx.cam(true);
    const G = ctx.G();
    const v = G.victims[0];
    const [vx, , vz] = v.pos;
    caption(0, T, 'Collapse site · rescue mode', 'A street after the Al Haouz earthquake. One person is missing and cannot call for help. Their phone still can: even on standby it keeps transmitting by itself. Watch how the seeker finds it.');
    await sleep(my, 6.5);

    caption(1, T, 'Listen, never connect', 'Every few seconds a phone sends <b>Wi-Fi probe requests</b> and <b>Bluetooth advertisements</b>. The seeker only listens: it reads the signal strength (<b>RSSI</b>, in dBm), never the content, and hashes the addresses.', {sel: '.rt-oled'});
    await until(my, () => G.eng.idOf(v.key), 15);
    await sleep(my, 5);
    const id = G.eng.idOf(v.key) || G.eng.devices()[0]?.id;

    caption(2, T, 'Random addresses → one phone', `Phones change their radio address for privacy. The seeker groups those addresses back into one device by their fingerprint, here phone <b>${id}</b>, and sorts the list from strongest to weakest.`, {sel: '.rt-phones'});
    await sleep(my, 7);

    api.track(id);
    caption(3, T, `Track phone ${id}`, 'The seeker locks on this phone. A <b>Kalman filter</b> smooths the noisy RSSI, and the buzzer turns it into sound: <b>400 Hz far → 2000 Hz close</b>, beeps from every 900 ms to every 200 ms.', {sel: '.rt-ring', liveOn: true});
    await sleep(my, 6);

    // approach from the south-east, overshoot past the phone, come back
    const sx = G.player.x;
    const sz = G.player.z;
    const ux = (vx - sx) / Math.hypot(vx - sx, vz - sz);
    const uz = (vz - sz) / Math.hypot(vx - sx, vz - sz);
    caption(4, T, 'Walk towards it: HOTTER', 'The seeker compares two <b>5-second windows</b> of the smoothed signal. Rising by more than 2 dB = <b>HOTTER</b>: the pitch climbs and the beeps get faster.', {sel: '.rt-banner', liveOn: true});
    await walk(my, vx - ux * 6, vz - uz * 6, 0.55, 30);

    caption(5, T, 'Walk past it: COLDER', 'Past the phone the signal falls again. Two windows apart by more than 2 dB the other way = <b>COLDER</b>: the rescuer knows to turn back.', {sel: '.rt-banner', liveOn: true});
    await walk(my, vx + ux * 5.5, vz + uz * 5.5, 0.5, 30);
    await until(my, () => G.eng.st.trend < 0, 8);
    await sleep(my, 2.5);

    caption(6, T, 'Come back and close in', 'Back to where it was strongest. The distance is always a <b>range</b>, never one number: the seeker only knows the signal strength, and rubble or bodies change it.', {sel: '.rt-ring', liveOn: true});
    await walk(my, vx + ux * 0.75, vz + uz * 0.75, 0.42, 30);
    await sleep(my, 3.5);

    caption(7, T, 'Mark the find', 'Strongest signal, every direction colder: <b>MARK</b>. The real seeker sends a <b>24-byte LoRa packet</b> (GPS position, phone count, RSSI) to the command post, and the dashboard raises the find.', {sel: '.rt-mark'});
    await sleep(my, 1.2);
    api.mark();
    await sleep(my, 7);

    caption(8, T, 'That is the whole chain', 'Listen → group addresses into phones → smooth the RSSI → HOTTER / COLDER with the buzzer → mark → LoRa report. Limit, said honestly: a phone that is <b>off, flat or in flight mode</b> cannot be detected.');
    await sleep(my, 8);
  }

  // ---------------------------------------------------------------- exam: mission E2, phone in use
  async function exam(my) {
    const T = 7;
    await ctx.startExam(2);
    alive(my);
    await until(my, () => ctx.G() && ctx.G().scenario === 'exam', 20);
    api.skipCoach();
    ctx.cam(false);
    const G = ctx.G();
    const X = G.X;
    caption(0, T, 'Exam room · phone check', 'Room B12, 20 desks. Four fixed seekers <b>S1–S4</b> in the corners, plus the proctor’s handheld <b>S5</b>. The same listening pipeline, a second job: spot a phone used during an exam.');
    await sleep(my, 6.5);

    caption(1, T, 'Learn the empty room', 'Before the students sit, every device heard is <b>learned and ignored</b> later: the projector, the access point, the proctor’s own phone. (Fast-forwarded here: 5 minutes in real life.)', {sel: '.rt-phase'});
    api.timeScale(2);
    await sleep(my, 7);
    await until(my, () => X.S.phase !== 'baseline', 45);

    caption(2, T, 'Watch for NEW devices', `Students write. Only devices <b>not in the baseline</b> count. Presence: ≥ ${EXAM.ALERT_MIN_HITS} hits in 2 min above ${EXAM.ALERT_MIN_RSSI} dBm (low priority). In use: ≥ ${EXAM.BURST_FRAMES} data frames in ${EXAM.BURST_WINDOW_S} s (high priority).`, {sel: '.rt-alerts'});
    api.timeScale(1.5);
    await sleep(my, 8);
    api.timeScale(3);
    await until(my, () => X.S.alerts.some((a) => a.status === 'open' && a.loc), 70);
    const a = X.S.alerts.find((x) => x.status === 'open' && x.loc) || X.S.alerts[0];
    if (!a) return;
    await until(my, () => a.kind === 'active', 25);          // presence first, then the data bursts upgrade it
    api.timeScale(1);

    caption(3, T, `Alert: ${a.kind === 'active' ? 'phone in use' : 'new phone'} · ${a.zone}`, `The four seekers compare their RSSI for this device and place it on the room plan with an <b>uncertainty circle</b>. An alert is a <b>cue to look, never proof</b>.`, {sel: '.rt-alerts'});
    api.focusAlert(a.id);
    await sleep(my, 6.5);

    // walk calmly along the aisle next to the desk (the real phone's desk: the demo knows the answer)
    const dev = a.dev;
    const desk = X.layout.tables.find((t) => t.label === dev.desk);
    const [rx, ry] = toRoom(G.player.x, G.player.z);
    // aisle beside the desk, a bit closer to it than to the next desk (the decision goes to the nearest desk)
    const aisle = desk.x < 9 ? desk.x + 0.92 : desk.x - 0.92;
    caption(4, T, 'Walk calmly to the zone', `The handheld shows <b>PATROL</b> until it hears the phone at <b>${EXAM.VERIFY_AREA_RSSI} dBm</b> or stronger. Hurrying, or standing over students, makes the room nervous (the calm bar).`, {sel: '.rt-calmstat', liveOn: true});
    ctx.cam(true);
    const t4 = performance.now();
    if (Math.abs(aisle - rx) > 0.5) {
      const [fx, fz] = toWorld(rx, 0.75);
      await walk(my, fx, fz, 0.75, 20);
      const [ax, az] = toWorld(aisle, 0.75);
      await walk(my, ax, az, 0.75, 20);
    }
    const [mx, mz] = toWorld(aisle, (ry + desk.y) / 2);
    await walk(my, mx, mz, 0.7, 20);
    await sleep(my, Math.max(0.5, 7 - (performance.now() - t4) / 1000));

    caption(5, T, 'Inside the area: HOTTER / COLDER', 'Now the handheld guides like in rescue mode: the smoothed RSSI rises as the proctor gets to the right desk. No accusation yet, just a calm check.', {sel: '.rt-banner, .rt-oled', liveOn: true});
    const [dx, dz] = toWorld(aisle, desk.y);
    await walk(my, dx, dz, 0.6, 20);
    await until(my, () => X.S.nearDesk && X.S.nearDesk.label === desk.label, 6);
    await sleep(my, 5);

    caption(6, T, `Decide at desk ${desk.label}`, 'The proctor checks one desk and decides: <b>Phone found</b> or <b>Checked, nothing</b>. A wrong accusation costs more than a slow check. No identities are stored, only zones and hashed IDs.', {sel: '.rt-decide'});
    await sleep(my, 1.5);
    api.decide('found');
    await sleep(my, 6.5);

    caption(7, T, 'Same device, second job', 'Baseline of the empty room → new device heard → data bursts = in use → zone from 4 seekers → calm check with HOTTER / COLDER → the proctor decides. Phones that are <b>off or in flight mode</b> are never detected.');
    await sleep(my, 8);
  }

  // ---------------------------------------------------------------- run / stop
  async function run(kind) {
    stop(false);
    running = true;
    const my = ++token;
    clearInterval(liveTimer);
    liveTimer = setInterval(() => live && running && paintLive(), 250);
    try {
      if (kind === 'rescue' || kind === 'both') await rescue(my);
      if (kind === 'exam' || kind === 'both') await exam(my);
      if (my === token) finish(kind);
    } catch (e) {
      if (e !== STOP) {
        console.error('demo', e);
        if (my === token) finish(kind);
      }
    }
  }
  function cleanup() {
    running = false;
    live = false;
    clearInterval(liveTimer);
    api.stopWalk();
    api.timeScale(1);
    ctx.cam(false);
    card.hidden = true;
    root.querySelectorAll('.rt-hl').forEach((e) => e.classList.remove('rt-hl'));
  }
  function finish(kind) {
    cleanup();
    ctx.onEnd(kind, false);
  }
  function stop(user) {
    if (!running) return;
    token++;
    cleanup();
    if (user) ctx.onEnd(null, true);
  }
  return {run, stop, get running() {
    return running;
  }};
}
