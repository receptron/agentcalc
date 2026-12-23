// How INTEG.TEXT reads a product into factors (symbolic-product-factors.ts): as written, and with each unary minus
// taken out as one sign. Seeded products check that the signed reading multiplies back to the body. Rerun with
// FACTORS_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  appliedConstants,
  constantSteps,
  factorsOf,
  hasZeroFactor,
  isWrittenPolynomial,
  writtenProductSize,
  isZeroWhereDefined,
  signedFactorsOf,
  writtenFactorCount,
  type ConstantStep,
  type SignedFactors,
} from "../../src/engine/functions/symbolic-product-factors.ts";
import { ExprStore, mentionsOf, type Expr } from "../../src/engine/functions/symbolic-expression.ts";
import { parseBody } from "../../src/engine/functions/symbolic-parse.ts";
import { fraction, ONE } from "../../src/engine/functions/rational-polynomial-math.ts";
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
// Each parse has its own store, whose node ids mentionsOf remembers, so each reading gets a new one.
const factorsInX = (body: string): string[] => texts(factorsOf(mentionsOf("x"), parsed(body)));
const signedInX = (body: string): SignedFactors => signedFactorsOf(mentionsOf("x"), parsed(body));

describe("factorsOf", () => {
  it("reads nested products with x left to right and keeps a unary minus inside its factor", () => {
    assert.deepEqual(factorsInX("x*(SIN(x)*2)*y"), ["x", "SIN(x)", "2", "y"]);
    assert.deepEqual(factorsInX("-SIN(x)*COS(x)"), ["-SIN(x)", "COS(x)"]);
    assert.deepEqual(factorsInX("x + 1"), ["x + 1"]);
    assert.deepEqual(factorsInX("x/y"), ["x/y"]);
  });

  it("keeps a product free of x whole, as the engine computes it", () => {
    assert.deepEqual(factorsInX("x*(2*y*3)*x"), ["x", "2*y*3", "x"]);
    assert.deepEqual(factorsInX("2*y*3"), ["2*y*3"]);
  });
});

describe(`signedFactorsOf (seed ${SEED}; rerun with FACTORS_SEED=${SEED})`, () => {
  it("takes each unary minus out and tells whether the count is odd", () => {
    const read = (body: string) => {
      const { factors, signed, negated } = signedInX(body);
      return [texts(factors), signed, negated];
    };
    assert.deepEqual(read("-SIN(x)*COS(x)"), [["SIN(x)", "COS(x)"], true, true]);
    assert.deepEqual(read("SIN(x)*-COS(x)"), [["SIN(x)", "COS(x)"], true, true]);
    assert.deepEqual(read("-SIN(x)*-COS(x)"), [["SIN(x)", "COS(x)"], true, false]);
    assert.deepEqual(read("-(x*-(y*-x))"), [["x", "y", "x"], true, true]);
    assert.deepEqual(read("x*y"), [["x", "y"], false, false]);
  });

  it("leaves a minus inside another operation where it is, and one on a number with the number", () => {
    assert.deepEqual(texts(signedInX("(-x + 1)*y").factors), ["-x + 1", "y"]);
    assert.deepEqual(texts(signedInX("(-x)^2*y").factors), ["(-x)^2", "y"]);
    assert.equal(signedInX("x").signed, false);
    const number = signedInX("-2*x");
    assert.deepEqual([texts(number.factors), number.signed], [["-2", "x"], false]);
  });

  it("keeps a part free of x whole, its minus included, as the engine computes it", () => {
    const free = signedInX("-(2*y)*x*(3*-y)");
    assert.deepEqual([texts(free.factors), free.signed], [["-(2*y)", "x", "3*-y"], false]);
  });
});

describe("writtenFactorCount", () => {
  it("counts each written factor of a part free of x, and a part with x as one", () => {
    const count = (body: string): number => {
      const mentions = mentionsOf("x");
      return writtenFactorCount(mentions, factorsOf(mentions, parsed(body)));
    };
    assert.equal(count("x*(2*y*3)*x"), 5);
    assert.equal(count("x*-(2*-y)*SIN(x)"), 4);
    assert.equal(count("-(x*SIN(x))*2"), 2);
    assert.equal(count("x"), 1);
  });

  it("multiplies back to the body: ±(product of the factors) = body at seeded points", () => {
    forTrials(SEED, TRIALS, (random) => {
      const body = signedProduct(random);
      const { factors, negated } = signedFactorsOf(mentionsOf("x"), parsed(body));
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

const TREE_DEPTH = 3;
const LEAF_SHARE = 0.3;

/** A product tree of signed atoms, nested either way, some products wrapped in a negation. */
function productTree(random: Random, depth: number): string {
  if (depth === 0 || random() < LEAF_SHARE) return signedAtom(random);
  const product = `(${productTree(random, depth - 1)})*(${productTree(random, depth - 1)})`;
  return random() < NEGATED_GROUP_SHARE ? `-(${product})` : product;
}

function stepsOf(body: string, throughMinus: boolean): string[] {
  return constantSteps(mentionsOf("x"), parsed(body), throughMinus).map(({ constant, side }) => `${side}:${expressionText(constant)}`);
}

const sortedTexts = (nodes: readonly Expr[]): string[] => texts(nodes).sort();

describe(`constantSteps (seed ${SEED}; rerun with FACTORS_SEED=${SEED})`, () => {
  it("orders the factors free of x innermost first, on the side the body writes each, the right side's first", () => {
    assert.deepEqual(stepsOf("(2*x)*(y*(3*EXP(x)))", false), ["left:3", "left:y", "left:2"]);
    assert.deepEqual(stepsOf("2*x*y*3*EXP(x)", false), ["left:2", "right:y", "right:3"]);
    assert.deepEqual(stepsOf("x*(y*(y*(1/y))*(1/y))*EXP(x)", false), ["right:y*(y*(1/y))*(1/y)"]);
    assert.deepEqual(stepsOf("-(2*x)*y*EXP(x)", true), ["left:2", "right:y"]);
  });

  it("is empty without a factor free of x, and stops at a minus unless the reading looks through it", () => {
    assert.deepEqual(stepsOf("x*EXP(x)", false), []);
    assert.deepEqual(stepsOf("-(2*x)*EXP(x)", false), []);
    assert.deepEqual(stepsOf("y", false), []);
  });

  it("names exactly the factors free of x that factorsOf and signedFactorsOf read", () => {
    forTrials(SEED, TRIALS, (random) => {
      const body = productTree(random, TREE_DEPTH);
      const node = parsed(body);
      const mentions = mentionsOf("x");
      if (!mentions(node)) return;
      [false, true].forEach((throughMinus) => {
        const factors = throughMinus ? signedFactorsOf(mentions, node).factors : factorsOf(mentions, node);
        const fromSteps = constantSteps(mentions, node, throughMinus).map((step) => step.constant);
        assert.deepEqual(sortedTexts(fromSteps), sortedTexts(factors.filter((factor) => !mentions(factor))), `seed ${SEED}: ${body}`);
      });
    });
  });
});

describe("appliedConstants", () => {
  it("applies each step in turn on its side, and leaves the integral alone without any", () => {
    const store = new ExprStore();
    const nodeOf = (body: string): Expr => {
      const node = parseBody(body, ["x", "y"], store);
      assert.ok(node !== null, body);
      return node;
    };
    const place = (factor: Expr, expr: Expr, side: "left" | "right"): Expr =>
      side === "left" ? store.arithmetic("*", factor, expr) : store.arithmetic("*", expr, factor);
    const steps: ConstantStep[] = [
      { constant: nodeOf("2"), side: "left" },
      { constant: nodeOf("y"), side: "right" },
    ];
    assert.equal(expressionText(appliedConstants(steps, nodeOf("EXP(x)"), place)), "2*EXP(x)*y");
    assert.equal(appliedConstants([], nodeOf("x"), place), nodeOf("x"));
  });
});

describe("hasZeroFactor", () => {
  it("finds a written 0 among the factors, through a unary minus and a quotient's numerator", () => {
    ["0", "0*x", "x*0", "-0*LN(x)", "SIN(x)*(0*COS(x))", "0/x", "(x*0)/(x-1)", "-(0*x)*y"].forEach((body) => assert.ok(hasZeroFactor(parsed(body)), body));
  });

  it("is false for a 0 that is not a factor: in a sum, a divisor, an exponent or a call, or computed", () => {
    ["x", "x + 0", "x/0", "x^0", "SIN(0)*x", "(1-1)*x", "(x-x)*LN(x)", "0.0001*x", "0+0*x"].forEach((body) => assert.ok(!hasZeroFactor(parsed(body)), body));
  });
});

describe("isZeroWhereDefined", () => {
  const overX = { top: [], bottom: [fraction(0n), ONE] };
  const overOne = { top: [], bottom: [ONE] };
  it("is true for 0 not written as a polynomial, or a part not read with a written 0 factor", () => {
    assert.ok(isZeroWhereDefined(parsed("0/x"), overX));
    assert.ok(isZeroWhereDefined(parsed("0/(1/x)"), overOne));
    assert.ok(isZeroWhereDefined(parsed("0*x^0"), overOne));
    assert.ok(isZeroWhereDefined(parsed("0*LN(x)"), null));
  });

  it("is false for 0 written as a polynomial, a ratio that is not 0, and a part not read without a written 0 factor", () => {
    assert.ok(!isZeroWhereDefined(parsed("0*x"), overOne));
    assert.ok(!isZeroWhereDefined(parsed("(x-x)*x^2"), overOne));
    assert.ok(!isZeroWhereDefined(parsed("1/x"), { top: [ONE], bottom: [fraction(0n), ONE] }));
    assert.ok(!isZeroWhereDefined(parsed("(1-1)*LN(x)"), null));
  });
});

describe("isWrittenPolynomial", () => {
  it("takes numbers, variables, minus, +, −, * and a power by a whole number from 1", () => {
    ["x", "2", "-x", "x+y", "x*(x-1)", "x^2", "(x+1)^(4/2)"].forEach((body) => assert.ok(isWrittenPolynomial(parsed(body)), body));
  });

  it("refuses a quotient, a call, and a power by 0, a negative, a fraction or a non-constant", () => {
    ["x/2", "SIN(x)", "POWER(x,2)", "x^0", "x^-1", "x^0.5", "x^x"].forEach((body) => assert.ok(!isWrittenPolynomial(parsed(body)), body));
  });
});

describe("writtenProductSize", () => {
  it("counts each written factor through unary minuses and a quotient's numerator, the divisor as one", () => {
    [
      ["SIN(x)*0*2*COS(x)", 4],
      ["-(SIN(x)*0*2)", 3],
      ["(x*0*2)/(x*3)", 4],
      ["-(-x*y)/2/3", 4],
    ].forEach(([body = "", size]) => assert.equal(writtenProductSize(parsed(String(body))), size, String(body)));
  });

  it("counts anything else as one factor", () => {
    ["x", "0", "x+0*2*3", "SIN(x*2*3)", "(x*2)^3"].forEach((body) => assert.equal(writtenProductSize(parsed(body)), 1, body));
  });
});
