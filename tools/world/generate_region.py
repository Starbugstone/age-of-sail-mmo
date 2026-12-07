"""Bake the lab bathymetry, biome masks and chart. Coordinates are metres, row zero is south."""

import argparse
import gzip
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.interpolate import splprep, splev
from skimage.measure import approximate_polygon, find_contours

ROOT = Path(__file__).resolve().parents[2]


def generate(folder):
    design = json.loads((folder / "design.json").read_text())
    b = design["bounds"]
    cells = design["cellsPerChunk"]
    step = design["chunkSize"] / cells
    width = round((b["maxX"] - b["minX"]) / step) + 1
    height = round((b["maxZ"] - b["minZ"]) / step) + 1
    iz, ix = np.indices((height, width))
    x, z = b["minX"] + ix * step, b["minZ"] + iz * step
    rng = np.random.default_rng(design["seed"])

    def noise(period):
        lattice = rng.uniform(-1, 1, (int(height / period + 5), int(width / period + 5)))
        return ndimage.map_coordinates(lattice, [iz / period + 1, ix / period + 1], order=3)

    mask = Image.new("L", (width, height))
    draw = ImageDraw.Draw(mask)
    for outline in design["shores"]:
        points = np.array(outline + outline[:1]).T
        curve, _ = splprep(points, s=0, per=True)
        px, pz = splev(np.linspace(0, 1, len(outline) * 32), curve)
        draw.polygon(list(zip((px - b["minX"]) / step, (pz - b["minZ"]) / step)), fill=1)
    land = np.asarray(mask, dtype=bool)
    distance = (ndimage.distance_transform_edt(land) - ndimage.distance_transform_edt(~land)) * step
    broad, outcrop, joint = noise(22), noise(6), noise(2.2)
    d = ndimage.gaussian_filter(distance, 1.3) + 18 * outcrop + 8 * joint
    beach = np.maximum.reduce(
        [np.exp(-(((x - a) / w) ** 2 + ((z - bz) / h) ** 2)) for a, bz, w, h in design["beaches"]]
    )
    beach = np.clip(beach * 1.6 - 0.11, 0, 1)
    inland = np.maximum(0, d)
    # Wave-cut bench, tilted beds and broken escarpment above it. At a cove the scarp
    # recedes and turns into a gently inclined strand with a dry dune shelf behind.
    bed = np.sin(x * 0.021 + z * 0.009 + outcrop * 1.1)
    apron = 3 + 5 * (outcrop + 1)
    cliff = np.clip((inland - apron) / (33 + 12 * broad), 0, 1)
    cliff = cliff * cliff * (3 - 2 * cliff)
    foot = inland * 0.108 + cliff * (22 + 10 * broad + 6 * outcrop + 2.8 * joint)
    hills = np.maximum.reduce(
        [
            peak * np.exp(-(((x - a) / w) ** 2 + ((z - bz) / h) ** 2))
            for a, bz, peak, w, h in design["summits"]
        ]
    )
    ridges = 1 - np.abs(noise(13))
    mountain = hills * (0.78 + 0.19 * ridges + 0.14 * broad + 0.05 * outcrop)
    ramp = np.clip(inland / 115, 0, 1)
    foothills = (
        (mountain + 11 * broad + 5 * outcrop + 3 * bed + 2.8 * joint) * ramp * ramp * (3 - 2 * ramp)
    )
    upland = (
        foot * (1 - beach)
        + beach * (inland * 0.072 + cliff * 2.7)
        + foothills * (1 - beach * np.exp(-inland / 160))
    )
    # Submerged rock platforms shelve off the capes. Deep water remains compact on disk.
    water = np.maximum(-80, d * (0.16 + 0.045 * outcrop - 0.083 * beach))
    elevation = np.round(np.where(d >= 0, upland * 0.55, water) * 10).astype("<i2")
    scrub = np.clip(0.46 + 0.25 * broad + 0.25 * outcrop + 0.10 * joint, 0, 1)
    biome = (np.round(beach * 15).astype("u1") << 4) | np.round(scrub * 15).astype("u1")
    payload = bytearray()
    for row in range((height - 1) // cells):
        for col in range((width - 1) // cells):
            tile = np.s_[
                row * cells : row * cells + cells + 1, col * cells : col * cells + cells + 1
            ]
            payload += elevation[tile].tobytes() + biome[tile].tobytes()
    (folder / "tiles.bin").write_bytes(gzip.compress(bytes(payload), compresslevel=9, mtime=0))

    # March finer cells near the waterline: a straight chord across an entire saddle
    # cell can miss the bilinear sounding even when both endpoints are exact.
    refinement = 3
    near_shore = ndimage.affine_transform(
        elevation.astype("f4"),
        np.eye(2) / refinement,
        output_shape=((height - 1) * refinement + 1, (width - 1) * refinement + 1),
        order=1,
        prefilter=False,
    )

    def contours(level, tolerance=0.045):
        rings = []
        # Move off exact integer samples by 1 mm to avoid degenerate junctions.
        coastal = level <= 0
        for line in find_contours(
            near_shore if coastal else elevation, level * 10 + 0.01, fully_connected="high"
        ):
            if coastal:
                line /= refinement
            if len(line) < 4:
                continue
            if not np.allclose(line[0], line[-1]):
                raise ValueError("This archipelago must have open water around its boundary")
            reduced = approximate_polygon(line, tolerance=tolerance)
            if len(reduced) < 4:
                continue
            rings.append(
                [
                    {"x": round(b["minX"] + p[1] * step, 2), "z": round(b["minZ"] + p[0] * step, 2)}
                    for p in reduced[:-1]
                ]
            )
        return rings

    manifest = {
        k: v for k, v in design.items() if k not in ("shores", "beaches", "summits", "seed")
    }
    manifest.update({"version": 1, "tiles": "tiles.bin", "chart": "chart.json"})
    (folder / "manifest.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    chart = {
        "coastlines": contours(0),
        "shallows": contours(-3),
        "relief": [{"elevationM": h, "rings": contours(h, 1.35)} for h in (30, 85, 180, 320, 480)],
    }
    (folder / "chart.json").write_text(json.dumps(chart, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("region", nargs="?", default="lab-region")
    generate(ROOT / "shared/data/world" / parser.parse_args().region)
