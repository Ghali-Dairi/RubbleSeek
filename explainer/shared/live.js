// The live page: the same site and console, run in real time with the visitor in control.
//   walk the rescuer (slider, ← →), press the seeker's button (B short, L long), send dashboard commands (track,
//   ignore team, mute), change the rubble material and the burial depth, drag to orbit, wheel to zoom.
// Left alone it plays the film as a guided tour; any input hands control over; 25 s of quiet hands it back.
// In control mode the buzzer plays for real (Web Audio) at the firmware's pitch.
import {createConsole, CHAPTERS} from './console.js';
import {CAPTIONS, chapterAt, consoleView, DURATION, filmInputs, HOLD, makeCursor, simulate, toCam, VIEWS, camAt, SCRIPT} from './film.js';
import {createPipeline, DT, lcdLines, MATERIALS, WALK_LEN} from './physics.js';
import {createScene} from './scene.js';

const W = 1600;
const H = 900;
const IDLE = 25;
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const ss = (a, b, t) => {
  const u = clamp((t - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

const CSS = `
html,body{background:#e9ecee;overflow:hidden}
#app{position:absolute!important;inset:auto!important;left:0;top:0;width:${W}px;height:${H}px;transform-origin:0 0}
#gl{touch-action:none;cursor:grab}
.chip[data-ch],.chip[data-mat]{pointer-events:auto;cursor:pointer}
.ctl{position:absolute;left:340px;top:640px;width:920px;display:flex;gap:6px;align-items:center;pointer-events:auto;font-family:Inter,sans-serif}
.ctl button{height:30px;padding:0 12px;border-radius:8px;border:1px solid rgba(31,42,51,.2);background:rgba(250,251,252,.95);font:800 10px Inter,sans-serif;letter-spacing:1px;color:#1f2a33;cursor:pointer}
.ctl button:hover{background:#fff}
.ctl button.hot{background:#e8590c;color:#fff;border-color:#e8590c}
.ctl button.blue{background:#2f6fa8;color:#fff;border-color:#2f6fa8}
.ctl .walk{flex:1;display:flex;align-items:center;gap:8px;background:rgba(250,251,252,.95);border:1px solid rgba(31,42,51,.2);border-radius:8px;height:30px;padding:0 10px;font:800 9px Inter;letter-spacing:1px;color:#6b7681}
.ctl input[type=range]{flex:1;accent-color:#e8590c}
.depth{position:absolute;left:30px;top:654px;width:274px;height:20px;pointer-events:auto;cursor:ew-resize}
.tour{position:absolute;left:800px;top:620px;transform:translate(-50%,-50%);display:flex;align-items:center;gap:7px;height:24px;padding:0 12px;border-radius:999px;border:1px solid rgba(31,42,51,.2);background:rgba(250,251,252,.95);font:800 9px Inter;letter-spacing:1.2px;pointer-events:auto;cursor:pointer}
.tour i{width:7px;height:7px;border-radius:50%;background:#e8590c}
.tour.on i{animation:blink 1.2s steps(2) infinite}
@keyframes blink{50%{opacity:.15}}
`;

export async function runLive() {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const app = document.getElementById('app');
  const canvas = document.createElement('canvas');
  canvas.id = 'gl';
  app.appendChild(canvas);
  const scene = await createScene({canvas, capture: false});
  const ui = createConsole(app);
  const fit = () => {
    const k = Math.min(innerWidth / W, innerHeight / H);
    app.style.transform = `translate(${(innerWidth - W * k) / 2}px,${(innerHeight - H * k) / 2}px) scale(${k})`;
    scene.resize(W, H, Math.min(devicePixelRatio || 1, 2) * Math.max(0.6, k));
  };
  addEventListener('resize', fit);
  fit();

  // ------------------------------------------------------------ the tour = the film, precomputed
  const tour = simulate(filmInputs, DURATION, HOLD);
  const cursorAt = makeCursor(ui);

  // ------------------------------------------------------------ live state
  let mode = 'tour';
  let beepsPlayed = 0;
  let tourT = 0;
  let lastInput = -1e9;
  const live = {pl: null, s: 0, mat: 'earth', depth: 0.5, press: null, dash: null, hold: 20, view: 'search', viewT: 0, orbit: {az: 0, el: 0, zoom: 1}, acc: 0};
  const startLive = () => {
    if (mode === 'live') return;
    // continue from where the tour is: same walk, material and depth, fresh ESP32 (it "reboots": letters from A)
    const i = clamp(Math.round(tourT / DT) - 1, 0, tour.snaps.length - 1);
    const sn = tour.snaps[i];
    Object.assign(live, {pl: createPipeline(), s: sn.s, mat: sn.mat, depth: sn.depth, view: 'track', viewT: 0, acc: 0, orbit: {az: 0, el: 0, zoom: 1}});
    live.last = live.pl.step({s: live.s, mat: live.mat, depth: live.depth, holdS: live.hold});
    beepsPlayed = 0;
    mode = 'live';
  };
  const touch = () => {
    lastInput = performance.now() / 1000;
    startLive();
  };

  // ------------------------------------------------------------ controls
  const ctl = document.createElement('div');
  ctl.className = 'ctl';
  ctl.innerHTML = `<div class="walk">RESCUER ◀<input type="range" min="0" max="${WALK_LEN.toFixed(2)}" step="0.05" value="0">▶ ON THE PILE</div>
    <button data-a="short" class="hot" title="B">BUTTON</button><button data-a="long" title="L">LONG PRESS</button>
    <button data-a="trackC" class="blue">DASH: TRACK C</button><button data-a="team">IGNORE TEAM</button><button data-a="mute">MUTE</button>`;
  ui.root.appendChild(ctl);
  const slider = ctl.querySelector('input');
  slider.addEventListener('input', () => {
    touch();
    live.s = Number(slider.value);
  });
  ctl.querySelectorAll('button').forEach((b) =>
    b.addEventListener('click', () => {
      touch();
      audio();
      const a = b.dataset.a;
      if (a === 'short' || a === 'long') live.press = a;
      else if (a === 'trackC') live.dash = {cmd: 'track', id: live.pl.st.ids.V || 'C'};
      else if (a === 'team') live.dash = {cmd: 'team'};
      else if (a === 'mute') live.dash = {cmd: 'mute', on: !live.last.muted};
    }));
  const tourChip = document.createElement('div');
  tourChip.className = 'tour on';
  tourChip.innerHTML = '<i></i><span>GUIDED TOUR · CLICK ANYTHING TO TAKE CONTROL</span>';
  ui.root.appendChild(tourChip);
  tourChip.addEventListener('click', () => {
    if (mode === 'tour') return touch();
    mode = 'tour';
    lastInput = -1e9;
  });
  for (const [k, c] of Object.entries(ui.chips))
    c.addEventListener('click', () => {
      touch();
      live.view = k;
      live.viewT = 0;
      live.orbit = {az: 0, el: 0, zoom: 1};
    });
  ui.matChips.forEach((c) =>
    c.addEventListener('click', () => {
      touch();
      live.mat = c.dataset.mat;
    }));
  const dh = document.createElement('div');
  dh.className = 'depth';
  ui.root.appendChild(dh);
  const setDepth = (e) => {
    const r = dh.getBoundingClientRect();
    live.depth = clamp(0.2 + ((e.clientX - r.left) / r.width) * 1.0, 0.2, 1.2);
  };
  dh.addEventListener('pointerdown', (e) => {
    touch();
    setDepth(e);
    dh.setPointerCapture(e.pointerId);
    dh.onpointermove = setDepth;
    dh.onpointerup = () => (dh.onpointermove = null);
  });
  // orbit + zoom on the 3D view
  let drag = null;
  canvas.addEventListener('pointerdown', (e) => {
    touch();
    drag = {x: e.clientX, y: e.clientY, az: live.orbit.az, el: live.orbit.el};
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!drag) return;
    live.orbit.az = drag.az + (e.clientX - drag.x) * 0.25;
    live.orbit.el = clamp(drag.el + (e.clientY - drag.y) * 0.15, -10, 50);
  });
  canvas.addEventListener('pointerup', () => (drag = null));
  canvas.addEventListener('wheel', (e) => {
    touch();
    live.orbit.zoom = clamp(live.orbit.zoom * Math.exp(e.deltaY * 0.001), 0.35, 2.5);
    e.preventDefault();
  }, {passive: false});
  addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      touch();
      live.s = clamp(live.s + (e.key === 'ArrowRight' ? 0.4 : -0.4), 0, WALK_LEN);
    } else if (e.key === 'b') {
      touch();
      live.press = 'short';
    } else if (e.key === 'l') {
      touch();
      live.press = 'long';
    } else if (/^[1-7]$/.test(e.key)) {
      touch();
      live.view = CHAPTERS[+e.key - 1][0];
      live.viewT = 0;
    } else return;
    audio();
    e.preventDefault();
  });

  // ------------------------------------------------------------ the buzzer, for real (Web Audio, after a click)
  let ac = null;
  const audio = () => {
    if (!ac) try {
      ac = new AudioContext();
    } catch (e) {
      ac = null;
    }
  };
  const playBeeps = (beeps) => {
    if (!ac) return;
    for (const b of beeps) {
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = 'square';
      o.frequency.value = b.hz;
      g.gain.setValueAtTime(0.0001, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.06, ac.currentTime + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + b.dur);
      o.connect(g).connect(ac.destination);
      o.start();
      o.stop(ac.currentTime + b.dur + 0.02);
    }
  };

  // ------------------------------------------------------------ loop
  let prev = performance.now() / 1000;
  const loop = () => {
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, now - prev);
    prev = now;
    if (mode === 'live' && now - lastInput > IDLE) {
      mode = 'tour';
      tourT = 0;
    }
    tourChip.classList.toggle('on', mode === 'tour');
    tourChip.lastChild.textContent = mode === 'tour' ? 'GUIDED TOUR · CLICK ANYTHING TO TAKE CONTROL' : '▶ BACK TO THE GUIDED TOUR';
    ctl.style.opacity = mode === 'live' ? 1 : 0.55;
    if (mode === 'tour') {
      tourT = (tourT + dt) % DURATION;
      const t = tourT;
      const i = clamp(Math.round(t / DT) - 1, 0, tour.snaps.length - 1);
      const sn = tour.snaps[i];
      const [c0, ch] = chapterAt(t);
      scene.frame(sn, {
        t, cut: ss(1.5, 4, t), waves: t < 21 ? 1 : 0.45,
        rays: ss(21.5, 23, t) * (1 - ss(58.5, 60, t)) + ss(67.5, 69, t) * 0.6,
        lambda: ss(9.5, 10.5, t) * (1 - ss(13.6, 14.4, t)), lcd: lcdLines(sn), cam: toCam(camAt(SCRIPT.chapters, t, sn)), walking: t > 34 && t < 58 ? 1 : 0,
      });
      const v = consoleView(tour, t, ui, scene, ch, {rays: 1});
      const key = ch === 'signal' && t >= 14.6 ? 'signal2' : ch;
      v.caption = CAPTIONS[key];
      v.captionO = 1;
      v.cursor = cursorAt(t);
      slider.value = sn.s;
      ui.update(v);
    } else {
      // step the pipeline in real time
      live.acc += dt;
      while (live.acc >= DT) {
        live.acc -= DT;
        live.last = live.pl.step({s: live.s, mat: live.mat, depth: live.depth, press: live.press, dash: live.dash, holdS: live.hold});
        live.press = null;
        live.dash = null;
      }
      const sn = live.last;
      const st = live.pl.st;
      live.viewT += dt;
      const base = VIEWS[live.view](live.viewT * 0.2, sn);
      const cam = {...base, az: base.az + live.orbit.az, el: clamp(base.el + live.orbit.el, -8, 70), d: base.d * live.orbit.zoom};
      scene.frame(sn, {t: sn.t, cut: 1, waves: 0.7, rays: 1, lambda: live.view === 'signal' ? 1 : 0, lcd: lcdLines(sn), cam: toCam(cam), walking: 0});
      const pseudo = {snaps: [sn], raw: st.raw, lines: st.lines, beeps: st.beeps, cmds: st.cmds};
      const v = consoleView(pseudo, sn.t, ui, scene, live.view, {rays: 1});
      v.caption = CAPTIONS[live.view];
      v.captionO = 1;
      v.cursor = null;
      ui.update(v);
      // new beeps -> speaker
      const fresh = st.allBeeps.slice(beepsPlayed);
      beepsPlayed = st.allBeeps.length;
      playBeeps(fresh);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}
