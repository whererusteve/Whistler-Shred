// All the sound in the game. Nothing is a recording: everything is made live in the browser
// with the Web Audio API. This file is the mixing desk, the snow and wind you ride through,
// and the one-off sounds (jumps, landings, stars...). The soundtrack lives in music.js.
//
// The signal flow, like a small studio desk:
//
//   music ------------------------> music fader --\
//   snow, wind, grinds (loops) --\                 >-- glue --> limiter --> ceiling --> speakers
//   hits (landings, crashes)  ----> effects fader /
//   stings (stars, tricks)  -----/
//
import { Music, Kit, Knob, gain, filter, panner, busGain, busFilter, steady, shaper, noise, eq, dice, finishHit, attempt, clamp, smooth, midiToHz, TICK_MS } from './music.js';

// ---------- Tweak me ----------

// The balance between the groups. Volume sliders in the menu work on top of this.
const MIX = {
  music: 0.93,
  snow: 1.0,      // board on snow: glide, carve, skid, chatter
  wind: 1.0,
  hits: 1.0,      // jumps, landings, crashes, whooshes
  stings: 0.56,   // stars, tricks, medals
  output: 1.0,    // everything, before the limiter
};

// Where the menu's volume sliders sit when the mix is as intended. Above that is a little louder.
const HOME_VOLUME = { music: 0.7, sfx: 1 };

// How the snow answers the board. Speeds in m/s (10 m/s = 36 km/h).
const SNOW = {
  fullSpeed: 28,          // the glide sound stops getting brighter here
  glide: 0.16, glideHz: [1500, 4200],     // quiet hiss under a flat board: dull when slow, bright when fast
  carve: 0.34, carveHz: [900, 2100],      // the rip of an edge
  body: 0.30, bodyHz: [260, 520],         // the lower "tearing" part of a carve
  skid: 0.42, skidHz: [480, 1000],        // scraping sideways
  chatter: 0.22,                          // low knocks of a board at speed
  edgePan: 0.35,                          // how far a carve leans left or right
};
const WIND = {
  fullSpeed: 32,
  low: 0.30, lowHz: [260, 640],           // the roar in your ears
  high: 0.13, highHz: [750, 1900],        // the whistle on top
  airSwell: 1.5,                          // how much it grows when you leave the ground
  storm: 0.5,
};

// iPhones mute web sound when the ring/silent switch is on silent, and mix it politely with
// your own music app. Set this to true to always play (it will pause other music apps).
const IGNORE_SILENT_SWITCH = false;

// ---------- Snow and wind textures ----------
// Plain white noise sounds like a broken TV. Snow is made of crystals, so each texture is
// noise broken up into thousands of tiny irregular grains, worked out once and then looped.

const RATE = 48000;

// Blend the end of a sound into its start so it loops without a bump.
function seamless(data, fade) {
  const n = data.length - fade, out = data.slice(0, n);
  for (let i = 0; i < fade; i++) {
    const x = i / fade;
    out[i] = data[i] * Math.sqrt(x) + data[n + i] * Math.sqrt(1 - x);
  }
  return out;
}

// A wandering line between -1 and 1: `perSecond` new random targets, joined smoothly.
function wander(length, perSecond, rand, rate = RATE) {
  const out = new Float32Array(length), gap = rate / perSecond;
  let a = 0, b = rand() * 2 - 1, start = 0;
  for (let i = 0; i < length; i++) {
    if (i - start >= gap) { start += gap; a = b; b = rand() * 2 - 1; }
    const x = (i - start) / gap;
    out[i] = a + (b - a) * x * x * (3 - 2 * x);
  }
  return out;
}

// Turn the average loudness (not the peak) into a set level, so textures sit where expected.
function level(data, rms) {
  let sum = 0;
  for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
  const g = rms / Math.sqrt(sum / data.length);
  for (let i = 0; i < data.length; i++) data[i] *= g;
  return data;
}

function bakeGlide(side) { // soft, fizzy, never quite the same: a flat board on cold snow
  const rand = dice(200 + side), n = Math.floor(RATE * 4.3), out = noise(n, rand);
  const slow = wander(n, 9, rand), fast = wander(n, 60, rand);
  for (let i = 0; i < n; i++) out[i] *= 0.62 + 0.2 * slow[i] + 0.24 * fast[i];
  for (let g = 0; g < 4200; g++) {                 // individual crystals
    const at = Math.floor(rand() * (n - 260)), a = 1.5 * Math.pow(rand(), 2.2), d = 14 + rand() * 50;
    for (let k = 0; k < 240; k++) out[at + k] += (rand() * 2 - 1) * a * Math.exp(-k / d);
  }
  eq(eq(out, 'highpass', 350), 'peaking', 7500, 0.6, -5);
  return level(seamless(out, 9600), 0.25);
}

function bakeCarve() { // like tearing heavy cloth: the edge bites, slips and bites again
  const rand = dice(210), n = Math.floor(RATE * 4.7), out = noise(n, rand), env = new Float32Array(n);
  let at = 0;
  while (at < n) {
    const a = 0.25 + Math.pow(rand(), 1.6), d = RATE * (0.003 + 0.007 * rand());
    for (let k = 0; k < d * 5 && at + k < n; k++) env[at + k] += a * Math.exp(-k / d) * Math.min(1, k / 40);
    at += Math.floor(RATE * (0.006 + 0.013 * rand()));
  }
  const slow = wander(n, 7, rand);
  for (let i = 0; i < n; i++) out[i] *= (0.18 + env[i]) * (0.8 + 0.32 * slow[i]);
  return level(seamless(eq(out, 'lowpass', 9000), 9600), 0.25);
}

function bakeSkid(side) { // rough, wide and fluttering
  const rand = dice(220 + side), n = Math.floor(RATE * 5.1), out = noise(n, rand);
  const flutter = wander(n, 34, rand), slow = wander(n, 5, rand), rough = wander(n, 160, rand);
  for (let i = 0; i < n; i++) out[i] *= Math.max(0.06, 0.5 + 0.42 * flutter[i] + 0.2 * slow[i] + 0.35 * rough[i]);
  return level(seamless(eq(out, 'lowpass', 6000), 9600), 0.25);
}

function bakeChatter() { // soft knocks as the board skips over ripples
  const rand = dice(230), n = Math.floor(RATE * 6), out = new Float32Array(n);
  let at = 0;
  while (at < n - 6000) {
    const a = 0.2 + Math.pow(rand(), 2), f = 62 + 55 * rand(), d = 0.012 + 0.016 * rand();
    for (let k = 0; k < 6000; k++) {
      const t = k / RATE;
      out[at + k] += a * Math.sin(2 * Math.PI * f * t) * Math.exp(-t / d) * Math.min(1, t / 0.002);
    }
    at += Math.floor(RATE * (0.03 + 0.09 * rand()));
  }
  return level(seamless(out, 4800), 0.18);
}

function bakeWind(side) {
  const rand = dice(240 + side), n = Math.floor(RATE * 7.3), out = noise(n, rand);
  let pink = 0, low = 0;                            // more low end than white noise, as real air has
  for (let i = 0; i < n; i++) { pink += 0.12 * (out[i] - pink); low += 0.02 * (out[i] - low); out[i] = out[i] * 0.12 + pink * 0.6 + low * 1.4; }
  return level(seamless(out, 14400), 0.25);
}

// Slow random curves that move the wind's volume and pitch about, like gusts.
function bakeGusts(seed) {
  const n = 40000, out = seamless(wander(n + 4000, 14, dice(seed), 8000), 4000);
  for (let i = 0; i < out.length; i++) out[i] = clamp(out[i] * 1.2, -1, 1);
  return out;
}

// ---------- One-off textures ----------

function bakePoof(side) { // a cushion of powder
  const rand = dice(250 + side), n = Math.floor(RATE * 0.7), out = noise(n, rand), grit = wander(n, 140, rand);
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    out[i] *= Math.min(1, t / 0.012) * (0.75 * Math.exp(-t / 0.07) + 0.3 * Math.exp(-t / 0.2)) * (0.75 + 0.4 * grit[i]);
  }
  return finishHit(eq(eq(eq(out, 'lowpass', 2600, 0.5), 'highpass', 220), 'peaking', 700, 0.8, 4), 0.9, 4800);
}

function bakeCrunch() { // packed snow giving way: dozens of tiny cracks close together
  const rand = dice(260), n = Math.floor(RATE * 0.3), out = new Float32Array(n);
  for (let g = 0; g < 70; g++) {
    const at = Math.floor(Math.pow(rand(), 1.7) * RATE * 0.17), a = 0.3 + rand(), d = 30 + rand() * 120;
    for (let k = 0; k < 900; k++) out[at + k] += (rand() * 2 - 1) * a * Math.exp(-k / d);
  }
  for (let i = 0; i < n; i++) out[i] *= Math.exp(-i / (RATE * 0.075));
  return finishHit(eq(eq(out, 'bandpass', 1500, 0.5), 'lowpass', 5000), 0.9);
}

function bakeThump() { // weight arriving in the snow
  const n = Math.floor(RATE * 0.45), out = new Float32Array(n), rand = dice(270), dirt = noise(n, rand);
  eq(dirt, 'lowpass', 260);
  let ph = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    ph += 2 * Math.PI * (50 + 62 * Math.exp(-t / 0.035)) / RATE;
    out[i] = Math.tanh(1.5 * Math.min(1, t / 0.003) * (Math.sin(ph) * Math.exp(-t / 0.085) + dirt[i] * 1.6 * Math.exp(-t / 0.05)));
  }
  return finishHit(out);
}

// Things you knock on: a few ringing notes that belong to no scale, plus a knock of noise.
function bakeKnock(seed, modes, seconds, noisy, dark) {
  const rand = dice(seed), n = Math.floor(RATE * seconds), out = noise(n, rand);
  for (let i = 0; i < n; i++) out[i] *= noisy * Math.exp(-i / (RATE * 0.004));
  for (const [f, a, d] of modes) {
    const ph = rand() * 0.6;
    for (let i = 0; i < n; i++) out[i] += a * Math.sin(ph + 2 * Math.PI * f * i / RATE) * Math.exp(-i / (RATE * d)) * Math.min(1, i / 40);
  }
  return finishHit(eq(out, 'lowpass', dark), 0.9);
}

// Sliding along something: rough noise shaken through the same ringing notes.
function bakeGrind(seed, modes, roughness, dark, air) {
  const rand = dice(seed), n = Math.floor(RATE * 3.4), src = noise(n, rand), out = new Float32Array(n);
  const rough = wander(n, roughness, rand), slow = wander(n, 6, rand);
  for (let i = 0; i < n; i++) src[i] *= 0.45 + 0.4 * rough[i] + 0.2 * slow[i];
  for (const [f, a, q] of modes) {
    const ring = eq(src.slice(), 'bandpass', f, q), move = wander(n, 11, rand);
    let sum = 0;
    for (let i = 0; i < n; i++) sum += ring[i] * ring[i];
    const g = a / Math.sqrt(sum / n);
    for (let i = 0; i < n; i++) out[i] += ring[i] * g * (0.75 + 0.45 * move[i]);
  }
  for (let i = 0; i < n; i++) out[i] += src[i] * air;
  return level(seamless(eq(out, 'lowpass', dark), 7200), 0.2);
}

const RAIL = [[412, 0.7, 60], [1003, 1, 80], [1610, 0.65, 90], [2290, 0.45, 90], [3170, 0.24, 80], [4420, 0.12, 60]];
const GRINDS = {
  rail: { loop: 0.13, pitch: [0.94, 1.1], hit: 0.26 },
  box: { loop: 0.17, pitch: [0.85, 1.2], hit: 0.32 },
  log: { loop: 0.23, pitch: [0.75, 1.25], hit: 0.36 },
};

function addSnowSounds(kit) {
  const pair = (make) => () => [make(0), make(1)];   // separate left and right, for width
  kit.add('snowGlide', pair(bakeGlide));
  kit.add('snowCarve', bakeCarve);
  kit.add('snowSkid', pair(bakeSkid));
  kit.add('snowChatter', bakeChatter);
  kit.add('wind', pair(bakeWind));
  kit.add('gustA', () => bakeGusts(280), 8000);
  kit.add('gustB', () => bakeGusts(281), 8000);
  kit.add('white', () => level(seamless(noise(RATE * 3, dice(290)), 4800), 0.3));
  kit.add('poof', pair(bakePoof));
  kit.add('crunch', bakeCrunch);
  kit.add('thump', bakeThump);
  kit.add('slap', () => bakeKnock(300, [[196, 1, 0.028], [418, 0.7, 0.02], [905, 0.4, 0.011]], 0.2, 0.7, 3800));
  kit.add('hitRail', () => bakeKnock(301, RAIL.map(([f, a]) => [f, a, 0.16]), 0.8, 0.5, 6000));
  kit.add('hitBox', () => bakeKnock(302, [[148, 1, 0.06], [297, 0.6, 0.045], [455, 0.4, 0.03], [890, 0.2, 0.015]], 0.35, 0.5, 2600));
  kit.add('hitLog', () => bakeKnock(303, [[121, 1, 0.05], [263, 0.8, 0.035], [510, 0.4, 0.02]], 0.3, 0.6, 2200));
  kit.add('grindRail', () => bakeGrind(310, RAIL, 220, 6500, 0.10));
  kit.add('grindBox', () => bakeGrind(311, [[148, 1, 9], [297, 0.8, 9], [452, 0.45, 8], [880, 0.22, 5]], 90, 2600, 0.12));
  kit.add('grindLog', () => bakeGrind(312, [[96, 0.9, 5], [187, 1, 5], [342, 0.6, 4], [690, 0.3, 3]], 38, 2200, 0.16));
}

// ---------- The desk ----------

// Browser compressors quietly turn the result up afterwards. "undo" (in dB) takes that boost
// back out. The limiter keeps its boost: that brings the final mix up to full level.
function compressor(ctx, { threshold, knee, ratio, attack, release, undo }, to) {
  return attempt('compressor', () => {
    const c = steady(ctx.createDynamicsCompressor());
    c.threshold.value = threshold; c.knee.value = knee; c.ratio.value = ratio;
    c.attack.value = attack; c.release.value = release;
    c.connect(busGain(ctx, Math.pow(10, -undo / 20), to));
    return c;
  }, to);
}

export class Sound {
  // `options` is only for testing: { context, seed } lets a script render to a file.
  constructor(options = {}) {
    this.options = options;
    this.ctx = null;
    this.volumes = { ...HOME_VOLUME };
    this.mood = 'title'; this.paused = false;
    this.side = 1; this.airTime = 0; this.landedAt = 0; this.lastUpdate = 0; this.speed = 0;
    this.grind = null; this.jet = null;
    this.kit = new Kit();
    addSnowSounds(this.kit);
    if (!options.context && typeof window !== 'undefined') this.kit.bakeInBackground();
  }

  start() {
    if (this.ctx) { this.wake(); return; }
    let ctx = this.options.context;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      if (IGNORE_SILENT_SWITCH && navigator.audioSession) navigator.audioSession.type = 'playback';
      ctx = new AC();
    }
    this.kit.ctx = ctx;
    this.buildDesk(ctx);
    attempt('snow and wind', () => this.buildRide(ctx));
    // If that failed, use knobs that aren't connected to anything, so the rest still works.
    if (!this.ride) this.ride = new Proxy({}, { get: () => ({ set() {} }) });
    this.music = new Music(ctx, this.kit, this.master, this.options.seed);
    attempt('effects reverb', () => { this.sfxVerb.connect(this.music.reverbIn); this.sfxEcho.connect(this.music.echoIn); });
    this.ctx = ctx;                                  // from here on, every method is live
    this.setVolumes(this.volumes);
    this.music.setMood(this.mood);
    this.music.setPaused(this.paused);
    this.music.start();
    if (!this.options.context) this.runLive();
    this.tick();
  }

  // Keep the band fed, and be polite about phone calls, locked screens and hidden tabs.
  runLive() {
    this.wake();
    setInterval(() => this.tick(), TICK_MS);
    for (const e of ['pointerdown', 'touchend', 'keydown']) window.addEventListener(e, () => this.wake(), { passive: true });
    document.addEventListener('visibilitychange', () => {
      const g = this.master.gain, now = this.ctx.currentTime;
      if (document.hidden) {
        g.setTargetAtTime(0, now, 0.04);
        this.sleeping = setTimeout(() => this.ctx.suspend(), 250);
      } else {
        clearTimeout(this.sleeping);
        this.wake();
        g.setTargetAtTime(MIX.output, now, 0.15);
      }
    });
  }
  wake() {
    if (this.options.context || typeof document === 'undefined' || document.hidden) return;
    if (this.ctx.state !== 'running') { const p = this.ctx.resume(); if (p && p.catch) p.catch(() => {}); }
  }

  tick() {
    if (!this.ctx) return;
    this.music.tick();
    // If the game stops sending updates (loading, a menu), let the ride sounds fade away.
    if (this.ctx.currentTime - this.lastUpdate > 0.4) this.hush();
  }

  buildDesk(ctx) {
    // The last safety net: straight-through until 0.7, then bends gently and never passes 0.84
    // (-1.5 dB), so whatever happens in the game, the speakers never get a clipped signal.
    const ceiling = shaper(ctx, (half) => {
      const a = Math.abs(half * 2);
      return Math.sign(half) * (a < 0.7 ? a : 0.7 + 0.14 * Math.tanh((a - 0.7) / 0.14));
    }, busGain(ctx, 1, ctx.destination));
    const intoCeiling = busGain(ctx, 0.5, ceiling);
    const limiter = compressor(ctx, { threshold: -5, knee: 0, ratio: 20, attack: 0.002, release: 0.09, undo: 0 }, intoCeiling);
    const glue = compressor(ctx, { threshold: -18, knee: 12, ratio: 2, attack: 0.025, release: 0.22, undo: 3.5 }, limiter);
    this.master = busGain(ctx, MIX.output, glue);

    this.sfxVolume = busGain(ctx, 1, this.master);
    this.sfxVerb = busGain(ctx, 1); this.sfxEcho = busGain(ctx, 1);   // joined to the music's reverb and echo
    this.hits = busGain(ctx, MIX.hits, this.sfxVolume); this.hits.connect(busGain(ctx, 0.07, this.sfxVerb));
    this.stings = busGain(ctx, MIX.stings, this.sfxVolume);
    this.stings.connect(busGain(ctx, 0.28, this.sfxVerb)); this.stings.connect(busGain(ctx, 0.22, this.sfxEcho));
    this.loops = busGain(ctx, 1, this.sfxVolume);
    this.volumeKnobs = [this.sfxVolume, this.sfxVerb, this.sfxEcho].map((g) => new Knob(ctx, g.gain, 0.05));
  }

  // The sounds that run the whole time you ride: we only ever turn their knobs.
  buildRide(ctx) {
    const loop = (name, to, rate = 1) => {
      const s = ctx.createBufferSource(); s.buffer = this.kit.get(name); s.loop = true;
      s.playbackRate.value = rate; s.connect(to); s.start(0, Math.random() * s.buffer.duration);
      return s;
    };
    const k = (param, glide, start) => new Knob(ctx, param, glide, start);

    // Snow. "contact" is the switch that cuts everything the instant you leave the ground.
    const contact = gain(ctx, 0, gain(ctx, MIX.snow, this.loops));
    const glideGain = gain(ctx, 0, contact), glideTop = filter(ctx, 'lowpass', SNOW.glideHz[0], 0.5, glideGain);
    const glideLow = filter(ctx, 'highpass', 500, 0.5, glideTop);
    loop('snowGlide', glideLow);

    const edge = panner(ctx, 0, contact);
    const carveGain = gain(ctx, 0, edge), carveTone = filter(ctx, 'bandpass', SNOW.carveHz[0], 0.55, carveGain);
    const bodyGain = gain(ctx, 0, edge), bodyTone = filter(ctx, 'bandpass', SNOW.bodyHz[0], 1.4, bodyGain);
    const rip = loop('snowCarve', carveTone); rip.connect(bodyTone);

    const skidGain = gain(ctx, 0, contact), skidTone = filter(ctx, 'bandpass', SNOW.skidHz[0], 0.45, skidGain);
    const scrape = loop('snowSkid', skidTone);

    const chatterGain = gain(ctx, 0, contact), knocks = loop('snowChatter', filter(ctx, 'highpass', 45, 0.6, chatterGain));

    // Wind: a low roar and a higher whistle, each pushed around by its own slow gusts.
    const windOut = gain(ctx, MIX.wind, this.loops);
    const lowGain = gain(ctx, 0, windOut), lowGust = gain(ctx, 0.8, lowGain);
    const lowTone = filter(ctx, 'bandpass', WIND.lowHz[0], 0.5, filter(ctx, 'highpass', 140, 0.6, lowGust));
    const highGain = gain(ctx, 0, windOut), highGust = gain(ctx, 0.62, highGain);
    const highTone = filter(ctx, 'bandpass', WIND.highHz[0], 2.2, highGust);
    loop('wind', lowTone); loop('wind', highTone, 1.13);
    loop('gustA', gain(ctx, 0.3, lowGust.gain), 0.2); loop('gustB', gain(ctx, 0.38, highGust.gain), 0.13);
    const lowSway = gain(ctx, 60, lowTone.frequency), highSway = gain(ctx, 220, highTone.frequency);
    loop('gustB', lowSway, 0.17); loop('gustA', highSway, 0.23);

    this.ride = {
      contact: k(contact.gain, 0.012), glide: k(glideGain.gain, 0.08), glideTop: k(glideTop.frequency, 0.1), glideLow: k(glideLow.frequency, 0.12),
      carve: k(carveGain.gain, 0.045), carveTone: k(carveTone.frequency, 0.08), body: k(bodyGain.gain, 0.06), bodyTone: k(bodyTone.frequency, 0.08),
      rip: k(rip.playbackRate, 0.12), skid: k(skidGain.gain, 0.04), skidTone: k(skidTone.frequency, 0.08), scrape: k(scrape.playbackRate, 0.12),
      chatter: k(chatterGain.gain, 0.12), knocks: k(knocks.playbackRate, 0.2),
      edge: edge.pan ? k(edge.pan, 0.09) : null,
      low: k(lowGain.gain, 0.16), lowTone: k(lowTone.frequency, 0.18), high: k(highGain.gain, 0.2), highTone: k(highTone.frequency, 0.2),
    };
  }

  // ----- Settings -----

  setVolumes({ music = this.volumes.music, sfx = this.volumes.sfx } = {}) {
    this.volumes = { music: clamp(+music || 0, 0, 1), sfx: clamp(+sfx || 0, 0, 1) };
    if (!this.ctx) return;
    // Ears hear loudness on a curve, so a slider feels even if its value is curved too.
    const curve = (v, home) => (v < home ? Math.pow(v / home, 1.7) : v / home);
    this.music.setVolume(MIX.music * curve(this.volumes.music, HOME_VOLUME.music));
    for (const k of this.volumeKnobs) k.set(curve(this.volumes.sfx, HOME_VOLUME.sfx));
  }

  setMood(mood) {
    this.mood = mood;
    if (this.ctx) this.music.setMood(mood);
  }

  setPaused(paused) {
    this.paused = !!paused;
    if (!this.ctx) return;
    this.music.setPaused(this.paused);
    if (this.paused) { this.hush(); this.grindEnd(); this.boostEnd(); }
  }

  // ----- Every frame -----

  update(s) {
    if (!this.ctx || !s) return;
    const now = this.ctx.currentTime;
    this.lastUpdate = now;
    const speed = s.speed || 0, carve = clamp(s.carve || 0, 0, 1), skid = clamp(s.skid || 0, 0, 1);
    const grounded = s.grounded !== false, air = s.air || 0, storm = s.storm || 0;
    const exposed = s.wind === undefined ? 0.5 : s.wind, paused = s.paused || this.paused;
    const riding = this.mood === 'ride' || this.mood === 'finish';
    this.speed = speed;
    if (air > 0.05) { this.airTime = air; this.landedAt = 0; }
    else if (!this.landedAt) this.landedAt = now;

    if (this.mood !== 'ride') this.boostEnd();
    if (this.grind && !s.grind && now - this.grind.since > 0.25) this.grindEnd(); // in case nobody told us
    if (this.grind) this.grind.pitch.set(this.grind.lo + (this.grind.hi - this.grind.lo) * clamp(speed / 22, 0, 1));

    const loud = riding && !paused ? this.playSnow(speed, carve, skid, s.edge || 0, grounded && !s.grind) : 0;
    if (!loud) this.ride.contact.set(0);
    this.playWind(paused ? 0 : riding ? speed : Math.min(speed, 6), riding ? air : 0, exposed, paused ? 0 : storm, riding, paused);
    this.music.follow(clamp(s.intensity || 0, 0, 1), paused ? 0 : air, s.boost && !paused, loud);
  }

  // Returns how loud the snow is (0..1), so the music can make a little room for it.
  playSnow(speed, carve, skid, edge, onSnow) {
    const r = this.ride, v = clamp(speed / SNOW.fullSpeed, 0, 1.15), moving = smooth(speed, 0.4, 7);
    const mix = (range, x) => range[0] + (range[1] - range[0]) * x;
    r.contact.set(onSnow ? 1 : 0, onSnow ? 0.018 : 0.012);
    if (!onSnow) return 0;
    const bite = Math.pow(carve, 1.25) * smooth(speed, 1.5, 13), scrub = Math.pow(skid, 1.1) * smooth(speed, 0.8, 10);

    r.glide.set(SNOW.glide * moving * (0.35 + 0.75 * v) * (1 - 0.35 * Math.max(bite, scrub)));
    r.glideTop.set(mix(SNOW.glideHz, v * v * 0.5 + v * 0.5));
    r.glideLow.set(420 + 700 * v);
    r.carve.set(SNOW.carve * bite * (0.5 + 0.5 * v));
    r.carveTone.set(mix(SNOW.carveHz, 0.65 * v + 0.35 * carve));
    r.body.set(SNOW.body * bite * (0.6 + 0.4 * v));
    r.bodyTone.set(mix(SNOW.bodyHz, 0.5 * v + 0.5 * carve));
    r.rip.set(0.78 + 0.45 * v);
    r.skid.set(SNOW.skid * scrub * (0.55 + 0.45 * v));
    r.skidTone.set(mix(SNOW.skidHz, v) * (1 - 0.2 * skid));
    r.scrape.set(0.7 + 0.5 * v);
    r.chatter.set(SNOW.chatter * smooth(speed, 9, 30) * (0.5 + 0.5 * Math.max(carve, skid)));
    r.knocks.set(0.6 + 0.9 * v);
    if (r.edge) r.edge.set(clamp(edge, -1, 1) * SNOW.edgePan * (0.4 + 0.6 * carve));
    return clamp(0.35 * v + 0.6 * bite + 0.6 * scrub, 0, 1);
  }

  playWind(speed, air, exposed, storm, riding, quiet) {
    const r = this.ride, v = clamp(speed / WIND.fullSpeed, 0, 1.2), swell = smooth(air, 0.08, 1.1);
    const rush = v * v * (0.45 + 0.55 * exposed) + 0.10 * exposed + WIND.storm * storm * (0.4 + 0.6 * exposed) + 0.02;
    const push = (1 + WIND.airSwell * swell) * (quiet ? 0 : riding ? 1 : 0.55);
    r.low.set(WIND.low * Math.min(1.2, rush) * push);
    r.lowTone.set(WIND.lowHz[0] + (WIND.lowHz[1] - WIND.lowHz[0]) * Math.min(1, v + 0.25 * swell));
    r.high.set(WIND.high * Math.min(1.2, rush * (0.7 + 0.5 * storm)) * push);
    r.highTone.set((WIND.highHz[0] + (WIND.highHz[1] - WIND.highHz[0]) * Math.min(1, v)) * (1 + 0.18 * swell));
  }

  hush() { // fade the riding sounds out
    const r = this.ride;
    r.contact.set(0, 0.05); r.low.set(0, 0.25); r.high.set(0, 0.25);
  }

  // ----- Building blocks for one-off sounds -----

  // A baked sound with its own level, position and pitch.
  hit(name, level, { at = 0, pan = 0, rate = 1, to = this.hits } = {}) {
    this.music.sample(name, this.ctx.currentTime + at, level, to, pan, rate);
  }

  // A puff of filtered noise whose colour slides from one pitch to another.
  whoosh({ level, from, to, q = 0.8, rise = 0.02, fall = 0.2, at = 0, pan = 0, panTo = pan, type = 'bandpass', out = this.hits }) {
    const ctx = this.ctx, t = ctx.currentTime + at, end = t + rise + fall * 5;
    const src = ctx.createBufferSource(); src.buffer = this.kit.get('white'); src.loop = true;
    const f = filter(ctx, type, from, q), env = gain(ctx, 0), p = panner(ctx, pan, out);
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + rise + fall * 1.6);
    env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(level, t + rise); env.gain.setTargetAtTime(0, t + rise, fall);
    if (p.pan && panTo !== pan) { p.pan.setValueAtTime(pan, t); p.pan.linearRampToValueAtTime(panTo, t + rise + fall * 1.5); }
    src.connect(f); f.connect(env); env.connect(p);
    this.music.launch([src], [f, env, p], t, end);
  }

  // A soft round tone that can slide in pitch.
  tone({ from, to = from, level, rise = 0.004, fall = 0.08, slide = 0.06, at = 0, type = 'sine', out = this.stings, cut = 2400 }) {
    const ctx = this.ctx, t = ctx.currentTime + at, o = ctx.createOscillator(), env = gain(ctx, 0), f = filter(ctx, 'lowpass', cut, 0.5, env);
    o.type = type; o.frequency.setValueAtTime(from, t);
    if (to !== from) o.frequency.setTargetAtTime(to, t, slide);
    env.gain.setValueAtTime(0, t); env.gain.linearRampToValueAtTime(level, t + rise); env.gain.setTargetAtTime(0, t + rise, fall);
    o.connect(f); env.connect(out);
    this.music.launch([o], [f, env], t, t + rise + fall * 8);
  }

  // One musical note on a baked instrument, `at` seconds from now.
  ring(name, midi, level, at = 0, pan = 0) {
    this.music.note(name, midi, this.ctx.currentTime + at, level, this.stings, pan);
  }

  // Several notes in a row, on the beat. If the next 16th is close we wait for it (you can't
  // hear a delay that short); otherwise the first note plays now and the rest join the grid.
  run(notes, every = 1) { // notes: [[instrument, midi, level, pan], ...]; an inner null is a gap
    const now = this.ctx.currentTime, s = this.music.stepTime();
    let grid = this.music.nextGrid(now);
    let start = grid - now < 0.06 ? grid - now : 0;
    if (start === 0 && every >= 1 && grid - now < s * 0.6) grid += s * (every - 1);
    notes.forEach((n, i) => {
      const at = i === 0 ? start : grid - now + (i - (start ? 0 : 1)) * s * every;
      if (n) for (const one of Array.isArray(n[0]) ? n : [n]) this.ring(one[0], one[1], one[2], at, one[3] || 0);
    });
  }

  // ----- Riding -----

  jump(power = 0.5) {
    power = clamp(power, 0, 1);
    this.ride.contact.set(0, 0.012);
    this.hit('slap', 0.10 + 0.13 * power, { rate: 1.25 });                       // tail snaps off the snow
    this.hit('crunch', 0.13 + 0.10 * power, { rate: 1.15 });
    this.whoosh({ level: 0.22 + 0.34 * power, from: 500, to: 1500 + 900 * power, q: 0.7, rise: 0.05, fall: 0.10 + 0.08 * power });
    this.tone({ from: 85, to: 150, level: 0.10 + 0.12 * power, fall: 0.05, slide: 0.03, out: this.hits });
  }

  land(impact = 0.5, quality = 'clean') {
    impact = clamp(impact, 0, 1);
    const now = this.ctx.currentTime, air = this.landedAt && now - this.landedAt > 0.3 ? 0 : this.airTime;
    const pan = (Math.random() - 0.5) * 0.2, heavy = 0.24 + 0.76 * impact;
    this.airTime = 0;
    this.ride.contact.set(1, 0.03);
    if (quality === 'stomped') {          // everything arrives at once: tight, deep, satisfying
      this.hit('thump', 0.55 * heavy);
      this.hit('slap', 0.26 * heavy, { pan });
      this.hit('crunch', 0.24 * heavy);
      this.hit('poof', 0.42 * heavy);
    } else if (quality === 'sketchy') {   // the board slaps down in two goes and skids
      this.hit('slap', 0.34 * heavy, { pan: -0.15, rate: 1.1 });
      this.hit('thump', 0.40 * heavy, { at: 0.045, rate: 1.12 });
      this.hit('slap', 0.24 * heavy, { at: 0.11, pan: 0.2, rate: 0.92 });
      this.hit('crunch', 0.30 * heavy, { at: 0.02, rate: 0.85 });
      this.whoosh({ level: 0.26 * heavy, from: 1300, to: 480, q: 0.6, rise: 0.05, fall: 0.13, at: 0.04, pan });
    } else {                              // clean: soft and cushioned
      this.hit('thump', 0.46 * heavy, { rate: 0.95 });
      this.hit('poof', 0.46 * heavy);
      this.hit('crunch', 0.15 * heavy);
    }
    this.music.drop(quality === 'sketchy' ? 0 : smooth(air, 0.45, 2.2) * (quality === 'stomped' ? 1 : 0.7));
  }

  crash() {
    this.grindEnd(); this.boostEnd();
    this.airTime = 0;
    this.ride.contact.set(0, 0.03);
    // Tumbling: muffled thuds that get closer together and quieter, with a clatter of board.
    let at = 0;
    for (let i = 0; i < 5; i++) {
      const a = 0.46 * Math.pow(0.76, i), pan = (i % 2 ? 1 : -1) * 0.12 * i;
      this.hit('thump', a, { at, pan, rate: 0.85 + 0.09 * i + 0.1 * Math.random() });
      this.hit('poof', a * 0.8, { at: at + 0.01, pan: -pan, rate: 0.7 + 0.08 * i });
      if (i === 1 || i === 3) this.hit(i === 1 ? 'hitBox' : 'slap', a * 0.55, { at: at + 0.05, pan, rate: 1.1 });
      at += (0.21 - 0.028 * i) * (0.85 + 0.3 * Math.random());
    }
    this.whoosh({ level: 0.26, from: 900, to: 320, q: 0.5, rise: 0.06, fall: 0.32, pan: -0.2, panTo: 0.25 });
    // A little falling "bwoop": the slapstick part.
    this.tone({ from: midiToHz(this.music.chordTone(0)), to: midiToHz(this.music.chordTone(-6)), level: 0.13, rise: 0.02, fall: 0.16, slide: 0.16, type: 'triangle', cut: 900 });
    this.music.wipeout();
  }

  grab() { // glove on board, a rustle of jacket
    this.whoosh({ level: 0.28, from: 1500, to: 2300, q: 0.9, rise: 0.022, fall: 0.022, pan: 0.15 });
    this.whoosh({ level: 0.20, from: 2300, to: 1300, q: 0.9, rise: 0.02, fall: 0.03, at: 0.075, pan: 0.05 });
    this.hit('slap', 0.15, { at: 0.055, rate: 0.72, pan: 0.1 });
  }

  grindStart(material = 'rail') {
    if (!GRINDS[material]) material = 'rail';
    if (this.grind) this.grindEnd(true);
    const ctx = this.ctx, now = ctx.currentTime, g = GRINDS[material], name = material[0].toUpperCase() + material.slice(1);
    const src = ctx.createBufferSource(); src.buffer = this.kit.get('grind' + name); src.loop = true;
    const env = gain(ctx, 0, this.hits);
    env.gain.setTargetAtTime(g.loop, now, 0.025);
    src.connect(env); src.start(now, Math.random() * 3);
    this.grind = { src, env, material, name, since: now, lo: g.pitch[0], hi: g.pitch[1], pitch: new Knob(ctx, src.playbackRate, 0.1, g.pitch[0] + (g.pitch[1] - g.pitch[0]) * clamp(this.speed / 22, 0, 1)) };
    this.hit('hit' + name, g.hit);
    this.hit('slap', 0.16, { rate: 1.2 });
    this.ride.contact.set(0, 0.012);
  }

  grindEnd(quiet) {
    const g = this.grind;
    if (!g) return;
    this.grind = null;
    const now = this.ctx.currentTime;
    g.env.gain.cancelScheduledValues(now); g.env.gain.setTargetAtTime(0, now, 0.03);
    g.src.onended = () => { g.src.disconnect(); g.env.disconnect(); };
    g.src.stop(now + 0.3);
    if (!quiet && !this.paused) this.hit('hit' + g.name, GRINDS[g.material].hit * 0.4, { rate: 1.12 });
  }

  boostStart() {
    if (this.jet || this.paused) return;
    const ctx = this.ctx, now = ctx.currentTime;
    this.whoosh({ level: 0.42, from: 260, to: 2600, q: 0.9, rise: 0.22, fall: 0.22, pan: -0.35, panTo: 0.35 });
    this.tone({ from: midiToHz(this.music.chordTone(-8)), to: midiToHz(this.music.chordTone(-4)), level: 0.26, rise: 0.08, fall: 0.22, slide: 0.12, type: 'triangle', cut: 700, out: this.hits });
    [0, 2, 4, 6].forEach((n, i) => this.ring('bell', this.music.chordTone(n + 2), 0.11, 0.05 + i * 0.045, -0.4 + 0.25 * i));
    // A steady rush of air underneath for as long as the boost lasts.
    const src = ctx.createBufferSource(); src.buffer = this.kit.get('wind'); src.loop = true; src.playbackRate.value = 1.3;
    const f = filter(ctx, 'bandpass', 700, 0.7), env = gain(ctx, 0, this.hits);
    f.frequency.setTargetAtTime(1500, now, 0.3); env.gain.setTargetAtTime(0.26, now, 0.2);
    src.connect(f); f.connect(env); src.start(now, Math.random() * 5);
    this.jet = { src, f, env };
  }

  boostEnd() {
    const j = this.jet;
    if (!j) return;
    this.jet = null;
    const now = this.ctx.currentTime;
    j.env.gain.cancelScheduledValues(now); j.env.gain.setTargetAtTime(0, now, 0.18);
    j.f.frequency.cancelScheduledValues(now); j.f.frequency.setTargetAtTime(420, now, 0.2);
    j.src.onended = () => { j.src.disconnect(); j.f.disconnect(); j.env.disconnect(); };
    j.src.stop(now + 1.4);
    if (!this.paused) this.whoosh({ level: 0.13, from: 1500, to: 350, q: 0.8, rise: 0.05, fall: 0.2 });
  }

  nearMiss(pan = 0) { // branches rushing past one ear: higher as it comes, lower as it goes
    pan = clamp(pan, -1, 1);
    this.whoosh({ level: 1.3, from: 1300, to: 420, q: 0.9, rise: 0.055, fall: 0.075, pan: pan * 0.35, panTo: pan * 0.95 });
    this.whoosh({ level: 0.34, from: 3600, to: 1900, q: 0.8, rise: 0.05, fall: 0.05, pan: pan * 0.5, panTo: pan });
  }

  // ----- Rewards. All of these take their notes from the chord the band is playing. -----

  star(streak = 0) {
    this.side = -this.side;
    const n = clamp(Math.floor(streak), 0, 60);
    const step = (n <= 12 ? n : 10 + (n - 12) % 3) - 2;       // at the top, dance between the last few notes
    const pan = this.side * 0.35, m = this.music, soft = 1 - 0.032 * Math.min(12, n);  // high notes cut through more
    this.ring('bell', m.rung(step), 0.27 * soft, 0, pan);
    this.ring('bell', m.rung(step + 2), 0.19 * soft, 0.055, -pan * 0.6);
    this.ring('pluck', m.rung(step), 0.15 * soft, 0, pan * 0.5);
    if (n >= 5) this.ring('bell', m.rung(step - 3), 0.10, 0.11, -pan);       // a warm echo below fills it out
  }

  trick(points = 100, mult = 1) {
    const m = this.music, size = clamp(Math.log2(Math.max(50, points) / 50) / 6, 0, 1); // 50 -> 0, 3200 -> 1
    const count = 3 + Math.round(3 * size), notes = [];
    for (let i = 0; i < count; i++) {
      const note = m.chordTone(4 + i), last = i === count - 1, pan = (i % 2 ? 1 : -1) * 0.3;
      const chord = [['pluck', note, 0.28 + 0.02 * size, pan], ['bell', note + (mult >= 2 ? 12 : 0), 0.09 + 0.02 * size, -pan]];
      if (last) for (let k = 1; k <= Math.min(3, Math.floor(mult)); k++) chord.push(['keys', m.chordTone(4 + i - 2 * k), 0.17 + 0.05 * size, (k - 2) * 0.3]);
      notes.push(chord);
    }
    this.run(notes, size > 0.6 ? 0.5 : 1);
    if (size > 0.45) this.swell(0.10 + 0.10 * size, 0.3 + 0.3 * size);
  }

  // A warm chord that blooms and fades behind the bigger rewards.
  swell(level, seconds, at = 0) {
    const t = this.ctx.currentTime + at;
    for (let i = 0; i < 4; i++) {
      const midi = this.music.chordTone(i + 2), z = this.kit.nearest('pad', midi), ctx = this.ctx;
      const src = ctx.createBufferSource(); src.buffer = this.kit.get(z.key); src.loop = true;
      src.playbackRate.value = Math.pow(2, (midi - z.midi) / 12);
      const f = filter(ctx, 'lowpass', 700, 0.4), env = gain(ctx, 0, this.stings);
      f.frequency.setTargetAtTime(3400, t, seconds * 0.35); f.frequency.setTargetAtTime(900, t + seconds, 0.3);
      env.gain.setTargetAtTime(level, t, 0.05); env.gain.setTargetAtTime(0, t + seconds, 0.32);
      src.connect(f); f.connect(env);
      this.music.launch([src], [f, env], t, t + seconds + 2);
    }
  }

  stokeFull() {
    const m = this.music, s = m.stepTime() / 2;
    for (let i = 0; i < 8; i++) {
      this.ring(i % 2 ? 'bell' : 'pluck', m.chordTone(3 + i), 0.13 + 0.018 * i, i * s, (i % 2 ? 1 : -1) * (0.15 + 0.05 * i));
    }
    this.whoosh({ level: 0.2, from: 400, to: 3800, q: 0.8, rise: 8 * s, fall: 0.07, pan: -0.3, panTo: 0.3 });
    this.hit('boom', 0.21, { at: 8 * s, rate: Math.pow(2, (m.bassRoot() - 33) / 12) });
    this.hit('crash', 0.13, { at: 8 * s });
    for (let i = 0; i < 3; i++) this.ring('bell', m.chordTone(9 + i), 0.15, 8 * s + i * 0.012, (i - 1) * 0.5);
    this.swell(0.22, 0.7, 7 * s);
    m.dip(0.22, 0.7);
  }

  gate(ok = true) {
    const m = this.music;
    if (ok) {
      this.ring('pluck', m.rung(3), 0.34, 0, -0.15); this.ring('pluck', m.rung(5), 0.34, 0.075, 0.15);
      this.ring('bell', m.rung(8), 0.10, 0.075, 0.15);
      this.whoosh({ level: 0.10, from: 900, to: 1900, q: 1, rise: 0.03, fall: 0.06 });
    } else { // a gentle "bup-bup" downwards: noticed, not a telling-off
      this.tone({ from: midiToHz(m.chordTone(1)), level: 0.24, fall: 0.055, type: 'triangle', cut: 850 });
      this.tone({ from: midiToHz(m.chordTone(0) - 5), level: 0.24, fall: 0.09, at: 0.12, type: 'triangle', cut: 700 });
    }
  }

  countdown(n = 3) {
    const m = this.music;
    if (n > 0) {
      const note = m.chordTone(3);
      this.ring('keys', note, 0.22); this.ring('pluck', note, 0.30); this.hit('rim', 0.08);
      return;
    }
    // GO: the beat starts exactly here.
    this.setMood('ride'); m.downbeat();
    [2, 4, 5, 7].forEach((k, i) => { this.ring('keys', m.chordTone(k), 0.27, 0, (i - 1.5) * 0.3); this.ring('pluck', m.chordTone(k + 1), 0.2, i * 0.01, (1.5 - i) * 0.3); });
    this.ring('bell', m.chordTone(8), 0.18);
    this.hit('boom', 0.25, { rate: Math.pow(2, (m.bassRoot() - 33) / 12) });
    this.hit('crash', 0.13);
  }

  goal() { // the soundtrack's own three-note climb, answered from above
    const m = this.music;
    this.run([4, 5, 7, 9].map((k, i) => [['pluck', m.chordTone(k), 0.34, (i - 1.5) * 0.2], ['bell', m.chordTone(k) + 12, 0.10, (1.5 - i) * 0.2]]), 1);
    this.swell(0.16, 0.75);
    m.dip(0.15, 0.7);
  }

  medal(rank = 3) {
    const m = this.music, shine = 4 - clamp(rank, 1, 3), s = m.stepTime();   // gold 3, silver 2, bronze 1
    const climb = [[4, 5, 6], [4, 5, 7, 8], [4, 5, 7, 8, 10]][shine - 1];
    this.run(climb.map((k, i) => [['keys', m.chordTone(k), 0.32, (i % 2 ? 0.2 : -0.2)], ['bell', m.chordTone(k) + 12, 0.08 + 0.02 * shine, (i % 2 ? -0.3 : 0.3)]]), 1);
    const end = climb.length * s;
    this.swell(0.13 + 0.05 * shine, 0.6 + 0.45 * shine, end * 0.6);
    this.hit('boom', 0.10 + 0.045 * shine, { at: end, rate: Math.pow(2, (m.bassRoot() - 33) / 12) });
    if (shine >= 2) this.hit('crash', 0.05 * shine, { at: end });
    if (shine === 3) for (let i = 0; i < 6; i++) this.ring('bell', m.chordTone(9 + (i * 5) % 7), 0.07, end + 0.1 + i * s * 0.5, (i % 2 ? 1 : -1) * 0.6);
    m.dip(0.12 + 0.07 * shine, 0.7 + 0.3 * shine);
  }

  levelUp() {
    const m = this.music;
    this.run([0, 1, 2, 3, 5, 7].map((k, i) => [['pluck', m.rung(k), 0.26 + 0.015 * i, (i - 2.5) * 0.15], ['bell', m.rung(k) + 12, 0.05 + 0.012 * i, (2.5 - i) * 0.15]]), 0.5);
    this.swell(0.22, 1.1, 0.2);
    this.whoosh({ level: 0.10, from: 700, to: 3200, q: 0.8, rise: 0.4, fall: 0.12 });
    m.dip(0.18, 0.9);
  }

  finish() { // the band comes home: it moves to the ending now, and we play a flourish on top
    const m = this.music;
    this.boostEnd(); this.grindEnd();
    this.setMood('finish'); m.downbeat();
    [0, 2, 3, 5, 6, 8, 10].forEach((k, i) => this.ring(i % 2 ? 'bell' : 'keys', m.chordTone(k + 2), 0.28 - 0.02 * i, i * m.stepTime(), (i % 2 ? 1 : -1) * 0.35));
    this.swell(0.22, 1.6);
    this.hit('boom', 0.25, { rate: Math.pow(2, (m.bassRoot() - 33) / 12) });
    this.hit('crash', 0.15);
  }

  ui(kind = 'tap') {
    const m = this.music;
    if (kind === 'open' || kind === 'close') {
      const up = kind === 'open';
      this.ring('keys', m.rung(up ? 1 : 3), 0.13, 0, -0.1); this.ring('keys', m.rung(up ? 3 : 1), 0.13, 0.07, 0.1);
    } else {
      this.tone({ from: 1150, to: 720, level: 0.09, rise: 0.002, fall: 0.012, slide: 0.01 });
      this.ring('pluck', m.rung(2), 0.10);
    }
  }
}

// A sound should never be able to break the game: before start() these do nothing at all,
// and if something does go wrong it's reported once and the game carries on.
const NEEDS_SOUND = ['star', 'jump', 'land', 'crash', 'grab', 'grindStart', 'grindEnd', 'trick', 'boostStart', 'boostEnd',
  'stokeFull', 'nearMiss', 'gate', 'countdown', 'goal', 'medal', 'levelUp', 'ui', 'finish', 'tick'];
let warned = false;
function guard(name, needsSound) {
  const original = Sound.prototype[name];
  Sound.prototype[name] = function (a, b) {
    if (needsSound && !this.ctx) return;
    try { original.call(this, a, b); } catch (err) {
      if (!warned) { warned = true; console.warn(`Sound: ${name} failed`, err); }
    }
  };
}
for (const name of NEEDS_SOUND) guard(name, true);
for (const name of ['start', 'update', 'setMood', 'setPaused', 'setVolumes']) guard(name, false);
