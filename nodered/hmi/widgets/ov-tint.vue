<template>
  <div class="hmi ov-tint" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · {{ P.link.reason || 'no data' }}</span>
    <div class="cols">
      <!-- amber tint: hotter / colder guidance -->
      <section class="pc amber">
        <div class="ph">
          <span class="chip"><v-icon icon="mdi-crosshairs-gps" size="18"></v-icon></span>
          <span class="t">Hotter / colder</span>
          <span class="spacer"></span>
          <span class="tag" :class="trendTag.cls">{{ trendTag.text }}</span>
        </div>
        <div class="tsum">
          <div class="big">
            <div class="k">{{ t ? 'Phone ' + t.id + ' · distance range' : 'Not tracking' }}</div>
            <div class="bigv">{{ live ? fmt(t.dmin) + '–' + fmt(t.dmax) : '—' }}<small>m</small></div>
            <span class="delta" :class="t && !t.lost ? t.trend : ''">{{ deltaText }}</span>
          </div>
          <div class="vr"></div>
          <div class="mini">
            <div><span>Signal</span><b>{{ live ? t.rssi + ' dBm' : '—' }}</b></div>
            <div><span>Open-air estimate</span><b>{{ live && t.raw ? fmt(t.raw[0]) + '–' + fmt(t.raw[1]) + ' m' : '—' }}</b></div>
            <div><span>Buzzer</span><b>{{ buzzer }}</b></div>
            <div><span>Victim rule</span><b>{{ ruleText }}</b></div>
          </div>
        </div>
        <svg viewBox="0 0 600 150" class="chart" preserveAspectRatio="none" role="img" :aria-label="'Signal of the tracked phone over the last 90 s, alert level ' + level + ' dBm'">
          <defs>
            <pattern id="rs-hatch-amber" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <line x1="0" y1="0" x2="0" y2="6" stroke="#ff6a3d" stroke-width="1.4" stroke-opacity=".35"></line>
            </pattern>
            <pattern id="rs-dots-amber" width="5" height="5" patternUnits="userSpaceOnUse"><circle cx="2.5" cy="2.5" r=".9" fill="#ffb020" fill-opacity=".45"></circle></pattern>
          </defs>
          <rect x="0" y="0" width="600" :height="y(level)" fill="url(#rs-hatch-amber)"></rect>
          <line v-for="g in [-40, -60, -80, -100]" :key="g" x1="0" x2="600" :y1="y(g)" :y2="y(g)" stroke="#2d2618" stroke-width="1"></line>
          <line x1="0" x2="600" :y1="y(level)" :y2="y(level)" stroke="#ff6a3d" stroke-width="1.4" stroke-dasharray="6 5"></line>
          <path v-if="pts.length > 1" :d="area" fill="url(#rs-dots-amber)"></path>
          <polyline :points="pts.join(' ')" fill="none" stroke="#ffb020" stroke-width="2.4" stroke-linejoin="round" vector-effect="non-scaling-stroke"></polyline>
        </svg>
        <div v-if="pts.length < 2" class="nochart"><span>{{ t ? 'collecting the signal of phone ' + t.id + '…' : 'No phone tracked · the 90 s signal chart starts with tracking' }}</span></div>
        <div class="axis"><span>90 s ago</span><span class="al">◆ alert band ≥ {{ level }} dBm</span><span>now</span></div>
        <div class="btns">
          <button type="button" class="btn primary" @click="dev({ cmd: 'track', id: 'best' })">Track strongest</button>
          <button type="button" class="btn" :disabled="!t" @click="dev({ cmd: 'stop' })">Stop</button>
          <button type="button" class="btn ok" @click="dev({ cmd: 'mark' })">Mark find here</button>
          <span class="spacer"></span>
          <button type="button" class="btn" @click="dev({ cmd: 'beep' })">Test buzzer</button>
          <button type="button" class="btn" :class="{ on: muted }" :aria-pressed="String(muted)" @click="dev({ cmd: 'mute', on: !muted })">{{ muted ? 'Unmute' : 'Mute' }}</button>
        </div>
      </section>

      <!-- blue tint: debris and radio budget -->
      <section class="pc blue" v-if="f">
        <div class="ph">
          <span class="chip"><v-icon icon="mdi-wall" size="18"></v-icon></span>
          <span class="t">Debris</span>
          <span class="spacer"></span>
          <span class="tag" :class="f.sync ? 'plain' : 'p2'">{{ f.sync ? 'seeker uses −' + f.ack + ' dB' : 'sending to seeker' }}</span>
        </div>
        <div class="mats" role="group" aria-label="Material over the victims">
          <button v-for="m in f.mats" :key="m.key" type="button" class="mat" :aria-pressed="String(m.key === f.mat)" @click="ui({ do: 'debris', debris: { mat: m.key } })">
            <i :style="{ background: m.col }"></i><span>{{ m.name }}</span>
          </button>
        </div>
        <div class="sl"><span>Burial depth</span><b>{{ dp }} cm</b></div>
        <input type="range" min="0" max="150" step="10" v-model.number="dp" aria-label="Burial depth" @change="ui({ do: 'debris', debris: { depth: dp } })" />
        <svg viewBox="0 0 400 112" class="loss" role="img" :aria-label="'Loss per radio: ' + f.radios.map((x) => x.name + ' ' + x.loss + ' dB').join(', ')">
          <defs>
            <pattern id="rs-hatch-blue" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="#10283a"></rect><line x1="0" y1="0" x2="0" y2="6" stroke="#4aa3ff" stroke-width="1.6" stroke-opacity=".7"></line>
            </pattern>
          </defs>
          <g v-for="(x, i) in f.radios" :key="x.key" :transform="'translate(0,' + (i * 37) + ')'">
            <text x="0" y="12" class="ln">{{ x.name }}</text>
            <text x="400" y="12" text-anchor="end" class="lv" :class="{ warn: x.key === 'lora' ? f.margin < 10 : x.reach < 5 }">−{{ x.loss.toFixed(1) }} dB · reaches {{ reach(x.reach) }}</text>
            <rect x="0" y="18" width="400" height="10" rx="5" fill="#0f1a22"></rect>
            <rect x="0" y="18" :width="Math.max(4, Math.min(400, x.loss / 60 * 400))" height="10" rx="5" fill="url(#rs-hatch-blue)" stroke="#4aa3ff" stroke-opacity=".6"></rect>
          </g>
        </svg>
        <div class="sl"><span>Command post (LoRa)</span><b>{{ cp }} m</b></div>
        <input type="range" min="50" max="3000" step="50" v-model.number="cp" aria-label="Distance to the command post" @change="ui({ do: 'lora', lora: { cpDist: cp } })" />
        <div class="lora">
          <select class="field" :value="f.sf" aria-label="Spreading factor" @change="ui({ do: 'lora', lora: { sf: +$event.target.value } })">
            <option :value="0">Auto · SF{{ f.sfUsed }}</option>
            <option v-for="k in [7, 8, 9, 10, 11, 12]" :key="k" :value="k">SF{{ k }}</option>
          </select>
          <span class="tag" :class="f.margin < 10 ? 'p2' : 'plain'">margin {{ f.margin }} dB</span>
          <span class="spacer"></span>
          <span class="muted rtt">{{ f.rtt === null ? 'round trip —' : 'round trip ' + f.rtt + ' ms' }}</span>
          <button type="button" class="btn sm" @click="dev({ cmd: 'ping' })">Ping</button>
        </div>
        <div class="note">{{ lora.note }}. Loss = dB per 10 cm × depth × 60 % solid; the longer 433 MHz wave loses less.</div>
      </section>
    </div>
  </div>
</template>

<script>
export default {
  data() {
    return { dp: 50, cp: 400 };
  },
  computed: {
    P() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload && this.msg.payload.r !== undefined ? this.msg.payload : null;
    },
    r() {
      return (this.P && this.P.r) || {};
    },
    stale() {
      return !!(this.P && this.P.stale);
    },
    t() {
      return this.r.track || null;
    },
    live() {
      return !!(this.t && !this.t.lost);
    },
    f() {
      return this.r.field || null;
    },
    lora() {
      return this.f.radios.find((x) => x.key === 'lora');
    },
    muted() {
      return !!(this.r.st && this.r.st.muted);
    },
    level() {
      return this.r.rule ? this.r.rule.level : -70;
    },
    trendTag() {
      const t = this.t;
      if (!t) return { cls: 'plain', text: 'scanning' };
      if (t.lost) return { cls: 'off', text: 'signal lost' };
      return t.trend === 'hotter' ? { cls: 'p1', text: 'hotter' } : t.trend === 'colder' ? { cls: 'info', text: 'colder' } : { cls: 'plain', text: 'steady' };
    },
    deltaText() {
      const t = this.t;
      if (!t) return 'press Track strongest or the seeker button';
      if (t.lost) return 'phone not heard: walk back';
      return (t.trend === 'hotter' ? '▲ getting closer' : t.trend === 'colder' ? '▼ moving away' : '● same distance') + ' · ' + t.level + ' % proximity';
    },
    buzzer() {
      if (this.muted) return 'muted';
      if (!this.live) return 'silent';
      return 400 + 16 * this.t.level + ' Hz · ' + (900 - 7 * this.t.level) + ' ms';
    },
    ruleText() {
      const d = this.t && (this.r.devices || []).find((x) => x.id === this.t.id);
      if (!d) return '—';
      if (d.team) return 'team phone';
      if (d.done) return 'alert sent';
      return d.seen === null ? 'below ' + this.level + ' dBm' : Math.round(d.seen) + ' of ' + this.r.rule.hold + ' s';
    },
    pts() {
      return (this.r.trackHist || []).map(([dt, v]) => ((1 + dt / 90000) * 600).toFixed(1) + ',' + this.y(v).toFixed(1));
    },
    area() {
      const a = this.pts;
      return 'M' + a[0].split(',')[0] + ',150 L' + a.join(' L') + ' L' + a[a.length - 1].split(',')[0] + ',150 Z';
    },
  },
  watch: {
    msg() {
      const a = document.activeElement;
      if (this.f && !(a && a.type === 'range')) {
        this.dp = this.f.depth;
        this.cp = this.f.cpDist;
      }
    },
  },
  methods: {
    ui(p) {
      this.send({ topic: 'ui', payload: p });
    },
    dev(c) {
      this.ui({ do: 'device', c });
    },
    y(v) {
      return 6 + ((-35 - v) / 70) * 140;
    },
    fmt(v) {
      return v === null || v === undefined ? '—' : v < 10 ? Number(v).toFixed(1) : Math.round(v);
    },
    reach(m) {
      return m <= 0.5 ? 'nothing' : m >= 5000 ? '5 km +' : m >= 1000 ? (m / 1000).toFixed(1) + ' km' : m >= 10 ? Math.round(m) + ' m' : m.toFixed(1) + ' m';
    },
  },
};
</script>

<style>
.ov-tint .cols { display: grid; grid-template-columns: minmax(0, 7fr) minmax(0, 5fr); gap: 16px; }
.ov-tint .pc { border-radius: 30px; padding: 20px 22px 18px; color: var(--rs-ink); min-width: 0; display: flex; flex-direction: column; position: relative; }
.ov-tint .amber { background: var(--rs-amber-tint); border: 1px solid #3a2e12; }
.ov-tint .blue { background: var(--rs-blue-tint); border: 1px solid #16324a; }
.ov-tint .ph { display: flex; align-items: center; gap: 12px; }
.ov-tint .chip { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; flex: none; }
.ov-tint .amber .chip { border: 1px solid #5a4416; color: var(--rs-amber); }
.ov-tint .blue .chip { border: 1px solid #1f4767; color: var(--rs-cold); }
.ov-tint .t { font-family: var(--rs-cond); font-size: 20px; font-weight: 600; letter-spacing: .06em; text-transform: uppercase; }
.ov-tint .tsum { display: flex; align-items: center; gap: 22px; margin: 16px 0 8px; flex-wrap: wrap; }
.ov-tint .k { font-size: 12.5px; color: var(--rs-muted); }
.ov-tint .bigv { font-size: 54px; font-weight: 300; letter-spacing: -.03em; line-height: 1.05; white-space: nowrap; }
.ov-tint .bigv small { font-size: 20px; margin-left: 6px; color: var(--rs-muted); }
.ov-tint .delta { display: inline-block; margin-top: 4px; font-size: 12px; font-weight: 600; border-radius: 999px; padding: 3px 11px; background: rgba(255, 255, 255, .06); color: var(--rs-muted); }
.ov-tint .delta.hotter { background: var(--rs-hot); color: #1a0b05; }
.ov-tint .delta.colder { background: rgba(74, 163, 255, .18); color: var(--rs-cold); }
.ov-tint .vr { width: 1px; align-self: stretch; background: #3a2e12; }
.ov-tint .mini { display: grid; gap: 6px; font-size: 13px; min-width: 220px; flex: 1; }
.ov-tint .mini > div { display: flex; justify-content: space-between; gap: 16px; }
.ov-tint .mini span { color: var(--rs-muted); }
.ov-tint .mini b { font-weight: 500; font-family: var(--rs-mono); font-size: 12.5px; }
.ov-tint svg.chart { width: 100%; height: 150px; flex: 1 1 150px; min-height: 150px; display: block; margin-top: 6px; }
.ov-tint .nochart { height: 0; position: relative; }
.ov-tint .nochart span { position: absolute; left: 50%; bottom: 60px; transform: translateX(-50%); white-space: nowrap; max-width: 92%; overflow: hidden; text-overflow: ellipsis; font-size: 12.5px; color: var(--rs-ink); background: var(--rs-amber-tint); border: 1px solid #4a3b1a; border-radius: 999px; padding: 6px 14px; }
.ov-tint .axis { display: flex; justify-content: space-between; font-size: 11.5px; color: var(--rs-faint); margin-top: 4px; }
.ov-tint .axis .al { color: var(--rs-hot); }
.ov-tint .btns { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 14px; align-items: center; }
.ov-tint .amber .btn { border-color: #4a3b1a; }
.ov-tint .mats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 6px; margin: 16px 0 12px; }
.ov-tint .mat { appearance: none; display: flex; align-items: center; gap: 8px; text-align: left; padding: 8px 10px; min-height: 40px; border-radius: 14px; border: 1px solid #1a3448; background: transparent; color: var(--rs-ink); font: inherit; font-size: 12px; cursor: pointer; line-height: 1.2; }
.ov-tint .mat i { width: 10px; height: 10px; border-radius: 3px; flex: none; }
.ov-tint .mat[aria-pressed='true'] { background: var(--rs-ink); color: #0a0d0e; border-color: var(--rs-ink); font-weight: 600; }
.ov-tint .sl { display: flex; justify-content: space-between; font-size: 13px; color: var(--rs-muted); margin-top: 6px; }
.ov-tint .sl b { color: var(--rs-ink); font-weight: 500; font-family: var(--rs-mono); font-size: 12.5px; }
.ov-tint .blue input[type=range] { accent-color: var(--rs-cold); }
.ov-tint svg.loss { width: 100%; height: auto; display: block; margin: 10px 0 4px; }
.ov-tint .loss .ln { font-size: 12.5px; fill: var(--rs-ink); }
.ov-tint .loss .lv { font-size: 12px; fill: var(--rs-muted); font-family: var(--rs-mono); }
.ov-tint .loss .lv.warn { fill: var(--rs-amber); }
.ov-tint .lora { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 10px 0 8px; }
.ov-tint .lora .field { border-color: #1f4767; background: #0b1520; }
.ov-tint .rtt { font-size: 12px; font-family: var(--rs-mono); }
.ov-tint .blue .btn { border-color: #1f4767; }
@media (max-width: 1100px) { .ov-tint .cols { grid-template-columns: 1fr; } }
@media (max-width: 560px) { .ov-tint .pc { padding: 16px 14px; border-radius: 24px; } .ov-tint .bigv { font-size: 42px; } .ov-tint .mats { grid-template-columns: repeat(2, minmax(0, 1fr)); } .ov-tint .vr { display: none; } .ov-tint .mini { min-width: 0; } }
</style>
