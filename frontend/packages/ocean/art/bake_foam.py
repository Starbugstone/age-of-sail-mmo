"""Bake the lab's periodic sea-foam web. uv run --with numpy --with scipy --with pillow python bake_foam.py

Sea foam is a raft of bubbles that opens into holes as it ages. The walls left between the holes
stay thin and their junctions stay thick. Each channel is therefore the gap between discs of
many sizes on a torus, torn by the same advected noise:
R the open web of an old raft, G the fine bubble walls inside it, B the density of the raft.
The shader dissolves foam by comparing its coverage with a mix of the three, so every channel
is spread over the full range by rank.
"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

rng = np.random.default_rng(4135)
size = 512
y, x = np.indices((size, size)) / size


def noise(radius):
    field = gaussian_filter(rng.normal(size=x.shape), radius, mode="wrap")
    return field / field.std()


def advect(field, bend, radius):
    coords = np.array([y * size + bend * noise(radius), x * size + bend * noise(radius)])
    return map_coordinates(field, coords, order=1, mode="grid-wrap")


def rank(field, gamma=1.0):
    """Uniform histogram, then a power: gamma above one leaves less of the bright end."""
    out = np.empty_like(field)
    out.flat[np.argsort(field, axis=None)] = np.linspace(0, 1, field.size)
    return out**gamma


def web(count, spread, neighbours=40):
    """Distance from the nearest disc edge. Large discs swallow small ones, as bubbles merge."""
    centres = rng.random((count, 2))
    radii = np.exp(spread * rng.normal(size=count))
    radii *= 0.62 / np.sqrt(count) / radii.mean()
    tiles = [(dx, dy) for dx in (-1, 0, 1) for dy in (-1, 0, 1)]
    points = np.concatenate([centres + t for t in tiles])
    r = np.tile(radii, len(tiles))
    distance, index = cKDTree(points).query(np.stack((x, y), axis=-1), k=neighbours)
    return np.min(distance - r[index], axis=-1) * np.sqrt(count)


patch = advect(noise(38), 14, 24)
torn = advect(noise(9), 10, 16)
large = advect(web(120, 0.5), 11, 13) + 0.2 * advect(web(420, 0.5), 7, 9)
fine = advect(web(900, 0.45), 5, 7) + 0.4 * web(3600, 0.4)
lace = rank(gaussian_filter(large + 0.035 * torn + 0.03 * patch, 0.7, mode="wrap"), 3.0)
pores = rank(gaussian_filter(fine + 0.05 * torn, 0.6, mode="wrap"), 2.3)
body = rank(0.8 * patch + 0.45 * torn + 1.3 * large + 0.5 * fine, 1.0)
coverage = np.stack((lace, pores, body), axis=-1)
Image.fromarray(np.uint8(255 * coverage + 0.5)).save(Path(__file__).with_name("foam.webp"), quality=88, method=6)
