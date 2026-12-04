<template>
  <div class="hmi dev-phones" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · {{ P.link.reason || 'no data' }}</span>
    <div v-if="!phones.length" class="empty"><b>No phone heard yet</b><span>Phones are listed strongest first, every 3 s.</span></div>
    <div v-else class="scroll-x">
      <table class="tbl">
        <thead><tr><th>Phone</th><th>Signal</th><th class="hide-s">Last 60 s</th><th>Distance</th><th class="hide-m">Merged</th><th>Victim rule</th><th></th></tr></thead>
        <tbody>
          <tr v-for="d in phones" :key="d.id" :class="{ trk: d.tracked }">
            <td class="nw"><span class="pc"><span class="disc mono" :class="discCls(d)">{{ d.id }}</span><span class="pn"><b>Phone {{ d.id }}</b><small>{{ d.src === 'WB' ? 'Wi-Fi + BLE' : d.src === 'W' ? 'Wi-Fi' : 'BLE' }}{{ d.findMy ? ' · Find My' : '' }}</small></span></span></td>
            <td class="nw"><b class="mono">{{ d.rssi }} dBm</b><span class="bar"><i :style="{ width: Math.max(3, Math.min(100, (d.rssi + 100) / 60 * 100)) + '%' }"></i></span><small class="faint sm">heard {{ d.age }} s ago</small></td>
            <td class="hide-s"><svg width="90" height="26" viewBox="0 0 96 26" preserveAspectRatio="none" aria-hidden="true"><polyline :points="spark(d.hist)" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"></polyline></svg></td>
            <td class="nw mono">{{ d.dist[0].toFixed(1) }}–{{ d.dist[1].toFixed(1) }} m<div class="faint sm">open air {{ d.dist0[0].toFixed(1) }}–{{ d.dist0[1].toFixed(1) }}</div></td>
            <td class="hide-m mono">{{ d.addrs }} addr.</td>
            <td class="nw">
              <span v-if="d.team" class="tag info">team</span>
              <span v-else-if="d.done" class="tag p1">alert sent</span>
              <span v-else-if="d.seen !== null" class="hold"><i :style="{ width: Math.min(100, d.seen / hold * 100) + '%' }"></i><small>{{ Math.round(d.seen) }} / {{ hold }} s</small></span>
              <span v-else class="faint sm">below {{ level }} dBm</span>
            </td>
            <td class="nw acts">
              <button type="button" class="btn sm" :class="d.tracked ? 'accent' : ''" @click="dev({ cmd: 'track', id: d.id })">{{ d.tracked ? 'Tracking' : 'Track' }}</button>
              <button type="button" class="btn sm" :class="{ on: d.team }" :aria-pressed="String(d.team)" @click="ui({ do: 'teamToggle', id: d.id })">Team</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="note" style="margin-top: 8px">Randomised MAC addresses are merged into one phone by fingerprint (RQ3). Distances are ranges, corrected for the debris (n = 2 … 3.5); only metadata is read, never content.</div>
  </div>
</template>

<script>
export default {
  computed: {
    P() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload && this.msg.payload.r !== undefined ? this.msg.payload : null;
    },
    stale() {
      return !!(this.P && this.P.stale);
    },
    phones() {
      return (this.P && this.P.r && this.P.r.devices) || [];
    },
    hold() {
      return this.P && this.P.r ? this.P.r.rule.hold : 20;
    },
    level() {
      return this.P && this.P.r ? this.P.r.rule.level : -70;
    },
  },
  methods: {
    ui(p) {
      this.send({ topic: 'ui', payload: p });
    },
    dev(c) {
      this.ui({ do: 'device', c });
    },
    discCls(d) {
      return d.tracked ? 'a' : d.done && !d.team ? 'c' : d.team ? 't' : '';
    },
    spark(h) {
      if (!h || h.length < 2) return '';
      return h.map((r, i) => ((i * 96) / (h.length - 1)).toFixed(1) + ',' + (2 + ((-40 - r) / 60) * 22).toFixed(1)).join(' ');
    },
  },
};
</script>

<style>
.dev-phones .disc { width: 30px; height: 30px; border-radius: 50%; border: 1px solid var(--c-line-2); display: inline-grid; place-items: center; font-weight: 600; }
.dev-phones .disc.a { background: var(--rs-amber); border-color: var(--rs-amber); color: #17120a; }
.dev-phones .disc.c { background: var(--c-p1); border-color: var(--c-p1); color: #fff; }
.dev-phones .disc.t { border-color: var(--c-info); color: var(--c-info); }
.dev-phones tr.trk { background: color-mix(in srgb, var(--rs-amber) 6%, transparent); }
.dev-phones .nw { white-space: nowrap; }
.dev-phones .sm { font-size: 11px; }
.dev-phones svg { color: var(--c-muted); display: block; }
.dev-phones .bar { display: block; width: 90px; height: 4px; border-radius: 2px; background: var(--c-line); margin-top: 5px; overflow: hidden; }
.dev-phones .bar i { display: block; height: 100%; background: var(--c-ink); opacity: .7; }
.dev-phones .hold { display: inline-flex; flex-direction: column; gap: 3px; width: 78px; }
.dev-phones .hold i { display: block; height: 6px; border-radius: 3px; background: repeating-linear-gradient(45deg, var(--c-p2) 0 2px, transparent 2px 5px); border: 1px solid color-mix(in srgb, var(--c-p2) 60%, transparent); }
.dev-phones .hold small { font-size: 11px; }
.dev-phones .acts .btn { margin-left: 4px; }
.dev-phones .pc { display: inline-flex; align-items: center; gap: 10px; }
.dev-phones .pn { display: flex; flex-direction: column; }
.dev-phones .pn b { font-weight: 500; font-size: 13px; }
.dev-phones .pn small { font-size: 11.5px; }
.dev-phones td .sm { display: block; }
.dev-phones td { padding: 9px 8px !important; }
@media (max-width: 1280px) { .dev-phones .hide-m { display: none; } }
@media (max-width: 700px) { .dev-phones .hide-s { display: none; } }
</style>
