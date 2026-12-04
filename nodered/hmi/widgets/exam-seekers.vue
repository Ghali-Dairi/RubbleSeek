<template>
  <div class="hmi ex-sk" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · exam base silent</span>
    <div v-if="!x" class="muted">Waiting for the exam controller…</div>
    <template v-else>
      <div class="nodes">
        <div v-for="n in x.nodes" :key="n.id" class="nd" :class="{ down: !n.live && !n.never }">
          <div class="row">
            <span class="disc" :class="{ live: n.live }">S{{ n.id }}</span>
            <span class="nl"><b>{{ n.never ? 'Not seen yet' : place(n) }}</b><small class="mono">{{ n.never ? '—' : n.x.toFixed(1) + ', ' + n.y.toFixed(1) + ' m' }}</small></span>
            <span class="spacer"></span>
            <span class="tag" :class="n.never ? 'off' : n.live ? 'ok' : 'p2'">{{ n.never ? 'unknown' : n.live ? 'online' : 'down' }}</span>
          </div>
          <div class="hb" :aria-label="'Heartbeat ' + (n.silent === null ? 'never' : n.silent + ' s ago')">
            <svg viewBox="0 0 120 22" preserveAspectRatio="none" aria-hidden="true"><polyline :points="beat(n)" class="pl" :class="{ live: n.live }"></polyline></svg>
            <span class="mono">{{ n.never ? '—' : n.silent < 2 ? 'beat now' : 'silent ' + n.silent + ' s' }}</span>
          </div>
          <div class="row ft">
            <span class="bat"><i :style="{ width: (n.bat || 0) + '%' }" :class="{ low: (n.bat || 0) < 20 }"></i></span><span class="mono sm">{{ n.bat ? n.bat + ' %' : '' }}</span>
            <span class="spacer"></span>
            <span class="pl2">{{ planOf(n.id) }}</span>
            <button type="button" class="btn sm" :disabled="n.never" @click="ui({ do: n.live ? 'fail' : 'revive', id: n.id })">{{ n.live ? 'Fail' : 'Restore' }}</button>
          </div>
        </div>
      </div>
      <div class="lbl" style="margin: 16px 0 6px">What the controller did</div>
      <div v-for="(l, i) in x.log.slice(0, 7)" :key="i" class="lg"><span class="mono t">{{ l.ago < 60 ? l.ago + ' s' : Math.floor(l.ago / 60) + ' min' }}</span><span>{{ l.s }}</span></div>
      <div v-if="!x.log.length" class="note">Nothing yet. Try Fail on S2: the controller sees the silence, switches to six zones and moves the others.</div>
    </template>
  </div>
</template>

<script>
export default {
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
  },
  methods: {
    ui(p) {
      this.send({ topic: 'ui', payload: { to: 'exam', ...p } });
    },
    place(n) {
      const v = n.y < 2.7 ? 'Front' : n.y > 5.3 ? 'Back' : 'Middle', h = n.x < 3.3 ? 'left' : n.x > 6.7 ? 'right' : 'middle';
      return v === 'Middle' && h === 'middle' ? 'Centre' : v + ' ' + h;
    },
    planOf(id) {
      const m = this.x.plan.find((p) => p.id === id);
      return !m ? '' : m.d > 0.4 ? '→ ' + m.where + ' · ' + m.d.toFixed(1) + ' m' : '';
    },
    beat(n) {
      // a heartbeat trace: one blip per second while alive, flat since the last beat when silent
      const pts = [];
      const silent = n.never ? 12 : Math.min(12, n.silent || 0);
      for (let i = 0; i < 12; i++) {
        const x0 = i * 10, alive = 11 - i >= silent;
        pts.push(x0 + ',14', x0 + 4 + ',14');
        if (alive) pts.push(x0 + 5 + ',3', x0 + 6 + ',19', x0 + 7 + ',14');
        pts.push(x0 + 10 + ',14');
      }
      return pts.join(' ');
    },
  },
};
</script>

<style>
.ex-sk .nodes { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
.ex-sk .nd { border: 1px solid var(--ex-line); border-radius: 18px; padding: 12px 14px; background: var(--ex-raised); }
.ex-sk .nd.down { border-color: var(--ex-blue); border-style: dashed; background: #fff; }
.ex-sk .disc { width: 36px; height: 36px; border-radius: 50%; display: grid; place-items: center; font-weight: 700; font-size: 12px; border: 2px dashed var(--ex-blue); color: var(--ex-blue); flex: none; }
.ex-sk .disc.live { background: var(--ex-indigo); border: 0; color: #fff; }
.ex-sk .nl { display: flex; flex-direction: column; }
.ex-sk .nl b { font-weight: 600; font-size: 13.5px; }
.ex-sk .nl small { font-size: 11px; }
.ex-sk .hb { display: flex; align-items: center; gap: 10px; margin: 8px 0 6px; font-size: 11px; color: var(--ex-muted); }
.ex-sk .hb svg { flex: 1; height: 22px; }
.ex-sk .pl { fill: none; stroke: var(--ex-line-2); stroke-width: 1.4; vector-effect: non-scaling-stroke; }
.ex-sk .pl.live { stroke: var(--ex-ok); }
.ex-sk .ft { gap: 8px; }
.ex-sk .bat { width: 46px; height: 6px; border-radius: 3px; background: var(--ex-line); overflow: hidden; display: inline-block; }
.ex-sk .bat i { display: block; height: 100%; background: var(--ex-ink); opacity: .6; }
.ex-sk .bat i.low { background: var(--ex-magenta); opacity: 1; }
.ex-sk .sm { font-size: 11px; color: var(--ex-muted); }
.ex-sk .pl2 { font-size: 11.5px; color: var(--ex-indigo); }
.ex-sk .lg { display: grid; grid-template-columns: 58px 1fr; gap: 10px; padding: 6px 0; border-bottom: 1px solid var(--ex-line); font-size: 12.5px; }
.ex-sk .lg .t { color: var(--ex-muted); font-size: 11.5px; }
@media (max-width: 640px) { .ex-sk .nodes { grid-template-columns: 1fr; } }
</style>
