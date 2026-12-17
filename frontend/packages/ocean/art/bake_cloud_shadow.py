"""Bake the cloud deck seen from above, for the cloud shadows (docs/sea-rendering.md, Cloud shadows).
Run with uv run --with numpy --with scipy --with pillow python bake_cloud_shadow.py.

cloud-light.webp is a view from below of a curved deck that repeats every tile (bake.py,
measure_deck.py). Read as a shadow it stretches every distant cloud into a ray pointing away from
the viewer. This script lays the same clouds out flat: each texel of one tile is the opacity the
atlas shows along the ray that meets the deck there. The atlas sees one tile from the middle and
its neighbours at a slant, so the copies one tile away are blended in toward the edges and the
tile repeats without a seam. North is up and east is right, one tile period across.
"""
from pathlib import Path
import json
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates

here = Path(__file__).parent
sky = json.loads((here / '../../../../shared/data/ocean/sky.json').read_text())
look = json.loads((here / '../../../../shared/data/ocean/cloud-shadow.json').read_text())
K, PERIOD = sky['deck']['curve'], sky['deck']['tilePeriod']
SIZE, SOFT_M = look['tile']['size'], look['tile']['softM']
atlas = np.asarray(Image.open(here / 'cloud-light.webp').convert('RGB')).astype(float)[:, :, 0] / 255
h, w = atlas.shape


def opacity(px, pz):
    """Atlas opacity along the ray that meets the deck px east and pz north (deckRay in sky.ts)."""
    r = np.hypot(px, pz)
    lift = 1 - K * r * r
    up = np.maximum(0, 2 * lift / (1 + np.sqrt(np.maximum(0, 1 + 4 * K * lift))))
    row = (1 - np.arctan2(up, r) * 2 / np.pi) * h - .5
    col = (np.arctan2(px, pz) / (2 * np.pi) % 1) * w - .5
    return map_coordinates(atlas, [np.clip(row, 0, h - 1), col], order=1, mode='grid-wrap')


def corr(a, b):
    a, b = a - a.mean(), b - b.mean()
    return float((a * b).mean() / a.std() / b.std())


# Texel centres: east grows to the right, north grows upward.
c = ((np.arange(SIZE) + .5) / SIZE - .5) * PERIOD
east, north = np.meshgrid(c, -c)
total = np.zeros_like(east)
weight = np.zeros_like(east)
for i in (-1, 0, 1):
    for j in (-1, 0, 1):
        x, z = east + i * PERIOD, north + j * PERIOD
        # Each copy fades to nothing one tile from the atlas zenith, where it is seen at a slant.
        share = (np.clip(1 - np.abs(x) / PERIOD, 0, 1) * np.clip(1 - np.abs(z) / PERIOD, 0, 1)) ** 2
        total += share * opacity(x, z)
        weight += share
flat = total / weight
metres = PERIOD * sky['drift']['deckHeightM'] / SIZE
tile = gaussian_filter(flat, SOFT_M / metres, mode='wrap')
Image.fromarray(np.uint8(np.round(255 * np.clip(tile, 0, 1))), 'L').save(here / 'cloud-shadow.webp', lossless=True, method=6)

print(f'tile {SIZE} px, {metres:.1f} m a texel, {PERIOD * sky["drift"]["deckHeightM"]:.0f} m across, softened by {SOFT_M} m')
print(f'opacity mean {tile.mean():.3f}; 10th, 50th and 90th percentile {np.percentile(tile, [10, 50, 90]).round(3).tolist()}')
seam = max(np.abs(flat[:, 0] - flat[:, -1]).mean(), np.abs(flat[0] - flat[-1]).mean())
inner = max(np.abs(np.diff(flat, axis=1)).mean(), np.abs(np.diff(flat, axis=0)).mean())
print(f'mean step across the tile edge {seam:.4f}, between neighbouring texels inside {inner:.4f}')
# How well the flat tile matches what the dome shows, by elevation of the view ray.
for lo, hi in ((60, 90), (40, 60), (25, 40), (12, 25)):
    e, a = np.meshgrid(np.radians(np.linspace(lo, hi, 60)), np.radians(np.linspace(0, 360, 360, endpoint=False)))
    s = np.sin(e)
    r = 2 / (s + np.sqrt(s * s + 4 * K)) * np.cos(e)
    x, z = r * np.sin(a), r * np.cos(a)
    col = (x / PERIOD + .5) * SIZE - .5
    row = (.5 - z / PERIOD) * SIZE - .5
    print(f'elevation {lo}-{hi} degrees: correlation with the dome {corr(map_coordinates(flat, [row, col], order=1, mode="grid-wrap"), opacity(x, z)):.2f}')
