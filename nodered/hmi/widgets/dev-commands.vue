<template>
  <div class="hmi dev-cmds">
    <div class="row bar">
      <span class="cnt">sent <b>{{ rows.length }}</b></span>
      <span class="cnt">pending <b>{{ rows.filter((x) => x.st === 'pend' || x.st === 'lost').length }}</b></span>
      <span class="cnt">mean round trip <b>{{ meanRtt }}</b></span>
      <span class="spacer"></span>
      <span class="muted" style="font-size: 12px">matched by command name, oldest pending first</span>
    </div>
    <div v-if="!rows.length" class="empty"><b>No command sent yet</b><span>Commands from the HMI, the exam controller and the demo tours appear here with their ack.</span></div>
    <div v-for="(c, i) in rows.slice(0, 14)" :key="i" class="cr">
      <span class="ch tag plain">{{ c.ch }}</span>
      <span class="cc"><b class="mono">{{ c.name }}</b><small class="mono">{{ c.json }}</small></span>
      <span class="ago mono">{{ c.ago < 90 ? c.ago + ' s' : Math.round(c.ago / 60) + ' min' }}</span>
      <span class="tag" :class="[c.cls, { blink: c.st === 'lost' }]">{{ c.text }}</span>
    </div>
  </div>
</template>

<script>
export default {
  computed: {
    P() {
      return this.msg && this.msg.topic === 'hmi' && this.msg.payload ? this.msg.payload : null;
    },
    rows() {
      const P = this.P;
      if (!P) return [];
      const fmt = (e, ch) => {
        const a = e.ack;
        const st = a ? (a.ok ? 'ok' : 'err') : e.ago > 4 ? 'lost' : 'pend';
        return { ch, name: e.name, json: JSON.stringify(e.c), ago: e.ago, t: e.t, st,
          cls: st === 'ok' ? 'ok' : st === 'err' ? 'p1' : st === 'lost' ? 'p2' : 'plain',
          text: st === 'ok' ? 'ACK ' + a.rtt + ' ms' : st === 'err' ? 'REFUSED · ' + a.info : st === 'lost' ? 'NO ACK' : 'PENDING', rtt: a && a.ok ? a.rtt : null };
      };
      const dev = ((P.r && P.r.cmdLog) || []).map((e) => fmt(e, 'seeker'));
      const exam = ((P.xs && P.xs.cmdLog) || []).map((e) => fmt(e, 'exam'));
      const sim = ((P.tour && P.tour.log) || []).map((e) => fmt({ ...e, name: 'SIM ' + e.scenario, c: { scenario: e.scenario, arg: e.args || undefined } }, 'sim'));
      return [...dev, ...exam, ...sim].sort((a, b) => b.t - a.t);
    },
    meanRtt() {
      const r = this.rows.filter((x) => x.rtt !== null).map((x) => x.rtt);
      return r.length ? Math.round(r.reduce((s, v) => s + v, 0) / r.length) + ' ms' : '—';
    },
  },
};
</script>

<style>
.dev-cmds .bar { margin-bottom: 10px; }
.dev-cmds .cnt { font-size: 12px; border: 1px solid var(--c-line-2); border-radius: 999px; padding: 4px 11px; color: var(--c-muted); }
.dev-cmds .cnt b { color: var(--c-ink); margin-left: 4px; }
.dev-cmds .cr { display: grid; grid-template-columns: 70px minmax(0, 1fr) 54px auto; gap: 10px; align-items: center; padding: 8px 0; border-bottom: 1px solid var(--c-line); }
.dev-cmds .ch { justify-content: center; }
.dev-cmds .cc { display: flex; flex-direction: column; min-width: 0; }
.dev-cmds .cc b { font-size: 12.5px; font-weight: 600; }
.dev-cmds .cc small { font-size: 11px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.dev-cmds .ago { font-size: 11.5px; color: var(--c-muted); text-align: right; }
</style>
