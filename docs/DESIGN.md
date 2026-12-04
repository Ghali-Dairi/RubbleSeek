# App design

The app is a Web Bluetooth progressive web app (Chrome on Android). It talks to the seeker over the GATT service in PROJECT_BRIEF.md §6 (and §8 for exam mode).

## Screens

| Screen | Mode | Content |
|---|---|---|
| Pair | neutral | seekers nearby, 6-digit passkey from the seeker's LCD |
| Choose a mode | neutral | Rescue card (dark radar preview) and Exam card (light room preview) |
| Scan | rescue | telemetry strip, full-circle range radar, air-activity bars, phones closest first |
| Track | rescue | FAR→NEAR heat gauge, HOTTER/COLDER, search trail of last 10 steps, 30 s signal chart, mute, Mark find here |
| Finds | rescue | sketch map with legend, spots with status buttons |
| Learn the room | exam | 3-step progress, baseline countdown, room plan with seekers S1–S4, ignored devices |
| Phone check | exam | elapsed / open alerts / seekers, room zone map, activity timeline, alerts, end session |

## Palettes (never mix them)

**Rescue – dark, night-ready field instrument**
ground `#0a0d0e` · surfaces `#121719` · hairlines `#1d2529` · text `#eef2f3` · muted `#9fabb1` · accent amber `#ffb020` · very close `#ff6a3d` · cold `#4aa3ff` · found `#5fd6a0`

**Exam – light, calm, institutional**
ground `#f4f5fb` · cards `#ffffff` · lines `#e1e3ef` · ink `#161a3a` · muted `#5d6283` · accent indigo `#4b3fe0` · active-use alert `#d62f6c` · standby `#1676b3` · OK `#13875a`

**Pair / Mode:** neutral graphite `#14181b`.

## Type

- Rescue headings: Barlow Condensed (uppercase labels)
- Exam headings: Bricolage Grotesque
- Body: IBM Plex Sans · signal values: IBM Plex Mono
- Touch targets ≥ 44 px. Distances always shown as ranges ("≈ 1–3 m").
