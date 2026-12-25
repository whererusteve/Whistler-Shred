// The forest, from the satellite forest map.
//
// A whole mountain of trees is far too many to draw, so 3D trees exist only
// within NEAR metres of the rider; further away the forest is painted on the
// ground. Tree positions come from a fixed pattern (a hash of each spot), so
// the same tree is always in the same place, and collisions match what you see.
//
// How the trees are made to look real without melting your phone:
//  - Every tree is drawn in one of four versions, picked by how far away it is:
//    rich (single boughs with needles and snow pillows), medium, simple and far.
//    There are only ever a few dozen rich ones, so the rest can be very cheap.
//  - The versions are built from the same list of boughs, and as you ride away
//    the detailed boughs slide into the shape of the simpler ones. By the time
//    the swap happens the two look alike, so you don't see it.
//  - Needles aren't modelled. A picture of a bough is drawn once at start-up
//    (see boughPicture) and laid over each bough, with the gaps cut out.
//  - There are five kinds of tree (see KINDS). Height above sea level decides
//    which kinds grow where and how much snow they carry.
import * as THREE from '../vendor/three.module.min.js';
import { QUALITY, LOW, SUN } from './gfx.js';

const SPACING = 7.5;     // metres between possible tree spots
const BLOCK = 10;        // tree spots per block side (blocks are 75 m squares)
const NEAR = 450;        // draw 3D trees this far around the rider
const MAX_TREES = QUALITY.maxTrees;
// Coast Mountain firs and hemlocks are tall and narrow: 16-33 m here.
// TALL is how much taller than wide they are stretched, compared with a plain cone.
export const TALL = 2.2;

// ---------- Numbers to play with ----------
// Rich trees are drawn closer than RANGE[0] metres, medium ones up to RANGE[1],
// simple ones up to RANGE[2], and the far kind from there on.
const RANGE = LOW ? [26, 60, 130] : [40, 85, 190];
const REFRESH = 6;                       // metres ridden before the near trees are sorted again
const SHADOW_DETAIL = LOW ? 30 : 60;     // trees this close cast shadows with single boughs in them
const PEEK = 1.2;                        // metres: size of the gap that opens in a tree between you and the camera
const WIND = 1.0;                        // 0 = dead calm, 1 = light breeze, 3 = stormy
const WIND_TO = 0.6;                     // which way the treeline wind has bent the trees, in radians
const TREELINE = 1720;                   // metres above the sea where windblown spires take over
// How much snow the boughs hold at different heights above the sea: [metres, 0 to 1].
const SNOW_LOAD = [[700, 0.36], [1100, 0.52], [1500, 0.70], [1800, 0.92], [2000, 1.0]];

// Sizes are in metres for a tree of scale 1 (real ones are 0.7 to 1.4 times this).
//   height, radius  overall size;  bare: height of the lowest boughs
//   gap             metres between layers of boughs, at the bottom and at the top
//   perLayer        boughs in each layer, at the bottom and at the top
//   rise, droop     how a bough leaves the trunk, and how hard it bends down
//   wide            bough width compared with its length
//   point           how the tree narrows: 1 = straight cone, smaller = column with a pointed top
//   snow, green     more or less snow / lighter or darker needles than usual
const KINDS = {
  fir:     { seed: 11, height: 23.5, radius: 2.5, bare: 1.9, gap: [0.95, 0.44], perLayer: [6, 4], rise: 0.12, droop: 1.02, wide: 0.40, point: 0.62, snow: 0.05, green: 1.0 },
  hemlock: { seed: 23, height: 22.5, radius: 2.9, bare: 2.6, gap: [1.05, 0.5], perLayer: [6, 4], rise: 0.30, droop: 1.25, wide: 0.38, point: 0.78, snow: -0.08, green: 1.25 },
  spire:   { seed: 37, height: 14.5, radius: 1.4, bare: 0.8, gap: [0.66, 0.36], perLayer: [6, 4], rise: 0.05, droop: 1.05, wide: 0.52, point: 0.5, snow: 0.12, green: 0.8, flag: 0.45 },
  young:   { seed: 41, height: 8.0, radius: 1.55, bare: 0.45, gap: [0.62, 0.34], perLayer: [6, 4], rise: 0.12, droop: 0.85, wide: 0.44, point: 0.85, snow: 0.0, green: 1.2 },
  snag:    { seed: 53, height: 15.0, radius: 1.0, bare: 3.0, dead: true, snow: 0, green: 1.0 },
};
const NAMES = Object.keys(KINDS);

// ---------- Fixed "random" numbers ----------
function hash(i, j, k) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// The same idea, stirred more thoroughly. Used for how a tree looks (its kind,
// colour, lean), so looks have no link to where trees stand.
function hashLook(i, j, k) {
  let h = Math.imul(i, 374761393) + Math.imul(j, 668265263) + Math.imul(k, 1440662683) | 0;
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  h = Math.imul(h ^ (h >>> 13), 3266489917);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
// A repeatable stream of random numbers, for building the tree shapes.
function dice(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp01 = v => Math.max(0, Math.min(1, v));
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a, b, t) => a + (b - a) * t;

// ---------- The bough picture ----------
// Two boughs seen from above, one per half of the picture, trunk end on the
// left. Each colour channel stores something different:
//   red   = where snow settles first (compared with a tree's snow load)
//   green = how light or dark the needles are
//   blue  = small lumps in the snow
//   alpha = where there is any bough at all (the rest is cut away)
const PIC_W = 512, PIC_H = 256;          // size of one bough, in pixels
function boughPicture() {
  const W = PIC_W, H = PIC_H * 2, rnd = dice(77);
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  g.lineCap = 'round';
  // Half-width of the bough along its length: widest a third of the way out.
  const outline = u => Math.pow(clamp01(u / 0.34), 0.6) * Math.pow(clamp01((1 - u) / 0.62), 0.75);
  const twig = (x, y, ang, len, big) => {
    // A twig is a thin line with needles brushed forward on both sides.
    const cx = Math.cos(ang), cy = Math.sin(ang);
    const step = 2.6;
    for (let d = 0; d < len; d += step) {
      const px = x + cx * d, py = y + cy * d, k = 1 - d / len;
      for (const side of [-1, 1]) {
        const a = ang + side * (0.62 + rnd() * 0.45), l = (big ? 12 : 9) * (0.65 + 0.35 * k) * (0.75 + rnd() * 0.5);
        const v = Math.round(70 + rnd() * 120 + (1 - k) * 50);
        g.strokeStyle = `rgb(${v},${v},${v})`;
        g.lineWidth = 1.5 + rnd() * 0.9;
        g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l); g.stroke();
      }
    }
    g.strokeStyle = 'rgb(28,28,28)'; g.lineWidth = big ? 3 : 1.6;
    g.beginPath(); g.moveTo(x, y); g.lineTo(x + cx * len, y + cy * len); g.stroke();
  };
  for (let row = 0; row < 2; row++) {
    const mid = PIC_H * (row + 0.5), bend = row ? 10 : -8;
    const spineY = u => mid + Math.sin(u * 3.1) * bend;
    // Side twigs from the tip back to the trunk, so nearer ones lie on top.
    const gap = row ? 15 : 12;
    for (let x = W * 0.94; x > 6; x -= gap * (0.75 + rnd() * 0.5)) {
      for (const side of [-1, 1]) {
        const u = x / W;
        const reach = outline(u) * PIC_H * 0.47 * (0.72 + rnd() * 0.33);
        if (reach < 5) continue;
        const ang = side * (0.85 + rnd() * 0.25 - u * 0.25);
        const len = Math.min(reach / Math.abs(Math.sin(ang)), (W - 8 - x) / Math.cos(ang));
        twig(x, spineY(u), ang, len, false);
        // Longer twigs fork once.
        if (len > 45) twig(x + Math.cos(ang) * len * 0.45, spineY(u) + Math.sin(ang) * len * 0.45, ang - side * 0.55, len * 0.42, false);
      }
    }
    twig(2, mid, 0, W * 0.96, true);
  }
  const ink = g.getImageData(0, 0, W, H).data;
  // Smooth random lumps, for snow.
  const lattice = Array.from({ length: 4096 }, () => rnd());
  const lumps = (x, y, size) => {
    const gx = x / size, gy = y / size, i = Math.floor(gx), j = Math.floor(gy);
    const fx = smooth(0, 1, gx - i), fy = smooth(0, 1, gy - j);
    const at = (a, b) => lattice[((b & 63) * 64 + (a & 63))];
    return lerp(lerp(at(i, j), at(i + 1, j), fx), lerp(at(i, j + 1), at(i + 1, j + 1), fx), fy);
  };
  const out = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) {
    const row = y < PIC_H ? 0 : 1, v = ((y - row * PIC_H) / PIC_H - 0.5) * 2;
    for (let x = 0; x < W; x++) {
      const k = (y * W + x) * 4, u = x / W;
      // Snow piles up along the middle and thins out towards the needle tips.
      const inside = 1 - Math.abs(v) / Math.max(0.05, outline(u) * 0.94);
      const big = lumps(x + 7, y + 13, 46), small = lumps(x, y, 15), fine = lumps(x, y, 5);
      const pile = smooth(-0.05, 0.75, inside) * 0.62 + (big - 0.5) * 0.55 + (small - 0.5) * 0.35 + (fine - 0.5) * 0.12 + 0.22;
      const a = ink[k + 3];
      out[k] = clamp01(pile) * 255;
      out[k + 1] = a > 20 ? ink[k] : 105;
      out[k + 2] = clamp01(0.5 + (small - 0.5) * 0.7 + (fine - 0.5) * 0.6) * 255;
      out[k + 3] = a;
    }
  }
  const t = new THREE.DataTexture(out, W, H, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true; t.anisotropy = LOW ? 2 : 4;
  t.needsUpdate = true;
  return t;
}

// ---------- Tree shapes ----------
// Collects triangles. Each point has:
//   position, normal
//   slide  where this point sits in the next simpler version of the tree
//   leaf   [0 at the trunk to 1 at the tip, -1 to 1 across, the bough's own random number, which PART it is]
//   pic    where to look in the bough picture
const PART = { bough: 0, wood: 1, pillow: 2, core: 3, drift: 4 };
class Shape {
  constructor() { this.pos = []; this.nor = []; this.slide = []; this.leaf = []; this.pic = []; this.idx = []; }
  point(p, n, leaf, pic, slide = p) {
    const l = Math.hypot(n[0], n[1], n[2]) || 1;
    this.pos.push(...p); this.nor.push(n[0] / l, n[1] / l, n[2] / l);
    this.slide.push(...slide); this.leaf.push(...leaf); this.pic.push(...pic);
    return this.pos.length / 3 - 1;
  }
  tri(...v) { this.idx.push(...v); }
  geometry() {
    const g = new THREE.BufferGeometry(), f = (name, a, n) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
    f('position', this.pos, 3); f('normal', this.nor, 3); f('slide', this.slide, 3); f('leaf', this.leaf, 4); f('pic', this.pic, 2);
    g.setIndex(this.idx);
    return g;
  }
}

// Every bough of one kind of tree: where it leaves the trunk, which way it
// points and how long it is. All versions of the tree are built from this list.
function boughList(K) {
  const rnd = dice(K.seed), list = [];
  const top = K.height * 0.965;
  let y = K.bare, turn = rnd() * 6, layer = 0;
  while (y < top) {
    const f = (y - K.bare) / (top - K.bare);           // 0 = lowest layer, 1 = top
    const reach = K.radius * Math.pow(1 - f, K.point) * (0.86 + 0.14 * smooth(0, 0.12, f)) + 0.12;
    const count = Math.round(lerp(K.perLayer[0], K.perLayer[1], f) + (rnd() - 0.5));
    turn += 0.6 + rnd() * 0.5;
    for (let k = 0; k < count; k++) {
      const az = turn + (k + (rnd() - 0.5) * 0.55) / count * Math.PI * 2;
      let len = reach * (0.78 + rnd() * 0.42);
      // Treeline trees lose the boughs on the windward side ("flagging").
      if (K.flag) len *= 1 - K.flag * (0.5 - 0.5 * Math.cos(az)) * (1 - f * 0.5);
      list.push({
        y: y + (rnd() - 0.5) * K.gap[0] * 0.6, az, len: Math.max(0.16, len),
        half: Math.max(0.14, len * K.wide * (0.9 + rnd() * 0.3) * (1 + f * 0.5)),   // stubbier near the top
        rise: K.rise + (rnd() - 0.5) * 0.2,
        droop: K.droop * (0.75 + rnd() * 0.5) * (1 - f * 0.2),
        twist: (rnd() - 0.5) * 0.35, id: rnd(), row: rnd() < 0.5 ? 0 : 1, flip: rnd() < 0.5 ? -1 : 1, f,
        keep: (k + layer) % 2 === 0,                  // is it still there in the simple version?
      });
    }
    y += lerp(K.gap[0], K.gap[1], f) * (0.85 + rnd() * 0.3);
    layer++;
  }
  return list;
}

// The point t of the way along a bough (0 = trunk, 1 = tip) and v across it (-1 to 1).
function onBough(b, t, v) {
  const r = b.len * t * (1 - 0.12 * b.droop * t);
  const y = b.y + b.len * (b.rise * t - b.droop * t * t + 0.16 * t * t * t) - b.half * (0.42 * v * v + b.twist * v);
  const s = v * b.half, c = Math.cos(b.az), n = Math.sin(b.az);
  return [c * r - n * s, y, n * r + c * s];
}
// Which way that point faces. This mixes the bough's own facing with "away from
// the trunk", so the whole tree is lit like one soft shape instead of loose cards.
function facing(b, t, v) {
  const slope = b.rise - 2 * b.droop * t, c = Math.cos(b.az), n = Math.sin(b.az);
  const out = -slope * 0.55 + 0.5, side = v * 0.55, up = 0.75;
  return [c * out - n * side, up, n * out + c * side];
}
const picAt = (b, t, v) => [lerp(0.01, 0.985, t), (b.row + 0.5 + 0.5 * v * b.flip * 0.98) / 2];
const mix3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

// The medium version of a bough is a folded kite: trunk, two sides, middle, tip.
const KITE = { side: 0.42, wide: 0.82, mid: 0.5 };
const EDGE = 0.95 / KITE.wide;    // the kite's corners show the picture's needle tips
function onKite(b, t, v) {
  const root = onBough(b, 0, 0), tip = onBough(b, 1, 0);
  if (v === 0) {
    const m = onBough(b, KITE.mid, 0);
    return t < KITE.mid ? mix3(root, m, t / KITE.mid) : mix3(m, tip, (t - KITE.mid) / (1 - KITE.mid));
  }
  const s = onBough(b, KITE.side, Math.sign(v) * KITE.wide);
  const edge = t < KITE.side ? mix3(root, s, t / KITE.side) : mix3(s, tip, (t - KITE.side) / (1 - KITE.side));
  return mix3(onKite(b, t, 0), edge, Math.abs(v));
}
// In the simple version every other bough is gone and the rest are wider, flat folds.
const WIDER = 1.6;
function onFold(b, t, v) {
  if (!v) return mix3(onBough(b, 0, 0), onBough(b, 1, 0), t);
  return onBough({ ...b, half: b.half * WIDER }, KITE.side, Math.sign(v) * KITE.wide);
}

// The three ways of drawing a bough: rich, medium and simple.
function richBough(S, b) {
  const rows = b.len > 0.9 ? [[0, 0.35], [0.3, 1], [0.66, 0.95], [1, 0.3]] : [[0, 0.5], [0.45, 1], [1, 0.3]];
  // Lay a strip along the bough, `across` points wide. A snow pillow is the same
  // strip a bit narrower and puffed up in the middle, its edges tucked into the needles.
  const strip = (across, narrow, puff, part) => {
    let last = null;
    for (const [t, w] of rows) {
      const middle = onBough(b, t, 0), now = [];
      for (let k = 0; k < across; k++) {
        const c = k / (across - 1) * 2 - 1, v = c * w * narrow;      // c: -1 = left edge, 1 = right edge
        const p = c ? mix3(middle, onBough(b, t, Math.sign(c) * w), Math.abs(c) * narrow) : middle.slice();
        if (puff) p[1] += puff * (1.05 * (1 - Math.abs(c) ** 1.6) - 0.05) * Math.pow(Math.sin(Math.PI * (0.05 + t * 0.87)), 0.7);
        const slide = c ? mix3(onKite(b, t, 0), onKite(b, t, Math.sign(c)), Math.abs(c)) : onKite(b, t, 0);
        now.push(S.point(p, facing(b, t, puff ? c * 1.5 : v), [t, v, b.id, part], picAt(b, t, v), slide));
      }
      if (last) for (let k = 0; k < across - 1; k++) S.tri(last[k], last[k + 1], now[k], last[k + 1], now[k + 1], now[k]);
      last = now;
    }
  };
  strip(3, 1, 0, PART.bough);
  if (b.len > 0.8) strip(5, 0.78, 0.07 + 0.08 * b.len, PART.pillow);
}
function mediumBough(S, b) {
  // Boughs that the simple version leaves out slide back into the trunk.
  const at = (t, v) => S.point(onBough(b, t, v), facing(b, t, v), [t, v, b.id, PART.bough], picAt(b, t, v * EDGE),
    b.keep ? onFold(b, t, v) : onBough(b, 0, 0));
  const root = at(0, 0), l = at(KITE.side, -KITE.wide), r = at(KITE.side, KITE.wide), m = at(KITE.mid, 0), tip = at(1, 0);
  S.tri(root, m, l, l, m, tip, root, r, m, r, tip, m);
}
function simpleBough(S, b) {
  const at = (t, v) => S.point(v ? onFold(b, t, v) : onBough(b, t, 0), facing(b, t, v), [t, v, b.id, PART.bough], picAt(b, t, v * EDGE));
  const root = at(0, 0), l = at(KITE.side, -KITE.wide), r = at(KITE.side, KITE.wide), tip = at(1, 0);
  S.tri(root, tip, l, root, r, tip);
}

// A tapering tube: the trunk, and the dark shaded mass of twigs around it.
function tube(S, rings, sides, part, jag = 0) {
  let last = null;
  for (const [y, r, dx = 0, dz = 0] of rings) {
    const now = [];
    for (let k = 0; k <= sides; k++) {
      const a = (k % sides) / sides * Math.PI * 2, c = Math.cos(a), n = Math.sin(a);
      const w = r * (jag && k % 2 ? 1 - jag : 1);
      now.push(S.point([c * w + dx, y, n * w + dz], [c, 0.15, n], [part === PART.wood ? 0.5 : 0.1, 0, 0.5, part], [y * 0.21, k / sides * (part === PART.wood ? 1.5 : 1)]));
    }
    if (last) for (let k = 0; k < sides; k++) S.tri(last[k], now[k], now[k + 1], last[k], now[k + 1], last[k + 1]);
    last = now;
  }
}

// One kind of tree in one version (0 = rich, 1 = medium, 2 = simple).
function treeShape(K, level) {
  const S = new Shape();
  const sides = [8, 6, 5][level];
  if (K.dead) return deadTree(S, K, sides, level).geometry();
  const boughs = boughList(K);
  for (const b of boughs) {
    if (level === 0) richBough(S, b);
    else if (level === 1) mediumBough(S, b);
    else if (b.keep) simpleBough(S, b);
  }
  const H = K.height, r = K.radius;
  tube(S, [[-1.2, 0.3 * r / 2.35 + 0.05], [K.bare + 1.5, 0.2 * r / 2.35 + 0.03]], sides, PART.wood);
  // The shaded inside, so you can't see daylight straight through the crown.
  const fat = f => r * 0.27 * Math.pow(1 - f, K.point);
  const rings = (level === 0 ? [0, 0.04, 0.3, 0.6, 0.85] : [0, 0.05, 0.5, 0.85])
    .map((f, i) => [lerp(K.bare + 0.35, H * 0.96, f), i ? fat(f) : 0.12]);
  rings.push([H, 0.015]);
  tube(S, rings, sides, PART.core, level === 0 ? 0.4 : 0);
  if (level === 0) drift(S, K);
  return S.geometry();
}

// A dead grey trunk with a few broken stubs of branches.
function deadTree(S, K, sides, level) {
  const rnd = dice(K.seed), H = K.height;
  tube(S, [[-1.2, 0.36], [2, 0.27], [H * 0.5, 0.19, 0.12, 0.05], [H * 0.93, 0.09, 0.05, 0.2], [H, 0.02, 0.1, 0.24]], sides, PART.wood);
  const n = [26, 16, 7][level];
  for (let i = 0; i < n; i++) {
    const f = Math.pow((i + rnd()) / n, 0.8), y = lerp(K.bare, H * 0.95, f), a = i * 2.4 + rnd(), len = K.radius * (1.1 - f * 0.7) * (0.3 + rnd() * 0.9);
    const c = Math.cos(a), s = Math.sin(a), w = 0.05, leaf = [0.5, 0, rnd(), PART.wood];
    const p = [S.point([-s * w, y, c * w], [c, 0.6, s], leaf, [0, 0.1]), S.point([s * w, y, -c * w], [c, 0.6, s], leaf, [0, 0.4]),
      S.point([c * len, y - len * (0.1 + rnd() * 0.4), s * len], [c, 0.6, s], leaf, [0.5, 0.2]), S.point([0, y - w * 1.6, 0], [c, -0.4, s], leaf, [0, 0.7])];
    S.tri(p[0], p[2], p[1], p[1], p[2], p[3], p[3], p[2], p[0]);
  }
  if (level === 0) drift(S, K);
  return S;
}

// Snow drifted up against the trunk. It is tipped to match the slope as it's drawn.
function drift(S, K) {
  const rnd = dice(K.seed + 5), sides = 9, r = 0.45 + K.radius * 0.24;
  // Each ring: how far out (1 = r), how high (the ground is at 0.3), how much it tips outwards.
  const rings = [[0.2, 0.62, 0.05], [0.6, 0.48, 0.25], [1.0, 0.16, 0.3], [1.45, -0.5, 0.2]].map(([k, y, tip]) => {
    const ring = [];
    for (let s = 0; s < sides; s++) {
      const a = s / sides * Math.PI * 2, w = r * k * (0.9 + rnd() * 0.25);
      ring.push(S.point([Math.cos(a) * w, y, Math.sin(a) * w], [Math.cos(a) * tip, 1, Math.sin(a) * tip], [k, 0, 0.5, PART.drift], [0, 0]));
    }
    return ring;
  });
  for (let i = 0; i < rings.length - 1; i++) for (let s = 0; s < sides; s++) {
    const n = (s + 1) % sides;
    S.tri(rings[i][s], rings[i][n], rings[i + 1][s], rings[i][n], rings[i + 1][n], rings[i + 1][s]);
  }
}

// The far tree: a stack of ragged stars, each point standing in for a bough.
// One shape serves every kind, stretched to the right height and width.
function farShape() {
  const S = new Shape(), rnd = dice(5), H = KINDS.fir.height, R = KINDS.fir.radius;
  const TIERS = LOW ? 5 : 6, ARMS = 4;
  for (let i = 0; i < TIERS; i++) {
    const f = i / TIERS, y = lerp(KINDS.fir.bare, H * 0.9, Math.pow(f, 0.92)), next = lerp(KINDS.fir.bare, H * 0.9, Math.pow((i + 1) / TIERS, 0.92));
    const r = R * 0.94 * Math.pow(1 - f * 0.95, 0.65), top = i === TIERS - 1 ? H : next + (next - y) * 0.62;
    const id = rnd(), row = i % 2, turn = i * 0.62 + 0.2;
    const apex = S.point([0, top, 0], [0, 1, 0], [0.25, 0, id, PART.bough], [0.3, (row + 0.5) / 2]);
    const rim = [];
    for (let k = 0; k < ARMS * 2; k++) {
      const tip = k % 2 === 0, a = turn + (k + (rnd() - 0.5) * 0.35) / (ARMS * 2) * Math.PI * 2;
      const w = r * (tip ? 0.8 + rnd() * 0.42 : 0.45 + rnd() * 0.2), c = Math.cos(a), n = Math.sin(a);
      rim.push(S.point([c * w, y + (tip ? -0.2 - rnd() * 1.3 : 0.1 + rnd() * 0.7), n * w], [c, 0.55, n], [tip ? 1 : 0.6, tip ? 0 : 0.7, id, PART.bough],
        [tip ? 0.95 : 0.6, (row + (tip ? 0.5 : k % 4 === 1 ? 0.15 : 0.85)) / 2]));
    }
    for (let k = 0; k < rim.length; k++) S.tri(apex, rim[(k + 1) % rim.length], rim[k]);
  }
  tube(S, [[-1.0, 0.3], [KINDS.fir.bare + 1.2, 0.22]], 3, PART.wood);
  return S.geometry();
}

// ---------- How trees are coloured and lit ----------
// three.js writes the graphics card programs ("shaders") for its materials.
// Here we take its ordinary matt material and swap in a few pieces of our own:
//  - the vertex part runs for every corner of every triangle: it picks the version
//    for the distance, slides boughs between shapes, and sways them in the wind;
//  - the fragment part runs for every pixel: needles or snow, light or shade.
// level 0-2 = near versions, 3 = far. `shared` holds the values that change as you ride.
function treeMaterial(level, shared) {
  const mat = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide });
  if (level === 0) {
    // Smooth cut-out edges, using the same trick that smooths the edges of solid things.
    mat.alphaToCoverage = true;
    // That trick writes see-through values into the picture's own alpha; keep what was there (solid).
    mat.blending = THREE.CustomBlending;
    mat.blendSrc = THREE.OneFactor; mat.blendDst = THREE.ZeroFactor;
    mat.blendSrcAlpha = THREE.ZeroFactor; mat.blendDstAlpha = THREE.OneFactor;
  }
  mat.defines = { TREE_LEVEL: level };
  mat.customProgramCacheKey = () => 'tree' + level;
  const f = v => v.toFixed(2);
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, shared);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
        attribute vec3 slide; attribute vec4 leaf; attribute vec2 pic;   // see Shape
        attribute vec4 look;   // this tree: snow load, tint, sunlight reaching it, crowding by neighbours
        attribute vec2 lie;    // slope of the ground under it
        uniform float treeTime; uniform vec2 treeFocus;
        varying vec4 vLeaf; varying vec4 vLook; varying vec2 vPic; varying vec3 vTreeW; varying float vUp; varying float vSlide; varying vec3 vRider;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        #if TREE_LEVEL == 0
          if (leaf.w > 3.5) objectNormal = normalize(objectNormal - vec3(lie.x, 0.0, lie.y));
        #endif`)
      .replace('#include <begin_vertex>', `
        vec3 transformed = position;
        vec3 treeAt = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
        float treeD = distance(treeAt.xz, treeFocus);
        vSlide = 0.0;
        #if TREE_LEVEL == 0
          // Slide towards the medium shape with distance, then hand over to it.
          vSlide = smoothstep(${f(RANGE[0] * 0.62)}, ${f(RANGE[0] * 0.98)}, treeD);
          transformed = mix(transformed, slide, vSlide);
          if (leaf.w > 3.5) transformed.y += dot(lie, position.xz) - vSlide * 1.2;
          bool hide = treeD > ${f(RANGE[0])};
        #elif TREE_LEVEL == 1
          transformed = mix(transformed, slide, smoothstep(${f(RANGE[1] * 0.7)}, ${f(RANGE[1] * 0.98)}, treeD));
          bool hide = treeD <= ${f(RANGE[0])} || treeD > ${f(RANGE[1])};
        #elif TREE_LEVEL == 2
          // Boughs fold away one after another as the far shape swells out from inside.
          float fold = smoothstep(${f(RANGE[2] * 0.84)}, ${f(RANGE[2])}, treeD) * 2.0 - leaf.z;
          transformed.xz *= 1.0 - clamp(fold, 0.0, 1.0);
          bool hide = treeD <= ${f(RANGE[1])} || treeD > ${f(RANGE[2])};
        #else
          transformed.xz *= mix(0.5, 1.0, smoothstep(${f(RANGE[2] * 0.8)}, ${f(RANGE[2] * 0.97)}, treeD));
          bool hide = treeD < ${f(RANGE[2] * 0.8)};
          // Trees at the edge of the drawn forest shrink away instead of popping in and out.
          transformed *= 1.0 - smoothstep(${f(NEAR * 0.7)}, ${f(NEAR * 0.87)}, distance(treeAt, cameraPosition));
        #endif
        #if TREE_LEVEL < 2
          // Wind: the top leans slowly to and fro, and bough tips bob a little.
          float high = max(position.y, 0.0) / 23.5, gust = treeAt.x * 0.031 + treeAt.z * 0.023;
          float lean = high * high * (0.55 + 0.45 * sin(treeTime * 0.31 + gust)) * sin(treeTime * 1.15 + gust * 3.0);
          transformed.xz += vec2(0.17, 0.09) * lean * ${f(WIND)};
          if (leaf.w < 0.5 || abs(leaf.w - 2.0) < 0.5)
            transformed.y += leaf.x * leaf.x * 0.028 * sin(treeTime * 2.3 + leaf.z * 40.0 + gust * 9.0) * ${f(WIND)};
        #endif
        if (hide) transformed = vec3(0.0);               // some other version of this tree is showing
        vLeaf = leaf; vLook = look; vPic = pic;
        #if TREE_LEVEL == 0
          // Where the rider is. We're told x and z; the height comes from the way
          // the camera is looking, since it always looks just above the rider.
          vec3 ahead = -vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]);
          float away = distance(treeFocus, cameraPosition.xz);
          vRider = vec3(treeFocus.x, cameraPosition.y + away * (ahead.y / max(length(ahead.xz), 0.2) - 0.10), treeFocus.y);
          // The picture on the bough slides along with it, so the colours match up too.
          if (abs(leaf.y) > 0.01) {
            float row = (floor(pic.y * 2.0) + 0.5) * 0.5;
            float edge = 0.95 * min(leaf.x / ${f(KITE.side)}, (1.0 - leaf.x) / ${f(1 - KITE.side)});
            vPic.y = row + (pic.y - row) * mix(1.0, edge / abs(leaf.y), vSlide);
          }
        #endif
        vUp = position.y;
        vTreeW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;`);

    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D boughMap; uniform vec3 treeSun;
        varying vec4 vLeaf; varying vec4 vLook; varying vec2 vPic; varying vec3 vTreeW; varying float vUp; varying float vSlide; varying vec3 vRider;
        float treeSnow, treeShade;`)
      .replace('#include <map_fragment>', `
        int part = vLook.y < -0.005 ? ${PART.wood} : int(vLeaf.w + 0.5);   // dead trees are wood all over
        bool above = gl_FrontFacing;                    // looking at the top of a bough, or up at its underside?
        vec4 ink = texture2D(boughMap, vPic);
        float tint = 0.72 + 0.56 * vLook.y;
        // Needles: near-black green deep inside, lighter at the tips.
        vec3 needles = mix(vec3(0.010, 0.022, 0.015), vec3(0.058, 0.100, 0.050), ink.g * (0.45 + 0.55 * vLeaf.x));
        needles *= vec3(0.80 + 0.35 * vLook.y, 1.0, 1.12 - 0.3 * vLook.y) * tint;
        vec3 snow = vec3(0.84, 0.88, 0.94) * (0.86 + 0.16 * ink.b);
        // Snow lies where the picture says it settles first, more of it on a loaded tree.
        float bar = 1.04 - vLook.x * 0.86 + (${['mix(0.0, -0.06, vSlide)', '-0.06', '-0.06', '0.16'][level]});
        treeSnow = smoothstep(bar - 0.13, bar + 0.13, ink.r + 0.10 * (vLeaf.z - 0.5));
        if (TREE_LEVEL == 3) needles *= 0.62;                // stands in for the gaps and shadows we can't see from here
        if (!above) { treeSnow *= 0.05 * vLook.x; needles *= 0.25 + 1.2 * ink.g; }
        // It's darker towards the trunk, and low down where neighbours crowd in.
        treeShade = mix(0.30, 1.0, smoothstep(0.0, 0.7, vLeaf.x)) * mix(1.0 - 0.55 * vLook.w, 1.0, smoothstep(0.0, 11.0, vUp));
        if (part == ${PART.wood}) {
          vec3 bark = mix(vec3(0.050, 0.038, 0.030), vec3(0.165, 0.130, 0.105), ink.g);
          needles = bark; treeSnow *= 0.35; treeShade = 0.8;
        } else if (part == ${PART.core}) {
          treeSnow = TREE_LEVEL == 0 ? 0.0 : smoothstep(bar + 0.1, bar + 0.4, ink.r) * 0.6;
          needles *= 0.4 + 2.6 * ink.g; treeShade = 0.75;
        } else if (part == ${PART.pillow}) {
          treeSnow = 1.0; treeShade = mix(0.75, 1.0, vLeaf.x);
          if (!above) snow *= vec3(0.25, 0.29, 0.37);      // the inside of the pillow, glimpsed from below
        } else if (part == ${PART.drift}) {
          treeSnow = 1.0; snow = vec3(0.89, 0.91, 0.95); treeShade = 1.0;
        }
        diffuseColor.rgb = mix(needles, snow, treeSnow) * mix(treeShade, 1.0, treeSnow * 0.35);
        #if TREE_LEVEL == 0
          // Cut the bough's outline out of its card, needle by needle.
          float drape = smoothstep(max(bar, 0.40), max(bar, 0.40) + 0.16, ink.r);   // deep snow bridges the gaps
          float keep = 1.0;
          if (part == ${PART.pillow}) keep = drape * (1.0 - smoothstep(0.5, 1.0, vSlide));
          else if (part == ${PART.bough}) keep = mix(max(ink.a, above ? drape : 0.0) * (1.0 + 0.6 * smoothstep(0.2, 0.6, vSlide)), 1.0, smoothstep(0.45, 1.0, vSlide));
          // Never block the view. Anything right in front of the camera melts away...
          keep *= smoothstep(0.9, 2.6, distance(vTreeW, cameraPosition));
          // ...and so does anything on the line between the camera and the rider.
          vec3 sight = vRider - cameraPosition;
          float along = dot(vTreeW - cameraPosition, sight) / max(dot(sight, sight), 0.01);   // 0 = camera, 1 = rider
          float aside = distance(vTreeW, cameraPosition + sight * along);
          float gap = ${f(PEEK)} * (0.45 + 0.55 * along);
          float between = smoothstep(-0.05, 0.05, along) * (1.0 - smoothstep(0.86, 1.0, along)) * step(dot(sight, sight), 250.0);
          keep *= mix(1.0, smoothstep(gap * 0.7, gap * 1.7, aside), between);
          // A crisp edge exactly one pixel wide, however near or far the bough is.
          diffuseColor.a = clamp((keep - 0.42) / max(fwidth(keep), 0.02) + 0.5, 0.0, 1.0);
          if (diffuseColor.a < 0.03) discard;
        #endif`)
      // Undersides face down and outwards, not straight back into the tree.
      .replace('#include <normal_fragment_begin>', `
        vec3 normal = normalize(vNormal);
        if (!above) normal = normalize(normal - 1.5 * max(dot(normal, viewMatrix[1].xyz), 0.0) * viewMatrix[1].xyz);
        vec3 nonPerturbedNormal = normal;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Sun that got past the ridges; in thick forest only the treetops catch it.
        float treeLit = vLook.z * mix(1.0 - 0.75 * vLook.w, 1.0, smoothstep(4.0, 15.0, vUp));
        reflectedLight.directDiffuse *= treeLit;
        // Looking towards the sun, light glows through needle tips and snow edges.
        vec3 treeV = normalize(vTreeW - cameraPosition);
        float glow = pow(max(dot(treeV, treeSun), 0.0), 6.0) * smoothstep(0.35, 1.0, vLeaf.x) * treeLit;
        totalEmissiveRadiance += glow * mix(vec3(0.07, 0.10, 0.03), vec3(0.42, 0.40, 0.36), treeSnow);`);
  };
  return mat;
}

// ---------- The forest itself ----------
export class TreeField {
  // keepClear(x, z) returns true where no tree may stand (buildings, jumps, the course line).
  constructor(terrain, scene, keepClear = () => false) {
    this.terrain = terrain;
    this.keepClear = keepClear;
    this.blocks = new Map();
    this.time = { value: 0 };                          // seconds, drives the wind
    this.focus = { value: new THREE.Vector2(1e9, 1e9) };   // the rider: distances are measured from here
    const shared = { treeTime: this.time, treeFocus: this.focus, boughMap: { value: boughPicture() }, treeSun: { value: SUN } };

    // Room for the most trees that can stand within a distance: one per spot, at most 90% used.
    const room = r => Math.ceil(Math.PI * (r + REFRESH + SPACING) ** 2 / (SPACING * SPACING) * 0.92);
    const crowd = (geo, mat, max, rich = false) => {
      // A crowd is one shape drawn many times: a position and a look for each tree
      // (and for rich ones, the slope of the ground, to fit the snow around the trunk).
      const g = new THREE.BufferGeometry();
      for (const k in geo.attributes) g.setAttribute(k, geo.attributes[k]);
      g.setIndex(geo.index);
      const m = new THREE.InstancedMesh(g, mat, max);
      g.setAttribute('look', new THREE.InstancedBufferAttribute(new Float32Array(max * 4), 4));
      if (rich) g.setAttribute('lie', new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2));
      m.count = 0;
      m.frustumCulled = false;                         // it always surrounds the camera
      m.receiveShadow = true;
      m.userData.ownShadows = true;                    // main.js: leave the shadow settings alone
      return m;
    };
    this.mesh = crowd(farShape(), treeMaterial(3, shared), MAX_TREES);
    scene.add(this.mesh);
    // Near trees: one crowd per kind and version. They hang off the far mesh so
    // the whole forest is still a single object in the scene.
    const mats = [0, 1, 2].map(l => treeMaterial(l, shared));
    this.crowds = NAMES.map(name => [0, 1, 2].map(level => {
      const m = crowd(treeShape(KINDS[name], level), mats[level], room(RANGE[level]), level === 0);
      this.mesh.add(m);
      return m;
    }));

    // Only trees around the rider cast real-time shadows. These meshes draw
    // nothing themselves: they exist just for the shadow pass. The closest trees
    // use their medium shape, so single boughs show in the shadows on the snow.
    const unseen = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
    const caster = (geo, max) => {
      const m = new THREE.InstancedMesh(geo, unseen, max);
      m.count = 0; m.frustumCulled = false; m.castShadow = true;
      m.userData.ownShadows = m.userData.unseen = true;
      // Skip it altogether when the picture itself is drawn (the shadow pass doesn't call these).
      let n = 0;
      m.onBeforeRender = () => { n = m.count; m.count = 0; };
      m.onAfterRender = () => { m.count = n; };
      return m;
    };
    this.casters = caster(this.mesh.geometry, room(QUALITY.shadowReach * 2));
    scene.add(this.casters);
    this.castNear = this.crowds.map(v => { const m = caster(v[1].geometry, room(SHADOW_DETAIL)); this.casters.add(m); return m; });
    this.centre = null;
    this.sorted = null;
  }

  // The tree at spot (i, j), or null.
  spot(i, j) {
    const T = this.terrain;
    const x = (i + 0.5 + (hash(i, j, 1) - 0.5) * 0.8) * SPACING;
    const z = (j + 0.5 + (hash(i, j, 2) - 0.5) * 0.8) * SPACING;
    if (x < 0 || z < 0 || x > T.sizeX || z > T.sizeZ) return null;
    const d = T.forestAt(x, z);
    if (d < 0.05 || hash(i, j, 3) > d * 0.9) return null;
    if (this.keepClear(x, z)) return null;
    const scale = 0.7 + hash(i, j, 4) * 0.7;
    return { x, z, y: T.terrainHeight(x, z), scale, yaw: hash(i, j, 5) * Math.PI * 2 };
  }

  // Which kind of tree stands at spot (i, j)? Decided by height above the sea and luck.
  kindAt(i, j, elevation) {
    const luck = hashLook(i, j, 1), high = elevation + (hashLook(i, j, 2) - 0.5) * 160;
    if (luck < 0.025) return 4;                                        // the odd dead snag
    if (luck < 0.16) return 3;                                         // young tree
    if (high > TREELINE) return 2;                                     // windblown spire
    return luck < 0.16 + 0.5 * smooth(1500, 900, high) ? 1 : 0;        // more hemlock low down
  }

  // Does the sun reach this tree, or is a ridge in the way? Looks from half-way
  // up the tree towards the sun, in ever longer steps. 1 = full sun, 0 = shadow.
  sunAt(x, y, z) {
    const T = this.terrain, flat = Math.hypot(SUN.x, SUN.z), sx = SUN.x / flat, sz = SUN.z / flat, tan = SUN.y / flat;
    let over = -1;
    for (let d = 45; d < 2200; d *= 1.5) {
      const px = x + sx * d, pz = z + sz * d;
      if (px < 0 || pz < 0 || px > T.sizeX || pz > T.sizeZ) break;
      over = Math.max(over, (T.h[Math.round(pz / T.cell) * T.W + Math.round(px / T.cell)] - y - 10) / d);
    }
    return clamp01((tan - over) / 0.12 + 0.5);
  }

  // All trees in one 75 m block. Worked out once, then kept. Along with the list
  // of trees go the numbers the graphics card needs, ready to copy.
  block(bi, bj) {
    const key = bi * 100000 + bj;
    let list = this.blocks.get(key);
    if (!list) {
      list = [];
      const at = [];
      for (let j = bj * BLOCK; j < (bj + 1) * BLOCK; j++) {
        for (let i = bi * BLOCK; i < (bi + 1) * BLOCK; i++) {
          const t = this.spot(i, j);
          if (t) { list.push(t); at.push([i, j]); }
        }
      }
      this.dress(list, at);
      this.blocks.set(key, list);
    }
    return list;
  }

  // Decide how each tree in a block looks.
  dress(list, at) {
    const T = this.terrain, n = list.length;
    list.kind = new Uint8Array(n);
    list.matrix = new Float32Array(n * 16);      // position, turn and size of the near versions
    list.farMatrix = new Float32Array(n * 16);   // the same for the far shape, stretched to match
    list.look = new Float32Array(n * 4);
    list.lie = new Float32Array(n * 2).fill(NaN);   // see findSlope
    list.turn = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const t = list[k], [i, j] = at[k], elevation = t.y + T.base;
      const kind = list.kind[k] = this.kindAt(i, j, elevation), K = KINDS[NAMES[kind]];
      const yaw = K.flag ? WIND_TO + (hashLook(i, j, 3) - 0.5) * 0.7 : t.yaw;
      list.turn[k] = yaw;
      // A slight lean: with the wind at treeline, any old way elsewhere.
      const lean = K.flag ? 0.02 + hashLook(i, j, 4) * 0.07 : (hashLook(i, j, 4) - 0.5) * 0.05, way = K.flag ? WIND_TO : t.yaw * 3;
      _q.setFromAxisAngle(_v.set(-Math.sin(way), 0, -Math.cos(way)), lean).multiply(_q2.setFromAxisAngle(UP, yaw));
      const tall = t.scale * (0.9 + hashLook(i, j, 5) * 0.2);
      _m.compose(_v.set(t.x, t.y - 0.3, t.z), _q, _s.set(t.scale, tall, t.scale)).toArray(list.matrix, k * 16);
      const wide = K.dead ? 0.16 : K.radius / KINDS.fir.radius;
      _m.compose(_v, _q, _s.set(t.scale * wide, tall * K.height / KINDS.fir.height, t.scale * wide)).toArray(list.farMatrix, k * 16);
      // Snow load for this height above the sea, a little different for every tree.
      let load = SNOW_LOAD[0][1];
      for (let q = 1; q < SNOW_LOAD.length; q++) {
        const [e0, a] = SNOW_LOAD[q - 1], [e1, b] = SNOW_LOAD[q];
        if (elevation > e0) load = lerp(a, b, clamp01((elevation - e0) / (e1 - e0)));
      }
      const o = k * 4;
      list.look[o] = clamp01(load + K.snow + (hashLook(i, j, 6) - 0.5) * 0.26);
      list.look[o + 1] = K.dead ? -0.01 : clamp01((hashLook(i, j, 7) - 0.5) * 0.8 + 0.5 * K.green);
      list.look[o + 2] = this.sunAt(t.x, t.y, t.z);
      list.look[o + 3] = T.forestAt(t.x + SUN.x * 22, t.z + SUN.z * 22);
    }
  }

  // Slope of the ground under tree k, turned to match the way the tree is turned.
  // Only the rich version needs it, so it's worked out when a tree first gets that close.
  findSlope(list, k) {
    const T = this.terrain, { x, z } = list[k], c = Math.cos(list.turn[k]), s = Math.sin(list.turn[k]);
    const gx = (T.terrainHeight(x + 1, z) - T.terrainHeight(x - 1, z)) / 2;
    const gz = (T.terrainHeight(x, z + 1) - T.terrainHeight(x, z - 1)) / 2;
    list.lie[k * 2] = gx * c - gz * s; list.lie[k * 2 + 1] = gx * s + gz * c;
  }

  // Call every frame with the rider's position.
  update(x, z) {
    this.time.value = performance.now() / 1000;
    this.focus.value.set(x, z);
    const size = SPACING * BLOCK;
    const bi = Math.floor(x / size), bj = Math.floor(z / size);
    if (!this.centre || this.centre[0] !== bi || this.centre[1] !== bj) {
      this.centre = [bi, bj];
      this.fillFar(bi, bj);
      this.sorted = null;
    } else this.prepare();
    if (!this.sorted || (x - this.sorted[0]) ** 2 + (z - this.sorted[1]) ** 2 > REFRESH * REFRESH) {
      this.sorted = [x, z];
      this.fillNear(x, z);
    }
  }

  // The far mesh holds every tree within reach, block by block. It is refilled
  // when the rider crosses into a new block.
  fillFar(bi, bj) {
    const r = Math.ceil(NEAR / (SPACING * BLOCK));
    const order = [], soon = [], R = r + 2;
    for (let b = -R; b <= R; b++) for (let a = -R; a <= R; a++) {
      const d2 = a * a + b * b;
      if (d2 <= r * r) order.push([d2, bi + a, bj + b]);
      else if (d2 <= R * R) soon.push([d2, bi + a, bj + b]);
    }
    order.sort((p, q) => p[0] - q[0]); // nearest first, in case we hit the limit
    soon.sort((p, q) => q[0] - p[0]);
    this.soon = soon;                  // blocks we may need next, nearest last (see prepare)
    const m = this.mesh, look = m.geometry.attributes.look;
    let n = 0;
    for (const [, a, b] of order) {
      const list = this.block(a, b);
      if (n + list.length > MAX_TREES) break;
      m.instanceMatrix.array.set(list.farMatrix, n * 16);
      look.array.set(list.look, n * 4);
      n += list.length;
    }
    m.count = n;
    send(m.instanceMatrix, n); send(look, n);
    // Forget blocks left far behind, so a long session doesn't fill the memory.
    if (this.blocks.size > 700) {
      for (const key of this.blocks.keys()) {
        const a = Math.round(key / 100000), b = key - a * 100000;
        if ((a - bi) ** 2 + (b - bj) ** 2 > (R + 2) ** 2) this.blocks.delete(key);
      }
    }
  }

  // Get blocks just beyond the edge ready ahead of time, one per frame, so that
  // crossing into a new block never has to stop and work them all out at once.
  prepare() {
    while (this.soon.length) {
      const [, a, b] = this.soon.pop();
      if (this.blocks.has(a * 100000 + b)) continue;
      this.block(a, b);
      return;
    }
  }

  // Hand each tree near the rider to the version for its distance. The graphics
  // card makes the exact choice every frame; these lists reach REFRESH metres
  // further, so they only need redoing now and then.
  fillNear(x, z) {
    const size = SPACING * BLOCK, castR = QUALITY.shadowReach + 6;
    for (const kind of this.crowds) for (const m of kind) m.count = 0;
    for (const m of this.castNear) m.count = 0;
    this.casters.count = 0;
    const edge = [0, 1, 2].map(l => [(l ? RANGE[l - 1] - REFRESH : -1), RANGE[l] + REFRESH]);
    const flat = Math.hypot(SUN.x, SUN.z), sx = SUN.x / flat, sz = SUN.z / flat;
    const reach = Math.ceil((RANGE[2] + REFRESH) / size) + 1;
    const bi = Math.floor(x / size), bj = Math.floor(z / size);
    for (let b = bj - reach; b <= bj + reach; b++) for (let a = bi - reach; a <= bi + reach; a++) {
      // Skip blocks that are out of range altogether.
      const nx = Math.max(a * size - x, x - (a + 1) * size, 0), nz = Math.max(b * size - z, z - (b + 1) * size, 0);
      if (nx * nx + nz * nz > edge[2][1] ** 2) continue;
      const list = this.block(a, b);
      for (let k = 0; k < list.length; k++) {
        const t = list[k], dx = t.x - x, dz = t.z - z, d = Math.hypot(dx, dz), kind = list.kind[k];
        if (d < edge[0][1] && Number.isNaN(list.lie[k * 2])) this.findSlope(list, k);
        for (let l = 0; l < 3; l++) if (d > edge[l][0] && d < edge[l][1]) put(this.crowds[kind][l], list, k);
        // Shadows: only trees whose shadow can land on the patch of snow that
        // the shadow map covers (a strip lined up with the sun).
        if (d < SHADOW_DETAIL) put(this.castNear[kind], list, k);
        else if (Math.abs(dx * sz - dz * sx) < castR && d < QUALITY.shadowReach * 1.8) put(this.casters, list, k, true);
      }
    }
    for (const kind of this.crowds) for (const m of kind) sendAll(m);
    for (const m of this.castNear) sendAll(m);
    sendAll(this.casters);
  }

  // Trees close enough to bump into.
  near(x, z) {
    const out = [];
    const ci = Math.floor(x / SPACING), cj = Math.floor(z / SPACING);
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const t = this.spot(ci + a, cj + b);
      if (t) out.push(t);
    }
    return out;
  }
}

// ---------- Small helpers ----------
const UP = new THREE.Vector3(0, 1, 0);
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _v = new THREE.Vector3(), _s = new THREE.Vector3();

// Add tree k of a block to a crowd.
function put(m, list, k, far = false) {
  const n = m.count, at = m.instanceMatrix.array;
  if ((n + 1) * 16 > at.length) return;                // full
  const from = far ? list.farMatrix : list.matrix;
  for (let i = 0; i < 16; i++) at[n * 16 + i] = from[k * 16 + i];
  const look = m.geometry.attributes.look, lie = m.geometry.attributes.lie;
  if (!m.userData.unseen) {
    for (let i = 0; i < 4; i++) look.array[n * 4 + i] = list.look[k * 4 + i];
    if (lie) { lie.array[n * 2] = list.lie[k * 2]; lie.array[n * 2 + 1] = list.lie[k * 2 + 1]; }
  }
  m.count = n + 1;
}
// Send the first n entries of a list to the graphics card (not the unused rest).
function send(attribute, n) {
  attribute.clearUpdateRanges();
  attribute.addUpdateRange(0, n * attribute.itemSize);
  attribute.needsUpdate = true;
}
function sendAll(m) {
  if (!m.count) return;
  send(m.instanceMatrix, m.count);
  if (m.userData.unseen) return;                       // shadow-only: no colours needed
  const { look, lie } = m.geometry.attributes;
  send(look, m.count);
  if (lie) send(lie, m.count);
}
