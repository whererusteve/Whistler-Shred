// Your music. The game has no soundtrack of its own: it plays audio files you pick from your
// phone or computer. They stay on your device. Nothing is ever uploaded.
//
// Two parts:
//   Shelf   remembers your tracks between visits, in the browser's own storage
//   Player  plays them, and shapes the sound as you ride (see RIDE)

import { Knob, busGain, busFilter, clamp, smooth } from './instruments.js';

// ---------- Tweak me ----------

const RIDE = {
  air: 750,               // in the air: muffled, like holding your breath...
  airFrom: 0.5, airTo: 1.3,   // ...but only on real jumps (seconds of air)
  crash: 380,             // underwater for a moment after a wipeout
  paused: 700, pausedLevel: 0.45,   // muffled and quieter in menus during a run
};

// ---------- Remembering tracks ----------

// IndexedDB is a small database inside the browser. If it isn't allowed (private browsing,
// for one) or it's full, tracks still play; they just have to be picked again next time.
class Shelf {
  open() {
    return this.db ||= new Promise((ok, no) => {
      const ask = indexedDB.open('peak-rush-music', 1);
      ask.onupgradeneeded = () => ask.result.createObjectStore('tracks', { keyPath: 'id' });
      ask.onsuccess = () => ok(ask.result); ask.onerror = () => no(ask.error); ask.onblocked = () => no(new Error('blocked'));
    });
  }
  async work(mode, job) {
    const db = await this.open();
    return new Promise((ok, no) => {
      const t = db.transaction('tracks', mode), ask = job(t.objectStore('tracks'));
      t.oncomplete = () => ok(ask.result); t.onerror = t.onabort = () => no(t.error);
    });
  }
  all() { return this.work('readonly', s => s.getAll()); }
  add(track) { return this.work('readwrite', s => s.put(track)); }
  remove(id) { return this.work('readwrite', s => s.delete(id)); }
}

// "03 - Song name.mp3" -> "Song name"
const nameOf = file => file.name.replace(/\.[a-z0-9]{2,4}$/i, '').replace(/^\d{1,3}(\s*[-.]\s*|\s+)(?=\S)/, '').replace(/_/g, ' ').trim() || file.name;
const isAudio = file => /^audio\//.test(file.type) || /\.(mp3|m4a|aac|wav|flac|ogg|opus|aif|aiff)$/i.test(file.name);

// ---------- Playing them ----------

export class Player extends EventTarget {
  constructor() {
    super();
    this.shelf = new Shelf();
    this.tracks = []; this.now = null;     // each track: { id, name, file }
    this.on = false;                       // off = silence from us, so your own music app can play
    this.playing = true; this.shuffle = false; this.reacts = true; this.volume = 1;
    this.fails = 0; this.saved = true;
    this.el = null;
  }

  changed(what = 'change') { this.dispatchEvent(new CustomEvent(what)); }

  // Fetch the tracks you picked on an earlier visit.
  async load() {
    try {
      const kept = await this.shelf.all();
      const have = new Set(this.tracks.map(t => t.id));
      this.tracks = [...kept.filter(t => !have.has(t.id)), ...this.tracks].sort((a, b) => a.id - b.id);
    } catch { this.saved = false; }
    this.changed(); this.resume();
  }

  // Returns how many files were music, so the menu can say so if some weren't.
  async add(files) {
    const good = [...files].filter(isAudio); let id = Date.now();
    const fresh = good.map(file => ({ id: id++, name: nameOf(file), file }));
    this.tracks.push(...fresh);
    if (fresh.length) { this.on = true; this.playing = true; this.fails = 0; if (!this.now) this.play(fresh[0]); else this.resume(); }
    this.changed();
    for (const t of fresh) {
      try { await this.shelf.add(t); } catch { this.saved = false; this.changed(); break; }
    }
    return good.length;
  }

  remove(track) {
    const i = this.tracks.indexOf(track); if (i < 0) return;
    this.tracks.splice(i, 1);
    this.shelf.remove(track.id).catch(() => {});
    if (this.now === track) { this.now = null; this.stop(); if (this.tracks.length) this.play(this.tracks[i % this.tracks.length], this.playing); }
    this.changed();
  }

  // Join the sound desk. Called on the first tap, because browsers insist on one.
  plugIn(ctx, out) {
    this.ctx = ctx;
    this.open = ctx.sampleRate / 2;            // the tone filter's top setting: the track passes untouched
    this.fader = busGain(ctx, this.volume, out);
    this.duck = busGain(ctx, 1, this.fader);
    this.tone = busFilter(ctx, 'lowpass', this.open, 0.5, this.duck);
    this.knobs = { volume: new Knob(ctx, this.fader.gain, 0.05), tone: new Knob(ctx, this.tone.frequency, 0.08), level: new Knob(ctx, this.duck.gain, 0.2) };
    this.el = new Audio(); this.el.preload = 'auto';
    ctx.createMediaElementSource(this.el).connect(this.tone);
    this.el.addEventListener('ended', () => this.next());
    this.el.addEventListener('playing', () => { this.fails = 0; });
    this.el.addEventListener('error', () => { if (this.el.getAttribute('src')) this.skipBad(); });
    // Skip buttons on headphones and the lock screen.
    const keys = navigator.mediaSession;
    if (keys) for (const [k, f] of [['nexttrack', () => this.next()], ['previoustrack', () => this.previous()], ['play', () => this.toggle(true)], ['pause', () => this.toggle(false)]]) { try { keys.setActionHandler(k, f); } catch { /* not on this browser */ } }
  }

  // A file this browser can't play, such as a copy-protected one: say so and move on.
  skipBad() {
    this.bad = this.now?.name; this.changed('bad');
    if (++this.fails < this.tracks.length) this.next();
    else { this.playing = false; this.changed(); }
  }

  play(track, start = true) {
    this.now = track; if (start) this.playing = true;
    if (this.el) {
      this.stop();
      this.url = URL.createObjectURL(track.file);
      this.el.src = this.url;
      if (navigator.mediaSession && window.MediaMetadata) navigator.mediaSession.metadata = new MediaMetadata({ title: track.name });
    }
    this.resume(); this.changed(); this.changed('track');
  }

  stop() {
    if (!this.el) return;
    this.el.pause(); this.el.removeAttribute('src');
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = null;
  }

  // Play if everything says we should.
  resume() {
    // On an iPhone: 'playback' plays even with the silent switch on, like any music app.
    // 'ambient' lets another app's music carry on underneath the game.
    try { if (navigator.audioSession) navigator.audioSession.type = this.on && this.tracks.length ? 'playback' : 'ambient'; } catch { /* fine */ }
    if (!this.el || !this.on || !this.playing || !this.tracks.length) return;
    if (!this.now || !this.url) { this.play(this.now || this.pick(0)); return; }
    this.el.play().catch(err => { if (err.name === 'NotAllowedError') { this.playing = false; this.changed(); } });
  }
  hold() { this.el?.pause(); }     // the page is hidden

  setOn(on) { this.on = on; if (on) { this.playing = true; this.fails = 0; } else this.el?.pause(); this.resume(); this.changed(); }
  toggle(play = !this.playing) { this.playing = play; if (play) { this.fails = 0; this.resume(); } else this.el?.pause(); this.changed(); }

  pick(start) { return this.shuffle ? this.tracks[Math.floor(Math.random() * this.tracks.length)] : this.tracks[start]; }
  next() { this.step(1); }
  previous() { // like any player: back to the start of the song first, then the one before
    if (this.el && this.el.currentTime > 4) { this.el.currentTime = 0; return; }
    this.step(-1);
  }
  step(by) {
    const n = this.tracks.length, i = this.tracks.indexOf(this.now); if (!n) return;
    let to = (i + by + n) % n;
    if (this.shuffle && n > 1) do to = Math.floor(Math.random() * n); while (to === i);
    this.play(this.tracks[to]);
  }

  setVolume(v) { this.volume = v; this.knobs?.volume.set(v); }

  // ----- Following the ride -----

  follow(mood, paused, air) {
    if (!this.knobs) return;
    const up = this.reacts && !paused && mood === 'ride' ? smooth(air, RIDE.airFrom, RIDE.airTo) : 0;
    this.airborne = up > 0.05;
    if (this.ctx.currentTime < (this.dazed || 0)) return;
    // Ears hear pitch in ratios, so slide between the two filter settings by multiplying.
    this.knobs.tone.set(paused ? RIDE.paused : this.open * Math.pow(RIDE.air / this.open, up), up ? 0.15 : 0.08);
    this.knobs.level.set(paused ? RIDE.pausedLevel : 1);
  }
  land() { if (this.knobs && this.airborne) this.knobs.tone.set(this.open, 0.012); }    // it all comes back at once
  wipeout() {
    if (!this.knobs || !this.reacts) return;
    this.knobs.tone.set(RIDE.crash, 0.05);
    this.dazed = this.ctx.currentTime + 1.2;
  }
  dip(amount, seconds) { // step back for a moment so a reward can be heard
    if (!this.knobs) return;
    const g = this.duck.gain, now = this.ctx.currentTime, home = this.knobs.level.aim;
    g.setTargetAtTime(home * (1 - clamp(amount, 0, 1)), now, 0.03);
    g.setTargetAtTime(home, now + seconds, 0.3);
  }
}
