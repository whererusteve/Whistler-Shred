// Wires everything together: loads the mountain, runs the game loop, keeps score
// and moves between the menus and the snow.
//
// Where to find things:
//   rider.js   how riding feels (physics)      figure.js  how the rider moves and grabs
//   tricks.js  what tricks are worth           goals.js   goals, belts and unlocks
//   race.js    gates, medals, ghosts           course.js  where stars, jumps and rails go
//   camera.js  the view                        fx.js      snow, sparkles, weather
//   hud.js     score display                   gfx.js     light, sky, snow surface
import * as THREE from '../vendor/three.module.min.js';
import { loadTerrain } from './terrain.js';
import { buildCourse } from './course.js';
import { Rider } from './rider.js';
import { Sound } from './audio.js';
import { loadOutfit, setReflections } from './outfit.js';
import { QUALITY, LOW, SKY, SKY_ID, SKIES, installAir, makeSky, makeLights, makeGround, shadows, Trail } from './gfx.js';
import { Snow, Snowfall, Halos, LandingRing, Streaks, makeReflections } from './fx.js';
import { Backdrop } from './backdrop.js';
import { CameraRig } from './camera.js';
import { Controls } from './controls.js';
import { Chain, SCORE, STOKE, describeAir, airPoints, describeGrind, grindPoints } from './tricks.js';
import { Progress, BELTS } from './goals.js';
import { Race, Ghost, RACE } from './race.js';
import { Locker } from './locker.js';
import { wireTracks } from './tracks.js';
import { MountainMap } from './map.js';
import * as hud from './hud.js';

// Pick a run with #peak-to-creek or ?course=peak-to-creek; free ride by default.
const COURSE_ID = location.hash.slice(1) || new URLSearchParams(location.search).get('course') || 'freeride';
const $ = id => document.getElementById(id);
const store = {
  get(k, or) { try { return localStorage.getItem(`peakrush.${k}`) ?? or; } catch { return or; } },
  set(k, v) { try { localStorage.setItem(`peakrush.${k}`, v); } catch { /* private mode: fine */ } },
};
const buzz = ms => { try { navigator.vibrate?.(ms); } catch { /* not allowed: fine */ } };

// ---------- Renderer, scene, camera ----------
const renderer = new THREE.WebGLRenderer({ canvas: $('game'), antialias: true, powerPreference: 'high-performance' });
let sharpness = Math.min(window.devicePixelRatio, QUALITY.pixelRatio);
renderer.setPixelRatio(sharpness);
// Film-like response to bright light: sunlit snow stays detailed instead of going flat white.
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = SKY.exposure;
renderer.autoClear = false;   // two passes a frame: the far mountains, then the ski area
const scene = new THREE.Scene();
// Distant slopes fade into the air (see installAir in gfx.js). 1 = a clear day.
scene.fog = new THREE.FogExp2(0xffffff, SKY.air);
const camera = new THREE.PerspectiveCamera(55, 1, 0.3, QUALITY.viewDistance);
const lights = makeLights(scene, renderer);
let terrain, course, rider, rig, snow, snowfall, halos, ring, streaks, trail, ground, sky, backdrop, locker, map, race, ghost;

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  for (const f of [snow, snowfall, halos]) if (f) f.setSize(h * renderer.getPixelRatio(), camera.fov);
}
window.addEventListener('resize', resize);

// ---------- Game state ----------
const sound = new Sound();
// state: loading, intro (menu), locker, countdown, playing, riding (a lift), finished, photo
const game = { state: 'loading', mode: 'cruise', time: 0, stars: 0, streak: 0, lastStar: -9, routeIndex: 0, spawn: 0, gnar: 0, resumeState: null,
  crashes: 0, bestChain: 0, bestTrick: null, topSpeed: 0, seen: new Set(), count: 0 };
const chain = new Chain({
  change: () => hud.showChain(chain),
  full: () => { hud.feed('Full Stoke', 0, 'small'); sound.stokeFull(); },
  bank: (points, mult, count) => {
    game.gnar += points; game.bestChain = Math.max(game.bestChain, points);
    hud.endChain('banked', points); setTimeout(hud.bumpScore, 620);
    sound.trick(points, mult);
    progress.event({ type: 'bank', points, mult, count, total: game.gnar });
  },
  lost: points => { if (points) hud.endChain('lost', points); },
});
const progress = new Progress({
  goal: text => { hud.card(text, 'Goal done', 'goal'); sound.goal(); },
  belt: (belt, unlocks) => {
    hud.card(`${belt.name} belt`, unlocks.length ? `Unlocked: ${unlocks.map(u => u[2]).join(', ')}` : '', 'belted', belt.color);
    sound.levelUp();
  },
});
const setState = s => {
  game.state = s;
  const b = document.body.classList;
  b.toggle('menu', s === 'intro' || s === 'loading'); b.toggle('in-locker', s === 'locker'); b.toggle('in-photo', s === 'photo');
  b.toggle('finished', s === 'finished'); b.toggle('lifting', s === 'riding');
};
const inPlay = () => game.state === 'playing' || game.state === 'countdown' || game.state === 'riding';

// ---------- Controls ----------
const controls = new Controls((code, e) => {
  const s = game.state;
  const box = [...document.querySelectorAll('.panel:not(#intro):not(#finish):not(#locker)')].find(p => !p.hidden);
  if (code === 'Escape') {
    if (box) return closeBox(box);
    if (s === 'photo') photo(false); else if (s === 'locker') openLocker(false); else if (s === 'intro' && game.resumeState) resume(); else if (s !== 'intro') openMenu();
  } else if (box) return;
  else if (code === 'KeyR' && (inPlay() || s === 'finished')) { if (s === 'finished') begin(); else restart(); }
  else if (code === 'KeyL' || code === 'KeyE') boardLift();
  else if (code === 'KeyP' && (inPlay() || s === 'photo' || s === 'finished')) photo(s !== 'photo');
  else if (code === 'KeyM' && inPlay()) openMap();
  else if (code === 'KeyN' && inPlay() && sound.player.on) sound.player.next();
  else if (code === 'Space' && s === 'riding') skipRide();
  else if (code === 'Enter' && e?.target?.tagName !== 'BUTTON' && e?.target?.tagName !== 'SELECT') { if (s === 'intro') (game.resumeState ? resume : begin)(); else if (s === 'finished' && performance.now() - game.doneAt > 900) begin(); }
}, inPlay);

// ---------- Starting, stopping, menus ----------
// Put the rider at (x, z) facing downhill, first stepping downhill until clear
// of lift stations and buildings (many drop-in spots are at a lift's top).
function placeClear(x, z) {
  const blocked = () => course.lifts.keepClear.some(k => (k.x - x) ** 2 + (k.z - z) ** 2 < (k.r + 9) ** 2)
    || course.buildings.hit(x, z, terrain.terrainHeight(x, z), 6);
  for (let i = 0; i < 25 && blocked(); i++) {
    const n = terrain.normalAt(x, z), d = Math.hypot(n.x, n.z) || 1;
    x += (n.x / d) * 4; z += (n.z / d) * 4;
  }
  const n = terrain.normalAt(x, z), d = Math.hypot(n.x, n.z) || 1;
  rider.place(x, z, n.x / d || 0, n.z / d || 1, 0);
}
function endRide() {
  ride = null; rider.seated = false;
  course.lifts.carry(null);
  $('lift-skip').hidden = true;
}

// Back to the start of the run (or the drop-in spot), with a clean slate.
function restart() {
  if (!course) return;
  endRide();
  if (course.route) {
    const s = course.route.at(0), a = course.route.at(25), dx = a.x - s.x, dz = a.z - s.z, d = Math.hypot(dx, dz);
    rider.place(s.x, s.z, dx / d, dz / d, 0);
  } else {
    const sp = course.spawns[game.spawn] || course.spawns[0];
    if (sp.dx !== undefined) { const d = Math.hypot(sp.dx, sp.dz); rider.place(sp.x, sp.z, sp.dx / d, sp.dz / d, 0); }
    else placeClear(sp.x, sp.z);
    game.seen = new Set();
  }
  for (const st of course.stars) st.got = -1;
  Object.assign(game, { stars: 0, streak: 0, lastStar: -9, time: 0, routeIndex: 0, gnar: 0, crashes: 0, bestChain: 0, bestTrick: null, topSpeed: 0 });
  chain.reset(); chain.stoke = 0; hud.showChain(chain); $('chain').classList.remove('on', 'banked', 'lost');
  rider.events.length = 0; rider.cheer = 0;
  havePrev = false; acc = 0;
  trail.clear();
  $('finish').hidden = true;
  const racing = game.mode === 'race';
  if (course.route) { course.gateGroup.visible = racing; course.starMesh.visible = !racing; }
  halos.points.visible = !racing;
  if (race) { race.reset(); if (racing && race.best) { ghost.load(race.best, rider.outfit); } else ghost.load(null); }
  rig.snap(rider);
  if (inPlay() || game.state === 'finished') { rig.mode = 'chase'; rig.snap(rider); startRun(); }
}
// A race counts you in; otherwise you just go.
function startRun() {
  sound.setMood('ride');
  if (game.mode === 'race') { setState('countdown'); game.count = 3.4; game.counted = 4; }
  else setState('playing');
}

function openMenu() {
  if (game.state === 'intro' || game.state === 'loading') return;
  game.resumeState = game.state === 'finished' ? null : game.state;
  setState('intro');
  $('finish').hidden = true; $('intro').hidden = false;
  $('resume').hidden = !game.resumeState;
  $('drop').textContent = 'Start over';
  if (!game.resumeState) $('drop').textContent = 'Drop in';
  controls.clear();
  hud.menuProgress(progress, BELTS);
  sound.ui('open'); sound.setMood('title');
  if (!ride) rig.go('title', 1.4);
  progress.save();
}
function resume() {
  $('intro').hidden = true;
  setState(game.resumeState || 'playing');
  game.resumeState = null;
  sound.ui('close'); sound.setMood(ride ? 'lift' : 'ride');
  rig.go(ride && ride.lift.type !== 'gondola' ? 'chair' : 'chase', 0.9);
}
// The paused run is over: back to the start, still on the menu.
function noResume() { game.resumeState = null; $('resume').hidden = true; $('drop').textContent = 'Drop in'; restart(); rig.go('title', 0); }
// Drop in: from the menu, or straight back in from the finish.
function begin() {
  if ($('drop').disabled) return;
  sound.start(); sound.ui('tap');
  document.activeElement?.blur();
  const fromMenu = game.state === 'intro' && !game.resumeState;
  game.resumeState = null;
  $('intro').hidden = true; $('locker').hidden = true;
  restart();
  rig.mode = fromMenu ? 'title' : 'chase';
  if (fromMenu) { rig.update(0, rider); rig.go('chase', game.mode === 'race' ? 2.2 : 1.5); }
  startRun();
}

function openBox(id) { sound.ui('open'); $(id).hidden = false; document.body.classList.add('boxed'); controls.clear(); if (inPlay()) { game.heldState = game.state; game.state = 'paused'; sound.setPaused(true); } }
function closeBox(box) { sound.ui('close'); box.hidden = true; document.body.classList.remove('boxed'); if (game.heldState) { game.state = game.heldState; game.heldState = null; sound.setPaused(false); } }
function openMap() {
  map.open(rider, i => {
    game.spawn = i; $('spawn-pick').value = i;
    game.heldState = null; sound.setPaused(false); $('map').hidden = true; document.body.classList.remove('boxed');
    if (game.state === 'paused') game.state = 'playing';
    if (game.state === 'intro') { game.resumeState = null; begin(); } else restart();
  });
  openBox('map');
}
function openLocker(open) {
  $('locker').hidden = !open; $('intro').hidden = open;
  setState(open ? 'locker' : 'intro');
  sound.ui(open ? 'open' : 'close');
  if (open) locker.open();
  rig.go(open ? 'locker' : 'title', 0.9);
}

// ---------- Photo mode ----------
// Freezes the world so you can walk the camera round the rider.
function photo(on) {
  if (on) {
    if (game.state === 'finished' && $('finish').hidden) return;     // let the results come up first
    game.photoFrom = game.state; setState('photo'); $('photobar').hidden = false; $('finish').hidden = true;
    const d = new THREE.Vector3().subVectors(camera.position, rider.p), f = rider.forward(), way = (rider.outfit.stance === 'goofy' ? -1 : 1) * (rider.sw ? -1 : 1);
    rig.orbit.a = Math.atan2(d.x, d.z) - Math.atan2(-f.z * way, f.x * way); rig.orbit.up = 0.25; rig.orbit.r = 5;
    rig.go('photo', 0.6); sound.setPaused(true);
  } else {
    setState(game.photoFrom); $('photobar').hidden = true; sound.setPaused(false);
    if (game.state === 'finished') $('finish').hidden = false;
    rig.go(game.state === 'finished' ? 'finish' : ride && ride.lift.type !== 'gondola' ? 'chair' : 'chase', 0.6);
  }
  controls.clear();
}
const fingers = new Map();
$('game').addEventListener('pointerdown', e => { if (game.state === 'photo') fingers.set(e.pointerId, [e.clientX, e.clientY]); });
window.addEventListener('pointermove', e => {
  const was = fingers.get(e.pointerId);
  if (!was || game.state !== 'photo') return;
  const o = rig.orbit;
  if (fingers.size === 2) {
    const other = [...fingers].find(([id]) => id !== e.pointerId)[1], d = p => Math.hypot(p[0] - other[0], p[1] - other[1]);
    o.r = THREE.MathUtils.clamp(o.r * d(was) / Math.max(20, d([e.clientX, e.clientY])), 1.4, 16);
  } else { o.a -= (e.clientX - was[0]) * 0.007; o.up = THREE.MathUtils.clamp(o.up + (e.clientY - was[1]) * 0.005, -0.5, 1.35); }
  fingers.set(e.pointerId, [e.clientX, e.clientY]);
});
for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, e => fingers.delete(e.pointerId));
$('game').addEventListener('wheel', e => { if (game.state === 'photo') rig.orbit.r = THREE.MathUtils.clamp(rig.orbit.r * Math.exp(e.deltaY * 0.001), 1.4, 16); }, { passive: true });
async function savePhoto() {
  draw();                                                // the picture has to be fresh to be copied
  const blob = await new Promise(done => $('game').toBlob(done, 'image/jpeg', 0.93));
  const file = new File([blob], 'peak-rush.jpg', { type: 'image/jpeg' });
  // Phones: the share sheet, where you can save it to your photos. Computers: a download.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (err) { if (err.name === 'AbortError') return; }
  }
  // Inside another page (such as a preview) downloads can be blocked, so show the picture instead.
  if (window.self !== window.top) {
    const img = $('photo-img'); URL.revokeObjectURL(img.src); img.src = URL.createObjectURL(blob);
    return openBox('photobox');
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

// ---------- Stars ----------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _v = new THREE.Vector3(), _yAxis = new THREE.Vector3(0, 1, 0);
// Where the rider's body was last frame. Stars are collected anywhere along the
// path between then and now, so fast riders on slow phones don't skip past them.
const bodyNow = new THREE.Vector3(), bodyPrev = new THREE.Vector3(), feetPrev = new THREE.Vector3();
let havePrev = false;
const STAR_REACH = 2.5, STAR_SIZE = 1.15;
function distToPath(st, a, b) {
  const abx = b.x - a.x, aby = b.y - a.y, abz = b.z - a.z, len2 = abx * abx + aby * aby + abz * abz;
  const t = len2 > 0 ? THREE.MathUtils.clamp(((st.x - a.x) * abx + (st.y - a.y) * aby + (st.z - a.z) * abz) / len2, 0, 1) : 0;
  return Math.hypot(a.x + abx * t - st.x, a.y + aby * t - st.y, a.z + abz * t - st.z);
}
// Stars are sorted into 100 m squares so each frame only the ones near the
// rider are checked and animated.
let starGrid = null;
function starsNear(x, z, r) {
  if (!starGrid) {
    starGrid = new Map();
    for (const st of course.stars) {
      const k = `${Math.floor(st.x / 100)},${Math.floor(st.z / 100)}`;
      if (!starGrid.has(k)) starGrid.set(k, []);
      starGrid.get(k).push(st);
    }
  }
  const out = [], n = Math.ceil(r / 100), ci = Math.floor(x / 100), cj = Math.floor(z / 100);
  for (let b = -n; b <= n; b++) for (let a = -n; a <= n; a++) {
    const list = starGrid.get(`${ci + a},${cj + b}`);
    if (list) out.push(...list);
  }
  return out;
}
function collect(st, now) {
  st.got = now;
  game.stars++;
  game.streak = now - game.lastStar < 2.2 ? game.streak + 1 : 1;
  game.lastStar = now;
  sound.star(game.streak);
  snow.twinkle(st.x, st.y, st.z, 9, 3.5);
  chain.spice(0, STOKE.star, 0.35);
  progress.event({ type: 'star', streak: game.streak });
}
// Stars are packed into the first slots of one instanced mesh each frame.
function updateStars(now) {
  const mesh = course.starMesh;
  bodyNow.copy(rider.p).addScaledVector(rider.n, 0.9);
  if (!havePrev) { bodyPrev.copy(bodyNow); havePrev = true; }
  halos.begin();
  let n = 0;
  if (mesh.visible) {
    _q.setFromAxisAngle(_yAxis, now * 2.6);
    // On a course every star is drawn (a few hundred); free ride draws those within 900 m.
    for (const st of (course.route ? course.stars : starsNear(rider.p.x, rider.p.z, 900))) {
      if (st.got < 0 && rider.crashed <= 0 && game.state === 'playing' && distToPath(st, bodyPrev, bodyNow) < STAR_REACH) collect(st, now);
      if (st.got >= 0) {
        const e = now - st.got;
        if (e > 0.2) continue;                             // collected: gone
        _s.setScalar(STAR_SIZE * (1 - e * 5) * 0.7); _v.set(st.x, st.y, st.z).lerp(bodyNow, e * 4);
      } else {
        _v.set(st.x, st.y + Math.sin(now * 2 + st.i) * 0.12, st.z);
        const near = _v.distanceTo(camera.position);       // missed ones shrink away before they hit the lens
        if (near < 1.8) continue;
        _s.setScalar(STAR_SIZE * Math.min(1, (near - 1.8) / 2.6));
        if (near > 4) halos.add(_v.x, _v.y, _v.z);
      }
      mesh.setMatrixAt(n++, _m.compose(_v, _q, _s));
    }
  }
  mesh.count = n; mesh.instanceMatrix.needsUpdate = true;
  halos.end();
  bodyPrev.copy(bodyNow);
}

// ---------- What just happened? ----------
// The physics leaves notes about each jump, landing, grind and near miss. Here
// they turn into points, sounds, snow and shaking.
function handleEvents() {
  for (const e of rider.events) {
    if (e.type === 'jump') {
      sound.jump(e.power);
      if (e.perfect) { chain.spice(SCORE.perfectPop, STOKE.pop, 0.8); hud.feed('Perfect pop', 0, 'small'); }
      if (e.power > 0.3) snow.burst(rider.p, rider.v, 0.18);
    } else if (e.type === 'grab') sound.grab();
    else if (e.type === 'land') landed(e);
    else if (e.type === 'grind') { sound.grindStart(e.kind); rig.shake(0.18); buzz(12); }
    else if (e.type === 'grindEnd') {
      sound.grindEnd();
      if (e.dist > 2) { const name = describeGrind(e); hud.feed(name, chain.trick(name, grindPoints(e))); }
      progress.event({ type: 'grind', dist: e.dist, kind: e.kind });
    } else if (e.type === 'carve') {
      chain.spice(SCORE.carve(e.time), STOKE.carve, 1.6);
      if (e.time > 1.3) hud.feed('Deep carve', 0, 'small');
      progress.event(e);
    } else if (e.type === 'near') {
      sound.nearMiss(e.pan);
      chain.near = chain.live ? (chain.near || 0) + 1 : 1;
      chain.spice(SCORE.near, STOKE.near, 1.8);
      hud.feed('Close one', SCORE.near, 'small');
      progress.event({ type: 'near', inChain: chain.near });
    } else if (e.type === 'crash') {
      sound.crash(); buzz([40, 30, 70]);
      snow.burst(rider.p, rider.v, Math.min(2, 0.7 + e.speed / 20)); rig.shake(0.85);
      game.crashes++;
      hud.feed(chain.pot ? 'Wipeout, chain lost' : 'Wipeout', 0, 'bad');
      chain.lose(); chain.near = 0;
    }
  }
  rider.events.length = 0;
}
function landed(e) {
  sound.land(e.impact, e.quality);
  if (e.air > 0.5) { snow.burst(rider.p, rider.v, 0.25 + e.impact * 1.1); rig.shake(0.12 + e.impact * 0.6); buzz(Math.round(12 + e.impact * 40)); }
  let name = describeAir(e), points = airPoints(e);
  if (!name && e.air >= 1.4) name = e.air > 2.2 ? 'Huge air' : 'Big air';
  if (name) {
    const got = chain.trick(name, points);
    hud.feed(name, got, got >= 700 ? 'big' : '');
    if (e.quality !== 'clean') hud.feed(e.quality === 'stomped' ? 'Stomped' : 'Sketchy landing', 0, e.quality === 'stomped' ? 'small' : 'small bad');
    if (!game.bestTrick || got > game.bestTrick.points) game.bestTrick = { name, points: got };
  } else if (points > 0) chain.spice(points, 0.01, 1);
  progress.event({ ...e, type: 'air', points: name ? points : 0 });
}

// ---------- Stoke: hold Boost to burn it ----------
function boostInput(input, dt) {
  if (input.boost && (rider.boosting ? chain.stoke > 0 : chain.stoke > 0.08) && !rider.crashed) {
    if (!game.boosting) { game.boosting = true; sound.boostStart(); rig.shake(0.2); buzz(20); }
    chain.stoke = Math.max(0, chain.stoke - dt / STOKE.boostTime);
    return true;
  }
  if (game.boosting) { game.boosting = false; sound.boostEnd(); }
  return false;
}

// ---------- The score display ----------
let hudTick = 0;
function updateHud(dt) {
  hud.text('gnar', hud.num(game.gnar));
  hud.text('stars', game.mode === 'race' ? '' : course.route ? `${game.stars} / ${course.stars.length}` : `${game.stars}`);
  hud.text('speed', String(Math.round(rider.speed() * 3.6)));
  hud.text('clock', hud.fmtTime(game.time + (race ? race.missed * RACE.penalty * (game.mode === 'race') : 0)));
  hud.stoke(chain.stoke);
  if (chain.live) hud.chainTimer(chain.time / SCORE.chainTime, !rider.contact);
  const ch = $('charge'); ch.style.opacity = rider.charge > 0 ? 1 : 0; ch.firstElementChild.style.transform = `scaleX(${rider.charge})`; hud.flag(ch, 'full', rider.charge >= 1);
  const flying = !rider.contact && !rider.grind && rider.airTime > 0.2 && game.state === 'playing';
  if (flying !== game.airButtons) {
    game.airButtons = flying; document.body.classList.toggle('air', flying);
    for (const b of controls.buttons) if (b.dataset.air) { b.dataset.snow ||= b.textContent; b.firstElementChild.textContent = flying ? b.dataset.air : b.dataset.snow; }
  }
  if ((hudTick -= dt) > 0) return;
  hudTick = 0.12;
  map.draw(rider, ghost && ghost.on ? ghost.s.p : null);
  course.hideFar(rider.p.x, rider.p.z);
  hud.text('gatecount', game.mode === 'race' ? `Gate ${race.next} / ${course.gates.length}` : '');
  hud.flag($('stars').parentElement, 'none', game.mode === 'race');
  const elev = `${hud.num(rider.p.y + terrain.base)} m`;
  if (course.route) {
    const left = Math.max(0, course.route.length - course.route.s[game.routeIndex]);
    hud.text('where', left > 1000 ? `${(left / 1000).toFixed(1)} km to go` : `${Math.round(left)} m to go`);
  } else hud.text('where', elev);
  if (game.state !== 'playing') return;
  const kmh = rider.speed() * 3.6;
  if (rider.crashed <= 0) { game.topSpeed = Math.max(game.topSpeed, kmh); progress.event({ type: 'speed', kmh }); }
  // Free ride: name each place as you ride into it.
  if (!course.route) for (const sp of course.spawns) if ((sp.x - rider.p.x) ** 2 + (sp.z - rider.p.z) ** 2 < 130 ** 2 && !game.seen.has(sp) && !/^Top of/.test(sp.name)) {
    game.seen.add(sp); hud.card(sp.name.replace(/ \(.*/, ''), elev); break;
  }
}

// ---------- Main loop ----------
const STEP = 1 / 120;
let acc = 0, last = performance.now(), clock = 0;
function step(dt) {
  acc += dt;
  let n = 0;
  while (acc >= STEP && n++ < 30) {
    const input = game.state === 'finished' ? { steer: 0, brake: true } : controls.read(!rider.contact && !rider.grind && rider.airTime > 0.12);
    if (input.boost !== undefined) input.boost = boostInput(input, STEP);
    rider.step(STEP, input);
    rider.checkTrees(course);
    acc -= STEP;
  }
}
function play(dt) {
  feetPrev.copy(rider.p);
  step(dt);
  if (game.state === 'playing') {
    game.time += dt;
    chain.tick(dt, !rider.contact || !!rider.grind);
    if (!chain.live) chain.near = 0;
    if (course.route) {
      const near = course.route.nearest(rider.p.x, rider.p.z, game.routeIndex);
      game.routeIndex = near.index;
      if (game.mode === 'race') raceStep();
      if (near.s > course.route.length - 30 && near.distance < 60) finish();
    }
  }
  handleEvents();
  snow.carve(rider, dt);
  if (rider.grind) snow.grind(rider, dt);
  if (rider.boosting) snow.boost(rider, dt);
  // Carving on edge leaves a narrow trench, riding flat a board-wide track, and
  // a sideways skid scrapes a swath as wide as the board is long.
  trail.add(rider.p, rider.v, rider.contact && rider.crashed <= 0 && !terrain.onBump(rider.p.x, rider.p.z),
    rider.skid > 0.15 ? 0.12 + 0.6 * rider.skid : 0.12 - 0.06 * Math.min(1, rider.carve));
}
function raceStep() {
  race.record(game.time, rider);
  course.gateGroup.userData.point(course.gates[race.next], clock);
  for (let r; (r = race.check(feetPrev, rider.p, game.time));) {
    sound.gate(r.ok);
    if (r.ok) { chain.spice(SCORE.gate, STOKE.gate, 1); if (r.split !== null && (r.number % 5 === 0)) hud.feed(`${r.split <= 0 ? '−' : '+'}${Math.abs(r.split).toFixed(2)}`, 0, r.split <= 0 ? '' : 'bad'); }
    else hud.feed(`Missed gate, +${RACE.penalty} s`, 0, 'small bad');
  }
}
function countdown(dt) {
  game.count -= dt;
  const n = Math.ceil(game.count);
  if (n < game.counted && n <= 3) {
    game.counted = n;
    if (n > 0) { hud.bigCount(n); sound.countdown(n); }
    else { hud.bigCount('Go'); sound.countdown(0); setState('playing'); if (race.best) ghost.show(true); }
  }
}

// Slow device? Draw slightly fewer pixels rather than drop frames; sharpen again when there's room.
let slow = 0, fast = 0;
function keepUp(dt) {
  if (game.state !== 'playing' || dt > 0.2) return;
  slow = dt > 1 / 38 ? slow + dt : Math.max(0, slow - dt * 2); fast = dt < 1 / 55 ? fast + dt : 0;
  const best = Math.min(window.devicePixelRatio, QUALITY.pixelRatio);
  let want = sharpness;
  if (slow > 1.5 && sharpness > 0.75) want = Math.max(0.75, sharpness * 0.85); else if (fast > 12 && sharpness < best) want = Math.min(best, sharpness * 1.1);
  if (want !== sharpness) { sharpness = want; slow = fast = 0; renderer.setPixelRatio(sharpness); resize(); }
}

function draw() {
  sky.position.copy(camera.position);
  renderer.clear();
  backdrop.render(renderer, camera);
  renderer.clearDepth();
  renderer.render(scene, camera);
}
function frame(now) {
  requestAnimationFrame(frame);
  // Cap at 0.25 s (e.g. after switching tabs), but otherwise always keep up with real
  // time, so a slow phone never plays in slow motion.
  const real = Math.min(0.25, (now - last) / 1000);
  last = now;
  if (!game.byHand) tick(real);          // (tests set game.byHand and call tick themselves)
}
function tick(real) {
  const s = game.state;
  controls.readPad();
  if (s === 'paused') return;
  const frozen = s === 'photo' || (s === 'intro' && !!game.resumeState), dt = frozen ? 0 : real;
  clock += dt;
  const t = clock;
  if (s === 'riding') rideStep(dt);
  else if (s === 'countdown') countdown(dt);
  else if (s === 'playing' || s === 'finished') play(dt);
  progress.tick(real);
  keepUp(real);

  course.trees.update(rider.p.x, rider.p.z);
  course.lifts.update(t, rider.p);
  updateLiftPrompt();
  if (!frozen) {
    // On the menu the rider looks round at you.
    rider.lookAt = rig.mode === 'chase' || rig.mode === 'chair' ? undefined : lookAtCamera();
    rider.updateModel(dt, t);
    updateStars(t);
    if (ghost) ghost.update(dt, game.time, t, rider);
    snow.update(dt, camera);
  }
  rig.update(real, rider, ride);
  lights.follow(rider.p);
  ground.follow(rider.p.x, rider.p.z);
  sky.material.uniforms.time.value = t;
  snowfall.update(t, camera);
  ring.update(dt, rider);
  streaks.update(dt, t, rig.mode === 'chase' && s === 'playing' ? rider.speed() : 0, rider.boosting, camera.aspect);
  if (inPlay()) updateHud(real);
  const exposed = THREE.MathUtils.clamp((rider.p.y + terrain.base - 1300) / 700, 0.15, 1);
  sound.update({ speed: rider.speed(), carve: rider.carve, skid: rider.skid, grounded: rider.contact, air: rider.contact || rider.grind || ride ? 0 : rider.airTime, edge: rider.edge, grind: rider.grind ? rider.grind.rail.kind : null,
    boost: rider.boosting, intensity: Math.min(1, rider.speed() / 26 * 0.65 + (chain.live ? 0.12 + chain.mult * 0.05 : 0)), wind: exposed, storm: SKY.snow, paused: frozen });
  draw();
}
const _d = new THREE.Vector3(), _fq = new THREE.Quaternion();
function lookAtCamera() {
  const m = rider.figure.model; if (!m) return undefined;
  m.fig.getWorldQuaternion(_fq).invert();
  _d.subVectors(camera.position, rider.p).applyQuaternion(_fq);
  const a = Math.atan2(_d.z, -_d.x);
  return Math.abs(a) < 1.5 ? a : undefined;
}

// ---------- Riding lifts ----------
let ride = null, offer = null;
function updateLiftPrompt() {
  const can = game.state === 'playing' && game.mode !== 'race' && rider.crashed <= 0 && rider.contact && rider.speed() < 6;
  const o = can ? course.lifts.boardable(rider.p.x, rider.p.z) : null;
  if ((o && o.lift) !== (offer && offer.lift)) {
    offer = o;
    $('lift-prompt').hidden = !o;
    if (o) $('lift-name').textContent = o.lift.name;
  }
}
// Jump to the last couple of seconds of the ride.
function skipRide() { if (ride) ride.t = Math.max(ride.t, ride.duration - 2); }
function boardLift() {
  if (!offer || game.state !== 'playing') return;
  chain.bank();
  ride = course.lifts.ride(offer.lift, offer.from);
  setState('riding');
  sound.setMood('lift'); sound.ui('tap');
  $('lift-prompt').hidden = true; $('lift-skip').hidden = false;
  hud.card(offer.lift.name, `${hud.num(offer.lift.length)} m`);
  // A quiet moment: a good time to look at what's next.
  progress.list().forEach((g, i) => setTimeout(() => { if (ride) hud.card(g.text, g.need > 1 ? `${hud.num(g.have)} / ${hud.num(g.need)}` : 'Goal'); }, 2500 + i * 900));
  offer = null;
  rig.go(ride.lift.type !== 'gondola' ? 'chair' : 'chase', 1);
}
const _ride = new THREE.Vector3();
function rideStep(dt) {
  ride.t += dt;
  ride.pos(_ride);
  const d = ride.lift.dir, chair = ride.lift.type !== 'gondola';
  course.lifts.carry(ride.lift, _ride);
  // Sit one seat over from the centre hanger, facing up the lift.
  rider.p.set(_ride.x + (chair ? -d.z * 0.55 : 0), _ride.y - course.lifts.seatDrop(ride.lift), _ride.z + (chair ? d.x * 0.55 : 0));
  rider.seated = chair;
  rider.v.set(0, 0, 0);
  rider.yaw = chair ? Math.atan2(d.z, -d.x) : Math.atan2(d.x, d.z);
  rider.contact = !chair; rider.airTime = 0; rider.n.set(0, 1, 0);
  if (ride.t >= ride.duration) {
    // Unload: step off just past the top station, facing downhill.
    const top = ride.lift.st[ride.lift.st.length - 1];
    placeClear(top.x + d.x * 12, top.z + d.z * 12);
    endRide();
    setState('playing'); sound.setMood('ride');
    havePrev = false;
    rig.mode = 'chase'; rig.snap(rider);
    progress.event({ type: 'lift' });
  }
}

// ---------- The finish ----------
const MEDALS = [null, ['Gold', '#f5b921'], ['Silver', '#c3ccd6'], ['Bronze', '#c77b3f']];
function finish() {
  chain.bank();
  setState('finished'); game.doneAt = performance.now();
  sound.setMood('finish'); sound.finish();
  rider.cheer = 6;
  if (game.boosting) { game.boosting = false; sound.boostEnd(); }
  rig.go('finish', 2.6);
  if (ghost) ghost.show(false);
  const rows = [], was = +store.get(`best.${COURSE_ID}`, 0) || 0;
  let title = 'Made it!', note = '';
  $('f-medal').hidden = true;
  if (game.mode === 'race') {
    const r = race.finish(game.time), m = MEDALS[r.medal];
    title = m ? m[0] : 'Finished';
    if (m) {
      $('f-medal').hidden = false; $('f-medal').textContent = '';
      const i = document.createElement('i'), w = document.createElement('span'), s = document.createElement('small');
      i.style.setProperty('--c', m[1]); w.textContent = hud.fmtTime(r.time);
      s.textContent = r.medal > 1 ? `${MEDALS[r.medal - 1][0]} is ${hud.fmtTime(race.times[['gold', 'silver'][r.medal - 2]])}` : 'Nothing left to win but your own ghost'; w.append(s);
      $('f-medal').append(i, w); setTimeout(() => sound.medal(r.medal), 700);
      const best = +progress.d.medals[COURSE_ID] || 9; if (r.medal < best) progress.d.medals[COURSE_ID] = r.medal;
    } else rows.push(['Time', hud.fmtTime(r.time)], ['Bronze is', hud.fmtTime(race.times.bronze)]);
    rows.push(['Gates', `${course.gates.length - r.missed} / ${course.gates.length}`]);
    if (r.missed) rows.push(['Penalty', `+${r.missed * RACE.penalty} s`]);
    note = r.was === null ? 'First race here. Your ghost will be waiting next time.' : r.record ? `Your best yet, by ${(r.was - r.time).toFixed(2)} s.` : `Your best is ${hud.fmtTime(r.was)}.`;
    progress.event({ type: 'race', medal: r.medal });
  } else {
    rows.push(['Gnar points', '0', game.gnar], ['Stars', `${game.stars} / ${course.stars.length}`], ['Time', hud.fmtTime(game.time)]);
    if (game.bestChain) rows.push(['Best chain', hud.num(game.bestChain)]);
    if (game.bestTrick) rows.push(['Best trick', game.bestTrick.name]);
    if (game.gnar > was) { store.set(`best.${COURSE_ID}`, String(game.gnar)); note = was ? `New best! It was ${hud.num(was)}.` : 'First score on this run.'; }
    else if (was) note = `Your best here is ${hud.num(was)}.`;
  }
  rows.push(['Top speed', `${Math.round(game.topSpeed)} km/h`], ['Wipeouts', String(game.crashes)]);
  progress.event({ type: 'finish', crashes: game.crashes });
  progress.d.totals.runs++; progress.save();
  $('f-title').textContent = title; $('f-best').textContent = note;
  // A moment to see the rider cheer before the numbers come up.
  setTimeout(() => { if (game.state !== 'finished') return; $('finish').hidden = false; hud.results(rows); }, 1500);
}

// ---------- Start up ----------
function setMode(mode) {
  game.mode = course.route ? mode : 'cruise';
  if (course.route) store.set('mode', game.mode);
  document.querySelectorAll('#mode-pick button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === game.mode)));
  const note = $('race-note'); note.hidden = game.mode !== 'race';
  if (race) note.textContent = `Gold ${hud.fmtTime(race.times.gold)}, silver ${hud.fmtTime(race.times.silver)}, bronze ${hud.fmtTime(race.times.bronze)}. ${race.best ? `Your best: ${hud.fmtTime(race.best.time)}.` : 'Miss a gate and it costs 2 seconds.'}`;
}
function wireMenus() {
  const click = (id, f) => $(id).addEventListener('click', f);
  $('course-pick').value = COURSE_ID;
  $('course-pick').addEventListener('change', e => { location.hash = e.target.value; location.reload(); });
  for (const [id, s] of Object.entries(SKIES)) {
    const b = document.createElement('button'); b.textContent = s.name.replace(/ (morning|day)$/, ''); b.setAttribute('aria-pressed', String(id === SKY_ID));
    b.onclick = () => { if (id === SKY_ID) return; store.set('sky', id); const u = new URL(location.href); if (u.searchParams.has('sky')) { u.searchParams.delete('sky'); location.replace(u); } else location.reload(); };
    $('sky-pick').append(b);
  }
  document.querySelectorAll('#mode-pick button').forEach(b => { b.onclick = () => {
    sound.ui('tap'); if (b.dataset.mode === game.mode) return;
    setMode(b.dataset.mode); noResume();                 // a run half ridden in one style can't carry on in the other
  }; });
  click('drop', begin); click('resume', resume); click('menu', openMenu); click('f-menu', () => { openMenu(); restart(); setState('intro'); rig.mode = 'title'; });
  click('again', begin); click('restart', () => { if (inPlay()) restart(); });
  click('locker-open', () => openLocker(true)); click('locker-done', () => openLocker(false));
  click('help-open', () => openBox('help')); click('sound-open', () => { sound.start(); openBox('soundbox'); }); click('map-open', openMap); click('minimap', () => { if (inPlay()) openMap(); });
  click('lift-prompt', boardLift); click('lift-skip', skipRide);
  click('photo', () => photo(true)); click('photo-done', () => photo(false)); click('photo-save', savePhoto);
  document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => closeBox(b.closest('.panel')); });
  const vol = { music: +store.get('music', 0.7), sfx: +store.get('sfx', 1) };
  sound.setVolumes(vol);
  for (const k of ['music', 'sfx']) { const r = $(`vol-${k}`); r.value = vol[k]; r.addEventListener('input', () => { vol[k] = +r.value; store.set(k, r.value); sound.setVolumes(vol); }); }
  wireTracks(sound.player, store, inPlay);
  document.addEventListener('visibilitychange', () => { if (document.hidden && inPlay()) openMenu(); });
  // Browsers stay silent until the first tap or key press, so sound starts there.
  for (const ev of ['pointerup', 'keydown']) window.addEventListener(ev, () => sound.start(), { once: true });
}

async function init() {
  try { terrain = await loadTerrain(COURSE_ID); } catch (err) {
    $('loading').textContent = 'Could not load the mountain. If you opened the file directly, run it from a web server (see README).';
    throw err;
  }
  document.fonts?.load('italic 800 20px "Barlow Condensed"');
  hud.menuProgress(progress, BELTS);
  installAir(terrain.base);
  sky = makeSky();
  backdrop = new Backdrop(sky, scene.fog);
  $('course-name').textContent = terrain.meta.name;
  const before = scene.children.length;
  course = buildCourse(terrain, scene);
  course.stars.forEach((st, i) => { st.i = i; st.got = -1; });
  // Buildings, lifts, jumps and gates cast and catch shadows. Trees set up their
  // own; stars glow, so they're left alone.
  for (const o of scene.children.slice(before)) if (o !== course.trees.mesh && o !== course.trees.casters && o !== course.starMesh && !o.userData.ownShadows) shadows(o);
  // The ground comes after the course: lift stations, buildings and jumps smooth
  // the small-scale bumps around them as they're placed.
  ground = makeGround(terrain);
  scene.add(ground.mesh);
  // The surrounding mountains load alongside; the game can start without them.
  const surroundings = backdrop.load(terrain, renderer).then(tex => ground.setPhoto(tex)).catch(err => console.warn('No backdrop:', err));
  setReflections(makeReflections(renderer));
  rider = new Rider(terrain, scene, loadOutfit());
  rider.rails = course.slides; rider.snowing = SKY.snow;
  snow = new Snow(scene); snowfall = new Snowfall(scene); halos = new Halos(scene, LOW ? 60 : 140); ring = new LandingRing(scene, terrain); streaks = new Streaks(scene);
  trail = new Trail(scene, terrain);
  rig = new CameraRig(camera, terrain, course.buildings);
  map = new MountainMap(terrain, course);
  locker = new Locker(rider, progress, rig, () => sound.ui('tap'));
  if (course.route) { race = new Race(course, COURSE_ID); ghost = new Ghost(scene, terrain); $('mode-row').hidden = false; }
  else {
    const pick = $('spawn-pick');
    course.spawns.forEach((sp, i) => pick.add(new Option(sp.name, i)));
    pick.addEventListener('change', () => { game.spawn = +pick.value; noResume(); });
    $('spawn-row').hidden = false;
  }
  setMode(store.get('mode', 'cruise'));
  wireMenus();
  resize();
  restart();
  course.hideFar(rider.p.x, rider.p.z);
  await surroundings;
  // Get the graphics card's programs ready now, so nothing stutters the first time it comes into view.
  try { await Promise.race([renderer.compileAsync(scene, camera), new Promise(done => setTimeout(done, 4000))]); } catch { /* it'll happen as you ride instead */ }
  setState('intro');
  sound.setMood('title');
  rig.go('title', 0);
  $('loading').hidden = true;
  $('drop').disabled = false;
  last = performance.now();
  requestAnimationFrame(frame);
  // Handy for tuning from the browser console.
  window.game = { game, rider, course, terrain, camera, rig, chain, progress, race, ghost, controls, snapCamera: () => { rig.mode = 'chase'; rig.snap(rider); }, restart, begin, renderer, sound, tick };
}
init();
