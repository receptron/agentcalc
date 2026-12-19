// POLYFEATURES, SPLINEFEATURES and KFOLD against scikit-learn 1.10.0, and numpy's linspace
// (tests/tools/generate_features_reference.py writes the fixtures); their argument rules; and generated
// properties each keeps: the products of the named columns, a partition of unity, and fold sizes.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { MAX_TABLE_COLUMNS } from "../../src/engine/cellArray.ts";
import type { CellValue } from "../../src/engine/types.ts";
import { foldNumbers } from "../../src/engine/functions/kfold-math.ts";
import { linspaceColumns } from "../../src/engine/functions/numpy-linspace-math.ts";
import { polynomialNames, polynomialRow, type PolynomialOptions } from "../../src/engine/functions/polynomial-features-math.ts";
import { splineCount, splineRows, type SplineOptions } from "../../src/engine/functions/spline-features-math.ts";
import { exactSpill, field, firstCell, isMatrix, isNumbers } from "./latentSheet.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";

// Fixture tables up to this height are also run through a sheet; the taller ones through the rule alone.
const SHEET_HEIGHT_LIMIT = 12;

/** null stands for a non-finite answer, the engine's #NUM!. */
type Expected = (number | null)[][];

interface PolyCase extends PolynomialOptions {
  data: number[][];
  names: string[];
  expected: Expected;
}

interface SplineCase extends SplineOptions {
  data: number[][];
  expected: Expected;
}

interface KFoldCase {
  rows: number;
  folds: number;
  seed: number | null;
  expected: number[];
}

interface LinspaceCase {
  starts: number[];
  stops: number[];
  count: number;
  expected: Expected;
}

const isNumbersOrNulls = (value: unknown): value is (number | null)[] =>
  Array.isArray(value) && value.every((cell) => cell === null || typeof cell === "number");
const isExpected = (value: unknown): value is Expected => Array.isArray(value) && value.every(isNumbersOrNulls);
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((cell) => typeof cell === "string");
const isNumberField = (value: object, name: string): boolean => typeof field(value, name) === "number";
const isBooleanField = (value: object, name: string): boolean => typeof field(value, name) === "boolean";

const isPolyCase = (value: unknown): value is PolyCase =>
  isObject(value) &&
  isMatrix(field(value, "data")) &&
  isNumberField(value, "degree") &&
  isBooleanField(value, "interactionOnly") &&
  isBooleanField(value, "includeBias") &&
  isStrings(field(value, "names")) &&
  isExpected(field(value, "expected"));
const isSplineCase = (value: unknown): value is SplineCase =>
  isObject(value) &&
  isMatrix(field(value, "data")) &&
  isNumberField(value, "knotCount") &&
  isNumberField(value, "degree") &&
  isExpected(field(value, "expected"));
const isKFoldCase = (value: unknown): value is KFoldCase =>
  isObject(value) &&
  isNumberField(value, "rows") &&
  isNumberField(value, "folds") &&
  (field(value, "seed") === null || isNumberField(value, "seed")) &&
  isNumbers(field(value, "expected"));
const isLinspaceCase = (value: unknown): value is LinspaceCase =>
  isObject(value) &&
  isNumbers(field(value, "starts")) &&
  isNumbers(field(value, "stops")) &&
  isNumberField(value, "count") &&
  isExpected(field(value, "expected"));

const POLY_CASES = referenceCases("polyfeatures-reference.json", isPolyCase);
const SPLINE_CASES = referenceCases("splinefeatures-reference.json", isSplineCase);
const KFOLD_CASES = referenceCases("kfold-reference.json", isKFoldCase);
const LINSPACE_CASES = referenceCases("numpy-linspace-reference.json", isLinspaceCase);

const nullForNonFinite = (value: number): number | null => (Number.isFinite(value) ? value : null);
const nullsForNonFinite = (rows: readonly (readonly number[])[]): (number | null)[][] => rows.map((row) => row.map(nullForNonFinite));
/** A sheet's answer with #NUM! read as null, as the fixtures hold it. */
const sheetNulls = (rows: readonly (readonly CellValue[])[]): (CellValue | null)[][] => rows.map((row) => row.map((cell) => (cell === "#NUM!" ? null : cell)));

const flagText = (flag: boolean): string => (flag ? "TRUE" : "FALSE");
const dataRange = (rows: readonly (readonly unknown[])[]): string => `S!A1:${"ABCD".charAt((rows[0]?.length ?? 1) - 1)}${rows.length}`;
const polyLabel = ({ data, degree, interactionOnly, includeBias }: PolyCase): string =>
  `${data.length}×${data[0]?.length ?? 0} degree ${degree}, ${flagText(interactionOnly)}, ${flagText(includeBias)}`;
const splineLabel = ({ data, knotCount, degree }: SplineCase): string => `${data.length}×${data[0]?.length ?? 0} ${knotCount} knots, degree ${degree}`;

describe("POLYFEATURES matches scikit-learn 1.10.0", () => {
  it("through the rule, every fixture table and its names", () => {
    POLY_CASES.forEach((polyCase) => {
      assert.deepEqual(polynomialNames(polyCase.data[0]?.length ?? 0, polyCase), polyCase.names, polyLabel(polyCase));
      assert.deepEqual(nullsForNonFinite(polyCase.data.map((row) => polynomialRow(row, polyCase))), polyCase.expected, polyLabel(polyCase));
    });
  });

  it("through a sheet, the shorter tables under their header", () => {
    POLY_CASES.filter(({ data }) => data.length <= SHEET_HEIGHT_LIMIT).forEach((polyCase) => {
      const { data, degree, interactionOnly, includeBias, names, expected } = polyCase;
      const formula = `=POLYFEATURES(${dataRange(data)}, ${degree}, ${flagText(interactionOnly)}, ${flagText(includeBias)})`;
      assert.deepEqual(sheetNulls(exactSpill(formula, data, data.length + 1, names.length)), [names, ...expected], polyLabel(polyCase));
    });
  });
});

describe("SPLINEFEATURES matches scikit-learn 1.10.0", () => {
  it("through the rule, every fixture table", () => {
    SPLINE_CASES.forEach((splineCase) =>
      assert.deepEqual(nullsForNonFinite(splineRows(splineCase.data, splineCase)), splineCase.expected, splineLabel(splineCase)),
    );
  });

  it("through a sheet, every fixture table", () => {
    SPLINE_CASES.forEach((splineCase) => {
      const { data, knotCount, degree, expected } = splineCase;
      const width = (data[0]?.length ?? 0) * splineCount(splineCase);
      const answer = exactSpill(`=SPLINEFEATURES(${dataRange(data)}, ${knotCount}, ${degree})`, data, data.length, width);
      assert.deepEqual(sheetNulls(answer), expected, splineLabel(splineCase));
    });
  });
});

describe("numpy 2.5.5's linspace, which SPLINEFEATURES places its knots with", () => {
  it("over vectors, a zero step among them included, exactly", () => {
    LINSPACE_CASES.forEach(({ starts, stops, count, expected }) =>
      assert.deepEqual(nullsForNonFinite(linspaceColumns(starts, stops, count)), expected, `linspace [${starts.join(",")}] to [${stops.join(",")}], ${count}`),
    );
  });
});

describe("KFOLD matches scikit-learn 1.10.0", () => {
  it("through the rule, in order and shuffled", () => {
    KFOLD_CASES.forEach(({ rows, folds, seed, expected }) =>
      assert.deepEqual(foldNumbers(rows, folds, seed ?? undefined), expected, `${rows}, ${folds}, ${seed}`),
    );
  });

  it("through a sheet", () => {
    KFOLD_CASES.forEach(({ rows, folds, seed, expected }) => {
      const formula = `=KFOLD(${rows}, ${folds}${seed === null ? "" : `, ${seed}`})`;
      assert.deepEqual(
        exactSpill(formula, [], rows, 1),
        expected.map((fold) => [fold]),
        formula,
      );
    });
  });
});

type SheetRows = (number | string)[][];

const data: SheetRows = [
  [1, 10],
  [2, 30],
  [4, 20],
];
const withError: SheetRows = [
  [1, 2],
  [3, "=NA()"],
];
const oneCompleteRow: SheetRows = [
  [1, 2],
  ["a", 3],
];

/** Each refusal in the order the docs give it. */
const ERROR_CASES: readonly (readonly [string, SheetRows, string])[] = [
  ["=POLYFEATURES(S!A1:B2, 1/0)", withError, "#N/A"],
  ["=POLYFEATURES(S!A1:B3, 1/0, NA())", data, "#DIV/0!"],
  ["=POLYFEATURES(S!A1:B3, 2, NA(), 1/0)", data, "#N/A"],
  ['=POLYFEATURES(S!A1:B3, 2, "x", 1/0)', data, "#VALUE!"],
  ["=POLYFEATURES(S!A1:B3, 2, FALSE, 1/0)", data, "#DIV/0!"],
  ...["-1", "1.5", "16384", "16385", "0, FALSE, FALSE"].map((degree): [string, SheetRows, string] => [`=POLYFEATURES(S!A1:B3, ${degree})`, data, "#NUM!"]),
  [
    "=POLYFEATURES(S!A1:B2, 2)",
    [
      ["a", 1],
      [2, ""],
    ],
    "#NUM!",
  ],
  ["=SPLINEFEATURES(S!A1:B2, 1/0, 1/0)", withError, "#N/A"],
  ['=SPLINEFEATURES(S!A1:B3, "x", 1/0)', data, "#VALUE!"],
  ["=SPLINEFEATURES(S!A1:B3, 3, 1/0)", data, "#DIV/0!"],
  ...["1, 3", "2.5, 3", "3, -1", "3, 0.5", "16384, 2"].map((spec): [string, SheetRows, string] => [`=SPLINEFEATURES(S!A1:B3, ${spec})`, data, "#NUM!"]),
  ["=POLYFEATURES(SEQUENCE(64), 16383)", [], "#NUM!"],
  ["=SPLINEFEATURES(SEQUENCE(65), 16384, 1)", [], "#NUM!"],
  ["=SPLINEFEATURES(S!A1:B2, 3, 2)", oneCompleteRow, "#NUM!"],
  ['=KFOLD("x", 1/0)', [], "#VALUE!"],
  ["=KFOLD(10, 1/0, NA())", [], "#DIV/0!"],
  ["=KFOLD(10, 1, NA())", [], "#N/A"],
  ...["10, 1", "10, 11", "10.5, 2", "10, 2.5", "10, 2, -1", "10, 2, 4294967296", "1048577, 2"].map((spec): [string, SheetRows, string] => [
    `=KFOLD(${spec})`,
    [],
    "#NUM!",
  ]),
];

describe("POLYFEATURES', SPLINEFEATURES' and KFOLD's argument errors", () => {
  it("answers each refusal as the docs order them", () => {
    ERROR_CASES.forEach(([formula, rows, expected]) => assert.equal(firstCell(formula, rows), expected, formula));
  });
});

const withGap: SheetRows = [
  [1, 10],
  ["x", 99],
  [2, 30],
  [4, 20],
];

/** A row that is not all numbers answers blank, and the others answer as if it were not there. */
function expectRowLeftOut(name: string, settings: string, top: number, width: number): void {
  const answer = exactSpill(`=${name}(S!A1:B4, ${settings})`, withGap, withGap.length + top, width);
  const without = exactSpill(`=${name}(S!A1:B3, ${settings})`, data, data.length + top, width);
  assert.deepEqual(
    answer[top + 1],
    Array.from({ length: width }, () => ""),
    name,
  );
  assert.deepEqual([...answer.slice(0, top + 1), ...answer.slice(top + 2)], without, name);
}

describe("POLYFEATURES', SPLINEFEATURES' and KFOLD's reading of their arguments", () => {
  it("leaves a row out as PCA does, answering it blank and fitting without it", () => {
    expectRowLeftOut("POLYFEATURES", "2", 1, 6);
    expectRowLeftOut("SPLINEFEATURES", "3, 2", 0, 8);
  });

  it("reads a computed array's blank as 0, as PCA does", () => {
    assert.deepEqual(exactSpill("=POLYFEATURES(EXPAND({5},2,1,), 2)", [], 3, 3), [
      ["1", "x0", "x0^2"],
      [1, 5, 25],
      [1, 0, 0],
    ]);
  });
});

describe("POLYFEATURES' degree and flags", () => {
  it("cuts an interaction-only degree past the columns, as the extra degrees add no column", () => {
    const answer = exactSpill("=POLYFEATURES(S!A1:B3, 1000000000, TRUE)", data, 4, 4);
    assert.deepEqual(answer, exactSpill("=POLYFEATURES(S!A1:B3, 2, TRUE)", data, 4, 4));
  });

  it("takes include_bias TRUE and interaction_only FALSE when left out", () => {
    assert.deepEqual(exactSpill("=POLYFEATURES(S!A1:B3, 2)", data, 4, 6), exactSpill("=POLYFEATURES(S!A1:B3, 2, FALSE, TRUE)", data, 4, 6));
  });

  it("answers the widest degree a sheet holds, one column's 16383, with every name", () => {
    const answer = exactSpill(`=POLYFEATURES(1, ${MAX_TABLE_COLUMNS - 1})`, [], 2, MAX_TABLE_COLUMNS);
    const powers = Array.from({ length: MAX_TABLE_COLUMNS - 2 }, (_at, at) => `x0^${at + 2}`);
    assert.deepEqual(answer[0], ["1", "x0", ...powers]);
    assert.ok(answer[1]?.every((cell) => cell === 1));
  });
});

describe("KFOLD's seed", () => {
  it("reads a seed as SAMPLE does, truncated", () => {
    assert.deepEqual(exactSpill("=KFOLD(20, 4, 42.9)", [], 20, 1), exactSpill("=KFOLD(20, 4, 42)", [], 20, 1));
  });
});

// ------------------------------------------------------------------ generated properties

// A seed drawn from the clock, when none is given, is below this.
const SEED_RANGE = 1_000_000;
const baseSeed = Number(process.env["FEATURES_SEED"] ?? Date.now() % SEED_RANGE);
const TRIALS = 200;
const MOST_COLUMNS = 4;
const MOST_ROWS = 12;
const MOST_DEGREE = 5;
// Whole values below this in magnitude keep every product up to MOST_DEGREE exact.
const WHOLE_LIMIT = 50;
// A spline row's basis sums to 1, to within rounding of a few epsilons.
const UNITY_TOLERANCE = 1e-12;
const MOST_KNOTS = 10;
const MOST_FOLD_ROWS = 300;
const MAX_SEED = 2 ** 32 - 1;
const EVEN_CHANCE = 0.5;

const wholeBelow = (random: Random, limit: number): number => Math.floor(random() * limit);
const generatedTable = (random: Random, value: () => number): number[][] => {
  const [height, width] = [1 + wholeBelow(random, MOST_ROWS), 1 + wholeBelow(random, MOST_COLUMNS)];
  return Array.from({ length: height }, () => Array.from({ length: width }, value));
};

/** A named column's value: the product of each `x{i}^{power}` part, 1 for the bias. */
const namedProduct = (name: string, row: readonly number[]): number =>
  name === "1"
    ? 1
    : name.split(" ").reduce((product, part) => {
        const [feature = "", power = "1"] = part.slice(1).split("^");
        return product * (row[Number(feature)] ?? Number.NaN) ** Number(power);
      }, 1);

function checkPolynomialProducts(random: Random): void {
  const table = generatedTable(random, () => wholeBelow(random, 2 * WHOLE_LIMIT) - WHOLE_LIMIT);
  const options = { degree: wholeBelow(random, MOST_DEGREE + 1), interactionOnly: random() < EVEN_CHANCE, includeBias: true };
  const names = polynomialNames(table[0]?.length ?? 0, options);
  table.forEach((row) => {
    const label = `[${row.join(",")}] ${JSON.stringify(options)}`;
    assert.deepEqual(
      polynomialRow(row, options),
      names.map((name) => namedProduct(name, row)),
      label,
    );
    assert.equal(new Set(names).size, names.length, `${label}: names unique`);
  });
}

function checkPartitionOfUnity(random: Random): void {
  const table = generatedTable(random, () => (random() - EVEN_CHANCE) * 10 ** wholeBelow(random, MOST_COLUMNS));
  if (table.length < 2) return;
  const options = { knotCount: 2 + wholeBelow(random, MOST_KNOTS - 1), degree: wholeBelow(random, MOST_DEGREE) };
  const count = splineCount(options);
  splineRows(table, options).forEach((row, at) =>
    Array.from({ length: row.length / count }, (_block, block) => row.slice(block * count, (block + 1) * count)).forEach((basis) => {
      const label = `row ${at} of ${JSON.stringify(table)} ${JSON.stringify(options)}`;
      assert.ok(
        basis.every((value) => value >= 0),
        `${label}: no negative basis`,
      );
      assert.ok(Math.abs(basis.reduce((sum, value) => sum + value, 0) - 1) <= UNITY_TOLERANCE, `${label}: sums to 1`);
    }),
  );
}

function checkFoldSizes(random: Random): void {
  const rows = 2 + wholeBelow(random, MOST_FOLD_ROWS);
  const folds = 2 + wholeBelow(random, rows - 1);
  const seed = random() < EVEN_CHANCE ? undefined : wholeBelow(random, MAX_SEED + 1);
  const sizes = Array.from({ length: folds }, () => 0);
  foldNumbers(rows, folds, seed).forEach((fold) => {
    sizes[fold - 1] = (sizes[fold - 1] ?? 0) + 1;
  });
  const expected = Array.from({ length: folds }, (_fold, at) => Math.floor(rows / folds) + (at < rows % folds ? 1 : 0));
  assert.deepEqual(sizes, expected, `${rows} rows, ${folds} folds, seed ${seed}`);
}

describe(`generated inputs (seed ${baseSeed}; rerun with FEATURES_SEED=${baseSeed})`, () => {
  it("each polynomial column is the product its name gives", () => forTrials(baseSeed, TRIALS, checkPolynomialProducts));
  it("each varying column's splines are never negative and sum to 1", () => forTrials(baseSeed + 1, TRIALS, checkPartitionOfUnity));
  it("the folds are n // k rows, the first n % k one longer, shuffled or not", () => forTrials(baseSeed + 2, TRIALS, checkFoldSizes));
});
