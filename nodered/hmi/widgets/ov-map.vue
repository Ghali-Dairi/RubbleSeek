<template>
  <div class="hmi ov-map" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · {{ P.link.reason || 'no data' }}</span>
    <div class="wrap">
      <svg viewBox="0 0 400 400" class="radar" role="img" :aria-label="'Range map: ' + phones.length + ' phones and ' + spots.length + ' marked spots around the seeker'">
        <defs>
          <radialGradient id="rs-radar-bg" cx="50%" cy="50%" r="50%">
            <stop offset="0" stop-color="#151c1f"></stop><stop offset="1" stop-color="#0c1012"></stop>
          </radialGradient>
          <linearGradient id="rs-sweep" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stop-color="#ffb020" stop-opacity="0"></stop><stop offset="1" stop-color="#ffb020" stop-opacity=".22"></stop>
          </linearGradient>
        </defs>
        <circle cx="200" cy="200" r="186" fill="url(#rs-radar-bg)" stroke="#1d2529"></circle>
        <g v-for="g in rings" :key="g.m">
          <circle cx="200" cy="200" :r="g.r" fill="none" stroke="#243034" stroke-dasharray="2 5"></circle>
          <text :x="200 + g.r - 3" y="196" text-anchor="end" class="rl">{{ g.m }} m</text>
        </g>
        <line x1="14" y1="200" x2="386" y2="200" stroke="#1a2225"></line>
        <line x1="200" y1="14" x2="200" y2="386" stroke="#1a2225"></line>
        <g v-if="live" class="sweep"><path d="M200 200 L386 200 A186 186 0 0 0 361 107 Z" fill="url(#rs-sweep)"></path></g>
        <g v-for="s in spots" :key="'s' + s.spot" :transform="'translate(' + s.x + ',' + s.y + ')'">
          <path d="M0 0 L0 -26" :stroke="s.col" stroke-width="2"></path>
          <path d="M0 -26 L16 -21 L0 -15 Z" :fill="s.col"></path>
          <circle r="3.5" :fill="s.col"></circle>
          <text x="5" y="-29" class="sn" :fill="s.col">{{ s.spot }}</text>
        </g>
        <g v-for="p in phones" :key="p.id">
          <line :x1="p.x0" :y1="p.y0" :x2="p.x1" :y2="p.y1" :stroke="p.col" stroke-width="8" stroke-linecap="round" stroke-opacity=".28"></line>
          <g :transform="'translate(' + p.x + ',' + p.y + ')'">
            <rect v-if="p.done" x="-9" y="-9" width="18" height="18" transform="rotate(45)" :fill="p.col" :class="{ blink: p.unack }"></rect>
            <circle v-else r="9" :fill="p.team ? '#0c1720' : p.col" :stroke="p.col" stroke-width="2"></circle>
            <text y="4" text-anchor="middle" class="pl" :fill="p.team || p.done ? '#eef2f3' : '#0a0d0e'">{{ p.id }}</text>
          </g>
        </g>
        <circle cx="200" cy="200" r="11" fill="#0a0d0e" stroke="#ffb020" stroke-width="2"></circle>
        <circle cx="200" cy="200" r="3.5" fill="#ffb020"></circle>
      </svg>
      <div class="side">
        <div class="lbl">Legend</div>
        <div class="leg">
          <span><i class="dot n"></i>phone heard</span>
          <span><i class="dot a"></i>tracked</span>
          <span><i class="dot t"></i>team phone</span>
          <span><i class="dia"></i>victim alert</span>
          <span><i class="bar"></i>distance range</span>
        </div>
        <div class="lbl" style="margin-top: 14px">Marked spots</div>
        <div v-if="!spots.length" class="empty"><b>No spot yet</b><span>While tracking, a short press on the seeker's button marks the find.</span></div>
        <div v-for="s in spots.slice(0, 5)" :key="s.spot" class="sp">
          <span class="disc" :style="{ borderColor: s.col, color: s.col }">{{ s.spot }}</span>
          <span class="sl"><b>Phone {{ s.id || '–' }} · {{ s.rssi }} dBm</b><small>{{ s.phones }} phones nearby · {{ ago(s.ago) }}</small></span>
          <span class="tag" :class="s.cls">{{ s.word }}</span>
        </div>
        <button v-if="spots.length" type="button" class="btn sm" style="margin-top: 8px" @click="go('/spots')">Open rescue spots</button>
        <div class="note" style="margin-top: 12px">One antenna measures distance, not direction: phones are spread around the rings by letter. Rings = debris-corrected range (log scale).</div>
      </div>
    </div>
  </div>
</template>

<script>
export default {
  computed: {
    P() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload && this.msg.payload.r !== undefined ? this.msg.payload : null;
    },
    r() {
      return (this.P && this.P.r) || {};
    },
    stale() {
      return !!(this.P && this.P.stale);
    },
    live() {
      return !!(this.P && this.P.link.live);
    },
    rings() {
      return [1, 3, 10, 30].map((m) => ({ m, r: this.rad(m) }));
    },
    phones() {
      const unack = ((this.P && this.P.a && this.P.a.list) || []).filter((a) => !a.acked).map((a) => a.key);
      return (this.r.devices || []).map((d) => {
        const ang = this.ang(d.id);
        const mid = Math.sqrt(d.dist[0] * d.dist[1]);
        const pt = (m) => [200 + this.rad(m) * Math.cos(ang), 200 + this.rad(m) * Math.sin(ang)];
        const [x, y] = pt(mid), [x0, y0] = pt(d.dist[0]), [x1, y1] = pt(d.dist[1]);
        const col = d.done && !d.team ? '#ff6a3d' : d.tracked ? '#ffb020' : d.team ? '#4aa3ff' : '#c8d0d3';
        return { id: d.id, x, y, x0, y0, x1, y1, col, team: d.team, done: d.done && !d.team, unack: unack.indexOf('victim:' + d.id) >= 0 };
      });
    },
    spots() {
      const L = this.r.field ? this.r.field.L24 : 0;
      const W = { 0: ['dig here', 'p2', '#ffb020'], 1: ['team on site', 'info', '#4aa3ff'], 2: ['person found', 'ok', '#5fd6a0'] };
      return (this.r.spots || []).map((s) => {
        const m = Math.min(40, Math.max(0.4, Math.pow(10, (-50 - L - s.rssi) / 27.5)));
        const a = ((s.spot * 67 + 20) * Math.PI) / 180;
        const w = W[s.status] || W[0];
        return { ...s, x: 200 + this.rad(m) * Math.cos(a), y: 200 + this.rad(m) * Math.sin(a), word: w[0], cls: w[1], col: w[2] };
      });
    },
  },
  methods: {
    rad(m) {
      return 18 + 166 * Math.max(0, Math.min(1, Math.log10(Math.max(0.3, m) / 0.3) / Math.log10(40 / 0.3)));
    },
    ang(id) {
      return (((id.charCodeAt(0) - 65) * 137.5 - 90) * Math.PI) / 180;
    },
    ago(s) {
      return s < 60 ? s + ' s ago' : s < 3600 ? Math.floor(s / 60) + ' min ago' : Math.floor(s / 3600) + ' h ago';
    },
    go(path) {
      try {
        if (this.$router) return void this.$router.push('/dashboard' + path);
      } catch (e) {
        /* full navigation below */
      }
      window.location.assign('/dashboard' + path);
    },
  },
};
</script>

<style>
.ov-map .wrap { display: grid; grid-template-columns: minmax(0, 1.25fr) minmax(0, 1fr); gap: 24px; align-items: start; }
.ov-map svg.radar { width: 100%; max-width: 460px; height: auto; display: block; margin: 0 auto; }
.ov-map .rl { font-size: 10px; fill: #66747a; font-family: var(--rs-mono); }
.ov-map .pl { font-size: 10.5px; font-weight: 700; font-family: var(--rs-font); }
.ov-map .sn { font-size: 11px; font-weight: 700; font-family: var(--rs-mono); }
.ov-map .sweep { transform-box: view-box; transform-origin: 200px 200px; animation: rs-spin 5s linear infinite; }
@keyframes rs-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { .ov-map .sweep { animation: none; } }
.ov-map .leg { display: flex; flex-wrap: wrap; gap: 6px 14px; font-size: 12px; color: var(--c-muted); margin-top: 6px; }
.ov-map .leg span { display: inline-flex; align-items: center; gap: 6px; }
.ov-map .leg .dot { width: 10px; height: 10px; border-radius: 50%; }
.ov-map .leg .dot.n { background: #c8d0d3; } .ov-map .leg .dot.a { background: #ffb020; } .ov-map .leg .dot.t { border: 2px solid #4aa3ff; }
.ov-map .leg .dia { width: 9px; height: 9px; background: #ff6a3d; transform: rotate(45deg); }
.ov-map .leg .bar { width: 18px; height: 6px; border-radius: 3px; background: rgba(200, 208, 211, .35); }
.ov-map .sp { display: flex; align-items: center; gap: 10px; padding: 9px 0; border-bottom: 1px solid var(--c-line); }
.ov-map .disc { width: 30px; height: 30px; border-radius: 50%; border: 1.5px solid; display: grid; place-items: center; font-weight: 700; font-size: 12px; flex: none; font-family: var(--rs-mono); }
.ov-map .sl { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.ov-map .sl b { font-weight: 500; font-size: 13px; }
.ov-map .sl small { font-size: 11.5px; }
@media (max-width: 900px) { .ov-map .wrap { grid-template-columns: 1fr; } }
</style>
