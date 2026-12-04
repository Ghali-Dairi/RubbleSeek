// The site in 3D: a collapsed house (rubble pile) cut open to show the buried phone, the radio wavefronts it sends,
// the path the signal really takes (through the thinnest cover, then through the air) and the rescuer with the seeker.
// frame(sn, view) draws one frame from a pipeline snapshot; nothing here decides physics.
import * as THREE from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {BLE_PERIOD, LAMBDA, matByKey, PILE, pileTop, walkAt} from './physics.js';
import {rng} from 'teardown-kit/util.js';
import {createEnv} from './env.js';

export const ACCENT = '#e8590c';
const INK = '#1f2a33';
const WAVE_SPEED = 3.2;                 // m/s on screen (the real waves travel at 3e8 m/s)
const WAVE_LIFE = 5.2;

export async function createScene({canvas, capture}) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance'});
  renderer.localClippingEnabled = true;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.12;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(34, 16 / 9, 0.05, 200);
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType, samples: 4}));
  composer.addPass(new RenderPass(scene, camera));
  composer.addPass(new OutputPass());

  // ------------------------------------------------------------ light: image-based (env.js) + a warm late-afternoon sun
  scene.add(new THREE.HemisphereLight('#f4f7fb', '#a99a83', 0.75));
  const sun = new THREE.DirectionalLight('#ffe9cc', 2.4);
  sun.position.set(-9, 15, 11);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {left: -14, right: 14, top: 14, bottom: -14, near: 1, far: 60});
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.02;
  scene.add(sun);

  // ------------------------------------------------------------ the rubble pile: chunks inside a half-ellipsoid, cut open
  const cut = new THREE.Plane(new THREE.Vector3(0, 0, -1), 10);    // keeps z <= constant
  const env = await createEnv(scene, renderer, cut);
  const R = rng(20260908);
  const N = 520;
  const chunkGeo = new THREE.BoxGeometry(1, 1, 1);
  const chunkMat = new THREE.MeshStandardMaterial({map: env.diff, normalMap: env.norm, roughnessMap: env.rough, roughness: 1, metalness: 0, clippingPlanes: [cut], side: THREE.DoubleSide, clipShadows: true});
  const chunks = new THREE.InstancedMesh(chunkGeo, chunkMat, N);
  chunks.castShadow = chunks.receiveShadow = true;
  const shade = [];
  {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    let i = 0;
    while (i < N) {
      const x = (R() * 2 - 1) * PILE.rx;
      const z = (R() * 2 - 1) * PILE.rz;
      const top = pileTop(x, z);
      if (top <= 0.02) continue;
      const y = R() ** 0.7 * top;
      const s = 0.18 + R() * 0.42;
      e.set(R() * 3, R() * 3, R() * 3);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(s * (0.8 + R()), s * (0.35 + R() * 0.5), s * (0.7 + R() * 0.6)));
      chunks.setMatrixAt(i, m);
      shade.push(0.78 + R() * 0.32);
      i++;
    }
  }
  scene.add(chunks);
  // the cut face: the pile's cross-section, drawn as see-through rubble so the phone stays visible (x-ray)
  const capCanvas = document.createElement('canvas');
  capCanvas.width = 512;
  capCanvas.height = 256;
  const capTex = new THREE.CanvasTexture(capCanvas);
  capTex.colorSpace = THREE.SRGBColorSpace;
  const cap = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({map: capTex, transparent: true, depthWrite: false}));
  scene.add(cap);
  let capFor = '';
  const drawCap = (matKey) => {
    if (capFor === matKey) return;
    capFor = matKey;
    const g = capCanvas.getContext('2d');
    const col = matByKey[matKey].color;
    g.clearRect(0, 0, 512, 256);
    g.save();
    g.beginPath();
    g.ellipse(256, 256, 256, 256, 0, Math.PI, 0);
    g.clip();
    g.fillStyle = col + 'ea';
    g.fillRect(0, 0, 512, 256);
    const r2 = rng(7);
    for (let k = 0; k < 140; k++) {
      g.fillStyle = r2() < 0.5 ? 'rgba(0,0,0,.16)' : 'rgba(255,255,255,.18)';
      const w = 10 + r2() * 40;
      g.save();
      g.translate(r2() * 512, r2() * 256);
      g.rotate(r2() * 3);
      g.fillRect(-w / 2, -w / 4, w, w / 2);
      g.restore();
    }
    // voids: rubble is ~40 % air
    for (let k = 0; k < 60; k++) {
      g.fillStyle = 'rgba(40,32,25,.35)';
      g.beginPath();
      g.arc(r2() * 512, r2() * 256, 3 + r2() * 9, 0, 7);
      g.fill();
    }
    g.restore();
    g.strokeStyle = 'rgba(31,42,51,.55)';
    g.lineWidth = 3;
    g.beginPath();
    g.ellipse(256, 256, 254, 254, 0, Math.PI, 0);
    g.stroke();
    capTex.needsUpdate = true;
  };

  // ------------------------------------------------------------ the phone
  const phone = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.012, 0.155), new THREE.MeshStandardMaterial({color: '#1d232a', roughness: 0.4, depthTest: false}));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.066, 0.142), new THREE.MeshBasicMaterial({color: '#9fd8ff', depthTest: false}));
  screen.rotation.x = -Math.PI / 2;
  screen.position.y = 0.007;
  phone.add(body, screen);
  phone.rotation.set(0.25, 0.6, 0.15);
  phone.scale.setScalar(1.6);
  phone.renderOrder = 10;
  body.renderOrder = screen.renderOrder = 10;
  scene.add(phone);
  const halo = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), new THREE.MeshBasicMaterial({color: ACCENT, transparent: true, opacity: 0.25, depthTest: false}));
  halo.renderOrder = 9;
  scene.add(halo);

  // ------------------------------------------------------------ wavefronts: one ring per BLE advert, in the cut plane
  const RINGS = Math.ceil(WAVE_LIFE / BLE_PERIOD) + 2;
  const ringGeo = new THREE.RingGeometry(0.965, 1, 96, 1, Math.PI * 0, Math.PI);
  const rings = [];
  for (let i = 0; i < RINGS; i++) {
    const r = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({color: ACCENT, transparent: true, depthWrite: false, side: THREE.DoubleSide}));
    r.renderOrder = 8;
    scene.add(r);
    rings.push(r);
  }
  // wavelength marker: crest spacing lambda = 12.3 cm, shown in the close-up only
  const lam = new THREE.Group();
  for (let i = 0; i < 6; i++) {
    const r = new THREE.Mesh(new THREE.RingGeometry(LAMBDA * (i + 1) - 0.004, LAMBDA * (i + 1) + 0.004, 96), new THREE.MeshBasicMaterial({color: INK, transparent: true, depthTest: false}));
    r.renderOrder = 11;
    lam.add(r);
  }
  scene.add(lam);

  // ------------------------------------------------------------ the signal's path: phone -> exit point -> seeker
  const segGeo = new THREE.CylinderGeometry(1, 1, 1, 10, 1, true);
  const inSeg = new THREE.Mesh(segGeo, new THREE.MeshBasicMaterial({color: ACCENT, transparent: true, depthTest: false}));
  const airSeg = new THREE.Mesh(segGeo, new THREE.MeshBasicMaterial({color: '#2f6fa8', transparent: true, depthTest: false}));
  inSeg.renderOrder = airSeg.renderOrder = 12;
  scene.add(inSeg, airSeg);
  const exitDot = new THREE.Mesh(new THREE.SphereGeometry(0.055, 16, 12), new THREE.MeshBasicMaterial({color: ACCENT, depthTest: false}));
  exitDot.renderOrder = 13;
  scene.add(exitDot);
  const Y = new THREE.Vector3(0, 1, 0);
  const placeSeg = (m, a, b, r, o) => {
    const A = new THREE.Vector3(...a);
    const B = new THREE.Vector3(...b);
    const d = B.clone().sub(A);
    const L = d.length();
    m.visible = o > 0.01 && L > 0.01;
    if (!m.visible) return;
    m.position.copy(A).addScaledVector(d, 0.5);
    m.quaternion.setFromUnitVectors(Y, d.normalize());
    m.scale.set(r, L, r);
    m.material.opacity = o;
  };

  // ------------------------------------------------------------ the rescuer with the seeker
  const res = new THREE.Group();
  const vest = new THREE.MeshStandardMaterial({color: '#ff7a1a', roughness: 0.7});
  const dark = new THREE.MeshStandardMaterial({color: '#39424a', roughness: 0.8});
  const skin = new THREE.MeshStandardMaterial({color: '#c99b78', roughness: 0.8});
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.5, 6, 12), vest);
  torso.position.y = 1.2;
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.05, 16), new THREE.MeshStandardMaterial({color: '#f4f4f0', emissive: '#777', roughness: 0.3}));
  stripe.position.y = 1.18;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 20, 14), skin);
  head.position.y = 1.72;
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.145, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({color: '#ffd21a', roughness: 0.5}));
  helmet.position.y = 1.75;
  const legL = new THREE.Mesh(new THREE.CapsuleGeometry(0.08, 0.7, 4, 8), dark);
  const legR = legL.clone();
  const hipL = new THREE.Group();
  const hipR = new THREE.Group();
  hipL.position.set(0, 0.86, 0.1);
  hipR.position.set(0, 0.86, -0.1);
  legL.position.y = legR.position.y = -0.43;
  hipL.add(legL);
  hipR.add(legR);
  const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.42, 4, 8), vest);
  const shoulder = new THREE.Group();
  shoulder.position.set(0, 1.42, -0.2);
  arm.position.set(0.21, -0.02, 0);
  arm.rotation.z = Math.PI / 2 - 0.35;
  shoulder.add(arm);
  // the seeker box with its LCD (canvas texture, the firmware's two lines)
  const seeker = new THREE.Group();
  const box = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.06, 0.12), new THREE.MeshStandardMaterial({color: '#2b3137', roughness: 0.5}));
  const lcdCanvas = document.createElement('canvas');
  lcdCanvas.width = 256;
  lcdCanvas.height = 72;
  const lcdTex = new THREE.CanvasTexture(lcdCanvas);
  lcdTex.colorSpace = THREE.SRGBColorSpace;
  const lcd = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.045), new THREE.MeshBasicMaterial({map: lcdTex}));
  lcd.rotation.x = -Math.PI / 2 + 0.5;
  lcd.position.set(-0.01, 0.034, 0);
  lcd.rotation.order = 'YXZ';
  lcd.rotation.y = -Math.PI / 2;
  const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.12), dark);
  ant.position.set(0.08, 0.08, 0.04);
  seeker.add(box, lcd, ant);
  const pocket = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), new THREE.MeshBasicMaterial({color: '#2f6fa8'}));
  pocket.position.set(0.12, 0.98, 0.16);
  res.add(torso, stripe, head, helmet, hipL, hipR, shoulder, pocket);
  for (const o of [torso, head, helmet, legL, legR, arm, box]) o.castShadow = true;
  scene.add(res, seeker);
  let lcdKey = '';
  const drawLcd = (l1, l2) => {
    const key = l1 + l2;
    if (key === lcdKey) return;
    lcdKey = key;
    const g = lcdCanvas.getContext('2d');
    g.fillStyle = '#7fd34a';
    g.fillRect(0, 0, 256, 72);
    g.fillStyle = '#1c3310';
    g.font = '600 27px "JetBrains Mono", monospace';
    g.fillText(l1, 6, 30);
    g.fillText(l2, 6, 63);
    lcdTex.needsUpdate = true;
  };

  // ------------------------------------------------------------ camera rig
  const look = new THREE.Vector3();
  const size = {w: 1600, h: 900};
  const v = new THREE.Vector3();
  const project = (p) => {
    v.set(p[0], p[1], p[2]).project(camera);
    return v.z < 1 && v.z > -1 ? [(v.x * 0.5 + 0.5) * size.w, (-v.y * 0.5 + 0.5) * size.h] : null;
  };

  return {
    renderer, scene, camera, project,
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
    /**
     * sn: pipeline snapshot. look: {cam:{tx,ty,tz,az,el,d,ox}, cut 0..1, rays 0..1, lambda 0..1, t}
     */
    frame(sn, o) {
      const t = o.t;
      const mat = matByKey[sn.mat];
      env.update(t, sn.mat);
      // pile colour + cut
      const c = new THREE.Color(mat.color);
      const tmp = new THREE.Color();
      for (let i = 0; i < N; i++) chunks.setColorAt(i, tmp.copy(c).multiplyScalar(shade[i] * 1.45));
      chunks.instanceColor.needsUpdate = true;
      const cutZ = sn.P[2] + 0.04;
      cut.constant = 10 + (cutZ - 10) * o.cut;
      const zc = Math.min(Math.abs(cutZ), PILE.rz * 0.999);
      const k = Math.sqrt(1 - (zc / PILE.rz) ** 2);
      cap.visible = o.cut > 0.98;
      cap.position.set(0, (PILE.h * k) / 2, cutZ + 0.002);
      cap.scale.set(2 * PILE.rx * k, PILE.h * k, 1);
      cap.material.opacity = 0.9 * o.cut;
      drawCap(sn.mat);
      // phone + halo pulse on each advert
      phone.position.set(...sn.P);
      const ph = (t % BLE_PERIOD) / BLE_PERIOD;
      halo.position.set(...sn.P);
      halo.scale.setScalar(0.08 + 0.1 * (1 - ph));
      halo.material.opacity = 0.32 * (1 - ph);
      // wavefronts (rings in the cut plane): dimmer inside the rubble, fading with distance (1/r^2)
      const n0 = Math.floor(t / BLE_PERIOD);
      rings.forEach((r, i) => {
        const te = (n0 - i) * BLE_PERIOD;
        const age = t - te;
        const rad = age * WAVE_SPEED + 0.02;
        r.visible = age >= 0 && age < WAVE_LIFE && o.waves > 0.01;
        if (!r.visible) return;
        r.position.set(sn.P[0], sn.P[1], cutZ + 0.01);
        r.scale.setScalar(rad);
        r.rotation.set(0, 0, 0);
        const inPile = rad < 0.7 ? 0.6 : 1;
        r.material.opacity = o.waves * inPile * Math.min(1, 0.9 / (0.6 + rad * rad * 0.06)) * (1 - age / WAVE_LIFE);
      });
      lam.visible = o.lambda > 0.01;
      lam.position.set(sn.P[0], sn.P[1], cutZ + 0.02);
      lam.children.forEach((r) => (r.material.opacity = 0.8 * o.lambda));
      // signal path
      const E = sn.bud.exit;
      if (E) {
        placeSeg(inSeg, sn.P, E, 0.022, o.rays);
        placeSeg(airSeg, E, sn.S, 0.014, o.rays * 0.9);
        exitDot.visible = o.rays > 0.01;
        exitDot.position.set(...E);
      } else {
        placeSeg(inSeg, sn.P, sn.S, 0.022, o.rays);
        airSeg.visible = false;
        exitDot.visible = false;
      }
      // rescuer: walk pose from the distance walked
      const w = walkAt(sn.s);
      res.position.set(w.x, w.y, w.z);
      res.rotation.y = -w.head;
      const swing = Math.sin(sn.s * 3.4) * 0.45 * (o.walking ?? 1);
      hipL.rotation.z = swing;
      hipR.rotation.z = -swing;
      seeker.position.set(...sn.S);
      seeker.rotation.y = -w.head;
      drawLcd(...o.lcd);
      // camera
      const C = o.cam;
      look.set(C.tx, C.ty, C.tz);
      camera.position.set(C.tx + C.d * Math.cos(C.el) * Math.cos(C.az), C.ty + C.d * Math.sin(C.el), C.tz + C.d * Math.cos(C.el) * Math.sin(C.az));
      camera.lookAt(look);
      if (camera.fov !== (C.fov ?? 34)) {
        camera.fov = C.fov ?? 34;
        camera.updateProjectionMatrix();
      }
      // shift the image so the subject sits in the free space between the panels
      camera.setViewOffset(size.w, size.h, -(C.ox ?? 0), -(C.oy ?? 0), size.w, size.h);
      composer.render();
    },
  };
}
