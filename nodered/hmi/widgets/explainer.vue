<template>
  <div class="hmi exp">
    <div class="row bar">
      <span class="muted">The Field Trainer in <b>auto demo</b>: it plays the two real scenarios by itself and explains each detection step. Rescue: listen, group addresses into phones, HOTTER / COLDER with the buzzer, mark and report. Exam: baseline, new device, data bursts, zone, calm check. Same physics and firmware model as the seeker.</span>
      <span class="spacer"></span>
      <a class="btn" :href="src" target="_blank" rel="noopener">Open full screen ↗</a>
      <a class="btn ghost" href="/rubbleseek/explainer" target="_blank" rel="noopener">Physics explainer ↗</a>
    </div>
    <div class="frame">
      <iframe :src="src" title="RubbleSeek Field Trainer: auto demo of the rescue and exam scenarios" allow="fullscreen; gamepad; autoplay"></iframe>
    </div>
    <div class="note" style="margin-top: 6px">Served by Node-RED at <span class="mono">/rsapp/trainer/</span> from <span class="mono">app/trainer/</span>. Pick a scenario to watch, or press Play to drive it yourself (keyboard or Xbox controller). Values are the trainer's model, not live telemetry.</div>
  </div>
</template>

<script>
export default {
  data() {
    return { src: '/rsapp/trainer/index.html?demo=menu' };
  },
};
</script>

<style>
.exp .bar { margin-bottom: 10px; flex-wrap: nowrap; gap: 8px; }
.exp .bar .muted { font-size: 12.5px; max-width: 900px; }
.exp a.btn { text-decoration: none; flex: none; }
.exp a.btn.ghost { opacity: .75; }
.exp .frame { height: calc(100vh - 250px); min-height: 520px; border: 1px solid var(--c-line); border-radius: 22px; overflow: hidden; background: #0a0d0e; }
.exp iframe { width: 100%; height: 100%; border: 0; display: block; }
@media (max-width: 700px) { .exp .bar { flex-wrap: wrap; } .exp .frame { height: 72vh; min-height: 380px; } }
</style>
