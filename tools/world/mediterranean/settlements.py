"""Add smaller harbours to the generated chart without changing existing port ids."""

import hashlib
import zipfile

import numpy as np
import shapely as geo
from shapely.ops import nearest_points


def candidates(path, original):
    if (
        hashlib.sha256(path.read_bytes()).hexdigest()
        != "0e48f9b04c64502dcc145a4e0e4c6230dee310b03b34d28cd600a927011a983c"
    ):
        raise ValueError("Unexpected GeoNames snapshot")
    with zipfile.ZipFile(path).open("cities1000.txt") as rows:
        for line in rows:
            a = line.decode().split("\t")
            lat, lon = float(a[4]), float(a[5])
            if "gn-" + a[0] in original:
                t = original["gn-" + a[0]]
                assert (a[8], lat, lon) == (t["country"], t["lat"], t["lon"]), a[1]
                del original[t["id"]]
            if not (
                29 < lat < 47
                and -5.81 < lon < 36.5
                and a[7] in ("PPL", "PPLA4", "PPLA3", "PPLA2")
            ):
                continue
            if a[8] == "EG" and lon > 32 and lat < 31.18:
                continue  # Exclude the Suez Canal, its lakes and the Red Sea.
            yield (-int(a[14]), a[0], a[1], a[8], lat, lon, a[17])


def populate(path, atlas, land, sea, shore):
    from build import EAST, NORTH, find_crossing, xy

    originals = {t["id"]: t for t in atlas["towns"]}
    rows = sorted(candidates(path, originals))
    assert not originals, originals.keys()
    # Keep large coastal cities whose gazetteer centre lies well behind the waterfront.
    large = {
        "Barcelona",
        "Valencia",
        "Cagliari",
        "Rimini",
        "Antalya",
        "Tripoli",
        "Misratah",
        "Gaza",
    }
    gateways = {
        "gn-255274": "Athens (Piraeus)",
        "gn-2470656": "Tunis (La Goulette)",
        "gn-3174741": "Rome (Lido di Ostia)",
        "gn-3173927": "Pisa (Marina di Pisa)",
    }
    towns = []
    for t in atlas["towns"]:
        x, z = ((t["landing"][k] + t["approach"][k]) / 2 for k in ("x", "z"))
        if (x - t["pos"]["x"]) ** 2 + (z - t["pos"]["z"]) ** 2 > 2000**2 and t[
            "name"
        ] not in large:
            continue
        if t["name"] in ("Piraeus", "La Goulette"):
            t["rank"] = 1
        assert land.contains(geo.Point(t["pos"]["x"], t["pos"]["z"])), t["name"]
        t["name"] = gateways.get(t["id"], t["name"])
        towns.append(t)
    geo.prepare(land)
    geo.prepare(sea)
    coords, index = geo.get_coordinates(shore, return_index=True)
    edges = np.stack([coords[:-1], coords[1:]], axis=1)[index[:-1] == index[1:]]
    tree = geo.STRtree(geo.linestrings(edges))
    occupied = {t["id"] for t in atlas["towns"]}
    locations = [(p["x"], p["z"]) for t in towns for p in (t["landing"], t["pos"])]
    villages = []
    for neg_population, code, name, country, lat, lon, zone in rows:
        if "gn-" + code in occupied:
            continue
        pos = geo.Point((lon - 15) * EAST, (lat - 38) * NORTH)
        anchor = nearest_points(tree.geometries[tree.nearest(pos)], pos)[0]
        if anchor.distance(pos) > (
            2200 if name == "Livorno" else 900
        ) or not land.contains(pos):
            continue
        x, z = anchor.coords[0]
        if any((u - x) ** 2 + (v - z) ** 2 < 5000**2 for u, v in locations):
            continue
        result = find_crossing(anchor, land, sea, tree, True)
        if result is None:
            continue
        villages.append(
            dict(
                id="gn-" + code,
                name=name,
                country=country,
                lat=lat,
                lon=lon,
                timeZone=zone,
                rank=2
                if neg_population <= -80000
                else 3
                if neg_population <= -30000
                else 4,
                pos=xy(pos),
                **result[1],
            )
        )
        locations.append((x, z))
    # Keep the ids of unoccupied sites stable when importing a new gazetteer.
    sites = [
        s
        for s in atlas["sites"]
        if not any(
            (s["landing"]["x"] - x) ** 2 + (s["landing"]["z"] - z) ** 2 < 5000**2
            for x, z in locations
        )
    ]
    print(
        len(towns),
        "original ports,",
        len(villages),
        "additions,",
        len(sites),
        "free sites",
    )
    return dict(towns=towns + villages, sites=sites)
