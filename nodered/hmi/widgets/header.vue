<template>
  <!-- UI-scoped: lives on every page, teleported into the dashboard title bar -->
  <Teleport v-if="mounted && top" to="#app-bar-title">
    <span class="rs-hdr-top" :class="['p' + top.prio, { blink: !top.acked }]" role="link" tabindex="0"
      :title="'Highest-priority alert (' + (top.acked ? 'acknowledged' : 'unacknowledged') + ') · open the Alerts page'"
      @click="go('/alerts')" @keydown.enter="go('/alerts')">{{ top.prio === 1 ? '◆' : '▲' }} {{ top.title }} · {{ top.tag }}</span>
  </Teleport>
  <Teleport v-if="mounted" to="#app-bar-actions">
    <div class="rs-hdr">
      <span class="rs-hdr-pill mode" :class="modeCls" :title="modeTitle">{{ modeText }}</span>
      <button v-if="tour" type="button" class="rs-hdr-tour" :title="'Demo tour step ' + tour.step + ' of ' + tour.of + ' · open the Simulation page'" @click="go('/simulation')">▶ {{ tour.step }}/{{ tour.of }} · {{ tour.stepTitle }}</button>
      <span class="rs-hdr-pill link" :class="link.cls" :title="link.title"><i></i><b>{{ link.text }}</b></span>
      <button type="button" class="rs-hdr-alm p1" :class="{ active: c.p1 + c.unackP1 > 0, blink: c.unackP1 > 0 }"
        :title="'Priority 1 (victim alert, phone in use): ' + c.unackP1 + ' unacknowledged, ' + c.p1 + ' active'" @click="go('/alerts')">
        <span class="k">P1</span><span class="cnt">{{ c.unackP1 || c.p1 }}</span>
      </button>
      <button type="button" class="rs-hdr-alm p2" :class="{ active: c.p2 + c.unackP2 > 0, blink: c.unackP2 > 0 }"
        :title="'Priority 2 (new phone, link, radio, seeker down): ' + c.unackP2 + ' unacknowledged, ' + c.p2 + ' active'" @click="go('/alerts')">
        <span class="k">P2</span><span class="cnt">{{ c.unackP2 || c.p2 }}</span>
      </button>
      <button type="button" class="rs-hdr-icon" :class="{ on: sound }" :aria-pressed="String(sound)"
        :title="sound ? 'Audible alert ON (tone for unacknowledged P1 alerts) · click to mute' : 'Audible alert muted · click to enable'" @click="toggleSound">
        <v-icon :icon="sound ? 'mdi-volume-high' : 'mdi-volume-off'" size="18"></v-icon>
      </button>
      <button v-if="ringing" type="button" class="rs-hdr-silence" title="Silence the tone for the current P1 alerts (new ones sound again)" @click="silence">SILENCE</button>
      <div class="rs-hdr-user" :title="'Operator name written in the alert journal · set it on the Alerts page'">
        <span class="av">{{ initials }}</span>
        <div><b>{{ operator || 'Operator' }}</b><small>{{ role }} · {{ clock }}</small></div>
      </div>
    </div>
  </Teleport>
</template>

<script>
export default {
  data() {
    return { mounted: false, now: Date.now(), lastMsgAt: 0, sound: false, silenced: [], lastHorn: 0, audio: null, operator: '', path: '', lastTourPage: '' };
  },
  computed: {
    p() {
      return this.msg && this.msg.topic === 'header' ? this.msg.payload : null;
    },
    c() {
      return (this.p && this.p.counts) || { p1: 0, p2: 0, unackP1: 0, unackP2: 0 };
    },
    top() {
      return (this.p && this.p.top) || null;
    },
    tour() {
      return (this.p && this.p.tour) || null;
    },
    exam() {
      return this.path.indexOf('/exam') >= 0;
    },
    role() {
      return this.exam ? 'Proctor' : 'Rescue lead';
    },
    modeCls() {
      const m = this.p && this.p.link.mode;
      return m === 'simulated' ? 'sim' : m === 'live' ? 'live' : 'off';
    },
    modeText() {
      const m = this.p && this.p.link.mode;
      return m === 'simulated' ? 'SIMULATED' : m === 'live' ? 'LIVE DEVICE' : m === 'manual' ? 'MANUAL INPUT' : 'NO GATEWAY';
    },
    modeTitle() {
      const m = this.p && this.p.link.mode;
      return m === 'simulated' ? 'Data mode: gateway.py --sim (simulated ESP32 seeker and exam room)'
        : m === 'live' ? 'Data mode: a real ESP32 on the USB port of the gateway' : 'No GUID/sim/state message from the gateway yet';
    },
    link() {
      const p = this.p;
      if (!p || !this.lastMsgAt) return { cls: 'off', text: 'CONNECTING', title: 'Waiting for the first update from Node-RED' };
      const age = Math.round((this.now - this.lastMsgAt) / 1000);
      if (age > 8) return { cls: 'lost', text: 'HMI LINK LOST', title: 'No update from Node-RED for ' + age + ' s: values on screen are frozen' };
      const l = p.link;
      if (this.exam) {
        return l.exam ? { cls: 'live', text: 'LIVE', title: 'Exam base: lines every second · ' + (l.broker.text || '') }
          : { cls: 'lost', text: 'LINK LOST', title: 'No line from the exam base for ' + Math.round((l.examAge || 0) / 1000) + ' s' };
      }
      return l.live ? { cls: 'live', text: 'LIVE', title: 'Seeker telemetry every second · gateway ' + l.gateway + ' · broker ' + (l.broker.text || '') }
        : { cls: 'lost', text: 'LINK LOST', title: 'Values on screen are stale: ' + l.reason };
    },
    ringing() {
      return this.sound && ((this.p && this.p.unackP1) || []).some((k) => this.silenced.indexOf(k) < 0);
    },
    initials() {
      const n = (this.operator || 'Operator').trim().split(/\s+/);
      return ((n[0] || '')[0] || 'O').toUpperCase() + ((n[1] || '')[0] || '').toUpperCase();
    },
    clock() {
      return new Date(this.now).toLocaleTimeString([], { hour12: false });
    },
  },
  watch: {
    msg(m) {
      if (!m || m.topic !== 'header') return;
      this.lastMsgAt = Date.now();
      const keys = (m.payload && m.payload.unackP1) || [];
      this.silenced = this.silenced.filter((k) => keys.indexOf(k) >= 0);
      // optional: follow the running demo tour across pages (switch on the Simulation page)
      const t = m.payload && m.payload.tour;
      let follow = false;
      try { follow = localStorage.getItem('rubbleseek.hmi.follow') === '1'; } catch (e) { follow = false; }
      if (t && follow && t.page && t.page !== this.lastTourPage) { this.lastTourPage = t.page; this.go('/' + t.page); }
      if (!t) this.lastTourPage = '';
    },
  },
  mounted() {
    this.$nextTick(() => (this.mounted = true));
    try { this.sound = localStorage.getItem('rubbleseek.hmi.sound') === '1'; } catch (e) { this.sound = false; }
    const tick = () => {
      this.now = Date.now();
      try { this.operator = localStorage.getItem('rubbleseek.hmi.operator') || ''; } catch (e) { this.operator = ''; }
      // one palette per scenario: the exam page is light, every other page is the dark field instrument
      this.path = window.location.pathname;
      document.body.classList.toggle('rs-exam', this.exam);
      document.body.classList.toggle('rs-rescue', !this.exam);
      if (this.ringing && this.now - this.lastHorn > 6000) this.horn();
    };
    tick();
    this.timer = setInterval(tick, 1000);
    this.fast = setInterval(() => {
      if (window.location.pathname !== this.path) tick();
    }, 150);
    this.unlock = () => this.audio && this.audio.state === 'suspended' && this.audio.resume();
    document.addEventListener('pointerdown', this.unlock);
  },
  unmounted() {
    clearInterval(this.timer);
    clearInterval(this.fast);
    document.removeEventListener('pointerdown', this.unlock);
  },
  methods: {
    go(path) {
      const target = '/dashboard' + path;
      try {
        if (this.$router) return void this.$router.push(target);
      } catch (e) {
        /* fall back to a full navigation */
      }
      window.location.assign(target);
    },
    ctx() {
      if (!this.audio) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.audio = new AC();
      }
      if (this.audio.state === 'suspended') this.audio.resume();
      return this.audio;
    },
    tone(freq, start, dur) {
      const ac = this.ctx();
      if (!ac) return;
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = 'square';
      o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, ac.currentTime + start);
      g.gain.exponentialRampToValueAtTime(0.07, ac.currentTime + start + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + start + dur);
      o.connect(g).connect(ac.destination);
      o.start(ac.currentTime + start);
      o.stop(ac.currentTime + start + dur + 0.05);
    },
    horn() {
      // same pattern as the seeker's victim alarm: three groups of three beeps at 2.6 kHz
      this.lastHorn = Date.now();
      [0, 0.5, 1].forEach((g) => [0, 0.12, 0.24].forEach((t) => this.tone(2600, g + t, 0.08)));
    },
    toggleSound() {
      this.sound = !this.sound;
      try { localStorage.setItem('rubbleseek.hmi.sound', this.sound ? '1' : '0'); } catch (e) { /* not persisted */ }
      if (this.sound) this.tone(1200, 0, 0.1);
    },
    silence() {
      this.silenced = ((this.p && this.p.unackP1) || []).slice();
    },
  },
};
</script>
