<template>
  <div class="hmi ex-ctl" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · exam base silent</span>
    <div v-if="!x" class="muted">Waiting for the exam controller…</div>
    <template v-else>
      <div class="row" style="margin-bottom: 6px">
        <span class="ph"><b>{{ x.phase === 'baseline' ? 'Learning the room' : x.phase === 'exam' ? 'Exam running' : 'No session' }}</b>
          <small>{{ x.phase === 'baseline' ? x.left + ' s left · the room must be empty' : x.phase === 'exam' ? x.alerts.length + ' alerts in the report so far' : 'baseline first, then surveillance' }}</small></span>
        <span class="spacer"></span>
        <button v-if="x.phase === 'idle'" type="button" class="btn accent" @click="ui({ do: 'start' })">Start session</button>
        <button v-else type="button" class="btn danger" @click="ui({ do: 'stop' })">End session</button>
      </div>
      <div v-for="c in sliders" :key="c.k">
        <div class="sl"><span>{{ c.label }}</span><b>{{ v[c.k] }} {{ c.u }}</b></div>
        <input type="range" :min="c.min" :max="c.max" :step="c.step" v-model.number="v[c.k]" :aria-label="c.label" @change="ui({ do: 'cfg', cfg: { [c.k]: v[c.k] } })" />
      </div>
      <div class="lbl" style="margin-top: 16px">When a seeker fails</div>
      <div class="line">
        <span class="l"><b>Move the others automatically</b><small>best coverage, fewest metres walked</small></span>
        <button type="button" class="sw" :aria-pressed="String(x.cfg.auto)" aria-label="Automatic re-layout" @click="ui({ do: 'cfg', cfg: { auto: !x.cfg.auto } })"></button>
      </div>
      <div class="line">
        <span class="l"><b>{{ x.moves ? x.moves + ' seeker' + (x.moves > 1 ? 's' : '') + ' to move' : 'Layout is right for ' + x.k + ' seeker' + (x.k === 1 ? '' : 's') }}</b><small>MOVE commands are re-sent every 15 s until the seekers arrive</small></span>
        <button type="button" class="btn sm" :disabled="!x.moves" @click="ui({ do: 'apply' })">Send layout</button>
      </div>
      <div class="lbl" style="margin-top: 16px">Test in simulation</div>
      <div class="row" style="margin-top: 6px">
        <select v-model="tab" class="field" aria-label="Table"><option v-for="t in x.tables" :key="t.name" :value="t.name">Table {{ t.name }}</option></select>
        <button type="button" class="btn sm" @click="ui({ do: 'phone', table: tab, kind: 'standby' })">Phone on standby</button>
        <button type="button" class="btn sm danger" @click="ui({ do: 'phone', table: tab, kind: 'active' })">Phone in use</button>
      </div>
      <div class="line">
        <span class="l"><b>Random students' phones</b><small>the simulator hides a phone every 45–80 s</small></span>
        <button type="button" class="sw" :aria-pressed="String(x.cfg.students)" aria-label="Random students' phones" @click="ui({ do: 'students', on: !x.cfg.students })"></button>
      </div>
      <div class="ethic">An alert is a cue to look, never proof. Only with the exam centre's written permission and students told beforehand. Phones that are off or in flight mode are not heard. Devices are hashed ids and zones, never identities.</div>
    </template>
  </div>
</template>

<script>
export default {
  data() {
    return {
      tab: 'B3',
      v: { baseS: 30, minRssi: -80, hits: 3, burst: 20, timeout: 5 },
      sliders: [
        { k: 'baseS', label: 'Learn the empty room for', u: 's', min: 10, max: 300, step: 5 },
        { k: 'minRssi', label: 'Inside the room above', u: 'dBm', min: -90, max: -60, step: 1 },
        { k: 'hits', label: 'New phone after', u: 'hits in 2 min', min: 2, max: 10, step: 1 },
        { k: 'burst', label: 'Phone in use after', u: 'frames in 20 s', min: 10, max: 80, step: 5 },
        { k: 'timeout', label: 'Seeker down after', u: 's of silence', min: 3, max: 20, step: 1 },
      ],
    };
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
  },
  watch: {
    msg() {
      const a = document.activeElement;
      if (this.x && !(a && a.type === 'range')) Object.keys(this.v).forEach((k) => { this.v[k] = this.x.cfg[k]; });
    },
  },
  methods: {
    ui(p) {
      this.send({ topic: 'ui', payload: { to: 'exam', ...p } });
    },
  },
};
</script>

<style>
.ex-ctl .ph { display: flex; flex-direction: column; }
.ex-ctl .ph b { font-family: var(--rs-grot); font-size: 18px; font-weight: 600; }
.ex-ctl .ph small { font-size: 12px; }
.ex-ctl .sl { display: flex; justify-content: space-between; font-size: 13px; color: var(--ex-muted); margin-top: 10px; }
.ex-ctl .sl b { color: var(--ex-ink); font-weight: 500; font-family: var(--rs-mono); font-size: 12px; }
.ex-ctl .line { display: flex; align-items: center; gap: 14px; padding: 10px 0; border-bottom: 1px solid var(--ex-line); }
.ex-ctl .l { flex: 1; display: flex; flex-direction: column; }
.ex-ctl .l b { font-weight: 500; }
.ex-ctl .l small { font-size: 12px; }
.ex-ctl select.field { min-width: 110px; }
.ex-ctl .ethic { margin-top: 14px; font-size: 12px; line-height: 1.5; color: var(--ex-ink); background: rgba(75, 63, 224, .06); border: 1px solid rgba(75, 63, 224, .18); border-radius: 14px; padding: 10px 12px; }
</style>
