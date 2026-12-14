"""Bring real lidar ground detail into the game, where lidar exists.

The game's terrain is a 12 m grid locked to the 20 m contours of the 1:20,000
topo sheet, so anything smaller than about 25 m across (rolls, gullies, road
cuts, building pads) isn't in it. Lidar is a laser survey from the air that
measures the bare ground every metre. Where we have it, this tool saves how far
the real ground's fine detail (features up to about 100 m across) sits above or
below the game's terrain, every 2 m, and the game adds that on (see Terrain.addDetail in js/terrain.js). Everywhere else the game
makes up believable small-scale terrain instead.

Input: one or more LidarBC bare-earth DEM GeoTIFFs (e.g. bc_092j006_xl1m_utm10_2017.tif,
from the LidarBC Open LiDAR Data Portal; Open Government Licence - British Columbia).
The files themselves are large and aren't kept in the repository.

Output:
  data/whistler-lidar.png    red/green: difference in centimetres (+32768), blue: how
                             much to trust it (fades to 0 over 60 m at the survey's edge)
  data/whistler-lidar.json   where that grid sits in game metres

Usage (Python 3 with numpy, Pillow and rasterio):
  python3 tools/build_lidar.py path/to/lidar1.tif [path/to/lidar2.tif ...]
"""

import json
import os
import sys

import numpy as np
import rasterio
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import build_backdrop as bb  # noqa: E402
import build_course as bc  # noqa: E402

STEP = 2.0       # metres between samples
FADE = 60.0      # metres over which the lidar fades out at its edge
BROAD = 15       # blur passes (at 4 m) that separate broad shape from fine detail: about 30 m
CLAMP = 8.0      # largest difference kept, metres


def blur(a, passes):
    """Box blur (each pass averages a 3 x 3 neighbourhood)."""
    for _ in range(passes):
        p = np.pad(a, 1, mode="edge")
        a = sum(p[1 + dj:1 + dj + a.shape[0], 1 + di:1 + di + a.shape[1]]
                for dj in (-1, 0, 1) for di in (-1, 0, 1)) / 9
    return a


def main(paths):
    f = bb.Frame()
    # The whole map at 2 m, as UTM coordinates.
    xs = np.arange(0, f.size[0], STEP)
    zs = np.arange(0, f.size[1], STEP)
    lidar = np.full((len(zs), len(xs)), np.nan)
    for path in paths:
        with rasterio.open(path) as src:
            dem = src.read(1).astype(float)
            dem[dem <= -1000] = np.nan
            dem = blur(dem, 1)   # soften to about 2 m: the game samples every 2 m
            t = src.transform
            for j0 in range(0, len(zs), 256):            # in strips, to keep memory low
                Z, X = np.meshgrid(zs[j0:j0 + 256], xs, indexing="ij")
                lat, lon = f.latlon(X, Z)
                E, N = bc.utm10(lat, lon)
                col = (E - t.c) / t.a - 0.5
                row = (N - t.f) / t.e - 0.5
                ok = (col >= 0) & (row >= 0) & (col < dem.shape[1] - 1.5) & (row < dem.shape[0] - 1.5)
                if not ok.any():
                    continue
                v = bb.bilinear(dem, col[ok], row[ok])
                strip = lidar[j0:j0 + 256]
                strip[ok] = np.where(np.isnan(strip[ok]), v, strip[ok])
    valid = ~np.isnan(lidar)
    if not valid.any():
        sys.exit("None of the lidar falls on the map.")
    rows, cols = np.where(valid)
    j0, j1, i0, i1 = rows.min(), rows.max() + 1, cols.min(), cols.max() + 1
    lidar, valid = lidar[j0:j1, i0:i1], valid[j0:j1, i0:i1]
    X, Z = np.meshgrid(xs[i0:i1], zs[j0:j1])
    game = bb.bilinear(f.map_h, X / f.cell, Z / f.cell)
    diff = np.where(valid, lidar - game, 0.0)
    print(f"lidar covers {valid.sum() * STEP * STEP / 1e6:.2f} km2 of the map")
    d = diff[valid]
    print(f"real ground minus game terrain: mean {d.mean():+.2f} m, "
          f"typical {np.percentile(np.abs(d), 50):.2f} m, worst 1% {np.percentile(np.abs(d), 99):.2f} m")
    # Keep only the fine detail. The broad shape stays as the topo contours have it:
    # the two surveys are decades apart and disagree by a few metres over wide areas.
    small = (slice(None, None, 2), slice(None, None, 2))
    num, den = blur(diff[small], BROAD), blur(valid[small].astype(float), BROAD)
    broad = np.where(den > 1e-3, num / np.maximum(den, 1e-3), 0)
    broad = np.kron(broad, np.ones((2, 2)))[:diff.shape[0], :diff.shape[1]]
    broad = blur(broad, 2)
    diff = np.where(valid, diff - broad, 0.0)
    d = diff[valid]
    print(f"fine detail kept: typical {np.percentile(np.abs(d), 50):.2f} m, worst 1% {np.percentile(np.abs(d), 99):.2f} m")
    # Trust: 1 well inside the survey, 0 at its edge (distance by repeated blurring).
    w = valid.astype(float)
    w = blur(w, int(FADE / STEP / 2))
    w = np.clip((w - 0.5) * 2, 0, 1) * valid
    w = w * w * (3 - 2 * w)
    diff = np.clip(diff, -CLAMP, CLAMP) * w
    cm = np.round(diff * 100).astype(int) + 32768
    rgb = np.zeros(diff.shape + (3,), np.uint8)
    rgb[..., 0], rgb[..., 1], rgb[..., 2] = cm >> 8, cm & 255, np.round(w * 255)
    Image.fromarray(rgb, "RGB").save(os.path.join(bb.OUT, f"{bb.MOUNTAIN}-lidar.png"), optimize=True)
    meta = {"x0": float(xs[i0]), "z0": float(zs[j0]), "step": STEP, "width": int(i1 - i0), "height": int(j1 - j0),
            "source": "Lidar: LidarBC, Province of British Columbia (Open Government Licence - British Columbia)."}
    with open(os.path.join(bb.OUT, f"{bb.MOUNTAIN}-lidar.json"), "w") as fo:
        json.dump(meta, fo, indent=1)
    print(f"  data/{bb.MOUNTAIN}-lidar.png: {meta['width']} x {meta['height']}, "
          f"{os.path.getsize(os.path.join(bb.OUT, bb.MOUNTAIN + '-lidar.png')) / 1e6:.2f} MB")


if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    main(sys.argv[1:])
