"""Rebuild sea lanes and harbour access from shore.bin. See docs/mediterranean.md."""

import gzip
import itertools
import json
from pathlib import Path

import numpy as np
import shapely as geo

DATA = Path(__file__).resolve().parents[3] / "shared/data"
WORLD = DATA / "world/mediterranean"


def water():
    values = np.frombuffer(gzip.decompress((WORLD / "shore.bin").read_bytes()), "<i4")
    polygons = []
    i = 0
    while i < len(values):
        end = i + 1 + 2 * values[i]
        polygons.append(geo.Polygon(values[i + 1 : end].reshape(-1, 2).cumsum(axis=0)))
        i = end
    b = json.loads((WORLD / "manifest.json").read_text())["bounds"]
    margin = json.loads((DATA / "sailing/movement.json").read_text())["edgeMarginM"]
    frame = geo.box(
        b["minX"] + margin, b["minZ"] + margin, b["maxX"] - margin, b["maxZ"] - margin
    )
    sea = frame.difference(geo.MultiPolygon(polygons))
    return max(geo.get_parts(sea), key=geo.area)


def buffered(sea):
    # These two surveyed harbour mouths admit a loaded brig, but lose
    # connectivity at the usual 40 m offset. Retain the full local detail.
    towns = json.loads((WORLD / "atlas.json").read_text())["towns"]
    fine = geo.union_all(
        [
            geo.Point(t["pos"]["x"], t["pos"]["z"]).buffer(9000)
            for t in towns
            if t["id"] in {"gn-2509954", "gn-2470996"}
        ]
    )
    geo.prepare(sea)
    cells = []
    for x in range(-2000000, 2000000, 100000):
        for z in range(-1100000, 1100000, 100000):
            tile = geo.box(x, z, x + 100000, z + 100000)
            if not geo.intersects(sea, tile):
                continue
            if geo.contains(sea, tile.buffer(100)):
                cells.append(tile)
                continue
            patch = geo.clip_by_rect(sea, x - 500, z - 500, x + 100500, z + 100500)
            margin = patch.buffer(-40, quad_segs=3)
            inset = geo.simplify(margin, 5).intersection(tile)
            if tile.intersects(fine):
                detail = geo.clip_by_rect(
                    patch, *tile.intersection(fine).buffer(100).bounds
                )
                inset = inset.union(
                    detail.buffer(-32.5, quad_segs=6)
                    .intersection(fine)
                    .intersection(tile)
                )
            cells.append(inset)
    print("tiles", len(cells), flush=True)
    return geo.union_all(cells)


def shore_edges(sea):
    # Index the rings separately so no phantom edge joins successive islands.
    coords, index = geo.get_coordinates(geo.get_parts(sea.boundary), return_index=True)
    edges = np.stack([coords[:-1], coords[1:]], axis=1)[index[:-1] == index[1:]]
    return geo.STRtree(geo.linestrings(edges))


def prune(nodes, sea):
    from collections import deque

    from scipy.spatial import cKDTree

    # Keep gates near each town and across the basin. Prune terminal
    # triangle branches, then bypass degree-two gates only after testing
    # the proposed shortcut against the original coast.
    towns = json.loads((WORLD / "atlas.json").read_text())["towns"]
    marks = [[t["pos"]["x"], t["pos"]["z"]] for t in towns]
    tree = cKDTree(nodes[:, :2])
    keep = np.zeros(len(nodes), dtype=bool)
    keep[tree.query(marks, k=6)[1]] = True
    _, indices = np.unique(nodes[:, :2] // 600, axis=0, return_index=True)
    keep[indices] = True
    alive = np.ones(len(nodes), dtype=bool)
    adjacent = nodes[:, 2:]
    leaves = deque(
        np.flatnonzero((adjacent.reshape(-1, 2, 2) < 0).all(axis=2).any(axis=1) & ~keep)
    )
    while leaves:
        i = leaves.popleft()
        if not alive[i]:
            continue
        alive[i] = False
        for j in adjacent[i]:
            if j < 0:
                continue
            k = adjacent[j]
            k[k == i] = -1
            if not keep[j] and ((k[0] < 0 and k[1] < 0) or (k[2] < 0 and k[3] < 0)):
                leaves.append(j)
    print("After pruning", alive.sum(), flush=True)
    shore = shore_edges(sea)
    for _ in range(12):
        ids = np.flatnonzero(alive & ~keep & ((adjacent >= 0).sum(axis=1) == 2))
        a, b = np.sort(adjacent[ids])[:, 2:].T
        candidates = np.abs(nodes[a, :2] - nodes[b, :2]).max(axis=1) < 15000
        i, a, b = ids[candidates], a[candidates], b[candidates]
        lines = geo.linestrings(np.stack([nodes[a, :2], nodes[b, :2]], axis=1))
        clear = np.ones(len(i), dtype=bool)
        clear[shore.query(lines, predicate="dwithin", distance=34)[0]] = False
        changed = np.zeros(len(nodes), dtype=bool)
        for j, u, v in zip(i[clear], a[clear], b[clear]):
            if changed[j] or v in adjacent[u]:
                continue
            changed[u] = changed[v] = True
            adjacent[u, adjacent[u] == j] = v
            adjacent[v, adjacent[v] == j] = u
            alive[j] = False
        print("Reduced", alive.sum(), flush=True)
        if not np.any(changed):
            break
    ids = np.append(np.where(alive, alive.cumsum() - 1, -1), -1)
    result = nodes[alive]
    result[:, 2:] = ids[result[:, 2:]]
    return result


def verify(nodes, sea):
    """Check all links against the source, independently of the browser."""
    from scipy.sparse import csr_matrix
    from scipy.sparse.csgraph import connected_components

    clearance = json.loads((DATA / "sailing/navigation.json").read_text())["clearanceM"]
    a, col = np.nonzero(nodes[:, 2:] >= 0)
    b = nodes[a, col + 2]
    graph = csr_matrix((np.ones(len(a)), (a, b)), shape=(len(nodes), len(nodes)))
    if (graph != graph.T).nnz or connected_components(
        graph, directed=False, return_labels=False
    ) != 1:
        raise ValueError("Sea lanes must be reciprocal and connected")
    if not geo.contains_xy(sea, *nodes[:, :2].T).all():
        raise ValueError("Gate outside navigable water")
    shore = shore_edges(sea)
    a, b = a[a < b], b[a < b]
    for k in range(0, len(a), 10000):
        i, j = a[k : k + 10000], b[k : k + 10000]
        lines = geo.linestrings(np.stack([nodes[i, :2], nodes[j, :2]], axis=1))
        if shore.query(lines, predicate="dwithin", distance=clearance).size:
            raise ValueError("Navigation edge inside shore margin")
    print("Verified", len(nodes), "gates and", len(a), "links", flush=True)


def berths(nodes, sea):
    from build import find_crossing, write
    from scipy.spatial import cKDTree
    from shapely.ops import nearest_points

    atlas = json.loads((WORLD / "atlas.json").read_text())
    config = json.loads((DATA / "sailing/navigation.json").read_text())
    gates = cKDTree(nodes[:, :2])
    tree = shore_edges(sea)
    land = geo.box(*sea.bounds).difference(sea)
    geo.prepare(land)
    geo.prepare(sea)

    def connected(p):
        start = [p["x"], p["z"]]
        ids = gates.query(start, k=config["maxCandidates"])[1]
        for i in ids:
            leg = geo.LineString([start, nodes[i, :2]])
            if not len(
                tree.query(
                    leg, predicate="dwithin", distance=config["clearanceM"] + 0.1
                )
            ):
                return True
        return False

    count = 0
    for town in atlas["towns"]:
        if connected(town["approach"]):
            continue
        pos = geo.Point(town["pos"]["x"], town["pos"]["z"])
        limit = 900 if town["rank"] == 4 else 4698
        edges = tree.geometries.take(tree.query(pos.buffer(limit)))
        seen = set()
        for k in geo.distance(edges, pos).argsort():
            p = nearest_points(edges[k], pos)[0]
            key = (round(p.x / 20), round(p.y / 20))
            if key in seen or p.distance(pos) > limit:
                continue
            seen.add(key)
            result = find_crossing(p, land, sea, tree, True)
            if result and connected(result[1]["approach"]):
                town.update(result[1])
                count += 1
                break
        else:
            print("blocked", town["name"], len(seen), flush=True)
    print("Berths", count, flush=True)
    write("atlas.json", atlas)


def build():
    sea = water()
    print("Sea", geo.get_num_coordinates(sea), flush=True)
    lanes = buffered(sea)
    basin = max(geo.get_parts(lanes), key=geo.area)
    print("Fairways", geo.get_num_coordinates(basin), flush=True)
    triangles = geo.get_coordinates(geo.constrained_delaunay_triangles(basin)).reshape(
        -1, 4, 2
    )
    # Each shared triangle side is a gate. The midpoint connects to the other
    # gates in either adjacent triangle (at most four neighbours).
    gates = {}
    links = []
    for tri in triangles:
        tri = tri.tolist()
        ids = []
        for a, b in itertools.pairwise(tri):
            key = tuple(a + b if a < b else b + a)
            ids.append(gates.setdefault(key, len(gates)))
        links.append(ids)
    links = np.asarray(links)
    shared = np.bincount(links.ravel()) == 2
    indices = np.where(shared, shared.cumsum() - 1, -1)
    nodes = np.full((shared.sum(), 6), -1, dtype="<i4")
    nodes[:, :2] = np.rint(np.array(list(gates))[shared].reshape(-1, 2, 2).mean(axis=1))
    seen = set()
    for triangle in indices[links].tolist():
        for i in triangle:
            if i >= 0:
                k = 4 if i in seen else 2
                nodes[i, k : k + 2] = [j for j in triangle if i != j]
                seen.add(i)
    print("Gates", len(nodes), flush=True)
    del gates, links, triangles, seen
    nodes = prune(nodes, sea)
    verify(nodes, sea)
    (WORLD / "lanes.bin").write_bytes(gzip.compress(nodes.tobytes(), mtime=0))
    berths(nodes, sea)


if __name__ == "__main__":
    build()
