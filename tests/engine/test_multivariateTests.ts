// MVNORM.DIST, MVT.DIST, HOTELLING.TEST, BOXM.TEST and MAUCHLY.TEST: worked examples, refusals, and
// properties over generated data. Rerun a generated case with MULTIVARIATE_TESTS_SEED=<seed>.
//
// The examples, from scipy 1.18.1 and pingouin 0.7.0:
//   stats.multivariate_normal.pdf([1,2],[0,0],[[1,.5],[.5,1]]); stats.multivariate_t.pdf(…, df=4)
//   stats.multivariate_normal.cdf(…, abseps=1e-12, releps=0, maxpts=10**7); stats.multivariate_t.cdf(…, df=4, maxpts=10**7)
//   X=[[1,2],[2,3.5],[3,3],[4,6],[5,4.5],[6,7]]; Y=[[2,2],[3,3],[3.5,5],[5,5],[7,6],[6.5,8],[8,8.5]]
//   pg.multivariate_ttest(X); (X, Y); (X, Y[:6], paired=True); (X, [3,4])
//   pg.sphericity({"A":[2.2,3.1,4.3,4.1,7.2],"B":[1.1,2.5,4.1,5.2,6.4],"C":[8.2,4.5,3.4,6.2,7.2]})
//   pg.box_m(X stacked on Y, groups a and b)
// tests/engine/test_multivariateTestsReference.ts compares generated cases with scipy and pingouin.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalDensity } from "../../src/engine/functions/distribution-math.ts";
import { normalDensities, studentDensities } from "../../src/engine/functions/multivariate-density-math.ts";
import { compensatedSum, powerOfTwoScale } from "../../src/engine/functions/multivariate-sample-math.ts";
import {
  boxM,
  helmertContrasts,
  hotellingOneSample,
  hotellingPaired,
  hotellingTwoSample,
  mauchly,
} from "../../src/engine/functions/multivariate-tests-math.ts";
import { logGamma } from "../../src/engine/functions/special-functions.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { closeToPandas } from "./pandasReference.ts";
import { seededRandom, type Random } from "./seededRandom.ts";

const X = [
  [1, 2],
  [2, 3.5],
  [3, 3],
  [4, 6],
  [5, 4.5],
  [6, 7],
];
const Y = [
  [2, 2],
  [3, 3],
  [3.5, 5],
  [5, 5],
  [7, 6],
  [6.5, 8],
  [8, 8.5],
];
const SHEET: StoredCellValue[][] = Y.map((row, at) => [...(X[at] ?? ["", ""]), ...row, at < X.length ? "a" : "b"]);
const SPHERICAL: StoredCellValue[][] = [
  [2.2, 1.1, 8.2],
  [3.1, 2.5, 4.5],
  [4.3, 4.1, 3.4],
  [4.1, 5.2, 6.2],
  [7.2, 6.4, 7.2],
];

const assertValues = (table: readonly (readonly CellValue[])[], names: readonly string[], expected: readonly number[]): void => {
  assert.ok(
    table.every((row) => row.length === 2),
    "two columns",
  );
  assert.deepEqual(
    table.map((row) => row[0]),
    names,
  );
  expected.forEach((value, at) => {
    const cell = table[at]?.[1];
    assert.ok(typeof cell === "number" && closeToPandas(cell, value), `${names[at] ?? ""}: ${String(cell)} vs ${value}`);
  });
};
const HOTELLING_NAMES = ["T2", "F", "df1", "df2", "pvalue"];

describe("the multivariate functions in a sheet", () => {
  it("answers the densities", () => {
    const [[normal] = []] = spilledBeside("=MVNORM.DIST({1,2},{0,0},{1,0.5;0.5,1})", SHEET);
    assert.ok(typeof normal === "number" && closeToPandas(normal, 0.024871417406145693), String(normal));
    const [[student] = []] = spilledBeside("=MVT.DIST({1;2},{0;0},{1,0.5;0.5,1},4)", SHEET);
    assert.ok(typeof student === "number" && closeToPandas(student, 0.02297203730924134), String(student));
    assert.equal(spilledBeside("=MVNORM.DIST(A1:B6,{0,0},{1,0;0,1})", SHEET).length, X.length);
  });
  it("answers the distribution functions with cumulative TRUE, and the densities with FALSE", () => {
    const [[normal] = []] = spilledBeside("=MVNORM.DIST({1,2},{0,0},{1,0.5;0.5,1},TRUE)", SHEET);
    assert.ok(typeof normal === "number" && closeToPandas(normal, 0.8318608311308805), String(normal));
    const [[student] = []] = spilledBeside("=MVT.DIST({1;2},{0;0},{1,0.5;0.5,1},4,TRUE)", SHEET);
    assert.ok(typeof student === "number" && closeToPandas(student, 0.7902851785284006), String(student));
    assert.deepEqual(spilledBeside("=MVNORM.DIST({1,2},{0,0},{1,0.5;0.5,1},FALSE)", SHEET), spilledBeside("=MVNORM.DIST({1,2},{0,0},{1,0.5;0.5,1})", SHEET));
    assert.deepEqual(spilledBeside("=MVT.DIST({1,2},{0,0},{1,0.5;0.5,1},4,0)", SHEET), spilledBeside("=MVT.DIST({1,2},{0,0},{1,0.5;0.5,1},4)", SHEET));
    assert.equal(spilledBeside("=MVNORM.DIST(A1:B6,{0,0},{1,0;0,1},TRUE)", SHEET).length, X.length);
  });
  it("answers the four forms of Hotelling's test", () => {
    assertValues(spilledBeside("=HOTELLING.TEST(A1:B6)", SHEET), HOTELLING_NAMES, [32.11716937354989, 12.846867749419957, 2, 4, 0.01814639296102314]);
    assertValues(spilledBeside("=HOTELLING.TEST(A1:B6,C1:D7)", SHEET), HOTELLING_NAMES, [2.28740184837746, 1.0397281128988454, 2, 10, 0.38883296619518676]);
    assertValues(spilledBeside("=HOTELLING.TEST(A1:B6,C1:D6,TRUE)", SHEET), HOTELLING_NAMES, [21.07142857142857, 8.428571428571427, 2, 4, 0.03677988365547007]);
    assertValues(spilledBeside("=HOTELLING.TEST(A1:B6,{3,4})", SHEET), HOTELLING_NAMES, [0.5162412993039447, 0.20649651972157787, 2, 4, 0.8215868845788538]);
  });
  it("answers Mauchly's and Box's tests", () => {
    assertValues(
      spilledBeside("=MAUCHLY.TEST(A1:C5)", SPHERICAL),
      ["W", "chisq", "df", "pvalue"],
      [0.2103723667259012, 4.676628430794311, 2, 0.0964901628320963],
    );
    const stacked: StoredCellValue[][] = [...X.map((row) => [...row, "a"]), ...Y.map((row) => [...row, "b"])];
    assertValues(spilledBeside("=BOXM.TEST(A1:B13,C1:C13)", stacked), ["chisq", "df", "pvalue"], [0.25404450781578447, 3, 0.9684262901709035]);
    const headed: StoredCellValue[][] = [["u", "v", "g"], ...stacked];
    assert.deepEqual(spilledBeside("=BOXM.TEST(A1:B14,C1:C14,TRUE)", headed), spilledBeside("=BOXM.TEST(A1:B13,C1:C13)", stacked));
  });
});

describe("the multivariate functions at the edges", () => {
  it("refuses what does not fit", () => {
    const answers: [string, string][] = [
      ["=MVNORM.DIST({1,2},{0,0},{1,2;2,1})", "#NUM!"],
      ["=MVNORM.DIST({1,2},{0,0},{1,0.5;0.4,1})", "#VALUE!"],
      ["=MVNORM.DIST({1,2,3},{0,0},{1,0;0,1})", "#VALUE!"],
      ['=MVNORM.DIST({1,"a"},{0,0},{1,0;0,1})', "#VALUE!"],
      ["=MVT.DIST({1,2},{0,0},{1,0;0,1},0)", "#NUM!"],
      ["=MVNORM.DIST({1,2},{0,0},{1,2;2,1},TRUE)", "#NUM!"],
      ["=MVNORM.DIST({1,2},{0,0},{1,0.5;0.4,1},TRUE)", "#VALUE!"],
      ["=MVT.DIST({1,2},{0,0},{1,0;0,1},0,TRUE)", "#NUM!"],
      ['=MVNORM.DIST({1,2},{0,0},{1,0;0,1},"x")', "#VALUE!"],
      ["=MVNORM.DIST({1,2},{0,0},{1,0;0,1},NA())", "#N/A"],
      ["=MVNORM.DIST({1,#N/A},{0,0},{1,0;0,1},1/0)", "#N/A"],
      ['=MVT.DIST({1,2},{0,0},{1,0;0,1},"a",1/0)', "#VALUE!"],
      ['=MVNORM.DIST({1,"a"},{0,0},{1,0;0,1},NA())', "#N/A"],
      ['=MVT.DIST({1,"a"},{0,0},{1,0;0,1},4,NA())', "#N/A"],
      ["=HOTELLING.TEST(A1:B6,C1:C7)", "#N/A"],
      ["=HOTELLING.TEST(A1:B6,C1:D7,TRUE)", "#N/A"],
      ["=HOTELLING.TEST(A1:B2)", "#DIV/0!"],
      ["=MAUCHLY.TEST(A1:B6)", "#DIV/0!"],
      ["=BOXM.TEST(A1:B6,E1:E6)", "#DIV/0!"],
    ];
    answers.forEach(([formula, error]) => assert.deepEqual(spilledBeside(formula, SHEET), [[error]], formula));
  });
  it("passes on the first error cell and leaves out a row with a blank", () => {
    const failing: StoredCellValue[][] = [...SHEET.slice(0, 6), [1, "=NA()", 1, 1, "b"]];
    assert.deepEqual(spilledBeside("=HOTELLING.TEST(A1:B7)", failing), [["#N/A"]]);
    const blank: StoredCellValue[][] = [...SPHERICAL, [1, "", 3]];
    assert.deepEqual(spilledBeside("=MAUCHLY.TEST(A1:C6)", blank), spilledBeside("=MAUCHLY.TEST(A1:C5)", SPHERICAL));
  });
});

describe("the multivariate functions on hard numbers and argument order", () => {
  it("keeps a constant column singular, and T² and W the same at any scale or subject offset", () => {
    assert.equal(hotellingOneSample([[0.1], [0.1], [0.1]], [0]), NUM_ERROR);
    const base = hotellingOneSample([[1], [2], [3]], [0]);
    [1e200, 1e-200].forEach((scale) => {
      const scaledTest = hotellingOneSample([[scale], [2 * scale], [3 * scale]], [0]);
      assert.ok(!isSpreadsheetErrorValue(base) && !isSpreadsheetErrorValue(scaledTest) && scaledTest.t2 === base.t2, String(scale));
    });
    const rows = SPHERICAL.map((row) => row.filter((cell): cell is number => typeof cell === "number"));
    const plain = mauchly(rows);
    const offset = mauchly(rows.map((row, at) => row.map((value) => value + (at + 1) * 1e9)));
    assert.ok(
      !isSpreadsheetErrorValue(plain) && !isSpreadsheetErrorValue(offset) && Math.abs((offset.w ?? Number.NaN) - (plain.w ?? Number.NaN)) < 1e-6,
      "offset",
    );
  });
  it("refuses a covariance short of rank however rounding leaves it, and keeps the t density at large df", () => {
    const shortGroup = [
      [0, 0],
      [1, 1],
    ];
    assert.equal(boxM([shortGroup, X]), NUM_ERROR);
    assert.equal(mauchly(SPHERICAL.slice(0, 2).map((row) => row.filter((cell): cell is number => typeof cell === "number"))), NUM_ERROR);
    const flat = studentDensities(
      [[0, 0]],
      [0, 0],
      [
        [1, 0],
        [0, 1],
      ],
      1e17,
    );
    assert.ok(!isSpreadsheetErrorValue(flat) && closeToPandas(flat[0] ?? 0, 1 / (2 * Math.PI)), String(flat));
  });
  it("reads Y's form as written, pairs before reading X alone, and answers an error in a header row as MANOVA does", () => {
    const oneComplete: StoredCellValue[][] = [...SHEET.slice(0, 6), [1, 2, "", 3, "b"]];
    assert.deepEqual(spilledBeside("=HOTELLING.TEST(A1:B6,C6:D7)", oneComplete), [["#DIV/0!"]]);
    assert.deepEqual(spilledBeside("=HOTELLING.TEST(A1:B6,C7:D7)", [...SHEET.slice(0, 6), [1, 2, "", "", "b"]]), [["#N/A"]]);
    const textOppositeBlank: StoredCellValue[][] = [...SHEET.slice(0, 6), ["x", 1, "", 1, "b"]];
    const sixPairs = spilledBeside("=HOTELLING.TEST(A1:B6,C1:D6,TRUE)", SHEET);
    assert.ok(!sixPairs.flat().some((cell) => typeof cell === "string" && cell.startsWith("#")), JSON.stringify(sixPairs));
    assert.deepEqual(spilledBeside("=HOTELLING.TEST(A1:B7,C1:D7,TRUE)", textOppositeBlank), sixPairs);
    assert.deepEqual(spilledBeside("=HOTELLING.TEST(C1:D7,A1:B7,TRUE)", textOppositeBlank), spilledBeside("=HOTELLING.TEST(C1:D6,A1:B6,TRUE)", SHEET));
    const firstFirst: StoredCellValue[][] = [["=NA()"]];
    assert.deepEqual(spilledBeside("=HOTELLING.TEST(A1,1/0)", firstFirst), [["#N/A"]]);
    assert.deepEqual(spilledBeside("=BOXM.TEST(A1,1/0)", firstFirst), [["#N/A"]]);
    const stacked: StoredCellValue[][] = [["=NA()", "v", "=1/0"], ...X.map((row) => [...row, "a"]), ...Y.map((row) => [...row, "b"])];
    assert.deepEqual(spilledBeside("=BOXM.TEST(A1:B14,C1:C14,TRUE)", stacked), [["#N/A"]]);
    const block: StoredCellValue[][] = X.slice(0, 4).map((row, at) => [...row, at < 2 ? "a" : "b", "a"]);
    assert.deepEqual(spilledBeside("=BOXM.TEST(A1:B2,C1:D2)", block), [["#VALUE!"]]);
    const headed: StoredCellValue[][] = [["=NA()", "b", "c"], ...SPHERICAL];
    assert.deepEqual(spilledBeside("=MAUCHLY.TEST(A1:C6,TRUE)", headed), [["#N/A"]]);
    const titled: StoredCellValue[][] = [["a", "b", "c"], ...SPHERICAL];
    assert.deepEqual(spilledBeside("=MAUCHLY.TEST(A1:C6,TRUE)", titled), spilledBeside("=MAUCHLY.TEST(A1:C5)", SPHERICAL));
  });
});

describe("the multivariate functions at the limits of floating point", () => {
  it("refuses columns that only rounding keeps apart, and keeps a mean between representable numbers", () => {
    const twin = [
      [1, 1],
      [1, 1],
      [0, 0],
      [-2, -2],
    ];
    assert.equal(hotellingOneSample(twin, [0, 0]), NUM_ERROR);
    const near = hotellingOneSample([[2 ** 52], [2 ** 52 + 1]], [2 ** 52]);
    assert.ok(!isSpreadsheetErrorValue(near) && near.t2 === 1, String(isSpreadsheetErrorValue(near) ? near.code : near.t2));
    const paired = hotellingPaired([[Number.MAX_VALUE], [0]], [[-Number.MAX_VALUE], [0]]);
    assert.ok(!isSpreadsheetErrorValue(paired) && paired.t2 === 1, "paired");
    assert.equal(powerOfTwoScale([Number.MAX_VALUE]), 2 ** 1023);
  });
  it("gives W = 1 on a spherical design however large its common value", () => {
    const identity = [0, 1, 2].map((i) => [0, 1, 2].map((j) => (i === j ? 1 : 0) + 2 ** 52));
    const tests = [mauchly(identity.map((row) => row.map((value) => value - 2 ** 52))), mauchly(identity)];
    tests.forEach((test) =>
      assert.ok(
        !isSpreadsheetErrorValue(test) && (test.w ?? 0) <= 1 && test.chisq >= 0 && closeToPandas(test.w ?? 0, 1),
        String(isSpreadsheetErrorValue(test) ? test.code : test.w),
      ),
    );
  });
  it("keeps the t density at a huge df and a huge displacement", () => {
    const [[atHugeDf] = []] = spilledBeside("=MVT.DIST(0,0,1,1E308)", SHEET);
    assert.ok(typeof atHugeDf === "number" && closeToPandas(atHugeDf, normalDensity(0)), String(atHugeDf));
    const far = studentDensities([[1e160]], [0], [[1]], 0.5);
    const logExpected = logGamma(0.75) - logGamma(0.25) - 0.5 * Math.log(0.5 * Math.PI) - 0.75 * (Math.log(2) + 2 * Math.log(1e160));
    assert.ok(!isSpreadsheetErrorValue(far) && closeToPandas(Math.log(far[0] ?? 0), logExpected), String(far));
  });
  it("answers #DIV/0! for an X whose every row has a blank, beside a Y as wide", () => {
    const blankX: StoredCellValue[][] = SHEET.map((row) => ["", ...row.slice(1)]);
    assert.deepEqual(spilledBeside("=HOTELLING.TEST(A1:B7,C1:D7)", blankX), [["#DIV/0!"]]);
  });
});

describe("the multivariate functions where samples differ wildly in size or scale", () => {
  it("keeps Hotelling's spreads apart, and its F finite where it is", () => {
    const opposite = hotellingOneSample([[Number.MAX_VALUE], [-Number.MAX_VALUE], [0]], [0]);
    assert.ok(!isSpreadsheetErrorValue(opposite) && opposite.t2 === 0, "opposite");
    const lopsided = hotellingTwoSample([[1e17], [1e17], [1e17]], [[0], [1], [2]]);
    assert.ok(!isSpreadsheetErrorValue(lopsided) && Number.isFinite(lopsided.t2) && lopsided.t2 > 0, "lopsided");
    const far = hotellingOneSample([[0], [1], [2]], [7e153]);
    assert.ok(!isSpreadsheetErrorValue(far) && Number.isFinite(far.f) && far.f === far.t2, "F");
  });
  it("keeps Box's small group, Mauchly's small step, and a t density on a tiny shape", () => {
    const box = boxM([
      [[0], [1e-100], [3e-100]],
      [[0], [1e100], [2e100]],
    ]);
    assert.ok(!isSpreadsheetErrorValue(box) && Number.isFinite(box.chisq), "box");
    const step = mauchly([
      [0, 2 ** 52, 0],
      [0, 2 ** 52 + 1, 0],
      [0, 2 ** 52, 1 / 64],
    ]);
    assert.ok(!isSpreadsheetErrorValue(step), "mauchly");
    const tiny = studentDensities([[1e200]], [0], [[1e-250]], 0.1);
    assert.ok(!isSpreadsheetErrorValue(tiny) && (tiny[0] ?? 0) > 0, String(tiny));
  });
});

/** Enough draws that both of RANDBETWEEN(1, 2)'s answers turn up. */
const VOLATILE_TRIALS = 30;

/** Enough rows, and a step small enough beside 1, that adding in order rounds each square. */
const [PERMUTED_PAIRS, NARROW_STEP] = [65_536, 0.00003213];

/** Equal covariances give M = 0; summing many groups' log determinants leaves rounding of this order. */
const ROUNDING_CHISQ = 1e-4;

describe("the multivariate functions on dependent columns, error cells and many groups", () => {
  it("refuses a covariance whose columns are linearly dependent, as scipy does", () => {
    const dependent = [
      [8, 8, 0],
      [8, 9, 1],
      [0, 1, 1],
    ];
    assert.equal(normalDensities([[0, 0, 0]], [0, 0, 0], dependent), NUM_ERROR);
    const amplified = [
      [2, 2, 0],
      [2, 2 + 2 ** -28, 2 ** -14],
      [0, 2 ** -14, 1],
    ];
    assert.equal(normalDensities([[0, 0, 0]], [0, 0, 0], amplified), NUM_ERROR);
    const below = [
      [1, 0],
      [0, 1e-10],
    ];
    const above = [
      [1, 0],
      [0, 1e-9],
    ];
    assert.equal(normalDensities([[0, 0]], [0, 0], below), NUM_ERROR);
    assert.ok(!isSpreadsheetErrorValue(normalDensities([[0, 0]], [0, 0], above)), "above the cutoff");
  });
  it("does not refuse a sample for the offset of a column", () => {
    const cross = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
      [0, 0],
    ];
    const shifted = cross.map(([first = 0, second = 0]) => [first + 1e6, second]);
    const t2 = (test: ReturnType<typeof hotellingOneSample>): number => (isSpreadsheetErrorValue(test) ? Number.NaN : test.t2);
    assert.ok(closeToPandas(t2(hotellingOneSample(shifted, [1e6, 0])), t2(hotellingOneSample(cross, [0, 0]))), "hotelling");
    const box = boxM([cross, shifted]);
    assert.ok(!isSpreadsheetErrorValue(box) && box.chisq >= 0 && box.chisq < ROUNDING_CHISQ, String(isSpreadsheetErrorValue(box) ? box.code : box.chisq));
  });
  it("answers an error cell in any matrix before a text one", () => {
    assert.deepEqual(spilledBeside("=MVNORM.DIST(E1,F1,1)", [[0, 0, 0, 0, "x", "=NA()"]]), [["#N/A"]]);
    assert.deepEqual(spilledBeside("=MVT.DIST(E1,0,1,F1)", [[0, 0, 0, 0, "x", "=NA()"]]), [["#N/A"]]);
    assert.deepEqual(spilledBeside("=MVNORM.DIST(F1,1/0,1)", [[0, 0, 0, 0, "x", "=NA()"]]), [["#N/A"]]);
    assert.deepEqual(spilledBeside("=MVNORM.DIST(A1:F1048576,0,1)", [[0, 0, 0, 0, "x", "=NA()"]]), [["#N/A"]]);
  });
  it("answers #DIV/0! for more variables than observations, and Box's M over many groups", () => {
    const wide = [0, 1].map((row) => Array.from({ length: 4096 }, (_value, col) => row + col));
    assert.equal(hotellingOneSample(wide, wide[0] ?? []), DIV_ZERO_ERROR);
    const many = Array.from({ length: 200_000 }, (_group, at) => [[at], [at + 1]]);
    const box = boxM(many);
    assert.ok(!isSpreadsheetErrorValue(box) && box.chisq >= 0 && box.chisq < ROUNDING_CHISQ, String(isSpreadsheetErrorValue(box) ? box.code : box.chisq));
  });
});
describe("arguments read once", () => {
  it("reads a volatile Y once, so that its form and its numbers agree", () => {
    const answers = [1, 2].map((rows) => JSON.stringify(spilledBeside(`=HOTELLING.TEST(A1:A6,SEQUENCE(${rows}))`, SHEET)));
    const trials = Array.from({ length: VOLATILE_TRIALS }, () => JSON.stringify(spilledBeside("=HOTELLING.TEST(A1:A6,SEQUENCE(RANDBETWEEN(1,2)))", SHEET)));
    trials.forEach((answer) => assert.ok(answers.includes(answer), answer));
  });
});

describe("sums that the order of the rows does not round", () => {
  it("adds with compensation", () => {
    assert.equal(compensatedSum([1e16, 1, -1e16]), 1);
    assert.equal(compensatedSum([]), 0);
  });
  it("gives Box's M near 0 over many identical groups with nearly dependent columns", () => {
    const step = (1 - 2 ** -10) * 2 ** -15;
    const group = [
      [0, 0],
      [1, 1 + step],
      [-1, -1 - step],
      [1, 1 - step],
      [-1, -1 + step],
    ];
    const box = boxM(Array.from({ length: PERMUTED_PAIRS }, () => group));
    assert.ok(!isSpreadsheetErrorValue(box) && box.chisq < ROUNDING_CHISQ, String(isSpreadsheetErrorValue(box) ? box.code : box.chisq));
  });
  it("gives Box's M near 0 for identical samples of different sizes", () => {
    const block = [
      [1, 1],
      [-1, -1],
      [1, 1 - 2 ** -14],
      [-1, -1 + 2 ** -14],
    ];
    const sample = (repeats: number): number[][] => [[0, 0], ...Array.from({ length: repeats }, () => block).flat()];
    const box = boxM([sample(PERMUTED_PAIRS / 2), sample(PERMUTED_PAIRS)]);
    assert.ok(!isSpreadsheetErrorValue(box) && box.chisq < ROUNDING_CHISQ, String(isSpreadsheetErrorValue(box) ? box.code : box.chisq));
  });
});

describe("Box's pooled covariance at the limits of rounding", () => {
  it("gives Box's M near 0 for three identical groups", () => {
    const step = 2049 * 2 ** -24;
    const block = [
      ...Array.from({ length: 3 }, () => [
        [2, 2],
        [-2, -2],
      ]).flat(),
      [0, step],
      [0, -step],
      ...Array.from({ length: 8 }, () => [0, 0]),
    ];
    const group = [[0, 0], ...Array.from({ length: PERMUTED_PAIRS / 8 }, () => block).flat()];
    const box = boxM([group, group, group]);
    assert.ok(!isSpreadsheetErrorValue(box) && box.chisq < ROUNDING_CHISQ, String(isSpreadsheetErrorValue(box) ? box.code : box.chisq));
  });
  it("gives Box's M near 0 for one sample in two row orders", () => {
    const pairs = (rows: number[][]): number[][] => Array.from({ length: PERMUTED_PAIRS }, () => rows).flat();
    const [wide, narrow] = [
      pairs([
        [1, 1],
        [-1, -1],
      ]),
      pairs([
        [0, NARROW_STEP],
        [0, -NARROW_STEP],
      ]),
    ];
    const box = boxM([
      [[0, 0], ...wide, ...narrow],
      [[0, 0], ...narrow, ...wide],
    ]);
    assert.ok(!isSpreadsheetErrorValue(box) && box.chisq < ROUNDING_CHISQ, String(isSpreadsheetErrorValue(box) ? box.code : box.chisq));
  });
});

describe("Mauchly's rank rule", () => {
  it("keeps the second-order p-value at most 1 with many conditions and few subjects", () => {
    const conditions = 15;
    const unit = (at: number): number[] => Array.from({ length: conditions }, (_value, col) => (col === at ? (at === 0 ? 3 : 1) : 0));
    const rows = [...Array.from({ length: conditions }, (_row, at) => unit(at)), unit(-1), unit(-1)];
    const test = mauchly(rows);
    assert.ok(!isSpreadsheetErrorValue(test) && test.pvalue === 1, String(isSpreadsheetErrorValue(test) ? test.code : test.pvalue));
  });
  it("judges Mauchly's contrasts by a rule that no choice of contrasts or order of conditions changes", () => {
    const dependent = [
      [0, 0, 0, 0],
      [0, 3, 0, 1],
      [0, 0, 3, 1],
      [0, 1024, -1021, 1],
    ];
    assert.equal(mauchly(dependent), NUM_ERROR);
    const small = [
      [0, 0, 0],
      [0, 1e-6, 0],
      [0, -1e-6, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    const [forward, reversed] = [mauchly(small), mauchly(small.map((row) => row.toReversed()))];
    assert.equal(forward, NUM_ERROR);
    assert.equal(reversed, NUM_ERROR);
  });
});

const baseSeed = Number(process.env["MULTIVARIATE_TESTS_SEED"] ?? Date.now() % 1_000_000);
const ROUNDS = 100;

const sample = (random: Random, rows: number, columns: number): number[][] =>
  Array.from({ length: rows }, () => Array.from({ length: columns }, () => Math.round((random() * 10 - 5) * 100) / 100));

describe(`multivariate properties over generated data (seed ${baseSeed})`, () => {
  it("has orthonormal Helmert contrasts orthogonal to the constant", () => {
    [2, 3, 5, 8].forEach((k) => {
      const contrasts = helmertContrasts(k);
      const columns = (contrasts[0] ?? []).map((_c, j) => contrasts.map((row) => row[j] ?? 0));
      columns.forEach((left, i) => {
        assert.ok(Math.abs(left.reduce((sum, value) => sum + value, 0)) < 1e-12);
        columns.forEach((right, j) => assert.ok(Math.abs(left.reduce((sum, value, at) => sum + value * (right[at] ?? 0), 0) - (i === j ? 1 : 0)) < 1e-12));
      });
    });
  });
  it("matches a product of normal densities on a diagonal covariance, and t² for one variable", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const [point = [], scales = []] = sample(random, 2, 3);
      const spread = scales.map((value) => Math.abs(value) + 0.5);
      const covariance = spread.map((value, i) => spread.map((_other, j) => (i === j ? value * value : 0)));
      const densities = normalDensities([point], [0, 0, 0], covariance);
      const product = point.reduce((total, value, at) => total * (normalDensity(value / (spread[at] ?? 1)) / (spread[at] ?? 1)), 1);
      assert.ok(!isSpreadsheetErrorValue(densities) && closeToPandas(densities[0] ?? 0, product), `seed ${baseSeed}`);
      const column = sample(random, 8, 1);
      const values = column.flat();
      const mean = values.reduce((total, value) => total + value, 0) / values.length;
      const variance = values.reduce((total, value) => total + (value - mean) ** 2, 0) / (values.length - 1);
      const test = hotellingOneSample(column, [0]);
      assert.ok(!isSpreadsheetErrorValue(test) && closeToPandas(test.t2, (mean * mean * values.length) / variance), `seed ${baseSeed}`);
    });
  });
  it("answers Mauchly's test whatever the column order, and Box's whatever the group order", () => {
    const random = seededRandom(baseSeed);
    Array.from({ length: ROUNDS }).forEach(() => {
      const rows = sample(random, 12, 4);
      const [first, again] = [mauchly(rows), mauchly(rows.map((row) => row.toReversed()))];
      if (isSpreadsheetErrorValue(first) || isSpreadsheetErrorValue(again)) return assert.deepEqual(first, again, `seed ${baseSeed}`);
      assert.ok(closeToPandas(first.chisq, again.chisq) && first.pvalue >= 0 && first.pvalue <= 1, `seed ${baseSeed}`);
      const groups = [sample(random, 6, 2), sample(random, 9, 2), sample(random, 7, 2)];
      const [box, reordered] = [boxM(groups), boxM(groups.toReversed())];
      if (isSpreadsheetErrorValue(box) || isSpreadsheetErrorValue(reordered)) return assert.deepEqual(box, reordered, `seed ${baseSeed}`);
      assert.ok(closeToPandas(box.chisq, reordered.chisq), `seed ${baseSeed}`);
    });
  });
});
