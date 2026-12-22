// BLANDALTMAN, DEMING and PASSING.BABLOK: worked examples and refusals. Reference values are in
// test_methodComparisonReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expectAll, spilledBeside } from "./formulaAnswers.ts";
import { lowerConfidenceRank } from "../../src/engine/functions/method-comparison-math.ts";

const spilled = (formula: string): unknown[][] => spilledBeside(formula, [[0]]);
const near = (actual: unknown, expected: number, label: string): void => assert.ok(Math.abs(Number(actual) - expected) < 1e-12, `${label}: ${String(actual)}`);
const relativelyNear = (actual: unknown, expected: number, label: string): void =>
  assert.ok(Math.abs(Number(actual) / expected - 1) < 1e-12, `${label}: ${String(actual)} vs ${expected}`);

describe("BLANDALTMAN", () => {
  it("answers the bias and the limits 1.96 sd either side, under a header", () => {
    const rows = spilled("=BLANDALTMAN({3;5;7;9}, {2;5;6;10})");
    assert.deepEqual(rows[0], ["", "estimate", "lower", "upper"]);
    assert.deepEqual(
      rows.map((row) => row[0]),
      ["", "bias", "lower_limit", "upper_limit"],
    );
    const sd = Math.sqrt(2.75 / 3);
    near(rows[1]?.[1], 0.25, "bias");
    near(rows[2]?.[1], 0.25 - 1.96 * sd, "lower limit");
    near(rows[3]?.[1], 0.25 + 1.96 * sd, "upper limit");
  });

  it("keeps a bias or spread far below the values' size, and one whose square passes the largest number", () => {
    assert.equal(spilled("=BLANDALTMAN({1E16;1;-1E16}, {0;0;0})")[1]?.[1], 1 / 3);
    const tiny = spilled("=BLANDALTMAN({1E-200;2E-200}, {0;0})");
    near(Number(tiny[2]?.[1]) / 1e-200, 1.5 - 1.96 * Math.SQRT1_2 * 1, "tiny lower limit");
    const huge = spilled("=BLANDALTMAN({1E154;-1E154}, {0;0})");
    near(Number(huge[3]?.[1]) / 1e154, 1.96 * Math.SQRT2, "huge upper limit");
    assert.ok(huge.slice(1).every((row) => row.slice(1).every(Number.isFinite)));
    const edge = spilled("=BLANDALTMAN({0;1.5E308}, {0;0})");
    relativelyNear(edge[2]?.[1], (0.75 - (1.96 * 1.5) / Math.SQRT2) * 1e308, "a finite limit beside an overflowing one");
    assert.equal(edge[3]?.[1], "#NUM!");
    const wide = spilled("=BLANDALTMAN({-1E308;1E308}, {0;0}, 0.5)");
    relativelyNear(wide[2]?.[3], -(1.96 * Math.SQRT2 - Math.sqrt(3)) * 1e308, "inner bound of an overflowing limit");
    relativelyNear(wide[3]?.[2], (1.96 * Math.SQRT2 - Math.sqrt(3)) * 1e308, "inner bound of the other");
    relativelyNear(spilled("=BLANDALTMAN({1E200;-1E200;1E-150}, {0;0;0})")[1]?.[1], 1e-150 / 3, "a bias far below the spread");
    const least = spilled("=BLANDALTMAN({0;5E-324}, {0;0}, 1-2^-53)")[1];
    assert.ok(Number(least?.[3]) > 1e-308, `a spread of one subnormal step keeps its bounds: ${String(least?.[3])}`);
  });

  it("answers finite intervals for a confidence just below 1, and takes 0.95 when left out", () => {
    assert.ok(
      spilled("=BLANDALTMAN({1;2}, {0;0}, 1-2^-53)")
        .slice(1)
        .every((row) => row.slice(1).every(Number.isFinite)),
    );
    relativelyNear(spilled("=BLANDALTMAN({-1E20;1E20}, {0;0}, 1E-20)")[1]?.[3], Math.PI / 2, "1E20·tan(π·1E-20/2)");
    const pairs = "{3;5;7;9;4;8}, {2;5;6;10;5;7}";
    assert.deepEqual(spilled(`=BLANDALTMAN(${pairs})`), spilled(`=BLANDALTMAN(${pairs}, 0.95)`));
    assert.notDeepEqual(spilled(`=BLANDALTMAN(${pairs})`), spilled(`=BLANDALTMAN(${pairs}, 0.9)`));
  });
});

describe("DEMING", () => {
  it("fits the line through points on it exactly, whatever the ratio", () => {
    [1, 4].forEach((ratio) => {
      const rows = spilled(`=DEMING({1;2;3;4;5}, {3;5;7;9;11}, ${ratio})`);
      assert.deepEqual(rows[0], ["", "estimate", "se"]);
      near(rows[1]?.[1], 1, "intercept");
      near(rows[2]?.[1], 2, "slope");
      near(rows[2]?.[2], 0, "slope se");
    });
  });

  it("fits an exact line at any ratio or scale, and a slope far from 1", () => {
    ["=DEMING({1;2;3}, {1;2;3}, 1E20)", "=DEMING({1;2;3}, {1;2;3}, 1E-20)", "=DEMING({1E100;2E100;3E100}, {1E100;2E100;3E100})"].forEach((formula) =>
      assert.deepEqual(spilled(formula).slice(1), [
        ["intercept", 0, 0],
        ["slope", 1, 0],
      ]),
    );
    near(Number(spilled("=DEMING({1;2;3}, {1E-9;2E-9;3E-9})")[2]?.[1]) / 1e-9, 1, "small slope");
    assert.deepEqual(spilled("=DEMING({1E100;2E100;3E100}, {1E100;2E100;3E100}, 2)").slice(1), [
      ["intercept", 0, 0],
      ["slope", 1, 0],
    ]);
    assert.deepEqual(spilled("=DEMING({0;1;2}, {0;1E-200;2E-200}, 1E300)").slice(1), [
      ["intercept", 0, 0],
      ["slope", 1e-200, 0],
    ]);
  });

  it("keeps the variance difference and the cross term exactly", () => {
    assert.equal(spilled("=DEMING({-1;1;0;0;0}, {0;1E-20;-1;1;1E-9})")[2]?.[1], 80.01249804708519);
    assert.equal(spilled("=DEMING({3;6;12;21}, {7;9;13;19}, 0.3)")[2]?.[1], 2 / 3);
    relativelyNear(spilled("=DEMING({0;1;2}, {0;1E-200;3E-200}, 1E300)")[2]?.[1], 1.5e-200, "Sxy/Sxx at a large ratio");
    const subnormal = spilled("=DEMING({0;1E308;1.5E308}, {0;0;0.3})");
    relativelyNear(subnormal[2]?.[1], 0.3 / 1.75e308, "a subnormal slope past an overflowing denominator");
    relativelyNear(subnormal[1]?.[1], -0.3 / 7, "its intercept");
  });

  it("fits a falling line as the mirror of a rising one", () => {
    [
      ["{1;2;3;4;5}", "{1.5;1.8;3.6;3.9;5.4}", "1"],
      ["{0;1;2;3}", "{0;1;3;5}", "1E20"],
      ["{0;1;2;3}", "{0;1;3;5}", "1E-20"],
    ].forEach(([x, y, ratio]) => {
      const [rising, falling] = ["", "-"].map((sign) => spilled(`=DEMING(${x}, ${sign}${y}, ${ratio})`));
      [1, 2].forEach((row) => {
        relativelyNear(falling[row]?.[1], -Number(rising[row]?.[1]), `coefficient ${row} at ${ratio}`);
        relativelyNear(falling[row]?.[2], Number(rising[row]?.[2]), `se ${row} at ${ratio}`);
      });
    });
    relativelyNear(spilled("=DEMING({0;1;2}, -{0;1;3}, 1E20)")[2]?.[1], -1.5, "ordinary least squares at a large ratio");
    relativelyNear(spilled("=DEMING({0;1;2}, -{0;1;3}, 1E-20)")[2]?.[1], -14 / 9, "x on y at a small ratio");
  });
});

describe("DEMING's scale", () => {
  it("scales each left-out fit and its standard error on its own", () => {
    near(spilled("=DEMING({0;1;2}, {0;1;3} + 2^52)")[1]?.[2], 2 / 3, "an offset shared by the left-out intercepts cancels");
    near(spilled("=DEMING({0;1;5}, {0;4;16} + 2^54)")[1]?.[2], 2 / 3, "left-out intercepts kept apart before rounding");
    ["1", "100"].forEach((ratio) =>
      relativelyNear(spilled(`=DEMING({1;2;3}, {0;4;1E-20}, ${ratio})`)[1]?.[2], Math.sqrt(832 / 9), `left-out intercepts 12, 0, -4 at ${ratio}`),
    );
    relativelyNear(spilled("=DEMING({0;1;2}, {1;0;0} + {0;1;2} * 2^54)")[2]?.[2], Math.sqrt(1 / 3), "left-out slopes A, A - 1/2, A - 1");
    const offsetOnALine = spilled("=DEMING({1;4;7}, {1;0;0} + {0;2;4} * 2^120)");
    relativelyNear(offsetOnALine[1]?.[2], Math.sqrt(19 / 27), "left-out intercepts A, A + 7/6, A + 4/3");
    relativelyNear(offsetOnALine[2]?.[2], Math.sqrt(1 / 27), "left-out slopes B, B - 1/6, B - 1/3");
    relativelyNear(spilled("=DEMING({-1;0;1}, {0;-6E307;8E307})")[2]?.[2], Math.sqrt(4 / 3) * 1e308, "an se near the largest number");
    assert.deepEqual(spilled("=DEMING({3;6;12;21} * 2^300, {2;4;8;14} * 2^300)").slice(1), [
      ["intercept", 0, 0],
      ["slope", 2 / 3, 0],
    ]);
    relativelyNear(spilled("=DEMING({0;1;1E200}, {0;2;1E200})")[2]?.[2], 2 / 3, "slopes 1, 1, 2");
    assert.deepEqual(
      spilled("=DEMING({1;2;1E200}, {1;2;1E200})")
        .slice(1)
        .map((row) => row[2]),
      [0, 0],
    );
    [1e200, 1e-200].forEach((scale) => {
      const rows = spilled(`=DEMING({1;2;3}*${scale}, {1;1;2}*${scale})`);
      relativelyNear(rows[1]?.[2], Math.sqrt(13 / 9) * scale, `intercept se at ${scale}`);
      relativelyNear(rows[2]?.[2], Math.sqrt(1 / 3), `slope se at ${scale}`);
    });
  });

  it("refuses an exactly zero co-moment, and takes a horizontal deleted fit as slope 0", () => {
    expectAll([["=DEMING({1;2;5}, {8;1;6})", "#DIV/0!"]]);
    assert.deepEqual(
      spilled("=DEMING({1;1;2}, {1;2;3})")
        .slice(1)
        .map((row) => row[2]),
      ["#NUM!", "#NUM!"],
      "a vertical left-out fit",
    );
    const rows = spilled("=DEMING({1;2;3}, {1;1;2})");
    near(rows[2]?.[1], 2 / (Math.hypot(2, 4 / 3) + 4 / 3), "slope");
    near(rows[1]?.[2], Math.sqrt(13 / 9), "intercept se over fits (-1, 1), (0.5, 0.5), (1, 0)");
    near(rows[2]?.[2], Math.sqrt(1 / 3), "slope se");
  });

  it("takes ratio 1 when left out, and refuses past its pair limit", () => {
    const pairs = "{1;2;3;4;5}, {1.5;1.8;3.6;3.9;5.4}";
    assert.deepEqual(spilled(`=DEMING(${pairs})`), spilled(`=DEMING(${pairs}, 1)`));
    assert.notDeepEqual(spilled(`=DEMING(${pairs})`), spilled(`=DEMING(${pairs}, 2)`));
    expectAll([
      ["=DEMING(SEQUENCE(20000), SEQUENCE(20000) * 0 + 5)", "#DIV/0!"],
      ["=DEMING(SEQUENCE(20001), SEQUENCE(20001) * 0 + 5)", "#NUM!"],
    ]);
  });
});

describe("PASSING.BABLOK", () => {
  it("answers the median slope and intercept of points on a line", () => {
    const rows = spilled("=PASSING.BABLOK({1;2;3;4;5;6;7;8;9;10}, {3;5;7;9;11;13;15;17;19;21})");
    assert.deepEqual(rows[1]?.slice(0, 2), ["intercept", 1]);
    assert.deepEqual(rows[2]?.slice(0, 4), ["slope", 2, 2, 2]);
    assert.deepEqual(rows[0], ["", "estimate", "lower", "upper"]);
  });

  it("leaves out slopes of exactly -1, and refuses when nothing else is left", () => {
    assert.equal(spilled("=PASSING.BABLOK({1;2;3;4}, {1;3;2;4})")[2]?.[1], 1);
    expectAll([["=PASSING.BABLOK({1;2;3}, {3;2;1})", "#NUM!"]]);
  });

  it("orders the intercept's bounds for negative x, and keeps slopes whose steps overflow", () => {
    assert.deepEqual(spilled("=PASSING.BABLOK({-6;-5;-4;-3;-2;-1}, {1;2;4;6;7;8})")[1], ["intercept", 10, 8.5, 12]);
    assert.deepEqual(spilled("=PASSING.BABLOK({-4;-3;-2;-1;0;1}, {1;2;4;6;7;8})")[1], ["intercept", 7, 6.5, 8]);
    assert.deepEqual(spilled("=PASSING.BABLOK({-1;0;1;2;3;4}, {1;2;4;6;7;8})")[1], ["intercept", 2.5, 2, 3.5]);
    assert.equal(spilled("=PASSING.BABLOK({-1E308;0;1E308}, {-1E308;0;1E308})")[2]?.[1], 1);
    assert.equal(spilled("=PASSING.BABLOK({0;0.1;0.2;0.3}, {0;1E307;2E307;3E307})")[2]?.[1], 1e308);
    relativelyNear(spilled("=PASSING.BABLOK({1E308;1.1E308;1.2E308}, {1E308;1.2E308;1.4E308})")[1]?.[1], -1e308, "y − b·x past the largest product");
    assert.equal(spilled("=PASSING.BABLOK(2^52 + {1;5;9}, 3 * 2^52 + {4;16;28})")[1]?.[1], 1, "y = 3x + 1 near 2^52");
  });

  it("decides a slope that rounds to -1 by its exact steps", () => {
    assert.equal(spilled("=PASSING.BABLOK({0;1E17;-1}, {0;-1E17;-2})")[2]?.[1], 0.5);
    const nearMinusOne = (y: string): unknown[] | undefined => spilled(`=PASSING.BABLOK({0;1E17;-1;10;11;12;13;14}, {0;-1E17;${y};10;11;12;13;14})`)[2];
    assert.deepEqual(nearMinusOne("-2"), ["slope", 1, 1, 2]);
    assert.deepEqual(nearMinusOne("2"), ["slope", 1, 1, "#NUM!"]);
  });

  it("keeps the side of an intercept bound whose slope is missing, by the sign of x", () => {
    assert.deepEqual(spilled("=PASSING.BABLOK({-4;-3;-2;-1}, {1;4;2;6}, 0.8)")[1], ["intercept", 9.333333333333334, 4.25, "#NUM!"]);
    assert.deepEqual(spilled("=PASSING.BABLOK({4;3;2;1}, {-1;-4;-2;-6}, 0.8)")[1], ["intercept", -9.333333333333334, "#NUM!", -4.25]);
    ["{-2;-1;1;2;3}", "{-2;-1;1;3;2}"].forEach((y) =>
      assert.deepEqual(
        spilled(`=PASSING.BABLOK({-2;-1;1;2;2}, ${y})`)[1],
        ["intercept", 0, "#NUM!", "#NUM!"],
        `an infinite slope bound with x of both signs, ${y}`,
      ),
    );
  });

  it("rounds a confidence rank that lands on a half to even", () => {
    assert.equal(lowerConfidenceRank(21, 0), 10);
    assert.equal(lowerConfidenceRank(23, 0), 12);
    assert.deepEqual(spilled("=PASSING.BABLOK(SEQUENCE(7), SEQUENCE(7)^3, 1E-20)")[2], ["slope", 52, 49, 57]);
  });

  it("answers slope bounds for a confidence just below 1, takes 0.95 when left out, and refuses past its pair limit", () => {
    assert.deepEqual(spilled("=PASSING.BABLOK(SEQUENCE(40), SEQUENCE(40), 1-2^-53)")[2], ["slope", 1, 1, 1]);
    const pairs = "SEQUENCE(30), SEQUENCE(30) + MOD(SEQUENCE(30) * 7, 5)";
    assert.deepEqual(spilled(`=PASSING.BABLOK(${pairs})`), spilled(`=PASSING.BABLOK(${pairs}, 0.95)`));
    assert.notDeepEqual(spilled(`=PASSING.BABLOK(${pairs})`), spilled(`=PASSING.BABLOK(${pairs}, 0.9)`));
    expectAll([["=PASSING.BABLOK(SEQUENCE(1449), SEQUENCE(1449))", "#NUM!"]]);
    assert.equal(spilled("=PASSING.BABLOK(SEQUENCE(1448), SEQUENCE(1448))")[2]?.[1], 1);
  });
});

describe("method comparison arguments", () => {
  it("takes a row beside a column, and reads the first series, the second, their lengths, then the option", () => {
    assert.deepEqual(spilled("=BLANDALTMAN({3,5,7,9}, {2;5;6;10})"), spilled("=BLANDALTMAN({3;5;7;9}, {2;5;6;10})"));
    expectAll([
      ["=BLANDALTMAN(IF({1;0},{1;2},NA()), IF({0;1},{1;2},1/0))", "#N/A"],
      ["=BLANDALTMAN({1;2}, IF({0;1},{1;2},1/0), NA())", "#DIV/0!"],
      ["=BLANDALTMAN({1;2}, {1;2;3}, 2)", "#VALUE!"],
      ["=BLANDALTMAN({1;2;3}, {1;2;4}, NA())", "#N/A"],
      ["=DEMING({1;2}, {1;2;3}, 0)", "#VALUE!"],
    ]);
  });
});

describe("method comparison refusals", () => {
  it("refuses unequal lengths, a table, a bad option, too few points and no co-variation", () => {
    expectAll([
      ["=BLANDALTMAN({1;2;3}, {1;2})", "#VALUE!"],
      ["=BLANDALTMAN({1,2;3,4}, {1,2;3,4})", "#VALUE!"],
      ["=BLANDALTMAN({1;2;3}, {1;2;4}, 1)", "#NUM!"],
      ["=BLANDALTMAN(1, 2)", "#DIV/0!"],
      ["=DEMING({1;2;3}, {1;2;4}, 0)", "#NUM!"],
      ["=DEMING({1;2;3}, {1;2;4}, -1)", "#NUM!"],
      ["=DEMING({1;2}, {1;2})", "#DIV/0!"],
      ["=DEMING({1;2;3}, {5;5;5})", "#DIV/0!"],
      ["=PASSING.BABLOK({1;1}, {2;2})", "#NUM!"],
      ["=PASSING.BABLOK({1;2;3}, {1;2;3}, 1)", "#NUM!"],
      ['=PASSING.BABLOK({1;"a"}, {2;3})', "#VALUE!"],
    ]);
    assert.equal(spilledBeside("=PASSING.BABLOK({1;2}, A1:A2)", [["=NA()"], [3]])[0]?.[0], "#N/A");
  });
});
