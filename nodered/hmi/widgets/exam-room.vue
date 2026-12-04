<template>
  <div class="hmi ex-room" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · exam base silent</span>
    <div v-if="!x" class="muted">Waiting for the exam controller…</div>
    <template v-else>
      <div class="row bar">
        <span class="tag plain">{{ x.modeName }}</span>
        <span class="muted" style="font-size: 12.5px">{{ x.modeWhy }}</span>
        <span class="spacer"></span>
        <span class="seg" role="group" aria-label="Map layer">
          <button type="button" :aria-pressed="String(view === 'zones')" @click="view = 'zones'">Zones</button>
          <button type="button" :aria-pressed="String(view === 'acc')" @click="view = 'acc'">Accuracy</button>
        </span>
      </div>
      <svg viewBox="-24 -32 528 452" class="room" role="img" :aria-label="'Room B12 with ' + x.k + ' seekers online and ' + shown.length + ' open alerts placed'">
        <defs>
          <clipPath id="rs-room-clip"><rect width="480" height="384" rx="12"></rect></clipPath>
          <pattern id="rs-hatch-ex" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <line x1="0" y1="0" x2="0" y2="7" stroke="#d62f6c" stroke-width="1.4" stroke-opacity=".35"></line>
          </pattern>
        </defs>
        <rect width="480" height="384" rx="12" fill="#fff" stroke="#cfd2e4" stroke-width="1.5"></rect>
        <g clip-path="url(#rs-room-clip)">
          <rect v-for="(c, i) in x.cells" :key="i" :x="(c[0] - 0.25) * S" :y="(c[1] - 0.25) * S" :width="S / 2" :height="S / 2" :fill="cellFill(c)" shape-rendering="crispEdges"></rect>
        </g>
        <text x="240" y="-12" text-anchor="middle" class="rl">FRONT · BOARD</text>
        <rect x="150" y="2" width="180" height="6" rx="3" fill="#e1e3ef"></rect>
        <g v-for="t in x.tables" :key="t.name">
          <rect :x="(t.x - 0.45) * S" :y="(t.y - 0.24) * S" :width="0.9 * S" :height="0.48 * S" rx="6" :fill="hot[t.name] ? hot[t.name].fill : '#f1f2f8'" :stroke="hot[t.name] ? hot[t.name].col : '#e1e3ef'" :stroke-width="hot[t.name] ? 2 : 1"></rect>
          <text :x="t.x * S" :y="t.y * S + 4" text-anchor="middle" class="tn" :fill="hot[t.name] ? hot[t.name].col : '#5d6283'">{{ t.name }}</text>
        </g>
        <g v-for="m in x.plan" :key="'m' + m.id">
          <template v-if="m.d > 0.4">
            <line :x1="m.from[0] * S" :y1="m.from[1] * S" :x2="m.to[0] * S" :y2="m.to[1] * S" stroke="#4b3fe0" stroke-width="1.6" stroke-dasharray="6 5" class="mv"></line>
            <circle :cx="m.to[0] * S" :cy="m.to[1] * S" r="15" fill="rgba(75,63,224,.07)" stroke="#4b3fe0" stroke-dasharray="3 3" stroke-width="1.5"></circle>
          </template>
        </g>
        <g v-for="d in shown" :key="d.key">
          <circle clip-path="url(#rs-room-clip)" :cx="d.est.x * S" :cy="d.est.y * S" :r="Math.min(4, d.est.err) * S" :fill="col(d) + '14'" :stroke="col(d) + '66'"></circle>
          <rect v-if="isActive(d)" :x="d.est.x * S - 8" :y="d.est.y * S - 8" width="16" height="16" :transform="'rotate(45 ' + d.est.x * S + ' ' + d.est.y * S + ')'" :fill="col(d)" stroke="#fff" stroke-width="2.5"></rect>
          <path v-else :d="tri(d.est.x * S, d.est.y * S)" :fill="col(d)" stroke="#fff" stroke-width="2"></path>
        </g>
        <template v-for="n in x.nodes" :key="n.id">
          <g v-if="!n.never">
            <circle :cx="n.x * S" :cy="n.y * S" r="16" :fill="n.live ? '#4b3fe0' : '#fff'" :stroke="n.live ? '#fff' : '#1676b3'" stroke-width="2.5" :stroke-dasharray="n.live ? '' : '4 3'" class="sk"></circle>
            <text :x="n.x * S" :y="n.y * S + 4" text-anchor="middle" class="sn" :fill="n.live ? '#fff' : '#1676b3'">S{{ n.id }}</text>
            <text v-if="!n.live" :x="n.x * S" :y="n.y * S + (n.y < 4 ? 32 : -24)" text-anchor="middle" class="dn">▲ DOWN</text>
          </g>
        </template>
      </svg>
      <div class="leg">
        <template v-if="view === 'zones'"><span>Tints = what the controller can tell apart with {{ x.k }} seeker{{ x.k === 1 ? '' : 's' }}.</span></template>
        <template v-else><span><i style="background: rgba(19,135,90,.28)"></i>under 1.5 m</span><span><i style="background: rgba(22,118,179,.25)"></i>1.5–3 m</span><span><i style="background: rgba(214,47,108,.2)"></i>over 3 m</span></template>
        <span class="spacer"></span>
        <span><i class="dia"></i>in use</span><span><i class="tri"></i>new phone</span><span><i class="o" style="border-color: #4b3fe0; border-style: dashed"></i>new position</span><span><i class="o" style="border-color: #1676b3; border-style: dashed"></i>down</span>
      </div>
    </template>
  </div>
</template>

<script>
export default {
  data() {
    return { S: 48, view: 'zones' };
  },
  computed: {
    P() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload && this.msg.payload.x !== undefined ? this.msg.payload : null;
    },
    x() {
      return this.P && this.P.x;
    },
    stale() {
      return !!(this.P && this.P.stale);
    },
    open() {
      const o = {};
      this.x.alerts.filter((a) => a.status === 'open').forEach((a) => (o[a.key] = a));
      return o;
    },
    shown() {
      return this.x.devs.filter((d) => d.est && this.open[d.key]);
    },
    hot() {
      const h = {};
      if (this.x.mode !== 'tables') return h;
      Object.values(this.open).forEach((a) => {
        const t = (a.zone || '').replace('table ', '');
        const act = a.kind === 'active';
        if (t && (!h[t] || act)) h[t] = { col: act ? '#d62f6c' : '#1676b3', fill: act ? 'rgba(214,47,108,.12)' : 'rgba(22,118,179,.1)' };
      });
      return h;
    },
  },
  methods: {
    isActive(d) {
      return this.open[d.key] && this.open[d.key].kind === 'active';
    },
    col(d) {
      return this.isActive(d) ? '#d62f6c' : '#1676b3';
    },
    tri(cx, cy) {
      return 'M' + cx + ' ' + (cy - 10) + ' L' + (cx + 9) + ' ' + (cy + 7) + ' L' + (cx - 9) + ' ' + (cy + 7) + ' Z';
    },
    cellFill(c) {
      if (this.view === 'acc') return c[2] < 1.5 ? 'rgba(19,135,90,.13)' : c[2] < 3 ? 'rgba(22,118,179,.12)' : 'rgba(214,47,108,.09)';
      const al = Object.values(this.open).find((a) => a.zi === c[3] && this.x.mode !== 'presence' && this.x.mode !== 'tables');
      if (al) return al.kind === 'active' ? 'rgba(214,47,108,.12)' : 'rgba(22,118,179,.1)';
      if (this.x.mode === 'tables' || c[3] < 0) return 'transparent';
      return ['rgba(75,63,224,.06)', 'rgba(75,63,224,.025)', 'rgba(75,63,224,.06)', 'rgba(75,63,224,.025)', 'rgba(75,63,224,.06)', 'rgba(75,63,224,.025)'][c[3] % 6];
    },
  },
};
</script>

<style>
.ex-room .bar { margin-bottom: 8px; row-gap: 8px; }
.ex-room svg.room { width: 100%; height: auto; display: block; }
.ex-room .rl { font-size: 10.5px; letter-spacing: .12em; fill: #8f93ad; font-weight: 600; }
.ex-room .tn { font-size: 11.5px; font-weight: 600; font-family: var(--rs-font); }
.ex-room .sn { font-size: 11.5px; font-weight: 700; font-family: var(--rs-font); }
.ex-room .dn { font-size: 10px; font-weight: 700; fill: #1676b3; letter-spacing: .06em; }
.ex-room .sk { filter: drop-shadow(0 2px 4px rgba(22, 26, 58, .18)); }
.ex-room .mv { animation: rs-flow 1.2s linear infinite; }
@media (prefers-reduced-motion: reduce) { .ex-room .mv { animation: none; } }
.ex-room .leg { display: flex; flex-wrap: wrap; gap: 8px 14px; align-items: center; margin-top: 8px; font-size: 12px; color: var(--ex-muted); }
.ex-room .leg span { display: inline-flex; align-items: center; gap: 6px; }
.ex-room .leg i { display: inline-block; width: 11px; height: 11px; border-radius: 3px; }
.ex-room .leg i.o { border-radius: 50%; border: 2px solid; background: transparent; }
.ex-room .leg i.dia { width: 9px; height: 9px; background: #d62f6c; transform: rotate(45deg); border-radius: 0; }
.ex-room .leg i.tri { width: 0; height: 0; border-radius: 0; border-left: 6px solid transparent; border-right: 6px solid transparent; border-bottom: 10px solid #1676b3; }
</style>
