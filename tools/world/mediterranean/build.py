"""Build the strategic chart and weather points. See docs/mediterranean.md."""

import csv
import gzip
import hashlib
import json
import math
import struct
import sys
import zlib
from pathlib import Path

import numpy as np
import pyogrio.raw
import rasterio.features
import shapely as geo
from scipy import ndimage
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


def get_land(directory):
    path = directory / "land-polygons-split-4326/land_polygons.shp"
    with path.open("rb") as f:
        if (
            hashlib.file_digest(f, "sha256").hexdigest()
            != "02bb0ccda4df447060eea21a4dee365514a85e2ed0d569579b8512ba2e3df9e8"
        ):
            raise ValueError("Unexpected OpenStreetMap snapshot")
    raw = pyogrio.raw.read(path, bbox=FRAME.bounds, columns=[])[2]
    shapes = geo.from_wkb(raw)
    shapes = shapes[geo.area(shapes) > 2e-7]
    print("input", len(shapes), geo.get_num_coordinates(shapes).sum(), flush=True)
    pieces = []
    for p in shapes:
        p = geo.clip_by_rect(p, *FRAME.bounds)
        if p.is_empty:
            continue
        if not p.is_valid:
            p = geo.make_valid(p)
        for part in geo.get_parts(p):
            if part.geom_type == "Polygon":
                pieces.append(project(part))
    print("union", len(pieces), flush=True)
    whole = geo.union_all(pieces)
    print("unioned", geo.get_num_coordinates(whole), flush=True)
    # Discard interior lakes. Keep offshore islands even at close quarters.
    polys = [
        geo.Polygon(p.exterior)
        for p in geo.get_parts(whole)
        if p.geom_type == "Polygon" and p.area > 3000
    ]
    simple = geo.simplify(polys, 12)
    land = geo.set_precision(geo.union_all(simple), 1)
    print(
        "simplified",
        len(land.geoms),
        geo.get_num_coordinates(land),
        len([p for p in land.geoms if p.interiors]),
        flush=True,
    )
    return geo.union_all(
        [geo.Polygon(p.exterior) for p in geo.get_parts(geo.set_precision(land, 0))]
    )


def lagoon(land, path):
    # The OSM ocean layer ends at the lagoon inlets. Only cut out permanent water
    # connected to the open Adriatic, retaining the barrier islands and dry banks.
    with path.open("rb") as f:
        if (
            hashlib.file_digest(f, "sha256").hexdigest()
            != "80f665ce258f470e3d18facf5842f3451c5d66e7010d130bc2d3b1e387f8b7b4"
        ):
            raise ValueError("Unexpected WorldCover tile")
    with rasterio.open(path) as src:
        w = src.window(12.05, 45.18, 12.62, 45.6).round_offsets().round_lengths()
        transform = src.window_transform(w)
        pixels = src.read(1, window=w) == 80
        mask = ndimage.gaussian_filter(pixels.astype("f"), 1.1) > 0.5
        labels, _ = ndimage.label(mask)
        x, y = ~transform * (12.48, 45.33)
        ocean = labels[int(y), int(x)]
        x, y = ~transform * (12.341, 45.431)
        if not ocean or ocean != labels[int(y), int(x)]:
            raise ValueError("Disconnected lagoon")
        wet = labels == ocean
        outline = next(
            rasterio.features.shapes(wet.astype("uint8"), mask=wet, transform=transform)
        )[0]
    water = project(geo.make_valid(shape(outline)))
    water = geo.set_precision(geo.simplify(water, 11), 1)
    result = land.difference(water)
    return geo.MultiPolygon(
        [p for p in geo.get_parts(result) if p.geom_type == "Polygon" and p.area > 3000]
    )


def coast(land):
    frame = geo.set_precision(project(FRAME), 1)
    # Restrict landing candidates to the connected basin up to the northern Bosphorus.
    water = frame.difference(land).difference(project(box(28.8, 41.23, 29.3, 41.30)))
    sea = max(geo.get_parts(water), key=lambda p: p.area)
    # Exclude the frame edges and the artificial northern limit.
    parts = []
    for line in geo.get_parts(sea.boundary):
        line = line.difference(frame.boundary.buffer(10)).difference(
            project(box(28.8, 41.23, 29.3, 41.30)).buffer(2)
        )
        parts.extend(geo.get_parts(line))
    parts = [g for g in parts if g.length > 0]
    return frame, sea, parts


def find_crossing(p, land, sea, tree, harbour=False):
    # Test the whole approach against nearby coast segments, including small islands.
    nearby = tree.geometries.take(tree.query(p.buffer(450)))
    boundary = geo.multilinestrings(nearby)
    candidates = []
    for depth in (350, 200, 100, 60):
        for i in range(16):
            angle = i * math.pi / 8
            dx, dz = depth * math.cos(angle), depth * math.sin(angle)
            a, b = Point(p.x + dx, p.y + dz), Point(p.x - dx, p.y - dz)
            if not land.contains(a) or not sea.contains(b):
                continue
            room = min(boundary.distance(a), boundary.distance(b))
            if (
                room < 34
                or geo.LineString([a, b]).intersection(boundary).geom_type != "Point"
            ):
                continue
            crossing = dict(landing=xy(a), approach=xy(b))
            if not harbour:
                return 0, crossing
            # Prefer a broad quay backed by dry land and a clear channel out.
            inland = Point(p.x + 90 * dx / depth, p.y + 90 * dz / depth)
            shoreward = (
                min(90, boundary.distance(inland)) if land.contains(inland) else 0
            )
            score = 2 * shoreward + min(room, 160) + depth / 4
            candidates.append((score, crossing))
        if candidates:
            return max(candidates, key=lambda pair: pair[0])
    return None


def places(land, sea, shore):
    geo.prepare(land)
    geo.prepare(sea)
    # Spatially index individual edges. Coast-wide intersections per town are prohibitive.
    coords, index = geo.get_coordinates(shore, return_index=True)
    edges = np.stack([coords[:-1], coords[1:]], axis=1)[index[:-1] == index[1:]]
    tree = geo.STRtree(geo.linestrings(edges))
    towns, sites = [], []
    for r in csv.DictReader((HERE / "ports.csv").open()):
        lat, lon = float(r["lat"]), float(r["lon"])
        pos = project(Point(lon, lat))
        # Start in St Mark's Basin rather than in a narrow canal.
        anchor = project(Point(12.341, 45.4335)) if r["geoname"] == "3164603" else pos
        start = nearest_points(tree.geometries[tree.nearest(anchor)], anchor)[0]
        candidates = []
        for radius in (300, 1200, 4000):
            local = tree.geometries.take(tree.query(start.buffer(radius)))
            measures = geo.distance(local, anchor)
            seen = set()
            for k in measures.argsort():
                p = nearest_points(local[k], anchor)[0]
                cell = (round(p.x / 70), round(p.y / 70))
                if cell in seen:
                    continue
                seen.add(cell)
                result = find_crossing(p, land, sea, tree, True)
                if result:
                    score, pair = result
                    candidates.append((score - 0.6 * p.distance(anchor), pair))
                if len(seen) >= 30 and candidates:
                    break
            if candidates:
                break
        if not candidates or start.distance(pos) > 15000:
            raise ValueError(r)
        crossing = max(candidates, key=lambda item: item[0])[1]
        towns.append(
            dict(
                id="gn-" + r["geoname"],
                name=r["name"],
                country=r["country"],
                lat=lat,
                lon=lon,
                timeZone=r["timeZone"],
                rank=int(r["rank"]),
                pos=xy(pos),
                **crossing,
            )
        )
    print("Port approaches", len(towns), flush=True)
    occupied = [Point(t["landing"]["x"], t["landing"]["z"]) for t in towns]
    for line in shore:
        for i in range(5000, int(line.length), 10000):
            p = line.interpolate(i)
            if min(geo.distance(p, occupied)) < 12500:
                continue
            result = find_crossing(p, land, sea, tree)
            if result:
                sites.append(dict(id=f"shore-{round(p.x)}-{round(p.y)}", **result[1]))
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
            extra.append(
                dict(
                    id=t["weatherId"],
                    name=t["name"] + " · " + t["country"],
                    kind="port",
                    lat=t["lat"],
                    lon=t["lon"],
                    timeZone=t["timeZone"],
                )
            )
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
            if (
                (lon in (-7, 37) or lat in (29, 47) or not sea.contains(p))
                and (lat % 2 == 0 or lon % 2 == 0)
                and (lat, lon) != (40, 24)
            ):
                continue
            grid.append(
                dict(
                    id=f"atlas-{lat}n-{abs(lon)}{'w' if lon < 0 else 'e'}",
                    kind="point",
                    lat=lat,
                    lon=lon,
                    timeZone=anchors[d.argmin()]["timeZone"],
                )
            )
    write("weather.json", extra + grid)


def write(name, data):
    (OUT / name).write_text(
        json.dumps(data, ensure_ascii=False, separators=(",", ":")).replace(
            "},{", "},\n{"
        )
        + "\n"
    )


def pack(land):
    # The client expands delta-coded rings. PHP reads just the intersected 512 m bands.
    rings = bytearray()
    bands = [bytearray() for _ in range(4096)]
    for poly in geo.get_parts(land):
        points = np.asarray(poly.exterior.coords, dtype="<i4")
        rings.extend(struct.pack("<I", len(points)))
        rings.extend(
            np.diff(points, axis=0, prepend=np.zeros((1, 2), dtype="<i4")).tobytes()
        )
        coords = points.tolist()
        for (x, z), (u, v) in zip(coords, coords[1:]):
            if x == u and z == v:
                continue
            edge = struct.pack("<iiii", x, z, u, v)
            for i in range(min(z, v) // 512 + 2048, max(z, v) // 512 + 2049):
                bands[i].extend(edge)
    (OUT / "shore.bin").write_bytes(gzip.compress(rings, mtime=0))
    offset = 4097 * 4
    offsets = [offset]
    body = bytearray()
    for band in bands:
        if band:
            body.extend(zlib.compress(band, 9))
        offsets.append(offset + len(body))
    (OUT / "bands.bin").write_bytes(struct.pack("<4097I", *offsets) + body)
    # Overview only. Omit islands far smaller than a pixel at basin scale.
    overview = [
        geo.simplify(p, 350, preserve_topology=False)
        for p in geo.get_parts(land)
        if p.area >= 150000
    ]
    rings = [
        [dict(x=round(x), z=round(z)) for x, z in part.exterior.coords]
        for part in geo.get_parts(overview)
        if not part.is_empty and part.geom_type == "Polygon"
    ]
    write("coast.json", dict(coastlines=rings))
    print("Overview", len(rings), sum(map(len, rings)), flush=True)


def main():
    directory = Path(sys.argv[1])
    land = lagoon(get_land(directory), directory / "lagoon.tif")
    frame, sea, shore = coast(land)
    towns, sites = places(land, sea, shore)
    weather(towns, sea)
    bounds = dict(zip(("minX", "minZ", "maxX", "maxZ"), map(round, frame.bounds)))
    home = next(t for t in towns if t["id"] == "gn-3164603")
    start, end = home["approach"], home["landing"]
    heading = math.atan2(end["x"] - start["x"], end["z"] - start["z"]) % math.tau
    write(
        "manifest.json",
        dict(
            regionId="mediterranean",
            bounds=bounds,
            weather="regional",
            originLat=38,
            originLon=15,
            chart="shore.bin",
            collisionIndex="bands.bin",
            spawn=dict(pos=start, headingRad=round(heading, 6)),
        ),
    )
    from settlements import populate

    write(
        "atlas.json",
        populate(
            directory / "cities1000.zip",
            dict(towns=towns, sites=sites),
            land,
            sea,
            shore,
        ),
    )
    pack(land)
    print(
        len(land.geoms),
        "land polygons,",
        len(towns),
        "towns,",
        len(sites),
        "other shores",
    )


if __name__ == "__main__":
    main()
