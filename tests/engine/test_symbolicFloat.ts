// A constant evaluated as the engine evaluates it, and whether an exact reading agrees with it (symbolic-float.ts).
// Seeded constant expressions check floatOf against the engine itself. Rerun with FLOAT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { agreesWithEngine, constantValue, floatOf, numberTreeValue, powerParts, STEP_ERROR } from "../../src/engine/functions/symbolic-float.ts";
import { isSpreadsheetError } from "../../src/engine/spreadsheet-errors.ts";
import { fraction } from "../../src/engine/functions/rational-polynomial-math.ts";
import { ExprStore, type Expr } from "../../src/engine/functions/symbolic-expression.ts";
import { parseBody } from "../../src/engine/functions/symbolic-parse.ts";
import { expressionText } from "../../src/engine/functions/symbolic-print.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["FLOAT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const FEWEST_TERMS = 2;
const MORE_TERMS = 4;
// Beside ordinary numbers: neighbours whose difference is subnormal, a fractional power with a subnormal value, a
// whole power that flushes, a scale that lifts a subnormal back up, and a negative base whose power is an error.
const NUMBERS = [
  ...["0.1", "0.2", "0.3", "3", "1E-15", "2^54", "1/3", "7", "2^0.5", "POWER(10, -2)"],
  ...["2.5E-308", "2.4E-308", "(1E-200)^1.55", "2^-1070", "1E300", "(-2)^(0.3/0.1)"],
];
const OPERATORS = ["+", "-", "*", "/"];

function parsed(body: string): Expr {
  const node = parseBody(body, ["x"], new ExprStore());
  assert.ok(node !== null, body);
  return node;
}

/** A chain of two to five numbers joined by arithmetic, parenthesised at random. */
function constantChain(random: Random): string {
  const terms = Array.from({ length: FEWEST_TERMS + Math.floor(random() * MORE_TERMS) }, () => pick(random, NUMBERS));
  const [first = "1", ...rest] = terms;
  return rest.reduce((chain, term) => `(${chain} ${pick(random, OPERATORS)} ${term})`, first);
}

describe(`floatOf (seed ${SEED}; rerun with FLOAT_SEED=${SEED})`, () => {
  it("evaluates step by step, as the engine evaluates an intermediate value", () => {
    assert.equal(floatOf(parsed("0.1 + 0.2 - 0.3")), 0.1 + 0.2 - 0.3);
    assert.equal(floatOf(parsed("(0.1 + 0.2 - 0.3)*2^54")), 1);
    assert.equal(floatOf(parsed("POWER(2, 3)")), 8);
    assert.equal(floatOf(parsed("-(1/4)")), -0.25);
    // The engine flushes a step below the smallest normal double to 0, so the next step starts from 0.
    assert.equal(floatOf(parsed("1E-200*1E-200*1E300")), 0);
    assert.equal(floatOf(parsed("2^-1030*2^100")), 0);
  });

  it("keeps a subnormal sum, difference or fractional power, as the engine does, and takes POWER's odd root", () => {
    assert.equal(floatOf(parsed("(2.5E-308 - 2.4E-308)*1E300")), (2.5e-308 - 2.4e-308) * 1e300);
    assert.equal(floatOf(parsed("(1E-200)^1.55*1E300")), 1e-200 ** 1.55 * 1e300);
    assert.equal(floatOf(parsed("(-8)^(1/3)")), -2);
    // The engine's unary minus leaves a value its zero test reads as 0 positive.
    assert.equal(floatOf(parsed("-((1E-200)^1.55)*1E300")), 1e-200 ** 1.55 * 1e300);
  });

  it("is null for a variable, a call other than POWER, and wherever a step is an error the engine would answer", () => {
    ["x", "x + 1", "SIN(1)", "PI()"].forEach((body) => assert.equal(numberTreeValue(parsed(body)), null, body));
    [
      "0^-1",
      "0^0",
      "1/0",
      "(1/0)^0",
      "0/0",
      "10^400",
      "(10^400)*0",
      "(-2)^(0.3/0.1)",
      "2^-1074*0+(-1)^0.5",
      "1E309",
      "(1E309)^0",
      "POWER(-5E-324, -0.3/0.1/3)^0",
    ].forEach((body) => {
      assert.equal(numberTreeValue(parsed(body)), STEP_ERROR, body);
      assert.equal(floatOf(parsed(body)), null, body);
    });
  });

  it("matches the engine's value or error of a seeded chain wherever the engine does not round it to 0", () => {
    forTrials(SEED, TRIALS, (random) => {
      const chain = constantChain(random);
      const engine = formulaValue(`=${chain}`);
      const value = numberTreeValue(parsed(chain));
      if (isSpreadsheetError(engine)) return assert.equal(value, STEP_ERROR, `seed ${SEED}: ${chain}`);
      // The engine rounds a final result very near 0 to 0, which an intermediate is not; such a chain is left out.
      if (typeof engine !== "number" || engine === 0) return;
      assert.equal(value, engine, `seed ${SEED}: ${chain}`);
    });
  });
});

describe("powerParts", () => {
  it("reads ^ and a two-argument POWER, and nothing else", () => {
    assert.deepEqual(powerParts(parsed("x^3"))?.map(expressionText), ["x", "3"]);
    assert.deepEqual(powerParts(parsed("POWER(x, 3)"))?.map(expressionText), ["x", "3"]);
    ["x*3", "SQRT(x)", "x"].forEach((body) => assert.equal(powerParts(parsed(body)), null, body));
  });
});

describe("agreesWithEngine", () => {
  it("takes an exact value the engine reaches up to rounding", () => {
    assert.ok(agreesWithEngine(fraction(3n, 10n), 0.1 + 0.2));
    assert.ok(agreesWithEngine(fraction(1n, 3n), 1 / 3));
    assert.ok(agreesWithEngine(fraction(2n), 2));
    assert.ok(agreesWithEngine(fraction(0n), 0));
    assert.ok(agreesWithEngine(fraction(-7n, 2n), -3.5));
  });

  it("refuses a cancellation that changes the value, a 0 on one side only, and a value that is not finite", () => {
    assert.ok(!agreesWithEngine(fraction(0n), 0.1 + 0.2 - 0.3));
    assert.ok(!agreesWithEngine(fraction(2n), 3));
    assert.ok(!agreesWithEngine(fraction(1n, 10n ** 15n), 1 + 1e-15 - 1));
    assert.ok(!agreesWithEngine(fraction(1n), 0));
    assert.ok(!agreesWithEngine(fraction(1n), Number.NaN));
    assert.ok(!agreesWithEngine(fraction(1n), Number.POSITIVE_INFINITY));
    assert.ok(!agreesWithEngine(fraction(-1n), 1));
  });
});

// Parts with x, and scales, that the identities are generated over; each is evaluated by the engine at POINTS.
const VARYING = ["x", "x^2 + 1", "SIN(x)", "1/x", "x/10", "0.1*x", "(x + 0.1)", "EXP(x)*3"];
const SCALES = ["2", "0.1", "(0.1+0.2)", "-3", "1E-300"];
const POINTS = [-2.5, -0.5, 0.3, 1, 3, 1e10];

/** An identity over a seeded part V and scale c, with the constant the engine has for it wherever it has a value. */
function identityBody(random: Random): string {
  const [v, c, d] = [pick(random, VARYING), pick(random, SCALES), pick(random, VARYING)];
  const shapes = [`(${v}) - (${v})`, `${c}*(${v}) - ${c}*(${v})`, `${c}*(${v}) + -${c}*(${v})`, `0*(${v}) + ${c}`];
  const overDivisor = [`${c}*(${v})/(${d}) + -${c}*(${v})/(${d})`, `${c}*(${v})/(${d}) - (${v})*${c}/(${d})`, `x/(${d})/(${v}) + -x/(${d})/(${v})`];
  return pick(random, [...shapes, ...overDivisor, `(${v})/(${v})*${c}`, `(${v})^0 - ${c}`, "x + -x", `x^1*${c} - ${c}*x`]);
}

describe(`constantValue (seed ${SEED}; rerun with FLOAT_SEED=${SEED})`, () => {
  it("is the engine's value of an identity over a part with x wherever the engine has one", () => {
    forTrials(SEED, TRIALS, (random) => {
      const body = identityBody(random);
      const value = constantValue(parsed(body));
      assert.ok(typeof value === "number", `seed ${SEED}: ${body}`);
      POINTS.forEach((x) => {
        const engine = formulaValue(`=LAMBDA(x, ${body})(${x})`);
        assert.ok(typeof engine !== "number" || engine === value, `seed ${SEED}: ${body} at ${x}: ${String(engine)} vs ${value}`);
      });
    });
  });

  it("is null for a part with x that cancels only on paper, or through steps no identity covers", () => {
    const subnormalPart = "(x^60-0.999*x^60)";
    [`${subnormalPart}-1*${subnormalPart}`, `${subnormalPart}-${subnormalPart}^1`, `${subnormalPart} + -${subnormalPart}`].forEach((body) =>
      assert.equal(constantValue(parsed(body)), null, body),
    );
    [
      "x+1-x",
      "2*x/(x+1)+-2*x/(1+x)",
      "(x+1)/x+-(x+1)/x",
      "x/10-0.1*x",
      "(x+1)*(x-1)-x^2",
      "2*x-x-x",
      "(0.1+0.2)*x-0.3*x",
      "x*(1/x)",
      "SIN(x)*0.3-SIN(x)*(0.1+0.2)",
      "1/(10*x)*3-3/(10*x)",
    ].forEach((body) => assert.equal(constantValue(parsed(body)), null, body));
  });

  it("is the numbers-only value where there is no x, and an error where a step on constants is", () => {
    assert.equal(constantValue(parsed("0.1+0.2")), 0.1 + 0.2);
    assert.equal(constantValue(parsed("(x-x)^-1")), STEP_ERROR);
    assert.equal(constantValue(parsed("0*x+7")), 7);
  });
});
