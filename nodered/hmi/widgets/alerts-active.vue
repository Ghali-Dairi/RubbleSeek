<template>
  <div class="hmi al-active" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · {{ P.link.reason || 'no data' }} · alerts below are kept, new ones may be missing</span>
    <div class="row bar">
      <span class="cnt c">◆ P1 <b>{{ c.p1 }}</b></span>
      <span class="cnt w">▲ P2 <b>{{ c.p2 }}</b></span>
      <span class="cnt u">unacknowledged <b>{{ c.unack }}</b></span>
      <span class="seg" role="group" aria-label="Filter alerts">
        <button v-for="f in filters" :key="f.id" type="button" :aria-pressed="String(filter === f.id)" @click="filter = f.id">{{ f.label }}</button>
      </span>
      <span class="spacer"></span>
      <label class="op">Operator
        <input v-model.trim="operator" class="field" maxlength="32" placeholder="your name" @change="saveOperator" />
      </label>
      <button type="button" class="btn primary" :disabled="!unacked.length" @click="ackAll">Acknowledge all ({{ unacked.length }})</button>
    </div>

    <div v-if="!rows.length" class="empty">
      <b>{{ list.length ? 'No alert matches this filter.' : 'No active alert.' }}</b>
      <span>{{ list.length ? '' : 'Victim rule armed, every link up, every exam seeker online.' }}</span>
    </div>
    <template v-else>
      <div class="scroll-x wide">
        <table class="tbl">
          <thead>
            <tr><th>Prio</th><th>State</th><th>Raised</th><th>Tag</th><th>Alert</th><th>Value / limit</th><th>Peak</th><th>Count</th><th>Source</th><th></th></tr>
          </thead>
          <tbody>
            <tr v-for="a in rows" :key="a.key" :class="['p' + a.prio, { unack: !a.acked, rtn: a.state === 'rtn' }]">
              <td><span class="prio" :class="'p' + a.prio">{{ a.prio === 1 ? '◆ P1' : '▲ P2' }}</span></td>
              <td><span class="state" :class="{ blink: !a.acked }">{{ stateText(a) }}</span>
                <div v-if="a.ackBy" class="by">by {{ a.ackBy }}</div></td>
              <td class="nw">{{ time(a.raisedAt) }}<div class="by">{{ ago(a.ago) }}</div></td>
              <td class="mono nw">{{ a.tag }}</td>
              <td><b>{{ a.title }}</b><div class="msg">{{ a.msg }}</div></td>
              <td class="nw mono">{{ val(a.value, a.unit) }}<span class="muted"> / {{ val(a.limit, a.unit) }}</span></td>
              <td class="nw mono">{{ val(a.peak, a.unit) }}</td>
              <td class="mono">{{ a.count }}</td>
              <td><span class="tag plain">{{ a.src === 'exam' ? 'EXAM' : 'RESCUE' }}</span> <span class="tag" :class="srcTag.cls">{{ srcTag.text }}</span></td>
              <td class="acts">
                <button v-if="!a.acked" type="button" class="btn primary sm" @click="act('ack', a)">Ack</button>
                <template v-if="a.src === 'exam' && a.examId">
                  <button type="button" class="btn sm" title="Checked the desk: nothing found (device goes to the baseline)" @click="act('resolve', a, 'nothing')">Nothing</button>
                  <button type="button" class="btn sm ok" title="A phone was found (removed from the room)" @click="act('resolve', a, 'found')">Found</button>
                </template>
                <button v-else type="button" class="btn sm" title="Close the alert. If the condition is still there it stays closed until it goes away." @click="act('resolve', a)">Resolve</button>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <div class="narrow">
        <div v-for="a in rows" :key="'n' + a.key" class="ac" :class="['p' + a.prio, { unack: !a.acked }]">
          <div class="row"><span class="prio" :class="'p' + a.prio">{{ a.prio === 1 ? '◆ P1' : '▲ P2' }}</span><b>{{ a.title }}</b><span class="spacer"></span><span class="state" :class="{ blink: !a.acked }">{{ stateText(a) }}</span></div>
          <div class="msg"><span class="mono">{{ a.tag }}</span> · {{ val(a.value, a.unit) }} · {{ ago(a.ago) }}</div>
          <div class="msg">{{ a.msg }}</div>
          <div class="row" style="margin-top: 8px">
            <button v-if="!a.acked" type="button" class="btn primary sm" @click="act('ack', a)">Ack</button>
            <template v-if="a.src === 'exam' && a.examId">
              <button type="button" class="btn sm" @click="act('resolve', a, 'nothing')">Nothing</button>
              <button type="button" class="btn sm ok" @click="act('resolve', a, 'found')">Found</button>
            </template>
            <button v-else type="button" class="btn sm" @click="act('resolve', a)">Resolve</button>
          </div>
        </div>
      </div>
    </template>
    <div class="note" style="margin-top: 10px">
      Unacknowledged first, then priority and time. ◆ P1 = victim alert, phone in use. ▲ P2 = new phone, seeker or link lost, commands not acknowledged,
      LoRa margin. An alert that returns to normal stays until acknowledged; Resolve closes it and records the operator in the journal.
    </div>
  </div>
</template>

<script>
export default {
  data() {
    return {
      filter: 'all',
      operator: '',
      filters: [
        { id: 'all', label: 'All' },
        { id: 'unack', label: 'Unacknowledged' },
        { id: 'p1', label: 'P1 only' },
        { id: 'rescue', label: 'Rescue' },
        { id: 'exam', label: 'Exam' },
      ],
    };
  },
  computed: {
    P() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload && this.msg.payload.a ? this.msg.payload : null;
    },
    stale() {
      return !!(this.P && this.P.stale);
    },
    list() {
      return (this.P && this.P.a.list) || [];
    },
    c() {
      return (this.P && this.P.a.counts) || { p1: 0, p2: 0, unack: 0 };
    },
    unacked() {
      return this.list.filter((a) => !a.acked);
    },
    rows() {
      const f = this.filter;
      return this.list.filter((a) => f === 'all' || (f === 'unack' ? !a.acked : f === 'p1' ? a.prio === 1 : a.src === f));
    },
    srcTag() {
      const m = this.P && this.P.link.mode;
      return m === 'simulated' ? { cls: 'sim', text: 'SIMULATED' } : m === 'live' ? { cls: 'plain', text: 'DEVICE' } : { cls: 'off', text: '—' };
    },
  },
  mounted() {
    try { this.operator = localStorage.getItem('rubbleseek.hmi.operator') || ''; } catch (e) { this.operator = ''; }
  },
  methods: {
    by() {
      return this.operator || 'Operator';
    },
    saveOperator() {
      try { localStorage.setItem('rubbleseek.hmi.operator', this.operator); } catch (e) { /* not persisted */ }
    },
    act(what, a, outcome) {
      this.saveOperator();
      this.send({ topic: 'ui', payload: { to: 'alarm', do: what, key: a.key, outcome: outcome || null, by: this.by() } });
    },
    ackAll() {
      this.saveOperator();
      this.send({ topic: 'ui', payload: { to: 'alarm', do: 'ackAll', by: this.by() } });
    },
    stateText(a) {
      if (a.state === 'rtn') return a.acked ? 'CLEARED' : 'CLEARED · UNACK';
      return a.acked ? 'ACKED' : 'UNACK';
    },
    val(v, u) {
      return v === null || v === undefined || v === '' ? '—' : v + (u ? ' ' + u : '');
    },
    time(t) {
      return new Date(t).toLocaleTimeString([], { hour12: false });
    },
    ago(s) {
      return s < 90 ? s + ' s ago' : s < 5400 ? Math.round(s / 60) + ' min ago' : Math.round(s / 3600) + ' h ago';
    },
  },
};
</script>

<style>
.al-active .bar { margin-bottom: 12px; row-gap: 10px; }
.al-active .cnt { font-size: 12px; border: 1px solid var(--c-line-2); border-radius: 999px; padding: 5px 11px; color: var(--c-muted); white-space: nowrap; }
.al-active .cnt b { color: var(--c-ink); margin-left: 4px; }
.al-active .cnt.c { border-color: color-mix(in srgb, var(--c-p1) 55%, transparent); color: var(--c-p1); }
.al-active .cnt.w { border-color: color-mix(in srgb, var(--c-p2) 55%, transparent); color: var(--c-p2); }
.al-active .op { display: inline-flex; align-items: center; gap: 8px; font-size: 12px; color: var(--c-muted); }
.al-active .op .field { width: 140px; }
.al-active tr td:first-child { border-left: 4px solid transparent; }
.al-active tr.p1 td:first-child { border-left-color: var(--c-p1); }
.al-active tr.p2 td:first-child { border-left-color: var(--c-p2); }
.al-active tr.unack { background: color-mix(in srgb, var(--c-ink) 3%, transparent); }
.al-active tr.rtn td { color: var(--c-muted); }
.al-active .state { display: inline-block; font-size: 10.5px; font-weight: 700; letter-spacing: .05em; border-radius: 999px; padding: 2px 9px; white-space: nowrap; }
.al-active .unack .state { color: var(--c-on-btn); background: var(--c-btn); }
.al-active :not(.unack) > td > .state, .al-active .ac:not(.unack) .state { color: var(--c-muted); border: 1px solid var(--c-line-2); }
.al-active .by { font-size: 11px; color: var(--c-muted); margin-top: 2px; }
.al-active .msg { font-size: 12px; color: var(--c-muted); line-height: 1.4; max-width: 520px; }
.al-active .nw { white-space: nowrap; }
.al-active .acts { white-space: nowrap; text-align: right; }
.al-active .acts .btn { margin-left: 4px; }
.al-active .narrow { display: none; }
.al-active .ac { border: 1px solid var(--c-line); border-left: 4px solid var(--c-line-2); border-radius: 16px; padding: 12px 14px; margin-bottom: 10px; display: grid; gap: 4px; }
.al-active .ac.p1 { border-left-color: var(--c-p1); }
.al-active .ac.p2 { border-left-color: var(--c-p2); }
@media (max-width: 900px) { .al-active .wide { display: none; } .al-active .narrow { display: block; } .al-active .op .field { width: 120px; } }
</style>
