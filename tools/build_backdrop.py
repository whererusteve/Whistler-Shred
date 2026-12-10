"""Build the real mountains around the game map, coloured from satellite photos.

The game map is 9 x 9.6 km. Everything you see beyond it (Blackcomb, Wedge,
Black Tusk, the Tantalus Range, the valleys) comes from here:

  data/backdrop.png          heights, 40 x 40 km around the map, every 50 m
  data/backdrop.jpg          its colour: a Sentinel-2 satellite photo (19 April 2024),
                             re-lit by the game's own sun
  data/backdrop-far.png      heights, 240 x 240 km, every 1 km
  data/backdrop-far.jpg      its colour, from the photo's own statistics (how snowy
                             each height and steepness of ground looked), re-lit the same way
  data/whistler-photo.jpg    the satellite photo of the ski area itself, with the real
                             sun's light and shade taken out (the game lights it)
  data/backdrop.json         where all of that sits in game metres

Re-lighting: a satellite photo has the real sun's shading baked in (here, 50 degrees
up from the south-south-east). That shading is measured from the photo itself and
divided out (a "C-correction"), cast shadows included, and then the ground is lit
again with the game's sun (read from SUN in js/gfx.js), so the far mountains'
shadows fall the same way as the ski area's. Change SUN, then run this again.

Data sources (free, no API key): Mapzen Terrarium elevation tiles and ESA Copernicus
Sentinel-2 L2A images, both on AWS Open Data.

Usage (Python 3 with numpy, Pillow and rasterio):
  python3 tools/build_backdrop.py
"""

import json
import math
import os
import re
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import build_course as bc  # noqa: E402  (shares the map maths, tile cache and UTM helper)

HERE, OUT, CACHE = bc.HERE, bc.OUT, bc.CACHE

MOUNTAIN = "whistler"
NEAR = {"half": 20000, "step": 50, "photo": 2048, "zoom": 12}    # 40 km square around the map
FAR = {"half": 120000, "step": 1000, "photo": 1024, "zoom": 9}   # 240 km square
SCENE = {
    "pattern": "2024/4/S2A_{tile}_20240419_0_L2A",   # 19 April 2024: under 1% cloud on both tiles
    "tiles": ["10/U/EA", "10/U/DA"],
    "sun": (161.2, 50.2),                              # azimuth, elevation (degrees), from the scene's metadata
}
EARTH = 6371000 * 1.15        # curvature, with the usual allowance for the air bending light

# The game's light, so the backdrop matches the ski area (see makeLights in js/gfx.js).
SUN_RGB = np.array([1.0, 0.871, 0.686]) * 5.2      # 0xfff0d8 x 5.2, in linear light
SKY_RGB = np.array([0.275, 0.479, 1.0]) * 1.75     # hemisphere light: sky 0x8fb8ff ...
GROUND_RGB = np.array([0.693, 0.761, 0.871]) * 1.75  # ... and snow bounce 0xd9e2f0
LMAX = 2.0                    # stored colour = sRGB(light / LMAX); the game multiplies back


def game_sun():
    """SUN from js/gfx.js, so there is one place to change it."""
    src = open(os.path.join(HERE, "..", "js", "gfx.js")).read()
    m = re.search(r"SUN = new THREE\.Vector3\(([-\d.]+), ([-\d.]+), ([-\d.]+)\)", src)
    v = np.array([float(x) for x in m.groups()])
    return v / np.linalg.norm(v)


def sun_vector(az, el):
    """Compass azimuth and elevation (degrees) to a game direction (x east, y up, z south)."""
    a, e = math.radians(az), math.radians(el)
    return np.array([math.sin(a) * math.cos(e), math.sin(e), -math.cos(a) * math.cos(e)])


class Frame:
    """The game's coordinates, carried on past the edge of the map."""

    def __init__(self):
        cfg = bc.MOUNTAINS[MOUNTAIN]
        north, west, south, east = cfg["bounds"]
        self.z = cfg["zoom"]
        fx, fy = bc.tile_xy(north, west, self.z)
        tx, ty = int(fx), int(fy)
        self.fx0 = tx + int((fx - tx) * 256) / 256
        self.fy0 = ty + int((fy - ty) * 256) / 256
        self.px_m = 40075016.686 * math.cos(math.radians((north + south) / 2)) / (2 ** self.z * 256)
        meta = json.load(open(os.path.join(OUT, "freeride.json")))
        img = np.asarray(Image.open(os.path.join(OUT, f"{MOUNTAIN}.png")).convert("RGB")).astype(float)
        self.map_h = (img[..., 0] * 256 + img[..., 1]) * meta["heightScale"]
        self.cell = meta["cellSize"]
        assert abs(self.cell - self.px_m * cfg["downsample"]) < 0.01, "map grid doesn't match"
        self.H, self.W = self.map_h.shape
        self.size = ((self.W - 1) * self.cell, (self.H - 1) * self.cell)
        self.centre = (self.size[0] / 2, self.size[1] / 2)
        self.base = meta["minElevation"]

    def merc(self, x, z, zoom):
        """Game metres to web-map pixel coordinates at a zoom level."""
        k = 2.0 ** (zoom - self.z)
        return ((self.fx0 + np.asarray(x) / (256 * self.px_m)) * k * 256,
                (self.fy0 + np.asarray(z) / (256 * self.px_m)) * k * 256)

    def latlon(self, x, z):
        tx = self.fx0 + np.asarray(x) / (256 * self.px_m)
        ty = self.fy0 + np.asarray(z) / (256 * self.px_m)
        return bc.tile_to_latlon(tx, ty, self.z)


def bilinear(a, fx, fy):
    """Sample a 2D array at fractional (column, row) positions."""
    fx = np.clip(fx, 0, a.shape[1] - 1.001)
    fy = np.clip(fy, 0, a.shape[0] - 1.001)
    i, j = np.floor(fx).astype(int), np.floor(fy).astype(int)
    u, v = fx - i, fy - j
    return ((a[j, i] * (1 - u) + a[j, i + 1] * u) * (1 - v)
            + (a[j + 1, i] * (1 - u) + a[j + 1, i + 1] * u) * v)


def elevation(frame, xs, zs, zoom, blur_passes):
    """Terrarium heights at a grid of game positions, box-filtered to the grid spacing."""
    X, Z = np.meshgrid(xs, zs)
    px, py = frame.merc(X, Z, zoom)
    t0x, t0y = int(px.min() // 256), int(py.min() // 256)
    t1x, t1y = int(px.max() // 256), int(py.max() // 256)
    print(f"  elevation: {(t1x - t0x + 1) * (t1y - t0y + 1)} tiles at zoom {zoom}")
    big = np.vstack([np.hstack([bc.get_tile(zoom, tx, ty) for tx in range(t0x, t1x + 1)])
                     for ty in range(t0y, t1y + 1)])
    big = bc.blur(big, blur_passes)
    return bilinear(big, px - t0x * 256 - 0.5, py - t0y * 256 - 0.5)


def heights_png(h, path):
    dm = np.clip(np.round(h * 10), 0, 65535).astype("<u2")
    rgb = np.zeros(h.shape + (3,), np.uint8)
    rgb[..., 0], rgb[..., 1] = dm >> 8, dm & 255
    Image.fromarray(rgb, "RGB").save(path, optimize=True)


class Ground:
    """Heights anywhere: the game map where there is one, then the near grid, then the far grid."""

    def __init__(self, frame):
        self.f = frame
        self.layers = []   # (x0, z0, step, heights), finest first

    def add(self, x0, z0, step, h):
        self.layers.append((x0, z0, step, h))

    def at(self, x, z):
        out = np.zeros(np.shape(x))
        done = np.zeros(np.shape(x), bool)
        for x0, z0, step, h in self.layers:
            fx, fz = (x - x0) / step, (z - z0) / step
            inside = ~done & (fx >= 0) & (fz >= 0) & (fx <= h.shape[1] - 1) & (fz <= h.shape[0] - 1)
            if inside.any():
                out[inside] = bilinear(h, fx[inside], fz[inside])
                done |= inside
        return out


def sun_visibility(ground, X, Z, Hc, sun, reach=25000, soft=0.06):
    """1 where the sun reaches, 0 where a ridge blocks it (marched towards the sun)."""
    hl = math.hypot(sun[0], sun[2])
    sx, sz, tan_sun = sun[0] / hl, sun[2] / hl, sun[1] / hl
    best = np.full(X.shape, -1e9, np.float32)
    d = 15.0
    while d < reach:
        h = ground.at(X + sx * d, Z + sz * d) - d * d / (2 * EARTH)
        np.maximum(best, (h - Hc) / d, out=best)
        d *= 1.16
    return np.clip((tan_sun - best) / soft + 0.5, 0, 1)


def normals(h, step):
    gz, gx = np.gradient(h, step)
    n = np.stack([-gx, np.ones_like(h), -gz], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


def sky_view(h, step, reach_cells=(2, 6, 18)):
    """How much open sky each spot sees (gullies and valley floors see less)."""
    occ = np.zeros_like(h)
    for a in range(8):
        ang = a / 8 * 2 * math.pi + 0.2
        m = np.zeros_like(h)
        for r in reach_cells:
            dx, dz = int(round(math.cos(ang) * r)), int(round(math.sin(ang) * r))
            sh = np.roll(np.roll(np.pad(h, r, mode="edge"), -dz, 0), -dx, 1)[r:-r, r:-r]
            np.maximum(m, (sh - h) / (r * step), out=m)
        occ += m
    return 1 / (1 + occ / 8 * 1.6)


def relight(albedo, n, vis, ao, sun):
    """Light the ground the way the game does: sun + sky, with shadows and sky view."""
    ndl = np.clip(n @ sun, 0, None)[..., None]
    hemi = GROUND_RGB + (SKY_RGB - GROUND_RGB) * (0.5 * n[..., 1:2] + 0.5)
    light = SUN_RGB * ndl * vis[..., None] + hemi * (0.45 + 0.55 * ao[..., None])
    return albedo / math.pi * light


def srgb(lin):
    lin = np.clip(lin, 0, 1)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * lin ** (1 / 2.4) - 0.055)


def save_jpg(rgb_lin, path, quality=85):
    Image.fromarray(np.round(srgb(rgb_lin) * 255).astype(np.uint8), "RGB").save(path, quality=quality, optimize=True)


# ---------- Sentinel-2 ----------

def s2_read(frame, X, Z, overview):
    """Surface reflectance (red, green, blue) at game positions, from the 10 m or 20 m data."""
    lat, lon = frame.latlon(X, Z)
    E, N = bc.utm10(lat, lon)
    res = 10 * 2 ** (overview + 1) if overview is not None else 10
    key = f"s2bd_{SCENE['pattern'].split('/')[-1].format(tile='T')}_{res}_{int(E.min())}_{int(N.max())}_{X.shape[0]}.npz"
    path = os.path.join(CACHE, key)
    x0, x1 = math.floor(E.min() / res) * res - 4 * res, math.ceil(E.max() / res) * res + 4 * res
    y0, y1 = math.floor(N.min() / res) * res - 4 * res, math.ceil(N.max() / res) * res + 4 * res
    if os.path.exists(path):
        bands = np.load(path)["a"]
    else:
        import rasterio
        from rasterio.windows import Window, from_bounds
        os.environ.setdefault("GDAL_DISABLE_READDIR_ON_OPEN", "EMPTY_DIR")
        if os.path.exists("/root/.ccr/ca-bundle.crt"):
            os.environ.setdefault("CURL_CA_BUNDLE", "/root/.ccr/ca-bundle.crt")
        bands = np.zeros((3, (y1 - y0) // res, (x1 - x0) // res), np.uint16)
        for b, name in enumerate(["B04", "B03", "B02"]):
            for tile in SCENE["tiles"]:
                url = f"/vsicurl/{bc.S2_URL}{tile}/{SCENE['pattern'].format(tile=tile.replace('/', ''))}/{name}.tif"
                kw = {"overview_level": overview} if overview is not None else {}
                with rasterio.open(url, **kw) as ds:
                    w = from_bounds(x0, y0, x1, y1, ds.transform).round_offsets().round_lengths()
                    w = w.intersection(Window(0, 0, ds.width, ds.height))
                    a = ds.read(1, window=w)
                    t = ds.window_transform(w)
                    c0, r0 = int(round((t.c - x0) / res)), int(round((y1 - t.f) / res))
                    dst = bands[b, r0:r0 + a.shape[0], c0:c0 + a.shape[1]]
                    np.copyto(dst, a[:dst.shape[0], :dst.shape[1]], where=dst == 0)
                print(f"  sentinel-2 {name} {tile} at {res} m")
        os.makedirs(CACHE, exist_ok=True)
        np.savez_compressed(path, a=bands)
    refl = np.clip(bands.astype(np.float32) * 1e-4 - 0.1, 0, 1.2)
    col, row = (E - x0) / res - 0.5, (y1 - N) / res - 0.5
    return np.stack([bilinear(refl[b], col, row) for b in range(3)], -1)


def deshade(refl, cos_i, vis_real, sun_el, c):
    """Take the real sun's light and shade out of a photo (C-correction, shadows included)."""
    cs = math.sin(math.radians(sun_el))
    lit = np.clip(cos_i, 0, None) * vis_real
    k = np.clip((cs + c) / (lit + c), 0.6, 4.0)
    return np.clip(refl * k[..., None], 0, 1.0)


def fit_c(refl, cos_i, vis_real):
    """How much of snow's brightness comes from the sky rather than the sun.

    Fit brightness = m * cos(i) + b over sunlit snow; c = b / m.
    """
    lum = refl @ np.array([0.2126, 0.7152, 0.0722])
    ok = (lum > 0.45) & (vis_real > 0.95) & (cos_i > 0.15)
    m, b = np.polyfit(cos_i[ok], lum[ok], 1)
    c = float(np.clip(b / max(m, 1e-3), 0.1, 2.0))
    print(f"  snow brightness = {m:.2f} x cos(sun angle) + {b:.2f}  ->  c = {c:.2f}")
    return c


# ---------- Build ----------

def main():
    f = Frame()
    sun, real_sun = game_sun(), sun_vector(*SCENE["sun"])
    cx, cz = f.centre
    print(f"map {f.size[0]:.0f} x {f.size[1]:.0f} m; game sun {np.round(sun, 3)}, photo sun {np.round(real_sun, 3)}")
    ground = Ground(f)
    ground.add(0, 0, f.cell, f.map_h)

    # Near ring: 40 km square, heights every 50 m.
    n, s = NEAR["half"], NEAR["step"]
    nx0, nz0 = cx - n, cz - n
    count = 2 * n // s + 1
    xs, zs = nx0 + np.arange(count) * s, nz0 + np.arange(count) * s
    print("near ring")
    near_raw = elevation(f, xs, zs, NEAR["zoom"], 1)
    ground.add(nx0, nz0, s, near_raw)

    # Far ring: 240 km square, every 1 km.
    fh, fs = FAR["half"], FAR["step"]
    fx0, fz0 = cx - fh, cz - fh
    fcount = 2 * fh // fs + 1
    fxs, fzs = fx0 + np.arange(fcount) * fs, fz0 + np.arange(fcount) * fs
    print("far ring")
    far_h = np.maximum(elevation(f, fxs, fzs, FAR["zoom"], 3), 0)
    ground.add(fx0, fz0, fs, far_h)

    # The near mesh must never stick up through the ski area (the game draws that itself),
    # so inside the map it sits a little below the lowest ground around each point.
    near_mesh = near_raw.copy()
    X, Z = np.meshgrid(xs, zs)
    pad = 4
    hp = np.pad(f.map_h, pad, mode="edge")
    lowest = np.min([hp[pad + dj:pad + dj + f.H, pad + di:pad + di + f.W]
                     for dj in range(-pad, pad + 1) for di in range(-pad, pad + 1)], axis=0)
    inside = (X > -s) & (Z > -s) & (X < f.size[0] + s) & (Z < f.size[1] + s)
    near_mesh[inside] = bilinear(lowest, X[inside] / f.cell, Z[inside] / f.cell) - 4
    heights_png(near_mesh, os.path.join(OUT, "backdrop.png"))
    # Under the near ring, the far mesh drops away so the two never fight.
    FX, FZ = np.meshgrid(fxs, fzs)
    under = (np.abs(FX - cx) < n - fs) & (np.abs(FZ - cz) < n - fs)
    far_mesh = far_h.copy()
    far_mesh[under] -= 150
    heights_png(far_mesh, os.path.join(OUT, "backdrop-far.png"))

    # ---- Near photo: 20 m satellite data, de-shaded, then re-lit ----
    P = NEAR["photo"]
    ps = 2 * n / P
    px = nx0 + (np.arange(P) + 0.5) * ps
    PX, PZ = np.meshgrid(px, nz0 + (np.arange(P) + 0.5) * ps)
    print("near photo")
    refl = s2_read(f, PX, PZ, overview=0)
    Hc = ground.at(PX, PZ)
    nrm = normals(Hc, ps)
    vis_real = sun_visibility(ground, PX, PZ, Hc, real_sun)
    cos_i = nrm @ real_sun
    c = fit_c(refl, cos_i, vis_real)
    albedo = deshade(refl, cos_i, vis_real, SCENE["sun"][1], c)
    vis = sun_visibility(ground, PX, PZ, Hc, sun)
    ao = np.clip(bilinear(sky_view(near_raw, s), (PX - nx0) / s, (PZ - nz0) / s), 0, 1)
    save_jpg(relight(albedo, nrm, vis, ao, sun) / LMAX, os.path.join(OUT, "backdrop.jpg"))

    # ---- What the near photo says each kind of ground looks like, for the far ring ----
    elev_bin = np.clip((Hc // 150).astype(int), 0, 19)
    slope = np.degrees(np.arccos(np.clip(nrm[..., 1], -1, 1)))
    slope_bin = np.clip((slope // 10).astype(int), 0, 5)
    lum = albedo @ np.array([0.2126, 0.7152, 0.0722])
    snowy = lum > 0.42
    table = np.zeros((20, 6, 3, 3))  # [elevation, slope] -> share snowy, snow colour, dark colour
    for e in range(20):
        for k in range(6):
            sel = (elev_bin == e) & (slope_bin == k)
            if sel.sum() < 200:
                continue
            share = snowy[sel].mean()
            table[e, k, 0] = share
            table[e, k, 1] = albedo[sel & snowy].mean(0) if (sel & snowy).any() else (0.85, 0.88, 0.92)
            table[e, k, 2] = albedo[sel & ~snowy].mean(0) if (sel & ~snowy).any() else (0.04, 0.06, 0.05)
    filled = table[..., 0, 0] > 0
    for e in range(20):          # fill heights the photo didn't have from the nearest that it did
        for k in range(6):
            if not filled[e, k]:
                ee = min((abs(e2 - e) + abs(k2 - k) * 0.5, e2, k2) for e2 in range(20) for k2 in range(6) if filled[e2, k2])
                table[e, k] = table[ee[1], ee[2]]
    for e in range(0, 20, 2):
        print(f"  {e * 150:4d} m: snow on {100 * table[e, 1, 0, 0]:3.0f}% of gentle ground, {100 * table[e, 4, 0, 0]:3.0f}% of steep")

    # ---- Far colour: built from that table, with patchiness and shade-side snow ----
    FP = FAR["photo"]
    fps = 2 * fh / FP
    FPX, FPZ = np.meshgrid(fx0 + (np.arange(FP) + 0.5) * fps, fz0 + (np.arange(FP) + 0.5) * fps)
    print("far colour")
    Hf = ground.at(FPX, FPZ)
    fn = normals(Hf, fps)
    fslope = np.degrees(np.arccos(np.clip(fn[..., 1], -1, 1)))
    eb = np.clip(Hf / 150, 0, 19 - 1e-3)
    sb = np.clip(fslope / 10 * 2.5, 0, 5 - 1e-3)     # 1 km cells flatten slopes: steepen them back
    e0, s0 = eb.astype(int), sb.astype(int)
    ue, us = (eb - e0)[..., None], (sb - s0)[..., None]

    def look(i):
        t = table[..., i, :]
        e1, s1 = np.minimum(e0 + 1, 19), np.minimum(s0 + 1, 5)
        return ((t[e0, s0] * (1 - us) + t[e0, s1] * us) * (1 - ue)
                + (t[e1, s0] * (1 - us) + t[e1, s1] * us) * ue)
    share, snow_c, dark_c = look(0)[..., 0], look(1), look(2)
    rng = np.random.default_rng(3)
    noise = bc.blur(rng.random((FP, FP)), 4)
    noise = (noise - noise.mean()) / noise.std()
    north_face = -fn[..., 2] * 0.15                  # shady north faces hold their snow
    snow = np.clip((share + north_face + noise * 0.12 - 0.5) / 0.12 + 0.5, 0, 1)[..., None]
    far_albedo = dark_c + (snow_c - dark_c) * snow
    water = (Hf < 2) | ((fslope < 0.4) & (Hf < 700))
    far_albedo[water] = (0.02, 0.035, 0.045)
    fvis = sun_visibility(ground, FPX, FPZ, Hf, sun, reach=60000, soft=0.03)
    fao = np.clip(bilinear(sky_view(far_h, fs, (1, 3, 8)), (FPX - fx0) / fs, (FPZ - fz0) / fs), 0, 1)
    save_jpg(relight(far_albedo, fn, fvis, fao, sun) / LMAX, os.path.join(OUT, "backdrop-far.jpg"), 80)

    # ---- The ski area's own photo, at 10 m: albedo only, the game does the lighting ----
    print("ski area photo")
    ms = f.cell / 2
    MX, MZ = np.meshgrid((np.arange(f.W * 2) + 0.5) * ms, (np.arange(f.H * 2) + 0.5) * ms)
    mrefl = s2_read(f, MX, MZ, overview=None)
    mH = ground.at(MX, MZ)
    mn = normals(mH, ms * 2)  # a little smoother than the photo, like the satellite's own view
    mvis_real = sun_visibility(ground, MX, MZ, mH, real_sun)
    m_albedo = deshade(mrefl, mn @ real_sun, mvis_real, SCENE["sun"][1], c)
    save_jpg(m_albedo, os.path.join(OUT, f"{MOUNTAIN}-photo.jpg"), 84)

    meta = {
        "near": {"x0": nx0, "z0": nz0, "step": s, "size": 2 * n},
        "far": {"x0": fx0, "z0": fz0, "step": fs, "size": 2 * fh},
        "lightScale": LMAX,
        "earthRadius": EARTH,
        "source": "Elevation: Mapzen Terrarium tiles (AWS Open Data). Colour: contains modified "
                  "Copernicus Sentinel-2 data (19 April 2024).",
    }
    with open(os.path.join(OUT, "backdrop.json"), "w") as fo:
        json.dump(meta, fo, indent=1)
    for name in ["backdrop.png", "backdrop.jpg", "backdrop-far.png", "backdrop-far.jpg", f"{MOUNTAIN}-photo.jpg"]:
        print(f"  data/{name}: {os.path.getsize(os.path.join(OUT, name)) / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
