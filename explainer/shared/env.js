// The village around the collapsed house: sky, Atlas foothills, dusty ground with stones, earth-brick houses with
// windows and parapets, the standing remnant of the fallen house (jagged wall + hanging slab), roof beams and rebar in
// the pile, and drifting dust. Concrete textures: Poly Haven concrete_floor_worn_001 (CC0), embedded (tex_data.js).
// Everything is seeded: the same village every time.
import * as THREE from 'three';
import {RoomEnvironment} from 'three/addons/environments/RoomEnvironment.js';
import {rng} from 'teardown-kit/util.js';
import {PILE, pileTop} from './physics.js';
import {DIFF, NORM, ROUGH} from './tex_data.js';

const loadTex = (url, srgb, rep) =>
  new THREE.TextureLoader().loadAsync(url).then((t) => {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = 8;
    if (rep) t.repeat.set(rep, rep);
    return t;
  });
const canvasTex = (w, h, draw, srgb = true) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
};

// earth-brick (pisé / adobe) wall: rendered plaster over brick courses, patches where the plaster fell off
function earthWall(g, w, h, seed = 3) {
  const R = rng(seed);
  g.fillStyle = '#d9bd94';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2600; i++) {
    g.fillStyle = `rgba(${R() < 0.5 ? '90,60,30' : '255,240,215'},${0.04 + R() * 0.06})`;
    g.fillRect(R() * w, R() * h, 1 + R() * 3, 1 + R() * 3);
  }
  // brick courses showing through where the plaster is gone
  for (let p = 0; p < 4; p++) {
    const px = R() * w;
    const py = R() * h;
    const pw = 24 + R() * 40;
    const ph = 16 + R() * 22;
    g.save();
    g.beginPath();
    g.ellipse(px, py, pw, ph, R(), 0, 7);
    g.clip();
    g.fillStyle = '#b48c62';
    g.fillRect(px - pw, py - ph, pw * 2, ph * 2);
    for (let y = py - ph; y < py + ph; y += 14) {
      g.fillStyle = 'rgba(90,60,35,.3)';
      g.fillRect(px - pw, y, pw * 2, 2);
      const off = (Math.floor(y / 14) % 2) * 15;
      for (let x = px - pw + off; x < px + pw; x += 30) g.fillRect(x, y, 2, 14);
    }
    g.restore();
  }
  // rain streaks
  for (let i = 0; i < 40; i++) {
    g.fillStyle = 'rgba(80,55,30,.06)';
    g.fillRect(R() * w, 0, 2 + R() * 4, h * (0.3 + R() * 0.7));
  }
}

export async function createEnv(scene, renderer, cut) {
  // ------------------------------------------------------------ image-based light + sky
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.55;
  const HORIZON = new THREE.Color('#e7e2d8');
  scene.background = canvasTex(4, 512, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#9fbdd6');
    gr.addColorStop(0.55, '#d5dde2');
    gr.addColorStop(0.75, '#e7e2d8');
    gr.addColorStop(1, '#e7e2d8');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, h);
  });
  scene.fog = new THREE.Fog(HORIZON, 40, 260);

  const [diff, norm, rough] = await Promise.all([loadTex(DIFF, true), loadTex(NORM, false), loadTex(ROUGH, false)]);
  const R = rng(1908);

  // ------------------------------------------------------------ Atlas foothills on the horizon
  {
    const pts = [];
    const segs = 160;
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const hgt = 9 + 7 * Math.sin(a * 3.1 + 1) + 5 * Math.sin(a * 7.3) + 2.5 * Math.sin(a * 17.9 + 2);
      pts.push(a, Math.max(3, hgt));
    }
    const pos = [];
    const col = [];
    const rad = 115;
    const cTop = new THREE.Color('#8f948f');
    const cBot = new THREE.Color('#b9b3a3');
    for (let i = 0; i < segs; i++) {
      const [a0, h0, a1, h1] = [pts[i * 2], pts[i * 2 + 1], pts[i * 2 + 2], pts[i * 2 + 3]];
      const p = (a, y) => [Math.cos(a) * rad, y, Math.sin(a) * rad];
      pos.push(...p(a0, -1), ...p(a1, -1), ...p(a1, h1), ...p(a0, -1), ...p(a1, h1), ...p(a0, h0));
      col.push(...cBot.toArray(), ...cBot.toArray(), ...cTop.toArray(), ...cBot.toArray(), ...cTop.toArray(), ...cTop.toArray());
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    const m = new THREE.Mesh(g, new THREE.MeshBasicMaterial({vertexColors: true, side: THREE.DoubleSide, fog: true}));
    scene.add(m);
  }

  // ------------------------------------------------------------ ground: worn concrete / packed earth, dust around the pile
  {
    const gd = diff.clone();
    gd.repeat.set(36, 36);
    const gn = norm.clone();
    gn.repeat.set(36, 36);
    const gr = rough.clone();
    gr.repeat.set(36, 36);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(130, 96), new THREE.MeshStandardMaterial({map: gd, normalMap: gn, roughnessMap: gr, color: '#fff0d6', roughness: 1, normalScale: new THREE.Vector2(0.45, 0.45)}));
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    // a dusty halo of crushed material around the pile
    const halo = canvasTex(256, 256, (g, w, h) => {
      const gr2 = g.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, w / 2);
      gr2.addColorStop(0, 'rgba(150,120,85,.75)');
      gr2.addColorStop(0.6, 'rgba(170,140,105,.35)');
      gr2.addColorStop(1, 'rgba(170,140,105,0)');
      g.fillStyle = gr2;
      g.fillRect(0, 0, w, h);
      const r = rng(5);
      for (let i = 0; i < 1500; i++) {
        const a = r() * 7;
        const d = Math.sqrt(r()) * w * 0.48;
        g.fillStyle = `rgba(${r() < 0.5 ? '70,55,40' : '235,220,200'},${0.25 * (1 - d / (w * 0.5))})`;
        g.fillRect(w / 2 + Math.cos(a) * d, h / 2 + Math.sin(a) * d, 2, 2);
      }
    });
    const dust = new THREE.Mesh(new THREE.PlaneGeometry(16, 13), new THREE.MeshStandardMaterial({map: halo, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2}));
    dust.rotation.x = -Math.PI / 2;
    dust.position.y = 0.01;
    dust.receiveShadow = true;
    scene.add(dust);
  }

  // ------------------------------------------------------------ houses still standing: earth brick, windows, parapets
  const wallTex = canvasTex(512, 512, (g, w, h) => earthWall(g, w, h, 3));
  const houseMat = (rx, ry) => {
    const t = wallTex.clone();
    t.repeat.set(rx, ry);
    t.needsUpdate = true;
    return new THREE.MeshStandardMaterial({map: t, color: '#e3c8a2', roughness: 0.95, normalMap: norm, normalScale: new THREE.Vector2(0.35, 0.35)});
  };
  const darkMat = new THREE.MeshStandardMaterial({color: '#3a2f27', roughness: 0.9});
  const woodMat = new THREE.MeshStandardMaterial({color: '#7a5a3a', roughness: 0.85});
  const house = (x, z, w, h, d, ry = 0) => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), houseMat(w / 3, h / 3));
    body.position.y = h / 2;
    const par = new THREE.Mesh(new THREE.BoxGeometry(w + 0.12, 0.35, d + 0.12), houseMat(w / 3, 0.15));
    par.position.y = h + 0.12;
    g.add(body, par);
    // windows and a door on the face towards the site (+z)
    const nW = Math.max(1, Math.floor(w / 2.2));
    for (let i = 0; i < nW; i++) {
      const wx = -w / 2 + (w / (nW + 1)) * (i + 1);
      const win = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.75, 0.06), darkMat);
      win.position.set(wx, h * 0.62, d / 2 + 0.01);
      const sill = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.06, 0.12), woodMat);
      sill.position.set(wx, h * 0.62 - 0.42, d / 2 + 0.04);
      g.add(win, sill);
    }
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.85, 1.85, 0.06), woodMat);
    door.position.set(w * 0.28, 0.93, d / 2 + 0.01);
    g.add(door);
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    g.traverse((o) => {
      if (o.isMesh) o.castShadow = o.receiveShadow = true;
    });
    scene.add(g);
  };
  for (const [x, z, w, h, d, ry] of [
    [-9.5, -9.5, 5.5, 3.3, 4.2, 0.08], [8.5, -10.5, 6.2, 3.8, 4.6, -0.12], [12.5, 2.5, 4.4, 3, 5, -1.4],
    [-19, -3, 4.8, 3.1, 4.2, 0.9], [-1.5, -15, 5.2, 3.5, 4, 0], [17, -7, 4.5, 3.2, 4.5, -0.6], [-26, -12, 6, 3.4, 5, 0.3],
  ]) house(x, z, w, h, d, ry);

  // ------------------------------------------------------------ what is left of the fallen house
  const conc = (col = '#b8b2a8') => new THREE.MeshStandardMaterial({map: diff, normalMap: norm, roughnessMap: rough, color: col, roughness: 1, clippingPlanes: [cut], clipShadows: true, side: THREE.DoubleSide});
  {
    // back wall, broken: columns of different heights (jagged top), earth-brick render
    const wm = houseMat(1, 1);
    for (let i = 0; i < 11; i++) {
      const hh = 0.6 + Math.abs(Math.sin(i * 1.7 + 0.4)) * 2.2 * (1 - Math.abs(i - 3.5) / 9);
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.62, hh, 0.38), wm);
      col.position.set(-3.1 + i * 0.6, hh / 2, -2.75 - (i % 3) * 0.04);
      col.rotation.z = (R() - 0.5) * 0.05;
      col.castShadow = col.receiveShadow = true;
      scene.add(col);
    }
    // the floor slab that fell: one end still on the wall, the other in the pile
    const slab = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.16, 1.8), conc('#bdb6ab'));
    slab.position.set(-1.2, 1.25, -1.9);
    slab.rotation.set(0.5, 0.15, 0.22);
    slab.castShadow = slab.receiveShadow = true;
    scene.add(slab);
  }

  // ------------------------------------------------------------ roof beams, rebar, loose stones
  const beams = new THREE.Group();
  for (const [x, y, z, ry, rz, l] of [[-1.6, 0.9, 0.9, 0.4, 0.25, 3.2], [1.4, 1.1, -0.6, -0.9, -0.3, 2.8], [-0.4, 0.6, 1.6, 1.4, 0.15, 2.5], [2.1, 0.5, 1.1, 0.2, 0.4, 2.2]]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(l, 0.14, 0.14), new THREE.MeshStandardMaterial({color: '#6f5236', roughness: 0.9, clippingPlanes: [cut], clipShadows: true}));
    b.position.set(x, y, z);
    b.rotation.set(0, ry, rz);
    b.castShadow = true;
    beams.add(b);
  }
  scene.add(beams);
  const rebar = new THREE.Group();
  for (let i = 0; i < 16; i++) {
    const a = R() * Math.PI * 2;
    const rr = 0.4 + R() * 0.85;
    const x = Math.cos(a) * PILE.rx * rr * 0.8;
    const z = Math.sin(a) * PILE.rz * rr * 0.8;
    const y = pileTop(x, z) - 0.15;
    const l = 0.6 + R() * 0.9;
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, l, 6), new THREE.MeshStandardMaterial({color: '#6b4a35', roughness: 0.6, metalness: 0.5, clippingPlanes: [cut]}));
    b.position.set(x, y + l / 2 * 0.8, z);
    b.rotation.set((R() - 0.5) * 1.2, R() * 3, (R() - 0.5) * 1.2);
    rebar.add(b);
  }
  scene.add(rebar);
  {
    const N = 420;
    const stones = new THREE.InstancedMesh(new THREE.DodecahedronGeometry(1, 0), new THREE.MeshStandardMaterial({map: diff, normalMap: norm, color: '#c8b89c', roughness: 1}), N);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const c = new THREE.Color();
    for (let i = 0; i < N; i++) {
      const a = R() * Math.PI * 2;
      const d = 1.0 + R() ** 1.8 * 4.2;
      const x = Math.cos(a) * PILE.rx * d * 0.95;
      const z = Math.sin(a) * PILE.rz * d * 0.95;
      const s = 0.04 + R() * 0.16 * (1.6 - Math.min(1.4, d / 3));
      e.set(R() * 3, R() * 3, R() * 3);
      q.setFromEuler(e);
      m.compose(new THREE.Vector3(x, s * 0.4, z), q, new THREE.Vector3(s, s * (0.5 + R() * 0.4), s));
      stones.setMatrixAt(i, m);
      stones.setColorAt(i, c.set(R() < 0.6 ? '#f5d9ae' : '#ece6dc').multiplyScalar(1.05 + R() * 0.3));
    }
    stones.castShadow = stones.receiveShadow = true;
    scene.add(stones);
  }

  // ------------------------------------------------------------ drifting dust (positions are a function of t)
  const DN = 500;
  const dustGeo = new THREE.BufferGeometry();
  const base = new Float32Array(DN * 4);
  for (let i = 0; i < DN; i++) base.set([(R() - 0.5) * 22, R() * 4.5, (R() - 0.5) * 16, R() * 10], i * 4);
  const dpos = new Float32Array(DN * 3);
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
  const dustPts = new THREE.Points(dustGeo, new THREE.PointsMaterial({color: '#bba98c', size: 0.035, transparent: true, opacity: 0.55, depthWrite: false}));
  scene.add(dustPts);

  return {
    diff, norm, rough,
    update(t, matKey) {
      rebar.visible = matKey === 'rc' || matKey === 'block';
      for (let i = 0; i < DN; i++) {
        const [x, y, z, ph] = base.subarray(i * 4, i * 4 + 4);
        dpos[i * 3] = -11 + ((((x + 11 + t * 0.35 + ph) % 22) + 22) % 22);
        dpos[i * 3 + 1] = y + 0.25 * Math.sin(t * 0.7 + ph);
        dpos[i * 3 + 2] = z + 0.3 * Math.sin(t * 0.4 + ph * 2);
      }
      dustGeo.attributes.position.needsUpdate = true;
    },
  };
}
