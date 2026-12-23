// SCALE against scikit-learn 1.10.0's scalers and numpy's interp (tests/tools/generate_scale_reference.py writes
// the fixtures), its argument rules, and generated properties every method keeps: order, and its ends.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { numpyInterp } from "../../src/engine/functions/numpy-interp-math.ts";
import { columnScaler, SCALE_METHODS, scaledRows, type ScaleMethod, type ScaleRange } from "../../src/engine/functions/scale-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { exactSpill, firstCell } from "./latentSheet.ts";
import { field, isMatrix, isNumbers } from "./fixtureGuards.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

// quantile_normal's Φ⁻¹ is the engine's, not scipy's ndtri bit for bit; every other method is the same arithmetic.
const NORMAL_TOLERANCE = 1e-12;
// Fixture tables up to this height are also run through a sheet; the taller ones through the rule alone.
const SHEET_HEIGHT_LIMIT = 40;

interface ScaleCase {
  data: number[][];
  method: ScaleMethod;
  range: ScaleRange | null;
  expected: (number | null)[][];
}

/** null stands for NaN, which JSON cannot hold. */
interface InterpCase {
  knots: (number | null)[];
  values: number[];
  xs: number[];
  expected: (number | null)[];
}

const nanFromNull = (value: number | null): number => value ?? Number.NaN;

const isScaleMethod = (value: unknown): value is ScaleMethod => SCALE_METHODS.some((method) => method === value);
const isRange = (value: unknown): value is ScaleRange => isNumbers(value) && value.length === 2;
const isNumbersOrNulls = (value: unknown): value is (number | null)[] =>
  Array.isArray(value) && value.every((cell) => cell === null || typeof cell === "number");
const isAnswerRows = (value: unknown): value is (number | null)[][] => Array.isArray(value) && value.every(isNumbersOrNulls);
const isScaleCase = (value: unknown): value is ScaleCase =>
  isObject(value) &&
  isMatrix(field(value, "data")) &&
  isScaleMethod(field(value, "method")) &&
  (field(value, "range") === null || isRange(field(value, "range"))) &&
  isAnswerRows(field(value, "expected"));
const isInterpCase = (value: unknown): value is InterpCase =>
  isObject(value) &&
  isNumbersOrNulls(field(value, "knots")) &&
  isNumbers(field(value, "values")) &&
  isNumbers(field(value, "xs")) &&
  isNumbersOrNulls(field(value, "expected"));

const SCALE_CASES = referenceCases("scale-reference.json", isScaleCase);
const INTERP_CASES = referenceCases("numpy-interp-reference.json", isInterpCase);

const rangeText = (range: ScaleRange | null): string => (range ? `, {${range.join(",")}}` : "");
const caseLabel = ({ data, method, range }: ScaleCase): string => `${data.length}×${data[0]?.length ?? 0} ${method}${rangeText(range)}`;

/** The expected cell: null is #NUM!; quantile_normal within NORMAL_TOLERANCE, every other method exact. */
function expectCell(actual: CellValue, expected: number | null, method: ScaleMethod, label: string): void {
  if (expected === null) return assert.equal(actual, "#NUM!", label);
  assert.equal(typeof actual, "number", label);
  if (method !== "quantile_normal") return assert.equal(actual, expected, label);
  assert.ok(Math.abs(Number(actual) - expected) <= NORMAL_TOLERANCE, `${label}: ${actual} vs ${expected}`);
}

function expectRows(actual: readonly (readonly CellValue[])[], scaleCase: ScaleCase, label: string): void {
  assert.equal(actual.length, scaleCase.expected.length, `${label}: rows`);
  scaleCase.expected.forEach((row, r) => {
    assert.equal(actual[r]?.length, row.length, `${label} [${r}]: width`);
    row.forEach((cell, c) => expectCell(actual[r]?.[c] ?? "", cell, scaleCase.method, `${label} [${r}][${c}]`));
  });
}

const ruleRows = ({ data, method, range }: ScaleCase): CellValue[][] => {
  const scaler = columnScaler(method, range ?? undefined);
  assert.ok(!isSpreadsheetErrorValue(scaler), `${method} takes ${rangeText(range)}`);
  return scaledRows(data, scaler).map((row) => row.map((cell) => (isSpreadsheetErrorValue(cell) ? cell.code : cell)));
};

const dataRange = (rows: readonly (readonly unknown[])[]): string => `S!A1:${"ABC".charAt((rows[0]?.length ?? 1) - 1)}${rows.length}`;
const sheetFormula = ({ data, method, range }: ScaleCase): string => `=SCALE(${dataRange(data)}, "${method}"${rangeText(range)})`;

describe("SCALE matches scikit-learn 1.10.0", () => {
  it("through the rule, every fixture table", () => {
    SCALE_CASES.forEach((scaleCase) => expectRows(ruleRows(scaleCase), scaleCase, caseLabel(scaleCase)));
  });

  it("through a sheet, the shorter tables", () => {
    SCALE_CASES.filter(({ data }) => data.length <= SHEET_HEIGHT_LIMIT).forEach((scaleCase) => {
      const answer = exactSpill(sheetFormula(scaleCase), scaleCase.data, scaleCase.data.length, scaleCase.data[0]?.length ?? 0);
      expectRows(answer, scaleCase, `sheet ${caseLabel(scaleCase)}`);
    });
  });

  it("numpy's interp over repeated and NaN knots, exactly, point after point", () => {
    INTERP_CASES.forEach(({ knots, values, xs, expected }) =>
      assert.deepEqual(numpyInterp(xs, knots.map(nanFromNull), values), expected.map(nanFromNull), `interp over [${knots.join(",")}]`),
    );
  });
});

type SheetRows = (number | string)[][];

const sheetAnswer = (formula: string, rows: SheetRows, height: number, width: number): CellValue[][] => exactSpill(formula, rows, height, width);

const data: SheetRows = [
  [1, 10],
  [2, 30],
  [4, 20],
];
const withFirstRow = (extra: (number | string)[]): SheetRows => data.map((row, at) => (at === 0 ? [...row, ...extra] : row));

/** Each refusal in the order the docs give: the data's error, the method's, then range's. */
const ERROR_CASES: readonly (readonly [string, SheetRows, string])[] = [
  [
    '=SCALE(S!A1:B2, "nope")',
    [
      [1, 2],
      [3, "=NA()"],
    ],
    "#N/A",
  ],
  ['=SCALE(S!A1:B3, "zscore", S!C1:D1)', withFirstRow(["=NA()", 1]), "#VALUE!"],
  ['=SCALE(S!A1:B3, 1/0, "x")', data, "#DIV/0!"],
  ["=SCALE(S!A1:B3, )", data, "#VALUE!"],
  ...["{0,1,2}", "{1}", '{"a",1}', "{FALSE,TRUE}", '{"0",1}', "0", "EXPAND({-1},2,1,)"].map((range): [string, SheetRows, string] => [
    `=SCALE(S!A1:B3, "minmax", ${range})`,
    data,
    "#VALUE!",
  ]),
  ['=SCALE(S!A1:B3, "minmax", S!C1:D1)', withFirstRow(["=NA()", 1]), "#N/A"],
  ...["maxabs", "quantile", "quantile_normal"].map((method): [string, SheetRows, string] => [`=SCALE(S!A1:B3, "${method}", {0,1})`, data, "#VALUE!"]),
  ...["minmax {1,1}", "minmax {2,1}", "robust {80,20}", "robust {-1,50}", "robust {50,101}"].map((spec): [string, SheetRows, string] => {
    const [method, range] = spec.split(" ");
    return [`=SCALE(S!A1:B3, "${method}", ${range})`, data, "#NUM!"];
  }),
  [
    '=SCALE(S!A1:B2, "robust")',
    [
      ["a", 1],
      [2, ""],
    ],
    "#NUM!",
  ],
];

describe("SCALE's argument errors", () => {
  it("answers each refusal as the docs order them", () => {
    ERROR_CASES.forEach(([formula, rows, expected]) => assert.equal(firstCell(formula, rows), expected, formula));
  });
});

/** A row that is not all numbers answers blank, and the others scale as if it were not there. */
function expectRowLeftOut(): void {
  const withGap: SheetRows = [
    [1, 10],
    ["x", 99],
    [2, 30],
    [4, 20],
  ];
  const answer = sheetAnswer('=SCALE(S!A1:B4, "minmax")', withGap, 4, 2);
  assert.deepEqual(answer[1], ["", ""]);
  assert.deepEqual([answer[0], answer[2], answer[3]], sheetAnswer('=SCALE(S!A1:B3, "minmax")', data, 3, 2));
}

const SINGLE_CELL_CASES: readonly (readonly [string, number])[] = [
  ['=SCALE(5, "minmax", {-1,1})', -1],
  ['=SCALE(5, "maxabs")', 1],
  ['=SCALE(5, "robust")', 0],
];

describe("SCALE's reading of its arguments", () => {
  it("reads a method in any case", () => {
    assert.deepEqual(sheetAnswer('=SCALE(S!A1:B3, "MinMax")', data, 3, 2), sheetAnswer('=SCALE(S!A1:B3, "minmax")', data, 3, 2));
  });

  it("reads a range from two cells as from an array", () => {
    assert.deepEqual(
      sheetAnswer('=SCALE(S!A1:B3, "minmax", S!C1:D1)', withFirstRow([-1, 1]), 3, 2),
      sheetAnswer('=SCALE(S!A1:B3, "minmax", {-1,1})', data, 3, 2),
    );
  });

  it("leaves a row out as PCA does, answering it blank and fitting without it", expectRowLeftOut);

  it("reads a computed array's blank as 0, as PCA does", () => {
    assert.deepEqual(sheetAnswer('=SCALE(EXPAND({5},2,1,), "minmax")', [], 2, 1), [[1], [0]]);
  });

  it("scales a single cell as scikit-learn does a single row", () => {
    SINGLE_CELL_CASES.forEach(([formula, expected]) => assert.deepEqual(sheetAnswer(formula, [], 1, 1), [[expected]], formula));
  });
});

// ------------------------------------------------------------------ generated properties

const baseSeed = Number(process.env["SCALE_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const CONSTANT_ZERO_METHODS: readonly ScaleMethod[] = ["minmax", "robust", "quantile"];
const MAX_HEIGHT = 30;
const VALUE_POOL = [-1e6, -3.5, -1, -0.25, 0, 0, 1e-9, 0.5, 1, 2, 2, 7, 1e3, 4.2e7];
// Half the columns, and half the ranges, are drawn one way and half the other.
const EVEN_CHANCE = 0.5;
// A spread value is uniform in ±½ times 10 to a whole power below this.
const SPREAD_POWERS = 6;
// minmax's generated range runs from −1 − (below this) to 1 + (below this).
const MINMAX_WIDENING = 3;
// robust's generated range: a low percentile at most the median, a high one from it up to 100.
const MEDIAN_PERCENT = 50;
const PERCENT_LIMIT = 100;

const wholeBelow = (random: Random, limit: number): number => Math.floor(random() * limit);

function generatedColumn(random: Random): number[] {
  const height = 1 + wholeBelow(random, MAX_HEIGHT);
  const spread = random() < EVEN_CHANCE;
  return Array.from({ length: height }, () => (spread ? (random() - EVEN_CHANCE) * 10 ** wholeBelow(random, SPREAD_POWERS) : pick(random, VALUE_POOL)));
}

const generatedRange = (random: Random, method: ScaleMethod): ScaleRange | undefined => {
  if (method === "minmax") return random() < EVEN_CHANCE ? undefined : [-1 - wholeBelow(random, MINMAX_WIDENING), 1 + wholeBelow(random, MINMAX_WIDENING)];
  if (method !== "robust" || random() < EVEN_CHANCE) return undefined;
  return [wholeBelow(random, MEDIAN_PERCENT), MEDIAN_PERCENT + wholeBelow(random, PERCENT_LIMIT - MEDIAN_PERCENT + 1)];
};

function scaledColumn(column: readonly number[], method: ScaleMethod, range: ScaleRange | undefined): number[] {
  const scaler = columnScaler(method, range);
  assert.ok(!isSpreadsheetErrorValue(scaler), method);
  return scaler(column);
}

/** A larger value never scales below a smaller one, and equal values scale alike. */
function expectOrderKept(column: readonly number[], scaled: readonly number[], label: string): void {
  column.forEach((x, i) =>
    column.forEach((y, j) => {
      if (x < y) assert.ok((scaled[i] ?? Number.NaN) <= (scaled[j] ?? Number.NaN), `${label}: ${x} < ${y}`);
      if (x === y) assert.equal(scaled[i], scaled[j], `${label}: ${x} twice`);
    }),
  );
}

// scikit-learn's ten-epsilon cut: a spread or magnitude below it is divided by 1, so no end is promised.
const CONSTANT_SCALE = 10 * Number.EPSILON;
// minmax's x · scale + offset rounds twice; allow a few epsilons of the largest term it adds.
const ROUNDING_EPSILONS = 8;
// QuantileTransformer's BOUNDS_THRESHOLD: a normal output within it of the lowest quantile takes the low end.
const BOUNDS_THRESHOLD = 1e-7;
// The normal score's clip, Φ⁻¹(1e-7 − ε) and its mirror, lies between these.
const NORMAL_CLIP_INNER = 5.199;
const NORMAL_CLIP_OUTER = 5.2;

interface Ends {
  column: readonly number[];
  scaled: readonly number[];
  range: ScaleRange | undefined;
  label: string;
}

const least = (column: readonly number[]): number => column.reduce((low, value) => Math.min(low, value), Number.POSITIVE_INFINITY);
const greatest = (column: readonly number[]): number => column.reduce((high, value) => Math.max(high, value), Number.NEGATIVE_INFINITY);
const scaledOf = ({ column, scaled }: Ends, value: number): number => scaled[column.indexOf(value)] ?? Number.NaN;
const spreadOf = (column: readonly number[]): number => greatest(column) - least(column);

/** The rounding minmax may leave: epsilons of its largest product and of the range's ends. */
function minMaxAllowance({ column, range }: Ends): number {
  const [low, high] = range ?? [0, 1];
  const factor = (high - low) / spreadOf(column);
  const largestProduct = Math.max(Math.abs(least(column)), Math.abs(greatest(column))) * factor;
  return ROUNDING_EPSILONS * Number.EPSILON * (largestProduct + Math.abs(low) + Math.abs(high));
}

/** minmax: the least at low and the greatest at high, every value between, to within rounding. */
function expectMinMaxEnds(ends: Ends): void {
  if (spreadOf(ends.column) < CONSTANT_SCALE) return;
  const [low, high] = ends.range ?? [0, 1];
  const allowance = minMaxAllowance(ends);
  assert.ok(Math.abs(scaledOf(ends, least(ends.column)) - low) <= allowance, `${ends.label}: least at ${low}`);
  assert.ok(Math.abs(scaledOf(ends, greatest(ends.column)) - high) <= allowance, `${ends.label}: greatest at ${high}`);
  assert.ok(
    ends.scaled.every((value) => value >= low - allowance && value <= high + allowance),
    `${ends.label}: within the range`,
  );
}

/** maxabs: the largest magnitude exactly ±1, every value within. */
function expectMaxAbsEnds(ends: Ends): void {
  const magnitudes = ends.column.map(Math.abs);
  const largest = greatest(magnitudes);
  if (largest < CONSTANT_SCALE) return;
  assert.equal(Math.abs(ends.scaled[magnitudes.indexOf(largest)] ?? Number.NaN), 1, `${ends.label}: largest magnitude ±1`);
  assert.ok(
    ends.scaled.every((value) => Math.abs(value) <= 1),
    `${ends.label}: within ±1`,
  );
}

/** quantile: the least 0 and, when the column varies, the greatest 1, every value between. */
function expectQuantileEnds(ends: Ends): void {
  assert.equal(scaledOf(ends, least(ends.column)), 0, `${ends.label}: least`);
  if (spreadOf(ends.column) > 0) assert.equal(scaledOf(ends, greatest(ends.column)), 1, `${ends.label}: greatest`);
  assert.ok(
    ends.scaled.every((value) => value >= 0 && value <= 1),
    `${ends.label}: within 0 to 1`,
  );
}

const isClip = (value: number, sign: number): boolean => sign * value > NORMAL_CLIP_INNER && sign * value < NORMAL_CLIP_OUTER;

/** quantile_normal: the least at the low clip; the greatest at the high one unless it too is within
 *  BOUNDS_THRESHOLD of the least, where the low end's test comes first. */
function expectNormalEnds(ends: Ends): void {
  const [low, high] = [least(ends.column), greatest(ends.column)];
  assert.ok(isClip(scaledOf(ends, low), -1), `${ends.label}: least clipped low`);
  const highSign = high - BOUNDS_THRESHOLD < low ? -1 : 1;
  assert.ok(isClip(scaledOf(ends, high), highSign), `${ends.label}: greatest clipped ${highSign > 0 ? "high" : "low"}`);
  assert.ok(
    ends.scaled.every((value) => Math.abs(value) < NORMAL_CLIP_OUTER),
    `${ends.label}: within the clip`,
  );
}

const EXPECT_ENDS: Readonly<Record<ScaleMethod, (ends: Ends) => void>> = {
  minmax: expectMinMaxEnds,
  maxabs: expectMaxAbsEnds,
  robust: () => undefined,
  quantile: expectQuantileEnds,
  quantile_normal: expectNormalEnds,
};

/** One generated column through a random method: finite, in order, and at the method's ends. */
function checkGeneratedColumn(random: Random): void {
  const column = generatedColumn(random);
  const method = pick(random, SCALE_METHODS);
  const range = generatedRange(random, method);
  const label = `${method} ${range ? range.join(",") : ""} of [${column.join(", ")}]`;
  const scaled = scaledColumn(column, method, range);
  assert.ok(scaled.every(Number.isFinite), `${label}: finite`);
  expectOrderKept(column, scaled, label);
  EXPECT_ENDS[method]({ column, scaled, range, label });
}

/** One generated constant column: 0 under each of CONSTANT_ZERO_METHODS. */
function checkConstantColumn(random: Random): void {
  const value = pick(random, VALUE_POOL);
  const column = Array.from({ length: 1 + Math.floor(random() * MAX_HEIGHT) }, () => value);
  CONSTANT_ZERO_METHODS.forEach((method) =>
    assert.ok(
      scaledColumn(column, method, undefined).every((scaled) => scaled === 0),
      `${method} of ${value}`,
    ),
  );
}

describe(`generated columns (seed ${baseSeed}; rerun with SCALE_SEED=${baseSeed})`, () => {
  it("every method keeps the column's order and its ends", () => forTrials(baseSeed, TRIALS, checkGeneratedColumn));
  it("a column that never varies scales to 0 under minmax, robust and quantile", () => forTrials(baseSeed + 1, TRIALS, checkConstantColumn));
});
