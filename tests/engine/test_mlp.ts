// MLP and MLP.PREDICT against scikit-learn 1.10's MLPClassifier / MLPRegressor(solver="lbfgs") and L-BFGS-B against scipy
// 1.18's (fixtures/mlp-reference.json, from tests/tools/generate_mlp_reference.py): the loss and gradient at the start, the
// trained weights, loss, iterations and convergence, the predictions; then the formulas' parts, arguments and refusals.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { referenceCases } from "./referenceFixture.ts";
import { field, isMatrix, isNumbers } from "./fixtureGuards.ts";
import { spilledBeside } from "./formulaAnswers.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { lbfgsb, type ValueAndGradient } from "../../src/engine/functions/lbfgsb-math.ts";
import { ACTIVATIONS, fitMlp, lossAndGradient, MAX_ITERATIONS, parameterCount, type Activation, type Network } from "../../src/engine/functions/mlp-math.ts";
import { MAX_WEIGHTS, MAX_WORK, networkOf, workOf } from "../../src/engine/functions/mlp-table-math.ts";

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
  const targets = { y, classes: c.task === "regression" ? null : classes };
  return { network: networkOf(c.x[0]?.length ?? 0, c.hidden, targets, activationOf(c.activation)), y };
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
      const predicted = spilledBeside(`=MLP.PREDICT(${x},${y},${hiddenOf(c)},${w},${newX},${settings},"predict"${task})`, rows);
      const expected = c.predict.map((value) => (asText ? (TEXT_CLASSES[value] ?? "") : value));
      if (c.task === "regression")
        assertClose(
          predicted.map(([value]) => Number(value)),
          expected.map(Number),
          "predict",
        );
      else
        assert.deepEqual(
          predicted,
          expected.map((value) => [value]),
        );
      if (!c.proba) return;
      const proba = spilledBeside(`=MLP.PREDICT(${x},${y},${hiddenOf(c)},${w},${newX},${settings},"proba")`, rows);
      assert.deepEqual(proba[0], TEXT_CLASSES.slice(0, c.proba[0]?.length ?? 0));
      proba.slice(1).forEach((row, i) => assertClose(row.map(Number), c.proba?.[i] ?? [], `proba row ${i}`));
    });
  });

  const [first] = FULL_CASES;
  it("spills the trained weights by default, and the loss, iterations and convergence by part", () => {
    assert.ok(first);
    const { rows, ranges } = sheetOf(first, false);
    const [x, y, w] = ranges;
    const call = (part: string): CellValue[][] => spilledBeside(`=MLP(${x},${y},${hiddenOf(first)},${w},"${first.activation}"${part})`, rows);
    assertClose(
      call("").map(([value]) => Number(value)),
      first.trained,
      "weights",
    );
    assertClose([Number(call(',"loss"')[0]?.[0])], [first.loss], "loss");
    assert.deepEqual(call(',"n_iter"'), [[first.n_iter]]);
    assert.deepEqual(call(',"converged"'), [[first.converged]]);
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

describe("MLP's bounds", () => {
  const networkFor = (hidden: number[], rows: number): Network =>
    networkOf(2, hidden, { y: Array.from({ length: rows }, () => [0]), classes: ["no", "yes"] }, "relu");

  it("refuses more than MAX_WEIGHTS weights with #NUM! before reading them", () => {
    const wide = [128, 128];
    assert.ok(parameterCount(networkFor(wide, 5).sizes) > MAX_WEIGHTS);
    assert.deepEqual(answer(`=MLP(A1:B5,C1:C5,{${wide.join(",")}},D1)`), [["#NUM!"]]);
  });

  it("refuses with #NUM! where the work passes MAX_WORK, and reads the weights at the bound", () => {
    const hidden = [64];
    const rowsAt =
      Array.from({ length: 200 }, (_, n) => n + 1)
        .filter((n) => workOf(networkFor(hidden, n), n, 0) <= MAX_WORK)
        .at(-1) ?? 0;
    assert.ok(rowsAt > 1 && workOf(networkFor(hidden, rowsAt + 1), rowsAt + 1, 0) > MAX_WORK);
    const rows = (count: number): StoredCellValue[][] => Array.from({ length: count }, (_, r) => [r, r % 3, r % 2 === 0 ? "no" : "yes", 0]);
    assert.deepEqual(answer(`=MLP(A1:B${rowsAt},C1:C${rowsAt},64,D1)`, rows(rowsAt)), [["#VALUE!"]]);
    assert.deepEqual(answer(`=MLP(A1:B${rowsAt + 1},C1:C${rowsAt + 1},64,D1)`, rows(rowsAt + 1)), [["#NUM!"]]);
  });
});
