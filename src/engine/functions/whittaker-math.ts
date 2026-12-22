/**
 * Whittaker-Henderson smoothing as scipy's `signal.whittaker_henderson` with a given λ: the x minimising
 * Σ (yᵢ − xᵢ)² + λ Σ (Δᵖ xᵢ)², found from (I + λ DᵀD) x = y, a symmetric band p wide either side solved by LDLᵀ.
 */

/** The coefficients of the p-th forward difference, (−1)^(p−m) C(p, m) for m from 0 to p. */
export function differenceWeights(order: number): number[] {
  return Array.from({ length: order }).reduce<number[]>((weights) => [...weights, 0].map((weight, m) => (weights[m - 1] ?? 0) - weight), [1]);
}

/** A symmetric band matrix: entry(i, k) is the entry at row i, column i − k, for k from 0 to width. */
interface Band {
  size: number;
  width: number;
  entry: (i: number, k: number) => number;
}

/** I + λ DᵀD for D the (size − p) × size p-th difference matrix. */
function penalisedBand(size: number, lambda: number, weights: readonly number[]): Band {
  const width = weights.length - 1;
  const lastRow = size - 1 - width;
  const entry = (i: number, k: number): number => {
    const rows = Array.from({ length: Math.max(0, Math.min(i - k, lastRow) - Math.max(0, i - width) + 1) }, (_, at) => Math.max(0, i - width) + at);
    const product = rows.reduce((sum, r) => sum + (weights[i - r] ?? 0) * (weights[i - k - r] ?? 0), 0);
    return (k === 0 ? 1 : 0) + lambda * product;
  };
  return { size, width, entry };
}

interface Factors {
  /** lower[i][k − 1] is L at row i, column i − k. */
  lower: number[][];
  diagonal: number[];
}

const lowerAt = ({ lower }: Factors, i: number, j: number): number => (i === j ? 1 : (lower[i]?.[i - j - 1] ?? 0));

/** The LDLᵀ factors of a symmetric positive definite band. */
function factored({ size, width, entry }: Band): Factors {
  const factors: Factors = { lower: [], diagonal: [] };
  Array.from({ length: size }).forEach((_, i) => {
    const row: number[] = Array.from({ length: Math.min(width, i) }, () => 0);
    factors.lower.push(row);
    const reach = Math.max(0, i - width);
    const carried = (j: number): number =>
      Array.from({ length: j - reach }, (__, at) => reach + at).reduce(
        (sum, m) => sum + lowerAt(factors, i, m) * lowerAt(factors, j, m) * (factors.diagonal[m] ?? 0),
        0,
      );
    Array.from({ length: i - reach }, (__, at) => reach + at).forEach((j) => {
      row[i - j - 1] = (entry(i, i - j) - carried(j)) / (factors.diagonal[j] ?? 1);
    });
    factors.diagonal.push(entry(i, 0) - carried(i));
  });
  return factors;
}

/** x solving L D Lᵀ x = y, for factors of a band `width` wide. */
function solved(factors: Factors, width: number, values: readonly number[]): number[] {
  const forward: number[] = [];
  values.forEach((value, i) => forward.push(value - (factors.lower[i] ?? []).reduce((sum, entry, at) => sum + entry * (forward[i - at - 1] ?? 0), 0)));
  const backward: number[] = values.map(() => 0);
  forward.forEach((_, at) => {
    const i = values.length - 1 - at;
    const below = Array.from({ length: Math.min(width, values.length - 1 - i) }, (__, offset) => i + offset + 1);
    const later = below.reduce((sum, q) => sum + lowerAt(factors, q, i) * (backward[q] ?? 0), 0);
    backward[i] = (forward[i] ?? 0) / (factors.diagonal[i] ?? 1) - later;
  });
  return backward;
}

/** The Whittaker-Henderson smooth of `values` (more than `order` of them) with penalty `lambda`, 0 or more. */
export function whittaker(values: readonly number[], lambda: number, order: number): number[] {
  const band = penalisedBand(values.length, lambda, differenceWeights(order));
  return solved(factored(band), order, values);
}
