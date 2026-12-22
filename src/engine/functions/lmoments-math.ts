/**
 * LMOMENTS: the sample L-moments of a sample as scipy.stats.lmoment computes them, from the probability-weighted
 * moments bᵣ = (1/n) Σⱼ C(j, r)/C(n − 1, r) x₍ⱼ₎ of the sorted sample (j from 0): λₖ₊₁ = Σᵣ p*ₖᵣ bᵣ with
 * p*ₖᵣ = (−1)^(k−r) C(k, r) C(k + r, r); from the third on, divided by λ₂ when standardized (the L-moment ratios). Pure.
 */

/** C(n, k) as a product, 0 for k past n. */
function choose(n: number, k: number): number {
  if (k > n) return 0;
  return Array.from({ length: k }, (_, i) => i + 1).reduce((product, i) => (product * (n - k + i)) / i, 1);
}

/** The probability-weighted moments b₀ … b_{m−1} of the sorted values. */
function weightedMoments(sorted: readonly number[], count: number): number[] {
  const n = sorted.length;
  return Array.from({ length: count }, (_, r) => {
    const sum = sorted.reduce((total, value, j) => total + choose(j, r) * value, 0);
    return sum / choose(n - 1, r) / n;
  });
}

/** The first `count` L-moments (ratios from the third when `standardize`); an order past the sample's size is NaN, as
 *  scipy answers it. */
export function lMoments(values: readonly number[], count: number, standardize: boolean): number[] {
  const sorted = values.toSorted((a, b) => a - b);
  const b = weightedMoments(sorted, count).map((moment, r) => (r < sorted.length ? moment : 0));
  const moments = Array.from({ length: count }, (_, k) =>
    b.slice(0, k + 1).reduce((total, moment, r) => total + (-1) ** (k - r) * choose(k, r) * choose(k + r, r) * moment, 0),
  );
  const ratios = moments.map((moment, k) => (standardize && k >= 2 ? moment / (moments[1] ?? 0) : moment));
  return ratios.map((moment, k) => (k < sorted.length ? moment : Number.NaN));
}
