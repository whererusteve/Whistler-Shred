// The music part of the Music & sound panel: choosing files, the track list, and the play buttons.
import * as hud from './hud.js';
const $ = id => document.getElementById(id);

// inPlay(): is a run going? store: remembers settings between visits.
export function wireTracks(player, store, inPlay) {
  const draw = () => {
    const any = player.tracks.length > 0;
    document.querySelectorAll('#music-source button').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.on === '1') === player.on)));
    $('music-own').hidden = $('music-level').hidden = !player.on; $('music-off').hidden = player.on;
    $('track-pick').firstChild.textContent = any ? 'Add more' : 'Choose tracks';
    $('track-deck').hidden = $('track-list').hidden = !any;
    $('track-now').textContent = player.now ? player.now.name : '';
    $('track-play').textContent = player.playing ? 'Pause' : 'Play';
    $('track-shuffle').setAttribute('aria-pressed', String(player.shuffle));
    $('track-reacts').checked = player.reacts;
    $('track-list').replaceChildren(...player.tracks.map(t => {
      const li = document.createElement('li'), name = document.createElement('button'), gone = document.createElement('button');
      name.textContent = t.name; name.className = 'name'; name.setAttribute('aria-current', String(t === player.now));
      name.onclick = () => { player.fails = 0; player.play(t); };
      gone.textContent = 'Remove'; gone.setAttribute('aria-label', `Remove ${t.name}`); gone.onclick = () => player.remove(t);
      li.append(name, gone); return li;
    }));
    if (!player.saved && any) say('These will play now, but this browser can’t keep them for next time.');
  };
  const say = words => { $('track-note').textContent = words; };

  document.querySelectorAll('#music-source button').forEach(b => { b.onclick = () => { store.set('music-on', b.dataset.on); player.setOn(b.dataset.on === '1'); }; });
  $('track-files').addEventListener('change', async e => {
    const files = [...e.target.files]; e.target.value = '';      // so the same file can be picked again
    if (!files.length) return;
    say(''); store.set('music-on', '1');
    const good = await player.add(files), odd = files.length - good;
    if (odd) say(odd === 1 ? 'One file wasn’t music, so it was left out.' : `${odd} files weren’t music, so they were left out.`);
  });
  $('track-play').onclick = () => player.toggle();
  $('track-next').onclick = () => player.next();
  $('track-back').onclick = () => player.previous();
  $('track-shuffle').onclick = () => { player.shuffle = !player.shuffle; store.set('music-shuffle', player.shuffle ? '1' : '0'); draw(); };
  $('track-reacts').onchange = e => { player.reacts = e.target.checked; store.set('music-reacts', player.reacts ? '1' : '0'); };

  player.addEventListener('change', draw);
  player.addEventListener('track', () => { if (inPlay()) hud.card(player.now.name, 'Now playing'); });
  player.addEventListener('bad', () => say(`Couldn’t play “${player.bad}”. It may be copy-protected, or a format this browser doesn’t know.`));

  player.on = store.get('music-on', '0') === '1';
  player.shuffle = store.get('music-shuffle', '0') === '1';
  player.reacts = store.get('music-reacts', '1') === '1';
  draw(); player.load();
}
