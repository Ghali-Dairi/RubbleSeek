// The film: one search, start to end. The pipeline (physics.js) is stepped once at load over the whole script and
// every snapshot is stored, so render(t) only reads: a pure function of t.
import {runSim} from 'teardown-kit/runtime.js';
import {createConsole} from './console.js';
import {DT, lcdLines} from './physics.js';
import {createScene} from './scene.js';

const D2R = Math.PI / 180;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const smoother = (x) => {
  const u = clamp(x, 0, 1);
  return u * u * u * (u * (u * 6 - 15) + 10);
};
const ss = (a, b, t) => smoother((t - a) / (b - a));

export {SCRIPT, CAPTIONS, LCD_NOTES, DURATION, HOLD, DEPTH, chapterAt, matAt, walkAtT, gatewayView, simulate, filmInputs} from './script.js';
import {SCRIPT, CAPTIONS, LCD_NOTES, DURATION, HOLD, chapterAt, gatewayView, simulate, filmInputs} from './script.js';

// ------------------------------------------------------------ camera views: functions of the seconds since the switch
export const VIEWS = {
  site: (u, sn) => ({tx: -8.2, ty: 1.2, tz: 1.6, az: 84 + 0.6 * u, el: 16, d: 29, ox: 50, oy: -60}),
  signal: (u, sn) => ({tx: sn.P[0], ty: sn.P[1] + 0.15, tz: sn.P[2], az: 92 + 0.6 * u, el: 9, d: 3.4, ox: 0, oy: -70}),
  rubble: (u, sn) => ({tx: -8.4, ty: 1.3, tz: 1.8, az: 90 + 0.3 * u, el: 13, d: 29, ox: 50, oy: -60}),
  search: (u, sn) => ({tx: (sn.S[0] + sn.P[0]) / 2, ty: 1.2, tz: 0.6, az: 82 + 0.4 * u, el: 15, d: 13 + Math.abs(sn.S[0]) * 0.85, ox: 10, oy: -70}),
  track: (u, sn) => ({tx: (sn.S[0] + sn.P[0]) / 2, ty: 1.3, tz: 0.3, az: 100 - 0.5 * u, el: 17, d: 10.5, ox: 0, oy: -75}),
  telemetry: (u, sn) => ({tx: -0.2, ty: 2.0, tz: 0, az: 96 + 0.5 * u, el: 18, d: 10.5, ox: 0, oy: -95}),
  alert: (u, sn) => ({tx: 0, ty: 2.0, tz: 0, az: 84 + 0.6 * u, el: 14, d: 9.2, ox: 0, oy: -95}),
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

// ------------------------------------------------------------ the operator's cursor (dashboard clicks + material picks)
export function makeCursor(ui) {
  const EV = [
    ...SCRIPT.dash.map(([t, , spot]) => ({t, spot: ui.spots[spot]})),
    ...SCRIPT.mats.slice(1).map(([t, m]) => ({t, spot: ui.spots[`mat:${m}`]})),
  ].sort((a, b) => a.t - b.t);
  const REST = [800, 560];
  const WP = [[0, ...REST]];
  for (const e of EV) {
    WP.push([e.t - 0.9, ...(WP[WP.length - 1].slice(1))]);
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
    // visible only around a click
    const near = EV.some((e) => t > e.t - 1.2 && t < e.t + 1.0);
    return {x: x0 + (x1 - x0) * k, y: y0 + (y1 - y0) * k, press, ring, ringX: rx, ringY: ry, o: near ? 1 : 0};
  };
}

// ------------------------------------------------------------ one frame of console data from a time and a run
export function consoleView(run, t, ui, scene, chapter, extra = {}) {
  const i = clamp(Math.round(t / DT) - 1, 0, run.snaps.length - 1);
  const sn = run.snaps[i];
  const raw = run.raw.filter((r) => r.t <= t && r.t > t - 26).map((r) => [r.t, r.raw, r.kind]);
  const sm = run.raw.filter((r) => r.t <= t && r.t > t - 26).map((r) => [r.t, r.sm]);
  const lines = run.lines.filter((l) => l.t <= t);
  const recent = lines.slice(-8).map((l) => ({...l, ...gatewayView(l.s)}));
  // the hop panels follow the most interesting recent line: an event/ack if one is less than 2.5 s old
  const ev = [...recent].reverse().find((l) => (l.s[0] === 'E' || l.s[0] === 'A') && t - l.t < 2.5);
  const focus = ev || recent[recent.length - 1];
  const flow = lines.filter((l) => t - l.t < 0.95 && l.s[0] !== 'S').slice(-6);
  const cmdsUp = run.cmds.filter((c) => c.t <= t && t - c.t < 3);
  const cmdOut = cmdsUp.length ? cmdsUp[cmdsUp.length - 1].s : '';
  for (const c of run.cmds.filter((c) => c.t <= t && t - c.t < 0.95)) flow.push({t: c.t, up: true});
  const lcd = lcdLines(sn);
  const note = sn.alertId ? LCD_NOTES.ALERT : sn.msg ? LCD_NOTES.MSG : LCD_NOTES[sn.state];
  // tags on the 3D scene
  const tags = [];
  const o3 = extra.tagsO ?? 1;
  const pp = scene.project(sn.P);
  if (pp) tags.push({at: pp, o: o3, html: `PHONE C <em>· ${(sn.depth * 100).toFixed(0)} cm deep</em>`});
  const sp = scene.project([sn.S[0], sn.S[1] + 0.12, sn.S[2]]);
  if (sp) tags.push({at: sp, o: o3, html: `SEEKER <em>· ${sn.bud.rx.toFixed(0)} dBm · ${sn.bud.d.toFixed(1)} m</em>`});
  if (sn.bud.exit && (extra.rays ?? 0) > 0.3) {
    const ep = scene.project(sn.bud.exit);
    if (ep) tags.push({at: [ep[0], ep[1] - 4], o: o3 * extra.rays, html: `leaves the rubble <em>· ${(sn.bud.matLen * 100).toFixed(0)} cm, −${sn.bud.mat.toFixed(0)} dB</em>`});
  }
  return {
    sn, chapter,
    hist: {t, raw, sm},
    lines: recent, focusLine: focus, flow, cmdOut,
    beeps: run.beeps.filter((b) => b.t <= t && b.t > t - 3.2),
    lcd, lcdNote: note, tags,
  };
}

export function makeFilm() {
  return async ({cfg, canvas, capture}) => {
    const scene = await createScene({canvas, capture});
    const resize = () => scene.resize(1600, 900, capture ? devicePixelRatio || 1 : Math.min(devicePixelRatio || 1, 2));
    resize();
    const ui = createConsole(document.getElementById('app'));
    const run = simulate(filmInputs, DURATION, HOLD);
    window.RUN = run;
    const cursorAt = makeCursor(ui);
    const VIEWLIST = SCRIPT.chapters;
    return {
      resize,
      render(t) {
        const [c0, ch] = chapterAt(t);
        const i = clamp(Math.round(t / DT) - 1, 0, run.snaps.length - 1);
        const sn = run.snaps[i];
        const look = {
          t,
          cut: ss(1.5, 4, t),
          waves: t < 21 ? 1 : 0.45,
          rays: ss(21.5, 23, t) * (1 - ss(58.5, 60, t)) + ss(67.5, 69, t) * 0.6,
          lambda: ss(9.5, 10.5, t) * (1 - ss(13.6, 14.4, t)),
          lcd: lcdLines(sn),
          cam: toCam(camAt(VIEWLIST, t, sn)),
          walking: [34, 46, 47, 58].length ? (t > 34 && t < 58 ? 1 : 0) : 0,
        };
        scene.frame(sn, look);
        let capKey = ch;
        if (ch === 'signal' && t >= 14.6) capKey = 'signal2';
        const capT = capKey === 'signal2' ? 14.6 : c0;
        const v = consoleView(run, t, ui, scene, ch, {rays: look.rays});
        v.caption = CAPTIONS[capKey];
        v.captionO = ss(capT + 0.2, capT + 0.9, t);
        v.cursor = cursorAt(t);
        ui.update(v);
        return {};
      },
    };
  };
}

export const DEFAULTS = {duration: DURATION, fps: 60, theme: 'light', hud: {enabled: false, title: 'RubbleSeek', subtitle: ''}, director: {enabled: false}, watermark: ''};
export const run = () => runSim(DEFAULTS, makeFilm());
