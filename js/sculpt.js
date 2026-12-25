// A small sculpting kit: describe a shape as "how far is this point from the
// surface?" and get back a smooth mesh.
//
// The rider's clothes are made this way. A sleeve is a tapered tube, a shoulder
// is a ball, and `smin` melts them together the way cloth hangs over a body, so
// there are no visible joints. Folds are pushed into the shape with noise. The
// mesh is made once when you pick an outfit, then bent by the skeleton.

// ---------- Distances ----------
// Each returns metres from the surface: negative inside, positive outside.
export const clamp01 = t => (t < 0 ? 0 : t > 1 ? 1 : t);
export const mix = (a, b, t) => a + (b - a) * t;
export const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

// Melt two shapes together over a distance k.
export function smin(a, b, k) {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
// Carve shape b out of shape a, with a softened edge.
export const carve = (a, b, k = 0.006) => -smin(-a, b, k);

// A tube from a to b whose thickness runs from ra to rb. `flat` squashes it:
// { axis: [x, y, z], by: 0.7 } makes it 70% as thick along that direction.
export function tube(a, b, ra, rb, flat = null) {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2], l2 = bx * bx + by * by + bz * bz || 1e-9;
  return (x, y, z) => {
    let px = x - a[0], py = y - a[1], pz = z - a[2];
    const t = clamp01((px * bx + py * by + pz * bz) / l2);
    px -= bx * t; py -= by * t; pz -= bz * t;
    let s = 1;
    if (flat) {
      const u = flat.axis, d = px * u[0] + py * u[1] + pz * u[2], k = d * (1 / flat.by - 1);
      px += u[0] * k; py += u[1] * k; pz += u[2] * k; s = flat.by < 1 ? 0.5 + flat.by * 0.5 : 1;
    }
    return (Math.sqrt(px * px + py * py + pz * pz) - (ra + (rb - ra) * t)) * s;
  };
}
export function ellipsoid(c, r) {
  const m = Math.min(r[0], r[1], r[2]);
  return (x, y, z) => {
    const px = (x - c[0]) / r[0], py = (y - c[1]) / r[1], pz = (z - c[2]) / r[2];
    const k0 = Math.sqrt(px * px + py * py + pz * pz);
    const qx = px / r[0], qy = py / r[1], qz = pz / r[2], k1 = Math.sqrt(qx * qx + qy * qy + qz * qz);
    return k1 < 1e-6 ? -m : k0 * (k0 - 1) / k1;
  };
}
export function box(c, half, round = 0.01) {
  return (x, y, z) => {
    const qx = Math.abs(x - c[0]) - half[0] + round, qy = Math.abs(y - c[1]) - half[1] + round, qz = Math.abs(z - c[2]) - half[2] + round;
    const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
    return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - round;
  };
}

// ---------- Noise, for folds ----------
function h3(i, j, k) {
  let h = Math.imul(i, 374761393) ^ Math.imul(j, 668265263) ^ Math.imul(k, 1440670441);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 2147483648 - 1;
}
export function noise3(x, y, z) {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let fx = x - i, fy = y - j, fz = z - k;
  fx = fx * fx * (3 - 2 * fx); fy = fy * fy * (3 - 2 * fy); fz = fz * fz * (3 - 2 * fz);
  const a = mix(mix(h3(i, j, k), h3(i + 1, j, k), fx), mix(h3(i, j + 1, k), h3(i + 1, j + 1, k), fx), fy);
  const b = mix(mix(h3(i, j, k + 1), h3(i + 1, j, k + 1), fx), mix(h3(i, j + 1, k + 1), h3(i + 1, j + 1, k + 1), fx), fy);
  return mix(a, b, fz);
}
// Cloth folds are long and thin with a sharp crest: noise folded over itself.
export const crease = (x, y, z) => { const n = 1 - Math.abs(noise3(x, y, z)) * 1.6; return n > 0 ? n * n : 0; };

// ---------- Shape → mesh ----------
// parts: [{ d: distance function, bone: name or (x,y,z) => {name: weight}, k: melt distance }]
// shape(x, y, z, d) can then push the surface in and out (folds) or carve it.
// Uses "surface nets": put one point in every small cube the surface passes
// through, join neighbours with squares, then slide each point onto the surface.
export function sculpt({ parts, shape = null, min, max, cell = 0.012, boneIndex = null, blend = 0.02 }) {
  const body = (x, y, z) => {
    let d = parts[0].d(x, y, z);
    for (let i = 1; i < parts.length; i++) d = smin(d, parts[i].d(x, y, z), parts[i].k || 0.03);
    return d;
  };
  const f = shape ? (x, y, z) => shape(x, y, z, body(x, y, z)) : body;
  const nx = Math.ceil((max[0] - min[0]) / cell) + 1, ny = Math.ceil((max[1] - min[1]) / cell) + 1, nz = Math.ceil((max[2] - min[2]) / cell) + 1;
  const D = new Float32Array(nx * ny * nz);
  const id = (i, j, k) => (k * ny + j) * nx + i;
  // Most of the box is empty: test blocks first, and only fill in the ones near the surface.
  const B = 4, reach = B * cell * 0.87 + 0.02;
  for (let k0 = 0; k0 < nz; k0 += B) for (let j0 = 0; j0 < ny; j0 += B) for (let i0 = 0; i0 < nx; i0 += B) {
    const c = f(min[0] + (i0 + 1.5) * cell, min[1] + (j0 + 1.5) * cell, min[2] + (k0 + 1.5) * cell);
    const near = Math.abs(c) < reach;
    for (let k = k0; k < Math.min(k0 + B, nz); k++) for (let j = j0; j < Math.min(j0 + B, ny); j++) for (let i = i0; i < Math.min(i0 + B, nx); i++) {
      D[id(i, j, k)] = near ? f(min[0] + i * cell, min[1] + j * cell, min[2] + k * cell) : c;
    }
  }
  const pos = [], idx = [], at = new Int32Array(nx * ny * nz).fill(-1);
  const E = [[0, 1], [0, 2], [0, 4], [1, 3], [1, 5], [2, 3], [2, 6], [3, 7], [4, 5], [4, 6], [5, 7], [6, 7]];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) { v[c] = D[id(i + (c & 1), j + (c >> 1 & 1), k + (c >> 2))]; if (v[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let x = 0, y = 0, z = 0, n = 0;
    for (const [a, b] of E) {
      if ((v[a] < 0) === (v[b] < 0)) continue;
      const t = v[a] / (v[a] - v[b]);
      x += mix(a & 1, b & 1, t); y += mix(a >> 1 & 1, b >> 1 & 1, t); z += mix(a >> 2, b >> 2, t); n++;
    }
    at[id(i, j, k)] = pos.length / 3;
    pos.push(min[0] + (i + x / n) * cell, min[1] + (j + y / n) * cell, min[2] + (k + z / n) * cell);
  }
  const quad = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c); else idx.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const s = D[id(i, j, k)] < 0;
    if (s !== D[id(i + 1, j, k)] < 0) quad(at[id(i, j - 1, k - 1)], at[id(i, j, k - 1)], at[id(i, j, k)], at[id(i, j - 1, k)], !s);
    if (s !== D[id(i, j + 1, k)] < 0) quad(at[id(i - 1, j, k - 1)], at[id(i - 1, j, k)], at[id(i, j, k)], at[id(i, j, k - 1)], !s);
    if (s !== D[id(i, j, k + 1)] < 0) quad(at[id(i - 1, j - 1, k)], at[id(i, j - 1, k)], at[id(i, j, k)], at[id(i - 1, j, k)], !s);
  }
  // Slide each point onto the true surface, and read off which way it faces.
  const count = pos.length / 3, P = new Float32Array(pos), N = new Float32Array(count * 3), e = Math.min(0.004, cell * 0.4);
  for (let q = 0; q < count; q++) {
    let x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2], gx = 0, gy = 0, gz = 0;
    for (let pass = 0; pass < 2; pass++) {
      gx = f(x + e, y, z) - f(x - e, y, z); gy = f(x, y + e, z) - f(x, y - e, z); gz = f(x, y, z + e) - f(x, y, z - e);
      const l = Math.hypot(gx, gy, gz) || 1;
      if (pass === 0) {
        const d = Math.max(-cell * 0.6, Math.min(cell * 0.6, f(x, y, z) / Math.max(0.5, l / (2 * e))));
        x -= gx / l * d; y -= gy / l * d; z -= gz / l * d;
      } else { N[q * 3] = gx / l; N[q * 3 + 1] = gy / l; N[q * 3 + 2] = gz / l; }
    }
    P[q * 3] = x; P[q * 3 + 1] = y; P[q * 3 + 2] = z;
  }
  const out = { position: P, normal: N, index: count > 65535 ? new Uint32Array(idx) : new Uint16Array(idx) };
  // Skin: each point follows the bones of the parts nearest to it.
  if (boneIndex) {
    const si = new Uint8Array(count * 4), sw = new Float32Array(count * 4), acc = new Float64Array(Object.keys(boneIndex).length), ds = [];
    for (let q = 0; q < count; q++) {
      const x = P[q * 3], y = P[q * 3 + 1], z = P[q * 3 + 2];
      acc.fill(0);
      let dm = 1e9;
      for (let i = 0; i < parts.length; i++) { ds[i] = parts[i].d(x, y, z); if (ds[i] < dm) dm = ds[i]; }
      for (let i = 0; i < parts.length; i++) {
        const w = Math.exp(-(ds[i] - dm) / blend);
        if (w < 0.004) continue;
        const b = parts[i].bone;
        if (typeof b === 'string') acc[boneIndex[b]] += w;
        else { const m = b(x, y, z); for (const name in m) acc[boneIndex[name]] += w * m[name]; }
      }
      let total = 0;
      for (let s = 0; s < 4; s++) {
        let bi = 0; for (let b = 1; b < acc.length; b++) if (acc[b] > acc[bi]) bi = b;
        si[q * 4 + s] = bi; sw[q * 4 + s] = acc[bi]; total += acc[bi]; acc[bi] = 0;
      }
      for (let s = 0; s < 4; s++) sw[q * 4 + s] /= total || 1;
    }
    out.skinIndex = si; out.skinWeight = sw;
  }
  return out;
}
