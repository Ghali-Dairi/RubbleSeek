// The console over the 3D site: fixed 1600 x 900 CSS layout.
//   left    SIGNAL PHYSICS: wave facts, the link budget of the last frame as a waterfall, material and depth
//   right   TELEMETRY: the same data at each hop (ESP32 serial line -> gateway JSON -> MQTT topic -> Node-RED -> dashboard)
//   bottom  RSSI chart (raw frames and the Kalman line), the seeker's LCD, the buzzer
//   top     title, chapters, and the caption that explains the current step
// update(view) redraws everything from one pipeline snapshot, so a captured frame depends only on t.
import {ALERT_LEVEL, FREQ, L_BODY, LAMBDA, MATERIALS, SENS, TEAM_RSSI, TX_BLE, TX_WIFI} from './physics.js';

export const C = {ink: '#1f2a33', mute: '#6b7681', faint: '#aab3bb', line: 'rgba(31,42,51,.18)', paper: 'rgba(250,251,252,.92)', accent: '#e8590c', blue: '#2f6fa8', green: '#1e8e5a', red: '#c7362b', amber: '#b7791f'};
export const CHAPTERS = [
  ['site', 'THE SITE'],
  ['signal', 'THE SIGNAL'],
  ['rubble', 'THROUGH RUBBLE'],
  ['search', 'SEARCHING'],
  ['track', 'HOTTER / COLDER'],
  ['telemetry', 'TELEMETRY'],
  ['alert', 'VICTIM ALERT'],
];
const CSS = `
#app{font-family:Inter,system-ui,sans-serif;color:${C.ink};-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
.ui{position:absolute;inset:0;pointer-events:none}
.pn{position:absolute;background:${C.paper};border:1px solid ${C.line};border-radius:10px;box-shadow:0 6px 18px -10px rgba(20,30,40,.25)}
.hd{position:absolute;font-size:10px;font-weight:800;letter-spacing:1.6px;text-transform:uppercase;white-space:nowrap}
.hd i{font-style:normal;color:${C.accent};margin-right:6px}
.lb{font-size:9px;font-weight:700;letter-spacing:1.1px;color:${C.mute};text-transform:uppercase;white-space:nowrap}
.mono{font-family:'JetBrains Mono',ui-monospace,monospace}
.chip{position:absolute;height:22px;padding:0 10px;display:flex;align-items:center;font-size:9px;font-weight:800;letter-spacing:1.2px;border:1px solid ${C.line};border-radius:999px;background:rgba(250,251,252,.92);color:${C.ink};white-space:nowrap}
.chip.on{background:${C.ink};color:#fff;border-color:${C.ink}}
.cap{position:absolute;left:332px;width:936px;top:52px;text-align:center}
.cap>b{display:block;font-size:24px;font-weight:800;letter-spacing:.2px}
.cap>span{display:block;margin:7px auto 0;max-width:820px;font-size:14.5px;line-height:1.45;color:#34414c;background:rgba(250,251,252,.78);border-radius:8px;padding:5px 12px}
.row{position:absolute;display:flex;align-items:center;justify-content:space-between;font-size:11.5px}
.row .v{font-family:'JetBrains Mono',monospace;font-weight:700}
.row>span{background:rgba(250,251,252,.92);position:relative;z-index:2;padding:0 2px}
.wf{position:absolute;height:15px;border-radius:3px}
.ln{position:absolute;left:12px;right:12px;font:500 9.6px/1.35 'JetBrains Mono',monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.stage{position:absolute;left:12px;right:12px;border:1px solid ${C.line};border-radius:8px;background:#fff}
.stage .t{position:absolute;left:10px;top:7px;font-size:9px;font-weight:800;letter-spacing:1.3px}
.stage .t em{font-style:normal;color:${C.mute};font-weight:600;letter-spacing:.6px;margin-left:6px;text-transform:none}
.dot{position:absolute;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;border-radius:50%;background:${C.accent};box-shadow:0 0 0 3px rgba(232,89,12,.18)}
.badge{display:inline-block;padding:2px 7px;border-radius:999px;font-size:9px;font-weight:800;letter-spacing:1px}
.lcd{position:absolute;background:#7fd34a;border:6px solid #2b3137;border-radius:8px;font:600 19px/1.25 'JetBrains Mono',monospace;color:#1c3310;padding:6px 10px;white-space:pre;letter-spacing:1px}
.tag{position:absolute;transform:translate(-50%,-100%);white-space:nowrap;font-size:10.5px;font-weight:700;background:rgba(250,251,252,.94);border:1px solid ${C.line};border-radius:6px;padding:3px 7px;margin-top:-10px}
.tag em{font-style:normal;color:${C.mute};font-weight:600}
.cur{position:absolute;left:0;top:0;z-index:50;filter:drop-shadow(0 2px 3px rgba(0,0,0,.3))}
.ring{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:2px solid ${C.accent};opacity:0;z-index:49}
`;
const el = (h) => {
  const d = document.createElement('div');
  d.innerHTML = h.trim();
  return d.firstElementChild;
};
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;');

export function createConsole(app) {
  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.appendChild(style);
  const ui = el(`<div class="ui"></div>`);
  app.appendChild(ui);
  const add = (h) => ui.appendChild(el(h));

  // ------------------------------------------------------------ top bar
  add(`<div style="position:absolute;left:16px;top:14px;font-size:15px;font-weight:800;letter-spacing:.4px">RUBBLE<span style="color:${C.accent}">SEEK</span> <span class="lb" style="margin-left:8px">how a buried phone is found · ESP32 → gateway → MQTT → Node-RED → dashboard</span></div>`);
  const chips = {};
  {
    let x = 1584;
    for (const [k, txt] of [...CHAPTERS].reverse()) {
      const w = txt.length * 6.6 + 24;
      x -= w;
      chips[k] = add(`<div class="chip" data-ch="${k}" style="left:${x}px;top:10px;width:${w}px;justify-content:center">${txt}</div>`);
      x -= 5;
    }
  }
  const cap = add(`<div class="cap"><b></b><span></span></div>`);

  // ------------------------------------------------------------ left: signal physics
  const L = {x: 16, y: 52, w: 302, h: 632};
  add(`<div class="pn" style="left:${L.x}px;top:${L.y}px;width:${L.w}px;height:${L.h}px"></div>`);
  add(`<div class="hd" style="left:${L.x + 14}px;top:${L.y + 13}px"><i>●</i>SIGNAL PHYSICS</div>`);
  add(`<div style="position:absolute;left:${L.x + 14}px;top:${L.y + 36}px;width:${L.w - 28}px;display:grid;grid-template-columns:auto auto;row-gap:5px;font-size:11.5px">
    <span class="lb">FREQUENCY</span><span class="mono" style="text-align:right;font-weight:700">${(FREQ / 1e9).toFixed(3)} GHz</span>
    <span class="lb">WAVELENGTH λ = c / f</span><span class="mono" style="text-align:right;font-weight:700">${(LAMBDA * 100).toFixed(1)} cm</span>
    <span class="lb">BLE ADVERT</span><span class="mono" style="text-align:right;font-weight:700">every 0.25 s · ${TX_BLE} dBm</span>
    <span class="lb">WI-FI PROBE BURST</span><span class="mono" style="text-align:right;font-weight:700">every 6 s · ${TX_WIFI} dBm</span>
    <span class="lb">ESP32 HEARS DOWN TO</span><span class="mono" style="text-align:right;font-weight:700">${SENS} dBm</span></div>`);
  add(`<div class="hd" style="left:${L.x + 14}px;top:${L.y + 150}px"><i>›</i>LINK BUDGET · LAST FRAME</div>`);
  const WF = {x: L.x + 14, y: L.y + 172, w: L.w - 28};
  const wfRows = ['tx', 'body', 'air', 'mat', 'bend', 'fade'].map((k, i) =>
    add(`<div class="row" style="left:${WF.x}px;top:${WF.y + i * 33}px;width:${WF.w}px;height:14px"><span data-l></span><span class="v" data-v></span></div>`));
  const wfBars = wfRows.map((_, i) => add(`<div class="wf" style="top:${WF.y + i * 33 + 16}px"></div>`));
  const rxRow = add(`<div class="row" style="left:${WF.x}px;top:${WF.y + 6 * 33 + 2}px;width:${WF.w}px;height:22px;border-top:1px solid ${C.line};padding-top:6px"><span style="font-weight:800">RSSI AT THE SEEKER</span><span class="v" data-v style="font-size:15px"></span></div>`);
  const heardB = add(`<div style="position:absolute;left:${WF.x}px;top:${WF.y + 6 * 33 + 34}px"></div>`);
  // scale: -110 .. +15 dBm across the width
  const X = (dbm) => WF.x + ((dbm + 110) / 125) * WF.w;
  add(`<div style="position:absolute;left:${X(SENS)}px;top:${WF.y + 12}px;width:0;height:${6 * 33}px;border-left:1.5px dashed ${C.red};opacity:.45"></div>`);
  add(`<div class="lb" style="position:absolute;left:${X(SENS) + 4}px;top:${WF.y + 6 * 33 - 2}px;color:${C.red}">${SENS}</div>`);
  add(`<div class="hd" style="left:${L.x + 14}px;top:${L.y + 476}px"><i>›</i>RUBBLE</div>`);
  const matChips = MATERIALS.map((m, i) =>
    add(`<div class="chip" data-mat="${m.key}" style="left:${L.x + 14 + (i % 2) * 140}px;top:${L.y + 498 + Math.floor(i / 2) * 28}px;width:134px;height:22px;justify-content:space-between"><span>${m.short}</span><span class="mono" style="font-weight:600;color:${C.mute}">${m.db10}</span></div>`));
  add(`<div class="lb" style="position:absolute;left:${L.x + 158}px;top:${L.y + 559}px;font-size:8px;width:134px;white-space:normal;line-height:1.3">dB lost per 10 cm of solid material · rubble ≈ 40 % air</div>`);
  const depthRow = add(`<div class="row" style="left:${L.x + 14}px;top:${L.y + 590}px;width:${L.w - 28}px"><span class="lb">BURIED UNDER</span><span class="v" data-v></span></div>`);
  const depthHit = add(`<div style="position:absolute;left:${L.x + 14}px;top:${L.y + 610}px;width:${L.w - 28}px;height:12px"><div style="position:absolute;left:0;right:0;top:5px;height:2px;background:${C.line}"></div><div data-k style="position:absolute;top:0;width:12px;height:12px;margin-left:-6px;border-radius:50%;background:${C.accent}"></div></div>`);

  // ------------------------------------------------------------ right: telemetry pipeline
  const R = {x: 1282, y: 52, w: 302, h: 832};
  add(`<div class="pn" style="left:${R.x}px;top:${R.y}px;width:${R.w}px;height:${R.h}px"></div>`);
  add(`<div class="hd" style="left:${R.x + 14}px;top:${R.y + 13}px"><i>●</i>TELEMETRY · ONE PATH, 5 HOPS</div>`);
  const ST = [
    ['esp', 'ESP32', 'USB serial · 115200 baud · text', 128],
    ['gw', 'GATEWAY.PY', 'line → JSON · checks commands', 104],
    ['mq', 'MQTT BROKER', 'topic · QoS', 62],
    ['nr', 'NODE-RED', 'victim rule · team list', 150],
    ['db', 'DASHBOARD', 'what the base sees', 176],
  ];
  const stage = {};
  {
    let y = R.y + 36;
    for (const [k, name, sub, h] of ST) {
      stage[k] = {y, h, n: add(`<div class="stage" style="top:${y}px;height:${h}px;left:${R.x + 12}px;right:${1600 - R.x - R.w + 12}px"><div class="t">${name}<em>${sub}</em></div></div>`)};
      y += h + 22;
    }
  }
  const espLines = Array.from({length: 6}, (_, i) => add(`<div class="ln" style="left:${R.x + 24}px;right:${1600 - R.x - R.w + 24}px;top:${stage.esp.y + 26 + i * 16}px"></div>`));
  const gwJson = add(`<div class="ln" style="left:${R.x + 24}px;right:${1600 - R.x - R.w + 24}px;top:${stage.gw.y + 26}px;white-space:pre-wrap;height:72px;font-size:9px"></div>`);
  const mqTopic = add(`<div class="ln" style="left:${R.x + 24}px;right:${1600 - R.x - R.w + 24}px;top:${stage.mq.y + 26}px;height:30px;white-space:pre-wrap"></div>`);
  const nrBox = add(`<div style="position:absolute;left:${R.x + 24}px;width:${R.w - 48}px;top:${stage.nr.y + 26}px;height:${stage.nr.h - 32}px;font-size:10.5px"></div>`);
  const dbBox = add(`<div style="position:absolute;left:${R.x + 24}px;width:${R.w - 48}px;top:${stage.db.y + 26}px;height:${stage.db.h - 32}px;font-size:10.5px"></div>`);
  const dots = Array.from({length: 8}, () => add(`<div class="dot" style="opacity:0"></div>`));

  // ------------------------------------------------------------ bottom: chart, LCD, buzzer
  const B = {x: 332, y: 700, w: 936, h: 184};
  add(`<div class="pn" style="left:${B.x}px;top:${B.y}px;width:${B.w}px;height:${B.h}px"></div>`);
  add(`<div class="hd" style="left:${B.x + 14}px;top:${B.y + 12}px"><i>●</i>SENSOR 1 · RSSI OF PHONE C <span class="lb" style="margin-left:6px">dots raw · line Kalman</span></div>`);
  const chart = add(`<svg style="position:absolute;left:${B.x + 14}px;top:${B.y + 32}px" width="470" height="142"></svg>`);
  add(`<div class="hd" style="left:${B.x + 506}px;top:${B.y + 12}px"><i>●</i>ACTUATOR 2 · LCD 16×2</div>`);
  const lcd = add(`<div class="lcd" style="left:${B.x + 506}px;top:${B.y + 36}px;width:232px;height:74px"></div>`);
  const lcdNote = add(`<div class="lb" style="position:absolute;left:${B.x + 506}px;top:${B.y + 122}px;width:232px;white-space:normal;line-height:1.4;font-size:8.5px"></div>`);
  add(`<div class="hd" style="left:${B.x + 760}px;top:${B.y + 12}px"><i>●</i>ACTUATOR 1 · BUZZER</div>`);
  const buzz = add(`<svg style="position:absolute;left:${B.x + 760}px;top:${B.y + 32}px" width="164" height="70"></svg>`);
  const buzzTxt = add(`<div style="position:absolute;left:${B.x + 760}px;top:${B.y + 108}px;width:164px;font-size:11px;line-height:1.5"></div>`);

  // ------------------------------------------------------------ 3D tags and the operator's cursor
  const tags = Array.from({length: 4}, () => add(`<div class="tag" style="opacity:0"></div>`));
  const cursor = add(`<svg class="cur" width="22" height="26" viewBox="0 0 22 26"><path d="M2 2 L2 21 L7 16.5 L10.5 24 L14 22.5 L10.6 15.2 L17 15 Z" fill="#fff" stroke="${C.ink}" stroke-width="1.6" stroke-linejoin="round"/></svg>`);
  const ring = add(`<div class="ring"></div>`);

  const spots = {
    ...Object.fromEntries(CHAPTERS.map(([k]) => [k, (() => {
      const r = chips[k].getBoundingClientRect ? null : null;
      return [parseFloat(chips[k].style.left) + parseFloat(chips[k].style.width) / 2, 21];
    })()])),
    ...Object.fromEntries(MATERIALS.map((m, i) => [`mat:${m.key}`, [L.x + 14 + (i % 2) * 140 + 67, L.y + 498 + Math.floor(i / 2) * 28 + 11]])),
    team: [R.x + 150, stage.db.y + stage.db.h - 20],
    trackC: [R.x + 150, stage.db.y + 92],
  };

  let lastLine = '';
  const S2 = {};
  return {
    root: ui,
    chips,
    matChips,
    depthHit,
    spots,
    stage,
    /**
     * v: {sn, chapter, caption:[title, text], hist:{raw:[[t,raw]], sm:[[t,sm]], t}, lines:[{t,s}], cmds, beeps,
     *     tags:[{at:[x,y], html, o}], cursor:{x,y,press,ring,ringX,ringY,o}, flow:{t, lines}, team, dash}
     */
    update(v) {
      const sn = v.sn;
      for (const [k] of CHAPTERS) chips[k].classList.toggle('on', k === v.chapter);
      cap.firstChild.textContent = v.caption[0];
      cap.lastChild.innerHTML = v.caption[1];
      cap.style.opacity = v.captionO ?? 1;
      // ---- link budget waterfall
      const b = sn.bud;
      const rows = [
        ['Phone transmits (BLE)', b.tx, C.ink],
        ['Body, pocket, antenna', -L_BODY, C.mute],
        [`Air · ${b.d.toFixed(1)} m · n = 2.2`, -b.air, C.blue],
        [`Rubble · ${(b.matLen * 100).toFixed(0)} cm of cover`, -b.mat, C.accent],
        ['Bend where it leaves the pile', -b.bend, C.amber],
        ['Multipath (reflections)', b.fade, C.green],
      ];
      let lvl = 0;
      rows.forEach(([name, dv, col], i) => {
        wfRows[i].querySelector('[data-l]').textContent = name;
        wfRows[i].querySelector('[data-v]').textContent = (dv >= 0 ? '+' : '') + dv.toFixed(1) + ' dB';
        const a = i === 0 ? 0 : lvl;
        const z = i === 0 ? dv : lvl + dv;
        const x0 = X(Math.min(a, z));
        const x1 = X(Math.max(a, z));
        Object.assign(wfBars[i].style, {left: `${x0}px`, width: `${Math.max(2, x1 - x0)}px`, background: col, opacity: i === 3 ? 1 : 0.75});
        lvl = z;
      });
      const rxv = b.rx;
      rxRow.querySelector('[data-v]').textContent = rxv.toFixed(1) + ' dBm';
      const heard = rxv >= SENS;
      heardB.innerHTML = heard
        ? `<span class="badge" style="background:#e3f3ea;color:${C.green}">HEARD</span> <span class="lb" style="margin-left:6px">${(rxv - SENS).toFixed(0)} dB above the ESP32's limit</span>`
        : `<span class="badge" style="background:#fbe9e7;color:${C.red}">NOT HEARD</span> <span class="lb" style="margin-left:6px">${(SENS - rxv).toFixed(0)} dB below the ESP32's limit</span>`;
      matChips.forEach((c) => c.classList.toggle('on', c.dataset.mat === sn.mat));
      depthRow.querySelector('[data-v]').textContent = `${(sn.depth * 100).toFixed(0)} cm of rubble`;
      depthHit.querySelector('[data-k]').style.left = `${((sn.depth - 0.2) / 1.0) * 100}%`;

      // ---- chart: last 25 s
      const T1 = v.hist.t;
      const T0 = T1 - 25;
      const cx = (t) => ((t - T0) / 25) * 440 + 28;
      const cy = (r) => 8 + ((-35 - r) / 65) * 118;
      let svg = '';
      for (const r of [-40, -60, -80, -100]) svg += `<line x1="28" x2="468" y1="${cy(r)}" y2="${cy(r)}" stroke="#e6e9ec"/><text x="0" y="${cy(r) + 3}" font-size="9" fill="${C.mute}" font-family="JetBrains Mono">${r}</text>`;
      svg += `<line x1="28" x2="468" y1="${cy(ALERT_LEVEL)}" y2="${cy(ALERT_LEVEL)}" stroke="${C.accent}" stroke-dasharray="4 3"/><text x="466" y="${cy(ALERT_LEVEL) - 4}" font-size="8.5" text-anchor="end" fill="${C.accent}" font-family="Inter" font-weight="700">ALERT LEVEL ${ALERT_LEVEL}</text>`;
      svg += `<line x1="28" x2="468" y1="${cy(SENS)}" y2="${cy(SENS)}" stroke="${C.red}" stroke-dasharray="2 3"/><text x="466" y="${cy(SENS) - 4}" font-size="8.5" text-anchor="end" fill="${C.red}" font-family="Inter" font-weight="700">NOT HEARD BELOW ${SENS}</text>`;
      for (const [t, r, kind] of v.hist.raw) if (t >= T0) svg += `<circle cx="${cx(t)}" cy="${cy(Math.max(-100, r))}" r="${kind === 'wifi' ? 3 : 2}" fill="${kind === 'wifi' ? C.blue : '#9aa5ae'}"/>`;
      const sm = v.hist.sm.filter(([t]) => t >= T0);
      if (sm.length > 1) svg += `<polyline fill="none" stroke="${C.accent}" stroke-width="2.4" points="${sm.map(([t, r]) => `${cx(t).toFixed(1)},${cy(r).toFixed(1)}`).join(' ')}"/>`;
      chart.innerHTML = svg;

      // ---- LCD
      lcd.textContent = v.lcd.join('\n');
      lcdNote.textContent = v.lcdNote;

      // ---- buzzer: the last 3 s of beeps (pitch = height), and the current tone
      let bs = `<rect x="0" y="0" width="164" height="70" rx="6" fill="#fff" stroke="${C.line}"/>`;
      for (const bp of v.beeps) {
        const age = v.hist.t - bp.t;
        if (age < 0 || age > 3) continue;
        const x = 160 - (age / 3) * 156;
        const h = 6 + ((bp.hz - 300) / 2400) * 56;
        bs += `<rect x="${x.toFixed(1)}" y="${(64 - h).toFixed(1)}" width="${Math.max(2, (bp.dur / 3) * 156).toFixed(1)}" height="${h.toFixed(1)}" fill="${bp.kind === 'alarm' ? C.red : bp.kind === 'mark' ? C.green : C.accent}" rx="1"/>`;
      }
      buzz.innerHTML = bs;
      const cur = v.beeps.filter((bp) => v.hist.t >= bp.t && v.hist.t < bp.t + bp.dur).pop();
      buzzTxt.innerHTML = sn.state === 'TRACK' && !sn.lost
        ? `<b class="mono">${Math.round(400 + 16 * sn.level)} Hz</b> · beep every <b class="mono">${900 - 7 * sn.level} ms</b><br><span style="color:${C.mute}">proximity ${sn.level} % ${cur ? '· <b style="color:' + C.accent + '">BEEP</b>' : ''}</span>`
        : sn.alertId ? `<b style="color:${C.red}">ALARM</b> · 3×3 beeps at 2.6 kHz` : `<span style="color:${C.mute}">silent in SCAN mode<br>(beeps while tracking)</span>`;

      // ---- telemetry: the serial lines, what each hop makes of the newest one
      const lines = v.lines.slice(-6);
      espLines.forEach((n, i) => {
        const l = lines[i - (6 - lines.length)];
        n.textContent = l ? l.s : '';
        const fresh = l && v.hist.t - l.t < 0.6;
        n.style.color = !l ? C.ink : l.s[0] === 'E' || l.s[0] === 'A' ? C.accent : l.s[0] === 'T' ? C.blue : C.ink;
        n.style.fontWeight = fresh ? 800 : 500;
      });
      const newest = v.focusLine || lines[lines.length - 1];
      if (newest) {
        gwJson.textContent = newest.json;
        mqTopic.innerHTML = `<span style="color:${C.blue};font-weight:700">${esc(newest.topic)}</span><br><span style="color:${C.mute}">QoS ${newest.qos} · ${newest.qos ? 'must arrive (events, acks)' : 'resent every second, a loss is fine'}</span>`;
      }
      // the rule
      const ids = sn.devs.map((d) => d.id);
      nrBox.innerHTML = `<div class="lb" style="margin-bottom:5px;white-space:normal;line-height:1.35">alert if ≥ ${ALERT_LEVEL} dBm for ${sn.holdS} s · team = phones ≥ ${TEAM_RSSI} dBm</div>` + ids.slice(0, 3).map((id) => {
        const d = sn.devs.find((x) => x.id === id);
        const team = sn.team[id];
        const seen = sn.ruleSeen[id];
        const done = sn.ruleDone[id];
        const k = seen === undefined ? 0 : Math.min(1, (sn.t - seen) / sn.holdS);
        const st = team ? `<span class="badge" style="background:#e8f0f8;color:${C.blue}">TEAM · IGNORED</span>` : done ? `<span class="badge" style="background:#fbe9e7;color:${C.red}">ALERT SENT</span>` : seen !== undefined ? `<span class="mono" style="font-size:10px">${(sn.t - seen).toFixed(0)} / ${sn.holdS} s</span>` : `<span style="color:${C.mute};font-size:10px">below level</span>`;
        return `<div style="display:flex;align-items:center;gap:7px;margin:4px 0"><b class="mono" style="width:16px">${id}</b><span class="mono" style="width:44px;font-size:10px">${d.rssi}</span>
          <span style="flex:1;height:6px;background:#eef1f3;border-radius:3px;position:relative"><span style="position:absolute;left:0;top:0;bottom:0;width:${(team ? 0 : k * 100).toFixed(0)}%;background:${done ? C.red : C.accent};border-radius:3px"></span></span>${st}</div>`;
      }).join('') + (v.cmdOut ? `<div style="margin-top:6px;font:600 9.5px 'JetBrains Mono',monospace;color:${C.accent}">↓ ${esc(v.cmdOut)}</div>` : '');
      // the dashboard
      const near = sn.devs.filter((d) => d.rssi >= -85 && d.age < 15).length;
      dbBox.innerHTML = `<div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:6px;text-align:center">
        <div><div class="lb">MODE</div><b style="font-size:15px">${sn.state === 'TRACK' ? 'TRACK ' + sn.target : 'SCAN'}</b></div>
        <div><div class="lb">NEARBY</div><b style="font-size:15px">${near}</b></div>
        <div><div class="lb">PROXIMITY</div><b style="font-size:15px;color:${C.accent}">${sn.level}%</b></div></div>
        <div style="margin-top:8px;border-top:1px solid ${C.line}">${sn.devs.slice(0, 3).map((d) => `<div style="display:flex;justify-content:space-between;padding:3px 2px;border-bottom:1px solid #f0f2f4;${d.id === sn.target ? 'background:#fff3ea' : ''}"><b class="mono">${d.id}</b><span class="mono">${d.rssi} dBm</span><span style="color:${C.mute}">${sn.team[d.id] ? 'team' : sn.ruleDone[d.id] ? '⚠ alert' : d.id === sn.vid ? 'buried?' : ''}</span></div>`).join('')}</div>
        <div style="display:flex;gap:6px;margin-top:8px"><span class="badge" style="background:${C.ink};color:#fff">TRACK</span><span class="badge" style="background:#e8f0f8;color:${C.blue}">IGNORE TEAM</span><span class="badge" style="background:#e3f3ea;color:${C.green}">MARK</span></div>`;
      // packets travelling down the pipe (one dot per recent line, 0.9 s from ESP32 to dashboard)
      const ys = ST.map(([k]) => stage[k].y + stage[k].h / 2);
      const xs = R.x + 18;
      dots.forEach((d, i) => {
        const l = v.flow[i];
        if (!l) return (d.style.opacity = 0);
        const k = (v.hist.t - l.t) / 0.9;
        if (k < 0 || k > 1) return (d.style.opacity = 0);
        const seg = Math.min(3.999, k * 4);
        const j = Math.floor(seg);
        const y = ys[j] + (ys[j + 1] - ys[j]) * (seg - j);
        Object.assign(d.style, {left: `${xs}px`, top: `${y}px`, opacity: 1, background: l.up ? C.blue : C.accent});
      });
      // ---- tags on the 3D scene
      tags.forEach((n, i) => {
        const g = v.tags[i];
        if (!g || !g.at || g.o < 0.02) return (n.style.opacity = 0);
        n.innerHTML = g.html;
        Object.assign(n.style, {left: `${g.at[0]}px`, top: `${g.at[1]}px`, opacity: g.o});
      });
      // ---- cursor
      const c = v.cursor;
      cursor.style.opacity = c ? c.o ?? 1 : 0;
      if (c) {
        cursor.style.transform = `translate(${c.x - 2}px,${c.y - 2}px) scale(${c.press ? 0.88 : 1})`;
        ring.style.opacity = c.ring > 0 ? c.ring : 0;
        if (c.ring > 0) Object.assign(ring.style, {left: `${c.ringX}px`, top: `${c.ringY}px`, transform: `scale(${1.6 - c.ring * 0.6})`});
      } else ring.style.opacity = 0;
    },
  };
}
