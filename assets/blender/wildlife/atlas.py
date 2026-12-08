"""Brushed swatches with directional plumage, guard hair, skin and fin-whale throat grooves."""

import numpy as np

# sRGB endpoints are dry-brush shadow and light colours, in the same daylight as the ships.
SWATCHES = {
    "ivory": ("bcbcaf", "efece0", "feather"),
    "mantle": ("697783", "a2abb2", "feather"),
    "slate": ("414c55", "6c7679", "feather"),
    "flight": ("252a30", "424449", "primary"),
    "white-tip": ("d1d1c5", "eeece2", "primary"),
    "cream": ("b4a997", "e0d9c6", "feather"),
    "shag": ("252e2e", "424a42", "feather"),
    "bronze": ("353b33", "64634c", "feather"),
    "quill": ("252e30", "484c43", "primary"),
    "buff": ("837865", "aea28a", "feather"),
    "ochre": ("917237", "ccb369", "skin"),
    "gape": ("a28139", "d0ac56", "skin"),
    "red": ("914833", "b45b3a", "skin"),
    "horn": ("4a453b", "938673", "horn"),
    "eye": ("17191a", "272727", "skin"),
    "jade": ("567664", "90a68c", "skin"),
    "amber": ("88794e", "baab76", "skin"),
    "heron": ("657785", "99a5ad", "feather"),
    "plume": ("353d47", "535b64", "primary"),
    "dove": ("8a857a", "bdb8a8", "feather"),
    "sepia": ("47463e", "716d5f", "feather"),
    "leg": ("58584a", "8a8872", "skin"),
    "dorsal": ("495c62", "73838a", "skin"),
    "flank": ("78898d", "9aaaa8", "skin"),
    "milk": ("acb6b0", "d1d4c6", "skin"),
    "lip": ("3c4849", "536261", "skin"),
    "whaleback": ("3d4c53", "53636a", "skin"),
    "whaleside": ("657477", "8e9897", "skin"),
    "pleat": ("a1a79d", "cbcdbd", "pleat"),
    "fin": ("515b5c", "738181", "skin"),
    "seal": ("625e55", "898475", "fur"),
    "seal-light": ("a29b89", "c8c0ab", "fur"),
    "seal-dark": ("474741", "65665b", "skin"),
    "muzzle": ("b6ac93", "d1c6ae", "fur"),
    "umber": ("6b5741", "988065", "fur"),
    "goat": ("a3947b", "d3c4a7", "fur"),
    "sock": ("524d45", "776d5c", "fur"),
    "beard": ("b2a58e", "ddd1b9", "fur"),
    "hoof": ("443f37", "6e6552", "horn"),
    "ear": ("947e70", "b4a18e", "skin"),
    "leather": ("634735", "85674a", "skin"),
    "bell": ("857140", "b5a16b", "horn"),
}
# Pixel rectangles in the shipped atlas, with an independent palette for each animal.
BIRD_SKIN = "ivory mantle flight white-tip ochre horn eye amber lip red"
RECT = {
    "fin-whale": (0, 0, 1024, 160, "whaleback whaleside pleat fin milk lip eye"),
    "bottlenose-dolphin": (0, 160, 384, 192, "dorsal flank milk fin lip eye"),
    "monk-seal": (384, 160, 384, 192, "seal seal-light seal-dark muzzle horn eye"),
    "goat": (768, 160, 256, 192, "goat umber sock beard horn hoof ear leather bell amber eye"),
    "yellow-legged-gull": (0, 352, 256, 192, BIRD_SKIN),
    "scopolis-shearwater": (256, 352, 256, 192, "sepia cream ivory flight ochre ear horn eye lip"),
    "mediterranean-shag": (512, 352, 256, 192, "shag bronze quill gape horn jade eye lip"),
    "grey-heron": (
        768,
        352,
        256,
        192,
        "ivory heron cream dove plume slate ochre leg amber eye lip",
    ),
}


def islands(name):
    x, y, w, h, words = RECT[name]
    parts = words.split()
    bird = name in ("yellow-legged-gull", "mediterranean-shag", "scopolis-shearwater", "grey-heron")
    # The long axis of the body and the wing each unwrap continuously, including both flanks.
    body_width = w // 2 if bird else w * 5 // 8
    rect = {"pelt": (x, y, x + body_width, y + h)}
    if bird:
        rect["wing"] = (x + body_width, y, x + w, y + h // 2)
    small_y = y + h // 2 if bird else y
    sh = h // 2 if bird else h
    cols = 4 if bird else 3
    rows = (len(parts) + cols - 1) // cols
    for i, word in enumerate(parts):
        rect[word] = (
            x + body_width + (i % cols) * (w - body_width) // cols,
            small_y + (i // cols) * sh // rows,
            x + body_width + (i % cols + 1) * (w - body_width) // cols,
            small_y + (i // cols + 1) * sh // rows,
        )
    return rect


def uv(rect, patch, u, v):
    x0, y0, x1, y1 = rect[patch]
    return ((x0 + 4 + (x1 - x0 - 8) * u) / 1024, 1 - (y0 + 4 + (y1 - y0 - 8) * (1 - v)) / 1024)


def swatch(name):
    low, high, _ = SWATCHES[name]
    return (
        np.frombuffer(bytes.fromhex(low), dtype=np.uint8).astype(float) * 0.47
        + np.frombuffer(bytes.fromhex(high), dtype=np.uint8) * 0.53
    ) / 255


def fade(a, b, value):
    t = np.clip((value - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def glaze(base, pigment, weight):
    return base + (swatch(pigment) - base) * np.asarray(weight)[..., None]


def coat(name, x, y, wash, wing):
    height = np.sin(2 * np.pi * y)
    # A low-frequency broken wash varies pigment under the smaller strokes.
    grain = 0.075 * (wash - 0.47) + 0.009 * np.cos(23 * x + 11 * np.sin(7 * y))
    if name in ("yellow-legged-gull", "mediterranean-shag", "scopolis-shearwater", "grey-heron"):
        back, belly, quill = {
            "yellow-legged-gull": ("mantle", "ivory", "flight"),
            "mediterranean-shag": ("bronze", "shag", "quill"),
            "scopolis-shearwater": ("sepia", "ivory", "flight"),
            "grey-heron": ("heron", "cream", "plume"),
        }[name]
        if wing:
            upper = fade(-0.17, 0.23, height)
            base = glaze(swatch(belly), back, upper)
            base = glaze(base, quill, fade(0.63, 0.91, x + 0.07 * np.cos(2 * np.pi * y)))
            if name == "yellow-legged-gull":
                base = glaze(
                    base, "ivory", 0.88 * fade(0.74, 0.97, x) * fade(0.42, 0.14, abs(height - 0.05))
                )
            # Imbricated coverts give way to long overlapping primaries near the tip.
            feather = np.mod(x * 12 + 0.5 * np.floor(y * 10), 1) - 0.5
            edge = np.mod(y * 10 + 0.56 * (feather * 2) ** 2, 1)
            grain += (
                upper
                * (1 - fade(0.42, 0.78, x))
                * (
                    0.044 * np.exp(-(((edge - 0.76) / 0.14) ** 2))
                    - 0.049 * np.exp(-(((edge - 0.96) / 0.07) ** 2))
                )
            )
            grain += 0.023 * fade(0.40, 0.81, x) * np.cos(92 * y + 9 * x)
        else:
            base = glaze(swatch(belly), back, fade(0.07, 0.55, height) * (1 - fade(0.44, 0.67, x)))
            if name == "scopolis-shearwater":
                base = glaze(base, "sepia", fade(0.53, 0.71, x) * fade(-0.42, 0.09, height))
            if name == "grey-heron":
                base = glaze(
                    base,
                    "plume",
                    fade(0.64, 0.83, x) * fade(0.16, 0.29, height) * (1 - fade(0.48, 0.62, height)),
                )
            grain += 0.013 * np.cos(100 * x + 17 * abs(height)) * (1 - fade(0.66, 0.93, x))
    elif name in ("bottlenose-dolphin", "fin-whale"):
        whale = name == "fin-whale"
        base = glaze(
            swatch("milk"),
            "whaleside" if whale else "flank",
            fade(-0.78, -0.13, height + 0.16 * np.sin(8 * x)),
        )
        base = glaze(
            base,
            "whaleback" if whale else "dorsal",
            fade(-0.09, 0.49, height + 0.11 * np.sin(5 * x) - 0.12 * x),
        )
        if whale:
            # Finner's right mandibular wash and longitudinal folds under the throat.
            jaw = (
                fade(0.55, 0.85, x)
                * fade(0.18, -0.34, height)
                * fade(-0.1, -0.8, np.cos(2 * np.pi * y))
            )
            base = glaze(base, "milk", jaw)
            grain -= (
                0.055
                * fade(0.42, 0.69, x)
                * fade(-0.28, -0.85, height)
                * np.exp(-(((np.mod(y * 52 + 0.75 * np.sin(4 * x), 1) - 0.5) / 0.14) ** 2))
            )
        else:
            base = glaze(
                base, "lip", 0.27 * fade(0.59, 0.78, x) * fade(0.18, 0, abs(height - 0.05))
            )
    elif name == "monk-seal":
        base = glaze(
            swatch("seal-light"), "seal", fade(-0.74, -0.08, height + 0.10 * np.sin(8 * x))
        )
        base = glaze(base, "muzzle", fade(0.80, 0.98, x) * fade(0.61, -0.14, height))
        grain += 0.013 * np.cos(85 * y + 7 * np.sin(10 * x))
    else:
        base = glaze(
            swatch("goat"), "umber", fade(0.12, 0.95, height + 0.30 * np.sin(9 * x + 2 * y))
        )
        base = glaze(base, "sock", 0.80 * fade(0.83, 0.99, x) * fade(0.46, -0.08, height))
        grain += 0.031 * np.sin(123 * y + 12 * x + 3 * np.sin(8 * x))
    return np.clip(base + grain[:, :, None], 0, 1)


def paint(path):
    # Work in sRGB at double resolution; a box filter integrates four brush samples per final texel.
    pixels = np.full((2048, 2048, 3), 0.38, dtype=np.float32)
    for name in RECT:
        for i, (patch, (x0, y0, x1, y1)) in enumerate(islands(name).items()):
            dark, light, grain = SWATCHES.get(patch, SWATCHES["ivory"])
            w, h = 2 * (x1 - x0), 2 * (y1 - y0)
            yy, xx = np.mgrid[:h, :w]
            y = 1 - np.clip((yy - 8) / (h - 16), 0, 1)
            x = np.clip((xx - 8) / (w - 16), 0, 1)
            rng = np.random.default_rng(1807 + i)
            # Wash first, then a broken directional stroke and a short dry-brush grain.
            wash = (
                0.49
                + 0.13 * np.sin(9 * x + 2 * np.sin(6 * y))
                + 0.09 * np.cos(13 * y - 3 * x)
                + 0.035 * rng.normal(size=x.shape)
            )
            if grain in ("feather", "primary"):
                rows = 5 if grain == "feather" else 1
                course = np.floor(x * rows)
                edge = np.mod(y * (6 if rows > 1 else 4) + course * 0.5, 1) - 0.5
                scallop = (x * rows + 0.58 * edge**2 * 4) % 1
                wash += 0.15 * np.exp(-(((scallop - 0.81) / 0.10) ** 2)) - 0.18 * np.exp(
                    -(((scallop - 0.98) / 0.045) ** 2)
                )
                wash += 0.07 * np.cos(123 * x + 28 * abs(edge))
            elif grain == "fur":
                wash += (
                    0.13
                    * np.cos(164 * y + 10 * np.sin(4 * x + y) + 6 * x)
                    * (0.5 + 0.5 * np.cos(17 * x + 12 * y))
                )
            elif grain == "pleat":
                wash -= 0.34 * np.exp(
                    -(((np.mod(y * 9 + 0.18 * np.sin(5 * x), 1) - 0.5) / 0.105) ** 2)
                )
            elif grain == "horn":
                wash += 0.12 * np.cos(52 * x + 2 * np.sin(12 * y))
            a = np.array(list(bytes.fromhex(dark))) / 255
            b = np.array(list(bytes.fromhex(light))) / 255
            colour = a + (b - a) * np.clip(wash, 0, 1)[:, :, None]
            if patch in ("pelt", "wing"):
                colour = coat(name, x, y, wash, patch == "wing")
            # Replicate the edge pigment through the entire seam gutter.
            colour[:8] = colour[8]
            colour[-8:] = colour[-9]
            colour[:, :8] = colour[:, 8:9]
            colour[:, -8:] = colour[:, -9:-8]
            pixels[y0 * 2 : y1 * 2, x0 * 2 : x1 * 2] = colour
    rgb = np.round(255 * pixels.reshape(1024, 2, 1024, 2, 3).mean(axis=(1, 3))).astype("u1")
    # Deterministic RGB8 PNG; one sRGB chunk, no date, alpha channel or editor metadata.
    import struct, zlib

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    scanlines = b"".join(b"\0" + row.tobytes() for row in rgb)
    path.write_bytes(
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", struct.pack(">IIBBBBB", 1024, 1024, 8, 2, 0, 0, 0))
        + chunk(b"sRGB", b"\0")
        + chunk(b"IDAT", zlib.compress(scanlines, 9))
        + chunk(b"IEND", b"")
    )
