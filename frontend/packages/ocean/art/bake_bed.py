"""Bake the seabed under clear shallows: rippled sand (red), broken rock (green) and sunlight focused by the surface (blue).
Run with uv run --with numpy --with scipy --with pillow python bake_bed.py.
"""
from pathlib import Path
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates
from scipy.spatial import cKDTree

out = Path(__file__).parent
rng = np.random.default_rng(41173)
size = 512
y, x = np.indices((size, size)) / size


def noise(width):
    a = gaussian_filter(rng.normal(size=x.shape), width, mode='wrap')
    return (a - a.mean()) / a.std()


def level(a, low=1, high=99):
    lo, hi = np.percentile(a, (low, high))
    return np.clip((a - lo) / (hi - lo), 0, 1)


# Sand: short ripples that bend and fork over broad banks and die out in the hollows between them.
bend = .030 * noise(40) + .009 * noise(14)
phase = 2 * np.pi * (34 * (y + bend) + 5 * (x + .5 * bend))
ripple = np.sin(phase + .45 * np.sin(phase)) * (1 / (1 + np.exp(-1.6 * noise(26) - .4)))
sand = level(.62 * ripple + .55 * noise(34) + .16 * noise(1.1) + .12 * noise(5))

# Rock: boulders of three sizes, each lit on its crown, with dark gaps where they meet.
rock = np.zeros_like(x)
for count, weight in ((70, .55), (330, .30), (1500, .17)):
    seeds = rng.random((count, 2))
    tiled = np.concatenate([seeds + (i, j) for i in (-1, 0, 1) for j in (-1, 0, 1)])
    crowns = np.tile(rng.random(count), 9)
    warp = .012 * np.stack((noise(12), noise(12)), -1) * (70 / count) ** .5
    near, which = cKDTree(tiled).query(np.stack((x, y), -1) + warp, k=2)
    gap = (near[..., 1] - near[..., 0]) * count ** .5
    rock += weight * np.clip(gap * 1.5, 0, 1) ** .6 * (.45 + .55 * crowns[which[..., 0]])
rock = level(rock + .05 * noise(1.2) + .07 * noise(9))

# Light: rays refracted by a wavy surface and counted where they land on the bed.
freq = np.fft.fftfreq(size) * size
kx, ky = np.meshgrid(freq, freq)
k = np.hypot(kx, ky)
envelope = np.exp(-.5 * (np.log2(np.maximum(k, 1) / 9) / .62) ** 2) * (k > 0) / np.maximum(k, 1) ** 1.2
surface = np.fft.fft2(rng.normal(size=x.shape)) * envelope
curve = np.fft.ifft2(-(k * k) * surface).real
gx, gy = (np.fft.ifft2(1j * f * surface).real / curve.std() for f in (kx, ky))
fine = 4
rays = (np.indices((size * fine, size * fine)) + .5) / fine - .5
throw = .62 * size / (2 * np.pi) * 2 * np.pi / size
land = [map_coordinates(g, rays, order=1, mode='grid-wrap') * throw * size / (2 * np.pi) + r
        for g, r in ((gy, rays[0]), (gx, rays[1]))]
light, _, _ = np.histogram2d(land[0].ravel() % size, land[1].ravel() % size, bins=size, range=((0, size), (0, size)))
light = gaussian_filter(light / fine**2, .8, mode='wrap')
light = np.clip((light - .55) / 3.4, 0, 1) ** .8

Image.fromarray(np.uint8(255 * np.stack((sand, rock, light), -1) + .5)).save(
    out / 'seabed.webp', quality=88, method=6)
