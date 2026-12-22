"""Deck stations of the watch. The figures themselves are built in ../crew."""

from hull import CAPSTAN_Z, deck_surface


def stations(kind, scale):
    sx, sy, sz = scale
    coaster = kind == "lateen-coaster"
    # x and z refer to the unscaled deck plan. Yaw is clockwise from the bow.
    places = [
        (
            "captain",
            0 if not coaster else 0.77,
            -9.48 if kind == "hero-merchant" else -6.30 if not coaster else -8.7,
            0,
        ),
        ("lookout", -1.02, 12.08 if not coaster else 11.6, -26),
        ("capstan", 0.82 / sx, CAPSTAN_Z[kind] - 0.44 / sz, 0),
        ("rail", -2.52, -7.25, -80),
    ]
    if not coaster:
        places += [
            ("capstan", -0.82 / sx, CAPSTAN_Z[kind] + 0.44 / sz, 180),
            ("rail", 2.48, 4.18, 76),
            ("rail", -2.55, 2.95, -66),
            ("watch", 2.10, -13.1, 142),
        ]
    if kind == "three-mast-trader":
        places += [("rail", 2.60, -8.60, 66), ("watch", -2.64, -13.15, -130)]
    result = []
    for job, x, z, yaw in places:
        y = deck_surface(x, z)
        dx = (deck_surface(x + 0.01, z) - deck_surface(x - 0.01, z)) * sy / (0.02 * sx)
        dz = (deck_surface(x, z + 0.01) - deck_surface(x, z - 0.01)) * sy / (0.02 * sz)
        result.append(
            dict(
                job=job,
                x=round(x * sx, 4),
                y=round(y * sy, 4),
                z=round(z * sz, 4),
                slopeX=round(dx, 5),
                slopeZ=round(dz, 5),
                yaw=yaw,
            )
        )
    return result


def capstan_deck(kind, scale):
    """Fit the crowned planks under the sweep of the handspike, in ship metres."""
    sx, sy, sz = scale
    z = CAPSTAN_Z[kind]
    y = deck_surface(0, z) * sy
    fore = deck_surface(0, z + 1 / sz) * sy
    aft = deck_surface(0, z - 1 / sz) * sy
    return dict(
        y=round(y, 5),
        slope=round((fore - aft) / 2, 5),
        crown=round(deck_surface(1 / sx, z) * sy - y, 5),
        sheer=round((fore + aft) / 2 - y, 5),
    )


def handspike(rig, bones, kind, scale, lod):
    sx, sy, sz = scale
    z = CAPSTAN_Z[kind]
    y = deck_surface(0, z) + 0.90 / sy
    pivot = (0, y, z)
    bones["Capstan"] = (pivot, (0, 1, 0))
    if lod < 2:
        rig.bone = "Capstan"
        rig.rod((-1.06 / sx, y, z), (1.06 / sx, y, z), 0.049, "spar", sides=5)
        rig.bone = None
    return {"capstan": pivot}
