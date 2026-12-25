// The round map in the corner (the 1.5 km around you, north up) and the big map
// of the whole mountain, where you can pick a place to drop in.
import { LOW } from './gfx.js';

const AROUND = 1500;      // metres across on the small map
export class MountainMap {
  constructor(terrain, course) {
    this.terrain = terrain; this.course = course;
    // Shaded relief: light from the north-west like a printed map, forest in green.
    const step = 2, w = Math.floor(terrain.W / step), h = Math.floor(terrain.H / step), up = 2;
    const small = document.createElement('canvas'); small.width = w; small.height = h;
    const g0 = small.getContext('2d'), img = g0.createImageData(w, h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
      const a = i * step, b = j * step, dx = terrain.at(a + 1, b) - terrain.at(a - 1, b), dz = terrain.at(a, b + 1) - terrain.at(a, b - 1);
      const shade = Math.max(0.45, Math.min(1.12, 0.92 + (dx + dz) * 0.022)), f = terrain.forestAt(a * terrain.cell, b * terrain.cell), k = (j * w + i) * 4;
      img.data[k] = (243 - 150 * f) * shade; img.data[k + 1] = (247 - 112 * f) * shade; img.data[k + 2] = (252 - 150 * f) * shade; img.data[k + 3] = 255;
    }
    g0.putImageData(img, 0, 0);
    this.base = document.createElement('canvas'); this.base.width = w * up; this.base.height = h * up;
    const g = this.base.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(small, 0, 0, w * up, h * up);
    this.k = up / step / terrain.cell;                 // map pixels per metre
    const P = p => [p.x * this.k, p.z * this.k];
    // Contour lines every 100 m
    g.strokeStyle = 'rgba(70, 88, 120, 0.30)'; g.lineWidth = 0.8; g.beginPath();
    const at = (i, j) => terrain.at(Math.min(terrain.W - 1, i * step), Math.min(terrain.H - 1, j * step)) + terrain.base;
    for (let j = 0; j < h - 1; j++) for (let i = 0; i < w - 1; i++) {
      const c = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)], lo = Math.min(...c), hi = Math.max(...c);
      for (let L = Math.ceil(lo / 100) * 100; L < hi; L += 100) {
        const pts = [], edge = (a, b, x0, y0, x1, y1) => { if ((a < L) !== (b < L)) { const t = (L - a) / (b - a); pts.push([(i + x0 + (x1 - x0) * t + 0.5) * up, (j + y0 + (y1 - y0) * t + 0.5) * up]); } };
        edge(c[0], c[1], 0, 0, 1, 0); edge(c[1], c[2], 1, 0, 1, 1); edge(c[2], c[3], 1, 1, 0, 1); edge(c[3], c[0], 0, 1, 0, 0);
        if (pts.length > 1) { g.moveTo(...pts[0]); g.lineTo(...pts[1]); }
      }
    }
    g.stroke();
    const line = pts => { g.beginPath(); pts.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p)))); g.stroke(); };
    g.lineJoin = 'round';
    if (course.route) { g.strokeStyle = '#ff5a1f'; g.lineWidth = 4; line(course.route.p); }
    g.strokeStyle = '#c4183a'; g.lineWidth = 2.2;
    for (const L of course.lifts.lifts) { line(L.st); g.fillStyle = '#c4183a'; for (const s of L.st) { g.beginPath(); g.arc(...P(s), 3.4, 0, 7); g.fill(); } }
    for (const [list, color] of [[course.kickers, '#1551d6'], [course.slides, '#8a2be2']]) { g.fillStyle = color; for (const f of list) { g.beginPath(); g.arc(...P(f), 2.6, 0, 7); g.fill(); } }
    this.cv = document.getElementById('minimap'); this.cv.width = this.cv.height = LOW ? 192 : 264; this.ctx = this.cv.getContext('2d');
  }
  arrow(ctx, x, y, f, s) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(Math.atan2(f.x, -f.z));
    ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s * 0.68, s * 0.75); ctx.lineTo(0, s * 0.38); ctx.lineTo(-s * 0.68, s * 0.75); ctx.closePath();
    ctx.fillStyle = '#0b1626'; ctx.strokeStyle = '#fff'; ctx.lineWidth = s * 0.28; ctx.lineJoin = 'round'; ctx.stroke(); ctx.fill(); ctx.restore();
  }
  draw(rider, ghost) {
    const { ctx, cv, k } = this, n = cv.width, src = AROUND * k, x = rider.p.x * k, y = rider.p.z * k, z = n / src;
    ctx.fillStyle = '#dfe9f3'; ctx.fillRect(0, 0, n, n);
    ctx.drawImage(this.base, x - src / 2, y - src / 2, src, src, 0, 0, n, n);
    if (ghost) { ctx.fillStyle = '#1a8fd1'; ctx.beginPath(); ctx.arc(n / 2 + (ghost.x * k - x) * z, n / 2 + (ghost.z * k - y) * z, n * 0.03, 0, 7); ctx.fill(); }
    this.arrow(ctx, n / 2, n / 2, rider.forward(), n * 0.095);
  }
  // The big one. onPick(i) is called with the drop-in spot chosen (free ride only).
  open(rider, onPick) {
    const c = document.getElementById('bigmap'), box = document.getElementById('map-box'), g = c.getContext('2d');
    c.width = this.base.width; c.height = this.base.height; g.drawImage(this.base, 0, 0);
    this.arrow(g, rider.p.x * this.k, rider.p.z * this.k, rider.forward(), 17);
    box.querySelectorAll('.pin').forEach(p => p.remove());
    const T = this.terrain, { route, spawns } = this.course;
    const pin = (x, z, name, act) => {
      const b = document.createElement(act ? 'button' : 'div'), fx = x / T.sizeX; b.className = `pin ${fx > 0.62 || /park/.test(name) ? 'sideL' : 'side'}`;
      b.style.left = `${fx * 100}%`; b.style.top = `${z / T.sizeZ * 100}%`;
      const s = document.createElement('span'); s.textContent = name; b.append(s);
      if (act) { b.setAttribute('aria-label', `Drop in at ${name}`); b.onclick = act; }
      box.append(b);
    };
    if (route) { const e = route.at(route.length); pin(route.p[0].x, route.p[0].z, 'Start'); pin(e.x, e.z, 'Finish'); }
    else {
      // Two names on top of each other can't be read: keep the first of any close pair.
      const kept = [];
      spawns.forEach((s, i) => {
        if (!/park/.test(s.name) && kept.some(k => Math.abs(k.z - s.z) < 260 && Math.abs(k.x - s.x) < 1500)) return;
        kept.push(s); pin(s.x, s.z, s.name.replace(/ \(.*/, ''), () => onPick(i));
      });
    }
    document.getElementById('map-note').textContent = route ? 'Orange is your run. Red lines are lifts, blue dots are jumps, purple dots are rails, boxes and logs.'
      : 'Tap a place to drop in there. Red lines are lifts, blue dots are jumps, purple dots are rails, boxes and logs.';
  }
}
