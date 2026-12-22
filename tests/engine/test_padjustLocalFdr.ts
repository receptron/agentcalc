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

  it("rises with the p-value, stays in [0, 1], and scales with π₀ below the cap", () =>
    forTrials(SEED, TRIALS, (random) => {
      const ps = generatedPValues(random);
      const [whole, part] = [localFdr(ps, 1), localFdr(ps, pick(random, SHARES))];
      const label = JSON.stringify(ps);
      assert.ok(
        whole.every((value) => value >= 0 && value <= 1),
        label,
      );
      ps.forEach((p, i) => ps.forEach((q, j) => assert.ok(!(p < q) || (whole[i] ?? 0) <= (whole[j] ?? 0), label)));
      whole.forEach((value, i) => assert.ok((part[i] ?? 0) <= value, label));
    }));

  it("answers a 0 as the limit from above: within n smallest doubles of the answer with the smallest positive double in its place", () =>
    forTrials(SEED, TRIALS, (random) => {
      const ps = generatedPValues(random);
      const [atZero, nearZero] = [
        localFdr(ps, 1),
        localFdr(
          ps.map((p) => (p === 0 ? Number.MIN_VALUE : p)),
          1,
        ),
      ];
      const label = JSON.stringify(ps);
      ps.forEach((p, index) => {
        if (p > 0) assert.ok(close(atZero[index], nearZero[index] ?? 0), label);
        else assert.ok(atZero[index] === 0 && (nearZero[index] ?? 1) <= ps.length * Number.MIN_VALUE, label);
      });
    }));
});
