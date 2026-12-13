// DISTANCE.MATRIX, MAHALANOBIS, KMEANS, LINKAGE, CLUSTERS and DBSCAN, which Excel and Google Sheets do not have.
// Checked against scipy and scikit-learn (fixtures/clustering-reference.json, from
// tests/tools/generate_clustering_reference.py): labels, merge ids and sizes exactly, distances, heights,
// centres and inertia to the stated tolerance. Then the argument rules both ways, and generated properties,
// which print their seed; rerun them with CLUSTERING_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { crossDistances, distanceOf, METRIC_NAMES, parseMetric, type Metric } from "../../src/engine/functions/distance-metrics-math.ts";
import { assignments, lloyd } from "../../src/engine/functions/kmeans-math.ts";
import { LINKAGE_METHODS, linkageTable, type LinkageMethod } from "../../src/engine/functions/linkage-math.ts";
import { flatClusters } from "../../src/engine/functions/flat-clusters-math.ts";
import { dbscanLabels, neighbourhoods, NOISE } from "../../src/engine/functions/dbscan-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

// Distances, heights, centres and inertia: both sides add the same terms, in an order that may differ.
const TIGHT = 1e-12;
// A height in a long merge sequence carries the rounding of each update before it.
const HEIGHT_TOLERANCE = 1e-10;

type Matrix = number[][];

interface DistanceCase {
  kind: "distance";
  metric: string;
  a: Matrix;
  b: Matrix | null;
  expected: Matrix;
}

interface MahalanobisCase {
  kind: "mahalanobis";
  x: Matrix;
  data: Matrix;
  expected: number[];
}

interface KMeansCase {
  kind: "kmeans";
  data: Matrix;
  count: number;
  seed: number | null;
  init: Matrix | null;
  labels: number[];
  centers: Matrix;
  inertia: number;
}

interface LinkageCase {
  kind: "linkage";
  method: LinkageMethod;
  metric: string;
  data: Matrix;
  expected: Matrix;
  clusters: number[][];
}

interface DbscanCase {
  kind: "dbscan";
  data: Matrix;
  eps: number;
  minSamples: number;
  metric: string;
  expected: number[];
}

type AnyCase = DistanceCase | MahalanobisCase | KMeansCase | LinkageCase | DbscanCase;

const field = (value: object, name: string): unknown => Reflect.get(value, name);
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isMatrix = (value: unknown): value is Matrix => Array.isArray(value) && value.every(isNumbers);
const matrices = (value: object, names: readonly string[]): boolean => names.every((name) => isMatrix(field(value, name)));
const isKind = (value: unknown, kind: string): value is object => isObject(value) && field(value, "kind") === kind;
const isMethod = (value: unknown): value is LinkageMethod => LINKAGE_METHODS.some((method) => method === value);

const isDistanceCase = (value: unknown): value is DistanceCase =>
  isKind(value, "distance") &&
  typeof field(value, "metric") === "string" &&
  matrices(value, ["a", "expected"]) &&
  (field(value, "b") === null || isMatrix(field(value, "b")));
const isMahalanobisCase = (value: unknown): value is MahalanobisCase =>
  isKind(value, "mahalanobis") && matrices(value, ["x", "data"]) && isNumbers(field(value, "expected"));
const isKMeansCase = (value: unknown): value is KMeansCase =>
  isKind(value, "kmeans") &&
  matrices(value, ["data", "centers"]) &&
  isNumbers(field(value, "labels")) &&
  ["count", "inertia"].every((name) => typeof field(value, name) === "number") &&
  (field(value, "init") === null || isMatrix(field(value, "init"))) &&
  (field(value, "seed") === null || typeof field(value, "seed") === "number");
const isLinkageCase = (value: unknown): value is LinkageCase =>
  isKind(value, "linkage") &&
  isMethod(field(value, "method")) &&
  typeof field(value, "metric") === "string" &&
  matrices(value, ["data", "expected", "clusters"]);
const isDbscanCase = (value: unknown): value is DbscanCase =>
  isKind(value, "dbscan") &&
  isMatrix(field(value, "data")) &&
  isNumbers(field(value, "expected")) &&
  ["eps", "minSamples"].every((name) => typeof field(value, name) === "number") &&
  typeof field(value, "metric") === "string";

const isAnyCase = (value: unknown): value is AnyCase =>
  [isDistanceCase, isMahalanobisCase, isKMeansCase, isLinkageCase, isDbscanCase].some((guard) => guard(value));
const allCases = referenceCases("clustering-reference.json", isAnyCase);

const metricOf = (name: string): Metric => {
  const metric = parseMetric(name);
  if (isSpreadsheetErrorValue(metric)) throw new Error(name);
  return metric;
};

const COLUMN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const rangeOn = (sheet: string, rows: readonly (readonly unknown[])[]): string =>
  `${sheet}!A1:${COLUMN_LETTERS.charAt((rows[0]?.length ?? 1) - 1)}${rows.length}`;
type Cells = readonly (readonly StoredCellValue[])[];
const sheetOf = (name: string, rows: readonly (readonly StoredCellValue[])[]): SheetData => ({ name, data: rows.map((row) => row.map((v) => ({ v }))) });

/** What `formula` answers from F!A1, its spill kept whole, with `p` and `q` as the sheets P and Q. */
function spillOf(formula: string, p: Cells, q: Cells = [[0]]): CellValue[][] {
  const sheets = [sheetOf("P", p), sheetOf("Q", q), sheetOf("F", [[formula]])];
  return new SpreadsheetEngine().calculateWorkbook(sheets).at(-1)?.data ?? [];
}

const valueOf = (formula: string, p: Cells, q?: Cells): CellValue => spillOf(formula, p, q)[0]?.[0] ?? "";
const column = (formula: string, p: Cells, q?: Cells): CellValue[] => spillOf(formula, p, q).map((row) => row[0] ?? "");

/** Every entry of `actual` within `tolerance` of `expected`, relative to the larger of 1 and the expected size. */
function expectClose(actual: readonly (readonly CellValue[])[], expected: readonly (readonly number[])[], tolerance: number, label: string): void {
  expected.forEach((row, r) =>
    row.forEach((want, c) => {
      const got = actual[r]?.[c];
      assert.ok(typeof got === "number" && Math.abs(got - want) <= tolerance * Math.max(1, Math.abs(want)), `${label} [${r},${c}]: ${String(got)} vs ${want}`);
    }),
  );
}

const ofType = <T extends AnyCase>(guard: (value: unknown) => value is T): T[] => allCases.filter(guard);

describe("distances against scipy", () => {
  it("answers DISTANCE.MATRIX as squareform(pdist) and cdist for every metric", () => {
    ofType(isDistanceCase).forEach(({ metric, a, b, expected }) => {
      const formula = `=DISTANCE.MATRIX(${rangeOn("P", a)}, ${b ? rangeOn("Q", b) : ""}, "${metric}")`;
      expectClose(spillOf(formula, a, b ?? undefined), expected, TIGHT, formula);
    });
  });

  it("answers MAHALANOBIS as scipy's mahalanobis from data's mean and inverse covariance", () => {
    ofType(isMahalanobisCase).forEach(({ x, data, expected }) => {
      const formula = `=MAHALANOBIS(${rangeOn("P", x)}, ${rangeOn("Q", data)})`;
      expectClose(
        spillOf(formula, x, data),
        expected.map((value) => [value]),
        TIGHT,
        formula,
      );
    });
  });

  it("covers every metric, with and without a second table", () => {
    const cases = ofType(isDistanceCase);
    assert.deepEqual(new Set(cases.map(({ metric }) => metricOf(metric).name)), new Set(METRIC_NAMES));
    assert.ok(cases.some(({ b }) => b === null) && cases.some(({ b }) => b !== null));
  });
});

const kMeansFormula = ({ data, count, seed, init }: KMeansCase, part: string): string =>
  init
    ? `=KMEANS(${rangeOn("P", data)}, ${count}, , ${rangeOn("Q", init)}, "${part}")`
    : `=KMEANS(${rangeOn("P", data)}, ${count}, ${seed ?? ""}, , "${part}")`;

describe("KMEANS against scikit-learn's KMeans(n_init=1, tol=0)", () => {
  it("answers the labels, centres and inertia from given centres and from seeded k-means++", () => {
    ofType(isKMeansCase).forEach((reference) => {
      const init = reference.init ?? undefined;
      assert.deepEqual(column(kMeansFormula(reference, "labels"), reference.data, init), reference.labels, kMeansFormula(reference, "labels"));
      expectClose(spillOf(kMeansFormula(reference, "centers"), reference.data, init), reference.centers, TIGHT, "centers");
      expectClose([[valueOf(kMeansFormula(reference, "inertia"), reference.data, init)]], [[reference.inertia]], TIGHT, "inertia");
    });
  });

  it("covers both starts", () => {
    assert.ok(ofType(isKMeansCase).some(({ init }) => init === null) && ofType(isKMeansCase).some(({ init }) => init !== null));
  });
});

describe("LINKAGE and CLUSTERS against scipy", () => {
  it("answers the merge table: the ids and sizes exactly, the heights tightly", () => {
    ofType(isLinkageCase).forEach(({ method, metric, data, expected }) => {
      const table = spillOf(`=LINKAGE(${rangeOn("P", data)}, "${method}", "${metric}")`, data);
      expected.forEach((row, r) => {
        assert.deepEqual([table[r]?.[0], table[r]?.[1], table[r]?.[3]], [row[0], row[1], row[3]], `${method} row ${r}`);
      });
      expectClose(
        table.map((row) => [row[2] ?? ""]),
        expected.map((row) => [row[2] ?? 0]),
        HEIGHT_TOLERANCE,
        method,
      );
    });
  });

  it("answers fcluster(Z, n, 'maxclust') for every n", () => {
    ofType(isLinkageCase).forEach(({ method, metric, data, clusters }) => {
      clusters.forEach((labels, index) => {
        assert.deepEqual(column(`=CLUSTERS(${rangeOn("P", data)}, ${index + 1}, "${method}", "${metric}")`, data), labels, `${method} n=${index + 1}`);
      });
    });
  });

  it("covers every method", () => {
    assert.deepEqual(new Set(ofType(isLinkageCase).map(({ method }) => method)), new Set(LINKAGE_METHODS));
  });
});

describe("DBSCAN against scikit-learn", () => {
  it("answers the labels, −1 for noise", () => {
    ofType(isDbscanCase).forEach(({ data, eps, minSamples, metric, expected }) => {
      assert.deepEqual(column(`=DBSCAN(${rangeOn("P", data)}, ${eps}, ${minSamples}, "${metric}")`, data), expected);
    });
  });

  it("covers noise and more than one cluster", () => {
    assert.ok(ofType(isDbscanCase).some(({ expected }) => expected.includes(NOISE)));
    assert.ok(ofType(isDbscanCase).some(({ expected }) => expected.includes(1)));
  });
});

const POINTS: Matrix = [
  [0, 0],
  [0, 1],
  [5, 5],
  [5, 6],
];

describe("argument rules", () => {
  it("answers an error cell of the table before anything else", () => {
    const withError: StoredCellValue[][] = [
      [1, 2],
      ["=1/0", 3],
    ];
    [
      "=DISTANCE.MATRIX(P!A1:B2)",
      "=KMEANS(P!A1:B2, 0)",
      '=LINKAGE(P!A1:B2, "nope")',
      "=CLUSTERS(P!A1:B2, 0)",
      "=DBSCAN(P!A1:B2, 0)",
      "=MAHALANOBIS(P!A1:B2, P!A1:B2)",
    ].forEach((formula) => assert.equal(valueOf(formula, withError), "#DIV/0!", formula));
  });

  it("reads metrics in any case, Minkowski with its order, an infinite order as Chebyshev as scipy has it", () => {
    const euclidean = spillOf('=DISTANCE.MATRIX(P!A1:B4, , "EUCLIDEAN")', POINTS);
    assert.deepEqual(spillOf('=DISTANCE.MATRIX(P!A1:B4, , "minkowski:2")', POINTS), euclidean);
    assert.deepEqual(spillOf("=DISTANCE.MATRIX(P!A1:B4)", POINTS), euclidean);
    assert.equal(spillOf('=DISTANCE.MATRIX(P!A1:B4, , "cityblock")', POINTS)[0]?.[2], 10);
    const chebyshev = spillOf('=DISTANCE.MATRIX(P!A1:B4, , "chebyshev")', POINTS);
    ["Infinity", "inf", "1e999"].forEach((order) => assert.deepEqual(spillOf(`=DISTANCE.MATRIX(P!A1:B4, , "minkowski:${order}")`, POINTS), chebyshev, order));
  });

  it("refuses an unknown metric, a Minkowski order below 1 and a metric that is not text", () => {
    assert.equal(valueOf('=DISTANCE.MATRIX(P!A1:B4, , "manhattan")', POINTS), "#VALUE!");
    assert.equal(valueOf('=DISTANCE.MATRIX(P!A1:B4, , "minkowski:0.5")', POINTS), "#NUM!");
    assert.equal(valueOf('=DISTANCE.MATRIX(P!A1:B4, , "minkowski:x")', POINTS), "#VALUE!");
    assert.equal(valueOf("=DISTANCE.MATRIX(P!A1:B4, , 2)", POINTS), "#VALUE!");
  });

  it("answers #VALUE! for tables of different widths (even with no complete row), #DIV/0! for a cosine of a zero row, #CALC! with no rows", () => {
    assert.equal(valueOf("=DISTANCE.MATRIX(P!A1:B4, Q!A1:C1)", POINTS, [[1, 2, 3]]), "#VALUE!");
    assert.equal(valueOf("=MAHALANOBIS(P!A1:B4, Q!A1:C1)", POINTS, [[1, 2, 3]]), "#VALUE!");
    assert.equal(
      valueOf('=DISTANCE.MATRIX(P!A1:B2, , "cosine")', [
        [0, 0],
        [1, 2],
      ]),
      "#DIV/0!",
    );
    assert.equal(
      valueOf("=DISTANCE.MATRIX(P!A1:B2)", [
        ["a", 1],
        ["b", 2],
      ]),
      "#CALC!",
    );
    assert.equal(valueOf("=DISTANCE.MATRIX(P!A1:B1, Q!A1:C1)", [["a", 1]], [[1, 2, 3]]), "#VALUE!");
  });
});

describe("argument rules", () => {
  it("answers #NUM! when the covariance Mahalanobis needs is singular", () => {
    const collinear: Matrix = [
      [1, 2],
      [2, 4],
      [3, 6],
    ];
    assert.equal(valueOf("=MAHALANOBIS(P!A1:B3, P!A1:B3)", collinear), "#NUM!");
    assert.equal(valueOf('=DISTANCE.MATRIX(P!A1:B3, , "mahalanobis")', collinear), "#NUM!");
  });

  it("leaves a row that is not all numbers out, answered blank, in every column answer and in both directions", () => {
    const gapped: StoredCellValue[][] = [
      [0, 0],
      [0, 1],
      ["x", 3],
      [5, 5],
      [5, 6],
    ];
    assert.deepEqual(
      column("=KMEANS(P!A1:B5, 2, , Q!A1:B2)", gapped, [
        [0, 0],
        [5, 5],
      ]),
      [0, 0, "", 1, 1],
    );
    assert.deepEqual(column("=CLUSTERS(P!A1:B5, 2)", gapped), [1, 1, "", 2, 2]);
    assert.deepEqual(column("=DBSCAN(P!A1:B5, 1.5, 2)", gapped), [0, 0, "", 1, 1]);
    const square = spillOf("=DISTANCE.MATRIX(P!A1:B5)", gapped);
    assert.deepEqual(square[2], ["", "", "", "", ""]);
    assert.deepEqual(
      square.map((row) => row[2]),
      ["", "", "", "", ""],
    );
    assert.equal(square[3]?.[4], 1);
  });

  it("answers KMEANS's #NUM! for k below 1 or above the distinct rows, a seed outside 0 to 2^32 − 1, and #VALUE! for another shape of centres", () => {
    assert.equal(valueOf("=KMEANS(P!A1:B4, 0)", POINTS), "#NUM!");
    assert.equal(
      valueOf("=KMEANS(P!A1:B2, 2)", [
        [1, 1],
        [1, 1],
      ]),
      "#NUM!",
    );
    assert.equal(valueOf("=KMEANS(P!A1:B4, 2, -1)", POINTS), "#NUM!");
    assert.equal(valueOf("=KMEANS(P!A1:B4, 2, , Q!A1:B1)", POINTS, [[0, 0]]), "#VALUE!");
    assert.equal(valueOf("=KMEANS(P!A1:B4, 2, , Q!A1:A2)", POINTS, [[0], [5]]), "#VALUE!");
    assert.equal(valueOf('=KMEANS(P!A1:B4, 2, , , "means")', POINTS), "#VALUE!");
  });
});

describe("argument rules", () => {
  it("answers KMEANS with no seed as seed 0, and the inertia as one number", () => {
    assert.deepEqual(spillOf("=KMEANS(P!A1:B4, 2)", POINTS), spillOf("=KMEANS(P!A1:B4, 2, 0)", POINTS));
    assert.equal(valueOf('=KMEANS(P!A1:B4, 2, 7, , "inertia")', POINTS), 1);
  });

  it("refuses ward, centroid and median off Euclidean, an unknown method, one row, and n_clusters below 1", () => {
    ["ward", "centroid", "median"].forEach((method) => assert.equal(valueOf(`=LINKAGE(P!A1:B4, "${method}", "cityblock")`, POINTS), "#VALUE!", method));
    assert.equal(valueOf('=LINKAGE(P!A1:B4, "centre")', POINTS), "#VALUE!");
    assert.equal(valueOf("=LINKAGE(P!A1:B1)", POINTS), "#NUM!");
    assert.equal(valueOf("=CLUSTERS(P!A1:B4, 0)", POINTS), "#NUM!");
    assert.deepEqual(spillOf('=LINKAGE(P!A1:B4, "single", "cityblock")', POINTS)[0], [0, 1, 1, 2]);
  });

  it("answers CLUSTERS with each point alone, in row order, once n_clusters reaches the rows", () => {
    assert.deepEqual(column("=CLUSTERS(P!A1:B4, 9)", POINTS), [1, 2, 3, 4]);
  });

  it("answers DBSCAN's #NUM! for eps not above 0 or min_samples below 1, and min_samples 5 when left out", () => {
    assert.equal(valueOf("=DBSCAN(P!A1:B4, 0)", POINTS), "#NUM!");
    assert.equal(valueOf("=DBSCAN(P!A1:B4, 1, 0)", POINTS), "#NUM!");
    assert.deepEqual(column("=DBSCAN(P!A1:B4, 100)", POINTS), [-1, -1, -1, -1]);
    assert.deepEqual(column("=DBSCAN(P!A1:B4, 100, 4)", POINTS), [0, 0, 0, 0]);
  });

  it("answers #NUM! past as many row pairs as a sheet has cells", () => {
    const tall = Array.from({ length: 1025 }, (_, row) => [row]);
    assert.equal(valueOf("=DISTANCE.MATRIX(P!A1:A1025)", tall), "#NUM!");
    assert.equal(valueOf("=DBSCAN(P!A1:A1025, 1)", tall), "#NUM!");
    assert.equal(column("=DBSCAN(P!A1:A1024, 1.5, 3)", tall.slice(0, 1024)).length, 1024);
  });
});

const baseSeed = Number(process.env["CLUSTERING_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 40;
const SPREAD = 10;
const TRIANGLE_SLACK = 1e-9;
const TRUE_METRICS = ["euclidean", "cityblock", "chebyshev", "minkowski:3"];
const MONOTONE_METHODS: LinkageMethod[] = ["single", "complete", "average", "weighted", "ward"];

const randomTable = (random: Random, rows: number, columns: number): Matrix =>
  Array.from({ length: rows }, () => Array.from({ length: columns }, () => (random() - 0.5) * SPREAD));
const size = (random: Random, least: number, most: number): number => least + Math.floor(random() * (most - least + 1));

describe(`generated tables (seed ${baseSeed}; rerun with CLUSTERING_SEED=${baseSeed})`, () => {
  it("gives a symmetric distance matrix with a zero diagonal that keeps the triangle inequality", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const rows = randomTable(random, size(random, 2, 12), size(random, 1, 4));
      const square = crossDistances(rows, rows, distanceOf(metricOf(pick(random, TRUE_METRICS))));
      square.forEach((row, i) =>
        row.forEach((value, j) => {
          assert.equal(value, square[j]?.[i]);
          if (i === j) assert.equal(value, 0);
          square.forEach((via) => assert.ok(value <= (via[i] ?? 0) + (via[j] ?? 0) + TRIANGLE_SLACK));
        }),
      );
    });
  });

  it("never leaves the inertia above that of the starting centres", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const rows = randomTable(random, size(random, 4, 30), size(random, 1, 3));
      const start = rows.slice(0, size(random, 1, 3));
      const before = assignments(rows, start).reduce((sum, { distance }) => sum + distance, 0);
      assert.ok(lloyd(rows, start).inertia <= before + TRIANGLE_SLACK);
    });
  });

  it("merges every point once, the sizes adding up, the monotone methods' heights in order, their cut leaving min(n, k) clusters", () => {
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const rows = randomTable(random, size(random, 2, 15), size(random, 1, 3));
      const method = pick(random, LINKAGE_METHODS);
      const table = linkageTable(crossDistances(rows, rows, distanceOf(metricOf("euclidean"))), method);
      if (isSpreadsheetErrorValue(table)) throw new Error(method);
      assert.equal(table.at(-1)?.[3], rows.length);
      assert.deepEqual(new Set(table.flatMap((row) => row.slice(0, 2))).size, 2 * rows.length - 2);
      const count = size(random, 1, rows.length + 1);
      const clusters = new Set(flatClusters(table, rows.length, count)).size;
      // Centroid and median can merge below an earlier height, and then no cut leaves exactly k clusters.
      if (!MONOTONE_METHODS.includes(method)) return assert.ok(clusters <= count);
      table.forEach((row, r) => assert.ok(r === 0 || (row[2] ?? 0) >= (table[r - 1]?.[2] ?? 0)));
      assert.equal(clusters, Math.min(count, rows.length));
    });
  });

  it("labels every DBSCAN core row, and a noise row has no core row within eps", () => {
    forTrials(baseSeed + 3, TRIALS, (random) => {
      const rows = randomTable(random, size(random, 1, 40), size(random, 1, 3));
      const square = crossDistances(rows, rows, distanceOf(metricOf("euclidean")));
      const [eps, minSamples] = [random() * 3 + 0.1, size(random, 1, 6)];
      const labels = dbscanLabels(square, eps, minSamples);
      const near = neighbourhoods(square, eps);
      const core = near.map((neighbours) => neighbours.length >= minSamples);
      labels.forEach((label, row) => {
        if (core[row]) assert.notEqual(label, NOISE);
        if (label === NOISE) assert.ok((near[row] ?? []).every((other) => !core[other]));
      });
    });
  });
});
