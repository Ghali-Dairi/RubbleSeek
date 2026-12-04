<template>
  <div class="hmi sp-ev">
    <div v-if="!events.length" class="empty"><b>No event yet</b><span>boot · track · stop · button · mark</span></div>
    <ol class="tl">
      <li v-for="(e, i) in events" :key="i" :class="e.event">
        <span class="ic"><v-icon :icon="icon(e)" size="15"></v-icon></span>
        <span class="tx"><b>{{ name(e) }}</b><small>{{ detail(e) }}</small></span>
        <span class="tm mono">{{ clock(e.t) }}<small>{{ ago(e.ago) }}</small></span>
      </li>
    </ol>
    <div class="note" style="margin-top: 8px">From <span class="mono">GUID/events</span> (QoS 1). Every line is appended to <span class="mono">rubbleseek_events.csv</span>.</div>
  </div>
</template>

<script>
export default {
  computed: {
    events() {
      const p = this.msg && this.msg.topic === 'hmi' && this.msg.payload && this.msg.payload.r;
      return (p && p.events) || [];
    },
  },
  methods: {
    icon(e) {
      return { mark: 'mdi-flag-variant', track: 'mdi-crosshairs-gps', stop: 'mdi-stop', boot: 'mdi-power', button: 'mdi-gesture-tap-button' }[e.event] || 'mdi-circle-small';
    },
    name(e) {
      return { mark: 'Spot ' + e.spot + ' marked', track: 'Tracking phone ' + e.id, stop: 'Tracking stopped', boot: 'Seeker started', button: 'Button ' + (e.press || 'press') }[e.event] || e.event;
    },
    detail(e) {
      if (e.event === 'mark') return 'phone ' + (e.id || '–') + ' · ' + e.rssi + ' dBm · ' + e.phones + ' phones nearby';
      if (e.event === 'boot') return 'firmware ' + (e.fw || '—') + ' · letters restart from A';
      if (e.event === 'button') return e.press === 'long' ? 'long press = stop' : 'short press = track / mark';
      return '';
    },
    clock(t) {
      return new Date(t).toLocaleTimeString([], { hour12: false });
    },
    ago(s) {
      return s < 60 ? s + ' s ago' : s < 3600 ? Math.floor(s / 60) + ' min ago' : Math.floor(s / 3600) + ' h ago';
    },
  },
};
</script>

<style>
.sp-ev .tl { list-style: none; margin: 0; padding: 0; position: relative; }
.sp-ev .tl::before { content: ''; position: absolute; left: 15px; top: 8px; bottom: 8px; width: 1px; background: var(--c-line-2); }
.sp-ev li { display: flex; align-items: flex-start; gap: 12px; padding: 8px 0; position: relative; }
.sp-ev .ic { width: 31px; height: 31px; border-radius: 50%; border: 1px solid var(--c-line-2); background: var(--c-panel); display: grid; place-items: center; flex: none; color: var(--c-muted); z-index: 1; }
.sp-ev li.mark .ic { color: var(--c-p2); border-color: var(--c-p2); }
.sp-ev li.boot .ic { color: var(--c-info); }
.sp-ev .tx { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.sp-ev .tx b { font-weight: 500; font-size: 13px; }
.sp-ev .tx small { font-size: 11.5px; }
.sp-ev .tm { font-size: 11.5px; text-align: right; display: flex; flex-direction: column; color: var(--c-ink); }
.sp-ev .tm small { color: var(--c-muted); font-family: var(--rs-font); }
</style>
