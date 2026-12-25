// The Rider & board panel: clothes, looks and boards.
import { COLORS, PRINTS, BOARD_ART, BOARDS, paintBoard, saveOutfit } from './outfit.js';
const $ = id => document.getElementById(id);
const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const hex = n => '#' + n.toString(16).padStart(6, '0');
// Where the camera looks for each tab: height on the body, and distance.
const FOCUS = { Clothes: { h: 0.95, r: 3.7 }, Head: { h: 1.38, r: 1.9 }, Board: { h: 0.55, r: 3.2 } };

export class Locker {
  constructor(rider, progress, camera, onChange) { Object.assign(this, { rider, progress, camera, onChange }); this.tab = 'Clothes'; }
  open() { this.outfit = { ...this.rider.outfit }; this.camera.focus = FOCUS[this.tab]; this.build(); }
  set(key, value) {
    this.outfit[key] = value;
    this.rider.setOutfit({ ...this.outfit });
    saveOutfit(this.outfit);
    this.onChange();
    this.build();
  }
  row(label, node) { this.body.append(el('div', 'row', el('div', 'label', label), node)); }
  swatches(label, key, group) {
    const wrap = el('div', 'swatches');
    for (const [name, c] of Object.entries(COLORS[group])) {
      const b = el('button', 'swatch'); b.style.background = hex(c); b.title = name;
      b.setAttribute('aria-label', name); b.setAttribute('aria-pressed', String(this.outfit[key] === name));
      b.onclick = () => this.set(key, name);
      wrap.append(b);
    }
    this.row(label, wrap);
  }
  // Text choices. Ones you haven't earned yet show the belt that unlocks them.
  chips(label, key, options) {
    const wrap = el('div', 'chips');
    for (const [value, name] of options) {
      const b = el('button', 'chip', name), belt = this.progress.unlocked(key, value);
      if (belt && this.outfit[key] !== value) { b.disabled = true; b.append(el('small', '', `${belt} belt`)); }
      b.setAttribute('aria-pressed', String(this.outfit[key] === value));
      b.onclick = () => this.set(key, value);
      wrap.append(b);
    }
    this.row(label, wrap);
  }
  build() {
    const o = this.outfit, tabs = $('locker-tabs'), body = this.body = $('locker-body'), top = body.scrollTop;
    tabs.textContent = ''; body.textContent = '';
    for (const t of Object.keys(FOCUS)) {
      const b = el('button', '', t); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(t === this.tab));
      b.onclick = () => { this.tab = t; this.camera.focus = FOCUS[t]; this.build(); body.scrollTop = 0; };
      tabs.append(b);
    }
    if (this.tab === 'Clothes') {
      this.chips('Top', 'top', [['jacket', 'Jacket'], ['hoodie', 'Hoodie'], ['puffer', 'Puffer']]);
      this.swatches('Colour', 'jacket', 'jacket');
      this.chips('Print', 'print', Object.entries(PRINTS));
      if (o.print !== 'solid') this.swatches('Second colour', 'trim', 'trim');
      this.swatches('Pants', 'pants', 'pants');
      this.chips('Pack', 'pack', [[false, 'None'], [true, 'Avalanche airbag pack']]);
      this.chips('Stance', 'stance', [['regular', 'Regular (left foot forward)'], ['goofy', 'Goofy (right foot forward)']]);
    } else if (this.tab === 'Head') {
      this.chips('Headwear', 'headwear', [['helmet', 'Helmet'], ['beanie', 'Beanie']]);
      this.swatches(o.headwear === 'beanie' ? 'Beanie colour' : 'Helmet colour', 'head', 'head');
      this.swatches('Goggle lens', 'lens', 'lens');
      this.chips('Face mask', 'mask', [['none', 'None'], ['gaiter', 'Neck gaiter'], ['balaclava', 'Balaclava']]);
      if (o.mask !== 'none') this.swatches('Mask colour', 'maskColor', 'mask');
      this.swatches('Skin', 'skin', 'skin');
      this.chips('Hair', 'hair', [['none', 'Tucked in'], ['long', 'Long'], ['braid', 'Braid']]);
      if (o.hair !== 'none') this.swatches('Hair colour', 'hairColor', 'hairColor');
    } else {
      // Boards, with what each one does to the riding.
      const boards = el('div', 'boards'), bar = v => Math.round(Math.min(1, Math.max(0.1, (v - 0.6) / 0.9)) * 100);
      for (const [id, b] of Object.entries(BOARDS)) {
        const s = b.stats, stats = el('div', 'stats');
        for (const [n, v] of [['Turning', s.turn], ['Edge grip', s.grip], ['Spins', s.spin], ['Speed', 2 - s.drag], ['Pop', s.pop]]) {
          const fill = el('b'); fill.style.width = `${bar(v)}%`; stats.append(el('span', '', n), el('i', '', fill));
        }
        const c = el('button', 'boardcard', el('strong', '', b.name), el('span', '', b.blurb), stats);
        c.setAttribute('aria-pressed', String(o.board === id));
        c.onclick = () => this.set('board', id);
        boards.append(c);
      }
      const arts = el('div', 'arts'), tint = (g, k) => COLORS[g][k] ?? 0xffffff;
      for (const [id, name] of Object.entries(BOARD_ART)) {
        const pic = paintArt(id, tint('board', o.boardColor), tint('accent', o.accent)), belt = this.progress.unlocked('boardArt', id);
        const b = el('button', 'art', pic, name);
        if (belt && o.boardArt !== id) { b.disabled = true; b.append(el('small', '', `${belt} belt`)); }
        b.setAttribute('aria-pressed', String(o.boardArt === id));
        b.onclick = () => this.set('boardArt', id);
        arts.append(b);
      }
      this.row('Top sheet', arts);
      this.swatches('Board colour', 'boardColor', 'board');
      this.swatches('Second colour', 'accent', 'accent');
      this.row('Shape and feel', boards);
    }
    body.scrollTop = top;
  }
}
// A small picture of the board's art, lying on its side.
function paintArt(art, base, accent) {
  const big = document.createElement('canvas'); big.width = 128; big.height = 512;
  paintBoard(big, art, base, accent);
  const c = document.createElement('canvas'); c.width = 180; c.height = 60;
  const g = c.getContext('2d'); g.translate(90, 30); g.rotate(-Math.PI / 2); g.drawImage(big, -30, -90, 60, 180);
  return c;
}
