// Everything drawn over the game while you ride: score, chain, trick names, cards.
const $ = id => document.getElementById(id);

// Only touch the page when something actually changed: it keeps phones cool.
const shown = new Map();
export function text(id, value) { if (shown.get(id) !== value) { shown.set(id, value); $(id).textContent = value; } }
export function flag(el, name, on) { const k = `${el.id || el.className}.${name}`; if (shown.get(k) !== on) { shown.set(k, on); el.classList.toggle(name, on); } }
export const fmtTime = t => { const m = Math.floor(t / 60); return `${m}:${(t - m * 60).toFixed(1).padStart(4, '0')}`; };
export const num = n => Math.round(n).toLocaleString('en-CA');

const el = (tag, cls, ...kids) => { const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e; };
const replay = (e, cls) => { e.classList.remove(cls); void e.offsetWidth; e.classList.add(cls); };

// A trick name (big), a compliment or warning (small). At most three lines at once.
export function feed(what, points = 0, cls = '') {
  const box = $('feed'), line = el('div', cls, what);
  if (points) line.append(el('span', 'pts', `+${num(points)}`));
  box.append(line);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => line.remove(), 1950);
}
export function card(title, sub = '', cls = '', color = '') {
  const box = $('cards'), c = el('div', cls, title);
  if (sub) c.append(el('small', '', sub));
  if (color) c.style.setProperty('--c', color);
  box.append(c);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => c.remove(), cls === 'belted' ? 7000 : 4500);
}
export function bigCount(s) { const b = $('count'); b.textContent = ''; b.append(el('span', '', s)); }

// ---------- The chain ----------
export function showChain(chain) {
  const box = $('chain');
  if (!chain.live && !chain.count) return;
  box.classList.remove('banked', 'lost');
  flag(box, 'on', chain.live);
  text('pot', num(chain.pot)); text('mult', chain.mult > 1 ? `×${chain.mult}` : '');
}
export function endChain(how, points) {
  const box = $('chain');
  shown.delete('pot'); shown.delete('mult');
  $('pot').textContent = how === 'banked' ? `+${num(points)}` : num(points); $('mult').textContent = '';
  shown.set('chain.on', false); box.classList.remove('on');
  replay(box, how);
}
export function chainTimer(share, hold) { $('chain-time').style.transform = `scaleX(${share.toFixed(3)})`; flag($('chain'), 'hold', hold); }
export function bumpScore() { replay($('gnar').parentElement, 'bump'); }

// ---------- Stoke ----------
const stokeBar = $('stoke').querySelector('i'), boostBtn = document.querySelector('[data-touch="boost"]');
export function stoke(x) {
  const v = x.toFixed(3);
  if (shown.get('stoke') === v) return;
  shown.set('stoke', v);
  stokeBar.style.transform = `scaleX(${v})`;
  boostBtn.style.setProperty('--stoke', v);
  flag($('stoke'), 'full', x > 0.999); boostBtn.classList.toggle('full', x > 0.999);
}

// ---------- Goals and belt on the menu ----------
export function menuProgress(progress, belts) {
  const b = belts[progress.belt()], next = belts[progress.belt() + 1];
  $('belt-swatch').style.setProperty('--c', b.color);
  text('belt-name', `${b.name} belt`);
  text('belt-next', next ? `${next.goals - progress.done} ${next.goals - progress.done === 1 ? 'goal' : 'goals'} to ${next.name.toLowerCase()}` : 'Every belt earned');
  const ul = $('goals'); ul.textContent = '';
  for (const g of progress.list()) {
    const li = el('li', '', g.text);
    if (g.need > 1) li.append(el('span', '', `${num(g.have)} / ${num(g.need)}`));
    li.style.setProperty('--p', g.share.toFixed(3));
    ul.append(li);
  }
}

// ---------- Finish ----------
// rows: [label, value, number to count up to (optional)]
export function results(rows) {
  const dl = $('f-list'); dl.textContent = '';
  for (const [label, value, count] of rows) {
    const dd = el('dd', '', value);
    dl.append(el('dt', '', label), dd);
    if (count > 0) {
      const t0 = performance.now(), step = () => {
        const k = Math.min(1, (performance.now() - t0) / 1100);
        dd.textContent = num(count * (1 - (1 - k) ** 3));
        if (k < 1 && dd.isConnected) requestAnimationFrame(step);
      };
      step();
    }
  }
}
