// Gnar points: what each trick is called, what it's worth, and the chain that
// links them.
//
// The idea (borrowed from the best arcade games): points don't count until
// they're banked. Every trick adds to the "pot" and pushes the multiplier up.
// Keep the chain alive by doing something else good before the timer runs out:
// another trick, a rail, a hard carve, a close call with a tree. When it runs
// out, pot x multiplier is yours. Wipe out first and the pot is gone.
import { GRABS } from './figure.js';

export const SCORE = {
  minAir: 0.6,                                             // seconds: shorter hops don't score
  air: t => Math.round(60 * Math.pow(t, 1.6)),             // 1 s = 60, 2 s = 182, 3 s = 349
  spin: { 180: 150, 360: 400, 540: 750, 720: 1200, 900: 1800, 1080: 2500 },
  flip: [0, 500, 1500, 3200],                              // single, double, triple
  corkBonus: 1.25,                                         // flipping and spinning at once
  grab: 120, grabHeld: 160, grabMin: 0.25,                 // for the grab, plus this much for each second held
  bigGrabs: { method: 1.4, japan: 1.35, stalefish: 1.2, crail: 1.25, tail: 1.1, nose: 1.15 },
  grindMetre: 22, boardslide: 1.35, press: 1.2,            // sliding rails, boxes and logs
  quality: { stomped: 1.25, clean: 1, sketchy: 0.65 },
  switchBonus: 1.2,
  repeat: 0.5,                                             // the same trick again in one chain is worth less
  near: 60, carve: t => Math.round(45 * t), perfectPop: 40, gate: 50,
  chainTime: 4.5, maxChain: 12,
  onFire: 1.5,                                             // everything's worth more with a full Stoke bar
};
export const STOKE = {
  trick: p => Math.min(0.34, 0.05 + p / 4200), near: 0.07, star: 0.012, carve: 0.05, grindMetre: 0.008, pop: 0.02, gate: 0.03,
  boostTime: 4.2,                                          // seconds of boost in a full bar
  crash: 0.5,                                              // share lost in a wipeout
};

function spinPoints(deg) { return deg < 180 ? 0 : SCORE.spin[deg] ?? 2500 + (deg - 1080) / 180 * 800; }

// "Switch backside 720 mute", "Wildcat", "Double rodeo 540 method" and so on.
// Snowboarders call a straight backflip a wildcat and a straight front flip a tamedog.
export function describeAir(e) {
  const grabs = e.grabs.filter(g => g.time >= SCORE.grabMin);
  const times = ['', '', 'Double ', 'Triple '][Math.min(3, e.flips)] || '', bits = [];
  if (e.fromSwitch && (e.spin || e.flips)) bits.push('Switch');
  if (e.flips) {
    if (e.spin >= 360) bits.push(`${times}${e.flipWay < 0 ? 'rodeo' : 'misty'} ${e.spin}`);
    else bits.push(`${times}${e.flipWay < 0 ? 'wildcat' : 'tamedog'}${e.spin ? ` ${e.spin}` : ''}`);
  } else if (e.spin) bits.push(`${e.frontside ? 'frontside' : 'backside'} ${e.spin}`);
  if (grabs.length) bits.push(grabs.map(g => GRABS[g.name].name.toLowerCase()).join(' to '));
  if (!bits.length) return '';
  const name = bits.join(' ').replace(/  +/g, ' ');
  return name[0].toUpperCase() + name.slice(1);
}
export function airPoints(e) {
  let p = e.air >= SCORE.minAir ? SCORE.air(e.air) : 0;
  const flips = SCORE.flip[Math.min(3, e.flips)], spin = spinPoints(e.spin);
  p += (flips + spin) * (flips && spin ? SCORE.corkBonus : 1);
  for (const g of e.grabs) if (g.time >= SCORE.grabMin) p += (SCORE.grab + SCORE.grabHeld * Math.min(2, g.time)) * (SCORE.bigGrabs[g.name] || 1);
  if (e.fromSwitch && (spin || flips)) p *= SCORE.switchBonus;
  return p * SCORE.quality[e.quality];
}
export function describeGrind(e) {
  const on = { rail: 'rail', box: 'box', log: 'log' }[e.kind];
  return `${e.spin >= 180 ? `${e.spin} on, ` : ''}${e.name} ${on}`.replace(/^./, c => c.toUpperCase());
}
export function grindPoints(e) {
  return e.dist * SCORE.grindMetre * (e.name === 'Boardslide' ? SCORE.boardslide : e.name === '50-50' ? 1 : SCORE.press) + spinPoints(e.spin);
}

// ---------- The chain ----------
export class Chain {
  // on.bank(points, mult, count), on.lost(points), on.change()
  constructor(on) { this.on = on; this.stoke = 0; this.reset(); }
  reset() { this.pot = 0; this.mult = 1; this.count = 0; this.time = 0; this.seen = new Map(); this.list = []; }
  get live() { return this.time > 0; }
  get full() { return this.stoke >= 0.999; }

  // A proper trick: adds points, raises the multiplier, refills the timer.
  trick(name, points) {
    const times = this.seen.get(name) || 0;
    this.seen.set(name, times + 1);
    let p = points * Math.pow(SCORE.repeat, times) * (this.full ? SCORE.onFire : 1);
    p = Math.round(p / 5) * 5;
    if (this.count) this.mult = Math.min(SCORE.maxChain, this.mult + 1);
    this.count++;
    this.pot += p;
    this.time = SCORE.chainTime;
    this.list.push(name);
    this.addStoke(STOKE.trick(p));
    this.on.change();
    return p;
  }
  // Something small that keeps a chain going: a near miss, a carve, a star.
  spice(points, stoke, time) {
    this.addStoke(stoke);
    if (points && (this.live || points >= SCORE.near)) { this.pot += Math.round(points); if (!this.live) this.time = 0.01; }
    if (this.live) this.time = Math.min(SCORE.chainTime, this.time + time);
    this.on.change();
  }
  addStoke(x) {
    const before = this.full;
    this.stoke = Math.min(1, Math.max(0, this.stoke + x));
    if (this.full && !before) this.on.full();
  }
  // held: in the air or on a rail, when the clock waits for you.
  tick(dt, held) {
    if (!this.live || held) return;
    this.time -= dt;
    if (this.time <= 0) this.bank();
  }
  bank() {
    const { pot, mult, count, list } = this;
    this.reset();
    if (pot > 0) this.on.bank(Math.round(pot * mult), mult, count, list);
  }
  lose() {
    const lost = Math.round(this.pot * this.mult);
    this.reset();
    this.stoke *= 1 - STOKE.crash;
    this.on.lost(lost);
  }
}
