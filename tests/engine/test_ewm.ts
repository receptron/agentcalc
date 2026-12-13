// EWM: the issue's examples, the argument and cell rules, the pure rules in ewm-math.ts, and properties
// that hold for any series. pandas' own answers are in test_ewmReference.ts. Generated cases print their
// seed; rerun with EWM_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { centreOfMass, effectiveMinPeriods, ewmPoints, exponentiallyWeighted, type EwmSettings } from "../../src/engine/functions/ewm-math.ts";
import { exponentialAverage } from "../../src/engine/functions/time-series-math.ts";
import { NA_ERROR, NUM_ERROR, VALUE_ERROR, DIV_ZERO_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, type Random } from "./seededRandom.ts";

const ISSUE_SERIES = [2, 4.5, 5, 9, 11, 12.5];
const TOLERANCE = 1e-6;
const TIGHT = 1e-12;

/** What `formula` (with RANGE standing for the series' range) spills beside the series down column A, as one list. */
const along = (formula: string, values: readonly StoredCellValue[] = ISSUE_SERIES): CellValue[] =>
  spilledBeside(
    formula.replace("RANGE", `A1:A${values.length}`),
    values.map((value) => [value]),
  ).flat();

const near = (actual: CellValue | undefined, expected: number, tolerance: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected));

function assertAlong(actual: readonly CellValue[], expected: readonly (number | string)[], tolerance = TOLERANCE): void {
  assert.equal(actual.length, expected.length, JSON.stringify(actual));
  expected.forEach((value, index) =>
    assert.ok(
      typeof value === "number" ? near(actual[index], value, tolerance) : actual[index] === value,
      `point ${index}: ${String(actual[index])} vs ${value}`,
    ),
  );
}

describe("EWM, the issue's examples", () => {
  it("answers pandas' adjusted mean by span and by halflife", () => {
    assertAlong(along('=EWM(RANGE, 3, "span")'), [2, 3.666667, 4.428571, 6.866667, 9, 10.777778]);
    assertAlong(along('=EWM(RANGE, 2, "halflife")'), [2, 3.464466, 4.160189, 6.050253, 7.811315, 9.380782]);
  });
  it("answers pandas' bias-corrected std, #N/A at the first point", () => {
    assertAlong(along('=EWM(RANGE, 3, "span", "std")'), ["#N/A", 1.767767, 1.342971, 3.021944, 3.297726, 3.150994]);
  });
  it("equals EMA with adjust FALSE", () => {
    assert.deepEqual(along('=EWM(RANGE, 3, "span", , FALSE)'), along("=EMA(RANGE, 0.5)"));
  });
});

describe("EWM's arguments", () => {
  it("takes alpha, the mean, adjust TRUE and min_periods 1 when left out or written empty", () => {
    assert.deepEqual(along("=EWM(RANGE, 0.5)"), along('=EWM(RANGE, 0.5, "alpha", "mean", TRUE, 1)'));
    assert.deepEqual(along("=EWM(RANGE, 0.5, , , , )"), along('=EWM(RANGE, 3, "span")'));
  });
  it("reads com and the words in any case", () => {
    assert.deepEqual(along('=EWM(RANGE, 1, "COM", "Var")'), along('=EWM(RANGE, 0.5, "alpha", "var")'));
  });
  it("answers #NUM! for a decay outside its kind's domain", () => {
    ['0, "alpha"', '1.5, "alpha"', '0.5, "span"', '-1, "com"', '0, "halflife"', '-2, "halflife"'].forEach((decay) =>
      assert.deepEqual(along(`=EWM(RANGE, ${decay})`), [NUM_ERROR.code], decay),
    );
  });
  it("answers #VALUE! for another kind or function, and passes an argument's error on", () => {
    assert.deepEqual(along('=EWM(RANGE, 3, "window")'), [VALUE_ERROR.code]);
    assert.deepEqual(along('=EWM(RANGE, 3, "span", "sum")'), [VALUE_ERROR.code]);
    assert.deepEqual(along('=EWM(RANGE, "a")'), [VALUE_ERROR.code]);
    assert.deepEqual(along("=EWM(RANGE, 1/0)"), [DIV_ZERO_ERROR.code]);
    assert.deepEqual(along('=EWM(RANGE, 3, "span", , , NA())'), [NA_ERROR.code]);
  });
  it("reads min_periods as pandas does: truncated, and at least 1", () => {
    assertAlong(along('=EWM(RANGE, 3, "span", , , 3)'), ["#N/A", "#N/A", 4.428571, 6.866667, 9, 10.777778]);
    assert.deepEqual(along('=EWM(RANGE, 3, "span", , , 2.7)'), along('=EWM(RANGE, 3, "span", , , 2)'));
    assert.deepEqual(along('=EWM(RANGE, 3, "span", , , -4)'), along('=EWM(RANGE, 3, "span")'));
  });
  it("lays a row's answers along the row", () => {
    const row = spilledBeside('=EWM(A1:F1, 3, "span")', [ISSUE_SERIES]);
    assert.equal(row.length, 1);
    assertAlong(row[0] ?? [], [2, 3.666667, 4.428571, 6.866667, 9, 10.777778]);
  });
});

describe("EWM without adjust after a gap", () => {
  it("weights the point by alpha at alpha 0.5 too, as pandas 3.1.2 does (GH 31178)", () => {
    ['0.5, "alpha"', '3, "span"', '1, "com"', '1, "halflife"'].forEach((decay) => {
      assertAlong(along(`=EWM(RANGE, ${decay}, , FALSE)`, [2, "", 4]), [2, 2, 10 / 3], TIGHT);
      assertAlong(along(`=EWM(RANGE, ${decay}, , FALSE)`, [2, "", "", 4, 8]), [2, 2, 2, 3.6, 5.8], TIGHT);
      assertAlong(along(`=EWM(RANGE, ${decay}, , FALSE)`, [2, 4, 8]), [2, 3, 5.5], TIGHT);
    });
  });
});

describe("EWM's series", () => {
  it("weights around a blank or #N/A as pandas' ignore_na=False does, carrying the mean across it", () => {
    assertAlong(along("=EWM(RANGE, 0.4, , , FALSE)", [2, "", 4]), [2, 2, 58 / 19], TIGHT);
    assertAlong(along("=EWM(RANGE, 0.4, , , FALSE)", [2, "=NA()", 4]), [2, 2, 58 / 19], TIGHT);
    assertAlong(along("=EWM(RANGE, 0.4)", ["", 2, "", 4]), ["#N/A", 2, 2, 4.72 / 1.36], TIGHT);
  });
  it("ages the variance across a gap the same at alpha 0.5 without adjust", () => {
    assertAlong(along('=EWM(RANGE, 0.5, , "var", FALSE)', [2, "", 4]), ["#N/A", "#N/A", 2], TIGHT);
    assertAlong(along('=EWM(RANGE, 0.5, , "var", FALSE)', [2, "", "", 4, 8]), ["#N/A", "#N/A", "#N/A", 2, 8.896551724137932], TIGHT);
  });
  it("answers #N/A everywhere for a series of blanks", () => {
    assert.deepEqual(along('=EWM(RANGE, 0.5, , "std")', ["", ""]), [NA_ERROR.code, NA_ERROR.code]);
  });
  it("reads text that is a number, and refuses other text, a logical, an error and a table", () => {
    assert.deepEqual(along("=EWM(RANGE, 0.5)", ["2", 4]), along("=EWM(RANGE, 0.5)", [2, 4]));
    assert.deepEqual(along("=EWM(RANGE, 0.5)", [2, "x"]), [VALUE_ERROR.code]);
    assert.deepEqual(along("=EWM(RANGE, 0.5)", [2, true]), [VALUE_ERROR.code]);
    assert.deepEqual(along("=EWM(RANGE, 0.5)", [2, "=1/0", "=NA()"]), [DIV_ZERO_ERROR.code]);
    assert.deepEqual(
      spilledBeside("=EWM(A1:B2, 0.5)", [
        [1, 2],
        [3, 4],
      ]).flat(),
      [VALUE_ERROR.code],
    );
  });
  it("converts a very large halflife as pandas does, through exp rather than expm1", () => {
    assert.deepEqual(along('=EWM(RANGE, 1e16, "halflife")', [0, 1]), [0, 0.5]);
    assert.deepEqual(along('=EWM(RANGE, 1e16, "halflife", , FALSE)', [0, 1]), [0, 1.1102230246251565e-16]);
  });
  it("answers #NUM! for a mean past the largest number, as pandas' inf", () => {
    assert.deepEqual(along('=EWM(RANGE, 1, "com")', [1.5e308, 1.6e308]), [1.5e308, NUM_ERROR.code]);
  });
});

describe("ewm-math's rules", () => {
  it("centreOfMass: pandas' conversion at each kind, #NUM! outside the domain or for NaN", () => {
    assert.equal(centreOfMass(0.25, "alpha"), 3);
    assert.equal(centreOfMass(1, "alpha"), 0);
    assert.equal(centreOfMass(7, "span"), 3);
    assert.equal(centreOfMass(1, "span"), 0);
    assert.equal(centreOfMass(0, "com"), 0);
    assert.ok(near(Number(centreOfMass(1, "halflife")), 1, TIGHT));
    [0, -0.5, 1.5, Number.NaN, Infinity].forEach((decay) => assert.equal(centreOfMass(decay, "alpha"), NUM_ERROR, String(decay)));
    assert.equal(centreOfMass(0.999, "span"), NUM_ERROR);
    assert.equal(centreOfMass(-Number.MIN_VALUE, "com"), NUM_ERROR);
    assert.equal(centreOfMass(0, "halflife"), NUM_ERROR);
    assert.equal(centreOfMass(Number.NaN, "halflife"), NUM_ERROR);
  });
  it("effectiveMinPeriods: truncated toward zero, at least 1", () => {
    assert.deepEqual([0, 1, 2.9, -3.5, 7].map(effectiveMinPeriods), [1, 1, 2, 1, 7]);
  });
  it("ewmPoints: blanks and #N/A missing, numeric text a number, the first other error the answer", () => {
    assert.deepEqual(ewmPoints([1, "", NA_ERROR, "2.5"]), [1, null, null, 2.5]);
    assert.deepEqual(ewmPoints([]), []);
    assert.equal(ewmPoints([1, "x", DIV_ZERO_ERROR]), DIV_ZERO_ERROR);
    assert.equal(ewmPoints([1, false]), VALUE_ERROR);
  });
  it("exponentiallyWeighted: nothing for no points, the decay's error before anything else", () => {
    const settings: EwmSettings = { decay: 0.5, kind: "alpha", statistic: "mean", adjust: true, minPeriods: 0 };
    assert.deepEqual(exponentiallyWeighted([], settings), []);
    assert.equal(exponentiallyWeighted([1], { ...settings, decay: 2 }), NUM_ERROR);
    assert.deepEqual(exponentiallyWeighted([null, 3], { ...settings, statistic: "var" }), [NA_ERROR, NA_ERROR]);
  });
});

const baseSeed = Number(process.env["EWM_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const MAX_LENGTH = 15;
const SPREAD = 100;

const drawnSeries = (random: Random): number[] =>
  Array.from({ length: 1 + Math.floor(random() * MAX_LENGTH) }, () => Math.round((random() - 0.5) * SPREAD * 100) / 100);

const withBlanks = (random: Random, values: readonly number[]): (number | null)[] => values.map((value) => (random() < 0.3 ? null : value));

/** A mean by a drawn alpha, adjust and min_periods. */
const settingsAt = (random: Random): EwmSettings => ({
  decay: 0.05 + 0.95 * random(),
  kind: "alpha",
  statistic: "mean",
  adjust: random() < 0.5,
  minPeriods: Math.floor(random() * 3),
});

describe(`for any series (seed ${baseSeed})`, () => {
  it("without gaps or adjust, the mean is EMA's", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const values = drawnSeries(random);
      const alpha = 0.05 + 0.95 * random();
      const ewm = exponentiallyWeighted(values, { decay: alpha, kind: "alpha", statistic: "mean", adjust: false, minPeriods: 0 });
      const ema = exponentialAverage(values, alpha);
      assert.ok(Array.isArray(ewm) && Array.isArray(ema));
      ema.forEach((value, index) => assert.ok(near(ewm[index], value, TIGHT), `seed ${baseSeed}: ${values.join(",")} alpha ${alpha}`));
    });
  });
  it("std is the square root of var, and the mean lies within the points seen so far", () => {
    forTrials(baseSeed + 1, TRIALS, (random) => {
      const points = withBlanks(random, drawnSeries(random));
      const settings = settingsAt(random);
      const [means, stds, variances] = (["mean", "std", "var"] as const).map((statistic) => exponentiallyWeighted(points, { ...settings, statistic }));
      assert.ok(Array.isArray(means) && Array.isArray(stds) && Array.isArray(variances));
      const label = `seed ${baseSeed + 1}: ${JSON.stringify(points)} ${JSON.stringify(settings)}`;
      stds.forEach((std, index) => assert.ok(typeof std === "number" ? near(std * std, Number(variances[index]), TIGHT) : std === variances[index], label));
      means.forEach((mean, index) => {
        const seen = points.slice(0, index + 1).filter((point): point is number => point !== null);
        if (typeof mean === "number") assert.ok(mean >= Math.min(...seen) - TIGHT && mean <= Math.max(...seen) + TIGHT, label);
      });
    });
  });
  it("a constant series has that constant for its mean and no variance once two points are seen", () => {
    forTrials(baseSeed + 2, TRIALS, (random) => {
      const constant = Math.round((random() - 0.5) * SPREAD);
      const points = withBlanks(random, drawnSeries(random)).map((point) => (point === null ? null : constant));
      const settings = settingsAt(random);
      const means = exponentiallyWeighted(points, { ...settings, minPeriods: 0 });
      const variances = exponentiallyWeighted(points, { ...settings, statistic: "var", minPeriods: 2 });
      assert.ok(Array.isArray(means) && Array.isArray(variances));
      const label = `seed ${baseSeed + 2}: ${JSON.stringify(points)}`;
      means.forEach((mean) => assert.ok(mean === constant || mean === NA_ERROR, label));
      variances.forEach((variance) => assert.ok(variance === 0 || variance === NA_ERROR, label));
    });
  });
  it("a point's answer depends only on the points up to it", () => {
    forTrials(baseSeed + 3, TRIALS, (random) => {
      const points = withBlanks(random, drawnSeries(random));
      const settings = { ...settingsAt(random), statistic: random() < 0.5 ? ("mean" as const) : ("var" as const) };
      const whole = exponentiallyWeighted(points, settings);
      const cut = Math.floor(random() * points.length);
      assert.deepEqual(exponentiallyWeighted(points.slice(0, cut), settings), Array.isArray(whole) ? whole.slice(0, cut) : whole, `seed ${baseSeed + 3}`);
    });
  });
});
