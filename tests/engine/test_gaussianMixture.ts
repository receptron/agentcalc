// GAUSSIAN.MIXTURE, which Excel and Google Sheets do not have. Checked against scikit-learn 1.10.0's GaussianMixture
// (fixtures/gaussian-mixture-reference.json, from tests/tools/generate_gaussian_mixture_reference.py): labels,
// convergence and iteration counts exactly, the rest to a tolerance. Then the argument rules, the limits and the
// k-means start's edges.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { field, isMatrix, isNumbers } from "./fixtureGuards.ts";
import { COVARIANCE_TYPES, precisionCholesky, type CovarianceType } from "../../src/engine/functions/gaussian-mixture-covariance-math.ts";
import {
  firstLargest,
  MAX_MIXTURE_WORK,
  mixtureTable,
  mixtureWork,
  type MixturePart,
  type MixtureRequest,
} from "../../src/engine/functions/gaussian-mixture-table-math.ts";
import { mixtureLloyd, trial } from "../../src/engine/functions/mixture-kmeans-math.ts";
import { EM_ITERATIONS, estimated, fitMixture, logSumExp } from "../../src/engine/functions/gaussian-mixture-math.ts";
import { mersenneTwister } from "../../src/engine/functions/mt19937.ts";
import { NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";

// EM iterates, and BLAS and the engine add the same terms in different orders, so each step's rounding differs a little.
const RELATIVE = 1e-8;
const ABSOLUTE = 1e-10;

type Matrix = number[][];

interface MixtureCase {
  name: string;
  x: Matrix;
  k: number;
  covariance: CovarianceType;
  seed: number;
  labels: number[];
  proba: Matrix;
  means: Matrix;
  covariances: Matrix;
  weights: number[];
  bic: number;
  aic: number;
  score: number;
  converged: boolean;
  n_iter: number;
  max_iter: number;
}

const isCovariance = (value: unknown): value is CovarianceType => COVARIANCE_TYPES.some((type) => type === value);
const isMixtureCase = (value: unknown): value is MixtureCase =>
  isObject(value) &&
  ["x", "proba", "means", "covariances"].every((name) => isMatrix(field(value, name))) &&
  ["labels", "weights"].every((name) => isNumbers(field(value, name))) &&
  ["k", "seed", "bic", "aic", "score", "n_iter", "max_iter"].every((name) => typeof field(value, name) === "number") &&
  isCovariance(field(value, "covariance")) &&
  typeof field(value, "converged") === "boolean" &&
  typeof field(value, "name") === "string";

const allCases = referenceCases("gaussian-mixture-reference.json", isMixtureCase);
const fullRuns = allCases.filter(({ max_iter }) => max_iter === 100);

const COLUMN_LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const rangeOf = (rows: readonly (readonly unknown[])[]): string => `P!A1:${COLUMN_LETTERS.charAt((rows[0]?.length ?? 1) - 1)}${rows.length}`;
type Cells = readonly (readonly StoredCellValue[])[];
const sheetOf = (name: string, rows: Cells): SheetData => ({ name, data: rows.map((row) => row.map((v) => ({ v }))) });

/** What `formula` answers from F!A1, its spill kept whole, with `p` as sheet P. */
function spillOf(formula: string, p: Cells): CellValue[][] {
  return new SpreadsheetEngine().calculateWorkbook([sheetOf("P", p), sheetOf("F", [[formula]])]).at(-1)?.data ?? [];
}
/** What `formula` answers as one cell: a spill of any other size fails. */
function valueOf(formula: string, p: Cells): CellValue {
  const spill = spillOf(formula, p);
  assert.equal(spill.length, 1, `${formula}: one row`);
  assert.equal(spill[0]?.length, 1, `${formula}: one column`);
  return spill[0]?.[0] ?? "";
}

const near = (got: unknown, want: number): boolean => typeof got === "number" && Math.abs(got - want) <= ABSOLUTE + RELATIVE * Math.abs(want);

function expectClose(actual: readonly (readonly unknown[])[], expected: readonly (readonly number[])[], label: string): void {
  assert.equal(actual.length, expected.length, `${label}: rows`);
  expected.forEach((row, r) => {
    assert.equal(actual[r]?.length, row.length, `${label}: row ${r} width`);
    row.forEach((want, c) => assert.ok(near(actual[r]?.[c], want), `${label} [${r},${c}]: ${String(actual[r]?.[c])} vs ${want}`));
  });
}

const formulaOf = ({ x, k, covariance, seed }: MixtureCase, part: string): string =>
  `=GAUSSIAN.MIXTURE(${rangeOf(x)}, ${k}, "${covariance}", "${part}", ${seed})`;

const requestOf = ({ x, k, covariance }: MixtureCase): MixtureRequest => ({
  data: { rows: x, kept: x.map((_, index) => index), height: x.length, width: x[0]?.length ?? 0 },
  count: k,
  type: covariance,
  part: "labels",
  nextWord: mersenneTwister(0),
});

const matrixOf = (answer: unknown): unknown[][] => (Array.isArray(answer) && answer.every(Array.isArray) ? answer : [[answer]]);

/** A fit capped at the reference's max_iter, every part against scikit-learn's. */
function expectCappedFit(reference: MixtureCase): void {
  const answer = (part: MixturePart): unknown =>
    mixtureTable({ ...requestOf(reference), part, nextWord: mersenneTwister(reference.seed), iterations: reference.max_iter });
  const column = (values: readonly number[]): Matrix => values.map((value) => [value]);
  assert.equal(answer("converged"), false, reference.name);
  assert.equal(answer("n_iter"), reference.n_iter, reference.name);
  assert.deepEqual(answer("labels"), column(reference.labels), `${reference.name}: labels`);
  expectClose(matrixOf(answer("proba")), reference.proba, `${reference.name}: proba`);
  expectClose(matrixOf(answer("means")), reference.means, `${reference.name}: means`);
  expectClose(matrixOf(answer("covariances")), reference.covariances, `${reference.name}: covariances`);
  expectClose(matrixOf(answer("weights")), column(reference.weights), `${reference.name}: weights`);
  expectClose(
    (["score", "bic", "aic"] as const).map((part) => [answer(part)]),
    [[reference.score], [reference.bic], [reference.aic]],
    `${reference.name}: score, bic, aic`,
  );
}

describe("GAUSSIAN.MIXTURE against scikit-learn's GaussianMixture", () => {
  it("answers every part of every case through the formula", () => {
    fullRuns.forEach((reference) => {
      const { x, name } = reference;
      assert.deepEqual(
        spillOf(formulaOf(reference, "labels"), x),
        reference.labels.map((label) => [label]),
        `${name}: labels`,
      );
      expectClose(spillOf(formulaOf(reference, "proba"), x), reference.proba, `${name}: proba`);
      expectClose(spillOf(formulaOf(reference, "means"), x), reference.means, `${name}: means`);
      expectClose(spillOf(formulaOf(reference, "covariances"), x), reference.covariances, `${name}: covariances`);
      expectClose(
        spillOf(formulaOf(reference, "weights"), x),
        reference.weights.map((weight) => [weight]),
        `${name}: weights`,
      );
      ["bic", "aic", "score"].forEach((part) => assert.ok(near(valueOf(formulaOf(reference, part), x), Number(field(reference, part))), `${name}: ${part}`));
      assert.equal(valueOf(formulaOf(reference, "converged"), x), reference.converged, `${name}: converged`);
      assert.equal(valueOf(formulaOf(reference, "n_iter"), x), reference.n_iter, `${name}: n_iter`);
    });
  });

  it("keeps the last M-step's parameters and reports no convergence when max_iter stops the fit", () => {
    const capped = allCases.filter(({ max_iter }) => max_iter < 100);
    assert.ok(capped.length > 0 && capped.every(({ converged }) => !converged));
    capped.forEach(expectCappedFit);
  });

  it("covers every covariance type, both seeds, one column, one component and duplicate rows past k's distinct rows", () => {
    assert.ok(fullRuns.some(({ name }) => name.startsWith("k-means stopped by its tolerance")));
    assert.ok(fullRuns.some(({ name }) => name.startsWith("k-means ties broken by the centred rows")));
    ["k-means++ candidates tied in the norm form", "Lloyd's labels tied in the norm form", "a remote component's zero share"].forEach((name) =>
      assert.ok(
        fullRuns.some((reference) => reference.name === name),
        name,
      ),
    );
    assert.deepEqual(new Set(fullRuns.map(({ seed }) => seed)), new Set([0, 42]));
    assert.ok(fullRuns.some(({ name }) => name === "k-means++ over several chunks"));
    assert.ok(fullRuns.some(({ n_iter }) => n_iter > 20));
    assert.equal(EM_ITERATIONS, 100);
    assert.deepEqual(new Set(fullRuns.map(({ covariance }) => covariance)), new Set(COVARIANCE_TYPES));
    assert.ok(fullRuns.some(({ x }) => x[0]?.length === 1));
    assert.ok(fullRuns.some(({ k }) => k === 1));
    assert.ok(fullRuns.some(({ x, k }) => new Set(x.map((row) => row.join())).size < k));
  });
});

interface LloydEdge {
  x: Matrix;
  init: Matrix;
  centers: Matrix;
  labels: number[];
}
const isLloydEdge = (value: unknown): value is LloydEdge =>
  isObject(value) && ["x", "init", "centers"].every((name) => isMatrix(field(value, name))) && isNumbers(field(value, "labels"));

/** The Lloyd edges the generator writes beside the cases. */
function lloydEdges(): LloydEdge[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/gaussian-mixture-reference.json", import.meta.url), "utf8"));
  const edges: unknown = isObject(parsed) ? field(parsed, "lloyd") : undefined;
  assert.ok(Array.isArray(edges) && edges.length > 0 && edges.every(isLloydEdge));
  return edges.filter(isLloydEdge);
}

const columnMeans = (rows: Matrix): number[] => (rows[0] ?? []).map((_, c) => rows.reduce((sum, row) => sum + (row[c] ?? 0), 0) / rows.length);
const shifted = (rows: Matrix, by: readonly number[], sign: number): Matrix => rows.map((row) => row.map((value, c) => value + sign * (by[c] ?? 0)));

describe("the k-means start's empty clusters, as scikit-learn's KMeans leaves them", () => {
  it("skips relocation when every row sits on its centre, and places the empty cluster at the largest one's sum or mean", () => {
    lloydEdges().forEach(({ x, init, centers, labels }) => {
      const mean = columnMeans(x);
      const fit = mixtureLloyd(shifted(x, mean, -1), shifted(init, mean, -1), 0);
      assert.deepEqual(fit.labels, labels);
      expectClose(shifted(fit.centers, mean, 1), centers, `from ${JSON.stringify(init)}`);
    });
  });
});

interface MomentEdge {
  covariance: CovarianceType;
  x: Matrix;
  resp: Matrix;
  means: Matrix;
  covariances: Matrix;
}

const isMomentEdge = (value: unknown): value is MomentEdge =>
  isObject(value) && isCovariance(field(value, "covariance")) && ["x", "resp", "means", "covariances"].every((name) => isMatrix(field(value, name)));

/** The fixture's list under `key`, every entry checked by `isEdge`. */
function fixtureList<T>(key: string, isEdge: (value: unknown) => value is T): T[] {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/gaussian-mixture-reference.json", import.meta.url), "utf8"));
  const edges: unknown = isObject(parsed) ? field(parsed, key) : undefined;
  assert.ok(Array.isArray(edges) && edges.length > 0 && edges.every(isEdge), key);
  return edges.filter(isEdge);
}

describe("the M-step's estimates, as scikit-learn orders their products", () => {
  const edges = fixtureList("moments", isMomentEdge);
  const ordered = edges.slice(0, COVARIANCE_TYPES.length);

  it("squares each value before weighting it", () => {
    assert.deepEqual(
      ordered.map(({ covariance }) => covariance),
      [...COVARIANCE_TYPES],
    );
    ordered.forEach(({ covariance, x, resp, means, covariances }) => {
      const fit = estimated(x, resp, covariance);
      assert.ok(fit, covariance);
      expectClose(fit.means, means, `${covariance}: means`);
      expectClose(fit.covariances, covariances, `${covariance}: covariances`);
    });
  });

  it("sums the spherical mean over columns and the tied total over components in numpy's order, to the last bit", () => {
    const exact = edges.slice(COVARIANCE_TYPES.length);
    assert.deepEqual(
      exact.map(({ covariance }) => covariance),
      ["spherical", "tied"],
    );
    exact.forEach(({ covariance, x, resp, means, covariances }) => {
      const fit = estimated(x, resp, covariance);
      assert.ok(fit, covariance);
      assert.deepEqual(fit.means, means, `${covariance}: means`);
      assert.deepEqual(fit.covariances, covariances, `${covariance}: covariances`);
    });
  });
});

interface TrialEdge {
  x: Matrix;
  norms: number[];
  candidate: number;
  distances: number[];
  chunks: number[];
}

const isTrialEdge = (value: unknown): value is TrialEdge =>
  isObject(value) &&
  isMatrix(field(value, "x")) &&
  typeof field(value, "candidate") === "number" &&
  ["norms", "distances", "chunks"].every((name) => isNumbers(field(value, name)));

describe("k-means++ trials, as scikit-learn evaluates them", () => {
  it("computes a distance the norm form cancels directly, over one, four and nine columns", () => {
    const edges = fixtureList("trials", isTrialEdge).slice(0, 3);
    assert.deepEqual(
      edges.map(({ x }) => x[0]?.length),
      [1, 4, 9],
    );
    edges.forEach(({ x, norms, candidate, distances, chunks }) => {
      const width = x[0]?.length ?? 0;
      assert.ok(
        distances.some((distance, sample) => distance > 0 && sample !== candidate && distance < 2),
        `${width}: a near pair`,
      );
      assert.deepEqual(trial({ x, norms }, candidate, []), { distances, chunks }, `${width} columns`);
    });
  });

  it("sums each candidate's potential in chunks of 256 rows, as scikit-learn's Cython does", () => {
    const crossing = fixtureList("trials", isTrialEdge)[3];
    assert.ok(crossing);
    assert.equal(crossing.x.length, 257);
    assert.deepEqual(crossing.chunks, [255, 1]);
    assert.deepEqual(trial({ x: crossing.x, norms: crossing.norms }, crossing.candidate, []), { distances: crossing.distances, chunks: crossing.chunks });
  });
});

const BLOBS: Matrix = [
  [0, 0.1],
  [0.2, -0.1],
  [-0.1, 0.3],
  [5, 5.2],
  [5.3, 4.9],
  [4.8, 5.1],
];

describe("GAUSSIAN.MIXTURE's arguments", () => {
  it("answers labels by default, from 0, blank beside a row left out and the rest in their rows", () => {
    const table: StoredCellValue[][] = [...BLOBS.slice(0, 3), ["x", 1], ...BLOBS.slice(3)];
    const withBlank = (rows: CellValue[][]): CellValue[][] => [...rows.slice(0, 3), rows[0]?.map(() => "") ?? [], ...rows.slice(3)];
    const labels = spillOf(`=GAUSSIAN.MIXTURE(P!A1:B7, 2)`, table);
    assert.deepEqual(labels, withBlank(spillOf(`=GAUSSIAN.MIXTURE(P!A1:B6, 2, "full", "labels")`, BLOBS)));
    assert.deepEqual(new Set(labels.flat()), new Set([0, 1, ""]));
    assert.notDeepEqual(labels[0], labels[4]);
    const proba = spillOf(`=GAUSSIAN.MIXTURE(P!A1:B7, 2, , "proba")`, table);
    assert.deepEqual(proba, withBlank(spillOf(`=GAUSSIAN.MIXTURE(P!A1:B6, 2, , "proba")`, BLOBS)));
  });

  it("fits full covariances when the type is left out", () => {
    const reference = fullRuns.find(({ covariance, x }) => covariance === "full" && (x[0]?.length ?? 0) > 1);
    assert.ok(reference);
    const means = (covariance: string): CellValue[][] =>
      spillOf(`=GAUSSIAN.MIXTURE(${rangeOf(reference.x)}, ${reference.k}, ${covariance}, "covariances", ${reference.seed})`, reference.x);
    assert.deepEqual(means(""), means('"full"'));
    ["tied", "diag", "spherical"].forEach((other) => assert.notDeepEqual(means(""), means(`"${other}"`), other));
  });

  it("takes seed 0 when it is left out, and truncates a seed as KMEANS does", () => {
    const answer = (seed: string): CellValue[][] => spillOf(`=GAUSSIAN.MIXTURE(P!A1:B6, 2, "diag", "means"${seed})`, BLOBS);
    assert.deepEqual(answer(""), answer(", 0"));
    assert.deepEqual(answer(", 0.9"), answer(", 0"));
  });
});

describe("GAUSSIAN.MIXTURE's refusals", () => {
  it("refuses what scikit-learn refuses, and words it does not know", () => {
    const answer = (args: string, p: Cells = BLOBS): CellValue => valueOf(`=GAUSSIAN.MIXTURE(${args})`, p);
    assert.equal(answer("P!A1:B6, 0"), "#NUM!");
    assert.equal(answer("P!A1:B6, 7"), "#NUM!");
    assert.equal(answer("P!A1:B1, 1"), "#NUM!");
    assert.equal(answer("P!A1:B6, 2, , , -1"), "#NUM!");
    assert.equal(answer("P!A1:B6, 2, , , 2^32"), "#NUM!");
    assert.equal(answer('P!A1:B6, 2, "fll"'), "#VALUE!");
    assert.equal(answer('P!A1:B6, 2, , "label"'), "#VALUE!");
    assert.equal(spillOf("=GAUSSIAN.MIXTURE(P!A1:B6, 6)", BLOBS).length, BLOBS.length);
    assert.deepEqual(spillOf("=GAUSSIAN.MIXTURE(P!A1:B2, 1, , , 1)", BLOBS), [[0], [0]]);
  });

  it("answers an error cell in data, then k's error, before anything else", () => {
    const withError: StoredCellValue[][] = [
      [1, 2],
      [3, "=1/0"],
      [5, 6],
    ];
    assert.equal(valueOf('=GAUSSIAN.MIXTURE(P!A1:B3, NA(), "fll")', withError), "#DIV/0!");
    assert.equal(valueOf('=GAUSSIAN.MIXTURE(P!A1:B6, NA(), "fll")', BLOBS), "#N/A");
  });

  it("answers the covariance's error before the part's, and the part's before the seed's", () => {
    assert.equal(valueOf("=GAUSSIAN.MIXTURE(P!A1:B6, 2, NA(), 1/0)", BLOBS), "#N/A");
    assert.equal(valueOf("=GAUSSIAN.MIXTURE(P!A1:B6, 2, , 1/0, NA())", BLOBS), "#DIV/0!");
  });

  it("is #NUM! for a covariance that is not finite or not positive definite", () => {
    const huge: Matrix = [[1e200], [2e200], [-3e200]];
    COVARIANCE_TYPES.forEach((type) => assert.equal(valueOf(`=GAUSSIAN.MIXTURE(P!A1:A3, 1, "${type}")`, huge), "#NUM!", type));
    assert.equal(
      precisionCholesky(
        "full",
        [
          [1, 2],
          [2, 1],
        ],
        2,
      ),
      undefined,
    );
    assert.equal(
      precisionCholesky(
        "tied",
        [
          [1, 0],
          [0, 0],
        ],
        2,
      ),
      undefined,
    );
    assert.equal(precisionCholesky("diag", [[1, 0]], 2), undefined);
    assert.equal(precisionCholesky("spherical", [[-1]], 1), undefined);
  });
});

describe("GAUSSIAN.MIXTURE's labels", () => {
  it("takes the first of components equally likely, as numpy's argmax does", () => {
    assert.equal(firstLargest([-1, -1]), 0);
    assert.equal(firstLargest([-2, -1, -1]), 1);
  });

  it("shares the sum among tied largest log-probabilities, as scipy's logsumexp does", () => {
    assert.ok(Math.abs(logSumExp([0, 0, -Math.log(2)]) - Math.log(2.5)) <= Number.EPSILON);
    assert.equal(logSumExp([-3, -3]), -3 + Math.log(2));
  });
});

describe("GAUSSIAN.MIXTURE's limits", () => {
  const data = { rows: BLOBS, kept: BLOBS.map((_, index) => index), height: BLOBS.length, width: 2 };
  const request = { data, count: 2, type: "full" as const, part: "weights" as const, nextWord: (): number => 0 };

  it("plans every iteration's work before fitting, and refuses a fit past the limit", () => {
    const work = mixtureWork("full", BLOBS.length, 2, 2);
    assert.ok(Array.isArray(mixtureTable({ ...request, nextWord: mersenneTwister(0) }, work)));
    const unused = (): number => assert.fail("the fit should not start");
    assert.deepEqual(mixtureTable({ ...request, nextWord: unused }, work - 1), NUM_ERROR);
    assert.equal(mixtureWork("full", 10, 3, 2), 10 * 3 * 2 * (300 + 1 + 2 + 1) + 101 * (10 * 3 * 4 + 3 * 8));
    assert.equal(mixtureWork("tied", 10, 3, 2), 10 * 3 * 2 * (300 + 1 + 2 + 1) + 101 * (10 * 3 * 2 + 13 * 4 + 8));
    assert.equal(mixtureWork("diag", 10, 3, 2), 10 * 3 * 2 * (300 + 1 + 2 + 1) + 101 * (10 * 3 * 2));
    assert.ok(MAX_MIXTURE_WORK === 2 ** 28);
    assert.equal(valueOf("=GAUSSIAN.MIXTURE(SEQUENCE(3000), 3000)", [[0]]), "#NUM!");
  });

  it("refuses a probability table too large to lay out before fitting", () => {
    const tall = { ...data, height: 2 ** 26 + 1 };
    const unused = (): number => assert.fail("the fit should not start");
    assert.deepEqual(mixtureTable({ ...request, data: tall, part: "proba", nextWord: unused }), NUM_ERROR);
    assert.ok(Array.isArray(mixtureTable({ ...request, data: tall, nextWord: mersenneTwister(0) })));
  });

  it("refuses an iteration cap the work was not planned for before fitting, and starts one from 1 to max_iter", () => {
    const unused = (): number => assert.fail("the fit should not start");
    [0, -1, 1.5, EM_ITERATIONS + 1, 2 ** 32, NaN, Infinity].forEach((iterations) =>
      assert.equal(fitMixture(BLOBS, 2, "full", unused, iterations), undefined, String(iterations)),
    );
    [1, EM_ITERATIONS].forEach((iterations) => assert.throws(() => fitMixture(BLOBS, 2, "full", unused, iterations), String(iterations)));
  });
});
