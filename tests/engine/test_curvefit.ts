// CURVEFIT, which Excel and Google Sheets do not have. Checked against scipy's curve_fit
// (fixtures/curvefit-reference.json, from tests/tools/generate_curvefit_reference.py): the estimates and
// standard errors at scipy's converged optimum, and a residual sum of squares no worse than scipy's with its
// default tolerances. Then the argument rules both ways, and generated properties, which print their seed;
// rerun one with CURVEFIT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { seededRandom, type Random } from "./seededRandom.ts";
import { curveAt, CURVE_MODELS, MODEL_NAMES, type CurveModel, type ModelName } from "../../src/engine/functions/curvefit-models.ts";
import { curveFitTable, standardErrors } from "../../src/engine/functions/curvefit-math.ts";
import { defaultStart } from "../../src/engine/functions/curvefit-starts.ts";
import { singularValueDecomposition } from "../../src/engine/functions/svd-math.ts";
import { evaluationBudget, leastSquares, type LeastSquaresFit, type ResidualsAt } from "../../src/engine/functions/levenberg-marquardt.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

// The engine settles tighter than scipy's defaults, so its estimates sit at the converged optimum; scipy's
// standard errors come from a one-sided Jacobian, the engine's from a central one.
const ESTIMATE_TOLERANCE = 1e-6;
const ERROR_TOLERANCE = 1e-5;
// An exact fit's standard errors are rounding: compared to this share of the estimate's size.
const ROUNDING_FLOOR = 1e-9;
const SUM_TOLERANCE = 1e-9;

interface ReferenceCase {
  model: string;
  formula: string;
  rows: number[][];
  names: string[];
  optimum: number[];
  errors: number[];
  defaultSum: number;
  optimumSum: number;
}

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");
const isStrings = (value: unknown): value is string[] => Array.isArray(value) && value.every((cell) => typeof cell === "string");

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) &&
  typeof Reflect.get(value, "model") === "string" &&
  typeof Reflect.get(value, "formula") === "string" &&
  Array.isArray(Reflect.get(value, "rows")) &&
  isStrings(Reflect.get(value, "names")) &&
  isNumbers(Reflect.get(value, "optimum")) &&
  isNumbers(Reflect.get(value, "errors")) &&
  typeof Reflect.get(value, "defaultSum") === "number";

const cases = referenceCases("curvefit-reference.json", isReferenceCase);

const isModelName = (name: string): name is ModelName => MODEL_NAMES.some((model) => model === name);

// The fixture's LAMBDA models, as the generator writes them in Python.
const LAMBDA_CURVES: Readonly<Record<string, (x: number, p: readonly number[]) => number>> = {
  michaelis_menten: (x, [vmax = 0, km = 0]) => (vmax * x) / (km + x),
  sine: (x, [a = 0, w = 0, c = 0]) => a * Math.sin(w * x) + c,
};

function residualSum({ model, rows }: ReferenceCase, parameters: number[]): number {
  const at = isModelName(model) ? CURVE_MODELS[model].at : LAMBDA_CURVES[model];
  assert.ok(at, `a curve for ${model}`);
  return rows.reduce((sum, [y = 0, x = 0]) => sum + (at(x, parameters) - y) ** 2, 0);
}

const near = (actual: CellValue | undefined, expected: number, tolerance: number, floor: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= tolerance * Math.abs(expected) + floor;

function expectCase(reference: ReferenceCase): void {
  const [header, ...rows] = spilledBeside(reference.formula, reference.rows);
  assert.deepEqual(header, ["parameter", "estimate", "std err"], reference.formula);
  assert.deepEqual(
    rows.map((row) => row[0]),
    reference.names,
    reference.formula,
  );
  reference.optimum.forEach((expected, j) => {
    const [estimate, error, scale] = [rows[j]?.[1], rows[j]?.[2], Math.max(1, Math.abs(expected))];
    assert.ok(
      near(estimate, expected, ESTIMATE_TOLERANCE, ESTIMATE_TOLERANCE * (reference.errors[j] ?? 0)),
      `${reference.formula} ${reference.names[j]}: ${String(estimate)}`,
    );
    assert.ok(
      near(error, reference.errors[j] ?? 0, ERROR_TOLERANCE, ROUNDING_FLOOR * scale),
      `${reference.formula} se ${reference.names[j]}: ${String(error)}`,
    );
  });
  const sum = residualSum(
    reference,
    rows.map((row) => Number(row[1])),
  );
  // Exact data leave both sums at rounding: a residual of one ε of the largest y at each point.
  const rounding = reference.rows.reduce((total, [y = 0]) => total + (Number.EPSILON * Math.abs(y)) ** 2, 0);
  assert.ok(sum <= reference.defaultSum * (1 + SUM_TOLERANCE) + rounding, `${reference.formula}: ${sum} > ${reference.defaultSum}`);
}

describe("against scipy's curve_fit", () => {
  it("gives the converged optimum's estimates and standard errors, and a sum of squares no worse than scipy's, for every case", () => {
    cases.forEach(expectCase);
  });

  it("covers every named model and a LAMBDA, each from a given start and from its own", () => {
    [...MODEL_NAMES, "michaelis_menten"].forEach((model) => {
      const ofModel = cases.filter((reference) => reference.model === model);
      assert.ok(ofModel.some(({ formula }) => formula.endsWith("})")));
      assert.ok(ofModel.some(({ formula }) => !formula.endsWith("})")));
    });
    assert.ok(cases.some(({ model }) => model === "sine"));
  });
});

const ISSUE_EXP = [1.0, 2.7, 7.4, 20.1, 54.6, 148.4].map((y, x) => [y, x]);
const ISSUE_LOGISTIC = Array.from({ length: 10 }, (_, x) => [10 / (1 + Math.exp(-(x - 5))), x]);
const rounded = (table: CellValue[][], digits: number): CellValue[][] =>
  table.map((row) => row.map((cell) => (typeof cell === "number" ? Number(cell.toFixed(digits)) : cell)));

describe("the issue's examples", () => {
  it("fits the exponential from (1, 1): a 1.000955 (0.000837), b 0.999790 (0.000172)", () => {
    assert.deepEqual(rounded(spilledBeside('=CURVEFIT(A1:A6,B1:B6,"exp",{1,1})', ISSUE_EXP), 6), [
      ["parameter", "estimate", "std err"],
      ["a", 1.000955, 0.000837],
      ["b", 0.99979, 0.000172],
    ]);
  });

  it("fits the logistic from (8, 0.5, 4): L 10, k 1, x0 5", () => {
    const table = rounded(spilledBeside('=CURVEFIT(A1:A10,B1:B10,"logistic",{8,0.5,4})', ISSUE_LOGISTIC), 9);
    assert.deepEqual(table, [
      ["parameter", "estimate", "std err"],
      ["L", 10, 0],
      ["k", 1, 0],
      ["x0", 5, 0],
    ]);
  });
});

const exp = (formula: string): CellValue[][] => spilledBeside(formula, ISSUE_EXP);

describe("CURVEFIT's arguments", () => {
  it("reads the model in any case, from a cell, and as a LAMBDA giving the same curve", () => {
    const named = exp('=CURVEFIT(A1:A6,B1:B6,"exp",{1,1})');
    assert.deepEqual(exp('=CURVEFIT(A1:A6,B1:B6,"EXP",{1,1})'), named);
    assert.deepEqual(exp("=CURVEFIT(A1:A6,B1:B6,LAMBDA(x,a,b,a*EXP(b*x)),{1,1})"), named);
    assert.deepEqual(
      exp("=CURVEFIT(A1:A6,B1:B6,LAMBDA(x,a,b,a*EXP(b*x)),{1;1})").map((row) => row[0]),
      ["parameter", "a", "b"],
    );
    assert.deepEqual(exp("=LET(f,LAMBDA(x,a,b,a*EXP(b*x)),CURVEFIT(A1:A6,B1:B6,f,{1,1}))"), named);
  });

  it("starts a LAMBDA from 1s, as scipy does without p0", () => {
    assert.deepEqual(exp("=CURVEFIT(A1:A6,B1:B6,LAMBDA(x,a,b,a*EXP(b*x)))"), exp('=CURVEFIT(A1:A6,B1:B6,"exp",{1,1})'));
  });

  it("is #VALUE! for a model that is none of the names, a LAMBDA with no parameter after x, or a function name", () => {
    ['"exponential"', "1", "TRUE", "LAMBDA(x,x*2)", "EXP", ""].forEach((model) =>
      assert.deepEqual(exp(`=CURVEFIT(A1:A6,B1:B6,${model})`), [["#VALUE!"]], model),
    );
  });

  it("is #VALUE! for an initial of the wrong count or holding text, and passes an error on", () => {
    ["{1}", "{1,1,1}", '{1,"a"}'].forEach((initial) => assert.deepEqual(exp(`=CURVEFIT(A1:A6,B1:B6,"exp",${initial})`), [["#VALUE!"]], initial));
    assert.deepEqual(exp('=CURVEFIT(A1:A6,B1:B6,"exp",{1,#N/A})'), [["#N/A"]]);
  });

  it("reads the data as LINEST does, with one x variable", () => {
    assert.deepEqual(exp('=CURVEFIT(A1:A6,B1:B5,"exp")'), [["#REF!"]]);
    assert.deepEqual(exp('=CURVEFIT(A1:A6,A1:B6,"exp")'), [["#VALUE!"]]);
    assert.deepEqual(
      spilledBeside('=CURVEFIT(A1:A3,B1:B3,"exp")', [
        [1, 0],
        ["a", 1],
        [3, 2],
      ]),
      [["#VALUE!"]],
    );
    assert.deepEqual(exp('=CURVEFIT(TRANSPOSE(A1:A6),TRANSPOSE(B1:B6),"exp",{1,1})'), exp('=CURVEFIT(A1:A6,B1:B6,"exp",{1,1})'));
  });
});

describe("CURVEFIT's arguments", () => {
  it("is #NUM! with fewer points than parameters, and gives #DIV/0! errors with as many", () => {
    assert.deepEqual(
      spilledBeside('=CURVEFIT(A1:A2,B1:B2,"logistic")', [
        [1, 0],
        [2, 1],
      ]),
      [["#NUM!"]],
    );
    const [, ...rows] = spilledBeside('=CURVEFIT(A1:A2,B1:B2,"exp")', [
      [1, 0],
      [3, 1],
    ]);
    assert.deepEqual(
      rows.map((row) => row[2]),
      ["#DIV/0!", "#DIV/0!"],
    );
    assert.ok(near(rows[0]?.[1], 1, ESTIMATE_TOLERANCE, 0) && near(rows[1]?.[1], Math.log(3), ESTIMATE_TOLERANCE, 0));
  });

  it("passes on a LAMBDA's error at the start, reads text as #VALUE!, and a curve that is no finite number as #NUM!", () => {
    assert.deepEqual(exp("=CURVEFIT(A1:A6,B1:B6,LAMBDA(x,a,a/0*x))"), [["#DIV/0!"]]);
    assert.deepEqual(exp('=CURVEFIT(A1:A6,B1:B6,LAMBDA(x,a,"y"))'), [["#VALUE!"]]);
    assert.deepEqual(exp("=CURVEFIT(A1:A6,B1:B6,LAMBDA(x,a,{1;2}*a))"), [["#VALUE!"]]);
    assert.deepEqual(exp('=CURVEFIT(A1:A6,B1:B6,"exp",{1,1000})'), [["#NUM!"]]);
  });

  it("reads one number from a LAMBDA as the curve at every x", () => {
    const [, [, mean]] = exp("=CURVEFIT(A1:A6,B1:B6,LAMBDA(x,a,a))") as [CellValue[], CellValue[]];
    assert.ok(near(mean, ISSUE_EXP.reduce((sum, [y = 0]) => sum + y, 0) / ISSUE_EXP.length, ESTIMATE_TOLERANCE, 0));
  });

  it("gives #NUM! standard errors where two parameters cannot be told apart, and #NUM! where the fit never settles", () => {
    const [, ...rows] = exp("=CURVEFIT(A1:A6,B1:B6,LAMBDA(x,a,b,(a+b)*x))");
    assert.deepEqual(
      rows.map((row) => row[2]),
      ["#NUM!", "#NUM!"],
    );
    // The sum falls toward 0 only as a runs off to infinity, by the same share every step.
    const zeros = [0, 1, 2].map((x) => [0, x]);
    assert.deepEqual(spilledBeside("=CURVEFIT(A1:A3,B1:B3,LAMBDA(x,a,x*0+1/(1+ABS(a))))", zeros), [["#NUM!"]]);
  });
});

// Falls toward 0 only as a runs off to infinity, by the same share every step.
const drifting: ResidualsAt = ([a = 0]) => [1 / (1 + Math.abs(a))];
const fitOf = (residuals: number[], jacobian: number[][]): LeastSquaresFit => ({ parameters: jacobian.map(() => 1), residuals, jacobian, evaluations: 1 });

describe("the least-squares rules", () => {
  it("does not settle where only the damping holds its steps short, in a narrow valley far from the least squares", () => {
    // Exact logistic data with every point below the turn, so L and x0 trade off along a narrow valley.
    const truth = [37.39142598910257, 2.887060495093465, 6.832286117598414];
    const xs = [5.8014871925115585, 6.390782450325787, 0.5779382726177573, 0.43551130220294, 1.4041799097321928, 1.0424808110110462];
    const ys = curveAt(CURVE_MODELS.logistic, xs, truth);
    const fit = leastSquares(
      (parameters) => curveAt(CURVE_MODELS.logistic, xs, parameters).map((value, row) => value - (ys[row] ?? 0)),
      defaultStart("logistic", xs, ys),
    );
    assert.ok(isSpreadsheetErrorValue(fit) || truth.every((expected, j) => near(fit.parameters[j], expected, ESTIMATE_TOLERANCE, ESTIMATE_TOLERANCE)));
  });

  it("counts its work in model evaluations and stops within the budget when it never settles", () => {
    const counted = { steps: 0 };
    assert.equal(
      leastSquares(drifting, [1], (steps) => {
        counted.steps += steps;
      }),
      NUM_ERROR,
    );
    assert.ok(counted.steps > 0 && counted.steps <= evaluationBudget(1), String(counted.steps));
  });

  it("is #NUM! where the model fails at the start or around it", () => {
    assert.equal(
      leastSquares(() => null, [1]),
      NUM_ERROR,
    );
    assert.equal(
      leastSquares(([a = 0]) => (a === 1 ? [a] : null), [1]),
      NUM_ERROR,
    );
  });

  it("answers the start at once where the fit is exact there", () => {
    const fit = leastSquares(([a = 0]) => [a - 2], [2]);
    assert.ok(!isSpreadsheetErrorValue(fit));
    assert.deepEqual(fit.parameters, [2]);
  });
});

describe("the least-squares rules", () => {
  it("gives errors of #DIV/0! with no degrees of freedom and #NUM! for a singular JᵀJ", () => {
    assert.deepEqual(
      standardErrors(
        fitOf(
          [1, 2],
          [
            [1, 0],
            [0, 1],
          ],
        ),
      ),
      [DIV_ZERO_ERROR, DIV_ZERO_ERROR],
    );
    assert.deepEqual(
      standardErrors(
        fitOf(
          [1, 2, 3],
          [
            [1, 2, 3],
            [2, 4, 6],
          ],
        ),
      ),
      [NUM_ERROR, NUM_ERROR],
    );
    assert.deepEqual(curveFitTable(["a"], fitOf([1, 1], [[1, 1]]))[1], ["a", 1, Math.sqrt(2 / 2)]);
  });
});

// Parameters of each model whose curve is well determined over x in [0, 10]: an exponential whose rate is
// far enough from 0 to tell from a line, a logistic or Gompertz curve that turns inside the range.
const TRUTHS: Readonly<Record<ModelName, (random: Random) => number[]>> = {
  exp: (random) => [signed(random, 0.5, 5), signed(random, 0.1, 0.8)],
  exp_offset: (random) => [signed(random, 1, 10), signed(random, 0.1, 0.8), uniform(random, -5, 5)],
  power: (random) => [signed(random, 0.5, 5), uniform(random, -2, 3)],
  logistic: (random) => [uniform(random, 1, 100), signed(random, 0.5, 3), uniform(random, 3, 7)],
  gompertz: (random) => [uniform(random, 1, 100), uniform(random, 1, 8), uniform(random, 0.3, 1.5)],
};
const X_SPAN = 10;
const POWER_LEAST_X = 0.2;
const PROPERTY_ROUNDS = 40;

function uniform(random: Random, low: number, high: number): number {
  return low + (high - low) * random();
}

function signed(random: Random, low: number, high: number): number {
  return (random() < 0.5 ? -1 : 1) * uniform(random, low, high);
}

// How loosely exact data may pin the parameters and still be required to give them back: the condition number of
// the Jacobian at the true parameters, each column scaled by 1 + |p|, the units the estimates are checked in. Past
// it, scipy's curve_fit from the same start runs out of its default budget as often as CURVEFIT does; this sits a
// decade under the least condition either was seen to fail at (plans/fix-1442-curvefit-generated-data.md).
const WELL_CONDITIONED = 1e2;

/** The Jacobian's column for the jth parameter at `truth`, by central differences, scaled by 1 + |p|. */
function scaledColumn(model: CurveModel, xs: number[], truth: number[], j: number): number[] {
  const scale = 1 + Math.abs(truth[j] ?? 0);
  const step = Math.cbrt(Number.EPSILON) * scale;
  const [ahead, behind] = [step, -step].map((change) =>
    curveAt(
      model,
      xs,
      truth.map((value, index) => (index === j ? value + change : value)),
    ),
  );
  return (ahead ?? []).map((value, row) => ((value - (behind?.[row] ?? 0)) / (2 * step)) * scale);
}

/** The scaled Jacobian's largest singular value over its least; infinite when the least is 0. */
function conditionAt(model: CurveModel, xs: number[], truth: number[]): number {
  const columns = truth.map((_, j) => scaledColumn(model, xs, truth, j));
  const svd = singularValueDecomposition(xs.map((_, row) => columns.map((column) => column[row] ?? 0)));
  if (isSpreadsheetErrorValue(svd)) return Number.POSITIVE_INFINITY;
  return (svd.values[0] ?? 0) / (svd.values.at(-1) ?? 0);
}

interface GeneratedCase {
  name: ModelName;
  truth: number[];
  xs: number[];
}

function generatedCase(random: Random, name: ModelName): GeneratedCase {
  const truth = TRUTHS[name](random);
  const xs = Array.from({ length: 6 + Math.floor(random() * 20) }, () => uniform(random, name === "power" ? POWER_LEAST_X : 0, X_SPAN));
  return { name, truth, xs };
}

/** Fits the case's exact data from the model's default start; whether the data pin the parameters well. */
function fitExact({ name, truth, xs }: GeneratedCase): { fit: LeastSquaresFit | SpreadsheetError; wellConditioned: boolean } {
  const model = CURVE_MODELS[name];
  const ys = curveAt(model, xs, truth);
  const fit = leastSquares((parameters) => curveAt(model, xs, parameters).map((value, row) => value - (ys[row] ?? 0)), defaultStart(name, xs, ys));
  return { fit, wellConditioned: conditionAt(model, xs, truth) <= WELL_CONDITIONED };
}

const baseSeed = Number(process.env["CURVEFIT_SEED"] ?? Date.now() % 1_000_000);

describe(`generated data (seed ${baseSeed}; rerun with CURVEFIT_SEED=${baseSeed})`, () => {
  it("gives back each named model's parameters from exact data and its own default start, or #NUM!, never others; always where the data pin them well", () => {
    const random = seededRandom(baseSeed);
    const wellConditioned = new Set<ModelName>();
    Array.from({ length: PROPERTY_ROUNDS }).forEach(() =>
      MODEL_NAMES.forEach((name) => {
        const generated = generatedCase(random, name);
        const { fit, wellConditioned: pinned } = fitExact(generated);
        const label = `${name} ${generated.truth.join(",")} at ${generated.xs.join(",")}`;
        if (pinned) wellConditioned.add(name);
        assert.ok(!pinned || !isSpreadsheetErrorValue(fit), label);
        if (isSpreadsheetErrorValue(fit)) return;
        generated.truth.forEach((expected, j) => assert.ok(near(fit.parameters[j], expected, ESTIMATE_TOLERANCE, ESTIMATE_TOLERANCE), label));
        assert.ok(fit.evaluations <= evaluationBudget(generated.truth.length));
      }),
    );
    assert.deepEqual(
      MODEL_NAMES.filter((name) => !wellConditioned.has(name)),
      [],
    );
  });
});
