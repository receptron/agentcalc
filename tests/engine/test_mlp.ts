// MLP and MLP.PREDICT against scikit-learn 1.10's MLPClassifier / MLPRegressor(solver="lbfgs") and L-BFGS-B against scipy
// 1.18's (fixtures/mlp-reference.json, from tests/tools/generate_mlp_reference.py): the loss and gradient at the start, the
// trained weights, loss, iterations and convergence, the predictions; then the formulas' parts, arguments and refusals.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { referenceCases } from "./referenceFixture.ts";
import { field, isMatrix, isNumbers } from "./fixtureGuards.ts";
import { spilledBeside, spilledBlockBeside, spilledColumnBeside } from "./formulaAnswers.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { lbfgsb, type ValueAndGradient } from "../../src/engine/functions/lbfgsb-math.ts";
import {
  ACTIVATIONS,
  fitMlp,
  lossAndGradient,
  MAX_ITERATIONS,
  parameterCount,
  type Activation,
  type MlpFit,
  type Network,
} from "../../src/engine/functions/mlp-math.ts";
import {
  hiddenSizes,
  isWithinBounds,
  MAX_WEIGHTS,
  MAX_WORK,
  mlpPrediction,
  networkOf,
  plannedFit,
  startingWeights,
  workOf,
  type Outcome,
} from "../../src/engine/functions/mlp-table-math.ts";
import type { Read } from "../../src/engine/functions/table-args.ts";
import { MAX_TABLE_CELLS } from "../../src/engine/cellArray.ts";
import { NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";

interface MlpCase {
  name: string;
  x: number[][];
  y: number[];
  new_x: number[][];
  hidden: number[];
  activation: string;
  task: string;
  weights: number[];
  max_iter: number;
  trained: number[];
  loss: number;
  n_iter: number;
  converged: boolean;
  predict: number[];
  proba?: number[][];
  start_loss: number;
  start_gradient: number[];
}

interface OptimizerCase {
  name: string;
  x0: number[];
  maxiter: number;
  x: number[];
  fun: number;
  nit: number;
  success: boolean;
  after?: number;
  lie?: number;
}

const isMlpCase = (value: unknown): value is MlpCase =>
  typeof value === "object" &&
  value !== null &&
  ["name", "activation", "task"].every((key) => typeof field(value, key) === "string") &&
  ["x", "new_x"].every((key) => isMatrix(field(value, key))) &&
  ["y", "hidden", "weights", "trained", "predict", "start_gradient"].every((key) => isNumbers(field(value, key))) &&
  ["max_iter", "loss", "n_iter", "start_loss"].every((key) => typeof field(value, key) === "number") &&
  typeof field(value, "converged") === "boolean" &&
  (field(value, "proba") === undefined || isMatrix(field(value, "proba")));

const isOptimizerCase = (value: unknown): value is OptimizerCase =>
  typeof value === "object" &&
  value !== null &&
  typeof field(value, "name") === "string" &&
  isNumbers(field(value, "x0")) &&
  isNumbers(field(value, "x")) &&
  ["maxiter", "fun", "nit"].every((key) => typeof field(value, key) === "number") &&
  typeof field(value, "success") === "boolean" &&
  ["after", "lie"].every((key) => field(value, key) === undefined || typeof field(value, key) === "number");

const CASES = referenceCases("mlp-reference.json", isMlpCase);
const OPTIMIZER_CASES = ((): OptimizerCase[] => {
  const parsed: unknown = JSON.parse(readFileSync(new URL("./fixtures/mlp-reference.json", import.meta.url), "utf8"));
  const listed: unknown = typeof parsed === "object" && parsed !== null ? Reflect.get(parsed, "optimizer") : undefined;
  assert.ok(Array.isArray(listed) && listed.length > 0 && listed.every(isOptimizerCase), "mlp-reference.json holds optimizer cases");
  return listed.filter(isOptimizerCase);
})();

// Rounding apart, relative to a value's size past 1, then absolute below it.
const TOLERANCE = 1e-9;
const close = (actual: number, expected: number): boolean => Math.abs(actual - expected) <= TOLERANCE * Math.max(1, Math.abs(expected));
const assertClose = (actual: readonly number[], expected: readonly number[], what: string): void => {
  assert.equal(actual.length, expected.length, `${what}: length`);
  actual.forEach((value, i) => assert.ok(close(value, expected[i] ?? NaN), `${what}[${i}]: ${value} vs ${expected[i]}`));
};

/** The cells as numbers, failing unless every one is a number. */
function numbersOf(cells: readonly CellValue[], what: string): number[] {
  const values = cells.filter((cell): cell is number => typeof cell === "number");
  assert.equal(values.length, cells.length, `${what}: every cell a number`);
  return values;
}

const isActivation = (word: string): word is Activation => ACTIVATIONS.some((each) => each === word);
const activationOf = (word: string): Activation => {
  assert.ok(isActivation(word), word);
  return word;
};

/** The case's network and training targets, coded as the engine codes the classes 0, 1, … */
function setUpOf(c: MlpCase): { network: Network; y: number[][] } {
  const classes = [...new Set(c.y)].sort((a, b) => a - b);
  const y =
    c.task === "regression"
      ? c.y.map((value) => [value])
      : classes.length === 2
        ? c.y.map((code) => [code === classes[1] ? 1 : 0])
        : c.y.map((code) => classes.map((k) => (k === code ? 1 : 0)));
  return { network: networkOf(c.x[0]?.length ?? 0, c.hidden, c.task === "regression" ? null : classes, activationOf(c.activation)), y };
}

describe("MLP's network against scikit-learn", () => {
  it("covers every activation, both tasks, two classes and more, two hidden layers, caps and a start at rest", () => {
    ACTIVATIONS.forEach((activation) =>
      assert.ok(
        CASES.some((c) => c.activation === activation && c.max_iter === MAX_ITERATIONS),
        activation,
      ),
    );
    assert.ok(CASES.some((c) => c.task === "regression") && CASES.some((c) => c.proba && (c.proba[0]?.length ?? 0) > 2));
    assert.ok(CASES.some((c) => c.hidden.length > 1));
    [1, 2, 5, 12].forEach((cap) =>
      assert.ok(
        CASES.some((c) => c.max_iter === cap && c.n_iter === cap && !c.converged),
        `max_iter ${cap}`,
      ),
    );
    assert.ok(CASES.some((c) => c.n_iter === 0 && c.converged));
    ["a trial step whose loss overflows", "two classes started saturated", "three classes started saturated", "a ReLU exactly at 0"].forEach((name) =>
      assert.ok(
        CASES.some((c) => c.name === name),
        name,
      ),
    );
    assert.equal(MAX_ITERATIONS, 200);
  });

  CASES.forEach((c) => {
    it(`${c.name}: the loss and gradient at the start`, () => {
      const { network, y } = setUpOf(c);
      const start = lossAndGradient(c.x, y, network, c.weights);
      assertClose([start.value], [c.start_loss], "loss");
      assertClose(start.gradient, c.start_gradient, "gradient");
    });
  });

  CASES.forEach((c) => {
    it(`${c.name}: the trained weights, loss, iterations and convergence`, () => {
      const { network, y } = setUpOf(c);
      const fit = fitMlp(c.x, y, network, c.weights, c.max_iter);
      assert.equal(fit.iterations, c.n_iter, "n_iter");
      assert.equal(fit.converged, c.converged, "converged");
      assertClose(fit.weights, c.trained, "weights");
      assertClose([fit.loss], [c.loss], "loss");
    });
  });
});

const QUARTIC = 0.1;

function rosenbrock(x: number[]): ValueAndGradient {
  const gradient = x.map(() => 0);
  const value = x.slice(1).reduce((sum, next, i) => {
    const [at, a] = [x[i] ?? 0, next - (x[i] ?? 0) ** 2];
    gradient[i] = (gradient[i] ?? 0) - 400 * at * a - 2 * (1 - at);
    gradient[i + 1] = (gradient[i + 1] ?? 0) + 200 * a;
    return sum + 100 * a ** 2 + (1 - at) ** 2;
  }, 0);
  return { value, gradient };
}

/** x·x, or a quartic bowl, its gradient told truly for `after` calls and pushed outward by `lie` after, as the generator's. */
function lyingSlope(after: number, lie: number, quartic: boolean): (x: number[]) => ValueAndGradient {
  const calls = { count: 0 };
  return (x) => {
    calls.count += 1;
    const push = calls.count <= after ? 0 : lie;
    const total = x.reduce((sum, value) => sum + value, 0);
    const value = quartic ? x.reduce((sum, v, i) => sum + (i + 1) * (v - 1) ** 2, 0) + QUARTIC * total ** 4 : x.reduce((sum, v) => sum + v * v, 0);
    const slope = (v: number, i: number): number => (quartic ? 2 * (i + 1) * (v - 1) + 4 * QUARTIC * total ** 3 : 2 * v);
    return { value, gradient: x.map((v, i) => slope(v, i) + push * Math.sign(v)) };
  };
}

const functionOf = ({ name, after, lie }: OptimizerCase): ((x: number[]) => ValueAndGradient) =>
  name === "rosenbrock" ? rosenbrock : lyingSlope(after ?? 0, lie ?? 0, name === "lying quartic");

describe("L-BFGS-B against scipy's", () => {
  it("covers stops by maxiter, convergence past the memory, a cap at the converging iteration and failed line searches", () => {
    assert.ok(OPTIMIZER_CASES.some((c) => c.success && c.nit > 10));
    assert.ok(OPTIMIZER_CASES.some((c) => !c.success && c.nit === c.maxiter));
    assert.ok(OPTIMIZER_CASES.some((c) => OPTIMIZER_CASES.some((d) => d.success && d.x0.join() === c.x0.join() && d.nit === c.maxiter && !c.success)));
    ["lying slope", "lying quartic"].forEach((name) =>
      assert.ok(
        OPTIMIZER_CASES.some((c) => c.name === name && !c.success && c.nit < c.maxiter),
        name,
      ),
    );
  });

  OPTIMIZER_CASES.forEach((c) => {
    it(`${c.name} from ${c.x0.length} variables, maxiter ${c.maxiter}`, () => {
      const result = lbfgsb(functionOf(c), c.x0, { maxIterations: c.maxiter, gtol: 1e-4 });
      assert.equal(result.iterations, c.nit, "nit");
      assert.equal(result.converged, c.success, "success");
      assertClose(result.x, c.x, "x");
      assertClose([result.value], [c.fun], "fun");
    });
  });
});

const letter = (index: number): string => String.fromCharCode("A".charCodeAt(0) + index);
const TEXT_CLASSES = ["ant", "bee", "cat"];

/** A case laid out as a sheet: x, then y (as text classes when `asText`), the starting weights, then new_x; and the ranges. */
function sheetOf(c: MlpCase, asText: boolean): { rows: StoredCellValue[][]; ranges: string[] } {
  const width = c.x[0]?.length ?? 0;
  const height = Math.max(c.x.length, c.weights.length, c.new_x.length);
  const label = (code: number): StoredCellValue => (asText ? (TEXT_CLASSES[code] ?? "") : code);
  const rows = Array.from({ length: height }, (_, r): StoredCellValue[] => [
    ...(c.x[r] ?? Array.from({ length: width }, () => "")),
    r < c.y.length ? label(c.y[r] ?? 0) : "",
    c.weights[r] ?? "",
    ...(c.new_x[r] ?? Array.from({ length: width }, () => "")),
  ]);
  const ranges = [
    `${letter(0)}1:${letter(width - 1)}${c.x.length}`,
    `${letter(width)}1:${letter(width)}${c.y.length}`,
    `${letter(width + 1)}1:${letter(width + 1)}${c.weights.length}`,
    `${letter(width + 2)}1:${letter(2 * width + 1)}${c.new_x.length}`,
  ];
  return { rows, ranges };
}

const hiddenOf = (c: MlpCase): string => `{${c.hidden.join(",")}}`;
const FULL_CASES = CASES.filter((c) => c.max_iter === MAX_ITERATIONS);

describe("MLP and MLP.PREDICT as formulas", () => {
  FULL_CASES.forEach((c) => {
    it(`${c.name}: predicts as scikit-learn does`, () => {
      const asText = c.task === "classification";
      const { rows, ranges } = sheetOf(c, asText);
      const [x, y, w, newX] = ranges;
      const settings = `"${c.activation}"`;
      const task = c.task === "regression" ? ',"regression"' : "";
      const predicted = spilledColumnBeside(`=MLP.PREDICT(${x},${y},${hiddenOf(c)},${w},${newX},${settings},"predict"${task})`, rows);
      const expected = c.predict.map((value) => (asText ? (TEXT_CLASSES[value] ?? "") : value));
      assert.equal(predicted.length, expected.length, "predict length");
      if (c.task === "regression") assertClose(numbersOf(predicted, "predict"), expected.map(Number), "predict");
      else assert.deepEqual(predicted, expected);
      if (!c.proba) return;
      const proba = spilledBlockBeside(`=MLP.PREDICT(${x},${y},${hiddenOf(c)},${w},${newX},${settings},"proba")`, rows);
      const width = c.proba[0]?.length ?? 0;
      assert.equal(proba.length, c.proba.length + 1, "proba height");
      assert.deepEqual(proba[0], TEXT_CLASSES.slice(0, width));
      proba.slice(1).forEach((row, i) => assertClose(numbersOf(row, `proba row ${i}`), c.proba?.[i] ?? [], `proba row ${i}`));
    });
  });

  const [first] = FULL_CASES;
  it("spills the trained weights by default, and the loss, iterations and convergence by part", () => {
    assert.ok(first);
    const { rows, ranges } = sheetOf(first, false);
    const [x, y, w] = ranges;
    const call = (part: string): CellValue[] => spilledColumnBeside(`=MLP(${x},${y},${hiddenOf(first)},${w},"${first.activation}"${part})`, rows);
    const weights = call("");
    assert.equal(weights.length, first.trained.length);
    assertClose(numbersOf(weights, "weights"), first.trained, "weights");
    const loss = call(',"loss"');
    assert.equal(loss.length, 1);
    assertClose(numbersOf(loss, "loss"), [first.loss], "loss");
    assert.deepEqual(call(',"n_iter"'), [first.n_iter]);
    assert.deepEqual(call(',"converged"'), [first.converged]);
  });
});

const TRAINING: StoredCellValue[][] = [
  [0, 0, "no", 0.1],
  [1, 0, "yes", -0.2],
  [0, 1, "yes", 0.3],
  [1, 1, "no", 0.05],
  [2, 1, "yes", -0.1],
  ["", "", "", 0.2],
  ["", "", "", 0.15],
  ["", "", "", -0.3],
  ["", "", "", 0.25],
];
const answer = (formula: string, rows: StoredCellValue[][] = TRAINING): CellValue[][] => spilledBeside(formula, rows);
// Two inputs, two hidden units, one output: (2 + 1)·2 + (2 + 1)·1 weights.
const WEIGHTS = "D1:D9";

describe("MLP's arguments and refusals", () => {
  it("trains on the rows with no blank and predicts at the known x when new_x is left out", () => {
    const predicted = answer(`=MLP.PREDICT(A1:B5,C1:C5,2,${WEIGHTS})`);
    assert.equal(predicted.length, 5);
    predicted.forEach(([value]) => assert.ok(value === "no" || value === "yes"));
  });

  it("reads hidden as a row or a column, and refuses a block or text with #VALUE! and bad sizes with #NUM!", () => {
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,{2},${WEIGHTS},,"n_iter")`), answer(`=MLP(A1:B5,C1:C5,2,${WEIGHTS},,"n_iter")`));
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,{1,1;1,1},${WEIGHTS})`), [["#VALUE!"]]);
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,"two",${WEIGHTS})`), [["#VALUE!"]]);
    ["0", "1.5", "257", "{1,1,1,1,1,1,1,1,1}"].forEach((hidden) => assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,${hidden},${WEIGHTS})`), [["#NUM!"]], hidden));
    assert.deepEqual(hiddenSizes([[256]]), [256]);
    assert.deepEqual(hiddenSizes([[1, 1, 1, 1, 1, 1, 1, 1]]), [1, 1, 1, 1, 1, 1, 1, 1]);
  });

  it("takes starting weights only as one row or column, refusing a rectangle of the right count with #VALUE!", () => {
    const nine = [1, 2, 3, 4, 5, 6, 7, 8, 9];
    assert.deepEqual(startingWeights([nine], nine.length), nine);
    assert.deepEqual(
      startingWeights(
        nine.map((weight) => [weight]),
        nine.length,
      ),
      nine,
    );
    assert.deepEqual(startingWeights([nine.slice(0, 3), nine.slice(3, 6), nine.slice(6)], nine.length), VALUE_ERROR);
  });

  it("defaults activation to relu and part to weights", () => {
    const fit = (activation: string, part: string): CellValue[][] => answer(`=MLP({-1;1},{0;1},1,{1,1,0,0},${activation},${part})`, [[0]]);
    assert.deepEqual(fit("", '"loss"'), fit('"relu"', '"loss"'));
    assert.notDeepEqual(fit("", '"loss"'), fit('"identity"', '"loss"'));
    assert.deepEqual(fit('"relu"', ""), fit('"relu"', '"weights"'));
    assert.equal(fit('"relu"', '"weights"').length, 4);
  });

  it("answers #NUM! when no observation is left", () => {
    assert.deepEqual(
      answer('=MLP(A1:A2,B1:B2,1,{1,1,0,0},,,"regression")', [
        [1, ""],
        ["", 2],
      ]),
      [["#NUM!"]],
    );
  });

  it("predicts the known rows in order when new_x is left out", () => {
    assert.deepEqual(answer("=MLP.PREDICT({-1;1},{0;1},1,{1,1,0,0})", [[0]]), [[0], [1]]);
  });

  it("refuses starting weights of another count, or with a blank or a text, with #VALUE!, and passes on an error", () => {
    assert.deepEqual(answer("=MLP(A1:B5,C1:C5,2,D1:D8)"), [["#VALUE!"]]);
    assert.deepEqual(answer("=MLP(A1:B5,C1:C5,2,D1:D10)"), [["#VALUE!"]]);
    assert.deepEqual(answer("=MLP(A1:B5,C1:C5,2,C1:C9)"), [["#VALUE!"]]);
    const failing = TRAINING.map((row, r) => (r === 2 ? [...row.slice(0, 3), "=1/0"] : row));
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,2,${WEIGHTS})`, failing), [["#DIV/0!"]]);
  });

  it("refuses one class with #NUM!, text for regression and probabilities for regression with #VALUE!", () => {
    assert.deepEqual(answer(`=MLP(A1:B2,{"no";"no"},2,${WEIGHTS})`), [["#NUM!"]]);
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,2,${WEIGHTS},,,"regression")`), [["#VALUE!"]]);
    assert.deepEqual(answer(`=MLP.PREDICT(A1:B5,A1:A5,2,${WEIGHTS},,,"proba","regression")`), [["#VALUE!"]]);
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,2,${WEIGHTS},"softmax")`), [["#VALUE!"]]);
  });
});

describe("MLP's layouts", () => {
  it("spills the classes then one row of probabilities per point, as wide as the classes", () => {
    const proba = answer(`=MLP.PREDICT(A1:B5,C1:C5,2,${WEIGHTS},A1:B3,,"proba")`);
    assert.equal(proba.length, 4);
    assert.deepEqual(proba[0], ["no", "yes"]);
    proba.slice(1).forEach((row) => {
      assert.equal(row.length, 2);
      assert.ok(Math.abs(Number(row[0]) + Number(row[1]) - 1) < 1e-12);
    });
  });

  it("fits around an interior row with a blank as it fits the rows without it", () => {
    const gapped = TRAINING.map((row, r) => (r === 2 ? ["", ...row.slice(1)] : row));
    const kept = [0, 1, 3, 4].map((r) => TRAINING[r]?.slice(0, 3) ?? []);
    const without = TRAINING.map((row, r) => [...(kept[r] ?? ["", "", ""]), row[3] ?? ""]);
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,2,${WEIGHTS})`, gapped), answer(`=MLP(A1:B4,C1:C4,2,${WEIGHTS})`, without));
  });

  it("reads layers as a column as it reads them as a row", () => {
    const weights = "SEQUENCE(19,1,-0.45,0.05)";
    const across = answer(`=MLP(A1:B5,C1:C5,{2,3},${weights})`);
    assert.equal(across.length, 19);
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,{2;3},${weights})`), across);
  });

  it("refuses starting weights of the right count holding a blank with #VALUE!", () => {
    const blank = TRAINING.map((row, r) => (r === 3 ? [...row.slice(0, 3), ""] : row));
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,2,${WEIGHTS})`, blank), [["#VALUE!"]]);
  });

  it("reads hidden and the weights from a block too large to lay out: its stored error first, else #VALUE!", () => {
    const beyond = "A20:XFD1048576";
    const blankRows = Array.from({ length: 19 - TRAINING.length }, (): StoredCellValue[] => ["", "", "", ""]);
    const flagged = [...TRAINING, ...blankRows, ["=NA()", "", "", ""]];
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,${beyond},${WEIGHTS})`), [["#VALUE!"]]);
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,${beyond},${WEIGHTS})`, flagged), [["#N/A"]]);
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,2,${beyond})`), [["#VALUE!"]]);
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,2,${beyond})`, flagged), [["#N/A"]]);
  });

  it("predicts as a row when y is a row", () => {
    const down = answer(`=MLP.PREDICT(A1:B5,C1:C5,2,${WEIGHTS})`);
    assert.deepEqual(answer(`=MLP.PREDICT(TRANSPOSE(A1:B5),TRANSPOSE(C1:C5),2,${WEIGHTS})`), [down.map(([value]) => value)]);
  });

  it("refuses a part, output or task it does not know with #VALUE!, before an error in the data", () => {
    const failing = TRAINING.map((row, r) => (r === 1 ? ["=1/0", ...row.slice(1)] : row));
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,2,${WEIGHTS},,"bias")`, failing), [["#VALUE!"]]);
    assert.deepEqual(answer(`=MLP.PREDICT(A1:B5,C1:C5,2,${WEIGHTS},,,"score")`, failing), [["#VALUE!"]]);
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,2,${WEIGHTS},,,"ranking")`, failing), [["#VALUE!"]]);
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,2,${WEIGHTS})`, failing), [["#DIV/0!"]]);
  });
});

describe("MLP's bounds", () => {
  const network = (sizes: number[]): Network => ({ sizes, hidden: "relu", output: "logistic" });
  const rows = (count: number): StoredCellValue[][] => Array.from({ length: count }, (_, r) => [r, r % 3, r % 2 === 0 ? "no" : "yes", 0]);

  it("refuses more than MAX_WEIGHTS weights with #NUM! before reading them, apart from the work", () => {
    assert.equal(MAX_WEIGHTS, 16384);
    assert.equal(parameterCount([125, 129, 1]), 16384);
    assert.equal(parameterCount([126, 128, 1]), 16385);
    assert.ok(workOf(network([126, 128, 1]), 1, 0) <= MAX_WORK);
    assert.ok(isWithinBounds(network([125, 129, 1]), 1, 0));
    assert.ok(!isWithinBounds(network([126, 128, 1]), 1, 0));
    assert.deepEqual(answer('=MLP(SEQUENCE(1,125),1,129,0,,,"regression")'), [["#VALUE!"]]);
    assert.deepEqual(answer('=MLP(SEQUENCE(1,126),1,128,0,,,"regression")'), [["#NUM!"]]);
  });

  it("refuses with #NUM! where the fit's work passes MAX_WORK: 130 rows for 257 weights, not 131", () => {
    assert.equal(MAX_WORK, 2 ** 28);
    assert.equal(parameterCount([2, 64, 1]), 257);
    assert.ok(isWithinBounds(network([2, 64, 1]), 130, 0));
    assert.ok(!isWithinBounds(network([2, 64, 1]), 131, 0));
    assert.deepEqual(answer("=MLP(A1:B130,C1:C130,64,D1)", rows(130)), [["#VALUE!"]]);
    assert.deepEqual(answer("=MLP(A1:B131,C1:C131,64,D1)", rows(131)), [["#NUM!"]]);
  });

  it("counts the new points in the work: 1587 at 130 rows, not 1588", () => {
    assert.ok(isWithinBounds(network([2, 64, 1]), 130, 1587));
    assert.ok(!isWithinBounds(network([2, 64, 1]), 130, 1588));
    assert.deepEqual(answer("=MLP.PREDICT(A1:B130,C1:C130,64,D1,SEQUENCE(1587,2))", rows(130)), [["#VALUE!"]]);
    assert.deepEqual(answer("=MLP.PREDICT(A1:B130,C1:C130,64,D1,SEQUENCE(1588,2))", rows(130)), [["#NUM!"]]);
  });
});

describe("MLP.PREDICT's decisions", () => {
  const fitAt = (weights: number[]): MlpFit => ({ weights, loss: 0, iterations: 0, converged: true });
  const zeros = (sizes: number[]): MlpFit => fitAt(Array.from({ length: parameterCount(sizes) }, () => 0));

  it("takes the first class where the scores tie: class 0 at exactly one half, the first of equal softmax scores", () => {
    const binary = networkOf(1, [1], ["a", "b"], "relu");
    assert.deepEqual(mlpPrediction(zeros(binary.sizes), binary, ["a", "b"], [[1], [2]], "predict", false), [["a"], ["a"]]);
    assert.deepEqual(mlpPrediction(zeros(binary.sizes), binary, ["a", "b"], [[1]], "proba", false), [
      ["a", "b"],
      [0.5, 0.5],
    ]);
    const three = networkOf(1, [1], ["a", "b", "c"], "relu");
    assert.deepEqual(mlpPrediction(zeros(three.sizes), three, ["a", "b", "c"], [[1]], "predict", true), [["a"]]);
  });

  it("answers #NUM! for an output that is not finite, a NaN passed on through ReLU included", () => {
    const regression = networkOf(1, [1], null, "identity");
    assert.deepEqual(mlpPrediction(fitAt([1e300, 1e300, 0, 0]), regression, null, [[1e300]], "predict", false), NUM_ERROR);
    const binary = networkOf(2, [1], ["a", "b"], "relu");
    const opposed = fitAt([2, -2, 1, 0, 0]);
    assert.deepEqual(mlpPrediction(opposed, binary, ["a", "b"], [[1e308, 1e308]], "predict", false), NUM_ERROR);
    assert.deepEqual(mlpPrediction(opposed, binary, ["a", "b"], [[1, 1]], "predict", false), [["a"]]);
  });

  it("predicts every point past the first batch, in order", () => {
    const identity = networkOf(1, [1], null, "identity");
    const points = Array.from({ length: 1025 }, (_, i) => [i / 2]);
    const predicted = mlpPrediction(fitAt([1, 1, 0, 0]), identity, null, points, "predict", false);
    assert.deepEqual(predicted, points);
  });

  it("decodes batch by batch, and stops at the first batch with an output that is not finite", () => {
    const regression = networkOf(1, [1], null, "identity");
    const points: number[][] = Array.from({ length: 1025 }, () => [1e300]);
    Object.defineProperty(points, 1024, { get: () => assert.fail("the second batch should not be read") });
    assert.deepEqual(mlpPrediction(fitAt([1e300, 1e300, 0, 0]), regression, null, points, "predict", false), NUM_ERROR);
  });

  it("checks the spill's size before any inference", () => {
    const three = networkOf(1, [1], ["a", "b", "c"], "relu");
    const tall = new Array<number[]>(Math.floor(MAX_TABLE_CELLS / 3));
    Object.defineProperty(tall, 0, { get: () => assert.fail("inference should not start") });
    assert.deepEqual(mlpPrediction(zeros(three.sizes), three, ["a", "b", "c"], tall, "proba", false), NUM_ERROR);
  });
});

describe("MLP's planned fit", () => {
  const unread = (): Read<number[]> => assert.fail("the weights should not be read");
  const unlaid = (): Outcome => ({
    classes: ["a", "b", "c"],
    get codes(): number[] {
      return assert.fail("the outcome should not be laid out");
    },
  });

  it("refuses past the bounds before reading the weights or laying out the outcome", () => {
    const rows = Array.from({ length: 131 }, (_, r) => [r, r % 3]);
    const wide = networkOf(2, [64], ["a", "b", "c"], "relu");
    assert.equal(isWithinBounds(wide, 131, 0), false);
    assert.deepEqual(plannedFit(rows, unlaid(), wide, 0, unread), NUM_ERROR);
  });

  it("reads the network's count of weights before laying out the outcome, and passes on their error", () => {
    const network = networkOf(2, [2], ["a", "b", "c"], "relu");
    const counts: number[] = [];
    const refused = (count: number): Read<number[]> => (counts.push(count), VALUE_ERROR);
    assert.deepEqual(plannedFit([[0, 1]], unlaid(), network, 0, refused), VALUE_ERROR);
    assert.deepEqual(counts, [parameterCount(network.sizes)]);
  });
});

describe("L-BFGS-B's NaN gradient, as scipy's projgr reports it", () => {
  it("does not take a NaN gradient for convergence: scikit-learn stops abnormally at iteration 0", () => {
    const network = networkOf(1, [1], [0, 1], "relu");
    const fit = fitMlp([[1e308], [-1]], [[1], [0]], network, [2, 1, 0, -40]);
    assert.equal(fit.converged, false);
    assert.equal(fit.iterations, 0);
    assert.ok(Number.isNaN(fit.loss));
    assert.deepEqual(answer('=MLP({1E308;-1},{1;0},1,{2,1,0,-40},,"converged")', [[0]]), [["#NUM!"]]);
    assert.deepEqual(answer('=MLP({0;1},{0;1},1,{0,0,0,60},,"converged")', [[0]]), [[false]]);
  });
});
