"""Bake the seeded noise the sky is built from (docs/sea-rendering.md, The baked sky).
Run with uv run --with numpy --with scipy --with pillow python bake_sky_noise.py.
sky-noise.webp is a grey stack of six 512 x 512 plates, top to bottom:
  1 billow   64 slices of a 64^3 volume, 8 x 8 on the plate: rounded cloud masses
  2 erosion  the same layout: the small lobes that eat into their edges
  3 cells    where fair-weather clouds grow, equalised so a threshold of 1 - f covers a share f of the map
  4 towers   the few cells that climb into tall banks, equalised
  5 cirrus   combed ice cloud
  6 shelf    folds of a closed rain deck
Every plate repeats without a seam.
"""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

OUT = Path(__file__).parent
rng = np.random.default_rng(17492)

def unit(v):
    return (v - v.min()) / (v.max() - v.min())

def equalise(v):
    order = np.argsort(v, axis=None)
    out = np.empty(v.size)
    out[order] = (np.arange(v.size) + .5) / v.size
    return out.reshape(v.shape)

def worley(size, cells, dims):
    """One at a cell's heart, zero between cells; periodic."""
    jitter = rng.random((cells,) * dims + (dims,))
    grid = np.stack(np.meshgrid(*[np.arange(cells)] * dims, indexing='ij'), -1)
    tree = cKDTree(((grid + jitter) / cells).reshape(-1, dims) % 1, boxsize=1)
    at = np.stack(np.meshgrid(*[(np.arange(size) + .5) / size] * dims, indexing='ij'), -1)
    distance, _ = tree.query(at.reshape(-1, dims))
    return 1 - np.clip(distance.reshape((size,) * dims) * cells, 0, 1)

def smooth(size, waves, dims):
    """Periodic Gaussian noise with about `waves` features across the tile."""
    sigma = size / waves / 2.6
    v = gaussian_filter(rng.normal(size=(size,) * dims), sigma, mode='wrap')
    return v / v.std()

V = 64
perlin = smooth(V, 4, 3) + .5 * smooth(V, 8, 3) + .25 * smooth(V, 16, 3)
perlin = np.clip(.5 + .22 * perlin, 0, 1)
puffs = .625 * worley(V, 4, 3) + .25 * worley(V, 8, 3) + .125 * worley(V, 16, 3)
billow = np.clip((perlin + puffs * 1.15 - .45) / 1.15, 0, 1)
billow = equalise(billow) * .5 + .5 * unit(billow)
erosion = unit(.60 * worley(V, 8, 3) + .28 * worley(V, 16, 3) + .12 * worley(V, 24, 3))

def plate(volume):
    return volume.reshape(8, 8, V, V).transpose(0, 2, 1, 3).reshape(512, 512)

N = 512
masses = smooth(N, 5, 2)
# Rounded hearts: a plain distance would bring every cloud to a point.
cells = 1 - (1 - worley(N, 12, 2)) ** 2
lobes = 1 - (1 - worley(N, 29, 2)) ** 2
cumulus = equalise(gaussian_filter(.6 * masses + 2. * cells + .5 * lobes, 2, mode='wrap'))
tall = equalise(smooth(N, 5, 2) + .8 * masses + 1.2 * cells)

# Cirrus: fine noise combed along a slowly turning flow.
fibre = smooth(N, 60, 2) + .7 * smooth(N, 130, 2)
turn = smooth(N, 3, 2) * .35
y, x = np.mgrid[:N, :N].astype(float)
combed = np.zeros((N, N)); weight = 0
for k in range(-36, 37):
    w = np.exp(-(k / 18) ** 2)
    reach = k * 1.5
    combed += w * map_coordinates(fibre, [y + reach * np.sin(turn), x + reach * np.cos(turn)], order=1, mode='grid-wrap')
    weight += w
combed = combed / combed.std()
veil = smooth(N, 5, 2) + .5 * smooth(N, 11, 2)
cirrus = np.clip(.5 + .22 * combed, 0, 1) * np.clip(.48 + .36 * veil, 0, 1)
cirrus = unit(np.clip(cirrus - .10, 0, .8))

# Rain deck: ridged folds at three scales.
def ridges(waves):
    return 1 - np.clip(np.abs(smooth(N, waves, 2)) / 1.6, 0, 1)
shelf = unit(gaussian_filter(.5 * ridges(7) + .3 * ridges(15) + .2 * ridges(34) + .35 * unit(masses), .8, mode='wrap'))

stack = np.concatenate([plate(billow), plate(erosion), cumulus, tall, cirrus, shelf])
Image.fromarray(np.uint8(np.round(stack * 255)), 'L').save(OUT / 'sky-noise.webp', quality=90, method=6)
print((OUT / 'sky-noise.webp').stat().st_size, 'bytes')
