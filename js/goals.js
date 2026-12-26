// Goals, belts and unlocks: a reason to drop in one more time.
//
// Three goals are open at once. Each one you finish is swapped for the next in
// the list, and enough of them earns your next belt, which unlocks new gear.
// The belts follow the Alpine Islands order, but these only measure the game:
// a video game can't teach you to be safe in the backcountry.
//
// To add a goal, copy a line in GOALS:
//   [id, 'What the player reads', how many, 'total' | 'run' | 'best', event => amount]
// 'total' adds up across every run, 'run' starts again each run, and 'best'
// has to be reached in one go.

export const BELTS = [
  { name: 'White', color: '#f8fafc', goals: 0 },
  { name: 'Blue', color: '#2563eb', goals: 3 },
  { name: 'Green', color: '#16a34a', goals: 7 },
  { name: 'Yellow', color: '#facc15', goals: 12 },
  { name: 'Orange', color: '#f97316', goals: 18 },
  { name: 'Red', color: '#dc2626', goals: 25 },
  { name: 'Black', color: '#111827', goals: 33 },
];
// Gear you earn, by belt: [outfit setting, value, name to show]
export const UNLOCKS = {
  Blue: [['print', 'stripes', 'Retro stripes print'], ['boardArt', 'topo', 'Contours board']],
  Green: [['print', 'flannel', 'Flannel print'], ['boardArt', 'wood', 'Bare wood board']],
  Yellow: [['top', 'puffer', 'Puffer jacket'], ['boardArt', 'checker', 'Checker board']],
  Orange: [['print', 'camo', 'Camo print'], ['boardArt', 'sunset', 'Alpenglow board']],
  Red: [['print', 'topo', 'Topo lines print'], ['boardArt', 'aurora', 'Aurora board']],
  Black: [['boardArt', 'gold', 'Gold leaf board']],
};

const air = f => e => (e.type === 'air' ? f(e) : 0);
const has = (e, g) => e.grabs.some(x => x.name === g && x.time >= 0.25);
const GOALS = [
  ['stars30', 'Collect 30 stars', 30, 'total', e => e.type === 'star'],
  ['carve3', 'Hold 3 long, clean carves', 3, 'total', e => e.type === 'carve'],
  ['s180', 'Land a 180', 1, 'total', air(e => e.spin >= 180)],
  ['grab1', 'Land any grab', 1, 'total', air(e => e.grabs.some(g => g.time >= 0.25))],
  ['near5', 'Slip past 5 trees up close', 5, 'total', e => e.type === 'near'],
  ['speed70', 'Hit 70 km/h', 70, 'best', e => (e.type === 'speed' ? e.kmh : 0)],
  ['slide1', 'Slide a box, rail or log', 1, 'total', e => e.type === 'grind' && e.dist > 3],
  ['s360', 'Land a 360', 1, 'total', air(e => e.spin >= 360)],
  ['chain3', 'Bank a ×3 chain', 3, 'best', e => (e.type === 'bank' ? e.mult : 0)],
  ['lift1', 'Ride a chairlift to the top', 1, 'total', e => e.type === 'lift'],
  ['bank2k', 'Bank 2,000 points in one chain', 2000, 'best', e => (e.type === 'bank' ? e.points : 0)],
  ['back1', 'Land a wildcat (that’s a backflip)', 1, 'total', air(e => e.flips && e.flipWay < 0)],
  ['streak15', 'Pick up 15 stars in a row without a gap', 15, 'best', e => (e.type === 'star' ? e.streak : 0)],
  ['method', 'Land a method', 1, 'total', air(e => has(e, 'method'))],
  ['switch3', 'Land 3 tricks taking off switch', 3, 'total', air(e => e.fromSwitch && e.points > 0)],
  ['slide60', 'Slide 60 metres of rails, boxes and logs', 60, 'total', e => (e.type === 'grind' ? e.dist : 0)],
  ['air2', 'Stay in the air for 2 seconds', 2, 'best', air(e => e.air)],
  ['grabs2', 'Link two different grabs in one air', 1, 'total', air(e => new Set(e.grabs.filter(g => g.time >= 0.25).map(g => g.name)).size >= 2)],
  ['race1', 'Finish a race on Peak to Creek or Peak to Village', 1, 'total', e => e.type === 'race'],
  ['front1', 'Land a tamedog (a front flip)', 1, 'total', air(e => e.flips && e.flipWay > 0)],
  ['near4c', 'Pass 4 trees up close in one chain', 4, 'best', e => (e.type === 'near' ? e.inChain : 0)],
  ['s540', 'Land a 540', 1, 'total', air(e => e.spin >= 540)],
  ['stomp10', 'Stomp 10 landings', 10, 'total', air(e => e.quality === 'stomped')],
  ['speed95', 'Hit 95 km/h', 95, 'best', e => (e.type === 'speed' ? e.kmh : 0)],
  ['run15k', 'Score 15,000 gnar in one run', 15000, 'best', e => (e.type === 'bank' ? e.total : 0)],
  ['clean', 'Finish a full run without a wipeout', 1, 'total', e => e.type === 'finish' && e.crashes === 0],
  ['grab6', 'Land 6 different grabs, all told', 6, 'total', null],
  ['rodeo', 'Land a rodeo or misty (flip and 360 together)', 1, 'total', air(e => e.flips && e.spin >= 360)],
  ['chain8', 'Bank a ×8 chain', 8, 'best', e => (e.type === 'bank' ? e.mult : 0)],
  ['silver', 'Win silver or better in a race', 1, 'total', e => e.type === 'race' && e.medal <= 2],
  ['s720', 'Land a 720', 1, 'total', air(e => e.spin >= 720)],
  ['bank15k', 'Bank 15,000 points in one chain', 15000, 'best', e => (e.type === 'bank' ? e.points : 0)],
  ['gold', 'Win gold in a race', 1, 'total', e => e.type === 'race' && e.medal === 1],
];

const KEY = 'peakrush.progress';
const fresh = () => ({ done: [], count: {}, grabs: [], bests: {}, medals: {}, totals: { gnar: 0, runs: 0 } });
export class Progress {
  // on.goal(text), on.belt(belt, unlocks)
  constructor(on) {
    this.on = on;
    try { this.d = { ...fresh(), ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch { this.d = fresh(); }
    this.saveSoon = 0;
  }
  save() { this.saveSoon = 0; try { localStorage.setItem(KEY, JSON.stringify(this.d)); } catch { /* private mode: fine */ } }
  get done() { return this.d.done.length; }
  belt(n = this.done) { let b = 0; for (let i = 0; i < BELTS.length; i++) if (n >= BELTS[i].goals) b = i; return b; }
  open() { return GOALS.filter(g => !this.d.done.includes(g[0])).slice(0, 3); }
  // For the screen: text and how far along (0..1) each open goal is.
  list() {
    return this.open().map(([id, text, need, kind]) => {
      const have = Math.min(need, this.d.count[id] || 0);
      return { id, text, have: Math.floor(have), need, share: have / need };
    });
  }
  unlocked(setting, value) {
    const now = this.belt();
    for (let i = 0; i < BELTS.length; i++) for (const u of UNLOCKS[BELTS[i].name] || []) if (u[0] === setting && u[1] === value) return i <= now ? null : BELTS[i].name;
    return null;       // null: free to use
  }
  event(e) {
    if (e.type === 'air') for (const g of e.grabs) if (g.time >= 0.25 && !this.d.grabs.includes(g.name)) this.d.grabs.push(g.name);
    let changed = false;
    for (const [id, text, need, kind, f] of this.open()) {
      const x = f ? Number(f(e)) || 0 : this.d.grabs.length, had = this.d.count[id] || 0;
      const now = kind === 'total' && f ? had + x : Math.max(had, x);
      if (now === had) continue;
      this.d.count[id] = now; changed = true;
      if (now >= need) {
        const before = this.belt();
        this.d.done.push(id);
        this.on.goal(text);
        const after = this.belt();
        if (after > before) this.on.belt(BELTS[after], UNLOCKS[BELTS[after].name] || []);
      }
    }
    if (changed) this.saveSoon = this.saveSoon || 1.5;
  }
  tick(dt) { if (this.saveSoon > 0 && (this.saveSoon -= dt) <= 0) this.save(); }
}
