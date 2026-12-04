// The Blender collapse-site kit (assets/rescue: manifest.json, layout_site.json, 32 GLBs, sky panoramas).
// Loaded lazily, only when the rescue scenario is entered; the procedural site in world.js stays as the fallback.
// Approach copied from game/assets/_check_rescue/index.html (meshopt decoder, sky as background + environment,
// ground detail in onBeforeCompile, a light in front of every 'lamp' slot).
// It also turns a rescue level (levels.js, procedural coordinates) into the same level on this site: the piles go
// into the layout's pile slots with the slot's ellipsoid, so the radio model's makePile() and the visible pile agree.
import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';

const BASE = new URL('./assets/rescue/', import.meta.url).href;
let kitP = null;

/** Download everything once (per page). onProgress(done, total). Resolves null when the kit is missing or broken. */
export function loadSiteKit(onProgress) {
  if (kitP) return kitP;
  kitP = (async () => {
    const [manifest, layout] = await Promise.all(['manifest.json', 'layout_site.json'].map((f) => fetch(BASE + f).then((r) => (r.ok ? r.json() : Promise.reject(new Error(f))))));
    const loader = new GLTFLoader();
    loader.setMeshoptDecoder(MeshoptDecoder);
    const tex = new THREE.TextureLoader();
    const used = new Set([layout.ground.asset, layout.backdrop.asset, ...layout.objects.map((o) => o.asset)]);
    for (const a of manifest.assets) if (a.category === 'pile') used.add(a.name);
    const assets = manifest.assets.filter((a) => used.has(a.name));
    const total = assets.length + 3;
    let done = 0;
    const tick = () => onProgress && onProgress(++done, total);
    const lib = {};
    const meta = {};
    await Promise.all(assets.map(async (a) => {
      const g = await loader.loadAsync(BASE + a.files.glb);
      g.scene.traverse((o) => {
        if (o.isMesh) o.castShadow = o.receiveShadow = true;
      });
      lib[a.name] = g.scene;
      meta[a.name] = a;
      tick();
    }));
    const img = async (f, srgb) => {
      const t = await tex.loadAsync(BASE + f);
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      tick();
      return t;
    };
    const [dusk, night, detail] = await Promise.all([img(layout.sky.dusk, true), img(layout.sky.night, true), img(manifest.images.ground_detail, true)]);
    for (const t of [dusk, night]) t.mapping = THREE.EquirectangularReflectionMapping;
    detail.wrapS = detail.wrapT = THREE.RepeatWrapping;
    return {manifest, layout, lib, meta, sky: {dusk, night}, detail};
  })().catch(() => null);
  return kitP;
}

const STYLE = {air: 'wood', earth: 'earth', block: 'block', stone: 'stone', rc: 'rc'};
const deg = THREE.MathUtils.degToRad;

/** Same level, placed on the kit's site. Slots per level (indices into layout.pile_slots). */
const SLOTS = {1: [], 2: [1], 3: [1, 2], 4: [1, 3, 2], 5: [1, 4, 2, 3]};
export function kitLevel(L, kit) {
  const lay = kit.layout;
  const S = lay.player_start;
  const start = {x: S.x, z: S.z, head: deg(S.rot_y || 0)};
  const fwd = [Math.sin(start.head), Math.cos(start.head)];
  const right = [-fwd[1], fwd[0]];
  const assetFor = (size) => {
    const want = `pile_${STYLE[L.mat]}_${size}`;
    if (kit.lib[want]) return want;
    const alt = `pile_${STYLE[L.mat]}_M`;
    return kit.lib[alt] ? alt : Object.keys(kit.lib).find((n) => n.startsWith('pile_') && n.endsWith('_' + size)) || 'pile_wood_M';
  };
  const piles = (SLOTS[L.n] || []).map((si, i) => {
    const s = lay.pile_slots[si];
    const asset = assetFor(s.size);
    const e = kit.meta[asset].ellipsoid;
    return {x: s.x, z: s.z, rx: e.rx, rz: e.rz, h: e.h, rot: -deg(s.rot_y), asset, old: L.piles[i]};
  });
  // victims keep their place relative to their pile (offsets scaled to the new ellipsoid)
  const victims = L.victims.map((v) => {
    if (v.pile < 0) return {...v, x: start.x + fwd[0] * 17.5 - right[0] * 3, z: start.z + fwd[1] * 17.5 - right[1] * 3};
    const p = piles[v.pile];
    const o = p.old || {rx: p.rx, rz: p.rz};
    return {...v, ox: v.ox * (p.rx / o.rx), oz: v.oz * (p.rz / o.rz)};
  });
  // the team: two by the player at the start, the third one probing a pile without a phone
  const withPhone = new Set(L.victims.map((v) => v.pile));
  const team = L.team.map((t, i) => {
    if (!t.probe) {
      const side = i === 0 ? -1 : 1;
      return {...t, x: start.x + right[0] * 0.95 * side - fwd[0] * 0.25, z: start.z + right[1] * 0.95 * side - fwd[1] * 0.25, head: start.head + side * 0.9};
    }
    const pi = piles.findIndex((_, k) => !withPhone.has(k));
    const p = piles[pi >= 0 ? pi : 0];
    const sx = Math.sign(-p.x) || 1;
    return {...t, x: p.x + sx * (p.rx + 0.7), z: p.z, head: Math.atan2(-sx, 0)};
  });
  const deco = L.n === 1 ? [(() => {
    const s = lay.pile_slots[0];
    const e = kit.meta.pile_wood_M ? kit.meta.pile_wood_M.ellipsoid : {rx: 3.2, rz: 2.6, h: 1.55};
    return {x: s.x, z: s.z, rx: e.rx, rz: e.rz, h: e.h, rot: -deg(s.rot_y), asset: 'pile_wood_M'};
  })()] : [];
  const site = {minX: -27, maxX: 27, minZ: -27, maxZ: 27};
  // multipath: the near buildings and the piles reflect
  const scatter = lay.objects.filter((o) => /house_(standing|collapsed)|wall_fragment/.test(o.asset) && Math.hypot(o.x, o.z) < 22).slice(0, 5).map((o) => [o.x, 1.8, o.z, 0.3]);
  const mapSite = {minX: -13, maxX: 13, minZ: -18, maxZ: 27};
  return {...L, piles: piles.map(({old, ...p}) => p), victims, team, deco, walls: [], lights: [], start, site, mapSite, scatter, kit: true};
}

/** Build the static dressing into `scene`. Returns {group, colliders, dropFar(on), setNight(on), dispose()}. */
export function buildSiteKit(kit, scene, {shadowMap}) {
  const group = new THREE.Group();
  const lay = kit.layout;
  const disp = [];
  const place = (name, x, z, rot = 0, s = 1) => {
    const src = kit.lib[name];
    if (!src) return null;
    const o = src.clone(true);
    o.position.set(x, 0, z);
    o.rotation.y = deg(rot);
    o.scale.setScalar(s);
    group.add(o);
    return o;
  };
  const ground = place(lay.ground.asset, 0, 0);
  const mnt = place(lay.backdrop.asset, 0, 0);
  const mntMats = [];
  if (mnt) mnt.traverse((o) => {
    if (o.isMesh) {
      o.material = o.material.clone();
      disp.push(o.material);
      o.material.fog = false;
      o.castShadow = o.receiveShadow = false;
      mntMats.push({m: o.material, c: o.material.color.clone()});
    }
  });
  if (ground) ground.traverse((o) => {
    if (!o.isMesh) return;
    o.castShadow = false;
    o.material = o.material.clone();
    disp.push(o.material);
    o.material.onBeforeCompile = (sh) => {
      sh.uniforms.detailMap = {value: kit.detail};
      sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= texture2D(detailMap, vMapUv * 24.0).rgb * 2.0;').replace('void main() {', 'uniform sampler2D detailMap;\nvoid main() {');
    };
  });
  const colliders = [];
  const far = [];
  let lamps = 0;
  const lampLights = [];
  for (const e of lay.objects) {
    const o = place(e.asset, e.x, e.z, e.rot_y, e.scale ?? 1);
    if (!o) continue;
    const m = kit.meta[e.asset] || {};
    if (Math.hypot(e.x, e.z) > 18 && /house_background|olive|power_pole/.test(e.asset)) far.push(o);
    if (/scatter_|barrier_tape|traffic_cone/.test(e.asset)) {
      o.traverse((q) => {
        if (q.isMesh) q.castShadow = false;
      });
    } else {
      o.updateMatrixWorld(true);
      const bb = new THREE.Box3().setFromObject(o);
      const shrink = /house_|wall_fragment/.test(e.asset) ? 0.45 : 0.05;
      const hx = (bb.max.x - bb.min.x) / 2 - shrink;
      const hz = (bb.max.z - bb.min.z) / 2 - shrink;
      if (hx > 0.12 && hz > 0.12) colliders.push({x: (bb.max.x + bb.min.x) / 2, z: (bb.max.z + bb.min.z) / 2, hx, hz, h: bb.max.y});
    }
    if (m.lamp_height_m && lamps < 6) {
      // the 'lamp' slot glows; a warm spot light in front of it
      o.traverse((q) => {
        if (q.isMesh && q.material && q.material.name === 'lamp') {
          q.material = q.material.clone();
          disp.push(q.material);
          q.material.emissive = new THREE.Color('#ffe2b0');
          q.material.emissiveIntensity = 3;
          q.material.toneMapped = false;
        }
      });
      const l = new THREE.SpotLight(0xffd9a0, m.lamp_height_m > 3 ? 240 : 80, 34, 1.0, 0.7, 1.6);
      l.position.set(0, m.lamp_height_m, 0.3);
      l.target.position.set(0, 0, m.lamp_height_m > 3 ? 7 : 3.5);
      o.add(l, l.target);
      lampLights.push(l);
      lamps++;
    }
  }
  scene.add(group);
  void shadowMap;
  return {
    group, colliders,
    dropFar(on) {
      for (const o of far) o.visible = !on;
    },
    setNight(on) {
      for (const {m, c} of mntMats) m.color.copy(on ? new THREE.Color('#141a2c') : c);
      for (const l of lampLights) l.intensity = (l.userData.base ??= l.intensity) * (on ? 1.4 : 1);
    },
    dispose() {
      scene.remove(group);
      for (const d of disp) d.dispose();
    },
  };
}

/** Place one kit pile (visual only; physics comes from makePile with the same ellipsoid). */
export function placeKitPile(kit, p, parent) {
  const src = kit.lib[p.asset];
  if (!src) return null;
  const o = src.clone(true);
  o.position.set(p.x, 0, p.z);
  o.rotation.y = -p.rot;
  parent.add(o);
  return o;
}
