"""Original 1536² sRGB hide. All the seams live on the backs of the arms and mantle.

The indigo wash is broken up with oxblood and umber chromatophores, curling
marbling and pale scars. The same atlas also paints the folded lids, suckers,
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


def papillae(x, y, rng):
    """Low, rounded folds in the skin that interrupt reflected highlights."""
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    dx, dy, size = rng.random((3, 192, 192), dtype=np.float32)[:, i % 192, j % 192]
    r = np.hypot(x - i - 0.32 - 0.36 * dx, y - j - 0.35 - 0.3 * dy)
    return fade(0.145 + 0.185 * size, 0, r) * size


def facial_folds(a, y):
    """Metres of relief and pigment masks, from the bridge to the side fins.

    The same continuous folds shape the mesh and guide the brush. Keep the
    corners of the brows and the ends of the gill creases flush with the skin.
    """
    temple = fade(0.015, 0.23, a) * fade(1.46, 1.08, a)
    brow = 5.79 + 1.65 * a + 0.28 * np.sin(2.75 * a)
    dy = y - brow
    mass = temple * band(dy, 0, 0.57 + 0.13 * a)
    lip = temple * band(dy, -0.065, 0.26)
    upper = temple * band(dy, 0.76, 0.24)
    furrow = temple * band(dy, 0.45, 0.16)
    under = temple * band(dy, -0.48, 0.21)
    # A swept point above each eye, continuous with the brow even at its tip.
    peak = band(a, 1.03 + 0.12 * dy, 0.186) * band(dy, 0.22, 0.46)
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
    relief = 0.86 * mass + 0.3 * lip + 0.31 * upper - 0.09 * furrow - 0.08 * under + 1.15 * peak
    relief += 0.52 * sweep + 0.36 * ridge - 0.058 * line + 0.24 * gill - 0.076 * groove
    light = 0.56 * mass + 0.51 * lip + 0.45 * upper + 0.62 * sweep + 0.54 * ridge + 0.62 * gill + 0.34 * peak
    dark = 0.74 * line + 0.81 * groove + 0.84 * furrow + under
    return relief, light, dark


def hood_folds(a, y):
    """Fan out from the bridge and temples, then gather behind the crown.

    Both the pigment and the relief use the same meridians. The ridges grow
    from the skin and disappear before the seam on the back of the mantle.
    """
    t = fade(6.3, 14.6, y)
    fan = a * (1 - 0.13 * np.sin(t * np.pi)) + 0.13 * np.sin(5.3 * t + 0.7 * a) * fade(0, 0.56, a)
    edge = fade(6.15 + 1.5 * np.minimum(a, 1.4), 9.6, y) * fade(14.55, 13.15, y) * fade(3.12, 2.35, a)
    high = band(fan, 0, 0.14) * 1.2 + band(fan, 0.46, 0.135) + band(fan, 0.91, 0.16)
    high += 0.87 * band(fan, 1.39, 0.19) + 0.63 * band(fan, 2.04, 0.24)
    low = band(fan, 0.235, 0.081) + band(fan, 0.65, 0.092) + band(fan, 1.12, 0.08)
    return edge * high, edge * low


def mottling(col, x, y, rng, strength):
    """Broken patches of pigment at three scales, with a pale stippled edge."""
    coarse = cells(x, y, rng)
    freckles = cells(2.7 * x + coarse, 2.4 * y, rng)
    grit = cells(6.7 * x, 6.7 * y + 0.6 * freckles, rng)
    patch = coarse + 0.52 * freckles + 0.3 * grit
    col = blend(col, colour("29152b"), fade(-0.49, -1.65, patch) * strength)
    col = blend(col, colour("cfa088"), fade(0.84, 1.57, patch) * strength * (0.73 + 0.23 * grit))
    return blend(col, colour("d6bd9b"), band(patch, 0.87, 0.19) * (0.36 + 0.24 * freckles) * strength)


def mantle(u, v, rng):
    x = u * 2 - 1
    w = cells(u * 14, v * 8, rng)
    f = cells(u * 43, v * 24, rng)
    a = abs(x + 0.019 * w + 0.006 * f)
    y = v + 0.011 * f
    azimuth, height = abs(x) * np.pi, v * 17.98 - 3.4
    high, low = hood_folds(azimuth, height)
    _, lit, shadow = facial_folds(azimuth, height)
    # Big value groups hold up from the helm. Keep the eyes in a dark mask.
    light = 0.43 + 0.24 * v - 0.22 * a + 0.14 * w + 0.11 * f
    light += 0.12 * high - 0.13 * low + 0.09 * np.cos(32 * a - 7 * y)
    col = blend(colour("151d30"), colour("a04029"), light)
    col = blend(col, colour("161932"), low * 0.46 + fade(0.52, 0.94, a) * 0.45)
    col = blend(col, colour("b8653f"), high**2 * (0.25 + 0.16 * f))
    mask = band(a, 0.204, 0.17) * band(y, 0.486 + a * 0.116, 0.104)
    col = blend(col, colour("1b1125"), mask * 1.27)
    col = blend(col, colour("a4452f"), lit * (0.78 + 0.12 * w))
    col = blend(col, colour("c99a78"), lit**2 * (0.43 + 0.16 * f))
    col = blend(col, colour("160f23"), shadow * (0.79 + 0.11 * w))
    col = mottling(col, u * 51 + w, v * 24 + 0.33 * f, rng, 0.62 - 0.48 * mask)
    # The pale lashes at the temples recede behind the fins.
    sweep = y - 0.525 - 0.4 * a + 0.009 * w
    fringe = band(sweep, 0, 0.039) * fade(0.31, 0.48, a) * fade(0.89, 0.63, a)
    col = blend(col, colour("132036"), fringe * 0.71)
    lashes = np.cos(112 * a - 34 * y + 0.67 * w + 0.44 * f)
    col = blend(col, colour("c39878"), fringe * fade(0.31, 0.96, lashes) * (0.78 + 0.09 * f))
    # A healed three-pronged scrape on just one side of the crown.
    for i in range(3):
        run = v - 0.691 + 0.018 * i
        path = x + 0.231 - 0.024 * i - 0.67 * run + 0.29 * run**2 + 0.004 * f
        thin = band(run, 0.028, 0.115 - 0.016 * i)
        col = blend(col, colour("421d28"), band(path, -0.003, 0.009) * thin)
        col = blend(col, colour("ffcb8f"), band(path, 0.002, 0.0047) * thin * (0.91 + 0.14 * w))
    return col


def arm(u, v, rng):
    f = cells(u * 13, v * 31, rng)
    w = cells(u * 28, v * 85, rng)
    a = abs(u - 0.5 + 0.014 * f + 0.006 * w)
    # Broad, interrupted saddles wrap over the arm. Keep a dark break between
    # the warm upper web and the ivory cups as the limb rolls over.
    stripe = np.sin(21 * np.pi * v + 4.7 * np.sin(v * 6) + 14 * a + f + 0.42 * w)
    light = 0.5 + 0.19 * stripe + 0.12 * f + 0.1 * w + 0.13 * v
    col = blend(colour("231a2f"), colour("9b412c"), light)
    col = blend(col, colour("162239"), fade(0.3, 0.93, stripe + 0.37 * w) * band(a, 0.4, 0.108) * 0.92)
    col = blend(col, colour("b7603d"), band(a, 0.35, 0.056) * (0.37 - 0.19 * stripe))
    col = blend(col, colour("211127"), band(a, 0.178, 0.044) * (0.92 + 0.15 * w))
    col = blend(col, colour("d09a63"), band(a, 0.234, 0.026) * (0.74 + 0.26 * stripe + 0.19 * w))
    col = blend(col, colour("b9745a"), fade(0.156, 0.113, a) * (0.96 + 0.13 * f))
    col = blend(col, colour("d3b394"), band(a, 0.012, 0.024) * (0.74 + 0.13 * w))
    col = blend(col, colour("60212d"), band(a, 0.067, 0.042) * (0.87 + 0.24 * f))
    return mottling(col, u * 21 + 0.29 * w, v * 61 + 0.76 * f, rng, 0.23 + 0.49 * fade(0.15, 0.29, a))


def web(u, v, rng):
    f = cells(u * 8, v * 19, rng)
    fan = np.cos(70 * v + 5.3 * u + 1.1 * np.sin(v * 12) + 0.36 * f)
    col = blend(colour("2f152a"), colour("ab5236"), 0.19 + 0.64 * u + 0.14 * f + 0.15 * fan)
    col = blend(col, colour("c7986f"), band(fan, 0.98, 0.16) * fade(0.25, 0.72, u) * 0.51)
    col = blend(col, colour("29152c"), fade(0.72, 0.89, u + 0.026 * f + 0.023 * fan) * 0.9)
    col = mottling(col, u * 16, v * 21 + 0.32 * f, rng, 0.39)
    col = blend(col, colour("b57a60"), fade(0.968, 1, u) * 0.84)
    return col


def iris(u, v, rng):
    x, y = u * 2 - 1, v * 2 - 1
    a = np.arctan2(y, x)
    r = np.hypot(x, y)
    ring = 0.17 * np.sin(a * 105) + 0.14 * np.sin(a * 35 + 8 * r) + 0.17 * np.sin(a * 57 + 3 * r)
    col = blend(colour("ab2704"), colour("ffbf16"), 1.06 + ring - 0.87 * r - 0.38 * y)
    col = blend(col, colour("fff792"), band(r, 0.49, 0.186) * (0.66 + ring - y * 0.37))
    col = blend(col, colour("2d0b16"), fade(0.54, 0.74, y) + fade(0.69, 0.81, r))
    # A scalloped slit set under the lid and a broken reflection of sky.
    pupil = np.hypot(x / 0.81, (y + 0.064 * np.cos(x * 8)) / (0.29 - 0.12 * abs(x)))
    col = blend(col, colour("ffdc4c"), band(pupil, 1.07, 0.11))
    col = blend(col, colour("080815"), fade(1, 0.9, pupil))
    col = blend(col, colour("87bec9"), band(x, -0.31, 0.34) * band(y, 0.22, 0.115) * 0.52)
    col = blend(col, colour("fff9d6"), band(x, -0.33, 0.116) * band(y, 0.18, 0.12))
    col = blend(col, colour("fffcea"), band(x, -0.52, 0.058) * band(y, 0.095, 0.058))
    return col


def cup(u, v, rng):
    x, y = u * 2 - 1, v * 2 - 1
    a = np.arctan2(y, x)
    r = np.hypot(x, y)
    grain = np.sin(28 * a + 4 * r) + 0.41 * np.sin(57 * a - 5 * r)
    col = blend(colour("411623"), colour("bf6750"), fade(0.09, 0.61, r) + 0.09 * grain)
    col = blend(col, colour("ffe1b7"), band(r, 0.75, 0.212) * (0.92 + 0.085 * grain))
    col = blend(col, colour("fff5d5"), band(r, 0.71, 0.033) * 0.79)
    return blend(col, colour("792435"), fade(0.83, 1, r))


def fold(u, v, rng):
    f = cells(u * 30, v * 6, rng)
    t = np.sin(43 * v + 0.35 * f + 0.42 * np.cos(31 * u))
    col = blend(colour("1a1021"), colour("8a3324"), 0.21 + 0.19 * f + 0.17 * t + 0.39 * np.sin(np.pi * v))
    return blend(col, colour("ad7760"), band(v, 0.36, 0.099) * (0.24 + 0.21 * f))


def beak(u, v, rng):
    f = cells(u * 31, v * 6, rng)
    col = blend(
        colour("120e16"), colour("623938"), 0.16 + 0.096 * f + 0.07 * np.cos(65 * v + 0.29 * f) + 0.57 * u
    )
    grain = np.sin(u * 124 + 0.78 * f + np.cos(v * 6.28) * 2.4)
    col = blend(col, colour("c78452"), fade(0.22, 0.79, u) * (0.69 + 0.11 * f + 0.15 * grain))
    return blend(col, colour("ffe6af"), fade(0.54, 1, u) * (0.93 + 0.08 * f))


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
        if fn in (arm, mantle):
            # Blend opposite sides of the wrap across the dorsal seam.
            raw = blend(raw, raw[:, ::-1], 0.5 * fade(0.029, 0, np.minimum(u, 1 - u)))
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


def relief(path):
    """Tangent-space detail for the hide. One texel is two pigment pixels."""
    rng = np.random.default_rng(81471)
    pixels = np.empty((SIZE // 2, SIZE // 2, 3), dtype=np.uint8)
    pixels[:] = (128, 128, 255)
    for name in ("mantle", "arm", "fold", "web"):
        x, y, w, h = PATCHES[name]
        j, i = np.indices((h // 2, w // 2), dtype=np.float32)
        u, v = (i - 4) / (w // 2 - 8), 1 - (j - 4) / (h // 2 - 8)
        wide = cells(i / 17, j / 21, rng)
        fine = cells(i / 3.2, j / 4.8, rng)
        height = 0.46 * wide + 0.16 * fine
        if name in ("mantle", "arm"):
            bump = papillae(i / 12 + 0.43 * wide, j / 14 + 0.12 * fine, rng)
            height += 1.37 * bump + 0.24 * cells(i / 6, j / 9 + wide, rng)
        elif name == "web":
            height += 0.36 * np.cos(70 * v + 5.3 * u + 1.1 * np.sin(v * 12) + 0.23 * wide)
        # Atlas rows point down and UV +V points up. Flatten the edges in the
        # bleed so a rolling arm doesn't flash along the dorsal seam.
        dy, dx = np.gradient(height)
        weight = fade(0, 0.045, np.minimum(u, 1 - u)) * fade(0, 0.05, np.minimum(v, 1 - v))
        normal = np.stack((-dx * weight, dy * weight, np.ones_like(dx)), axis=2)
        normal /= np.linalg.norm(normal, axis=2, keepdims=True)
        pixels[y // 2 : (y + h) // 2, x // 2 : (x + w) // 2] = np.rint(127.5 * (1 + normal)).astype(np.uint8)
    write_png(path, pixels)


def roughness(path):
    """Half-resolution hide as it dries. Green is linear roughness in glTF.

    The game wets the skin again near the waterline and just after a breach.
    """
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
            a, height = abs(2 * u - 1) * np.pi, v * 17.98 - 3.4
            _, high, low = facial_folds(a, height)
            ribs, creases = hood_folds(a, height)
            r = 0.49 - 0.075 * high + 0.07 * low - 0.05 * ribs + 0.035 * creases
        elif name == "arm":
            stripe = np.sin(38 * np.pi * v + 5.3 * np.sin(v * 4) + 19 * abs(u - 0.5))
            r = 0.45 - 0.046 * np.cos(12 * np.pi * u + 2.6 * v) + 0.025 * stripe
            r += 0.036 * band(abs(u - 0.5), 0.09, 0.042)
        elif name == "cup":
            radius = np.hypot(u * 2 - 1, v * 2 - 1)
            r = 0.376 - 0.12 * band(radius, 0.765, 0.155) + 0.067 * band(radius, 0, 0.4)
        elif name == "web":
            r = 0.52 - 0.078 * np.cos(70 * v + 5.3 * u + 1.1 * np.sin(v * 12))
        elif name == "beak":
            r = 0.265 + 0.037 * np.sin(29 * v + u * 4)
        elif name == "iris":
            r = 0.212
        else:
            r = 0.46 + 0.059 * np.cos(41 * v + 0.4 * broad) - 0.042 * fade(0.67, 1, v)
        r += 0.023 * broad + 0.019 * streaks
        pixels[y // 2 : (y + h) // 2, x // 2 : (x + w) // 2, 1] = np.rint(
            255 * np.clip(r, 0.2, 0.62)
        ).astype(np.uint8)
    write_png(path, pixels)
