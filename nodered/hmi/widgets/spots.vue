<template>
  <div class="hmi spots" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · {{ P.link.reason || 'no data' }} · spots are kept in Node-RED</span>
    <div class="row bar">
      <span class="cnt d">dig here <b>{{ n[0] }}</b></span>
      <span class="cnt t">team on site <b>{{ n[1] }}</b></span>
      <span class="cnt f">person found <b>{{ n[2] }}</b></span>
      <span class="spacer"></span>
      <button type="button" class="btn ok" @click="dev({ cmd: 'mark' })">Mark find here</button>
      <button v-if="clearAsk" type="button" class="btn danger" @click="ui({ do: 'clearSpots' }); clearAsk = false">Confirm: clear {{ spots.length }} spots</button>
      <button v-else type="button" class="btn" :disabled="!spots.length" @click="clearAsk = true">Clear all</button>
    </div>
    <div v-if="!spots.length" class="empty"><b>No spot marked yet</b><span>While tracking, a short press on the seeker's MARK button (or "Mark find here") records the spot: phone, signal, phones nearby.</span></div>
    <div class="grid">
      <section v-for="s in spots" :key="s.spot" class="sc" :class="'s' + s.status">
        <div class="sh">
          <span class="num">{{ String(s.spot).padStart(2, '0') }}</span>
          <div class="sm">
            <b>Spot {{ s.spot }} · phone {{ s.id || '–' }}</b>
            <small>marked {{ clock(s.t) }} · {{ ago(s.ago) }}</small>
          </div>
          <span class="spacer"></span>
          <span class="tag" :class="['p2', 'info', 'ok'][s.status]">{{ words[s.status] }}</span>
        </div>
        <div class="facts">
          <div><span>Signal at the spot</span><b class="mono">{{ s.rssi }} dBm</b></div>
          <div><span>Phones nearby</span><b class="mono">{{ s.phones }}</b></div>
          <div><span>Distance then</span><b class="mono">{{ dist(s.rssi) }}</b></div>
        </div>
        <ol class="steps" aria-label="Spot status">
          <li v-for="(w, i) in words" :key="i" :class="{ done: s.status >= i, cur: s.status === i }">
            <button type="button" :aria-pressed="String(s.status === i)" @click="ui({ do: 'spot', spot: s.spot, status: i })">
              <i>{{ i + 1 }}</i><span>{{ w }}</span><small>{{ s.st && s.st[i] ? clock(s.st[i]) : '—' }}</small>
            </button>
          </li>
        </ol>
      </section>
    </div>
    <div class="note" style="margin-top: 10px">In the full system each spot also goes to the command post over LoRa (FindPacket with GPS, status 0 dig here · 1 team on site · 2 person found). Here the status is set at the base and logged.</div>
  </div>
</template>

<script>
export default {
  data() {
    return { words: ['Dig here', 'Team on site', 'Person found'], clearAsk: false };
  },
  computed: {
    P() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload && this.msg.payload.r !== undefined ? this.msg.payload : null;
    },
    stale() {
      return !!(this.P && this.P.stale);
    },
    spots() {
      return (this.P && this.P.r && this.P.r.spots) || [];
    },
    n() {
      return [0, 1, 2].map((k) => this.spots.filter((s) => s.status === k).length);
    },
  },
  methods: {
    ui(p) {
      this.send({ topic: 'ui', payload: p });
    },
    dev(c) {
      this.ui({ do: 'device', c });
    },
    clock(t) {
      return new Date(t).toLocaleTimeString([], { hour12: false });
    },
    ago(s) {
      return s < 60 ? s + ' s ago' : s < 3600 ? Math.floor(s / 60) + ' min ago' : Math.floor(s / 3600) + ' h ago';
    },
    dist(r) {
      const L = this.P && this.P.r && this.P.r.field ? this.P.r.field.L24 : 0;
      const loss = -50 - L - r;
      const a = Math.max(0.1, Math.pow(10, loss / 35)), b = Math.min(99, Math.max(a, Math.pow(10, loss / 20)));
      return a.toFixed(1) + '–' + b.toFixed(1) + ' m';
    },
  },
};
</script>

<style>
.spots .bar { margin-bottom: 14px; row-gap: 10px; }
.spots .cnt { font-size: 12px; border: 1px solid var(--c-line-2); border-radius: 999px; padding: 5px 11px; color: var(--c-muted); }
.spots .cnt b { color: var(--c-ink); margin-left: 4px; }
.spots .cnt.d { color: var(--c-p2); border-color: color-mix(in srgb, var(--c-p2) 45%, transparent); }
.spots .cnt.t { color: var(--c-info); border-color: color-mix(in srgb, var(--c-info) 45%, transparent); }
.spots .cnt.f { color: var(--c-ok); border-color: color-mix(in srgb, var(--c-ok) 45%, transparent); }
.spots .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(340px, 1fr)); gap: 14px; }
.spots .sc { background: var(--c-raised); border: 1px solid var(--c-line); border-left: 5px solid var(--c-p2); border-radius: 20px; padding: 16px 18px; }
.spots .sc.s1 { border-left-color: var(--c-info); }
.spots .sc.s2 { border-left-color: var(--c-ok); background: color-mix(in srgb, var(--c-ok) 5%, var(--c-raised)); }
.spots .sh { display: flex; align-items: center; gap: 12px; }
.spots .num { font-size: 40px; font-weight: 300; letter-spacing: -.03em; line-height: 1; font-family: var(--rs-font); }
.spots .sm { display: flex; flex-direction: column; }
.spots .sm b { font-weight: 600; }
.spots .sm small { font-size: 12px; }
.spots .facts { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; margin: 14px 0; }
.spots .facts div { display: flex; flex-direction: column; gap: 2px; font-size: 11.5px; color: var(--c-muted); }
.spots .facts b { color: var(--c-ink); font-size: 14px; font-weight: 500; }
.spots .steps { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; }
.spots .steps button { appearance: none; width: 100%; min-height: 64px; display: flex; flex-direction: column; align-items: flex-start; gap: 2px; padding: 8px 10px; border-radius: 14px; border: 1px solid var(--c-line-2); background: transparent; color: var(--c-muted); font: inherit; font-size: 12px; text-align: left; cursor: pointer; }
.spots .steps i { font-style: normal; width: 20px; height: 20px; border-radius: 50%; border: 1px solid currentColor; display: grid; place-items: center; font-size: 11px; font-weight: 700; }
.spots .steps span { font-weight: 600; color: var(--c-ink); }
.spots .steps small { font-family: var(--rs-mono); font-size: 10.5px; }
.spots .steps li.done button { border-color: var(--c-ink); }
.spots .s0 .steps li.cur button { background: color-mix(in srgb, var(--c-p2) 14%, transparent); border-color: var(--c-p2); color: var(--c-p2); }
.spots .s1 .steps li.cur button { background: color-mix(in srgb, var(--c-info) 14%, transparent); border-color: var(--c-info); color: var(--c-info); }
.spots .s2 .steps li.cur button { background: color-mix(in srgb, var(--c-ok) 14%, transparent); border-color: var(--c-ok); color: var(--c-ok); }
@media (max-width: 480px) { .spots .grid { grid-template-columns: 1fr; } }
</style>
