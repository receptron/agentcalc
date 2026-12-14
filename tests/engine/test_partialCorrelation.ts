// PARTIAL.CORREL and CORREL.CI, which Excel does not have. Checked against references from exact rational
// arithmetic, each checked against pingouin's partial_corr and scipy's pearsonr confidence_interval (the fixture
// written by tests/tools/generate_partial_correlation_reference.py), the argument and error rules both ways, and
// over generated data for what must hold: one covariate's closed form, invariance to shifting x along a covariate,
// to scale and to the order of rows, Spearman as Pearson on ranks, and the interval's sides. Generated cases print
// their seed; rerun one with PARTIAL_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { rowsOf } from "./scipyReference.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { fisherInterval } from "../../src/engine/functions/fisher-interval-math.ts";
import { partialCorrelation, type PartialCorrelation, type PartialMethod } from "../../src/engine/functions/partial-correlation-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

const R_TOLERANCE = 1e-14;
const P_TOLERANCE = 1e-11;
const INTERVAL_TOLERANCE = 1e-13;
const PROPERTY_TOLERANCE = 1e-12;
const ABSOLUTE_FLOOR = 1e-300;
// Long enough that a matrix as wide as the rows would not fit in memory.
const LONG_ROWS = 50000;

const isClose = (actual: unknown, expected: number, tolerance: number, floor = ABSOLUTE_FLOOR): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.abs(expected) + floor;

interface PartialCase {
  function: "PARTIAL.CORREL";
  method: PartialMethod;
  columns: number[][];
  n: number;
  r: number;
  p: number;
  lower?: number;
  upper?: number;
}

interface IntervalCase {
  function: "CORREL.CI";
  columns: number[][];
  confidence: number;
  alternative: string;
  lower: number;
  upper: number;
}

const isObject = (value: unknown): value is object => typeof value === "object" && value !== null;
const isColumns = (value: unknown): value is number[][] =>
  Array.isArray(value) && value.every((column) => Array.isArray(column) && column.every((cell) => typeof cell === "number"));
const numberAt = (value: object, key: string): boolean => typeof Reflect.get(value, key) === "number";
const isPartialCase = (value: unknown): value is PartialCase =>
  isObject(value) &&
  Reflect.get(value, "function") === "PARTIAL.CORREL" &&
  isColumns(Reflect.get(value, "columns")) &&
  ["n", "r", "p"].every((key) => numberAt(value, key));
const isIntervalCase = (value: unknown): value is IntervalCase =>
  isObject(value) &&
  Reflect.get(value, "function") === "CORREL.CI" &&
  isColumns(Reflect.get(value, "columns")) &&
  ["confidence", "lower", "upper"].every((key) => numberAt(value, key));
const isCase = (value: unknown): value is PartialCase | IntervalCase => isPartialCase(value) || isIntervalCase(value);

const cases = referenceCases("partial-correlation-reference.json", isCase);
const partialCases = cases.filter(isPartialCase);
const intervalCases = cases.filter(isIntervalCase);

const letter = (column: number): string => String.fromCharCode("A".charCodeAt(0) + column);
const rowsOfColumns = (columns: readonly (readonly number[])[]): number[][] => (columns[0] ?? []).map((_, row) => columns.map((column) => column[row] ?? 0));

/** Pearson's r by its textbook formula, independently of the engine. */
const correlationOf = (u: readonly number[], v: readonly number[]): number => {
  const mean = (w: readonly number[]): number => w.reduce((sum, value) => sum + value, 0) / w.length;
  const [mu, mv] = [mean(u), mean(v)];
  const cross = u.reduce((sum, value, row) => sum + (value - mu) * ((v[row] ?? 0) - mv), 0);
  const square = (w: readonly number[], m: number): number => w.reduce((sum, value) => sum + (value - m) ** 2, 0);
  return cross / Math.sqrt(square(u, mu) * square(v, mv));
};

/** The rule's answer for columns [x, y, covariate…], which must not be an error. */
function ruleAnswer(columns: readonly (readonly number[])[], method: PartialMethod, label: string): PartialCorrelation {
  const result = partialCorrelation(rowsOfColumns(columns), columns.length, method);
  if (isSpreadsheetErrorValue(result)) assert.fail(`${label}: ${result}`);
  return result;
}

/** PARTIAL.CORREL over columns A (x), B (y) and C on (the covariates), each `height` rows. */
const partialFormula = (width: number, height: number, method?: string): string =>
  `=PARTIAL.CORREL(A1:A${height},B1:B${height},C1:${letter(width - 1)}${height}${method === undefined ? "" : `,"${method}"`})`;

const spill = (formula: string, columns: readonly (readonly (number | string)[])[]): CellValue[][] => spilledBeside(formula, rowsOf(columns));
const answer = (formula: string, columns: readonly (readonly (number | string)[])[]): CellValue => spill(formula, columns)[0]?.[0] ?? "";

function assertPartialRow(row: readonly CellValue[] | undefined, reference: PartialCase): void {
  const [n, r, lower, upper, p] = row ?? [];
  const label = `${reference.method} n ${reference.n}`;
  assert.equal(n, reference.n, label);
  assert.ok(isClose(r, reference.r, R_TOLERANCE), `${label} r ${String(r)} vs ${reference.r}`);
  assert.ok(isClose(p, reference.p, P_TOLERANCE), `${label} p ${String(p)} vs ${reference.p}`);
  if (reference.lower === undefined || reference.upper === undefined) return assert.deepEqual([lower, upper], ["", ""], label);
  assert.ok(isClose(lower, reference.lower, INTERVAL_TOLERANCE), `${label} lower ${String(lower)} vs ${reference.lower}`);
  assert.ok(isClose(upper, reference.upper, INTERVAL_TOLERANCE), `${label} upper ${String(upper)} vs ${reference.upper}`);
}

describe("PARTIAL.CORREL and CORREL.CI against exact references checked against pingouin and scipy", () => {
  it("PARTIAL.CORREL matches through the rule", () => {
    partialCases.forEach((reference) => {
      const result = ruleAnswer(reference.columns, reference.method, `${reference.method} n ${reference.n}`);
      assertPartialRow([result.n, result.r, ...(result.interval ?? ["", ""]), result.p], reference);
    });
  });

  it("PARTIAL.CORREL matches through a formula that spills the header and one row", () => {
    partialCases.forEach((reference) => {
      const table = spill(partialFormula(reference.columns.length, reference.n, reference.method), reference.columns);
      assert.deepEqual(table[0], ["n", "r", "lower", "upper", "pval"]);
      assert.equal(table.length, 2);
      assertPartialRow(table[1], reference);
    });
  });

  it("CORREL.CI matches through a formula that spills a row", () => {
    intervalCases.forEach(({ columns, confidence, alternative, lower, upper }) => {
      const height = columns[0]?.length ?? 0;
      const [row] = spill(`=CORREL.CI(A1:A${height},B1:B${height},${confidence},"${alternative}")`, columns);
      const label = `n ${height} ${confidence} ${alternative}`;
      assert.ok(isClose(row?.[0], lower, INTERVAL_TOLERANCE), `${label} lower ${String(row?.[0])} vs ${lower}`);
      assert.ok(isClose(row?.[1], upper, INTERVAL_TOLERANCE), `${label} upper ${String(row?.[1])} vs ${upper}`);
    });
  });

  it("covers both methods, ties, collinear covariates, the smallest sizes and every alternative", () => {
    assert.ok(partialCases.some(({ method }) => method === "spearman") && partialCases.some(({ method }) => method === "pearson"));
    assert.ok(partialCases.some(({ columns }) => columns.some((column) => new Set(column).size < column.length)));
    const proportional = (u: readonly number[], v: readonly number[]): boolean => u.every((value, row) => value * (v[0] ?? 0) === (v[row] ?? 0) * (u[0] ?? 0));
    const collinear = ({ columns }: PartialCase): boolean =>
      columns.slice(2).some((column, at) => columns.slice(3 + at).some((other) => proportional(column, other)));
    assert.ok(
      partialCases.some((reference) => reference.method === "pearson" && collinear(reference)),
      "proportional covariates",
    );
    assert.ok(partialCases.some(({ columns, n }) => n - (columns.length - 2) === 3));
    assert.ok(intervalCases.some(({ columns }) => (columns[0]?.length ?? 0) <= 3));
    assert.deepEqual(new Set(intervalCases.map(({ alternative }) => alternative)), new Set(["two-sided", "less", "greater"]));
  });
});

const X = [3.1, 4.7, 1.2, 5.9, 2.2, 6.4, 3.3, 4.1];
const Y = [2.0, 4.4, 1.9, 5.1, 2.8, 5.2, 2.9, 3.6];
const Z = [1.0, 2.0, 0.5, 3.0, 1.5, 3.5, 1.0, 2.5];
const W = [0.3, -1.2, 0.8, 0.1, -0.4, 0.9, 1.4, -0.7];
const partialOf = (columns: readonly (readonly (number | string)[])[], method?: string): CellValue[][] =>
  spill(partialFormula(columns.length, columns[0]?.length ?? 0, method), columns);
const withoutRow = (column: readonly (number | string)[], row: number): (number | string)[] => column.filter((_, index) => index !== row);

describe("PARTIAL.CORREL's rows and arguments", () => {
  it("leaves out a row with a blank, text or a logical in x, y or a covariate", () => {
    const expected = partialOf([X, Y, Z, W].map((column) => withoutRow(column, 3)));
    [
      [X, Y, Z, W.map((value, row) => (row === 3 ? "" : value))],
      [X.map((value, row) => (row === 3 ? "text" : value)), Y, Z, W],
      [X, Y, Z.map((value, row) => (row === 3 ? "" : value)), W],
      [X, Y.map((value, row) => (row === 3 ? "=TRUE()" : value)), Z, W],
    ].forEach((columns) => assert.deepEqual(partialOf(columns), expected));
    assert.equal(partialOf([X, Y, Z, W].map((column) => withoutRow(column, 3)))[1]?.[0], X.length - 1);
  });

  it("answers the first error cell of x, then y, then the covariates, before a bad method", () => {
    const errorAt = (column: readonly number[], formula: string): (number | string)[] => column.map((value, row) => (row === 2 ? formula : value));
    assert.equal(answer(partialFormula(3, X.length, "kendall"), [errorAt(X, "=NA()"), errorAt(Y, "=1/0"), Z]), "#N/A");
    assert.equal(answer(partialFormula(3, X.length), [X, errorAt(Y, "=1/0"), errorAt(Z, "=NA()")]), "#DIV/0!");
    assert.equal(answer(partialFormula(3, X.length), [X, Y, errorAt(Z, "=NA()")]), "#N/A");
  });

  it("is #N/A when y or the covariates have another number of rows", () => {
    const n = X.length;
    assert.equal(answer(`=PARTIAL.CORREL(A1:A${n},B1:B${n - 1},C1:C${n})`, [X, Y, Z]), "#N/A");
    assert.equal(answer(`=PARTIAL.CORREL(A1:A${n},B1:B${n},C1:C${n - 1})`, [X, Y, Z]), "#N/A");
  });

  it("reads the method in any case, Spearman's interval blank, and anything else as #VALUE!", () => {
    assert.deepEqual(partialOf([X, Y, Z], "PEARSON"), partialOf([X, Y, Z]));
    const spearman = partialOf([X, Y, Z], "Spearman")[1] ?? [];
    assert.deepEqual([spearman[2], spearman[3]], ["", ""]);
    assert.equal(typeof spearman[1], "number");
    ["kendall", "pearsonr", ""].forEach((method) => assert.equal(partialOf([X, Y, Z], method)[0]?.[0], "#VALUE!", method));
    const n = X.length;
    assert.deepEqual(spill(`=PARTIAL.CORREL(A1:A${n},B1:B${n},C1:C${n},)`, [X, Y, Z]), partialOf([X, Y, Z]));
  });

  it("is #DIV/0! without degrees of freedom, and answers from one left", () => {
    assert.equal(
      answer(
        partialFormula(4, 4),
        [X, Y, Z, W].map((column) => column.slice(0, 4)),
      ),
      "#DIV/0!",
    );
    const [, row] = partialOf([X, Y, Z, W].map((column) => column.slice(0, 5)));
    assert.deepEqual([row?.[0], row?.[2], row?.[3]], [5, -1, 1]);
  });

  it("is #DIV/0! where a column never varies or a covariate is x itself", () => {
    const constant = X.map(() => 2);
    [
      [constant, Y, Z],
      [X, constant, Z],
      [X, Y, constant],
      [X, Y, X],
      [X, Y, Z, Y],
    ].forEach((columns) => assert.equal(partialOf(columns)[0]?.[0], "#DIV/0!", JSON.stringify(columns)));
  });
});

describe("PARTIAL.CORREL on collinear and degenerate columns", () => {
  it("takes covariates collinear to within rounding as collinear, as pingouin's pseudo-inverse does", () => {
    const exact = partialOf([X, Y, Z, Z.map((value) => 2 * value)])[1] ?? [];
    const rounded = partialOf([X, Y, Z, Z.map((value) => 0.1 * value + 0.7)])[1] ?? [];
    const single = partialOf([X, Y, Z])[1] ?? [];
    assert.ok(isClose(exact[1], Number(single[1]), PROPERTY_TOLERANCE));
    assert.ok(isClose(rounded[1], Number(single[1]), PROPERTY_TOLERANCE));
    assert.ok(Number(exact[4]) > Number(single[4]), "the collinear covariate still costs a degree of freedom");
  });

  it("answers r = 1 where y is x plus a covariate, the residuals being equal", () => {
    // pingouin's pseudo-inverse of the singular joint covariance answers −0.5 here.
    const [, row] = partialOf([
      [1, -1, 0, 0, 0, 0],
      [1, 0, -1, 0, 0, 0],
      [0, 1, -1, 0, 0, 0],
    ]);
    assert.deepEqual([row?.[1], row?.[4]], [1, 0]);
  });

  it("keeps a covariate far from 0 as its own direction rather than a multiple of the intercept", () => {
    const twice = (values: readonly number[]): number[] => [...values, ...values];
    const offset = 1e15;
    const [, row] = partialOf([twice([2, 0, 0, -2]), twice([2, 0, -2, 0]), twice([1, 1, -1, -1].map((value) => offset + value))]);
    assert.ok(Math.abs(Number(row?.[1])) < PROPERTY_TOLERANCE, String(row?.[1]));
  });

  it("is #DIV/0! where x or y lies in the covariates' span though the fit's coefficients round", () => {
    const x = [-2, -1, 0, 1, 2];
    const y = [4, 1, 0, 1, 4];
    assert.equal(partialOf([x, y, x.map((value) => 3 * value)])[0]?.[0], "#DIV/0!");
    assert.equal(partialOf([y, x, x.map((value) => value / 3 + 0.1)])[0]?.[0], "#DIV/0!");
  });

  it("is #DIV/0! where x is an exact combination of covariates whose coefficients are not doubles", () => {
    const x = [0, 0, 1, -1, 0, 0];
    const y = [0, 0, 0, 0, 1, -1];
    assert.equal(partialOf([x, y, [1024, -1024, 0, 0, 0, 0], [1025, -1025, 3, -3, 0, 0]])[0]?.[0], "#DIV/0!");
    // Exact integer combinations: projected once, the first leaves more than rows·ε of its norm (the second projection
    // takes it under); projected twice, the second still leaves a few ε (under rows·ε).
    const projectedOnceOver = [3600, -4638, -1200, -2484, 2982, 234];
    const onceCovariates = [
      [51, -68, -44, -78, 44, -15],
      [-81, 99, -36, -44, -63, -48],
    ];
    assert.equal(partialOf([projectedOnceOver, [1, -1, 1, -1, 3, 0], ...onceCovariates])[0]?.[0], "#DIV/0!", "projected once");
    const fewUlps = [-543, 3039, -8675, 11745, 9036, -7782, -4917, 2213];
    const ulpCovariates = [
      [-84, -38, -5, -75, -77, 24, -76, -41],
      [-16, -27, -43, 53, 78, 57, -44, 4],
      [-53, 21, -72, 46, 3, -96, -79, -6],
    ];
    assert.equal(partialOf([fewUlps, [1, -1, 1, -1, 3, 0, 2, -2], ...ulpCovariates])[0]?.[0], "#DIV/0!", "a few ε");
  });
});

/** Eight rows' orthogonal contrasts: pair p is 1 and −1 at rows 2p and 2p + 1, 0 elsewhere. */
const pairContrast = (pair: number): number[] => [0, 1, 2, 3].flatMap((index) => (index === pair ? [1, -1] : [0, 0]));
const [a, b, c, d] = [0, 1, 2, 3].map(pairContrast);
const plus = (u: readonly number[], v: readonly number[], weight: number): number[] => u.map((value, row) => value + weight * (v[row] ?? 0));

describe("PARTIAL.CORREL on near-collinear covariates and extreme columns", () => {
  it("answers x's genuine residual though appending x alone would not raise the rank past near-collinear covariates", () => {
    const [, row] = partialOf([plus(b, c, 1e-5), d, a, plus(a, b, 1e-10)]);
    assert.deepEqual([row?.[0], row?.[1], row?.[4]], [8, 0, 1]);
    // A covariate direction far above the rank cut-off is held fixed, however small beside the others.
    const [, held] = partialOf([plus(b, d, 1), plus(b, c, 1), a, plus(a, b, 1e-12)]);
    assert.ok(Math.abs(Number(held[1])) < PROPERTY_TOLERANCE, String(held[1]));
    assert.equal(partialOf([b, plus(c, d, 1), a, plus(a, b, 1e-12)])[0]?.[0], "#DIV/0!", "x is that direction itself");
    // One a few ε beside the others, under numpy's rows·ε cut-off, is no direction: b stays in both residuals.
    const [, dropped] = partialOf([plus(b, d, 1), plus(b, c, 1), a, plus(a, b, 2 ** -50)]);
    assert.ok(isClose(dropped[1], 0.5, PROPERTY_TOLERANCE), String(dropped[1]));
  });

  it("answers the same r whatever the scale of x or of a covariate", () => {
    const single = partialOf([X, Y, Z])[1]?.[1];
    [1e-200, 1e200].forEach((scale) => {
      assert.ok(isClose(partialOf([X.map((value) => value * scale), Y, Z])[1]?.[1], Number(single), PROPERTY_TOLERANCE), `x by ${scale}`);
      assert.ok(isClose(partialOf([X, Y, Z.map((value) => value * scale)])[1]?.[1], Number(single), PROPERTY_TOLERANCE), `z by ${scale}`);
    });
  });

  it("answers columns near the largest number", () => {
    const huge = Number.MAX_VALUE / 2;
    const [, row] = partialOf([
      [huge, huge, -huge, -huge],
      [1, -1, 1, -1],
      [1, -1, -1, 1],
    ]);
    assert.deepEqual([row?.[0], row?.[1], row?.[4]], [4, 0, 1]);
  });
});

describe("PARTIAL.CORREL on ill-conditioned and long designs", () => {
  it("keeps a residual far smaller than the near-collinear covariates' fitted coefficients would round", () => {
    const x = plus(plus(b, a, 1e-6), c, 1e-7);
    const { r } = ruleAnswer([x, plus(c, d, 1), a, plus(a, b, 1e-10)], "pearson", "residual 1e-7 c");
    assert.ok(isClose(r, Math.SQRT1_2, PROPERTY_TOLERANCE), String(r));
  });

  it("is #DIV/0! where x is the small difference of two large covariates", () => {
    const large = [10000, -10000, 7000, -7000, 0, 0];
    const x = [0, 0, 0, 0, 1, -1];
    const columns = [x, [-7, 7, 10, -10, 0, 0], large, plus(large, x, 1)];
    assert.equal(partialOf(columns)[0]?.[0], "#DIV/0!");
    // The larger the covariates beside x, the more refinement passes their near-collinearity takes.
    const small = [2, 1, -2, -2, -2, -3, -1, -3];
    const response = [1, -4, 3, 0, 2, -1, 4, -2];
    [4, 8, 10, 12, 13, 14, 14.5].forEach((power) => {
      const wide = small.map((_, row) => Math.round(Math.sin(row + 1) * 10 ** power));
      const result = partialOf([small, response, wide, plus(wide, small, 1)])[0]?.[0];
      assert.equal(result, "#DIV/0!", `covariates near 10^${power}`);
    });
    // The slowest found by a search over such covariates, still above the cut-off.
    const slowest = [668766853472994, 509164978223694, -415710500250568, 34747797996736, -553698250539288];
    const sparse = [0, 2, -3, 0, 0];
    assert.equal(partialOf([sparse, [1, -1, 2, 0, -2], slowest, plus(slowest, sparse, 1)])[0]?.[0], "#DIV/0!", "slowest");
  });

  it("is #DIV/0! for x equal to a covariate whose near-twin's direction falls under the cut-off", () => {
    // What the dropped direction leaves of x is under the cut-off on the design's own scale, as appending x would judge it.
    assert.equal(partialOf([a, plus(b, c, 1), a, plus(a, b, 4e-15)])[0]?.[0], "#DIV/0!");
  });

  it("answers a long range with a duplicated covariate without forming a square of its rows", () => {
    const rows = LONG_ROWS;
    const [x, y, z] = [(i: number): number => Math.sin(i), (i: number): number => Math.cos(1.3 * i), (i: number): number => (i % 7) - 3].map((at) =>
      Array.from({ length: rows }, (_, i) => at(i)),
    );
    const twice = ruleAnswer([x, y, z, z], "pearson", "duplicated covariate");
    const once = ruleAnswer([x, y, z], "pearson", "single covariate");
    assert.equal(twice.n, rows);
    assert.ok(isClose(twice.r, once.r, PROPERTY_TOLERANCE), `${twice.r} vs ${once.r}`);
  });
});

describe("PARTIAL.CORREL and CORREL.CI at the edges of their arguments", () => {
  it("fits columns of far different scales without a coefficient underflowing", () => {
    const tiny = 2e-200;
    const [, row] = partialOf([
      [tiny, 0, 0, -tiny],
      [tiny, 0, -tiny, 0],
      [1e200, 1e200, -1e200, -1e200],
    ]);
    assert.equal(row?.[0], 4);
    assert.ok(Math.abs(Number(row?.[1])) < PROPERTY_TOLERANCE && isClose(row?.[4], 1, PROPERTY_TOLERANCE), JSON.stringify(row));
  });

  it("answers x's error before a covariate's failing calculation", () => {
    const n = X.length;
    const withError = X.map((value, row) => (row === 0 ? "=NA()" : value));
    assert.equal(answer(`=PARTIAL.CORREL(A1:A${n},B1:B${n},1/0)`, [withError, Y]), "#N/A");
    assert.equal(answer(`=PARTIAL.CORREL(A1:A${n},B1:B${n},1/0)`, [X, Y]), "#DIV/0!");
  });

  it("gives a finite interval inside (−1, 1) at the largest confidence below 1 and the smallest above 0", () => {
    const largest = 1 - Number.EPSILON / 2;
    const r = correlationOf(X, Y);
    [fisherInterval(r, X.length, largest, "two-sided"), fisherInterval(0, 4, largest, "less"), fisherInterval(0, 4, largest, "greater")].forEach(
      ([lower, upper]) => assert.ok(Number.isFinite(lower) && Number.isFinite(upper) && lower <= upper && lower >= -1 && upper <= 1, `${lower} ${upper}`),
    );
    const [, tinyUpper] = fisherInterval(0, 4, 1e-20, "less");
    const [tinyLower] = fisherInterval(0, 4, 1e-20, "greater");
    assert.ok(Number.isFinite(tinyUpper) && Number.isFinite(tinyLower) && tinyUpper < 0 && tinyLower > 0, `${tinyUpper} ${tinyLower}`);
    const [lower, upper] = fisherInterval(r, X.length, largest, "two-sided");
    assert.ok(lower > -1 && lower < r && r < upper, `${lower} ${r} ${upper}`);
    // tanh(Φ⁻¹(c)/√400) at the smallest subnormal c, by mpmath 1.3.0 (findroot of log ncdf, 50 digits), rounded to a double.
    const [, subnormalUpper] = fisherInterval(0, 403, Number.MIN_VALUE, "less");
    assert.ok(isClose(subnormalUpper, -0.9581941036701984, INTERVAL_TOLERANCE), String(subnormalUpper));
    // tanh(√2·erfinv(c)) at c = 1e-20, by mpmath 1.3.0 (50 digits), rounded to a double: (1 − c)/2 would round to ½.
    const tinyTwoSided = fisherInterval(0, 4, 1e-20, "two-sided");
    assert.ok(isClose(tinyTwoSided[1], 1.2533141373155002e-20, INTERVAL_TOLERANCE) && tinyTwoSided[0] === -tinyTwoSided[1], String(tinyTwoSided));
  });
});

describe("the Fisher interval where its rounding matters", () => {
  it("keeps a one-sided bound's digits at a confidence near one half", () => {
    // tanh(√2·erfinv(2c − 1)) over four pairs, by mpmath 1.3.0 (50 digits), rounded to a double.
    const references: readonly (readonly [confidence: number, bound: number])[] = [
      [0.500000001, 2.5066282037387115e-9],
      [0.49999, -2.506628274371014e-5],
      [0.6, 0.24806240017628864],
    ];
    references.forEach(([confidence, bound]) => {
      const [, upper] = fisherInterval(0, 4, confidence, "less");
      const [lower] = fisherInterval(0, 4, confidence, "greater");
      assert.ok(isClose(upper, bound, INTERVAL_TOLERANCE) && lower === -upper, `${confidence}: ${lower} ${upper}`);
    });
  });

  it("never puts a bound past r when the reach is too small to move atanh(r)", () => {
    // tanh(atanh(±½)) rounds an ulp toward zero; so many pairs shrink a one-sided reach to a tiny two-sided one.
    const MANY_PAIRS = 1e40;
    const holds = (r: number, [lower, upper]: readonly CellValue[]): boolean =>
      typeof lower === "number" && typeof upper === "number" && lower <= r && r <= upper;
    [0.5, -0.5].forEach((r) => {
      assert.ok(holds(r, fisherInterval(r, 7, 1e-20, "two-sided")), String(r));
      assert.ok(holds(r, fisherInterval(r, MANY_PAIRS, 0.75, "less")) && holds(r, fisherInterval(r, MANY_PAIRS, 0.75, "greater")), String(r));
      // A reach that is zero, by underflow or at confidence ½, leaves r itself.
      assert.deepEqual(fisherInterval(r, 10, Number.MIN_VALUE, "two-sided"), [r, r], String(r));
      assert.deepEqual([fisherInterval(r, 10, 0.5, "less")[1], fisherInterval(r, 10, 0.5, "greater")[0]], [r, r], String(r));
    });
    const x = [1, 1, -1, -1, 0, 0, 0];
    const y = [1, 1, 0, 0, -1, -1, 0];
    assert.ok(holds(0.5, spill(`=CORREL.CI(A1:A${x.length},B1:B${x.length},1E-20)`, [x, y])[0] ?? []));
    assert.ok(holds(-0.5, spill(`=CORREL.CI(A1:A${x.length},B1:B${x.length},1E-20)`, [x, y.map((value) => -value)])[0] ?? []));
  });

  it("rounds a two-sided interval at a subnormal confidence once, to the nearest subnormal", () => {
    // tanh(√2·erfinv(c)/√5) by mpmath 1.3.0 (60 digits), rounded to the nearest multiple of the smallest subnormal.
    assert.deepEqual(fisherInterval(0, 8, Number.MIN_VALUE, "two-sided"), [-Number.MIN_VALUE, Number.MIN_VALUE]);
    const SUBNORMAL_UNITS = 9183;
    assert.deepEqual(fisherInterval(0, 8, 2 ** -1060, "two-sided"), [-SUBNORMAL_UNITS * Number.MIN_VALUE, SUBNORMAL_UNITS * Number.MIN_VALUE]);
    assert.deepEqual(
      spill("=CORREL.CI(A1:A8,B1:B8,5E-324)", [
        [1, -1, 0, 0, 0, 0, 0, 0],
        [0, 0, 1, -1, 0, 0, 0, 0],
      ])[0],
      [-Number.MIN_VALUE, Number.MIN_VALUE],
    );
  });
});

describe("CORREL.CI's arguments", () => {
  const interval = (options: string, columns: readonly (readonly (number | string)[])[] = [X, Y]): CellValue[] =>
    spill(`=CORREL.CI(A1:A${columns[0]?.length ?? 0},B1:B${columns[0]?.length ?? 0}${options})`, columns)[0] ?? [];

  it("defaults to 0.95 two-sided, reads the alternative in any case, and opens the other side at ±1", () => {
    assert.deepEqual(interval(""), interval(',0.95,"two-sided"'));
    assert.deepEqual(interval(',,"LESS"'), interval(',0.95,"less"'));
    assert.equal(interval(',0.9,"less"')[0], -1);
    assert.equal(interval(',0.9,"greater"')[1], 1);
  });

  it("is #NUM! for a confidence outside (0, 1) and #VALUE! for another alternative, after the ranges' errors", () => {
    [",0", ",1", ",1.5", ",-0.2"].forEach((options) => assert.deepEqual(interval(options), ["#NUM!"], options));
    assert.deepEqual(interval(',0.9,"sideways"'), ["#VALUE!"]);
    assert.deepEqual(interval(",2", [X.map((value, row) => (row === 1 ? "=NA()" : value)), Y]), ["#N/A"]);
    const n = X.length;
    const withError = X.map((value, row) => (row === 0 ? "=NA()" : value));
    assert.equal(answer(`=CORREL.CI(A1:A${n},UNIQUE(1/0))`, [withError]), "#N/A", "x's error before y's failing calculation");
    assert.equal(answer(`=CORREL.CI(A1:A${n},UNIQUE(1/0))`, [X]), "#DIV/0!");
  });

  it("is the whole range up to three pairs, #DIV/0! for fewer than two or a constant side, and 1 at r = 1", () => {
    assert.deepEqual(interval("", [X.slice(0, 3), Y.slice(0, 3)]), [-1, 1]);
    assert.deepEqual(interval("", [X.slice(0, 1), Y.slice(0, 1)]), ["#DIV/0!"]);
    assert.deepEqual(interval("", [X, X.map(() => 4)]), ["#DIV/0!"]);
    assert.deepEqual(interval("", [X, X.map((value) => 2 * value + 1)]), [1, 1]);
  });
});

const baseSeed = Number(process.env["PARTIAL_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 40;
const SIZES = [6, 9, 15, 40];

/** Columns x, y and `covariates` covariates, each drawn around a shared part so they correlate. */
function columnsOf(random: Random, size: number, covariates: number): number[][] {
  const draw = (): number[] => Array.from({ length: size }, () => Math.round((random() * 4 - 2) * 1000) / 1000);
  const shared = draw();
  return [draw(), draw(), ...Array.from({ length: covariates }, draw)].map((column, index) =>
    index < 2 ? column.map((value, row) => value + (shared[row] ?? 0)) : column,
  );
}

const partialR = (columns: readonly (readonly number[])[]): number => ruleAnswer(columns, "pearson", `seed ${baseSeed}`).r;

describe(`generated data (seed ${baseSeed}; rerun with PARTIAL_SEED=${baseSeed})`, () => {
  it("one covariate's r is (r_xy − r_xz·r_yz)/√((1 − r_xz²)(1 − r_yz²))", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const [x = [], y = [], z = []] = columnsOf(random, pick(random, SIZES), 1);
      const [xy, xz, yz] = [correlationOf(x, y), correlationOf(x, z), correlationOf(y, z)];
      const closedForm = (xy - xz * yz) / Math.sqrt((1 - xz * xz) * (1 - yz * yz));
      assert.ok(isClose(partialR([x, y, z]), closedForm, 1e-10, 1e-12), `seed ${baseSeed}`);
    });
  });

  it("shifting x along a covariate, scaling x or y, swapping them or reordering rows moves r only as it must", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const columns = columnsOf(random, pick(random, SIZES), pick(random, [1, 2]));
      const [x = [], y = [], z = [], ...rest] = columns;
      const r = partialR(columns);
      const shifted = x.map((value, row) => value + 3 * (z[row] ?? 0) - 1);
      const reversed = columns.map((column) => [...column].reverse());
      assert.ok(isClose(partialR([shifted, y, z, ...rest]), r, PROPERTY_TOLERANCE, 1e-13), `seed ${baseSeed} shift`);
      assert.ok(isClose(partialR([x.map((value) => -4 * value), y, z, ...rest]), -r, PROPERTY_TOLERANCE, 1e-13), `seed ${baseSeed} scale`);
      assert.ok(isClose(partialR([y, x, z, ...rest]), r, PROPERTY_TOLERANCE, 1e-13), `seed ${baseSeed} swap`);
      assert.ok(isClose(partialR(reversed), r, PROPERTY_TOLERANCE, 1e-13), `seed ${baseSeed} order`);
    });
  });

  it("Spearman is Pearson on RANK.AVG's ranks, through the sheet", () => {
    forTrials(baseSeed + 2, TRIALS / 4, (random) => {
      const columns = columnsOf(random, pick(random, SIZES), 1).map((column) => column.map((value) => Math.round(2 * value) / 2));
      const height = columns[0]?.length ?? 0;
      const ranked = columns.map((column) =>
        column.map((value) => (column.filter((other) => other < value).length * 2 + column.filter((other) => other === value).length + 1) / 2),
      );
      const [rx = [], ry = [], rz = []] = ranked;
      // Ranks the covariate explains exactly (or a constant column) leave no residual: decided here by the textbook r.
      const explained = (ranks: readonly number[]): boolean => !(Math.abs(correlationOf(ranks, rz)) < 1 - PROPERTY_TOLERANCE);
      const degenerate = ranked.some((column) => new Set(column).size < 2) || explained(rx) || explained(ry);
      const spearman = partialOf(columns, "spearman");
      const label = `seed ${baseSeed} n ${height}`;
      if (degenerate) return assert.equal(spearman[0]?.[0], "#DIV/0!", label);
      assert.ok(typeof spearman[1]?.[1] === "number", `${label}: ${String(spearman[1]?.[1])}`);
      assert.deepEqual(spearman[1]?.slice(0, 2), partialOf(ranked)[1]?.slice(0, 2), label);
    });
  });

  it("the interval holds r, and a one-sided bound at c is the two-sided one at 2c − 1", () => {
    forTrials(baseSeed + 3, TRIALS, (random) => {
      const [x = [], y = []] = columnsOf(random, pick(random, SIZES), 0);
      const r = correlationOf(x, y);
      const confidence = pick(random, [0.8, 0.9, 0.95, 0.99]);
      const [lower, upper] = fisherInterval(r, x.length, confidence, "two-sided");
      assert.ok(lower <= r && r <= upper, `seed ${baseSeed}`);
      const [, upperLess] = fisherInterval(r, x.length, (1 + confidence) / 2, "less");
      const [lowerGreater] = fisherInterval(r, x.length, (1 + confidence) / 2, "greater");
      assert.ok(isClose(upperLess, upper, PROPERTY_TOLERANCE, 1e-15) && isClose(lowerGreater, lower, PROPERTY_TOLERANCE, 1e-15), `seed ${baseSeed}`);
    });
  });
});
