// Exam-mode console over the 3D room, fixed 1600 x 900 (exam palette from docs/DESIGN.md: light, indigo, magenta).
//   left    SESSION (phase, ignore list, calibration, seekers) + RADIO IN THE ROOM (phone -> each seeker)
//   right   EXAM PIPELINE: ESP-NOW reports -> S1 fusion + ranking -> BLE GATT -> proctor app -> outcome
//   bottom  room map (top view), fingerprint matching, the handheld S5 (verify at desk)
import {ALERT_MIN_HITS, ALERT_MIN_RSSI, alertJson, N_IN, ROOM, SENS, TABLES, VERIFY_AREA} from './physics.js';

export const C = {ink: '#161a3a', mute: '#5d6283', line: '#e1e3ef', paper: 'rgba(255,255,255,.94)', indigo: '#4b3fe0', mag: '#d62f6c', blue: '#1676b3', green: '#13875a', amber: '#b7791f'};
export const CHAPTERS = [['room', 'THE ROOM'], ['baseline', 'BASELINE'], ['calibrate', 'FINGERPRINTS'], ['exam', 'THE EXAM'], ['locate', 'WHICH DESK?'], ['pipeline', 'TELEMETRY'], ['verify', 'VERIFY'], ['limits', 'LIMITS']];
const CSS = `
#app{font-family:Inter,system-ui,sans-serif;color:${C.ink};-webkit-font-smoothing:antialiased;font-variant-numeric:tabular-nums}
.ui{position:absolute;inset:0;pointer-events:none}
.pn{position:absolute;background:${C.paper};border:1px solid ${C.line};border-radius:12px;box-shadow:0 8px 22px -14px rgba(22,26,58,.35)}
.hd{position:absolute;font-size:10px;font-weight:800;letter-spacing:1.6px;text-transform:uppercase;white-space:nowrap}
.hd i{font-style:normal;color:${C.indigo};margin-right:6px}
.lb{font-size:9px;font-weight:700;letter-spacing:1.1px;color:${C.mute};text-transform:uppercase;white-space:nowrap}
.mono{font-family:'JetBrains Mono',ui-monospace,monospace}
.chip{position:absolute;height:22px;padding:0 10px;display:flex;align-items:center;font-size:9px;font-weight:800;letter-spacing:1.2px;border:1px solid ${C.line};border-radius:999px;background:#fff;color:${C.ink};white-space:nowrap}
.chip.on{background:${C.indigo};color:#fff;border-color:${C.indigo}}
.cap{position:absolute;left:332px;width:936px;top:52px;text-align:center}
.cap>b{display:block;font-size:24px;font-weight:800}
.cap>span{display:block;margin:7px auto 0;max-width:840px;font-size:14.5px;line-height:1.45;color:#2c3160;background:rgba(255,255,255,.8);border-radius:8px;padding:5px 12px}
.badge{display:inline-block;padding:2px 7px;border-radius:999px;font-size:9px;font-weight:800;letter-spacing:1px}
.stage{position:absolute;border:1px solid ${C.line};border-radius:9px;background:#fff}
.stage .t{position:absolute;left:10px;top:7px;font-size:9px;font-weight:800;letter-spacing:1.3px}
.stage .t em{font-style:normal;color:${C.mute};font-weight:600;letter-spacing:.5px;margin-left:6px}
.ln{position:absolute;font:500 9.6px/1.4 'JetBrains Mono',monospace;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tag{position:absolute;transform:translate(-50%,-100%);white-space:nowrap;font-size:10.5px;font-weight:700;background:rgba(255,255,255,.95);border:1px solid ${C.line};border-radius:6px;padding:3px 7px;margin-top:-8px}
.tag em{font-style:normal;color:${C.mute};font-weight:600}
.cur{position:absolute;left:0;top:0;z-index:50;filter:drop-shadow(0 2px 3px rgba(0,0,0,.3))}
.ring{position:absolute;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;border:2px solid ${C.indigo};opacity:0;z-index:49}
.lcd{position:absolute;background:#8fd65a;border:6px solid #2b3137;border-radius:8px;font:600 17px/1.25 'JetBrains Mono',monospace;color:#1c3310;padding:6px 9px;white-space:pre}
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

  add(`<div style="position:absolute;left:16px;top:14px;font-size:15px;font-weight:800">RUBBLE<span style="color:${C.indigo}">SEEK</span> <span style="color:${C.mag}">EXAM</span> <span class="lb" style="margin-left:8px">phones in an exam room · 3 fixed seekers + a handheld · ESP-NOW → BLE → proctor</span></div>`);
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

  // ------------------------------------------------------------ left
  const L = {x: 16, y: 52, w: 302, h: 632};
  add(`<div class="pn" style="left:${L.x}px;top:${L.y}px;width:${L.w}px;height:${L.h}px"></div>`);
  add(`<div class="hd" style="left:${L.x + 14}px;top:${L.y + 13}px"><i>●</i>SESSION · ROOM ${ROOM.name}</div>`);
  const sess = add(`<div style="position:absolute;left:${L.x + 14}px;top:${L.y + 36}px;width:${L.w - 28}px;font-size:12px"></div>`);
  add(`<div class="hd" style="left:${L.x + 14}px;top:${L.y + 300}px"><i>›</i>RADIO · PHONE → EACH SEEKER</div>`);
  const radio = add(`<div style="position:absolute;left:${L.x + 14}px;top:${L.y + 322}px;width:${L.w - 28}px;font-size:12px"></div>`);

  // ------------------------------------------------------------ right: pipeline
  const R = {x: 1282, y: 52, w: 302, h: 832};
  add(`<div class="pn" style="left:${R.x}px;top:${R.y}px;width:${R.w}px;height:${R.h}px"></div>`);
  add(`<div class="hd" style="left:${R.x + 14}px;top:${R.y + 13}px"><i>●</i>EXAM PIPELINE</div>`);
  const ST = [['esp', 'S2, S3 → S1', 'ESP-NOW · every 1 s · ch. 1', 120], ['lead', 'S1 LEAD', 'fusion · ignore list · ranking', 196], ['gatt', 'BLE GATT', 'Alerts characteristic · notify', 96], ['app', 'PROCTOR APP', 'seat + "this is a cue, not proof"', 170], ['log', 'SESSION LOG', 'CSV, deleted after the report', 126]];
  const stage = {};
  {
    let y = R.y + 36;
    for (const [k, n, s, h] of ST) {
      stage[k] = {y, h, n: add(`<div class="stage" style="left:${R.x + 12}px;top:${y}px;width:${R.w - 24}px;height:${h}px"><div class="t">${n}<em>${s}</em></div></div>`)};
      y += h + 20;
    }
  }
  const box = (k, extra = '') => add(`<div style="position:absolute;left:${R.x + 24}px;width:${R.w - 48}px;top:${stage[k].y + 26}px;height:${stage[k].h - 32}px;overflow:hidden;font-size:11px;${extra}"></div>`);
  const espB = box('esp');
  const leadB = box('lead');
  const gattB = box('gatt');
  const appB = box('app');
  const logB = box('log');
  const dots = Array.from({length: 6}, () => add(`<div style="position:absolute;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;border-radius:50%;background:${C.indigo};opacity:0"></div>`));

  // ------------------------------------------------------------ bottom: map, matching, handheld
  const B = {x: 332, y: 700, w: 936, h: 184};
  add(`<div class="pn" style="left:${B.x}px;top:${B.y}px;width:${B.w}px;height:${B.h}px"></div>`);
  add(`<div class="hd" style="left:${B.x + 14}px;top:${B.y + 12}px"><i>●</i>ROOM MAP · TOP VIEW</div>`);
  const map = add(`<svg style="position:absolute;left:${B.x + 14}px;top:${B.y + 32}px" width="200" height="142"></svg>`);
  add(`<div class="hd" style="left:${B.x + 232}px;top:${B.y + 12}px"><i>●</i>FINGERPRINT MATCH · LOWER = CLOSER</div>`);
  const match = add(`<svg style="position:absolute;left:${B.x + 232}px;top:${B.y + 32}px" width="430" height="142"></svg>`);
  add(`<div class="hd" style="left:${B.x + 680}px;top:${B.y + 12}px"><i>●</i>HANDHELD S5 · VERIFY</div>`);
  const lcd = add(`<div class="lcd" style="left:${B.x + 680}px;top:${B.y + 34}px;width:226px;height:62px"></div>`);
  const hand = add(`<div style="position:absolute;left:${B.x + 680}px;top:${B.y + 108}px;width:240px;font-size:11px;line-height:1.5"></div>`);

  const tags = Array.from({length: 6}, () => add(`<div class="tag" style="opacity:0"></div>`));
  const cursor = add(`<svg class="cur" width="22" height="26" viewBox="0 0 22 26"><path d="M2 2 L2 21 L7 16.5 L10.5 24 L14 22.5 L10.6 15.2 L17 15 Z" fill="#fff" stroke="${C.ink}" stroke-width="1.6" stroke-linejoin="round"/></svg>`);
  const ring = add(`<div class="ring"></div>`);

  const spots = {
    start: [L.x + 150, L.y + 70], calibrate: [L.x + 150, L.y + 150], exam: [L.x + 150, L.y + 110],
    verify: [R.x + 150, stage.app.y + stage.app.h - 26], found: [R.x + 90, stage.app.y + stage.app.h - 26],
  };
  return {
    root: ui, chips, spots, stage,
    update(v) {
      const sn = v.sn;
      for (const [k] of CHAPTERS) chips[k].classList.toggle('on', k === v.chapter);
      cap.firstChild.textContent = v.caption[0];
      cap.lastChild.innerHTML = v.caption[1];
      cap.style.opacity = v.captionO ?? 1;
      // ---- session
      const phaseTxt = {idle: 'ready', learning: 'learning the room', calibrating: 'fingerprinting desks', exam: 'exam running'}[sn.phase];
      const col = {idle: C.mute, learning: C.amber, calibrating: C.green, exam: C.indigo}[sn.phase];
      sess.innerHTML = `
        <div style="display:flex;justify-content:space-between;align-items:center"><span class="lb">STATE</span><span class="badge" style="background:${col}1a;color:${col}">${phaseTxt.toUpperCase()}</span></div>
        <div style="display:flex;justify-content:space-between;margin-top:9px"><span class="lb">SEEKERS ONLINE</span><b class="mono">${sn.seekers.length} / ${sn.seekers.length} <span style="color:${C.mute};font-weight:500">S1 S2 S3</span></b></div>
        <div style="margin-top:12px" class="lb">IGNORE LIST (BASELINE)</div>
        <div style="margin-top:4px;min-height:54px">${sn.ignored.length ? sn.ignored.map((x) => `<div>· ${esc(x)}</div>`).join('') : '<span style="color:' + C.mute + '">empty</span>'}</div>
        <div style="display:flex;justify-content:space-between;margin-top:8px"><span class="lb">DESKS FINGERPRINTED</span><b class="mono">${sn.fpDone} / ${TABLES.length}</b></div>
        <div style="height:6px;background:#eef0f7;border-radius:3px;margin-top:5px"><div style="height:6px;width:${(sn.fpDone / TABLES.length) * 100}%;background:${C.green};border-radius:3px"></div></div>
        <div style="display:flex;justify-content:space-between;margin-top:12px"><span class="lb">ALERT RULE</span><span class="mono" style="font-size:10.5px">new · ≥ ${ALERT_MIN_HITS} hits · ≥ ${ALERT_MIN_RSSI} dBm</span></div>
        <div style="display:flex;justify-content:space-between;margin-top:6px"><span class="lb">HITS OF THE NEW DEVICE</span><b class="mono" style="color:${sn.hits >= ALERT_MIN_HITS ? C.mag : C.ink}">${Math.min(sn.hits, ALERT_MIN_HITS)} / ${ALERT_MIN_HITS}${sn.hits >= ALERT_MIN_HITS ? ' ✓' : ''}</b></div>
        <div style="display:flex;justify-content:space-between;margin-top:6px"><span class="lb">OPEN ALERTS</span><b class="mono" style="color:${C.mag}">${sn.alerts.filter((a) => a.outcome === 0).length}</b></div>`;
      // ---- radio per seeker
      radio.innerHTML = sn.phone && sn.phone.on && sn.vec
        ? sn.seekers.map((s, q) => {
          const d = Math.hypot(sn.phone.x - s.x, sn.phone.y - s.y);
          const r = sn.vec[q];
          return `<div style="display:grid;grid-template-columns:30px 1fr 64px;gap:6px;align-items:center;margin:6px 0"><b>${s.name}</b>
            <div><div style="height:6px;background:#eef0f7;border-radius:3px"><div style="height:6px;width:${Math.max(0, (r + 95) * 100 / 55)}%;background:${C.mag};border-radius:3px"></div></div>
            <span class="lb" style="font-size:8px">${d.toFixed(1)} m · path loss ${(10 * N_IN * Math.log10(Math.max(0.3, d))).toFixed(0)} dB</span></div>
            <b class="mono" style="text-align:right">${r > -127 ? r + ' dBm' : '—'}</b></div>`;
        }).join('') + `<div style="color:${C.mute};font-size:10.5px;line-height:1.4;margin-top:8px">Indoors n = ${N_IN}: walls, desks and bodies add ±3 dB per desk. That is why each desk gets its own fingerprint instead of a distance formula.</div>`
        : `<div style="color:${C.mute};font-size:11.5px;line-height:1.45">No student phone transmitting.<br>Devices heard now: ${sn.devs.map((d) => esc(d.label)).join(', ')}.</div>`;
      // ---- pipeline
      espB.innerHTML = v.espnow.map((e) => `<div class="mono" style="font-size:10px;color:${v.hist.t - e.t < 0.6 ? C.indigo : C.ink};font-weight:${v.hist.t - e.t < 0.6 ? 800 : 500}">${esc(e.s)}</div>`).join('') || `<span style="color:${C.mute}">only during the exam: per-device RSSI, anonymous session key</span>`;
      leadB.innerHTML = sn.vec
        ? `<div class="mono" style="font-size:10.5px">by = [${sn.vec.join(', ')}]</div>
           <div class="lb" style="margin:6px 0 3px">BEST DESKS (FINGERPRINT COST)</div>` +
          sn.rank.slice(0, 4).map((r, i) => `<div style="display:flex;justify-content:space-between;font-size:11px;${i === 0 ? 'color:' + C.mag + ';font-weight:800' : ''}"><span>${i + 1}. desk ${r.name}</span><span class="mono">${r.cost.toFixed(0)}</span></div>`).join('') +
          `<div style="color:${C.mute};font-size:10px;margin-top:5px">cost = Σ (RSSI − fingerprint − offset)²</div>`
        : `<span style="color:${C.mute}">${sn.phase === 'calibrating' ? 'recording fingerprints: desk ' + (TABLES[sn.beaconTable] ? TABLES[sn.beaconTable].name : '…') : 'waiting for a new device'}</span>`;
      const al = sn.alerts[sn.alerts.length - 1];
      gattB.innerHTML = al ? `<div class="mono" style="font-size:9.6px;white-space:normal;word-break:break-all;color:${C.indigo}">${esc(alertJson(al))}</div>` : `<span style="color:${C.mute}">encrypted link, passkey pairing</span>`;
      appB.innerHTML = al
        ? `<div style="display:flex;justify-content:space-between;align-items:center"><b style="font-size:15px">Alert #${al.id}</b><span class="badge" style="background:${al.outcome === 2 ? '#e3f3ea' : al.outcome === 1 ? '#eef0f7' : '#fbe4ec'};color:${al.outcome === 2 ? C.green : al.outcome === 1 ? C.mute : C.mag}">${['OPEN', 'CHECKED, NOTHING', 'PHONE FOUND'][al.outcome]}</span></div>
           <div style="margin-top:4px">Likely seat <b style="color:${C.mag};font-size:15px">${al.seat}</b> <span style="color:${C.mute}">· also ${al.rank.slice(1).join(', ')}</span></div>
           <div style="color:${C.mute};font-size:10.5px;margin-top:3px">A new device is present here. This is a cue to look, never proof.</div>
           <div style="display:flex;gap:6px;margin-top:8px"><span class="badge" style="background:#e3f3ea;color:${C.green}">PHONE FOUND</span><span class="badge" style="background:#eef0f7;color:${C.mute}">CHECKED, NOTHING</span><span class="badge" style="background:${C.indigo};color:#fff">VERIFY AT DESK</span></div>`
        : `<span style="color:${C.mute}">no alert</span>`;
      logB.innerHTML = v.lines.slice(-6).map((l) => `<div class="mono" style="font-size:9.6px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${l.t.toFixed(0).padStart(3)}s ${esc(l.s)}</div>`).join('');
      // packets: ESP-NOW up to S1, then S1 -> GATT -> app for alerts
      const ys = ST.map(([k]) => stage[k].y + stage[k].h / 2);
      dots.forEach((d, i) => {
        const p = v.flow[i];
        if (!p) return (d.style.opacity = 0);
        const k = (v.hist.t - p.t) / 0.8;
        if (k < 0 || k > 1) return (d.style.opacity = 0);
        const a = p.from;
        const b = p.to;
        const y = ys[a] + (ys[b] - ys[a]) * k;
        Object.assign(d.style, {left: `${R.x + 18}px`, top: `${y}px`, opacity: 1, background: p.alert ? C.mag : C.indigo});
      });
      // ---- map
      const mx = (x) => 6 + (x / ROOM.W) * 188;
      const my = (y) => 4 + (y / ROOM.H) * 134;
      let ms = `<rect x="6" y="4" width="188" height="134" rx="4" fill="#f4f5fb" stroke="${C.line}"/><line x1="70" x2="130" y1="5" y2="5" stroke="${C.ink}" stroke-width="3"/>`;
      for (const t of TABLES) {
        const r = sn.rank.findIndex((x) => x.t === t.i);
        const fill = sn.phase === 'calibrating' && sn.beaconTable === t.i ? C.green : r === 0 && sn.vec ? C.mag : sn.fp[t.i] ? '#c9c5f5' : '#dfe2ee';
        ms += `<rect x="${mx(t.x) - 9}" y="${my(t.y) - 5}" width="18" height="10" rx="2" fill="${fill}"/>`;
      }
      for (const s of sn.seekers) ms += `<circle cx="${mx(s.x)}" cy="${my(s.y)}" r="5" fill="${C.indigo}"/><text x="${mx(s.x) + (s.x > 5 ? -8 : 8)}" y="${my(s.y) + (s.y > 4 ? -6 : 12)}" font-size="9" font-weight="800" text-anchor="${s.x > 5 ? 'end' : 'start'}" fill="${C.indigo}">${s.name}</text>`;
      if (sn.phone && sn.phone.on && v.truth) ms += `<circle cx="${mx(sn.phone.x)}" cy="${my(sn.phone.y)}" r="3.5" fill="none" stroke="${C.mag}" stroke-width="1.5"/>`;
      ms += `<circle cx="${mx(sn.proctor.x)}" cy="${my(sn.proctor.y)}" r="4.5" fill="${C.ink}"/>`;
      map.innerHTML = ms;
      // ---- matching chart: top 8 desks by cost
      let cs = '';
      const top = sn.rank.slice(0, 8);
      if (top.length) {
        const maxC = Math.max(60, ...top.map((r) => r.cost));
        top.forEach((r, i) => {
          const y = 6 + i * 16.5;
          const w = 8 + (r.cost / maxC) * 300;
          cs += `<text x="0" y="${y + 10}" font-size="10.5" font-weight="800" fill="${i === 0 ? C.mag : C.ink}">${r.name}</text>
            <rect x="34" y="${y}" width="${w.toFixed(1)}" height="12" rx="3" fill="${i === 0 ? C.mag : '#c9c5f5'}"/>
            <text x="${(40 + w).toFixed(1)}" y="${y + 10}" font-size="10" fill="${C.mute}" font-family="JetBrains Mono">${r.cost.toFixed(0)}</text>`;
        });
      } else cs = `<text x="0" y="70" font-size="12" fill="${C.mute}">${sn.fpDone ? sn.fpDone + ' desk fingerprints ready: waiting for a new device' : 'no fingerprints yet'}</text>`;
      match.innerHTML = cs;
      // ---- handheld
      const vf = sn.verify;
      const pad = (s) => (s + ' '.repeat(16)).slice(0, 16);
      if (vf) {
        const tr = vf.trend > 0 ? 'HOT' : vf.trend < 0 ? 'COLD' : '=';
        const bars = vf.inArea ? Math.floor((vf.level * 16) / 100) : 0;
        lcd.textContent = vf.inArea ? pad(`VFY ${Math.round(vf.sm)}dB ${tr}`) + '\n' + '█'.repeat(bars) + '.'.repeat(16 - bars) : pad('VFY go to area') + '\n' + pad(`${Math.round(vf.sm)}dB < ${VERIFY_AREA}`);
        hand.innerHTML = vf.inArea ? `<b class="mono">${400 + 16 * vf.level} Hz</b> · every <b class="mono">${900 - 7 * vf.level} ms</b><br><span style="color:${C.mute}">in the area (≥ ${VERIFY_AREA} dBm): hotter / colder</span>` : `<span style="color:${C.mute}">silent until ≥ ${VERIFY_AREA} dBm (≈ 2–3 m)</span>`;
      } else {
        lcd.textContent = sn.phase === 'calibrating' ? pad('BEACON ON') + '\n' + pad(TABLES[sn.beaconTable] ? `desk ${TABLES[sn.beaconTable].name}` : 'next desk...') : pad('EXAM S5') + '\n' + pad(sn.phase === 'exam' ? 'patrol ready' : 'standby');
        hand.innerHTML = sn.phase === 'calibrating' ? `<span style="color:${C.mute}">the handheld is the known beacon (−52 dBm at 1 m) carried desk to desk</span>` : `<span style="color:${C.mute}">carried by the proctor</span>`;
      }
      // ---- tags + cursor
      tags.forEach((n, i) => {
        const g = v.tags[i];
        if (!g || !g.at || g.o < 0.02) return (n.style.opacity = 0);
        n.innerHTML = g.html;
        Object.assign(n.style, {left: `${g.at[0]}px`, top: `${g.at[1]}px`, opacity: g.o});
      });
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
