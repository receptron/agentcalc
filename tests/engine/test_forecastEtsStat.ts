// FORECAST.ETS.STAT: the answers Excel recorded in formulon's oracle tests (libraz/formulon,
// Apache-2.0, tests/oracle/targets/mac-365-en_US/golden/{forecast_ets,argument_shapes_batch8}.golden.json,
// Excel 365 for Mac) that do not hang on Excel's unpublished fit, and the statistics' rules against
// the fit they read.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fitHoltWinters, oneStepForecasts, type EtsFit } from "../../src/engine/functions/forecast-ets-math.ts";
import { etsStatistic, type EtsStatisticInputs } from "../../src/engine/functions/forecast-ets-stat-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { expectAll, formulaValue, valueBelow } from "./formulaAnswers.ts";

const SEASONAL = "{10;12;14;11;12;14;16;13;14;16;18;15;16;18;20;17}, {1;2;3;4;5;6;7;8;9;10;11;12;13;14;15;16}";
const TRENDING = "{10.0;12.5;11.0;14.0;13.5;16.0;15.0;18.5;17.0;20.0;19.5;22.0}, {1.0;2.0;3.0;4.0;5.0;6.0;7.0;8.0;9.0;10.0;11.0;12.0}";

describe("answers Excel recorded", () => {
  it("the step, and a statistic_type outside 1 to 8", () =>
    expectAll([
      [`=FORECAST.ETS.STAT(${SEASONAL}, 8)`, 1],
      ["=FORECAST.ETS.STAT({1;2;3;4;5}, {1;2;3;4;5}, 0)", "#NUM!"],
      ["=FORECAST.ETS.STAT({1;2;3;4;5}, {1;2;3;4;5}, 9)", "#NUM!"],
      [`=FORECAST.ETS.STAT(${TRENDING}, 1E+300, 0)`, "#NUM!"],
    ]));
  it("a blank statistic_type is 0", () => assert.equal(valueBelow([[1], [""]], `=FORECAST.ETS.STAT(${TRENDING},A2,0)`), "#NUM!"));
});

const SERIES = [10, 12.5, 11, 14, 13.5, 16, 15, 18.5, 17, 20, 19.5, 22];

function inputsOf(values: readonly number[], period: number): EtsStatisticInputs {
  const fit = fitHoltWinters(values, period);
  assert.ok(!isSpreadsheetErrorValue(fit));
  return { fit, forecasts: oneStepForecasts(values, fit), values, step: 1 };
}

const numberOf = (value: number | { code: string }): number => (typeof value === "number" ? value : Number.NaN);

describe("the statistics of a fit", () => {
  const inputs = inputsOf(SERIES, 0);
  const fit: EtsFit = inputs.fit;
  it("1 to 3 are the smoothing parameters", () =>
    assert.deepEqual(
      [1, 2, 3].map((type) => etsStatistic(type, inputs)),
      [fit.smoothing.alpha, fit.smoothing.beta, fit.smoothing.gamma],
    ));
  it("RMSE is the root of the fit's mean squared one-step error", () =>
    assert.ok(Math.abs(numberOf(etsStatistic(7, inputs)) - Math.sqrt(fit.variance)) < 1e-12));
  it("MAE is at most RMSE, and MASE is MAE over the naive error", () => {
    const [mae, rmse, mase] = [6, 7, 4].map((type) => numberOf(etsStatistic(type, inputs)));
    const naive = SERIES.slice(1).reduce((total, value, index) => total + Math.abs(value - (SERIES[index] ?? 0)), 0) / (SERIES.length - 1);
    assert.ok(mae <= rmse);
    assert.ok(Math.abs(mase - mae / naive) < 1e-12);
  });
  it("SMAPE lies from 0 to 2", () => assert.ok(numberOf(etsStatistic(5, inputs)) >= 0 && numberOf(etsStatistic(5, inputs)) <= 2));
  it("one forecast for each value smoothed after the first two", () => assert.equal(inputs.forecasts.length, SERIES.length - 2));
  it("the type is read by its whole part", () => assert.equal(etsStatistic(8.9, { ...inputs, step: 7 }), 7));
});

describe("abnormal inputs", () => {
  const inputs = inputsOf(SERIES, 0);
  it("no statistic below 1 or past 8", () =>
    [0, 0.5, -1, 9, Number.NaN, Infinity].forEach((type) => assert.equal(String(etsStatistic(type, inputs)), "#NUM!", String(type))));
  it("MASE of a series that never changes is #DIV/0!", () => {
    const flat = inputsOf([5, 5, 5, 5, 5], 0);
    assert.equal(String(etsStatistic(4, flat)), "#DIV/0!");
    assert.equal(etsStatistic(6, flat), 0);
  });
  it("SMAPE counts a zero value forecast as zero as no error", () => assert.equal(etsStatistic(5, { ...inputs, forecasts: [{ actual: 0, predicted: 0 }] }), 0));
});

describe("through the engine", () => {
  it("errors of the series come first", () => {
    assert.equal(formulaValue("=FORECAST.ETS.STAT({1;2},{1;2;3},1)"), "#N/A");
    assert.equal(formulaValue("=FORECAST.ETS.STAT({1;2},{1;2;3},1/0)"), "#N/A");
  });
  it("then statistic_type's error, before a fit that fails", () => assert.equal(formulaValue("=FORECAST.ETS.STAT({1;2},{1;2},1/0)"), "#DIV/0!"));
  it("every argument left to right: statistic_type, seasonality, data_completion, aggregation", () =>
    expectAll([
      ["=FORECAST.ETS.STAT({1;2;3},{1;2;3},1/0,0,2)", "#DIV/0!"],
      ["=FORECAST.ETS.STAT({1;2;3},{1;2;3},1,-1,2)", "#NUM!"],
      ["=FORECAST.ETS.STAT({1;2;3},{1;2;3},1,NA(),2)", "#N/A"],
      ["=FORECAST.ETS.STAT({1;2;3},{1;2;3},1,0,NA(),9)", "#N/A"],
      ["=FORECAST.ETS.STAT({1;2;3},{1;2;3},1,0,1,NA())", "#N/A"],
    ]));
  it("the step of a timeline of twos", () => assert.equal(formulaValue("=FORECAST.ETS.STAT({1;3;2;4;5},{2;4;6;8;10},8,0)"), 2));
});
