// The robust Wald F from the score rows' sums by one bordered elimination (#643): it agrees exactly with the adjugate
// route wherever both apply, decides singularity the same way, and answers fits the adjugate route declines on cost
// with their correctly rounded F rather than the doubles' inversion of the rounded covariance.

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { borderedQuadratic, isBorderedAffordable, type BorderedInputs } from "../../src/engine/functions/exact-wald-bordered-math.ts";
import { adjugateAndDeterminant, sumOfProducts } from "../../src/engine/functions/exact-scores-math.ts";
import { robustCovariance, waldF } from "../../src/engine/functions/robust-covariance-math.ts";

const TRIALS = 600;
const SEED = 643;
const LCG = { multiplier: 1664525, increment: 1013904223, range: 2 ** 32 };
const SMALL = [-3, -2, -1, 0, 1, 2, 3];
const ROWS = 100;
const REGRESSORS = 12;
// One row's residual e among 1s: the exact F of every coefficient is 4 / (k·e²).
const RESIDUAL_SCALES = [1, 3 * 2 ** -28, 2 ** -60];

/** A seeded choice among `choices`, reading the generator's high bits. */
function chooser(seed: number): (choices: readonly number[]) => number {
  const state = { seed };
  return (choices) => {
    state.seed = (Math.imul(state.seed, LCG.multiplier) + LCG.increment) >>> 0;
    return choices[Math.floor((state.seed / LCG.range) * choices.length)] ?? 0;
  };
}

const range = (count: number): number[] => Array.from({ length: count }, (_, i) => i);
const matrix = (rows: number, columns: number, pick: () => number): bigint[][] => range(rows).map(() => range(columns).map(() => BigInt(pick())));
const transposedProduct = (left: readonly (readonly bigint[])[], right: readonly (readonly bigint[])[]): bigint[][] =>
  (left[0] ?? []).map((_, j) =>
    (right[0] ?? []).map((__, l) =>
      sumOfProducts(
        left.map((row) => row[j] ?? 0n),
        right.map((row) => row[l] ?? 0n),
      ),
    ),
  );

interface Trial {
  inputs: BorderedInputs;
  tested: number[];
  visible: number;
  v: bigint[];
}

/** A small design with G nonsingular, score rows' sums, weights or none, and the tested coordinates among the visible. */
function trial(pick: (choices: readonly number[]) => number): Trial | null {
  const size = pick([1, 2, 3, 4]);
  const design = matrix(size + pick([0, 1, 2]), size, () => pick(SMALL));
  const gram = transposedProduct(design, design);
  if (adjugateAndDeterminant(gram) === null) return null;
  const sums = matrix(pick([1, 2, 3, 4, 5]), size, () => pick(SMALL));
  const weights = pick([0, 1]) === 0 ? null : sums.map(() => BigInt(pick([1, 2, 3, 4])));
  const visible = pick(range(size).map((c) => c + 1));
  const first = pick(range(visible));
  const tested = range(visible).filter((c) => c >= first);
  return { inputs: { sums, weights, gram }, tested, visible, v: tested.map(() => BigInt(pick(SMALL))) };
}

/** The adjugate route's vᵀ·adj(Gₜ)·v and det(Gₜ), Gₜ the tested Gram matrix of adj(G)·S, and det(G); null if singular. */
function adjugateForm({ inputs, tested, v }: Trial): { numerator: bigint; denominator: bigint; design: bigint } | null {
  const design = adjugateAndDeterminant(inputs.gram.map((row) => [...row]));
  if (design === null) return null;
  const numerators = inputs.sums.map((row) => design.adjugate.map((weights) => sumOfProducts(weights, row)));
  const testedGram = tested.map((j) =>
    tested.map((l) => numerators.reduce((sum, row, i) => sum + (inputs.weights?.[i] ?? 1n) * (row[j] ?? 0n) * (row[l] ?? 0n), 0n)),
  );
  const reduced = adjugateAndDeterminant(testedGram);
  if (reduced === null) return null;
  const numerator = sumOfProducts(
    v,
    reduced.adjugate.map((row) => sumOfProducts(row, v)),
  );
  return { numerator, denominator: reduced.determinant, design: design.determinant };
}

describe("the bordered Wald form against the adjugate route", () => {
  it(`agrees exactly on generated designs, hidden coordinates and weights included (seed ${SEED})`, () => {
    const pick = chooser(SEED);
    const counts = { singular: 0, regular: 0 };
    range(TRIALS).forEach((index) => {
      const generated = trial(pick);
      if (generated === null) return;
      const [bordered, adjugate] = [borderedQuadratic(generated.inputs, generated.tested, generated.v), adjugateForm(generated)];
      const where = `trial ${index}: ${JSON.stringify(generated, (_, value: unknown) => (typeof value === "bigint" ? String(value) : value))}`;
      if (adjugate === null) {
        assert.equal(bordered, null, where);
        counts.singular += 1;
        return;
      }
      assert.ok(bordered !== null && bordered.denominator > 0n && bordered.numerator >= 0n, where);
      // The adjugate route's form is in coordinates det(G) times the design's, so it is the bordered one over det(G)².
      assert.equal(bordered.numerator * adjugate.denominator, adjugate.design ** 2n * adjugate.numerator * bordered.denominator, where);
      counts.regular += 1;
    });
    assert.ok(counts.singular > 0 && counts.regular > 0, JSON.stringify(counts));
  });

  it("pivots past a zero diagonal, answers 0 for v = 0, and null for a singular tested block", () => {
    const gram = [
      [2n, 1n],
      [1n, 2n],
    ];
    // M's first row and column are 0, so the elimination swaps rows; the tested block (G⁻¹MG⁻¹)₁₁ = 4/9 is regular.
    const zeroColumn = { sums: [[0n, 1n]], weights: null, gram };
    const quotient = borderedQuadratic(zeroColumn, [1], [1n]);
    assert.ok(quotient !== null);
    assert.equal(quotient.numerator * 4n, quotient.denominator * 9n);
    const regular = {
      sums: [
        [1n, 0n],
        [0n, 1n],
      ],
      weights: null,
      gram,
    };
    assert.equal(borderedQuadratic(regular, [0, 1], [0n, 0n])?.numerator, 0n);
    assert.equal(borderedQuadratic({ ...regular, sums: [[1n, 1n]] }, [0, 1], [1n, 2n]), null);
    // Tested alone, coordinate 0 still carries (G⁻¹MG⁻¹)₀₀ = 1/9; with no score at all the block is 0.
    assert.deepEqual(borderedQuadratic(zeroColumn, [0], [1n]), { numerator: 9n, denominator: 1n });
    assert.equal(borderedQuadratic({ ...zeroColumn, sums: [[0n, 0n]] }, [0], [1n]), null);
  });

  it("is unaffordable past its work budget", () => {
    const wide = {
      sums: [[1n << 1_000_000n, 1n]],
      weights: null,
      gram: [
        [1n, 0n],
        [0n, 1n],
      ],
    };
    assert.equal(isBorderedAffordable(wide, 2, [1n, 1n]), false);
    assert.equal(isBorderedAffordable({ ...wide, sums: [[1n, 1n]] }, 2, [1n, 1n]), true);
  });
});

/** Codex's full-rank fit: rows 0 and 1 carry the first two coordinates, the rest cosines; row 1's residual is `e`. */
function fullRankFit(e: number): { design: number[][]; residuals: number[]; coefficients: number[] } {
  const design = range(REGRESSORS).map((j) =>
    range(ROWS).map((i) => {
      if (i < 2) return j === 0 ? 1 : j === 1 ? (i === 0 ? 1 : -1) : 0;
      return j < 2 ? 0 : Math.cos((i - 1) * (j - 1));
    }),
  );
  const residuals = range(ROWS).map((i) => (i === 1 ? e : 1));
  return { design, residuals, coefficients: range(REGRESSORS).map((j) => (j === 0 ? 1 : j === 1 ? -1 : 0)) };
}

describe("the robust Wald F past the adjugate route's work budget (#643)", () => {
  it("answers the full-rank block's correctly rounded F, 4 / (k·e²), where the doubles' inversion was off or #NUM!", () => {
    RESIDUAL_SCALES.forEach((e) => {
      const { design, residuals, coefficients } = fullRankFit(e);
      const covariance = robustCovariance(design, residuals, false, "hc0");
      assert.ok(Array.isArray(covariance));
      assert.equal(waldF(coefficients, covariance, 0), 4 / (REGRESSORS * e * e), `e = ${e}`);
    });
  });
});
