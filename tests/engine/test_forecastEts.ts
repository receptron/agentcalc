// FORECAST.ETS, FORECAST.ETS.CONFINT and FORECAST.ETS.SEASONALITY: the answers Mac Excel 365 recorded in formulon's
// oracle (tests/engine/fixtures/forecast-ets-excel.json), the fit's candidate tables and state, where a target falls
// on the grid, and the argument rules through the engine.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SpreadsheetEngine, type CellValue } from "../../src/engine/index.ts";
import { detectedSeasonality } from "../../src/engine/functions/forecast-ets-math.ts";
import { fitHoltWintersExcel, forecastSteps, varianceAtStep, type HoltWintersFit } from "../../src/engine/functions/etsHoltWinters.ts";
import { forecastAtTarget, intervalAtTarget, MAX_HORIZON_STEPS, seasonLength, targetPosition } from "../../src/engine/functions/forecast-ets-target.ts";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import { lagProducts } from "../../src/engine/functions/fft-math.ts";

const RELATIVE_TOLERANCE = 1e-9;

interface RecordedCase {
  id: string;
  formula: string;
  expected: number | string;
}

const isRecordedCase = (value: unknown): value is RecordedCase => typeof value === "object" && value !== null && "formula" in value && "expected" in value;
const recorded: unknown = JSON.parse(readFileSync(new URL("./fixtures/forecast-ets-excel.json", import.meta.url), "utf8"));
const RECORDED: RecordedCase[] =
  typeof recorded === "object" && recorded !== null && "cases" in recorded && Array.isArray(recorded.cases) ? recorded.cases.filter(isRecordedCase) : [];

const close = (actual: number, expected: number, label: string): void => {
  const error = Math.abs(actual - expected) / Math.max(Math.abs(expected), 1);
  assert.ok(error <= RELATIVE_TOLERANCE, `${label}: ${actual} vs ${expected}`);
};

const answerOf = (formula: string): CellValue => {
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data: [[{ v: formula }]] }]);
  return sheet?.data[0]?.[0] ?? "";
};

describe("against the answers Excel recorded (formulon's oracle)", () => {
  it("has the recorded cases", () => assert.ok(RECORDED.length > 0));
  RECORDED.forEach(({ id, formula, expected }) => {
    it(id, () => {
      const answer = answerOf(formula);
      if (typeof expected === "string") assert.equal(answer, expected, formula);
      else close(Number(answer), expected, formula);
    });
  });
});

/** A deterministic stream in [0, 1). */
function stream(seed: number): () => number {
  const state = { value: seed };
  return () => {
    state.value = (state.value * 1103515245 + 12345) % 2147483648;
    return state.value / 2147483648;
  };
}

// Every α, β and γ Excel's candidate tables hold.
const ALPHAS = new Set([0.751, 0.501, 0.251, 0.126, 0.998, 0.5, 0.833333, 0.166667, 0.9, 0.002, 0.666667, 0.333333, 0.75, 0.25, 0.1]);
const BETAS = new Set([0.001, 0.099, 0.125, 0.249, 0.25, 0.499, 0.5, 0.749, 0.75, 0.899, 0.0833333, 0.166667]);
const GAMMAS = new Set([0.001, 0.0833333, 0.099, 0.125, 0.166667, 0.249, 0.25, 0.499, 0.5, 0.749, 0.75, 0.899, Number.EPSILON]);

/** Random series: a level, a trend, a jump, a season of `season` points and noise. */
function generatedSeries(next: () => number, count: number): { values: number[]; season: number }[] {
  return Array.from({ length: count }, (_, index) => {
    const season = [1, 2, 3, 4, 7, 12][index % 6] ?? 1;
    const length = 2 + Math.floor(next() * 40);
    const [level, slope, jump, amplitude] = [next() * 100 - 50, next() * 4 - 2, next() * 30, next() * 20];
    const values = Array.from(
      { length },
      (_value, t) => level + slope * t + (t > length / 2 ? jump : 0) + (season > 1 ? amplitude * Math.sin((2 * Math.PI * t) / season) : 0) + next() * 3,
    );
    return { values, season };
  });
}

const fitOf = (values: readonly number[], season: number): HoltWintersFit => {
  const fit = fitHoltWintersExcel(values, season);
  assert.ok(fit !== null, JSON.stringify({ values, season }));
  return fit;
};

describe("the fit", () => {
  const cases = generatedSeries(stream(7), 300);

  it("takes α, β and γ from Excel's candidate tables (β 0.001 when the late trend is unsteady)", () => {
    cases.forEach(({ values, season }) => {
      const { alpha, beta, gamma } = fitOf(values, season);
      assert.ok(ALPHAS.has(alpha) && BETAS.has(beta) && GAMMAS.has(gamma), JSON.stringify({ alpha, beta, gamma, season }));
      assert.equal(season > 1, gamma !== Number.EPSILON);
    });
  });

  it("ends with season slots summing to zero, one per phase (at least two)", () => {
    cases.forEach(({ values, season }) => {
      const fit = fitOf(values, season);
      const slots = fit.state.slice(2);
      assert.equal(slots.length, Math.max(season, 2));
      assert.ok(Math.abs(slots.reduce((total, slot) => total + slot, 0)) <= 1e-9 * Math.max(1, ...values.map(Math.abs)), JSON.stringify(slots));
    });
  });

  it("has a variance of σ² one step ahead, growing with each step after", () => {
    cases.forEach(({ values, season }) => {
      const fit = fitOf(values, season);
      assert.equal(varianceAtStep(fit, 1), fit.sigma2);
      [1, 2, 3, 5, 8, 13, 30].forEach((steps) => assert.ok(varianceAtStep(fit, steps + 1) >= varianceAtStep(fit, steps)));
    });
  });

  it("forecasts a straight line exactly, with no error", () => {
    const fit = fitOf([3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23, 25], 1);
    assert.deepEqual([forecastSteps(fit, 1), forecastSteps(fit, 10), fit.rmse, fit.sigma2], [27, 45, 0, 0]);
  });

  it("is none with fewer than two values", () => {
    assert.equal(fitHoltWintersExcel([], 1), null);
    assert.equal(fitHoltWintersExcel([4], 1), null);
  });
});

describe("the season's length the fit runs with", () => {
  it("is the detected one for 1 (none when none is found), and none for 0", () => {
    assert.equal(
      seasonLength(1, 20, () => 4),
      4,
    );
    assert.equal(
      seasonLength(1, 20, () => 0),
      1,
    );
    assert.equal(
      seasonLength(0, 20, () => 4),
      1,
    );
  });

  it("is none when the argument covers at least 70% of the values", () => {
    assert.deepEqual(
      [6, 7, 8].map((seasonality) => seasonLength(seasonality, 10, () => 0)),
      [6, 1, 1],
    );
    assert.equal(
      seasonLength(4, 7, () => 0),
      1,
    );
    assert.equal(
      seasonLength(4, 6, () => 0),
      1,
    );
    assert.equal(
      seasonLength(4, 8, () => 0),
      4,
    );
  });
});

describe("where a target falls on the grid", () => {
  it("is a whole step on a step, or within a thousandth of one", () => {
    assert.deepEqual(targetPosition(15, 12, 1), { position: 3, steps: 3, interpolated: false });
    assert.deepEqual(targetPosition(15.0004, 12, 1), { position: 3, steps: 3, interpolated: false });
    assert.deepEqual(targetPosition(5, 12, 1), { position: -7, steps: -7, interpolated: false });
  });

  it("is between two steps otherwise, its whole part toward zero", () => {
    assert.deepEqual(targetPosition(13.5, 12, 1), { position: 1.5, steps: 1, interpolated: true });
    assert.deepEqual(targetPosition(11.25, 12, 1), { position: -0.75, steps: -0, interpolated: true });
    assert.deepEqual(targetPosition(45014, 45000, 7), { position: 2, steps: 2, interpolated: false });
  });

  it("is #NUM! past the furthest step Excel forecasts", () => {
    assert.equal(typeof targetPosition(MAX_HORIZON_STEPS + 12, 12, 1), "object");
    assert.deepEqual(targetPosition(MAX_HORIZON_STEPS + 13, 12, 1), NUM_ERROR);
    assert.deepEqual(targetPosition(2 ** 60, 12, 1), NUM_ERROR);
    assert.deepEqual(targetPosition(-(2 ** 60), 12, 1), NUM_ERROR);
  });
});

describe("the forecast and interval at a target", () => {
  const fit = fitOf([10, 12.5, 11, 14, 13.5, 16, 15, 18.5, 17, 20, 19.5, 22], 1);
  const at = (position: number, interpolated: boolean) => ({ position, steps: Math.trunc(position), interpolated });

  it("joins two steps' forecasts on a line between them", () => {
    close(Number(forecastAtTarget(fit, 12, at(1.25, true))), forecastSteps(fit, 1) * 0.75 + forecastSteps(fit, 2) * 0.25, "between");
  });

  it("reaches back into the series as far as the first value, and is #NUM! a step before it", () => {
    assert.equal(typeof forecastAtTarget(fit, 12, at(-11, false)), "number");
    assert.deepEqual(forecastAtTarget(fit, 12, at(-12, false)), NUM_ERROR);
  });

  it("has an interval only past the last value, growing from zero there", () => {
    assert.deepEqual(intervalAtTarget(fit, at(0, false), 1.96), NUM_ERROR);
    assert.deepEqual(intervalAtTarget(fit, at(-1, false), 1.96), NUM_ERROR);
    close(Number(intervalAtTarget(fit, at(0.5, true), 2)), 2 * Math.sqrt(fit.sigma2 / 2), "half a step");
    close(Number(intervalAtTarget(fit, at(3, false), 0)), 0, "zero confidence");
  });

  it("is #NUM! for a non-finite answer", () => {
    assert.deepEqual(intervalAtTarget({ ...fit, sigma2: Infinity }, at(1, false), 1.96), NUM_ERROR);
    assert.equal(isSpreadsheetErrorValue(forecastAtTarget({ ...fit, state: [Infinity, 0, 0, 0] }, 12, at(1, false))), true);
  });
});

describe("the lag products", () => {
  it("equal Σₜ xₜxₜ₊ₖ summed directly", () => {
    const next = stream(184);
    [1, 2, 3, 5, 8, 16, 17, 100, 257].forEach((length) => {
      const values = Array.from({ length }, () => next() * 20 - 10);
      const products = lagProducts(values, length - 1);
      values.forEach((_, lag) => {
        const direct = values.slice(0, length - lag).reduce((total, value, index) => total + value * (values[index + lag] ?? 0), 0);
        assert.ok(Math.abs((products[lag] ?? 0) - direct) <= 1e-9 * Math.max(1, Math.abs(products[0] ?? 0)), `${length} ${lag}`);
      });
    });
  });
});

const steps = (count: number): number[] => Array.from({ length: count }, (_, index) => index);

describe("the season's length", () => {
  it("is found under a steep trend, which is removed first", () => {
    assert.equal(detectedSeasonality(steps(24).map((t) => 5 * t + ([1, -1, -1, 1][t % 4] ?? 0))), 4);
  });

  it("is none when the autocorrelation only falls, as over a slow wave", () => {
    assert.equal(detectedSeasonality(steps(30).map((t) => 10 * Math.sin((2 * Math.PI * t) / 40))), 0);
  });

  it("is none when a repeat is longer than half the series", () => {
    assert.equal(detectedSeasonality(steps(20).map((t) => (t % 12 === 2 ? 9 : 0))), 0);
  });
});

/** What each formula answers, beside times in column A and values in column B. */
function answers(times: CellValue[], values: CellValue[], formulas: string[]): CellValue[] {
  const height = Math.max(times.length, formulas.length);
  const data = Array.from({ length: height }, (_, row) => [{ v: times[row] ?? "" }, { v: values[row] ?? "" }, { v: formulas[row] ?? "" }]);
  const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
  return formulas.map((_, row) => sheet?.data[row]?.[2] ?? "");
}

const range = (count: number): string => `B1:B${count},A1:A${count}`;
const sequence = (count: number, from = 1, step = 1): number[] => Array.from({ length: count }, (_, index) => from + index * step);
const seasonal = (count: number): number[] => sequence(count, 0).map((t) => 50 + 0.5 * t + [6, -2, -7, 3][t % 4] + ((t * 37) % 7) / 10);

const tenPointForecast = (completion: string): string => `=FORECAST.ETS(13,${range(10)},0${completion})`;

const fourPointForecast = (completion: string): string => `=FORECAST.ETS(6,${range(4)},0${completion})`;

describe("FORECAST.ETS", () => {
  it("continues a straight line exactly, with no interval around it", () => {
    const times = sequence(10);
    const values = times.map((t) => 3 + 2 * t);
    const [forecast, interval, plain] = answers(times, values, [
      `=FORECAST.ETS(15,${range(10)})`,
      `=FORECAST.ETS.CONFINT(15,${range(10)})`,
      `=FORECAST.ETS(15,${range(10)},0)`,
    ]);
    assert.equal(forecast, 33);
    assert.equal(interval, 0);
    assert.equal(plain, 33);
  });

  it("finds the season's length, and none in a line or in a short series", () => {
    const times = sequence(24);
    assert.deepEqual(answers(times, seasonal(24), [`=FORECAST.ETS.SEASONALITY(${range(24)})`]), [4]);
    assert.deepEqual(answers(times, times, [`=FORECAST.ETS.SEASONALITY(${range(24)})`]), [0]);
    assert.deepEqual(answers([1, 2, 3], [5, 1, 4], [`=FORECAST.ETS.SEASONALITY(${range(3)})`]), [0]);
  });

  it("forecasts with the detected season as with it given, and differently with none", () => {
    const times = sequence(24);
    const [detected, given, none] = answers(times, seasonal(24), [
      `=FORECAST.ETS(27,${range(24)})`,
      `=FORECAST.ETS(27,${range(24)},4)`,
      `=FORECAST.ETS(27,${range(24)},0)`,
    ]);
    assert.equal(detected, given);
    assert.notEqual(detected, none);
  });

  it("answers the last value smoothed at the last time, and between two steps on the line joining them", () => {
    const times = sequence(24);
    const [at24, at25, at26, between] = answers(times, seasonal(24), [
      `=FORECAST.ETS(24,${range(24)},4)`,
      `=FORECAST.ETS(25,${range(24)},4)`,
      `=FORECAST.ETS(26,${range(24)},4)`,
      `=FORECAST.ETS(25.25,${range(24)},4)`,
    ]);
    assert.ok(typeof at24 === "number" && typeof at25 === "number" && typeof at26 === "number");
    close(Number(between), at25 * 0.75 + at26 * 0.25, "between");
  });

  it("widens the interval the further ahead it looks, and with the confidence", () => {
    const times = sequence(24);
    const formulas = [25, 26, 30, 40].map((target) => `=FORECAST.ETS.CONFINT(${target},${range(24)},0.95,4)`);
    const widths = answers(times, seasonal(24), [...formulas, `=FORECAST.ETS.CONFINT(25,${range(24)},0.5,4)`]).map(Number);
    widths.slice(1, 4).forEach((width, index) => assert.ok(width >= (widths[index] ?? 0), `${widths}`));
    assert.ok((widths[4] ?? 0) < (widths[0] ?? 0));
  });

  it("takes the interval between two steps from the variance between them, and its z from the two-sided confidence", () => {
    const times = sequence(24);
    const formulas = [25, 25.5, 26].map((target) => `=FORECAST.ETS.CONFINT(${target},${range(24)},0.95,4)`);
    const [earlier = 0, between = 0, later = 0, half = 1] = answers(times, seasonal(24), [...formulas, `=FORECAST.ETS.CONFINT(26,${range(24)},0.5,4)`]).map(
      Number,
    );
    close(between, Math.sqrt((earlier ** 2 + later ** 2) / 2), "between");
    close(later / half, 1.959963984540054 / 0.6744897501960817, "z ratio");
  });

  it("reads the timeline in any order and on any constant step", () => {
    const values = seasonal(16);
    const daily = answers(sequence(16), values, [`=FORECAST.ETS(18,${range(16)},4)`]);
    const weekly = answers(sequence(16, 45000, 7), values, [`=FORECAST.ETS(${45000 + 17 * 7},${range(16)},4)`]);
    const order = sequence(16, 0).toReversed();
    const reversed = answers(
      order.map((index) => index + 1),
      order.map((index) => values[index] ?? 0),
      [`=FORECAST.ETS(18,${range(16)},4)`],
    );
    assert.deepEqual(weekly, daily);
    assert.deepEqual(reversed, daily);
  });

  it("combines values at one time by the aggregation, AVERAGE unless given", () => {
    const times = [1, 2, 3, 3, 4, 5];
    const values = [10, 12, 13, 17, 16, 18];
    const formulas = [`=FORECAST.ETS(7,${range(6)},0)`, `=FORECAST.ETS(7,${range(6)},0,1,7)`, `=FORECAST.ETS(7,${range(6)},0,1,6)`];
    const [average, total, least] = answers(times, values, formulas);
    const [byAverage] = answers([1, 2, 3, 4, 5], [10, 12, 15, 16, 18], [`=FORECAST.ETS(7,${range(5)},0)`]);
    const [bySum] = answers([1, 2, 3, 4, 5], [10, 12, 30, 16, 18], [`=FORECAST.ETS(7,${range(5)},0)`]);
    const [byMin] = answers([1, 2, 3, 4, 5], [10, 12, 13, 16, 18], [`=FORECAST.ETS(7,${range(5)},0)`]);
    assert.deepEqual([average, total, least], [byAverage, bySum, byMin]);
  });

  it("fills a missing point on the line between its neighbours, or with 0, and reads a blank value as missing", () => {
    const times = [1, 2, 3, 5, 6, 7, 8, 9, 10, 11];
    const values = [4, 6, 5, 9, 8, 10, 12, 11, 13, 14];
    const [interpolated, zeros] = answers(times, values, [tenPointForecast(""), tenPointForecast(",0")]);
    const full = sequence(11);
    const [byLine, byZero] = [7, 0].map((fill) => answers(full, [4, 6, 5, fill, 9, 8, 10, 12, 11, 13, 14], [`=FORECAST.ETS(13,${range(11)},0)`])[0]);
    const [blank] = answers(full, [4, 6, 5, "", 9, 8, 10, 12, 11, 13, 14], [`=FORECAST.ETS(13,${range(11)},0)`]);
    assert.deepEqual([interpolated, zeros, blank], [byLine, byZero, byLine]);
  });

  it("drops a pair whose value is blank, text or a boolean, and reads a blank as 0 when missing points are zeros", () => {
    const seven = (values: CellValue[], completion = ""): CellValue => answers(sequence(7), values, [`=FORECAST.ETS(9,${range(7)},0${completion})`])[0] ?? "";
    const [dropped] = answers([1, 2, 3, 5, 6, 7], [4, 6, 5, 8, 10, 12], [`=FORECAST.ETS(9,${range(6)},0)`]);
    assert.deepEqual([seven([4, 6, 5, "", 8, 10, 12]), seven([4, 6, 5, "x", 8, 10, 12]), seven([4, 6, 5, true, 8, 10, 12])], [dropped, dropped, dropped]);
    assert.equal(seven([4, 6, 5, "", 8, 10, 12], ",0"), seven([4, 6, 5, 0, 8, 10, 12], ",0"));
    assert.equal(seven([4, 6, 5, 9, 8, 10, ""]), answers(sequence(6), [4, 6, 5, 9, 8, 10], [`=FORECAST.ETS(9,${range(6)},0)`])[0]);
    // Times 1, 3 and 4 are left: gaps of 2 and 1, so no step covers more than half of them.
    assert.deepEqual(answers(sequence(4), [10, "", 20, 25], [fourPointForecast("")]), ["#NUM!"]);
  });

  it("answers #NUM! when no step covers most gaps or too many points are missing, puts an off-grid time on the nearest node, and reaches back for a target before the end", () => {
    assert.deepEqual(answers([1, 2, 3.5, 4, 5], [1, 2, 3, 4, 5], [`=FORECAST.ETS(7,${range(5)})`]), ["#NUM!"]);
    assert.deepEqual(answers([1, 2, 5, 6], [1, 2, 3, 4], [`=FORECAST.ETS(7,${range(4)})`]), ["#NUM!"]);
    assert.deepEqual(answers(sequence(5), sequence(5), [`=FORECAST.ETS(4,${range(5)})`, `=FORECAST.ETS(1,${range(5)})`, `=FORECAST.ETS(0,${range(5)})`]), [
      4,
      1,
      "#NUM!",
    ]);
    assert.deepEqual(
      answers([1, 2, 3, 4, 5.5, 6.5, 7.5, 8.5], sequence(8), [`=FORECAST.ETS(10,${range(8)},0)`]),
      answers(sequence(8, 1.5), sequence(8), [`=FORECAST.ETS(10,${range(8)},0)`]),
    );
    assert.deepEqual(answers([5, 5, 5], [1, 2, 3], [`=FORECAST.ETS(6,${range(3)},0)`]), ["#NUM!"]);
    assert.deepEqual(answers([5, 5, 5], [1, 2, 3], [`=FORECAST.ETS.SEASONALITY(${range(3)})`]), ["#NUM!"]);
  });

  it("answers #NUM! for a seasonality, data_completion, aggregation or confidence outside its values", () => {
    const formulas = [
      `=FORECAST.ETS(9,${range(8)},1.5)`,
      `=FORECAST.ETS(9,${range(8)},-1)`,
      `=FORECAST.ETS(9,${range(8)},8785)`,
      `=FORECAST.ETS(9,${range(8)},4.5)`,
      `=FORECAST.ETS(9,${range(8)},0,2)`,
      `=FORECAST.ETS(9,${range(8)},0,0.5)`,
      `=FORECAST.ETS(9,${range(8)},0,1,8)`,
      `=FORECAST.ETS.CONFINT(9,${range(8)},-0.1)`,
      `=FORECAST.ETS.CONFINT(9,${range(8)},1)`,
      `=FORECAST.ETS.SEASONALITY(${range(8)},3)`,
    ];
    assert.deepEqual(
      answers(sequence(8), seasonal(8), formulas),
      formulas.map(() => "#NUM!"),
    );
  });

  it("fits a short series, a season covering 70% of it or more read as none", () => {
    const [covering, none, shorter] = answers(sequence(8), seasonal(8), [
      `=FORECAST.ETS(10,${range(8)},5)`,
      `=FORECAST.ETS(10,${range(8)},0)`,
      `=FORECAST.ETS(10,${range(8)},4)`,
    ]);
    assert.equal(covering, none);
    assert.equal(typeof shorter, "number");
    assert.notEqual(shorter, none);
    assert.deepEqual(answers([1, 2], [3, 4], [`=FORECAST.ETS(3,${range(2)},0)`]), [5]);
  });

  it("answers #N/A for different sizes and an error cell's error, and drops a pair whose time is text or blank", () => {
    assert.deepEqual(answers(sequence(5), sequence(5), ["=FORECAST.ETS(6,B1:B5,A1:A4)"]), ["#N/A"]);
    const [withoutThird] = answers([1, 2, 4, 5], [1, 2, 4, 5], [`=FORECAST.ETS(6,${range(4)})`]);
    assert.deepEqual(answers([1, 2, "x", 4, 5], sequence(5), [`=FORECAST.ETS(6,${range(5)})`]), [withoutThird]);
    assert.deepEqual(answers([1, 2, "", 4, 5], sequence(5), [`=FORECAST.ETS(6,${range(5)})`]), [withoutThird]);
    assert.deepEqual(answers(sequence(5), [1, 2, "=1/0", 4, 5], [`=FORECAST.ETS(6,${range(5)})`]), ["#DIV/0!"]);
    assert.deepEqual(answers(sequence(5), sequence(5), [`=FORECAST.ETS(1/0,${range(5)})`]), ["#DIV/0!"]);
  });

  it("fits each series on its own when several are forecast", () => {
    const data = sequence(12).map((t) => [{ v: t }, { v: t * 2 }, { v: t * 3 }]);
    data.push([{ v: "=FORECAST.ETS(14,B1:B12,A1:A12)" }, { v: "=FORECAST.ETS(14,C1:C12,A1:A12)" }, { v: "" }]);
    const [sheet] = new SpreadsheetEngine().calculateWorkbook([{ name: "S", data }]);
    assert.deepEqual(sheet?.data[12]?.slice(0, 2), [28, 42]);
  });
});

describe("an array or range of targets", () => {
  const times = sequence(12);
  const values = times.map((t) => 10 + 0.8 * t + [0, 2, -1, 1][t % 4]);
  const series = `${range(12)},0`;

  it("answers each target as the call with that target alone answers, in the targets' shape", () => {
    const [first, second, alone, columns, rows, interval, intervalAlone] = answers(times, values, [
      `=INDEX(FORECAST.ETS({13,14.5},${series}),1)`,
      `=INDEX(FORECAST.ETS({13,14.5},${series}),2)`,
      `=FORECAST.ETS(14.5,${series})`,
      `=COLUMNS(FORECAST.ETS({13,14.5,16},${series}))`,
      `=ROWS(FORECAST.ETS({13;14.5;16},${series}))`,
      `=INDEX(FORECAST.ETS.CONFINT({13;14.5},${range(12)},0.9,0),2)`,
      `=FORECAST.ETS.CONFINT(14.5,${range(12)},0.9,0)`,
    ]);
    assert.deepEqual(answers(times, values, [`=FORECAST.ETS(13,${series})`]), [first]);
    assert.equal(second, alone);
    assert.equal(columns, 3);
    assert.equal(rows, 3);
    assert.equal(interval, intervalAlone);
  });

  it("reads a range of targets cell by cell", () => {
    const [fromRange, alone] = answers([...times, 13, 14.5], values, [`=INDEX(FORECAST.ETS(A13:A14,${series}),2)`, `=FORECAST.ETS(14.5,${series})`]);
    assert.equal(fromRange, alone);
  });

  it("answers a target's own error ahead of the series', element by element", () => {
    const [badTarget, badSeries, bothBad, badConfidence, targetBeforeConfidence, oneTargetBeforeConfidence] = answers(times, values, [
      `=INDEX(FORECAST.ETS({13,"x"},${series}),2)`,
      `=INDEX(FORECAST.ETS({13,14},B1:B12,A1:A11,0),1)`,
      `=INDEX(FORECAST.ETS({"x",14},B1:B12,A1:A11,0),1)`,
      `=INDEX(FORECAST.ETS.CONFINT({"x",14},${range(12)},2,0),2)`,
      `=INDEX(FORECAST.ETS.CONFINT({"x",14},${range(12)},2,0),1)`,
      `=FORECAST.ETS.CONFINT("x",${range(12)},2,0)`,
    ]);
    assert.equal(badTarget, "#VALUE!");
    assert.equal(badSeries, "#N/A");
    assert.equal(bothBad, "#VALUE!");
    assert.equal(badConfidence, "#NUM!");
    assert.equal(targetBeforeConfidence, "#VALUE!");
    assert.equal(oneTargetBeforeConfidence, "#VALUE!");
  });
});
