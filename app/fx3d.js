/* RubbleSeek 3D layer (three.js r186, vendored). Four small scenes, one per screen, all optional:
     HeroSeeker  – Pair screen: the handheld, turning, sending signal rings (drag to turn it).
     Sonar3D     – Scan screen: tilted range disc, sweep, one light beacon per phone (tap to track).
     HeatCore    – Track screen: an orb whose colour, noise and pulse follow the buzzer (proximity, beep cadence).
     Room3D      – Exam screen: the room plan in 3D, seekers S1–S4 and located alerts.
   The app (classic script app.js) talks to this module through window.RSFX. If WebGL is missing, nothing here runs
   and the SVG versions stay visible. Every scene renders only while its canvas is on screen. No post-processing:
   glows are additive sprites, so it stays smooth on mid-range phones. */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";

const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
const C = { amber: 0xffb020, hot: 0xff6a3d, cold: 0x4aa3ff, ok: 0x5fd6a0, ink: 0xeef2f3, line: 0x1d2529, ground: 0x0a0d0e,
            indigo: 0x4b3fe0, magenta: 0xd62f6c, examInk: 0x161a3a, examLine: 0xe1e3ef };

function webglOK() {
  try { const c = document.createElement("canvas"); return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl"))); }
  catch (_) { return false; }
}

// ---------------------------------------------------------------- shared helpers
let _glow;
function glowTex() {                                  // soft round sprite used for every glow
  if (_glow) return _glow;
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "rgba(255,255,255,1)"); r.addColorStop(0.18, "rgba(255,255,255,.55)");
  r.addColorStop(0.45, "rgba(255,255,255,.12)"); r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  _glow = new THREE.CanvasTexture(c); _glow.colorSpace = THREE.SRGBColorSpace;
  return _glow;
}
function glow(color, size, opacity = 1) {
  const m = new THREE.SpriteMaterial({ map: glowTex(), color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
  const s = new THREE.Sprite(m); s.scale.setScalar(size); return s;
}
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const HC = [new THREE.Color(C.cold), new THREE.Color(C.amber), new THREE.Color(C.hot)];
const heatColor = (lvl, out = new THREE.Color()) => {          // FAR blue -> amber -> NEAR red-orange (gauge colours)
  const sm = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  return lvl < 50 ? out.copy(HC[0]).lerpHSL(HC[1], sm(34, 50, lvl)) : out.copy(HC[1]).lerp(HC[2], sm(62, 82, lvl));
};

function roundedRect(w, h, r) {
  const s = new THREE.Shape(), x = -w / 2, y = -h / 2;
  s.moveTo(x + r, y); s.lineTo(x + w - r, y); s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r); s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h); s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r); s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
function roundedBox(w, h, d, r, bevel = 0.02) {
  const g = new THREE.ExtrudeGeometry(roundedRect(w - 2 * bevel, h - 2 * bevel, r), { depth: d - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 4, curveSegments: 10 });
  g.translate(0, 0, -(d - 2 * bevel) / 2); g.computeVertexNormals(); return g;
}

// One renderer per scene; it loops only while the canvas is visible and the tab is shown.
class Stage {
  constructor(canvas, { alpha = true, exposure = 1.0, maxDpr = 2 } = {}) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio || 1, maxDpr));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = exposure;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.05, 200);
    this.t0 = performance.now(); this.last = this.t0; this.elapsed = 0;
    this.visible = false; this.running = false;
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas);
    this.io = new IntersectionObserver(es => { this.visible = es.some(e => e.isIntersecting); this.kick(); }, { threshold: 0.01 });
    this.io.observe(canvas);
    document.addEventListener("visibilitychange", () => this.kick());
    this.resize();
  }
  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    if (this.onResize) this.onResize(w, h);
  }
  kick() {
    const want = this.visible && document.visibilityState === "visible";
    if (want && !this.running) { this.running = true; this.last = performance.now(); this.loop(); }
    if (!want) this.running = false;
  }
  loop() {
    if (!this.running) return;
    requestAnimationFrame(() => this.loop());
    const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000); this.last = now; this.elapsed += dt; const t = this.elapsed;
    if (this.tick) this.tick(dt, t);
    this.renderer.render(this.scene, this.camera);
  }
  env(intensity = 1) {
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = intensity;
    pm.dispose();
  }
}

// ---------------------------------------------------------------- 1. HERO: the handheld seeker
// OLED texture: drawn like the seeker's 128x64 SSD1306 (1-bit, chunky pixels).
function oledCanvas() { const c = document.createElement("canvas"); c.width = 256; c.height = 128; return c; }
function drawOled(c, t, phones) {
  const g = c.getContext("2d"); g.fillStyle = "#020708"; g.fillRect(0, 0, 256, 128);
  g.fillStyle = "#9fe8ff"; g.font = "bold 22px 'IBM Plex Mono', monospace"; g.textBaseline = "top";
  g.fillText("SCAN", 12, 10); g.font = "bold 18px 'IBM Plex Mono', monospace"; g.fillText(`${phones} PH`, 178, 12);
  g.fillRect(12, 40, 232, 2);
  for (let i = 0; i < 12; i++) {                       // live air-activity bars
    const h = 8 + Math.abs(Math.sin(t * 2.2 + i * 1.7)) * 46 * (0.5 + 0.5 * Math.sin(i + t * 0.6));
    g.fillRect(14 + i * 19, 112 - h, 12, h);
  }
}

export class HeroSeeker {
  constructor(canvas) {
    const st = this.st = new Stage(canvas, { exposure: 1.1 });
    st.env(0.55);
    st.camera.position.set(0, 0.25, 4.2); st.camera.lookAt(0, 0.05, 0);
    const root = this.root = new THREE.Group(); st.scene.add(root);

    const shell = new THREE.MeshStandardMaterial({ color: 0x1b2326, roughness: 0.42, metalness: 0.15 });
    const accent = new THREE.MeshStandardMaterial({ color: C.amber, roughness: 0.35, metalness: 0.1, emissive: 0x3a2400, emissiveIntensity: 0.6 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x0c1012, roughness: 0.6 });
    const body = new THREE.Mesh(roundedBox(0.92, 1.5, 0.26, 0.14, 0.035), shell); root.add(body);
    const bumper = new THREE.Mesh(roundedBox(0.96, 0.22, 0.3, 0.1, 0.03), accent); bumper.position.y = -0.7; root.add(bumper);
    const grip = new THREE.Mesh(roundedBox(0.96, 0.08, 0.3, 0.03, 0.02), accent); grip.position.y = 0.66; root.add(grip);
    // screen bezel + OLED
    const bez = new THREE.Mesh(roundedBox(0.74, 0.46, 0.02, 0.05, 0.008), dark); bez.position.set(0, 0.3, 0.135); root.add(bez);
    this.oc = oledCanvas(); this.ot = new THREE.CanvasTexture(this.oc); this.ot.colorSpace = THREE.SRGBColorSpace;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.64, 0.32), new THREE.MeshBasicMaterial({ map: this.ot, toneMapped: false }));
    scr.position.set(0, 0.3, 0.147); root.add(scr);
    // MARK button, LED, speaker grille
    const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.13, 0.06, 40), new THREE.MeshStandardMaterial({ color: 0xff4a2a, roughness: 0.35, emissive: 0x401006 }));
    btn.rotation.x = Math.PI / 2; btn.position.set(0.18, -0.28, 0.15); root.add(btn);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.012, 10, 48), accent); ring.position.set(0.18, -0.28, 0.135); root.add(ring);
    for (let i = 0; i < 4; i++) { const s = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.16, 4, 8), dark); s.rotation.z = Math.PI / 2; s.position.set(-0.2, -0.2 - i * 0.05, 0.135); root.add(s); }
    this.led = new THREE.Mesh(new THREE.SphereGeometry(0.022, 16, 12), new THREE.MeshBasicMaterial({ color: C.ok }));
    this.led.position.set(-0.3, 0.6, 0.14); root.add(this.led);
    this.ledGlow = glow(C.ok, 0.18, 0.9); this.ledGlow.position.copy(this.led.position); root.add(this.ledGlow);
    // antenna (SMA + rod)
    const sma = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 0.1, 20), new THREE.MeshStandardMaterial({ color: 0xc9a54a, metalness: 0.9, roughness: 0.3 }));
    sma.position.set(0.3, 0.8, 0); root.add(sma);
    const rod = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.7, 6, 16), new THREE.MeshStandardMaterial({ color: 0x15191b, roughness: 0.5 }));
    rod.position.set(0.3, 1.2, 0); root.add(rod);
    this.tip = new THREE.Vector3(0.3, 1.55, 0);
    // label
    const lc = document.createElement("canvas"); lc.width = 256; lc.height = 48; const lg = lc.getContext("2d");
    lg.fillStyle = "#9fabb1"; lg.font = "600 26px 'Barlow Condensed', sans-serif"; lg.textAlign = "center"; lg.fillText("RUBBLESEEK · S5", 128, 34);
    const lt = new THREE.CanvasTexture(lc); lt.colorSpace = THREE.SRGBColorSpace;
    const lab = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.094), new THREE.MeshBasicMaterial({ map: lt, transparent: true }));
    lab.position.set(0, -0.02, 0.135); root.add(lab);

    // signal rings leaving the antenna
    this.rings = [];
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.008, 6, 96), new THREE.MeshBasicMaterial({ color: C.amber, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      m.position.copy(this.tip); st.scene.add(m); this.rings.push({ m, p: i / 4 });
    }
    // floor glow + dust
    const floor = glow(C.amber, 3.4, 0.22); floor.position.set(0, -1.15, -0.3); st.scene.add(floor);
    const N = reduce ? 60 : 220, pos = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) { pos[i * 3] = (Math.random() - 0.5) * 6; pos[i * 3 + 1] = (Math.random() - 0.5) * 4; pos[i * 3 + 2] = (Math.random() - 0.5) * 3 - 0.8; }
    const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(pg, new THREE.PointsMaterial({ color: 0xffd28a, size: 0.018, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending }));
    st.scene.add(this.dust);
    // lights: warm key, cold rim (rescue palette)
    const key = new THREE.DirectionalLight(0xffe2b0, 2.2); key.position.set(2, 3, 4); st.scene.add(key);
    const rim = new THREE.DirectionalLight(0x4aa3ff, 2.4); rim.position.set(-3, 1.5, -2.5); st.scene.add(rim);
    st.scene.add(new THREE.AmbientLight(0xffffff, 0.15));

    // drag to turn
    this.yaw = -0.5; this.pitch = 0.08; this.vy = 0; this.drag = null;
    canvas.style.touchAction = "pan-y";
    canvas.addEventListener("pointerdown", e => { this.drag = { x: e.clientX, y: e.clientY, yaw: this.yaw, pitch: this.pitch }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointermove", e => { if (!this.drag) return; this.yaw = this.drag.yaw + (e.clientX - this.drag.x) * 0.012; this.pitch = clamp(this.drag.pitch + (e.clientY - this.drag.y) * 0.006, -0.4, 0.5); });
    const up = () => { this.drag = null; }; canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);

    this.phones = 4; this.lastOled = 0;
    st.onResize = (w, h) => { st.camera.position.z = w / h < 0.9 ? 5.2 : 4.2; };
    st.tick = (dt, t) => this.tick(dt, t);
  }
  tick(dt, t) {
    if (!this.drag) this.yaw += (reduce ? 0 : dt * 0.35);
    this.root.rotation.y = this.yaw + Math.sin(t * 0.5) * 0.05;
    this.root.rotation.x = this.pitch + Math.sin(t * 0.8) * 0.02;
    this.root.position.y = Math.sin(t * 1.1) * 0.03 - 0.12;
    const tip = this.tip.clone().applyEuler(this.root.rotation).add(this.root.position);
    this.rings.forEach(r => {
      r.p = (r.p + dt * 0.32) % 1;
      const s = 0.08 + r.p * 2.4; r.m.scale.setScalar(s); r.m.position.copy(tip);
      r.m.material.opacity = (1 - r.p) ** 2 * 0.9; r.m.lookAt(this.st.camera.position);
    });
    this.led.material.color.setHex(Math.sin(t * 6) > 0.6 ? C.ok : 0x123326); this.ledGlow.material.opacity = Math.sin(t * 6) > 0.6 ? 0.9 : 0.1;
    if (t - this.lastOled > 0.12) { this.lastOled = t; drawOled(this.oc, t, this.phones); this.ot.needsUpdate = true; }
    this.dust.rotation.y = t * 0.02; this.dust.position.y = Math.sin(t * 0.2) * 0.1;
  }
}

// ---------------------------------------------------------------- 2. SONAR: phones around the seeker
const R_OF = rssi => clamp((-rssi - 40) / 55, 0.08, 1) * 2.6;          // same mapping as the SVG radar (-40 dBm = centre, -95 = rim)
export class Sonar3D {
  constructor(canvas, labels, onPick) {
    this.labels = labels; this.onPick = onPick;
    const st = this.st = new Stage(canvas, { exposure: 1.0 });
    st.camera.fov = 38; st.camera.position.set(0, 4.6, 4.4); st.camera.lookAt(0, -0.25, 0);
    const sc = st.scene;
    // disc with range rings drawn in a shader (crisp at any size)
    const discMat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uT: { value: 0 }, uAmber: { value: new THREE.Color(C.amber) }, uLine: { value: new THREE.Color(0x2a363b) } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }`,
      fragmentShader: `varying vec2 vUv; uniform float uT; uniform vec3 uAmber; uniform vec3 uLine;
        void main(){
          vec2 p = (vUv - .5) * 2.; float r = length(p); if (r > 1.) discard;
          float a = atan(p.y, p.x);
          float rings = 0.;
          for (int i = 1; i <= 3; i++) { float rr = float(i) / 3.; rings += smoothstep(.012, .0, abs(r - rr * .985)); }
          float fine = smoothstep(.006, .0, abs(fract(r * 12.) - .5) - .49) * .18;
          float spokes = smoothstep(.006, .0, abs(p.x)) + smoothstep(.006, .0, abs(p.y));
          float pulse = smoothstep(.05, .0, abs(r - fract(uT * .25))) * (1. - fract(uT * .25)) * .5;
          vec3 col = uLine * (rings * 1.6 + spokes * .7 + fine) + uAmber * (pulse + (1. - r) * .06);
          float alpha = clamp(rings * .9 + spokes * .5 + fine + pulse + .32 * (1. - r * .6), 0., 1.);
          gl_FragColor = vec4(col + vec3(.02,.03,.035), alpha);
        }`,
    });
    const disc = new THREE.Mesh(new THREE.CircleGeometry(2.7, 96), discMat); disc.rotation.x = -Math.PI / 2; sc.add(disc);
    this.discMat = discMat;
    // sweep fan: vertex colours fade from the leading edge
    const seg = 48, fan = new THREE.CircleGeometry(2.66, seg, 0, 1.1), col = [];
    const pa = fan.getAttribute("position");
    for (let i = 0; i < pa.count; i++) { const ang = Math.atan2(pa.getY(i), pa.getX(i)); const k = i === 0 ? 0.5 : clamp(ang / 1.1, 0, 1); col.push(1, 0.69 * k + 0.2, 0.13 * k, ); }
    fan.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    this.sweep = new THREE.Mesh(fan, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    this.sweep.rotation.x = -Math.PI / 2; this.sweep.position.y = 0.005; sc.add(this.sweep);
    // the seeker in the middle
    const core = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.26, 24), new THREE.MeshBasicMaterial({ color: C.amber }));
    core.position.y = 0.13; sc.add(core); const cg = glow(C.amber, 1.1, 0.8); cg.position.y = 0.12; sc.add(cg);
    // ring labels as sprites
    ["−55", "−70", "−85"].forEach((txt, i) => {
      const c = document.createElement("canvas"); c.width = 128; c.height = 48; const g = c.getContext("2d");
      g.fillStyle = "#6b7a81"; g.font = "500 26px 'IBM Plex Mono', monospace"; g.fillText(txt, 6, 32);
      const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true, depthWrite: false })); s.scale.set(0.42, 0.16, 1);
      const r = (i + 1) / 3 * 2.66; s.position.set(r * 0.72 + 0.16, 0.05, -r * 0.72); sc.add(s);
    });
    this.beacons = new Map();
    this.pickables = [];
    this.ray = new THREE.Raycaster(); this.ndc = new THREE.Vector2();
    canvas.addEventListener("click", e => this.pick(e));
    this.tracked = ""; this.tmp = new THREE.Vector3();
    st.onResize = (w, h) => {                       // fit the 2.7 m disc (plus beacon heights) to the frame at any aspect
      const a = w / h, el = 0.86, R = 3.05, fv = THREE.MathUtils.degToRad(st.camera.fov / 2);
      const d = Math.max(R / (Math.tan(fv) * a), R * 0.82 / Math.tan(fv)) * 1.04;
      st.camera.position.set(0, Math.sin(el) * d, Math.cos(el) * d); st.camera.lookAt(0, -0.15, 0);
    };
    st.tick = (dt, t) => this.tick(dt, t);
  }
  angleOf(id) { let h = 0; for (const c of id) h = h * 26 + c.charCodeAt(0) - 64; return ((h * 137.508) % 360) * Math.PI / 180; }
  beacon(id) {
    let b = this.beacons.get(id); if (b) return b;
    const g = new THREE.Group();
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.07, 1, 16, 1, true), new THREE.MeshBasicMaterial({ color: C.amber, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
    beam.position.y = 0.5; g.add(beam);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.075, 20, 14), new THREE.MeshBasicMaterial({ color: C.amber }));
    g.add(head);
    const halo = glow(C.amber, 0.7, 0.85); g.add(halo);
    const base = glow(C.amber, 0.9, 0.35); base.position.y = 0.01; g.add(base);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.16, 0.19, 40), new THREE.MeshBasicMaterial({ color: C.ink, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.01; g.add(ring);
    const ping = new THREE.Mesh(new THREE.RingGeometry(0.1, 0.12, 40), new THREE.MeshBasicMaterial({ color: C.amber, transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending }));
    ping.rotation.x = -Math.PI / 2; ping.position.y = 0.012; g.add(ping);
    const hit = new THREE.Mesh(new THREE.SphereGeometry(0.34, 8, 6), new THREE.MeshBasicMaterial({ visible: false }));
    hit.position.y = 0.3; hit.userData.id = id; g.add(hit); this.pickables.push(hit);
    const label = document.createElement("button"); label.className = "sonar-tag"; label.dataset.id = id; label.type = "button";
    this.labels.appendChild(label);
    label.addEventListener("click", () => this.onPick && this.onPick(id));
    this.st.scene.add(g);
    b = { g, beam, head, halo, base, ring, ping, hit, label, r: 2.4, h: 0.2, tr: 2.4, th: 0.2, a: this.angleOf(id), col: new THREE.Color(C.amber), tcol: new THREE.Color(C.amber), pingT: 9, seen: true, fade: 0 };
    this.beacons.set(id, b); return b;
  }
  update(devices, tracked) {
    this.tracked = tracked || "";
    const ids = new Set();
    devices.forEach(d => {
      const b = this.beacon(d.id); ids.add(d.id); b.seen = true;
      b.tr = R_OF(d.rssi); b.th = 0.15 + clamp((d.rssi + 95) / 55, 0, 1) * 1.25;
      b.tcol.setHex(d.rssi > -60 ? C.hot : d.rssi > -75 ? C.amber : C.cold);
      b.label.innerHTML = `<b>${String(d.id).replace(/[<>&"]/g, "")}</b><span>${d.rssi}</span>`;
      b.label.classList.toggle("tracked", d.id === this.tracked);
      b.label.classList.toggle("fm", !!d.fm);
    });
    for (const [id, b] of this.beacons) if (!ids.has(id)) b.seen = false;
  }
  pick(e) {
    const r = this.st.canvas.getBoundingClientRect();
    this.ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    this.ray.setFromCamera(this.ndc, this.st.camera);
    const h = this.ray.intersectObjects(this.pickables, false)[0];
    if (h && this.onPick) this.onPick(h.object.userData.id);
  }
  tick(dt, t) {
    const sweepA = (t * (reduce ? 0.4 : 1.5)) % (Math.PI * 2);
    this.sweep.rotation.z = sweepA;
    this.discMat.uniforms.uT.value = t;
    const w = this.st.canvas.clientWidth, h = this.st.canvas.clientHeight;
    for (const [id, b] of this.beacons) {
      b.fade = lerp(b.fade, b.seen ? 1 : 0, dt * 3);
      if (!b.seen && b.fade < 0.02) {                  // gone: remove
        this.st.scene.remove(b.g); b.label.remove(); this.pickables.splice(this.pickables.indexOf(b.hit), 1); this.beacons.delete(id); continue;
      }
      b.r = lerp(b.r, b.tr, dt * 2.5); b.h = lerp(b.h, b.th, dt * 2.5); b.col.lerp(b.tcol, dt * 3);
      const x = Math.cos(b.a) * b.r, z = -Math.sin(b.a) * b.r;
      b.g.position.set(x, 0, z);
      b.beam.scale.y = b.h; b.beam.position.y = b.h / 2; b.head.position.y = b.h; b.halo.position.y = b.h;
      [b.beam, b.head, b.halo, b.base, b.ping].forEach(m => m.material.color.copy(b.col));
      const tracked = id === this.tracked;
      b.head.scale.setScalar(tracked ? 1.5 : 1);
      b.halo.scale.setScalar((tracked ? 1.1 : 0.7) * (1 + 0.08 * Math.sin(t * 4 + b.a)));
      b.ring.material.opacity = tracked ? 0.9 : 0; b.ring.scale.setScalar(1 + 0.1 * Math.sin(t * 5));
      b.beam.material.opacity = 0.5 * b.fade; b.halo.material.opacity = 0.85 * b.fade; b.head.material.opacity = b.fade; b.head.material.transparent = b.fade < 1;
      // the sweep "pings" each beacon as it passes
      const rel = ((sweepA - ((b.a % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2)) + Math.PI * 4) % (Math.PI * 2);
      if (rel < dt * 1.6 + 0.02) b.pingT = 0;
      b.pingT += dt; const p = clamp(b.pingT / 1.1, 0, 1);
      b.ping.scale.setScalar(1 + p * 4); b.ping.material.opacity = (1 - p) * 0.8 * b.fade;
      // HTML tag follows the head
      this.tmp.set(x, b.h + 0.2, z).project(this.st.camera);
      b.label.style.transform = `translate(${((this.tmp.x + 1) / 2 * w).toFixed(1)}px, ${((1 - this.tmp.y) / 2 * h).toFixed(1)}px) translate(-50%, -100%)`;
      b.label.style.opacity = b.fade.toFixed(2);
    }
  }
}

// ---------------------------------------------------------------- 3. HEAT CORE: the buzzer made visible
const NOISE = `
vec3 mod289(vec3 x){return x-floor(x*(1./289.))*289.;} vec4 mod289(vec4 x){return x-floor(x*(1./289.))*289.;}
vec4 permute(vec4 x){return mod289(((x*34.)+1.)*x);} vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-.85373472095314*r;}
float snoise(vec3 v){const vec2 C=vec2(1./6.,1./3.);const vec4 D=vec4(0.,.5,1.,2.);vec3 i=floor(v+dot(v,C.yyy));vec3 x0=v-i+dot(i,C.xxx);
vec3 g=step(x0.yzx,x0.xyz);vec3 l=1.-g;vec3 i1=min(g.xyz,l.zxy);vec3 i2=max(g.xyz,l.zxy);vec3 x1=x0-i1+C.xxx;vec3 x2=x0-i2+C.yyy;vec3 x3=x0-D.yyy;
i=mod289(i);vec4 p=permute(permute(permute(i.z+vec4(0.,i1.z,i2.z,1.))+i.y+vec4(0.,i1.y,i2.y,1.))+i.x+vec4(0.,i1.x,i2.x,1.));
float n_=.142857142857;vec3 ns=n_*D.wyz-D.xzx;vec4 j=p-49.*floor(p*ns.z*ns.z);vec4 x_=floor(j*ns.z);vec4 y_=floor(j-7.*x_);
vec4 x=x_*ns.x+ns.yyyy;vec4 y=y_*ns.x+ns.yyyy;vec4 h=1.-abs(x)-abs(y);vec4 b0=vec4(x.xy,y.xy);vec4 b1=vec4(x.zw,y.zw);
vec4 s0=floor(b0)*2.+1.;vec4 s1=floor(b1)*2.+1.;vec4 sh=-step(h,vec4(0.));vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy;vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
vec3 p0=vec3(a0.xy,h.x);vec3 p1=vec3(a0.zw,h.y);vec3 p2=vec3(a1.xy,h.z);vec3 p3=vec3(a1.zw,h.w);
vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));p0*=norm.x;p1*=norm.y;p2*=norm.z;p3*=norm.w;
vec4 m=max(.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.);m=m*m;return 42.*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));}`;

const GREY = new THREE.Color(0x56656c);
export class HeatCore {
  constructor(canvas, onBeep) {
    this.onBeep = onBeep;
    const st = this.st = new Stage(canvas, { exposure: 1.0 });
    st.camera.position.set(0, 0.32, 4.4); st.camera.lookAt(0, 0.32, 0);   // orb sits inside the gauge arc
    this.u = { uT: { value: 0 }, uLvl: { value: 0 }, uAmp: { value: 0.1 }, uPulse: { value: 0 }, uCol: { value: new THREE.Color(C.cold) }, uActive: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.u, transparent: true,
      vertexShader: NOISE + `uniform float uT; uniform float uAmp; uniform float uPulse; varying vec3 vN; varying vec3 vV; varying float vD;
        void main(){ float n = snoise(normal * 1.6 + vec3(uT * .45)); float d = n * uAmp + uPulse * .07; vD = n;
          vec3 p = position * (1. + d); vec4 mv = modelViewMatrix * vec4(p, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `uniform vec3 uCol; uniform float uActive; uniform float uPulse; varying vec3 vN; varying vec3 vV; varying float vD;
        void main(){ float f = pow(1. - max(dot(vN, vV), 0.), 2.2);
          vec3 core = mix(uCol * .18, uCol, .35 + .35 * vD);
          vec3 col = core + uCol * f * 1.6 + vec3(1.) * f * .25 * uPulse;
          gl_FragColor = vec4(col * mix(.35, 1., uActive), 1.);
          #include <colorspace_fragment>
        }`,
    });
    this.orb = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 48), mat); st.scene.add(this.orb);
    this.halo = glow(C.cold, 4.6, 0.55); st.scene.add(this.halo);
    // a ring leaves the orb on every beep (the buzzer's rhythm)
    this.waves = [];
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.98, 1.0, 96), new THREE.MeshBasicMaterial({ color: C.cold, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
      st.scene.add(m); this.waves.push({ m, p: 1 });
    }
    // particles drawn in towards the orb, faster when near
    const N = reduce ? 80 : 360, pos = new Float32Array(N * 3); this.pv = [];
    for (let i = 0; i < N; i++) { const a = Math.random() * Math.PI * 2, r = 1.4 + Math.random() * 1.8, z = (Math.random() - 0.5) * 1.2; this.pv.push({ a, r, z, s: 0.4 + Math.random() }); }
    this.pg = new THREE.BufferGeometry(); this.pg.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    this.pts = new THREE.Points(this.pg, new THREE.PointsMaterial({ color: C.cold, size: 0.035, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
    st.scene.add(this.pts);
    this.state = { lvl: 0, active: false, trend: "steady", mute: false };
    this.lvl = 0; this.col = new THREE.Color(C.cold); this.nextBeep = 0; this.pulse = 0;
    st.onResize = () => {};
    st.tick = (dt, t) => this.tick(dt, t);
  }
  set(s) { Object.assign(this.state, s); }
  beep() {
    const w = this.waves.find(x => x.p >= 1) || this.waves[0]; w.p = 0;
    this.pulse = 1; if (this.onBeep && !this.external) this.onBeep(this.state.lvl);
  }
  tick(dt, t) {
    const s = this.state, act = s.active ? 1 : 0;
    this.lvl = lerp(this.lvl, s.active ? s.lvl : 0, dt * 3);
    heatColor(this.lvl, this.col);
    if (!s.active) this.col.lerp(GREY, 0.7);
    this.u.uT.value = t * (0.6 + this.lvl / 60); this.u.uLvl.value = this.lvl;
    this.u.uAmp.value = 0.035 + this.lvl / 100 * 0.11; this.u.uCol.value.copy(this.col);
    this.u.uActive.value = lerp(this.u.uActive.value, act, dt * 3);
    // beep cadence = firmware: every 900 ms (far) .. 200 ms (near)
    if (s.active && !s.mute && !this.external) {
      const period = (900 - 700 * clamp(s.lvl / 100, 0, 1)) / 1000;
      if (t >= this.nextBeep) { this.nextBeep = t + period; this.beep(); }
    } else this.nextBeep = t + 0.3;
    this.pulse = Math.max(0, this.pulse - dt * 5); this.u.uPulse.value = this.pulse;
    const breathe = 1 + Math.sin(t * 1.4) * 0.02;
    this.orb.scale.setScalar((0.5 + this.lvl / 100 * 0.13) * breathe * (1 + this.pulse * 0.06));
    this.orb.rotation.y += dt * 0.2; this.orb.rotation.x = Math.sin(t * 0.3) * 0.2;
    this.halo.material.color.copy(this.col); this.halo.material.opacity = (0.25 + this.lvl / 100 * 0.5) * (0.6 + 0.4 * this.u.uActive.value) + this.pulse * 0.15;
    this.halo.scale.setScalar(2.2 + this.lvl / 100 * 1.2 + this.pulse * 0.25);
    this.waves.forEach(w => {
      if (w.p < 1) w.p = Math.min(1, w.p + dt * 0.9);
      w.m.scale.setScalar(0.55 + w.p * 1.25); w.m.material.opacity = w.p < 1 ? (1 - w.p) ** 1.6 * 0.8 : 0; w.m.material.color.copy(this.col);
    });
    const pa = this.pg.getAttribute("position"), sp = (0.15 + this.lvl / 100 * 1.1) * (reduce ? 0.3 : 1) * (0.3 + 0.7 * this.u.uActive.value);
    for (let i = 0; i < this.pv.length; i++) {
      const p = this.pv[i]; p.r -= dt * sp * p.s; p.a += dt * 0.25 * p.s;
      if (p.r < 1.0) { p.r = 2.4 + Math.random() * 0.9; p.a = Math.random() * Math.PI * 2; }
      pa.setXYZ(i, Math.cos(p.a) * p.r, Math.sin(p.a) * p.r * 0.92, p.z);
    }
    pa.needsUpdate = true; this.pts.material.color.copy(this.col);
  }
}

// ---------------------------------------------------------------- 4. ROOM: exam room in 3D (light palette)
export class Room3D {
  constructor(canvas) {
    const st = this.st = new Stage(canvas, { exposure: 0.95 });
    st.env(0.35);
    st.camera.fov = 32;
    const key = new THREE.DirectionalLight(0xffffff, 1.9); key.position.set(-6, 14, 8); st.scene.add(key);
    st.scene.add(new THREE.HemisphereLight(0xffffff, 0xb9bdd6, 0.8));
    this.root = new THREE.Group(); st.scene.add(this.root);
    this.anim = []; this.sig = "";
    this.az = -0.55; this.el = 0.95; this.dist = 1;
    canvas.style.touchAction = "pan-y";
    canvas.addEventListener("pointerdown", e => { this.drag = { x: e.clientX, az: this.az }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener("pointermove", e => { if (this.drag) { this.az = clamp(this.drag.az + (e.clientX - this.drag.x) * 0.008, -1.3, 1.3); this.place(); } });
    const up = () => { this.drag = null; }; canvas.addEventListener("pointerup", up); canvas.addEventListener("pointercancel", up);
    st.onResize = () => this.place();
    st.tick = (dt, t) => this.anim.forEach(f => f(dt, t));
  }
  place() {
    if (!this.L) return;
    const { W, H } = this.L, a = this.st.camera.aspect || 1;
    const vf = THREE.MathUtils.degToRad(this.st.camera.fov / 2), hf = Math.atan(Math.tan(vf) * a), R = Math.hypot(W, H) / 2 + 0.6;
    const d = Math.max(R / Math.tan(hf), R * 0.9 / Math.tan(vf)) * 1.04;     // whole room in frame, any aspect
    const c = new THREE.Vector3(0, 0.2, 0);
    this.st.camera.position.set(c.x + Math.sin(this.az) * Math.cos(this.el) * d, Math.sin(this.el) * d, c.z + Math.cos(this.az) * Math.cos(this.el) * d);
    this.st.camera.lookAt(c);
  }
  // layout = RSRoom layout; marks = { tableIndex: "open"|"found"|"none" }; locs = [{x,y,r,id,open}]; online = [ids]
  update(layout, marks, locs, online) {
    const sig = JSON.stringify([layout.W, layout.H, layout.tables.map(t => [t.x, t.y, t.off]), layout.seekers, marks, locs.map(l => [l.x, l.y, l.r, l.open]), online]);
    if (sig === this.sig) return; this.sig = sig; this.L = layout;
    const root = this.root; root.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.dispose) o.material.dispose(); });
    root.clear(); this.anim = [];
    const { W, H } = layout, X = x => x - W / 2, Z = y => y - H / 2;
    // floor + walls (low, cut away like an architectural model)
    const floor = new THREE.Mesh(new THREE.BoxGeometry(W + 0.3, 0.1, H + 0.3), new THREE.MeshStandardMaterial({ color: 0xe4e7f3, roughness: 0.95 }));
    floor.position.y = -0.05; root.add(floor);
    const grid = new THREE.GridHelper(Math.max(W, H), Math.round(Math.max(W, H)), 0xcfd2e6, 0xd6d9ea); grid.position.y = 0.002;
    grid.scale.set(W / Math.max(W, H), 1, H / Math.max(W, H)); root.add(grid);
    const wallM = new THREE.MeshStandardMaterial({ color: 0xc9cce2, roughness: 0.8 });
    [[W + 0.3, 0.12, 0, -H / 2 - 0.15], [W + 0.3, 0.12, 0, H / 2 + 0.15], [0.12, H + 0.3, -W / 2 - 0.15, 0], [0.12, H + 0.3, W / 2 + 0.15, 0]].forEach(([w, d, x, z], i) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, i === 0 ? 0.9 : 0.35, d), wallM); m.position.set(x, i === 0 ? 0.45 : 0.175, z); root.add(m);
    });
    const board = new THREE.Mesh(new THREE.BoxGeometry(Math.min(3.2, W * 0.4), 0.55, 0.04), new THREE.MeshStandardMaterial({ color: C.examInk, roughness: 0.4 }));
    board.position.set(0, 0.6, -H / 2 - 0.07); root.add(board);
    // tables
    const tblM = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 });
    const legM = new THREE.MeshStandardMaterial({ color: 0x8e93b5, roughness: 0.6 });
    const markCol = { open: C.magenta, found: 0x13875a, none: 0x9fd9bf };
    layout.tables.forEach((t, i) => {
      if (t.off) return;
      const mk = marks[i];
      const top = new THREE.Mesh(new THREE.BoxGeometry(t.w, 0.05, t.d), mk ? new THREE.MeshStandardMaterial({ color: markCol[mk], roughness: 0.5, emissive: mk === "open" ? 0x3a0618 : 0 }) : tblM);
      top.position.set(X(t.x), 0.38, Z(t.y)); root.add(top);
      const leg = new THREE.Mesh(new THREE.BoxGeometry(t.w * 0.9, 0.34, 0.04), legM); leg.position.set(X(t.x), 0.18, Z(t.y)); root.add(leg);
      if (mk === "open") {
        const gl = glow(C.magenta, 1.6, 0.5); gl.position.set(X(t.x), 0.45, Z(t.y)); root.add(gl);
        this.anim.push((dt, tt) => { gl.material.opacity = 0.3 + 0.3 * Math.sin(tt * 4); });
      }
    });
    // located alerts: pin + uncertainty disc
    locs.forEach(L => {
      const col = L.open ? C.magenta : 0x13875a;
      const disc = new THREE.Mesh(new THREE.CircleGeometry(Math.max(0.35, L.r), 48), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.14, depthWrite: false }));
      disc.rotation.x = -Math.PI / 2; disc.position.set(X(L.x), 0.01, Z(L.y)); root.add(disc);
      const pin = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 24), new THREE.MeshStandardMaterial({ color: col, roughness: 0.35, emissive: col, emissiveIntensity: 0.25 }));
      pin.rotation.x = Math.PI; const y0 = 1.05; pin.position.set(X(L.x), y0, Z(L.y)); root.add(pin);
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 16), pin.material); head.position.set(X(L.x), y0 + 0.24, Z(L.y)); root.add(head);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.26, 48), new THREE.MeshBasicMaterial({ color: col, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
      ring.rotation.x = -Math.PI / 2; ring.position.set(X(L.x), 0.02, Z(L.y)); root.add(ring);
      this.anim.push((dt, tt) => {
        const b = reduce ? 0 : Math.sin(tt * 3 + L.id) * 0.06; pin.position.y = y0 + b; head.position.y = y0 + 0.24 + b;
        const p = (tt * 0.7 + L.id * 0.3) % 1; ring.scale.setScalar(1 + p * (L.open ? 4 : 2)); ring.material.opacity = (1 - p) * (L.open ? 0.7 : 0.3);
      });
    });
    // seekers: pylons with a status light
    layout.seekers.forEach(k => {
      const on = online.includes(k.id);
      const g = new THREE.Group(); g.position.set(X(k.x), 0, Z(k.y)); root.add(g);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.9, 24), new THREE.MeshStandardMaterial({ color: on ? C.indigo : 0xffffff, roughness: 0.4 }));
      body.position.y = 0.45; g.add(body);
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 14), new THREE.MeshBasicMaterial({ color: on ? 0x9b93ff : 0xc9ccdf })); cap.position.y = 0.96; g.add(cap);
      if (on) {
        const gl = glow(C.indigo, 1.0, 0.6); gl.position.y = 0.96; g.add(gl);
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.24, 0.27, 48), new THREE.MeshBasicMaterial({ color: C.indigo, transparent: true, side: THREE.DoubleSide, depthWrite: false }));
        ring.rotation.x = -Math.PI / 2; ring.position.y = 0.015; g.add(ring);
        this.anim.push((dt, tt) => { const p = (tt * 0.45 + k.id * 0.25) % 1; ring.scale.setScalar(1 + p * 3.5); ring.material.opacity = (1 - p) * 0.5; });
      }
      const c = document.createElement("canvas"); c.width = 96; c.height = 64; const x = c.getContext("2d");
      x.fillStyle = on ? "#4b3fe0" : "#5d6283"; x.font = "700 40px 'IBM Plex Mono', monospace"; x.textAlign = "center"; x.fillText("S" + k.id, 48, 46);
      const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tx, transparent: true, depthWrite: false })); s.scale.set(0.6, 0.4, 1); s.position.y = 1.35; g.add(s);
    });
    this.place();
  }
}

// ---------------------------------------------------------------- bootstrap
const ok = webglOK();
window.RSFX = {
  ok,
  mount(kind, ...args) {
    if (!ok) return null;
    try { return new ({ hero: HeroSeeker, sonar: Sonar3D, heat: HeatCore, room: Room3D }[kind])(...args); }
    catch (e) { console.warn("3D disabled for", kind, e); return null; }
  },
};
document.documentElement.classList.toggle("has-3d", ok);
window.dispatchEvent(new Event("rsfx-ready"));
