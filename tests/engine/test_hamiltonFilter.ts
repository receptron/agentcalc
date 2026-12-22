// HAMILTON.FILTER: worked examples and refusals. Reference values are in test_hamiltonFilterReference.ts.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { expectAll, spilledBeside } from "./formulaAnswers.ts";
import { fitsWorkLimit } from "../../src/engine/functions/hamilton-filter-math.ts";

describe("HAMILTON.FILTER", () => {
  it("leaves a straight line as all trend, no cycle", () => {
    const rows = spilledBeside("=HAMILTON.FILTER({1;2;3;4;5;6}, 1, 1)", [[0]]);
    assert.deepEqual(rows[0], ["trend", "cycle"]);
    assert.deepEqual(rows[1], ["#N/A", "#N/A"]);
    rows.slice(2).forEach((row, i) => {
      assert.ok(Math.abs(Number(row[0]) - (i + 2)) < 1e-12);
      assert.ok(Math.abs(Number(row[1])) < 1e-12);
    });
  });

  it("spills a header and one row per value, the fewest values 2p + h included", () => {
    const rows = spilledBeside("=HAMILTON.FILTER({1,2,3}, 1, 1)", [[0]]);
    assert.equal(rows.length, 4);
    assert.deepEqual(rows.slice(0, 2), [
      ["trend", "cycle"],
      ["#N/A", "#N/A"],
    ]);
    rows.slice(2).forEach((row, i) => {
      assert.ok(Math.abs(Number(row[0]) - (i + 2)) < 1e-12);
      assert.ok(Math.abs(Number(row[1])) < 1e-12);
    });
  });

  it("refuses a fit past its work limit", () => {
    assert.equal(fitsWorkLimit(499, 1, 99), true);
    assert.equal(fitsWorkLimit(500, 1, 99), false);
    expectAll([["=HAMILTON.FILTER(SEQUENCE(40001), 1, 20000)", "#NUM!"]]);
  });

  it("uses h 8 and p 4 by default", () => {
    const values = Array.from({ length: 20 }, (_, i) => `${(i * 7) % 5}`).join(";");
    assert.deepEqual(spilledBeside(`=HAMILTON.FILTER({${values}})`, [[0]]), spilledBeside(`=HAMILTON.FILTER({${values}}, 8, 4)`, [[0]]));
  });

  it("refuses too few values, a count that is not whole or below 1, and text", () => {
    expectAll([
      ["=HAMILTON.FILTER({1;2;3;4;5;6;7;8;9;10;11;12;13;14;15})", "#NUM!"],
      ["=HAMILTON.FILTER({1;2;3;4}, 1.5, 1)", "#NUM!"],
      ["=HAMILTON.FILTER({1;2;3;4}, 1, 0)", "#NUM!"],
      ['=HAMILTON.FILTER({1;"a";3;4}, 1, 1)', "#VALUE!"],
    ]);
  });
});

describe("HAMILTON.FILTER near the largest number", () => {
  it("keeps a fitted mean of the largest number finite, over many values too", () => {
    [
      { zeros: 10, horizon: 10, lags: 1 },
      { zeros: 649, horizon: 649, lags: 1 },
      { zeros: 0, horizon: 1, lags: 1, count: 650 },
    ].forEach(({ zeros, horizon, lags, count = zeros }) => {
      const values = [...Array.from({ length: zeros }, () => 0), ...Array.from({ length: count }, () => Number.MAX_VALUE)];
      const rows = spilledBeside(`=HAMILTON.FILTER({${values.join(";")}}, ${horizon}, ${lags})`, [[0]]).slice(horizon + lags);
      assert.equal(rows.length, values.length - horizon - lags + 1);
      rows.forEach(([trend, cycle]) => {
        assert.ok(Math.abs(Number(trend) - Number.MAX_VALUE) <= Number.MAX_VALUE * 2 ** -40, String(trend));
        assert.ok(Math.abs(Number(cycle)) <= Number.MAX_VALUE * 2 ** -40, String(cycle));
      });
    });
  });

  it("keeps an exact fit at the largest number finite when the lags are not orthogonal to the constant", () => {
    const alternating = Array.from({ length: 649 }, (_, at) => (at % 2 === 0 ? 1 : 0.9));
    [
      [...alternating, ...alternating.map(() => Number.MAX_VALUE)],
      [...alternating, ...alternating.map((value) => value * Number.MAX_VALUE)],
    ].forEach((values) => {
      const rows = spilledBeside(`=HAMILTON.FILTER({${values.join(";")}}, 649, 1)`, [[0]]).slice(650);
      assert.equal(rows.length, 649);
      rows.forEach(([trend, cycle]) => {
        assert.equal(typeof trend, "number");
        assert.ok(Math.abs(Number(cycle)) <= Number.MAX_VALUE * 2 ** -40, String(cycle));
      });
    });
  });

  it("keeps a small target's cycle beside a large one", () => {
    const last = spilledBeside("=HAMILTON.FILTER({1e200;0;1e308;1e-20}, 2, 1)", [[0]])[4] ?? [];
    assert.deepEqual(last, [0, 1e-20]);
  });

  it("keeps a finite cycle whose fitted value is past the largest number", () => {
    const half = Number.MAX_VALUE / 2;
    const middle = spilledBeside(`=HAMILTON.FILTER({3;4;5;${-half};${Number.MAX_VALUE};${-half}}, 3, 1)`, [[0]])[5] ?? [];
    assert.ok(Math.abs(Number(middle[1]) - Number.MAX_VALUE) <= Number.MAX_VALUE * 2 ** -40, String(middle[1]));
    const big = 1.6e308;
    const last = spilledBeside(`=HAMILTON.FILTER({0;1;2;0;${big};${big}}, 3, 1)`, [[0]])[6] ?? [];
    assert.equal(last[0], "#NUM!");
    assert.ok(Math.abs(Number(last[1]) + big / 6) <= big * 2 ** -40, String(last[1]));
  });
});
