// Exam room B12 in 3D: open dollhouse view (front wall and ceiling removed), wooden floor, plastered walls, whiteboard,
// windows, 20 desks with chairs, the three seekers on the walls, the access point and projector, students (from the exam
// on), the bag with the phone, the proctor with the handheld S5. Overlays: fingerprint tiles under the desks, the
// phone's wavefronts on the floor, the links phone -> seekers. frame(sn, look) draws one frame from a snapshot.
import * as THREE from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {rng} from 'teardown-kit/util.js';
import {ROOM, TABLES} from './physics.js';

export const ACCENT = '#d62f6c';          // exam palette: magenta alerts, indigo UI
const INDIGO = '#4b3fe0';
const canvasTex = (w, h, draw, rep) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (rep) t.repeat.set(...rep);
  return t;
};
// world: x = room x, z = room y (front wall at z = 0), y up
const W = (x, y, h = 0) => new THREE.Vector3(x, h, y);

export async function createScene({canvas}) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true, preserveDrawingBuffer: true});
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#eceef5');
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.6;
  const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.05, 200);
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType, samples: 4}));
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new OutputPass());
  scene.add(new THREE.HemisphereLight('#ffffff', '#c9c2b8', 0.8));
  const sun = new THREE.DirectionalLight('#fff6ea', 2.2);
  sun.position.set(18, 14, 4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {left: -9, right: 9, top: 9, bottom: -9, near: 1, far: 50});
  sun.shadow.normalBias = 0.02;
  sun.target.position.set(5, 0, 4);
  scene.add(sun, sun.target);
  const R = rng(1208);

  // ------------------------------------------------------------ floor, walls, windows, whiteboard
  const wood = canvasTex(512, 512, (g, w, h) => {
    for (let y = 0; y < h; y += 32) {
      for (let x = -((y / 32) % 3) * 60; x < w; x += 180) {
        const v = 168 + R() * 30;
        g.fillStyle = `rgb(${v},${v * 0.78},${v * 0.55})`;
        g.fillRect(x, y, 178, 31);
        for (let k = 0; k < 6; k++) {
          g.fillStyle = 'rgba(90,60,30,.12)';
          g.fillRect(x, y + R() * 31, 178, 1);
        }
      }
    }
  }, [4, 4]);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(ROOM.W, ROOM.H), new THREE.MeshStandardMaterial({map: wood, roughness: 0.6}));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(ROOM.W / 2, 0, ROOM.H / 2);
  floor.receiveShadow = true;
  scene.add(floor);
  const outside = new THREE.Mesh(new THREE.PlaneGeometry(80, 80), new THREE.MeshStandardMaterial({color: '#d9dce6', roughness: 1}));
  outside.rotation.x = -Math.PI / 2;
  outside.position.set(5, -0.02, 4);
  outside.receiveShadow = true;
  scene.add(outside);
  const plaster = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#f1efe9';
    g.fillRect(0, 0, w, h);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(${R() < 0.5 ? '120,110,100' : '255,255,255'},.05)`;
      g.fillRect(R() * w, R() * h, 2, 2);
    }
    g.fillStyle = '#c9cfe0';
    g.fillRect(0, h - 26, w, 26);            // dado band
  }, [3, 1]);
  const wallMat = new THREE.MeshStandardMaterial({map: plaster, roughness: 0.95});
  const WH = 3.0;
  const wall = (x, z, w, d) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, WH, d), wallMat);
    m.position.set(x, WH / 2, z);
    m.castShadow = m.receiveShadow = true;
    scene.add(m);
    return m;
  };
  wall(ROOM.W / 2, ROOM.H + 0.1, ROOM.W + 0.4, 0.2);        // back wall
  wall(-0.1, ROOM.H / 2, 0.2, ROOM.H);                       // left wall
  // right wall with three windows
  const glass = new THREE.MeshStandardMaterial({color: '#bcd3ea', roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.55});
  for (let i = 0; i < 4; i++) wall(ROOM.W + 0.1, i * 2.2 + 0.4, 0.2, 0.8);
  for (let i = 0; i < 3; i++) {
    const z = 1.5 + i * 2.2;
    wall(ROOM.W + 0.1, z, 0.2, 1.4).scale.set(1, 0.3, 1);
    const top = wall(ROOM.W + 0.1, z, 0.2, 1.4);
    top.scale.set(1, 0.18, 1);
    top.position.y = WH - 0.27;
    const gl = new THREE.Mesh(new THREE.BoxGeometry(0.04, WH * 0.52, 1.4), glass);
    gl.position.set(ROOM.W + 0.1, WH * 0.45 + 0.3, z);
    scene.add(gl);
  }
  // front wall only as a low strip (cut away), whiteboard on a stand at the front
  const strip = new THREE.Mesh(new THREE.BoxGeometry(ROOM.W + 0.4, 0.25, 0.2), wallMat);
  strip.position.set(ROOM.W / 2, 0.125, -0.1);
  scene.add(strip);
  const board = new THREE.Mesh(new THREE.BoxGeometry(3.6, 1.2, 0.05), new THREE.MeshStandardMaterial({color: '#fbfbfd', roughness: 0.3, transparent: true}));
  board.position.set(ROOM.W / 2, 1.6, 0.25);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(3.7, 1.3, 0.04), new THREE.MeshStandardMaterial({color: '#8b93a8', transparent: true}));
  frame.position.set(ROOM.W / 2, 1.6, 0.23);
  scene.add(frame, board);
  // proctor's desk
  const deskMat = new THREE.MeshStandardMaterial({color: '#d8c3a0', roughness: 0.55});
  const legMat = new THREE.MeshStandardMaterial({color: '#4a5060', roughness: 0.4, metalness: 0.4});
  const pdesk = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.06, 0.7), deskMat);
  pdesk.position.set(7.4, 0.76, 0.9);
  pdesk.castShadow = true;
  scene.add(pdesk);

  // ------------------------------------------------------------ desks, chairs, students
  const deskGeo = new THREE.BoxGeometry(1.2, 0.05, 0.6);
  const legGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.74);
  const seatGeo = new THREE.BoxGeometry(0.42, 0.04, 0.42);
  const backGeo = new THREE.BoxGeometry(0.42, 0.4, 0.03);
  const chairMat = new THREE.MeshStandardMaterial({color: '#4b3fe0', roughness: 0.6});
  const students = [];
  const shirt = ['#5a6bb0', '#c45a5a', '#4f8f6a', '#c8a24a', '#7a5aa8', '#4a8fb0', '#b07a4a'];
  for (const t of TABLES) {
    const d = new THREE.Mesh(deskGeo, deskMat);
    d.position.copy(W(t.x, t.y, 0.75));
    d.castShadow = d.receiveShadow = true;
    scene.add(d);
    for (const [dx, dz] of [[-0.55, -0.25], [0.55, -0.25], [-0.55, 0.25], [0.55, 0.25]]) {
      const l = new THREE.Mesh(legGeo, legMat);
      l.position.copy(W(t.x + dx, t.y + dz, 0.37));
      scene.add(l);
    }
    const seat = new THREE.Mesh(seatGeo, chairMat);
    seat.position.copy(W(t.x, t.y + 0.55, 0.45));
    const back = new THREE.Mesh(backGeo, chairMat);
    back.position.copy(W(t.x, t.y + 0.76, 0.66));
    seat.castShadow = back.castShadow = true;
    scene.add(seat, back);
    // a seated student (hidden until the exam starts)
    const s = new THREE.Group();
    const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.32, 4, 10), new THREE.MeshStandardMaterial({color: shirt[t.i % shirt.length], roughness: 0.8}));
    body.position.y = 0.82;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), new THREE.MeshStandardMaterial({color: ['#c99b78', '#8d5a3c', '#e2b896', '#a8714f'][t.i % 4], roughness: 0.8}));
    head.position.y = 1.2;
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.115, 16, 10, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({color: '#2a211c', roughness: 0.9}));
    hair.position.y = 1.22;
    s.add(body, head, hair);
    s.position.copy(W(t.x, t.y + 0.52, 0));
    s.traverse((o) => o.isMesh && (o.castShadow = true));
    scene.add(s);
    students.push(s);
    // paper on the desk
    const paper = new THREE.Mesh(new THREE.PlaneGeometry(0.21, 0.29), new THREE.MeshStandardMaterial({color: '#ffffff'}));
    paper.rotation.x = -Math.PI / 2;
    paper.rotation.z = (R() - 0.5) * 0.3;
    paper.position.copy(W(t.x, t.y + 0.05, 0.776));
    scene.add(paper);
    students[students.length - 1].paper = paper;
  }
  // the bag at C4 with the phone inside
  const bag = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.3, 0.18), new THREE.MeshStandardMaterial({color: '#2f3a52', roughness: 0.85}));
  bag.castShadow = true;
  scene.add(bag);
  const phone = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.155, 0.012), new THREE.MeshBasicMaterial({color: '#9fd8ff', depthTest: false}));
  phone.renderOrder = 10;
  scene.add(phone);

  // ------------------------------------------------------------ seekers, AP, projector
  const seekerMat = new THREE.MeshStandardMaterial({color: '#f4f5fb', roughness: 0.4});
  const seekers = {};
  const addSeeker = (s) => {
    const g = new THREE.Group();
    const box = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.06), seekerMat);
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.018, 10, 8), new THREE.MeshBasicMaterial({color: INDIGO}));
    led.position.set(0.05, 0.02, 0.035);
    g.add(box, led);
    g.position.copy(W(s.x, s.y, 1.8));
    scene.add(g);
    seekers[s.id] = {g, led};
  };
  [{id: 1, x: 0.15, y: 0.3}, {id: 2, x: ROOM.W - 0.15, y: 0.3}, {id: 3, x: ROOM.W / 2, y: ROOM.H - 0.15}].forEach(addSeeker);
  const ap = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.22, 0.22), new THREE.MeshStandardMaterial({color: '#ffffff'}));
  ap.position.copy(W(9.95, 4.0, 2.5));
  const proj = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.12, 0.3), new THREE.MeshStandardMaterial({color: '#2d3340'}));
  proj.position.copy(W(5.0, 1.6, 2.7));
  const projRod = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.3), legMat);
  projRod.position.copy(W(5.0, 1.6, 2.9));
  scene.add(ap, proj, projRod);

  // ------------------------------------------------------------ proctor with the handheld
  const proctor = new THREE.Group();
  const pBody = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.55, 6, 12), new THREE.MeshStandardMaterial({color: '#2f3a52', roughness: 0.7}));
  pBody.position.y = 1.22;
  const pHead = new THREE.Mesh(new THREE.SphereGeometry(0.13, 18, 12), new THREE.MeshStandardMaterial({color: '#b98864'}));
  pHead.position.y = 1.78;
  const lanyard = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.09, 0.01), new THREE.MeshStandardMaterial({color: INDIGO}));
  lanyard.position.set(0.21, 1.25, 0);
  const legA = new THREE.Group();
  const legB = new THREE.Group();
  for (const [g, z] of [[legA, 0.1], [legB, -0.1]]) {
    const l = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.68, 4, 8), new THREE.MeshStandardMaterial({color: '#39424a'}));
    l.position.y = -0.42;
    g.add(l);
    g.position.set(0, 0.86, z);
  }
  const hand = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 0.1), new THREE.MeshStandardMaterial({color: '#2b3137'}));
  hand.position.set(0.32, 1.12, -0.18);
  const handLcd = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 0.05), new THREE.MeshBasicMaterial({color: '#8fd65a'}));
  handLcd.rotation.x = -Math.PI / 2;
  handLcd.position.set(0.32, 1.15, -0.18);
  proctor.add(pBody, pHead, lanyard, legA, legB, hand, handLcd);
  proctor.traverse((o) => o.isMesh && (o.castShadow = true));
  scene.add(proctor);

  // ------------------------------------------------------------ overlays: fingerprint tiles, wavefronts, links
  const tiles = TABLES.map((t) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.35), new THREE.MeshBasicMaterial({color: INDIGO, transparent: true, opacity: 0, depthWrite: false}));
    m.rotation.x = -Math.PI / 2;
    m.position.copy(W(t.x, t.y + 0.25, 0.012));
    scene.add(m);
    return m;
  });
  const ringGeo = new THREE.RingGeometry(0.97, 1, 96);
  const rings = Array.from({length: 12}, () => {
    const r = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({color: ACCENT, transparent: true, depthWrite: false, side: THREE.DoubleSide}));
    r.rotation.x = -Math.PI / 2;
    r.renderOrder = 6;
    scene.add(r);
    return r;
  });
  const linkGeo = new THREE.CylinderGeometry(1, 1, 1, 8, 1, true);
  const links = [1, 2, 3].map(() => {
    const m = new THREE.Mesh(linkGeo, new THREE.MeshBasicMaterial({color: ACCENT, transparent: true, depthTest: false}));
    m.renderOrder = 12;
    scene.add(m);
    return m;
  });
  const Yv = new THREE.Vector3(0, 1, 0);
  const seg = (m, A, B, r, o) => {
    const d = B.clone().sub(A);
    m.visible = o > 0.01;
    if (!m.visible) return;
    m.position.copy(A).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(Yv, d.clone().normalize());
    m.scale.set(r, d.length(), r);
    m.material.opacity = o;
  };

  const size = {w: 1600, h: 900};
  const v = new THREE.Vector3();
  const project = (p) => {
    v.copy(p).project(camera);
    return v.z < 1 && v.z > -1 ? [(v.x * 0.5 + 0.5) * size.w, (-v.y * 0.5 + 0.5) * size.h] : null;
  };
  const look = new THREE.Vector3();
  return {
    project, W,
    seekerPos: (id) => seekers[id].g.position.clone(),
    resize(w, h, pr) {
      size.w = w;
      size.h = h;
      renderer.setPixelRatio(pr);
      renderer.setSize(w, h, false);
      composer.setPixelRatio(pr);
      composer.setSize(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    },
    /** look: {t, students 0..1, tiles 0..1, waves 0..1, links 0..1, cam:{tx,ty,tz,az,el,d,ox,oy}} */
    frame(sn, o) {
      const t = o.t;
      students.forEach((s, i) => {
        const k = Math.min(1, Math.max(0, o.students * 1.4 - (i % 7) * 0.06));
        s.visible = k > 0.02;
        s.scale.setScalar(0.6 + 0.4 * k);
        s.paper.visible = o.students > 0.5;
      });
      // the bag and the phone
      const ph = sn.phone;
      bag.visible = o.students > 0.3;
      bag.position.copy(W(ph.x, ph.y, 0.15));
      phone.visible = bag.visible && ph.on;
      phone.position.copy(W(ph.x, ph.y, 0.32));
      // seekers blink when they hear a frame
      for (const id of [1, 2, 3]) seekers[id].led.material.color.set(sn.frames.some((f) => f.s === id) ? ACCENT : INDIGO);
      // proctor
      proctor.position.copy(W(sn.proctor.x, sn.proctor.y, 0));
      const hd = o.heading ?? -Math.PI / 2;
      proctor.rotation.y = hd;
      const sw = Math.sin(t * 7) * 0.4 * (sn.proctor.walk || 0);
      legA.rotation.z = sw;
      legB.rotation.z = -sw;
      // fingerprint / matching tiles
      tiles.forEach((m, i) => {
        let a = 0;
        let col = INDIGO;
        if (o.tilesMode === 'fp') a = sn.fp[i] ? 0.28 : 0;
        if (o.tilesMode === 'match' && sn.rank.length) {
          const r = sn.rank.findIndex((x) => x.t === i);
          const c = r >= 0 ? sn.rank[r].cost : 999;
          const best = sn.rank[0].cost;
          a = r === 0 ? 0.75 : Math.max(0, 0.55 - (c - best) / 120);
          col = r === 0 ? ACCENT : INDIGO;
        }
        if (o.tilesMode === 'cal' && sn.beaconTable === i) {
          a = 0.6;
          col = '#13875a';
        } else if (o.tilesMode === 'cal' && sn.fp[i]) a = 0.22;
        m.material.opacity = a * o.tiles;
        m.material.color.set(col);
      });
      // wavefronts from the phone on the floor
      const live = ph.on && o.waves > 0.01;
      rings.forEach((r, i) => {
        const te = (Math.floor(t / 0.5) - i) * 0.5;
        const age = t - te;
        const rad = 0.05 + age * 2.2;
        r.visible = live && age >= 0 && age < 5.5;
        if (!r.visible) return;
        r.position.copy(W(ph.x, ph.y, 0.03));
        r.scale.setScalar(rad);
        r.material.opacity = o.waves * Math.min(1, 0.9 / (0.5 + rad * rad * 0.08)) * (1 - age / 5.5);
      });
      // links phone -> each seeker that hears it
      const P = W(ph.x, ph.y, 0.32);
      links.forEach((m, q) => {
        const heard = sn.vec && sn.vec[q] > -127;
        seg(m, P, seekers[q + 1].g.position, 0.012, heard ? o.links : 0);
      });
      const C = o.cam;
      look.set(C.tx, C.ty, C.tz);
      camera.position.set(C.tx + C.d * Math.cos(C.el) * Math.cos(C.az), C.ty + C.d * Math.sin(C.el), C.tz + C.d * Math.cos(C.el) * Math.sin(C.az));
      camera.lookAt(look);
      // the whiteboard stand would hide the room when we look in from the front: fade it
      const fade = camera.position.z < 0.5 ? 0.12 : 1;
      board.material.opacity = frame.material.opacity = fade;
      board.castShadow = frame.castShadow = fade > 0.5;
      camera.setViewOffset(size.w, size.h, -(C.ox ?? 0), -(C.oy ?? 0), size.w, size.h);
      composer.render();
    },
  };
}
