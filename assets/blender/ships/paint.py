"""Seeded brush fields, board-end shadow, caulk and edge rub, in sRGB atlas space.

Run alone with a Python that has NumPy to repaint only the two atlases:
python paint.py <directory>. Bytes are stable for one Python, NumPy and zlib build.
"""

import struct
import sys
import zlib
from math import pi
from pathlib import Path
import numpy as np


# Four plank courses share the band the single oak board used to fill. Hull strakes pick a
# course for each run; spars and fittings keep "oak". Neighbours are close in tone so the
# small mip levels blend them quietly. frontend/packages/ships/src/wetTimber.ts counts them.
COURSES = ("tide", "strake", "plank", "oak")
REGIONS = {
    **{name: (0, i / 32, 1, (i + 1) / 32) for i, name in enumerate(COURSES)},
    "deck": (0, 0.125, 1, 0.1875),
    "spar": (0, 0.1875, 1, 0.25),
    "pitch": (0, 0.25, 0.21875, 0.375),
    "blue": (0.25, 0.25, 0.5, 0.375),
    "gilt": (0.5, 0.25, 0.75, 0.375),
    "cord": (0.75, 0.25, 1, 0.375),
    "ensign": (0, 0.375, 0.5, 0.5),
    "bale": (0.5, 0.375, 0.75, 0.5),
    "umber": (0.75, 0.375, 1, 0.5),
    "linen": (0, 0.5, 1, 1),
    "iron": (0.21875, 0.25, 0.25, 0.375),
}

# Boards across each swatch, the first butt along it, the sRGB ground and how far single
# boards stray from it. The deck is scrubbed pale pine, two boards to a lane. Masts, gaffs
# and deck furniture keep the warm pine the whole band used to hold.
TIMBER = {
    "tide": dict(boards=1, butt=0.155, ground=(112, 84, 60), stray=8),
    "strake": dict(boards=1, butt=0.095, ground=(127, 86, 57), stray=14),
    "plank": dict(boards=1, butt=0.215, ground=(121, 88, 63), stray=14),
    "oak": dict(boards=1, butt=0.035, ground=(131, 85, 54), stray=4),
    "deck": dict(boards=2, butt=0.095, ground=(167, 153, 128), stray=7),
    "spar": dict(boards=1, butt=0.095, ground=(161, 126, 87), stray=4),
}


def save_png(path, rgb):
    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    # Sub filter compresses long brush strokes well.
    delta = rgb.copy()
    delta[:, 1:] -= rgb[:, :-1]
    raw = b"".join(b"\1" + row.tobytes() for row in delta[::-1])
    h, w, _ = rgb.shape
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6 if rgb.shape[2] == 4 else 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(raw, 9))
        + chunk(b"IEND", b"")
    )


def brush(rng, u, v, nx, ny):
    noise = rng.uniform(-1, 1, (ny + 1, nx + 1))
    x, y = u * nx, v * ny
    i, j = x.astype(int), y.astype(int)
    a, b = x - i, y - j
    a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
    return ((1 - a) * noise[j, i] + a * noise[j, i + 1]) * (1 - b) + (
        (1 - a) * noise[j + 1, i] + a * noise[j + 1, i + 1]
    ) * b


def timber(rng, name, u, v):
    """Board courses with staggered butts, treenails, caulk and a tone for each board."""
    spec = TIMBER[name]
    lanes = spec["boards"]
    rows = v.shape[0] // lanes
    lane = np.minimum((v * lanes).astype(int), lanes - 1)
    across = v * lanes - lane
    cloud = brush(rng, u, v, 9, max(2, rows // 14))
    stroke = brush(rng, u, v, 28, max(3, rows // 3))
    grain = brush(rng, u, v, 70, rows // 2)
    streak = brush(rng, u, v, 8, v.shape[0] - 4)
    grain_y = across + 0.043 * cloud + 0.017 * np.sin(10 * u + 3 * v)
    value = 5 * cloud + 3 * grain + 13 * streak + 10 * stroke + 5 * np.sin(grain_y * rows * 1.37)

    # Every board between two butts was cut from its own tree and has weathered on its own.
    butts = np.sort(
        (spec["butt"] + 0.125 * np.arange(lanes)[:, None] + 0.25 * np.arange(4) + 0.012 * rng.random((lanes, 4))) % 1
    )
    board = (u[:, :, None] >= butts[lane]).sum(axis=-1)
    tone = rng.uniform(-1, 1, (lanes, 5))[lane, board]
    warmth = rng.uniform(-1, 1, (lanes, 5))[lane, board]
    value += spec["stray"] * tone
    tint = warmth[:, :, None] * np.array([0.5, 0.05, -0.4]) * spec["stray"]
    joint = np.abs(u[:, :, None] - butts[lane]).min(axis=-1)
    value -= 39 * np.exp(-((joint / 0.0026) ** 2))
    for at in (0.23, 0.78):
        value -= 45 * np.exp(-(((joint - 0.006) / 0.0025) ** 2) - ((across - at) / 0.035) ** 2)
    for k, (x, y) in enumerate(rng.uniform((0.05, 0.3), (0.95, 0.7), (3 * lanes, 2))):
        y = (k % lanes + y) / lanes
        ring = np.sqrt(((u - x) * 20) ** 2 + ((v - y) * 4.3 * lanes) ** 2)
        value += np.exp(-2 * ring**2) * (14 * np.sin(23 * ring) - 13)

    seam = np.minimum(across, 1 - across)
    occlusion = 1 - 0.26 * np.exp(-seam * 42)
    rough = 0.70
    if name == "deck":
        # Pitch in both seams, holystoned crowns, grey weather and a few old spills.
        value -= 50 * np.exp(-((seam / 0.034) ** 2))
        value += 5 * np.exp(-(((across - 0.5) / 0.3) ** 2))
        weather = np.clip(0.5 + 0.9 * cloud + 0.4 * stroke, 0, 1)
        tint += weather[:, :, None] * np.array([-6.0, -1.0, 5.0])
        spill = brush(rng, u, v, 6, 3)
        value -= 13 * np.clip((spill - 0.42) * 3.5, 0, 1)
        rough = 0.80
    else:
        # Caulk and a rubbed lip still read across filtered plank seams.
        value -= 32 * np.exp(-((across - 0.96) / 0.061) ** 2)
        value += 22 * np.exp(-(((across - 0.065) / 0.047) ** 2))
        worn = np.clip((stroke + 0.55 * cloud - 0.38) * 2.4, 0, 1)
        tint += worn[:, :, None] * np.array([9.0, 10.0, 11.0])
    if name == "tide":
        # Rust and tar run down from the fastenings, weed greys the grain, salt dries pale.
        runs = brush(rng, u, v, 170, 2)
        value -= 15 * np.clip(runs - 0.15, 0, 1) * (1.15 - across)
        weed = np.clip(0.5 + 0.8 * brush(rng, u, v, 40, 4) - 0.9 * across, 0, 1)
        tint += weed[:, :, None] * np.array([-17.0, -4.0, -6.0])
        salt = np.clip((brush(rng, u, v, 90, 6) - 0.5) * 3, 0, 1)
        tint += salt[:, :, None] * np.array([16.0, 19.0, 20.0])
    return np.array(spec["ground"], dtype=float) + tint + value[:, :, None], occlusion, rough + 0.055 * stroke


def paint(directory):
    rng = np.random.default_rng(1816)
    # The single oak board and the deck used to draw first from this stream. They have their
    # own generators now, so pass over their share and leave every other swatch as it was.
    rng.bit_generator.advance(13800)
    size = 1024
    atlas = np.zeros((size, size, 3), dtype=np.uint8)
    orm = np.zeros((size, size, 4), dtype=np.uint8)
    for index, (name, (x0, y0, x1, y1)) in enumerate(REGIONS.items()):
        area = np.s_[int(size * y0) : int(size * y1), int(size * x0) : int(size * x1)]
        h, w, _ = atlas[area].shape
        v, u = np.mgrid[:h, :w]
        u, v = (u + 0.5) / w, (v + 0.5) / h
        if name in TIMBER:
            color, occlusion, rough = timber(np.random.default_rng([1816, index]), name, u, v)
            atlas[area] = np.clip(color * occlusion[:, :, None], 0, 255)
            orm[area][:, :, :3] = np.stack([occlusion, np.clip(rough, 0, 1), np.zeros_like(u)], axis=-1) * 255
            continue
        cloud = brush(rng, u, v, 9, 7)
        stroke = brush(rng, u, v, 28, 38)
        grain = brush(rng, u, v, 70, 65)
        edge = np.minimum.reduce([u, 1 - u, v, 1 - v])
        occlusion = np.ones_like(u)
        rough, metal = 0.83, 0.0
        colors = {
            "pitch": (56, 48, 42),
            "iron": (76, 80, 78),
            "gilt": (198, 151, 72),
            "cord": (133, 111, 82),
            "blue": (59, 81, 91),
            "bale": (176, 151, 113),
            "umber": (138, 83, 56),
            "ensign": (35, 68, 106),
            "linen": (217, 198, 161),
        }
        base = np.broadcast_to(colors[name], (h, w, 3)).copy().astype(float)
        value = 5 * cloud + 3 * grain
        if name in ("pitch", "blue", "gilt", "umber"):
            # A single board course. Hull UVs follow the strake sheer, deck UVs its camber.
            grain_y = v + 0.043 * cloud + 0.017 * np.sin(10 * u + 3 * v)
            value += 13 * brush(rng, u, v, 8, 110) + 10 * stroke + 5 * np.sin(grain_y * 175)
            for x, y in ((0.17, 0.37), (0.71, 0.68), (0.91, 0.16)):
                ring = np.sqrt(((u - x) * 20) ** 2 + ((v - y) * 4.3) ** 2)
                value += np.exp(-2 * ring**2) * (14 * np.sin(23 * ring) - 13)
            for n in range(4):
                joint = abs(u - (0.095 + 0.25 * n + 0.012 * rng.random()))
                value -= 39 * np.exp(-((joint / 0.0026) ** 2))
                for vy in (0.23, 0.78):
                    peg = ((joint - 0.006) / 0.0025) ** 2 + ((v - vy) / 0.035) ** 2
                    value -= 45 * np.exp(-peg)
            # Caulk and a rubbed lip still read across filtered plank seams.
            value -= 32 * np.exp(-((v - 0.96) / 0.061) ** 2)
            value += 22 * np.exp(-(((v - 0.065) / 0.047) ** 2))
            occlusion -= 0.26 * np.exp(-np.minimum(v, 1 - v) * 42)
            if name == "blue":
                wear = np.clip((stroke + 0.55 * cloud - 0.46) * 2.8, 0, 1)
                base += wear[:, :, None] * np.array([37, 15, -9])
            rough = 0.46 if name == "gilt" else 0.70
            metal = 0.43 if name == "gilt" else 0
        elif name == "iron":
            # Dull forged faces, worn edges and islands of scale in the hammer marks.
            value += 9 * stroke - 18 * np.maximum(0, cloud) + 15 * np.exp(-edge * 16)
            rough, metal = 0.58, 0.62
        elif name == "linen":
            panel = np.floor(12 * u)
            base += (np.sin(panel * 3.71) * 3.0)[:, :, None]
            seam = abs((12 * u + 0.5) % 1 - 0.5)
            patch = ((u > 0.333) & (u < 0.421) & (v > 0.34) & (v < 0.53)) | (
                (u > 0.742) & (u < 0.836) & (v > 0.60) & (v < 0.77)
            )
            value += (
                11 * cloud
                + 5 * stroke
                + 2.8 * np.sin(2 * pi * u * w / 3.4)
                + 2 * np.sin(2 * pi * v * h / 3.1)
            )
            value -= 20 * np.exp(-seam * 28) + 17 * np.exp(-edge * 39) + 9 * patch
            value += 7 * np.exp(-abs(seam - 0.055) * 30)
            value -= 12 * np.exp(-abs(v - 0.35) * 200) + 8 * np.exp(-abs(v - 0.69) * 210)
            # Dirt accumulates in the hems and the lower corners of the individual panels.
            value -= 13 * np.exp(-v * 8) * (1 + 0.5 * stroke)
            distance = np.minimum(u, 1 - u)
            fan = np.sin(5.5 * np.arctan2(v + 0.018, distance + 0.01) + 32 * distance - 4.5 * v)
            value += 13 * fan * np.exp(-2.2 * v - 2 * distance)
            value -= 14 * (v < (0.21 - 1.6 * distance))
            # Stitched reef band and pairs of hanging reef nettles.
            nettle = (u * 12 + 0.17 * v) % 1
            value -= 25 * np.exp(-(((nettle - 0.49) / 0.023) ** 2)) * ((v > 0.29) & (v < 0.35))
            value -= 19 * np.exp(-(((nettle - 0.56) / 0.025) ** 2)) * ((v > 0.30) & (v < 0.35))
            value -= 12 * np.exp(-abs(v - 0.96) * 280)
            occlusion -= 0.1 * np.exp(-seam * 35)
        elif name == "ensign":
            # Compass-flower with four long and four short rays, flanked by two salt stars.
            for cx, cy, radius in ((0.41, 0.51, 0.37), (0.19, 0.51, 0.075), (0.64, 0.51, 0.075)):
                dx, dy = (u - cx) * 2.2, v - cy
                a = np.arctan2(dy, dx)
                idx = np.floor((a + 2 * pi) / (pi / 8)).astype(int)
                radii = [
                    radius if i % 4 == 0 else 0.7 * radius if i % 2 == 0 else 0.26 * radius for i in range(16)
                ]
                r0, r1 = np.take(radii, idx % 16), np.take(radii, (idx + 1) % 16)
                t = (a + 2 * pi) % (pi / 8)
                limit = r0 * r1 * np.sin(pi / 8) / (r1 * np.sin(pi / 8 - t) + r0 * np.sin(t))
                base[np.hypot(dx, dy) < limit] = [231, 185, 93]
            base[abs(u - 0.038) < 0.007] = (221, 177, 95)
            value += 8 * stroke + 3 * np.sin(v * h * 2)
        elif name == "cord":
            value += 18 * np.sin((u * 34 + v * 1.6) * 2 * pi)
        else:
            value += 12 * stroke + 4 * np.sin(v * 210) * np.sin(u * 250)
        atlas[area] = np.clip((base + value[:, :, None]) * occlusion[:, :, None], 0, 255)
        orm[area][:, :, :3] = (
            np.stack([occlusion, np.clip(rough + 0.055 * stroke, 0, 1), np.full_like(u, metal)], axis=-1)
            * 255
        )
        if name == "linen":
            orm[area][:, :, 3] = (
                np.clip(0.77 - 0.27 * np.exp(-seam * 22) - 0.22 * patch + 0.06 * cloud, 0, 1) * 255
            )
    save_png(directory / "shipwright.png", atlas)
    save_png(directory / "surfaces.png", orm[::4, ::4])


if __name__ == "__main__":
    paint(Path(sys.argv[1]))
