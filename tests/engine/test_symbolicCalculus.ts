// DERIV.TEXT and TAYLOR, which Excel and Google Sheets do not have. Checked against sympy 1.14.0
// (fixtures/symbolic-reference.json, from tests/tools/generate_symbolic_reference.py): DERIV.TEXT's text,
// re-entered as a LAMBDA, is evaluated at each point against sympy's diff, and TAYLOR's coefficients against
// series(...).removeO(). Then the argument rules both ways, the text's shape, and generated expressions on
// which the two independent methods must agree; they print their seed (rerun with SYMBOLIC_SEED=<seed>).

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { formulaValue, spilledBeside, spilledColumnBeside } from "./formulaAnswers.ts";
import { referenceCases } from "./referenceFixture.ts";
import { isObject } from "./referenceTableCase.ts";
import { isSpreadsheetErrorValue } from "../../src/engine/spreadsheet-errors.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { ExprStore, treeSize } from "../../src/engine/functions/symbolic-expression.ts";
import { parseBody } from "../../src/engine/functions/symbolic-parse.ts";
import { expressionText } from "../../src/engine/functions/symbolic-print.ts";
import { divideSeries, lnSeries, powerSeries, sineCosine, tanhSeries, variableSeries } from "../../src/engine/functions/taylor-series-math.ts";

// Both sides are exact to rounding; what is left is the rounding of a few dozen operations.
const AGREEMENT = 1e-9;

interface SymbolicCase {
  body: string;
  points: number[];
  derivatives: Record<string, (number | null)[]>;
  x0: number | null;
  taylor: (number | null)[] | null;
}

const isNumberOrNull = (value: unknown): boolean => value === null || typeof value === "number";
const isList = (value: unknown): value is (number | null)[] => Array.isArray(value) && value.every(isNumberOrNull);

const isSymbolicCase = (value: unknown): value is SymbolicCase =>
  isObject(value) &&
  typeof Reflect.get(value, "body") === "string" &&
  isList(Reflect.get(value, "points")) &&
  isObject(Reflect.get(value, "derivatives")) &&
  isNumberOrNull(Reflect.get(value, "x0")) &&
  (Reflect.get(value, "taylor") === null || isList(Reflect.get(value, "taylor")));

const cases = referenceCases("symbolic-reference.json", isSymbolicCase);
const TAYLOR_ORDER = 6;

const close = (actual: unknown, expected: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= AGREEMENT * Math.max(1, Math.abs(expected));

/** DERIV.TEXT's text for a body in x. */
function derivativeText(body: string, order: number): string {
  const text = formulaValue(`=DERIV.TEXT(LAMBDA(x, ${body}), , ${order})`);
  assert.equal(typeof text, "string", `${body} order ${order}: ${String(text)}`);
  return String(text);
}

/** The text's value at `point`, re-entered as a LAMBDA. */
function valueOfText(text: string, point: number): unknown {
  return formulaValue(`=LAMBDA(x, ${text})(${point})`);
}

describe("DERIV.TEXT agrees with sympy's diff at every point", () => {
  cases.forEach(({ body, points, derivatives }) => {
    it(body, () => {
      Object.entries(derivatives).forEach(([order, values]) => {
        const text = derivativeText(body, Number(order));
        assert.ok(!text.startsWith("#"), `${body} order ${order}: ${text}`);
        points.forEach((point, i) => {
          const expected = values[i];
          if (expected === null || expected === undefined || point === null) return;
          const actual = valueOfText(text, point);
          assert.ok(close(actual, expected), `${body} order ${order} at ${point}: ${text} = ${String(actual)} vs ${expected}`);
        });
      });
    });
  });
});

describe("TAYLOR agrees with sympy's series", () => {
  cases.forEach(({ body, x0, taylor }) => {
    if (x0 === null || taylor === null) return;
    it(`${body} at ${x0}`, () => {
      const column = spilledBeside(`=TAYLOR(LAMBDA(x, ${body}), ${x0}, ${TAYLOR_ORDER})`, [[""]]);
      assert.equal(column.length, TAYLOR_ORDER + 1);
      taylor.forEach((expected, k) => {
        if (expected !== null) assert.ok(close(column[k]?.[0], expected), `${body} k=${k}: ${String(column[k]?.[0])} vs ${expected}`);
      });
    });
  });
});

describe("DERIV.TEXT's text", () => {
  it("is folded, sign-pulled and like-power collected, over the LAMBDA's own parameter names", () => {
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, x^2))"), "2*x");
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, ABS(x)))"), "SIGN(x)");
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, IF(x>0, x^2, -x)))"), "IF(x>0, 2*x, -1)");
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, IF(x>0, x^2)))"), "IF(x>0, 2*x, 0)");
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(Rate, 5*Rate^3))"), "15*Rate^2");
    assert.equal(formulaValue('=DERIV.TEXT(LAMBDA(x, y, x*SIN(y)), "Y", 2)'), "-(x*SIN(y))");
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, 7))"), "0");
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, 0^x))"), "0");
    // The engine writes x% as x/100 before any function reads its arguments.
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, x%))"), "1/100");
  });

  it("keeps a reference or a name as a constant, and differentiates the other parameters' terms to 0", () => {
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, A1*x^2))"), "2*A1*x");
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, y, x*y + y^2))"), "y");
  });

  it("writes a negated power -(x^2), as Excel's unary minus binds before ^", () => {
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, -(x^3)))"), "-(3*x^2)");
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, -x^2))"), "2*x");
    assert.equal(formulaValue("=LAMBDA(x, -(3*x^2))(2)"), -12);
  });
});

describe("TAYLOR's coefficients", () => {
  it("reads a reference as a constant and answers exact polynomials exactly", () => {
    assert.deepEqual(spilledBeside("=TAYLOR(LAMBDA(x, A1*x^2 + 1), 1, 3)", [[4]]), [[5], [8], [4], [0]]);
    assert.deepEqual(spilledBeside("=TAYLOR(LAMBDA(x, (x - 1)^3), 0, 4)", [[""]]), [[-1], [3], [-3], [1], [0]]);
  });

  it("is #NUM! where the function is not analytic at x0", () => {
    ["ABS(x)", "SIGN(x)", "LN(x)", "SQRT(x)", "1/x", "x^0.5", "IF(x<0, -x, x)", "(x>0)*x", "ASIN(x + 1)", "ATANH(x - 1)", "COT(x)"].forEach((body) =>
      assert.deepEqual(spilledBeside(`=TAYLOR(LAMBDA(x, ${body}), 0, 3)`, [[""]]), [["#NUM!"]], body),
    );
    assert.deepEqual(spilledBeside("=TAYLOR(LAMBDA(x, ABS(x - 2)), 1, 2)", [[""]]), [[1], [-1], [0]]);
    assert.deepEqual(spilledBeside("=TAYLOR(LAMBDA(x, IF(x<0, -x, x)), 2, 1)", [[""]]), [[2], [1]]);
    // A side that only touches zero to the order kept is not taken for zero.
    ["=TAYLOR(LAMBDA(x, IF(x^2=0, 1, 2)), 0, 1)", "=TAYLOR(LAMBDA(x, IF(x^3, 1, 2)), 0, 1)", "=TAYLOR(LAMBDA(x, IF(x^2>0, 1, 2)), 0, 1)"].forEach((formula) =>
      assert.equal(formulaValue(formula), "#NUM!", formula),
    );
    assert.deepEqual(spilledBeside("=TAYLOR(LAMBDA(x, IF(x>5, 1, 2)+IF(PI()=PI(), x, 0)), 0, 1)", [[""]]), [[2], [1]]);
    assert.equal(formulaValue("=TAYLOR(LAMBDA(x, (x^2)^0.5), 0, 1)"), "#NUM!");
    // 0^0 is #NUM! in Excel, so x^0 has no value at 0.
    ["=TAYLOR(LAMBDA(x, x^0), 0, 1)", "=TAYLOR(LAMBDA(x, POWER(x, 0)), 0, 1)"].forEach((formula) => assert.equal(formulaValue(formula), "#NUM!", formula));
    assert.deepEqual(spilledBeside("=TAYLOR(LAMBDA(x, x^0), 2, 1)", [[""]]), [[1], [0]]);
  });

  it("is #NUM! where the function itself is #NUM! at x0, though analytic there, and a number just inside", () => {
    // SIN, COS, TAN, COT, SEC and CSC refuse 2^27 or more; ACOSH refuses an x whose square overflows.
    ["SIN(x)", "COS(x)", "TAN(x)", "COT(x)", "SEC(x)", "CSC(-x)", "COS(SINH(x))"].forEach((body) =>
      assert.deepEqual(spilledBeside(`=TAYLOR(LAMBDA(x, ${body}), 134217728, 2)`, [[""]]), [["#NUM!"]], body),
    );
    assert.deepEqual(spilledBeside("=TAYLOR(LAMBDA(x, COS(SINH(x))), 25, 1)", [[""]]), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=TAYLOR(LAMBDA(x, ACOSH(x)), 1E200, 1)", [[""]]), [["#NUM!"]]);
    assert.deepEqual(spilledBeside("=TAYLOR(LAMBDA(x, SIN(x)), 134217727.5, 1)", [[""]]), [[Math.sin(134217727.5)], [Math.cos(134217727.5)]]);
    assert.deepEqual(spilledBeside("=TAYLOR(LAMBDA(x, ACOSH(x)), 1E150, 1)", [[""]]), [[Math.acosh(1e150)], [1e-150]]);
    // TAN·COT is 1 to rounding: the series must round its start as TAN and COT do, or the cutoff falls elsewhere.
    assert.deepEqual(spilledBeside("=TAYLOR(LAMBDA(x, SIN(134217728*TAN(x)*COT(x))), 10, 1)", [[""]]), [["#NUM!"]]);
    assert.equal(spilledBeside("=TAYLOR(LAMBDA(x, SIN(134217728*TAN(x)*COT(x))), 11, 1)", [[""]]).length, 2);
  });
});

describe("the arguments", () => {
  it("answer #VALUE! for anything outside the supported set, a bad parameter name or a LAMBDA of the wrong shape", () => {
    [
      "=DERIV.TEXT(LAMBDA(x, SUM(x)))",
      '=DERIV.TEXT(LAMBDA(x, x & "a"))',
      '=DERIV.TEXT(LAMBDA(x, "a"))',
      "=DERIV.TEXT(LAMBDA(x, SUM(A1:A3)*x))",
      "=DERIV.TEXT(LAMBDA(x, LET(y, x, y)))",
      '=DERIV.TEXT(LAMBDA(x, x^2), "z")',
      "=DERIV.TEXT(LAMBDA(x, x^2), 1)",
      "=DERIV.TEXT(LAMBDA(1))",
      "=DERIV.TEXT(5)",
      "=DERIV.TEXT(LAMBDA(x, SIN(x, 2)))",
      "=TAYLOR(LAMBDA(x, y, x*y), 0, 2)",
      "=TAYLOR(LAMBDA(x, SUM(x)), 0, 2)",
    ].forEach((formula) => assert.equal(formulaValue(formula), "#VALUE!", formula));
    assert.deepEqual(
      spilledBeside("=TAYLOR(LAMBDA(x, x*A1), 0, 2)", [["t"]]),
      [["t", "", "#VALUE!"]].map((row) => row.slice(2)),
    );
  });

  it("answer #NUM! for an order below 1 or past the cap", () => {
    ["=DERIV.TEXT(LAMBDA(x, x^2), , 0)", "=DERIV.TEXT(LAMBDA(x, x^2), , 11)", "=TAYLOR(LAMBDA(x, x), 0, 0)", "=TAYLOR(LAMBDA(x, x), 0, 51)"].forEach(
      (formula) => assert.equal(formulaValue(formula), "#NUM!", formula),
    );
    assert.equal(formulaValue("=DERIV.TEXT(LAMBDA(x, x^2), , 2.9)"), "2");
  });
});

/** A body read over x and y and written back, or null where it is refused. */
const reread = (body: string): string | null => {
  const parsed = parseBody(body, ["x", "y"], new ExprStore());
  return parsed === null ? null : expressionText(parsed);
};

describe("the expression reader and writer", () => {
  it("reads Excel's precedence and writes back only the brackets it needs", () => {
    [
      ["-x^2", "(-x)^2"],
      ["-(x^2)", "-(x^2)"],
      ["2^3^2", "(2^3)^2"],
      ["2^(3^2)", "2^(3^2)"],
      ["x-(y-1)", "x - (y - 1)"],
      ["(x-y)-1", "x - y - 1"],
      ["x/(y*2)", "x/(y*2)"],
      ["x*y/2", "x*y/2"],
      ["((x))", "x"],
      ["IF(x<=y, -x, +y)", "IF(x<=y, -x, y)"],
      ["$A$1*X + Sheet1!B2", "$A$1*x + Sheet1!B2"],
      ["LOG(x, 2) + PI()", "LOG(x, 2) + PI()"],
      ["x <> 1", "x<>1"],
    ].forEach(([body, written]) => assert.equal(reread(body ?? ""), written, body));
  });

  it("refuses ranges, text, unknown functions, wrong arities, stray tokens and nesting past its depth", () => {
    [
      "x" + "+x".repeat(100_000),
      "x" + "*x".repeat(250),
      "IF(" + "x,".repeat(10_000) + "x)",
      "LN(x, x)",
      "A1:A3",
      "SUM(x)",
      '"a"',
      "x & y",
      "SIN(x, y)",
      "PI(1)",
      "x +",
      "(x",
      "x)",
      "",
      "#N/A",
      `${"(".repeat(300)}x${")".repeat(300)}`,
      "{1,2}",
    ].forEach((body) => assert.equal(reread(body), null, body));
  });

  it("interns equal expressions and counts a shared tree once per use, up to the cap", () => {
    const store = new ExprStore();
    const [first, second] = [parseBody("SIN(x)*SIN(x)", ["x"], store), parseBody("SIN(x)", ["x"], store)];
    assert.ok(first?.kind === "arithmetic" && first.left === second && first.right === second);
    assert.equal(first === null ? 0 : treeSize(first, 100), 5);
    assert.equal(first === null ? 0 : treeSize(first, 3), 4);
  });
});

describe("Taylor series arithmetic", () => {
  it("answers null where the function is not analytic, and exact coefficients elsewhere", () => {
    const atZero = variableSeries(0, 4);
    assert.equal(divideSeries([1, 0, 0, 0], atZero), null);
    assert.equal(lnSeries(atZero), null);
    assert.equal(powerSeries(atZero, 0.5), null);
    assert.equal(powerSeries([-1, 1, 0, 0], 0.5), null);
    assert.deepEqual(powerSeries(atZero, 3), [0, 0, 0, 1]);
    // A base that is 0 to the order kept may still be x^(2m), whose root is not analytic.
    assert.equal(powerSeries([0, 0, 0, 0], 0.5), null);
    assert.deepEqual(powerSeries(variableSeries(1, 4), -1), [1, -1, 1, -1]);
    assert.deepEqual(divideSeries([1, 0, 0, 0], [1, -1, 0, 0]), [1, 1, 1, 1]);
  });
});

const SERIES_ROUNDING = 1e-12;
const TANH_SERIES_SEED = Number(process.env["SYMBOLIC_SEED"] ?? Date.now() % 1_000_000);

const near = (actual: readonly number[], expected: readonly number[]): boolean =>
  actual.length === expected.length &&
  actual.every((value, k) => Math.abs(value - (expected[k] ?? Number.NaN)) <= SERIES_ROUNDING * Math.max(1, Math.abs(expected[k] ?? 0)));

/** tanh's recurrence on |a| and |t|: the size of the terms each coefficient sums, so cancellation is held to their rounding. */
const tanhTermScale = (a: readonly number[]): number[] => {
  const start = Math.abs(Math.tanh(a[0] ?? 0));
  return a.slice(1).reduce<number[]>(
    (sofar, _, index) => {
      const k = index + 1;
      const u = (m: number): number => (m === 0 ? 1 - start * start : sofar.slice(0, m + 1).reduce((sum, value, i) => sum + value * (sofar[m - i] ?? 0), 0));
      const terms = Array.from({ length: k }, (__, j) => ((j + 1) / k) * Math.abs(a[j + 1] ?? 0) * u(k - j - 1));
      return [...sofar, terms.reduce((sum, term) => sum + term, 0)];
    },
    [start],
  );
};

const nearWithinTerms = (actual: readonly number[], expected: readonly number[], scale: readonly number[]): boolean =>
  actual.length === expected.length &&
  actual.every((value, k) => Math.abs(value - (expected[k] ?? Number.NaN)) <= SERIES_ROUNDING * Math.max(1, scale[k] ?? Number.NaN));

/** Each coefficient within SERIES_ROUNDING of the reference relative to itself, so a missing tiny one fails. */
const relativelyNear = (actual: readonly number[], expected: readonly number[]): boolean =>
  actual.length === expected.length &&
  actual.every((value, k) => Math.abs(value - (expected[k] ?? Number.NaN)) <= SERIES_ROUNDING * Math.abs(expected[k] ?? 0));

describe(`tanh as a series (seed ${TANH_SERIES_SEED})`, () => {
  it("is tanh's own series at 0 and sinh/cosh where those stay finite", () => {
    assert.ok(near(tanhSeries(variableSeries(0, 10)), [0, 1, 0, -1 / 3, 0, 2 / 15, 0, -17 / 315, 0, 62 / 2835]));
    forTrials(TANH_SERIES_SEED, 200, (random) => {
      const a = Array.from({ length: 2 + Math.floor(random() * 12) }, () => (random() * 2 - 1) * 4);
      const { sine, cosine } = sineCosine(a, true);
      const quotient = divideSeries(sine, cosine);
      assert.ok(quotient !== null && nearWithinTerms(tanhSeries(a), quotient, tanhTermScale(a)), `seed ${TANH_SERIES_SEED}: ${JSON.stringify(a)}`);
    });
  });

  it("stays finite where sinh and cosh overflow, and keeps the derivatives of a start that rounds to ±1", () => {
    assert.deepEqual(tanhSeries([Math.exp(10), 1, 0, 0]), [1, 0, 0, 0]);
    assert.deepEqual(tanhSeries([-800, 2, 3, 0]), [-1, 0, 0, 0]);
    assert.deepEqual(tanhSeries([Number.POSITIVE_INFINITY, 0, 0]), [1, 0, 0]);
    assert.deepEqual(tanhSeries([]), []);
    // References: the exact recurrence run at 1200 digits in mpmath.
    assert.ok(relativelyNear(tanhSeries([20, 1e9, 0]), [1, 1.6993417021166357e-8, -16.993417021166355]));
    assert.deepEqual(tanhSeries([1000, 0, 1e308]), [1, 0, 0]);
    assert.ok(relativelyNear(tanhSeries([0, 0, 1e308]).slice(2), [1e308]));
    assert.ok(relativelyNear(tanhSeries([0, 0, 1e200, 0, 0, 0]).slice(2), [1e200, 0, 0, 0]));
    assert.ok(relativelyNear(tanhSeries([350, 1e-30, 1e300, 0]), [1, 0, 0.00039438706175039083, -7.887741235007817e-34]));
    assert.ok(relativelyNear(tanhSeries([0, 6e102, 0, 0]).slice(1), [6e102, 0, -7.2e307]));
    // Past sech²'s range, with terms that are past double range on the way.
    assert.ok(relativelyNear(tanhSeries([400, 1e180, 0]), [1, 1.4671498336710749e-167, -14671498336710.748]));
    assert.ok(relativelyNear(tanhSeries([-400, 1e180, 0]), [-1, 1.4671498336710749e-167, 14671498336710.748]));
    assert.ok(
      relativelyNear(
        tanhSeries([400, 0, 1e300, 1e100, 0, 0]),
        [1, 0, 1.467149833671075e-47, 1.4671498336710748e-247, -1.467149833671075e253, -2.9342996673421497e53],
      ),
    );
    assert.ok(!tanhSeries([400, Number.POSITIVE_INFINITY]).every(Number.isFinite));
    // A slope that is a subnormal number still counts toward later coefficients.
    assert.ok(relativelyNear(tanhSeries([1, 5e-324, 1e300, 0]).slice(2), [4.199743416140261e299, -3.1605379781911697e-24]));
    // Where tanh nears 1 the last coefficient is a cancellation; it lands nearer mpmath (60 digits) than the sinh/cosh quotient did.
    const truth = 1.6486983353901518e-8;
    const { sine, cosine } = sineCosine([5, 1, 1], true);
    const quotientError = Math.abs((divideSeries(sine, cosine)?.[2] ?? Number.NaN) - truth);
    assert.ok(Math.abs((tanhSeries([5, 1, 1])[2] ?? Number.NaN) - truth) < quotientError / 10);
    const unknownStart = tanhSeries([Number.NaN, 1]);
    assert.ok(unknownStart.length === 2 && unknownStart.every(Number.isNaN));
  });
});

describe("TAYLOR of TANH in a workbook", () => {
  it("lets TAYLOR answer a constant LAMBDA that saturates TANH", () => {
    ["=TAYLOR(LAMBDA(x, TANH(EXP((5)*(2)))), 0.55, 3)", "=TAYLOR(LAMBDA(x, TANH((SINH(4))^2)), -0.33, 3)", "=TAYLOR(LAMBDA(x, TANH(1000*x)), 1, 3)"].forEach(
      (formula) => assert.deepEqual(spilledColumnBeside(formula, [[""]]), [1, 0, 0, 0], formula),
    );
  });

  it("keeps TAYLOR's derivatives of a TANH whose value rounds to 1 but whose slope is steep", () => {
    const column = spilledColumnBeside("=TAYLOR(LAMBDA(x, TANH(20+1E9*x)), 0, 2)", [[""]]).map((value) => (typeof value === "number" ? value : Number.NaN));
    assert.ok(relativelyNear(column, [1, 1.6993417021166357e-8, -16.993417021166355]), JSON.stringify(column));
  });

  it("keeps a coefficient that is a subnormal number rather than flushing it to 0", () => {
    // sech²(374.64…)·8618953.5… is 1.341178e-318 by the exact recurrence, about 271457 steps of the subnormal grid.
    const column = spilledColumnBeside("=TAYLOR(LAMBDA(x, TANH(374.6421398431994+8618953.52931072*x)), 0, 1)", [[""]]);
    assert.equal(column.length, 2);
    const [start, slope] = column;
    assert.equal(start, 1);
    assert.ok(typeof slope === "number" && Math.abs(slope - 271457 * Number.MIN_VALUE) <= Number.MIN_VALUE, String(slope));
  });

  it("answers #NUM! where a coefficient is itself past double range", () => {
    // The cubic coefficient of TANH(1E200·x) at 0 is −1E600/3.
    assert.deepEqual(spilledBeside("=TAYLOR(LAMBDA(x, TANH(1E200*x)), 0, 3)", [[""]]), [["#NUM!"]]);
  });

  it("keeps them where sinh and cosh overflow too (the exact recurrence at 1500 digits)", () => {
    const column = spilledColumnBeside("=TAYLOR(LAMBDA(x, TANH(800+1E300*x)), 0, 3)", [[""]]).map((value) => (typeof value === "number" ? value : Number.NaN));
    assert.ok(relativelyNear(column, [1, 0, -5.3813215861026573e-95, 3.587547724068438e205]), JSON.stringify(column));
  });
});

/** A random expression in x over the supported functions, analytic near the points used. */
function randomBody(random: Random, depth: number): string {
  if (depth === 0) return pick(random, ["x", "2", "0.5*x", "(x + 1.5)", String(1 + Math.floor(random() * 5))]);
  const [a, b] = [randomBody(random, depth - 1), randomBody(random, depth - 1)];
  const unary = pick(random, ["SIN", "COS", "EXP", "ATAN", "TANH", "SINH"]);
  return pick(random, [
    `${a} + ${b}`,
    `(${a})*(${b})`,
    `${a} - (${b})`,
    `(${a})/(2 + (${b})^2)`,
    `${unary}(${a})`,
    `(${a})^2`,
    `SQRT(4 + (${a})^2)`,
    `LN(3 + (${b})^2)`,
  ]);
}

/** The error code a value is (a calculated sheet holds it as its text), or null for any other value. */
function errorCodeOf(value: unknown): string | null {
  if (isSpreadsheetErrorValue(value)) return value.code;
  return typeof value === "string" && value.startsWith("#") ? value : null;
}

const baseSeed = Number(process.env["SYMBOLIC_SEED"] ?? Date.now() % 1_000_000);
const FACTORIALS = [1, 1, 2, 6];
const DERIVATIVE_AGREEMENT = 1e-8;
// A heuristic allowance: a derivative's text can cancel terms of the size of the lower derivatives (not of f itself,
// whose constant part the text drops), and a few dozen roundings of those stay well inside this many epsilons.
const CANCELLATION_EPSILONS = 64;

/** Whether DERIV.TEXT's value of the order-th derivative agrees with TAYLOR's, given the derivatives k!·c_k at x0. */
function agreesWithTaylor(value: unknown, derivatives: readonly number[], order: number): boolean {
  const expected = derivatives[order] ?? Number.NaN;
  const relative = DERIVATIVE_AGREEMENT * Math.max(1, Math.abs(expected));
  const cancelled = CANCELLATION_EPSILONS * Number.EPSILON * Math.max(1, ...derivatives.slice(1, order).map(Math.abs));
  return typeof value === "number" && Math.abs(value - expected) <= Math.max(relative, cancelled);
}

describe("the generated check's agreement between DERIV.TEXT and TAYLOR", () => {
  const derivativesAt = (body: string, x0: number): number[] =>
    spilledBeside(`=TAYLOR(LAMBDA(x, ${body}), ${x0}, 3)`, [[""]]).map(([value], k) => Number(value) * (FACTORIALS[k] ?? 1));

  it("accepts rounding left where the text's terms cancel to 0 at the size of e^25 (#465)", () => {
    const body = "(EXP(LN(3 + (x)^2)))*(EXP((5)^2))";
    const derivatives = derivativesAt(body, -0.72);
    assert.equal(derivatives[3], 0);
    assert.ok(agreesWithTaylor(valueOfText(derivativeText(body, 3), -0.72), derivatives, 3));
  });

  it("rejects a lost derivative beside a large constant the text drops", () => {
    const body = "EXP((5)^2) + (COS(x))^2";
    const derivatives = derivativesAt(body, -0.86);
    const value = valueOfText(derivativeText(body, 3), -0.86);
    assert.ok(agreesWithTaylor(value, derivatives, 3));
    assert.ok(!agreesWithTaylor(0, derivatives, 3));
    assert.ok(!agreesWithTaylor(value, [...derivatives.slice(0, 3), 0], 3));
  });
});

describe(`generated expressions (seed ${baseSeed}; rerun with SYMBOLIC_SEED=${baseSeed})`, () => {
  it("DERIV.TEXT re-evaluated at x0 matches TAYLOR's k!·coefficient for orders 1 to 3", () => {
    forTrials(baseSeed, 25, (random) => {
      const body = randomBody(random, 3);
      const x0 = Math.round((random() * 2 - 1) * 100) / 100;
      const column = spilledBeside(`=TAYLOR(LAMBDA(x, ${body}), ${x0}, 3)`, [[""]]).map(([value]) => value);
      const direct = formulaValue(`=LAMBDA(x, ${body})(${x0})`);
      const directError = errorCodeOf(direct);
      if (directError !== null) {
        // A pole answers #NUM! by TAYLOR's contract where the worksheet answers #DIV/0!; any other error is the same.
        assert.ok(column.length === 1 && [directError, "#NUM!"].includes(String(column[0])), `${body} at ${x0}: ${String(column[0])} vs ${directError}`);
        return;
      }
      assert.ok(close(direct, Number(column[0])), `${body} at ${x0}: ${String(direct)} vs ${String(column[0])}`);
      const derivatives = column.map((coefficient, k) => Number(coefficient) * (FACTORIALS[k] ?? 1));
      [1, 2, 3].forEach((order) => {
        const value = valueOfText(derivativeText(body, order), x0);
        assert.ok(agreesWithTaylor(value, derivatives, order), `${body} order ${order} at ${x0}: ${String(value)} vs ${derivatives[order]}`);
      });
    });
  });
});
