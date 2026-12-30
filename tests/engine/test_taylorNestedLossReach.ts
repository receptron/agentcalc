/**
 * Which coefficients of a call a lost argument coefficient reaches (#737, nested arguments): a term of the recurrence
 * carries the loss unless its other factor is an exact 0, so a coefficient whose every such term sits beside one is read
 * through the call's own view, and every other is checked on its bound.
 */
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { exact, UNBOUNDED, type Bounded } from "../../src/engine/functions/rangeKeptRecurrence.ts";
import { scaledOf } from "../../src/engine/functions/exact-residual-math.ts";
import { lossReach, readOf, type NestedRecurrence } from "../../src/engine/functions/taylor-nested-bounds.ts";
import { boundedExpSeries, boundedSineCosine, expSeries, sineCosine, type Series } from "../../src/engine/functions/taylor-series-math.ts";

const LOST: Bounded = { value: scaledOf(1, -1100), uncertainty: scaledOf(1, -1152) };
const ROUNDED_ZERO: Bounded = { value: scaledOf(0, 0), uncertainty: scaledOf(1, -1100) };

/** Argument reads: lost where `lostAt` lists the index, read through `bounds` otherwise exactly. */
const readsOf =
  (bounds: readonly Bounded[], lostAt: readonly number[]) =>
  (j: number): ReturnType<typeof readOf> =>
    readOf(lostAt.includes(j), bounds[j]);

// With no plain series given, every plain factor reads as 0 and no step of the doubles loses bits.
const expRecurrence = (series: readonly Bounded[], plain: Series = []): NestedRecurrence => ({ series: [series], plain: [plain], partners: [0], answer: 0 });
const pairRecurrence = (pair: { sine: Bounded[]; cosine: Bounded[] }, plain: readonly Series[] = []): NestedRecurrence => ({
  series: [pair.sine, pair.cosine],
  plain,
  partners: [1, 0],
  answer: 0,
});
const reach = (recurrence: NestedRecurrence, argument: (j: number) => ReturnType<typeof readOf>, a: Series = []): boolean[][] =>
  lossReach(recurrence, argument, a);

describe("readOf: a coefficient as a term reads it", () => {
  it("reads an exact 0 bound as 0 and any other bound as nonzero", () => {
    assert.equal(readOf(false, exact(0)).value, 0);
    assert.notEqual(readOf(false, ROUNDED_ZERO).value, 0);
    assert.notEqual(readOf(false, exact(2 ** -1074)).value, 0);
    assert.notEqual(readOf(false, undefined).value, 0);
  });

  it("marks a lost coefficient with no bound a step can use as unbounded, and any kept one as bounded", () => {
    assert.equal(readOf(true, UNBOUNDED).bounded, false);
    assert.equal(readOf(true, undefined).bounded, false);
    assert.equal(readOf(true, LOST).bounded, true);
    assert.equal(readOf(false, UNBOUNDED).bounded, true);
  });
});

describe("lossReach: the coefficients a lost argument coefficient reaches", () => {
  it("does not reach SIN's x^2 coefficient, read through x's loss only beside the exact cosine 0 at x", () => {
    const argument = [exact(0), LOST, exact(1)];
    const pair = boundedSineCosine([0, 0, 1], false, argument);
    assert.ok(pair !== null);
    assert.deepEqual(reach(pairRecurrence(pair), readsOf(argument, [1])), [
      [false, true, false],
      [false, false, true],
    ]);
  });

  it("reaches every coefficient of EXP past the loss, its own earlier ones never 0", () => {
    const argument = [exact(0), LOST, exact(1), exact(0)];
    const series = boundedExpSeries([0, 0, 1, 0], argument);
    assert.ok(series !== null);
    assert.deepEqual(reach(expRecurrence(series), readsOf(argument, [1]))[0], [false, true, true, true]);
  });

  it("carries the loss beside a 0 that is only rounded, or beside an unbounded loss", () => {
    const rounded = expRecurrence([exact(1), ROUNDED_ZERO, exact(1)]);
    assert.deepEqual(reach(rounded, readsOf([exact(0), exact(1), LOST], [2]))[0], [false, false, true]);
    assert.deepEqual(reach(rounded, readsOf([exact(0), LOST, exact(0)], [1]))[0], [false, true, true]);
    // A reached coefficient absorbs nothing, even one whose bound is exactly 0.
    assert.deepEqual(reach(expRecurrence([exact(1), exact(0), exact(0)]), readsOf([exact(0), LOST, exact(1)], [1]))[0], [false, true, true]);
    const zeros = expRecurrence([exact(0), exact(0), exact(0)]);
    assert.deepEqual(reach(zeros, readsOf([exact(0), UNBOUNDED, exact(0)], [1]))[0], [false, true, true]);
    assert.deepEqual(reach(zeros, readsOf([exact(0), LOST, exact(0)], [1]))[0], [false, false, false]);
  });

  it("reaches nothing where no argument coefficient is lost, and answers empty for an empty series", () => {
    const argument = [exact(0.5), exact(1), exact(2)];
    const series = boundedExpSeries([0.5, 1, 2], argument);
    assert.ok(series !== null);
    assert.deepEqual(reach(expRecurrence(series), readsOf(argument, []))[0], [false, false, false]);
    assert.deepEqual(reach(expRecurrence([]), readsOf([], [1])), [[]]);
  });
});

describe("lossReach: the steps the doubles themselves lose", () => {
  it("reaches a step reading a recurrence coefficient the doubles lose or cannot bound, with nothing lost in the argument", () => {
    const argument = [exact(0), exact(1), exact(0)];
    assert.deepEqual(reach(expRecurrence([exact(1), LOST, exact(1)]), readsOf(argument, []))[0], [false, false, true]);
    assert.deepEqual(reach(expRecurrence([exact(1), ROUNDED_ZERO, exact(1)]), readsOf(argument, []))[0], [false, false, true]);
    assert.deepEqual(reach(expRecurrence([exact(1), UNBOUNDED, exact(1)]), readsOf(argument, []))[0], [false, false, true]);
    // A 0 whose bound reaches normal sizes is the recurrence's own rounding, as showsLoss reads it, and loses nothing.
    const normalRounding: Bounded = { value: scaledOf(0, 0), uncertainty: scaledOf(1, -50) };
    assert.deepEqual(reach(expRecurrence([exact(1), normalRounding, exact(1)]), readsOf(argument, []))[0], [false, false, false]);
  });

  it("reaches a step whose doubles lose bits below the normal numbers, though every factor is normal", () => {
    const [a, start] = [[0, 2 ** -1000 * (1 + 2 ** -52)], 2 ** -30];
    const argument = a.map((ak) => exact(ak));
    assert.deepEqual(reach(expRecurrence([exact(start), exact(0)], [start, a[1] * start]), readsOf(argument, []), a)[0], [false, true]);
    const odd = [0, 2 ** -1074, 0];
    const halved = expRecurrence([exact(1), exact(1), exact(0)], [1, 1, 0]);
    assert.deepEqual(
      reach(
        halved,
        readsOf(
          odd.map((ak) => exact(ak)),
          [],
        ),
        odd,
      )[0],
      [false, false, true],
      "a quotient by k that rounds",
    );
    // The same product within the normal numbers rounds as any normal step does, and loses nothing below them.
    const normal = [0, 2 ** -900 * (1 + 2 ** -52)];
    assert.deepEqual(
      reach(
        expRecurrence([exact(start), exact(0)], [start, normal[1] * start]),
        readsOf(
          normal.map((ak) => exact(ak)),
          [],
        ),
        normal,
      )[0],
      [false, false],
    );
  });
});

/** A small seeded generator, so a failure names the case it ran. */
function seeded(seed: number): () => number {
  const state = { value: seed };
  return () => {
    state.value = (state.value * 1103515245 + 12345) % 2 ** 31;
    return state.value / 2 ** 31;
  };
}

const CHOICES = [0, 0, 0, 1, -1, 0.5, 3, 2 ** -60];
const VARIED = [0.75, -3, 2 ** 40, 1e-10];
const LENGTH = 5;
const CASES = 400;

interface Case {
  a: Series;
  lostAt: number[];
}

function caseOf(random: () => number): Case {
  const a = Array.from({ length: LENGTH }, (_, k) => (k === 0 && random() < 0.5 ? 0 : (CHOICES[Math.floor(random() * CHOICES.length)] ?? 0)));
  const lostAt = Array.from({ length: LENGTH - 1 }, (_, i) => i + 1).filter(() => random() < 0.3);
  return { a, lostAt: lostAt.length === 0 ? [1] : lostAt };
}

/** The plain series of EXP, SIN and COS, SINH and COSH for each varied value at every lost index. */
function plainVariants(a: Series, lostAt: readonly number[], series: (a: Series) => readonly Series[]): (readonly Series[])[] {
  return VARIED.map((value) => series(a.map((ak, k) => (lostAt.includes(k) ? value : ak))));
}

interface Routed {
  recurrence: NestedRecurrence | null;
  plain: (a: Series) => readonly Series[];
}

describe("lossReach: a coefficient it does not reach is the same whatever the lost coefficients are", () => {
  it("holds for EXP and both sine–cosine pairs over generated arguments", () => {
    const random = seeded(737);
    Array.from({ length: CASES }, () => caseOf(random)).forEach(({ a, lostAt }) => {
      const argument = a.map((ak, k) => (lostAt.includes(k) ? LOST : exact(ak)));
      const exp = boundedExpSeries(a, argument);
      const recurrences: Routed[] = [
        { recurrence: exp === null ? null : expRecurrence(exp, expSeries(a)), plain: (s) => [expSeries(s)] },
        ...[false, true].map((hyperbolic): Routed => {
          const pair = boundedSineCosine(a, hyperbolic, argument);
          return {
            recurrence: pair === null ? null : pairRecurrence(pair, Object.values(sineCosine(a, hyperbolic))),
            plain: (s) => Object.values(sineCosine(s, hyperbolic)),
          };
        }),
      ];
      recurrences.forEach(({ recurrence, plain }) => {
        assert.ok(recurrence !== null, String(a));
        const reached = lossReach(recurrence, readsOf(argument, lostAt), a);
        const variants = plainVariants(a, lostAt, plain);
        reached.forEach((flags, s) =>
          flags.forEach((isReached, k) => {
            if (isReached) return;
            const values = variants.map((variant) => variant[s]?.[k]);
            assert.ok(
              values.every((value) => value === values[0]),
              `${String(a)} lost ${String(lostAt)} series ${s} index ${k}`,
            );
          }),
        );
      });
    });
  });
});
