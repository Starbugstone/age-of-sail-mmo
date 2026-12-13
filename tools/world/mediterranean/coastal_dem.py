"""Pack coast-adjacent Copernicus GLO-90 tiles. Rebuild instructions in docs/mediterranean.md."""
import gzip
import hashlib
import json
import math
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
import rasterio
from scipy import ndimage

ROOT = Path(__file__).resolve().parents[3]
CHART = ROOT / "shared/data/world/mediterranean"
DEST = ROOT / "frontend/apps/ocean-lab/public/assets/world/relief"
CACHE = Path(sys.argv[1])
SOURCES = json.loads(Path(__file__).with_name("glo90.json").read_text())
NORTH = 111320
EAST = NORTH * math.cos(math.radians(38))


def coastal_cells():
    # Keep a generous margin beyond the rolling mesh, including diagonal views.
    points = np.frombuffer(gzip.decompress((CHART / "shore.bin").read_bytes()), dtype="<i4")
    mask = np.ones((1800, 4400), dtype=bool)
    start = 0
    while start < len(points):
        end = start + 1 + 2 * points[start]
        x, z = points[start + 1:end].reshape(-1, 2).cumsum(axis=0).T
        col = ((22 + x / EAST) * 100).astype(int).clip(0, 4399)
        row = ((9 - z / NORTH) * 100).astype(int).clip(0, 1799)
        mask[row, col] = False
        start = end
    return ndimage.distance_transform_edt(mask, sampling=(NORTH / 100, EAST / 100)) < 16500


def tile(job):
    lon, lat, area = job
    ns = f"N{lat:02d}"
    ew = f"{'W' if lon < 0 else 'E'}{abs(lon):03d}"
    key = ns + ew
    name = f"Copernicus_DSM_COG_30_{ns}_00_{ew}_00_DEM"
    if key not in SOURCES:  # Ocean-only tiles have no DEM.
        return None
    path = CACHE / (key + ".tif")
    if not path.exists():
        url = f"https://copernicus-dem-90m.s3.amazonaws.com/{name}/{name}.tif"
        with urllib.request.urlopen(url, timeout=90) as response:
            data = response.read()
        path.write_bytes(data)
    if hashlib.sha256(path.read_bytes()).hexdigest() != SOURCES[key]:
        raise ValueError(f"Unexpected Copernicus GLO-90 source {key}")
    with rasterio.open(path) as src:
        assert src.shape == (1200, 1200)
        assert np.allclose(src.xy(0, 0), (lon, lat + 1))
        heights = src.read(1)
    # Square-root quantisation gives more precision to the low shore. Delta
    # encoding across each row reduces transfer on slowly varying hillsides.
    encoded = np.rint(4 * np.sqrt(np.maximum(0, heights))).clip(0, 255).astype('u1')
    encoded[~area.repeat(12, axis=0).repeat(12, axis=1)] = 0
    encoded[:, 1:] -= encoded[:, :-1]
    (DEST / f"{key}.bin").write_bytes(gzip.compress(encoded.tobytes(), compresslevel=6, mtime=0))
    return key


def main():
    CACHE.mkdir(parents=True, exist_ok=True)
    DEST.mkdir(parents=True, exist_ok=True)
    cells = coastal_cells()
    jobs = []
    for r in range(18):
        for c in range(44):
            area = cells[r*100:r*100+100, c*100:c*100+100]
            if area.any():
                jobs.append((c - 7, 46 - r, area))
    print(len(jobs), "coastal tiles", flush=True)
    with ThreadPoolExecutor(max_workers=4) as pool:
        keys = sorted(k for k in pool.map(tile, jobs) if k)
    if keys != sorted(SOURCES):
        raise ValueError("Check coastal tile coverage against the current shoreline")
    index = ROOT / "frontend/apps/ocean-lab/src/atlas/coastalTiles.json"
    index.write_text(json.dumps(keys, indent=2) + "\n")


if __name__ == "__main__":
    main()
