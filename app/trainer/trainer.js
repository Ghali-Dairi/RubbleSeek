// RubbleSeek Field Trainer: a 3D training game for the phone app (game/DESIGN.md).
//   import {openTrainer} from './trainer/trainer.js';
//   const t = await openTrainer(fullScreenDiv, {onExit(result) {...}, level: 1});   ...   t.close();
// Flow: Title -> Scenario (Rescue: collapse site | Exam: phone check) -> Avatar -> Mission -> Briefing -> Play -> Debrief.
// result = {level, found, total, score, timeS, errorsM, stars, scenario, avatar, mission, ...} for the last finished run
// (or null). opts.level opens rescue mission R<level> directly (as before).
// Physics + firmware behaviour: ./physics.js (copy of explainer/shared/physics.js); exam model: ./exam_model.js
// (app/room.js, app/sim.js, config.h, exam.js); seeker screen: ./oled.js (port of firmware/seeker/display.cpp).
// Needs an importmap for "three" and "three/addons/".
import {createWorld} from './world.js';
import {createAudio} from './audio.js';
import {Gfx, paintOled, renderOled} from './oled.js';
import {buildLevel, EXAM_MISSIONS, LEVELS, levelStats, loadProgress, MARK_RADIUS, saveProgress, START, unlocked, unlockedExam} from './levels.js';
import {ALERT_LEVEL, createSeeker, DT, TEAM_RSSI} from './physics.js';
import {drawChart, drawMap, drawRoomMap} from './debrief.js';
import {AVATARS, avatarById, createAvatar, loadProp} from './avatars.js';
import {buildClassroom, toRoom} from './classroom.js';
import {createExamGame} from './exam_game.js';
import {kitLevel, loadSiteKit} from './site_kit.js';
import {EXAM} from './exam_model.js';
import {createDemo} from './demo.js';

const CSS_ID = 'rs-trainer-css';
const FONT_ID = 'rs-trainer-fonts';
function ensureCss() {
  if (!document.getElementById(FONT_ID)) {
    const f = document.createElement('link');
    f.id = FONT_ID;
    f.rel = 'stylesheet';
    f.href = 'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700;800&family=Bricolage+Grotesque:opsz,wght@12..96,500;12..96,700;12..96,800&family=IBM+Plex+Mono:wght@500;600&family=IBM+Plex+Sans:wght@400;500;600&display=swap';
    document.head.appendChild(f);
  }
  let l = document.getElementById(CSS_ID);
  if (l) return Promise.resolve();
  l = document.createElement('link');
  l.id = CSS_ID;
  l.rel = 'stylesheet';
  l.href = new URL('./trainer.css', import.meta.url).href;
  const p = new Promise((res) => {
    l.onload = res;
    l.onerror = res;
    setTimeout(res, 2500);
  });
  document.head.appendChild(l);
  return p;
}

const ICON = {
  pause: '<svg viewBox="0 0 24 24" width="20" height="20"><rect x="6" y="5" width="4" height="14" rx="1" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1" fill="currentColor"/></svg>',
  close: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>',
  back: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  next: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  prev: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  lock: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>',
  star: '<svg viewBox="0 0 24 24" width="16" height="16"><path d="M12 2.8l2.8 5.9 6.4.8-4.7 4.4 1.2 6.4L12 17.2l-5.7 3.1 1.2-6.4L2.8 9.5l6.4-.8z" fill="currentColor"/></svg>',
  team: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.4"/><path d="M15.5 14.2A5 5 0 0 1 21 19"/></svg>',
  low: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M12 4v10M7 10l5 5 5-5M5 20h14"/></svg>',
  rubble: '<svg viewBox="0 0 64 64" width="56" height="56" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"><path d="M6 50l10-14 8 6 10-16 10 12 6-6 8 18z"/><circle cx="34" cy="16" r="3" fill="currentColor"/><path d="M26 10a12 12 0 0 1 16 0M22 6a18 18 0 0 1 24 0" stroke-linecap="round"/></svg>',
  room: '<svg viewBox="0 0 64 64" width="56" height="56" fill="none" stroke="currentColor" stroke-width="3" stroke-linejoin="round"><rect x="6" y="10" width="52" height="44" rx="3"/><path d="M14 26h10M30 26h10M46 26h4M14 38h10M30 38h10M46 38h4"/><circle cx="10" cy="14" r="2.5" fill="currentColor"/><circle cx="54" cy="14" r="2.5" fill="currentColor"/><circle cx="10" cy="50" r="2.5" fill="currentColor"/><circle cx="54" cy="50" r="2.5" fill="currentColor"/></svg>',
};
const fmtTime = (s) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
const fmtM = (v) => (v < 3 ? v.toFixed(1) : String(Math.round(v)));
const fmtRange = (a, b) => `≈ ${fmtM(a)}–${fmtM(b)} m`;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'})[c]);
const ease3 = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);

const TEMPLATE = `
<canvas class="rt-canvas" aria-label="Field Trainer 3D view"></canvas>
<div class="rt-vignette"></div>
<div class="rt-hud" hidden>
  <div class="rt-joyzone"></div>
  <header class="rt-top">
    <button class="rt-ibtn rt-pausebtn" type="button" aria-label="Pause">${ICON.pause}</button>
    <div class="rt-title"><b class="rt-lvl"></b><span class="rt-lvlname"></span></div>
    <div class="rt-stat rt-calmstat"><span class="rt-k">Calm</span><span class="rt-v rt-calm">100%</span><i class="rt-calmbar"><i></i></i></div>
    <div class="rt-stat"><span class="rt-k rt-timek">Time</span><span class="rt-v rt-time">00:00</span></div>
    <div class="rt-stat"><span class="rt-k">Found</span><span class="rt-v rt-found">0/1</span></div>
  </header>
  <div class="rt-compass" aria-hidden="true"><div class="rt-compass-track"></div><i class="rt-caret"></i></div>
  <div class="rt-instr">
    <div class="rt-oled">
      <div class="rt-oled-bezel"><div class="rt-oled-slot"></div></div>
      <div class="rt-oled-cap"><span><i class="rt-hide-s">Seeker </i>S5</span><span class="rt-chan">ch 1</span></div>
    </div>
    <div class="rt-ring" aria-live="polite">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <defs><linearGradient id="rtHeat" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#4aa3ff"/><stop offset=".55" stop-color="#ffb020"/><stop offset="1" stop-color="#ff6a3d"/></linearGradient></defs>
        <circle cx="50" cy="50" r="42" class="rt-ring-track"/>
        <circle cx="50" cy="50" r="42" class="rt-ring-arc" stroke="url(#rtHeat)"/>
        <circle cx="50" cy="50" r="34" class="rt-ring-pulse"/>
      </svg>
      <div class="rt-ring-txt"><b class="rt-range">SCAN</b><span class="rt-rssi">pick a phone</span></div>
    </div>
  </div>
  <div class="rt-banner" aria-live="polite"><span></span></div>
  <section class="rt-phones" aria-label="Phones heard">
    <header><span class="rt-ph-title">Phones<i class="rt-hide-s"> heard</i> <b class="rt-ph-n">0</b></span><button class="rt-ignore" type="button">${ICON.team}<span>Ignore team phones</span><i class="rt-gl y">Y</i></button></header>
    <div class="rt-list"><p class="rt-empty">Listening…</p></div>
    <p class="rt-teamnote" hidden></p>
  </section>
  <div class="rt-phase" hidden></div>
  <section class="rt-alerts" aria-label="Exam alerts">
    <header><span class="rt-ph-title">Alerts</span><b class="rt-al-n">none</b></header>
    <div class="rt-al-body"><div class="rt-al-list"></div><svg class="rt-plan" viewBox="-3 -3 106 86" aria-label="Room plan"></svg></div>
    <p class="rt-cue"></p>
  </section>
  <div class="rt-decide" hidden><span class="rt-desk">Desk</span><button type="button" class="rt-dfound"><i class="rt-gl a">A</i>Phone found</button><button type="button" class="rt-dnothing"><i class="rt-gl x">X</i>Checked, nothing</button></div>
  <div class="rt-joy" hidden><div class="rt-joy-knob"></div></div>
  <div class="rt-joyhint" aria-hidden="true"><div></div></div>
  <button class="rt-low" type="button" aria-pressed="false" aria-label="Hold the seeker low">${ICON.low}<span>Low</span><i class="rt-gl b">B</i></button>
  <button class="rt-mark" type="button" aria-label="Mark a find here"><span>Mark</span><small>Space</small><i class="rt-gl a">A</i></button>
  <div class="rt-toast" role="status"></div>
  <div class="rt-findlabel" hidden></div>
  <div class="rt-coach" hidden><p></p><button type="button">Got it</button></div>
  <div class="rt-keys"></div>
</div>
<div class="rt-screen rt-title-s" hidden></div>
<div class="rt-screen rt-scen" hidden></div>
<div class="rt-screen rt-avsel" hidden></div>
<div class="rt-screen rt-levels" hidden></div>
<div class="rt-screen rt-brief" hidden></div>
<div class="rt-screen rt-pausem" hidden></div>
<div class="rt-screen rt-debrief" hidden></div>
<div class="rt-padbar" aria-hidden="true"></div>
<div class="rt-screen rt-loading"><div class="rt-spin"></div><p>Preparing the site…</p></div>
`;

export async function openTrainer(container, opts = {}) {
  await ensureCss();
  const ac = new AbortController();
  const on = (el, ev, fn, o = {}) => el.addEventListener(ev, fn, {...o, signal: ac.signal});
  const timers = new Set();
  const later = (fn, ms) => {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  };
  const root = document.createElement('div');
  root.className = 'rs-trainer';
  root.innerHTML = TEMPLATE;
  container.appendChild(root);
  const $ = (s) => root.querySelector(s);
  const canvas = $('.rt-canvas');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const coarse = matchMedia('(pointer: coarse)').matches;
  const mobile = coarse || Math.min(innerWidth, innerHeight) < 600;
  root.classList.toggle('rt-touch', coarse);
  root.classList.toggle('rt-reduced', reducedMotion);
  let qMode = opts.quality || 'auto';
  const quality = {
    pr: Math.min(window.devicePixelRatio || 1, qMode === 'low' ? 1 : mobile ? 1.5 : 2),
    bloom: qMode !== 'low',
    shadows: true,
    shadowMap: mobile || qMode === 'low' ? 512 : 1024,
    dust: reducedMotion ? 140 : mobile ? 320 : 650,
    rubble: mobile ? 0.75 : 1,
  };
  const prog = loadProgress();
  prog.exam = prog.exam || {};
  if (!AVATARS.some((a) => a.id === prog.avatar)) prog.avatar = 'amina';
  const audio = createAudio();
  audio.sound = prog.sound !== false;
  audio.haptics = prog.haptics !== false;

  let world;
  try {
    world = await createWorld(canvas, {quality, reducedMotion});
  } catch (e) {
    root.querySelector('.rt-loading').innerHTML = `<p>3D is not available on this device (${esc(e.message || e)}).</p><button class="rt-btn" type="button">Back</button>`;
    let closedF = false;
    const fail = {
      close() {
        if (closedF) return;
        closedF = true;
        ac.abort();
        root.remove();
      },
    };
    on(root.querySelector('.rt-loading button'), 'click', () => {
      fail.close();
      opts.onExit && opts.onExit(null);
    });
    return fail;
  }
  $('.rt-oled-slot').appendChild(world.oledCanvas);
  world.oledCanvas.className = 'rt-oled-canvas';
  const oledOff = document.createElement('canvas');
  oledOff.width = 512;
  oledOff.height = 256;
  const oledCtx = world.oledCanvas.getContext('2d');
  const gfx = new Gfx();

  // props from the asset pipeline (seeker, marker flag, phone); the game runs without them
  loadProp('seeker').then((g) => !closed && world.setSeekerModel(g));
  loadProp('marker_flag').then((g) => !closed && world.setFlagModel(g));
  const phoneProp = loadProp('phone');
  // ------------------------------------------------------------ avatars (GLB when available, procedural otherwise)
  const avCache = new Map();
  const avatar = (id, outfit) => {
    const k = id + '_' + outfit;
    if (!avCache.has(k)) avCache.set(k, createAvatar(id, outfit, {reducedMotion}));
    return avCache.get(k);
  };
  let room = null;                       // the classroom, rebuilt for each exam mission (fresh students and seekers)
  // the Blender site kit: downloaded only when the rescue scenario is entered (progress bar); procedural if it fails
  let kitState = null;
  const kitBar = document.createElement('div');
  kitBar.className = 'rt-kitload';
  kitBar.hidden = true;
  kitBar.innerHTML = '<span>Loading the collapse site…</span><i><i></i></i>';
  root.appendChild(kitBar);
  async function ensureKit() {
    if (kitState) return kitState.kit;
    if (qMode === 'low') {
      kitState = {kit: null};
      return null;
    }
    kitBar.hidden = false;
    const k = await loadSiteKit((d, n) => (kitBar.querySelector('i > i').style.width = `${Math.round((d / n) * 100)}%`));
    kitBar.hidden = true;
    kitState = {kit: k};
    if (k && !closed) world.useKit(k);
    return k;
  }
  const rescueLevel = (n) => (kitState && kitState.kit ? kitLevel(LEVELS[n - 1], kitState.kit) : LEVELS[n - 1]);
  const freshRoom = () => {
    if (room) {
      world.setScenario('rescue');            // take the player, rings and footprints out before the old room goes
      room.dispose();
    }
    room = buildClassroom({quality, reducedMotion});
    return room;
  };

  // ------------------------------------------------------------ sizing
  let screen = 'loading';
  let scenario = prog.scenario === 'exam' ? 'exam' : 'rescue';
  let redrawDebrief = null;
  const view = {w: 1, h: 1, pr: quality.pr, portrait: false};
  const resize = () => {
    const r = root.getBoundingClientRect();
    view.w = Math.max(1, Math.round(r.width));
    view.h = Math.max(1, Math.round(r.height));
    view.portrait = view.h > view.w * 1.05;
    root.classList.toggle('rt-portrait', view.portrait);
    root.classList.toggle('rt-wide', view.w >= 1100);
    world.resize(view.w, view.h, view.pr);
    world.camera.fov = view.portrait ? 62 : 52;
    world.camera.updateProjectionMatrix();
    if (screen === 'debrief' && redrawDebrief) redrawDebrief();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(root);
  resize();
  const setTheme = (scn) => {
    root.classList.toggle('rt-theme-exam', scn === 'exam');
    root.classList.toggle('rt-mode-exam', scn === 'exam');
    root.classList.toggle('rt-theme-neutral', scn === 'neutral');
  };

  // ------------------------------------------------------------ state
  let lastResult = null;
  let G = null;
  let timeScale = 1;
  const keys = new Set();
  const joy = {x: 0, y: 0, active: false, id: -1, ox: 0, oy: 0};
  const look = {id: -1, x: 0, y: 0, swipe: 0};
  const cam = {yaw: START.head + Math.PI, pitch: 0.36, dist: 6.2, tx: 0, ty: 1, tz: 12};
  let dbgTarget = null;
  let busyLoading = false;
  let demo = null;                       // auto demo (demo.js): autopilot + captions; no coach, no debrief while it runs
  let demoCam = false;                   // the camera swings behind the walking avatar
  const demoOn = () => !!(demo && demo.running);

  async function teamFor(L) {
    // the two avatars not chosen stand by the truck; a third rescuer (generic) works across the site
    const others = AVATARS.filter((a) => a.id !== prog.avatar);
    const insts = [];
    for (const [i, t] of L.team.entries()) insts.push(await avatar(i < 2 ? others[i].id : 'karim', 'rescue'));
    return insts;
  }
  const teamName = (L, i) => {
    const others = AVATARS.filter((a) => a.id !== prog.avatar);
    return i < 2 ? others[i].name : 'Karim';
  };

  async function newGame(n) {
    await ensureKit();
    const L = rescueLevel(n);
    const ST = L.start || START;
    const player = await avatar(prog.avatar, 'rescue');
    const team = await teamFor(L);
    world.showcase(null);
    world.loadLevel(L, team);
    world.setPlayer(player);
    const built = buildLevel(L);
    const P = {x: ST.x, z: ST.z, y: 0, head: ST.head, speed: 0, crouch: 0, crouchOn: false};
    const S = [0, 0, 0];
    const pocket = [0, 0, 0];
    const phones = built.victims.map((v) => ({key: v.key, kind: 'victim', on: v.on, mat: v.mat, pile: v.pile, pos: v.pos}));
    if (L.team.length) {
      phones.push({key: 'OWN', kind: 'own', on: true, mat: 'air', pile: null, pos: () => pocket});
      for (const [i, t] of L.team.entries()) phones.push({key: 'T' + i, kind: 'team', on: true, mat: 'air', pile: null, pos: [t.x, world.groundAt(t.x, t.z) + 0.95, t.z]});
    }
    const eng = createSeeker({phones, scatter: built.scatter});
    cam.yaw = ST.head + Math.PI;
    cam.pitch = 0.36;
    cam.dist = 6.2;
    cam.tx = ST.x;
    cam.tz = ST.z;
    P.y = world.groundAt(P.x, P.z);
    return {
      scenario: 'rescue', n, code: 'R' + n, L, built, eng, player: P, avatar: player, S, pocket, t: 0, acc: 0, over: false, endAt: -1, paused: false,
      victims: built.victims.map((v) => ({...v, found: false, err: null, foundT: null, id: null})),
      marks: [], wrong: 0, path: [ST.x, ST.z], hist: [], raws: [], lastSample: -1,
      ui: {oledAt: -1, listAt: -1, trendShown: null, beepAge: 9, markUntil: -1, markSpot: 0, markT: -1},
      trackedKeys: new Set(), ignoredN: 0, coach: null, hints: {}, findLabel: null, foundRange: {},
      feel: {stepAcc: 0, side: 1, fly: null, cine: null, slowUntil: 0, shake: 0, lock: 0},
    };
  }

  async function newExam(n) {
    const M = EXAM_MISSIONS[n - 1];
    const player = await avatar(prog.avatar, 'proctor');
    world.showcase(null);
    const r = freshRoom();
    r.setPhoneModel(await phoneProp);
    // GLB students when available (each a clone with its own mixer); the instanced figures otherwise
    let si = 0;
    await r.useStudents((id) => createAvatar(id, 'student', {reducedMotion, key: si++}));
    world.setScenario('exam', r);
    world.setPlayer(player);
    r.setPresent((label) => !M.empty.includes(label));
    const X = createExamGame({
      mission: M, room: r, audio,
      dom: {phase: $('.rt-phase'), list: $('.rt-al-list'), plan: $('.rt-plan'), cue: $('.rt-cue'), count: $('.rt-al-n'), decide: $('.rt-decide'), desk: $('.rt-desk')},
      toast: (h, k, ms) => toast(h, k === 'hot' ? 'bad' : k === 'cold' ? '' : k, ms),
    });
    const [sx, sz] = [3.2, 3.3];                   // the proctor starts by the door, at the back of the room
    const P = {x: sx, z: sz, y: 0, head: Math.PI, speed: 0, crouch: 0, crouchOn: false};
    cam.yaw = Math.PI * 2 - 0.35;
    cam.pitch = 0.4;                       // over the shoulder: the desks ahead and the students stay in view
    cam.dist = 5.4;
    cam.tx = sx;
    cam.tz = sz;
    return {
      scenario: 'exam', n, code: M.code, M, X, eng: X.eng, player: P, avatar: player, S: [0, 0, 0], t: 0, acc: 0, over: false, endAt: -1, paused: false,
      path: [...toRoom(sx, sz)], hist: [], raws: [], lastSample: -1, marks: [],
      ui: {oledAt: -1, listAt: -1, trendShown: null, beepAge: 9, markUntil: -1, markSpot: 0, markT: -1},
      coach: null, hints: {}, findLabel: null, outcome: null,
      feel: {stepAcc: 0, side: 1, fly: null, cine: null, slowUntil: 0, shake: 0, lock: 0},
    };
  }

  // ------------------------------------------------------------ HUD helpers
  const hud = $('.rt-hud');
  const toastEl = $('.rt-toast');
  let toastTimer = 0;
  function toast(html, kind = '', ms = 2800) {
    toastEl.innerHTML = html;
    toastEl.className = `rt-toast show ${kind}`;
    clearTimeout(toastTimer);
    timers.delete(toastTimer);
    toastTimer = later(() => (toastEl.className = 'rt-toast'), ms);
  }
  const PX_DEG = 2.2;
  {
    const tr = $('.rt-compass-track');
    const names = {0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW'};
    let h = '';
    for (let d = -360; d < 720; d += 15) {
      const a = ((d % 360) + 360) % 360;
      const nm = names[a];
      h += `<span class="${nm ? (nm.length === 1 ? 'c' : 'ic') : 't'}" style="left:${(d + 360) * PX_DEG}px">${nm || ''}</span>`;
    }
    tr.innerHTML = h + '<b class="rt-base">BASE</b><b class="rt-base">BASE</b><b class="rt-base">BASE</b>';
  }
  const compassTrack = $('.rt-compass-track');
  const baseTags = [...root.querySelectorAll('.rt-base')];
  let lastBearing = -999;
  function updateCompass() {
    const bearing = ((((-cam.yaw * 180) / Math.PI) % 360) + 360) % 360;
    if (Math.abs(bearing - lastBearing) < 0.2) return;
    lastBearing = bearing;
    const w = $('.rt-compass').clientWidth;
    compassTrack.style.transform = `translateX(${w / 2 - (bearing + 360) * PX_DEG}px)`;
    if (G) {
      const st0 = G.L && G.L.start ? G.L.start : {x: 0, z: 15};
      const b = ((Math.atan2(st0.x - G.player.x, -(st0.z - G.player.z)) * 180) / Math.PI + 360) % 360;
      baseTags.forEach((el, i) => (el.style.left = `${(b + i * 360) * PX_DEG}px`));
    }
  }
  const ringArc = $('.rt-ring-arc');
  const ringPulse = $('.rt-ring-pulse');
  const CIRC = 2 * Math.PI * 42;
  ringArc.style.strokeDasharray = `${CIRC}`;
  const banner = $('.rt-banner');
  function setBanner(kind) {
    if (G.ui.trendShown === kind) return;
    G.ui.trendShown = kind;
    const span = banner.firstElementChild;
    span.textContent = {hot: 'Hotter', cold: 'Colder', steady: 'Steady', lost: 'Signal lost', none: ''}[kind];
    banner.className = `rt-banner ${kind}`;
    if (kind === 'hot' || kind === 'cold') {
      void banner.offsetWidth;
      banner.classList.add('pop');
    }
  }

  // ------------------------------------------------------------ phone list (rescue)
  const listEl = $('.rt-list');
  const rows = new Map();
  function phoneLabel(key) {
    if (!G || G.scenario !== 'rescue') return '';
    if (key === 'OWN') return 'your phone';
    if (key && key[0] === 'T') return teamName(G.L, +key.slice(1)) + "'s phone";
    return '';
  }
  function renderList() {
    const eng = G.eng;
    const devs = eng.devices();
    $('.rt-ph-n').textContent = devs.length;
    const ign = Object.keys(eng.st.ignored).length;
    const note = $('.rt-teamnote');
    note.hidden = !ign;
    note.textContent = `${ign} team phone${ign === 1 ? '' : 's'} ignored`;
    const empty = listEl.querySelector('.rt-empty');
    if (!devs.length) {
      if (!empty) listEl.innerHTML = '<p class="rt-empty">Listening… no phone heard yet</p>';
      rows.clear();
      return;
    }
    if (empty) empty.remove();
    const seen = new Set();
    devs.slice(0, 6).forEach((d, i) => {
      seen.add(d.id);
      let r = rows.get(d.id);
      if (!r) {
        r = document.createElement('button');
        r.type = 'button';
        r.className = 'rt-row';
        r.dataset.id = d.id;
        r.innerHTML = '<b class="rt-id"></b><span class="rt-meta"><span class="rt-src"></span><span class="rt-age"></span></span><span class="rt-act"></span><span class="rt-bar"><i></i></span><span class="rt-db"></span>';
        rows.set(d.id, r);
      }
      const v = G.victims.find((x) => x.key === d.key);
      const found = v && v.found;
      const tracked = eng.st.state === 'TRACK' && eng.st.target === d.id;
      r.classList.toggle('tracked', tracked);
      r.classList.toggle('found', !!found);
      r.querySelector('.rt-id').textContent = d.id;
      r.querySelector('.rt-src').innerHTML = (d.src.includes('W') ? '<i class="w">Wi-Fi</i>' : '') + (d.src.includes('B') ? '<i class="b">BLE</i>' : '');
      const lvl = Math.max(4, Math.min(100, ((d.rssi + 95) * 100) / 55));
      const bar = r.querySelector('.rt-bar i');
      bar.style.width = `${lvl}%`;
      bar.style.background = d.rssi >= -55 ? 'var(--hot)' : d.rssi >= -75 ? 'var(--amber)' : 'var(--cold)';
      r.querySelector('.rt-db').textContent = `${d.rssi} dBm`;
      r.querySelector('.rt-age').textContent = d.age < 1 ? 'now' : `${d.age} s`;
      r.querySelector('.rt-act').textContent = found ? 'Found' : tracked ? 'Tracking' : 'Track';
      if (listEl.children[i] !== r) listEl.insertBefore(r, listEl.children[i] || null);
    });
    for (const [id, r] of rows) if (!seen.has(id)) {
      r.remove();
      rows.delete(id);
    }
  }
  on(listEl, 'click', (e) => {
    const r = e.target.closest('.rt-row');
    if (!r || !G || G.scenario !== 'rescue') return;
    audio.unlock();
    audio.click();
    const id = r.dataset.id;
    const eng = G.eng;
    if (eng.st.state === 'TRACK' && eng.st.target === id) {
      eng.stop();
      toast(`Stopped tracking <b>${id}</b>`);
    } else if (eng.track(id)) {
      G.trackedKeys.add(eng.st.keyOf[id]);
      G.ui.trendShown = null;
      toast(`Tracking phone <b>${id}</b> · walk slowly and watch the trend`);
    }
    renderList();
  });
  on($('.rt-ignore'), 'click', () => {
    if (!G || G.scenario !== 'rescue') return;
    audio.unlock();
    const before = G.eng.st.target;
    const added = G.eng.ignoreTeam();
    G.ignoredN += added.length;
    if (added.length) toast(`${added.length} team phone${added.length > 1 ? 's' : ''} ignored: <b>${added.join(', ')}</b>${added.includes(before) ? ' · tracking stopped' : ''}`, 'ok');
    else toast(`No phone at ≥ ${TEAM_RSSI} dBm right now. Stand next to your team first.`);
    renderList();
    if (G.coach && G.coach.step === 'team') nextCoach();
  });
  // exam: tap an alert to make the handheld verify it
  on($('.rt-al-list'), 'click', (e) => {
    const b = e.target.closest('.rt-al');
    if (!b || !G || G.scenario !== 'exam') return;
    audio.unlock();
    audio.click();
    G.X.focusAlert(+b.dataset.id);
    G.ui.trendShown = null;
  });
  on($('.rt-dfound'), 'click', () => decideExam('found'));
  let deskDismissed = null;
  on($('.rt-dnothing'), 'click', () => decideExam('nothing'));

  // ------------------------------------------------------------ OLED + guidance HUD at 4 Hz
  function updateOled() {
    const eng = G.eng;
    const st = eng.st;
    const devs = eng.devices();
    const exam = G.scenario === 'exam';
    const ex = exam ? G.X.oled() : null;
    let screenName = G.t < 1.4 ? 'boot' : st.state === 'TRACK' || (ex && ex.trackId === 'VFY') ? 'track' : 'scan';
    if (G.t < G.ui.markUntil) screenName = 'found';
    const fm = exam ? 0 : devs.filter((d) => G.victims.some((v) => v.key === d.key && /iPhone/.test(v.model))).length;
    const inArea = !exam || ex.inArea;
    renderOled(gfx, {
      screen: screenName, gpsQ: 3, lora: true, radio: 'S', devices: devs.length, naive: devs.reduce((s, d) => s + d.addrs, 0),
      bestId: devs[0]?.id ?? '-', bestRssi: devs[0]?.rssi ?? -127, findMy: fm, spot: G.ui.markSpot,
      foundMsg: G.t - G.ui.markT < 1.1 ? 'LoRa: sending...' : 'LoRa: ACK received',
      trackId: exam ? ex.trackId : st.target, inArea, rssi: st.state === 'TRACK' ? st.gRssi : -127, trend: inArea ? st.trend : 0,
      dmin: st.dmin, dmax: st.dmax, level: inArea ? st.level : 0, muted: !audio.sound, lost: st.state !== 'TRACK' || st.lost,
    });
    paintOled(oledCtx, gfx.px, oledOff);
    world.oledUpdated();
    $('.rt-chan').textContent = `ch ${st.chan} · ${st.heard} heard`;
    const tracking = st.state === 'TRACK';
    const lvl = tracking && !st.lost && inArea ? st.level : 0;
    ringArc.style.strokeDashoffset = `${CIRC * (1 - lvl / 100)}`;
    root.style.setProperty('--prox', lvl / 100);
    const rng = $('.rt-range');
    const rs = $('.rt-rssi');
    if (exam && !(ex.trackId === 'VFY')) {
      rng.textContent = 'Listen';
      rs.textContent = G.X.S.phase === 'exam' ? 'no open alert' : 'baseline';
      setBanner('none');
    } else if (exam && !inArea) {
      rng.textContent = 'Patrol';
      rs.textContent = tracking && !st.lost ? `${st.gRssi} dBm · go to zone` : 'go to the zone';
      setBanner('none');
    } else if (!tracking) {
      rng.textContent = 'Scan';
      rs.textContent = devs.length ? 'tap a phone' : 'listening';
      setBanner('none');
    } else if (st.lost) {
      rng.textContent = 'Lost';
      rs.textContent = `${st.target} · move slowly`;
      setBanner('lost');
    } else {
      rng.textContent = fmtRange(st.dmin, st.dmax);
      rs.textContent = `${st.gRssi} dBm`;
      setBanner(st.trend > 0 ? 'hot' : st.trend < 0 ? 'cold' : 'steady');
    }
    $('.rt-ring').className = `rt-ring ${!tracking || (exam && !inArea) ? 'idle' : st.lost ? 'lost' : lvl > 70 ? 'hot' : lvl > 35 ? 'warm' : 'cold'}`;
  }

  // ------------------------------------------------------------ rescue: MARK (firmware mark())
  function mark() {
    if (!G || G.scenario !== 'rescue' || G.over || G.paused || screen !== 'play' || G.feel.cine) return;
    audio.unlock();
    const sx = G.S[0];
    const sz = G.S[2];
    const eng = G.eng;
    G.ui.markSpot++;
    G.ui.markUntil = G.t + 3;
    G.ui.markT = G.t;
    G.avatar.play('Mark');
    let best = null;
    let bd = 1e9;
    for (const v of G.victims) {
      if (v.found) continue;
      const d = Math.hypot(v.pos[0] - sx, v.pos[2] - sz);
      if (d < bd) {
        bd = d;
        best = v;
      }
    }
    const st = eng.st;
    if (best && bd <= MARK_RADIUS) {
      best.found = true;
      best.err = bd;
      best.foundT = G.t;
      best.id = eng.idOf(best.key) || null;
      if (st.state === 'TRACK' && st.target === best.id) {
        G.foundRange[best.key] = {dmin: st.dmin, dmax: st.dmax, rssi: st.gRssi, d: Math.hypot(G.S[0] - best.pos[0], G.S[1] - best.pos[1], G.S[2] - best.pos[2])};
        eng.stop();
      }
      G.marks.push({x: sx, z: sz, ok: true, t: G.t});
      world.addMark(sx, sz, true);
      const gy = world.groundAt(best.pos[0], best.pos[2]);
      world.addBeacon(best.pos[0], gy, best.pos[2]);
      world.revealPhone(best.pos, '#5fd6a0', false);
      later(() => G && G.scenario === 'rescue' && world.plantFlag(sx + 0.35, sz + 0.2), 1000);   // at the end of Mark
      G.findLabel = {x: best.pos[0], y: gy + 2.4, z: best.pos[2], until: G.t + 6};
      const fl = $('.rt-findlabel');
      fl.innerHTML = `<b>Victim located</b><span>${best.id ? 'Phone ' + best.id : best.label} · ${bd.toFixed(1)} m off · ${Math.round(G.t)} s</span>`;
      fl.hidden = false;
      fl.classList.remove('show');
      void fl.offsetWidth;
      fl.classList.add('show');
      audio.found();
      rumble(0.45, 0.8, 0.6);
      root.classList.add('rt-flash');
      later(() => root.classList.remove('rt-flash'), 700);
      later(() => G && G.avatar && G.avatar.play('Celebrate'), 900);
      // teammates turn to the find and wave
      for (const n of world.npcs) {
        n.m.root.rotation.y = Math.atan2(best.pos[0] - n.m.root.position.x, best.pos[2] - n.m.root.position.z);
        n.m.play('Wave');
      }
      findMoment(best.pos[0], gy, best.pos[2]);
      const left = G.victims.filter((v) => v.on && !v.found).length;
      const missing = G.victims.filter((v) => !v.found).length;
      toast(left ? `<b>Find marked.</b> ${missing} still missing: pick the next phone in the list.` : missing ? `<b>Find marked.</b> The seeker hears no other unknown phone. ${missing} still missing.` : '<b>All victims located.</b>', 'ok', 3400);
      if (G.coach) nextCoach('mark');
      if (!left) G.endAt = G.t + 3.6;
    } else {
      G.wrong++;
      audio.wrong();
      audio.thud();
      rumble(0.25, 0.2, 0.9);
      G.marks.push({x: sx, z: sz, ok: false, t: G.t});
      world.addMark(sx, sz, false);
      world.puff(sx, world.groundAt(sx, sz), sz, reducedMotion ? 3 : 12, 0.7);
      if (!reducedMotion) G.feel.shake = 0.35;
      later(() => G && G.avatar && G.avatar.play('Wrong'), 500);
      const mate = G.L.team.map((t, i) => ({...t, name: teamName(G.L, i)})).find((t) => Math.hypot(t.x - sx, t.z - sz) < 1.6);
      let msg;
      if (mate) msg = `<b>That is ${esc(mate.name)}, a teammate.</b> Their phone is not a victim: press Ignore team phones when you stand next to them.`;
      else if (st.state === 'TRACK' && !st.lost) msg = `<b>Nothing here.</b> Signal says ${fmtRange(st.dmin, st.dmax)} — keep following the trend.`;
      else if (st.state === 'TRACK') msg = '<b>Nothing here.</b> The signal is lost: go back to where it was stronger.';
      else msg = '<b>Nothing here.</b> Track a phone first: the seeker guides you to one phone at a time.';
      toast(msg, 'bad', 4200);
    }
    audio.mark();
    updateOled();
    renderList();
    updateTop();
  }
  /** slow motion + a quarter orbit around the spot (skipped with reduced motion) */
  function findMoment(x, y, z) {
    if (reducedMotion) return;
    G.feel.slowUntil = performance.now() + 1300;
    G.feel.cine = {t: 0, dur: 2.6, x, y: y + 0.6, z, yaw0: cam.yaw, yaw1: cam.yaw + Math.PI / 2, dist: 5.4, pitch: 0.42};
  }

  // ------------------------------------------------------------ exam: the decision at a desk
  function decideExam(kind) {
    if (!G || G.scenario !== 'exam' || G.over || G.paused || G.X.S.busy || screen !== 'play') return;
    if (!G.X.S.nearDesk) return;
    audio.unlock();
    audio.click();
    G.X.S.busy = true;
    G.avatar.play('Inspect');
    G.feel.lock = 1.8;
    later(() => {
      if (!G || G.scenario !== 'exam') return;
      const res = G.X.decide(kind);
      G.X.S.busy = false;
      if (!res) return;
      if (res.kind === 'found') {
        audio.found();
        rumble(0.4, 0.7, 0.5);
        G.avatar.play('Confirm');
        root.classList.add('rt-flash');
        later(() => root.classList.remove('rt-flash'), 700);
        const t = G.X.layout.tables.find((q) => q.label === res.dev.desk);
        const [wx, wz] = [t.x - 5, t.y - 4];
        if (!reducedMotion) {
          G.feel.slowUntil = performance.now() + 900;
          G.feel.cine = {t: 0, dur: 2.2, x: wx, y: 0.9, z: wz, yaw0: cam.yaw, yaw1: cam.yaw + Math.PI / 3, dist: 3.2, pitch: 0.5};
        }
        G.findLabel = {x: wx, y: 1.7, z: wz, until: G.t + 5};
        const fl = $('.rt-findlabel');
        fl.innerHTML = `<b>Phone found</b><span>Desk ${esc(res.dev.desk)} · ${fmtTime(G.X.S.examT)}</span>`;
        fl.hidden = false;
        fl.classList.remove('show');
        void fl.offsetWidth;
        fl.classList.add('show');
      } else if (res.kind === 'nothing-ok') {
        audio.chime();
        G.avatar.play('Confirm');
      } else if (res.kind === 'false') {
        audio.wrong();
        audio.thud();
        rumble(0.25, 0.2, 0.9);
        G.avatar.play('Wrong');
        if (!reducedMotion) G.feel.shake = 0.25;
      } else audio.click();
      toast(res.html, res.ok ? 'ok' : res.ok === false ? 'bad' : '', 4200);
      if (G.coach) hideCoach();
    }, 1500);
  }

  // ------------------------------------------------------------ coach marks (R1, E1) and hints
  const coachEl = $('.rt-coach');
  const COACH = [
    {step: 'move', sel: '.rt-joyhint', text: () => (coarse ? 'Move with your <b>left thumb</b>. Drag on the right side to look around.' : 'Move with <b>WASD</b> or the arrow keys. Drag the view or use <b>Q / E</b> to turn.')},
    {step: 'list', sel: '.rt-phones', text: () => 'The seeker already hears a phone. <b>Tap it to TRACK</b> (or press T).'},
    {step: 'hot', sel: '.rt-banner, .rt-oled', text: () => 'Walk one way for a few seconds. <b>HOTTER</b>: you are getting closer. <b>COLDER</b>: turn around. The buzzer climbs in pitch and beeps faster as you close in.'},
    {step: 'range', sel: '.rt-ring', text: () => 'The ring shows how close you are, and the distance as a <b>range</b>, never one number: the seeker only knows the signal strength.'},
    {step: 'mark', sel: '.rt-mark', text: () => 'When the signal is strongest and every way is colder, stand still over it and press <b>MARK</b>.'},
  ];
  function showCoach(text, sel, step) {
    if (demoOn()) return;
    root.querySelectorAll('.rt-hl').forEach((e) => e.classList.remove('rt-hl'));
    if (sel) root.querySelectorAll(sel).forEach((e) => e.classList.add('rt-hl'));
    coachEl.querySelector('p').innerHTML = text;
    coachEl.hidden = false;
    coachEl.classList.remove('show');
    void coachEl.offsetWidth;
    coachEl.classList.add('show');
    G.coach = {step, at: G.t};
  }
  function hideCoach() {
    coachEl.hidden = true;
    root.querySelectorAll('.rt-hl').forEach((e) => e.classList.remove('rt-hl'));
    if (G) G.coach = null;
  }
  function nextCoach(force) {
    if (!G || !G.coach) return;
    const i = COACH.findIndex((c) => c.step === G.coach.step);
    if (i < 0 || force === 'mark') {
      hideCoach();
      if (i >= 0) {
        prog.tutorialDone = true;
        saveProgress(prog);
      }
      return;
    }
    const n = COACH[i + 1];
    if (!n) return hideCoach();
    showCoach(n.text(), n.sel, n.step);
  }
  on(coachEl.querySelector('button'), 'click', () => {
    audio.unlock();
    if (!G || !G.coach) return hideCoach();
    if (COACH.some((c) => c.step === G.coach.step)) nextCoach();
    else hideCoach();
  });
  function hint(key, text, sel) {
    if (!G || G.hints[key] || (G.coach && !G.coach.step.startsWith('hint:'))) return;
    G.hints[key] = true;
    showCoach(text, sel, 'hint:' + key);
  }
  let moved0 = 0;
  function coachTick() {
    const c = G.coach;
    const st = G.eng.st;
    if (c && c.step.startsWith('hint:') && G.t - c.at > 12) hideCoach();
    if (G.scenario === 'exam') {
      const X = G.X;
      if (G.n === 1) {
        if (X.S.phase === 'baseline' && G.t > 1.5) hint('base', 'First the seekers <b>learn the empty room</b>: every device heard now (projector, access point, your phone) is ignored later.', '.rt-phase');
        if (X.S.phase === 'exam' && !X.S.alerts.length && X.S.examT > 1) hint('wait', 'Students write. <b>Wait for an alert</b>: it appears here with a zone and an uncertainty circle on the room plan.', '.rt-alerts');
        if (X.S.alerts.length && !X.S.inArea) hint('alert', 'An alert! <b>Walk calmly</b> to the circle: hurrying or hovering over students lowers the room’s calm. The handheld says <b>PATROL</b> until you are close.', '.rt-alerts');
        if (X.S.inArea) hint('area', 'Inside the area: the handheld now says <b>HOTTER / COLDER</b>. Find the desk where the signal is strongest.', '.rt-banner, .rt-oled');
        if (!$('.rt-decide').hidden) hint('decide', 'At a desk: <b>Phone found</b> or <b>Checked, nothing</b>. A wrong accusation costs the most.', '.rt-decide');
      }
      if (X.S.calm < 55 && X.S.phase === 'exam') hint('calm', 'The students are getting nervous. <b>Walk calmly</b> and do not stand over them.', '.rt-calmstat');
      return;
    }
    if (G.n === 1 && c) {
      if (c.step === 'move' && moved0 > 3) nextCoach();
      else if (c.step === 'list' && st.state === 'TRACK') nextCoach();
      else if (c.step === 'hot' && (G.t - c.at > 22 || (st.trend !== 0 && G.t - c.at > 8))) nextCoach();
      else if (c.step === 'range' && G.t - c.at > 9) nextCoach();
    }
    if (G.n >= 3 && st.state === 'TRACK' && !st.lost) {
      const key = st.keyOf[st.target];
      if (key && key[0] === 'T' && st.gRssi >= TEAM_RSSI) hint('mate', `Strong and steady at ${st.gRssi} dBm next to a teammate: that is <b>${esc(phoneLabel(key))}</b>, not a victim. Press <b>Ignore team phones</b>.`, '.rt-ignore');
      if (key === 'OWN') hint('own', 'You are tracking <b>your own phone</b> (always the strongest). Press <b>Ignore team phones</b> to hide it.', '.rt-ignore');
    }
    if (G.n === 5 && G.t > 50 && !G.victims.some((v) => G.eng.idOf(v.key))) hint('rc', 'Nothing heard yet. 80 cm of concrete lets the signal out only near the <b>edges</b> of a pile: sweep the flanks, press <b>Low</b> to hold the seeker against the rubble.', '.rt-low');
  }

  // ------------------------------------------------------------ top bar
  function updateTop() {
    if (!G) return;
    if (G.scenario === 'exam') {
      const S = G.X.S;
      $('.rt-time').textContent = fmtTime(S.phase === 'exam' ? S.examT : 0);
      const phones = G.X.devs.filter((d) => d.kind === 'phone' && !d.corridor);
      $('.rt-found').textContent = `${phones.filter((d) => d.resolved === 'found').length}/${phones.length}`;
      $('.rt-calm').textContent = `${Math.round(S.calm)}%`;
      const bar = $('.rt-calmbar i');
      bar.style.width = `${S.calm}%`;
      bar.style.background = S.calm > 70 ? 'var(--ok)' : S.calm > 40 ? 'var(--amber)' : 'var(--hot)';
      return;
    }
    $('.rt-time').textContent = fmtTime(G.t);
    $('.rt-found').textContent = `${G.victims.filter((v) => v.found).length}/${G.victims.length}`;
  }

  // ------------------------------------------------------------ screens
  const scr = {title: $('.rt-title-s'), scen: $('.rt-scen'), avsel: $('.rt-avsel'), levels: $('.rt-levels'), brief: $('.rt-brief'), pausem: $('.rt-pausem'), debrief: $('.rt-debrief'), loading: $('.rt-loading')};
  function show(name) {
    screen = name;
    for (const [k, el] of Object.entries(scr)) el.hidden = !(k === name || (name === 'pause' && k === 'pausem'));
    hud.hidden = !(name === 'play' || name === 'pause');
    root.dataset.screen = name;
    if (name !== 'play' && name !== 'pause') audio.ambient(null);
    updatePadBar();
    if (pad.active && name !== 'play') later(() => {
      if (screen !== name) return;
      const list = focusables();
      const f = list.length && defaultFocus(list);
      if (f) setFocus(f);
    }, 60);
  }
  const stars = (n) => [1, 2, 3].map((i) => `<i class="${i <= n ? 'on' : ''}">${ICON.star}</i>`).join('');
  const bind = (el, sel, fn) => el.querySelector(sel)?.addEventListener('click', (e) => {
    audio.unlock();
    audio.click();
    fn(e);
  }, {signal: ac.signal});
  const menuCam = {mode: 'orbit', orbit: 0.6, turn: 0, turnV: 0.45, oledT: 0};
  // the neutral entry: the seeker on a studio stage (neither the collapse site nor the classroom)
  function backdropStudio() {
    world.showcase(null);
    world.setScenario('studio');
    world.setStudioTint(null);
    menuCam.mode = 'studio';
  }
  let vignettes = null;
  function makeVignettes() {
    if (vignettes) return vignettes;
    // one still of each world for its scenario card
    // rescue: a still of the Blender site, pre-rendered (the exam path must not download the site kit)
    const a = new URL('./assets/vignette_rescue.jpg', import.meta.url).href;
    const r = freshRoom();
    r.setPresent(() => true);
    r.seatStudents(true);
    r.update(1, 0);
    r.update(1, 0);
    world.setScenario('exam', r);
    const b = world.snapshot([4.4, 2.6, 3.6], [-1.2, 0.8, -1.6], 480, 270, 55);
    vignettes = {rescue: a, exam: b};
    return vignettes;
  }
  function backdropRescue() {
    world.showcase(null);
    world.loadLevel(rescueLevel(3), []);
    menuCam.mode = 'orbit';
  }
  const starsTotal = (scn) => (scn === 'exam' ? Object.values(prog.exam).reduce((s, b) => s + (b.stars || 0), 0) : Object.values(prog.best).reduce((s, b) => s + (b.stars || 0), 0));

  function showTitle() {
    G = null;
    hideCoach();
    setTheme('neutral');
    backdropStudio();
    const a = avatarById(prog.avatar);
    scr.title.innerHTML = `<div class="rt-menu rt-title-menu">
      <header class="rt-menu-top"><button class="rt-ibtn rt-exit" type="button" aria-label="Exit trainer">${ICON.close}</button><span class="rt-kicker">RubbleSeek · training</span></header>
      <div class="rt-hero"><h1>Field<br>Trainer</h1><p>Two real jobs of the seeker, with its real radio model and firmware: find buried phones on a collapse site, and check an exam room calmly.</p>
        <div class="rt-hero-actions"><button class="rt-btn primary big rt-play" type="button">Play</button><button class="rt-btn big rt-demo-btn" type="button">▶ Auto demo · how it detects</button>${prog.scenario ? `<button class="rt-btn rt-cont" type="button">Continue · ${prog.scenario === 'exam' ? 'Phone check' : 'Collapse site'} · ${esc(a.name)}</button>` : ''}</div></div>
      <footer class="rt-menu-foot"><button class="rt-chip rt-snd" type="button" aria-pressed="${audio.sound}">Sound ${audio.sound ? 'on' : 'off'}</button><button class="rt-chip rt-hap" type="button" aria-pressed="${audio.haptics}">Haptics ${audio.haptics ? 'on' : 'off'}</button><span class="rt-note">Phones that are off, flat or in flight mode cannot be detected.</span></footer>
    </div>`;
    show('title');
    bind(scr.title, '.rt-exit', exit);
    bind(scr.title, '.rt-play', showScenario);
    bind(scr.title, '.rt-demo-btn', () => showDemoMenu());
    bind(scr.title, '.rt-cont', () => showMissions(prog.scenario));
    bindSettings(scr.title);
  }

  // ------------------------------------------------------------ auto demo: choose, watch, then replay or play
  function showDemoMenu(end = null) {
    G = null;
    hideCoach();
    setTheme('neutral');
    const vg = makeVignettes();
    backdropStudio();
    const card = (k, kicker, title, text) => `<button class="rt-scard ${k === 'exam' ? 'exam' : 'rescue'}" type="button" data-d="${k}">
        ${k === 'both' ? '' : `<span class="rt-scard-vig" style="background-image:url(${vg[k]})"></span>`}
        <span class="rt-kicker">${kicker}</span><b>${title}</b><span class="rt-scard-p">${text}</span>
        <span class="rt-scard-f"><span>▶ Watch</span></span></button>`;
    scr.scen.innerHTML = `<div class="rt-menu">
      <header class="rt-menu-top"><button class="rt-ibtn rt-back" type="button" aria-label="Back">${ICON.back}</button><span class="rt-kicker">${end ? 'Demo finished · watch again or play it yourself' : 'Auto demo · the trainer plays and explains each step'}</span></header>
      <div class="rt-scards rt-demo-cards">
        ${card('rescue', 'Rescue mode · about 1:45', 'How it finds a buried phone', 'Listen to Wi-Fi and Bluetooth, group random addresses into phones, smooth the RSSI, follow HOTTER / COLDER with the buzzer, mark the find and report it over LoRa.')}
        ${card('exam', 'Exam mode · about 1:30', 'How it spots a phone in an exam', 'Learn the empty room, notice a new device, detect data bursts (phone in use), locate the zone with 4 seekers, check calmly at one desk.')}
        ${card('both', 'Both scenarios · about 3:15', 'The full walkthrough', 'Rescue first, then the exam room: one device, one listening pipeline, two jobs.')}
      </div>
      <footer class="rt-menu-foot">${end ? '<button class="rt-btn primary rt-demo-play" type="button">Play it yourself</button>' : ''}<span class="rt-note">Same physics and firmware model as the device. Click once to allow the buzzer sound.</span></footer>
    </div>`;
    show('scen');
    bind(scr.scen, '.rt-back', showTitle);
    bind(scr.scen, '.rt-demo-play', showScenario);
    scr.scen.querySelectorAll('.rt-scard').forEach((c) => c.addEventListener('click', () => {
      audio.unlock();
      audio.click();
      startDemo(c.dataset.d);
    }, {signal: ac.signal}));
  }
  function startDemo(kind) {
    if (!demo) {
      demo = createDemo({
        root, api: API,
        G: () => G,
        startRescue: (n) => {
          scenario = 'rescue';
          return startMission(n);
        },
        startExam: (n) => {
          scenario = 'exam';
          return startMission(n);
        },
        cam: (onoff) => (demoCam = onoff),
        onEnd: (k, user) => (user ? showTitle() : showDemoMenu(k)),
      });
    }
    demo.run(kind);
  }

  function showScenario() {
    G = null;
    hideCoach();
    setTheme('neutral');
    const vg = makeVignettes();
    backdropStudio();
    const card = (k) => {
      const ex = k === 'exam';
      const done = starsTotal(k);
      return `<button class="rt-scard ${ex ? 'exam' : 'rescue'}" type="button" data-s="${k}">
        <span class="rt-scard-vig" style="background-image:url(${vg[k]})"></span>
        <span class="rt-scard-ic">${ex ? ICON.room : ICON.rubble}</span>
        <span class="rt-kicker">${ex ? 'Exam mode' : 'Rescue mode'}</span>
        <b>${ex ? 'Phone check' : 'Collapse site'}</b>
        <span class="rt-scard-p">${ex ? 'A 10 × 8 m exam room, four corner seekers, the proctor’s handheld. An alert is a cue to look, never proof.' : 'A village street after the earthquake. Follow hotter / colder to phones under the rubble and mark them.'}</span>
        <span class="rt-scard-f"><span class="rt-stars">${stars(Math.min(3, Math.round(done / (ex ? 4 : 5))))}</span><span>${done}/${ex ? 12 : 15} stars · ${ex ? 'missions E1–E4' : 'missions R1–R5'}</span></span>
      </button>`;
    };
    scr.scen.innerHTML = `<div class="rt-menu">
      <header class="rt-menu-top"><button class="rt-ibtn rt-back" type="button" aria-label="Back">${ICON.back}</button><span class="rt-kicker">Choose a scenario</span></header>
      <div class="rt-scards">${card('rescue')}${card('exam')}</div>
    </div>`;
    show('scen');
    bind(scr.scen, '.rt-back', showTitle);
    scr.scen.querySelectorAll('.rt-scard').forEach((c) => {
      const tint = () => world.setStudioTint(c.dataset.s);
      const rest = () => world.setStudioTint(null);
      c.addEventListener('pointerenter', tint, {signal: ac.signal});
      c.addEventListener('focus', tint, {signal: ac.signal});
      c.addEventListener('pointerleave', rest, {signal: ac.signal});
      c.addEventListener('blur', rest, {signal: ac.signal});
    });
    scr.scen.querySelectorAll('.rt-scard').forEach((c) => c.addEventListener('click', () => {
      audio.unlock();
      audio.click();
      prog.scenario = c.dataset.s;
      saveProgress(prog);
      showAvatar(c.dataset.s);
    }, {signal: ac.signal}));
  }

  let avIndex = 0;
  const showRescue = () => (kitState && kitState.kit ? {x: 0.5, z: -10.2} : {x: 0, z: 9.8});
  const SHOW_EXAM = {x: 0.6, z: -1.95};       // front aisle, seen from the board side: the empty room is the backdrop
  async function showAvatar(scn) {
    scenario = scn;
    G = null;
    setTheme(scn);
    avIndex = Math.max(0, AVATARS.findIndex((a) => a.id === prog.avatar));
    if (scn === 'exam') {
      world.setScenario('exam', freshRoom());
      room.setRowVisible('A', false);
    } else {
      await ensureKit();
      if (closed) return;
      backdropRescue();
    }
    menuCam.mode = 'showcase';
    menuCam.turn = 0;
    scr.avsel.innerHTML = `<div class="rt-menu rt-av-menu">
      <header class="rt-menu-top"><button class="rt-ibtn rt-back" type="button" aria-label="Back">${ICON.back}</button><span class="rt-kicker">${scn === 'exam' ? 'Phone check · proctor' : 'Collapse site · rescuer'}</span></header>
      <div class="rt-av-card"><div class="rt-av-nav"><button class="rt-ibtn rt-av-prev" type="button" aria-label="Previous avatar">${ICON.prev}</button><div class="rt-av-dots"></div><button class="rt-ibtn rt-av-next" type="button" aria-label="Next avatar">${ICON.next}</button></div><h2 class="rt-av-name"></h2><p class="rt-av-role"></p><p class="rt-av-wear"></p><button class="rt-btn primary rt-av-go" type="button">Choose</button></div>
    </div>`;
    show('avsel');
    bind(scr.avsel, '.rt-back', showScenario);
    bind(scr.avsel, '.rt-av-prev', () => cycleAvatar(-1));
    bind(scr.avsel, '.rt-av-next', () => cycleAvatar(1));
    bind(scr.avsel, '.rt-av-go', () => {
      prog.avatar = AVATARS[avIndex].id;
      saveProgress(prog);
      showMissions(scn);
    });
    await cycleAvatar(0);
  }
  async function cycleAvatar(d) {
    avIndex = (avIndex + d + AVATARS.length) % AVATARS.length;
    const a = AVATARS[avIndex];
    const scn = scenario;
    const inst = await avatar(a.id, scn === 'exam' ? 'proctor' : 'rescue');
    if (screen !== 'avsel' || scenario !== scn) return;
    world.showcase(inst, scn === 'exam' ? SHOW_EXAM : showRescue());
    menuCam.turn = 0;
    const card = scr.avsel;
    card.querySelector('.rt-av-name').textContent = a.name;
    card.querySelector('.rt-av-role').textContent = scn === 'exam' ? a.proctorRole : a.rescueRole;
    card.querySelector('.rt-av-wear').textContent = scn === 'exam' ? a.proctorWear : a.rescueWear;
    card.querySelector('.rt-av-go').textContent = `Play as ${a.name}`;
    card.querySelector('.rt-av-dots').innerHTML = AVATARS.map((x, i) => `<i class="${i === avIndex ? 'on' : ''}"></i>`).join('');
  }

  async function showMissions(scn) {
    scenario = scn === 'exam' ? 'exam' : 'rescue';
    if (scenario === 'rescue') await ensureKit();
    G = null;
    hideCoach();
    setTheme(scenario);
    world.showcase(null);
    if (scenario === 'exam') {
      world.setScenario('exam', freshRoom());
      menuCam.mode = 'room';
    } else backdropRescue();
    const a = avatarById(prog.avatar);
    let cards;
    if (scenario === 'rescue') {
      cards = LEVELS.map((L) => {
        const s = levelStats(L);
        const ok = unlocked(prog, L.n);
        const best = prog.best[L.n];
        return `<button class="rt-card ${ok ? '' : 'locked'}" type="button" data-n="${L.n}" ${ok ? '' : 'aria-disabled="true"'}>
          <span class="rt-card-n">R${L.n}</span>
          <span class="rt-card-h"><b>${esc(L.name)}</b><small>${esc(L.sub)}</small></span>
          <dl class="rt-card-stats">
            <div><dt>Material</dt><dd>${esc(s.material)}</dd></div>
            <div><dt>Per 10 cm</dt><dd>${s.db10 ? s.db10.toFixed(1) + ' dB' : '—'}</dd></div>
            <div><dt>Depth</dt><dd>${s.depthCm ? s.depthCm + ' cm' : 'surface'}</dd></div>
            <div><dt>Expected loss</dt><dd>${s.loss ? '≈ ' + Math.round(s.loss) + ' dB' : '0 dB'}</dd></div>
          </dl>
          <span class="rt-card-f">${ok ? `<span class="rt-stars">${stars(best?.stars || 0)}</span><span class="rt-card-range">BLE heard ≤ ${s.rangeBle > 60 ? '60+' : fmtM(s.rangeBle)} m</span>` : `<span class="rt-lock">${ICON.lock} Finish R${L.n - 1}</span>`}</span>
        </button>`;
      }).join('');
    } else {
      cards = EXAM_MISSIONS.map((M) => {
        const ok = unlockedExam(prog, M.n);
        const best = prog.exam[M.n];
        const phones = M.devices.filter((d) => d.kind === 'phone' && !d.corridor).length;
        const alert = M.devices.some((d) => d.state === 'use') ? (M.devices.some((d) => d.state === 'standby' && !d.corridor) ? 'presence + in use' : 'in use') : 'presence';
        return `<button class="rt-card ${ok ? '' : 'locked'}" type="button" data-n="${M.n}" ${ok ? '' : 'aria-disabled="true"'}>
          <span class="rt-card-n">${M.code}</span>
          <span class="rt-card-h"><b>${esc(M.name)}</b><small>${esc(M.sub)}</small></span>
          <dl class="rt-card-stats">
            <div><dt>Seekers</dt><dd>${M.fail ? '4 → 3' : '4'}</dd></div>
            <div><dt>Phones</dt><dd>${phones}${M.devices.some((d) => d.state === 'flight') ? ' (1 off)' : ''}</dd></div>
            <div><dt>Alert</dt><dd>${alert}</dd></div>
            <div><dt>Decoys</dt><dd>${M.devices.filter((d) => d.corridor || d.kind === 'watch').length || '—'}</dd></div>
          </dl>
          <span class="rt-card-f">${ok ? `<span class="rt-stars">${stars(best?.stars || 0)}</span><span class="rt-card-range">par ${fmtTime(M.par)}</span>` : `<span class="rt-lock">${ICON.lock} Finish E${M.n - 1}</span>`}</span>
        </button>`;
      }).join('');
    }
    scr.levels.innerHTML = `<div class="rt-menu">
      <header class="rt-menu-top"><button class="rt-ibtn rt-back" type="button" aria-label="Back">${ICON.back}</button><span class="rt-kicker">${scenario === 'exam' ? 'Phone check · missions' : 'Collapse site · missions'}</span><button class="rt-avchip" type="button"><i>${esc(a.name[0])}</i>${esc(a.name)} · change</button></header>
      <div class="rt-menu-head"><h1>${scenario === 'exam' ? 'Phone check' : 'Collapse site'}</h1><p>${scenario === 'exam' ? 'Learn the room, wait for an alert, walk calmly, decide at one desk. A wrong accusation costs the most.' : 'Find buried phones with the seeker: rubble loss, filtering, HOTTER / COLDER and the buzzer, exactly as on the device.'}</p></div>
      <div class="rt-cards ${scenario === 'exam' ? 'four' : ''}">${cards}</div>
      <footer class="rt-menu-foot"><button class="rt-chip rt-snd" type="button" aria-pressed="${audio.sound}">Sound ${audio.sound ? 'on' : 'off'}</button><button class="rt-chip rt-hap" type="button" aria-pressed="${audio.haptics}">Haptics ${audio.haptics ? 'on' : 'off'}</button><span class="rt-note">${scenario === 'exam' ? 'An alert is a cue to look, never proof. Phones off or in flight mode cannot be detected.' : 'Phones that are off, flat or in flight mode cannot be detected.'}</span></footer>
    </div>`;
    show('levels');
    bind(scr.levels, '.rt-back', showScenario);
    bind(scr.levels, '.rt-avchip', () => showAvatar(scenario));
    scr.levels.querySelectorAll('.rt-card').forEach((c) => c.addEventListener('click', () => {
      audio.unlock();
      const n = +c.dataset.n;
      const ok = scenario === 'exam' ? unlockedExam(prog, n) : unlocked(prog, n);
      if (!ok) {
        audio.wrong();
        c.classList.remove('shake');
        void c.offsetWidth;
        c.classList.add('shake');
        return;
      }
      audio.click();
      showBrief(n);
    }, {signal: ac.signal}));
    bindSettings(scr.levels);
  }
  function bindSettings(el) {
    const snd = el.querySelector('.rt-snd');
    const hap = el.querySelector('.rt-hap');
    const ql = el.querySelector('.rt-qual');
    snd && snd.addEventListener('click', () => {
      audio.sound = !audio.sound;
      prog.sound = audio.sound;
      saveProgress(prog);
      snd.textContent = `Sound ${audio.sound ? 'on' : 'off'}`;
      snd.setAttribute('aria-pressed', audio.sound);
      audio.unlock();
      audio.click();
      if (!audio.sound) audio.ambient(null);
    }, {signal: ac.signal});
    hap && hap.addEventListener('click', () => {
      audio.haptics = !audio.haptics;
      prog.haptics = audio.haptics;
      saveProgress(prog);
      hap.textContent = `Haptics ${audio.haptics ? 'on' : 'off'}`;
      hap.setAttribute('aria-pressed', audio.haptics);
    }, {signal: ac.signal});
    ql && ql.addEventListener('click', () => {
      qMode = {auto: 'high', high: 'low', low: 'auto'}[qMode];
      applyQuality();
      ql.textContent = `Quality ${qMode}`;
    }, {signal: ac.signal});
  }
  function applyQuality() {
    if (qMode === 'low') {
      world.setBloom(false);
      view.pr = 1;
      if (world.renderer.shadowMap.enabled) world.setShadows(false);
    } else {
      world.setBloom(true);
      view.pr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2);
      if (!world.renderer.shadowMap.enabled) world.setShadows(true);
    }
    resize();
  }

  function showBrief(n) {
    const exam = scenario === 'exam';
    let body;
    if (!exam) {
      const L = rescueLevel(n);
      world.loadLevel(L, []);
      const s = levelStats(L);
      const vis = L.victims.length;
      body = `<span class="rt-kicker">Mission R${n} of ${LEVELS.length} · ${esc(L.sub)}</span>
      <h2>${esc(L.name)}</h2>
      <p class="rt-lead">${esc(L.brief)}</p>
      <dl class="rt-facts">
        <div><dt>Material</dt><dd>${esc(s.material)}</dd></div>
        <div><dt>Per 10 cm</dt><dd>${s.db10 ? s.db10.toFixed(1) + ' dB' : '0 dB'}</dd></div>
        <div><dt>Depth</dt><dd>${s.depthCm ? s.depthCm + ' cm' : 'surface'}</dd></div>
        <div><dt>Expected loss</dt><dd>${s.loss ? '≈ ' + Math.round(s.loss) + ' dB' : '0 dB'}</dd></div>
        <div><dt>Heard from</dt><dd>${s.rangeBle > 60 ? 'whole site' : '≤ ' + fmtM(s.rangeBle) + ' m BLE · ' + fmtM(s.rangeWifi) + ' m Wi-Fi'}</dd></div>
        <div><dt>Missing</dt><dd>${vis} ${vis > 1 ? 'people' : 'person'}</dd></div>
      </dl>
      <p class="rt-tip"><b>The rule</b> ${esc(L.tip)}</p>
      <p class="rt-fine">Loss = ${s.db10 || 0} dB per 10 cm × ${s.depthCm} cm × 0.6 (rubble is about 40 % voids) — from the project's physics model. Par time ${fmtTime(L.par)}.</p>`;
    } else {
      const M = EXAM_MISSIONS[n - 1];
      const ph = M.devices.filter((d) => d.kind === 'phone' && !d.corridor).length;
      body = `<span class="rt-kicker">Mission ${M.code} of ${EXAM_MISSIONS.length} · ${esc(M.sub)}</span>
      <h2>${esc(M.name)}</h2>
      <p class="rt-lead">${esc(M.brief)}</p>
      <dl class="rt-facts">
        <div><dt>Room</dt><dd>B12 · 10 × 8 m · 20 desks</dd></div>
        <div><dt>Seekers</dt><dd>S1–S4 in the corners${M.fail ? ', S' + M.fail.seeker + ' fails' : ''}</dd></div>
        <div><dt>Phones in the room</dt><dd>${ph}</dd></div>
        <div><dt>Presence alert</dt><dd>≥ ${EXAM.ALERT_MIN_HITS} hits / 2 min above ${EXAM.ALERT_MIN_RSSI} dBm</dd></div>
        <div><dt>In-use alert</dt><dd>≥ ${EXAM.BURST_FRAMES} frames / ${EXAM.BURST_WINDOW_S} s</dd></div>
        <div><dt>Handheld verify</dt><dd>from ${EXAM.VERIFY_AREA_RSSI} dBm</dd></div>
      </dl>
      <p class="rt-tip"><b>The rule</b> ${esc(M.rule)}</p>
      <p class="rt-fine">Thresholds from include/config.h, locating from app/room.js. Exam rules: written authorisation, students informed, no identities. Par time ${fmtTime(M.par)}.</p>`;
    }
    scr.brief.innerHTML = `<div class="rt-panel rt-brief-panel">${body}<div class="rt-actions"><button class="rt-btn ghost rt-back" type="button">Missions</button><button class="rt-btn primary rt-go" type="button">${exam ? 'Start the exam' : 'Start search'}</button></div></div>`;
    show('brief');
    bind(scr.brief, '.rt-back', () => showMissions(scenario));
    bind(scr.brief, '.rt-go', () => startMission(n));
    if (!coarse) scr.brief.querySelector('.rt-go').focus({preventScroll: true});
  }

  async function startMission(n) {
    if (busyLoading) return;
    busyLoading = true;
    try {
      if (scenario === 'exam') await startExam(n);
      else await startLevel(n);
    } finally {
      busyLoading = false;
    }
  }
  function resetHud() {
    rows.clear();
    listEl.innerHTML = '<p class="rt-empty">Listening…</p>';
    $('.rt-findlabel').hidden = true;
    $('.rt-low').setAttribute('aria-pressed', 'false');
    $('.rt-decide').hidden = true;
    banner.className = 'rt-banner';
    moved0 = 0;
    hideCoach();
    lastBearing = -999;
    $('.rt-keys').textContent = scenario === 'exam' ? 'WASD walk · Shift hurry · Q/E turn · Esc pause · decide with the buttons at a desk' : 'WASD move · Shift slow · C low · Q/E turn · T track · Space mark · Esc pause';
    $('.rt-timek').textContent = scenario === 'exam' ? 'Exam' : 'Time';
  }
  function flyIn() {
    const c = world.camera;
    const f = {t: 0, dur: reducedMotion ? 0 : 2.6};
    if (G.scenario === 'exam') {
      f.from = [-3.8, 2.6, -3.2];
      f.look = [0.5, 0.6, 0.5];
    } else {
      f.from = [c.position.x || 18, Math.max(12, c.position.y || 14), c.position.z || 18];
      f.look = [0, 0.5, -3];
    }
    G.feel.fly = f;
  }
  async function startLevel(n) {
    scenario = 'rescue';
    setTheme('rescue');
    G = await newGame(n);
    resetHud();
    $('.rt-lvl').textContent = `Mission R${n}`;
    $('.rt-lvlname').textContent = G.L.name;
    show('play');
    flyIn();
    updateTop();
    updateOled();
    renderList();
    audio.ambient('rescue');
    if (n === 1) later(() => G && G.n === 1 && G.scenario === 'rescue' && showCoach(COACH[0].text(), COACH[0].sel, 'move'), 2700);
    else later(() => G && G.n === n && !G.coach && showCoach(`<b>Tip</b> ${esc(G.L.tip)}`, n >= 3 ? '.rt-ignore' : null, 'hint:start'), 2700);
  }
  async function startExam(n) {
    scenario = 'exam';
    setTheme('exam');
    G = await newExam(n);
    resetHud();
    $('.rt-lvl').textContent = `Mission ${G.M.code}`;
    $('.rt-lvlname').textContent = G.M.name;
    show('play');
    flyIn();
    updateTop();
    updateOled();
    audio.ambient('exam');
    if (n > 1) later(() => G && G.n === n && G.scenario === 'exam' && !G.coach && showCoach(`<b>The rule</b> ${esc(G.M.rule)}`, null, 'hint:start'), 2800);
  }

  function pause(onoff) {
    if (!G || G.over) return;
    if (onoff === undefined) onoff = !G.paused;
    if (onoff && demoOn()) return demo.stop(true);           // Esc / hidden tab during the demo: back to the title
    G.paused = onoff;
    if (onoff) {
      const name = G.scenario === 'exam' ? G.M.name : G.L.name;
      scr.pausem.innerHTML = `<div class="rt-panel rt-pause-panel">
        <span class="rt-kicker">${G.code} · ${esc(name)} · ${fmtTime(G.scenario === 'exam' ? G.X.S.examT : G.t)}</span>
        <h2>Paused</h2>
        <div class="rt-pause-grid">
          <button class="rt-btn primary rt-resume" type="button">Resume</button>
          <button class="rt-btn rt-restart" type="button">Restart mission</button>
          <button class="rt-btn rt-end" type="button">${G.scenario === 'exam' ? 'End the exam &amp; debrief' : 'End search &amp; debrief'}</button>
          <button class="rt-btn rt-lvls" type="button">Missions</button>
          <div class="rt-toggles"><button class="rt-chip rt-snd" type="button" aria-pressed="${audio.sound}">Sound ${audio.sound ? 'on' : 'off'}</button><button class="rt-chip rt-hap" type="button" aria-pressed="${audio.haptics}">Haptics ${audio.haptics ? 'on' : 'off'}</button><button class="rt-chip rt-qual" type="button">Quality ${qMode}</button></div>
          <p class="rt-padline">Controller: <b>${esc(pad.name || 'none connected')}</b></p>
          <button class="rt-btn ghost rt-quit" type="button">Exit trainer</button>
        </div>
      </div>`;
      const p = scr.pausem;
      bind(p, '.rt-resume', () => pause(false));
      bind(p, '.rt-restart', () => startMission(G.n));
      bind(p, '.rt-end', () => (G.scenario === 'exam' ? finishExam(true) : finish(true)));
      bind(p, '.rt-lvls', () => showMissions(G.scenario));
      bind(p, '.rt-quit', exit);
      bindSettings(p);
      show('pause');
      audio.ambient(null);
      if (!coarse) p.querySelector('.rt-resume').focus({preventScroll: true});
      keys.clear();
      joyEnd();
    } else {
      show('play');
      audio.ambient(G.scenario);
    }
  }

  // ------------------------------------------------------------ debriefs
  function saveBest(table, n, st, score, timeS) {
    const prev = table[n];
    if (!prev || st > prev.stars || (st === prev.stars && score > prev.score)) table[n] = {stars: st, score, timeS};
    saveProgress(prog);
  }
  function finish(early = false) {
    if (!G || G.over || G.scenario !== 'rescue') return;
    G.over = true;
    hideCoach();
    const g = G;
    const det = g.victims.filter((v) => v.on);
    const found = g.victims.filter((v) => v.found);
    const errs = found.map((v) => +v.err.toFixed(2));
    const meanErr = errs.length ? errs.reduce((a, b) => a + b, 0) / errs.length : 0;
    const allFound = det.every((v) => v.found);
    let score = found.reduce((s, v) => s + Math.round(1000 - 400 * Math.min(1, v.err)), 0) - 150 * g.wrong;
    if (allFound) score += Math.max(0, Math.round((g.L.par - g.t) * 4));
    score = Math.max(0, score);
    let st = 0;
    if (allFound) st = 1 + (g.wrong <= 2 && g.t <= g.L.par * 1.5 ? 1 : 0) + (g.wrong === 0 && g.t <= g.L.par && meanErr <= 0.7 ? 1 : 0);
    else if (found.length) st = 1;
    lastResult = {level: g.n, found: found.length, total: g.victims.length, score, timeS: Math.round(g.t), errorsM: errs, stars: st, wrongMarks: g.wrong, scenario: 'rescue', mission: g.code, avatar: prog.avatar};
    saveBest(prog.best, g.n, st, score, lastResult.timeS);
    for (const v of g.victims) if (!v.found) world.revealPhone(v.pos, v.on ? '#ff6a3d' : '#9fabb1', !v.on);
    for (const v of g.victims) v.id = v.id || g.eng.idOf(v.key) || null;
    const lessons = buildLessons(g, early);
    const next = g.n < LEVELS.length && unlocked(prog, g.n + 1);
    debriefPanel(g, {
      title: allFound ? (det.length < g.victims.length ? 'Search complete' : 'All victims located') : found.length ? 'Search ended' : 'No find',
      stars: st,
      kpis: [['Score', score], ['Time', fmtTime(g.t), `par ${fmtTime(g.L.par)}`], ['Found', `${found.length}/${g.victims.length}`], ['Mark error', errs.length ? errs.map((e) => e.toFixed(1)).join(' · ') + ' m' : '—'], ['Wrong marks', g.wrong]],
      legend: `<i class="hot"></i>hotter <i class="cold"></i>colder <i class="al"></i>alert ${ALERT_LEVEL} dBm`,
      mapTitle: 'Your path and the real phone positions',
      lessons, next, early,
      draw: () => {
        drawChart(scr.debrief.querySelector('.rt-chart'), {hist: g.hist, raws: g.raws, marks: g.marks, duration: Math.max(10, g.t)});
        drawMap(scr.debrief.querySelector('.rt-map'), {L: g.L, built: g.built, path: g.path, marks: g.marks, victims: g.victims, team: g.L.team});
      },
    });
  }
  function finishExam(early = false) {
    if (!G || G.over || G.scenario !== 'exam') return;
    G.over = true;
    hideCoach();
    const g = G;
    const R = g.X.result();
    const meanDec = R.decT.length ? R.decT.reduce((a, b) => a + b, 0) / R.decT.length : null;
    lastResult = {level: g.n, found: R.found.length, total: R.phones.length, score: R.score, timeS: Math.round(g.X.S.examT), errorsM: [], stars: R.stars,
      wrongMarks: R.falseAcc, falseAccusations: R.falseAcc, calm: R.calm, scenario: 'exam', mission: g.code, avatar: prog.avatar};
    saveBest(prog.exam, g.n, R.stars, R.score, lastResult.timeS);
    for (const d of R.devs) if (d.desk && !d.resolved) room.reveal(d.desk, d.kind === 'watch' ? 'watch' : 'phone');
    const L = [];
    const flight = R.devs.find((d) => d.state === 'flight');
    const corr = R.devs.find((d) => d.corridor);
    const watch = R.devs.find((d) => d.kind === 'watch');
    if (R.alerts.length) {
      const a = R.alerts[R.alerts.length - 1];
      L.push({html: `The first alert came ${Math.round(a.t)} s into the exam (${a.kind === 'active' ? `${a.frames} data frames in 20 s: <b>in use</b>` : `${a.hits} hits above ${EXAM.ALERT_MIN_RSSI} dBm: <b>presence</b>`}) and was placed with ${a.k} seekers: <b>${esc(a.zone)}</b>.`});
    }
    const off = R.alerts.filter((a) => a.missed);
    if (off.length) L.push({kind: 'warn', html: `The circle of alert #${off[0].id} (${esc(off[0].zone)}, ${off[0].k} seekers) did not contain the phone: an estimate from a few signals is a cue, the handheld at the desks decides.`});
    if (g.M.fail) L.push({html: `When S${g.M.fail.seeker} failed, three seekers could only name <b>six zones</b>, not a table: the circle grew and the handheld had to do more of the work.`});
    if (R.falseAcc) L.push({kind: 'warn', html: `${R.falseAcc} wrong accusation${R.falseAcc > 1 ? 's' : ''}. An alert is a cue to look, never proof: check calmly, and say “phone found” only when you see it.`});
    else if (R.found.length) L.push({kind: 'good', html: 'No wrong accusation. That matters more than speed.'});
    if (R.missed.length) L.push({kind: 'warn', html: `Closed as “checked, nothing” while a phone was there (${R.missed.map((d) => 'desk ' + esc(d.desk)).join(', ')}).`});
    if (watch) L.push({html: `A <b>smartwatch</b> advertises over Bluetooth like a phone: the alert was right to point at desk ${esc(watch.desk)}, and “checked, nothing” was the right call.`});
    if (corr) L.push({html: `A phone in the <b>corridor</b> stayed below the room threshold (${EXAM.ALERT_MIN_RSSI} dBm) at every seeker: no alert, as designed.`});
    if (flight) L.push({kind: 'warn', html: `<b>Desk ${esc(flight.desk)}: a phone in flight mode.</b> ${flight.resolved === 'found' ? 'You found it by looking, ' : 'It was never heard: '}radios off means nothing to detect. No seeker can find a phone that is off or in flight mode.`});
    L.push({html: `Calm kept at <b>${R.calm}%</b>. Hurrying or standing over students lowers it.`});
    const next = g.n < EXAM_MISSIONS.length && unlockedExam(prog, g.n + 1);
    debriefPanel(g, {
      title: R.allFound && !R.falseAcc ? 'Room checked' : R.found.length ? 'Exam closed' : 'No phone found',
      stars: R.stars,
      kpis: [['Score', R.score], ['Exam time', fmtTime(g.X.S.examT), `par ${fmtTime(g.M.par)}`], ['Phones found', `${R.found.length}/${R.phones.length}`], ['Wrong accusations', R.falseAcc], ['Calm', `${R.calm}%`, meanDec != null ? `decision ${Math.round(meanDec)} s after alert` : '']],
      legend: `<i class="hot"></i>hotter <i class="cold"></i>colder <i class="al"></i>verify area ${EXAM.VERIFY_AREA_RSSI} dBm`,
      mapTitle: 'Room plan: alerts, your path, the truth',
      lessons: L, next, early,
      draw: () => {
        drawChart(scr.debrief.querySelector('.rt-chart'), {hist: g.hist, raws: g.raws, marks: [], duration: Math.max(10, g.t), ref: {level: EXAM.VERIFY_AREA_RSSI, label: `VERIFY AREA ${EXAM.VERIFY_AREA_RSSI} dBm (config.h)`}, light: true});
        drawRoomMap(scr.debrief.querySelector('.rt-map'), {res: R, path: g.path});
      },
    });
  }
  function debriefPanel(g, o) {
    scr.debrief.innerHTML = `<div class="rt-panel rt-deb">
      <header class="rt-deb-head">
        <div><span class="rt-kicker">Debrief · ${g.code} · ${esc(g.scenario === 'exam' ? g.M.name : g.L.name)}</span><h2>${o.title}</h2></div>
        <div class="rt-bigstars" aria-label="${o.stars} of 3 stars">${stars(o.stars)}</div>
      </header>
      <div class="rt-kpis">${o.kpis.map(([k, v, s]) => `<div><span>${k}</span><b>${v}</b>${s ? `<small>${s}</small>` : ''}</div>`).join('')}</div>
      <div class="rt-deb-grid">
        <figure class="rt-fig"><figcaption>Signal on the handheld <span class="rt-legend">${o.legend}</span></figcaption><canvas class="rt-chart"></canvas></figure>
        <figure class="rt-fig"><figcaption>${o.mapTitle}</figcaption><canvas class="rt-map ${g.scenario === 'exam' ? 'room' : ''}"></canvas></figure>
      </div>
      <ul class="rt-lessons">${o.lessons.map((l) => `<li class="${l.kind || ''}">${l.html}</li>`).join('')}</ul>
      <div class="rt-actions"><button class="rt-btn ghost rt-dl" type="button">Missions</button><button class="rt-btn rt-retry" type="button">Retry</button>${o.next ? '<button class="rt-btn primary rt-next" type="button">Next mission</button>' : '<button class="rt-btn primary rt-done" type="button">Done</button>'}</div>
    </div>`;
    redrawDebrief = o.draw;
    audio.ambient(null);
    later(() => {
      if (G !== g) return;
      show('debrief');
      redrawDebrief();
      scr.debrief.scrollTop = 0;
    }, o.early ? 50 : 500);
    const d = scr.debrief;
    bind(d, '.rt-dl', () => showMissions(g.scenario));
    bind(d, '.rt-retry', () => startMission(g.n));
    bind(d, '.rt-next', () => showBrief(g.n + 1));
    bind(d, '.rt-done', () => showMissions(g.scenario));
  }

  function buildLessons(g, early) {
    const out = [];
    const s = levelStats(g.L);
    const eng = g.eng;
    const heard = [];
    let rangeShown = false;
    for (const v of g.victims) {
      const fh = eng.st.firstHeard[v.key];
      const name = v.id ? `Phone ${v.id}` : v.label;
      if (!v.on) {
        out.push({kind: 'warn', html: `<b>${esc(v.label)}: ${esc(v.model)}.</b> It was never heard. A phone that is <b>off, flat or in flight mode</b> sends nothing, so no seeker can detect it. Keep searching with voice contact, dogs, cameras and the family's information.`});
        continue;
      }
      if (!fh) {
        out.push({kind: 'warn', html: `<b>${esc(name)}</b> was never heard: you did not get within range (about ${fmtM(s.rangeBle)} m for BLE through this cover).`});
        continue;
      }
      const d = Math.hypot(fh.S[0] - v.pos[0], fh.S[2] - v.pos[2]);
      heard.push(`${esc(name)} <b>${fmtM(d)} m</b> away${fh.t < 2.5 ? ' (from the start line)' : ''}`);
      const fr = g.foundRange[v.key];
      if (!rangeShown && fr && s.loss > 4 && fr.dmin > fr.d + 0.3) {
        rangeShown = true;
        out.push({html: `At the find the seeker showed <b>${fmtRange(fr.dmin, fr.dmax)}</b> while ${esc(name)} was ${fmtM(fr.d)} m away. The range assumes open air: <b>rubble makes a phone sound farther than it is</b>, so trust the trend, not the number.`});
      }
    }
    if (heard.length) {
      const list = heard.length > 1 ? heard.slice(0, -1).join(', ') + ' and ' + heard[heard.length - 1] : heard[0];
      if (!s.loss) out.unshift({html: `In open air the seeker heard ${list}: with no rubble a phone carries across the whole site.`});
      else out.unshift({html: `<b>${esc(s.material)}</b>, ${s.depthCm} cm, cost about <b>${Math.round(s.loss)} dB</b>${s.loss > 12 ? ' (in open air a phone carries over 100 m)' : ''}: the seeker first heard ${list}.`});
    }
    const teamTracked = [...g.trackedKeys].filter((k) => k === 'OWN' || k[0] === 'T');
    if (g.L.team.length) {
      if (teamTracked.length) out.push({kind: 'warn', html: `You tracked ${teamTracked.map((k) => esc(phoneLabel(k))).join(' and ')}. Team phones are strong only next to you: <b>Ignore team phones</b> catches the ones within reach (≥ ${TEAM_RSSI} dBm), and a teammate across the site still looks like a victim.`});
      else if (g.ignoredN) out.push({kind: 'good', html: `You ignored ${g.ignoredN} team phone${g.ignoredN > 1 ? 's' : ''} before searching. Good habit.`});
      else out.push({html: `Your team carried ${g.L.team.length + 1} phones. Press <b>Ignore team phones</b> while you stand with them so the list only shows strangers.`});
    }
    if (g.wrong) out.push({kind: 'warn', html: `${g.wrong} wrong mark${g.wrong > 1 ? 's' : ''}: every wrong mark sends a dig team to the wrong place. Mark only when every direction is colder.`});
    if (early && g.victims.some((v) => v.on && !v.found)) out.push({kind: 'warn', html: 'Search ended early: phones that are on were still under the rubble (shown in red on the map).'});
    return out;
  }

  function exit() {
    const r = lastResult;
    handle.close();
    opts.onExit && opts.onExit(r);
  }

  // ------------------------------------------------------------ input
  const KEYMAP = {KeyW: 'f', ArrowUp: 'f', KeyS: 'b', ArrowDown: 'b', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r', KeyQ: 'tl', KeyE: 'tr', ShiftLeft: 'slow', ShiftRight: 'slow'};
  on(window, 'keydown', (e) => {
    if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
    setInput('keys');
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (screen === 'play' || screen === 'pause') {
        e.preventDefault();
        pause();
      }
      return;
    }
    if (screen === 'avsel') {
      if (e.code === 'ArrowLeft') cycleAvatar(-1);
      if (e.code === 'ArrowRight') cycleAvatar(1);
      return;
    }
    if (screen !== 'play') return;
    audio.unlock();
    const k = KEYMAP[e.code];
    if (k) {
      keys.add(k);
      e.preventDefault();
    }
    if (e.code === 'Space' && !e.repeat) {
      e.preventDefault();
      if (G && G.scenario === 'rescue') mark();
    }
    if (e.code === 'KeyF' && !e.repeat) decideExam('found');
    if (e.code === 'KeyN' && !e.repeat) decideExam('nothing');
    if (e.code === 'KeyC' && !e.repeat) toggleLow();
    if (e.code === 'KeyM' && !e.repeat) {
      audio.sound = !audio.sound;
      prog.sound = audio.sound;
      saveProgress(prog);
      toast(`Sound ${audio.sound ? 'on' : 'off'}`);
    }
    if (e.code === 'KeyI' && !e.repeat) $('.rt-ignore').click();
    if (e.code === 'KeyT' && !e.repeat && G && G.scenario === 'rescue') {
      const devs = G.eng.devices().filter((d) => !G.victims.some((v) => v.key === d.key && v.found));
      const cur = devs.findIndex((d) => d.id === G.eng.st.target);
      const nx = devs[(cur + 1) % Math.max(1, devs.length)];
      if (nx && G.eng.track(nx.id)) {
        G.trackedKeys.add(G.eng.st.keyOf[nx.id]);
        G.ui.trendShown = null;
        toast(`Tracking phone <b>${nx.id}</b>`);
        renderList();
      }
    }
  });
  on(window, 'keyup', (e) => {
    const k = KEYMAP[e.code];
    if (k) keys.delete(k);
  });
  on(window, 'blur', () => keys.clear());
  on(document, 'visibilitychange', () => {
    if (document.hidden && screen === 'play') pause(true);
  });
  function toggleLow() {
    if (!G || G.scenario !== 'rescue') return;
    G.player.crouchOn = !G.player.crouchOn;
    $('.rt-low').setAttribute('aria-pressed', String(G.player.crouchOn));
    toast(G.player.crouchOn ? 'Seeker held <b>low</b>, against the rubble · moving slowly' : 'Seeker back at chest height');
  }
  on($('.rt-low'), 'click', () => (audio.unlock(), toggleLow()));
  on($('.rt-mark'), 'pointerdown', (e) => {
    e.preventDefault();
    $('.rt-mark').classList.add('down');
  });
  on($('.rt-mark'), 'pointerup', () => $('.rt-mark').classList.remove('down'));
  on($('.rt-mark'), 'pointerleave', () => $('.rt-mark').classList.remove('down'));
  on($('.rt-mark'), 'click', () => mark());
  on($('.rt-pausebtn'), 'click', () => (audio.unlock(), pause(true)));
  const joyEl = $('.rt-joy');
  const knob = $('.rt-joy-knob');
  const zone = $('.rt-joyzone');
  const JR = 48;
  function joyEnd() {
    joy.active = false;
    joy.id = -1;
    joy.x = joy.y = 0;
    joyEl.hidden = true;
    root.classList.remove('rt-joying');
  }
  const surf = [zone, canvas, scr.avsel];
  on(root, 'pointerdown', (e) => setInput(e.pointerType === 'mouse' ? 'keys' : 'touch'), {capture: true});
  for (const el of surf)
    on(el, 'pointerdown', (e) => {
      if (screen === 'avsel') {
        if (e.target.closest('button')) return;
        look.id = e.pointerId;
        look.x = e.clientX;
        look.swipe = 0;
        return;
      }
      if (screen !== 'play') return;
      audio.unlock();
      const r = root.getBoundingClientRect();
      const x = e.clientX - r.left;
      const y = e.clientY - r.top;
      const left = x < view.w * 0.5 && y > view.h * 0.3;
      if ((e.pointerType === 'touch' || e.pointerType === 'pen' || coarse) && left && !joy.active) {
        joy.active = true;
        joy.id = e.pointerId;
        joy.ox = x;
        joy.oy = y;
        joyEl.hidden = false;
        joyEl.style.transform = `translate(${x - 60}px, ${y - 60}px)`;
        knob.style.transform = 'translate(0px, 0px)';
        root.classList.add('rt-joying');
      } else if (look.id < 0) {
        look.id = e.pointerId;
        look.x = e.clientX;
        look.y = e.clientY;
      }
      try {
        el.setPointerCapture(e.pointerId);
      } catch (er) { /* */ }
      e.preventDefault();
    });
  for (const el of surf) {
    on(el, 'pointermove', (e) => {
      if (screen === 'avsel' && e.pointerId === look.id) {
        const dx = e.clientX - look.x;
        look.x = e.clientX;
        look.swipe += dx;
        menuCam.turn += dx * 0.01;
        return;
      }
      if (e.pointerId === joy.id) {
        const r = root.getBoundingClientRect();
        let dx = e.clientX - r.left - joy.ox;
        let dy = e.clientY - r.top - joy.oy;
        const l = Math.hypot(dx, dy);
        if (l > JR) {
          dx *= JR / l;
          dy *= JR / l;
        }
        knob.style.transform = `translate(${dx}px, ${dy}px)`;
        const k = Math.min(1, l / JR);
        const dead = 0.12;
        const m = k < dead ? 0 : (k - dead) / (1 - dead);
        joy.x = l ? (dx / Math.max(l, 1e-6)) * m : 0;
        joy.y = l ? (-dy / Math.max(l, 1e-6)) * m : 0;
      } else if (e.pointerId === look.id) {
        const dx = e.clientX - look.x;
        const dy = e.clientY - look.y;
        look.x = e.clientX;
        look.y = e.clientY;
        cam.yaw -= dx * 0.0062;
        cam.pitch = Math.min(1.05, Math.max(0.12, cam.pitch + dy * 0.004));
      }
    });
    const up = (e) => {
      if (screen === 'avsel' && e.pointerId === look.id) {
        // a quick horizontal swipe changes the avatar
        if (Math.abs(look.swipe) > 60 && e.pointerType !== 'mouse') cycleAvatar(look.swipe < 0 ? 1 : -1);
        look.id = -1;
        return;
      }
      if (e.pointerId === joy.id) joyEnd();
      if (e.pointerId === look.id) look.id = -1;
    };
    on(el, 'pointerup', up);
    on(el, 'pointercancel', up);
  }
  on(canvas, 'wheel', (e) => {
    if (screen !== 'play') return;
    e.preventDefault();
    cam.dist = Math.min(10, Math.max(3.0, cam.dist + e.deltaY * 0.004));
  }, {passive: false});
  on(canvas, 'contextmenu', (e) => e.preventDefault());

  // ------------------------------------------------------------ game tick
  const tmpProj = {x: 0, y: 0, vis: false};
  const findLabelEl = $('.rt-findlabel');
  const want = [0, 0, 0];
  let ambAcc = 0;
  function tick(dtReal) {
    const g = G;
    const P = g.player;
    const exam = g.scenario === 'exam';
    const slow = performance.now() < g.feel.slowUntil ? 0.3 : 1;
    const dt = dtReal * slow;
    // --- movement input (camera-relative)
    let ix = 0;
    let iy = 0;
    if (keys.has('f')) iy += 1;
    if (keys.has('b')) iy -= 1;
    if (keys.has('l')) ix -= 1;
    if (keys.has('r')) ix += 1;
    ix += joy.x + pad.lx;
    iy += joy.y - pad.ly;
    if (pad.rx || pad.ry) {
      cam.yaw -= pad.rx * dtReal * 2.6;
      cam.pitch = Math.min(1.05, Math.max(0.12, cam.pitch + pad.ry * dtReal * 1.4));
    }
    if (keys.has('tl')) cam.yaw += dt * 1.6;
    if (keys.has('tr')) cam.yaw -= dt * 1.6;
    let mag = Math.min(1, Math.hypot(ix, iy));
    const fx = -Math.sin(cam.yaw);
    const fz = -Math.cos(cam.yaw);
    let mx = fx * iy + -fz * ix;
    let mz = fz * iy + fx * ix;
    let botSpeed = 1;
    if (dbgTarget) {
      const dx = dbgTarget.x - P.x;
      const dz = dbgTarget.z - P.z;
      const l = Math.hypot(dx, dz);
      if (l < 0.08) {
        const r = dbgTarget.resolve;
        dbgTarget = null;
        r && r();
        mag = 0;
      } else {
        mx = dx;
        mz = dz;
        mag = Math.min(1, l / 0.3);
        botSpeed = dbgTarget.speed;
      }
    }
    if (g.feel.lock > 0 || g.feel.cine) {
      g.feel.lock -= dtReal;
      mag = 0;
    }
    const ml = Math.hypot(mx, mz);
    const onRubble = !exam && world.groundAt(P.x, P.z) > 0.12;
    P.crouch += ((P.crouchOn ? 1 : 0) - P.crouch) * (1 - Math.exp(-dt * 7));
    let speed;
    if (exam) {
      // calm walk up to 1.1 m/s; pushing the stick to the rim or holding Shift = hurrying (the room notices)
      const hurry = keys.has('slow') || ((joy.active || pad.active) && mag > 0.92);
      speed = (hurry ? 2.4 : 1.1 * Math.min(1, mag / 0.85)) * (dbgTarget ? botSpeed : 1);
      if (!hurry && mag > 0) speed = Math.max(speed, 0.35);
    } else {
      // a controller's full push jogs (2.6 m/s); a light push is a careful walk
      const base = pad.active && mag > 0.9 && !P.crouchOn ? 1.6 + (mag - 0.9) * 10 : 1.6 * Math.min(1, mag / (pad.active ? 0.9 : 1));
      speed = base * (keys.has('slow') ? 0.45 : 1) * (onRubble ? 0.72 : 1) * (1 - 0.62 * P.crouch) * botSpeed;
    }
    let moved = 0;
    if (ml > 1e-4 && mag > 0) {
      const vx = (mx / ml) * speed;
      const vz = (mz / ml) * speed;
      const c = world.collide(P.x + vx * dt, P.z + vz * dt, 0.3);
      moved = Math.hypot(c[0] - P.x, c[1] - P.z);
      moved0 += moved;
      P.x = c[0];
      P.z = c[1];
      const wantH = Math.atan2(vx, vz);
      let d = wantH - P.head;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      P.head += d * (1 - Math.exp(-dt * 10));
    }
    P.speed += ((dt > 0 ? moved / dt : 0) - P.speed) * (1 - Math.exp(-dt * 10));
    const gy = world.groundAt(P.x, P.z);
    P.y += (gy - P.y) * (1 - Math.exp(-dt * 12));
    // --- seeker antenna position (physics): 0.36 m ahead, chest height, or low against the rubble
    const sx = P.x + 0.36 * Math.sin(P.head);
    const sz = P.z + 0.36 * Math.cos(P.head);
    const hi = P.y + 1.05;
    const lo = world.groundAt(sx, sz) + 0.22;
    g.S[0] = sx;
    g.S[1] = hi + (lo - hi) * P.crouch;
    g.S[2] = sz;
    if (!exam) {
      g.pocket[0] = P.x + 0.12 * Math.cos(P.head);
      g.pocket[1] = P.y + 0.95 - 0.5 * P.crouch;
      g.pocket[2] = P.z - 0.12 * Math.sin(P.head);
    }
    // --- footsteps: sound by surface, footprint coloured by the signal, dust on the site
    const st = g.eng.st;
    g.feel.stepAcc += moved;
    const stride = P.crouch > 0.5 ? 0.42 : P.speed > 1.9 ? 0.95 : 0.68;
    if (g.feel.stepAcc >= stride) {
      g.feel.stepAcc = 0;
      g.feel.side = -g.feel.side;
      const tracking = st.state === 'TRACK' && !st.lost && (!exam || g.X.S.inArea);
      world.step(P.x, P.z, P.head, g.feel.side, tracking ? st.level : null, !exam && !reducedMotion);
      audio.step(exam ? 'floor' : onRubble ? 'rubble' : 'earth');
    }
    // --- the simulation (fixed-step seeker pipeline; the exam room reports at 1 Hz)
    if (!g.over) {
      const simDt = dt * timeScale;
      if (exam && g.X.step(simDt, P) && !demoOn()) finishExam(false);
      if (G !== g) return;
      g.acc += simDt;
      let n = 0;
      while (g.acc >= DT && n < 40) {
        g.acc -= DT;
        g.t += DT;
        g.eng.step(g.S);
        n++;
      }
      const audible = !exam || g.X.S.inArea;
      while (st.beeps.length) {
        const b = st.beeps.shift();
        if (!audible) continue;
        audio.beep(b.hz, b.dur, st.level);
        rumble(0.06 + st.level * 0.0015, 0.05 + st.level * 0.004, 0.0);
        world.flashLed();
        g.ui.beepAge = 0;
        if (!reducedMotion) {
          ringPulse.classList.remove('beat');
          void ringPulse.getBBox?.();
          ringPulse.classList.add('beat');
        }
      }
      while (st.rawQ.length) {
        const r = st.rawQ.shift();
        if (st.state === 'TRACK' && r.id === st.target) g.raws.push({t: g.t, raw: r.raw, id: r.id});
      }
      if (g.t - g.lastSample >= 0.25) {
        g.lastSample = g.t;
        const tracking = st.state === 'TRACK' && !st.lost && (!exam || g.X.S.inArea);
        g.hist.push({t: g.t, r: tracking ? st.gRssi : null, trend: tracking ? st.trend : 0, id: st.target});
        const [px, pz] = exam ? toRoom(P.x, P.z) : [P.x, P.z];
        const lx = g.path[g.path.length - 2];
        const lz = g.path[g.path.length - 1];
        if (Math.hypot(px - lx, pz - lz) > 0.35) g.path.push(px, pz);
      }
      if (g.t - g.ui.oledAt >= 0.25) {
        g.ui.oledAt = g.t;
        updateOled();
        coachTick();
      }
      if (g.t - g.ui.listAt >= 0.5) {
        g.ui.listAt = g.t;
        if (!exam) renderList();
        updateTop();
      }
      if (!exam && g.endAt > 0 && g.t >= g.endAt && !demoOn()) finish(false);
      if (exam) {
        g.X.render(P, g.t);
        if (deskDismissed && g.X.S.nearDesk === deskDismissed) $('.rt-decide').hidden = true;
        else deskDismissed = null;
      }
    }
    if (G !== g) return;
    g.ui.beepAge += dt;
    ambAcc += dtReal;
    if (ambAcc > 0.5) {
      ambAcc = 0;
      audio.ambient(g.scenario);
    }
    audio.ambientTick(dtReal, exam ? {students: g.X.S.phase !== 'baseline'} : {genD: Math.hypot(P.x - 8.5, P.z - 15.2)});
    // --- camera: fly-in, cinematic orbit, follow with lag + boom collision, shake
    if (demoCam && P.speed > 0.15 && !g.feel.cine) {          // auto demo: swing slowly behind the walking avatar
      const d = Math.atan2(Math.sin(P.head + Math.PI - cam.yaw), Math.cos(P.head + Math.PI - cam.yaw));
      cam.yaw += d * (1 - Math.exp(-dtReal * 1.2));
    }
    const k = 1 - Math.exp(-dtReal * 7);
    cam.tx += (P.x - cam.tx) * k;
    cam.ty += (P.y + 1.15 - 0.4 * P.crouch - cam.ty) * k;
    cam.tz += (P.z - cam.tz) * k;
    const dist = cam.dist * (view.portrait ? 1.18 : 1) * (1 + Math.min(0.12, Math.max(0, P.speed - 1.6) * 0.08));
    const cp = Math.cos(cam.pitch);
    const c = world.camera;
    want[0] = cam.tx + Math.sin(cam.yaw) * cp * dist;
    want[1] = cam.ty + Math.sin(cam.pitch) * dist;
    want[2] = cam.tz + Math.cos(cam.yaw) * cp * dist;
    if (exam) {
      want[0] = Math.max(-4.75, Math.min(4.75, want[0]));
      want[2] = Math.max(-3.75, Math.min(3.75, want[2]));
      want[1] = Math.min(2.88, want[1]);
    } else {
      const kb = world.boom(cam.tx, cam.ty, cam.tz, want[0], want[1], want[2]);
      if (kb < 1) for (const [i, tv] of [[0, cam.tx], [1, cam.ty], [2, cam.tz]]) want[i] = tv + (want[i] - tv) * kb;
      want[1] = Math.max(want[1], world.groundAt(want[0], want[2]) + 0.6);
    }
    const lookY = cam.ty + (view.portrait ? 0.25 : 0.1) - (exam ? 0.35 : 0);
    if (exam) {
      // look a little ahead of the proctor so the room in front fills the view
      const ahead = 1.6;
      cam.lx = cam.tx - Math.sin(cam.yaw) * ahead;
      cam.lz = cam.tz - Math.cos(cam.yaw) * ahead;
    } else {
      cam.lx = cam.tx;
      cam.lz = cam.tz;
    }
    const F = g.feel;
    if (F.cine) {
      F.cine.t += dtReal;
      const u = ease3(Math.min(1, F.cine.t / F.cine.dur));
      const yaw = F.cine.yaw0 + (F.cine.yaw1 - F.cine.yaw0) * u;
      c.position.set(F.cine.x + Math.sin(yaw) * Math.cos(F.cine.pitch) * F.cine.dist, F.cine.y + Math.sin(F.cine.pitch) * F.cine.dist, F.cine.z + Math.cos(yaw) * Math.cos(F.cine.pitch) * F.cine.dist);
      c.lookAt(F.cine.x, F.cine.y, F.cine.z);
      if (F.cine.t >= F.cine.dur) {
        cam.yaw = F.cine.yaw1;
        F.cine = null;
      }
    } else if (F.fly && F.fly.t < F.fly.dur) {
      F.fly.t += dtReal;
      const u = ease3(Math.min(1, F.fly.t / F.fly.dur));
      c.position.set(F.fly.from[0] + (want[0] - F.fly.from[0]) * u, F.fly.from[1] + (want[1] - F.fly.from[1]) * u, F.fly.from[2] + (want[2] - F.fly.from[2]) * u);
      c.lookAt(F.fly.look[0] + (cam.tx - F.fly.look[0]) * u, F.fly.look[1] + (lookY - F.fly.look[1]) * u, F.fly.look[2] + (cam.tz - F.fly.look[2]) * u);
    } else {
      // lag: the camera eases towards the boom end (right after the fly-in it snaps in smoothly)
      F.fly = null;
      const kc = 1 - Math.exp(-dtReal * 10);
      c.position.x += (want[0] - c.position.x) * kc;
      c.position.y += (want[1] - c.position.y) * kc;
      c.position.z += (want[2] - c.position.z) * kc;
      if (F.shake > 0) {
        F.shake -= dtReal;
        const a = F.shake * 0.35;
        c.position.x += (Math.random() - 0.5) * a;
        c.position.y += (Math.random() - 0.5) * a;
      }
      c.lookAt(cam.lx, lookY, cam.lz);
    }
    if (!exam) updateCompass();
    world.update(dt, {player: P, level: st.level, tracking: st.state === 'TRACK' && (!exam || g.X.S.inArea), lost: st.lost, beepAge: g.ui.beepAge, examMin: exam ? g.X.S.examT / 60 : 0});
    const fl = g.findLabel;
    if (fl) {
      if (g.t > fl.until) {
        g.findLabel = null;
        findLabelEl.hidden = true;
      } else {
        world.project(fl.x, fl.y, fl.z, tmpProj);
        findLabelEl.style.transform = `translate(${Math.round(tmpProj.x)}px, ${Math.round(tmpProj.y)}px) translate(-50%, -100%)`;
        findLabelEl.style.opacity = tmpProj.vis ? '' : '0';
      }
    }
  }

  // menus: orbit the site, frame the avatar turntable, or show the exam room
  function menuTick(dt) {
    const c = world.camera;
    if (menuCam.mode === 'studio') {
      if (!reducedMotion) menuCam.orbit += dt * 0.03;
      const scen = screen === 'scen';
      const r = view.portrait ? (scen ? 6.5 : 4.4) : scen ? 4.6 : 3.1;
      const ox = view.portrait ? 0 : view.w > 900 && !scen ? -1.05 : 0;
      // scenario select: the cards sit low, so the seeker is framed in the upper part of the screen
      const ly = scen ? (view.portrait ? -2.2 : -0.55) : view.portrait ? 0.05 : 0.7;
      c.position.set(Math.sin(menuCam.orbit * 0.6) * 0.5 + ox, view.portrait ? 2.0 : scen ? 1.9 : 1.35, r);
      c.lookAt(ox, ly, 0);
      // the seeker's screen keeps scanning while it turns (a demo SCAN screen, the firmware layout)
      menuCam.oledT -= dt;
      if (menuCam.oledT <= 0) {
        menuCam.oledT = 0.5;
        const k = Math.floor(performance.now() / 2000);
        renderOled(gfx, {screen: 'scan', gpsQ: 3, lora: true, radio: 'S', devices: 2 + (k % 3), naive: 5 + (k % 4), bestId: 'A', bestRssi: -58 - (k % 5), findMy: 0});
        paintOled(oledCtx, gfx.px, oledOff);
        world.oledUpdated();
      }
      world.update(dt, {player: null, level: 0, tracking: false, lost: true, beepAge: 9, hideRing: true});
      return;
    }
    if (menuCam.mode === 'showcase') {
      // three-quarter front view on a slow swing; the avatar sits left of centre, the card on the right
      menuCam.swing = (menuCam.swing || 0) + (reducedMotion ? 0 : dt);
      const exam = world.scenario === 'exam';
      const P0 = exam ? SHOW_EXAM : showRescue();
      const dir = exam ? [0, -1] : [0, 1];
      const right = exam ? [-1, 0] : [1, 0];
      const d = exam ? 1.8 : view.portrait ? 3.9 : 2.9;
      const side = view.portrait ? 0 : exam ? 0.45 : 0.75;
      c.position.set(P0.x + dir[0] * d + right[0] * side, exam ? 1.35 : view.portrait ? 1.55 : 1.25, P0.z + dir[1] * d + right[1] * side);
      c.lookAt(P0.x + right[0] * side, exam ? (view.portrait ? 0.35 : 0.85) : view.portrait ? 0.45 : 0.9, P0.z + right[1] * side);
      if (c.fov !== (exam ? 68 : view.portrait ? 62 : 52)) {
        c.fov = exam ? 68 : view.portrait ? 62 : 52;
        c.updateProjectionMatrix();
      }
      const turn = 0.45 + Math.sin(menuCam.swing * 0.35) * 0.4 + menuCam.turn;
      world.update(dt, {player: null, turn, level: 0, tracking: false, lost: true, beepAge: 9, hideRing: true});
      return;
    }
    if (menuCam.mode === 'room') {
      if (!reducedMotion) menuCam.orbit += dt * 0.04;
      c.position.set(3.6 + Math.sin(menuCam.orbit) * 0.6, 2.5, 3.4);
      c.lookAt(-0.5, 0.7, -1.2);
      world.update(dt, {player: null, level: 0, tracking: false, lost: true, beepAge: 9, hideRing: true});
      return;
    }
    if (!reducedMotion) menuCam.orbit += dt * 0.05;
    const r = view.portrait ? 30 : 25;
    c.position.set(Math.sin(menuCam.orbit) * r, view.portrait ? 14 : 11, -3 + Math.cos(menuCam.orbit) * r);
    c.lookAt(0, 0.5, -3);
    world.update(dt, {player: null, level: 0, tracking: false, lost: true, beepAge: 9, hideRing: true});
  }

  // ------------------------------------------------------------ game controller (Gamepad API, standard mapping)
  // Polled once per frame; hot-plug via gamepadconnected / gamepaddisconnected. Dead zone 0.15 with a smooth curve.
  const BTN = {A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, VIEW: 8, MENU: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15};
  const pad = {index: -1, name: '', active: false, lx: 0, ly: 0, rx: 0, ry: 0, prev: [], now: [], navT: 0, navDir: ''};
  const curve = (v) => {
    const a = Math.abs(v);
    if (a < 0.15) return 0;
    const k = (a - 0.15) / 0.85;
    return Math.sign(v) * Math.min(1, k * k * (3 - 2 * k) * 0.35 + k * 0.65);       // gentle near the centre
  };
  const padName = (gp) => (gp.id || 'Controller').replace(/\s*\(.*?(Vendor|STANDARD).*?\)\s*/gi, ' ').trim() || 'Controller';
  on(window, 'gamepadconnected', (e) => {
    pad.index = e.gamepad.index;
    pad.name = padName(e.gamepad);
    if (screen === 'play') toast(`<b>${esc(pad.name)}</b> connected`);
  });
  on(window, 'gamepaddisconnected', (e) => {
    if (e.gamepad.index !== pad.index) return;
    pad.index = -1;
    pad.name = '';
    pad.lx = pad.ly = pad.rx = pad.ry = 0;
    setInput('touch');
  });
  let inputMode = '';
  function setInput(m) {
    if (m === inputMode) return;
    inputMode = m;
    pad.active = m === 'pad';
    root.classList.toggle('rt-input-pad', m === 'pad');
    if (m === 'pad') {
      root.classList.remove('rt-touch');
      joyEnd();
    } else root.classList.toggle('rt-touch', m === 'touch' || (m === 'keys' ? false : coarse));
    root.querySelector('.rt-padfocus')?.classList.remove('rt-padfocus');
    updatePadBar();
  }
  function rumble(dur, weak, strong) {
    if (!audio.haptics || pad.index < 0) return;
    const gp = navigator.getGamepads ? navigator.getGamepads()[pad.index] : null;
    const act = gp && gp.vibrationActuator;
    if (act && act.playEffect) {
      try {
        act.playEffect('dual-rumble', {startDelay: 0, duration: Math.round(dur * 1000), weakMagnitude: Math.min(1, weak), strongMagnitude: Math.min(1, strong)}).catch(() => {});
      } catch (e) { /* not supported */ }
    }
  }
  const padBar = $('.rt-padbar');
  function updatePadBar() {
    const m = {title: 'select · <i class="rt-gl b">B</i> exit', scen: 'select · <i class="rt-gl b">B</i> back', avsel: 'choose · <i class="rt-gl b">B</i> back · <i class="rt-gl lb">LB</i><i class="rt-gl rb">RB</i> avatar',
      levels: 'start · <i class="rt-gl b">B</i> back', brief: 'start · <i class="rt-gl b">B</i> back', pause: 'select · <i class="rt-gl b">B</i> resume', debrief: 'select · <i class="rt-gl b">B</i> missions',
      play: G && G.scenario === 'exam' ? 'decide · <i class="rt-gl x">X</i> nothing · <i class="rt-gl y">Y</i> plan · <i class="rt-gl lb">LB</i><i class="rt-gl rb">RB</i> alert · <i class="rt-gl menu">≡</i> pause' : 'mark · <i class="rt-gl b">B</i> low · <i class="rt-gl x">X</i> next phone · <i class="rt-gl y">Y</i> ignore team · <i class="rt-gl view">⧉</i> list · <i class="rt-gl menu">≡</i> pause'}[screen];
    padBar.innerHTML = m ? `<i class="rt-gl a">A</i> ${m}` : '';
  }
  const pressed = (b) => pad.now[b] && !pad.prev[b];
  function focusables() {
    const host = screen === 'pause' ? scr.pausem : scr[screen];
    if (!host) return [];
    return [...host.querySelectorAll('button:not([disabled])')].filter((b) => b.offsetParent && !b.closest('[hidden]'));
  }
  function moveFocus(dir) {
    const list = focusables();
    if (!list.length) return;
    let cur = root.querySelector('.rt-padfocus');
    if (!cur || !list.includes(cur)) {
      return setFocus(defaultFocus(list));
    }
    const r0 = cur.getBoundingClientRect();
    const cx = r0.left + r0.width / 2;
    const cy = r0.top + r0.height / 2;
    const dv = {up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0]}[dir];
    let best = null;
    let bs = 1e9;
    for (const b of list) {
      if (b === cur) continue;
      const r = b.getBoundingClientRect();
      const dx = r.left + r.width / 2 - cx;
      const dy = r.top + r.height / 2 - cy;
      const along = dx * dv[0] + dy * dv[1];
      if (along <= 4) continue;
      const across = Math.abs(dx * dv[1] - dy * dv[0]);
      if (across > along * 1.8 && best) continue;          // stay inside a cone in the pressed direction
      const score = along + across * 2.2;
      if (score < bs) {
        bs = score;
        best = b;
      }
    }
    if (best) setFocus(best);
  }
  const defaultFocus = (list) => list.find((b) => b.classList.contains('primary')) || list.find((b) => b.classList.contains('rt-scard')) || list.find((b) => b.classList.contains('rt-card') && !b.classList.contains('locked')) || list[0];
  function setFocus(b) {
    root.querySelector('.rt-padfocus')?.classList.remove('rt-padfocus');
    b.classList.add('rt-padfocus');
    b.focus({preventScroll: true});
    b.scrollIntoView({block: 'nearest', inline: 'nearest'});
    audio.click();
  }
  function padBack() {
    if (screen === 'pause') return pause(false);
    const host = scr[screen];
    const b = host && (host.querySelector('.rt-back') || host.querySelector('.rt-dl') || host.querySelector('.rt-exit'));
    if (b) b.click();
  }
  function pollPad(dt) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    let gp = pad.index >= 0 ? pads[pad.index] : null;
    if (!gp) for (const g of pads) if (g && g.connected) {
      gp = g;
      pad.index = g.index;
      pad.name = padName(g);
      break;
    }
    if (!gp) return;
    pad.prev = pad.now;
    pad.now = gp.buttons.map((b) => b.pressed || b.value > 0.5);
    const ax = gp.axes;
    const any = pad.now.some(Boolean) || ax.some((v) => Math.abs(v) > 0.3);
    if (any && inputMode !== 'pad') setInput('pad');
    if (!pad.active) return;
    pad.lx = curve(ax[0] || 0);
    pad.ly = curve(ax[1] || 0);
    pad.rx = curve(ax[2] || 0);
    pad.ry = curve(ax[3] || 0);
    if (screen === 'play' && G) {
      if (pressed(BTN.MENU)) return pause(true);
      const exam = G.scenario === 'exam';
      const deciding = exam && !$('.rt-decide').hidden;
      if (exam) {
        if (deciding && pressed(BTN.A)) decideExam('found');
        if (deciding && pressed(BTN.X)) decideExam('nothing');
        if (deciding && pressed(BTN.B)) {
          deskDismissed = G.X.S.nearDesk;
          $('.rt-decide').hidden = true;
        }
        if (pressed(BTN.Y)) $('.rt-alerts').classList.toggle('big');
        if (pressed(BTN.LB) || pressed(BTN.RB)) {
          const open = G.X.S.alerts.filter((a) => a.status === 'open');
          if (open.length) {
            const i = open.indexOf(G.X.S.focus);
            G.X.focusAlert(open[(i + (pressed(BTN.RB) ? 1 : -1) + open.length) % open.length].id);
            G.ui.trendShown = null;
          }
        }
        if (pressed(BTN.VIEW)) $('.rt-alerts').classList.toggle('rt-off');
      } else {
        if (pressed(BTN.A)) mark();
        if (pressed(BTN.B)) toggleLow();
        if (pressed(BTN.Y)) $('.rt-ignore').click();
        if (pressed(BTN.X) || pressed(BTN.RB)) cyclePhone(1);
        if (pressed(BTN.LB)) cyclePhone(-1);
        if (pressed(BTN.VIEW)) $('.rt-phones').classList.toggle('rt-off');
      }
      return;
    }
    // menus: D-pad / left stick move the focus, A selects, B goes back
    const dir = pad.now[BTN.UP] || ax[1] < -0.55 ? 'up' : pad.now[BTN.DOWN] || ax[1] > 0.55 ? 'down' : pad.now[BTN.LEFT] || ax[0] < -0.55 ? 'left' : pad.now[BTN.RIGHT] || ax[0] > 0.55 ? 'right' : '';
    // a press moves once; holding repeats after 0.4 s every 0.16 s (wall-clock, independent of the frame rate)
    const nowMs = performance.now();
    const go = (d) => (screen === 'avsel' && (d === 'left' || d === 'right') ? cycleAvatar(d === 'left' ? -1 : 1) : moveFocus(d));
    if (dir && dir !== pad.navDir) {
      go(dir);
      pad.holdStart = pad.lastRep = nowMs;
    } else if (dir && nowMs - pad.holdStart > 400 && nowMs - pad.lastRep > 160) {
      go(dir);
      pad.lastRep = nowMs;
    }
    pad.navDir = dir;
    if (screen === 'avsel' && (pressed(BTN.LB) || pressed(BTN.RB))) cycleAvatar(pressed(BTN.RB) ? 1 : -1);
    if (pressed(BTN.A)) {
      const f = root.querySelector('.rt-padfocus');
      const list = focusables();
      if (f && list.includes(f)) f.click();
      else defaultFocus(list)?.click();
    }
    if (pressed(BTN.B)) padBack();
    if (screen === 'debrief' || screen === 'pause') {
      if (pressed(BTN.MENU) && screen === 'pause') pause(false);
    }
  }
  function cyclePhone(d) {
    if (!G || G.scenario !== 'rescue') return;
    const devs = G.eng.devices().filter((x) => !G.victims.some((v) => v.key === x.key && v.found));
    if (!devs.length) return;
    const cur = devs.findIndex((x) => x.id === G.eng.st.target);
    const nx = devs[(cur + d + devs.length) % devs.length];
    if (nx && G.eng.track(nx.id)) {
      G.trackedKeys.add(G.eng.st.keyOf[nx.id]);
      G.ui.trendShown = null;
      toast(`Tracking phone <b>${nx.id}</b>`);
      renderList();
    }
  }

  // ------------------------------------------------------------ main loop + adaptive quality
  let raf = 0;
  let last = performance.now();
  let fpsT = 0;
  let fpsN = 0;
  let fps = 60;
  let closed = false;
  let degradeLevel = 0;
  function adapt() {
    if (qMode !== 'auto' || screen !== 'play') return;
    if (fps < 46) {
      degradeLevel++;
      if (world.kit && !world.farDropped) {
        world.dropFar(true);                     // far dressing of the site kit goes first
        world.farDropped = true;
      } else if (world.bloom) world.setBloom(false);
      else if (view.pr > 1) {
        view.pr = Math.max(1, view.pr - 0.25);
        resize();
      } else if (world.renderer.shadowMap.enabled) world.setShadows(false);
    }
  }
  function frame(now) {
    if (closed) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
    last = now;
    fpsT += dt;
    fpsN++;
    if (fpsT >= 2.5) {
      fps = fpsN / fpsT;
      fpsT = 0;
      fpsN = 0;
      adapt();
    }
    pollPad(dt);
    if (screen !== 'avsel') {
      const f0 = view.portrait ? 62 : 52;
      if (world.camera.fov !== f0) {
        world.camera.fov = f0;
        world.camera.updateProjectionMatrix();
      }
    }
    if (G && screen === 'play') tick(dt);
    else if (G && (screen === 'pause' || screen === 'debrief')) {
      const P = G.player;
      world.update(dt, {player: P, level: 0, tracking: false, lost: true, beepAge: 9, examMin: G.scenario === 'exam' ? G.X.S.examT / 60 : 0});
      if (screen === 'debrief') {
        cam.yaw += reducedMotion ? 0 : dt * 0.06;
        const c = world.camera;
        const d = cam.dist * (G.scenario === 'exam' ? 1.1 : 1.6);
        let x = cam.tx + Math.sin(cam.yaw) * d;
        let z = cam.tz + Math.cos(cam.yaw) * d;
        let y = cam.ty + d * 0.7;
        if (G.scenario === 'exam') {
          x = Math.max(-4.7, Math.min(4.7, x));
          z = Math.max(-3.7, Math.min(3.7, z));
          y = Math.min(2.7, y);
        }
        c.position.set(x, y, z);
        c.lookAt(cam.tx, cam.ty, cam.tz);
      }
    } else menuTick(dt);
    world.render();
  }

  const handle = {
    close() {
      if (closed) return;
      closed = true;
      if (demo) demo.stop(false);
      cancelAnimationFrame(raf);
      ac.abort();
      for (const id of timers) clearTimeout(id);
      timers.clear();
      clearTimeout(toastTimer);
      ro.disconnect();
      audio.dispose();
      world.dispose();
      if (room) room.dispose();
      for (const p of avCache.values()) p.then((a) => a && a.dispose()).catch(() => {});
      root.remove();
      if (window.__trainerDebug && window.__trainerDebug.__owner === handle) delete window.__trainerDebug;
    },
  };

  // ------------------------------------------------------------ control API: used by the auto demo, and exposed as
  // window.__trainerDebug on the standalone test page (?debug)
  const API = {
      __owner: handle,
      state: () => ({
        screen, scenario, avatar: prog.avatar, fps: Math.round(fps), bloom: world.bloom, pr: view.pr, shadows: world.renderer.shadowMap.enabled, degradeLevel,
        level: G?.n, code: G?.code, t: G?.t, player: G && {x: G.player.x, z: G.player.z, y: G.player.y, head: G.player.head, speed: G.player.speed},
        seeker: G && [...G.S], tracked: G?.eng.st.target, state: G?.eng.st.state, trend: G?.eng.st.trend, rssi: G?.eng.st.gRssi, lost: G?.eng.st.lost,
        level100: G?.eng.st.level, range: G && [G.eng.st.dmin, G.eng.st.dmax], devices: G?.eng.devices(true),
        victims: G?.victims?.map((v) => ({key: v.key, label: v.label, pos: v.pos, on: v.on, found: v.found, err: v.err, id: G.eng.idOf(v.key)})),
        exam: G?.X && {phase: G.X.S.phase, examT: G.X.S.examT, calm: G.X.S.calm, inArea: G.X.S.inArea, near: G.X.S.nearDesk?.label, falseAcc: G.X.S.falseAcc,
          alerts: G.X.S.alerts.map((a) => ({id: a.id, key: a.key, kind: a.kind, zone: a.zone, status: a.status, loc: a.loc, k: a.k})),
          devs: G.X.devs.map((d) => ({key: d.key, desk: d.desk, kind: d.kind, state: d.state, corridor: !!d.corridor, pos: d.pos, resolved: d.resolved}))},
        wrong: G?.wrong, result: lastResult, info: world.renderer.info.render, mem: world.renderer.info.memory,
      }),
      title: () => showTitle(),
      scenarios: () => showScenario(),
      avatars: (scn) => showAvatar(scn || 'rescue'),
      cycle: (d) => cycleAvatar(d),
      missions: (scn) => showMissions(scn || 'rescue'),
      levels: () => showMissions('rescue'),
      brief: (n, scn) => {
        scenario = scn || 'rescue';
        setTheme(scenario);
        if (scenario === 'exam') world.setScenario('exam', room || freshRoom());
        showBrief(n);
      },
      setAvatar: (id) => {
        prog.avatar = id;
        saveProgress(prog);
      },
      start: (n) => {
        scenario = 'rescue';
        return startMission(n);
      },
      startExam: (n) => {
        scenario = 'exam';
        return startMission(n);
      },
      teleport(x, z, head) {
        if (!G) return;
        dbgTarget = null;
        G.player.x = x;
        G.player.z = z;
        if (head != null) G.player.head = head;
        G.player.y = world.groundAt(x, z);
        cam.tx = x;
        cam.tz = z;
      },
      walkTo: (x, z, speed = 1) => new Promise((resolve) => (dbgTarget = {x, z, resolve, speed})),
      stopWalk: () => (dbgTarget = null),
      focusAlert: (id) => {
        if (G && G.scenario === 'exam') {
          G.X.focusAlert(id);
          G.ui.trendShown = null;
        }
      },
      track: (id) => {
        const ok = G && G.eng.track(id);
        if (ok && G.trackedKeys) G.trackedKeys.add(G.eng.st.keyOf[id]);
        if (G && G.scenario === 'rescue') renderList();
        return ok;
      },
      mark: () => mark(),
      decide: (k) => decideExam(k),
      ignoreTeam: () => $('.rt-ignore').click(),
      pause: (v) => pause(v),
      finish: () => (G && G.scenario === 'exam' ? finishExam(true) : finish(true)),
      low: (v) => {
        if (G && G.player.crouchOn !== !!v) toggleLow();
      },
      timeScale: (k) => (timeScale = k),
      skipCoach: () => hideCoach(),
      skipFly: () => {
        if (G) {
          G.feel.fly = null;
          G.feel.cine = null;
        }
      },
      coach: () => G?.coach?.step,
      cam: (yaw, pitch, dist) => {
        if (yaw != null) cam.yaw = yaw;
        if (pitch != null) cam.pitch = pitch;
        if (dist != null) cam.dist = dist;
      },
      setProgress: (p) => {
        Object.assign(prog, p);
        saveProgress(prog);
      },
      close: () => exit(),
  };
  if (opts.debug) window.__trainerDebug = API;

  // ------------------------------------------------------------ go
  raf = requestAnimationFrame(frame);
  if (opts.demo) {
    // ?demo=menu shows the demo choices; ?demo=rescue|exam|both&autoplay starts at once (sound after the first click)
    if (opts.autoplay && ['rescue', 'exam', 'both'].includes(opts.demo)) startDemo(opts.demo);
    else showDemoMenu();
  } else if (opts.level && unlocked(prog, opts.level)) {
    scenario = 'rescue';
    setTheme('rescue');
    showBrief(opts.level);
  } else showTitle();
  return handle;
}
