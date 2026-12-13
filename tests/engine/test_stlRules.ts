// STL's and MSTL's argument rules both ways, the pure rules on normal and abnormal inputs, and generated
// properties, which print their seed; rerun them with STL_SEED=<seed>.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { mstlDecompose, seasonsOf, transformed } from "../../src/engine/functions/mstl-math.ts";
import { columnsTable, defaultTrend, loessSmooth, movingAverage, robustWeights, stlConfig, stlOf } from "../../src/engine/functions/stl-math.ts";
import { SpreadsheetEngine } from "../../src/engine/index.ts";
import { errorCodeOf, isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["STL_SEED"] ?? 1656);
const TIGHT = 1e-9;

/** A trend, a season of `period` and noise. */
function seasonalSeries(random: Random, points: number, period: number): number[] {
  const [slope, depth, phase] = [random() - 0.5, 1 + 9 * random(), 6 * random()];
  return Array.from({ length: points }, (_, t) => 20 + slope * t + depth * Math.sin((2 * Math.PI * t) / period + phase) + random() - 0.5);
}

const SERIES = Array.from({ length: 36 }, (_, t) => 10 + 0.2 * t + 3 * Math.sin((2 * Math.PI * t) / 6) + ((t * 7) % 5) / 10);

function spillOf(formula: string, series: readonly StoredCellValue[] = SERIES): CellValue[][] {
  const data = [
    { name: "Y", data: series.map((value) => [{ v: value }]) },
    { name: "F", data: [[{ v: formula }]] },
  ];
  return new SpreadsheetEngine().calculateWorkbook(data).at(-1)?.data ?? [];
}

const answerOf = (formula: string, series?: readonly StoredCellValue[]): string => String(spillOf(formula, series)[0]?.[0]);
const Y = `Y!A1:A${SERIES.length}`;

describe("STL and MSTL in a sheet", () => {
  it("spill a header and a row per point", () => {
    const stl = spillOf(`=STL(${Y}, 6)`);
    assert.deepEqual(stl[0], ["trend", "seasonal", "resid", "weights"]);
    assert.equal(stl.length, SERIES.length + 1);
    const mstl = spillOf(`=MSTL(${Y}, {6, 3})`);
    assert.deepEqual(mstl[0], ["trend", "seasonal_3", "seasonal_6", "resid", "weights"]);
    assert.deepEqual(spillOf(`=MSTL(${Y}, {6, 30})`)[0], ["trend", "seasonal_6", "resid", "weights"]);
  });

  it("reads robust, the smoothers, the iterations, windows, iterate and lmbda", () => {
    assert.notDeepEqual(spillOf(`=STL(${Y}, 6, TRUE)`), spillOf(`=STL(${Y}, 6)`));
    assert.notDeepEqual(spillOf(`=STL(${Y}, 6, , 9)`), spillOf(`=STL(${Y}, 6)`));
    assert.deepEqual(spillOf(`=STL(${Y}, 6, FALSE, 7, ${defaultTrend(6, 7)}, 7, 5, 0)`), spillOf(`=STL(${Y}, 6)`));
    assert.deepEqual(spillOf(`=MSTL(${Y}, {3, 6}, {11, 15}, 2)`), spillOf(`=MSTL(${Y}, {6, 3})`));
    assert.notDeepEqual(spillOf(`=MSTL(${Y}, 6, , , "AUTO")`), spillOf(`=MSTL(${Y}, 6)`));
    assert.deepEqual(spillOf(`=MSTL(${Y}, 6, , , 0)`), spillOf(`=MSTL(${Y}, 6)`));
  });

  it("rejects periods, smoothers and iterations statsmodels refuses, and series too short", () => {
    ["1", "2.5", "-6", "19"].forEach((period) => assert.equal(answerOf(`=STL(${Y}, ${period})`), "#NUM!", period));
    ["8", "1", "3.5"].forEach((seasonal) => assert.equal(answerOf(`=STL(${Y}, 6, , ${seasonal})`), "#NUM!", seasonal));
    assert.equal(answerOf(`=STL(${Y}, 6, , , 5)`), "#NUM!");
    assert.equal(answerOf(`=STL(${Y}, 6, , , 10)`), "#NUM!");
    assert.equal(answerOf(`=STL(${Y}, 6, , , , 5)`), "#NUM!");
    assert.equal(answerOf(`=STL(${Y}, 6, , , , , 0)`), "#NUM!");
    assert.equal(answerOf(`=STL(${Y}, 6, , , , , , -1)`), "#NUM!");
    assert.equal(answerOf(`=MSTL(${Y}, {6, 3}, {11})`), "#NUM!");
    assert.equal(answerOf(`=MSTL(${Y}, 6, {8})`), "#NUM!");
    assert.equal(answerOf(`=MSTL(${Y}, {18, 40})`), "#NUM!");
    assert.equal(answerOf(`=MSTL(${Y}, {6, 3}, , 0)`), "#NUM!");
    assert.equal(answerOf(`=MSTL(${Y}, 6, , , "boxcox")`), "#VALUE!");
    assert.equal(
      answerOf(
        `=MSTL(${Y}, 6, , , 0.5)`,
        SERIES.map((value, i): StoredCellValue => (i === 4 ? -1 : value)),
      ),
      "#NUM!",
    );
  });
});

describe("STL and MSTL in a sheet", () => {
  it("rejects a blank or text point, and passes an error on", () => {
    assert.equal(
      answerOf(
        `=STL(${Y}, 6)`,
        SERIES.map((value, i): StoredCellValue => (i === 3 ? "" : value)),
      ),
      "#VALUE!",
    );
    assert.equal(
      answerOf(
        `=MSTL(${Y}, 6)`,
        SERIES.map((value, i): StoredCellValue => (i === 3 ? "x" : value)),
      ),
      "#VALUE!",
    );
    assert.equal(
      answerOf(
        `=STL(${Y}, 6)`,
        SERIES.map((value, i): StoredCellValue => (i === 3 ? "=1/0" : value)),
      ),
      "#DIV/0!",
    );
    assert.equal(answerOf(`=MSTL(${Y}, {6, "a"})`), "#VALUE!");
  });
});

describe("the STL rules on normal and abnormal inputs", () => {
  it("fills statsmodels' defaults and refuses the rest", () => {
    assert.deepEqual(stlConfig({ period: 12 }), { period: 12, seasonal: 7, trend: 23, lowPass: 13, innerIter: 5, outerIter: 0 });
    assert.deepEqual(stlConfig({ period: 7, robust: true }), { period: 7, seasonal: 7, trend: 15, lowPass: 9, innerIter: 2, outerIter: 15 });
    [{ period: Number.NaN }, { period: 12, seasonal: 5.5 }, { period: 12, trend: 11 }, { period: 12, lowPass: 12 }, { period: 4, innerIter: 1.5 }].forEach(
      (options) => assert.equal(errorCodeOf(stlConfig(options)), "#NUM!", JSON.stringify(options)),
    );
    assert.equal(errorCodeOf(stlOf([1, 2, 3, 4, 5], { period: 3 })), "#NUM!");
    assert.ok(!isSpreadsheetErrorValue(stlOf([1, 2, 3, 4, 5, 6], { period: 3 })));
  });

  it("keeps a constant through every smoother, and a single point as it is", () => {
    assert.deepEqual(movingAverage([2, 2, 2, 2], 3), [2, 2]);
    assert.deepEqual(movingAverage([1, 2, 3], 3), [2]);
    assert.ok(loessSmooth([5, 5, 5, 5, 5], 3, null).every((value) => Math.abs(value - 5) < TIGHT));
    assert.deepEqual(loessSmooth([7], 3, null), [7]);
    assert.deepEqual(loessSmooth([], 3, null), []);
    assert.deepEqual(loessSmooth([1, 2, 3], 3, [0, 0, 0]), [1, 2, 3]);
  });

  it("weighs a perfect fit fully and a far outlier not at all", () => {
    assert.deepEqual(robustWeights([1, 2, 3], [1, 2, 3]), [1, 1, 1]);
    const weights = robustWeights([0, 0, 0, 0, 100], [0.1, -0.1, 0.1, -0.1, 0]);
    assert.equal(weights[4], 0);
    assert.ok(weights.slice(0, 4).every((weight) => weight > 0.9));
  });

  it("sorts MSTL's seasons, defaults their windows and drops those at half the series or past it", () => {
    assert.deepEqual(seasonsOf({ periods: [30, 7] }, 100), [
      { period: 7, window: 11 },
      { period: 30, window: 15 },
    ]);
    assert.deepEqual(seasonsOf({ periods: [7, 7], windows: [13, 9] }, 100), [
      { period: 7, window: 9 },
      { period: 7, window: 13 },
    ]);
    assert.deepEqual(seasonsOf({ periods: [7, 50] }, 100), [{ period: 7, window: 11 }]);
    assert.equal(errorCodeOf(seasonsOf({ periods: [50] }, 100)), "#NUM!");
    assert.equal(errorCodeOf(seasonsOf({ periods: [] }, 100)), "#NUM!");
    assert.equal(errorCodeOf(seasonsOf({ periods: [7], windows: [] }, 100)), "#NUM!");
  });

  it("transforms by Box-Cox only for a lambda other than 0, and only positive values", () => {
    assert.deepEqual(transformed([1, 4], undefined), [1, 4]);
    assert.deepEqual(transformed([1, 4], 0), [1, 4]);
    assert.deepEqual(transformed([1, 4], 1), [0, 3]);
    assert.equal(errorCodeOf(transformed([1, 0], 0.5)), "#NUM!");
    assert.equal(errorCodeOf(transformed([2, 2, 2], "auto")), "#DIV/0!");
  });
});

describe("the STL rules on normal and abnormal inputs", () => {
  it("lays parts out under their names, and an empty series as the header alone", () => {
    assert.deepEqual(
      columnsTable(
        ["a", "b"],
        [
          [1, 2],
          [3, 4],
        ],
      ),
      [
        ["a", "b"],
        [1, 3],
        [2, 4],
      ],
    );
    assert.deepEqual(columnsTable(["a"], [[]]), [["a"]]);
  });
});

describe(`STL's generated properties (seed ${SEED}, rerun with STL_SEED=${SEED})`, () => {
  it("adds its parts back to the series, with weights in [0, 1] and all 1 when not robust", () => {
    forTrials(SEED, 60, (random) => {
      const period = 2 + Math.floor(random() * 12);
      const robust = random() < 0.5;
      const y = seasonalSeries(random, 2 * period + Math.floor(random() * 60), period);
      const parts = stlOf(y, { period, robust, seasonal: pick(random, [3, 7, 11, 13]) });
      assert.ok(!isSpreadsheetErrorValue(parts), `seed ${SEED}`);
      y.forEach((value, i) =>
        assert.ok(
          Math.abs((parts.trend[i] ?? 0) + (parts.seasonal[i] ?? 0) + (parts.resid[i] ?? 0) - value) <= TIGHT * Math.max(1, Math.abs(value)),
          `seed ${SEED}`,
        ),
      );
      assert.ok(
        parts.weights.every((weight) => weight >= 0 && weight <= 1 && (robust || weight === 1)),
        `seed ${SEED}`,
      );
    });
  });

  it("leaves no residual for an exact repeating season on a level", () => {
    forTrials(SEED + 1, 30, (random) => {
      const period = 2 + Math.floor(random() * 8);
      const pattern = Array.from({ length: period }, () => random() * 10);
      const centred = pattern.map((value) => value - pattern.reduce((sum, v) => sum + v, 0) / period);
      const y = Array.from({ length: 4 * period + Math.floor(random() * 20) }, (_, t) => 5 + (centred[t % period] ?? 0));
      const parts = stlOf(y, { period });
      assert.ok(!isSpreadsheetErrorValue(parts), `seed ${SEED + 1}`);
      assert.ok(
        parts.resid.every((value) => Math.abs(value) < 1e-6),
        `seed ${SEED + 1}`,
      );
    });
  });

  it("decomposes as STL with one period and its default window when MSTL has one period", () => {
    forTrials(SEED + 2, 20, (random) => {
      const period = 2 + Math.floor(random() * 10);
      const y = seasonalSeries(random, 2 * period + 1 + Math.floor(random() * 50), period);
      const single = mstlDecompose(y, { periods: [period], iterate: 1 + Math.floor(random() * 3) });
      const stl = stlOf(y, { period, seasonal: 11 });
      assert.ok(!isSpreadsheetErrorValue(single) && !isSpreadsheetErrorValue(stl), `seed ${SEED + 2}`);
      assert.deepEqual(single.trend, stl.trend, `seed ${SEED + 2}`);
      assert.deepEqual(single.seasonals[0], stl.seasonal, `seed ${SEED + 2}`);
    });
  });
});

/** SERIES with its fourth point written as text by `form`. */
const withTextPoint = (form: (value: number) => string): StoredCellValue[] => SERIES.map((value, i) => (i === 3 ? form(value) : value));

describe("STL and MSTL read a point of text that is a number as that number", () => {
  it("typed as text or answered as text by a formula, the spill is the number's", () => {
    [(value: number) => String(value), (value: number) => `="${value}"`].forEach((form) => {
      ["STL", "MSTL"].forEach((name) => assert.deepEqual(spillOf(`=${name}(${Y}, 6)`, withTextPoint(form)), spillOf(`=${name}(${Y}, 6)`), name));
    });
  });
});
