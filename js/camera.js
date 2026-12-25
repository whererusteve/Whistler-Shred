// The camera operator. Each situation (riding, on a chairlift, in the locker, a
// photo...) has its own framing; switching between them glides from one to the next.
import * as THREE from '../vendor/three.module.min.js';

export const CAMERA = {
  lens: 55,            // degrees. A narrow lens keeps slopes looking as steep as they are; a wide one flattens them
  speedLens: 8,        // extra at top speed
  distance: 4.8,       // metres behind the rider...
  speedDistance: 0.055, // ...plus this much per m/s
  height: 1.95,
  bank: 0.075,         // how much the view tips into a turn
  shake: 1,            // 0 turns off landing and wipeout shake
};
const { clamp, lerp, damp } = THREE.MathUtils;
const V = () => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0), _a = V(), _b = V(), _look = V(), _q = new THREE.Quaternion(), _r = new THREE.Quaternion(), Z = new THREE.Vector3(0, 0, 1);
const ease = t => t * t * t * (t * (t * 6 - 15) + 10);

export class CameraRig {
  constructor(camera, terrain, buildings) {
    this.camera = camera; this.terrain = terrain; this.buildings = buildings; this.mode = 'title';
    this.dir = new THREE.Vector3(0, 0, 1);     // which way we're looking along the slope
    this.y = 0; this.vy = 0; this.roll = 0; this.swing = 0; this.dist = CAMERA.distance; this.fov = CAMERA.lens; this.low = 0;
    this.jolt = 0; this.glide = 1; this.glideTime = 1; this.from = { p: V(), q: new THREE.Quaternion(), fov: 55 };
    this.off = { x: 0, y: 0 }; this.orbit = { a: 0.6, up: 0.18, r: 4.4 }; this.focus = { h: 0.95, r: 3.7 };
    this.t = 0; this.tilt = 0; this.free = { x: 0, y: 0 };
  }
  // Change framing. seconds: how long to glide over (0 = cut).
  go(mode, seconds = 1) {
    if (mode === this.mode && seconds) return;
    this.mode = mode;
    this.from.p.copy(this.camera.position); this.from.q.copy(this.camera.quaternion); this.from.fov = this.camera.fov;
    this.glide = seconds ? 0 : 1; this.glideTime = seconds || 1;
  }
  shake(x) { this.jolt = Math.min(1, this.jolt + x * CAMERA.shake); }
  // Jump straight to behind the rider.
  snap(rider, ride) {
    rider.forward(this.dir);
    if (ride) this.dir.set(ride.lift.dir.x, 0, ride.lift.dir.z);
    this.y = rider.p.y; this.vy = 0; this.roll = this.swing = this.low = 0; this.jolt = 0;
    this.dist = CAMERA.distance;
    this.update(0, rider, ride);
  }

  update(dt, rider, ride = null) {
    const c = this.camera;
    this.t += dt;
    let fov = CAMERA.lens, offX = 0, offY = 0, floor = 0.6;
    const tall = c.aspect < 1;
    if (this.mode === 'chase') { fov = this.chase(dt, rider, ride); floor = 1.0; }
    else if (this.mode === 'chair') fov = this.chair(rider, ride);
    else if (this.mode === 'photo') { this.around(rider, this.orbit.a, this.orbit.up, this.orbit.r, 0.8); fov = 46; floor = 0.25; }
    else {
      // Looking at the rider from the front, on the side their toes point.
      const locker = this.mode === 'locker', done = this.mode === 'finish', f = this.focus;
      const sway = done ? this.t * 0.16 : Math.sin(this.t * 0.35) * (locker ? 0.5 : 0.32) + (locker ? 0 : 0.35);
      this.around(rider, sway, locker ? 0.10 : 0.12, locker ? f.r : done ? 4.6 : 4.1, locker ? f.h : 0.95);
      fov = locker ? 42 : 50;
      // Shift the picture so the rider stands in the space the panel leaves free.
      if ((this.measure = (this.measure || 0) - dt) <= 0) {
        this.measure = 0.25;
        const W = window.innerWidth, H = window.innerHeight, b = document.getElementById(locker ? 'locker' : done ? 'finish' : 'intro').getBoundingClientRect();
        this.free = !b.width ? { x: 0, y: 0 } : b.width > W * 0.8 ? { x: 0, y: (1 - b.top / H) / 2 } : done ? { x: (1 - b.left / W) / 2, y: 0 } : { x: -b.right / W / 2, y: 0 };
      }
      offX = this.free.x; offY = this.free.y;
    }
    // Upright phones see a narrow slice, so give them a taller view.
    if (tall) fov *= lerp(1.24, 1, clamp((c.aspect - 0.46) / 0.54, 0, 1));
    const ground = this.terrain.groundHeight(c.position.x, c.position.z) + floor;
    if (c.position.y < ground) { c.position.y = ground; c.lookAt(_look); if (this.mode === 'chase') c.rotateZ(this.roll); }

    // Shake: small quick turns of the head that die away.
    if (this.jolt > 0.001) {
      const s = this.jolt * this.jolt * 0.045, t = this.t * 37;
      c.rotateX(Math.sin(t) * s); c.rotateY(Math.sin(t * 1.31 + 1) * s * 0.7); c.rotateZ(Math.sin(t * 0.87 + 2) * s);
      this.jolt = Math.max(0, this.jolt - dt * 1.9);
    }
    // Gliding in from the last framing.
    if (this.glide < 1) {
      this.glide = Math.min(1, this.glide + dt / this.glideTime);
      const k = ease(this.glide);
      c.position.lerpVectors(this.from.p, _a.copy(c.position), k);
      const up = this.terrain.groundHeight(c.position.x, c.position.z) + 0.8; if (c.position.y < up) c.position.y = up;
      _q.copy(c.quaternion); c.quaternion.copy(this.from.q).slerp(_q, k);
      fov = lerp(this.from.fov, fov, k);
    }
    const k = dt ? 1 - Math.exp(-5 * dt) : 1;
    this.off.x += (offX - this.off.x) * k; this.off.y += (offY - this.off.y) * k;
    const w = window.innerWidth, h = window.innerHeight;
    if (Math.abs(this.off.x) + Math.abs(this.off.y) > 0.002) c.setViewOffset(w, h, this.off.x * w, this.off.y * h, w, h);
    else if (c.view && c.view.enabled) c.clearViewOffset();
    c.fov = fov;
    c.updateProjectionMatrix();
    c.updateMatrixWorld();
  }

  // Behind and above, following the way you're moving (not the way the board points,
  // so spins don't make the view spin).
  chase(dt, r, ride) {
    const c = this.camera, C = CAMERA, p = r.p, v = r.v, hs = Math.hypot(v.x, v.z), speed = Math.min(40, v.length());
    const air = !r.contact && !r.grind && !ride && r.airTime > 0.25;
    if (ride) _a.set(ride.lift.dir.x, 0, ride.lift.dir.z);
    else if (hs > 2) _a.set(v.x / hs, 0, v.z / hs);
    else r.forward(_a).multiplyScalar(1);
    if (_a.dot(this.dir) < -0.95) _a.x += 0.3;                     // turning right round: pick a side
    this.dir.lerp(_a, 1 - Math.exp(-(air ? 1.6 : hs > 2 ? 3.1 : 1.6) * dt)).normalize();
    // Height follows smoothly, so bumps move the rider and not the whole world.
    this.vy = damp(this.vy, v.y, 6, dt); this.y += this.vy * dt; this.y = damp(this.y, p.y, 8, dt);
    if (ride || Math.abs(this.y - p.y) > 5) this.y = p.y;           // a cable car climbs smoothly already
    this.low = damp(this.low, air ? clamp((p.y - this.terrain.groundHeight(p.x, p.z)) / 6, 0, 1) : 0, 3, dt);
    const back = C.distance + speed * C.speedDistance + (r.boosting ? 0.9 : 0) + this.low * 1.6 + (ride ? 2 : 0);
    this.dist = damp(this.dist, back, 3, dt);
    const lean = r.contact && r.crashed <= 0 ? r.lean : 0;
    this.roll = damp(this.roll, -lean * C.bank, 4, dt); this.swing = damp(this.swing, ride ? -3.4 : lean * 0.55, 3, dt);      // out to the side on a lift, clear of the cable
    const up = C.height + speed * 0.022 + this.low * 1.3 + (ride ? 0.7 : 0);
    const sx = this.dir.z, sz = -this.dir.x;                       // to the left of the view
    c.position.set(p.x - this.dir.x * this.dist + sx * this.swing, this.y + up, p.z - this.dir.z * this.dist + sz * this.swing);
    // Don't let a roll in the slope hide the rider.
    const mx = (c.position.x + p.x) / 2, mz = (c.position.z + p.z) / 2, block = this.terrain.groundHeight(mx, mz) + 0.7 - (c.position.y + this.y + 0.8) / 2;
    if (block > 0) c.position.y += block * 2;
    // On steep ground, look down the slope.
    const slope = clamp(hs > 3 ? v.y / hs : 0, -0.7, 0.1);
    this.tilt = dt ? damp(this.tilt, slope, 2.5, dt) : slope;
    _look.set(p.x + this.dir.x * 4.5, this.y + 1.15 - this.low * 1.2 + this.tilt * 2.2, p.z + this.dir.z * 4.5);
    if (ride) { _look.x += sx * this.swing * 0.35; _look.z += sz * this.swing * 0.35; _look.addScaledVector(this.dir, -1.5); }
    if (ride && c.aspect < 1) { _look.x -= sx * this.swing * 0.6; _look.z -= sz * this.swing * 0.6; }
    c.up.copy(UP); c.lookAt(_look); c.rotateZ(this.roll);
    this.fov = damp(this.fov, C.lens + clamp((speed - 6) / 24, 0, 1) * C.speedLens + (r.boosting ? 4 : 0), 3, dt);
    return this.fov;
  }

  // A three-quarter view from beside the chair, with the lift line ahead.
  chair(r, ride) {
    const c = this.camera, p = r.p, d = ride.lift.dir, k = Math.sin(this.t * 0.17) * 0.5 + 0.5;
    c.position.set(p.x + d.x * lerp(0.4, 2.6, k) + d.z * 4.5, p.y + lerp(0.7, 1.3, k), p.z + d.z * lerp(0.4, 2.6, k) - d.x * 4.5);
    _look.set(p.x + d.x * 1.4, p.y + 0.35, p.z + d.z * 1.4);
    c.up.copy(UP); c.lookAt(_look);
    return 58;
  }

  // Circling the rider. angle 0 = straight in front of their chest.
  around(r, angle, up, radius, h) {
    const c = this.camera, f = r.forward(_b), way = (r.outfit.stance === 'goofy' ? -1 : 1) * (r.sw ? -1 : 1);
    _a.set(-f.z * way, 0, f.x * way).applyAxisAngle(UP, angle);
    // Closer in if a building is in the way.
    for (let i = 0; i < 6; i++, radius *= 0.8) {
      const flat = Math.cos(up) * radius;
      c.position.set(r.p.x + _a.x * flat, r.p.y + h + Math.sin(up) * radius, r.p.z + _a.z * flat);
      if (!this.buildings.hit(c.position.x, c.position.z, c.position.y, 0.6)) break;
    }
    _look.set(r.p.x, r.p.y + h, r.p.z);
    c.up.copy(UP); c.lookAt(_look);
  }
}
