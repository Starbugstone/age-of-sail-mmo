"""An inquisitive surfacing, a false lead, a lunge from the opposite shoulder and a dive.

All poses are authored in metres, +Y up, the creature looking towards -Z.
A pose describes the direction of the tangent along an inextensible arm.
Curvature travels along each chain, with weight transferred across the body.
"""

from functools import lru_cache
from math import cos, radians, sin, sqrt, tanh, tau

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
    jaw = 3 + 2.1 * breath + 10 * pulse(3.2, 4.65, 5.15, 6.1, t)
    jaw += 28 * pulse(14, 16.21, 17.28, 17.97, t) + 13 * pulse(18.5, 20.26, 20.51, 22.1, t)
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
        (3.4, "trail", 25, 42, 26),
        (5.4, "curl", 32, 7, 9),
        (7.5, "feeler", 17, 35, 34),
        (9.5, "wave", 24, 56, 2),
        (11.4, "dip", 27, 10, 9),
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
        (2.9, "feeler", 30, 22, -4),
        (4.1, "bow", 24, 7, 22),
        (5.8, "trail", 22, 53, 24),
        (8.3, "curl", 32, 36, -8),
        (10.4, "bow", 27, 13, 26),
        (13.5, "wave", 31, 54, 30),
        (15.6, "dip", 22, 40, 13),
        (16.9, "curl", 35, 6, 18),
        (18.5, "feeler", 16, 29, 39),
        (20.6, "wave", 23, 53, 11),
        (22.6, "paddle", 25, 14, 24),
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
        (22.1, "bow", 64, 26, 21),
        (23.7, "wave", 55, 61, 44),
        (25.5, "hook", 53, 66, 34),
        (26.83, "brace", 60, 86, 20),
    ),
    "Hunter.R": (
        (0, "dip", 60, 59, 45),
        (1.9, "reach", 63, 68, 45),
        (3.88, "raised", 64, 42, 49),
        (5.82, "feeler", 57, 13, 56),
        (7.5, "draw", 68, 37, 35),
        (9.8, "lift", 65, 53, 18),
        (11.8, "drape", 57, 84, 38),
        (13.6, "paddle", 67, 39, 62),
        (15.4, "dip", 54, 45, 33),
        (16.94, "drape", 68, 26, 46),
        (18.45, "tuck", 73, 48, 57),
        (20.2, "brace", 54, 29, 16),
        (21.9, "dip", 67, 51, 28),
        (23.8, "paddle", 73, 75, 50),
        (26.66, "dip", 60, 59, 45),
    ),
    "Guard.L": (
        (0, "trail", 96, 119, 38),
        (3.55, "bow", 103, 83, 27),
        (5.48, "dip", 89, 102, 35),
        (8.55, "reach", 102, 132, 52),
        (10.9, "wave", 125, 101, 33),
        (13.62, "bow", 100, 88, 48),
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
        (7.1, "dip", 97, 77, 51),
        (9.67, "bow", 90, 89, 29),
        (11.95, "curl", 108, 136, 18),
        (14.2, "reach", 102, 91, 59),
        (16.43, "feeler", 111, 128, 36),
        (18.12, "brace", 89, 107, 17),
        (20.6, "raised", 96, 70, 25),
        (22.7, "reach", 98, 126, 60),
        (24.98, "last", 80, 72, 48),
        (26.85, "paddle", 97, 73, 30),
    ),
    "Crest.L": (
        (0, "brace", 139, 147, 55),
        (2.9, "bow", 139, 165, 49),
        (4.25, "crest", 153, 124, 39),
        (6.4, "raised", 143, 113, 45),
        (8.52, "feeler", 131, 100, 51),
        (12.3, "dip", 149, 143, 32),
        (15.83, "reach", 154, 133, 64),
        (17.2, "raised", 142, 111, 53),
        (19.14, "brace", 147, 164, 45),
        (21.1, "draw", 145, 124, 65),
        (23.92, "paddle", 157, 146, 34),
        (26.4, "brace", 139, 147, 55),
    ),
    "Crest.R": (
        (0, "trail", 153, 127, 40),
        (3.68, "tucking", 145, 129, 38),
        (7.78, "reach", 150, 148, 62),
        (10.31, "dip", 138, 127, 48),
        (12.3, "raised", 149, 102, 67),
        (15.48, "crest", 140, 131, 56),
        (17.32, "wave", 144, 123, 18),
        (19.6, "raised", 145, 117, 43),
        (22.15, "bow", 131, 152, 34),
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
    a = radians(yaw)
    wet = rise(0, 0.35, u) * (1 - 0.7 * cast)
    pitch -= 40 * wet * (nod * cos(a) + side * bank * sin(a))
    yaw -= 26 * side * turn * wet
    wave = sin(6 * p - 8 * u + phase)
    drift = cos(4 * p - 5 * u + phase * 0.6)
    whip = sin(9 * p - 12 * u + 2 * phase)
    flex = 1 - 0.86 * cast
    pitch += flex * ((5 + 6 * u) * wave + 4 * drift + (4 + 24 * u**3) * whip)
    yaw += flex * (8 * wave + (4 + 8 * u) * sin(3 * p + 6 * u + phase) + 10 * whip * u**2)
    roll += 20 * sin(5.5 * u - 3 * p + phase) + 13 * drift + 7 * whip
    if pair == 1 and side > 0:
        # Lift the bow of an already curled arm through the water. Its
        # descending point follows a fraction later.
        probe = pulse(0.25, 1.43, 1.84, 2.77, t - 0.19 * u)
        pitch = mix(pitch, profile((-15, 8, 21, 29, 39, 43, 47, 45, 57, 73, 115, 176, 232), u), probe)
        pitch -= 24 * pulse(0.18, 1.0, 1.24, 1.92, t - 0.047 * u) * rise(0.8, 0.35, u)
    if hero:
        # Send a bend down the arm in both planes and turn the cups to face
        # the water. The hook opens as it lands, then re-closes on the pull.
        lash = pulse(16.34, 16.97, 17.46, 17.91, release)
        travel = rise(16.53, 17.61, release)
        pitch += lash * (19 * sin(tau * (u - 0.04 - 0.095 * travel)) + 5 * cos(tau * 1.5 * u))
        pitch += pulse(17.14, 17.53, 17.66, 18.05, release) * (0.93 - 20 * rise(0.81, 0.985, u))
        yaw += lash * 9 * cos(tau * 0.5 * u)
        yaw += 23 * sin(tau * (u + 0.045)) * pulse(16.42, 16.91, 17.03, 17.4, t)
        roll += 132 * pulse(15.81, 17.04, 18.04, 19.64, t - 0.27 * u)
    if pair == 2 and side > 0:
        # Retain this hook above the diving mantle for one last beat.
        pitch += 11 * pulse(23.0, 24.91, 25.79, 26.82, t - 0.25 * u) * rise(0.05, 0.4, u)
    a, b, c = radians(pitch), radians(yaw), radians(roll)
    axis = (side * sin(b) * cos(a), sin(a), -cos(b) * cos(a))
    cup = (
        -side * sin(b) * sin(a) * cos(c) - side * cos(b) * sin(c),
        cos(a) * cos(c),
        cos(b) * sin(a) * cos(c) - sin(b) * sin(c),
    )
    return axis, cup
