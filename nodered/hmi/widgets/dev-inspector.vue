<template>
  <div class="hmi dev-insp">
    <div class="row bar">
      <span class="seg" role="group" aria-label="Direction">
        <button v-for="f in filters" :key="f.id" type="button" :aria-pressed="String(dir === f.id)" @click="dir = f.id">{{ f.label }}</button>
      </span>
      <span class="spacer"></span>
      <span class="muted" style="font-size: 12px">prefix <span class="mono">a2bee9dc…/</span> · tap a topic for its last payload</span>
    </div>
    <div v-if="!rows.length" class="empty"><b>No MQTT message yet</b></div>
    <div v-for="e in rows" :key="e.topic" class="tp" :class="{ open: open === e.topic }">
      <button type="button" class="th" :aria-expanded="String(open === e.topic)" @click="open = open === e.topic ? '' : e.topic">
        <span class="dir" :class="e.dir">{{ e.dir === 'in' ? '←' : '→' }}</span>
        <span class="tn mono">{{ e.topic }}</span>
        <span class="tag plain">QoS {{ e.qos }}{{ e.retain ? ' · retained' : '' }}</span>
        <span class="spacer"></span>
        <span class="mono rt">{{ e.rate.toFixed(1) }}/s · {{ e.n }}</span>
        <span class="tag" :class="e.ago < 5 ? 'ok' : 'off'">{{ e.ago < 1 ? 'now' : e.ago < 90 ? Math.round(e.ago) + ' s' : Math.round(e.ago / 60) + ' min' }}</span>
      </button>
      <pre v-if="open === e.topic" class="js mono">{{ pretty(e.payload) }}</pre>
    </div>
  </div>
</template>

<script>
export default {
  data() {
    return { open: '', dir: 'all', filters: [{ id: 'all', label: 'All' }, { id: 'in', label: 'In ←' }, { id: 'out', label: 'Out →' }] };
  },
  computed: {
    rows() {
      const p = this.msg && this.msg.topic === 'hmi' && this.msg.payload ? this.msg.payload.insp || [] : [];
      return p.filter((e) => this.dir === 'all' || e.dir === this.dir);
    },
  },
  methods: {
    pretty(v) {
      return typeof v === 'string' ? v : JSON.stringify(v, null, 2);
    },
  },
};
</script>

<style>
.dev-insp .bar { margin-bottom: 10px; }
.dev-insp .tp { border-bottom: 1px solid var(--c-line); }
.dev-insp .th { appearance: none; width: 100%; display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 9px 2px; border: 0; background: transparent; color: var(--c-ink); font: inherit; text-align: left; cursor: pointer; min-height: 44px; }
.dev-insp .dir { width: 22px; height: 22px; border-radius: 50%; display: grid; place-items: center; font-size: 12px; border: 1px solid var(--c-line-2); flex: none; }
.dev-insp .dir.out { color: var(--rs-amber); border-color: color-mix(in srgb, var(--rs-amber) 45%, transparent); }
.dev-insp .tn { font-size: 12.5px; }
.dev-insp .rt { font-size: 11.5px; color: var(--c-muted); }
.dev-insp .js { font-size: 11px; line-height: 1.5; color: var(--c-muted); background: var(--c-raised); border: 1px solid var(--c-line); border-radius: 12px; padding: 10px 12px; margin: 0 0 10px; white-space: pre-wrap; word-break: break-word; max-height: 240px; overflow: auto; }
</style>
