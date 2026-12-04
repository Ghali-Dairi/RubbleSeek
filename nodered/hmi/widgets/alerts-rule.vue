<template>
  <div class="hmi al-rule" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · {{ P.link.reason || 'no data' }}</span>
    <div v-if="!R" class="muted">Waiting for Node-RED…</div>
    <template v-else>
      <div class="line">
        <span class="l"><b>Send alerts automatically</b><small>strong for the hold time → <span class="mono">ALERT &lt;id&gt;</span> to the seeker (alarm + LCD)</small></span>
        <button type="button" class="sw" :aria-pressed="String(R.on)" :aria-label="'Victim rule ' + (R.on ? 'on' : 'off')" @click="ui({ do: 'rule', rule: { on: !R.on } })"></button>
      </div>
      <div class="sl"><span>Alert when stronger than</span><b>{{ lv }} dBm</b></div>
      <input type="range" min="-90" max="-45" step="1" v-model.number="lv" aria-label="Alert level" @change="ui({ do: 'rule', rule: { level: lv } })" />
      <div class="sl"><span>For at least</span><b>{{ hd }} s</b></div>
      <input type="range" min="5" max="120" step="5" v-model.number="hd" aria-label="Hold time" @change="ui({ do: 'rule', rule: { hold: hd } })" />
      <div class="lbl" style="margin: 16px 0 6px">Phones in the alert band now</div>
      <div v-if="!holding.length" class="muted" style="font-size: 12.5px">None: no phone at {{ R.level }} dBm or stronger (hysteresis 5 dB).</div>
      <div v-for="d in holding" :key="d.id" class="hold">
        <span class="disc mono">{{ d.id }}</span>
        <span class="hb"><i :class="{ done: d.done }" :style="{ width: (d.done ? 100 : Math.min(100, d.seen / R.hold * 100)) + '%' }"></i></span>
        <span class="mono hv">{{ d.done ? 'alert sent' : Math.round(d.seen) + ' / ' + R.hold + ' s' }}</span>
        <span class="mono hr">{{ d.rssi }} dBm</span>
      </div>
      <div class="row" style="margin-top: 14px">
        <button type="button" class="btn" @click="ui({ do: 'rearm' })">Re-arm alerts</button>
        <span class="muted" style="font-size: 12px">{{ R.done.length ? 'alert sent for ' + R.done.join(', ') : 'all phones armed' }}</span>
      </div>
      <div class="note" style="margin-top: 10px">A phone that stays strong for the hold time is probably a person who is not moving. 5 dB of hysteresis keeps the rule from firing again and again. A reboot of the seeker re-arms the rule (letters restart from A).</div>
    </template>
  </div>
</template>

<script>
export default {
  data() {
    return { lv: -70, hd: 20 };
  },
  computed: {
    P() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload && this.msg.payload.r !== undefined ? this.msg.payload : null;
    },
    stale() {
      return !!(this.P && this.P.stale);
    },
    R() {
      return this.P && this.P.r ? this.P.r.rule : null;
    },
    holding() {
      return ((this.P && this.P.r && this.P.r.devices) || []).filter((d) => !d.team && (d.seen !== null || d.done));
    },
  },
  watch: {
    msg() {
      const a = document.activeElement;
      if (this.R && !(a && a.type === 'range')) {
        this.lv = this.R.level;
        this.hd = this.R.hold;
      }
    },
  },
  methods: {
    ui(p) {
      this.send({ topic: 'ui', payload: p });
    },
  },
};
</script>

<style>
.al-rule .line { display: flex; align-items: center; gap: 14px; padding-bottom: 12px; border-bottom: 1px solid var(--c-line); margin-bottom: 10px; }
.al-rule .l { flex: 1; display: flex; flex-direction: column; gap: 2px; }
.al-rule .l b { font-weight: 500; }
.al-rule .l small { font-size: 12px; }
.al-rule .sl { display: flex; justify-content: space-between; font-size: 13px; color: var(--c-muted); margin-top: 8px; }
.al-rule .sl b { color: var(--c-ink); font-weight: 500; font-family: var(--rs-mono); font-size: 12.5px; }
.al-rule .hold { display: grid; grid-template-columns: 30px 1fr 82px 70px; gap: 10px; align-items: center; padding: 5px 0; font-size: 12.5px; }
.al-rule .disc { width: 28px; height: 28px; border-radius: 50%; border: 1px solid var(--c-line-2); display: grid; place-items: center; font-weight: 600; }
.al-rule .hb { height: 10px; border-radius: 5px; border: 1px solid var(--c-line); overflow: hidden; display: block; }
.al-rule .hb i { display: block; height: 100%; background: repeating-linear-gradient(45deg, color-mix(in srgb, var(--c-p2) 85%, transparent) 0 2px, transparent 2px 6px); transition: width .8s linear; }
.al-rule .hb i.done { background: var(--c-p1); }
.al-rule .hv, .al-rule .hr { text-align: right; color: var(--c-muted); }
</style>
