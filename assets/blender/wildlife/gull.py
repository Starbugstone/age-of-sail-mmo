"""Adult yellow-legged gull: heavy gonydeal bill, pale mantle and primary mirrors."""

name = "gull"
length = 0.58
span = 1.40
body = [
    (-0.25, 0.01, 0.042, 0.03),
    (-0.22, 0.013, 0.087, 0.067),
    (-0.13, 0.026, 0.13, 0.113),
    (-0.005, 0.028, 0.147, 0.138),
    (0.11, 0.04, 0.143, 0.142),
    (0.19, 0.068, 0.107, 0.116),
    (0.23, 0.129, 0.084, 0.085),
    (0.27, 0.17, 0.091, 0.085),
    (0.322, 0.176, 0.085, 0.081),
    (0.362, 0.158, 0.057, 0.055),
    (0.376, 0.15, 0.043, 0.033),
]
rest = [(y + 0.019 * max(0, i - 5), z - 0.015 * max(0, i - 5)) for i, (z, y, *_) in enumerate(body)]
wing = [
    (0, 0.15, 0.32, 0.052),
    (0.21, 0.17, 0.34, 0.075),
    (0.48, 0.18, 0.29, 0.098),
    (0.64, 0.13, 0.235, 0.079),
    (0.83, 0.03, 0.164, 0.054),
    (1, -0.12, 0.011, 0.033),
]
bill = 0.128
bill_height = 0.028
bill_width = 0.039
hook = 0.013
eye = 0.011
tail = 0.245
leg = 0.092
leg_radius = 0.008
head, back, belly, cover, under, tip, tail_colour = (
    "ivory",
    "mantle",
    "ivory",
    "mantle",
    "ivory",
    "flight",
    "ivory",
)
bill_colour, leg_colour, iris = "ochre", "ochre", "amber"
