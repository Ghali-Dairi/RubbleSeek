// RubbleSeek S5 — interactive 3D build guide.
// Model: handheld.glb (cad/build_devices.py, exported at its frame-1 pose; we subtract the keyed lifts to get the mounted pose).
// Wires: rebuilt here from the CAD wire table (the GLB only carries empty wire nodes).
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { STEPS, PARTS, INFO, WIRES, QUIZ, PINS, FAULTS, TROUBLE, HEADER_L, HEADER_R, USED_PINS, FLASH_PINS, BOOT_PINS, LID_LIFT } from "./steps.js";
import { Gfx, renderOled, displayMessage, paint, FW } from "./oled.js";
import { Seeker, C, proximityLevel, distanceRange, beepHz, beepPeriod } from "./fw.js";

// ================================================================ basics
const $ = s => document.querySelector(s);
const RM = matchMedia("(prefers-reduced-motion: reduce)").matches;
const params = new URLSearchParams(location.search);
if (params.get("from") === "app") document.body.classList.add("from-app");
const isDesk = () => innerWidth >= 900;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const easeIO = t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = t => 1 - Math.pow(1 - t, 3);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const B = (x, y, z) => new THREE.Vector3(x, z, -y);          // Blender mm (z up) -> world mm (y up)
const now = () => performance.now();

// ---------------------------------------------------------------- persistence (never let storage break the page)
const KEY = "rubbleseek.guide.v1";
let store = { done: {}, tasks: {}, quiz: {}, step: 0 };
try { const s = JSON.parse(localStorage.getItem(KEY) || "null"); if (s && typeof s === "object") store = Object.assign(store, s); } catch (e) { /* private mode */ }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* ignore */ } };

// ================================================================ renderer, scene, camera
const canvas = $("#gl");
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
renderer.setPixelRatio(Math.min(devicePixelRatio || 1, isDesk() ? 2 : 1.75));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0d0e);
scene.fog = new THREE.Fog(0x0a0d0e, 520, 1500);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.62;

const camera = new THREE.PerspectiveCamera(32, 1, 2, 4000);
camera.position.set(160, 140, 220);
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true; controls.dampingFactor = 0.08;
controls.minDistance = 30; controls.maxDistance = 700;
controls.maxPolarAngle = Math.PI * 0.54;
controls.target.set(0, 40, 0);
controls.autoRotateSpeed = 0.9;

// lights
const key = new THREE.DirectionalLight(0xfff4e6, 2.1);
key.position.set(-140, 280, 170); key.castShadow = true;
key.shadow.mapSize.set(isDesk() ? 2048 : 1024, isDesk() ? 2048 : 1024);
Object.assign(key.shadow.camera, { left: -190, right: 190, top: 190, bottom: -190, near: 50, far: 800 });
key.shadow.bias = -0.0004; key.shadow.normalBias = 0.35; key.shadow.radius = 4;
scene.add(key, key.target);
const rim = new THREE.DirectionalLight(0x7fb8ff, 0.9); rim.position.set(160, 120, -220); scene.add(rim);
scene.add(new THREE.HemisphereLight(0xdde6ea, 0x0a0d0e, 0.35));

// ground: dark instrument floor with a fading mm grid + contact shadow
const ground = new THREE.Mesh(new THREE.PlaneGeometry(3000, 3000), new THREE.ShaderMaterial({
  uniforms: { cBase: { value: new THREE.Color(0x0c1113) }, cLine: { value: new THREE.Color(0x1b2428) }, cMajor: { value: new THREE.Color(0x26333a) }, cFog: { value: new THREE.Color(0x0a0d0e) } },
  vertexShader: "varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }",
  fragmentShader: `varying vec3 vW; uniform vec3 cBase, cLine, cMajor, cFog;
    float grid(float s, float w){ vec2 g = abs(fract(vW.xz / s - .5) - .5) / fwidth(vW.xz / s); return 1. - min(min(g.x, g.y) / w, 1.); }
    void main(){ float r = length(vW.xz); vec3 c = cBase; c = mix(c, cLine, grid(10., 1.) * .8); c = mix(c, cMajor, grid(50., 1.2));
      c = mix(c, cFog, smoothstep(160., 620., r)); gl_FragColor = vec4(c, 1.); }`,
}));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.4; scene.add(ground);
const shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), new THREE.ShadowMaterial({ opacity: 0.42 }));
shadowCatcher.rotation.x = -Math.PI / 2; shadowCatcher.position.y = -0.3; shadowCatcher.receiveShadow = true; scene.add(shadowCatcher);

// bloom only where the GPU can afford it (desktop); phones get emissive + sprites only
// Loaded lazily and optional: phones never download it, and a failed request only costs the glow.
let composer = null, bloom = null, composerLoading = false;
async function makeComposer() {
  if (!isDesk() || composer || composerLoading) return;
  composerLoading = true;
  try {
    const [{ EffectComposer }, { RenderPass }, { UnrealBloomPass }, { OutputPass }] = await Promise.all([
      import("three/addons/postprocessing/EffectComposer.js"), import("three/addons/postprocessing/RenderPass.js"),
      import("three/addons/postprocessing/UnrealBloomPass.js"), import("three/addons/postprocessing/OutputPass.js")]);
    const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
    const c = new EffectComposer(renderer, rt);
    c.addPass(new RenderPass(scene, camera));
    bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.24, 0.4, 0.95);
    c.addPass(bloom);
    c.addPass(new OutputPass());
    c.setPixelRatio(renderer.getPixelRatio()); c.setSize(innerWidth, innerHeight);
    composer = c;
  } catch (e) { composerLoading = false; /* no bloom: plain renderer */ }
}

// ================================================================ OLED screen texture, LED glow, beep ring, radar rings
const oledCanvas = document.createElement("canvas"); oledCanvas.width = 512; oledCanvas.height = 256;
const oledCtx = oledCanvas.getContext("2d");
paint(oledCtx, null, false);
const oledTex = new THREE.CanvasTexture(oledCanvas);
oledTex.colorSpace = THREE.SRGBColorSpace; oledTex.flipY = false; oledTex.anisotropy = 4;
const screenMat = new THREE.MeshBasicMaterial({ map: oledTex, toneMapped: false });
let lastFrame = null, lastFrameOn = false;
const previews = new Set();                                  // sheet canvases mirroring the OLED
function showFrame(px, on) {
  lastFrame = px ? px.slice() : null; lastFrameOn = on;
  paint(oledCtx, lastFrame, on); oledTex.needsUpdate = true;
  for (const c of previews) { if (!c.isConnected) { previews.delete(c); continue; } paint(c.getContext("2d"), lastFrame, on); }
}

function glowTexture(rgb) {
  const c = document.createElement("canvas"); c.width = c.height = 64;
  const g = c.getContext("2d"), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.25, `rgba(${rgb},.55)`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
const ledGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture("255,70,50"), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, toneMapped: false }));
ledGlow.scale.set(22, 22, 1); ledGlow.visible = false; scene.add(ledGlow);
const ringGeo = new THREE.RingGeometry(0.86, 1, 48);
const beepRings = [];
function beepRing(pos, color = 0xffb020, size = 16) {
  const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: .9, side: THREE.DoubleSide, depthWrite: false, toneMapped: false }));
  m.rotation.x = -Math.PI / 2; m.position.copy(pos); scene.add(m);
  beepRings.push({ m, t0: now(), dur: RM ? 1 : 700, size });
}

// ================================================================ model
const parts = {};                  // key -> { key, nodes, base[], meshes[], state, fly, dz, ... }
const meshes = [];                 // pickable meshes
let model = null, lidRig = null, ledMesh = null, ledMat = null, capNode = null, pinMarkers = null;
const rig = { x: 0, y: 0.046 + LID_LIFT, rx: 0 }, rigTween = { from: null, to: null, t0: 0, dur: 0 };
const ghostMat = new THREE.MeshBasicMaterial({ color: 0x4aa3ff, transparent: true, opacity: 0.05, depthWrite: false });
const ghostLine = new THREE.LineBasicMaterial({ color: 0x4aa3ff, transparent: true, opacity: 0.32, depthWrite: false });
const shellLine = new THREE.LineBasicMaterial({ color: 0xffb020, transparent: true, opacity: 0.26, depthWrite: false });
const AMBER = new THREE.Color(0xffb020), HOT = new THREE.Color(0xff3b30);

const loader = new GLTFLoader();
// one model file; retried twice because flaky local servers sometimes reset the first big request
function loadModel(attempt = 0) {
  loader.load("handheld.glb", gltf => { setupModel(gltf.scene); }, ev => {
    if (ev.total) { const p = Math.round(ev.loaded / ev.total * 100); $("#loadBar").style.width = p + "%"; $("#loadPct").textContent = p + " %"; }
  }, err => {
    if (attempt < 2) { setTimeout(() => loadModel(attempt + 1), 600 * (attempt + 1)); return; }
    $("#loadPct").textContent = "Could not load handheld.glb. Open this page through a local server (python3 -m http.server in app/).";
    console.error(err);
  });
}
loadModel();

function setupModel(root) {
  model = root; model.scale.setScalar(1000);                 // metres -> mm
  scene.add(model);
  for (const n of ["floor", "cam_rig", "focus"]) { const o = model.getObjectByName(n); if (o) o.visible = false; }
  for (const w of model.children.filter(c => /^w\d+_/.test(c.name))) w.visible = false;
  lidRig = new THREE.Group(); lidRig.name = "lidRig"; model.add(lidRig);
  lidRig.position.set(0, 0.046, 0);
  model.updateMatrixWorld(true);
  for (const [k, def] of Object.entries(PARTS)) {
    const p = parts[k] = { key: k, def, nodes: [], base: [], meshes: [], state: "mounted", fly: null, flyOff: new THREE.Vector3(), mountedWorld: [] };
    for (const name of def.nodes) {
      const node = model.getObjectByName(name);
      if (!node) { console.warn("missing node", name); continue; }
      node.position.y -= def.lift;
      if (def.group === "lid") { model.updateMatrixWorld(true); lidRig.attach(node); }
      p.nodes.push(node); p.base.push(node.position.clone());
      node.traverse(o => {
        if (!o.isMesh) return;
        o.userData.part = k; o.userData.orig = o.material; o.castShadow = true; o.receiveShadow = true;
        if (o.name === "oled_screen") {
          // the CAD box has no UVs: project x/z onto the 128x64 frame (row 0 = back edge, the top of the lid layout)
          const pa = o.geometry.attributes.position, uv = new Float32Array(pa.count * 2);
          for (let i = 0; i < pa.count; i++) { uv[2 * i] = (pa.getX(i) + 0.011) / 0.022; uv[2 * i + 1] = (pa.getZ(i) + 0.0055) / 0.011; }
          o.geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
          o.userData.orig = screenMat; o.material = screenMat; o.castShadow = false; o.receiveShadow = false;
        }
        if (o.name === "led") { ledMesh = o; ledMat = o.material.clone(); ledMat.emissive = new THREE.Color(0xff3b30); ledMat.emissiveIntensity = 0; o.material = o.userData.orig = ledMat; }
        p.meshes.push(o); meshes.push(o);
      });
    }
  }
  capNode = model.getObjectByName("btn_cap");
  if (capNode) capNode.userData.baseY = capNode.position.y;
  // mounted world positions (lid closed, nothing exploded): the wire table is defined in this pose
  applyRig(); model.updateMatrixWorld(true);
  for (const p of Object.values(parts)) p.mountedWorld = p.nodes.map(n => n.getWorldPosition(new THREE.Vector3()));
  buildPinMarkers();
  buildWires();
  for (const st of ["ghost", "shell", "current"]) { Object.values(parts).forEach(p => setPartState(p, st)); renderer.compile(scene, camera); }
  for (const w of Object.values(wires)) { w.mesh.visible = true; updateWireGeo(w); }
  renderer.compile(scene, camera);
  for (const w of Object.values(wires)) w.mesh.visible = false;
  rig.y = 0.046 + LID_LIFT;
  layout();
  goTo(clamp(hashStep() ?? store.step ?? 0, 0, STEPS.length - 1), true);
  $("#loader").classList.add("gone");
  setTimeout(() => $("#loader").remove(), 700);
}

// ---------------------------------------------------------------- materials per state
function edgesOf(m) {
  if (!m.userData.edges) {
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(m.geometry, 30), ghostLine);
    e.raycast = () => {}; e.visible = false; m.add(e); m.userData.edges = e;
  }
  return m.userData.edges;
}
function hiMat(m) {
  if (!m.userData.hi) {
    // highlight = the part's own material + an amber Fresnel rim (reads as a glow on dark and textured parts alike)
    const h = m.userData.orig.clone();
    h.userData.rim = { value: new THREE.Color(0xffb020).multiplyScalar(0.9) };
    h.onBeforeCompile = sh => {
      sh.uniforms.uRim = h.userData.rim;
      sh.fragmentShader = "uniform vec3 uRim;\n" + sh.fragmentShader.replace("#include <emissivemap_fragment>",
        "#include <emissivemap_fragment>\n float rimF = 1.0 - abs(dot(normalize(normal), normalize(vViewPosition)));\n totalEmissiveRadiance += uRim * (0.035 + pow(rimF, 2.2));");
    };
    h.customProgramCacheKey = () => "rim";
    m.userData.hi = h;
  }
  return m.userData.hi;
}
function shellMat(m) {
  if (!m.userData.shell) {
    // flat, faint tint: a lit transparent PLA shell stacks its inner and outer walls into a solid amber block
    const s = new THREE.MeshBasicMaterial({ color: m.userData.part === "case" ? 0xffb020 : 0x9fb6c2, transparent: true, opacity: m.userData.part === "case" ? 0.014 : 0.03, depthWrite: false, toneMapped: false });
    m.userData.shell = s;
  }
  return m.userData.shell;
}
function setPartState(p, state) {
  p.state = state;
  for (const m of p.meshes) {
    const isScreen = m.material === screenMat || m.userData.orig === screenMat;
    m.visible = state !== "hidden";
    const e = (state === "ghost" || state === "shell") ? edgesOf(m) : m.userData.edges;
    if (e) { e.visible = state === "ghost" || state === "shell"; e.material = state === "shell" ? shellLine : ghostLine; }
    if (state === "ghost") { m.material = ghostMat; m.castShadow = false; }
    else if (state === "shell") { m.material = shellMat(m); m.castShadow = false; }
    else if (state === "current") { m.material = isScreen || m === ledMesh ? m.userData.orig : hiMat(m); m.castShadow = true; }
    else { m.material = m.userData.orig; m.castShadow = true; }
  }
}

// ---------------------------------------------------------------- ESP32 pin markers (step 2)
function buildPinMarkers() {
  const esp = parts.esp32.nodes[0]; if (!esp) return;
  pinMarkers = new THREE.Group(); esp.add(pinMarkers);
  const geo = new THREE.SphereGeometry(0.62, 14, 10);
  const mk = color => new THREE.MeshBasicMaterial({ color, toneMapped: false });
  const mUsed = mk(0xffb020), mFlash = mk(0x56636a), mBoot = mk(0xff4d3a);
  const add = (name, i, rowY) => {
    const mat = USED_PINS[name] ? mUsed : FLASH_PINS.includes(name) ? mFlash : BOOT_PINS.includes(name) ? mBoot : null;
    if (!mat) return;
    const s = new THREE.Mesh(geo, mat);
    const bx = -24 - 22.86 + 2.54 * i, by = rowY, bz = 17 + 8.5 + 2.0;
    s.position.set((bx + 24) / 1000, (bz - 17) / 1000, -(by + 8) / 1000).multiplyScalar(1);
    s.scale.setScalar(1 / 1000); s.raycast = () => {};
    pinMarkers.add(s);
  };
  HEADER_L.forEach((n, i) => add(n, i, -8 + 12.7));
  HEADER_R.forEach((n, i) => add(n, i, -8 - 12.7));
  pinMarkers.visible = false;
}

// ================================================================ wires
const wires = {};
const hintMat = new THREE.MeshBasicMaterial({ color: 0xcfe3ef, transparent: true, opacity: 0.26, depthWrite: false });
const TUB = 64, RAD = 6;
function buildWires() {
  for (const w of WIRES) {
    const pts0 = w.pts.map(p => B(...p));
    const mat = new THREE.MeshPhysicalMaterial({ color: new THREE.Color(w.color), roughness: 0.34, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.3, emissive: new THREE.Color(0), emissiveIntensity: 1 });
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), mat);
    mesh.castShadow = true; mesh.visible = false; mesh.raycast = () => {};
    scene.add(mesh);
    wires[w.id] = { def: w, pts0, mesh, mat, curve: null, key: "", state: "hidden", prog: 0, t0: 0, fault: false };
  }
}
function partDisp(key) {
  const p = parts[key]; if (!p || !p.nodes[0]) return new THREE.Vector3();
  return p.nodes[0].getWorldPosition(new THREE.Vector3()).sub(p.mountedWorld[0]);
}
function updateWireGeo(w) {
  const a = partDisp(w.def.from), b = partDisp(w.def.to);
  const k = [a.x, a.y, a.z, b.x, b.y, b.z].map(v => v.toFixed(2)).join(",");
  if (k === w.key && w.curve) return;
  w.key = k;
  const n = w.pts0.length;
  const pts = w.pts0.map((p, i) => { const t = i / (n - 1), s = t * t * (3 - 2 * t); return p.clone().add(a.clone().lerp(b, s)); });
  w.curve = new THREE.CatmullRomCurve3(pts, false, "centripetal");
  const g = new THREE.TubeGeometry(w.curve, TUB, 0.62, RAD, false);
  w.mesh.geometry.dispose(); w.mesh.geometry = g;
  setWireDraw(w);
}
function setWireDraw(w) {
  const total = TUB * RAD * 6;
  const p = w.state === "hint" ? 1 : w.prog;
  w.mesh.geometry.setDrawRange(0, Math.max(0, Math.round(p * TUB)) * RAD * 6);
  if (p >= 1) w.mesh.geometry.setDrawRange(0, total);
}
function setWire(id, state, animate = false) {
  const w = wires[id]; if (!w) return;
  if (state === "drawn" && animate && !RM && w.state !== "drawn") { w.state = "drawing"; w.prog = 0; w.t0 = now(); }
  else { w.state = state; w.prog = state === "drawn" ? 1 : 0; }
  w.mesh.visible = state !== "hidden";
  w.mesh.material = state === "hint" ? hintMat : w.mat;
  w.mesh.castShadow = state !== "hint";
  if (w.curve) setWireDraw(w);
}
function setWireFault(id, on) {
  const w = wires[id]; if (!w) return;
  w.fault = on;
  w.mat.color.set(on ? 0xff3b30 : w.def.color);
  if (!on) w.mat.emissive.setRGB(0, 0, 0);
}

// ================================================================ layout: the 3D view lives in the part of the screen the panel does not cover
let view = { x: 0, y: 0, w: innerWidth, h: innerHeight };
let sheetVis = 0;
function sheetSnaps() {
  const H = innerHeight, top = $(".top").offsetHeight;
  const full = H - top - 6;
  return { min: 150, peek: Math.round(clamp(H * 0.47, 260, full - 120)), full };
}
function layout() {
  const W = innerWidth, H = innerHeight, top = $(".top").offsetHeight;
  renderer.setSize(W, H, false);
  if (isDesk()) {
    const panel = $("#sheet").offsetWidth || 440;
    view = { x: 0, y: top + 56, w: W - panel, h: H - top - 56 };
  } else {
    const s = sheetSnaps();
    if (!sheetVis) sheetVis = s.peek;
    setSheet(clamp(sheetVis, s.min, s.full), false);
    const vis = Math.min(sheetVis, s.peek);
    view = { x: 0, y: top + 58, w: W, h: Math.max(120, H - top - 58 - vis) };
  }
  camera.aspect = view.w / view.h;
  camera.setViewOffset(view.w, view.h, -view.x, -view.y, W, H);
  camera.updateProjectionMatrix();
  if (isDesk()) makeComposer();
  if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(W, H); }
}
function fitDistance(r) {
  const v = THREE.MathUtils.degToRad(camera.fov);
  const h = 2 * Math.atan(Math.tan(v / 2) * camera.aspect);
  return r / Math.sin(Math.min(v, h) / 2);
}
addEventListener("resize", () => { layout(); if (curPose) flyTo(curPose, 0); });

// ---------------------------------------------------------------- camera flights
let flight = null, curPose = null;
function poseToCam(pose) {
  const t = new THREE.Vector3(...pose.t), d = fitDistance(pose.r);
  const az = THREE.MathUtils.degToRad(pose.az), el = THREE.MathUtils.degToRad(pose.el);
  return { t, d, az, el };
}
function flyTo(pose, dur = 1400) {
  curPose = pose;
  const g = poseToCam(pose);
  const off = camera.position.clone().sub(controls.target);
  const d0 = off.length(), el0 = Math.asin(clamp(off.y / d0, -1, 1)), az0 = Math.atan2(off.x, off.z);
  let daz = g.az - az0; daz = Math.atan2(Math.sin(daz), Math.cos(daz));
  flight = { t0: now(), dur: RM ? 0 : dur, from: { t: controls.target.clone(), d: d0, az: az0, el: el0 }, to: { t: g.t, d: g.d, az: az0 + daz, el: g.el } };
  stepFlight(flight.dur === 0 ? 1 : 0);
}
function stepFlight(force) {
  if (!flight) return;
  const k = force ?? clamp((now() - flight.t0) / Math.max(1, flight.dur), 0, 1);
  const e = easeIO(k), f = flight.from, t = flight.to;
  const tgt = f.t.clone().lerp(t.t, e);
  const d = Math.exp(THREE.MathUtils.lerp(Math.log(f.d), Math.log(t.d), e));
  // lift the arc a little mid-flight: reads as a camera move, not a zoom
  const el = THREE.MathUtils.lerp(f.el, t.el, e) + Math.sin(e * Math.PI) * 0.12 * (1 - Math.abs(t.el - f.el));
  const az = THREE.MathUtils.lerp(f.az, t.az, e);
  controls.target.copy(tgt);
  camera.position.set(tgt.x + d * Math.cos(el) * Math.sin(az), tgt.y + d * Math.sin(el), tgt.z + d * Math.cos(el) * Math.cos(az));
  camera.lookAt(tgt);
  if (k >= 1) flight = null;
}
controls.addEventListener("start", () => { flight = null; controls.autoRotate = false; });

// ================================================================ step state
let cur = -1, isolated = null, xray = false, explodeTarget = 0, explodeCur = 0;
function hashStep() { const m = location.hash.match(/step-?(\d+)/); return m ? +m[1] : null; }

function stepPartState(key, i) {
  const s = STEPS[i];
  if (isolated) return key === isolated ? "current" : "ghost";
  if (s.key === "print") return s.show.includes(key) ? "current" : "hidden";
  const shellKeys = ["case", "lid", "band", "screws"];
  if (s.show === "all") {
    if (xray && ["case", "lid", "band"].includes(key)) return "shell";
    return s.current.includes(key) ? "current" : "mounted";
  }
  if (key === "case") return "shell";
  if (shellKeys.includes(key)) return key === "lid" ? "shell" : "ghost";
  if (s.show.includes(key)) return s.current.includes(key) ? "current" : "mounted";
  return "ghost";
}
function applyStates(i, animateNew) {
  const s = STEPS[i];
  Object.values(parts).forEach(p => {
    const st = stepPartState(p.key, i);
    setPartState(p, st);
    if (animateNew && st === "current" && s.key !== "print" && !isolated) startFly(p, s.current.indexOf(p.key));
  });
  if (pinMarkers) pinMarkers.visible = s.key === "esp32" && !isolated;
}
function startFly(p, order) {
  if (RM) return;
  const v = new THREE.Vector3(0, 0.07, 0);
  if (p.def.group === "lid") v.set(0, -0.032, 0);
  if (p.key === "powerbank") v.set(-0.13, 0.012, 0);
  if (p.key === "antenna") v.set(0.07, 0.02, 0);
  if (p.key === "screws") v.set(0, 0.022, 0);
  if (["lid", "band"].includes(p.key)) return;              // the lid travels with its rig
  p.fly = { v, t0: now() + 260 + order * 220, dur: 900, spin: p.key === "screws" };
}
function rigTarget(i) {
  const s = STEPS[i];
  if (s.lid === "print") return { x: 0.15, y: 0.0026, rx: Math.PI };
  if (s.lid === "closed") return { x: 0, y: 0.046, rx: 0 };
  return { x: 0, y: 0.046 + LID_LIFT, rx: 0 };
}
function tweenRig(to, dur) {
  rigTween.from = { ...rig }; rigTween.to = to; rigTween.t0 = now(); rigTween.dur = RM ? 0 : dur;
  if (!rigTween.dur) { Object.assign(rig, to); rigTween.to = null; }
}
function applyRig() {
  if (!lidRig) return;
  const lift = STEPS[cur]?.lid === "print" ? 0 : explodeCur * 0.05;
  lidRig.position.set(rig.x, rig.y + lift, 0);
  lidRig.rotation.x = rig.rx;
}

function wireStateFor(w, i) {
  const s = STEPS[i], d = w.def;
  if (isolated) return "hidden";
  if (s.key === "print") return "hidden";
  const partsOk = [d.from, d.to].every(k => { const st = parts[k]?.state; return st === "mounted" || st === "current" || st === "shell"; });
  if (!partsOk) return "hidden";
  if (s.show === "all") return "drawn";
  if (d.step < i) return "drawn";
  if (d.step === i) {
    if (d.id === "ANT") return "drawn";
    const q = QUIZ[i]; const done = store.quiz[i] || [];
    const idx = q ? q.items.findIndex(it => it.wire === d.id) : -1;
    return idx >= 0 && done.includes(idx) ? "drawn" : "hint";
  }
  return "hidden";
}
function applyWires(i, animate) {
  for (const w of Object.values(wires)) {
    const st = wireStateFor(w, i);
    const anim = animate && st === "drawn" && w.def.step === i;
    setWire(w.def.id, st, anim);
    if (anim && w.def.id === "ANT") w.t0 = now() + 1300;
  }
}

function goTo(i, first = false) {
  i = clamp(i, 0, STEPS.length - 1);
  const changed = i !== cur;
  if (changed) { isolated = null; closeCard(); }
  cur = i; store.step = i; save();
  history.replaceState(null, "", "#step-" + i);
  const s = STEPS[i];
  explodeTarget = s.explode; $("#explode").value = Math.round(s.explode * 100);
  if (first || RM) explodeCur = explodeTarget;
  $(".explode").classList.toggle("off", s.key === "print");
  if (s.key === "test" && !anyFault()) setXray(false, true);
  applyStates(i, changed && !first);
  tweenRig(rigTarget(i), first ? 0 : 1300);
  applyWires(i, changed && !first);
  controls.autoRotate = !!s.turntable && !RM;
  flyTo(s.cam, first ? 0 : 1500);
  sk.audible = s.key === "mark" || s.key === "test";
  if (changed && sk.powered) sk.powerOff();
  stopGuide();
  demoScreen(s.key === "overview" ? "scan" : null);
  renderSheet(i);
  updateProgress();
  if (!isDesk() && changed && !first) setSheet(sheetSnaps().peek, true);
}

// ================================================================ labels projected from 3D
const labelsEl = $("#labels");
const labels = new Map();               // id -> { el, text, cls }
let labelsOn = true;
function label(id, html, cls, onClick) {
  let l = labels.get(id);
  if (!l) {
    const el = document.createElement("div"); el.className = "lab"; labelsEl.appendChild(el);
    l = { el, html: null, cls: null, used: true };
    el.addEventListener("click", e => { e.stopPropagation(); l.onClick && l.onClick(); });
    labels.set(id, l);
  }
  if (l.html !== html) { l.el.innerHTML = html; l.html = html; l.w = 0; }
  if (l.cls !== cls) { l.el.className = "lab " + cls; l.cls = cls; l.w = 0; }
  l.onClick = onClick; l.used = true;
  return l;
}
const tmpV = new THREE.Vector3(), tmpBox = new THREE.Box3();
function partAnchor(p) {
  tmpBox.makeEmpty();
  for (const m of p.meshes) if (m.visible) tmpBox.expandByObject(m);
  if (tmpBox.isEmpty()) return null;
  const c = tmpBox.getCenter(new THREE.Vector3()); c.y = tmpBox.max.y;
  if (p.key === "antenna") c.y = tmpBox.min.y + 70;
  return c;
}
const PRINT_NAMES = { case: "handheld_case.stl", lid: "handheld_lid.stl · top face down" };
function collectLabels() {
  for (const l of labels.values()) l.used = false;
  const out = [];
  if (!model) return out;
  const s = STEPS[cur];
  const showParts = s.key === "overview" ? Object.keys(PARTS).filter(k => !["band", "screws"].includes(k)) : (s.key === "test" ? [] : s.current.filter(k => !["band", "screws"].includes(k)));
  if (isolated) showParts.splice(0, showParts.length, isolated);
  for (const k of showParts) {
    const p = parts[k]; if (p.state === "hidden") continue;
    const pos = partAnchor(p); if (!pos) continue;
    const name = s.key === "print" ? PRINT_NAMES[k] : p.def.short;
    const cls = "part" + (s.current.includes(k) || isolated === k ? " cur" : "");
    out.push({ l: label("p:" + k, esc(name), cls, () => openCard(k)), pos, pri: s.current.includes(k) ? 5 : 1 });
  }
  // wire / pin labels for the current wiring step
  const q = QUIZ[cur];
  if (q && !isolated) {
    const done = store.quiz[cur] || [];
    q.items.forEach((it, idx) => {
      if (!it.wire) return;
      const w = wires[it.wire]; if (!w || !w.curve || w.state === "hidden") return;
      const ok = done.includes(idx);
      const espEnd = w.def.to === "esp32";
      const pos = w.curve.getPoint(espEnd ? 0.1 : 0.86);
      const html = ok ? `${esc(it.mod)} → <b>${esc(it.esp)}</b>` : `${esc(it.mod)} ?`;
      const l = label("w:" + it.wire, html, "pin" + (ok ? "" : " todo"), () => openCard(w.def.to === "esp32" ? w.def.from : w.def.to));
      l.el.style.setProperty("--c", w.def.color);
      out.push({ l, pos, pri: 3 });
      if (ok && w.def.from === "esp32") out.push({ l: label("e:" + it.wire, esc(it.esp), "pin esp", null), pos: w.curve.getPoint(0.03), pri: 0 });
    });
  }
  // faulty wires (revealed)
  for (const w of Object.values(wires)) {
    if (!w.fault || !w.curve || w.state === "hidden") continue;
    out.push({ l: label("f:" + w.def.id, "✕ " + esc(w.def.id.replace(/_/g, " ")), "pin bad", null), pos: w.curve.getPoint(0.55), pri: 4 });
  }
  return out;
}
function placeLabels() {
  const items = collectLabels();
  for (const [id, l] of labels) if (!l.used) { l.el.remove(); labels.delete(id); }
  if (!labelsOn) return;
  const W = innerWidth, H = innerHeight, placed = [];
  items.sort((a, b) => b.pri - a.pri);
  for (const it of items) {
    const l = it.l;
    if (!l.w) { l.w = l.el.offsetWidth; l.h = l.el.offsetHeight; }
    tmpV.copy(it.pos).project(camera);
    let x = (tmpV.x * 0.5 + 0.5) * W, y = (-tmpV.y * 0.5 + 0.5) * H;
    const inView = tmpV.z < 1 && x > view.x + 4 && x < view.x + view.w - 8 && y > view.y + 14 && y < view.y + view.h - 10;
    if (!inView) { l.el.classList.add("hide"); continue; }
    let rx = x - 6, ry = y - l.h / 2, ok = false;
    for (const dy of [0, -(l.h + 3), l.h + 3, -2 * (l.h + 3), 2 * (l.h + 3)]) {
      const r = { x: rx, y: ry + dy, w: l.w, h: l.h };
      if (r.x + r.w > view.x + view.w - 4) r.x = view.x + view.w - 4 - r.w;
      if (r.y < view.y + 2 || r.y + r.h > view.y + view.h - 2) continue;
      if (!placed.some(p => r.x < p.x + p.w + 3 && r.x + r.w + 3 > p.x && r.y < p.y + p.h + 2 && r.y + r.h + 2 > p.y)) { placed.push(r); rx = r.x; ry = r.y; ok = true; break; }
    }
    l.el.classList.toggle("hide", !ok);
    if (ok) l.el.style.transform = `translate(${rx.toFixed(1)}px, ${ry.toFixed(1)}px)`;
  }
}

// ================================================================ picking, info card, MARK cap
const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
function pick(ev) {
  const r = canvas.getBoundingClientRect();
  ndc.set((ev.clientX - r.left) / r.width * 2 - 1, -(ev.clientY - r.top) / r.height * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const hit = ray.intersectObjects(meshes.filter(m => m.visible), false)[0];
  return hit ? hit.object.userData.part : null;
}
let down = null, capDown = false;
canvas.addEventListener("pointerdown", ev => {
  down = { x: ev.clientX, y: ev.clientY, t: now() };
  if (sk.powered && pick(ev) === "button") {
    controls.enabled = false; capDown = true; pressCap(true); markDown();
    canvas.setPointerCapture(ev.pointerId);
  }
});
canvas.addEventListener("pointerup", ev => {
  if (capDown) { capDown = false; controls.enabled = true; pressCap(false); markUp(); return; }
  if (!down) return;
  const moved = Math.hypot(ev.clientX - down.x, ev.clientY - down.y);
  if (moved < 7 && now() - down.t < 600) {
    const k = pick(ev);
    if (k) openCard(k); else closeCard();
  }
  down = null;
});
canvas.addEventListener("pointercancel", () => { if (capDown) { capDown = false; controls.enabled = true; pressCap(false); markUp(); } });
let capT = 0, capTarget = 0;
function pressCap(on) { capTarget = on ? 1 : 0; }

let cardPart = null;
function openCard(k) {
  const info = INFO[k], p = PARTS[k]; if (!info || !p) return;
  cardPart = k;
  $("#cardEyebrow").textContent = { mounted: "Mounted", current: "This step", ghost: "Not mounted yet", shell: "Printed part", hidden: "" }[parts[k].state] || "Part";
  $("#cardTitle").textContent = p.name;
  $("#cardRole").textContent = info.role;
  $("#cardRows").innerHTML = info.rows.map(([a, b]) => `<dt>${esc(a)}</dt><dd>${esc(b)}</dd>`).join("");
  $("#cardWarn").innerHTML = info.warn.map((w, i) => `<li class="${info.danger && i === 0 ? "danger" : ""}">${esc(w)}</li>`).join("");
  $("#cardIsolate").textContent = isolated === k ? "Show all" : "Isolate";
  $("#card").classList.toggle("compact", isolated === k);
  $("#card").hidden = false; $("#card").scrollTop = 0;
}
function closeCard() { $("#card").hidden = true; if (isolated) { isolated = null; applyStates(cur, false); applyWires(cur, false); flyTo(STEPS[cur].cam, 900); } cardPart = null; }
$("#cardClose").addEventListener("click", closeCard);
$("#cardIsolate").addEventListener("click", () => {
  if (!cardPart) return;
  if (isolated === cardPart) { closeCard(); return; }
  isolated = cardPart; controls.autoRotate = false;
  applyStates(cur, false); applyWires(cur, false);
  const p = parts[cardPart]; tmpBox.makeEmpty(); p.meshes.forEach(m => tmpBox.expandByObject(m));
  const c = tmpBox.getCenter(new THREE.Vector3()), sz = tmpBox.getSize(new THREE.Vector3()).length();
  const pose = curPose || STEPS[cur].cam;
  flyTo({ t: [c.x, c.y, c.z], az: pose.az, el: Math.max(pose.el, 30), r: Math.max(22, sz * 0.62) }, 1000);
  curPose = STEPS[cur].cam;
  $("#cardIsolate").textContent = "Show all";
  $("#card").classList.add("compact");
});

// ================================================================ audio (Web Audio): buzzer = square wave like the passive buzzer
let actx = null, soundOn = true;
function audio() {
  if (!actx) { try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { actx = null; } }
  if (actx && actx.state === "suspended") actx.resume().catch(() => {});
  return actx;
}
addEventListener("pointerdown", () => audio(), { once: true, capture: true });
function tone(hz, ms, type = "square", gain = 0.045, slideTo = 0) {
  if (!soundOn) return;
  const a = audio(); if (!a || a.state !== "running") return;
  const o = a.createOscillator(), g = a.createGain(), t = a.currentTime;
  o.type = type; o.frequency.setValueAtTime(hz, t);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + ms / 1000);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.004);
  g.gain.setValueAtTime(gain, t + ms / 1000 - 0.008); g.gain.linearRampToValueAtTime(0, t + ms / 1000);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + ms / 1000 + 0.02);
}
const sfx = { ok: () => tone(880, 70, "sine", 0.05, 1320), bad: () => tone(170, 140, "sawtooth", 0.035) };
function grillePos() { return lidRig ? lidRig.localToWorld(new THREE.Vector3(0.034, 0.0028, 0.018)) : new THREE.Vector3(); }
function buzz(hz, ms) {
  tone(hz, ms);
  if (lidRig && STEPS[cur].lid !== "print") beepRing(grillePos(), 0xffb020, 10 + hz / 200);
  document.querySelectorAll(".grill").forEach(g => { g.classList.add("beep"); setTimeout(() => g.classList.remove("beep"), Math.max(80, ms)); });
}

// ================================================================ simulated seeker
const serialLog = [];
let ledState = false;
const sk = new Seeker({
  line(text, cls) {
    serialLog.push([text, cls]); if (serialLog.length > 400) serialLog.shift();
    const c = $("#console"); if (c) { appendLine(c, text, cls); }
    const mini = $("#miniConsole"); if (mini) { appendLine(mini, text, cls); while (mini.childElementCount > 7) mini.firstChild.remove(); }
  },
  frame(px, on) { if (!demoOn || sk.powered) showFrame(px, on); },
  led(on) { setLed(on); },
  beep(hz, ms) { buzz(hz, ms); },
  state() { updateBenchUi(); },
});
function appendLine(c, text, cls) {
  const d = document.createElement("div"); if (cls) d.className = cls; d.textContent = text || " ";
  c.appendChild(d); while (c.childElementCount > 400) c.firstChild.remove(); c.scrollTop = c.scrollHeight;
}
function setLed(on) {
  ledState = on;
  if (ledMat) ledMat.emissiveIntensity = on ? 4 : 0;
  document.querySelectorAll(".ledv").forEach(l => l.classList.toggle("on", on));
}
// demo frames (overview hero, OLED tabs, buzzer test) when the simulated board is off
let demoOn = false;
const demoG = new Gfx();
const DEMO = {
  boot: null,
  scan: { screen: "scan", gpsQ: 3, lora: true, radio: "S", devices: 2, naive: 7, bestId: "A", bestRssi: -58, findMy: 0 },
  track: () => { const r = -58, d = distanceRange(r); return { screen: "track", gpsQ: 3, lora: true, radio: "S", trackId: "A", rssi: r, trend: 1, dmin: d.dmin, dmax: d.dmax, level: proximityLevel(r), muted: false, lost: false }; },
  found: { screen: "found", gpsQ: 3, lora: true, radio: "S", spot: 1, foundMsg: "LoRa: ACK received" },
  passkey: { screen: "passkey", gpsQ: 0, lora: true, radio: "S", passkey: 482913 },
};
let demoName = null, demoHeartbeat = null;
function demoScreen(name) {
  demoName = name;
  clearInterval(demoHeartbeat); demoHeartbeat = null;
  if (!name) { demoOn = false; if (!sk.powered) { showFrame(null, false); setLed(false); } return; }
  demoOn = true;
  if (name === "boot") displayMessage(demoG, "RubbleSeek " + FW, "starting...");
  else renderOled(demoG, typeof DEMO[name] === "function" ? DEMO[name]() : DEMO[name]);
  showFrame(demoG.px, true);
  if (!RM) demoHeartbeat = setInterval(() => { if (!sk.powered) setLed(Math.floor(now() / 500) % 2 === 1); }, 250);
}

// ---------------------------------------------------------------- buzzer test (guidance.cpp cadence: task wakes every 250 ms)
const guide = { on: false, rssi: -80, samples: [], last: 0, timer: null, auto: false, dir: 1 };
function guideTrend() {
  const t = now(); let a = 0, b = 0, na = 0, nb = 0;
  for (const s of guide.samples) { const age = t - s.t; if (age <= C.TREND_WINDOW_MS) { a += s.v; na++; } else if (age <= 2 * C.TREND_WINDOW_MS) { b += s.v; nb++; } }
  if (na < 4 || nb < 4) return 0;
  const d = a / na - b / nb; return d > C.TREND_THRESHOLD_DB ? 1 : d < -C.TREND_THRESHOLD_DB ? -1 : 0;
}
function guideTick() {
  if (!guide.on) return;
  if (guide.auto) {
    guide.rssi += guide.dir * (0.35 + Math.random() * 0.3) + (Math.random() - 0.5) * 1.2;
    if (guide.rssi > -44) guide.dir = -1; if (guide.rssi < -90) guide.dir = 1;
    const sl = $("#gRssi"); if (sl) sl.value = Math.round(guide.rssi);
  }
  const r = Math.round(guide.rssi), t = now();
  guide.samples.push({ t, v: r }); if (guide.samples.length > 40) guide.samples.shift();
  const level = proximityLevel(r);
  let beeped = false;
  if (t - guide.last >= beepPeriod(level)) { guide.last = t; buzz(beepHz(level), 60); beeped = true; guide.lastHz = beepHz(level); }
  const d = distanceRange(r);
  renderOled(demoG, { screen: "track", gpsQ: 3, lora: true, radio: "S", trackId: "A", rssi: r, trend: guideTrend(), dmin: d.dmin, dmax: d.dmax, level, muted: false, lost: false });
  demoOn = true; showFrame(demoG.px, true);
  updateGuideUi();
  guide.timer = setTimeout(guideTick, 250 + (beeped ? 60 : 0));
}
function startGuide() { if (guide.on) return; guide.on = true; guide.samples = []; guide.last = 0; guideTick(); updateGuideUi(); }
function stopGuide() { guide.on = false; guide.auto = false; clearTimeout(guide.timer); updateGuideUi(); }
function updateGuideUi() {
  const r = Math.round(guide.rssi), level = proximityLevel(r), d = distanceRange(r), per = beepPeriod(level);
  const eff = Math.ceil(per / 250) * 250 + 60;
  const set = (id, v) => { const e = document.getElementById(id); if (e) e.textContent = v; };
  set("gVal", r + " dBm"); set("gLevel", level + " %"); set("gHz", beepHz(level) + " Hz"); set("gPer", per + " ms");
  set("gEff", "≈ " + eff + " ms"); set("gDist", `${d.dmin.toFixed(0)}–${d.dmax.toFixed(0)} m`);
  set("gTrend", guide.on ? ["COLDER", "STEADY", "HOTTER"][guideTrend() + 1] : "—");
  const gi = document.querySelector(".gauge i"); if (gi) gi.style.left = level + "%";
  const b = $("#gPlay"); if (b) { b.textContent = guide.on ? "Stop" : "Play guidance"; b.classList.toggle("primary", !guide.on); }
  const a = $("#gAuto"); if (a) a.classList.toggle("on", guide.auto);
}

// ---------------------------------------------------------------- MARK press (3D cap, big button, keyboard)
let markHoldTimer = null, markT0 = 0;
function markDown() {
  markT0 = now();
  const bm = $("#bigMark"); if (bm) bm.classList.add("down");
  pressCap(true);
  if (!sk.press()) { if (sk.powered && sk.buttonStuck) toastMsg("Nothing happens: G27 is already held LOW (same leg pair)."); }
  const ring = document.querySelector("#bigMark .ring circle");
  if (ring && !RM) {
    ring.style.transition = "none"; ring.style.strokeDashoffset = 327;
    requestAnimationFrame(() => { ring.style.transition = `stroke-dashoffset ${C.BUTTON_LONG_MS}ms linear`; ring.style.strokeDashoffset = 0; });
  }
}
function markUp() {
  const bm = $("#bigMark"); if (bm) bm.classList.remove("down");
  pressCap(false);
  const ring = document.querySelector("#bigMark .ring circle"); if (ring) { ring.style.transition = "none"; ring.style.strokeDashoffset = 327; }
  sk.release();
}

// ================================================================ sheet rendering
const body = $("#sheetBody");
function renderSheet(i) {
  const s = STEPS[i];
  $("#stepNo").textContent = String(i).padStart(2, "0");
  $("#stepEyebrow").textContent = s.eyebrow;
  $("#stepTitle").textContent = s.title;
  $("#stepTime").textContent = s.minNote ? `${s.min} min +` : `${s.min} min`;
  $("#stepTime").title = s.minNote || `about ${s.min} minutes`;
  $("#prevBtn").disabled = i === 0;
  $("#nextLabel").textContent = i === STEPS.length - 1 ? (store.done[i] ? "Build complete" : "Finish build") : (store.done[i] ? "Next" : "Done · next");
  const h = [];
  h.push(`<p class="lead">${esc(s.intro)}</p>`);
  if (s.stats) h.push(`<dl class="stats">${s.stats.map(([a, b]) => `<div><dt>${esc(a)}</dt><dd>${esc(b)}</dd></div>`).join("")}</dl>`);
  if (s.rules) h.push(sec("Four rules", `<div class="rules">${s.rules.map(([a, b]) => `<div class="rule"><b>${esc(a)}</b><span>${esc(b)}</span></div>`).join("")}</div>`));
  if (s.key === "overview") h.push(sec("Explore", `<p class="lead" style="font-size:.88rem;color:var(--muted)">Drag to orbit, pinch to zoom, tap any part or label for its pins and warnings, then <b style="color:var(--ink)">Isolate</b> to see it alone. Slide <b style="color:var(--ink)">Explode</b> to pull the layers apart.</p>`));
  if (s.table) h.push(sec("Print settings", tableHtml(s.table)));
  if (s.pinout) h.push(sec("Your board · component side, USB-C down", pinoutSvg() + `<div class="legend"><span><i style="background:#ffb020"></i>used by the seeker</span><span><i style="background:#ff4d3a"></i>G0 / G12: keep free (boot)</span><span><i style="background:#56636a"></i>flash: never connect</span></div>`));
  if (s.quiz) h.push(sec(`Wire it · ${esc(QUIZ[s.quiz].module)}`, `<div class="quiz" id="quiz"></div>`));
  if (s.radio) h.push(sec("Radio (config.h)", tableHtml(s.radio)));
  if (s.addr) h.push(sec("I²C addresses", tableHtml(s.addr)));
  if (s.rails) h.push(sec("Rails", tableHtml(s.rails)));
  if (s.oled) h.push(sec("Virtual OLED · real firmware screens", oledBox("oledTabs")));
  if (s.buzzer) h.push(sec("Buzzer test · guidance.cpp", buzzerHtml()));
  if (s.legs) h.push(sec("Which two legs?", legsHtml()));
  if (s.mark) h.push(sec("MARK test", markHtml()));
  if (s.power) h.push(sec("Power-on test", powerHtml()));
  if (s.serial) h.push(sec("Serial monitor · fault injection", serialHtml()));
  if (s.tasks) {
    const t = store.tasks[i] || [];
    h.push(sec("Do this", `<ul class="tasks">${s.tasks.map((x, j) => `<li><label><input type="checkbox" data-task="${j}" ${t[j] ? "checked" : ""}><span>${fmt(x)}</span></label></li>`).join("")}</ul>`, `${t.filter(Boolean).length}/${s.tasks.length}`));
  }
  if (s.parts) h.push(sec("Parts", `<div class="tw"><table class="t"><thead><tr><th>Qty</th><th>Part</th></tr></thead><tbody>${s.parts.map(([q, a, b]) => `<tr><td>${esc(q)}</td><td>${esc(a)}${b ? `<small>${esc(b)}</small>` : ""}</td></tr>`).join("")}</tbody></table></div>`));
  if (s.mistake) h.push(`<div class="callout mistake"><b>Common mistake</b><span>${fmt(s.mistake)}</span></div>`);
  if (s.note) h.push(`<div class="callout note"><b>Note</b><span>${fmt(s.note)}</span></div>`);
  if (s.check) h.push(`<div class="check"><b>${esc(s.check.label)}</b>${s.check.mono ? `<pre>${esc(s.check.text)}</pre>` : `<p>${esc(s.check.text)}</p>`}</div>`);
  if (s.tools) h.push(sec("Tools", `<div class="chips">${s.tools.map(t => `<span class="chip">${esc(t)}</span>`).join("")}</div>`));
  if (s.key === "test") h.push(`<details class="trouble"><summary>Troubleshooting table</summary><div class="tw"><table class="t"><thead><tr><th>You see</th><th>Cause → fix</th></tr></thead><tbody>${TROUBLE.map(([a, b, c]) => `<tr><td style="white-space:normal">${esc(a)}</td><td>${esc(b)}<small>${esc(c)}</small></td></tr>`).join("")}</tbody></table></div></details>`);
  body.innerHTML = h.join("");
  body.scrollTop = 0;
  wireSheet(i);
}
const sec = (title, inner, n) => `<section class="sec"><h3>${title}${n ? `<span class="n" id="secN">${n}</span>` : ""}</h3>${inner}</section>`;
const tableHtml = rows => `<div class="tw"><table class="t"><tbody>${rows.map(([a, b]) => `<tr><td>${esc(a)}</td><td>${esc(b)}</td></tr>`).join("")}</tbody></table></div>`;
// inline code for commands and serial strings
function fmt(s) {
  return esc(s).replace(/\b(pio run -e seeker -t upload|pio device monitor -b 115200|id 5|unmute|x|s|lora=MISSING|sd=OK|button=pressed|gps_chars=0|gps_fix=no|display=MISSING)\b(?![^<]*>)/g, "<code>$1</code>");
}

function pinoutSvg() {
  const top = 34, pitch = 18, xl = 146, xr = 214, n = 19;
  let s = `<div class="pinout"><svg viewBox="0 0 360 ${top + pitch * n + 40}" role="img" aria-label="ESP32 38-pin header, USB-C at the bottom">`;
  s += `<rect x="${xl - 12}" y="${top - 22}" width="${xr - xl + 24}" height="${pitch * n + 34}" rx="8" fill="#14191c" stroke="#2a353a"/>`;
  s += `<rect x="${xl + 10}" y="${top - 12}" width="${xr - xl - 20}" height="66" rx="3" fill="#20262b" stroke="#3a454b"/><text x="180" y="${top + 26}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9" fill="#9fabb1">WROOM-32</text>`;
  s += `<rect x="163" y="${top + pitch * n + 2}" width="34" height="16" rx="4" fill="#9aa3a8"/><text x="180" y="${top + pitch * n + 32}" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9" fill="#9fabb1">USB-C</text>`;
  const pin = (name, i, left) => {
    const y = top + (n - 1 - i) * pitch + 6, x = left ? xl : xr;
    const used = USED_PINS[name], flash = FLASH_PINS.includes(name), boot = BOOT_PINS.includes(name);
    const fill = used ? "#ffb020" : flash ? "#3a454b" : "#0a0d0e", stroke = boot ? "#ff4d3a" : used ? "#ffb020" : "#56636a";
    let t = `<circle cx="${x}" cy="${y}" r="5.2" fill="${fill}" stroke="${stroke}" stroke-width="${boot ? 2 : 1.2}"/>`;
    const col = used ? "#eef2f3" : boot ? "#ff8a73" : flash ? "#56636a" : "#7d8a90";
    const tx = left ? x - 10 : x + 10, anchor = left ? "end" : "start";
    t += `<text x="${tx}" y="${y + 4}" text-anchor="${anchor}" font-family="IBM Plex Mono, monospace" font-size="12" font-weight="${used ? 600 : 400}" fill="${col}">${name}</text>`;
    const role = used ? used : boot ? "keep free" : flash ? "flash" : "";
    if (role) t += `<text x="${left ? tx - 34 : tx + 34}" y="${y + 4}" text-anchor="${anchor}" font-family="IBM Plex Sans, sans-serif" font-size="10.5" fill="${used ? "#ffb020" : boot ? "#ff8a73" : "#56636a"}">${esc(role)}</text>`;
    return t;
  };
  HEADER_L.forEach((nm, i) => { s += pin(nm, i, true); });
  HEADER_R.forEach((nm, i) => { s += pin(nm, i, false); });
  return s + "</svg></div>";
}

function oledBox(tabsId) {
  const tabs = tabsId ? `<div class="seg" id="${tabsId}">${["boot", "scan", "track", "found", "passkey"].map(k => `<button type="button" data-scr="${k}">${{ boot: "Boot", scan: "Scan", track: "Track", found: "Find", passkey: "Pair" }[k]}</button>`).join("")}</div>` : "";
  return `<div class="oledbox"><div class="oledwin"><canvas class="prev" width="512" height="256" aria-label="OLED"></canvas></div>
    <div class="lidrow"><span class="ledv${ledState ? " on" : ""}"></span><span>LED G2</span><span class="grill"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></span><span>BUZZER G25</span></div></div>${tabs}`;
}
function buzzerHtml() {
  return `${oledBox()}
  <div class="slider"><label for="gRssi"><span>Smoothed RSSI of the tracked phone</span><b id="gVal">${Math.round(guide.rssi)} dBm</b></label>
    <input id="gRssi" type="range" min="-100" max="-35" step="1" value="${Math.round(guide.rssi)}"><div class="gauge"><i style="left:${proximityLevel(Math.round(guide.rssi))}%"></i></div></div>
  <dl class="readout"><div><dt>Level</dt><dd id="gLevel">—</dd></div><div><dt>Pitch</dt><dd id="gHz">—</dd></div><div><dt>Period</dt><dd id="gPer">—</dd></div><div><dt>Real cadence</dt><dd id="gEff">—</dd></div><div><dt>Distance</dt><dd id="gDist">—</dd></div><div><dt>Trend</dt><dd id="gTrend">—</dd></div></dl>
  <div class="row"><button class="btn sm primary" id="gPlay" type="button">Play guidance</button><button class="btn sm" id="gAuto" type="button">Auto search walk</button></div>
  <p style="font-size:.8rem;color:var(--muted)">level = (RSSI + 95) · 100 / 55 · pitch = 400 + 1600 · level / 100 Hz · period = 900 − 7 · level ms. The guidance task wakes every 250 ms, so the real cadence rounds up to the next 250 ms (+60 ms beep). HOTTER/COLDER compares two 5 s windows with a 2 dB threshold.</p>`;
}
function legsHtml() {
  return `<div class="legs"><svg viewBox="0 0 150 150" id="legSvg" aria-label="4-leg switch, tap two legs">
    <line id="pairTop" x1="22" y1="40" x2="128" y2="40" stroke="#4aa3ff" stroke-width="3" stroke-dasharray="5 4" opacity="0"/>
    <line id="pairBot" x1="22" y1="110" x2="128" y2="110" stroke="#4aa3ff" stroke-width="3" stroke-dasharray="5 4" opacity="0"/>
    <rect x="30" y="30" width="90" height="90" rx="6" fill="#1b2023" stroke="#3a454b"/><circle cx="75" cy="75" r="26" fill="#d23b3b" stroke="#9e2626" stroke-width="2"/>
    ${[[1, 8, 34], [2, 120, 34], [3, 8, 104], [4, 120, 104]].map(([n, x, y]) => `<g class="leg" data-leg="${n}" role="button" tabindex="0" aria-label="leg ${n}"><rect x="${x}" y="${y}" width="22" height="12" rx="3" fill="#c9ced3" stroke="#0a0d0e"/><rect x="${x - 4}" y="${y - 8}" width="30" height="28" fill="transparent"/></g>`).join("")}
    <text x="75" y="146" text-anchor="middle" font-family="IBM Plex Mono, monospace" font-size="9" fill="#9fabb1">top view</text></svg>
    <p id="legMsg">Tap two legs to solder the G27 and GND wires on. Pick a pair that only connects when you <b>press</b>.</p></div>`;
}
function markHtml() {
  return `${oledBox()}<div class="power"><button class="switch${sk.powered ? " on" : ""}" id="pwr" type="button" aria-pressed="${sk.powered}" aria-label="Bench power"><i></i></button><span id="pwrTxt" style="font-size:.88rem;color:var(--muted)">${sk.powered ? "Bench power on" : "Bench power: plug the ESP32 into the laptop"}</span></div>
  <div class="markpad"><button class="bigmark" id="bigMark" type="button" aria-label="MARK button: click = short press, hold 1.5 s = long press"><svg class="ring" viewBox="0 0 116 116"><circle cx="58" cy="58" r="52" fill="none" stroke-dasharray="327" stroke-dashoffset="327"/></svg></button>
  <p><b>Short press</b> in SCAN tracks the closest phone; in TRACK it marks a find (2400 Hz beep, FIND line, LoRa ACK). <b>Hold 1.5 s</b> in TRACK to stop. You can also press the red cap in 3D, or <kbd>Space</kbd>.</p></div>
  <div class="console" id="miniConsole" style="height:auto;min-height:72px;max-height:150px"></div>`;
}
function powerHtml() {
  return `${oledBox()}<div class="power"><button class="switch${sk.powered ? " on" : ""}" id="pwr" type="button" aria-pressed="${sk.powered}" aria-label="Power bank switch"><i></i></button><span id="pwrTxt" style="font-size:.9rem">${sk.powered ? "Power bank on" : "Switch the power bank on"}</span></div><div id="doneCard"></div>`;
}
function serialHtml() {
  return `<div class="console" id="console" aria-live="polite"></div>
  <form class="cmdline" id="cmdForm"><input id="cmd" type="text" placeholder="type a command: x, pins, s, h…" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Serial command"><button class="btn sm" type="submit">Send</button></form>
  <div class="cmdchips">${["x", "pins", "s", "d", "h", "btn", "btn long", "id 5"].map(c => `<button type="button" data-cmd="${c}">${c}</button>`).join("")}</div>
  <p style="font-size:.84rem;color:var(--muted)">Break the build on purpose. The board power-cycles after each change; the faulty wire lights red in 3D (X-ray turns on). Read <code>x</code> and <code>pins</code>, then fix it.</p>
  <div class="faults" id="faults">${FAULTS.map(f => `<button type="button" class="fault" data-fault="${f.id}"><i></i><span>${esc(f.name)}</span></button>`).join("")}</div>
  <div id="explain"></div>
  <div class="mystery" id="mystery"><p><b>Mystery fault.</b> A random wire is broken and stays hidden. Power on, run <code>x</code> and <code>pins</code>, then name the fault.</p><div class="row"><button class="btn sm" id="mysteryBtn" type="button">Start a mystery fault</button><span id="score" style="font:500 .78rem var(--mono);color:var(--muted)"></span></div><div class="faults" id="guesses" hidden></div></div>`;
}

// ---------------------------------------------------------------- sheet interactivity
function wireSheet(i) {
  const s = STEPS[i];
  body.querySelectorAll("input[data-task]").forEach(cb => cb.addEventListener("change", () => {
    const t = store.tasks[i] || (store.tasks[i] = []); t[+cb.dataset.task] = cb.checked; save();
    const n = $("#secN"); if (n) n.textContent = `${t.filter(Boolean).length}/${s.tasks.length}`;
  }));
  body.querySelectorAll("canvas.prev").forEach(c => { previews.add(c); paint(c.getContext("2d"), lastFrame, lastFrameOn); });
  if (s.quiz) buildQuiz(i);
  const tabs = $("#oledTabs");
  if (tabs) tabs.querySelectorAll("button").forEach(b => b.addEventListener("click", () => {
    tabs.querySelectorAll("button").forEach(x => x.classList.toggle("on", x === b)); demoScreen(b.dataset.scr);
  }));
  if (tabs && !demoName) tabs.querySelector('[data-scr="scan"]').click();
  if (s.buzzer) {
    $("#gRssi").addEventListener("input", e => { guide.rssi = +e.target.value; guide.auto = false; updateGuideUi(); if (!guide.on) { demoGuideFrame(); } });
    $("#gPlay").addEventListener("click", () => { audio(); guide.on ? stopGuide() : startGuide(); });
    $("#gAuto").addEventListener("click", () => { audio(); guide.auto = !guide.auto; if (!guide.on) startGuide(); updateGuideUi(); });
    updateGuideUi(); demoGuideFrame();
  }
  if (s.legs) {
    let sel = [];
    body.querySelectorAll(".leg").forEach(g => {
      const act = () => {
        const n = +g.dataset.leg; if (sel.includes(n)) return;
        sel.push(n); g.querySelector("rect").setAttribute("fill", "#ffb020");
        if (sel.length === 2) { judgeLegs(sel); setTimeout(() => { sel = []; body.querySelectorAll(".leg rect:first-child").forEach(r => r.setAttribute("fill", "#c9ced3")); }, 2600); }
      };
      g.addEventListener("click", act); g.addEventListener("keydown", e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); act(); } });
    });
  }
  if (s.mark || s.power) {
    $("#pwr").addEventListener("click", () => { audio(); sk.powered ? sk.powerOff() : powerOn(); });
  }
  if (s.mark) {
    const bm = $("#bigMark");
    bm.addEventListener("pointerdown", e => { e.preventDefault(); audio(); bm.setPointerCapture(e.pointerId); if (!sk.powered) { toastMsg("Switch the bench power on first."); return; } markDown(); });
    bm.addEventListener("pointerup", () => { if (sk.powered) markUp(); });
    bm.addEventListener("pointercancel", () => { if (sk.powered) markUp(); });
    const mc = $("#miniConsole"); serialLog.slice(-7).forEach(([t, c]) => appendLine(mc, t, c));
  }
  if (s.serial) {
    const c = $("#console"); serialLog.forEach(([t, cl]) => appendLine(c, t, cl));
    if (!serialLog.length) appendLine(c, "(serial monitor 115200 baud — switch the power bank on, or type a command)", "sys");
    $("#cmdForm").addEventListener("submit", e => { e.preventDefault(); const v = $("#cmd").value; $("#cmd").value = ""; sk.command(v); });
    body.querySelectorAll("[data-cmd]").forEach(b => b.addEventListener("click", () => { audio(); sk.command(b.dataset.cmd); }));
    body.querySelectorAll("[data-fault]").forEach(b => b.addEventListener("click", () => toggleFault(b.dataset.fault)));
    $("#mysteryBtn").addEventListener("click", startMystery);
    updateFaultUi();
  }
  updateBenchUi();
}
function demoGuideFrame() {
  const r = Math.round(guide.rssi), d = distanceRange(r);
  renderOled(demoG, { screen: "track", gpsQ: 3, lora: true, radio: "S", trackId: "A", rssi: r, trend: guideTrend(), dmin: d.dmin, dmax: d.dmax, level: proximityLevel(r), muted: false, lost: false });
  demoOn = true; showFrame(demoG.px, true);
}
function judgeLegs([a, b]) {
  const pair = n => (n <= 2 ? "top" : "bot"), msg = $("#legMsg");
  const diag = (a + b === 5);
  $("#pairTop").setAttribute("opacity", "1"); $("#pairBot").setAttribute("opacity", "1");
  if (pair(a) === pair(b)) { sfx.bad(); msg.innerHTML = `<b style="color:var(--hot)">Same pair.</b> Legs ${a} and ${b} are joined inside the switch all the time: G27 would sit at GND forever, <code>x</code> shows <code>button=pressed</code> and MARK does nothing.`; }
  else if (diag) { sfx.ok(); msg.innerHTML = `<b style="color:var(--ok)">Diagonal — correct.</b> Legs ${a} and ${b} are on different pairs whatever way the switch is turned: they connect only while you press.`; }
  else { tone(520, 90, "sine", 0.04); msg.innerHTML = `<b style="color:var(--amber)">Works here, risky.</b> Legs ${a} and ${b} are on different pairs in this orientation, but turn the switch 90° and they become one pair. Diagonal legs are always safe.`; }
}

// ---------------------------------------------------------------- wiring quiz
let quizSel = null;
function buildQuiz(i) {
  const q = QUIZ[i], el = $("#quiz"); if (!el) return;
  const done = store.quiz[i] || (store.quiz[i] = []);
  const allDone = done.length >= q.items.length;
  el.innerHTML = `<div class="quiz-head"><span id="qCount">${done.length}/${q.items.length}</span><div class="meter"><i style="width:${done.length / q.items.length * 100}%"></i></div></div>
    <div class="qcols"><div class="qcol"><p>1 · Module pin</p>${q.items.map((it, j) => {
      const w = it.wire && wires[it.wire];
      const sw = w ? `<span class="sw" style="background:${w.def.color}"></span>` : "";
      const d = done.includes(j);
      return `<button type="button" class="qbtn${d ? " done" : ""}" data-item="${j}" ${d ? "disabled" : ""}><span>${esc(it.mod)}${d ? `<small> → ${esc(it.esp)}</small>` : ""}</span>${sw}</button>`;
    }).join("")}</div>
    <div class="qcol"><p>2 · ESP32 pin</p>${q.pins.map(p => `<button type="button" class="qbtn" data-pin="${p}"><span>${esc(p)}</span><small>${esc((PINS[p] || {}).role || "")}</small></button>`).join("")}</div></div>
    <div class="qmsg${allDone ? " ok" : ""}" id="qMsg">${allDone ? "All connected. Every wire is drawn in 3D with its pin label." : "Tap a module pin on the left, then the ESP32 pin it goes to."}</div>
    <div class="row"><button class="btn sm" id="qAuto" type="button" ${allDone ? "disabled" : ""}>Wire it for me</button><button class="btn sm ghost" id="qReset" type="button">Reset</button></div>`;
  quizSel = null;
  el.querySelectorAll("[data-item]").forEach(b => b.addEventListener("click", () => {
    quizSel = +b.dataset.item;
    el.querySelectorAll("[data-item]").forEach(x => x.classList.toggle("sel", x === b));
    const it = q.items[quizSel]; const w = it.wire && wires[it.wire];
    msg(`${esc(it.mod)} → which ESP32 pin?`, "");
    if (w && w.curve) pulseWire(w);
  }));
  el.querySelectorAll("[data-pin]").forEach(b => b.addEventListener("click", () => {
    audio();
    if (quizSel == null) { msg("First tap a module pin on the left.", ""); b.classList.remove("bad"); void b.offsetWidth; b.classList.add("bad"); return; }
    const it = q.items[quizSel], pin = b.dataset.pin;
    if (pin === it.esp) connect(i, quizSel, true);
    else {
      sfx.bad(); b.classList.remove("bad"); void b.offsetWidth; b.classList.add("bad");
      const ib = el.querySelector(`[data-item="${quizSel}"]`); ib.classList.remove("bad"); void ib.offsetWidth; ib.classList.add("bad");
      const why = it.traps[pin] || (PINS[pin] && PINS[pin].warn) || `Not ${pin}. ${it.mod} goes to ${it.esp}: ${it.why}`;
      msg(`<b>✕ ${esc(it.mod)} → ${esc(pin)}.</b> ${esc(why)}`, "bad");
      if (it.wire && wires[it.wire]) flashWireBad(wires[it.wire]);
    }
  }));
  $("#qAuto").addEventListener("click", () => {
    const todo = q.items.map((_, j) => j).filter(j => !(store.quiz[i] || []).includes(j));
    todo.forEach((j, k) => setTimeout(() => { if (cur === i) connect(i, j, false); }, RM ? 0 : k * 380));
  });
  $("#qReset").addEventListener("click", () => { store.quiz[i] = []; save(); applyWires(i, false); buildQuiz(i); });
  function msg(html, cls) { const m = $("#qMsg"); if (m) { m.innerHTML = html; m.className = "qmsg" + (cls ? " " + cls : ""); } }
}
function connect(i, j, byHand) {
  const q = QUIZ[i], it = q.items[j], done = store.quiz[i] || (store.quiz[i] = []);
  if (done.includes(j)) return;
  done.push(j); save();
  if (it.wire) setWire(it.wire, "drawn", true);
  sfx.ok();
  const el = $("#quiz"); if (!el) return;
  const b = el.querySelector(`[data-item="${j}"]`);
  if (b) { b.classList.remove("sel"); b.classList.add("done"); b.disabled = true; b.querySelector("span").innerHTML = `${esc(it.mod)}<small> → ${esc(it.esp)}</small>`; }
  quizSel = null;
  $("#qCount").textContent = `${done.length}/${q.items.length}`;
  el.querySelector(".meter i").style.width = done.length / q.items.length * 100 + "%";
  const m = $("#qMsg");
  if (done.length >= q.items.length) { m.className = "qmsg ok"; m.innerHTML = `<b>✓ All ${q.items.length} connected.</b> ${esc(it.why)}`; $("#qAuto").disabled = true; }
  else { m.className = "qmsg ok"; m.innerHTML = `<b>✓ ${esc(it.mod)} → ${esc(it.esp)}.</b> ${esc(it.why)}`; }
}
function pulseWire(w) { w.pulse = now(); }
function flashWireBad(w) { w.badFlash = now(); }

// ---------------------------------------------------------------- power-on (f) and faults (b)
let celebrated = false;
function powerOn() {
  const c = $("#console"); if (c && serialLog.length === 0) c.innerHTML = "";
  sk.powerOn();
  const t0 = now();
  const check = setInterval(() => {
    if (!sk.powered) { clearInterval(check); return; }
    if (sk.ready) {
      clearInterval(check);
      if (STEPS[cur].key === "test" && !anyFault() && !mystery.id) celebrate();
    }
    if (now() - t0 > 8000) clearInterval(check);
  }, 100);
}
function anyFault() { return sk.faults.size > 0; }
function celebrate() {
  setTimeout(() => tone(1500, 70, "square", 0.03), 300);
  setTimeout(() => tone(2000, 90, "square", 0.03), 420);
  if (model) {
    const c = new THREE.Vector3(0, 0.6, 0);
    [0, 380, 760].forEach(d => setTimeout(() => beepRing(c, 0x5fd6a0, 230), d));
  }
  const dc = $("#doneCard");
  if (dc) dc.innerHTML = `<div class="done-card"><p class="eyebrow" style="color:var(--ok)">Self-test passed</p><h3>S5 is alive</h3>
    <p>display=OK(oled) · mpu=OK · sd=OK · lora=OK · button=released. The GPS still needs sky: take it outside and check <code>gps_fix=yes</code> with <code>s</code>.</p>
    <p style="color:var(--muted);font-size:.82rem">Next: pair the app (passkey on the OLED), hide your own phone and walk the hotter/colder search.</p></div>`;
  celebrated = true;
}
function toggleFault(id) {
  if (mystery.id) return;
  if (sk.faults.has(id)) sk.faults.delete(id); else sk.faults.add(id);
  syncFaultWires(true);
  updateFaultUi();
  if (sk.powered) { sk.out("--- power cycled after rewiring ---", "sys"); powerOn(); }
  else toastMsg("Fault set. Switch the power bank on to see what the seeker says.");
}
function syncFaultWires(reveal) {
  const ids = new Set();
  if (reveal) for (const f of FAULTS) if (sk.faults.has(f.id) && (!mystery.id || mystery.solved)) f.wires.forEach(w => ids.add(w));
  for (const w of Object.values(wires)) setWireFault(w.def.id, ids.has(w.def.id));
  if (ids.size && STEPS[cur].show === "all") setXray(true, true);
}
function updateFaultUi() {
  body.querySelectorAll("[data-fault]").forEach(b => { b.classList.toggle("on", sk.faults.has(b.dataset.fault) && !mystery.id); b.disabled = !!mystery.id; });
  const ex = $("#explain"); if (!ex) return;
  const shown = FAULTS.filter(f => sk.faults.has(f.id) && (!mystery.id || mystery.solved));
  ex.innerHTML = shown.map(f => `<p class="explain"><b>${esc(f.name)}.</b> ${esc(f.explain)}</p>`).join("");
}
const mystery = { id: null, solved: false, score: 0, tries: 0 };
function startMystery() {
  sk.faults.clear(); mystery.solved = false;
  const f = FAULTS[Math.floor(Math.random() * FAULTS.length)];
  mystery.id = f.id; sk.faults.add(f.id);
  syncFaultWires(false); updateFaultUi();
  const g = $("#guesses"); g.hidden = false;
  g.innerHTML = FAULTS.map(x => `<button type="button" class="fault" data-guess="${x.id}"><i></i><span>${esc(x.name)}</span></button>`).join("");
  g.querySelectorAll("[data-guess]").forEach(b => b.addEventListener("click", () => guess(b)));
  $("#mysteryBtn").textContent = "New mystery fault";
  if (sk.powered) { sk.out("--- someone rewired the board... power cycled ---", "sys"); powerOn(); } else { powerOn(); }
  toastMsg("A wire is broken somewhere. Run x and pins.");
}
function guess(b) {
  if (mystery.solved) return;
  mystery.tries++;
  if (b.dataset.guess === mystery.id) {
    mystery.solved = true; mystery.score++; sfx.ok();
    b.classList.add("on"); b.style.borderColor = "var(--ok)";
    syncFaultWires(true); updateFaultUi();
    $("#score").textContent = `solved ${mystery.score} · ${mystery.tries} ${mystery.tries === 1 ? "guess" : "guesses"}`;
    toastMsg("Found it. The wire is lit in 3D.");
    mystery.id = null; mystery.tries = 0;
    $("#guesses").querySelectorAll("button").forEach(x => x.disabled = true);
  } else { sfx.bad(); b.classList.remove("bad"); void b.offsetWidth; b.classList.add("bad"); b.disabled = true; b.style.opacity = .5; }
}
function updateBenchUi() {
  const p = $("#pwr"); if (p) { p.classList.toggle("on", sk.powered); p.setAttribute("aria-pressed", sk.powered); }
  const t = $("#pwrTxt"); if (t) t.textContent = STEPS[cur].key === "mark" ? (sk.powered ? (sk.ready ? `Bench power on · ${sk.state.toUpperCase()}` : "Booting…") : "Bench power: plug the ESP32 into the laptop") : (sk.powered ? (sk.ready ? "Power bank on · running" : "Booting…") : "Switch the power bank on");
  if (!sk.powered) { const dc = $("#doneCard"); if (dc) dc.innerHTML = ""; }
}
function setXray(on, quiet) {
  xray = on;
  $("#tXray").classList.toggle("on", on); $("#tXray").setAttribute("aria-pressed", on);
  if (model) { applyStates(cur, false); applyWires(cur, false); }
  if (!quiet) toastMsg(on ? "X-ray: see-through case and lid" : "X-ray off");
}

// ================================================================ navigation, sheet drag, menu, progress
$("#prevBtn").addEventListener("click", () => goTo(cur - 1));
$("#nextBtn").addEventListener("click", () => {
  if (!store.done[cur]) { store.done[cur] = true; save(); updateProgress(); }
  if (cur < STEPS.length - 1) goTo(cur + 1);
  else { renderSheet(cur); toastMsg(Object.keys(store.done).length >= STEPS.length ? "Build complete. Well done." : "Step saved. Some steps are still open in the list."); }
});
addEventListener("keydown", e => {
  if (e.target.closest("input, textarea")) return;
  if (e.key === "ArrowRight") goTo(cur + 1);
  else if (e.key === "ArrowLeft") goTo(cur - 1);
  else if (e.key === "Escape") { if (!$("#menu").hidden) closeMenu(); else closeCard(); }
  else if (e.key === " " && STEPS[cur].key === "mark" && sk.powered && !e.repeat) { e.preventDefault(); markDown(); }
});
addEventListener("keyup", e => { if (e.key === " " && STEPS[cur].key === "mark" && sk.powered && !e.target.closest("input")) { e.preventDefault(); markUp(); } });

function updateProgress() {
  const n = STEPS.filter((_, i) => store.done[i]).length;
  $("#progNum").textContent = `${n}/${STEPS.length}`;
  $("#progBar").style.width = n / STEPS.length * 100 + "%";
  const total = STEPS.reduce((a, s) => a + s.min, 0);
  $("#menuTotal").textContent = `≈ ${Math.floor(total / 60)} h ${total % 60} min hands-on`;
  $("#menuList").innerHTML = STEPS.map((s, i) => `<li><button type="button" data-go="${i}" class="${i === cur ? "cur" : ""}"><span class="n">${String(i).padStart(2, "0")}</span><span><span class="tt">${esc(s.title)}</span><br><span class="mm">${s.min} min${QUIZ[i] ? " · wiring quiz" : ""}${s.serial ? " · serial + faults" : ""}${s.buzzer ? " · buzzer test" : ""}${s.mark ? " · MARK test" : ""}</span></span><span></span><span class="ck${store.done[i] ? " on" : ""}"></span></button></li>`).join("");
  $("#menuList").querySelectorAll("[data-go]").forEach(b => b.addEventListener("click", () => { closeMenu(); goTo(+b.dataset.go); }));
}
function openMenu() { $("#menu").hidden = false; $("#menuBtn").setAttribute("aria-expanded", "true"); updateProgress(); $("#menuClose").focus(); }
function closeMenu() { $("#menu").hidden = true; $("#menuBtn").setAttribute("aria-expanded", "false"); }
$("#menuBtn").addEventListener("click", openMenu);
$("#menuClose").addEventListener("click", closeMenu);
$("#menu").addEventListener("click", e => { if (e.target.id === "menu") closeMenu(); });
let resetArm = 0;
$("#resetProg").addEventListener("click", e => {
  if (now() - resetArm > 3000) { resetArm = now(); e.target.textContent = "Tap again to clear"; return; }
  store = { done: {}, tasks: {}, quiz: {}, step: 0 }; save(); e.target.textContent = "Clear progress"; closeMenu(); goTo(0);
});

// tools
$("#tXray").addEventListener("click", () => setXray(!xray));
$("#tLabels").addEventListener("click", () => {
  labelsOn = !labelsOn; document.body.classList.toggle("nolabels", !labelsOn);
  $("#tLabels").classList.toggle("on", labelsOn); $("#tLabels").setAttribute("aria-pressed", labelsOn);
});
$("#tReset").addEventListener("click", () => { flyTo(STEPS[cur].cam, 900); });
$("#explode").addEventListener("input", e => { explodeTarget = +e.target.value / 100; controls.autoRotate = false; });

// bottom sheet (phone)
const sheet = $("#sheet");
function setSheet(px, anim) {
  if (isDesk()) { sheet.style.transform = ""; return; }
  const s = sheetSnaps();
  sheetVis = clamp(px, s.min, s.full);
  sheet.classList.toggle("anim", !!anim);
  sheet.style.transform = `translateY(${(s.full - sheetVis).toFixed(0)}px)`;
  document.documentElement.style.setProperty("--sheet-vis", sheetVis + "px");
}
(function dragSheet() {
  let st = null;
  const startDrag = e => {
    if (isDesk() || e.target.closest("button")) return;
    st = { y: e.clientY, x: e.clientX, v0: sheetVis, t: now(), id: e.pointerId, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = e => {
    if (!st) return;
    const dy = e.clientY - st.y, dx = e.clientX - st.x;
    if (!st.moved && Math.abs(dy) < 4 && Math.abs(dx) < 4) return;
    st.moved = true;
    if (Math.abs(dx) > Math.abs(dy) * 1.4) return;          // horizontal: swipe between steps
    setSheet(st.v0 - dy, false);
  };
  const end = e => {
    if (!st) return;
    const dy = e.clientY - st.y, dx = e.clientX - st.x, dt = Math.max(1, now() - st.t), vy = dy / dt;
    if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.4) { goTo(cur + (dx < 0 ? 1 : -1)); st = null; return; }
    const s = sheetSnaps(), snaps = [s.min, s.peek, s.full];
    let target;
    if (!st.moved) target = sheetVis < s.peek - 10 ? s.peek : sheetVis >= s.full - 10 ? s.peek : s.full;   // tap on the handle cycles
    else if (Math.abs(vy) > 0.6) target = vy < 0 ? snaps.find(v => v > sheetVis + 10) ?? s.full : [...snaps].reverse().find(v => v < sheetVis - 10) ?? s.min;
    else target = snaps.reduce((a, b) => Math.abs(b - sheetVis) < Math.abs(a - sheetVis) ? b : a);
    setSheet(target, true);
    st = null;
    setTimeout(layout, 400);
  };
  for (const el of [$("#grab"), $("#sheetHead")]) {
    el.addEventListener("pointerdown", startDrag); el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", end); el.addEventListener("pointercancel", () => { st = null; });
  }
})();

// toast
let toastT = null;
function toastMsg(t) { const el = $("#toast"); el.textContent = t; el.classList.add("show"); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove("show"), 2600); }

// ================================================================ frame loop
let fpsFrames = 0, fpsT = now(), fps = 0;
let lastT = now();
function frame() {
  requestAnimationFrame(frame);
  const t = now(), dt = Math.min(0.05, (t - lastT) / 1000); lastT = t;
  fpsFrames++; if (t - fpsT > 1000) { fps = fpsFrames * 1000 / (t - fpsT); fpsFrames = 0; fpsT = t; }
  if (flight) stepFlight();
  controls.update(dt);
  if (model) {
    // explode + lid rig
    explodeCur += (explodeTarget - explodeCur) * (RM ? 1 : 1 - Math.exp(-dt * 7));
    if (rigTween.to) {
      const k = clamp((t - rigTween.t0) / Math.max(1, rigTween.dur), 0, 1), e = easeIO(k);
      for (const a of ["x", "y", "rx"]) rig[a] = THREE.MathUtils.lerp(rigTween.from[a], rigTween.to[a], e);
      if (k >= 1) rigTween.to = null;
    }
    applyRig();
    const pulse = RM ? 0.32 : 0.16 + 0.24 * (0.5 + 0.5 * Math.sin(t / 260));
    for (const p of Object.values(parts)) {
      let off = 0;
      if (p.fly) {
        const k = clamp((t - p.fly.t0) / p.fly.dur, 0, 1), e = 1 - easeOut(k);
        p.flyOff.copy(p.fly.v).multiplyScalar(e);
        if (k >= 1) p.fly = null;
      } else p.flyOff.set(0, 0, 0);
      const ex = STEPS[cur]?.lid === "print" ? 0 : explodeCur;
      p.nodes.forEach((n, j) => {
        n.position.copy(p.base[j]).add(p.flyOff);
        n.position.y += p.def.dz * ex / 1000;
        if (p.key === "antenna") n.position.x += 0.03 * ex;
        if (p.key === "screws" && p.fly) n.rotation.y = (t - p.fly.t0) / 90;
      });
      if (p.state === "current") for (const m of p.meshes) { const hm = m.userData.hi; if (hm && m.material === hm) hm.userData.rim.value.setRGB(1, 0.69, 0.125).multiplyScalar(pulse * 1.7); }
    }
    // MARK cap travel (1 mm)
    capT += (capTarget - capT) * (RM ? 1 : 1 - Math.exp(-dt * 30));
    if (capNode) capNode.position.y = capNode.userData.baseY - 0.0011 * capT;
    model.updateMatrixWorld(true);
    // wires
    for (const w of Object.values(wires)) {
      if (!w.mesh.visible) continue;
      updateWireGeo(w);
      if (w.state === "drawing") {
        const k = clamp((t - w.t0) / 700, 0, 1); w.prog = easeOut(k); setWireDraw(w);
        if (k >= 1) { w.state = "drawn"; w.prog = 1; setWireDraw(w); }
      }
      if (w.fault) w.mat.emissive.setRGB(0.9 * (0.5 + 0.5 * Math.sin(t / 160)), 0.05, 0.02);
      else if (w.badFlash && t - w.badFlash < 600) { w.mesh.visible = true; w.mesh.material = w.mat; w.mat.emissive.setRGB(1, 0.1, 0.05); setWireDraw({ ...w, state: "drawn", prog: 1, mesh: w.mesh }); }
      else if (w.pulse && t - w.pulse < 900) { const a = Math.sin((t - w.pulse) / 900 * Math.PI); if (w.state === "hint") hintMat.opacity = 0.26 + 0.5 * a; }
      else if (w.badFlash || w.pulse) { w.badFlash = 0; w.pulse = 0; w.mat.emissive.setRGB(0, 0, 0); hintMat.opacity = 0.26; setWire(w.def.id, w.state === "drawing" ? "drawn" : w.state); }
    }
    // LED glow sprite
    if (ledMesh) {
      ledMesh.getWorldPosition(ledGlow.position); ledGlow.position.y += 5.5;
      ledGlow.visible = ledState && ledMesh.visible && parts.led.state !== "ghost";
    }
  }
  for (let i = beepRings.length - 1; i >= 0; i--) {
    const r = beepRings[i], k = (t - r.t0) / r.dur;
    if (k >= 1) { scene.remove(r.m); r.m.material.dispose(); beepRings.splice(i, 1); continue; }
    r.m.scale.setScalar(2 + r.size * easeOut(k)); r.m.material.opacity = 0.9 * (1 - k);
  }
  placeLabels();
  if (composer) composer.render(); else renderer.render(scene, camera);
}
layout();
requestAnimationFrame(frame);

// test hooks (used by the Playwright checks; harmless in production)
window.__guide = { parts, wires, scene, goTo, get fps() { return fps; }, sk, setXray, get step() { return cur; }, toggleFault, connect, startGuide, stopGuide, powerOn, openCard, get labels() { return labels.size; } };
