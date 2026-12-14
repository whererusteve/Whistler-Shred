// The mountain: loads the real elevation grid and answers "how high is the
// snow here?" for the physics, and builds the 3D mesh you see.
import * as THREE from '../vendor/three.module.min.js';
import { Detail } from './detail.js';

async function loadPixels(url) {
  const blob = await fetch(url).then(r => { if (!r.ok) throw new Error(url); return r.blob(); });
  const img = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const canvas = document.createElement('canvas');
  canvas.width = img.width; canvas.height = img.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  return { w: img.width, h: img.height, px: ctx.getImageData(0, 0, img.width, img.height).data };
}

export async function loadTerrain(id) {
  const meta = await fetch(`data/${id}.json`).then(r => r.json());
  // Several courses share one mountain's height map (and forest map).
  const [hm, fm, lidar] = await Promise.all([
    loadPixels(`data/${meta.terrain || id}.png`),
    meta.forest ? loadPixels(`data/${meta.forest}.png`) : null,
    // Real lidar detail, where there is some (tools/build_lidar.py).
    meta.lidar ? Promise.all([fetch(`data/${meta.lidar}.json`).then(r => r.json()), loadPixels(`data/${meta.lidar}.png`)])
      .then(([m, img]) => ({ meta: m, px: img.px })) : null,
  ]);
  // Heights are packed in the PNG's red (high byte) and green (low byte).
  const raw = new Uint16Array(hm.w * hm.h);
  for (let i = 0; i < raw.length; i++) raw[i] = hm.px[i * 4] * 256 + hm.px[i * 4 + 1];
  const t = new Terrain(meta, raw);
  if (fm) {
    const f = new Uint8Array(fm.w * fm.h);
    for (let i = 0; i < f.length; i++) f[i] = fm.px[i * 4];
    t.setForest(f, fm.w, fm.h);
  }
  t.addDetail(lidar);
  return t;
}

export class Terrain {
  constructor(meta, raw) {
    this.meta = meta;
    this.W = meta.width;
    this.H = meta.height;
    this.cell = meta.cellSize;
    this.base = meta.minElevation; // game height 0 = lowest point on the map
    this.h = new Float32Array(raw.length);
    for (let i = 0; i < raw.length; i++) this.h[i] = raw[i] * meta.heightScale - this.base;
    this.h0 = this.h.slice();   // the plain heights, before small-scale detail
    this.sizeX = (this.W - 1) * this.cell;
    this.sizeZ = (this.H - 1) * this.cell;
    this.bumps = []; // jumps and other shapes added on top of the snow
    this.forest = null;
  }

  // Small-scale detail (detail.js). Its share that the 12 m grid can show is
  // added into the grid itself (h = h0 + dv), so the far mountain has its rolls too.
  addDetail(lidar) {
    this.detail = new Detail(this, lidar);
    this.dv = new Float32Array(this.h.length);
    this.updateDetail(0, 0, this.sizeX, this.sizeZ);
  }

  updateDetail(x0, z0, x1, z1) {
    const { W, H, cell } = this;
    const i0 = Math.max(0, Math.floor(x0 / cell)), i1 = Math.min(W - 1, Math.ceil(x1 / cell));
    const j0 = Math.max(0, Math.floor(z0 / cell)), j1 = Math.min(H - 1, Math.ceil(z1 / cell));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const k = j * W + i;
        this.dv[k] = this.detail.at(i * cell, j * cell);
        this.h[k] = this.h0[k] + this.dv[k];
      }
    }
    if (this.detail.textures) this.detail.textures.dv.needsUpdate = true;
  }

  // Smooth the made-up detail away around (x, z): lift stations, buildings, jumps.
  calm(x, z, r) {
    if (!this.detail) return;
    const a = this.detail.calm(x, z, r);
    this.updateDetail(a.x0, a.z0, a.x1, a.z1);
  }

  // The plain 12 m terrain, smoothly blended.
  plainSmooth(x, z) {
    const gx = Math.min(Math.max(x / this.cell, 0), this.W - 1.0001);
    const gz = Math.min(Math.max(z / this.cell, 0), this.H - 1.0001);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, W = this.W, h = this.h0;
    const a = h[j * W + i] + (h[j * W + i + 1] - h[j * W + i]) * fx;
    const b = h[(j + 1) * W + i] + (h[(j + 1) * W + i + 1] - h[(j + 1) * W + i]) * fx;
    return a + (b - a) * fz;
  }

  // Forest map: twice the resolution of the height grid, 0 = open, 255 = forest.
  setForest(data, w, h) {
    this.forest = data; this.fw = w; this.fh = h;
    this.fstep = this.cell / 2;
  }

  // How forested a spot is, 0 (open snow) to 1 (dense forest).
  forestAt(x, z) {
    if (!this.forest) return 0;
    const gx = Math.min(Math.max(x / this.fstep - 0.5, 0), this.fw - 1.001);
    const gz = Math.min(Math.max(z / this.fstep - 0.5, 0), this.fh - 1.001);
    const i = Math.floor(gx), j = Math.floor(gz), fx = gx - i, fz = gz - j, w = this.fw, f = this.forest;
    const a = f[j * w + i] + (f[j * w + i + 1] - f[j * w + i]) * fx;
    const b = f[(j + 1) * w + i] + (f[(j + 1) * w + i + 1] - f[(j + 1) * w + i]) * fx;
    return (a + (b - a) * fz) / 255;
  }

  at(i, j) {
    i = i < 0 ? 0 : i >= this.W ? this.W - 1 : i;
    j = j < 0 ? 0 : j >= this.H ? this.H - 1 : j;
    return this.h[j * this.W + i];
  }

  // Height of the snow surface: the 12 m grid as drawn far away (two triangles
  // per cell), plus the small-scale detail, as drawn near the rider.
  terrainHeight(x, z) {
    const gx = Math.min(Math.max(x / this.cell, 0), this.W - 1.0001);
    const gz = Math.min(Math.max(z / this.cell, 0), this.H - 1.0001);
    const i = Math.floor(gx), j = Math.floor(gz);
    const fx = gx - i, fz = gz - j, W = this.W, h = this.h0, k = j * W + i;
    const h00 = h[k], h10 = h[k + 1], h01 = h[k + W], h11 = h[k + W + 1];
    const base = fx + fz <= 1 ? h00 + (h10 - h00) * fx + (h01 - h00) * fz
      : h11 + (h01 - h11) * (1 - fx) + (h10 - h11) * (1 - fz);
    return this.detail ? base + this.detail.at(x, z) : base;
  }

  // Smoothly blended height, used for slope direction so the board
  // doesn't twitch at every triangle edge.
  smoothHeight(x, z) {
    const gx = Math.min(Math.max(x / this.cell, 0), this.W - 1.0001);
    const gz = Math.min(Math.max(z / this.cell, 0), this.H - 1.0001);
    const i = Math.floor(gx), j = Math.floor(gz);
    const fx = gx - i, fz = gz - j;
    const a = this.at(i, j) + (this.at(i + 1, j) - this.at(i, j)) * fx;
    const b = this.at(i, j + 1) + (this.at(i + 1, j + 1) - this.at(i, j + 1)) * fx;
    return a + (b - a) * fz;
  }

  bumpHeight(x, z) {
    let best = 0;
    for (const b of this.bumps) {
      const dx = x - b.x, dz = z - b.z;
      if (dx * dx + dz * dz > b.r2) continue;
      const v = b.height(dx, dz);
      if (v > best) best = v;
    }
    return best;
  }

  onBump(x, z) {
    return this.bumpHeight(x, z) > 0;
  }

  // What the rider actually stands on: snow plus any jump.
  groundHeight(x, z) {
    return this.terrainHeight(x, z) + this.bumpHeight(x, z);
  }

  normalAt(x, z, out = new THREE.Vector3()) {
    if (this.onBump(x, z)) {
      const e = 0.35;
      const dx = this.groundHeight(x + e, z) - this.groundHeight(x - e, z);
      const dz = this.groundHeight(x, z + e) - this.groundHeight(x, z - e);
      return out.set(-dx, 2 * e, -dz).normalize();
    }
    // The big slope from the smoothly blended grid (so the board doesn't twitch at
    // every triangle edge), plus the small-scale detail measured over 1.5 m.
    const e = this.cell * 0.5;
    let gx = (this.plainSmooth(x + e, z) - this.plainSmooth(x - e, z)) / (2 * e);
    let gz = (this.plainSmooth(x, z + e) - this.plainSmooth(x, z - e)) / (2 * e);
    if (this.detail) {
      const d = 0.75, D = this.detail;
      gx += (D.at(x + d, z) - D.at(x - d, z)) / (2 * d);
      gz += (D.at(x, z + d) - D.at(x, z - d)) / (2 * d);
    }
    return out.set(-gx, 1, -gz).normalize();
  }

  // The detail's textures and GLSL, for drawing the ground near the rider.
  detailGPU() {
    return this.detail.gpu(this.h0, this.dv, this.W, this.H);
  }

  slopeDegrees(x, z) {
    const n = this.normalAt(x, z);
    return THREE.MathUtils.radToDeg(Math.acos(Math.min(1, n.y)));
  }

  // Build the visible mountain in square chunks so the camera only draws the
  // parts in view. Each chunk comes in four levels of detail: full, then half,
  // quarter and eighth for chunks further and further away (Three.js LOD).
  buildMesh(material, chunk = 64, distances = [0, 450, 1100, 2600]) {
    const group = new THREE.Group();
    const { W, H } = this;
    for (let j0 = 0; j0 < H - 1; j0 += chunk) {
      for (let i0 = 0; i0 < W - 1; i0 += chunk) {
        const i1 = Math.min(i0 + chunk, W - 1), j1 = Math.min(j0 + chunk, H - 1);
        const lod = new THREE.LOD();
        distances.forEach((d, level) => {
          const mesh = new THREE.Mesh(this.chunkGeometry(i0, j0, i1, j1, 1 << level), material);
          mesh.receiveShadow = true;
          lod.addLevel(mesh, d);
        });
        // LOD measures distance from the object's position: put it at the chunk's centre.
        const c = lod.levels[0].object.geometry.boundingSphere.center.clone();
        lod.position.copy(c);
        for (const l of lod.levels) l.object.position.copy(c).negate();
        group.add(lod);
      }
    }
    return group;
  }

  chunkGeometry(i0, j0, i1, j1, step) {
    const { cell } = this;
    const n = new THREE.Vector3();
    // Columns and rows to use; always include the chunk's last edge so chunks meet.
    const cols = [], rows = [];
    for (let i = i0; i < i1; i += step) cols.push(i);
    cols.push(i1);
    for (let j = j0; j < j1; j += step) rows.push(j);
    rows.push(j1);
    const cw = cols.length, chh = rows.length;
    const pos = [], nor = [];
    for (const j of rows) {
      for (const i of cols) {
        pos.push(i * cell, this.at(i, j), j * cell);
        n.set(this.at(i - 1, j) - this.at(i + 1, j), 2 * cell,
          this.at(i, j - 1) - this.at(i, j + 1)).normalize();
        nor.push(n.x, n.y, n.z);
      }
    }
    const idx = [];
    for (let j = 0; j < chh - 1; j++) {
      for (let i = 0; i < cw - 1; i++) {
        const a = j * cw + i, b = a + 1, c = a + cw, d = c + 1;
        idx.push(a, c, b, b, c, d);
      }
    }
    // Skirt: a strip hanging down from the chunk's edge. Neighbouring chunks at
    // different detail don't line up exactly; the skirt hides the gaps.
    const drop = 6 * step;
    const edge = [];
    for (let i = 0; i < cw; i++) edge.push(i);
    for (let j = 1; j < chh; j++) edge.push(j * cw + cw - 1);
    for (let i = cw - 2; i >= 0; i--) edge.push((chh - 1) * cw + i);
    for (let j = chh - 2; j >= 0; j--) edge.push(j * cw);
    const base = pos.length / 3;
    edge.forEach((v, e) => {
      pos.push(pos[v * 3], pos[v * 3 + 1] - drop, pos[v * 3 + 2]);
      nor.push(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]);
      if (!e) return;
      const a = edge[e - 1], c = base + e - 1, d = base + e;
      idx.push(a, v, c, v, d, c, c, v, a, c, d, v); // both faces, so it shows from either side
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    g.computeBoundingSphere();
    return g;
  }
}
