<template>
  <div class="hmi trd" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · no telemetry: the curves stop at the last value received</span>
    <div v-if="!T" class="muted">Waiting for the first trend update (every 2 s)…</div>
    <template v-else>
      <div class="row bar">
        <span class="lbl">Phone</span>
        <span class="seg" role="group" aria-label="Phone">
          <button v-for="id in ids" :key="id" type="button" :aria-pressed="String(sel === id)" @click="pick = id">{{ id }}<small v-if="id === T.tracked"> · tracked</small></button>
        </span>
        <span class="lbl" style="margin-left: 8px">Range</span>
        <span class="seg" role="group" aria-label="Time range">
          <button v-for="g in spans" :key="g.s" type="button" :aria-pressed="String(span === g.s)" @click="span = g.s">{{ g.label }}</button>
        </span>
        <span class="spacer"></span>
        <span class="tag" :class="T.live ? 'ok' : 'off'">{{ T.live ? 'live · every 2 s' : 'no data' }}</span>
        <button type="button" class="btn sm" :disabled="!sel" @click="csv">Export CSV</button>
      </div>

      <div class="ch-h">
        <b>RSSI · phone {{ sel || '—' }}</b><span class="muted">dBm, {{ R.step }} s averages · {{ tag }}</span>
        <span class="spacer"></span>
        <span class="stats mono" v-if="st">min {{ st.min }} · mean {{ st.mean }} · max {{ st.max }} · last {{ st.last }} · trend {{ st.slope > 0 ? '+' : '' }}{{ st.slope }} dB/min</span>
      </div>
      <div class="plot" @mousemove="hover" @mouseleave="hx = null" @touchstart.passive="hoverT" @touchmove.passive="hoverT">
        <svg viewBox="0 0 1000 300" preserveAspectRatio="none" class="ps" aria-hidden="true">
          <defs>
            <pattern id="rs-hatch-trd" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="8" stroke="#ff6a3d" stroke-width="1.5" stroke-opacity=".28"></line>
            </pattern>
          </defs>
          <rect x="0" y="0" width="1000" :height="yv(T.level)" fill="url(#rs-hatch-trd)"></rect>
          <line v-for="g in grid" :key="g" x1="0" x2="1000" :y1="yv(g)" :y2="yv(g)" class="gl"></line>
          <line x1="0" x2="1000" :y1="yv(T.level)" :y2="yv(T.level)" class="lim p1"></line>
          <line x1="0" x2="1000" :y1="yv(T.thresh)" :y2="yv(T.thresh)" class="lim th"></line>
          <polyline v-for="o in others" :key="o.id" :points="o.pts" class="oth"></polyline>
          <polyline v-for="(seg, i) in mainSegs" :key="'m' + i" :points="seg" class="main"></polyline>
          <line v-if="hx !== null" :x1="hx * 1000" :x2="hx * 1000" y1="0" y2="300" class="cur"></line>
        </svg>
        <span v-for="g in grid" :key="'t' + g" class="yl" :style="{ top: yv(g) / 3 + '%' }">{{ g }}</span>
        <span class="bl p1" :style="{ top: yv(T.level) / 3 + '%' }">◆ alert band ≥ {{ T.level }} dBm</span>
        <span class="bl th" :style="{ top: yv(T.thresh) / 3 + '%' }">nearby ≥ {{ T.thresh }} dBm</span>
        <div v-if="hx !== null && read" class="tip" :style="{ left: Math.min(84, Math.max(2, hx * 100)) + '%' }"><b class="mono">{{ read.v === null ? 'no data' : read.v + ' dBm' }}</b><small>{{ read.t }}</small></div>
        <div v-if="!mainSegs.length" class="nod">No samples of phone {{ sel || '—' }} in this range.</div>
      </div>
      <div class="xl"><span v-for="x in xlab" :key="x">{{ x }}</span></div>

      <div class="ch-h" style="margin-top: 22px"><b>Phones over time</b><span class="muted">fingerprinted phones vs raw MAC addresses (RQ3)</span>
        <span class="spacer"></span>
        <span class="lg"><i class="a"></i>nearby</span><span class="lg"><i class="b"></i>heard</span><span class="lg"><i class="c"></i>raw addresses</span></div>
      <div class="plot sm">
        <svg viewBox="0 0 1000 120" preserveAspectRatio="none" class="ps" aria-hidden="true">
          <line v-for="g in cgrid" :key="g" x1="0" x2="1000" :y1="yc(g)" :y2="yc(g)" class="gl"></line>
          <polyline :points="cpts(R.naive)" class="cn c"></polyline>
          <polyline :points="cpts(R.heard)" class="cn b"></polyline>
          <polyline :points="cpts(R.near)" class="cn a"></polyline>
        </svg>
        <span v-for="g in cgrid" :key="'c' + g" class="yl" :style="{ top: yc(g) / 1.2 + '%' }">{{ g }}</span>
      </div>

      <div class="lbl" style="margin: 22px 0 10px">Every phone · last 10 min · tap to plot</div>
      <div class="sparks">
        <button v-for="p in sparks" :key="p.id" type="button" class="sp" :aria-pressed="String(sel === p.id)" @click="pick = p.id">
          <span class="sh"><b class="mono">{{ p.id }}</b><span class="tag" :class="p.cls" v-if="p.word">{{ p.word }}</span><span class="spacer"></span><span class="mono sv">{{ p.last === null ? '—' : p.last + ' dBm' }}</span></span>
          <svg viewBox="0 0 200 44" preserveAspectRatio="none" class="ss" aria-hidden="true">
            <line v-if="p.lvl !== null" x1="0" x2="200" :y1="p.lvl" :y2="p.lvl" class="lim p1"></line>
            <polyline :points="p.pts" class="spl"></polyline>
          </svg>
          <small class="sr mono">{{ p.range }}</small>
        </button>
      </div>
      <div class="note" style="margin-top: 10px">Smoothed RSSI (Kalman on the seeker). The hatched band is where the victim rule counts its hold time. Kept 1 h in Node-RED; cleared when the seeker reboots (letters restart from A).</div>
    </template>
  </div>
</template>

<script>
export default {
  data() {
    return { pick: null, span: 90, hx: null, spans: [{ s: 90, label: '90 s' }, { s: 600, label: '10 min' }, { s: 3600, label: '1 h' }], grid: [-40, -55, -70, -85, -100] };
  },
  computed: {
    T() {
      return this.msg && this.msg.topic === 'trend' ? this.msg.payload : null;
    },
    stale() {
      return !!(this.T && !this.T.live);
    },
    R() {
      return this.T.ranges[this.span];
    },
    ids() {
      const s = new Set([...(this.T.phones || []).map((p) => p.id), ...Object.keys(this.T.ranges[600].phones)]);
      return [...s].sort();
    },
    sel() {
      if (this.pick && this.ids.indexOf(this.pick) >= 0) return this.pick;
      return this.T.tracked || this.T.best || this.ids[0] || null;
    },
    tag() {
      const t = this.T;
      return this.sel === t.tracked ? 'tracked now' : t.team.indexOf(this.sel) >= 0 ? 'team phone' : t.done.indexOf(this.sel) >= 0 ? 'victim alert sent' : 'not tracked';
    },
    series() {
      return (this.R.phones[this.sel] || []);
    },
    mainSegs() {
      return this.segs(this.series, this.yv);
    },
    others() {
      return Object.entries(this.R.phones).filter(([id]) => id !== this.sel).map(([id, v]) => ({ id, pts: this.segs(v, this.yv).join(' ') }));
    },
    st() {
      const v = this.series.map((x, i) => [i, x]).filter(([, x]) => x !== null);
      if (!v.length) return null;
      const xs = v.map(([, x]) => x);
      const n = v.length, mx = v.reduce((s, [i]) => s + i, 0) / n, my = xs.reduce((s, x) => s + x, 0) / n;
      const num = v.reduce((s, [i, x]) => s + (i - mx) * (x - my), 0), den = v.reduce((s, [i]) => s + (i - mx) ** 2, 0) || 1;
      return { min: Math.min(...xs).toFixed(0), max: Math.max(...xs).toFixed(0), mean: my.toFixed(1), last: xs[xs.length - 1].toFixed(0), slope: +(num / den * 60 / this.R.step).toFixed(1) };
    },
    read() {
      const n = this.series.length;
      if (!n) return null;
      const i = Math.min(n - 1, Math.max(0, Math.floor(this.hx * n)));
      const ago = Math.round((n - i) * this.R.step);
      return { v: this.series[i], t: ago < 90 ? ago + ' s ago' : Math.round(ago / 60) + ' min ago' };
    },
    xlab() {
      const s = this.span;
      return s === 90 ? ['90 s ago', '60 s', '30 s', 'now'] : s === 600 ? ['10 min ago', '7.5 min', '5 min', '2.5 min', 'now'] : ['1 h ago', '45 min', '30 min', '15 min', 'now'];
    },
    cgrid() {
      const m = Math.max(4, ...[...this.R.naive, ...this.R.heard].filter((x) => x !== null));
      const top = Math.ceil(m / 4) * 4;
      return [top, top / 2, 0];
    },
    sparks() {
      const r = this.T.ranges[600];
      return this.ids.map((id) => {
        const v = r.phones[id] || [];
        const last = [...v].reverse().find((x) => x !== null);
        const word = id === this.T.tracked ? 'tracked' : this.T.team.indexOf(id) >= 0 ? 'team' : this.T.done.indexOf(id) >= 0 ? 'alert' : '';
        const cls = word === 'tracked' ? 'accent' : word === 'team' ? 'info' : word === 'alert' ? 'p1' : 'plain';
        const vals = v.filter((x) => x !== null);
        const lo = vals.length ? Math.min(...vals) - 3 : -100, hi = vals.length ? Math.max(...vals) + 3 : -40;
        const fy = (x) => 40 - ((x - lo) / Math.max(6, hi - lo)) * 36;
        const lvl = this.T.level >= lo && this.T.level <= hi ? fy(this.T.level) : null;
        return { id, last: last === undefined ? null : Math.round(last), pts: this.segs(v, fy, 200).join(' '), word, cls, lvl, range: vals.length ? Math.round(lo + 3) + ' … ' + Math.round(hi - 3) + ' dBm' : 'no data' };
      });
    },
  },
  methods: {
    yv(v) {
      return Math.max(0, Math.min(300, ((-35 - v) / 70) * 300));
    },
    yc(v) {
      const top = this.cgrid ? this.cgrid[0] : 8;
      return 115 - (v / top) * 108;
    },
    segs(v, f, w) {
      // one polyline per run of samples; a gap longer than 8 s (no data) breaks the line, shorter ones are bridged
      // (the phone list arrives every 3 s, so 1 s buckets are often empty)
      const W = w || 1000, n = v.length, out = [], maxGap = Math.max(1, Math.ceil(8 / this.R.step));
      let cur = [], gap = 0;
      v.forEach((x, i) => {
        if (x === null) { gap++; if (gap > maxGap) { if (cur.length > 1) out.push(cur.join(' ')); cur = []; } return; }
        gap = 0;
        cur.push(((i + 0.5) / n * W).toFixed(1) + ',' + f(x).toFixed(1));
      });
      if (cur.length > 1) out.push(cur.join(' '));
      return out;
    },
    cpts(v) {
      const n = v.length;
      let last = null;
      return v.map((x, i) => { if (x !== null) last = x; return last === null ? null : ((i + 0.5) / n * 1000).toFixed(1) + ',' + this.yc(last).toFixed(1); }).filter(Boolean).join(' ');
    },
    hover(e) {
      const b = e.currentTarget.getBoundingClientRect();
      this.hx = Math.max(0, Math.min(1, (e.clientX - b.left) / b.width));
    },
    hoverT(e) {
      const t = e.touches && e.touches[0];
      if (t) this.hover({ currentTarget: e.currentTarget, clientX: t.clientX });
    },
    csv() {
      const r = this.R, now = this.T.now;
      const lines = ['time,phone,rssi_dbm'];
      this.series.forEach((v, i) => { if (v !== null) lines.push(new Date(now - (r.span - (i + 0.5) * r.step) * 1000).toISOString() + ',' + this.sel + ',' + v); });
      const url = URL.createObjectURL(new Blob([lines.join('\n') + '\n'], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'rubbleseek_rssi_' + this.sel + '_' + r.span + 's.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    },
  },
};
</script>

<style>
.trd .bar { margin-bottom: 16px; row-gap: 10px; }
.trd .seg small { color: inherit; opacity: .7; }
.trd .ch-h { display: flex; align-items: baseline; gap: 10px; flex-wrap: wrap; margin-bottom: 8px; font-size: 13px; }
.trd .ch-h b { font-weight: 600; }
.trd .ch-h .muted { font-size: 12px; }
.trd .stats { font-size: 11.5px; color: var(--c-muted); }
.trd .plot { position: relative; height: 300px; border: 1px solid var(--c-line); border-radius: 16px; background: var(--c-raised); padding: 0 0 0 44px; overflow: hidden; touch-action: pan-y; }
.trd .plot.sm { height: 130px; }
.trd .ps { width: 100%; height: 100%; display: block; }
.trd .gl { stroke: var(--c-line); stroke-width: 1; vector-effect: non-scaling-stroke; }
.trd .lim { stroke-width: 1.4; stroke-dasharray: 7 6; vector-effect: non-scaling-stroke; }
.trd .lim.p1 { stroke: var(--rs-hot); }
.trd .lim.th { stroke: var(--c-muted); }
.trd .oth { fill: none; stroke: var(--c-faint); stroke-opacity: .45; stroke-width: 1.2; vector-effect: non-scaling-stroke; }
.trd .main { fill: none; stroke: var(--rs-amber); stroke-width: 2.4; stroke-linejoin: round; vector-effect: non-scaling-stroke; }
.trd .cur { stroke: var(--c-ink); stroke-width: 1; stroke-dasharray: 3 3; vector-effect: non-scaling-stroke; }
.trd .yl { position: absolute; left: 8px; transform: translateY(-50%); font-size: 11px; font-family: var(--rs-mono); color: var(--c-faint); }
.trd .bl { position: absolute; right: 10px; transform: translateY(-120%); font-size: 11.5px; font-weight: 600; }
.trd .bl.p1 { color: var(--rs-hot); }
.trd .bl.th { color: var(--c-muted); }
.trd .tip { position: absolute; top: 10px; background: var(--c-panel); border: 1px solid var(--c-line-2); border-radius: 12px; padding: 6px 10px; display: flex; flex-direction: column; pointer-events: none; }
.trd .tip small { font-size: 11px; }
.trd .nod { position: absolute; inset: 0; display: grid; place-items: center; color: var(--c-muted); font-size: 13px; }
.trd .xl { display: flex; justify-content: space-between; padding: 6px 0 0 44px; font-size: 11px; color: var(--c-faint); font-family: var(--rs-mono); }
.trd .cn { fill: none; stroke-width: 2; vector-effect: non-scaling-stroke; }
.trd .cn.a { stroke: var(--rs-amber); } .trd .cn.b { stroke: var(--c-ink); } .trd .cn.c { stroke: var(--c-faint); stroke-dasharray: 5 4; }
.trd .lg { display: inline-flex; align-items: center; gap: 6px; font-size: 12px; color: var(--c-muted); }
.trd .lg i { width: 16px; height: 0; border-top: 2px solid; }
.trd .lg i.a { border-color: var(--rs-amber); } .trd .lg i.b { border-color: var(--c-ink); } .trd .lg i.c { border-color: var(--c-faint); border-top-style: dashed; }
.trd .sparks { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; }
.trd .sp { appearance: none; text-align: left; font: inherit; color: var(--c-ink); background: var(--c-raised); border: 1px solid var(--c-line); border-radius: 16px; padding: 10px 12px 8px; cursor: pointer; }
.trd .sp[aria-pressed='true'] { border-color: var(--rs-amber); }
.trd .sh { display: flex; align-items: center; gap: 8px; }
.trd .sv { font-size: 12px; color: var(--c-muted); }
.trd .ss { width: 100%; height: 44px; display: block; margin-top: 6px; }
.trd .sr { font-size: 10.5px; color: var(--c-faint); }
.trd .spl { fill: none; stroke: var(--c-ink); stroke-width: 1.4; vector-effect: non-scaling-stroke; }
@media (max-width: 600px) { .trd .plot { height: 220px; } .trd .stats { width: 100%; } .trd .sparks { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
</style>
