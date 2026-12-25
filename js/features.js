// Things to jump off and slide on: kickers, rails, boxes and fallen logs.
// course.js decides where they go; this file shapes them, draws them, and tells
// the physics where they are.
import * as THREE from '../vendor/three.module.min.js';

// Jump sizes (metres). A bigger one is longer, taller and steeper at the lip.
export const JUMPS = {
  S: { length: 8, width: 7, height: 1.05 },
  M: { length: 10, width: 8, height: 1.6 },
  L: { length: 12.5, width: 9, height: 2.25 },
};
// Slides: how long, how high above the snow at the start and end, and half the width.
export const SLIDES = {
  box:  { length: 9,  start: 0.34, end: 0.46, half: 0.30 },
  rail: { length: 12, start: 0.36, end: 0.62, half: 0.05 },
  log:  { length: 13, start: 0.34, end: 0.70, half: 0.14 },
};

// ---------- Jumps ----------
export function makeKicker(terrain, x, z, dx, dz, size) {
  const { length: L, width: Wd, height: Hh } = size;
  const cx = x + dx * L / 2, cz = z + dz * L / 2;
  // Shaped snow: smooth the run-in, the kicker and the landing.
  terrain.calm(cx, cz, L + 10);
  for (const back of [14, 32, 50]) terrain.calm(x - dx * back, z - dz * back, 20);
  terrain.calm(x + dx * (L + 22), z + dz * (L + 22), 22);
  return {
    x: cx, z: cz, dx, dz, L, Wd, Hh,
    r2: (L * L + Wd * Wd) / 4 + 1,
    height(ox, oz) {
      const u = ox * dx + oz * dz + L / 2, w = -ox * dz + oz * dx;
      if (u < 0 || u > L || Math.abs(w) > Wd / 2) return 0;
      const t = u / L;
      return Hh * t * t;
    },
    lip: { x: x + dx * L, z: z + dz * L },   // for placing stars in the air
  };
}

// The visible jump: packed snow with sloughed sides, and lines of blue dye
// across the lip like a real park jump, so you can read it from up the hill.
export function kickerMesh(terrain, k) {
  const pos = [], col = [];
  const snow = [0.93, 0.95, 0.98], cut = [0.72, 0.80, 0.90], dye = [0.10, 0.38, 0.86];
  const NU = 24, NW = 10;
  const pt = (u, w, top, out = 0) => {
    const ww = w + Math.sign(w) * out, x = k.x + (u - k.L / 2) * k.dx - ww * k.dz, z = k.z + (u - k.L / 2) * k.dz + ww * k.dx;
    const g = terrain.terrainHeight(x, z), t = u / k.L;
    return [x, top ? g + k.Hh * t * t + 0.03 : g - 0.4, z];
  };
  const tri = (a, b, c, color) => { pos.push(...a, ...b, ...c); for (let i = 0; i < 3; i++) col.push(...color); };
  const quad = (a, b, c, d, color) => { tri(a, b, c, color); tri(b, d, c, color); };
  for (let i = 0; i < NU; i++) {
    const u0 = (i / NU) * k.L, u1 = ((i + 1) / NU) * k.L, t = i / (NU - 1);
    for (let j = 0; j < NW; j++) {
      const w0 = -k.Wd / 2 + (j / NW) * k.Wd, w1 = -k.Wd / 2 + ((j + 1) / NW) * k.Wd;
      const color = i === NU - 1 || (t > 0.55 && (j === 0 || j === NW - 1)) || i === NU - 5 ? dye : snow;
      quad(pt(u0, w0, true), pt(u0, w1, true), pt(u1, w0, true), pt(u1, w1, true), color);
    }
    const o0 = 0.55 * k.Hh * (u0 / k.L) ** 2, o1 = 0.55 * k.Hh * (u1 / k.L) ** 2;   // sides slope out like shovelled snow
    quad(pt(u0, -k.Wd / 2, false, o0), pt(u0, -k.Wd / 2, true), pt(u1, -k.Wd / 2, false, o1), pt(u1, -k.Wd / 2, true), cut);
    quad(pt(u0, k.Wd / 2, true), pt(u0, k.Wd / 2, false, o0), pt(u1, k.Wd / 2, true), pt(u1, k.Wd / 2, false, o1), cut);
  }
  const o = 0.55 * k.Hh;
  for (let j = 0; j < NW; j++) {
    const w0 = -k.Wd / 2 + (j / NW) * k.Wd, w1 = -k.Wd / 2 + ((j + 1) / NW) * k.Wd;
    quad(pt(k.L, w0, true), pt(k.L, w1, true), pt(k.L, w0, false, j === 0 ? o : 0), pt(k.L, w1, false, j === NW - 1 ? o : 0), cut);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
}

// Feather flags either side of every lip, all drawn in one go.
export function lipFlags(terrain, kickers) {
  const s = new THREE.Shape();
  s.moveTo(0.02, 0.5); s.lineTo(0.02, 2.7); s.quadraticCurveTo(0.34, 2.85, 0.50, 2.45); s.quadraticCurveTo(0.56, 1.6, 0.40, 0.75); s.quadraticCurveTo(0.25, 0.5, 0.02, 0.5);
  const flag = new THREE.ShapeGeometry(s, 6), pole = new THREE.CylinderGeometry(0.018, 0.022, 2.8, 5);
  pole.translate(0, 1.4, 0);
  const geo = merge([[pole, [0.10, 0.10, 0.12]], [flag, [1.0, 0.42, 0.06]]]);
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), Math.max(1, kickers.length * 2));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1);
  let n = 0;
  for (const k of kickers) for (const side of [-1, 1]) {
    const w = side * (k.Wd / 2 + 0.9), x = k.lip.x - w * k.dz, z = k.lip.z + w * k.dx;
    m.compose(new THREE.Vector3(x, terrain.terrainHeight(x, z) + k.Hh * 0.35, z), q.setFromAxisAngle(up, Math.atan2(k.dx, k.dz) + 0.35 * side), one);
    mesh.setMatrixAt(n++, m);
  }
  mesh.count = n;
  mesh.computeBoundingSphere();
  return mesh;
}

// ---------- Slides ----------
// A straight line in the air that the board can lock on to: from a to b.
export function makeSlide(terrain, x, z, dx, dz, kind) {
  const S = SLIDES[kind], L = S.length;
  terrain.calm(x + dx * L / 2, z + dz * L / 2, L / 2 + 10);
  terrain.calm(x + dx * (L + 12), z + dz * (L + 12), 14);
  const at = (s, up) => new THREE.Vector3(x + dx * s, terrain.terrainHeight(x + dx * s, z + dz * s) + up, z + dz * s);
  const a = at(0, S.start), b = at(L, S.end);
  // Keep the middle clear of the snow if the ground bulges.
  for (let s = 1; s < L; s++) {
    const g = terrain.terrainHeight(x + dx * s, z + dz * s) + 0.16, y = a.y + (b.y - a.y) * s / L;
    if (y < g) { a.y += g - y; b.y += g - y; }
  }
  return { a, b, len: L, half: S.half, kind, dir: new THREE.Vector3(dx, 0, dz), x: x + dx * L / 2, z: z + dz * L / 2 };
}

function merge(parts) {
  const pos = [], nor = [], col = [];
  for (const [g0, c] of parts) {
    const g = g0.index ? g0.toNonIndexed() : g0, p = g.attributes.position, n = g.attributes.normal;
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i)); nor.push(n.getX(i), n.getY(i), n.getZ(i));
      const cc = typeof c === 'function' ? c(p.getX(i), p.getY(i), p.getZ(i), n.getY(i)) : c;
      col.push(...cc);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

const STEEL = [0.55, 0.58, 0.62], DARK = [0.07, 0.08, 0.10];
export function slideMesh(terrain, r, index = 0) {
  // Built lying along +z from the origin, then turned and tilted into place.
  const long = r.a.distanceTo(r.b), parts = [];
  const box = (w, h, d, x, y, z, c) => { const g = new THREE.BoxGeometry(w, h, d); g.translate(x, y, z); parts.push([g, c]); };
  const legs = n => { for (let i = 0; i < n; i++) { const z = long * (i + 0.5) / n; box(0.07, 1.3, 0.07, 0, -0.72, z, DARK); box(0.5, 0.05, 0.12, 0, -0.30, z, DARK); } };
  if (r.kind === 'rail') {
    const tint = [[0.86, 0.12, 0.14], [0.98, 0.68, 0.08], [0.10, 0.45, 0.85]][index % 3];
    const t = new THREE.CylinderGeometry(0.05, 0.05, long, 10); t.rotateX(Math.PI / 2); t.translate(0, -0.05, long / 2); parts.push([t, STEEL]);
    legs(4);
    for (const z of [0, long]) { box(0.05, 0.9, 0.05, 0, -0.5, z, tint); }
    const s = new THREE.CylinderGeometry(0.05, 0.05, 0.9, 8); s.rotateX(Math.PI / 2 - 0.5); s.translate(0, -0.25, -0.36); parts.push([s, tint]);
  } else if (r.kind === 'box') {
    const top = [[0.10, 0.42, 0.80], [0.90, 0.32, 0.12], [0.16, 0.60, 0.42]][index % 3];
    box(0.60, 0.05, long, 0, -0.025, long / 2, top);
    box(0.52, 0.16, long - 0.1, 0, -0.13, long / 2, DARK);
    for (const x of [-0.31, 0.31]) box(0.035, 0.06, long, x, -0.03, long / 2, STEEL);
    const stripe = new THREE.BoxGeometry(0.10, 0.004, long * 0.9); stripe.translate(0, 0.002, long / 2); parts.push([stripe, [0.95, 0.95, 0.95]]);
    legs(3);
    const ramp = new THREE.BoxGeometry(0.60, 0.05, 1.1); ramp.rotateX(-0.36); ramp.translate(0, -0.21, -0.50); parts.push([ramp, top]);
  } else {
    // A fallen tree: bark, a strip of bare wood worn by boards, and snow along one side.
    const g = new THREE.CylinderGeometry(0.20, 0.30, long + 1.6, 12, 10); g.rotateX(-Math.PI / 2); g.translate(0, -0.24, long / 2 - 0.2);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const k = Math.sin(p.getZ(i) * 2.1 + p.getX(i) * 9) * 0.018; p.setX(i, p.getX(i) + k); if (p.getY(i) < -0.12) p.setY(i, p.getY(i) + k); }
    g.computeVertexNormals();
    parts.push([g, (x, y, z, ny) => (ny > 0.82 ? [0.42, 0.29, 0.18] : ny > 0.35 && x > 0.05 ? [0.86, 0.90, 0.95] : [0.115 + 0.03 * Math.sin(z * 11), 0.075, 0.05])]);
    for (const [z, a, l] of [[2.2, 0.9, 0.7], [5.4, -1.1, 0.5], [8.6, 0.7, 0.6], [11.0, -0.8, 0.45]]) {
      const b = new THREE.CylinderGeometry(0.025, 0.05, l, 6); b.translate(0, l / 2, 0); b.rotateZ(a * 1.35); b.rotateX(0.5); b.translate(-Math.sign(a) * 0.16, -0.22, z); parts.push([b, [0.11, 0.07, 0.05]]);
    }
    const stump = new THREE.CylinderGeometry(0.31, 0.42, 1.1, 12); stump.translate(1.7, -0.45, -2.6); parts.push([stump, (x, y, z, ny) => (ny > 0.8 ? [0.55, 0.40, 0.25] : [0.11, 0.07, 0.05])]);
  }
  const m = new THREE.Mesh(merge(parts), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: r.kind === 'log' ? 0.95 : 0.45, metalness: r.kind === 'rail' ? 0.35 : 0 }));
  m.position.copy(r.a);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), r.b.clone().sub(r.a).normalize());
  return m;
}
