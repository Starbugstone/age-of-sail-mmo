"""Scopoli's shearwater: long bowed wings, white belly, dusky hood and a tubular nostril."""

name = "shearwater"
length = 0.50
span = 1.18
body = [
    (-0.28, 0.018, 0.032, 0.026),
    (-0.22, 0.018, 0.075, 0.055),
    (-0.135, 0.024, 0.112, 0.085),
    (-0.008, 0.029, 0.123, 0.11),
    (0.105, 0.033, 0.121, 0.112),
    (0.19, 0.049, 0.094, 0.084),
    (0.235, 0.087, 0.073, 0.07),
    (0.28, 0.11, 0.08, 0.072),
    (0.325, 0.111, 0.075, 0.066),
    (0.36, 0.09, 0.045, 0.04),
    (0.378, 0.084, 0.032, 0.023),
]
rest = [(y + 0.010 * max(0, i - 5), z - 0.008 * max(0, i - 5)) for i, (z, y, *_) in enumerate(body)]
wing = [
    (0, 0.128, 0.26, 0.02),
    (0.22, 0.10, 0.243, 0.07),
    (0.47, 0.092, 0.218, 0.14),
    (0.66, 0.035, 0.166, 0.11),
    (0.86, -0.055, 0.105, 0.077),
    (1, -0.171, 0.012, 0.052),
]
bill = 0.124
bill_height = 0.021
bill_width = 0.025
hook = 0.019
eye = 0.010
tail = 0.19
leg = 0.075
leg_radius = 0.008
head, back, belly, cover, under, tip, tail_colour = (
    "sepia",
    "sepia",
    "cream",
    "sepia",
    "ivory",
    "flight",
    "sepia",
)
bill_colour, leg_colour, iris = "ochre", "ear", "horn"
