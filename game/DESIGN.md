# RubbleSeek: Field Trainer v2 (Unity + Blender)

The training game of the RubbleSeek project. It teaches the two real jobs of the seeker with the real radio model
and the real firmware behaviour. Everything the player sees on the seeker (OLED, buzzer, HOTTER/COLDER, distance
range) must come from the same model as the device (`app/trainer/physics.js`, a copy of `explainer/shared/physics.js`,
and the firmware constants in `include/config.h`).

Engine: Unity 6.3 LTS (URP), built for WebGL (runs inside the phone app and the Node-RED dashboard) and macOS (demo).
Assets: authored in Blender 5.2 by Python scripts (`game/blender/*.py`), exported to `game/assets/` as GLB **and** FBX.
The existing web trainer (`app/trainer/`) stays as the light fallback.

## 1. Flow

Title → **Scenario** (Rescue: collapse site | Exam: phone check) → **Avatar** (3, turntable preview) → Mission select
→ Briefing → Play → Debrief (stars, RSSI chart, path map, the honest lesson) → next mission.

## 2. Scenarios

### 2.1 Rescue: "Collapse site"
A village street in the High Atlas (Al Haouz) at dusk after the earthquake. Collapsed houses, rubble piles, a rescue
camp. The player walks the site with the handheld seeker (S5), picks a phone in the list, follows hotter/colder to it,
presses MARK. Teammates (the two avatars not chosen) stand around: their phones are decoys (≥ −60 dBm → "Ignore team
phones"). Missions: open air tutorial; earth brick (pisé) 30 cm; concrete block 50 cm + team decoy; two victims under
60 cm of stone; reinforced concrete 80 cm at night with three phones, one switched off (cannot be detected: say so).

Rubble piles are half-ellipsoids for the radio model: `{rx, rz, h}` in metres. Visual piles must match these footprints:
size **M** rx 3.2, rz 2.6, h 1.55 and size **L** rx 4.2, rz 3.2, h 1.9.
Materials (loss per 10 cm of solid): wood/furniture 1.5 dB, earth brick 3 dB, concrete block 5 dB, stone 6 dB,
reinforced concrete 9 dB.

### 2.2 Exam: "Phone check"
A classroom, 10 × 8 m, daylight. 20 desks in 4 rows × 5 columns (same layout as `app/room.js` grid preset:
desk centres x = 1, 3, 5, 7, 9 m; y = 1.6, 3.47, 5.33, 7.2 m from the board wall; desk 1.2 × 0.6 m). Four fixed seekers
S1–S4 in the corners at (0.3, 0.3), (9.7, 0.3), (0.3, 7.7), (9.7, 7.7). The player is the proctor with the handheld S5.
Steps of a mission: (1) baseline learning of the empty room (projector, access point and the proctor's own phone are
learned and ignored), (2) students sit and write, (3) an alert appears with a zone and an uncertainty disc on the room
plan (presence = low priority, in use = high priority), (4) the proctor walks there calmly: hotter/colder appears only
inside the alert area, (5) the proctor decides at one desk: "Phone found" or "Checked, nothing".
Rules the game enforces: an alert is a cue to look, never proof (a wrong accusation costs more than a slow check);
running or hovering over students lowers the room's calm; phones that are off or in flight mode are never detected.
Missions: tutorial (one phone on standby in a bag); phone in use under a desk; two phones + seeker S2 fails (zones get
coarser, seekers re-laid out); decoys (a phone in the corridor stays below the room threshold, a smartwatch on BLE).

## 3. Avatars

Three people, one skeleton, one animation set. Each has two outfits: **rescue** and **proctor**.

| Id | Name | Rescue outfit | Proctor outfit | Silhouette |
|---|---|---|---|---|
| `amina` | Amina | Protection Civile: orange jumpsuit, white helmet with head torch, grey gloves, knee pads | navy blazer, light shirt, lanyard badge, low bun | medium height, slim |
| `youssef` | Youssef | firefighter / USAR: dark navy jacket and trousers with hi-vis yellow reflective bands, red helmet, backpack radio | charcoal sweater over shirt, lanyard badge, short beard | tall, broad |
| `salma` | Salma | Red Crescent volunteer: white vest with red band over dark top, cap, medical side bag, headscarf | long cardigan, headscarf, lanyard badge, glasses | shorter, compact |

Non-player characters reuse the skeleton: students (4 looks, seated), a second proctor at the front desk.

Art direction: stylised realism for a modern mobile game. Believable proportions (about 6.5 heads), clean readable shapes,
simple faces (eyes, brows, nose hint), no uncanny detail. Colours are sober and true to real gear; hi-vis parts are the
accents. Baked ambient occlusion in the textures. No logos of real organisations: generic emblems only.

## 4. Skeleton (Unity Humanoid compatible names, T-pose rest, metres, character faces −Y in Blender)

`Root` (at the feet, on the ground) → `Hips` → `Spine` → `Chest` → `Neck` → `Head`;
`Chest` → `LeftShoulder` → `LeftUpperArm` → `LeftLowerArm` → `LeftHand` (same on the right);
`Hips` → `LeftUpperLeg` → `LeftLowerLeg` → `LeftFoot` → `LeftToes` (same on the right);
attachment bones (no deformation): `Prop_R` and `Prop_L` (children of the hands, palm centre), `Prop_Head` (helmet lamp).
All characters use the identical hierarchy and bone names so every clip plays on every character.

## 5. Animation clips (30 fps, in place, no root motion; loops have identical first and last frame)

| Clip | Length | Loop | Description |
|---|---|---|---|
| `Idle` | 3.0 s | yes | standing, seeker in the right hand at chest height, looks at its screen, breathing, weight shift |
| `Walk` | 1.0 s | yes | natural walk, seeker held in front, left arm swings, head scans a little |
| `Jog` | 0.7 s | yes | faster, body leaning |
| `SneakWalk` | 1.2 s | yes | slow careful steps, seeker steady (exam room, calm) |
| `CrouchIdle` | 3.0 s | yes | squat, seeker held low near the ground |
| `CrouchWalk` | 1.2 s | yes | crouched walk, seeker low |
| `Mark` | 1.2 s | no | left thumb presses the MARK button on the seeker, then the left arm plants a marker down |
| `Celebrate` | 1.8 s | no | short fist pump and look up, then back to idle pose |
| `Inspect` | 2.0 s | no | bends at the hips to look under a desk, seeker lowered, back up |
| `Confirm` | 1.4 s | no | calm open-hand gesture forward (proctor: "please show me"), nod |
| `Wrong` | 1.4 s | no | head shake, shoulders drop |
| `StandIdle` | 4.0 s | yes | no seeker, arms relaxed, looks around (teammates) |
| `Wave` | 1.6 s | no | teammate waves |
| `SitWrite` | 4.0 s | yes | seated at a desk, right hand writes, head down |
| `SitIdle` | 4.0 s | yes | seated, thinking, small head moves |
| `SitNervous` | 4.0 s | yes | seated, glances down at the lap (phone under the desk), quick look up |
| `SitCaught` | 1.6 s | no | seated, looks up, hands open |

Seat height 0.45 m, desk top 0.74 m. Seated clips keep the hips at the seat, feet on the floor.

## 6. Asset conventions

- Units: metres. Blender: Z up, characters and props face −Y. Origin at the base centre, on the ground.
- GLB: glTF 2.0 binary, Y up, standard PBR (metallic-roughness), textures embedded, one skinned mesh per character.
- FBX: for Unity (`axis_forward='-Z'`, `axis_up='Y'`, unit scale applied, no leaf bones, all actions baked).
- One material per object where possible; base colour texture includes the baked AO; separate normal map only where it
  really shows. Texture sizes: characters 1024², props 512²–1024², rubble piles and buildings ≤ 2048². JPG/PNG.
- Budgets: avatar ≤ 7 000 triangles, student ≤ 2 500, prop ≤ 1 500 (hero props ≤ 4 000), rubble pile ≤ 14 000,
  building ≤ 8 000. Rescue scene ≤ 180 000 triangles in view, exam scene ≤ 120 000.
- Files: `game/assets/characters/`, `game/assets/props/`, `game/assets/rescue/`, `game/assets/exam/`, each with a
  `manifest.json` (name, files, triangles, size in metres, pivot, collider hint, material slots, clips).
- Previews for review: `game/assets/previews/*.png` (turnarounds, animation strips, assembled scenes).
- Licences: everything is generated by our scripts, or CC0 with the source recorded in `game/ASSET_LICENSES.md`.

## 7. Palettes (docs/PROJECT_BRIEF.md §9)

Rescue UI: ground `#0a0d0e`, surfaces `#121719`, hairlines `#1d2529`, text `#eef2f3`, muted `#9fabb1`, amber `#ffb020`,
very close `#ff6a3d`, cold `#4aa3ff`, found `#5fd6a0`. Fonts: Barlow Condensed (headings), IBM Plex Sans, IBM Plex Mono.
Exam UI: ground `#f4f5fb`, cards `#ffffff`, lines `#e1e3ef`, ink `#161a3a`, muted `#5d6283`, indigo `#4b3fe0`,
in-use alert `#d62f6c`, standby `#1676b3`, OK `#13875a`. Headings in Bricolage Grotesque.
World lighting: rescue = dusk (warm low sun, cold shadows, work lights, dust); exam = soft daylight from the windows.
