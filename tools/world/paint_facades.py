"""House fronts of sixteen Mediterranean traditions, one storey of one bay to a tile.

Writes two sheets for the ocean laboratory: `facades.webp`, paint laid over the limewash of a
wall, and `facade-lights.webp`, the lamplight that shows through the same openings at night.
Rows are traditions, in the order of `facadeStyles` in atlas/facadePaint.ts. The last column
holds sixteen materials for roofs, stonework, brick and paving. Nothing is traced or sampled
from a photograph.
"""

from multiprocessing import Pool
from pathlib import Path
import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

TILE = 128
OVER = 4
N = TILE * OVER
BAY = 3.1
rng = np.random.default_rng(1650)


def tone(color, k):
    return tuple(int(max(0, min(255, c * k))) for c in color)


def rgb(h):
    return ((h >> 16) & 255, (h >> 8) & 255, h & 255)


def noise(cells, seed):
    g = np.random.default_rng(seed).uniform(-1, 1, (cells, cells))
    y, x = np.indices((N, N)) * cells / N
    return ndimage.map_coordinates(g, [y, x], order=3, mode="grid-wrap")


GRAIN = [noise(7, 11), noise(23, 12), noise(90, 13), noise(5, 14)]


class Tile:
    """Paint in metres, x from the left edge and y up from the floor, over a bare wall."""

    def __init__(self):
        self.paint = Image.new("RGBA", (N, N), (0, 0, 0, 0))
        self.glow = Image.new("L", (N, N), 0)

    def at(self, p):
        return (p[0] / BAY * N, N - p[1] / BAY * N)

    def poly(self, points, color, alpha=1.0, blur=0.0, light=0.0):
        layer = Image.new("L", (N, N), 0)
        ImageDraw.Draw(layer).polygon([self.at(p) for p in points], fill=int(255 * alpha))
        if blur:
            layer = layer.filter(ImageFilter.GaussianBlur(blur / BAY * N))
        self.lay(layer, color)
        # Whatever stands in front of a window also stands in front of its lamp.
        if light:
            self.glow.paste(int(255 * light), (0, 0), layer)
        elif alpha > 0.55 and not blur:
            self.glow.paste(0, (0, 0), layer)

    def lay(self, mask, color):
        top = Image.new("RGBA", (N, N), color + (0,))
        top.putalpha(mask)
        self.paint = Image.alpha_composite(self.paint, top)

    def rect(self, x, y, w, h, color, alpha=1.0, blur=0.0, light=0.0):
        self.poly([(x, y), (x + w, y), (x + w, y + h), (x, y + h)], color, alpha, blur, light)

    def shade(self, x, y, w, h, alpha=0.4, blur=0.05):
        self.rect(x, y, w, h, (38, 28, 34), alpha, blur)

    def line(self, a, b, width, color, alpha=1.0):
        dx, dy = b[0] - a[0], b[1] - a[1]
        l = max(1e-6, (dx * dx + dy * dy) ** 0.5)
        u, v = -dy / l * width / 2, dx / l * width / 2
        self.poly([(a[0] + u, a[1] + v), (b[0] + u, b[1] + v), (b[0] - u, b[1] - v), (a[0] - u, a[1] - v)], color, alpha)


def head(cx, y, w, h, form):
    """Outline of an opening `w` by `h` standing on `y`, with the arch of its region."""
    r = w / 2
    spring = y + h - (r if form == "round" else r * 1.45 if form in ("point", "ogee", "shoe") else 0)
    p = [(cx - r, y), (cx + r, y)]
    if form == "flat":
        return p + [(cx + r, y + h), (cx - r, y + h)]
    for i in range(25):
        v = 1 - 2 * i / 24
        if form == "round":
            p.append((cx + r * v, spring + r * max(0, 1 - v * v) ** 0.5))
        elif form == "point":
            p.append((cx + r * v, spring + r * 1.45 * (1 - abs(v) ** 1.7)))
        elif form == "ogee":
            t = 1 - abs(v)
            p.append((cx + r * v, spring + r * 1.45 * (0.5 * t**0.5 + 0.5 * t**2.4)))
        else:
            t = max(0, 1 - v * v) ** 0.5
            p.append((cx + r * v * (1 + 0.16 * t * (1 - t) * 4), spring + r * 1.45 * t))
    return p


def grow(points, cx, cy, d):
    out = []
    for x, y in points:
        out.append((x + (d if x > cx else -d if x < cx else 0), y + (d if y > cy else 0)))
    return out


GLASS = (44, 54, 62)


def window(t, s, cx, y, w, h, form, bars=True, trim=None, dark=GLASS, light=0.9, recess=True):
    trim = trim or s["trim"]
    d = s["frame"]
    shape = head(cx, y, w, h, form)
    if d:
        outer = grow(shape, cx, y + h * 0.4, d)
        t.poly([(a + 0.035, b - 0.05) for a, b in outer], (40, 30, 34), 0.36, 0.035)
        t.poly(outer, trim)
        t.poly([(a - 0.012, b + 0.012) for a, b in grow(shape, cx, y + h * 0.4, d * 0.35)], tone(trim, 0.86))
    t.poly(shape, dark, light=light)
    # The sky in the lower panes, and the shade of the lintel over the upper ones.
    t.poly(head(cx, y, w, h * 0.45, "flat"), (92, 112, 124), 0.34, 0.05)
    if light:
        t.glow.paste(int(255 * light), (0, 0), mask_of(t, shape))
    if recess:
        inside, before = mask_of(t, shape), t.paint.copy()
        t.shade(cx - w / 2, y + h - 0.3, w, 0.3, 0.5, 0.06)
        t.shade(cx - w / 2, y, 0.09, h, 0.5, 0.02)
        t.paint = Image.composite(t.paint, before, inside)
    if bars:
        wood = s.get("sash", (178, 166, 144))
        t.rect(cx - 0.03, y, 0.06, h * 0.96, wood)
        for k in (0.34, 0.67):
            t.rect(cx - w / 2, y + h * k - 0.018, w, 0.036, wood)


def mask_of(t, points):
    m = Image.new("L", (N, N), 0)
    ImageDraw.Draw(m).polygon([t.at(p) for p in points], fill=255)
    return m


def leaf(t, x, y, w, h, color, seed=0, slats=True):
    """One shutter: a frame of planks with louvres and its own shadow on the wall."""
    t.shade(x + 0.03, y - 0.06, w + 0.03, h + 0.02, 0.4, 0.03)
    t.rect(x, y, w, h, color)
    t.rect(x, y, 0.035, h, tone(color, 1.28))
    t.rect(x + w - 0.035, y, 0.035, h, tone(color, 0.72))
    if slats:
        n = int(h / 0.115)
        for i in range(n):
            t.rect(x + 0.06, y + 0.05 + i * h / n, w - 0.12, 0.038, tone(color, 0.7))
        t.rect(x + 0.03, y + h * 0.5 - 0.035, w - 0.06, 0.07, tone(color, 1.12))
    else:
        for i in range(1, 3):
            t.rect(x + w * i / 3 - 0.012, y, 0.024, h, tone(color, 0.7))
        for k in (0.18, 0.78):
            t.rect(x, y + h * k, w, 0.06, tone(color, 0.62))


def sill(t, s, cx, y, w):
    t.shade(cx - w / 2 + 0.03, y - 0.26, w, 0.2, 0.4, 0.045)
    t.rect(cx - w / 2, y - 0.1, w, 0.1, tone(s["trim"], 1.04))
    t.rect(cx - w / 2, y - 0.1, w, 0.03, tone(s["trim"], 0.72))


def stains(t, seed, amount=1.0, damp=False):
    """Rain draws soot down from sills and gutters; the sea eats the foot of the wall."""
    r = np.random.default_rng(seed)
    for _ in range(int(5 * amount)):
        x, w = r.uniform(0.1, 2.9), r.uniform(0.05, 0.22)
        top = r.uniform(1.2, 3.1)
        t.poly([(x - w, top), (x + w, top), (x + w * 0.4, top - r.uniform(0.7, 1.7)), (x - w * 0.3, top - r.uniform(0.6, 1.5))],
               (74, 58, 46), 0.13 * amount, 0.09)
    for _ in range(int(3 * amount)):
        x, y = r.uniform(0.2, 2.9), r.uniform(0.3, 2.8)
        blob(t, x, y, r.uniform(0.22, 0.6), (255, 246, 226), 0.15, r)
    if damp:
        t.poly([(0, 0), (BAY, 0), (BAY, 0.5), (2.2, 0.72), (1.4, 0.45), (0.6, 0.7), (0, 0.5)], (68, 66, 52), 0.42, 0.12)


def blob(t, x, y, r, color, alpha, rnd, blur=0.05):
    a = np.sort(rnd.uniform(0, 2 * np.pi, 11))
    t.poly([(x + r * rnd.uniform(0.5, 1.1) * np.cos(k), y + 0.8 * r * rnd.uniform(0.5, 1.1) * np.sin(k)) for k in a], color, alpha, blur)


def patch(t, s, x, y, r, seed):
    """Fallen plaster over the brick or rubble of the region."""
    rnd = np.random.default_rng(seed)
    base = s["under"]
    a = np.linspace(0, 2 * np.pi, 15)[:-1]
    ring = [(x + r * rnd.uniform(0.62, 1.05) * np.cos(k), y + 0.8 * r * rnd.uniform(0.6, 1.05) * np.sin(k)) for k in a]
    t.poly([(u - 0.02, v + 0.03) for u, v in ring], (52, 40, 36), 0.6)
    m = mask_of(t, ring)
    keep = t.paint.copy()
    rows = int(2 * r / 0.13) + 1
    for i in range(rows):
        v = y - r + i * 0.13
        off = 0.14 if i % 2 else 0
        for j in range(int(2 * r / 0.28) + 2):
            u = x - r + j * 0.28 - off
            t.rect(u, v, 0.26, 0.112, tone(base, rnd.uniform(0.78, 1.14)))
    t.paint = Image.composite(t.paint, keep, m)


def greens(t, x, y, w, h, n, seed, flowers=None):
    r = np.random.default_rng(seed)
    for i in range(n):
        u, v = x + r.uniform(0, w), y + r.uniform(0, h)
        c = [(74, 98, 46), (96, 122, 58), (58, 82, 42)][i % 3]
        if flowers and i % 4 == 0:
            c = flowers
        blob(t, u, v, r.uniform(0.05, 0.12), c, 1, r, 0)


def rail(t, x, y, w, h, color, step=0.13):
    t.rect(x, y + h - 0.05, w, 0.05, color)
    t.rect(x, y, w, 0.05, color)
    for i in range(int(w / step) + 1):
        t.rect(x + i * step, y, 0.03, h, color)


def balcony(t, s, cx, y, w, seed):
    kind = s["balcony"]
    if kind == "none":
        greens(t, cx - w / 2, y, w, 0.24, 22, seed, s["flower"])
        return
    stone = s["trim"]
    t.shade(cx - w / 2, y - 0.62, w, 0.5, 0.55, 0.09)
    for u in (-0.36, 0.3):
        t.poly([(cx + u * w, y - 0.16), (cx + u * w + 0.14, y - 0.16), (cx + u * w + 0.14, y - 0.46), (cx + u * w + 0.04, y - 0.3)], tone(stone, 0.7))
    t.rect(cx - w / 2, y - 0.16, w, 0.17, stone)
    t.rect(cx - w / 2, y - 0.16, w, 0.05, tone(stone, 0.7))
    if kind == "iron":
        rail(t, cx - w / 2 + 0.03, y, w - 0.06, 0.86, (46, 44, 44))
    elif kind == "stone":
        t.rect(cx - w / 2, y + 0.68, w, 0.13, tone(stone, 1.05))
        for i in range(int(w / 0.24)):
            u = cx - w / 2 + 0.07 + i * 0.24
            t.poly([(u + 0.03, y), (u + 0.12, y), (u + 0.155, y + 0.24), (u + 0.1, y + 0.7), (u + 0.05, y + 0.7), (u, y + 0.24)], tone(stone, 0.95))
    else:
        wood = s["shutters"][0]
        t.rect(cx - w / 2, y, w, 0.82, wood)
        for i in range(int(w / 0.18)):
            t.rect(cx - w / 2 + 0.07 + i * 0.18, y + 0.08, 0.05, 0.62, tone(wood, 0.62))
        t.rect(cx - w / 2, y + 0.76, w, 0.09, tone(wood, 1.25))
    greens(t, cx - w / 2 + 0.05, y + 0.02, w * 0.4, 0.3, 14, seed, s["flower"])


def laundry(t, y, seed):
    r = np.random.default_rng(seed)
    t.line((0.0, y + 0.03), (BAY, y), 0.02, (70, 62, 54))
    x = 0.12
    while x < 2.75:
        w, h = r.uniform(0.24, 0.52), r.uniform(0.42, 0.85)
        c = [(247, 243, 232), (236, 226, 206), (190, 74, 58), (92, 128, 160), (244, 240, 230), (214, 176, 92)][r.integers(6)]
        sway = r.uniform(-0.04, 0.05)
        t.shade(x + 0.07, y - h - 0.08, w, h, 0.3, 0.05)
        t.poly([(x, y), (x + w, y), (x + w + sway, y - h), (x + sway, y - h * 0.96)], c)
        t.rect(x + w * 0.42, y - h * 0.85, 0.035, h * 0.8, tone(c, 0.82))
        x += w + r.uniform(0.05, 0.3)


def awning(t, colors, y=2.5):
    t.shade(0, y - 1.25, BAY, 0.8, 0.55, 0.14)
    n = 9
    for i in range(n):
        a, b = i * BAY / n, (i + 1) * BAY / n
        c = colors[i % 2]
        t.poly([(a, y), (b, y), (b, y - 0.62), (a, y - 0.62)], c)
        t.poly([(a, y - 0.62), (b, y - 0.62), (b, y - 0.76), ((a + b) / 2, y - 0.88), (a, y - 0.76)], tone(c, 0.76))
    t.rect(0, y - 0.05, BAY, 0.05, (92, 66, 46))
    t.rect(0, y - 0.3, BAY, 0.3, (30, 20, 20), 0.14, 0.1)


def door(t, s, cx, w=1.25, h=2.35, form=None, color=None):
    form = form or s["door"]
    shape = head(cx, 0, w, h, form)
    outer = grow(shape, cx, h * 0.4, 0.2)
    t.poly([(a + 0.04, b - 0.04) for a, b in outer], (40, 30, 34), 0.4, 0.05)
    t.poly(outer, s["trim"])
    for i in range(8):
        for d in (-1, 1):
            t.rect(cx + d * (w / 2 + 0.1) - 0.1, i * 0.31, 0.2, 0.022, tone(s["trim"], 0.66), 0.7)
    wood = color or s["shutters"][0]
    t.poly(shape, wood)
    for i in range(1, 6):
        t.rect(cx - w / 2 + i * w / 6 - 0.012, 0, 0.025, h * 0.86, tone(wood, 0.64))
    t.rect(cx - 0.02, 0, 0.04, h * 0.9, tone(wood, 0.45))
    t.shade(cx - w / 2, h - 0.38, w, 0.34, 0.6, 0.06)
    # A lit fanlight over the door leaf.
    if form != "flat":
        m = mask_of(t, shape)
        half = Image.new("L", (N, N), 0)
        half.paste(210, (0, 0, N, int(N - (h - w * 0.5) / BAY * N)), m.crop((0, 0, N, int(N - (h - w * 0.5) / BAY * N))))
        t.lay(half, GLASS)
        t.glow.paste(190, (0, 0), half)
    t.rect(cx - w / 2 - 0.25, 0, w + 0.5, 0.12, tone(s["trim"], 0.9))


def arcade(t, s, cx, w=2.3, h=2.75, form=None, goods=True, seed=0):
    form = form or s["arcade"]
    shape = head(cx, 0, w, h, form)
    outer = grow(shape, cx, h * 0.4, 0.17)
    t.poly(outer, s["trim"])
    for k in np.linspace(0.1, 0.9, 9):
        i = 2 + int(k * 24)
        if i < len(outer) and form != "flat":
            t.line(shape[i], (shape[i][0] + (shape[i][0] - cx) * 0.18, shape[i][1] + 0.17), 0.02, tone(s["trim"], 0.62))
    t.poly(shape, (50, 38, 34))
    t.glow.paste(150, (0, 0), mask_of(t, shape))
    # Daylight reaches the floor of the vault and dies towards the crown.
    for i, k in enumerate((0.9, 0.62, 0.36)):
        m = mask_of(t, [(cx - w / 2, 0), (cx + w / 2, 0), (cx + w / 2, k), (cx - w / 2, k)])
        t.lay(m.point(lambda v: int(v * 0.24)), (178, 142, 104))
    if goods:
        r = np.random.default_rng(seed)
        x = cx - w / 2 + 0.12
        while x < cx + w / 2 - 0.3:
            b = r.uniform(0.28, 0.46)
            c = [(158, 112, 66), (126, 84, 50), (196, 168, 120), (176, 84, 54), (142, 134, 76)][r.integers(5)]
            t.rect(x, 0, b, r.uniform(0.35, 0.9), c)
            t.rect(x + b * 0.7, 0, b * 0.3, 0.4, tone(c, 0.7))
            x += b + r.uniform(0.02, 0.22)
    t.shade(cx - w / 2, h - 0.75, w, 0.5, 0.35, 0.12)
    t.glow.paste(150, (0, 0), mask_of(t, head(cx, 0.95, w * 0.96, h - 1, form)))


# Order and names follow `facadeStyles`. Colours come from the same regional palettes.
LINEN = (246, 236, 214)
styles = [
    dict(name="venetian", trim=(245, 232, 208), frame=0.11, win=(0.86, 1.86), form="ogee", shutters=[(38, 84, 74), (52, 98, 84), (94, 52, 42)],
         balcony="stone", door="round", arcade="round", awn=((168, 44, 40), LINEN), course="stone", under=(176, 98, 72), top="round", flower=(206, 70, 74), special="trifora", damp=True),
    dict(name="ligurian", trim=(242, 228, 202), frame=0.1, win=(0.92, 1.72), form="flat", shutters=[(44, 104, 74), (58, 122, 84), (38, 86, 66)],
         balcony="iron", door="round", arcade="round", awn=((190, 60, 42), LINEN), course="painted", under=(162, 134, 108), top="flat", flower=(206, 66, 78), special="painted"),
    dict(name="provencal", trim=(240, 224, 194), frame=0.09, win=(0.9, 1.62), form="flat", shutters=[(120, 152, 172), (138, 160, 142), (166, 178, 178)],
         balcony="iron", door="round", arcade="flat", awn=((58, 92, 142), LINEN), course="none", under=(188, 164, 128), top="flat", flower=(150, 104, 170), special="tall"),
    dict(name="catalan", trim=(230, 204, 160), frame=0.13, win=(0.92, 1.78), form="flat", shutters=[(84, 98, 66), (112, 78, 52), (74, 86, 62)],
         balcony="iron", door="round", arcade="round", awn=((178, 56, 44), LINEN), course="stone", under=(182, 146, 104), top="gallery", flower=(214, 82, 60), special="trifora"),
    dict(name="andalusian", trim=(224, 170, 88), frame=0.12, win=(0.84, 1.5), form="flat", shutters=[(44, 92, 66), (96, 62, 42), (54, 98, 74)],
         balcony="iron", door="flat", arcade="round", awn=((192, 66, 46), LINEN), course="ochre", under=(190, 142, 98), top="gallery", flower=(214, 58, 66), special="grille"),
    dict(name="tyrrhenian", trim=(232, 212, 176), frame=0.12, win=(0.96, 1.9), form="flat", shutters=[(60, 102, 82), (74, 114, 92), (108, 76, 54)],
         balcony="iron", door="round", arcade="round", awn=((176, 64, 46), LINEN), course="stone", under=(154, 118, 88), top="round", flower=(214, 74, 72), special="laundry"),
    dict(name="sicilian", trim=(238, 212, 160), frame=0.13, win=(0.96, 1.86), form="flat", shutters=[(76, 110, 84), (108, 84, 58), (90, 118, 92)],
         balcony="iron", door="round", arcade="round", awn=((176, 72, 44), LINEN), course="stone", under=(196, 160, 106), top="flat", flower=(206, 66, 84), special="corbels"),
    dict(name="maltese", trim=(240, 216, 166), frame=0.09, win=(0.8, 1.6), form="flat", shutters=[(44, 114, 94), (150, 48, 40), (50, 96, 140)],
         balcony="iron", door="flat", arcade="round", awn=((178, 52, 42), LINEN), course="stone", under=(206, 178, 124), top="flat", flower=(206, 80, 70), special="gallarija"),
    dict(name="dalmatian", trim=(240, 232, 214), frame=0.11, win=(0.8, 1.42), form="flat", shutters=[(52, 96, 76), (62, 106, 88), (76, 86, 76)],
         balcony="none", door="round", arcade="round", awn=((152, 66, 58), LINEN), course="none", under=(196, 186, 166), top="flat", flower=(206, 70, 66), special="bifora"),
    dict(name="aegean", trim=(250, 248, 240), frame=0.0, win=(0.68, 1.02), form="flat", shutters=[(44, 104, 172), (60, 126, 186), (52, 118, 130)],
         balcony="wood", door="flat", arcade="round", awn=((56, 118, 160), LINEN), course="none", under=(196, 188, 172), top="flat", flower=(212, 62, 118), special="blue"),
    dict(name="hellenic", trim=(240, 224, 190), frame=0.09, win=(0.84, 1.56), form="flat", shutters=[(52, 98, 138), (66, 112, 94), (122, 84, 58)],
         balcony="wood", door="round", arcade="round", awn=((60, 118, 156), LINEN), course="none", under=(190, 170, 136), top="flat", flower=(210, 66, 86), special="wood"),
    dict(name="ottoman", trim=(120, 84, 62), frame=0.1, win=(0.72, 1.82), form="flat", shutters=[(104, 70, 54), (128, 88, 64), (84, 60, 50)],
         balcony="none", door="round", arcade="round", awn=((158, 56, 62), LINEN), course="timber", under=(150, 112, 82), top="flat", flower=(196, 70, 74), special="row"),
    dict(name="levantine", trim=(240, 222, 180), frame=0.1, win=(0.78, 1.66), form="round", shutters=[(56, 128, 132), (98, 124, 104), (118, 82, 58)],
         balcony="iron", door="round", arcade="point", awn=((182, 84, 46), LINEN), course="stone", under=(200, 170, 120), top="round", flower=(206, 72, 78), special="trifora"),
    dict(name="maghrebi", trim=(238, 226, 200), frame=0.0, win=(0.56, 0.86), form="round", shutters=[(50, 128, 116), (106, 74, 50), (62, 110, 150)],
         balcony="none", door="shoe", arcade="shoe", awn=((184, 80, 44), LINEN), course="tile", under=(196, 168, 128), top="flat", flower=(210, 74, 120), special="jetty"),
    dict(name="tunisian", trim=(236, 218, 176), frame=0.0, win=(0.62, 0.96), form="flat", shutters=[(42, 116, 186), (58, 132, 196), (46, 104, 158)],
         balcony="none", door="shoe", arcade="shoe", awn=((52, 116, 180), LINEN), course="none", under=(206, 182, 138), top="flat", flower=(212, 62, 118), special="ganaria"),
    dict(name="egyptian", trim=(226, 196, 142), frame=0.07, win=(0.7, 1.2), form="flat", shutters=[(112, 78, 52), (92, 64, 44), (132, 96, 62)],
         balcony="none", door="point", arcade="point", awn=((184, 88, 48), LINEN), course="ablaq", under=(174, 128, 86), top="flat", flower=(204, 74, 74), special="mashrabiya"),
]


def course(t, s, y=0.0):
    """The string course that ties one floor to the next: on the lower edge of the tile."""
    c = s["course"]
    if c == "stone":
        t.shade(0, y - 0.02, BAY, 0.05, 0.3, 0.05)
        t.rect(0, y, BAY, 0.15, s["trim"])
        t.rect(0, y, BAY, 0.045, tone(s["trim"], 0.68))
    elif c == "painted":
        t.rect(0, y, BAY, 0.2, s["trim"], 0.95)
        t.rect(0, y, BAY, 0.05, (120, 96, 84), 0.7)
        for i in range(8):
            t.rect(i * BAY / 8 + 0.06, y + 0.08, BAY / 8 - 0.12, 0.05, (150, 116, 96), 0.75)
    elif c == "ochre":
        t.rect(0, y, BAY, 0.16, s["trim"], 0.95)
    elif c == "timber":
        t.rect(0, y, BAY, 0.17, (98, 68, 50))
        t.rect(0, y + 0.12, BAY, 0.05, (142, 102, 74))
        for i in range(5):
            t.rect(i * BAY / 5 + 0.1, y - 0.02, 0.13, 0.13, (74, 52, 40))
    elif c == "ablaq":
        for i, k in enumerate((0, 0.75, 1.5, 2.25)):
            t.rect(0, k, BAY, 0.36, (150, 78, 52), 0.27)


def lintel(t, s, cx, y, w):
    if s["special"] in ("corbels", "laundry", "trifora", "grille") and s["form"] == "flat":
        t.shade(cx - w / 2 + 0.03, y - 0.05, w, 0.1, 0.4, 0.05)
        t.rect(cx - w / 2, y, w, 0.14, s["trim"])
        t.rect(cx - w / 2, y, w, 0.04, tone(s["trim"], 0.7))
    elif s["special"] == "painted":
        t.poly([(cx - w / 2, y + 0.02), (cx + w / 2, y + 0.02), (cx, y + 0.34)], s["trim"])
        t.poly([(cx - w / 2 + 0.16, y + 0.06), (cx + w / 2 - 0.16, y + 0.06), (cx, y + 0.25)], tone(s["trim"], 0.76))


def upper(s, kind, seed):
    """A bay of a middle floor. 0 open shutters, 1 half closed, 2 balcony, 3 washing."""
    t = Tile()
    stains(t, seed, 0.8)
    course(t, s)
    w, h = s["win"]
    cx = BAY / 2
    small = h < 1.3
    y = 0.95 if small else 0.62 if kind != 2 else 0.32
    if kind == 2 and not small:
        h = min(2.3, h + 0.3)
    color = s["shutters"][(kind + (seed % 2)) % 3]
    shutters = s["frame"] and s["form"] in ("flat", "round") and s["special"] not in ("row",)
    if small and s["special"] != "mashrabiya":
        shutters = True
    if kind == 1:
        window(t, s, cx, y, w, h, s["form"], light=0.5)
        if shutters:
            leaf(t, cx - w / 2, y, w / 2 - 0.01, h, color)
            if seed % 3:
                leaf(t, cx + 0.01, y, w / 2, h, tone(color, 0.93))
            else:
                leaf(t, cx + w / 2 + s["frame"], y, w / 2, h, color)
        else:
            t.rect(cx - w / 2, y, w, h * 0.42, (236, 226, 204), 0.9)
    else:
        window(t, s, cx, y, w, h, s["form"])
        if shutters:
            for d in (-1, 1):
                x = cx - w / 2 - s["frame"] - w / 2 if d < 0 else cx + w / 2 + s["frame"]
                leaf(t, x, y, w / 2, h, tone(color, 1.04 if d < 0 else 0.94))
    lintel(t, s, cx, y + h + s["frame"], w + 0.44)
    if kind == 2:
        balcony(t, s, cx, y, w + 1.15, seed)
    else:
        sill(t, s, cx, y, w + (0.34 if s["frame"] else 0.2))
    if kind == 0 and seed % 2:
        greens(t, cx - w / 2, y, w, 0.2, 16, seed, s["flower"])
    if kind == 3:
        laundry(t, y + 0.42, seed)
    return t


def special(s, seed):
    t = Tile()
    stains(t, seed, 0.7)
    course(t, s)
    k, cx, trim = s["special"], BAY / 2, s["trim"]
    if k in ("trifora", "bifora"):
        n = 3 if k == "trifora" else 2
        form = "ogee" if s["name"] == "venetian" else "round" if s["name"] != "levantine" else "point"
        w = 0.62
        full = n * (w + 0.14) + 0.2
        t.shade(cx - full / 2, 0.4, full + 0.06, 2.35, 0.35, 0.06)
        t.rect(cx - full / 2, 0.44, full, 2.32, trim)
        for i in range(n):
            window(t, dict(s, frame=0), cx + (i - (n - 1) / 2) * (w + 0.14), 0.58, w, 2.02, form, bars=False)
        for i in range(n + 1):
            u = cx + (i - n / 2) * (w + 0.14)
            t.rect(u - 0.05, 0.58, 0.1, 1.3, tone(trim, 1.03))
            t.rect(u - 0.085, 1.78, 0.17, 0.12, tone(trim, 0.9))
        balcony(t, dict(s, balcony="stone" if s["balcony"] != "iron" else "iron", flower=s["flower"]), cx, 0.5, full + 0.22, seed)
    elif k == "painted":
        window(t, s, cx, 0.62, 1.0, 1.86, "flat")
        for d in (-1, 1):
            leaf(t, cx - 0.6 - 0.5 if d < 0 else cx + 0.6, 0.62, 0.5, 1.86, s["shutters"][0])
            t.rect(cx + d * 1.36 - 0.1, 0.22, 0.2, 2.7, trim, 0.9)
            t.rect(cx + d * 1.36 - 0.14, 2.6, 0.28, 0.2, tone(trim, 0.86))
        t.poly(head(cx, 2.56, 1.3, 0.46, "round"), trim)
        t.poly(head(cx, 2.6, 0.9, 0.32, "round"), (196, 150, 128))
        sill(t, s, cx, 0.62, 1.5)
    elif k == "tall":
        window(t, s, cx, 0.34, 1.0, 2.3, "round")
        for d in (-1, 1):
            leaf(t, cx - 0.6 - 0.5 if d < 0 else cx + 0.6, 0.34, 0.5, 1.85, s["shutters"][1])
        balcony(t, s, cx, 0.34, 1.9, seed)
    elif k == "grille":
        window(t, s, cx, 0.5, 1.0, 1.9, "flat", bars=False)
        t.shade(cx - 0.62, 0.2, 1.3, 0.3, 0.45, 0.08)
        for i in range(9):
            t.rect(cx - 0.6 + i * 0.15 - 0.016, 0.42, 0.032, 2.06, (44, 42, 42))
        for y in (0.42, 1.1, 1.8, 2.46):
            t.rect(cx - 0.63, y, 1.26, 0.05, (44, 42, 42))
        greens(t, cx - 0.6, 0.45, 1.2, 0.3, 26, seed, s["flower"])
        t.rect(cx - 0.72, 2.5, 1.44, 0.12, trim)
    elif k in ("laundry", "corbels"):
        window(t, s, cx, 0.34, 1.05, 2.15, "flat")
        for d in (-1, 1):
            leaf(t, cx - 0.64 - 0.5 if d < 0 else cx + 0.64, 0.34, 0.5, 2.15, s["shutters"][0])
        t.poly([(cx - 0.9, 2.6), (cx + 0.9, 2.6), (cx, 2.98)], trim)
        t.poly([(cx - 0.6, 2.66), (cx + 0.6, 2.66), (cx, 2.88)], tone(trim, 0.74))
        balcony(t, s, cx, 0.34, 2.5, seed)
        if k == "laundry":
            laundry(t, 1.1, seed)
    elif k in ("gallarija", "ganaria", "mashrabiya"):
        # An enclosed box of painted timber: glass in Malta, turned screens in Tunis and Cairo.
        c = s["shutters"][seed % 3 if k == "gallarija" else 0]
        x, w, y, h = cx - 0.95, 1.9, 0.28, 2.42
        t.shade(x + 0.05, y - 0.5, w + 0.12, 0.6, 0.6, 0.1)
        for d in (0.18, 1.5):
            t.poly([(x + d, y), (x + d + 0.2, y), (x + d + 0.2, y - 0.42), (x + d + 0.05, y - 0.18)], tone(trim, 0.72))
        t.rect(x, y, w, h, c)
        t.rect(x + w - 0.16, y, 0.16, h, tone(c, 0.72))
        t.rect(x - 0.06, y + h - 0.02, w + 0.12, 0.13, tone(c, 1.3))
        for i in range(4):
            u = x + 0.12 + i * 0.42
            t.rect(u, y + 0.14, 0.34, 0.58, tone(c, 0.76))
            if k == "gallarija":
                t.rect(u, y + 0.9, 0.34, 1.28, GLASS, light=0.9)
                t.rect(u, y + 1.5, 0.34, 0.04, tone(c, 1.1))
                t.rect(u + 0.02, y + 0.92, 0.12, 0.5, (116, 138, 150), 0.5)
            else:
                t.rect(u, y + 0.84, 0.34, 1.36, (38, 28, 26), light=0.75)
                for a in range(6):
                    t.rect(u, y + 0.88 + a * 0.24, 0.34, 0.05, tone(c, 1.05))
                for a in range(4):
                    t.rect(u + 0.03 + a * 0.09, y + 0.84, 0.03, 1.36, tone(c, 1.05))
    elif k == "blue":
        window(t, s, cx, 0.2, 0.86, 1.94, "flat")
        for d in (-1, 1):
            leaf(t, cx - 0.43 - 0.43 if d < 0 else cx + 0.43, 0.2, 0.43, 1.94, s["shutters"][0], slats=False)
        balcony(t, s, cx, 0.2, 2.2, seed)
        greens(t, 0.1, 0.9, 0.7, 1.9, 60, seed, s["flower"])
    elif k == "wood":
        window(t, s, cx, 0.3, 1.0, 2.0, "flat")
        for d in (-1, 1):
            leaf(t, cx - 0.6 - 0.48 if d < 0 else cx + 0.6, 0.3, 0.48, 2.0, s["shutters"][0])
        balcony(t, s, cx, 0.3, 2.6, seed)
        t.rect(0.15, 2.66, 2.8, 0.12, tone(s["shutters"][2], 0.9))
        for u in (0.25, 2.75):
            t.rect(u, 0.3, 0.1, 2.4, tone(s["shutters"][2], 1))
    elif k == "row":
        t.rect(0, 0.62, BAY, 0.09, (142, 104, 78))
        for i in range(3):
            u = 0.52 + i * 1.03
            window(t, s, u, 0.72, 0.68, 1.5, "flat")
            t.rect(u - 0.3, 2.42, 0.6, 0.34, (210, 196, 168), light=0.55)
            t.rect(u - 0.02, 2.42, 0.04, 0.34, (98, 68, 50))
            for j in range(4):
                t.line((u - 0.34, 0.76 + j * 0.13), (u + 0.34, 0.76 + j * 0.13), 0.03, (120, 84, 62))
        t.rect(0, 2.86, BAY, 0.12, (98, 68, 50))
    elif k == "jetty":
        # The upper room of the Casbah leans out over the lane on a row of cedar poles.
        t.shade(0.2, 0.0, 2.8, 0.8, 0.6, 0.12)
        for i in range(8):
            u = 0.34 + i * 0.33
            t.line((u, 0.2), (u + 0.02, 0.84), 0.085, (112, 78, 52))
        t.rect(0.2, 0.84, 2.7, 0.1, (92, 64, 44))
        t.rect(0.2, 0.94, 2.7, 2.16, (255, 251, 240), 0.55)
        for u in (1.0, 2.1):
            window(t, dict(s, frame=0.07, trim=(74, 142, 132)), u, 1.5, 0.52, 0.84, "round", bars=False)
        t.rect(0.2, 2.86, 2.7, 0.12, (62, 128, 116))
    return t


def top(s, kind, seed):
    t = Tile()
    stains(t, seed, 1.0)
    course(t, s)
    cx, trim = BAY / 2, s["trim"]
    tiled = s["name"] not in ("maltese", "aegean", "maghrebi", "tunisian", "egyptian")
    if kind == 0:
        w, h = s["win"]
        h = min(h, 1.36)
        window(t, s, cx, 0.72, w, h, "flat" if s["top"] == "flat" else s["form"])
        if s["frame"] and s["form"] == "flat" and s["special"] != "row":
            for d in (-1, 1):
                leaf(t, cx - w / 2 - s["frame"] - w / 2 if d < 0 else cx + w / 2 + s["frame"], 0.72, w / 2, h, s["shutters"][1])
        sill(t, s, cx, 0.72, w + 0.3)
    elif kind == 1:
        if s["top"] in ("gallery", "round"):
            t.rect(0, 0.72, BAY, 0.12, trim)
            for i in range(3):
                window(t, dict(s, frame=0.07), 0.52 + i * 1.03, 0.84, 0.74, 1.36, "round", bars=False, light=0.7)
        elif s["name"] == "ottoman":
            return special(s, seed)
        else:
            for u in (0.78, 2.3):
                window(t, s, u, 1.05, 0.56, 0.72, "flat")
                sill(t, s, u, 1.05, 0.8)
    else:
        window(t, s, cx, 1.28, 0.62, 0.62, "round" if tiled else "flat", bars=False)
        greens(t, 0.2, 0.2, 0.9, 0.3, 0 if tiled else 14, seed, s["flower"])
        stains(t, seed + 5, 1.2)
    if tiled:
        t.rect(0, 2.98, BAY, 0.12, tone(trim, 0.86))
        t.rect(0, 2.35, BAY, 0.75, (30, 22, 30), 0.42, 0.2)
        for i in range(10):
            t.rect(i * BAY / 10 + 0.08, 2.9, 0.14, 0.13, tone(trim, 0.6))
    else:
        t.rect(0, 2.9, BAY, 0.1, trim)
        t.rect(0, 2.86, BAY, 0.04, tone(trim, 0.62))
        for i in range(3):
            # Clay spouts throw the rain clear of the wall, and leave their mark below.
            u = 0.5 + i * 1.05
            t.poly([(u - 0.05, 2.62), (u + 0.05, 2.62), (u + 0.13, 1.5), (u - 0.1, 1.4)], (84, 66, 50), 0.22, 0.05)
            t.rect(u - 0.06, 2.62, 0.12, 0.12, (166, 104, 70))
    return t


def ground(s, kind, seed):
    t = Tile()
    stains(t, seed, 1.0, True)
    cx, trim = BAY / 2, s["trim"]
    if s["course"] == "ochre":
        t.rect(0, 0, BAY, 0.75, trim, 0.9)
    if s["name"] in ("maghrebi", "tunisian"):
        t.rect(0, 0, BAY, 0.8, s["shutters"][0], 0.32)
    if s["name"] in ("venetian", "dalmatian", "catalan", "sicilian", "levantine", "maltese", "tyrrhenian"):
        for i in range(3):
            for j in range(4):
                t.rect(j * 0.82 - (i % 2) * 0.41 + 0.02, i * 0.32 + 0.02, 0.78, 0.29, tone(trim, 0.84 + 0.1 * ((i * 7 + j * 3) % 3)), 0.8)
    if kind == 0:
        window(t, s, cx, 1.1, 0.78, 0.98, "flat", bars=False)
        for i in range(5):
            t.rect(cx - 0.32 + i * 0.16 - 0.015, 1.06, 0.03, 1.06, (46, 42, 42))
        for y in (1.35, 1.75):
            t.rect(cx - 0.4, y, 0.8, 0.03, (46, 42, 42))
        sill(t, s, cx, 1.1, 1.06)
    elif kind == 1:
        door(t, s, cx)
        # A lamp by the door.
        t.rect(cx + 0.98, 1.95, 0.05, 0.3, (46, 42, 42))
        t.rect(cx + 0.92, 1.72, 0.17, 0.26, (232, 196, 120), light=1.0)
    elif kind == 2:
        arcade(t, s, cx, seed=seed)
    else:
        arcade(t, s, cx, 2.5, 2.3, "flat", True, seed)
        awning(t, s["awn"])
        t.rect(0.4, 0, 2.3, 0.62, (138, 96, 60))
        r = np.random.default_rng(seed)
        for i in range(20):
            c = [(206, 124, 48), (156, 60, 44), (196, 180, 92), (102, 128, 62), (222, 204, 160)][r.integers(5)]
            blob(t, r.uniform(0.5, 2.6), 0.68 + r.uniform(-0.03, 0.12), 0.1, c, 1, r, 0)
    if kind < 3:
        course(t, s, 2.95)
    return t


def flank(s, kind, seed):
    t = Tile()
    stains(t, seed, 1.5)
    cx = 1.35 + 0.25 * (seed % 3)
    if kind == 0:
        w, h = min(0.74, s["win"][0]), min(1.3, s["win"][1])
        window(t, s, cx, 0.9, w, h, s["form"] if s["form"] != "ogee" else "round")
        if s["frame"] and s["special"] != "row":
            leaf(t, cx + w / 2 + s["frame"], 0.9, w / 2, h, s["shutters"][2])
        sill(t, s, cx, 0.9, w + 0.3)
    elif kind == 1:
        patch(t, s, 0.9, 1.2, 0.62, seed)
        patch(t, s, 2.25, 2.35, 0.36, seed + 3)
        stains(t, seed + 9, 1.4)
    else:
        patch(t, s, 2.2, 0.8, 0.42, seed)
        t.shade(0.52, 0, 0.14, BAY, 0.4, 0.05)
        t.rect(0.46, 0, 0.1, BAY, (150, 92, 66) if s["name"] not in ("aegean",) else (236, 232, 220))
        for y in (0.5, 1.55, 2.6):
            t.rect(0.43, y, 0.16, 0.08, (96, 62, 48))
        window(t, s, 1.75, 1.5, 0.42, 0.52, "flat", bars=False)
        greens(t, 0.0, 0.0, 0.5, 1.5, 46, seed, None)
    if s["name"] == "ottoman":
        for a, b in (((0, 0.1), (0, 3.1)), ((0, 0.05), (3.1, 0.05)), ((0, 0.1), (1.0, 2.9)), ((3.1, 0.1), (2.2, 2.9))):
            t.line(a, b, 0.12, (112, 78, 58), 0.85)
    return t


def material(k):
    """Tiles that repeat both ways, 4 m to a side."""
    t = Tile()
    r = np.random.default_rng(500 + k)
    M = BAY  # one tile, whatever it measures on the ground
    dark, pale = (30, 20, 20), (255, 244, 224)
    if k in (0, 2):  # rows of half-round tiles
        cols, rows = 12, 7
        for i in range(cols):
            u = i * M / cols
            w = M / cols
            t.rect(u, 0, w * 0.3, M, dark, 0.52)
            t.rect(u + w * 0.42, 0, w * 0.24, M, pale, 0.26)
            for j in range(rows):
                v = j * M / rows + (0.05 if i % 2 else 0)
                t.rect(u + w * 0.3, v, w * 0.7, 0.05, dark, 0.45)
                a = r.uniform()
                if a < 0.26:
                    t.rect(u + w * 0.3, v, w * 0.7, M / rows, pale if a < 0.13 else (66, 44, 36), r.uniform(0.16, 0.42))
    elif k in (1, 11):  # slates, lead sheets
        rows = 9 if k == 1 else 3
        for j in range(rows):
            v = j * M / rows
            n = 8 if k == 1 else 5
            for i in range(n):
                u = (i + (0.5 if j % 2 else 0)) * M / n
                a = r.uniform(0, 0.3)
                for q in (u, u - M):
                    t.rect(q, v, M / n - 0.02, M / rows, pale if i % 2 else dark, a)
                    t.rect(q, v, 0.025, M / rows, dark, 0.45)
            t.rect(0, v, M, 0.035, dark, 0.5)
    elif k == 3:  # lime terrace with cracks, mats and drying fruit
        for _ in range(9):
            blob(t, r.uniform(0.5, 2.6), r.uniform(0.5, 2.6), r.uniform(0.25, 0.7), dark, 0.13, r, 0.08)
        t.rect(0.5, 0.6, 0.9, 0.55, (176, 92, 62), 0.75)
        t.rect(1.9, 1.7, 0.6, 0.8, (212, 170, 96), 0.7)
        t.line((0, 2.2), (1.6, 3.1), 0.02, dark, 0.4)
    elif k in (4, 5, 7):  # ashlar, rusticated blocks, rubble
        rows = {4: 8, 5: 5, 7: 10}[k]
        for j in range(rows):
            v, h = j * M / rows, M / rows
            n = {4: 5, 5: 3, 7: 8}[k]
            for i in range(n):
                off = 0.5 if j % 2 else 0
                jit = r.uniform(-0.04, 0.04) if k == 7 else 0
                a = r.uniform(0, 0.24)
                for q in ((i + off) * M / n + jit, (i + off) * M / n - M + jit):
                    t.rect(q, v, M / n, h, dark if r.integers(2) else pale, a)
                    t.rect(q, v, 0.028 if k != 5 else 0.05, h, dark, 0.38)
                    if k == 5:
                        t.rect(q + 0.05, v + h - 0.06, M / n - 0.05, 0.05, pale, 0.3)
            t.rect(0, v, M, 0.03 if k != 5 else 0.055, dark, 0.42)
        for _ in range(3):
            x = r.uniform(0.2, 2.9)
            t.poly([(x - 0.15, 3.1), (x + 0.15, 3.1), (x + 0.1, 0), (x - 0.08, 0)], dark, 0.1, 0.08)
    elif k == 6:  # brick
        rows = 20
        for j in range(rows):
            v = j * M / rows
            for i in range(8):
                for q in ((i + (0.5 if j % 2 else 0)) * M / 8, (i + (0.5 if j % 2 else 0)) * M / 8 - M):
                    t.rect(q, v, M / 8, M / rows, dark if r.integers(2) else pale, r.uniform(0, 0.26))
                    t.rect(q, v, 0.03, M / rows, pale, 0.34)
            t.rect(0, v, M, 0.03, pale, 0.36)
    elif k == 8:  # flagstones
        for j in range(6):
            v = j * M / 6
            for i in range(4):
                for q in ((i + 0.37 * (j % 3)) * M / 4, (i + 0.37 * (j % 3)) * M / 4 - M):
                    t.rect(q, v, M / 4, M / 6, dark if r.integers(2) else pale, r.uniform(0, 0.2))
                    t.rect(q, v, 0.03, M / 6, dark, 0.36)
            t.rect(0, v, M, 0.03, dark, 0.38)
    elif k == 9:  # planks
        for j in range(9):
            v = j * M / 9
            t.rect(0, v, M, M / 9, dark if j % 2 else pale, r.uniform(0.05, 0.24))
            t.rect(0, v, M, 0.035, dark, 0.6)
            t.rect(r.uniform(0, 3), v, 0.03, M / 9, dark, 0.6)
    elif k == 10:  # cloth: soft folds
        for i in range(8):
            t.rect(i * M / 8, 0, 0.12, M, dark, 0.2, 0.05)
            t.rect(i * M / 8 + 0.2, 0, 0.1, M, pale, 0.22, 0.05)
    elif k == 12:  # basketwork and sacking
        for i in range(12):
            for j in range(12):
                if (i + j) % 2:
                    t.rect(i * M / 12, j * M / 12, M / 12, M / 12, dark, 0.26)
    elif k == 13:  # weed and salt along the tide
        for _ in range(46):
            x = r.uniform(0, 3.1)
            blob(t, x, r.uniform(0.2, 1.5), r.uniform(0.08, 0.28), (62, 80, 48), 0.55, r, 0.02)
        t.rect(0, 1.5, M, 0.9, pale, 0.16, 0.15)
    return t


def finish(t, seed):
    """Wobble every edge like a loaded brush, break the paint up, then bring it down to size."""
    a = np.asarray(t.paint, dtype=np.float32) / 255
    g = np.asarray(t.glow, dtype=np.float32) / 255
    y, x = np.indices((N, N), dtype=np.float32)
    s = seed % 97
    dx = 2.6 * np.roll(GRAIN[1], s * 5, 1) + 1.2 * np.roll(GRAIN[2], s * 3, 0)
    dy = 2.6 * np.roll(GRAIN[1], s * 7, 0) + 1.2 * np.roll(GRAIN[2], s * 11, 1)
    pre = a.copy()
    pre[..., :3] *= a[..., 3:]
    pre = np.stack([ndimage.map_coordinates(pre[..., c], [y + dy, x + dx], order=1, mode="grid-wrap") for c in range(4)], -1)
    g = ndimage.map_coordinates(g, [y + dy, x + dx], order=1, mode="grid-wrap")
    k = 1 + 0.11 * np.roll(GRAIN[0], s * 9, 1) + 0.09 * np.roll(GRAIN[1], s * 13, 0) + 0.07 * np.roll(GRAIN[2], s * 2, 1)
    pre[..., :3] *= k[..., None]
    pre = pre.reshape(TILE, OVER, TILE, OVER, 4).mean((1, 3))
    alpha = pre[..., 3:]
    color = np.where(alpha > 0.004, pre[..., :3] / np.maximum(alpha, 0.004), 0)
    # Bleed paint into the bare wall, so that filtering finds no black fringe.
    bare = alpha[..., 0] < 0.03
    if bare.any() and not bare.all():
        i, j = ndimage.distance_transform_edt(bare, return_distances=False, return_indices=True)
        color = color[i, j]
    out = np.concatenate([np.clip(color, 0, 1), np.clip(alpha, 0, 1)], -1)
    small = OVER * 2
    g = g.reshape(TILE // 2, small, TILE // 2, small).mean((1, 3))
    # Lamplight spills a little over the reveal and the wall round it.
    spill = ndimage.gaussian_filter(g, 3.4)
    g = np.clip(np.maximum(g, 0.55 * spill), 0, 1)
    return out, g


def row_of(row):
    s, seed = styles[row], 40 * row + 7
    tiles = [ground(s, k, seed + k) for k in range(4)]
    tiles += [upper(s, k, seed + 5 + k) for k in range(4)] + [special(s, seed + 11)]
    tiles += [top(s, k, seed + 14 + k) for k in range(3)] + [flank(s, k, seed + 19 + k) for k in range(3)]
    tiles.append(material(row))
    return [finish(t, seed + col) for col, t in enumerate(tiles)]


sheet = np.zeros((16 * TILE, 16 * TILE, 4), np.float32)
lamps = np.zeros((8 * TILE, 8 * TILE), np.float32)
with Pool(4) as pool:
    rows = pool.map(row_of, range(16))
for row, tiles in enumerate(rows):
    for col, (art, glow) in enumerate(tiles):
        sheet[row * TILE : (row + 1) * TILE, col * TILE : (col + 1) * TILE] = art
        h = TILE // 2
        lamps[row * h : (row + 1) * h, col * h : (col + 1) * h] = glow

out = Path(__file__).parents[2] / "frontend/apps/ocean-lab/public/assets/world"
Image.fromarray((sheet * 255 + 0.5).astype(np.uint8), "RGBA").save(out / "facades.webp", quality=62, alpha_quality=60, method=6)
Image.fromarray((lamps * 255 + 0.5).astype(np.uint8), "L").save(out / "facade-lights.webp", quality=82, method=6)
