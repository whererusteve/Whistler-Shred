// Course design: where the stars, jumps, rails and race gates go.
// On a course they follow the line down the mountain; in free ride they are
// spread over the real open snow (runs and bowls) seen in satellite images.
// Change the numbers in LAYOUT to reshape things without touching the physics.
import * as THREE from '../vendor/three.module.min.js';
import { buildBuildings } from './buildings.js';
import { TreeField } from './trees.js';
import { buildLifts } from './lifts.js';
import { JUMPS, makeKicker, kickerMesh, lipFlags, makeSlide, slideMesh } from './features.js';

export const LAYOUT = {
  starEvery: 85,        // metres between star patterns
  jumpEvery: 300,       // metres between jumps
  slideOffset: 4.5,     // metres to the side of a course line for rails, boxes and logs
  gateEvery: 78,        // race: metres between gates...
  gateSwing: 7,         // ...and how far they swing either side of the line
  gateWidth: 7,         // metres between a gate's two poles
  clearing: 9,          // metres either side of a course line kept free of trees
  poleEvery: 22,        // metres between boundary poles (open alpine only)
  poleOffset: 20,       // metres from the line to the poles
  freeJumpEvery: 260,   // free ride: at least this far apart
  freeSlideEvery: 300,  // free ride: at least this far between rails, boxes and logs
  freeStarEvery: 170,   // free ride: grid for star lines (one line per square, if open)
  seed: 7,
};

export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- The guide line ----------
export class Route {
  constructor(points) {
    this.p = points.map(([x, z]) => ({ x, z }));
    this.s = [0];
    for (let i = 1; i < this.p.length; i++) {
      this.s.push(this.s[i - 1] + Math.hypot(this.p[i].x - this.p[i - 1].x, this.p[i].z - this.p[i - 1].z));
    }
    this.length = this.s[this.s.length - 1];
  }

  // Position and direction at a distance along the line.
  at(s) {
    s = Math.min(Math.max(s, 0), this.length);
    let i = 0;
    let lo = 0, hi = this.s.length - 1;
    while (lo < hi - 1) { const m = (lo + hi) >> 1; if (this.s[m] <= s) lo = m; else hi = m; }
    i = lo;
    const a = this.p[i], b = this.p[Math.min(i + 1, this.p.length - 1)];
    const seg = (this.s[i + 1] ?? this.s[i]) - this.s[i] || 1;
    const f = (s - this.s[i]) / seg;
    // Smooth the direction over ~30 m so patterns follow the line gently.
    const a2 = this.p[Math.max(0, i - 3)], b2 = this.p[Math.min(this.p.length - 1, i + 4)];
    const dx = b2.x - a2.x, dz = b2.z - a2.z, d = Math.hypot(dx, dz) || 1;
    return { x: a.x + (b.x - a.x) * f, z: a.z + (b.z - a.z) * f, dx: dx / d, dz: dz / d };
  }

  // Closest point index, searching near the last known one.
  nearest(x, z, hint = 0, span = 60) {
    let best = hint, bd = Infinity;
    const lo = Math.max(0, hint - span), hi = Math.min(this.p.length - 1, hint + span);
    for (let i = lo; i <= hi; i++) {
      const d = (this.p[i].x - x) ** 2 + (this.p[i].z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return { index: best, distance: Math.sqrt(bd), s: this.s[best] };
  }
}

// ---------- Stars ----------
function starGeometry() {
  const shape = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? 0.27 : 0.62;
    const a = (i / 10) * Math.PI * 2 + Math.PI / 2;
    const x = Math.cos(a) * r, y = Math.sin(a) * r;
    if (i === 0) shape.moveTo(x, y); else shape.lineTo(x, y);
  }
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelSize: 0.09, bevelThickness: 0.07, bevelSegments: 3 });
  g.center();
  return g;
}

function placeStars(terrain, route, kickers, slides, rand) {
  const stars = [];
  const add = (x, z, lift = 1.1) => stars.push({ x, z, y: terrain.groundHeight(x, z) + lift });
  // Step sideways off the line, but never into the trees: a star that would land
  // in forest goes back onto the line so you can always see and reach it.
  const side = (p, off) => {
    const q = { x: p.x - p.dz * off, z: p.z + p.dx * off };
    return terrain.forestAt(q.x, q.z) > 0.25 ? { x: p.x, z: p.z } : q;
  };
  const nearKicker = s => kickers.some(k => Math.abs(k.s - s) < 45) || slides.some(k => k.s - s < 48 && s - k.s < 24);
  const patterns = ['line', 'slalom', 'line', 'zig', 'arc'];
  for (let s = 60; s < route.length - 60; s += LAYOUT.starEvery) {
    if (nearKicker(s)) continue;
    const kind = patterns[Math.floor(rand() * patterns.length)];
    const off = (rand() - 0.5) * 16;
    if (kind === 'line') {
      for (let i = 0; i < 6; i++) { const q = side(route.at(s + i * 5), off); add(q.x, q.z); }
    } else if (kind === 'slalom') {
      for (let i = 0; i < 9; i++) { const q = side(route.at(s + i * 5), off * 0.3 + Math.sin(i / 8 * Math.PI * 2) * 9); add(q.x, q.z); }
    } else if (kind === 'zig') {
      for (let i = 0; i < 8; i++) { const q = side(route.at(s + i * 5), (i % 4 < 2 ? -1 : 1) * 6 + off * 0.3); add(q.x, q.z); }
    } else {
      // A little arc you have to hop to collect
      for (let i = 0; i < 6; i++) { const q = side(route.at(s + i * 4), off); add(q.x, q.z, 1.1 + Math.sin(i / 5 * Math.PI) * 2.6); }
    }
  }
  return stars.concat(kickerStars(terrain, kickers), slideStars(terrain, slides));
}

// A trail of stars leading on to each rail, over it and off the end.
function slideStars(terrain, slides) {
  const stars = [];
  for (const r of slides) for (let s = -14; s <= r.len + 4; s += s < 0 ? 4.5 : 3) {
    const x = r.a.x + r.dir.x * s, z = r.a.z + r.dir.z * s, on = s >= 0 && s <= r.len;
    stars.push({ x, z, y: (on ? r.a.y + (r.b.y - r.a.y) * s / r.len : terrain.groundHeight(x, z)) + 1.1 });
  }
  return stars;
}

// Stars on the approach to each jump and in the air along a typical flight path.
function kickerStars(terrain, kickers) {
  const stars = [];
  const add = (x, z, lift = 1.1) => stars.push({ x, z, y: terrain.groundHeight(x, z) + lift });
  for (const k of kickers) {
    for (let i = 0; i < 3; i++) {
      const a = { x: k.x - k.dx * (k.L / 2 + 14 - i * 5), z: k.z - k.dz * (k.L / 2 + 14 - i * 5) };
      add(a.x, a.z);
    }
    const lipY = terrain.terrainHeight(k.lip.x, k.lip.z) + k.Hh;
    const ahead = terrain.terrainHeight(k.lip.x + k.dx * 10, k.lip.z + k.dz * 10);
    const slope = Math.atan2(lipY - k.Hh - ahead, 10);       // ground falls away
    const pitch = Math.atan(2 * k.Hh / k.L) - slope;         // launch angle
    const v = 17;
    for (let i = 1; i <= 7; i++) {
      const t = i * 0.17;
      const d = v * Math.cos(pitch) * t;
      const y = lipY + v * Math.sin(pitch) * t - 4.9 * t * t + 0.9;
      const x = k.lip.x + k.dx * d, z = k.lip.z + k.dz * d;
      if (y < terrain.groundHeight(x, z) + 0.8) break;
      stars.push({ x, y, z });
    }
  }
  return stars;
}

// ---------- Free ride ----------
// Is this spot open snow (no forest within r metres)?
function openSnow(terrain, x, z, r) {
  for (let a = 0; a < 8; a++) {
    const ang = a / 8 * Math.PI * 2;
    if (terrain.forestAt(x + Math.cos(ang) * r, z + Math.sin(ang) * r) > 0.1) return false;
  }
  return terrain.forestAt(x, z) < 0.08;
}

function fallLine(terrain, x, z) {
  const n = terrain.normalAt(x, z);
  const d = Math.hypot(n.x, n.z) || 1;
  return { dx: n.x / d, dz: n.z / d, deg: Math.acos(Math.min(1, n.y)) * 180 / Math.PI };
}

// Scatter features over open snow that's gentle enough: a random spot in each
// square, kept if the run-in and landing are clear and nothing else is close.
function scatter(terrain, rand, buildings, { every, minDeg, maxDeg, room, taken = [] }) {
  const spots = [], step = 140;
  for (let z = step / 2; z < terrain.sizeZ; z += step) {
    for (let x = step / 2; x < terrain.sizeX; x += step) {
      const px = x + (rand() - 0.5) * step * 0.8, pz = z + (rand() - 0.5) * step * 0.8;
      spots.push([px, pz, rand()]);
    }
  }
  spots.sort((a, b) => a[2] - b[2]);
  const out = [];
  for (const [x, z, pick] of spots) {
    const elev = terrain.terrainHeight(x, z) + terrain.base;
    if (elev > 2050) continue;
    const f = fallLine(terrain, x, z);
    if (f.deg < minDeg || f.deg > maxDeg) continue;
    if (!openSnow(terrain, x, z, room) || !openSnow(terrain, x + f.dx * 40, z + f.dz * 40, room - 4)) continue;
    if (!buildings.clear(x, z, 30)) continue;
    if (out.some(k => (k.x - x) ** 2 + (k.z - z) ** 2 < every ** 2)) continue;
    if (taken.some(k => (k.x - x) ** 2 + (k.z - z) ** 2 < 70 ** 2)) continue;
    out.push({ x, z, dx: f.dx, dz: f.dz, deg: f.deg, pick });
  }
  return out;
}

// The terrain park: follows the open run below the Emerald chair, where
// Whistler Mountain's real Habitat park is. The features are our own.
const PARK = ['S', 'box', 'M', 'rail', 'M', 'box', 'L', 'rail', 'L'];
function parkLine(terrain, buildings) {
  const top = (terrain.meta.spawns || []).find(s => /Emerald/.test(s.name));
  if (!top) return null;
  // Try setting off in different directions; keep the line with the steadiest, widest slope.
  let best = null;
  for (let a = 0; a < 24; a++) {
    let x = top.x + Math.cos(a / 24 * Math.PI * 2) * 70, z = top.z + Math.sin(a / 24 * Math.PI * 2) * 70, dx = 0, dz = 0, score = 0;
    const pts = [];
    for (let i = 0; i < 180; i++) {
      const f = fallLine(terrain, x, z);
      dx = dx * 0.93 + f.dx * 0.07; dz = dz * 0.93 + f.dz * 0.07;
      // lean away from trees at the edges of the run
      for (const side of [-1, 1]) if (terrain.forestAt(x - dz * side * 24, z + dx * side * 24) > 0.15) { dx += dz * side * 0.05; dz -= dx * side * 0.05; }
      const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      x += dx * 4; z += dz * 4;
      if (terrain.forestAt(x, z) > 0.1 || !buildings.clear(x, z, 14)) break;
      const drop = (terrain.terrainHeight(x, z) - terrain.terrainHeight(x + dx * 24, z + dz * 24)) / 24;
      score += (drop > 0.10 && drop < 0.36 ? 1 : drop < 0.04 ? -3 : -0.5) + (openSnow(terrain, x, z, 16) ? 0.5 : 0);
      pts.push([x, z]);
    }
    if (pts.length > 60 && (!best || score > best.score)) best = { score, pts };
  }
  return best && best.pts;
}

function freeStars(terrain, rand, buildings) {
  const stars = [];
  const step = LAYOUT.freeStarEvery;
  for (let z = step / 2; z < terrain.sizeZ; z += step) {
    for (let x = step / 2; x < terrain.sizeX; x += step) {
      let px = x + (rand() - 0.5) * step * 0.7, pz = z + (rand() - 0.5) * step * 0.7;
      if (!openSnow(terrain, px, pz, 8)) continue;
      const f0 = fallLine(terrain, px, pz);
      if (f0.deg < 5 || f0.deg > 35) continue;
      // A line of stars that follows the fall line, like a rider would.
      const wiggle = rand() < 0.4 ? 5 + rand() * 4 : 0;
      for (let i = 0; i < 7; i++) {
        const f = fallLine(terrain, px, pz);
        const off = Math.sin(i * 0.9) * wiggle;
        const sx = px - f.dz * off, sz = pz + f.dx * off;
        if (terrain.forestAt(sx, sz) > 0.15 || !buildings.clear(sx, sz, 3)) break;
        stars.push({ x: sx, z: sz, y: terrain.groundHeight(sx, sz) + 1.1 });
        px += f.dx * 5; pz += f.dz * 5;
      }
    }
  }
  return stars;
}

// Bamboo boundary poles with orange tops, only where the line crosses open alpine.
function boundaryPoles(terrain, route) {
  const spots = [];
  for (let s = 30; s < route.length - 40; s += LAYOUT.poleEvery) {
    const p = route.at(s), w = LAYOUT.poleOffset;
    for (const side of [-1, 1]) {
      const x = p.x - p.dz * side * w, z = p.z + p.dx * side * w;
      if (terrain.forestAt(x, z) > 0.05 || terrain.terrainHeight(x, z) + terrain.base < 1650) continue;
      spots.push({ x, z, y: terrain.groundHeight(x, z) });
    }
  }
  const geo = new THREE.CylinderGeometry(0.045, 0.045, 1.9, 5);
  geo.translate(0, 0.95, 0);
  const col = [];
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) col.push(...(pos.getY(i) > 1.4 ? [1, 0.42, 0.05] : [0.85, 0.75, 0.5]));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true }), Math.max(1, spots.length));
  mesh.count = spots.length;
  const m = new THREE.Matrix4();
  spots.forEach((p, i) => { m.makeTranslation(p.x, p.y - 0.1, p.z); mesh.setMatrixAt(i, m); });
  mesh.computeBoundingSphere();
  return mesh;
}

// ---------- Gates ----------
function bannerTexture(text, bg) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, 512, 128);
  g.fillStyle = '#fff';
  g.font = 'bold 64px system-ui, sans-serif';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text, 256, 68);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function gate(terrain, p, text, bg) {
  const group = new THREE.Group();
  const width = 24;
  const pole = new THREE.CylinderGeometry(0.25, 0.25, 10, 8);
  const poleMat = new THREE.MeshLambertMaterial({ color: 0x222831 });
  for (const sgn of [-1, 1]) {
    const x = p.x - p.dz * sgn * width / 2, z = p.z + p.dx * sgn * width / 2;
    const m = new THREE.Mesh(pole, poleMat);
    m.position.set(x, terrain.terrainHeight(x, z) + 5, z);
    group.add(m);
  }
  const y = terrain.terrainHeight(p.x, p.z) + 8.8;
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(width, 2.4),
    new THREE.MeshBasicMaterial({ map: bannerTexture(text, bg), side: THREE.DoubleSide }));
  banner.position.set(p.x, y, p.z);
  banner.lookAt(p.x - p.dx, y, p.z - p.dz);
  group.add(banner);
  return group;
}

// ---------- Race gates ----------
// Giant-slalom gates that swing either side of the course line, red then blue.
// Each is a line you must cross between its two poles.
function placeGates(terrain, route, kickers, slides) {
  const gates = [];
  let side = 1;
  for (let s = 90; s < route.length - 90; s += LAYOUT.gateEvery) {
    let at = s;
    // Keep gates off jumps, rails and their landings.
    for (const k of [...kickers, ...slides]) if (at > k.s - 14 && at < k.s + 46) at = k.s + 48;
    if (gates.length && at - gates[gates.length - 1].s < 45) continue;
    if (at > route.length - 80) break;
    const p = route.at(at), swing = LAYOUT.gateSwing * side, half = LAYOUT.gateWidth / 2;
    let x = p.x - p.dz * swing, z = p.z + p.dx * swing;
    if (terrain.forestAt(x, z) > 0.2) { x = p.x; z = p.z; }
    const poles = [-1, 1].map(e => ({ x: x - p.dz * e * half, z: z + p.dx * e * half }));
    gates.push({ s: at, x, z, dx: p.dx, dz: p.dz, half, poles, red: side > 0 });
    side = -side;
  }
  return gates;
}
function gateMeshes(terrain, gates) {
  const pole = new THREE.CylinderGeometry(0.022, 0.026, 1.9, 6); pole.translate(0, 0.95, 0);
  const panel = new THREE.PlaneGeometry(1.1, 0.7, 6, 1); panel.translate(0.57, 1.45, 0);
  const n = Math.max(1, gates.length * 2), group = new THREE.Group();
  const lam = () => new THREE.MeshLambertMaterial({ color: 0xffffff, side: THREE.DoubleSide, emissive: 0xffffff, emissiveIntensity: 0.0 });
  const poles = new THREE.InstancedMesh(pole, lam(), n), flags = new THREE.InstancedMesh(panel, lam(), n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), c = new THREE.Color();
  let i = 0;
  for (const g of gates) for (const e of [0, 1]) {
    const p = g.poles[e], yaw = Math.atan2(g.dx, g.dz) + (e ? 0 : Math.PI);      // panels reach outwards
    m.compose(new THREE.Vector3(p.x, terrain.groundHeight(p.x, p.z) - 0.1, p.z), q.setFromAxisAngle(up, yaw), one);
    poles.setMatrixAt(i, m); flags.setMatrixAt(i, m);
    c.set(g.red ? 0xe11d2e : 0x1551d6); poles.setColorAt(i, c); flags.setColorAt(i++, c);
  }
  poles.count = flags.count = i;
  poles.computeBoundingSphere(); flags.computeBoundingSphere();
  group.add(poles, flags);
  // A floating arrow over the gate you're heading for.
  const cone = new THREE.ConeGeometry(0.62, 1.05, 4); cone.rotateX(Math.PI);
  const arrow = new THREE.Mesh(cone, new THREE.MeshBasicMaterial({ color: 0xffffff }));
  group.add(arrow);
  group.userData.point = (g, t) => {
    arrow.visible = !!g; if (!g) return;
    arrow.position.set(g.x, terrain.groundHeight(g.x, g.z) + 3.5 + Math.sin(t * 5) * 0.18, g.z); arrow.rotation.y = t * 2;
    arrow.material.color.set(g.red ? 0xff3b45 : 0x2f7bff);
  };
  return group;
}

// ---------- Put it all together ----------
export function buildCourse(terrain, scene) {
  const rand = rng(LAYOUT.seed);
  const free = terrain.meta.mode === 'free';
  const route = !free && terrain.meta.route.length ? new Route(terrain.meta.route) : null;
  const buildings = buildBuildings(terrain, scene);
  const lifts = buildLifts(terrain, scene);

  // Jumps and slides: on a course, along the line where the slope is friendly;
  // in free ride, on open snow all over the mountain.
  const kickers = [], slides = [], props = [];     // props: { mesh, x, z, far } so distant ones can be left out
  const addKicker = (x, z, dx, dz, s, size = 'M') => {
    const k = makeKicker(terrain, x, z, dx, dz, JUMPS[size]);
    k.s = s;
    kickers.push(k);
    terrain.bumps.push(k);
    const mesh = kickerMesh(terrain, k);
    scene.add(mesh); props.push({ mesh, x: k.x, z: k.z, far: 700 });
  };
  const addSlide = (x, z, dx, dz, s, kind) => {
    const r = makeSlide(terrain, x, z, dx, dz, kind);
    r.s = s;
    slides.push(r);
    const mesh = slideMesh(terrain, r, slides.length);
    scene.add(mesh); props.push({ mesh, x: r.x, z: r.z, far: 380 });
  };
  let parkSpawn = null;
  if (route) {
    const steep = (p, far) => Math.atan2(terrain.terrainHeight(p.x, p.z) - terrain.terrainHeight(p.x + p.dx * far, p.z + p.dz * far), far) * 180 / Math.PI;
    let n = 0;
    for (let s = 220; s < route.length - 200; s += LAYOUT.jumpEvery) {
      for (let tryS = s; tryS < s + 120; tryS += 12) {
        const p = route.at(tryS), deg = steep(p, 40);
        if (deg < 7 || deg > 26) continue;
        addKicker(p.x, p.z, p.dx, p.dz, tryS, ['M', 'S', 'L'][n++ % 3]);
        break;
      }
    }
    // Between the jumps, something to slide, a few metres off the line.
    n = 0;
    for (let s = 370; s < route.length - 160; s += LAYOUT.jumpEvery) {
      for (let tryS = s - 30; tryS < s + 60; tryS += 10) {
        const p = route.at(tryS), deg = steep(p, 24), off = LAYOUT.slideOffset * (n % 2 ? 1 : -1);
        const x = p.x - p.dz * off, z = p.z + p.dx * off;
        if (deg < 5 || deg > 20 || terrain.forestAt(x, z) > 0.2 || kickers.some(k => tryS > k.s - 34 && tryS < k.s + 60)) continue;
        const woods = Math.max(terrain.forestAt(p.x - p.dz * 26, p.z + p.dx * 26), terrain.forestAt(p.x + p.dz * 26, p.z - p.dx * 26)) > 0.4;
        addSlide(x, z, p.dx, p.dz, tryS, woods && n % 2 === 0 ? 'log' : n % 3 === 1 ? 'rail' : 'box');
        n++;
        break;
      }
    }
  } else {
    const park = parkLine(terrain, buildings);
    if (park) {
      let i = 8;
      for (const kind of PARK) {
        if (i + 12 >= park.length) break;
        const [x, z] = park[i], [x2, z2] = park[i + 6], d = Math.hypot(x2 - x, z2 - z);
        if (JUMPS[kind]) { addKicker(x, z, (x2 - x) / d, (z2 - z) / d, 0, kind); i += kind === 'L' ? 19 : 16; }
        else { addSlide(x, z, (x2 - x) / d, (z2 - z) / d, 0, kind); i += 12; }
      }
      const [x0, z0] = park[0], [x1, z1] = park[6];
      parkSpawn = { name: 'Terrain park (below Emerald)', x: x0, z: z0, dx: x1 - x0, dz: z1 - z0 };
    }
    const inPark = [...kickers, ...slides].map(k => ({ x: k.x, z: k.z }));
    for (const k of scatter(terrain, rand, buildings, { every: LAYOUT.freeJumpEvery, minDeg: 8, maxDeg: 22, room: 22, taken: inPark })) {
      addKicker(k.x, k.z, k.dx, k.dz, 0, k.pick < 0.3 ? 'S' : k.pick < 0.72 ? 'M' : 'L');
    }
    for (const k of scatter(terrain, rand, buildings, { every: LAYOUT.freeSlideEvery, minDeg: 5, maxDeg: 18, room: 15, taken: kickers })) {
      addSlide(k.x, k.z, k.dx, k.dz, 0, openSnow(terrain, k.x, k.z, 34) ? (k.pick < 0.5 ? 'box' : 'rail') : 'log');
    }
  }
  scene.add(lipFlags(terrain, kickers));
  const gates = route ? placeGates(terrain, route, kickers, slides) : [];
  const gateGroup = gateMeshes(terrain, gates);
  gateGroup.visible = false;
  scene.add(gateGroup);

  const stars = (route ? placeStars(terrain, route, kickers, slides, rand)
    : freeStars(terrain, rand, buildings).concat(kickerStars(terrain, kickers), slideStars(terrain, slides)))
    .filter(st => !buildings.hit(st.x, st.z, st.y, 2));
  const starMesh = new THREE.InstancedMesh(starGeometry(),
    new THREE.MeshStandardMaterial({ color: 0xffc21a, emissive: 0xc07400, emissiveIntensity: 0.75, metalness: 0.25, roughness: 0.3 }), Math.max(1, stars.length));
  starMesh.count = stars.length;
  starMesh.frustumCulled = false;
  scene.add(starMesh);

  // Keep trees off the course line, jumps and buildings. The real cleared runs
  // already come from the forest map; this just covers small mismatches.
  const lineHash = new Map();
  if (route) {
    for (const p of route.p) {
      const key = `${Math.floor(p.x / 20)},${Math.floor(p.z / 20)}`;
      if (!lineHash.has(key)) lineHash.set(key, []);
      lineHash.get(key).push(p);
    }
  }
  const nearLine = (x, z, r) => {
    const ci = Math.floor(x / 20), cj = Math.floor(z / 20);
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const list = lineHash.get(`${ci + a},${cj + b}`);
      if (list) for (const p of list) if ((p.x - x) ** 2 + (p.z - z) ** 2 < r * r) return true;
    }
    return false;
  };
  // Lift lines are cut through the forest too: keep trees off towers and stations.
  // Distance to every lift segment (station to station): a 12 m-wide cut each side.
  const segs = [];
  for (const L of lifts.lifts) for (let i = 1; i < L.st.length; i++) segs.push([L.st[i - 1], L.st[i]]);
  const nearLift = (x, z) => segs.some(([a, b]) => {
    const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2));
    return (a.x + dx * t - x) ** 2 + (a.z + dz * t - z) ** 2 < 12 * 12;
  });
  const keepClear = (x, z) =>
    !buildings.clear(x, z, 2) || nearLift(x, z) ||
    kickers.some(k => (k.x - x) ** 2 + (k.z - z) ** 2 < 30 * 30) || slides.some(k => (k.x - x) ** 2 + (k.z - z) ** 2 < 17 * 17) ||
    (route && nearLine(x, z, LAYOUT.clearing));
  const trees = new TreeField(terrain, scene, keepClear);

  let start, end;
  if (route) {
    start = route.at(0); end = route.at(route.length);
    scene.add(boundaryPoles(terrain, route));
    const [startLabel, endLabel] = terrain.meta.labels || ['START', 'FINISH'];
    scene.add(gate(terrain, route.at(14), startLabel, '#1d4ed8'));
    scene.add(gate(terrain, route.at(route.length - 25), endLabel, '#dc2626'));
  }

  return {
    free, route, kickers, slides, gates, gateGroup, stars, starMesh, trees, buildings, lifts, start, end,
    spawns: parkSpawn ? [...terrain.meta.spawns, parkSpawn] : terrain.meta.spawns || [],
    treesNear: (x, z) => trees.near(x, z),
    // Jumps and rails too far off to make out aren't drawn.
    hideFar(x, z) { for (const p of props) p.mesh.visible = (p.x - x) ** 2 + (p.z - z) ** 2 < p.far ** 2; },
  };
}
