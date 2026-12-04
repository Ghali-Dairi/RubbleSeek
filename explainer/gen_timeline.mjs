// Writes rubbleseek-film/timeline.json: chapters, clicks, button presses, alert, and every buzzer beep of the run.
import fs from 'node:fs';
import {DURATION, HOLD, SCRIPT, filmInputs, simulate} from './shared/script.js';
const run = simulate(filmInputs, DURATION, HOLD);
const beats = [
  ...SCRIPT.chapters.map(([t, k]) => ({t, kind: 'chapter', name: k})),
  ...SCRIPT.dash.map(([t, c]) => ({t, kind: 'click', name: c.cmd})),
  ...SCRIPT.mats.slice(1).map(([t, m]) => ({t, kind: 'click', name: 'material:' + m})),
  ...SCRIPT.press.map(([t, p]) => ({t, kind: 'button', name: p})),
  ...run.events.map((e) => ({t: +e.t.toFixed(3), kind: e.type, name: e.id})),
].sort((a, b) => a.t - b.t);
const tl = {duration: DURATION, beats, beeps: run.beeps.map((b) => ({t: +b.t.toFixed(3), hz: Math.round(b.hz), dur: b.dur, kind: b.kind}))};
fs.writeFileSync('rubbleseek-film/timeline.json', JSON.stringify(tl, null, 1));
console.log(beats.length, 'beats,', tl.beeps.length, 'beeps; events', JSON.stringify(run.events.map((e) => [e.type, e.id, +e.t.toFixed(1)])));
