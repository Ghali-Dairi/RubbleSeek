<template>
  <div class="hmi ex-cards" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · no line from the exam base for {{ x && x.rxAge !== null ? Math.round(x.rxAge / 1000) + ' s' : 'a while' }}</span>
    <div class="grid" v-if="x">
      <section class="kc">
        <div class="kh"><span class="chipi"><v-icon icon="mdi-timer-sand" size="18"></v-icon></span><span class="kt">Session</span><span class="spacer"></span>
          <span class="tag" :class="x.phase === 'exam' ? 'ok' : x.phase === 'baseline' ? 'accent' : 'plain'">{{ x.phase === 'exam' ? 'running' : x.phase === 'baseline' ? 'baseline' : 'idle' }}</span></div>
        <div class="kvl"><span class="num-l">{{ x.phase === 'baseline' ? x.left + ' s' : x.phase === 'exam' ? mmss(x.running) : 'Not started' }}</span></div>
        <div v-if="x.phase === 'baseline'" class="meter"><i :style="{ width: (100 - x.left / x.cfg.baseS * 100) + '%' }"></i></div>
        <div class="ks">{{ x.phase === 'baseline' ? 'learning the empty room · ' + x.ignored + ' devices so far' : x.phase === 'exam' ? 'since the baseline · ' + x.ignored + ' known devices ignored' : 'start when the room is empty' }}</div>
      </section>
      <section class="kc">
        <div class="kh"><span class="chipi"><v-icon icon="mdi-access-point" size="18"></v-icon></span><span class="kt">Seekers online</span><span class="spacer"></span>
          <span v-if="down.length" class="tag p2">{{ down.join(', ') }} down</span></div>
        <div class="kvl"><span class="num-xl" :class="{ warn: x.k < 4 }">{{ String(x.k).padStart(2, '0') }}</span><span class="ku">/ 04</span></div>
        <div class="ks">heartbeat every second · down after {{ x.cfg.timeout }} s of silence</div>
      </section>
      <section class="kc">
        <div class="kh"><span class="chipi"><v-icon icon="mdi-crosshairs" size="18"></v-icon></span><span class="kt">Locating</span></div>
        <div class="kvl"><span class="num-l">{{ x.modeName }}</span></div>
        <div class="ks">{{ x.meanAcc === null ? 'needs 3 seekers for a position' : 'about ±' + x.meanAcc.toFixed(1) + ' m in this layout' }}{{ x.moves ? ' · ' + x.moves + ' seeker' + (x.moves > 1 ? 's' : '') + ' to move' : '' }}</div>
      </section>
      <section class="kc">
        <div class="kh"><span class="chipi"><v-icon icon="mdi-alarm-light-outline" size="18"></v-icon></span><span class="kt">Open alerts</span><span class="spacer"></span>
          <span v-if="inuse" class="tag p1">{{ inuse }} in use</span><span v-else-if="open" class="tag p2">{{ open }} new</span></div>
        <div class="kvl"><span class="num-xl" :class="{ crit: inuse, warn: !inuse && open }">{{ String(open).padStart(2, '0') }}</span><span class="ku">/ {{ x.alerts.length }} this session</span></div>
        <div class="ks">an alert is a cue to look, never proof</div>
      </section>
    </div>
    <div v-else class="muted">Waiting for the exam controller…</div>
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
    down() {
      return this.x.nodes.filter((n) => !n.live && !n.never).map((n) => 'S' + n.id);
    },
    open() {
      return this.x.alerts.filter((a) => a.status === 'open').length;
    },
    inuse() {
      return this.x.alerts.filter((a) => a.status === 'open' && a.kind === 'active').length;
    },
  },
  methods: {
    mmss(s) {
      return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    },
  },
};
</script>

<style>
.ex-cards .grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.ex-cards .kc { background: var(--ex-card); border: 1px solid var(--ex-line); border-radius: var(--rs-radius); padding: 18px 20px; min-width: 0; box-shadow: 0 1px 2px rgba(22, 26, 58, .04); }
.ex-cards .kh { display: flex; align-items: center; gap: 12px; margin-bottom: 16px; }
.ex-cards .chipi { color: var(--ex-indigo); border-color: var(--ex-line-2); }
.ex-cards .kt { font-family: var(--rs-grot); font-size: 16px; font-weight: 600; white-space: nowrap; }
.ex-cards .kvl { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; min-height: 52px; }
.ex-cards .num-l { font-family: var(--rs-grot); font-weight: 500; font-size: 32px; letter-spacing: -.02em; }
.ex-cards .ku { font-size: 15px; color: var(--ex-muted); }
.ex-cards .warn { color: var(--ex-blue); }
.ex-cards .crit { color: var(--ex-magenta); }
.ex-cards .ks { margin-top: 8px; font-size: 12px; color: var(--ex-muted); }
.ex-cards .meter { height: 6px; border-radius: 3px; background: var(--ex-line); overflow: hidden; margin-top: 8px; }
.ex-cards .meter i { display: block; height: 100%; background: var(--ex-indigo); transition: width 1s linear; }
@media (max-width: 1180px) { .ex-cards .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .ex-cards .grid { grid-template-columns: 1fr; gap: 12px; } }
</style>
