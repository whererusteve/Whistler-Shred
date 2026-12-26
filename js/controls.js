// Keyboard, touch buttons and game controllers, all turned into the same few words:
// left, right, jump, tuck, brake, boost.
const KEYS = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right', ArrowUp: 'tuck', KeyW: 'tuck',
  ArrowDown: 'brake', KeyS: 'brake', Space: 'jump', ShiftLeft: 'boost', ShiftRight: 'boost', KeyB: 'boost',
};

export class Controls {
  // onKey(code): any key press, for menus and shortcuts.   active(): is the game being played?
  constructor(onKey, active) {
    this.keys = new Set(); this.touches = new Map(); this.pad = {}; this.padWas = {};
    this.out = { steer: 0, jump: false, brake: false, tuck: false, flip: 0, boost: false };
    this.armed = { jump: false, brake: false }; this.muted = { jump: false, brake: false };
    this.onKey = onKey;
    window.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (KEYS[e.code] && active()) { this.keys.add(KEYS[e.code]); e.preventDefault(); }
      if (!e.repeat) onKey(e.code, e);
    });
    window.addEventListener('keyup', e => { if (KEYS[e.code]) this.keys.delete(KEYS[e.code]); });
    window.addEventListener('blur', () => this.clear());
    // Touch: each finger holds whichever button it's over, so a thumb can slide
    // from left to right, or from Jump on to Grab, without lifting.
    this.buttons = [...document.querySelectorAll('[data-touch]')];
    const under = e => { const b = document.elementFromPoint(e.clientX, e.clientY); return b && b.closest ? b.closest('[data-touch]') : null; };
    const hold = (id, b) => { if (b) this.touches.set(id, b); else this.touches.delete(id); this.light(); };
    for (const b of this.buttons) {
      b.addEventListener('pointerdown', e => { if (b.hasPointerCapture?.(e.pointerId)) b.releasePointerCapture(e.pointerId); hold(e.pointerId, b); e.preventDefault(); });
      b.addEventListener('contextmenu', e => e.preventDefault());
    }
    window.addEventListener('pointermove', e => { if (this.touches.has(e.pointerId)) { const b = under(e); if (b && b !== this.touches.get(e.pointerId)) hold(e.pointerId, b); } });
    for (const ev of ['pointerup', 'pointercancel']) window.addEventListener(ev, e => { if (this.touches.has(e.pointerId)) hold(e.pointerId, null); });
    // iPhones zoom on a double tap unless told not to
    document.querySelector('.touch').addEventListener('touchstart', e => e.preventDefault(), { passive: false });
  }
  light() { const on = new Set(this.touches.values()); for (const b of this.buttons) b.classList.toggle('down', on.has(b)); }
  clear() { this.keys.clear(); this.touches.clear(); this.light(); }

  readPad() {
    const g = [...(navigator.getGamepads?.() || [])].find(p => p && p.connected && p.mapping === 'standard'), P = this.pad;
    if (!g) { this.pad = {}; return; }
    const b = i => !!g.buttons[i]?.pressed, x = g.axes[0] || 0;
    P.left = x < -0.35 || b(14); P.right = x > 0.35 || b(15); P.jump = b(0); P.tuck = b(2) || b(12) || b(6); P.brake = b(1) || b(13); P.boost = b(7) || b(5);
    const now = { Escape: b(9), KeyR: b(8), KeyL: b(3), Enter: b(0) };
    for (const k in now) { if (now[k] && !this.padWas[k]) this.onKey(k, null); this.padWas[k] = now[k]; }
  }
  held(k) {
    if (this.keys.has(k) || this.pad[k]) return true;
    for (const b of this.touches.values()) if (b.dataset.touch === k) return true;
    return false;
  }

  // flying: well clear of the snow. Then Jump and Brake become front flip and back
  // flip, but only if you press them afresh (a key still held from the take-off doesn't count).
  read(flying) {
    const o = this.out, jump = this.held('jump'), brake = this.held('brake');
    o.steer = (this.held('right') ? 1 : 0) - (this.held('left') ? 1 : 0);
    o.tuck = this.held('tuck'); o.boost = this.held('boost');
    if (!flying) { this.armed.jump = this.armed.brake = false; }
    else { if (!jump) this.armed.jump = true; if (!brake) this.armed.brake = true; }
    o.flip = flying ? (brake && this.armed.brake ? -1 : jump && this.armed.jump ? 1 : 0) : 0;
    // A button that was flipping you doesn't brake or jump when you land; let go first.
    if (o.flip) this.muted[o.flip < 0 ? 'brake' : 'jump'] = true;
    if (!jump) this.muted.jump = false; if (!brake) this.muted.brake = false;
    o.jump = jump && !this.muted.jump; o.brake = brake && !this.muted.brake;
    return o;
  }
}
