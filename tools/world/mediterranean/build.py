"""Build the strategic chart and weather points. See docs/mediterranean.md."""
import csv
import hashlib
import json
import math
import sys
from pathlib import Path

import shapefile
import shapely as geo
from shapely.affinity import affine_transform
from shapely.geometry import Point, box, shape
from shapely.ops import nearest_points

HERE = Path(__file__).resolve().parent
WORLD = HERE.parents[2] / "shared/data/world"
OUT = WORLD / "mediterranean"
FRAME = box(-7, 29, 37, 47)
NORTH = 111320
EAST = NORTH * math.cos(math.radians(38))


def project(g):
    return affine_transform(g, [EAST, 0, 0, NORTH, -15 * EAST, -38 * NORTH])


def xy(p):
    return dict(x=round(p.x), z=round(p.y))


def coast(directory):
    pieces = []
    for name, digest in [
        ("land.zip", "e547d749445eaa0964aba76738090ec88f5e63c4585122170f98c67a7ea922dc"),
        ("minor.zip", "47c0b3ce26df7b4dbabdbb251023918cb2f5c83462a426288f1f253da7284db2"),
    ]:
        path = directory / name
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError(f"Unexpected Natural Earth archive {path}")
        with shapefile.Reader(str(path)) as reader:
            for item in reader.iterShapes(bbox=FRAME.bounds):
                pieces.append(shape(item.__geo_interface__).intersection(FRAME))
    land = geo.set_precision(project(geo.union_all(pieces)), 1)
    frame = project(FRAME)
    # Limit landings to the connected basin, ending at the northern Bosphorus.
    water = frame.difference(land).difference(project(box(28.8, 41.23, 29.3, 41.30)))
    sea = max(geo.get_parts(water), key=lambda p: p.area)
    shore = sea.boundary.intersection(land.boundary).difference(frame.boundary.buffer(10))
    return frame, land, sea, geo.line_merge(shore)


def landing(p, land, sea, harbour=False):
    # Step to both sides of the actual boundary. Reject points in narrow spurs/inlets
    # where the approach or the landing would cross another shore.
    for depth in (350, 150, 50):
        candidates = []
        for i in range(16):
            angle = i * math.pi / 8
            dx, dz = depth * math.cos(angle), depth * math.sin(angle)
            a, b = Point(p.x + dx, p.y + dz), Point(p.x - dx, p.y - dz)
            if land.contains(a.buffer(20)) and sea.contains(b.buffer(20)):
                line = geo.LineString([a, b])
                if line.intersection(sea.boundary).geom_type == "Point":
                    crossing = dict(landing=xy(a), approach=xy(b))
                    if not harbour:
                        return crossing
                    # Prefer a broad quay facing open water to a glancing approach.
                    score = min(sea.boundary.distance(a), land.distance(b))
                    candidates.append((score, crossing))
        if candidates:
            return max(candidates, key=lambda pair: pair[0])[1]
    raise ValueError(f"Cannot land near {p}")


def places(land, sea, shore):
    geo.prepare(land)
    geo.prepare(sea)
    towns, sites = [], []
    for r in csv.DictReader((HERE / "ports.csv").open()):
        lat, lon = float(r["lat"]), float(r["lon"])
        pos = project(Point(lon, lat))
        p = nearest_points(shore, pos)[0]
        if p.distance(pos) > 12500:
            raise ValueError(r)
        towns.append(dict(id="gn-" + r["geoname"], name=r["name"], country=r["country"],
                          lat=lat, lon=lon, timeZone=r["timeZone"], rank=int(r["rank"]),
                          pos=xy(pos), **landing(p, land, sea, harbour=True)))
    occupied = [Point(t["landing"]["x"], t["landing"]["z"]) for t in towns]
    for line in geo.get_parts(shore):
        for i in range(5000, int(line.length), 10000):
            p = line.interpolate(i)
            if min(geo.distance(p, occupied)) < 12500:
                continue
            try:
                crossing = landing(p, land, sea)
            except ValueError:
                # A tiny skerry cannot accommodate a settlement.
                continue
            sites.append(dict(id=f"shore-{round(p.x)}-{round(p.y)}", **crossing))
            occupied.append(p)
    return towns, sites


def weather(towns, sea):
    source = json.loads((WORLD / "weather-regions.json").read_text())
    base = source["regions"]
    ports = {r["name"]: r["id"] for r in base if r["kind"] == "port"}
    extra = []
    for t in towns:
        t["weatherId"] = ports.get(t["name"], "port-" + t["id"])
        if t["name"] not in ports:
            extra.append(dict(id=t["weatherId"], name=t["name"] + " · " + t["country"], kind="port", lat=t["lat"], lon=t["lon"], timeZone=t["timeZone"]))
    # Supplement the old sea cells and harbour stations. Fill gaps inland too,
    # including the chart edges, for later excursions beyond the waterfront.
    anchors = base + extra
    points = [project(Point(r["lon"], r["lat"])) for r in anchors]
    grid = []
    for lat in range(29, 48):
        for lon in range(-7, 38):
            p = project(Point(lon, lat))
            d = geo.distance(p, points)
            if d.min() < 45000:
                continue
            if not sea.contains(p) and (lat % 2 == 0 or lon % 2 == 0):
                continue
            grid.append(dict(id=f"atlas-{lat}n-{abs(lon)}{'w' if lon < 0 else 'e'}",
                             kind="point", lat=lat, lon=lon, timeZone=anchors[d.argmin()]["timeZone"]))
    write("weather.json", extra + grid)


def write(name, data):
    (OUT / name).write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace("},{", "},\n{") + "\n")


def main():
    frame, land, sea, shore = coast(Path(sys.argv[1]))
    towns, sites = places(land, sea, shore)
    weather(towns, sea)
    bounds = dict(zip(("minX", "minZ", "maxX", "maxZ"), map(round, frame.bounds)))
    rings = [[xy(Point(p)) for p in poly.exterior.coords] for poly in geo.get_parts(land)]
    home = next(t for t in towns if t["id"] == "gn-3164603")
    start, end = home["approach"], home["landing"]
    heading = math.atan2(end["x"]-start["x"], end["z"]-start["z"]) % math.tau
    write("manifest.json", dict(regionId="mediterranean", bounds=bounds, weather="regional",
                                originLat=38, originLon=15, chart="coast.json",
                                spawn=dict(pos=start, headingRad=round(heading, 6))))
    write("atlas.json", dict(towns=towns, sites=sites))
    write("coast.json", dict(coastlines=rings))
    print(len(rings), "land polygons,", len(towns), "towns,", len(sites), "other shores")


if __name__ == "__main__":
    main()
