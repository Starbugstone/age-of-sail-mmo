"""Original 1536² sRGB hide. All the seams live on the backs of the arms and mantle.

The grey-violet wash is broken up with warm stippled chromatophores, curling
marbling and pale ocelli. The same atlas also paints the folded lids, suckers,
fluted ears, keratin and amber eyes. No external files or artist fonts.
"""

import struct
import zlib

import numpy as np

SIZE = 1536
# x, y (from the top), width, height. Each island has an 8-pixel bleed.
PATCHES = {
    "mantle": (0, 0, 1024, 896),
    "arm": (1024, 0, 512, 1536),
    "web": (0, 896, 512, 320),
    "iris": (512, 896, 256, 256),
    "cup": (768, 896, 256, 256),
    "fold": (0, 1216, 1024, 160),
    "beak": (0, 1376, 1024, 160),
}


def uv(part, u, v):
    x, y, w, h = PATCHES[part]
    return (x + 8 + u * (w - 16)) / SIZE, 1 - (y + h - 8 - v * (h - 16)) / SIZE


def colour(s):
    return np.frombuffer(bytes.fromhex(s), dtype=np.uint8).astype(np.float32)


def blend(a, b, t):
    t = np.clip(t, 0, 1)[..., None]
    return a * (1 - t) + b * t


def fade(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def band(x, centre, h):
    return np.exp(-(((x - centre) / h) ** 2))


def cells(x, y, rng):
    # Value noise, smoothly interpolated in pigment space.
    table = rng.standard_normal((192, 192), dtype=np.float32)
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    a = fade(0, 1, x - i)
    b = fade(0, 1, y - j)

    def pick(u, v):
        return table[(j + v) % 192, (i + u) % 192]

    return (pick(0, 0) * (1 - a) + pick(1, 0) * a) * (1 - b) + (pick(0, 1) * (1 - a) + pick(1, 1) * a) * b


def flecks(x, y, rng):
    # A scatter of delimited cells. The occasional large eye-spot has a pale rim.
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    dx, dy, size, brightness = rng.random((4, 256, 256), dtype=np.float32)[:, i % 256, j % 256]
    r = np.hypot(x - i - 0.25 - 0.5 * dx, y - j - 0.25 - 0.5 * dy)
    radius = 0.045 + 0.28 * size**3
    return (fade(radius + 0.073, radius, r) - 1.4 * fade(radius, radius - 0.07, r)) * brightness


def facial_folds(a, y):
    """Metres of relief and pigment masks, from the bridge to the side fins.

    The same continuous folds shape the mesh and guide the brush. Keep the
    corners of the brows and the ends of the gill creases flush with the skin.
    """
    temple = fade(0.015, 0.23, a) * fade(1.46, 1.08, a)
    brow = 5.79 + 1.65 * a + 0.28 * np.sin(2.75 * a)
    dy = y - brow
    mass = temple * band(dy, 0, 0.49 + 0.13 * a)
    lip = temple * band(dy, -0.065, 0.23)
    upper = temple * band(dy, 0.76, 0.19)
    furrow = temple * band(dy, 0.45, 0.16)
    under = temple * band(dy, -0.48, 0.21)
    cheek = fade(2.35, 3.8, y) * fade(5.85, 5.17, y)
    bridge = fade(0.97, 2.38, y) * fade(5.63, 4.87, y)
    x = a - (0.076 + 0.134 * (5.78 - y) + 0.048 * np.maximum(4.91 - y, 0) ** 1.39)
    z = a - (0.045 + 0.085 * (5.42 - y))
    sweep = cheek * band(x, 0, 0.111)
    ridge = bridge * band(z, 0, 0.114)
    line = cheek * band(x, 0.116, 0.039) + bridge * band(z, -0.095, 0.035)
    fans = fade(0.72, 1.02, a) * fade(1.89, 1.27, a)
    gill = 0
    groove = 0
    for j in range(3):
        q = y - (4.72 + 0.73 * (a - 0.72) - 0.51 * j + 0.088 * np.cos(6.25 * a))
        gill += fans * band(q, 0, 0.17) * (1 - 0.13 * j)
        groove += fans * band(q, -0.21, 0.109)
    relief = 0.95 * mass + 0.25 * lip + 0.23 * upper - 0.09 * furrow - 0.08 * under
    relief += 0.49 * sweep + 0.32 * ridge - 0.058 * line + 0.19 * gill - 0.066 * groove
    light = 0.6 * mass + 0.46 * lip + 0.45 * upper + 0.62 * sweep + 0.54 * ridge + 0.62 * gill
    dark = 0.74 * line + 0.81 * groove + 0.84 * furrow + under
    return relief, light, dark


def mantle(u, v, rng):
    x = u * 2 - 1
    w = cells(u * 14, v * 8, rng)
    f = cells(u * 43, v * 24, rng)
    a = abs(x + 0.019 * w + 0.006 * f)
    y = v + 0.011 * f
    # Deep blue shadow in the mantle's undercut, coral over the eyes.
    light = 0.12 + 0.35 * v + 0.26 * (1 - a) + 0.13 * w + 0.07 * f
    light += 0.12 * np.cos(18 * np.pi * a + 3.2 * y + 0.38 * f) + 0.11 * band(v, 0.63, 0.1)
    light -= 0.35 * band(y, 0.579, 0.033)
    light += 0.21 * band(a, 0.236, 0.055) * fade(0.42, 0.52, v)
    col = blend(colour("202336"), colour("ad5843"), light)
    col = blend(col, colour("382338"), 0.48 * fade(0.33, 0.86, a))
    # Blue slashes follow the sweep of the hood. A smaller warm vein rides each.
    vein = np.sin(59 * a + 1.4 * np.sin(y * 12) + 0.52 * w + 7 * y)
    crest = fade(0.47, 0.68, y) * fade(0.997, 0.91, v) * (1 - 0.5 * a)
    col = blend(col, colour("30213a"), crest * fade(0.45, 0.99, vein) * 0.82)
    col = blend(col, colour("e69d61"), crest * band(vein, -0.87, 0.15) * (0.22 + 0.13 * f))
    # Two gold stripes frame the frontal shield and diverge over the paired eyes.
    curve = 0.031 + np.maximum(0, (v - 0.33)) ** 1.25 * 0.54
    col = blend(col, colour("361f2b"), band(a, curve, 0.038) * 0.63)
    col = blend(col, colour("db9058"), band(a, curve, 0.012) * fade(0.23, 0.44, v) * (0.54 + 0.24 * f))
    col = blend(col, colour("321e2d"), band(a, 0.229, 0.127) * band(y, 0.505, 0.11) * 0.85)
    col = blend(col, colour("e4b580"), band(a, 0.013, 0.012) * band(y, 0.51, 0.22) * 0.42)
    _, lit, shadow = facial_folds(abs(x) * np.pi, v * 17.98 - 3.4)
    col = blend(col, colour("cb6c46"), lit * (0.69 + 0.084 * w))
    col = blend(col, colour("f0b976"), lit**2 * (0.22 + 0.12 * f))
    col = blend(col, colour("281d2c"), shadow * (0.71 + 0.11 * w))
    marks = (
        flecks(u * 22 + 0.6 * w, v * 16 + 0.28 * f, rng) * 0.7
        + flecks(u * 78 + 0.5 * f, v * 54 + w, rng) * 0.61
    )
    stipple = 1.25 * flecks(u * 167, v * 110 + 0.31 * w, rng)
    col = blend(col, colour("231828"), np.clip(-1.6 * marks, 0, 1))
    col = blend(col, colour("ffd59c"), np.clip(marks, 0, 0.98))
    # Small amber ocelli in a broken trail above the liner.
    for i in range(7):
        va = 0.65 + 0.024 * i
        c = 0.326 + 0.069 * i
        d = np.hypot((a - c) * 1.03, (y - va) * 1.71)
        r = 0.034 - 0.0025 * i
        col = blend(col, colour("272135"), fade(r + 0.008, r, d))
        col = blend(col, colour("efb769"), band(d, r * 0.76, 0.004) * 0.85)
        col = blend(col, colour("ac583c"), band(d, 0, r * 0.46) * 0.81)
    return col + (12 * stipple + 3 * f)[..., None]


def arm(u, v, rng):
    f = cells(u * 13, v * 31, rng)
    w = cells(u * 28, v * 85, rng)
    a = abs(u - 0.5 + 0.012 * f + 0.004 * w)
    stripe = np.sin(38 * np.pi * v + 5.3 * np.sin(v * 4) + 19 * a + 0.46 * w)
    light = 0.25 + 0.25 * np.sin(7 * a) + 0.17 * stripe + 0.095 * f + 0.12 * w + 0.11 * v
    col = blend(colour("25273d"), colour("ad583c"), light)
    lobe = a + 0.048 * stripe
    col = blend(col, colour("34273b"), fade(0.23, 0.39, lobe) * 0.37)
    col = blend(col, colour("281a2a"), band(a, 0.182, 0.025) * (0.7 + 0.16 * w))
    col = blend(col, colour("f3bb76"), band(a, 0.213, 0.014) * (0.54 + 0.24 * stripe + 0.18 * w))
    col = blend(col, colour("be735a"), fade(0.177, 0.133, a) * (0.84 + 0.18 * f))
    col = blend(col, colour("e8b38a"), band(a, 0.018, 0.019) * (0.61 + 0.2 * w))
    col = blend(col, colour("652f31"), band(a, 0.067, 0.039) * (0.8 + 0.24 * f))
    # The sides of the muscular ridge have opposing slashes.
    marks = flecks(u * 15 + 0.3 * w, v * 41 + 0.6 * f, rng) + flecks(u * 54 + f, v * 141 + 0.74 * w, rng)
    col = blend(col, colour("281627"), -marks * 0.92)
    col = blend(col, colour("f6ca83"), marks * (0.34 + 0.48 * fade(0.15, 0.21, a)))
    return col + (2 * f + 3 * w)[..., None]


def web(u, v, rng):
    f = cells(u * 22, v * 9, rng)
    fan = np.cos(48 * v + 1.2 * u + 0.4 * f)
    col = blend(colour("3c2332"), colour("b25743"), u + 0.16 * f + 0.15 * fan)
    col = blend(col, colour("efb879"), band(fan, 0.94, 0.13) * fade(0.24, 0.65, u) * 0.54)
    col = blend(col, colour("30192a"), fade(0.84, 0.99, u) * 0.74)
    return col


def iris(u, v, rng):
    x, y = u * 2 - 1, v * 2 - 1
    a = np.arctan2(y, x)
    r = np.hypot(x, y)
    ring = 0.19 * np.sin(a * 126) + 0.2 * np.sin(a * 55) + 0.23 * np.sin(a * 75 + r * 6)
    col = blend(colour("9c3d12"), colour("ffe18a"), 0.69 + ring - r * 0.32 - y * 0.37)
    col = blend(col, colour("351111"), fade(0.69, 0.86, r))
    col = blend(col, colour("130e17"), fade(0.91, 0.97, r))
    col = blend(col, colour("fff0a8"), band(r, 0.6, 0.07) * (0.44 + 0.24 * ring))
    # The pupil is an elongated slit with an irregular, slightly concave top edge.
    pupil = np.hypot(x / 0.86, (y + 0.045 * np.cos(x * 5)) / 0.25)
    col = blend(col, colour("100f18"), fade(1, 0.86, pupil))
    col = blend(col, colour("7db9cb"), band(x, -0.34, 0.23) * band(y, 0.33, 0.13) * 0.38)
    col = blend(col, colour("fff9d6"), band(x, -0.33, 0.102) * band(y, 0.27, 0.15))
    col = blend(col, colour("fffcea"), band(x, -0.55, 0.058) * band(y, 0.14, 0.062))
    return col


def cup(u, v, rng):
    x, y = u * 2 - 1, v * 2 - 1
    a = np.arctan2(y, x)
    r = np.hypot(x, y)
    col = blend(colour("301524"), colour("bf7256"), fade(0.22, 0.6, r))
    col = blend(col, colour("ffe8a7"), band(r, 0.76, 0.176) * (0.89 + 0.1 * np.sin(29 * a)))
    return blend(col, colour("7a392f"), fade(0.85, 1, r))


def fold(u, v, rng):
    f = cells(u * 30, v * 6, rng)
    t = np.sin(43 * v + 0.35 * f + 0.42 * np.cos(31 * u))
    col = blend(colour("331d2d"), colour("ce7151"), 0.32 + 0.25 * f + 0.22 * t + 0.23 * np.sin(np.pi * v))
    return blend(col, colour("efb569"), flecks(43 * u + 0.29 * f, 9 * v, rng))


def beak(u, v, rng):
    f = cells(u * 31, v * 6, rng)
    col = blend(
        colour("120e16"), colour("623938"), 0.16 + 0.096 * f + 0.07 * np.cos(65 * v + 0.29 * f) + 0.57 * u
    )
    return blend(col, colour("f5cb91"), fade(0.76, 1, u) * (0.72 + 0.1 * f))


def paint(path):
    rng = np.random.default_rng(81499)
    pixels = np.zeros((SIZE, SIZE, 3), dtype=np.uint8)
    for fn in (mantle, arm, iris, web, cup, fold, beak):
        x, y, w, h = PATCHES[fn.__name__]
        v, u = np.indices((h, w), dtype=np.float32)
        u = np.clip((u - 8) / (w - 16), 0, 1)
        v = np.clip(1 - (v - 8) / (h - 16), 0, 1)
        raw = fn(u, v, rng)
        # Crosshatched short brush marks sit under the last flecks of pigment.
        if fn not in (iris, cup):
            raw += (cells(u * w / 5, v * h / 2, rng) * 4 + cells(u * w / 2, v * h / 4, rng) * 3)[..., None]
        pixels[y : y + h, x : x + w] = np.clip(raw, 0, 255).astype(np.uint8)

    write_png(path, pixels)


def write_png(path, pixels):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    header = struct.pack(">2I5B", pixels.shape[1], pixels.shape[0], 8, 2, 0, 0, 0)
    rows = b"".join(b"\0" + row.tobytes() for row in pixels)
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", header)
        + chunk(b"IDAT", zlib.compress(rows))
        + chunk(b"IEND", b"")
    )


def roughness(path):
    """Half-resolution wet hide. Green is linear roughness in glTF."""
    rng = np.random.default_rng(81483)
    pixels = np.empty((SIZE // 2, SIZE // 2, 3), dtype=np.uint8)
    pixels[:] = (255, 92, 0)
    for name, (x, y, w, h) in PATCHES.items():
        v, u = np.indices((h // 2, w // 2), dtype=np.float32)
        u = np.clip((u - 4) / (w // 2 - 8), 0, 1)
        v = np.clip(1 - (v - 4) / (h // 2 - 8), 0, 1)
        broad = cells(u * w / 57, v * h / 73, rng)
        streaks = cells(u * w / 9, v * h / 18, rng)
        if name == "mantle":
            _, high, low = facial_folds(abs(2 * u - 1) * np.pi, v * 17.98 - 3.4)
            flutes = np.cos(22 * np.pi * u - 1.6 * np.cos(4 * v) + 0.12 * broad)
            r = 0.375 - 0.095 * high + 0.082 * low - 0.068 * flutes * fade(0.53, 0.73, v)
            r -= 0.055 * band(v, 0.635, 0.019)
        elif name == "arm":
            stripe = np.sin(38 * np.pi * v + 5.3 * np.sin(v * 4) + 19 * abs(u - 0.5))
            r = 0.335 - 0.046 * np.cos(12 * np.pi * u + 2.6 * v) + 0.025 * stripe
            r += 0.036 * band(abs(u - 0.5), 0.09, 0.042)
        elif name == "cup":
            radius = np.hypot(u * 2 - 1, v * 2 - 1)
            r = 0.376 - 0.12 * band(radius, 0.765, 0.155) + 0.067 * band(radius, 0, 0.4)
        elif name == "web":
            r = 0.327 - 0.059 * np.cos(48 * v + 1.2 * u)
        elif name == "beak":
            r = 0.265 + 0.037 * np.sin(29 * v + u * 4)
        elif name == "iris":
            r = 0.212
        else:
            r = 0.33 + 0.059 * np.cos(41 * v + 0.4 * broad) - 0.042 * fade(0.67, 1, v)
        r += 0.023 * broad + 0.019 * streaks
        pixels[y // 2 : (y + h) // 2, x // 2 : (x + w) // 2, 1] = np.rint(
            255 * np.clip(r, 0.216, 0.507)
        ).astype(np.uint8)
    write_png(path, pixels)
