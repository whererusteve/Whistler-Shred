// Lifts: towers, cables, stations and moving chairs or gondola cabins, all
// placed from the real lift lines. You can ride them: stop near a lift's
// bottom station and the HUD offers a ride to the top.
//
// The main ideas, in plain words:
//  - Each lift works out one cable shape when the game loads: how high the cable
//    is at every step from bottom to top, sagging between towers and always clear
//    of the snow. The cable you see, the chairs and your own seat all read from
//    that one list, so they always agree.
//  - Chairs go round in a loop: up one side, around the big wheel in the top
//    station, down the other side and around again. They slow to a crawl in the
//    stations, as modern lifts do, so you can get on.
//  - Things close by are drawn in full detail and things far away as a few simple
//    shapes. Every copy of a shape (all the chairs, say) is drawn in one go.
import * as THREE from '../vendor/three.module.min.js';
import { Kit, roundRect } from './buildings.js';
import { LOW } from './gfx.js';

// ---------- Numbers to play with ----------
const TOWER_EVERY = 110;   // metres between towers
const CLEAR = 9;           // usual cable height above the snow at a tower
const MIN_CLEAR = 6.4;     // the cable never comes closer to the snow than this (chairs hang 4 m below it)
const TALLEST = 23;        // tallest an ordinary tower may be, to get over a hump
const SAG = 1.9;           // metres the cable droops in the middle of a 110 m span
const GAP = 6.2;           // metres between the up cable and the down cable
const CARRIER_EVERY = 45;  // metres between chairs or cabins
const SPEED = 5;           // metres per second the chairs move
const CREEP = 0.25;        // how slowly they move through a station (1 = full speed)
const RIDE_SPEED = 25;     // m/s while you ride: a sped-up view (real lifts move about 5 m/s)
const RIDE_MAX = 45;       // seconds; longer lifts go a little faster. You can skip ahead.
const BOARD = { chair: 11, gondola: 18 };   // rides start and end this many metres out from the middle of a
                           // station, so its roof and walls never come between the camera and you
const SEAT = 3.1;          // chair: top of the seat, this far below the cable
const FLOOR = 3.75;        // cabin: the floor, this far below the cable
const NEAR = LOW ? { carrier: 80, tower: 120, station: 170 } : { carrier: 120, tower: 190, station: 260 };  // full detail within this many metres
const CARRIERS_SEEN = 1500, TOWERS_SEEN = 3800;   // beyond this, not drawn at all

// How many people a chair seats, by name; anything else is a quad.
const SEATS = [[/Emerald|Harmony|Big Red/, 6], [/Fitzsimmons/, 8]];
// Colour of the cabins and of the stripe on each lift's stations.
const PAINT = [[/Village/, 0xb3202a], [/Creekside/, 0x1f4f86], [/Kadenwood/, 0x3c4a45], [/Peak 2 Peak/, 0xc0202c],
  [/Emerald/, 0x1d7a4c], [/Big Red/, 0xc22a2a], [/Harmony/, 0x2a6fb0], [/Symphony/, 0x6a4a9c], [/Garbanzo/, 0xd08a1e], [/Peak/, 0x24507f], [/Olympic/, 0x2b8fa8]];
const pick = (table, name, other) => (table.find(([re]) => re.test(name)) || [0, other])[1];

// ---------- Colours ----------
const rgb = hex => { const c = new THREE.Color(hex); return [c.r, c.g, c.b]; };
const STEEL = rgb(0x98a1a8), DARK = rgb(0x30363c), RUBBER = rgb(0x1c1f22), PAD = rgb(0x343b42), PAD_EDGE = rgb(0x4a535b);
const SHELL = rgb(0xdfe3e6), CONCRETE = rgb(0xa39f98), SNOW = [0.90, 0.92, 0.95], TIMBER = rgb(0xa9764c), TIMBER_DARK = rgb(0x5a3d29);
const YELLOW = rgb(0xe8a417), ORANGE = rgb(0xe8641b), STONE = rgb(0x8d8780), WHITE = [1, 1, 1], CEILING = rgb(0x4a4f54), GRATE = rgb(0x6d757c);
// Window glass, seen from outside: sky reflected at the top, dark lower down.
const GLASS_LOW = rgb(0x1a2530), GLASS_HIGH = rgb(0x7e9cb5);
const glassCol = (i, t) => (t ? GLASS_HIGH : GLASS_LOW);

// ---------- Working out one lift ----------
function makeLift(terrain, def, stations) {
  const st = def.stations.map(s => ({ ...s, y: terrain.terrainHeight(s.x, s.z) }));
  const last = st.length - 1, big = /Peak 2 Peak/.test(def.name), gondola = def.type === 'gondola';
  const dir = new THREE.Vector3(st[last].x - st[0].x, 0, st[last].z - st[0].z).normalize();
  const L = { ...def, st, dir, big, half: (big ? 7 : GAP) / 2, seats: gondola ? 0 : pick(SEATS, def.name, 4), rideable: !big };

  // A point on every tower, and one at each station.
  const pts = [], legs = [];
  for (let i = 0; i < last; i++) {
    const a = st[i], b = st[i + 1];
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.z - a.z) / TOWER_EVERY));
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const x = a.x + (b.x - a.x) * k / n, z = a.z + (b.z - a.z) * k / n;
      pts.push({ x, z, ground: terrain.terrainHeight(x, z), terminal: k === 0 || k === n, s: 0, y: 0 });
    }
  }
  // Distance along the lift, measured up the slope from point to point.
  const rough = p => p.ground + (p.terminal ? 5 : CLEAR);
  for (let i = 1; i < pts.length; i++) pts[i].s = pts[i - 1].s + Math.hypot(pts[i].x - pts[i - 1].x, rough(pts[i]) - rough(pts[i - 1]), pts[i].z - pts[i - 1].z);
  L.length = pts[pts.length - 1].s;
  const stops = pts.filter(p => p.terminal);
  for (let i = 0; i < last; i++) legs.push({ s0: stops[i].s, s1: stops[i + 1].s, a: st[i], b: st[i + 1] });
  L.legs = legs;
  for (const leg of legs) {           // even speed over the ground between two stations
    const inside = pts.filter(p => !p.terminal && p.s > leg.s0 && p.s < leg.s1);
    inside.forEach((p, i) => { p.s = leg.s0 + (leg.s1 - leg.s0) * (i + 1) / (inside.length + 1); });
  }

  // Stations. If another lift's station already stands on this exact spot (the top
  // of the Creekside Gondola and the bottom of Big Red do), step along the line.
  L.stops = st.map((s, i) => {
    const end = i === 0 ? 1 : i === last ? -1 : 0;
    const taken = end && stations.some(o => Math.hypot(o.x - s.x, o.z - s.z) < 14);
    const at = stops[i].s + (taken ? end * 18 : 0), p = groundLine(L, at, {});
    // The loading platform sits level with the highest snow under it.
    let deck = -1e9;
    for (let a = 0; a < 16; a++) for (const r of [2.6, 5.2]) deck = Math.max(deck, terrain.terrainHeight(p.x + Math.cos(a / 8 * Math.PI) * r, p.z + Math.sin(a / 8 * Math.PI) * r));
    // ...and with the snow the chairs skim over as they leave.
    if (end) for (const o of [-L.half, L.half]) { const x = p.x + dir.x * end * 9 - dir.z * o, z = p.z + dir.z * end * 9 + dir.x * o; deck = Math.max(deck, terrain.terrainHeight(x, z) - 0.2); }
    stations.push(s);
    return { ...p, s: at, deck, y: deck + (big ? 5.2 : 4.1), end, moved: taken, name: s.name };
  });
  L.s0 = L.stops[0].s; L.s1 = L.stops[last].s;

  shapeCable(terrain, L, pts);
  L.pts = pts;
  return L;
}

// The spot under the middle of the lift line at distance s.
function groundLine(L, s, out) {
  let leg = L.legs[0];
  for (let i = 1; i < L.legs.length && s > L.legs[i].s0; i++) leg = L.legs[i];
  const f = (s - leg.s0) / (leg.s1 - leg.s0);
  out.x = leg.a.x + (leg.b.x - leg.a.x) * f; out.z = leg.a.z + (leg.b.z - leg.a.z) * f;
  return out;
}

// Work out how high the cable is all the way along (L.cable, one height every
// L.step metres) and where the towers have to be to hold it there.
function shapeCable(terrain, L, pts) {
  const n = Math.ceil(L.length / 1.5), step = L.length / n, q = {};
  L.step = step;
  // Highest snow under either cable.
  const snow = new Float32Array(n + 1);
  for (let i = 0; i <= n; i += 2) {
    groundLine(L, i * step, q);
    let h = -1e9;
    for (const o of [-L.half, 0, L.half]) h = Math.max(h, terrain.terrainHeight(q.x - L.dir.z * o, q.z + L.dir.x * o));
    snow[i] = h; if (i) snow[i - 1] = Math.max(snow[i - 2], h);
  }
  if (n % 2) snow[n] = snow[n - 1];
  const groundAt = s => { groundLine(L, s, q); return terrain.terrainHeight(q.x, q.z); };

  // Things that hold the cable up, in order: level through each station, then towers.
  const hold = [];
  const station = p => { hold.push({ s: p.s - 8, y: p.y }, { s: p.s + 8, y: p.y }); };
  const tower = (s, up) => { const ground = groundAt(s); hold.push({ s, ground, y: ground + up, tower: true }); };
  if (L.big) {
    // Peak 2 Peak: two tall towers by the Roundhouse, then 3 km through the air to
    // Blackcomb. Only the first part is on this map; the rest is out in the haze.
    station(L.stops[0]);
    tower(115, 25); tower(340, 36);
    hold.push({ s: 340 + 3290, y: hold[hold.length - 1].y + 35, sag: 250 });
  } else {
    L.stops.forEach((p, i) => {
      station(p);
      const next = L.stops[i + 1];
      if (!next) return;
      // A short tower just outside each station leads the cable in.
      tower(p.s + 27, 7.5);
      for (const t of pts) if (!t.terminal && t.s > p.s + 60 && t.s < next.s - 60) tower(t.s, CLEAR);
      tower(next.s - 27, 7.5);
    });
  }
  const sagOf = (a, b) => b.sag ?? (a.tower || b.tower ? SAG * ((b.s - a.s) / 110) ** 2 : 0);
  // Raise towers until the cable clears every hump, a little at a time.
  const ends = L.stops.map(p => p.s);
  if (!L.big) for (let pass = 0; pass < 40; pass++) {
    let moved = false;
    for (let k = 1; k < hold.length; k++) {
      const a = hold[k - 1], b = hold[k], span = b.s - a.s, sag = sagOf(a, b);
      if (!a.tower && !b.tower) continue;
      let worst = 0.03, at = 0;
      for (let i = Math.ceil(a.s / step / 2) * 2; i * step < b.s; i += 2) {
        if (i < 0 || i > n) continue;
        const s = i * step, f = (s - a.s) / span;
        let near = 1e9; for (const e of ends) near = Math.min(near, Math.abs(s - e));
        const need = snow[i] + Math.min(MIN_CLEAR, 3.9 + Math.max(0, near - 8) * 0.12);
        const short = need - (a.y + (b.y - a.y) * f - 4 * sag * f * (1 - f));
        if (short > worst) { worst = short; at = f; }
      }
      if (!at) continue;
      const wa = a.tower ? 1 - at : 0, wb = b.tower ? at : 0, w = wa * wa + wb * wb;
      if (w < 0.02) continue;
      a.y += Math.min(3, worst * wa / w); b.y += Math.min(3, worst * wb / w); moved = true;
    }
    // A tower in a hollow must still push the cable up, or it would float off its wheels.
    for (let k = 1; k < hold.length - 1; k++) {
      const t = hold[k], a = hold[k - 1], b = hold[k + 1];
      if (!t.tower) continue;
      const la = t.s - a.s, lb = b.s - t.s;
      const least = (a.y / la + b.y / lb - 4 * (sagOf(a, t) / la + sagOf(t, b) / lb)) / (1 / la + 1 / lb) + 0.1;
      const y = Math.min(Math.max(t.y, least), t.ground + TALLEST);
      if (Math.abs(y - t.y) > 0.01) { t.y = y; moved = true; }
    }
    if (!moved) break;
  }

  // Now the heights: straight from one support to the next, minus the droop.
  const y = new Float32Array(n + 1);
  let k = 1;
  for (let i = 0; i <= n; i++) {
    const s = i * step;
    while (k < hold.length - 1 && s > hold[k].s) k++;
    const a = hold[k - 1], b = hold[k], f = THREE.MathUtils.clamp((s - a.s) / (b.s - a.s), 0, 1);
    y[i] = a.y + (b.y - a.y) * f - 4 * sagOf(a, b) * f * (1 - f);
  }
  // Round off the kinks where the cable rolls over a tower's wheels.
  const c = y.slice();
  for (let i = 1; i < n; i++) c[i] = (y[i - 1] + 2 * y[i] + y[i + 1]) / 4;
  L.cable = c;
  L.towers = hold.filter(t => t.tower).map(t => {
    groundLine(L, t.s, q);
    return { x: q.x, z: q.z, s: t.s, ground: t.ground, y: heightAt(L, t.s), tilt: (heightAt(L, t.s + 2) - heightAt(L, t.s - 2)) / 4 };
  });
  for (const p of pts) p.y = heightAt(L, p.s);
}
function heightAt(L, s) {
  const c = L.cable, f = Math.max(0, Math.min(c.length - 1.001, s / L.step)), i = f | 0;
  return c[i] + (c[i + 1] - c[i]) * (f - i);
}

// Position on one side of the cable loop at distance s (0 = bottom). side 1 = going up.
function cableAt(L, s, side, out) {
  s = Math.max(0, Math.min(L.length, s));
  groundLine(L, s, out);
  const off = side * L.half;
  out.x -= L.dir.z * off; out.z += L.dir.x * off;
  out.y = heightAt(L, s);
  return out;
}

// ---------- The loop the chairs follow ----------
// `u` counts metres around the loop at full speed. Near a station the chairs slow
// down, so there `u` runs faster than real distance. EASE = metres of line over
// which they slow; the sums make the speed change smoothly from 1 to CREEP.
const EASE = 14, EASE_U = EASE / (CREEP + (1 - CREEP) / 2);
const slowed = u => CREEP * u + (1 - CREEP) * u * u / (2 * EASE_U);
function loopLengths(L) {
  L.legU = L.s1 - L.s0 + 2 * (EASE_U - EASE);      // one way along the line
  L.turnU = Math.PI * L.half / CREEP;              // around a station's big wheel
  L.loopU = 2 * (L.legU + L.turnU);
}
const spot = { x: 0, y: 0, z: 0, fx: 0, fz: 1 };   // where a chair is and which way it faces
function loopAt(L, u, o) {
  const d = L.dir;
  u = ((u % L.loopU) + L.loopU) % L.loopU;
  let down = false;
  if (u > L.legU + L.turnU) { u -= L.legU + L.turnU; down = true; }
  if (u <= L.legU) {
    const run = L.s1 - L.s0;
    let s = u < EASE_U ? slowed(u) : u > L.legU - EASE_U ? run - slowed(L.legU - u) : u - EASE_U + EASE;
    s = down ? L.s1 - s : L.s0 + s;
    cableAt(L, s, down ? -1 : 1, o);
    o.fx = down ? -d.x : d.x; o.fz = down ? -d.z : d.z;
    return o;
  }
  // Half a circle around the big wheel.
  const a = (u - L.legU) / L.turnU * Math.PI, e = down ? -1 : 1, c = Math.cos(a) * e, k = Math.sin(a) * e;
  const p = L.stops[down ? 0 : L.stops.length - 1];
  o.x = p.x + L.half * (-d.z * c + d.x * k); o.z = p.z + L.half * (d.x * c + d.z * k); o.y = p.y;
  o.fx = d.z * k + d.x * c; o.fz = -d.x * k + d.z * c;
  return o;
}

// ---------- Shapes ----------
// All of these are modelled around the cable: y = 0 is the cable, +z is the way the
// chair travels, and -x is the side away from the towers.
const smooth = (pts, n) => new THREE.CatmullRomCurve3(pts.map(p => new THREE.Vector3(...p)), false, 'centripetal').getPoints(n).map(p => [p.x, p.y, p.z]);
const mirror = pts => [...pts, ...pts.slice(0, -1).reverse().map(([x, y, z]) => [-x, y, z])];
const shift = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
const CIRCLE = (r, seg) => roundRect(2 * r, 2 * r, r, seg);

// The grip that holds the cable, and the arm that swings out around the tower wheels.
function gripAndArm(k, low, fine) {
  const s = fine ? 9 : LOW ? 4 : 6;
  k.box(0, 0.03, 0, 0.15, 0.17, 0.46, DARK);
  k.box(-0.12, 0.07, 0, 0.16, 0.13, 0.26, STEEL);
  for (const z of [-0.17, 0.17]) k.tube([[-0.02, 0.10, z], [-0.02, 0.21, z]], 0.05, YELLOW, 5);
  k.tube(smooth([[-0.05, 0.07, 0], [-0.26, 0.09, 0], [-0.41, -0.06, 0], [-0.45, -0.4, 0], [-0.42, low * 0.5, 0], [-0.22, low * 0.78, 0], [0, low * 0.92, 0], [0, low, 0]], fine ? 26 : LOW ? 9 : 13), 0.052, STEEL, s, { caps: false });
}

function chairGeometry(seats, fine = false) {
  const k = new Kit(), W = seats * 0.5, h = W / 2, S = -SEAT, side = fine ? 9 : LOW ? 4 : 5, bend = fine ? 40 : LOW ? 12 : 20;
  const top = [0, S + 1.22, -0.12];
  k.m = shift(0, 0, 0);
  gripAndArm(k, top[1], fine);
  // The bail: one long tube, up from the seat, over the top and down again.
  k.tube(smooth(mirror([[h + 0.07, S - 0.10, 0.12], [h + 0.07, S - 0.04, -0.20], [h + 0.07, S + 0.45, -0.44], [h + 0.05, S + 0.92, -0.40], [h - 0.10, S + 1.14, -0.27], [h - 0.45, S + 1.20, -0.16], top]), bend), 0.036, STEEL, side);
  // Posts down behind the backrests.
  for (const x of seats > 6 ? [-1, 0, 1] : seats > 4 ? [-0.5, 0.5] : [0]) k.tube(smooth([[x, top[1], -0.13], [x, S + 0.85, -0.42], [x, S + 0.3, -0.44], [x, S - 0.08, -0.26]], fine ? 12 : 5), 0.03, STEEL, side);
  // Frame under the seats.
  for (const z of [-0.2, 0.18]) k.beam([-h - 0.07, S - 0.13, z], [h + 0.07, S - 0.13, z], 0.05, STEEL);
  if (fine) for (let i = 0; i <= seats; i++) k.beam([i * 0.5 - h, S - 0.12, -0.22], [i * 0.5 - h, S - 0.12, 0.24], 0.03, DARK);
  // Seat pads and backrests, one each.
  const seg = fine ? 4 : 1, lean = 0.24, c = Math.cos(lean), s = Math.sin(lean);
  const pad = (w, d, t) => k.loft(roundRect(w, d, fine ? 0.07 : 0.05, seg), fine
    ? [{ y: -t, in: 0.03, col: PAD }, { y: -t * 0.75, in: 0, col: PAD }, { y: -t * 0.3, in: 0, col: PAD_EDGE }, { y: -0.01, in: 0.025, col: PAD_EDGE }, { y: 0, in: 0.06, col: PAD }]
    : [{ y: -t, in: 0.01, col: PAD }, { y: -0.015, in: 0, col: PAD_EDGE }, { y: 0, in: 0.04, col: PAD }], { top: PAD, bottom: DARK });
  for (let i = 0; i < seats; i++) {
    const x = (i + 0.5) * 0.5 - h;
    k.m = shift(x, S, 0.01); pad(0.47, 0.54, 0.10);
    k.m = new THREE.Matrix4().set(1, 0, 0, x, 0, s, -c, S + 0.37, 0, c, s, -0.33, 0, 0, 0, 1); pad(0.47, 0.56, 0.07);
  }
  k.m = null;
  // Safety bar, lowered over the laps, with a foot bar hanging from it.
  k.tube(smooth(mirror([[h + 0.11, S + 0.62, -0.44], [h + 0.11, S + 0.54, -0.1], [h + 0.10, S + 0.42, 0.28], [h - 0.04, S + 0.39, 0.40], [h - 0.3, S + 0.39, 0.42], [0, S + 0.39, 0.42]]), bend), 0.022, DARK, side);
  for (let i = 0; i < seats / 2; i++) {
    const x = i + 0.5 - h;
    k.tube(smooth([[x, S + 0.39, 0.42], [x, S + 0.1, 0.60], [x, S - 0.35, 0.66], [x, S - 0.68, 0.52]], fine ? 12 : 4), 0.018, DARK, side);
    k.tube([[x - 0.42, S - 0.68, 0.52], [x + 0.42, S - 0.68, 0.52]], 0.026, RUBBER, side);
    if (fine) k.tube([[x - 0.3, S + 0.39, 0.42], [x + 0.3, S + 0.39, 0.42]], 0.034, RUBBER, 8);   // soft sleeve to hold
  }
  return k.geometry({ paint: true });
}
// From far away: an arm, a frame, a seat and a back. Modelled as a quad and stretched wider for bigger chairs.
function chairFarGeometry() {
  const k = new Kit(), S = -SEAT;
  k.beam([-0.2, 0.05, 0], [-0.2, -1.3, 0], 0.09, STEEL, 0.09, true); k.beam([-0.2, -1.3, 0], [0, S + 1.2, -0.1], 0.09, STEEL, 0.09, true);
  k.box(0, S + 1.2, -0.12, 2.1, 0.07, 0.07, STEEL, { skip: 'lr' });
  for (const x of [-1.05, 1.05]) k.beam([x, S + 1.2, -0.12], [x, S - 0.05, -0.3], 0.07, STEEL, 0.07, true);
  k.box(0, S - 0.07, 0.02, 2.05, 0.14, 0.55, PAD);
  k.box(0, S + 0.37, -0.36, 2.05, 0.55, 0.09, PAD, { skip: 'd' });
  k.box(0, S + 0.39, 0.42, 2.1, 0.05, 0.05, DARK, { skip: 'lr' });
  return k.geometry({ paint: true });
}

// A cabin: rounded body with a band of glass all round. glass: 'solid' paints the
// windows on (every cabin you see from outside); 'none' leaves them open and
// 'only' makes just the panes, for the see-through cabin you ride in.
function cabinGeometry({ w = 1.9, l = 2.25, h = 2.15, floor = FLOOR, glass = 'solid', fine = false, big = false } = {}) {
  const k = new Kit(), F = -floor, r = big ? 0.6 : 0.42, X = w / 2, seg = fine ? 7 : LOW ? 2 : 4;
  const sill = F + 0.72, head = F + h - 0.40, roof = F + h, body = roundRect(w, l, r, seg);
  if (glass === 'only') {
    k.loft(body, [{ y: sill, in: 0.012, col: WHITE }, { y: (sill + head) / 2, in: 0.045, col: WHITE }, { y: head, in: 0.10, col: WHITE }]);
    return k.geometry();
  }
  // Below the windows and the roof: the lift's own colour.
  k.painted = 1;
  k.loft(body, [{ y: F - 0.02, in: 0.05, col: WHITE }, { y: F + 0.25, in: 0.005, col: WHITE }, { y: sill, in: 0, col: WHITE }]);
  k.loft(body, [{ y: head, in: 0.09, col: WHITE }, { y: roof - 0.18, in: 0.17, col: WHITE }, { y: roof - 0.05, in: 0.30, col: WHITE }, { y: roof, in: 0.55, col: WHITE }], { top: WHITE });
  k.painted = 0;
  k.loft(body, [{ y: F - 0.17, in: 0.24, col: DARK }, { y: F - 0.02, in: 0.05, col: DARK }], { bottom: DARK });
  k.loft(body, [{ y: sill - 0.05, in: -0.018, col: DARK }, { y: sill + 0.02, in: -0.018, col: DARK }]);   // rubber bumper strip
  if (glass === 'solid') k.loft(body, [{ y: sill, in: 0.01, col: glassCol }, { y: head, in: 0.095, col: DARK }]);
  // Window posts, door frame and the seam down the middle of the doors.
  const post = (x, z, t, d = 0.05) => k.beam([x * X, sill, z], [x * (X - 0.09), head, z], t, DARK, d);
  for (const x of [-1, 1]) {
    for (const z of [-l / 2 + r, l / 2 - r]) post(x, z, 0.07);
    for (const z of [-0.46, 0.46]) k.beam([x * (X + 0.008), F + 0.02, z], [x * (X + 0.008), sill, z], 0.03, DARK);
    k.beam([x * (X + 0.012), F + 0.02, 0], [x * (X + 0.012), sill, 0], 0.035, DARK); post(x, 0, 0.045);
    // Ski racks on the doors, some with skis and a board in them.
    if (!big) for (const z of [-0.24, 0.24]) {
      k.box(x * (X + 0.08), F + 0.12, z, 0.13, 0.10, 0.36, DARK);
      k.box(x * (X + 0.08), F + 0.80, z, 0.13, 0.05, 0.36, DARK);
      const full = (x > 0) === (z > 0) || fine;
      if (full) for (const [o, c, t, y] of z > 0 ? [[-0.1, ORANGE, 0.075, 1.62], [0.0, rgb(0x2a7fb8), 0.075, 1.70], [0.1, YELLOW, 0.075, 1.55]] : [[0, rgb(0x2f9a86), 0.27, 1.5]]) k.box(x * (X + 0.085), F + 0.12 + y / 2, z + o, 0.022, y, t, c);
    }
  }
  for (const z of [-1, 1]) for (const x of [-X + r, X - r]) k.beam([x, sill, z * l / 2], [x, head, z * (l / 2 - 0.09)], 0.05, DARK);
  if (glass === 'none') {
    // Inside: a floor, a bench at each end and a pole to hold.
    k.loft(roundRect(w - 0.1, l - 0.1, r - 0.05, seg), [{ y: F - 0.03, in: 0, col: DARK }, { y: F, in: 0, col: DARK }], { top: rgb(0x565d63) });
    for (const z of [-1, 1]) { k.box(0, F + 0.46, z * (l / 2 - 0.20), w - 0.5, 0.07, 0.30, PAD_EDGE); k.box(0, F + 0.70, z * (l / 2 - 0.07), w - 0.6, 0.34, 0.05, PAD_EDGE); }
    k.tube([[-0.55, F, -0.62], [-0.55, roof - 0.1, -0.62]], 0.018, STEEL, 8);
  }
  // Hanging from the cable.
  if (big) {
    k.box(0, 0.22, 0, 0.30, 0.22, 3.6, STEEL);                                    // the carriage: a long beam on wheels
    for (let i = 0; i < 6; i++) for (const x of [-0.42, 0.42]) wheel(k, x, 0.20, -1.5 + i * 0.6, 0.20, 0.10, 8);
    k.box(0, 0.22, 0, 0.95, 0.10, 3.3, DARK);
    for (const z of [-1, 1]) { k.beam([-0.55, 0.1, 0], [-0.1, roof + 0.02, z * 1.1], 0.14, STEEL); k.beam([-0.55, 0.1, z * 0.2], [-0.2, roof + 0.6, z * 0.4], 0.12, STEEL); }
    k.box(0, roof + 0.04, 0, 0.5, 0.10, 2.6, DARK);
  } else {
    const low = roof + 0.42;
    gripAndArm(k, low, fine);
    k.beam([0, low, -0.5], [0, low, 0.5], 0.09, STEEL);
    for (const z of [-0.5, 0.5]) k.beam([0, low + 0.03, z], [0, roof - 0.02, z], 0.07, STEEL);
    k.box(0, roof + 0.02, 0, 0.5, 0.06, 1.3, DARK);
  }
  return k.geometry({ paint: true });
}
function cabinFarGeometry() {
  const k = new Kit(), F = -FLOOR, box = roundRect(1.9, 2.25, 0.45, 1);
  k.painted = 1; k.loft(box, [{ y: F - 0.1, in: 0.1, col: WHITE }, { y: F + 0.72, in: 0, col: WHITE }]);
  k.loft(box, [{ y: F + 1.75, in: 0.08, col: WHITE }, { y: F + 2.12, in: 0.35, col: WHITE }], { top: WHITE });
  k.painted = 0; k.loft(box, [{ y: F + 0.72, in: 0.0, col: glassCol }, { y: F + 1.75, in: 0.08, col: DARK }]);
  k.beam([-0.25, 0.05, 0], [-0.1, F + 2.1, 0], 0.09, STEEL);
  return k.geometry({ paint: true });
}

// A wheel standing on edge, rolling along z: dark tyre, lighter hub.
function wheel(k, x, y, z, r, w, n) {
  const p = (a, R, o) => [x + o * w / 2, y + Math.cos(a) * R, z + Math.sin(a) * R];
  for (let i = 0; i < n; i++) {
    const a = i / n * Math.PI * 2, b = (i + 1) / n * Math.PI * 2, na = [0, Math.cos(a), Math.sin(a)], nb = [0, Math.cos(b), Math.sin(b)];
    k.quad(p(a, r, 1), p(a, r, -1), p(b, r, -1), p(b, r, 1), RUBBER, [na, na, nb, nb]);
    for (const o of [-1, 1]) { const c = [x + o * w / 2, y, z]; if (o > 0) k.tri(c, p(a, r, o), p(b, r, o), [STEEL, RUBBER, RUBBER], [1, 0, 0]); else k.tri(c, p(b, r, o), p(a, r, o), [STEEL, RUBBER, RUBBER], [-1, 0, 0]); }
  }
}
// A long rounded heap of snow lying along x or z on top of something.
function snowOn(k, x, y, z, w, h, d) {
  const long = Math.max(w, d);
  k.loft(roundRect(w, d, Math.min(w, d) * 0.35, 1).map(o => ({ ...o, x: o.x + x, z: o.z + z })),
    [{ y, in: 0.02, col: SNOW }, { y: y + h * 0.55, in: 0, col: SNOW }, { y: y + h, in: Math.min(w, d) * (long > 3 ? 0.26 : 0.3), col: SNOW }], { top: SNOW });
}

// The pole hangs down from the top: the part below the snow is simply hidden, so
// one shape does for towers of every height without stretching the ladder.
const POLE = 27, poleR = down => 0.31 + down * 0.0125;
function poleGeometry() {
  const k = new Kit(), n = LOW ? 7 : 14, low = -POLE;
  k.tube([[0, -0.9, 0], [0, low, 0]], [poleR(0), poleR(POLE)], STEEL, n, { caps: false });
  for (const y of [-8, -16]) k.tube([[0, y + 0.07, 0], [0, y - 0.07, 0]], poleR(-y) + 0.08, STEEL, n);      // bolted joints
  // Ladder, on the uphill side.
  const z = y => poleR(-y) + 0.20;
  for (const x of [-0.21, 0.21]) k.beam([x, -0.9, z(-0.9)], [x, low, z(low)], 0.045, STEEL);
  for (let y = -1.2; y > -POLE; y -= LOW ? 0.66 : 0.33) {
    const Z = z(y), a = [-0.21, y - 0.02, Z], b = [0.21, y - 0.02, Z], c = [0.21, y + 0.02, Z], d = [-0.21, y + 0.02, Z];
    k.quad(a, b, c, d, STEEL, [0, 0, 1]); k.quad(b, a, d, c, STEEL, [0, 0, -1]);
  }
  return k.geometry();
}
// The top of a tower: cross-arm, a train of wheels under each cable, walkways for
// the lift crew, and the frame they lift the cable with.
function headGeometry() {
  const k = new Kit(), G = GAP / 2, n = LOW ? 6 : 10, wheels = LOW ? 6 : 8;
  k.box(0, -1.06, 0, 0.86, 0.62, 0.86, STEEL);
  k.tube([[-G + 0.22, -0.92, 0], [-0.9, -1.08, 0], [0.9, -1.08, 0], [G - 0.22, -0.92, 0]], [0.15, 0.22, 0.22, 0.15], STEEL, n);
  for (const s of [-1, 1]) {
    const x = s * G;
    for (let i = 0; i < wheels; i++) wheel(k, x, -0.225, (i - (wheels - 1) / 2) * 3.4 / (wheels - 1), 0.2, 0.09, LOW ? 7 : 10);
    k.box(x - s * 0.10, -0.40, 0, 0.05, 0.13, 3.7, STEEL);
    for (const z of [-1, 1]) k.beam([x - s * 0.13, -0.44, z * 1.0], [x - s * 0.13, -0.78, 0], 0.09, STEEL);
    k.box(x - s * 0.17, -0.78, 0, 0.20, 0.36, 0.34, STEEL);
    // Walkway and handrail.
    const wx = x - s * 0.72, rx = x - s * 1.0;
    k.box(wx, -1.32, 0, 0.52, 0.05, 3.8, GRATE, { top: SNOW });
    for (const z of [-1.8, 0, 1.8]) k.beam([rx, -1.3, z], [rx, -0.32, z], 0.045, YELLOW);
    for (const y of [-0.34, -0.8]) k.beam([rx, y, -1.8], [rx, y, 1.8], 0.04, YELLOW);
    // Lifting frame.
    k.beam([s * (G - 0.62), -0.9, 0], [s * (G - 0.62), 0.72, 0], 0.13, STEEL);
    snowOn(k, s * 1.55, -0.90, 0, 1.7, 0.17, 0.30);
  }
  k.beam([-G + 0.3, 0.72, 0], [G - 0.3, 0.72, 0], 0.15, STEEL);
  snowOn(k, 0, 0.78, 0, 2 * G - 0.7, 0.17, 0.24);
  return k.geometry();
}
function towerFarGeometry() {
  const k = new Kit(), G = GAP / 2;
  k.tube([[0, -0.9, 0], [0, -POLE, 0]], [poleR(0), poleR(POLE)], STEEL, 5, { caps: false });
  k.box(0, -1.0, 0, 2 * G, 0.36, 0.4, STEEL, { top: SNOW, skip: 'lr' });
  k.box(0, 0.74, 0, 2 * G - 0.7, 0.2, 0.2, STEEL, { top: SNOW, skip: 'lr' });
  for (const s of [-1, 1]) { k.box(s * G, -0.3, 0, 0.16, 0.5, 3.7, DARK, { skip: 'd' }); k.beam([s * (G - 0.62), -0.9, 0], [s * (G - 0.62), 0.72, 0], 0.13, STEEL); }
  return k.geometry();
}
// Where the pole meets the snow: a concrete foot and an orange crash pad.
function footGeometry() {
  const k = new Kit(), n = LOW ? 2 : 3;
  k.loft(CIRCLE(1.0, n), [{ y: -3, in: 0, col: CONCRETE }, { y: 0.16, in: 0, col: SNOW, hard: true }, { y: 0.3, in: 0.2, col: SNOW }], { top: SNOW });
  k.loft(CIRCLE(0.82, n), [{ y: 0.1, in: 0, col: ORANGE }, { y: 1.05, in: 0, col: SNOW, hard: true }, { y: 1.25, in: 0, col: ORANGE, hard: true }, { y: 2.15, in: 0, col: ORANGE, hard: true }, { y: 2.2, in: 0.1, col: SNOW }], { top: SNOW });
  return k.geometry();
}

// ---------- Stations ----------
// y = 0 is the loading platform; +z points along the line, towards the first tower.
const CHAIR_WIDE = GAP + 2.7;
function platform(k, r, seg) {
  k.loft(CIRCLE(r, seg), [{ y: -12, in: 0, col: CONCRETE }, { y: -0.35, in: 0, col: SNOW, hard: true }, { y: -0.08, in: 0.05, col: SNOW }, { y: 0.02, in: 0.35, col: SNOW }], { top: SNOW });
}
function bullwheel(k, y) {
  const R = GAP / 2, n = LOW ? 14 : 28, c = i => Math.cos(i / n * Math.PI * 2), s = i => Math.sin(i / n * Math.PI * 2);
  const p = (i, r, h) => [c(i) * r, y + h, s(i) * r];
  for (let i = 0; i < n; i++) {
    const j = i + 1, a = [c(i), 0, s(i)], b = [c(j), 0, s(j)], A = a.map(v => -v), B = b.map(v => -v);
    k.quad(p(j, R, -0.11), p(i, R, -0.11), p(i, R, 0.11), p(j, R, 0.11), RUBBER, [b, a, a, b]);
    k.quad(p(i, R - 0.3, -0.11), p(j, R - 0.3, -0.11), p(j, R - 0.3, 0.11), p(i, R - 0.3, 0.11), YELLOW, [A, B, B, A]);
    k.quad(p(i, R, -0.11), p(j, R, -0.11), p(j, R - 0.3, -0.11), p(i, R - 0.3, -0.11), YELLOW, [0, -1, 0]);
  }
  for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; k.beam([Math.cos(a) * 0.4, y, Math.sin(a) * 0.4], [Math.cos(a) * (R - 0.2), y, Math.sin(a) * (R - 0.2)], 0.14, YELLOW); }
  k.tube([[0, y - 0.35, 0], [0, y + 0.35, 0]], 0.5, DARK, 10);
}
// Chairlift station: a long rounded shell on two legs, open underneath.
function chairStationGeometry(far = false) {
  const k = new Kit(), Y = 4.1, seg = far ? 2 : LOW ? 3 : 6;
  const plan = roundRect(CHAIR_WIDE, 16.4, 1.3, seg, 4.1).map(o => ({ ...o, z: o.z + 1.6 }));
  platform(k, 5.4, far ? 2 : 6);
  if (far) {
    k.loft(plan, [{ y: Y + 0.3, in: 0, col: DARK }, { y: Y + 1.45, in: 0.05, col: SHELL }, { y: Y + 2.2, in: 0.5, col: SNOW }, { y: Y + 2.8, in: 1.3, col: SNOW }], { top: SNOW, bottom: CEILING });
    k.box(0, 2, 0, 0.9, 5, 0.9, STEEL, { skip: 'ud' }); k.box(0, 2, 4.4, 0.8, 5, 0.6, STEEL, { skip: 'ud' }); k.box(0, 1.2, 2.3, 2, 2.4, 2.1, TIMBER, { top: SNOW });
    return k.geometry({ paint: true });
  }
  k.loft(plan, [{ y: Y + 0.20, in: 0.35, col: DARK }, { y: Y + 0.32, in: 0.02, col: DARK }, { y: Y + 0.36, in: 0, col: SHELL, hard: true }, { y: Y + 0.62, in: 0, col: SHELL, hard: true }], { bottom: CEILING });
  k.painted = 1; k.loft(plan, [{ y: Y + 0.40, in: -0.02, col: WHITE }, { y: Y + 0.56, in: -0.02, col: WHITE }]); k.painted = 0;    // stripe in the lift's colour
  k.loft(plan, [{ y: Y + 0.62, in: 0.05, col: glassCol }, { y: Y + 1.46, in: 0.10, col: SHELL }]);
  k.loft(plan, [{ y: Y + 1.44, in: 0.0, col: SHELL }, { y: Y + 1.62, in: 0.02, col: SHELL }, { y: Y + 2.05, in: 0.26, col: SHELL }, { y: Y + 2.36, in: 0.85, col: SHELL }, { y: Y + 2.44, in: 1.4, col: SHELL }], { top: SHELL });
  // Window bars every couple of metres along the sides.
  for (const x of [-1, 1]) for (let z = -1.6; z < 8.7; z += 1.7) k.beam([x * (CHAIR_WIDE / 2 - 0.05), Y + 0.62, z], [x * (CHAIR_WIDE / 2 - 0.1), Y + 1.46, z], 0.09, SHELL);
  // Deep, soft snow on top.
  k.loft(plan, [{ y: Y + 2.06, in: 0.42, col: SNOW }, { y: Y + 2.45, in: 0.36, col: SNOW }, { y: Y + 2.78, in: 0.62, col: SNOW }, { y: Y + 2.96, in: 1.3, col: SNOW }, { y: Y + 3.02, in: 2.4, col: SNOW }], { top: SNOW });
  // Legs: the mast that carries the big wheel, and a pair of legs towards the line.
  k.tube([[0, -0.2, 0], [0, 0.5, 0], [0, Y - 0.5, 0], [0, Y + 0.3, 0]], [0.75, 0.5, 0.45, 0.8], STEEL, LOW ? 8 : 14);
  for (const s of [-1, 1]) k.beam([s * 0.75, -0.2, 4.8], [s * 1.0, Y + 0.3, 5.0], 0.42, STEEL, 0.55);
  k.box(0, Y + 0.05, 5.0, 2.9, 0.34, 0.6, STEEL);
  bullwheel(k, Y);
  // Rails that guide the grips, with rows of small tyres that push the chairs along.
  for (const s of [-1, 1]) {
    k.box(s * GAP / 2, Y + 0.24, 4.9, 0.4, 0.10, 9.6, DARK);
    for (let z = 1.2; z < 9.4; z += LOW ? 1.6 : 0.8) wheel(k, s * (GAP / 2 - 0.26), Y + 0.20, z, 0.17, 0.10, 6);
  }
  // The lifty's hut, between the two lanes.
  k.box(0, 0.45, 2.45, 1.9, 1.3, 2.1, TIMBER, { skip: 'ud' });
  const hut = roundRect(1.86, 2.06, 0.05, 1).map(o => ({ ...o, z: o.z + 2.45 }));
  k.loft(hut, [{ y: 1.1, in: 0, col: glassCol }, { y: 2.05, in: 0, col: DARK }]);
  for (const x of [-0.93, 0, 0.93]) for (const z of [1.42, 3.48]) k.beam([x, 1.1, z], [x, 2.05, z], 0.08, TIMBER_DARK);
  for (const x of [-0.93, 0.93]) k.beam([x, 1.1, 2.45], [x, 2.05, 2.45], 0.08, TIMBER_DARK);
  k.box(0, 2.13, 2.45, 2.3, 0.16, 2.5, TIMBER_DARK);
  snowOn(k, 0, 2.21, 2.45, 2.25, 0.28, 2.45);
  return k.geometry({ paint: true });
}
// Gondola station: a timber and glass hall under one big sloping roof.
// through = cabins pass straight through (a mid-station), so no back wall.
function gondolaStationGeometry({ far = false, through = false } = {}) {
  const k = new Kit(), Y = 4.1, X = 5.55, zs = [-6.0, -2.0, 2.0, 6.0], tilt = 0.075;
  const roofY = z => Y + 2.35 + (z + 7.4) * tilt;
  platform(k, 8.4, far ? 2 : 7);
  const plan = roundRect(13.2, 16.6, 0.25, far ? 1 : 2).map(o => ({ ...o, z: o.z + 0.9 }));
  // The roof is made level, then tipped by sliding every point up by its z.
  k.m = new THREE.Matrix4().set(1, 0, 0, 0, 0, 1, tilt, Y + 2.35 + 7.4 * tilt, 0, 0, 1, 0, 0, 0, 0, 1);
  if (far) {
    k.loft(plan, [{ y: 0, in: 0, col: TIMBER_DARK }, { y: 0.42, in: 0, col: SNOW, hard: true }, { y: 0.95, in: 0.3, col: SNOW }], { top: SNOW, bottom: TIMBER });
    k.m = null;
    k.box(0, 1.6, through ? 0 : -1, 2 * X, 3.6, through ? 6 : 10.6, GLASS_LOW, { skip: 'ud' });
    for (const s of [-1, 1]) for (const z of [-6, 6]) k.box(s * X, Y / 2 + 1, z, 0.45, Y + 3.2, 0.45, TIMBER, { skip: 'ud' });
    return k.geometry({ paint: true });
  }
  k.loft(plan, [{ y: 0, in: 0.03, col: TIMBER_DARK }, { y: 0.40, in: 0, col: TIMBER_DARK }], { bottom: TIMBER });
  k.painted = 1; k.loft(plan, [{ y: 0.29, in: -0.03, col: WHITE }, { y: 0.42, in: -0.03, col: WHITE }]); k.painted = 0;
  k.loft(plan, [{ y: 0.40, in: 0.0, col: SNOW }, { y: 0.70, in: -0.05, col: SNOW }, { y: 0.92, in: 0.14, col: SNOW }, { y: 1.02, in: 0.7, col: SNOW }], { top: SNOW });
  for (let z = -6.6; z < 8.8; z += 1.9) k.box(0, -0.18, z, 12.6, 0.36, 0.22, TIMBER_DARK, { skip: 'u' });
  k.m = null;
  // Timber posts on stone feet, with braces up to the roof.
  for (const s of [-1, 1]) for (const z of zs) {
    k.box(s * X, 0.35, z, 0.75, 1.1, 0.75, STONE, { top: SNOW });
    k.box(s * X, (roofY(z) + 0.9) / 2, z, 0.38, roofY(z) - 0.9, 0.38, TIMBER, { skip: 'ud' });
    if (z !== zs[3]) k.beam([s * X, roofY(z) - 1.5, z], [s * X, roofY(z + 1.35) - 0.25, z + 1.35], 0.2, TIMBER);
    if (z !== zs[0]) k.beam([s * X, roofY(z) - 1.5, z], [s * X, roofY(z - 1.35) - 0.25, z - 1.35], 0.2, TIMBER);
    k.beam([s * X, roofY(z) - 1.5, z], [s * (X - 1.4), roofY(z) - 0.25, z], 0.2, TIMBER);
  }
  // Side walls: stone below, glass between the posts (seen from both sides).
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const z0 = zs[i] + 0.2, z1 = zs[i + 1] - 0.2, x = s * X, top = 3.5;
    k.box(x, 0.35, (z0 + z1) / 2, 0.42, 1.1, z1 - z0, STONE, { top: SNOW });
    const g = [GLASS_LOW, GLASS_LOW, GLASS_HIGH, GLASS_HIGH];
    for (const o of [1, -1]) {
      const a = [x + o * 0.03, 0.9, z0], b = [x + o * 0.03, 0.9, z1], c = [x + o * 0.03, top, z1], d = [x + o * 0.03, top, z0];
      if (o > 0) k.quad(b, a, d, c, g, [1, 0, 0]); else k.quad(a, b, c, d, g, [-1, 0, 0]);
    }
    k.box(x, top, (z0 + z1) / 2, 0.2, 0.18, z1 - z0, TIMBER_DARK); k.box(x, 2.1, (z0 + z1) / 2, 0.14, 0.08, z1 - z0, TIMBER_DARK);
    k.box(x, 2.2, (z0 + z1) / 2, 0.14, 2.6, 0.10, TIMBER_DARK);
  }
  // Back room: stone below, cedar above, with a warm row of windows.
  if (!through) {
    const z = -5.45, w = 2 * X - 0.3, h = roofY(-6.3);
    k.box(0, 0.6, z, w, 1.9, 1.7, STONE, { skip: 'ud' });
    k.box(0, (h + 1.5) / 2, z, w - 0.1, h - 1.5, 1.62, TIMBER, { skip: 'ud' });
    for (let y = 1.9; y < h - 0.2; y += 0.45) k.box(0, y, z, w - 0.06, 0.03, 1.66, TIMBER_DARK, { skip: 'ud' });
    const warm = rgb(0xf2b865), pane = (x, c) => { k.box(x, 2.75, z - 0.84, 1.42, 1.3, 0.06, TIMBER_DARK); k.box(x, 2.75, z - 0.88, 1.24, 1.12, 0.05, c); k.box(x, 2.75, z - 0.91, 0.06, 1.12, 0.05, TIMBER_DARK); };
    for (const x of [-4.1, -2.05, 2.05, 4.1]) pane(x, Math.abs(x) < 3 ? warm : GLASS_HIGH);
    k.box(0, 1.25, z - 0.86, 1.7, 2.3, 0.08, TIMBER_DARK); k.box(0, 1.2, z - 0.91, 1.4, 2.0, 0.05, warm); k.box(0, 1.2, z - 0.94, 0.08, 2.1, 0.05, TIMBER_DARK);
    bullwheel(k, Y);
    k.tube([[0, -0.2, 0], [0, 0.6, 0], [0, Y - 0.4, 0]], [0.7, 0.5, 0.45], STEEL, LOW ? 8 : 14, { caps: false });
  }
  for (const s of [-1, 1]) k.box(s * GAP / 2, Y + 0.26, through ? 0 : 3.9, 0.45, 0.14, through ? 15 : 8.4, DARK);
  for (let z = through ? -6 : 0; z < 8; z += 3) k.box(0, Y + 0.42, z, 2 * X, 0.24, 0.24, STEEL);
  return k.geometry({ paint: true });
}

// ---------- Signs ----------
// One picture holds every lift name and the tower numbers 1-48.
function signSheet(names) {
  const c = document.createElement('canvas');
  c.width = 1024; c.height = 768;
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  names.forEach((name, i) => {
    const x = (i % 2) * 512, y = (i >> 1) * 64;
    g.fillStyle = '#17212b'; g.fillRect(x, y, 512, 64);
    g.fillStyle = '#fff'; g.font = '600 40px system-ui, "Segoe UI", Roboto, sans-serif';
    g.fillText(name, x + 256, y + 34, 480);
  });
  for (let i = 0; i < 48; i++) {
    const x = (i % 16) * 64, y = 512 + (i >> 4) * 64;
    g.fillStyle = '#17212b'; g.fillRect(x, y, 64, 64); g.fillStyle = '#fff'; g.fillRect(x + 4, y + 4, 56, 56);
    g.fillStyle = '#17212b'; g.font = '700 38px system-ui, "Segoe UI", Roboto, sans-serif'; g.fillText(i + 1, x + 32, y + 35);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const uv = (x, y, w, h) => { const e = 1.5, a = (x + e) / c.width, b = (x + w - e) / c.width, d = 1 - (y + h - e) / c.height, f = 1 - (y + e) / c.height; return [[a, d], [b, d], [b, f], [a, f]]; };
  return { tex: t, white: [0.5, 1 - 740 / 768], name: i => uv((i % 2) * 512, (i >> 1) * 64, 512, 64), number: i => uv(((i - 1) % 16) * 64, 512 + (((i - 1) % 48) >> 4) * 64, 64, 64) };
}

// ---------- The cables ----------
// Each cable is a flat ribbon that the graphics card turns to face the camera. It
// is never drawn thinner than about a pixel, but fades instead as it gets too
// thin to see, so distant cables stay fine lines rather than shimmering dots.
const CABLE_R = 0.028;
function cableMesh(lifts) {
  const pos = [], way = [], edge = [], idx = [];
  const ribbon = (line, r) => {
    const base = pos.length / 3;
    line.forEach((p, i) => {
      const a = line[Math.max(0, i - 1)], b = line[Math.min(line.length - 1, i + 1)], d = new THREE.Vector3().subVectors(b, a).normalize();
      for (const e of [-r, r]) { pos.push(p.x, p.y, p.z); way.push(d.x, d.y, d.z); edge.push(e); }
      if (i) { const k = base + i * 2; idx.push(k - 2, k - 1, k, k - 1, k + 1, k); }
    });
  };
  for (const L of lifts) {
    // One side: only as many points as the curve needs (within 4 cm).
    const side = e => {
      const out = [], n = L.cable.length - 1, from = Math.max(0, Math.floor(L.s0 / L.step)), to = Math.min(n, Math.ceil(L.s1 / L.step));
      let i = from;
      const put = j => out.push(cableAt(L, Math.min(L.s1, Math.max(L.s0, j * L.step)), e, new THREE.Vector3()));
      put(i);
      while (i < to) {
        let j = i + 1;
        const flat = k => { for (let q = i + 1; q < k; q++) if (Math.abs(L.cable[i] + (L.cable[k] - L.cable[i]) * (q - i) / (k - i) - L.cable[q]) > (L.big ? 0.06 : 0.035)) return false; return true; };
        while (j < to && j - i < 60 && flat(j + 1)) j++;
        put(i = j);
      }
      return out;
    };
    const up = side(1), down = side(-1).reverse();
    const turn = (p, e) => { const o = []; for (let i = 1; i < 12; i++) { const a = i / 12 * Math.PI, c = Math.cos(a) * e, k = Math.sin(a) * e; o.push(new THREE.Vector3(p.x + L.half * (-L.dir.z * c + L.dir.x * k), p.y, p.z + L.half * (L.dir.x * c + L.dir.z * k))); } return o; };
    if (L.big) {
      // Two thick track cables each side, and the thin one that pulls between them.
      for (const line of [up, down]) for (const o of [-0.42, 0, 0.42]) ribbon(line.map(p => new THREE.Vector3(p.x - L.dir.z * o, p.y - (o ? 0 : 0.12), p.z + L.dir.x * o)), o ? 0.05 : CABLE_R);
    } else ribbon([...up, ...turn(L.stops[L.stops.length - 1], 1), ...down, ...turn(L.stops[0], -1), up[0]], CABLE_R);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('way', new THREE.Float32BufferAttribute(way, 3));
  g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
  g.setIndex(idx);
  const pixel = { value: 0.002 };
  const mat = new THREE.MeshBasicMaterial({ color: 0x2c333a, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  mat.onBeforeCompile = sh => {
    sh.uniforms.pixel = pixel;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 way; attribute float edge; uniform float pixel; varying float vThin;')
      .replace('#include <begin_vertex>', `
        vec3 toEye = cameraPosition - position;
        float far = length(toEye);
        // Half a pixel's width at this distance; the cable is never narrower than that.
        float least = 0.6 * pixel * far / projectionMatrix[1][1], wide = max(abs(edge), least);
        vThin = pow(abs(edge) / wide, 0.55);
        vec3 transformed = position + normalize(cross(way, toEye)) * wide * sign(edge);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vThin;')
      .replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.a *= vThin;');
  };
  const mesh = new THREE.Mesh(g, mat);
  mesh.frustumCulled = false;
  mesh.onBeforeRender = r => { pixel.value = 2 / r.domElement.height; };
  return mesh;
}

// ---------- Put it all together ----------
export function buildLifts(terrain, scene) {
  const defs = terrain.meta.lifts || [];
  // Stations sit on levelled ground.
  for (const d of defs) for (const s of d.stations) terrain.calm(s.x, s.z, 30);
  const stations = [];
  const lifts = defs.map(d => makeLift(terrain, d, stations));
  for (const L of lifts) {
    loopLengths(L);
    L.count = Math.max(1, Math.floor(L.loopU / (L.big ? 300 : CARRIER_EVERY)));
    L.every = L.loopU / L.count;
    L.travel = 0;            // how far the whole loop of chairs has moved
    L.mine = -1;             // which chair is yours (while you're riding)
    L.paint = rgb(pick(PAINT, L.name, 0x31566e));
    L.yaw = Math.atan2(L.dir.x, L.dir.z);
  }
  const group = new THREE.Group();
  scene.add(group);

  // Two materials do for everything. `painted` adds one trick: copies of a shape can
  // each have their own colour, but only on the parts marked as painted.
  const metal = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 45, specular: 0x3a3f44 });
  const painted = new THREE.MeshPhongMaterial({ vertexColors: true, shininess: 60, specular: 0x4a5056 });
  const paintTrick = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float paint;')
      .replace('#include <color_vertex>', THREE.ShaderChunk.color_vertex.replace('vColor.xyz *= instanceColor.xyz;', 'vColor.xyz *= mix(vec3(1.0), instanceColor.xyz, paint);'));
  };
  painted.onBeforeCompile = paintTrick;

  // A pool of identical copies. Each frame: clear(), put() the ones in view, done().
  const pool = (geo, mat, max, colours = false) => {
    const mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, max));
    mesh.count = 0; mesh.frustumCulled = false;
    if (colours) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(Math.max(1, max) * 3), 3);
    for (const a of [mesh.instanceMatrix, mesh.instanceColor]) if (a) a.setUsage(THREE.DynamicDrawUsage);
    group.add(mesh);
    return mesh;
  };
  // Put a copy at (x, y, z) facing (fx, fz), rocked sideways by `rock` radians, stretched kx/ky/kz.
  const put = (mesh, x, y, z, fx, fz, rock = 0, kx = 1, ky = 1, kz = 1, colour = null) => {
    const a = mesh.instanceMatrix.array, i = mesh.count++, o = i * 16;
    a[o] = fz * kx; a[o + 1] = rock * kx; a[o + 2] = -fx * kx; a[o + 3] = 0;
    a[o + 4] = -fz * rock * ky; a[o + 5] = ky; a[o + 6] = fx * rock * ky; a[o + 7] = 0;
    a[o + 8] = fx * kz; a[o + 9] = 0; a[o + 10] = fz * kz; a[o + 11] = 0;
    a[o + 12] = x; a[o + 13] = y; a[o + 14] = z; a[o + 15] = 1;
    if (colour) { const c = mesh.instanceColor.array; c[i * 3] = colour[0]; c[i * 3 + 1] = colour[1]; c[i * 3 + 2] = colour[2]; }
  };
  const done = mesh => {       // send only the slots in use to the graphics card
    for (const [a, n] of [[mesh.instanceMatrix, 16], [mesh.instanceColor, 3]]) if (a && mesh.count) { a.clearUpdateRanges(); a.addUpdateRange(0, mesh.count * n); a.needsUpdate = true; }
  };

  // ----- Towers -----
  const towers = [];
  for (const L of lifts) L.towers.forEach((t, i) => towers.push({ L, ...t, number: i + 1 }));
  const poles = pool(poleGeometry(), metal, towers.length), heads = pool(headGeometry(), metal, towers.length);
  const towersFar = pool(towerFarGeometry(), metal, towers.length), feet = pool(footGeometry(), metal, towers.length);

  // ----- Stations -----
  const keepClear = [], stops = [];
  for (const L of lifts) {
    const gondola = L.type === 'gondola';
    L.stops.forEach((p, i) => {
      const s = L.st[i], r = gondola ? 8.5 : 5.5;
      // Solid circles for the rider to bump into, up to the top of the roof.
      const top = Math.max(s.y, p.deck) + (gondola ? 8 : 7);
      keepClear.push({ x: s.x, z: s.z, r, top });
      if (p.moved) keepClear.push({ x: p.x, z: p.z, r, top });
      const out = L.big && i > 0;                       // the far end of Peak 2 Peak is over on Blackcomb
      const f = p.end || 1;
      if (!out) stops.push({ L, p, x: p.x, y: p.deck, z: p.z, fx: L.dir.x * f, fz: L.dir.z * f, kind: !gondola ? 'chair' : p.end ? 'gondola' : 'through' });
      else stops.push({ L, p, x: s.x, y: p.deck, z: s.z, fx: L.dir.x, fz: L.dir.z, kind: 'hut' });
    });
  }
  const many = kind => stops.filter(s => s.kind === kind).length;
  const stationNear = { chair: pool(chairStationGeometry(), painted, many('chair'), true), gondola: pool(gondolaStationGeometry(), painted, many('gondola'), true), through: pool(gondolaStationGeometry({ through: true }), painted, many('through'), true) };
  const chairStop = pool(chairStationGeometry(true), painted, stops.length, true), gondolaStop = pool(gondolaStationGeometry({ far: true }), painted, stops.length, true);
  const stationFar = { chair: chairStop, gondola: gondolaStop, through: gondolaStop };

  // ----- Signs and tower numbers: one mesh for the whole mountain -----
  const sheet = signSheet(lifts.map(L => L.name)), signs = new Kit();
  signs.white = sheet.white;
  const place = (x, y, z, fx, fz) => { signs.m = new THREE.Matrix4().set(fz, 0, fx, x, 0, 1, 0, y, -fx, 0, fz, z, 0, 0, 0, 1); };
  // A board w wide facing out along (nx, nz) in the station's own directions.
  const board = (uv, x, y, z, w, h, nx, nz, thick = true) => {
    const p = (a, b, o) => [x + nz * a + nx * o, y + b, z - nx * a + nz * o], W = w / 2, H = h / 2, d = 0.09;
    signs.quad(p(-W, -H, d), p(W, -H, d), p(W, H, d), p(-W, H, d), WHITE, [nx, 0, nz], uv);
    if (thick) signs.beam(p(-W, 0, d / 2 - 0.01), p(W, 0, d / 2 - 0.01), d, DARK, h);
  };
  for (const s of stops) {
    place(s.x, s.y, s.z, s.fx, s.fz);
    const uv = sheet.name(lifts.indexOf(s.L));
    if (s.kind === 'chair') {
      for (const x of [-1, 1]) board(uv, x * (CHAIR_WIDE / 2 + 0.01), 5.14, 2.6, 6.2, 0.78, x, 0);
      board(uv, 0, 5.14, 9.82, 5.4, 0.68, 0, 1); board(uv, 0, 5.14, -6.66, 4.8, 0.6, 0, -1);
    } else if (s.kind === 'hut') {
      // A small patrol hut where the real map runs out.
      signs.box(0, 0.4, 0, 9, 4, 7, STONE); signs.box(0, 3.4, 0, 8.8, 2.4, 6.8, TIMBER);
      for (const e of [-1, 1]) signs.tri([e * 4.4, 4.6, e * 3.4], [e * 4.4, 4.6, -e * 3.4], [e * 4.4, 7.2, 0], TIMBER, [e, 0, 0]);
      for (const e of [-1, 1]) { const a = [-5.2, 4.1, e * 4.2], b = [5.2, 4.1, e * 4.2], c = [5.2, 7.5, 0], d = [-5.2, 7.5, 0]; if (e > 0) signs.quad(a, b, c, d, SNOW); else signs.quad(b, a, d, c, SNOW); }
      for (const x of [-2.4, 0, 2.4]) for (const e of [-1, 1]) signs.box(x, 3.4, e * 3.42, 1.2, 1.2, 0.08, rgb(0xf2b865));
    } else {
      const slope = z => 4.1 + 2.35 + (z + 7.4) * 0.075 + 0.2;
      board(uv, 0, slope(9.2) - 0.02, 9.22, 6.4, 0.78, 0, 1);
      if (s.kind === 'gondola') board(uv, 0, 4.75, -6.34, 7.2, 0.86, 0, -1); else board(uv, 0, slope(-7.4), -7.42, 6.4, 0.78, 0, -1);
      for (const x of [-1, 1]) board(uv, x * 6.0, 4.35, 0, 6.6, 0.82, x, 0);
    }
  }
  for (const t of towers) {
    const k = t.L.big ? 2.2 : 1, y = Math.min(t.y - 2.4 * k, t.ground + 4.4), r = (poleR((t.y - y) / k) + 0.02) * k + 0.04, w = t.L.big ? 1.1 : 0.62;
    place(t.x, y, t.z, t.L.dir.x, t.L.dir.z);
    for (const e of [-1, 1]) board(sheet.number(t.number), 0, 0, e * (e > 0 ? r + 0.26 : r), w, w, 0, e, false);
  }
  const signMesh = new THREE.Mesh(signs.geometry({ uv: true }), new THREE.MeshLambertMaterial({ vertexColors: true, map: sheet.tex }));
  group.add(signMesh, cableMesh(lifts));

  // ----- Chairs and cabins -----
  const total = f => lifts.filter(f).reduce((a, L) => a + L.count, 0);
  const chairs = {}, mine = {};
  for (const n of new Set(lifts.filter(L => L.seats).map(L => L.seats))) chairs[n] = pool(chairGeometry(n), painted, total(L => L.seats === n));
  const chairsFar = pool(chairFarGeometry(), painted, total(L => L.seats));
  const cabins = pool(cabinGeometry(), painted, total(L => !L.seats && !L.big), true);
  const cabinsBig = pool(cabinGeometry({ w: 2.6, l: 3.7, h: 2.6, floor: 5.0, big: true }), painted, total(L => L.big), true);
  const cabinsFar = pool(cabinFarGeometry(), painted, total(L => !L.seats), true);
  const SECOND = rgb(0x1f4f86);          // every other Peak 2 Peak cabin is blue

  // Far-off copies don't need shadows. (main.js switches shadows on for everything
  // once the course is built, so this waits for the first update.)
  let first = true;
  const farOnes = [towersFar, chairsFar, cabinsFar, chairStop, gondolaStop];

  let clock = -1, seen = { x: 1e9, z: 1e9 }, riding = null;
  function update(t, near) {
    if (first) { first = false; for (const m of farOnes) m.castShadow = false; signMesh.castShadow = false; }
    // 30 updates a second is plenty, but every frame while you ride alongside them.
    if (!riding && t - clock < 1 / 30) return;
    const dt = clock < 0 ? 0 : Math.min(1, t - clock);
    clock = t;

    const far2 = CARRIERS_SEEN ** 2, near2 = NEAR.carrier ** 2;
    for (const n in chairs) chairs[n].count = 0;
    chairsFar.count = cabins.count = cabinsBig.count = cabinsFar.count = 0;
    for (const L of lifts) {
      if (L !== riding) L.travel += dt * SPEED * (L.big ? 1.5 : 1);
      for (let i = 0; i < L.count; i++) {
        if (L.mine === i) continue;                    // yours is drawn by carry()
        loopAt(L, i * L.every + L.travel, spot);
        const d2 = (spot.x - near.x) ** 2 + (spot.z - near.z) ** 2;
        if (d2 > far2) continue;
        const rock = Math.sin(t * 1.1 + i * 2.4) * 0.018, close = d2 < near2;
        if (L.seats) {
          if (close) put(chairs[L.seats], spot.x, spot.y, spot.z, spot.fx, spot.fz, rock);
          else put(chairsFar, spot.x, spot.y, spot.z, spot.fx, spot.fz, rock, L.seats / 4);
        } else if (L.big) {
          // Way out over the valley, cabins shrink into the haze where the map ends.
          const left = Math.hypot(spot.x - L.st[1].x, spot.z - L.st[1].z), k = Math.min(1, Math.max(0, (left - 40) / 250));
          const c = i % 2 ? SECOND : L.paint;
          if (d2 < near2 * 9) put(cabinsBig, spot.x, spot.y, spot.z, spot.fx, spot.fz, rock * 0.4, k, k, k, c);
          else put(cabinsFar, spot.x, spot.y, spot.z, spot.fx, spot.fz, 0, 1.35 * k, 1.35 * k, 1.6 * k, c);
        } else put(close ? cabins : cabinsFar, spot.x, spot.y, spot.z, spot.fx, spot.fz, rock, 1, 1, 1, L.paint);
      }
    }
    for (const n in chairs) done(chairs[n]);
    done(chairsFar); done(cabins); done(cabinsBig); done(cabinsFar);

    // Towers and stations stay put: only choose near or far shapes again after moving a bit.
    if ((near.x - seen.x) ** 2 + (near.z - seen.z) ** 2 < 100) return;
    seen = { x: near.x, z: near.z };
    poles.count = heads.count = towersFar.count = feet.count = 0;
    for (const t of towers) {
      const d2 = (t.x - near.x) ** 2 + (t.z - near.z) ** 2, d = t.L.dir, b = t.L.big;
      if (d2 > TOWERS_SEEN ** 2) continue;
      const wide = t.L.half / (GAP / 2);
      if (d2 < (NEAR.tower * (b ? 2.5 : 1)) ** 2) {
        put(poles, t.x, t.y, t.z, d.x, d.z, 0, b ? 2.2 : 1, b ? 1.9 : 1, b ? 2.2 : 1);
        put(heads, t.x, t.y, t.z, d.x, d.z, 0, wide, b ? 1.5 : 1, b ? 2 : 1);
        // Tip the wheels to follow the cable uphill.
        const a = heads.instanceMatrix.array, o = (heads.count - 1) * 16; a[o + 9] = t.tilt * (b ? 2 : 1);
      } else put(towersFar, t.x, t.y, t.z, d.x, d.z, 0, b ? 1.8 : 1, b ? 1.9 : 1, b ? 1.8 : 1);
      if (d2 < 700 * 700) put(feet, t.x, t.ground, t.z, d.x, d.z, 0, b ? 2.2 : 1, 1, b ? 2.2 : 1);
    }
    for (const m of [poles, heads, towersFar, feet]) done(m);
    const all = [...Object.values(stationNear), chairStop, gondolaStop];
    for (const m of all) m.count = 0;
    for (const s of stops) {
      if (s.kind === 'hut') continue;
      const d2 = (s.x - near.x) ** 2 + (s.z - near.z) ** 2;
      put((d2 < NEAR.station ** 2 ? stationNear : stationFar)[s.kind], s.x, s.y, s.z, s.fx, s.fz, 0, 1, 1, 1, s.L.paint);
    }
    for (const m of all) done(m);
  }

  // Lift you could ride from here: a bottom (or mid) station within 30 m.
  function boardable(x, z) {
    for (const L of lifts) {
      if (!L.rideable) continue;
      for (let i = 0; i < L.st.length - 1; i++) {
        const s = L.st[i];
        if ((s.x - x) ** 2 + (s.z - z) ** 2 < 30 * 30) return { lift: L, from: i };
      }
    }
    return null;
  }

  // A ride from station `from` to the top, squeezed into at most RIDE_MAX seconds.
  function ride(lift, from) {
    const clear = lift.seats ? BOARD.chair : BOARD.gondola;
    const start = lift.stops[from].s + clear, dist = lift.s1 - clear - start;
    return {
      lift, start, dist, t: 0,
      duration: Math.min(RIDE_MAX, Math.max(5, dist / RIDE_SPEED)),
      pos(out) {
        lift.at = start + dist * Math.min(1, this.t / this.duration);
        return cableAt(lift, lift.at, 1, out);
      },
    };
  }

  // ----- The chair or cabin you are riding in, drawn at your position -----
  for (const n in chairs) {
    mine[n] = new THREE.Mesh(chairGeometry(+n, true), metal);
    mine[n].visible = false; group.add(mine[n]);
  }
  // The cabin: solid parts, and separate see-through windows.
  const frameMat = painted.clone(); frameMat.side = THREE.DoubleSide; frameMat.onBeforeCompile = paintTrick;
  const cabinFrame = new THREE.InstancedMesh(cabinGeometry({ glass: 'none', fine: true }), frameMat, 1);
  cabinFrame.setMatrixAt(0, new THREE.Matrix4());
  cabinFrame.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array([1, 1, 1]), 3);
  const cabinGlass = new THREE.Mesh(cabinGeometry({ glass: 'only', fine: true }), new THREE.MeshPhongMaterial({
    color: 0x9fc0d8, transparent: true, opacity: 0.16, shininess: 120, specular: 0xffffff, side: THREE.DoubleSide, depthWrite: false }));
  const myCabin = new THREE.Group();
  myCabin.add(cabinFrame, cabinGlass);
  myCabin.visible = false; cabinFrame.frustumCulled = false;
  group.add(myCabin);

  function carry(lift, pos) {
    if (riding !== lift) {
      // Getting on: the nearest chair on the way up becomes yours. Getting off: give it back.
      if (riding) riding.mine = -1;
      riding = lift || null;
      for (const n in mine) mine[n].visible = !!lift && lift.seats === +n;
      myCabin.visible = !!lift && !lift.seats;
      if (lift) {
        lift.mine = ((Math.round((rideU(lift) - lift.travel) / lift.every) % lift.count) + lift.count) % lift.count;
        if (!lift.seats) { cabinFrame.instanceColor.array.set(lift.paint); cabinFrame.instanceColor.needsUpdate = true; }
      }
    }
    if (!lift) return;
    // The whole loop moves with you, so the chairs ahead and behind keep their distance.
    lift.travel = rideU(lift) - lift.mine * lift.every;
    const c = lift.seats ? mine[lift.seats] : myCabin;
    c.position.copy(pos);
    c.rotation.y = lift.yaw;
  }
  // Your distance up the line, as a place on the loop.
  const rideU = L => (L.at ?? L.s0) - L.s0 + EASE_U - EASE;
  // Seat height below the cable: on the chair's bench, or standing on the cabin floor.
  const seatDrop = lift => (lift.type === 'gondola' ? FLOOR : SEAT);

  return { lifts, update, boardable, ride, carry, seatDrop, keepClear };
}
