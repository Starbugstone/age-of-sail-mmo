"""Bake the lab's periodic sea-foam coverage. uv run --with numpy --with scipy --with pillow python bake_foam.py"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.spatial import cKDTree

rng = np.random.default_rng(4135)
size = 256
y, x = np.indices((size, size)) / size


def noise(radius):
    field = gaussian_filter(rng.normal(size=x.shape), radius, mode="wrap")
    return field / field.std()


def cells(count, bend):
    # Distance between the two nearest nuclei vanishes on the bubble wall.
    sites = rng.uniform(size=(count, 2))
    coords = np.stack(((x + bend * noise(6)) % 1, (y + bend * noise(6)) % 1), axis=-1)
    distances, _ = cKDTree(sites, boxsize=1).query(coords, k=2)
    return (distances[:, :, 1] - distances[:, :, 0]) * np.sqrt(count)


gap = cells(105, 0.012)
fine_gap = cells(585, 0.005)
islands = noise(10) * 0.63 + noise(3) * 0.28 + noise(0.7) * 0.09
lace = np.exp(-((gap / 0.12) ** 2))
pores = np.exp(-((fine_gap / 0.17) ** 2))
body = np.clip(0.55 + islands * 0.32 - gap * 0.48, 0, 1)
coverage = np.stack((lace, pores, body), axis=-1)
Image.fromarray(np.uint8(255 * coverage + 0.5)).save(Path(__file__).with_name("foam.webp"), lossless=True, method=6)
