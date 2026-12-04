<template>
  <div class="hmi al-sum">
    <div v-if="!s" class="muted">Waiting for Node-RED…</div>
    <template v-else>
      <div class="tiles">
        <div class="tile"><span class="lbl">Alerts (24 h)</span><b>{{ s.raised }}</b></div>
        <div class="tile"><span class="lbl">◆ P1 · ▲ P2</span><b>{{ s.p1 }} · {{ s.p2 }}</b></div>
        <div class="tile"><span class="lbl">Mean time to ack</span><b>{{ dur(s.mtta) }}</b></div>
        <div class="tile"><span class="lbl">Mean time to clear</span><b>{{ dur(s.mttr) }}</b></div>
      </div>
      <div class="lbl" style="margin: 16px 0 8px">By alert type</div>
      <div v-if="!s.byKind.length" class="muted" style="font-size: 12.5px">No alert in the last 24 hours.</div>
      <div v-for="k in s.byKind.slice(0, 6)" :key="k.k" class="kind">
        <span class="kn">{{ k.k }}</span>
        <span class="kb"><i :style="{ width: (k.n / max * 100) + '%' }"></i></span>
        <b class="mono">{{ k.n }}</b>
      </div>
      <div class="lbl" style="margin: 16px 0 8px">Data availability since {{ since }}</div>
      <div class="av"><span>Seeker telemetry</span><span class="kb"><i class="ok" :style="{ width: (s.avail || 0) + '%' }"></i></span><b class="mono">{{ s.avail === null ? '—' : s.avail + ' %' }}</b></div>
      <div class="av"><span>Exam base</span><span class="kb"><i class="ok" :style="{ width: (s.xavail || 0) + '%' }"></i></span><b class="mono">{{ s.xavail === null ? '—' : s.xavail + ' %' }}</b></div>
      <div class="kv" style="margin-top: 14px">
        <span>Still open</span><span>{{ s.open }}</span>
        <span>Link</span><span>{{ P.link.live ? 'live' : P.link.reason }}</span>
      </div>
    </template>
  </div>
</template>

<script>
export default {
  computed: {
    P() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload && this.msg.payload.a ? this.msg.payload : null;
    },
    s() {
      return this.P ? this.P.a.summary : null;
    },
    max() {
      return Math.max(1, ...this.s.byKind.map((k) => k.n));
    },
    since() {
      return new Date(this.s.since).toLocaleTimeString([], { hour12: false, hour: '2-digit', minute: '2-digit' });
    },
  },
  methods: {
    dur(s) {
      return s === null || s === undefined ? '—' : s < 90 ? s + ' s' : (s / 60).toFixed(1) + ' min';
    },
  },
};
</script>

<style>
.al-sum .tiles { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.al-sum .tile { background: var(--c-raised); border: 1px solid var(--c-line); border-radius: 16px; padding: 12px 14px; display: flex; flex-direction: column; gap: 4px; }
.al-sum .tile b { font-size: 26px; font-weight: 300; letter-spacing: -.02em; }
.al-sum .kind, .al-sum .av { display: grid; grid-template-columns: minmax(0, 1.4fr) 1fr 44px; gap: 10px; align-items: center; font-size: 12.5px; padding: 4px 0; }
.al-sum .kind b, .al-sum .av b { text-align: right; font-weight: 500; font-size: 12px; }
.al-sum .kn { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.al-sum .kb { height: 10px; border-radius: 5px; background: var(--c-raised); border: 1px solid var(--c-line); overflow: hidden; display: block; }
.al-sum .kb i { display: block; height: 100%; border-radius: 5px; color: var(--c-p2); background: repeating-linear-gradient(45deg, color-mix(in srgb, var(--c-p2) 85%, transparent) 0 2px, transparent 2px 6px); }
.al-sum .kb i.ok { color: var(--c-ok); background: repeating-linear-gradient(45deg, color-mix(in srgb, var(--c-ok) 85%, transparent) 0 2px, transparent 2px 6px); }
</style>
