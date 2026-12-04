// Buzzer + UI sounds through WebAudio, haptics through navigator.vibrate.
// The guide beep is the firmware's: a square wave at pitchOf(level) (400-2000 Hz), 60 ms, every periodOf(level).
// The AudioContext is created on the first user gesture (browsers block audio before that) and closed on dispose.
export function createAudio() {
  let ctx = null;
  let master = null;
  let sound = true;
  let haptics = true;
  let lastVib = 0;
  let noise = null;
  const amb = {kind: null, nodes: [], out: null, t: 0, next: 0, pen: 0};
  const noiseBuf = () => {
    if (noise) return noise;
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return noise;
  };
  const stopAmbient = () => {
    for (const n of amb.nodes) try {
      n.stop();
    } catch (e) { /* not started */ }
    amb.nodes = [];
    if (amb.out) amb.out.disconnect();
    amb.out = amb.wind = amb.gen = null;
    amb.kind = null;
  };
  const ensure = () => {
    if (ctx) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      return ctx;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = 0.9;
      // a piezo buzzer is bright but small: soften the square wave a little
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 5200;
      master.connect(lp).connect(ctx.destination);
    } catch (e) {
      ctx = null;
    }
    return ctx;
  };
  const tone = (hz, dur, {type = 'square', gain = 0.05, at = 0, slide = 0} = {}) => {
    if (!sound || !ctx || ctx.state !== 'running') return;
    const t0 = ctx.currentTime + at;
    const o = ctx.createOscillator();
    const v = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(hz, t0);
    if (slide) o.frequency.exponentialRampToValueAtTime(hz * slide, t0 + dur);
    v.gain.setValueAtTime(0, t0);
    v.gain.linearRampToValueAtTime(gain, t0 + 0.004);
    v.gain.setValueAtTime(gain, t0 + Math.max(0.005, dur - 0.012));
    v.gain.linearRampToValueAtTime(0, t0 + dur);
    o.connect(v).connect(master);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  };
  const vibrate = (ms) => {
    if (!haptics || !navigator.vibrate) return;
    const now = performance.now();
    if (now - lastVib < 80) return;
    lastVib = now;
    try {
      navigator.vibrate(ms);
    } catch (e) { /* not allowed */ }
  };
  return {
    unlock: ensure,
    get sound() { return sound; },
    set sound(v) { sound = !!v; },
    get haptics() { return haptics; },
    set haptics(v) { haptics = !!v; },
    /** firmware guide beep; level 0..100 also scales the haptic pulse */
    beep(hz, dur, level) {
      tone(hz, dur, {gain: 0.045});
      vibrate(Math.round(12 + level * 0.45));
    },
    found() {
      [784, 988, 1175, 1568].forEach((f, i) => tone(f, 0.16, {type: 'triangle', gain: 0.09, at: i * 0.09}));
      if (haptics && navigator.vibrate) try { navigator.vibrate([60, 40, 60, 40, 140]); } catch (e) { /* */ }
    },
    wrong() {
      tone(220, 0.22, {type: 'sawtooth', gain: 0.05, slide: 0.7});
      vibrate(160);
    },
    mark() { tone(1800, 0.3, {gain: 0.04}); },            // the firmware's mark tone
    /** footstep by surface: earth (soft thud), rubble (crunch), floor (indoor tap) */
    step(surface) {
      if (!sound || !ctx || ctx.state !== 'running') return;
      const t0 = ctx.currentTime;
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf();
      const f = ctx.createBiquadFilter();
      const v = ctx.createGain();
      const P = {earth: [380, 0.9, 0.07, 0.05], rubble: [1700, 0.7, 0.06, 0.09], floor: [900, 2.5, 0.035, 0.04]}[surface] || [600, 1, 0.05, 0.05];
      f.type = 'bandpass';
      f.frequency.value = P[0] * (0.85 + Math.random() * 0.3);
      f.Q.value = P[1];
      v.gain.setValueAtTime(0, t0);
      v.gain.linearRampToValueAtTime(P[3], t0 + 0.005);
      v.gain.exponentialRampToValueAtTime(0.0008, t0 + P[2] + (surface === 'rubble' ? 0.06 : 0));
      src.connect(f).connect(v).connect(master);
      src.start(t0, Math.random() * 1.5, 0.2);
      if (surface === 'rubble' && Math.random() < 0.6) tone(2600 + Math.random() * 1500, 0.012, {type: 'triangle', gain: 0.012, at: 0.03});
    },
    /** dull thud of a wrong mark */
    thud() {
      tone(110, 0.28, {type: 'sine', gain: 0.18, slide: 0.5});
      vibrate(120);
    },
    /** soft UI stinger for the exam (correct decision) */
    chime() { [660, 880, 1320].forEach((f, i) => tone(f, 0.22, {type: 'sine', gain: 0.06, at: i * 0.07})); },
    /** ambient bed: 'rescue' (wind + generator), 'exam' (room tone, clock, pens) or null */
    ambient(kind) {
      if (amb.kind === kind) return;
      stopAmbient();
      if (!kind || !ctx) return;
      amb.kind = kind;
      const g = ctx.createGain();
      g.gain.value = 0;
      g.gain.setTargetAtTime(1, ctx.currentTime, 0.6);
      g.connect(master);
      amb.out = g;
      const n = ctx.createBufferSource();
      n.buffer = noiseBuf();
      n.loop = true;
      const f = ctx.createBiquadFilter();
      const v = ctx.createGain();
      amb.nodes.push(n);
      if (kind === 'rescue') {
        f.type = 'bandpass';
        f.frequency.value = 420;
        f.Q.value = 0.6;
        v.gain.value = 0.05;
        amb.wind = v;
        // generator hum: two detuned saws through a low-pass, louder near the truck
        const gen = ctx.createGain();
        gen.gain.value = 0.0;
        const lp = ctx.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 220;
        for (const hz of [49, 98.5]) {
          const o = ctx.createOscillator();
          o.type = 'sawtooth';
          o.frequency.value = hz;
          o.connect(lp);
          o.start();
          amb.nodes.push(o);
        }
        lp.connect(gen).connect(g);
        amb.gen = gen;
      } else {
        f.type = 'lowpass';
        f.frequency.value = 320;
        v.gain.value = 0.035;
      }
      n.connect(f).connect(v).connect(g);
      n.start();
      amb.next = 0;
      amb.pen = 2;
    },
    /** per frame: wind gusts, generator distance, clock ticks and pen scratches */
    ambientTick(dt, info = {}) {
      if (!amb.kind || !ctx || ctx.state !== 'running') return;
      amb.t += dt;
      if (amb.kind === 'rescue') {
        if (amb.wind) amb.wind.gain.setTargetAtTime(0.03 + 0.03 * (0.5 + 0.5 * Math.sin(amb.t * 0.23) * Math.sin(amb.t * 0.071)), ctx.currentTime, 0.4);
        if (amb.gen) amb.gen.gain.setTargetAtTime(0.05 / (1 + (info.genD || 20) * 0.25), ctx.currentTime, 0.3);
      } else {
        amb.next -= dt;
        if (amb.next <= 0) {
          amb.next += 1;
          tone(3200, 0.012, {type: 'square', gain: 0.008});
        }
        amb.pen -= dt;
        if (amb.pen <= 0 && info.students) {
          amb.pen = 0.8 + Math.random() * 3;
          const src = ctx.createBufferSource();
          src.buffer = noiseBuf();
          const f = ctx.createBiquadFilter();
          f.type = 'bandpass';
          f.frequency.value = 2400 + Math.random() * 1200;
          f.Q.value = 3;
          const v = ctx.createGain();
          const t0 = ctx.currentTime;
          const d = 0.08 + Math.random() * 0.2;
          v.gain.setValueAtTime(0, t0);
          v.gain.linearRampToValueAtTime(0.006, t0 + 0.02);
          v.gain.linearRampToValueAtTime(0, t0 + d);
          src.connect(f).connect(v).connect(amb.out);
          src.start(t0, Math.random(), d + 0.05);
        }
      }
    },
    click() { tone(1200, 0.025, {type: 'triangle', gain: 0.03}); },
    dispose() {
      stopAmbient();
      try {
        if (navigator.vibrate) navigator.vibrate(0);
      } catch (e) { /* */ }
      if (ctx) ctx.close().catch(() => {});
      ctx = null;
    },
  };
}
