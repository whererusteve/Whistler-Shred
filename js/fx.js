// Things that fly, glow and rush past: snow thrown by the board, falling snow,
// sparkles, the halo round each star, the landing marker and speed streaks.
// Nothing here changes how the game plays.
import * as THREE from '../vendor/three.module.min.js';
import { LOW, SKY, SUN, makeSky } from './gfx.js';

// ---------- Particles ----------
// One pool of soft dots. Each has its own size, colour, life, weight and drag, so
// the same code does powder, chunks of snow and golden sparkles.
export class Particles {
  constructor(scene, count, glow = false) {
    this.n = count; this.next = 0; this.live = 0;
    this.pos = new Float32Array(count * 3).fill(-1e5); this.vel = new Float32Array(count * 3);
    this.look = new Float32Array(count * 4);                 // life 1..0, size, brightness, grow
    this.rate = new Float32Array(count); this.fall = new Float32Array(count); this.drag = new Float32Array(count);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('look', new THREE.BufferAttribute(this.look, 4).setUsage(THREE.DynamicDrawUsage));
    const lit = new THREE.Color(SKY.sunColor).lerp(new THREE.Color(0xffffff), 0.35).multiplyScalar(SKY.overcast ? 0.85 : 1.35);
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: glow ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { scale: { value: 600 }, tint: { value: glow ? new THREE.Color(1.5, 0.72, 0.10) : lit }, sunView: { value: new THREE.Vector3(0, 1, 0) } },
      vertexShader: `
        attribute vec4 look; uniform float scale; varying vec2 vLook;
        void main() {
          vLook = vec2(look.x, look.z);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vLook.y *= smoothstep(1.2, 3.6, -mv.z);                   // nothing in your face
          gl_PointSize = min(${glow ? '46.0' : '220.0'}, scale * look.y * (1.0 + look.w * (1.0 - look.x)) / max(0.6, -mv.z));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: glow ? `
        varying vec2 vLook; uniform vec3 tint;
        void main() {
          vec2 p = abs(gl_PointCoord - 0.5) * 2.0;
          float r = length(p), star = pow(max(0.0, 1.0 - r), 3.0) * 0.8 + max(0.0, 1.0 - r) * smoothstep(0.16, 0.0, min(p.x, p.y)) * 0.8;   // a four-pointed twinkle
          gl_FragColor = vec4(tint * star * vLook.x * vLook.y, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` : `
        varying vec2 vLook; uniform vec3 tint; uniform vec3 sunView;
        void main() {
          vec2 q = (gl_PointCoord - 0.5) * 2.0; float r = length(q);
          if (r > 1.0) discard;
          // Shade each puff like a little ball: bright towards the sun, blue in its own shadow.
          float side = 0.5 + 0.5 * dot(vec3(q.x, -q.y, sqrt(1.0 - r * r)), sunView);
          float a = (1.0 - smoothstep(0.15, 1.0, r)) * smoothstep(0.0, 0.45, vLook.x) * vLook.y;
          gl_FragColor = vec4(mix(vec3(0.62, 0.74, 0.96), tint, side), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.points.frustumCulled = false;
    this.points.renderOrder = 3;
    scene.add(this.points);
  }
  add(x, y, z, vx, vy, vz, life, size, bright, grow = 2, fall = 5, drag = 1.6) {
    const i = this.next = (this.next + 1) % this.n;
    this.pos[i * 3] = x; this.pos[i * 3 + 1] = y; this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx; this.vel[i * 3 + 1] = vy; this.vel[i * 3 + 2] = vz;
    this.look[i * 4] = 1; this.look[i * 4 + 1] = size; this.look[i * 4 + 2] = bright; this.look[i * 4 + 3] = grow;
    this.rate[i] = 1 / life; this.fall[i] = fall; this.drag[i] = drag;
  }
  update(dt) {
    const { pos, vel, look } = this;
    for (let i = 0; i < this.n; i++) {
      if (look[i * 4] <= 0) continue;
      look[i * 4] -= dt * this.rate[i];
      if (look[i * 4] <= 0) { pos[i * 3 + 1] = -1e5; look[i * 4] = 0; continue; }
      const k = Math.exp(-this.drag[i] * dt);
      vel[i * 3] *= k; vel[i * 3 + 2] *= k; vel[i * 3 + 1] = vel[i * 3 + 1] * k - this.fall[i] * dt;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
    this.points.geometry.attributes.look.needsUpdate = true;
  }
}

const R = (a = 1) => (Math.random() - 0.5) * 2 * a;

export class Snow {
  constructor(scene) {
    this.puffs = new Particles(scene, LOW ? 700 : 1500);
    this.sparks = new Particles(scene, LOW ? 160 : 320, true);
    this.owed = 0; this.fallOwed = 0;
  }
  setSize(h, fov) { const k = h * 0.5 / Math.tan(fov * Math.PI / 360); this.puffs.points.material.uniforms.scale.value = this.sparks.points.material.uniforms.scale.value = k; }

  // Snow peeling off the working edge: a low fan thrown to the outside of the
  // turn, plus a haze of fine powder that hangs behind.
  carve(r, dt) {
    const speed = r.speed();
    if (!r.contact || r.crashed > 0 || speed < 2) return;
    const work = Math.max(r.carve, r.skid * 1.2);
    this.owed += (work > 0.12 ? work * work * Math.min(1, speed / 12) * 520 : Math.min(1, speed / 25) * 22) * (LOW ? 0.55 : 1) * dt;
    const f = r.forward(_f), out = -Math.sign(r.lean || 1) * (r.skid > 0.3 ? Math.sign(_s.set(f.z, 0, -f.x).dot(r.v)) * -Math.sign(r.lean || 1) : 1);
    _s.set(f.z, 0, -f.x);                                // to the rider's left
    while (this.owed > 1) {
      this.owed--;
      const along = R(0.62), edge = -out * 0.13, fast = 0.5 + Math.random() * 0.5, throwOut = out * work * (1.5 + Math.random() * 4.2) * Math.min(1.2, speed / 13);
      const x = r.p.x + f.x * along + _s.x * edge, z = r.p.z + f.z * along + _s.z * edge, y = r.p.y + 0.05;
      const fine = Math.random() < 0.45;
      this.puffs.add(x, y, z, r.v.x * 0.55 * fast + _s.x * throwOut + R(0.5), r.v.y * 0.4 + (0.6 + Math.random() * 2.4) * (0.35 + work), r.v.z * 0.55 * fast + _s.z * throwOut + R(0.5),
        fine ? 1.1 + Math.random() * 0.7 : 0.4 + Math.random() * 0.4, fine ? 0.20 : 0.055 + Math.random() * 0.05, fine ? 0.16 + 0.14 * work : 0.85, fine ? 5 : 0.6, fine ? 1.6 : 8.5, fine ? 2.2 : 0.7);
    }
  }
  // A burst: landings, wipeouts, breaking through a snow-loaded branch.
  burst(p, v, power) {
    const n = Math.round((LOW ? 40 : 90) * power);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = (0.8 + Math.random() * 3.2) * (0.5 + power * 0.7), fine = i % 3 > 0;
      this.puffs.add(p.x + Math.cos(a) * 0.4, p.y + 0.08, p.z + Math.sin(a) * 0.4, v.x * 0.45 + Math.cos(a) * s, 0.8 + Math.random() * 3 * power, v.z * 0.45 + Math.sin(a) * s,
        fine ? 0.9 + Math.random() * 0.8 : 0.5 + Math.random() * 0.4, fine ? 0.26 : 0.07, fine ? 0.30 : 0.9, fine ? 4 : 0.5, fine ? 2.2 : 9, fine ? 2.4 : 0.6);
    }
  }
  twinkle(x, y, z, n = 10, speed = 3) {
    for (let i = 0; i < (LOW ? n * 0.6 : n); i++) { const a = Math.random() * Math.PI * 2; this.sparks.add(x + R(0.2), y + R(0.2), z + R(0.2), Math.cos(a) * speed * Math.random(), 1 + Math.random() * speed, Math.sin(a) * speed * Math.random(), 0.3 + Math.random() * 0.35, 0.10 + Math.random() * 0.14, 1.1, -0.5, 6, 2); }
  }
  // Sparks off a steel edge, or bark off a log.
  grind(r, dt) {
    this.owed += dt * (r.grind.rail.kind === 'rail' ? 60 : 25);
    while (this.owed > 1) {
      this.owed--;
      const back = 0.3 + Math.random() * 0.4;
      if (r.grind.rail.kind === 'rail') this.sparks.add(r.p.x + R(0.15), r.p.y + 0.02, r.p.z + R(0.15), r.v.x * back + R(1.4), 0.4 + Math.random() * 1.8, r.v.z * back + R(1.4), 0.25 + Math.random() * 0.25, 0.05 + Math.random() * 0.05, 1.3, -0.5, 9, 0.8);
      else this.puffs.add(r.p.x + R(0.2), r.p.y, r.p.z + R(0.2), r.v.x * back + R(), 0.3 + Math.random(), r.v.z * back + R(), 0.5, 0.05, 0.7, 1, 8, 0.8);
    }
  }
  // Burning the Stoke bar: a glitter trail.
  boost(r, dt) {
    this.fallOwed += dt * 45;
    while (this.fallOwed > 1) { this.fallOwed--; this.sparks.add(r.p.x + R(0.3), r.p.y + 0.1 + Math.random() * 0.25, r.p.z + R(0.3), r.v.x * 0.5 + R(), 0.4 + Math.random() * 1.4, r.v.z * 0.5 + R(), 0.4 + Math.random() * 0.4, 0.08 + Math.random() * 0.08, 0.9, -0.4, 2, 1.5); }
  }
  update(dt, camera) {
    this.puffs.points.material.uniforms.sunView.value.copy(SUN).transformDirection(camera.matrixWorldInverse);
    this.puffs.update(dt); this.sparks.update(dt);
  }
}
const _f = new THREE.Vector3(), _s = new THREE.Vector3();

// ---------- Falling snow ----------
// A box of flakes that travels with the camera: when one drifts out of one side
// it comes back in the other. On a clear day a few drifting crystals are left in,
// because things streaming past your face are what speed feels like.
export class Snowfall {
  constructor(scene) {
    const n = Math.round((SKY.snow ? 5200 : 520) * (LOW ? 0.5 : 1)), seed = new Float32Array(n * 3);
    for (let i = 0; i < seed.length; i++) seed[i] = Math.random();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(seed, 3));
    const B = SKY.snow ? [46, 26, 46] : [36, 14, 36];
    this.u = { time: { value: 0 }, eye: { value: new THREE.Vector3() }, scale: { value: 600 }, box: { value: new THREE.Vector3(...B) }, streak: { value: new THREE.Vector3() },
      drift: { value: new THREE.Vector3(SKY.snow ? 2.6 : 0.5, SKY.snow ? -2.2 : -0.35, SKY.snow ? 1.2 : 0.3) } };
    this.mesh = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.u,
      vertexShader: `
        uniform float time, scale; uniform vec3 eye, box, drift; varying float vA;
        void main() {
          vec3 p = position * box + drift * time + vec3(sin(time * 0.9 + position.y * 40.0), 0.0, cos(time * 0.7 + position.x * 40.0)) * 0.5;
          p = eye + mod(p - eye + box * 0.5, box) - box * 0.5;       // wrap round the camera
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float d = length(p - eye);
          vA = smoothstep(box.x * 0.5, box.x * 0.3, d) * smoothstep(0.6, 2.2, d);
          gl_PointSize = clamp(scale * (${SKY.snow ? '0.030 + 0.050' : '0.022 + 0.022'} * position.z) / max(0.5, -mv.z), 1.0, 30.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        varying float vA;
        void main() {
          float a = (1.0 - smoothstep(0.2, 1.0, length(gl_PointCoord - 0.5) * 2.0)) * vA * ${SKY.snow ? '0.80' : '0.55'};
          gl_FragColor = vec4(vec3(${SKY.snow ? '1.9, 1.95, 2.0' : '1.1, 1.1, 1.1'}), a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 4;
    scene.add(this.mesh);
  }
  setSize(h, fov) { this.u.scale.value = h * 0.5 / Math.tan(fov * Math.PI / 360); }
  update(t, camera) { this.u.time.value = t % 3600; this.u.eye.value.copy(camera.position); }
}

// ---------- Halo round each star ----------
export class Halos {
  constructor(scene, max) {
    const g = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.max = max;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.points = new THREE.Points(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { scale: { value: 600 } },
      vertexShader: `uniform float scale; varying float vA;
        void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vA = smoothstep(260.0, 60.0, -mv.z) * smoothstep(1.5, 6.0, -mv.z);
          gl_PointSize = min(160.0, scale * 3.4 / max(1.0, -mv.z)); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying float vA;
        void main() { float r = length(gl_PointCoord - 0.5) * 2.0; float a = pow(max(0.0, 1.0 - r), 2.4) * vA * 0.34; gl_FragColor = vec4(vec3(1.0, 0.62, 0.12) * a, 1.0); }`,
    }));
    this.points.frustumCulled = false; this.points.renderOrder = 2;
    scene.add(this.points);
  }
  setSize(h, fov) { this.points.material.uniforms.scale.value = h * 0.5 / Math.tan(fov * Math.PI / 360); }
  begin() { this.n = 0; }
  add(x, y, z) { if (this.n < this.max) { const i = this.n++ * 3; this.pos[i] = x; this.pos[i + 1] = y; this.pos[i + 2] = z; } }
  end() { this.points.geometry.setDrawRange(0, this.n); this.points.geometry.attributes.position.needsUpdate = true; }
}

// ---------- Where you'll land ----------
// In a proper jump a faint ring marks the touchdown spot, so you can time spins.
export class LandingRing {
  constructor(scene, terrain) {
    this.terrain = terrain;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { a: { value: 0 }, close: { value: 0 } }, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8,
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec2 vUv; uniform float a, close;
        void main() { float r = length(vUv), w = 0.05; float ring = smoothstep(w, 0.0, abs(r - 0.86)), inner = smoothstep(w, 0.0, abs(r - mix(0.80, 0.10, close)));
          gl_FragColor = vec4(mix(vec3(0.05, 0.25, 0.75), vec3(0.95, 0.45, 0.05), close), (ring * 0.75 + inner * 0.55 + smoothstep(0.9, 0.0, r) * 0.12) * a); }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 2; this.mesh.visible = false;
    this.at = new THREE.Vector3(); this.n = new THREE.Vector3();
    scene.add(this.mesh);
  }
  update(dt, r) {
    const u = this.mesh.material.uniforms, on = !r.contact && !r.grind && !r.seated && r.crashed <= 0 && r.airTime > 0.25 && r.landIn < 4 && r.airTime + r.landIn > 0.9;
    u.a.value += ((on ? 0.7 : 0) - u.a.value) * Math.min(1, dt * (on ? 7 : 14));
    this.mesh.visible = u.a.value > 0.02;
    if (!on) return;
    const t = Math.max(0, r.landIn), x = r.p.x + r.v.x * t, z = r.p.z + r.v.z * t, k = r.airTime < 0.35 ? 1 : Math.min(1, dt * 10);
    this.at.lerp(_f.set(x, 0, z), k); this.at.y = this.terrain.groundHeight(this.at.x, this.at.z);
    this.terrain.normalAt(this.at.x, this.at.z, this.n);
    this.mesh.position.copy(this.at).addScaledVector(this.n, 0.09);
    this.mesh.quaternion.setFromUnitVectors(_z, this.n);
    this.mesh.scale.setScalar(3.4);
    u.close.value = THREE.MathUtils.clamp(1 - t / 1.2, 0, 1);
  }
}
const _z = new THREE.Vector3(0, 0, 1);

// ---------- Speed streaks ----------
// Faint lines rushing out from the centre of the screen at high speed and in a boost.
export class Streaks {
  constructor(scene) {
    this.u = { amount: { value: 0 }, time: { value: 0 }, aspect: { value: 1 }, warm: { value: 0 } };
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, uniforms: this.u,
      vertexShader: 'varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader: `varying vec2 vP; uniform float amount, time, aspect, warm;
        float h(float n) { return fract(sin(n * 91.7) * 43758.5); }
        void main() {
          vec2 p = vec2(vP.x * aspect, vP.y + 0.08); float r = length(p), a = atan(p.y, p.x) * 28.65;
          float id = floor(a), k = h(id), run = fract(k * 7.0 - time * (1.6 + k * 1.4));
          float line = smoothstep(0.5, 0.0, abs(fract(a) - 0.5) * (2.2 + 3.0 * k)) * step(0.52, h(id + 3.0));
          float dash = smoothstep(0.0, 0.25, run) * smoothstep(1.0, 0.55, run) * smoothstep(0.62, 1.35, r + (run - 0.5) * 0.35);
          gl_FragColor = vec4(mix(vec3(1.0), vec3(1.0, 0.82, 0.45), warm), line * dash * amount * 0.36);
        }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; this.mesh.visible = false;
    scene.add(this.mesh);
  }
  update(dt, t, speed, boost, aspect) {
    const goal = Math.min(1, Math.max(0, (speed - 19) / 12) * 0.7 + (boost ? 0.7 : 0));
    this.u.amount.value += (goal - this.u.amount.value) * Math.min(1, dt * 4);
    this.u.warm.value += ((boost ? 1 : 0) - this.u.warm.value) * Math.min(1, dt * 5);
    this.u.time.value = t % 100; this.u.aspect.value = aspect;
    this.mesh.visible = this.u.amount.value > 0.02;
  }
}

// ---------- Reflections ----------
// A small picture of the sky and snow all round, for goggles, helmet and board to
// reflect. Rendered once from the real sky.
export function makeReflections(renderer) {
  const s = new THREE.Scene(), sky = makeSky();
  const snow = new THREE.Mesh(new THREE.CircleGeometry(1400, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(SKY.bounce).multiplyScalar(0.95), fog: false }));
  snow.rotation.x = -Math.PI / 2; snow.position.y = -40;
  s.add(sky, snow);
  // A dark treeline, so reflections have some shape to them.
  const trees = new THREE.Mesh(new THREE.CylinderGeometry(600, 600, 90, 90, 1, true), new THREE.MeshBasicMaterial({ color: 0x24362f, side: THREE.BackSide, fog: false }));
  const p = trees.geometry.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, 10 + 45 * Math.abs(Math.sin(i * 12.9)));
  trees.position.y = -10; s.add(trees);
  const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(s, 0.004, 1, 3000);
  pm.dispose();
  return rt.texture;
}
