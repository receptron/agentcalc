// PADJUST's "lfdr" method, statsmodels' local_fdr_correction (its generated reference cases run in
// test_padjust.ts). Here: known statsmodels answers, the arguments both ways, and generated p-values
// against an independent min-max form of the Grenander slope, the share of true nulls scaling the
// answer, and a p-value of 0 answering the limit from above. Rerun a generated case with LFDR_SEED=<seed>.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { spilledBeside } from "./formulaAnswers.ts";
import { forTrials, pick, type Random } from "./seededRandom.ts";
import { localFdr } from "../../src/engine/functions/local-fdr-math.ts";
import type { CellValue, StoredCellValue } from "../../src/engine/types.ts";
import { asWritten } from "./referenceTableCase.ts";

const RELATIVE_TOLERANCE = 1e-12;

const answer = (formula: string, rows: StoredCellValue[][]): CellValue[][] => asWritten(spilledBeside(formula, rows));

const close = (actual: CellValue | undefined, expected: number): boolean =>
  typeof actual === "number" && Math.abs(actual - expected) <= RELATIVE_TOLERANCE * Math.abs(expected);

const assertClose = (actual: readonly CellValue[], expected: readonly number[], label: string): void =>
  expected.forEach((value, index) => assert.ok(close(actual[index], value), `${label} [${index}]: ${String(actual[index])} vs ${value}`));

const column = (values: readonly number[]): number[][] => values.map((value) => [value]);

describe("PADJUST's local FDR", () => {
  const ps = column([0.01, 0.04, 0.03, 0.5]);

  it("answers statsmodels' local_fdr_correction for known lists", () => {
    // statsmodels 0.15.0: local_fdr_correction(p, null_proportion).lfdr; 0 given as 5e-324, which statsmodels takes.
    const known: [string, number[][], number[]][] = [
      ['"lfdr"', ps, [0.04, 0.06, 0.06, 1]],
      ['"lfdr", 0.5', ps, [0.02, 0.03, 0.03, 0.92]],
      ['"lfdr"', column([0.01, 0.01, 0.04]), [0.015, 0.015, 0.09]],
      ['"lfdr"', column([0, 0.2, 0.5]), [0, 0.6000000000000001, 0.8999999999999999]],
      ['"lfdr", 0.4', column([0.3]), [0.12]],
    ];
    known.forEach(([tail, rows, wanted]) => assertClose(answer(`=PADJUST(A1:A${rows.length}, ${tail})`, rows).flat(), wanted, tail));
  });

  it('reads "lfdr" or "local_fdr" in any case, and the share of true nulls as the third argument: 1 when left out, #NUM! outside (0, 1]', () => {
    const plain = answer('=PADJUST(A1:A4, "lfdr")', ps);
    ['"LFDR"', '"local_fdr"', '"Local_FDR"', '"lfdr", 1', '"lfdr", '].forEach((tail) => assert.deepEqual(answer(`=PADJUST(A1:A4, ${tail})`, ps), plain, tail));
    ["0", "-0.1", "1.5"].forEach((share) => assert.deepEqual(answer(`=PADJUST(A1:A4, "lfdr", ${share})`, ps), [["#NUM!"]], share));
    assert.deepEqual(answer('=PADJUST(A1:A4, "lfdr", "a")', ps), [["#VALUE!"]]);
    assert.deepEqual(answer('=PADJUST(A1:A4, "lfdr", NA())', ps), [["#N/A"]]);
    assert.deepEqual(answer('=PADJUST(A1:A4, "local-fdr")', ps), [["#VALUE!"]]);
    assert.deepEqual(answer('=PADJUST(A1:A4, "fdr_tsbh", 1)', ps), [["#NUM!"]]);
  });

  it("keeps the layout: a blank cell blank and uncounted, every zero 0, and #NUM! for a p-value outside [0, 1]", () => {
    assert.deepEqual(answer('=PADJUST(A1:C1, "lfdr")', [[0.2, "", 0.5]]), [[0.4, "", 0.6]]);
    assert.deepEqual(answer('=PADJUST(A1:A2, "lfdr")', column([0, 0])), [[0], [0]]);
    assert.deepEqual(answer('=PADJUST(A1:A2, "lfdr")', column([0.2, 1.5])), [["#NUM!"]]);
    assert.deepEqual(answer('=PADJUST(A1:A2, "lfdr")', [[""], [""]]), [["#CALC!"]]);
  });

  it("keeps its answers rising where they fall below the normal doubles or two slopes nearly tie", () => {
    // statsmodels 0.15.0 answers [m, m, m] for the first: 0.675·m is not rounded to 0 before π₀ is applied.
    const m = Number.MIN_VALUE;
    assert.deepEqual(localFdr([0.18, 0.63, 0.63], m), [m, m, m]);
    assert.deepEqual(localFdr([m, m], 0.6), [m, m]);
    assert.deepEqual(localFdr([m], 0.6), [m]);
    // Nearly equal slopes, each rounded on its own, came out a unit apart in the wrong order.
    const rising = (values: readonly number[]): boolean => values.every((value, index) => index === 0 || value >= (values[index - 1] ?? 0));
    assert.ok(rising(localFdr([...Array<number>(5).fill(0.35), ...Array<number>(7).fill(0.84)], 0.9)));
    const tinyShare = localFdr([...Array<number>(7).fill(0.0007551240560949298), ...Array<number>(2).fill(0.000970873786407767)], 2.544e-321);
    assert.ok(rising(tinyShare) && tinyShare.every((value) => value === m), JSON.stringify(tinyShare));
  });

  it("is not a method the post-hoc tests adjust by", () => {
    const groups = [
      [1, 4],
      [2, 5],
      [3, 6],
    ];
    assert.equal(answer('=DUNN.TEST(A1:A3, B1:B3, "lfdr")', groups)[0]?.[0], "#VALUE!");
  });
});

/** The Grenander slope at each distinct positive value by its min-max form: min over a ≤ k of max over b ≥ k of the mean slope over a..b. */
function minMaxSlopes(pValues: readonly number[]): Map<number, number> {
  const distinct = [...new Set(pValues.filter((p) => p > 0))].toSorted((left, right) => left - right);
  const at = (index: number): number => (index < 0 ? 0 : (distinct[index] ?? 0));
  const share = (index: number): number => pValues.filter((p) => p > 0 && p <= at(index)).length / pValues.length;
  const mean = (from: number, to: number): number => (share(to) - share(from - 1)) / (at(to) - at(from - 1));
  const indices = distinct.map((_, index) => index);
  const slope = (k: number): number => Math.min(...indices.filter((a) => a <= k).map((a) => Math.max(...indices.filter((b) => b >= k).map((b) => mean(a, b)))));
  return new Map(distinct.map((p, index) => [p, slope(index)]));
}

const SEED = Number(process.env["LFDR_SEED"] ?? Date.now() % 1_000_000);
const TRIALS = 300;
const LONGEST = 30;
const TIE_SHARE = 0.2;
const ZERO_SHARE = 0.05;
const DECADES = 12;
const SHARES = [1, 0.9, 0.5, 0.1];
const TINY_SHARES = [Number.MIN_VALUE, 1e-310, 2.2250738585072014e-308];
const TINY_LIST_SHARE = 0.3;
const TINY_STEPS = 8;
const FAR_BELOW = 2 ** -40;

/** A list of a few subnormal p-values, where rounding of the products is coarsest. */
const tinyPValues = (random: Random): number[] =>
  Array.from({ length: 1 + Math.floor(random() * TINY_STEPS) }, () => Number.MIN_VALUE * (1 + Math.floor(random() * TINY_STEPS)));

/** A list of p-values with ties, zeros and values over many decades. */
const generatedPValues = (random: Random): number[] =>
  Array.from({ length: 1 + Math.floor(random() * LONGEST) }).reduce<number[]>((list) => {
    if (random() < ZERO_SHARE) return [...list, 0];
    const tie = list.length > 0 && random() < TIE_SHARE;
    return [...list, tie ? pick(random, list) : random() ** (random() * DECADES)];
  }, []);

describe(`PADJUST's local FDR over generated p-values (seed ${SEED})`, () => {
  it("is π₀ over the min-max Grenander slope, capped at 1, and 0 at a p-value of 0", () =>
    forTrials(SEED, TRIALS, (random) => {
      const ps = generatedPValues(random);
      const share = pick(random, SHARES);
      const slopes = minMaxSlopes(ps);
      const wanted = ps.map((p) => (p > 0 ? Math.min(1, share / (slopes.get(p) ?? 0)) : 0));
      assertClose(localFdr(ps, share), wanted, `${share} ${JSON.stringify(ps)}`);
    }));

  it("rises with the p-value, stays in [0, 1], and falls with π₀, at ordinary and subnormal p-values and shares", () =>
    forTrials(SEED, TRIALS, (random) => {
      const ps = random() < TINY_LIST_SHARE ? tinyPValues(random) : generatedPValues(random);
      const share = pick(random, [...SHARES, ...TINY_SHARES]);
      const [whole, part] = [localFdr(ps, 1), localFdr(ps, share)];
      const label = `${share} ${JSON.stringify(ps)}`;
      assert.ok(
        [...whole, ...part].every((value) => value >= 0 && value <= 1),
        label,
      );
      [whole, part].forEach((answers) => ps.forEach((p, i) => ps.forEach((q, j) => assert.ok(!(p < q) || (answers[i] ?? 0) <= (answers[j] ?? 0), label))));
      whole.forEach((value, i) => assert.ok((part[i] ?? 0) <= value, label));
    }));

  it("answers a 0 as the limit from above: 0, the others as with a value far below every positive p-value in its place", () =>
    forTrials(SEED, TRIALS, (random) => {
      const ps = generatedPValues(random);
      const below = Math.min(1, ...ps.filter((p) => p > 0)) * FAR_BELOW;
      const [atZero, nearZero] = [
        localFdr(ps, 1),
        localFdr(
          ps.map((p) => (p === 0 ? below : p)),
          1,
        ),
      ];
      const label = JSON.stringify(ps);
      ps.forEach((p, index) => assert.ok(p > 0 ? close(atZero[index], nearZero[index] ?? 0) : atZero[index] === 0, label));
    }));
});
