"""Bake the lab's periodic sea-foam coverage. uv run --with numpy --with scipy --with pillow python bake_foam.py"""
from pathlib import Path

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter
from scipy.ndimage import map_coordinates

rng = np.random.default_rng(4135)
size = 256
y, x = np.indices((size, size)) / size


def noise(radius):
    field = gaussian_filter(rng.normal(size=x.shape), radius, mode="wrap")
    return field / field.std()


# Stretch and tear contours of advected periodic density fields. Open arcs and
# overlapping pore sizes keep broad wake coverage from revealing a cell grid.
def advect(field, bend):
    coords = np.array([y*size + bend*noise(8), x*size + bend*noise(11)])
    return map_coordinates(field, coords, order=1, mode="grid-wrap")

eddies = advect(noise(5) + .32*noise(2.2), 5.2)
patch = advect(noise(12), 7)
grain = noise(1.1)
lace = np.exp(-((eddies-.22)/.31)**2) * np.clip(.72+.42*patch+.15*grain, 0, 1)
pores = np.exp(-((advect(noise(1.8), 3)+.2*eddies)/.39)**2)
body = np.clip(.46 + .25*patch + .20*eddies + .09*grain, 0, 1)
coverage = np.stack((lace, pores, body), axis=-1)
Image.fromarray(np.uint8(255 * coverage + 0.5)).save(Path(__file__).with_name("foam.webp"), lossless=True, method=6)
