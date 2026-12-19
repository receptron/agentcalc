// The antiderivatives of TAN, COT, SEC, CSC and TANH behind INTEG.TEXT (symbolic-integral-tangent.ts): which names the
// rule takes, and that each G differentiates back to its function at seeded points across many branches. Rerun with
// TANGENT_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isTangentName,
  linearSecantParts,
  secantProduct,
  squareAntiderivative,
  tangentAntiderivative,
  type TangentName,
} from "../../src/engine/functions/symbolic-integral-tangent.ts";
import { fraction, type RationalPolynomial } from "../../src/engine/functions/rational-polynomial-math.ts";
import { ExactWriter } from "../../src/engine/functions/symbolic-exact-writer.ts";
import { ExprStore } from "../../src/engine/functions/symbolic-expression.ts";
import { parseBody } from "../../src/engine/functions/symbolic-parse.ts";
import { expressionText } from "../../src/engine/functions/symbolic-print.ts";
import { formulaValue } from "./formulaAnswers.ts";
import { forTrials, pick } from "./seededRandom.ts";

const integralOf = (body: string): unknown => formulaValue(`=INTEG.TEXT(LAMBDA(x, ${body}))`);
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
  TANH: (u) => 1 / Math.cosh(u) ** 2,
};
const SQUARED: readonly TangentName[] = ["TAN", "SEC", "CSC", "COT", "TANH"];
// The two sides are equal in exact arithmetic; in doubles both are near f(u)² and agree to a few ulps of it.
const SQUARE_AGREEMENT = 1e-12;

describe(`squareAntiderivative (seed ${SEED}; rerun with TANGENT_SEED=${SEED})`, () => {
  it("takes the squares of TAN, SEC, CSC, COT and TANH, in capitals, and nothing else", () => {
    SQUARED.forEach((name) => assert.ok(squareAntiderivative(name) !== null, name));
    ["SIN", "COS", "tan", "ATAN", "COTH", "", "constructor", "__proto__", "toString", "hasOwnProperty"].forEach((name) =>
      assert.equal(squareAntiderivative(name), null, name),
    );
    // Every answer is frozen, so a caller cannot change what a later call, or the engine, reads.
    SQUARED.forEach((name) => assert.ok(Object.isFrozen(squareAntiderivative(name)), name));
  });

  it("differentiates back to the square: sign·call′(u) + uTerm = f(u)²", () => {
    forTrials(SEED + 1, TRIALS, (random) => {
      const name = pick(random, SQUARED);
      const u = (random() * 2 - 1) * RANGE;
      const rule = squareAntiderivative(name);
      assert.ok(rule !== null);
      const square = FUNCTIONS[name](u) ** 2;
      const derivative = rule.sign * (DERIVATIVES[rule.call]?.(u) ?? Number.NaN) + rule.uTerm;
      if (!Number.isFinite(square) || square > LARGEST_SLOPE ** 2) return;
      assert.ok(Math.abs(derivative - square) <= SQUARE_AGREEMENT * Math.max(1, square), `seed ${SEED}: ${name} at ${u}: ${derivative} vs ${square}`);
    });
  });
});

// g(u) for each product secantProduct takes, and the derivative of each function it integrates to.
const PRODUCTS: ReadonlyMap<string, (u: number) => number> = new Map([
  ["SEC*SEC", (u: number) => 1 / Math.cos(u) ** 2],
  ["CSC*CSC", (u: number) => 1 / Math.sin(u) ** 2],
  ["SEC*TAN", (u: number) => Math.tan(u) / Math.cos(u)],
  ["COT*CSC", (u: number) => 1 / (Math.tan(u) * Math.sin(u))],
]);
const INTEGRATED_DERIVATIVES: Readonly<Record<string, (u: number) => number>> = {
  TAN: (u) => 1 / Math.cos(u) ** 2,
  COT: (u) => -1 / Math.sin(u) ** 2,
  SEC: (u) => Math.tan(u) / Math.cos(u),
  CSC: (u) => -1 / (Math.tan(u) * Math.sin(u)),
};
const COEFFICIENT_RANGE = 9;
const numberOf = ({ numerator, denominator }: { numerator: bigint; denominator: bigint }): number => Number(numerator) / Number(denominator);
const smallFraction = (random: () => number) =>
  fraction(BigInt(Math.floor((random() * 2 - 1) * COEFFICIENT_RANGE)), BigInt(1 + Math.floor(random() * COEFFICIENT_RANGE)));

const TAKEN_PRODUCTS: readonly string[][] = [
  ["SEC", "SEC"],
  ["CSC", "CSC"],
  ["SEC", "TAN"],
  ["TAN", "SEC"],
  ["CSC", "COT"],
  ["COT", "CSC"],
];

describe(`secantProduct and linearSecantParts (seed ${SEED}; rerun with TANGENT_SEED=${SEED})`, () => {
  it("takes SEC², CSC², SEC·TAN and CSC·COT in either order, and no other product", () => {
    TAKEN_PRODUCTS.forEach((names) => {
      const product = secantProduct(names);
      assert.ok(product !== null && Object.isFrozen(product), names.join("*"));
    });
    [
      [],
      ["SEC"],
      ["TAN", "TAN"],
      ["SEC", "COT"],
      ["CSC", "TAN"],
      ["SEC", "SEC", "SEC"],
      ["sec", "sec"],
      ["constructor"],
      ["__proto__"],
      ["SEC*TAN"],
      ["SEC*TAN", ""],
      ["SEC", "TAN*"],
    ].forEach((names) => assert.equal(secantProduct(names), null, names.join("*")));
  });

  it("integrates each product: sign·integrated′(u) = g(u)", () => {
    forTrials(SEED + 2, TRIALS, (random) => {
      const [key, g] = pick(random, [...PRODUCTS]);
      const product = secantProduct(key.split("*"));
      assert.ok(product !== null);
      const u = (random() * 2 - 1) * RANGE;
      const expected = g(u);
      if (!Number.isFinite(expected) || Math.abs(expected) > LARGEST_SLOPE ** 2) return;
      const derivative = product.sign * (INTEGRATED_DERIVATIVES[product.integrated]?.(u) ?? Number.NaN);
      assert.ok(Math.abs(derivative - expected) <= SQUARE_AGREEMENT * Math.max(1, Math.abs(expected)), `seed ${SEED}: ${key} at ${u}`);
    });
  });

  it("gives parts whose derivative is p·g: W′ + c·a = 0 and W·a = sign·p", () => {
    forTrials(SEED + 3, TRIALS, (random) => {
      const p: RationalPolynomial = random() < 0.5 ? [smallFraction(random)] : [smallFraction(random), smallFraction(random)];
      const slope = smallFraction(random);
      const sign = random() < 0.5 ? 1 : -1;
      const parts = linearSecantParts(p, slope, sign);
      if (numberOf(slope) === 0) return assert.equal(parts, null);
      assert.ok(parts !== null);
      const a = numberOf(slope);
      const [w0 = 0, w1 = 0] = parts.wave.map(numberOf);
      const [p0 = 0, p1 = 0] = p.map(numberOf);
      assert.ok(Math.abs(w1 + numberOf(parts.log) * a) < SQUARE_AGREEMENT * Math.max(1, Math.abs(w1)), `seed ${SEED}: W′ + c·a`);
      [
        [w0, p0],
        [w1, p1],
      ].forEach(([w = 0, q = 0]) => assert.ok(Math.abs(w * a - sign * q) < SQUARE_AGREEMENT * Math.max(1, Math.abs(q)), `seed ${SEED}`));
    });
  });

  it("refuses a polynomial past degree 1, whose parts would leave a non-elementary integral", () => {
    assert.equal(linearSecantParts([fraction(1n), fraction(0n), fraction(1n)], fraction(1n), 1), null);
    assert.deepEqual(linearSecantParts([], fraction(2n), 1), { wave: [], log: fraction(0n) });
  });
});

describe("INTEG.TEXT by parts for a polynomial of degree at most 1 times SEC², CSC², SEC·TAN or CSC·COT, and TANH²", () => {
  it("writes W(x)·F(u) and the logarithm of F, folding their signs", () => {
    assert.equal(integralOf("x*SEC(x)^2"), "x*TAN(x) + LN(ABS(COS(x)))");
    assert.equal(integralOf("SEC(x)^2*x"), "x*TAN(x) + LN(ABS(COS(x)))");
    assert.equal(integralOf("x*SEC(x)*SEC(x)"), "x*TAN(x) + LN(ABS(COS(x)))");
    assert.equal(integralOf("(2*x + 3)*SEC(2*x + 1)^2"), "(x + 3/2)*TAN(2*x + 1) + 1/2*LN(ABS(COS(2*x + 1)))");
    assert.equal(integralOf("x*CSC(x)^2"), "-(x*COT(x)) + LN(ABS(SIN(x)))");
    assert.equal(integralOf("x*SEC(x)*TAN(x)"), "x*SEC(x) - LN(ABS(TAN(x/2 + PI()/4)))");
    assert.equal(integralOf("TAN(3*x)*SEC(3*x)*(x - 1)"), "(1/3*x - 1/3)*SEC(3*x) - 1/9*LN(ABS(TAN(3*x/2 + PI()/4)))");
    assert.equal(integralOf("x*CSC(x)*COT(x)"), "-(x*CSC(x)) + LN(ABS(TAN(x/2)))");
    assert.equal(integralOf("x/2*SEC(x/3)^2"), "3/2*x*TAN(x/3) + 9/2*LN(ABS(COS(x/3)))");
  });

  it("writes a constant times SEC·TAN or CSC·COT, and TANH², without a logarithm", () => {
    assert.equal(integralOf("SEC(x)*TAN(x)"), "SEC(x)");
    assert.equal(integralOf("CSC(2*x)*COT(2*x)"), "-(1/2)*CSC(2*x)");
    assert.equal(integralOf("TANH(x)^2"), "x - TANH(x)");
    assert.equal(integralOf("TANH(2*x + 1)^2"), "x - 1/2*TANH(2*x + 1)");
    assert.equal(integralOf("3*TANH(x)^2"), "3*(x - TANH(x))");
  });

  it("answers #N/A past degree 1, for two arguments, or for a product it does not integrate", () => {
    [
      "x^2*SEC(x)^2",
      "x*SEC(x)*TAN(2*x)",
      "x*SEC(x + 1)*TAN(x)",
      "x*SEC(x)^3",
      "x*TAN(x)^2",
      "x*TANH(x)^2",
      "x*COS(x)*SEC(x)^2",
      "x*SEC(x)*COT(x)",
      "x*SEC(x^2)^2",
      "SEC(x/10)*TAN(0.1*x)",
      "x*SEC(2*x)*TAN(x*2)",
    ].forEach((body) => assert.equal(integralOf(body), "#N/A", body));
  });
});
