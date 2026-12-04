<template>
  <div class="hmi dev-set" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · commands will be refused while the seeker is unreachable</span>
    <div class="lbl">Listen to</div>
    <div class="seg" role="group" aria-label="Radio mode" style="margin: 6px 0 4px">
      <button v-for="o in radios" :key="o[0]" type="button" :aria-pressed="String(radio === o[0])" @click="dev({ cmd: 'radio', mode: o[0] })">{{ o[1] }}</button>
    </div>
    <div class="note">The ESP32 has one 2.4 GHz radio: "Both" shares its time between Wi-Fi and BLE.</div>
    <div class="sl"><span>Count as nearby above</span><b>{{ th }} dBm</b></div>
    <input type="range" min="-100" max="-50" step="1" v-model.number="th" aria-label="Nearby threshold" @change="dev({ cmd: 'threshold', dbm: th })" />
    <div class="line">
      <span class="l"><b>Buzzer</b><small>guidance beeps (alarms always sound)</small></span>
      <button type="button" class="sw" :aria-pressed="String(!muted)" :aria-label="muted ? 'Buzzer muted' : 'Buzzer on'" @click="dev({ cmd: 'mute', on: !muted })"></button>
    </div>
    <div class="lbl" style="margin-top: 14px">Message on the LCD (16 characters)</div>
    <div class="row" style="margin-top: 6px; flex-wrap: nowrap">
      <input v-model="lcd" type="text" class="field" maxlength="16" placeholder="Team 2 on site" style="flex: 1; min-width: 0" aria-label="LCD message" @keyup.enter="sendLcd" />
      <button type="button" class="btn primary" :disabled="!lcd.trim()" @click="sendLcd">Send</button>
    </div>
    <div class="lbl" style="margin-top: 14px">Track a phone</div>
    <div class="row" style="margin-top: 6px">
      <select v-model="pick" class="field" aria-label="Phone to track">
        <option value="best">Strongest</option>
        <option v-for="d in phones" :key="d.id" :value="d.id">Phone {{ d.id }} · {{ d.rssi }} dBm</option>
      </select>
      <button type="button" class="btn" @click="dev({ cmd: 'track', id: pick })">Track</button>
      <button type="button" class="btn" @click="dev({ cmd: 'stop' })">Stop</button>
    </div>
    <div class="row" style="margin-top: 14px">
      <button type="button" class="btn sm" @click="dev({ cmd: 'ping' })">Ping</button>
      <button type="button" class="btn sm" @click="dev({ cmd: 'beep' })">Test buzzer</button>
      <button type="button" class="btn sm ok" @click="dev({ cmd: 'mark' })">Mark find</button>
    </div>
    <div class="note" style="margin-top: 10px">Controls follow the device's real state (from <span class="mono">telemetry/status</span>), not the last click. Every command is checked by the gateway and answered on <span class="mono">GUID/ack</span>.</div>
  </div>
</template>

<script>
export default {
  data() {
    return { th: -85, lcd: '', pick: 'best', radios: [['shared', 'Both'], ['wifi', 'Wi-Fi'], ['ble', 'BLE']] };
  },
  computed: {
    P() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload && this.msg.payload.r !== undefined ? this.msg.payload : null;
    },
    stale() {
      return !!(this.P && this.P.stale);
    },
    st() {
      return this.P && this.P.r ? this.P.r.st : null;
    },
    radio() {
      return this.st ? this.st.radio : 'shared';
    },
    muted() {
      return !!(this.st && this.st.muted);
    },
    phones() {
      return (this.P && this.P.r && this.P.r.devices) || [];
    },
  },
  watch: {
    msg() {
      const a = document.activeElement;
      if (this.st && !(a && a.type === 'range')) this.th = this.st.threshold;
    },
  },
  methods: {
    dev(c) {
      this.send({ topic: 'ui', payload: { do: 'device', c } });
    },
    sendLcd() {
      if (this.lcd.trim()) {
        this.dev({ cmd: 'lcd', text: this.lcd });
        this.lcd = '';
      }
    },
  },
};
</script>

<style>
.dev-set .sl { display: flex; justify-content: space-between; font-size: 13px; color: var(--c-muted); margin-top: 14px; }
.dev-set .sl b { color: var(--c-ink); font-weight: 500; font-family: var(--rs-mono); font-size: 12.5px; }
.dev-set .line { display: flex; align-items: center; gap: 14px; padding: 12px 0; border-top: 1px solid var(--c-line); border-bottom: 1px solid var(--c-line); margin-top: 12px; }
.dev-set .l { flex: 1; display: flex; flex-direction: column; }
.dev-set .l b { font-weight: 500; }
.dev-set .l small { font-size: 12px; }
.dev-set select.field { flex: 1; min-width: 0; }
</style>
