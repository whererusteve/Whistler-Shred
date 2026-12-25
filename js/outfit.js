// What the rider wears and rides: the choices, the colours and prints, and the
// 3D rider put together from sculpted pieces (body.js). Choices are saved on
// this device.
import * as THREE from '../vendor/three.module.min.js';
import { BODY, BONES, BONE_AT, HEM, garment } from './body.js';
import { LOW } from './gfx.js';
export { BODY };

const CLOTH = { 'Glacier blue': 0x1e88e5, 'Signal red': 0xe53935, 'Avalanche orange': 0xfb8c00, 'Lime': 0x8bc34a,
  'Forest': 0x2e7d32, 'Purple': 0x7e57c2, 'Black': 0x212121, 'White': 0xeeeeee,
  'Mustard': 0xd9a021, 'Teal': 0x0e8f8a, 'Dusty pink': 0xd98fa0, 'Navy': 0x1f2a44, 'Sand': 0xc8b18c, 'Burgundy': 0x7a1f35 };
export const COLORS = {
  jacket: CLOTH, trim: CLOTH,
  pants: { 'Navy': 0x1f2a44, 'Black': 0x1b1b1b, 'Charcoal': 0x455a64, 'Tan': 0xa1887f, 'Olive': 0x556b2f, 'Red': 0xb71c1c,
    'Sand': 0xc8b18c, 'White': 0xe8e8e6, 'Mustard': 0xc9951f, 'Forest': 0x24573a },
  head: { 'Yellow': 0xffd23a, 'White': 0xf5f5f5, 'Black': 0x222222, 'Red': 0xd32f2f, 'Teal': 0x00897b, 'Pink': 0xec407a, 'Navy': 0x1f2a44, 'Orange': 0xf57c00 },
  mask: { 'Black': 0x1b1b1b, 'Grey': 0x6b7280, 'Camo green': 0x4b5d3a, 'Red': 0xc62828, 'Blue': 0x1e40af, 'Leopard tan': 0xc8a165 },
  lens: { 'Smoke': 0x3a4456, 'Gold mirror': 0xe0a015, 'Blue mirror': 0x1c6fe0, 'Rose': 0xe0326e, 'Green mirror': 0x25a04a },
  board: { 'Red': 0xe8382c, 'Black': 0x1b1b1b, 'White': 0xf2f2f2, 'Teal': 0x00acc1, 'Yellow': 0xffc531, 'Wood': 0xb07a4a, 'Navy': 0x1d2b53, 'Mint': 0x7fd6b8 },
  accent: { 'White': 0xffffff, 'Black': 0x111111, 'Orange': 0xff7a00, 'Blue': 0x1e88e5, 'Pink': 0xff4fa3, 'Green': 0x43a047, 'Gold': 0xf0b429 },
  skin: { 'Porcelain': 0xf0cdb0, 'Warm': 0xdba87f, 'Tan': 0xb97f55, 'Brown': 0x8a5636, 'Deep': 0x573521 },
  hairColor: { 'Dark brown': 0x33211a, 'Black': 0x16120f, 'Blond': 0xc9a05a, 'Red': 0x94421e, 'Grey': 0x9a9a9a, 'Pink': 0xe05a94 },
};
export const PRINTS = { solid: 'Solid', block: 'Colour block', stripes: 'Retro stripes', flannel: 'Flannel', camo: 'Camo', topo: 'Topo lines' };
export const BOARD_ART = { stripe: 'Stripe', peaks: 'Peaks', topo: 'Contours', sunset: 'Alpenglow', checker: 'Checker', wood: 'Bare wood', aurora: 'Aurora', gold: 'Gold leaf' };

// Each board changes the feel a little. 1 = the all-mountain baseline.
//   turn: how quickly it turns   grip: how hard the edge holds in a carve
//   spin: spin speed in the air  drag: air drag (lower = faster)   pop: ollie height
export const BOARDS = {
  allmountain: {
    name: 'All-mountain', blurb: 'Does everything evenly. A good first board.',
    length: 1.55, width: 0.30, shape: 'twin',
    stats: { turn: 1, grip: 1, spin: 1, drag: 1, pop: 1 },
  },
  park: {
    name: 'Park twin', blurb: 'Short and soft: quick turns, faster spins, more pop. Lets go sooner in hard carves.',
    length: 1.45, width: 0.29, shape: 'twin',
    stats: { turn: 1.15, grip: 0.85, spin: 1.3, drag: 1.04, pop: 1.15 },
  },
  powder: {
    name: 'Powder swallowtail', blurb: 'Long, pointed nose and a split tail: a bit faster and steadier, slower to spin.',
    length: 1.62, width: 0.31, shape: 'swallow',
    stats: { turn: 0.9, grip: 1.05, spin: 0.85, drag: 0.93, pop: 0.95 },
  },
  carving: {
    name: 'Carving board', blurb: 'Narrow and stiff, like alpine racers ride: grips like a rail, not for tricks.',
    length: 1.65, width: 0.24, shape: 'carve',
    stats: { turn: 0.95, grip: 1.4, spin: 0.75, drag: 0.95, pop: 0.9 },
  },
};

export const DEFAULT_OUTFIT = {
  jacket: 'Glacier blue', trim: 'Navy', print: 'block', top: 'jacket', pants: 'Sand', mask: 'none', maskColor: 'Black',
  headwear: 'helmet', head: 'White', lens: 'Gold mirror', skin: 'Warm', hair: 'none', hairColor: 'Dark brown',
  pack: false, board: 'allmountain', boardArt: 'peaks', boardColor: 'Navy', accent: 'Orange', stance: 'regular',
};

const KEY = 'peakrush.outfit';
export function loadOutfit() {
  try {
    const o = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (!o) return { ...DEFAULT_OUTFIT };
    // Outfits saved before prints and board art existed keep the look they had.
    const old = o.print ? {} : { print: 'solid', boardArt: 'stripe' };
    const out = { ...DEFAULT_OUTFIT, ...old, ...o };
    if (!BOARDS[out.board]) out.board = DEFAULT_OUTFIT.board;
    return out;
  } catch { return { ...DEFAULT_OUTFIT }; }
}
export function saveOutfit(o) {
  try { localStorage.setItem(KEY, JSON.stringify(o)); } catch { /* private mode: fine */ }
}
const pick = (group, name) => COLORS[group][name] ?? Object.values(COLORS[group])[0];

// ---------- Cloth, skin and plastic ----------
// One shader paints every sculpted piece. It knows where each spot was on the
// garment when it was cut (vRest), so zips, seams, pockets and prints stay put
// on the cloth as the body moves.
const KIND = { top: 1, pants: 2, glove: 3, skin: 4, helmet: 5, beanie: 6, frame: 7, strap: 8, hair: 9, pack: 10, boot: 11, binding: 12, mask: 13 };
const PRINT_ID = { solid: 0, block: 1, stripes: 2, flannel: 3, camo: 4, topo: 5 };
const TOP_ID = { jacket: 0, hoodie: 1, puffer: 2 };
const HIP_Y = BONE_AT.pelvis[1], HEAD_Y = BONE_AT.head[1], SHO = BONE_AT.shoL;
const PAINT = `
  varying vec3 vRest;
  uniform vec3 uC1, uC2, uC3; uniform int uKind, uPrint, uTop; uniform float uSnow, uHem;
  float cHash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float cNoise(vec3 p) {
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(cHash(i), cHash(i + vec3(1,0,0)), f.x), mix(cHash(i + vec3(0,1,0)), cHash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(cHash(i + vec3(0,0,1)), cHash(i + vec3(1,0,1)), f.x), mix(cHash(i + vec3(0,1,1)), cHash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  float cPx;                                                   // size of one screen pixel on the cloth
  float cLine(float d, float w) { return 1.0 - smoothstep(w, w + max(cPx, 0.0006), abs(d)); }
  float cSeg(vec2 p, vec2 a, vec2 b) { vec2 ba = b - a, pa = p - a; return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0)); }
  float cEdge(float d) { return smoothstep(max(cPx, 0.0006), -max(cPx, 0.0006), d); }    // 1 where d < 0
  // The maker's mark: a pair of peaks.
  float cPeaks(vec2 p) {
    float a = max(abs(p.x + 0.28) * 0.86 + p.y * 0.5 - 0.42, -p.y - 0.28);
    float b = max(abs(p.x - 0.36) * 0.86 + p.y * 0.5 - 0.24, -p.y - 0.28);
    return min(a, b);
  }
  // Colour (col), roughness (ro) and a height map (returned) for one spot.
  float cPaint(vec3 r, inout vec3 col, inout float ro) {
    float h = 0.0, front = step(r.x, 0.0), az = abs(r.z);
    float fine = 1.0 - smoothstep(0.0006, 0.0022, cPx);        // weave shows only up close
    if (uKind == 1) {
      float y = r.y - ${HIP_Y.toFixed(4)};
      float onArm = smoothstep(0.205, 0.235, az);
      vec3 q = vec3(r.x, r.y, az) - vec3(${SHO[0].toFixed(3)}, ${SHO[1].toFixed(3)}, ${SHO[2].toFixed(3)}), ad = normalize(vec3(-0.10, -0.74, 0.66));
      float t = dot(q, ad);                                    // metres down the arm from the shoulder
      float around = mix(atan(r.z, -r.x) * 0.16, atan(q.x, dot(q, vec3(0.0, 0.66, 0.74))) * 0.075, onArm), along = mix(y, -t, onArm);
      if (uPrint == 1) {
        float yoke = cEdge(0.335 - az * 0.24 - y);
        col = mix(col, uC2, yoke);
        col = mix(col, uC3, cLine(0.322 - az * 0.24 - y, 0.0045));
      } else if (uPrint == 2) {
        float s = mix(y - 0.245, 0.245 - t, onArm);
        col = mix(col, uC2, cLine(s, 0.024)); col = mix(col, uC3, cLine(s - 0.036, 0.007)); col = mix(col, uC3, cLine(s + 0.036, 0.007));
      } else if (uPrint == 3) {
        vec2 g = vec2(around, along) / 0.066, f = abs(fract(g) - 0.5);
        float a = cEdge(f.x * 0.066 - 0.0155), b = cEdge(f.y * 0.066 - 0.0155);
        float tw = 0.5 + 0.5 * step(0.5, fract((around + along) * 260.0));
        col = mix(col, uC2, a * 0.55 * mix(0.75, tw, fine)); col = mix(col, uC2, b * 0.55 * mix(0.75, 1.5 - tw, fine));
        col = mix(col, uC3, 0.55 * max(cLine(fract(g.x) * 0.066 - 0.004, 0.0016), cLine(fract(g.y) * 0.066 - 0.004, 0.0016)));
      } else if (uPrint == 4) {
        vec3 k = r * vec3(11.0, 9.0, 11.0);
        float n = cNoise(k) * 0.65 + cNoise(k * 2.3 + 7.0) * 0.35, m = cNoise(k * 1.2 + 19.0) * 0.65 + cNoise(k * 2.7 + 3.0) * 0.35;
        col = mix(col, uC2, cEdge((0.52 - n) * 0.05)); col = mix(col, mix(uC1, uC2, 0.5) * 0.35, cEdge((0.60 - m) * 0.05));
      } else if (uPrint == 5) {
        float n = cNoise(r * vec3(5.0, 4.2, 5.0)) * 0.7 + cNoise(r * 11.0 + 5.0) * 0.3;
        float l = abs(fract(n * 15.0) - 0.5) / 15.0 * 0.16;
        col = mix(col, uC2, 0.9 * (1.0 - smoothstep(0.0007, 0.0012 + cPx, l)));
      }
      float body = 1.0 - onArm, seam = 0.0;
      seam = max(seam, cLine(az - 0.190 + (y - 0.40) * 0.12, 0.0013) * step(0.20, y) * step(y, 0.47));
      seam = max(seam, cLine(r.x - 0.012, 0.0012) * body * step(0.12, az) * step(y, 0.24));
      if (uTop == 1) {
        // Hoodie: front pocket, drawstrings, ribbed cuffs and hem.
        vec2 p = vec2(az, y);
        float pocket = max(max(p.y - 0.075, -0.085 - p.y), p.x + max(0.0, p.y - 0.01) * 0.75 - 0.118);
        seam = max(seam, front * body * cLine(pocket, 0.0014)); h += front * body * cEdge(pocket) * 0.0012;
        float str = cSeg(vec2(az, y), vec2(0.030, 0.445), vec2(0.036, 0.285));
        float s = front * cEdge(str - 0.0042); col = mix(col, vec3(0.86), s); h += s * 0.003;
        float rib = max(1.0 - smoothstep(-0.088, -0.080, y), 0.0) * body + smoothstep(0.468, 0.476, t) * onArm;
        h += rib * sin(around * 1500.0 * mix(1.0, 1.6, onArm)) * 0.0007 * fine; col *= 1.0 - rib * 0.10;
        h += (cNoise(r * 420.0) - 0.5) * 0.0006 * fine; ro = 0.95;
      } else {
        // Zip, storm flap, pockets, cuffs.
        float zip = front * body * cEdge(az - 0.0058) * step(y, 0.60);
        col = mix(col, vec3(0.02) + 0.10 * step(0.5, fract(y * 210.0)) * fine, zip); h -= zip * 0.0012;
        seam = max(seam, front * body * cLine(az - 0.024, 0.0011));
        if (uTop == 0) {
          float pk = min(cSeg(vec2(az, y), vec2(0.128, -0.055), vec2(0.108, 0.062)), abs(r.z + 0.092) < 0.06 ? cSeg(vec2(-r.z, y), vec2(0.068, 0.235), vec2(0.118, 0.258)) : 1.0);
          float pz = front * body * cEdge(pk - 0.0036);
          col = mix(col, vec3(0.03), pz); h -= pz * 0.001;
        }
        float cuff = onArm * smoothstep(0.480, 0.484, t); col = mix(col, col * 0.55, cuff);
        vec2 w = vec2(around, along) * 900.0;
        h += (sin(w.x) * sin(w.y) * 0.4 + cNoise(r * 700.0) - 0.5) * 0.00010 * fine; ro = uTop == 2 ? 0.42 : 0.66;
        ro += (cNoise(r * 60.0) - 0.5) * 0.12;
      }
      col *= 1.0 - seam * 0.42; h -= seam * 0.0011;
      // Marks: small on the chest, big between the shoulders.
      vec2 lp = front > 0.5 ? vec2(-(r.z - 0.092), y - 0.252) / 0.034 : vec2(r.z, y - 0.245) / 0.105;
      if (uTop == 1 && front > 0.5) lp = vec2(-r.z, y - 0.215) / 0.080;
      float mark = body * cEdge(cPeaks(lp) * (front > 0.5 ? 0.034 : 0.105));
      col = mix(col, uC3, mark * 0.95);
      col *= mix(1.0, 0.80 + 0.2 * smoothstep(-0.2, 0.1, y), body);            // a little darker towards the hem
    } else if (uKind == 2) {
      float ky = r.y - ${BONE_AT.kneeL[1].toFixed(4)};
      if (uPrint == 4) {
        vec3 k = r * vec3(10.0, 8.0, 10.0); float n = cNoise(k) * 0.65 + cNoise(k * 2.3 + 7.0) * 0.35, m = cNoise(k * 1.2 + 19.0) * 0.65 + cNoise(k * 2.7 + 3.0) * 0.35;
        col = mix(col, uC1 * 0.45, cEdge((0.53 - n) * 0.05)); col = mix(col, uC1 * 1.35, cEdge((0.62 - m) * 0.05));
      }
      float outer = az - 0.185, seam = cLine(r.x - 0.030, 0.0012) * step(0.12, az);
      // Knee panel and thigh pocket
      vec2 kp = vec2(az - 0.205, ky - 0.01); float knee = length(kp / vec2(0.075, 0.105)) - 1.0;
      seam = max(seam, step(r.x, -0.10) * cLine(knee * 0.08, 0.0012));
      vec2 tp = vec2(r.x + 0.055, r.y - 0.735); float pk = max(abs(tp.x) - 0.062, abs(tp.y) - 0.072) ;
      float flap = max(abs(tp.x) - 0.066, abs(tp.y - 0.062) - 0.019), side_ = step(0.165, az);
      seam = max(seam, side_ * max(cLine(pk, 0.0013), cLine(flap, 0.0015))); h += side_ * cEdge(min(pk, flap)) * 0.0022;
      col *= 1.0 - seam * 0.40; h -= seam * 0.001;
      vec2 w = vec2(r.x + r.z, r.y) * 800.0; h += sin(w.x) * sin(w.y) * 0.00018 * fine;
      col *= 0.86 + 0.14 * smoothstep(0.12, 0.45, r.y); ro = 0.74 + (cNoise(r * 50.0) - 0.5) * 0.12;
      float fly = step(r.x, 0.0) * cLine(r.z, 0.0014) * step(0.83, r.y); col *= 1.0 - fly * 0.4;
    } else if (uKind == 3) {
      float n = cNoise(r * 260.0); h += (n - 0.5) * 0.0008 * fine; ro = 0.72; col *= 0.92 + 0.16 * n;
    } else if (uKind == 4) {
      vec3 q = r - vec3(0.0, ${HEAD_Y.toFixed(4)}, 0.0);
      float lips = cEdge(length(vec2(q.z / 0.024, (q.y + 0.0565) / 0.0085)) * 0.01 - 0.01) * step(q.x, -0.07);
      col = mix(col, col * vec3(0.84, 0.60, 0.58), lips * 0.6);
      float blush = exp(-dot((vec2(az, q.y) - vec2(0.055, -0.020)) / 0.026, (vec2(az, q.y) - vec2(0.055, -0.020)) / 0.026)) * step(q.x, 0.0);
      col = mix(col, col * vec3(1.05, 0.70, 0.66), blush * 0.55 + 0.35 * exp(-dot((q - vec3(-0.12, -0.018, 0.0)) / 0.017, (q - vec3(-0.12, -0.018, 0.0)) / 0.017)));
      h += (cNoise(r * 420.0) - 0.5) * 0.0002 * fine; ro = 0.52;
    } else if (uKind == 5) {
      vec3 q = r - vec3(0.0, ${HEAD_Y.toFixed(4)}, 0.0);
      col = mix(col, uC2, cEdge(az - 0.0135) * step(0.05, q.y) * 0.9);
      col = mix(col, uC3, cEdge(cPeaks(vec2(r.z > 0.0 ? -(q.x - 0.040) : q.x - 0.040, q.y - 0.062) / 0.034) * 0.034) * step(0.08, az));
      ro = 0.34 + 0.05 * cNoise(r * 30.0);
    } else if (uKind == 6 || uKind == 13) {
      vec3 q = r - vec3(0.016, ${HEAD_Y.toFixed(4)}, 0.0); float a = atan(q.z, q.x);
      float rib = sin(a * 74.0); h += (rib * 0.0010 + sin(q.y * 1500.0) * 0.0003) * (uKind == 6 ? 1.0 : 0.25) * (1.0 - smoothstep(0.0012, 0.004, cPx));
      col *= 1.0 + rib * 0.10 * (uKind == 6 ? 1.0 : 0.2); ro = 0.95;
      if (uKind == 6) col = mix(col, uC2, cLine(q.y - 0.050 + q.x * 0.12, 0.007));
    } else if (uKind == 7) { ro = 0.45; }
    else if (uKind == 8) {
      vec3 q = r - vec3(0.0, ${HEAD_Y.toFixed(4)}, 0.0); float b = q.y - 0.022 + (q.x - 0.010) * 0.10;
      col = mix(col, uC2, cLine(b, 0.0034)); h += sin(q.y * 1800.0) * 0.0002 * fine; ro = 0.85;
    } else if (uKind == 9) {
      float s = sin(r.z * 620.0 + cNoise(vec3(r.x, r.y * 0.4, r.z) * 40.0) * 5.0); col *= 0.80 + 0.28 * s * 0.5 + 0.15; h += s * 0.0007; ro = 0.5;
    } else if (uKind == 10) {
      float y = r.y - ${BONE_AT.chest[1].toFixed(4)};
      float strap = step(r.x, 0.10); col = mix(col, vec3(0.025), strap);
      float zip = step(0.15, r.x) * max(cLine(y - 0.115, 0.004), cLine(max(abs(r.z) - 0.082, abs(y + 0.035) - 0.080), 0.0022)); col = mix(col, vec3(0.02), zip);
      col = mix(col, uC3, step(0.24, r.x) * cEdge(cPeaks(vec2(r.z, y + 0.030) / 0.055) * 0.055));
      vec2 w = vec2(r.z + r.x, y) * 700.0; h += sin(w.x) * sin(w.y) * 0.00025 * fine; ro = 0.72;
    } else if (uKind == 11) {
      float sole = cEdge(r.y - 0.071); col = mix(col, uC2, sole);
      float cap = cEdge(r.x + 0.112 + (r.y - 0.08) * 0.5) * (1.0 - sole); col = mix(col, col * 0.55, cap);
      float lace = smoothstep(0.024, 0.018, az) * step(r.x, 0.02) * step(0.115, r.y) * step(r.y, 0.29) * step(0.55, sin(r.y * 210.0 + r.x * 95.0)); col = mix(col, uC3, lace);
      h += (cNoise(r * 320.0) - 0.5) * 0.0005 * fine; ro = 0.62;
    } else if (uKind == 12) {
      float strap = step(0.062, az) * step(0.075, r.y) * step(r.x, 0.03); col = mix(col, uC2, strap * 0.0);
      col = mix(col, uC2, step(0.067, az) * step(abs(r.y - 0.118), 0.014) * step(abs(r.x + 0.004), 0.024)); ro = 0.48;
    }
    return h;
  }`;

function clothMaterial(kind, c1, c2 = 0x111111, c3 = 0xffffff, opts = {}) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: opts.rough ?? 0.7, metalness: opts.metal ?? 0 });
  const u = m.userData.u = {
    uC1: { value: new THREE.Color(c1) }, uC2: { value: new THREE.Color(c2) }, uC3: { value: new THREE.Color(c3) },
    uKind: { value: KIND[kind] }, uPrint: { value: PRINT_ID[opts.print] ?? 0 }, uTop: { value: TOP_ID[opts.top] ?? 0 },
    uSnow: SHARED.snow, uTime: SHARED.time, uWind: SHARED.wind, uFlap: { value: opts.flap ?? 0 }, uHem: { value: opts.hem ?? 99 },
  };
  m.customProgramCacheKey = () => 'cloth';
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest; uniform float uTime, uWind, uFlap;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRest = position;
        // Loose cloth ripples in the wind of your own speed.
        if (uFlap > 0.0) {
          float fl = sin(uTime * 23.0 + position.y * 26.0 + position.z * 17.0) * 0.6 + sin(uTime * 37.0 - position.y * 41.0 + position.x * 30.0) * 0.4;
          transformed += objectNormal * fl * uWind * uFlap * smoothstep(-0.10, 0.12, position.x + 0.05);
        }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\n${PAINT}`)
      .replace('#include <normal_fragment_maps>', `
        if (vRest.y > uHem) discard;                  // pants hidden under the jacket
        cPx = length(fwidth(vRest)) * 0.7;
        vec3 cCol = uC1; float cRo = roughnessFactor;
        float cH = cPaint(vRest, cCol, cRo);
        // Turn the height map into small dents and ridges.
        vec3 cSx = dFdx(-vViewPosition), cSy = dFdy(-vViewPosition), cR1 = cross(cSy, normal), cR2 = cross(normal, cSx);
        float cDet = dot(cSx, cR1) * faceDirection;
        vec2 cDh = clamp(vec2(dFdx(cH), dFdy(cH)), -0.004, 0.004);
        normal = normalize(abs(cDet) * normal - sign(cDet) * (cDh.x * cR1 + cDh.y * cR2));
        // Snow sticks to whatever faces up, and brushes off over time.
        vec3 cUp = inverseTransformDirection(normal, viewMatrix);
        float cS = cNoise(vRest * 21.0) * 0.6 + mix(0.5, cNoise(vRest * 64.0), 1.0 - smoothstep(0.003, 0.010, cPx)) * 0.4 + cUp.y * 0.35;
        cS = smoothstep(1.02 - uSnow * 0.75, 1.16 - uSnow * 0.75, cS) * step(0.01, uSnow);
        cCol = mix(cCol, vec3(0.88, 0.91, 0.96), cS); cRo = mix(cRo, 0.95, cS);
        diffuseColor.rgb = cCol; roughnessFactor = clamp(cRo, 0.05, 1.0);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        // Bright snow and sky all round give everything a soft light edge.
        float cRim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);
        reflectedLight.indirectDiffuse += (diffuseColor.rgb * 0.6 + 0.05) * vec3(0.62, 0.74, 0.95) * cRim * 0.55;`);
  };
  return m;
}
// Shared by everything the rider wears: snow stuck on, time, and wind.
export const SHARED = { snow: { value: 0 }, time: { value: 0 }, wind: { value: 0 } };
let envMap = null;
export function setReflections(tex) { envMap = tex; }

// ---------- The board ----------
// Half-width of the board at a point along it, and the gap of a split tail.
function outline(type, w, L, z) {
  const t = z / L, a = Math.abs(t);
  const waist = type === 'carve' ? 0.80 : type === 'swallow' ? 0.90 : 0.845;
  let half = w * (waist + (1 - waist) * Math.min(1, (a / 0.74) ** 2));
  const end = (from, power) => (a > from ? Math.pow(Math.max(0, 1 - ((a - from) / (1 - from)) ** power), 1 / power) : 1);
  let gap = 0;
  if (type === 'swallow') {
    if (t > 0) half *= t > 0.5 ? Math.pow(Math.max(0, 1 - ((t - 0.5) / 0.5) ** 1.9), 0.72) : 1;
    else { half *= a > 0.86 ? 1 - 0.35 * ((a - 0.86) / 0.14) ** 2 : 1; gap = a > 0.76 ? w * 0.42 * ((a - 0.76) / 0.24) : 0; }
  } else if (type === 'carve' && t < 0) half *= a > 0.95 ? end(0.95, 3) : 1;
  else half *= end(0.76, 2.1);
  return [half, gap];
}
// The side view: flat under your feet, curling up at nose and tail.
function curl(type, L, z) {
  const lift = (from, height, k = 2) => (Math.abs(z) / L > from ? height * ((Math.abs(z) / L - from) / (1 - from)) ** k : 0);
  if (type === 'swallow') return z > 0 ? lift(0.56, 0.135, 1.9) : lift(0.80, 0.02);
  if (type === 'carve') return z > 0 ? lift(0.78, 0.085) : lift(0.93, 0.012);
  return lift(0.70, 0.105);
}
function boardGeometry(b) {
  const L = b.length / 2, w = b.width / 2, NZ = 72, NX = 8, T = 0.013;
  const pos = [], uv = [], idx = [], groups = [];
  const zAt = i => { const t = i / NZ * 2 - 1; return L * Math.sin(t * Math.PI / 2) * 0.5 + L * t * 0.5; };   // closer together near the tips
  const layer = (y0, up) => {
    const start = idx.length;
    for (const s of [-1, 1]) {
      const base = pos.length / 3;
      for (let i = 0; i <= NZ; i++) {
        const z = zAt(i), [half, gap] = outline(b.shape, w, L, z), y = curl(b.shape, L, z) + y0;
        for (let j = 0; j <= NX; j++) { const x = s * mix_(gap, Math.max(half, gap), j / NX); pos.push(x, y, z); uv.push(0.5 + x / b.width, 0.5 + z / (2 * L)); }
      }
      for (let i = 0; i < NZ; i++) for (let j = 0; j < NX; j++) {
        const a = base + i * (NX + 1) + j, c = a + NX + 1;
        if ((s > 0) === up) idx.push(a, c, a + 1, a + 1, c, c + 1); else idx.push(a, a + 1, c, a + 1, c + 1, c);
      }
    }
    groups.push([start, idx.length - start]);
  };
  layer(T, true); layer(0, false);
  // Edges: a strip round the outside (and inside a split tail)
  const start = idx.length;
  for (const s of [-1, 1]) for (const inner of [0, 1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= NZ; i++) {
      const z = zAt(i), [half, gap] = outline(b.shape, w, L, z), y = curl(b.shape, L, z), x = s * (inner ? gap : Math.max(half, gap));
      pos.push(x, y, z, x, y + T, z); uv.push(0, 0, 0, 1);
    }
    for (let i = 0; i < NZ; i++) { const a = base + i * 2; if ((s > 0) !== !!inner) idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); else idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  groups.push([start, idx.length - start]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  groups.forEach(([s, n], i) => g.addGroup(s, n, i));
  return g;
}
const mix_ = (a, b, t) => a + (b - a) * t;

// Board graphics, painted on a canvas (nose at the top of the picture).
export function paintBoard(c, art, base, accent) {
  const W = c.width, H = c.height, g = c.getContext('2d');
  const css = n => '#' + n.toString(16).padStart(6, '0');
  const shade = (n, k) => { const f = v => Math.max(0, Math.min(255, Math.round(v * k))); return `rgb(${f(n >> 16)},${f(n >> 8 & 255)},${f(n & 255)})`; };
  let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  g.fillStyle = css(base); g.fillRect(0, 0, W, H);
  const ridge = (y, amp, color, snow) => {
    // A mountain skyline running along the board
    const pts = []; for (let i = 0; i <= 24; i++) pts.push([W * i / 24, y - amp * (0.25 + 0.75 * Math.abs(Math.sin(i * 1.7 + y)) * (0.5 + rnd() * 0.5))]);
    g.fillStyle = color; g.beginPath(); g.moveTo(0, H); pts.forEach(p => g.lineTo(p[0], p[1])); g.lineTo(W, H); g.fill();
    if (snow) { g.fillStyle = snow; for (let i = 1; i < 24; i++) if (pts[i][1] < pts[i - 1][1] && pts[i][1] < pts[i + 1][1]) { g.beginPath(); g.moveTo(pts[i][0], pts[i][1]); g.lineTo(pts[i][0] - W / 30, pts[i][1] + amp * 0.32); g.lineTo(pts[i][0] - W / 90, pts[i][1] + amp * 0.24); g.lineTo(pts[i][0] + W / 100, pts[i][1] + amp * 0.36); g.lineTo(pts[i][0] + W / 30, pts[i][1] + amp * 0.27); g.fill(); } }
  };
  if (art === 'stripe') {
    g.fillStyle = css(accent); g.fillRect(W * 0.32, H * 0.14, W * 0.36, H * 0.72);
  } else if (art === 'peaks') {
    const s = g.createLinearGradient(0, 0, 0, H * 0.75); s.addColorStop(0, shade(base, 1.25)); s.addColorStop(1, shade(accent, 1)); g.fillStyle = s; g.fillRect(0, 0, W, H);
    g.fillStyle = '#fff6df'; g.beginPath(); g.arc(W * 0.5, H * 0.27, W * 0.21, 0, 7); g.fill();
    ridge(H * 0.46, H * 0.13, shade(base, 1.7), '#ffffff'); ridge(H * 0.60, H * 0.10, shade(base, 1.15)); ridge(H * 0.75, H * 0.08, shade(base, 0.7));
  } else if (art === 'topo') {
    g.lineWidth = W / 90; g.strokeStyle = css(accent);
    for (const [cx, cy, n] of [[0.62, 0.24, 9], [0.28, 0.55, 8], [0.7, 0.82, 9]]) for (let r = 1; r <= n; r++) {
      g.beginPath(); for (let a = 0; a <= 64; a++) { const t = a / 64 * Math.PI * 2, R = r * W * 0.062 * (1 + 0.22 * Math.sin(t * 3 + cx * 9) + 0.12 * Math.sin(t * 5 + r * 0.4)); g.lineTo(cx * W + Math.cos(t) * R, cy * H + Math.sin(t) * R * 1.7); } g.stroke();
    }
  } else if (art === 'sunset') {
    const s = g.createLinearGradient(0, 0, 0, H); [[0, '#1b1f4b'], [0.35, '#7b3f8c'], [0.6, '#f0627a'], [0.8, '#ffb35c'], [1, '#ffe3a3']].forEach(p => s.addColorStop(p[0], p[1])); g.fillStyle = s; g.fillRect(0, 0, W, H);
    ridge(H * 0.80, H * 0.12, '#2a2457'); ridge(H * 0.92, H * 0.09, '#14122e');
  } else if (art === 'checker') {
    g.fillStyle = css(accent); const n = 6, q = W / n; for (let y = 0; y < H / q; y++) for (let x = 0; x < n; x++) if ((x + y) % 2 && (y * q < H * 0.30 || y * q > H * 0.70)) g.fillRect(x * q, y * q, q, q);
    g.fillRect(0, H * 0.295, W, W * 0.03); g.fillRect(0, H * 0.70, W, W * 0.03);
  } else if (art === 'wood') {
    g.fillStyle = '#c08a55'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 90; i++) { const x = rnd() * W; g.strokeStyle = `rgba(80,45,20,${0.05 + rnd() * 0.16})`; g.lineWidth = 1 + rnd() * 2.5; g.beginPath(); for (let y = 0; y <= H; y += H / 24) g.lineTo(x + Math.sin(y / H * 5 + i) * W * 0.02, y); g.stroke(); }
    g.fillStyle = css(accent); g.fillRect(0, H * 0.18, W, H * 0.012); g.fillRect(0, H * 0.81, W, H * 0.012);
  } else if (art === 'aurora') {
    g.fillStyle = '#071326'; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,255,255,${rnd()})`; g.fillRect(rnd() * W, rnd() * H, 2, 2); }
    g.globalCompositeOperation = 'lighter';
    for (let k = 0; k < 5; k++) for (let i = 0; i < 70; i++) { const y = H * (0.08 + i / 82), x = W * (0.5 + 0.34 * Math.sin(i * 0.11 + k * 1.3)); const s = g.createRadialGradient(x, y, 0, x, y, W * 0.24); s.addColorStop(0, ['rgba(40,255,170,.10)', 'rgba(90,160,255,.08)', 'rgba(200,90,255,.07)'][k % 3]); s.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = s; g.fillRect(0, y - W * 0.25, W, W * 0.5); }
    g.globalCompositeOperation = 'source-over'; ridge(H * 0.93, H * 0.09, '#030811');
  } else if (art === 'gold') {
    const s = g.createLinearGradient(0, 0, W, H); for (let i = 0; i <= 8; i++) s.addColorStop(i / 8, i % 2 ? '#fff0a8' : '#c58a12'); g.fillStyle = s; g.fillRect(0, 0, W, H);
    ridge(H * 0.55, H * 0.12, 'rgba(90,55,0,.55)', '#fff8d8'); ridge(H * 0.70, H * 0.10, 'rgba(50,28,0,.6)');
  }
  // Name down the rails
  g.save(); g.translate(W * 0.095, H * 0.5); g.rotate(-Math.PI / 2); g.fillStyle = art === 'stripe' ? css(accent) : 'rgba(255,255,255,.88)';
  g.font = `italic 800 ${Math.round(W * 0.085)}px "Barlow Condensed", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('PEAK RUSH', 0, 0); g.restore();
}
function paintBase(c, base, accent) {
  const W = c.width, H = c.height, g = c.getContext('2d'), css = n => '#' + n.toString(16).padStart(6, '0');
  g.fillStyle = css(accent); g.fillRect(0, 0, W, H);
  g.save(); g.translate(W * 0.5, H * 0.5); g.rotate(-Math.PI / 2); g.fillStyle = css(base === accent ? 0xffffff : base);
  g.font = `italic 800 ${Math.round(W * 0.66)}px "Barlow Condensed", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('PEAK RUSH', 0, W * 0.05); g.restore();
}
const texture = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

export function buildBoard(o, ghost = null) {
  const b = BOARDS[o.board], base = pick('board', o.boardColor), accent = pick('accent', o.accent);
  const gloss = p => new THREE.MeshStandardMaterial({ roughness: 0.32, metalness: 0, envMap, envMapIntensity: 0.55, ...p });
  const mats = ghost ? [ghost, ghost, ghost] : [
    gloss({ map: texture(256, 1024, c => paintBoard(c, o.boardArt || 'stripe', base, accent)), metalness: o.boardArt === 'gold' ? 0.75 : 0 }),
    gloss({ map: texture(128, 512, c => paintBase(c, base, accent)), roughness: 0.42 }),
    gloss({ color: 0x9aa3ad, metalness: 0.8, roughness: 0.35 }),
  ];
  return new THREE.Mesh(boardGeometry(b), mats);
}

// ---------- The rider ----------
function geometryOf(name) {
  const g = garment(name, LOW ? 0.78 : 1), geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(g.position, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(g.normal, 3));
  if (g.skinIndex) { geo.setAttribute('skinIndex', new THREE.Uint8BufferAttribute(g.skinIndex, 4)); geo.setAttribute('skinWeight', new THREE.BufferAttribute(g.skinWeight, 4)); }
  geo.setIndex(new THREE.BufferAttribute(g.index, 1));
  return geo;
}
const geoCache = new Map();
const geom = name => { if (!geoCache.has(name)) geoCache.set(name, geometryOf(name)); return geoCache.get(name); };

// ghost: draw the whole figure in one see-through material (for racing your best run).
export function buildRiderModel(o, ghost = null) {
  const root = new THREE.Group();
  const lean = new THREE.Group();          // tilts into turns
  root.add(lean);
  const fig = new THREE.Group();
  fig.rotation.y = o.stance === 'goofy' ? Math.PI : 0;   // goofy riders lead with the right foot
  lean.add(fig);

  // The skeleton: bones sit side by side (figure.js places each one directly).
  // They're kept apart from the scene, measured from the board, so the sums stay
  // exact even when the rider is kilometres from the map's corner.
  const rig = new THREE.Group();
  const bones = BONES.map(() => new THREE.Bone());
  bones.forEach((b, i) => { b.position.fromArray(BONE_AT[BONES[i]]); rig.add(b); });
  const skeleton = new THREE.Skeleton(bones, BONES.map(n => new THREE.Matrix4().makeTranslation(-BONE_AT[n][0], -BONE_AT[n][1], -BONE_AT[n][2])));
  const wear = (name, material) => {
    const m = new THREE.SkinnedMesh(geom(name), ghost || material);
    m.bindMode = THREE.DetachedBindMode;
    m.bind(skeleton, new THREE.Matrix4());
    m.frustumCulled = false;
    fig.add(m);
    return m;
  };
  const top = pick('jacket', o.jacket), trim = pick('trim', o.trim), black = 0x17181b;
  const contrast = n => ((n >> 16) * 0.3 + (n >> 8 & 255) * 0.59 + (n & 255) * 0.11 > 150 ? 0x1c2230 : 0xf4f4f0);
  wear(`top:${o.top}`, clothMaterial('top', top, trim, contrast(o.print === 'block' ? trim : top), { print: o.print, top: o.top, flap: o.top === 'puffer' ? 0.002 : 0.006 }));
  wear('pants', clothMaterial('pants', pick('pants', o.pants), trim, 0xffffff, { print: o.print === 'camo' ? 'camo' : 'solid', flap: 0.007, hem: HEM[o.top] + 0.045 }));
  for (const n of ['L', 'R']) wear(`glove:${n}`, clothMaterial('glove', black, trim));
  wear(`head:${o.mask === 'balaclava' ? 'balaclava' : 'bare'}`, o.mask === 'balaclava' ? clothMaterial('mask', pick('mask', o.maskColor)) : clothMaterial('skin', pick('skin', o.skin)));
  if (o.mask === 'gaiter') wear('gaiter', clothMaterial('mask', pick('mask', o.maskColor)));
  const hat = pick('head', o.head);
  if (o.headwear === 'beanie') wear('beanie', clothMaterial('beanie', hat, contrast(hat)));
  else {
    const m = clothMaterial('helmet', hat, trim, contrast(hat));
    m.envMap = envMap; m.envMapIntensity = 0.45;
    wear('helmet', m);
  }
  wear('goggles:frame', clothMaterial('frame', black));
  wear('goggles:strap', clothMaterial('strap', black, trim));
  const lens = pick('lens', o.lens);
  wear('goggles:lens', new THREE.MeshStandardMaterial({ color: lens, metalness: 0.92, roughness: 0.09, envMap, envMapIntensity: 1.5, emissive: lens, emissiveIntensity: 0.07 }));
  if (o.hair && o.hair !== 'none') wear(`hair:${o.hair}`, clothMaterial('hair', pick('hairColor', o.hairColor)));
  if (o.pack) wear('pack', clothMaterial('pack', 0xd84315, black, 0xffffff));

  // Boots, bindings and board move together (they swing forward on a chairlift).
  const feet = new THREE.Group();
  fig.add(feet);
  const board = new THREE.Group();
  board.rotation.y = fig.rotation.y;       // keep the nose pointing forward
  feet.add(board);
  board.add(buildBoard(o, ghost));
  const bootMat = ghost || clothMaterial('boot', 0x24262b, 0x8f7a5c, 0xd8d8d2), bindMat = ghost || clothMaterial('binding', black, pick('accent', o.accent));
  for (const s of [-1, 1]) {
    const foot = new THREE.Group();
    foot.position.set(0, 0.012, s * BODY.ankle[2]);
    foot.rotation.y = s * -0.21;           // toes turned out a little: a "duck" stance
    foot.add(new THREE.Mesh(geom('boot'), bootMat), new THREE.Mesh(geom('binding'), bindMat));
    feet.add(foot);
  }
  return { root, lean, fig, feet, board, rig, bones, halfWidth: BOARDS[o.board].width / 2, halfLength: BOARDS[o.board].length / 2 };
}
