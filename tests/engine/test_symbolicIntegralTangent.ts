// The antiderivatives of TAN, COT, SEC, CSC and TANH behind INTEG.TEXT (symbolic-integral-tangent.ts): which names the
// rule takes, and that each G differentiates back to its function at seeded points across many branches. Rerun with
// TANGENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isTangentName, squareAntiderivative, tangentAntiderivative, type TangentName } from "../../src/engine/functions/symbolic-integral-tangent.ts";
import { ExactWriter } from "../../src/engine/functions/symbolic-exact-writer.ts";
import { ExprStore } from "../../src/engine/functions/symbolic-expression.ts";
import { parseBody } from "../../src/engine/functions/symbolic-parse.ts";
import { expressionText } from "../../src/engine/functions/symbolic-print.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { forTrials, pick } from "./seededRandom.ts";

const SEED = Number(process.env["TANGENT_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const RANGE = 40;
const STEP = 1e-5;
// A central difference with this step is off by about STEP²·|G‴|/6, plus rounding near STEP⁻¹·1E-16.
const AGREEMENT = 1e-6;
// Points this close to a pole make the difference meaningless, so they are skipped.
const LARGEST_SLOPE = 50;

const NAMES: readonly TangentName[] = ["TAN", "COT", "SEC", "CSC", "TANH"];
const FUNCTIONS: Readonly<Record<TangentName, (u: number) => number>> = {
  TAN: Math.tan,
  COT: (u) => 1 / Math.tan(u),
  SEC: (u) => 1 / Math.cos(u),
  CSC: (u) => 1 / Math.sin(u),
  TANH: Math.tanh,
};

function antiderivativeText(name: TangentName): string {
  const store = new ExprStore();
  const u = parseBody("u", ["u"], store);
  assert.ok(u !== null);
  return expressionText(tangentAntiderivative(new ExactWriter(store), name, u));
}

const valueAt = (text: string, u: number): number => Number(formulaValue(`=LAMBDA(u, ${text})(${u})`));

describe(`tangentAntiderivative (seed ${SEED}; rerun with TANGENT_SEED=${SEED})`, () => {
  it("takes TAN, COT, SEC, CSC and TANH, in capitals, and nothing else", () => {
    NAMES.forEach((name) => assert.ok(isTangentName(name), name));
    ["tan", "ATAN", "TANH2", "COTH", "SECH", "CSCH", "SIN", "", "TAN "].forEach((name) => assert.ok(!isTangentName(name), name));
  });

  it("writes each antiderivative over u", () => {
    assert.equal(antiderivativeText("TAN"), "-LN(ABS(COS(u)))");
    assert.equal(antiderivativeText("COT"), "LN(ABS(SIN(u)))");
    assert.equal(antiderivativeText("CSC"), "LN(ABS(TAN(u/2)))");
    assert.equal(antiderivativeText("SEC"), "LN(ABS(TAN(u/2 + PI()/4)))");
    assert.equal(antiderivativeText("TANH"), "ABS(u) + LN((1 + EXP(-ABS(u))^2)/2)");
  });

  it("differentiates back to its function wherever the function is moderate", () => {
    const texts = new Map(NAMES.map((name) => [name, antiderivativeText(name)]));
    forTrials(SEED, TRIALS, (random) => {
      const name = pick(random, NAMES);
      const u = (random() * 2 - 1) * RANGE;
      const expected = FUNCTIONS[name](u);
      if (Math.abs(expected) > LARGEST_SLOPE) return;
      const text = texts.get(name) ?? "";
      const slope = (valueAt(text, u + STEP) - valueAt(text, u - STEP)) / (2 * STEP);
      assert.ok(Math.abs(slope - expected) < AGREEMENT * Math.max(1, Math.abs(expected)), `seed ${SEED}: ${name} at ${u}: ${slope} vs ${expected}`);
    });
  });
});

// The derivative of each call squareAntiderivative names, as a function of u.
const DERIVATIVES: Readonly<Record<string, (u: number) => number>> = {
  TAN: (u) => 1 / Math.cos(u) ** 2,
  COT: (u) => -1 / Math.sin(u) ** 2,
};
const SQUARED: readonly TangentName[] = ["TAN", "SEC", "CSC", "COT"];
// The two sides are equal in exact arithmetic; in doubles both are near f(u)² and agree to a few ulps of it.
const SQUARE_AGREEMENT = 1e-12;

describe(`squareAntiderivative (seed ${SEED}; rerun with TANGENT_SEED=${SEED})`, () => {
  it("takes the squares of TAN, SEC, CSC and COT, in capitals, and nothing else", () => {
    SQUARED.forEach((name) => assert.ok(squareAntiderivative(name) !== null, name));
    ["TANH", "SIN", "COS", "tan", "ATAN", "COTH", "", "constructor", "__proto__", "toString", "hasOwnProperty"].forEach((name) =>
      assert.equal(squareAntiderivative(name), null, name),
    );
    // Every answer is frozen, so a caller cannot change what a later call, or the engine, reads.
    SQUARED.forEach((name) => assert.ok(Object.isFrozen(squareAntiderivative(name)), name));
  });

  it("differentiates back to the square: sign·call′(u) − [u] = f(u)²", () => {
    forTrials(SEED + 1, TRIALS, (random) => {
      const name = pick(random, SQUARED);
      const u = (random() * 2 - 1) * RANGE;
      const rule = squareAntiderivative(name);
      assert.ok(rule !== null);
      const square = FUNCTIONS[name](u) ** 2;
      const derivative = rule.sign * (DERIVATIVES[rule.call]?.(u) ?? Number.NaN) - (rule.minusU ? 1 : 0);
      if (!Number.isFinite(square) || square > LARGEST_SLOPE ** 2) return;
      assert.ok(Math.abs(derivative - square) <= SQUARE_AGREEMENT * Math.max(1, square), `seed ${SEED}: ${name} at ${u}: ${derivative} vs ${square}`);
    });
  });
});
