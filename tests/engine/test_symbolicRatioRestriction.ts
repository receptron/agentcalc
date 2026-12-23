// The restriction a ratio reading carries: the divisors and zero-power bases a part is an error at, and whether a
// reduced divisor keeps every zero of each.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { fraction, polyAdd, polyMultiply, type RationalPolynomial } from "../../src/engine/functions/rational-polynomial-math.ts";
import { commonFactor, remainderBudget } from "../../src/engine/functions/rational-coprime-math.ts";
import { ExprStore, type Expr } from "../../src/engine/functions/symbolic-expression.ts";
import { ratioReading } from "../../src/engine/functions/symbolic-rational-reader.ts";
import { joined, keepsRestriction, splitsSum, TOO_WIDE, zerosOf, type RatioParts } from "../../src/engine/functions/symbolic-ratio-restriction.ts";

const poly = (...coefficients: number[]): RationalPolynomial => coefficients.map((c) => fraction(BigInt(c)));
const MAX_DEGREE = 30;
const ONE = poly(1);
const X = poly(0, 1);
const X_SQUARED = poly(0, 0, 1);
const WIDE_DEGREE = 40;
const [TOP_DEGREE, BOTTOM_DEGREE] = [60, 30];

/** x times a dense polynomial with coefficients near 10^13, whose exact remainders pass the bounded work. */
const denseWithZeroAt0 = (degree: number, phase: number): RationalPolynomial => [
  fraction(0n),
  ...Array.from({ length: degree }, (_, k) => fraction(BigInt(Math.floor(1e13 * (1.2 + Math.sin(k + phase)))))),
];

describe("symbolic-ratio-restriction", () => {
  it("keeps a divisor monic and none for a constant or the zero polynomial, and marks one past the degree limit", () => {
    assert.deepEqual(zerosOf(poly(0, 2), MAX_DEGREE), [X]);
    assert.deepEqual(zerosOf(X_SQUARED, MAX_DEGREE), [X_SQUARED]);
    assert.deepEqual(zerosOf(poly(5), MAX_DEGREE), []);
    assert.deepEqual(zerosOf([], MAX_DEGREE), []);
    assert.equal(zerosOf(X_SQUARED, 1), TOO_WIDE);
  });

  it("joins two restrictions with a shared divisor once, and marks one past the count limit", () => {
    assert.deepEqual(joined([X], [X], MAX_DEGREE), [X]);
    assert.deepEqual(joined([X], [poly(-1, 1)], MAX_DEGREE), [X, poly(-1, 1)]);
    assert.equal(joined([X], [poly(-1, 1)], 1), TOO_WIDE);
    assert.equal(joined(TOO_WIDE, [], MAX_DEGREE), TOO_WIDE);
    assert.equal(joined([], TOO_WIDE, MAX_DEGREE), TOO_WIDE);
  });

  it("keeps a ratio only where its reduced divisor has every zero", () => {
    assert.equal(keepsRestriction({ top: X, bottom: X }, [X], remainderBudget()), false);
    assert.equal(keepsRestriction({ top: poly(1), bottom: X }, [X], remainderBudget()), true);
    assert.equal(keepsRestriction({ top: X, bottom: X_SQUARED }, [X], remainderBudget()), true);
    assert.equal(keepsRestriction({ top: X, bottom: X_SQUARED }, [X_SQUARED], remainderBudget()), true);
    assert.equal(keepsRestriction({ top: X, bottom: poly(0, -1, 1) }, [X_SQUARED, poly(-1, 1)], remainderBudget()), false);
    assert.equal(keepsRestriction({ top: poly(1, 0, 1), bottom: poly(1, 0, 1) }, [poly(1, 0, 1)], remainderBudget()), false);
    assert.equal(keepsRestriction({ top: [], bottom: X }, [X], remainderBudget()), false);
    assert.equal(keepsRestriction({ top: [], bottom: ONE }, [], remainderBudget()), true);
    assert.equal(keepsRestriction({ top: poly(3), bottom: ONE }, TOO_WIDE, remainderBudget()), false);
  });

  it("keeps a ratio past the degree a rule integrates, and declines one the bounded work cannot settle", () => {
    const wide = [...Array.from({ length: WIDE_DEGREE }, () => fraction(0n)), fraction(1n)];
    assert.equal(keepsRestriction({ top: poly(1), bottom: wide }, [X], remainderBudget()), true);
    assert.equal(keepsRestriction({ top: X, bottom: wide }, [wide], remainderBudget()), true);
    assert.equal(keepsRestriction({ top: poly(1, 1), bottom: polyMultiply(wide, poly(1, 1)) }, [poly(1, 1)], remainderBudget()), false);
    const [top, bottom] = [denseWithZeroAt0(TOP_DEGREE, 0), denseWithZeroAt0(BOTTOM_DEGREE, 1)];
    assert.equal(keepsRestriction({ top, bottom }, [X], remainderBudget()), false);
    assert.equal(keepsRestriction({ top, bottom }, [], remainderBudget()), true);
    assert.equal(keepsRestriction({ top: poly(1), bottom }, [top], remainderBudget()), false);
  });
});

const store = new ExprStore();
const [LEFT, RIGHT] = [store.variable("a"), store.variable("b")];
const SUM = store.arithmetic("+", LEFT, RIGHT);

/** splitsSum of a + b, each read as given, the sum's restricted reading declined unless `kept`. */
function splits(
  left: RatioParts | null,
  right: RatioParts | null,
  sum: RatioParts | null,
  kept = false,
  node: Expr = SUM,
  budget = remainderBudget(),
): boolean {
  const unrestricted = new Map<Expr, RatioParts | null>([
    [LEFT, left],
    [RIGHT, right],
    [SUM, sum],
  ]);
  return splitsSum(
    { read: (part) => (kept ? (unrestricted.get(part) ?? null) : null), readUnrestricted: (part) => unrestricted.get(part) ?? null, budget },
    node,
  );
}

describe("splitsSum", () => {
  const over = (top: RationalPolynomial, bottom: RationalPolynomial): RatioParts => ({ top, bottom });
  const X_PLUS_1 = poly(1, 1);

  it("splits what is not a declined readable sum", () => {
    assert.equal(splits(over(ONE, X), over(ONE, X), over(X, X), false, LEFT), true);
    assert.equal(splits(over(ONE, X), over(ONE, X), over(poly(2), X), true), true);
    assert.equal(splits(over(ONE, X), over(ONE, X), null), true);
  });

  it("splits where the terms share no zero or the sum keeps the shared ones, and not otherwise", () => {
    assert.equal(splits(over(ONE, X), over(ONE, X_PLUS_1), over(poly(1, 2), poly(0, 1, 1))), true);
    assert.equal(splits(over(ONE, X_PLUS_1), over(ONE, X_PLUS_1), over(poly(2), X_PLUS_1)), true);
    assert.equal(splits(over(ONE, X_PLUS_1), over(ONE, X_PLUS_1), over(poly(2), X_PLUS_1), false, SUM, { work: 0 }), false);
    const [split, direct] = [remainderBudget(), remainderBudget()];
    splits(over(ONE, X_PLUS_1), over(ONE, X_PLUS_1), over(poly(2), X_PLUS_1), false, SUM, split);
    commonFactor(X_PLUS_1, X_PLUS_1, direct);
    keepsRestriction(over(poly(2), X_PLUS_1), [X_PLUS_1], direct);
    assert.equal(split.work, direct.work);
    assert.equal(splits(over(poly(1, 0, 1), X), over(poly(-1), X), over(X_SQUARED, X)), false);
    assert.equal(splits(over([], X), over(ONE, X), over(ONE, X)), true);
    assert.equal(splits(null, over(ONE, X), over(ONE, X)), false);
  });

  it("declines where the bounded work cannot settle the shared zeros", () => {
    const [wide, narrow] = [denseWithZeroAt0(TOP_DEGREE, 0), denseWithZeroAt0(BOTTOM_DEGREE, 1)];
    assert.equal(splits(over(ONE, wide), over(ONE, narrow), over(ONE, ONE)), false);
    assert.equal(splits(over(wide, narrow), over(ONE, ONE), over(polyAdd(wide, narrow), narrow)), false);
    assert.equal(splits(over(ONE, ONE), over(wide, narrow), over(polyAdd(wide, narrow), narrow)), false);
  });
});

describe("ratioReading's remainder budget", () => {
  const x = store.variable("x");
  const isX = (node: Expr): boolean => node.kind === "variable" && node.name === "x";
  const ratio = (power: number): Expr => store.arithmetic("/", x, store.arithmetic("^", x, store.number(power)));

  it("draws one budget down across every part it reads, and declines once it is spent", () => {
    const reading = ratioReading(isX, MAX_DEGREE);
    const full = reading.budget.work;
    assert.notEqual(reading.read(ratio(2)), null);
    assert.ok(reading.budget.work < full);
    reading.budget.work = 0;
    assert.equal(reading.read(ratio(3)), null);
    assert.notEqual(ratioReading(isX, MAX_DEGREE).read(ratio(3)), null);
  });
});
