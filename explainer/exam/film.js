// Exam-mode film: the session from setup to "phone found", precomputed once (script.js) and read by render(t).
import {runSim} from 'teardown-kit/runtime.js';
import {createConsole} from './console.js';
import {DT, ROOM, TABLES} from './physics.js';
import {CAPTIONS, chapterAt, DURATION, PHONE_TABLE, SCRIPT, simulate} from './script.js';
import {createScene} from './scene.js';

const D2R = Math.PI / 180;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ss = (a, b, t) => {
  const u = clamp((t - a) / (b - a), 0, 1);
  return u * u * u * (u * (u * 6 - 15) + 10);
};

// camera views (degrees), functions of the seconds since the switch and the snapshot
export const VIEWS = {
  room: (u) => ({tx: 5, ty: 0.4, tz: 3.6, az: -112 + 0.9 * u, el: 38, d: 15.5, oy: -80}),
  baseline: (u) => ({tx: 6.2, ty: 1.2, tz: 2.6, az: -70 - 0.6 * u, el: 30, d: 12.5, oy: -80}),
  calibrate: (u) => ({tx: 5, ty: 0, tz: 4.4, az: 90 + 0.3 * u, el: 68, d: 14.5, oy: -60}),
  exam: (u) => ({tx: 5.4, ty: 0.5, tz: 4.0, az: -118 + 0.6 * u, el: 34, d: 14.5, oy: -80}),
  locate: (u) => ({tx: 5, ty: 0, tz: 4.4, az: 90, el: 72 - 0.2 * u, d: 14.5, oy: -60}),
  pipeline: (u) => ({tx: 5, ty: 1.0, tz: 3.6, az: -64 - 0.6 * u, el: 34, d: 14.5, oy: -80}),
  verify: (u, sn) => ({tx: (sn.proctor.x + 6.8) / 2, ty: 0.6, tz: (sn.proctor.y + 5.5) / 2, az: -112 + 0.5 * u, el: 34, d: 11, oy: -85}),
  limits: (u) => ({tx: 5, ty: 0.4, tz: 3.6, az: -100 + 0.6 * u, el: 40, d: 15.5, oy: -80}),
};
const lerpDeg = (a, b, k) => a + ((((b - a + 540) % 360) - 180) * k);
export function camAt(list, t, sn) {
  let i = 0;
  while (i < list.length - 1 && list[i + 1][0] <= t) i++;
  const cur = VIEWS[list[i][1]](t - list[i][0], sn);
  if (i === 0) return cur;
  const prev = VIEWS[list[i - 1][1]](t - list[i - 1][0], sn);
  const k = ss(list[i][0], list[i][0] + 2.2, t);
  const o = {};
  for (const key in cur) o[key] = key === 'az' ? lerpDeg(prev.az, cur.az, k) : prev[key] + (cur[key] - prev[key]) * k;
  return o;
}
export const toCam = (c) => ({...c, az: c.az * D2R, el: c.el * D2R});

export function makeCursor(ui) {
  const EV = SCRIPT.clicks.map(([t, k]) => ({t, spot: ui.spots[k]})).sort((a, b) => a.t - b.t);
  const REST = [800, 560];
  const WP = [[0, ...REST]];
  for (const e of EV) {
    WP.push([e.t - 0.9, ...WP[WP.length - 1].slice(1)]);
    WP.push([e.t - 0.12, ...e.spot]);
    WP.push([e.t + 0.5, ...e.spot]);
  }
  WP.push([DURATION, ...REST]);
  return (t) => {
    let i = 0;
    while (i < WP.length - 2 && t > WP[i + 1][0]) i++;
    const [t0, x0, y0] = WP[i];
    const [t1, x1, y1] = WP[i + 1];
    const k = ss(t0, t1, t);
    let press = false;
    let ring = 0;
    let rx = 0;
    let ry = 0;
    for (const e of EV) {
      if (t >= e.t - 0.07 && t < e.t + 0.1) press = true;
      if (t >= e.t && t < e.t + 0.55) {
        ring = 1 - (t - e.t) / 0.55;
        [rx, ry] = e.spot;
      }
    }
    const near = EV.some((e) => t > e.t - 1.2 && t < e.t + 1.0);
    return {x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k, press, ring, ringX: rx, ringY: ry, o: near ? 1 : 0};
  };
}

/** console data for time t of a run (film) or the live run */
export function consoleView(run, t, scene, chapter, opts = {}) {
  const i = clamp(Math.round(t / DT) - 1, 0, run.snaps.length - 1);
  const sn = run.snaps[i];
  const lines = run.lines.filter((l) => l.t <= t);
  const espnow = run.espnow.filter((e) => e.t <= t && t - e.t < 6).slice(-5);
  // packet dots: ESP-NOW (stage 0 -> 1) each second, the alert (1 -> 2 -> 3) when it is raised
  const flow = run.espnow.filter((e) => e.t <= t && t - e.t < 0.8).map((e) => ({t: e.t, from: 0, to: 1}));
  for (const l of lines.filter((x) => t - x.t < 1.6 && (x.s.startsWith('ALERT') || x.s.startsWith('ACTION')))) {
    flow.push({t: l.t, from: 1, to: 2, alert: true}, {t: l.t + 0.8, from: 2, to: 3, alert: true});
  }
  const tags = [];
  const W = scene.W;
  if (opts.tagSeekers) for (const s of sn.seekers) {
    const p = scene.project(W(s.x, s.y, 2.05));
    const q = sn.vec ? sn.vec[sn.seekers.indexOf(s)] : null;
    if (p) tags.push({at: p, o: opts.tagSeekers, html: `${s.name}${s.lead ? ' · lead' : ''}${q !== null && q > -127 ? ` <em>· ${q} dBm</em>` : ''}`});
  }
  if (sn.phone && sn.phone.on && opts.tagPhone) {
    const p = scene.project(W(sn.phone.x, sn.phone.y, 0.5));
    if (p) tags.push({at: p, o: opts.tagPhone, html: `phone in a bag <em>· desk ${TABLES[PHONE_TABLE].name}</em>`});
  }
  if (opts.tagProctor) {
    const p = scene.project(W(sn.proctor.x, sn.proctor.y, 2.05));
    if (p) tags.push({at: p, o: opts.tagProctor, html: sn.phase === 'calibrating' ? 'proctor + S5 beacon' : 'proctor + handheld S5'});
  }
  return {sn, chapter, hist: {t}, lines, espnow, flow, tags, truth: opts.truth ?? 1};
}

export function lookAt(t, sn) {
  const ch = chapterAt(t)[1];
  return {
    t, students: ss(SCRIPT.phases.find((p) => p[1] === 'exam')[0] - 1.5, SCRIPT.phases.find((p) => p[1] === 'exam')[0] + 0.5, t),
    tiles: 1, tilesMode: ch === 'calibrate' ? 'cal' : ch === 'locate' || ch === 'pipeline' ? 'match' : ch === 'exam' || ch === 'verify' ? 'fp0' : 'none',
    waves: sn.phone.on ? (ch === 'verify' ? 0.6 : 1) : 0, links: ch === 'exam' || ch === 'locate' || ch === 'pipeline' ? 1 : 0,
    heading: sn.proctor.walk ? undefined : -Math.PI / 2,
  };
}

export function makeFilm() {
  return async ({canvas, capture}) => {
    const scene = await createScene({canvas});
    const resize = () => scene.resize(1600, 900, capture ? devicePixelRatio || 1 : Math.min(devicePixelRatio || 1, 2));
    resize();
    const ui = createConsole(document.getElementById('app'));
    const run = simulate();
    window.RUN = run;
    const cursorAt = makeCursor(ui);
    return {
      resize,
      render(t) {
        const [c0, ch] = chapterAt(t);
        const i = clamp(Math.round(t / DT) - 1, 0, run.snaps.length - 1);
        const sn = run.snaps[i];
        const look = lookAt(t, sn);
        look.cam = toCam(camAt(SCRIPT.chapters, t, sn));
        scene.frame(sn, look);
        const v = consoleView(run, t, scene, ch, {
          tagSeekers: ch === 'room' || ch === 'exam' || ch === 'pipeline' ? 1 : 0,
          tagPhone: ch === 'exam' || ch === 'verify' ? 1 : 0,
          tagProctor: ch === 'room' || ch === 'calibrate' ? 1 : 0,
        });
        v.caption = CAPTIONS[ch];
        v.captionO = ss(c0 + 0.2, c0 + 0.9, t);
        v.cursor = cursorAt(t);
        ui.update(v);
        return {};
      },
    };
  };
}

export const DEFAULTS = {duration: DURATION, fps: 60, theme: 'light', hud: {enabled: false, title: 'RubbleSeek exam', subtitle: ''}, director: {enabled: false}, watermark: ''};
export const run = () => runSim(DEFAULTS, makeFilm());
export {ROOM};
