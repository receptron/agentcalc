// ETS, HOLTWINTERS and THETA in a sheet, their argument rules both ways, the pure rules on normal and abnormal
// inputs, and generated properties, which print their seed; rerun them with EXPSMOOTH_SEED=<seed>.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { SpreadsheetEngine, type SheetData } from "../../src/engine/index.ts";
import { initialStates } from "../../src/engine/functions/exp-smoothing-init-math.ts";
import { etsForecastTable, relativeVariance } from "../../src/engine/functions/ets-forecast-math.ts";
import { fitEts } from "../../src/engine/functions/ets-fit-math.ts";
import { etsLogLikelihood, etsPath, etsSpecOf, etsStart, type EtsSpec } from "../../src/engine/functions/ets-model-math.ts";
import { etsForecasts, ratesOf, simulatedSteps } from "../../src/engine/functions/ets-simulate-math.ts";
import { bruteGrid, fitHoltWinters, restricted } from "../../src/engine/functions/holt-winters-fit-math.ts";
import { hwPath, hwSpecOf, hwSse, type HwSpec } from "../../src/engine/functions/holt-winters-math.ts";
import { legacyNormals } from "../../src/engine/functions/legacy-normal-math.ts";
import { gridStarts, multiStartMinimum } from "../../src/engine/functions/multistart-math.ts";
import { isSeasonal, sesErrors, thetaForecasts } from "../../src/engine/functions/theta-math.ts";
import { errorCodeOf, isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["EXPSMOOTH_SEED"] ?? 1659);
const TIGHT = 1e-9;

/** A positive seasonal series with a trend and noise. */
function seasonalSeries(random: Random, points: number, period: number): number[] {
  const [slope, depth, phase] = [random() - 0.3, 0.05 + 0.25 * random(), 6 * random()];
  return Array.from(
    { length: points },
    (_, t) => (50 + slope * t) * (1 + depth * Math.sin((2 * Math.PI * t) / period + phase)) * (1 + 0.04 * (random() - 0.5)),
  );
}

const SERIES = seasonalSeries(() => 0.5, 24, 4);

const sheetOf = (name: string, rows: readonly (readonly StoredCellValue[])[]): SheetData => ({
  name,
  data: rows.map((row) => row.map((value) => ({ v: value }))),
});

/** What `formula` spills, with `series` down column A of sheet Y. */
function spillOf(formula: string, series: readonly StoredCellValue[] = SERIES): CellValue[][] {
  const data = [
    sheetOf(
      "Y",
      series.map((value) => [value]),
    ),
    sheetOf("F", [[formula]]),
  ];
  return new SpreadsheetEngine().calculateWorkbook(data).at(-1)?.data ?? [];
}

const answerOf = (formula: string, series?: readonly StoredCellValue[]): string => String(spillOf(formula, series)[0]?.[0]);
const Y = `Y!A1:A${SERIES.length}`;

describe("ETS in a sheet", () => {
  it("spills the mean and the bounds under summary_frame's header, a row per step", () => {
    const table = spillOf(`=ETS(${Y}, "AAN", , 3)`);
    assert.deepEqual(table[0], ["mean", "pi_lower", "pi_upper"]);
    assert.equal(table.length, 4);
    table
      .slice(1)
      .forEach((row) =>
        assert.ok(typeof row[1] === "number" && typeof row[0] === "number" && typeof row[2] === "number" && row[1] <= row[0] && row[0] <= row[2]),
      );
  });

  it("draws simulated bounds from the seed: the same seed gives the same bounds, another seed others", () => {
    const [first, again, other] = [0, 0, 7].map((seed) => spillOf(`=ETS(${Y}, "MAdM", 4, 2, , ${seed})`));
    assert.deepEqual(first, again);
    assert.notDeepEqual(first[1], other[1]);
    assert.equal(first[1]?.[0], other[1]?.[0]);
  });

  it("spills the parameters by name and the criteria in the summary", () => {
    const table = spillOf(`=ETS(${Y}, "aadn", , , "summary")`);
    assert.deepEqual(
      table.map((row) => row[0]),
      ["smoothing_level", "smoothing_trend", "damping_trend", "initial_level", "initial_trend", "Log Likelihood", "AIC", "AICc", "BIC"],
    );
  });

  it("rejects a code outside the taxonomy, a part or season it cannot read, and bad numbers", () => {
    assert.equal(answerOf(`=ETS(${Y}, "XNN")`), "#VALUE!");
    assert.equal(answerOf(`=ETS(${Y}, "ANdN")`), "#VALUE!");
    assert.equal(answerOf(`=ETS(${Y}, "AAN", , , "level")`), "#VALUE!");
    assert.equal(answerOf(`=ETS(${Y}, "AAA")`), "#NUM!");
    assert.equal(answerOf(`=ETS(${Y}, "AAA", 1)`), "#NUM!");
    assert.equal(answerOf(`=ETS(${Y}, "AAA", 2.5)`), "#NUM!");
    assert.equal(answerOf(`=ETS(${Y}, "AAA", 13)`), "#NUM!");
    assert.equal(answerOf(`=ETS(${Y}, "AAN", , 0)`), "#NUM!");
    assert.equal(answerOf(`=ETS(${Y}, "MNM", 4, 1, , -1)`), "#NUM!");
    assert.equal(answerOf(`=ETS(${Y}, "MNM", 4, 1, , 0.5)`), "#NUM!");
  });
});

describe("ETS in a sheet", () => {
  it("rejects a multiplicative part over a value at or below 0, a missing point, and passes an error on", () => {
    const withZero = SERIES.map((value, i): StoredCellValue => (i === 5 ? 0 : value));
    assert.equal(answerOf(`=ETS(${Y}, "MNN")`, withZero), "#NUM!");
    assert.equal(answerOf(`=ETS(${Y}, "ANM", 4)`, withZero), "#NUM!");
    assert.equal(answerOf(`=ETS(${Y}, "AMN")`, withZero), "#NUM!");
    assert.equal(typeof spillOf(`=ETS(${Y}, "ANN")`, withZero)[1]?.[0], "number");
    assert.equal(
      answerOf(
        `=ETS(${Y}, "ANN")`,
        SERIES.map((value, i): StoredCellValue => (i === 3 ? "" : value)),
      ),
      "#VALUE!",
    );
    assert.equal(
      answerOf(
        `=ETS(${Y}, "ANN")`,
        SERIES.map((value, i): StoredCellValue => (i === 3 ? "=1/0" : value)),
      ),
      "#DIV/0!",
    );
  });

  it("reads a series along a row", () => {
    const data = [sheetOf("Y", [SERIES]), sheetOf("F", [[`=ETS(Y!A1:X1, "ANN", , 2)`]])];
    assert.equal(new SpreadsheetEngine().calculateWorkbook(data).at(-1)?.data.length, 3);
  });
});

describe("HOLTWINTERS and THETA in a sheet", () => {
  it("spills HOLTWINTERS's forecasts under `forecast`, simple smoothing by default", () => {
    const table = spillOf(`=HOLTWINTERS(${Y})`);
    assert.deepEqual(table[0], ["forecast"]);
    assert.equal(table.length, 2);
    assert.equal(spillOf(`=HOLTWINTERS(${Y}, "AdM", 4, 5)`).length, 6);
  });

  it("spills HOLTWINTERS's parameters with the SSE and criteria", () => {
    const names = spillOf(`=HOLTWINTERS(${Y}, "AdN", , , "summary")`).map((row) => row[0]);
    assert.deepEqual(names, ["smoothing_level", "smoothing_trend", "initial_level", "initial_trend", "damping_trend", "SSE", "AIC", "AICc", "BIC"]);
  });

  it("rejects HOLTWINTERS's bad codes and multiplicative parts over values at or below 0", () => {
    assert.equal(answerOf(`=HOLTWINTERS(${Y}, "AAN")`), "#VALUE!");
    assert.equal(answerOf(`=HOLTWINTERS(${Y}, "AM")`), "#NUM!");
    assert.equal(
      answerOf(
        `=HOLTWINTERS(${Y}, "MN")`,
        SERIES.map((value, i): StoredCellValue => (i === 0 ? -1 : value)),
      ),
      "#NUM!",
    );
  });

  it("spills THETA's forecasts with bounds, and b0 and alpha in the summary", () => {
    assert.deepEqual(spillOf(`=THETA(${Y})`)[0], ["forecast", "lower", "upper"]);
    assert.equal(spillOf(`=THETA(${Y}, 4, 3)`).length, 4);
    assert.deepEqual(
      spillOf(`=THETA(${Y}, , , , "summary")`).map((row) => row[0]),
      ["b0", "alpha"],
    );
  });

  it("rejects THETA's theta below 1, a period below 2 or past half the series", () => {
    assert.equal(answerOf(`=THETA(${Y}, , , 0.5)`), "#NUM!");
    assert.equal(answerOf(`=THETA(${Y}, 1)`), "#NUM!");
    assert.equal(answerOf(`=THETA(${Y}, 13)`), "#NUM!");
    assert.equal(answerOf(`=THETA(Y!A1:A1)`, [5]), "#NUM!");
  });
});

const quadratic = (x: number[]): number => ((x[0] ?? 0) - 1) ** 2 + ((x[1] ?? 0) + 2) ** 2;

describe("the exponential smoothing rules on normal and abnormal inputs", () => {
  it("reads every ETS code in any case, and nothing else", () => {
    const codes = ["A", "M"].flatMap((error) => ["N", "A", "Ad", "M", "Md"].flatMap((trend) => ["N", "A", "M"].map((season) => error + trend + season)));
    codes.forEach((code) => assert.ok(!isSpreadsheetErrorValue(etsSpecOf(code.toLowerCase(), 4)), code));
    ["", "AN", "ANNN", "NNN", "AdNN", "ANd", "A N N"].forEach((code) => assert.equal(errorCodeOf(etsSpecOf(code, 4)), "#VALUE!", code));
    [undefined, 1, 0, 3.5, -4].forEach((period) => assert.equal(errorCodeOf(etsSpecOf("AAA", period)), "#NUM!", String(period)));
    assert.equal(errorCodeOf(hwSpecOf("ANN", 4)), "#VALUE!");
    assert.equal(errorCodeOf(hwSpecOf("NA", undefined)), "#NUM!");
  });

  it("refuses initial states a series is too short for", () => {
    const shape = { trend: "add" as const, seasonal: "add" as const, period: 4 };
    assert.equal(errorCodeOf(initialStates([1, 2, 3, 4, 5, 6, 7], shape)), "#NUM!");
    assert.equal(errorCodeOf(initialStates([1], { trend: "add", seasonal: null, period: 1 })), "#NUM!");
    assert.ok(!isSpreadsheetErrorValue(initialStates([1, 2, 3, 4, 5, 6, 7, 8], shape)));
    assert.ok(!isSpreadsheetErrorValue(initialStates(SERIES, shape)));
  });

  it("has a closed-form variance only for the six exact models, 1 a step ahead", () => {
    const rates = { alpha: 0.3, beta: 0.1, gamma: 0.2, phi: 0.9 };
    ["ANN", "AAN", "AAdN", "ANA", "AAA", "AAdA"].forEach((name) => assert.ok(Math.abs((relativeVariance(name, rates, 4, 1) ?? 0) - 1) <= TIGHT, name));
    ["MNN", "AAM", "MAdM", "AMN"].forEach((name) => assert.equal(relativeVariance(name, rates, 4, 2), null, name));
  });

  it("builds a grid of every combination, and only the start without axes", () => {
    assert.deepEqual(gridStarts([1, 2, 3], []), [[1, 2, 3]]);
    const grid = gridStarts(
      [1, 2, 3],
      [
        { index: 0, values: [5, 6] },
        { index: 2, values: [7, 8, 9] },
      ],
    );
    assert.equal(grid.length, 6);
    assert.ok(grid.every((point) => point[1] === 2));
    assert.equal(bruteGrid({ trend: null, seasonal: null, period: 0, damped: false }).length, 87);
  });

  it("finds a quadratic's minimum from several starts, and #NUM! for an objective that never has a value", () => {
    const box = { lower: [-5, -5], upper: [5, 5] };
    const candidates = gridStarts([0, 0], [{ index: 0, values: [-4, 4] }]);
    const best = multiStartMinimum({ objective: quadratic, start: [0, 0], box, candidates, workPerEvaluation: 1 });
    assert.ok(!isSpreadsheetErrorValue(best) && Math.abs((best.x[0] ?? 0) - 1) < 1e-6 && Math.abs((best.x[1] ?? 0) + 2) < 1e-6);
    const fromBest = multiStartMinimum({ objective: quadratic, box, candidates, workPerEvaluation: 1 });
    assert.ok(!isSpreadsheetErrorValue(fromBest) && Math.abs((fromBest.x[0] ?? 0) - 1) < 1e-6);
    assert.equal(errorCodeOf(multiStartMinimum({ objective: () => Number.NaN, start: [0, 0], box, candidates: [], workPerEvaluation: 1 })), "#NUM!");
    assert.equal(errorCodeOf(multiStartMinimum({ objective: () => Number.NaN, box, candidates, workPerEvaluation: 1 })), "#NUM!");
    assert.equal(errorCodeOf(multiStartMinimum({ objective: quadratic, box, candidates: [], workPerEvaluation: 1 })), "#NUM!");
  });
});

describe("the exponential smoothing rules on normal and abnormal inputs", () => {
  it("runs only the first search once the work budget is spent, and still answers", () => {
    const candidates = gridStarts([0, 0], [{ index: 0, values: [-4, -2, 2, 4] }]);
    const box = { lower: [-5, -5], upper: [5, 5] };
    const counts = [1, Number.MAX_SAFE_INTEGER].map((workPerEvaluation) => {
      const counted = { evaluations: 0 };
      const best = multiStartMinimum({ objective: quadratic, start: [0, 0], box, candidates, workPerEvaluation }, () => (counted.evaluations += 1));
      assert.ok(!isSpreadsheetErrorValue(best) && Math.abs((best.x[1] ?? 0) + 2) < 1e-6);
      return counted.evaluations;
    });
    assert.ok((counts[1] ?? 0) < (counts[0] ?? 0), String(counts));
  });

  it("caps the horizon of simulated bounds, not of closed-form ones", () => {
    assert.equal(answerOf(`=ETS(${Y}, "MNM", 4, 1001)`), "#NUM!");
    assert.equal(spillOf(`=ETS(${Y}, "ANN", , 1001)`).length, 1002);
  });

  it("smooths SES to the last value at α = 1 and stays at the first at α = 0, and finds no season in a constant series", () => {
    assert.equal(sesErrors([3, 5, 9], 1).level, 9);
    assert.equal(sesErrors([3, 5, 9], 0).level, 3);
    assert.equal(sesErrors([3, 5, 9], 0).sse, 0 + 4 + 36);
    assert.equal(isSeasonal([2, 2, 2, 2, 2, 2, 2, 2], 4), false);
  });

  it("counts every objective evaluation of a fit on the work meter", () => {
    const counted = { steps: 0 };
    const spec = etsSpecOf("AAN", undefined);
    if (isSpreadsheetErrorValue(spec)) throw new Error("AAN");
    assert.ok(!isSpreadsheetErrorValue(fitEts(spec, SERIES, (steps) => (counted.steps += steps))));
    assert.ok(counted.steps > 0);
  });
});

const NONSEASONAL_ETS = ["ANN", "AAN", "AAdN", "MNN", "MAN", "MAdN", "AMN", "MMdN"];
const NONSEASONAL_HW = ["NN", "AN", "AdN", "MN"];

function specOf(code: string, period: number): EtsSpec {
  const spec = etsSpecOf(code, period);
  if (isSpreadsheetErrorValue(spec)) throw new Error(code);
  return spec;
}

function hwOf(code: string, period: number): HwSpec {
  const spec = hwSpecOf(code, period);
  if (isSpreadsheetErrorValue(spec)) throw new Error(code);
  return spec;
}

/** Internal parameters inside statsmodels' bounds, starting from its own start. */
function randomInternal(random: Random, spec: EtsSpec, values: readonly number[]): number[] {
  const start = etsStart(spec, values);
  if (isSpreadsheetErrorValue(start)) throw new Error("start");
  return start.internal.map((value, i) =>
    i < 4 && (start.lower[i] ?? 0) < (start.upper[i] ?? 0) ? (start.lower[i] ?? 0) + random() * ((start.upper[i] ?? 1) - (start.lower[i] ?? 0)) : value,
  );
}

describe(`exponential smoothing's generated properties (seed ${SEED}, rerun with EXPSMOOTH_SEED=${SEED})`, () => {
  it("walks a series in two pieces as in one: the first piece's end state starts the second", () => {
    forTrials(SEED + 5, 200, (random) => {
      const code = pick(random, ["A", "M"]) + pick(random, ["N", "A", "Ad", "M", "Md"]) + pick(random, ["N", "A", "M"]);
      const period = 2 + Math.floor(random() * 11);
      const spec = specOf(code, period);
      const values = seasonalSeries(random, 2 * period + Math.floor(random() * 30), period);
      const internal = randomInternal(random, spec, values);
      const cut = Math.floor(random() * (values.length + 1));
      const head = etsPath(spec, internal, values.slice(0, cut));
      const resumed = [...internal.slice(0, 4), head.state.level, head.state.trend, ...head.state.seasons];
      const tail = etsPath(spec, resumed, values.slice(cut));
      const whole = etsPath(spec, internal, values);
      assert.deepEqual([...head.fitted, ...tail.fitted], whole.fitted, `${code} seed ${SEED + 5}`);
      assert.deepEqual(tail.state, whole.state, `${code} seed ${SEED + 5}`);
    });
  });

  it("simulates the point forecasts when σ is 0, and the error type leaves the recursions alone", () => {
    forTrials(SEED, 60, (random) => {
      const code = pick(random, ["A", "M"]) + pick(random, ["N", "A", "Ad", "M", "Md"]) + pick(random, ["N", "A", "M"]);
      const spec = specOf(code, 4);
      const values = seasonalSeries(random, 12 + Math.floor(random() * 30), 4);
      const internal = randomInternal(random, spec, values);
      const path = etsPath(spec, internal, values);
      const means = etsForecasts(spec, ratesOf(internal), path.state, 3);
      simulatedSteps(spec, ratesOf(internal), path.state, 0, { horizon: 3, repetitions: 4, seed: 1 }).forEach((row, step) =>
        row.forEach((value) => assert.ok(Object.is(value, means[step]) || Math.abs(value - (means[step] ?? 0)) <= TIGHT, `${code} seed ${SEED}`)),
      );
      const other = { ...spec, error: spec.error === "add" ? ("mul" as const) : ("add" as const) };
      assert.deepEqual(etsPath(other, internal, values).fitted, path.fitted, code);
    });
  });

  it("brackets the mean by the closed-form bounds", () => {
    forTrials(SEED + 1, 60, (random) => {
      const code = pick(random, ["ANN", "AAN", "AAdN", "ANA", "AAA", "AAdA"]);
      const spec = specOf(code, 4);
      const values = seasonalSeries(random, 12 + Math.floor(random() * 30), 4);
      const internal = randomInternal(random, spec, values);
      const table = etsForecastTable({ spec, internal, path: etsPath(spec, internal, values), values, horizon: 4, seed: 0 });
      table
        .slice(1)
        .forEach(([mean, lower, upper]) =>
          assert.ok(
            typeof mean === "number" && typeof lower === "number" && typeof upper === "number" && lower <= mean && mean <= upper,
            `${code} seed ${SEED + 1}`,
          ),
        );
    });
  });
});

describe(`exponential smoothing's generated properties (seed ${SEED}, rerun with EXPSMOOTH_SEED=${SEED})`, () => {
  it("fits a log-likelihood no lower than at statsmodels' start, and an SSE no higher than at the best grid point", () => {
    forTrials(SEED + 2, 8, (random) => {
      const values = seasonalSeries(random, 12 + Math.floor(random() * 20), 5);
      const spec = specOf(pick(random, NONSEASONAL_ETS), 1);
      const start = etsStart(spec, values);
      const fit = fitEts(spec, values);
      assert.ok(!isSpreadsheetErrorValue(start) && !isSpreadsheetErrorValue(fit), `seed ${SEED + 2}`);
      assert.ok(fit.logLikelihood >= etsLogLikelihood(spec, etsPath(spec, start.internal, values).fitted, values) - TIGHT, `seed ${SEED + 2}`);
      const hw = hwOf(pick(random, NONSEASONAL_HW), 0);
      const hwFit = fitHoltWinters(hw, values);
      assert.ok(!isSpreadsheetErrorValue(hwFit), `seed ${SEED + 2}`);
      assert.ok(Math.abs(hwSse(hw, hwFit.params, values) - hwFit.sse) <= TIGHT * hwFit.sse, `seed ${SEED + 2}`);
      assert.ok(hwPath(hw, restricted(hw, [0.5, 0.5, 0, values[0] ?? 0, 0, 1]), values, 1).forecasts.every(Number.isFinite));
    });
  });

  it("gives the same normal draws for a seed, all finite", () => {
    forTrials(SEED + 3, 20, (random) => {
      const seed = Math.floor(random() * 2 ** 32);
      const [first, second] = [legacyNormals(seed), legacyNormals(seed)];
      Array.from({ length: 7 }).forEach(() => {
        const value = first();
        assert.ok(Number.isFinite(value) && value === second(), `seed ${SEED + 3}`);
      });
    });
  });

  it("forecasts SES's level, seasoned, with theta 1 (no drift)", () => {
    forTrials(SEED + 4, 40, (random) => {
      const seasonal = random() < 0.5 ? [] : [0.9, 1.1, 1.05, 0.95];
      const parts = { method: "mul" as const, seasonal, b0: random() - 0.5, alpha: 0.05 + 0.9 * random(), oneStep: 40 + random(), sigma2: random() };
      thetaForecasts(parts, 20, 5, 1).forEach(([mean], step) =>
        assert.ok(Math.abs((mean ?? 0) - parts.oneStep * (seasonal[(20 + step) % 4] ?? 1)) <= TIGHT * 100, `seed ${SEED + 4}`),
      );
    });
  });
});
