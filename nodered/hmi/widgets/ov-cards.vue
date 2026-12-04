<template>
  <div class="hmi ov-cards" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · {{ P.link.reason || 'no data' }}</span>
    <div class="grid">
      <section v-for="k in cards" :key="k.key" class="kc" :class="k.cls" role="group" :aria-label="k.title">
        <div class="kh">
          <span class="chipi"><v-icon :icon="k.icon" size="18"></v-icon></span>
          <span class="kt">{{ k.title }}</span>
          <span class="spacer"></span>
          <span v-if="k.tag" class="tag" :class="[k.tag.cls, { blink: k.tag.blink }]">{{ k.tag.text }}</span>
        </div>
        <div class="kvl"><span class="num-xl" :class="k.vcls">{{ k.v }}</span><span class="ku">{{ k.u }}</span></div>
        <div class="ks">{{ k.sub }}</div>
      </section>
    </div>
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
    cards() {
      const P = this.P;
      const r = P && P.r;
      const st = r && r.st;
      const a = P ? P.a : null;
      const pad = (n) => (n === null || n === undefined ? '—' : String(n).padStart(2, '0'));
      const spots = (r && r.spots) || [];
      const found = spots.filter((s) => s.status === 2).length;
      const onSite = spots.filter((s) => s.status === 1).length;
      const act = a ? a.counts.p1 + a.counts.p2 : 0;
      const best = st && st.best;
      const dist = r && r.bestDist;
      return [
        { key: 'near', title: 'Phones nearby', icon: 'mdi-cellphone-wireless', v: st ? pad(st.phonesNearby) : '—', u: st ? '/ ' + pad(st.devices) + ' heard' : '',
          sub: st ? 'stronger than ' + st.threshold + ' dBm · ' + st.naiveAddrs + ' raw addresses merged into ' + st.devices + ' phones' : 'waiting for the seeker',
          tag: st ? { cls: 'plain', text: { shared: 'Wi-Fi + BLE', wifi: 'Wi-Fi only', ble: 'BLE only' }[st.radio] || st.radio } : null },
        { key: 'best', title: 'Strongest signal', icon: 'mdi-signal', v: best ? best.rssi : '—', u: best ? 'dBm' : '',
          sub: best ? 'Phone ' + best.id + ' · ' + dist[0].toFixed(1) + '–' + dist[1].toFixed(1) + ' m (debris-corrected)' : 'nothing heard',
          tag: best && r.rule && r.rule.team.indexOf(best.id) >= 0 ? { cls: 'info', text: 'team' } : best && best.rssi >= r.rule.level ? { cls: 'p2', text: 'alert band' } : null,
          vcls: best && best.rssi >= r.rule.level && r.rule.team.indexOf(best.id) < 0 ? 'warn' : '' },
        { key: 'alm', title: 'Active alerts', icon: 'mdi-alarm-light-outline', v: a ? pad(act) : '—', u: a ? '/ ' + a.counts.unack + ' unack' : '',
          sub: a ? a.counts.p1 + ' priority 1 · ' + a.counts.p2 + ' priority 2' + (a.top ? ' · top: ' + a.top.title.toLowerCase() : '') : '—',
          tag: a && a.counts.unackP1 ? { cls: 'p1', text: 'P1', blink: true } : a && a.counts.unackP2 ? { cls: 'p2', text: 'P2', blink: true } : a && act ? { cls: 'plain', text: 'acknowledged' } : null,
          vcls: a && a.counts.p1 ? 'crit' : a && a.counts.p2 ? 'warn' : '' },
        { key: 'spots', title: 'Spots · people found', icon: 'mdi-map-marker-radius-outline', v: pad(spots.length), u: '/ ' + pad(found) + ' found',
          sub: spots.length ? (spots.length - found - onSite) + ' dig here · ' + onSite + ' team on site · ' + found + ' person found' : 'press MARK on the seeker to mark a find',
          tag: found ? { cls: 'ok', text: found + ' found' } : null, vcls: found ? 'ok' : '' },
      ];
    },
  },
};
</script>

<style>
.ov-cards .grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; }
.ov-cards .kc { background: var(--c-panel); border: 1px solid var(--c-line); border-radius: var(--rs-radius); padding: 18px 20px 18px; min-width: 0; }
.ov-cards .kh { display: flex; align-items: center; gap: 12px; margin-bottom: 18px; }
.ov-cards .kt { font-size: 14.5px; font-weight: 500; color: var(--c-ink); white-space: nowrap; }
.ov-cards .kvl { display: flex; align-items: baseline; gap: 8px; flex-wrap: wrap; }
.ov-cards .ku { font-size: 15px; color: var(--c-muted); }
.ov-cards .num-xl.warn { color: var(--c-p2); }
.ov-cards .num-xl.crit { color: var(--c-p1); }
.ov-cards .num-xl.ok { color: var(--c-ok); }
.ov-cards .ks { margin-top: 8px; font-size: 12px; color: var(--c-muted); line-height: 1.4; min-height: 34px; }
@media (max-width: 1180px) { .ov-cards .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .ov-cards .grid { grid-template-columns: 1fr; gap: 12px; } .ov-cards .kh { margin-bottom: 10px; } .ov-cards .num-xl { font-size: 44px; } }
</style>
