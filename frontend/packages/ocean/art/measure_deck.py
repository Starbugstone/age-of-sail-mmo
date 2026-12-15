"""Measure the cloud atlas for drifting clouds and observed cloud cover (docs/weather-service.md#sky-on-the-client).
Run with uv run --with numpy --with scipy --with pillow python measure_deck.py.

The atlas is the ray-marched view of a periodic deck (bake.py: 256 voxel tiles, observer 80 voxels
below the base, curved by .00009 per voxel of distance squared). The sky shader moves the clouds by
projecting each view ray onto that curved deck, shifting it and projecting it back. This script:
1. fits the effective deck height: the one for which views shifted by one tile in either direction
   agree best. It prints the tile period and the curvature in deck-height units.
2. maps an observed cloud fraction to the shader's cover parameter. The fraction is the mean cloud
   opacity at least 30 degrees up, where the atlas shows the deck nearly as a plane from below.
"""
from pathlib import Path
import json
import numpy as np
from PIL import Image
from scipy.ndimage import map_coordinates

atlas = np.asarray(Image.open(Path(__file__).parent / 'cloud-light.webp').convert('RGB')).astype(float)[:, :, 0] / 255
h, w = atlas.shape
TILE, OBSERVER, CURVE = 256, 80, .00009


def to_plane(elevation, k):
    s = np.sin(elevation)
    return 2 / (s + np.sqrt(s * s + 4 * k)) * np.cos(elevation)


def to_elevation(r, k):
    z = 2 * (1 - k * r * r) / (1 + np.sqrt(1 + 4 * k * (1 - k * r * r)))
    return np.arctan2(z, r)


def sample(px, pz, k):
    e = np.clip(to_elevation(np.hypot(px, pz), k), 0, np.pi / 2)
    row = (1 - e * 2 / np.pi) * h - .5
    col = (np.arctan2(px, pz) / (2 * np.pi) % 1) * w - .5
    return map_coordinates(atlas, [row, col], order=1, mode='grid-wrap')


def corr(a, b):
    a, b = a - a.mean(), b - b.mean()
    return float((a * b).mean() / a.std() / b.std())


def agreement(height):
    k, period = CURVE * height, TILE / height
    worst = []
    for lo, hi in [(45, 90), (20, 45), (8, 20), (3, 8)]:
        e = np.radians(np.linspace(lo, hi, 80))
        a = np.radians(np.linspace(0, 360, 480, endpoint=False))
        E, A = np.meshgrid(e, a)
        r = to_plane(E, k)
        x, z = r * np.sin(A), r * np.cos(A)
        worst.append(min(corr(sample(x - dx, z - dz, k), sample(x + dx, z + dz, k))
                         for dx, dz in ((period / 2, 0), (0, period / 2), (period / 2, period / 2))))
    return worst


fits = {height: agreement(height) for height in np.arange(OBSERVER + 6, OBSERVER + 21, 1.0)}
height = max(fits, key=lambda hv: sum(fits[hv]))


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


elevation = (1 - (np.arange(h) + .5) / h) * np.pi / 2
weight = np.cos(elevation)[:, None] * np.ones((1, w))
weight[elevation < np.radians(30)] = 0
covers = np.arange(-1.2, 2.001, .05)
# The opacity term of skyColor() in sky.ts without the detail layers, on a clear day.
fraction = [float((smooth(.46 - c * .55 + .13, 1.12 - c * .31 - .13, atlas) * (.84 + .16 * np.clip(c, 0, 1)) * weight).sum() / weight.sum())
            for c in covers]
curve = []
for f in (0, .05, .1, .2, .3, .4, .5, .6, .7, .8):
    curve.append([f, round(float(np.interp(f, fraction, covers)), 3)])
curve.append([1, round(float(covers[-1]), 3)])
print(json.dumps({
    'deckHeightVoxels': height,
    'agreementByBand': [round(c, 3) for c in fits[height]],
    'deckCurve': round(CURVE * height, 5),
    'tilePeriod': round(TILE / height, 4),
    'coverCurve': curve,
    'maxDeckFraction': round(fraction[-1], 3),
}, indent=1))
