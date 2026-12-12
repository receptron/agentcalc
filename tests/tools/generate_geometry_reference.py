# /// script
# requires-python = ">=3.11"
# dependencies = ["geographiclib==2.1", "shapely==2.2.0", "scikit-learn==1.10.0", "scipy==1.18.1", "numpy==2.5.2"]
# ///
"""Expected values for GEODIST, POLYGON.AREA, POLYGON.CENTROID, POINT.IN.POLYGON, CONVEXHULL and NEAREST.

Run: uv run tests/tools/generate_geometry_reference.py > tests/engine/fixtures/geometry-reference.json
"""

import json
import math
import random
import sys

import numpy as np
from geographiclib.geodesic import Geodesic
from scipy.spatial import ConvexHull, KDTree
from shapely.geometry import Point, Polygon
from sklearn.metrics.pairwise import haversine_distances

SEED = 1667
EARTH_KM = 6371.0088
# Within this many radians of antipodal, haversine's asin is so ill-conditioned that two correct libms differ
# in the last digits of a sine by more than the comparison allows: those pairs record no sphere distance.
NEAR_ANTIPODE_RAD = 1e-3
rng = random.Random(SEED)


def geodesic_case(lat1, lon1, lat2, lon2):
    wgs84 = Geodesic.WGS84.Inverse(lat1, lon1, lat2, lon2)["s12"]
    angle = haversine_distances(np.radians([[lat1, lon1]]), np.radians([[lat2, lon2]]))[0][0]
    sphere = None if angle > math.pi - NEAR_ANTIPODE_RAD else float(angle * EARTH_KM)
    return {"kind": "geodesic", "from": [lat1, lon1], "to": [lat2, lon2], "wgs84M": wgs84, "sphereKm": sphere}


def tiny(scale):
    return rng.uniform(-1, 1) * 10 ** rng.uniform(-scale, 0)


def geodesics():
    random_pairs = [[rng.uniform(-90, 90), rng.uniform(-180, 180), rng.uniform(-90, 90), rng.uniform(-180, 180)] for _ in range(200)]
    antipodal = []
    for _ in range(80):
        lat, lon = rng.uniform(-90, 90), rng.uniform(-180, 180)
        antipodal.append([lat, lon, max(-90, min(90, -lat + tiny(8))), lon + 180 + tiny(8)])
    short = []
    for _ in range(60):
        lat, lon = rng.uniform(-89, 89), rng.uniform(-180, 180)
        short.append([lat, lon, lat + rng.uniform(-1e-3, 1e-3), lon + rng.uniform(-1e-3, 1e-3)])
    special = [
        [0, 0, 0, 0], [0, 0, 0, 90], [0, 0, 0, 179.5], [0, 0, 0, 180], [0, 0, 0.5, 179.5], [90, 0, -90, 0],
        [90, 10, 90, 20], [0, 0, 90, 0], [10, 20, 10, 20], [45, 45, -45, -135], [0, -180, 0, 180],
        [30, 0, -30, 180], [89.9999, 0, -89.9999, 180], [-90, 0, 90, 123], [35.6812, 139.7671, 40.7128, -74.006],
        [51.5074, -0.1278, -33.8688, 151.2093], [0, 0, 0, 359], [-45, 720, 45, -540],
    ]
    return [geodesic_case(*pair) for pair in random_pairs + antipodal + short + special]


def star_polygon(integer):
    n = rng.randint(3, 16)
    angles = sorted(rng.uniform(0, 2 * math.pi) for _ in range(n))
    cx, cy = (rng.randint(-50, 50), rng.randint(-50, 50)) if integer else (rng.uniform(-1e4, 1e4), rng.uniform(-1e4, 1e4))
    ring = []
    for a in angles:
        r = rng.uniform(1, 20)
        x, y = cx + r * math.cos(a), cy + r * math.sin(a)
        ring.append([round(x), round(y)] if integer else [x, y])
    return ring if rng.random() < 0.5 else ring[::-1]


def polygon_case(integer):
    ring = star_polygon(integer)
    polygon = Polygon(ring)
    if not polygon.is_valid or polygon.area == 0:
        return None
    xs, ys = [p[0] for p in ring], [p[1] for p in ring]
    points = [[rng.uniform(min(xs) - 2, max(xs) + 2), rng.uniform(min(ys) - 2, max(ys) + 2)] for _ in range(12)]
    if integer:
        edges = list(zip(ring, ring[1:] + ring[:1]))
        points += [[(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] for a, b in rng.sample(edges, min(3, len(edges)))]
        points += [list(rng.choice(ring))]
    return {
        "kind": "polygon",
        "ring": ring,
        "area": polygon.area,
        "centroid": [polygon.centroid.x, polygon.centroid.y],
        "points": points,
        "contains": [bool(polygon.contains(Point(p))) for p in points],
        "covers": [bool(polygon.covers(Point(p))) for p in points],
    }


def polygons():
    cases = [polygon_case(index % 2 == 0) for index in range(80)]
    return [case for case in cases if case is not None]


def hulls():
    cases = []
    for _ in range(40):
        cloud = np.array([[rng.gauss(0, 1) * 100, rng.gauss(0, 1) * 100] for _ in range(rng.randint(3, 60))])
        cases.append({"kind": "hull", "points": cloud.tolist(), "vertices": ConvexHull(cloud).vertices.tolist()})
    return cases


def euclidean_case():
    width = rng.randint(1, 4)
    points = np.array([[rng.uniform(-10, 10) for _ in range(width)] for _ in range(rng.randint(1, 60))])
    queries = np.array([[rng.uniform(-12, 12) for _ in range(width)] for _ in range(rng.randint(1, 8))])
    k = rng.randint(1, min(5, len(points)))
    distances, indices = KDTree(points).query(queries, k=[*range(1, k + 1)])
    return {"kind": "nearest", "metric": "euclidean", "points": points.tolist(), "queries": queries.tolist(), "k": k, "indices": indices.tolist(), "distances": distances.tolist()}


def haversine_case():
    points = [[rng.uniform(-80, 80), rng.uniform(-180, 180)] for _ in range(rng.randint(1, 60))]
    queries = [[rng.uniform(-80, 80), rng.uniform(-180, 180)] for _ in range(rng.randint(1, 8))]
    k = rng.randint(1, min(5, len(points)))
    table = haversine_distances(np.radians(queries), np.radians(points)) * EARTH_KM
    order = np.argsort(table, axis=1, kind="stable")[:, :k]
    distances = np.take_along_axis(table, order, axis=1)
    return {"kind": "nearest", "metric": "haversine", "points": points, "queries": queries, "k": k, "indices": order.tolist(), "distances": distances.tolist()}


def nearest():
    return [euclidean_case() for _ in range(40)] + [haversine_case() for _ in range(20)]


def main():
    versions = {"geographiclib": "2.1", "shapely": "2.2.0", "scikit-learn": "1.10.0", "scipy": "1.18.1", "numpy": "2.5.2"}
    reference = {**versions, "seed": SEED, "cases": geodesics() + polygons() + hulls() + nearest()}
    json.dump(reference, sys.stdout)
    sys.stdout.write("\n")


if __name__ == "__main__":
    main()
