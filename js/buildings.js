// Buildings: chalets, townhouses and lodges on real footprints (traced from
// OpenStreetMap via the course builder). You crash if you ride into one.
//
// The main ideas, in plain words:
//  - A real footprint is a wiggly outline. We find the few rectangles that cover
//    it best and call them "wings". Each wing gets walls and a pitched roof, so an
//    L-shaped house comes out as two roofs meeting, as it would be built.
//  - Walls are a patchwork: one square per window bay and storey, each showing a
//    little picture (stone, timber, a window, a lit window...) from one shared
//    sheet. One sheet means every building can be drawn in a few big goes.
//  - The same wings are used for bumping into things, so what you see is what you hit.
//
// The shape-making tool at the top (Kit) is also used by lifts.js.
import * as THREE from '../vendor/three.module.min.js';
import { rng } from './course.js';

// ---------- Numbers to play with ----------
const STOREY = 3.0;          // metres per floor
const BAY = 3.4;             // metres per window bay along a wall
const EAVE_OUT = 0.95;       // how far the roof hangs out past the walls
const GABLE_OUT = 1.0;       // ...and past the end walls
const STEP_OUT = 1.5;        // how far cross-gables step out from the main wall
const SNOW_DEEP = 0.42;      // metres of snow lying on the roofs
const LIT = 0.2;             // share of windows with the lights on
const WING_WORTH = 0.55;     // a rectangle must be at least this full of real building to be used
const SIMPLE_BEYOND = 220;   // draw the simpler buildings once this far from the edge of the group
const LIFT_GAP = 8.5;        // keep buildings this far from a lift line (cabins swing past)

// Storey count guessed from footprint size (square metres).
function heightFor(area, r) {
  if (area < 120) return 6 + r() * 1.5;      // small house
  if (area < 300) return 7.5 + r() * 2;      // chalet / duplex
  if (area < 1200) return 9 + r() * 3;       // townhouse block
  return 12 + r() * 3;                       // lodge / hotel (4-5 storeys)
}

// Each building picks one of these looks. body = the row of the picture sheet
// used for the upper walls; tint colours it; trim is beams, fascia and rails.
const rgb = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const LOOKS = [
  { body: 1, tint: rgb(0xd9a878), trim: rgb(0x4a3326) },   // honey cedar
  { body: 1, tint: rgb(0xb98a66), trim: rgb(0x3b2a20) },   // red-brown cedar
  { body: 1, tint: rgb(0x9c8068), trim: rgb(0x2f2621) },   // weathered timber
  { body: 2, tint: rgb(0xe8dcc6), trim: rgb(0x55402f) },   // cream stucco
  { body: 2, tint: rgb(0xcdbb9f), trim: rgb(0x3f2f25) },   // sand stucco
  { body: 1, tint: rgb(0x8597a0), trim: rgb(0x2c3034) },   // painted slate blue
  { body: 1, tint: rgb(0xa1614a), trim: rgb(0x33241d) },   // barn red
];
const LODGE_LOOKS = [
  { body: 1, tint: rgb(0xc79b70), trim: rgb(0x3f2c21) },
  { body: 2, tint: rgb(0xdccbb0), trim: rgb(0x4a3728) },
  { body: 2, tint: rgb(0xc9b394), trim: rgb(0x3a2b21) },
];
const SNOW = [0.90, 0.92, 0.95];         // matches the snow on the ground
const STONE_TINT = [0.95, 0.93, 0.90];
const FLUE = rgb(0x3a3f45);

// ---------- Kit: a box of shape-making tools ----------
// Everything is triangles in one long list, each corner with a position, the way
// it faces (normal), a colour and a spot on the picture sheet (uv).
// Set kit.m to a Matrix4 to place whatever you make next somewhere else.
export class Kit {
  constructor() { this.pos = []; this.nor = []; this.col = []; this.uv = []; this.paint = []; this.m = null; this.painted = 0; this.white = [0, 0]; }

  corner(p, n, c, uv) {
    const m = this.m;
    if (m) {
      const e = m.elements, [x, y, z] = p, [a, b, d] = n;
      this.pos.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
      const nx = e[0] * a + e[4] * b + e[8] * d, ny = e[1] * a + e[5] * b + e[9] * d, nz = e[2] * a + e[6] * b + e[10] * d;
      const l = Math.hypot(nx, ny, nz) || 1;
      this.nor.push(nx / l, ny / l, nz / l);
    } else { this.pos.push(p[0], p[1], p[2]); this.nor.push(n[0], n[1], n[2]); }
    this.col.push(c[0], c[1], c[2]);
    this.uv.push(uv[0], uv[1]);
    this.paint.push(this.painted);
  }

  // Corners run anticlockwise seen from outside. n: one normal, or one per corner.
  // col: one colour, or one per corner. uv: one spot per corner (default: plain white).
  tri(a, b, c, col, n = null, uv = null) {
    n ||= facing(a, b, c);
    const N = i => (n[0].length ? n[i] : n), C = i => (col[0].length ? col[i] : col), U = i => (uv ? uv[i] : this.white);
    this.corner(a, N(0), C(0), U(0)); this.corner(b, N(1), C(1), U(1)); this.corner(c, N(2), C(2), U(2));
  }
  quad(a, b, c, d, col, n = null, uv = null) {
    n ||= facing(a, b, c);
    const three = (v, i, j, k) => (v && v[0].length ? [v[i], v[j], v[k]] : v);
    this.tri(a, b, c, three(col, 0, 1, 2), three(n, 0, 1, 2), three(uv, 0, 1, 2));
    this.tri(a, c, d, three(col, 0, 2, 3), three(n, 0, 2, 3), three(uv, 0, 2, 3));
  }

  // A box centred on (x, y, z). top: a different colour for the top (snow!).
  // skip: letters of faces to leave out: u(p) d(own) l r f b.
  box(x, y, z, w, h, d, col, { top = col, skip = '' } = {}) {
    const X = w / 2, Y = h / 2, Z = d / 2;
    const p = (i, j, k) => [x + i * X, y + j * Y, z + k * Z];
    const f = (name, a, b, c, e, n, colour) => { if (!skip.includes(name)) this.quad(a, b, c, e, colour, n); };
    f('u', p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1), [0, 1, 0], top);
    f('d', p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1), [0, -1, 0], col);
    f('f', p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1), [0, 0, 1], col);
    f('b', p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1), [0, 0, -1], col);
    f('r', p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1), [1, 0, 0], col);
    f('l', p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1), [-1, 0, 0], col);
  }

  // A square beam from a to b, `w` thick. open = leave off the ends where they don't show.
  beam(a, b, w, col, h = w, open = false) {
    const { t, u, v } = frame(a, b);
    const P = (q, i, j) => [q[0] + u[0] * i + v[0] * j, q[1] + u[1] * i + v[1] * j, q[2] + u[2] * i + v[2] * j];
    const c = [[-w / 2, -h / 2], [w / 2, -h / 2], [w / 2, h / 2], [-w / 2, h / 2]];
    for (let k = 0; k < 4; k++) { const [i, j] = c[k], [i2, j2] = c[(k + 1) % 4]; this.quad(P(a, i, j), P(a, i2, j2), P(b, i2, j2), P(b, i, j), col); }
    if (open) return;
    this.quad(P(a, ...c[3]), P(a, ...c[2]), P(a, ...c[1]), P(a, ...c[0]), col, t.map(q => -q));
    this.quad(P(b, ...c[0]), P(b, ...c[1]), P(b, ...c[2]), P(b, ...c[3]), col, t);
  }

  // A round bar following a list of points. r: thickness, or one per point.
  tube(pts, r, col, sides = 6, { caps = true } = {}) {
    const n = pts.length, rings = [];
    let u = null;
    for (let i = 0; i < n; i++) {
      const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
      const t = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
      // Carry the "up" of the last ring along, so the bar doesn't twist.
      u = u ? norm(sub(u, t, dot(u, t))) : frame(a, b).u;
      const v = cross(t, u), R = r.length ? r[i] : r, ring = [];
      for (let k = 0; k < sides; k++) {
        const c = Math.cos(k / sides * Math.PI * 2), s = Math.sin(k / sides * Math.PI * 2);
        const q = [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s];
        ring.push([[pts[i][0] + q[0] * R, pts[i][1] + q[1] * R, pts[i][2] + q[2] * R], q]);
      }
      rings.push([ring, t]);
    }
    for (let i = 1; i < n; i++) for (let k = 0; k < sides; k++) {
      const A = rings[i - 1][0], B = rings[i][0], k1 = (k + 1) % sides;
      this.quad(A[k][0], A[k1][0], B[k1][0], B[k][0], col, [A[k][1], A[k1][1], B[k1][1], B[k][1]]);
    }
    if (caps) for (const [i, s] of [[0, -1], [n - 1, 1]]) {
      const [ring, t] = rings[i], nn = t.map(q => q * s);
      for (let k = 1; k < sides - 1; k++) this.tri(ring[0][0], ring[s > 0 ? k : k + 1][0], ring[s > 0 ? k + 1 : k][0], col, nn);
    }
  }

  // Stack a flat outline up into a rounded body: a cabin, a canopy, a lump of snow.
  // outline: points { x, z, nx, nz } running anticlockwise from above (see roundRect).
  // levels: [{ y, in, col, hard }] from the bottom up. in = how far to shrink the
  // outline there; col paints the band above it (a colour, or a function of the
  // point's index and 0/1 for the band's bottom/top); hard = a crisp edge here.
  loft(outline, levels, { top = null, bottom = null } = {}) {
    const n = outline.length;
    const at = (i, L) => { const o = outline[i % n]; return [o.x - o.nx * L.in, L.y, o.z - o.nz * L.in]; };
    // How much each band leans: (outwards, up) parts of the way it faces.
    const lean = levels.slice(1).map((L, k) => { const a = levels[k], dy = L.y - a.y, di = L.in - a.in, l = Math.hypot(dy, di) || 1; return [dy / l, di / l]; });
    const mixed = (a, b) => { const x = a[0] + b[0], y = a[1] + b[1], l = Math.hypot(x, y) || 1; return [x / l, y / l]; };
    for (let k = 1; k < levels.length; k++) {
      const A = levels[k - 1], B = levels[k], me = lean[k - 1];
      const la = !A.hard && k > 1 ? mixed(me, lean[k - 2]) : me, lb = !B.hard && k < levels.length - 1 ? mixed(me, lean[k]) : me;
      for (let i = 0; i < n; i++) {
        const o = outline[i], q = outline[(i + 1) % n], N = (w, l) => [w.nx * l[0], l[1], w.nz * l[0]];
        const c = typeof A.col === 'function' ? [A.col(i, 0), A.col(i, 0), A.col(i, 1), A.col(i, 1)] : A.col;
        this.quad(at(i, A), at(i + 1, A), at(i + 1, B), at(i, B), c, [N(o, la), N(q, la), N(q, lb), N(o, lb)]);
      }
    }
    const lid = (L, col, up) => {
      for (let i = 1; i < n - 1; i++) this.tri(at(0, L), at(up ? i : i + 1, L), at(up ? i + 1 : i, L), col, [0, up ? 1 : -1, 0]);
    };
    if (top) lid(levels[levels.length - 1], top, true);
    if (bottom) lid(levels[0], bottom, false);
  }

  geometry({ paint = false, uv = false } = {}) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    if (paint) g.setAttribute('paint', new THREE.Float32BufferAttribute(this.paint, 1));
    g.computeBoundingSphere();
    return g;
  }
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b, k = 1) => [a[0] - b[0] * k, a[1] - b[1] * k, a[2] - b[2] * k];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const facing = (a, b, c) => norm(cross(sub(b, a), sub(c, a)));
// Three directions at right angles: along a->b, sideways, and roughly up.
function frame(a, b) {
  const t = norm(sub(b, a)), side = Math.abs(t[1]) > 0.95 ? [1, 0, 0] : [0, 1, 0];
  const u = norm(cross(side, t)), v = cross(t, u);
  return { t, u, v };
}
// A rectangle with rounded corners, as an outline for Kit.loft. Corner radius r
// can differ at the two ends: r at +z, r2 at -z. seg: points per corner.
export function roundRect(w, d, r, seg = 3, r2 = r) {
  const out = [], X = w / 2, Z = d / 2;
  for (const [sx, sz, a0, R] of [[1, 1, 0, r], [-1, 1, 1, r], [-1, -1, 2, r2], [1, -1, 3, r2]]) {
    for (let i = 0; i <= seg; i++) {
      const a = (a0 + i / seg) * Math.PI / 2, c = Math.cos(a), s = Math.sin(a);
      out.push({ x: sx * (X - R) + c * R, z: sz * (Z - R) + s * R, nx: c, nz: s });
    }
  }
  // Clockwise in (x, z) seen from above is anticlockwise from outside once y is up.
  return out.reverse();
}

// ---------- The picture sheet ----------
// 8 pictures across, 4 rows: stone, timber, stucco, and odds and ends.
// A second copy holds only the lit windows, which glow by themselves.
const COLS = 8, ROWS = 4, TILE = 128;
const PIC = { plain: 0, window: 1, windowLit: 2, wide: 3, wideLit: 4, balcony: 5, balconyLit: 6, door: 7 };
// Bottom row: plain white (for anything coloured by its corners), big glass walls, railings.
const ODD = { white: 0, glass: 1, glassLit: 2, rail: 3, garage: 4, shingle: 5 };

function pictureSheet() {
  const make = () => { const c = document.createElement('canvas'); c.width = COLS * TILE; c.height = ROWS * TILE; return c; };
  const day = make(), night = make(), g = day.getContext('2d'), e = night.getContext('2d');
  e.fillStyle = '#000'; e.fillRect(0, 0, night.width, night.height);
  const rand = rng(5), T = TILE;
  const grey = v => `rgb(${v | 0},${v | 0},${v | 0})`;

  const wall = (row, x, y) => {
    if (row === 0) {                       // stacked stone
      g.fillStyle = '#5d5a57'; g.fillRect(x, y, T, T);
      for (let j = 0; j < 8; j++) {
        for (let i = -1; i < 5; i++) {
          const w = 24 + rand() * 12, px = i * 28 + (j % 2) * 14 + rand() * 6, v = 118 + rand() * 80;
          g.fillStyle = `rgb(${v | 0},${(v * 0.965) | 0},${(v * 0.92) | 0})`;
          const x0 = Math.max(0, px), x1 = Math.min(T, px + w);
          if (x1 > x0) g.fillRect(x + x0, y + j * 16 + 1, x1 - x0, 14);
        }
      }
    } else if (row === 1) {                // horizontal boards
      for (let j = 0; j < 11; j++) {
        const v = 200 + rand() * 40;
        g.fillStyle = grey(v); g.fillRect(x, y + j * T / 11, T, T / 11 + 1);
        g.fillStyle = 'rgba(40,25,15,0.42)'; g.fillRect(x, y + j * T / 11, T, 1.8);
        g.fillStyle = 'rgba(60,40,25,0.10)'; for (let k = 0; k < 4; k++) g.fillRect(x + rand() * (T - 36), y + (j + 0.2 + rand() * 0.6) * T / 11, 14 + rand() * 22, 1);
      }
    } else {                               // stucco, with a timber floor beam
      g.fillStyle = '#efece6'; g.fillRect(x, y, T, T);
      for (let k = 0; k < 90; k++) { g.fillStyle = `rgba(${rand() < 0.5 ? '255,255,255' : '120,105,90'},0.07)`; g.fillRect(x + rand() * (T - 14), y + rand() * (T - 9), 5 + rand() * 9, 3 + rand() * 6); }
      g.fillStyle = '#6b4e38'; g.fillRect(x, y, T, 9);
      g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(x, y + 9, T, 2);
    }
  };
  // Glass: sky reflected at the top, dark room below. Lit: warm lamp light.
  const glass = (x, y, w, h, lit) => {
    const p = g.createLinearGradient(0, y, 0, y + h);
    if (lit) { p.addColorStop(0, '#ffdf9e'); p.addColorStop(0.6, '#f0a850'); p.addColorStop(1, '#a8622a'); }
    else { p.addColorStop(0, '#93b4cf'); p.addColorStop(0.45, '#4b6680'); p.addColorStop(1, '#1d2935'); }
    g.fillStyle = p; g.fillRect(x, y, w, h);
    if (lit) {
      const q = e.createLinearGradient(0, y, 0, y + h);
      q.addColorStop(0, '#ffca7a'); q.addColorStop(0.7, '#c97a2c'); q.addColorStop(1, '#4a260c');
      e.fillStyle = q; e.fillRect(x, y, w, h);
    } else { g.fillStyle = 'rgba(255,255,255,0.16)'; g.beginPath(); g.moveTo(x, y + h * 0.7); g.lineTo(x + w * 0.55, y); g.lineTo(x + w * 0.85, y); g.lineTo(x, y + h); g.fill(); }
  };
  const bars = (x, y, w, h, across, down, t = 4) => {   // window frame and glazing bars
    const line = (c, a, b, d, f) => { c.fillStyle = c === g ? '#3a2b22' : '#000'; c.fillRect(a, b, d, f); };
    for (const c of [g, e]) {
      line(c, x - t, y - t, w + 2 * t, t); line(c, x - t, y + h, w + 2 * t, t); line(c, x - t, y, t, h); line(c, x + w, y, t, h);
      for (let i = 1; i < across; i++) line(c, x + w * i / across - 1.5, y, 3, h);
      for (let j = 1; j < down; j++) line(c, x, y + h * j / down - 1.5, w, 3);
    }
    g.fillStyle = '#f4f7fb'; g.fillRect(x - t - 1, y + h + t, w + 2 * t + 2, 4);      // snow on the sill
  };
  const rail = (x, y, w, h) => {
    for (const c of [g, e]) {
      c.fillStyle = c === g ? '#7c5c43' : '#000';
      c.fillRect(x, y, w, 6); c.fillRect(x, y + h - 5, w, 5);
      for (let i = 0; i < 12; i++) c.fillRect(x + (i + 0.3) * w / 12, y, 4, h);
    }
    g.fillStyle = '#f4f7fb'; g.fillRect(x, y - 4, w, 5);
  };
  for (let row = 0; row < 3; row++) for (let i = 0; i < COLS; i++) {
    const x = i * T, y = row * T;
    wall(row, x, y);
    const lit = i === PIC.windowLit || i === PIC.wideLit || i === PIC.balconyLit;
    if (i === PIC.window || i === PIC.windowLit) { glass(x + 40, y + 36, 48, 56, lit); bars(x + 40, y + 36, 48, 56, 2, 1); }
    if (i === PIC.wide || i === PIC.wideLit) { glass(x + 18, y + 26, 92, 72, lit); bars(x + 18, y + 26, 92, 72, 3, 1); }
    if (i === PIC.balcony || i === PIC.balconyLit) { glass(x + 24, y + 22, 80, 98, lit); bars(x + 24, y + 22, 80, 102, 2, 1); }
    if (i === PIC.door) {
      g.fillStyle = '#4a3020'; g.fillRect(x + 40, y + 38, 48, 90);
      glass(x + 46, y + 46, 36, 34, true); bars(x + 46, y + 46, 36, 34, 2, 2, 2);
      g.fillStyle = '#c9a25c'; g.fillRect(x + 80, y + 88, 4, 6);
    }
  }
  const y = 3 * T, X = i => i * T;
  g.fillStyle = '#fff'; g.fillRect(X(ODD.white), y, T, T);
  for (const i of [ODD.glass, ODD.glassLit]) {           // big timber-framed glass wall
    g.fillStyle = '#4a3424'; g.fillRect(X(i), y, T, T);
    // Sky reflected in the upper part, a hint of the warm room behind lower down.
    const warm = i === ODD.glassLit, p = g.createLinearGradient(0, y, 0, y + T), q = e.createLinearGradient(0, y, 0, y + T);
    p.addColorStop(0, '#a4c0d6'); p.addColorStop(0.5, '#5f7f9b'); p.addColorStop(0.62, warm ? '#7b7466' : '#3f566b'); p.addColorStop(1, warm ? '#c08d50' : '#33424f');
    q.addColorStop(0, '#000'); q.addColorStop(0.45, warm ? '#1c130a' : '#000'); q.addColorStop(1, warm ? '#a8692c' : '#1a110a');
    g.fillStyle = p; g.fillRect(X(i), y, T, T); e.fillStyle = q; e.fillRect(X(i), y, T, T);
    g.fillStyle = 'rgba(255,255,255,0.13)'; g.beginPath(); g.moveTo(X(i), y + T * 0.6); g.lineTo(X(i) + T * 0.6, y); g.lineTo(X(i) + T * 0.9, y); g.lineTo(X(i), y + T * 0.9); g.fill();
    for (const c of [g, e]) { c.fillStyle = c === g ? '#4a3424' : '#000'; for (const k of [0, 1, 2]) c.fillRect(X(i) + k * T / 2 - 4, y, 8, T); c.fillRect(X(i), y, T, 6); c.fillRect(X(i), y + T - 5, T, 5); c.fillRect(X(i), y + T * 0.62, T, 4); }
  }
  g.fillStyle = '#b9a68f'; g.fillRect(X(ODD.rail), y, T, T); rail(X(ODD.rail), y + 6, T, T - 10);
  g.fillStyle = '#6a5442'; g.fillRect(X(ODD.garage), y, T, T);
  for (let j = 0; j < 4; j++) { g.fillStyle = '#7d6550'; g.fillRect(X(ODD.garage) + 8, y + 22 + j * 27, T - 16, 23); }
  for (let j = 0; j < 8; j++) for (let i = 0; i < 8; i++) { g.fillStyle = grey(170 + rand() * 70); g.fillRect(X(ODD.shingle) + i * 16, y + j * 16, 15, 14); }

  const tex = c => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };
  return { day: tex(day), night: tex(night) };
}
// Where a picture sits on the sheet: corners in the same order as a wall square
// (bottom left, bottom right, top right, top left), pulled in a touch so
// neighbouring pictures don't bleed in from far away.
function pic(row, i, u0 = 0, u1 = 1, v0 = 0, v1 = 1) {
  const e = 0.012, U = u => (i + e + u * (1 - 2 * e)) / COLS, V = v => 1 - (row + 1 - e - v * (1 - 2 * e)) / ROWS;
  return [[U(u0), V(v0)], [U(u1), V(v0)], [U(u1), V(v1)], [U(u0), V(v1)]];
}
const WHITE = pic(3, ODD.white, 0.5, 0.5, 0.5, 0.5)[0];

// ---------- Footprint -> wings ----------
function pointInPolygon(x, z, pts) {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, zi] = pts[i], [xj, zj] = pts[j];
    if ((zi > z) !== (zj > z) && x < (xj - xi) * (z - zi) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
const distToSegment = (x, z, a, b) => {
  const dx = b.x - a.x, dz = b.z - a.z, t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(a.x + dx * t - x, a.z + dz * t - z);
};

// A wing: a rectangle centred on (x, z). (ux, uz) is the way its ridge runs,
// hu/hv are half its length along and across the ridge.
const wing = (x, z, ux, uz, hu, hv) => (hu >= hv ? { x, z, ux, uz, hu, hv } : { x, z, ux: -uz, uz: ux, hu: hv, hv: hu });

// Cover a footprint with rectangles: lay a fine grid over it, find the rectangle
// holding the most uncovered building and the least of anything else, take it,
// repeat. Tried along each main wall direction, so curved blocks bend properly.
function findWings(pts, area, blocked) {
  // Wall directions, longest first, folded so parallel and square-on walls count as one.
  const dirs = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    let ang = Math.atan2(b[1] - a[1], b[0] - a[0]) % (Math.PI / 2); if (ang < 0) ang += Math.PI / 2;
    const near = dirs.find(d => { const k = Math.abs(d.ang - ang); return Math.min(k, Math.PI / 2 - k) < 0.12; });
    if (near) near.len += len; else dirs.push({ ang, len });
  }
  dirs.sort((a, b) => b.len - a.len);
  const cell = area > 1500 ? 1.6 : area > 500 ? 1.0 : 0.7;
  const grids = dirs.slice(0, area > 1500 ? 6 : 3).map(({ ang }) => {
    const ux = Math.cos(ang), uz = Math.sin(ang);
    const us = pts.map(p => p[0] * ux + p[1] * uz), vs = pts.map(p => -p[0] * uz + p[1] * ux);
    const u0 = Math.min(...us), v0 = Math.min(...vs), nu = Math.ceil((Math.max(...us) - u0) / cell), nv = Math.ceil((Math.max(...vs) - v0) / cell);
    const worth = new Float32Array(nu * nv);
    for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
      const u = u0 + (i + 0.5) * cell, v = v0 + (j + 0.5) * cell, x = u * ux - v * uz, z = u * uz + v * ux;
      worth[j * nu + i] = blocked(x, z) ? -40 : pointInPolygon(x, z, pts) ? 1 : -1.25;
    }
    return { ux, uz, u0, v0, nu, nv, worth };
  });
  const wings = [];
  const most = area < 120 ? 1 : area < 300 ? 2 : area < 1200 ? 4 : 9;
  while (wings.length < most) {
    let best = null;
    for (const G of grids) {
      const { nu, nv, worth } = G, sums = new Float32Array(nu);
      // Best-valued rectangle in a grid: for every pair of rows, add up the
      // columns between them and find the best run of columns.
      for (let top = 0; top < nv; top++) {
        sums.fill(0);
        for (let bot = top; bot < nv && (bot - top + 1) * cell <= 26; bot++) {
          let run = 0, from = 0;
          for (let i = 0; i < nu; i++) {
            sums[i] += worth[bot * nu + i];
            if (run <= 0) { run = 0; from = i; }
            run += sums[i];
            if (!best || run > best.score) best = { score: run, G, i0: from, i1: i + 1, j0: top, j1: bot + 1 };
          }
        }
      }
    }
    if (!best) break;
    const { G, i0, i1, j0, j1 } = best, w = (i1 - i0) * cell, d = (j1 - j0) * cell;
    if (best.score * cell * cell < (wings.length ? Math.max(18, area * 0.05) : 6) || Math.min(w, d) < 3) break;
    if (best.score / ((i1 - i0) * (j1 - j0)) < WING_WORTH * (wings.length ? 0.7 : 0.4) && wings.length) break;
    const u = G.u0 + (i0 + i1) / 2 * cell, v = G.v0 + (j0 + j1) / 2 * cell;
    const W = wing(u * G.ux - v * G.uz, u * G.uz + v * G.ux, G.ux, G.uz, w / 2, d / 2);
    wings.push(W);
    // Mark it as used in every grid: covering it again is worth almost nothing.
    for (const H of grids) for (let j = 0; j < H.nv; j++) for (let i = 0; i < H.nu; i++) {
      const uu = H.u0 + (i + 0.5) * cell, vv = H.v0 + (j + 0.5) * cell, x = uu * H.ux - vv * H.uz, z = uu * H.uz + vv * H.ux;
      const k = j * H.nu + i;
      if (H.worth[k] > 0.1 && inWing(W, x, z, 0)) H.worth[k] = 0.06;
    }
  }
  return wings;
}
function inWing(w, x, z, pad) {
  const dx = x - w.x, dz = z - w.z;
  return Math.abs(dx * w.ux + dz * w.uz) < w.hu + pad && Math.abs(-dx * w.uz + dz * w.ux) < w.hv + pad;
}
// Height of a wing's snowy roof over (x, z).
function roofAt(w, x, z) {
  const v = Math.abs(-(x - w.x) * w.uz + (z - w.z) * w.ux);
  return w.eave + (w.ridge - w.eave) * Math.max(0, 1 - v / w.hv) + SNOW_DEEP;
}

// ---------- Drawing a wing ----------
// Work in the wing's own directions: u along the ridge, y up, v across.
// simple = the cheaper version seen from far away: no balconies or trusses.
function drawWing(kit, w, look, rand, lodge, simple) {
  kit.m = new THREE.Matrix4().set(w.ux, 0, -w.uz, w.x, 0, 1, 0, 0, w.uz, 0, w.ux, w.z, 0, 0, 0, 1);
  const { hu, hv, eave, ridge, base } = w, slope = (ridge - eave) / hv;
  const shade = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  const floors = Math.max(1, Math.round((eave - w.ground) / STOREY)), storey = (eave - w.ground) / floors;
  const stoneFloors = lodge ? Math.min(2, floors - 1) : 1;

  // One wall: a square per bay and floor, from the eave down to below the snow.
  // P(s, y) gives the point s metres along the wall.
  const wallFace = (len, P, n, gable) => {
    const bays = Math.max(1, Math.round(len / BAY)), step = len / bays;
    const door = gable ? -1 : Math.floor(rand() * bays);
    for (let f = -1; f < floors; f++) {
      const y0 = f < 0 ? base : w.ground + f * storey, y1 = w.ground + (f + 1) * storey;
      const stone = f < stoneFloors, row = stone ? 0 : look.body, tint = stone ? STONE_TINT : look.tint;
      for (let b = 0; b < bays; b++) {
        const s0 = -len / 2 + b * step, s1 = s0 + step, lit = rand() < LIT;
        let k = PIC.plain;
        const edge = b === 0 || b === bays - 1;
        if (f >= 0) {
          const r = rand();
          if (w.glazed && gable && f >= stoneFloors - 1 && !(edge && bays > 3)) k = -1;
          else if (f === 0 && b === door) k = PIC.door;
          else if (lodge ? (b % 3 === 1 && f >= stoneFloors) : (r < 0.22 && f > 0)) k = lit ? PIC.balconyLit : PIC.balcony;
          else if (r < (bays > 2 && edge ? 0.55 : 0.92)) k = (lodge || r > 0.5) ? (lit ? PIC.windowLit : PIC.window) : (lit ? PIC.wideLit : PIC.wide);
        }
        const uv = k < 0 ? pic(3, rand() < 0.7 ? ODD.glassLit : ODD.glass) : f < 0 ? pic(row, PIC.plain, 0, 1, 0, Math.min(1, (y1 - y0) / storey)) : pic(row, k);
        // A little darker towards the ground and up under the eaves.
        const lo = shade(k < 0 ? [1, 1, 1] : tint, f < 0 ? 0.72 : f === 0 ? 0.82 : 0.98), hi = shade(k < 0 ? [1, 1, 1] : tint, f === floors - 1 && !gable ? 0.74 : 1);
        kit.quad(P(s0, y0), P(s1, y0), P(s1, y1), P(s0, y1), [lo, lo, hi, hi], n, uv);
        // Balconies stick out: a floor, a railing and a line of snow.
        if (!simple && (k === PIC.balcony || k === PIC.balconyLit)) {
          const o = 1.15, a = s0 + 0.15, c = s1 - 0.15, y = y0 + 0.12, h = 1.05;
          const Q = (s, yy, out) => { const p = P(s, yy); return [p[0] + n[0] * out, yy, p[2] + n[2] * out]; };
          const R = pic(3, ODD.rail, 0, 1), Re = pic(3, ODD.rail, 0, 0.35), T = [0.8, 0.8, 0.8];
          kit.quad(Q(a, y, o), Q(c, y, o), Q(c, y + h, o), Q(a, y + h, o), T, n, R);
          kit.quad(Q(a, y, 0), Q(a, y, o), Q(a, y + h, o), Q(a, y + h, 0), T, null, Re);
          kit.quad(Q(c, y, o), Q(c, y, 0), Q(c, y + h, 0), Q(c, y + h, o), T, null, Re);
          kit.quad(Q(a, y, 0), Q(c, y, 0), Q(c, y, o), Q(a, y, o), look.trim, [0, -1, 0]);
          kit.quad(Q(a, y + 0.16, o), Q(c, y + 0.16, o), Q(c, y + 0.16, 0), Q(a, y + 0.16, 0), SNOW, [0, 1, 0]);
        }
      }
    }
  };
  wallFace(2 * hu, (s, y) => [s, y, hv], [0, 0, 1], false);
  wallFace(2 * hu, (s, y) => [-s, y, -hv], [0, 0, -1], false);
  wallFace(2 * hv, (s, y) => [hu, y, -s], [1, 0, 0], true);
  // (A cross-gable's inner end is buried in the main roof, so there's nothing to draw there.)
  const ends = w.of ? [1] : [-1, 1];
  if (!w.of) wallFace(2 * hv, (s, y) => [-hu, y, s], [-1, 0, 0], true);

  // Gable ends: the triangle under the roof, with a window or a glass peak, and
  // a timber truss out under the overhang.
  for (const e of ends) {
    const tint = w.glazed ? [1, 1, 1] : look.tint, row = w.glazed ? 3 : look.body, p = w.glazed ? ODD.glassLit : PIC.plain;
    const uv = pic(row, p), x = e * hu;
    kit.tri([x, eave, e * hv], [x, eave, -e * hv], [x, ridge, 0], tint, [e, 0, 0], [uv[0], uv[1], [(uv[2][0] + uv[3][0]) / 2, uv[2][1]]]);
    if (!w.glazed && ridge - eave > 2.4) {
      const s = Math.min(1.1, hv * 0.28), y = eave + 0.25, h = Math.min(1.7, (ridge - eave) * 0.45), X = x + e * 0.03;
      kit.quad([X, y, e * s], [X, y, -e * s], [X, y + h, -e * s], [X, y + h, e * s], tint, [e, 0, 0], pic(look.body, rand() < 0.5 ? PIC.wideLit : PIC.wide));
    }
    if (simple) continue;
    const X = e * (hu + GABLE_OUT - 0.35), t = lodge ? 0.34 : 0.24, yb = eave + (ridge - eave) * 0.34, zb = hv * 0.66;
    kit.beam([X, yb, -zb], [X, yb, zb], t, look.trim, t, true);
    kit.beam([X, yb - 0.5, 0], [X, ridge - 0.1, 0], t, look.trim, t, true);
    if (hv > 3.4) for (const s of [-1, 1]) kit.beam([X, yb, s * zb * 0.12], [X, eave + (ridge - eave) * 0.66, s * hv * 0.34], t * 0.8, look.trim, t * 0.8, true);
  }

  roof(kit, w.of ? hu : hu + GABLE_OUT, hu + GABLE_OUT, hv, eave, slope, look.trim, ends, simple);
}

// A pitched roof: dark timber slab with a thick, soft-edged blanket of snow.
// It's one cross-section (the outline you'd see end-on) stretched along the ridge,
// from La metres behind the middle to Lb metres in front of it.
function roof(kit, La, Lb, hv, eave, slope, trim, ends, simple) {
  const k = 1 / Math.hypot(1, slope), out = hv + EAVE_OUT, D = SNOW_DEEP / k;
  const yAt = z => eave + (hv - Math.abs(z)) * slope;     // top of the walls, carried on up and out
  // Snow, from the eave on one side up over the ridge and down the other.
  const side = simple ? [[out + 0.05, 0.06], [out - 0.1, D * 0.95], [0, D]] : [[out + 0.02, 0.06], [out + 0.10, D * 0.55], [out - 0.12, D * 0.95], [out - 0.6, D * 1.05], [0.5, D * 1.06], [0, D * 0.98 - slope * 0.12]];
  const line = [...side.map(([z, d]) => [z, yAt(Math.min(z, out)) + d]), ...side.slice(0, -1).reverse().map(([z, d]) => [-z, yAt(Math.min(z, out)) + d])];
  const nrm = line.map((p, i) => {
    const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], dz = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dz, dy);
    return [0, -dz / l, dy / l];
  });
  const Ea = La + 0.08, Eb = Lb + 0.08;
  for (let i = 1; i < line.length; i++) {
    const [z0, y0] = line[i - 1], [z1, y1] = line[i];
    kit.quad([-Ea, y0, z0], [Eb, y0, z0], [Eb, y1, z1], [-Ea, y1, z1], SNOW, [nrm[i - 1], nrm[i - 1], nrm[i], nrm[i]]);
  }
  // Ends of the snow, then the slab underneath: soffit, fascia and barge boards.
  const t = 0.30, mid = yAt(0);
  for (const e of ends) {
    const X = e > 0 ? Lb : -La, XS = e > 0 ? Eb : -Ea;
    for (let i = 1; i < line.length; i++) {
      const [z0, y0] = line[i - 1], [z1, y1] = line[i], low = z => yAt(Math.min(out, Math.abs(z))) + 0.02;
      const a = [XS, low(z0), z0], b = [XS, low(z1), z1], c = [XS, y1, z1], d = [XS, y0, z0];
      if (e > 0) kit.quad(a, b, c, d, SNOW, [1, 0, 0]); else kit.quad(b, a, d, c, SNOW, [-1, 0, 0]);
    }
    for (const s of [-1, 1]) {
      const A = [X, yAt(out) + 0.05, s * out], B = [X, mid + 0.05, 0], A0 = [X, yAt(out) - t, s * out], B0 = [X, mid - t, 0];
      if (e * s > 0) kit.quad(A0, B0, B, A, trim, [e, 0, 0]); else kit.quad(B0, A0, A, B, trim, [e, 0, 0]);
    }
  }
  for (const s of [-1, 1]) {
    const a = [-La, yAt(out) - t, s * out], b = [Lb, yAt(out) - t, s * out], c = [Lb, mid - t, 0], d = [-La, mid - t, 0];
    const under = [trim[0] * 1.5, trim[1] * 1.5, trim[2] * 1.5];
    if (!simple) { if (s > 0) kit.quad(d, c, b, a, under); else kit.quad(a, b, c, d, under); }
    const e = [-La, yAt(out) + 0.07, s * out], f = [Lb, yAt(out) + 0.07, s * out];
    if (s > 0) kit.quad(a, b, f, e, trim, [0, 0, 1]); else kit.quad(b, a, e, f, trim, [0, 0, -1]);
  }
}

function chimney(kit, w, u, v, look) {
  kit.m = new THREE.Matrix4().set(w.ux, 0, -w.uz, w.x, 0, 1, 0, 0, w.uz, 0, w.ux, w.z, 0, 0, 0, 1);
  const top = w.ridge + 1.5, low = w.eave, s = 0.62;
  const uv = pic(0, PIC.plain, 0, 0.5, 0, 1);
  const c = [[-s, s], [s, s], [s, -s], [-s, -s]];
  for (let i = 0; i < 4; i++) {
    const [a, b] = c[i], [d, e] = c[(i + 1) % 4];
    kit.quad([u + a, low, v + b], [u + d, low, v + e], [u + d, top, v + e], [u + a, top, v + b], STONE_TINT, null, uv);
  }
  kit.box(u, top + 0.08, v, 1.55, 0.16, 1.55, look.trim, { top: SNOW });
  kit.box(u, top + 0.30, v, 1.25, 0.3, 1.25, SNOW, { skip: 'd' });
  kit.tube([[u, top + 0.3, v], [u, top + 0.95, v]], 0.17, FLUE, 6);
}

// ---------- The Roundhouse ----------
// The big day lodge at 1,820 m by the top of the Village gondola. The map only
// has a rough square for it, so its shape is laid out by hand inside that square:
// a tall glass-fronted hall, long dining wings either side, and room left in the
// corner where the Peak 2 Peak station stands. Each line: across, along (metres
// from the square's first corner), half-length and half-width, ridge turned?, floors.
const ROUNDHOUSE = [
  { u: 25, v: 31, hu: 16, hv: 9.5, turn: true, floors: 3.2, glazed: true },    // great hall
  { u: 25.5, v: 33, hu: 24, hv: 7.5, turn: false, floors: 2.3 },               // long wing across it
  { u: 6.8, v: 24, hu: 21, hv: 6.3, turn: true, floors: 2, glazed: true },     // west dining hall
  { u: 44, v: 31, hu: 14.5, hv: 5.6, turn: true, floors: 2, glazed: true },    // east wing
];

// ---------- Put it all together ----------
export function buildBuildings(terrain, scene) {
  const list = terrain.meta.buildings || [];
  const rand = rng(11);
  // Lifts run between the houses: leave their lines and stations clear.
  const lines = [];
  for (const L of terrain.meta.lifts || []) for (let i = 1; i < L.stations.length; i++) lines.push([L.stations[i - 1], L.stations[i]]);

  const hits = [], groups = new Map();
  for (const b of list) {
    const pts = b.points;
    // Buildings sit on levelled ground.
    const n = pts.length, cx = pts.reduce((a, p) => a + p[0], 0) / n, cz = pts.reduce((a, p) => a + p[1], 0) / n;
    const far = Math.max(...pts.map(p => Math.hypot(p[0] - cx, p[1] - cz)));
    terrain.calm(cx, cz, far + 8);
    const tall = heightFor(b.area, rand), lodge = b.area >= 1200;
    const looks = b.area >= 700 ? LODGE_LOOKS : LOOKS, look = looks[Math.floor(rand() * looks.length)];

    let wings;
    if (/Roundhouse/.test(b.name || '')) {
      const [a, q, , d] = pts, lu = Math.hypot(q[0] - a[0], q[1] - a[1]), lv = Math.hypot(d[0] - a[0], d[1] - a[1]);
      const ux = (q[0] - a[0]) / lu, uz = (q[1] - a[1]) / lu, vx = (d[0] - a[0]) / lv, vz = (d[1] - a[1]) / lv;
      wings = ROUNDHOUSE.map(r => ({ ...wing(a[0] + ux * r.u + vx * r.v, a[1] + uz * r.u + vz * r.v, r.turn ? vx : ux, r.turn ? vz : uz, r.hu, r.hv), floors: r.floors, glazed: r.glazed, pitch: 0.62 }));
    } else {
      const near = lines.filter(([p, q]) => distToSegment(cx, cz, p, q) < far + LIFT_GAP);
      const blocked = (x, z) => near.some(([p, q]) => distToSegment(x, z, p, q) < LIFT_GAP || Math.hypot(x - p.x, z - p.z) < 13 || Math.hypot(x - q.x, z - q.z) < 13);
      wings = findWings(pts, b.area, blocked);
      // Longer wings get a cross-gable or two: a short roof at right angles,
      // stepping out from the wall. It breaks up a long facade.
      for (const w of wings.slice()) {
        const count = w.hu < 6.5 || w.hv < 4 ? 0 : Math.max(1, Math.round(w.hu * 2 / 19)), room = 2 * w.hu / Math.max(1, count);
        for (let i = 0; i < count; i++) {
          const half = Math.min(room * 0.3, w.hv * 0.8, 5.2), s = count > 1 || rand() < 0.5 ? 1 : -1;
          const at = -w.hu + (i + 0.5) * room, deep = (w.hv + STEP_OUT) / 2;
          for (const side of lodge ? [-1, 1] : [s]) {
            const du = at, dv = side * (w.hv + STEP_OUT - deep), x = w.x + w.ux * du - w.uz * dv, z = w.z + w.uz * du + w.ux * dv;
            // Skip it if its front would reach out over a lift line.
            const front = [-1, 0, 1].map(e => [x - w.uz * side * deep + w.ux * half * e, z + w.ux * side * deep + w.uz * half * e]);
            if (front.some(q => blocked(...q))) continue;
            wings.push({ x, z, ux: -w.uz * side, uz: w.ux * side, hu: deep, hv: half, of: w, glazed: lodge && i % 2 === 0 });
          }
        }
      }
    }
    if (!wings.length) continue;
    const main = wings[0];
    for (const w of wings) {
      const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1], [0, 0]].map(([a, c]) => terrain.terrainHeight(w.x + w.ux * w.hu * a - w.uz * w.hv * c, w.z + w.uz * w.hu * a + w.ux * w.hv * c));
      w.base = Math.min(...corners) - 1.5;
      w.ground = corners.reduce((a, c) => a + c, 0) / 5 - 0.2;
      if (w.of) {
        // A cross-gable shares its parent's walls and tops out just below its ridge.
        const o = w.of, pitch = (o.ridge - o.eave) / o.hv;
        w.ground = Math.min(w.ground, o.ground);
        w.eave = o.eave + (lodge ? 0.5 : 0.15);
        w.ridge = Math.min(o.ridge - 0.35, w.eave + w.hv * Math.max(0.85, pitch));
        continue;
      }
      // Side wings step down a floor or so from the main one.
      const drop = w === main || w.floors ? 0 : lodge ? STOREY * (0.4 + (wings.indexOf(w) % 3) * 0.45) : STOREY * 0.45;
      const eaveUp = w.floors ? w.floors * STOREY : Math.max(STOREY * 1.5, tall - (lodge ? 2.6 : 2.2) - drop);
      w.eave = w.ground + eaveUp;
      w.ridge = w.eave + Math.min(lodge || b.area > 1200 ? 6.8 : 5.2, w.hv * (w.pitch || (lodge ? 0.62 : 0.78)));
    }

    // Draw it, into the pile for this part of the mountain.
    const key = `${Math.floor(cx / 700)},${Math.floor(cz / 700)}`;
    if (!groups.has(key)) { const pile = [new Kit(), new Kit()]; for (const k of pile) k.white = WHITE; groups.set(key, pile); }
    const [kit, distant] = groups.get(key);
    for (const w of wings) {
      const seed = Math.floor(rand() * 1e9);          // same windows in both versions
      drawWing(kit, w, look, rng(seed), lodge, false);
      drawWing(distant, w, look, rng(seed), lodge, true);
    }
    const stacks = lodge ? 2 : main.hu > 5 && rand() < 0.75 ? 1 : 0;
    for (let i = 0; i < stacks; i++) chimney(kit, wings[i % wings.length].of ? main : wings[i % wings.length], (i % 2 ? -0.62 : 0.55) * main.hu, (rand() < 0.5 ? -1 : 1) * main.hv * 0.35, look);

    // For bumping into: the wings, and a circle around everything for a quick first check.
    let r = far, top = 0;
    for (const w of wings) {
      r = Math.max(r, Math.hypot(w.x - cx, w.z - cz) + Math.hypot(w.hu, w.hv));
      top = Math.max(top, w.ridge + SNOW_DEEP);
    }
    hits.push({ pts, cx, cz, r, top, wings, name: b.name || '' });
  }
  if (!hits.length) return { list: [], hit: () => null, clear: () => true };

  const sheet = pictureSheet();
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true, map: sheet.day, emissive: 0xffffff, emissiveMap: sheet.night, emissiveIntensity: 0.55 });
  // Each part of the mountain has a full version and a simple one for far away.
  for (const [kit, distant] of groups.values()) {
    const lod = new THREE.LOD(), full = new THREE.Mesh(kit.geometry({ uv: true }), mat), ball = full.geometry.boundingSphere;
    lod.position.copy(ball.center);
    full.position.copy(ball.center).negate();
    const plain = new THREE.Mesh(distant.geometry({ uv: true }), mat);
    plain.position.copy(full.position);
    lod.addLevel(full, 0); lod.addLevel(plain, ball.radius + SIMPLE_BEYOND);
    scene.add(lod);
  }

  return {
    list: hits,
    // The building at this point, if any: inside a wing's walls (plus `pad` metres
    // around them) and below its roof.
    hit(x, z, y, pad = 0.6) {
      for (const h of hits) {
        if ((x - h.cx) ** 2 + (z - h.cz) ** 2 > (h.r + pad) ** 2 || y > h.top) continue;
        for (const w of h.wings) if (inWing(w, x, z, pad) && y < roofAt(w, x, z)) return h;
      }
      return null;
    },
    // Is a spot clear of buildings (used to keep trees out of houses)?
    clear(x, z, pad = 4) {
      for (const h of hits) {
        if ((x - h.cx) ** 2 + (z - h.cz) ** 2 < (h.r + pad) ** 2) return false;
      }
      return true;
    },
  };
}
