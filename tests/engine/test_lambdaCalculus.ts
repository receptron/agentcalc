// INTEGRATE, ROOT and DERIVATIVE, which Excel and Google Sheets do not have. Checked against scipy 1.18.1
// (fixtures/lambda-calculus-reference.json, from tests/tools/generate_lambda_calculus_reference.py): quad's
// integral within the two error estimates (and quad's estimate itself where quad sums one piece), brentq's and the secant method's root within their tolerance, and
// derivative's / hessian's value within its error estimate beside the closed form. Then the argument rules
// both ways, the evaluation budgets, and generated properties, which print their seed; rerun one with
// LAMBDA_CALCULUS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { forTrials, type Random } from "./seededRandom.ts";
import { brentRoot, secantRoot } from "../../src/engine/functions/brent-math.ts";
import { integrateFunction, MAX_INTERVALS, type Sample } from "../../src/engine/functions/lambda-quadrature-math.ts";
import { derivativeAt } from "../../src/engine/functions/richardson-math.ts";
import { isSpreadsheetErrorValue, NUM_ERROR, type SpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import type { WorkMeter } from "../../src/engine/workMeter.ts";

// Rounding left in a value of this size after the engine's own arithmetic.
const ROUNDING = 64 * Number.EPSILON;
// The closed form's tolerance for a derivative, relative to its size past 1.
const DERIVATIVE_TOLERANCE = 1e-9;
// The finite range's rule's points per piece.
const RULE_POINTS = 21;
// Two error estimates of one piece by the same rule agree but for the rounding of its sums.
const SAME_RULE_AGREEMENT = 1e-6;

interface IntegralCase {
  kind: "integrate";
  formula: string;
  value: number;
  abserr: number;
  /** How many pieces quad summed. */
  pieces: number;
}

interface RootCase {
  kind: "root";
  formula: string;
  root: number | null;
  tolerance: number;
}

interface DerivativeCase {
  kind: "derivative";
  formula: string;
  value: number | null;
  error: number | null;
  exact: number;
  success: boolean;
}

type ReferenceCase = IntegralCase | RootCase | DerivativeCase;

const field = (value: object, key: string): unknown => Reflect.get(value, key);
const isNumberOrNull = (value: unknown): value is number | null => value === null || typeof value === "number";

const isReferenceCase = (value: unknown): value is ReferenceCase => {
  if (!isObject(value) || typeof field(value, "formula") !== "string") return false;
  const kind = field(value, "kind");
  if (kind === "integrate") return ["value", "abserr", "pieces"].every((key) => typeof field(value, key) === "number");
  if (kind === "root") return isNumberOrNull(field(value, "root")) && typeof field(value, "tolerance") === "number";
  return kind === "derivative" && isNumberOrNull(field(value, "value")) && isNumberOrNull(field(value, "error")) && typeof field(value, "exact") === "number";
};

const cases = referenceCases("lambda-calculus-reference.json", isReferenceCase);

/** INTEGRATE's value and error estimate: the formula with part "error" added. */
function integralWithError(formula: string): [unknown, unknown] {
  const [[value, error] = []] = spilledBeside(formula.replace(/\)$/, ', , "error")'), [[""]]);
  return [value, error];
}

const scale = (value: number): number => Math.max(1, Math.abs(value));

describe("INTEGRATE agrees with scipy's quad within the two error estimates", () => {
  cases.forEach((reference) => {
    if (reference.kind !== "integrate") return;
    it(reference.formula, () => {
      const [value, error] = integralWithError(reference.formula);
      assert.ok(typeof value === "number" && typeof error === "number" && error >= 0, `${reference.formula}: ${String(value)} ${String(error)}`);
      assert.ok(Math.abs(value - reference.value) <= error + reference.abserr + ROUNDING * scale(reference.value), `${value} vs ${reference.value}`);
      assert.equal(formulaValue(reference.formula), value);
      if (reference.pieces === 1) assert.ok(Math.abs(error - reference.abserr) <= SAME_RULE_AGREEMENT * reference.abserr, `${error} vs ${reference.abserr}`);
    });
  });
});

// Integrands whose samples the engine and Python round alike, so one piece summed in QUADPACK's order is quad's double.
const SAME_SAMPLES = [
  "=INTEGRATE(LAMBDA(x, x^2), 0, 1)",
  "=INTEGRATE(LAMBDA(x, x^3-2*x), 3, -2)",
  "=INTEGRATE(LAMBDA(x, 1E-12*x), 0, 1)",
  '=INTEGRATE(LAMBDA(x, 1/((1+x)*(1+x)*(1+x)*(1+x))), 0, "inf")',
];

describe("INTEGRATE answers quad's double where quad sums one piece of samples rounded alike", () => {
  SAME_SAMPLES.forEach((formula) => {
    it(formula, () => {
      const reference = cases.find((candidate) => candidate.formula === formula);
      assert.ok(reference?.kind === "integrate" && reference.pieces === 1, formula);
      assert.equal(formulaValue(formula), reference.value);
    });
  });
});

describe("ROOT agrees with brentq and root_scalar's secant method within their tolerance", () => {
  cases.forEach((reference) => {
    if (reference.kind !== "root") return;
    it(reference.formula, () => {
      const value = formulaValue(reference.formula);
      if (reference.root === null) return assert.equal(value, "#NUM!");
      assert.ok(typeof value === "number" && Math.abs(value - reference.root) <= reference.tolerance, `${String(value)} vs ${reference.root}`);
    });
  });
});

describe("DERIVATIVE matches the closed form, and scipy within its error estimate where scipy succeeds", () => {
  cases.forEach((reference) => {
    if (reference.kind !== "derivative") return;
    it(reference.formula, () => {
      const value = formulaValue(reference.formula);
      const slack = DERIVATIVE_TOLERANCE * scale(reference.exact);
      assert.ok(typeof value === "number" && Math.abs(value - reference.exact) <= slack, `${String(value)} vs ${reference.exact}`);
      if (reference.success && reference.value !== null && reference.error !== null) assert.ok(Math.abs(value - reference.value) <= reference.error + slack);
    });
  });
});

describe("the function argument", () => {
  it("is a LAMBDA of one parameter or a one-argument function's name; anything else is #VALUE!", () => {
    assert.equal(formulaValue("=INTEGRATE(SIN, 0, 0)"), 0);
    assert.ok(Math.abs(Number(formulaValue("=INTEGRATE(COS, 0, PI()/2)")) - 1) < ROUNDING);
    ["=INTEGRATE(LAMBDA(x, y, x), 0, 1)", "=INTEGRATE(5, 0, 1)", "=ROOT(POWER, 0, 1)", "=DERIVATIVE(LAMBDA(x, y, x+y), 1)", '=ROOT("x", 1)'].forEach(
      (formula) => assert.equal(formulaValue(formula), "#VALUE!", formula),
    );
  });

  it("answering an error at a point gives that error, and a non-number #VALUE!", () => {
    assert.equal(formulaValue("=INTEGRATE(LAMBDA(x, NA()), 0, 1)"), "#N/A");
    assert.equal(formulaValue("=INTEGRATE(LAMBDA(x, 1/(x-0.5)), 0, 1)"), "#DIV/0!");
    assert.equal(formulaValue("=ROOT(LAMBDA(x, NA()), 0, 1)"), "#N/A");
    ['=INTEGRATE(LAMBDA(x, "a"), 0, 1)', "=INTEGRATE(LAMBDA(x, x>0), 0, 1)", "=ROOT(LAMBDA(x, {1,2}), 1)", '=DERIVATIVE(LAMBDA(x, ""), 1)'].forEach((formula) =>
      assert.equal(formulaValue(formula), "#VALUE!", formula),
    );
  });
});

describe("INTEGRATE's limits, tolerance and part", () => {
  it("reads an infinite limit from inf in any case or from ±1E+308, and flips reversed limits", () => {
    const half = Math.PI / 2;
    ['"inf"', '"INF"', '"+inf"', "1E+308"].forEach((upper) => {
      const value = formulaValue(`=INTEGRATE(LAMBDA(x, 1/(1+x^2)), 0, ${upper})`);
      assert.ok(typeof value === "number" && Math.abs(value - half) < 1e-9, upper);
    });
    assert.ok(Math.abs(Number(formulaValue('=INTEGRATE(LAMBDA(x, 1/(1+x^2)), "-inf", -1E+308)'))) === 0);
    ['"constructor"', '"__proto__"'].forEach((word) => {
      assert.equal(formulaValue(`=INTEGRATE(LAMBDA(x, x), 0, ${word})`), "#VALUE!", word);
      assert.equal(formulaValue(`=INTEGRATE(LAMBDA(x, x), ${word}, 0)`), "#VALUE!", word);
    });
    assert.equal(formulaValue("=INTEGRATE(LAMBDA(x, x), 1, 0)"), -0.5);
    assert.equal(formulaValue("=INTEGRATE(LAMBDA(x, x), 2, 2)"), 0);
    // A pair of samples whose sum alone passes the largest double is weighted one by one; a total past it is still #NUM!.
    const huge = formulaValue("=INTEGRATE(LAMBDA(x, 1E+308*x*x), -1, 1)");
    assert.ok(typeof huge === "number" && Math.abs(huge - (2 / 3) * 1e308) <= 1e-12 * huge, String(huge));
    assert.equal(formulaValue("=INTEGRATE(LAMBDA(x, 1E+308*x*x), -2, 2)"), "#NUM!");
    const line = formulaValue('=INTEGRATE(LAMBDA(x, x*EXP(-(x^2))), "-inf", "inf")');
    assert.ok(typeof line === "number" && Math.abs(line) < 1e-12, String(line));
  });

  it("answers #NUM! for a divergent integral and a tolerance at or below 0, and #VALUE! for a bad word or limit", () => {
    [
      "=INTEGRATE(LAMBDA(x, 1/x), 0, 1)",
      '=INTEGRATE(LAMBDA(x, 1/x), 1, "inf")',
      // An odd integrand over the whole line diverges, though QAGI's folded f(x) + f(−x) would answer 0.
      '=INTEGRATE(LAMBDA(x, x), "-inf", "inf")',
      '=INTEGRATE(LAMBDA(x, x/(1+x^2)), "-inf", "inf")',
      '=INTEGRATE(LAMBDA(x, SIN(x)), "-inf", "inf")',
      // Every sample is finite, but the integral overflows.
      "=INTEGRATE(LAMBDA(x, 1E+307), 0, 20)",
      '=INTEGRATE(LAMBDA(x, 1E+308*EXP(-ABS(x))), "-inf", "inf")',
      "=INTEGRATE(LAMBDA(x, x), 0, 1, 0)",
      "=INTEGRATE(LAMBDA(x, x), 0, 1, -1)",
    ].forEach((formula) => assert.equal(formulaValue(formula), "#NUM!", formula));
    ['=INTEGRATE(LAMBDA(x, x), 0, 1, , "both")', '=INTEGRATE(LAMBDA(x, x), "infinity", 1)', '=INTEGRATE(LAMBDA(x, x), 0, "a")'].forEach((formula) =>
      assert.equal(formulaValue(formula), "#VALUE!", formula),
    );
    assert.equal(formulaValue("=INTEGRATE(LAMBDA(x, x), 1/0, 1)"), "#DIV/0!");
  });

  it('spills the value beside its error estimate for part "error", and a looser tolerance does no more work', () => {
    const [[value, error] = []] = spilledBeside('=INTEGRATE(LAMBDA(x, SQRT(x)), 0, 4, , "error")', [[""]]);
    assert.ok(typeof value === "number" && typeof error === "number" && Math.abs(value - 16 / 3) <= error + ROUNDING * 16);
    const [[loose] = []] = spilledBeside('=INTEGRATE(LAMBDA(x, SQRT(x)), 0, 4, 1E-3, "value")', [[""]]);
    assert.ok(typeof loose === "number" && Math.abs(loose - 16 / 3) <= 1e-3 * (16 / 3));
  });
});

describe("ROOT's bracket, guess and tolerance", () => {
  it("answers an end that is a root, and #NUM! with no sign change, a tolerance at or below 0, or a secant search that fails", () => {
    assert.equal(formulaValue("=ROOT(LAMBDA(x, x-1), 1, 2)"), 1);
    assert.equal(formulaValue("=ROOT(LAMBDA(x, x-2), 1, 2)"), 2);
    ["=ROOT(LAMBDA(x, x^2+1), -1, 1)", "=ROOT(LAMBDA(x, x^2-1), -2, 2)", "=ROOT(LAMBDA(x, x-1), 0, 2, 0)", "=ROOT(LAMBDA(x, x^2+1), 1)"].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula),
    );
  });

  it("takes a tolerance only with a bracket, and a looser one stops sooner within it", () => {
    assert.equal(formulaValue("=ROOT(LAMBDA(x, x-1), 0, , 1E-3)"), "#VALUE!");
    const loose = formulaValue("=ROOT(LAMBDA(x, x^3-2), 0, 2, 1E-4)");
    assert.ok(typeof loose === "number" && Math.abs(loose - Math.cbrt(2)) <= 1e-4);
  });
});

describe("DERIVATIVE's order and x", () => {
  it("answers each x of an array in its shape, an error x as itself", () => {
    const spilled = spilledBeside("=DERIVATIVE(LAMBDA(x, x^3), IF({1,2;3,4}=4, 1/0, {1,2;3,4}), 2)", [[""]]);
    assert.deepEqual(spilled.length, 2);
    [6, 12, 18].forEach((expected, index) => {
      const value = spilled[Math.floor(index / 2)]?.[index % 2];
      assert.ok(typeof value === "number" && Math.abs(value - expected) < 1e-9 * expected);
    });
    assert.equal(spilled[1]?.[1], "#DIV/0!");
  });

  it("answers #NUM! for an order other than 1 or 2 and where the function has no derivative to find", () => {
    ["=DERIVATIVE(SIN, 1, 0)", "=DERIVATIVE(SIN, 1, 3)", "=DERIVATIVE(SIN, 1, 1.5)", "=DERIVATIVE(LAMBDA(x, LN(x)), 0)", "=DERIVATIVE(SQRT, 0)"].forEach(
      (formula) => assert.equal(formulaValue(formula), "#NUM!", formula),
    );
    assert.equal(formulaValue("=DERIVATIVE(ABS, 0)"), 0);
  });

  it("steps back from the edge of the function's domain", () => {
    const value = formulaValue("=DERIVATIVE(LAMBDA(x, LN(x)), 0.01)");
    assert.ok(typeof value === "number" && Math.abs(value - 100) < 1e-9 * 100, String(value));
  });
});

/** A meter that counts every evaluation. */
function counter(): { meter: WorkMeter; count: () => number } {
  const state = { steps: 0 };
  return { meter: (steps) => void (state.steps += steps), count: () => state.steps };
}

const sample =
  (f: (x: number) => number): Sample =>
  (x) => {
    const value = f(x);
    return Number.isFinite(value) ? value : NUM_ERROR;
  };

const alwaysFailing: Sample = () => NUM_ERROR;

describe("every evaluation is told to the work meter, within a budget", () => {
  it("quadrature that does not settle stops at its interval budget", () => {
    const { meter, count } = counter();
    assert.deepEqual(
      integrateFunction(
        sample((x) => 1 / x),
        0,
        1,
        1.49e-8,
        meter,
      ),
      NUM_ERROR,
    );
    assert.ok(count() > 0 && count() <= RULE_POINTS * (2 * MAX_INTERVALS - 1), String(count()));
  });

  it("Brent's method stops at 100 iterations and the secant method at 50", () => {
    const brent = counter();
    assert.deepEqual(
      brentRoot(
        sample((x) => (x - 1) ** 3),
        -2,
        5,
        2e-12,
        brent.meter,
      ),
      NUM_ERROR,
    );
    assert.ok(brent.count() <= 102, String(brent.count()));
    const secant = counter();
    assert.deepEqual(
      secantRoot(
        sample((x) => x * x + 1),
        1,
        secant.meter,
      ),
      NUM_ERROR,
    );
    assert.ok(secant.count() <= 52, String(secant.count()));
  });

  it("a sample that is no finite number stops either root finder with #NUM!", () => {
    assert.deepEqual(
      brentRoot(
        sample((x) => (x === 0 ? -1 : Number.NaN)),
        -1,
        1,
      ),
      NUM_ERROR,
    );
    assert.deepEqual(
      secantRoot(
        sample((x) => (x === 1 ? -1 : Infinity)),
        1,
      ),
      NUM_ERROR,
    );
  });

  it("a derivative that never settles spends a bounded number of evaluations", () => {
    const { meter, count } = counter();
    assert.deepEqual(derivativeAt(alwaysFailing, 1, 2, meter), NUM_ERROR);
    const noisy = counter();
    derivativeAt(
      sample((x) => Math.sin(1e6 * x)),
      1,
      1,
      noisy.meter,
    );
    assert.ok(count() <= 200 && noisy.count() <= 200, `${count()} ${noisy.count()}`);
  });
});

/** A polynomial's coefficients, constant first, each in [-5, 5]. */
const polynomial = (random: Random): number[] => Array.from({ length: 1 + Math.floor(random() * 7) }, () => 10 * random() - 5);
const valueOf = (coefficients: readonly number[], x: number): number => coefficients.reduceRight((sum, coefficient) => sum * x + coefficient, 0);
const antiderivative = (coefficients: readonly number[]): number[] => [0, ...coefficients.map((coefficient, power) => coefficient / (power + 1))];
const derivativeOf = (coefficients: readonly number[]): number[] => coefficients.slice(1).map((coefficient, power) => coefficient * (power + 1));
const isError = (value: unknown): value is SpreadsheetError => isSpreadsheetErrorValue(value);

const baseSeed = Number(process.env["LAMBDA_CALCULUS_SEED"] ?? Date.now() % 1_000_000);

describe(`generated functions (seed ${baseSeed}; rerun with LAMBDA_CALCULUS_SEED=${baseSeed})`, () => {
  it("a polynomial's integral is its antiderivative's difference, within the error estimate; reversed, its negation", () => {
    forTrials(baseSeed, 200, (random) => {
      const coefficients = polynomial(random);
      const [lower, upper] = [6 * random() - 3, 6 * random() - 3];
      const integral = integrateFunction(
        sample((x) => valueOf(coefficients, x)),
        lower,
        upper,
        1.49e-8,
      );
      const reversed = integrateFunction(
        sample((x) => valueOf(coefficients, x)),
        upper,
        lower,
        1.49e-8,
      );
      assert.ok(!isError(integral) && !isError(reversed), "a polynomial integrates");
      const exact = valueOf(antiderivative(coefficients), upper) - valueOf(antiderivative(coefficients), lower);
      assert.ok(Math.abs(integral.value - exact) <= integral.error + 1e-12 * scale(exact), `${JSON.stringify(coefficients)} ${lower} ${upper}`);
      assert.equal(reversed.value, -integral.value);
    });
  });

  it("an integral splits at any point between its limits", () => {
    forTrials(baseSeed + 1, 100, (random) => {
      const [rate, frequency] = [2 * random() - 1, 10 * random()];
      const f = sample((x) => Math.exp(rate * x) * Math.sin(frequency * x));
      const [lower, middle, upper] = [0, 3 * random(), 3];
      const [whole, left, right] = [
        integrateFunction(f, lower, upper, 1e-12),
        integrateFunction(f, lower, middle, 1e-12),
        integrateFunction(f, middle, upper, 1e-12),
      ];
      assert.ok(!isError(whole) && !isError(left) && !isError(right));
      assert.ok(Math.abs(whole.value - left.value - right.value) <= whole.error + left.error + right.error + 1e-13, `${rate} ${frequency} ${middle}`);
    });
  });

  it("Brent's method finds the one root of (x − r)(1 + (x − c)²) in any bracket around it, to xtol + 4ε|r|", () => {
    forTrials(baseSeed + 2, 300, (random) => {
      const [root, centre] = [20 * random() - 10, 20 * random() - 10];
      const f = sample((x) => (x - root) * (1 + (x - centre) ** 2));
      const found = brentRoot(f, root - 5 * random() - 1e-3, root + 5 * random() + 1e-3);
      assert.ok(!isError(found) && Math.abs(found - root) <= 2e-12 + 4 * Number.EPSILON * Math.abs(root) + ROUNDING, `${root} ${centre}`);
    });
  });

  it("the secant method from near a simple root reaches it or answers #NUM!, never another point", () => {
    forTrials(baseSeed + 3, 300, (random) => {
      const root = 20 * random() - 10;
      const f = sample((x) => Math.atan(x - root) + 0.1 * (x - root));
      const found = secantRoot(f, root + random() - 0.5);
      assert.ok(isError(found) || Math.abs(found - root) <= 1e-7, `${root}`);
    });
  });

  it("a polynomial's first and second derivatives agree with differentiating its coefficients", () => {
    forTrials(baseSeed + 4, 200, (random) => {
      const coefficients = polynomial(random);
      const x = 6 * random() - 3;
      ([1, 2] as const).forEach((order) => {
        const exact = valueOf(order === 1 ? derivativeOf(coefficients) : derivativeOf(derivativeOf(coefficients)), x);
        const found = derivativeAt(
          sample((t) => valueOf(coefficients, t)),
          x,
          order,
        );
        assert.ok(!isError(found) && Math.abs(found.value - exact) <= 1e-8 * scale(exact), `${JSON.stringify(coefficients)} ${x} ${order}`);
      });
    });
  });
});
