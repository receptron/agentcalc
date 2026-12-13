// GEODIST, POLYGON.AREA, POLYGON.CENTROID, POINT.IN.POLYGON, CONVEXHULL and NEAREST against geographiclib,
// scikit-learn, shapely and scipy over the cases tests/tools/generate_geometry_reference.py drew, their
// argument rules both ways, and properties over generated points, which print their seed; rerun them with
// GEOMETRY_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { assertRelativelyClose } from "./closeness.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import type { Point } from "../../src/engine/functions/delaunay-math.ts";
import { geodesicDistance } from "../../src/engine/functions/geodesic-inverse-math.ts";
import { haversineKm, nearestTo } from "../../src/engine/functions/nearest-math.ts";
import { convexHull, pointInPolygon, polygonArea, polygonCentroid } from "../../src/engine/functions/plane-geometry-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

const SEED = Number(process.env["GEOMETRY_SEED"] ?? 20261213);
const TRIALS = 60;
// The issue pins the ellipsoidal distance to 1e-6 m.
const GEODESIC_TOLERANCE_M = 1e-6;
const TOLERANCE = 1e-12;
const COLUMNS = "ABCDEFGHIJ";

interface GeodesicCase {
  kind: "geodesic";
  from: Point;
  to: Point;
  wgs84M: number;
  /** Left out (null) for a nearly antipodal pair, where haversine itself loses its last digits. */
  sphereKm: number | null;
}
interface PolygonCase {
  kind: "polygon";
  ring: Point[];
  area: number;
  centroid: Point;
  points: Point[];
  contains: boolean[];
  covers: boolean[];
}
interface HullCase {
  kind: "hull";
  points: Point[];
  vertices: number[];
}
interface NearestCase {
  kind: "nearest";
  metric: string;
  points: number[][];
  queries: number[][];
  k: number;
  indices: number[][];
  distances: number[][];
}
type GeometryCase = GeodesicCase | PolygonCase | HullCase | NearestCase;

const KINDS = ["geodesic", "polygon", "hull", "nearest"];
const isGeometryCase = (value: unknown): value is GeometryCase => isObject(value) && KINDS.includes(String(Reflect.get(value, "kind")));
const cases = referenceCases("geometry-reference.json", isGeometryCase);
const ofKind = <K extends GeometryCase["kind"]>(kind: K): Extract<GeometryCase, { kind: K }>[] =>
  cases.filter((each): each is Extract<GeometryCase, { kind: K }> => each.kind === kind);

/** The range of `width` columns from column `first` over `height` rows. */
const rangeOf = (first: number, width: number, height: number): string => `${COLUMNS[first]}1:${COLUMNS[first + width - 1]}${height}`;

/** Tables side by side from column A, each padded with blanks to the tallest. */
function sideBySide(tables: readonly (readonly (readonly StoredCellValue[])[])[]): StoredCellValue[][] {
  const height = Math.max(...tables.map((table) => table.length));
  return Array.from({ length: height }, (_, row) => tables.flatMap((table) => [...(table[row] ?? Array.from({ length: table[0]?.length ?? 0 }, () => ""))]));
}

const geodist = (from: Point, to: Point, options: string): CellValue => spilledBeside(`=GEODIST(A1,B1,C1,D1${options})`, [[...from, ...to]])[0]?.[0] ?? "";

describe("against geographiclib, scikit-learn, shapely and scipy", () => {
  it("answers GEODIST on the WGS84 ellipsoid to 1e-6 m and on the sphere to 1e-12 away from antipodes", () => {
    ofKind("geodesic").forEach(({ from, to, wgs84M, sphereKm }) => {
      const label = `${from.join(",")} to ${to.join(",")}`;
      const ellipsoid = geodist(from, to, ',"m"');
      assert.ok(typeof ellipsoid === "number" && Math.abs(ellipsoid - wgs84M) <= GEODESIC_TOLERANCE_M, `${label}: ${String(ellipsoid)} vs ${wgs84M}`);
      if (sphereKm !== null) assertRelativelyClose(geodist(from, to, ',"km","sphere"'), sphereKm, label, TOLERANCE);
    });
  });

  it("answers POLYGON.AREA, POLYGON.CENTROID and POINT.IN.POLYGON as shapely", () => {
    ofKind("polygon").forEach((each, index) => {
      const rows = sideBySide([each.ring, each.points]);
      const ring = rangeOf(0, 2, each.ring.length);
      const points = rangeOf(2, 2, each.points.length);
      assertRelativelyClose(spilledBeside(`=POLYGON.AREA(${ring})`, rows)[0]?.[0], each.area, `area ${index}`, TOLERANCE);
      const [centroid = []] = spilledBeside(`=POLYGON.CENTROID(${ring})`, rows);
      each.centroid.forEach((coordinate, at) => assertRelativelyClose(centroid[at], coordinate, `centroid ${index}`, TOLERANCE));
      assert.deepEqual(
        spilledBeside(`=POINT.IN.POLYGON(${ring},${points})`, rows).map(([cell]) => cell),
        each.contains,
        `contains ${index}`,
      );
      assert.deepEqual(
        spilledBeside(`=POINT.IN.POLYGON(${ring},${points},TRUE)`, rows).map(([cell]) => cell),
        each.covers,
        `covers ${index}`,
      );
    });
  });

  it("answers CONVEXHULL as scipy's vertices, counter-clockwise from the lowest x", () => {
    ofKind("hull").forEach(({ points, vertices }, index) => {
      const hull = spilledBeside(`=CONVEXHULL(${rangeOf(0, 2, points.length)})`, points);
      const start = vertices.findIndex((vertex) => points[vertex]?.[0] === hull[0]?.[0]);
      const rotated = [...vertices.slice(start), ...vertices.slice(0, start)];
      assert.deepEqual(
        hull,
        rotated.map((vertex) => points[vertex]),
        `hull ${index}`,
      );
    });
  });

  it("answers NEAREST as scipy's KDTree.query and scikit-learn's haversine, row numbers then distances", () => {
    ofKind("nearest").forEach((each, index) => {
      const width = each.points[0]?.length ?? 0;
      const rows = sideBySide([each.points, each.queries]);
      const formula = `=NEAREST(${rangeOf(0, width, each.points.length)},${rangeOf(width, width, each.queries.length)},${each.k},"${each.metric}")`;
      spilledBeside(formula, rows).forEach((row, query) => {
        assert.deepEqual(
          row.slice(0, each.k),
          (each.indices[query] ?? []).map((at) => at + 1),
          `nearest ${index} query ${query}`,
        );
        (each.distances[query] ?? []).forEach((distance, at) => assertRelativelyClose(row[each.k + at], distance, `distance ${index}`, TOLERANCE));
      });
    });
  });
});

const SQUARE: Point[] = [
  [0, 0],
  [4, 0],
  [4, 4],
  [0, 4],
];

describe("argument rules", () => {
  it("reads GEODIST's unit and model, and refuses a latitude past a pole", () => {
    const metres = Number(formulaValue('=GEODIST(0,0,0,1,"m")'));
    assertRelativelyClose(formulaValue("=GEODIST(0,0,0,1)"), metres / 1000, "km is the default");
    assertRelativelyClose(formulaValue('=GEODIST(0,0,0,1,"mi")'), metres / 1609.344, "statute miles");
    assertRelativelyClose(formulaValue('=GEODIST(0,0,0,1,"nmi")'), metres / 1852, "nautical miles");
    assertRelativelyClose(formulaValue('=GEODIST(0,0,0,1,"km","sphere")'), (6371.0088 * Math.PI) / 180, "one degree of the sphere");
    assert.equal(formulaValue("=GEODIST(90.0001,0,0,0)"), "#NUM!");
    assert.equal(formulaValue("=GEODIST(0,0,-91,0)"), "#NUM!");
    assert.equal(formulaValue('=GEODIST(0,0,0,0,"ft")'), "#VALUE!");
    assert.equal(formulaValue('=GEODIST(0,0,0,0,"km","flat")'), "#VALUE!");
    assert.equal(formulaValue('=GEODIST("north",0,0,0)'), "#VALUE!");
    assert.equal(formulaValue("=GEODIST(1/0,0,0,0)"), "#DIV/0!");
    assert.equal(formulaValue("=GEODIST(12,34,12,34)"), 0);
  });

  it("answers GEODIST elementwise over ranges", () => {
    const rows = [
      [0, 0, 0, 1],
      [0, 0, 1, 0],
    ];
    const answers = spilledBeside("=GEODIST(A1:A2,B1:B2,C1:C2,D1:D2)", rows).map(([cell]) => cell);
    assert.deepEqual(
      answers,
      rows.map(([a = 0, b = 0, c = 0, d = 0]) => geodesicDistance(a, b, c, d) / 1000),
    );
  });

  it("reads a polygon as rows of two numbers, at least three of them", () => {
    assert.equal(spilledBeside("=POLYGON.AREA(A1:B4)", SQUARE)[0]?.[0], 16);
    assert.deepEqual(spilledBeside("=POLYGON.CENTROID(A1:B4)", SQUARE), [[2, 2]]);
    assert.equal(spilledBeside("=POLYGON.AREA(A1:B5)", [...SQUARE, [0, 0]])[0]?.[0], 16, "a repeated closing vertex changes nothing");
    assert.equal(spilledBeside("=POLYGON.AREA(A1:B2)", SQUARE)[0]?.[0], "#NUM!");
    assert.equal(spilledBeside("=POLYGON.AREA(A1:B4)", [...SQUARE.slice(0, 3), [0, "x"]])[0]?.[0], "#VALUE!");
    assert.equal(
      spilledBeside(
        "=POLYGON.AREA(A1:C4)",
        SQUARE.map((point) => [...point, 1]),
      )[0]?.[0],
      "#VALUE!",
    );
    assert.equal(
      spilledBeside("=POLYGON.CENTROID(A1:B3)", [
        [0, 0],
        [1, 1],
        [2, 2],
      ])[0]?.[0],
      "#DIV/0!",
    );
  });
});

describe("argument rules", () => {
  it("decides an edge point by boundary and answers blank for a points row that is not two numbers", () => {
    const rows = sideBySide([
      SQUARE,
      [
        [2, 0],
        [2, 2],
        [5, 5],
        ["", ""],
        [4, 4],
      ],
    ]);
    const decided = (boundary: string): CellValue[] => spilledBeside(`=POINT.IN.POLYGON(A1:B4,C1:D5${boundary})`, rows).map(([cell]) => cell);
    assert.deepEqual(decided(""), [false, true, false, false]);
    assert.deepEqual(decided(",TRUE"), [true, true, false, true]);
    const all = spilledBeside("=POINT.IN.POLYGON(A1:B4,C1:D5)", rows);
    assert.equal(all.length, 4, "the blank row's answer is blank");
  });

  it("leaves edge points out of CONVEXHULL and refuses points with no area", () => {
    const rows = [...SQUARE, [2, 0], [2, 2], [4, 2]];
    assert.deepEqual(spilledBeside("=CONVEXHULL(A1:B7)", rows), SQUARE);
    assert.equal(
      spilledBeside("=CONVEXHULL(A1:B3)", [
        [0, 0],
        [1, 1],
        [3, 3],
      ])[0]?.[0],
      "#NUM!",
    );
    assert.equal(
      spilledBeside("=CONVEXHULL(A1:B2)", [
        [0, 0],
        [1, 1],
      ])[0]?.[0],
      "#NUM!",
    );
  });
});

describe("argument rules", () => {
  it("breaks NEAREST ties by the lower row and refuses k outside the points", () => {
    const rows = sideBySide([
      [
        [1, 0],
        [-1, 0],
        [0, 1],
      ],
      [[0, 0]],
    ]);
    assert.deepEqual(spilledBeside("=NEAREST(A1:B3,C1:D1,3)", rows), [[1, 2, 3, 1, 1, 1]]);
    assert.equal(spilledBeside("=NEAREST(A1:B3,C1:D1,0)", rows)[0]?.[0], "#NUM!");
    assert.equal(spilledBeside("=NEAREST(A1:B3,C1:D1,4)", rows)[0]?.[0], "#NUM!");
    assert.equal(spilledBeside("=NEAREST(A1:B3,C1:C1)", rows)[0]?.[0], "#VALUE!");
    assert.equal(spilledBeside('=NEAREST(A1:B3,C1:D1,1,"manhattan")', rows)[0]?.[0], "#VALUE!");
    assert.equal(spilledBeside('=NEAREST(A1:A3,C1:C1,1,"haversine")', rows)[0]?.[0], "#VALUE!");
  });
});

const coordinate = (random: Random, span: number): number => (random() - 0.5) * 2 * span;
const randomPoint = (random: Random): Point => [coordinate(random, 90), coordinate(random, 180)];
const cloud = (random: Random, count: number): Point[] => Array.from({ length: count }, () => [coordinate(random, 100), coordinate(random, 100)]);

/** A polygon star-shaped about the origin: vertices at increasing angles. */
function starPolygon(random: Random): Point[] {
  const count = 3 + Math.floor(random() * 12);
  const angles = Array.from({ length: count }, () => random() * 2 * Math.PI).sort((a, b) => a - b);
  return angles.map((angle) => {
    const radius = 1 + random() * 10;
    return [radius * Math.cos(angle), radius * Math.sin(angle)];
  });
}

describe(`properties over generated points (GEOMETRY_SEED=${SEED})`, () => {
  it("makes the geodesic symmetric, non-negative and no longer than a detour", () => {
    forTrials(SEED, TRIALS, (random) => {
      const [a, b, c] = [randomPoint(random), randomPoint(random), randomPoint(random)];
      const ab = geodesicDistance(...a, ...b);
      assert.ok(Math.abs(ab - geodesicDistance(...b, ...a)) <= GEODESIC_TOLERANCE_M, "symmetric");
      assert.ok(ab >= 0 && ab <= geodesicDistance(...a, ...c) + geodesicDistance(...c, ...b) + GEODESIC_TOLERANCE_M, "triangle inequality");
      const sphere = haversineKm(a, b) * 1000;
      assert.ok(Math.abs(ab - sphere) <= 0.01 * Math.max(sphere, 1), "the sphere is within a percent of the ellipsoid");
    });
  });

  it("keeps a polygon's area and centroid under a turn of its vertex list, a reversal and a shift", () => {
    forTrials(SEED, TRIALS, (random) => {
      const ring = starPolygon(random);
      const turned = [...ring.slice(1), ...ring.slice(0, 1)];
      const shift: Point = [coordinate(random, 1e4), coordinate(random, 1e4)];
      const shifted = ring.map(([x, y]): Point => [x + shift[0], y + shift[1]]);
      [turned, ring.toReversed(), shifted].forEach((other) => assertRelativelyClose(polygonArea(other), polygonArea(ring), "area", 1e-9));
      const [x = 0, y = 0] = polygonCentroid(ring) ?? [];
      const [sx = 0, sy = 0] = polygonCentroid(shifted) ?? [];
      assertRelativelyClose(sx - shift[0], x, "centroid x", 1e-9);
      assertRelativelyClose(sy - shift[1], y, "centroid y", 1e-9);
    });
  });

  it("makes a hull that covers every point", () => {
    forTrials(SEED, TRIALS, (random) => {
      const points = cloud(random, 3 + Math.floor(random() * 50));
      const hull = (convexHull(points) ?? []).map((index) => points[index] ?? [0, 0]);
      assert.ok(
        points.every((point) => pointInPolygon(hull, point, true)),
        "covers every point",
      );
      assert.ok(polygonArea(hull) > 0, "spans an area");
    });
  });

  it("finds the nearest points that a full sort of the distances finds", () => {
    forTrials(SEED, TRIALS, (random) => {
      const points = cloud(random, 1 + Math.floor(random() * 30));
      const query = cloud(random, 1)[0] ?? [0, 0];
      const k = 1 + Math.floor(random() * points.length);
      const sorted = points.map((point) => Math.hypot(point[0] - query[0], point[1] - query[1])).sort((a, b) => a - b);
      const found = nearestTo(points, query, k, (u, v) => Math.hypot((u[0] ?? 0) - (v[0] ?? 0), (u[1] ?? 0) - (v[1] ?? 0)));
      assert.deepEqual(found.distances, sorted.slice(0, k));
    });
  });
});
