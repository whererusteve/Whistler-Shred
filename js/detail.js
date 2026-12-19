// Small-scale terrain: the rolls, knolls, bumps and run edges that are too small
// for the 12 m height map.
//
// The height map comes from the 1:20,000 topo sheet, whose contour lines are
// 20 m apart, so anything smaller than about 25 m across simply isn't in it and
// the runs ride flat. This adds it back:
//   - rolls and knolls everywhere, 16-64 m across, bigger on steeper ground;
//   - small bumps (3-6 m) where the slope is too steep to groom, and on rock;
//   - deeper snow in the forest than on the packed runs, so every run has soft
//     edges to bank off;
//   - and real lidar (laser survey) detail where we have it: Creekside, for now
//     (see tools/build_lidar.py). There it replaces the made-up detail.
// Around lift stations, buildings and jumps the made-up detail is calmed away.
//
// The same sums run in two places: here in JavaScript, for the physics, and on
// the graphics card (the GLSL at the bottom), for the ground near the rider. So
// what you see is what you ride.
import * as THREE from '../vendor/three.module.min.js';

// Repeating noise tiles: size (texels), metres per texel, and the layers they're
// made of (how many blobs across the tile, and how strong).
const ROLL = { n: 256, texel: 2, layers: [[8, 1], [16, 0.5], [32, 0.22]] };   // 512 m tile: 64, 32, 16 m rolls
const BUMP = { n: 128, texel: 0.5, layers: [[10, 1], [21, 0.35]] };           // 64 m tile: 6.4 and 3 m bumps
// A second, turned and smaller copy of the rolls hides the tile's repeat.
const TURN = [0.809 * 1.3, -0.588 * 1.3, 0.588 * 1.3, 0.809 * 1.3, 137, 291];
// How much detail, kept per 6 m patch as bytes: metres = byte x scale.
const SCALE = { roll: 0.01, bump: 0.002, lift: 0.005 };

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

function tile({ n, layers }, seed) {
  const out = new Float32Array(n * n);
  let s = seed >>> 0;
  const rnd = () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (const [cells, weight] of layers) {
    const L = Float32Array.from({ length: cells * cells }, rnd);
    for (let y = 0; y < n; y++) {
      const gy = y * cells / n, j = Math.floor(gy), fy = gy - j, sy = fy * fy * (3 - 2 * fy), j1 = (j + 1) % cells;
      for (let x = 0; x < n; x++) {
        const gx = x * cells / n, i = Math.floor(gx), fx = gx - i, sx = fx * fx * (3 - 2 * fx), i1 = (i + 1) % cells;
        const a = L[j * cells + i] + (L[j * cells + i1] - L[j * cells + i]) * sx;
        const b = L[j1 * cells + i] + (L[j1 * cells + i1] - L[j1 * cells + i]) * sx;
        out[y * n + x] += (a + (b - a) * sy - 0.5) * weight;
      }
    }
  }
  // Scale so the typical height is 1: an amplitude of 0.8 means rolls of about 0.8 m.
  let m = 0, v = 0;
  for (const x of out) m += x;
  m /= out.length;
  for (const x of out) v += (x - m) ** 2;
  const sd = Math.sqrt(v / out.length);
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - m) / sd;
  return out;
}

// Bilinear sample of a repeating tile at texel position (x, z).
function wrap(t, n, x, z) {
  x -= n * Math.floor(x / n); z -= n * Math.floor(z / n);
  const i = Math.min(Math.floor(x), n - 1), j = Math.min(Math.floor(z), n - 1);
  const fx = x - i, fz = z - j, i1 = i + 1 === n ? 0 : i + 1, j1 = j + 1 === n ? 0 : j + 1;
  const a = t[j * n + i] + (t[j * n + i1] - t[j * n + i]) * fx;
  const b = t[j1 * n + i] + (t[j1 * n + i1] - t[j1 * n + i]) * fx;
  return a + (b - a) * fz;
}

function blur(a, w, h, passes) {
  let src = a, dst = new Float32Array(a.length);
  for (let p = 0; p < passes; p++) {
    for (let j = 0; j < h; j++) {
      for (let i = 0; i < w; i++) {
        let s = 0;
        for (let dj = -1; dj <= 1; dj++) {
          const jj = Math.min(h - 1, Math.max(0, j + dj)) * w;
          for (let di = -1; di <= 1; di++) s += src[jj + Math.min(w - 1, Math.max(0, i + di))];
        }
        dst[j * w + i] = s / 9;
      }
    }
    [src, dst] = [dst, src];
  }
  return src;
}

export class Detail {
  // terrain: its plain heights (h0) and forest map; lidar: { meta, px } or null.
  constructor(terrain, lidar) {
    this.t = terrain;
    this.roll = tile(ROLL, 11);
    this.bump = tile(BUMP, 23);
    this.fw = terrain.fw || terrain.W * 2;
    this.fh = terrain.fh || terrain.H * 2;
    this.fs = terrain.cell / 2;
    this.lidar = null;
    if (lidar) {
      const { meta, px } = lidar, n = meta.width * meta.height;
      const d = new Float32Array(n), w = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        d[i] = (px[i * 4] * 256 + px[i * 4 + 1] - 32768) / 100;
        w[i] = px[i * 4 + 2] / 255;
      }
      this.lidar = { ...meta, d, w };
    }
    this.bake();
  }

  // How much of each kind of detail, every 6 m, from the slope and the forest.
  bake() {
    const { t, fw, fh, fs } = this, n = fw * fh;
    const roll = new Float32Array(n), bump = new Float32Array(n), wood = new Float32Array(n);
    for (let j = 0; j < fh; j++) {
      for (let i = 0; i < fw; i++) {
        const k = j * fw + i, x = (i + 0.5) * fs, z = (j + 0.5) * fs;
        const gx = (t.plainSmooth(x + fs, z) - t.plainSmooth(x - fs, z)) / (2 * fs);
        const gz = (t.plainSmooth(x, z + fs) - t.plainSmooth(x, z - fs)) / (2 * fs);
        const slope = Math.atan(Math.hypot(gx, gz)) * 57.2958;
        const f = t.forest ? t.forest[k] / 255 : 0;
        // Open snow: gentle rolls on groomers, bigger on steeps, lumpy on rock.
        let r = 0.8 + 0.45 * smooth(10, 35, slope) + 0.5 * smooth(38, 50, slope);
        let b = 0.08 + 0.22 * smooth(24, 36, slope) + 0.15 * smooth(38, 50, slope);
        // Forest floor: rolls, and lumps from stumps and tree wells. Valley flats stay flat.
        r = r + (0.45 - r) * f;
        b = b + (0.14 - b) * f;
        const flat = smooth(2, 6, slope);
        roll[k] = r * (0.25 + 0.75 * flat);
        bump[k] = b * flat;
        wood[k] = f;
        // Where there's real lidar, use it instead.
        const lw = this.lidarAt(x, z, true);
        roll[k] *= 1 - lw; bump[k] *= 1 - lw;
      }
    }
    // Soften, so detail fades in and out rather than switching at each 6 m patch.
    const R = blur(roll, fw, fh, 2), B = blur(bump, fw, fh, 2), F = blur(wood, fw, fh, 3);
    this.amp = new Uint8Array(n * 4);
    for (let k = 0; k < n; k++) {
      this.amp[k * 4] = Math.round(Math.min(255, R[k] / SCALE.roll));
      this.amp[k * 4 + 1] = Math.round(Math.min(255, B[k] / SCALE.bump));
      // Deeper snow in the forest (unpacked) than on the runs: up to 0.8 m.
      this.amp[k * 4 + 2] = Math.round(Math.min(255, smooth(0.15, 0.85, F[k]) * 0.8 / SCALE.lift));
    }
  }

  // Lidar detail in metres at (x, z), or its trust (0-1) if weight is true.
  lidarAt(x, z, weight = false) {
    const L = this.lidar;
    if (!L) return 0;
    const gx = (x - L.x0) / L.step, gz = (z - L.z0) / L.step;
    if (gx < 0 || gz < 0 || gx >= L.width - 1 || gz >= L.height - 1) return 0;
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, a = weight ? L.w : L.d, w = L.width;
    const p = a[j * w + i] + (a[j * w + i + 1] - a[j * w + i]) * fx;
    const q = a[(j + 1) * w + i] + (a[(j + 1) * w + i + 1] - a[(j + 1) * w + i]) * fx;
    return p + (q - p) * fz;
  }

  // Height of the detail at (x, z), in metres, added to the plain terrain.
  at(x, z) {
    const { fw, fh, fs, amp: A } = this;
    const gx = Math.min(Math.max(x / fs - 0.5, 0), fw - 1.001);
    const gz = Math.min(Math.max(z / fs - 0.5, 0), fh - 1.001);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j;
    const k00 = (j * fw + i) * 4, k10 = k00 + 4, k01 = k00 + fw * 4, k11 = k01 + 4;
    const bil = c => {
      const a = A[k00 + c] + (A[k10 + c] - A[k00 + c]) * fx;
      const b = A[k01 + c] + (A[k11 + c] - A[k01 + c]) * fx;
      return a + (b - a) * fz;
    };
    const r = bil(0) * SCALE.roll, b = bil(1) * SCALE.bump;
    let d = bil(2) * SCALE.lift + this.lidarAt(x, z);
    if (r > 0) {
      const u = (TURN[0] * x + TURN[1] * z + TURN[4]) / ROLL.texel, v = (TURN[2] * x + TURN[3] * z + TURN[5]) / ROLL.texel;
      d += r * (0.75 * wrap(this.roll, ROLL.n, x / ROLL.texel, z / ROLL.texel) + 0.55 * wrap(this.roll, ROLL.n, u, v));
    }
    if (b > 0) d += b * wrap(this.bump, BUMP.n, x / BUMP.texel, z / BUMP.texel);
    return d;
  }

  // Calm the made-up detail within r metres of (x, z) (fading out to 1.6 r), for
  // lift stations, buildings and jumps. Returns the area changed.
  calm(x, z, r) {
    const { fw, fh, fs, amp } = this, R = r * 1.6;
    const i0 = Math.max(0, Math.floor((x - R) / fs)), i1 = Math.min(fw - 1, Math.ceil((x + R) / fs));
    const j0 = Math.max(0, Math.floor((z - R) / fs)), j1 = Math.min(fh - 1, Math.ceil((z + R) / fs));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = smooth(r, R, Math.hypot((i + 0.5) * fs - x, (j + 0.5) * fs - z));
        const q = (j * fw + i) * 4;
        amp[q] = Math.round(amp[q] * k);
        amp[q + 1] = Math.round(amp[q + 1] * k);
      }
    }
    if (this.textures) this.textures.amp.needsUpdate = true;
    return { x0: x - R - fs, z0: z - R - fs, x1: x + R + fs, z1: z + R + fs };
  }

  // ---------- On the graphics card ----------
  // Textures holding everything above, and the same sums in GLSL. The terrain's
  // plain heights (h0) and the detail baked into its 12 m grid (dv) come too.
  gpu(h0, dv, W, H) {
    if (!this.textures) {
      const tex = (data, w, h, format, type) => {
        const t = new THREE.DataTexture(data, w, h, format, type);
        t.minFilter = t.magFilter = THREE.NearestFilter;
        t.generateMipmaps = false;
        t.needsUpdate = true;
        return t;
      };
      const R = THREE.RedFormat, F = THREE.FloatType;
      const L = this.lidar;
      this.textures = {
        h0: tex(h0, W, H, R, F), dv: tex(dv, W, H, R, F),
        amp: tex(this.amp, this.fw, this.fh, THREE.RGBAFormat, THREE.UnsignedByteType),
        roll: tex(this.roll, ROLL.n, ROLL.n, R, F), bump: tex(this.bump, BUMP.n, BUMP.n, R, F),
        lidar: L ? tex(L.d, L.width, L.height, R, F) : tex(new Float32Array(1), 1, 1, R, F),
      };
    }
    const T = this.textures, L = this.lidar;
    const uniforms = {
      tH0: { value: T.h0 }, tDv: { value: T.dv }, tAmp: { value: T.amp },
      tRoll: { value: T.roll }, tBump: { value: T.bump }, tLidar: { value: T.lidar },
      tLidarArea: { value: L ? new THREE.Vector4(L.x0, L.z0, L.step, 1) : new THREE.Vector4(0, 0, 1, 0) },
      tCell: { value: this.t.cell },
    };
    const f = v => v.toFixed(6);
    const glsl = `
      uniform sampler2D tH0, tDv, tAmp, tRoll, tBump, tLidar;
      uniform vec4 tLidarArea; uniform float tCell;
      float tAt(sampler2D t, int i, int j) { return texelFetch(t, ivec2(i, j), 0).r; }
      // The 12 m grid, as two triangles per cell (exactly as the coarse mesh is drawn).
      float tTri(sampler2D t, vec2 p) {
        vec2 n = vec2(textureSize(t, 0));
        vec2 g = clamp(p / tCell, vec2(0.0), n - 1.0001);
        int i = int(floor(g.x)), j = int(floor(g.y)); vec2 fr = g - vec2(i, j);
        float h00 = tAt(t, i, j), h10 = tAt(t, i + 1, j), h01 = tAt(t, i, j + 1), h11 = tAt(t, i + 1, j + 1);
        if (fr.x + fr.y <= 1.0) return h00 + (h10 - h00) * fr.x + (h01 - h00) * fr.y;
        return h11 + (h01 - h11) * (1.0 - fr.x) + (h10 - h11) * (1.0 - fr.y);
      }
      // The 12 m grid, smoothly blended (for shading).
      float tBil(sampler2D t, vec2 p) {
        vec2 n = vec2(textureSize(t, 0));
        vec2 g = clamp(p / tCell, vec2(0.0), n - 1.0001);
        int i = int(floor(g.x)), j = int(floor(g.y)); vec2 fr = g - vec2(i, j);
        float a = mix(tAt(t, i, j), tAt(t, i + 1, j), fr.x), b = mix(tAt(t, i, j + 1), tAt(t, i + 1, j + 1), fr.x);
        return mix(a, b, fr.y);
      }
      float tWrap(sampler2D t, vec2 g) {
        int n = textureSize(t, 0).x; float fn = float(n);
        g -= fn * floor(g / fn);
        int i = min(int(floor(g.x)), n - 1), j = min(int(floor(g.y)), n - 1); vec2 fr = g - vec2(i, j);
        int i1 = i + 1 == n ? 0 : i + 1, j1 = j + 1 == n ? 0 : j + 1;
        float a = mix(tAt(t, i, j), tAt(t, i1, j), fr.x), b = mix(tAt(t, i, j1), tAt(t, i1, j1), fr.x);
        return mix(a, b, fr.y);
      }
      float tLidarAt(vec2 p) {
        if (tLidarArea.w < 0.5) return 0.0;
        vec2 n = vec2(textureSize(tLidar, 0));
        vec2 g = (p - tLidarArea.xy) / tLidarArea.z;
        if (g.x < 0.0 || g.y < 0.0 || g.x >= n.x - 1.0 || g.y >= n.y - 1.0) return 0.0;
        int i = int(floor(g.x)), j = int(floor(g.y)); vec2 fr = g - vec2(i, j);
        float a = mix(tAt(tLidar, i, j), tAt(tLidar, i + 1, j), fr.x), b = mix(tAt(tLidar, i, j + 1), tAt(tLidar, i + 1, j + 1), fr.x);
        return mix(a, b, fr.y);
      }
      float tDetail(vec2 p) {
        vec2 n = vec2(textureSize(tAmp, 0));
        vec2 g = clamp(p / ${f(this.fs)} - 0.5, vec2(0.0), n - 1.001);
        ivec2 c = ivec2(floor(g)); vec2 fr = g - vec2(c);
        vec4 A = mix(mix(texelFetch(tAmp, c, 0), texelFetch(tAmp, c + ivec2(1, 0), 0), fr.x),
                     mix(texelFetch(tAmp, c + ivec2(0, 1), 0), texelFetch(tAmp, c + ivec2(1, 1), 0), fr.x), fr.y) * 255.0;
        float d = A.b * ${f(SCALE.lift)} + tLidarAt(p);
        vec2 q = vec2(${f(TURN[0])} * p.x + ${f(TURN[1])} * p.y + ${f(TURN[4])}, ${f(TURN[2])} * p.x + ${f(TURN[3])} * p.y + ${f(TURN[5])});
        d += A.r * ${f(SCALE.roll)} * (0.75 * tWrap(tRoll, p / ${f(ROLL.texel)}) + 0.55 * tWrap(tRoll, q / ${f(ROLL.texel)}));
        d += A.g * ${f(SCALE.bump)} * tWrap(tBump, p / ${f(BUMP.texel)});
        return d;
      }`;
    return { uniforms, glsl };
  }
}
