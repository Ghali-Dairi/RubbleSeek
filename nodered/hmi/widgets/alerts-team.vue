<template>
  <div class="hmi al-team" :class="{ stale: stale }">
    <span v-if="stale" class="stale-flag">STALE · {{ P.link.reason || 'no data' }}</span>
    <div v-if="!r" class="muted">Waiting for Node-RED…</div>
    <template v-else>
      <div class="lbl">Never raise an alert</div>
      <div class="team">
        <span v-for="id in r.rule.team" :key="id" class="tchip"><b class="mono">{{ id }}</b> team phone
          <button type="button" :aria-label="'Remove ' + id + ' from the team list'" @click="ui({ do: 'teamToggle', id })">×</button></span>
        <span v-if="!r.rule.team.length" class="muted" style="font-size: 12.5px">Empty: the rescuers' own phones (always the strongest) would look like victims.</span>
      </div>
      <div class="row" style="margin: 12px 0 16px">
        <button type="button" class="btn primary" @click="ui({ do: 'learnTeam' })">Ignore team phones (≥ −60 dBm)</button>
        <button type="button" class="btn" :disabled="!r.rule.team.length" @click="ui({ do: 'clearTeam' })">Clear</button>
      </div>
      <div class="lbl">Phones heard now</div>
      <div v-for="d in (r.devices || [])" :key="d.id" class="ph">
        <span class="disc mono" :class="{ t: d.team }">{{ d.id }}</span>
        <span class="pl"><b>Phone {{ d.id }}</b><small>{{ d.src === 'WB' ? 'Wi-Fi + BLE' : d.src === 'W' ? 'Wi-Fi' : 'BLE' }} · {{ d.rssi }} dBm · {{ d.dist[0].toFixed(1) }}–{{ d.dist[1].toFixed(1) }} m</small></span>
        <span v-if="d.rssi >= -60 && !d.team" class="tag info">next to the seeker</span>
        <button type="button" class="btn sm" :class="{ on: d.team }" :aria-pressed="String(d.team)" @click="ui({ do: 'teamToggle', id: d.id })">{{ d.team ? 'Team ✓' : 'Team' }}</button>
      </div>
      <div class="note" style="margin-top: 10px">"Ignore team phones" stores every phone stronger than −60 dBm heard in the last 10 s (a phone carried by the team is 1–2 m away; a buried phone 16 m away is not). Cleared when the seeker reboots.</div>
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
      return this.P && this.P.r;
    },
    stale() {
      return !!(this.P && this.P.stale);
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
.al-team .team { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; min-height: 34px; align-items: center; }
.al-team .tchip { display: inline-flex; align-items: center; gap: 6px; font-size: 12.5px; border: 1px solid color-mix(in srgb, var(--c-info) 50%, transparent); color: var(--c-info); border-radius: 999px; padding: 4px 6px 4px 12px; }
.al-team .tchip b { color: var(--c-ink); }
.al-team .tchip button { appearance: none; border: 0; background: transparent; color: var(--c-muted); font-size: 16px; line-height: 1; width: 26px; height: 26px; border-radius: 50%; cursor: pointer; }
.al-team .tchip button:hover { color: var(--c-ink); background: var(--c-raised); }
.al-team .ph { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--c-line); }
.al-team .disc { width: 30px; height: 30px; border-radius: 50%; border: 1px solid var(--c-line-2); display: grid; place-items: center; font-weight: 600; flex: none; }
.al-team .disc.t { border-color: var(--c-info); color: var(--c-info); }
.al-team .pl { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.al-team .pl b { font-weight: 500; font-size: 13px; }
.al-team .pl small { font-size: 11.5px; }
</style>
