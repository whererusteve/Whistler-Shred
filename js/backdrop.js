// The real mountains around the ski area: Blackcomb, Wedge, Black Tusk, the
// Tantalus Range, and every range out to the horizon.
//
// The heights come from public elevation data and the colours from a satellite
// photo, prepared by tools/build_backdrop.py (it also explains how). That tool
// lights the photo with the game's own sun ahead of time, so here the backdrop
// only has to be drawn: no lighting sums, which keeps it cheap.
//
// Two rings of terrain:
//   near: 40 x 40 km around the map, a point every 50 m, with the satellite photo
//   far:  240 x 240 km, a point every 1 km, coloured from the photo's statistics
//
// The backdrop is drawn first, with its own camera that sees 400 km. Then the
// depth buffer is cleared and the ski area is drawn over it with the main
// camera. The camera is always on the map, so nothing outside the map can stand
// in front of anything on it; inside the map the backdrop sits just under the
// real snow, as a stand-in for any part the main camera doesn't reach.
import * as THREE from '../vendor/three.module.min.js';
import { QUALITY } from './gfx.js';

async function image(url) {
  const img = new Image();
  img.src = url;
  await img.decode();
  return img;
}

// Heights are packed into a PNG: red is the high byte, green the low, in decimetres.
function heights(img) {
  const c = document.createElement('canvas');
  c.width = img.width; c.height = img.height;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(img, 0, 0);
  const px = ctx.getImageData(0, 0, img.width, img.height).data;
  const h = new Float32Array(img.width * img.height);
  for (let i = 0; i < h.length; i++) h[i] = (px[i * 4] * 256 + px[i * 4 + 1]) / 10;
  return { h, n: img.width };
}

function photo(img, renderer) {
  const t = new THREE.Texture(img);
  t.colorSpace = THREE.SRGBColorSpace;
  t.flipY = false;                 // first row of the image = north edge
  t.anisotropy = renderer.capabilities.getMaxAnisotropy();   // stays sharp at a glancing angle
  t.needsUpdate = true;
  return t;
}

// A square grid of heights as a mesh, cut into blocks so that blocks behind the
// camera are skipped. every = use every Nth point (2 on phones).
function grid(group, mat, { h, n }, area, base, every = 1, sink = null) {
  const cells = Math.floor((n - 1) / every), B = 50;
  for (let cj = 0; cj < cells; cj += B) {
    for (let ci = 0; ci < cells; ci += B) {
      const w = Math.min(B, cells - ci) + 1, d = Math.min(B, cells - cj) + 1;
      const pos = new Float32Array(w * d * 3), uv = new Float32Array(w * d * 2);
      for (let j = 0; j < d; j++) {
        for (let i = 0; i < w; i++) {
          const gi = (ci + i) * every, gj = (cj + j) * every, k = j * w + i;
          const x = area.x0 + gi * area.step, z = area.z0 + gj * area.step;
          pos[k * 3] = x;
          pos[k * 3 + 1] = h[gj * n + gi] - base - (sink ? sink(x, z) : 0);
          pos[k * 3 + 2] = z;
          uv[k * 2] = gi / (n - 1); uv[k * 2 + 1] = gj / (n - 1);
        }
      }
      const idx = [];
      for (let j = 0; j < d - 1; j++) {
        for (let i = 0; i < w - 1; i++) {
          const a = j * w + i, b = a + 1, c = a + w, e = c + 1;
          idx.push(a, c, b, b, c, e);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeBoundingSphere();
      group.add(new THREE.Mesh(g, mat));
    }
  }
}

// A curtain hanging down from the near ring's outer edge, so no gap shows
// between it and the coarser far ring behind.
function skirt(group, mat, { h, n }, area, base, drop = 600) {
  const pos = [], uv = [], idx = [];
  const edge = [];
  for (let i = 0; i < n - 1; i++) edge.push([i, 0]);
  for (let j = 0; j < n - 1; j++) edge.push([n - 1, j]);
  for (let i = n - 1; i > 0; i--) edge.push([i, n - 1]);
  for (let j = n - 1; j >= 0; j--) edge.push([0, j]);
  for (const [i, j] of edge) {
    const x = area.x0 + i * area.step, z = area.z0 + j * area.step, y = h[j * n + i] - base;
    pos.push(x, y, z, x, y - drop, z);
    uv.push(i / (n - 1), j / (n - 1), i / (n - 1), j / (n - 1));
  }
  for (let k = 0; k < edge.length - 1; k++) {
    const a = k * 2;
    idx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeBoundingSphere();
  group.add(new THREE.Mesh(g, mat));
}

export class Backdrop {
  constructor(sky, fog) {
    this.scene = new THREE.Scene();
    this.scene.fog = fog;
    this.scene.add(sky);
    // Sees from 40 m to 400 km; the ski area itself is drawn by the main camera.
    this.camera = new THREE.PerspectiveCamera(55, 1, 40, 400000);
  }

  // Load and build. Resolves with the ski area's own satellite photo, for the
  // ground material.
  async load(terrain, renderer) {
    const dir = 'data/';
    const meta = await fetch(`${dir}backdrop.json`).then(r => r.json());
    const [nh, nc, fh, fc, mp] = await Promise.all(
      ['backdrop.png', 'backdrop.jpg', 'backdrop-far.png', 'backdrop-far.jpg', `${terrain.meta.terrain || 'whistler'}-photo.jpg`]
        .map(f => image(dir + f)));
    const base = terrain.base, L = meta.lightScale;
    // The photos hold light divided by L (so bright snow fits in a JPEG); multiply back.
    const material = img => new THREE.MeshBasicMaterial({ map: photo(img, renderer), color: new THREE.Color(L, L, L) });

    const near = material(nc), far = material(fc);
    near.side = THREE.DoubleSide;   // for the skirt
    const group = new THREE.Group();
    grid(group, near, heights(nh), meta.near, base, QUALITY.backdropStep);
    skirt(group, near, heights(nh), meta.near, base);
    // The far ring's outer edge sinks out of sight, so it never shows as an edge.
    const cx = meta.far.x0 + meta.far.size / 2, cz = meta.far.z0 + meta.far.size / 2;
    const sink = (x, z) => {
      const r = Math.max(Math.abs(x - cx), Math.abs(z - cz)) / (meta.far.size / 2);
      const t = Math.min(1, Math.max(0, (r - 0.8) / 0.2));
      return 4000 * t * t * (3 - 2 * t);
    };
    grid(group, far, heights(fh), meta.far, base, 1, sink);
    this.scene.add(group);
    this.credit = meta.source;
    return photo(mp, renderer);
  }

  // Draw the backdrop as seen from the main camera.
  render(renderer, camera) {
    const c = this.camera;
    c.position.copy(camera.position);
    c.quaternion.copy(camera.quaternion);
    if (c.fov !== camera.fov || c.aspect !== camera.aspect) {
      c.fov = camera.fov; c.aspect = camera.aspect;
      c.updateProjectionMatrix();
    }
    renderer.render(this.scene, c);
  }
}
