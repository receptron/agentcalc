// SOLVE.SYSTEM, which Excel and Google Sheets do not have. Checked against scipy's optimize.root
// (fixtures/solve-system-reference.json, from tests/tools/generate_solve_system_reference.py): the root within a
// stated tolerance and the residual norm, not the path. Then the pure parts and the argument rules both ways, and
// generated linear systems, which print their seed; rerun one with SOLVE_SYSTEM_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { hybridBudget, powellHybrid } from "../../src/engine/functions/powell-hybrid-math.ts";
import { isRoot, solvedSystem, takesEquations, type SolveMethod, type SystemProblem } from "../../src/engine/functions/solve-system-math.ts";
import { euclidean } from "../../src/engine/functions/linear-algebra-math.ts";
import { DIV_ZERO_ERROR, isSpreadsheetErrorValue, NA_ERROR, NUM_ERROR, VALUE_ERROR } from "../../src/engine/spreadsheet-errors.ts";
import type { CellValue } from "../../src/engine/types.ts";

// The root within this share of max(1, |x|) of scipy's: both settle far tighter, so this is rounding and step tolerance.
const ROOT_TOLERANCE = 1e-7;
// The default residual tolerance of a square system, and how close an overdetermined fit's residual norm is to scipy's.
const RESIDUAL_TOLERANCE = 1e-8;
const NORM_AGREEMENT = 1e-9;

interface ReferenceCase {
  formula: string;
  method: SolveMethod;
  unknowns: number;
  equations: number;
  root: number[] | null;
  norm: number;
}

const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((cell) => typeof cell === "number");

const isReferenceCase = (value: unknown): value is ReferenceCase =>
  isObject(value) &&
  typeof Reflect.get(value, "formula") === "string" &&
  (Reflect.get(value, "method") === "hybr" || Reflect.get(value, "method") === "lm") &&
  typeof Reflect.get(value, "unknowns") === "number" &&
  typeof Reflect.get(value, "equations") === "number" &&
  (Reflect.get(value, "root") === null || isNumbers(Reflect.get(value, "root"))) &&
  typeof Reflect.get(value, "norm") === "number";

const cases = referenceCases("solve-system-reference.json", isReferenceCase);

const spilled = (formula: string): CellValue[] => spilledBeside(formula, [[0]]).flat();

const numbersOf = (cells: CellValue[]): number[] => cells.map((cell) => (typeof cell === "number" ? cell : Number.NaN));

const near = (actual: number, expected: number, share: number): boolean => Math.abs(actual - expected) <= share * Math.max(1, Math.abs(expected));

describe("SOLVE.SYSTEM against scipy's optimize.root", () => {
  cases.forEach((reference) => {
    it(reference.formula, () => {
      const cells = spilled(reference.formula);
      if (reference.root === null) return assert.deepEqual(cells, ["#NUM!"]);
      const values = numbersOf(cells);
      assert.equal(values.length, reference.unknowns + reference.equations + 1, "x, every residual and the count");
      const [x, residuals] = [values.slice(0, reference.unknowns), values.slice(reference.unknowns, -1)];
      x.forEach((value, at) => assert.ok(near(value, reference.root?.[at] ?? Number.NaN, ROOT_TOLERANCE), `x${at + 1} ${value} vs ${reference.root?.[at]}`));
      const norm = euclidean(residuals);
      const square = residuals.length === reference.unknowns;
      assert.ok(square ? norm <= RESIDUAL_TOLERANCE : near(norm, reference.norm, NORM_AGREEMENT), `residual norm ${norm} vs scipy's ${reference.norm}`);
    });
  });
});

/** A linear system A·x − b as the pure search sees it. */
const linear =
  (a: number[][], b: number[]) =>
  (x: readonly number[]): number[] =>
    a.map((row, i) => row.reduce((sum, value, j) => sum + value * (x[j] ?? 0), 0) - (b[i] ?? 0));

const problem = (system: SystemProblem["system"], start: number[], method: SolveMethod = "hybr", tolerance = RESIDUAL_TOLERANCE): SystemProblem => ({
  system,
  start,
  method,
  tolerance,
});

describe("Powell's hybrid search", () => {
  it("solves a linear system", () => {
    const stop = powellHybrid(
      linear(
        [
          [2, 1],
          [1, 3],
        ],
        [3, 5],
      ),
      [0, 0],
    );
    assert.ok(stop && stop.converged);
    assert.ok(euclidean(stop.residuals) <= 1e-12);
    assert.ok(near(stop.x[0] ?? Number.NaN, 0.8, 1e-12) && near(stop.x[1] ?? Number.NaN, 1.4, 1e-12));
  });

  it("walks past a start where the Jacobian is singular", () => {
    const stop = powellHybrid((x) => [(x[0] ?? 0) + (x[1] ?? 0) - 3, (x[0] ?? 0) * (x[1] ?? 0) - 2], [1, 1]);
    assert.ok(stop && euclidean(stop.residuals) <= 1e-10, JSON.stringify(stop));
  });

  it("stops with the residual above zero where there is no root", () => {
    const stop = powellHybrid((x) => [(x[0] ?? 0) ** 2 + 1, x[1] ?? 0], [1, 1]);
    assert.ok(stop && euclidean(stop.residuals) >= 1 - 1e-9);
  });

  it("is null where F fails at the start, and refuses steps into points where it fails", () => {
    assert.equal(
      powellHybrid(() => null, [1]),
      null,
    );
    const stop = powellHybrid((x) => ((x[0] ?? 0) > 0 ? [Math.log(x[0] ?? 0) + 3] : null), [5]);
    assert.ok(stop && near(stop.x[0] ?? Number.NaN, Math.exp(-3), 1e-9), JSON.stringify(stop));
  });

  it("is null once the budget runs out, whatever the residual there", () => {
    const counter = { calls: 0 };
    const stop = powellHybrid(
      (x) => {
        counter.calls += 1;
        return [Math.exp(-(x[0] ?? 0))];
      },
      [0],
    );
    assert.equal(stop, null);
    assert.equal(counter.calls, hybridBudget(1));
  });
});

describe("SOLVE.SYSTEM's rules", () => {
  it("takes as many equations as unknowns for hybr, at least as many for lm", () => {
    assert.deepEqual([takesEquations("hybr", 2, 2), takesEquations("hybr", 3, 2), takesEquations("hybr", 1, 2)], [true, false, false]);
    assert.deepEqual([takesEquations("lm", 2, 2), takesEquations("lm", 3, 2), takesEquations("lm", 1, 2)], [true, true, false]);
  });

  it("accepts a square system's stop within tolerance only, an overdetermined one's always", () => {
    assert.deepEqual(
      [isRoot([1e-9, 0], 2, 1e-8), isRoot([1e-7, 0], 2, 1e-8), isRoot([1, 1, 1], 2, 1e-8), isRoot([Number.NaN, 0], 2, 1e-8), isRoot([0.8, 0.8], 2, 1)],
      [true, false, true, false, false],
    );
  });

  it("answers the system's own error at the start, #NUM! for a value that is not finite there, #VALUE! for a count the method does not take", () => {
    assert.equal(solvedSystem(problem(() => DIV_ZERO_ERROR, [1])), DIV_ZERO_ERROR);
    assert.equal(solvedSystem(problem(() => [Number.POSITIVE_INFINITY], [1])), NUM_ERROR);
    assert.equal(solvedSystem(problem(() => [1, 2], [1])), VALUE_ERROR);
    assert.equal(solvedSystem(problem(() => [1], [1, 2], "lm")), VALUE_ERROR);
  });

  it("counts a later error, or another count of equations, as a failed point", () => {
    (["hybr", "lm"] as const).forEach((method) => {
      const counter = { calls: 0, errors: 0 };
      const logarithm = (x: number[]) => {
        counter.calls += 1;
        if ((x[0] ?? 0) > 0) return [Math.log(x[0] ?? 0) + 3];
        counter.errors += 1;
        return NA_ERROR;
      };
      const root = solvedSystem(problem(logarithm, [5], method));
      assert.ok(counter.errors > 0, `${method} met no error`);
      assert.ok(!isSpreadsheetErrorValue(root) && near(root.x[0] ?? Number.NaN, Math.exp(-3), 1e-9), `${method}: ${JSON.stringify(root)}`);
      assert.equal(root.evaluations, counter.calls, `${method} counts the calls that failed too`);
    });
    const grows = (x: number[]) => ((x[0] ?? 0) === 3 ? [1] : [0, 0]);
    assert.equal(solvedSystem(problem(grows, [3])), NUM_ERROR);
  });

  it("answers a start that is already a root without probing beside it", () => {
    const outside = (x: number[]) => ((x[0] ?? 0) <= 1 ? [Math.sqrt(1 - (x[0] ?? 0))] : NA_ERROR);
    assert.deepEqual(solvedSystem(problem(outside, [1])), { x: [1], residuals: [0], evaluations: 1 });
  });

  it("is #NUM! where the search stops above tolerance, and counts every call", () => {
    assert.equal(solvedSystem(problem((x) => [(x[0] ?? 0) ** 2 + 1], [1])), NUM_ERROR);
    const counter = { calls: 0 };
    const root = solvedSystem(
      problem(
        (x) => {
          counter.calls += 1;
          return [(x[0] ?? 0) - 1];
        },
        [0],
      ),
    );
    assert.ok(!isSpreadsheetErrorValue(root) && root.evaluations === counter.calls);
  });
});

describe("SOLVE.SYSTEM's arguments", () => {
  const circle = "LAMBDA(v, VSTACK(INDEX(v,1)^2+INDEX(v,2)^2-4, INDEX(v,1)-INDEX(v,2)))";

  it("spills x, the residuals and the evaluations down a column for a column start, along a row otherwise", () => {
    const column = spilledBeside(`=SOLVE.SYSTEM(${circle}, {1;1})`, [[0]]);
    assert.equal(column.length, 5);
    assert.ok(near(Number(column[0]?.[0]), Math.SQRT2, 1e-9));
    const row = spilledBeside(`=SOLVE.SYSTEM(${circle}, {1,1})`, [[0]]);
    assert.equal(row.length, 1);
    assert.equal(row[0]?.length, 5);
  });

  it("calls the LAMBDA with a table shaped as start", () => {
    const byRowAndColumn = "LAMBDA(v, VSTACK(INDEX(v,1,1)-2, INDEX(v,1,2)-3))";
    assert.deepEqual(numbersOf(spilled(`=SOLVE.SYSTEM(${byRowAndColumn}, {0,0})`)).slice(0, 2), [2, 3]);
    assert.deepEqual(spilled(`=SOLVE.SYSTEM(${byRowAndColumn}, {0;0})`), ["#REF!"]);
  });

  it("spills the count of LAMBDA calls the search made", () => {
    (["hybr", "lm"] as const).forEach((method) => {
      const root = solvedSystem(problem((x) => [(x[0] ?? 0) - 1], [0], method));
      const cells = spilled(`=SOLVE.SYSTEM(LAMBDA(v, v-1), 0, "${method}")`);
      assert.ok(!isSpreadsheetErrorValue(root) && root.evaluations > 1);
      assert.equal(cells.at(-1), root.evaluations);
    });
  });

  it("runs the method asked for", () => {
    // lm's central difference at 0 reaches below 0, where this LAMBDA fails; hybr's forward one does not.
    const failsBelowZero = "LAMBDA(v, IF(v<0, NA(), v-1))";
    assert.deepEqual(spilled(`=SOLVE.SYSTEM(${failsBelowZero}, 0, "LM")`), ["#NUM!"]);
    assert.equal(spilled(`=SOLVE.SYSTEM(${failsBelowZero}, 0)`)[0], 1);
  });

  it("reads the method in any case and the tolerance", () => {
    const values = numbersOf(spilled(`=SOLVE.SYSTEM(${circle}, {1;1}, "LM", 1E-6)`));
    assert.ok(near(values[0] ?? Number.NaN, Math.SQRT2, 1e-6));
    const overdetermined = numbersOf(spilled('=SOLVE.SYSTEM(LAMBDA(v, VSTACK(INDEX(v,1)-1, INDEX(v,1)-3)), 0, "lm")'));
    assert.equal(overdetermined.length, 4);
    [2, 1, -1].forEach((expected, at) => assert.ok(near(overdetermined[at] ?? Number.NaN, expected, 1e-9), `${at}: ${overdetermined[at]}`));
    assert.ok(near(numbersOf(spilled("=SOLVE.SYSTEM(LAMBDA(v, v^2-2), 1, , 1E-8)"))[0] ?? Number.NaN, Math.SQRT2, 1e-9));
    assert.deepEqual(spilled("=SOLVE.SYSTEM(LAMBDA(v, v^2-2), 1, , 1E-20)"), ["#NUM!"]);
  });

  it("refuses what it cannot read", () => {
    const answers = [
      `=SOLVE.SYSTEM(${circle}, {1;1}, "newton")`,
      `=SOLVE.SYSTEM(${circle}, {1;1}, , 0)`,
      `=SOLVE.SYSTEM(${circle}, {1;1}, , -1)`,
      `=SOLVE.SYSTEM(${circle}, {"a";1})`,
      "=SOLVE.SYSTEM(LAMBDA(a, b, a+b), {1;1})",
      "=SOLVE.SYSTEM(42, {1;1})",
      '=SOLVE.SYSTEM(LAMBDA(v, VSTACK("x", 1)), {1;1})',
      "=SOLVE.SYSTEM(LAMBDA(v, VSTACK(INDEX(v,1), INDEX(v,2), 1)), {1;1})",
      "=SOLVE.SYSTEM(LAMBDA(v, VSTACK(SQRT(-1), INDEX(v,2))), {1;1})",
      "=SOLVE.SYSTEM(LAMBDA(v, EXP(-v)), 0)",
      '=SOLVE.SYSTEM(LAMBDA(v, EXP(-v)), 0, "lm")',
    ].map(formulaValue);
    assert.deepEqual(answers, ["#VALUE!", "#NUM!", "#NUM!", "#VALUE!", "#VALUE!", "#VALUE!", "#VALUE!", "#VALUE!", "#NUM!", "#NUM!", "#NUM!"]);
  });
});

describe("SOLVE.SYSTEM's tolerance", () => {
  it("holds a square system to a residual norm of 1E-8 by default", () => {
    (["hybr", "lm"] as const).forEach((method) => {
      assert.deepEqual(numbersOf(spilled(`=SOLVE.SYSTEM(LAMBDA(v, 0*v + 9E-9), 1, "${method}")`)).slice(0, 2), [1, 9e-9]);
      assert.deepEqual(spilled(`=SOLVE.SYSTEM(LAMBDA(v, 0*v + 2E-8), 1, "${method}")`), ["#NUM!"]);
    });
  });

  it("searches from a start within a looser tolerance, and accepts a norm equal to it", () => {
    (["hybr", "lm"] as const).forEach((method) => {
      const cells = numbersOf(spilled(`=SOLVE.SYSTEM(LAMBDA(v, 0*v + 1), 1, "${method}", 1)`));
      assert.deepEqual(cells.slice(0, 2), [1, 1]);
      assert.ok((cells[2] ?? 0) > 1, `${method} answered without a search`);
    });
  });
});

/** A diagonally dominant n×n system with integer entries and a random root. */
function linearCase(random: Random): { formula: string; root: number[] } {
  const size = 1 + Math.floor(random() * 4);
  const entry = (): number => Math.round(random() * 10 - 5);
  const a = Array.from({ length: size }, (_, i) => Array.from({ length: size }, (_cell, j) => (i === j ? 30 + entry() : entry())));
  const root = Array.from({ length: size }, () => Math.round(random() * 200 - 100) / 10);
  const b = linear(
    a,
    root.map(() => 0),
  )(root);
  const rows = a.map((row) => row.join(",")).join(";");
  return { formula: `LAMBDA(v, MMULT({${rows}}, v) - {${b.join(";")}})`, root };
}

const baseSeed = Number(process.env["SOLVE_SYSTEM_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 20;

describe(`generated linear systems (seed ${baseSeed}; rerun with SOLVE_SYSTEM_SEED=${baseSeed})`, () => {
  (["hybr", "lm"] as const).forEach((method, offset) => {
    it(`${method} reaches the root`, () => {
      forTrials(baseSeed + offset, TRIALS, (random) => {
        const { formula, root } = linearCase(random);
        const start = `{${root.map(() => 0).join(";")}}`;
        const values = numbersOf(spilled(`=SOLVE.SYSTEM(${formula}, ${start}, "${method}")`));
        root.forEach((value, at) => assert.ok(near(values[at] ?? Number.NaN, value, ROOT_TOLERANCE), `${formula}: x${at + 1} ${values[at]} vs ${value}`));
      });
    });
  });
});
