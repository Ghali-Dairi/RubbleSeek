/* Command post mode: the team leader's live dashboard on a phone.
   Reads the command-post ESP32's /api/state (Wi-Fi "RubbleSeek-CP") every 2 s; in the native app the request goes
   through CapacitorHttp, so plain http on the local network works. A demo source produces the same JSON. */
(function () {
  "use strict";
  const A = window.RSApp, $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const ST = ["Dig here", "Team on site", "Found"], COL = ["#ff453a", "#ff9f0a", "#30d158"];
  const num = v => Number(v) || 0;
  const C = { timer: null, demo: null, url: "", data: null, filter: "all", hist: [], seen: new Set(), first: true, fails: 0 };

  // ---------- demo source: same JSON as firmware/command_post ----------
  function demoState() {
    const s = C.demo || (C.demo = { t0: Date.now(), rx: 0, lost: 0, rssi: -86, spots: [] });
    s.rssi = Math.max(-118, Math.min(-62, s.rssi + (Math.random() - .5) * 4));
    if (Math.random() < .55) {
      if (Math.random() < .07) s.lost++;
      s.rx++;
      if (s.spots.length < 8 && (Math.random() < .3 || s.spots.length < 2)) {
        const seeker = 1 + Math.floor(Math.random() * 2);
        s.spots.unshift({ seeker, spot: s.spots.length + 1, status: 0, phones: 1 + Math.floor(Math.random() * 3), rssi: -48 - Math.floor(Math.random() * 30),
                          lat: 31.0628 + (Math.random() - .5) * .0005, lon: -8.3802 + (Math.random() - .5) * .0006, born: Date.now() });
      } else if (s.spots.length) { const p = s.spots[Math.floor(Math.random() * s.spots.length)]; if (Math.random() < .35) p.status = Math.min(2, p.status + 1); }
    }
    const pdr = (r, l) => r + l ? +(r / (r + l)).toFixed(3) : -1, snr = +(8 + (s.rssi + 90) / 6).toFixed(1);
    return { uptime: Math.round((Date.now() - s.t0) / 1000), rx: s.rx, dups: 0, lastRssi: Math.round(s.rssi), lastSnr: snr, pdr: pdr(s.rx, s.lost),
             spots: s.spots.map(p => ({ ...p, age: Math.round((Date.now() - p.born) / 1000) })),
             seekers: [{ id: 1, rx: Math.ceil(s.rx * .6), lost: Math.ceil(s.lost * .6), pdr: pdr(s.rx * .6, s.lost * .6), rssi: Math.round(s.rssi), snr, age: 1 },
                       { id: 2, rx: Math.floor(s.rx * .4), lost: Math.floor(s.lost * .4), pdr: pdr(s.rx * .4, s.lost * .4), rssi: Math.round(s.rssi - 9), snr: +(snr - 1.5).toFixed(1), age: 3 }] };
  }

  // Untrusted network data: force numbers, keep nothing executable.
  function cleanState(d) {
    if (!d || typeof d !== "object" || !Array.isArray(d.spots)) throw new Error("not a RubbleSeek command post");
    return { uptime: num(d.uptime), rx: num(d.rx), lastRssi: num(d.lastRssi), lastSnr: num(d.lastSnr), pdr: Number(d.pdr),
             spots: d.spots.slice(0, 60).map(p => ({ seeker: num(p.seeker), spot: num(p.spot), status: Math.min(2, Math.max(0, num(p.status))), phones: num(p.phones),
                                                     rssi: num(p.rssi), lat: num(p.lat), lon: num(p.lon), age: num(p.age) })),
             seekers: (d.seekers || []).slice(0, 8).map(k => ({ id: num(k.id), rx: num(k.rx), lost: num(k.lost), pdr: Number(k.pdr), rssi: num(k.rssi), snr: num(k.snr), age: num(k.age) })) };
  }

  async function poll() {
    try {
      let d;
      if (C.url === "demo") d = demoState();
      else {
        const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 3500);
        const r = await fetch(C.url + "/api/state", { cache: "no-store", signal: ctl.signal });
        clearTimeout(to);
        d = await r.json();
      }
      C.data = cleanState(d); C.fails = 0;
      C.hist.push({ t: Date.now(), r: C.data.lastRssi, s: C.data.lastSnr }); C.hist = C.hist.slice(-60);
      const fresh = C.data.spots.filter(p => !C.seen.has(p.seeker + ":" + p.spot));
      fresh.forEach(p => C.seen.add(p.seeker + ":" + p.spot));
      if (!C.first && fresh.length) { A.toast(`New find · spot ${fresh.map(p => p.spot).join(", ")} · ${fresh.reduce((a, p) => a + p.phones, 0)} phone(s)`); if (navigator.vibrate && (!navigator.userActivation || navigator.userActivation.hasBeenActive)) navigator.vibrate([60, 40, 60]); }
      C.first = false;
    } catch (e) {
      C.fails++;
      if (!C.data) { $("cpErr").textContent = "Can't reach " + C.url + " — is this phone on the RubbleSeek-CP Wi-Fi?"; stop(); A.go("cpconnect"); return; }
    }
    render();
  }
  function start(url) { stop(); C.url = url; C.data = null; C.first = true; C.seen.clear(); C.hist = []; C.demo = null; $("cpErr").textContent = ""; poll(); C.timer = setInterval(poll, 2000); }
  function stop() { if (C.timer) clearInterval(C.timer); C.timer = null; }

  // ---------- rendering ----------
  const ago = s => s < 60 ? `${s}s ago` : s < 3600 ? `${Math.floor(s / 60)} min ago` : `${Math.floor(s / 3600)} h ago`;
  const icon = {
    pin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/></svg>',
    person: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></svg>',
    check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M5 12l5 5 9-10"/></svg>',
    wave: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M5 12.5a10 10 0 0 1 14 0M8 15.5a6 6 0 0 1 8 0"/></svg>',
  };
  function spotRow(p) {
    return `<div class="cp-row"><div class="cp-spot" style="width:100%"><div class="pin st${p.status}">${p.spot}</div>
      <div><div class="t">${p.phones} phone${p.phones === 1 ? "" : "s"} · ${p.rssi} dBm</div><div class="s">Seeker S${p.seeker} · ${p.lat ? p.lat.toFixed(5) + ", " + p.lon.toFixed(5) : "no GPS"} · ${ago(p.age)}</div></div>
      <span class="cp-pill st${p.status}">${ST[p.status]}</span></div></div>`;
  }
  function renderMap(spots) {
    const pts = spots.filter(p => p.lat || p.lon);
    let h = `<defs><linearGradient id="cpbg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1c1c1e"/><stop offset="1" stop-color="#111113"/></linearGradient>
      <filter id="cpsh" x="-50%" y="-50%" width="200%" height="200%"><feDropShadow dx="0" dy="2" stdDeviation="2.5" flood-opacity=".5"/></filter></defs>
      <rect width="400" height="280" rx="12" fill="url(#cpbg)"/>`;
    for (let i = 1; i < 8; i++) h += `<line x1="${i * 50}" y1="0" x2="${i * 50}" y2="280" stroke="#2c2c2e" stroke-width=".8"/>`;
    for (let i = 1; i < 6; i++) h += `<line x1="0" y1="${i * 47}" x2="400" y2="${i * 47}" stroke="#2c2c2e" stroke-width=".8"/>`;
    if (!pts.length) { $("cpMap").innerHTML = h + `<text x="200" y="145" text-anchor="middle" fill="#8e8e93" font-size="14" font-family="-apple-system,Inter,sans-serif">Waiting for GPS-tagged finds</text>`; $("cpMapNote").textContent = ""; return; }
    const la = pts.map(p => p.lat), lo = pts.map(p => p.lon);
    const [a, b, c, d] = [Math.min(...la), Math.max(...la), Math.min(...lo), Math.max(...lo)];
    const sx = v => d === c ? 200 : 44 + (v - c) / (d - c) * 312, sy = v => b === a ? 140 : 238 - (v - a) / (b - a) * 196;
    const metres = Math.round(Math.max((b - a) * 111320, (d - c) * 95000));
    $("cpMapNote").textContent = metres ? `${metres} m across · north up` : "north up";
    pts.slice().reverse().forEach(p => {
      const x = sx(p.lon), y = sy(p.lat), col = COL[p.status];
      h += `<g filter="url(#cpsh)"><circle cx="${x}" cy="${y}" r="22" fill="${col}" opacity=".14"/>
        <path d="M${x} ${y + 15} C ${x - 4} ${y + 8}, ${x - 12} ${y + 3}, ${x - 12} ${y - 5} A 12 12 0 1 1 ${x + 12} ${y - 5} C ${x + 12} ${y + 3}, ${x + 4} ${y + 8}, ${x} ${y + 15} Z" fill="${col}"/>
        <text x="${x}" y="${y - 1}" text-anchor="middle" font-size="12" font-weight="700" fill="#000" font-family="-apple-system,Inter,sans-serif">${p.spot}</text></g>`;
    });
    $("cpMap").innerHTML = h;
  }
  function render() {
    const d = C.data; if (!d) return;
    const live = C.fails === 0;
    $("cpLive").className = "cp-live" + (live ? "" : " off");
    $("cpLive").innerHTML = `<i></i>${C.url === "demo" ? "Demo" : live ? "Live" : "Reconnecting"}`;
    const phones = d.spots.reduce((a, p) => a + p.phones, 0), found = d.spots.filter(p => p.status === 2).length, dig = d.spots.filter(p => p.status === 0).length;
    $("cpKpis").innerHTML = [
      ["Spots", d.spots.length, "", icon.pin, "accent"], ["Phones reported", phones, "", icon.person, ""],
      ["Waiting to dig", dig, "", icon.pin, dig ? "hot" : ""], ["People found", found, "", icon.check, "ok"],
    ].map(([k, v, u, ic, cls]) => `<div class="cp-kpi ${cls}"><div class="k">${ic}${k}</div><div class="v">${v}<small>${u}</small></div></div>`).join("");
    renderMap(d.spots);
    $("cpLatest").innerHTML = d.spots.length ? d.spots.slice(0, 3).map(spotRow).join("") : `<div class="cp-empty">No finds yet. Seekers send a find when the rescuer presses MARK.</div>`;
    const list = C.filter === "all" ? d.spots : d.spots.filter(p => p.status === +C.filter);
    $("cpSpotList").innerHTML = list.length ? list.map(spotRow).join("") : `<div class="cp-empty">Nothing here.</div>`;
    // link
    const pdr = d.pdr >= 0 ? d.pdr : 0, R = 48, Cc = 2 * Math.PI * R;
    $("cpRing").innerHTML = `<circle cx="60" cy="60" r="${R}" fill="none" stroke="#2c2c2e" stroke-width="12"/>
      <circle cx="60" cy="60" r="${R}" fill="none" stroke="${pdr > .95 ? "#30d158" : pdr > .8 ? "#ff9f0a" : "#ff453a"}" stroke-width="12" stroke-linecap="round" transform="rotate(-90 60 60)" stroke-dasharray="${Cc}" stroke-dashoffset="${Cc * (1 - pdr)}" style="transition:stroke-dashoffset .6s"/>`;
    $("cpPdr").textContent = d.pdr >= 0 ? Math.round(d.pdr * 100) + "%" : "–";
    $("cpPdrSub").textContent = `${d.rx} packets · RSSI ${d.lastRssi} dBm · SNR ${d.lastSnr} dB`;
    if (C.hist.length > 1) {
      const x = i => i / (C.hist.length - 1) * 400, yr = r => 10 + (-(r) - 50) / 75 * 90, ys = s => 100 - (s * 5 + 40) / 120 * 90;
      $("cpSpark").innerHTML = `<polyline points="${C.hist.map((h, i) => x(i) + "," + yr(h.r)).join(" ")}" fill="none" stroke="#ff9f0a" stroke-width="2.5" stroke-linejoin="round"/>
        <polyline points="${C.hist.map((h, i) => x(i) + "," + ys(h.s)).join(" ")}" fill="none" stroke="#0a84ff" stroke-width="2" stroke-linejoin="round" opacity=".9"/>`;
    }
    $("cpSeekers").innerHTML = d.seekers.length ? d.seekers.map(k => `<div class="cp-row"><div class="cp-spot" style="width:100%">
      <div class="pin" style="background:#0a84ff;color:#fff">S${k.id}</div><div><div class="t">${k.pdr >= 0 ? Math.round(k.pdr * 100) + "% delivered" : "–"}</div>
      <div class="s">${k.rx} received · ${k.lost} lost · RSSI ${k.rssi} dBm · SNR ${k.snr} dB</div></div><span class="cp-secondary">${ago(k.age)}</span></div></div>`).join("")
      : `<div class="cp-empty">No seeker heard yet.</div>`;
  }

  function bind() {
    $("cpEntryBtn").onclick = () => A.go("cpconnect");
    $("cpBackBtn").onclick = () => { stop(); A.go("pair"); };
    $("cpConnectBtn").onclick = () => { const u = ($("cpUrl").value || "").trim().replace(/\/+$/, ""); if (!/^https?:\/\/[\w.:-]+$/.test(u)) { $("cpErr").textContent = "Address must look like http://192.168.4.1"; return; } start(u); A.go("cp"); };
    $("cpDemoBtn").onclick = () => { start("demo"); A.go("cp"); };
    $("cpFilter").onclick = e => { const b = e.target.closest("button"); if (!b) return; C.filter = b.dataset.f; document.querySelectorAll("#cpFilter button").forEach(x => x.classList.toggle("on", x === b)); render(); };
  }
  window.RSCP = { onScreen(screen) { if (["cp", "cpspots", "cplink"].includes(screen)) render(); } };
  bind();
  const q = new URLSearchParams(location.search);
  if (q.get("cp") === "demo") { start("demo"); A.go(q.get("screen") || "cp"); }
})();
