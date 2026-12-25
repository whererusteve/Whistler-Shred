# Peak Rush

A snowboarding game on real mountains, in the spirit of the 3D stages in Sonic 3:
fast, behind-the-back, collect stars and hit jumps. It covers all of **Whistler Mountain**
(about 9 × 9.6 km): Creekside and the Village up to the Peak, Harmony, Symphony and Flute.

Three places to ride (pick on the start screen):

- **Peak to Creek**: the real run, traced from OpenStreetMap ski-run data (© OpenStreetMap
  contributors) shown on CalTopo: 5.6 km, 1,508 m vertical. `#peak-to-creek`
- **Peak to Village**: a line found along the real cleared runs (see Forest below): 6.4 km. `#whistler`
- **Free ride**: drop in anywhere on the mountain (tap a pin on the map) and ride where you like.
  Includes a terrain park below the Emerald Express: a line of jumps, boxes and rails that grow as
  you go down. `#freeride`

On the two runs, choose a style:

- **Cruise**: stars, jumps, rails and gnar points.
- **Race the gates**: red and blue gates against the clock. Each missed gate adds 2 seconds. Medal
  times are in `RACE` in `js/race.js`. Your best run is saved, and rides beside you as a ghost.

And the weather: **Bluebird**, **Golden hour** or **Storm** (it's snowing, and you can't see far).

## Tricks and gnar points

Tricks don't score straight away. They go into a **pot**, and each one raises the **multiplier**
(up to ×12). Do something else good within 4.5 seconds and the chain carries on: another trick, a
rail, a long carve, a star, a near miss with a tree. When the timer runs out, pot × multiplier is
banked. Wipe out first and the pot is gone.

- **Spins**: hold left or right in the air. 180 = 150 points, 360 = 400, 540 = 750, 720 = 1,200.
- **Flips**: a fresh press of Brake in the air is a backflip (a "wildcat"), Jump is a front flip (a
  "tamedog"). Add a spin for a rodeo or a misty. Let go and the rider tidies up for landing.
- **Grabs**: hold Tuck in the air. On its own it's an indy, with left a melon, with right a mute.
  Let go and grab again for a different one: nine in all, including the method.
- **Rails, boxes and logs**: ride or jump on. Turn the board sideways for a boardslide.
- **Pop**: let go of Jump right on the lip for a "perfect pop".
- **Landings**: stomped, clean or sketchy, depending on how straight you come down.

**Stoke** is the bar at the bottom. Riding well fills it. Spend it on a boost, or keep it full and
every trick is worth half as much again.

All the numbers are in `SCORE` and `STOKE` at the top of `js/tricks.js`.

## Goals and belts

Three small goals are open at a time. Finish one and the next takes its place. Enough goals earn
your next belt, White → Blue → Green → Yellow → Orange → Red → Black, and each belt unlocks prints,
a jacket or a board design. The belts only measure the game; a video game can't teach you to be
safe in the backcountry. The goals are a plain list in `js/goals.js`, made to be edited.

## Rider & board

Pick clothes, print, colours, helmet or beanie, goggle lens, face mask, airbag pack, stance,
and one of four boards. Each board changes the riding a little (numbers in `BOARDS` in
`js/outfit.js`):

| Board | Feel |
|---|---|
| All-mountain | the baseline |
| Park twin | quicker edge to edge, +30% spin speed, +15% pop, 15% less edge grip |
| Powder swallowtail | about 7% less drag (faster), a little more grip, slower edge to edge and spins |
| Carving board | 40% more edge grip (tighter turns at speed), slow spins |

Choices, goals, best scores and ghosts are saved on your device.

## Lifts

12 real lifts with towers, cables and moving chairs or gondola cabins: Whistler
Village Gondola (via Olympic), Fitzsimmons, Olympic Chair, Garbanzo, Emerald 6, Creekside
Gondola, Big Red, Kadenwood Gondola, Peak Express, Harmony 6, Symphony, and Peak 2 Peak (towards
Blackcomb). Stop near a bottom station and press **L** (or tap the red button) to ride to the top
(sped up to 25 m/s; Space or the Skip button jumps ahead). On chairs you sit facing up the line
with the board hanging off your front foot; on gondolas you stand in a glass cabin. Lift tops are also drop-in spots in free ride. Lift lines come from
CalTopo screenshots of OpenStreetMap data (`tools/traces/lifts.json`); station heights match
published values within about 20 m (Roundhouse 1,845 m, Peak 2,178 m, Piccolo 2,008 m, Olympic 1,028 m).

## Playing

**Play it:** https://whererusteve.github.io/Whistler-Shred/

Or run it locally with any static web server from this folder:

```sh
python3 -m http.server 8000
# then open http://localhost:8000/
```

| Keys | Touch | Gamepad | On snow | In the air |
|---|---|---|---|---|
| ← → or A D | ◀ ▶ | Stick or D-pad | Carve | Spin |
| Space | Jump | A | Hold to charge, let go to jump | Front flip |
| ↑ or W | Tuck | X or left trigger | Tuck for speed, push on the flats | Grab |
| ↓ or S | Brake | B | Hockey stop | Backflip |
| Shift | Boost | Right trigger | Spend Stoke | Spend Stoke |
| L | red button | Y | Ride a lift | |
| M | tap the minimap | | Map | |
| N | Music & sound menu | | Next track | |
| P | camera button | | Photo mode: look around, save a picture | |
| R | ↺ | Back | Restart | |
| Esc | ☰ | Start | Menu | |

Touch buttons work as a slide: a thumb can move from Jump onto Grab without lifting.

**Music:** the game has none of its own. In *Music & sound*, choose audio files from your device and they
play as you ride, muffled in the air and back on landing. They never leave your device. Or leave it off
and play your own music app underneath.

## Where the mountain comes from

`tools/build_course.py` builds everything from free, open data:

- **Elevation**: Mapzen "Terrarium" tiles on AWS Open Data (SRTM, Canadian CDEM and others),
  about 6 m per pixel here, smoothed slightly onto a 12.3 m game grid (`data/whistler.png`).
- **Forest**: two cloud-free Copernicus Sentinel-2 satellite images at 10 m detail: a sunny
  late-April image (trees hide the snow, so forest is dark and every run is a white line) and an
  August image (forest is green, roads/roofs/lakes aren't). Forest = dark in winter **and** green
  in summer, thinned out between 1,650 and 1,900 m (the real treeline). Saved as
  `data/whistler-forest.png`. This is what makes the real runs appear as clearings in the trees.
- **Peak to Creek line and Creekside buildings**: traced from CalTopo screenshots of OpenStreetMap
  data, aligned to the elevation data by matching contour lines (`tools/traces/`). The traced run
  sits in the satellite's clearing to within about 12 m.

- **Topo map lock**: the contour lines of the BC government 1:20,000 topo sheet 092J006 (20 m
  contours, a GeoPDF that says exactly where it sits on the ground) are read by
  `tools/topo_contours.py` into `tools/traces/whistler-contours.png`. The build then makes the
  terrain pass through every contour, filling in smoothly between them, and skips the extra
  smoothing it used before. Result: the terrain matches the map's contours to 1.5 m on average
  (worst 1%: 4.6 m; before: 3.1 m and 9.3 m), with sharper ridges and gullies. The sheet's south
  edge is at 50.112°N, so the strip north of that (the Village) keeps the plain elevation data.
  The topo sheet has no forest cover over the ski area (a private parcel), so the satellite
  images are used for the forest.

- **The mountains around the map** (`tools/build_backdrop.py`): the same elevation tiles, 40 km
  around the map every 50 m and 240 km around it every 1 km, coloured from a cloud-free
  Sentinel-2 image (19 April 2024). The satellite saw the real sun's light and shade, so the tool
  measures that shading, divides it out, and lights the photo again with the game's own sun, so
  far shadows fall the same way as the ski area's. Beyond 40 km, the colour comes from what the
  photo shows at each height and steepness (snow line, forest, rock, water). It also saves the
  ski area's own satellite photo, with the shading taken out, which the game blends in on far
  slopes. If you move `SUN` in `js/gfx.js`, run this again.

- **Small-scale terrain** (`js/detail.js`): the topo sheet's contours are 20 m apart, so rolls,
  knolls and bumps smaller than about 25 m aren't in the height map, and runs rode flat. Where
  there's lidar (a laser survey from the air, 1 m detail), its fine detail is added from
  `tools/build_lidar.py`. So far that's Creekside base, from a 2017 LidarBC survey. Lidar keeps
  only features under about 100 m across; the broad shape stays locked to the contours.
  Everywhere else the game adds believable detail of its own: rolls 16-64 m across (bigger on
  steeper ground), small bumps where it's too steep to groom and on rock, and deeper unpacked
  snow in the forest than on the runs, so run edges bank. It's smoothed away around lift
  stations, buildings and jumps. More lidar drops straight in: run `build_lidar.py` with every
  file you have.

To rebuild: `python3 tools/build_course.py` (needs numpy and Pillow; the forest step also
needs `rasterio`). Add a course to `COURSES` with a start and finish (the line is computed),
a `trace` file of real lat/lon points, or `"mode": "free"` with drop-in spots.

## How it looks

Most of this lives in `js/gfx.js`:

- **Sun and shadows**: the sun sits in the south-east, like a winter mid-morning (`SUN`). When the
  mountain loads, the game works out for every 6 m patch of ground whether a ridge or the forest
  blocks the sun there, so bowls, gullies and tree-lined runs get real shadows at no cost while
  you ride. Close to the rider (95 m, or 60 m on phones) a live shadow map adds crisp shadows
  for the rider, trees, lift towers and buildings.
- **Ground near you**: a fine mesh (points 1.5 m apart, 2 m on phones, 380 m across) follows
  the rider and carries the small-scale rolls and bumps. The graphics card works out its shape
  from the same sums the physics uses, so you ride exactly what you see. Further out, the
  bigger rolls are part of the normal 12 m terrain.
- **Weather** (`SKIES`): bluebird, golden hour or storm, each with its own sun, sky, haze and snowfall.
- **Lifts and buildings** (`js/lifts.js`, `js/buildings.js`): chairs with safety bars and footrests,
  glass gondola cabins with ski racks, numbered towers, and stations and lodges with lit windows.
- **Snow**: fine grain and wind drifts up close, a soft sheen and sparkles towards the sun, blue
  shadows, bare rock on steep faces. Your board leaves a track.
- **The real mountains around you** (`js/backdrop.js`): Blackcomb, Wedge, Black Tusk, the
  Tantalus Range and every range out to the horizon, from real heights and a satellite photo
  (see above), lit ahead of time so they cost little to draw. They're drawn first with a camera
  that sees 400 km, then the ski area is drawn over them. Far slopes of the ski area itself
  blend into the same satellite photo, so you see the real runs and glades across the valley.
- **Air**: far slopes fade into the air the way real ones do. Thick haze along the valley floor,
  clear air between summits; the air scatters blue more than red, so distant ridges turn blue,
  and fine haze glows white around the sun. The horizon of the sky is the same colour the far
  mountains fade to. The earth's curve is included too: a peak 100 km away sits about 700 m
  lower than it would on a flat earth.
- **Sky**: blue overhead, pale at the horizon, the sun with its glow, and high thin cloud.
- **Trees** (`js/trees.js`): firs and hemlocks with single boughs, needles and snow pillows up close,
  and simpler versions further off that melt into each other as you ride. Higher up they carry more
  snow, and near the treeline they turn into small windblown spires.

Phones get a lighter version automatically. Add `?gfx=low` or `?gfx=high` to the address to choose.

## Performance

Only the trees within about 450 m of you are 3D (rebuilt as you move); further away the forest is
painted on the ground. Only stars within 450 m are drawn. Terrain is drawn at full detail up
to 450 m, then half, quarter and eighth detail further out.

## Files

```
index.html          page, HUD, touch buttons
fonts/              Barlow Condensed
css/game.css        look of the HUD and menus
js/main.js          scene, camera, controls, game loop
js/terrain.js       height lookups and the terrain mesh
js/detail.js        small-scale rolls, bumps and lidar detail (for physics and drawing)
js/gfx.js           weather, sun, shadows, air and haze, sky, snow surface and board track
js/fx.js            snow spray, sparks, falling snow, speed lines, landing ring
js/camera.js        every camera: chase, chairlift, menus, photo mode (CAMERA numbers at the top)
js/backdrop.js      the real mountains around the map (data/backdrop*)
js/course.js        where stars, jumps, rails and gates go (LAYOUT numbers at the top), the terrain park
js/features.js      the shapes of jumps, boxes, rails and logs
js/buildings.js     Creekside and Kadenwood buildings from real footprints
js/trees.js         the forest near the rider, from the satellite forest map (trees 16-33 m tall, like the real coastal forest)
js/outfit.js        clothes and board choices, how boards handle, and the cloth painter
js/sculpt.js        turns soft blobs into a smooth skin (the maths)
js/body.js          the rider's body and clothes, described as blobs
js/figure.js        the rider's poses, grabs and springs
js/lifts.js         lifts: towers, cables, chairs and cabins, riding
js/rider.js         snowboard physics (PHYSICS numbers at the top)
js/tricks.js        trick names, points, chains and Stoke (SCORE and STOKE at the top)
js/goals.js         goals, belts and what they unlock
js/race.js          gates, medals and ghosts
js/controls.js      keyboard, touch and gamepad
js/hud.js           scores, messages and results on screen
js/locker.js        the Rider & board screen
js/map.js           minimap and big map
js/audio.js         the sound desk and effects, all made in code (no audio files)
js/instruments.js   the chimes, knocks and reverb the effects use
js/music.js         plays your own tracks and shapes them as you ride (RIDE numbers at the top)
js/tracks.js        the music part of the Music & sound panel
tools/build_course.py   real elevation data → course files
tools/topo_contours.py  topo-map contours → tools/traces/whistler-contours.png
tools/build_lidar.py    lidar survey files → data/whistler-lidar.png (fine ground detail)
tools/build_backdrop.py surrounding mountains and satellite colour → data/backdrop*, data/whistler-photo.jpg
vendor/             three.js r170 (MIT licence)
```

## How the riding works (short version)

The numbers are in `PHYSICS` at the top of `js/rider.js`.

- Gravity pulls you down the slope; the snow pushes back so you stay on the surface.
- Steering tips the board onto an edge (about a fifth of a second from flat). An edged board
  follows its sidecut: the further it is tipped, the tighter the arc.
- An edge only holds so much. A clean carve grips up to about 1.3 times your weight, so the
  faster you go the wider the tightest turn gets: about 5 m across at 30 km/h, 30 m at
  70 km/h. To turn tighter than that you have to slow down first, as on a real hill.
- Hold a hard turn too long and the edge lets go. A sliding board has less than half the grip,
  so you wash out wide and lose speed until it bites again. Short, linked turns stay clean.
- Brake is a hockey stop: the board swings across your direction of travel and scrapes speed off.
  Let go and the nose swings back downhill.
- Toeside holds slightly better than heelside. The slope's own sideways pull counts too: turning
  up the hill is easier than turning down it.
- In the air a spin takes a moment to wind up and a moment to stop, and the board lands pointing
  wherever you left it. Land off-line and you skid; more than about 63° sideways, or harder than
  about a 12 m drop to flat, is a wipeout. Land backwards and you ride away switch.
- Friction and air drag slow you down; drag grows with speed squared, which sets top speed.

**The rider's body** has two parts:

- **The shape** (`js/sculpt.js`, `js/body.js`): the clothes aren't drawn by hand. Each one is described
  as soft blobs that melt into each other (a sleeve, a cuff, a hood, folds at the knee), and the game
  works out the skin around them when it loads, a bit like shrink-wrap. One painter (`js/outfit.js`)
  adds the cloth, seams, zips and prints, and the snow that sticks to you after a wipeout.
- **The movement** (`js/figure.js`): there are no recorded animations. The physics says what the board
  is doing, the figure picks a pose to match (carve, tuck, grab, slide, tumble), and every joint is
  pulled towards it by a spring. Hands and feet then reach for exactly where they should be: gloves
  on the board in a grab, boots in the bindings always.

## Ideas for later

- Lodges (Roundhouse, Rendezvous) and the Village buildings
- Run names on the HUD from traced run lines
- Buttering and presses on snow

## Credits

Barlow Condensed (`fonts/`) is by Jeremy Tribby, under the SIL Open Font License. three.js is under
the MIT licence.
