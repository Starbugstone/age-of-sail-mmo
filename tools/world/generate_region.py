"""Bake the lab bathymetry, biome masks and chart. Coordinates are metres, row zero is south."""

import argparse
import gzip
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.interpolate import PchipInterpolator, splev, splprep
from skimage.measure import approximate_polygon, find_contours

ROOT = Path(__file__).resolve().parents[2]


def coastal_rings(posts, level):
    """Trace exact cross-sections of the full-resolution mesh, in (row, column) posts."""
    above = posts > level
    sw, se, nw, ne = above[:-1, :-1], above[:-1, 1:], above[1:, :-1], above[1:, 1:]
    width = posts.shape[1]
    heights = posts.ravel()
    points = {}
    neighbours = {}
    for row, col in zip(*np.nonzero((sw != se) | (sw != nw) | (sw != ne))):
        a = row * width + col
        for triangle in ((a, a + 1, a + width + 1), (a, a + width + 1, a + width)):
            crossings = []
            for i, j in zip(triangle, triangle[1:] + triangle[:1]):
                if (heights[i] > level) == (heights[j] > level):
                    continue
                edge = min(i, j), max(i, j)
                if edge not in points:
                    t = (level - heights[i]) / (int(heights[j]) - int(heights[i]))
                    r, c = divmod(i, width)
                    rr, cc = divmod(j, width)
                    points[edge] = (r + t * (rr - r), c + t * (cc - c))
                crossings.append(edge)
            if crossings:
                left, right = crossings
                neighbours.setdefault(left, []).append(right)
                neighbours.setdefault(right, []).append(left)

    while neighbours:
        start = next(iter(neighbours))
        current = start
        previous = None
        ring = []
        while True:
            ring.append(points[current])
            a, b = neighbours.pop(current)  # closed contours have exactly two neighbours
            previous, current = current, b if a == previous else a
            if current == start:
                break
        yield np.array([*ring, ring[0]])


def smooth(lo, hi, value):
    u = np.clip((value - lo) / (hi - lo), 0, 1)
    return u * u * (3 - 2 * u)


def gullies(ground):
    """Split each post's runoff between its downhill neighbours before adding bedding."""
    if np.any(ground[[0, -1], :] > 0) or np.any(ground[:, [0, -1]] > 0):
        raise ValueError("This archipelago must have open water around its boundary")
    surface = ndimage.gaussian_filter(ground, 0.9)
    rows, cols = np.nonzero(ground > 0)
    width = surface.shape[1]
    posts = rows * width + cols
    # Favour the steepest descents without forcing straight channels every 45 degrees.
    neighbours = np.array([(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1)])
    offsets = neighbours[:, 0] * width + neighbours[:, 1]
    drop = surface[rows, cols, None] - surface.ravel()[posts[:, None] + offsets]
    grades = np.maximum(0, drop) / np.hypot(*neighbours.T)
    weights = grades**4
    weights /= np.maximum(1e-12, weights.sum(axis=1, keepdims=True))
    # A single high-to-low pass joins tributaries. Sinks retain their runoff.
    drainage = np.zeros(ground.size)
    drainage[posts] = 1
    for i in np.argsort(-surface[rows, cols]):
        drainage[posts[i] + offsets] += weights[i] * drainage[posts[i]]
    channels = smooth(3.9, 6.4, np.log1p(drainage.reshape(ground.shape)))
    notch = ndimage.gaussian_filter(channels, 1.15) * 18
    valley = ndimage.gaussian_filter(channels, 4.2) * 58
    return (notch + valley) * smooth(15, 85, ground)


def relief(design, x, z, step, d, beach, broad, outcrop, joint, noise, survey):
    """Metres on dry land. Keep every post of any cell touching the sea."""
    dry = survey > 0
    run = ndimage.distance_transform_edt(dry) * step
    edit = smooth(1.5 * step, 48, run)
    for a, b, core, edge in design["survey"]:
        edit *= smooth(core, edge, np.hypot(x - a, z - b))

    # Weathering follows a handful of long limestone folds. Bend the strike
    # gently across neighbouring ridges, well below a single shoulder width.
    drift_x, drift_z, folds = noise(43), noise(51), noise(19)
    inland = np.maximum(0, ndimage.gaussian_filter(d, 3.2))
    # Work in the dry subset only. All expensive operations run at bake time.
    land = np.nonzero(edit > 0)
    x, z, inland, beach, broad, outcrop, joint, drift_x, drift_z, folds = (
        layer[land]
        for layer in (x, z, inland, beach, broad, outcrop, joint, drift_x, drift_z, folds)
    )
    spine = np.zeros_like(x)
    for x0, z0, x1, z1, left, right, levels, *buttresses in design["ridges"]:
        length = np.hypot(x1 - x0, z1 - z0)
        east, north = (x1 - x0) / length, (z1 - z0) / length
        warp = min(1, min(left, right) / 440)
        dx = x - x0 + warp * (64 * drift_x + 16 * folds)
        dz = z - z0 + warp * (88 * drift_z + 20 * broad)
        along = (dx * east + dz * north) / length
        across = dz * east - dx * north
        offset = np.abs(across) / np.where(across > 0, left, right)
        if buttresses:
            # Shift the scarp out over its apron in resistant beds and draw it
            # back at gullies. Leave the divide, opposite slope and foot fixed.
            stations, reach = np.asarray(buttresses).T
            strike = along * length + 5 * outcrop
            shift = PchipInterpolator(stations, reach)(np.clip(strike, stations[0], stations[-1]))
            face = smooth(0.04, 0.30, offset) * (1 - smooth(0.35, 0.78, offset))
            offset -= np.where(across > 0, shift * face / left, 0)
        crest = PchipInterpolator(np.linspace(0, 1, len(levels)), levels)(np.clip(along, 0, 1))
        # One flank drops over an exposed scarp to a talus skirt.
        # The dip slope on the other side runs much farther down to the plain.
        scarp = 0.37 * smooth(0.07, 0.25, offset) + 0.63 * smooth(0, 1, offset)
        dip = smooth(0, 1, offset)
        height = crest * (1 - np.where(across > 0, scarp, dip))
        # Round the saddle where neighbouring spurs join instead of cutting
        # a knife-edge valley along their intersection.
        blend = np.minimum(17, np.minimum(height, spine))
        spine = np.maximum(height, spine) + np.maximum(0, blend - np.abs(height - spine)) ** 2 / 68
    # Lower the last spurs as they meet the beach, leaving room for the coastal bench.
    spine *= smooth(0, 250, inland)
    hills = smooth(0, 390, inland) * (31 + 16 * drift_z + 13 * drift_x + 8 * broad)
    # Wave-cut capes. Scree fans soften the foot and flare towards coves.
    cape = np.zeros_like(x)
    upper = np.zeros_like(x)
    for a, b, w, h, rise, *cap in design["scarps"]:
        radius2 = ((x - a) / w) ** 2 + ((z - b) / h) ** 2
        cape = np.maximum(cape, rise * (1 - smooth(0.08, 1.2, radius2)))
        if cap:
            # A second tilted bed breaks back along joints above the scree.
            fracture = 1 - smooth(0, 0.52, np.abs(outcrop + 0.34 * folds))
            setback = inland - 17 * fracture + 7 * joint + 0.08 * (x - a)
            reach = 1 - smooth(0.08, 2.1, radius2)
            riser = np.clip((setback - 47) / 28, 0, 1)
            upper = np.maximum(upper, cap[0] * reach * riser * (1 - 0.25 * fracture + 0.13 * joint))
    bench = inland + 5 * outcrop + 2 * joint
    toe = smooth(4, 80, bench)
    face = smooth(20, 49 + 12 * folds, bench)
    ledge = smooth(63, 99, bench + 12 * broad)
    skirt = (9 + 5 * folds) * toe + cape * (0.25 * toe + 0.59 * face + 0.16 * ledge) + upper
    skirt *= (1 - beach) * (1 - smooth(145, 540, inland))
    # Leave rolling valley floors between the capes.
    base = np.minimum(inland, 420) * 0.039 + hills + spine + skirt
    base += (
        smooth(8, 117, spine) * (12 * folds + 9 * broad) + smooth(30, 180, inland) * 3.2 * outcrop
    )
    # Resistant blocks on the upper scarps stand proud of transverse joints.
    # A weaker second joint set breaks up the high rim into unequal shoulders.
    cracks = np.abs(folds + 0.21 * outcrop)
    joints = np.abs(broad - 0.14 * outcrop)
    blocks = 18 * smooth(0, 0.46, cracks) + 10 * smooth(0, 0.33, joints) - 17
    base += smooth(78, 195, spine) * blocks
    ground = np.zeros_like(survey)
    ground[land] = base
    base -= gullies(ground)[land]
    # Shallowly dipping beds interrupt exposed slopes with short risers and benches.
    strength = smooth(9, 60, spine + cape) * smooth(-0.58, 0.62, broad + 0.63 * folds)
    phase = ((base + 0.056 * x - 0.095 * z + 6 * folds + 1.8 * outcrop) / 24) % 1
    stair = smooth(0.32, 0.68, phase) - phase
    upland = base + strength * 5.2 * stair + smooth(8, 72, inland) * (2.1 * outcrop + 0.68 * joint)
    result = survey.copy()
    result[land] += edit[land] * (np.maximum(0.3, upland) - survey[land])
    return result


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
    # Preserve the surveyed waterline, town foundations and occupied outcrops.
    # This profile supplies the original heights on the survey mask only.
    bed = np.sin(x * 0.021 + z * 0.009 + outcrop * 1.1)
    apron = 3 + 5 * (outcrop + 1)
    cliff = np.clip((inland - apron) / (33 + 12 * broad), 0, 1)
    cliff = cliff * cliff * (3 - 2 * cliff)
    foot = inland * 0.108 + cliff * (22 + 10 * broad + 6 * outcrop + 2.8 * joint)
    hills = np.maximum.reduce(
        [
            peak * np.exp(-(((x - a) / w) ** 2 + ((z - bz) / h) ** 2))
            for a, bz, peak, w, h in design["surveySummits"]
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
    survey = np.round(np.where(d >= 0, upland * 0.55, water) * 10) / 10
    metres = relief(design, x, z, step, d, beach, broad, outcrop, joint, noise, survey)
    elevation = np.round(metres * 10).astype("<i2")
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

    def contours(level, tolerance=0.045):
        rings = []
        # Move off exact integer samples by 1 mm to avoid degenerate junctions.
        cut = level * 10 + 0.01
        lines = (
            coastal_rings(elevation, cut)
            if level <= 0
            else find_contours(elevation, cut, fully_connected="high")
        )
        for line in lines:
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
        k: v
        for k, v in design.items()
        if k not in ("shores", "beaches", "surveySummits", "survey", "ridges", "scarps", "seed")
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
