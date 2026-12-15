// The antiderivatives of TAN, COT, SEC, CSC and TANH behind INTEG.TEXT (symbolic-integral-tangent.ts): which names the
// rule takes, and that each G differentiates back to its function at seeded points across many branches. Rerun with
// TANGENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { isTangentName, tangentAntiderivative, type TangentName } from "../../src/engine/functions/symbolic-integral-tangent.ts";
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
    assert.equal(antiderivativeText("TANH"), "ABS(u) + LN((1 + EXP(-(2*ABS(u))))/2)");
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
