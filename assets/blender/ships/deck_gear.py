"""What a working ship carries on deck: her boat, casks, binnacle, skylight, pin rails and lamps."""

from math import cos, pi, sin, tau
from mathutils import Vector
from hull import PANES, deck, deck_surface, skin
from shipyard import uv

# A hull keeps the same furniture under every rig. Points are (starboard, bow) on the plan.
BOAT_Z = {"hero-merchant": 3.05, "three-mast-trader": 2.4}
CASKS = {
    "hero-merchant": [(1.62, -0.98, 1), (2.32, -0.62, 1), (-1.70, -0.42, 1), (-2.36, 0.10, 0.86), (-0.62, 8.75, 0.9)],
    "three-mast-trader": [(1.66, -1.15, 1), (2.30, -0.72, 0.9), (-1.72, -0.55, 1)],
    "lateen-coaster": [(1.66, -1.15, 1), (-1.72, -0.55, 1), (-2.30, 0.02, 0.86)],
}
PIN_RAILS = {"hero-merchant": (7.0, -4.9), "three-mast-trader": (8.4, -0.85), "lateen-coaster": ()}
LAMPS = {
    "hero-merchant": ((-5.48, 3.05), (6.42, 2.9)),
    "three-mast-trader": ((-1.45, 3.05), (7.85, 2.9)),
    "lateen-coaster": ((1.28, 3.3),),
}


def cask(h, x, z, size, lod):
    y = deck_surface(x, z) + 0.01
    tall, wide = 1.02 * size, 0.37 * size
    staves = [(0, 0.80), (0.24, 0.95), (0.5, 1), (0.76, 0.95), (1, 0.80)] if lod == 0 else [(0, 0.82), (0.5, 1), (1, 0.82)]
    sides = (11, 7)[lod]
    h.turned((x, y, z), [(t * tall, r * wide) for t, r in staves] + [(tall - 0.035, 0.70 * wide)], "oak", sides)
    if lod == 0:
        for t, r in ((0.10, 0.88), (0.28, 0.97), (0.72, 0.97), (0.90, 0.88)):
            h.turned((x, y + tall * t - 0.028, z), [(0, r * wide + 0.012), (0.056, r * wide + 0.014)], "iron", sides)


def boat(h, z0, lod):
    """The longboat, chocked over the main hatch with her oars and thwarts in her."""
    half, wide, deep = 2.35, 0.86, 0.70
    keel = deck(z0 / 15) + 0.52
    stations = (9, 6)[lod]
    strakes = (5, 3)[lod]

    def rib(i, j, side, inset=0.0):
        t = -1 + 2 * i / stations
        v = j / strakes
        # Full amidships, a fine bow, a narrow transom aft.
        plan = (1 - max(0, t) ** 2.3) * (1 - 0.42 * max(0, -t) ** 2.2)
        turn = sin(v * pi / 2) ** 0.72
        rise = 0.30 * max(0, t) ** 2 + 0.10 * max(0, -t) ** 2
        return Vector((side * max(0.015, wide * plan * turn - inset), keel + rise + deep * v ** 1.25 + inset * (1 - v), z0 + half * t))

    for side in (-1, 1):
        for i in range(stations):
            for j in range(strakes):
                rect = (i / stations * 0.3 + 0.13 * j, 0, (i + 1) / stations * 0.3 + 0.13 * j, 1)
                out = [rib(i, j, side), rib(i + 1, j, side), rib(i + 1, j + 1, side), rib(i, j + 1, side)]
                region = "gilt" if j == strakes - 1 and lod == 0 else "blue" if j >= strakes - 2 else "spar"
                h.quad(out[::-side], region, rect)
                within = [rib(a, b, side, 0.045) for a, b in ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))]
                h.quad(within[::side], "oak", rect)
        h.chain([rib(i, strakes, side, 0.012) for i in range(stations + 1)], 0.048, "spar", sides=4)
    aft = [rib(0, j, side) for side in (-1, 1) for j in ((0, strakes) if side < 0 else (strakes, 0))]
    h.quad(aft, "blue")
    h.quad(aft[::-1], "oak")
    for t in (-0.62, -0.18, 0.26):
        y = keel + 0.50
        reach = 0.80 if abs(t) < 0.5 else 0.66
        h.box((0, y, z0 + half * t), (2 * reach, 0.055, 0.25), "spar")
    if lod == 0:
        for x, tilt in ((-0.24, 0.05), (-0.10, -0.04), (0.16, 0.03), (0.30, -0.05)):
            h.rod((x, keel + 0.58, z0 - 1.9), (x + tilt, keel + 0.60, z0 + 1.5), 0.032, "spar", sides=5)
            h.box((x + tilt, keel + 0.60, z0 + 1.62), (0.12, 0.03, 0.46), "spar")
        for at in (-1.15, 1.05):
            # Gripes hold her down to ring bolts in the deck.
            for side in (-1, 1):
                h.rod((side * 0.80, keel + 0.72, z0 + at), (side * 1.32, deck_surface(1.32, z0 + at) + 0.02, z0 + at), 0.03, "cord", sides=4, caps=False)
    for at in (-1.35, 1.25):
        h.box((0, keel - 0.17, z0 + at), (1.5, 0.42, 0.20), "oak")


def binnacle(h, glass, x, z, lod):
    y = deck_surface(x, z)
    h.box((x, y + 0.40, z), (0.44, 0.80, 0.36), "spar")
    h.box((x, y + 0.83, z), (0.56, 0.07, 0.46), "gilt")
    glass.turned((x, y + 0.86, z), [(0, 0.13), (0.14, 0.12), (0.22, 0.05)], "gilt", 6)


def skylight(h, glass, x, z, lod):
    """A glazed house over the great cabin. The cabin lamps show through it at night."""
    y = deck_surface(x, z) - 0.02
    w, l, low, high = 0.62, 0.50, 0.30, 0.66
    h.box((x, y + low / 2, z), (2 * w, low, 2 * l), "blue")
    ridge = [(x, y + high, z - l), (x, y + high, z + l)]
    for side in (-1, 1):
        eave = [(x + side * w, y + low, z - l), (x + side * w, y + low, z + l)]
        pane = [eave[0], eave[1], ridge[1], ridge[0]]
        glass.quad(pane[::-side], "gilt", colors=PANES[::-side])
        for f in (0.0, 0.33, 0.67, 1.0):
            a, b = Vector(eave[0]).lerp(Vector(eave[1]), f), Vector(ridge[0]).lerp(Vector(ridge[1]), f)
            h.rod(a, b, 0.036, "spar", sides=4, caps=False)
        h.rod(eave[0], eave[1], 0.05, "spar", sides=4)
    h.rod(ridge[0], ridge[1], 0.055, "gilt", sides=5)
    for at in (-l, l):
        points = [(x - w, y + low, z + at), (x + w, y + low, z + at), (x, y + high, z + at)]
        if at > 0:
            points.reverse()
        h.face([h.vertex(p) for p in points[::-1]], [uv("blue", u, v) for u, v in ((0, 0), (1, 0), (0.5, 1))])


def coil(h, centre, radius, turns, facing, sides=3):
    """Fallen line hung on a pin, or flaked down flat when it faces up."""
    centre, facing = Vector(centre), Vector(facing).normalized()
    a = facing.orthogonal().normalized()
    b = facing.cross(a)
    if abs(facing.y) < 0.5:
        a, b = facing.cross(Vector((0, 1, 0))).normalized(), Vector((0, 1, 0))
    for ring in range(turns):
        r = radius * (0.74 + 0.13 * ring)
        h.chain([
            centre + facing * 0.028 * ring + r * (a * cos(tau * j / 11) * (0.62 if abs(facing.y) < 0.5 else 1) + b * sin(tau * j / 11))
            for j in range(12)
        ], 0.030, "cord", sides=sides, caps=False)


def pin_rail(h, z, lod):
    """Fife rail round the foot of a mast: turned posts, a pinned beam, coils of running line."""
    at = z - 0.86
    y = deck(at / 15) + 0.12
    for side in (-1, 1):
        h.rod((side * 0.92, y - 0.04, at), (side * 0.92, y + 0.92, at), 0.095, "oak", tip=0.075, sides=6)
        h.rod((side * 0.92, y + 0.92, at), (side * 0.92, y + 1.04, at), 0.105, "gilt", tip=0.04, sides=6)
    h.box((0, y + 0.76, at), (2.02, 0.11, 0.19), "spar")
    if lod:
        return
    for i in range(7):
        x = -0.75 + 0.25 * i
        h.rod((x, y + 0.56, at), (x, y + 1.0, at), 0.026, "oak", tip=0.040, sides=5)
        if i % 2 == 0:
            coil(h, (x, y + 0.50, at - 0.11), 0.27, 2, (0, 0, -1))


def bulwark_gear(h, kind):
    """Coils on the pins along the rail, buckets and shot garlands in the waist."""
    for side in (-1, 1):
        for z in (-7.1, -6.6, -5.9, 4.7, 5.2, 5.9):
            x = skin(z / 15, 1, side)[0]
            coil(h, (x * 0.945, deck(z / 15) + 0.34, z), 0.23, 2, (-side, 0, 0))
        # Stanchions stiffen the bare bulwark between the rails.
        for z in range(-7, 11, 2):
            x, y, zz = skin(z / 15, 1, side)
            h.box((x * 0.955, deck(z / 15) + 0.25, z), (0.11, 0.47, 0.15), "spar")


def lamp(h, glass, z, height, lod):
    """A lantern on the after side of the mast lights the waist and the foot of the canvas."""
    y = deck(z / 15) + height
    h.rod((0, y + 0.30, z + 0.42), (0, y + 0.34, z - 0.02), 0.03, "iron", sides=4)
    glass.turned((0, y - 0.22, z), [(0, 0.12), (0.38, 0.155)], "gilt", 6)
    h.turned((0, y - 0.28, z), [(0, 0.10), (0.06, 0.15)], "iron", 6)
    h.turned((0, y + 0.16, z), [(0, 0.19), (0.13, 0.06), (0.18, 0.04)], "iron", 6)
    if lod == 0:
        for j in range(6):
            a = tau * j / 6
            h.rod((0.125 * cos(a), y - 0.23, z + 0.125 * sin(a)), (0.16 * cos(a), y + 0.17, z + 0.16 * sin(a)), 0.014, "iron", sides=3, caps=False)
    return (0, y, z)


def deck_gear(h, glass, lod, hull, rig):
    if lod == 2:
        return {}
    if hull in BOAT_Z:
        boat(h, BOAT_Z[hull], lod)
    for x, z, size in CASKS[hull]:
        cask(h, x, z, size, lod)
    square = rig == hull and hull != "lateen-coaster"
    if square:
        for z in PIN_RAILS[hull]:
            pin_rail(h, z, lod)
    if hull == "hero-merchant":
        skylight(h, glass, 0, -6.15, lod)
        binnacle(h, glass, 0, -8.62, lod)
    if lod == 0:
        bulwark_gear(h, hull)
    if not square:
        return {}
    return {f"lamp{name}": lamp(h, glass, z, height, lod) for name, (z, height) in zip(("Main", "Fore"), LAMPS[hull])}
