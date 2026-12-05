// FORECAST.ETS.STAT: the answers Excel recorded in formulon's oracle tests (libraz/formulon,
// Apache-2.0, tests/oracle/targets/mac-365-en_US/golden/{forecast_ets,argument_shapes_batch8}.golden.json,
// Excel 365 for Mac), and the statistics' rules against the fit they read.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fitHoltWintersExcel, type HoltWintersFit } from "../../src/engine/functions/etsHoltWinters.ts";
import { etsStatistic } from "../../src/engine/functions/forecast-ets-stat-math.ts";
import { expectAll, formulaValue, valueBelow } from "./formulaAnswers.ts";

const SEASONAL = "{10;12;14;11;12;14;16;13;14;16;18;15;16;18;20;17}, {1;2;3;4;5;6;7;8;9;10;11;12;13;14;15;16}";
const TRENDING = "{10.0;12.5;11.0;14.0;13.5;16.0;15.0;18.5;17.0;20.0;19.5;22.0}, {1.0;2.0;3.0;4.0;5.0;6.0;7.0;8.0;9.0;10.0;11.0;12.0}";

describe("answers Excel recorded", () => {
  it("the step, and a statistic_type outside 1 to 8", () =>
    expectAll([
      [`=FORECAST.ETS.STAT(${SEASONAL}, 8)`, 1],
      [`=FORECAST.ETS.STAT(${SEASONAL}, 1)`, 0.751],
      [`=FORECAST.ETS.STAT(${SEASONAL}, 4)`, 0],
      [`=FORECAST.ETS.STAT(${SEASONAL}, 7)`, 0],
      ["=FORECAST.ETS.STAT({1;2;3;4;5}, {1;2;3;4;5}, 0)", "#NUM!"],
      ["=FORECAST.ETS.STAT({1;2;3;4;5}, {1;2;3;4;5}, 9)", "#NUM!"],
      [`=FORECAST.ETS.STAT(${TRENDING}, 1E+300, 0)`, "#NUM!"],
    ]));
  it("a blank statistic_type is 0", () => assert.equal(valueBelow([[1], [""]], `=FORECAST.ETS.STAT(${TRENDING},A2,0)`), "#NUM!"));
});

const SERIES = [10, 12.5, 11, 14, 13.5, 16, 15, 18.5, 17, 20, 19.5, 22];

function fitOf(values: readonly number[], season: number): HoltWintersFit {
  const fit = fitHoltWintersExcel(values, season);
  assert.ok(fit !== null);
  return fit;
}

describe("the statistics of a fit", () => {
  const fit = fitOf(SERIES, 1);
  it("1 to 7 are the fit's parameters and holdout errors, 8 the step", () =>
    assert.deepEqual(
      [1, 2, 3, 4, 5, 6, 7, 8].map((type) => etsStatistic(type, fit, 7)),
      [fit.alpha, fit.beta, fit.gamma, fit.mase, fit.smape, fit.mae, fit.rmse, 7],
    ));
  it("MAE is at most RMSE, and SMAPE lies from 0 to 2", () => {
    assert.ok(fit.mae <= fit.rmse);
    assert.ok(fit.smape >= 0 && fit.smape <= 2);
  });
  it("the type is read by its whole part", () => assert.equal(etsStatistic(8.9, fit, 7), 7));
});

describe("abnormal inputs", () => {
  const fit = fitOf(SERIES, 1);
  it("no statistic below 1 or past 8", () =>
    [0, 0.5, -1, 9, Number.NaN, Infinity].forEach((type) => assert.equal(String(etsStatistic(type, fit, 1)), "#NUM!", String(type))));
  it("a series that never changes has no error and a MASE of 0", () => {
    const flat = fitOf([5, 5, 5, 5, 5], 1);
    assert.deepEqual(
      [4, 5, 6, 7].map((type) => etsStatistic(type, flat, 1)),
      [0, 0, 0, 0],
    );
  });
  it("a non-finite statistic is #NUM!", () => assert.equal(String(etsStatistic(7, { ...fit, rmse: Number.NaN }, 1)), "#NUM!"));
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
