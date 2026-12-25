// The soundtrack. There are no recordings here: the instruments are built from maths
// when the page loads, and the band plays live, following how you ride.
//
// How it works, top to bottom:
//   1. SONGBOOK: chords, tunes and drum patterns, written out by hand
//   2. The workshop: each drum hit, pluck and pad is worked out once and kept as a short
//      sound in memory (the "kit"). Playing it back later costs a phone almost nothing.
//   3. Music: the band leader. Forty times a second it looks a fraction of a second ahead
//      and books the next notes on the audio clock, which keeps perfect time.

// ---------- Tweak me ----------

// Beats per minute for each part of the game.
const BPM = { title: 88, ride: 98, lift: 84, finish: 88 };

// How late every second 16th note lands: 0 is dead straight, 0.33 is a full shuffle.
const SWING = { title: 0.1, ride: 0.12, lift: 0.26, finish: 0.1 };

// The band joins in as "intensity" (0..1) climbs past these marks:
// 1 plucks + soft bass, 2 light beat, 3 full groove + lead, 4 driving, 5 breakbeat.
const LEVELS = [0.10, 0.22, 0.38, 0.56, 0.74];
const LEVEL_SLACK = 0.09;   // it has to fall this far below a mark before a layer leaves again
const ENERGY_UP = 1.2;      // seconds for the band to react to more excitement...
const ENERGY_DOWN = 6;      // ...and to calm down again

// Fader for each part of the band. 1 is "as built".
const MIX = {
  pad: 0.108, glass: 0.06, keys: 0.17, pluck: 0.30, bell: 0.135, lead: 0.078,
  bass: 0.17, kick: 0.36, snare: 0.37, hats: 0.20, cymbals: 0.17, toms: 0.27, crackle: 0.11,
};
const REVERB_LEVEL = 0.85;
const DELAY_LEVEL = 0.55;

// Each new song moves to a fresh key (in semitones from D), so an hour never sounds the same.
const KEYS = [0, 3, -2, 1, -3, 2];

const LOOKAHEAD = 0.13;     // seconds of music booked in advance (stretches to 0.35 if the game is stuttering)
export const TICK_MS = 25;  // how often we top it up

// ---------- 1. Songbook ----------
// Notes are MIDI numbers: 60 is middle C, +1 is a semitone, +12 an octave. All in D major.
// "bass" is the low note, "pad" the four notes held above it. Neighbouring chords share
// notes or move by a step, which is what makes the changes feel smooth.
// "sweet" lists five notes per octave that sound good over the chord whatever order you
// play them in; that's the ladder the stars climb.
const EASY = [0, 2, 4, 7, 9], BRIGHT = [2, 4, 7, 9, 11];
const CHORDS = {
  G9:  { bass: 31, pad: [59, 62, 66, 69], sweet: EASY },
  Glyd:{ bass: 31, pad: [59, 61, 66, 69], sweet: BRIGHT },   // the wide-open, big-sky one
  Gadd:{ bass: 31, pad: [59, 62, 67, 69], sweet: EASY },
  D_F: { bass: 30, pad: [57, 62, 64, 69], sweet: EASY },     // D with F# in the bass
  Dadd:{ bass: 38, pad: [57, 62, 64, 66], sweet: EASY },
  Dmaj:{ bass: 38, pad: [57, 61, 64, 66], sweet: BRIGHT },
  Bm11:{ bass: 35, pad: [57, 62, 64, 66], sweet: EASY },
  Bm9: { bass: 35, pad: [57, 61, 62, 66], sweet: EASY },
  Em9: { bass: 40, pad: [55, 62, 66, 71], sweet: EASY },
  Asus:{ bass: 33, pad: [57, 62, 64, 71], sweet: EASY },
  Aadd:{ bass: 33, pad: [57, 61, 64, 71], sweet: BRIGHT },
  A_C: { bass: 37, pad: [57, 61, 64, 69], sweet: BRIGHT },   // A with C# in the bass
  Fm7: { bass: 30, pad: [57, 61, 64, 69], sweet: BRIGHT },
};

// Each section is 8 bars: one chord per bar, plus one or two tunes that fit them.
// Tunes are written degree:length. Degree 1 is the home note, 8 the same note an octave up,
// "-" a rest. Lengths are in 16th notes, so each bar adds up to 16.
const SECTIONS = {
  A: { // the main theme: a three-note climb that keeps coming back
    chords: 'G9 G9 D_F D_F Bm11 Bm11 Asus Aadd',
    tunes: [
      '5:3 6:3 8:10 | -:10 6:2 5:4 | 3:3 5:3 6:10 | -:8 5:4 3:4 | 5:3 6:3 8:6 9:4 | 10:6 9:2 8:8 | 9:6 8:2 6:8 | 7:8 5:4 6:4',
      '10:6 9:2 8:4 5:4 | 6:10 -:2 5:2 6:2 | 8:6 7:2 5:8 | -:4 3:2 5:2 6:6 7:2 | 8:6 9:2 10:8 | 9:4 8:4 6:8 | 5:6 6:2 9:8 | 7:12 -:4',
    ],
  },
  B: { // busier, chords move every bar
    chords: 'Em9 G9 Dadd A_C Em9 G9 Bm11 Aadd',
    tunes: [
      '6:2 6:4 8:2 6:4 5:2 3:2 | 5:6 6:10 | 5:2 5:4 6:2 5:4 3:2 2:2 | 2:6 5:6 -:2 5:2 | 6:2 6:4 8:2 9:4 8:2 6:2 | 8:6 10:10 | 9:4 8:4 7:4 6:4 | 6:8 7:4 5:4',
      '-:6 6:2 8:4 9:4 | 10:6 9:2 6:8 | -:6 5:2 6:4 8:4 | 9:6 7:2 5:8 | -:6 6:2 8:4 9:4 | 10:6 12:2 10:8 | 9:2 8:4 7:2 8:8 | 9:6 7:10',
    ],
  },
  C: { // the breakdown: drums drop out and the view opens up
    chords: 'Glyd Glyd Aadd Aadd Fm7 Fm7 Bm11 Bm9',
    tunes: [
      '10:16 | 9:8 7:8 | 9:12 7:4 | 6:16 | 7:12 9:4 | 5:16 | 6:6 7:2 8:8 | 3:16',
      '5:8 7:8 | 10:12 9:4 | 7:16 | -:8 6:4 7:4 | 9:16 | 7:8 5:8 | 8:12 7:4 | 6:16',
    ],
  },
  D: { // the drop: the big, driving tune
    chords: 'Bm11 G9 D_F Aadd Bm11 G9 D_F Aadd',
    tunes: [
      '10:3 9:3 8:4 6:2 8:4 | 8:3 6:3 5:10 | 10:3 9:3 8:4 5:2 8:4 | 9:3 7:3 6:10 | 10:3 9:3 8:4 9:2 10:4 | 12:6 10:2 9:8 | 8:3 9:3 10:10 | 9:8 7:8',
      '-:4 6:2 8:2 10:6 9:2 | 8:10 -:2 9:2 8:2 | 5:6 8:2 9:8 | -:4 7:2 9:2 6:8 | -:4 6:2 8:2 10:6 12:2 | 13:6 12:2 10:8 | 9:4 8:4 5:8 | 7:6 8:2 9:8',
    ],
  },
  E: { // calm: the bass walks down one step at a time
    chords: 'Dmaj Dmaj A_C A_C Bm11 Bm11 Gadd Gadd',
    tunes: [
      '5:6 3:2 2:8 | -:12 1:2 2:2 | 2:6 5:10 | -:16 | 8:6 7:2 5:8 | -:12 3:2 5:2 | 6:10 -:2 5:4 | 3:16',
      '-:4 5:4 6:4 3:4 | 5:16 | -:4 5:4 7:4 2:4 | 5:16 | -:4 5:4 8:4 3:4 | 5:16 | 6:4 5:4 3:8 | 2:16',
    ],
  },
  Z: { // the end of a run: comes home to D and stays there
    chords: 'G9 Aadd Dadd Dadd Gadd Gadd Dadd Dadd',
    tunes: ['10:6 9:2 8:8 | 9:6 7:2 5:8 | 8:16 | -:16 | 6:6 5:2 3:8 | -:16 | 5:6 3:2 1:8 | -:16'],
  },
};

// The order of sections. While riding, each song is one of these, then the key changes.
const FORMS = {
  title: ['E', 'E', 'C', 'A'],
  lift: ['E', 'A', 'C', 'E'],
  finish: ['Z', 'E'],
  ride: [
    ['A', 'A', 'B', 'A', 'C', 'D', 'D', 'B'],
    ['E', 'A', 'B', 'D', 'C', 'D', 'A', 'B'],
    ['B', 'A', 'D', 'B', 'C', 'A', 'D', 'D'],
  ],
};

// Plucked patterns, two bars of 16ths. Numbers climb the notes of the chord; "." is silence.
const PLUCKS = {
  sparse: ['0.....2.....4.....3.....2.......', '..2...4.....3...0.....2...5.....', '0.....3.2.........1.....4.3.....'],
  flowing: ['0..2..4.0..3..5.0..2..4.6..5..3.', '0.2.4.2.5.2.4.3.0.2.4.2.6.4.3.2.', '2..4..5.2..4..3.1..3..5.4..3..2.'],
  rolling: ['0.2402.4025.4.2.0.2402.4062.5.4.', '024.024.024.024.035.035.035.0364', '0.4.2402.5.24.3.0.4.2402.6.35.4.'],
};

// Bass lines, one bar: r root, o octave up, f fifth, a step towards the next chord,
// "-" hold, "." silence.
const BASSES = [
  ['r---------------'],
  ['r---------------', 'r---------r-----'],
  ['r-----r---o-r...', 'r--r--..r-o---f-', 'r-----..o---r-a-'],
  ['r-r..rr-r-.ro-r-', 'r--r--r-..r-o-a-', 'r-r.o-r-r-.rf-a-'],
  ['r-rr..r-.rr-o-a-', 'r-.rr-o-r-.rf-r-', 'r-r.r-o..rr-f-a-'],
];

// Drum patterns, two bars of 16ths: X loud, x normal, o a quiet "ghost" note.
const BEATS = {
  light: [
    { kick: 'x.........o.....x.......o.x.....', rim: '........x...............x.....o.', hat: '..o...o...o...o...o...o...o..oo.' },
    { kick: 'x.....o.........x.........x.....', rim: '........x...............x.......', hat: 'o.o.o.o.o.o.o.o.o.o.o.o.o.o.ooo.' },
  ],
  groove: [ // half-time: one big snare in the middle of each bar
    { kick: 'X.....x...x.....X..x......x...o.', snare: '........X..............oX......o', hat: 'x.oxo.x.x.oxo.xox.oxo.x.x.oxo.oo', open: '..............................x.' },
    { kick: 'X..x......x..x..X.....x...x.....', snare: '........X......o........X.......', hat: 'x.x.x.xox.x.x.x.x.x.xox.x.x.x.xo', open: '......x.........................' },
  ],
  drive: [ // snare on two and four
    { kick: 'X..x..x...x..x..X..x..x...x...x.', snare: '....X.......X.......X.......X..o', hat: 'x.oxx.oxx.oxx.oxx.oxx.oxx.oxx.ox', open: '..x...........x...x...........x.' },
    { kick: 'X.....x.x.x.....X.....x.x..x..x.', snare: '....X..o....X.......X..o....X.o.', hat: 'x.xox.xox.xox.xox.xox.xox.xox.xo', open: '..............x...............x.' },
  ],
  breaks: [ // chopped breakbeats
    { kick: 'X.x.......xx....X.x.......x.....', snare: '....X..o.o..X..o....X..o.o....X.', hat: 'x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.', open: '..............x...........x.....' },
    { kick: 'X.x...x...x..x..X.x...x..x....x.', snare: '....X..o.o.oX..o....X..o.o.oX.oo', hat: 'xoxoxoxoxoxoxoxoxoxoxoxoxoxoxoxo', open: '......x.........................' },
    { kick: 'X.....x..xx.....X..x....x.x.....', snare: '....X..o.o..X.o..o..X..o.o..X..X', hat: 'x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.x.', open: '......x...............x.......x.' },
  ],
  lofi: [
    { kick: 'x......x..x.....x.....ox..x.....', rim: '....x.......x..o....x.......x...', hat: 'x.x.x.xox.x.x.x.x.x.x.xox.xox.x.' },
    { kick: 'x.....x.........x..x..x.........', rim: '....x.......x.......x..o....x...', hat: 'x.x.x.x.x.xox.x.x.x.x.x.x.xox.x.' },
  ],
};

// Fills replace the last half of a bar. "t" patterns use three tuned toms (2 high .. 0 low).
const FILLS = {
  small: [
    { kick: 'x...............', snare: '....X.o.X..oX.oo' },
    { kick: 'X.x.....x.......', snare: '....X.....X.X.X.' },
    { kick: 'X.....x.........', snare: '....X...........', toms: '........2..1..0.' },
  ],
  big: [
    { kick: 'X.....x.x.......', snare: '....X...oooxxxXX', toms: '............2.1.' },
    { kick: 'X.x...x.........', snare: '....X.......X...', toms: '......2.2.1.1.00' },
    { kick: 'X..x..x.........', snare: '....X..xX..xX.XX' },
  ],
};

const SCALE = [0, 2, 4, 5, 7, 9, 11];       // the major scale, in semitones
const HOME = 62;                            // D4, "degree 1" of the tunes
const degree = (d) => HOME + SCALE[(d - 1) % 7] + 12 * Math.floor((d - 1) / 7);
const stepBelow = (midi) => midi - (SCALE.includes((midi - 1 - HOME + 120) % 12) ? 1 : 2);

// Turn the written-out sections into lists the band can read.
const BOOK = {};
for (const name in SECTIONS) {
  BOOK[name] = {
    chords: SECTIONS[name].chords.split(' ').map((c) => CHORDS[c]),
    tunes: SECTIONS[name].tunes.map((tune) => tune.split('|').map((bar) => {
      const notes = []; let step = 0;
      for (const word of bar.trim().split(' ')) {
        const [d, len] = word.split(':');
        if (d !== '-') notes.push({ step, midi: degree(+d), len: +len });
        step += +len;
      }
      return notes;
    })),
  };
}

// ---------- 2. The workshop ----------

const RATE = 48000;        // samples per second for drums and plucks
const PAD_RATE = 24000;    // pads are soft and dark, so half of that is plenty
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

function buildKick(soft) {
  const rand = dice(1), out = new Float32Array(RATE * 0.42), click = noise(out.length, rand);
  let ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    // The note dives from a knock down to a deep thud: that fall IS the kick drum.
    const f = 51 + (soft ? 60 : 105) * Math.exp(-t / 0.042) + (soft ? 0 : 230) * Math.exp(-t / 0.007);
    ph += TAU * f / RATE;
    const env = Math.min(1, t / 0.0015) * Math.exp(-Math.max(0, t - 0.035) / (soft ? 0.09 : 0.105));
    out[i] = Math.tanh((soft ? 1.1 : 1.7) * Math.sin(ph) * env);
    click[i] *= Math.exp(-t / 0.003) * Math.min(1, i / (soft ? 90 : 30));
  }
  eq(click, 'bandpass', soft ? 900 : 2800, 0.5);
  if (soft) eq(click, 'lowpass', 1600);
  for (let i = 0; i < out.length; i++) out[i] += click[i] * (soft ? 0.15 : 0.8);
  return finishHit(out);
}

function buildSnare(seed, kind) { // kind: 'full', 'ghost' (soft and dark) or 'clap'
  const rand = dice(seed), len = Math.floor(RATE * (kind === 'ghost' ? 0.16 : 0.34));
  const out = new Float32Array(len), wires = noise(len, rand), clap = noise(len, rand);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / RATE;
    ph += TAU * (178 + 95 * Math.exp(-t / 0.011)) / RATE;
    out[i] = Math.sin(ph) * Math.exp(-t / 0.065) * 0.9 + Math.sin(ph * 1.83) * Math.exp(-t / 0.035) * 0.35;
    wires[i] *= Math.min(1, t / 0.001) * (0.85 * Math.exp(-t / 0.06) + 0.16 * Math.exp(-t / 0.13));
    // A clap is several hands landing a few milliseconds apart.
    let hands = 0;
    for (const at of [0, 0.011, 0.021]) if (t >= at) hands += Math.exp(-(t - at) / 0.005);
    if (t > 0.029) hands += 0.75 * Math.exp(-(t - 0.029) / 0.075);
    clap[i] *= hands;
  }
  eq(eq(wires, 'highpass', 750), 'peaking', 1900, 0.8, 4);
  eq(wires, 'lowpass', kind === 'ghost' ? 4200 : 11500);
  eq(eq(clap, 'bandpass', 1350, 0.8), 'highpass', 600);
  for (let i = 0; i < len; i++) {
    out[i] = Math.tanh(1.25 * (out[i] * (kind === 'clap' ? 0.4 : 0.55) + wires[i] * 1.05 + (kind === 'clap' ? clap[i] * 1.5 : 0)));
  }
  return finishHit(out);
}

function buildRim() {
  const rand = dice(20), out = new Float32Array(RATE * 0.14);
  partials(out, [{ f: 1690, a: 0.5, d: 0.011 }, { f: 830, a: 0.7, d: 0.018 }, { f: 415, a: 0.6, d: 0.026 }], rand, 0.0008);
  return finishHit(eq(out, 'lowpass', 5200));
}

// Metal: many unrelated high notes at once, plus a little noise.
function buildMetal(seed, seconds, decay, lo, hi, count, noisy, attack) {
  const rand = dice(seed), out = new Float32Array(RATE * seconds), hiss = noise(out.length, rand), list = [];
  for (let i = 0; i < count; i++) list.push({ f: lo * Math.pow(hi / lo, rand()), a: 0.3 + rand(), d: decay * (0.5 + rand()) });
  partials(out, list, rand, attack);
  eq(eq(hiss, 'highpass', lo * 1.3), 'lowpass', hi);
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    out[i] = out[i] / Math.sqrt(count) + hiss[i] * noisy * Math.min(1, t / attack) * Math.exp(-t / (decay * 0.8));
  }
  eq(out, 'highpass', lo);
  return finishHit(out);
}

function buildShaker(seed) {
  const rand = dice(seed), out = noise(Math.floor(RATE * 0.11), rand);
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    out[i] *= t < 0.028 ? Math.pow(Math.sin(t / 0.028 * Math.PI / 2), 3) : Math.exp(-(t - 0.028) / 0.018);
  }
  return finishHit(eq(eq(out, 'bandpass', 7000, 0.9), 'highpass', 3500));
}

function buildTom() { // tuned to A2 (MIDI 45), then re-pitched to fit the chord
  const rand = dice(30), out = new Float32Array(RATE * 0.6), skin = noise(out.length, rand);
  let ph = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE;
    ph += TAU * 110 * (1 + 0.45 * Math.exp(-t / 0.022)) / RATE;
    out[i] = Math.tanh(1.3 * Math.sin(ph) * Math.exp(-t / 0.15) * Math.min(1, t / 0.0015));
    skin[i] *= Math.exp(-t / 0.02);
  }
  eq(skin, 'bandpass', 900, 0.7);
  for (let i = 0; i < out.length; i++) out[i] += skin[i] * 0.5;
  return finishHit(out);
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

// Pads. Instead of stacking oscillators we draw the finished spectrum (each harmonic a
// soft smudge rather than a line) and turn it into sound with one big Fourier transform.
// The result is a huge, slowly shimmering ensemble that loops with no seam.
function inverseFFT(re, im) {
  const n = re.length, cos = new Float64Array(n / 2), sin = new Float64Array(n / 2);
  for (let i = 0; i < n / 2; i++) { cos[i] = Math.cos(TAU * i / n); sin[i] = Math.sin(TAU * i / n); }
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { let t = re[i]; re[i] = re[j]; re[j] = t; t = im[i]; im[i] = im[j]; im[j] = t; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1, jump = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0, w = 0; k < half; k++, w += jump) {
        const a = i + k, b = a + half;
        const xr = re[b] * cos[w] - im[b] * sin[w], xi = re[b] * sin[w] + im[b] * cos[w];
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
      }
    }
  }
}
function buildPad(midi, glassy) {
  const n = 1 << 17, f = midiToHz(midi), rand = dice(midi + (glassy ? 1000 : 0));
  const re = new Float32Array(n), im = new Float32Array(n), bin = PAD_RATE / n;
  const cents = glassy ? 9 : 17;                              // how wide each smudge is
  for (let h = 1; h * f < PAD_RATE * 0.42; h++) {
    const hz = h * f;
    let level = glassy
      ? Math.pow(h, -1.5) * (h % 2 ? 1 : 0.6) + 0.12 * Math.exp(-Math.pow((hz - 1150) / 260, 2))
      : Math.pow(h, -1.05) * (h % 2 ? 1 : 0.75) / (1 + Math.pow(hz / 2300, 2));
    if (level < 1e-4) continue;
    const width = Math.max(bin * 1.5, hz * (Math.pow(2, cents / 1200) - 1));
    const lo = Math.max(1, Math.floor((hz - 3 * width) / bin)), hi = Math.min(n / 2 - 1, Math.ceil((hz + 3 * width) / bin));
    level /= Math.sqrt(width / bin);
    // Left and right share most of their phase down low (solid) and less up high (wide).
    const spread = 0.9 + 1.5 * smooth(hz, 180, 900);
    for (let k = lo; k <= hi; k++) {
      const a = level * Math.exp(-0.5 * Math.pow((k * bin - hz) / width, 2));
      const p = rand() * TAU, q = p + (rand() * 2 - 1) * spread;
      const lr = a * Math.cos(p), li = a * Math.sin(p), rr = a * Math.cos(q), ri = a * Math.sin(q);
      // One transform makes two signals at once: left in the "real" half, right in the other.
      re[k] += lr - ri; im[k] += li + rr;
      re[n - k] += lr + ri; im[n - k] += -li + rr;
    }
  }
  inverseFFT(re, im);
  let sum = 0;
  for (let i = 0; i < n; i++) sum += re[i] * re[i] + im[i] * im[i];
  const g = 0.2 / Math.sqrt(sum / (2 * n));                   // same loudness for every note
  for (let i = 0; i < n; i++) { re[i] *= g; im[i] *= g; }
  return [re, im];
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

function buildCrackle() { // old-record dust, for the lo-fi chairlift version
  const rand = dice(91), n = RATE * 6, out = new Float32Array(n);
  for (let i = 0; i < 90; i++) {
    const at = Math.floor(rand() * (n - 400)), a = Math.pow(rand(), 3) * (rand() < 0.5 ? -1 : 1), d = 3 + rand() * 14;
    for (let k = 0; k < 200; k++) out[at + k] += a * Math.exp(-k / d);
  }
  const hiss = eq(noise(n, rand), 'lowpass', 3000);
  for (let i = 0; i < n; i++) out[i] += hiss[i] * 0.035;
  return finishHit(eq(eq(out, 'highpass', 400), 'lowpass', 5500), 1, 1);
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
    zone('pad', 54, 74, 5, (m) => buildPad(m, false), PAD_RATE);
    zone('glass', 69, 89, 5, (m) => buildPad(m, true), PAD_RATE);
    zone('keys', 50, 86, 4, buildKeys);
    zone('bell', 69, 101, 4, buildBell);
    zone('pluck', 50, 90, 4, buildPluck);
    this.add('kick', () => buildKick(false));
    this.add('kickSoft', () => buildKick(true));
    for (let i = 0; i < 2; i++) {
      this.add('snare' + i, () => buildSnare(2 + i, 'full'));
      this.add('ghost' + i, () => buildSnare(5 + i, 'ghost'));
    }
    for (let i = 0; i < 3; i++) {
      this.add('hat' + i, () => buildMetal(10 + i, 0.09, 0.02, 6200, 13500, 26, 0.5, 0.0008));
      this.add('shaker' + i, () => buildShaker(15 + i));
    }
    this.add('clap', () => buildSnare(8, 'clap'));
    this.add('open', () => buildMetal(13, 0.42, 0.11, 6000, 13000, 30, 0.45, 0.001));
    this.add('ride', () => buildMetal(14, 1.1, 0.3, 3800, 11500, 34, 0.12, 0.001));
    this.add('crash', () => buildMetal(18, 2.4, 0.62, 2600, 12500, 60, 0.4, 0.006));
    this.add('swell', () => buildMetal(19, 2.2, 0.5, 2200, 9500, 60, 0.5, 0.006).reverse());
    this.add('rim', buildRim);
    this.add('tom', buildTom);
    this.add('boom', buildBoom);
    this.add('crackle', buildCrackle);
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

// ---------- 3. The band ----------

const MAX_VOICES = 72;     // notes sounding at once; past this, new ones are skipped

export class Music {
  constructor(ctx, kit, out, seed) {
    this.ctx = ctx; this.kit = kit;
    this.rand = seed === undefined ? Math.random : dice(seed);
    this.voices = 0;
    this.mood = 'title'; this.nextMood = null;
    this.energy = 0; this.wantEnergy = 0; this.air = 0; this.boost = 0;
    this.level = 0; this.paused = false;
    this.song = 0; this.part = 0; this.bar = 0; this.step = 0; this.key = 0;
    this.time = 0; this.playing = false;
    this.pads = [];
    this.chordLog = [];
    this.lastTick = 0; this.ahead = LOOKAHEAD; this.lastLead = null; this.holdBars = 0;
    this.ready = attempt('music', () => { this.build(out); return true; }, false);
  }

  // Wire up the mixing desk.
  build(out) {
    const ctx = this.ctx;
    // Main path: everything -> tone (a gentle treble roll-off for menus and the lift)
    // -> pocket (a small dip that makes room for the snow) -> music volume.
    this.volume = busGain(ctx, 1, out);
    this.duck = busGain(ctx, 1, this.volume);
    this.pocket = busFilter(ctx, 'peaking', 3600, 0.6, this.duck);
    this.tone = busFilter(ctx, 'lowpass', 18000, 0.5, this.pocket);

    // Shared reverb and ping-pong echo. The game's musical sounds use them too, which is
    // what makes a star pickup sound like part of the song.
    this.reverbReturn = busGain(ctx, REVERB_LEVEL, out);
    this.reverbIn = busGain(ctx, 1);
    attempt('reverb', () => {
      const hall = steady(ctx.createConvolver()); hall.normalize = false; hall.buffer = this.kit.get('reverb');
      this.reverbIn.connect(hall); hall.connect(this.reverbReturn);
    });

    this.echoReturn = busGain(ctx, DELAY_LEVEL, out);
    this.echoIn = busGain(ctx, 1); this.echoFeed = busGain(ctx, 0.36); this.echoes = [];
    attempt('echo', () => {
      const a = steady(ctx.createDelay(1.5)), b = steady(ctx.createDelay(1.5));
      const lows = busFilter(ctx, 'highpass', 320, 0.5), highs = busFilter(ctx, 'lowpass', 3000, 0.5);
      this.echoIn.connect(lows); lows.connect(highs); highs.connect(a);
      a.connect(b); b.connect(this.echoFeed); this.echoFeed.connect(lows);   // round and round, quieter each time
      a.connect(panner(ctx, -0.75, this.echoReturn));
      b.connect(panner(ctx, 0.75, this.echoReturn));
      b.connect(busGain(ctx, 0.25, this.reverbIn));
      this.echoes = [a, b];
    });

    // Music volume also has to hold back what we send to those effects.
    this.toReverb = busGain(ctx, 1, this.reverbIn);
    this.toEcho = busGain(ctx, 1, this.echoIn);

    // Melodic instruments share a slow tape-style pitch drift.
    this.wow = gain(ctx, 0.0002); this.flutter = gain(ctx, 0.00002);
    this.lfo(0.63, this.wow); this.lfo(5.7, this.flutter);
    const tape = attempt('tape wobble', () => {
      const d = steady(ctx.createDelay(0.05)); d.delayTime.value = 0.012; d.connect(this.tone);
      this.wow.connect(d.delayTime); this.flutter.connect(d.delayTime);
      return d;
    }, this.tone);

    // Pads and melodic parts "breathe" with the kick: each kick dips this gain for a moment.
    const shine = busFilter(ctx, 'highshelf', 1900, 0.7, tape); shine.gain.value = 2;    // a little presence for phone speakers
    const clear = busFilter(ctx, 'peaking', 460, 0.8, shine); clear.gain.value = -2;    // keeps the middle from getting muddy
    this.pump = busGain(ctx, 1, clear);
    this.softPump = busGain(ctx, 1, clear);

    this.padTone = busFilter(ctx, 'lowpass', 1400, 0.4, this.pump);
    this.padSweep = gain(ctx, 220, this.padTone.frequency); this.lfo(0.047, this.padSweep);
    this.pluckTone = busFilter(ctx, 'lowpass', 2600, 0.5, this.softPump);
    this.pluckSweep = gain(ctx, 500, this.pluckTone.frequency); this.lfo(0.031, this.pluckSweep);

    // Drums and bass go through high-passes that rise when you leave the ground.
    this.drumLift = busFilter(ctx, 'highpass', 20, 0.6, this.tone);
    this.drumTone = busFilter(ctx, 'lowpass', 18000, 0.5, this.drumLift);
    this.bassLift = busFilter(ctx, 'highpass', 20, 0.6, this.tone);
    for (const f of [this.drumLift, this.bassLift]) if (f.frequency.automationRate) f.frequency.automationRate = 'a-rate'; // these snap back fast
    this.bassPump = busGain(ctx, 1, this.bassLift);
    // Gentle overdrive adds overtones to the bass, so it can be heard on speakers too small to play it.
    const warm = shaper(ctx, (x) => Math.tanh(2.2 * x) / 2.2, this.bassPump);
    this.drumRoom = busGain(ctx, 0.1, this.toReverb);

    // name: [fader, where it goes, reverb send, echo send]
    const strips = {
      pad: [MIX.pad, this.padTone, 0.30, 0], glass: [MIX.glass, this.pump, 0.9, 0.25],
      keys: [MIX.keys, this.softPump, 0.32, 0.3], pluck: [MIX.pluck, this.pluckTone, 0.28, 0.34],
      bell: [MIX.bell, this.softPump, 0.55, 0.45], lead: [MIX.lead, this.softPump, 0.42, 0.36],
      bass: [MIX.bass, warm, 0, 0], kick: [MIX.kick, this.drumLift, 0, 0],
      snare: [MIX.snare, this.drumTone, 0, 0.03], hats: [MIX.hats, this.drumTone, 0.03, 0],
      cymbals: [MIX.cymbals, this.drumTone, 0.35, 0.05], toms: [MIX.toms, this.drumTone, 0.12, 0.05],
      crackle: [0, this.tone, 0, 0],
    };
    this.bus = {}; this.fader = {};
    for (const name in strips) {
      const [level, to, rev, echo] = strips[name];
      const g = this.bus[name] = busGain(ctx, level, to);
      if (rev) g.connect(busGain(ctx, rev, this.toReverb));
      if (echo) g.connect(busGain(ctx, echo, this.toEcho));
      this.fader[name] = new Knob(ctx, g.gain, 0.5, level);
    }
    this.bus.snare.connect(this.drumRoom);

    const dust = ctx.createBufferSource(); dust.buffer = this.kit.get('crackle'); dust.loop = true;
    dust.connect(this.bus.crackle); dust.start();
    this.vibrato = gain(ctx, 1); this.lfo(5.1, this.vibrato);

    this.knob = {
      tone: new Knob(ctx, this.tone.frequency, 0.25), duck: new Knob(ctx, this.duck.gain, 0.25),
      pocket: new Knob(ctx, this.pocket.gain, 0.3), pad: new Knob(ctx, this.padTone.frequency, 0.35),
      pluck: new Knob(ctx, this.pluckTone.frequency, 0.3), drumLift: new Knob(ctx, this.drumLift.frequency, 0.05),
      drumTone: new Knob(ctx, this.drumTone.frequency, 0.3),
      bassLift: new Knob(ctx, this.bassLift.frequency, 0.06), drumRoom: new Knob(ctx, this.drumRoom.gain, 0.12),
      reverb: new Knob(ctx, this.reverbReturn.gain, 0.25), feed: new Knob(ctx, this.echoFeed.gain, 0.15),
      wow: new Knob(ctx, this.wow.gain, 1), flutter: new Knob(ctx, this.flutter.gain, 1),
      volume: new Knob(ctx, this.volume.gain, 0.05), toReverb: new Knob(ctx, this.toReverb.gain, 0.05),
      toEcho: new Knob(ctx, this.toEcho.gain, 0.05),
    };
    this.setEchoTime(0);
  }

  lfo(hz, to) {
    const o = this.ctx.createOscillator(); o.frequency.value = hz; o.connect(to); o.start();
  }

  // ----- Talking to the band -----

  start() {
    if (this.playing || !this.ready) return;
    this.playing = true;
    this.time = this.ctx.currentTime + 0.06;
    this.lastTick = this.ctx.currentTime;
    this.beginMood(this.nextMood || this.mood, this.time);
    this.nextMood = null;
  }

  setMood(mood) {
    if (!FORMS[mood]) return;
    if (!this.playing) { this.mood = mood; return; }
    this.nextMood = mood === this.mood ? null : mood;
  }

  setVolume(v) { if (!this.ready) return; this.knob.volume.set(v); this.knob.toReverb.set(v); this.knob.toEcho.set(v); }
  setPaused(on) { this.paused = on; }

  // Called every frame with how the ride is going.
  follow(intensity, air, boost, snow) {
    if (!this.ready) return;
    this.wantEnergy = intensity; this.air = air; this.boost = boost ? 1 : 0;
    this.knob.pocket.set(-3.5 * snow);
    this.shape();
  }

  // Dip the music for a moment so something important can be heard.
  dip(amount, seconds) {
    if (!this.ready) return;
    const g = this.duck.gain, now = this.ctx.currentTime;
    g.setTargetAtTime(this.knob.duck.aim * (1 - amount), now, 0.02);
    g.setTargetAtTime(this.knob.duck.aim, now + seconds, 0.35);
  }

  // A wipeout: the record slows and goes underwater, then the band picks itself up.
  wipeout() {
    if (!this.ready) return;
    const now = this.ctx.currentTime, f = this.tone.frequency;
    f.setTargetAtTime(420, now, 0.07);
    f.setTargetAtTime(this.knob.tone.aim, now + 1.1, 0.5);
    this.wow.gain.setTargetAtTime(0.0016, now, 0.05);
    this.wow.gain.setTargetAtTime(this.knob.wow.aim, now + 0.9, 0.3);
    this.dip(0.35, 0.9);
    this.wantEnergy *= 0.3; this.energy *= 0.45;
    this.holdBars = 0;
  }

  // Landing after real airtime: the low end slams back in with a deep note and a splash.
  drop(size) {
    if (!this.ready) return;
    const now = this.ctx.currentTime;
    this.air = 0;
    this.knob.drumLift.set(20, 0.006); this.knob.bassLift.set(20, 0.01);
    if (this.mood !== 'ride' || size <= 0) return;
    this.sample('boom', now, 0.5 * size, this.bus.bass, 0, Math.pow(2, (this.bassRoot() - 33) / 12));
    if (this.level >= 1 && size > 0.35) this.sample('crash', now, 0.75 * size, this.bus.cymbals, 0.15);
    this.pumpNow(now, 0.4 * size);
  }

  // Start a fresh bar this instant (used for GO, so the beat lands exactly on it).
  downbeat() {
    if (!this.playing) return;
    this.beginMood(this.nextMood || this.mood, this.ctx.currentTime + 0.005);
    this.nextMood = null;
  }

  // The chord that is sounding right now (the band itself is already a little ahead).
  chordNow(at = this.ctx.currentTime) {
    let found = CHORDS.G9;
    for (const c of this.chordLog) if (c.time <= at + 0.03) found = c.chord;
    return found;
  }

  // Rung n of a ladder of notes that always fit the current chord. Rung 0 is around A4.
  rung(n) {
    const sweet = this.chordNow().sweet, i = n + 3;
    return 62 + this.key + sweet[((i % 5) + 5) % 5] + 12 * Math.floor(i / 5);
  }
  // The current chord's own notes, climbing from around middle C.
  chordTone(n) {
    const pad = this.chordNow().pad, i = ((n % 4) + 4) % 4;
    return pad[i] + this.key + 12 * Math.floor(n / 4);
  }
  // The chord's bass note, kept low but not so low that small speakers lose it.
  bassRoot() {
    const note = (this.chordNow().bass + this.key) % 12;
    return 24 + note + (note < 4 ? 12 : 0);
  }
  // When the next 16th note falls (for lining sounds up with the beat).
  nextGrid(after = this.ctx.currentTime) {
    const s = this.stepTime();
    let t = this.time;
    while (t - s > after) t -= s;
    while (t < after) t += s;
    return t;
  }
  stepTime() { return 60 / BPM[this.mood] / 4; }

  // ----- Timekeeping -----

  tick() {
    if (!this.playing) return;
    const now = this.ctx.currentTime, dt = Math.min(0.5, now - this.lastTick);
    this.lastTick = now;
    // Slow frames mean longer gaps between visits, so book further ahead until things settle.
    const need = clamp(dt * 2.5, LOOKAHEAD, 0.35);
    this.ahead += (need - this.ahead) * (need > this.ahead ? 1 : 0.02);
    const tau = this.wantEnergy > this.energy ? ENERGY_UP : ENERGY_DOWN;
    this.energy += (this.wantEnergy - this.energy) * (1 - Math.exp(-dt / tau));
    this.shape();
    // If the tab was asleep we may be behind. Count the missed steps silently: never rush them out.
    while (this.time < now - 0.01) { if (this.step === 0) this.beginBar(this.time, true); this.advance(); }
    while (this.time < now + this.ahead) {
      if (this.nextMood && this.step % 4 === 0) { this.beginMood(this.nextMood, this.time); this.nextMood = null; }
      if (this.step === 0) this.beginBar(this.time, false);
      try { this.playStep(this.time); } finally { this.advance(); }   // a bad note never stops the clock
    }
  }

  advance() {
    this.time += this.stepTime();
    if (++this.step < 16) return;
    this.step = 0;
    if (++this.bar < 8) return;
    this.bar = 0;
    if (++this.part < this.form().length) return;
    this.part = 0;
    if (this.mood === 'ride') { this.song++; this.key = KEYS[this.song % KEYS.length]; }
  }

  form() { return this.mood === 'ride' ? FORMS.ride[this.song % FORMS.ride.length] : FORMS[this.mood]; }

  beginMood(mood, at) {
    this.mood = mood; this.time = at;
    this.part = this.bar = this.step = 0;
    if (mood === 'ride') { this.level = 0; this.energy = this.wantEnergy; this.holdBars = 0; }
    for (const p of this.pads) if (p.end > at) {
      p.env.gain.cancelScheduledValues(at); p.env.gain.setTargetAtTime(0, at, 0.35);
      p.src.stop(at + 2.4);
    }
    this.pads.length = 0;
    this.setEchoTime(0.05);
  }

  // Echoes land three 16ths apart, so they dance around the beat.
  setEchoTime(glide) {
    const t = this.stepTime() * 3;
    for (const d of this.echoes) {
      if (glide) d.delayTime.setTargetAtTime(t, this.ctx.currentTime, glide); else d.delayTime.value = t;
    }
  }

  // Decide who plays in this bar.
  beginBar(t, silent) {
    const section = BOOK[this.form()[this.part]];
    this.sectionName = this.form()[this.part];
    this.chord = section.chords[this.bar];
    this.nextChord = section.chords[(this.bar + 1) % 8];
    this.chordLog.push({ time: t, chord: this.chord });
    if (this.chordLog.length > 4) this.chordLog.shift();

    if (this.mood === 'ride') {
      let want = 0;
      for (let i = 0; i < 5; i++) if (this.energy > LEVELS[i] - (this.level > i ? LEVEL_SLACK : 0)) want = i + 1;
      // Join in straight away, one layer at a time; leave only after a couple of bars.
      if (want > this.level) { this.level = Math.min(want, this.level + (want - this.level > 2 ? 2 : 1)); this.holdBars = 2; }
      else if (want < this.level && --this.holdBars <= 0) { this.level--; this.holdBars = 1; }
    } else this.level = this.mood === 'lift' ? 2 : this.mood === 'finish' ? 1 : 0;

    // The breakdown strips back to the chords, then builds into the next section.
    this.play = this.level; this.building = false;
    if (this.mood === 'ride' && this.sectionName === 'C') {
      this.play = Math.min(this.level, this.level >= 5 ? 3 : 1);
      this.building = this.level >= 3 && this.bar >= 6;
    }

    if (this.bar === 0 || !this.style) this.pickStyle(section);
    this.fill = null;
    if (this.play >= 3 && this.mood === 'ride') {
      if (this.bar === 7) this.fill = this.pick(FILLS.big);
      else if (this.bar === 3) this.fill = this.pick(FILLS.small);
    }
    if (silent) return;

    // Pads: hold each chord until it changes.
    if (this.bar === 0 || section.chords[this.bar - 1] !== this.chord || !this.pads.some((p) => p.end > t + 0.05)) {
      let bars = 1;
      while (this.bar + bars < 8 && section.chords[this.bar + bars] === this.chord) bars++;
      this.padChord(t, bars * 16 * this.stepTime());
    }
    // A splash as a new section arrives.
    if (this.bar === 0 && this.play >= 3) this.sample('crash', t, 0.55 + 0.1 * this.play, this.bus.cymbals, -0.2);
    // A rising wash that ends exactly on the next section's first beat.
    if (this.bar === 7 && (this.building || this.play >= 4)) {
      const bar = 16 * this.stepTime(), buf = this.kit.get('swell');
      this.sample('swell', t + Math.max(0, bar - buf.duration), this.building ? 0.7 : 0.35, this.bus.cymbals, 0.1, 1, Math.max(0, buf.duration - bar));
    }
  }

  // New section, new choices: which tune, which patterns, which lead sound.
  pickStyle(section) {
    const energetic = this.level >= 4 ? PLUCKS.rolling : this.level >= 2 ? PLUCKS.flowing : PLUCKS.sparse;
    this.style = {
      tune: section.tunes[(this.song + this.part) % section.tunes.length],
      pluck: this.pick(energetic), pluckLevel: this.level,
      light: this.pick(BEATS.light), groove: this.pick(BEATS.groove), drive: this.pick(BEATS.drive),
      breaks: this.pick(BEATS.breaks), lofi: this.pick(BEATS.lofi),
      bass: Math.floor(this.rand() * 6),
      voice: ['saw', 'soft', 'string'][(this.song + this.part) % 3],
      // Repeats are never exact: some passes drop notes, some add little grace notes.
      thin: this.rand() < 0.3, grace: this.rand() < 0.45,
    };
  }
  pick(list) { return list[Math.floor(this.rand() * list.length)]; }

  // ----- Playing one 16th note -----

  playStep(gridTime) {
    const { step, bar, play, style, mood } = this, len = this.stepTime();
    const t = gridTime + (step % 2 ? SWING[mood] * len : 0);
    const two = (bar % 2) * 16 + step;           // position in a two-bar pattern
    const key = this.key;

    if (mood === 'lift') this.playDrums(style.lofi, two, t, 0.8);
    else if (mood === 'ride' && play >= 2) {
      const beat = play >= 5 ? style.breaks : play === 4 ? style.drive : play === 3 ? style.groove : style.light;
      this.playDrums(beat, two, t, play === 2 ? 0.75 : 1);
    }
    if (this.building) this.playBuild(t);

    // Bass
    if (mood !== 'ride' || play >= 1 || step === 0) {
      const row = BASSES[mood === 'lift' ? 1 : mood === 'ride' ? clamp(play - 1, 0, 4) : 0];
      this.playBass(row[(style.bass + (bar >> 1)) % row.length], step, t, len);
    }

    // Plucks
    if (play >= 1 || mood === 'title') {
      const calm = mood !== 'ride' || play < 2;
      const pattern = calm ? PLUCKS.sparse[style.bass % 3] : style.pluck, c = pattern[two];
      if (c !== '.' && !(mood === 'title' && this.part % 2 === 0)) {
        const accent = step % 4 === 0 ? 0.95 : c > '3' ? 0.8 : 0.62;
        const midi = this.ladder(+c) + key;
        this.note(calm && mood === 'lift' ? 'keys' : 'pluck', midi, t + this.human(0.003), accent * (0.88 + 0.2 * this.rand()),
          calm && mood === 'lift' ? this.bus.keys : this.bus.pluck, (two % 3 - 1) * 0.45);
      }
    }

    // Soft chords on the electric piano for the calmer moods
    if ((mood === 'lift' || (mood === 'ride' && play === 2)) && (two === 0 || two === 11 || two === 22)) {
      for (let i = 0; i < 4; i++) this.note('keys', this.chord.pad[i] + key, t + i * 0.012 + this.human(0.004), (two === 0 ? 0.42 : 0.27) * (0.85 + 0.3 * this.rand()), this.bus.keys, (i - 1.5) * 0.25);
    }

    this.playTune(t, len);
  }

  playTune(t, len) {
    const { step, bar, play, style, mood, key } = this;
    const singing = mood === 'ride' && (play >= 4 || (play === 3 && (this.part % 2 === 1 || this.sectionName === 'D')));
    for (const n of style.tune[bar]) {
      if (n.step !== step) continue;
      if (singing) {
        if (style.thin && n.len <= 2 && this.rand() < 0.6) continue;
        const dur = Math.min(n.len, 14) * len * 0.92, vel = (step % 8 === 0 ? 1 : 0.86) * (0.92 + 0.16 * this.rand());
        const late = t + 0.008 + this.human(0.004);
        if (style.grace && n.len >= 8 && step >= 4) this.lead(stepBelow(n.midi) + key, late - 0.07, 0.07, vel * 0.5, style.voice);
        this.lead(n.midi + key, late, dur, vel, style.voice);
      } else if (n.len >= 4 || play >= 2 || mood !== 'ride') {
        // Calm version: the same tune, played gently on bells and electric piano.
        const bell = mood === 'title' || this.part % 2 === 1;
        this.note(bell ? 'bell' : 'keys', n.midi + key + (bell ? 12 : 0), t + this.human(0.008), (bell ? 0.75 : 0.85) * (0.8 + 0.3 * this.rand()), bell ? this.bus.bell : this.bus.keys, bell ? 0.22 : -0.15);
      }
    }
    // When the tune holds a long note, a bell answers it.
    if (singing && play >= 4 || (mood === 'lift' && bar % 4 === 3)) {
      const last = style.tune[bar][style.tune[bar].length - 1];
      if ((!last || last.len >= 8) && (step === 10 || step === 12 || step === 14) && bar % 2 === 1) {
        this.note('bell', this.ladder(9 - (step - 10) / 2) + key, t, 0.5 - (step - 10) * 0.05, this.bus.bell, -0.35);
      }
    }
  }

  // Notes of the current chord in order, starting near middle C.
  ladder(n) { return this.chord.pad[n % 4] + 12 * Math.floor(n / 4); }

  playDrums(beat, two, t, level) {
    const { step, play, mood, bus } = this, fill = this.fill && step >= 8 ? this.fill : null;
    const at = (row, i) => { const c = row ? row[i] : '.'; return c === 'X' ? 1 : c === 'x' ? 0.8 : c === 'o' ? 0.32 : 0; };
    const v = () => 0.92 + 0.14 * this.rand();
    const lofi = mood === 'lift';

    const kick = fill ? at(fill.kick, step) : at(beat.kick, two);
    if (kick) {
      this.sample(lofi || play < 3 ? 'kickSoft' : 'kick', t, kick * level * v(), bus.kick);
      this.pumpNow(t, (0.18 + 0.07 * play) * kick);
    }
    const snare = fill ? at(fill.snare, step) : at(beat.snare, two);
    if (snare > 0.5) {
      const late = t + 0.005 + this.human(0.002);        // sitting a touch behind the beat feels relaxed
      this.sample('snare' + (this.rand() < 0.5 ? 0 : 1), late, snare * level * v(), bus.snare, 0.04, 0.97 + 0.05 * this.rand());
      if (play >= 4 && snare === 1) this.sample('clap', late, 0.42 * level, bus.snare, -0.08);
    } else if (snare) this.sample('ghost' + (this.rand() < 0.5 ? 0 : 1), t + this.human(0.004), 0.36 * v(), bus.snare, 0.08);
    const rim = at(beat.rim, two);
    if (rim) {
      this.sample('rim', t + 0.004, (lofi ? 0.7 : 1.3) * rim * v(), bus.snare, 0.18);
      if (lofi && rim > 0.5) this.sample('ghost0', t + 0.006, 0.55 * v(), bus.snare, 0, 0.9);
    }

    const open = at(beat.open, two);
    if (open) this.sample('open', t, 0.6 * v(), bus.hats, 0.25);
    const hat = open ? 0 : at(beat.hat, two);
    if (hat) this.sample('hat' + Math.floor(this.rand() * 3), t + this.human(0.003), hat * level * (lofi ? 1.7 : play === 2 ? 1.9 : 1) * (step % 4 === 0 ? 0.72 : 1) * v(), bus.hats, 0.25, 0.96 + 0.08 * this.rand());
    // Shaker fills the gaps once the groove is going
    if (play >= 3) this.sample('shaker' + (step % 3), t + this.human(0.004), (step % 4 === 2 ? 0.75 : step % 2 ? 0.32 : 0.5) * v(), bus.hats, -0.4);
    if (play >= 5 && step % 4 === 0) this.sample('ride', t, 0.42 * v(), bus.cymbals, 0.3);

    if (fill && fill.toms && fill.toms[step] !== '.') {
      const root = 38 + ((this.chord.bass + this.key) % 12);
      this.sample('tom', t, 0.75 * v(), bus.toms, 0.45 * (+fill.toms[step] - 1), Math.pow(2, (root + [0, 7, 12][+fill.toms[step]] - 45) / 12));
    }
  }

  // The two bars before a drop: a snare roll that doubles in speed as it grows.
  playBuild(t) {
    const pos = (this.bar - 6) * 16 + this.step, every = pos < 16 ? 4 : pos < 24 ? 2 : 1;
    if (pos >= 30 || pos % every) return;                 // a breath of silence before the drop
    this.sample('ghost' + (pos % 2), t, 0.25 + 0.65 * pos / 32, this.bus.snare, 0, 0.9 + 0.35 * pos / 32);
  }

  playBass(row, step, t, len) {
    const c = row[step];
    if (c === '.' || c === '-') return;
    let hold = 1;
    while (step + hold < 16 && row[step + hold] === '-') hold++;
    let midi = this.chord.bass;
    if (c === 'o') midi += 12;
    else if (c === 'f') midi += 7;
    else if (c === 'a') midi = stepBelow(this.nextChord.bass);   // leads the ear to the next chord
    const quiet = this.mood !== 'ride' || this.play < 2 ? 0.62 : 1;
    this.bass(midi + this.key, t, hold * len * (hold > 6 ? 0.98 : 0.86), (c === 'r' ? 1 : 0.85) * quiet);
  }

  // Turn the knobs that follow the ride: filters, reverb, and the "in the air" effect.
  shape() {
    const k = this.knob, ride = this.mood === 'ride', lift = this.mood === 'lift';
    const air = ride ? smooth(this.air, 0.18, 0.75) : 0, hang = ride ? smooth(this.air, 0.5, 2) : 0;
    const e = ride ? this.energy : 0.15, open = this.boost;

    k.tone.set(this.paused ? 520 : lift ? 5500 : 18000, this.paused ? 0.12 : 0.3);
    k.duck.set(this.paused ? 0.42 : 1);
    k.pad.set((ride ? 1500 + 2300 * e : 1900) * (1 + 0.7 * open + 0.6 * air) * (this.building ? 1.35 : 1));
    k.pluck.set((ride ? 2000 + 3400 * e : 2300) * (1 + 0.6 * open));
    k.drumTone.set(lift ? 7500 : ride && this.level < 3 ? 9000 : 18000);
    // In the air the low end lifts away and the echoes bloom...
    k.drumLift.set(20 + 760 * air + 500 * hang, air > 0 ? 0.05 : 0.01);
    k.bassLift.set(20 + 340 * air, air > 0 ? 0.06 : 0.012);
    k.drumRoom.set(0.1 + 0.28 * air, 0.1);
    k.reverb.set(REVERB_LEVEL * (1 + 0.55 * air + 0.25 * hang) * (ride ? 1 : 1.1), 0.2);
    k.feed.set(0.36 + 0.2 * air, 0.1);
    k.wow.set(lift ? 0.0007 : 0.0002); k.flutter.set(lift ? 0.00005 : 0.00002);

    const f = this.fader;
    f.crackle.set(lift ? MIX.crackle : 0);
    f.glass.set(MIX.glass * (1 + 0.9 * air + 0.5 * open));
    f.pad.set(MIX.pad * (ride ? 1 - 0.12 * smooth(this.level, 2, 5) : lift ? 0.62 : 0.82));
  }

  // The kick pushes the pads and bass down for a moment, then they swell back.
  pumpNow(t, depth) {
    for (const [g, amount] of [[this.pump.gain, depth], [this.softPump.gain, depth * 0.45], [this.bassPump.gain, depth * 1.1]]) {
      g.setTargetAtTime(1 - amount, t, 0.006);
      g.setTargetAtTime(1, t + 0.055, 0.09);
    }
  }

  human(amount) { return (this.rand() + this.rand() - 1) * amount; }

  // ----- Making notes -----

  // Start a sound, count it, and tidy its parts away when it ends.
  launch(sources, parts, start, stop) {
    this.voices++;
    sources[0].onended = () => { this.voices--; for (const p of parts) p.disconnect(); for (const s of sources) s.disconnect(); };
    for (const s of sources) { s.start(start); s.stop(stop); }
  }

  // Play one baked sound as it is (drums and effects).
  sample(name, t, level, to, pan = 0, rate = 1, offset = 0) {
    if (this.voices > MAX_VOICES || level <= 0.001) return;
    const ctx = this.ctx, src = ctx.createBufferSource(); src.buffer = this.kit.get(name);
    src.playbackRate.value = rate;
    t = Math.max(t, ctx.currentTime);
    const env = ctx.createGain(); env.gain.value = level;
    const p = pan && ctx.createStereoPanner ? panner(ctx, pan, to) : null;
    src.connect(env); env.connect(p || to);
    this.voices++;
    src.onended = () => { this.voices--; src.disconnect(); env.disconnect(); if (p) p.disconnect(); };
    src.start(t, offset);
  }

  // Play one note on a baked instrument ('pluck', 'keys' or 'bell').
  note(name, midi, t, level, to, pan = 0) {
    const z = this.kit.nearest(name, midi);
    this.sample(z.key, t, level, to, pan, Math.pow(2, (midi - z.midi) / 12));
  }

  padChord(t, dur) {
    const now = this.ctx.currentTime;
    this.pads = this.pads.filter((p) => p.end > now);
    this.chord.pad.forEach((m, i) => this.padVoice('pad', m + this.key, t, dur, i === 0 ? 0.9 : 1, this.bus.pad));
    this.padVoice('glass', this.chord.pad[3] + 12 + this.key, t, dur, 0.8, this.bus.glass);
    this.padVoice('glass', this.chord.pad[1] + 12 + this.key, t, dur, 0.6, this.bus.glass);
  }
  padVoice(name, midi, t, dur, level, to) {
    if (this.voices > MAX_VOICES) return;
    const ctx = this.ctx, z = this.kit.nearest(name, midi), src = ctx.createBufferSource(), env = ctx.createGain();
    src.buffer = this.kit.get(z.key); src.loop = true;
    src.playbackRate.value = Math.pow(2, (midi - z.midi) / 12);
    env.gain.value = 0;
    env.gain.setTargetAtTime(level, t, 0.28);
    env.gain.setTargetAtTime(0, t + dur, 0.4);
    src.connect(env); env.connect(to);
    this.voices++;
    src.onended = () => { this.voices--; src.disconnect(); env.disconnect(); };
    src.start(t, this.rand() * src.buffer.duration);
    src.stop(t + dur + 2.8);
    this.pads.push({ src, env, end: t + dur });
  }

  // Bass: a clean sine you feel plus a filtered saw you can still hear on a phone.
  bass(midi, t, dur, vel) {
    if (this.voices > MAX_VOICES) return;
    const ctx = this.ctx, f = midiToHz(midi);
    const sub = ctx.createOscillator(), saw = ctx.createOscillator(), lp = filter(ctx, 'lowpass', 180, 0.9);
    const env = ctx.createGain(), grit = ctx.createGain();
    sub.frequency.value = f; saw.type = 'sawtooth'; saw.frequency.value = f; saw.detune.value = 4;
    const bright = 420 + 760 * this.energy * vel + 600 * this.boost;
    lp.frequency.setValueAtTime(bright * 1.6, t);
    lp.frequency.setTargetAtTime(bright * 0.7, t + 0.01, 0.11);
    grit.gain.value = 0.55 + 0.3 * this.energy;
    const soft = dur > 1 ? 0.03 : 0.006;
    env.gain.value = 0;
    env.gain.setTargetAtTime(vel, t, soft);
    env.gain.setTargetAtTime(vel * 0.72, t + 0.08, 0.25);
    env.gain.setTargetAtTime(0, t + dur, 0.035);
    sub.connect(gain(ctx, 0.4, env)); saw.connect(lp); lp.connect(grit); grit.connect(env); env.connect(this.bus.bass);
    this.launch([sub, saw], [lp, grit, env], t, t + dur + 0.3);
  }

  // The lead: glides a little between notes and adds vibrato to long ones.
  lead(midi, t, dur, vel, voice) {
    if (this.voices > MAX_VOICES) return;
    if (voice === 'string') this.note('pluck', midi, t, vel * 0.9, this.bus.pluck, 0);
    const ctx = this.ctx, f = midiToHz(midi), a = ctx.createOscillator(), b = ctx.createOscillator();
    const lp = filter(ctx, 'lowpass', 1200, 0.8), env = ctx.createGain(), mixB = ctx.createGain(), wob = ctx.createGain();
    a.type = voice === 'saw' ? 'sawtooth' : 'triangle'; b.type = voice === 'soft' ? 'sine' : 'sawtooth';
    const fb = voice === 'soft' ? f * 2 : f;
    mixB.gain.value = voice === 'saw' ? 0.8 : voice === 'soft' ? 0.22 : 0.3;
    const from = this.lastLead && t - this.lastLead.end < 0.12 ? this.lastLead.f : f;
    a.frequency.setValueAtTime(from, t); a.frequency.setTargetAtTime(f, t, 0.022);
    b.frequency.setValueAtTime(fb * from / f, t); b.frequency.setTargetAtTime(fb, t, 0.022);
    a.detune.value = -4; b.detune.value = 5;
    wob.gain.value = 0; wob.gain.setTargetAtTime(dur > 0.5 ? 9 : 2, t + 0.22, 0.2);
    this.vibrato.connect(wob); wob.connect(a.detune); wob.connect(b.detune);
    const bright = (voice === 'saw' ? 1500 : 2200) + 1300 * this.energy * vel + 900 * this.boost;
    lp.frequency.setValueAtTime(bright * 0.6, t); lp.frequency.setTargetAtTime(bright, t, 0.03);
    lp.frequency.setTargetAtTime(bright * 0.65, t + 0.12, 0.3);
    const loud = vel * (voice === 'saw' ? 0.75 : 1.25);
    env.gain.value = 0; env.gain.setTargetAtTime(loud, t, 0.014); env.gain.setTargetAtTime(loud * 0.72, t + 0.09, 0.22);
    env.gain.setTargetAtTime(0, t + dur, 0.06);
    a.connect(lp); b.connect(mixB); mixB.connect(lp); lp.connect(env); env.connect(this.bus.lead);
    this.launch([a, b], [mixB, lp, env], t, t + dur + 0.5);
    a.addEventListener('ended', () => { try { this.vibrato.disconnect(wob); } catch { /* already gone */ } wob.disconnect(); });
    this.lastLead = { f, end: t + dur };
  }
}
