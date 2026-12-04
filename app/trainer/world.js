// Field Trainer 3D world: a collapsed-building site at dusk / night. Ideas borrowed from explainer/shared/env.js and
// scene.js (rubble chunks inside a half-ellipsoid, earth-brick walls, dust), rebuilt for a game: instanced rubble,
// one shadow-casting light, work lights with fake volumetric cones, a head torch, bloom on emissive things only.
// Nothing here decides physics: piles come from levels.js/physics.js and the trainer feeds poses in.
import * as THREE from 'three';
import {EffectComposer} from 'three/addons/postprocessing/EffectComposer.js';
import {RenderPass} from 'three/addons/postprocessing/RenderPass.js';
import {UnrealBloomPass} from 'three/addons/postprocessing/UnrealBloomPass.js';
import {OutputPass} from 'three/addons/postprocessing/OutputPass.js';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {makePile} from './physics.js';
import {SITE} from './levels.js';
import {buildSiteKit, placeKitPile} from './site_kit.js';

const C = {amber: '#ffb020', hot: '#ff6a3d', cold: '#4aa3ff', ok: '#5fd6a0'};

// seeded random (same site every time)
function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) % 1e9) / 1e9;
  };
}
const canvasTex = (w, h, draw, srgb = true) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return t;
};

const SKIES = {
  dusk: {top: '#0b1424', mid: '#2a3552', hor: '#c0683c', fog: '#272a36', fogD: 0.017, hemiS: '#8796bd', hemiG: '#3a2e24', hemi: 1.25, sun: '#ffa36b', sunI: 2.4, sunPos: [-30, 15, -18], exp: 1.2, stars: 0.25, torch: 0.6, work: 0.8, sil: '#3b3036'},
  dusk2: {top: '#070d19', mid: '#1b2440', hor: '#80402c', fog: '#1a1d28', fogD: 0.021, hemiS: '#6a78a3', hemiG: '#2a2119', hemi: 0.95, sun: '#ff9060', sunI: 1.6, sunPos: [-30, 11, -14], exp: 1.2, stars: 0.6, torch: 1, work: 1, sil: '#2a2430'},
  night: {top: '#02040a', mid: '#08101c', hor: '#1a2434', fog: '#0a0f16', fogD: 0.026, hemiS: '#4a5d8a', hemiG: '#16120e', hemi: 0.6, sun: '#9db4ff', sunI: 0.9, sunPos: [18, 26, -20], exp: 1.25, stars: 1, torch: 1.4, work: 1.25, sil: '#151c28'},
};

export async function createWorld(canvas, {quality, reducedMotion}) {
  const renderer = new THREE.WebGLRenderer({canvas, antialias: quality.pr < 1.6, powerPreference: 'high-performance', alpha: false, stencil: false});
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.shadowMap.enabled = quality.shadows;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.info.autoReset = false;                  // count every pass of a frame (debug stats)
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(55, 1, 0.1, 260);
  camera.position.set(0, 6, 22);

  // ------------------------------------------------------------ post: bloom on emissive / lights only
  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(4, 4, {type: THREE.HalfFloatType}));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.55, 0.5, 0.86);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  let bloomOn = quality.bloom;

  // ------------------------------------------------------------ textures (Poly Haven concrete, CC0, see assets/LICENSE.txt)
  const loader = new THREE.TextureLoader();
  const loadTex = (name, srgb) =>
    loader.loadAsync(new URL(`./assets/${name}`, import.meta.url).href).then((t) => {
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      return t;
    }).catch(() => null);
  const [diff, norm, rough] = await Promise.all([loadTex('concrete_diff.jpg', true), loadTex('concrete_nor_gl.jpg', false), loadTex('concrete_rough.jpg', false)]);
  const disposables = [];
  const keep = (x) => (disposables.push(x), x);

  // ------------------------------------------------------------ lights
  const hemi = new THREE.HemisphereLight('#6c7ca3', '#2b2119', 0.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight('#ff9d63', 1.4);
  sun.castShadow = true;
  const smap = quality.shadowMap;
  sun.shadow.mapSize.set(smap, smap);
  Object.assign(sun.shadow.camera, {left: -13, right: 13, top: 13, bottom: -13, near: 1, far: 90});
  sun.shadow.bias = -0.0008;
  sun.shadow.normalBias = 0.03;
  scene.add(sun, sun.target);

  // ------------------------------------------------------------ sky dome + stars
  const skyU = {top: {value: new THREE.Color()}, mid: {value: new THREE.Color()}, hor: {value: new THREE.Color()}};
  const sky = new THREE.Mesh(
    keep(new THREE.SphereGeometry(200, 32, 16)),
    keep(new THREE.ShaderMaterial({
      uniforms: skyU, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
      fragmentShader: `uniform vec3 top, mid, hor; varying vec3 vP;
        void main(){ float h = vP.y; vec3 c = mix(hor, mid, smoothstep(-0.02, 0.18, h)); c = mix(c, top, smoothstep(0.18, 0.75, h));
        float glow = exp(-abs(h) * 14.0) * 0.35; c += hor * glow; gl_FragColor = vec4(c, 1.);
        #include <colorspace_fragment>
        }`,
    })),
  );
  sky.renderOrder = -10;
  scene.add(sky);
  const starGeo = keep(new THREE.BufferGeometry());
  {
    const R = rng(77);
    const n = 900;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2;
      const e = 0.08 + Math.asin(R()) * 0.9;
      p.set([Math.cos(a) * Math.cos(e) * 180, Math.sin(e) * 180, Math.sin(a) * Math.cos(e) * 180], i * 3);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(p, 3));
  }
  const starMat = keep(new THREE.PointsMaterial({color: '#cfd8ff', size: 1.6, sizeAttenuation: false, transparent: true, opacity: 0.8, fog: false, depthWrite: false}));
  const stars = new THREE.Points(starGeo, starMat);
  scene.add(stars);

  // ------------------------------------------------------------ ground
  const groundMat = keep(new THREE.MeshStandardMaterial({color: '#8f887d', roughness: 1, metalness: 0}));
  if (diff) {
    for (const t of [diff, norm, rough]) if (t) t.repeat.set(1, 1);
    const gd = keep(diff.clone());
    const gn = norm && keep(norm.clone());
    const gr = rough && keep(rough.clone());
    for (const t of [gd, gn, gr]) if (t) {
      t.repeat.set(64, 64);
      t.needsUpdate = true;
    }
    Object.assign(groundMat, {map: gd, normalMap: gn, roughnessMap: gr, normalScale: new THREE.Vector2(0.6, 0.6)});
  }
  const ground = new THREE.Mesh(keep(new THREE.PlaneGeometry(320, 320)), groundMat);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  // tyre tracks and dirt
  const dirtTex = keep(canvasTex(512, 512, (g, w, h) => {
    const R = rng(9);
    g.clearRect(0, 0, w, h);
    for (let i = 0; i < 1400; i++) {
      const x = R() * w;
      const y = R() * h;
      g.fillStyle = `rgba(${R() < 0.5 ? '40,30,22' : '120,105,90'},${0.05 + R() * 0.12})`;
      g.beginPath();
      g.arc(x, y, 1 + R() * 6, 0, 7);
      g.fill();
    }
  }));
  dirtTex.wrapS = dirtTex.wrapT = THREE.RepeatWrapping;
  dirtTex.repeat.set(5, 5);
  const dirt = new THREE.Mesh(keep(new THREE.PlaneGeometry(60, 60)), keep(new THREE.MeshStandardMaterial({map: dirtTex, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -1})));
  dirt.rotation.x = -Math.PI / 2;
  dirt.position.y = 0.005;
  dirt.receiveShadow = true;
  scene.add(dirt);

  // ------------------------------------------------------------ skyline: damaged blocks around the site (fog-free, pre-darkened)
  const skyline = new THREE.Group();
  scene.add(skyline);
  const skylineMat = keep(new THREE.MeshBasicMaterial({color: '#3b3036', fog: true, vertexColors: true}));
  const winMat = keep(new THREE.MeshBasicMaterial({color: '#ffcf8a', fog: true, toneMapped: false}));
  {
    const R = rng(4242);
    const nB = 46;
    // haze: the foot of each block is lighter (towards the horizon glow), the top darker
    const bg = keep(new THREE.BoxGeometry(1, 1, 1));
    const bp = bg.attributes.position;
    const bc = new Float32Array(bp.count * 3);
    for (let i = 0; i < bp.count; i++) {
      const k = bp.getY(i) < 0 ? 0.62 : 0.26;
      bc.set([k, k, k], i * 3);
    }
    bg.setAttribute('color', new THREE.BufferAttribute(bc, 3));
    const blocks = new THREE.InstancedMesh(bg, skylineMat, nB);
    const wins = new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(1, 1)), winMat, 160);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const v = new THREE.Vector3();
    const s = new THREE.Vector3();
    let wi = 0;
    for (let i = 0; i < nB; i++) {
      const a = (i / nB) * Math.PI * 2 + R() * 0.08;
      const r = 62 + R() * 30;
      const hgt = 5 + R() * 15;
      const w = 7 + R() * 11;
      v.set(Math.cos(a) * r, hgt / 2 - 0.5, Math.sin(a) * r);
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -a + Math.PI / 2 + (R() - 0.5) * 0.3);
      s.set(w, hgt, 4 + R() * 6);
      m.compose(v, q, s);
      blocks.setMatrixAt(i, m);
      // a few lit windows on the face towards the site (generators, torches)
      const nw = R() < 0.55 ? Math.floor(R() * 6) : 0;
      for (let k = 0; k < nw && wi < 160; k++, wi++) {
        const fx = (R() - 0.5) * w * 0.8;
        const fy = 1.5 + R() * (hgt - 2.5);
        const n = new THREE.Vector3(-Math.cos(a), 0, -Math.sin(a));
        const t = new THREE.Vector3(-n.z, 0, n.x);
        const p = v.clone().addScaledVector(n, s.z / 2 + 0.05).addScaledVector(t, fx);
        p.y = fy;
        const qq = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
        m.compose(p, qq, new THREE.Vector3(1.1, 1.4, 1));
        wins.setMatrixAt(wi, m);
        wins.setColorAt(wi, new THREE.Color(R() < 0.7 ? '#ffcf8a' : '#cfe3ff').multiplyScalar(0.35 + R() * 0.6));
      }
    }
    wins.count = wi;
    skyline.add(blocks, wins);
    // a crane with a red aviation light
    const craneMat = keep(new THREE.MeshBasicMaterial({color: '#0d1219', fog: true}));
    const mast = new THREE.Mesh(keep(new THREE.BoxGeometry(0.8, 30, 0.8)), craneMat);
    mast.position.set(-46, 15, -66);
    const jib = new THREE.Mesh(keep(new THREE.BoxGeometry(26, 0.7, 0.7)), craneMat);
    jib.position.set(-40, 29.5, -66);
    const red = new THREE.Mesh(keep(new THREE.SphereGeometry(0.45, 10, 8)), keep(new THREE.MeshBasicMaterial({color: '#ff3b2f', fog: false, toneMapped: false})));
    red.position.set(-46, 30.6, -66);
    skyline.add(mast, jib, red);
    skyline.userData.red = red;
  }

  // ------------------------------------------------------------ site fence: posts + red/white tape
  {
    const tapeTex = keep(canvasTex(64, 8, (g) => {
      for (let i = 0; i < 4; i++) {
        g.fillStyle = i % 2 ? '#f2f2ee' : '#e0301e';
        g.fillRect(i * 16, 0, 16, 8);
      }
    }));
    tapeTex.wrapS = THREE.RepeatWrapping;
    tapeTex.repeat.set(3, 1);
    const pts = [];
    const {minX, maxX, minZ, maxZ} = SITE;
    const step = 3.4;
    const edge = (x0, z0, x1, z1) => {
      const L = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.round(L / step);
      for (let i = 0; i < n; i++) pts.push([x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, x0 + ((x1 - x0) * (i + 1)) / n, z0 + ((z1 - z0) * (i + 1)) / n]);
    };
    const m0 = minX - 0.6, m1 = maxX + 0.6, n0 = minZ - 0.6, n1 = maxZ + 0.6;
    edge(m0, n0, m1, n0);
    edge(m1, n0, m1, n1);
    edge(m1, n1, 4, n1);            // gap at the south side: the way in from the staging area
    edge(-4, n1, m0, n1);
    edge(m0, n1, m0, n0);
    const posts = new THREE.InstancedMesh(keep(new THREE.CylinderGeometry(0.035, 0.045, 1.1, 6)), keep(new THREE.MeshStandardMaterial({color: '#d9d4c8', roughness: 0.6})), pts.length + 2);
    const tapes = new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(1, 0.075)), keep(new THREE.MeshStandardMaterial({map: tapeTex, side: THREE.DoubleSide, roughness: 0.5, emissive: '#3a0d08'})), pts.length);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    pts.forEach(([x0, z0, x1, z1], i) => {
      m.makeTranslation(x0, 0.55, z0);
      posts.setMatrixAt(i, m);
      const L = Math.hypot(x1 - x0, z1 - z0);
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, -Math.atan2(z1 - z0, x1 - x0));
      m.compose(new THREE.Vector3((x0 + x1) / 2, 0.92 - 0.06 * Math.sin(i * 1.7), (z0 + z1) / 2), q, new THREE.Vector3(L, 1, 1));
      tapes.setMatrixAt(i, m);
    });
    m.makeTranslation(4, 0.55, n1);
    posts.setMatrixAt(pts.length, m);
    m.makeTranslation(-4, 0.55, n1);
    posts.setMatrixAt(pts.length + 1, m);
    posts.castShadow = true;
    scene.add(posts, tapes);
  }

  // ------------------------------------------------------------ staging area: truck with light bar, tent, crates
  const staticColliders = [];
  const flashers = [];
  {
    const white = keep(new THREE.MeshStandardMaterial({color: '#d8dcdf', roughness: 0.5, metalness: 0.1}));
    const red = keep(new THREE.MeshStandardMaterial({color: '#b2271c', roughness: 0.5}));
    const dark = keep(new THREE.MeshStandardMaterial({color: '#1b2024', roughness: 0.8}));
    const glass = keep(new THREE.MeshStandardMaterial({color: '#0f1822', roughness: 0.15, metalness: 0.6}));
    const truck = new THREE.Group();
    const box = new THREE.Mesh(keep(new THREE.BoxGeometry(2.4, 2.4, 4.6)), white);
    box.position.set(0, 1.65, -0.6);
    const stripe = new THREE.Mesh(keep(new THREE.BoxGeometry(2.42, 0.35, 4.62)), red);
    stripe.position.set(0, 1.3, -0.6);
    const cab = new THREE.Mesh(keep(new THREE.BoxGeometry(2.3, 1.9, 1.6)), red);
    cab.position.set(0, 1.4, 2.5);
    const wind = new THREE.Mesh(keep(new THREE.BoxGeometry(2.0, 0.8, 0.05)), glass);
    wind.position.set(0, 1.85, 3.31);
    const chassis = new THREE.Mesh(keep(new THREE.BoxGeometry(2.2, 0.4, 6.4)), dark);
    chassis.position.set(0, 0.55, 0.2);
    truck.add(box, stripe, cab, wind, chassis);
    const wheelGeo = keep(new THREE.CylinderGeometry(0.45, 0.45, 0.35, 14));
    for (const [x, z] of [[-1.05, 2.4], [1.05, 2.4], [-1.05, -1.6], [1.05, -1.6], [-1.05, -2.5], [1.05, -2.5]]) {
      const w = new THREE.Mesh(wheelGeo, dark);
      w.rotation.z = Math.PI / 2;
      w.position.set(x, 0.45, z);
      truck.add(w);
    }
    // amber light bar (blooms) + rear work light
    for (let i = 0; i < 4; i++) {
      const lm = keep(new THREE.MeshBasicMaterial({color: i % 2 ? C.amber : '#ff7b22', toneMapped: false}));
      const l = new THREE.Mesh(keep(new THREE.BoxGeometry(0.42, 0.14, 0.22)), lm);
      l.position.set(-0.75 + i * 0.5, 2.45, 2.5);
      truck.add(l);
      flashers.push({m: lm, ph: i * 0.5, base: new THREE.Color(lm.color)});
    }
    truck.position.set(8.5, 0, 15.2);
    truck.rotation.y = -0.25;
    truck.traverse((o) => {
      if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    scene.add(truck);
    staticColliders.push({x: 8.5, z: 15.2, hx: 1.9, hz: 3.6});
    // tent
    const tent = new THREE.Mesh(keep(new THREE.ConeGeometry(2.6, 2.6, 4, 1, false)), keep(new THREE.MeshStandardMaterial({color: '#c64a1c', roughness: 0.85, flatShading: true})));
    tent.position.set(-8, 1.3, 15.5);
    tent.rotation.y = Math.PI / 4;
    tent.castShadow = tent.receiveShadow = true;
    scene.add(tent);
    staticColliders.push({x: -8, z: 15.5, hx: 1.9, hz: 1.9});
    // crates + a stretcher
    const crateMat = keep(new THREE.MeshStandardMaterial({color: '#3d4a3c', roughness: 0.8}));
    for (const [x, z, s, r] of [[-5, 13.6, 0.6, 0.2], [-4.4, 14.2, 0.5, -0.3], [5.6, 13.2, 0.55, 0.6]]) {
      const c = new THREE.Mesh(keep(new THREE.BoxGeometry(s * 1.4, s, s)), crateMat);
      c.position.set(x, s / 2, z);
      c.rotation.y = r;
      c.castShadow = c.receiveShadow = true;
      scene.add(c);
    }
  }

  // ------------------------------------------------------------ debris field: bricks and stones scattered over the whole site
  {
    const R = rng(808);
    const n = Math.round(520 * quality.rubble);
    const im = new THREE.InstancedMesh(keep(new THREE.BoxGeometry(1, 1, 1)), keep(new THREE.MeshStandardMaterial({map: diff, normalMap: norm, roughness: 1})), n);
    const st = new THREE.InstancedMesh(keep(new THREE.DodecahedronGeometry(0.5, 0)), keep(new THREE.MeshStandardMaterial({map: diff, roughness: 1, flatShading: true})), n);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const v = new THREE.Vector3();
    const sc = new THREE.Vector3();
    const c = new THREE.Color();
    const cols = ['#8e877c', '#a1876a', '#7b7c7d', '#b39b7c', '#6d665c'];
    let bi = 0;
    let si = 0;
    for (let i = 0; i < n * 2; i++) {
      const x = SITE.minX + R() * (SITE.maxX - SITE.minX);
      const z = SITE.minZ + R() * (SITE.maxZ - SITE.minZ);
      if (z > 10 && Math.abs(x) < 4.5) continue;           // keep the way in from the staging area clear
      if (z > 12.5 && (x < -3.5 || x > 5)) continue;       // staging area
      const k = R() ** 2;
      e.set((R() - 0.5) * 0.5, R() * 6.3, (R() - 0.5) * 0.5);
      q.setFromEuler(e);
      c.set(cols[Math.floor(R() * cols.length)]).multiplyScalar(0.7 + R() * 0.4);
      if (R() < 0.55 && bi < n) {
        sc.set(0.12 + k * 0.5, 0.05 + k * 0.1, 0.08 + k * 0.35);
        v.set(x, sc.y * 0.4, z);
        m.compose(v, q, sc);
        im.setMatrixAt(bi, m);
        im.setColorAt(bi++, c);
      } else if (si < n) {
        const sz = 0.06 + k * 0.32;
        sc.set(sz, sz * 0.55, sz * 0.9);
        v.set(x, sz * 0.18, z);
        m.compose(v, q, sc);
        st.setMatrixAt(si, m);
        st.setColorAt(si++, c);
      }
    }
    im.count = bi;
    st.count = si;
    im.receiveShadow = st.receiveShadow = true;
    im.castShadow = st.castShadow = true;
    scene.add(im, st);
    // a car crushed by the collapse (west side) and concrete road barriers by the gate
    const carMat = keep(new THREE.MeshStandardMaterial({color: '#4c5a66', roughness: 0.5, metalness: 0.4}));
    const glassM = keep(new THREE.MeshStandardMaterial({color: '#0d141b', roughness: 0.1, metalness: 0.7}));
    const car = new THREE.Group();
    const body = new THREE.Mesh(keep(new THREE.BoxGeometry(1.8, 0.62, 4.1)), carMat);
    body.position.y = 0.48;
    const roof = new THREE.Mesh(keep(new THREE.BoxGeometry(1.6, 0.32, 2.0)), glassM);
    roof.position.set(0, 0.92, -0.15);
    roof.rotation.z = 0.12;
    const slab = new THREE.Mesh(keep(new THREE.BoxGeometry(2.6, 0.22, 2.4)), keep(new THREE.MeshStandardMaterial({map: diff, normalMap: norm, color: '#9a9690', roughness: 1})));
    slab.position.set(0.3, 1.12, -0.2);
    slab.rotation.set(0.12, 0.3, -0.16);
    car.add(body, roof, slab);
    car.position.set(-14.6, 0, 9.5);
    car.rotation.y = 0.35;
    car.traverse((o) => {
      if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    scene.add(car);
    staticColliders.push({x: -14.6, z: 9.5, hx: 1.4, hz: 2.2});
    const barGeo = keep(new THREE.BoxGeometry(2.0, 0.8, 0.5));
    const barMat = keep(new THREE.MeshStandardMaterial({map: diff, color: '#c9c3b8', roughness: 1}));
    for (const [x, z, r] of [[-6.2, 17.6, 0.05], [6.4, 17.6, -0.04]]) {
      const b = new THREE.Mesh(barGeo, barMat);
      b.position.set(x, 0.4, z);
      b.rotation.y = r;
      b.castShadow = b.receiveShadow = true;
      scene.add(b);
    }
  }

  const procEnv = scene.children.filter((o) => !o.isLight);       // the procedural site: hidden when the kit is used
  // ------------------------------------------------------------ dust: GPU-animated points around the player
  const dustU = {t: {value: 0}, center: {value: new THREE.Vector3()}, size: {value: 28 * Math.min(2, quality.pr)}, color: {value: new THREE.Color('#b9a88e')}, op: {value: 0.5}};
  const DN = quality.dust;
  const dustGeo = keep(new THREE.BufferGeometry());
  {
    const R = rng(31);
    const p = new Float32Array(DN * 3);
    const ph = new Float32Array(DN);
    for (let i = 0; i < DN; i++) {
      p.set([R() * 30, R() * 6, R() * 30], i * 3);
      ph[i] = R() * 10;
    }
    dustGeo.setAttribute('position', new THREE.BufferAttribute(p, 3));
    dustGeo.setAttribute('ph', new THREE.BufferAttribute(ph, 1));
  }
  const dustMat = keep(new THREE.ShaderMaterial({
    uniforms: dustU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `uniform float t, size; uniform vec3 center; attribute float ph; varying float vA;
      void main(){ vec3 p = position; p.x += t * 0.35 + sin(t * 0.3 + ph) * 0.6; p.z += sin(t * 0.21 + ph * 2.0) * 0.8; p.y += sin(t * 0.5 + ph) * 0.25;
        vec3 w = mod(p - center + 15.0, vec3(30.0, 6.0, 30.0)) - vec3(15.0, 0.0, 15.0) + vec3(center.x, 0.0, center.z);
        vec4 mv = modelViewMatrix * vec4(w, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = size / -mv.z; vA = smoothstep(30.0, 6.0, -mv.z) * smoothstep(0.3, 2.0, -mv.z) * (0.4 + 0.6 * fract(ph)); }`,
    fragmentShader: `uniform vec3 color; uniform float op; varying float vA;
      void main(){ vec2 c = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(c)); gl_FragColor = vec4(color, a * vA * op); }`,
  }));
  const dust = new THREE.Points(dustGeo, dustMat);
  dust.frustumCulled = false;
  scene.add(dust);

  // ------------------------------------------------------------ shared pieces: light cone, beacon, ring, spray marks
  const coneMat = keep(new THREE.ShaderMaterial({
    uniforms: {color: {value: new THREE.Color('#ffd9a0')}, op: {value: 0.16}},
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 mv = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform vec3 color; uniform float op; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float rim = pow(abs(dot(vN, vV)), 1.5); gl_FragColor = vec4(color, op * vY * vY * rim); }',
  }));
  const coneGeo = keep(new THREE.CylinderGeometry(0.12, 2.6, 5.2, 24, 1, true));
  coneGeo.translate(0, -2.6, 0);
  const beaconGeo = keep(new THREE.CylinderGeometry(0.32, 0.32, 16, 20, 1, true));
  beaconGeo.translate(0, 8, 0);
  const beaconMatProto = new THREE.ShaderMaterial({
    uniforms: {t: {value: 0}, color: {value: new THREE.Color(C.ok)}, op: {value: 1}},
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, toneMapped: false,
    vertexShader: 'varying vec2 vU; varying vec3 vN; varying vec3 vV; void main(){ vU = uv; vec4 mv = modelViewMatrix * vec4(position,1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix * mv; }',
    fragmentShader: 'uniform float t, op; uniform vec3 color; varying vec2 vU; varying vec3 vN; varying vec3 vV; void main(){ float rim = pow(abs(dot(vN, vV)), 2.0); float band = 0.65 + 0.35 * sin(vU.y * 60.0 - t * 6.0); float fade = (1.0 - vU.y) * (1.0 - vU.y) * smoothstep(0.0, 0.06, vU.y); gl_FragColor = vec4(color * 1.25, op * rim * band * fade * 0.85); }',
  });
  keep(beaconMatProto);
  const ringGeo = keep(new THREE.RingGeometry(0.9, 1, 64));
  ringGeo.rotateX(-Math.PI / 2);
  const sprayTex = (ok) => keep(canvasTex(256, 256, (g, w) => {
    g.clearRect(0, 0, w, w);
    g.strokeStyle = ok ? C.ok : C.amber;
    g.lineCap = 'round';
    g.lineWidth = 22;
    g.shadowColor = g.strokeStyle;
    g.shadowBlur = 14;
    g.globalAlpha = 0.9;
    if (ok) {
      g.beginPath();
      g.arc(128, 128, 84, 0, 7);
      g.stroke();
      g.beginPath();
      g.moveTo(84, 130);
      g.lineTo(116, 162);
      g.lineTo(176, 96);
      g.stroke();
    } else {
      g.beginPath();
      g.moveTo(60, 60);
      g.lineTo(196, 196);
      g.moveTo(196, 60);
      g.lineTo(60, 196);
      g.stroke();
    }
    // speckle like spray paint
    const R = rng(ok ? 3 : 4);
    g.shadowBlur = 0;
    for (let i = 0; i < 260; i++) {
      g.fillStyle = ok ? 'rgba(95,214,160,.5)' : 'rgba(255,176,32,.5)';
      g.fillRect(R() * w, R() * w, 2, 2);
    }
  }));
  const sprayOk = sprayTex(true);
  const sprayBad = sprayTex(false);
  const sprayGeo = keep(new THREE.PlaneGeometry(1.1, 1.1));
  sprayGeo.rotateX(-Math.PI / 2);
  const sprayMatOk = keep(new THREE.MeshBasicMaterial({map: sprayOk, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, toneMapped: false}));
  const sprayMatBad = keep(new THREE.MeshBasicMaterial({map: sprayBad, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, toneMapped: false}));

  // ------------------------------------------------------------ shared materials for props (people come from avatars.js)
  const figMat = {
    boot: keep(new THREE.MeshStandardMaterial({color: '#141619', roughness: 0.7})),
    metal: keep(new THREE.MeshStandardMaterial({color: '#8a8f93', roughness: 0.4, metalness: 0.8})),
  };
  const barGeo = keep(new THREE.CylinderGeometry(0.015, 0.015, 1.5, 6));
  // the player's seeker: the real handheld (ESP32 box, OLED, antenna, MARK button)
  const oledCanvas = document.createElement('canvas');
  oledCanvas.width = 512;
  oledCanvas.height = 256;
  const oledTex = keep(new THREE.CanvasTexture(oledCanvas));
  oledTex.colorSpace = THREE.SRGBColorSpace;
  const seeker = new THREE.Group();
  {
    const shell = new THREE.Mesh(keep(new THREE.BoxGeometry(0.1, 0.035, 0.16)), keep(new THREE.MeshStandardMaterial({color: '#262c31', roughness: 0.45})));
    const bezel = new THREE.Mesh(keep(new THREE.BoxGeometry(0.084, 0.004, 0.05)), figMat.boot);
    bezel.position.set(0, 0.018, 0.025);
    const scr = new THREE.Mesh(keep(new THREE.PlaneGeometry(0.076, 0.038)), keep(new THREE.MeshBasicMaterial({map: oledTex, toneMapped: false})));
    scr.rotation.x = -Math.PI / 2;
    scr.rotation.z = Math.PI;
    scr.position.set(0, 0.0205, 0.025);
    const btn = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.013, 0.013, 0.01, 12)), keep(new THREE.MeshStandardMaterial({color: C.amber, emissive: '#7a4a00', roughness: 0.4})));
    btn.position.set(0.022, 0.02, -0.05);
    const ant = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.006, 0.008, 0.13, 8)), figMat.boot);
    ant.position.set(0.035, 0.07, 0.07);
    const led = new THREE.Mesh(keep(new THREE.SphereGeometry(0.005, 6, 4)), keep(new THREE.MeshBasicMaterial({color: C.ok, toneMapped: false})));
    led.position.set(-0.03, 0.02, -0.055);
    seeker.add(shell, bezel, scr, btn, ant, led);
    seeker.scale.setScalar(1.5);
    seeker.userData.led = led;
  }
  // the player: an avatar instance (avatars.js) set by setPlayer(); the seeker rides on its Prop_R, the torch on its head
  let player = null;
  let playerRoot = new THREE.Group();
  const torch = new THREE.SpotLight('#fff1d6', 30, 22, 0.42, 0.55, 1.6);
  torch.position.set(0, 0.06, 0.12);
  torch.target.position.set(0, -1.2, 4.0);
  const ledMat = seeker.userData.led.material;
  let ledFlash = 0;
  // the modelled seeker (assets/props/seeker.glb) rides on a GLB avatar's Prop_R with an identity transform;
  // its OLED slot shows the live screen. Procedural avatars keep the procedural box.
  let seekerGlb = null;
  let flagGlb = null;
  const oledTexGlb = keep(new THREE.CanvasTexture(oledCanvas));
  oledTexGlb.colorSpace = THREE.SRGBColorSpace;
  oledTexGlb.flipY = false;                        // glTF UVs
  function setSeekerModel(scene0) {
    if (!scene0) return;
    const g = scene0.clone(true);
    g.traverse((o) => {
      if (!o.isMesh) return;
      o.castShadow = true;
      if (o.material && o.material.name === 'oled_screen') o.material = keep(new THREE.MeshBasicMaterial({map: oledTexGlb, toneMapped: false}));
    });
    const led = new THREE.Mesh(seeker.userData.led.geometry, ledMat);
    led.position.set(0.05, 0.05, -0.028);          // on the lid, next to the screen (asset frame: lid normal +Y)
    g.add(led);
    seekerGlb = g;
    if (player) attachSeeker(player);
    if (showcased) attachSeeker(showcased);
    if (scenario === 'studio') attachStudioSeeker();
  }
  function setFlagModel(scene0) {
    flagGlb = scene0 || null;
  }
  function attachSeeker(inst) {
    if (inst.kind === 'glb' && seekerGlb) {
      if (seeker.parent) seeker.parent.remove(seeker);
      inst.propR.add(seekerGlb);
      seekerGlb.position.set(0, 0, 0);
      seekerGlb.rotation.set(0, 0, 0);
    } else {
      if (seekerGlb && seekerGlb.parent) seekerGlb.parent.remove(seekerGlb);
      inst.propR.add(seeker);
      seeker.position.set(0, 0, 0.02);
      seeker.rotation.set(Math.PI / 2 - 0.35, 0, 0);
      seeker.scale.setScalar(1.5 / (inst.root.scale.x || 1));
    }
  }
  function setPlayer(inst) {
    if (playerRoot.parent) playerRoot.parent.remove(playerRoot);
    player = inst;
    inst.npc = false;
    playerRoot = inst.root;
    attachSeeker(inst);
    inst.head.add(torch, torch.target);
    active.add(playerRoot);
  }
  // proximity heat ring at the player's feet
  const heatMat = keep(new THREE.MeshBasicMaterial({color: C.cold, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false}));
  const heat = new THREE.Mesh(keep(new THREE.RingGeometry(0.62, 0.7, 48).rotateX(-Math.PI / 2)), heatMat);
  scene.add(heat);
  const heatPulse = new THREE.Mesh(heat.geometry, keep(heatMat.clone()));
  scene.add(heatPulse);

  // ------------------------------------------------------------ the level (rebuilt for each level)
  let level = null;
  const lv = {group: null, piles: [], colliders: [], npcs: [], works: [], beacons: [], bursts: [], marks: [], phones: [], disp: []};
  const tmpM = new THREE.Matrix4();
  const tmpQ = new THREE.Quaternion();
  const tmpE = new THREE.Euler();
  const tmpV = new THREE.Vector3();
  const tmpS = new THREE.Vector3();
  const tmpC = new THREE.Color();

  const MAT_LOOK = {
    air: {mound: '#5b574f', chunk: ['#8d877c', '#6f6a61', '#a39b8c'], kind: 'mixed'},
    earth: {mound: '#7a5a3c', chunk: ['#b88a5c', '#a4774c', '#c9a37a', '#8f6a48'], kind: 'brick'},
    block: {mound: '#55575a', chunk: ['#9a9d9f', '#85898c', '#adb0b1', '#76797c'], kind: 'block'},
    stone: {mound: '#6a6256', chunk: ['#b3ab9c', '#9d9586', '#c4bcab', '#8a8273'], kind: 'stone'},
    rc: {mound: '#4a4d50', chunk: ['#8d9194', '#7b8083', '#a0a4a6', '#686c70'], kind: 'slab'},
  };

  function clearLevel() {
    if (!lv.group) return;
    for (const n of lv.npcs) lv.group.remove(n.m.root);
    for (const f of feel.flags) f.parent && f.parent.remove(f);
    feel.flags.length = 0;
    scene.remove(lv.group);
    for (const d of lv.disp) d.dispose();
    lv.disp.length = 0;
    lv.group = null;
    lv.piles = [];
    lv.colliders = [];
    lv.npcs = [];
    lv.works = [];
    lv.beacons = [];
    lv.bursts = [];
    lv.marks = [];
    lv.phones = [];
  }
  const lkeep = (x) => (lv.disp.push(x), x);

  function buildPiles(L) {
    const look = MAT_LOOK[L.mat] || MAT_LOOK.air;
    const all = [...L.piles.map((p) => ({...p, real: true})), ...(L.deco || []).map((p) => ({...p, real: false}))];
    lv.piles = all.map((p) => makePile(p));
    if (L.kit && kit) {
      // the modelled piles, placed on the same ellipsoids as the radio model
      for (const p of all) placeKitPile(kit, p, lv.group);
      return;
    }
    const R = rng(1000 + L.n * 77);
    // mounds: one geometry per pile, merged (vertex noise kept small so the walk height matches pileTop)
    const moundGeos = [];
    for (const p of all) {
      const g = new THREE.SphereGeometry(1, 40, 14, 0, Math.PI * 2, 0, Math.PI / 2);
      const pos = g.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        const z = pos.getZ(i);
        const n = 1 + 0.035 * Math.sin(x * 9.1 + z * 4.7) + 0.03 * Math.sin(z * 11.3 - x * 3.1);
        pos.setXYZ(i, x * p.rx * n, y * p.h * (0.97 + 0.03 * n), z * p.rz * n);
      }
      g.rotateY(-(p.rot || 0));
      g.translate(p.x, -0.02, p.z);
      g.computeVertexNormals();
      g.deleteAttribute('uv');
      moundGeos.push(g);
    }
    if (moundGeos.length) {
      const mg = lkeep(mergeGeometries(moundGeos));
      moundGeos.forEach((g) => g.dispose());
      // triplanar-free trick: world-space UVs from x/z
      const pos = mg.attributes.position;
      const uv = new Float32Array(pos.count * 2);
      for (let i = 0; i < pos.count; i++) {
        uv[i * 2] = pos.getX(i) * 0.35;
        uv[i * 2 + 1] = pos.getZ(i) * 0.35 + pos.getY(i) * 0.35;
      }
      mg.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      const mm = lkeep(new THREE.MeshStandardMaterial({color: look.mound, roughness: 1, map: diff, normalMap: norm, normalScale: new THREE.Vector2(1, 1)}));
      const mound = new THREE.Mesh(mg, mm);
      mound.receiveShadow = true;
      mound.castShadow = true;
      lv.group.add(mound);
      // dust halo around each pile
      const haloTex = lkeep(canvasTex(128, 128, (g, w) => {
        const gr = g.createRadialGradient(w / 2, w / 2, 10, w / 2, w / 2, w / 2);
        gr.addColorStop(0, 'rgba(120,100,78,.7)');
        gr.addColorStop(0.55, 'rgba(110,92,72,.35)');
        gr.addColorStop(1, 'rgba(110,92,72,0)');
        g.fillStyle = gr;
        g.fillRect(0, 0, w, w);
      }));
      const haloMat = lkeep(new THREE.MeshStandardMaterial({map: haloTex, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2}));
      const haloGeo = lkeep(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2));
      for (const p of all) {
        const h = new THREE.Mesh(haloGeo, haloMat);
        h.position.set(p.x, 0.012, p.z);
        h.scale.set(p.rx * 3.4, 1, p.rz * 3.4);
        h.rotation.y = -(p.rot || 0);
        h.receiveShadow = true;
        lv.group.add(h);
      }
    }
    // chunks: one instanced mesh for boxes (bricks / blocks / slabs), one for stones, one for rebar + beams
    const boxes = [];
    const stones = [];
    const rods = [];
    const beams = [];
    const kind = look.kind;
    for (const [pi, p] of all.entries()) {
      const pile = lv.piles[pi];
      const area = p.rx * p.rz;
      const n = Math.round(area * (p.real ? 34 : 26) * quality.rubble);
      for (let i = 0; i < n; i++) {
        const a = R() * Math.PI * 2;
        const r = Math.sqrt(R()) * 1.02;
        const lx = Math.cos(a) * r * p.rx;
        const lz = Math.sin(a) * r * p.rz;
        const c = Math.cos(p.rot || 0);
        const s = Math.sin(p.rot || 0);
        const x = p.x + lx * c - lz * s;
        const z = p.z + lx * s + lz * c;
        const top = pile.top(x, z);
        const col = look.chunk[Math.floor(R() * look.chunk.length)];
        const shade = 0.75 + R() * 0.4;
        let k = kind;
        if (kind === 'mixed') k = R() < 0.5 ? 'block' : 'stone';
        const pick = R();
        if (k === 'stone' || (k !== 'slab' && pick < 0.12)) {
          const sz = 0.1 + R() * 0.28;
          stones.push({x, y: top - sz * 0.3, z, sx: sz, sy: sz * (0.6 + R() * 0.4), sz: sz * (0.8 + R() * 0.4), col, shade});
        } else if (k === 'brick') {
          const big = pick > 0.85;
          boxes.push({x, y: top - 0.03, z, sx: big ? 0.9 + R() * 0.6 : 0.24, sy: big ? 0.06 : 0.08, sz: big ? 0.6 + R() * 0.4 : 0.12, col: big ? '#cbb08a' : col, shade, tilt: 0.5});
        } else if (k === 'block') {
          const slab = pick > 0.82;
          boxes.push({x, y: top - 0.05, z, sx: slab ? 1.0 + R() * 0.8 : 0.4, sy: slab ? 0.12 : 0.2, sz: slab ? 0.7 + R() * 0.5 : 0.2, col, shade, tilt: 0.6});
        } else {
          const slab = pick > 0.3;
          boxes.push({x, y: top - 0.06, z, sx: slab ? 0.8 + R() * 1.1 : 0.25, sy: slab ? 0.14 + R() * 0.06 : 0.25, sz: slab ? 0.6 + R() * 0.8 : 1.2 + R() * 0.8, col, shade, tilt: 0.55});
        }
        if ((L.mat === 'rc' || L.mat === 'block') && p.real && R() < 0.12) rods.push({x, y: top, z, l: 0.5 + R() * 0.9});
        if ((L.mat === 'earth' || L.mat === 'stone') && p.real && R() < 0.025) beams.push({x, y: top + 0.05, z, l: 1.6 + R() * 1.6});
      }
    }
    const boxMat = lkeep(new THREE.MeshStandardMaterial({map: diff, normalMap: norm, roughnessMap: rough, roughness: 1, color: '#ffffff'}));
    const place = (im, list, upright) => {
      list.forEach((b, i) => {
        tmpE.set((R() - 0.5) * (b.tilt ?? 1.2) * 2, R() * Math.PI * 2, (R() - 0.5) * (b.tilt ?? 1.2) * 2);
        if (upright) tmpE.set((R() - 0.5) * 1.0, R() * Math.PI * 2, (R() - 0.5) * 1.0);
        tmpQ.setFromEuler(tmpE);
        tmpV.set(b.x, b.y, b.z);
        tmpS.set(b.sx, b.sy, b.sz);
        if (upright) {
          tmpS.set(1, b.l, 1);
          tmpV.y += b.l * 0.35;
        }
        tmpM.compose(tmpV, tmpQ, tmpS);
        im.setMatrixAt(i, tmpM);
        if (b.col) im.setColorAt(i, tmpC.set(b.col).multiplyScalar(b.shade));
      });
      im.castShadow = true;
      im.receiveShadow = true;
      lv.group.add(im);
    };
    if (boxes.length) place(new THREE.InstancedMesh(lkeep(new THREE.BoxGeometry(1, 1, 1)), boxMat, boxes.length), boxes);
    if (stones.length) place(new THREE.InstancedMesh(lkeep(new THREE.DodecahedronGeometry(0.5, 0)), lkeep(new THREE.MeshStandardMaterial({map: diff, normalMap: norm, roughness: 1, flatShading: true})), stones.length), stones);
    if (rods.length) {
      const im = new THREE.InstancedMesh(lkeep(new THREE.CylinderGeometry(0.011, 0.011, 1, 5)), lkeep(new THREE.MeshStandardMaterial({color: '#7a4b33', roughness: 0.55, metalness: 0.6})), rods.length);
      place(im, rods, true);
      im.castShadow = false;
    }
    if (beams.length) {
      beams.forEach((b) => Object.assign(b, {sx: b.l, sy: 0.13, sz: 0.13, col: '#6b4c31', shade: 0.8 + R() * 0.3, tilt: 0.3}));
      place(new THREE.InstancedMesh(lkeep(new THREE.BoxGeometry(1, 1, 1)), lkeep(new THREE.MeshStandardMaterial({roughness: 0.9, color: '#ffffff'})), beams.length), beams);
    }
  }

  function buildWalls(L) {
    const look = MAT_LOOK[L.mat] || MAT_LOOK.air;
    const R = rng(500 + L.n);
    const earthy = L.mat === 'earth' || L.mat === 'air';
    const wallTex = lkeep(canvasTex(256, 256, (g, w, h) => {
      g.fillStyle = earthy ? '#b99a72' : L.mat === 'stone' ? '#a59d8c' : '#8b8e8f';
      g.fillRect(0, 0, w, h);
      const r = rng(12);
      for (let i = 0; i < 900; i++) {
        g.fillStyle = `rgba(${r() < 0.5 ? '40,30,20' : '255,245,230'},${0.04 + r() * 0.07})`;
        g.fillRect(r() * w, r() * h, 1 + r() * 4, 1 + r() * 4);
      }
      g.strokeStyle = 'rgba(30,25,20,.25)';
      g.lineWidth = 2;
      const course = earthy ? 16 : L.mat === 'stone' ? 28 : 32;
      for (let y = 0; y < h; y += course) {
        g.beginPath();
        g.moveTo(0, y);
        g.lineTo(w, y);
        g.stroke();
        for (let x = (y / course) % 2 ? 0 : course; x < w; x += course * 2) {
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x, y + course);
          g.stroke();
        }
      }
      // soot + cracks
      for (let i = 0; i < 6; i++) {
        g.strokeStyle = 'rgba(15,12,10,.45)';
        g.lineWidth = 1.5;
        g.beginPath();
        let x = r() * w;
        let y = 0;
        g.moveTo(x, y);
        while (y < h) {
          x += (r() - 0.5) * 30;
          y += 10 + r() * 20;
          g.lineTo(x, y);
        }
        g.stroke();
      }
    }));
    wallTex.wrapS = wallTex.wrapT = THREE.RepeatWrapping;
    const wm = lkeep(new THREE.MeshStandardMaterial({map: wallTex, roughness: 0.95, normalMap: norm, normalScale: new THREE.Vector2(0.4, 0.4)}));
    const colGeo = lkeep(new THREE.BoxGeometry(1, 1, 1));
    for (const w of L.walls) {
      const along = w.w >= w.d;
      const len = along ? w.w : w.d;
      const n = w.jag ? Math.max(3, Math.round(len / 0.6)) : 1;
      for (let i = 0; i < n; i++) {
        const seg = len / n;
        const hh = w.jag ? w.h * (0.35 + 0.65 * Math.abs(Math.sin(i * 1.9 + w.x))) * (0.7 + 0.3 * R()) : w.h;
        const m = new THREE.Mesh(colGeo, wm);
        const off = -len / 2 + seg * (i + 0.5);
        m.position.set(w.x + (along ? off : 0), hh / 2, w.z + (along ? 0 : off));
        m.scale.set(along ? seg + 0.01 : w.d, hh, along ? w.d : seg + 0.01);
        m.rotation.y = (R() - 0.5) * 0.03;
        m.castShadow = m.receiveShadow = true;
        lv.group.add(m);
      }
      lv.colliders.push({x: w.x, z: w.z, hx: w.w / 2, hz: w.d / 2, h: w.h});
    }
    void look;
  }

  function buildLights(L, sky) {
    const legGeo = lkeep(new THREE.CylinderGeometry(0.025, 0.025, 2.9, 5));
    const headGeo = lkeep(new THREE.BoxGeometry(0.5, 0.34, 0.16));
    const faceMat = lkeep(new THREE.MeshBasicMaterial({color: '#fff2d2', toneMapped: false}));
    const faceGeo = lkeep(new THREE.PlaneGeometry(0.42, 0.26));
    const darkM = figMat.boot;
    for (const [i, w] of L.lights.entries()) {
      const g = new THREE.Group();
      for (let k = 0; k < 3; k++) {
        const leg = new THREE.Mesh(legGeo, darkM);
        const a = (k / 3) * Math.PI * 2;
        leg.position.set(Math.cos(a) * 0.32, 1.4, Math.sin(a) * 0.32);
        leg.rotation.set(Math.sin(a) * 0.22, 0, -Math.cos(a) * 0.22);
        g.add(leg);
      }
      const head = new THREE.Group();
      head.position.y = 2.95;
      const box = new THREE.Mesh(headGeo, darkM);
      const face = new THREE.Mesh(faceGeo, faceMat);
      face.position.z = 0.085;
      head.add(box, face);
      g.add(head);
      // aim at the nearest pile (or the centre)
      const tgt = L.piles.length ? L.piles.reduce((a, p) => (Math.hypot(p.x - w.x, p.z - w.z) < Math.hypot(a.x - w.x, a.z - w.z) ? p : a)) : {x: 0, z: 0};
      const dir = new THREE.Vector3(tgt.x - w.x, -2.6, tgt.z - w.z).normalize();
      g.position.set(w.x, 0, w.z);
      head.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), dir);
      const spot = new THREE.SpotLight('#ffd9a0', 70 * sky.work, 26, 0.62, 0.6, 1.5);
      spot.position.set(w.x, 2.95, w.z);
      spot.target.position.set(w.x + dir.x * 6, 2.95 + dir.y * 6, w.z + dir.z * 6);
      lv.group.add(spot, spot.target);
      // fake volumetric cone along the beam
      const cone = new THREE.Mesh(coneGeo, coneMat);
      cone.position.set(w.x, 2.95, w.z);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir);
      lv.group.add(cone);
      g.traverse((o) => {
        if (o.isMesh && o !== face) o.castShadow = true;
      });
      lv.group.add(g);
      lv.colliders.push({x: w.x, z: w.z, hx: 0.4, hz: 0.4});
      lv.works.push({spot, ph: i * 1.7, base: spot.intensity});
    }
  }

  function buildNpcs(L, team) {
    (team || []).forEach((m, i) => {
      const t = L.team[i];
      if (!t || !m) return;
      const f = m.root;
      f.position.set(t.x, groundAt(t.x, t.z), t.z);
      f.rotation.y = t.head;
      m.npc = true;
      if (m.kind === 'glb') m.pose('stand');
      if (t.probe && !f.userData.bar) {
        const bar = new THREE.Mesh(barGeo, figMat.metal);
        bar.position.set(0, -0.5, 0.25);
        bar.rotation.x = 0.9;
        m.propR.add(bar);
        f.userData.bar = bar;
      }
      lv.group.add(f);
      lv.npcs.push({m, t, ph: i * 1.7});
      lv.colliders.push({x: t.x, z: t.z, hx: 0.35, hz: 0.35, h: 1.8});
    });
  }

  function groundAt(x, z) {
    if (scenario === 'exam') return 0;
    let h = 0;
    for (const p of lv.piles) {
      const y = p.top(x, z);
      if (y > h) h = y;
    }
    return h;
  }

  // ------------------------------------------------------------ the Blender site kit (site_kit.js), when loaded
  let kit = null;
  let kitBuilt = null;
  function useKit(k) {
    if (!k || kit) return;
    kit = k;
    kitBuilt = buildSiteKit(k, scene, {shadowMap: quality.shadowMap});
    for (const o of procEnv) o.visible = false;
  }
  function setSky(key) {
    const s = SKIES[key] || SKIES.dusk;
    if (kit) {
      // the kit's panorama is both the background and the image-based light; light direction from the layout
      const night = key === 'night';
      const ks = kit.layout.sky;
      scene.background = night ? kit.sky.night : kit.sky.dusk;
      scene.environment = scene.background;
      scene.environmentIntensity = night ? 0.5 : key === 'dusk2' ? 0.45 : 0.55;
      scene.fog = new THREE.FogExp2(night ? '#0a0e18' : ks.fog_color, ks.fog_density * (key === 'dusk2' ? 1.3 : 1));
      hemi.color.set(night ? '#26324f' : ks.ambient_sky);
      hemi.groundColor.set(night ? '#0c0b0a' : ks.ambient_ground);
      hemi.intensity = night ? 0.5 : key === 'dusk2' ? 0.75 : 1.0;
      sun.color.set(night ? '#8fa6d8' : ks.sun_color);
      sun.intensity = night ? 0.35 : key === 'dusk2' ? 2.2 : 3.2;
      sun.userData.dir = night ? new THREE.Vector3(0.45, 0.62, -0.64) : new THREE.Vector3(...ks.light_dir).normalize();
      renderer.toneMappingExposure = night ? 1.0 : 1.15;
      sky.visible = stars.visible = false;
      torch.intensity = 110 * s.torch;
      dustU.op.value = night ? 0.5 : 0.32;
      kitBuilt.setNight(night);
      return s;
    }
    skyU.top.value.set(s.top);
    skyU.mid.value.set(s.mid);
    skyU.hor.value.set(s.hor);
    scene.fog = new THREE.FogExp2(s.fog, s.fogD);
    hemi.color.set(s.hemiS);
    hemi.groundColor.set(s.hemiG);
    hemi.intensity = s.hemi;
    sun.color.set(s.sun);
    sun.intensity = s.sunI;
    sun.userData.dir = new THREE.Vector3(...s.sunPos).normalize();
    renderer.toneMappingExposure = s.exp;
    starMat.opacity = 0.85 * s.stars;
    stars.visible = s.stars > 0.05;
    torch.intensity = 110 * s.torch;
    skylineMat.color.set(s.sil);
    dustU.op.value = key === 'night' ? 0.55 : 0.42;
    return s;
  }

  function loadLevel(L, team) {
    setScenario('rescue');
    clearLevel();
    level = L;
    lv.group = new THREE.Group();
    scene.add(lv.group);
    const s = setSky(L.sky);
    buildPiles(L);
    buildWalls(L);
    buildLights(L, s);
    buildNpcs(L, team);
    for (const c of L.kit && kitBuilt ? kitBuilt.colliders : staticColliders) lv.colliders.push(c);
  }

  // ------------------------------------------------------------ effects API
  function addBeacon(x, y, z, color = C.ok) {
    const m = lkeep(beaconMatProto.clone());
    m.uniforms.color.value.set(color);
    const b = new THREE.Mesh(beaconGeo, m);
    b.position.set(x, y, z);
    b.renderOrder = 5;
    lv.group.add(b);
    const rm = lkeep(new THREE.MeshBasicMaterial({color, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, side: THREE.DoubleSide}));
    const ring = new THREE.Mesh(ringGeo, rm);
    ring.position.set(x, y + 0.05, z);
    lv.group.add(ring);
    const ring2 = new THREE.Mesh(ringGeo, lkeep(rm.clone()));
    ring2.position.copy(ring.position);
    lv.group.add(ring2);
    const pl = new THREE.PointLight(color, 2.2, 6, 1.8);
    pl.position.set(x, y + 0.8, z);
    lv.group.add(pl);
    // particle burst (GPU: positions are a function of time since birth)
    const n = reducedMotion ? 30 : 90;
    const g = lkeep(new THREE.BufferGeometry());
    const p = new Float32Array(n * 3);
    const v = new Float32Array(n * 3);
    const R = rng(Math.floor(x * 100 + z * 7) + 3);
    for (let i = 0; i < n; i++) {
      const a = R() * Math.PI * 2;
      const sp = 0.4 + R() * 1.6;
      v.set([Math.cos(a) * sp, 1.5 + R() * 3.5, Math.sin(a) * sp], i * 3);
    }
    g.setAttribute('position', new THREE.BufferAttribute(p, 3));
    g.setAttribute('vel', new THREE.BufferAttribute(v, 3));
    const pm = lkeep(new THREE.ShaderMaterial({
      uniforms: {age: {value: 0}, color: {value: new THREE.Color(color)}, size: {value: 60 * Math.min(2, quality.pr)}},
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false,
      vertexShader: 'uniform float age, size; attribute vec3 vel; varying float vA; void main(){ vec3 q = position + vel * age + vec3(0., -1.6 * age * age, 0.); vec4 mv = modelViewMatrix * vec4(q, 1.); gl_Position = projectionMatrix * mv; gl_PointSize = size / -mv.z * (1.0 - age / 2.6); vA = clamp(1.0 - age / 2.6, 0., 1.); }',
      fragmentShader: 'uniform vec3 color; varying float vA; void main(){ float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5)); gl_FragColor = vec4(color * 1.5, a * vA); }',
    }));
    const pts = new THREE.Points(g, pm);
    pts.position.set(x, y + 0.2, z);
    pts.frustumCulled = false;
    lv.group.add(pts);
    const B = {b, ring, ring2, pl, pts, born: -1, m, rm, rm2: ring2.material};
    lv.beacons.push(B);
    return B;
  }
  function addMark(x, z, ok) {
    const m = new THREE.Mesh(sprayGeo, ok ? sprayMatOk : sprayMatBad);
    m.position.set(x, groundAt(x, z) + 0.03, z);
    m.rotation.y = Math.random() * Math.PI;
    lv.group.add(m);
    lv.marks.push(m);
  }
  const phoneGeo = keep(new THREE.BoxGeometry(0.075, 0.012, 0.155));
  const phoneScrGeo = keep(new THREE.PlaneGeometry(0.066, 0.142).rotateX(-Math.PI / 2));
  const haloTex = keep(canvasTex(64, 64, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.3, 'rgba(255,255,255,.35)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, w);
  }));
  /** x-ray reveal of a buried phone (always drawn on top) */
  function revealPhone(pos, color, off) {
    const g = new THREE.Group();
    const body = new THREE.Mesh(phoneGeo, lkeep(new THREE.MeshBasicMaterial({color: '#1d232a', depthTest: false, transparent: true})));
    const scr = new THREE.Mesh(phoneScrGeo, lkeep(new THREE.MeshBasicMaterial({color: off ? '#20262b' : '#9fd8ff', depthTest: false, transparent: true, toneMapped: false})));
    scr.position.y = 0.007;
    const halo = new THREE.Sprite(lkeep(new THREE.SpriteMaterial({map: haloTex, color, depthTest: false, transparent: true, blending: THREE.AdditiveBlending, opacity: off ? 0.35 : 0.9})));
    halo.scale.setScalar(0.9);
    g.add(halo, body, scr);
    g.scale.setScalar(2.2);
    g.position.set(pos[0], pos[1], pos[2]);
    g.rotation.y = Math.random() * 3;
    for (const o of [body, scr, halo]) o.renderOrder = 20;
    lv.group.add(g);
    lv.phones.push(g);
  }

  // ------------------------------------------------------------ scenarios: the rescue site (built above) or the exam room
  let active = scene;
  let scenario = 'rescue';
  let room = null;                                  // classroom.js object while the exam scenario is shown
  const movable = [heat, heatPulse];
  function setScenario(name, classroom) {
    if (name === scenario && (name !== 'exam' || classroom === room)) return;
    scenario = name;
    if (name === 'exam') room = classroom;
    active = name === 'exam' ? room.scene : name === 'studio' ? studioScene() : scene;
    composer.passes[0].scene = active;
    for (const o of movable) active.add(o);
    active.add(feel.prints, feel.puffs);
    if (playerRoot && name !== 'studio') active.add(playerRoot);
    if (showcaseRoot.parent) active.add(showcaseRoot);
    renderer.toneMappingExposure = name === 'exam' ? 1.0 : name === 'studio' ? 1.1 : (SKIES[level?.sky] || SKIES.dusk).exp;
    torch.visible = name === 'rescue';
    if (name === 'studio') attachStudioSeeker();
  }

  // ------------------------------------------------------------ neutral studio (title + scenario select): the seeker on a stage
  // Graphite palette (docs/PROJECT_BRIEF.md §9 Pair/Mode screens), belongs to neither world. Lights tint towards a mode on hover.
  let studio = null;
  function studioScene() {
    if (studio) return studio.scene;
    const sc = new THREE.Scene();
    sc.background = new THREE.Color('#14181b');
    sc.fog = new THREE.Fog('#14181b', 9, 22);
    const hemi2 = new THREE.HemisphereLight('#cfd8e0', '#14181b', 0.5);
    const key = new THREE.SpotLight('#ffffff', 60, 18, 0.5, 0.6, 1.4);
    key.position.set(2.6, 5.2, 3.4);
    key.target.position.set(0, 0.6, 0);
    key.castShadow = true;
    key.shadow.mapSize.set(512, 512);
    const rim = new THREE.PointLight('#8fa3b4', 14, 10, 1.6);
    rim.position.set(-2.6, 2.4, -2.2);
    const fill = new THREE.PointLight('#8fa3b4', 3, 8, 1.6);
    fill.position.set(-2.5, 1.2, 2.5);
    sc.add(hemi2, key, key.target, rim, fill);
    const floor = new THREE.Mesh(keep(new THREE.CircleGeometry(14, 64).rotateX(-Math.PI / 2)), keep(new THREE.MeshStandardMaterial({color: '#1b2024', roughness: 0.85, metalness: 0.1})));
    floor.receiveShadow = true;
    sc.add(floor);
    const lineMat = keep(new THREE.MeshBasicMaterial({color: '#2c343a', transparent: true, opacity: 0.9}));
    for (const r of [1.3, 2.4, 3.6, 5]) {
      const l = new THREE.Mesh(keep(new THREE.RingGeometry(r - 0.008, r + 0.008, 96).rotateX(-Math.PI / 2)), lineMat);
      l.position.y = 0.004;
      sc.add(l);
    }
    const plinth = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.55, 0.62, 0.32, 48)), keep(new THREE.MeshStandardMaterial({color: '#20272b', roughness: 0.5, metalness: 0.3})));
    plinth.position.y = 0.16;
    plinth.castShadow = plinth.receiveShadow = true;
    sc.add(plinth);
    // soft signal rings rising from the seeker (what it listens for)
    const ringMat = keep(new THREE.MeshBasicMaterial({color: '#ffb020', transparent: true, opacity: 0.4, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false}));
    const rings = [0, 1, 2].map((i) => {
      const m = new THREE.Mesh(keep(new THREE.RingGeometry(0.97, 1, 96).rotateX(-Math.PI / 2)), ringMat.clone());
      keep(m.material);
      m.position.y = 0.01;
      sc.add(m);
      return {m, ph: i / 3};
    });
    const turn = new THREE.Group();
    turn.position.y = 0.32;
    sc.add(turn);
    studio = {scene: sc, key, rim, turn, rings, tint: new THREE.Color('#8fa3b4'), want: new THREE.Color('#8fa3b4'), ringMat};
    return sc;
  }
  function attachStudioSeeker() {
    if (!studio) return;
    studio.turn.clear();
    // the real seeker (assets/props/seeker.glb), big, standing on its case bottom with the screen to the camera
    const model = seekerGlb ? seekerGlb.clone(true) : seeker.clone(true);
    if (seekerGlb) {
      model.traverse((o) => {
        if (o.isMesh && o.material && o.material.map === oledTexGlb) o.material = o.material;
      });
      model.scale.setScalar(5.2);
      model.rotation.set(-Math.PI / 2 + 0.22, Math.PI, 0, 'YXZ');
      model.position.set(0, 0.4, 0.05);
    } else {
      model.scale.setScalar(5.2);
      model.rotation.set(Math.PI / 2 - 0.12, 0, 0);
      model.position.set(0, 0.42, 0);
    }
    model.traverse((o) => {
      if (o.isMesh) o.castShadow = true;
    });
    // quarter turn about the screen normal so the antenna points up, then sit the case on the plinth
    const holder = new THREE.Group();
    holder.add(model);
    studio.turn.add(holder);
    holder.updateMatrixWorld(true);
    const bb = new THREE.Box3().setFromObject(holder);
    holder.position.y -= bb.min.y - studio.turn.position.y;
    holder.position.x -= (bb.min.x + bb.max.x) / 2;
  }
  function setStudioTint(kind) {
    if (!studio) return;
    studio.want.set(kind === 'rescue' ? '#ffb020' : kind === 'exam' ? '#6d62ff' : '#8fa3b4');
  }
  function updateStudio(dt) {
    // a slow swing around the front view, so the screen keeps facing the camera
    studio.swing = (studio.swing || 0) + (reducedMotion ? 0 : dt);
    studio.turn.rotation.y = Math.sin(studio.swing * 0.35) * 0.55;
    studio.tint.lerp(studio.want, Math.min(1, dt * 3));
    studio.rim.color.copy(studio.tint);
    for (const r of studio.rings) {
      const u = reducedMotion ? r.ph : (t * 0.22 + r.ph) % 1;
      r.m.scale.setScalar(0.7 + u * 5.5);
      r.m.material.opacity = 0.35 * (1 - u);
      r.m.material.color.copy(studio.tint).lerp(new THREE.Color('#ffb020'), 0.5);
    }
  }
  /** a still of the current scene from a given camera, cropped to w x h (for the scenario cards) */
  function snapshot(pos, look, w, h, fov = 50) {
    const cam2 = new THREE.PerspectiveCamera(fov, size.w / size.h, 0.1, 300);
    cam2.position.set(...pos);
    cam2.lookAt(...look);
    renderer.render(active, cam2);
    const src = renderer.domElement;
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const sw = src.width;
    const sh = src.height;
    const k = Math.min(sw / w, sh / h);
    c.getContext('2d').drawImage(src, (sw - w * k) / 2, (sh - h * k) / 2, w * k, h * k, 0, 0, w, h);
    return c.toDataURL('image/jpeg', 0.82);
  }

  // ------------------------------------------------------------ game feel: footprints, dust puffs, flags
  const feel = {flags: []};
  {
    // footprints: one instanced quad per step, coloured by the signal level measured at that step, fading out
    const N = 90;
    const fp = canvasTex(32, 64, (g, w, h) => {
      g.clearRect(0, 0, w, h);
      g.fillStyle = '#fff';
      g.beginPath();
      g.ellipse(16, 22, 10, 17, 0, 0, 7);
      g.fill();
      g.beginPath();
      g.ellipse(16, 52, 8, 9, 0, 0, 7);
      g.fill();
    });
    keep(fp);
    const geo = keep(new THREE.PlaneGeometry(0.13, 0.26).rotateX(-Math.PI / 2));
    const born = new THREE.InstancedBufferAttribute(new Float32Array(N).fill(-999), 1);
    geo.setAttribute('born', born);
    const mat = keep(new THREE.ShaderMaterial({
      uniforms: {map: {value: fp}, t: {value: 0}, life: {value: 40}},
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3,
      vertexShader: 'attribute float born; uniform float t, life; varying vec2 vU; varying float vA; varying vec3 vC; void main(){ vU = uv; vC = instanceColor; float age = t - born; vA = age < 0.0 ? 0.0 : clamp(1.0 - age / life, 0.0, 1.0) * smoothstep(0.0, 0.25, age); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
      fragmentShader: 'uniform sampler2D map; varying vec2 vU; varying float vA; varying vec3 vC; void main(){ float a = texture2D(map, vU).a * vA * 0.85; if (a < 0.01) discard; gl_FragColor = vec4(vC, a); }',
    }));
    const prints = new THREE.InstancedMesh(geo, mat, N);
    prints.frustumCulled = false;
    const m = new THREE.Matrix4();
    for (let i = 0; i < N; i++) {
      prints.setMatrixAt(i, m.makeTranslation(0, -10, 0));
      prints.setColorAt(i, new THREE.Color('#888'));
    }
    feel.prints = prints;
    feel.printI = 0;
    feel.born = born;
    // dust puffs: 48 GPU particles, a few re-armed on each step on the site
    const PN = 48;
    const pg = keep(new THREE.BufferGeometry());
    pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(PN * 3), 3));
    pg.setAttribute('vel', new THREE.BufferAttribute(new Float32Array(PN * 3), 3));
    pg.setAttribute('born', new THREE.BufferAttribute(new Float32Array(PN).fill(-999), 1));
    const pm = keep(new THREE.ShaderMaterial({
      uniforms: {t: {value: 0}, size: {value: 70 * Math.min(2, quality.pr)}, color: {value: new THREE.Color('#9c8c74')}},
      transparent: true, depthWrite: false,
      vertexShader: 'attribute vec3 vel; attribute float born; uniform float t, size; varying float vA; void main(){ float age = t - born; vec3 p = position + vel * age * (1.0 - age * 0.35); vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv; vA = age < 0.0 || age > 1.2 ? 0.0 : (1.0 - age / 1.2) * 0.5; gl_PointSize = size * (0.4 + age) / -mv.z; }',
      fragmentShader: 'uniform vec3 color; varying float vA; void main(){ float a = smoothstep(0.5, 0.1, length(gl_PointCoord - 0.5)) * vA; if (a < 0.01) discard; gl_FragColor = vec4(color, a); }',
    }));
    feel.puffs = new THREE.Points(pg, pm);
    feel.puffs.frustumCulled = false;
    feel.puffI = 0;
    scene.add(feel.prints, feel.puffs);
  }
  const fpC = new THREE.Color();
  const fpM = new THREE.Matrix4();
  const fpQ = new THREE.Quaternion();
  const fpV = new THREE.Vector3();
  const fpS = new THREE.Vector3(1, 1, 1);
  const UP = new THREE.Vector3(0, 1, 0);
  /** one footstep: footprint coloured by the level (null = not tracking), dust on the site */
  function step(x, z, head, side, level, dusty) {
    const i = feel.printI++ % feel.prints.count;
    const y = groundAt(x, z) + 0.02;
    fpQ.setFromAxisAngle(UP, head);
    fpV.set(x + Math.cos(head) * 0.11 * side, y, z - Math.sin(head) * 0.11 * side);
    fpM.compose(fpV, fpQ, fpS);
    feel.prints.setMatrixAt(i, fpM);
    if (level == null) fpC.set(scenario === 'exam' ? '#8a8f9c' : '#6c6358');
    else fpC.set(level > 70 ? C.hot : level > 35 ? C.amber : C.cold);
    feel.prints.setColorAt(i, fpC);
    feel.prints.instanceMatrix.needsUpdate = true;
    feel.prints.instanceColor.needsUpdate = true;
    feel.born.array[i] = t;
    feel.born.needsUpdate = true;
    if (dusty) puff(fpV.x, y, fpV.z, reducedMotion ? 1 : 3, 0.35);
  }
  function puff(x, y, z, n, spread) {
    const g = feel.puffs.geometry;
    const P = g.attributes.position.array;
    const V = g.attributes.vel.array;
    const B = g.attributes.born.array;
    for (let k = 0; k < n; k++) {
      const i = feel.puffI++ % B.length;
      const a = Math.random() * Math.PI * 2;
      P[i * 3] = x;
      P[i * 3 + 1] = y + 0.05;
      P[i * 3 + 2] = z;
      V[i * 3] = Math.cos(a) * spread * (0.4 + Math.random());
      V[i * 3 + 1] = 0.25 + Math.random() * 0.4;
      V[i * 3 + 2] = Math.sin(a) * spread * (0.4 + Math.random());
      B[i] = t;
    }
    g.attributes.position.needsUpdate = g.attributes.vel.needsUpdate = g.attributes.born.needsUpdate = true;
  }
  const flagGeo = keep(new THREE.CylinderGeometry(0.018, 0.018, 1.5, 6));
  const clothGeo = keep(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.5, -0.16, 0), new THREE.Vector3(0, -0.34, 0)]));
  clothGeo.computeVertexNormals();
  /** marker flag planted at a find (falls in from above) */
  function plantFlag(x, z, color = C.ok) {
    const g = new THREE.Group();
    let cloth;
    if (flagGlb) {
      const f = flagGlb.clone(true);
      f.scale.setScalar(2.4);
      g.add(f);
      cloth = f;
    } else {
      const pole = new THREE.Mesh(flagGeo, figMat.metal);
      pole.position.y = 0.75;
      cloth = new THREE.Mesh(clothGeo, lkeep(new THREE.MeshBasicMaterial({color, side: THREE.DoubleSide, toneMapped: false})));
      cloth.position.set(0.01, 1.48, 0);
      g.add(pole, cloth);
    }
    const gy = groundAt(x, z);
    g.position.set(x, gy + (reducedMotion ? 0 : 2.5), z);
    g.userData = {gy, t: 0, cloth};
    (lv.group || active).add(g);
    feel.flags.push(g);
    return g;
  }

  // ------------------------------------------------------------ avatar showcase (avatar select turntable)
  const showcaseRoot = new THREE.Group();
  {
    const podium = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.75, 0.82, 0.12, 40)), keep(new THREE.MeshStandardMaterial({color: '#20272b', roughness: 0.5, metalness: 0.2})));
    podium.position.y = 0.06;
    podium.receiveShadow = true;
    const ringM = keep(new THREE.MeshBasicMaterial({color: C.amber, toneMapped: false, transparent: true, opacity: 0.9}));
    const ring = new THREE.Mesh(keep(new THREE.TorusGeometry(0.79, 0.012, 6, 64).rotateX(Math.PI / 2)), ringM);
    ring.position.y = 0.125;
    // a soft key light in front of the turntable so the outfit reads against a dusk sky
    const key = new THREE.PointLight('#ffe9cf', 9, 7, 1.6);
    key.position.set(1.2, 2.3, 2.4);
    const rim = new THREE.PointLight('#9fc4ff', 4, 6, 1.6);
    rim.position.set(-1.4, 2.0, -1.6);
    showcaseRoot.add(podium, ring, key, rim);
    showcaseRoot.userData.key = key;
    showcaseRoot.userData.ringM = ringM;
    showcaseRoot.userData.podium = podium;
  }
  let showcased = null;
  function showcase(inst, where) {
    if (showcased && showcased !== inst) showcaseRoot.remove(showcased.root);
    showcased = inst;
    if (!inst) {
      showcaseRoot.parent && showcaseRoot.parent.remove(showcaseRoot);
      return;
    }
    showcaseRoot.add(inst.root);
    inst.root.position.set(0, 0.12, 0);
    inst.npc = false;
    showcaseRoot.position.set(where.x, 0, where.z);
    showcaseRoot.rotation.y = scenario === 'exam' ? Math.PI : 0;     // key light on the camera side
    showcaseRoot.userData.ringM.color.set(scenario === 'exam' ? '#4b3fe0' : C.amber);
    showcaseRoot.userData.podium.material.color.set(scenario === 'exam' ? '#d9dcea' : '#20272b');
    showcaseRoot.userData.key.intensity = scenario === 'exam' ? 6 : 9;
    active.add(showcaseRoot);
    attachSeeker(inst);
  }

  // ------------------------------------------------------------ per-frame
  const sunOff = new THREE.Vector3();
  let t = 0;
  function update(dt, s) {
    t += dt;
    const P = s.player;
    if (player && P) {
      playerRoot.position.set(P.x, P.y, P.z);
      playerRoot.rotation.y = P.head;
      player.setMotion(P.speed || 0, P.crouch || 0);
      player.update(dt);
    }
    if (showcased) {
      showcased.setMotion(0, 0);
      showcased.update(dt);
      showcased.root.rotation.y = s.turn || 0;
    }
    // seeker LED: flashes on every buzzer beat (firmware: the status LED follows the buzzer)
    ledFlash = Math.max(0, ledFlash - dt * 9);
    ledMat.color.setRGB(0.2 + 2.2 * ledFlash, 0.7 + 1.6 * ledFlash, 0.45 + 0.4 * ledFlash);
    feel.prints.material.uniforms.t.value = t;
    feel.puffs.material.uniforms.t.value = t;
    for (const f of feel.flags) {
      f.userData.t += dt;
      const k = Math.min(1, f.userData.t / 0.45);
      f.position.y = f.userData.gy + (reducedMotion ? 0 : 2.5 * (1 - k * k));
      f.userData.cloth.rotation.y = reducedMotion ? 0 : Math.sin(t * 3 + f.id) * 0.25;
      if (k >= 1 && !f.userData.landed) {
        f.userData.landed = true;
        puff(f.position.x, f.userData.gy, f.position.z, reducedMotion ? 3 : 14, 0.9);
      }
    }
    // heat ring
    if (P) {
      const lvl = s.level;
      heat.position.set(P.x, P.y + 0.04, P.z);
      heatPulse.position.copy(heat.position);
      heat.visible = heatPulse.visible = !s.hideRing;
      if (s.tracking && !s.lost) {
        const col = lvl > 70 ? C.hot : lvl > 35 ? C.amber : C.cold;
        heatMat.color.set(col);
        heatMat.opacity = 0.55;
        heatPulse.material.color.set(col);
        const k = Math.min(1, s.beepAge / 0.5);
        heatPulse.scale.setScalar(1 + k * 1.4);
        heatPulse.material.opacity = (1 - k) * 0.6;
      } else {
        heatMat.opacity = 0.18;
        heatMat.color.set(scenario === 'exam' ? '#5d6283' : '#9fabb1');
        heatPulse.material.opacity = 0;
      }
    }
    if (scenario === 'exam') {
      room.update(dt, s.examMin || 0);
      return;
    }
    if (scenario === 'studio') {
      updateStudio(dt);
      return;
    }
    const cx = P ? P.x : 0;
    const cz = P ? P.z : 0;
    // sun / moon shadow follows the player
    sunOff.copy(sun.userData.dir || tmpV.set(-0.6, 0.5, -0.4)).multiplyScalar(40);
    sun.position.set(cx + sunOff.x, sunOff.y, cz + sunOff.z);
    sun.target.position.set(cx, 0, cz);
    dustU.t.value = t;
    dustU.center.value.set(cx, 0, cz);
    for (const f of flashers) {
      const on = Math.sin(t * 7 + f.ph * 6) > 0.2 ? 1 : 0.15;
      f.m.color.copy(f.base).multiplyScalar(on);
    }
    for (const w of lv.works) w.spot.intensity = w.base * (reducedMotion ? 1 : 0.97 + 0.03 * Math.sin(t * 13 + w.ph));
    skyline.userData.red.visible = Math.floor(t * 0.8) % 2 === 0;
    // teammates (the two avatars not chosen + a third rescuer): idle, the prober pokes the rubble
    for (const n of lv.npcs) {
      n.m.setMotion(0, 0);
      n.m.update(dt);
      if (n.t.probe && n.m.kind === 'procedural' && !reducedMotion) n.m.spine.rotation.x += Math.max(0, Math.sin(t * 1.1 + n.ph)) * 0.3;
    }
    for (const B of lv.beacons) {
      if (B.born < 0) B.born = t;
      const a = t - B.born;
      B.m.uniforms.t.value = t;
      B.m.uniforms.op.value = Math.min(1, a * 1.5);
      const r1 = (a * 1.2) % 2.4;
      B.ring.scale.setScalar(0.3 + r1);
      B.rm.opacity = Math.max(0, 1 - r1 / 2.4) * 0.9;
      const r2 = ((a + 1.2) * 1.2) % 2.4;
      B.ring2.scale.setScalar(0.3 + r2);
      B.rm2.opacity = a > 1 ? Math.max(0, 1 - r2 / 2.4) * 0.9 : 0;
      B.pts.material.uniforms.age.value = Math.min(2.6, a);
      B.pts.visible = a < 2.6;
      B.pl.intensity = 2.2 + 0.6 * Math.sin(t * 4);
    }
    for (const ph of lv.phones) ph.children[0].material.opacity = 0.6 + 0.3 * Math.sin(t * 5);
  }
  /** the camera must not end up inside a wall: shorten the boom to the first blocking collider (cheap 2D march) */
  function boom(tx, ty, tz, cx, cy, cz) {
    let k = 1;
    const cols = scenario === 'exam' ? [] : lv.colliders;
    for (let i = 1; i <= 10; i++) {
      const f = i / 10;
      const x = tx + (cx - tx) * f;
      const y = ty + (cy - ty) * f;
      const z = tz + (cz - tz) * f;
      for (const c of cols) if ((c.h || 1.2) > y - 0.2 && Math.abs(x - c.x) < c.hx + 0.25 && Math.abs(z - c.z) < c.hz + 0.25) {
        k = Math.max(0.25, f - 0.12);
        return k;
      }
    }
    return k;
  }

  const size = {w: 1, h: 1};
  function resize(w, h, pr) {
    size.w = w;
    size.h = h;
    renderer.setPixelRatio(pr);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(pr);
    composer.setSize(w, h);
    bloom.resolution.set(Math.max(64, (w * pr) / 2), Math.max(64, (h * pr) / 2));
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  function render() {
    renderer.info.reset();
    if (bloomOn) composer.render();
    else renderer.render(active, camera);
  }
  const pv = new THREE.Vector3();
  function project(x, y, z, out) {
    pv.set(x, y, z).project(camera);
    out.x = (pv.x * 0.5 + 0.5) * size.w;
    out.y = (-pv.y * 0.5 + 0.5) * size.h;
    out.vis = pv.z > -1 && pv.z < 1;
    return out;
  }
  const collideOut = [0, 0];
  function collide(x, z, r) {
    // push the point out of every box collider (walls, tripods, teammates, truck, tent; desks in the exam room)
    const exam = scenario === 'exam';
    for (const c of exam ? room.colliders : lv.colliders) {
      const dx = x - c.x;
      const dz = z - c.z;
      const ox = c.hx + r - Math.abs(dx);
      const oz = c.hz + r - Math.abs(dz);
      if (ox > 0 && oz > 0) {
        if (ox < oz) x += Math.sign(dx || 1) * ox;
        else z += Math.sign(dz || 1) * oz;
      }
    }
    const B = exam ? room.bounds : level?.site || SITE;
    collideOut[0] = Math.min(B.maxX, Math.max(B.minX, x));
    collideOut[1] = Math.min(B.maxZ, Math.max(B.minZ, z));
    return collideOut;
  }
  function dispose() {
    if (playerRoot.parent) playerRoot.parent.remove(playerRoot);
    if (kitBuilt) kitBuilt.dispose();
    if (studio) studio.scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
    });
    clearLevel();
    scene.traverse((o) => {
      if (o.geometry) o.geometry.dispose();
      if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
    });
    for (const d of disposables) d.dispose && d.dispose();
    for (const t2 of [diff, norm, rough]) t2 && t2.dispose();
    composer.renderTarget1?.dispose();
    composer.renderTarget2?.dispose();
    bloom.dispose?.();
    renderer.dispose();
    renderer.forceContextLoss();
  }

  return {
    renderer, scene, camera, oledCanvas, oledTex, seeker,
    loadLevel, groundAt, update, render, resize, project, collide, addBeacon, addMark, revealPhone,
    setPlayer, setScenario, showcase, step, puff, plantFlag, boom, setSeekerModel, setFlagModel, setStudioTint, snapshot, useKit,
    get kit() { return kit; },
    dropFar(on) {
      if (kitBuilt) kitBuilt.dropFar(on);
    },
    oledUpdated() {
      oledTex.needsUpdate = true;
      oledTexGlb.needsUpdate = true;
    },
    flashLed() { ledFlash = 1; },
    get scenario() { return scenario; },
    get npcs() { return lv.npcs; },
    get colliders() { return lv.colliders; },
    get level() { return level; },
    setBloom(on) { bloomOn = on; },
    get bloom() { return bloomOn; },
    setShadows(on) {
      renderer.shadowMap.enabled = on;
      sun.castShadow = on;
      scene.traverse((o) => {
        if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => (m.needsUpdate = true));
      });
    },
    dispose,
  };
}
