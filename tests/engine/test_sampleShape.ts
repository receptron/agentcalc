// ECDF, LMOMENTS, BARNARD.TEST and BOSCHLOO.TEST: worked examples, the arguments and their refusals.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";

const column = (values: readonly StoredCellValue[]): StoredCellValue[][] => values.map((value) => [value]);
const ecdf = (values: readonly StoredCellValue[], rest = ""): CellValue[][] => spilledBeside(`=ECDF(A1:A${values.length}${rest})`, column(values));
const lmoments = (values: readonly StoredCellValue[], rest = ""): CellValue[][] => spilledBeside(`=LMOMENTS(A1:A${values.length}${rest})`, column(values));
const near = (actual: CellValue | undefined, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance;

describe("ECDF", () => {
  it("steps at each distinct value, with the DKW band about it", () => {
    const width = Math.sqrt(Math.log(2 / (1 - 0.95)) / 8);
    assert.deepEqual(ecdf([3, 1, 2, 2]), [
      ["x", "cdf", "lower", "upper"],
      [1, 0.25, 0, 0.25 + width],
      [2, 0.75, 0.75 - width, 1],
      [3, 1, 1 - width, 1],
    ]);
  });

  it("evaluates at given points in their order, skipping text in the sample", () => {
    const cells = spilledBeside("=ECDF(A1:A4,{2.5,0,9})", column([3, 1, "x", 2]));
    assert.deepEqual(
      cells.slice(1).map((row) => [row[0], row[1]]),
      [
        [2.5, 2 / 3],
        [0, 0],
        [9, 1],
      ],
    );
  });

  it("refuses a confidence outside (0, 1) and a sample with no number", () => {
    ["0", "1"].forEach((confidence) => assert.deepEqual(ecdf([1, 2], `,,${confidence}`), [["#NUM!"]], confidence));
    assert.deepEqual(ecdf(["a", "b"]), [["#DIV/0!"]]);
  });
});

describe("LMOMENTS", () => {
  it("answers l1, l2 and the ratios t3, t4", () => {
    const cells = lmoments([1, 2, 3, 4]);
    assert.deepEqual(
      cells.map((row) => row[0]),
      ["l1", "l2", "t3", "t4"],
    );
    assert.equal(cells[0]?.[1], 2.5);
    assert.ok(near(cells[1]?.[1], 5 / 6, 1e-15));
    assert.ok(near(cells[2]?.[1], 0, 1e-15));
  });

  it("answers the L-moments themselves when not standardized, and #DIV/0! past the sample's size", () => {
    assert.deepEqual(
      lmoments([1, 2, 3, 4], ",3,FALSE").map((row) => row[0]),
      ["l1", "l2", "l3"],
    );
    assert.deepEqual(lmoments([7], ",2"), [
      ["l1", 7],
      ["l2", "#DIV/0!"],
    ]);
  });
});

describe("LMOMENTS at the edges", () => {
  it("answers a constant decimal sample's higher L-moments as 0, and their ratios #DIV/0!", () => {
    assert.deepEqual(lmoments(Array.from({ length: 10 }, () => 0.1)), [
      ["l1", 0.1],
      ["l2", 0],
      ["t3", "#DIV/0!"],
      ["t4", "#DIV/0!"],
    ]);
  });

  it("keeps the higher L-moments of a shifted sample through order 20, and scales with the sample", () => {
    const higher = (values: readonly number[], rest: string): CellValue[][] => lmoments(values, rest).slice(1);
    [Array.from({ length: 20 }, (_, k) => k), Array.from({ length: 20 }, (_, k) => k * k * (k % 3))].forEach((sample) =>
      assert.deepEqual(
        higher(
          sample.map((x) => x + 1e6),
          ",20,FALSE",
        ),
        higher(sample, ",20,FALSE"),
      ),
    );
    const scaled = lmoments([1e307, 2e307, 3e307, 4e307], ",4,TRUE");
    lmoments([1, 2, 3, 4], ",4,TRUE").forEach(([name, moment], at) => {
      const expected = Number(moment) * (at < 2 ? 1e307 : 1);
      assert.ok(Math.abs(Number(scaled[at]?.[1]) - expected) <= 1e-12 * Math.max(Math.abs(expected), at < 2 ? 1e307 : 1), String(name));
    });
  });

  it("keeps a range of a few subnormal steps, and answers an L-moment past the largest number #NUM!", () => {
    const u = Number.MIN_VALUE;
    const tiny = lmoments([3 * u, 5 * u, 5 * u], ",3,TRUE");
    assert.deepEqual(tiny[1], ["l2", u]);
    assert.ok(near(tiny[2]?.[1], -1, 1e-12));
    const huge = lmoments([0, 0, 0, 0, 1e308, 1e308, 1e308, 1e308], ",8,FALSE");
    assert.deepEqual(huge[7], ["l8", "#NUM!"]);
    assert.deepEqual(lmoments([7], ",2").at(1), ["l2", "#DIV/0!"]);
  });

  it("refuses text for standardize, and ECDF text for x", () => {
    assert.deepEqual(lmoments([1, 2, 3], ',4,"yes"'), [["#VALUE!"]]);
    assert.deepEqual(ecdf([1, 2, 3], ',"x"'), [["#VALUE!"]]);
  });

  it("refuses an order count outside 1 to 20", () => {
    ["0", "21", "2.5"].forEach((orders) => assert.deepEqual(lmoments([1, 2, 3], `,${orders}`), [["#NUM!"]], orders));
  });
});

describe("BARNARD.TEST and BOSCHLOO.TEST", () => {
  it("answer scipy's documented examples", () => {
    assert.ok(near(formulaValue('=BARNARD.TEST({7,12;8,3},"less")'), 0.03407, 1e-5));
    assert.ok(near(formulaValue('=INDEX(BARNARD.TEST({7,12;8,3},"less",TRUE),1,2)'), -1.894, 1e-3));
    assert.ok(near(formulaValue('=BOSCHLOO.TEST({74,31;43,32},"greater")'), 0.0355, 1e-4));
    assert.ok(near(formulaValue('=INDEX(BOSCHLOO.TEST({74,31;43,32},"greater",TRUE),1,2)'), 0.0483, 1e-4));
  });

  it("keep a two-sided tail far below the smallest normal number: 2^-999 for a separated table", () => {
    const tail = 2 ** -999;
    ["BARNARD.TEST", "BOSCHLOO.TEST"].forEach((test) => {
      const pvalue = formulaValue(`=${test}({0,500;500,0})`);
      assert.ok(typeof pvalue === "number" && Math.abs(pvalue / tail - 1) < 1e-9, `${test}: ${String(pvalue)}`);
    });
  });

  it("answer a column of zeros as scipy: Barnard's p 1, Boschloo's #DIV/0!", () => {
    assert.equal(formulaValue("=BARNARD.TEST({0,3;0,4})"), 1);
    assert.equal(formulaValue("=BOSCHLOO.TEST({0,3;0,4})"), "#DIV/0!");
  });

  it("tell Barnard's statistic for a column of zeros from an infinite one", () => {
    assert.deepEqual(spilledBeside("=BARNARD.TEST({0,3;0,4},,TRUE)", [[""]]), [
      ["statistic", "#DIV/0!"],
      ["pvalue", 1],
    ]);
    const separated = spilledBeside('=BARNARD.TEST({0,3;4,0},"less",TRUE,FALSE)', [[""]]);
    assert.deepEqual(separated[0], ["statistic", "#NUM!"]);
    assert.ok(near(separated[1]?.[1], 0.008393, 1e-6));
  });

  it("answer 1 at once when the table of no success or of all successes is as extreme, up to the table limit", () => {
    ["BARNARD", "BOSCHLOO"].forEach((test) => {
      assert.equal(formulaValue(`=${test}.TEST({0,0;1,499999})`), 1, test);
      assert.equal(formulaValue(`=${test}.TEST({0,0;1,50000})`), 1, test);
    });
  });

  it("read the detail flag as the third argument, pooled given or not", () => {
    const [statistic, pvalue] = [-2.01893213, 0.03407672];
    const sum = (call: string): number => Number(formulaValue(`=SUM(${call})`));
    assert.ok(Math.abs(sum('BARNARD.TEST({7,12;8,3},"less",TRUE,FALSE)') - statistic - pvalue) < 1e-6);
    assert.ok(Math.abs(sum('BARNARD.TEST({7,12;8,3},"less",FALSE,FALSE)') - pvalue) < 1e-6);
    assert.ok(
      Math.abs(sum('BARNARD.TEST({7,12;8,3},"less",TRUE,TRUE)') - Number(formulaValue('=INDEX(BARNARD.TEST({7,12;8,3},"less",TRUE),1,2)')) - 0.03407) < 1e-4,
    );
  });

  it("refuse fractional counts, and text for detail or pooled", () => {
    ["BARNARD", "BOSCHLOO"].forEach((test) => {
      assert.equal(formulaValue(`=${test}.TEST({1.5,2;3,4})`), "#NUM!", test);
      assert.equal(formulaValue(`=${test}.TEST({1,2;3,4},"less","yes")`), "#VALUE!", test);
    });
    assert.equal(formulaValue('=BARNARD.TEST({1,2;3,4},"less",FALSE,"yes")'), "#VALUE!");
  });

  it("refuse a table past the size limit before a column of zeros, a table not 2×2 and an unknown alternative", () => {
    assert.equal(formulaValue("=BARNARD.TEST({1000,1000;1,1})"), "#NUM!");
    ["BARNARD", "BOSCHLOO"].forEach((test) => assert.equal(formulaValue(`=${test}.TEST({0,1000000;0,1})`), "#NUM!", test));
    assert.equal(formulaValue("=BOSCHLOO.TEST({1,2,3;4,5,6})"), "#N/A");
    assert.equal(formulaValue('=BARNARD.TEST({1,2;3,4},"up")'), "#VALUE!");
  });
});
