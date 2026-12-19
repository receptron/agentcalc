// GPR fitting the hyperparameters left out, against scikit-learn 1.10.0's default optimizer
// (tests/tools/generate_gpr_fit_reference.py writes the fixtures), its limits, and generated properties of where it
// stops: where scipy's L-BFGS-B rules stop the engine's search, the rule it reports holding there, and never below
// the start's likelihood.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { CellValue } from "../../src/engine/types.ts";
import { MAX_FITTED_POINTS } from "../../src/engine/functions/gaussian-process.ts";
import { KERNEL_KINDS } from "../../src/engine/functions/gp-kernel-math.ts";
import { gpFit } from "../../src/engine/functions/gp-regression-math.ts";
import type { ProjectedBfgsResult } from "../../src/engine/functions/projected-bfgs-math.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { brokenStop, replayedStop, ruleHolds, type FittingTable } from "./gprScipyStop.ts";
import { exactSpill, field, firstCell, isMatrix, isNumbers, type Cells } from "./latentSheet.ts";
import { expectRelative, gprRanges, sheetOf } from "./gprSheet.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

// The likelihood is what the two searches maximise, and they agree on it closely; the hyperparameters and the
// answers that follow from them only as closely as two searches stop on a flat top.
const LIKELIHOOD_TOLERANCE = 1e-9;
const FITTED_TOLERANCE = 1e-4;
// Matérn's ν where none is given, as scikit-learn's default; it is never fitted.
const DEFAULT_NU = 1.5;

type Given = number | null;

interface FitCase {
  kind: string;
  amplitude: Given;
  length_scale: Given;
  noise: Given;
  shape?: Given;
  points: number[][];
  values: number[];
  asked: number[][];
  fitted: Record<string, number>;
  mean: number[];
  deviation: number[];
  log_marginal_likelihood: number;
}

const isGiven = (value: unknown): value is Given => value === null || typeof value === "number";

const isFitted = (value: unknown): value is Record<string, number> => isObject(value) && Object.values(value).every((entry) => typeof entry === "number");

const isFitCase = (value: unknown): value is FitCase =>
  isObject(value) &&
  ["amplitude", "length_scale", "noise"].every((name) => isGiven(field(value, name))) &&
  typeof field(value, "kind") === "string" &&
  typeof field(value, "log_marginal_likelihood") === "number" &&
  isFitted(field(value, "fitted")) &&
  [field(value, "values"), field(value, "mean"), field(value, "deviation")].every(isNumbers) &&
  isMatrix(field(value, "points")) &&
  isMatrix(field(value, "asked"));

const CASES = referenceCases("gpr-fit-reference.json", isFitCase);

const given = (value: Given | undefined): string => (value === null || value === undefined ? "" : String(value));

function fitFormula(reference: FitCase, part: string): string {
  const shape = reference.shape === undefined ? [] : [given(reference.shape)];
  const settings = [`"${reference.kind}"`, given(reference.noise), part, given(reference.length_scale), given(reference.amplitude), ...shape];
  return `=GPR(${gprRanges(reference.points, reference.values, reference.asked)}, ${settings.join(", ")})`;
}

const sheetOfCase = (reference: FitCase): Cells => sheetOf(reference.points, reference.values, reference.asked);

const shapeName = (kind: string): string[] => (kind === "rbf" ? [] : [kind === "matern" ? "nu" : "alpha"]);

/** The parameters spill as name → value. */
const parametersOf = (rows: CellValue[][]): Map<CellValue, CellValue> => new Map(rows.map((row) => [row[0] ?? "", row[1] ?? ""]));

describe("GPR against scikit-learn's fitted hyperparameters", () => {
  it("has a hyperparameter to fit in every case", () => {
    CASES.forEach((reference, index) => {
      const given = [reference.amplitude, reference.length_scale, reference.noise, ...(reference.kind === "rational_quadratic" ? [reference.shape] : [])];
      assert.ok(given.includes(null), `case ${index}`);
    });
  });

  it("reaches scikit-learn's log marginal likelihood and its hyperparameters", () => {
    CASES.forEach((reference, index) => {
      const names = ["amplitude", "length_scale", ...shapeName(reference.kind), "noise"];
      const rows = exactSpill(fitFormula(reference, '"parameters"'), sheetOfCase(reference), names.length + 1, 2);
      const label = `case ${index} (${reference.kind})`;
      assert.deepEqual(
        rows.map((row) => row[0]),
        [...names, "log_marginal_likelihood"],
      );
      const byName = parametersOf(rows);
      expectRelative([[byName.get("log_marginal_likelihood") ?? ""]], [[reference.log_marginal_likelihood]], LIKELIHOOD_TOLERANCE, label);
      Object.entries(reference.fitted).forEach(([name, value]) => {
        expectRelative([[byName.get(name === "shape" ? "alpha" : name) ?? ""]], [[value]], FITTED_TOLERANCE, `${label} ${name}`);
      });
      if (reference.kind === "matern") assert.equal(byName.get("nu"), reference.shape ?? DEFAULT_NU, `${label} nu`);
    });
  });

  it("predicts as scikit-learn does with them", () => {
    CASES.forEach((reference, index) => {
      const answer = exactSpill(fitFormula(reference, ""), sheetOfCase(reference), reference.asked.length, 2);
      const expected = reference.mean.map((mean, row) => [mean, reference.deviation[row] ?? 0]);
      expectRelative(answer, expected, FITTED_TOLERANCE, `case ${index} (${reference.kind})`);
    });
  });
});

const X = "SEQUENCE(8,1,0)";
const Y = "SIN(SEQUENCE(8,1,0))";
// scikit-learn 1.10.0 (measured) on sin at 0…7 with everything fitted: the noise stops at its lower bound
// (with a ConvergenceWarning) and the rest settles.
const AT_BOUND = { amplitude: 4.582765146728753, length_scale: 2.327809080340077, noise: 9.999999999999997e-6, likelihood: -3.0063098620353426 };
const AT_BOUND_PREDICTION = [0.5987492669889057, 0.002864142857100235];

// scikit-learn 1.10.0 (measured): two points 1E-7 apart, the covariance's slope too steep for a difference to
// see, still drive the length scale to its bound; and a start whose projected gradient is already within scipy's
// gtol stays at the start.
const STEEP = { lengthScale: 9.999999999999997e-6, likelihood: -19997.692685122234 };
const FLAT_START = { noise: 1, likelihood: -6.675406265664787 };
// scikit-learn 1.10.0 (measured): the first step throws the amplitude to its upper bound, and the next step from
// there must be lengthened, as scipy's line search lengthens it, to come back to 1.
const LONG_WAY_BACK = { amplitude: 1.0000045548908232, likelihood: -2.83788079306286 };

// scikit-learn 1.10.0 (measured): scipy takes the first iteration's step whole but never lengthens it, so a gradient
// as small as this one moves the noise only a little before the decrease falls within ftol.
const FIRST_STEP = { noise: 0.9999888891975224, likelihood: -6.276158528445107 };
// One deterministic step from the start, 1.1E-5 away from it, so it is pinned far tighter than a fitted value.
const FIRST_STEP_TOLERANCE = 1e-12;
// scikit-learn 1.10.0 keeps amplitude and length scale at 1 there; its log_marginal_likelihood at them.
const OVERFLOWING_SLOPE_LIKELIHOOD = -1.5501949941797866;
// Two points too far apart for any correlation: with y standardised to ±1, the likelihood peaks at a diagonal of 1.
const FAR_APART = { amplitude: 0.5, likelihood: -1 - Math.log(2 * Math.PI) };
// One point: y standardises to 0, so the likelihood is −½ ln(amplitude + noise + jitter) − ½ ln 2π, highest at the
// amplitude's lower bound.
const LOWEST_AMPLITUDE = 1e-5;
const JITTER = 1e-10;
const ONE_POINT_NOISE = 0.1;
const ONE_POINT = { amplitude: LOWEST_AMPLITUDE, likelihood: -0.5 * Math.log(LOWEST_AMPLITUDE + ONE_POINT_NOISE + JITTER) - 0.5 * Math.log(2 * Math.PI) };

// scikit-learn 1.10.0 (measured): a likelihood rising all the way to the length scale's bound, where scipy's line
// search extrapolates 1, 5, 21, … times the step (dcsrch) and stops on gtol partway.
const MONOTONE = { lengthScale: 53787.22066930578, likelihood: -0.698930843750627, deviation: 0.3093983250745657 };
// scikit-learn 1.10.0 (measured): two independent pairs, where the whole first step overshoots and scipy's line
// search interpolates back (dcstep) where halving would land on a flat stretch far below.
const TWO_PAIRS = { lengthScale: 0.3609279907290411, likelihood: -12.968802770917046 };
// scikit-learn 1.10.0 (measured): three such pairs, whose whole first step reaches the lower bound, where the
// correlation and so the gradient vanish; scipy's line runs only to that bound and interpolates back to a third of it.
const SIX_POINTS = { lengthScale: 0.3762985526205084, likelihood: -18.640196649243396 };
// scikit-learn 1.10.0 (measured) with the given length scale and noise through the log/exp round trip: at 1E15 the
// round-tripped 0.1 sets the two points two units apart, where 0.1 itself would set them together.
const ROUND_TRIPPED = { amplitude: 0.4992205726191942, likelihood: -2.9081609752547792 };

describe("GPR fitting's line search and given values, as scikit-learn", () => {
  it("lengthens as scipy's line search extrapolates, stopping where scikit-learn stops", () => {
    const byName = parametersOf(exactSpill('=GPR({0;3.13}, {1;1}, {8000}, "rbf", 0.05, "parameters", , 1)', [], 4, 2));
    expectRelative([[byName.get("length_scale") ?? ""]], [[MONOTONE.lengthScale]], FITTED_TOLERANCE, "length scale");
    expectRelative([[byName.get("log_marginal_likelihood") ?? ""]], [[MONOTONE.likelihood]], LIKELIHOOD_TOLERANCE, "likelihood");
    const prediction = exactSpill('=GPR({0;3.13}, {1;1}, {8000}, "rbf", 0.05, , , 1)', [], 1, 2);
    expectRelative(prediction, [[1, MONOTONE.deviation]], FITTED_TOLERANCE, "prediction");
  });

  it("interpolates back from an overshooting first step, as scipy's line search", () => {
    const byName = parametersOf(exactSpill('=GPR({0;0.02285;100;100.02285}, {0;1;0;1}, {0}, "rbf", 0, "parameters", , 1000)', [], 4, 2));
    expectRelative([[byName.get("length_scale") ?? ""]], [[TWO_PAIRS.lengthScale]], FITTED_TOLERANCE, "length scale");
    expectRelative([[byName.get("log_marginal_likelihood") ?? ""]], [[TWO_PAIRS.likelihood]], LIKELIHOOD_TOLERANCE, "likelihood");
  });

  it("searches only as far as the bound the whole first step reaches, as L-BFGS-B", () => {
    const formula = '=GPR({0;0.03125;10000000;10000000.03125;20000000;20000000.03125}, {0;1;0;1;0;1}, {0}, "rbf", 0, "parameters", , 582)';
    const byName = parametersOf(exactSpill(formula, [], 4, 2));
    expectRelative([[byName.get("length_scale") ?? ""]], [[SIX_POINTS.lengthScale]], FITTED_TOLERANCE, "length scale");
    expectRelative([[byName.get("log_marginal_likelihood") ?? ""]], [[SIX_POINTS.likelihood]], LIKELIHOOD_TOLERANCE, "likelihood");
  });

  it("fits with the given values as scikit-learn keeps them after the round trip", () => {
    const sheet: Cells = [[1e15], [1e15 + 0.125]];
    const byName = parametersOf(exactSpill('=GPR(S!A1:A2, {0;1}, {0}, "rbf", 0.5, "parameters", 0.1)', sheet, 4, 2));
    expectRelative([[byName.get("amplitude") ?? ""]], [[ROUND_TRIPPED.amplitude]], FITTED_TOLERANCE, "amplitude");
    expectRelative([[byName.get("log_marginal_likelihood") ?? ""]], [[ROUND_TRIPPED.likelihood]], LIKELIHOOD_TOLERANCE, "likelihood");
  });
});

describe("GPR fitting's first step and vanishing correlations", () => {
  it("never lengthens the first step, stopping where scikit-learn stops", () => {
    const byName = parametersOf(exactSpill('=GPR({0}, {1}, {0}, "rbf", , "parameters", 1, 45000)', [], 4, 2));
    const noise = byName.get("noise");
    assert.ok(typeof noise === "number" && noise < 1, `noise ${String(noise)} never left the start`);
    expectRelative([[noise]], [[FIRST_STEP.noise]], FIRST_STEP_TOLERANCE, "noise");
    expectRelative([[byName.get("log_marginal_likelihood") ?? ""]], [[FIRST_STEP.likelihood]], LIKELIHOOD_TOLERANCE, "likelihood");
  });

  it("fits the others where the length scale squared underflows to 0", () => {
    const byName = parametersOf(exactSpill('=GPR({0}, {1}, {0}, "rational_quadratic", 0.1, "parameters", 1E-200)', [], 5, 2));
    expectRelative([[byName.get("amplitude") ?? ""]], [[ONE_POINT.amplitude]], FITTED_TOLERANCE, "amplitude");
    expectRelative([[byName.get("log_marginal_likelihood") ?? ""]], [[ONE_POINT.likelihood]], LIKELIHOOD_TOLERANCE, "likelihood");
  });

  it("fits the amplitude where the distance between the points overflows", () => {
    const byName = parametersOf(exactSpill('=GPR({0;1E200}, {0;1}, {0}, "rbf", 0.5, "parameters")', [], 4, 2));
    expectRelative([[byName.get("amplitude") ?? ""]], [[FAR_APART.amplitude]], FITTED_TOLERANCE, "amplitude");
    expectRelative([[byName.get("log_marginal_likelihood") ?? ""]], [[FAR_APART.likelihood]], LIKELIHOOD_TOLERANCE, "likelihood");
  });
});

describe("GPR fitting at its edges", () => {
  it("follows the analytic gradient where differences of the likelihood would see none, as scikit-learn", () => {
    const byName = parametersOf(exactSpill('=GPR({0;0.0000001}, {0;1}, {0}, "rbf", 0, "parameters", , 1)', [], 4, 2));
    expectRelative([[byName.get("length_scale") ?? ""]], [[STEEP.lengthScale]], FITTED_TOLERANCE, "length scale");
    expectRelative([[byName.get("log_marginal_likelihood") ?? ""]], [[STEEP.likelihood]], LIKELIHOOD_TOLERANCE, "likelihood");
  });

  it("lengthens a step that leaves the slope steep, coming back from a bound as scikit-learn", () => {
    const byName = parametersOf(exactSpill('=GPR({0;0.00005}, {0;1}, {0}, "rbf", 0, "parameters")', [], 4, 2));
    expectRelative([[byName.get("amplitude") ?? ""]], [[LONG_WAY_BACK.amplitude]], FITTED_TOLERANCE, "amplitude");
    expectRelative([[byName.get("log_marginal_likelihood") ?? ""]], [[LONG_WAY_BACK.likelihood]], LIKELIHOOD_TOLERANCE, "likelihood");
  });

  it("stays at the start where scipy's projected-gradient test already holds there, as scikit-learn", () => {
    const byName = parametersOf(exactSpill('=GPR({0}, {1}, {0}, "rbf", , "parameters", 1, 100000)', [], 4, 2));
    assert.equal(byName.get("noise"), FLAT_START.noise);
    expectRelative([[byName.get("log_marginal_likelihood") ?? ""]], [[FLAT_START.likelihood]], LIKELIHOOD_TOLERANCE, "likelihood");
  });

  it("stays at the start where the slope along the first step overflows, as scikit-learn", () => {
    // 2α overflows, so the correlation is 1 and the length scale's gradient is near the largest double.
    const formula = '=GPR({0;1E154}, {1;1}, {0}, "rational_quadratic", 0.25, "parameters", , , 1E308)';
    const byName = parametersOf(exactSpill(formula, [], 5, 2));
    assert.deepEqual([byName.get("amplitude"), byName.get("length_scale")], [1, 1]);
    expectRelative([[byName.get("log_marginal_likelihood") ?? ""]], [[OVERFLOWING_SLOPE_LIKELIHOOD]], LIKELIHOOD_TOLERANCE, "likelihood");
  });

  it("fits every hyperparameter left out, stopping at scikit-learn's bound as scikit-learn does", () => {
    const byName = parametersOf(exactSpill(`=GPR(${X}, ${Y}, {2.5}, "rbf", , "parameters")`, [], 4, 2));
    const expected: [string, number][] = [
      ["amplitude", AT_BOUND.amplitude],
      ["length_scale", AT_BOUND.length_scale],
      ["noise", AT_BOUND.noise],
    ];
    expected.forEach(([name, value]) => expectRelative([[byName.get(name) ?? ""]], [[value]], FITTED_TOLERANCE, name));
    expectRelative([[byName.get("log_marginal_likelihood") ?? ""]], [[AT_BOUND.likelihood]], LIKELIHOOD_TOLERANCE, "likelihood");
    const prediction = exactSpill(`=GPR(${X}, ${Y}, {2.5})`, [], 1, 2);
    expectRelative(prediction, [AT_BOUND_PREDICTION], FITTED_TOLERANCE, "prediction");
  });

  it("answers #NUM! past the fitting limit when a hyperparameter is left out, and fits up to it", () => {
    const past = MAX_FITTED_POINTS + 1;
    const sheet: Cells = Array.from({ length: past }, (_, row) => [row, Math.sin(row)]);
    assert.equal(firstCell(`=GPR(S!A1:A${past}, S!B1:B${past}, {0.5}, "rbf", 0.1, , , 1)`, sheet), "#NUM!");
    assert.equal(typeof firstCell(`=GPR(S!A1:A${past}, S!B1:B${past}, {0.5}, "rbf", 0.1, , 2, 1)`, sheet), "number");
    const limit = MAX_FITTED_POINTS;
    assert.equal(typeof firstCell(`=GPR(S!A1:A${limit}, S!B1:B${limit}, {0.5}, "rbf", 0.1, , , 1)`, sheet), "number");
  });

  it("holds the hyperparameters given and fits only the rest", () => {
    const byName = parametersOf(exactSpill(`=GPR(${X}, ${Y}, {2.5}, "rational_quadratic", 0.01, "parameters", , 2)`, [], 5, 2));
    assert.equal(byName.get("amplitude"), Math.exp(Math.log(2)));
    assert.equal(byName.get("noise"), Math.exp(Math.log(0.01)));
    assert.notEqual(byName.get("length_scale"), 1);
    assert.notEqual(byName.get("alpha"), 1);
  });
});

const baseSeed = Number(process.env["GPR_FIT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 12;
const MIN_ROWS = 4;
const EXTRA_ROWS = 8;
const X_RANGE = 10;
const Y_RANGE = 20;
const HUNDREDTHS = 100;
const HALF = 0.5;
// The fit reports the likelihood of the very settings it prints, so only the last bits may differ.
const REPORTED_TOLERANCE = 1e-12;
// scikit-learn's bounds as the search reaches them, through its log/exp round trip.
const LOWER_BOUND = Math.exp(Math.log(1e-5));
const UPPER_BOUND = Math.exp(Math.log(1e5));
const KINDS = ['"rbf"', '"matern"', '"rational_quadratic"'];

const hundredths = (value: number): number => Math.round(value * HUNDREDTHS) / HUNDREDTHS;

const drawnSheet = (random: Random): Cells =>
  Array.from({ length: MIN_ROWS + Math.floor(random() * EXTRA_ROWS) }, () => [hundredths(random() * X_RANGE), hundredths((random() - HALF) * Y_RANGE)]);

interface Fitted {
  values: Map<CellValue, CellValue>;
  likelihood: number;
}

const ORDER = ["noise", "length_scale", "amplitude"];

/** The parameters spill's height: three hyperparameters, a shape but for the RBF, and the likelihood. */
const rowsOf = (kind: string): number => (kind === '"rbf"' ? 4 : 5);

const numberIn = (row: readonly (number | string)[], column: number): number => {
  const value = row[column];
  return typeof value === "number" ? value : Number.NaN;
};

/** The likelihood at `settings` from the fit itself, the doubles as they are: a formula would read them back
 *  through 15 significant digits and the log/exp round trip, which can move them. */
function likelihoodAt(kind: string, sheet: Cells, settings: Map<string, number>): number {
  const settingsLabel = JSON.stringify([...settings]);
  const kernel = KERNEL_KINDS.find((name) => `"${name}"` === kind);
  assert.ok(kernel !== undefined, `unknown kernel ${kind}`);
  const kernelSettings = {
    kind: kernel,
    amplitude: settings.get("amplitude") ?? Number.NaN,
    lengthScale: settings.get("length_scale") ?? Number.NaN,
    shape: settings.get("alpha") ?? DEFAULT_NU,
    noise: settings.get("noise") ?? Number.NaN,
  };
  const fit = gpFit(
    kernelSettings,
    sheet.map((row) => [numberIn(row, 0)]),
    sheet.map((row) => numberIn(row, 1)),
  );
  const value = isSpreadsheetErrorValue(fit) ? Number.NaN : fit.logMarginalLikelihood;
  assert.ok(Number.isFinite(value), `seed ${baseSeed}: ${kind} ${settingsLabel} gives ${String(value)}`);
  return value;
}

function fittedAt(kind: string, end: number, sheet: Cells): Fitted {
  const rows = exactSpill(`=GPR(S!A1:A${end}, S!B1:B${end}, {0}, ${kind}, , "parameters")`, sheet, rowsOf(kind), 2);
  const values = parametersOf(rows);
  const likelihood = values.get("log_marginal_likelihood");
  assert.ok(typeof likelihood === "number" && Number.isFinite(likelihood), `seed ${baseSeed}: fitted ${String(likelihood)}`);
  if (kind === '"matern"') assert.equal(values.get("nu"), DEFAULT_NU, `seed ${baseSeed}: Matérn's ν`);
  return { values, likelihood };
}

const freeNames = (kind: string): string[] => [...ORDER, ...(kind === '"rational_quadratic"' ? ["alpha"] : [])];

function numericSettings(fitted: Fitted, kind: string): Map<string, number> {
  return new Map(
    freeNames(kind).map((name) => {
      const value = fitted.values.get(name);
      assert.ok(typeof value === "number" && value >= LOWER_BOUND && value <= UPPER_BOUND, `seed ${baseSeed}: fitted ${name} ${String(value)}`);
      return [name, value];
    }),
  );
}

// The spill's names for the engine's free hyperparameters.
const SPILL_NAMES: Record<string, string> = { amplitude: "amplitude", shape: "alpha", lengthScale: "length_scale", noise: "noise" };

const kindOf = (kind: string): FittingTable["kind"] => KERNEL_KINDS.find((name) => `"${name}"` === kind) ?? "rbf";

const tableOf = (kind: string, sheet: Cells): FittingTable => ({
  kind: kindOf(kind),
  points: sheet.map((row) => [numberIn(row, 0)]),
  values: sheet.map((row) => numberIn(row, 1)),
});

/** The formula's fit checked against the search replayed: the same hyperparameters, and the rule it reports holding. */
function expectScipyStop(kind: string, sheet: Cells, label: string): ProjectedBfgsResult {
  const fitted = fittedAt(kind, sheet.length, sheet);
  recomputedLikelihood(kind, sheet, fitted);
  const { held, stop } = replayedStop(tableOf(kind, sheet));
  held.free.forEach((name, i) => assert.equal(fitted.values.get(SPILL_NAMES[name] ?? name), Math.exp(stop.x[i] ?? Number.NaN), `${label}: ${name}`));
  assert.equal(brokenStop(tableOf(kind, sheet)), null, label);
  return stop;
}

/** Every trial of a seed's generated tables checked as expectScipyStop checks one. */
const expectScipyStops = (seed: number): void =>
  forTrials(seed, TRIALS, (random) => {
    const sheet = drawnSheet(random);
    const kind = pick(random, KINDS);
    expectScipyStop(kind, sheet, `seed ${seed} ${kind}`);
  });

/** The likelihood recomputed at the fitted hyperparameters, checked to be the one the fit reports. */
function recomputedLikelihood(kind: string, sheet: Cells, fitted: Fitted): number {
  const recomputed = likelihoodAt(kind, sheet, numericSettings(fitted, kind));
  const gap = Math.abs(recomputed - fitted.likelihood);
  assert.ok(gap <= REPORTED_TOLERANCE * Math.abs(recomputed), `seed ${baseSeed} ${kind}: reported ${fitted.likelihood}, recomputed ${recomputed}`);
  return recomputed;
}

describe(`generated tables (seed ${baseSeed}; rerun with GPR_FIT_SEED=${baseSeed})`, () => {
  it("stops where scipy's L-BFGS-B rules stop the engine's search, the rule it reports holding there", () => {
    expectScipyStops(baseSeed);
  });

  it("would catch a fit that reports a likelihood its hyperparameters do not have", () => {
    // All but diagonal with variance 1, so no single move rises, but its likelihood is below the start's.
    const sheet: Cells = [
      [0, -1],
      [0.01, -1],
      [9, 1],
      [9.01, 1],
    ];
    const start = likelihoodAt('"rbf"', sheet, new Map(ORDER.map((name) => [name, 1])));
    const values = new Map<CellValue, CellValue>([
      ["noise", HALF],
      ["length_scale", LOWER_BOUND],
      ["amplitude", HALF],
    ]);
    assert.throws(() => recomputedLikelihood('"rbf"', sheet, { values, likelihood: start }), /reported/);
  });

  it("never ends below the likelihood at scikit-learn's start", () => {
    forTrials(baseSeed, TRIALS, (random) => {
      const sheet = drawnSheet(random);
      const kind = pick(random, KINDS);
      const start = new Map(freeNames(kind).map((name) => [name, 1]));
      const fitted = fittedAt(kind, sheet.length, sheet);
      assert.ok(recomputedLikelihood(kind, sheet, fitted) >= likelihoodAt(kind, sheet, start), `seed ${baseSeed} ${kind}`);
    });
  });
});

// Seeds whose generated tables stop short of the likelihood's maximum, by ftol, as scikit-learn's own fit often does.
const FTOL_SEEDS = [843496, 429727, 772305, 253729, 81179, 158066, 322834, 814841, 919943, 937480, 973061, 350855, 947310];

describe("GPR's stop on seeds whose fits fall short of a maximum", () => {
  it("stops by scipy's rules on each, the rule holding there", () => {
    FTOL_SEEDS.forEach(expectScipyStops);
  });
});

const column = (values: readonly number[], ys: readonly number[]): Cells => values.map((x, i) => [x, ys[i] ?? Number.NaN]);
// A table of each stopping rule: the projected gradient within gtol, a step within ftol, a line search that fails.
const GTOL_SHEET = column([4.99, 2.67, 9.17, 6.01], [-0.82, -5.37, 1.9, -0.48]);
const FTOL_SHEET = column([4.65, 9.35, 4.03, 8.7, 2.97, 5.71, 2.34, 8.58, 8.69], [-2.29, 4.92, 4.17, -3.55, -9.66, -8.41, 2.66, 9.08, -4.09]);
const LINE_SEARCH_SHEET = column([5.6, 2.23, 9.99, 7.44], [0.84, -7.02, 5.62, 4.39]);

describe("each of scipy's stopping rules at GPR's stop", () => {
  it("stops by gtol, ftol and a failed line search where each holds", () => {
    assert.equal(expectScipyStop('"rbf"', GTOL_SHEET, "gtol").stop, "gtol");
    assert.equal(expectScipyStop('"matern"', FTOL_SHEET, "ftol").stop, "ftol");
    assert.equal(expectScipyStop('"rational_quadratic"', LINE_SEARCH_SHEET, "line search").stop, "line search");
  });

  it("would catch a stop whose reported rule does not hold there", () => {
    const { objective, box, stop } = replayedStop(tableOf('"matern"', FTOL_SHEET));
    const { gradient } = objective([...stop.x]);
    assert.equal(ruleHolds(stop, gradient, box), true);
    assert.equal(ruleHolds({ ...stop, stop: "gtol" }, gradient, box), false, "gtol with the slope past it");
    assert.equal(ruleHolds({ ...stop, previousValue: stop.value + 1 }, gradient, box), false, "ftol past a whole unit");
    assert.equal(ruleHolds({ ...stop, previousValue: null }, gradient, box), false, "ftol without a step");
    assert.equal(ruleHolds({ ...stop, stop: "line search" }, gradient, box), false, "an unsettled stop reported settled");
    const atGtol = replayedStop(tableOf('"rbf"', GTOL_SHEET));
    const gtolGradient = atGtol.objective([...atGtol.stop.x]).gradient;
    assert.equal(ruleHolds({ ...atGtol.stop, stop: "budget", settled: false }, gtolGradient, atGtol.box), false, "unsettled within gtol");
  });
});
