// How INTEG.TEXT reads a product into factors (symbolic-product-factors.ts): as written, and with each unary minus
// taken out as one sign. Seeded products check that the signed reading multiplies back to the body. Rerun with
// FACTORS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { factorsOf, signedFactorsOf } from "../../src/engine/functions/symbolic-product-factors.ts";
import { ExprStore, type Expr } from "../../src/engine/functions/symbolic-expression.ts";
import { parseBody } from "../../src/engine/functions/symbolic-parse.ts";
import { expressionText } from "../../src/engine/functions/symbolic-print.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";

const SEED = Number(process.env["FACTORS_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 200;
const AGREEMENT = 1e-12;
const POINT_RANGE = 2;
const Y_VALUE = 3;
const FEWEST_ATOMS = 2;
const MORE_ATOMS = 3;
const NEGATED_GROUP_SHARE = 0.3;

function parsed(body: string): Expr {
  const node = parseBody(body, ["x", "y"], new ExprStore());
  assert.ok(node !== null, body);
  return node;
}

const texts = (factors: readonly Expr[]): string[] => factors.map(expressionText);

describe("factorsOf", () => {
  it("reads nested products left to right and keeps a unary minus inside its factor", () => {
    assert.deepEqual(texts(factorsOf(parsed("x*(SIN(x)*2)*y"))), ["x", "SIN(x)", "2", "y"]);
    assert.deepEqual(texts(factorsOf(parsed("-SIN(x)*COS(x)"))), ["-SIN(x)", "COS(x)"]);
    assert.deepEqual(texts(factorsOf(parsed("x + 1"))), ["x + 1"]);
    assert.deepEqual(texts(factorsOf(parsed("x/y"))), ["x/y"]);
  });
});

describe(`signedFactorsOf (seed ${SEED}; rerun with FACTORS_SEED=${SEED})`, () => {
  it("takes each unary minus out and tells whether the count is odd", () => {
    const read = (body: string) => {
      const { factors, signed, negated } = signedFactorsOf(parsed(body));
      return [texts(factors), signed, negated];
    };
    assert.deepEqual(read("-SIN(x)*COS(x)"), [["SIN(x)", "COS(x)"], true, true]);
    assert.deepEqual(read("SIN(x)*-COS(x)"), [["SIN(x)", "COS(x)"], true, true]);
    assert.deepEqual(read("-SIN(x)*-COS(x)"), [["SIN(x)", "COS(x)"], true, false]);
    assert.deepEqual(read("-(x*-(y*-x))"), [["x", "y", "x"], true, true]);
    assert.deepEqual(read("x*y"), [["x", "y"], false, false]);
  });

  it("leaves a minus inside another operation where it is, and takes one on a number out like any other", () => {
    assert.deepEqual(texts(signedFactorsOf(parsed("(-x + 1)*y")).factors), ["-x + 1", "y"]);
    assert.deepEqual(texts(signedFactorsOf(parsed("(-x)^2*y")).factors), ["(-x)^2", "y"]);
    assert.equal(signedFactorsOf(parsed("x")).signed, false);
    const number = signedFactorsOf(parsed("-2*y"));
    assert.deepEqual([texts(number.factors), number.negated], [["2", "y"], true]);
  });

  it("multiplies back to the body: ±(product of the factors) = body at seeded points", () => {
    forTrials(SEED, TRIALS, (random) => {
      const body = signedProduct(random);
      const { factors, negated } = signedFactorsOf(parsed(body));
      const product = factors.map((factor) => `(${expressionText(factor)})`).join("*");
      const at = (random() * 2 - 1) * POINT_RANGE;
      const expected = Number(formulaValue(`=LAMBDA(x, y, ${body})(${at}, ${Y_VALUE})`));
      const actual = (negated ? -1 : 1) * Number(formulaValue(`=LAMBDA(x, y, ${product})(${at}, ${Y_VALUE})`));
      assert.ok(Math.abs(actual - expected) <= AGREEMENT * Math.max(1, Math.abs(expected)), `seed ${SEED}: ${body} at ${at}: ${actual} vs ${expected}`);
    });
  });
});

const ATOMS = ["x", "y", "SIN(x)", "EXP(x)", "2", "(x + 1)"];
const signedAtom = (random: Random): string => `${pick(random, ["", "-", "--"])}${pick(random, ATOMS)}`;

/** A product of two to four signed atoms, some groups wrapped in a negation. */
function signedProduct(random: Random): string {
  const atoms = Array.from({ length: FEWEST_ATOMS + Math.floor(random() * MORE_ATOMS) }, () => signedAtom(random));
  const [first = "x", ...rest] = atoms;
  return rest.reduce((product, atom) => (random() < NEGATED_GROUP_SHARE ? `-(${product}*${atom})` : `${product}*${atom}`), first);
}
