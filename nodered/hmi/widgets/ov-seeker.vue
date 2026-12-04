<template>
  <div class="hmi ov-seeker" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · {{ P.link.reason || 'no data' }}</span>
    <div v-if="!st" class="empty"><b>Waiting for the seeker</b><span>Start <span class="mono">tools/run_course.sh</span> (simulated) or plug the ESP32.</span></div>
    <template v-else>
      <div class="top">
        <div>
          <div class="lbl">Mode</div>
          <div class="mode">{{ st.state === 'track' ? 'Tracking ' + st.target : 'Scanning' }}</div>
        </div>
        <span class="spacer"></span>
        <span class="tag" :class="P.link.live ? 'ok' : 'off'">{{ P.link.live ? 'live' : 'no data' }}</span>
      </div>
      <div class="kv">
        <span>Listening to</span><span>{{ { shared: 'Wi-Fi + BLE', wifi: 'Wi-Fi only', ble: 'BLE only' }[st.radio] || st.radio }}</span>
        <span>Nearby above</span><span>{{ st.threshold }} dBm</span>
        <span>Buzzer</span><span>{{ st.muted ? 'muted' : 'on' }}</span>
        <span>Wi-Fi probes</span><span>{{ st.wifiProbes }}</span>
        <span>BLE adverts</span><span>{{ st.bleAdverts }}</span>
        <span>Find My beacons</span><span>{{ st.findMy }}</span>
        <span>Raw addresses → phones</span><span>{{ st.naiveAddrs }} → {{ st.devices }}</span>
        <span>Uptime</span><span>{{ up(st.uptime) }}</span>
        <span>Firmware</span><span>{{ r.fw || '—' }}</span>
        <span>Round trip (ping)</span><span>{{ r.field && r.field.rtt !== null ? r.field.rtt + ' ms' : '—' }}</span>
      </div>
      <div class="lbl" style="margin-top: 14px">Last event</div>
      <div class="ev">{{ lastEvent }}</div>
      <div class="row" style="margin-top: 12px">
        <button type="button" class="btn sm" @click="dev({ cmd: 'ping' })">Ping</button>
        <button type="button" class="btn sm" @click="dev({ cmd: 'beep' })">Test buzzer</button>
        <span class="spacer"></span>
        <button type="button" class="btn sm" @click="go('/devices')">Settings ↗</button>
      </div>
    </template>
  </div>
</template>

<script>
export default {
  computed: {
    P() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload && this.msg.payload.r !== undefined ? this.msg.payload : null;
    },
    r() {
      return (this.P && this.P.r) || {};
    },
    st() {
      return this.r.st || null;
    },
    stale() {
      return !!(this.P && this.P.stale);
    },
    lastEvent() {
      const e = (this.r.events || [])[0];
      if (!e) return '—';
      const name = { mark: 'Spot ' + e.spot + ' marked', track: 'Tracking phone ' + e.id, stop: 'Tracking stopped', boot: 'Seeker started (' + (e.fw || '') + ')', button: 'Button ' + (e.press || '') }[e.event] || e.event;
      return name + ' · ' + (e.ago < 60 ? e.ago + ' s ago' : Math.floor(e.ago / 60) + ' min ago');
    },
  },
  methods: {
    dev(c) {
      this.send({ topic: 'ui', payload: { do: 'device', c } });
    },
    up(s) {
      return s < 60 ? s + ' s' : s < 3600 ? Math.floor(s / 60) + ' min ' + (s % 60) + ' s' : Math.floor(s / 3600) + ' h ' + Math.floor((s % 3600) / 60) + ' min';
    },
    go(path) {
      try {
        if (this.$router) return void this.$router.push('/dashboard' + path);
      } catch (e) {
        /* full navigation below */
      }
      window.location.assign('/dashboard' + path);
    },
  },
};
</script>

<style>
.ov-seeker .top { display: flex; align-items: flex-end; gap: 10px; margin-bottom: 14px; }
.ov-seeker .mode { font-size: 30px; font-weight: 300; letter-spacing: -.02em; line-height: 1.1; }
.ov-seeker .ev { font-size: 13px; margin-top: 4px; }
</style>
