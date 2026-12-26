// The snowboarder's physics: how the board moves on snow, through the air and
// along a rail. The figure you see is posed in figure.js from what happens here.
import * as THREE from '../vendor/three.module.min.js';
import { BOARDS, DEFAULT_OUTFIT } from './outfit.js';
import { Figure, GRABS } from './figure.js';

// All the feel of the game lives in these numbers. Units: metres, seconds.
// "g" means multiples of gravity: 1 g of sideways grip is a turn that presses
// you into the snow as hard as your own weight.
export const PHYSICS = {
  gravity: 9.81,
  snowFriction: 0.03,   // gliding friction on groomed snow
  brakeFriction: 0.45,  // holding a stop once you've nearly stopped
  drag: 0.0076,         // air resistance; sets top speed (~75-85 km/h on a steep pitch)
  tuckDrag: 0.0049,     // crouched "tuck" for more speed
  carveG: 1.3,          // grip of an edge locked in a clean carve (a strong rider holds 1.3-1.5 g)
  skidG: 0.6,           // grip once the board is sliding sideways (much less: that's a wash-out)
  brakeG: 0.72,         // a hockey stop: board across the hill, scraping speed off
  heelGrip: 0.93,       // heelside holds a little less than toeside
  breakaway: 1.3,       // sideways slide (m/s) at which a carve lets go...
  hookup: 0.5,          // ...and the slide speed below which the edge bites again
  overdrive: 1.05,      // holding a turn asks for slightly more than the edge has, so long hard turns drift
  sidecut: 9,           // board's turning radius on a gentle edge (m); tighter as it tips over
  edgeTime: 0.22,       // seconds to roll from flat onto an edge
  carveDrag: 0.06,      // speed lost to the snow in a hard carve (share of the turning force)
  align: 2.5,           // how quickly the nose swings back to the direction of travel when you let go
  turnSlow: 2.4,        // pivoting the board with your feet at low speed (radians/s)
  slideAlign: 4,        // in a slide (e.g. an off-line landing), how fast the nose swings back to where you're going
  slidePivot: 2,        // ... and how much faster steering can help it round (radians/s)
  push: 3.4,            // skating push on flats (m/s²), fading out by...
  pushTop: 11.5,        // ...this speed (m/s): about 40 km/h
  ollie: 2.6,           // basic jump pop (m/s): about 0.35 m off the snow, like a real ollie
  ollieCharged: 1.6,    // extra pop when held: up to about 0.9 m, a strong ollie
  airSpin: 6.5,         // top spin speed in the air (radians/s)
  spinUp: 0.15,         // seconds to wind a spin up to speed...
  spinDown: 0.2,        // ...and to open up and stop it
  heavyImpact: 11,      // landing this hard (m/s into the slope) buckles your knees and costs speed
  crashImpact: 15.5,    // landing this hard is a wipeout (about a 12 m drop onto flat ground)
  crashAngle: 0.45,     // land more than ~63° sideways and you wipe out
  coyote: 0.14,         // seconds after leaving a lip that a jump still counts (your thumb is allowed to be late)
  lipPop: 1.15,         // extra pop for letting go right on the lip of a jump
  flipSpeed: 6.9,       // top flip speed (radians/s): a backflip takes about a second
  flipRoom: 0.62,       // seconds of air left needed to start a flip
  flipCrash: 1.0,       // land more than ~57° from upright and you wipe out
  settle: 5.2,          // how fast you tidy up a spin or flip once you let go (radians/s)
  boost: 5.0,           // extra push while spending Stoke (m/s²)...
  boostTop: 31,         // ...up to this speed (m/s): about 110 km/h
  railCatch: 0.62,      // how close to a rail (m) counts as landing on it
  railGrip: { rail: 0.03, box: 0.05, log: 0.08 },   // sliding friction on metal, plastic and wood
};

const UP = new THREE.Vector3(0, 1, 0);
const NO_INPUT = { steer: 0, jump: false, brake: false, tuck: false, flip: 0, boost: false };
// Which grab you get: hold the grab button on its own, or while turning left or
// right. Let go and grab again in the same air to link the next one in the list.
const GRAB_LIST = {
  none: ['indy', 'tail', 'stalefish', 'crail'],
  left: ['melon', 'nose', 'method', 'stalefish'],
  right: ['mute', 'japan', 'tail', 'crail'],
};

export class Rider {
  constructor(terrain, scene, outfit = DEFAULT_OUTFIT) {
    this.terrain = terrain;
    this.p = new THREE.Vector3();
    this.lastSafe = new THREE.Vector3();
    this.v = new THREE.Vector3();
    this.yaw = 0;
    this.n = new THREE.Vector3(0, 1, 0);
    this.contact = true;
    this.airTime = 0;
    this.spin = 0;          // how far we've rotated in this air (radians)
    this.spinRate = 0;      // how fast we're rotating in the air
    this.charge = 0;        // jump charge 0..1
    this.crashed = 0;       // seconds left in a wipeout
    this.edge = 0;          // -1..1: how far the board is tipped onto its left (-) or right (+) edge
    this.locked = true;     // edge holding a clean carve (false = sliding)
    this.sw = false;        // riding switch (tail first)
    this.lean = 0;          // how far the rider leans into the turn (radians)
    this.load = 1;          // how hard the snow pushes back, in g
    this.compress = 0;      // knees soaking up a landing, 1..0
    this.grab = 0;          // seconds the current grab has been held
    this.grabName = null;   // which grab
    this.grabs = [];        // grabs done in this air: { name, time }
    this.flip = 0;          // how far we've flipped in this air (radians, + = forwards)
    this.flipRate = 0;
    this.flipAxis = new THREE.Vector3(1, 0, 0);
    this.offSnow = 0;       // seconds since the board last touched the snow
    this.landIn = 9;        // seconds until we'll touch down (a guess, refreshed as we fly)
    this.top = 0;           // highest we've been above the snow in this air
    this.grind = null;      // sliding a rail, box or log: { rail, s, v, turn, ... }
    this.railWait = 0;      // a moment after leaving a rail when it can't catch us again
    this.boosting = false;  // spending Stoke (the game decides if there's any left)
    this.crashT = 0;        // seconds since a wipeout began
    this.crashAxis = new THREE.Vector3(1, 0, 0);
    this.turnTime = 0;      // seconds spent in the current hard carve
    this.skid = 0;          // how sideways the board is sliding, 0..1
    this.carve = 0;         // how much snow we're spraying
    this.input = NO_INPUT;
    this.events = [];       // notes for the score, sound and effects: { type: 'jump' | 'land' | 'crash' | ... }
    this.rails = [];        // things to slide on (set by the course)
    this.passed = new Map();// trees we've just brushed past
    this.cheer = 0;
    this.figure = new Figure(scene);
    this.setOutfit(outfit);
  }

  // Change clothes and board. The board also changes how the rider handles.
  setOutfit(outfit) {
    this.outfit = outfit;
    this.board = BOARDS[outfit.board].stats;
    this.figure.setOutfit(outfit);
  }

  place(x, z, dirX, dirZ, speed = 0) {
    this.p.set(x, this.terrain.groundHeight(x, z), z);
    this.yaw = Math.atan2(dirX, dirZ);
    const n = this.terrain.normalAt(x, z);
    this.v.set(dirX * speed, -(dirX * n.x + dirZ * n.z) / n.y * speed, dirZ * speed);     // along the slope, not off it
    this.crashed = 0;
    this.airTime = 0;
    this.contact = true;
    this.edge = 0; this.lean = 0; this.locked = true; this.sw = false;
    this.spinRate = 0; this.spin = 0; this.compress = 0; this.charge = 0;
    this.endAir(); this.grind = null; this.offSnow = 0; this.turnTime = 0; this.cheer = 0;
    this.lastSafe.copy(this.p);
    this.figure.settled = false;
  }
  endAir() { this.grab = 0; this.grabName = null; this.grabs = []; this.flip = 0; this.flipRate = 0; this.top = 0; this.landIn = 9; this.spin = 0; this.airTime = 0; this.offRail = false; }

  forward(out = new THREE.Vector3()) {
    return out.set(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }

  speed() { return this.v.length(); }

  step(dt, input) {
    const P = PHYSICS, T = this.terrain, B = this.board;
    const p = this.p, v = this.v;
    const n = T.normalAt(p.x, p.z, this.n);
    const gap = p.y - T.groundHeight(p.x, p.z);
    this.contact = gap < 0.15;
    const steer = this.crashed > 0 ? 0 : input.steer;
    this.input = input;
    this.boosting = !!input.boost && this.crashed <= 0;
    this.railWait = Math.max(0, this.railWait - dt);
    this.cheer = Math.max(0, this.cheer - dt);
    if (this.grind) { this.slide(dt, input, steer); return; }
    if (this.crashed <= 0 && this.railWait <= 0 && this.catchRail()) return;
    // Which way the rider faces: toeside is on the right for a regular rider (left foot forward).
    let toeRight = (this.outfit.stance === 'goofy') === this.sw;

    v.y -= P.gravity * dt;
    this.compress = Math.max(0, this.compress - dt * 2.2);
    let load = 0;

    if (this.crashed > 0) {
      this.crashed -= dt; this.crashT += dt;
      v.multiplyScalar(Math.exp(-2.5 * dt));
      this.edge = 0; this.spinRate = 0;
      if (this.crashed <= 0) this.recover();
    } else if (this.contact) {
      // Board axes on the slope: bf along the board, side out to the rider's left.
      const f = this.forward(_f);
      const bf = _bf.copy(f).addScaledVector(n, -f.dot(n)).normalize();
      const side = _side.crossVectors(n, bf);
      const vn = v.dot(n);
      let vf = v.dot(bf), vs = v.dot(side);

      // Going tail first? Then that end is now the front: we're riding switch.
      if (vf < -0.8) { this.yaw += Math.PI; vf = -vf; vs = -vs; bf.negate(); side.negate(); this.sw = !this.sw; this.edge = -this.edge; this.lean = -this.lean; toeRight = !toeRight; }
      if (!this.airTime) { this.tookOffSwitch = this.sw; this.tookOffToeRight = toeRight; }   // remembered for naming the trick
      this.onLip = T.bumpHeight(p.x, p.z) > 0.6;

      const speed = Math.hypot(vf, vs);
      const slip = Math.atan2(vs, Math.max(vf, 0.01));   // angle between where the board points and where it's going
      const braking = input.brake && speed > 1.2;
      const press = P.gravity * Math.max(0.3, n.y);       // how hard the slope holds the board

      // --- Edge: tip the board the way you steer. In a slide, stay on the uphill
      // edge (the one you're sliding away from) so the other can't catch. ---
      const edgeWant = braking || Math.abs(vs) > P.breakaway ? Math.sign(vs) || steer : steer;
      const roll = dt / P.edgeTime * B.turn;
      this.edge += THREE.MathUtils.clamp(edgeWant - this.edge, -roll, roll);
      const e = this.edge, tip = Math.abs(e);
      // Toeside is the edge the rider faces: the right edge for a regular rider.
      const heel = (e > 0) !== toeRight;

      // --- Grip: a locked carve holds far more than a sliding board. ---
      if (Math.abs(vs) > P.breakaway) this.locked = false;
      else if (Math.abs(vs) < P.hookup) this.locked = true;
      const carveGrip = P.carveG * press * B.grip * (0.45 + 0.55 * tip) * (heel ? P.heelGrip : 1);
      const grip = braking ? P.brakeG * press * B.grip
        : this.locked ? carveGrip : P.skidG * press * B.grip * (0.5 + 0.5 * tip);

      // --- Turning ---
      if (braking) {
        // Hockey stop: swing the board across the direction of travel. Steer picks
        // the side; otherwise carry on the way it's sliding, or stop heelside (facing downhill).
        const way = steer || (Math.abs(vs) > 0.4 ? Math.sign(vs) : toeRight ? -1 : 1);
        this.yaw -= THREE.MathUtils.clamp((way * 1.4 - slip) * 6, -5, 5) * dt;
      } else if (!this.locked) {
        // Sliding sideways (an off-line landing, or the tail washing out). The
        // drag of a skidding board swings the nose back to where you're going,
        // and steering can help it round, never hold it sideways. Once the edge
        // bites, a held key carves you that way. (Before, a key still held from a
        // spin could keep the board stuck sideways for as long as you held it.)
        this.yaw += slip * P.slideAlign * Math.min(1, speed / 4) * dt;
        const pivot = -steer * P.slidePivot * B.turn;
        if (pivot * slip > 0) this.yaw += pivot * dt;
      } else {
        // An edged board follows its sidecut: tighter the further it's tipped, and
        // no tighter than the edge can hold at this speed. At walking pace you pivot it with your feet.
        const radius = P.sidecut / B.turn * Math.cos(tip * 1.05);
        const want = e * speed / radius + steer * P.turnSlow * B.turn / (1 + (speed / 6) ** 2);
        // The edge also has to hold you against the slope's sideways pull, which
        // leaves less for turning one way and more for the other.
        const pull = -P.gravity * side.y;
        const hold = this.locked ? P.overdrive * carveGrip : grip, least = 0.15 * hold;
        const v1 = Math.max(speed, 0.5);
        this.yaw -= THREE.MathUtils.clamp(want, -Math.max(least, hold + pull) / v1, Math.max(least, hold - pull) / v1) * dt;
        // Hands off, the nose swings round to where you're going.
        if (!steer && speed > 2) this.yaw += slip * P.align * Math.min(1, speed / 6) * dt;
      }

      // --- The edge pushes back against sideways sliding, up to its grip. ---
      const dvs = THREE.MathUtils.clamp(-vs, -grip * dt, grip * dt);
      const used = Math.abs(dvs) / dt;                    // turning force actually used (m/s²)
      const vs2 = vs + dvs;
      this.carve = Math.min(1, used / (1.2 * P.gravity) * (this.locked && !braking ? 0.6 : 1.1)
        + (this.locked && !braking ? 0 : Math.abs(vs) / 9));

      // Snow friction, air drag and the drag of a hard carve slow you along the board.
      const mu = input.brake && !braking ? P.brakeFriction : P.snowFriction;
      const cd = ((input.tuck || this.boosting) && speed > 6 && !input.brake ? P.tuckDrag : P.drag) * B.drag;
      const slow = (mu * press + cd * speed * speed + P.carveDrag * used) * dt;
      vf = vf > 0 ? Math.max(0, vf - slow) : Math.min(0, vf + slow);

      // Push along on the flats.
      if (input.tuck && speed < P.pushTop && !input.brake) vf += P.push * (1 - speed / P.pushTop) * dt;
      if (this.boosting && !input.brake) vf += P.boost * Math.max(0, 1 - Math.max(0, speed - P.boostTop + 6) / 6) * dt;

      // Jump: hold to charge, release to pop. Steering as you pop winds up a spin.
      if (input.jump) this.charge = Math.min(1, this.charge + dt / 0.5);
      let pop = 0;
      this.spinRate = 0;
      if (!input.jump && this.charge > 0) pop = this.pop(steer);
      this.offSnow = 0;

      v.copy(bf).multiplyScalar(vf).addScaledVector(side, vs2).addScaledVector(n, vn + pop);
      this.skid = speed > 1 ? Math.abs(vs2) / speed : 0;   // 0 = tracking straight, 1 = fully sideways
      // Lean into the turn as far as the turning force needs (1 g = 45°).
      const leanWant = used > 1.5 ? -Math.sign(dvs) * Math.min(1.05, Math.atan(used / P.gravity))
        : e * 0.22 * Math.min(1, speed / 4);
      this.lean += (leanWant - this.lean) * Math.min(1, dt * 9);
      load = n.y + used / P.gravity * 0.5;
      // A long, clean, hard carve is worth something too: counted when the turn ends.
      const hard = this.locked && !braking && used > 0.75 * P.gravity && speed > 10;
      if (hard && (!this.turnTime || this.turnTime > 0 === e > 0)) this.turnTime += dt * (e > 0 ? 1 : -1);
      else if (this.turnTime) { if (Math.abs(this.turnTime) > 0.9) this.events.push({ type: 'carve', time: Math.abs(this.turnTime), speed }); this.turnTime = 0; }
    } else {
      // In the air: left/right winds a spin up; let go and it slows as you open up.
      // Skipping off a bump isn't a jump: no spinning until you're properly airborne.
      const flying = this.airTime > 0.1 || Math.abs(this.spinRate) > 0.5;
      const want = flying ? steer * P.airSpin * B.spin : 0;
      this.spinRate += (want - this.spinRate) * Math.min(1, dt / (steer ? P.spinUp : P.spinDown));
      this.yaw -= this.spinRate * dt;
      this.spin += this.spinRate * dt;
      this.offSnow += dt;
      // A jump let go a moment after the lip still counts.
      if (this.charge > 0 && this.offSnow < P.coyote) {
        if (!input.jump) v.addScaledVector(n, this.pop(steer));
      } else this.charge = 0;
      this.guessLanding(dt);
      this.top = Math.max(this.top, gap);
      this.updateFlip(dt, input, flying);
      this.updateGrab(dt, input, steer);
      // Nearly down and hands off: turn the board to the nearest clean landing.
      // (Coming off a rail sideways? Then all the way round.)
      if (!steer && (this.landIn < 0.45 || this.offRail) && Math.hypot(v.x, v.z) > 3) {
        const off = wrapPi(Math.atan2(v.x, v.z) - this.yaw), near = Math.abs(off) > Math.PI / 2 ? wrapPi(off + Math.PI) : off;
        if (Math.abs(near) < 1.15 || this.offRail) { const k = THREE.MathUtils.clamp(near, -P.settle * dt, P.settle * dt); this.yaw += k; if (!this.offRail) this.spin -= k; }
      }
      v.multiplyScalar(1 - 0.0006 * v.length() * dt);
      this.edge *= 1 - Math.min(1, dt * 6);
      this.turnTime = 0; this.skid = 0; this.carve = 0;
      this.lean *= 1 - Math.min(1, dt * 4);
    }
    this.load += (load - this.load) * Math.min(1, dt * 6);

    if (gap > 0.3) this.airTime += dt;

    this.lastSafe.copy(p);
    p.addScaledVector(v, dt);

    // Keep inside the map.
    const pad = 4;
    if (p.x < pad || p.x > T.sizeX - pad) { p.x = THREE.MathUtils.clamp(p.x, pad, T.sizeX - pad); v.x = 0; }
    if (p.z < pad || p.z > T.sizeZ - pad) { p.z = THREE.MathUtils.clamp(p.z, pad, T.sizeZ - pad); v.z = 0; }

    // Touching down: stop at the surface and lose the speed going into it.
    const ground = T.groundHeight(p.x, p.z);
    if (p.y < ground) {
      const n2 = T.normalAt(p.x, p.z, _n2);
      const into = v.dot(n2);
      p.y = ground;
      if (into < 0) v.addScaledVector(n2, -into);
      if (this.airTime > 0.35 && this.crashed <= 0) this.land(-into);
      this.endAir();
    }
  }

  // Leave the snow. Steering as you pop winds up a spin.
  pop(steer) {
    const P = PHYSICS, B = this.board;
    const onLip = this.onLip;
    const up = (P.ollie + P.ollieCharged * this.charge) * B.pop * (onLip ? P.lipPop : 1);
    this.events.push({ type: 'jump', power: this.charge, perfect: onLip && this.charge > 0.3 });
    this.charge = 0;
    this.spinRate = steer * P.airSpin * B.spin * 0.5;
    return up;
  }

  // Follow the arc ahead to see when it meets the snow (checked about 12 times a second).
  guessLanding(dt) {
    this.landIn -= dt;
    this.guessWait = (this.guessWait || 0) - dt;
    if (this.guessWait > 0 && this.airTime > 0) return;
    this.guessWait = 0.08;
    const { p, v } = this, T = this.terrain;
    for (let t = 0.06; t < 5; t += 0.06) {
      if (p.y + v.y * t - 0.5 * PHYSICS.gravity * t * t < T.groundHeight(p.x + v.x * t, p.z + v.z * t)) { this.landIn = t; return; }
    }
    this.landIn = 5;
  }

  // Flips: hold to keep turning over. Let go (or run out of room) and the body
  // opens up and settles at the nearest upright.
  updateFlip(dt, input, flying) {
    const P = PHYSICS, full = Math.PI * 2, way = input.flip || 0;
    if (way && flying && !this.flip && !this.flipRate && this.landIn > P.flipRoom) {
      const { x, z } = this.v, d = Math.hypot(x, z);
      if (d > 1) this.flipAxis.set(z / d, 0, -x / d); else this.flipAxis.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      this.flipRate = way * 2.5;
    }
    if (!this.flip && !this.flipRate) return;
    const past = Math.abs(this.flip) / full, left = Math.ceil(past - 0.02) - past;      // share of a turn left to upright
    const carryOn = way && way === Math.sign(this.flipRate || this.flip) && this.landIn > left * full / P.flipSpeed + 0.12;
    if (carryOn) this.flipRate += (way * P.flipSpeed * Math.sqrt(this.board.spin) - this.flipRate) * Math.min(1, dt * 7);
    else {
      // Finish the turn if it's mostly done or there's time; otherwise come back.
      const dir = Math.sign(this.flip) || way, goal = past % 1 > 0.36 || past > 0.36 && past % 1 > 0.12 ? Math.ceil(past) : Math.floor(past);
      const off = goal * full * dir - this.flip;
      this.flipRate = THREE.MathUtils.clamp(off * 7, -P.settle * 1.25, P.settle * 1.25);
      if (Math.abs(off) < 0.01) { this.flip = goal * full * dir; this.flipRate = 0; }
    }
    this.flip += this.flipRate * dt;
  }

  // Hold tuck in the air to grab the board. The way you're turning picks the grab.
  updateGrab(dt, input, steer) {
    // (Still tucked from the run-in? Then only grab if there's room, not on every little hop.)
    if (input.tuck && this.airTime > 0.16 && (this.grabName || this.landIn > 0.4)) {
      if (!this.grabName) {
        const used = this.grabs.map(g => g.name), list = GRAB_LIST[steer < 0 ? 'left' : steer > 0 ? 'right' : 'none'];
        this.grabName = list.find(g => !used.includes(g)) || list[0];
        if (steer < 0 && this.landIn > 1.0 && !used.includes('method')) this.grabName = 'method';   // room to show off
        this.grab = 0;
        this.grabs.push({ name: this.grabName, time: 0 });
        this.events.push({ type: 'grab', name: this.grabName });
      }
      this.grab += dt;
      this.grabs[this.grabs.length - 1].time = this.grab;
    } else { this.grabName = null; this.grab = 0; }
  }

  // ---------- Rails, boxes and logs ----------
  // Close enough above a rail and moving along it? Then the board locks on.
  catchRail() {
    const { p, v } = this;
    for (const r of this.rails) {
      const dx = p.x - r.a.x, dz = p.z - r.a.z;
      if (dx * dx + dz * dz > (r.len + 3) ** 2) continue;
      const s = dx * r.dir.x + dz * r.dir.z, off = dx * r.dir.z - dz * r.dir.x;     // along, and to the side
      if (s < -0.5 || s > r.len * 0.94 || Math.abs(off) > PHYSICS.railCatch + r.half) continue;
      const y = r.a.y + (r.b.y - r.a.y) * Math.max(0, s) / r.len, hs = Math.hypot(v.x, v.z), along = v.x * r.dir.x + v.z * r.dir.z;
      if (p.y < y - 0.42 || p.y > y + 0.30 || v.y > 2.2 || hs < 2.5 || Math.abs(along) < 0.62 * hs || along < 0) continue;
      const air = this.airTime, railYaw = Math.atan2(r.dir.x, r.dir.z);
      let turn = wrapPi(this.yaw - railYaw);
      this.grind = { rail: r, s: Math.max(0, s), v: along, off, lift: p.y - y, turn, dist: 0, time: 0, pressed: 0, slid: 0, air, spin: Math.round(Math.abs(this.spin) / Math.PI) * 180, fs: this.spin < 0 };
      this.contact = false; this.crashed = 0;
      this.events.push({ type: 'grind', kind: r.kind, spin: this.grind.spin });
      this.compress = Math.min(0.6, Math.max(0, -v.y) / 9);
      this.endAir();
      return true;
    }
    return false;
  }

  slide(dt, input, steer) {
    const P = PHYSICS, g = this.grind, r = g.rail, { p, v } = this;
    const rise = (r.b.y - r.a.y) / r.len, long = Math.sqrt(1 + rise * rise);
    // Steering turns the board across the rail; let go and it swings back to straight.
    const straight = Math.round(g.turn / Math.PI) * Math.PI, want = steer ? straight - steer * Math.PI / 2 : straight;
    g.turn += THREE.MathUtils.clamp((want - g.turn) * 9, -7, 7) * dt;
    g.v -= (P.gravity * rise / long + P.railGrip[r.kind] * P.gravity) * dt;
    if (this.boosting) g.v = Math.min(P.boostTop, g.v + P.boost * 0.7 * dt);
    g.s += g.v / long * dt; g.dist += g.v * dt; g.time += dt;
    const across = Math.abs(Math.sin(g.turn));
    if (across > 0.7) g.slid += dt; else if (input.tuck || input.brake) g.pressed += dt * (input.tuck ? 1 : -1);
    g.press = across > 0.7 ? 0 : (input.tuck ? -1 : 0) + (input.brake ? 1 : 0);
    g.off *= Math.exp(-14 * dt); g.lift *= Math.exp(-18 * dt);
    this.compress = Math.max(0, this.compress - dt * 2.2);
    p.set(r.a.x + r.dir.x * g.s + r.dir.z * g.off, r.a.y + rise * g.s + g.lift, r.a.z + r.dir.z * g.s - r.dir.x * g.off);
    v.set(r.dir.x * g.v / long, rise * g.v / long, r.dir.z * g.v / long);
    this.yaw = Math.atan2(r.dir.x, r.dir.z) + g.turn;
    this.lean *= 1 - Math.min(1, dt * 8); this.edge = 0; this.carve = 0; this.skid = 0; this.load += (1 - this.load) * Math.min(1, dt * 6);
    this.n.set(-r.dir.x * rise, 1, -r.dir.z * rise).normalize();
    this.lastSafe.copy(p);
    let off = g.s >= r.len || g.v < 0.8;
    if (input.jump) this.charge = Math.min(1, this.charge + dt / 0.35);
    else if (this.charge > 0) { v.y += this.pop(steer) * 1.05; off = true; }
    if (off) {
      this.grind = null; this.railWait = 0.35; this.charge = 0; this.offSnow = 0.2;
      this.endAir(); this.airTime = 0.12; this.guessWait = 0; this.offRail = true;
      const side = g.slid > Math.abs(g.pressed) && g.slid > 0.25;
      this.events.push({ type: 'grindEnd', kind: r.kind, dist: g.dist, time: g.time, spin: g.spin,
        name: side ? 'Boardslide' : Math.abs(g.pressed) > 0.3 ? (g.pressed > 0 ? 'Nosepress' : 'Tailpress') : '50-50' });
    }
  }

  land(impact) {
    const P = PHYSICS;
    const f = this.forward(_f);
    const h = _h.set(this.v.x, 0, this.v.z);
    const hs = h.length();
    const align = hs > 1 ? Math.abs(f.dot(h) / hs) : 1;
    const turns = Math.round(Math.abs(this.spin) / Math.PI) * 180, full = Math.PI * 2;
    const flips = Math.round(Math.abs(this.flip) / full), tipped = Math.abs(Math.abs(this.flip) - flips * full);
    this.spinRate = 0;
    if (impact > P.crashImpact || align < P.crashAngle || tipped > P.flipCrash) {
      this.crash();
      return;
    }
    // The board lands pointing wherever you left it. Off-line, it skids until the
    // edge bites: a sketchy landing that costs speed. A hard one buckles the knees.
    const heavy = impact > P.heavyImpact;
    if (heavy) this.v.multiplyScalar(0.8);
    this.compress = Math.min(1, 0.25 + impact / 9);
    const quality = heavy || align < 0.80 || tipped > 0.5 ? 'sketchy' : align > 0.97 && tipped < 0.2 ? 'stomped' : 'clean';
    this.events.push({ type: 'land', spin: turns, air: this.airTime, heavy, quality, impact: Math.min(1, impact / P.crashImpact), top: this.top,
      flips, flipWay: Math.sign(this.flip), frontside: (this.spin < 0) === this.tookOffToeRight, fromSwitch: this.tookOffSwitch, grabs: this.grabs });
  }

  crash() {
    const hs = Math.hypot(this.v.x, this.v.z);
    if (hs > 1) this.crashAxis.set(this.v.z / hs, 0, -this.v.x / hs); else this.crashAxis.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    this.crashed = 1.6; this.crashT = 0;
    this.crashRolls = hs > 14 ? 2 : 1;
    this.charge = 0; this.grind = null; this.boosting = false;
    this.endAir();
    this.events.push({ type: 'crash', speed: hs });
  }

  recover() {
    // Get up facing downhill.
    const n = this.terrain.normalAt(this.p.x, this.p.z);
    const dx = n.x, dz = n.z;
    if (Math.hypot(dx, dz) > 0.02) this.yaw = Math.atan2(dx, dz);
    this.v.multiplyScalar(0.2);
    this.p.y = this.terrain.groundHeight(this.p.x, this.p.z);
    this.sw = false; this.edge = 0; this.lean = 0; this.locked = true;
  }

  // Bump into trees.
  checkTrees(course) {
    // Buildings: step back out and wipe out (unless already down).
    if (course.buildings.hit(this.p.x, this.p.z, this.p.y, 0.4)) {
      this.p.copy(this.lastSafe);
      this.v.multiplyScalar(this.crashed > 0 ? 0 : 0.1);
      if (this.crashed <= 0) this.crash();
      return;
    }
    if (this.crashed > 0) return;
    // Lift stations
    for (const k of course.lifts.keepClear) {
      const dx = this.p.x - k.x, dz = this.p.z - k.z;
      if (dx * dx + dz * dz < k.r * k.r && this.p.y < k.top) {
        this.p.copy(this.lastSafe);
        this.v.multiplyScalar(0.1);
        this.crash();
        return;
      }
    }
    for (const t of course.treesNear(this.p.x, this.p.z)) {
      const dx = this.p.x - t.x, dz = this.p.z - t.z;
      const r = 0.55 + 0.9 * t.scale;
      if (dx * dx + dz * dz < r * r && this.p.y < t.y + 9 * t.scale * 2.2) {
        const d = Math.hypot(dx, dz) || 1;
        this.p.x = t.x + dx / d * r; this.p.z = t.z + dz / d * r;
        this.v.multiplyScalar(0.15);
        this.crash();
        return;
      }
      // Close, fast, and now moving away: that was a near miss.
      const fast = Math.hypot(this.v.x, this.v.z);
      if (dx * dx + dz * dz < (r + 1.3) ** 2 && fast > 9 && dx * this.v.x + dz * this.v.z > 0) {
        const key = t.x * 7919 + t.z, now = performance.now();
        if (!(now - (this.passed.get(key) || -1e9) < 4000)) {
          if (this.passed.size > 60) this.passed.clear();
          this.passed.set(key, now);
          this.events.push({ type: 'near', pan: Math.sign(dz * this.v.x - dx * this.v.z) });
        }
      }
    }
  }

  // What the figure needs to know to strike a pose.
  state() {
    const S = this._s ||= { up: new THREE.Vector3() }, inp = this.crashed > 0 ? NO_INPUT : this.input;
    const air = !this.contact && !this.seated && !this.grind;
    if (this.seated) this.sw = false;
    // On the snow the board follows the slope; in the air it levels out, then
    // tips to match the landing.
    if (air) this.terrain.normalAt(this.p.x, this.p.z, S.up).lerp(UP, 0.4).normalize();
    else S.up.copy(this.seated ? UP : this.n);
    S.p = this.p; S.vel = this.v; S.yaw = this.yaw; S.sw = this.sw; S.speed = this.speed();
    S.contact = this.contact; S.airTime = this.airTime; S.landIn = this.landIn; S.seated = !!this.seated;
    S.lean = this.lean; S.load = this.load; S.compress = this.compress; S.charge = this.charge; S.carve = this.carve;
    S.steer = inp.steer; S.tuck = inp.tuck; S.brake = inp.brake; S.boost = this.boosting;
    S.spinRate = air ? this.spinRate : 0; S.flip = this.flip; S.flipRate = this.flipRate; S.flipAxis = this.flipAxis;
    S.grab = air ? this.grabName : null; S.grabTime = this.grab;
    S.grind = this.grind ? this.grind.rail.kind : null; S.press = this.grind ? this.grind.press : 0;
    S.slideLook = undefined;
    S.crashed = this.crashed; S.crashT = this.crashT; S.crashAxis = this.crashAxis; S.crashRolls = this.crashRolls;
    S.cheer = this.cheer; S.lookAt = this.lookAt; S.snowing = this.snowing || 0;
    return S;
  }
  updateModel(dt, time) { this.figure.update(dt, time, this.state()); }
}

export { GRABS };
const wrapPi = a => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const _f = new THREE.Vector3(), _bf = new THREE.Vector3(), _side = new THREE.Vector3();
const _n2 = new THREE.Vector3(), _h = new THREE.Vector3();
