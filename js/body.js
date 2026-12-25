// The rider's body and clothes: every garment is sculpted (sculpt.js) around a
// skeleton standing in a relaxed pose, then follows the skeleton's bones.
//
// Everything is measured in metres, from the middle of the board's top sheet:
//   -x = toe side (the way the rider faces), +y = up, +z = left foot.
import { tube, ellipsoid, box, smin, carve, mix, smooth, clamp01, noise3, crease, sculpt } from './sculpt.js';

// ---------- Proportions (about 1.78 m tall, plus boots) ----------
export const BODY = {
  thigh: 0.43, shin: 0.425, upperArm: 0.285, foreArm: 0.265,
  hipHalf: 0.098,           // hip joints either side of the pelvis
  ankle: [0.02, 0.215, 0.26], // ankle above the board, half the stance width from centre
  spine1: 0.13, spine2: 0.15, // pelvis → waist joint → chest joint
  shoulderUp: 0.17, shoulderHalf: 0.178, // shoulder joints, from the chest joint
  neckUp: 0.255,            // base of the neck, from the chest joint
  headUp: 0.105,            // middle of the head above that
};
const B = BODY;

// ---------- The pose the clothes are cut in ----------
const add = (a, b, s = 1) => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = a => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
// Where a knee or elbow sits, given both ends and which way it points.
function joint(top, end, l1, l2, pole) {
  const u = sub(end, top), dist = Math.min(Math.hypot(...u), l1 + l2 - 0.001), d = norm(u);
  const along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist), off = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const p = norm(add(pole, d, -dot(pole, d)));
  return add(add(top, d, along), p, off);
}
export const KNEE_POLE = s => [-1, 0.15, s * 0.32];
export const ELBOW_POLE = s => [0.55, -0.7, s * 0.55];
function restJoints() {
  const J = {};
  J.hip = [0, 0.955, 0];
  J.waist = add(J.hip, [0, B.spine1, 0]);
  J.chest = add(J.waist, [0, B.spine2, 0]);
  J.neck = add(J.chest, [0, B.neckUp, 0]);
  J.head = add(J.neck, [0, B.headUp, 0]);
  for (const [n, s] of [['L', 1], ['R', -1]]) {
    J['hip' + n] = add(J.hip, [0, 0, s * B.hipHalf]);
    J['ankle' + n] = [B.ankle[0], B.ankle[1], s * B.ankle[2]];
    J['knee' + n] = joint(J['hip' + n], J['ankle' + n], B.thigh, B.shin, KNEE_POLE(s));
    J['sho' + n] = add(J.chest, [0, B.shoulderUp, s * B.shoulderHalf]);
    const down = norm([-0.10, -0.74, s * 0.66]);
    J['wrist' + n] = add(J['sho' + n], down, B.upperArm + B.foreArm - 0.02);
    J['elbow' + n] = joint(J['sho' + n], J['wrist' + n], B.upperArm, B.foreArm, ELBOW_POLE(s));
  }
  return J;
}
export const REST = restJoints();

// Bones. Each is a point and a turn, measured from the pose above. The "half"
// bones (knee, elbow, shoulder, hip) turn halfway between their neighbours, so
// a bent joint keeps its thickness instead of pinching.
export const BONES = ['pelvis', 'waist', 'chest', 'neck', 'head', 'hair'];
for (const n of ['L', 'R']) BONES.push('thigh' + n, 'knee' + n, 'shin' + n, 'sho' + n, 'upper' + n, 'elbow' + n, 'fore' + n, 'hand' + n);
export const BONE_INDEX = Object.fromEntries(BONES.map((b, i) => [b, i]));
export const BONE_AT = {
  pelvis: REST.hip, waist: REST.waist, chest: REST.chest, neck: REST.neck, head: REST.head, hair: add(REST.head, [0.08, -0.05, 0]),
};
for (const n of ['L', 'R']) Object.assign(BONE_AT, {
  ['thigh' + n]: REST['hip' + n], ['knee' + n]: REST['knee' + n], ['shin' + n]: REST['knee' + n],
  ['sho' + n]: REST['sho' + n], ['upper' + n]: REST['sho' + n], ['elbow' + n]: REST['elbow' + n], ['fore' + n]: REST['elbow' + n], ['hand' + n]: REST['wrist' + n],
});

// ---------- Torso ----------
// A stack of ovals: [height above the hips, half-depth, half-width, how far forward (-x)]
const JACKET_OVALS = [[-0.17, 0.150, 0.196, -0.004], [-0.10, 0.158, 0.203, -0.006], [0.0, 0.152, 0.194, -0.008], [0.11, 0.138, 0.178, -0.004],
  [0.24, 0.138, 0.180, -0.012], [0.34, 0.133, 0.184, -0.008], [0.41, 0.114, 0.160, 0.004], [0.47, 0.090, 0.114, 0.012], [0.53, 0.072, 0.080, 0.012], [0.60, 0.060, 0.064, 0.004]];
const HOODIE_OVALS = JACKET_OVALS.map(([y, a, b, c]) => [y < -0.1 ? y + 0.035 : y, a * (y < 0.05 ? 0.95 : 0.985), b * (y < 0.05 ? 0.94 : 0.985), c]);
const PUFFER_OVALS = JACKET_OVALS.map(([y, a, b, c]) => [y < -0.05 ? y + 0.05 : y, a + (y < 0.45 ? 0.016 : 0), b + (y < 0.45 ? 0.016 : 0), c]);
function ovals(list) {
  const lo = list[0][0], hi = list[list.length - 1][0];
  const at = (y, c) => {
    if (y <= lo) return list[0][c];
    for (let i = 1; i < list.length; i++) if (y < list[i][0]) {
      const p0 = list[Math.max(0, i - 2)][c], p1 = list[i - 1][c], p2 = list[i][c], p3 = list[Math.min(list.length - 1, i + 1)][c];
      const t = (y - list[i - 1][0]) / (list[i][0] - list[i - 1][0]);
      return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
    }
    return list[list.length - 1][c];
  };
  return (x, y, z) => {
    const h = y - REST.hip[1], rx = at(h, 1), rz = at(h, 2), px = (x - at(h, 3)) / rx, pz = z / rz;
    const r = Math.sqrt(px * px + pz * pz), side = (r - 1) * (r < 1e-3 ? rx : 1 / Math.sqrt((px * px / (rx * rx) + pz * pz / (rz * rz)) / (r * r)));
    const cap = Math.max(lo - h, h - hi);
    return cap > 0 && side > 0 ? Math.hypot(cap, side) : Math.max(cap, side);
  };
}
// The torso bends along its length. The front hem also rides up with the thighs,
// so knees don't poke through when the rider crouches.
const torsoBones = (x, y, z) => {
  const h = y - REST.hip[1];
  const chest = smooth(0.17, 0.36, h), waist = smooth(0.0, 0.15, h) * (1 - chest), pelvis = 1 - chest - waist;
  const lift = smooth(0.05, -0.12, h) * smooth(0.03, -0.08, x) * 0.88;
  const left = smooth(-0.05, 0.05, z);
  return { chest, waist, pelvis: pelvis * (1 - lift), thighL: pelvis * lift * left, thighR: pelvis * lift * (1 - left) };
};

const side = n => (n === 'L' ? 1 : -1);
function sleeves(rA, rB, rC, k = 0.05) {
  const parts = [];
  for (const n of ['L', 'R']) {
    const S = REST['sho' + n], E = REST['elbow' + n], W = REST['wrist' + n];
    const u = norm(sub(E, S)), f = norm(sub(W, E));
    parts.push({ d: tube(add(S, [0.0, -0.022, -side(n) * 0.018]), add(S, u, 0.05), rA + 0.002, rA), bone: 'sho' + n, k: k + 0.02 });
    parts.push({ d: tube(add(S, u, 0.05), add(E, u, -0.05), rA, rB), bone: 'upper' + n, k });
    parts.push({ d: tube(add(E, u, -0.04), add(E, f, 0.04), rB + 0.001, rB), bone: 'elbow' + n, k: 0.03 });
    parts.push({ d: tube(add(E, f, 0.04), add(W, f, -0.012), rB, rC), bone: 'fore' + n, k: 0.03 });
  }
  return parts;
}
// How far along an arm a point is, for sleeve folds: [metres from the elbow, distance from the arm's line]
function armCoords(x, y, z) {
  const n = z > 0 ? 'L' : 'R', S = REST['sho' + n], E = REST['elbow' + n], W = REST['wrist' + n];
  const p = [x, y, z], u = norm(sub(S, E)), f = norm(sub(W, E)), d = sub(p, E);
  return [Math.max(dot(d, u), 0) - Math.max(dot(d, f), 0), smooth(0.205, 0.24, Math.abs(z))];
}

function jacketShape(style) {
  const oval = style === 'hoodie' ? HOODIE_OVALS : style === 'puffer' ? PUFFER_OVALS : JACKET_OVALS;
  const parts = [{ d: ovals(oval), bone: torsoBones, k: 0.05 }];
  const [a, b, c] = style === 'hoodie' ? [0.074, 0.061, 0.051] : style === 'puffer' ? [0.090, 0.079, 0.062] : [0.078, 0.067, 0.060];
  parts.push(...sleeves(a, b, c));
  // The skirt of the jacket drapes over the tops of the thighs.
  const fat = style === 'puffer' ? 0.134 : style === 'hoodie' ? 0.126 : 0.132;
  for (const n of ['L', 'R']) {
    const P = REST['hip' + n], t = norm(sub(REST['knee' + n], P));
    parts.push({ d: tube(add(P, [0.008, 0.02, -side(n) * 0.012]), add(P, t, 0.22), fat - 0.004, fat), bone: (x, y, z) => { const w = 0.92 * smooth(0.06, -0.09, y - P[1]); return { pelvis: 1 - w, ['thigh' + n]: w }; }, k: 0.05 });
  }
  const N = REST.neck, neckY = N[1];
  // A hood resting on the back of the shoulders.
  if (style !== 'puffer') {
    parts.push({ d: ellipsoid([0.105, neckY - 0.035, 0], style === 'hoodie' ? [0.062, 0.088, 0.128] : [0.056, 0.078, 0.122]), bone: 'chest', k: 0.035 });
    parts.push({ d: tube([0.07, neckY + 0.035, -0.085], [0.07, neckY + 0.035, 0.085], 0.026, 0.026), bone: 'chest', k: 0.03 });
  }
  const neckHole = tube([-0.008, neckY - 0.03, 0], [-0.02, neckY + 0.2, 0], 0.055, 0.072);
  const hoodHole = ellipsoid([0.088, neckY + 0.045, 0], [0.036, 0.055, 0.088]);
  const hem = REST.hip[1] + oval[0][0];
  const shape = (x, y, z, d) => {
    if (d < 0.05 && d > -0.05) {
      const h = y - REST.hip[1], arm = armCoords(x, y, z), onArm = arm[1];
      if (style === 'puffer') {
        // Stitched baffles: fat rolls with a pinched seam between them.
        const t = onArm ? arm[0] / 0.062 : h / 0.075;
        if (h < 0.46) d -= (Math.pow(Math.abs(Math.sin(t * Math.PI)), 0.55) - 0.55) * 0.015 * smooth(-0.13, -0.09, h);
        d -= noise3(x * 34, y * 34, z * 34) * 0.0016;
      } else {
        // Folds: drape down the body, bunch up at the waist and elbows.
        const waistBunch = Math.exp(-(((h - 0.03) / 0.10) ** 2)), elbow = onArm * Math.exp(-((arm[0] / 0.09) ** 2)), cuff = onArm * Math.exp(-(((arm[0] + B.foreArm - 0.06) / 0.05) ** 2));
        let w = crease(x * 9 + y * 5, y * 13, z * 7 - y * 6) * 0.007 * (0.45 + waistBunch);
        w += crease(x * 14, y * 30 + x * 12, z * 11) * 0.007 * waistBunch;
        w += Math.sin(arm[0] * 95 + x * 45 + noise3(x * 15, y * 15, z * 15) * 2.2) * 0.0052 * Math.max(elbow, cuff);
        w += crease(x * 22, y * 12, z * 22) * 0.004 * onArm;
        d -= (w - 0.0035) * smooth(0.52, 0.44, h);
        // Stitched band at the hem (and ribbed on a hoodie).
        const band = smooth(hem + 0.05, hem + 0.04, y) * (1 - onArm);
        d += band * (style === 'hoodie' ? 0.008 : 0.003);
      }
    }
    d = -smin(-d, y - hem - 0.012 * smooth(0.05, -0.12, x), 0.012);        // cut level at the hem
    d = carve(d, neckHole(x, y, z), 0.012);
    if (style !== 'puffer') d = carve(d, hoodHole(x, y, z), 0.014);
    return d;
  };
  return { parts, shape, min: [-0.30, 0.74, -0.68], max: [0.26, 1.66, 0.68] };
}

function pantsShape() {
  const H = REST.hip;
  const parts = [{ d: tube([0.004, H[1] + 0.035, -0.052], [0.004, H[1] + 0.035, 0.052], 0.114, 0.114, { axis: [0, 1, 0], by: 0.95 }), bone: 'pelvis', k: 0.05 },
    { d: ellipsoid([0.045, H[1] - 0.045, 0.062], [0.092, 0.10, 0.088]), bone: (x, y, z) => ({ pelvis: 0.72, thighL: 0.28 }), k: 0.06 },
    { d: ellipsoid([0.045, H[1] - 0.045, -0.062], [0.092, 0.10, 0.088]), bone: (x, y, z) => ({ pelvis: 0.72, thighR: 0.28 }), k: 0.06 }];
  for (const n of ['L', 'R']) {
    const P = REST['hip' + n], K = REST['knee' + n], A = REST['ankle' + n], t = norm(sub(K, P)), s = norm(sub(A, K));
    parts.push({ d: tube(add(P, t, 0.0), add(P, t, 0.10), 0.100, 0.107), bone: m => ({ ['thigh' + n]: 0.62, pelvis: 0.38 }), k: 0.06 });
    parts.push({ d: tube(add(P, t, 0.10), add(K, t, -0.06), 0.107, 0.096), bone: 'thigh' + n, k: 0.05 });
    parts.push({ d: tube(add(K, t, -0.05), add(K, s, 0.05), 0.096, 0.092), bone: 'knee' + n, k: 0.03 });
    parts.push({ d: tube(add(K, s, 0.05), add(A, s, -0.10), 0.092, 0.094), bone: 'shin' + n, k: 0.03 });
    parts.push({ d: tube(add(A, s, -0.12), add(A, s, -0.005), 0.095, 0.106), bone: 'shin' + n, k: 0.03 });
  }
  const shape = (x, y, z, d) => {
    if (d < 0.05 && d > -0.05) {
      const n = z > 0 ? 'L' : 'R', K = REST['knee' + n], A = REST['ankle' + n], dk = y - K[1], da = y - A[1];
      const knee = Math.exp(-((dk / 0.09) ** 2)), stack = smooth(0.17, 0.02, da), back = smooth(-0.02, 0.06, x - K[0]);
      let w = crease(x * 8, y * 6 + z * 5, z * 11) * 0.007;
      w += Math.sin(dk * 100 + z * 30 + noise3(x * 14, y * 14, z * 14) * 2.4) * 0.0055 * knee * (0.35 + 0.65 * back);
      // Pants stack up where they meet the boot.
      w += (Math.sin(da * 105 + x * 22 + noise3(x * 12, y * 9, z * 12) * 2.6) * 0.5 + crease(x * 13, y * 24, z * 13) * 0.6) * 0.0085 * stack;
      d -= w - 0.003;
      // Hem band
      d += smooth(A[1] - 0.052, A[1] - 0.06, y) * 0.003;
    }
    // Flat cuff over the boot.
    const A = z > 0 ? REST.ankleL : REST.ankleR;
    return Math.max(d, A[1] - 0.075 - (x - A[0]) * -0.18 - y);
  };
  return { parts, shape, min: [-0.36, 0.08, -0.46], max: [0.22, 1.16, 0.46] };
}

function gloveShape(n) {
  const E = REST['elbow' + n], W = REST['wrist' + n], f = norm(sub(W, E)), s = side(n);
  const fwd = norm(add([-1, 0, 0], f, f[0])), out = [f[2] * fwd[1] - f[1] * fwd[2], f[0] * fwd[2] - f[2] * fwd[0], f[1] * fwd[0] - f[0] * fwd[1]];
  const at = (a, b, c) => add(add(add(W, f, a), fwd, b), out, c * s);
  const parts = [
    { d: tube(at(-0.035, 0, 0), at(0.022, 0, 0), 0.044, 0.044), bone: (x, y, z) => ({ ['hand' + n]: 0.6, ['fore' + n]: 0.4 }), k: 0.02 },
    { d: tube(at(0.02, 0, 0), at(0.085, 0.008, 0), 0.044, 0.046, { axis: out, by: 0.72 }), bone: 'hand' + n, k: 0.02 },
  ];
  // Four fingers, loosely curled, and a thumb.
  for (let i = 0; i < 4; i++) {
    const c = (i - 1.5) * 0.0215;
    const k0 = at(0.10, c * 0.98, -0.004), k1 = at(0.142 - Math.abs(i - 1.2) * 0.005, c * 1.0, -0.022), k2 = at(0.152 - Math.abs(i - 1.2) * 0.005, c * 0.95, -0.050);
    parts.push({ d: tube(k0, k1, 0.0148, 0.0142), bone: 'hand' + n, k: 0.012 }, { d: tube(k1, k2, 0.0142, 0.0125), bone: 'hand' + n, k: 0.01 });
  }
  parts.push({ d: tube(at(0.04, 0.034, -0.006), at(0.092, 0.068, -0.026), 0.0185, 0.0145), bone: 'hand' + n, k: 0.016 });
  const shape = (x, y, z, d) => {
    if (d > 0.03 || d < -0.03) return d;
    const a = dot(sub([x, y, z], W), f);
    return d - crease(x * 40, y * 40, z * 40) * 0.0022 + Math.exp(-(((a - 0.004) / 0.009) ** 2)) * 0.005;   // strap at the wrist
  };
  const c = add(W, f, 0.05);
  return { parts, shape, min: add(c, [-0.16, -0.16, -0.16]), max: add(c, [0.16, 0.16, 0.16]) };
}

// ---------- Head ----------
const HC = REST.head, smax = (a, b, k) => -smin(-a, -b, k);
const hp = (x, y, z) => [HC[0] + x, HC[1] + y, HC[2] + z];
function headShape(mask) {
  const headBone = (x, y, z) => { const t = smooth(HC[1] - 0.16, HC[1] - 0.09, y); return { head: t, neck: (1 - t) * 0.8, chest: (1 - t) * 0.2 }; };
  const parts = [
    { d: ellipsoid(hp(0.008, 0.018, 0), [0.108, 0.118, 0.089]), bone: 'head', k: 0.03 },
    { d: ellipsoid(hp(-0.038, -0.052, 0), [0.066, 0.062, 0.060]), bone: 'head', k: 0.045 },     // jaw
    { d: ellipsoid(hp(-0.090, -0.090, 0), [0.018, 0.017, 0.022]), bone: 'head', k: 0.03 },       // chin
    { d: tube(hp(-0.095, 0.022, 0), hp(-0.116, -0.022, 0), 0.010, 0.0155), bone: 'head', k: 0.018 }, // nose
    { d: tube(hp(-0.092, -0.056, -0.016), hp(-0.092, -0.056, 0.016), 0.0115, 0.0115), bone: 'head', k: 0.012 }, // lips
    { d: tube(hp(0.028, -0.20, 0), hp(0.012, -0.05, 0), 0.056, 0.052), bone: headBone, k: 0.03 },
  ];
  const shape = mask === 'balaclava'
    ? (x, y, z, d) => d - 0.006 - crease(x * 20, y * 26, z * 20) * 0.003
    : (x, y, z, d) => (d < 0.03 && d > -0.03
      ? d + Math.exp(-(((y - HC[1] + 0.056) / 0.0028) ** 2)) * 0.005 * smooth(0.030, 0.022, Math.abs(z)) * smooth(HC[0] - 0.07, HC[0] - 0.085, x) : d);
  return { parts, shape, min: hp(-0.16, -0.22, -0.13), max: hp(0.15, 0.17, 0.13), cell: 0.0085 };
}
function gaiterShape() {
  const parts = [
    { d: ellipsoid(hp(-0.030, -0.052, 0), [0.092, 0.066, 0.083]), bone: 'head', k: 0.03 },
    { d: tube(hp(-0.100, -0.020, 0), hp(-0.108, -0.045, 0), 0.022, 0.022), bone: 'head', k: 0.03 },
    { d: tube(hp(0.0, -0.18, 0), hp(-0.002, -0.10, 0), 0.080, 0.078), bone: (x, y, z) => ({ neck: 0.6, chest: 0.25, head: 0.15 }), k: 0.035 },
  ];
  const shape = (x, y, z, d) => Math.max(d - crease(x * 9, y * 30 + x * 14, z * 9) * 0.008 + 0.002, y - HC[1] + 0.006 + (x - HC[0]) * 0.10);
  return { parts, shape, min: hp(-0.17, -0.27, -0.13), max: hp(0.12, 0.05, 0.13), cell: 0.0085 };
}
function helmetShape() {
  const shell = ellipsoid(hp(0.010, 0.030, 0), [0.148, 0.140, 0.126]), inner = ellipsoid(hp(0.006, 0.022, 0), [0.121, 0.126, 0.101]);
  const parts = [{ d: shell, bone: 'head', k: 0.02 }];
  for (const s of [-1, 1]) parts.push({ d: ellipsoid(hp(0.028, -0.055, s * 0.098), [0.046, 0.066, 0.023]), bone: 'head', k: 0.022 }); // ear pads
  parts.push({ d: tube(hp(-0.118, 0.080, -0.062), hp(-0.118, 0.080, 0.062), 0.012, 0.012), bone: 'head', k: 0.022 });                 // brim
  parts.push({ d: ellipsoid(hp(0.13, 0.0, 0), [0.022, 0.055, 0.075]), bone: 'head', k: 0.035 });
  const vents = [];
  for (const z of [-0.045, 0, 0.045]) for (const [x0, y0, x1, y1] of [[-0.070, 0.166, -0.020, 0.180], [0.030, 0.180, 0.082, 0.160]]) {
    const drop = Math.abs(z) * 0.32;
    vents.push(tube(hp(x0, y0 - drop, z), hp(x1, y1 - drop, z), 0.011, 0.011));
  }
  const shape = (x, y, z, d) => {
    const px = x - HC[0], py = y - HC[1], pz = Math.abs(z);
    // Rim: high over the goggles, curving down over the ears to the nape.
    const rim = mix(0.064, -0.035, smooth(-0.085, -0.01, px)) - 0.075 * smooth(0.0, 0.03, px) * smooth(0.06, 0.09, pz) - 0.03 * smooth(0.04, 0.12, px);
    d = smax(d, rim - py, 0.010);
    d -= (smooth(0.010, 0.0, Math.abs(pz - 0.066 + px * 0.05)) * 0.0035) * smooth(0.05, 0.08, py); // a raised ridge each side
    for (const v of vents) d = carve(d, v(x, y, z), 0.006);
    return carve(d, inner(x, y, z), 0.005);
  };
  return { parts, shape, min: hp(-0.18, -0.16, -0.15), max: hp(0.19, 0.20, 0.15), cell: 0.0075 };
}
function beanieShape() {
  const parts = [{ d: ellipsoid(hp(0.016, 0.052, 0), [0.119, 0.128, 0.104]), bone: 'head', k: 0.02 }, { d: ellipsoid(hp(0.05, 0.13, 0), [0.075, 0.07, 0.07]), bone: 'head', k: 0.05 }];
  const shape = (x, y, z, d) => {
    const px = x - HC[0], py = y - HC[1] - px * -0.12;
    d -= smooth(0.076, 0.066, py) * 0.011;                                  // folded cuff
    d -= crease(x * 11, y * 16, z * 11) * 0.005 * smooth(0.07, 0.10, py);
    d = Math.max(d, 0.020 - py);
    return carve(d, ellipsoid(hp(0.008, 0.018, 0), [0.106, 0.116, 0.088])(x, y, z), 0.004);
  };
  return { parts, shape, min: hp(-0.16, -0.02, -0.14), max: hp(0.17, 0.23, 0.14), cell: 0.0085 };
}
// Goggles wrap round the face: worked out on an unrolled cylinder, where
// `arc` runs around the head and `out` away from it.
function goggleShape(part) {
  const R = 0.112;
  const wrap = (x, y, z) => { const px = -(x - HC[0]) + 0.004, r = Math.hypot(px, z * 1.12); return [Math.atan2(z * 1.12, px) * R, y - HC[1] - 0.018, r - R]; };
  const panel = (a, y, hw, hh, r) => {
    const nose = Math.exp(-((a / 0.020) ** 2)) * 0.020;                     // notch over the nose
    const yy = y + (y < 0 ? -0 : 0), qx = Math.abs(a) - hw + r, qy = (yy > 0 ? yy - hh : -yy - hh + nose) + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
  };
  const lens = (x, y, z) => { const [a, h, o] = wrap(x, y, z), bulge = 0.012 * (1 - (a / 0.11) ** 2) - h * h * 1.6; const e = panel(a, h, 0.092, 0.038, 0.032); return smax(e, Math.abs(o - 0.012 - bulge * 0.5) - 0.007 - bulge * 0.5, 0.010) - 0.0015; };
  const frame = (x, y, z) => { const [a, h, o] = wrap(x, y, z), e = panel(a, h, 0.100, 0.046, 0.036), hole = panel(a, h, 0.089, 0.035, 0.030); return smax(smax(e, -hole - 0.002, 0.004), Math.abs(o - 0.006) - 0.016, 0.006) - 0.002; };
  // Strap: a band around the outside of the helmet or hat.
  const strap = (x, y, z) => {
    const px = x - HC[0] - 0.010, py = y - HC[1], wide = mix(0.131, 0.101, smooth(-0.005, -0.085, px));   // comes in to meet the frame
    const r = (Math.hypot(px / 0.152, z / wide, (py - 0.03) / 0.42) - 1) * wide;
    return smax(smax(Math.abs(r) - 0.0036, Math.abs(py - 0.020 + px * 0.06) - 0.0165, 0.004), -(px + 0.088), 0.004) - 0.0012;
  };
  const d = part === 'lens' ? lens : part === 'frame' ? frame : strap;
  return { parts: [{ d, bone: 'head' }], min: hp(-0.18, -0.06, -0.16), max: hp(0.19, 0.10, 0.16), cell: part === 'strap' ? 0.0062 : 0.0058 };
}
function hairShape(kind) {
  const hang = (x, y, z) => { const t = smooth(HC[1] - 0.02, HC[1] - 0.16, y); return { head: 1 - t, hair: t }; };
  const parts = [];
  if (kind === 'long') {
    for (const [z, l] of [[-0.075, 0.24], [-0.045, 0.29], [0, 0.31], [0.045, 0.29], [0.075, 0.24]]) {
      parts.push({ d: tube(hp(0.075, -0.02, z), hp(0.115, -0.10, z * 1.1), 0.032, 0.030), bone: hang, k: 0.025 });
      parts.push({ d: tube(hp(0.115, -0.10, z * 1.1), hp(0.120, -l, z * 1.0), 0.030, 0.012), bone: hang, k: 0.02 });
    }
  } else {
    parts.push({ d: tube(hp(0.095, -0.03, 0), hp(0.145, -0.075, 0), 0.026, 0.030), bone: hang, k: 0.02 });
    parts.push({ d: tube(hp(0.145, -0.075, 0), hp(0.150, -0.22, 0), 0.031, 0.024), bone: hang, k: 0.02 });
    parts.push({ d: tube(hp(0.150, -0.22, 0), hp(0.138, -0.32, 0), 0.023, 0.006), bone: hang, k: 0.02 });
  }
  const shape = (x, y, z, d) => d - (Math.sin(z * 260 + noise3(x * 12, y * 7, z * 12) * 4) * 0.5 + crease(x * 30, y * 6, z * 34)) * 0.0028;
  return { parts, shape, min: hp(0.0, -0.36, -0.14), max: hp(0.21, 0.05, 0.14), cell: 0.0085 };
}
function packShape() {
  const Y = REST.chest[1];
  const parts = [{ d: box([0.185, Y + 0.035, 0], [0.062, 0.19, 0.128], 0.045), bone: 'chest', k: 0.03 }, { d: box([0.225, Y - 0.035, 0], [0.045, 0.10, 0.10], 0.035), bone: 'chest', k: 0.03 }];
  // Shoulder straps and a waist belt
  for (const s of [-1, 1]) {
    const z = s * 0.098;
    const p = [[0.13, Y + 0.17, z], [0.03, Y + 0.232, z], [-0.075, Y + 0.19, z], [-0.158, Y + 0.08, z * 1.02], [-0.160, Y - 0.04, z * 1.12], [-0.10, Y - 0.12, z * 1.75]];
    for (let i = 1; i < p.length; i++) parts.push({ d: tube(p[i - 1], p[i], 0.021, 0.021, { axis: norm([p[i][1] - p[i - 1][1], -(p[i][0] - p[i - 1][0]), 0]), by: 0.55 }), bone: i > 4 ? 'waist' : 'chest', k: 0.012 });
  }
  const shape = (x, y, z, d) => d - crease(x * 13, y * 13, z * 13) * 0.004 + Math.exp(-(((y - Y - 0.115) / 0.004) ** 2)) * 0.004 * smooth(0.13, 0.15, x);
  return { parts, shape, min: [-0.22, Y - 0.22, -0.24], max: [0.30, Y + 0.30, 0.24], cell: 0.0105 };
}

// ---------- Boots and bindings (stiff, so no bones: they ride with the board) ----------
// In the foot's own space: -x toes, y up from the board, z across.
function bootShape() {
  const parts = [
    { d: box([-0.022, 0.050, 0], [0.152, 0.021, 0.051], 0.018), k: 0.012 },                    // sole
    { d: ellipsoid([-0.108, 0.086, 0], [0.074, 0.045, 0.050]), k: 0.02 },                      // toe
    { d: tube([-0.080, 0.092, 0], [0.028, 0.128, 0], 0.046, 0.055), k: 0.03 },                 // instep
    { d: ellipsoid([0.076, 0.090, 0], [0.052, 0.050, 0.050]), k: 0.03 },                       // heel
    { d: tube([0.034, 0.128, 0], [0.046, 0.295, 0], 0.060, 0.068), k: 0.035 },                 // shaft
    { d: tube([-0.022, 0.185, 0], [-0.010, 0.315, 0], 0.026, 0.028), k: 0.018 },               // tongue
  ];
  const shape = (x, y, z, d) => {
    if (d < 0.03 && d > -0.03) {
      d += Math.exp(-(((y - 0.072) / 0.004) ** 2)) * 0.0035;                                   // welt
      const lace = smooth(0.030, 0.022, Math.abs(z)) * smooth(0.02, -0.02, x - (y - 0.13) * 0.35);
      d -= Math.pow(Math.max(0, Math.sin(y * 210 + x * 95)), 4) * 0.0036 * lace * smooth(0.10, 0.12, y);
      if (y < 0.036) d += Math.pow(Math.max(0, Math.sin(x * 190)), 2) * 0.004;                 // tread
    }
    return Math.max(d, y - 0.308 - (x < 0.0 ? 0.012 : 0));
  };
  return { parts, shape, min: [-0.21, 0.015, -0.09], max: [0.15, 0.35, 0.09], cell: 0.0082 };
}
function bindingShape() {
  const cup = (x, y, z) => {                                                                    // highback and heel cup
    const r = Math.hypot(x - 0.040 - y * 0.10, z * 1.08), top = y > 0.10 ? 0.030 * smooth(0.10, 0.30, y) : 0;
    const w = Math.abs(Math.atan2(z * 1.08, x - 0.040 - y * 0.10)) * 0.085;
    return Math.max(Math.abs(r - 0.086 + top * 0.1) - 0.0055, w - mix(0.105, 0.052, smooth(0.09, 0.27, y)), 0.012 - y, y - 0.292) - 0.002;
  };
  const window_ = box([0.13, 0.205, 0], [0.05, 0.042, 0.020], 0.014);
  const strapAround = (cx, cy, tilt, rx, rz, half) => (x, y, z) => {
    const c = Math.cos(tilt), s = Math.sin(tilt), px = (x - cx) * c + (y - cy) * s, py = -(x - cx) * s + (y - cy) * c;
    const r = Math.hypot(px / rx, z / rz) - 1;
    return Math.max(Math.abs(r) * Math.min(rx, rz) - 0.006, Math.abs(py) - half, px - 0.055) - 0.003;
  };
  const parts = [
    { d: box([-0.004, 0.012, 0], [0.128, 0.0085, 0.062], 0.007), k: 0.01 },
    { d: cup, k: 0.008 },
    { d: strapAround(0.030, 0.158, -0.72, 0.084, 0.069, 0.021), k: 0.006 },
    { d: strapAround(-0.075, 0.088, -0.20, 0.108, 0.060, 0.014), k: 0.006 },
    { d: box([-0.004, 0.118, 0.071], [0.022, 0.012, 0.008], 0.006), k: 0.006 },
  ];
  return { parts, shape: (x, y, z, d) => carve(d, window_(x, y, z), 0.006), min: [-0.21, -0.01, -0.10], max: [0.17, 0.32, 0.10], cell: 0.0075 };
}

// ---------- Making them ----------
// Sculpting takes a moment, so each shape is made once and kept.
const made = new Map();
// Height (in the cutting pose) of each top's hem, so hidden parts of the pants can be left out.
export const HEM = { jacket: REST.hip[1] - 0.17, hoodie: REST.hip[1] - 0.135, puffer: REST.hip[1] - 0.12 };
export function garment(name, detail = 1) {
  const key = `${name}@${detail}`;
  if (made.has(key)) return made.get(key);
  const [kind, opt] = name.split(':');
  const spec = kind === 'top' ? jacketShape(opt) : kind === 'pants' ? pantsShape() : kind === 'glove' ? gloveShape(opt)
    : kind === 'head' ? headShape(opt) : kind === 'gaiter' ? gaiterShape() : kind === 'helmet' ? helmetShape() : kind === 'beanie' ? beanieShape()
      : kind === 'goggles' ? goggleShape(opt) : kind === 'hair' ? hairShape(opt) : kind === 'pack' ? packShape() : kind === 'boot' ? bootShape() : bindingShape();
  const stiff = kind === 'boot' || kind === 'binding';
  const g = sculpt({ ...spec, cell: (spec.cell || (kind === 'glove' ? 0.0085 : 0.0125)) / detail, boneIndex: stiff ? null : BONE_INDEX });
  made.set(key, g);
  return g;
}
