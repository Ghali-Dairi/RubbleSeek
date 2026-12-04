// Field Trainer avatars (game/DESIGN.md §3–§5).
// Each avatar is loaded from assets/avatars/<id>_<rescue|proctor>.glb (one skinned mesh, the DESIGN §4 skeleton, the
// §5 clips) when that file is listed in assets/avatars/manifest.json; otherwise a procedural figure is built, styled
// per avatar (outfit colours, headgear, build) and animated in code with the same clip names. Both kinds expose the
// same small interface, so the game never cares which one it got:
//   {root, propR, head, kind, setMotion(speed m/s, crouch 0..1), play(clip), pose(name), update(dt), dispose()}
// Faces +Z (glTF export of a Blender character facing −Y), feet at y = 0, metres.
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {clone as cloneSkinned} from 'three/addons/utils/SkeletonUtils.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';

export const AVATARS = [
  {id: 'amina', name: 'Amina', rescueRole: 'Protection Civile rescuer', proctorRole: 'Exam proctor',
    rescueWear: 'Orange jumpsuit, white helmet with head torch, knee pads', proctorWear: 'Navy blazer, lanyard badge, low bun',
    build: {h: 1.0, w: 0.92}, skin: '#b98a6a'},
  {id: 'youssef', name: 'Youssef', rescueRole: 'USAR firefighter', proctorRole: 'Exam proctor',
    rescueWear: 'Navy jacket with hi-vis bands, red helmet, radio backpack', proctorWear: 'Charcoal sweater, lanyard badge, short beard',
    build: {h: 1.07, w: 1.12}, skin: '#9c6b4e'},
  {id: 'salma', name: 'Salma', rescueRole: 'Red Crescent volunteer', proctorRole: 'Exam proctor',
    rescueWear: 'White vest with red band, cap over headscarf, medical bag', proctorWear: 'Long cardigan, headscarf, glasses',
    build: {h: 0.93, w: 1.0}, skin: '#c29473'},
];
export const avatarById = (id) => AVATARS.find((a) => a.id === id) || AVATARS[0];

// outfit colours: body (torso), arms, legs, accent bands, headgear
const OUTFIT = {
  amina: {
    rescue: {torso: '#e2611d', arms: '#e2611d', legs: '#d65a1b', boots: '#23262a', hands: '#7d8286', band: '#e9ecec', head: 'helmet', helmet: '#f1f1ec', lamp: true, knee: '#3a3f44'},
    proctor: {torso: '#42568f', arms: '#42568f', legs: '#3a3f48', boots: '#1a1b1f', hands: null, collar: '#e8ecf4', head: 'bun', hair: '#2a1d17', lanyard: true},
  },
  youssef: {
    rescue: {torso: '#1c2433', arms: '#1c2433', legs: '#1a2130', boots: '#141619', hands: '#2d3238', band: '#d9f23a', head: 'helmet', helmet: '#c42b20', lamp: true, radio: true, beard: '#1e1714'},
    proctor: {torso: '#3a3d44', arms: '#3a3d44', legs: '#262a31', boots: '#18191c', hands: null, collar: '#dfe6f0', head: 'short', hair: '#1b1512', beard: '#1e1714', lanyard: true},
  },
  salma: {
    rescue: {torso: '#efefea', arms: '#2b2f36', legs: '#2a2e35', boots: '#1d1f23', hands: '#7d8286', band: '#c8261e', head: 'scarfcap', scarf: '#3b2f4a', cap: '#c8261e', bag: true},
    proctor: {torso: '#7a5c4e', arms: '#7a5c4e', legs: '#2b2c33', boots: '#1b1b1f', hands: null, collar: '#e9e2d6', head: 'scarf', scarf: '#2f4a6b', glasses: true, lanyard: true, long: true},
  },
};
// generic looks: the third rescuer on site (decoy teammate) and the students
const GENERIC = {
  karim: {torso: '#ff7a1a', arms: '#ff7a1a', legs: '#2a3138', boots: '#16181b', hands: '#7d8286', band: '#e9ecec', head: 'helmet', helmet: '#f1f1ec', lamp: true},
};

// ------------------------------------------------------------------ GLB loading (only files listed in the manifest)
const MANIFEST_URL = new URL('./assets/avatars/manifest.json', import.meta.url).href;
let manifestP = null;
function manifest() {
  if (!manifestP)
    manifestP = fetch(MANIFEST_URL, {cache: 'no-cache'})
      .then((r) => (r.ok ? r.json() : {}))
      .catch(() => ({}))
      .then((j) => {
        // accepted shapes: {"files": [...]}, {"characters": [{file, clips: {Walk: {speed_mps}}}]} or the asset
        // pipeline's {"items": [{name, files: [...], clips: [{name, speed_mps}]}]} (game/assets/characters/manifest.json)
        const files = new Set([...(j.files || []), ...((j.characters || []).map((c) => c.file))].filter(Boolean));
        const clips = {};
        for (const c of j.characters || []) if (c.file && c.clips) clips[c.file] = c.clips;
        for (const it of j.items || []) for (const f of it.files || []) {
          files.add(f);
          clips[f] = Object.fromEntries((it.clips || []).map((c) => [c.name, {speed_mps: c.speed_mps, loop: c.loop, length: c.length}]));
        }
        return {files, clips};
      });
  return manifestP;
}
const gltfCache = new Map();
async function loadGlb(file) {
  const m = await manifest();
  if (!m.files.has(file)) return null;
  if (!gltfCache.has(file))
    gltfCache.set(file, new GLTFLoader().loadAsync(new URL(`./assets/avatars/${file}`, import.meta.url).href).then((g) => ({g, clips: m.clips[file] || {}})).catch(() => null));
  return gltfCache.get(file);
}

/** Create an avatar instance. id: amina|youssef|salma|karim|student_a|student_b; outfit: rescue|proctor|student. */
export async function createAvatar(id, outfit, {reducedMotion = false} = {}) {
  const file = id.startsWith('student') ? `${id}.glb` : `${id}_${outfit}.glb`;
  const glb = id === 'karim' ? null : await loadGlb(file);
  if (glb) return glbAvatar(glb, reducedMotion);
  return proceduralAvatar(id, outfit, reducedMotion);
}

function glbAvatar({g, clips: meta}, reducedMotion) {
  const root = cloneSkinned(g.scene);
  root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = true;
      o.frustumCulled = false;
    }
  });
  const mixer = new THREE.AnimationMixer(root);
  const act = {};
  for (const c of g.animations) act[c.name] = mixer.clipAction(c);
  const speedOf = (n, d) => (meta[n] && meta[n].speed_mps) || d;
  const loco = [['Idle', 0], ['Walk', speedOf('Walk', 1.4)], ['Jog', speedOf('Jog', 3.0)], ['CrouchIdle', 0], ['CrouchWalk', speedOf('CrouchWalk', 0.6)]];
  for (const [n] of loco) if (act[n]) {
    act[n].play();
    act[n].setEffectiveWeight(0);
  }
  let one = null;
  let seat = null;
  const st = {v: 0, c: 0, back: 0};
  const propR = root.getObjectByName('Prop_R') || root;
  const head = root.getObjectByName('Prop_Head') || root.getObjectByName('Head') || root;
  return {
    kind: 'glb', root, propR, head,
    setMotion(v, c) {
      st.v = v;
      st.c = c;
    },
    set npc(v) {
      if (v) this.pose('stand');
      else if (seat && seat === act.StandIdle) this.pose('none');
    },
    play(name) {
      const a = act[name] || act[{Wave: 'Celebrate', Confirm: 'Celebrate'}[name]];
      if (!a) return;
      if (one) one.fadeOut(0.15);
      a.reset().setLoop(THREE.LoopOnce, 1);
      a.clampWhenFinished = false;
      a.fadeIn(0.15).play();
      one = a;
    },
    pose(name) {
      const map = {write: 'SitWrite', nervous: 'SitNervous', idle: 'SitWrite', caught: 'SitCaught', surprised: 'SitCaught', stand: 'StandIdle'};
      const a = act[map[name]];
      if (seat) seat.fadeOut(0.3);
      seat = a || null;
      if (a) {
        const once = name === 'caught' || name === 'surprised';
        a.reset().setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity);
        a.clampWhenFinished = true;
        if (!once) a.time = Math.random() * a.getClip().duration;
        a.fadeIn(0.3).play();
        st.back = name === 'surprised' ? 3.2 : 0;
      }
    },
    update(dt) {
      if (st.back > 0 && (st.back -= dt) <= 0) this.pose('write');      // a wrongly accused student goes back to writing
      const oneW = one && one.isRunning() ? one.getEffectiveWeight() : 0;
      const free = seat ? 0 : 1 - oneW;
      const v = st.v;
      const c = st.c;
      // blend tree: Idle <-> Walk <-> Jog by real speed, crouch layer on top; playback rate = speed / clip speed
      const wWalk = v < 0.08 ? 0 : v < 1.9 ? Math.min(1, v / 0.4) : Math.max(0, 1 - (v - 1.9) / 0.6);
      const wJog = v > 1.9 ? Math.min(1, (v - 1.9) / 0.6) : 0;
      const wIdle = Math.max(0, 1 - wWalk - wJog);
      const set = (n, w, rate) => {
        if (!act[n]) return;
        act[n].setEffectiveWeight(w * free);
        if (rate) act[n].timeScale = rate;
      };
      set('Idle', wIdle * (1 - c));
      set('Walk', wWalk * (1 - c), Math.max(0.3, v / speedOf('Walk', 1.4)));
      set('Jog', wJog * (1 - c), Math.max(0.5, v / speedOf('Jog', 3.0)));
      set('CrouchIdle', c * (1 - Math.min(1, v / 0.3)));
      set('CrouchWalk', c * Math.min(1, v / 0.3), Math.max(0.3, v / speedOf('CrouchWalk', 0.6)));
      mixer.update(reducedMotion ? dt : dt);
    },
    dispose() {
      mixer.stopAllAction();
      root.traverse((o) => {
        if (o.isMesh) o.geometry.dispose?.();
      });
    },
  };
}

// ------------------------------------------------------------------ procedural figure
// One merged, vertex-coloured mesh per rigid segment (12 draw calls per figure, one material shared by all figures).
const sharedMat = new THREE.MeshStandardMaterial({vertexColors: true, roughness: 0.78, metalness: 0});
const glowMat = new THREE.MeshBasicMaterial({color: '#fff4dc', toneMapped: false});
const tmpC = new THREE.Color();
function colored(geo, color, m) {
  const g = geo.index ? geo.toNonIndexed() : geo.clone();
  if (m) g.applyMatrix4(m);
  const n = g.attributes.position.count;
  const col = new Float32Array(n * 3);
  tmpC.set(color).convertSRGBToLinear();
  for (let i = 0; i < n; i++) col.set([tmpC.r, tmpC.g, tmpC.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return g;
}
const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) =>
  new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(sx, sy, sz));
function part(list) {
  const geos = list.map(([geo, color, m]) => colored(geo, color, m));
  const g = mergeGeometries(geos);
  geos.forEach((x) => x.dispose());
  const mesh = new THREE.Mesh(g, sharedMat);
  mesh.castShadow = false;            // only the torso and thighs cast (draw-call budget for the one shadow pass)
  return mesh;
}
const G = {
  cap: (r, l) => new THREE.CapsuleGeometry(r, l, 3, 10),
  sph: (r, ws = 14, hs = 10) => new THREE.SphereGeometry(r, ws, hs),
  half: (r) => new THREE.SphereGeometry(r, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
  box: (x, y, z) => new THREE.BoxGeometry(x, y, z),
  cyl: (a, b, h, n = 12) => new THREE.CylinderGeometry(a, b, h, n),
};

function proceduralAvatar(id, outfit, reducedMotion) {
  const base = avatarById(id);
  let O = OUTFIT[id] && OUTFIT[id][outfit];
  let build = base.build;
  let skin = base.skin;
  if (id === 'karim') {
    O = GENERIC.karim;
    build = {h: 1.02, w: 1.04};
    skin = '#a87656';
  }
  if (id.startsWith('student')) return studentLike(id, reducedMotion);
  const s = build.h;
  const w = build.w;
  const root = new THREE.Group();
  const hips = new THREE.Group();
  hips.position.y = 0.92 * s;
  root.add(hips);
  // legs: thigh + shin (with boot), knee pads on the rescue jumpsuit
  const legs = [];
  for (const side of [1, -1]) {
    const thigh = new THREE.Group();
    thigh.position.set(0.095 * w * side, 0, 0);
    const tm = part([[G.cap(0.075 * w, 0.3 * s), O.legs, M4(0, -0.21 * s, 0)]]);
    tm.castShadow = true;
    thigh.add(tm);
    const knee = new THREE.Group();
    knee.position.y = -0.44 * s;
    const shin = [[G.cap(0.064 * w, 0.32 * s), O.legs, M4(0, -0.21 * s, 0)], [G.box(0.13 * w, 0.09, 0.25), O.boots, M4(0, -0.43 * s, 0.04)]];
    if (O.knee) shin.push([G.box(0.12 * w, 0.12, 0.05), O.knee, M4(0, -0.02, 0.06)]);
    knee.add(part(shin));
    thigh.add(knee);
    hips.add(thigh);
    legs.push({thigh, knee});
  }
  // torso (with bands, collar, lanyard, radio / bag / long cardigan hem)
  const spine = new THREE.Group();
  hips.add(spine);
  const tor = [[G.cap(0.175 * w, 0.3 * s), O.torso, M4(0, 0.27 * s, 0, 0, 0, 0, 1, 1, 0.82)]];
  tor.push([G.cap(0.15 * w, 0.06), O.legs, M4(0, 0.02, 0, 0, 0, 0, 1, 1, 0.8)]);
  if (O.band) {
    tor.push([G.cyl(0.183 * w, 0.183 * w, 0.045, 16), O.band, M4(0, 0.2 * s, 0, 0, 0, 0, 1, 1, 0.84)]);
    if (id !== 'salma') tor.push([G.cyl(0.183 * w, 0.183 * w, 0.045, 16), O.band, M4(0, 0.36 * s, 0, 0, 0, 0, 1, 1, 0.84)]);
  }
  if (O.collar) tor.push([G.cyl(0.07, 0.11, 0.07, 12), O.collar, M4(0, 0.47 * s, 0.01)]);
  if (O.lanyard) {
    tor.push([G.box(0.012, 0.22, 0.012), '#3b4b8f', M4(-0.05, 0.38 * s, 0.135 * w, 0.25, 0, -0.35)]);
    tor.push([G.box(0.012, 0.22, 0.012), '#3b4b8f', M4(0.05, 0.38 * s, 0.135 * w, 0.25, 0, 0.35)]);
    tor.push([G.box(0.07, 0.095, 0.01), '#f6f7fb', M4(0, 0.27 * s, 0.155 * w)]);
  }
  if (O.long) tor.push([G.cyl(0.18 * w, 0.2 * w, 0.32, 14, 1), O.torso, M4(0, -0.05 * s, 0, 0, 0, 0, 1, 1, 0.82)]);
  if (O.radio) {
    tor.push([G.box(0.26 * w, 0.34, 0.12), '#2a3036', M4(0, 0.3 * s, -0.18 * w)]);
    tor.push([G.cyl(0.008, 0.008, 0.3, 6), '#111', M4(0.08, 0.58 * s, -0.2 * w)]);
  } else if (outfit === 'rescue') tor.push([G.box(0.26 * w, 0.32, 0.12), '#2f3a33', M4(0, 0.3 * s, -0.18 * w)]);
  if (O.bag) {
    tor.push([G.box(0.07, 0.2, 0.2), '#f2f2ee', M4(0.2 * w, 0.02, 0.0)]);
    tor.push([G.box(0.075, 0.05, 0.05), '#c8261e', M4(0.2 * w, 0.04, 0.0)]);
    tor.push([G.box(0.012, 0.6, 0.02), '#5a4a3a', M4(0.02, 0.27 * s, 0.13 * w, 0, 0, 0.6)]);
  }
  const torsoMesh = part(tor);
  torsoMesh.castShadow = true;
  spine.add(torsoMesh);
  // head: face, hair / helmet / cap / headscarf, beard, glasses, head torch
  const head = new THREE.Group();
  head.position.y = 0.66 * s;
  const hd = [[G.sph(0.112), skin, M4(0, 0, 0, 0, 0, 0, 0.95, 1.08, 1)], [G.cyl(0.05, 0.055, 0.09, 10), skin, M4(0, -0.11, 0)]];
  hd.push([G.box(0.026, 0.012, 0.01), '#1b1b1f', M4(-0.038, 0.02, 0.104)], [G.box(0.026, 0.012, 0.01), '#1b1b1f', M4(0.038, 0.02, 0.104)]);
  hd.push([G.box(0.03, 0.007, 0.01), '#2a2119', M4(-0.038, 0.045, 0.104)], [G.box(0.03, 0.007, 0.01), '#2a2119', M4(0.038, 0.045, 0.104)]);
  hd.push([G.box(0.022, 0.035, 0.03), skin, M4(0, -0.005, 0.112)]);
  if (O.beard) hd.push([G.sph(0.1, 12, 8), O.beard, M4(0, -0.06, 0.03, 0, 0, 0, 0.95, 0.6, 0.85)]);
  if (O.head === 'helmet') {
    hd.push([G.half(0.135), O.helmet, M4(0, 0.035, 0)], [G.cyl(0.155, 0.155, 0.018, 18), O.helmet, M4(0, 0.035, 0.01)]);
  } else if (O.head === 'bun') {
    hd.push([G.half(0.118), O.hair, M4(0, 0.01, -0.005, -0.15)], [G.sph(0.055), O.hair, M4(0, -0.03, -0.12)]);
  } else if (O.head === 'short') {
    hd.push([G.half(0.118), O.hair, M4(0, 0.025, -0.01, -0.2)]);
  } else if (O.head === 'scarf' || O.head === 'scarfcap') {
    hd.push([G.sph(0.126, 16, 12), O.scarf, M4(0, 0.005, -0.012, 0, 0, 0, 1, 1.08, 1)]);
    hd.push([G.cyl(0.085, 0.15, 0.16, 14), O.scarf, M4(0, -0.13, -0.005)]);
    if (O.head === 'scarfcap') hd.push([G.half(0.13), O.cap, M4(0, 0.045, -0.01)], [G.box(0.16, 0.012, 0.1), O.cap, M4(0, 0.05, 0.11, -0.12)]);
  }
  if (O.glasses) {
    hd.push([G.box(0.045, 0.03, 0.006), '#20232a', M4(-0.038, 0.02, 0.115)], [G.box(0.045, 0.03, 0.006), '#20232a', M4(0.038, 0.02, 0.115)]);
    hd.push([G.box(0.03, 0.006, 0.006), '#20232a', M4(0, 0.025, 0.116)]);
  }
  const headMesh = part(hd);
  head.add(headMesh);
  // the face looks the wrong way if the face spheres hide the eyes: the eyes sit on the +z side (forward)
  if (O.lamp) {
    const lamp = new THREE.Mesh(G.cyl(0.026, 0.026, 0.045, 10).rotateX(Math.PI / 2), glowMat);
    lamp.position.set(0, 0.085, 0.14);
    head.add(lamp);
  }
  spine.add(head);
  // arms: shoulder -> upper arm -> elbow -> forearm + hand; Prop_R at the right palm
  const arms = [];
  for (const side of [1, -1]) {
    const sh = new THREE.Group();
    sh.position.set(0.215 * w * side, 0.47 * s, 0);
    sh.add(part([[G.cap(0.058 * w, 0.17 * s), O.arms, M4(0, -0.13 * s, 0)]]));
    const el = new THREE.Group();
    el.position.y = -0.28 * s;
    el.add(part([[G.cap(0.05 * w, 0.16 * s), O.arms, M4(0, -0.12 * s, 0)], [G.sph(0.048), O.hands || skin, M4(0, -0.26 * s, 0)]]));
    sh.add(el);
    spine.add(sh);
    const prop = new THREE.Object3D();
    prop.position.set(0, -0.27 * s, 0.03);
    el.add(prop);
    arms.push({sh, el, prop});
  }
  // right side of a character facing +z is -x: arms[1] is the right arm
  const R = arms[1];
  const L = arms[0];
  const st = {v: 0, c: 0, phase: Math.random() * 6, t: Math.random() * 10, one: null, oneT: 0, seat: null, seatT: 0, holding: outfit !== 'student', npc: false};
  const ONE = {Mark: 1.2, Celebrate: 1.8, Wave: 1.6, Inspect: 2.0, Confirm: 1.4, Wrong: 1.4};
  const ease = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
  const pulse = (u, a, b) => ease((u - a) / 0.15) * (1 - ease((u - b) / 0.2));
  return {
    kind: 'procedural', root, propR: R.prop, head, spine,
    set npc(v) {
      st.npc = v;
      st.holding = !v;
    },
    setMotion(v, c) {
      st.v = v;
      st.c = c;
    },
    play(name) {
      if (!ONE[name]) return;
      st.one = name;
      st.oneT = 0;
    },
    pose(name) {
      st.seat = name === 'stand' ? null : name;
      st.seatT = 0;
    },
    update(dt) {
      st.t += dt;
      const v = st.v;
      const c = st.c;
      const run = v > 1.9;
      st.phase += dt * (v > 0.05 ? (run ? 9.5 : 4.2 + v * 1.6) : 0);
      const a = Math.min(1.25, v / 1.3) * (run ? 0.62 : 0.5) * (1 - 0.5 * c);
      const sp = Math.sin(st.phase);
      const breath = reducedMotion ? 0 : Math.sin(st.t * 1.7) * 0.012;
      // crouch: thighs forward, knees back, feet stay under the hips (equal segment lengths)
      const kneeC = 2.0 * c;
      legs[0].thigh.rotation.x = -a * sp - kneeC / 2;
      legs[1].thigh.rotation.x = a * sp - kneeC / 2;
      legs[0].knee.rotation.x = Math.max(0, a * 1.4 * Math.sin(st.phase + 1.6)) + kneeC;
      legs[1].knee.rotation.x = Math.max(0, a * 1.4 * Math.sin(st.phase + 1.6 + Math.PI)) + kneeC;
      hips.position.y = 0.92 * s * (1 - 0.47 * c) + Math.abs(sp) * 0.035 * a;
      hips.position.z = 0;
      spine.rotation.set(Math.min(0.22, v * 0.06) + 0.38 * c + breath, 0, 0);
      head.rotation.set(st.holding ? 0.38 : 0, st.npc && !reducedMotion ? Math.sin(st.t * 0.4) * 0.5 : 0, 0);
      // left arm swings, right arm holds the seeker in front of the chest
      L.sh.rotation.set(a * sp * 1.1 - 0.05, 0, 0.05);
      L.el.rotation.set(-0.25 - a * 0.4, 0, 0);
      if (st.holding) {
        R.sh.rotation.set(-0.55 - 0.45 * c + (reducedMotion ? 0 : Math.sin(st.phase * 2) * 0.025 * a), 0, 0.12);
        R.el.rotation.set(-1.05 + 0.3 * c, 0, 0);
      } else {
        R.sh.rotation.set(-a * sp * 1.1 - 0.05, 0, -0.05);
        R.el.rotation.set(-0.25 - a * 0.4, 0, 0);
      }
      // seated poses (students, SitWrite / SitNervous / SitCaught)
      if (st.seat) {
        st.seatT += dt;
        hips.position.y = 0.47;
        legs[0].thigh.rotation.x = legs[1].thigh.rotation.x = -Math.PI / 2;
        legs[0].knee.rotation.x = legs[1].knee.rotation.x = Math.PI / 2;
        const u = st.seatT;
        if (st.seat === 'caught') {
          const k = ease(u / 0.6);
          head.rotation.set(-0.15 * k, 0, 0);
          spine.rotation.x = -0.05 * k;
          L.sh.rotation.set(-0.9 * k, 0, 0.5 * k);
          R.sh.rotation.set(-0.9 * k, 0, -0.5 * k);
          L.el.rotation.x = R.el.rotation.x = -0.8 * k;
        } else {
          const nerv = st.seat === 'nervous';
          const glance = nerv && Math.sin(st.t * 0.9) > 0.6;
          head.rotation.set(nerv ? (glance ? 0.05 : 0.75) : 0.45 + Math.sin(st.t * 0.5) * 0.06, Math.sin(st.t * 0.3) * 0.1, 0);
          spine.rotation.x = 0.18;
          L.sh.rotation.set(-0.75, 0, 0.1);
          L.el.rotation.set(-0.9, 0, 0);
          R.sh.rotation.set(nerv ? -0.45 : -0.8, 0, -0.1);
          R.el.rotation.set(nerv ? -1.3 : -0.95 + (reducedMotion ? 0 : Math.sin(st.t * 7) * 0.05), 0, 0);
        }
      }
      // one-shot clips blended over the base pose
      if (st.one) {
        st.oneT += dt;
        const D = ONE[st.one];
        const u = st.oneT / D;
        const k = pulse(u, 0, 0.82);
        if (st.one === 'Mark') {
          spine.rotation.x += 0.45 * k;
          L.sh.rotation.x = -0.3 - 0.9 * k;
          L.el.rotation.x = -0.2;
        } else if (st.one === 'Celebrate') {
          L.sh.rotation.set(-2.7 * k, 0, 0.25 * k);
          L.el.rotation.x = -0.6 * k * (0.6 + 0.4 * Math.sin(st.oneT * 14));
          head.rotation.x = -0.35 * k;
        } else if (st.one === 'Wave') {
          L.sh.rotation.set(-2.6 * k, 0, 0.3 * k);
          L.el.rotation.set(-0.4 * k, 0, Math.sin(st.oneT * 12) * 0.5 * k);
          head.rotation.y = 0;
        } else if (st.one === 'Inspect') {
          spine.rotation.x += 0.95 * k;
          hips.position.y -= 0.18 * k;
          head.rotation.x = 0.2;
        } else if (st.one === 'Confirm') {
          L.sh.rotation.set(-1.3 * k, 0, 0);
          L.el.rotation.set(-0.3 * k, 0, 0);
          head.rotation.x = 0.38 + Math.sin(st.oneT * 6) * 0.15 * k;
        } else if (st.one === 'Wrong') {
          head.rotation.y = Math.sin(st.oneT * 11) * 0.35 * k;
          spine.rotation.x += 0.18 * k;
        }
        if (u >= 1) st.one = null;
      }
    },
    dispose() {
      root.traverse((o) => {
        if (o.isMesh && o.geometry) o.geometry.dispose();
      });
    },
  };
}

// students that need a full figure (only used when a GLB student is missing outside the instanced classroom)
function studentLike(id, reducedMotion) {
  const a = proceduralAvatar('amina', 'proctor', reducedMotion);
  return a;
}

// ------------------------------------------------------------------ props (assets/props: seeker, phone, marker_flag)
const propCache = new Map();
/** Load a prop GLB once; returns its scene (clone it per use) or null if the file is missing. */
export function loadProp(name) {
  if (!propCache.has(name))
    propCache.set(name, fetch(new URL('./assets/props/manifest.json', import.meta.url).href, {cache: 'no-cache'})
      .then((r) => (r.ok ? r.json() : {items: []}))
      .then((m) => ((m.items || []).some((it) => it.name === name) ? new GLTFLoader().loadAsync(new URL(`./assets/props/${name}.glb`, import.meta.url).href) : null))
      .then((g) => (g ? g.scene : null))
      .catch(() => null));
  return propCache.get(name);
}
