// Field Trainer levels. Everything a level needs for the physics (piles, buried phones, team phones, scatterers)
// is data here; physics.js turns it into RSSI. Coordinates in metres: x east, z south (north = -z), y up.
import {coverLoss, hearRange, makePile, matByKey, TX_WIFI} from './physics.js';

export const SITE = {minX: -17, maxX: 17, minZ: -17, maxZ: 17};
export const START = {x: 0, z: 12.5, head: Math.PI};          // facing north (towards -z)
export const MARK_RADIUS = 1.0;                                // horizontal distance that counts as "found"

// Team members standing at the staging area (by the truck) in the levels that have team phones
const STAGING_TEAM = [
  {name: 'Leila', x: -1.15, z: 13.05, head: 2.3, vest: '#ff7a1a'},
  {name: 'Karim', x: 1.2, z: 13.2, head: -2.5, vest: '#ffb020'},
];

export const LEVELS = [
  {
    n: 1, key: 'open', name: 'Open air', sub: 'Tutorial', mat: 'air', depth: 0, sky: 'dusk', par: 90,
    brief: 'One phone lies somewhere in the cleared lot, on the surface. Learn to read the seeker: HOTTER / COLDER, the buzzer, the range.',
    tip: 'Walk slowly. The seeker smooths the signal over a few seconds, like the real firmware.',
    piles: [],
    deco: [{x: -9, z: -9, rx: 1.4, rz: 1.1, h: 0.5}, {x: 9, z: -3, rx: 1.6, rz: 1.2, h: 0.55}, {x: 6, z: -12, rx: 1.2, rz: 1, h: 0.4}],
    walls: [{x: -12, z: -4, w: 0.35, d: 5, h: 1.8}, {x: 11, z: 6, w: 4, d: 0.35, h: 1.4}],
    victims: [{label: 'Phone 1', model: 'Android', x: -5.5, z: -6.5, pile: -1, on: true}],
    team: [],
    lights: [{x: -7, z: 4}, {x: 8, z: -8}],
  },
  {
    n: 2, key: 'earth', name: 'Earth brick', sub: 'Pisé house, 30 cm', mat: 'earth', depth: 0.3, sky: 'dusk', par: 120,
    brief: 'A pisé (rammed-earth) house came down. One person is under about 30 cm of earth brick.',
    tip: 'Earth brick costs little: the seeker hears the phone from far away. Get the trend, then close in.',
    piles: [{x: 2, z: -5, rx: 3.6, rz: 2.9, h: 1.5, rot: 0.3}],
    deco: [{x: -10, z: -10, rx: 1.5, rz: 1.2, h: 0.5}],
    walls: [{x: 2.2, z: -8.6, w: 6, d: 0.4, h: 2.2, jag: true}, {x: -11, z: 2, w: 0.4, d: 4, h: 1.6}],
    victims: [{label: 'Phone 1', model: 'Android', pile: 0, ox: -0.9, oz: 0.7, on: true}],
    team: [],
    lights: [{x: -3, z: -1}, {x: 8, z: -9}],
  },
  {
    n: 3, key: 'block', name: 'Concrete block', sub: '50 cm + a team phone', mat: 'block', depth: 0.5, sky: 'dusk', par: 180,
    brief: 'Two piles of concrete block. One victim, 50 cm down. Your team carries phones too, and the seeker hears them.',
    tip: 'Stand with your team and press IGNORE TEAM PHONES before you search. A teammate standing far away still looks like a victim.',
    piles: [{x: -7, z: -6, rx: 3.1, rz: 2.5, h: 1.4, rot: -0.2}, {x: 6.5, z: -4, rx: 3.5, rz: 2.8, h: 1.6, rot: 0.5}],
    deco: [{x: 0, z: -13, rx: 1.6, rz: 1.2, h: 0.5}],
    walls: [{x: -7, z: -9.4, w: 5.5, d: 0.4, h: 2.4, jag: true}, {x: 10.6, z: -4, w: 0.4, d: 4.5, h: 1.9, jag: true}],
    victims: [{label: 'Phone 1', model: 'Android', pile: 1, ox: -0.8, oz: 0.6, on: true}],
    team: [...STAGING_TEAM, {name: 'Youssef', x: -10.6, z: -2.6, head: -2.2, vest: '#ff7a1a', probe: true}],
    lights: [{x: -1, z: -2}, {x: 11, z: -10}],
  },
  {
    n: 4, key: 'stone', name: 'Two victims', sub: 'Stone, 60 cm', mat: 'stone', depth: 0.6, sky: 'dusk2', par: 300,
    brief: 'A stone house in the old quarter. The family says two people were inside. Find both phones.',
    tip: 'Mark one, then pick the other phone in the list. Stone costs about 22 dB: you will hear them only from about 10 m.',
    piles: [{x: -8, z: -7, rx: 3.2, rz: 2.6, h: 1.5, rot: 0.2}, {x: 4.5, z: -9.5, rx: 3.6, rz: 2.7, h: 1.6, rot: -0.3}, {x: 7.5, z: 2, rx: 2.8, rz: 2.4, h: 1.3, rot: 0.9}],
    deco: [],
    walls: [{x: -8, z: -10.5, w: 5.5, d: 0.45, h: 2.6, jag: true}, {x: 4.5, z: -13, w: 6, d: 0.45, h: 2.2, jag: true}, {x: 11, z: 2, w: 0.45, d: 4, h: 1.7}],
    victims: [
      {label: 'Phone 1', model: 'Android', pile: 0, ox: 0.9, oz: 0.5, on: true},
      {label: 'Phone 2', model: 'iPhone', pile: 2, ox: -0.6, oz: -0.4, on: true},
    ],
    team: [...STAGING_TEAM, {name: 'Youssef', x: 0.4, z: -9.8, head: 1.4, vest: '#ff7a1a', probe: true}],
    lights: [{x: -2, z: -4}, {x: 12, z: -9}, {x: 2, z: 5}],
  },
  {
    n: 5, key: 'rc', name: 'Reinforced concrete', sub: 'Night, 80 cm, three phones', mat: 'rc', depth: 0.8, sky: 'night', par: 420,
    brief: 'A reinforced-concrete block of flats, at night. Three people are missing. 80 cm of concrete is the hardest cover the seeker faces.',
    tip: 'The signal leaks out where the cover is thinnest: sweep the flanks of each pile, crouch to hold the seeker against the rubble.',
    piles: [{x: -9, z: -8, rx: 3.0, rz: 2.4, h: 1.5, rot: 0.25}, {x: 1.5, z: -10.5, rx: 3.4, rz: 2.6, h: 1.6, rot: -0.15}, {x: 9.5, z: -4.5, rx: 2.8, rz: 2.4, h: 1.45, rot: 0.7}, {x: -3, z: 1, rx: 3.0, rz: 2.5, h: 1.5, rot: -0.6}],
    deco: [],
    walls: [{x: -9, z: -11.2, w: 5, d: 0.45, h: 3, jag: true}, {x: 1.5, z: -14, w: 6, d: 0.45, h: 3.2, jag: true}, {x: 13, z: -4.5, w: 0.45, d: 4.5, h: 2.6, jag: true}],
    victims: [
      {label: 'Phone 1', model: 'Android', pile: 0, ox: 1.85, oz: 1.0, on: true},
      {label: 'Phone 2', model: 'Android', pile: 2, ox: -1.6, oz: 1.15, on: true},
      {label: 'Phone 3', model: 'iPhone (switched off)', pile: 3, ox: 0.5, oz: -0.6, on: false},
    ],
    team: [...STAGING_TEAM, {name: 'Youssef', x: 5.6, z: -10, head: 2.4, vest: '#ff7a1a', probe: true}],
    lights: [{x: -4, z: -5}, {x: 5, z: -7}, {x: 13, z: -11}],
  },
];

/** Build the physics side of a level: pile objects, phone world positions, scatterers. */
export function buildLevel(L) {
  const piles = L.piles.map((p) => makePile(p));
  const victims = L.victims.map((v, i) => {
    let x = v.x;
    let z = v.z;
    let y = 0.02;
    let pile = null;
    if (v.pile >= 0) {
      pile = piles[v.pile];
      const P = L.piles[v.pile];
      const c = Math.cos(P.rot || 0);
      const s = Math.sin(P.rot || 0);
      x = P.x + v.ox * c - v.oz * s;
      z = P.z + v.ox * s + v.oz * c;
      y = Math.max(0.08, pile.top(x, z) - L.depth);
    }
    return {...v, i, key: 'V' + i, kind: 'victim', mat: pile ? L.mat : 'air', pile, pos: [x, y, z], cover: pile ? pile.top(x, z) - y : 0};
  });
  // scatterers for multipath: the standing walls and the big slabs on each pile (reflection gain 0.25-0.38)
  const scatter = [];
  for (const w of L.walls) scatter.push([w.x, w.h * 0.6, w.z, 0.32]);
  for (const p of L.piles) scatter.push([p.x + p.rx * 0.6, p.h * 0.8, p.z - p.rz * 0.4, 0.28]);
  if (L.scatter) scatter.push(...L.scatter);
  else scatter.push([-14, 1.4, 15, 0.3]);       // the truck at the staging area
  return {piles, victims, scatter};
}

export function levelStats(L) {
  const m = matByKey[L.mat];
  const loss = L.depth ? coverLoss(L.mat, L.depth) : 0;
  return {
    material: m.name, db10: m.db10, depthCm: Math.round(L.depth * 100), loss,
    rangeBle: hearRange(loss), rangeWifi: hearRange(loss, TX_WIFI),
  };
}

// ------------------------------------------------------------------ progress (localStorage can throw: wrap it)
const KEY = 'rubbleseek.trainer.v1';
export function loadProgress() {
  try {
    const j = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (j && typeof j === 'object' && j.best) return j;
  } catch (e) { /* private mode, blocked storage */ }
  return {best: {}, sound: true, haptics: true, tutorialDone: false};
}
export function saveProgress(p) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch (e) { /* ignore */ }
}
export const unlocked = (prog, n) => n === 1 || (prog.best[n - 1] && prog.best[n - 1].stars >= 1);

// ------------------------------------------------------------------ exam missions E1-E4 (game/DESIGN.md §2.2)
// Devices sit at desks of the room.js grid (labels A1..D5: row A is next to the board). state: standby (BLE adverts +
// Wi-Fi probes, presence alert), use (also data frames, active-use alert), flight (radios off: never heard).
// p0 = what the phone puts out at 1 m in the room model (app/sim.js: -45..-58 dBm per phone). t = seconds after the
// exam starts. corridor = outside the right wall (a wall in between). fail = a corner seeker that stops reporting.
export const EXAM_MISSIONS = [
  {
    n: 1, code: 'E1', name: 'Standby phone', sub: 'Tutorial · one phone in a bag', par: 120, limit: 360,
    brief: 'Learn the room, let the students sit, then wait. One phone was left on standby in a bag: the seekers will notice.',
    rule: 'An alert is a cue to look, never proof. Walk calmly to the zone, let the handheld guide you, then decide at one desk.',
    devices: [{key: 'P1', kind: 'phone', model: 'Android, standby in a bag', desk: 'C2', state: 'standby', p0: -58, t: 2}],
    empty: ['A1', 'D5'],
  },
  {
    n: 2, code: 'E2', name: 'Phone in use', sub: 'Messaging under a desk', par: 120, limit: 360,
    brief: 'Someone is typing on a phone under the desk. Data frames come in bursts: the alert is high priority.',
    rule: 'In use = many data frames (20 in 20 s). The student looks down at the lap: check calmly, do not accuse a neighbour.',
    devices: [{key: 'P1', kind: 'phone', model: 'iPhone, messaging', desk: 'B4', state: 'use', p0: -56, t: 4}],
    empty: ['C1', 'A5', 'D2'],
  },
  {
    n: 3, code: 'E3', name: 'Seeker down', sub: 'Two phones · S2 fails', par: 240, limit: 480,
    brief: 'Two phones in the room, and the power bank of seeker S2 dies during the exam. The other seekers are re-laid out: zones get coarser.',
    rule: 'With 3 seekers the room is cut into six zones, not tables. Expect a bigger circle: sweep the zone with the handheld.',
    devices: [
      {key: 'P1', kind: 'phone', model: 'Android, standby', desk: 'A2', state: 'standby', p0: -58, t: 2},
      {key: 'P2', kind: 'phone', model: 'Android, browsing', desk: 'D4', state: 'use', p0: -56, t: 24},
    ],
    fail: {seeker: 2, t: 12},
    empty: ['B5', 'C3'],
  },
  {
    n: 4, code: 'E4', name: 'Decoys', sub: 'Corridor · watch · flight mode', par: 240, limit: 480,
    brief: 'A phone in the corridor, a smartwatch on Bluetooth, a phone in flight mode and one real phone on standby. Only some of them can be seen.',
    rule: 'The room threshold (−80 dBm) keeps the corridor out. A watch is not a phone. A phone in flight mode sends nothing: no seeker can find it.',
    devices: [
      {key: 'P1', kind: 'phone', model: 'Android, standby', desk: 'C4', state: 'standby', p0: -58, t: 3},
      {key: 'W1', kind: 'watch', model: 'Smartwatch (Bluetooth only)', desk: 'B2', state: 'standby', p0: -63, t: 10},
      {key: 'C1', kind: 'phone', model: 'Phone in the corridor', corridor: {x: 11.8, y: 4.2}, state: 'standby', p0: -64, t: 1},
      {key: 'F1', kind: 'phone', model: 'Phone in flight mode', desk: 'A5', state: 'flight', p0: -56, t: 0},
    ],
    empty: ['D1'],
  },
];
export const unlockedExam = (prog, n) => n === 1 || !!(prog.exam && prog.exam[n - 1] && prog.exam[n - 1].stars >= 1);
