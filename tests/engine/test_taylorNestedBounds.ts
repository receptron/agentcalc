/**
 * A function call read on its argument's bounded coefficients (#737, nested arguments): EXP, SIN, COS, SINH and COSH
 * worked again where the argument lost a coefficient below the normal doubles, each output coefficient that reads such a
 * loss checked against its bound and carried through it where it cannot stand as exact.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exact, UNBOUNDED, type Bounded } from "../../src/engine/functions/rangeKeptRecurrence.ts";
import { scaledOf } from "../../src/engine/functions/exact-residual-math.ts";
import { hasNestedRoute, nestedCallKept, nestedRouteName } from "../../src/engine/functions/taylor-nested-bounds.ts";
import { plainView, rangeKeptOperation, type SeriesView } from "../../src/engine/functions/taylor-rational-bounds.ts";
import { functionView } from "../../src/engine/functions/taylor-function-bounds.ts";
import { boundedExpSeries, boundedSineCosine, constantSeries, expSeries, sineCosine, type Series } from "../../src/engine/functions/taylor-series-math.ts";

/** 2^power within its own rounding: what a product that underflowed to 0 or a subnormal carries for it. */
const lost = (mantissa: number, power: number): Bounded => ({ value: scaledOf(mantissa, power), uncertainty: scaledOf(1, power - 52) });

/** An argument whose plain coefficients are `plain`, read exactly except where `carried` gives a bound. */
function argumentView(plain: Series, carried: Readonly<Record<number, Bounded>>): SeriesView {
  const trusted = plain.map((_, k) => carried[k] === undefined);
  return { plain, trusted, bounds: () => plain.map((value, k) => carried[k] ?? exact(value)) };
}

const NUMBERS = [0, 1, -1, 0.5, 3, -2, 700, -745, 1e-300, 1e300, 2 ** -1074, 2 ** -1100, -1e6];

describe("the bounded EXP and sine–cosine recurrences reading an argument's bounds", () => {
  it("answer as before where the argument's bounds are its exact coefficients", () => {
    const series = NUMBERS.flatMap((a0) => NUMBERS.map((a1) => [a0, a1, a1 / 3, -a0]));
    series.forEach((a) => {
      const argument = a.map(exact);
      assert.deepEqual(boundedExpSeries(a, argument), boundedExpSeries(a), String(a));
      [false, true].forEach((hyperbolic) => assert.deepEqual(boundedSineCosine(a, hyperbolic, argument), boundedSineCosine(a, hyperbolic), String(a)));
    });
  });
});

const LOST = lost(1, -1100);

describe("nestedCallKept: a call checked and carried on its argument's bounds (#737)", () => {
  it("refuses an EXP that lifts a lost argument coefficient", () => {
    const a = [700, 0];
    const kept = nestedCallKept("EXP", expSeries(a), argumentView(a, { 1: LOST }), plainView(expSeries(a)));
    assert.equal(kept?.answer, null);
    assert.equal(kept?.strictAnswer, null);
  });

  it("refuses a normal coefficient the lost argument moved", () => {
    const a = [700, 2 ** -1074];
    const kept = nestedCallKept("EXP", expSeries(a), argumentView(a, { 1: lost(0.75, -1074) }), plainView(expSeries(a)));
    assert.equal(kept?.strictAnswer, null);
  });

  it("keeps an unlifted loss and carries its bound", () => {
    const a = [0, 0];
    const kept = nestedCallKept("EXP", expSeries(a), argumentView(a, { 1: LOST }), plainView(expSeries(a)));
    assert.deepEqual(kept?.strictAnswer, [1, 0]);
    assert.deepEqual(kept?.view.trusted, [true, false]);
  });

  it("keeps a structural zero exact", () => {
    const a = [0, 0];
    const cosine = sineCosine(a, false).cosine;
    const kept = nestedCallKept("COS", cosine, argumentView(a, { 1: LOST }), plainView(cosine));
    assert.deepEqual(kept?.strictAnswer, cosine);
    assert.deepEqual(kept?.view.trusted, [true, true]);
  });
});

describe("nestedCallKept: what a call carries past the first loss (#737)", () => {
  it("carries a kept normal coefficient the loss moved within its rounding, so a later cancellation and lift refuses", () => {
    const a = [0, 1, 0];
    const plain = expSeries(a);
    const kept = nestedCallKept("EXP", plain, argumentView(a, { 2: LOST }), plainView(plain));
    assert.deepEqual(kept?.strictAnswer, plain);
    assert.equal(kept?.view.trusted[2], false);
    const twin = [1, 1, 0.5];
    const difference = rangeKeptOperation("-", [0, 0, 0], [kept?.view ?? plainView(plain), plainView(twin)]);
    const lifted = rangeKeptOperation("*", [0, 0, 0], [plainView(constantSeries(2 ** 100, 3)), difference.view]);
    assert.equal(lifted.strictAnswer, null);
  });

  it("reads a plain 0 whose bound holds 0 at normal sizes as the call's own view does (#796)", () => {
    const a = [0, 0, 1, 0, -0.5];
    const plain = expSeries(a);
    const own = functionView("EXP", [a], plain) ?? plainView(plain);
    const kept = nestedCallKept("EXP", plain, argumentView(a, { 1: LOST }), own);
    assert.deepEqual(kept?.strictAnswer, plain);
    assert.equal(kept?.view.trusted[4], own.trusted[4]);
  });

  it("carries a loss to a later index, which a lift then refuses", () => {
    const a = [0, 0, 1, 0];
    const cosine = sineCosine(a, false).cosine;
    const kept = nestedCallKept("COS", cosine, argumentView(a, { 1: lost(1, -1329) }), plainView(cosine));
    assert.equal(kept?.view.trusted[3], false);
    assert.notEqual(kept?.view.bounds()[3]?.value.mantissa, 0);
    const lifted = rangeKeptOperation(
      "*",
      cosine.map((c) => c * 1e300),
      [plainView(constantSeries(1e300, 4)), kept?.view ?? plainView(cosine)],
    );
    assert.equal(lifted.strictAnswer, null);
  });

  it("carries the lost linear centre through SIN and SINH, and a subnormal EXP coefficient its bound keeps", () => {
    [false, true].forEach((hyperbolic) => {
      const a = [0, 0];
      const sine = sineCosine(a, hyperbolic).sine;
      assert.deepEqual(nestedCallKept(hyperbolic ? "SINH" : "SIN", sine, argumentView(a, { 1: LOST }), plainView(sine))?.view.bounds()[1]?.value, LOST.value);
    });
    const a = [0, 2 ** -1074];
    const kept = nestedCallKept("EXP", expSeries(a), argumentView(a, { 1: lost(0.75, -1074) }), plainView(expSeries(a)));
    assert.deepEqual(kept?.strictAnswer, expSeries(a));
    assert.equal(kept?.view.trusted[1], false);
  });
});

describe("nestedCallKept: what a call reads as before (#737)", () => {
  it("reads a coefficient before the first loss through the call's own view", () => {
    const a = [0, 1, 0];
    const own: SeriesView = { plain: expSeries(a), trusted: [true, false, true], bounds: () => [exact(1), lost(1, -2000), exact(0.5)] };
    const kept = nestedCallKept("EXP", expSeries(a), argumentView(a, { 2: LOST }), own);
    assert.deepEqual(kept?.view.trusted.slice(0, 2), [true, false]);
    assert.deepEqual(kept?.view.bounds()[1], lost(1, -2000));
  });

  it("refuses an unbounded plain 0, which #796's cancellation reading does not take", () => {
    const a = [0, 0];
    const kept = nestedCallKept("EXP", expSeries(a), argumentView(a, { 1: UNBOUNDED }), plainView(expSeries(a)));
    assert.equal(kept?.strictAnswer, null);
  });

  it("fails closed where the route bounds nothing", () => {
    const a = [-1e300, 0];
    const kept = nestedCallKept("EXP", expSeries(a), argumentView(a, { 1: LOST }), plainView(expSeries(a)));
    assert.equal(kept?.strictAnswer, null);
    assert.deepEqual(kept?.view.trusted, [false, false]);
  });

  it("has no route where the argument's start is lost, nothing is, or the function has no nested route", () => {
    const a = [0, 0];
    assert.equal(nestedCallKept("EXP", expSeries(a), argumentView(a, { 0: LOST, 1: LOST }), plainView(expSeries(a))), null);
    assert.equal(nestedCallKept("EXP", expSeries(a), argumentView(a, {}), plainView(expSeries(a))), null);
    assert.equal(nestedCallKept("LN", [0, 1], argumentView([1, 0], { 1: LOST }), plainView([0, 1])), null);
  });

  it("works each function's own recurrence from a start away from 0", () => {
    const a = [1, 0];
    const argument = argumentView(a, { 1: LOST });
    const expected = (hyperbolic: boolean) => boundedSineCosine(a, hyperbolic, argument.bounds());
    const cases: [string, boolean, "sine" | "cosine"][] = [
      ["SIN", false, "sine"],
      ["COS", false, "cosine"],
      ["SINH", true, "sine"],
      ["COSH", true, "cosine"],
    ];
    cases.forEach(([name, hyperbolic, part]) => {
      const plain = sineCosine(a, hyperbolic)[part];
      assert.deepEqual(nestedCallKept(name, plain, argument, plainView(plain))?.view.bounds()[1], expected(hyperbolic)?.[part][1], name);
    });
  });

  it("names its routes apart from any worksheet function", () => {
    assert.deepEqual(["EXP", "SIN", "COS", "SINH", "COSH", "LN", "TANH"].map(hasNestedRoute), [true, true, true, true, true, false, false]);
    assert.notEqual(nestedRouteName("EXP"), "EXP");
  });
});
