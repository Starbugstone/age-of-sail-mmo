"""One original 4 x 4 sheet. All marks are drawn in texel space, including the openings."""

import math
import random
import struct
import zlib
import numpy as np

N = 128
MATERIALS = (
    "lime",
    "ochre",
    "rubble",
    "ashlar",
    "pantile",
    "oldtile",
    "boards",
    "shutters",
    "door",
    "glass",
    "leaves",
    "salt",
    "iron",
    "canvas",
    "boat",
    "shade",
)


def paint(path):
    rng = random.Random(8017)
    pixels = np.zeros((N * 4, N * 4, 3), dtype=np.uint8)
    y, x = np.indices((N, N))
    palette = [
        (227, 209, 171),
        (211, 164, 112),
        (151, 136, 113),
        (189, 171, 140),
        (185, 100, 66),
        (159, 92, 66),
        (148, 116, 82),
        (80, 113, 104),
        (104, 72, 48),
        (43, 65, 68),
        (91, 110, 66),
        (230, 223, 203),
        (66, 61, 52),
        (213, 188, 144),
        (95, 138, 143),
        (55, 48, 42),
    ]

    def noise(scale):
        # Periodic bilinear pigment wash; coarse pools and fine broken-brush marks.
        a = np.array([[rng.uniform(-1, 1) for _ in range(scale)] for _ in range(scale)])
        u, v = x * scale / N, y * scale / N
        i, j = u.astype(int), v.astype(int)
        s, t = u - i, v - j
        return (
            (1 - s) * (1 - t) * a[j, i]
            + s * (1 - t) * a[j, (i + 1) % scale]
            + (1 - s) * t * a[(j + 1) % scale, i]
            + s * t * a[(j + 1) % scale, (i + 1) % scale]
        )

    for k, name in enumerate(MATERIALS):
        wash = 11 * noise(4) + 10 * noise(16) + 5 * noise(64)
        if name in ("lime", "ochre"):
            wash += (
                6 * np.sin((x + noise(10) * 3) / 5) * np.maximum(0, (y / N - 0.6) * 2)
            )
            wash -= 24 * (y / N) ** 5 + 9 * np.exp(-y / 9)
        if name in ("rubble", "ashlar"):
            course = 13 if name == "rubble" else 23
            row = (y + 2.8 * noise(8)) / course
            joint = (x + 2 * noise(10) + 17 * np.floor(row)) % (
                32 if name == "rubble" else 54
            )
            seam = (row % 1 < 0.12) | (joint < 2)
            wash += (
                11 * noise(7) - 30 * seam + 12 * ((row % 1 > 0.12) & (row % 1 < 0.21))
            )
        if name in ("pantile", "oldtile"):
            row = (y + 1.8 * noise(6)) / 18
            rib = ((x + 1.7 * noise(5)) % 10) / 10
            wash += (
                23 * np.sin(2 * math.pi * rib)
                - 28 * (row % 1 < 0.15)
                + 12 * (row % 1 > 0.87)
            )
        if name in ("boards", "shutters", "door", "boat"):
            across, along = (x, y) if name == "door" else (y, x)
            plank = (across + 0.8 * np.sin(along / 18)) % 15
            wash += (
                7 * np.sin(0.8 * across + 2 * np.sin(along / 12))
                - 36 * (plank < 1.6)
                + 12 * ((plank >= 1.6) & (plank < 3))
            )
            if name == "door":
                wash -= 25 * ((y % 86 < 6) | (x < 5) | (x > N - 6))
            if name == "shutters":
                wash -= 14 * ((x < 7) | (x > N - 8) | (y < 7) | (y > N - 8))
            if name == "boat":
                wash += 51 * (((y > 18) & (y < 25)) | ((y > 38) & (y < 42)))
        if name == "glass":
            wash += (N - y) * 0.17 - 27 * ((abs(x - N / 2) < 4) | (abs(y - N / 2) < 4))
        if name == "leaves":
            wash += 13 * noise(32) + 13 * np.maximum(
                0, np.sin(x * 0.45 + y * 0.29 + 5 * noise(8))
            )
        if name == "salt":
            wash += 8 * noise(32) - 22 * (y / N) ** 2
        if name == "canvas":
            wash -= 30 * ((x // 19) % 2)
        rgb = np.clip(np.array(palette[k]) + wash[:, :, None], 0, 255).astype(np.uint8)
        pixels[(k // 4) * N : (k // 4 + 1) * N, (k % 4) * N : (k % 4 + 1) * N] = rgb

    def chunk(tag, data):
        return (
            struct.pack(">I", len(data))
            + tag
            + data
            + struct.pack(">I", zlib.crc32(tag + data))
        )

    scan = b"".join(b"\0" + row.tobytes() for row in pixels)
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", 4 * N, 4 * N, 8, 2, 0, 0, 0))
        + chunk(b"IDAT", zlib.compress(scan, 9))
        + chunk(b"IEND", b"")
    )
