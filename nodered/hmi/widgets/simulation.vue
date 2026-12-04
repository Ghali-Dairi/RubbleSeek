<template>
  <div class="hmi sim">
    <div v-if="!V" class="muted">Loading the demo tours…</div>
    <template v-else>
      <div v-if="!V.simOk" class="card warnc">
        <b>Simulator not available</b>
        <span class="muted">{{ V.sim ? 'The gateway runs with a ' + V.sim.mode + ' device: demo scenarios are refused (they would lie about real data).' : 'No GUID/sim/state message yet: start the gateway with --sim (tools/run_course.sh).' }}
          Device and exam controls on the other pages still work.</span>
      </div>

      <!-- running tour: now / you should see / next -->
      <div v-if="run" class="card runc">
        <div class="row">
          <span class="tag accent">TOUR RUNNING</span>
          <b>{{ run.title }}</b>
          <span class="muted mono">step {{ run.i + 1 }} / {{ run.of }}{{ run.loop ? ' · looping' : '' }}</span>
          <span class="spacer"></span>
          <span class="muted mono">ends in {{ mmss(run.left) }}</span>
          <button type="button" class="btn danger" @click="ui({ do: 'stopTour' })">Stop tour</button>
        </div>
        <div class="pbar"><i :style="{ width: run.progress * 100 + '%' }"></i><b v-for="(m, i) in run.marks" :key="i" class="mk" :style="{ left: m + '%' }"></b></div>
        <div class="now">
          <div><span class="k">Now · {{ run.chip }}</span><b>{{ run.stepTitle }}</b><span>{{ run.narration }}</span></div>
          <div><span class="k">You should see</span><span>{{ run.expect }}</span><button type="button" class="btn sm go" @click="go('/' + run.page)">Open {{ run.page }} ↗</button></div>
          <div><span class="k">Next in {{ mmss(run.stepLeft) }}</span><span>{{ run.next ? run.next.title : 'end of tour · back to normal' }}</span></div>
        </div>
      </div>

      <div class="row" style="margin: 6px 0 4px">
        <div class="sub">Guided tours · scenarios chained with recoveries, hands-free</div>
        <span class="spacer"></span>
        <label class="fol"><button type="button" class="sw" :aria-pressed="String(follow)" aria-label="Follow the tour across pages" @click="setFollow(!follow)"></button>Follow the tour across pages</label>
      </div>
      <div class="cards">
        <div v-for="t in V.tours" :key="t.id" class="card tr" :class="{ on: run && run.id === t.id }">
          <div class="row"><b>{{ t.title }}</b><span class="spacer"></span><span class="muted mono">{{ mmss(t.seconds) }}</span></div>
          <div class="d">{{ t.desc }}</div>
          <div class="chips"><span v-for="(st, i) in t.steps" :key="i" class="chip" :class="chipCls(st.chip)" :title="st.title + ' · ' + st.s + ' s'">{{ st.chip }}</span></div>
          <div class="row" style="margin-top: 10px">
            <button type="button" class="btn primary" :disabled="!V.simOk || (run && run.id === t.id)" @click="ui({ do: 'tour', id: t.id, loop: false })">{{ run && run.id === t.id ? 'Running' : 'Start tour' }}</button>
            <button type="button" class="btn" :disabled="!V.simOk || (run && run.id === t.id)" title="Repeat until stopped (unattended stand)" @click="ui({ do: 'tour', id: t.id, loop: true })">Loop</button>
          </div>
        </div>
      </div>

      <div class="sub" style="margin-top: 22px">Single scenarios</div>
      <div class="row head">
        <span class="muted">Active</span><b class="mono">{{ V.active || '—' }}</b><span class="muted">since {{ clock(V.since) }}</span>
        <span class="spacer"></span>
        <span v-if="V.sim && V.sim.last" class="muted" style="font-size: 12px">simulator: <b class="mono">{{ V.sim.last }}</b> · {{ V.sim.ok ? 'OK' : 'refused' }} · {{ V.sim.info }}</span>
        <button type="button" class="btn" :disabled="!V.simOk" @click="ui({ do: 'scenario', id: 'normal' })">Reset to normal</button>
      </div>
      <div class="cards sc">
        <div v-for="s in V.scenarios" :key="s.id" class="card scn" :class="[s.kind, { on: V.active === s.id }]">
          <div class="row"><b>{{ s.title }}</b><span class="spacer"></span><span v-if="V.active === s.id" class="tag accent">ACTIVE</span></div>
          <div class="d">{{ s.desc }}</div>
          <button type="button" class="btn sm" :class="s.kind === 'c' ? 'danger' : 'primary'" :disabled="!V.simOk" @click="ui({ do: 'scenario', id: s.id })">Run</button>
        </div>
      </div>
      <div class="note" style="margin-top: 10px">Scenarios go to the simulator on <span class="mono">GUID/sim</span> (honoured only by <span class="mono">gateway.py --sim</span>, retained answer on <span class="mono">GUID/sim/state</span>) and to the same Node-RED inputs an operator uses. Data stay tagged SIMULATED in the header. Running a single scenario stops a tour.</div>
    </template>
  </div>
</template>

<script>
export default {
  data() {
    return { follow: false };
  },
  computed: {
    V() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload ? this.msg.payload.tour : null;
    },
    run() {
      return this.V && this.V.run;
    },
  },
  mounted() {
    try { this.follow = localStorage.getItem('rubbleseek.hmi.follow') === '1'; } catch (e) { this.follow = false; }
  },
  methods: {
    ui(p) {
      this.send({ topic: 'ui', payload: { to: 'tour', ...p } });
    },
    setFollow(on) {
      this.follow = on;
      try { localStorage.setItem('rubbleseek.hmi.follow', on ? '1' : '0'); } catch (e) { /* not persisted */ }
    },
    mmss(sec) {
      const s = Math.max(0, Math.round(sec));
      return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    },
    clock(t) {
      return t ? new Date(t).toLocaleTimeString([], { hour12: false }) : '—';
    },
    chipCls(c) {
      return c === 'P1' || c === 'unplug' || c === 'S2 down' || c === 'no ack' || c === 'LoRa' ? 'f' : c === 'P2' || c === 'debris' || c === 'team' || c === 'track' || c === 'mark' ? 'i' : 'n';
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
.sim .sub { font-family: var(--rs-cond); font-size: 13px; font-weight: 600; letter-spacing: .09em; text-transform: uppercase; color: var(--c-muted); margin: 14px 0 8px; }
.sim .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr)); gap: 12px; }
.sim .cards.sc { grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); }
.sim .card { border-radius: 20px; display: flex; flex-direction: column; gap: 4px; }
.sim .card.on { border-color: var(--rs-amber); background: var(--rs-amber-tint); }
.sim .card .d { font-size: 12px; color: var(--c-muted); min-height: 34px; margin-bottom: 6px; }
.sim .scn .btn { align-self: flex-start; margin-top: auto; }
.sim .scn.c b { color: var(--rs-hot); }
.sim .chips { display: flex; flex-wrap: wrap; gap: 4px; }
.sim .chip { font-size: 10.5px; border-radius: 999px; padding: 1px 8px; border: 1px solid var(--c-line-2); color: var(--c-muted); }
.sim .chip.i { color: var(--rs-amber); border-color: rgba(255, 176, 32, .45); }
.sim .chip.f { color: var(--rs-hot); border-color: rgba(255, 106, 61, .5); }
.sim .runc { border-color: var(--rs-amber); background: var(--rs-amber-tint); margin-bottom: 8px; }
.sim .pbar { position: relative; height: 8px; background: #2a2414; border-radius: 999px; margin: 12px 0; overflow: hidden; }
.sim .pbar i { position: absolute; left: 0; top: 0; bottom: 0; background: var(--rs-amber); transition: width 1s linear; }
.sim .pbar .mk { position: absolute; top: 0; bottom: 0; width: 2px; background: var(--rs-amber-tint); }
.sim .now { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 14px; }
.sim .now > div { display: flex; flex-direction: column; gap: 3px; font-size: 13px; color: #d6dde0; }
.sim .now b { font-size: 16px; color: var(--c-ink); font-weight: 600; }
.sim .now .k { font-family: var(--rs-cond); font-size: 12px; font-weight: 600; letter-spacing: .09em; text-transform: uppercase; color: var(--rs-amber); }
.sim .now .go { align-self: flex-start; margin-top: 6px; }
.sim .head { margin-bottom: 10px; }
.sim .fol { display: inline-flex; align-items: center; gap: 10px; font-size: 12.5px; color: var(--c-muted); }
.sim .warnc { border-color: var(--c-p2); margin-bottom: 10px; }
</style>
