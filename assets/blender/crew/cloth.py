"""Drape and pigment for the crew atlas.

A garment's creases are described once, in metres round and along the cloth. The same field
displaces the modelled cloth and shades its painted swatch, so every painted fold sits on a
real one. Dyed swatches are painted near white and take the wearer's colour in the shader.
"""

import numpy as np
from math import tau
from paint import brush, save_png

SIZE = 1024
UNIT = 128
GUTTER = 5
# Mean linear albedo of every dyed swatch. crewWardrobe.ts divides the wearer's dye by it.
WHITE = 0.72

CELLS = {
    "shirt": (0, 0, 3, 2),
    "sleeve": (3, 0, 2, 2),
    "sash": (5, 0, 2, 1),
    "linen": (5, 1, 1, 1),
    "knit": (6, 1, 1, 1),
    "felt": (7, 0, 1, 1),
    "leather": (7, 1, 1, 1),
    "coat": (0, 2, 3, 2),
    "coat sleeve": (3, 2, 2, 2),
    "vest": (5, 2, 2, 2),
    "flesh": (7, 2, 1, 1),
    "hair": (7, 3, 1, 1),
    "breeches": (0, 4, 2, 2),
    "trousers": (2, 4, 2, 2),
    "skirt": (4, 4, 2, 2),
    "face": (6, 4, 2, 2),
    "weathered": (6, 6, 2, 2),
    "arm": (0, 6, 2, 2),
    "sole": (2, 6, 1, 1),
    "stocking": (2, 7, 1, 1),
    "eye": (3, 6, 1, 1),
    "iron": (3, 7, 1, 1),
    "gold": (4, 6, 1, 1),
    "wood": (4, 7, 1, 1),
    "straw": (5, 6, 1, 1),
    "rope": (5, 7, 1, 1),
}


def cell(name, l=0.0, b=0.0, r=1.0, t=1.0):
    """Atlas rectangle clear of its neighbours. Optional fractions pick out a strip of it."""
    x, y, w, h = CELLS[name]
    x0, y0 = x * UNIT + GUTTER, y * UNIT + GUTTER
    w, h = w * UNIT - 2 * GUTTER, h * UNIT - 2 * GUTTER
    return (x0 + l * w) / SIZE, (y0 + b * h) / SIZE, (x0 + r * w) / SIZE, (y0 + t * h) / SIZE


class Drape:
    """Creases and gathers over one garment, in metres. U runs round it from the back seam."""

    def __init__(self, round_m, long_m):
        self.round, self.long = round_m, long_m
        self.lines, self.waves, self.grid = [], [], None

    def crease(self, u0, v0, u1, v1, width, depth, bow=0.0):
        """A pinched valley between two points with a soft roll on either side."""
        mid = ((u0 + u1) / 2 + bow * (v1 - v0), (v0 + v1) / 2 - bow * (u1 - u0))
        path = []
        for t in np.linspace(0, 1, 8):
            k, m, n = (1 - t) ** 2, 2 * t * (1 - t), t * t
            path.append((k * u0 + m * mid[0] + n * u1, k * v0 + m * mid[1] + n * v1))
        self.lines.append((path, width, depth))
        self.grid = None
        return self

    def fan(self, rng, u, v, toward, spread, length, count, width, depth):
        """Creases radiating from a point under tension, such as an armpit or a knee."""
        for i in range(count):
            a = toward + spread * ((i + 0.5) / count - 0.5) + rng.uniform(-0.09, 0.09)
            reach = length * rng.uniform(0.6, 1.1)
            start = 0.12 * reach
            du, dv = np.sin(a) / self.round, np.cos(a) / self.long
            self.crease(
                u + du * start,
                v + dv * start,
                u + du * reach,
                v + dv * reach,
                width * rng.uniform(0.75, 1.25),
                depth * rng.uniform(0.6, 1.15),
                rng.uniform(-0.12, 0.12),
            )
        return self

    def slump(self, rng, u, v, height, count, width, depth, reach=0.3):
        """Cloth settling under its own weight: slanting folds that meet in broken zigzags."""
        for i in range(count):
            y = v + height * ((i + 0.5) / count - 0.5) / self.long
            lean = (1 if i % 2 else -1) * rng.uniform(0.35, 0.8) * height / count / self.long
            c = u + (1 if i % 2 else -1) * reach * rng.uniform(0.05, 0.30)
            half = reach * rng.uniform(0.28, 0.52)
            w = width * rng.uniform(0.8, 1.5)
            self.crease(c - half, y - lean, c + half, y + lean, w, depth * rng.uniform(0.5, 1.15), rng.uniform(-0.10, 0.10))
        return self

    def gather(self, v, fall, count, depth, phase=0.0):
        self.waves.append((v, fall, count, depth, phase))
        return self

    def sample(self, u, v):
        out = np.zeros(np.broadcast(u, v).shape)
        for path, width, depth in self.lines:
            near = np.full(out.shape, 1e9)
            along = np.zeros(out.shape)
            for k, (p, q) in enumerate(zip(path, path[1:])):
                du = ((u - p[0] + 0.5) % 1 - 0.5) * self.round
                dv = (v - p[1]) * self.long
                ex, ey = (q[0] - p[0]) * self.round, (q[1] - p[1]) * self.long
                t = np.clip((du * ex + dv * ey) / max(1e-9, ex * ex + ey * ey), 0, 1)
                d = np.hypot(du - t * ex, dv - t * ey)
                along = np.where(d < near, (k + t) / (len(path) - 1), along)
                near = np.minimum(near, d)
            r = near / width
            out += depth * np.sin(np.pi * along) * (0.55 * np.exp(-((r - 1.9) ** 2)) - np.exp(-r * r))
        for at, fall, count, depth, phase in self.waves:
            ripple = np.sin(tau * count * u + phase) + 0.5 * np.sin(tau * (count * 1.618 // 1) * u - 2 * phase)
            out += depth * ripple * np.exp(-(((v - at) * self.long / fall) ** 2))
        return out

    def __call__(self, u, v):
        """The field at one point of the modelled cloth, read from a cached grid."""
        n = 160
        if self.grid is None:
            across, along = np.meshgrid((np.arange(n) + 0.5) / n, (np.arange(n) + 0.5) / n)
            self.grid = self.sample(across, along)
        x, y = u % 1 * n - 0.5, min(max(v * n - 0.5, 0), n - 1.001)
        i, j = int(np.floor(x)), int(y)
        a, b = x - i, y - j
        g = self.grid
        low = g[j, i % n] * (1 - a) + g[j, (i + 1) % n] * a
        high = g[j + 1, i % n] * (1 - a) + g[j + 1, (i + 1) % n] * a
        return low * (1 - b) + high * b


def drapes():
    """U = 0.5 is the front of the body and the outside of a limb faces its own side."""
    rng = np.random.default_rng(1741)
    d = {}
    shirt = d["shirt"] = Drape(1.10, 0.50)
    for side in (0.26, 0.74):
        shirt.fan(rng, side, 0.80, 2.6 if side < 0.5 else -2.6, 1.7, 0.26, 7, 0.013, 0.009)
        shirt.fan(rng, side, 0.92, 1.9 if side < 0.5 else -1.9, 1.0, 0.20, 3, 0.014, 0.007)
        shirt.slump(rng, side, 0.20, 0.15, 4, 0.013, 0.009, 0.26)
    shirt.fan(rng, 0.0, 0.86, np.pi, 1.3, 0.34, 4, 0.020, 0.007)
    shirt.slump(rng, 0.5, 0.16, 0.11, 3, 0.014, 0.007, 0.26)
    shirt.gather(0.02, 0.07, 17, 0.0045).gather(0.98, 0.05, 21, 0.0028, 1.1)
    sleeve = d["sleeve"] = Drape(0.42, 0.40)
    sleeve.fan(rng, 0.28, 0.06, 0.2, 1.8, 0.17, 5, 0.012, 0.008)
    sleeve.slump(rng, 0.30, 0.68, 0.16, 5, 0.012, 0.009, 0.46)
    sleeve.fan(rng, 0.5, 0.62, 2.8, 1.6, 0.15, 4, 0.012, 0.008)
    sleeve.gather(0.0, 0.05, 13, 0.0035).gather(0.97, 0.03, 11, 0.004, 0.6)
    coat = d["coat"] = Drape(1.16, 0.50)
    for side in (0.26, 0.74):
        coat.fan(rng, side, 0.80, 2.7 if side < 0.5 else -2.7, 1.2, 0.24, 5, 0.017, 0.008)
        coat.slump(rng, side, 0.16, 0.12, 2, 0.017, 0.008, 0.26)
    coat.fan(rng, 0.0, 0.40, np.pi, 1.0, 0.24, 3, 0.02, 0.007)
    broad = d["coat sleeve"] = Drape(0.44, 0.52)
    broad.fan(rng, 0.28, 0.05, 0.2, 1.4, 0.16, 4, 0.015, 0.008)
    broad.slump(rng, 0.28, 0.56, 0.17, 5, 0.014, 0.009, 0.46)
    broad.slump(rng, 0.55, 0.82, 0.08, 2, 0.013, 0.006, 0.45)
    vest = d["vest"] = Drape(1.08, 0.50)
    for side in (0.27, 0.73):
        vest.fan(rng, side, 0.70, 2.6 if side < 0.5 else -2.6, 1.2, 0.20, 4, 0.014, 0.006)
    vest.slump(rng, 0.5, 0.20, 0.14, 3, 0.013, 0.006, 0.34)
    # The back is drawn in at the strap, so the cloth above and below it radiates from there.
    vest.fan(rng, 0.0, 0.34, 0.0, 1.5, 0.24, 5, 0.013, 0.007)
    vest.fan(rng, 0.0, 0.30, 3.14, 1.9, 0.16, 5, 0.013, 0.008)
    breeches = d["breeches"] = Drape(0.58, 0.54)
    breeches.fan(rng, 0.62, 0.98, 2.9, 1.6, 0.22, 5, 0.015, 0.010)
    breeches.slump(rng, 0.5, 0.16, 0.12, 3, 0.014, 0.008, 0.42)
    breeches.fan(rng, 0.5, 0.10, 0.0, 1.8, 0.16, 4, 0.013, 0.007)
    breeches.fan(rng, 0.0, 0.90, 3.1, 1.1, 0.22, 3, 0.017, 0.009)
    breeches.gather(0.01, 0.035, 12, 0.0045)
    trousers = d["trousers"] = Drape(0.60, 0.86)
    trousers.fan(rng, 0.62, 0.99, 2.9, 1.5, 0.24, 5, 0.016, 0.010)
    trousers.slump(rng, 0.0, 0.44, 0.13, 3, 0.015, 0.009, 0.40)
    trousers.slump(rng, 0.5, 0.08, 0.13, 3, 0.015, 0.010, 0.46)
    trousers.fan(rng, 0.0, 0.05, 0.1, 1.2, 0.20, 3, 0.016, 0.008)
    for u in (0.18, 0.42, 0.78):
        trousers.crease(u, 0.12, u + 0.03, 0.62, 0.022, 0.009, 0.02)
    skirt = d["skirt"] = Drape(0.70, 0.42)
    for u in (0.10, 0.24, 0.41, 0.60, 0.79, 0.92):
        skirt.crease(u, 0.96, u + rng.uniform(-0.05, 0.05), 0.04, 0.020, 0.012, 0.03)
    d["sash"] = Drape(0.95, 0.10)
    for i in range(7):
        y = 0.16 + 0.12 * i
        d["sash"].crease(i * 0.31, y, i * 0.31 + 0.55, y + rng.uniform(-0.08, 0.08), 0.005, 0.005, 0.03)
    return d


DRAPES = drapes()


def soften(field, r):
    for axis in (0, 1):
        pad = [(r, r) if k == axis else (0, 0) for k in (0, 1)]
        run = np.cumsum(np.pad(field, pad, mode="edge"), axis=axis)
        run = np.concatenate([np.zeros_like(np.take(run, [0], axis)), run], axis)
        n = field.shape[axis]
        width = 2 * r + 1
        hi = np.take(run, range(width, width + n), axis)
        field = (hi - np.take(run, range(n), axis)) / width
    return field


def painted_folds(drape, u, v):
    """Light from above and a little ahead, shade gathered in the valleys."""
    depth = drape.sample(u, v)
    dy = np.gradient(depth, axis=0) / (drape.long / depth.shape[0])
    dx = np.gradient(depth, axis=1) / (drape.round / depth.shape[1])
    hollow = soften(depth, 7) - depth
    return -0.17 * np.clip(dy, -1.1, 1.1) - 0.10 * np.clip(dx, -1, 1) - 22 * np.clip(hollow, 0, None)


def face(u, v, rng, old):
    """Model the planes in warm and cool glazes. Landmarks match the head sections in portrait.py."""
    a = abs(u - 0.5) / 0.25
    y = 1.44 + 0.25 * v

    def daub(x, h, w, d):
        return np.exp(-(((a - x) / w) ** 2) - ((y - h) / d) ** 2)[:, :, None]

    field = np.ones((*u.shape, 3)) * [213, 211, 208]
    field += (7 * brush(rng, u, v, 9, 9) + 4 * brush(rng, u, v, 34, 34))[:, :, None] * [1, 0.8, 0.7]
    field += daub(0.58, 1.537, 0.31, 0.024) * [16, -14, -18]
    field += daub(0.50, 1.551, 0.24, 0.009) * [24, 22, 16]
    field -= daub(0.41, 1.567, 0.31, 0.014) * [58, 62, 58]
    field -= daub(0.16, 1.521, 0.10, 0.005) * [84, 88, 84]
    field += daub(0.02, 1.531, 0.12, 0.011) * [22, 4, 0]
    field += daub(0.0, 1.552, 0.05, 0.022) * [20, 18, 14]
    field -= daub(0.15, 1.553, 0.07, 0.020) * [30, 32, 28]
    field -= daub(0.04, 1.491, 0.31, 0.0055) * [54, 92, 86]
    field += daub(0.05, 1.483, 0.20, 0.004) * [20, 4, 2]
    field -= daub(0.04, 1.475, 0.24, 0.0045) * [44, 44, 42]
    field -= daub(0.40, 1.500, 0.045, 0.018) * [26, 28, 26]
    field -= daub(0.22, 1.450, 0.9, 0.016) * [48, 48, 42]
    field += daub(0.18, 1.603, 0.60, 0.020) * [12, 11, 9]
    field -= daub(0.4, 1.626, 1, 0.012) * 34
    field -= (np.clip((a - 0.95) / 0.7, 0, 1) * 26)[:, :, None]
    if old:
        beard = daub(0.20, 1.468, 0.66, 0.030) + daub(0.10, 1.502, 0.26, 0.006)
        field -= np.clip(beard, 0, 1) * ([60, 52, 40] + 9 * brush(rng, u, v, 90, 90)[:, :, None])
        for h in (1.597, 1.606, 1.615):
            field -= daub(0.10, h + 0.002 * np.sin(9 * a), 0.45, 0.0016) * 26
        for k in (-1, 0, 1):
            field -= daub(0.80, 1.565 + 0.007 * k - 0.02 * (a - 0.8) * k, 0.10, 0.0016) * 34
        field -= daub(0.31, 1.545 - 0.09 * 0, 0.05, 0.016) * 14
    return field


def paint(path):
    rng = np.random.default_rng(1763)
    atlas = np.zeros((SIZE, SIZE, 3), dtype=np.uint8)
    dyed = {"flesh", "hair", "face", "weathered", "arm", "stocking", "linen", "knit", "felt", "leather", "straw"}
    dyed |= set(DRAPES)
    for name, (x, y, w, h) in CELLS.items():
        rows, cols = h * UNIT, w * UNIT
        # Extend the painting under the gutter so the smaller mip levels stay clean.
        v, u = np.mgrid[:rows, :cols] + 0.5
        u = np.clip((u - GUTTER) / (cols - 2 * GUTTER), 0, 0.99999)
        v = np.clip((v - GUTTER) / (rows - 2 * GUTTER), 0, 0.99999)
        stroke = 0.030 * brush(rng, u, v, 5 * w, 4 * h) + 0.022 * brush(rng, u, v, 19 * w, 11 * h)
        tone = 0.86 + stroke
        warm = np.zeros_like(tone)
        if name in DRAPES:
            folds = painted_folds(DRAPES[name], u, v)
            tone += folds
            warm = np.clip(folds, -0.35, 0.3)
            tone += 0.012 * np.where((np.arange(rows)[:, None] + np.arange(cols)) % 4 < 2, 1, -1)
        if name in ("shirt", "sleeve", "coat", "coat sleeve", "vest", "breeches", "trousers", "skirt"):
            # Salt, tar and hard wear settle at the hem and the points that rub.
            tone -= 0.13 * np.exp(-((v / 0.07) ** 2)) * (1 + 0.8 * brush(rng, u, v, 14, 3))
        if name in ("coat", "vest", "skirt", "coat sleeve"):
            seam = np.minimum(abs(u - 0.02), abs(u - 0.98)) if name != "coat sleeve" else abs(u - 0.02)
            tone -= 0.17 * np.exp(-((seam / 0.004) ** 2))
        if name == "knit":
            tone += 0.10 * np.sin(tau * 30 * u) * (0.6 + 0.4 * np.sin(tau * 26 * v))
            tone -= 0.12 * np.exp(-(((v - 0.26) / 0.03) ** 2))
        if name == "felt":
            tone += 0.05 * brush(rng, u, v, 26, 26) - 0.10 * np.exp(-((v / 0.10) ** 2))
        if name == "straw":
            tone += 0.09 * np.sin(tau * 15 * v + 0.6 * np.sin(tau * 22 * u)) + 0.05 * np.sin(tau * 44 * u)
        if name == "leather":
            tone += 0.07 * brush(rng, u, v, 9, 21) + 0.08 * np.exp(-(((v - 0.8) / 0.12) ** 2))
            tone -= 0.10 * np.exp(-((v / 0.12) ** 2))
        if name == "hair":
            strand = np.sin(tau * 13 * u + 2.5 * np.sin(5 * v)) + 0.7 * np.sin(tau * 31 * u + 7 * v)
            tone += 0.085 * strand + 0.10 * np.exp(-(((v - 0.66) / 0.15) ** 2)) - 0.06
        if name == "stocking":
            tone += 0.035 * np.sin(tau * 26 * u) - 0.09 * np.exp(-(((v - 0.2) / 0.1) ** 2))
        if name in ("flesh", "arm"):
            tone += 0.02 * brush(rng, u, v, 40, 40)
        field = 250 * tone[:, :, None] * (1 + warm[:, :, None] * [0.10, 0.0, -0.16])
        if name == "arm":
            # Sun on the outside, tendons down to the wrist, warmer elbow and knuckles.
            field *= 1 + 0.06 * np.cos(tau * (u - 0.5))[:, :, None] * [1.0, 0.75, 0.5]
            field *= 1 - 0.05 * np.exp(-(((v - 0.05) / 0.09) ** 2))[:, :, None] * [0, 1, 1.2]
            field += (6 * np.sin(tau * 5 * u) * np.exp(-(((v - 0.8) / 0.18) ** 2)))[:, :, None]
        if name in ("face", "weathered"):
            field = face(u, v, rng, name == "weathered")
        if name == "eye":
            pupil = ((u - 0.5) / 0.150) ** 2 + ((v - 0.52) / 0.40) ** 2
            field = np.ones_like(field) * [196, 180, 160]
            field -= (70 * np.clip(abs(u - 0.5) * 2, 0, 1) ** 2 + 60 * np.clip(v - 0.72, 0, 1))[:, :, None]
            field[pupil < 1] = [74, 52, 37]
            field[pupil < 0.36] = [22, 18, 18]
            field[((u - 0.45) / 0.035) ** 2 + ((v - 0.66) / 0.09) ** 2 < 1] = [236, 230, 212]
        fixed = {
            "sole": [58, 45, 38],
            "gold": [196, 146, 66],
            "iron": [116, 122, 128],
            "wood": [146, 94, 58],
            "rope": [178, 152, 112],
        }
        if name in fixed:
            field = np.array(fixed[name]) * (1.16 * tone[:, :, None])
            if name == "gold":
                field *= 1 + (0.30 * np.exp(-(((v - 0.62) / 0.10) ** 2)) - 0.22 * np.exp(-(((v - 0.2) / 0.2) ** 2)))[
                    :, :, None
                ]
            if name == "iron":
                field *= 1 + (0.45 * np.exp(-(((u - 0.5) / 0.09) ** 2)))[:, :, None]
            if name == "wood":
                field *= 1 + (0.10 * np.sin(tau * 9 * u + 3 * np.sin(4 * v)) + 0.05 * np.sin(tau * 23 * u))[:, :, None]
            if name == "rope":
                field *= 1 + (0.24 * np.sin(tau * (5 * u + 22 * v)))[:, :, None]
        if name in dyed:
            linear = (np.clip(field, 1, 255) / 255) ** 2.2
            field *= (WHITE / (linear @ [0.2126, 0.7152, 0.0722]).mean()) ** (1 / 2.2)
        atlas[y * UNIT : (y + h) * UNIT, x * UNIT : (x + w) * UNIT] = np.clip(field, 0, 255)
    save_png(path, atlas)
