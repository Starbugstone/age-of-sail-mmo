"""An inquisitive surfacing, a false lead, a lunge from the opposite shoulder and a dive.

All poses are authored in metres, +Y up, the creature looking towards -Z.
A pose describes the direction of the tangent along an inextensible arm.
Curvature travels along each chain, with weight transferred across the body.
"""

from functools import lru_cache
from math import cos, degrees, radians, sin, sqrt, tanh, tau

import numpy as np

from contractions import contraction

FPS = 24
SECONDS = 28
ROOT = "Crown"
MANTLE = "Mantle"
JAW = "Mandible"
TIP = "HoodTip"
TIP_ORIGIN = (0, 14.58, 4.62)
FIN_RAYS = ((3.15, 8.6, 1.8), (3.64, 10.2, 2.92), (3.16, 11.8, 4.16), (1.96, 13.4, 5.52))

# Shoulder, total length, radius and number of articulated links.
ARMS = (
    (1.42, 1.65, -3.08, 16.8, 1.37, 14),
    (3.09, 1.20, -1.87, 30.2, 1.75, 22),
    (3.46, 1.19, 0.58, 24.7, 1.67, 18),
    (2.31, 1.11, 2.77, 27.2, 1.52, 20),
)


def mix(a, b, t):
    return a + (b - a) * t


def clamp(t):
    return max(0, min(1, t))


def rise(lo, hi, x):
    t = clamp((x - lo) / (hi - lo))
    return t * t * (3 - 2 * t)


def pulse(a, b, c, d, x):
    return rise(a, b, x) * (1 - rise(c, d, x))


def profile(values, u):
    k = (len(values) - 1) * clamp(u)
    i = min(len(values) - 2, int(k))
    p = values[max(0, i - 1)]
    a, b = values[i : i + 2]
    q = values[min(len(values) - 1, i + 2)]
    t = k - i
    return mix(a, b, t) + t * (1 - t) * ((1 - t) * (0.5 * (b - p) - (b - a)) + t * ((b - q) * 0.5 + (b - a)))


def reach(t):
    """Shorter segments at the distal hooks keep their tight bends smooth."""
    return t * (1.53 - 0.53 * t)


def joint_index(t):
    return (1.53 - sqrt(1.53**2 - 2.12 * clamp(t))) / 1.06


def arm_name(pair, side, index):
    return f"{('Palp', 'Hunter', 'Guard', 'Crest')[pair]}.{'L' if side < 0 else 'R'}.{index:02d}"


# Time, displacement, pitch / yaw / bank, bend at the back of the mantle.
# Separate the head and the cowl: the latter carries on as the face stops.
BODY = (
    (0, 0, -23, 3, 8, 19, -9, 6),
    (1.24, -4.1, -20.1, 9.4, 25, -10, 4, 2),
    (1.95, -4.32, -14.3, 8.1, 21, -19, 9, 3),
    (2.64, -2.96, -8.5, 5.3, 18, -21, 4, 8),
    (3.45, 0.16, -2.02, 1.38, 6, -12, -9, 12),
    (4.21, 1.48, 0.68, -0.36, -4, 1, -6, 3),
    (4.83, 1.01, -0.56, -0.82, -8, 2, 0, -6),
    (5.62, -0.87, -1.44, -1.05, -2, -11, 8, -6),
    (6.72, -1.32, -0.65, -1.18, 4, -10, 4, 3),
    (8.35, -0.3, -1.4, -1.98, -6, 9, -5, 3),
    (9.4, 0.88, -0.7, -2.12, -9, 13, -8, -5),
    (10.56, 1.65, -2.26, -1.48, -5, 5, -1, -6),
    (11.62, 1.76, -2.8, -0.5, 2, -4, 8, 4),
    (12.9, 0.81, -1.4, 0.54, 7, -10, 11, 7),
    (14.2, -0.63, -0.86, 1.15, 5, -7, 3, -1),
    (15.4, -1.14, 0.7, 1.8, 9, -4, -7, 2),
    (16.15, -0.46, 1.55, 1.87, 12, 1, -10, 9),
    (16.52, 0.06, 1.32, 1.58, 10, 2, -7, 12),
    (17.08, 0.79, 0.1, -0.4, 1, -3, 5, 8),
    (17.58, 1.23, -1.68, -3.5, -10, -8, 13, -3),
    (17.94, 1.03, -2.2, -4.6, -13, -7, 12, -10),
    (18.7, 0.29, -1.15, -4.3, -5, 1, 5, -4),
    (19.5, -0.86, -1.72, -3.5, -3, 6, 0, 4),
    (20.74, -1.84, 0.22, -1.12, 7, 14, -13, 8),
    (21.77, -1.59, -1.36, 0.27, 3, 17, -8, -3),
    (22.27, -0.71, -1.63, 0.62, 1, 16, -2, -5),
    (23.1, 0.21, -0.47, 1.3, 9, 5, 10, -1),
    (23.86, -0.95, -1.5, 3.19, 21, -10, 22, 7),
    (24.98, -5.42, -8.97, 9.1, 31, -26, 34, 16),
    (26.09, -7.31, -17.12, 13.26, 21, -27, 23, 8),
    (26.64, -6.45, -23.64, 13.06, 8, -16, 7, 0),
    (27.55, -0.81, -23.51, 4.1, 6, 15, -7, 3),
    (28, 0, -23, 3, 8, 19, -9, 6),
)


def interpolate(keys, time):
    """Cubic timing with bounded tangents. Pauses at each local reversal."""
    i = 0
    while i + 2 < len(keys) and time >= keys[i + 1][0]:
        i += 1
    prev, a, b, after = keys[max(0, i - 1)], keys[i], keys[i + 1], keys[min(len(keys) - 1, i + 2)]
    span = b[0] - a[0]
    t = clamp((time - a[0]) / span)
    left = span / (b[0] - prev[0])
    right = span / (after[0] - a[0])
    for p, q, r, s in zip(prev[1:], a[1:], b[1:], after[1:]):
        v = (r - p) * left if (r - q) * (q - p) > 0 else 0
        w = (s - q) * right if (r - q) * (s - r) > 0 else 0
        yield mix(q, r, t * t * (3 - 2 * t)) + t * (1 - t) * ((1 - t) * v - t * w)


@lru_cache(maxsize=32)
def body(t):
    x, y, z, pitch, yaw, bank, mantle = interpolate(BODY, t)
    p = t * tau / SECONDS
    breath = sin(6 * p + 0.62)
    pos = (x + 0.12 * sin(5 * p), y + 0.27 * breath, z)
    tilt = (pitch + 1.3 * breath, yaw + 1.4 * sin(4 * p), bank + 1.6 * sin(5 * p + 0.41))
    # Two distinct breaths. The short throat call catches on the way up.
    # Open wide on the cry, with a second push before the arm lands.
    jaw = 3 + 2.1 * breath + 18 * pulse(3.45, 4.23, 4.78, 5.78, t)
    jaw -= 4 * pulse(4.44, 4.65, 4.71, 5.06, t)
    jaw += 32 * pulse(14.55, 15.92, 17.07, 17.6, t) - 6 * pulse(16.06, 16.36, 16.46, 16.82, t)
    jaw += 13 * pulse(18.5, 20.26, 20.51, 22.1, t)
    return pos, tuple(radians(v) for v in tilt), radians(mantle), radians(jaw)


def hood(t):
    """The cowl inflates on the intake, then narrows as the animal jets away."""
    p = tau * t / SECONDS
    inhale = 0.047 * sin(6 * p - 0.39) + 0.064 * pulse(13.45, 16.3, 16.55, 17.4, t)
    inhale += 0.088 * pulse(21.75, 22.94, 23.24, 23.9, t) - 0.105 * pulse(23.26, 23.94, 24.71, 26.8, t)
    inhale -= 0.065 * pulse(1.2, 2.1, 2.72, 3.8, t)
    return 1 + inhale, 1 - 0.52 * inhale, 1 + 0.81 * inhale


def fin_name(side, i):
    return f"Fin.{'L' if side < 0 else 'R'}.{i}"


def fin(side, i, t):
    """Propulsive strokes pass from the base to the trailing edge."""
    p = tau * t / SECONDS
    u = i / (len(FIN_RAYS) - 1)
    wave = 8 * p - 3.1 * u + 0.42 * side
    sweep = 13 * sin(wave) + 5 * sin(5 * p - 4.1 * u)
    sweep += 22 * pulse(1.3, 2.21, 2.87, 4.1, t - 0.42 * u)
    sweep -= 24 * pulse(3.1, 4.15, 4.62, 5.6, t - 0.29 * u)
    sweep += 23 * pulse(16.42, 17.18, 17.44, 18.48, t - 0.31 * u)
    sweep += 31 * pulse(22.7, 23.6, 24.47, 26.64, t - 0.46 * u)
    return (
        radians(4 * cos(wave)),
        radians(-side * sweep),
        radians(side * (10 * cos(wave + 0.24) + 2 * sin(7 * p))),
    )


def eye_name(side):
    return "Eye.L" if side < 0 else "Eye.R"


def lid_name(side, upper):
    return f"{'Upper' if upper else 'Lower'}.{'L' if side < 0 else 'R'}"


def close_lids(side, t):
    """The protective lids lead the dive and shut against the spray."""
    t -= side * 0.027
    blink = 1 - pulse(2.91, 3.61, 23.45, 24.13, t)
    blink += 0.89 * pulse(7.84, 8.03, 8.11, 8.46, t)
    blink += 0.36 * pulse(10.03, 11.02, 11.43, 12.85, t)
    blink += 0.21 * pulse(15.11, 16.16, 16.76, 17.15, t)
    blink += pulse(17.09, 17.46, 17.69, 18.4, t)
    return clamp(blink)


# Elevation along the arm, degrees from horizontal. Long curves rotate the whole
# limb. Changes in curvature over the last few knots curl the tapered ends.
CURVES = {
    "sink": (-26, -43, -48, -44, -30, -22, -16, -24, -45, -76, -116, -145, -168),
    "scull": (-26, -36, -34, -18, 8, 24, 21, 12, -9, -15, 3, 43, 102),
    "skim": (-26, -19, -10, 5, 15, 14, 8, 4, 17, 47, 98, 171, 230),
    "unroll": (-18, 4, 32, 54, 60, 42, 3, -29, -53, -32, 0, 17, 21),
    "dip": (-26, -30, -23, -11, 9, 31, 33, 24, 6, -25, -46, -16, 53),
    "trail": (-26, -23, -8, 16, 24, 12, -7, -22, -18, 8, 51, 92, 161),
    "feeler": (-21, -19, 2, 23, 40, 35, 18, -6, -12, 5, 49, 122, 207),
    "raised": (-16, -9, 11, 39, 67, 85, 88, 64, 34, 20, 49, 114, 198),
    "wave": (-9, 16, 41, 58, 51, 22, 0, -6, 18, 61, 113, 174, 218),
    "drape": (-14, 16, 48, 69, 66, 45, 21, -7, -42, -79, -101, -75, -38),
    "curl": (-12, 16, 41, 51, 19, -22, -32, -4, 33, 86, 155, 204, 239),
    "bow": (-27, -20, 1, 25, 34, 14, -12, -14, 19, 47, 86, 154, 244),
    "reach": (-14, 7, 32, 46, 52, 43, 35, 41, 63, 107, 145, 195, 234),
    "tension": (2, 24, 50, 78, 99, 110, 97, 53, 14, -4, 17, 85, 176),
    "spire": (10, 28, 48, 68, 87, 104, 115, 93, 54, 28, 26, 91, 190),
    "cast": (17, 26, 34, 41, 50, 53, 46, 37, 27, 20, 10, 4, 3),
    "flatten": (13, 16, 19, 16, 11, 6, 0, -6, -13, -17, -23, -22, -3),
    "plunge": (27, 32, 29, 22, 16, 3, -9, -21, -34, -37, -17, -2, 1),
    "hook": (10, 18, 20, 16, 9, 2, -7, -10, 4, 30, 78, 131, 203),
    "snatch": (4, 18, 26, 17, 8, 4, 11, 23, 55, 96, 142, 189, 217),
    "draw": (-12, 11, 42, 65, 78, 59, 38, 8, -18, -24, -11, 14, 39),
    "crest": (-2, 21, 43, 64, 81, 92, 96, 78, 66, 78, 121, 177, 229),
    "tucking": (-31, -22, -11, 4, 18, 38, 49, 63, 76, 110, 169, 236, 280),
    "paddle": (-28, -29, -17, 5, 18, 13, -8, -23, -43, -53, -41, -9, 14),
    "brace": (-29, -13, 1, 18, 17, -9, -29, -38, -41, -16, 19, 64, 92),
    "lift": (3, 17, 27, 30, 37, 49, 65, 71, 46, 2, -49, -106, -143),
    "tuck": (1, 12, 26, 33, 66, 99, 92, 49, -2, -25, -46, -65, -119),
    "last": (14, 36, 61, 83, 91, 76, 46, 20, 32, 72, 120, 172, 228),
}

# Knots are (departure at shoulder, elevation curve, azimuth at shoulder,
# azimuth at tip, cup rotation). Each arm acts on a separate rhythm. A
# counterstroke from one side braces the thrust from the other.
SCORE = {
    "Palp.L": (
        (0, "dip", 26, 13, 16),
        (3.4, "skim", 25, 42, 26),
        (5.4, "bow", 32, 7, 9),
        (7.5, "feeler", 13, 28, 34),
        (9.5, "wave", 12, 19, 2),
        (11.4, "scull", 27, 10, 9),
        (13.5, "curl", 26, 6, 26),
        (15.2, "bow", 18, 46, 9),
        (16.6, "sink", 17, 5, 39),
        (18.6, "sink", 25, 52, 5),
        (20.6, "trail", 43, 9, 15),
        (22.6, "wave", 29, 40, 31),
        (24.4, "brace", 23, 10, 9),
        (26.8, "dip", 26, 13, 16),
    ),
    "Palp.R": (
        (0, "paddle", 20, 43, 20),
        (3.4, "sink", 30, 22, -4),
        (4.94, "bow", 24, 7, 22),
        (6.6, "scull", 22, 53, 24),
        (8.3, "curl", 32, 36, -8),
        (10.4, "bow", 27, 13, 26),
        (13.5, "wave", 31, 54, 30),
        (15.6, "scull", 22, 40, 13),
        (16.9, "feeler", 35, 6, 18),
        (18.5, "feeler", 16, 29, 39),
        (20.6, "wave", 23, 53, 11),
        (22.6, "sink", 25, 14, 24),
        (26.6, "paddle", 20, 43, 20),
    ),
    "Hunter.L": (
        (0, "brace", 60, 86, 20),
        (2.8, "paddle", 58, 71, 44),
        (4.25, "feeler", 54, 44, 31),
        (6.25, "wave", 60, 72, 48),
        (8.9, "bow", 48, 19, 27),
        (10.6, "dip", 49, 51, 9),
        (12.36, "curl", 68, 45, 38),
        (14.2, "raised", 80, 43, 61),
        (15.38, "tension", 71, 33, 56),
        (15.96, "spire", 79, 80, 54),
        (16.17, "spire", 72, 72, 48),
        (16.82, "cast", 32, 13, 27),
        (17.4, "flatten", 21, 3, 18),
        (17.74, "plunge", 30, -2, 19),
        (17.98, "plunge", 34, -1, 25),
        (18.39, "hook", 40, -7, 42),
        (19.1, "snatch", 51, 13, 69),
        (20.8, "feeler", 79, 44, 43),
        (22.1, "bow", 72, 31, 21),
        (23.7, "wave", 71, 72, 44),
        (25.5, "hook", 65, 75, 34),
        (26.83, "brace", 60, 86, 20),
    ),
    "Hunter.R": (
        (0, "dip", 60, 59, 45),
        (1.9, "reach", 63, 68, 45),
        (3.88, "raised", 64, 42, 49),
        (5.82, "feeler", 57, 13, 56),
        (7.28, "unroll", 68, 37, 35),
        (9.97, "lift", 65, 53, 18),
        (11.8, "drape", 57, 84, 38),
        (13.6, "scull", 67, 39, 62),
        (15.4, "dip", 54, 45, 33),
        (16.94, "drape", 68, 26, 46),
        (18.45, "tuck", 73, 48, 57),
        # Scull back towards the flank as the other arm releases. Turning
        # the wrist out keeps the returning tip clear of the brig's bow.
        (20.2, "scull", 52, 175, 16),
        (21.9, "dip", 55, 174, 28),
        (23.8, "paddle", 73, 75, 50),
        (26.66, "dip", 60, 59, 45),
    ),
    "Guard.L": (
        (0, "trail", 96, 119, 38),
        (3.72, "scull", 103, 83, 27),
        (5.68, "skim", 89, 102, 35),
        (8.55, "reach", 102, 132, 52),
        (10.9, "wave", 125, 101, 33),
        (13.62, "scull", 100, 88, 48),
        (15.76, "brace", 96, 79, 22),
        (17.85, "raised", 98, 61, 39),
        (20.34, "wave", 116, 144, 61),
        (22.95, "paddle", 114, 91, 16),
        (26.14, "trail", 96, 119, 38),
    ),
    "Guard.R": (
        (0, "paddle", 97, 73, 30),
        (2.7, "trail", 84, 101, 26),
        (4.74, "wave", 104, 115, 42),
        (6.83, "scull", 97, 77, 51),
        (8.52, "scull", 104, 87, 42),
        (10.02, "unroll", 90, 89, 29),
        (11.95, "curl", 108, 136, 18),
        (14.2, "reach", 102, 91, 59),
        (16.43, "feeler", 111, 128, 36),
        (18.12, "brace", 104, 118, 17),
        (20.6, "raised", 96, 70, 25),
        (22.7, "reach", 98, 126, 60),
        (24.98, "last", 80, 72, 48),
        (26.85, "paddle", 97, 73, 30),
    ),
    "Crest.L": (
        (0, "brace", 139, 147, 55),
        (3.23, "scull", 139, 165, 49),
        (4.79, "feeler", 153, 124, 39),
        (6.41, "raised", 143, 113, 45),
        (8.52, "feeler", 131, 100, 51),
        (12.3, "dip", 149, 143, 32),
        (15.83, "reach", 154, 133, 64),
        (17.2, "raised", 142, 111, 53),
        (19.14, "sink", 147, 164, 45),
        (21.1, "draw", 145, 124, 65),
        (23.92, "paddle", 157, 146, 34),
        (26.4, "brace", 139, 147, 55),
    ),
    "Crest.R": (
        (0, "trail", 153, 127, 40),
        (3.68, "tucking", 145, 129, 38),
        (7.78, "reach", 150, 148, 62),
        (10.31, "scull", 138, 127, 48),
        (12.3, "raised", 149, 102, 67),
        (15.48, "reach", 149, 138, 56),
        (17.32, "unroll", 144, 123, 18),
        (19.6, "raised", 145, 117, 43),
        (22.15, "scull", 131, 152, 34),
        (24.18, "curl", 151, 105, 66),
        (26.46, "trail", 153, 127, 40),
    ),
}


@lru_cache(maxsize=256)
def part(name, u):
    return tuple(
        (t, profile(CURVES[curve], u), mix(near, far, rise(0.08, 0.98, u)), roll)
        for t, curve, near, far, roll in SCORE[name]
    )


def joint(pair, side, u, t):
    """Frame in crown space. The inward face of the arm is local -Z."""
    name = arm_name(pair, side, 0)[:-3]
    hero = pair == 1 and side < 0
    cast = pulse(15.7, 16.3, 18.3, 19.82, t) if hero else 0
    lag = mix((0.72, 1.05, 1.14, 1.36)[pair], 0.52, cast)
    # Store tension early and release the shoulder's last tenth of a second
    # as the wrist hits. This time warp is identity outside the strike.
    release = t
    if hero:
        release += 0.096 * tanh((t - 17.447) / 0.099) * pulse(16.17, 17.18, 17.65, 18.49, t)
    pitch, yaw, roll = interpolate(part(name, u), release - lag * u)
    p = tau * t / SECONDS
    phase = pair * 2.43 + side * 1.24
    # Drag on the wet side counters the rotation of the crown. The lighter
    # distal third trails its base and can turn through a much smaller radius.
    _, (nod, turn, bank), *_ = body(t)
    bearing = radians(yaw)
    wet = rise(0, 0.35, u) * (1 - 0.7 * cast)
    pitch -= 40 * wet * (nod * cos(bearing) + side * bank * sin(bearing))
    yaw -= 26 * side * turn * wet
    # Each arm gathers and releases at its own speed. The small residual
    # drift is continuous through the submerged loop and the brief pauses.
    bend, sweep, twist = contraction(name, u, t)
    effort = pulse(0.7, 2.8, 25.3, 27.1, t)
    if hero:
        effort *= 1 - pulse(14.55, 16.03, 18.96, 20.48, t)
    wave = sin((6 if hero else 4 + pair + side) * p - 8 * u + phase)
    drift = cos(4 * p - 5 * u + phase * 0.6)
    whip = sin((9 if hero else 9 + pair * side) * p - 12 * u + 2 * phase)
    flex = 1 - 0.86 * cast
    pitch += effort * bend + flex * (1 - 0.48 * effort) * ((5 + 6 * u) * wave + 4 * drift + (4 + 24 * u**3) * whip)
    yaw += flex * (1 - 0.58 * effort) * (8 * wave + (4 + 8 * u) * sin(3 * p + 6 * u + phase) + 10 * whip * u**2)
    roll += effort * twist + 20 * sin(5.5 * u - 3 * p + phase) + 13 * drift + 7 * whip
    if pair == 1 and side > 0:
        # Lift the bow of an already curled arm through the water. Its
        # descending point follows a fraction later.
        probe = pulse(0.25, 1.43, 1.84, 2.77, t - 0.19 * u)
        pitch = mix(pitch, profile((-15, 8, 21, 29, 39, 43, 47, 45, 57, 73, 115, 176, 232), u), probe)
        pitch -= 24 * pulse(0.18, 1.0, 1.24, 1.92, t - 0.047 * u) * rise(0.8, 0.35, u)
    if hero:
        # The hook opens as it lands, then re-closes on the pull.
        lash = pulse(16.34, 16.97, 17.46, 17.91, release)
        travel = rise(16.53, 17.61, release)
        pitch += lash * (19 * sin(tau * (u - 0.04 - 0.095 * travel)) + 5 * cos(tau * 1.5 * u))
        pitch += pulse(17.14, 17.53, 17.66, 18.05, release) * (0.93 - 20 * rise(0.81, 0.985, u))
        yaw += lash * 9 * cos(tau * 0.5 * u)
        yaw += 23 * sin(tau * (u + 0.045)) * pulse(16.42, 16.91, 17.03, 17.4, t)
    # Roll about the ventral face. Counter the crown's tilt along each arm
    # and keep the loaded wrist at its authored contact angle through the slap.
    tilt = degrees(side * bank * cos(bearing) - nod * sin(bearing))
    roll = mix(36 * tanh(roll / 64) + tilt, 48 - roll, cast)
    if pair == 2 and side > 0:
        # Retain this hook above the diving mantle for one last beat.
        pitch += 11 * pulse(23.0, 24.91, 25.79, 26.82, t - 0.25 * u) * rise(0.05, 0.4, u)
    a, b, c = radians(pitch), radians(yaw), radians(roll)
    # A turn in the local bend plane keeps working as the wrist passes
    # through vertical, where a change of heading alone has no effect.
    s = radians(effort * sweep)
    forward = (side * sin(b) * cos(a), sin(a), -cos(b) * cos(a))
    lateral = (side * cos(b), 0, sin(b))
    underside = (side * sin(b) * sin(a), -cos(a), -cos(b) * sin(a))
    axis = tuple(f * cos(s) + l * sin(s) for f, l in zip(forward, lateral))
    cup = tuple(
        n * cos(c) - (l * cos(s) - f * sin(s)) * sin(c)
        for n, l, f in zip(underside, lateral, forward)
    )
    return axis, cup


def spread_roll(axis, cup, side, turn):
    """Distribute a turn along the wrist without pinching the skin."""
    # Carry the previous sucker normal around the bend without twisting it.
    # Only the remaining angle is roll about the length of the arm.
    def dot(a, b):
        return (a * b).sum(axis=-1)

    a, b = axis[:, :-1], axis[:, 1:]
    carried = cup[:, :-1] - (a + b) * (dot(cup[:, :-1], b) / (1 + dot(a, b)))[..., None]
    lateral = side * np.cross(axis, cup)
    twist = np.arctan2(-dot(carried, lateral[:, 1:]), dot(carried, cup[:, 1:]))
    roll = np.pad(np.cumsum(twist, axis=1), ((0, 0), (1, 0)))

    # Let neighbouring links share the turn, at most 27 degrees per link.
    # Favour the inside of a tight curl without unwinding the whole arm.
    links = np.arange(axis.shape[1])
    limit = radians(27) * np.abs(links[:, None] - links)
    target = (roll - np.radians(turn))[:, :, None]
    outer = (target - limit).max(axis=1)
    inner = (target + limit).min(axis=1)
    change = (mix(outer, inner, 2 / 3) - roll)[..., None]
    cup[:] = cup * np.cos(change) + lateral * np.sin(change)


class Arm:
    """Follow a moving bend in world space, once per Blender key.

    The tips lag a turn of the head. Under water a moving length trails
    the flow and settles with little rebound. In air the same hook can
    overshoot and curl back. Only the tangent and the face of the cups
    are filtered, so even the longest arm cannot stretch.
    """

    def __init__(self, pair, side):
        x, y, z, length, _, count = ARMS[pair]
        self.pair, self.side = pair, side
        self.base = np.array((x * side, y, z))
        self.u = reach((np.arange(count) + 0.5) / count)
        self.lengths = length * np.diff(reach(np.arange(count + 1) / count))[:, None]
        self.omega = (19 - 10 * self.u)[:, None, None]
        self.free = np.array([rise(0.06, 0.57, u) for u in self.u])[:, None, None]
        self.previous = None

    def perform(self, frames):
        """Bake the whole take so the wrist can start to roll before a tight turn."""
        poses = np.array([self.pose(*frame) for frame in frames])
        axis, cup = poses[:, :, 0], poses[:, :, 1]

        def span(start, end):
            return np.array([rise(start, end, u) for u in self.u])

        def during(a, b, c, d):
            return np.array([pulse(a, b, c, d, t) for _, _, t in frames])[:, None]

        # Turn the palm into the hook as the tip folds back over itself.
        # Measure after drag and the crown's tilt, in the sea's frame.
        up = np.array([rotation[1] for _, rotation, _ in frames])
        facing = (cup * up[:, None]).sum(axis=2)
        # Spread a smaller turn over the short palps' fourteen links.
        limit = 150 if self.pair == 0 else 165
        turn = np.clip(105 * (1 + facing), 0, limit) * span(0.57, 0.86)
        if self.pair == 1 and self.side > 0:
            # The scout surfaces with its hook already tucked.
            turn = mix(turn, 142 * span(0.38, 0.8), during(0.3, 1.46, 3.38, 4.21))
        if self.pair == 2 and self.side > 0:
            # Counter the roll of the diving mantle all the way to the elbow.
            hook = 145 * span(0.4, 0.84) + 32 * span(0, 0.3) * span(0.76, 0.38)
            turn = mix(turn, hook, during(22.7, 24.3, 25.79, 26.9))

        # Symmetric easing lets the wrist anticipate a bend without delaying
        # contact. Leave the striking arm's loaded grip exactly as authored.
        window = np.hanning(17)
        window /= window.sum()
        turn = np.stack([np.convolve(column, window, mode="same") for column in turn.T], axis=1)
        turn *= during(0.2, 1.12, 26.8, 27.8)
        if self.pair == 1 and self.side < 0:
            turn *= 1 - during(16.6, 17.34, 18.3, 18.9)
        spread_roll(axis, cup, self.side, turn)
        return poses

    def pose(self, pos, rotation, t):
        aim = np.array([joint(self.pair, self.side, u, t) for u in self.u])
        target = aim @ rotation.T
        span = self.lengths * target[:, 0]
        mid = pos + rotation @ self.base + np.cumsum(span, axis=0) - 0.5 * span
        if self.previous is None:
            self.previous = mid
            self.frame = target.copy()
            self.velocity = np.zeros_like(target)

        wet = np.clip(0.5 - mid[:, 1:2] / 4, 0, 1)
        wet = wet * wet * (3 - 2 * wet)
        speed = (mid - self.previous) * FPS
        self.previous = mid
        flow = speed / np.sqrt(64 + (speed * speed).sum(axis=1, keepdims=True))
        target[:, 0] -= 0.22 * wet * flow
        drag = 0.63 + 0.36 * wet[:, :, None]
        self.velocity += self.omega * (self.omega * (target - self.frame) - 2 * drag * self.velocity) / FPS
        self.frame += self.velocity / FPS

        # Enter and leave the take submerged, and hand the striking arm
        # to its precisely timed lash and the in-game catch while loaded.
        blend = pulse(1.7, 3.65, 24.7, 26.65, t)
        if self.pair == 1 and self.side < 0:
            blend *= 1 - pulse(14.55, 16.03, 18.96, 20.48, t)
        local = mix(aim, self.frame @ rotation, self.free * blend)
        axis, cup = local[:, 0], local[:, 1]
        axis /= np.linalg.norm(axis, axis=1, keepdims=True)
        cup -= (axis * cup).sum(axis=1, keepdims=True) * axis
        cup /= np.linalg.norm(cup, axis=1, keepdims=True)
        return local
