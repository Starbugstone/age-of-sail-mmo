"""Muscle contractions along the Kraken's arms, baked into the joint rotations.

Each row gives the start in seconds, transit time, width, bend, sideways
reach and turn of the hook in degrees. A negative transit is a search or
withdrawal initiated at the tip. The returning bend runs up the same arm.
"""

STROKES = {
    # Short arms feel their way ahead of the beak, then brace on the water.
    "Palp.L": (
        (2.60, 1.48, 1.14, 21, -22, 38),
        (5.36, -1.31, 1.02, -28, 16, -45),
        (6.64, 1.84, 1.31, 31, 19, 51),
        (9.04, -1.08, 0.96, -26, -21, 20),
        (11.32, 1.76, 1.20, 32, -14, 41),
        (13.73, 1.19, 1.14, -18, 19, -36),
        (16.15, 1.60, 1.41, 18, -14, 30),
        (19.15, 1.66, 1.35, 29, 21, 34),
        (22.52, -1.27, 1.23, -25, -12, 31),
    ),
    "Palp.R": (
        (3.17, 1.80, 1.25, 27, 18, -45),
        (5.73, 1.54, 1.12, -24, -23, 36),
        (8.47, 1.55, 1.32, 29, -14, 46),
        (10.62, -1.58, 1.61, -22, 16, 25),
        (12.68, 1.53, 1.38, 17, -19, 37),
        (15.25, 1.63, 1.08, -22, 16, -41),
        (17.43, -1.42, 1.15, 26, -18, 34),
        (19.06, 1.77, 1.19, 24, 21, -37),
        (21.35, 1.74, 1.20, -27, -16, 29),
    ),
    # A slow gathering bend, then a smaller bend running back from the
    # hook to the elbow. Leave room for the fast authored lash.
    "Hunter.L": (
        (2.63, 2.56, 1.89, 24, 25, 39),
        (6.38, -1.70, 1.37, -32, -15, 42),
        (7.94, 2.63, 1.54, 27, -22, -39),
        (10.66, 2.58, 1.78, 35, 23, 58),
        (13.42, -1.58, 1.36, -26, 19, 39),
        (18.77, 2.38, 1.73, -23, 18, -34),
        (21.57, 2.46, 1.76, 27, -21, 44),
    ),
    "Hunter.R": (
        (1.81, 2.45, 1.67, -24, -22, 48),
        (4.38, -1.81, 1.49, 28, -19, -56),
        (6.23, 2.81, 1.95, 29, 23, 51),
        (9.27, -1.66, 1.59, 35, -22, -38),
        (11.64, 2.38, 1.66, -22, 16, 39),
        (14.08, 2.59, 1.87, 30, -28, 58),
        (17.36, 2.28, 1.74, -25, 21, -56),
        (21.02, 2.66, 1.80, 27, 14, 46),
    ),
    # Wide arms scull out of phase. The right guard is the last one down.
    "Guard.L": (
        (3.00, 2.35, 1.82, -23, 23, 41),
        (5.74, 2.54, 1.75, 29, -24, 52),
        (8.36, -1.85, 1.63, 23, 16, -45),
        (11.52, 2.37, 1.62, -31, -15, 37),
        (15.28, 2.65, 1.72, 32, 19, -35),
        (18.79, 2.53, 1.82, 25, -25, 48),
        (21.39, -1.81, 1.64, -30, -16, -38),
    ),
    "Guard.R": (
        (2.14, 2.72, 1.78, 22, -23, 42),
        (5.29, -1.95, 1.49, -32, 17, 50),
        (8.67, 2.16, 1.68, 30, -18, -47),
        (12.11, 2.61, 1.85, 19, 24, 55),
        (15.02, -1.61, 1.28, -24, 17, -53),
        (17.45, 2.42, 1.88, 30, -21, 41),
        (20.36, -1.77, 1.72, -21, 14, 31),
        (22.36, 2.84, 1.94, -15, 13, 30),
    ),
    "Crest.L": (
        (2.38, 2.99, 2.15, 20, -23, 56),
        (6.09, 2.37, 1.82, -32, 24, -60),
        (10.24, 2.86, 2.13, 30, -18, 39),
        (13.74, 2.97, 1.79, -24, 21, 52),
        (17.14, -2.04, 1.82, 22, -13, -33),
        (20.46, 2.63, 2.11, 27, 24, 43),
    ),
    "Crest.R": (
        (1.62, 2.96, 1.89, 25, 12, 33),
        (5.10, -2.27, 2.06, 30, 19, -48),
        (8.53, 2.66, 2.19, -28, 16, 38),
        (11.54, 3.12, 1.78, 29, -19, 54),
        (15.23, 2.76, 2.20, 23, 22, 38),
        (18.94, -2.20, 1.73, -26, -15, 48),
        (21.58, 2.44, 1.97, 28, 20, -41),
    ),
}


def bell(x):
    return max(0, 1 - x * x) ** 3


def contraction(name, u, t):
    """A rolling bend with an off-axis return, like turning a palm over.

    The centreline reverses direction after the thick part of the bend.
    The cups turn first, then the wrist sweeps sideways. The narrower
    end can curl back without having to pitch the entire arm upwards.
    """
    bend = sweep = roll = 0
    for start, transit, width, lift, side, hook in STROKES[name]:
        arrival = start + transit * (u if transit > 0 else u - 1)
        x = (t - arrival) / width
        if not -1.4 < x < 1.9:
            continue
        bend += lift * (bell(x) - 0.71 * bell(x - 0.81))
        bend += hook * u**5 * bell(x - 0.19)
        sweep += side * (bell(x - 0.28) - 0.67 * bell(x + 0.54))
        roll += side * (bell(x + 0.24) - 0.75 * bell(x - 0.65))
    weight = 0.24 + 0.86 * u
    return weight * bend, weight * sweep, weight * roll
