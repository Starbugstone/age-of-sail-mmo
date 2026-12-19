"""Brushed swatches with directional plumage, guard hair, skin and fin-whale throat grooves."""

import numpy as np

# sRGB pigment ranges. Light and wet sky reflection are applied by the scene.
SWATCHES = {
    "indigo": ("0c182b", "253d55", "skin"),
    "silver": ("92adbb", "d5dbd2", "skin"),
    "cobalt": ("08223d", "1267a2", "skin"),
    "bluegrey": ("3576a3", "7ebec9", "skin"),
    "dorsal-blue": ("061629", "204e78", "skin"),
    "charcoal": ("151c24", "3e4650", "skin"),
    "pewter": ("465362", "8f8780", "skin"),
    "fluke": ("192636", "424b56", "skin"),
    "ivory": ("9d9c94", "cdcac1", "feather"),
    "mantle": ("505760", "7a828b", "feather"),
    "slate": ("353c47", "545e66", "feather"),
    "flight": ("18181c", "38363a", "primary"),
    "white-tip": ("b4b3ad", "d6d3c8", "primary"),
    "cream": ("9d9a8f", "c5c1b2", "feather"),
    "shag": ("0d1214", "1d2524", "feather"),
    "bronze": ("131917", "303126", "feather"),
    "quill": ("111417", "242622", "primary"),
    "buff": ("837865", "aea28a", "feather"),
    "ochre": ("8d6a2b", "c9a94f", "skin"),
    "gape": ("705521", "a48a41", "skin"),
    "red": ("914833", "b45b3a", "skin"),
    "horn": ("322e29", "6b604e", "horn"),
    "eye": ("0b0c0e", "18191a", "skin"),
    "jade": ("344d3e", "61715a", "skin"),
    "amber": ("685b38", "95865a", "skin"),
    "heron": ("475562", "71818d", "feather"),
    "plume": ("222832", "39424f", "primary"),
    "dove": ("655f58", "918d80", "feather"),
    "sepia": ("342d28", "534b40", "feather"),
    "leg": ("444238", "6b6955", "skin"),
    "dorsal": ("202937", "37465c", "skin"),
    "flank": ("435062", "6c7b8b", "skin"),
    "milk": ("849099", "b6b7b3", "skin"),
    "lip": ("20242d", "353a45", "skin"),
    "whaleback": ("1d252d", "364049", "skin"),
    "whaleside": ("394449", "5c6669", "skin"),
    "pleat": ("797b74", "a7a79a", "pleat"),
    "fin": ("2c353f", "47515a", "skin"),
    "seal": ("423a36", "635750", "fur"),
    "seal-light": ("99978b", "c4c2b6", "fur"),
    "seal-dark": ("252323", "3b3634", "skin"),
    "muzzle": ("87837a", "aba99f", "fur"),
    "umber": ("44392e", "655341", "fur"),
    "goat": ("6b5b4b", "8b7861", "fur"),
    "sock": ("39332e", "534939", "fur"),
    "beard": ("292320", "554235", "fur"),
    "tail": ("796959", "a29279", "fur"),
    "hoof": ("302e2a", "484139", "horn"),
    "ear": ("685447", "8b7361", "skin"),
    "leather": ("493527", "654b36", "skin"),
    "bell": ("66542f", "8a7448", "horn"),
}
# Pixel rectangles in the shipped atlas, with an independent palette for each animal.
BIRD_SKIN = "ivory mantle flight white-tip ochre horn eye amber lip red"
RECT = {
    "striped-dolphin": (384, 544, 320, 192, "indigo flank milk fin lip eye"),
    "blue-shark": (704, 544, 320, 192, "cobalt bluegrey silver milk lip eye dorsal-blue"),
    "sperm-whale": (0, 736, 1024, 288, "charcoal pewter lip eye milk fluke"),
    "fin-whale": (0, 0, 1024, 160, "whaleback whaleside pleat fin milk lip eye"),
    "bottlenose-dolphin": (0, 160, 384, 192, "dorsal flank milk fin lip eye"),
    "monk-seal": (384, 160, 384, 192, "seal seal-light seal-dark muzzle horn eye"),
    "goat": (768, 160, 256, 192, "goat umber beard tail horn hoof ear leather bell amber eye"),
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
            if name == "scopolis-shearwater":
                # The vane turns around the leading edge at v=0 and the trailing edge at v=0.5.
                trailing = fade(0.52, 0.96, -np.cos(2 * np.pi * y))
                base = glaze(base, "flight", 0.87 * trailing)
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
                # A continuous hood and mantle meet the white breast at cheek level.
                base = glaze(
                    swatch("ivory"), "sepia", fade(-0.25, 0.11, height + 0.12 * np.cos(7 * x))
                )
            if name == "grey-heron":
                base = glaze(
                    base,
                    "plume",
                    fade(0.64, 0.83, x) * fade(0.16, 0.29, height) * (1 - fade(0.48, 0.62, height)),
                )
            grain += 0.013 * np.cos(100 * x + 17 * abs(height)) * (1 - fade(0.66, 0.93, x))
    elif name == "striped-dolphin":
        # A pale shoulder flame cuts into the cape. Two dark lines fork near the eye,
        # one to the tail stock, the shorter one down to the leading edge of the flipper.
        cape = 0.28 + 0.50 * np.exp(-((x - 0.43) / 0.125) ** 2)
        base = glaze(swatch("milk"), "flank", fade(-0.42, 0.20, height))
        base = glaze(base, "indigo", fade(cape - 0.09, cape + 0.04, height))
        flame = 0.13 + 0.49 * np.exp(-((x - 0.43) / 0.115) ** 2)
        blaze = fade(0.25, 0.025, abs(height - flame)) * fade(0.30, 0.455, x) * fade(0.69, 0.57, x)
        base = glaze(base, "silver", blaze)
        # A cool sheen on the upper shoulder separates the cape from the swept fin.
        grain += 0.068 * fade(0.99, 0.78, height) * fade(0.43, 0.76, height) * (0.5 + wash)
        mask = fade(0.10, 0.45, x) * fade(0.76, 0.59, x)
        line = 0.12 - 0.46 * np.sin(4.5 * (0.57 - x))
        fork = fade(0.19, 0.04, abs(height - 0.11 - 7 * (x - 0.56))) * fade(0.43, 0.55, x) * fade(0.58, 0.54, x)
        stripe = fade(0.16, 0.065, abs(height - line))
        base = glaze(base, "indigo", mask * np.maximum(stripe, fork))
    elif name == "blue-shark":
        base = glaze(swatch("milk"), "bluegrey", fade(-0.54, -0.23, height + 0.07 * np.cos(13 * x)))
        base = glaze(base, "cobalt", fade(0.04, 0.65, height))
        base = glaze(base, "dorsal-blue", fade(0.64, 0.99, height))
        line = height - 0.32 - 0.09 * np.sin(8 * x)
        base = glaze(base, "silver", 0.58 * np.exp(-(line / 0.095) ** 2) * fade(0.98, 0.7, x))
        grain += 0.052 * np.cos(14 * height - 5 * x + 0.8 * wash) * fade(0.06, 0.43, height)
        grain += 0.15 * (wash - 0.45) * fade(0.04, 0.85, height)
    elif name == "sperm-whale":
        base = glaze(swatch("pewter"), "charcoal", fade(-0.92, 0.24, height))
        # Uneven corrugations across the flanks fade into smoother skin on the forehead.
        folds = 110 * x + 3 * height + 1.65 * np.sin(32 * x + 5 * height) + 1.6 * wash
        grain += (0.031 * np.sin(folds) + 0.016 * np.sin(2 * folds)) * fade(0.68, 0.49, x)
        grain += (0.12 * (wash - 0.47) + 0.011 * np.sin(folds * 2.67)) * fade(-0.6, 0.2, height)
        # A lighter cheek, weathered brow and a cold highlight above the jaw.
        cheek = fade(0.47, 0.65, x) * fade(0.98, 0.78, x) * np.exp(-((height - 0.02) / 0.41) ** 2)
        base = glaze(base, "pewter", 0.44 * cheek)
        flecks = np.sin(196 * x + 319 * y + 22 * wash) * np.cos(170 * y - 64 * x)
        grain += 0.12 * fade(0.62, 0.94, x) * fade(0.26, 0.92, flecks)
        grain += 0.05 * np.exp(-((height + 0.49 - 0.08 * np.sin(12 * x)) / 0.075) ** 2) * fade(0.5, 0.76, x)
        # Broken, pale sucker scars and old rake marks, different on each cheek.
        # Work in the unwrapped circumference so that marks also cross the crown.
        for u, v, r in (
            (0.64, 0.119, 0.014), (0.657, 0.137, 0.011), (0.62, 0.098, 0.009),
            (0.73, 0.335, 0.012), (0.704, 0.32, 0.016), (0.685, 0.293, 0.010),
            (0.51, 0.23, 0.012), (0.538, 0.208, 0.009), (0.39, 0.376, 0.011),
        ):
            radius = np.hypot(x - u, (y - v) * 0.54) + 0.007 * (wash - 0.5)
            worn = fade(0.30, 0.68, wash + 0.15 * np.sin(260 * x + 87 * y))
            grain += (0.022 + 0.11 * worn) * np.exp(-((radius - 0.77 * r) / 0.0026) ** 2)
        for u, v, slope, span in (
            (0.76, 0.19, 0.74, 0.057), (0.77, 0.177, 0.69, 0.036),
            (0.65, 0.39, -0.87, 0.041), (0.46, 0.134, 1.1, 0.044),
        ):
            distance = (y - v) - slope * (x - u) - 0.004 * np.sin(90 * x)
            grain += 0.28 * wash * np.exp(-(distance / 0.004) ** 2 - ((x - u) / span) ** 2)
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
        # Continuous charcoal saddle over taupe sides. The ventral blaze broadens below
        # the ribs and again at the throat, with a narrow darker waist between the two.
        base = glaze(swatch("seal"), "seal-dark", fade(0.06, 0.64, height))
        belly = np.exp(-(((x - 0.44) / 0.25) ** 4))
        throat = np.exp(-(((x - 0.79) / 0.15) ** 4))
        boundary = -0.84 + 0.57 * belly + 0.97 * throat + 0.035 * np.sin(24 * x)
        base = glaze(base, "seal-light", fade(boundary + 0.15, boundary - 0.10, height))
        base = glaze(base, "muzzle", fade(0.84, 0.97, x) * fade(0.37, -0.03, height))
        grain += 0.006 * np.cos(85 * y + 7 * np.sin(10 * x))
    else:
        base = glaze(
            swatch("goat"), "umber", fade(0.12, 0.95, height + 0.30 * np.sin(9 * x + 2 * y))
        )
        base = glaze(base, "sock", 0.80 * fade(0.83, 0.99, x) * fade(0.46, -0.08, height))
        grain += 0.005 * np.sin(123 * y + 12 * x + 3 * np.sin(8 * x))
    return np.clip(base + grain[:, :, None], 0, 1)


def goat_hair(colour, patch, rng):
    """Short tapered brush marks in the direction the hair grows, in double-resolution pixels."""
    # The Y axis wraps around each section. Wrap strokes too, before extending the gutter.
    skin = colour[8:-8, 8:-8]
    h, w = skin.shape[:2]
    count = {"pelt": 760, "goat": 72, "beard": 64}[patch]
    for _ in range(count):
        u, v = rng.random(2)
        if patch == "pelt":
            # Hair sweeps aft and down the sides, becoming shorter across the face.
            length = rng.uniform(8, 25) * (1 - 0.55 * fade(0.62, 0.90, u))
            dx = -length
            dy = length * np.cos(2 * np.pi * v) * (0.25 + 0.88 * np.sin(np.pi * u) ** 2)
        else:
            # The leg and beard islands both run from root to tip along U.
            dx = rng.uniform(6, 16)
            dy = dx * (0.18 * np.sin(2 * np.pi * v) + rng.uniform(-0.15, 0.15))
        x0, y0 = u * w, v * h
        radius = rng.uniform(0.75, 2.0)
        x = np.arange(max(0, int(x0 + min(dx, 0)) - 3), min(w, int(x0 + max(dx, 0)) + 4))
        y = np.arange(int(y0 + min(dy, 0)) - 3, int(y0 + max(dy, 0)) + 4)
        along = (x - x0) / dx
        distance = y[:, None] - (y0 + along * dy)
        taper = np.sin(np.pi * np.clip(along, 0, 1))
        stroke = taper * np.exp(-((distance / (0.45 + radius * taper)) ** 2))
        pigment = rng.uniform(-0.095, 0.105)
        skin[(y % h)[:, None], x] += (pigment * stroke)[..., None]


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
            elif patch in ("dorsal-blue", "fluke", "indigo", "cobalt"):
                # Light catches the narrow rim of the airfoils, with a worn
                # trailing margin and fine streaks drawn down the blade.
                edge = abs(np.cos(2 * np.pi * y))
                wear = 0.65 + 0.35 * np.cos(60 * x + 2.8 * wash)
                rim = fade(0.86, 0.997, edge) * (0.14 + 0.24 * wear)
                tip = fade(0.76, 0.98, x) * 0.32
                colour = glaze(colour, "silver", np.maximum(rim, tip))
                colour += (0.014 * np.sin(93 * x + 9 * edge + 3 * wash))[..., None]
            elif name == "blue-shark" and patch == "bluegrey":
                # The upper caudal lobe is as dark as the back, with only
                # a narrow silver edge visible when it breaks the surface.
                colour = glaze(colour, "cobalt", fade(0.10, 0.81, x))
                colour = glaze(colour, "silver", 0.34 * fade(0.88, 1, np.cos(2 * np.pi * y)))
            elif name == "goat" and patch == "goat":
                # The thigh picks up the belly pigment, grading into a dark stocking below the knee.
                colour = glaze(colour, "sock", fade(0.39, 0.73, x + 0.045 * np.cos(2 * np.pi * y)))
                # Ochre guard hair over the front of the cannon, with umber flecks at the hock.
                ridge = np.maximum(0, np.cos(2 * np.pi * y + 0.45))
                colour = glaze(colour, "umber", 0.42 * ridge * np.exp(-(((x - 0.54) / 0.14) ** 2)))
                colour += (0.036 * ridge**3 * np.exp(-(((x - 0.76) / 0.21) ** 2)))[..., None]
            if name == "goat" and patch in ("pelt", "goat", "beard"):
                goat_hair(colour, patch, rng)
                colour = np.clip(colour, 0, 1)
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
