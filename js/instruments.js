// The workshop for the game's sound effects: chimes, knocks and a reverb, worked out in code
// when the page loads. There's no music here. Your own tracks are played by music.js.

const RATE = 48000;        // samples per second
const TAU = Math.PI * 2;

export const midiToHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const smooth = (v, lo, hi) => { const x = clamp((v - lo) / (hi - lo), 0, 1); return x * x * (3 - 2 * x); };

// A repeatable random number maker, so every visit builds exactly the same instruments.
export function dice(seed) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The same EQ shapes you'd reach for on a desk, applied directly to a list of samples.
export function eq(data, type, freq, q = 0.707, gainDb = 0, rate = RATE) {
  const w = TAU * Math.min(freq, rate * 0.48) / rate, cos = Math.cos(w), al = Math.sin(w) / (2 * q);
  const A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0 = 1 + al, a1 = -2 * cos, a2 = 1 - al;
  if (type === 'lowpass') { b1 = 1 - cos; b0 = b2 = b1 / 2; }
  else if (type === 'highpass') { b1 = -(1 + cos); b0 = b2 = -b1 / 2; }
  else if (type === 'bandpass') { b0 = al; b1 = 0; b2 = -al; }
  else { b0 = 1 + al * A; b1 = -2 * cos; b2 = 1 - al * A; a0 = 1 + al / A; a2 = 1 - al / A; } // peaking
  b0 /= a0; b1 /= a0; b2 /= a0; a1 /= a0; a2 /= a0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < data.length; i++) {
    const x = data[i], y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x; y2 = y1; y1 = y;
    data[i] = y;
  }
  return data;
}

export function noise(length, rand) {
  const d = new Float32Array(length);
  for (let i = 0; i < length; i++) d[i] = rand() * 2 - 1;
  return d;
}

// Set the loudest point to `peak` and make sure the sound ends in silence, not a click.
export function finishHit(data, peak = 1, fade = 480) {
  let max = 1e-9;
  for (let i = 0; i < data.length; i++) max = Math.max(max, Math.abs(data[i]));
  const n = data.length;
  for (let i = 0; i < n; i++) data[i] *= peak / max * Math.min(1, (n - 1 - i) / fade);
  return data;
}

// Convert a sound to another sample rate. (Only the reverb needs this: the browser insists
// that it matches the device, and phones and headsets run at anything from 16 to 96 kHz.)
export function resample(data, from, to) {
  if (from === to) return data;
  const step = from / to, out = new Float32Array(Math.floor(data.length / step));
  if (step > 1) data = eq(data.slice(), 'lowpass', to * 0.42, 0.707, 0, from);
  for (let i = 0; i < out.length; i++) {
    const x = i * step, k = Math.floor(x), a = data[k], b = k + 1 < data.length ? data[k + 1] : 0;
    out[i] = (a + (b - a) * (x - k)) * step;   // "* step" keeps the reverb equally loud at any rate
  }
  return out;
}

// Try to build one part of the sound. If the browser refuses, report it and carry on
// without that part, so a missing reverb can never silence the whole game.
export function attempt(what, build, otherwise = null) {
  try { return build(); } catch (err) { console.warn(`Sound: no ${what} on this device`, err); return otherwise; }
}

// Mix a list of { f, a, d } partials (frequency, level, decay seconds) into one sound.
function partials(out, list, rand, attack = 0.001) {
  for (const { f, a, d } of list) {
    if (f > RATE * 0.45) continue;
    // Each partial is a point going round a circle, shrinking a little every step. That gives
    // a fading sine wave with four multiplications instead of a slow Math.sin.
    const ph = rand() * TAU, k = Math.exp(-1 / (d * RATE)), rise = attack * RATE;
    const c = k * Math.cos(TAU * f / RATE), s = k * Math.sin(TAU * f / RATE), n = Math.min(out.length, 12 * d * RATE);
    let x = a * Math.cos(ph), y = a * Math.sin(ph);
    for (let i = 0; i < n; i++) {
      out[i] += i < rise ? y * i / rise : y;
      const next = x * c - y * s; y = x * s + y * c; x = next;
    }
  }
  return out;
}

function buildRim() {
  const rand = dice(20), out = new Float32Array(RATE * 0.14);
  partials(out, [{ f: 1690, a: 0.5, d: 0.011 }, { f: 830, a: 0.7, d: 0.018 }, { f: 415, a: 0.6, d: 0.026 }], rand, 0.0008);
  return finishHit(eq(out, 'lowpass', 5200));
}

function buildBoom() { // a deep note for landings and drops, tuned to A1 (MIDI 33)
  const out = new Float32Array(RATE * 1.4);
  let ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    ph += TAU * 55 * (1 + 0.9 * Math.exp(-t / 0.045)) / RATE;
    out[i] = Math.tanh(1.6 * Math.sin(ph) * Math.exp(-t / 0.34) * Math.min(1, t / 0.004));
  }
  return finishHit(out, 1, 4800);
}

// A plucked string, made the way a real one works (the "Karplus-Strong" trick): a burst of
// noise runs round a loop exactly one note long, losing a little treble on every lap.
function buildPluck(midi) {
  const rand = dice(midi), f = midiToHz(midi), out = new Float32Array(Math.floor(RATE * 1.5));
  const strings = [f * 0.9992, f * 1.0011];         // two strings, a hair apart, for warmth
  for (const hz of strings) {
    const period = RATE / hz, damp = clamp(0.52 - (midi - 50) * 0.004, 0.25, 0.55), w = TAU / period;
    const lag = Math.atan2(damp * Math.sin(w), 1 - damp * Math.cos(w)) / w; // delay added by the damping
    const loop = period - lag, whole = Math.floor(loop), frac = loop - whole;
    const life = clamp(1.5 - (midi - 50) * 0.018, 0.6, 1.5);
    const keep = Math.pow(0.001, 1 / (hz * life));
    const n = Math.ceil(period), burst = noise(n, rand), line = new Float32Array(out.length);
    let soft = 0, soft2 = 0;
    for (let i = 0; i < n; i++) { soft += 0.32 * (burst[i] - soft); soft2 += 0.4 * (soft - soft2); burst[i] = soft2; }
    const pick = Math.floor(n * 0.21);              // where along the string it's plucked
    let lp = 0;
    for (let i = 0; i < line.length; i++) {
      const a = i > whole ? line[i - whole] : 0, b = i > whole + 1 ? line[i - whole - 1] : 0;
      lp = (1 - damp) * (a + (b - a) * frac) + damp * lp;
      const kick = i < n ? burst[i] - burst[(i + pick) % n] : 0;
      line[i] = kick + lp * keep;
    }
    for (let i = 0; i < out.length; i++) out[i] += line[i];
  }
  finishHit(out);
  // A soft pure tone underneath rounds it off, somewhere between a guitar and a kalimba.
  partials(out, [{ f, a: 0.42, d: 0.34 }, { f: f * 2, a: 0.09, d: 0.16 }], () => 0, 0.004);
  eq(eq(out, 'highpass', Math.min(150, f * 0.6)), 'peaking', 260, 0.9, 2);
  for (let i = 0; i < 60; i++) out[i] *= i / 60;      // the softness of a fingertip rather than a pick
  return finishHit(eq(out, 'lowpass', 6000), 0.9, 4800);
}

// An electric piano: one sine wave wobbling another ("FM").
function buildKeys(midi) {
  const f = midiToHz(midi), out = new Float32Array(Math.floor(RATE * 2.2));
  const w = TAU * f / RATE, tine = Math.min(9, Math.floor(7000 / f)), life = clamp(1.1 - (midi - 50) * 0.012, 0.5, 1.1);
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    const body = Math.sin(w * i + 0.95 * Math.exp(-t / 0.45) * Math.sin(w * i) + 0.16 * Math.exp(-t / 0.05) * Math.sin(w * tine * i));
    out[i] = (body + 0.22 * Math.sin(w * 1.0014 * i)) * Math.exp(-t / life) * Math.min(1, t / 0.003);
  }
  return finishHit(eq(out, 'highpass', 90), 0.9, 9600);
}

function buildBell(midi) {
  const f = midiToHz(midi), rand = dice(midi * 7), out = new Float32Array(Math.floor(RATE * 1.9));
  partials(out, [
    { f, a: 1, d: 0.5 }, { f: f * 1.0022, a: 0.35, d: 0.6 }, { f: f * 2.003, a: 0.3, d: 0.3 },
    { f: f * 3.01, a: 0.13, d: 0.16 }, { f: f * 4.16, a: 0.09, d: 0.10 }, { f: f * 5.43, a: 0.06, d: 0.06 },
  ], rand, 0.002);
  return finishHit(eq(out, 'lowpass', 9000), 0.9, 9600);
}

// The space it all happens in: a few early echoes off the terrain, then a long soft tail
// whose treble dies away first, as it does in cold air.
function buildReverb() {
  const seconds = 2.3, len = Math.floor(RATE * seconds), sides = [];
  for (let side = 0; side < 2; side++) {
    const rand = dice(77 + side), out = new Float32Array(len);
    for (const [cut, type, level, decay] of [[500, 'lowpass', 1.1, 0.38], [1500, 'bandpass', 1.35, 0.43], [4200, 'bandpass', 0.55, 0.23]]) {
      const band = eq(noise(len, rand), type, cut, 0.6);
      for (let i = 0; i < len; i++) {
        const t = i / RATE - 0.022;
        if (t > 0) out[i] += band[i] * level * Math.exp(-t / decay) * smooth(t, 0, 0.05);
      }
    }
    for (let e = 0; e < 9; e++) {
      const at = Math.floor(RATE * (0.013 + 0.011 * e + 0.007 * rand())), a = (rand() < 0.5 ? -1 : 1) * 1.6 / (1 + e * 0.5);
      for (let k = 0; k < 24; k++) out[at + k] += a * Math.exp(-k / 5) * 0.4;
    }
    eq(eq(out, 'highpass', 220), 'highpass', 160);
    let power = 0;
    for (let i = 0; i < len; i++) { out[i] *= Math.min(1, (len - i) / (RATE * 0.6)); power += out[i] * out[i]; }
    for (let i = 0; i < len; i++) out[i] /= Math.sqrt(power);
    sides.push(out);
  }
  return sides;
}

// The kit: a list of recipes. They are worked out one at a time in the background while the
// page loads, so the first tap doesn't stutter; anything still missing is made on demand.
export class Kit {
  constructor() {
    this.recipes = new Map();
    this.raw = new Map();
    this.buffers = new Map();
    this.zones = {};
    this.ctx = null;
    const zone = (name, from, to, gap, make, rate) => {
      this.zones[name] = [];
      for (let m = from; m <= to; m += gap) {
        this.zones[name].push({ midi: m, key: name + m });
        this.add(name + m, () => make(m), rate);
      }
    };
    this.add('reverb', buildReverb); this.recipes.get('reverb').matchDevice = true;
    zone('keys', 50, 86, 4, buildKeys);
    zone('bell', 69, 101, 4, buildBell);
    zone('pluck', 50, 90, 4, buildPluck);
    this.add('rim', buildRim);
    this.add('boom', buildBoom);
  }

  add(key, make, rate = RATE) { this.recipes.set(key, { make, rate }); }

  // Work through the recipes a little at a time.
  bakeInBackground(gapMs = 12) {
    const next = () => {
      for (const [key, recipe] of this.recipes) {
        if (this.raw.has(key) || this.buffers.has(key)) continue;
        this.raw.set(key, recipe.make());
        setTimeout(next, gapMs);
        return;
      }
    };
    setTimeout(next, gapMs);
  }

  get(key) {
    let buf = this.buffers.get(key);
    if (buf) return buf;
    buf = attempt(`"${key}" sound`, () => {
      const recipe = this.recipes.get(key), rate = recipe.matchDevice ? this.ctx.sampleRate : recipe.rate;
      let data = this.raw.get(key) || recipe.make();
      if (!Array.isArray(data)) data = [data];
      data = data.map((d) => resample(d, recipe.rate, rate));
      const made = this.ctx.createBuffer(data.length, data[0].length, rate);
      data.forEach((d, i) => made.getChannelData(i).set(d));
      return made;
    }) || this.ctx.createBuffer(1, 64, RATE);        // silence, if it couldn't be made
    this.buffers.set(key, buf);
    this.raw.delete(key);
    return buf;
  }

  // The nearest baked note; the player then speeds it up or slows it down to reach the exact pitch.
  nearest(name, midi) {
    const list = this.zones[name];
    let best = list[0];
    for (const z of list) if (Math.abs(z.midi - midi) < Math.abs(best.midi - midi)) best = z;
    return best;
  }
}

// ---------- Small helpers for live sound ----------

// A knob that glides to new settings. It ignores tiny changes and won't be turned more than
// about 25 times a second, so calling it every frame costs next to nothing.
export class Knob {
  constructor(ctx, param, glide = 0.1, start) {
    this.ctx = ctx; this.param = param; this.glide = glide; this.last = -1;
    this.aim = start === undefined ? param.value : start;
    param.value = this.aim;
  }
  set(value, glide = this.glide) {
    value = Math.min(value, this.param.maxValue || Infinity);   // e.g. a low-rate headset has no top octave
    const now = this.ctx.currentTime, change = Math.abs(value - this.aim);
    if (change === 0 || !(change < 1e9)) return;                // no change, or not a real number
    const size = Math.max(Math.abs(value), Math.abs(this.aim));
    if (value !== 0 && change < size * 0.02) return;
    if (now - this.last < 0.04 && change < size * 0.35) return;
    this.param.setTargetAtTime(value, now, glide);
    this.aim = value; this.last = now;
  }
}

export function gain(ctx, value, ...to) {
  const g = ctx.createGain(); g.gain.value = value;
  for (const t of to) g.connect(t);
  return g;
}
export function filter(ctx, type, freq, q, to) {
  const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
  f.frequency.value = Math.min(freq, ctx.sampleRate * 0.49);
  // Re-reading the knobs every 3 ms instead of every sample sounds the same and saves battery.
  if (f.frequency.automationRate) f.frequency.automationRate = 'k-rate';
  if (to) f.connect(to);
  return f;
}
// Lock a mixer channel to stereo. Left alone, the browser flips a channel between mono and
// stereo as sounds come and go, and every flip wipes the filters' memory: an audible tick.
export function steady(node) {
  node.channelCount = 2; node.channelCountMode = 'explicit'; node.channelInterpretation = 'speakers';
  return node;
}
export const busGain = (...args) => steady(gain(...args));
export const busFilter = (...args) => steady(filter(...args));

// Bends the sound through a curve: gentle overdrive, or a ceiling it can't pass.
export function shaper(ctx, shape, to) {
  return attempt('shaper', () => {
    const w = steady(ctx.createWaveShaper()), curve = new Float32Array(4097);
    for (let i = 0; i < curve.length; i++) curve[i] = shape(i / 2048 - 1);
    w.curve = curve; w.connect(to);
    return w;
  }, to);
}
// Older Safari has no stereo panner; there we simply play it in the middle.
export function panner(ctx, pan, to) {
  const p = ctx.createStereoPanner ? ctx.createStereoPanner() : ctx.createGain();
  if (p.pan) p.pan.value = pan;
  p.connect(to);
  return p;
}

// ---------- The chimes ----------

const MAX_VOICES = 48;     // sounds at once; past this, new ones are skipped
const CHORD = [59, 62, 66, 69], LADDER = [0, 2, 4, 7, 9];   // MIDI notes: 60 is middle C, +12 is an octave

// Plays the baked sounds, and sends them to a shared reverb and echo.
export class Chimes {
  constructor(ctx, kit, out) {
    this.ctx = ctx; this.kit = kit; this.voices = 0;
    this.reverbIn = busGain(ctx, 1); this.echoIn = busGain(ctx, 1);
    attempt('reverb', () => {
      const hall = steady(ctx.createConvolver()); hall.normalize = false; hall.buffer = kit.get('reverb');
      this.reverbIn.connect(hall); hall.connect(busGain(ctx, 0.85, out));
    });
    attempt('echo', () => {
      const wait = steady(ctx.createDelay(1)), again = busGain(ctx, 0.3), soft = busFilter(ctx, 'lowpass', 3000, 0.5);
      wait.delayTime.value = 0.28;
      this.echoIn.connect(soft); soft.connect(wait); wait.connect(again); again.connect(soft); wait.connect(busGain(ctx, 0.45, out));
    });
  }

  // Rung n of a five-note ladder where any two notes sound good together. The stars climb it.
  rung(n) { const i = n + 3; return 62 + LADDER[((i % 5) + 5) % 5] + 12 * Math.floor(i / 5); }
  chordTone(n) { return CHORD[((n % 4) + 4) % 4] + 12 * Math.floor(n / 4); }

  // Start a sound, count it, and tidy its parts away when it ends.
  launch(sources, parts, start, stop) {
    this.voices++;
    sources[0].onended = () => { this.voices--; for (const p of parts) p.disconnect(); for (const s of sources) s.disconnect(); };
    for (const s of sources) { s.start(start); s.stop(stop); }
  }

  sample(name, t, level, to, pan = 0, rate = 1) {
    if (this.voices > MAX_VOICES || level <= 0.001) return;
    const ctx = this.ctx, src = ctx.createBufferSource(); src.buffer = this.kit.get(name);
    src.playbackRate.value = rate;
    const env = ctx.createGain(); env.gain.value = level;
    const p = pan && ctx.createStereoPanner ? panner(ctx, pan, to) : null;
    src.connect(env); env.connect(p || to);
    this.voices++;
    src.onended = () => { this.voices--; src.disconnect(); env.disconnect(); if (p) p.disconnect(); };
    src.start(Math.max(t, ctx.currentTime));
  }

  note(name, midi, t, level, to, pan = 0) {
    const z = this.kit.nearest(name, midi);
    this.sample(z.key, t, level, to, pan, Math.pow(2, (midi - z.midi) / 12));
  }
}
