// MINIMIZE, MAXIMIZE, MINIMIZE.SCALAR and MAXIMIZE.SCALAR, which Excel and Google Sheets do not have. Checked
// against scipy 1.18.1 (fixtures/minimize-reference.json, from tests/tools/generate_minimize_reference.py):
// minimize_scalar's x within its tolerance, and minimize's objective no worse than scipy's at its defaults,
// its x beside the best tight-tolerance run. Then the argument rules both ways, the evaluation budget, and
// generated properties, which print their seed; rerun one with MINIMIZE_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { boundedMinimum, brentMinimum } from "../../src/engine/functions/brent-minimize-math.ts";
import { evaluationBudget, minimizeScalar, minimizeVector, type MinimizeMethod } from "../../src/engine/functions/minimize-math.ts";
import { nelderMead, type Box } from "../../src/engine/functions/nelder-mead-math.ts";
import { quasiNewton } from "../../src/engine/functions/bounded-quasi-newton-math.ts";
import { isSpreadsheetErrorValue, NUM_ERROR } from "../../src/engine/spreadsheet-errors.ts";

// The scalar search's tolerance, relative past 1: the engine runs scipy's algorithms, so x agrees to a few of it.
const SCALAR_TOLERANCE = 1.48e-8;
const SCALAR_AGREEMENT = 4 * SCALAR_TOLERANCE;
// How much worse than scipy's objective the engine's may be, relative to max(1, |f|): rounding only.
const OBJECTIVE_SLACK = 1e-12;
// Where x must land beside the best tight-tolerance run, relative to max(1, |x|).
const LOCATION_TOLERANCE = 1e-6;

interface ScalarCase {
  kind: "scalar";
  formula: string;
  x: number | null;
  fun: number | null;
  bounded: boolean;
}

interface VectorCase {
  kind: "vector";
  formula: string;
  column: boolean;
  fun: number;
  x_best: number[];
  fun_best: number;
}

const field = (value: object, key: string): unknown => Reflect.get(value, key);
const isNumberOrNull = (value: unknown): value is number | null => value === null || typeof value === "number";
const isNumbers = (value: unknown): value is number[] => Array.isArray(value) && value.every((entry) => typeof entry === "number");

const isReferenceCase = (value: unknown): value is ScalarCase | VectorCase => {
  if (!isObject(value) || typeof field(value, "formula") !== "string") return false;
  if (field(value, "kind") === "scalar") return isNumberOrNull(field(value, "x")) && isNumberOrNull(field(value, "fun"));
  return field(value, "kind") === "vector" && typeof field(value, "fun") === "number" && isNumbers(field(value, "x_best"));
};

const cases = referenceCases("minimize-reference.json", isReferenceCase);
const scale = (value: number): number => Math.max(1, Math.abs(value));
const isMaximum = (formula: string): boolean => formula.startsWith("=MAXIMIZE");
const spilled = (formula: string): unknown[] => spilledBeside(formula, [[""]]).flat();

/** Whether `found` is no worse than `reference`: lower when minimising, higher when maximising, up to rounding. */
const noWorse = (formula: string, found: number, reference: number): boolean =>
  (isMaximum(formula) ? reference - found : found - reference) <= OBJECTIVE_SLACK * scale(reference);

describe("MINIMIZE.SCALAR agrees with scipy's minimize_scalar", () => {
  cases.forEach((reference) => {
    if (reference.kind !== "scalar") return;
    it(reference.formula, () => {
      const answer = spilled(reference.formula);
      if (reference.x === null || reference.fun === null) return assert.deepEqual(answer, ["#NUM!"]);
      const [x, value] = answer;
      assert.ok(typeof x === "number" && typeof value === "number", `${reference.formula}: ${JSON.stringify(answer)}`);
      assert.ok(Math.abs(x - reference.x) <= SCALAR_AGREEMENT * scale(reference.x), `${x} vs ${reference.x}`);
      assert.ok(noWorse(reference.formula, value, reference.fun), `${value} vs ${reference.fun}`);
    });
  });
});

describe("MINIMIZE is no worse than scipy's minimize, and lands on its best tight run", () => {
  cases.forEach((reference) => {
    if (reference.kind !== "vector") return;
    it(reference.formula, () => {
      const answer = spilled(reference.formula);
      const size = reference.x_best.length;
      assert.equal(answer.length, size + 2, `${reference.formula}: ${JSON.stringify(answer)}`);
      const [x, [value, evaluations]] = [answer.slice(0, size), answer.slice(size)];
      assert.ok(isNumbers(x) && typeof value === "number" && typeof evaluations === "number");
      assert.ok(noWorse(reference.formula, value, reference.fun), `${value} vs scipy's ${reference.fun}`);
      x.forEach((coordinate, index) => {
        const best = reference.x_best[index] ?? Number.NaN;
        assert.ok(Math.abs(coordinate - best) <= LOCATION_TOLERANCE * scale(best), `x${index + 1} ${coordinate} vs ${best}`);
      });
      assert.ok(evaluations > 0 && evaluations <= evaluationBudget(size));
    });
  });

  it("spills down a column when the start is one", () => {
    const answer = spilledBeside('=MINIMIZE(LAMBDA(p, SUMSQ(p-{3;-1})), {0;0}, , , "bfgs")', [[""]]);
    assert.equal(answer.length, 4);
    assert.ok(answer.every((row) => row.length === 1));
  });
});

describe("the argument rules", () => {
  const rules: readonly (readonly [string, string])[] = [
    ['=MINIMIZE(LAMBDA(p, SUMSQ(p)), {"a", 1})', "#VALUE!"],
    ["=MINIMIZE(LAMBDA(p, SUMSQ(p)), {TRUE, 1})", "#VALUE!"],
    ["=MINIMIZE(LAMBDA(p, SUMSQ(p)), {1, #N/A})", "#N/A"],
    ["=MINIMIZE(LAMBDA(p, SUMSQ(p)), {1, 1}, {0, 0, 0})", "#N/A"],
    ["=MINIMIZE(LAMBDA(p, SUMSQ(p)), {1, 1}, , {0; 0})", "#N/A"],
    ["=MINIMIZE(LAMBDA(p, SUMSQ(p)), {1, 1}, 3, 2)", "#NUM!"],
    ["=MINIMIZE(LAMBDA(p, SUMSQ(p)), {1, 1}, {0, 5}, {2, 4})", "#NUM!"],
    ['=MINIMIZE(LAMBDA(p, SUMSQ(p)), {1, 1}, 0, 2, "bfgs")', "#VALUE!"],
    ['=MINIMIZE(LAMBDA(p, SUMSQ(p)), {1, 1}, , , "newton")', "#VALUE!"],
    ["=MINIMIZE(LAMBDA(p, 1/0), {1, 1})", "#DIV/0!"],
    ['=MINIMIZE(LAMBDA(p, "x"), {1, 1})', "#VALUE!"],
    ["=MINIMIZE(LAMBDA(p, p), {1, 1})", "#VALUE!"],
    ["=MINIMIZE(LAMBDA(a, b, a), {1, 1})", "#VALUE!"],
    ["=MINIMIZE(5, {1, 1})", "#VALUE!"],
    ["=MINIMIZE(LAMBDA(p, -INDEX(p, 1)), {0})", "#NUM!"],
    ['=MINIMIZE(LAMBDA(p, -SUMSQ(p)), {1, 1}, , , "bfgs")', "#NUM!"],
    ['=MAXIMIZE(LAMBDA(p, EXP(INDEX(p, 1))), {0}, , , "l-bfgs-b")', "#NUM!"],
    ["=MINIMIZE.SCALAR(LAMBDA(x, x), 1)", "#VALUE!"],
    ["=MINIMIZE.SCALAR(LAMBDA(x, x), , 1)", "#VALUE!"],
    ["=MINIMIZE.SCALAR(LAMBDA(x, x), 2, 1)", "#NUM!"],
    ['=MINIMIZE.SCALAR(LAMBDA(x, x), 0, "inf")', "#NUM!"],
    ['=MINIMIZE.SCALAR(LAMBDA(x, x), "-inf", 1)', "#NUM!"],
    ['=MINIMIZE.SCALAR(LAMBDA(x, x), "", 1)', "#VALUE!"],
    ['=MINIMIZE.SCALAR(LAMBDA(x, x), "constructor", 1)', "#VALUE!"],
    ['=MINIMIZE.SCALAR(LAMBDA(x, x), 0, "__proto__")', "#VALUE!"],
    ['=MINIMIZE(LAMBDA(p, SUMSQ(p)), {1}, "constructor")', "#VALUE!"],
    ['=MINIMIZE(LAMBDA(p, SUMSQ(p)), {1}, , "__proto__")', "#VALUE!"],
    ["=MINIMIZE.SCALAR(LAMBDA(x, x^2), , , 0)", "#NUM!"],
    ["=MINIMIZE.SCALAR(LAMBDA(x, x), )", "#NUM!"],
    ["=MINIMIZE.SCALAR(LAMBDA(x, LN(x)))", "#NUM!"],
    ["=MAXIMIZE.SCALAR(LAMBDA(x, x^2))", "#NUM!"],
    ["=MINIMIZE.SCALAR(LAMBDA(x, NA()), 0, 1)", "#N/A"],
  ];
  rules.forEach(([formula, expected]) => {
    it(`${formula} is ${expected}`, () => assert.deepEqual(spilled(formula), [expected]));
  });

  it('bounds of one value hold every coordinate; blank, "inf" and 1E+308 are none', () => {
    assert.deepEqual(spilled('=MINIMIZE(LAMBDA(p, SUMSQ(p-{3,-1})), {1, 1}, 0, 2, "l-bfgs-b")').slice(0, 3), [2, 0, 2]);
    const free = spilled('=MINIMIZE(LAMBDA(p, SUMSQ(p-{3,-1})), {1, 1}, "-inf", 1E+308, "l-bfgs-b")');
    assert.ok(Math.abs(Number(free[0]) - 3) < LOCATION_TOLERANCE && Math.abs(Number(free[1]) + 1) < LOCATION_TOLERANCE, JSON.stringify(free));
  });

  it("bounds that bound nothing are none: BFGS runs and Nelder-Mead stays the default", () => {
    const [x] = spilled('=MINIMIZE(LAMBDA(p, (INDEX(p, 1)-3)^2), {1}, "-inf", "inf", "bfgs")');
    assert.ok(typeof x === "number" && Math.abs(x - 3) < LOCATION_TOLERANCE, String(x));
    assert.deepEqual(spilled('=MINIMIZE(LAMBDA(p, (INDEX(p, 1)-3)^2), {1}, "-inf", 1E+308)'), spilled("=MINIMIZE(LAMBDA(p, (INDEX(p, 1)-3)^2), {1})"));
  });

  it("reads a referenced blank bound cell as no bound, as a blank written in the formula is", () => {
    const rows = [["", "", 5, -5, 0]];
    const beside = (formula: string): unknown[] => spilledBeside(formula, rows).flat();
    assert.deepEqual(beside("=MINIMIZE(LAMBDA(p, (INDEX(p, 1)-3)^2), {1}, A1, B1)"), beside("=MINIMIZE(LAMBDA(p, (INDEX(p, 1)-3)^2), {1})"));
    assert.deepEqual(beside("=MINIMIZE(LAMBDA(p, (INDEX(p, 1)-3)^2), {1}, A1:A1)"), beside("=MINIMIZE(LAMBDA(p, (INDEX(p, 1)-3)^2), {1})"));
    assert.deepEqual(beside("=MINIMIZE.SCALAR(LAMBDA(x, (x-2)^2), A1, B1)"), beside("=MINIMIZE.SCALAR(LAMBDA(x, (x-2)^2))"));
    // Each pair also differs from the answer with the blank read as 0, so a 0 cannot pass for no bound.
    const blankLower = beside("=MINIMIZE.SCALAR(LAMBDA(x, (x+3)^2), A1, C1)");
    assert.deepEqual(blankLower, beside('=MINIMIZE.SCALAR(LAMBDA(x, (x+3)^2), "-inf", 5)'));
    assert.notDeepEqual(blankLower, beside("=MINIMIZE.SCALAR(LAMBDA(x, (x+3)^2), 0, 5)"));
    const blankUpper = beside("=MINIMIZE.SCALAR(LAMBDA(x, (x-2)^2), D1, A1)");
    assert.deepEqual(blankUpper, beside('=MINIMIZE.SCALAR(LAMBDA(x, (x-2)^2), -5, "inf")'));
    assert.notDeepEqual(blankUpper, beside("=MINIMIZE.SCALAR(LAMBDA(x, (x-2)^2), -5, 0)"));
    // The numeric side of a one-cell reference keeps its number: x ≈ 5 on [−5, 5], x ≈ [−5, 3] with a lower of −5.
    const finite = beside("=MINIMIZE.SCALAR(LAMBDA(x, (x-7)^2), D1:D1, C1)");
    assert.deepEqual(finite, beside("=MINIMIZE.SCALAR(LAMBDA(x, (x-7)^2), -5, 5)"));
    assert.notDeepEqual(finite, beside("=MINIMIZE.SCALAR(LAMBDA(x, (x-7)^2), 0, 5)"));
    const lowerOnly = beside("=MINIMIZE(LAMBDA(p, SUMSQ(p-{-7,3})), {1,1}, D1, A1)");
    assert.deepEqual(lowerOnly, beside('=MINIMIZE(LAMBDA(p, SUMSQ(p-{-7,3})), {1,1}, -5, "inf")'));
    assert.notDeepEqual(lowerOnly, beside('=MINIMIZE(LAMBDA(p, SUMSQ(p-{-7,3})), {1,1}, 0, "inf")'));
    assert.notDeepEqual(lowerOnly, beside("=MINIMIZE(LAMBDA(p, SUMSQ(p-{-7,3})), {1,1}, -5, 0)"));
    // A stored 0 is a bound of 0, not a blank: x ≈ 0 on [0, 5], where a blank lower bound would leave x ≈ −3.
    const storedZero = beside("=MINIMIZE.SCALAR(LAMBDA(x, (x+3)^2), E1, C1)");
    assert.deepEqual(storedZero, beside("=MINIMIZE.SCALAR(LAMBDA(x, (x+3)^2), 0, 5)"));
    assert.notDeepEqual(storedZero, beside('=MINIMIZE.SCALAR(LAMBDA(x, (x+3)^2), "-inf", 5)'));
    // A range from a cell to itself is that cell, at either end.
    assert.deepEqual(beside("=MINIMIZE.SCALAR(LAMBDA(x, (x-2)^2), A1:A1, B1:B1)"), beside("=MINIMIZE.SCALAR(LAMBDA(x, (x-2)^2))"));
    assert.deepEqual(beside("=MINIMIZE.SCALAR(LAMBDA(x, (x-2)^2), D1:D1, A1:A1)"), beside('=MINIMIZE.SCALAR(LAMBDA(x, (x-2)^2), -5, "inf")'));
    // A bound range of several cells keeps its blank among numbers: x ≈ [3, 5], as {"inf", 5}, not [0, 5] as {0, 5}.
    const twoSides = beside("=MINIMIZE(LAMBDA(p, SUMSQ(p-{3,7})), {1,1}, , B1:C1)");
    assert.deepEqual(twoSides, beside('=MINIMIZE(LAMBDA(p, SUMSQ(p-{3,7})), {1,1}, , {"inf",5})'));
    assert.notDeepEqual(twoSides, beside("=MINIMIZE(LAMBDA(p, SUMSQ(p-{3,7})), {1,1}, , {0,5})"));
    assert.ok(
      twoSides.every((cell) => typeof cell === "number"),
      String(twoSides),
    );
    const blankVector = beside("=MINIMIZE(LAMBDA(p, (INDEX(p, 1)-3)^2), {1}, D1, A1)");
    assert.notDeepEqual(blankVector, beside("=MINIMIZE(LAMBDA(p, (INDEX(p, 1)-3)^2), {1}, -5, 0)"));
  });

  it("reads a blank bound from a call such as TAKE as no bound too", () => {
    const rows = [["", "", 2, 2]];
    const beside = (formula: string): unknown[] => spilledBeside(formula, rows).flat();
    const fromTake = beside('=MINIMIZE(LAMBDA(p, SUMSQ(p - {3, -1})), {0, 0}, TAKE(A1:B1, 1), C1:D1, "l-bfgs-b")');
    assert.deepEqual(fromTake, beside('=MINIMIZE(LAMBDA(p, SUMSQ(p - {3, -1})), {0, 0}, A1:B1, C1:D1, "l-bfgs-b")'));
    assert.notDeepEqual(fromTake, beside('=MINIMIZE(LAMBDA(p, SUMSQ(p - {3, -1})), {0, 0}, {0, 0}, C1:D1, "l-bfgs-b")'));
    const upperFromTake = beside('=MINIMIZE(LAMBDA(p, SUMSQ(p - {-3, 1})), {0, 0}, -C1:D1, TAKE(A1:B1, 1), "l-bfgs-b")');
    assert.deepEqual(upperFromTake, beside('=MINIMIZE(LAMBDA(p, SUMSQ(p - {-3, 1})), {0, 0}, -C1:D1, A1:B1, "l-bfgs-b")'));
    assert.notDeepEqual(upperFromTake, beside('=MINIMIZE(LAMBDA(p, SUMSQ(p - {-3, 1})), {0, 0}, -C1:D1, {0, 0}, "l-bfgs-b")'));
  });

  it("reads a function's bare name as a bound or an end as a value, not as cells", () => {
    ["DAYS360", "ATAN2"].forEach((name) => {
      assert.deepEqual(spilled(`=MINIMIZE(LAMBDA(p, SUMSQ(p)), {1}, ${name})`), ["#CALC!"], name);
      assert.deepEqual(spilled(`=MINIMIZE.SCALAR(LAMBDA(x, x^2), ${name}, 5)`), ["#CALC!"], name);
    });
  });

  it("MINIMIZE.SCALAR with both ends no bound runs Brent's method, as with none", () => {
    const brent = spilled("=MINIMIZE.SCALAR(LAMBDA(x, (x-2)^2))");
    ['"-inf", "inf"', '"inf", "inf"', '"-inf", "-inf"', "-1E+308, 1E+308"].forEach((ends) =>
      assert.deepEqual(spilled(`=MINIMIZE.SCALAR(LAMBDA(x, (x-2)^2), ${ends})`), brent, ends),
    );
    assert.deepEqual(spilled('=MINIMIZE.SCALAR(LAMBDA(x, (x-2)^2), "inf", "-inf")'), ["#NUM!"]);
  });

  it("Nelder-Mead from a start on a bound steps inward rather than collapsing its simplex there", () => {
    [
      ["{-1}, {-1}, {1}", 0.5],
      ["{1}, {-1}, {1}", 0.5],
      ["{0}, {0}, {0.0001}", 0.00005],
      ["{10}, {9.99}, {10.01}", 10.005],
    ].forEach(([box, minimum]) => {
      const [x] = spilled(`=MINIMIZE(LAMBDA(p, (INDEX(p, 1)-${minimum})^2), ${box}, "nelder-mead")`);
      assert.ok(typeof x === "number" && Math.abs(x - Number(minimum)) < LOCATION_TOLERANCE, `${box}: ${String(x)}`);
    });
  });

  it("L-BFGS-B in a box narrower than its difference step still finds the slope", () => {
    const [x] = spilled('=MINIMIZE(LAMBDA(p, (INDEX(p, 1)-1E-8)^2), {5E-9}, {0}, {1E-8}, "l-bfgs-b")');
    assert.ok(typeof x === "number" && Math.abs(x - 1e-8) < 1e-12, String(x));
  });

  it("a start outside the bounds is clipped into them, as scipy does", () => {
    const [x] = spilled('=MINIMIZE(LAMBDA(p, (INDEX(p, 1)-3)^2), {10}, {0}, {2}, "nelder-mead")');
    assert.ok(typeof x === "number" && Math.abs(x - 2) < LOCATION_TOLERANCE, String(x));
  });

  it("an error after the first point counts as +∞: the search keeps out of LN's domain edge", () => {
    const [x, value] = spilled("=MINIMIZE(LAMBDA(p, INDEX(p, 1)*LN(INDEX(p, 1))), {2})");
    assert.ok(typeof x === "number" && typeof value === "number" && Math.abs(x - Math.exp(-1)) < LOCATION_TOLERANCE, `${x} ${value}`);
  });

  it("MAXIMIZE answers f itself, at the point MINIMIZE of −f finds", () => {
    const maximum = spilled("=MAXIMIZE(LAMBDA(p, -SUMSQ(p-{1,2})+5), {0, 0})");
    const minimum = spilled("=MINIMIZE(LAMBDA(p, SUMSQ(p-{1,2})-5), {0, 0})");
    assert.deepEqual(maximum.slice(0, 2), minimum.slice(0, 2));
    assert.equal(maximum[2], -Number(minimum[2]));
  });
});

describe("the evaluation budget", () => {
  it("an objective falling without bound spends at most the budget, then is #NUM!", () => {
    (["nelder-mead", "bfgs", "l-bfgs-b"] as const).forEach((method) => {
      const calls = { count: 0 };
      const answer = minimizeVector({ f: (x) => -(x[0] ?? 0) - (x[1] ?? 0), start: [0, 0], method, sense: 1 }, (steps) => (calls.count += steps));
      assert.equal(answer, NUM_ERROR, method);
      assert.ok(calls.count <= evaluationBudget(2), `${method}: ${calls.count}`);
    });
  });

  it("the evaluations reported are the LAMBDA calls made", () => {
    const calls = { count: 0 };
    const answer = minimizeVector({ f: (x) => ((x[0] ?? 0) - 1) ** 2, start: [5], method: "nelder-mead", sense: 1 }, (steps) => (calls.count += steps));
    assert.ok(!isSpreadsheetErrorValue(answer));
    assert.equal(answer.evaluations, calls.count);
  });

  it("the evaluations reported and metered include the constraint LAMBDAs' calls", () => {
    const calls = { count: 0 };
    const constraints = {
      linearInequalities: { coefficients: [], rhs: [] },
      linearEqualities: { coefficients: [], rhs: [] },
      inequalities: (x: number[]) => [(x[0] ?? 0) - 1],
      equalities: (x: number[]) => [x[0] ?? 0],
    };
    const answer = minimizeVector({ f: (x) => (x[0] ?? 0) ** 2, start: [0], method: "slsqp", sense: 1, constraints }, (steps) => (calls.count += steps));
    assert.ok(!isSpreadsheetErrorValue(answer));
    assert.equal(answer.evaluations, calls.count);
  });

  it("the budget grows with the coordinates up to a cap", () => {
    assert.ok(evaluationBudget(1) < evaluationBudget(2));
    assert.equal(evaluationBudget(1000), evaluationBudget(2000));
  });
});

const baseSeed = Number(process.env["MINIMIZE_SEED"] ?? Date.now() % 1_000_000);

/** A convex quadratic Σ wᵢ(xᵢ − cᵢ)² + d, with its minimiser c. */
function quadratic(random: Random, size: number): { f: (x: number[]) => number; centre: number[]; floor: number; weights: number[] } {
  const centre = Array.from({ length: size }, () => pick(random, [1, 10, 1000]) * (2 * random() - 1));
  const weights = Array.from({ length: size }, () => pick(random, [0.01, 1, 100]) * (0.5 + random()));
  const floor = 10 * random() - 5;
  return { f: (x) => x.reduce((total, value, index) => total + (weights[index] ?? 0) * (value - (centre[index] ?? 0)) ** 2, floor), centre, floor, weights };
}

const near = (found: number[], expected: number[]): boolean =>
  found.every((value, index) => Math.abs(value - (expected[index] ?? 0)) <= LOCATION_TOLERANCE * scale(expected[index] ?? 0));

/** Within what f's resolution allows: a coordinate of weight w is pinned only to √(slack·max(1, |d|)/w) by f's value. */
const resolved = (found: number[], { centre, floor, weights }: { centre: number[]; floor: number; weights: number[] }): boolean =>
  found.every((value, index) => {
    const reach = Math.sqrt((OBJECTIVE_SLACK * scale(floor)) / (weights[index] ?? 1));
    return Math.abs(value - (centre[index] ?? 0)) <= LOCATION_TOLERANCE * scale(centre[index] ?? 0) + reach;
  });

const fixedQuadratic = (weights: number[], centre: number[], floor: number) => ({
  f: (x: number[]): number => x.reduce((total, value, index) => total + (weights[index] ?? 0) * (value - (centre[index] ?? 0)) ** 2, floor),
  centre,
  floor,
  weights,
});

describe("cases the generated objectives once failed", () => {
  it("L-BFGS-B near a bound takes its slope to second order, so it converges where a one-sided difference stalled", () => {
    const { f, centre } = fixedQuadratic([0.0138, 0.0089, 133.26], [-4.2319474602118134, 412.786272354424, -369.32798754423857], -3.49);
    const box: Box = {
      lower: [-3.7825244339182973, 411.75014494080096, -369.36843444779515],
      upper: [-1.9008810762315989, 412.78818109072745, -367.6205850348342],
    };
    const answer = quasiNewton(f, [1.58, -1.63, 0.83], { evaluations: evaluationBudget(3), bounds: box });
    assert.ok(answer.converged && near(answer.x, [box.lower[0] ?? 0, centre[1] ?? 0, centre[2] ?? 0]), JSON.stringify(answer));
  });

  it("a quasi-Newton search flat to f's rounding far from 0 stops converged rather than drifting to the budget", () => {
    const problem = fixedQuadratic([101.93255483172834, 147.38254088442773], [-572.8469053283334, 432.75386188179255], 2.0149926492013037);
    const box: Box = { lower: [-573.3067741347477, 432.11738645192236], upper: [-571.3068541784305, 433.98820675793104] };
    const answer = quasiNewton(problem.f, [-1.6202876614406705, 0.49047295842319727], { evaluations: evaluationBudget(2), bounds: box });
    assert.ok(answer.converged && resolved(answer.x, problem), JSON.stringify(answer));
  });

  it("a quasi-Newton line search needs f to fall strictly, so it stops at the minimum rather than drifting there to the budget", () => {
    const problem = fixedQuadratic(
      [0.013806960985530168, 0.008918330734595657, 133.26028829906136],
      [-6.078493939712644, 0.26219049282372, 732.1703000925481],
      -3.4910797653719783,
    );
    const box: Box = {
      lower: [-5.8896415159106255, -0.18878632271662354, 731.4636119538918],
      upper: [-4.734515417832881, 0.823836412280798, 732.7965265489183],
    };
    const answer = quasiNewton(problem.f, [1.3543479312211275, -0.3038181532174349, 0.01894041895866394], { evaluations: evaluationBudget(3), bounds: box });
    assert.ok(answer.converged && answer.evaluations < evaluationBudget(3), JSON.stringify(answer));
  });

  it("Nelder-Mead restarts a simplex that collapsed short of the minimum", () => {
    const problem = fixedQuadratic(
      [0.006918208559509367, 0.0089873576303944, 146.03619899135083, 0.01421432982897386],
      [0.7295075855217874, 0.1624797424301505, -263.56557570397854, -0.9924761154688895],
      -1.6911133215762675,
    );
    const minimum = minimizeVector({
      f: problem.f,
      start: [-0.8979912763461471, -1.0772140566259623, -1.6512607270851731, 0.08451167028397322],
      method: "nelder-mead",
      sense: 1,
    });
    assert.ok(!isSpreadsheetErrorValue(minimum) && resolved(minimum.x, problem), JSON.stringify(minimum));
  });
});

describe(`generated objectives (seed ${baseSeed}; rerun with MINIMIZE_SEED=${baseSeed})`, () => {
  // Nelder-Mead may run out of evaluations crawling along a badly scaled valley (scipy's does too); that is #NUM!, never a wrong point.
  it("every method finds a convex quadratic's minimiser or, Nelder-Mead only, gives up; MAXIMIZE of its negation the same", () => {
    forTrials(baseSeed, 60, (random) => {
      const size = 1 + Math.floor(random() * 4);
      const problem = quadratic(random, size);
      const { f, centre, floor } = problem;
      const start = Array.from({ length: size }, () => 4 * random() - 2);
      const method = pick<MinimizeMethod>(random, ["nelder-mead", "bfgs", "l-bfgs-b"]);
      const minimum = minimizeVector({ f, start, method, sense: 1 });
      const maximum = minimizeVector({ f: (x) => -f(x), start, method, sense: -1 });
      if (method === "nelder-mead" && isSpreadsheetErrorValue(minimum)) {
        assert.deepEqual([minimum, maximum], [NUM_ERROR, NUM_ERROR]);
        return;
      }
      assert.ok(!isSpreadsheetErrorValue(minimum) && !isSpreadsheetErrorValue(maximum), `${method} ${JSON.stringify(centre)}`);
      assert.ok(
        resolved(minimum.x, problem) && minimum.value - floor <= OBJECTIVE_SLACK * scale(floor),
        `${method} ${JSON.stringify(minimum)} ${JSON.stringify(centre)}`,
      );
      assert.deepEqual(maximum.x, minimum.x);
      assert.equal(maximum.value, -minimum.value);
    });
  });

  it("a bounded search stays in its box and ends at the minimiser clipped into it, as far as f resolves it", () => {
    forTrials(baseSeed + 1, 60, (random) => {
      const size = 1 + Math.floor(random() * 3);
      const { f, centre, weights } = quadratic(random, size);
      const lower = centre.map((value) => value - 2 * random() + 0.5);
      const box: Box = { lower, upper: lower.map((value) => value + 1 + random()) };
      const inside = (x: number[]): boolean => x.every((value, index) => value >= (box.lower[index] ?? 0) && value <= (box.upper[index] ?? 0));
      const seen: number[][] = [];
      const start = Array.from({ length: size }, () => 4 * random() - 2);
      const answer = quasiNewton((x) => (seen.push(x), f(x)), start, { evaluations: evaluationBudget(size), bounds: box });
      assert.ok(
        answer.converged && seen.every(inside),
        JSON.stringify({ converged: answer.converged, out: seen.filter((x) => !inside(x)).slice(0, 2), start, box, centre, answer }),
      );
      const clipped = centre.map((value, index) => Math.min(Math.max(value, box.lower[index] ?? 0), box.upper[index] ?? 0));
      assert.ok(resolved(answer.x, { centre: clipped, floor: f(clipped), weights }), `${JSON.stringify(answer.x)} vs ${JSON.stringify(clipped)}`);
    });
  });

  it("Nelder-Mead in a box no point reaches searches exactly as it does without one; with a box, every point stays inside", () => {
    forTrials(baseSeed + 2, 200, (random) => {
      const size = 1 + Math.floor(random() * 4);
      const { f } = quadratic(random, size);
      const start = Array.from({ length: size }, () => pick(random, [0, 10 * random() - 5]));
      const limits = { evaluations: pick(random, [5, 50, 400]), valueTolerance: 1e-10, pointTolerance: 1e-8 };
      const wide: Box = { lower: start.map(() => -1e300), upper: start.map(() => 1e300) };
      assert.deepEqual(nelderMead(f, start, { ...limits, bounds: wide }), nelderMead(f, start, limits));
      const box: Box = { lower: start.map((value) => value - random()), upper: start.map((value) => value + random()) };
      const seen: number[][] = [];
      nelderMead((x) => (seen.push(x), f(x)), start, { ...limits, bounds: box });
      assert.ok(seen.every((x) => x.every((value, index) => value >= (box.lower[index] ?? 0) && value <= (box.upper[index] ?? 0))));
    });
  });

  it("the scalar searches find a parabola's vertex, inside a bracket or a box, and MAXIMIZE.SCALAR mirrors it", () => {
    forTrials(baseSeed + 3, 100, (random) => {
      const [vertex, width, floor] = [pick(random, [1, 100, 1e4]) * (2 * random() - 1), pick(random, [0.01, 1, 100]), 10 * random() - 5];
      const f = (x: number): number => width * (x - vertex) ** 2 + floor;
      const box = [vertex - 3 * random(), vertex + 3 * random()] as const;
      [brentMinimum(f, SCALAR_TOLERANCE), boundedMinimum(f, box[0], box[1], SCALAR_TOLERANCE)].forEach((minimum) => {
        assert.ok(!isSpreadsheetErrorValue(minimum) && Math.abs(minimum.x - vertex) <= 1e-6 * scale(vertex), `${JSON.stringify(minimum)} vs ${vertex}`);
      });
      const [low, high] = [minimizeScalar(f, box, SCALAR_TOLERANCE, 1), minimizeScalar((x) => -f(x), box, SCALAR_TOLERANCE, -1)];
      assert.ok(!isSpreadsheetErrorValue(low) && !isSpreadsheetErrorValue(high));
      assert.equal(high.x, low.x);
      assert.equal(high.value, -low.value);
    });
  });
});
