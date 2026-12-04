<template>
  <div class="hmi al-journal">
    <div class="row bar">
      <input v-model.trim="q" class="field" placeholder="Filter: tag, alert, operator…" aria-label="Filter the journal" />
      <span class="seg" role="group" aria-label="Entry type">
        <button v-for="f in filters" :key="f.id" type="button" :aria-pressed="String(type === f.id)" @click="type = f.id">{{ f.label }}</button>
      </span>
      <span class="spacer"></span>
      <span class="muted" style="font-size: 12px">{{ rows.length }} {{ rows.length === 1 ? 'entry' : 'entries' }}</span>
      <button type="button" class="btn sm" :disabled="!rows.length" @click="csv">Export CSV</button>
    </div>
    <div v-if="!rows.length" class="empty"><b>Nothing yet</b><span>Alerts (raised, acknowledged, cleared, resolved) and seeker events are written here.</span></div>
    <div v-else class="scroll-x">
      <table class="tbl">
        <tbody>
          <tr v-for="(j, i) in rows.slice(0, limit)" :key="i">
            <td class="mono nw">{{ time(j.t) }}</td>
            <td class="nw"><span class="ty" :class="j.cls">{{ j.label }}</span></td>
            <td class="mono nw tg">{{ j.tag }}</td>
            <td><b>{{ j.title }}</b><span v-if="j.value" class="muted"> · {{ j.value }}</span><span v-if="j.note" class="muted"> · {{ j.note }}</span></td>
            <td class="nw by">{{ j.by }}</td>
          </tr>
        </tbody>
      </table>
    </div>
    <button v-if="rows.length > limit" type="button" class="btn sm" style="margin-top: 10px" @click="limit += 40">Show more</button>
    <div class="note" style="margin-top: 8px">Also written by Node-RED to <span class="mono">nodered/userdir/rubbleseek_alarms.csv</span> (alerts) and <span class="mono">rubbleseek_events.csv</span> (seeker events).</div>
  </div>
</template>

<script>
export default {
  data() {
    return {
      q: '',
      type: 'all',
      limit: 40,
      filters: [
        { id: 'all', label: 'All' },
        { id: 'RAISED', label: 'Raised' },
        { id: 'ACK', label: 'Acked' },
        { id: 'END', label: 'Cleared' },
        { id: 'EVENT', label: 'Events' },
      ],
    };
  },
  computed: {
    P() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload && this.msg.payload.a ? this.msg.payload : null;
    },
    all() {
      if (!this.P) return [];
      const name = (e) => ({ mark: 'Spot ' + e.spot + ' marked', track: 'Tracking phone ' + e.id, stop: 'Tracking stopped', boot: 'Seeker started', button: 'Button ' + (e.press || '') }[e.event] || e.event);
      const ev = ((this.P.r && this.P.r.events) || []).map((e) => ({ t: e.t, type: 'EVENT', label: 'EVENT', cls: 'ev', tag: 'Seeker', title: name(e),
        value: e.event === 'mark' ? e.rssi + ' dBm · ' + e.phones + ' phones' : e.event === 'boot' ? 'firmware ' + (e.fw || '') : '', by: '', note: '' }));
      const al = this.P.a.journal.map((j) => ({ ...j, label: j.type + (j.type === 'RAISED' || j.type === 'ESCALATED' ? ' P' + j.prio : ''),
        cls: j.type === 'RAISED' || j.type === 'ESCALATED' ? 'r' + j.prio : j.type === 'ACK' ? 'ack' : 'end' }));
      return [...al, ...ev].sort((a, b) => b.t - a.t);
    },
    rows() {
      const q = this.q.toLowerCase();
      return this.all.filter((j) => {
        if (this.type === 'END' ? !['CLEARED', 'RESOLVED', 'CLOSED'].includes(j.type) : this.type !== 'all' && (this.type === 'RAISED' ? !['RAISED', 'ESCALATED'].includes(j.type) : j.type !== this.type)) return false;
        return !q || [j.tag, j.title, j.by, j.value, j.note].join(' ').toLowerCase().includes(q);
      });
    },
  },
  methods: {
    time(t) {
      const d = new Date(t);
      return d.toLocaleTimeString([], { hour12: false });
    },
    csv() {
      const esc = (v) => '"' + String(v === undefined || v === null ? '' : v).replace(/"/g, '""') + '"';
      const lines = [['time', 'type', 'priority', 'source', 'tag', 'alert', 'value', 'operator', 'note'].join(',')];
      for (const j of this.rows) lines.push([new Date(j.t).toISOString(), j.type, j.prio ? 'P' + j.prio : '', j.src || 'seeker', j.tag, j.title, j.value, j.by, j.note].map(esc).join(','));
      const url = URL.createObjectURL(new Blob([lines.join('\n') + '\n'], { type: 'text/csv' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'rubbleseek_journal_' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.csv';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    },
  },
};
</script>

<style>
.al-journal .bar { margin-bottom: 10px; row-gap: 10px; }
.al-journal .bar .field { width: 240px; max-width: 100%; }
.al-journal td { padding: 8px 10px !important; font-size: 12.5px; }
.al-journal .nw { white-space: nowrap; }
.al-journal .tg { color: var(--c-muted); }
.al-journal .by { color: var(--c-muted); font-size: 12px; }
.al-journal b { font-weight: 500; }
.al-journal .ty { font-size: 10.5px; font-weight: 700; letter-spacing: .05em; }
.al-journal .ty.r1 { color: var(--c-p1); }
.al-journal .ty.r2 { color: var(--c-p2); }
.al-journal .ty.ack { color: var(--c-ink); }
.al-journal .ty.end { color: var(--c-ok); }
.al-journal .ty.ev { color: var(--c-faint); }
</style>
