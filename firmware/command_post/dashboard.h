// Command-post web dashboard, served from the ESP32 itself (SoftAP, no Internet needed).
// Same "Rescue" palette as the phone app (docs/DESIGN.md). Polls /api/state every 2 s.
#pragma once
static const char DASHBOARD_HTML[] PROGMEM = R"HTML(<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>RubbleSeek · Command post</title>
<style>
:root{--g:#0a0d0e;--s:#121719;--h:#1d2529;--t:#eef2f3;--m:#9fabb1;--a:#ffb020;--hot:#ff6a3d;--cold:#4aa3ff;--ok:#5fd6a0}
*{box-sizing:border-box}body{margin:0;background:var(--g);color:var(--t);font:15px/1.45 system-ui,-apple-system,Segoe UI,Roboto,sans-serif}
header{display:flex;align-items:center;gap:12px;padding:14px 18px;border-bottom:1px solid var(--h);position:sticky;top:0;background:var(--g)}
h1{font:700 18px/1 system-ui;letter-spacing:.08em;text-transform:uppercase;margin:0}h1 b{color:var(--a)}
.pill{font:600 12px/1 ui-monospace,Menlo,monospace;padding:5px 9px;border-radius:99px;background:var(--s);border:1px solid var(--h);color:var(--m)}
.live{color:var(--ok)}.wrap{padding:16px 18px;max-width:1100px;margin:0 auto}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:10px;margin-bottom:14px}
.k{background:var(--s);border:1px solid var(--h);border-radius:12px;padding:12px}.k span{color:var(--m);font-size:12px;text-transform:uppercase;letter-spacing:.08em}
.k b{display:block;font:700 26px/1.2 ui-monospace,Menlo,monospace}.grid{display:grid;grid-template-columns:1.2fr 1fr;gap:14px}
@media(max-width:800px){.grid{grid-template-columns:1fr}}
.card{background:var(--s);border:1px solid var(--h);border-radius:12px;padding:14px}.card h2{font-size:13px;text-transform:uppercase;letter-spacing:.1em;color:var(--m);margin:0 0 10px}
svg{width:100%;height:auto;display:block}.spot{display:grid;grid-template-columns:auto 1fr auto;gap:10px;align-items:center;padding:10px 0;border-top:1px solid var(--h)}
.spot:first-of-type{border-top:0}.num{width:34px;height:34px;border-radius:50%;display:grid;place-items:center;font-weight:800;color:#000}
.st0{background:var(--hot)}.st1{background:var(--a)}.st2{background:var(--ok)}.meta{color:var(--m);font:12px ui-monospace,Menlo,monospace}
.tag{font:700 11px/1 system-ui;text-transform:uppercase;letter-spacing:.06em;padding:5px 8px;border-radius:6px;border:1px solid var(--h)}
.empty{color:var(--m);padding:20px 0;text-align:center}table{width:100%;border-collapse:collapse;font:12px ui-monospace,Menlo,monospace}
td,th{padding:6px 4px;border-top:1px solid var(--h);text-align:left}th{color:var(--m);font-weight:600}
</style></head><body>
<header><h1>Rubble<b>Seek</b> · command post</h1><span class="pill" id="link">connecting…</span><span class="pill" id="up"></span></header>
<div class="wrap">
<div class="kpis">
<div class="k"><span>Spots</span><b id="kSpots">0</b></div>
<div class="k"><span>Phones reported</span><b id="kPhones">0</b></div>
<div class="k"><span>Packets rx</span><b id="kRx">0</b></div>
<div class="k"><span>Delivery ratio</span><b id="kPdr">–</b></div>
<div class="k"><span>Last LoRa RSSI / SNR</span><b id="kSig">–</b></div>
</div>
<div class="grid">
<div class="card"><h2>Site sketch (relative GPS)</h2><svg id="map" viewBox="0 0 400 300"></svg></div>
<div class="card"><h2>Spots</h2><div id="spots"><div class="empty">No finds yet. Mark a find on the seeker.</div></div></div>
</div>
<div class="card" style="margin-top:14px"><h2>Seekers (RQ5)</h2><table><thead><tr><th>Seeker</th><th>rx</th><th>lost (seq gaps)</th><th>PDR</th><th>last RSSI</th><th>last SNR</th><th>last heard</th></tr></thead><tbody id="seekers"></tbody></table></div>
<p class="meta" style="margin-top:14px">Distances and positions are estimates. GPS error is typically 2–10 m; a spot is where to dig, not a guarantee.</p>
</div>
<script>
const ST=["DIG HERE","TEAM ON SITE","FOUND"];
const $=id=>document.getElementById(id);
function ago(s){return s<60?s+" s":Math.floor(s/60)+" min"}
function draw(spots){
  const svg=$("map");const pts=spots.filter(s=>s.lat||s.lon);
  let h='<rect width="400" height="300" fill="#0d1214"/>';
  for(let i=1;i<8;i++)h+=`<line x1="${i*50}" y1="0" x2="${i*50}" y2="300" stroke="#1d2529"/>`;
  for(let i=1;i<6;i++)h+=`<line x1="0" y1="${i*50}" x2="400" y2="${i*50}" stroke="#1d2529"/>`;
  if(!pts.length){svg.innerHTML=h+'<text x="200" y="155" fill="#9fabb1" text-anchor="middle" font-size="13">waiting for GPS-tagged finds</text>';return}
  const la=pts.map(p=>p.lat),lo=pts.map(p=>p.lon);
  const mla=Math.min(...la),xla=Math.max(...la),mlo=Math.min(...lo),xlo=Math.max(...lo);
  const sx=v=>xlo===mlo?200:40+(v-mlo)/(xlo-mlo)*320, sy=v=>xla===mla?150:260-(v-mla)/(xla-mla)*220;
  const col=["#ff6a3d","#ffb020","#5fd6a0"];
  pts.forEach(p=>{const x=sx(p.lon),y=sy(p.lat);h+=`<circle cx="${x}" cy="${y}" r="16" fill="${col[p.status]}" opacity=".18"/><circle cx="${x}" cy="${y}" r="9" fill="${col[p.status]}"/><text x="${x}" y="${y+4}" text-anchor="middle" font-size="10" font-weight="800" fill="#000">${p.spot}</text>`});
  svg.innerHTML=h;
}
async function tick(){
  try{
    const r=await fetch("/api/state",{cache:"no-store"});const d=await r.json();
    $("link").textContent="LIVE";$("link").className="pill live";$("up").textContent="up "+ago(d.uptime);
    $("kSpots").textContent=d.spots.length;$("kPhones").textContent=d.spots.reduce((a,s)=>a+s.phones,0);
    $("kRx").textContent=d.rx;$("kPdr").textContent=d.pdr>=0?(d.pdr*100).toFixed(0)+" %":"–";
    $("kSig").textContent=d.rx?`${d.lastRssi} / ${d.lastSnr}`:"–";
    $("spots").innerHTML=d.spots.length?d.spots.map(s=>`<div class="spot"><div class="num st${s.status}">${s.spot}</div><div><b>${s.phones} phone${s.phones==1?"":"s"}</b> · ${s.rssi} dBm<div class="meta">S${s.seeker} · ${s.lat?s.lat.toFixed(5)+", "+s.lon.toFixed(5):"no GPS"} · ${ago(s.age)} ago</div></div><span class="tag">${ST[s.status]}</span></div>`).join(""):'<div class="empty">No finds yet. Mark a find on the seeker.</div>';
    $("seekers").innerHTML=d.seekers.map(k=>`<tr><td>S${k.id}</td><td>${k.rx}</td><td>${k.lost}</td><td>${k.pdr>=0?(k.pdr*100).toFixed(0)+" %":"–"}</td><td>${k.rssi}</td><td>${k.snr}</td><td>${ago(k.age)}</td></tr>`).join("")||'<tr><td colspan="7" class="meta">no seeker heard yet</td></tr>';
    draw(d.spots);
  }catch(e){$("link").textContent="OFFLINE";$("link").className="pill"}
}
tick();setInterval(tick,2000);
</script></body></html>)HTML";
