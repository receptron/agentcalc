// A constant evaluated as the engine evaluates it, and whether an exact reading agrees with it (symbolic-float.ts).
// Seeded constant expressions check floatOf against the engine itself. Rerun with FLOAT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { agreesWithEngine, floatOf, powerParts } from "../../src/engine/functions/symbolic-float.ts";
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
const NUMBERS = ["0.1", "0.2", "0.3", "3", "1E-15", "2^54", "1/3", "7", "2^0.5", "POWER(10, -2)"];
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

  it("is null for a variable, a call other than POWER, and wherever a step is an error the engine would answer", () => {
    ["x", "x + 1", "SIN(1)", "PI()", "0^-1", "0^0", "1/0", "(1/0)^0", "0/0", "10^400", "(10^400)*0"].forEach((body) =>
      assert.equal(floatOf(parsed(body)), null, body),
    );
  });

  it("matches the engine's value of a seeded chain wherever the engine does not round it to 0", () => {
    forTrials(SEED, TRIALS, (random) => {
      const chain = constantChain(random);
      const engine = formulaValue(`=${chain}`);
      const value = floatOf(parsed(chain));
      // The engine rounds a final result very near 0 to 0, which an intermediate is not; such a chain is left out.
      if (typeof engine !== "number" || engine === 0) return;
      assert.ok(value !== null, `seed ${SEED}: ${chain}`);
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
