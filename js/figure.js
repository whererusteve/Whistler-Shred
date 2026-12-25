// The rider you see: takes what the physics is doing (rider.js) and moves the
// body the way a snowboarder would.
//
// How it works, in plain words:
//  1. A "pose" is a short list of numbers: where the hips are, how far the back
//     bends, where each hand is, how the board is tilted under the feet.
//  2. Every situation (cruising, a hard toeside turn, a method grab, sitting on
//     a chair) sets the pose it would like.
//  3. Each number is on a spring, so the body eases, lags and overshoots
//     towards that pose instead of snapping: that's what makes it look alive.
//  4. Knees and elbows are worked out from the hips, feet and hands ("inverse
//     kinematics"), and the bones are placed to match.
import * as THREE from '../vendor/three.module.min.js';
import { buildRiderModel, SHARED } from './outfit.js';
import { BODY as B, BONES, BONE_INDEX, BONE_AT, REST, KNEE_POLE, ELBOW_POLE } from './body.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const Q = () => new THREE.Quaternion();
const UP = V(0, 1, 0);
const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp;
const ease = t => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };

// ---------- Grabs ----------
// Each grab: which hand (lead = front, rear = back), where it holds the board
// (x: -1 toe edge, +1 heel edge, 0 = the tip; z: along the board, + towards the
// front foot) and how the body folds round it.
export const GRABS = {
  indy:      { name: 'Indy',      hand: 'rear', x: -1, z: -0.06, hipY: 0.56, hipX: 0.05, bend: 0.95, tilt: -0.30, roll: -0.10, other: [-0.06, 0.50, 0.50], look: 0.9 },
  mute:      { name: 'Mute',      hand: 'lead', x: -1, z: 0.12, hipY: 0.56, hipX: 0.06, bend: 0.92, tilt: 0.28, roll: -0.12, other: [0.16, 0.44, 0.54], look: 0.7 },
  melon:     { name: 'Melon',     hand: 'lead', x: 1, z: 0.03, hipY: 0.52, hipX: -0.12, bend: 0.46, tilt: 0.30, roll: 0.32, other: [-0.26, 0.52, 0.42], look: 1.15 },
  method:    { name: 'Method',    hand: 'lead', x: 1, z: 0.13, hipY: 0.70, hipX: -0.17, bend: -0.22, tilt: 0.42, roll: 1.05, up: 0.20, back: 0.20, other: [-0.32, 0.72, 0.34], look: 1.2, hold: 0.55 },
  stalefish: { name: 'Stalefish', hand: 'rear', x: 1, z: -0.05, hipY: 0.52, hipX: -0.12, bend: 0.50, tilt: -0.34, roll: 0.28, other: [-0.22, 0.52, 0.46], look: 0.95 },
  tail:      { name: 'Tail grab', hand: 'rear', x: 0, z: -0.70, hipY: 0.58, hipX: 0.0, bend: 0.50, tilt: -0.66, pitch: 0.42, slide: 0.16, other: [-0.16, 0.58, 0.46], look: 1.0 },
  nose:      { name: 'Nose grab', hand: 'lead', x: 0, z: 0.70, hipY: 0.58, hipX: 0.0, bend: 0.50, tilt: 0.66, pitch: 0.36, slide: -0.16, other: [0.02, 0.62, 0.44], look: 0.9 },
  japan:     { name: 'Japan air', hand: 'lead', x: -1, z: 0.14, hipY: 0.66, hipX: -0.10, bend: 0.25, tilt: 0.40, roll: 0.75, up: 0.16, back: 0.24, twist: -0.4, other: [0.10, 0.74, 0.36], look: 1.1, hold: 0.55 },
  crail:     { name: 'Crail',     hand: 'rear', x: -1, z: 0.34, hipY: 0.56, hipX: 0.04, bend: 0.98, tilt: 0.12, twist: -0.6, roll: -0.10, pitch: 0.18, other: [0.10, 0.56, 0.44], look: 0.8 },
};

// ---------- Springs ----------
// name: [how quickly it reacts, how much it's damped (1 = no overshoot), start]
const CHANNELS = {
  hipX: [15, 0.95, 0.02], hipY: [16, 0.85, 0.9], hipZ: [13, 0.95, 0],
  bend: [12, 0.80, 0.25], twist: [11, 0.78, 0], tilt: [11, 0.80, 0], look: [9, 0.95, 0], nod: [10, 0.9, 0],
  lx: [11, 0.60, -0.2], ly: [10, 0.55, 0.2], lz: [11, 0.62, 0.44],
  rx: [11, 0.60, -0.1], ry: [10, 0.55, 0.15], rz: [11, 0.62, -0.42],
  gl: [15, 1, 0], gr: [15, 1, 0],           // how firmly each hand holds the board, 0..1
  bx: [15, 0.9, 0], by: [16, 0.9, 0], bz: [14, 0.9, 0], bp: [15, 0.75, 0], br: [14, 0.8, 0], bw: [13, 0.8, 0], // board under the feet
};
const NAMES = Object.keys(CHANNELS), IX = Object.fromEntries(NAMES.map((n, i) => [n, i]));

// ---------- Limb directions ----------
// A turn that points along `dir`, with the joint's hinge along `hinge`.
const _fx = V(), _fy = V(), _fz = V(), _fm = new THREE.Matrix4();
function facing(dir, hinge, out) {
  _fy.copy(dir).normalize();
  _fx.copy(hinge).addScaledVector(_fy, -hinge.dot(_fy)).normalize();
  _fz.crossVectors(_fx, _fy);
  return out.setFromRotationMatrix(_fm.makeBasis(_fx, _fy, _fz));
}
// Find a knee or elbow: the bones have fixed lengths, so it sits off the
// straight line between the two ends, pushed towards `pole`.
const _u = V(), _p = V();
function bendJoint(top, end, l1, l2, pole, out, hinge) {
  _u.copy(end).sub(top);
  const dist = clamp(_u.length(), Math.abs(l1 - l2) + 0.001, l1 + l2 - 0.0005);
  _u.normalize();
  const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const off = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  _p.copy(pole).addScaledVector(_u, -pole.dot(_u)).normalize();
  hinge.crossVectors(_p, _u);
  return out.copy(top).addScaledVector(_u, along).addScaledVector(_p, off);
}
// The same directions in the pose the clothes were cut in, turned round, so that
// (now) x (then, undone) = how far each limb has turned.
const v3 = a => V(a[0], a[1], a[2]);
const UNDO = {};
for (const [n, s] of [['L', 1], ['R', -1]]) {
  const h = V(), j = V(), q = Q();
  const hip = v3(REST['hip' + n]), ank = v3(REST['ankle' + n]), sho = v3(REST['sho' + n]), wri = v3(REST['wrist' + n]);
  bendJoint(hip, ank, B.thigh, B.shin, v3(KNEE_POLE(s)), j, h);
  UNDO['thigh' + n] = facing(j.clone().sub(hip), h, q).clone().invert(); UNDO['shin' + n] = facing(ank.clone().sub(j), h, q).clone().invert();
  bendJoint(sho, wri, B.upperArm, B.foreArm, v3(ELBOW_POLE(s)), j, h);
  UNDO['upper' + n] = facing(j.clone().sub(sho), h, q).clone().invert(); UNDO['fore' + n] = facing(wri.clone().sub(j), h, q).clone().invert();
}

const T = {};                       // the pose we want this frame
const hand = (which, x, y, z) => { T[which + 'x'] = x; T[which + 'y'] = y; T[which + 'z'] = z; };

export class Figure {
  constructor(scene, ghost = null) {
    this.scene = scene; this.ghost = ghost;
    this.model = null; this.up = V(0, 1, 0);
    this.x = new Float64Array(NAMES.length); this.v = new Float64Array(NAMES.length);
    this.settled = false; this.hairLag = V(); this.snow = 0; this.fidget = 6; this.lastGrab = null;
    this.head = V(); this.handL = V(); this.handR = V();   // world positions, for effects
  }
  setOutfit(outfit) {
    if (this.model) { this.scene.remove(this.model.root); this.model.board.geometry.dispose(); for (const m of [this.model.board.material].flat()) m.map?.dispose(); }
    this.outfit = outfit;
    this.model = buildRiderModel(outfit, this.ghost);
    // The rider casts a real shadow (see gfx.js); a ghost doesn't.
    this.model.root.traverse(o => { if (o.isMesh) { o.castShadow = !this.ghost; o.receiveShadow = !this.ghost; } });
    this.scene.add(this.model.root);
    this.settled = false;
  }

  // s: what the rider is doing. See Rider.state() for the full list.
  update(dt, time, s) {
    const m = this.model;
    if (!m) return;
    const goofy = this.outfit.stance === 'goofy' ? -1 : 1, sw = s.sw ? -1 : 1;
    const tz = s.seated ? 1 : goofy * sw;      // which way along the board (+z or -z) we're travelling
    const down = s.crashed > 0, air = !s.contact && !s.seated && !s.grind && s.airTime > 0.10 && !down;
    this.choosePose(time, s, air, down, tz, goofy, sw);

    // ----- Springs -----
    const X = this.x, W = this.v;
    if (!this.settled) { for (let i = 0; i < NAMES.length; i++) { X[i] = T[NAMES[i]]; W[i] = 0; } this.settled = true; }
    const steps = Math.min(12, Math.max(1, Math.ceil(dt * 120))), h = Math.min(dt, 0.1) / steps, quick = s.seated ? 2 : 1;
    for (let i = 0; i < NAMES.length; i++) {
      const c = CHANNELS[NAMES[i]], w = c[0] * quick, goal = T[NAMES[i]];
      for (let k = 0; k < steps; k++) { W[i] += (w * w * (goal - X[i]) - 2 * c[1] * w * W[i]) * h; X[i] += W[i] * h; }
    }
    const C = n => X[IX[n]];

    // ----- Where the whole body is -----
    this.up.lerp(down ? UP : s.up, Math.min(1, dt * (air ? 5 : 14))).normalize();
    _f.set(Math.sin(s.yaw) * sw, 0, Math.cos(s.yaw) * sw);
    _fwd.copy(_f).addScaledVector(this.up, -_f.dot(this.up)).normalize();
    _side.crossVectors(this.up, _fwd);
    m.root.quaternion.setFromRotationMatrix(_mat.makeBasis(_side, this.up, _fwd));
    m.root.position.copy(s.p);
    const lean = this.leanNow = s.lean * sw * 0.86;
    m.lean.rotation.set(0, 0, 0); m.lean.position.set(0, 0, 0);
    if (down) this.tumble(m, s);
    else {
      if (s.flip) {
        // Turn the whole body over, about its middle.
        _q.setFromAxisAngle(s.flipAxis, s.flip);
        _a.copy(this.up).multiplyScalar(0.62);
        m.root.position.add(_a).sub(_a.applyQuaternion(_q));
        m.root.quaternion.premultiply(_q);
      }
      m.lean.rotation.z = lean;                              // pivot on the edge that's in the snow
      m.lean.position.y = Math.abs(Math.sin(lean)) * m.halfWidth * 0.9;
    }

    // ----- Board under the feet -----
    const F = m.feet;
    F.position.set(C('bx'), C('by'), C('bz'));
    F.rotation.set(-C('bp') * tz, C('bw'), C('br'), 'YXZ');
    const hip = _hip.set(C('hipX'), C('hipY'), C('hipZ'));
    // Hips can't be further from an ankle than the leg is long.
    for (let pass = 0; pass < 2; pass++) for (const s1 of [1, -1]) {
      this.ankle(F, s1, _a);
      _b.set(hip.x, hip.y, hip.z + s1 * B.hipHalf).sub(_a);
      const far = B.thigh + B.shin - 0.012, d = _b.length();
      if (d > far) hip.addScaledVector(_b, far / d - 1);
    }

    // ----- Spine: the bend is shared out along the back -----
    const bend = C('bend'), twist = C('twist'), tilt = C('tilt'), bones = m.bones;
    const put = (name, pos, q) => { const b = bones[BONE_INDEX[name]]; b.position.copy(pos); b.quaternion.copy(q); };
    _qPel.setFromEuler(_e.set(tilt * 0.25, twist * 0.25, bend * 0.45, 'YZX'));
    _qWai.setFromEuler(_e.set(tilt * 0.65, twist * 0.65, bend * 0.78, 'YZX'));
    _qChe.setFromEuler(_e.set(tilt, twist, bend, 'YZX'));
    put('pelvis', hip, _qPel);
    const waist = _w.set(0, B.spine1, 0).applyQuaternion(_qPel).add(hip); put('waist', waist, _qWai);
    const chest = _c.set(0, B.spine2, 0).applyQuaternion(_qWai).add(waist); put('chest', chest, _qChe);
    const neck = _n.set(0, B.neckUp, 0).applyQuaternion(_qChe).add(chest);
    const look = clamp(C('look'), twist - 1.35, twist + 1.35);   // a neck only turns so far
    _qHead.setFromEuler(_e.set(tilt * 0.35, look, C('nod') + bend * 0.22, 'YZX'));
    _q.copy(_qChe).slerp(_qHead, 0.5); put('neck', neck, _q);
    const head = _h.set(0, B.headUp, 0).applyQuaternion(_q).add(neck); put('head', head, _qHead);

    // ----- Hair swings behind the head -----
    _a.copy(s.vel || ZERO).multiplyScalar(-0.035).clampLength(0, 0.9).add(_b.set(0, -0.55, 0));
    _a.applyQuaternion(_q2.copy(m.root.quaternion).multiply(m.fig.quaternion).invert());
    this.hairLag.lerp(_a, Math.min(1, dt * 6));
    _a.copy(this.hairLag).applyQuaternion(_q2.copy(_qHead).invert());
    const sway = Math.sin(time * 9) * 0.05 * Math.min(1, s.speed / 10);
    _q.copy(_qHead).multiply(_q2.setFromEuler(_e.set(clamp(-_a.z * 0.9, -0.7, 0.7) + sway, 0, clamp(_a.x * 0.9 + 0.1, -0.15, 1.3))));
    _a.set(0.08, -0.05, 0).applyQuaternion(_qHead).add(head); put('hair', _a, _q);

    // ----- Legs -----
    for (const [n, s1] of LR) {
      _top.set(0, 0, s1 * B.hipHalf).applyQuaternion(_qPel).add(hip);
      this.ankle(F, s1, _end);
      const pole = _pole.fromArray(KNEE_POLE(s1)).applyQuaternion(_q.identity().slerp(F.quaternion, 0.5));
      bendJoint(_top, _end, B.thigh, B.shin, pole, _mid, _hinge);
      facing(_a.copy(_mid).sub(_top), _hinge, _q).multiply(UNDO['thigh' + n]); put('thigh' + n, _top, _q);
      facing(_a.copy(_end).sub(_mid), _hinge, _q2).multiply(UNDO['shin' + n]); put('shin' + n, _mid, _q2);
      put('knee' + n, _mid, _q.slerp(_q2, 0.5));
    }

    // ----- Arms -----
    for (const [n, s1] of LR) {
      const lead = s1 === tz, k = lead ? 'l' : 'r', grip = clamp(C(lead ? 'gl' : 'gr'), 0, 1);
      _end.set(hip.x + C(k + 'x'), hip.y + C(k + 'y'), hip.z + C(k + 'z'));
      if (grip > 0.01 && this.lastGrab) {
        // Hold the actual edge of the board, wherever it is.
        const G = this.lastGrab, tip = G.x === 0;
        _a.set(tip ? -0.01 : G.x * (m.halfWidth + 0.035), tip ? 0.125 : 0.07, G.z * tz * (tip ? m.halfLength / 0.78 : 1));
        _end.lerp(_a.applyQuaternion(F.quaternion).add(F.position), grip);
      }
      const reach = clamp((_end.y - chest.y - 0.05) * 0.10, -0.02, 0.05);      // shoulders lift with a raised arm
      _top.set(0, B.shoulderUp + reach, s1 * B.shoulderHalf).applyQuaternion(_qChe).add(chest);
      if (!grip && _end.z * s1 < hip.z * s1 - 0.10) _end.z = hip.z - s1 * 0.10; // keep each hand on its own side
      _a.copy(_end).sub(_top); const far = B.upperArm + B.foreArm - 0.006, d = _a.length();
      if (d > far) _end.copy(_top).addScaledVector(_a, far / d);
      const high = clamp((_end.y - _top.y + 0.1) * 2.2, 0, 1);
      _pole.set(lerp(0.55, 0.25, high), lerp(-0.7, -0.35, high), s1 * lerp(0.55, 0.9, high)).applyQuaternion(_q.identity().slerp(_qChe, 0.6));
      bendJoint(_top, _end, B.upperArm, B.foreArm, _pole, _mid, _hinge);
      facing(_a.copy(_mid).sub(_top), _hinge, _q).multiply(UNDO['upper' + n]); put('upper' + n, _top, _q);
      facing(_a.copy(_end).sub(_mid), _hinge, _q2).multiply(UNDO['fore' + n]); put('fore' + n, _mid, _q2); put('hand' + n, _end, _q2);
      (s1 > 0 ? this.handL : this.handR).copy(_end);
      _qe.copy(_q).slerp(_q2, 0.5); put('elbow' + n, _mid, _qe);
      _qe.copy(_qChe).slerp(_q, 0.5); put('sho' + n, _top, _qe);
    }
    m.rig.updateMatrixWorld(true);
    m.root.updateMatrixWorld(true);
    this.head.copy(head).applyMatrix4(m.fig.matrixWorld);
    this.handL.applyMatrix4(m.fig.matrixWorld); this.handR.applyMatrix4(m.fig.matrixWorld);

    // ----- Snow stuck to the clothes, brushed off by the wind -----
    if (!this.ghost) {
      this.snow = Math.max(0, this.snow - dt * (0.05 + s.speed * 0.012));
      if (down) this.snow = Math.min(0.72, this.snow + dt * 1.1);
      else if (s.contact && s.carve > 0.6) this.snow = Math.min(0.45, this.snow + dt * 0.10 * s.carve);
      SHARED.snow.value = Math.min(1, this.snow + (s.snowing || 0) * 0.4);
      SHARED.time.value = time % 1000; SHARED.wind.value = clamp((s.speed - 3) / 16, 0, 1.3);
    }
  }

  ankle(F, s1, out) { return out.set(B.ankle[0], B.ankle[1], s1 * B.ankle[2]).applyQuaternion(F.quaternion).add(F.position); }

  // What pose does this moment call for? Toes point to -x.
  choosePose(time, s, air, down, tz, goofy, sw) {
    const speed = s.speed, fast = clamp(speed / 15, 0, 1), lean = s.lean * sw;
    const toe = Math.max(0, lean * goofy), heel = Math.max(0, -lean * goofy);
    const tuck = s.tuck && s.contact && speed > 5 && !s.brake ? 1 : 0;
    const soak = Math.max(s.compress, clamp((s.load - 1) * 0.55, -0.12, 0.42));
    T.gl = T.gr = 0; T.bx = T.by = T.bz = T.bp = T.br = T.bw = 0;
    T.tilt = 0; T.hipZ = 0.03 * tz * fast;
    this.fidget -= 1 / 60;

    if (s.seated) {
      // Chairlift: hips on the seat, board hanging off in front, hands on the knees.
      T.hipX = 0.10; T.hipY = 0.10; T.hipZ = 0; T.bend = 0.02; T.twist = 0; T.look = Math.sin(time * 0.35) * 0.7; T.nod = 0.05;
      hand('l', -0.34, 0.14, 0.15); hand('r', -0.34, 0.14, -0.15);
      T.bx = -0.56 + Math.sin(time * 1.3) * 0.03; T.by = -0.50; T.br = -0.45 + Math.sin(time * 1.3 + 0.6) * 0.06; T.bw = Math.sin(time * 0.8) * 0.06;
      return;
    }
    if (down) {
      const t = s.crashT, up = ease((t - 0.95) / 0.6);
      T.hipX = 0.05; T.hipY = lerp(0.50, 0.86, up); T.bend = lerp(0.9, 0.35, up) + Math.sin(time * 11) * 0.25 * (1 - up); T.twist = Math.sin(time * 8) * 0.5 * (1 - up); T.tilt = Math.sin(time * 9) * 0.3 * (1 - up);
      T.look = tz * 0.5 * up; T.nod = 0.3 * (1 - up);
      hand('l', -0.25, 0.30 + Math.sin(time * 13) * 0.25 * (1 - up), tz * 0.5); hand('r', 0.0, 0.30 + Math.cos(time * 12) * 0.25 * (1 - up), -tz * 0.5);
      return;
    }
    if (s.contact || s.grind || !air) {
      // ----- On the snow -----
      T.hipY = 0.885 - 0.055 * fast - 0.10 * toe - 0.20 * heel - 0.27 * s.charge - 0.34 * soak - 0.25 * tuck;
      // Toeside: hips over the toe edge, chest up. Heelside: sit back as if in a chair.
      T.hipX = 0.03 - 0.15 * toe + 0.15 * heel + 0.02 * tuck;
      T.bend = 0.24 + 0.14 * fast - 0.26 * toe + 0.26 * heel + 0.28 * s.charge + 0.34 * soak + 0.62 * tuck;
      T.twist = tz * (0.36 + 0.14 * fast + 0.10 * heel - 0.05 * toe);
      T.tilt = tz * 0.05 * fast;
      T.look = tz * (1.15 + 0.12 * heel); T.nod = 0.02 - 0.24 * tuck - 0.08 * fast;
      // Front hand out over the nose, back hand low by the hip, both wider as the turn builds.
      const reach = 0.13 * Math.max(toe, heel);
      hand('l', -0.17 - 0.12 * heel + 0.03 * toe, 0.16 + 0.9 * reach + 0.03 * fast, tz * (0.43 + 0.4 * reach));
      hand('r', -0.16 - 0.10 * heel + 0.04 * toe, 0.10 + reach - 0.20 * toe * (toe > 0.5 ? 1 : 0.4), -tz * (0.34 + 0.8 * reach));
      if (s.steer) { T.look += tz * -0.0 ; T.twist += -s.steer * sw * 0.16 * goofy * 0; }
      if (s.charge > 0) { hand('l', 0.02, 0.0, tz * 0.38); hand('r', 0.12, -0.02, -tz * 0.36); T.hipZ = -0.07 * tz * s.charge; }
      if (tuck) { hand('l', -0.30, 0.20, tz * 0.16); hand('r', -0.24, 0.05, -tz * 0.12); }
      if (s.brake && speed > 1.2) { T.ly += 0.10; T.ry += 0.10; T.hipY -= 0.07; T.lz += tz * 0.06; T.rz -= tz * 0.06; }
      if (s.boost) { T.hipY -= 0.08; T.bend += 0.18; T.nod -= 0.08; hand('l', -0.26, 0.10, tz * 0.24); hand('r', 0.18, 0.06, -tz * 0.40); }
      if (s.grind) {
        const w = Math.sin(time * 5.3) * 0.6 + Math.sin(time * 8.7) * 0.4;
        T.hipY = 0.76; T.hipX = 0.04 + w * 0.02; T.bend = 0.42; T.twist = tz * 0.35; T.look = s.slideLook ?? tz * 1.1;
        hand('l', -0.10, 0.36 + w * 0.10, tz * 0.55); hand('r', -0.06, 0.36 - w * 0.10, -tz * 0.55);
        T.bp = s.press ? s.press * 0.28 : 0; T.hipZ = -(s.press || 0) * 0.16 * tz;
      }
      if (speed < 1.2 && !s.charge && !s.grind) this.stand(time, s, tz);
      else this.fidget = 4;
      // A little life: breathing at rest, chatter at speed.
      T.hipY += Math.sin(time * 2.1) * 0.006 + (Math.sin(time * 41) + Math.sin(time * 67)) * 0.005 * fast;
      this.lastGrab = s.grind ? null : this.lastGrab;
      return;
    }
    // ----- In the air -----
    const spin = clamp(s.spinRate / 6.5, -1, 1), wrap = Math.abs(spin), flipping = s.flipRate ? clamp(Math.abs(s.flipRate) / 6, 0, 1) : 0;
    const G = s.grab && GRABS[s.grab];
    T.hipX = 0.03; T.hipY = 0.70 - 0.13 * flipping; T.bend = 0.42 + 0.25 * flipping;
    // The shoulders lead a spin and the board follows; spot the landing on the way down.
    T.twist = tz * 0.22 - 0.55 * spin * sw * goofy * goofy; T.look = T.twist * 0.4 + tz * 0.75 - 0.45 * spin; T.nod = 0.12;
    hand('l', -0.18 + 0.06 * wrap, 0.36 - 0.12 * wrap - 0.10 * flipping, tz * (0.52 - 0.24 * wrap));
    hand('r', -0.12 + 0.06 * wrap, 0.30 - 0.10 * wrap - 0.06 * flipping, -tz * (0.50 - 0.22 * wrap));
    if (s.airTime < 0.22) { T.bp = 0.30 * (1 - s.airTime / 0.22); T.ly += 0.22; T.ry += 0.16; T.hipY += 0.05; }   // popping off the tail
    if (!G && s.landIn < 0.45 && !flipping) { T.hipY = 0.86; T.bend = 0.30; T.nod = 0.30; }        // legs out, ready for the snow
    if (G) {
      this.lastGrab = G;
      const lead = G.hand === 'lead';
      T.hipX = G.hipX; T.hipY = G.hipY; T.bend = G.bend; T.tilt = G.tilt * tz; T.twist = tz * (G.twist || 0) + T.twist * 0.35;
      T.bp = G.pitch ? (G.z > 0 ? 1 : -1) * G.pitch : 0; T.br = G.roll || 0; T.by = G.up || 0; T.bx = G.back || 0; T.bz = (G.slide || 0) * tz;
      T.look = tz * G.look; T.nod = 0.05;
      // Poke the grab out the longer it's held.
      const tweak = ease((s.grabTime - 0.25) / 0.45); T.br *= 0.75 + 0.35 * tweak; T.bw = tz * 0.25 * tweak * (G.x > 0 ? 1 : -1) * (G.pitch ? 0 : 1);
      T[lead ? 'gl' : 'gr'] = 1;
      hand(lead ? 'r' : 'l', G.other[0], G.other[1], (lead ? -tz : tz) * G.other[2]);
    }
  }

  // Standing still: shift weight, look around, fix the goggles.
  stand(time, s, tz) {
    T.hipY = 0.915; T.hipX = 0.02 + Math.sin(time * 0.7) * 0.01; T.hipZ = Math.sin(time * 0.53) * 0.03; T.bend = 0.10; T.tilt = -Math.sin(time * 0.53) * 0.04;
    T.twist = tz * 0.15 + Math.sin(time * 0.41) * 0.06; T.look = tz * 0.5 + Math.sin(time * 0.31) * 0.55; T.nod = 0.03 + Math.sin(time * 0.9) * 0.04;
    hand('l', -0.10, 0.02, tz * 0.33); hand('r', -0.09, 0.01, -tz * 0.32);
    if (s.lookAt !== undefined) { T.look = s.lookAt; T.twist = clamp(s.lookAt * 0.3, -0.4, 0.4); }
    if (s.cheer > 0) {
      const b = Math.abs(Math.sin(time * 6)); T.hipY += 0.02 * b; T.nod = -0.12; T.bend = -0.02;
      hand('l', -0.10, 0.80 + 0.12 * b, tz * 0.34); hand('r', -0.14, 0.74 + 0.12 * (1 - b), -tz * 0.34); T.look = s.lookAt ?? tz * 0.3;
      return;
    }
    if (this.fidget < 0) {
      const t = -this.fidget, k = t < 2.2;
      if (k && t > 0.1) {        // both hands to the goggles
        const j = Math.sin(time * 9) * 0.012;
        hand('l', -0.21, 0.600 + j, tz * 0.115); hand('r', -0.21, 0.600 - j, -tz * 0.115); T.look *= 0.2; T.twist = 0; T.nod = 0.12;
      }
      if (t > 2.4) this.fidget = 7 + Math.random() * 8;
    }
  }

  // A wipeout: tumble over in the direction of travel, slide to a stop on your
  // back, then push up and carry on.
  tumble(m, s) {
    const t = s.crashT, roll = Math.min(1, t / 0.95), out = 1 - (1 - roll) * (1 - roll), rise = ease((t - 0.95) / 0.6);
    const turns = s.crashRolls || 1, angle = lerp(0, Math.PI * 2 * turns + Math.PI * 0.42, out) + rise * Math.PI * 1.58;
    _q.setFromAxisAngle(s.crashAxis, angle);
    const lying = Math.abs(Math.sin(angle)), mid = lerp(0.62, 0.30, lying);
    m.root.position.y += mid + Math.sin(roll * Math.PI * turns * 2) ** 2 * 0.25 * (1 - roll);
    _a.copy(this.up).multiplyScalar(0.55).applyQuaternion(_q);
    m.root.position.sub(_a);
    m.root.quaternion.premultiply(_q);
  }
}

const LR = [['L', 1], ['R', -1]], ZERO = V();
const _f = V(), _fwd = V(), _side = V(), _a = V(), _b = V(), _c = V(), _w = V(), _n = V(), _h = V(), _hip = V();
const _top = V(), _mid = V(), _end = V(), _pole = V(), _hinge = V();
const _q = Q(), _q2 = Q(), _qe = Q(), _qPel = Q(), _qWai = Q(), _qChe = Q(), _qHead = Q();
const _e = new THREE.Euler(), _mat = new THREE.Matrix4();
