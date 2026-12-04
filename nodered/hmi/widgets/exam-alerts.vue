<template>
  <div class="hmi ex-al" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · exam base silent</span>
    <div v-if="!x" class="muted">Waiting for the exam controller…</div>
    <template v-else>
      <div v-for="a in x.alerts.slice(0, 5)" :key="a.id" class="al" :class="[a.kind, { closed: a.status !== 'open', unack: isUnack(a) }]">
        <div class="row">
          <span class="prio" :class="a.kind === 'active' ? 'p1' : 'p2'">{{ a.kind === 'active' ? '◆ P1' : '▲ P2' }}</span>
          <b>{{ a.kind === 'active' ? 'Phone in use' : 'New phone' }}</b>
          <span class="spacer"></span>
          <span class="mono t">#{{ a.id }} · {{ a.ago < 60 ? a.ago + ' s ago' : Math.floor(a.ago / 60) + ' min ago' }}</span>
        </div>
        <div class="zone">{{ cap(a.zone) }}</div>
        <div class="muted sm">{{ a.frames }} frames in 20 s · device {{ a.key }} · placed with {{ a.k }} seeker{{ a.k === 1 ? '' : 's' }}{{ a.est ? ' · ±' + a.est.err + ' m' : '' }}</div>
        <div v-if="a.status === 'open'" class="row" style="margin-top: 10px">
          <button type="button" class="btn sm" @click="ui({ do: 'resolve', id: a.id, outcome: 'nothing', by: by() })">Checked, nothing</button>
          <button type="button" class="btn sm ok" @click="ui({ do: 'resolve', id: a.id, outcome: 'found', by: by() })">Phone found</button>
        </div>
        <div v-else class="muted sm" style="margin-top: 6px">Closed by {{ a.by || 'proctor' }} · {{ a.status === 'found' ? 'phone found' : 'checked, nothing' }}</div>
      </div>
      <div v-if="!x.alerts.length" class="quiet">
        <span class="qi"><v-icon icon="mdi-check" size="20"></v-icon></span>
        <b>All quiet</b>
        <span class="muted sm">{{ x.phase === 'idle' ? 'Start a session to watch the room.' : x.phase === 'baseline' ? 'Learning what belongs to the room…' : 'No new phone heard since the baseline.' }}</span>
      </div>
      <div class="lbl" style="margin: 16px 0 4px">Devices heard</div>
      <div v-for="d in x.devs.slice(0, 7)" :key="d.key" class="dv">
        <span class="mono k">{{ d.key }}</span>
        <span class="z">{{ d.zone }}</span>
        <span class="tag" :class="d.status === 'new' ? 'p2' : 'plain'">{{ d.status === 'new' ? 'new' : 'known' }}</span>
        <button v-if="d.status === 'new'" type="button" class="btn sm" @click="ui({ do: 'ignore', key: d.key })">Ignore</button>
      </div>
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
    by() {
      try { return localStorage.getItem('rubbleseek.hmi.operator') || 'Proctor'; } catch (e) { return 'Proctor'; }
    },
    isUnack(a) {
      const al = ((this.P && this.P.a && this.P.a.list) || []).find((x) => x.key === 'exam:' + a.id);
      return !!(al && !al.acked);
    },
    cap(s) {
      return s ? s.charAt(0).toUpperCase() + s.slice(1) : '—';
    },
  },
};
</script>

<style>
.ex-al .al { border: 1px solid var(--ex-line); border-left: 5px solid var(--ex-blue); border-radius: 16px; padding: 12px 14px; margin-bottom: 10px; background: #fff; }
.ex-al .al.active { border-left-color: var(--ex-magenta); background: rgba(214, 47, 108, .04); }
.ex-al .al.closed { opacity: .55; border-left-color: var(--ex-line-2); background: var(--ex-raised); }
.ex-al .al.unack .prio { animation: rs-blink 1s steps(2, start) infinite; }
@media (prefers-reduced-motion: reduce) { .ex-al .al.unack .prio { animation: none; } }
.ex-al .t { font-size: 11px; color: var(--ex-muted); }
.ex-al .zone { font-family: var(--rs-grot); font-size: 22px; font-weight: 600; letter-spacing: -.01em; margin: 6px 0 2px; }
.ex-al .sm { font-size: 12px; }
.ex-al .quiet { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 22px 10px; border-radius: 18px; background: rgba(19, 135, 90, .06); border: 1px solid rgba(19, 135, 90, .2); text-align: center; }
.ex-al .qi { width: 38px; height: 38px; border-radius: 50%; display: grid; place-items: center; color: var(--ex-ok); border: 1px solid rgba(19, 135, 90, .4); }
.ex-al .quiet b { font-family: var(--rs-grot); font-size: 18px; }
.ex-al .dv { display: flex; align-items: center; gap: 10px; padding: 7px 0; border-bottom: 1px solid var(--ex-line); font-size: 12.5px; min-height: 44px; }
.ex-al .dv .k { width: 64px; font-weight: 600; }
.ex-al .dv .z { flex: 1; color: var(--ex-muted); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
