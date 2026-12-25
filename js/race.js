// Racing: gates down a course line, a penalty for each one missed, medals, and
// the ghost of your best run to chase.
import * as THREE from '../vendor/three.module.min.js';
import { Figure } from './figure.js';

export const RACE = {
  penalty: 2,                                    // seconds added for each missed gate
  // Medal times in seconds: par is a clean, tucked run with no tricks or boosts.
  par: { 'peak-to-creek': 292, whistler: 392 },
  medals: { gold: 0.96, silver: 1.1, bronze: 1.35 },   // share of par
};
const STEP = 0.1;                                // the ghost is remembered ten times a second
const clamp = THREE.MathUtils.clamp;
const wrapPi = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

export class Race {
  constructor(course, id) {
    this.course = course; this.key = `peakrush.ghost.${id}`;
    this.length = course.route.length;
    this.best = null;
    try { this.best = JSON.parse(localStorage.getItem(this.key) || 'null'); } catch { /* no ghost then */ }
    this.times = {};
    const par = RACE.par[id] || this.length / 18;
    for (const m in RACE.medals) this.times[m] = Math.round(par * RACE.medals[m]);
    this.reset();
  }
  reset() { this.next = 0; this.missed = 0; this.passed = 0; this.log = []; this.splits = []; this.since = 0; }

  // Did we cross the next gate's line this frame, and between its poles?
  // Returns null, or { ok, split } where split is seconds ahead (-) or behind (+) your best.
  check(a, b, time) {
    const g = this.course.gates[this.next];
    if (!g) return null;
    const along = p => (p.x - g.x) * g.dx + (p.z - g.z) * g.dz;
    const d0 = along(a), d1 = along(b);
    if (d1 < 0) return null;
    const t = d0 < 0 ? d0 / (d0 - d1) : 1;
    const x = a.x + (b.x - a.x) * t - g.x, z = a.z + (b.z - a.z) * t - g.z;
    const across = Math.abs(-x * g.dz + z * g.dx), ok = across < g.half + 0.35 && d1 < 25;
    if (ok) this.passed++; else this.missed++;
    const total = time + this.missed * RACE.penalty;
    this.splits[this.next] = +total.toFixed(2);
    const was = this.best && this.best.splits[this.next];
    this.next++;
    return { ok, split: was ? total - was : null, number: this.next };
  }

  // Remember where the rider is, for next time's ghost.
  record(time, r) {
    if (time < this.since) return;
    this.since = time + STEP;
    const q = (v, k) => Math.round(v * k);
    const pose = r.crashed > 0 ? 2 : r.grind ? 3 : r.contact ? 0 : 1;
    this.log.push(q(r.p.x, 20), q(r.p.y, 20), q(r.p.z, 20), q(wrapPi(r.yaw), 100), q(r.lean * (r.sw ? -1 : 1), 50), pose, q(r.flip, 20));
  }
  // End of the race: returns { time, missed, medal, record, was }.
  finish(time) {
    for (; this.next < this.course.gates.length; this.next++) this.missed++;
    const total = time + this.missed * RACE.penalty;
    const medal = total <= this.times.gold ? 1 : total <= this.times.silver ? 2 : total <= this.times.bronze ? 3 : 4;
    const was = this.best ? this.best.time : null, record = !was || total < was;
    if (record) {
      this.best = { time: total, splits: this.splits, log: this.log };
      try { localStorage.setItem(this.key, JSON.stringify(this.best)); } catch { /* storage full or off */ }
    }
    return { time: total, missed: this.missed, medal, record, was };
  }
}

// ---------- The ghost ----------
export class Ghost {
  constructor(scene, terrain) {
    this.terrain = terrain;
    this.material = new THREE.MeshLambertMaterial({ color: 0x7fd4ff, emissive: 0x2a86c8, emissiveIntensity: 0.9, transparent: true, opacity: 0.42, depthWrite: true });
    this.figure = new Figure(scene, this.material);
    this.s = { p: new THREE.Vector3(), vel: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0), flipAxis: new THREE.Vector3(), crashAxis: new THREE.Vector3(1, 0, 0),
      charge: 0, compress: 0, load: 1, tuck: false, brake: false, steer: 0, spinRate: 0, flipRate: 0, grab: null, grabTime: 0, landIn: 1, crashed: 0, crashT: 0, seated: false, grind: null, press: 0, carve: 0, boost: false, cheer: 0, sw: false };
  }
  load(run, outfit) {
    this.run = run;
    if (!run) { this.hide(); return; }
    this.figure.setOutfit(outfit);
    this.show(false);
  }
  show(on) { if (this.figure.model) this.figure.model.root.visible = on; this.on = on; }
  hide() { this.show(false); }
  update(dt, time, now, rider) {
    if (!this.run || !this.on) return;
    const L = this.run.log, n = L.length / 7, f = time / STEP, i = Math.min(n - 1, Math.floor(f)), j = Math.min(n - 1, i + 1), k = clamp(f - i, 0, 1), s = this.s;
    if (i >= n - 1) { this.show(false); return; }
    const at = (a, b, c) => L[a * 7 + b] / c, mix = (c, d) => at(i, c, d) + (at(j, c, d) - at(i, c, d)) * k;
    s.vel.set(at(j, 0, 20) - at(i, 0, 20), at(j, 1, 20) - at(i, 1, 20), at(j, 2, 20) - at(i, 2, 20)).multiplyScalar(1 / STEP);
    s.p.set(mix(0, 20), mix(1, 20), mix(2, 20));
    const y0 = at(i, 3, 100); s.yaw = y0 + wrapPi(at(j, 3, 100) - y0) * k;
    s.lean = mix(4, 50); s.flip = mix(6, 20); s.speed = s.vel.length();
    const pose = L[i * 7 + 5], hs = Math.hypot(s.vel.x, s.vel.z) || 1;
    s.contact = pose === 0 || pose === 2; s.airTime = pose === 1 ? 0.5 : 0; s.grind = pose === 3 ? 'rail' : null; s.crashed = pose === 2 ? 1 : 0; s.crashT = pose === 2 ? Math.min(0.9, s.crashT + dt) : 0;
    s.flipAxis.set(s.vel.z / hs, 0, -s.vel.x / hs);
    if (pose === 1) s.up.set(0, 1, 0); else this.terrain.normalAt(s.p.x, s.p.z, s.up);
    this.figure.update(dt, now + 5, s);
    // Fade out when it's right on top of you, so it never hides the rider.
    const d = s.p.distanceTo(rider.p);
    this.material.opacity = 0.48 * clamp((d - 1.5) / 5, 0.12, 1);
  }
}
