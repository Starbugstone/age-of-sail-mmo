"""Tileable mineral joints, bed wash, lichen and grass on a single mipmapped pigment sheet."""

from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage
from scipy.spatial import cKDTree

rng = np.random.default_rng(86471)
n = 512
y, x = np.indices((n, n))


def noise(cells):
    lattice = rng.uniform(-1, 1, (cells, cells))
    return ndimage.map_coordinates(
        lattice, [y * cells / n, x * cells / n], order=3, mode="grid-wrap"
    )


wide, mid, fine, grain = (noise(k) for k in (5, 16, 75, 180))
# Fold the joints independently across and along the beds. Narrow grain interrupts
# individual fracture traces before their Voronoi polygons close.
u = x + 17 * wide + 6 * mid + 2.2 * fine
v = y + 13 * np.roll(wide, 97, axis=1) + 7 * np.roll(mid, 13, axis=0) + 2.4 * grain
q = np.stack((u % n, v % n), axis=-1)
d, _ = cKDTree(rng.uniform(0, n, (140, 2)), boxsize=n).query(q, k=2)
width = np.clip(1.15 + 0.75 * mid + 0.48 * fine, 0.38, 2.45)
exposure = np.clip(0.47 + 0.69 * wide + 0.46 * mid, 0.04, 1)
crack = exposure * np.clip(0.50 + 0.95 * mid + 0.42 * fine, 0, 1) * np.exp(-(((d[:, :, 1] - d[:, :, 0]) / width) ** 2))
beds = (y + 0.06 * n * np.sin(x * 2 * np.pi / n) + 10 * wide + 3 * mid) / n
seam = (0.5 + 0.5 * np.cos(2 * np.pi * (7 * beds + 0.09 * np.sin(beds * 26 * np.pi)))) ** 22
stone = 0.58 + 0.16 * wide + 0.12 * mid + 0.07 * fine + 0.035 * grain - 0.23 * crack - (0.20 + 0.09 * exposure) * seam
mottle = 0.5 + 0.3 * wide + 0.23 * mid + 0.10 * fine
brush = (
    0.48 + 0.19 * mid + 0.16 * fine + 0.13 * grain + 0.05 * np.sin((x + y * 2) * 2 * np.pi / n * 91)
)
# Signed relief along the bedding. Positive texture V runs towards the preceding source row.
# Bake the slope before mip generation so distant joints average down without screen-quad derivatives.
# Project both axes onto the tilted bedding strike, retaining diagonal joints as well as layers.
slope_v = np.roll(stone, 1, axis=0) - np.roll(stone, -1, axis=0)
slope_u = np.roll(stone, -1, axis=1) - np.roll(stone, 1, axis=1)
bedding_slope = np.clip(0.5 + 2.2 * (0.90 * slope_v + 0.44 * slope_u), 1 / 255, 254 / 255)
pigment = np.stack((stone, mottle, brush, bedding_slope), axis=-1)
path = Path(__file__).resolve().parents[2] / "frontend/apps/ocean-lab/public/assets/world/earth.png"
Image.fromarray(np.uint8(np.clip(pigment, 0, 1) * 255)).save(path, optimize=True)
