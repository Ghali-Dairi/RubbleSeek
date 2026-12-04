// The exam room (game/DESIGN.md §2.2): 10 x 8 m classroom in soft daylight, 20 desks in 4 rows x 5 columns at the
// app/room.js grid positions, four corner seekers S1-S4, seated students, board, clock, door with the exam sign.
// Room coordinates (x along the board wall, y away from it) map to the world as wx = x - 5, wz = y - 4.
// Students are instanced (6 draw calls for all of them) and posed in code: write / nervous / caught / idle.
import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {defaultLayout} from './exam_model.js';

export const RW = 10;
export const RH = 8;
export const toWorld = (x, y) => [x - RW / 2, y - RH / 2];
export const toRoom = (wx, wz) => [wx + RW / 2, wz + RH / 2];

const canvasTex = (w, h, draw) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
};
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1e9) / 1e9;
  };
}
const M4 = (x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1));
const merged = (list) => {
  const gs = list.map(([g, m]) => {
    const q = g.index ? g.toNonIndexed() : g.clone();
    if (m) q.applyMatrix4(m);
    q.deleteAttribute('uv');
    return q;
  });
  const out = mergeGeometries(gs);
  gs.forEach((g) => g.dispose());
  return out;
};

export function buildClassroom({quality, reducedMotion}) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#dfe5ee');
  const disp = [];
  const keep = (x) => (disp.push(x), x);
  const layout = defaultLayout();
  const R = rng(1212);

  // ------------------------------------------------------------ light: daylight through the left windows
  scene.add(new THREE.HemisphereLight('#f5f7ff', '#b9a98c', 1.35));
  const sun = new THREE.DirectionalLight('#fff3df', 2.6);
  sun.position.set(-14, 9, -3);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(quality.shadowMap, quality.shadowMap);
  Object.assign(sun.shadow.camera, {left: -7, right: 7, top: 6, bottom: -6, near: 2, far: 30});
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  scene.add(sun, sun.target);
  const fill = new THREE.DirectionalLight('#dfe8ff', 0.5);
  fill.position.set(6, 6, 6);
  scene.add(fill);

  // ------------------------------------------------------------ floor, ceiling, walls with windows
  const floorTex = keep(canvasTex(512, 512, (g, w) => {
    g.fillStyle = '#c9c4b8';
    g.fillRect(0, 0, w, w);
    const r = rng(3);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      g.fillStyle = `hsl(40, 9%, ${70 + r() * 7}%)`;
      g.fillRect(i * 128 + 1, j * 128 + 1, 126, 126);
    }
    for (let i = 0; i < 2500; i++) {
      g.fillStyle = `rgba(${r() < 0.5 ? '90,80,70' : '255,255,255'},${0.04 + r() * 0.05})`;
      g.fillRect(r() * w, r() * w, 2, 2);
    }
  }));
  floorTex.wrapS = floorTex.wrapT = THREE.RepeatWrapping;
  floorTex.repeat.set(RW / 2, RH / 2);
  const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(RW + 6, RH)), keep(new THREE.MeshStandardMaterial({map: floorTex, roughness: 0.55, metalness: 0})));
  floor.rotation.x = -Math.PI / 2;
  floor.position.x = 3;
  floor.receiveShadow = true;
  scene.add(floor);
  const ceil = new THREE.Mesh(keep(new THREE.PlaneGeometry(RW, RH)), keep(new THREE.MeshStandardMaterial({color: '#f1f2f4', roughness: 0.9})));
  ceil.rotation.x = Math.PI / 2;
  ceil.position.y = 3.0;
  scene.add(ceil);
  const panelMat = keep(new THREE.MeshBasicMaterial({color: '#ffffff', toneMapped: false}));
  const panelGeo = keep(new THREE.PlaneGeometry(1.2, 0.6).rotateX(Math.PI / 2));
  for (const x of [-3, 0, 3]) for (const z of [-2, 1.5]) {
    const p = new THREE.Mesh(panelGeo, panelMat);
    p.position.set(x, 2.99, z);
    scene.add(p);
  }
  const wallMat = keep(new THREE.MeshStandardMaterial({color: '#eceae4', roughness: 0.95}));
  const trimMat = keep(new THREE.MeshStandardMaterial({color: '#8d97a8', roughness: 0.7}));
  const box = (w, h, d, x, y, z, m = wallMat) => {
    const b = new THREE.Mesh(keep(new THREE.BoxGeometry(w, h, d)), m);
    b.position.set(x, y, z);
    b.receiveShadow = true;
    scene.add(b);
    return b;
  };
  const T = 0.2;
  const HW = RW / 2;
  const HD = RH / 2;
  box(RW + 2 * T, 3, T, 0, 1.5, -HD - T / 2);            // board wall
  box(RW + 2 * T, 3, T, 0, 1.5, HD + T / 2);             // back wall
  // right wall with the door (corridor side)
  box(T, 3, RH - 1.4, HW + T / 2, 1.5, -0.7);
  box(T, 0.8, 1.4, HW + T / 2, 2.6, HD - 0.7);
  const door = box(0.06, 2.2, 1.0, HW + 0.01, 1.1, HD - 0.75, keep(new THREE.MeshStandardMaterial({color: '#7b5a3f', roughness: 0.6})));
  door.castShadow = false;
  // left wall: windows (sill 0.9 m, head 2.5 m) with piers between them
  box(T, 0.9, RH, -HW - T / 2, 0.45, 0);
  box(T, 0.5, RH, -HW - T / 2, 2.75, 0);
  const winZ = [-2.6, 0, 2.6];
  for (const [a, b] of [[-HD, -3.6], [-1.6, -1.0], [1.0, 1.6], [3.6, HD]]) box(T, 1.6, b - a, -HW - T / 2, 1.7, (a + b) / 2);
  const skyTex = keep(canvasTex(64, 128, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#cfe4ff');
    gr.addColorStop(0.7, '#f6fbff');
    gr.addColorStop(1, '#e8efe0');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  }));
  const paneMat = keep(new THREE.MeshBasicMaterial({map: skyTex, toneMapped: false}));
  for (const z of winZ) {
    const pane = new THREE.Mesh(keep(new THREE.PlaneGeometry(2.0, 1.6)), paneMat);
    pane.rotation.y = Math.PI / 2;
    pane.position.set(-HW - 0.12, 1.7, z);
    scene.add(pane);
    box(0.08, 0.06, 2.0, -HW + 0.02, 0.92, z, trimMat);
    box(0.06, 1.6, 0.05, -HW, 1.7, z, trimMat);
  }
  // soft light shafts on the floor from the windows (cheap additive cards)
  const shaftTex = keep(canvasTex(64, 64, (g, w) => {
    const gr = g.createLinearGradient(0, 0, w, 0);
    gr.addColorStop(0, 'rgba(255,246,225,0.55)');
    gr.addColorStop(1, 'rgba(255,246,225,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, w);
  }));
  const shaftMat = keep(new THREE.MeshBasicMaterial({map: shaftTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, opacity: 0.35}));
  for (const z of winZ) {
    const s = new THREE.Mesh(keep(new THREE.PlaneGeometry(3.6, 1.9)), shaftMat);
    s.rotation.x = -Math.PI / 2;
    s.position.set(-HW + 1.8, 0.012, z + 0.2);
    scene.add(s);
  }

  // ------------------------------------------------------------ board, clock, sign, teacher's desk, projector, access point
  const boardTex = keep(canvasTex(1024, 384, (g, w, h) => {
    g.fillStyle = '#fbfcfd';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#1f2a6b';
    g.font = '700 64px "Bricolage Grotesque", "Arial Narrow", sans-serif';
    g.fillText('EXAM · Physics 2', 40, 100);
    g.font = '500 40px "IBM Plex Sans", Arial, sans-serif';
    g.fillStyle = '#3a3f5c';
    g.fillText('10:00 – 12:00   ·   Room B12', 40, 170);
    g.fillStyle = '#c0244f';
    g.fillText('Phones OFF and in your bag', 40, 250);
    g.fillStyle = '#5d6283';
    g.font = '400 30px "IBM Plex Sans", Arial, sans-serif';
    g.fillText('Radio monitoring in this room (see notice on the door)', 40, 320);
  }));
  const board = new THREE.Mesh(keep(new THREE.PlaneGeometry(3.4, 1.27)), keep(new THREE.MeshStandardMaterial({map: boardTex, roughness: 0.35})));
  board.position.set(0.4, 1.55, -HD + 0.04);
  scene.add(board);
  box(3.5, 1.37, 0.03, 0.4, 1.55, -HD + 0.005, trimMat);
  const clockC = document.createElement('canvas');
  clockC.width = clockC.height = 128;
  const clockTex = keep(new THREE.CanvasTexture(clockC));
  clockTex.colorSpace = THREE.SRGBColorSpace;
  const clock = new THREE.Mesh(keep(new THREE.CircleGeometry(0.22, 32)), keep(new THREE.MeshBasicMaterial({map: clockTex})));
  clock.position.set(-3.2, 2.35, -HD + 0.03);
  scene.add(clock);
  let clockKey = '';
  const drawClock = (min) => {
    const key = Math.floor(min);
    if (key === clockKey) return;
    clockKey = key;
    const g = clockC.getContext('2d');
    g.fillStyle = '#ffffff';
    g.beginPath();
    g.arc(64, 64, 62, 0, 7);
    g.fill();
    g.strokeStyle = '#2b2f45';
    g.lineWidth = 5;
    g.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.fillStyle = '#2b2f45';
      g.fillRect(64 + Math.sin(a) * 50 - 2, 64 - Math.cos(a) * 50 - 2, 4, 4);
    }
    const hand = (a, l, wd) => {
      g.lineWidth = wd;
      g.beginPath();
      g.moveTo(64, 64);
      g.lineTo(64 + Math.sin(a) * l, 64 - Math.cos(a) * l);
      g.stroke();
    };
    const total = 10 * 60 + min;                 // the exam started at 10:00
    hand(((total / 60) % 12) / 12 * Math.PI * 2, 30, 6);
    hand((total % 60) / 60 * Math.PI * 2, 46, 4);
    clockTex.needsUpdate = true;
  };
  drawClock(0);
  const signTex = keep(canvasTex(256, 160, (g, w, h) => {
    g.fillStyle = '#4b3fe0';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#ffffff';
    g.font = '800 40px "Bricolage Grotesque", Arial, sans-serif';
    g.fillText('EXAM IN', 22, 58);
    g.fillText('PROGRESS', 22, 104);
    g.font = '500 20px "IBM Plex Sans", Arial, sans-serif';
    g.fillText('Quiet please · radio check', 22, 140);
  }));
  const sign = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.55, 0.34)), keep(new THREE.MeshBasicMaterial({map: signTex})));
  sign.rotation.y = -Math.PI / 2;
  sign.position.set(HW - 0.03, 1.65, HD - 0.75);
  scene.add(sign);
  const deskMat = keep(new THREE.MeshStandardMaterial({color: '#d8c3a2', roughness: 0.6}));
  const metalMat = keep(new THREE.MeshStandardMaterial({color: '#5d6473', roughness: 0.4, metalness: 0.6}));
  box(1.8, 0.05, 0.8, -3.0, 0.76, -HD + 1.0, deskMat).castShadow = true;
  box(1.7, 0.7, 0.04, -3.0, 0.38, -HD + 0.65, metalMat);
  const projector = box(0.35, 0.12, 0.3, 0, 2.85, -1.5, keep(new THREE.MeshStandardMaterial({color: '#e7e8ec', roughness: 0.5})));
  void projector;
  box(0.25, 0.05, 0.18, 4.6, 2.6, -1.2, keep(new THREE.MeshStandardMaterial({color: '#f7f7f7', roughness: 0.5})));

  // ------------------------------------------------------------ desks + chairs (instanced, merged geometry)
  const deskGeo = keep(merged([
    [new THREE.BoxGeometry(1.2, 0.035, 0.6), M4(0, 0.74, 0)],
    [new THREE.BoxGeometry(0.035, 0.72, 0.035), M4(-0.56, 0.36, -0.26)], [new THREE.BoxGeometry(0.035, 0.72, 0.035), M4(0.56, 0.36, -0.26)],
    [new THREE.BoxGeometry(0.035, 0.72, 0.035), M4(-0.56, 0.36, 0.26)], [new THREE.BoxGeometry(0.035, 0.72, 0.035), M4(0.56, 0.36, 0.26)],
    [new THREE.BoxGeometry(1.1, 0.25, 0.02), M4(0, 0.58, -0.28)],
  ]));
  const chairGeo = keep(merged([
    [new THREE.BoxGeometry(0.44, 0.03, 0.42), M4(0, 0.45, 0)],
    [new THREE.BoxGeometry(0.44, 0.36, 0.03), M4(0, 0.66, 0.2, -0.08)],
    [new THREE.CylinderGeometry(0.014, 0.014, 0.45, 6), M4(-0.19, 0.225, -0.18)], [new THREE.CylinderGeometry(0.014, 0.014, 0.45, 6), M4(0.19, 0.225, -0.18)],
    [new THREE.CylinderGeometry(0.014, 0.014, 0.45, 6), M4(-0.19, 0.225, 0.18)], [new THREE.CylinderGeometry(0.014, 0.014, 0.45, 6), M4(0.19, 0.225, 0.18)],
  ]));
  const desks = new THREE.InstancedMesh(deskGeo, deskMat, layout.tables.length);
  const chairs = new THREE.InstancedMesh(chairGeo, keep(new THREE.MeshStandardMaterial({color: '#3e4a6b', roughness: 0.6})), layout.tables.length);
  const papers = new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(0.21, 0.297).rotateX(-Math.PI / 2)), keep(new THREE.MeshStandardMaterial({color: '#fbfbf7', roughness: 0.9})), layout.tables.length);
  const tm = new THREE.Matrix4();
  const seats = [];
  layout.tables.forEach((t, i) => {
    const [x, z] = toWorld(t.x, t.y);
    tm.makeTranslation(x, 0, z);
    desks.setMatrixAt(i, tm);
    tm.makeTranslation(x, 0, z + 0.48);
    chairs.setMatrixAt(i, tm);
    tm.compose(new THREE.Vector3(x + (R() - 0.5) * 0.2, 0.76, z + 0.05), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, (R() - 0.5) * 0.4, 0)), new THREE.Vector3(1, 1, 1));
    papers.setMatrixAt(i, tm);
    seats.push({t, x, z: z + 0.48});
  });
  for (const m of [desks, chairs, papers]) {
    m.castShadow = m !== papers;
    m.receiveShadow = true;
    scene.add(m);
  }

  // ------------------------------------------------------------ corner seekers S1-S4 (box + LED), movable when re-laid out
  const seekerGeo = keep(new THREE.BoxGeometry(0.14, 0.05, 0.09));
  const seekerMat = keep(new THREE.MeshStandardMaterial({color: '#262c31', roughness: 0.45}));
  const ledGeo = keep(new THREE.SphereGeometry(0.018, 8, 6));
  const seekers = layout.seekers.map((s) => {
    const g = new THREE.Group();
    const b = new THREE.Mesh(seekerGeo, seekerMat);
    b.castShadow = true;
    const ledMat = keep(new THREE.MeshBasicMaterial({color: '#13d68a', toneMapped: false}));
    const led = new THREE.Mesh(ledGeo, ledMat);
    led.position.set(0, 0.035, 0.03);
    const shelf = new THREE.Mesh(keep(new THREE.BoxGeometry(0.2, 0.02, 0.14)), trimMat);
    shelf.position.y = -0.035;
    const lab = canvasTex(64, 32, (g2) => {
      g2.fillStyle = '#4b3fe0';
      g2.fillRect(0, 0, 64, 32);
      g2.fillStyle = '#fff';
      g2.font = '700 22px Arial';
      g2.fillText('S' + s.id, 16, 24);
    });
    keep(lab);
    const tag = new THREE.Sprite(keep(new THREE.SpriteMaterial({map: lab, depthTest: true})));
    tag.scale.set(0.22, 0.11, 1);
    tag.position.y = 0.16;
    g.add(b, led, shelf, tag);
    const [x, z] = toWorld(s.x, s.y);
    g.position.set(x, 1.1, z);
    scene.add(g);
    return {id: s.id, g, led, ledMat, alive: true, to: null};
  });

  // ------------------------------------------------------------ students (instanced parts, posed per seat)
  const LOOK = [
    {shirt: '#3f6fb5', pants: '#2a2f3a', hair: '#1d1612', skin: '#c49a78', scarf: false},
    {shirt: '#b5473f', pants: '#30343c', hair: '#2a1c14', skin: '#9c6b4e', scarf: false},
    {shirt: '#e8e3d6', pants: '#3a4150', hair: '#4a2f22', skin: '#d2a586', scarf: true},
    {shirt: '#4f8a5b', pants: '#262a31', hair: '#120e0c', skin: '#b98a6a', scarf: false},
  ];
  const mat = keep(new THREE.MeshStandardMaterial({roughness: 0.8}));
  const parts = {
    legs: keep(merged([
      [new THREE.CapsuleGeometry(0.07, 0.36, 3, 8), M4(-0.09, 0.47, 0.2, Math.PI / 2)], [new THREE.CapsuleGeometry(0.07, 0.36, 3, 8), M4(0.09, 0.47, 0.2, Math.PI / 2)],
      [new THREE.CapsuleGeometry(0.06, 0.34, 3, 8), M4(-0.09, 0.24, 0.42)], [new THREE.CapsuleGeometry(0.06, 0.34, 3, 8), M4(0.09, 0.24, 0.42)],
      [new THREE.BoxGeometry(0.11, 0.07, 0.22), M4(-0.09, 0.04, 0.47)], [new THREE.BoxGeometry(0.11, 0.07, 0.22), M4(0.09, 0.04, 0.47)],
    ])),
    torso: keep(merged([[new THREE.CapsuleGeometry(0.16, 0.3, 4, 10), M4(0, 0.27, 0)]])),
    head: keep(merged([[new THREE.SphereGeometry(0.105, 12, 10), M4(0, 0.13, 0)], [new THREE.CylinderGeometry(0.045, 0.05, 0.08, 8), M4(0, 0.03, 0)]])),
    hair: keep(merged([[new THREE.SphereGeometry(0.113, 12, 8, 0, Math.PI * 2, 0, Math.PI / 1.9), M4(0, 0.15, -0.012, -0.25)]])),
    armL: keep(merged([[new THREE.CapsuleGeometry(0.05, 0.22, 3, 8), M4(0, -0.13, 0)], [new THREE.CapsuleGeometry(0.045, 0.2, 3, 8), M4(0, -0.37, 0.07, Math.PI / 2 + 0.95)]])),
    armR: null,
  };
  parts.armR = parts.armL;
  const N = seats.length;
  const IM = {};
  for (const k of ['legs', 'torso', 'head', 'hair', 'armL', 'armR']) {
    IM[k] = new THREE.InstancedMesh(parts[k], mat, N);
    IM[k].castShadow = k !== 'hair';
    IM[k].frustumCulled = false;
    scene.add(IM[k]);
  }
  const studs = seats.map((s, i) => {
    const look = LOOK[Math.floor(R() * LOOK.length)];
    const col = (c) => new THREE.Color(c).multiplyScalar(0.85 + R() * 0.3);
    IM.legs.setColorAt(i, col(look.pants));
    IM.torso.setColorAt(i, col(look.shirt));
    IM.armL.setColorAt(i, col(look.shirt));
    IM.armR.setColorAt(i, col(look.shirt));
    IM.head.setColorAt(i, col(look.skin));
    IM.hair.setColorAt(i, col(look.scarf ? '#5b3f6b' : look.hair));
    return {seat: s, pose: 'write', present: true, show: 0, ph: R() * 10, sp: 0.7 + R() * 0.6, poseT: 0};
  });
  for (const k in IM) if (IM[k].instanceColor) IM[k].instanceColor.needsUpdate = true;
  const base = new THREE.Matrix4();
  const loc = new THREE.Matrix4();
  const out = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const v = new THREE.Vector3();
  const sc = new THREE.Vector3();
  const one = new THREE.Vector3(1, 1, 1);
  const facing = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);   // students face the board (-z)
  const setPart = (k, i, x, y, z, rx, ry, rz) => {
    e.set(rx, ry, rz);
    q.setFromEuler(e);
    v.set(x, y, z);
    loc.compose(v, q, one);
    out.multiplyMatrices(base, loc);
    IM[k].setMatrixAt(i, out);
  };
  let poseAcc = 0;
  function poseStudents(t) {
    studs.forEach((s, i) => {
      const k = s.present ? Math.min(1, s.show) : 0;
      // pop in: a small scale from the seat so the room fills smoothly
      const ks = k < 1 ? 0.0001 + (1 - (1 - k) ** 3) : 1;
      base.compose(v.set(s.seat.x, 0, s.seat.z), facing, sc.set(ks, ks, ks));
      const tt = t * s.sp + s.ph;
      let hx = 0.38 + Math.sin(tt * 0.5) * 0.06;
      let hy = Math.sin(tt * 0.31) * 0.12;
      let la = -0.95;
      let ra = -0.85 + (reducedMotion ? 0 : Math.sin(tt * 6.5) * 0.06);
      let lz = 0.08;
      let rz = -0.08;
      let lean = 0.2;
      if (s.pose === 'nervous') {
        const glance = Math.sin(tt * 0.9) > 0.55;
        hx = glance ? 0.0 : 0.78;
        hy = glance ? Math.sin(tt * 3) * 0.3 : 0;
        ra = -0.35;
        rz = -0.05;
      } else if (s.pose === 'idle') {
        hx = 0.1 + Math.sin(tt * 0.4) * 0.1;
        hy = Math.sin(tt * 0.25) * 0.35;
        ra = -0.6;
        lean = 0.05;
      } else if (s.pose === 'caught') {
        const u = Math.min(1, s.poseT / 0.6);
        hx = -0.15 * u;
        hy = 0;
        la = -0.6 - 0.6 * u;
        ra = -0.6 - 0.6 * u;
        lz = 0.08 + 0.55 * u;
        rz = -0.08 - 0.55 * u;
        lean = 0.2 - 0.25 * u;
      } else if (s.pose === 'surprised') {
        const u = Math.min(1, s.poseT / 0.4) * (s.poseT < 2.5 ? 1 : Math.max(0, 1 - (s.poseT - 2.5)));
        hx = 0.38 - 0.6 * u;
        hy = 0;
        lean = 0.2 - 0.25 * u;
        if (s.poseT > 3.6) s.pose = 'write';
      }
      setPart('legs', i, 0, 0, 0, 0, 0, 0);
      setPart('torso', i, 0, 0.47, 0, lean, 0, 0);
      const ny = 0.47 + 0.52 * Math.cos(lean);
      const nz = 0.52 * Math.sin(lean);
      setPart('head', i, 0, ny, nz, hx, hy, 0);
      setPart('hair', i, 0, ny, nz, hx, hy, 0);
      setPart('armL', i, 0.2, ny - 0.08, nz + 0.02, la, 0, lz);
      setPart('armR', i, -0.2, ny - 0.08, nz + 0.02, ra, 0, rz);
    });
    for (const k in IM) IM[k].instanceMatrix.needsUpdate = true;
  }
  poseStudents(0);

  // ------------------------------------------------------------ props revealed at a desk (phone, smartwatch)
  const revealed = [];
  let phoneModel = null;
  function reveal(label, kind) {
    const s = seats.find((q2) => q2.t.label === label);
    if (!s) return;
    const g = new THREE.Group();
    if (kind !== 'watch' && phoneModel) {
      const p = phoneModel.clone(true);
      p.rotation.x = -Math.PI / 2;                  // the asset's screen normal is +Z: lay it screen up
      g.add(p);
      g.position.set(s.x + 0.25, 0.775, s.z - 0.5);
      g.rotation.y = 0.4;
      g.scale.setScalar(1.6);
      g.userData.t = 0;
      scene.add(g);
      revealed.push(g);
      return;
    }
    const bodyM = keep(new THREE.MeshStandardMaterial({color: '#1d232a', roughness: 0.35}));
    const scrM = keep(new THREE.MeshBasicMaterial({color: kind === 'watch' ? '#7fd1ff' : '#9fd8ff', toneMapped: false}));
    if (kind === 'watch') {
      const b = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.022, 0.022, 0.012, 16)), bodyM);
      const sc2 = new THREE.Mesh(keep(new THREE.CircleGeometry(0.018, 16).rotateX(-Math.PI / 2)), scrM);
      sc2.position.y = 0.007;
      const strap = new THREE.Mesh(keep(new THREE.BoxGeometry(0.02, 0.004, 0.11)), bodyM);
      g.add(b, sc2, strap);
    } else {
      const b = new THREE.Mesh(keep(new THREE.BoxGeometry(0.075, 0.01, 0.155)), bodyM);
      const sc2 = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.066, 0.142).rotateX(-Math.PI / 2)), scrM);
      sc2.position.y = 0.006;
      g.add(b, sc2);
    }
    g.position.set(s.x + 0.25, 0.775, s.z - 0.5);
    g.rotation.y = 0.4;
    g.scale.setScalar(1.6);
    g.userData.t = 0;
    scene.add(g);
    revealed.push(g);
  }

  // ------------------------------------------------------------ colliders: desks with their chairs, teacher desk
  const colliders = seats.map((s) => ({x: s.x, z: s.z - 0.22, hx: 0.64, hz: 0.55}));
  colliders.push({x: -3.0, z: -HD + 0.9, hx: 0.95, hz: 0.45});

  // GLB students (assets/avatars/student_a|b.glb with SitWrite / SitNervous / SitCaught) replace the instanced ones
  let glbStuds = null;
  async function useStudents(make) {
    const list = [];
    for (let i = 0; i < studs.length; i++) {
      const a = await make(i % 2 ? 'student_b' : 'student_a');
      if (!a || a.kind !== 'glb') return false;
      list.push(a);
    }
    glbStuds = list;
    list.forEach((a, i) => {
      const s = studs[i];
      a.root.position.set(s.seat.x, 0, s.seat.z);
      a.root.rotation.y = Math.PI;
      a.root.visible = false;
      a.pose(s.pose === 'nervous' ? 'nervous' : 'write');
      scene.add(a.root);
    });
    for (const k in IM) IM[k].visible = false;
    return true;
  }
  let t = 0;
  return {
    scene, sun, layout, seats, studs, seekers, colliders, reveal, useStudents,
    setPhoneModel(m) {
      phoneModel = m || null;
    },
    bounds: {minX: -HW + 0.3, maxX: HW - 0.3, minZ: -HD + 0.3, maxZ: HD - 0.3},
    setStudent(label, pose) {
      const s = studs.find((q2) => q2.seat.t.label === label);
      if (s) {
        s.pose = pose;
        s.poseT = 0;
        if (glbStuds) glbStuds[studs.indexOf(s)].pose(pose);
      }
    },
    setPresent(fn) {
      studs.forEach((s) => (s.present = fn(s.seat.t.label)));
    },
    seatStudents(on) {
      studs.forEach((s, i) => (s.show = on ? -i * 0.04 : 0));
      studs.forEach((s) => (s.seated = on));
    },
    /** hide a row of desks (and its students) so the avatar turntable can stand there */
    setRowVisible(row, on) {
      const m = new THREE.Matrix4();
      layout.tables.forEach((t, i) => {
        if (t.label[0] !== row) return;
        const [x, z] = toWorld(t.x, t.y);
        const k = on ? 1 : 0.0001;
        desks.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0, z), new THREE.Quaternion(), new THREE.Vector3(k, k, k)));
        chairs.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0, z + 0.48), new THREE.Quaternion(), new THREE.Vector3(k, k, k)));
        papers.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0.76, z + 0.05), new THREE.Quaternion(), new THREE.Vector3(k, k, k)));
      });
      for (const q2 of [desks, chairs, papers]) q2.instanceMatrix.needsUpdate = true;
    },
    seekerAlive(id, alive) {
      const k = seekers.find((s) => s.id === id);
      if (!k) return;
      k.alive = alive;
      k.ledMat.color.set(alive ? '#13d68a' : '#d62f6c');
    },
    moveSeeker(id, x, y) {
      const k = seekers.find((s) => s.id === id);
      if (k) k.to = toWorld(x, y);
    },
    update(dt, examMin) {
      t += dt;
      for (const s of studs) {
        if (s.seated && s.show < 1) s.show += dt * 1.6;
        s.poseT += dt;
      }
      poseAcc += dt;
      if (glbStuds) {
        glbStuds.forEach((a, i) => {
          const s = studs[i];
          const k = s.present && s.seated ? Math.max(0, Math.min(1, s.show)) : 0;
          a.root.visible = k > 0.01;
          if (!a.root.visible) return;
          a.root.scale.setScalar(0.0001 + (1 - (1 - k) ** 3));
          a.update(dt);
        });
      } else if (poseAcc > 1 / 30) {
        poseAcc = 0;
        poseStudents(t);
      }
      for (const k of seekers) {
        k.led.visible = k.alive ? Math.floor(t * 2 + k.id) % 4 !== 0 : Math.floor(t * 3) % 2 === 0;
        if (k.to) {
          k.g.position.x += (k.to[0] - k.g.position.x) * Math.min(1, dt * 1.5);
          k.g.position.z += (k.to[1] - k.g.position.z) * Math.min(1, dt * 1.5);
        }
      }
      for (const g of revealed) {
        g.userData.t += dt;
        g.position.y = 0.775 + Math.max(0, 0.25 - g.userData.t * 0.5) + (reducedMotion ? 0 : Math.sin(t * 3) * 0.004);
      }
      drawClock(examMin);
    },
    dispose() {
      scene.traverse((o) => {
        if (o.geometry) o.geometry.dispose();
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
      });
      for (const d of disp) d.dispose && d.dispose();
    },
  };
}
