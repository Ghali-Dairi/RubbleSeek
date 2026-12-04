<template>
  <div class="hmi ov-hero" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · {{ P.link.reason || 'no data' }}</span>
    <div class="hh">
      <span class="chip"><v-icon icon="mdi-gauge" size="18"></v-icon></span>
      <span class="t">Live readings</span>
      <span class="pills" role="group" aria-label="Choose the readings">
        <button v-for="f in filters" :key="f.id" type="button" :class="{ on: view === f.id }" :aria-pressed="String(view === f.id)" @click="filter = f.id">{{ f.label }}</button>
      </span>
      <span class="spacer"></span>
      <span class="state" :class="trend.cls"><small>{{ trend.sub }}</small>{{ trend.text }}</span>
    </div>
    <div class="dials">
      <div v-for="d in dials" :key="d.key" class="dial" :class="'st-' + d.st">
        <div class="dv">{{ d.text }}<small v-if="d.text !== '—'">{{ d.unit }}</small></div>
        <svg viewBox="0 0 120 120" class="dsvg" role="img" :aria-label="d.label + ': ' + d.text + ' ' + d.unit + ', ' + d.word">
          <defs>
            <pattern id="rs-hatch-d" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="5" height="5" fill="#0d1112"></rect>
              <line x1="0" y1="0" x2="0" y2="5" stroke="#1b2326" stroke-width="2"></line>
            </pattern>
          </defs>
          <circle cx="60" cy="60" r="49" fill="none" stroke="#3a464b" stroke-width="1" stroke-dasharray="1 4"></circle>
          <line v-for="a in ticks" :key="a" :x1="60 + 53 * Math.sin(a)" :y1="60 - 53 * Math.cos(a)" :x2="60 + 58 * Math.sin(a)" :y2="60 - 58 * Math.cos(a)" stroke="#55646a" stroke-width="1.4"></line>
          <circle cx="60" cy="60" r="41" fill="url(#rs-hatch-d)"></circle>
          <path v-if="d.lim !== null" :d="limLine(d.lim)" stroke="#ff6a3d" stroke-width="1.6" stroke-dasharray="2 2"></path>
          <path :d="wedge(d.frac)" :fill="d.color"></path>
          <line x1="60" y1="4" x2="60" y2="60" stroke="#c8d0d3" stroke-width="1" stroke-dasharray="2 2"></line>
          <circle cx="60" cy="60" r="3.2" fill="#eef2f3"></circle>
        </svg>
        <div class="dl">{{ d.label }} <span class="ds">· {{ d.word }}</span></div>
        <div class="src" :class="chip(d.key).cls">{{ chip(d.key).text }}</div>
      </div>
    </div>
  </div>
</template>

<script>
export default {
  data() {
    return {
      filter: null,
      filters: [
        { id: 'track', label: 'Tracking' },
        { id: 'search', label: 'Search' },
      ],
      ticks: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (i * Math.PI) / 4),
    };
  },
  computed: {
    P() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload && this.msg.payload.r !== undefined ? this.msg.payload : null;
    },
    r() {
      return this.P && this.P.r;
    },
    view() {
      // follows the seeker (tracking dials while a phone is tracked) until the operator picks a set
      return this.filter || (this.r && this.r.track ? 'track' : 'search');
    },
    stale() {
      return !!(this.P && this.P.stale);
    },
    src() {
      const m = this.P && this.P.link.mode;
      if (!this.r || !this.r.st) return { cls: 'none', text: 'no data' };
      return m === 'simulated' ? { cls: 'sim', text: 'simulated' } : m === 'live' ? { cls: 'phys', text: 'live seeker' } : { cls: 'none', text: m || 'unknown' };
    },
    trend() {
      const r = this.r;
      const t = r && r.track;
      if (!r || !r.st) return { cls: '', text: '—', sub: 'seeker' };
      if (!t) return { cls: '', text: 'SCANNING', sub: (r.st.devices || 0) + ' phones heard' };
      if (t.lost) return { cls: 'lost', text: 'LOST', sub: 'phone ' + t.id };
      return { cls: t.trend, text: t.trend === 'hotter' ? 'HOTTER ▲' : t.trend === 'colder' ? 'COLDER ▼' : 'STEADY', sub: 'tracking phone ' + t.id };
    },
    dials() {
      const r = this.r;
      const st = r && r.st;
      const t = r && r.track && !r.track.lost ? r.track : null;
      const f = r && r.field;
      const muted = st && st.muted;
      const level = r && r.rule ? r.rule.level : -70;
      const DIM = '#5d6b71';
      const D = (key, label, unit, v, d, min, max, st2, word, color, lim) => ({ key, label, unit, v, d, min, max, st: st2, word, color, lim: lim === undefined ? null : lim });
      const all = {
        prox: t ? D('prox', 'Proximity', '%', t.level, 0, 0, 100, t.level > 75 ? 'crit' : 'norm', t.level > 75 ? 'very close' : t.level > 45 ? 'close' : 'far', t.level > 75 ? '#ff6a3d' : '#ffb020')
          : D('prox', 'Proximity', '%', null, 0, 0, 100, 'off', 'not tracking', DIM),
        rssi: t ? D('rssi', 'Smoothed RSSI', 'dBm', t.rssi, 0, -100, -35, t.rssi >= level ? 'warn' : 'norm', t.rssi >= level ? 'in alert band' : 'Kalman filtered', t.rssi >= level ? '#ff6a3d' : '#ffb020', (level + 100) / 65)
          : D('rssi', 'Smoothed RSSI', 'dBm', null, 0, -100, -35, 'off', 'not tracking', DIM),
        buzz: t ? D('buzz', 'Buzzer pitch', 'Hz', muted ? null : 400 + 16 * t.level, 0, 400, 2000, muted ? 'off' : 'norm', muted ? 'muted' : 'beep every ' + (900 - 7 * t.level) + ' ms', '#eef2f3')
          : D('buzz', 'Buzzer pitch', 'Hz', null, 0, 400, 2000, 'off', muted ? 'muted' : 'silent', DIM),
        margin: f ? D('margin', 'LoRa link margin', 'dB', f.margin, 1, -20, 40, f.margin < 10 ? 'warn' : 'norm', f.margin < 0 ? 'link lost' : f.margin < 10 ? 'below 10 dB' : 'SF' + f.sfUsed + ' · ' + f.cpDist + ' m', f.margin < 10 ? '#ffb020' : '#eef2f3', 30 / 60)
          : D('margin', 'LoRa link margin', 'dB', null, 1, -20, 40, 'off', 'no data', DIM),
        near: st ? D('near', 'Phones nearby', '', st.phonesNearby, 0, 0, 10, 'norm', 'of ' + st.devices + ' heard', '#eef2f3') : D('near', 'Phones nearby', '', null, 0, 0, 10, 'off', 'no data', DIM),
        best: st && st.best ? D('best', 'Strongest', 'dBm', st.best.rssi, 0, -100, -35, st.best.rssi >= level ? 'warn' : 'norm', 'phone ' + st.best.id, st.best.rssi >= level ? '#ffb020' : '#eef2f3', (level + 100) / 65)
          : D('best', 'Strongest', 'dBm', null, 0, -100, -35, 'off', 'nothing heard', DIM),
        loss: f ? D('loss', 'Debris loss', 'dB', f.L24, 1, 0, 60, f.L24 > 30 ? 'warn' : 'norm', f.matName.toLowerCase() + ' ' + f.depth + ' cm', f.L24 > 30 ? '#ffb020' : '#eef2f3') : D('loss', 'Debris loss', 'dB', null, 1, 0, 60, 'off', 'no data', DIM),
        reach: f ? D('reach', 'Wi-Fi reach', 'm', Math.round(f.radios[0].reach), 0, 0, 120, f.radios[0].reach < 5 ? 'warn' : 'norm', 'through this debris', f.radios[0].reach < 5 ? '#ffb020' : '#eef2f3') : D('reach', 'Wi-Fi reach', 'm', null, 0, 0, 120, 'off', 'no data', DIM),
      };
      // live seeker (course firmware): no LoRa radio on this board, so the 4th tracking dial is the real strongest signal
      const live = this.P && this.P.link.mode === 'live';
      const pick = this.view === 'track' ? ['prox', 'rssi', 'buzz', live ? 'best' : 'margin'] : ['near', 'best', 'loss', 'reach'];
      return pick.map((k) => {
        const d = all[k];
        const has = d.v !== null && d.v !== undefined;
        return { ...d, text: has ? Number(d.v).toFixed(d.d) : '—', frac: has ? Math.max(0.02, Math.min(1, (d.v - d.min) / (d.max - d.min))) : 0 };
      });
    },
  },
  methods: {
    // measured by the seeker vs computed from the debris / radio model: never label a model value as live
    chip(key) {
      if (['margin', 'loss', 'reach'].includes(key) && this.src.cls !== 'none') return { cls: 'model', text: 'model' };
      return this.src;
    },
    wedge(f) {
      if (f <= 0) return '';
      if (f >= 0.999) return 'M60 19 A41 41 0 1 1 59.99 19 Z';
      const a = f * Math.PI * 2;
      return 'M60 60 L60 19 A41 41 0 ' + (f > 0.5 ? 1 : 0) + ' 1 ' + (60 + 41 * Math.sin(a)).toFixed(2) + ' ' + (60 - 41 * Math.cos(a)).toFixed(2) + ' Z';
    },
    limLine(f) {
      const a = Math.max(0, Math.min(1, f)) * Math.PI * 2;
      return 'M' + (60 + 43 * Math.sin(a)).toFixed(2) + ' ' + (60 - 43 * Math.cos(a)).toFixed(2) + ' L' + (60 + 58 * Math.sin(a)).toFixed(2) + ' ' + (60 - 58 * Math.cos(a)).toFixed(2);
    },
  },
};
</script>

<style>
.hmi.ov-hero { background: var(--rs-deep); color: var(--rs-ink); border-radius: 30px; padding: 20px 22px 22px; border: 1px solid #2a2210; box-shadow: inset 0 1px 0 rgba(255, 176, 32, .08); }
.ov-hero .hh { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; margin-bottom: 16px; }
.ov-hero .chip { width: 40px; height: 40px; border-radius: 50%; border: 1px solid #3a3221; display: grid; place-items: center; color: var(--rs-amber); }
.ov-hero .t { font-family: var(--rs-cond); font-size: 20px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; }
.ov-hero .pills { display: inline-flex; gap: 8px; margin-left: 10px; flex-wrap: wrap; }
.ov-hero .pills button { appearance: none; background: transparent; color: #c9d1d4; border: 1px solid #2c363a; border-radius: 999px; padding: 7px 16px; min-height: 36px; font: inherit; font-size: 13px; cursor: pointer; }
.ov-hero .pills button.on { background: var(--rs-amber); color: #17120a; border-color: var(--rs-amber); font-weight: 600; }
.ov-hero .state { font-family: var(--rs-cond); font-size: 40px; font-weight: 600; letter-spacing: .04em; line-height: 1; text-align: right; color: var(--rs-ink); }
.ov-hero .state small { display: block; font-family: var(--rs-font); font-size: 12px; font-weight: 400; letter-spacing: 0; color: var(--rs-muted); margin-bottom: 3px; text-transform: none; }
.ov-hero .state.hotter { color: var(--rs-hot); }
.ov-hero .state.colder { color: var(--rs-cold); }
.ov-hero .state.lost { color: var(--rs-faint); }
.ov-hero .dials { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 14px; }
.ov-hero .dial { background: #0e1314; border: 1px solid #172022; border-radius: 22px; padding: 16px 12px 14px; display: flex; flex-direction: column; align-items: center; gap: 6px; min-width: 0; }
.ov-hero .dv { font-size: 34px; font-weight: 300; letter-spacing: -.02em; line-height: 1; color: var(--rs-ink); white-space: nowrap; }
.ov-hero .dv small { font-size: 13px; color: var(--rs-muted); margin-left: 4px; letter-spacing: 0; }
.ov-hero .dial.st-crit .dv { color: var(--rs-hot); }
.ov-hero .dial.st-warn .dv { color: var(--rs-amber); }
.ov-hero .dial.st-off .dv { color: var(--rs-faint); }
.ov-hero .dsvg { width: 128px; height: 128px; max-width: 100%; }
.ov-hero .dl { font-size: 13.5px; color: #d9e0e2; text-align: center; }
.ov-hero .ds { color: var(--rs-muted); }
.ov-hero .src { font-size: 10.5px; letter-spacing: .04em; border-radius: 999px; padding: 1px 9px; border: 1px solid #2c363a; color: var(--rs-muted); }
.ov-hero .src.sim { color: #c6b6ff; border-color: #4a3d7a; }
.ov-hero .src.phys { color: var(--rs-ok); border-color: #275a44; }
.ov-hero .src.model { color: #9fabb1; border-color: #3a464b; border-style: dashed; }
@media (max-width: 1100px) { .ov-hero .dials { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 560px) { .hmi.ov-hero { padding: 16px 14px; border-radius: 24px; } .ov-hero .state { font-size: 30px; text-align: left; width: 100%; } .ov-hero .pills { margin-left: 0; } .ov-hero .dv { font-size: 26px; } .ov-hero .dial { padding: 12px 8px; } .ov-hero .dl { font-size: 12px; } }
</style>
